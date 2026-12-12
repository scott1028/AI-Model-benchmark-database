'use strict';
/* ═══════════════ core.js ─ 工具 / 輸入 / 音效 / 攝影機 / 特效 ═══════════════ */

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
function rand(a, b) { return b === undefined ? Math.random() * a : a + Math.random() * (b - a); }
function randInt(a, b) { return Math.floor(rand(a, b + 1)); }
function pick(list) { return list[(Math.random() * list.length) | 0]; }
function chance(p) { return Math.random() < p; }
function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }
function dist2(ax, ay, bx, by) { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }
function angleTo(ax, ay, bx, by) { return Math.atan2(by - ay, bx - ax); }
function fmtTime(s) {
  s = Math.max(0, Math.floor(s));
  return String((s / 60) | 0).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
/* #hex / rgb() → rgba() */
function rgba(col, a) {
  if (col.charAt(0) === '#') {
    let h = col.slice(1);
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  if (col.indexOf('rgb(') === 0) return col.replace('rgb(', 'rgba(').replace(')', ',' + a + ')');
  return col;
}

/* 用於場景裝飾的決定性雜訊 */
function hash2(x, y) {
  let h = (x | 0) * 374761393 + (y | 0) * 668265263;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

/* ───────────── 音效（純 WebAudio 合成，無外部檔案） ───────────── */
const Sound = {
  ctx: null, master: null, muted: false, noiseBuf: null, gates: {},
  init() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.32;
      this.master.connect(this.ctx.destination);
    } catch (e) { this.ctx = null; }
  },
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); },
  gate(name, gap) {
    const t = performance.now();
    if (this.gates[name] && t - this.gates[name] < gap) return false;
    this.gates[name] = t; return true;
  },
  tone(o) {
    if (!this.ctx || this.muted) return;
    const d = o.d || 0.12, t = this.ctx.currentTime + (o.delay || 0);
    const osc = this.ctx.createOscillator(), g = this.ctx.createGain();
    osc.type = o.type || 'square';
    osc.frequency.setValueAtTime(Math.max(20, o.f), t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t + d);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(o.v === undefined ? 0.5 : o.v, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + d + 0.03);
  },
  noise(o) {
    if (!this.ctx || this.muted) return;
    if (!this.noiseBuf) {
      const n = Math.floor(this.ctx.sampleRate * 0.6);
      this.noiseBuf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
      const ch = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < n; i++) ch[i] = Math.random() * 2 - 1;
    }
    const d = o.d || 0.2, t = this.ctx.currentTime + (o.delay || 0);
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = o.type || 'lowpass'; flt.frequency.setValueAtTime(o.f || 900, t);
    if (o.f2) flt.frequency.exponentialRampToValueAtTime(Math.max(40, o.f2), t + d);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(o.v === undefined ? 0.35 : o.v, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    src.connect(flt); flt.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + d + 0.02);
  },
  hit()   { if (this.gate('hit', 45)) this.noise({ d: 0.07, f: 2600, f2: 700, v: 0.16 }); },
  crit()  { if (this.gate('crit', 70)) this.tone({ f: 1180, f2: 2100, d: 0.09, type: 'triangle', v: 0.24 }); },
  kill()  { if (this.gate('kill', 55)) this.noise({ d: 0.13, f: 700, f2: 120, v: 0.2 }); },
  gem()   { if (this.gate('gem', 40)) this.tone({ f: 880 + Math.random() * 260, f2: 1500, d: 0.07, type: 'sine', v: 0.16 }); },
  coin()  { if (this.gate('coin', 60)) { this.tone({ f: 1240, d: 0.05, type: 'square', v: 0.13 }); this.tone({ f: 1660, d: 0.07, type: 'square', v: 0.11, delay: 0.05 }); } },
  heal()  { if (this.gate('heal', 120)) this.tone({ f: 520, f2: 980, d: 0.22, type: 'sine', v: 0.3 }); },
  hurt()  { this.noise({ d: 0.2, f: 420, f2: 90, v: 0.42 }); this.tone({ f: 180, f2: 70, d: 0.2, type: 'sawtooth', v: 0.26 }); },
  dash()  { this.noise({ d: 0.18, f: 400, f2: 2400, type: 'highpass', v: 0.22 }); },
  level() { [523, 659, 784, 1047].forEach((f, i) => this.tone({ f, d: 0.2, type: 'triangle', v: 0.28, delay: i * 0.07 })); },
  evolve(){ [392, 523, 659, 880, 1175].forEach((f, i) => this.tone({ f, d: 0.34, type: 'sine', v: 0.3, delay: i * 0.09 })); },
  chest() { [659, 831, 988, 1319].forEach((f, i) => this.tone({ f, d: 0.26, type: 'triangle', v: 0.26, delay: i * 0.06 })); },
  boss()  { this.tone({ f: 70, f2: 46, d: 1.5, type: 'sawtooth', v: 0.5 }); this.noise({ d: 1.2, f: 300, f2: 60, v: 0.3 }); },
  boom()  { this.noise({ d: 0.7, f: 1400, f2: 60, v: 0.55 }); this.tone({ f: 120, f2: 35, d: 0.5, type: 'square', v: 0.3 }); },
  die()   { [440, 349, 262, 175].forEach((f, i) => this.tone({ f, d: 0.5, type: 'sawtooth', v: 0.3, delay: i * 0.16 })); },
  win()   { [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone({ f, d: 0.5, type: 'triangle', v: 0.3, delay: i * 0.12 })); },
  click() { this.tone({ f: 640, d: 0.05, type: 'square', v: 0.14 }); },
  deny()  { this.tone({ f: 190, f2: 130, d: 0.14, type: 'square', v: 0.18 }); }
};

