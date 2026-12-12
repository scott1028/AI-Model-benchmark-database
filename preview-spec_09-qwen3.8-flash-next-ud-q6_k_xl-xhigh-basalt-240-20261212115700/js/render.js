'use strict';
/* ═══════════════ render.js ─ 純向量繪製（不需任何圖檔）
   效能策略：
   1) 靜態背景（色塊／網格／顆粒／裝飾）以「區塊」快取成離岸畫布，每幀只做一次圖片貼合
   2) 敵人依「種類+大小+顏色」快取成精靈（含描邊），每幀只 drawImage + 擠壓縮放
   3) 霧氣用兩張可平鋪的圖在螢幕空間漂移，取代大量半透明大圓
   4) 同色粒子合併成一條 Path2D，一次 fill；所有 pass 都做視窗剔除
   ═══════════════════════════════════════════════════════ */

const PATCH = ['#4a2f6b', '#25405c', '#3d2b4a', '#27423a', '#4a3350', '#1f3a44'];
const OUTLINE = 'rgba(9,5,16,.85)';

const Render = {
  cv: null, ctx: null, vig: null, t: 0,
  chunks: new Map(), chunkScale: 0, CH: 1024, MAXCHUNK: 18,
  esprites: new Map(), fogSheets: null, villStat: null,

  init(cv) {
    this.cv = cv;
    this.ctx = cv.getContext('2d', { alpha: false });
    this.makeTile();
    this.makeFog();
  },

  /* ───────── 可重複使用的貼圖 ───────── */
  makeTile() {
    const c = document.createElement('canvas');
    c.width = c.height = 180;
    const g = c.getContext('2d');
    for (let i = 0; i < 620; i++) {
      g.fillStyle = 'rgba(255,255,255,' + (Math.random() * 0.05).toFixed(3) + ')';
      g.beginPath(); g.arc(Math.random() * 180, Math.random() * 180, Math.random() * 1.5 + 0.3, 0, TAU); g.fill();
    }
    for (let i = 0; i < 26; i++) {                       /* 小碎石與土塊 */
      const x = Math.random() * 180, y = Math.random() * 180, r = 1.4 + Math.random() * 2.6;
      g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,.16)' : 'rgba(198,188,222,.09)';
      g.beginPath(); g.ellipse(x, y, r, r * 0.7, Math.random() * TAU, 0, TAU); g.fill();
    }
    for (let i = 0; i < 7; i++) {                        /* 細草叢 */
      const x = Math.random() * 180, y = Math.random() * 180;
      g.strokeStyle = 'rgba(150,190,150,.09)'; g.lineWidth = 1;
      g.beginPath();
      for (let k = -1; k <= 1; k++) { g.moveTo(x + k * 2, y); g.lineTo(x + k * 2 + k, y - 4 - Math.random() * 3); }
      g.stroke();
    }
    this.tile = c;
  },

  makeFog() {
    const mk = (color, n, size) => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d');
      for (let i = 0; i < n; i++) {
        const x = Math.random() * size, y = Math.random() * size, r = size * (0.12 + Math.random() * 0.26);
        const grd = g.createRadialGradient(x, y, 0, x, y, r);
        grd.addColorStop(0, rgba(color, 0.062));
        grd.addColorStop(1, rgba(color, 0));
        g.fillStyle = grd;
        /* 跨邊界畫四次，確保平鋪無縫 */
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
          g.beginPath(); g.arc(x + a * size, y + b * size, r, 0, TAU); g.fill();
        }
      }
      return c;
    };
    this.fogSheet = mk('#8f9ac8', 13, 256);
    this.vigTile = null;
  },

  /* 暈影 + 霧合成成一張圖：一次 drawImage 搞定兩層，省掉一個全螢幕疊加 */
  vigFog(w, h) {
    const key = (w | 0) + 'x' + (h | 0);
    if (this._vfKey === key && this.vigTile) return this.vigTile;
    const TW = 512, TH = Math.max(64, Math.round(TW * h / Math.max(1, w)));
    const c = document.createElement('canvas');
    c.width = TW; c.height = TH;
    const g = c.getContext('2d');
    g.drawImage(this.fogSheet, 0, 0, TW, TH);
    const grd = g.createRadialGradient(TW / 2, TH / 2, Math.min(TW, TH) * 0.3, TW / 2, TH / 2, Math.max(TW, TH) * 0.72);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(0.62, 'rgba(10,4,20,.26)');
    grd.addColorStop(1, 'rgba(6,2,14,.78)');
    g.fillStyle = grd; g.fillRect(0, 0, TW, TH);
    this.vigTile = c; this._vfKey = key;
    return c;
  },

  makeVignette() {
    const c = document.createElement('canvas');
    this.vigW = Math.max(2, Math.floor(Cam.w)); this.vigH = Math.max(2, Math.floor(Cam.h));
    c.width = Math.max(2, Math.floor(Cam.w * 0.35)); c.height = Math.max(2, Math.floor(Cam.h * 0.35));
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(c.width / 2, c.height / 2, Math.min(c.width, c.height) * 0.3,
      c.width / 2, c.height / 2, Math.max(c.width, c.height) * 0.78);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(0.65, 'rgba(10,4,20,.28)');
    grd.addColorStop(1, 'rgba(6,2,14,.8)');
    g.fillStyle = grd; g.fillRect(0, 0, c.width, c.height);
    this.vig = c;
  },

  invalidate() { this.chunks.clear(); this.chunkScale = 0; this.villStat = null; },

  frame(dt) {
    this.t += dt;
    const ctx = this.ctx;
    Cam.apply(ctx);

    this.background(ctx);
    this.village(ctx);
    this.light(ctx);
    this.aura(ctx);
    this.groundFx(ctx);
    this.pickups(ctx);
    this.enemies(ctx);
    this.player(ctx);
    this.projectiles(ctx);
    this.strikes(ctx);
    this.particles(ctx);
    this.fog(ctx);
    this.reticle(ctx);
    this.texts(ctx);

    /* 螢幕空間效果 */
    ctx.setTransform(Cam.dpr, 0, 0, Cam.dpr, 0, 0);
    this.screenFx(ctx);
  },

  /* ═══════════ 背景：區塊快取 ═══════════ */
  background(ctx) {
    const v = Cam.view(), CH = this.CH;
    /* 縮放改變超過 12% 就全部重建，避免糊 */
    const want = clamp(Cam.scale * Cam.dpr, 0.7, 1.25);
    if (!this.chunkScale || Math.abs(want - this.chunkScale) / this.chunkScale > 0.12) { this.chunks.clear(); this.chunkScale = want; }

    /* 快取容量跟著視窗走，避免邊界區塊被反覆趕出去重建 */
    this.MAXCHUNK = clamp(Math.ceil((v.hw * 2 / CH + 1) * (v.hh * 2 / CH + 1)) + 4, 9, 36);
    const c0 = Math.floor(v.x0 / CH), c1 = Math.floor(v.x1 / CH);
    const r0 = Math.floor(v.y0 / CH), r1 = Math.floor(v.y1 / CH);
    for (let cx = c0; cx <= c1; cx++) {
      for (let cy = r0; cy <= r1; cy++) {
        const key = (cx + 4096) * 8192 + (cy + 4096);
        let ch = this.chunks.get(key);
        if (ch) { this.chunks.delete(key); this.chunks.set(key, ch); }      /* LRU */
        else { ch = this.buildChunk(cx, cy); this.chunks.set(key, ch);
          while (this.chunks.size > this.MAXCHUNK) this.chunks.delete(this.chunks.keys().next().value); }
        ctx.drawImage(ch.cv, cx * CH, cy * CH, CH, CH);
        for (let i = 0; i < ch.anim.length; i++) {                           /* 會動的裝飾 */
          const d = ch.anim[i];
          this.decor(ctx, d.k, d.x, d.y, d.s, d.r);
        }
      }
    }
  },

  buildChunk(cx, cy) {
    const CH = this.CH, s = this.chunkScale;
    const cv = document.createElement('canvas');
    cv.width = Math.max(2, Math.round(CH * s)); cv.height = cv.width;
    const g = cv.getContext('2d', { alpha: false });
    g.fillStyle = '#150f26';                       /* 不透明 → 貼上來直接取代，不用先刷一層底色 */
    g.fillRect(0, 0, cv.width, cv.height);
    g.setTransform(s, 0, 0, s, -cx * CH, -cy * CH);
    const wx0 = cx * CH, wy0 = cy * CH, wx1 = wx0 + CH, wy1 = wy0 + CH;

    /* 大面積地表色塊（跨區塊相鄰的格子一致 → 無接縫） */
    const P = 900;
    for (let kx = Math.floor(wx0 / P) - 1; kx <= Math.ceil(wx1 / P) + 1; kx++) {
      for (let ky = Math.floor(wy0 / P) - 1; ky <= Math.ceil(wy1 / P) + 1; ky++) {
        for (let k = 0; k < 3; k++) {
          const h = hash2(kx * 7 + k, ky * 13 - k);
          const x = kx * P + hash2(kx + k * 3, ky) * P;
          const y = ky * P + hash2(kx, ky + k * 5) * P;
          Sprites.draw(g, PATCH[((h * PATCH.length) | 0) % PATCH.length], x, y, 240 + h * 300, 0.17);
        }
      }
    }

    /* 細網格 */
    const G = 150;
    g.strokeStyle = 'rgba(255,255,255,.035)'; g.lineWidth = 1;
    g.beginPath();
    for (let x = Math.floor(wx0 / G) * G; x < wx1 + G; x += G) { g.moveTo(x, wy0 - 40); g.lineTo(x, wy1 + 40); }
    for (let y = Math.floor(wy0 / G) * G; y < wy1 + G; y += G) { g.moveTo(wx0 - 40, y); g.lineTo(wx1 + 40, y); }
    g.stroke();

    /* 顆粒質感 */
    const pat = g.createPattern(this.tile, 'repeat');
    if (pat) { g.fillStyle = pat; g.fillRect(wx0 - 20, wy0 - 20, CH + 40, CH + 40); }

    /* 裝飾：靜態的直接烘進區塊，會動的記下來每幀畫 */
    const C = 235, anim = [];
    for (let kx = Math.floor(wx0 / C) - 1; kx <= Math.ceil(wx1 / C) + 1; kx++) {
      for (let ky = Math.floor(wy0 / C) - 1; ky <= Math.ceil(wy1 / C) + 1; ky++) {
        const h = hash2(kx, ky);
        if (h > 0.86) continue;
        const px = kx * C + hash2(kx + 91, ky) * C, py = ky * C + hash2(kx, ky + 37) * C;
        if (px < wx0 - 60 || px > wx1 + 60 || py < wy0 - 60 || py > wy1 + 60) continue;
        const kind = (h / 0.86 * 12) | 0;
        const sc = 0.75 + hash2(kx + 5, ky + 9) * 0.7;
        const r = hash2(kx + 13, ky + 21);
        if (kind === 6 || kind === 11) anim.push({ k: kind, x: px, y: py, s: sc, r: r });
        else this.decor(g, kind, px, py, sc, r);
      }
    }
    return { cv: cv, anim: anim };
  },

  decor(ctx, kind, x, y, s, r) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    switch (kind) {
      case 0:                                   /* 墓碑 */
        ctx.fillStyle = 'rgba(12,8,20,.75)';
        ctx.beginPath();
        ctx.moveTo(-9.6, 13); ctx.lineTo(-9.6, -8); ctx.arc(0.6, -8, 9.6, Math.PI, 0); ctx.lineTo(10.2, 13);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(178,174,198,.5)';
        ctx.beginPath();
        ctx.moveTo(-9, 12); ctx.lineTo(-9, -8); ctx.arc(0, -8, 9, Math.PI, 0); ctx.lineTo(9, 12);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(90,86,110,.55)'; ctx.fillRect(-12, 11, 24, 4);
        ctx.strokeStyle = 'rgba(70,66,90,.6)'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(-4, -2); ctx.lineTo(4, -2); ctx.moveTo(0, -6); ctx.lineTo(0, 3); ctx.stroke();
        break;
      case 1:                                   /* 木十字 */
        ctx.strokeStyle = 'rgba(10,6,16,.7)'; ctx.lineWidth = 6.4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, 15); ctx.lineTo(1, -14); ctx.moveTo(-9, -5); ctx.lineTo(9, -6); ctx.stroke();
        ctx.strokeStyle = 'rgba(148,116,78,.62)'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(0, 15); ctx.lineTo(1, -14); ctx.moveTo(-9, -5); ctx.lineTo(9, -6); ctx.stroke();
        break;
      case 2:                                   /* 枯樹 */
        ctx.strokeStyle = 'rgba(8,5,14,.7)'; ctx.lineWidth = 6.6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, 20); ctx.lineTo(0, -18);
        ctx.moveTo(0, -2); ctx.lineTo(-15, -19); ctx.moveTo(1, 2); ctx.lineTo(16, -12); ctx.stroke();
        ctx.strokeStyle = 'rgba(124,104,88,.55)'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(0, 20); ctx.lineTo(0, -18);
        ctx.moveTo(0, -2); ctx.lineTo(-15, -19); ctx.moveTo(1, 2); ctx.lineTo(16, -12); ctx.stroke();
        break;
      case 3:                                   /* 岩石群 */
        for (let i = 0; i < 3; i++) {
          const ox = (i - 1) * 13 + r * 4, oy = (i % 2) * 5, rr = 8 + hash2(i + x | 0, y | 0) * 6;
          ctx.fillStyle = 'rgba(10,7,18,.6)';
          ctx.beginPath(); ctx.moveTo(ox - rr, oy + 6); ctx.lineTo(ox - rr * .5, oy - rr * .7);
          ctx.lineTo(ox + rr * .5, oy - rr * .8); ctx.lineTo(ox + rr, oy + 5); ctx.closePath(); ctx.fill();
          ctx.fillStyle = i === 1 ? 'rgba(150,148,176,.5)' : 'rgba(126,124,152,.42)';
          ctx.beginPath(); ctx.moveTo(ox - rr + 1, oy + 5); ctx.lineTo(ox - rr * .5 + 1, oy - rr * .7);
          ctx.lineTo(ox + rr * .5, oy - rr * .8); ctx.lineTo(ox + rr - 1, oy + 4); ctx.closePath(); ctx.fill();
        }
        break;
      case 4:                                   /* 骨骸堆 */
        ctx.strokeStyle = 'rgba(8,5,14,.6)'; ctx.lineWidth = 4.2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-12, 1); ctx.lineTo(12, -2); ctx.moveTo(-9, 8); ctx.lineTo(10, 6);
        ctx.moveTo(-2, -9); ctx.lineTo(3, 8); ctx.stroke();
        ctx.strokeStyle = 'rgba(232,226,206,.5)'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(-12, 1); ctx.lineTo(12, -2); ctx.moveTo(-9, 8); ctx.lineTo(10, 6);
        ctx.moveTo(-2, -9); ctx.lineTo(3, 8); ctx.stroke();
        ctx.fillStyle = 'rgba(232,226,206,.45)';
        ctx.beginPath(); ctx.arc(-13, -6, 4.6, 0, TAU); ctx.fill();
        break;
      case 5:                                   /* 血漬 */
        ctx.fillStyle = 'rgba(126,18,44,.3)';
        ctx.beginPath(); ctx.ellipse(0, 0, 22 + r * 16, 12 + r * 8, r * 3, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(178,32,64,.22)';
        ctx.beginPath(); ctx.ellipse(-6, -3, 8 + r * 5, 5 + r * 3, 0, 0, TAU); ctx.fill();
        break;
      case 6: {                                 /* 火把（會搖曳、真的會照亮） */
        ctx.strokeStyle = 'rgba(8,5,14,.7)'; ctx.lineWidth = 5.4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, 16); ctx.lineTo(0, -6); ctx.stroke();
        ctx.strokeStyle = 'rgba(112,82,54,.8)'; ctx.lineWidth = 3.4;
        ctx.beginPath(); ctx.moveTo(0, 16); ctx.lineTo(0, -6); ctx.stroke();
        const fl = 1 + Math.sin(this.t * 9 + x * 0.07) * 0.22;
        Sprites.draw(ctx, '#ffb347', 0, -12, 58 * fl, 0.3);
        ctx.fillStyle = '#ffd27f';
        ctx.beginPath(); ctx.ellipse(0, -12, 4 * fl, 7.5 * fl, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#fff3cf';
        ctx.beginPath(); ctx.ellipse(0, -11, 1.9 * fl, 3.6 * fl, 0, 0, TAU); ctx.fill();
        break;
      }
      case 7:                                   /* 蕈菇叢 */
        for (let i = 0; i < 3; i++) {
          const ox = (i - 1) * 8, oy = (i === 1 ? -4 : 0);
          ctx.fillStyle = 'rgba(232,226,206,.35)'; ctx.fillRect(ox - 1.2, oy, 2.4, 7);
          ctx.fillStyle = i === 1 ? 'rgba(160,120,220,.6)' : 'rgba(120,96,180,.45)';
          ctx.beginPath(); ctx.ellipse(ox, oy, 5.4, 3.6, 0, Math.PI, 0); ctx.fill();
        }
        break;
      case 8:                                   /* 破欄杆 */
        ctx.strokeStyle = 'rgba(10,7,18,.6)'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(-18, 8); ctx.lineTo(-18, -8); ctx.moveTo(0, 9); ctx.lineTo(0, -12);
        ctx.moveTo(18, 8); ctx.lineTo(18, -6); ctx.moveTo(-19, -2); ctx.lineTo(1, -5); ctx.stroke();
        ctx.strokeStyle = 'rgba(140,124,104,.45)'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(-18, 8); ctx.lineTo(-18, -8); ctx.moveTo(0, 9); ctx.lineTo(0, -12);
        ctx.moveTo(18, 8); ctx.lineTo(18, -6); ctx.moveTo(-19, -2); ctx.lineTo(1, -5); ctx.stroke();
        break;
      case 9:                                   /* 乾裂地面 */
        ctx.strokeStyle = 'rgba(6,3,12,.4)'; ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-22, 4); ctx.lineTo(-6, -2); ctx.lineTo(6, 5); ctx.lineTo(22, -1);
        ctx.moveTo(-6, -2); ctx.lineTo(-2, -12); ctx.moveTo(6, 5); ctx.lineTo(9, 14);
        ctx.stroke();
        break;
      case 10:                                  /* 枯叢 */
        ctx.strokeStyle = 'rgba(8,5,14,.55)'; ctx.lineWidth = 3.6; ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < 5; i++) { const a = -Math.PI * 0.9 + i * 0.32; ctx.moveTo(0, 8); ctx.lineTo(Math.cos(a) * 14, 8 + Math.sin(a) * 14); }
        ctx.stroke();
        ctx.strokeStyle = 'rgba(150,136,110,.4)'; ctx.lineWidth = 1.8; ctx.stroke();
        break;
      default: {                                /* 發光水灘 */
        const sh = 0.5 + Math.sin(this.t * 1.6 + x * 0.05) * 0.2;
        ctx.fillStyle = 'rgba(40,86,110,.4)';
        ctx.beginPath(); ctx.ellipse(0, 0, 26 + r * 12, 13 + r * 6, r * 2, 0, TAU); ctx.fill();
        Sprites.draw(ctx, '#6fe3ff', 0, 0, 34 + r * 14, 0.12 * sh);
        ctx.strokeStyle = 'rgba(150,240,255,' + (0.22 * sh).toFixed(3) + ')'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.ellipse(-4, -2, 10, 4, 0, 0, TAU); ctx.stroke();
        break;
      }
    }
    ctx.restore();
  },

  shadow(ctx, x, y, r, a) {
    if (!this.shadowImg) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, 'rgba(0,0,0,.55)');
      grd.addColorStop(0.6, 'rgba(0,0,0,.34)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
      this.shadowImg = c;
    }
    const w = r * 2.1;
    ctx.drawImage(this.shadowImg, x - w / 2, y + r * 0.72 - w * 0.23, w, w * 0.46);
  },

  /* ═══════════ 村莊：安全區、營火、商人 ═══════════ */
  village(ctx) {
    const V = VILLAGE, v = Cam.view(), t = this.t;
    if (V.x + 470 < v.x0 || V.x - 470 > v.x1 || V.y + 470 < v.y0 || V.y - 470 > v.y1) return;
    const R = Math.max(1, Game.villageR());
    const down = Game.barrierDown > 0;

    /* 靜態部分（鵝卵石、柵欄、屋舍、攤位）只烘一次 */
    if (!this.villStat) this.villStat = this.buildVillage();
    ctx.drawImage(this.villStat, V.x - 470, V.y - 470, 940, 940);

    /* 結界：旋轉虛線符文環（會縮小、被壓制時閃爍、耐久低時出現裂縫） */
    if (R > 1) {
      const flick = down ? (Math.sin(t * 26) > 0 ? 0.5 : 0.12) : 1;
      const hp = clamp(Game.barrierHp, 0, 1);
      const weak = hp < 0.55;
      const wfl = weak ? (0.6 + Math.sin(t * 12) * 0.4) : 1;
      const rgb = weak ? '255,150,110' : '140,215,255';
      ctx.save();
      ctx.setLineDash([28, 20]);
      ctx.lineDashOffset = -t * 26;
      ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.42 * flick * wfl).toFixed(3) + ')'; ctx.lineWidth = 4.5 + 3 * (1 - hp);
      ctx.beginPath(); ctx.arc(V.x, V.y, R, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.16 * flick).toFixed(3) + ')'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(V.x, V.y, R - 9, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(' + (weak ? '255,200,170' : '180,235,255') + ',' + (0.5 * flick).toFixed(3) + ')';
      for (let i = 0; i < 16; i++) {
        const a = t * 0.14 + i / 16 * TAU;
        ctx.beginPath(); ctx.arc(V.x + Math.cos(a) * R, V.y + Math.sin(a) * R, 3.2, 0, TAU); ctx.fill();
      }
      if (hp < 0.75) {
        const cracks = Math.round((1 - hp) * 16);
        ctx.strokeStyle = 'rgba(255,190,150,' + (0.5 * flick).toFixed(3) + ')'; ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < cracks; i++) {
          const a = hash2(i, 5) * TAU;
          const r0 = R - 14 - hash2(i, 9) * 26, r1 = R + 4 + hash2(i, 3) * 10;
          ctx.moveTo(V.x + Math.cos(a) * r0, V.y + Math.sin(a) * r0);
          ctx.lineTo(V.x + Math.cos(a + 0.05) * r1, V.y + Math.sin(a + 0.05) * r1);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    /* absolute safe zone: gold dashed inner ring, never shrinks; glows brighter while the shield is down */
    ctx.save();
    ctx.setLineDash([10, 14]);
    ctx.lineDashOffset = t * 8;
    ctx.strokeStyle = 'rgba(233,196,106,' + (down ? (0.55 + Math.sin(t * 4) * 0.15).toFixed(3) : '0.28') + ')';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(V.x, V.y, VILLAGE.minR, 0, TAU); ctx.stroke();
    ctx.restore();

    /* 營火（動態火焰） */
    const F = { x: V.fire.x, y: V.fire.y };
    const fl = 1 + Math.sin(t * 11) * 0.16 + Math.sin(t * 17.3) * 0.08;
    Sprites.draw(ctx, '#ff9a3c', F.x, F.y - 6, 120 * fl, 0.4);
    ctx.fillStyle = '#ff7a2f';
    ctx.beginPath();
    ctx.moveTo(F.x - 11, F.y + 2);
    ctx.quadraticCurveTo(F.x - 5, F.y - 16 * fl, F.x, F.y - 30 * fl);
    ctx.quadraticCurveTo(F.x + 6, F.y - 14 * fl, F.x + 11, F.y + 2);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd27f';
    ctx.beginPath();
    ctx.moveTo(F.x - 5.5, F.y + 1);
    ctx.quadraticCurveTo(F.x - 2, F.y - 10 * fl, F.x + 1, F.y - 18 * fl);
    ctx.quadraticCurveTo(F.x + 4, F.y - 9 * fl, F.x + 5.5, F.y + 1);
    ctx.closePath(); ctx.fill();

    /* 吊燈籠 */
    const S = { x: V.shop.x, y: V.shop.y };
    Sprites.draw(ctx, '#ffd06a', S.x + 30, S.y - 30, 26 + Math.sin(t * 6) * 3, 0.7);

    /* 互動提示 */
    const p = Game.player;
    if (Game.state === 'playing' || Game.state === 'shop') {
      if (this.nearPrompt(p, V.shop.x, V.shop.y, V.shop.r + 30)) this.prompt(ctx, S.x, S.y - 74, 'E 交易', '#ffd9a0');
      else if (this.nearPrompt(p, F.x, F.y, F.r + 30)) this.prompt(ctx, F.x, F.y - 52, 'E 休息', '#7ef0b0');
    }
  },

  buildVillage() {
    const V = VILLAGE, S = 0.6, SZ = 940;
    const cv = document.createElement('canvas');
    cv.width = cv.height = Math.round(SZ * S);
    const ctx = cv.getContext('2d');
    ctx.setTransform(S, 0, 0, S, 470 * S, 470 * S);       /* 村莊中心對到畫布中心 */

    /* 鵝卵石地面 */
    ctx.fillStyle = 'rgba(74,62,92,.55)';
    ctx.beginPath(); ctx.arc(V.x, V.y, V.r, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(30,24,44,.6)'; ctx.lineWidth = 1.4;
    for (let i = 1; i <= 3; i++) { ctx.beginPath(); ctx.arc(V.x, V.y, V.r * i / 3.6, 0, TAU); ctx.stroke(); }
    for (let i = 0; i < 46; i++) {
      const a = hash2(i, 7) * TAU, d = Math.sqrt(hash2(i, 13)) * V.r * 0.94;
      const x = V.x + Math.cos(a) * d, y = V.y + Math.sin(a) * d;
      ctx.fillStyle = i % 3 ? 'rgba(150,140,172,.1)' : 'rgba(20,14,30,.28)';
      ctx.beginPath(); ctx.ellipse(x, y, 6 + hash2(i, 3) * 7, 4 + hash2(i, 5) * 4, hash2(i, 11) * TAU, 0, TAU); ctx.fill();
    }
    Sprites.draw(ctx, '#ffb347', V.x, V.y, V.r * 1.15, 0.1);

    /* 木柵欄 */
    for (let i = 0; i < 26; i++) {
      const a = i / 26 * TAU + 0.1;
      const x = V.x + Math.cos(a) * (V.r - 26), y = V.y + Math.sin(a) * (V.r - 26);
      ctx.save(); ctx.translate(x, y); ctx.rotate(a + Math.PI / 2);
      ctx.fillStyle = 'rgba(10,6,16,.75)'; ctx.fillRect(-4.6, -17, 9.2, 30);
      ctx.fillStyle = '#6b4d31'; ctx.fillRect(-3.4, -15, 6.8, 26);
      ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.fillRect(-3.4, -15, 2.2, 26);
      ctx.restore();
    }

    /* 兩間小屋 */
    this.house(ctx, V.x - 190, V.y - 150, 1, '#7c5a3a');
    this.house(ctx, V.x + 60, V.y + 185, -1, '#6b4f6e');

    /* 營火的石頭與柴（火焰本身每幀畫） */
    const F = { x: V.fire.x, y: V.fire.y };
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * TAU;
      ctx.fillStyle = 'rgba(150,148,176,.5)';
      ctx.beginPath(); ctx.ellipse(F.x + Math.cos(a) * 26, F.y + Math.sin(a) * 17, 6, 4.4, 0, 0, TAU); ctx.fill();
    }
    ctx.strokeStyle = '#5a3d24'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(F.x - 14, F.y + 6); ctx.lineTo(F.x + 14, F.y - 4);
    ctx.moveTo(F.x - 12, F.y - 5); ctx.lineTo(F.x + 13, F.y + 7); ctx.stroke();

    /* 商人攤位 */
    const Sx = V.shop.x, Sy = V.shop.y;
    ctx.fillStyle = 'rgba(10,6,16,.7)'; ctx.fillRect(Sx - 46, Sy - 26, 92, 58);
    ctx.fillStyle = '#5c4326'; ctx.fillRect(Sx - 42, Sy - 22, 84, 50);
    ctx.fillStyle = '#7a5a33'; ctx.fillRect(Sx - 42, Sy - 22, 84, 10);
    for (let i = 0; i < 2; i++) { ctx.fillStyle = '#4a3620'; ctx.fillRect(Sx - 44 + i * 84, Sy - 58, 7, 40); }
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#c9455f' : '#f0e3cf';
      ctx.beginPath();
      ctx.moveTo(Sx - 48 + i * 16, Sy - 58); ctx.lineTo(Sx - 32 + i * 16, Sy - 58);
      ctx.lineTo(Sx - 32 + i * 16, Sy - 40); ctx.lineTo(Sx - 48 + i * 16, Sy - 40);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#b98a4e'; ctx.fillRect(Sx - 34, Sy - 12, 16, 12);
    ctx.fillStyle = '#8fa0c8'; ctx.fillRect(Sx - 12, Sy - 14, 11, 14);
    ctx.fillStyle = '#7ef0b0'; ctx.beginPath(); ctx.arc(Sx + 10, Sy - 6, 5.5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffe9b0'; ctx.beginPath(); ctx.arc(Sx + 30, Sy - 30, 3.4, 0, TAU); ctx.fill();
    return cv;
  },

  nearPrompt(p, x, y, r) { return dist2(p.x, p.y, x, y) < r * r; },

  prompt(ctx, x, y, text, color) {
    const bob = Math.sin(this.t * 3.4) * 3;
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 20;
    ctx.fillStyle = 'rgba(8,5,16,.78)';
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - 13 + bob, w, 26, 13); ctx.fill();
    ctx.strokeStyle = rgba(color, .6); ctx.lineWidth = 1.4; ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillText(text, x, y + bob);
    ctx.beginPath();
    ctx.moveTo(x - 5, y + 15 + bob); ctx.lineTo(x + 5, y + 15 + bob); ctx.lineTo(x, y + 22 + bob);
    ctx.closePath(); ctx.fill();
  },

  house(ctx, x, y, dir, wall) {
    ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1);
    ctx.fillStyle = 'rgba(8,5,14,.7)';
    ctx.beginPath(); ctx.roundRect(-52, -34, 104, 74, 6); ctx.fill();
    ctx.fillStyle = wall; ctx.fillRect(-48, -30, 96, 66);
    ctx.fillStyle = 'rgba(0,0,0,.18)';
    for (let i = 0; i < 5; i++) ctx.fillRect(-48, -30 + i * 13, 96, 2);
    ctx.fillStyle = '#4a2f22';
    ctx.beginPath(); ctx.moveTo(-58, -30); ctx.lineTo(0, -68); ctx.lineTo(58, -30); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c9455f';
    ctx.beginPath(); ctx.moveTo(-52, -32); ctx.lineTo(0, -64); ctx.lineTo(52, -32); ctx.lineTo(44, -32); ctx.lineTo(0, -58); ctx.lineTo(-44, -32); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2a1c14'; ctx.fillRect(-14, 4, 28, 32);
    Sprites.draw(ctx, '#ffb347', 0, 18, 34, 0.35);
    ctx.fillStyle = '#ffd9a0'; ctx.fillRect(22, -18, 16, 14);
    ctx.strokeStyle = 'rgba(60,40,20,.8)'; ctx.lineWidth = 2; ctx.strokeRect(22, -18, 16, 14);
    ctx.restore();
  },

  /* 玩家周圍的火把光（帶閃爍） */
  light(ctx) {
    const p = Game.player;
    if (!p) return;
    /* 光源跟著鏡頭 → 用螢幕空間的快取光暈，只有一個全螢幕疊加 */
    const fl = 1 + Math.sin(this.t * 7.3) * 0.04 + Math.sin(this.t * 13.1) * 0.025;
    Sprites.halo(ctx, 'warm', '#ffd9a0', 640 * fl, 0.13);
    Sprites.halo(ctx, 'cool', '#b9a8ff', 300 * fl, 0.08);
  },

  /* 環形領域武器（蒜環／聖域）畫出常駐光環 */
  aura(ctx) {
    const p = Game.player;
    for (let i = 0; i < p.weapons.length; i++) {
      const w = p.weapons[i], def = WEAPONS[w.id];
      const st = def.stats(w.lv);
      if (st.radius === undefined) continue;
      const r = Math.min(560, st.radius * (st.area === undefined ? 1 : st.area) * p.areaMul);
      const rot = this.t * 0.5;
      Sprites.draw(ctx, def.color, p.x, p.y, r, 0.13);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.strokeStyle = rgba(def.color, 0.3); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
      ctx.fillStyle = rgba(def.color, 0.5);
      for (let k = 0; k < 12; k++) {
        const a = rot + k / 12 * TAU;
        ctx.beginPath(); ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 2.4, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
  },

  /* ═══════════ 地面：血漬與衝擊波 ═══════════ */
  groundFx(ctx) {
    const v = Cam.view();
    /* 同色血漬合併成一條路徑，一次填色 */
    const groups = new Map();
    for (let i = 0; i < FX.decals.length; i++) {
      const d = FX.decals[i];
      if (d.x < v.x0 - 40 || d.x > v.x1 + 40 || d.y < v.y0 - 40 || d.y > v.y1 + 40) continue;
      const a = clamp(d.life / d.max, 0, 1);
      const key = d.color + '|' + (Math.round(a * 8) / 8);
      let g = groups.get(key);
      if (!g) { g = []; groups.set(key, g); }
      g.push(d);
    }
    groups.forEach((list, key) => {
      ctx.fillStyle = rgba(key.split('|')[0], 0.5 * parseFloat(key.split('|')[1]));
      ctx.beginPath();
      for (let i = 0; i < list.length; i++) {
        const d = list[i];
        ctx.moveTo(d.x + d.r, d.y);
        ctx.ellipse(d.x, d.y, d.r * 1.15, d.r * 0.62, d.rot, 0, TAU);
      }
      ctx.fill();
    });

    for (let i = 0; i < Game.novas.length; i++) {
      const n = Game.novas[i];
      const a = clamp(1 - n.r / n.maxR, 0, 1);
      Sprites.draw(ctx, n.color, n.x, n.y, n.r * 0.6, 0.18 * a);
      ctx.strokeStyle = rgba(n.color, 0.75 * a + 0.1);
      ctx.lineWidth = 7 + 15 * a;
      ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, TAU); ctx.stroke();
      ctx.strokeStyle = rgba('#ffffff', 0.4 * a);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 4, 0, TAU); ctx.stroke();
    }
  },

  /* ═══════════ 拾取物：烘焙精靈（輪廓＋發光），一眼可辨 ═══════════ */
  psprite(key, ws, draw) {
    if (!this._ps) this._ps = new Map();
    let s = this._ps.get(key);
    if (s) return s;
    s = document.createElement('canvas');
    s.width = s.height = 64;
    const g = s.getContext('2d');
    g.translate(32, 32); g.scale(64 / ws, 64 / ws);       /* draw in world units */
    draw(g);
    this._ps.set(key, s);
    return s;
  },
  coinSprite() {                                          /* old-style gold coin: round with square hole */
    return this.psprite('coin', 20, g => {
      let grd = g.createRadialGradient(0, 0, 0, 0, 0, 10);
      grd.addColorStop(0, 'rgba(255,207,106,.45)'); grd.addColorStop(1, 'rgba(255,207,106,0)');
      g.fillStyle = grd; g.beginPath(); g.arc(0, 0, 10, 0, TAU); g.fill();
      g.fillStyle = 'rgba(9,5,16,.9)';
      g.beginPath(); g.arc(0, 0, 7.4, 0, TAU); g.fill();
      grd = g.createLinearGradient(-6, -6, 6, 6);
      grd.addColorStop(0, '#ffe08a'); grd.addColorStop(0.5, '#e9b84e'); grd.addColorStop(1, '#a97a26');
      g.fillStyle = grd;
      g.beginPath(); g.arc(0, 0, 6.3, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(255,243,207,.85)'; g.lineWidth = 1.2;
      g.beginPath(); g.arc(0, 0, 5.6, -2.5, -0.9); g.stroke();
      g.fillStyle = '#241704'; g.fillRect(-2.3, -2.3, 4.6, 4.6);   /* square hole */
      g.strokeStyle = 'rgba(255,243,207,.5)'; g.lineWidth = 0.9;
      g.strokeRect(-2.3, -2.3, 4.6, 4.6);
    });
  },
  gemSprite(color) {                                      /* faceted XP gem, baked at half-height 10 */
    return this.psprite('gem' + color, 34, g => {
      const dia = (hh, hw) => {
        g.beginPath(); g.moveTo(0, -hh); g.lineTo(hw, 0); g.lineTo(0, hh); g.lineTo(-hw, 0); g.closePath();
      };
      let grd = g.createRadialGradient(0, 0, 0, 0, 0, 15);
      grd.addColorStop(0, rgba(color, 0.4)); grd.addColorStop(1, rgba(color, 0));
      g.fillStyle = grd; g.beginPath(); g.arc(0, 0, 15, 0, TAU); g.fill();
      g.fillStyle = 'rgba(9,5,16,.92)'; dia(11.8, 8.6); g.fill();
      g.fillStyle = color; dia(10, 7.2); g.fill();
      g.fillStyle = 'rgba(255,255,255,.38)';               /* top facet */
      g.beginPath(); g.moveTo(0, -10); g.lineTo(7.2, 0); g.lineTo(-7.2, 0); g.closePath(); g.fill();
      g.fillStyle = 'rgba(0,0,0,.25)';                     /* bottom facet */
      g.beginPath(); g.moveTo(0, 10); g.lineTo(7.2, 0); g.lineTo(-7.2, 0); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,255,255,.9)';                /* sparkle */
      g.beginPath(); g.arc(-2.6, -3.8, 1.4, 0, TAU); g.fill();
    });
  },

  pickups(ctx) {
    const orbCol = ['#7fd6ff', '#7ef0a0', '#c99bff', '#ff8fa3'];
    const v = Cam.view();
    for (let i = 0; i < Game.orbs.length; i++) {
      const o = Game.orbs[i];
      if (o.x < v.x0 - 24 || o.x > v.x1 + 24 || o.y < v.y0 - 24 || o.y > v.y1 + 24) continue;
      const sp = this.gemSprite(orbCol[o.tier] || orbCol[0]);
      const s = (5 + o.tier * 1.9) / 10 * (1 + Math.sin(this.t * 5 + i) * 0.1), w = 34 * s;
      ctx.drawImage(sp, o.x - w / 2, o.y - w / 2, w, w);
    }
    const coinSp = this.coinSprite();
    for (let i = 0; i < Game.coins.length; i++) {
      const c = Game.coins[i];
      if (c.x < v.x0 - 24 || c.x > v.x1 + 24 || c.y < v.y0 - 24 || c.y > v.y1 + 24) continue;
      const sp2 = Math.abs(Math.sin(this.t * 3 + i));      /* spin: squash width */
      const w = 20 * (0.35 + sp2 * 0.65);
      ctx.drawImage(coinSp, c.x - w / 2, c.y - 10, w, 20);
    }
    for (let i = 0; i < Game.drops.length; i++) {
      const d = Game.drops[i];
      if (d.x < v.x0 - 40 || d.x > v.x1 + 40 || d.y < v.y0 - 40 || d.y > v.y1 + 40) continue;
      const bob = Math.sin(this.t * 4 + i) * 3.4;
      const col = d.kind === 'chest' ? '#ffd06a' : d.kind === 'food' ? '#7ef0b0' : '#ff9d5c';
      ctx.drawImage(Sprites.glowS(col), d.x - 17, d.y + bob - 17, 34, 34);
      ctx.save(); ctx.translate(d.x, d.y + bob);
      if (d.kind === 'chest') {
        ctx.fillStyle = OUTLINE; ctx.fillRect(-11.5, -12.5, 23, 21);
        ctx.fillStyle = '#7a4a22'; ctx.fillRect(-10, -6, 20, 13);
        ctx.fillStyle = '#9c6230'; ctx.fillRect(-10, -11, 20, 6);
        ctx.fillStyle = '#e9c46a'; ctx.fillRect(-2.5, -11, 5, 18);
        ctx.strokeStyle = '#ffe9b0'; ctx.lineWidth = 1.2; ctx.strokeRect(-10, -11, 20, 18);
      } else if (d.kind === 'food') {
        ctx.fillStyle = OUTLINE;
        ctx.beginPath(); ctx.ellipse(0, 0, 10.5, 8.5, 0.4, 0, TAU); ctx.fill();
        ctx.fillStyle = '#c47a3f';
        ctx.beginPath(); ctx.ellipse(0, 0, 9, 7, 0.4, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#f2e6d2'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(5, 4); ctx.lineTo(12, 9); ctx.stroke();
      } else {
        ctx.fillStyle = OUTLINE;
        ctx.beginPath(); ctx.arc(0, 1, 10, 0, TAU); ctx.fill();
        ctx.fillStyle = '#2b2733';
        ctx.beginPath(); ctx.arc(0, 1, 8.5, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#c9a06a'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(3, -6); ctx.lineTo(8, -11); ctx.stroke();
        Sprites.draw(ctx, '#ffd06a', 8, -11, 8 + Math.sin(this.t * 12) * 2, 0.9);
      }
      ctx.restore();
    }
  },

  /* ═══════════ 敵人：精靈快取（含描邊）+ 擠壓動畫 ═══════════ */
  enemies(ctx) {
    const v = Cam.view();
    const flashes = [], rings = [];
    const cheapShadow = Game.enemies.length > 170;      /* 怪海時省略小怪影子（少一半繪製呼叫） */
    for (let i = 0; i < Game.enemies.length; i++) {
      const e = Game.enemies[i];
      if (e.dead) continue;
      const pad = e.boss ? e.r * 4 : e.r * 3 + 24;
      if (e.x < v.x0 - pad || e.x > v.x1 + pad || e.y < v.y0 - pad || e.y > v.y1 + pad) continue;
      this.shadow(ctx, e.x, e.y, e.r);
      const sq = 1 + Math.sin(e.anim * 2.2) * 0.06;

      if (e.boss) {
        ctx.save(); ctx.translate(e.x, e.y);
        this.drawBoss(ctx, e, e.def.color, false);
        ctx.restore();
      } else {
        const sp = this.enemySprite(e);
        ctx.drawImage(sp, e.x - sp._w / 2, e.y - sp._h / 2 + 4, sp._w * sq, sp._h * (2 - sq));
      }

      if (e.flash > 0) flashes.push(e);
      if ((e.elite && !e.boss) || e.slowT > 0) rings.push(e);
      if (!e.boss && e.hp < e.maxhp && (e.r >= 22 || e.elite)) {
        const w = e.r * 2, hpr = clamp(e.hp / e.maxhp, 0, 1);
        ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(e.x - w / 2 - 1, e.y - e.r - 12, w + 2, 5.5);
        ctx.fillStyle = hpr > 0.5 ? '#7ef0a0' : hpr > 0.22 ? '#ffd06a' : '#ff5d73';
        ctx.fillRect(e.x - w / 2, e.y - e.r - 11, w * hpr, 4);
      }
    }

    /* 受擊閃光：一次 lighter pass（原本每隻都切換合成模式，GPU 成本很高） */
    if (flashes.length) {
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < flashes.length; i++) {
        const e = flashes[i], r = e.r * 2.1;
        ctx.globalAlpha = clamp(e.flash * 3.6, 0, 0.75);
        ctx.drawImage(Sprites.glowS('#ffffff'), e.x - r, e.y - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    /* 精銳／減速標記 */
    for (let i = 0; i < rings.length; i++) {
      const e = rings[i];
      if (e.elite && !e.boss) {
        const r = e.r * 2.2;
        ctx.globalAlpha = 0.3;
        ctx.drawImage(Sprites.glowS('#ffd06a'), e.x - r, e.y - r, r * 2, r * 2);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(255,208,106,.9)'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 4, this.t * 1.5, this.t * 1.5 + 4.6); ctx.stroke();
        ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 4, this.t * 1.5 + 4.9, this.t * 1.5 + TAU); ctx.stroke();
      }
      if (e.slowT > 0) {
        ctx.strokeStyle = 'rgba(255,243,196,.5)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 2, this.t * 2, this.t * 2 + 2.2); ctx.stroke();
      }
    }
  },

  /* 依「種類+大小+顏色」快取精靈（含深色描邊），避免每幀重畫複雜路徑 */
  enemySprite(e) {
    const rad = Math.max(6, Math.min(52, Math.round(e.r / 2) * 2));
    const key = e.type + '|' + rad + '|' + e.def.color;
    let sp = this.esprites.get(key);
    if (sp) return sp;
    const wide = e.type === 'bat' ? 3.4 : (e.type === 'spider' || e.type === 'brute') ? 2.6 : 2.1;
    const w = Math.ceil(rad * wide) + 6, h = Math.ceil(rad * 2.35) + 6;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    g.translate(w / 2, h / 2);
    this.enemyShape(g, { type: e.type, r: rad, def: e.def, boss: false, anim: 0.6, tele: 0 }, OUTLINE, true);
    g.setTransform(1, 0, 0, 1, w / 2, h / 2);
    this.enemyShape(g, { type: e.type, r: rad, def: e.def, boss: false, anim: 0.6, tele: 0 }, e.def.color, false);
    if (this.esprites.size > 90) this.esprites.clear();
    sp = cv; sp._w = w; sp._h = h;
    this.esprites.set(key, sp);
    return sp;
  },

  enemyShape(ctx, e, col, sil) {
    if (e.boss) return this.drawBoss(ctx, e, col, sil);
    switch (e.type) {
      case 'bat': return this.drawBat(ctx, e, col, sil);
      case 'zombie': return this.drawZombie(ctx, e, col, sil);
      case 'spider': return this.drawSpider(ctx, e, col, sil);
      case 'shooter': return this.drawShooter(ctx, e, col, sil);
      case 'splitter': case 'mite': return this.drawBlob(ctx, e, col, sil);
      case 'brute': return this.drawBrute(ctx, e, col, sil);
      case 'wraith': return this.drawWraith(ctx, e, col, sil);
      default: return this.drawKnight(ctx, e, col, sil);
    }
  },

  eyes(ctx, dx, dy, r, color) {
    ctx.fillStyle = color || '#ffe27a';
    ctx.beginPath(); ctx.arc(-dx, dy, r, 0, TAU); ctx.arc(dx, dy, r, 0, TAU); ctx.fill();
  },

  drawBat(ctx, e, col, sil) {
    const f = Math.sin(e.anim * 3.2);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.quadraticCurveTo(-e.r * 1.5, -e.r * (0.6 + f * 0.7), -e.r * 2.3, e.r * 0.2 * f);
    ctx.quadraticCurveTo(-e.r * 1.1, e.r * 0.5, 0, e.r * 0.4);
    ctx.quadraticCurveTo(e.r * 1.1, e.r * 0.5, e.r * 2.3, e.r * 0.2 * f);
    ctx.quadraticCurveTo(e.r * 1.5, -e.r * (0.6 + f * 0.7), 0, -2);
    ctx.fill();
    if (sil) return;
    ctx.fillStyle = rgba(col, 1);
    ctx.beginPath(); ctx.ellipse(0, 0, e.r * 0.6, e.r * 0.75, 0, 0, TAU); ctx.fill();
    this.eyes(ctx, e.r * 0.24, -e.r * 0.12, 1.7, '#ff3d5e');
    ctx.fillStyle = 'rgba(255,255,255,.16)';
    ctx.beginPath(); ctx.ellipse(-e.r * 0.5, -e.r * 0.25, e.r * 0.4, e.r * 0.16, -0.5, 0, TAU); ctx.fill();
  },

  drawZombie(ctx, e, col, sil) {
    const sw = Math.sin(e.anim) * 2.4;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(-e.r * 0.66 + sw * 0.3, -e.r * 0.2);
    ctx.lineTo(e.r * 0.66 + sw * 0.3, -e.r * 0.2);
    ctx.lineTo(e.r * 0.58, e.r * 1.05); ctx.lineTo(-e.r * 0.58, e.r * 1.05);
    ctx.closePath(); ctx.fill();
    if (sil) return;
    ctx.beginPath(); ctx.arc(sw * 0.6, -e.r * 0.6, e.r * 0.52, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgba(col, 0.9); ctx.lineWidth = e.r * 0.3; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-e.r * 0.6, -e.r * 0.05); ctx.lineTo(-e.r * 1.1, e.r * 0.45 + sw);
    ctx.moveTo(e.r * 0.6, -e.r * 0.05); ctx.lineTo(e.r * 1.1, e.r * 0.45 - sw);
    ctx.stroke();
    ctx.fillStyle = 'rgba(20,40,18,.35)';
    ctx.fillRect(-e.r * 0.4, e.r * 0.2, e.r * 0.3, e.r * 0.3);
    this.eyes(ctx, e.r * 0.2, -e.r * 0.65, 1.8, '#ff8fa3');
  },

  drawSpider(ctx, e, col, sil) {
    const s = Math.sin(e.anim * 4);
    ctx.strokeStyle = col; ctx.lineWidth = e.r * 0.2 + 1.4; ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const a = -0.5 + i * 0.36 + s * 0.12;
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * e.r * 1.9, Math.sin(a) * e.r * 1.5);
      ctx.moveTo(0, 0); ctx.lineTo(-Math.cos(a) * e.r * 1.9, Math.sin(a) * e.r * 1.5);
      ctx.stroke();
    }
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(0, 0, e.r * 0.78, 0, TAU); ctx.fill();
    if (sil) return;
    ctx.fillStyle = 'rgba(255,240,200,.25)';
    ctx.beginPath(); ctx.ellipse(-e.r * 0.2, -e.r * 0.28, e.r * 0.3, e.r * 0.18, -0.4, 0, TAU); ctx.fill();
    this.eyes(ctx, e.r * 0.26, -e.r * 0.08, 1.6, '#ff5d73');
  },

  drawShooter(ctx, e, col, sil) {
    const bob = Math.sin(e.anim * 0.9) * 3;
    ctx.save(); ctx.translate(0, bob);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, -e.r * 1.15); ctx.lineTo(e.r * 1.0, e.r * 0.95); ctx.lineTo(-e.r * 1.0, e.r * 0.95);
    ctx.closePath(); ctx.fill();
    if (sil) { ctx.restore(); return; }
    ctx.fillStyle = 'rgba(8,5,16,.92)';
    ctx.beginPath(); ctx.arc(0, -e.r * 0.42, e.r * 0.44, 0, TAU); ctx.fill();
    const glow = 0.55 + Math.sin(e.anim * 3) * 0.3;
    Sprites.draw(ctx, '#7fe3ff', 0, e.r * 0.15, e.r * 1.7, glow * 0.7);
    ctx.fillStyle = '#dffaff';
    ctx.beginPath(); ctx.arc(0, e.r * 0.15, e.r * 0.26, 0, TAU); ctx.fill();
    this.eyes(ctx, e.r * 0.17, -e.r * 0.45, 1.6, '#7fe3ff');
    ctx.restore();
  },

  drawBlob(ctx, e, col, sil) {
    ctx.fillStyle = col;
    ctx.beginPath();
    for (let i = 0; i <= 12; i++) {
      const a = i / 12 * TAU;
      const rr = e.r * (1 + Math.sin(a * 3 + e.anim * 2) * 0.16);
      const x = Math.cos(a) * rr, y = Math.sin(a) * rr * 0.85;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.fill();
    if (sil) return;
    ctx.fillStyle = 'rgba(255,255,255,.22)';
    ctx.beginPath(); ctx.arc(-e.r * 0.32, -e.r * 0.34, e.r * 0.26, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(10,30,8,.5)';
    ctx.beginPath(); ctx.arc(-e.r * 0.28, 0, e.r * 0.12, 0, TAU); ctx.arc(e.r * 0.28, 0, e.r * 0.12, 0, TAU); ctx.fill();
  },

  drawBrute(ctx, e, col, sil) {
    const sw = Math.sin(e.anim * 0.8) * 2;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(-e.r * 0.95, e.r * 0.85); ctx.lineTo(-e.r * 0.8, -e.r * 0.45);
    ctx.quadraticCurveTo(0, -e.r * 1.2, e.r * 0.8, -e.r * 0.45);
    ctx.lineTo(e.r * 0.95, e.r * 0.85); ctx.closePath(); ctx.fill();
    if (sil) return;
    ctx.beginPath(); ctx.arc(sw, -e.r * 0.78, e.r * 0.44, 0, TAU); ctx.fill();
    ctx.save(); ctx.rotate(Math.sin(e.anim * 0.8) * 0.3);
    ctx.fillStyle = '#b9b6c6';
    ctx.beginPath(); ctx.moveTo(e.r * 0.9, -e.r * 0.25); ctx.lineTo(e.r * 1.75, -e.r * 0.8);
    ctx.lineTo(e.r * 1.8, e.r * 0.12); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(60,10,20,.4)';
    ctx.fillRect(-e.r * 0.5, -e.r * 0.1, e.r, e.r * 0.18);
    this.eyes(ctx, e.r * 0.19, -e.r * 0.8, 2.1, '#ffe27a');
  },

  drawWraith(ctx, e, col, sil) {
    const w = Math.sin(e.anim * 1.6);
    ctx.fillStyle = sil ? col : rgba(col, 0.72);
    ctx.beginPath();
    ctx.moveTo(0, -e.r * 1.25);
    ctx.quadraticCurveTo(e.r * 1.15, -e.r * 0.2, e.r * 0.75, e.r * (0.95 + w * 0.2));
    ctx.quadraticCurveTo(e.r * 0.3, e.r * 0.6, e.r * 0.1, e.r * (1.0 - w * 0.15));
    ctx.quadraticCurveTo(-e.r * 0.3, e.r * 0.55, -e.r * 0.75, e.r * (0.95 - w * 0.2));
    ctx.quadraticCurveTo(-e.r * 1.15, -e.r * 0.2, 0, -e.r * 1.25);
    ctx.fill();
    if (sil) return;
    Sprites.draw(ctx, col, 0, 0, e.r * 2.1, 0.34);
    ctx.fillStyle = rgba(col, 1);
    ctx.beginPath(); ctx.arc(0, -e.r * 0.38, e.r * 0.46, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(6,3,14,.75)';
    ctx.beginPath(); ctx.ellipse(0, -e.r * 0.32, e.r * 0.3, e.r * 0.22, 0, 0, TAU); ctx.fill();
    this.eyes(ctx, e.r * 0.17, -e.r * 0.4, 2, '#ffe27a');
  },

  drawKnight(ctx, e, col, sil) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(-e.r * 0.85, e.r * 0.9); ctx.lineTo(-e.r * 0.85, -e.r * 0.62);
    ctx.quadraticCurveTo(0, -e.r * 1.15, e.r * 0.85, -e.r * 0.62);
    ctx.lineTo(e.r * 0.85, e.r * 0.9); ctx.closePath(); ctx.fill();
    if (sil) return;
    ctx.fillStyle = rgba(col, 0.7);
    ctx.fillRect(-e.r * 1.2, -e.r * 0.5, e.r * 0.45, e.r * 1.25);
    ctx.fillStyle = 'rgba(255,93,115,.95)';
    ctx.fillRect(-e.r * 0.52, -e.r * 0.66, e.r * 1.04, e.r * 0.2);
    Sprites.draw(ctx, '#ff5d73', 0, -e.r * 0.56, e.r * 1.3, 0.3);
    ctx.strokeStyle = 'rgba(255,255,255,.2)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-e.r * 0.4, -e.r * 0.2); ctx.lineTo(e.r * 0.4, e.r * 0.5); ctx.stroke();
  },

  drawBoss(ctx, e, col, sil) {
    const pu = 1 + Math.sin(this.t * 2.4) * 0.05;
    if (sil) return;
    Sprites.draw(ctx, e.def.color, 0, 0, e.r * 3.6, 0.42);
    ctx.save(); ctx.rotate(this.t * 0.6);
    ctx.strokeStyle = rgba(e.def.color, 0.55); ctx.lineWidth = 2.4;
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU;
      ctx.beginPath(); ctx.arc(0, 0, e.r * 1.6, a, a + 0.42); ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = OUTLINE;
    ctx.beginPath(); ctx.arc(0, 0, e.r * pu + 3, 0, TAU); ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(0, 0, e.r * pu, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgba(col, 0.95); ctx.lineWidth = e.r * 0.2; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-e.r * 0.6, -e.r * 0.7); ctx.quadraticCurveTo(-e.r * 1.3, -e.r * 1.4, -e.r * 0.85, -e.r * 1.95);
    ctx.moveTo(e.r * 0.6, -e.r * 0.7); ctx.quadraticCurveTo(e.r * 1.3, -e.r * 1.4, e.r * 0.85, -e.r * 1.95);
    ctx.stroke();
    const eg = e.tele > 0 ? '#ff2d55' : '#ffe27a';
    Sprites.draw(ctx, eg, 0, -e.r * 0.1, e.r * 1.3, 0.8);
    ctx.fillStyle = eg;
    ctx.beginPath(); ctx.arc(-e.r * 0.3, -e.r * 0.15, e.r * 0.15, 0, TAU); ctx.arc(e.r * 0.3, -e.r * 0.15, e.r * 0.15, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.6)';
    ctx.beginPath(); ctx.arc(0, e.r * 0.42, e.r * 0.32, 0, Math.PI); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    for (let i = 0; i < 6; i++) {
      const a = this.t * 0.9 + i / 6 * TAU;
      ctx.beginPath(); ctx.arc(Math.cos(a) * e.r * 1.2, Math.sin(a) * e.r * 1.2, 2.4, 0, TAU); ctx.fill();
    }
  },

  /* ═══════════ 玩家 ═══════════ */
  player(ctx) {
    const p = Game.player;
    if (!p) return;
    const cape = { hunter: '#8e1f3f', mage: '#472f86', knight: '#2f5a86' }[Game.char.id] || '#8e1f3f';
    const blink = p.invuln > 0 && Math.floor(p.invuln * 18) % 2 === 0;

    for (let i = 0; i < p.trail.length; i++) {
      const tr = p.trail[i], a = clamp(tr.life / 0.3, 0, 1) * 0.45;
      ctx.fillStyle = rgba(cape, a);
      ctx.beginPath(); ctx.ellipse(tr.x, tr.y, 10 * a + 3, 13 * a + 3, 0, 0, TAU); ctx.fill();
    }

    this.shadow(ctx, p.x, p.y, 14);
    ctx.save();
    ctx.translate(p.x, p.y + Math.sin(p.anim) * 1.6);
    ctx.globalAlpha = blink ? 0.45 : 1;

    const step = Math.sin(p.anim * 2) * (p.moving ? 3.4 : 0);
    ctx.fillStyle = 'rgba(12,8,20,.9)';
    ctx.fillRect(-6, 9 + step * 0.4, 4.4, 6 - step * 0.5);
    ctx.fillRect(2, 9 - step * 0.4, 4.4, 6 + step * 0.5);

    const sway = Math.sin(p.anim * 0.9) * 3 - p.vx * 0.02;
    ctx.fillStyle = OUTLINE;
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.quadraticCurveTo(-17 + sway, 2, -13 + sway, 18);
    ctx.lineTo(13 + sway, 18);
    ctx.quadraticCurveTo(17 + sway, 2, 0, -12);
    ctx.fill();
    ctx.fillStyle = cape;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.quadraticCurveTo(-15 + sway, 2, -11 + sway, 16);
    ctx.lineTo(11 + sway, 16);
    ctx.quadraticCurveTo(15 + sway, 2, 0, -10);
    ctx.fill();
    ctx.fillStyle = '#2a2044';
    ctx.beginPath(); ctx.ellipse(0, 2, 9.5, 12, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.08)';
    ctx.beginPath(); ctx.ellipse(-3, 0, 3.4, 6, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#e9c46a';
    ctx.fillRect(-7, 1, 14, 2.2);
    ctx.fillStyle = '#e8d6c0';
    ctx.beginPath(); ctx.arc(0, -12, 7, 0, TAU); ctx.fill();
    ctx.fillStyle = cape;
    ctx.beginPath(); ctx.arc(0, -13, 8.4, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-8.4, -13); ctx.lineTo(0, -6); ctx.lineTo(8.4, -13); ctx.closePath(); ctx.fill();
    const ex = clamp(p.aimX * 2.4, -2.4, 2.4), ey = clamp(p.aimY * 1.4, -1.4, 1.8);
    Sprites.draw(ctx, '#ff5d73', ex, -11 + ey, 12, 0.5);
    ctx.fillStyle = '#ff5d73';
    ctx.beginPath(); ctx.arc(-2.4 + ex, -11 + ey, 1.6, 0, TAU); ctx.arc(2.4 + ex, -11 + ey, 1.6, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();

    if (p.dashCd <= 0) {
      ctx.strokeStyle = 'rgba(150,200,255,.4)'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(p.x, p.y, 21 + Math.sin(this.t * 4) * 1.6, 0, TAU); ctx.stroke();
    }
    if (p.hp / p.maxhp < 0.3) Sprites.draw(ctx, '#ff2d55', p.x, p.y, 48 + Math.sin(this.t * 7) * 6, 0.2);
  },

  /* ═══════════ 彈頭 ═══════════ */
  projectiles(ctx) {
    const v = Cam.view();
    for (let i = 0; i < Game.projs.length; i++) {
      const p = Game.projs[i];
      if (p.dead || p.delay > 0) continue;
      if (p.x < v.x0 - 260 || p.x > v.x1 + 260 || p.y < v.y0 - 260 || p.y > v.y1 + 260) continue;
      const lf = clamp(p.life / p.maxLife, 0, 1);
      if (p.kind === 'slash') this.drawSlash(ctx, p, lf);
      else if (p.kind === 'knife') this.drawKnife(ctx, p, lf);
      else if (p.kind === 'bolt') {
        Sprites.draw(ctx, p.color, p.x, p.y, p.r * 3, 0.8);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 0.45, 0, TAU); ctx.fill();
        ctx.strokeStyle = rgba(p.color, 0.7); ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 0.9, 0, TAU); ctx.stroke();
      } else if (p.kind === 'axe') this.drawAxe(ctx, p);
    }
    for (let i = 0; i < Game.eprojs.length; i++) {
      const b = Game.eprojs[i];
      if (b.x < v.x0 - 40 || b.x > v.x1 + 40 || b.y < v.y0 - 40 || b.y > v.y1 + 40) continue;
      Sprites.draw(ctx, b.color, b.x, b.y, b.r * 3.2, 0.85);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.52, 0, TAU); ctx.fill();
    }
  },

  drawSlash(ctx, p, lf) {
    const R = p.len * 0.5;
    const half = clamp((p.thick / p.len) * 1.05 + 0.22, 0.26, 0.8);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.ang);
    ctx.lineCap = 'butt';
    for (let k = 0; k < 3; k++) {
      const rr = R * (1 - k * 0.13);
      ctx.strokeStyle = rgba(p.color, (0.3 - k * 0.09) * lf + 0.04);
      ctx.lineWidth = p.thick * 0.26 * (1 - k * 0.28);
      const hw = half * (1 - k * 0.2);
      ctx.beginPath(); ctx.arc(0, 0, rr, -hw, hw); ctx.stroke();
    }
    ctx.strokeStyle = rgba('#ffffff', 0.72 * lf);
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(0, 0, R * 1.02, -half * 0.86, half * 0.86); ctx.stroke();
    ctx.restore();
  },

  drawKnife(ctx, p, lf) {
    const a = Math.atan2(p.vy, p.vx);
    Sprites.draw(ctx, p.color, p.x, p.y, 17, 0.45);
    ctx.save();
    ctx.translate(p.x, p.y); ctx.rotate(a);
    ctx.fillStyle = '#3a3244';
    ctx.beginPath();
    ctx.moveTo(12.6, 0); ctx.lineTo(-1.4, -4.4); ctx.lineTo(-9.4, 0); ctx.lineTo(-1.4, 4.4);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.moveTo(11, 0); ctx.lineTo(-2, -3.4); ctx.lineTo(-9, 0); ctx.lineTo(-2, 3.4);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillRect(-1, -1, 7, 2);
    ctx.restore();
  },

  drawAxe(ctx, p) {
    Sprites.draw(ctx, p.color, p.x, p.y, p.r * 2.4, 0.5);
    ctx.save();
    ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.strokeStyle = '#6b4a2c'; ctx.lineWidth = 4.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -p.r * 0.95); ctx.lineTo(0, p.r * 0.95); ctx.stroke();
    ctx.strokeStyle = '#9a713f'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(0, -p.r * 0.95); ctx.lineTo(0, p.r * 0.95); ctx.stroke();
    for (const s of [1, -1]) {
      ctx.fillStyle = '#cfcdd8';
      ctx.beginPath();
      ctx.moveTo(0, -p.r * 0.78);
      ctx.quadraticCurveTo(s * p.r * 1.3, -p.r * 0.5, s * p.r * 1.1, p.r * 0.22);
      ctx.quadraticCurveTo(s * p.r * 0.4, p.r * 0.1, 0, p.r * 0.22);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = rgba(p.color, 0.85);
      ctx.beginPath();
      ctx.moveTo(0, -p.r * 0.66);
      ctx.quadraticCurveTo(s * p.r * 1.1, -p.r * 0.44, s * p.r * 0.92, p.r * 0.16);
      ctx.quadraticCurveTo(s * p.r * 0.34, p.r * 0.08, 0, p.r * 0.16);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  },

  strikes(ctx) {
    for (let i = 0; i < Game.strikes.length; i++) {
      const s = Game.strikes[i];
      const a = clamp(s.done ? s.life / 0.34 : 1, 0, 1);
      Sprites.draw(ctx, s.color, s.x, s.y, s.r * (1.7 - a * 0.4), 0.55 * a);
      ctx.strokeStyle = rgba(s.color, 0.9 * a);
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      const sx0 = s.from ? s.from.x : s.x + rand(-4, 4);
      const sy0 = s.from ? s.from.y : s.y - 520;
      ctx.moveTo(sx0, sy0);
      const steps = 7;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        ctx.lineTo(lerp(sx0, s.x, t) + (k === steps ? 0 : rand(-16, 16)),
          lerp(sy0, s.y, t) + (k === steps ? 0 : rand(-12, 12)));
      }
      ctx.stroke();
      ctx.strokeStyle = rgba('#ffffff', 0.75 * a); ctx.lineWidth = 1.3; ctx.stroke();
      if (!s.done) {
        const tp = clamp(1 - s.t / 0.22, 0, 1);
        ctx.strokeStyle = rgba(s.color, 0.4); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r * (0.4 + tp * 0.8), 0, TAU); ctx.stroke();
      }
    }
  },

  /* ═══════════ 粒子：依種類與顏色批次 ═══════════ */
  particles(ctx) {
    const v = Cam.view(), P = FX.parts;
    const dots = new Map(), smokes = new Map();
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      if (p.x < v.x0 - 60 || p.x > v.x1 + 60 || p.y < v.y0 - 60 || p.y > v.y1 + 60) continue;
      const a = clamp(p.life / p.max, 0, 1);
      if (p.kind === 'ring') {
        ctx.strokeStyle = rgba(p.color, a * 0.8);
        ctx.lineWidth = 3 + 4 * a;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.25 - a * 0.5), 0, TAU); ctx.stroke();
      } else if (p.kind === 'spark') {
        ctx.strokeStyle = rgba(p.color, a);
        ctx.lineWidth = p.size;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); ctx.stroke();
      } else if (p.kind === 'smoke') {
        const key = p.color + '|' + (Math.round(a * 6) / 6);
        let g = smokes.get(key); if (!g) { g = []; smokes.set(key, g); }
        g.push(p);
      } else if (p.kind === 'ember' || p.kind === 'mote') {
        const fade = Math.sin(a * Math.PI);
        if (p.kind === 'ember') { const rr = p.size * 4; ctx.drawImage(Sprites.glowS('#ffb347'), p.x - rr, p.y - rr, rr * 2, rr * 2); }
        ctx.fillStyle = rgba(p.color, 0.75 * fade);
        ctx.beginPath(); ctx.arc(p.x + Math.sin((p.max - p.life) * 2 + p.x) * 3, p.y, p.size, 0, TAU); ctx.fill();
      } else {
        const key = p.color + '|' + (Math.round(a * 8) / 8);
        let g = dots.get(key); if (!g) { g = []; dots.set(key, g); }
        g.push(p);
      }
    }
    dots.forEach((list, key) => {
      ctx.fillStyle = rgba(key.split('|')[0], parseFloat(key.split('|')[1]));
      ctx.beginPath();
      for (let i = 0; i < list.length; i++) {
        const p = list[i], r = Math.max(0.4, p.size * clamp(p.life / p.max, 0, 1));
        ctx.moveTo(p.x + r, p.y); ctx.arc(p.x, p.y, r, 0, TAU);
      }
      ctx.fill();
    });
    smokes.forEach((list, key) => {
      ctx.fillStyle = rgba(key.split('|')[0], 0.5 * parseFloat(key.split('|')[1]));
      ctx.beginPath();
      for (let i = 0; i < list.length; i++) {
        const p = list[i], r = p.size * (1.6 - clamp(p.life / p.max, 0, 1));
        ctx.moveTo(p.x + r, p.y); ctx.arc(p.x, p.y, r, 0, TAU);
      }
      ctx.fill();
    });
  },

  /* 單張低解析度霧圖在世界上漂移：只有一個全螢幕的半透明疊加 */
  fog(ctx) {
    if (!this.fogSheet) return;
    const t = this.t, w = Cam.w, h = Cam.h;
    const m = ctx.getTransform();
    ctx.setTransform(Cam.dpr, 0, 0, Cam.dpr, 0, 0);            /* CSS 像素空間 */
    if (this.vig) {                                            /* 霧 + 暈影一起上 */
      ctx.drawImage(this.vigFog(w, h), 0, 0, w, h);
    } else {
      const S = Math.max(w, h);
      const sh = this.fogSheet, sx = (t * 11) % 96, sy = (t * 4) % 96;   /* 來源矩形不超出圖界 */
      for (let x = 0; x < w; x += S) for (let y = 0; y < h; y += S) {
        ctx.drawImage(sh, sx, sy, 160, 160, x, y, Math.min(S, w - x), Math.min(S, h - y));
      }
    }
    ctx.setTransform(m);
  },

  /* 準心：有滑鼠時畫在滑鼠位置 */
  reticle(ctx) {
    const m = Input.aimWorld();
    if (!m || Game.state !== 'playing') return;
    const t = this.t, r = 15 + Math.sin(t * 5) * 1.6;
    ctx.save();
    ctx.translate(m.x, m.y); ctx.rotate(t * 0.8);
    ctx.strokeStyle = 'rgba(255,225,150,.85)'; ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * TAU;
      ctx.beginPath(); ctx.arc(0, 0, r, a, a + 0.6); ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(m.x - 9, m.y); ctx.lineTo(m.x - 3, m.y);
    ctx.moveTo(m.x + 3, m.y); ctx.lineTo(m.x + 9, m.y);
    ctx.moveTo(m.x, m.y - 9); ctx.lineTo(m.x, m.y - 3);
    ctx.moveTo(m.x, m.y + 3); ctx.lineTo(m.x, m.y + 9);
    ctx.stroke();
    Sprites.draw(ctx, '#ffe196', m.x, m.y, 20, 0.25);
    if (Input.pointer === 'pad') {                    /* 手把模式：角色旁邊再畫個方向箭頭，一眼看清在朝哪打 */
      const p = Game.player, px = p ? p.x : Cam.x, py = p ? p.y : Cam.y;
      const a = Math.atan2(m.y - py, m.x - px);
      const ca = Math.cos(a), sa = Math.sin(a), r0 = 21, tip = 54;   /* 角色半徑約 13，從邊緣外一點畫起 */
      ctx.save();
      ctx.strokeStyle = 'rgba(255,225,150,.95)'; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px + ca * r0, py + sa * r0);
      ctx.lineTo(px + ca * tip, py + sa * tip);
      for (const s2 of [-1, 1]) {                     /* 箭頭 */
        ctx.moveTo(px + ca * tip, py + sa * tip);
        ctx.lineTo(px + Math.cos(a + s2 * 0.55) * (tip - 13), py + Math.sin(a + s2 * 0.55) * (tip - 13));
      }
      ctx.stroke();
      ctx.restore();
    }
  },

  texts(ctx) {
    const v = Cam.view(), T = FX.texts;
    const stroke = T.length < 34;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let font = '';
    for (let i = 0; i < T.length; i++) {
      const t = T[i];
      if (t.x < v.x0 - 60 || t.x > v.x1 + 60 || t.y < v.y0 - 40 || t.y > v.y1 + 40) continue;
      const a = clamp(t.life / t.max, 0, 1);
      const f = '800 ' + (t.size * (1 + (1 - a) * 0.18)).toFixed(1) + 'px system-ui, sans-serif';
      if (f !== font) { ctx.font = f; font = f; }
      if (stroke) {
        ctx.lineWidth = 3.6;
        ctx.strokeStyle = 'rgba(0,0,0,' + (a * 0.9) + ')';
        ctx.strokeText(t.str, t.x, t.y);
      }
      ctx.fillStyle = rgba(t.color, a);
      ctx.fillText(t.str, t.x, t.y);
    }
  },

  /* ═══════════ 螢幕效果 ═══════════ */
  screenFx(ctx) {
    const w = Cam.w, h = Cam.h;

    const p = Game.player;
    if (p && p.dashT > 0) {
      ctx.strokeStyle = 'rgba(200,225,255,.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = rand(TAU), r0 = Math.min(w, h) * rand(0.3, 0.45), r1 = r0 + rand(40, 120);
        ctx.moveTo(w / 2 + Math.cos(a) * r0, h / 2 + Math.sin(a) * r0);
        ctx.lineTo(w / 2 + Math.cos(a) * r1, h / 2 + Math.sin(a) * r1);
      }
      ctx.stroke();
    }

    if (FX.hurtFx > 0.01) {
      const a = FX.hurtFx * 0.6;
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.18, w / 2, h / 2, Math.max(w, h) * 0.62);
      g.addColorStop(0, 'rgba(255,0,40,0)');
      g.addColorStop(1, 'rgba(255,0,40,' + a.toFixed(3) + ')');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    if (p && Game.state === 'playing' && p.hp / p.maxhp < 0.28) {
      const pulse = 0.16 + Math.sin(this.t * 6) * 0.09;
      ctx.strokeStyle = 'rgba(255,45,85,' + pulse.toFixed(3) + ')';
      ctx.lineWidth = 16;
      ctx.strokeRect(0, 0, w, h);
    }
    if (FX.flash > 0.01) {
      ctx.fillStyle = 'rgba(' + FX.flashColor + ',' + (FX.flash * 0.5).toFixed(3) + ')';
      ctx.fillRect(0, 0, w, h);
    }

    /* 村莊方向指引 */
    const p2 = Game.player;
    if (p2 && !Game.inVillage()) {
      const sx = (VILLAGE.x - Cam.x) * Cam.scale + w / 2, sy = (VILLAGE.y - Cam.y) * Cam.scale + h / 2;
      if (sx < 40 || sx > w - 40 || sy < 40 || sy > h - 40) {
        const cx = clamp(sx, 52, w - 52), cy = clamp(sy, 118, h - 96);
        const ang = Math.atan2(sy - h / 2, sx - w / 2);
        ctx.save();
        ctx.translate(cx, cy);
        Sprites.draw(ctx, '#7ef0b0', 0, 0, 30, 0.5);
        ctx.save(); ctx.rotate(ang);
        ctx.fillStyle = '#7ef0b0';
        ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-7, -8); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill();
        ctx.restore();
        const dm = Math.round(dist(p2.x, p2.y, VILLAGE.x, VILLAGE.y) / 10);
        ctx.font = '700 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)';
        ctx.strokeText('村莊 ' + dm, 0, 24); ctx.fillText('村莊 ' + dm, 0, 24);
        ctx.restore();
      }
    }
    /* 頭目方向指示 */
    const b = Game.boss;
    if (b && !b.dead) {
      const sx = (b.x - Cam.x) * Cam.scale + w / 2, sy = (b.y - Cam.y) * Cam.scale + h / 2;
      if (sx < 30 || sx > w - 30 || sy < 30 || sy > h - 30) {
        const cx = clamp(sx, 46, w - 46), cy = clamp(sy, 112, h - 70);
        const ang = Math.atan2(sy - h / 2, sx - w / 2);
        ctx.save();
        ctx.translate(cx, cy); ctx.rotate(ang);
        Sprites.draw(ctx, '#ff5d73', 0, 0, 36, 0.75);
        ctx.fillStyle = '#ff8fa3';
        ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-9, -9); ctx.lineTo(-9, 9); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
  }
};

