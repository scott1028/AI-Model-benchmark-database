# 重做提示詞 — 永夜倖存者（Nightfall Survivors）

這份文件是**一份完整提示詞**。把下方「PROMPT 開始／結束」之間的內容整份貼給一個會寫程式的 AI agent，它應該能從零重建出功能一模一樣的遊戲。

規格由目前 repo 反推——這是**純向量繪製版**：程式碼裡沒有任何 Blender/圖檔整合，全部畫面用 Canvas 向量畫出、音效 WebAudio 合成，零外部檔案。§10 是**選用附錄**（素材層），由先前一次成功的 Blender MCP 整合經驗整理而成，不屬於基底驗收範圍；該附錄只給契約與目標，實作細節允許 agent 自行推論。

---

═══ PROMPT 開始 ═══

## 1. 你的任務

你是一名資深前端遊戲工程師。請從零實作一款純前端的「吸血鬼倖存者」like 生存割草遊戲《永夜倖存者 Nightfall Survivors》：玩家只用走位，武器自動開火，撐過 15 分鐘獲勝。地圖中央有一座帶結界的村莊安全區（營火回血、商人購物），每 3 分鐘一隻頭目。

交付內容（檔案結構固定）：

```text
app/
├── index.html        頁面結構與全部 CSS（HUD、選單、卡片樣式）
├── README.md         快速上手（約 100 行內）
├── docs/guide.md     完整數值指南（詞彙表開頭）
└── js/
    ├── core.js       工具函式、鍵盤/滑鼠/觸控/手把輸入、WebAudio 音效、攝影機（含自動解析度）、粒子、空間網格、發光貼圖
    ├── content.js    敵人、頭目、武器、被動、角色、村莊、商店與裝備、難度曲線 —— 全部平衡參數
    ├── game.js       遊戲狀態機、更新迴圈、碰撞、傷害與死亡、村莊／結界／商店、升級選卡
    ├── render.js     Canvas 2D 向量繪製（區塊快取、角色、敵人、彈道、特效、後處理）
    └── main.js       DOM/HUD 更新、選單與商店流程、requestAnimationFrame 主迴圈
```

## 2. 硬性技術限制（違反任何一條即不合格）

- 不用框架、不用建置工具、**不用 ES module**、不連網、不抓 CDN。`index.html` 用 `file://` 直接開就能玩。
- 腳本載入順序固定：`core → content → game → render → main`，各檔以全域物件溝通：`Game`、`Render`、`UI`、`Input`、`Pad`、`Cam`、`FX`、`Sound`。
- `localStorage` 只准用兩個鍵：`nightfall_best_v1`（最佳紀錄 JSON）、`nightfall_muted`（`'1'`＝靜音）。
- 音效全部 WebAudio 即時合成，**不得有音訊檔**。瀏覽器要求互動後才發聲——按「開始狩獵」時解鎖。
- 基底遊戲**零外部檔案**：不讀圖檔、不抓任何資源。（若自願實作 §10 附錄素材層，才准選用具備回退機制的 `assets/*.png`。）
- 目標 60 FPS；卡頓時只准降取樣解析度，**不准減少遊戲內容**。

## 3. 遊戲迴圈與狀態機

```text
menu ──開始狩獵──► playing ──經驗湊滿──► levelup（選 1 張卡）──┐
                 ▲ │                                          │
                 │ ├──靠近商人按 E──► shop ──關閉──┐           │
                 │ ├──P/Esc──► pause ──繼續/重來──┤           │
                 │ └──────────── 升級後回到 playing ◄──────────┘
playing ──HP=0 且無復活──► gameover（結算）──再戰一場──► playing
playing ──時間到 15:00──► victory（結算）──繼續無盡挑戰──► playing(endless)
```

一局的時間軸：

```text
時間 →  0:00      3:00      6:00   9:00   12:00   15:00 ──► 無盡
        │         │         │      │      │       │
     開局緩衝   頭目 1    頭目 2  頭目 3  頭目 4   勝利畫面
     3 秒      牧師     騎士團長 煉金術師 千眼之母  永夜之主(無盡起)
```

- 開局前 3 秒不生成敵人。
- 每 `swarmEvery` 秒一波「敵群」從**同一側**包抄（不是圓形包圍），並 toast「⚠ 敵群從一侧襲來！」。
- 無盡模式：每 150 秒再出一隻頭目，循環五隻並強化（血量約 ×2.6／輪、傷害 +50%）。

## 4. 資料檔 content.js —— 以下數值必須逐字收錄

### 4.1 敵人與生成曲線

