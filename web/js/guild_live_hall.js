/**
 * guild_live_hall.js — L4 RimWorld × RPG Live Pixel Guild Hall (2-Map Interior)
 * Map 1 ('main_hall'): 7 Rooms with Real Wall Collision & Wooden Doorways + Corridor to Dormitory
 * Map 2 ('dormitory_wing'): Dedicated Expandable Dormitory (12 -> 60 Individual Beds, Assignable Owners & Resting Members)
 *
 * Controls:
 * - WASD / Arrows: Move Guild Master freely through doorways (blocked by solid walls).
 * - R key or Bottom-Left Pace pills: Cycle Slow (105) / Walk (210) / Run (340 px/s); Shift temp-run, Alt temp-slow.
 * - E / Space / Enter: Interact with nearest room station, bed, doorway portal, or guild member.
 * - Left Click: Walk to target & auto-interact (Double-Click to Run!).
 * - Portable items (usable in any map, even while sleeping): [C] Crystal Ball | [Tab] Roster | [G] Gambit
 */
import {
  PixelParticleSystem,
  preparePixelContext,
  drawWarmLightGlow,
} from './pixel_renderer.js';
import { renderPaperDollDataUrl } from './paperdoll.js';
import { getMemberPriorityDialogue } from './guild_sim_engine.js';