/* ───────────── 輸入：鍵盤 + 觸控搖桿 ───────────── */
const Input = {
  keys: new Set(),
  joy: { on: false, id: null, ox: 0, oy: 0, x: 0, y: 0 },
  mouse: { sx: 0, sy: 0 },
  pointer: 'none',                      /* 'mouse' | 'touch'：最後使用的輸入裝置 */
  dashQueued: false,
  pad: null,                             /* 於 init() 綁定 Pad（避免宣告順序問題） */
  touch: ('ontouchstart' in window) || navigator.maxTouchPoints > 0,
  init() {
    this.pad = (typeof Pad !== 'undefined') ? Pad : null;
    window.addEventListener('keydown', e => {
      if (e.repeat) return;
      const c = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(c) >= 0) e.preventDefault();
      this.keys.add(c);
      if (c === 'Space' || c === 'ShiftLeft') this.dashQueued = true;
      if (typeof UI !== 'undefined') UI.onKey(c);
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    window.addEventListener('mousemove', e => {
      this.mouse.sx = e.clientX; this.mouse.sy = e.clientY; this.pointer = 'mouse';
    });
    window.addEventListener('mousedown', e => {
      this.mouse.sx = e.clientX; this.mouse.sy = e.clientY; this.pointer = 'mouse';
    });

    const joyEl = document.getElementById('joy');
    const start = (id, x, y) => {
      this.pointer = 'touch';
      this.joy.on = true; this.joy.id = id;
      this.joy.ox = this.joy.x = x; this.joy.oy = this.joy.y = y;
      joyEl.style.left = x + 'px'; joyEl.style.top = y + 'px'; joyEl.style.opacity = '.9';
      joyEl.firstChild.style.transform = 'translate(0,0)';
    };
    const move = (x, y) => {
      this.joy.x = x; this.joy.y = y;
      let dx = x - this.joy.ox, dy = y - this.joy.oy;
      const len = Math.hypot(dx, dy), max = 52;
      if (len > max) { dx = dx / len * max; dy = dy / len * max; }
      joyEl.firstChild.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    };
    const end = () => {
      this.joy.on = false; this.joy.id = null; joyEl.style.opacity = '0';
    };
    window.addEventListener('touchstart', e => {
      if (this.joy.on) return;
      const t = e.changedTouches[0];
      const tgt = e.target;
      if (tgt && tgt.closest && tgt.closest('button, .card, .char, .overlay')) return;
      start(t.identifier, t.clientX, t.clientY);
    }, { passive: true });
    window.addEventListener('touchmove', e => {
      for (const t of e.changedTouches) if (t.identifier === this.joy.id) move(t.clientX, t.clientY);
    }, { passive: true });
    window.addEventListener('touchend', e => {
      for (const t of e.changedTouches) if (t.identifier === this.joy.id) end();
    }, { passive: true });
    window.addEventListener('touchcancel', () => end());
  },
  axis() {
    let x = 0, y = 0;
    const k = this.keys;
    if (this.pad && this.pad.connected) { x += this.pad.mx; y += this.pad.my; }
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) y -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y += 1;
    if (!x && !y && this.joy.on) {
      let dx = this.joy.x - this.joy.ox, dy = this.joy.y - this.joy.oy;
      const len = Math.hypot(dx, dy);
      if (len > 8) { const n = Math.min(1, len / 46); x = dx / len * n; y = dy / len * n; }
    }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x: x, y: y, len: Math.min(1, len) };
  },
  /* 「最後實際操作的裝置」決定攻擊方向：動滑鼠＝滑鼠、推搖桿＝手把；純觸控維持自動鎖定 */
  aiming() { return this.pointer === 'mouse' || this.pointer === 'pad' || !!(this.pad && this.pad.used); },
  aimWorld() {
    if (this.pointer === 'mouse') {
      return { x: Cam.x + (this.mouse.sx - Cam.w / 2) / Cam.scale, y: Cam.y + (this.mouse.sy - Cam.h / 2) / Cam.scale };
    }
    const pd = this.pad;
    if (pd && pd.used && pd.aimMag > 0.05) {           /* 右類比：以角色為圓心的準心 */
      const d = 92 + pd.aimMag * 78;                    /* 準心貼著角色（92~170），方向一眼可辨 */
      return { x: Cam.x + pd.ax * d, y: Cam.y + pd.ay * d };
    }
    return null;                                        /* 沒推＝維持最後方向（仍屬手動瞄準） */
  },
  takeDash() { const d = this.dashQueued; this.dashQueued = false; return d; }
};