```js
const ENEMIES = {
  bat:      { name: '血蝠',     hp: 9,   spd: 84, dmg: 6,  r: 12, xp: 2,  gold: 0.07, color: '#a97bd8', ai: 'chase', wob: 3.0 },
  zombie:   { name: '屍鬼',     hp: 32,  spd: 46, dmg: 9,  r: 15, xp: 3,  gold: 0.09, color: '#6ea36b', ai: 'chase' },
  spider:   { name: '骨蛛',     hp: 15,  spd: 62, dmg: 8,  r: 12, xp: 3,  gold: 0.08, color: '#d8a05b', ai: 'dash' },
  shooter:  { name: '咒巫',     hp: 36,  spd: 54, dmg: 10, r: 14, xp: 4,  gold: 0.14, color: '#5bb8d8', ai: 'shooter' },
  splitter: { name: '瘴塊',     hp: 60,  spd: 44, dmg: 11, r: 20, xp: 5,  gold: 0.15, color: '#8fd36a', ai: 'chase', split: 2, mass: 1.7 },
  mite:     { name: '瘴幼體',   hp: 14,  spd: 98, dmg: 6,  r: 9,  xp: 1,  gold: 0.04, color: '#c3f08a', ai: 'chase' },
  brute:    { name: '屠夫',     hp: 165, spd: 37, dmg: 19, r: 25, xp: 9,  gold: 0.3,  color: '#c9524f', ai: 'chase', knock: 0.25, mass: 3 },
  wraith:   { name: '怨靈',     hp: 135, spd: 90, dmg: 17, r: 17, xp: 10, gold: 0.24, color: '#b06bff', ai: 'chase', knock: 0.5, mass: 2 },
  knight:   { name: '墮落騎士', hp: 380, spd: 43, dmg: 22, r: 27, xp: 18, gold: 0.5,  color: '#8fa0c8', ai: 'chase', knock: 0.15, mass: 4 }
};

const SPAWN_LIST = [   // t=出場秒數, w=權重；依時間解鎖後加權抽籤
  { id: 'bat',      t: 0,   w: 1.0 },
  { id: 'zombie',   t: 40,  w: 0.9 },
  { id: 'spider',   t: 95,  w: 0.75 },
  { id: 'shooter',  t: 160, w: 0.5 },
  { id: 'splitter', t: 230, w: 0.5 },
  { id: 'brute',    t: 285, w: 0.4 },
  { id: 'wraith',   t: 405, w: 0.45 },
  { id: 'knight',   t: 560, w: 0.4 }
];

const BOSSES = [
  { name: '腐化的牧師',   hp: 2400,  dmg: 30, r: 42, spd: 46, color: '#c86bff', xp: 120 },
  { name: '血月騎士團長', hp: 5200,  dmg: 36, r: 46, spd: 52, color: '#ff5d73', xp: 220 },
  { name: '深淵煉金術師', hp: 9800,  dmg: 42, r: 50, spd: 44, color: '#5bd8c0', xp: 360 },
  { name: '千眼之母',     hp: 16500, dmg: 48, r: 56, spd: 40, color: '#e9c46a', xp: 520 },
  { name: '永夜之主',     hp: 26000, dmg: 56, r: 62, spd: 56, color: '#ff3355', xp: 800 }
];

const VICTORY_TIME = 900;               /* 15 分鐘勝利 */
const BOSS_EVERY = [180, 360, 540, 720, 900];

function difficulty(t, endless) {       // m = 第幾分鐘
  const m = t / 60;
  return {
    rate: Math.min(22, 0.95 + m * 0.62 + (endless ? (t - 900) * 0.01 : 0)),   // 每秒生成幾隻
    cap: Math.min(300, 42 + m * 10),          // 場上敵人數上限
    hpMul: 1 + m * 0.38 + Math.pow(m, 1.9) * 0.09 + (endless ? Math.pow((t - 900) / 60, 2) * 0.25 : 0),
    dmgMul: 1 + m * 0.10,
    elite: clamp(0.004 + m * 0.0035, 0, 0.07),   // 生成時變精英的機率
    swarmEvery: Math.max(16, 38 - m * 1.8)
  };
}
```

AI 行為規格：`chase` 直線追擊（bat 邊飛邊晃 `wob`）；`dash`（spider）停一下再衝一段、爆發速度約 192；`shooter`（咒巫）保持距離、每 2~3.2 秒射一发魔法彈；splitter 死亡分裂成 2 隻 mite。

### 4.2 武器（基礎 6 把最多同時帶 6、每把 Lv.8；覺醒 6 把 max 1）

以下 `WEAPONS` 物件必須逐字收錄（含 `stats/info/fire`）：

