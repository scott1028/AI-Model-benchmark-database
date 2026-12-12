/* game.js — Core game state machine, simulation loop, combat, village/barrier, shop & upgrades */
(function (global) {
  'use strict';

  let _entId = 1;
  const _queryBuf = [];

  const Game = {
    state: 'menu',          // menu | playing | levelup | shop | pause | gameover | victory
    selectedCharId: 'hunter',
    char: CHARS[0],
    player: null,

    time: 0,
    endless: false,
    level: 1,
    xp: 0,
    xpNext: 8,
    gold: 0,
    kills: 0,
    dealt: 0,
    taken: 0,
    pendingLevels: 0,

    weapons: [],            // [{ id, lv, cd, auraR, auraPulse }]
    passives: {},           // { id: lv }
    gear: { weapon: 0, armor: 0, boots: 0, trinket: 0 },
    inv: { potion: 0, town: 0 },
    choices: [],

    enemies: [],
    eBullets: [],
    projs: [],
    strikes: [],
    pickups: [],

    spawnAcc: 0,
    swarmTimer: 38,
    bossIdx: 0,
    nextEndlessBoss: 0,
    activeBoss: null,

    barrierHp: 1,
    barrierDown: 0,
    barrierSuppress: 0,
    siegeCount: 0,
    safeStay: VILLAGE.stayT,
    fireCd: 0,
    lowBarrierWarnCd: 0,
    safeWarnShown: false,

    _notifyToast(msg) {
      if (global.UI && global.UI.toast) global.UI.toast(msg);
    },
    _notifyBanner(msg) {
      if (global.UI && global.UI.banner) global.UI.banner(msg);
    },

    /* ── Lifecycle ── */
    start(charId) {
      if (charId) this.selectedCharId = charId;
      this.char = CHARS.find(c => c.id === this.selectedCharId) || CHARS[0];

      this.player = {
        x: 0, y: 40, vx: 0, vy: 0,
        r: 14,
        hp: this.char.hp,
        maxHp: this.char.hp,
        revives: this.char.revives,
        aim: 0,
        facing: 0,
        invuln: 0,
        dashT: 0,
        dashCd: 0,
        dashVx: 0,
        dashVy: 0,
        walkT: 0,
        trail: [],
        dmgMul: 1, speed: this.char.spd, cdMul: 1, areaMul: 1,
        armor: 0, pickR: 92, regen: 0, critC: 0.05, amount: 0
      };

      this.time = 0;
      this.endless = false;
      this.level = 1;
      this.xp = 0;
      this.xpNext = nextXp(1);
      this.gold = 0;
      this.kills = 0;
      this.dealt = 0;
      this.taken = 0;
      this.pendingLevels = 0;

      this.weapons = [{ id: this.char.weapon, lv: 1, cd: 0.25, auraR: 0, auraPulse: 0 }];
      this.passives = {};
      this.gear = { weapon: 0, armor: 0, boots: 0, trinket: 0 };
      this.inv = { potion: 0, town: 0 };
      this.choices = [];

      this.enemies = [];
      this.eBullets = [];
      this.projs = [];
      this.strikes = [];
      this.pickups = [];

      this.spawnAcc = 0;
      this.swarmTimer = difficulty(0, false).swarmEvery;
      this.bossIdx = 0;
      this.nextEndlessBoss = 0;
      this.activeBoss = null;

      this.barrierHp = 1;
      this.barrierDown = 0;
      this.barrierSuppress = 0;
      this.siegeCount = 0;
      this.safeStay = VILLAGE.stayT;
      this.fireCd = 0;
      this.lowBarrierWarnCd = 0;
      this.safeWarnShown = false;

      FX.clear();
      this.recalc();
      Cam.x = this.player.x;
      Cam.y = this.player.y;
      Cam.shake = 0;

      this.state = 'playing';
      if (global.UI && global.UI.syncState) global.UI.syncState();
      this._notifyBanner('生存 15:00');
    },

    continueEndless() {
      if (this.state !== 'victory') return;
      this.endless = true;
      this.state = 'playing';
      this._notifyBanner('無盡模式');
      // Spawn 永夜之主 immediately when entering endless
      this.bossIdx = 4;
      this.spawnBoss(this.bossIdx++);
      this.nextEndlessBoss = this.time + 150;
      if (global.UI && global.UI.syncState) global.UI.syncState();
    },

    /* ── Stat Aggregation (§5.3 exact formulas) ── */
    recalc() {
      const p = this.player;
      if (!p) return;
      const c = this.char;
      const ps = this.passives;
      const g = this.gear;
      const might = ps.might || 0;
      const swift = ps.swift || 0;
      const cooldown = ps.cooldown || 0;
      const area = ps.area || 0;
      const armor = ps.armor || 0;
      const magnet = ps.magnet || 0;
      const regen = ps.regen || 0;
      const crit = ps.crit || 0;
      const amount = ps.amount || 0;

      p.dmgMul  = (1 + 0.12 * might) * (1 + 0.08 * g.weapon);
      p.speed   = c.spd * (1 + 0.08 * swift) * (1 + 0.06 * g.boots);
      p.cdMul   = (c.cdMul || 1) * Math.max(0.5, 1 - 0.07 * cooldown);
      p.areaMul = (c.areaMul || 1) * (1 + 0.10 * area);
      p.armor   = (c.armor || 0) + 2.4 * armor + 2 * g.armor;
      p.pickR   = 92 * (1 + 0.30 * magnet) * (1 + 0.12 * g.trinket);
      p.regen   = 0.6 * regen;
      p.critC   = 0.05 + 0.07 * crit + 0.04 * g.trinket;
      p.amount  = amount;
    },

    weaponStats(w) {
      const def = WEAPONS[w.id];
      const raw = def.stats(w.lv);
      const s = Object.assign({}, raw);
      const p = this.player;
      s.area = (s.area != null ? s.area : 1) * p.areaMul;
      s.cd = Math.max(0.08, s.cd * p.cdMul);
      if (s.count != null && (!def.evolved || w.id === 'thunderspear')) {
        s.count += p.amount;
      }
      return s;
    },

    /* ── Village & Barrier (§5.5) ── */
    baseVillageR() {
      if (this.time <= 120) return VILLAGE.r;
      return Math.max(VILLAGE.minR, VILLAGE.r - (this.time - 120) * 0.30);
    },

    villageR() {
      const base = this.baseVillageR();
      return Math.max(VILLAGE.minR, base * (0.42 + 0.58 * this.barrierHp));
    },

    isBarrierActive() {
      return this.barrierDown <= 0 && this.barrierSuppress <= 0;
    },

    effectiveBlockR() {
      return this.isBarrierActive() ? this.villageR() : VILLAGE.minR;
    },

    updateBarrier(dt) {
      if (this.lowBarrierWarnCd > 0) this.lowBarrierWarnCd -= dt;

      if (this.barrierSuppress > 0) {
        this.barrierSuppress -= dt;
        // Slowly regenerate durability up to 60% during boss suppression
        if (this.barrierHp < 0.6) {
          this.barrierHp = Math.min(0.6, this.barrierHp + 0.02 * dt);
        }
        if (this.barrierSuppress <= 0) {
          this.barrierSuppress = 0;
          if (this.barrierDown <= 0) {
            this._notifyToast('✨ 結界重新展開');
          }
        }
        return;
      }

      if (this.barrierDown > 0) {
        this.barrierDown -= dt;
        if (this.barrierDown <= 0) {
          this.barrierDown = 0;
          this.barrierHp = Math.max(this.barrierHp, 0.65);
          this._notifyToast('✨ 結界重新展開');
        }
        return;
      }

      // Active barrier: siege pressure (> 8 pressing enemies drains durability)
      if (this.siegeCount > 8) {
        this.barrierHp -= (this.siegeCount - 8) * 0.0015 * dt;
        if (this.barrierHp <= 0.25 && this.barrierHp > 0 && this.lowBarrierWarnCd <= 0) {
          this.lowBarrierWarnCd = 10;
          this._notifyToast('⚠ 結界快撐不住了！');
        }
        if (this.barrierHp <= 0) {
          this.barrierHp = 0;
          this.barrierDown = 16;
          this.safeWarnShown = false;
          this._notifyBanner('結界崩潰！');
          this._notifyToast('⚠ 村莊結界被擠爆了（16 秒）·金色圈內仍安全');
          Sound.boom();
          Cam.kick(14);
        }
      } else {
        // Not under siege: repair +3%/sec
        this.barrierHp = Math.min(1, this.barrierHp + 0.03 * dt);
      }
    },

    updateVillage(dt) {
      const p = this.player;
      if (this.fireCd > 0) this.fireCd = Math.max(0, this.fireCd - dt);

      const dFire = dist(p.x, p.y, VILLAGE.fire.x, VILLAGE.fire.y);
      const dVill = dist(p.x, p.y, VILLAGE.x, VILLAGE.y);

      if (dFire <= VILLAGE.fire.r) {
        this.healPlayer(p.maxHp * 0.045 * dt, true);
      } else if (dVill <= this.villageR()) {
        this.healPlayer(p.maxHp * 0.009 * dt, true);
      }
    },

    updateSafeZone(dt) {
      const p = this.player;
      const inSafe = dist(p.x, p.y, VILLAGE.x, VILLAGE.y) <= VILLAGE.minR;
      const barrierInactive = !this.isBarrierActive();

      if (barrierInactive && inSafe) {
        if (!this.safeWarnShown) {
          this.safeWarnShown = true;
          this._notifyToast('⚠ 結界崩潰中，安全區只能撐 ' + Math.ceil(this.safeStay) + ' 秒');
        }
        this.safeStay -= dt;
        if (this.safeStay <= 0) {
          // Teleport player randomly to 1000..1400 outside village
          const ang = rand(0, Math.PI * 2);
          const r = rand(1000, 1400);
          p.x = VILLAGE.x + Math.cos(ang) * r;
          p.y = VILLAGE.y + Math.sin(ang) * r;
          p.invuln = Math.max(p.invuln, 2.5);
          this.safeStay = VILLAGE.stayT;
          this.safeWarnShown = false;
          FX.ring(p.x, p.y, 90, '#ffd166', 0.45, 5);
          FX.burst(p.x, p.y, 26, '#ffd166', 60, 220, 3, 6, 0.5, true);
          this._notifyBanner('安全區拒絕久留');
          Sound.boss();
          Cam.kick(10);
        }
      } else {
        this.safeWarnShown = false;
        this.safeStay = Math.min(VILLAGE.stayT, this.safeStay + dt);
      }
    },

    /* ── Player Actions ── */
    tryDash() {
      if (this.state !== 'playing') return false;
      const p = this.player;
      if (p.dashCd > 0 || p.dashT > 0) return false;
      const mv = Input.getMoveVec();
      const len = Math.hypot(mv.x, mv.y);
      if (len < 0.05) return false;

      p.dashT = 0.19;
      p.invuln = Math.max(p.invuln, 0.30);
      p.dashCd = 3.2;
      p.dashVx = (mv.x / len) * p.speed * 3.4;
      p.dashVy = (mv.y / len) * p.speed * 3.4;
      Sound.dash();
      FX.burst(p.x, p.y, 12, '#9be8ff', 40, 140, 2, 5, 0.28, true);
      return true;
    },

    getNearbyInteract() {
      const p = this.player;
      if (!p) return null;
      if (dist(p.x, p.y, VILLAGE.shop.x, VILLAGE.shop.y) <= VILLAGE.shop.r) return 'shop';
      if (dist(p.x, p.y, VILLAGE.fire.x, VILLAGE.fire.y) <= VILLAGE.fire.r) return 'fire';
      return null;
    },

    tryInteract() {
      if (this.state !== 'playing') return false;
      const near = this.getNearbyInteract();
      if (near === 'shop') {
        this.state = 'shop';
        Sound.click();
        if (global.UI && global.UI.openShop) global.UI.openShop();
        return true;
      }
      if (near === 'fire') {
        const p = this.player;
        if (this.fireCd > 0) {
          this._notifyToast('才剛休息過（' + Math.ceil(this.fireCd) + ' 秒）');
          Sound.deny();
          return false;
        }
        if (p.hp >= p.maxHp - 0.5) {
          this._notifyToast('生命已經滿了');
          Sound.deny();
          return false;
        }
        this.healPlayer(p.maxHp * 0.35, false);
        this.fireCd = 8;
        this.barrierHp = Math.max(0, this.barrierHp - 0.06);
        FX.burst(VILLAGE.fire.x, VILLAGE.fire.y, 18, '#ffae42', 40, 140, 3, 6, 0.45, true);
        this._notifyToast('🔥 在營火旁休息，回復 35% 生命');
        Sound.heal();
        return true;
      }
      this._notifyToast('附近沒有可以互動的東西');
      Sound.deny();
      return false;
    },

    usePotion() {
      if (this.state !== 'playing') return false;
      if (this.inv.potion <= 0) {
        this._notifyToast('沒有治療藥水（去村莊買）');
        Sound.deny();
        return false;
      }
      const p = this.player;
      if (p.hp >= p.maxHp - 0.5) {
        this._notifyToast('生命已經滿了');
        Sound.deny();
        return false;
      }
      this.inv.potion--;
      this.healPlayer(p.maxHp * 0.5, false);
      FX.ring(p.x, p.y, 55, '#6ee7b7', 0.35, 4);
      Sound.heal();
      return true;
    },

    useTownScroll() {
      if (this.state !== 'playing') return false;
      if (this.inv.town <= 0) {
        this._notifyToast('沒有回城卷軸');
        Sound.deny();
        return false;
      }
      const p = this.player;
      if (dist(p.x, p.y, VILLAGE.x, VILLAGE.y) <= this.villageR()) {
        this._notifyToast('你已經在村莊裡了');
        Sound.deny();
        return false;
      }
      this.inv.town--;
      FX.burst(p.x, p.y, 20, '#9be8ff', 60, 180, 3, 6, 0.4, true);
      p.x = VILLAGE.x;
      p.y = VILLAGE.y + 20;
      p.invuln = Math.max(p.invuln, 1.0);
      Cam.x = p.x;
      Cam.y = p.y;
      FX.ring(p.x, p.y, 90, '#9be8ff', 0.45, 5);
      this._notifyToast('📜 你回到了村莊');
      Sound.evolve();
      return true;
    },

    triggerHolyBomb(x, y) {
      const r = 780;
      const dmg = Math.round(160 * this.player.dmgMul * (1 + this.level * 0.08));
      FX.ring(x, y, r, '#fff3c4', 0.5, 10);
      FX.burst(x, y, 42, '#ffe9b0', 120, 420, 4, 9, 0.55, true);
      this.eBullets.length = 0;
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        if (dist(x, y, e.x, e.y) <= r + e.r) {
          this.damageEnemy(e, dmg, { knock: 220, sx: x, sy: y, color: '#fff3c4' });
        }
      }
      Cam.kick(14);
      Sound.boom();
      this._notifyToast('💥 聖光爆發！');
    },

    /* ── Shop Purchases (§4.5 / §5.6) ── */
    buyGear(slot) {
      const def = GEAR[slot];
      if (!def) return false;
      const tier = this.gear[slot] || 0;
      if (tier >= def.max) { Sound.deny(); return false; }
      const cost = gearCost(slot, tier);
      if (this.gold < cost) {
        this._notifyToast('金幣不足');
        Sound.deny();
        return false;
      }
      this.gold -= cost;
      this.gear[slot] = tier + 1;
      this.recalc();
      Sound.coin();
      this._notifyToast(def.icon + ' ' + def.name + ' 強化至 ' + ROMAN[tier]);
      return true;
    },

    buyShopItem(id) {
      const item = SHOP_ITEMS.find(it => it.id === id);
      if (!item) return false;
      const cost = item.cost();
      const p = this.player;

      if (id === 'rest' && p.hp >= p.maxHp - 0.5) {
        this._notifyToast('生命已經滿了');
        Sound.deny();
        return false;
      }
      if (id === 'potion' && this.inv.potion >= 5) {
        this._notifyToast('背包已滿（5/5）');
        Sound.deny();
        return false;
      }
      if (id === 'town' && this.inv.town >= 5) {
        this._notifyToast('背包已滿（5/5）');
        Sound.deny();
        return false;
      }
      if (id === 'revive' && p.revives >= 3) {
        this._notifyToast('復活次數已達上限（3）');
        Sound.deny();
        return false;
      }
      if (this.gold < cost) {
        this._notifyToast('金幣不足');
        Sound.deny();
        return false;
      }

      this.gold -= cost;
      if (id === 'rest') {
        p.hp = p.maxHp;
        Sound.heal();
        this._notifyToast('🛏️ 休息到完全恢復');
      } else if (id === 'potion') {
        this.inv.potion++;
        Sound.coin();
        this._notifyToast('🧪 獲得治療藥水（背包 ' + this.inv.potion + '/5）');
      } else if (id === 'town') {
        this.inv.town++;
        Sound.coin();
        this._notifyToast('📜 獲得回城卷軸（背包 ' + this.inv.town + '/5）');
      } else if (id === 'bomb') {
        this.triggerHolyBomb(p.x, p.y);
      } else if (id === 'revive') {
        p.revives = Math.min(3, p.revives + 1);
        Sound.evolve();
        this._notifyToast('🕯️ 復活次數 +1');
      } else if (id === 'levelup') {
        this.level++;
        this.xpNext = nextXp(this.level);
        this.pendingLevels++;
        Sound.level();
        this._notifyToast('📖 立刻升級！');
      }
      return true;
    },

    closeShop() {
      if (this.state !== 'shop') return;
      this.state = 'playing';
      if (this.pendingLevels > 0) {
        this.openLevelUp();
      } else if (global.UI && global.UI.syncState) {
        global.UI.syncState();
      }
    },

    /* ── Aiming & Targeting Helpers ── */
    getManualAimAngle() {
      const p = this.player;
      if (Pad.aimActive) return Pad.aimAngle;
      if (Input.mouseActive && !Input.isTouchOnly) {
        const w = Cam.screenToWorld(Input.mx, Input.my);
        return angleTo(p.x, p.y, w.x, w.y);
      }
      return null;
    },

    aimAngle(x, y, lead) {
      const p = this.player;
      const manual = this.getManualAimAngle();
      if (manual !== null) {
        // Prioritize nearest enemy within ±1.15 rad cone around crosshair
        let best = null;
        let bestD2 = 720 * 720;
        for (let i = 0; i < this.enemies.length; i++) {
          const e = this.enemies[i];
          if (e.dead) continue;
          const d2 = dist2(x, y, e.x, e.y);
          if (d2 >= bestD2) continue;
          const ang = angleTo(x, y, e.x, e.y);
          if (Math.abs(wrapAngle(ang - manual)) <= 1.15) {
            bestD2 = d2;
            best = e;
          }
        }
        if (best) {
          const lx = best.x + (lead ? (best.vx || 0) * lead : 0);
          const ly = best.y + (lead ? (best.vy || 0) * lead : 0);
          return angleTo(x, y, lx, ly);
        }
        return manual;
      }

      // Auto-aim: nearest living enemy
      let best = null;
      let bestD2 = 760 * 760;
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (e.dead) continue;
        const d2 = dist2(x, y, e.x, e.y);
        if (d2 < bestD2) { bestD2 = d2; best = e; }
      }
      if (best) {
        const lx = best.x + (lead ? (best.vx || 0) * lead : 0);
        const ly = best.y + (lead ? (best.vy || 0) * lead : 0);
        return angleTo(x, y, lx, ly);
      }
      return p.facing;
    },

    nearestEnemies(x, y, range, count) {
      const r2 = range * range;
      const list = [];
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (e.dead) continue;
        const d2 = dist2(x, y, e.x, e.y);
        if (d2 <= r2) list.push({ e: e, d2: d2 });
      }
      list.sort((a, b) => a.d2 - b.d2);
      const out = [];
      for (let i = 0; i < Math.min(count, list.length); i++) out.push(list[i].e);
      return out;
    },

    randomEnemies(x, y, range, count) {
      const r2 = range * range;
      const list = [];
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (!e.dead && dist2(x, y, e.x, e.y) <= r2) list.push(e);
      }
      // Fisher-Yates partial shuffle
      const out = [];
      const n = Math.min(count, list.length);
      for (let i = 0; i < n; i++) {
        const j = i + Math.floor(Math.random() * (list.length - i));
        const tmp = list[i]; list[i] = list[j]; list[j] = tmp;
        out.push(list[i]);
      }
      return out;
    },

    /* ── Weapon Primitives called by content.js WEAPONS.fire ── */
    addProj(opts) {
      const pr = Object.assign({
        vx: opts.vx != null ? opts.vx : (opts.spd ? Math.cos(opts.ang || 0) * opts.spd : 0),
        vy: opts.vy != null ? opts.vy : (opts.spd ? Math.sin(opts.ang || 0) * opts.spd : 0),
        maxLife: opts.life || 1,
        delay: opts.delay || 0,
        pierce: opts.pierce != null ? opts.pierce : 0,
        rehit: opts.rehit || 0,
        crit: opts.crit || 0,
        rot: opts.ang || 0,
        startY: opts.y,
        hitMap: Object.create(null),
        novaDone: false
      }, opts);
      this.projs.push(pr);
    },

    addStrike(x, y, dmg, r, delay, color, chain, critBonus) {
      this.strikes.push({
        x: x, y: y, dmg: dmg, r: r, delay: delay || 0,
        color: color || '#bfe9ff', chain: chain || 0, critBonus: critBonus || 0
      });
    },

    auraHit(x, y, radius, dmg, knock, color, slow) {
      const near = Grid.query(x, y, radius + 68, _queryBuf);
      for (let i = 0; i < near.length; i++) {
        const e = near[i];
        if (e.dead) continue;
        if (dist(x, y, e.x, e.y) <= radius + e.r) {
          this.damageEnemy(e, dmg, { knock: knock, sx: x, sy: y, color: color });
          if (slow > 0) {
            e.slow = Math.max(e.slow, slow);
            e.slowT = Math.max(e.slowT, 0.7);
          }
        }
      }
    },

    healPlayer(amt, silent) {
      const p = this.player;
      if (!p || amt <= 0) return;
      const before = p.hp;
      p.hp = Math.min(p.maxHp, p.hp + amt);
      const gained = p.hp - before;
      if (!silent && gained >= 1) {
        FX.text(p.x, p.y - 22, '+' + Math.round(gained), '#6ee7b7', 15, -40);
      }
    },

    /* ── Damage, Combat & Death ── */
    damageEnemy(e, baseDmg, opts) {
      if (e.dead) return;
      const p = this.player;
      const critBonus = (opts && opts.critBonus) || 0;
      const isCrit = chance(p.critC + critBonus);
      const dmg = Math.max(1, baseDmg * p.dmgMul * (isCrit ? 2 : 1));

      e.hp -= dmg;
      e.flash = 0.11;
      this.dealt += dmg;

      // Knockback scaled by (1 - e.knock)
      const kBase = (opts && opts.knock) || 45;
      if (kBase > 0 && opts && opts.sx != null) {
        const kResist = e.boss ? 0.92 : (e.def.knock || 0);
        const k = kBase * (1 - kResist);
        if (k > 1) {
          const ang = angleTo(opts.sx, opts.sy, e.x, e.y);
          e.kx += Math.cos(ang) * k;
          e.ky += Math.sin(ang) * k;
        }
      }

      if (isCrit) {
        Sound.crit();
        FX.text(e.x + rand(-8, 8), e.y - e.r - 4, Math.round(dmg) + '!', '#ffd166', 17, -58);
      } else {
        Sound.hit();
        if (FX.texts.length < 75 || e.boss) {
          FX.text(e.x + rand(-8, 8), e.y - e.r - 2, String(Math.round(dmg)), '#ffffff', 13, -44);
        }
      }

      if (e.hp <= 0) this.killEnemy(e);
    },

    killEnemy(e) {
      if (e.dead) return;
      e.dead = true;
      this.kills++;
      Sound.kill();

      FX.blood(e.x, e.y, e.r * rand(0.65, 1.05), e.boss ? '#5c1438' : '#3a1438');
      FX.burst(e.x, e.y, e.boss ? 36 : (e.elite ? 16 : 6), e.color, 40, e.boss ? 260 : 140, 2, e.boss ? 7 : 4, 0.42, e.boss || e.elite);

      // Splitter splits into 2 mites
      if (e.def.split && !e.boss) {
        const diff = difficulty(this.time, this.endless);
        for (let i = 0; i < e.def.split; i++) {
          if (this.enemies.length >= 460) break;
          const ang = rand(0, Math.PI * 2);
          this._spawnEnemyAt('mite', e.x + Math.cos(ang) * 18, e.y + Math.sin(ang) * 18, diff, false);
        }
      }

      // Drop XP gem
      this.spawnPickup('xp', e.x, e.y, e.xp);

      // Gold coin drop
      if (e.boss) {
        // Boss guaranteed chest + banner
        this.spawnPickup('chest', e.x, e.y, 1);
        this._notifyBanner('頭目擊破！');
        Sound.chest();
        Cam.kick(14);
        if (this.activeBoss === e) this.activeBoss = null;
      } else {
        if (chance(e.def.gold || 0)) {
          this.spawnPickup('coin', e.x + rand(-10, 10), e.y + rand(-10, 10), randInt(4, 8));
        }
        if (e.elite) {
          this.spawnPickup('coin', e.x + rand(-12, 12), e.y + rand(-12, 12), randInt(6, 12));
          if (chance(0.14)) this.spawnPickup('chest', e.x, e.y, 1);
        }
        if (chance(0.019)) {
          this.spawnPickup('meat', e.x + rand(-10, 10), e.y + rand(-10, 10), 1);
        } else if (chance(0.008)) {
          this.spawnPickup('bomb', e.x + rand(-10, 10), e.y + rand(-10, 10), 1);
        }
      }
    },

    hurtPlayer(dmg, src) {
      const p = this.player;
      if (this.state !== 'playing') return;
      if (p.invuln > 0 || p.dashT > 0) return;
      if (dist(p.x, p.y, VILLAGE.x, VILLAGE.y) <= VILLAGE.minR) return;

      const d = Math.max(1, dmg - p.armor);
      p.hp = Math.max(0, p.hp - d);
      p.invuln = 0.75;
      this.taken++;

      if (src && p.armor > 0 && !src.dead) {
        const ang = angleTo(p.x, p.y, src.x, src.y);
        const kResist = src.boss ? 0.9 : (src.def && src.def.knock ? src.def.knock : 0);
        const push = (55 + p.armor * 6) * (1 - kResist);
        src.kx += Math.cos(ang) * push;
        src.ky += Math.sin(ang) * push;
      }

      FX.text(p.x, p.y - 20, '-' + Math.round(d), '#ff4d6d', 16, -50);
      FX.burst(p.x, p.y, 10, '#ff4d6d', 50, 160, 2, 5, 0.35, false);
      Sound.hurt();
      Cam.kick(8);
      Pad.rumble(180, 0.45, 0.75);

      if (p.hp <= 0) {
        if (p.revives > 0) {
          p.revives--;
          p.hp = p.maxHp * 0.55;
          p.invuln = 3.0;
          // 460-radius revival nova clearing bullets and knocking/blasting enemies
          this.eBullets.length = 0;
          FX.ring(p.x, p.y, 460, '#ffd166', 0.55, 10);
          FX.burst(p.x, p.y, 40, '#ffd166', 100, 360, 3, 8, 0.6, true);
          for (let i = this.enemies.length - 1; i >= 0; i--) {
            const e = this.enemies[i];
            if (dist(p.x, p.y, e.x, e.y) <= 460 + e.r) {
              this.damageEnemy(e, 140 * (1 + this.level * 0.08), { knock: 340, sx: p.x, sy: p.y, color: '#ffd166' });
            }
          }
          this._notifyBanner('不 屈');
          this._notifyToast('✨ 你不屈地站了起來（剩 ' + p.revives + ' 次）');
          Sound.evolve();
          Cam.kick(16);
        } else {
          this.state = 'gameover';
          Sound.die();
          this.saveBest();
          if (global.UI && global.UI.syncState) global.UI.syncState();
        }
      }
    },

    /* ── Spawning (§5.4) ── */
    _findSpawnPoint(forcedAng) {
      const p = this.player;
      const R = Math.max(Cam.halfW, Cam.halfH) * 1.25 + 60;
      const minVillR = this.villageR() + 36;
      for (let tries = 0; tries < 20; tries++) {
        const ang = forcedAng != null ? forcedAng + rand(-0.32, 0.32) : rand(0, Math.PI * 2);
        const rad = R + rand(0, 75);
        const x = p.x + Math.cos(ang) * rad;
        const y = p.y + Math.sin(ang) * rad;
        if (dist(x, y, VILLAGE.x, VILLAGE.y) > minVillR) return { x: x, y: y };
        if (forcedAng != null && tries > 6) forcedAng += 0.6;
      }
      const ang = rand(0, Math.PI * 2);
      const rad = Math.max(R, minVillR + 80);
      return { x: VILLAGE.x + Math.cos(ang) * rad, y: VILLAGE.y + Math.sin(ang) * rad };
    },

    _spawnEnemyAt(typeId, x, y, diff, allowElite) {
      const def = ENEMIES[typeId];
      if (!def) return null;
      const isElite = !!allowElite && chance(diff.elite);
      const hp = def.hp * diff.hpMul * (isElite ? 3.6 : 1);
      const dmg = def.dmg * diff.dmgMul * (isElite ? 1.35 : 1);
      const spd = def.spd * (isElite ? 1.08 : 1);
      const r = def.r * (isElite ? 1.32 : 1);
      const xp = def.xp * (isElite ? 6 : 1);
      const e = {
        id: _entId++,
        type: typeId,
        def: def,
        name: def.name,
        x: x, y: y, vx: 0, vy: 0, kx: 0, ky: 0,
        hp: hp, maxHp: hp, dmg: dmg, spd: spd, r: r, xp: xp,
        color: def.color,
        mass: (def.mass || 1) * (isElite ? 1.6 : 1),
        elite: isElite,
        boss: false,
        dead: false,
        flash: 0,
        hitCd: 0,
        slow: 0, slowT: 0,
        t: rand(0, 10),
        seed: rand(0, 100),
        aiState: 'chase',
        aiT: rand(1.4, 2.4),
        dashAng: 0,
        shootCd: rand(1.6, 2.8)
      };
      this.enemies.push(e);
      return e;
    },

    spawnEnemy(typeId, diff, forcedAng) {
      if (this.enemies.length >= 460) return null;
      const pt = this._findSpawnPoint(forcedAng);
      return this._spawnEnemyAt(typeId, pt.x, pt.y, diff, true);
    },

    spawnBoss(idx) {
      const def = BOSSES[idx % BOSSES.length];
      const cycle = Math.floor(idx / BOSSES.length);
      const hp = Math.round(def.hp * Math.pow(2.6, cycle));
      const dmg = Math.round(def.dmg * (1 + 0.5 * cycle));
      const pt = this._findSpawnPoint(null);
      const b = {
        id: _entId++,
        type: 'boss',
        bossIdx: idx,
        def: def,
        name: def.name,
        x: pt.x, y: pt.y, vx: 0, vy: 0, kx: 0, ky: 0,
        hp: hp, maxHp: hp, dmg: dmg, spd: def.spd, r: def.r, xp: def.xp,
        color: def.color,
        mass: 20,
        elite: false,
        boss: true,
        dead: false,
        flash: 0,
        hitCd: 0,
        slow: 0, slowT: 0,
        t: 0, seed: 0,
        bulletCd: rand(2.8, 4.0),
        dashCd: rand(7.0, 9.5),
        telegraph: 0,
        dashT: 0,
        dashAng: 0,
        summoned66: false,
        summoned33: false
      };
      this.enemies.push(b);
      this.activeBoss = b;

      this.barrierSuppress = 14;
      this.safeWarnShown = false;
      this._notifyToast('⚠ 頭目的氣息壓制了村莊結界（14 秒）');
      this._notifyBanner(def.name + ' 降臨');
      Sound.boss();
      Cam.kick(12);
      return b;
    },

    spawnPickup(kind, x, y, val) {
      if (kind === 'xp' && this.pickups.length > 260) {
        // Merge into an existing XP gem to preserve XP without unbounded entities
        for (let i = 0; i < this.pickups.length; i++) {
          const pk = this.pickups[i];
          if (pk.kind === 'xp' && !pk.mag) {
            pk.val += val;
            return;
          }
        }
      }
      this.pickups.push({
        kind: kind, x: x, y: y, val: val,
        vx: rand(-35, 35), vy: rand(-35, 35),
        mag: false, t: rand(0, 6)
      });
    },

    /* ── Upgrade Card Pool (§5.2) ── */
    buildChoices(n) {
      const count = n || 4;
      const result = [];
      const ownedWeapons = Object.create(null);
      for (let i = 0; i < this.weapons.length; i++) ownedWeapons[this.weapons[i].id] = this.weapons[i];

      // 1. Evolution cards have top priority — retain ALL available evolutions first
      for (let i = 0; i < this.weapons.length; i++) {
        const w = this.weapons[i];
        const evoId = EVOS[w.id];
        if (!evoId) continue;
        const evoDef = WEAPONS[evoId];
        const req = evoDef.req;
        const pLv = this.passives[req.passive] || 0;
        if (w.lv >= WEAPONS[w.id].max && pLv >= PASSIVES[req.passive].max && !ownedWeapons[evoId]) {
          result.push({ type: 'evolve', id: evoId, from: w.id });
        }
      }

      // 2. Build weighted candidate pool
      const pool = [];
      const ownedPassiveCount = Object.keys(this.passives).length;

      // Existing weapon upgrades (weight 3)
      for (let i = 0; i < this.weapons.length; i++) {
        const w = this.weapons[i];
        const def = WEAPONS[w.id];
        if (!def.evolved && w.lv < def.max) {
          pool.push({ type: 'weapon_up', id: w.id, nextLv: w.lv + 1, w: 3 });
        }
      }

      // Existing passive upgrades (weight 2.6)
      for (const pid in this.passives) {
        const lv = this.passives[pid];
        const def = PASSIVES[pid];
        if (lv < def.max) {
          pool.push({ type: 'passive_up', id: pid, nextLv: lv + 1, w: 2.6 });
        }
      }

      // New base weapons (max 6 weapons total; neither base nor evolved owned)
      if (this.weapons.length < 6) {
        const newW = this.level < 12 ? 3.4 : 2;
        for (let i = 0; i < BASE_WEAPONS.length; i++) {
          const bid = BASE_WEAPONS[i];
          const eid = EVOS[bid];
          if (!ownedWeapons[bid] && (!eid || !ownedWeapons[eid])) {
            pool.push({ type: 'weapon_new', id: bid, nextLv: 1, w: newW });
          }
        }
      }

      // New passives (max 6 passives total; weight 2.4)
      if (ownedPassiveCount < 6) {
        for (const pid in PASSIVES) {
          if (!this.passives[pid]) {
            pool.push({ type: 'passive_new', id: pid, nextLv: 1, w: 2.4 });
          }
        }
      }

      // Weighted sample without replacement up to count
      while (result.length < count && pool.length > 0) {
        const picked = pickWeighted(pool, item => item.w);
        const idx = pool.indexOf(picked);
        if (idx >= 0) pool.splice(idx, 1);
        result.push(picked);
      }

      // 3. Pad remaining slots with 50/50 rewardGold or rewardHeal
      while (result.length < count) {
        if (chance(0.5)) {
          result.push({ type: 'rewardGold', amt: 60 + this.level * 12 });
        } else {
          result.push({ type: 'rewardHeal' });
        }
      }

      return result.slice(0, count);
    },

    openLevelUp() {
      this.choices = this.buildChoices(4);
      this.state = 'levelup';
      Sound.level();
      if (global.UI && global.UI.openLevelUp) global.UI.openLevelUp(this.choices);
    },

    pickChoice(idx) {
      if (this.state !== 'levelup') return;
      const c = this.choices[idx];
      if (!c) return;

      const p = this.player;
      p.invuln = Math.max(p.invuln, 0.7);

      if (c.type === 'evolve') {
        const slot = this.weapons.find(w => w.id === c.from);
        if (slot) {
          slot.id = c.id;
          slot.lv = 1;
          slot.cd = 0.1;
        }
        this._notifyBanner('覺醒 · ' + WEAPONS[c.id].name);
        Sound.evolve();
      } else if (c.type === 'weapon_up') {
        const slot = this.weapons.find(w => w.id === c.id);
        if (slot) slot.lv = Math.min(WEAPONS[c.id].max, slot.lv + 1);
        Sound.click();
      } else if (c.type === 'weapon_new') {
        this.weapons.push({ id: c.id, lv: 1, cd: 0.2, auraR: 0, auraPulse: 0 });
        Sound.click();
      } else if (c.type === 'passive_up' || c.type === 'passive_new') {
        this.passives[c.id] = Math.min(PASSIVES[c.id].max, (this.passives[c.id] || 0) + 1);
        Sound.click();
      } else if (c.type === 'rewardGold') {
        this.gold += c.amt;
        this._notifyToast('💰 +' + c.amt + ' 金幣');
        Sound.coin();
      } else if (c.type === 'rewardHeal') {
        this.healPlayer(p.maxHp * 0.4, false);
        this._notifyToast('🍖 回復生命');
        Sound.heal();
      }

      this.recalc();
      this.pendingLevels = Math.max(0, this.pendingLevels - 1);
      if (this.pendingLevels > 0) {
        this.openLevelUp();
      } else {
        this.state = 'playing';
        if (global.UI && global.UI.syncState) global.UI.syncState();
      }
    },

    /* ── Main Simulation Tick ── */
    update(dt) {
      if (this.state !== 'playing') return;
      const p = this.player;
      this.time += dt;

      // Victory check at 15:00
      if (!this.endless && this.time >= VICTORY_TIME) {
        this.time = VICTORY_TIME;
        this.state = 'victory';
        Sound.win();
        this.saveBest();
        if (global.UI && global.UI.syncState) global.UI.syncState();
        return;
      }

      // 1. Player movement & dash
      if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
      if (p.dashCd > 0) p.dashCd = Math.max(0, p.dashCd - dt);

      if (p.dashT > 0) {
        p.dashT -= dt;
        p.vx = p.dashVx;
        p.vy = p.dashVy;
        p.trail.push({ x: p.x, y: p.y, life: 0.22 });
      } else {
        const mv = Input.getMoveVec();
        p.vx = mv.x * p.speed;
        p.vy = mv.y * p.speed;
        if (Math.hypot(mv.x, mv.y) > 0.05) {
          p.facing = Math.atan2(mv.y, mv.x);
          p.walkT += dt * 9;
        }
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      for (let i = p.trail.length - 1; i >= 0; i--) {
        p.trail[i].life -= dt;
        if (p.trail[i].life <= 0) p.trail.splice(i, 1);
      }

      // Passive HP regen
      if (p.regen > 0) this.healPlayer(p.regen * dt, true);

      // Update player aim angle
      p.aim = this.aimAngle(p.x, p.y, 0);

      // 2. Spawning (0..3s grace period)
      if (this.time >= 3) {
        const diff = difficulty(this.time, this.endless);

        // Regular enemies
        this.spawnAcc += diff.rate * dt;
        while (this.spawnAcc >= 1) {
          this.spawnAcc -= 1;
          if (this.enemies.length < diff.cap && this.enemies.length < 460) {
            const avail = SPAWN_LIST.filter(s => s.t <= this.time);
            const picked = pickWeighted(avail, s => s.w);
            if (picked) this.spawnEnemy(picked.id, diff, null);
          }
        }

        // One-sided swarm waves
        this.swarmTimer -= dt;
        if (this.swarmTimer <= 0) {
          this.swarmTimer = diff.swarmEvery;
          const sideAng = rand(0, Math.PI * 2);
          const avail = SPAWN_LIST.filter(s => s.t <= this.time);
          const swarmN = Math.min(26, Math.round(9 + (this.time / 60) * 2.2));
          for (let i = 0; i < swarmN; i++) {
            if (this.enemies.length >= 460) break;
            const picked = pickWeighted(avail, s => s.w);
            if (picked) this.spawnEnemy(picked.id, diff, sideAng);
          }
          this._notifyToast('⚠ 敵群從一侧襲來！');
        }

        // Bosses
        if (!this.endless) {
          if (this.bossIdx < 4 && this.time >= BOSS_EVERY[this.bossIdx]) {
            this.spawnBoss(this.bossIdx++);
          }
        } else if (this.time >= this.nextEndlessBoss) {
          this.spawnBoss(this.bossIdx++);
          this.nextEndlessBoss = this.time + 150;
        }
      }

      // 3. Rebuild Spatial Hash Grid
      Grid.clear();
      for (let i = 0; i < this.enemies.length; i++) {
        if (!this.enemies[i].dead) Grid.insert(this.enemies[i]);
      }

      // 4. Weapons fire
      for (let i = 0; i < this.weapons.length; i++) {
        const w = this.weapons[i];
        const def = WEAPONS[w.id];
        if (w.auraPulse > 0) w.auraPulse = Math.max(0, w.auraPulse - dt * 3);
        w.cd -= dt;
        if (w.cd <= 0) {
          const s = this.weaponStats(w);
          if (w.id === 'garlic' || w.id === 'sanctum') {
            w.auraR = s.radius * s.area;
            w.auraPulse = 1;
          }
          def.fire(this, w, s);
          w.cd = s.cd;
        }
      }

      // 5. Update Projectiles & Strikes
      this._updateProjectiles(dt);
      this._updateStrikes(dt);

      // 6. Update Enemies & Enemy Bullets
      this._updateEnemies(dt);
      this._updateEnemyBullets(dt);

      // 7. Village, Barrier & Safe Zone
      this.updateBarrier(dt);
      this.updateVillage(dt);
      this.updateSafeZone(dt);

      // 8. Pickups & Level-Up check
      this._updatePickups(dt);

      // 9. FX & Camera
      FX.update(dt);
      let aimOx = 0, aimOy = 0;
      const manualAim = this.getManualAimAngle();
      if (manualAim !== null) {
        aimOx = Math.cos(manualAim) * 34;
        aimOy = Math.sin(manualAim) * 34;
      }
      Cam.update(dt, p.x, p.y, aimOx, aimOy);

      if (this.pendingLevels > 0 && this.state === 'playing') {
        this.openLevelUp();
      }
    },

    _updateProjectiles(dt) {
      const p = this.player;
      for (let i = this.projs.length - 1; i >= 0; i--) {
        const pr = this.projs[i];
        if (pr.delay > 0) {
          pr.delay -= dt;
          if (pr.kind === 'slash') { pr.x = p.x; pr.y = p.y; }
          continue;
        }
        pr.life -= dt;
        if (pr.life <= 0) {
          if (pr.nova && !pr.novaDone) this._triggerProjNova(pr);
          this.projs.splice(i, 1);
          continue;
        }

        // Decrement per-enemy rehit timers
        if (pr.rehit > 0) {
          for (const id in pr.hitMap) {
            pr.hitMap[id] -= dt;
            if (pr.hitMap[id] <= 0) delete pr.hitMap[id];
          }
        }

        if (pr.kind === 'slash') {
          pr.x = p.x;
          pr.y = p.y;
          const ca = Math.cos(pr.ang), sa = Math.sin(pr.ang);
          const cx = pr.x + ca * (pr.len * 0.5);
          const cy = pr.y + sa * (pr.len * 0.5);
          const near = Grid.query(cx, cy, pr.len * 0.65 + pr.thick, _queryBuf);
          for (let j = 0; j < near.length; j++) {
            const e = near[j];
            if (e.dead || pr.hitMap[e.id] != null) continue;
            // Transform enemy center into slash local coordinates
            const dx = e.x - pr.x, dy = e.y - pr.y;
            const along = dx * ca + dy * sa;
            const perp = Math.abs(-dx * sa + dy * ca);
            if (along >= -e.r && along <= pr.len + e.r && perp <= pr.thick * 0.55 + e.r) {
              pr.hitMap[e.id] = pr.rehit || 99;
              this.damageEnemy(e, pr.dmg, { knock: 95, sx: pr.x, sy: pr.y, critBonus: pr.crit || 0 });
            }
          }
          continue;
        }

        // Homing bolts
        if (pr.homing) {
          const tg = this.nearestEnemies(pr.x, pr.y, 520, 1)[0];
          if (tg) {
            const want = angleTo(pr.x, pr.y, tg.x, tg.y);
            const diff = wrapAngle(want - pr.ang);
            pr.ang += clamp(diff, -pr.homing * dt, pr.homing * dt);
            pr.vx = Math.cos(pr.ang) * pr.spd;
            pr.vy = Math.sin(pr.ang) * pr.spd;
          }
        }

        if (pr.grav) pr.vy += pr.grav * dt;
        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;
        if (pr.spin) pr.rot += 11 * dt;
        else pr.rot = Math.atan2(pr.vy, pr.vx);

        if (pr.trail && chance(0.45)) {
          FX.particle(pr.x, pr.y, rand(-20, 20), rand(-20, 20), 2.5, pr.trail, 0.2, true);
        }

        // Quakeaxe landing nova
        if (pr.nova && !pr.novaDone && pr.vy > 0 && pr.y >= pr.startY + 45) {
          this._triggerProjNova(pr);
        }

        // Circle collision against enemies
        const near = Grid.query(pr.x, pr.y, (pr.r || 10) + 64, _queryBuf);
        let deadProj = false;
        for (let j = 0; j < near.length; j++) {
          const e = near[j];
          if (e.dead || pr.hitMap[e.id] != null) continue;
          const rr = (pr.r || 10) + e.r;
          if (dist2(pr.x, pr.y, e.x, e.y) <= rr * rr) {
            pr.hitMap[e.id] = pr.rehit || 99;
            this.damageEnemy(e, pr.dmg, { knock: 65, sx: pr.x - pr.vx * 0.05, sy: pr.y - pr.vy * 0.05, critBonus: pr.crit || 0 });
            if (pr.pierce <= 0) {
              deadProj = true;
              break;
            }
            pr.pierce--;
          }
        }
        if (deadProj) this.projs.splice(i, 1);
      }
    },

    _triggerProjNova(pr) {
      pr.novaDone = true;
      const nv = pr.nova;
      FX.ring(pr.x, pr.y, nv.r, nv.color, 0.4, 7);
      FX.burst(pr.x, pr.y, 18, nv.color, 80, 220, 3, 6, 0.42, true);
      Sound.boom();
      Cam.kick(6);
      const near = Grid.query(pr.x, pr.y, nv.r + 64, _queryBuf);
      for (let i = 0; i < near.length; i++) {
        const e = near[i];
        if (!e.dead && dist(pr.x, pr.y, e.x, e.y) <= nv.r + e.r) {
          this.damageEnemy(e, nv.dmg, { knock: 150, sx: pr.x, sy: pr.y });
        }
      }
    },

    _updateStrikes(dt) {
      for (let i = this.strikes.length - 1; i >= 0; i--) {
        const st = this.strikes[i];
        st.delay -= dt;
        if (st.delay > 0) continue;

        FX.bolt(st.x + rand(-28, 28), st.y - 420, st.x, st.y, st.color, 0.25);
        FX.ring(st.x, st.y, st.r, st.color, 0.32, 4);
        FX.burst(st.x, st.y, 12, st.color, 60, 180, 2, 5, 0.32, true);
        Sound.hit();

        const hitIds = Object.create(null);
        const near = Grid.query(st.x, st.y, st.r + 64, _queryBuf);
        for (let j = 0; j < near.length; j++) {
          const e = near[j];
          if (!e.dead && dist(st.x, st.y, e.x, e.y) <= st.r + e.r) {
            hitIds[e.id] = true;
            this.damageEnemy(e, st.dmg, { knock: 70, sx: st.x, sy: st.y, critBonus: st.critBonus });
          }
        }

        // Chain lightning for thunderspear
        if (st.chain > 0) {
          let cx = st.x, cy = st.y;
          for (let c = 0; c < st.chain; c++) {
            const cands = this.nearestEnemies(cx, cy, 240, 8);
            let nextT = null;
            for (let k = 0; k < cands.length; k++) {
              if (!hitIds[cands[k].id]) { nextT = cands[k]; break; }
            }
            if (!nextT) break;
            hitIds[nextT.id] = true;
            FX.bolt(cx, cy, nextT.x, nextT.y, st.color, 0.24);
            FX.burst(nextT.x, nextT.y, 6, st.color, 40, 120, 2, 4, 0.25, true);
            this.damageEnemy(nextT, st.dmg * 0.85, { knock: 45, sx: cx, sy: cy, critBonus: st.critBonus });
            cx = nextT.x; cy = nextT.y;
          }
        }

        this.strikes.splice(i, 1);
      }
    },

    _updateEnemies(dt) {
      const p = this.player;
      const blockR = this.effectiveBlockR();
      const barrierActive = this.isBarrierActive();
      const diff = difficulty(this.time, this.endless);
      let siege = 0;

      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        if (e.dead) { this.enemies.splice(i, 1); continue; }

        e.t += dt;
        if (e.flash > 0) e.flash = Math.max(0, e.flash - dt);
        if (e.hitCd > 0) e.hitCd = Math.max(0, e.hitCd - dt);
        if (e.slowT > 0) {
          e.slowT -= dt;
          if (e.slowT <= 0) e.slow = 0;
        }
        const slowMul = 1 - e.slow;

        // Relocate non-boss enemies farther than 2400 units
        const dp = dist(e.x, e.y, p.x, p.y);
        if (!e.boss && dp > 2400) {
          const pt = this._findSpawnPoint(null);
          e.x = pt.x; e.y = pt.y;
        }

        const angToP = angleTo(e.x, e.y, p.x, p.y);

        if (e.boss) {
          // Boss summons at 66% and 33% HP
          const ratio = e.hp / e.maxHp;
          if (!e.summoned66 && ratio <= 0.66) {
            e.summoned66 = true;
            this._summonBossMinions(e, diff);
          }
          if (!e.summoned33 && ratio <= 0.33) {
            e.summoned33 = true;
            this._summonBossMinions(e, diff);
          }

          // Boss radial volley (2.8..4.2s, 12..26 bullets)
          e.bulletCd -= dt;
          if (e.bulletCd <= 0) {
            e.bulletCd = rand(2.8, 4.2);
            const bCount = clamp(12 + (e.bossIdx % 5) * 3 + Math.floor(e.bossIdx / 5) * 2, 12, 26);
            const baseAng = angToP;
            for (let k = 0; k < bCount; k++) {
              const ba = baseAng + (Math.PI * 2 * k) / bCount;
              this.eBullets.push({
                x: e.x + Math.cos(ba) * (e.r * 0.7),
                y: e.y + Math.sin(ba) * (e.r * 0.7),
                vx: Math.cos(ba) * 215,
                vy: Math.sin(ba) * 215,
                r: 7, dmg: e.dmg * 0.75, life: 4.5, color: e.color
              });
            }
          }

          // Boss charge dash (every 7..10s: 0.75s red flash telegraph -> 0.55s dash at 4.2x speed)
          if (e.telegraph > 0) {
            e.telegraph -= dt;
            e.vx = 0; e.vy = 0;
            if (e.telegraph <= 0) {
              e.dashT = 0.55;
              e.dashAng = angToP;
              Sound.dash();
            }
          } else if (e.dashT > 0) {
            e.dashT -= dt;
            e.vx = Math.cos(e.dashAng) * e.spd * 4.2 * slowMul;
            e.vy = Math.sin(e.dashAng) * e.spd * 4.2 * slowMul;
            if (chance(0.5)) FX.particle(e.x, e.y, 0, 0, e.r * 0.45, '#ff4d6d', 0.22, true);
          } else {
            e.dashCd -= dt;
            if (e.dashCd <= 0) {
              e.dashCd = rand(7, 10);
              e.telegraph = 0.75;
            }
            e.vx = Math.cos(angToP) * e.spd * slowMul;
            e.vy = Math.sin(angToP) * e.spd * slowMul;
          }
        } else if (e.def.ai === 'dash') {
          // Spider: chase -> brief pause -> 192 speed dash
          e.aiT -= dt;
          if (e.aiState === 'chase') {
            e.vx = Math.cos(angToP) * e.spd * slowMul;
            e.vy = Math.sin(angToP) * e.spd * slowMul;
            if (e.aiT <= 0 && dp < 340) {
              e.aiState = 'windup';
              e.aiT = 0.35;
              e.dashAng = angToP;
            }
          } else if (e.aiState === 'windup') {
            e.vx = 0; e.vy = 0;
            if (e.aiT <= 0) {
              e.aiState = 'dash';
              e.aiT = 0.45;
              e.dashAng = angToP;
            }
          } else {
            e.vx = Math.cos(e.dashAng) * 192 * slowMul;
            e.vy = Math.sin(e.dashAng) * 192 * slowMul;
            if (e.aiT <= 0) {
              e.aiState = 'chase';
              e.aiT = rand(1.6, 2.5);
            }
          }
        } else if (e.def.ai === 'shooter') {
          // Witch: maintain distance, fire magic bolt every 2.0..3.2s
          if (dp > 280) {
            e.vx = Math.cos(angToP) * e.spd * slowMul;
            e.vy = Math.sin(angToP) * e.spd * slowMul;
          } else if (dp < 170) {
            e.vx = -Math.cos(angToP) * e.spd * 0.75 * slowMul;
            e.vy = -Math.sin(angToP) * e.spd * 0.75 * slowMul;
          } else {
            const strafe = angToP + (e.seed > 50 ? Math.PI / 2 : -Math.PI / 2);
            e.vx = Math.cos(strafe) * e.spd * 0.45 * slowMul;
            e.vy = Math.sin(strafe) * e.spd * 0.45 * slowMul;
          }
          e.shootCd -= dt;
          if (e.shootCd <= 0 && dp < 560) {
            e.shootCd = rand(2.0, 3.2);
            this.eBullets.push({
              x: e.x, y: e.y,
              vx: Math.cos(angToP) * 210,
              vy: Math.sin(angToP) * 210,
              r: 6, dmg: e.dmg, life: 3.6, color: '#5bb8d8'
            });
          }
        } else {
          // Chase (with optional bat wobble)
          let moveAng = angToP;
          if (e.def.wob) {
            moveAng += Math.sin(e.t * 6 + e.seed) * 0.45 * (e.def.wob / 3.0);
          }
          e.vx = Math.cos(moveAng) * e.spd * slowMul;
          e.vy = Math.sin(moveAng) * e.spd * slowMul;
        }

        // Apply movement + knockback decay
        e.x += (e.vx + e.kx) * dt;
        e.y += (e.vy + e.ky) * dt;
        const kDecay = Math.exp(-9 * dt);
        e.kx *= kDecay;
        e.ky *= kDecay;

        // Soft neighbor separation
        const near = Grid.query(e.x, e.y, e.r * 2.2, _queryBuf);
        for (let j = 0; j < near.length; j++) {
          const o = near[j];
          if (o === e || o.dead) continue;
          const dx = e.x - o.x, dy = e.y - o.y;
          const minD = e.r + o.r;
          const d2 = dx * dx + dy * dy;
          if (d2 > 0.01 && d2 < minD * minD) {
            const d = Math.sqrt(d2);
            const push = ((minD - d) / minD) * 0.45 * (o.mass / (e.mass + o.mass));
            e.x += (dx / d) * push * 14;
            e.y += (dy / d) * push * 14;
          }
        }

        // Village barrier / absolute safe zone repulsion
        const dv = dist(e.x, e.y, VILLAGE.x, VILLAGE.y);
        const minAllow = blockR + e.r;
        if (dv < minAllow) {
          const angOut = dv > 0.01 ? angleTo(VILLAGE.x, VILLAGE.y, e.x, e.y) : rand(0, Math.PI * 2);
          e.x = VILLAGE.x + Math.cos(angOut) * minAllow;
          e.y = VILLAGE.y + Math.sin(angOut) * minAllow;
          if (barrierActive) siege++;
        } else if (barrierActive && dv <= minAllow + 18) {
          siege++;
        }

        // Contact damage against player
        if (e.hitCd <= 0) {
          const rr = e.r + p.r - 2;
          if (dist2(e.x, e.y, p.x, p.y) <= rr * rr) {
            this.hurtPlayer(e.dmg, e);
            e.hitCd = 0.55;
          }
        }
      }

      this.siegeCount = siege;
      if (this.activeBoss && this.activeBoss.dead) this.activeBoss = null;
    },

    _summonBossMinions(boss, diff) {
      const avail = SPAWN_LIST.filter(s => s.t <= this.time);
      for (let i = 0; i < 7; i++) {
        if (this.enemies.length >= 460) break;
        const picked = pickWeighted(avail, s => s.w);
        const ang = (Math.PI * 2 * i) / 7 + rand(-0.2, 0.2);
        const x = boss.x + Math.cos(ang) * (boss.r + 45);
        const y = boss.y + Math.sin(ang) * (boss.r + 45);
        if (dist(x, y, VILLAGE.x, VILLAGE.y) > VILLAGE.minR + 24) {
          this._spawnEnemyAt(picked ? picked.id : 'bat', x, y, diff, false);
        }
      }
      this._notifyToast('頭目召喚了爪牙！');
    },

    _updateEnemyBullets(dt) {
      const p = this.player;
      const blockR = this.effectiveBlockR();
      for (let i = this.eBullets.length - 1; i >= 0; i--) {
        const b = this.eBullets[i];
        b.life -= dt;
        if (b.life <= 0) { this.eBullets.splice(i, 1); continue; }
        b.x += b.vx * dt;
        b.y += b.vy * dt;

        // Blocked by village barrier or safe zone
        if (dist(b.x, b.y, VILLAGE.x, VILLAGE.y) <= blockR + b.r) {
          FX.burst(b.x, b.y, 4, '#6fe7ff', 30, 90, 2, 3.5, 0.22, true);
          this.eBullets.splice(i, 1);
          continue;
        }

        const rr = b.r + p.r - 2;
        if (dist2(b.x, b.y, p.x, p.y) <= rr * rr) {
          this.hurtPlayer(b.dmg, null);
          this.eBullets.splice(i, 1);
        }
      }
    },

    _updatePickups(dt) {
      const p = this.player;
      const pickR2 = p.pickR * p.pickR;
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        const pk = this.pickups[i];
        pk.t += dt;
        pk.x += pk.vx * dt;
        pk.y += pk.vy * dt;
        pk.vx *= Math.exp(-6 * dt);
        pk.vy *= Math.exp(-6 * dt);

        const d2 = dist2(pk.x, pk.y, p.x, p.y);
        if (pk.kind === 'xp' || pk.kind === 'coin') {
          if (d2 <= pickR2) pk.mag = true;
        } else if (d2 <= Math.pow(Math.max(46, p.pickR * 0.45), 2)) {
          pk.mag = true;
        }

        if (pk.mag) {
          const ang = angleTo(pk.x, pk.y, p.x, p.y);
          const pull = 460;
          pk.x += Math.cos(ang) * pull * dt;
          pk.y += Math.sin(ang) * pull * dt;
        }

        if (d2 <= (p.r + 16) * (p.r + 16)) {
          this._collectPickup(pk);
          this.pickups.splice(i, 1);
        }
      }
    },

    _collectPickup(pk) {
      const p = this.player;
      if (pk.kind === 'xp') {
        this.xp += pk.val;
        Sound.gem();
        while (this.xp >= this.xpNext) {
          this.xp -= this.xpNext;
          this.level++;
          this.xpNext = nextXp(this.level);
          this.pendingLevels++;
        }
      } else if (pk.kind === 'coin') {
        this.gold += pk.val;
        Sound.coin();
      } else if (pk.kind === 'meat') {
        this.healPlayer(p.maxHp * 0.30, false);
        this._notifyToast('🍖 回復生命');
        Sound.heal();
      } else if (pk.kind === 'bomb') {
        this.triggerHolyBomb(p.x, p.y);
      } else if (pk.kind === 'chest') {
        for (let i = 0; i < 8; i++) {
          const ang = (Math.PI * 2 * i) / 8 + rand(-0.2, 0.2);
          const coin = {
            kind: 'coin', x: pk.x, y: pk.y, val: randInt(6, 18),
            vx: Math.cos(ang) * rand(90, 170), vy: Math.sin(ang) * rand(90, 170),
            mag: false, t: rand(0, 5)
          };
          this.pickups.push(coin);
        }
        this.pendingLevels++;
        this._notifyToast('🎁 開啟寶箱：獲得金幣與一次強化！');
        Sound.chest();
      }
    },

    /* ── Summary & Best Record (§5.7) ── */
    summary() {
      const wParts = this.weapons.map(w => {
        const def = WEAPONS[w.id];
        return def.evolved ? (def.icon + def.name + '★') : (def.icon + def.name + ' Lv.' + w.lv);
      });
      const pParts = Object.keys(this.passives).map(pid => PASSIVES[pid].icon + PASSIVES[pid].name + ' Lv.' + this.passives[pid]);
      return {
        time: this.time,
        kills: this.kills,
        gold: Math.round(this.gold),
        level: this.level,
        dealt: Math.round(this.dealt),
        taken: this.taken,
        char: this.char ? this.char.name : '',
        weapons: wParts.concat(pParts).join(' · ') || '無'
      };
    },

    loadBest() {
      try {
        const raw = localStorage.getItem('nightfall_best_v1');
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    },

    saveBest() {
      const cur = this.summary();
      const prev = this.loadBest();
      const better = !prev
        || cur.time > prev.time + 0.5
        || (Math.abs(cur.time - prev.time) < 0.5 && cur.kills > prev.kills);
      if (better) {
        try {
          localStorage.setItem('nightfall_best_v1', JSON.stringify(cur));
        } catch (e) {}
      }
      return better;
    }
  };

  global.Game = Game;
})(typeof window !== 'undefined' ? window : globalThis);