/* ───────────── 攝影機 ───────────── */
const Cam = {
  x: 0, y: 0, shake: 0, ox: 0, oy: 0, scale: 1, w: 0, h: 0, dpr: 1,
  /* 自動解析度：跑不满 60fps 時降取樣倍率（只影響清晰度，不減內容） */
  baseDpr: 1, rsIdx: 0, RS: [1.5, 1.25, 1, 0.85, 0.72], avg: 16, late: 0, good: 0, cool: 0,
  setScale(cv) {
    this.dpr = Math.max(0.6, Math.min(this.baseDpr, this.RS[this.rsIdx]));
    this.resize(cv);
  },
  /* 用「慢幀比例」判斷：比 vsync 間距（取整數倍）還慢的幀佔多少。
     間歇性掉幀時連續計數永遠不會觸發，所以改用移動平均的比例。 */
  auto(ms, cv) {
    this.avg += (ms - this.avg) * 0.06;
    const vs = Math.max(6.5, Math.round(this.avg / 16.7) * 16.7);      /* 推測的 vsync 間距 */
    const isLate = (this.avg > 13 && ms > vs * 1.08) ? 1 : 0;
    this.late += (isLate - this.late) * 0.05;
    this.good += ((isLate ? 0 : 1) - this.good) * 0.02;              /* 較慢的移動平均＝要穩定一陣才敢加回解析度 */
    if (this.cool > 0) { this.cool -= ms; return; }
    if (this.late > 0.2 && this.rsIdx < this.RS.length - 1) {
      this.rsIdx++; this.good = 0; this.cool = 1400; this.setScale(cv);
    } else if (this.late < 0.02 && this.good > 0.97 && this.rsIdx > 0) {
      this.rsIdx--; this.good = 0; this.cool = 6000; this.setScale(cv);
    }
  },
  resize(cv) {
    this.baseDpr = Math.min(1.5, window.devicePixelRatio || 1);
    this.w = window.innerWidth; this.h = window.innerHeight;
    /* 總畫素上限：超過就降取樣倍率（內容與特效完全不變） */
    const cap = Math.sqrt(3.2e6 / Math.max(1, this.w * this.h));
    this.baseDpr = Math.min(this.baseDpr, Math.max(0.75, cap));
    this.dpr = Math.max(0.6, Math.min(this.baseDpr, this.RS[this.rsIdx]));
    cv.width = Math.floor(this.w * this.dpr); cv.height = Math.floor(this.h * this.dpr);
    cv.style.width = this.w + 'px'; cv.style.height = this.h + 'px';
    this.scale = clamp(Math.min(this.w, this.h) / 600, 0.78, 1.45);
  },
  follow(x, y, dt) {
    this.x = lerp(this.x, x, 1 - Math.pow(0.0008, dt));
    this.y = lerp(this.y, y, 1 - Math.pow(0.0008, dt));
    this.shake *= Math.pow(0.02, dt);
    if (this.shake < 0.05) this.shake = 0;
    const s = this.shake;
    this.ox = rand(-s, s); this.oy = rand(-s, s);
  },
  kick(v) { this.shake = Math.min(18, this.shake + v); },
  /* 可見世界的範圍（用於生成與剔除） */
  view() {
    const hw = this.w / this.scale / 2, hh = this.h / this.scale / 2;
    return { x0: this.x - hw, x1: this.x + hw, y0: this.y - hh, y1: this.y + hh, hw: hw, hh: hh };
  },
  apply(ctx) {
    const s = this.scale * this.dpr;
    ctx.setTransform(s, 0, 0, s, (-this.x + this.w / 2 / this.scale + this.ox) * s,
      (-this.y + this.h / 2 / this.scale + this.oy) * s);
  }
};