```js
const WEAPONS = {
  whip: {
    name: '血鞭', icon: '🩸', color: '#ff5d73', max: 8, auto: true,
    tip: '朝面向揮出猩紅弧斬，可穿透多隻敵人',
    stats(lv) { return { cd: 1.5 - lv * 0.06, dmg: 12 + lv * 4.2, area: 0.92 + lv * 0.05, count: 1 + Math.floor((lv - 1) / 3), dur: 0.2 }; },
    info(s) { return '傷害 ' + Math.round(s.dmg) + ' · 弧斬 ' + s.count + ' 道'; },
    fire(g, w, s) {
      const p = g.player;
      for (let i = 0; i < s.count; i++) {
        let ang = p.aim;
        if (i === 1) ang += Math.PI;
        else if (i >= 2) ang += (i % 2 ? Math.PI / 2 : -Math.PI / 2);
        g.addProj({ kind: 'slash', x: p.x, y: p.y, ang: ang, life: s.dur, dmg: s.dmg,
          len: 150 * s.area, thick: 46 * s.area, pierce: 999, rehit: 0.6,
          delay: i * 0.12, color: '#ff5d73' });
      }
    }
  },
  knife: {
    name: '投擲短刃', icon: '🗄️', color: '#ffe6a3', max: 8, auto: true,
    tip: '朝最近的敵人擲出可穿透的飛刀',
    stats(lv) { return { cd: 0.62 - lv * 0.032, dmg: 9 + lv * 3.1, speed: 640, dur: 1.25,
      pierce: 1 + (lv >= 5 ? 1 : 0) + (lv >= 7 ? 1 : 0),
      count: 1 + (lv >= 3 ? 1 : 0) + (lv >= 6 ? 1 : 0) }; },
    info(s) { return '傷害 ' + Math.round(s.dmg) + ' · 飛刀 ' + s.count + ' 把 · 穿透 ' + s.pierce; },
    fire(g, w, s) {
      const p = g.player;
      for (let i = 0; i < s.count; i++) {
        const ang = g.aimAngle(p.x, p.y, 0.16) + rand(-0.05, 0.05);
        g.addProj({ kind: 'knife', x: p.x, y: p.y, ang: ang, spd: s.speed, life: s.dur, dmg: s.dmg, r: 7, pierce: s.pierce, color: '#ffe6a3' });
      }
    }
  },
  garlic: {
    name: '聖光蒜環', icon: '🧄', color: '#ffe9b0', max: 8,
    tip: '環繞自身的聖光，持續灼傷靠近的敵人並擊退',
    stats(lv) { return { cd: 0.52 - lv * 0.015, dmg: 5 + lv * 2.3, area: 0.86 + lv * 0.1, radius: 64 }; },
    info(s) { return '半徑 ' + Math.round(s.radius * s.area) + ' · 每跳傷害 ' + Math.round(s.dmg); },
    fire(g, w, s) { g.auraHit(g.player.x, g.player.y, s.radius * s.area, s.dmg, 130, '#ffe9b0', 0); }
  },
  wand: {
    name: '追魂魔杖', icon: '🔮', color: '#9bb8ff', max: 8, auto: true,
    tip: '發射自動追蹤最近敵人的魔力飛彈',
    stats(lv) { return { cd: 1.3 - lv * 0.05, dmg: 16 + lv * 5.6, count: 1 + Math.floor(lv / 3), dur: 1.9 }; },
    info(s) { return '傷害 ' + Math.round(s.dmg) + ' · 飛彈 ' + s.count + ' 發'; },
    fire(g, w, s) {
      const p = g.player;
      const tg = g.nearestEnemies(p.x, p.y, 760, s.count);
      for (let i = 0; i < s.count; i++) {
        const t = tg[i % Math.max(1, tg.length)];
        const ang = t ? angleTo(p.x, p.y, t.x, t.y) + rand(-0.3, 0.3) : p.aim + rand(-0.5, 0.5);
        g.addProj({ kind: 'bolt', x: p.x, y: p.y, ang: ang, spd: 420, life: s.dur, dmg: s.dmg, r: 9, pierce: 0, homing: 3.6, color: '#9bb8ff' });
      }
    }
  },
  axe: {
    name: '裂空戰斧', icon: '🪓', color: '#ffd08a', max: 8, auto: true,
    tip: '拋向高空的巨斧，下落時造成大量傷害並穿透一切',
    stats(lv) { return { cd: 2.6 - lv * 0.1, dmg: 34 + lv * 11, count: 1 + Math.floor((lv - 1) / 3), dur: 2.8, area: 0.95 + lv * 0.03 }; },
    info(s) { return '傷害 ' + Math.round(s.dmg) + ' · 戰斧 ' + s.count + ' 把'; },
    fire(g, w, s) {
      const p = g.player;
      for (let i = 0; i < s.count; i++) {
        const ang = p.aim + rand(-1.1, 1.1);
        g.addProj({ kind: 'axe', x: p.x, y: p.y, vx: Math.cos(ang) * rand(150, 330) + p.vx * 0.4,
          vy: -560 + rand(-70, 60), grav: 760, life: s.dur, dmg: s.dmg, r: 20 * s.area,
          pierce: 999, rehit: 0.35, spin: true, color: '#ffd08a' });
      }
    }
  },
  lightning: {
    name: '雷罰', icon: '⚡', color: '#bfe9ff', max: 8, auto: true,
    tip: '對螢幕上的隨機敵人降下雷擊，範圍傷害',
    stats(lv) { return { cd: 2.5 - lv * 0.1, dmg: 26 + lv * 9.5, count: 1 + Math.floor(lv / 2), range: 430, r: 46 }; },
    info(s) { return '傷害 ' + Math.round(s.dmg) + ' · 落雷 ' + s.count + ' 道'; },
    fire(g, w, s) {
      const p = g.player;
      const tg = g.randomEnemies(p.x, p.y, s.range * s.area, s.count);
      for (let i = 0; i < s.count; i++) {
        const t = tg[i];
        const x = t ? t.x : p.x + rand(-s.range, s.range) * 0.6;
        const y = t ? t.y : p.y + rand(-s.range, s.range) * 0.6;
        g.addStrike(x, y, s.dmg, s.r * s.area, i * 0.09, '#bfe9ff', 0, 0);
      }
    }
  },

  /* ── 覺醒武器：滿級基礎武器 + 對應被動滿等 → 升級時可選，取代原欄位 ── */
  moonblade: {   // req: whip Lv.8 + area(空洞之心) Lv.5
    name: '血月之刃', icon: '🌙', color: '#ff9db0', max: 1, evolved: true,
    req: { weapon: 'whip', passive: 'area' },
    tip: '血鞭與空洞之心共鳴：三重巨型弧斬，附帶 35% 暴擊',
    stats() { return { cd: 0.98, dmg: 78, area: 0.95, count: 3, dur: 0.26 }; },
    info() { return '傷害 78 · 三重弧斬 · 暴擊 +35%'; },
    fire(g, w, s) {
      const p = g.player;
      for (let i = 0; i < s.count + Math.min(2, p.amount); i++) {
        let ang = p.aim + (i === 0 ? 0 : i % 2 ? Math.PI * 0.62 : -Math.PI * 0.62) + (i > 2 ? Math.PI : 0);
        g.addProj({ kind: 'slash', x: p.x, y: p.y, ang: ang, life: s.dur, dmg: s.dmg, len: 250 * s.area, thick: 84 * s.area, pierce: 999, rehit: 0.4, delay: i * 0.07, color: '#ff9db0', crit: 0.35 });
      }
    }
  },
  bladestorm: {  // req: knife Lv.8 + cooldown(聖水) Lv.5
    name: '萬刃風暴', icon: '🌀', color: '#9be8ff', max: 1, evolved: true,
    req: { weapon: 'knife', passive: 'cooldown' },
    tip: '短刃與聖水共鳴：同時鎖定八方敵人，暴風般的連射',
    stats() { return { cd: 0.3, dmg: 27, speed: 800, dur: 1.4, pierce: 5, count: 6 }; },
    info() { return '傷害 27 · 自動鎖定 6 目標 · 穿透 5'; },
    fire(g, w, s) {
      const p = g.player;
      const tg = g.nearestEnemies(p.x, p.y, 900, s.count + p.amount);
      if (!tg.length) tg.push(null);
      for (let i = 0; i < Math.min(s.count + p.amount, tg.length); i++) {
        const t = tg[i];
        const ang = t ? angleTo(p.x, p.y, t.x, t.y) : p.aim + rand(-0.4, 0.4);
        g.addProj({ kind: 'knife', x: p.x, y: p.y, ang: ang, spd: s.speed, life: s.dur, dmg: s.dmg, r: 8, pierce: s.pierce, color: '#9be8ff', trail: '#5bd8ff' });
      }
    }
  },
  sanctum: {     // req: garlic Lv.8 + armor(護甲) Lv.5
    name: '淨化聖域', icon: '☀️', color: '#fff3c4', max: 1, evolved: true,
    req: { weapon: 'garlic', passive: 'armor' },
    tip: '蒜環與護甲共鳴：巨大聖域，減速敵人並持續回復生命',
    stats() { return { cd: 0.3, dmg: 24, radius: 138, area: 1 }; },
    info() { return '半徑 138 · 每跳 24 · 減速 45% · 每秒回血'; },
    fire(g, w, s) { g.auraHit(g.player.x, g.player.y, s.radius * s.area, s.dmg, 60, '#fff3c4', 0.45); g.healPlayer(0.32, true); }
  },
  soularrow: {   // req: wand Lv.8 + amount(複製符文) Lv.3
    name: '追魂箭雨', icon: '💫', color: '#c9a8ff', max: 1, evolved: true,
    req: { weapon: 'wand', passive: 'amount' },
    tip: '魔杖與複製符文共鳴：五連發追蹤靈彈，穿透敵群',
    stats() { return { cd: 0.85, dmg: 62, count: 5, dur: 2.6 }; },
    info() { return '傷害 62 · 5 發追蹤 · 穿透 3'; },
    fire(g, w, s) {
      const p = g.player;
      const tg = g.nearestEnemies(p.x, p.y, 900, s.count + p.amount);
      if (!tg.length) tg.push(null);
      for (let i = 0; i < Math.min(s.count + p.amount, tg.length); i++) {
        const t = tg[i];
        const ang = t ? angleTo(p.x, p.y, t.x, t.y) + rand(-0.2, 0.2) : p.aim + rand(-0.6, 0.6);
        g.addProj({ kind: 'bolt', x: p.x, y: p.y, ang: ang, spd: 520, life: s.dur, dmg: s.dmg, r: 12, pierce: 3, rehit: 0.4, homing: 6.5, color: '#c9a8ff', trail: '#b06bff' });
      }
    }
  },
  quakeaxe: {    // req: axe Lv.8 + might(惡魔之力) Lv.5
    name: '大地震鳴', icon: '🌋', color: '#ffb066', max: 1, evolved: true,
    req: { weapon: 'axe', passive: 'might' },
    tip: '戰斧與惡魔之力共鳴：落地時爆發衝擊波',
    stats() { return { cd: 1.5, dmg: 132, count: 2, dur: 2.4, area: 0.95 }; },
    info() { return '傷害 132 · 落地產生範圍衝擊波'; },
    fire(g, w, s) {
      const p = g.player;
      for (let i = 0; i < s.count + Math.min(2, p.amount); i++) {
        const ang = p.aim + rand(-1.4, 1.4);
        g.addProj({ kind: 'axe', x: p.x, y: p.y, vx: Math.cos(ang) * rand(200, 430) + p.vx * 0.4,
          vy: -620 + rand(-60, 60), grav: 820, life: s.dur, dmg: s.dmg, r: 30 * s.area,
          pierce: 999, rehit: 0.3, spin: true, color: '#ffb066',
          nova: { r: 130 * s.area, dmg: s.dmg * 0.7, color: '#ffb066' } });
      }
    }
  },
  thunderspear: { // req: lightning Lv.8 + crit(致命尖牙) Lv.5
    name: '雷神之怒', icon: '🌩️', color: '#e8f6ff', max: 1, evolved: true,
    req: { weapon: 'lightning', passive: 'crit' },
    tip: '雷罰與致命尖牙共鳴：落雷連鎖劈向旁邊的敵人',
    stats() { return { cd: 1.35, dmg: 96, count: 4, range: 520, r: 58 }; },
    info() { return '傷害 96 · 4 連落雷 · 連鎖 3 目標'; },
    fire(g, w, s) {
      const p = g.player;
      const tg = g.randomEnemies(p.x, p.y, s.range * s.area, s.count);
      for (let i = 0; i < s.count; i++) {
        const t = tg[i];
        const x = t ? t.x : p.x + rand(-s.range, s.range) * 0.6;
        const y = t ? t.y : p.y + rand(-s.range, s.range) * 0.6;
        g.addStrike(x, y, s.dmg, s.r * s.area, i * 0.07, '#e8f6ff', 3, 0.3);   // addStrike(x,y,dmg,r,delay,color,chain,critBonus)：連鎖 3 目標、額外暴擊率 +30%
      }
    }
  }
};

const BASE_WEAPONS = ['whip', 'knife', 'garlic', 'wand', 'axe', 'lightning'];
const EVOS = { whip: 'moonblade', knife: 'bladestorm', garlic: 'sanctum', wand: 'soularrow', axe: 'quakeaxe', lightning: 'thunderspear' };
```

