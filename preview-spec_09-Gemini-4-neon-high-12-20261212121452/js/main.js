/* main.js — DOM/HUD management, menus, shop, level-up UI & requestAnimationFrame loop */
(function (global) {
  'use strict';

  const $ = id => document.getElementById(id);

  const UI = {
    menuIdx: 0,
    levelIdx: 0,
    shopIdx: 0,
    shopEntries: [],
    _bannerTimer: null,
    _lastBuildSig: '',

    init() {
      this._buildMenuCards();
      this.refreshBest();
      this.syncMuteBtn();

      // Button listeners
      $('btnStart').addEventListener('click', () => this.startGame());
      $('btnPause').addEventListener('click', () => this.togglePause());
      $('btnMute').addEventListener('click', () => { Sound.init(); Sound.toggleMute(); this.syncMuteBtn(); });
      $('btnResume').addEventListener('click', () => this.togglePause());
      $('btnPauseRestart').addEventListener('click', () => this.startGame());
      $('btnPauseMenu').addEventListener('click', () => this.goMenu());
      $('btnRestart').addEventListener('click', () => this.startGame());
      $('btnEndMenu').addEventListener('click', () => this.goMenu());
      $('btnEndless').addEventListener('click', () => {
        Sound.init();
        Sound.click();
        Game.continueEndless();
      });
      $('btnShopClose').addEventListener('click', () => {
        Sound.click();
        Game.closeShop();
      });

      // Contextual bottom-right buttons
      $('btnInteract').addEventListener('click', () => { Sound.init(); Game.tryInteract(); });
      $('btnPotion').addEventListener('click', () => { Sound.init(); Game.usePotion(); });
      $('btnTown').addEventListener('click', () => { Sound.init(); Game.useTownScroll(); });
      $('btnDash').addEventListener('click', () => { Sound.init(); Game.tryDash(); });

      this.syncState();
    },

    startGame() {
      Sound.init();
      Sound.click();
      const ch = CHARS[this.menuIdx] || CHARS[0];
      Game.start(ch.id);
    },

    goMenu() {
      Sound.click();
      Game.state = 'menu';
      this.refreshBest();
      this.syncState();
    },

    togglePause() {
      if (Game.state === 'playing') {
        Game.state = 'pause';
        Sound.click();
        this.syncState();
      } else if (Game.state === 'pause') {
        Game.state = 'playing';
        Sound.click();
        this.syncState();
      }
    },

    syncMuteBtn() {
      const btn = $('btnMute');
      if (btn) btn.textContent = Sound.muted ? '🔇' : '🔊';
    },

    toast(msg) {
      const wrap = $('toastWrap');
      if (!wrap) return;
      const el = document.createElement('div');
      el.className = 'toast-item';
      el.textContent = msg;
      wrap.appendChild(el);
      while (wrap.children.length > 4) wrap.removeChild(wrap.firstChild);
      setTimeout(() => {
        el.style.transition = 'opacity 0.3s';
        el.style.opacity = '0';
        setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 320);
      }, 2800);
    },

    banner(msg) {
      const el = $('banner');
      if (!el) return;
      el.textContent = msg;
      el.classList.add('visible');
      clearTimeout(this._bannerTimer);
      this._bannerTimer = setTimeout(() => {
        el.classList.remove('visible');
      }, 2200);
    },

    /* ── Menu ── */
    _buildMenuCards() {
      const grid = $('charGrid');
      grid.innerHTML = '';
      CHARS.forEach((ch, idx) => {
        const card = document.createElement('div');
        card.className = 'char-card' + (idx === this.menuIdx ? ' selected' : '');
        const wDef = WEAPONS[ch.weapon];
        card.innerHTML =
          '<div class="char-icon">' + ch.icon + '</div>' +
          '<div class="char-name">' + ch.name + '</div>' +
          '<div class="char-stats">HP ' + ch.hp + ' · 移速 ' + ch.spd + ' · 復活 ×' + ch.revives + ' · ' + wDef.icon + wDef.name + '</div>' +
          '<div class="char-desc">' + ch.desc + '</div>';
        card.addEventListener('click', () => {
          this.menuIdx = idx;
          Sound.init();
          Sound.click();
          this._updateMenuSelection();
        });
        grid.appendChild(card);
      });
    },

    _updateMenuSelection() {
      const cards = $('charGrid').children;
      for (let i = 0; i < cards.length; i++) {
        cards[i].classList.toggle('selected', i === this.menuIdx);
      }
    },

    refreshBest() {
      const el = $('bestRecord');
      const b = Game.loadBest();
      if (b) {
        el.textContent = '最佳紀錄 · ' + fmtTime(b.time) + ' · 擊殺 ' + b.kills + ' · Lv.' + b.level + '（' + b.char + '）';
      } else {
        el.textContent = '還沒有紀錄 —— 成為第一個活過永夜的人';
      }
    },

    /* ── Level-Up Cards ── */
    openLevelUp(choices) {
      this.levelIdx = 0;
      const grid = $('cardGrid');
      grid.innerHTML = '';

      choices.forEach((c, idx) => {
        const card = document.createElement('div');
        let cls = 'up-card';
        let tag = '升級';
        let icon = '✨';
        let name = '';
        let nameColor = '#ffffff';
        let lvTxt = '';
        let desc = '';

        if (c.type === 'evolve') {
          const def = WEAPONS[c.id];
          cls += ' is-evolve';
          tag = '覺醒';
          icon = def.icon;
          name = def.name;
          nameColor = def.color;
          lvTxt = WEAPONS[c.from].name + ' → 覺醒';
          desc = def.tip + '<br>' + def.info(def.stats(1));
        } else if (c.type === 'weapon_new' || c.type === 'weapon_up') {
          const def = WEAPONS[c.id];
          if (c.type === 'weapon_new') { cls += ' is-new'; tag = '新武器'; }
          icon = def.icon;
          name = def.name;
          nameColor = def.color;
          lvTxt = c.type === 'weapon_new' ? '新獲得 · Lv.1' : ('Lv.' + (c.nextLv - 1) + ' → Lv.' + c.nextLv);
          const st = def.stats(c.nextLv);
          if (st.area == null) st.area = 1;
          desc = def.tip + '<br>' + def.info(st);
        } else if (c.type === 'passive_new' || c.type === 'passive_up') {
          const def = PASSIVES[c.id];
          if (c.type === 'passive_new') { cls += ' is-new'; tag = '新被動'; }
          icon = def.icon;
          name = def.name;
          nameColor = '#9be8ff';
          lvTxt = c.type === 'passive_new' ? '新獲得 · Lv.1' : ('Lv.' + (c.nextLv - 1) + ' → Lv.' + c.nextLv);
          desc = def.desc(c.nextLv);
        } else if (c.type === 'rewardGold') {
          tag = '獎勵';
          icon = '💰';
          name = '黃金袋';
          nameColor = '#ffd166';
          lvTxt = '即時獎勵';
          desc = '立刻獲得 +' + c.amt + ' 金幣';
        } else if (c.type === 'rewardHeal') {
          tag = '獎勵';
          icon = '🍖';
          name = '烤魔物肉';
          nameColor = '#6ee7b7';
          lvTxt = '即時獎勵';
          desc = '立刻回復 40% 最大生命值';
        }

        if (idx === this.levelIdx) cls += ' focused';
        card.className = cls;
        card.innerHTML =
          '<div class="up-key">' + (idx + 1) + '</div>' +
          '<div class="up-tag">' + tag + '</div>' +
          '<div class="up-icon">' + icon + '</div>' +
          '<div class="up-name" style="color:' + nameColor + ';">' + name + '</div>' +
          '<div class="up-lv">' + lvTxt + '</div>' +
          '<div class="up-desc">' + desc + '</div>';

        card.addEventListener('mouseenter', () => {
          this.levelIdx = idx;
          this._updateLevelFocus();
        });
        card.addEventListener('click', () => Game.pickChoice(idx));
        grid.appendChild(card);
      });

      this.syncState();
    },

    _updateLevelFocus() {
      const cards = $('cardGrid').children;
      for (let i = 0; i < cards.length; i++) {
        cards[i].classList.toggle('focused', i === this.levelIdx);
      }
    },

    /* ── Shop Modal ── */
    openShop() {
      this.shopIdx = 0;
      this.renderShop();
      this.syncState();
    },

    renderShop() {
      $('shopGoldText').textContent = '🪙 ' + Math.round(Game.gold);
      const gearGrid = $('shopGearGrid');
      const itemGrid = $('shopItemGrid');
      gearGrid.innerHTML = '';
      itemGrid.innerHTML = '';
      this.shopEntries = [];

      const gearKeys = Object.keys(GEAR);
      gearKeys.forEach(slot => {
        const def = GEAR[slot];
        const tier = Game.gear[slot] || 0;
        const isMax = tier >= def.max;
        const cost = isMax ? 0 : gearCost(slot, tier);
        const idx = this.shopEntries.length;
        const card = document.createElement('div');
        card.className = 'shop-card' + (isMax || Game.gold < cost ? ' disabled' : '');
        const tierLabel = tier > 0 ? ROMAN[tier - 1] : '未強化';
        const nextLabel = isMax ? '已滿級' : ('→ ' + ROMAN[tier]);
        card.innerHTML =
          '<div class="shop-top"><span>' + def.icon + ' ' + def.name + '</span><span class="shop-price">' + (isMax ? 'MAX' : ('🪙 ' + cost)) + '</span></div>' +
          '<div class="shop-meta">目前 ' + tierLabel + ' ' + nextLabel + '</div>' +
          '<div class="shop-desc">每級 ' + def.stat + '</div>';

        const buyFn = () => {
          if (Game.buyGear(slot)) this.renderShop();
        };
        card.addEventListener('mouseenter', () => { this.shopIdx = idx; this._updateShopFocus(); });
        card.addEventListener('click', buyFn);
        gearGrid.appendChild(card);
        this.shopEntries.push({ el: card, buy: buyFn });
      });

      SHOP_ITEMS.forEach(item => {
        const cost = item.cost();
        const idx = this.shopEntries.length;
        let meta = '';
        let disabled = Game.gold < cost;
        if (item.id === 'potion') {
          meta = '背包 ' + Game.inv.potion + '/5';
          if (Game.inv.potion >= 5) disabled = true;
        } else if (item.id === 'town') {
          meta = '背包 ' + Game.inv.town + '/5';
          if (Game.inv.town >= 5) disabled = true;
        } else if (item.id === 'revive') {
          meta = '目前復活 ×' + Game.player.revives + ' / 3';
          if (Game.player.revives >= 3) disabled = true;
        } else if (item.id === 'rest') {
          meta = '生命 ' + Math.round(Game.player.hp) + ' / ' + Math.round(Game.player.maxHp);
        } else {
          meta = '立即生效';
        }

        const card = document.createElement('div');
        card.className = 'shop-card' + (disabled ? ' disabled' : '');
        card.innerHTML =
          '<div class="shop-top"><span>' + item.icon + ' ' + item.name + '</span><span class="shop-price">🪙 ' + cost + '</span></div>' +
          '<div class="shop-meta">' + meta + '</div>' +
          '<div class="shop-desc">' + item.desc + '</div>';

        const buyFn = () => {
          if (Game.buyShopItem(item.id)) this.renderShop();
        };
        card.addEventListener('mouseenter', () => { this.shopIdx = idx; this._updateShopFocus(); });
        card.addEventListener('click', buyFn);
        itemGrid.appendChild(card);
        this.shopEntries.push({ el: card, buy: buyFn });
      });

      this._updateShopFocus();
    },

    _updateShopFocus() {
      for (let i = 0; i < this.shopEntries.length; i++) {
        this.shopEntries[i].el.classList.toggle('focused', i === this.shopIdx);
      }
    },

    /* ── End Screen ── */
    _renderEndScreen(isVictory) {
      const s = Game.summary();
      $('endTitle').textContent = isVictory ? '你 活 下 來 了' : '你 死 了';
      $('endSub').textContent = isVictory
        ? '黎明刺破了永夜 —— 你已證明自己的生存意志！'
        : '永夜吞噬了最後的微光，下次再戰！';
      $('btnEndless').style.display = isVictory ? 'inline-block' : 'none';

      $('endStats').innerHTML =
        '<div class="stat-cell"><div class="stat-label">存活時間</div><div class="stat-val">' + fmtTime(s.time) + '</div></div>' +
        '<div class="stat-cell"><div class="stat-label">擊殺</div><div class="stat-val">' + s.kills + '</div></div>' +
        '<div class="stat-cell"><div class="stat-label">等級</div><div class="stat-val">Lv.' + s.level + '</div></div>' +
        '<div class="stat-cell"><div class="stat-label">金幣</div><div class="stat-val">' + s.gold + '</div></div>' +
        '<div class="stat-cell"><div class="stat-label">總傷害</div><div class="stat-val">' + fmtNum(s.dealt) + '</div></div>' +
        '<div class="stat-cell"><div class="stat-label">被擊中</div><div class="stat-val">' + s.taken + '</div></div>';

      $('endBuild').innerHTML = '<span>構築：</span>' + s.weapons;
      this.refreshBest();
    },

    /* ── Overlay Synchronization ── */
    syncState() {
      const st = Game.state;
      $('hud').classList.toggle('visible', st !== 'menu');
      $('menuOverlay').classList.toggle('visible', st === 'menu');
      $('levelOverlay').classList.toggle('visible', st === 'levelup');
      $('shopOverlay').classList.toggle('visible', st === 'shop');
      $('pauseOverlay').classList.toggle('visible', st === 'pause');
      const isEnd = st === 'gameover' || st === 'victory';
      $('endOverlay').classList.toggle('visible', isEnd);
      if (isEnd) this._renderEndScreen(st === 'victory');
    },

    /* ── Per-Frame HUD Refresh ── */
    updateHUD() {
      if (Game.state === 'menu' || !Game.player) return;
      const p = Game.player;

      $('xpBarFill').style.width = clamp((Game.xp / Math.max(1, Game.xpNext)) * 100, 0, 100) + '%';
      $('killsPill').textContent = '💀 ' + Game.kills;
      $('goldPill').textContent = '🪙 ' + Math.round(Game.gold);
      $('timerText').textContent = fmtTime(Game.time);
      $('waveText').textContent = (Game.endless ? '無盡 · ' : '') + '第 ' + (Math.floor(Game.time / 60) + 1) + ' 波';

      // Boss health bar
      const bossWrap = $('bossBarWrap');
      if (Game.activeBoss && !Game.activeBoss.dead) {
        const b = Game.activeBoss;
        bossWrap.classList.add('visible');
        $('bossName').textContent = '☠ ' + b.name;
        $('bossHpText').textContent = Math.max(0, Math.ceil(b.hp)) + ' / ' + Math.ceil(b.maxHp);
        $('bossBarFill').style.width = clamp((b.hp / b.maxHp) * 100, 0, 100) + '%';
      } else {
        bossWrap.classList.remove('visible');
      }

      // Barrier status pill
      const bPill = $('barrierPill');
      if (Game.barrierSuppress > 0) {
        bPill.textContent = '結界被頭目壓制 (' + Math.ceil(Game.barrierSuppress) + 's)';
        bPill.className = 'down';
      } else if (Game.barrierDown > 0) {
        bPill.textContent = '結界崩潰失效 (' + Math.ceil(Game.barrierDown) + 's)';
        bPill.className = 'down';
      } else {
        const pct = Math.round(Game.barrierHp * 100);
        bPill.textContent = '村莊結界 ' + pct + '%';
        bPill.className = pct <= 35 ? 'warn' : '';
      }

      // Safe zone countdown pill during barrier collapse/suppression
      const szPill = $('safeZonePill');
      const inSafe = dist(p.x, p.y, VILLAGE.x, VILLAGE.y) <= VILLAGE.minR;
      if (!Game.isBarrierActive() && inSafe) {
        szPill.textContent = '🛡 安全區 ' + Math.max(0, Game.safeStay).toFixed(1) + 's';
        szPill.classList.add('visible');
        szPill.classList.toggle('danger', Game.safeStay <= 3);
      } else {
        szPill.classList.remove('visible', 'danger');
      }

      // Village distance pill (hidden when inside village range)
      const vDist = dist(p.x, p.y, VILLAGE.x, VILLAGE.y);
      const vPill = $('villageDistPill');
      if (vDist > Game.villageR()) {
        vPill.textContent = '🏠 村莊 ' + Math.round(vDist / 10) + 'm';
        vPill.classList.add('visible');
      } else {
        vPill.classList.remove('visible');
      }

      // Bottom-left: Level, HP, Revives
      $('lvBadge').textContent = 'Lv.' + Game.level;
      const hpRatio = clamp(p.hp / Math.max(1, p.maxHp), 0, 1);
      $('hpBarFill').style.width = (hpRatio * 100) + '%';
      $('hpText').textContent = Math.ceil(p.hp) + ' / ' + Math.round(p.maxHp);
      $('hpBarTrack').classList.toggle('low', hpRatio < 0.3);
      $('revivePill').textContent = '🕯️ 復活 ×' + p.revives;

      // Bag & Gamepad hint
      $('bagPotion').classList.toggle('visible', Game.inv.potion > 0);
      $('bagPotionCount').textContent = String(Game.inv.potion);
      $('bagTown').classList.toggle('visible', Game.inv.town > 0);
      $('bagTownCount').textContent = String(Game.inv.town);
      $('padHint').classList.toggle('visible', Pad.connected && Pad.hintVisible);

      // Contextual bottom-right buttons (only appear when usable)
      const near = Game.getNearbyInteract();
      const btnInteract = $('btnInteract');
      if (near) {
        btnInteract.innerHTML = (near === 'shop' ? '🛒 商店' : '🔥 休息') + ' <span class="kbd-tag">E</span>';
        btnInteract.classList.add('visible');
      } else {
        btnInteract.classList.remove('visible');
      }

      $('btnPotion').classList.toggle('visible', Game.inv.potion > 0 && p.hp < p.maxHp - 0.5);
      $('btnTown').classList.toggle('visible', Game.inv.town > 0 && vDist > Game.villageR());
      $('btnDash').classList.toggle('visible', p.dashCd <= 0);

      // Build bar & gear bar (only rebuild DOM when changed)
      const sig = Game.weapons.map(w => w.id + w.lv).join(',') + '|' +
        Object.keys(Game.passives).map(k => k + Game.passives[k]).join(',') + '|' +
        Game.gear.weapon + Game.gear.armor + Game.gear.boots + Game.gear.trinket;
      if (sig !== this._lastBuildSig) {
        this._lastBuildSig = sig;
        this._rebuildBuildBars();
      }
    },

    _rebuildBuildBars() {
      const wRow = $('weaponSlots');
      wRow.innerHTML = '';
      for (let i = 0; i < Game.weapons.length; i++) {
        const w = Game.weapons[i];
        const def = WEAPONS[w.id];
        const el = document.createElement('div');
        el.className = 'slot-chip' + (def.evolved ? ' evolved' : '');
        el.title = def.name + (def.evolved ? '（覺醒）' : ' Lv.' + w.lv);
        el.innerHTML = def.icon + '<span class="slot-lv">' + (def.evolved ? '★' : w.lv) + '</span>';
        wRow.appendChild(el);
      }

      const pRow = $('passiveSlots');
      pRow.innerHTML = '';
      for (const pid in Game.passives) {
        const def = PASSIVES[pid];
        const el = document.createElement('div');
        el.className = 'slot-chip passive';
        el.title = def.name + ' Lv.' + Game.passives[pid];
        el.innerHTML = def.icon + '<span class="slot-lv">' + Game.passives[pid] + '</span>';
        pRow.appendChild(el);
      }

      const gBar = $('gearBar');
      gBar.innerHTML = '';
      for (const slot in GEAR) {
        const tier = Game.gear[slot] || 0;
        const el = document.createElement('div');
        el.className = 'gear-chip' + (tier > 0 ? ' active' : '');
        el.textContent = GEAR[slot].icon + (tier > 0 ? ROMAN[tier - 1] : '-');
        gBar.appendChild(el);
      }
    },

    /* ── Keyboard Dispatch ── */
    onKeyDown(code) {
      // Global mute toggle
      if (code === 'KeyM') {
        Sound.init();
        Sound.toggleMute();
        this.syncMuteBtn();
        return;
      }

      const st = Game.state;

      if (st === 'menu') {
        if (code === 'ArrowLeft' || code === 'KeyA') {
          this.menuIdx = (this.menuIdx + CHARS.length - 1) % CHARS.length;
          this._updateMenuSelection();
          Sound.init(); Sound.click();
        } else if (code === 'ArrowRight' || code === 'KeyD') {
          this.menuIdx = (this.menuIdx + 1) % CHARS.length;
          this._updateMenuSelection();
          Sound.init(); Sound.click();
        } else if (code === 'Enter' || code === 'Space') {
          this.startGame();
        }
        return;
      }

      if (st === 'levelup') {
        if (code === 'Digit1' || code === 'Numpad1') Game.pickChoice(0);
        else if (code === 'Digit2' || code === 'Numpad2') Game.pickChoice(1);
        else if (code === 'Digit3' || code === 'Numpad3') Game.pickChoice(2);
        else if (code === 'Digit4' || code === 'Numpad4') Game.pickChoice(3);
        else if (code === 'ArrowLeft' || code === 'KeyA') {
          this.levelIdx = (this.levelIdx + Game.choices.length - 1) % Game.choices.length;
          this._updateLevelFocus();
          Sound.click();
        } else if (code === 'ArrowRight' || code === 'KeyD') {
          this.levelIdx = (this.levelIdx + 1) % Game.choices.length;
          this._updateLevelFocus();
          Sound.click();
        } else if (code === 'Enter' || code === 'Space') {
          Game.pickChoice(this.levelIdx);
        }
        return;
      }

      if (st === 'shop') {
        const n = this.shopEntries.length;
        if (code === 'Escape' || code === 'KeyE') {
          Sound.click();
          Game.closeShop();
        } else if (n > 0) {
          if (code === 'ArrowLeft' || code === 'KeyA') {
            this.shopIdx = (this.shopIdx + n - 1) % n;
            this._updateShopFocus(); Sound.click();
          } else if (code === 'ArrowRight' || code === 'KeyD') {
            this.shopIdx = (this.shopIdx + 1) % n;
            this._updateShopFocus(); Sound.click();
          } else if (code === 'ArrowUp' || code === 'KeyW') {
            this.shopIdx = (this.shopIdx + n - 4) % n;
            this._updateShopFocus(); Sound.click();
          } else if (code === 'ArrowDown' || code === 'KeyS') {
            this.shopIdx = (this.shopIdx + 4) % n;
            this._updateShopFocus(); Sound.click();
          } else if (code === 'Enter' || code === 'Space') {
            this.shopEntries[this.shopIdx].buy();
          }
        }
        return;
      }

      if (st === 'pause') {
        if (code === 'KeyP' || code === 'Escape') this.togglePause();
        else if (code === 'KeyR') this.startGame();
        return;
      }

      if (st === 'gameover' || st === 'victory') {
        if (code === 'KeyR') this.startGame();
        return;
      }

      if (st === 'playing') {
        if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') Game.tryDash();
        else if (code === 'KeyE') Game.tryInteract();
        else if (code === 'KeyQ') Game.usePotion();
        else if (code === 'KeyB') Game.useTownScroll();
        else if (code === 'KeyP' || code === 'Escape') this.togglePause();
      }
    },

    /* ── Gamepad Discrete Actions ── */
    handlePad() {
      if (!Pad.connected) return;
      if (Pad.justPressed(8)) { // Back -> Mute
        Sound.init();
        Sound.toggleMute();
        this.syncMuteBtn();
      }

      const st = Game.state;
      if (st === 'menu') {
        if (Pad.justPressed(14)) {
          this.menuIdx = (this.menuIdx + CHARS.length - 1) % CHARS.length;
          this._updateMenuSelection(); Sound.click();
        } else if (Pad.justPressed(15)) {
          this.menuIdx = (this.menuIdx + 1) % CHARS.length;
          this._updateMenuSelection(); Sound.click();
        } else if (Pad.justPressed(0) || Pad.justPressed(9)) {
          this.startGame();
        }
        return;
      }

      if (st === 'levelup') {
        if (Pad.justPressed(14)) {
          this.levelIdx = (this.levelIdx + Game.choices.length - 1) % Game.choices.length;
          this._updateLevelFocus(); Sound.click();
        } else if (Pad.justPressed(15)) {
          this.levelIdx = (this.levelIdx + 1) % Game.choices.length;
          this._updateLevelFocus(); Sound.click();
        } else if (Pad.justPressed(0)) {
          Game.pickChoice(this.levelIdx);
        }
        return;
      }

      if (st === 'shop') {
        const n = this.shopEntries.length;
        if (Pad.justPressed(1)) { Sound.click(); Game.closeShop(); return; }
        if (n > 0) {
          if (Pad.justPressed(14)) { this.shopIdx = (this.shopIdx + n - 1) % n; this._updateShopFocus(); Sound.click(); }
          else if (Pad.justPressed(15)) { this.shopIdx = (this.shopIdx + 1) % n; this._updateShopFocus(); Sound.click(); }
          else if (Pad.justPressed(12)) { this.shopIdx = (this.shopIdx + n - 4) % n; this._updateShopFocus(); Sound.click(); }
          else if (Pad.justPressed(13)) { this.shopIdx = (this.shopIdx + 4) % n; this._updateShopFocus(); Sound.click(); }
          else if (Pad.justPressed(0)) { this.shopEntries[this.shopIdx].buy(); }
        }
        return;
      }

      if (st === 'pause') {
        if (Pad.justPressed(9) || Pad.justPressed(1)) this.togglePause();
        return;
      }

      if (st === 'gameover' || st === 'victory') {
        if (Pad.justPressed(0)) this.startGame();
        return;
      }

      if (st === 'playing') {
        if (Pad.justPressed(3)) Game.tryDash();        // Y
        if (Pad.justPressed(2)) Game.tryInteract();    // X
        if (Pad.justPressed(4)) Game.usePotion();      // LB
        if (Pad.justPressed(5)) Game.useTownScroll();  // RB
        if (Pad.justPressed(9)) this.togglePause();    // Start
      }
    }
  };

  global.UI = UI;

  /* ── Bootstrap & Main RAF Loop ── */
  function boot() {
    const canvas = $('gameCanvas');
    const radar = $('radarCanvas');

    Cam.init(canvas);
    Render.init(canvas, radar);
    Input.init(canvas, code => UI.onKeyDown(code));
    Pad.init(() => UI.toast('🎮 手把已連線'));
    UI.init();

    global.addEventListener('resize', () => Cam.resize(canvas));

    let last = performance.now();
    function frame(now) {
      const frameMs = now - last;
      last = now;
      const dt = Math.min(0.05, Math.max(0.001, frameMs / 1000));

      Pad.poll();
      UI.handlePad();

      if (Game.state === 'playing') {
        Game.update(dt);
        Cam.trackFrame(frameMs, canvas);
      }

      Render.draw(dt);
      UI.updateHUD();
      global.requestAnimationFrame(frame);
    }

    global.requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