/* ───────────── 粒子 / 傷害數字 ───────────── */
const FX = {
  parts: [], texts: [], decals: [], flash: 0, flashColor: '255,255,255', hurtFx: 0,
  reset() { this.parts.length = 0; this.texts.length = 0; this.decals.length = 0; this.flash = 0; this.hurtFx = 0; },
  part(x, y, vx, vy, life, size, color, kind) {
    if (this.parts.length > 1100) return;
    this.parts.push({ x: x, y: y, vx: vx, vy: vy, life: life, max: life, size: size, color: color, kind: kind || 'dot' });
  },
  burst(x, y, n, color, spd, size) {
    for (let i = 0; i < n; i++) {
      const a = rand(TAU), s = rand(spd * 0.25, spd);
      this.part(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(0.2, 0.5), rand(size * 0.5, size), color, 'dot');
    }
  },
  spark(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      const a = rand(TAU), s = rand(90, 320);
      this.part(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(0.12, 0.3), rand(1.5, 3.5), color, 'spark');
    }
  },
  smoke(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      const a = rand(TAU), s = rand(10, 70);
      this.part(x, y, Math.cos(a) * s, Math.sin(a) * s - 20, rand(0.4, 0.9), rand(6, 16), color, 'smoke');
    }
  },
  /* 地面血漬／焦痕，會慢慢淡掉 */
  blood(x, y, n, color, size) {
    for (let i = 0; i < n; i++) {
      if (this.decals.length > 140) this.decals.shift();
      const a = rand(TAU), d = rand(0, size || 16);
      this.decals.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.6, r: rand(3, 9), rot: rand(TAU), life: rand(7, 13), max: 13, color: color });
    }
  },
  ring(x, y, r, color) { this.part(x, y, 0, 0, 0.35, r, color, 'ring'); },
  text(x, y, str, color, size) {
    if (this.texts.length > 90) this.texts.shift();
    this.texts.push({ x: x + rand(-6, 6), y: y - 6, vy: -46, life: 0.75, max: 0.75, str: str, color: color, size: size || 15 });
  },
  bang(color, amount) { this.flash = Math.max(this.flash, amount); this.flashColor = color; },
  update(dt) {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      if (p.life <= 0) { this.parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      const damp = p.kind === 'smoke' ? 0.6 : 0.02;
      p.vx *= Math.pow(damp, dt); p.vy *= Math.pow(damp, dt);
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt; if (t.life <= 0) { this.texts.splice(i, 1); continue; }
      t.y += t.vy * dt; t.vy *= Math.pow(0.15, dt);
    }
    for (let i = this.decals.length - 1; i >= 0; i--) {
      this.decals[i].life -= dt;
      if (this.decals[i].life <= 0) this.decals.splice(i, 1);
    }
    this.flash *= Math.pow(0.02, dt);
    this.hurtFx = Math.max(0, this.hurtFx - dt * 1.6);
  }
};