### 4.3 被動（最多同時帶 6 個，線性疊加）

```js
const PASSIVES = {
  might:    { name: '惡魔之力', icon: '💪', max: 5, desc: l => '最終傷害 +' + (l * 12) + '%' },
  swift:    { name: '惡魔之翼', icon: '🪽', max: 5, desc: l => '移動速度 +' + (l * 8) + '%' },
  cooldown: { name: '聖水',     icon: '⏳', max: 5, desc: l => '所有冷卻 -' + (l * 7) + '%' },
  area:     { name: '空洞之心', icon: '🎯', max: 5, desc: l => '作用範圍 +' + (l * 10) + '%' },
  armor:    { name: '護甲',     icon: '🛡️', max: 5, desc: l => '受傷 -' + (l * 2.4).toFixed(1) + '，並小幅擊退攻擊者' },
  magnet:   { name: '磁石',     icon: '🧲', max: 5, desc: l => '拾取範圍 +' + (l * 30) + '%' },
  regen:    { name: '血之聖杯', icon: '🍷', max: 5, desc: l => '每秒回復 ' + (l * 0.6).toFixed(1) + ' HP' },
  crit:     { name: '致命尖牙', icon: '🦷', max: 5, desc: l => '暴擊率 +' + (l * 7) + '%（暴擊傷害 ×2）' },
  amount:   { name: '複製符文', icon: '✴️', max: 3, desc: l => '彈道數量 +' + l }
};
```

### 4.4 角色

