/* render.js — Canvas 2D vector renderer with chunk cache, village cache, sprite cache, batch FX & radar */
(function (global) {
  'use strict';

  const OUTLINE = 'rgba(9,5,16,.85)';
  const PATCH = ['#170f28', '#1b1230', '#140d23', '#1f1537', '#161026', '#23183d'];
  const CHUNK_SIZE = 1024;
  const VILL_SIZE = 940;
  const VILL_HALF = VILL_SIZE / 2;

  function hash2(x, y, s) {
    let n = (x * 374761393 + y * 668265263 + (s || 0) * 1442695041) | 0;
    n = (n ^ (n >>> 13)) * 1274126177;
    n = n ^ (n >>> 16);
    return (n >>> 0) / 4294967296;
  }

  const Render = {
    canvas: null,
    ctx: null,
    radarCanvas: null,
    radarCtx: null,
    chunks: new Map(),
    sprites: Object.create(null),
    villStat: null,
    postCanvas: null,
    postW: 0,
    postH: 0,
    _clock: 0,

    init(canvas, radarCanvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.radarCanvas = radarCanvas;
      this.radarCtx = radarCanvas ? radarCanvas.getContext('2d') : null;
      this.buildVillage();
    },

    invalidate() {
      this.villStat = null;
      this.buildVillage();
    },

    /* ── 1024×1024 Ground Chunk Cache ── */
    getChunk(cx, cy) {
      const key = cx + ',' + cy;
      if (this.chunks.has(key)) return this.chunks.get(key);

      if (this.chunks.size >= 16) {
        const firstKey = this.chunks.keys().next().value;
        this.chunks.delete(firstKey);
      }

      const c = document.createElement('canvas');
      c.width = CHUNK_SIZE;
      c.height = CHUNK_SIZE;
      const g = c.getContext('2d');

      g.fillStyle = '#110a1e';
      g.fillRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);

      // 6-color tile mosaic patches
      const tile = 64;
      const cols = CHUNK_SIZE / tile;
      for (let ty = 0; ty < cols; ty++) {
        for (let tx = 0; tx < cols; tx++) {
          const wx = cx * cols + tx;
          const wy = cy * cols + ty;
          const h = hash2(wx, wy, 1);
          g.fillStyle = PATCH[Math.floor(h * PATCH.length)];
          g.fillRect(tx * tile, ty * tile, tile, tile);

          // Occasional subtle moss/stone patch
          if (hash2(wx, wy, 2) < 0.24) {
            g.fillStyle = 'rgba(42, 26, 70, 0.45)';
            g.beginPath();
            g.ellipse(
              tx * tile + hash2(wx, wy, 3) * tile,
              ty * tile + hash2(wx, wy, 4) * tile,
              10 + hash2(wx, wy, 5) * 18,
              6 + hash2(wx, wy, 6) * 12,
              hash2(wx, wy, 7) * Math.PI, 0, Math.PI * 2
            );
            g.fill();
          }
        }
      }

      // Pebbles & dry night-grass tufts
      for (let i = 0; i < 65; i++) {
        const px = hash2(cx, cy, 100 + i * 3) * CHUNK_SIZE;
        const py = hash2(cx, cy, 101 + i * 3) * CHUNK_SIZE;
        const kind = hash2(cx, cy, 102 + i * 3);
        if (kind < 0.65) {
          const pr = 2 + kind * 5;
          g.fillStyle = '#2d2044';
          g.strokeStyle = OUTLINE;
          g.lineWidth = 1.5;
          g.beginPath();
          g.ellipse(px, py, pr * 1.2, pr * 0.85, kind * 6, 0, Math.PI * 2);
          g.fill();
          g.stroke();
        } else {
          g.strokeStyle = '#332450';
          g.lineWidth = 1.8;
          g.beginPath();
          g.moveTo(px, py);
          g.lineTo(px - 4, py - 8);
          g.moveTo(px, py);
          g.lineTo(px + 3, py - 9);
          g.stroke();
        }
      }

      this.chunks.set(key, c);
      return c;
    },

    /* ── 940×940 Village Static Layer Cache (villStat) ── */
    buildVillage() {
      if (typeof document === 'undefined') return;
      const c = document.createElement('canvas');
      c.width = VILL_SIZE;
      c.height = VILL_SIZE;
      const g = c.getContext('2d');
      const cx = VILL_HALF, cy = VILL_HALF;

      // Ground earth & cobblestone plaza
      const grad = g.createRadialGradient(cx, cy, 40, cx, cy, 380);
      grad.addColorStop(0, '#2e243e');
      grad.addColorStop(0.68, '#231934');
      grad.addColorStop(1, 'rgba(23, 15, 40, 0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(cx, cy, 380, 0, Math.PI * 2);
      g.fill();

      // Cobblestones
      for (let i = 0; i < 160; i++) {
        const ang = hash2(i, 1, 77) * Math.PI * 2;
        const rad = Math.sqrt(hash2(i, 2, 77)) * 310;
        const sx = cx + Math.cos(ang) * rad;
        const sy = cy + Math.sin(ang) * rad;
        g.fillStyle = i % 2 ? '#3a2f4f' : '#312645';
        g.strokeStyle = OUTLINE;
        g.lineWidth = 1.5;
        g.beginPath();
        g.ellipse(sx, sy, 6 + (i % 5), 4 + (i % 4), ang, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }

      // Central sanctuary stone rune circle
      g.strokeStyle = 'rgba(255, 209, 102, 0.25)';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(cx, cy, VILLAGE.minR, 0, Math.PI * 2);
      g.stroke();

      // Wooden village houses (decorative, outside campfire/shop interact cores)
      this._drawHouse(g, cx - 190, cy - 140, 68, 52, '#5a3a5e');
      this._drawHouse(g, cx + 120, cy + 160, 74, 54, '#4e3458');
      this._drawHouse(g, cx - 220, cy + 150, 60, 48, '#53385c');

      // Campfire stone ring at VILLAGE.fire
      const fx = cx + VILLAGE.fire.x;
      const fy = cy + VILLAGE.fire.y;
      g.fillStyle = '#1b1224';
      g.beginPath();
      g.arc(fx, fy, 22, 0, Math.PI * 2);
      g.fill();
      for (let i = 0; i < 9; i++) {
        const a = (Math.PI * 2 * i) / 9;
        g.fillStyle = '#625673';
        g.strokeStyle = OUTLINE;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(fx + Math.cos(a) * 19, fy + Math.sin(a) * 19, 6.5, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
      // Crossed firewood logs
      g.strokeStyle = '#6b4423';
      g.lineWidth = 5;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(fx - 10, fy - 7); g.lineTo(fx + 10, fy + 7);
      g.moveTo(fx + 10, fy - 7); g.lineTo(fx - 10, fy + 7);
      g.stroke();

      // Merchant stall at VILLAGE.shop
      const sx = cx + VILLAGE.shop.x;
      const sy = cy + VILLAGE.shop.y;
      g.fillStyle = '#5c3c24';
      g.strokeStyle = OUTLINE;
      g.lineWidth = 2.5;
      g.fillRect(sx - 34, sy - 20, 68, 38);
      g.strokeRect(sx - 34, sy - 20, 68, 38);
      // Striped canopy roof
      const stripes = 6;
      const sw = 76 / stripes;
      for (let i = 0; i < stripes; i++) {
        g.fillStyle = i % 2 === 0 ? '#a8334e' : '#e6cfa3';
        g.fillRect(sx - 38 + i * sw, sy - 32, sw, 18);
      }
      g.strokeRect(sx - 38, sy - 32, 76, 18);

      // Fence ring around VILLAGE.r
      const posts = 32;
      g.strokeStyle = '#4e382e';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(cx, cy, VILLAGE.r, 0, Math.PI * 2);
      g.stroke();
      for (let i = 0; i < posts; i++) {
        const a = (Math.PI * 2 * i) / posts;
        const px = cx + Math.cos(a) * VILLAGE.r;
        const py = cy + Math.sin(a) * VILLAGE.r;
        g.fillStyle = '#7c5a44';
        g.strokeStyle = OUTLINE;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(px, py, 5.5, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }

      this.villStat = c;
    },

    _drawHouse(g, x, y, w, h, roofCol) {
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(x - w / 2 + 6, y - h / 2 + 8, w, h);

      g.fillStyle = '#382a47';
      g.strokeStyle = OUTLINE;
      g.lineWidth = 2.5;
      g.fillRect(x - w / 2, y - h / 2, w, h);
      g.strokeRect(x - w / 2, y - h / 2, w, h);

      // Roof
      g.fillStyle = roofCol;
      g.beginPath();
      g.moveTo(x - w / 2 - 5, y);
      g.lineTo(x, y - h / 2 - 14);
      g.lineTo(x + w / 2 + 5, y);
      g.lineTo(x + w / 2 + 5, y + h / 2);
      g.lineTo(x - w / 2 - 5, y + h / 2);
      g.closePath();
      g.fill();
      g.stroke();

      // Warm glowing window
      g.fillStyle = '#ffd166';
      g.fillRect(x - 10, y + 4, 20, 11);
      g.strokeRect(x - 10, y + 4, 20, 11);
    },

    /* ── Enemy Sprite Cache (keyed by type + r + color + elite) ── */
    getEnemySprite(e) {
      const rr = Math.round(e.r);
      const key = e.type + '_' + rr + '_' + e.color + '_' + (e.elite ? '1' : '0');
      if (this.sprites[key]) return this.sprites[key];

      const pad = 12;
      const size = (rr + pad) * 2;
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const g = c.getContext('2d');
      const cx = size / 2, cy = size / 2;

      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.strokeStyle = e.elite ? '#ffd166' : OUTLINE;
      g.lineWidth = e.elite ? 3.2 : 2.4;
      g.fillStyle = e.color;

      if (e.type === 'bat') {
        // Spread wings + body
        g.beginPath();
        g.moveTo(cx, cy - rr * 0.55);
        g.quadraticCurveTo(cx + rr * 0.85, cy - rr * 0.95, cx + rr * 1.2, cy - rr * 0.1);
        g.quadraticCurveTo(cx + rr * 0.65, cy + rr * 0.25, cx + rr * 0.35, cy + rr * 0.55);
        g.lineTo(cx, cy + rr * 0.35);
        g.lineTo(cx - rr * 0.35, cy + rr * 0.55);
        g.quadraticCurveTo(cx - rr * 0.65, cy + rr * 0.25, cx - rr * 1.2, cy - rr * 0.1);
        g.quadraticCurveTo(cx - rr * 0.85, cy - rr * 0.95, cx, cy - rr * 0.55);
        g.closePath();
        g.fill(); g.stroke();
        // Eyes
        g.fillStyle = '#ff4d6d';
        g.beginPath();
        g.arc(cx - 3.5, cy - 1, 2, 0, Math.PI * 2);
        g.arc(cx + 3.5, cy - 1, 2, 0, Math.PI * 2);
        g.fill();
      } else if (e.type === 'spider') {
        // 8 legs
        g.strokeStyle = e.elite ? '#ffd166' : OUTLINE;
        g.lineWidth = 2.6;
        for (let s = -1; s <= 1; s += 2) {
          for (let k = -1.5; k <= 1.5; k += 1) {
            g.beginPath();
            g.moveTo(cx, cy);
            g.lineTo(cx + s * rr * 0.85, cy + k * rr * 0.35);
            g.lineTo(cx + s * rr * 1.2, cy + k * rr * 0.55);
            g.stroke();
          }
        }
        g.fillStyle = e.color;
        g.beginPath();
        g.ellipse(cx, cy + 2, rr * 0.82, rr * 0.72, 0, 0, Math.PI * 2);
        g.fill(); g.stroke();
        g.fillStyle = '#fff2b2';
        g.beginPath();
        g.arc(cx - 3.5, cy - 3, 2, 0, Math.PI * 2);
        g.arc(cx + 3.5, cy - 3, 2, 0, Math.PI * 2);
        g.fill();
      } else if (e.type === 'shooter') {
        // Hooded witch triangle + hat
        g.beginPath();
        g.moveTo(cx, cy - rr * 1.15);
        g.lineTo(cx + rr * 0.85, cy + rr * 0.85);
        g.lineTo(cx - rr * 0.85, cy + rr * 0.85);
        g.closePath();
        g.fill(); g.stroke();
        // Glowing arcane eyes
        g.fillStyle = '#e0fbff';
        g.beginPath();
        g.arc(cx - 3.5, cy, 2.2, 0, Math.PI * 2);
        g.arc(cx + 3.5, cy, 2.2, 0, Math.PI * 2);
        g.fill();
      } else if (e.type === 'splitter' || e.type === 'mite') {
        // Toxic slime blob
        g.beginPath();
        g.moveTo(cx - rr * 0.95, cy + rr * 0.45);
        g.quadraticCurveTo(cx - rr, cy - rr * 0.9, cx, cy - rr * 0.95);
        g.quadraticCurveTo(cx + rr, cy - rr * 0.9, cx + rr * 0.95, cy + rr * 0.45);
        g.quadraticCurveTo(cx, cy + rr * 0.9, cx - rr * 0.95, cy + rr * 0.45);
        g.closePath();
        g.fill(); g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.32)';
        g.beginPath();
        g.arc(cx - rr * 0.3, cy - rr * 0.35, rr * 0.22, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#12081e';
        g.beginPath();
        g.arc(cx - rr * 0.25, cy, 2.2, 0, Math.PI * 2);
        g.arc(cx + rr * 0.25, cy, 2.2, 0, Math.PI * 2);
        g.fill();
      } else if (e.type === 'brute') {
        // Bulky horned juggernaut
        g.beginPath();
        g.roundRect(cx - rr * 0.9, cy - rr * 0.85, rr * 1.8, rr * 1.7, 9);
        g.fill(); g.stroke();
        // Horns
        g.fillStyle = '#efe3c8';
        g.beginPath();
        g.moveTo(cx - rr * 0.65, cy - rr * 0.8);
        g.lineTo(cx - rr * 0.95, cy - rr * 1.25);
        g.lineTo(cx - rr * 0.25, cy - rr * 0.85);
        g.moveTo(cx + rr * 0.65, cy - rr * 0.8);
        g.lineTo(cx + rr * 0.95, cy - rr * 1.25);
        g.lineTo(cx + rr * 0.25, cy - rr * 0.85);
        g.fill(); g.stroke();
        g.fillStyle = '#ffd166';
        g.fillRect(cx - 7, cy - 4, 5, 4);
        g.fillRect(cx + 2, cy - 4, 5, 4);
      } else if (e.type === 'wraith') {
        // Spectral ghost cloak
        g.beginPath();
        g.arc(cx, cy - rr * 0.25, rr * 0.78, Math.PI, 0);
        g.lineTo(cx + rr * 0.85, cy + rr * 0.85);
        g.lineTo(cx + rr * 0.3, cy + rr * 0.5);
        g.lineTo(cx, cy + rr * 0.95);
        g.lineTo(cx - rr * 0.3, cy + rr * 0.5);
        g.lineTo(cx - rr * 0.85, cy + rr * 0.85);
        g.closePath();
        g.fill(); g.stroke();
        g.fillStyle = '#fff';
        g.beginPath();
        g.arc(cx - 4, cy - 3, 2.5, 0, Math.PI * 2);
        g.arc(cx + 4, cy - 3, 2.5, 0, Math.PI * 2);
        g.fill();
      } else if (e.type === 'knight') {
        // Heavy armored fallen knight
        g.beginPath();
        g.moveTo(cx - rr * 0.85, cy - rr * 0.55);
        g.lineTo(cx, cy - rr * 1.05);
        g.lineTo(cx + rr * 0.85, cy - rr * 0.55);
        g.lineTo(cx + rr * 0.95, cy + rr * 0.75);
        g.lineTo(cx - rr * 0.95, cy + rr * 0.75);
        g.closePath();
        g.fill(); g.stroke();
        // Visor slit
        g.fillStyle = '#12081e';
        g.fillRect(cx - rr * 0.55, cy - 5, rr * 1.1, 7);
        g.fillStyle = '#ff4d6d';
        g.fillRect(cx - rr * 0.35, cy - 3, rr * 0.7, 3);
      } else {
        // Zombie / default
        g.beginPath();
        g.arc(cx, cy, rr * 0.9, 0, Math.PI * 2);
        g.fill(); g.stroke();
        g.fillStyle = '#d8f3dc';
        g.beginPath();
        g.arc(cx - 4, cy - 2, 2.5, 0, Math.PI * 2);
        g.arc(cx + 4, cy - 2, 2.5, 0, Math.PI * 2);
        g.fill();
      }

      this.sprites[key] = c;
      return c;
    },

    /* ── Screen-Space Post-Processing Cache (Night Mist + Vignette) ── */
    ensurePost(w, h) {
      if (this.postCanvas && this.postW === w && this.postH === h) return;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      const cx = w * 0.5, cy = h * 0.5;
      const maxR = Math.hypot(cx, cy);
      const vg = g.createRadialGradient(cx, cy, maxR * 0.42, cx, cy, maxR);
      vg.addColorStop(0, 'rgba(18, 10, 36, 0)');
      vg.addColorStop(0.72, 'rgba(14, 7, 28, 0.24)');
      vg.addColorStop(1, 'rgba(6, 2, 14, 0.68)');
      g.fillStyle = vg;
      g.fillRect(0, 0, w, h);
      this.postCanvas = c;
      this.postW = w;
      this.postH = h;
    },

    /* ── Main Render Entry ── */
    draw(dt) {
      const ctx = this.ctx;
      if (!ctx) return;
      this._clock += dt || 0.016;

      const w = Cam.bufW, h = Cam.bufH;
      const dprScaleX = w / Cam.cssW;
      const dprScaleY = h / Cam.cssH;

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#110a1e';
      ctx.fillRect(0, 0, w, h);

      // World transform
      const worldScaleX = Cam.zoom * dprScaleX;
      const worldScaleY = Cam.zoom * dprScaleY;
      ctx.translate(w * 0.5, h * 0.5);
      ctx.scale(worldScaleX, worldScaleY);
      ctx.translate(-(Cam.x + Cam.shakeX), -(Cam.y + Cam.shakeY));

      const minX = Cam.x - Cam.halfW - 120;
      const maxX = Cam.x + Cam.halfW + 120;
      const minY = Cam.y - Cam.halfH - 120;
      const maxY = Cam.y + Cam.halfH + 120;

      // 1. Ground chunks
      const cMinX = Math.floor(minX / CHUNK_SIZE);
      const cMaxX = Math.floor(maxX / CHUNK_SIZE);
      const cMinY = Math.floor(minY / CHUNK_SIZE);
      const cMaxY = Math.floor(maxY / CHUNK_SIZE);
      for (let cy = cMinY; cy <= cMaxY; cy++) {
        for (let cx = cMinX; cx <= cMaxX; cx++) {
          ctx.drawImage(this.getChunk(cx, cy), cx * CHUNK_SIZE, cy * CHUNK_SIZE);
        }
      }

      // 2. Village static cache + dynamic props & barrier
      this._drawVillage(ctx);

      // 3. Blood decals (batched by color)
      this._drawBatchedDecals(ctx, minX, maxX, minY, maxY);

      // 4. Pickups
      this._drawPickups(ctx, minX, maxX, minY, maxY);

      // 5. Player auras (garlic / sanctum)
      if (Game.player) this._drawAuras(ctx);

      // 6. Enemies & Bosses (+ unified hit-flash lighter pass)
      this._drawEnemies(ctx, minX, maxX, minY, maxY);

      // 7. Player
      if (Game.player) this._drawPlayer(ctx);

      // 8. Projectiles & Enemy Bullets
      this._drawProjectiles(ctx);
      this._drawEnemyBullets(ctx);

      // 9. FX: rings, lightning bolts, batched particles, floating text
      this._drawFX(ctx, minX, maxX, minY, maxY);

      ctx.restore();

      // 10. Screen-space post-processing (mist + vignette)
      this.ensurePost(w, h);
      ctx.drawImage(this.postCanvas, 0, 0);

      // 11. Screen-space overlays (aim crosshair & touch joystick)
      if (Game.state === 'playing' && Game.player) {
        ctx.save();
        ctx.scale(dprScaleX, dprScaleY);
        this._drawCrosshair(ctx);
        this._drawTouchJoy(ctx);
        ctx.restore();
      }

      // 12. Village radar
      if (Game.state !== 'menu' && Game.player) {
        this.drawRadar();
      }
    },

    _drawVillage(ctx) {
      if (this.villStat) {
        ctx.drawImage(this.villStat, VILLAGE.x - VILL_HALF, VILLAGE.y - VILL_HALF);
      }

      const t = this._clock;
      const fx = VILLAGE.fire.x, fy = VILLAGE.fire.y;
      // Campfire dynamic glow & flickering flame
      const pulse = 1 + Math.sin(t * 11) * 0.1;
      Glow.draw(ctx, fx, fy, 74 * pulse, '#ff9e43', 0.48);
      ctx.fillStyle = '#ff6d00';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(fx - 10, fy + 4);
      ctx.quadraticCurveTo(fx - 12, fy - 14 * pulse, fx + Math.sin(t * 15) * 3, fy - 20 * pulse);
      ctx.quadraticCurveTo(fx + 12, fy - 14 * pulse, fx + 10, fy + 4);
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(fx, fy - 2, 5.5 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Merchant NPC bobbing behind stall
      const sx = VILLAGE.shop.x, sy = VILLAGE.shop.y;
      const bob = Math.sin(t * 4) * 2;
      Glow.draw(ctx, sx, sy - 6, 46, '#ffd166', 0.28);
      ctx.fillStyle = '#7b4bb7';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy + 4 + bob, 11, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(sx - 3, sy + 2 + bob, 1.8, 0, Math.PI * 2);
      ctx.arc(sx + 3, sy + 2 + bob, 1.8, 0, Math.PI * 2);
      ctx.fill();

      // Golden dashed absolute safe zone circle (minR = 120)
      ctx.save();
      ctx.strokeStyle = Game.isBarrierActive() ? 'rgba(255, 209, 102, 0.5)' : 'rgba(255, 209, 102, 0.92)';
      ctx.lineWidth = Game.isBarrierActive() ? 2.5 : 3.5;
      ctx.setLineDash([12, 8]);
      ctx.lineDashOffset = -t * 22;
      ctx.beginPath();
      ctx.arc(VILLAGE.x, VILLAGE.y, VILLAGE.minR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Outer magic barrier ring
      const vr = Game.villageR();
      if (Game.isBarrierActive()) {
        const hp = Game.barrierHp;
        const col = hp > 0.4 ? 'rgba(111, 231, 255, 0.72)' : 'rgba(255, 140, 66, 0.85)';
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = 4 + Math.sin(t * 5) * 1.2;
        ctx.beginPath();
        ctx.arc(VILLAGE.x, VILLAGE.y, vr, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(199, 125, 255, 0.22)';
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.arc(VILLAGE.x, VILLAGE.y, vr, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else {
        // Broken / suppressed barrier faint red dashed ring
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 77, 109, 0.42)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 14]);
        ctx.beginPath();
        ctx.arc(VILLAGE.x, VILLAGE.y, vr, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // World-space interact labels when near
      if (Game.player && Game.state === 'playing') {
        const near = Game.getNearbyInteract();
        ctx.font = '700 13px sans-serif';
        ctx.textAlign = 'center';
        if (near === 'fire') {
          this._drawLabel(ctx, fx, fy - 34, '[E] 營火休息 (+35% HP)', '#ffd166');
        } else if (near === 'shop') {
          this._drawLabel(ctx, sx, sy - 42, '[E] 村莊商店', '#ffd166');
        }
      }
    },

    _drawLabel(ctx, x, y, text, color) {
      const w = ctx.measureText(text).width + 16;
      ctx.fillStyle = 'rgba(14, 9, 26, 0.82)';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - 14, w, 22, 7);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillText(text, x, y + 1);
    },

    _drawBatchedDecals(ctx, minX, maxX, minY, maxY) {
      if (!FX.decals.length) return;
      const groups = Object.create(null);
      for (let i = 0; i < FX.decals.length; i++) {
        const d = FX.decals[i];
        if (d.x < minX || d.x > maxX || d.y < minY || d.y > maxY) continue;
        (groups[d.color] || (groups[d.color] = [])).push(d);
      }
      ctx.save();
      ctx.globalAlpha = 0.45;
      for (const col in groups) {
        ctx.fillStyle = col;
        ctx.beginPath();
        const list = groups[col];
        for (let i = 0; i < list.length; i++) {
          const d = list[i];
          ctx.moveTo(d.x + d.r, d.y);
          ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      ctx.restore();
    },

    _drawPickups(ctx, minX, maxX, minY, maxY) {
      const t = this._clock;
      for (let i = 0; i < Game.pickups.length; i++) {
        const pk = Game.pickups[i];
        if (pk.x < minX || pk.x > maxX || pk.y < minY || pk.y > maxY) continue;
        const bob = Math.sin(t * 5 + pk.t) * 2.2;
        const x = pk.x, y = pk.y + bob;

        if (pk.kind === 'xp') {
          // 4-tier gem color (blue, green, purple, pink)
          let col = '#5bc0ff', r = 6;
          if (pk.val > 25) { col = '#ff7ac6'; r = 9; }
          else if (pk.val > 8) { col = '#b97aff'; r = 8; }
          else if (pk.val > 3) { col = '#6ee787'; r = 7; }

          Glow.draw(ctx, x, y, r * 2.1, col, 0.32);
          ctx.fillStyle = col;
          ctx.strokeStyle = OUTLINE;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(x, y - r);
          ctx.lineTo(x + r * 0.72, y);
          ctx.lineTo(x, y + r);
          ctx.lineTo(x - r * 0.72, y);
          ctx.closePath();
          ctx.fill(); ctx.stroke();
          // Facet highlight
          ctx.fillStyle = 'rgba(255,255,255,0.45)';
          ctx.beginPath();
          ctx.moveTo(x, y - r * 0.75);
          ctx.lineTo(x + r * 0.35, y - r * 0.1);
          ctx.lineTo(x, y + r * 0.1);
          ctx.lineTo(x - r * 0.35, y - r * 0.1);
          ctx.closePath();
          ctx.fill();
        } else if (pk.kind === 'coin') {
          // Square-hole gold coin with horizontal spin squeeze
          const sx = Math.max(0.22, Math.abs(Math.cos(t * 5.2 + pk.t)));
          Glow.draw(ctx, x, y, 14, '#ffd166', 0.3);
          ctx.save();
          ctx.translate(x, y);
          ctx.scale(sx, 1);
          ctx.fillStyle = '#ffd166';
          ctx.strokeStyle = OUTLINE;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#241436';
          ctx.fillRect(-2.4, -2.4, 4.8, 4.8);
          ctx.restore();
        } else if (pk.kind === 'meat') {
          Glow.draw(ctx, x, y, 20, '#ff8a65', 0.35);
          ctx.fillStyle = '#f5e6cc';
          ctx.strokeStyle = OUTLINE;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(x - 11, y - 3, 22, 6, 3);
          ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#c85a32';
          ctx.beginPath();
          ctx.ellipse(x, y, 8.5, 6.5, 0, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke();
        } else if (pk.kind === 'bomb') {
          Glow.draw(ctx, x, y, 24, '#fff3c4', 0.55);
          ctx.fillStyle = '#ffd166';
          ctx.strokeStyle = OUTLINE;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(x, y, 9, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.beginPath();
          ctx.arc(x - 2, y - 2, 3, 0, Math.PI * 2);
          ctx.fill();
        } else if (pk.kind === 'chest') {
          Glow.draw(ctx, x, y, 36, '#ffd166', 0.6);
          ctx.fillStyle = '#9c5a2b';
          ctx.strokeStyle = OUTLINE;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.roundRect(x - 13, y - 10, 26, 20, 4);
          ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#ffd166';
          ctx.fillRect(x - 13, y - 2, 26, 4);
          ctx.fillRect(x - 3, y - 4, 6, 8);
          ctx.strokeRect(x - 3, y - 4, 6, 8);
        }
      }
    },

    _drawAuras(ctx) {
      const p = Game.player;
      for (let i = 0; i < Game.weapons.length; i++) {
        const w = Game.weapons[i];
        if (w.id !== 'garlic' && w.id !== 'sanctum') continue;
        const s = Game.weaponStats(w);
        const rad = w.auraR || (s.radius * s.area);
        const isSanctum = w.id === 'sanctum';
        ctx.save();
        const grad = ctx.createRadialGradient(p.x, p.y, rad * 0.25, p.x, p.y, rad);
        grad.addColorStop(0, isSanctum ? 'rgba(255, 243, 196, 0.06)' : 'rgba(255, 233, 176, 0.04)');
        grad.addColorStop(1, isSanctum ? 'rgba(255, 243, 196, 0.24)' : 'rgba(255, 233, 176, 0.16)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = isSanctum ? 'rgba(255, 243, 196, 0.65)' : 'rgba(255, 233, 176, 0.45)';
        ctx.lineWidth = isSanctum ? 3 : 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad + w.auraPulse * 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    },

    _drawEnemies(ctx, minX, maxX, minY, maxY) {
      const flashes = [];
      for (let i = 0; i < Game.enemies.length; i++) {
        const e = Game.enemies[i];
        if (e.dead) continue;
        if (e.x + e.r < minX || e.x - e.r > maxX || e.y + e.r < minY || e.y - e.r > maxY) continue;

        if (e.boss) {
          this.drawBoss(ctx, e);
          if (e.flash > 0) flashes.push(e);
          continue;
        }

        // Shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.beginPath();
        ctx.ellipse(e.x, e.y + e.r * 0.72, e.r * 0.75, e.r * 0.35, 0, 0, Math.PI * 2);
        ctx.fill();

        if (e.elite) {
          Glow.draw(ctx, e.x, e.y, e.r * 1.9, '#ffd166', 0.35);
        }

        const spr = this.getEnemySprite(e);
        const breathe = Math.sin(e.t * 8 + e.seed) * 0.08;
        const sx = (e.vx < -5 ? -1 : 1) * (1 + breathe);
        const sy = 1 - breathe;

        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.scale(sx, sy);
        ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
        ctx.restore();

        if (e.flash > 0) flashes.push(e);
      }

      // Unified lighter hit-flash pass
      if (flashes.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
        ctx.beginPath();
        for (let i = 0; i < flashes.length; i++) {
          const e = flashes[i];
          ctx.moveTo(e.x + e.r, e.y);
          ctx.arc(e.x, e.y, e.r * 0.95, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.restore();
      }
    },

    drawBoss(ctx, e) {
      const t = this._clock;
      const pulse = 1 + Math.sin(t * 5) * 0.06;

      // Aura glow
      Glow.draw(ctx, e.x, e.y, e.r * 2.4 * pulse, e.telegraph > 0 ? '#ff2a4b' : e.color, 0.5);

      // Charge telegraph ring
      if (e.telegraph > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 42, 75, 0.9)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r + 14 + Math.sin(t * 30) * 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Ground shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.beginPath();
      ctx.ellipse(e.x, e.y + e.r * 0.85, e.r * 0.95, e.r * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();

      // Main vector boss silhouette
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.scale(pulse, 2 - pulse);
      ctx.fillStyle = e.telegraph > 0 && Math.floor(t * 20) % 2 === 0 ? '#ff4d6d' : e.color;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 4;

      ctx.beginPath();
      const spikes = 8 + (e.bossIdx % 5) * 2;
      for (let i = 0; i < spikes * 2; i++) {
        const ang = (Math.PI * 2 * i) / (spikes * 2) + t * 0.5;
        const rad = i % 2 === 0 ? e.r * 1.08 : e.r * 0.78;
        const px = Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      // Inner core & glowing eyes
      ctx.fillStyle = 'rgba(18, 6, 26, 0.75)';
      ctx.beginPath();
      ctx.arc(0, 0, e.r * 0.55, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();

      ctx.fillStyle = '#fff3b0';
      ctx.beginPath();
      ctx.arc(-e.r * 0.22, -e.r * 0.08, e.r * 0.14, 0, Math.PI * 2);
      ctx.arc(e.r * 0.22, -e.r * 0.08, e.r * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    },

    _drawPlayer(ctx) {
      const p = Game.player;
      const cid = Game.char.id;

      // Dash afterimage trail
      for (let i = 0; i < p.trail.length; i++) {
        const tr = p.trail[i];
        ctx.save();
        ctx.globalAlpha = (tr.life / 0.22) * 0.45;
        ctx.fillStyle = '#9be8ff';
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + p.r * 0.85, p.r * 0.9, p.r * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();

      // Invulnerability blink
      if (p.invuln > 0 && Math.floor(this._clock * 22) % 2 === 0) {
        ctx.save();
        ctx.globalAlpha = 0.45;
      } else {
        ctx.save();
      }

      const bob = Math.sin(p.walkT) * 2.2;
      const flip = Math.cos(p.aim) < 0 ? -1 : 1;
      ctx.translate(p.x, p.y + bob);
      ctx.scale(flip, 1);

      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.6;

      if (cid === 'knight') {
        // Knight: silver-blue armor + golden crest + shield
        ctx.fillStyle = '#8fa8d8';
        ctx.beginPath();
        ctx.arc(0, 0, p.r, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        // Shield
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.roundRect(6, -8, 10, 17, 4);
        ctx.fill(); ctx.stroke();
        // Visor
        ctx.fillStyle = '#181028';
        ctx.fillRect(-5, -4, 12, 4);
      } else if (cid === 'mage') {
        // Mage: violet robe + pointed wizard hat
        ctx.fillStyle = '#7b52c9';
        ctx.beginPath();
        ctx.arc(0, 2, p.r * 0.92, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#4c2a91';
        ctx.beginPath();
        ctx.moveTo(-14, -4);
        ctx.lineTo(0, -22);
        ctx.lineTo(14, -4);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#9be8ff';
        ctx.beginPath();
        ctx.arc(4, 0, 2.6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Hunter: crimson scarf + dark trench + wide-brim hat
        ctx.fillStyle = '#3c2b56';
        ctx.beginPath();
        ctx.arc(0, 1, p.r * 0.95, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        // Scarf
        ctx.fillStyle = '#e63946';
        ctx.fillRect(-12, 2, 22, 5);
        ctx.strokeRect(-12, 2, 22, 5);
        // Wide-brim hat
        ctx.fillStyle = '#221536';
        ctx.beginPath();
        ctx.ellipse(0, -8, 16, 5, 0, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -11, 8, Math.PI, 0);
        ctx.fill(); ctx.stroke();
        // Glowing eye
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.arc(5, -2, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    },

    _drawProjectiles(ctx) {
      for (let i = 0; i < Game.projs.length; i++) {
        const pr = Game.projs[i];
        if (pr.delay > 0) continue;

        if (pr.kind === 'slash') {
          const frac = clamp(pr.life / pr.maxLife, 0, 1);
          ctx.save();
          ctx.translate(pr.x, pr.y);
          ctx.rotate(pr.ang);
          ctx.globalAlpha = 0.25 + frac * 0.75;
          ctx.fillStyle = pr.color;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(0, -pr.thick * 0.22);
          ctx.quadraticCurveTo(pr.len * 0.65, -pr.thick * 0.68, pr.len, 0);
          ctx.quadraticCurveTo(pr.len * 0.65, pr.thick * 0.68, 0, pr.thick * 0.22);
          ctx.quadraticCurveTo(pr.len * 0.35, 0, 0, -pr.thick * 0.22);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        } else if (pr.kind === 'knife') {
          Glow.draw(ctx, pr.x, pr.y, pr.r * 2.3, pr.color, 0.35);
          ctx.save();
          ctx.translate(pr.x, pr.y);
          ctx.rotate(pr.rot);
          ctx.fillStyle = pr.color;
          ctx.strokeStyle = OUTLINE;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(14, 0);
          ctx.lineTo(-4, -5);
          ctx.lineTo(-10, 0);
          ctx.lineTo(-4, 5);
          ctx.closePath();
          ctx.fill(); ctx.stroke();
          ctx.restore();
        } else if (pr.kind === 'bolt') {
          Glow.draw(ctx, pr.x, pr.y, pr.r * 2.8, pr.color, 0.55);
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = pr.color;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(pr.x, pr.y, pr.r * 0.72, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke();
        } else if (pr.kind === 'axe') {
          Glow.draw(ctx, pr.x, pr.y, pr.r * 1.5, pr.color, 0.35);
          ctx.save();
          ctx.translate(pr.x, pr.y);
          ctx.rotate(pr.rot);
          ctx.strokeStyle = OUTLINE;
          ctx.lineWidth = 2.5;
          // Handle
          ctx.fillStyle = '#7c5234';
          ctx.fillRect(-3, -pr.r * 0.8, 6, pr.r * 1.6);
          ctx.strokeRect(-3, -pr.r * 0.8, 6, pr.r * 1.6);
          // Double axe blades
          ctx.fillStyle = pr.color;
          ctx.beginPath();
          ctx.arc(4, 0, pr.r * 0.85, -Math.PI * 0.42, Math.PI * 0.42);
          ctx.closePath();
          ctx.fill(); ctx.stroke();
          ctx.beginPath();
          ctx.arc(-4, 0, pr.r * 0.85, Math.PI * 0.58, Math.PI * 1.42);
          ctx.closePath();
          ctx.fill(); ctx.stroke();
          ctx.restore();
        }
      }
    },

    _drawEnemyBullets(ctx) {
      for (let i = 0; i < Game.eBullets.length; i++) {
        const b = Game.eBullets[i];
        Glow.draw(ctx, b.x, b.y, b.r * 3.0, b.color, 0.65);
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r * 0.8, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      }
    },

    _drawFX(ctx, minX, maxX, minY, maxY) {
      // Shockwave rings
      for (let i = 0; i < FX.rings.length; i++) {
        const rg = FX.rings[i];
        const frac = 1 - rg.life / rg.maxLife;
        ctx.save();
        ctx.globalAlpha = (1 - frac) * 0.85;
        ctx.strokeStyle = rg.color;
        ctx.lineWidth = rg.width * (1 - frac * 0.6);
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, rg.r * (0.2 + frac * 0.8), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Lightning bolts
      for (let i = 0; i < FX.bolts.length; i++) {
        const bl = FX.bolts[i];
        const alpha = clamp(bl.life / bl.maxLife, 0, 1);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = bl.color;
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let j = 0; j < bl.pts.length; j++) {
          const pt = bl.pts[j];
          if (j === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      // Batched particles by color
      if (FX.particles.length > 0) {
        const groups = Object.create(null);
        for (let i = 0; i < FX.particles.length; i++) {
          const pt = FX.particles[i];
          if (pt.x < minX || pt.x > maxX || pt.y < minY || pt.y > maxY) continue;
          (groups[pt.color] || (groups[pt.color] = [])).push(pt);
        }
        for (const col in groups) {
          const list = groups[col];
          ctx.fillStyle = col;
          ctx.beginPath();
          for (let i = 0; i < list.length; i++) {
            const pt = list[i];
            const rad = pt.r * clamp(pt.life / pt.maxLife, 0.2, 1);
            ctx.moveTo(pt.x + rad, pt.y);
            ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
          }
          ctx.fill();
        }
      }

      // Floating damage/heal text
      ctx.textAlign = 'center';
      for (let i = 0; i < FX.texts.length; i++) {
        const tx = FX.texts[i];
        ctx.save();
        ctx.globalAlpha = clamp(tx.life / (tx.maxLife * 0.5), 0, 1);
        ctx.font = '800 ' + tx.size + 'px sans-serif';
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 3.5;
        ctx.strokeText(tx.txt, tx.x, tx.y);
        ctx.fillStyle = tx.color;
        ctx.fillText(tx.txt, tx.x, tx.y);
        ctx.restore();
      }
    },

    _drawCrosshair(ctx) {
      let sx = 0, sy = 0;
      if (Pad.aimActive) {
        const p = Game.player;
        const scr = Cam.worldToScreen(
          p.x + Math.cos(Pad.aimAngle) * 140,
          p.y + Math.sin(Pad.aimAngle) * 140
        );
        sx = scr.x; sy = scr.y;
      } else if (Input.mouseActive && !Input.isTouchOnly) {
        sx = Input.mx; sy = Input.my;
      } else {
        return;
      }

      ctx.save();
      ctx.translate(sx, sy);
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.moveTo(-15, 0); ctx.lineTo(-6, 0);
      ctx.moveTo(6, 0); ctx.lineTo(15, 0);
      ctx.moveTo(0, -15); ctx.lineTo(0, -6);
      ctx.moveTo(0, 6); ctx.lineTo(0, 15);
      ctx.stroke();
      ctx.restore();
    },

    _drawTouchJoy(ctx) {
      const j = Input.joy;
      if (!j.active) return;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.fillStyle = 'rgba(168, 130, 255, 0.12)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(j.ox, j.oy, 54, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();

      ctx.fillStyle = 'rgba(255, 209, 102, 0.7)';
      ctx.beginPath();
      ctx.arc(j.x, j.y, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    },

    /* ── Circular Village Radar (centered on village, radius 2000) ── */
    drawRadar() {
      const g = this.radarCtx;
      if (!g) return;
      const W = this.radarCanvas.width;
      const H = this.radarCanvas.height;
      const cx = W / 2, cy = H / 2;
      const R = W * 0.46;
      const RANGE = 2000;
      const scale = R / RANGE;

      g.clearRect(0, 0, W, H);
      g.save();
      g.beginPath();
      g.arc(cx, cy, R, 0, Math.PI * 2);
      g.clip();

      // Background + concentric rings
      g.fillStyle = 'rgba(12, 7, 24, 0.9)';
      g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(168, 130, 255, 0.16)';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(cx, cy, R * 0.5, 0, Math.PI * 2);
      g.stroke();

      // Village barrier ring & golden safe zone
      g.strokeStyle = Game.isBarrierActive() ? 'rgba(111, 231, 255, 0.7)' : 'rgba(255, 77, 109, 0.5)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(cx, cy, Math.max(3, Game.villageR() * scale), 0, Math.PI * 2);
      g.stroke();

      g.fillStyle = 'rgba(255, 209, 102, 0.2)';
      g.beginPath();
      g.arc(cx, cy, Math.max(2, VILLAGE.minR * scale), 0, Math.PI * 2);
      g.fill();

      // Campfire & Merchant orange dots
      g.fillStyle = '#ff9e43';
      g.beginPath();
      g.arc(cx + VILLAGE.fire.x * scale, cy + VILLAGE.fire.y * scale, 2.8, 0, Math.PI * 2);
      g.arc(cx + VILLAGE.shop.x * scale, cy + VILLAGE.shop.y * scale, 2.8, 0, Math.PI * 2);
      g.fill();

      // Regular enemies (red dots)
      g.fillStyle = 'rgba(255, 77, 109, 0.78)';
      g.beginPath();
      for (let i = 0; i < Game.enemies.length; i++) {
        const e = Game.enemies[i];
        if (e.dead || e.boss) continue;
        const dx = e.x - VILLAGE.x, dy = e.y - VILLAGE.y;
        if (dx * dx + dy * dy > RANGE * RANGE) continue;
        const rx = cx + dx * scale, ry = cy + dy * scale;
        g.moveTo(rx + 1.6, ry);
        g.arc(rx, ry, 1.6, 0, Math.PI * 2);
      }
      g.fill();

      // Active boss (pulsing large red dot)
      if (Game.activeBoss && !Game.activeBoss.dead) {
        const b = Game.activeBoss;
        let bx = (b.x - VILLAGE.x) * scale;
        let by = (b.y - VILLAGE.y) * scale;
        const bd = Math.hypot(bx, by);
        if (bd > R - 5) { bx = (bx / bd) * (R - 5); by = (by / bd) * (R - 5); }
        const pulse = 4.2 + Math.sin(this._clock * 10) * 1.4;
        g.fillStyle = '#ff2a4b';
        g.beginPath();
        g.arc(cx + bx, cy + by, pulse, 0, Math.PI * 2);
        g.fill();
      }

      // Player dot (or outward arrow on edge if > 2000 from village)
      const p = Game.player;
      const pdx = p.x - VILLAGE.x, pdy = p.y - VILLAGE.y;
      const pdist = Math.hypot(pdx, pdy);
      if (pdist <= RANGE) {
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(cx + pdx * scale, cy + pdy * scale, 3.2, 0, Math.PI * 2);
        g.fill();
      } else {
        const ang = Math.atan2(pdy, pdx);
        const ax = cx + Math.cos(ang) * (R - 6);
        const ay = cy + Math.sin(ang) * (R - 6);
        g.save();
        g.translate(ax, ay);
        g.rotate(ang);
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.moveTo(5, 0);
        g.lineTo(-4, -3.5);
        g.lineTo(-2, 0);
        g.lineTo(-4, 3.5);
        g.closePath();
        g.fill();
        g.restore();
      }

      g.restore();
    }
  };

  global.Render = Render;
})(typeof window !== 'undefined' ? window : globalThis);
