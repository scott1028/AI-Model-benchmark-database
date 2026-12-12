'use strict';
/* ═══════════════ content.js ─ 敵人 / 武器 / 被動 / 角色 / 波次 ═══════════════ */

/* ───────────── 敵人 ───────────── */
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

/* ───────────── 頭目（依時間依序出場，無盡模式循環並強化） ───────────── */
const BOSSES = [
  { name: '腐化的牧師', hp: 2400, dmg: 30, r: 42, spd: 46, color: '#c86bff', xp: 120 },
  { name: '血月騎士團長', hp: 5200, dmg: 36, r: 46, spd: 52, color: '#ff5d73', xp: 220 },
  { name: '深淵煉金術師', hp: 9800, dmg: 42, r: 50, spd: 44, color: '#5bd8c0', xp: 360 },
  { name: '千眼之母',     hp: 16500, dmg: 48, r: 56, spd: 40, color: '#e9c46a', xp: 520 },
  { name: '永夜之主',     hp: 26000, dmg: 56, r: 62, spd: 56, color: '#ff3355', xp: 800 }
];

/* ───────────── 武器 ───────────── */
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
        g.addProj({
          kind: 'slash', x: p.x, y: p.y, ang: ang, life: s.dur, dmg: s.dmg,
          len: 150 * s.area, thick: 46 * s.area, pierce: 999, rehit: 0.6,
          delay: i * 0.12, color: '#ff5d73'
        });
      }
    }
  },

  knife: {
    name: '投擲短刃', icon: '🗄️', color: '#ffe6a3', max: 8, auto: true,
    tip: '朝最近的敵人擲出可穿透的飛刀',
    stats(lv) {
      return {
        cd: 0.62 - lv * 0.032, dmg: 9 + lv * 3.1, speed: 640, dur: 1.25,
        pierce: 1 + (lv >= 5 ? 1 : 0) + (lv >= 7 ? 1 : 0),
        count: 1 + (lv >= 3 ? 1 : 0) + (lv >= 6 ? 1 : 0)
      };
    },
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
        g.addProj({
          kind: 'axe', x: p.x, y: p.y, vx: Math.cos(ang) * rand(150, 330) + p.vx * 0.4,
          vy: -560 + rand(-70, 60), grav: 760, life: s.dur, dmg: s.dmg, r: 20 * s.area,
          pierce: 999, rehit: 0.35, spin: true, color: '#ffd08a'
        });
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

  /* ── 進化武器：滿級武器 + 對應被動 → 升級時可選 ── */
  moonblade: {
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

  bladestorm: {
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

  sanctum: {
    name: '淨化聖域', icon: '☀️', color: '#fff3c4', max: 1, evolved: true,
    req: { weapon: 'garlic', passive: 'armor' },
    tip: '蒜環與護甲共鳴：巨大聖域，減速敵人並持續回復生命',
    stats() { return { cd: 0.3, dmg: 24, radius: 138, area: 1 }; },
    info() { return '半徑 138 · 每跳 24 · 減速 45% · 每秒回血'; },
    fire(g, w, s) {
      g.auraHit(g.player.x, g.player.y, s.radius * s.area, s.dmg, 60, '#fff3c4', 0.45);
      g.healPlayer(0.32, true);
    }
  },

  soularrow: {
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

  quakeaxe: {
    name: '大地震鳴', icon: '🌋', color: '#ffb066', max: 1, evolved: true,
    req: { weapon: 'axe', passive: 'might' },
    tip: '戰斧與惡魔之力共鳴：落地時爆發衝擊波',
    stats() { return { cd: 1.5, dmg: 132, count: 2, dur: 2.4, area: 0.95 }; },
    info() { return '傷害 132 · 落地產生範圍衝擊波'; },
    fire(g, w, s) {
      const p = g.player;
      for (let i = 0; i < s.count + Math.min(2, p.amount); i++) {
        const ang = p.aim + rand(-1.4, 1.4);
        g.addProj({
          kind: 'axe', x: p.x, y: p.y, vx: Math.cos(ang) * rand(200, 430) + p.vx * 0.4,
          vy: -620 + rand(-60, 60), grav: 820, life: s.dur, dmg: s.dmg, r: 30 * s.area,
          pierce: 999, rehit: 0.3, spin: true, color: '#ffb066',
          nova: { r: 130 * s.area, dmg: s.dmg * 0.7, color: '#ffb066' }
        });
      }
    }
  },

  thunderspear: {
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
        g.addStrike(x, y, s.dmg, s.r * s.area, i * 0.07, '#e8f6ff', 3, 0.3);
      }
    }
  }
};

const BASE_WEAPONS = ['whip', 'knife', 'garlic', 'wand', 'axe', 'lightning'];
const EVOS = { whip: 'moonblade', knife: 'bladestorm', garlic: 'sanctum', wand: 'soularrow', axe: 'quakeaxe', lightning: 'thunderspear' };

/* ───────────── 被動道具 ───────────── */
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

/* ───────────── 角色 ───────────── */
const CHARS = [
  { id: 'hunter', name: '獵人 · 凡海辛', icon: '🧛', hp: 132, spd: 134, revives: 1, weapon: 'whip', desc: '攻守均衡的夜之獵人<br>開局持有「血鞭」' },
  { id: 'mage', name: '巫師 · 薇拉', icon: '🔮', hp: 108, spd: 130, revives: 1, weapon: 'wand', cdMul: 0.88, desc: '冷卻 -12%、生命較低<br>開局持有「追魂魔杖」' },
  { id: 'knight', name: '騎士 · 奧托', icon: '🛡️', hp: 175, spd: 120, revives: 2, weapon: 'garlic', armor: 3, areaMul: 1.12, desc: '護甲 +3、範圍 +12%<br>開局持有「聖光蒜環」' }
];

/* ───────────── 生成曲線 ───────────── */
const SPAWN_LIST = [
  { id: 'bat',      t: 0,   w: 1.0 },
  { id: 'zombie',   t: 40,  w: 0.9 },
  { id: 'spider',   t: 95,  w: 0.75 },
  { id: 'shooter',  t: 160, w: 0.5 },
  { id: 'splitter', t: 230, w: 0.5 },
  { id: 'brute',    t: 285, w: 0.4 },
  { id: 'wraith',   t: 405, w: 0.45 },
  { id: 'knight',   t: 560, w: 0.4 }
];

function spawnPick(t) {
  let total = 0;
  for (let i = 0; i < SPAWN_LIST.length; i++) {
    const s = SPAWN_LIST[i];
    if (t >= s.t) total += s.w;
  }
  let r = Math.random() * total;
  for (let i = 0; i < SPAWN_LIST.length; i++) {
    const s = SPAWN_LIST[i];
    if (t < s.t) continue;
    r -= s.w;
    if (r <= 0) return s.id;
  }
  return 'bat';
}

/* 難度：生成速率 / 上限 / 血量與傷害倍率 */
function difficulty(t, endless) {
  const m = t / 60;
  return {
    rate: Math.min(22, 0.95 + m * 0.62 + (endless ? (t - 900) * 0.01 : 0)),
    cap: Math.min(300, 42 + m * 10),
    hpMul: 1 + m * 0.38 + Math.pow(m, 1.9) * 0.09 + (endless ? Math.pow((t - 900) / 60, 2) * 0.25 : 0),
    dmgMul: 1 + m * 0.10,
    elite: clamp(0.004 + m * 0.0035, 0, 0.07),
    swarmEvery: Math.max(16, 38 - m * 1.8)
  };
}

const VICTORY_TIME = 900;               /* 15 分鐘勝利 */
const BOSS_EVERY = [180, 360, 540, 720, 900];

/* ═══════════ 村莊（安全區）與商店 ═══════════ */
const VILLAGE = {
  x: 0, y: 0, r: 340,
  minR: 120,                              /* absolute safe zone: barrier never shrinks below this */
  stayT: 10,                              /* max seconds inside the safe core; then random teleport out (anti-AFK) */
  fire: { x: -120, y: 70, r: 95 },        /* 營火：站在旁邊會回血 */
  shop: { x: 150, y: -50, r: 105 }        /* 商人：靠近按 E 開店 */
};

/* 裝備欄位：每級的效果固定，價格依目前等級遞增 */
const GEAR = {
  weapon: { name: '武器', icon: '⚔️', stat: '傷害 +8%', base: 120, max: 5 },
  armor: { name: '護甲', icon: '🛡️', stat: '減傷 +2', base: 100, max: 5 },
  boots: { name: '靴子', icon: '🥾', stat: '移速 +6%', base: 90, max: 5 },
  trinket: { name: '飾品', icon: '💍', stat: '暴擊 +4%、拾取 +12%', base: 130, max: 5 }
};

const SHOP_ITEMS = [
  { id: 'rest', name: '休養・全恢復', icon: '🛏️', kind: 'service', cost: () => 60 + Game.level * 10, desc: '立刻把生命補到全滿' },
  { id: 'potion', name: '治療藥水', icon: '🧪', kind: 'item', cost: () => 60, desc: '放入背包，按 Q 回復 50% 生命' },
  { id: 'town', name: '回城卷軸', icon: '📜', kind: 'item', cost: () => 140, desc: '放入背包，按 B 立刻返回村莊' },
  { id: 'bomb', name: '聖光炸彈', icon: '💣', kind: 'use', cost: () => 90, desc: '立刻在腳下引爆大範圍聖光' },
  { id: 'revive', name: '復活符', icon: '🕯️', kind: 'use', cost: () => 260, desc: '復活次數 +1（上限 3）' },
  { id: 'levelup', name: '經驗卷軸', icon: '📖', kind: 'use', cost: () => 200, desc: '立刻獲得一個等級' }
];

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

function gearCost(slot, tier) { return Math.round(GEAR[slot].base * (tier + 1) * 0.9 / 10) * 10; }