```js
const CHARS = [
  { id: 'hunter', name: '獵人 · 凡海辛', icon: '🧛', hp: 132, spd: 134, revives: 1, weapon: 'whip',   desc: '攻守均衡的夜之獵人<br>開局持有「血鞭」' },
  { id: 'mage',   name: '巫師 · 薇拉',   icon: '🔮', hp: 108, spd: 130, revives: 1, weapon: 'wand',   cdMul: 0.88, desc: '冷卻 -12%、生命較低<br>開局持有「追魂魔杖」' },
  { id: 'knight', name: '騎士 · 奧托',   icon: '🛡️', hp: 175, spd: 120, revives: 2, weapon: 'garlic', armor: 3, areaMul: 1.12, desc: '護甲 +3、範圍 +12%<br>開局持有「聖光蒜環」' }
];
```

### 4.5 村莊、商店、裝備

```js
const VILLAGE = {
  x: 0, y: 0, r: 340,
  minR: 120,          /* 絕對安全區：結界永不縮破；崩潰/壓制時敵人與敵彈進不來 */
  stayT: 10,          /* 崩潰/壓制期間圈內倒數秒數（防掛機）*/
  fire: { x: -120, y: 70, r: 95 },     /* 營火：站在旁邊會回血 */
  shop: { x: 150, y: -50, r: 105 }     /* 商人：靠近按 E 開店 */
};

const GEAR = {        /* 本局永久強化，四欄 × 5 級，roman I~V */
  weapon:  { name: '武器', icon: '⚔️', stat: '傷害 +8%',              base: 120, max: 5 },
  armor:   { name: '護甲', icon: '🛡️', stat: '減傷 +2',               base: 100, max: 5 },
  boots:   { name: '靴子', icon: '🥾', stat: '移速 +6%',              base: 90,  max: 5 },
  trinket: { name: '飾品', icon: '💍', stat: '暴擊 +4%、拾取 +12%',   base: 130, max: 5 }
};

const SHOP_ITEMS = [
  { id: 'rest',    name: '休養・全恢復', icon: '🛏️', kind: 'service', cost: () => 60 + Game.level * 10, desc: '立刻把生命補到全滿' },
  { id: 'potion',  name: '治療藥水',     icon: '🧪', kind: 'item',    cost: () => 60,  desc: '放入背包，按 Q 回復 50% 生命' },
  { id: 'town',    name: '回城卷軸',     icon: '📜', kind: 'item',    cost: () => 140, desc: '放入背包，按 B 立刻返回村莊' },
  { id: 'bomb',    name: '聖光炸彈',     icon: '💣', kind: 'use',     cost: () => 90,  desc: '立刻在腳下引爆大範圍聖光' },
  { id: 'revive',  name: '復活符',       icon: '🕯️', kind: 'use',     cost: () => 260, desc: '復活次數 +1（上限 3）' },
  { id: 'levelup', name: '經驗卷軸',     icon: '📖', kind: 'use',     cost: () => 200, desc: '立刻獲得一個等級' }
];

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
function gearCost(slot, tier) { return Math.round(GEAR[slot].base * (tier + 1) * 0.9 / 10) * 10; }
```

## 5. 系統規則（公式與行為，逐條照做）

### 5.1 經驗與升級

- `nextXp(lv) = Math.floor(4 + lv * 2.4 + Math.pow(lv, 1.55))`。
- 經驗宝石：走近自動吸收；拾取半徑 `pickR = 92 × (1 + 0.30×磁石Lv) × (1 + 0.12×飾品Lv)`。宝石顏色依價值分四級（藍、綠、紫、粉），切面菱形＋深色描邊。
- 金幣：依敵人 `gold` 機率掉 1 枚；方孔金錢圖示、旋轉動畫（寬度擠壓）。結算計分。

### 5.2 升級選卡 `buildChoices(4)`

```text
候選池 ──► 覺醒卡優先全數保留 ──► 加權抽不重複補到 4 張 ──► 不足用獎勵卡湊滿
```

- 覺醒選項：基礎武器 Lv.8 ＋ 配對被動滿等、且尚未覺醒 → `{type:'evolve'}`，**優先出現**。
- 權重：既有武器升級 3 ／ 既有被動升級 2.6 ／ 新武器（未滿 6 把且該基礎與覺醒版都未持有）等級<12 時 3.4、否則 2 ／ 新被動（未滿 6 個）2.4。
- 湊數獎勵卡：`rewardGold`（+60+等級×12 金幣，toast「💰 +N 金幣」）或 `rewardHeal`（回血），五五波。
- 選完卡給 0.7 秒無敵。覺醒選取＝該欄武器 id 直接取代、`banner('覺醒 · 名稱')`。

### 5.3 戰鬥公式

```js
/* recalc()：被動/裝備/角色加成聚合，全部乘算如是 */
p.dmgMul = (1 + 0.12 * might) * (1 + 0.08 * gear.weapon);
p.speed  = char.spd * (1 + 0.08 * swift) * (1 + 0.06 * gear.boots);
p.cdMul  = (char.cdMul || 1) * Math.max(0.5, 1 - 0.07 * cooldown);   // 冷卻最低降到 50%
p.areaMul = (char.areaMul || 1) * (1 + 0.10 * area);
p.armor  = (char.armor || 0) + 2.4 * armor + 2 * gear.armor;
p.pickR  = 92 * (1 + 0.30 * magnet) * (1 + 0.12 * gear.trinket);
p.regen  = 0.6 * regen;                       // 每秒 HP
p.critC  = 0.05 + 0.07 * crit + 0.04 * gear.trinket;   // 暴擊率；暴擊傷害 ×2
p.amount = amount;                            // 彈道追加數
```

