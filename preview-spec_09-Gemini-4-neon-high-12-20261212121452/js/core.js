/* core.js — Utilities, Input, Gamepad, WebAudio Synth, Camera, FX, Spatial Grid, Glow */
(function (global) {
  'use strict';

  /* ── Math & Formatting Utilities ── */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function randInt(a, b) { return Math.floor(a + Math.random() * (b - a + 1)); }
  function chance(p) { return Math.random() < p; }
  function angleTo(x1, y1, x2, y2) { return Math.atan2(y2 - y1, x2 - x1); }
  function dist2(x1, y1, x2, y2) { const dx = x2 - x1, dy = y2 - y1; return dx * dx + dy * dy; }
  function dist(x1, y1, x2, y2) { return Math.hypot(x2 - x1, y2 - y1); }
  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }
  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }
  function fmtNum(n) {
    const v = Math.round(n);
    if (v >= 1000000) return (v / 1000000).toFixed(2) + 'M';
    if (v >= 10000) return (v / 1000).toFixed(1) + 'K';
    return String(v);
  }
  function pickWeighted(list, weightFn) {
    let total = 0;
    for (let i = 0; i < list.length; i++) total += Math.max(0, weightFn(list[i]));
    if (total <= 0) return list[0] || null;
    let r = Math.random() * total;
    for (let i = 0; i < list.length; i++) {
      r -= Math.max(0, weightFn(list[i]));
      if (r <= 0) return list[i];
    }
    return list[list.length - 1];
  }

  global.clamp = clamp;
  global.lerp = lerp;
  global.rand = rand;
  global.randInt = randInt;
  global.chance = chance;
  global.angleTo = angleTo;
  global.dist2 = dist2;
  global.dist = dist;
  global.wrapAngle = wrapAngle;
  global.fmtTime = fmtTime;
  global.fmtNum = fmtNum;
  global.pickWeighted = pickWeighted;

  /* ── WebAudio Synthesizer (Zero External Audio Files) ── */
  const Sound = {
    ctx: null,
    muted: false,
    _lastHit: 0,
    _lastGem: 0,
    _lastKill: 0,

    loadMute() {
      try {
        this.muted = localStorage.getItem('nightfall_muted') === '1';
      } catch (e) {
        this.muted = false;
      }
      return this.muted;
    },

    toggleMute() {
      this.muted = !this.muted;
      try {
        localStorage.setItem('nightfall_muted', this.muted ? '1' : '0');
      } catch (e) {}
      if (!this.muted) this.click();
      return this.muted;
    },

    init() {
      if (!this.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (AC) {
          try { this.ctx = new AC(); } catch (e) {}
        }
      }
      this.resume();
    },

    resume() {
      if (this.ctx && this.ctx.state === 'suspended') {
        try { this.ctx.resume(); } catch (e) {}
      }
    },

    tone(freq, dur, type, gain, freqEnd, delay) {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime + (delay || 0);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type || 'triangle';
      osc.frequency.setValueAtTime(Math.max(30, freq), now);
      if (freqEnd) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + dur);
      }
      const peak = gain != null ? gain : 0.08;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(peak, now + Math.min(0.012, dur * 0.2));
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    },

    noise(dur, gain, filterFreq) {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const sr = this.ctx.sampleRate;
      const len = Math.max(1, Math.floor(sr * dur));
      const buf = this.ctx.createBuffer(1, len, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = filterFreq || 1200;
      const g = this.ctx.createGain();
      const now = this.ctx.currentTime;
      g.gain.setValueAtTime(gain || 0.08, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(this.ctx.destination);
      src.start(now);
    },

    click()  { this.tone(620, 0.055, 'triangle', 0.06, 840); },
    deny()   { this.tone(210, 0.12, 'sawtooth', 0.055, 130); },
    hit() {
      const t = performance.now();
      if (t - this._lastHit < 45) return;
      this._lastHit = t;
      this.tone(rand(190, 260), 0.045, 'square', 0.032, 95);
    },
    crit() {
      const t = performance.now();
      if (t - this._lastHit < 35) return;
      this._lastHit = t;
      this.tone(520, 0.07, 'triangle', 0.065, 980);
      this.tone(780, 0.08, 'sine', 0.045, 1240, 0.02);
    },
    kill() {
      const t = performance.now();
      if (t - this._lastKill < 65) return;
      this._lastKill = t;
      this.tone(rand(140, 190), 0.08, 'sawtooth', 0.035, 62);
    },
    gem() {
      const t = performance.now();
      if (t - this._lastGem < 45) return;
      this._lastGem = t;
      this.tone(rand(760, 1020), 0.06, 'sine', 0.042, 1320);
    },
    coin() {
      this.tone(980, 0.06, 'triangle', 0.06, 1320);
      this.tone(1320, 0.09, 'sine', 0.05, 1760, 0.045);
    },
    heal() {
      this.tone(440, 0.12, 'sine', 0.065, 660);
      this.tone(660, 0.16, 'sine', 0.06, 880, 0.08);
    },
    hurt() {
      this.tone(175, 0.16, 'sawtooth', 0.09, 68);
      this.noise(0.11, 0.07, 650);
    },
    dash() {
      this.noise(0.12, 0.055, 1800);
      this.tone(320, 0.11, 'sine', 0.05, 680);
    },
    boss() {
      this.tone(92, 0.55, 'sawtooth', 0.1, 52);
      this.tone(138, 0.5, 'triangle', 0.08, 72, 0.08);
      this.noise(0.35, 0.06, 380);
    },
    evolve() {
      const notes = [440, 554, 659, 880, 1108];
      for (let i = 0; i < notes.length; i++) {
        this.tone(notes[i], 0.22, 'triangle', 0.065, notes[i] * 1.03, i * 0.065);
      }
    },
    level() {
      const notes = [523, 659, 784, 1046];
      for (let i = 0; i < notes.length; i++) {
        this.tone(notes[i], 0.15, 'triangle', 0.06, null, i * 0.055);
      }
    },
    chest() {
      const notes = [587, 740, 880, 1175];
      for (let i = 0; i < notes.length; i++) {
        this.tone(notes[i], 0.18, 'sine', 0.07, null, i * 0.07);
      }
    },
    boom() {
      this.noise(0.38, 0.13, 520);
      this.tone(110, 0.34, 'sawtooth', 0.1, 34);
    },
    die() {
      const notes = [330, 277, 220, 146];
      for (let i = 0; i < notes.length; i++) {
        this.tone(notes[i], 0.28, 'sawtooth', 0.07, notes[i] * 0.85, i * 0.12);
      }
    },
    win() {
      const notes = [523, 659, 784, 1046, 1318];
      for (let i = 0; i < notes.length; i++) {
        this.tone(notes[i], 0.3, 'triangle', 0.075, null, i * 0.09);
      }
    }
  };
  Sound.loadMute();

  /* ── Keyboard, Mouse & Touch Input ── */
  const Input = {
    keys: Object.create(null),
    mx: 0,
    my: 0,
    mouseActive: false,
    isTouchOnly: false,
    joy: { active: false, id: null, ox: 0, oy: 0, x: 0, y: 0, dx: 0, dy: 0 },

    init(canvas, onKeyDown) {
      this.isTouchOnly = ('ontouchstart' in global) && (!global.matchMedia || !global.matchMedia('(pointer: fine)').matches);

      global.addEventListener('keydown', (e) => {
        const code = e.code;
        const repeat = !!this.keys[code];
        this.keys[code] = true;
        if (!repeat && onKeyDown) onKeyDown(code, e);
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(code) >= 0) {
          e.preventDefault();
        }
      });

      global.addEventListener('keyup', (e) => {
        this.keys[e.code] = false;
      });

      global.addEventListener('blur', () => {
        for (const k in this.keys) this.keys[k] = false;
        this.joy.active = false;
        this.joy.dx = 0;
        this.joy.dy = 0;
      });

      global.addEventListener('mousemove', (e) => {
        if (this.isTouchOnly) return;
        this.mx = e.clientX;
        this.my = e.clientY;
        this.mouseActive = true;
        Pad.aimActive = false;
      });

      if (canvas) {
        canvas.addEventListener('touchstart', (e) => {
          this.isTouchOnly = true;
          this.mouseActive = false;
          if (!this.joy.active && e.changedTouches.length > 0) {
            const t = e.changedTouches[0];
            this.joy.active = true;
            this.joy.id = t.identifier;
            this.joy.ox = t.clientX;
            this.joy.oy = t.clientY;
            this.joy.x = t.clientX;
            this.joy.y = t.clientY;
            this.joy.dx = 0;
            this.joy.dy = 0;
          }
        }, { passive: true });

        canvas.addEventListener('touchmove', (e) => {
          if (!this.joy.active) return;
          for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i];
            if (t.identifier === this.joy.id) {
              const dx = t.clientX - this.joy.ox;
              const dy = t.clientY - this.joy.oy;
              const maxR = 54;
              const d = Math.hypot(dx, dy);
              const clamped = Math.min(d, maxR);
              const ang = Math.atan2(dy, dx);
              this.joy.x = this.joy.ox + Math.cos(ang) * clamped;
              this.joy.y = this.joy.oy + Math.sin(ang) * clamped;
              if (d > 8) {
                this.joy.dx = Math.cos(ang) * (clamped / maxR);
                this.joy.dy = Math.sin(ang) * (clamped / maxR);
              } else {
                this.joy.dx = 0;
                this.joy.dy = 0;
              }
            }
          }
        }, { passive: true });

        const endTouch = (e) => {
          if (!this.joy.active) return;
          for (let i = 0; i < e.changedTouches.length; i++) {
            if (e.changedTouches[i].identifier === this.joy.id) {
              this.joy.active = false;
              this.joy.id = null;
              this.joy.dx = 0;
              this.joy.dy = 0;
            }
          }
        };
        canvas.addEventListener('touchend', endTouch, { passive: true });
        canvas.addEventListener('touchcancel', endTouch, { passive: true });
      }
    },

    getMoveVec() {
      let x = 0, y = 0;
      if (this.keys.KeyW || this.keys.ArrowUp) y -= 1;
      if (this.keys.KeyS || this.keys.ArrowDown) y += 1;
      if (this.keys.KeyA || this.keys.ArrowLeft) x -= 1;
      if (this.keys.KeyD || this.keys.ArrowRight) x += 1;

      if (this.joy.active && (this.joy.dx !== 0 || this.joy.dy !== 0)) {
        x += this.joy.dx;
        y += this.joy.dy;
      }

      if (Pad.moveX !== 0 || Pad.moveY !== 0) {
        x += Pad.moveX;
        y += Pad.moveY;
      }

      const len = Math.hypot(x, y);
      if (len > 1) { x /= len; y /= len; }
      return { x: x, y: y };
    }
  };

  /* ── XInput Gamepad Manager ── */
  const Pad = {
    connected: false,
    index: -1,
    prevBtns: [],
    just: Object.create(null),
    moveX: 0,
    moveY: 0,
    aimActive: false,
    aimAngle: 0,
    lastActivity: 0,
    hintVisible: false,
    _onConnect: null,

    init(onConnect) {
      this._onConnect = onConnect;
      global.addEventListener('gamepadconnected', (e) => {
        this.connected = true;
        this.index = e.gamepad.index;
        this.lastActivity = performance.now();
        this.hintVisible = true;
        if (this._onConnect) this._onConnect(e.gamepad);
      });
      global.addEventListener('gamepaddisconnected', (e) => {
        if (e.gamepad.index === this.index) {
          this.connected = false;
          this.index = -1;
          this.moveX = 0;
          this.moveY = 0;
          this.hintVisible = false;
        }
      });
    },

    poll() {
      this.just = Object.create(null);
      if (!navigator.getGamepads) return;
      const pads = navigator.getGamepads();
      let gp = null;
      if (this.index >= 0 && pads[this.index]) gp = pads[this.index];
      if (!gp) {
        for (let i = 0; i < pads.length; i++) {
          if (pads[i] && pads[i].connected) { gp = pads[i]; break; }
        }
      }
      if (!gp) {
        this.moveX = 0;
        this.moveY = 0;
        return;
      }
      if (!this.connected) {
        this.connected = true;
        this.index = gp.index;
        this.lastActivity = performance.now();
        this.hintVisible = true;
        if (this._onConnect) this._onConnect(gp);
      }

      const now = performance.now();
      let active = false;

      // Buttons edge detection
      for (let i = 0; i < gp.buttons.length; i++) {
        const pressed = !!(gp.buttons[i] && gp.buttons[i].pressed);
        if (pressed && !this.prevBtns[i]) this.just[i] = true;
        if (pressed) active = true;
        this.prevBtns[i] = pressed;
      }

      // Left stick + D-pad movement
      let lx = gp.axes[0] || 0;
      let ly = gp.axes[1] || 0;
      if (Math.hypot(lx, ly) < 0.18) { lx = 0; ly = 0; }
      else active = true;
      if (this.prevBtns[12]) ly -= 1;
      if (this.prevBtns[13]) ly += 1;
      if (this.prevBtns[14]) lx -= 1;
      if (this.prevBtns[15]) lx += 1;
      const mlen = Math.hypot(lx, ly);
      if (mlen > 1) { lx /= mlen; ly /= mlen; }
      this.moveX = lx;
      this.moveY = ly;

      // Right stick aim (deadzone 0.2, retains last angle on release)
      const rx = gp.axes[2] || 0;
      const ry = gp.axes[3] || 0;
      if (Math.hypot(rx, ry) >= 0.2) {
        this.aimAngle = Math.atan2(ry, rx);
        this.aimActive = true;
        Input.mouseActive = false;
        active = true;
      }

      if (active) {
        this.lastActivity = now;
        this.hintVisible = true;
      } else if (now - this.lastActivity > 7000) {
        this.hintVisible = false;
      }
    },

    justPressed(btnIdx) { return !!this.just[btnIdx]; },

    rumble(durationMs, weak, strong) {
      if (!this.connected || !navigator.getGamepads) return;
      const gp = navigator.getGamepads()[this.index];
      if (!gp || !gp.vibrationActuator || !gp.vibrationActuator.playEffect) return;
      try {
        gp.vibrationActuator.playEffect('dual-rumble', {
          startDelay: 0,
          duration: durationMs || 160,
          weakMagnitude: weak != null ? weak : 0.4,
          strongMagnitude: strong != null ? strong : 0.7
        });
      } catch (e) {}
    }
  };

  /* ── Camera & Auto-Resolution Scaling ── */
  const RS = [1.5, 1.25, 1, 0.85, 0.72];
  const Cam = {
    x: 0,
    y: 0,
    zoom: 1,
    cssW: 1280,
    cssH: 720,
    bufW: 1280,
    bufH: 720,
    halfW: 640,
    halfH: 360,
    shake: 0,
    shakeX: 0,
    shakeY: 0,
    RS: RS,
    rsIdx: 2,
    emaMs: 16.6,
    slowTime: 0,
    fastTime: 0,
    maxPixels: 1920 * 1080 * 1.25,

    init(canvas) {
      const dpr = global.devicePixelRatio || 1;
      this.rsIdx = dpr >= 1.4 ? 1 : 2;
      this.resize(canvas);
    },

    resize(canvas) {
      this.cssW = Math.max(320, global.innerWidth || 1280);
      this.cssH = Math.max(240, global.innerHeight || 720);
      let scale = this.RS[this.rsIdx];
      let bw = Math.round(this.cssW * scale);
      let bh = Math.round(this.cssH * scale);
      if (bw * bh > this.maxPixels) {
        const k = Math.sqrt(this.maxPixels / (bw * bh));
        bw = Math.max(320, Math.round(bw * k));
        bh = Math.max(240, Math.round(bh * k));
      }
      this.bufW = bw;
      this.bufH = bh;
      if (canvas) {
        if (canvas.width !== bw || canvas.height !== bh) {
          canvas.width = bw;
          canvas.height = bh;
        }
      }
      this.zoom = clamp(Math.min(this.cssW, this.cssH) / 600, 0.65, 1.45);
      this.halfW = (this.cssW * 0.5) / this.zoom;
      this.halfH = (this.cssH * 0.5) / this.zoom;
    },

    trackFrame(frameMs, canvas) {
      const clampedMs = clamp(frameMs, 4, 80);
      this.emaMs = this.emaMs * 0.92 + clampedMs * 0.08;
      const dt = clampedMs / 1000;
      if (this.emaMs > 20.5) {
        this.slowTime += dt;
        this.fastTime = 0;
        if (this.slowTime >= 0.75 && this.rsIdx < this.RS.length - 1) {
          this.rsIdx++;
          this.slowTime = 0;
          this.resize(canvas);
        }
      } else if (this.emaMs < 13.5) {
        this.fastTime += dt;
        this.slowTime = 0;
        if (this.fastTime >= 2.5 && this.rsIdx > 0) {
          this.rsIdx--;
          this.fastTime = 0;
          this.resize(canvas);
        }
      } else {
        this.slowTime = Math.max(0, this.slowTime - dt * 0.5);
        this.fastTime = Math.max(0, this.fastTime - dt * 0.5);
      }
    },

    kick(power) {
      this.shake = Math.min(26, Math.max(this.shake, power));
    },

    update(dt, targetX, targetY, aimOffsetX, aimOffsetY) {
      const tx = targetX + (aimOffsetX || 0);
      const ty = targetY + (aimOffsetY || 0);
      const k = 1 - Math.exp(-9 * dt);
      this.x = lerp(this.x, tx, k);
      this.y = lerp(this.y, ty, k);
      if (this.shake > 0.1) {
        const ang = Math.random() * Math.PI * 2;
        this.shakeX = Math.cos(ang) * this.shake;
        this.shakeY = Math.sin(ang) * this.shake;
        this.shake *= Math.exp(-14 * dt);
      } else {
        this.shake = 0;
        this.shakeX = 0;
        this.shakeY = 0;
      }
    },

    screenToWorld(sx, sy) {
      return {
        x: this.x + (sx - this.cssW * 0.5) / this.zoom,
        y: this.y + (sy - this.cssH * 0.5) / this.zoom
      };
    },

    worldToScreen(wx, wy) {
      return {
        x: (wx - this.x) * this.zoom + this.cssW * 0.5,
        y: (wy - this.y) * this.zoom + this.cssH * 0.5
      };
    }
  };

  /* ── Particle & Effect System (Capped at 900 Particles) ── */
  const FX = {
    MAX_PARTICLES: 900,
    MAX_DECALS: 220,
    particles: [],
    decals: [],
    texts: [],
    rings: [],
    bolts: [],

    clear() {
      this.particles.length = 0;
      this.decals.length = 0;
      this.texts.length = 0;
      this.rings.length = 0;
      this.bolts.length = 0;
    },

    particle(x, y, vx, vy, r, color, life, glow) {
      if (this.particles.length >= this.MAX_PARTICLES) {
        // Recycle oldest particle slot
        const p = this.particles.shift();
        p.x = x; p.y = y; p.vx = vx; p.vy = vy;
        p.r = r; p.color = color; p.life = life; p.maxLife = life; p.glow = !!glow;
        this.particles.push(p);
        return;
      }
      this.particles.push({ x: x, y: y, vx: vx, vy: vy, r: r, color: color, life: life, maxLife: life, glow: !!glow });
    },

    burst(x, y, count, color, speedMin, speedMax, rMin, rMax, life, glow) {
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const sp = rand(speedMin, speedMax);
        this.particle(x, y, Math.cos(ang) * sp, Math.sin(ang) * sp, rand(rMin, rMax), color, rand(life * 0.65, life), glow);
      }
    },

    blood(x, y, r, color) {
      if (this.decals.length >= this.MAX_DECALS) this.decals.shift();
      this.decals.push({ x: x, y: y, r: r, color: color || '#4f1636', life: 14 });
    },

    text(x, y, txt, color, size, vy) {
      if (this.texts.length >= 90) this.texts.shift();
      this.texts.push({ x: x, y: y, txt: txt, color: color || '#fff', size: size || 14, vy: vy || -46, life: 0.72, maxLife: 0.72 });
    },

    ring(x, y, r, color, life, width) {
      this.rings.push({ x: x, y: y, r: r, color: color || '#fff', life: life || 0.35, maxLife: life || 0.35, width: width || 4 });
    },

    bolt(x1, y1, x2, y2, color, life) {
      const pts = [{ x: x1, y: y1 }];
      const segs = 5;
      for (let i = 1; i < segs; i++) {
        const t = i / segs;
        pts.push({
          x: lerp(x1, x2, t) + rand(-16, 16),
          y: lerp(y1, y2, t) + rand(-16, 16)
        });
      }
      pts.push({ x: x2, y: y2 });
      this.bolts.push({ pts: pts, color: color || '#bfe9ff', life: life || 0.22, maxLife: life || 0.22 });
    },

    update(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) { this.particles.splice(i, 1); continue; }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const damp = Math.exp(-3.6 * dt);
        p.vx *= damp;
        p.vy *= damp;
      }
      for (let i = this.decals.length - 1; i >= 0; i--) {
        this.decals[i].life -= dt;
        if (this.decals[i].life <= 0) this.decals.splice(i, 1);
      }
      for (let i = this.texts.length - 1; i >= 0; i--) {
        const t = this.texts[i];
        t.life -= dt;
        if (t.life <= 0) { this.texts.splice(i, 1); continue; }
        t.y += t.vy * dt;
        t.vy *= Math.exp(-2.5 * dt);
      }
      for (let i = this.rings.length - 1; i >= 0; i--) {
        this.rings[i].life -= dt;
        if (this.rings[i].life <= 0) this.rings.splice(i, 1);
      }
      for (let i = this.bolts.length - 1; i >= 0; i--) {
        this.bolts[i].life -= dt;
        if (this.bolts[i].life <= 0) this.bolts.splice(i, 1);
      }
    }
  };

  /* ── Spatial Hash Grid ── */
  const Grid = {
    cell: 96,
    map: new Map(),

    clear() {
      this.map.clear();
    },

    _key(cx, cy) {
      return ((cx + 32768) << 16) | ((cy + 32768) & 0xffff);
    },

    insert(ent) {
      const cx = Math.floor(ent.x / this.cell);
      const cy = Math.floor(ent.y / this.cell);
      const k = this._key(cx, cy);
      let bucket = this.map.get(k);
      if (!bucket) { bucket = []; this.map.set(k, bucket); }
      bucket.push(ent);
    },

    query(x, y, r, out) {
      const res = out || [];
      res.length = 0;
      const minX = Math.floor((x - r) / this.cell);
      const maxX = Math.floor((x + r) / this.cell);
      const minY = Math.floor((y - r) / this.cell);
      const maxY = Math.floor((y + r) / this.cell);
      for (let cy = minY; cy <= maxY; cy++) {
        for (let cx = minX; cx <= maxX; cx++) {
          const bucket = this.map.get(this._key(cx, cy));
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) res.push(bucket[i]);
        }
      }
      return res;
    }
  };

  /* ── Shared 32px Radial Glow Sprite Cache ── */
  const Glow = {
    cache: Object.create(null),
    base: null,

    _makeBase() {
      if (this.base || typeof document === 'undefined') return this.base;
      const c = document.createElement('canvas');
      c.width = 32; c.height = 32;
      const ctx = c.getContext('2d');
      const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 16);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
      g.addColorStop(0.7, 'rgba(255,255,255,0.16)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 32, 32);
      this.base = c;
      return c;
    },

    get(color) {
      const key = color || '#ffffff';
      if (this.cache[key]) return this.cache[key];
      const base = this._makeBase();
      if (!base) return null;
      const c = document.createElement('canvas');
      c.width = 32; c.height = 32;
      const ctx = c.getContext('2d');
      ctx.drawImage(base, 0, 0);
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = key;
      ctx.fillRect(0, 0, 32, 32);
      this.cache[key] = c;
      return c;
    },

    draw(ctx, x, y, r, color, alpha) {
      const spr = this.get(color);
      if (!spr) return;
      const prevAlpha = ctx.globalAlpha;
      if (alpha != null) ctx.globalAlpha = prevAlpha * alpha;
      ctx.drawImage(spr, x - r, y - r, r * 2, r * 2);
      ctx.globalAlpha = prevAlpha;
    }
  };

  global.Sound = Sound;
  global.Input = Input;
  global.Pad = Pad;
  global.Cam = Cam;
  global.FX = FX;
  global.Grid = Grid;
  global.Glow = Glow;
})(typeof window !== 'undefined' ? window : globalThis);