/* ───────────── 手把（Gamepad API） ─────────────
   左類比＝移動、右類比＝技能方向（等同滑鼠準心）、LB/RB＝藥水/回城、
   X/A＝互動、Y/B＝衝刺、Start＝暫停、Back＝靜音。
   多隻手把：最近被操作的那隻自動取得控制權（最後按的說話），
   其餘手把的輸入會被忽略，擱著的搖桿漂移不會干擾操作。 */
const Pad = {
  slots: [], gp: null, ownerIdx: -1, connected: false, used: false, label: '',
  mx: 0, my: 0, ax: 0, ay: 0, aimMag: 0, active: false, idleT: 99, switchT: 0,
  debug: false, dbgT: 1,
  DEAD: 0.2,
  /* Standard Gamepad 對映 */
  BTN: { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT', 8: 'BACK', 9: 'START', 10: 'L3', 11: 'R3', 12: 'UP', 13: 'DOWN', 14: 'LEFT', 15: 'RIGHT' },

  init() {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) for (const sl of this.slots) { sl.prev = []; sl.up = sl.dn = sl.lf = sl.rt = 0; }   /* 切分頁回來別卡鍵 */
    });
  },

  poll(dt) {
    const list = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    if (this.switchT > 0) this.switchT -= dt;

    /* 1) 重建插槽表：新連線、拔除都在這裡收斂（不依賴事件，熱插拔一定跟得上） */
    const arr = [];
    for (let i = 0; i < list.length; i++) {
      const gp = list[i];
      if (!gp || !gp.connected) continue;
      let sl = null;
      for (const o of this.slots) if (o.idx === i) { sl = o; break; }
      if (!sl) {
        sl = { idx: i, gp: gp, label: (gp.id || '控制器').split(' ').slice(0, 4).join(' '),
               prev: [], mx: 0, my: 0, ax: 0, ay: 0, aimMag: 0, act: false, fresh: false, wasHot: false,
               up: 0, dn: 0, lf: 0, rt: 0, uiCd: 0 };
        if (typeof UI !== 'undefined') UI.toast('🎮 已連線：' + sl.label);
      }
      sl.gp = gp;
      arr.push(sl);
    }
    const lost = this.slots.filter(o => !arr.some(a => a.idx === o.idx));
    if (lost.length && typeof UI !== 'undefined') UI.toast('🎮 ' + lost[0].label + ' 已斷線');
    this.slots = arr;

    if (!arr.length) {
      this.connected = false; this.ownerIdx = -1; this.gp = null;
      this.mx = this.my = this.ax = this.ay = this.aimMag = 0;
      if (typeof UI !== 'undefined') { UI.showPadHelp(false); UI.setPadChip(false); }
      if (this.debug) { const el = document.getElementById('padDbg'); if (el) el.textContent = '（沒有手把連線）'; }
      return;
    }
    this.connected = true;

    /* 2) 逐槽讀類比＋按鈕邊界 */
    const events = [];
    for (const sl of arr) {
      const gp = sl.gp, keys = [];
      const axv = gp.axes.length > 0 ? gp.axes[0] : 0, ayv = gp.axes.length > 1 ? gp.axes[1] : 0;
      const rxv = gp.axes.length > 2 ? gp.axes[2] : 0, ryv = gp.axes.length > 3 ? gp.axes[3] : 0;
      const am = Math.hypot(axv, ayv), rm = Math.hypot(rxv, ryv);
      if (am > this.DEAD) { const n = Math.min(1, (am - this.DEAD) / (1 - this.DEAD)); sl.mx = axv / am * n; sl.my = ayv / am * n; }
      else { sl.mx = 0; sl.my = 0; }
      if (rm > 0.3) { const n = Math.min(1, (rm - 0.3) / 0.7); sl.ax = rxv / rm * n; sl.ay = ryv / rm * n; sl.aimMag = n; this.used = true; }
      else sl.aimMag = 0;
      const hot = am > 0.35 || rm > 0.35;                                /* 「有在動」→ 可搶控制權 */
      sl.fresh = (hot && !sl.wasHot);                                    /* 只在「推進來的那一下」爭取瞄準權，按住不重搶 */
      sl.wasHot = hot;
      sl.act = hot;
      for (let b2 = 0; b2 < gp.buttons.length; b2++) {
        const b = gp.buttons[b2], on = !!(b.pressed || b.value > 0.5), wasOn = sl.prev[b2] === true;
        sl.prev[b2] = on;
        if (on && !wasOn) { keys.push(this.BTN[b2] !== undefined ? this.BTN[b2] : ('BTN' + b2)); sl.act = true; }
      }
      /* 升級／商店：左類比上下選項目；主選單：左右（或上下）換角色 */
      const uiState = typeof Game !== 'undefined' && this.isUi(Game.state);
      const menu = typeof Game !== 'undefined' && Game.state === 'menu';
      sl.up += ((am > 0.55 && ayv < -0.5 ? 1 : 0) - sl.up) * 0.25;
      sl.dn += ((am > 0.55 && ayv > 0.5 ? 1 : 0) - sl.dn) * 0.25;
      sl.lf += ((am > 0.55 && axv < -0.5 ? 1 : 0) - sl.lf) * 0.25;
      sl.rt += ((am > 0.55 && axv > 0.5 ? 1 : 0) - sl.rt) * 0.25;
      if (uiState && sl.uiCd <= 0 && sl.idx === this.ownerIdx) {
        if (menu) {
          if (sl.lf > 0.7) { keys.push('LEFT'); sl.uiCd = 0.28; }
          else if (sl.rt > 0.7) { keys.push('RIGHT'); sl.uiCd = 0.28; }
          else if (sl.up > 0.7) { keys.push('UP'); sl.uiCd = 0.28; }
          else if (sl.dn > 0.7) { keys.push('DOWN'); sl.uiCd = 0.28; }
        } else if (sl.up > 0.7) { keys.push('UP'); sl.uiCd = 0.18; }
        else if (sl.dn > 0.7) { keys.push('DOWN'); sl.uiCd = 0.18; }
      }
      sl.up = sl.up < 0.2 ? 0 : sl.up; sl.dn = sl.dn < 0.2 ? 0 : sl.dn;
      sl.lf = sl.lf < 0.2 ? 0 : sl.lf; sl.rt = sl.rt < 0.2 ? 0 : sl.rt;
      sl.uiCd = Math.max(0, sl.uiCd - dt);
      if (keys.length) events.push({ sl: sl, keys: keys });
    }

    /* 3) 控制權：有動的那隻取得；沒人動就維持現狀；都沒主人時先不認，
          避免擱著的搖桿（漂移）還沒被玩就搶走方向 */
    let owner = null;
    for (const sl of arr) if (sl.idx === this.ownerIdx) { owner = sl; break; }
    const actor = (owner && owner.act) ? owner : arr.find(sl => sl.act) || null;
    if (actor && actor !== owner) {
      if (owner && arr.length > 1 && this.switchT <= 0 && typeof UI !== 'undefined') { UI.toast('🎮 改用：' + actor.label); this.switchT = 2; }
      owner = actor; this.ownerIdx = actor.idx;
    } else if (!owner) this.ownerIdx = -1;

    if (owner) { this.gp = owner.gp; this.label = owner.label; this.mx = owner.mx; this.my = owner.my; this.ax = owner.ax; this.ay = owner.ay; this.aimMag = owner.aimMag; }
    else { this.gp = arr[0].gp; this.mx = this.my = this.ax = this.ay = this.aimMag = 0; }

    /* 4) 只派發「主人」的按鈕 */
    let enter = false;
    for (const ev of events) {
      if (ev.sl !== owner) continue;
      if (ev.keys.length) this.idleT = 0;
      const uiState = typeof Game !== 'undefined' && this.isUi(Game.state);
      for (const k of ev.keys) {
        if (typeof UI === 'undefined') continue;
        if (k === 'A') { UI.onKey('Enter'); enter = true; }              /* 選單＝確認、商店＝購買、結算＝再戰 */
        else if (k === 'B') UI.onKey('Escape');
        else if (k === 'X') UI.onKey('KeyE');
        else if (k === 'Y') this.dash();
        else if (k === 'LB') UI.onKey('KeyQ');
        else if (k === 'RB') UI.onKey('KeyB');
        else if (k === 'START') {
          const st = Game.state;
          UI.onKey((st === 'playing' || st === 'paused') ? 'KeyP' : 'Enter');   /* 遊玩中＝暫停；選單／結算＝確認 */
        }
        else if (k === 'BACK') UI.onKey('KeyM');
        else if (k === 'UP') UI.onKey(uiState ? 'ArrowUp' : 'KeyW');
        else if (k === 'DOWN') UI.onKey(uiState ? 'ArrowDown' : 'KeyS');
        else if (k === 'LEFT') UI.onKey(uiState ? 'ArrowLeft' : 'KeyA');
        else if (k === 'RIGHT') UI.onKey(uiState ? 'ArrowRight' : 'KeyD');
      }
    }
    if (owner && (owner.fresh || events.some(e => e.sl === owner))) Input.pointer = 'pad'; /* 滑鼠若只是擱在那，別讓它霸佔瞄準權 */
    const moved = owner && (Math.hypot(owner.mx, owner.my) > 0.25 || owner.aimMag > 0.05);
    if (moved) this.idleT = 0; else this.idleT += dt;
    this.active = this.idleT < 7;                        /* 有操作後提示列留 7 秒 */
    if (typeof UI !== 'undefined') {
      UI.showPadHelp(this.connected && this.active);
      UI.setPadChip(true, arr.length > 1 ? '🎮 ×' + arr.length + (this.ownerIdx >= 0 ? ' · P' + (this.ownerIdx + 1) : '') : null);
    }
    if (this.debug) { this.dbgT += dt; if (this.dbgT > 0.12) { this.dbgT = 0; this.drawDebug(); } }
    if (enter && typeof UI !== 'undefined' && Game.state === 'levelup' && UI.pick !== undefined) UI.choose(UI.pick);
  },

  isUi(s) { return s === 'levelup' || s === 'shop' || s === 'menu'; },
  dash() { Input.dashQueued = true; },
  /* 反饋震動：只震主人那隻 */
  rumble(weak, strong, ms) {
    const g = this.gp;
    if (!g) return;
    try {
      if (g.vibrationActuator && g.vibrationActuator.playEffect) {
        g.vibrationActuator.playEffect('dual-rumble', { duration: ms || 120, strongMagnitude: strong || 0, weakMagnitude: weak || 0 });
      } else {
        const ha = g.hapticActuators && g.hapticActuators[0];
        if (ha && ha.pulse) ha.pulse(Math.max(strong || 0, weak || 0), ms || 120);
      }
    } catch (e) { }
  },
  /* F9：顯示瀏覽器看到的原始搖桿輸入（排查用） */
  toggleDebug() {
    this.debug = !this.debug;
    const el = document.getElementById('padDbg');
    if (el) el.classList.toggle('hidden', !this.debug);
    this.drawDebug();
  },
  drawDebug() {
    const el = document.getElementById('padDbg');
    if (!el || !this.debug) return;
    if (!this.slots.length) { el.textContent = '（沒有手把連線）'; return; }
    let out = '';
    for (const sl of this.slots) {
      const gp = sl.gp;
      const ax = [...gp.axes].map(v => Math.abs(v) < 0.01 ? ' 0  ' : (v < 0 ? '-' : ' ') + Math.abs(v).toFixed(2)).join(' ');
      let btns = '';
      for (let i = 0; i < gp.buttons.length; i++) if (gp.buttons[i].pressed || gp.buttons[i].value > 0.5) btns += (btns ? ',' : '') + i;
      out += (sl.idx === this.ownerIdx ? '►' : ' ') + '#' + sl.idx + ' [' + ax + '] btn:' + (btns || '-') + '  ' + sl.label.slice(0, 24) + '\n';
    }
    el.textContent = out + 'state: ' + Game.state;
  }
};