- 對敵傷害：`dmg × p.dmgMul × (暴擊? 2 : 1)`，暴擊判定 `chance(critC + opts.critBonus)`；擊退量乘 `(1 - e.knock)`。
- 受傷：`hurtPlayer(dmg, src)` → `d = max(1, dmg - p.armor)`；條件依序為無敵中／衝刺中／非 playing／站在絕對安全圈 → 完全免傷。命中後 `invuln=0.75s`；同一隻敵人每 0.55 秒只能撞一次（per-enemy `hitCd`）。護甲 >0 時把攻擊者小推開。
- 衝刺：0.19 秒內速度 ×3.4、給 0.3 無敵、冷卻 3.2 秒；需正在移動。
- 復活：HP=0 且有復活次數 → HP=55%、無敵 3 秒、半徑 460 新星清場並清空敵彈、`banner('不 屈')`、toast「✨ 你不屈地站了起來（剩 N 次）」。
- 精英：生成時擲 `difficulty.elite`；HP ×3.6、傷害 ×1.35、速度 ×1.08、半徑 ×1.32、經驗 ×6，外圈金光描邊。

### 5.4 生成與場上規則

- 生成點：鏡頭外圈 `R = max(視窗半寬, 半高) × 1.25 + 60`，且落點必須在村莊有效半徑外（在村內則重擲角度）。
- 血量/傷害乘上 `difficulty()` 的 `hpMul/dmgMul`。
- 場上實體硬上限 460 隻、粒子上限 900；離玩家 >2400 單位的敵人傳送到螢幕外重新接近。
- 頭目：出場瞬間結界被壓制失效 14 秒（期間耐久慢慢回、上限 60%）、toast「⚠ 頭目的氣息壓制了村莊結界（14 秒）」、畫面顯示大血條＋`banner('名稱 降臨')`。行為：每 2.8~4.2 秒放射 12~26 發子彈；每 7~10 秒先閃紅光 0.75 秒再直線衝刺 0.55 秒（速度 4.2 倍）；血量跌破 66% 與 33% 各召喚一次爪牙（toast「頭目召喚了爪牙！」）。死亡 `banner('頭目擊破！')` ＋必掉寶箱。
- 寶箱：撒 8 枚金幣（每枚 randInt(6,18)）＋送一次升級選卡（有覺醒先給覺醒），toast「🎁 開啟寶箱：獲得金幣與一次強化！」。精英 14% 掉寶箱。
- 掉落：烤魔物肉 1.9%（回 30% HP，toast「🍖 回復生命」）、聖光炸彈 0.8%（半徑 780 新星、清空所有敵彈，toast「💥 聖光爆發！」）。

### 5.5 村莊與結界（集中在 `villageR()/updateBarrier()/updateVillage()/updateSafeZone()`）

| 項目 | 數值 |
|---|---|
| 初始半徑 | 340（`VILLAGE.r`） |
| 隨時間衰減 | 2:00 起每秒 -0.30，下限 120＝絕對安全區 |
| 有效半徑 | `max(minR, 基礎值 × (0.42 + 0.58 × 耐久))` |
| 村內回血 | 每秒 +0.9% 生命上限 |
| 營火旁（半徑 95） | 每秒 +4.5%；按 `E` 休息：立刻 +35%、冷卻 8 秒、代價 -6% 結界耐久（剛休息過 toast「才剛休息過（…」） |
| 圍城壓力 | 擠在結界上的敵人 >8 隻開始啃耐久（每多 1 隻約 -0.15%/秒；實作閾值 `8`、係數 `0.0015`） |
| 崩潰 | 耐久歸零 → `banner('結界崩潰！')` 失效 16 秒，toast「⚠ 村莊結界被擠爆了（16 秒）·金色圈內仍安全」；修復：沒被圍攻時每秒 +3% |
| 絕對安全區 | 半徑 120、地面金色虛線圓。崩潰／壓制期間圈內倒數 `stayT=10` 秒（畫面中上方「🛡 安全區 x.xs」，剩 3 秒閃紅），歸零隨機傳送到距村 1000~1400 的野外＋2.5 秒無敵、`banner('安全區拒絕久留')`；倒數停止後以每秒 1 秒回充 |
| 結界功能 | 擋敵人也擋敵彈（碰到一律推回去）；HUD 顯示「村莊結界 xx%」／失效時顯示狀態 |

### 5.6 商店與道具使用

- 靠近商人按 `E`（手把 `X`）開啟；金幣不足 toast「金幣不足」；裝備卡顯示已購等級（roman）與 `gearCost` 遞增價；背包類顯示「背包 n/5」。
- 藥水：`Q` 回 50% HP，上限 5 瓶（無則 toast「沒有治療藥水（去村莊買）」）。
- 回城卷軸：`B` 傳回村莊（已在村內不能用，toast「你已經在村莊裡了」），成功 toast「📜 你回到了村莊」。
- 經驗卷軸：立刻升級（pending++），toast「📖 立刻升級！」。復活符上限 3。

### 5.7 結算與最佳紀錄

- `summary() = { time, kills, gold, level, dealt(總傷害), taken(被擊中數), char(角色名), weapons(構築字串) }`。
- 結算畫面：標題「你 活 下 來 了」／「你 死 了」；六格數據（存活時間/擊殺/等級/金幣/總傷害/被擊中）＋整行「構築」；按鈕：再戰一場、選單、（勝利時）繼續無盡挑戰。
- `localStorage['nightfall_best_v1']`＝summary JSON。覆盖規則：新時間 > 舊時間+0.5，或時間差 <0.5 且擊殺更多。選單顯示「最佳紀錄 · mm:ss · 擊殺 N · Lv.N（角色名）」，無則「還沒有紀錄 —— 成為第一個活過永夜的人」。

## 6. 輸入

| 動作 | 鍵盤 / 滑鼠 | 手把 | 觸控 |
|---|---|---|---|
| 移動 | `W` `A` `S` `D` 或方向鍵 | 左類比或十字鍵 | 按住任意處拖曳＝搖桿 |
| 攻擊方向 | 不碰滑鼠＝自動鎖定最近敵人；動過滑鼠＝朝準心開火 | **右類比**（等同準心） | 自動鎖定 |
| 衝刺 | `空白鍵`（或 `Shift`），需在移動中 | `Y` | 右下角「衝刺」按鈕 |
| 互動 | `E` | `X` | 「互動」按鈕 |
| 藥水 / 回城 | `Q` / `B` | `LB` / `RB` | 右下角按鈕 |
| 選升級卡 | `1`~`4`，或方向鍵＋`Enter` | 十字鍵選、`A` 確認 | 點卡片 |
| 商店 | 方向鍵、`Enter` 購買、`Esc` 離開 | 十字鍵、`A`、`B` | 點商品 |
| 暫停 / 靜音 / 重來 | `P`或`Esc` ／ `M` ／ `R`（暫停或結算） | `Start` ／ `Back` ／ `A`(結算) | ⏸／🔊／「再戰一場」 |

