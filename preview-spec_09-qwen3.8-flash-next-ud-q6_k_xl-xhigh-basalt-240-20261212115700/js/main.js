'use strict';
/* ═══════════════ main.js ─ UI / 遊戲迴圈 ═══════════════ */

const $ = id => document.getElementById(id);
const BEST_KEY = 'nightfall_best_v1';

const UI = {
  sel: CHARS[0], choices: [], buildSig: '', cache: {},
  el: {},

  init() {
    const e = this.el;
    ['hud', 'menu', 'levelup', 'pause', 'result', 'banner', 'toasts', 'cards', 'chars', 'timer', 'wave',
      'kills', 'gold', 'hpFill', 'hpText', 'xpFill', 'lvBadge', 'bossWrap', 'bossName', 'bossFill',
      'build', 'dashBtn', 'revives', 'shop', 'shopGrid', 'shopGold', 'shopClose', 'gear', 'items',
      'actBtn', 'potBtn', 'townBtn', 'barrier', 'safeT', 'padHelp', 'padChip', 'padDbg', 'villDist', 'pauseBtn', 'muteBtn', 'startBtn', 'resumeBtn', 'quitBtn', 'againBtn',
      'endlessBtn', 'menuBtn', 'resultTitle', 'resultSub', 'resultGrid', 'best'].forEach(k => e[k] = $(k));

    /* 角色選單 */
    e.chars.innerHTML = CHARS.map((c, i) =>
      '<div class="char' + (i === 0 ? ' sel' : '') + '" data-i="' + i + '">' +
      '<div class="ic">' + c.icon + '</div><div class="nm">' + c.name + '</div>' +
      '<div class="ds">' + c.desc + '</div></div>').join('');
    e.chars.addEventListener('click', ev => {
      const t = ev.target.closest('.char');
      if (!t) return;
      this.sel = CHARS[+t.dataset.i];
      [...e.chars.children].forEach(c => c.classList.toggle('sel', c === t));
      Sound.init(); Sound.click();
    });

    e.startBtn.onclick = () => { Sound.init(); Sound.resume(); this.start(); };
    e.resumeBtn.onclick = () => this.setPaused(false);
    e.quitBtn.onclick = () => this.toMenu();
    e.againBtn.onclick = () => this.start();
    e.menuBtn.onclick = () => this.toMenu();
    e.endlessBtn.onclick = () => { Game.endless = true; Game.state = 'playing'; this.hide('result'); this.banner('無盡模式'); };
    e.pauseBtn.onclick = () => this.togglePause();
    e.muteBtn.onclick = () => this.toggleMute();
    e.dashBtn.addEventListener('pointerdown', ev => { ev.preventDefault(); Input.dashQueued = true; });
    e.shopClose.onclick = () => { Game.closeShop(); Sound.click(); };
    const tap = (el, fn) => el.addEventListener('pointerdown', ev => { ev.preventDefault(); fn(); });
    tap(e.actBtn, () => Game.interact());
    tap(e.potBtn, () => Game.usePotion());
    tap(e.townBtn, () => Game.useTown());

    const muted = localStorage.getItem('nightfall_muted') === '1';
    Sound.muted = muted;
    e.muteBtn.textContent = muted ? '🔇' : '🔊';

    document.addEventListener('visibilitychange', () => { if (document.hidden && Game.state === 'playing') this.setPaused(true); });
    this.showBest();
  },

  show(id) { this.el[id].classList.remove('hidden'); },
  hide(id) { this.el[id].classList.add('hidden'); },
  txt(el, v) { if (el && el.textContent !== v) el.textContent = v; },
  /* 數字改變時跳一下 */
  bumpTxt(el, v, cls) {
    if (!el || el.textContent === v) return;
    el.textContent = v;
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  },
  pct(el, v) { const s = clamp(v, 0, 100).toFixed(1) + '%'; if (el.style.width !== s) el.style.width = s; },

  /* ───────── 流程 ───────── */
  start() {
    Sound.init(); Sound.resume();
    Game.reset(this.sel);
    Game.state = 'playing';
    this.buildSig = '';
    this._gearSig = ''; this._itemSig = '';
    ['menu', 'levelup', 'pause', 'result', 'shop'].forEach(id => this.hide(id));
    this.show('hud');
    this.banner('生存 15:00');
  },

  toMenu() {
    Game.state = 'menu';
    Game.reset(this.sel);
    ['levelup', 'pause', 'result', 'hud', 'shop'].forEach(id => this.hide(id));
    this.show('menu');
    this.showBest();
  },

  togglePause() {
    if (Game.state === 'playing') this.setPaused(true);
    else if (Game.state === 'paused') this.setPaused(false);
  },
  setPaused(on) {
    if (on && Game.state === 'playing') { Game.state = 'paused'; this.show('pause'); Sound.click(); }
    else if (!on && Game.state === 'paused') { Game.state = 'playing'; this.hide('pause'); Sound.click(); }
  },

  toggleMute() {
    Sound.muted = !Sound.muted;
    localStorage.setItem('nightfall_muted', Sound.muted ? '1' : '0');
    this.el.muteBtn.textContent = Sound.muted ? '🔇' : '🔊';
  },

  moveChar(dir) {
    const kids = [...this.el.chars.children];
    if (!kids.length) return;
    let i = kids.findIndex(k => k.classList.contains('sel'));
    i = clamp((i < 0 ? 0 : i) + dir, 0, kids.length - 1);
    kids.forEach((k, j) => k.classList.toggle('sel', j === i));
    this.sel = CHARS[+kids[i].dataset.i];
    Sound.init(); Sound.click();
  },

  /* ───────── 升級選單 ───────── */
  openLevelUp() {
    if (Game.state !== 'playing') return;
    Game.state = 'levelup';
    this.choices = Game.buildChoices(4);
    const html = this.choices.map((c, i) => {
      const d = Game.describe(c);
      const cls = c.type === 'evolve' ? ' evolve' : (c.type === 'weapon' || c.type === 'passive') ? ' new' : '';
      return '<div class="card' + cls + '" data-i="' + i + '">' +
        '<span class="tag">' + d.tag + '</span>' +
        '<div class="ic">' + d.icon + '</div>' +
        '<div class="nm" style="color:' + d.color + '">' + d.name + '</div>' +
        '<div class="lv">' + d.lv + '</div>' +
        '<div class="ds">' + d.desc + '</div></div>';
    }).join('');
    this.el.cards.innerHTML = html;
    [...this.el.cards.children].forEach(el => {
      el.onclick = () => this.choose(+el.dataset.i);
      el.onmouseenter = () => Sound.click();
    });
    this.pick = 0; this.markPick();
    this.show('levelup');
    Sound.level();
  },

  markPick() {
    const kids = [...this.el.cards.children];
    kids.forEach((el, i) => el.classList.toggle('sel', i === this.pick));
    if (kids[this.pick] && kids[this.pick].scrollIntoView) kids[this.pick].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  },

  movePick(dir) {
    const n = this.el.cards.children.length;
    if (!n) return;
    this.pick = clamp((this.pick === undefined ? 0 : this.pick) + dir, 0, n - 1);
    this.markPick();
    Sound.click();
  },

  choose(i) {
    if (Game.state !== 'levelup') return;
    const c = this.choices[i];
    if (!c) { Sound.deny(); return; }
    Game.applyChoice(c);
    Game.player.invuln = Math.max(Game.player.invuln, 0.7);   /* 選完卡給一點喘息時間 */
    this.hide('levelup');
    Game.state = 'playing';
    Sound.resume();
  },

  /* ───────── 商店 ───────── */
  showShop() { this.shopPick = 0; this.renderShop(); this.show('shop'); },
  moveShop(dir) {
    const n = this.el.shopGrid.children.length;
    if (!n) return;
    this.shopPick = clamp((this.shopPick || 0) + dir, 0, n - 1);
    this.renderShop();
    Sound.click();
  },
  buyPick() {
    const el = this.el.shopGrid.children[this.shopPick || 0];
    if (el && Game.buy(el.dataset.k)) this.renderShop(); else Sound.deny();
  },
  hideShop() { this.hide('shop'); },

  renderShop() {
    const list = Game.shopList();
    this.el.shopGold.textContent = String(Game.gold);
    this.el.shopGrid.innerHTML = list.map(o => {
      const price = o.maxed ? '已滿' : o.cost + ' 金';
      const cls = 'good' + (o.maxed ? ' maxed' : '') + (o.can || o.maxed ? '' : ' no');
      return '<div class="' + cls + '" data-k="' + o.key + '">' +
        '<div class="ic">' + o.icon + '</div>' +
        '<div class="t"><div class="nm">' + o.name + (o.note ? ' <span style="color:#a295b3;font-weight:600;font-size:11px">' + o.note + '</span>' : '') + '</div>' +
        '<div class="ds">' + o.desc + '</div></div>' +
        '<div class="price">' + price + '</div></div>';
    }).join('');
    [...this.el.shopGrid.children].forEach(el => {
      el.onclick = () => { if (Game.buy(el.dataset.k)) this.renderShop(); };
    });
    const kids = [...this.el.shopGrid.children];
    kids.forEach((el, i) => el.classList.toggle('sel', i === this.shopPick));
    if (kids[this.shopPick] && kids[this.shopPick].scrollIntoView) kids[this.shopPick].scrollIntoView({ block: 'nearest' });
  },

  /* ───────── 結算 ───────── */
  openGameOver() {
    if (Game.state !== 'playing') return;
    Game.state = 'gameover';
    Sound.die(); FX.bang('255,40,60', 0.7); Cam.kick(12);
    this.saveBest();
    this.result(false);
  },

  openVictory() {
    if (Game.state !== 'playing') return;
    Game.state = 'victory';
    Sound.win(); FX.bang('255,220,140', 0.9);
    this.saveBest();
    this.result(true);
  },

  result(win) {
    const s = Game.summary();
    const el = this.el;
    el.resultTitle.textContent = win ? '你 活 下 來 了' : '你 死 了';
    $('result').className = 'overlay ' + (win ? 'win' : 'lose');
    el.resultSub.textContent = (win ? '撐過了永夜的 15 分鐘，' : '') + s.char + ' · 存活 ' + fmtTime(s.time);
    const cell = (k, v) => '<div class="cell"><span>' + k + '</span><b>' + v + '</b></div>';
    el.resultGrid.innerHTML =
      cell('存活時間', fmtTime(s.time)) + cell('擊殺', s.kills) + cell('等級', s.level) +
      cell('金幣', s.gold) + cell('總傷害', s.dealt) + cell('被擊中', s.taken) +
      '<div class="cell" style="grid-column:1/-1"><span>構築</span><b style="font-size:14px;line-height:1.6">' + (s.weapons || '—') + '</b></div>';
    el.endlessBtn.classList.toggle('hidden', !win);
    this.show('result');
  },

  saveBest() {
    const s = Game.summary();
    const old = this.loadBest();
    if (!old || s.time > old.time + 0.5 || (Math.abs(s.time - old.time) < 0.5 && s.kills > old.kills)) {
      localStorage.setItem(BEST_KEY, JSON.stringify(s));
    }
  },
  loadBest() {
    try { return JSON.parse(localStorage.getItem(BEST_KEY) || 'null'); } catch (e) { return null; }
  },
  showBest() {
    const b = this.loadBest();
    this.el.best.innerHTML = b
      ? '最佳紀錄 · <b>' + fmtTime(b.time) + '</b> · 擊殺 <b>' + b.kills + '</b> · <b>Lv.' + b.level + '</b>（' + b.char + '）'
      : '還沒有紀錄 —— 成為第一個活過永夜的人';
  },

  /* ───────── 提示 ───────── */
  banner(text) {
    const b = this.el.banner;
    b.textContent = text;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  },
  setPadChip(on, label) {
    const el = this.el.padChip;
    if (!el) return;
    if (label && el.textContent !== label) el.textContent = label;
    else if (!label && on && el.textContent !== '🎮 手把已連線') el.textContent = '🎮 手把已連線';
    if (el.classList.contains('hidden') === on) el.classList.toggle('hidden', !on);
  },

  showPadHelp(on) {
    const el = this.el.padHelp;
    if (!el) return;
    const show = !!on && Game.state === 'playing';      /* 選單／商店開啟時不佔畫面 */
    el.classList.toggle('hidden', !show);
  },

  toast(msg) {
    const box = this.el.toasts;
    if (box.children.length > 4) box.removeChild(box.firstChild);
    const d = document.createElement('div');
    d.className = 'toast';
    d.textContent = msg;
    box.appendChild(d);
    setTimeout(() => { if (d.parentNode) d.parentNode.removeChild(d); }, 1850);
  },

  /* ───────── HUD ───────── */
  syncHud() {
    const e = this.el, g = Game;
    if (g.state === 'menu' || !g.player) return;
    const p = g.player;
    this.txt(e.timer, fmtTime(g.time));
    this.bumpTxt(e.kills, String(g.kills), 'bump');
    this.bumpTxt(e.gold, String(g.gold), 'bump');
    this.txt(e.wave, (g.endless ? '無盡 · ' : '') + '第 ' + g.wave + ' 波');
    this.pct(e.hpFill, p.hp / p.maxhp * 100);
    this.txt(e.hpText, Math.ceil(p.hp) + ' / ' + Math.round(p.maxhp));
    this.pct(e.xpFill, g.xp / g.xpNext * 100);
    this.bumpTxt(e.lvBadge, String(g.level), 'pop');

    if (g.boss && !g.boss.dead) {
      e.bossWrap.classList.remove('hidden');
      this.txt(e.bossName, g.boss.def.name);
      this.pct(e.bossFill, g.boss.hp / g.boss.maxhp * 100);
    } else if (!e.bossWrap.classList.contains('hidden')) e.bossWrap.classList.add('hidden');

    const list = g.buildList();
    const sig = list.map(o => o.icon + o.lv).join('|');
    if (sig !== this.buildSig) {
      this.buildSig = sig;
      e.build.innerHTML = list.map(o =>
        '<div class="slot' + (o.p ? ' p' : '') + (o.ev ? ' ev' : '') + '">' + o.icon +
        '<i>' + o.lv + '</i></div>').join('');
    }
    this.txt(e.revives, p.revives > 0 ? '復活 ×' + p.revives : '');
    const gearSig = ['weapon', 'armor', 'boots', 'trinket'].map(k => p.gear[k]).join('/');
    if (gearSig !== this._gearSig) {
      this._gearSig = gearSig;
      e.gear.innerHTML = ['weapon', 'armor', 'boots', 'trinket'].map(k => {
        const lv = p.gear[k];
        return '<div class="gear' + (lv ? ' on' : '') + '" title="' + GEAR[k].name + '">' + GEAR[k].icon +
          (lv ? '<b>' + lv + '</b>' : '') + '</div>';
      }).join('');
    }
    const itemSig = p.items.potion + '/' + p.items.town;
    if (itemSig !== this._itemSig) {
      this._itemSig = itemSig;
      e.items.innerHTML = (p.items.potion ? '<span>🧪 ' + p.items.potion + '</span>' : '') +
        (p.items.town ? '<span>📜 ' + p.items.town + '</span>' : '');
    }
    if (Game.state === 'shop') this.txt(e.shopGold, String(Game.gold));
    /* 結界狀態 */
    const vr = Game.villageR();
    const showB = (vr > 1 && Game.inVillage()) || Game.barrierDown > 0;
    e.barrier.classList.toggle('hidden', !showB);
    if (showB) {
      const txt = Game.barrierDown > 0 ? '結界崩潰・安全區仍在' : '村莊結界 ' + Math.round(Game.barrierHp * 100) + '%';
      this.txt(e.barrier, txt);
      e.barrier.classList.toggle('warn', Game.barrierDown > 0 || Game.barrierHp < 0.55);
    }

    /* 村莊距離（右上小地圖下方；已在村莊範圍內就收起來） */
    const vd = dist(p.x, p.y, VILLAGE.x, VILLAGE.y);
    const showD = vd > VILLAGE.r;
    e.villDist.classList.toggle('hidden', !showD);
    if (showD) this.txt(e.villDist, '🏠 村莊 ' + Math.round(vd / 10) + 'm');

    /* 絕對安全區倒數（只在結界崩潰／壓制期間、圈內顯示，剩 3 秒閃紅） */
    const inCore = g.inSafeCore() && g.barrierDown > 0;
    e.safeT.classList.toggle('hidden', !inCore);
    if (inCore) {
      this.txt(e.safeT, '🛡 安全區 ' + Math.max(0, p.safeT).toFixed(1) + 's');
      e.safeT.classList.toggle('warn', p.safeT <= 3);
    }

    /* 觸控用的互動按鈕（有對應對象時才出現） */
    const nearShop = Game.nearShop(), nearFire = Game.nearFire();
    e.actBtn.classList.toggle('hidden', !(nearShop || nearFire) || Game.state !== 'playing');
    this.txt(e.actBtn, nearShop ? '交易' : '休息');
    e.potBtn.classList.toggle('hidden', !p.items.potion || Game.state !== 'playing');
    e.townBtn.classList.toggle('hidden', !p.items.town || Game.state !== 'playing');
    const cool = p.dashCd > 0;
    e.dashBtn.classList.toggle('cool', cool);
    this.txt(e.dashBtn, cool ? '衝刺 ' + p.dashCd.toFixed(1) : '衝刺');
  },

  onKey(code) {
    const st = Game.state;
    if (st === 'levelup') {
      const i = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Numpad1: 0, Numpad2: 1, Numpad3: 2, Numpad4: 3 }[code];
      if (i !== undefined) { this.choose(i); return; }
    }
    if (st === 'menu' && (code === 'ArrowLeft' || code === 'ArrowUp')) { this.moveChar(-1); return; }
    if (st === 'menu' && (code === 'ArrowRight' || code === 'ArrowDown')) { this.moveChar(1); return; }
    if (st === 'shop' && (code === 'ArrowUp' || code === 'ArrowLeft')) { this.moveShop(-1); return; }
    if (st === 'shop' && (code === 'ArrowDown' || code === 'ArrowRight')) { this.moveShop(1); return; }
    if (st === 'levelup' && (code === 'ArrowLeft' || code === 'ArrowUp')) { this.movePick(-1); return; }
    if (st === 'levelup' && (code === 'ArrowRight' || code === 'ArrowDown')) { this.movePick(1); return; }
    if (code === 'F9') { Pad.toggleDebug(); return; }
    if (code === 'KeyM') { this.toggleMute(); return; }
    if (code === 'KeyE') { Game.interact(); return; }
    if (code === 'KeyQ') { Game.usePotion(); return; }
    if (code === 'KeyB') { Game.useTown(); return; }
    if (code === 'Escape') { if (Game.state === 'shop') Game.closeShop(); else this.togglePause(); return; }
    if (code === 'KeyP') { if (Game.state !== 'shop') this.togglePause(); return; }
    if (code === 'Enter') {
      if (st === 'shop') { this.buyPick(); return; }
      if (st === 'menu' || st === 'gameover') { this.start(); return; }
      if (st === 'victory') { this.el.endlessBtn.click(); return; }
      if (st === 'paused') { this.setPaused(false); return; }
    }
    if (code === 'KeyR' && (st === 'paused' || st === 'gameover' || st === 'victory')) this.start();
  }
};