const spriteImgCache = new Map();
function getCachedSpriteImg(url) {
  if (!url) return null;
  let img = spriteImgCache.get(url);
  if (!img) {
    img = new Image();
    img.src = url;
    spriteImgCache.set(url, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

// Kenney CC0 16x16 Interior Tiles & Props (Tiny Dungeon & Tiny Town)
const GUILD_TILE_KEYS = [
  'floor_stone', 'floor_wood', 'floor_brick', 'door_wood', 'door_arch',
  'bed', 'table', 'stool', 'anvil', 'forge_furnace', 'bookshelf',
  'alchemy_basin', 'chest', 'barrel', 'crate', 'potion_red',
  'potion_blue', 'potion_green', 'sword', 'shield', 'hammer',
  'signpost', 'target_dummy',
];
if (typeof Image !== 'undefined') {
  for (const k of GUILD_TILE_KEYS) {
    getCachedSpriteImg(`assets/pixel_sprites/guild/${k}.png`);
  }
}

function drawGuildKenneyTile(ctx, key, cx, cy, drawSize = 28, alpha = 1) {
  const img = getCachedSpriteImg(`assets/pixel_sprites/guild/${key}.png`);
  if (!img) return false;
  preparePixelContext(ctx);
  if (alpha < 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, Math.round(cx - drawSize / 2), Math.round(cy - drawSize / 2), drawSize, drawSize);
    ctx.restore();
  } else {
    ctx.drawImage(img, Math.round(cx - drawSize / 2), Math.round(cy - drawSize / 2), drawSize, drawSize);
  }
  return true;
}

function fillRoomKenneyFloor(ctx, x, y, w, h, tileKey = 'floor_wood', alpha = 0.22) {
  const img = getCachedSpriteImg(`assets/pixel_sprites/guild/${tileKey}.png`);
  if (!img) return;
  const step = 32;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  preparePixelContext(ctx);
  ctx.globalAlpha = alpha;
  for (let ty = y; ty < y + h; ty += step) {
    for (let tx = x; tx < x + w; tx += step) {
      ctx.drawImage(img, tx, ty, step, step);
    }
  }
  ctx.restore();
}

const STATION_PIXEL_COMPOSITE = {
  gm_bed:            [{ k: 'bed', dx: -10, dy: 0, s: 28 }, { k: 'chest', dx: 14, dy: 2, s: 22 }],
  sim_board:         [{ k: 'table', dx: 0, dy: 2, s: 28 }, { k: 'shield', dx: -8, dy: -4, s: 16 }, { k: 'sword', dx: 8, dy: -4, s: 16 }],
  gm_desk:           [{ k: 'table', dx: -5, dy: 2, s: 26 }, { k: 'bookshelf', dx: 11, dy: -2, s: 22 }],
  mentor_post:       [{ k: 'bookshelf', dx: -12, dy: 0, s: 28 }, { k: 'target_dummy', dx: 13, dy: 1, s: 26 }],
  infirmary:         [{ k: 'bed', dx: -11, dy: 1, s: 28 }, { k: 'potion_red', dx: 13, dy: 2, s: 22 }],
  forge_anvil:       [{ k: 'forge_furnace', dx: -13, dy: -1, s: 28 }, { k: 'anvil', dx: 11, dy: 3, s: 26 }],
  dorm_portal:       [{ k: 'door_arch', dx: -12, dy: 0, s: 28 }, { k: 'bed', dx: 13, dy: 1, s: 24 }],
  comm_board:        [{ k: 'signpost', dx: -10, dy: 0, s: 26 }, { k: 'crate', dx: 12, dy: 2, s: 22 }],
  social_log:        [{ k: 'bookshelf', dx: -8, dy: 0, s: 26 }, { k: 'stool', dx: 12, dy: 4, s: 20 }],
  tactics_tbl:       [{ k: 'table', dx: 0, dy: 2, s: 28 }, { k: 'hammer', dx: 11, dy: -3, s: 18 }],
  front_desk:        [{ k: 'table', dx: -14, dy: 1, s: 26 }, { k: 'table', dx: 10, dy: 1, s: 26 }, { k: 'chest', dx: 24, dy: -1, s: 20 }],
  alchemy_lab:       [{ k: 'alchemy_basin', dx: -10, dy: 0, s: 28 }, { k: 'potion_blue', dx: 11, dy: -2, s: 20 }, { k: 'potion_green', dx: 18, dy: 4, s: 18 }],
  pr_counter:        [{ k: 'table', dx: -9, dy: 2, s: 26 }, { k: 'chest', dx: 12, dy: 1, s: 24 }],
  tavern_door:       [{ k: 'door_wood', dx: -10, dy: 0, s: 26 }, { k: 'barrel', dx: 13, dy: 2, s: 22 }],
  arena_door:        [{ k: 'door_arch', dx: -10, dy: 0, s: 26 }, { k: 'sword', dx: 11, dy: -1, s: 22 }, { k: 'shield', dx: 18, dy: 3, s: 18 }],
  back_to_main:      [{ k: 'door_wood', dx: 0, dy: 0, s: 30 }],
  dorm_upgrade_post: [{ k: 'signpost', dx: -9, dy: 0, s: 26 }, { k: 'crate', dx: 11, dy: 3, s: 22 }],
};

function drawStationPixelArt(ctx, st) {
  const parts = STATION_PIXEL_COMPOSITE[st.id];
  if (!parts) return false;
  let drewAny = false;
  for (const p of parts) {
    if (drawGuildKenneyTile(ctx, p.k, st.x + p.dx, st.y + p.dy, p.s, 1)) {
      drewAny = true;
    }
  }
  return drewAny;
}

const MAIN_HALL_DECOR_PROPS = [
  // GM Room cozy corner
  { k: 'bookshelf', x: 42, y: 52, s: 26 },
  { k: 'stool', x: 242, y: 162, s: 20 },
  // Mentor Training Hall weapon rack & target dummies
  { k: 'target_dummy', x: 344, y: 60, s: 26 },
  { k: 'target_dummy', x: 586, y: 60, s: 26 },
  { k: 'sword', x: 344, y: 162, s: 22 },
  { k: 'shield', x: 366, y: 162, s: 22 },
  // Infirmary extra patient beds & medicine shelf
  { k: 'bed', x: 676, y: 66, s: 26 },
  { k: 'bed', x: 904, y: 66, s: 26 },
  { k: 'potion_red', x: 912, y: 162, s: 20 },
  { k: 'potion_green', x: 892, y: 162, s: 20 },
  // Forge weapon/armor corner, glowing furnace aura & barrels
  { k: 'barrel', x: 44, y: 242, s: 24 },
  { k: 'crate', x: 68, y: 242, s: 24 },
  { k: 'hammer', x: 46, y: 374, s: 22 },
  { k: 'shield', x: 72, y: 374, s: 22 },
  // Main Hall tavern tables, stools & ale barrels
  { k: 'barrel', x: 274, y: 232, s: 24 },
  { k: 'barrel', x: 274, y: 258, s: 24 },
  { k: 'table', x: 332, y: 356, s: 28 },
  { k: 'stool', x: 308, y: 358, s: 20 },
  { k: 'stool', x: 356, y: 358, s: 20 },
  { k: 'table', x: 602, y: 356, s: 28 },
  { k: 'stool', x: 578, y: 358, s: 20 },
  { k: 'stool', x: 626, y: 358, s: 20 },
  // Alchemy shelves & crates
  { k: 'bookshelf', x: 716, y: 236, s: 26 },
  { k: 'potion_blue', x: 916, y: 236, s: 20 },
  { k: 'crate', x: 916, y: 328, s: 24 },
  // PR Office archives
  { k: 'bookshelf', x: 716, y: 400, s: 26 },
  { k: 'chest', x: 916, y: 492, s: 24 },
];

const GM_SPRITE_URL = renderPaperDollDataUrl({
  gender: 'M', age: 'young', skin: '#f5cfa6', hairStyle: 'swept_back', hairColor: '#2c1d11',
  eyeStyle: 'sharp', beard: 'none', tunic: '#274c77', armorType: 'cloth', helmetType: 'none', weaponType: 'none',
});
const ALFRED_SPRITE_URL = renderPaperDollDataUrl({
  gender: 'M', age: 'elder', skin: '#efd0b1', hairStyle: 'swept_back', hairColor: '#d0d5dd',
  eyeStyle: 'gentle', beard: 'mustache', tunic: '#2f3542', armorType: 'cloth', helmetType: 'none', weaponType: 'none',
});
const MEI_SPRITE_URL = renderPaperDollDataUrl({
  gender: 'F', age: 'elder', skin: '#f0cfa8', hairStyle: 'braid', hairColor: '#d9dde2',
  eyeStyle: 'gentle', beard: 'none', tunic: '#3b7a57', armorType: 'cloth', helmetType: 'none', weaponType: 'none',
});

export const HALL_W = 960;
export const HALL_H = 540;

export const PACE_MODES = [
  { id: 'slow', label: '🐢 慢走', speed: 105 },
  { id: 'walk', label: '🚶 走路', speed: 210 },
  { id: 'run',  label: '🏃 奔跑', speed: 340 },
];

// ================= MAP 1: MAIN GUILD HALL (WITH DOORS & SOLID WALLS) =================
export const HALL_ROOMS = [
  { id: 'gm_room',    name: '🛏️ 會長房間',     x: 16,  y: 16,  w: 280, h: 176, floor: '#3e3026', accent: '#cfa04c' },
  { id: 'mentor',     name: '🎓 導師特訓場',   x: 304, y: 16,  w: 320, h: 176, floor: '#342c3c', accent: '#9b7fd1' },
  { id: 'infirmary',  name: '🩹 醫務室',       x: 632, y: 16,  w: 312, h: 176, floor: '#2a3a36', accent: '#58b896' },
  { id: 'forge',      name: '🔨 內建鍛造房',   x: 16,  y: 200, w: 224, h: 204, floor: '#3c2b24', accent: '#e07b39' },
  { id: 'dorm_link',  name: '🚪 後院宿舍長廊', x: 16,  y: 412, w: 224, h: 112, floor: '#2f2923', accent: '#b39570' },
  { id: 'main_hall',  name: '🏛️ 公會中央大廳', x: 248, y: 200, w: 432, h: 324, floor: '#463829', accent: '#d8b46c' },
  { id: 'alchemy',    name: '⚗️ 魔導煉藥房',   x: 688, y: 200, w: 256, h: 156, floor: '#2a3342', accent: '#62a4f5' },
  { id: 'pr_office',  name: '🕵️ 情報部',       x: 688, y: 364, w: 256, h: 160, floor: '#3e3426', accent: '#e5b84b' },
];

// Explicit Doorways carved through room walls (x, y, w, h, orientation)
export const HALL_DOORS = [
  { x: 254, y: 188, w: 44, h: 16, dir: 'h', label: '會長房門' },       // gm_room <-> main_hall
  { x: 440, y: 188, w: 48, h: 16, dir: 'h', label: '特訓場門' },       // mentor <-> main_hall
  { x: 642, y: 188, w: 44, h: 16, dir: 'h', label: '醫務室門' },       // infirmary <-> main_hall
  { x: 236, y: 276, w: 16, h: 48, dir: 'v', label: '鍛造房門' },       // forge <-> main_hall
  { x: 236, y: 444, w: 16, h: 48, dir: 'v', label: '宿舍長廊門' },     // dorm_link <-> main_hall
  { x: 676, y: 260, w: 16, h: 46, dir: 'v', label: '煉藥房門' },       // alchemy <-> main_hall
  { x: 676, y: 422, w: 16, h: 46, dir: 'v', label: '公關室門' },       // pr_office <-> main_hall
];

// Solid interior wall segments leaving gaps strictly at HALL_DOORS
const MAIN_WALL_SEGMENTS = [
  // Horizontal divider y=192..200
  { x: 16,  y: 192, w: 238, h: 8 },
  { x: 298, y: 192, w: 142, h: 8 },
  { x: 488, y: 192, w: 154, h: 8 },
  { x: 686, y: 192, w: 258, h: 8 },
  // Vertical upper dividers
  { x: 296, y: 16,  w: 8,   h: 176 },
  { x: 624, y: 16,  w: 8,   h: 176 },
  // Left vertical divider x=240..248 (between forge/dorm_link and main_hall)
  { x: 240, y: 200, w: 8,   h: 76 },
  { x: 240, y: 324, w: 8,   h: 120 },
  { x: 240, y: 492, w: 8,   h: 32 },
  // Horizontal divider between forge & dorm_link
  { x: 16,  y: 404, w: 224, h: 8 },
  // Right vertical divider x=680..688 (between main_hall and alchemy/pr)
  { x: 680, y: 200, w: 8,   h: 60 },
  { x: 680, y: 306, w: 8,   h: 116 },
  { x: 680, y: 468, w: 8,   h: 56 },
  // Horizontal divider between alchemy & pr_office
  { x: 688, y: 356, w: 256, h: 8 },
];

export const HALL_STATIONS = [
  { id: 'gm_bed',      room: 'gm_room',   x: 68,  y: 84,  w: 58, h: 36, icon: '🛏️', label: '會長床鋪（躺床快轉休整）',   action: 'bed' },
  { id: 'sim_board',   room: 'gm_room',   x: 164, y: 84,  w: 56, h: 38, icon: '♟️', label: '10 槽對戰模擬棋盤',         action: 'simboard' },
  { id: 'gm_desk',     room: 'gm_room',   x: 242, y: 132, w: 46, h: 34, icon: '📜', label: '會長書桌（名簿／月結）',     action: 'payday' },
  { id: 'mentor_post', room: 'mentor',    x: 464, y: 82,  w: 68, h: 34, icon: '🎓', label: '導師特訓黑板（絕學親授）',   action: 'room_mentor' },
  { id: 'infirmary',   room: 'infirmary', x: 788, y: 82,  w: 68, h: 36, icon: '🩹', label: '醫務照護台（梅姨／靜養）',   action: 'room_infirmary' },
  { id: 'forge_anvil', room: 'forge',     x: 118, y: 296, w: 66, h: 42, icon: '🔨', label: '魔導鍛造爐（T1–T7 鍛造）',   action: 'forge' },
  { id: 'dorm_portal', room: 'dorm_link', x: 78,  y: 468, w: 84, h: 38, icon: '🛏️', label: '進入【後院宿舍館】(地圖2)', action: 'enter_dorm_map' },
  { id: 'comm_board',  room: 'main_hall', x: 356, y: 244, w: 64, h: 32, icon: '📜', label: '城鎮素質委託佈告欄',         action: 'commissions' },
  { id: 'social_log',  room: 'main_hall', x: 464, y: 244, w: 58, h: 32, icon: '📖', label: '公會編年史與人際榜',         action: 'social' },
  { id: 'tactics_tbl', room: 'main_hall', x: 572, y: 244, w: 60, h: 32, icon: '⚙️', label: '小隊戰術沙盤（Gambit）',     action: 'gambit' },
  { id: 'front_desk',  room: 'main_hall', x: 464, y: 422, w: 86, h: 30, icon: '🛎️', label: '公會接待前台（訪客窗口）',   action: 'room_front_desk' },
  { id: 'alchemy_lab', room: 'alchemy',   x: 816, y: 274, w: 60, h: 38, icon: '⚗️', label: '魔導煉藥台（15 瓶行囊）',    action: 'room_alchemy' },
  { id: 'pr_counter',  room: 'pr_office', x: 816, y: 438, w: 64, h: 36, icon: '🕵️', label: '情報部櫃檯（15人招募／外交）', action: 'room_pr' },
  { id: 'tavern_door', room: 'main_hall', x: 376, y: 492, w: 74, h: 30, icon: '🚪', label: '公會大門 ➔ 城鎮外出區',      action: 'tavern' },
  { id: 'arena_door',  room: 'main_hall', x: 552, y: 492, w: 74, h: 30, icon: '🏟️', label: '演武側門 ➔ 公會競技場',      action: 'arena' },
];

const DORM_EXIT_STATION = { id: 'back_to_main', x: 886, y: 270, w: 64, h: 52, icon: '🚪', label: '返回公會主本館', action: 'enter_main_map' };
const DORM_UPGRADE_STATION = { id: 'dorm_upgrade_post', x: 886, y: 120, w: 64, h: 42, icon: '🏗️', label: '宿舍擴建名冊（12→60床）', action: 'room_dorm' };

const NPC_CHAT_LINES = [
  '今天結晶市價不錯呢。',
  '等會去特訓場切磋兩招？',
  '會長，隨時可以出發！',
  '這把武器剛保養好。',
  '阿福泡的紅茶真香…',
  '希望這趟別再遇到狂化群了。',
  '聽說 F1 深處有異變前哨。',
];

function getRoomAnchor(role, injured, founderId) {
  if (injured) return { x: 710, y: 120, w: 200, h: 52 };
  if (founderId === 'founder_butler' || role === 'pr') return { x: 718, y: 396, w: 190, h: 96 };
  if (founderId === 'founder_medic' || role === 'infirmary') return { x: 660, y: 74, w: 240, h: 90 };
  if (role === 'forge') return { x: 42, y: 236, w: 165, h: 135 };
  if (role === 'alchemy') return { x: 715, y: 232, w: 195, h: 96 };
  if (role === 'mentor' || role === 'trainee') return { x: 332, y: 66, w: 260, h: 98 };
  return { x: 278, y: 292, w: 372, h: 165 };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function rectCircleCollide(rx, ry, rw, rh, cx, cy, cr) {
  const nx = clamp(cx, rx, rx + rw);
  const ny = clamp(cy, ry, ry + rh);
  return Math.hypot(cx - nx, cy - ny) < cr;
}

/** Generate dynamic grid coordinates for 12..60 individual beds inside Map 2 (Dormitory Wing). */
function buildDormBedSlots(totalBeds) {
  const n = clamp(Number(totalBeds || 12), 12, 60);
  const cols = n <= 12 ? 4 : n <= 24 ? 6 : n <= 38 ? 8 : 10;
  const rows = Math.ceil(n / cols);
  const areaX = 36;
  const areaY = 58;
  const areaW = 788;
  const areaH = 446;
  const cellW = areaW / cols;
  const cellH = areaH / rows;
  const bedW = Math.min(68, Math.max(44, cellW - 18));
  const bedH = Math.min(40, Math.max(26, cellH - 28));
  const slots = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    slots.push({
      index: i,
      x: Math.round(areaX + c * cellW + cellW / 2),
      y: Math.round(areaY + r * cellH + cellH / 2),
      w: Math.round(bedW),
      h: Math.round(bedH),
    });
  }
  return slots;
}

export function initLiveGuildHall(deps) {
  const {
    getGuildHallBridge,
    getGuildRoster,
    getPlayerSquad,
    getReserveSquad,
    isExpeditionActive,
    actions,
  } = deps;

  const canvas = document.getElementById('guildLiveCanvas');
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  const dustParticles = new PixelParticleSystem(80);

  let currentMap = 'main_hall'; // 'main_hall' | 'dormitory_wing'
  let paceIdx = 1; // 0: slow, 1: walk, 2: run
  let hallClockSpeed = 1; // 0 = paused, 1 = 1x (8 min/day = 3 game-min/sec), 2 = 2x, 4 = 4x (8x when sleeping)
  let clockSaveAccum = 0;

  function getClockMinutes() {
    const gs = getGuildHallBridge?.()?.getSynced?.();
    if (!gs) return 480;
    if (typeof gs.clock_minutes !== 'number' || Number.isNaN(gs.clock_minutes)) {
      gs.clock_minutes = 480; // 08:00 morning
    }
    return gs.clock_minutes;
  }

  function formatClockBadge(mins) {
    const m = ((Math.floor(mins) % 1440) + 1440) % 1440;
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    const hour = m / 60;
    const icon = hour >= 5 && hour < 8 ? '🌅' : hour >= 8 && hour < 17 ? '☀️' : hour >= 17 && hour < 20 ? '🌇' : '🌙';
    const sleepTag = gm.sleeping ? ' 💤8x' : '';
    return `${icon} ${hh}:${mm}${sleepTag}`;
  }

  function updateClockHud() {
    const badge = document.getElementById('hudClockBadge');
    if (badge) badge.textContent = formatClockBadge(getClockMinutes());
    document.querySelectorAll('.hud-spd-btn').forEach((btn) => {
      const sp = Number(btn.dataset.speed);
      btn.classList.toggle('gold', !gm.sleeping && sp === hallClockSpeed);
    });
  }

  document.querySelectorAll('.hud-spd-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      gm.sleeping = false;
      hallClockSpeed = Math.max(0, Math.min(4, Number(btn.dataset.speed) || 0));
      updateClockHud();
    });
  });
  const keys = new Set();
  const gm = {
    x: 460,
    y: 360,
    facing: 1,
    bobPhase: 0,
    sleeping: false,
    moveTarget: null, // { x, y, stationId, bedIndex, runOverride }
    bubble: '',
    bubbleTimer: 0,
  };

  const npcActors = new Map();
  const memberSchedules = new Map(); // Single source of physical truth per member: 1 person = 1 place (zero clones!)
  if (typeof window !== 'undefined') {
    window.__getLiveGuildSchedules = () => Array.from(memberSchedules.values());
    window.__isGmSleepingInBed = () => Boolean(gm.sleeping);
  }

  function hashScheduleRoll(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 1000) / 1000;
  }

  function computeMemberSchedule(m, gs, hour, fieldIds, expeditionOut, anyInjured) {
    // L0: Formally dispatched to Gate Expedition -> absent from both Main Hall & Dormitory
    if (expeditionOut && fieldIds.has(m.id)) {
      return { id: m.id, name: m.name, location: 'expedition', roomId: null, shortTag: '遠征中', activityLabel: '🔮 正在界門遠征中' };
    }
    // L1: Injured -> strictly locked in Infirmary (Main Hall)
    if (m.injured) {
      return { id: m.id, name: m.name, location: 'infirmary', roomId: 'infirmary', shortTag: '醫務室', activityLabel: '🩹 正在醫務室靜養' };
    }
    const isNight = hour >= 22 || hour < 7;
    const isEvening = hour >= 18 && hour < 22;
    const slot = Math.floor(hour / 2);
    const r = hashScheduleRoll(`${m.id}:${gs?.day || 1}:${slot}`);
    const strain = Number(m.strain || 0);

    // L2: Assigned Logistics Staff / Founder Staff
    if (m.founder_staff) {
      const room = m.id === 'founder_butler' ? 'pr_office' : 'infirmary';
      return {
        id: m.id, name: m.name, location: 'work_room', roomId: room,
        shortTag: isNight ? '值夜' : '駐崗',
        activityLabel: isNight ? '🕯️ 老臣仍在配房值夜守崗' : '📋 正在本職崗位忙碌',
      };
    }
    if (['forge', 'alchemy', 'mentor', 'pr', 'infirmary', 'trainee'].includes(m.role)) {
      if (isNight) {
        return { id: m.id, name: m.name, location: 'dorm_sleep', roomId: 'dorm', shortTag: '睡覺中', activityLabel: '💤 下班回宿舍熟睡中' };
      }
      const mapRoleRoom = {
        forge: 'forge', alchemy: 'alchemy', mentor: 'mentor', trainee: 'mentor', pr: 'pr_office', infirmary: 'infirmary',
      };
      return {
        id: m.id, name: m.name, location: 'work_room', roomId: mapRoleRoom[m.role] || 'main_hall',
        shortTag: '執勤中', activityLabel: '🛠️ 正在指定後勤房執勤',
      };
    }

    // L3: Idle / Off-Duty Psychological & Circadian Funnel (Wiki 4-Layer + 5 Wishes + Tavern/Casino)
    if (isNight) {
      if (strain >= 35 && r < 0.28) {
        const goCasino = r < 0.13;
        return {
          id: m.id, name: m.name,
          location: goCasino ? 'outside_casino' : 'outside_tavern',
          roomId: null,
          shortTag: goCasino ? '賭場' : '酒館',
          activityLabel: goCasino ? '🎲 壓力太大，深夜溜去賭場試手氣' : '🍺 睡不著，去邊境酒館喝一杯解壓',
        };
      }
      if (r < 0.88) {
        return { id: m.id, name: m.name, location: 'dorm_sleep', roomId: 'dorm', shortTag: '睡覺中', activityLabel: '💤 在自己宿舍床鋪熟睡中' };
      }
      return { id: m.id, name: m.name, location: 'main_hall', roomId: 'main_hall', shortTag: '大廳', activityLabel: '🌙 夜貓子在大廳獨自擦拭裝備' };
    }

    // Daytime (07:00 - 21:59): driven by strain & psychology
    const stressOutBoost = strain >= 30 ? 0.42 : (strain >= 12 ? 0.22 : (isEvening ? 0.24 : 0.12));
    if (r < stressOutBoost) {
      const goCasino = r < stressOutBoost * 0.42;
      return {
        id: m.id, name: m.name,
        location: goCasino ? 'outside_casino' : 'outside_tavern',
        roomId: null,
        shortTag: goCasino ? '賭場' : '酒館',
        activityLabel: goCasino ? '🎲 外出邊境賭場消遣（自費零用錢）' : '🍺 外出邊境酒館小酌放鬆（自費零用錢）',
      };
    }
    const napThreshold = stressOutBoost + (strain >= 25 ? 0.24 : 0.14);
    if (r < napThreshold) {
      return { id: m.id, name: m.name, location: 'dorm_sleep', roomId: 'dorm', shortTag: '午休中', activityLabel: '🛏️ 執行【獨處】心願，在宿舍床鋪補眠' };
    }
    if (anyInjured && r < napThreshold + 0.12) {
      return { id: m.id, name: m.name, location: 'infirmary', roomId: 'infirmary', shortTag: '探病', activityLabel: '💐 執行【探病】心願，去醫務室慰問傷患' };
    }
    // Distribute active daytime hall visitors across Main Hall / Mentor / Forge / Alchemy
    const subRoll = hashScheduleRoll(`room:${m.id}:${gs?.day || 1}:${slot}`);
    if (subRoll < 0.16) {
      return { id: m.id, name: m.name, location: 'main_hall', roomId: 'mentor', shortTag: '切磋', activityLabel: '⚔️ 執行【切磋】心願，在特訓場練武' };
    }
    if (subRoll < 0.28) {
      return { id: m.id, name: m.name, location: 'main_hall', roomId: 'forge', shortTag: '鍛造房', activityLabel: '🔨 到鍛造房保養武器順便聊天' };
    }
    if (subRoll < 0.38) {
      return { id: m.id, name: m.name, location: 'main_hall', roomId: 'alchemy', shortTag: '煉藥房', activityLabel: '⚗️ 去煉藥房串門子看看新藥水' };
    }
    return { id: m.id, name: m.name, location: 'main_hall', roomId: 'main_hall', shortTag: '大廳', activityLabel: '💬 在中央大廳與夥伴交流傾訴' };
  }

  function getRoomAnchorById(roomId) {
    const map = {
      pr_office: { x: 716, y: 392, w: 196, h: 108 },
      infirmary: { x: 660, y: 46,  w: 250, h: 120 },
      forge:     { x: 44,  y: 226, w: 170, h: 150 },
      alchemy:   { x: 716, y: 226, w: 196, h: 108 },
      mentor:    { x: 332, y: 46,  w: 266, h: 120 },
      main_hall: { x: 280, y: 274, w: 368, h: 190 },
    };
    return map[roomId] || map.main_hall;
  }
  let lastClickTime = 0;
  let lastTs = performance.now();
  let rafId = null;

  function isSceneTownActive() {
    const sc = document.getElementById('sceneTown');
    return Boolean(sc && sc.style.display !== 'none');
  }

  function isAnyModalOpen() {
    return Array.from(document.querySelectorAll('.modal-backdrop.open')).some(
      (el) => getComputedStyle(el).display !== 'none'
    );
  }

  function updatePaceUi() {
    document.querySelectorAll('[data-gm-pace]').forEach((btn) => {
      btn.classList.toggle('gold', btn.dataset.gmPace === PACE_MODES[paceIdx].id);
    });
    const ind = document.getElementById('gmPaceLabel');
    if (ind) ind.textContent = `步速：${PACE_MODES[paceIdx].label}（R 切換）`;
  }

  function setPaceById(pid) {
    const idx = PACE_MODES.findIndex((p) => p.id === pid);
    if (idx >= 0) {
      paceIdx = idx;
      updatePaceUi();
    }
  }

  function cyclePace() {
    paceIdx = (paceIdx + 1) % PACE_MODES.length;
    gm.bubble = `切換步速：${PACE_MODES[paceIdx].label}`;
    gm.bubbleTimer = 1.6;
    updatePaceUi();
  }

  function isBlockedByWall(nx, ny) {
    if (nx < 28 || nx > HALL_W - 28 || ny < 28 || ny > HALL_H - 24) return true;
    if (currentMap !== 'main_hall') return false;
    const radius = 9;
    for (const w of MAIN_WALL_SEGMENTS) {
      if (rectCircleCollide(w.x, w.y, w.w, w.h, nx, ny, radius)) return true;
    }
    return false;
  }

  function moveGmWithSlide(dx, dy) {
    const nx = gm.x + dx;
    const ny = gm.y + dy;
    if (!isBlockedByWall(nx, ny)) {
      gm.x = nx;
      gm.y = ny;
      return true;
    }
    let moved = false;
    if (dx !== 0 && !isBlockedByWall(gm.x + dx, gm.y)) {
      gm.x += dx;
      moved = true;
    }
    if (dy !== 0 && !isBlockedByWall(gm.x, gm.y + dy)) {
      gm.y += dy;
      moved = true;
    }
    return moved;
  }

  function openBedAssignModal(bedIndex) {
    const bridge = getGuildHallBridge?.();
    const gs = bridge?.getSynced?.();
    if (!gs) return;
    const assignments = bridge.getBedAssignments?.() || {};
    const curOwnerId = assignments[String(bedIndex)] || '';
    const heroes = (gs.roster || []).filter((m) => !m.founder_staff && m.occupies_bed !== false);

    let modal = document.getElementById('dormBedAssignModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'dormBedAssignModal';
      modal.className = 'modal-backdrop';
      document.body.appendChild(modal);
    }
    const opts = `<option value="">-- 設為空床 --</option>` +
      heroes.map((h) => {
        let curBedTag = '';
        for (const [bk, hid] of Object.entries(assignments)) {
          if (hid === h.id) { curBedTag = `（目前 #${Number(bk) + 1} 號床）`; break; }
        }
        return `<option value="${h.id}" ${h.id === curOwnerId ? 'selected' : ''}>${h.name}${curBedTag}</option>`;
      }).join('');

    modal.innerHTML = `
      <div class="event-book" style="width:min(420px,92vw);border:2px solid #cfa04c;background:#fcf6e6;">
        <div class="event-header">
          <div class="event-title">🛏️ 宿舍 #${bedIndex + 1} 號床位指派</div>
          <button id="btnCloseBedAssign" class="pixel-btn sm">✕</button>
        </div>
        <div style="padding:12px;font-size:12.5px;color:#3d2b16;">
          <div style="margin-bottom:8px;">指定要入住此床位的冒險者（若對方已有他床將自動與原床主互換）：</div>
          <select id="selBedOwner" class="pixel-select" style="width:100%;margin-bottom:10px;">${opts}</select>
          <div style="display:flex;justify-content:flex-end;gap:6px;">
            <button id="btnConfirmBedAssign" class="pixel-btn sm gold">✅ 確認分配床位</button>
          </div>
        </div>
      </div>
    `;
    modal.classList.add('open');
    modal.querySelector('#btnCloseBedAssign')?.addEventListener('click', () => modal.classList.remove('open'));
    modal.querySelector('#btnConfirmBedAssign')?.addEventListener('click', () => {
      const pickedId = modal.querySelector('#selBedOwner')?.value || '';
      bridge.assignHeroToBed?.(bedIndex, pickedId);
      modal.classList.remove('open');
      gm.bubble = pickedId ? `✅ 已更新 #${bedIndex + 1} 號床位！` : `🛏️ 已空出 #${bedIndex + 1} 號床`;
      gm.bubbleTimer = 2.0;
    });
  }

  function syncNpcActors() {
    const bridge = getGuildHallBridge?.();
    const gs = bridge?.getSynced?.();
    const roster = gs?.roster || [];
    const expeditionOut = Boolean(isExpeditionActive?.());
    const fieldIds = expeditionOut
      ? new Set([...(getPlayerSquad?.() || []), ...(getReserveSquad?.() || [])].map((h) => h.id))
      : new Set();
    const curHour = (((getClockMinutes() % 1440) + 1440) % 1440) / 60;
    const anyInjured = roster.some((m) => m.injured);

    const heroSpriteById = new Map();
    for (const h of getGuildRoster?.() || []) {
      const url = h.sprite || (h.appearance ? renderPaperDollDataUrl(h.appearance) : null);
      if (url) heroSpriteById.set(h.id, url);
    }

    const activeMainHallIds = new Set();
    const rosterIdSet = new Set();
    for (const m of roster) {
      rosterIdSet.add(m.id);
      const sched = computeMemberSchedule(m, gs, curHour, fieldIds, expeditionOut, anyInjured);
      memberSchedules.set(m.id, sched);

      // Strictly ONLY render in main_hall if their single physical location is inside main_hall!
      if (!['infirmary', 'work_room', 'main_hall'].includes(sched.location)) {
        continue;
      }
      activeMainHallIds.add(m.id);
      const anchor = getRoomAnchorById(sched.roomId);
      const resolvedSprite = m.id === 'founder_butler'
        ? ALFRED_SPRITE_URL
        : m.id === 'founder_medic'
          ? MEI_SPRITE_URL
          : (heroSpriteById.get(m.id) || null);
      if (resolvedSprite) getCachedSpriteImg(resolvedSprite);
      let actor = npcActors.get(m.id);
      if (!actor) {
        const rx = anchor.x + Math.random() * anchor.w;
        const ry = anchor.y + Math.random() * anchor.h;
        actor = {
          id: m.id,
          name: m.name,
          role: m.role,
          roomId: sched.roomId,
          activityLabel: sched.activityLabel,
          founder: Boolean(m.founder_staff),
          injured: Boolean(m.injured),
          strain: m.strain || 0,
          sprite: resolvedSprite,
          facing: 1,
          bobPhase: Math.random() * Math.PI * 2,
          x: rx,
          y: ry,
          tx: rx,
          ty: ry,
          waitTimer: 1 + Math.random() * 3,
          bubble: '',
          bubbleTimer: 0,
          color: m.founder_staff
            ? '#f5c542'
            : m.role === 'forge'
            ? '#f97316'
            : m.role === 'alchemy'
            ? '#60a5fa'
            : m.role === 'mentor'
            ? '#c084fc'
            : m.role === 'infirmary'
            ? '#34d399'
            : m.role === 'pr'
            ? '#fbbf24'
            : '#a3e635',
        };
        npcActors.set(m.id, actor);
      } else {
        const roomChanged = actor.roomId !== sched.roomId || actor.role !== m.role || actor.injured !== Boolean(m.injured);
        actor.name = m.name;
        actor.role = m.role;
        actor.roomId = sched.roomId;
        actor.activityLabel = sched.activityLabel;
        actor.injured = Boolean(m.injured);
        actor.strain = m.strain || 0;
        if (resolvedSprite) actor.sprite = resolvedSprite;
        if (roomChanged) {
          actor.tx = anchor.x + Math.random() * anchor.w;
          actor.ty = anchor.y + Math.random() * anchor.h;
          actor.waitTimer = 0;
        }
      }
    }
    for (const id of Array.from(npcActors.keys())) {
      if (!activeMainHallIds.has(id)) npcActors.delete(id);
    }
    for (const id of Array.from(memberSchedules.keys())) {
      if (!rosterIdSet.has(id)) memberSchedules.delete(id);
    }
  }

  function findNearestInteractable() {
    if (currentMap === 'dormitory_wing') {
      let best = null;
      let bestDist = 66;
      for (const st of [DORM_EXIT_STATION, DORM_UPGRADE_STATION]) {
        const d = Math.hypot(gm.x - st.x, gm.y - st.y);
        if (d < bestDist) {
          bestDist = d;
          best = { kind: 'station', obj: st, dist: d };
        }
      }
      const bridge = getGuildHallBridge?.();
      const bedInfo = bridge?.getDormBedInfo?.() || { beds: 12 };
      const slots = buildDormBedSlots(bedInfo.beds);
      for (const sl of slots) {
        const d = Math.hypot(gm.x - sl.x, gm.y - sl.y);
        if (d < Math.min(bestDist, 54)) {
          bestDist = d;
          best = { kind: 'dorm_bed', obj: sl, dist: d };
        }
      }
      return best;
    }

    let best = null;
    let bestDist = 72;
    for (const st of HALL_STATIONS) {
      const d = Math.hypot(gm.x - st.x, gm.y - st.y);
      if (d < bestDist) {
        bestDist = d;
        best = { kind: 'station', obj: st, dist: d };
      }
    }
    // Only pick NPC if no room station is right in front of the player (prevents NPCs from blocking counters!)
    if (!best) {
      let npcDist = 48;
      for (const a of npcActors.values()) {
        const d = Math.hypot(gm.x - a.x, gm.y - a.y);
        if (d < npcDist) {
          npcDist = d;
          best = { kind: 'npc', obj: a, dist: d };
        }
      }
    }
    return best;
  }

  function triggerStationAction(st) {
    if (!st) return;
    if (st.action === 'enter_dorm_map') {
      currentMap = 'dormitory_wing';
      gm.x = 835;
      gm.y = 270;
      gm.moveTarget = null;
      gm.bubble = '🛏️ 進入【公會後院宿舍館】（點床可換床主）';
      gm.bubbleTimer = 2.4;
      return;
    }
    if (st.action === 'enter_main_map') {
      currentMap = 'main_hall';
      gm.x = 148;
      gm.y = 468;
      gm.moveTarget = null;
      gm.bubble = '🏛️ 回到公會主本館';
      gm.bubbleTimer = 1.6;
      return;
    }
    if (st.action === 'bed') {
      if (gm.sleeping) {
        gm.sleeping = false;
        gm.bubble = '☀️ 起床伸個懶腰！';
        gm.bubbleTimer = 2.0;
        updateClockHud();
      } else {
        gm.sleeping = true;
        gm.x = st.x;
        gm.y = st.y;
        gm.moveTarget = null;
        gm.bubble = '💤 躺床 8x 加速中…（按 E 或走動隨時起床，按 C 看水晶球）';
        gm.bubbleTimer = 4.0;
        updateClockHud();
      }
      return;
    }
    gm.sleeping = false;
    if (st.action === 'forge') actions.openForge?.();
    else if (st.action === 'tavern') actions.openTavern?.();
    else if (st.action === 'arena') actions.openArena?.();
    else if (st.action === 'gambit') actions.openGambit?.();
    else if (st.action === 'simboard') actions.openGuildHall?.('simboard', 'simboard');
    else if (st.action === 'payday') actions.openGuildHall?.('payday', 'payday');
    else if (st.action === 'commissions') actions.openGuildHall?.('commissions', 'commissions');
    else if (st.action === 'social') actions.openGuildHall?.('social', 'social');
    else if (st.action === 'room_mentor') actions.openGuildHall?.('logistics', 'mentor');
    else if (st.action === 'room_alchemy') actions.openGuildHall?.('logistics', 'alchemy');
    else if (st.action === 'room_infirmary') actions.openGuildHall?.('logistics', 'infirmary');
    else if (st.action === 'room_pr') actions.openGuildHall?.('logistics', 'pr');
    else if (st.action === 'room_front_desk') actions.openGuildHall?.('logistics', 'front_desk');
    else if (st.action === 'room_dorm') actions.openGuildHall?.('logistics', 'dorm');
    else actions.openGuildHall?.('logistics', null);
  }

  function triggerInteract() {
    keys.clear();
    gm.moveTarget = null;
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    if (gm.sleeping) {
      gm.sleeping = false;
      gm.bubble = '☀️ 起床繼續巡館！';
      gm.bubbleTimer = 1.8;
      return;
    }
    const near = findNearestInteractable();
    if (!near) {
      gm.bubble = '（靠近房間設施、床鋪或隊員再按 E 互動）';
      gm.bubbleTimer = 1.5;
      return;
    }
    if (near.kind === 'station') {
      triggerStationAction(near.obj);
    } else if (near.kind === 'dorm_bed') {
      openBedAssignModal(near.obj.index);
    } else if (near.kind === 'npc') {
      const a = near.obj;
      const gs = getGuildHallBridge?.()?.getSynced?.();
      const simM = gs?.roster?.find((x) => x.id === a.id);
      const priorityLine = simM ? getMemberPriorityDialogue(gs, simM) : null;
      const status = priorityLine || a.activityLabel || (a.injured ? '🩹 正在醫務室靜養中' : `壓力 ${a.strain}｜隨時待命！`);
      a.bubble = priorityLine ? `${a.name}：${priorityLine}` : `${a.name}：${status}`;
      a.bubbleTimer = priorityLine ? 5.5 : 3.2;
      gm.bubble = priorityLine ? `⚠️ ${a.name} 似乎心有不滿…` : `👋 向 ${a.name} 致意`;
      gm.bubbleTimer = 1.8;
    }
  }

  function update(dt) {
    if (!isSceneTownActive()) return;
    syncNpcActors();

    // Live RimWorld Guild Hall Clock (1x = 8 real min / game day = 3 game-min / real sec)
    const modalOpen = isAnyModalOpen();
    if (modalOpen && keys.size > 0) {
      keys.clear();
      gm.moveTarget = null;
    }
    if (!modalOpen) {
      const effSpeed = gm.sleeping ? 8 : hallClockSpeed;
      if (effSpeed > 0) {
        const bridge = getGuildHallBridge?.();
        const gs = bridge?.getSynced?.();
        if (gs) {
          if (typeof gs.clock_minutes !== 'number' || Number.isNaN(gs.clock_minutes)) gs.clock_minutes = 480;
          gs.clock_minutes += dt * 3.0 * effSpeed;
          clockSaveAccum += dt;
          if (gs.clock_minutes >= 1440) {
            gs.clock_minutes -= 1440;
            const res = bridge.advanceSingleDay?.();
            if (res?.delivered) {
              gm.bubble = '📜 阿福把【15 人人才名簿】送到會長書桌了！';
              gm.bubbleTimer = 4.0;
            } else {
              gm.bubble = `🌅 迎來第 ${res?.day || gs.day} 天！`;
              gm.bubbleTimer = 2.4;
            }
          }
          if (clockSaveAccum >= 5) {
            clockSaveAccum = 0;
            bridge.saveNow?.();
          }
        }
      }
    }
    updateClockHud();

    if (gm.bubbleTimer > 0) {
      gm.bubbleTimer = Math.max(0, gm.bubbleTimer - dt);
      if (gm.bubbleTimer === 0) gm.bubble = '';
    }

    if (!modalOpen) {
      let vx = 0;
      let vy = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) vy -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) vy += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) vx -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) vx += 1;

      const shiftHeld = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const altHeld = keys.has('AltLeft') || keys.has('AltRight');
      let effPace = PACE_MODES[paceIdx];
      if (shiftHeld) effPace = PACE_MODES[2];
      else if (altHeld) effPace = PACE_MODES[0];

      if (vx !== 0 || vy !== 0) {
        gm.sleeping = false;
        gm.moveTarget = null;
        const len = Math.hypot(vx, vy);
        vx /= len;
        vy /= len;
        moveGmWithSlide(vx * effPace.speed * dt, vy * effPace.speed * dt);
        if (vx !== 0) gm.facing = vx > 0 ? 1 : -1;
        gm.bobPhase += dt * (effPace.id === 'run' ? 16 : effPace.id === 'walk' ? 10 : 6);
        if (effPace.id === 'run' && Math.random() < 0.35) {
          dustParticles.spawn({
            x: gm.x - vx * 6,
            y: gm.y + 8,
            vx: -vx * 18 + (Math.random() - 0.5) * 14,
            vy: -6 - Math.random() * 10,
            size: 3,
            color: '#d8c5a3',
            life: 0.35,
          });
        }
      } else if (gm.moveTarget) {
        const dx = gm.moveTarget.x - gm.x;
        const dy = gm.moveTarget.y - gm.y;
        const dist = Math.hypot(dx, dy);
        const spd = gm.moveTarget.runOverride ? PACE_MODES[2].speed : effPace.speed;
        if (dist <= 12) {
          const stId = gm.moveTarget.stationId;
          const bedIdx = gm.moveTarget.bedIndex;
          gm.moveTarget = null;
          if (typeof bedIdx === 'number') {
            openBedAssignModal(bedIdx);
          } else if (stId) {
            const st = currentMap === 'dormitory_wing'
              ? [DORM_EXIT_STATION, DORM_UPGRADE_STATION].find((s) => s.id === stId)
              : HALL_STATIONS.find((s) => s.id === stId);
            if (st) triggerStationAction(st);
          }
        } else {
          const ok = moveGmWithSlide((dx / dist) * spd * dt, (dy / dist) * spd * dt);
          if (!ok) {
            gm.moveTarget = null; // Stopped gently at wall; player walks through doorway
          } else {
            if (Math.abs(dx) > 1) gm.facing = dx > 0 ? 1 : -1;
            gm.bobPhase += dt * (spd > 280 ? 16 : 10);
          }
        }
      }
    }

    // Autonomous NPC movement inside main_hall
    for (const a of npcActors.values()) {
      if (a.bubbleTimer > 0) {
        a.bubbleTimer = Math.max(0, a.bubbleTimer - dt);
        if (a.bubbleTimer === 0) a.bubble = '';
      }
      if (a.injured) continue;
      const dx = a.tx - a.x;
      const dy = a.ty - a.y;
      const d = Math.hypot(dx, dy);
      if (d > 4) {
        const step = Math.min(d, 48 * dt);
        a.x += (dx / d) * step;
        a.y += (dy / d) * step;
      } else {
        a.waitTimer -= dt;
        if (a.waitTimer <= 0) {
          const anchor = getRoomAnchorById(a.roomId || 'main_hall');
          a.tx = anchor.x + Math.random() * anchor.w;
          a.ty = anchor.y + Math.random() * anchor.h;
          a.waitTimer = 2.5 + Math.random() * 4.5;
          if (!a.bubble && Math.random() < 0.14) {
            a.bubble = NPC_CHAT_LINES[Math.floor(Math.random() * NPC_CHAT_LINES.length)];
            a.bubbleTimer = 3.0;
          }
        }
      }
    }
    dustParticles.update(dt);
  }

  function renderMainHall(pulse, near) {
    ctx.fillStyle = '#1d1712';
    ctx.fillRect(0, 0, HALL_W, HALL_H);

    // 1. Rooms (with Kenney 16x16 CC0 stone/wood pixel floor textures)
    for (const rm of HALL_ROOMS) {
      ctx.fillStyle = rm.floor;
      ctx.fillRect(rm.x, rm.y, rm.w, rm.h);
      const floorTile = (rm.id === 'forge' || rm.id === 'alchemy' || rm.id === 'mentor')
        ? 'floor_brick'
        : (rm.id === 'infirmary' ? 'floor_stone' : 'floor_wood');
      fillRoomKenneyFloor(ctx, rm.x, rm.y, rm.w, rm.h, floorTile, 0.22);
      ctx.strokeStyle = 'rgba(255,255,255,0.035)';
      ctx.lineWidth = 1;
      for (let gx = rm.x + 32; gx < rm.x + rm.w; gx += 32) {
        ctx.beginPath(); ctx.moveTo(gx, rm.y); ctx.lineTo(gx, rm.y + rm.h); ctx.stroke();
      }
      for (let gy = rm.y + 32; gy < rm.y + rm.h; gy += 32) {
        ctx.beginPath(); ctx.moveTo(rm.x, gy); ctx.lineTo(rm.x + rm.w, gy); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(18,14,10,0.82)';
      ctx.fillRect(rm.x + 6, rm.y + 5, 136, 18);
      ctx.fillStyle = '#f5e6c8';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText(rm.name, rm.x + 11, rm.y + 18);
    }

    // 1b. Ambient Room Pixel Props + Warm Forge / Alchemy Glows
    drawWarmLightGlow(ctx, 105, 295, 62, 'rgba(251,146,60,0.28)', pulse * 1.8);
    drawWarmLightGlow(ctx, 806, 274, 54, 'rgba(52,211,153,0.22)', pulse * 1.5);
    for (const dp of MAIN_HALL_DECOR_PROPS) {
      drawGuildKenneyTile(ctx, dp.k, dp.x, dp.y, dp.s, 0.92);
    }

    // 2. Solid Thick Architectural Walls
    ctx.fillStyle = '#110d0a';
    ctx.strokeStyle = '#6e563a';
    ctx.lineWidth = 1.5;
    for (const w of MAIN_WALL_SEGMENTS) {
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeRect(w.x, w.y, w.w, w.h);
    }
    // Outer wall border
    ctx.strokeStyle = '#9c7d54';
    ctx.lineWidth = 3;
    ctx.strokeRect(16, 16, HALL_W - 32, HALL_H - 32);

    // 3. Carved Wooden Doorways & Thresholds (with Kenney pixel door planks)
    for (const dr of HALL_DOORS) {
      ctx.fillStyle = '#6c5132';
      ctx.fillRect(dr.x, dr.y, dr.w, dr.h);
      drawGuildKenneyTile(ctx, 'door_wood', dr.x + dr.w / 2, dr.y + dr.h / 2, 18, 0.85);
      ctx.fillStyle = '#c89b54';
      if (dr.dir === 'h') {
        ctx.fillRect(dr.x, dr.y, 4, dr.h);
        ctx.fillRect(dr.x + dr.w - 4, dr.y, 4, dr.h);
      } else {
        ctx.fillRect(dr.x, dr.y, dr.w, 4);
        ctx.fillRect(dr.x, dr.y + dr.h - 4, dr.w, 4);
      }
    }

    // 4. Interactive Stations (Kenney 16x16 CC0 furniture composites with emoji fallback)
    for (const st of HALL_STATIONS) {
      const isNear = near?.kind === 'station' && near.obj.id === st.id;
      const rx = st.x - st.w / 2;
      const ry = st.y - st.h / 2;
      if (isNear) {
        drawWarmLightGlow(ctx, st.x, st.y, 46, 'rgba(255,216,102,0.48)', pulse * 2);
      }
      ctx.fillStyle = isNear ? 'rgba(92, 68, 34, 0.88)' : 'rgba(34, 26, 19, 0.82)';
      ctx.fillRect(rx, ry, st.w, st.h);
      ctx.strokeStyle = isNear ? '#ffd866' : '#8a6f47';
      ctx.lineWidth = isNear ? 2.5 : 1.5;
      ctx.strokeRect(rx, ry, st.w, st.h);
      if (!drawStationPixelArt(ctx, st)) {
        ctx.font = '18px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(st.icon, st.x, st.y + 6);
      }
      ctx.textAlign = 'center';
      if (st.id === 'gm_desk' && getGuildHallBridge?.()?.hasUnreadDeskDossier?.()) {
        const badgeY = ry - 10 + Math.sin(pulse * 2.5) * 2.5;
        ctx.fillStyle = '#d97706';
        ctx.fillRect(st.x - 36, badgeY - 12, 72, 15);
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 1;
        ctx.strokeRect(st.x - 36, badgeY - 12, 72, 15);
        ctx.fillStyle = '#fffbeb';
        ctx.font = 'bold 9.5px sans-serif';
        ctx.fillText('📜 新名簿！', st.x, badgeY - 1);
      }
      ctx.font = '10px sans-serif';
      ctx.fillStyle = isNear ? '#ffe89e' : '#cbb795';
      ctx.fillText(st.label.split('（')[0], st.x, ry + st.h + 12);
    }
    ctx.textAlign = 'left';

    // 5. NPC members in main_hall (Real Paper-Doll Pixel Sprites)
    for (const a of npcActors.values()) {
      const isNearNpc = near?.kind === 'npc' && near.obj.id === a.id;
      const dxMove = a.tx - a.x;
      if (Math.abs(dxMove) > 1.5) a.facing = dxMove < 0 ? -1 : 1;
      const isMoving = Math.hypot(a.tx - a.x, a.ty - a.y) > 4;
      const bob = isMoving ? Math.sin(pulse * 3 + (a.bobPhase || 0)) * 1.8 : 0;

      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.beginPath();
      ctx.ellipse(a.x, a.y + 12, 11, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();

      const img = getCachedSpriteImg(a.sprite);
      if (img) {
        ctx.save();
        ctx.translate(Math.round(a.x), Math.round(a.y - 4 + bob));
        if (a.facing < 0) ctx.scale(-1, 1);
        ctx.drawImage(img, -18, -20, 36, 36);
        ctx.restore();
      } else {
        ctx.fillStyle = a.color;
        ctx.fillRect(Math.round(a.x - 6), Math.round(a.y - 6 + bob), 12, 14);
        ctx.fillStyle = '#ffe0bd';
        ctx.fillRect(Math.round(a.x - 5), Math.round(a.y - 14 + bob), 10, 8);
      }
      if (isNearNpc) {
        ctx.strokeStyle = '#ffd866';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(Math.round(a.x - 16), Math.round(a.y - 24 + bob), 32, 38);
      }
      ctx.fillStyle = a.founder ? '#ffe58f' : '#f5e6c8';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${a.injured ? '🩹' : ''}${a.name.slice(0, 6)}`, a.x, a.y - 24 + bob);
      if (a.bubble) {
        const bw = Math.min(180, a.bubble.length * 10 + 16);
        const bx = clamp(a.x - bw / 2, 6, HALL_W - bw - 6);
        const by = Math.max(6, a.y - 48);
        ctx.fillStyle = 'rgba(15,20,28,0.88)';
        ctx.fillRect(bx, by, bw, 18);
        ctx.strokeStyle = '#62a4f5';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, by, bw, 18);
        ctx.fillStyle = '#e6f2ff';
        ctx.font = '10.5px sans-serif';
        ctx.fillText(a.bubble.slice(0, 18), bx + bw / 2, by + 13);
      }
    }
    ctx.textAlign = 'left';
  }

  function renderDormitoryWing(pulse, near) {
    const bridge = getGuildHallBridge?.();
    const gs = bridge?.getSynced?.();
    const bedInfo = bridge?.getDormBedInfo?.() || { level: 0, label: '創始木造通鋪', beds: 12, occupied: 0 };
    const assignments = bridge?.getBedAssignments?.() || {};
    const rosterById = new Map((gs?.roster || []).map((m) => [m.id, m]));
    const slots = buildDormBedSlots(bedInfo.beds);

    // Dormitory floor (with Kenney CC0 warm wood floor tiles)
    ctx.fillStyle = '#2b231d';
    ctx.fillRect(16, 16, HALL_W - 32, HALL_H - 32);
    fillRoomKenneyFloor(ctx, 16, 16, 818, HALL_H - 32, 'floor_wood', 0.20);
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    for (let gx = 48; gx < HALL_W - 16; gx += 32) {
      ctx.beginPath(); ctx.moveTo(gx, 16); ctx.lineTo(gx, HALL_H - 16); ctx.stroke();
    }
    for (let gy = 48; gy < HALL_H - 16; gy += 32) {
      ctx.beginPath(); ctx.moveTo(16, gy); ctx.lineTo(HALL_W - 16, gy); ctx.stroke();
    }
    // Right corridor strip
    ctx.fillStyle = '#382d23';
    ctx.fillRect(834, 16, 110, HALL_H - 32);
    fillRoomKenneyFloor(ctx, 834, 16, 110, HALL_H - 32, 'floor_stone', 0.22);
    ctx.strokeStyle = '#b39570';
    ctx.lineWidth = 3;
    ctx.strokeRect(16, 16, HALL_W - 32, HALL_H - 32);

    // Header badge
    ctx.fillStyle = 'rgba(18,14,10,0.85)';
    ctx.fillRect(26, 22, 430, 24);
    ctx.fillStyle = '#ffd980';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(`🛏️ 公會後院宿舍館（Lv.${bedInfo.level} ${bedInfo.label}｜${bedInfo.occupied}/${bedInfo.beds} 床｜點床指定床主）`, 34, 38);

    // Individual Beds + Resting Members
    for (const sl of slots) {
      const ownerId = assignments[String(sl.index)];
      const owner = ownerId ? rosterById.get(ownerId) : null;
      const isNearBed = near?.kind === 'dorm_bed' && near.obj.index === sl.index;
      const rx = sl.x - sl.w / 2;
      const ry = sl.y - sl.h / 2;

      if (isNearBed) {
        drawWarmLightGlow(ctx, sl.x, sl.y, 38, 'rgba(255,216,102,0.42)', pulse * 2);
      }
      // Wooden bed frame + Kenney 16x16 pixel cot texture
      ctx.fillStyle = owner ? '#6e4e2e' : '#3d332a';
      ctx.fillRect(rx, ry, sl.w, sl.h);
      drawGuildKenneyTile(ctx, 'bed', rx + 13, sl.y, Math.min(24, sl.h - 2), 0.92);
      // Pillow
      ctx.fillStyle = '#f3ebd8';
      ctx.fillRect(rx + 4, ry + 5, 10, sl.h - 10);
      // Blanket
      ctx.fillStyle = owner ? (owner.injured ? 'rgba(168,50,50,0.88)' : 'rgba(74,124,89,0.86)') : 'rgba(84,74,66,0.82)';
      ctx.fillRect(rx + 17, ry + 4, sl.w - 21, sl.h - 8);
      if (owner) {
        drawGuildKenneyTile(ctx, 'chest', rx + sl.w - 10, ry + sl.h - 9, 14, 0.85);
      }
      ctx.strokeStyle = isNearBed ? '#ffd866' : '#9c7d54';
      ctx.lineWidth = isNearBed ? 2 : 1;
      ctx.strokeRect(rx, ry, sl.w, sl.h);

      // Strictly ONLY draw sleeping member sprite if their single physical location === 'dorm_sleep' (0 clones!)
      const ownerSched = owner ? memberSchedules.get(owner.id) : null;
      const isActuallySleeping = Boolean(owner && ownerSched?.location === 'dorm_sleep');
      if (isActuallySleeping) {
        const heroRec = (getGuildRoster?.() || []).find((h) => h.id === owner.id);
        const bedSpriteImg = getCachedSpriteImg(heroRec?.sprite || (heroRec?.appearance ? renderPaperDollDataUrl(heroRec.appearance) : null));
        if (bedSpriteImg) {
          ctx.drawImage(bedSpriteImg, Math.round(rx + 6), Math.round(ry + Math.round(sl.h / 2) - 13), 24, 24);
        } else {
          ctx.fillStyle = '#ffe0bd';
          ctx.fillRect(rx + 12, ry + Math.round(sl.h / 2) - 4, 8, 8);
        }
        if (Math.sin(pulse + sl.index) > 0.3) {
          ctx.fillStyle = '#9ad1ff';
          ctx.font = 'bold 9px sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText('zZ', rx + sl.w - 14, ry + 10);
        }
      }

      ctx.textAlign = 'center';
      ctx.font = '9.5px sans-serif';
      ctx.fillStyle = owner ? (isActuallySleeping ? '#ffe89e' : '#b7a994') : '#9a8c78';
      const whereTag = owner && !isActuallySleeping && ownerSched?.shortTag ? `(${ownerSched.shortTag})` : '';
      ctx.fillText(`#${sl.index + 1} ${owner ? owner.name.slice(0, 5) : '空床'}${whereTag}`, sl.x, ry + sl.h + 11);
    }

    // Dormitory stations (Upgrade + Return Door)
    for (const st of [DORM_EXIT_STATION, DORM_UPGRADE_STATION]) {
      const isNear = near?.kind === 'station' && near.obj.id === st.id;
      const rx = st.x - st.w / 2;
      const ry = st.y - st.h / 2;
      if (isNear) drawWarmLightGlow(ctx, st.x, st.y, 44, 'rgba(255,216,102,0.45)', pulse * 2);
      ctx.fillStyle = isNear ? 'rgba(92, 68, 34, 0.88)' : 'rgba(42, 33, 25, 0.84)';
      ctx.fillRect(rx, ry, st.w, st.h);
      ctx.strokeStyle = isNear ? '#ffd866' : '#b39570';
      ctx.lineWidth = isNear ? 2.5 : 1.5;
      ctx.strokeRect(rx, ry, st.w, st.h);
      if (!drawStationPixelArt(ctx, st)) {
        ctx.font = '18px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(st.icon, st.x, st.y + 6);
      }
      ctx.textAlign = 'center';
      ctx.font = '10px sans-serif';
      ctx.fillStyle = isNear ? '#ffe89e' : '#cbb795';
      ctx.fillText(st.label.split('（')[0], st.x, ry + st.h + 12);
    }
    ctx.textAlign = 'left';
  }

  function render() {
    if (!isSceneTownActive()) return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(vw * dpr);
    const targetH = Math.round(vh * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const scale = Math.min(vw / HALL_W, vh / HALL_H);
    const offX = (vw - HALL_W * scale) / 2;
    const offY = (vh - HALL_H * scale) / 2;
    canvas._viewTransform = { scale, offX, offY };

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    preparePixelContext(ctx);
    ctx.fillStyle = '#14100c';
    ctx.fillRect(0, 0, vw, vh);
    ctx.translate(offX, offY);
    ctx.scale(scale, scale);

    const pulse = performance.now() * 0.004;
    const near = findNearestInteractable();

    if (currentMap === 'dormitory_wing') {
      renderDormitoryWing(pulse, near);
    } else {
      renderMainHall(pulse, near);
    }

    // Subtle Day/Night Ambient Lighting & Cozy Night Lanterns
    const curHour = (((getClockMinutes() % 1440) + 1440) % 1440) / 60;
    if (curHour >= 5 && curHour < 8) {
      ctx.fillStyle = 'rgba(255, 206, 130, 0.06)';
      ctx.fillRect(0, 0, HALL_W, HALL_H);
    } else if (curHour >= 17 && curHour < 20) {
      ctx.fillStyle = 'rgba(225, 118, 42, 0.13)';
      ctx.fillRect(0, 0, HALL_W, HALL_H);
    } else if (curHour >= 20 || curHour < 5) {
      ctx.fillStyle = 'rgba(10, 16, 40, 0.34)';
      ctx.fillRect(0, 0, HALL_W, HALL_H);
      if (currentMap === 'main_hall') {
        for (const r of HALL_ROOMS) {
          drawWarmLightGlow(ctx, r.x + r.w / 2, r.y + r.h / 2, Math.min(r.w, r.h) * 0.55, 'rgba(255, 198, 110, 0.22)', pulse);
        }
      } else {
        drawWarmLightGlow(ctx, 440, 270, 260, 'rgba(255, 190, 105, 0.18)', pulse);
      }
    }

    if (gm.moveTarget) {
      ctx.strokeStyle = gm.moveTarget.runOverride ? '#fbbf24' : '#7ee787';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(gm.moveTarget.x, gm.moveTarget.y, 8 + Math.sin(pulse * 3) * 2, 0, Math.PI * 2);
      ctx.stroke();
    }

    dustParticles.render(ctx);

    // Draw Guild Master (Real Paper-Doll Pixel Sprite)
    const bob = gm.sleeping ? 0 : Math.sin(gm.bobPhase) * 2.2;
    drawWarmLightGlow(ctx, gm.x, gm.y, 28, 'rgba(88,166,255,0.34)', pulse);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.ellipse(gm.x, gm.y + 13, 12, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    const gmImg = getCachedSpriteImg(GM_SPRITE_URL);
    if (gmImg) {
      ctx.save();
      ctx.translate(Math.round(gm.x), Math.round(gm.y - 5 + bob));
      if (gm.facing < 0) ctx.scale(-1, 1);
      ctx.drawImage(gmImg, -20, -22, 40, 40);
      ctx.restore();
    } else {
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(Math.round(gm.x - 7), Math.round(gm.y - 6 + bob), 14, 15);
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(Math.round(gm.x - 5), Math.round(gm.y - 15 + bob), 10, 9);
    }
    // Floating portable Gate Crystal Ball at GM's side
    ctx.fillStyle = '#79c0ff';
    ctx.beginPath();
    ctx.arc(gm.x + gm.facing * 13, gm.y - 2 + bob + Math.sin(pulse * 2) * 1.5, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd866';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(gm.sleeping ? '💤 會長（躺床中）' : '👑 會長（你）', gm.x, gm.y - 29 + bob);

    if (gm.bubble) {
      const bw = Math.min(280, gm.bubble.length * 10.5 + 18);
      const bx = clamp(gm.x - bw / 2, 8, HALL_W - bw - 8);
      const by = Math.max(8, gm.y - 48);
      ctx.fillStyle = 'rgba(26,18,10,0.92)';
      ctx.fillRect(bx, by, bw, 20);
      ctx.strokeStyle = '#ffd866';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx, by, bw, 20);
      ctx.fillStyle = '#fff3cf';
      ctx.font = '11px sans-serif';
      ctx.fillText(gm.bubble, bx + bw / 2, by + 14);
    }

    if (near && !gm.sleeping) {
      const promptText = near.kind === 'station'
        ? `[E] 互動：${near.obj.icon} ${near.obj.label}`
        : near.kind === 'dorm_bed'
        ? `[E] 指定／更換 #${near.obj.index + 1} 號床位主人`
        : `[E] 交談：${near.obj.name}`;
      const pw = Math.max(220, promptText.length * 11 + 24);
      const px = (HALL_W - pw) / 2;
      const py = HALL_H - 34;
      ctx.fillStyle = 'rgba(18,14,10,0.92)';
      ctx.fillRect(px, py, pw, 26);
      ctx.strokeStyle = '#ffd866';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px, py, pw, 26);
      ctx.fillStyle = '#ffd866';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(promptText, HALL_W / 2, py + 17);
    }
    ctx.textAlign = 'left';
    ctx.restore();
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    update(dt);
    render();
    rafId = requestAnimationFrame(loop);
  }

  window.addEventListener('keydown', (e) => {
    if (!isSceneTownActive()) return;
    const ae = document.activeElement;
    const tag = ae?.tagName;
    const isVisibleTextField = ae && ae.offsetParent !== null && (
      tag === 'TEXTAREA' ||
      (tag === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(String(ae.type || '').toLowerCase())) ||
      (tag === 'SELECT' && isAnyModalOpen())
    );
    if (isVisibleTextField) return;

    if (e.code === 'KeyC' && !e.ctrlKey && !e.metaKey) {
      const owModal = document.getElementById('overworldModal');
      if (owModal?.classList.contains('open')) {
        document.getElementById('btnOwBackToGuild')?.click();
      } else if (!isAnyModalOpen()) {
        actions.openCrystalBall?.();
      }
      return;
    }
    if (e.code === 'Tab') {
      if (!isAnyModalOpen()) {
        e.preventDefault();
        actions.openRoster?.();
      }
      return;
    }
    if (e.code === 'Escape') {
      keys.clear();
      document.querySelectorAll('.hud-drawer.open').forEach((d) => d.classList.remove('open'));
      document.querySelectorAll('.modal-backdrop.open').forEach((m) => {
        if (m.id === 'overworldModal') document.getElementById('btnOwBackToGuild')?.click();
        else m.classList.remove('open');
      });
      return;
    }
    if (isAnyModalOpen()) return;

    if (e.code === 'KeyR') {
      if (e.repeat) return;
      cyclePace();
      return;
    }
    if (e.code === 'KeyG') {
      if (e.repeat) return;
      keys.clear();
      actions.openGambit?.();
      return;
    }
    if (e.code === 'KeyE' || e.key === 'e' || e.key === 'E' || e.key === 'ㄍ' || e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      if (e.repeat) return;
      triggerInteract();
      return;
    }
    keys.add(e.code);
  }, { capture: true });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });
  window.addEventListener('blur', () => {
    keys.clear();
  });

  canvas.addEventListener('click', (e) => {
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    document.querySelectorAll('.hud-drawer.open').forEach((d) => d.classList.remove('open'));
    if (isAnyModalOpen()) return;
    const rect = canvas.getBoundingClientRect();
    const vt = canvas._viewTransform || { scale: rect.width / HALL_W, offX: 0, offY: 0 };
    const sx = (e.clientX - rect.left - vt.offX) / vt.scale;
    const sy = (e.clientY - rect.top - vt.offY) / vt.scale;
    // Allow clicking directly on the bottom yellow [E] prompt bar to trigger interaction!
    if (sy >= HALL_H - 40 && Math.abs(sx - HALL_W / 2) <= 180 && findNearestInteractable()) {
      triggerInteract();
      return;
    }
    const now = performance.now();
    const isDouble = (now - lastClickTime) < 320;
    lastClickTime = now;

    let hitStation = null;
    let hitBedIdx = null;
    if (currentMap === 'dormitory_wing') {
      for (const st of [DORM_EXIT_STATION, DORM_UPGRADE_STATION]) {
        if (Math.abs(sx - st.x) <= st.w / 2 + 12 && Math.abs(sy - st.y) <= st.h / 2 + 12) {
          hitStation = st;
          break;
        }
      }
      if (!hitStation) {
        const bedInfo = getGuildHallBridge?.()?.getDormBedInfo?.() || { beds: 12 };
        for (const sl of buildDormBedSlots(bedInfo.beds)) {
          if (Math.abs(sx - sl.x) <= sl.w / 2 + 8 && Math.abs(sy - sl.y) <= sl.h / 2 + 8) {
            hitBedIdx = sl.index;
            gm.moveTarget = { x: sl.x, y: clamp(sl.y + sl.h / 2 + 6, 30, HALL_H - 26), bedIndex: sl.index, runOverride: isDouble };
            break;
          }
        }
      }
    } else {
      for (const st of HALL_STATIONS) {
        if (Math.abs(sx - st.x) <= st.w / 2 + 12 && Math.abs(sy - st.y) <= st.h / 2 + 12) {
          hitStation = st;
          break;
        }
      }
    }

    gm.sleeping = false;
    if (hitBedIdx === null) {
      gm.moveTarget = {
        x: clamp(hitStation ? hitStation.x : sx, 30, HALL_W - 30),
        y: clamp(hitStation ? hitStation.y + 18 : sy, 34, HALL_H - 28),
        stationId: hitStation ? hitStation.id : null,
        runOverride: isDouble,
      };
    }
  });

  document.getElementById('btnToggleHudTl')?.addEventListener('click', (e) => {
    const hud = document.getElementById('hudTopLeft');
    if (!hud) return;
    const expanded = hud.classList.toggle('expanded');
    e.currentTarget.textContent = expanded ? '▲ 收合' : '▼ 詳細';
  });

  document.querySelectorAll('[data-gm-pace]').forEach((btn) => {
    btn.addEventListener('click', () => setPaceById(btn.dataset.gmPace));
  });
  document.querySelectorAll('[data-hud-drawer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.hudDrawer;
      const targetEl = document.getElementById(targetId);
      const wasOpen = targetEl?.classList.contains('open');
      document.querySelectorAll('.hud-drawer.open').forEach((d) => d.classList.remove('open'));
      if (targetEl && !wasOpen) targetEl.classList.add('open');
    });
  });
  document.querySelectorAll('.hud-drawer-close').forEach((btn) => {
    btn.addEventListener('click', () => {
      btn.closest('.hud-drawer')?.classList.remove('open');
    });
  });
  document.getElementById('btnPortableCrystal')?.addEventListener('click', () => actions.openCrystalBall?.());
  document.getElementById('btnPortableRoster')?.addEventListener('click', () => actions.openRoster?.());
  document.getElementById('btnPortableGambit')?.addEventListener('click', () => actions.openGambit?.());

  updatePaceUi();
  rafId = requestAnimationFrame(loop);

  return {
    cyclePace,
    setPaceById,
    getCurrentMap: () => currentMap,
    wakeUp: () => { gm.sleeping = false; },
    stop: () => { if (rafId) cancelAnimationFrame(rafId); },
  };
}