細節規格：

- 滑鼠：只要動過就進入準心模式並畫準心；武器在準心 ±1.15 rad（約 66°）錐形內優先打最近敵人。純觸控裝置永遠自動鎖定。
- 手把：標準 XInput 對映；右類比死區 0.2，**放開後維持最後方向**（不跳回自動鎖定）。連線跑 toast＋底部提示列（有操作顯示、7 秒未操作收起）；受傷時支援震動者震一下。部分瀏覽器要先按一聲鍵才揭露控制器。
- 武器自動開火：`auto: true` 的武器冷卻到就朝 `aimAngle()`（自動鎖定或準心方向）開火；蒜環無 auto（常駐跳傷）。

## 7. UI / HUD 規格

```text
+-----------------------------------------------+
| 擊殺          07:02           金幣   [P] [M]   |
|              第 8 波                           |
|        ==== 頭目名稱血條 ====                   |
|     (村莊結界 86% / 結界失效中 / 安全區 x.xs)    |
| [武器/被動                                      |
|  圖示欄]            遊戲畫面                     |
|                                                 |
| (Lv) ==== 132 / 132 ====        [互動][藥水]    |
|      復活 ×1  ⚔️🛡️🥾💍裝備列     [回城][衝刺]   |
+-----------------------------------------------+
```

- 選單：遊戲標題＋三張角色卡（icon/名稱/描述，可鍵盤選取）＋「開始狩獵」＋最佳紀錄列。
- 升級選單：橫排 4 張卡，含 tag（新武器／升級／覺醒）、icon、彩色名稱、等級（如 `Lv.2 → Lv.3`）、描述；新卡與覺醒卡有明顯樣式差異；鍵盤高亮框可移動。
- HUD 左下：等級、血條（<30% 紅色脈動光暈）、復活次數、裝備列（⚔️🛡️🥾💍＋roman）；下方中間顯示背包道具（炸彈/卷軸類）。右下角互動／藥水／回城／衝刺按鈕只在可用時出現。
- 右上角系統鈕下方：**村莊雷達**（圓形 canvas），以村莊為圓心、半徑 2000 單位：白點＝玩家、紅點＝敵人、脈動大紅點＝頭目、橘點＝營火與商人；玩家超出範圍時貼邊緣變朝外箭頭並顯示「🏠 村莊 xxm」（在村莊範圍內收起）。
- Banner（畫面中央大字淡出）：`生存 15:00`、`名稱 降臨`、`覺醒 · 名稱`、`結界崩潰！`、`頭目擊破！`、`不 屈`、`無盡模式`、`安全區拒絕久留`。
- Toast（訊息列）：「⚠ 敵群從一侧襲來！」「⚠ 結界快撐不住了！」「⚠ 結界崩潰中，安全區只能撐 N 秒」「✨ 結界重新展開」「🔥 在營火旁休息，回復 35% 生命」「🕯️ 復活次數 +1」「🛏️ 休息到完全恢復」「附近沒有可以互動的東西」「生命已經滿了」「沒有回城卷軸」等。

## 8. 音效（WebAudio 合成）

以振盪器＋包絡即時合成以下事件音（音色自行推論，短、不吵、可辨識）：
`init/resume`（解鎖音訊）、`click`（UI）、`deny`（不可用）、`hit/crit/kill`（攻擊回饋）、`gem/coin`（拾取）、`heal`、`hurt`（受傷）、`dash`、`boss`（頭目登場低鳴）、`evolve`（覺醒/復活）、`level`（升級）、`chest`、`boom`（爆炸）、`die`、`win`，以及底層 `tone(freq, dur, type, gain)` 工具。
`M` 或右上角 🔊 切換靜音並寫入 `nightfall_muted`；載入時讀取。

## 9. 繪製與效能（render.js / core.js）

視覺風格：永夜紫色調（背景深紫近黑、地面色塊 PATCH 六色隨機拼貼＋顆粒碎石裝飾）、全部向量圖形加深色描邊 `rgba(9,5,16,.85)`；發光物（火把、子彈、宝石）用同一張 32px 徑向漸層光點圖縮放。

效能策略（目標不刪內容穩 60 FPS）：

- **區塊快取**：地面與裝飾以 1024 單位離岸畫布分塊烘製，滾動只貼圖；村莊靜態層烘一張 940px 圖（`villStat`）。
- **精靈快取**：敵人依「種類＋大小＋顏色」各烘一張小畫布，每幀只 drawImage＋擠壓縮放（走路呼吸感）。
- **螢幕空間後處理**：霧氣與暈影合成一張圖一次貼上。
- **批次繪製**：同色血漬/粒子合併單一路徑一次填色；受擊閃光統一一個 `lighter` pass。
- **自動解析度**：追蹤幀時間，沿 `RS = [1.5, 1.25, 1, 0.85, 0.72]` 逐級降/升，只降清晰度不減內容；總畫素有上限。
- 攝影機跟隨玩家（可帶準心微偏移），受擊/爆炸有鏡頭震動 `Cam.kick()`；縮放以視窗尺寸除以約 600 決定世界可見範圍。

## 10. 【選用附錄】素材層 assets.js —— 目前 repo **沒有**這一層，基底驗收不含它

這是可選擴充：做完 §1~§9 並通過 §11 的 1–15 條後，才可考慮實作本節；不做也完全合格。若你選擇實作，目標是讓村莊與部分角色/怪物改用 Blender 渲染圖，且**缺圖時必須無縫退回第 9 節的向量繪製**（這是本附錄唯一的硬規則）。以下契約固定：