const Main = {
  cv: null, last: 0, idle: 0,

  boot() {
    this.cv = $('game');
    Render.init(this.cv);
    this.resize();
    Pad.init();
    Input.init();
    UI.init();
    Minimap.init();
    Game.reset(UI.sel);
    Game.state = 'menu';
    window.addEventListener('resize', () => this.resize());
    this.last = performance.now();
    requestAnimationFrame(t => this.loop(t));
  },

  resize() {
    Cam.resize(this.cv);
    Render.makeVignette();
    Render.invalidate();
    Minimap.resize();
  },

  loop(ts) {
    const dt = Math.min(0.05, Math.max(0, (ts - this.last) / 1000));
    const gap = ts - this.last; this.last = ts;
    if (gap > 0 && gap < 400) Cam.auto(gap, this.cv);
    Pad.poll(Math.min(0.05, gap / 1000 || 0.016));

    if (Game.state === 'playing') {
      Game.update(dt);
    } else {
      this.idle += dt;
      if (Game.state === 'menu' && Game.player) {
        Cam.x = Game.player.x + Math.sin(this.idle * 0.25) * 70;
        Cam.y = Game.player.y + Math.cos(this.idle * 0.2) * 46;
      }
    }
    FX.update(dt);
    Render.frame(Game.state === 'playing' ? dt : Math.min(dt, 0.033));
    UI.syncHud();
    Minimap.frame();
    requestAnimationFrame(t => this.loop(t));
  }
};

window.addEventListener('DOMContentLoaded', () => Main.boot());