/* ═══════════ top-right minimap: village-centered radar (village always at the center) ═══════════ */
const MAP_RANGE = 2000;                       /* world half-width shown on the map */
const Minimap = {
  cv: null, ctx: null, px: 0, dpr: 1,
  init() {
    this.cv = document.getElementById('minimap');
    if (this.cv) this.ctx = this.cv.getContext('2d');
    this.resize();
  },
  resize() {
    if (!this.cv) return;
    const w = Math.max(60, this.cv.clientWidth || 140);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.cv.width = this.cv.height = Math.round(w * this.dpr);
    this.px = w;
  },
  frame() {
    const ctx = this.ctx, p = Game.player;
    if (!ctx || !p) return;
    if (typeof UI !== 'undefined' && UI.el.hud && UI.el.hud.classList.contains('hidden')) return;
    const S = this.px, c = S / 2, k = (c - 5) / MAP_RANGE;   /* world unit → map px */
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath(); ctx.arc(c, c, c - 2, 0, TAU); ctx.clip();

    /* range rings every 500 units */
    ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.lineWidth = 1;
    for (let r = 500; r <= MAP_RANGE; r += 500) { ctx.beginPath(); ctx.arc(c, c, r * k, 0, TAU); ctx.stroke(); }

    /* village ground + barrier ring (blue ok / orange weak / blinking red suppressed;
       while collapsed R sits at VILLAGE.minR = the safe core) */
    const V = VILLAGE, R = Game.villageR(), down = Game.barrierDown > 0;
    ctx.fillStyle = 'rgba(255,183,77,.16)';
    ctx.beginPath(); ctx.arc(c, c, V.r * k, 0, TAU); ctx.fill();
    const weak = Game.barrierHp < 0.55;
    ctx.strokeStyle = down ? 'rgba(255,120,110,' + (Math.sin(Render.t * 20) > 0 ? 0.8 : 0.3) + ')'
      : weak ? 'rgba(255,170,120,.85)' : 'rgba(140,215,255,.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(c, c, R * k, 0, TAU); ctx.stroke();

    /* campfire / merchant */
    ctx.fillStyle = '#ff9a3c';
    ctx.beginPath(); ctx.arc(c + (V.fire.x - V.x) * k, c + (V.fire.y - V.y) * k, 2.4, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffd06a';
    ctx.beginPath(); ctx.arc(c + (V.shop.x - V.x) * k, c + (V.shop.y - V.y) * k, 2.4, 0, TAU); ctx.fill();

    /* drops */
    for (let i = 0; i < Game.drops.length; i++) {
      const d = Game.drops[i], ox = d.x - V.x, oy = d.y - V.y;
      if (ox * ox + oy * oy > MAP_RANGE * MAP_RANGE) continue;
      ctx.fillStyle = d.kind === 'chest' ? '#ffd06a' : d.kind === 'food' ? '#7ef0b0' : '#ff9d5c';
      ctx.fillRect(c + ox * k - 1.4, c + oy * k - 1.4, 2.8, 2.8);
    }

    /* enemies: small red dots (thinned out during huge hordes) */
    const E = Game.enemies, step = E.length > 260 ? Math.ceil(E.length / 260) : 1;
    ctx.fillStyle = 'rgba(255,93,115,.85)';
    for (let i = 0; i < E.length; i += step) {
      const e = E[i];
      if (e.dead || e.boss) continue;
      const dx = e.x - V.x, dy = e.y - V.y;
      if (dx * dx + dy * dy > MAP_RANGE * MAP_RANGE) continue;
      ctx.fillRect(c + dx * k - 1, c + dy * k - 1, 2, 2);
    }

    /* boss: pulsing red dot, clamped to the rim when out of range */
    const b = Game.boss;
    if (b && !b.dead) {
      const bx = b.x - V.x, by = b.y - V.y;
      const a = Math.atan2(by, bx), rr = Math.min(Math.hypot(bx, by) * k, c - 7);
      const x = c + Math.cos(a) * rr, y = c + Math.sin(a) * rr;
      ctx.fillStyle = 'rgba(255,45,85,.35)';
      ctx.beginPath(); ctx.arc(x, y, 6.5 + Math.sin(Render.t * 7) * 1.5, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ff2d55';
      ctx.beginPath(); ctx.arc(x, y, 3.2, 0, TAU); ctx.fill();
    }

    /* player: out of range → clamp to the rim as an outward arrow */
    const pxo = p.x - V.x, pyo = p.y - V.y;
    const pa = Math.atan2(pyo, pxo), pr = Math.hypot(pxo, pyo) * k;
    if (pr <= c - 9) {
      ctx.fillStyle = 'rgba(255,243,207,.25)';
      ctx.beginPath(); ctx.arc(c + pxo * k, c + pyo * k, 6, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffd9a0';
      ctx.beginPath(); ctx.arc(c + pxo * k, c + pyo * k, 3.4, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(c + pxo * k, c + pyo * k, 1.7, 0, TAU); ctx.fill();
    } else {
      const rr = c - 8, x = c + Math.cos(pa) * rr, y = c + Math.sin(pa) * rr;
      ctx.save(); ctx.translate(x, y); ctx.rotate(pa);
      ctx.fillStyle = 'rgba(255,243,207,.25)';
      ctx.beginPath(); ctx.arc(0, 0, 6.5, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffd9a0';
      ctx.beginPath(); ctx.moveTo(6.5, 0); ctx.lineTo(-4.5, -4.6); ctx.lineTo(-4.5, 4.6); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
};