- `js/assets.js` 在 render.js 之後、main.js 之前載入；提供 `Assets.load()`、`Assets.has(name)`、`Assets.img(name)`、`Assets.tinted(name, color)`（用 `source-atop` 半透明覆蓋上色並快取）。
- 檔名固定：`assets/village_top.png`（村莊底圖）、`hero_knight.png`、`boss_slime.png`、`enemy_splitter.png`、`drop_chest.png`。全部透明背景 PNG。
- 五個縫合點（函式內查 `Assets.has(...)`，否則走原向量路徑）：
  1. `buildVillage()`：有 `village_top` 就把它貼滿 940×940 靜態層、跳過鵝卵石/屋舍/營火石/攤位的向量繪製（**柵欄環保留**）；onload 完成時呼叫 `Render.invalidate()` 重烘。
  2. `drawBoss()`：非雷達模式下有 `boss_slime` → 保留光暈，本體改貼 `tinted('boss_slime', e.def.color)`（依各頭目色調色）。
  3. `enemies()` 一般怪：`enemy_<type>` 存在就貼圖（維持擠壓縮放動畫），目前只有 `splitter`。
  4. `player()`：選角為 `knight` 且有 `hero_knight` → 貼圖約 42px，保留陰影/尾跡/無敵閃爍。
  5. `pickups()`：寶箱掉落改貼 `drop_chest`（保留光暈）。
- `village_top.png` 座標映射：圖中心＝村莊中心 (0,0)；940px ↔ 3D 場景約 18.5 公尺（≈50.8 px/m）；**畫面上緣＝遊戲 -y**。藝術圖必須能辨識「營火」與「商人塔」兩個地標；渲染完成後量測兩地標相對圖心的像素偏移，寫回 `VILLAGE.fire / VILLAGE.shop` 的 x,y（互動判定半徑 r 不變）。
- 3D 內容目標（做法推論）：用 Blender（有 MCP 就透過 MCP）建一座低多邊形卡通浮空島 diorama——草原＋沙灘圈＋池塘＋雪山＋森林＋村莊建築（小屋、瞭望塔、水井、營火石圈），風格統一即可；實體素材用約 25~30° 俯視、正投影、透明背景輸出。EEVEE 因 VRAM 失敗時改用 Workbench 平坦著色（先將節點基礎色同步到 viewport display color）。AI 生成器或資產庫不可用時全程程式建模即可，不花錢為原則。

## 11. 驗收清單（逐條核對才算完成）

1. `file://` 直接開 index.html 可玩；DevTools Network 無任何外部請求。
2. 開局 3 秒無敵人；約 10 秒內出現第一次升級選單（4 張卡、按 1-4 可選）。
3. 0:00 只有血蝠；40s 屍鬼、95s 骨蛛、160s 咒巫、230s 瘴塊、285s 屠夫、405s 怨靈、560s 墮落騎士陸續出現。
4. 3:00/6:00/9:00/12:00 依序出場對應頭目，有全螢幕血條與降臨 banner；頭目死亡必掉寶箱（8 金幣＋一次選卡）。
5. 結界：2:00 起可見縮小；圍攻 >8 隻耐久下降；歸零崩潰 16 秒並出現指定 toast；金色虛線圈內敵與敵彈一律進不來；崩潰期間圈內倒數 10 秒、剩 3 秒閃紅、歸零被傳送到 1000~1400 野外。
6. 營火旁回血明顯更快；E 休息 +35%、8 秒冷卻、耐久 -6%。
7. 商店：六商品功能與價格如 §4.5/§5.6；裝備升級價 = `gearCost`；金幣不足有 toast。
8. Q 藥水、B 回城、炸彈清彈、復活符上限 3、經驗卷軸立刻升級，全部可驗證。
9. 覺醒：把血鞭升滿＋空洞之心滿等後，下次選卡必出現「覺醒」卡；選取後該欄變成血月之刃並有 banner。
10. 精英怪（金光）血量明顯 ×3.6、經驗 ×6；瘴塊死亡分裂兩隻瘴幼體。
11. 復活：HP 歸零自動 55% 站起＋清場＋「不 屈」banner；次數耗盡才進結算。
12. 15:00 勝利畫面 → 「繼續無盡挑戰」每 150 秒再一隻頭目。
13. 結算六格數據與構築列正確；最佳紀錄写進 `nightfall_best_v1` 且覆盖規則如 §5.7；靜音狀態存 `nightfall_muted`。除此之外 localStorage 無其他鍵。
14. 手把：右類比鎖定方向、放開不跳回；震動在受傷時觸發。
15. 大量敵人（>200 隻）時自動降解析度但敵人不消失。
16. （僅當實作了 §10 附錄時）刪掉 assets/ 資料夾遊戲照常；放上圖後村莊底圖、騎士、瘴塊史萊姆、頭目調色史萊姆、寶箱生效，且 fire/shop 座標與圖中地標對齊。

## 12. 禁止事項

- 不准引入框架、bundler、CDN、字體或任何網路資源。
- 不准為了效能刪減遊戲內容（只准降解析度）。
- §4~§6 的數值、公式、按位、文案不准自行「優化」；功能對齊優先於你的平衡偏好。
- 不准要求伺服器、Node 或安裝步驟。

═══ PROMPT 結束 ═══

---

## 給使用者（不屬於提示詞）

- §1~§9、§11、§12 逐條取自目前 repo（純向量版）的實際程式碼與 `docs/guide.md`；**基底遊戲不含任何 Blender/圖檔成分**。
- §10 附錄是先前一次 Blender MCP 整合（已完成又被還原，現況不存在）整理出的可選擴充契約；重做時要不要做由你決定。若要做，agent 需在 `buildVillage/drawBoss/enemies/player/pickups` 自行加入 `Assets.has()` 縫合點——目前程式碼裡沒有這些點，附錄已寫明要加什麼。
- 快速驗證建議：`node --check js/*.js` 全過 → Chrome 無頭模式自動開局截圖（本專案曾用 `_test_autoplay.html`＋`--virtual-time-budget=6000 --screenshot` 的做法）。