/* 在「螢幕 CSS 座標系」貼圖（不受世界縮放影響，因此不會放大 256px 大圖） */
function ctx0(ctx, img, x, y, w, alpha) {
  const m = ctx.getTransform();
  ctx.setTransform(Cam.dpr, 0, 0, Cam.dpr, 0, 0);
  ctx.globalAlpha = alpha === undefined ? 1 : alpha;
  ctx.drawImage(img, x, y, w, w);
  ctx.globalAlpha = 1;
  ctx.setTransform(m);
}

/* ───────────── 空間網格（碰撞加速） ───────────── */
class Grid {
  constructor(cell) { this.cell = cell; this.map = new Map(); }
  key(cx, cy) { return (cx + 8192) * 65536 + (cy + 8192); }
  clear() { this.map.clear(); }
  insert(o) {
    const k = this.key(Math.floor(o.x / this.cell), Math.floor(o.y / this.cell));
    let a = this.map.get(k);
    if (!a) { a = []; this.map.set(k, a); }
    a.push(o);
  }
  queryRect(x0, y0, x1, y1, out) {
    out.length = 0;
    const c = this.cell;
    for (let cx = Math.floor(x0 / c); cx <= Math.floor(x1 / c); cx++) {
      for (let cy = Math.floor(y0 / c); cy <= Math.floor(y1 / c); cy++) {
        const a = this.map.get(this.key(cx, cy));
        if (a) for (let i = 0; i < a.length; i++) out.push(a[i]);
      }
    }
    return out;
  }
  cellsIn(x0, y0, x1, y1) {
    const c = this.cell, res = [];
    for (let cx = Math.floor(x0 / c); cx <= Math.floor(x1 / c); cx++)
      for (let cy = Math.floor(y0 / c); cy <= Math.floor(y1 / c); cy++) {
        const a = this.map.get(this.key(cx, cy));
        if (a) res.push(a);
      }
    return res;
  }
}

