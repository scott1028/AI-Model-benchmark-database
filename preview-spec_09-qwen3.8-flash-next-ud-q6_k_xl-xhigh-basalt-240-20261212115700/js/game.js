'use strict';
/* ═══════════════ game.js ─ 遊戲狀態 / 實體邏輯 ═══════════════ */

let UID = 1;

const Game = {
  state: 'menu',
  char: CHARS[0],
  time: 0, kills: 0, gold: 0, level: 1, xp: 0, xpNext: 0, pending: 0,
  endless: false, victoryShown: false,
  player: null,
  enemies: [], projs: [], strikes: [], novas: [], orbs: [], coins: [], drops: [], eprojs: [],
  grid: new Grid(56), _q: [], _q2: [],
  boss: null, bossIdx: 0, nextBossAt: BOSS_EVERY[0],
  spawnAcc: 0, swarmTimer: 14, wave: 1,
  dealt: 0, taken: 0, bestComboT: 0,

  /* ───────── 生命週期 ───────── */
  reset(char) {
    this.char = char || CHARS[0];
    const c = this.char;
    this.time = 0; this.kills = 0; this.gold = 0; this.level = 1; this.xp = 0; this.pending = 0;
    this.endless = false; this.victoryShown = false;
    this.enemies.length = 0; this.projs.length = 0; this.strikes.length = 0;
    this.novas.length = 0; this.orbs.length = 0; this.coins.length = 0; this.drops.length = 0;
    this.eprojs.length = 0;
    this.boss = null; this.bossIdx = 0; this.nextBossAt = BOSS_EVERY[0];
    this.spawnAcc = 0; this.swarmTimer = 14; this.wave = 1;
    this.barrierDown = 0; this.barrierHp = 1; this.siege = 0;
    this.dealt = 0; this.taken = 0;
    FX.reset();
    Cam.x = 0; Cam.y = 0; Cam.shake = 0;

    const p = {
      x: 0, y: 0, vx: 0, vy: 0, aim: 0, aimX: 1, aimY: 0, moving: false, anim: 0,
      maxhp: c.hp, hp: c.hp, invuln: 1.2, hitFlash: 0, dashT: 0, dashCd: 0, revives: c.revives || 1,
      weapons: [{ id: c.weapon, lv: 1, timer: 0.35 }], passives: {}, trail: [],
      gear: { weapon: 0, armor: 0, boots: 0, trinket: 0 }, items: { potion: 0, town: 0 }, restCd: 0,
      safeT: VILLAGE.stayT,               /* seconds left inside the absolute safe core */
      dmgMul: 1, speed: c.spd, cdMul: c.cdMul || 1, areaMul: c.areaMul || 1,
      armor: c.armor || 0, pickR: 92, regen: 0, critC: 0.05, critM: 2, amount: 0
    };
    this.xpNext = this.nextXp(1);
    this.player = p;
    this.recalc();
  },

  nextXp(lv) { return Math.floor(4 + lv * 2.4 + Math.pow(lv, 1.55)); },

  recalc() {
    const p = this.player, c = this.char, s = p.passives, g = p.gear;
    p.dmgMul = (1 + 0.12 * (s.might || 0)) * (1 + 0.08 * (g.weapon || 0));
    p.speed = c.spd * (1 + 0.08 * (s.swift || 0)) * (1 + 0.06 * (g.boots || 0));
    p.cdMul = (c.cdMul || 1) * Math.max(0.5, 1 - 0.07 * (s.cooldown || 0));
    p.areaMul = (c.areaMul || 1) * (1 + 0.10 * (s.area || 0));
    p.armor = (c.armor || 0) + 2.4 * (s.armor || 0) + 2 * (g.armor || 0);
    p.pickR = 92 * (1 + 0.30 * (s.magnet || 0)) * (1 + 0.12 * (g.trinket || 0));
    p.regen = 0.6 * (s.regen || 0);
    p.critC = 0.05 + 0.07 * (s.crit || 0) + 0.04 * (g.trinket || 0);
    p.amount = s.amount || 0;
  },

  /* ───────── 主更新 ───────── */
  update(dt) {
    const p = this.player;
    this.time += dt;

    this.updatePlayer(dt);

    /* 空間網格（本幀所有碰撞判定共用） */
    this.grid.clear();
    for (let i = 0; i < this.enemies.length; i++) this.grid.insert(this.enemies[i]);
    this.separate();

    this.updateWeapons(dt);
    this.updateProjectiles(dt);
    this.updateStrikes(dt);
    this.updateNovas(dt);

    this.updateEnemies(dt);
    this.collideEnemies(dt);
    this.updateEnemyProjectiles(dt);
    this.updatePickups(dt);
    this.updateVillage(dt);
    this.spawnUpdate(dt);

    /* 死亡整理 */
    let n = 0;
    for (let i = 0; i < this.enemies.length; i++) if (!this.enemies[i].dead) this.enemies[n++] = this.enemies[i];
    this.enemies.length = n;
    n = 0;
    for (let i = 0; i < this.projs.length; i++) if (!this.projs[i].dead) this.projs[n++] = this.projs[i];
    this.projs.length = n;

    /* 升級 / 結果判定 */
    if (p.regen > 0 && p.hp < p.maxhp) this.healPlayer(p.regen * dt, true);
    if (this.pending > 0 && this.state === 'playing') { this.pending--; UI.openLevelUp(); return; }
    if (!this.endless && !this.victoryShown && this.time >= VICTORY_TIME) { this.victoryShown = true; UI.openVictory(); }

    this.ambient(dt);
    Cam.follow(p.x, p.y, dt);
  },

  /* 飄浮的灰燼與微光，純裝飾 */
  ambient(dt) {
    const v = Cam.view();
    this.ambT = (this.ambT || 0) - dt;
    if (this.ambT > 0) return;
    this.ambT = 0.07;
    const x = rand(v.x0, v.x1), y = rand(v.y0, v.y1);
    const hot = Math.random() < 0.25;
    FX.part(x, y, rand(-8, 8), hot ? rand(-46, -22) : rand(-14, 6), rand(1.6, 3.4), hot ? rand(1.4, 2.6) : rand(1, 2),
      hot ? 'rgba(255,178,102,.85)' : 'rgba(196,186,226,.5)', hot ? 'ember' : 'mote');
  },

  updatePlayer(dt) {
    const p = this.player, a = Input.axis();
    p.moving = a.len > 0.05;
    const mw = Input.aimWorld();                     /* 有滑鼠就用滑鼠當準心 */
    if (mw) {
      p.aim = Math.atan2(mw.y - p.y, mw.x - p.x);
      p.aimX = Math.cos(p.aim); p.aimY = Math.sin(p.aim);
    } else if (p.moving) {
      const l = Math.hypot(a.x, a.y) || 1;
      p.aimX = a.x / l; p.aimY = a.y / l;
      p.aim = Math.atan2(p.aimY, p.aimX);
    }
    p.restCd = Math.max(0, p.restCd - dt);
    let spd = p.speed;
    if (Input.takeDash() && p.dashCd <= 0 && p.moving) {
      p.dashT = 0.19; p.dashCd = 3.2; p.invuln = Math.max(p.invuln, 0.3);
      Sound.dash(); FX.ring(p.x, p.y, 46, 'rgba(180,220,255,.9)');
    }
    if (p.dashT > 0) {
      p.dashT -= dt; spd *= 3.4;
      FX.part(p.x, p.y, rand(-20, 20), rand(-20, 20), 0.25, 12, 'rgba(150,200,255,.5)', 'smoke');
      p.trail.push({ x: p.x, y: p.y, life: 0.3 });
    }
    for (let i = p.trail.length - 1; i >= 0; i--) { p.trail[i].life -= dt; if (p.trail[i].life <= 0) p.trail.splice(i, 1); }
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.vx = lerp(p.vx, a.x * spd, 1 - Math.pow(0.0001, dt));
    p.vy = lerp(p.vy, a.y * spd, 1 - Math.pow(0.0001, dt));
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.moving) p.anim += dt * (p.dashT > 0 ? 22 : 11);
    p.invuln = Math.max(0, p.invuln - dt);
    p.hitFlash = Math.max(0, p.hitFlash - dt * 4);
  },

  updateWeapons(dt) {
    const p = this.player;
    for (let i = 0; i < p.weapons.length; i++) {
      const w = p.weapons[i], def = WEAPONS[w.id];
      w.timer -= dt;
      if (w.timer > 0) continue;
      const s = def.stats(w.lv);
      s.dmg *= p.dmgMul;
      s.area = (s.area === undefined ? 1 : s.area) * p.areaMul;
      if (def.auto) s.count = Math.min(16, (s.count || 1) + p.amount);
      def.fire(this, w, s);
      w.timer = Math.max(0.08, s.cd * p.cdMul);
    }
  },

  /* ───────── 武器用的工具函式 ───────── */
  aimAngle(x, y, spread) {
    if (Input.aiming()) return this.player.aim + rand(-spread || 0, spread || 0);
    const t = this.nearestEnemies(x, y, 950, 1)[0];
    return t ? angleTo(x, y, t.x, t.y) + rand(-spread || 0, spread || 0) : this.player.aim;
  },
  /* 追蹤系武器：先取準心方向附近的敵人，不夠再補其他的 */
  aimTargets(x, y, maxR, n) {
    const all = this.nearestEnemies(x, y, maxR, Math.max(n, 8));
    if (!Input.aiming() || !all.length) return all.slice(0, n);
    const aim = this.player.aim, inCone = [], out = [];
    for (let i = 0; i < all.length; i++) {
      let d = Math.abs(((angleTo(x, y, all[i].x, all[i].y) - aim + Math.PI * 3) % TAU) - Math.PI);
      (d < 1.15 ? inCone : out).push(all[i]);
    }
    return inCone.concat(out).slice(0, n);
  },
  nearestEnemies(x, y, maxR, n) {
    const out = [], dmax = maxR * maxR;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.dead) continue;
      const d = dist2(x, y, e.x, e.y);
      if (d > dmax) continue;
      if (out.length < n) { out.push(e); if (out.length === n) out.sort((a, b) => dist2(x, y, a.x, a.y) - dist2(x, y, b.x, b.y)); }
      else {
        let worst = -1, wd = -1;
        for (let k = 0; k < n; k++) { const dd = dist2(x, y, out[k].x, out[k].y); if (dd > wd) { wd = dd; worst = k; } }
        if (d < wd) out[worst] = e;
      }
    }
    out.sort((a, b) => dist2(x, y, a.x, a.y) - dist2(x, y, b.x, b.y));
    return out;
  },
  randomEnemies(x, y, r, n) {
    const cand = [], dmax = r * r;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.dead && dist2(x, y, e.x, e.y) < dmax) cand.push(e);
    }
    for (let i = cand.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = cand[i]; cand[i] = cand[j]; cand[j] = t; }
    return cand.slice(0, n);
  },

  addProj(cfg) {
    const p = {
      kind: cfg.kind, x: cfg.x, y: cfg.y, vx: cfg.vx || 0, vy: cfg.vy || 0,
      dmg: cfg.dmg, r: cfg.r || 8, life: cfg.life || 1, maxLife: cfg.life || 1,
      pierce: cfg.pierce === undefined ? 0 : cfg.pierce, rehit: cfg.rehit || 0,
      delay: cfg.delay || 0, color: cfg.color || '#fff', trail: cfg.trail || null,
      grav: cfg.grav || 0, homing: cfg.homing || 0, spin: !!cfg.spin, rot: rand(TAU),
      crit: cfg.crit || 0, nova: cfg.nova || null, len: cfg.len || 0, thick: cfg.thick || 0,
      ang: cfg.ang || 0, cos: Math.cos(cfg.ang || 0), sin: Math.sin(cfg.ang || 0), seen: new Map()
    };
    if (cfg.spd) { p.vx = Math.cos(p.ang) * cfg.spd; p.vy = Math.sin(p.ang) * cfg.spd; }
    if (p.kind === 'slash') {
      p.x += Math.cos(p.ang) * p.len * 0.42; p.y += Math.sin(p.ang) * p.len * 0.42;
    }
    this.projs.push(p);
    return p;
  },

  addStrike(x, y, dmg, r, delay, color, chain, critBonus) {
    this.strikes.push({ x: x, y: y, dmg: dmg, r: r, t: delay || 0, color: color, life: 0.34, done: false, chain: chain || 0, crit: critBonus || 0, from: null });
  },

  addNova(x, y, r, dmg, color) {
    this.novas.push({ x: x, y: y, r: 12, maxR: r, dmg: dmg, grow: r * 3.6, color: color || '#ffd08a', hit: new Map(), thick: 46 });
  },

  auraHit(x, y, radius, dmg, knock, color, slow) {
    const q = this.grid.queryRect(x - radius, y - radius, x + radius, y + radius, this._q);
    let hits = 0;
    for (let i = 0; i < q.length; i++) {
      const e = q[i];
      if (e.dead) continue;
      const d = dist(x, y, e.x, e.y);
      if (d > radius + e.r) continue;
      this.damageEnemy(e, dmg, { color: color });
      if (!e.dead && knock) {
        const a = angleTo(x, y, e.x, e.y), k = knock * (1 - (e.knock || 0));
        e.kx += Math.cos(a) * k; e.ky += Math.sin(a) * k;
      }
      if (slow) { e.slowT = 0.9; e.slowAmt = slow; }
      hits++;
    }
    if (hits) FX.ring(x, y, radius, rgba(color, 0.22));
    return hits;
  },

  /* ───────── 彈頭 ───────── */
  updateProjectiles(dt) {
    const ps = this.projs;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      if (p.dead) continue;
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.life -= dt;
      if (p.life <= 0) {
        p.dead = true;
        if (p.nova) this.addNova(p.x, p.y, p.nova.r, p.nova.dmg, p.nova.color);
        continue;
      }
      if (p.homing) {
        const t = this.nearestEnemies(p.x, p.y, 620, 1)[0];
        if (t) {
          const want = angleTo(p.x, p.y, t.x, t.y);
          let cur = Math.atan2(p.vy, p.vx);
          let diff = ((want - cur + Math.PI * 3) % TAU) - Math.PI;
          cur += clamp(diff, -p.homing * dt, p.homing * dt);
          const sp = Math.hypot(p.vx, p.vy);
          p.vx = Math.cos(cur) * sp; p.vy = Math.sin(cur) * sp;
          p.ang = cur;
        }
      }
      if (p.grav) p.vy += p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.spin) p.rot += dt * 13;
      if (p.trail && Math.random() < 0.5) FX.part(p.x, p.y, 0, 0, 0.2, p.r * 0.8, rgba(p.trail, 0.5), 'smoke');

      /* 碰撞 */
      const rad = (p.kind === 'slash' ? Math.max(p.len, p.thick) : p.r) + 34;
      const q = this.grid.queryRect(p.x - rad, p.y - rad, p.x + rad, p.y + rad, this._q);
      for (let k = 0; k < q.length; k++) {
        const e = q[k];
        if (e.dead) continue;
        let hit = false;
        if (p.kind === 'slash') {
          const dx = e.x - p.x, dy = e.y - p.y;
          const lx = dx * p.cos + dy * p.sin, ly = -dx * p.sin + dy * p.cos;
          hit = Math.abs(lx) < p.len * 0.5 + e.r && Math.abs(ly) < p.thick * 0.5 + e.r;
        } else {
          const rr = p.r + e.r;
          hit = dist2(p.x, p.y, e.x, e.y) < rr * rr;
        }
        if (!hit) continue;
        const nowT = performance.now() / 1000;
        const last = p.seen.get(e.uid);
        if (last !== undefined && (p.rehit <= 0 || nowT - last < p.rehit)) continue;
        p.seen.set(e.uid, nowT);
        this.damageEnemy(e, p.dmg, { color: p.color, critBonus: p.crit });
        if (p.pierce > 0) p.pierce--;
        else if (p.rehit <= 0) {
          p.dead = true;
          FX.spark(p.x, p.y, 5, p.color);
          Sound.hit();
          break;
        }
      }
    }
  },

  updateStrikes(dt) {
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i];
      if (!s.done) {
        s.t -= dt;
        if (s.t <= 0) {
          s.done = true;
          FX.spark(s.x, s.y, 12, s.color);
          FX.ring(s.x, s.y, s.r, rgba(s.color, 0.7));
          Cam.kick(2.5);
          Sound.crit();
          const q = this.grid.queryRect(s.x - s.r, s.y - s.r, s.x + s.r, s.y + s.r, this._q);
          for (let k = 0; k < q.length; k++) {
            const e = q[k];
            if (!e.dead && dist2(s.x, s.y, e.x, e.y) < (s.r + e.r) * (s.r + e.r)) {
              this.damageEnemy(e, s.dmg, { color: s.color, critBonus: s.crit });
            }
          }
          if (s.chain > 0) {
            const near = this.nearestEnemies(s.x, s.y, 210, s.chain + 1);
            for (let k = 0; k < near.length && k < s.chain; k++) {
              const e = near[k];
              const ns = { x: e.x, y: e.y, dmg: s.dmg * 0.6, r: s.r * 0.8, t: 0.05 + k * 0.04, color: s.color, life: 0.34, done: false, chain: 0, crit: s.crit, from: { x: s.x, y: s.y } };
              this.strikes.push(ns);
            }
          }
        }
      } else {
        s.life -= dt;
        if (s.life <= 0) this.strikes.splice(i, 1);
      }
    }
  },

  updateNovas(dt) {
    for (let i = this.novas.length - 1; i >= 0; i--) {
      const n = this.novas[i];
      n.r += n.grow * dt;
      if (n.r > n.maxR + n.thick) { this.novas.splice(i, 1); continue; }
      const q = this.grid.queryRect(n.x - n.r, n.y - n.r, n.x + n.r, n.y + n.r, this._q);
      for (let k = 0; k < q.length; k++) {
        const e = q[k];
        if (e.dead || n.hit.has(e.uid)) continue;
        const d = dist(n.x, n.y, e.x, e.y);
        if (d <= n.r + e.r) { n.hit.set(e.uid, 1); this.damageEnemy(e, n.dmg, { color: n.color }); }
      }
    }
  },

  /* ───────── 敵人 ───────── */
  spawn(type, x, y, opts) {
    if (this.enemies.length > 460) return null;
    const def = ENEMIES[type];
    const d = difficulty(this.time, this.endless);
    opts = opts || {};
    const elite = opts.elite !== undefined ? opts.elite : chance(d.elite);
    const hpMul = d.hpMul * (elite ? 3.6 : 1) * (opts.hpMul || 1);
    const e = {
      uid: UID++, type: type, def: def, x: x, y: y, vx: 0, vy: 0, kx: 0, ky: 0,
      r: def.r * (elite ? 1.32 : 1), elite: elite,
      maxhp: def.hp * hpMul, hp: def.hp * hpMul,
      dmg: def.dmg * d.dmgMul * (elite ? 1.35 : 1),
      spd: def.spd * (elite ? 1.08 : 1) * rand(0.92, 1.08),
      xp: Math.ceil(def.xp * (elite ? 6 : 1)), knock: def.knock || 0, mass: def.mass || 1,
      ai: def.ai, flash: 0, anim: rand(TAU), phase: rand(TAU), hitCd: 0, slowT: 0, slowAmt: 0,
      dashT: rand(0.4, 1.6), dashing: 0, fireT: rand(0.8, 2.4), dead: false
    };
    this.enemies.push(e);
    return e;
  },

  spawnAround(type, opts) {
    const v = Cam.view();
    const R = Math.max(v.hw, v.hh) * 1.25 + 60;
    let a = rand(TAU), x = 0, y = 0;
    /* 不在結界裡生成，否則村莊會變成刷怪點 */
    const vr = this.villageR() + 40, vr2 = vr * vr;
    for (let i = 0; i < 6; i++) {
      a = rand(TAU);
      x = this.player.x + Math.cos(a) * R; y = this.player.y + Math.sin(a) * R;
      if (dist2(x, y, VILLAGE.x, VILLAGE.y) > vr2) break;
    }
    return this.spawn(type, x, y, opts);
  },

  spawnBoss() {
    const i = Math.min(this.bossIdx, BOSSES.length - 1);
    const b = BOSSES[i];
    const loop = Math.floor(this.bossIdx / BOSSES.length);
    const v = Cam.view();
    const R = Math.max(v.hw, v.hh) * 1.15;
    const a = rand(TAU);
    const x = this.player.x + Math.cos(a) * R, y = this.player.y + Math.sin(a) * R;
    const scale = (1 + loop * 1.6) * (1 + difficulty(this.time, this.endless).hpMul * 0.12);
    const e = {
      uid: UID++, type: 'boss', def: b, x: x, y: y, vx: 0, vy: 0, kx: 0, ky: 0,
      r: b.r, elite: true, boss: true, tier: this.bossIdx + loop * BOSSES.length,
      maxhp: b.hp * scale, hp: b.hp * scale, dmg: b.dmg * (1 + loop * 0.5),
      spd: b.spd, xp: b.xp, knock: 0.98, mass: 12, ai: 'boss',
      flash: 0, anim: 0, phase: 0, hitCd: 0, slowT: 0, slowAmt: 0, dashT: 0, dashing: 0,
      fireT: 2.4, chargeT: 5.5, tele: 0, dead: false, summoned: 0
    };
    this.enemies.push(e);
    this.boss = e;
    this.bossIdx++;
    this.barrierDown = 14;
    UI.banner(b.name + ' 降臨');
    UI.toast('⚠ 頭目的氣息壓制了村莊結界（14 秒）');
    Sound.boss();
    Cam.kick(10);
    return e;
  },

  spawnUpdate(dt) {
    const d = difficulty(this.time, this.endless);
    this.wave = 1 + Math.floor(this.time / 60);
    if (this.time < 3) return;                 /* 開局緩衝 */
    this.spawnAcc += dt * d.rate;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (this.enemies.length < d.cap) this.spawnAround(spawnPick(this.time));
    }
    this.swarmTimer -= dt;
    if (this.swarmTimer <= 0) {
      this.swarmTimer = d.swarmEvery;
      /* 從一個方向包抄（不是完整圓圈，避免玩家被直接夾死） */
      const n = randInt(10, 22), R = Math.max(Cam.view().hw, Cam.view().hh) * 1.3 + 90;
      const a0 = rand(TAU), spread = rand(1.5, 2.4);
      for (let i = 0; i < n; i++) {
        const a = a0 + (i / (n - 1) - 0.5) * spread;
        this.spawn(this.time > 120 ? 'spider' : 'bat', this.player.x + Math.cos(a) * R, this.player.y + Math.sin(a) * R);
      }
      UI.toast('⚠ 敵群從一侧襲來！');
    }
    if (this.time >= this.nextBossAt) {
      this.spawnBoss();
      const idx = BOSS_EVERY.indexOf(this.nextBossAt);
      if (idx >= 0 && idx < BOSS_EVERY.length - 1) this.nextBossAt = BOSS_EVERY[idx + 1];
      else this.nextBossAt = this.time + 150;
    }
  },

  separate() {
    const cells = this.grid.map.values();
    let c = cells.next();
    while (!c.done) {
      const arr = c.value;
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) {
          const a = arr[i], b = arr[j];
          let dx = b.x - a.x, dy = b.y - a.y;
          const rr = a.r + b.r;
          let d2 = dx * dx + dy * dy;
          if (d2 > rr * rr || d2 < 0.001) continue;
          const d = Math.sqrt(d2), push = (rr - d) * 0.5;
          dx /= d; dy /= d;
          const ma = b.mass / (a.mass + b.mass), mb = a.mass / (a.mass + b.mass);
          a.x -= dx * push * ma * 1.6; a.y -= dy * push * ma * 1.6;
          b.x += dx * push * mb * 1.6; b.y += dy * push * mb * 1.6;
        }
      }
      c = cells.next();
    }
  },

  updateEnemies(dt) {
    const p = this.player;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.dead) continue;
      e.flash = Math.max(0, e.flash - dt * 6);
      e.hitCd = Math.max(0, e.hitCd - dt);
      if (e.slowT > 0) e.slowT -= dt;
      const slow = e.slowT > 0 ? (1 - e.slowAmt) : 1;
      const d = dist(e.x, e.y, p.x, p.y);
      let a = angleTo(e.x, e.y, p.x, p.y), spd = e.spd * slow;

      if (e.ai === 'dash') {
        e.dashT -= dt;
        if (e.dashing > 0) { e.dashing -= dt; spd = e.spd * 3.1 * slow; }
        else { spd = e.spd * 0.25 * slow; if (e.dashT <= 0 && d < 620) { e.dashing = 0.5; e.dashT = rand(1.4, 2.4); } }
      } else if (e.ai === 'shooter') {
        if (d < 210) a += Math.PI;
        else if (d < 320) a += Math.PI * 0.5 + Math.sin(this.time + e.phase) * 0.4;
        e.fireT -= dt;
        if (e.fireT <= 0 && d < 620) {
          e.fireT = rand(2.0, 3.2);
          const ang = angleTo(e.x, e.y, p.x, p.y);
          this.eprojs.push({ x: e.x, y: e.y, vx: Math.cos(ang) * 235, vy: Math.sin(ang) * 235, r: 7, dmg: e.dmg * 0.85, life: 4, color: '#7fe3ff' });
          Sound.tone({ f: 700, f2: 300, d: 0.12, type: 'sine', v: 0.14 });
        }
      } else if (e.ai === 'boss') {
        this.bossAI(e, dt, d, p);
        a = angleTo(e.x, e.y, p.x, p.y);
        spd = e.tele > 0 ? 0 : (e.dashing > 0 ? e.spd * 4.2 : e.spd) * slow;
      } else {
        const def = e.def;
        if (def.wob) a += Math.sin(this.time * def.wob + e.phase) * 0.55;
      }

      e.vx = Math.cos(a) * spd; e.vy = Math.sin(a) * spd;
      const kd = Math.pow(0.0009, dt);
      e.kx *= kd; e.ky *= kd;
      e.x += (e.vx + e.kx) * dt; e.y += (e.vy + e.ky) * dt;
      e.anim += dt * (2 + spd / 60);

      /* 安全區結界：把敵人推回邊界外，會沿著圓周滑動 */
      const vr = this.villageR();
      if (vr > 0) {
        const vx0 = e.x - VILLAGE.x, vy0 = e.y - VILLAGE.y, vd = Math.hypot(vx0, vy0), lim = vr + e.r;
        if (vd < lim) {                              /* 擠進結界 → 推回邊界並沿圓周滑動 */
          const nx = vd > 0.01 ? vx0 / vd : 1, ny = vd > 0.01 ? vy0 / vd : 0;
          e.x = VILLAGE.x + nx * lim; e.y = VILLAGE.y + ny * lim;
          e.kx = -nx * 40; e.ky = -ny * 40;
        }
        if (!e.boss && vd < lim + 36) this.siege++;   /* 靠在結界上＝圍城壓力 */
      }

      /* 掉出太遠就傳送到玩家旁邊，避免累積垃圾實體 */
      if (d > 2400) {
        const ang = rand(TAU), R = Math.max(Cam.view().hw, Cam.view().hh) * 1.3 + 60;
        e.x = p.x + Math.cos(ang) * R; e.y = p.y + Math.sin(ang) * R;
      }
    }
  },

  bossAI(e, dt, dToPlayer, p) {
    if (e.tele > 0) {
      e.tele -= dt;
      if (e.tele <= 0) { e.dashing = 0.55; Sound.tone({ f: 240, f2: 90, d: 0.3, type: 'sawtooth', v: 0.3 }); }
      return;
    }
    if (e.dashing > 0) { e.dashing -= dt; if (Math.random() < 0.7) FX.part(e.x, e.y, rand(-40, 40), rand(-40, 40), 0.3, e.r * 0.6, rgba(e.def.color, 0.4), 'smoke'); }
    e.fireT -= dt;
    if (e.fireT <= 0 && dToPlayer < 900) {
      e.fireT = rand(2.8, 4.2);
      const n = 12 + Math.min(14, e.tier * 3), a0 = rand(TAU);
      for (let i = 0; i < n; i++) {
        const a = a0 + i / n * TAU;
        this.eprojs.push({ x: e.x, y: e.y, vx: Math.cos(a) * 190, vy: Math.sin(a) * 190, r: 9, dmg: e.dmg * 0.7, life: 5, color: e.def.color });
      }
      Sound.tone({ f: 420, f2: 180, d: 0.3, type: 'square', v: 0.22 });
    }
    e.chargeT -= dt;
    if (e.chargeT <= 0 && e.dashing <= 0) { e.chargeT = rand(7, 10); e.tele = 0.75; FX.ring(e.x, e.y, e.r * 2.4, 'rgba(255,80,110,.8)'); }
    const hpR = e.hp / e.maxhp;
    if (e.summoned < 1 && hpR < 0.66) { e.summoned = 1; this.bossSummon(e); }
    if (e.summoned < 2 && hpR < 0.33) { e.summoned = 2; this.bossSummon(e); }
  },

  bossSummon(e) {
    const n = 14, R = 150, a0 = rand(TAU);
    for (let i = 0; i < n; i++) {
      const a = a0 + i / n * TAU;
      this.spawn(this.time > 300 ? 'wraith' : 'zombie', e.x + Math.cos(a) * R, e.y + Math.sin(a) * R);
    }
    FX.ring(e.x, e.y, R, rgba(e.def.color, 0.8));
    UI.toast('頭目召喚了爪牙！');
  },

  collideEnemies(dt) {
    const p = this.player, pr = 13;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.dead || e.hitCd > 0) continue;
      const rr = e.r + pr;
      if (dist2(e.x, e.y, p.x, p.y) > rr * rr) continue;
      e.hitCd = 0.55;
      this.hurtPlayer(e.dmg, e);
    }
  },

  updateEnemyProjectiles(dt) {
    const p = this.player;
    for (let i = this.eprojs.length - 1; i >= 0; i--) {
      const b = this.eprojs[i];
      if (!b) continue;                 /* 可能被 revive / 頭目死亡清空 */
      b.life -= dt;
      if (b.life <= 0) { this.eprojs.splice(i, 1); continue; }
      b.x += b.vx * dt; b.y += b.vy * dt;
      const vr = this.villageR();
      if (vr > 0 && dist2(b.x, b.y, VILLAGE.x, VILLAGE.y) < vr * vr) {
        FX.spark(b.x, b.y, 3, 'rgba(150,220,255,.8)');
        this.eprojs.splice(i, 1);
        continue;
      }
      const rr = b.r + 13;
      if (dist2(b.x, b.y, p.x, p.y) < rr * rr) {
        this.eprojs.splice(i, 1);
        this.hurtPlayer(b.dmg, null);
      }
    }
  },

  /* ───────── 傷害與死亡 ───────── */
  damageEnemy(e, dmg, opts) {
    if (e.dead) return;
    opts = opts || {};
    const p = this.player;
    let crit = chance((opts.critBonus || 0) + p.critC);
    let d = dmg * (crit ? p.critM : 1);
    e.hp -= d; e.flash = 0.14;
    this.dealt += d;
    FX.text(e.x, e.y - e.r, Math.round(d), crit ? '#ffe27a' : '#ffffff', crit ? 19 : 14);
    if (crit) { Sound.crit(); FX.spark(e.x, e.y, 6, '#ffe27a'); } else Sound.hit();
    if (opts.knock) { const k = opts.knock * (1 - e.knock); e.kx += Math.cos(opts.ang || 0) * k; e.ky += Math.sin(opts.ang || 0) * k; }
    if (e.hp <= 0) this.killEnemy(e);
  },

  killEnemy(e) {
    if (e.dead) return;
    e.dead = true;
    this.kills++;
    Sound.kill();
    const n = e.boss ? 46 : e.elite ? 18 : 8;
    FX.burst(e.x, e.y, n, rgba(e.def.color, 0.9), e.boss ? 420 : 190, e.boss ? 9 : 5);
    FX.spark(e.x, e.y, Math.min(10, n), rgba(e.def.color, 0.8));
    FX.blood(e.x, e.y, e.boss ? 26 : e.elite ? 7 : 3, rgba(e.def.color, 0.55), e.boss ? 60 : e.r * 1.6);
    if (e.boss) { FX.smoke(e.x, e.y, 22, 'rgba(255,180,120,.7)'); FX.ring(e.x, e.y, e.r * 3, rgba(e.def.color, 0.9)); }

    /* 經驗 */
    const v = e.xp;
    if (e.boss) { for (let i = 0; i < 10; i++) this.orbRing(e.x, e.y, 60 + i * 12, Math.ceil(v / 10)); }
    else this.spawnOrb(e.x, e.y, v);

    /* 金幣 / 道具 */
    const goldChance = e.def.gold * (e.elite ? 3 : 1);
    if (chance(goldChance)) this.spawnCoin(e.x, e.y, e.boss ? randInt(80, 140) : e.elite ? randInt(12, 26) : randInt(1, 5));
    if (!e.boss && !e.elite) {
      if (chance(0.019)) this.dropItem(e.x, e.y, 'food');
      if (chance(0.008)) this.dropItem(e.x, e.y, 'bomb');
    }
    if (e.elite && chance(e.boss ? 1 : 0.14)) this.dropItem(e.x, e.y, 'chest');
    if (e.def.split) {
      for (let i = 0; i < e.def.split; i++) {
        const a = rand(TAU);
        const m = this.spawn('mite', e.x + Math.cos(a) * 14, e.y + Math.sin(a) * 14, { elite: false });
        if (m) { m.kx = Math.cos(a) * 220; m.ky = Math.sin(a) * 220; }
      }
    }
    if (e.boss) {
      this.boss = null;
      FX.bang('255,220,140', 0.7); Cam.kick(14); Sound.boom();
      UI.banner('頭目擊破！');
      for (let i = 0; i < 6; i++) this.spawnCoin(e.x + rand(-40, 40), e.y + rand(-40, 40), randInt(20, 50));
      this.dropItem(e.x, e.y, 'chest');
      this.dropItem(e.x + 40, e.y - 20, 'food');
      this.eprojs.length = 0;
    }
  },

  hurtPlayer(dmg, src) {
    const p = this.player;
    if (p.invuln > 0 || p.dashT > 0 || this.state !== 'playing') return;
    if (this.inSafeCore()) return;        /* absolute safe core: nothing can hurt you here */
    const d = Math.max(1, dmg - p.armor);
    p.hp -= d;
    this.taken++;
    p.invuln = 0.75; p.hitFlash = 1;
    FX.hurtFx = 1; Cam.kick(5 + Math.min(8, d * 0.1));
    FX.text(p.x, p.y - 24, '-' + Math.round(d), '#ff8fa3', 17);
    FX.blood(p.x, p.y, 4, 'rgba(255,77,109,.5)', 16);
    Sound.hurt();
    if (Input.pad) Input.pad.rumble(0.5, Math.min(1, 0.25 + d / p.maxhp * 2), 140);
    if (src && p.armor > 0) {
      const a = angleTo(p.x, p.y, src.x, src.y);
      src.kx += Math.cos(a) * 160; src.ky += Math.sin(a) * 160;
    }
    if (p.hp <= 0) {
      if (p.revives > 0) { this.revive(); return; }
      p.hp = 0; UI.openGameOver();
    }
  },

  revive() {
    const p = this.player;
    p.revives--;
    p.hp = p.maxhp * 0.55;
    p.invuln = 3;
    Sound.evolve(); FX.bang('255,220,140', 0.9); Cam.kick(14);
    this.addNova(p.x, p.y, 460, 99999, '#ffe9b0');
    this.eprojs.length = 0;
    UI.banner('不 屈');
    UI.toast('✨ 你不屈地站了起來（剩 ' + p.revives + ' 次）');
  },

  healPlayer(v, silent) {
    const p = this.player;
    if (p.hp >= p.maxhp) return;
    p.hp = Math.min(p.maxhp, p.hp + v);
    if (!silent) { FX.text(p.x, p.y - 26, '+' + Math.round(v), '#7ef0b0', 16); Sound.heal(); }
  },

  /* ───────── 拾取物 ───────── */
  spawnOrb(x, y, v) {
    const tier = v >= 40 ? 3 : v >= 12 ? 2 : v >= 4 ? 1 : 0;
    this.orbs.push({ x: x + rand(-6, 6), y: y + rand(-6, 6), vx: rand(-40, 40), vy: rand(-40, 40), v: v, tier: tier, pull: 0 });
  },
  orbRing(x, y, r, v) {
    const a = rand(TAU);
    this.orbs.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, vx: 0, vy: 0, v: v, tier: 2, pull: 0 });
  },
  spawnCoin(x, y, v) { this.coins.push({ x: x, y: y, vx: rand(-70, 70), vy: rand(-70, 70), v: v, pull: 0 }); },
  dropItem(x, y, kind) { this.drops.push({ x: x, y: y, kind: kind, t: 0, pull: 0 }); },

  updatePickups(dt) {
    const p = this.player;
    const vr = this.villageR();
    const inV = vr > 0 && dist2(p.x, p.y, VILLAGE.x, VILLAGE.y) < vr * vr;
    const pr = inV ? Math.max(p.pickR, vr + 60) : p.pickR, pr2 = pr * pr;
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      const d2 = dist2(o.x, o.y, p.x, p.y);
      if (o.pull > 0 || d2 < pr2) {
        o.pull = 1;
        const a = angleTo(o.x, o.y, p.x, p.y);
        const sp = 340 + 900 * dt * 6;
        o.vx = Math.cos(a) * sp; o.vy = Math.sin(a) * sp;
        if (d2 < 320) {
          this.orbs.splice(i, 1); this.gainXp(o.v); Sound.gem();
          FX.part(p.x, p.y, 0, -30, 0.3, 6, 'rgba(140,220,255,.8)', 'dot');
          continue;
        }
      } else { o.vx *= Math.pow(0.02, dt); o.vy *= Math.pow(0.02, dt); }
      o.x += o.vx * dt; o.y += o.vy * dt;
    }
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      const d2 = dist2(c.x, c.y, p.x, p.y);
      if (c.pull > 0 || d2 < pr2 * 1.4) {
        c.pull = 1;
        const a = angleTo(c.x, c.y, p.x, p.y), sp = 380 + 900 * dt * 6;
        c.vx = Math.cos(a) * sp; c.vy = Math.sin(a) * sp;
        if (d2 < 340) {
          this.coins.splice(i, 1); this.gold += c.v; Sound.coin();
          FX.text(p.x, p.y - 30, '+' + c.v, '#ffd9a0', 13);
          continue;
        }
      } else { c.vx *= Math.pow(0.02, dt); c.vy *= Math.pow(0.02, dt); }
      c.x += c.vx * dt; c.y += c.vy * dt;
    }
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.t += dt;
      if (d.pull > 0 || dist2(d.x, d.y, p.x, p.y) < pr2 * 0.8) {
        d.pull = 1;
        const a = angleTo(d.x, d.y, p.x, p.y), sp = 300 + 700 * dt * 5;
        d.x += Math.cos(a) * sp * dt; d.y += Math.sin(a) * sp * dt;
      }
      if (dist2(d.x, d.y, p.x, p.y) < 480) {
        this.drops.splice(i, 1);
        this.pickItem(d.kind);
      }
    }
  },

  pickItem(kind) {
    const p = this.player;
    if (kind === 'food') { this.healPlayer(p.maxhp * 0.3, false); UI.toast('🍖 回復生命'); }
    else if (kind === 'bomb') {
      Sound.boom(); FX.bang('255,180,120', 0.85); Cam.kick(16);
      this.addNova(p.x, p.y, 780, 99999, '#ffb066');
      this.eprojs.length = 0;
      UI.toast('💥 聖光爆發！');
    } else if (kind === 'chest') {
      Sound.chest(); FX.bang('255,220,140', 0.6);
      for (let i = 0; i < 8; i++) this.spawnCoin(p.x + rand(-30, 30), p.y + rand(-30, 30), randInt(6, 18));
      UI.toast('🎁 開啟寶箱：獲得金幣與一次強化！');
      this.pending++;
    }
  },

  gainXp(v) {
    this.xp += v;
    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level++;
      this.pending++;
      this.xpNext = this.nextXp(this.level);
    }
  },

  /* ───────── 村莊・營火・商店 ───────── */
  /* 結界會隨時間衰減，頭目出場時還會被壓制一阵子；但不會縮破 VILLAGE.minR——
     圓內是絕對安全區（敵人和敵彈都進不來），可以掛機回血 */
  villageR() {
    const min = VILLAGE.minR;
    if (this.barrierDown > 0) return min;
    const base = clamp(VILLAGE.r - Math.max(0, this.time - 120) * 0.30, min, VILLAGE.r);
    return Math.max(min, base * (0.42 + 0.58 * clamp(this.barrierHp, 0, 1)));
  },
  /* 結界耐久：怪堆在邊界會慢慢啃掉它，逼玩家不能一直縮在村裡 */
  updateBarrier(dt) {
    if (this.barrierDown > 0) {
      this.barrierDown -= dt;
      if (this.barrierDown <= 0) {
        this.barrierDown = 0;
        UI.toast('✨ 結界重新展開');
      } else {
        this.barrierHp = Math.min(0.6, this.barrierHp + 0.05 * dt);   /* 壓制期間也在慢慢重建 */
      }
      return;
    }
    const pressure = this.siege / Math.max(dt, 1e-4);        /* 換算成「每幀擠壓數」 */
    if (pressure > 8) {
      this.barrierHp -= Math.min(50, pressure - 8) * 0.0015 * dt;
      if (this.barrierHp <= 0) {
        this.barrierHp = 0; this.barrierDown = 16;
        UI.banner('結界崩潰！'); UI.toast('⚠ 村莊結界被擠爆了（16 秒）·金色圈內仍安全');
        Sound.boss(); Cam.kick(16); FX.bang('150,220,255', .45);
      } else if (this.barrierHp < 0.35 && !this._siegeWarn) {
        this._siegeWarn = true; UI.toast('⚠ 結界快撐不住了！');
      }
    } else {
      this.barrierHp = Math.min(1, this.barrierHp + 0.03 * dt);
      if (this.barrierHp > 0.6) this._siegeWarn = false;
    }
  },
  inVillage(x, y) {
    const p = this.player, r = this.villageR();
    const px = x === undefined ? p.x : x, py = y === undefined ? p.y : y;
    return r > 0 && dist2(px, py, VILLAGE.x, VILLAGE.y) < r * r;
  },
  /* 絕對安全區（金色小圈）：敵人和敵彈都進不來，但只能短待——時間到隨機傳送出圈，防掛機 */
  inSafeCore() { return dist2(this.player.x, this.player.y, VILLAGE.x, VILLAGE.y) < VILLAGE.minR * VILLAGE.minR; },
  updateSafeZone(dt) {
    const p = this.player;
    /* countdown only while the barrier is collapsed/suppressed; in normal state the core is free to camp */
    if (this.inSafeCore() && this.barrierDown > 0) {
      p.safeT -= dt;
      if (p.safeT <= 0) this.ejectFromSafe();
    } else {                              /* otherwise: recharge at the same rate */
      p.safeT = Math.min(VILLAGE.stayT, p.safeT + dt);
    }
  },
  ejectFromSafe() {
    const p = this.player;
    FX.ring(p.x, p.y, 90, 'rgba(233,196,106,.9)'); FX.burst(p.x, p.y, 24, '#e9c46a', 300, 5);
    const a = rand(TAU), d = rand(1000, 1400);
    p.x = VILLAGE.x + Math.cos(a) * d; p.y = VILLAGE.y + Math.sin(a) * d;
    p.vx = 0; p.vy = 0;
    p.invuln = Math.max(p.invuln, 2.5);   /* landing mercy */
    Cam.x = p.x; Cam.y = p.y;
    p.safeT = VILLAGE.stayT;
    FX.ring(p.x, p.y, 120, 'rgba(233,196,106,.7)');
    Sound.tone({ f: 980, f2: 160, d: 0.4, type: 'sawtooth', v: 0.3 });
    UI.banner('安全區拒絕久留');
    UI.toast('⚠ 結界崩潰中，安全區只能撐 ' + VILLAGE.stayT + ' 秒，你被隨機傳送走了！');
  },
  nearFire() { return dist2(this.player.x, this.player.y, VILLAGE.fire.x, VILLAGE.fire.y) < VILLAGE.fire.r * VILLAGE.fire.r; },
  nearShop() { return dist2(this.player.x, this.player.y, VILLAGE.shop.x, VILLAGE.shop.y) < VILLAGE.shop.r * VILLAGE.shop.r; },

  updateVillage(dt) {
    const p = this.player;
    this.updateBarrier(dt);          /* 先讀上一幀的圍城壓力 */
    this.siege = 0;
    this.updateSafeZone(dt);         /* 安全區停留計時（圈外回復，時間到傳送出圈） */
    if (!this.inVillage()) return;
    if (p.hp < p.maxhp) this.healPlayer(p.maxhp * 0.009 * dt, true);        /* 村莊內緩慢回血 */
    if (this.nearFire()) {
      if (p.hp < p.maxhp) this.healPlayer(p.maxhp * 0.045 * dt, true);      /* 營火旁回得快 */
      if (Math.random() < 0.3) {
        FX.part(VILLAGE.fire.x + rand(-11, 11), VILLAGE.fire.y + rand(-4, 6), rand(-9, 9), rand(-80, -42),
          rand(0.5, 1.2), rand(1.6, 3.2), 'rgba(255,170,80,.9)', 'ember');
      }
    }
  },

  /* E 鍵：靠近商人開店，靠近營火休息 */
  interact() {
    if (this.state === 'shop') { this.closeShop(); return; }
    if (this.state !== 'playing') return;
    const p = this.player;
    if (this.nearShop()) { this.openShop(); return; }
    if (this.nearFire()) {
      if (p.restCd > 0) { UI.toast('才剛休息過（' + p.restCd.toFixed(1) + 's）'); Sound.deny(); return; }
      if (p.hp >= p.maxhp) { UI.toast('生命已經滿了'); Sound.deny(); return; }
      p.restCd = 8;
      this.barrierHp = Math.max(0, this.barrierHp - 0.06);
      this.healPlayer(p.maxhp * 0.35, false);
      FX.ring(VILLAGE.fire.x, VILLAGE.fire.y, 90, 'rgba(255,200,120,.7)');
      UI.toast('🔥 在營火旁休息，回復 35% 生命');
      return;
    }
    UI.toast('附近沒有可以互動的東西');
  },

  openShop() {
    if (this.state !== 'playing') return;
    this.state = 'shop';
    Sound.chest();
    UI.showShop();
  },
  closeShop() {
    if (this.state !== 'shop') return;
    this.state = 'playing';
    UI.hideShop();
  },

  shopList() {
    const p = this.player, out = [];
    for (let i = 0; i < SHOP_ITEMS.length; i++) {
      const it = SHOP_ITEMS[i], cost = it.cost();
      const owned = it.kind === 'item' ? p.items[it.id] : null;
      let maxed = false;
      if (it.id === 'revive' && p.revives >= 3) maxed = true;
      if (it.kind === 'item' && owned >= 5) maxed = true;
      out.push({
        key: it.id, kind: 'item', icon: it.icon, name: it.name, desc: it.desc, cost: cost,
        note: owned !== null ? '背包 ' + owned + '/5' : (it.id === 'revive' ? '目前復活 ×' + p.revives : ''),
        maxed: maxed, can: !maxed && this.gold >= cost
      });
    }
    for (const slot in GEAR) {
      const g = GEAR[slot], tier = p.gear[slot], maxed = tier >= g.max;
      out.push({
        key: 'gear:' + slot, kind: 'gear', icon: g.icon, slot: slot,
        name: g.name + ' ' + (tier ? ROMAN[tier - 1] : '（未裝備）'),
        desc: g.stat + '／級' + (maxed ? '（已滿級）' : '，共 ' + g.max + ' 級'),
        tier: tier, maxTier: g.max, cost: maxed ? null : gearCost(slot, tier),
        note: '等級 ' + tier + '/' + g.max, maxed: maxed, can: !maxed && this.gold >= gearCost(slot, tier)
      });
    }
    return out;
  },

  buy(key) {
    if (this.state !== 'shop') return false;
    const p = this.player;
    if (key.indexOf('gear:') === 0) {
      const slot = key.slice(5), g = GEAR[slot];
      if (!g) return false;
      const tier = p.gear[slot];
      if (tier >= g.max) { Sound.deny(); return false; }
      const cost = gearCost(slot, tier);
      if (this.gold < cost) { Sound.deny(); UI.toast('金幣不足'); return false; }
      this.gold -= cost; p.gear[slot] = tier + 1; this.recalc();
      Sound.evolve(); FX.burst(p.x, p.y, 16, 'rgba(255,220,140,.9)', 200, 5);
      UI.toast(g.icon + ' ' + g.name + ' 升級到 ' + ROMAN[tier]);
    } else {
      const it = SHOP_ITEMS.find(o => o.id === key);
      if (!it) return false;
      const cost = it.cost();
      if (this.gold < cost) { Sound.deny(); UI.toast('金幣不足'); return false; }
      if (key === 'rest') {
        if (p.hp >= p.maxhp) { Sound.deny(); UI.toast('生命已經滿了'); return false; }
        this.gold -= cost; this.healPlayer(p.maxhp, false); UI.toast('🛏️ 休息到完全恢復');
      } else if (key === 'potion' || key === 'town') {
        if (p.items[key] >= 5) { Sound.deny(); return false; }
        this.gold -= cost; p.items[key]++; UI.toast(it.icon + ' 購買了 ' + it.name); Sound.coin();
      } else if (key === 'bomb') {
        this.gold -= cost;
        Sound.boom(); FX.bang('255,180,120', 0.8); Cam.kick(14);
        this.addNova(p.x, p.y, 760, 99999, '#ffb066');
        this.eprojs.length = 0;
        UI.toast('💥 聖光爆發！');
      } else if (key === 'revive') {
        if (p.revives >= 3) { Sound.deny(); return false; }
        this.gold -= cost; p.revives++; UI.toast('🕯️ 復活次數 +1');
      } else if (key === 'levelup') {
        this.gold -= cost; this.pending++; UI.toast('📖 立刻升級！');
      }
    }
    return true;
  },

  usePotion() {
    const p = this.player;
    if (this.state !== 'playing') return;
    if (!p.items.potion) { Sound.deny(); UI.toast('沒有治療藥水（去村莊買）'); return; }
    if (p.hp >= p.maxhp) { Sound.deny(); UI.toast('生命已經滿了'); return; }
    p.items.potion--;
    this.healPlayer(p.maxhp * 0.5, false);
  },

  useTown() {
    const p = this.player;
    if (this.state !== 'playing') return;
    if (!p.items.town) { Sound.deny(); UI.toast('沒有回城卷軸'); return; }
    if (this.inVillage()) { UI.toast('你已經在村莊裡了'); Sound.deny(); return; }
    p.items.town--;
    FX.spark(p.x, p.y, 20, 'rgba(160,220,255,.9)');
    p.x = VILLAGE.x; p.y = VILLAGE.y + 30;
    p.vx = p.vy = 0; p.dashT = 0; p.trail.length = 0;
    p.invuln = Math.max(p.invuln, 1.5);
    this.eprojs.length = 0;
    FX.ring(VILLAGE.x, VILLAGE.y, VILLAGE.r, 'rgba(150,220,255,.8)');
    Sound.evolve(); UI.toast('📜 你回到了村莊');
  },

  /* ───────── 升級選單 ───────── */
  ownedWeapon(id) { for (let i = 0; i < this.player.weapons.length; i++) if (this.player.weapons[i].id === id) return this.player.weapons[i]; return null; },
  hasWeaponAny(ids) { for (let i = 0; i < ids.length; i++) if (this.ownedWeapon(ids[i])) return true; return false; },

  evolutionOptions() {
    const out = [];
    for (const base of BASE_WEAPONS) {
      const w = this.ownedWeapon(base);
      if (!w || w.lv < WEAPONS[base].max) continue;
      const evo = EVOS[base];
      if (this.ownedWeapon(evo)) continue;
      const need = WEAPONS[evo].req.passive;
      if ((this.player.passives[need] || 0) < PASSIVES[need].max) continue;
      out.push({ type: 'evolve', id: evo, from: base });
    }
    return out;
  },

  buildChoices(count) {
    const p = this.player, evos = this.evolutionOptions();
    const opts = [];
    for (let i = 0; i < evos.length; i++) opts.push(evos[i]);

    const pool = [];
    /* 武器升級 */
    for (let i = 0; i < p.weapons.length; i++) {
      const w = p.weapons[i], def = WEAPONS[w.id];
      if (!def.evolved && w.lv < def.max) pool.push({ type: 'weaponUp', id: w.id, lv: w.lv + 1, weight: 3 });
    }
    /* 被動升級 */
    for (const id in PASSIVES) {
      const lv = p.passives[id] || 0;
      if (lv > 0 && lv < PASSIVES[id].max) pool.push({ type: 'passiveUp', id: id, lv: lv + 1, weight: 2.6 });
    }
    /* 新武器 */
    if (p.weapons.length < 6) {
      for (const id of BASE_WEAPONS) if (!this.hasWeaponAny([id, EVOS[id]])) pool.push({ type: 'weapon', id: id, lv: 1, weight: this.level < 12 ? 3.4 : 2 });
    }
    /* 新被動 */
    let pn = 0; for (const id in p.passives) if (p.passives[id] > 0) pn++;
    if (pn < 6) {
      for (const id in PASSIVES) if (!p.passives[id]) pool.push({ type: 'passive', id: id, lv: 1, weight: 2.4 });
    }

    /* 加權抽不重複的選項 */
    const chosen = [];
    const used = {};
    while (chosen.length < count && pool.length) {
      let total = 0;
      for (let i = 0; i < pool.length; i++) if (!used[i]) total += pool[i].weight;
      if (total <= 0) break;
      let r = Math.random() * total, idx = -1;
      for (let i = 0; i < pool.length; i++) { if (used[i]) continue; r -= pool[i].weight; if (r <= 0) { idx = i; break; } }
      if (idx < 0) break;
      used[idx] = true;
      chosen.push(pool[idx]);
    }
    /* 沒東西可選 → 用獎勵卡湊滿 */
    const res = [];
    while (chosen.length + res.length < count) {
      res.push(Math.random() < 0.5 ? { type: 'rewardGold', id: 'gold', lv: 1 } : { type: 'rewardHeal', id: 'heal', lv: 1 });
    }
    const all = opts.concat(chosen).concat(res);
    return all.slice(0, Math.max(count, opts.length));
  },

  applyChoice(c) {
    const p = this.player;
    if (c.type === 'evolve') {
      const w = this.ownedWeapon(c.from);
      if (w) { w.id = c.id; w.lv = WEAPONS[c.id].max; w.timer = 0.2; }
      Sound.evolve(); FX.bang('255,220,140', 0.9); Cam.kick(8);
      UI.banner('覺醒 · ' + WEAPONS[c.id].name);
    } else if (c.type === 'weapon') {
      p.weapons.push({ id: c.id, lv: 1, timer: 0.2 });
      Sound.level();
    } else if (c.type === 'weaponUp') {
      const w = this.ownedWeapon(c.id); if (w) w.lv = c.lv;
      Sound.click();
    } else if (c.type === 'passive') {
      p.passives[c.id] = 1; this.recalc(); Sound.level();
    } else if (c.type === 'passiveUp') {
      p.passives[c.id] = c.lv; this.recalc(); Sound.click();
    } else if (c.type === 'rewardGold') {
      const g = 60 + this.level * 12; this.gold += g; UI.toast('💰 +' + g + ' 金幣'); Sound.coin();
    } else if (c.type === 'rewardHeal') {
      this.healPlayer(p.maxhp * 0.35, false);
    }
  },

  /* 供 UI 顯示的選項文字 */
  describe(c) {
    if (c.type === 'evolve' || c.type === 'weapon' || c.type === 'weaponUp') {
      const def = WEAPONS[c.id];
      return {
        icon: def.icon, name: def.name, color: def.color,
        lv: c.type === 'weaponUp' ? 'Lv.' + (c.lv - 1) + ' → Lv.' + c.lv : (def.evolved ? '終極覺醒' : '新武器'),
        desc: (c.type === 'weaponUp' ? def.info(def.stats(c.lv)) : def.tip),
        tag: c.type === 'evolve' ? '覺醒' : c.type === 'weapon' ? '新武器' : '強化'
      };
    }
    if (c.type === 'passive' || c.type === 'passiveUp') {
      const def = PASSIVES[c.id];
      return {
        icon: def.icon, name: def.name, color: '#8fe8c0',
        lv: c.type === 'passiveUp' ? 'Lv.' + (c.lv - 1) + ' → Lv.' + c.lv : '新道具',
        desc: def.desc(c.lv), tag: c.type === 'passive' ? '新被動' : '強化'
      };
    }
    if (c.type === 'rewardGold') return { icon: '💰', name: '一袋金幣', color: '#ffd9a0', lv: '獎勵', desc: '獲得 ' + (60 + this.level * 12) + ' 枚金幣', tag: '獎勵' };
    return { icon: '🍖', name: '烤魔物肉', color: '#7ef0b0', lv: '獎勵', desc: '立刻回復 35% 生命上限', tag: '獎勵' };
  },

  buildList() {
    const out = [];
    for (let i = 0; i < this.player.weapons.length; i++) {
      const w = this.player.weapons[i], def = WEAPONS[w.id];
      out.push({ icon: def.icon, lv: def.evolved ? '★' : w.lv + '/' + def.max, ev: !!def.evolved, p: false });
    }
    for (const id in this.player.passives) {
      if (this.player.passives[id] > 0) out.push({ icon: PASSIVES[id].icon, lv: this.player.passives[id] + '/' + PASSIVES[id].max, ev: false, p: true });
    }
    return out;
  },

  summary() {
    return {
      time: this.time, kills: this.kills, gold: this.gold, level: this.level,
      dealt: Math.round(this.dealt), taken: this.taken, char: this.char.name,
      weapons: this.player.weapons.map(w => WEAPONS[w.id].name + (WEAPONS[w.id].evolved ? '' : ' Lv.' + w.lv)).join('、')
    };
  }
};