/* ───────────── 發光貼圖快取（比 shadowBlur 快很多；每種顏色只產生一張） ───────────── */
const Sprites = {
  cache: new Map(), BASE: 128,
  glow(color) {
    let c = this.cache.get(color);
    if (c) return c;
    const r = this.BASE;
    c = document.createElement('canvas');
    c.width = c.height = r * 2;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(r, r, 0, r, r, r);
    grd.addColorStop(0, rgba(color, 0.95));
    grd.addColorStop(0.4, rgba(color, 0.35));
    grd.addColorStop(1, rgba(color, 0));
    g.fillStyle = grd;
    g.beginPath(); g.arc(r, r, r, 0, TAU); g.fill();
    this.cache.set(color, c);
    return c;
  },
  draw(ctx, color, x, y, r, alpha) {
    if (!(r > 0)) return;
    const s = this.glow(color);
    ctx.globalAlpha = alpha === undefined ? 1 : alpha;
    ctx.drawImage(s, x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = 1;
  },
  /* 小尺寸發光圖（32px）：小物件用它貼，避免把 256px 的大圖縮來縮去 */
  small: new Map(),
  glowS(color) {
    let c = this.small.get(color);
    if (c) return c;
    const r = 16;
    c = document.createElement('canvas');
    c.width = c.height = r * 2;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(r, r, 0, r, r, r);
    grd.addColorStop(0, rgba(color, 0.95));
    grd.addColorStop(0.4, rgba(color, 0.35));
    grd.addColorStop(1, rgba(color, 0));
    g.fillStyle = grd;
    g.beginPath(); g.arc(r, r, r, 0, TAU); g.fill();
    this.small.set(color, c);
    return c;
  },
  /* 以螢幕中心為圓心的光（光源固定跟著鏡頭 → 可整張快取，每幀只貼一次） */
  halo(ctx, key, color, radiusCss, alpha) {
    let c = this.small.get('halo:' + key);
    if (!c) {
      const r = 128;
      c = document.createElement('canvas');
      c.width = c.height = r * 2;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(r, r, 0, r, r, r);
      grd.addColorStop(0, rgba(color, 0.95));
      grd.addColorStop(0.42, rgba(color, 0.34));
      grd.addColorStop(1, rgba(color, 0));
      g.fillStyle = grd; g.fillRect(0, 0, r * 2, r * 2);
      this.small.set('halo:' + key, c);
    }
    const rad = radiusCss / 2;                     /* CSS px，函式內部會切到螢幕座標系 */
    ctx0(ctx, c, Cam.w / 2 - rad, Cam.h / 2 - rad, rad * 2, alpha);
  }
};
