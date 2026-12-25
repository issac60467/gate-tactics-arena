/**
 * Gate Tactics Arena — Pure Player-Facing Web Runtime Shell
 * Scene 1: 3-Page Cold Open (Comic Slot)
 * Scene 2: Border Tavern & Guild Hall Hub (30-Member Roster, Forge, Gambit 2.0, Arena, Sandbox)
 * Scene 3: Crystal Ball 60° Sector Hex Overworld × RimWorld Sub-Map (web/js/overworld_ui.js)
 * Scene 4: Live 15x13 Hex Auto-Battle (Physical Motion, Gambit Editor, Wear/Encumbrance, Telemetry)
 */
import { BattleSession } from './combat_engine.js';
import { initOverworldBridge } from './overworld_ui.js';
import { initGuildHallUI } from './guild_hall_ui.js';
import { formatRecruitFogInfo, assignDefaultSelfExpectation } from './guild_sim_engine.js';
import { initLiveGuildHall } from './guild_live_hall.js';
import { initHeroLoadoutUI } from './hero_loadout_ui.js';
import { initArenaUI } from './arena_ui.js';
import { initDummySandboxUI } from './dummy_sandbox_ui.js';
import {
  syncVaultCrystals,
  addVaultCrystals,
  commitVaultCrystalPayment,
  formatPaymentConfirmText,
  renderCrystalWalletBarHtml,
  planCrystalPayment,
  calcDismantleCrystalReturn,
  GATE_CRYSTAL_ENERGY,
} from './crystal_wallet_ui.js';
import { initCodexUI } from './codex_ui.js';
import { preparePixelContext } from './pixel_renderer.js';
import { collectBattleVirtualCtbTokens, renderVirtualCtbTokenHtml } from './formation_ctb_icons.js';
import { encodeArenaShareCode, decodeAndValidateShareCode } from './arena_share.js';
import {
  ARMOR_CLASSES,
  EQUIP_SLOTS,
  FORGE_TIERS,
  SPECIAL_AFFIXES,
  WEAPON_TYPES,
  forgeEquipment,
  makeStarterEquipment,
  formatEquipSummary,
  getEquipReqNakedSum,
  sanitizeEquipment,
} from './forge_engine.js';
import {
  ALLY_GAMBIT_CONDITIONS,
  ALLY_GAMBIT_TARGETS,
  BEHAVIOR_DESCS,
  BEHAVIOR_LABELS,
  ENEMY_GAMBIT_CONDITIONS,
  ENEMY_GAMBIT_TARGETS,
  GUILD_REP_CURVES,
  HERO_STARTER_SKILLS,
  PERSONALITIES,
  PULL_GAMBIT_TARGETS,
  SELF_GAMBIT_CONDITIONS,
  SELF_GAMBIT_TARGETS,
  STAT_KEYS,
  allocateEvPoint,
  autoAllocateFreePoints,
  syncHeroGuildFreePoints,
  SKILL_CATEGORIES,
  SQUAD_POLICIES,
  SQUAD_POLICY2_OPTIONS,
  SQUAD_TEMPOS,
  MOVE_PREF_OPTIONS,
  PERSONAL_TEMPLATE_LABELS,
  SURVIVAL_DISCIPLINES,
  IDLE_ACTIONS,
  TACTIC_FLAGS,
  getDefaultUnitTactics,
  getSkillAwareGambitPools,
  normalizeGambitRule,
  isHeroTacticsCustomized,
  getReserveApConditionsForSkill,
  isSkillUsableWithWeapon,
  applyGrowthPoints,
  getFloorNakedCap,
  getHeroGrowthSum,
  buildBehaviorPresetGambits,
  buildDefaultGambits,
  computeCombatStats,
  formatSkillTooltip,
  generateTavernBatch,
  getAvailableWeaponSkills,
  gradeStat,
  isAllySupportSkill,
  isPullCtbSkill,
  isSelfBuffSkill,
  refreshHeroStats,
  rollAndApplyMonsterVariant,
} from './formulas.js';
import {
  HEX_DIRS,
  buildHexMap,
  coordKey,
  hexDistance,
  mutateHexMap,
  offsetToCube,
} from './hex_engine.js';
import { generateHumanAppearance, renderCloakedSilhouetteDataUrl, renderPaperDollDataUrl, renderPaperDollPoses } from './paperdoll.js';
import {
  CORE_KEYSTONES,
  MILESTONE_THRESHOLDS,
  SKILL_LIBRARY,
  UNIVERSAL_422_MODULES,
  applySkillBranches,
  checkKeystoneRequirement,
  getAllSkillModules,
  getHeroNakedSum,
  getMaxSkillWeight,
  getSurfacedKeystones,
  getUnlockedKeystoneSlots,
  loadAll90Skills,
} from './skills_talents.js';
import { VfxManager } from './vfx_engine.js';
import {
  buildReplayBlueprint,
  fetchCloudGhostSquads,
  fetchMyCloudGhostReports,
  isSelfUploadedGhost,
  sendCloudBattleLog,
  sendCloudGhostReport,
  uploadCloudGhostSquad,
} from './cloud_sync.js';
import { sanitizeEquipmentAffixes } from './player_legality.js';
import { calcFloorLinearDecayMult } from './guild_sim_engine.js';

// ================= STORY PAGES =================
const INTRO_PAGES = [
  {
    chapter: '序章 1 / 3｜離家出走的富二代',
    img: 'assets/intro/intro_01_runaway.webp',
    text: '受夠了家裡安排好的繼承人課程，你趁著深夜打包了最後一箱私房金幣翻牆逃家——一路逃到界門裂隙最偏遠的邊境小鎮，花光半箱私房錢盤下了一間搖搖欲墜、連招牌都快掉下來的冒險者公會。',
  },
  {
    chapter: '序章 2 / 3｜空蕩蕩的公會大廳與兩位老僕',
    img: 'assets/intro/intro_02_guild.webp',
    text: '推開吱呀作響的木門，只有老管家阿福與老醫婆梅姨跟來替你暫管【公關室】與【醫務室】——兩位老人家最多幫你撐滿首月 30 天，只要你招募到新專才進駐對應房間，他們就會安心交棒告老還鄉！在公會倒閉前，趕緊去邊境酒館招募創始班底吧！',
  },
  {
    chapter: '序章 3 / 3｜踏入邊境酒館',
    img: 'assets/intro/intro_03_tavern.webp',
    text: '推開喧鬧的酒館大門，裡頭坐著來自各地、性格迥異的流浪冒險者。先從 4 批候選人中挑出 8 名合得來的創始夥伴（5 主力＋2 後備出征＋1 名留守接取城鎮委託），馬上動身前往《幽暗森林》打響公會的第一炮！',
  },
];

// ================= ENCOUNTER POOLS (TERRAIN HOME-TURF: 2 FIXED CORE + RANDOM FLEX) =================
const F1_FLEX_EARLY = ['mon_boar', 'mon_cat', 'enemy_oathwood_pup', 'mon_axolotl'];
const F1_FLEX_MID = ['mon_boar', 'mon_cat', 'enemy_oathwood_pup', 'mon_axolotl', 'v1_knight_boar', 'v1_mage_cat', 'v1_rogue_cat_girl'];
const F1_TERRAIN_ENCOUNTERS = [
  { mapId: 'f1_01_forest_clearing', terrainTag: '平地', stageBand: 'early', fixedCore: [['mon_boar', 10, 4], ['mon_cat', 11, 8]], flexCoordsEarly: [[10, 8], [11, 3]], flexCoordsMid: [[10, 8], [11, 3], [12, 6]] },
  { mapId: 'f1_02_twin_trails', terrainTag: '林道', stageBand: 'early', fixedCore: [['v1_knight_boar', 10, 5], ['mon_axolotl', 12, 6]], flexCoordsEarly: [[10, 8], [11, 3]], flexCoordsMid: [[10, 8], [11, 3], [11, 9]] },
  { mapId: 'f1_03_creek_hill', terrainTag: '淺灘', stageBand: 'early', fixedCore: [['v1_mage_cat', 11, 3], ['mon_axolotl', 11, 9]], flexCoordsEarly: [[10, 5], [10, 8]], flexCoordsMid: [[10, 4], [10, 7], [12, 6]] },
  { mapId: 'f1_04_highland_watch', terrainTag: '高台', stageBand: 'mid', fixedCore: [['v1_mage_cat', 11, 3], ['v1_knight_boar', 10, 6]], flexCoordsEarly: [[10, 4], [11, 8]], flexCoordsMid: [[10, 8], [11, 8], [12, 5]] },
  { mapId: 'f1_05_thorn_labyrinth', terrainTag: '石柱', stageBand: 'mid', fixedCore: [['v1_rogue_cat_girl', 10, 4], ['enemy_oathwood_pup', 10, 8]], flexCoordsEarly: [[11, 6], [11, 9]], flexCoordsMid: [[11, 2], [11, 6], [12, 8]] },
];
const F1_ELITE_FLEX_POOL = ['mon_boar', 'mon_cat', 'enemy_oathwood_pup', 'v1_mage_cat', 'v1_rogue_cat_girl'];
const F2_ELITE_FLEX_POOL = ['bar_dog', 'blood_chihuahua', 'longtail_dog', 'glass_cat', 'v1_mage_cat', 'v1_rogue_cat_girl'];
const F2_NORMAL_FLEX_POOL = ['bar_dog', 'blood_chihuahua', 'longtail_dog', 'glass_cat', 'human_cat_wulala', 'construction_axolotl', 'v1_mage_cat', 'v1_rogue_cat_girl'];

function buildTerrainEncounter(tpl, floor, isEarlyF1 = false) {
  const pool = floor === 2 ? F2_NORMAL_FLEX_POOL : (isEarlyF1 ? F1_FLEX_EARLY : F1_FLEX_MID);
  const pickRand = () => pool[Math.floor(Math.random() * pool.length)];
  const flexCoords = isEarlyF1 ? (tpl.flexCoordsEarly || tpl.flexCoords) : (tpl.flexCoordsMid || tpl.flexCoords);
  return {
    ...tpl,
    enemies: [...tpl.fixedCore, ...(flexCoords || []).map(([c, r]) => [pickRand(), c, r])],
  };
}

function buildEliteEncounter(baseEnc, floor) {
  const pool = floor === 2 ? F2_ELITE_FLEX_POOL : F1_ELITE_FLEX_POOL;
  const pickRand = () => pool[Math.floor(Math.random() * pool.length)];
  const fixed = baseEnc.fixedEnemies || baseEnc.enemies;
  const flexCoords = baseEnc.flexCoords || [];
  return {
    ...baseEnc,
    enemies: [...fixed, ...flexCoords.map(([c, r]) => [pickRand(), c, r])],
  };
}

const ELITE_ENCOUNTER = {
  mapId: 'f1_elite_scissor_glade',
  terrainTag: '修枝林',
  fixedEnemies: [['scissor_hand', 10, 6], ['v1_knight_boar', 10, 3], ['mon_axolotl', 12, 6]],
  flexCoords: [[11, 2], [11, 9]],
};
const BOSS_ENCOUNTER = {
  mapId: 'f1_boss_oathwood_den',
  terrainTag: '狂犬巢',
  enemies: [['boss_oathwood_mad_dog', 11, 6], ['v1_knight_boar', 10, 4], ['v1_rogue_cat_girl', 10, 8], ['v1_mage_cat', 12, 3], ['mon_axolotl', 12, 8]],
};

// ================= ENCOUNTER POOLS (AREA 1 FLOOR 2《密林入侵帶》) =================
const F2_TERRAIN_ENCOUNTERS = [
  { mapId: 'f2_01_intrusion_road', terrainTag: '大道', stageBand: 'early', ePolicy: 'focus_support', eTempo: 'push',
    fixedCore: [['bar_dog', 10, 4], ['blood_chihuahua', 11, 8]], flexCoords: [[10, 8], [11, 3], [12, 6]] },
  { mapId: 'f2_04_scaffold_site', terrainTag: '鷹架', stageBand: 'mid', ePolicy: 'focus_dps', eTempo: 'steady',
    fixedCore: [['construction_axolotl', 10, 5], ['glass_cat', 12, 3]], flexCoords: [[10, 8], [11, 9], [12, 6]] },
  { mapId: 'f2_05_alley_brawl', terrainTag: '暗巷', stageBand: 'mid', ePolicy: 'focus_support', eTempo: 'push',
    fixedCore: [['blood_chihuahua', 10, 4], ['longtail_dog', 10, 8]], flexCoords: [[11, 3], [11, 9], [12, 6]] },
  { mapId: 'f2_06_mire_crossing', terrainTag: '雙橋', stageBand: 'early', ePolicy: 'protect_core', eTempo: 'steady',
    fixedCore: [['construction_axolotl', 10, 4], ['human_cat_wulala', 12, 6]], flexCoords: [[10, 8], [11, 3], [11, 9]] },
];
const F2_ELITE_ENCOUNTERS = [
  { name: '五條狗巡邏隊', mapId: 'f2_elite_gojo_sanctum', terrainTag: '咒紋台', ePolicy: 'focus_dps', eTempo: 'steady',
    fixedEnemies: [['gojo_dog', 11, 6], ['construction_axolotl', 10, 4], ['human_cat_wulala', 12, 9]],
    flexCoords: [[10, 8], [12, 3]] },
  { name: '橘虎龍突擊隊', mapId: 'f2_elite_tiger_crater', terrainTag: '焦土峽', ePolicy: 'focus_support', eTempo: 'push',
    fixedEnemies: [['orange_tiger_dragon', 10, 6], ['construction_axolotl', 10, 3], ['human_cat_wulala', 12, 6]],
    flexCoords: [[11, 9], [11, 4]] },
];
const F2_BOSS_ENCOUNTERS = [
  { id: 'boss_pig_duke', label: '豬公爵', mapId: 'f2_02_duke_march', ePolicy: 'focus_dps', eTempo: 'steady',
    enemies: [['boss_pig_duke', 11, 6], ['construction_axolotl', 10, 4], ['bar_dog', 10, 8], ['human_cat_wulala', 12, 4], ['glass_cat', 12, 8]] },
  { id: 'boss_wave_bear', label: '巨浪巨熊', mapId: 'f2_03_rapid_shallows', ePolicy: 'focus_fighter', eTempo: 'push',
    enemies: [['boss_wave_bear', 11, 6], ['blood_chihuahua', 10, 3], ['longtail_dog', 10, 9], ['v1_mage_cat', 12, 4], ['human_cat_wulala', 12, 8]] },
];
const F2_PATROL_POOL = ['bar_dog', 'blood_chihuahua', 'longtail_dog', 'glass_cat', 'human_cat_wulala', 'construction_axolotl'];

const TERRAIN_PALETTE = {
  plain: { fill: '#557a46', stroke: '#3c5930', side: '#3d5a31' },
  bush: { fill: '#335935', stroke: '#223e24', side: '#233e25' },
  hill: { fill: '#8a7352', stroke: '#625036', side: '#59472e' },
  fragile: { fill: '#b08448', stroke: '#7a592d', side: '#735327' },
  basin: { fill: '#466978', stroke: '#2f4954', side: '#2c4652' },
  canyon: { fill: '#2c2233', stroke: '#150f1a', side: '#191220' },
  wall: { fill: '#4a3525', stroke: '#2b1e14', side: '#2e1f14' },
};

// ================= CANVAS GEOMETRY =================
const LOGICAL_W = 1040;
const LOGICAL_H = 740;
const HEX_R = 30;
const HEX_W = Math.sqrt(3) * HEX_R;
const ORIGIN_X = 115;
const ORIGIN_Y = 74;

// ================= STATE =================
const OPENING_FOUNDER_TARGET = 8;
const MAX_DORM_HARD_CAP = 60;
function getCurrentDormBedCap() {
  const cap = guildHallBridge?.getDormBedCap?.();
  return typeof cap === 'number' && cap > 0 ? Math.min(MAX_DORM_HARD_CAP, cap) : 12;
}
const TAVERN_REFRESH_STAGES = 80;
const SAVE_KEY = 'gate_tactics_arena_save_v4';
const OPENING_TAVERN_KEY = 'gate_tactics_opening_tavern_v4';
const LEGACY_SAVE_KEYS = [
  'gate_tactics_arena_save_v1',
  'gate_tactics_arena_save_v2',
  'gate_tactics_arena_save_v3',
  'gate_tactics_arena_active_run_v1',
  'gate_tactics_arena_active_run_v2',
  'gate_tactics_arena_active_run_v3',
  'gate_tactics_opening_tavern_v1',
  'gate_tactics_opening_tavern_v2',
  'gate_tactics_opening_tavern_v3',
];
function purgeLegacyBrowserSaves() {
  try {
    for (const k of LEGACY_SAVE_KEYS) localStorage.removeItem(k);
  } catch { /* ignore storage errors */ }
}
purgeLegacyBrowserSaves();
let introPage = 0;
let tavernCandidates = [];
let tavernRefreshesLeft = 2;
let tavernNeedsFreshBatch = true;
let tavernFromTown = false;
let guildRoster = []; // Up to 30 recruited guild members
let playerSquad = []; // Active 5-member squad (references into guildRoster)
let reserveSquad = []; // Up to 2 reserve members brought into the tower (5+2 = 7-pick-5)
let selectedSwapReserveId = null;

let guildVault = {
  guildName: '邊境冒險者公會',
  materials: 0,
  fruits: 0,
  bossClears: 0,
  maxUnlockedFloor: 1,
  clearedFloors: [],
  clearedStages: [],
  guildFreePtsTotal: 0,
  tutorialStep: 0,
  tutorialDone: false,
  tavernStageProgress: 0,
  inventory: [],
  dispatch: null,
  mailReports: [],
};

function getGuildMaxNakedCap() {
  return getFloorNakedCap(1, guildVault.maxUnlockedFloor || 1);
}

function syncAllRosterGuildFreePoints() {
  const cap = getGuildMaxNakedCap();
  for (const h of guildRoster) {
    syncHeroGuildFreePoints(h, guildVault.guildFreePtsTotal || 0, cap);
  }
}
let currentFloor = 1;
let selectedStartFloor = 1;
let currentFloorBoss = null;

let monsterDb = {};
let eventManifest = [];
let npcGhostSquads = [];

// Ambient forest fireflies for Floor 1 atmosphere (#4)
const forestFireflies = Array.from({ length: 28 }, (_, i) => ({
  x: (i * 173) % LOGICAL_W,
  y: (i * 97) % LOGICAL_H,
  r: 1.5 + (i % 3) * 0.7,
  phase: i * 0.9,
  vx: ((i % 5) - 2) * 0.14,
  vy: -0.12 - (i % 4) * 0.05,
}));

// Run State (Battle Transient Flags)
let runBag = {
  materials: 0,
  fruits: 0,
  nextBattleFirstStrike: false,
  nextBattleEnemyRootPoison: false,
  nextBattleBleedTurns: 0,
  nextBattlePoisonStacks: 0,
  nextCampfireSafe: false,
  frogKingRevenge: false,
};

// Active Battle State
let currentMap = null;
let battle = null;
let activeNode = null;
let selectedUnitId = null;
let hoverKey = null;
let isRunning = false;
let speedMult = 1;
let showedFirstPrepPrompt = false;
let gambitActiveHeroIdx = 0;
let pendingAfterEventBattle = null;

// Visual Animation State (60 FPS Physical Motion + 10-Template VFX)
const spriteCache = new Map();
const visualState = new Map(); // unitId -> { x, y, faceRight, hopY, tilt, lungeX, lungeY, hitFlash, phase }
const vfx = new VfxManager();
let currentAnim = null;
let screenShakeFrames = 0;
let hitStopFrames = 0;
let turnWaitFrames = 0;
let koGhosts = [];
const visualCtb = new Map();
let ctbGlide = null;
let rafId = null;
let bgIntervalId = null;

// ================= DOM REFS =================
const sceneIntro = document.getElementById('sceneIntro');
const sceneTavern = document.getElementById('sceneTavern');
const sceneTown = document.getElementById('sceneTown');
const sceneBattle = document.getElementById('sceneBattle');
const battleTopbar = document.getElementById('battleTopbar');

const canvas = document.getElementById('hexCanvas');
const ctx = canvas.getContext('2d');
preparePixelContext(ctx);
const hintBarEl = document.getElementById('hintBar');
const stageTitleEl = document.getElementById('stageTitle');
const unitDetailEl = document.getElementById('unitDetail');
const allyListEl = document.getElementById('allyList');
const enemyListEl = document.getElementById('enemyList');
const ctbTrackTokensEl = document.getElementById('ctbTrackTokens');
const battleLogEl = document.getElementById('battleLog');
const skillTooltipEl = document.getElementById('skillTooltip');

function bindSkillTooltips(container) {
  container.querySelectorAll('[data-skill-tip]').forEach(el => {
    el.addEventListener('mouseenter', e => {
      skillTooltipEl.textContent = el.dataset.skillTip;
      skillTooltipEl.style.display = 'block';
      positionTooltip(e);
    });
    el.addEventListener('mousemove', positionTooltip);
    el.addEventListener('mouseleave', () => {
      skillTooltipEl.style.display = 'none';
    });
  });
}

function positionTooltip(e) {
  const pad = 14;
  let x = e.clientX + pad;
  let y = e.clientY + pad;
  const rect = skillTooltipEl.getBoundingClientRect();
  if (x + rect.width > window.innerWidth - 10) x = e.clientX - rect.width - pad;
  if (y + rect.height > window.innerHeight - 10) y = e.clientY - rect.height - pad;
  skillTooltipEl.style.left = `${Math.max(8, x)}px`;
  skillTooltipEl.style.top = `${Math.max(8, y)}px`;
}

function setupHiDPICanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(LOGICAL_W * dpr);
  canvas.height = Math.round(LOGICAL_H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  preparePixelContext(ctx);
}
setupHiDPICanvas();

function preloadSprite(path) {
  if (!path || spriteCache.has(path)) return;
  const img = new Image();
  img.src = path;
  spriteCache.set(path, img);
}

function showScene(name) {
  sceneIntro.classList.toggle('active', name === 'intro');
  sceneTavern.classList.toggle('active', name === 'tavern');
  sceneTown.classList.toggle('active', name === 'town');
  sceneBattle.style.display = name === 'battle' ? 'flex' : 'none';
  battleTopbar.style.display = name === 'battle' ? 'flex' : 'none';
}

// ================= SCENE 1: COLD OPEN =================
function renderIntro() {
  const p = INTRO_PAGES[introPage];
  document.getElementById('introChapter').textContent = p.chapter;
  document.getElementById('introComicSlot').innerHTML = `<img src="${p.img}" alt="${p.chapter}" />`;
  document.getElementById('introText').textContent = p.text;
  document.getElementById('btnIntroNext').textContent =
    introPage === INTRO_PAGES.length - 1 ? '前往邊境酒館 ▸' : '下一頁 ▸';
}

document.getElementById('btnIntroNext').addEventListener('click', () => {
  if (introPage < INTRO_PAGES.length - 1) {
    introPage++;
    renderIntro();
  } else {
    openTavern(false);
  }
});
document.getElementById('btnSkipIntro').addEventListener('click', () => openTavern(false));

function getGuildRepLevel() {
  return guildVault.bossClears >= 1 ? 2 : 1;
}

function hydrateSavedHero(h) {
  const app = h.appearance || generateHumanAppearance(h.baseStats || {});
  const syncedSkills = Array.isArray(h.skills)
    ? h.skills.map(sk => HERO_STARTER_SKILLS.find(lat => lat.id === sk.id) || sk)
    : [];
  const rawEq = h.equipment || { weapon: null, armor: null, helmet: null, boots: null, accessory: null };
  const cleanEq = {};
  for (const [k, v] of Object.entries(rawEq)) cleanEq[k] = v ? sanitizeEquipment(v) : null;
  const defTac = getDefaultUnitTactics(h.behaviorMode || 'vanguard');
  const hero = {
    ...h,
    survivalDiscipline: h.survivalDiscipline || defTac.survivalDiscipline,
    seekSupportHpPct: h.seekSupportHpPct !== undefined ? Number(h.seekSupportHpPct) : (defTac.seekSupportHpPct ?? 0),
    idleAction: h.idleAction || defTac.idleAction,
    tacticFlags: { ...defTac.tacticFlags, ...(h.tacticFlags || {}) },
    skills: syncedSkills,
    appearance: app,
    equipment: cleanEq,
    sprite: renderPaperDollDataUrl(app),
  };
  // v0.9.6: Keystone milestones moved to 150 / 250 / 330 -> auto-unequip surplus keystones (refund slot)
  if (Array.isArray(hero.keystones)) {
    const maxKs = getUnlockedKeystoneSlots(hero);
    if (hero.keystones.length > maxKs) hero.keystones = hero.keystones.slice(0, maxKs);
  }
  // Ensure legacy saves get per-hero independent statCaps (sum ≈ totalPotentialCap * 1.25)
  if (!hero.statCaps) {
    const caps = {};
    for (const k of STAT_KEYS) {
      const cur = (hero.baseStats?.[k] || 15) + (hero.evStats?.[k] || 0);
      const baseC = hero.autoStatCap?.[k] ? Math.round(hero.autoStatCap[k] * 1.25) : 70;
      caps[k] = Math.min(110, Math.max(30, cur, Math.min(100, baseC)));
    }
    hero.statCaps = caps;
  }
  refreshHeroStats(hero, false);
  return hero;
}

const DOSSIER_PAGE_SIZE = 5;
let dossierPage = 0;

function saveOpeningTavernState() {
  try {
    const strip = arr => (arr || []).map(h => { const { sprite, ...rest } = h; return rest; });
    localStorage.setItem(OPENING_TAVERN_KEY, JSON.stringify({
      candidates: strip(tavernCandidates),
      refreshesLeft: tavernRefreshesLeft,
      dossierPage,
      roster: strip(guildRoster),
    }));
  } catch {}
}

function loadOpeningTavernState() {
  try {
    const raw = localStorage.getItem(OPENING_TAVERN_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw);
    if (!d || !Array.isArray(d.candidates) || d.candidates.length === 0) return false;
    tavernCandidates = d.candidates.map(hydrateSavedHero);
    tavernRefreshesLeft = typeof d.refreshesLeft === 'number' ? d.refreshesLeft : 0;
    dossierPage = Number(d.dossierPage) || 0;
    guildRoster = Array.isArray(d.roster) ? d.roster.map(hydrateSavedHero) : [];
    playerSquad = guildRoster.slice(0, 5);
    reserveSquad = guildRoster.slice(5, 7);
    return true;
  } catch {
    return false;
  }
}

// ================= SCENE 2: RECRUITMENT DOSSIER (OPENING 20-PERSON 4-PAGE / DESK 15-PERSON 3-PAGE) =================
function openTavern(fromTown = false) {
  tavernFromTown = fromTown;
  showScene('tavern');
  document.getElementById('btnTavernBackTown').style.display = fromTown ? 'inline-block' : 'none';
  const repLv = getGuildRepLevel();
  const repTitle = GUILD_REP_CURVES[repLv - 1]?.title || 'Lv.1 落魄公會';
  const titleEl = document.querySelector('#sceneTavern h2');
  const oddsEl = document.getElementById('tavernOddsBar');

  if (fromTown) {
    if (guildVault.deskDossierMeta) {
      guildVault.deskDossierMeta.unread = false;
      saveGameProgress();
    }
    const meta = guildVault.deskDossierMeta;
    const total = tavernCandidates.length;
    const totalPages = Math.max(1, Math.ceil(total / DOSSIER_PAGE_SIZE));
    titleEl.textContent = `📜 會長書桌：公關室呈交人才名簿（${repTitle}）`;
    if (oddsEl) {
      oddsEl.textContent = total > 0
        ? `📅 第 ${meta?.deliveredDay || '?'} 日送達（經手：${meta?.orderedBy || '公關室'}）｜共 ${total} 位候選人（${totalPages} 頁自由前後翻閱，可隨時回來簽約）`
        : '📭 書桌上尚無公關室呈交的人才名簿！請前往公會右下角【📣 公關室】付費委託招募（1 天後送達 15 人名簿）。';
    }
    dossierPage = Math.max(0, Math.min(dossierPage, totalPages - 1));
  } else {
    titleEl.textContent = `📜 阿福呈交：創始人才應徵名簿（20 人共 4 頁）`;
    if (tavernCandidates.length < 20) {
      if (!loadOpeningTavernState() || tavernCandidates.length < 20) {
        tavernRefreshesLeft = 0;
        dossierPage = 0;
        guildRoster = [];
        playerSquad = [];
        reserveSquad = [];
        // Opening session: 20 candidates across 4 freely browsable pages (guaranteed 1 A-rank)
        tavernCandidates = generateTavernBatch(20, new Set(), repLv, { guaranteeOneA: true });
        saveOpeningTavernState();
      }
    }
    if (oddsEl) {
      oddsEl.textContent = '⭐ 老管家阿福預先整理好 20 位邊境應徵者（保底 1 名 A 級）｜可自由前後翻閱第 1～4 頁比較後，挑滿 8 名創始班底（5 主力＋2 後備＋1 留守）！';
    }
  }
  renderTavern();
}

function getTavernRefreshCost() {
  const lv = getGuildRepLevel();
  return 60 + Math.max(0, lv - 1) * 45;
}

function renderTavern() {
  const grid = document.getElementById('tavernGrid');
  const pagerEl = document.getElementById('dossierPagerBar');
  const OPENING_TARGET = OPENING_FOUNDER_TARGET;
  const dormCap = getCurrentDormBedCap();
  const full = tavernFromTown ? guildRoster.length >= dormCap : guildRoster.length >= OPENING_TARGET;
  const total = tavernCandidates.length;
  const totalPages = Math.max(1, Math.ceil(total / DOSSIER_PAGE_SIZE));
  dossierPage = Math.max(0, Math.min(dossierPage, totalPages - 1));

  if (pagerEl) {
    if (total === 0) {
      pagerEl.innerHTML = '';
    } else {
      const pageBtns = Array.from({ length: totalPages }, (_, p) => `
        <button class="pixel-btn sm ${p === dossierPage ? 'gold' : ''} btn-dossier-page" style="white-space:nowrap;flex-shrink:0;" data-page="${p}">第 ${p + 1} 頁</button>
      `).join('');
      pagerEl.innerHTML = `
        <button id="btnDossierPrev" class="pixel-btn sm" style="white-space:nowrap;flex-shrink:0;" ${dossierPage <= 0 ? 'disabled' : ''}>◀ 上一頁</button>
        ${pageBtns}
        <button id="btnDossierNext" class="pixel-btn sm" style="white-space:nowrap;flex-shrink:0;" ${dossierPage >= totalPages - 1 ? 'disabled' : ''}>下一頁 ▶</button>
      `;
      pagerEl.querySelector('#btnDossierPrev')?.addEventListener('click', () => {
        if (dossierPage > 0) {
          dossierPage--;
          if (!tavernFromTown) saveOpeningTavernState();
          renderTavern();
        }
      });
      pagerEl.querySelector('#btnDossierNext')?.addEventListener('click', () => {
        if (dossierPage < totalPages - 1) {
          dossierPage++;
          if (!tavernFromTown) saveOpeningTavernState();
          renderTavern();
        }
      });
      pagerEl.querySelectorAll('.btn-dossier-page').forEach((b) => {
        b.addEventListener('click', () => {
          dossierPage = Number(b.dataset.page) || 0;
          if (!tavernFromTown) saveOpeningTavernState();
          renderTavern();
        });
      });
    }
  }

  if (total === 0) {
    grid.innerHTML = `
      <div style="grid-column:1/-1;padding:36px 20px;text-align:center;background:rgba(28,22,16,0.75);border:2px dashed #8c6d46;border-radius:10px;color:#e6d5b8;">
        <div style="font-size:24px;margin-bottom:8px;">📭</div>
        <div style="font-size:15px;font-weight:bold;margin-bottom:6px;">會長書桌上目前沒有新的人才名簿</div>
        <div style="font-size:12.5px;color:#cbb795;">請前往公會大廳右下角的【📣 公關室】找阿福或駐守公關官付費委託招募，等待 1 天後就會將 15 人名簿送到書桌上！</div>
      </div>
    `;
  } else {
    const startIdx = dossierPage * DOSSIER_PAGE_SIZE;
    const pageSlice = tavernCandidates.slice(startIdx, startIdx + DOSSIER_PAGE_SIZE);
    const gsForFog = guildHallBridge?.getSynced?.();
    const prStaff = gsForFog?.roster?.find((m) => m.role === 'pr' && !m.injured);
    const effPrScoreForFog = prStaff
      ? (Number(prStaff.baseStats?.CHA || 0) + Number(prStaff.baseStats?.PER || 0) + Number(prStaff.pr_prof || 0))
      : (tavernFromTown ? 0 : 95);
    grid.innerHTML = pageSlice.map((h, localIdx) => {
      const idx = startIdx + localIdx;
      preloadSprite(h.sprite);
      if (!h.self_expectation) h.self_expectation = assignDefaultSelfExpectation(h);
      const fog = formatRecruitFogInfo({
        id: h.id,
        name: h.name,
        total_potential_cap: h.totalPotentialCap || h.total_potential_cap || 220,
        self_expectation: h.self_expectation,
        traits: h.personalities || [],
      }, effPrScoreForFog);
      const statRows = STAT_KEYS.map(k => {
        const cap = h.statCaps?.[k] ?? h.autoStatCap?.[k] ?? 100;
        const g = gradeStat(cap);
        const capTxt = fog.showStatCaps ? `/${cap}` : '/?';
        return `<div class="stat-cell"><span>${k} ${h.baseStats[k]}<span style="color:#8a775d;font-size:10px;">${capTxt}</span></span><span class="${g.cls}">${fog.showStatCaps ? g.grade : '?'}</span></div>`;
      }).join('');
      const visPers = fog.visibleTraits || h.personalities || [];
      const persTags = visPers
        .map(p => `<span class="pers-tag ${persTagClass(p)}" style="cursor:help;" data-skill-tip="${(`【${p.name}】\n${p.desc || ''}`).replace(/"/g, '&quot;')}">${p.name}</span>`)
        .join('') + (fog.hiddenTraitCount > 0 ? `<span class="pers-tag" style="opacity:0.65;">❓隱藏個性×${fog.hiddenTraitCount}</span>` : '');
      const skillTags = h.skills
        .map(s => `<span class="skill-tag" data-skill-tip="${formatSkillTooltip(s).replace(/"/g, '&quot;')}">${s.name}</span>`)
        .join('');

      const btnLabel = h.recruited
        ? '✓ 已簽約入會'
        : full
          ? (tavernFromTown ? '宿舍床位已滿' : '創始 8 人已滿')
          : (tavernFromTown ? '簽約加入公會' : '挑選入創始班底');
      const disabled = h.recruited || full ? 'disabled' : '';

      return `
        <div class="hero-card ${h.recruited ? 'recruited' : ''}">
          <div class="hero-head">
            <img src="${h.sprite}" alt="${h.name}" />
            <div>
              <div class="hero-name">#${idx + 1} ${h.name}</div>
              <div class="hero-sub"><span class="${h.potentialGrade.cls}">${h.potentialGrade.label}</span> ｜ 潛力 ${fog.capDisplay} ｜ HP ${h.derived.max_hp}</div>
              <div style="font-size:11px;color:#5c4529;margin-top:2px;">期許：<b>${fog.expectationDisplay}</b></div>
            </div>
          </div>
          <div class="stat-grid">${statRows}</div>
          <div class="sec-label">個性特性</div>
          <div class="tag-row">${persTags}</div>
          <div class="sec-label">已會技能</div>
          <div class="tag-row">${skillTags}</div>
          <button class="pixel-btn ${h.recruited || full ? '' : 'gold'} btn-recruit" data-idx="${idx}" ${disabled} style="margin-top:auto;">
            ${btnLabel}
          </button>
        </div>
      `;
    }).join('');
  }


  grid.querySelectorAll('.btn-recruit').forEach(btn => {
    btn.addEventListener('click', () => {
      if (tavernFromTown) {
        if (guildRoster.length >= getCurrentDormBedCap()) return;
      } else {
        if (guildRoster.length >= OPENING_TARGET) return;
      }
      const idx = Number(btn.dataset.idx);
      const picked = tavernCandidates[idx];
      if (!picked || picked.recruited) return;
      picked.recruited = true;
      syncHeroGuildFreePoints(picked, guildVault.guildFreePtsTotal || 0, getGuildMaxNakedCap());
      guildRoster.push(picked);
      if (playerSquad.length < 5) playerSquad.push(picked);
      else if (reserveSquad.length < 2) reserveSquad.push(picked);
      if (tavernFromTown) saveGameProgress();
      else saveOpeningTavernState();
      renderTavern();
    });
  });
  bindSkillTooltips(grid);

  const labelEl = document.querySelector('.squad-label');
  if (tavernFromTown) {
    labelEl.innerHTML = `公會宿舍床位（<b id="squadCount">${guildRoster.length}</b> / ${dormCap} 床｜可於宿舍館擴建至 60 床）｜出戰小隊 ${playerSquad.length}/5：`;
    document.getElementById('squadSlots').innerHTML = guildRoster.slice(-6).map(h => `
      <div class="squad-chip">
        <img src="${h.sprite}" alt="${h.name}" />
        <span>${h.name}</span>
      </div>
    `).join('');
  } else {
    labelEl.innerHTML = `已挑選創始隊員（<b id="squadCount">${guildRoster.length}</b> / ${OPENING_TARGET}｜自動編為 5 主力 ＋ 2 後備 ＋ 1 留守委託）：`;
    document.getElementById('squadSlots').innerHTML = guildRoster.map((h, i) => `
      <div class="squad-chip">
        <img src="${h.sprite}" alt="${h.name}" />
        <span>${i < 5 ? '⚔️' : i < 7 ? '🪑' : '📜'}${h.name}</span>
      </div>
    `).join('');
  }

  const btnRefresh = document.getElementById('btnRefreshTavern');
  if (btnRefresh) btnRefresh.style.display = 'none';
  const btnDepart = document.getElementById('btnDepart');
  btnDepart.textContent = tavernFromTown ? '🏰 合上名簿返回會長房' : '🏰 進駐邊境公會（開始新手整備）';
  btnDepart.disabled = tavernFromTown ? false : guildRoster.length < OPENING_TARGET;
}

document.getElementById('btnTavernBackTown').addEventListener('click', () => {
  openTown('已回到公會大廳，可至「公會成員與編隊」自由挑選 5 人出戰！');
});

document.getElementById('btnRefreshTavern').addEventListener('click', () => {
  const full = tavernFromTown ? guildRoster.length >= getCurrentDormBedCap() : guildRoster.length >= OPENING_FOUNDER_TARGET;
  if (full) return;
  if (tavernRefreshesLeft > 0) {
    tavernRefreshesLeft--;
  } else if (tavernFromTown) {
    const cost = getTavernRefreshCost();
    if ((guildVault.materials || 0) < cost) return;
    guildVault.materials -= cost;
  } else {
    return;
  }
  const usedNames = new Set(guildRoster.map(h => h.name));
  // Opening tavern refreshes forbid additional A-rank (only the 1 guaranteed A exists in starter session)
  const opts = tavernFromTown ? {} : { forbidA: true };
  tavernCandidates = generateTavernBatch(5, usedNames, getGuildRepLevel(), opts);
  if (tavernFromTown) saveGameProgress();
  else saveOpeningTavernState();
  renderTavern();
});

document.getElementById('btnDepart').addEventListener('click', () => {
  if (tavernFromTown) {
    openTown(`公會目前共有 ${guildRoster.length} 名成員，可隨時在「公會成員與編隊」調整出戰陣容！`);
  } else {
    if (guildRoster.length < OPENING_FOUNDER_TARGET) return;
    playerSquad = guildRoster.slice(0, 5);
    reserveSquad = guildRoster.slice(5, 7);
    tavernCandidates = [];
    guildVault.deskDossierMeta = null;
    localStorage.removeItem(OPENING_TAVERN_KEY);
    tavernNeedsFreshBatch = true;
    guildVault.tutorialStep = 0;
    guildVault.tutorialDone = false;
    saveGameProgress();
    openTown('🎉 創始 8 人班底（5 主力＋2 後備＋1 留守委託）已進駐邊境公會！老管家阿福與老醫婆梅姨將協助你度過首月 30 天！');
  }
});

// ================= SCENE 2.5: BORDER TOWN / GUILD HUB (#6 + 30-MEMBER ROSTER) =================
let squadTacticsConfig = { policy: 'focus_dps', tempo: 'steady' };

function saveGameProgress() {
  try {
    if (overworldBridge?.exportOverworldSnapshot) {
      const snap = overworldBridge.exportOverworldSnapshot();
      if (snap) guildVault.overworldSnap = snap;
    }
    const payload = {
      v: 1,
      savedAt: new Date().toISOString(),
      vault: guildVault,
      squadTactics: squadTacticsConfig,
      roster: guildRoster.map(h => {
        const { sprite, ...rest } = h; // Re-rendered from appearance on load to keep save tiny
        return rest;
      }),
      squadIds: playerSquad.map(h => h.id),
      reserveIds: reserveSquad.map(h => h.id),
      tavern: {
        candidates: (tavernCandidates || []).map(h => { const { sprite, ...rest } = h; return rest; }),
        refreshesLeft: tavernRefreshesLeft,
        needsFresh: tavernNeedsFreshBatch,
      },
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
    const stampEl = document.getElementById('saveStatusStamp');
    if (stampEl) {
      const now = new Date();
      const t = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
      stampEl.textContent = `💾 已自動存檔 ${t}`;
    }
  } catch {
    // Ignore quota/private-mode storage errors cleanly
  }
}

function loadGameProgress() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.roster) || data.roster.length < 5) return false;
    guildVault = {
      ...(data.vault || {}),
      guildName: (data.vault?.guildName || '').trim() || '邊境冒險者公會',
      materials: data.vault?.materials || 0,
      fruits: data.vault?.fruits || 0,
      bossClears: data.vault?.bossClears || 0,
      maxUnlockedFloor: Math.max(data.vault?.maxUnlockedFloor || 1, (data.vault?.bossClears || 0) >= 1 ? 2 : 1),
      clearedFloors: Array.isArray(data.vault?.clearedFloors)
        ? [...new Set(data.vault.clearedFloors)]
        : ((data.vault?.bossClears || 0) >= 1 ? [1] : []),
      clearedStages: Array.isArray(data.vault?.clearedStages) ? [...new Set(data.vault.clearedStages)] : [],
      guildFreePtsTotal: Number(data.vault?.guildFreePtsTotal) || 0,
      tutorialStep: Number(data.vault?.tutorialStep) || 0,
      tutorialDone: data.vault?.tutorialDone !== undefined
        ? !!data.vault.tutorialDone
        : ((data.vault?.bossClears || 0) >= 1 || (data.vault?.clearedStages?.length || 0) > 0),
      tavernStageProgress: data.vault?.tavernStageProgress || 0,
      inventory: Array.isArray(data.vault?.inventory) ? data.vault.inventory.map(sanitizeEquipment) : [],
      dispatch: data.vault?.dispatch || null,
      mailReports: Array.isArray(data.vault?.mailReports) ? data.vault.mailReports : [],
      deskDossierMeta: data.vault?.deskDossierMeta || null,
      crystals: data.vault?.crystals || null,
      guildSim: data.vault?.guildSim || null,
      tents: typeof data.vault?.tents === 'number' ? data.vault.tents : 2,
      beacons: typeof data.vault?.beacons === 'number' ? data.vault.beacons : 1,
    };
    if (data.squadTactics) {
      squadTacticsConfig = {
        policy: data.squadTactics.policy || 'focus_dps',
        tempo: data.squadTactics.tempo || 'steady',
      };
    }
    guildRoster = data.roster.map(hydrateSavedHero);
    syncAllRosterGuildFreePoints();
    guildVault.dispatch = null;
    for (const h of guildRoster) h.dispatched = false;
    const byId = new Map(guildRoster.map(h => [h.id, h]));
    playerSquad = (data.squadIds || []).map(id => byId.get(id)).filter(h => h && !h.dispatched);
    if (playerSquad.length < 5) {
      const avail = guildRoster.filter(h => !h.dispatched && !playerSquad.includes(h));
      playerSquad = [...playerSquad, ...avail].slice(0, 5);
    }
    const activeSet = new Set(playerSquad.map(h => h.id));
    reserveSquad = (data.reserveIds || []).map(id => byId.get(id)).filter(h => h && !h.dispatched && !activeSet.has(h.id)).slice(0, 2);
    if (data.tavern && Array.isArray(data.tavern.candidates) && guildVault.deskDossierMeta) {
      tavernCandidates = data.tavern.candidates.map(hydrateSavedHero);
      tavernRefreshesLeft = typeof data.tavern.refreshesLeft === 'number' ? data.tavern.refreshesLeft : 0;
      tavernNeedsFreshBatch = !!data.tavern.needsFresh;
    } else {
      // Clear legacy pre-v0.9.39 5-person tavern batch; desk dossier only exists after PR commission delivery!
      tavernCandidates = [];
      tavernNeedsFreshBatch = false;
    }
    return true;
  } catch {
    return false;
  }
}

function recordTavernStageProgress(steps = 1) {
  guildVault.tavernStageProgress = (guildVault.tavernStageProgress || 0) + steps;
  if (guildVault.tavernStageProgress >= TAVERN_REFRESH_STAGES) {
    guildVault.tavernStageProgress -= TAVERN_REFRESH_STAGES;
    tavernNeedsFreshBatch = true;
  }
  saveGameProgress();
}

function openTown(bannerText = '公會運作中——整補小隊、調配戰術，準備好就再次踏入界門裂隙！') {
  stopBattleLoop();
  for (const h of guildRoster) {
    h.hp = h.derived.max_hp;
    h.curMp = h.derived.max_mp;
  }
  saveGameProgress();
  showScene('town');
  document.getElementById('townBanner').textContent = bannerText;
  renderTown();
}

/** 0-Token Hero Build Health Check: detects missing keystones, dormant skills, spare loadout weight, and unspent EV. */
function getHeroBuildWarnings(h) {
  if (!h) return [];
  const warns = [];
  const wt = h.equipment?.weapon?.weaponType || h.appearance?.weaponType || 'greatsword';
  const naked = {};
  let nakedSum = 0;
  for (const k of STAT_KEYS) {
    naked[k] = (h.baseStats?.[k] || 0) + (h.evStats?.[k] || 0);
    nakedSum += naked[k];
  }
  // 1. Dormant weapon-incompatible skills
  const badSkills = (h.skills || []).filter(s => !isSkillUsableWithWeapon(s, wt));
  if (badSkills.length > 0) {
    warns.push({ sev: 'err', short: `休眠技×${badSkills.length}`, msg: `⚠️ 武器不相容休眠技能：${badSkills.map(s => s.name).join('、')}（請至「技能/天賦」替換）` });
  }
  // 2. Unfilled unlocked core keystone slots
  const maxSlots = getUnlockedKeystoneSlots(h);
  const curKs = Array.isArray(h.keystones) ? h.keystones : [];
  if (curKs.length < maxSlots) {
    const elig = CORE_KEYSTONES.filter(ks => !curKs.includes(ks.id) && checkKeystoneRequirement(h, ks).met);
    if (elig.length > 0) {
      warns.push({ sev: 'warn', short: '未裝天賦', msg: `✨ 已解鎖核心天賦槽且有 ${elig.length} 顆可裝備天賦尚未裝備` });
    }
  }
  // 3. Spare skill loadout weight (for extra skill or branch)
  const capW = Math.min(30, Math.floor(nakedSum / 10));
  let usedW = 0;
  let hasUpgradeableBranch = false;
  for (const s of (h.skills || [])) {
    usedW += Number(s.weight) || 0;
    const picked = (h.skillBranches && h.skillBranches[s.id]) || [];
    for (const bid of picked) {
      const b = (s.branches || []).find(x => x.id === bid) || UNIVERSAL_422_MODULES.find(x => x.id === bid);
      if (b) usedW += Number(b.cost) || (b.kind === '質變' ? 2 : 1);
    }
    if ((s.branches || []).length > 0 && picked.length < 2) hasUpgradeableBranch = true;
  }
  const remW = capW - usedW;
  if (remW >= 2 && (hasUpgradeableBranch || (h.skills || []).length < 5)) {
    warns.push({ sev: 'info', short: `餘${remW}點`, msg: `📘 出戰配重尚餘 ${remW} 點（${usedW}/${capW}），可補技能或點分支強化` });
  }
  // 4. Unspent free EV points
  if ((h.evUnspent || 0) > 0) {
    warns.push({ sev: 'info', short: `配點+${h.evUnspent}`, msg: `⬆️ 尚有 ${h.evUnspent} 點自由素質可分配` });
  }
  return warns;
}

const TOWN_TUTORIAL_STEPS = [
  {
    targetBtn: 'btnTownRoster',
    title: '步驟 1 / 4｜👥 認識「5 主力 ＋ 2 後備 ＋ 1 留守」創始 8 人編制',
    desc: '開局已招募 8 位創始成員（前 5 位為主力、第 6–7 位為後備挑夫／輪換、第 8 位留守館內可至【後勤與月結廳】接取城鎮素質委託賺結晶！）。阿福與梅姨暫管公關與醫務室最多 30 天，記得在首月物色新專才接班！',
  },
  {
    targetBtn: 'btnTownRoster',
    title: '步驟 2 / 4｜📚 檢視技能槽與獨立素質上限',
    desc: '在【公會成員與編隊】中點擊任一隊員的「📚 技能/天賦」，即可在配重上限內免費切換 5 格主動技能；留意每位成員六維的「目前/上限」，角色總和素質超過 150 即可解鎖核心天賦！',
  },
  {
    targetBtn: 'btnTownGambit',
    title: '步驟 3 / 4｜⚙️ 設定全隊方針與 Gambit 規則',
    desc: '點擊【小隊戰術整備】可設定全隊方針（如第 1 層 W1/W2 推薦「集火後勤」先拔治療蠑螈），並用一鍵預設或微調各招觸發條件與目標優先序，讓 AI 照你的戰術打！',
  },
  {
    targetBtn: 'btnTownCrystalBall',
    title: '步驟 4 / 4｜🔮 凝視界門水晶球踏入 60° 扇形裂隙',
    desc: '整備完成！點擊【界門水晶球】率領 5 主力＋2 後備踏入第 1 大區《幽暗森林》60° 扇形大地圖，自由採集界門結晶、進駐 RimWorld 子格子紮營並討伐裂隙頭目！',
  },
];

function advanceTownTutorial(expectedStep) {
  if (guildVault.tutorialDone) return;
  if ((guildVault.tutorialStep || 0) === expectedStep) {
    guildVault.tutorialStep = expectedStep + 1;
    if (guildVault.tutorialStep >= TOWN_TUTORIAL_STEPS.length) {
      guildVault.tutorialDone = true;
    }
    saveGameProgress();
    renderTownTutorial();
  }
}

function renderTownTutorial() {
  const card = document.getElementById('townTutorialCard');
  if (!card) return;
  for (const id of ['btnTownRoster', 'btnTownGambit', 'btnTownCrystalBall']) {
    const b = document.getElementById(id);
    if (b) b.style.boxShadow = '';
  }
  if (guildVault.tutorialDone) {
    card.style.display = 'none';
    return;
  }
  const stepIdx = Math.max(0, Math.min(TOWN_TUTORIAL_STEPS.length - 1, guildVault.tutorialStep || 0));
  const st = TOWN_TUTORIAL_STEPS[stepIdx];
  const hl = document.getElementById(st.targetBtn);
  if (hl) hl.style.boxShadow = '0 0 0 3px #f5b942, 0 0 16px rgba(245,185,66,0.75)';
  card.style.display = 'block';
  card.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
      <div style="flex:1;min-width:240px;">
        <div style="font-weight:bold;font-size:13.5px;color:#7a4308;margin-bottom:3px;">🧭 新手公會整備導覽｜${st.title}</div>
        <div style="font-size:12.5px;line-height:1.5;">${st.desc}</div>
      </div>
      <div style="display:flex;gap:6px;align-items:center;">
        <button id="btnTutNext" class="pixel-btn sm gold">${stepIdx < TOWN_TUTORIAL_STEPS.length - 1 ? '下一步 ▶' : '✅ 完成導覽'}</button>
        <button id="btnTutSkip" class="pixel-btn sm">略過教學</button>
      </div>
    </div>
  `;
  document.getElementById('btnTutNext')?.addEventListener('click', () => advanceTownTutorial(stepIdx));
  document.getElementById('btnTutSkip')?.addEventListener('click', () => {
    guildVault.tutorialDone = true;
    saveGameProgress();
    renderTownTutorial();
  });
}

function renderTown() {
  renderTownTutorial();
  const gTitleEl = document.getElementById('townGuildTitle');
  if (gTitleEl) gTitleEl.textContent = `🏰 ${guildVault.guildName || '邊境冒險者公會'}`;
  const repLv = getGuildRepLevel();
  const repCfg = GUILD_REP_CURVES[Math.max(0, Math.min(GUILD_REP_CURVES.length - 1, repLv - 1))];
  const repBadge = document.getElementById('vaultRepBadge');
  if (repBadge && repCfg) {
    const nextHint = repLv === 1
      ? '下一級（Lv.2）：擊敗第 1 層層主【誓木狂犬】解鎖 T2 鍛造與更高酒館 A 級率'
      : repLv === 2
        ? '下一級（Lv.3）：通關第 1 大區後解鎖 S 級招募與 T3 鍛造'
        : `目前聲望已達 Lv.${repLv}（酒館 A 級 ${repCfg.a}% / S 級 ${repCfg.s}%）`;
    repBadge.textContent = `🏅 ${repCfg.title}`;
    repBadge.title = `公會聲望：${repCfg.title}\n酒館招募機率：A 級 ${repCfg.a}% ｜ S 級 ${repCfg.s}%\n鍛造開放上限：T${repLv}\n${nextHint}`;
  }
  syncVaultCrystals(guildVault);
  document.getElementById('vaultMatBadge').textContent = `💎 公會倉庫：${guildVault.materials} 結晶能`;
  document.getElementById('vaultFruitBadge').textContent = `🍎 庫存靈果：${guildVault.fruits}`;
  const dormBedCap = getCurrentDormBedCap();
  document.getElementById('townRosterTitle').textContent = `公會成員與編隊（${guildRoster.length} / ${dormBedCap} 床）`;
  document.getElementById('townForgeTitle').textContent = `魔導作坊（倉庫 ${guildVault.inventory.length} 件）`;
  guildHallBridge?.renderTownStatusStrip();
  const tavCardDesc = document.querySelector('#btnTownTavern .town-card-desc');
  if (tavCardDesc) {
    const freeRef = guildVault.freeTavernRefreshes || 0;
    const refCost = getTavernRefreshCost();
    const ready = tavernNeedsFreshBatch || tavernCandidates.length === 0;
    tavCardDesc.textContent = freeRef > 0
      ? `🎁 持有 ${freeRef} 次免費刷新！進店招募或換一批新冒險者（目前宿舍 ${guildRoster.length}/${dormBedCap} 床）`
      : ready
        ? `✨ 新一批流浪冒險者已到店！進店物色新成員（目前宿舍 ${guildRoster.length}/${dormBedCap} 床）`
        : `店內現有 ${tavernCandidates.length} 位候選冒險者｜可花 ${refCost} 材料刷新客源（宿舍 ${guildRoster.length}/${dormBedCap} 床）`;
  }

  const maxFl = Math.max(guildVault.maxUnlockedFloor || 1, (guildVault.bossClears || 0) >= 1 ? 2 : 1);
  guildVault.maxUnlockedFloor = maxFl;
  if (selectedStartFloor > maxFl) selectedStartFloor = maxFl;
  const crystalBtn = document.getElementById('btnTownCrystalBall');
  if (crystalBtn) {
    crystalBtn.disabled = playerSquad.length !== 5;
    const descEl = crystalBtn.querySelector('.town-card-desc');
    if (descEl) {
      const resTag = reserveSquad.length > 0 ? `（含 🪑 ${reserveSquad.length} 名後備分攤行囊負重）` : '（可於公會名冊額外編入最多 2 名後備挑夫）';
      descEl.innerHTML = playerSquad.length === 5
        ? `5 主力＋2 後備踏入 60° 扇形六角大地圖 × RimWorld 子格子現場 × 10 秒紅燈緩衝${resTag}`
        : `⚠️ 出戰小隊未滿 5 人（目前 ${playerSquad.length} / 5），請先於「公會成員與編隊」挑選成員`;
    }
  }

  const localBar = document.getElementById('localGhostTestBar');
  if (localBar && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    localBar.style.display = 'flex';
    const sel = document.getElementById('localGhostSelect');
    if (sel) {
      const prev = sel.value;
      const opts = [`<option value="random">🎲 隨機匹配（依我方裸體 ±10% 動態縮放）</option>`];
      (npcGhostSquads || []).forEach((g, idx) => {
        const tag = g.isCloud ? '☁️雲端玩家' : '🤖NPC流派';
        opts.push(`<option value="${idx}">${tag}｜${g.name || '陌生小隊'}（${g.squadPolicy || 'max_damage'} / ${g.squadTempo || 'steady'}）</option>`);
      });
      sel.innerHTML = opts.join('');
      if (prev) sel.value = prev;
    }
    const testBtn = document.getElementById('btnLocalGhostTest');
    if (testBtn) testBtn.disabled = playerSquad.length !== 5 || !npcGhostSquads || npcGhostSquads.length === 0;
  }

  const grid = document.getElementById('townSquadGrid');
  grid.innerHTML = playerSquad.map(h => {
    const sks = h.skills
      .map(s => `<span class="skill-tag" data-skill-tip="${formatSkillTooltip(s).replace(/"/g, '&quot;')}">${s.name}</span>`)
      .join('');
    const warns = getHeroBuildWarnings(h);
    const warnHtml = warns.length > 0
      ? `<div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:3px;">${warns.map(w => `<span title="${w.msg.replace(/"/g, '&quot;')}" style="font-size:10px;padding:1px 5px;border-radius:3px;cursor:help;background:${w.sev === 'err' ? '#8c2323' : w.sev === 'warn' ? '#8a5a10' : '#2d4f6e'};color:#fff;">${w.short}</span>`).join('')}</div>`
      : '';
    return `
      <div class="town-hero-mini">
        <div class="town-hero-mini-top">
          <img src="${h.sprite}" alt="${h.name}" />
          <div>
            <div style="font-weight:bold;">${h.name}</div>
            <div style="font-size:11px; color:#9eb09b;"><span class="${h.potentialGrade.cls}">${h.potentialGrade.label}</span> ｜ HP ${h.derived.max_hp}</div>
          </div>
        </div>
        <div style="font-size:11px; color:#cfe0cc;">戰術：${BEHAVIOR_LABELS[h.behaviorMode] || h.behaviorMode}</div>
        <div class="tag-row">${sks}</div>
        ${warnHtml}
      </div>
    `;
  }).join('');

  bindSkillTooltips(grid);
}

// ================= GUILD ROSTER & SQUAD BUILDER MODAL (DORM BEDS + IRREVERSIBLE EV PREVIEW) =================
const pendingEvByHero = {}; // { [heroId]: { STR:0, AGI:0, CON:0, PER:0, MAG:0, CHA:0 } }

function getPendingEvObj(hid) {
  if (!pendingEvByHero[hid]) {
    pendingEvByHero[hid] = { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 };
  }
  return pendingEvByHero[hid];
}

function getPendingEvSum(hid) {
  const p = pendingEvByHero[hid];
  if (!p) return 0;
  return STAT_KEYS.reduce((s, k) => s + Number(p[k] || 0), 0);
}

function openRosterModal() {
  renderRosterModal();
  document.getElementById('rosterModal').classList.add('open');
}

function renderRosterModal() {
  const dormBedCap = getCurrentDormBedCap();
  document.getElementById('rosterModalTitle').textContent = `👥 公會成員與編隊（宿舍床位 ${guildRoster.length} / ${dormBedCap} 床｜可於後勤廳擴建至 60 床）`;
  document.getElementById('rosterActiveCount').textContent = String(playerSquad.length);
  document.getElementById('rosterFruitInfo').textContent = guildVault.fruits > 0
    ? `🍎 倉庫靈果：${guildVault.fruits} 顆（可直接點選成員餵食）`
    : '🍎 倉庫靈果：0 顆';

  const activeIds = new Set(playerSquad.map(h => h.id));
  const reserveIds = new Set(reserveSquad.map(h => h.id));
  const mainChips = playerSquad.map(h => `
    <div class="squad-chip" style="background:#3a4f38; color:#fff;">
      <img src="${h.sprite}" alt="${h.name}" />
      <span>⚔️${h.name}</span>
      <button class="pixel-btn sm btn-roster-remove" data-hid="${h.id}" style="padding:1px 5px;margin-left:2px;">✕</button>
    </div>
  `).join('') || '<span style="font-size:12px; color:#6b5539;">尚未指派任何出戰隊員</span>';
  const resChips = reserveSquad.map(h => `
    <div class="squad-chip" style="background:#5c4a2d; color:#fff3d6;">
      <img src="${h.sprite}" alt="${h.name}" />
      <span>🪑${h.name}</span>
      <button class="pixel-btn sm btn-reserve-remove" data-hid="${h.id}" style="padding:1px 5px;margin-left:2px;">✕</button>
    </div>
  `).join('');
  document.getElementById('rosterActiveChips').innerHTML = mainChips + (resChips ? `<span style="margin:0 4px;color:#8a6d43;font-size:12px;">｜後備(${reserveSquad.length}/2)：</span>${resChips}` : `<span style="margin-left:8px;color:#8a6d43;font-size:11px;">｜🪑後備 ${reserveSquad.length}/2</span>`);

  document.querySelectorAll('.btn-roster-remove').forEach(b => {
    b.addEventListener('click', () => {
      playerSquad = playerSquad.filter(h => h.id !== b.dataset.hid);
      renderRosterModal();
      renderTown();
    });
  });
  document.querySelectorAll('.btn-reserve-remove').forEach(b => {
    b.addEventListener('click', () => {
      reserveSquad = reserveSquad.filter(h => h.id !== b.dataset.hid);
      renderRosterModal();
      renderTown();
    });
  });

  const grid = document.getElementById('rosterGrid');
  const sortKey = document.getElementById('rosterSortKey')?.value || 'default';
  const sortDir = document.getElementById('rosterSortDir')?.value || 'desc';
  const gradeRank = { S: 5, A: 4, B: 3, C: 2, D: 1 };
  const getMetric = (h) => {
    if (sortKey === 'grade') return gradeRank[h.potentialGrade?.grade] || 0;
    if (sortKey === 'sum') return getHeroGrowthSum(h);
    if (STAT_KEYS.includes(sortKey)) return (h.baseStats?.[sortKey] || 0) + (h.evStats?.[sortKey] || 0);
    if (sortKey === 'hp') return h.derived?.max_hp || 0;
    if (sortKey === 'speed') return h.derived?.ctb_speed || 0;
    return 0;
  };
  const getGroup = (h) => activeIds.has(h.id) ? 0 : (reserveIds.has(h.id) ? 1 : 2);
  const sortedRoster = guildRoster.map((h, idx) => ({ h, idx })).sort((a, b) => {
    const ga = getGroup(a.h), gb = getGroup(b.h);
    if (ga !== gb) return ga - gb;
    if (sortKey === 'default') return a.idx - b.idx;
    const diff = getMetric(b.h) - getMetric(a.h);
    return sortDir === 'asc' ? -diff : diff;
  }).map(x => x.h);

  grid.innerHTML = sortedRoster.map(h => {
    const inSquad = activeIds.has(h.id);
    const inReserve = reserveIds.has(h.id);
    const isDispatched = !!h.dispatched;
    const roleBadge = isDispatched
      ? '<span style="background:#5b3b8c;color:#f5ebff;font-size:10px;padding:1px 5px;border-radius:3px;margin-right:4px;">👻派遣中</span>'
      : inSquad
        ? '<span style="background:#2e6b34;color:#fff;font-size:10px;padding:1px 5px;border-radius:3px;margin-right:4px;">⚔️主力</span>'
        : inReserve
          ? '<span style="background:#7a5824;color:#fff3d6;font-size:10px;padding:1px 5px;border-radius:3px;margin-right:4px;">🪑後備</span>'
          : '';
    const isCombatLocked = Boolean(h.locked_from_combat);
    const pend = pendingEvByHero[h.id] || { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 };
    const pendSum = getPendingEvSum(h.id);
    const remUnspent = Math.max(0, Number(h.evUnspent || 0) - pendSum);
    const curNakedSum = STAT_KEYS.reduce((s, k) => s + (h.baseStats[k] || 0) + (h.evStats?.[k] || 0), 0);
    const previewNakedSum = curNakedSum + pendSum;
    const sumCap = Math.min(h.totalPotentialCap || 365, getGuildMaxNakedCap());
    const statLine = STAT_KEYS.map(k => {
      const committed = (h.baseStats[k] || 0) + (h.evStats?.[k] || 0);
      const pvAdd = Number(pend[k] || 0);
      const tot = committed + pvAdd;
      const ev = h.evStats?.[k] || 0;
      const singleCap = h.statCaps?.[k] ?? 100;
      const canPlus = remUnspent > 0 && tot < singleCap && previewNakedSum < sumCap;
      const canMinus = pvAdd > 0;
      return `<span>${k}:${tot}<span style="color:#8a775d;font-size:10px;">/${singleCap}</span>${ev > 0 ? `<b style="color:#2d6a2e;">(+${ev})</b>` : ''}${pvAdd > 0 ? `<b style="color:#b45309;">[預覽+${pvAdd}]</b>` : ''}${canMinus ? `<button class="roster-rename-btn btn-ev-minus" data-hid="${h.id}" data-stat="${k}" style="margin-left:2px;padding:0 4px;">-</button>` : ''}${canPlus ? `<button class="roster-rename-btn btn-ev-plus" data-hid="${h.id}" data-stat="${k}" style="margin-left:2px;padding:0 4px;">+</button>` : ''}</span>`;
    }).join(' ');
    const persTags = h.personalities
      .map(p => `<span class="pers-tag ${persTagClass(p)}" style="cursor:help;" data-skill-tip="${(`【${p.name}】\n${p.desc || ''}`).replace(/"/g, '&quot;')}">${p.name}</span>`)
      .join('');
    const inhSkObj = h.inherited_skill_id ? SKILL_LIBRARY.find(s => s.id === h.inherited_skill_id) : null;
    const inhBadgeHtml = inhSkObj
      ? `<span class="skill-tag" style="background:#5b21b6;color:#fde68a;border-color:#7c3aed;">🌟親授:${inhSkObj.name}</span>`
      : '';
    const skTags = inhBadgeHtml + h.skills
      .map(s => `<span class="skill-tag" data-skill-tip="${formatSkillTooltip(s).replace(/"/g, '&quot;')}">${s.name}</span>`)
      .join('');
    const hWarns = isDispatched ? [] : getHeroBuildWarnings(h);
    const warnLine = hWarns.length > 0
      ? `<div style="margin-top:4px;font-size:11px;color:#8c2a14;background:#fff0d4;border:1px solid #d9a05b;border-radius:4px;padding:3px 6px;">${hWarns.map(w => w.msg).join('<br/>')}</div>`
      : '';

    return `
      <div class="roster-card ${inSquad ? 'in-squad' : ''}">
        <div class="roster-card-head">
          <img src="${h.sprite}" alt="${h.name}" />
          <div style="flex:1;">
            <div class="roster-name-row">
              <span>${roleBadge}${isCombatLocked ? '<span style="background:#4c1d95;color:#fff;font-size:10px;padding:1px 5px;border-radius:3px;margin-right:4px;">🏛️後勤專任</span>' : ''}${h.name}</span>
              <button class="roster-rename-btn" data-hid="${h.id}" title="自由修改名字">✏️ 改名</button>
            </div>
            <div style="font-size:11px; color:#5a452e;">
              <span class="${h.potentialGrade.cls}" style="background:#242d25;padding:1px 5px;border-radius:3px;">${h.potentialGrade.label}</span>
              ｜ HP ${h.derived.max_hp} ｜ 速 ${h.derived.ctb_speed}
              ${(h.evUnspent || 0) > 0 ? `<b style="color:#8a4b08;"> ｜ ✨未配點 ${remUnspent}/${h.evUnspent}（配點確認後不可逆）</b>` : ''}
            </div>
          </div>
        </div>
        <div class="roster-stat-line">${statLine}</div>
        ${pendSum > 0 ? `
          <div style="margin:4px 0;padding:5px 8px;background:#fff7db;border:1.5px solid #d97706;border-radius:5px;display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:11.5px;">
            <span style="color:#78350f;">⚠️ 預覽分配 <b>${pendSum}</b> 點自由素質（套用後不可洗點；技能/天賦/裝備仍可免費重配）</span>
            <div style="display:flex;gap:5px;">
              <button class="pixel-btn sm gold btn-ev-commit" data-hid="${h.id}">✅ 確認配點</button>
              <button class="pixel-btn sm btn-ev-cancel" data-hid="${h.id}">取消</button>
            </div>
          </div>
        ` : ''}
        <div class="tag-row">${persTags}</div>
        <div class="tag-row">${skTags}</div>
        ${warnLine}
        <div class="roster-actions">
          <button class="pixel-btn sm ${inSquad ? '' : 'gold'} btn-roster-toggle" data-hid="${h.id}" ${isDispatched || isCombatLocked || (!inSquad && playerSquad.length >= 5) ? 'disabled' : ''} title="${isCombatLocked ? '此成員已承諾退居二線專任後勤，不可再出戰' : (isDispatched ? '派遣駐守中，請至幽靈派遣視窗提前召回' : '')}">
            ${isCombatLocked ? '🏛️ 已退居後勤' : (isDispatched ? '👻 派遣中' : (inSquad ? '移出主力' : '編入主力'))}
          </button>
          ${!inSquad && !isDispatched && !isCombatLocked ? `<button class="pixel-btn sm btn-reserve-toggle" data-hid="${h.id}" ${!inReserve && reserveSquad.length >= 2 ? 'disabled' : ''}>${inReserve ? '移出後備' : '🪑 編入後備'}</button>` : ''}
          <button class="pixel-btn sm btn-roster-equip" data-hid="${h.id}" ${isDispatched ? 'disabled' : ''}>🛡️ 裝備</button>
          <button class="pixel-btn sm btn-roster-build" data-hid="${h.id}" ${isDispatched ? 'disabled' : ''}>📚 技能/天賦</button>
          ${(h.evUnspent || 0) > 0 && !isDispatched ? `<button class="pixel-btn sm gold btn-ev-auto" data-hid="${h.id}" title="依武器與定位先填入配點預覽，確認無誤再套用">⚡ 預覽建議配點</button>` : ''}
          ${guildVault.fruits > 0 && !isDispatched ? `<button class="pixel-btn sm btn-roster-fruit" data-hid="${h.id}">🍎 靈果 (+3)</button>` : ''}
          ${!inSquad && !inReserve && !isDispatched && guildRoster.length > 5 ? `<button class="pixel-btn sm btn-roster-fire" data-hid="${h.id}" style="margin-left:auto;">解雇</button>` : ''}
        </div>
      </div>
    `;
  }).join('');


  grid.querySelectorAll('.btn-roster-equip').forEach(btn => {
    btn.addEventListener('click', () => openEquipModal(btn.dataset.hid));
  });
  grid.querySelectorAll('.btn-roster-build').forEach(btn => {
    btn.addEventListener('click', () => {
      advanceTownTutorial(1);
      openBuildModal(btn.dataset.hid);
    });
  });

  grid.querySelectorAll('.btn-ev-plus').forEach(btn => {
    btn.addEventListener('click', () => {
      const h = guildRoster.find(x => x.id === btn.dataset.hid);
      if (!h) return;
      const st = btn.dataset.stat;
      const p = getPendingEvObj(h.id);
      const curSum = STAT_KEYS.reduce((s, k) => s + (h.baseStats[k] || 0) + (h.evStats?.[k] || 0), 0) + getPendingEvSum(h.id);
      const sumCap = Math.min(h.totalPotentialCap || 365, getGuildMaxNakedCap());
      const curSingle = (h.baseStats[st] || 0) + (h.evStats?.[st] || 0) + (p[st] || 0);
      const singleCap = h.statCaps?.[st] ?? 100;
      if (getPendingEvSum(h.id) < (h.evUnspent || 0) && curSingle < singleCap && curSum < sumCap) {
        p[st] = (p[st] || 0) + 1;
        renderRosterModal();
      }
    });
  });

  grid.querySelectorAll('.btn-ev-minus').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = getPendingEvObj(btn.dataset.hid);
      const st = btn.dataset.stat;
      if ((p[st] || 0) > 0) {
        p[st] -= 1;
        renderRosterModal();
      }
    });
  });

  grid.querySelectorAll('.btn-ev-auto').forEach(btn => {
    btn.addEventListener('click', () => {
      const h = guildRoster.find(x => x.id === btn.dataset.hid);
      if (!h || (h.evUnspent || 0) <= 0) return;
      const clone = {
        ...h,
        baseStats: { ...h.baseStats },
        evStats: { ...(h.evStats || { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 }) },
        evUnspent: h.evUnspent,
      };
      const beforeEv = { ...clone.evStats };
      autoAllocateFreePoints(clone, getGuildMaxNakedCap());
      const p = getPendingEvObj(h.id);
      for (const k of STAT_KEYS) {
        p[k] = Math.max(0, (clone.evStats[k] || 0) - (beforeEv[k] || 0));
      }
      renderRosterModal();
    });
  });

  grid.querySelectorAll('.btn-ev-commit').forEach(btn => {
    btn.addEventListener('click', () => {
      const h = guildRoster.find(x => x.id === btn.dataset.hid);
      const p = pendingEvByHero[btn.dataset.hid];
      if (!h || !p) return;
      let applied = 0;
      for (const k of STAT_KEYS) {
        const cnt = Number(p[k] || 0);
        for (let i = 0; i < cnt; i++) {
          if (allocateEvPoint(h, k, getGuildMaxNakedCap())) applied++;
        }
      }
      delete pendingEvByHero[h.id];
      if (applied > 0) {
        saveGameProgress();
        renderRosterModal();
        renderTown();
      }
    });
  });

  grid.querySelectorAll('.btn-ev-cancel').forEach(btn => {
    btn.addEventListener('click', () => {
      delete pendingEvByHero[btn.dataset.hid];
      renderRosterModal();
    });
  });

  grid.querySelectorAll('.roster-rename-btn:not(.btn-ev-plus):not(.btn-ev-minus)').forEach(btn => {
    btn.addEventListener('click', () => {
      const h = guildRoster.find(x => x.id === btn.dataset.hid);
      if (!h) return;
      const next = window.prompt('請輸入新的角色名稱（最多 10 字，登錄幽靈小隊時將自動匿名顯示為「陌生冒險家」）：', h.name);
      if (next && next.trim()) {
        h.name = next.trim().slice(0, 10);
        saveGameProgress();
        renderRosterModal();
        renderTown();
      }
    });
  });

  grid.querySelectorAll('.btn-roster-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const h = guildRoster.find(x => x.id === btn.dataset.hid);
      if (!h) return;
      if (playerSquad.some(x => x.id === h.id)) {
        playerSquad = playerSquad.filter(x => x.id !== h.id);
      } else if (playerSquad.length < 5) {
        reserveSquad = reserveSquad.filter(x => x.id !== h.id);
        playerSquad.push(h);
      }
      renderRosterModal();
      renderTown();
    });
  });

  grid.querySelectorAll('.btn-reserve-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const h = guildRoster.find(x => x.id === btn.dataset.hid);
      if (!h) return;
      if (reserveSquad.some(x => x.id === h.id)) {
        reserveSquad = reserveSquad.filter(x => x.id !== h.id);
      } else if (reserveSquad.length < 2 && !playerSquad.some(x => x.id === h.id)) {
        reserveSquad.push(h);
      }
      renderRosterModal();
      renderTown();
    });
  });

  grid.querySelectorAll('.btn-roster-fruit').forEach(btn => {
    btn.addEventListener('click', () => {
      if (guildVault.fruits <= 0) return;
      const h = guildRoster.find(x => x.id === btn.dataset.hid);
      if (!h) return;
      const cap = getFloorNakedCap(1, guildVault.maxUnlockedFloor || 1);
      const hardCap = Math.min(h.totalPotentialCap || 365, cap);
      const curTotal = getHeroGrowthSum(h);
      if (curTotal >= hardCap) {
        document.getElementById('townBanner').textContent = `⚠️ ${h.name} 裸體總和（含未配點）已達上限（${hardCap}），無法繼續服用靈果，請將靈果留給隊內新人或等解鎖更深層！`;
        return;
      }
      guildVault.fruits--;
      h.evUnspent = Number(h.evUnspent || 0) + 1;
      h.hp = h.derived.max_hp;
      h.curMp = h.derived.max_mp;
      saveGameProgress();
      document.getElementById('townBanner').textContent = `🍎 ${h.name} 服下了【界門靈果】，獲得 自由點 +1（目前未配點 ${h.evUnspent}）！`;
      renderRosterModal();
      renderTown();
    });
  });

  grid.querySelectorAll('.btn-roster-fire').forEach(btn => {
    btn.addEventListener('click', () => {
      const h = guildRoster.find(x => x.id === btn.dataset.hid);
      if (!h || playerSquad.some(x => x.id === h.id)) return;
      if (window.confirm(`確定要讓 ${h.name} 離開公會名冊嗎？`)) {
        guildRoster = guildRoster.filter(x => x.id !== h.id);
        renderRosterModal();
        renderTown();
      }
    });
  });

  bindSkillTooltips(grid);
}

/** Serialize active 5-hero squad for offline PvP Ghost Registry (strictly anonymized). */
export function buildAnonymizedGhostBlueprint(squad) {
  return {
    squad_stat_sum: squad.reduce((acc, h) => acc + STAT_KEYS.reduce((s, k) => s + h.baseStats[k], 0), 0),
    members: squad.map(h => ({
      name: '陌生冒險家',
      sprite: h.sprite,
      baseStats: { ...h.baseStats },
      behaviorMode: h.behaviorMode,
      gambits: h.gambits,
      reserveApWhenReady: !!h.reserveApWhenReady,
      inherited_skill_id: h.inherited_skill_id || null,
      skills: h.skills,
    })),
  };
}

let isResettingSave = false;
document.getElementById('btnTownCrystalBall')?.addEventListener('click', () => advanceTownTutorial(3));
document.getElementById('btnResetSave').addEventListener('click', () => {
  if (window.confirm('確定要清除目前公會存檔，從富二代逃家序章重新開始嗎？')) {
    isResettingSave = true;
    guildRoster = [];
    localStorage.removeItem(SAVE_KEY);
    localStorage.removeItem(OPENING_TAVERN_KEY);
    for (const k of LEGACY_SAVE_KEYS) localStorage.removeItem(k);
    window.location.reload();
  }
});
document.getElementById('btnTownRoster').addEventListener('click', () => {
  advanceTownTutorial(0);
  openRosterModal();
});
  document.getElementById('btnCloseRoster').addEventListener('click', () => {
    document.getElementById('rosterModal').classList.remove('open');
    saveGameProgress();
    renderTown();
  });
document.getElementById('rosterSortKey')?.addEventListener('change', () => renderRosterModal());
document.getElementById('rosterSortDir')?.addEventListener('change', () => renderRosterModal());
document.getElementById('btnRosterAutoEquip')?.addEventListener('click', () => {
  if (!playerSquad || playerSquad.length === 0) return;
  let totalSwaps = 0;
  const details = [];
  for (const h of playerSquad) {
    const n = autoEquipHero(h);
    if (n > 0) {
      totalSwaps += n;
      details.push(`${h.name}(${n}件)`);
    }
  }
  if (totalSwaps > 0) {
    saveGameProgress();
    renderRosterModal();
    renderTown();
    window.alert(`⚡ 主力一鍵穿裝完成！共更換 ${totalSwaps} 件更佳裝備：\n${details.join('、')}\n（皆維持原武器類型並符合裸體承載門檻，舊裝已自動退回倉庫）`);
  } else {
    window.alert('目前倉庫沒有比主力 5 人身上更合適或更高階的裝備可替換。');
  }
});
document.getElementById('btnTownGambit').addEventListener('click', () => {
  advanceTownTutorial(2);
  openGambitEditor();
});
document.getElementById('btnTownForge').addEventListener('click', openForgeModal);
document.getElementById('btnTownTavern').addEventListener('click', () => {
  if (guildHallBridge) guildHallBridge.openGuildHallModal('logistics', 'tavern');
  else openTavern(true);
});
const btnLocalGhostTest = document.getElementById('btnLocalGhostTest');
if (btnLocalGhostTest) {
  btnLocalGhostTest.addEventListener('click', () => {
    if (playerSquad.length !== 5 || !npcGhostSquads || npcGhostSquads.length === 0) return;
    const selVal = document.getElementById('localGhostSelect')?.value || 'random';
    const ghost = selVal === 'random'
      ? pickMatchedGhostSquad()
      : pickMatchedGhostSquad(npcGhostSquads[Number(selVal)] || npcGhostSquads[0]);
    if (!ghost) return;
    for (const h of playerSquad) { h.hp = h.derived.max_hp; h.curMp = h.derived.max_mp; }
    currentFloor = selectedStartFloor || 1;
    const testNode = {
      id: 'local_ghost_test',
      col: 5,
      type: 'ghost',
      label: `🧪 本機幽靈測試・${ghost.name || '陌生小隊'}`,
      ghostSquad: ghost,
      isLocalGhostTest: true,
    };
    startNodeBattle(testNode);
  });
}

// ================= ARCANE FORGE MODAL =================
function initForgeSelectors() {
  const slotSel = document.getElementById('forgeSlotSel');
  slotSel.innerHTML = EQUIP_SLOTS.map(s => `<option value="${s.id}">${s.label}</option>`).join('');
  const tierSel = document.getElementById('forgeTierSel');
  const repLv = getGuildRepLevel();
  tierSel.innerHTML = FORGE_TIERS.map(t => {
    const locked = repLv < (t.reqRepLv || 1);
    return `<option value="${t.tier}" ${locked ? 'disabled' : ''}>${t.name}（耗 ${t.cost} 材${locked ? `｜需聲望 Lv.${t.reqRepLv}` : ''}）</option>`;
  }).join('');
  updateForgeSubSelector();
}

function updateForgeSubSelector() {
  const slot = document.getElementById('forgeSlotSel').value;
  const wrap = document.getElementById('forgeSubWrap');
  const subSel = document.getElementById('forgeSubSel');
  if (slot === 'weapon') {
    wrap.style.display = 'inline';
    subSel.innerHTML = WEAPON_TYPES.map(w => `<option value="${w.id}">${w.label}</option>`).join('');
  } else if (slot === 'armor' || slot === 'helmet' || slot === 'boots') {
    wrap.style.display = 'inline';
    subSel.innerHTML = ARMOR_CLASSES.map(a => `<option value="${a.id}">${a.label}</option>`).join('');
  } else {
    wrap.style.display = 'none';
  }
}

function openForgeModal() {
  if (!document.getElementById('forgeSlotSel').options.length) initForgeSelectors();
  document.getElementById('forgeOutput').style.display = 'none';
  renderForgeModal();
  document.getElementById('forgeModal').classList.add('open');
}

function renderForgeModal() {
  const wallet = syncVaultCrystals(guildVault);
  document.getElementById('forgeMatInfo').innerHTML = renderCrystalWalletBarHtml(guildVault);
  document.getElementById('forgeInvCount').textContent = String(guildVault.inventory.length);
  const tierVal = Number(document.getElementById('forgeTierSel').value || 1);
  const tCfg = FORGE_TIERS.find(t => t.tier === tierVal) || FORGE_TIERS[0];
  const isLux = Boolean(document.getElementById('forgeLuxuryChk')?.checked);
  const rawEnergy = tCfg.cost * (GATE_CRYSTAL_ENERGY[tierVal] || 1);
  const bsMod = guildHallBridge
    ? guildHallBridge.getForgeModifiers(rawEnergy)
    : { forgeProf: 0, costDiscountPct: 0, discountedEnergy: rawEnergy, blacksmith: null, isGmProxyEligible: true, isGmProxyBlocked: false };
  const reqEnergy = bsMod.discountedEnergy;
  const payPlan = planCrystalPayment(wallet, reqEnergy, tierVal, isLux);
  const doBtn = document.getElementById('btnDoForge');
  const bsTag = bsMod.blacksmith
    ? (bsMod.costDiscountPct > 0 ? `｜鐵匠省-${Math.round(bsMod.costDiscountPct * 100)}%` : `｜鐵匠:${bsMod.blacksmith.name}`)
    : (bsMod.isGmProxyEligible ? '｜👤會長代班 1/1 最低效率' : '');
  if (bsMod.isGmProxyBlocked) {
    doBtn.textContent = '🚫 今日會長代班額度（0/1）已用罄（請指派駐守鐵匠或隔日再鍛造）';
    doBtn.disabled = true;
  } else {
    doBtn.textContent = isLux
      ? `✨ 奢華鍛造 T${tierVal}（需 T${Math.min(8, tierVal + 1)}+ 共 ${reqEnergy} 能${bsTag}）`
      : `🔨 開始鍛造 T${tierVal}（需 T${tierVal}+ 共 ${reqEnergy} 能${bsTag}）`;
    doBtn.disabled = !payPlan.ok || getGuildRepLevel() < (tCfg.reqRepLv || 1);
  }

  const listEl = document.getElementById('forgeInvList');
  if (guildVault.inventory.length === 0) {
    listEl.innerHTML = '<div style="font-size:12px; color:#6b5539; padding:8px;">倉庫尚無未裝備物品，消耗界門結晶鍛造第一件神裝吧！</div>';
    return;
  }
  listEl.innerHTML = guildVault.inventory.map(eq => {
    const baseCrystals = FORGE_TIERS[(eq.tier || 1) - 1]?.cost || 25;
    const ret = eq.tier <= 0 || eq.isStarter ? { qty: 0, crystalKey: 'T1' } : calcDismantleCrystalReturn(eq.tier, baseCrystals);
    return `
      <div class="gear-card" style="border-left-color:${eq.tierColor};">
        <div>
          <div style="font-weight:bold;">${eq.name}</div>
          <div style="color:#5a452e; margin-top:2px;">${formatEquipSummary(eq)}</div>
        </div>
        <button class="pixel-btn sm btn-salvage-gear" data-eqid="${eq.id}">${ret.qty > 0 ? `拆解 (+${ret.crystalKey}×${ret.qty})` : '丟棄 (0材)'}</button>
      </div>
    `;
  }).join('');


  listEl.querySelectorAll('.btn-salvage-gear').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = guildVault.inventory.findIndex(x => x.id === btn.dataset.eqid);
      if (idx === -1) return;
      const eq = guildVault.inventory[idx];
      const baseCrystals = FORGE_TIERS[(eq.tier || 1) - 1]?.cost || 25;
      const ret = eq.tier <= 0 || eq.isStarter ? { qty: 0, tier: 1 } : calcDismantleCrystalReturn(eq.tier, baseCrystals);
      guildVault.inventory.splice(idx, 1);
      if (ret.qty > 0) addVaultCrystals(guildVault, ret.tier, ret.qty);
      saveGameProgress();
      renderForgeModal();
      renderTown();
    });
  });
}

document.getElementById('forgeSlotSel').addEventListener('change', updateForgeSubSelector);
document.getElementById('forgeTierSel').addEventListener('change', renderForgeModal);
document.getElementById('forgeLuxuryChk')?.addEventListener('change', renderForgeModal);
document.getElementById('btnDoForge').addEventListener('click', () => {
  const slot = document.getElementById('forgeSlotSel').value;
  const sub = document.getElementById('forgeSubSel').value;
  const tier = Number(document.getElementById('forgeTierSel').value || 1);
  const tCfg = FORGE_TIERS.find(t => t.tier === tier) || FORGE_TIERS[0];
  const isLux = Boolean(document.getElementById('forgeLuxuryChk')?.checked);
  const wallet = syncVaultCrystals(guildVault);
  const rawEnergy = tCfg.cost * (GATE_CRYSTAL_ENERGY[tier] || 1);
  const bsMod = guildHallBridge
    ? guildHallBridge.getForgeModifiers(rawEnergy)
    : { forgeProf: 0, costDiscountPct: 0, discountedEnergy: rawEnergy, blacksmith: null, isGmProxyEligible: true, isGmProxyBlocked: false };
  if (bsMod.isGmProxyBlocked) return;
  const reqEnergy = bsMod.discountedEnergy;
  const payPlan = planCrystalPayment(wallet, reqEnergy, tier, isLux);
  if (!payPlan.ok || getGuildRepLevel() < (tCfg.reqRepLv || 1)) return;
  if (payPlan.needsConfirm && !window.confirm(formatPaymentConfirmText(payPlan, `T${tier} ${tCfg.name}`))) {
    return;
  }

  commitVaultCrystalPayment(guildVault, payPlan);
  guildHallBridge?.markForgedToday();
  const item = forgeEquipment({
    slot,
    tier,
    weaponType: slot === 'weapon' ? sub : 'greatsword',
    armorClass: slot !== 'weapon' && slot !== 'accessory' ? sub : 'leather',
    luxuryLevel: payPlan.luxuryLevel || 0,
    forgeProf: bsMod.forgeProf || 0,
  });
  guildVault.inventory.unshift(item);
  saveGameProgress();

  const out = document.getElementById('forgeOutput');
  out.style.display = 'block';
  out.innerHTML = `${payPlan.luxuryLevel >= 1 ? `🌟 奢華鍛造 Lv.${payPlan.luxuryLevel} 完成！` : '✨ 鍛造完成！'}獲得 <b>${item.name}</b>：${formatEquipSummary(item)}`;
  renderForgeModal();
  renderTown();
});
document.getElementById('btnCloseForge').addEventListener('click', () => {
  document.getElementById('forgeModal').classList.remove('open');
  renderTown();
});

// ================= HERO 5-SLOT EQUIPMENT & SKILLBOOK (Extracted to web/js/hero_loadout_ui.js) =================
const { autoEquipHero, openEquipModal, openBuildModal, renderBuildModal } = initHeroLoadoutUI({
  getGuildRoster: () => guildRoster,
  getGuildVault: () => guildVault,
  saveGameProgress,
  renderRosterModal,
  renderTown,
  bindSkillTooltips,
});

// ================= BATTLE TERRAIN & GHOST MATCHING HELPERS =================
function pickTerrainTplForNode(floor, col) {
  const pool = floor === 2 ? F2_TERRAIN_ENCOUNTERS : F1_TERRAIN_ENCOUNTERS;
  const band = col < 5 ? pool.filter(t => t.stageBand === 'early') : pool;
  const list = band.length > 0 ? band : pool;
  return list[Math.floor(Math.random() * list.length)];
}

function pickMatchedGhostSquad(forcedBase = null) {
  if (!npcGhostSquads || npcGhostSquads.length === 0) return null;
  if (forcedBase) return forcedBase;

  const playerAvg = playerSquad.length > 0
    ? Math.round(playerSquad.reduce((s, h) => s + getHeroGrowthSum(h), 0) / playerSquad.length)
    : 155;
  const playerGearTier = playerSquad.length > 0
    ? Math.round(playerSquad.reduce((s, h) => s + ((h.equipment?.weapon?.tier || 0) + (h.equipment?.armor?.tier || 0)) / 2, 0) / playerSquad.length)
    : 1;

  // Unified weighted pool: matching Cloud Player Ghosts (weight 3x, UNSCALED, strictly excluding self)
  // + Floor-matched 3-Tier NPC Ghosts (weight 1x, UNSCALED to preserve 100% player legality!)
  const cloudSquads = npcGhostSquads.filter(g => g.isCloud && !g.isSelf && !isSelfUploadedGhost(g));
  let matchedCloud = [];
  for (const pct of [0.10, 0.15]) {
    matchedCloud = cloudSquads.filter(g =>
      Math.abs((g.avgNakedSum || 155) - playerAvg) <= playerAvg * pct &&
      Math.abs((g.gearTier ?? 1) - playerGearTier) <= 1
    );
    if (matchedCloud.length > 0) break;
  }

  const npcAll = npcGhostSquads.filter(g => !g.isCloud);
  const floorNpc = npcAll.filter(g => (g.floor || 1) === (currentFloor || 1));
  const npcBase = floorNpc.length > 0 ? floorNpc : npcAll;
  let npcPool = [];
  for (const pct of [0.06, 0.12]) {
    npcPool = npcBase.filter(g => Math.abs((g.avgNakedSum || 155) - playerAvg) <= playerAvg * pct);
    if (npcPool.length > 0) break;
  }
  if (npcPool.length === 0) {
    // Pick closest 3 squads on this floor without distorting their stats
    npcPool = [...npcBase]
      .sort((a, b) => Math.abs((a.avgNakedSum || 155) - playerAvg) - Math.abs((b.avgNakedSum || 155) - playerAvg))
      .slice(0, 3);
  }

  const weightedPool = [];
  for (const cg of matchedCloud) weightedPool.push({ squad: cg, weight: 3 });
  for (const ng of npcPool) weightedPool.push({ squad: ng, weight: 1 });
  if (weightedPool.length === 0) return null;

  const totalW = weightedPool.reduce((s, x) => s + x.weight, 0);
  let r = Math.random() * totalW;
  let picked = weightedPool[weightedPool.length - 1];
  for (const item of weightedPool) {
    r -= item.weight;
    if (r <= 0) { picked = item; break; }
  }
  return picked.squad;
}

// ================= GAMBIT EDITOR MODAL (#4) =================
function openGambitEditor() {
  const allHeroes = [...playerSquad, ...reserveSquad];
  if (allHeroes.length === 0) return;
  if (gambitActiveHeroIdx >= allHeroes.length) gambitActiveHeroIdx = 0;
  renderGambitEditor();
  document.getElementById('gambitModal').classList.add('open');
}

function renderGambitEditor() {
  const allHeroes = [...playerSquad, ...reserveSquad];
  if (allHeroes.length === 0) return;
  if (gambitActiveHeroIdx < 0 || gambitActiveHeroIdx >= allHeroes.length) gambitActiveHeroIdx = 0;
  const tabsEl = document.getElementById('gambitHeroTabs');
  if (!tabsEl) return;
  tabsEl.innerHTML = allHeroes.map((h, i) => `
    <button class="gambit-tab ${i === gambitActiveHeroIdx ? 'active' : ''}" data-idx="${i}">${i >= playerSquad.length ? '🪑' : ''}${h.name}</button>
  `).join('');
  tabsEl.querySelectorAll('.gambit-tab').forEach(b => {
    b.addEventListener('click', () => {
      gambitActiveHeroIdx = Number(b.dataset.idx);
      renderGambitEditor();
    });
  });

  const h = allHeroes[gambitActiveHeroIdx];
  if (!h) return;
  const cardEl = document.getElementById('gambitHeroCard');
  if (cardEl) {
    const spriteUrl = h.appearance
      ? renderPaperDollDataUrl(h.appearance, h.equipment)
      : (h.sprite || '');
    const wpObj = WEAPON_TYPES.find(w => w.id === (h.equipment?.weapon?.weaponType || h.weaponType || 'greatsword'));
    const wpLabel = wpObj ? wpObj.label : '重劍／巨斧';
    const d = h.derived || computeCombatStats(h.baseStats, h.equipment);
    const statRows = STAT_KEYS.map(k => {
      const val = h.baseStats?.[k] || 0;
      const g = gradeStat(h.autoStatCap?.[k] ?? val);
      return `<div class="gambit-stat-row"><span><b>${k}</b> ${val}</span><span class="${g.cls}" style="font-weight:bold;">${g.grade}</span></div>`;
    }).join('');
    const persTags = (h.personalities || []).map(p => {
      const pName = typeof p === 'string' ? p : (p?.name || '');
      const pObj = typeof p === 'string' ? PERSONALITIES.find(x => x.name === p) : p;
      const tip = (pObj?.desc || '').replace(/"/g, '&quot;');
      const cls = persTagClass(pObj);
      return pName ? `<span class="gambit-mini-tag ${cls}" title="${tip}">${pName}</span>` : '';
    }).join('');
    const ksTags = (h.keystones || []).map(kid => {
      const kObj = CORE_KEYSTONES.find(x => x.id === kid);
      if (!kObj) return '';
      const tip = (kObj.desc || '').replace(/"/g, '&quot;');
      return `<span class="gambit-mini-tag" style="background:#e6d5f5;border-color:#8a63b5;" title="${tip}">✦ ${kObj.name}</span>`;
    }).join('');
    cardEl.innerHTML = `
      <div class="gambit-hero-head">
        ${spriteUrl ? `<img src="${spriteUrl}" alt="${h.name}" />` : ''}
        <div>
          <div style="font-size:14px;font-weight:bold;color:#2b2118;">${h.name}</div>
          <div style="font-size:11px;color:#6e522e;"><span class="${h.potentialGrade?.cls || ''}">${h.potentialGrade?.label || ''}</span></div>
          <div style="font-size:11px;color:#3d5239;margin-top:2px;">⚔️ ${wpLabel}</div>
        </div>
      </div>
      <div class="gambit-stat-grid">${statRows}</div>
      <div class="gambit-derived-list">
        <span>生命：<b>${h.hp ?? d.max_hp}/${d.max_hp}</b></span>
        <span>架勢：<b>${d.max_poise ?? 0}</b></span>
        <span>物攻：<b>${d.phys_atk}</b></span>
        <span>魔攻：<b>${d.mag_atk}</b></span>
        <span>物防：<b>${d.phys_def}</b></span>
        <span>魔防：<b>${d.mag_def}</b></span>
        <span>暴擊：<b>${d.crit_rate.toFixed(1)}%</b></span>
        <span>閃避：<b>${d.dodge_pct.toFixed(1)}%</b></span>
        <span>速度：<b>${d.ctb_speed}</b></span>
        <span>移動：<b>${d.move_points} 步</b></span>
      </div>
      ${persTags ? `<div><div style="font-size:11px;color:#5a452e;margin-bottom:3px;">個性特性：</div><div class="gambit-tag-wrap">${persTags}</div></div>` : ''}
      ${ksTags ? `<div><div style="font-size:11px;color:#5a452e;margin-bottom:3px;">核心天賦：</div><div class="gambit-tag-wrap">${ksTags}</div></div>` : ''}
    `;
  }
  const bodyEl = document.getElementById('gambitEditorBody');

  const defTac = getDefaultUnitTactics(h.behaviorMode || 'vanguard');
  if (!h.movePrefs) h.movePrefs = { ...defTac.movePrefs };
  else h.movePrefs = { ...defTac.movePrefs, ...h.movePrefs };
  if (!h.survivalDiscipline) h.survivalDiscipline = defTac.survivalDiscipline;
  if (h.seekSupportHpPct === undefined || h.seekSupportHpPct === null || Number.isNaN(Number(h.seekSupportHpPct))) {
    h.seekSupportHpPct = defTac.seekSupportHpPct ?? 0;
  }
  if (!h.idleAction) h.idleAction = defTac.idleAction;
  if (!h.tacticFlags) h.tacticFlags = { ...defTac.tacticFlags };
  if (!squadTacticsConfig.policy2) squadTacticsConfig.policy2 = 'none';

  const selStyle = 'background:#f8f2e4;color:#2b2118;border:1px solid #9c7d54;border-radius:4px;font-size:12px;padding:2px 6px;margin:0 2px;';
  const mkOpts = (arr, cur) => arr.map(o => `<option value="${o.id}" ${cur === o.id ? 'selected' : ''}>${o.label}</option>`).join('');

  const policyOpts = mkOpts(SQUAD_POLICIES, squadTacticsConfig.policy);
  const policy2Opts = mkOpts(SQUAD_POLICY2_OPTIONS, squadTacticsConfig.policy2);
  const modeOpts = Object.entries(PERSONAL_TEMPLATE_LABELS)
    .map(([k, v]) => `<option value="${k}" ${h.behaviorMode === k ? 'selected' : ''}>${v}</option>`)
    .join('');
  const isCust = isHeroTacticsCustomized(h);
  const custBadge = isCust ? `<span style="background:#f59e0b;color:#fff;font-size:10.5px;padding:1px 6px;border-radius:3px;font-weight:bold;">已微調</span>` : '';

  const lineLabel = MOVE_PREF_OPTIONS.line.find(o => o.id === h.movePrefs.line)?.label || '';
  const terrLabel = MOVE_PREF_OPTIONS.terrain.find(o => o.id === h.movePrefs.terrain)?.label || '';
  const rngLabel = MOVE_PREF_OPTIONS.range.find(o => o.id === h.movePrefs.range)?.label || '';
  const idleLabel = IDLE_ACTIONS.find(o => o.id === h.idleAction)?.label || '';

  const flagsHtml = TACTIC_FLAGS.filter(f => f.id !== 'dodge_lethal_zone').map(f => `
    <label style="cursor:pointer;display:inline-flex;align-items:center;gap:4px;font-size:11.5px;background:#efe6d2;padding:3px 7px;border-radius:4px;border:1px solid #c5b08a;" title="${f.desc}">
      <input type="checkbox" class="g-flag" data-flag="${f.id}" ${h.tacticFlags[f.id] ? 'checked' : ''} />
      ${f.label}
    </label>
  `).join('');

  const renderCondParamHtml = (condItem, paramsObj, slot) => {
    const p = condItem?.param;
    if (!p) return '';
    const pStyle = 'background:#fffbeb;color:#92400e;border:1px solid #d97706;border-radius:4px;font-size:11.5px;padding:1px 4px;font-weight:bold;';
    if (p.type === 'num') {
      const step = p.step || 1;
      const cur = Number(paramsObj?.[p.key] ?? p.def);
      const opts = [];
      for (let v = p.min; v <= p.max; v += step) {
        opts.push(`<option value="${v}" ${cur === v ? 'selected' : ''}>${v}${p.suffix || ''}</option>`);
      }
      return `<select class="g-param" data-slot="${slot}" data-pkey="${p.key}" data-ptype="num" style="${pStyle}">${opts.join('')}</select>`;
    }
    if (p.type === 'select') {
      const cur = paramsObj?.[p.key] ?? p.def;
      const opts = (p.options || []).map(o => `<option value="${o.id}" ${cur === o.id ? 'selected' : ''}>${o.label}</option>`).join('');
      return `<select class="g-param" data-slot="${slot}" data-pkey="${p.key}" data-ptype="str" style="${pStyle}">${opts}</select>`;
    }
    if (p.type === 'dual_risk') {
      const curC = Number(paramsObj?.[p.countKey] ?? p.defCount);
      const curR = paramsObj?.[p.riskKey] ?? p.defRisk;
      const cOpts = [];
      for (let v = p.min; v <= p.max; v++) cOpts.push(`<option value="${v}" ${curC === v ? 'selected' : ''}>≥${v}名</option>`);
      const rOpts = (p.options || []).map(o => `<option value="${o.id}" ${curR === o.id ? 'selected' : ''}>${o.label}</option>`).join('');
      return `<select class="g-param" data-slot="${slot}" data-pkey="${p.countKey}" data-ptype="num" style="${pStyle}">${cOpts.join('')}</select><select class="g-param" data-slot="${slot}" data-pkey="${p.riskKey}" data-ptype="str" style="${pStyle}">${rOpts}</select>`;
    }
    return '';
  };

  const rulesHtml = (h.gambits || []).map((rawR, ri) => {
    const r = normalizeGambitRule(rawR);
    h.gambits[ri] = r;
    const curSk = h.skills.find(s => s.id === r.skillId) || h.skills[0];
    const { condPool, tgtPool, isPassiveDormant } = getSkillAwareGambitPools(curSk, h);
    const selfSk = isSelfBuffSkill(curSk);
    if (!condPool.some(c => c.id === r.condition)) r.condition = condPool[0].id;
    if (!tgtPool.some(t => t.id === r.target)) r.target = tgtPool[0].id;
    const curCondItem = condPool.find(c => c.id === r.condition);
    const hasC2 = !!r.condition2;
    const hasT2 = !selfSk && !!r.target2 && r.target2 !== 'none';
    const cond2Pool = condPool.filter(c => c.id !== 'always');
    if (hasC2 && cond2Pool.length > 0 && !cond2Pool.some(c => c.id === r.condition2)) r.condition2 = cond2Pool[0].id;
    const curCond2Item = hasC2 ? cond2Pool.find(c => c.id === r.condition2) : null;
    const tgt2Pool = [{ id: 'none', label: '不指定' }, ...tgtPool];

    const skOpts = h.skills.map(s => `<option value="${s.id}" ${r.skillId === s.id ? 'selected' : ''}>${s.name}</option>`).join('');
    const condOpts = mkOpts(condPool, r.condition);
    const cond2Opts = mkOpts(cond2Pool, r.condition2 || cond2Pool[0]?.id || 'self_ap_ge');
    const cond1ParamHtml = renderCondParamHtml(curCondItem, r.params, '1');
    const cond2ParamHtml = hasC2 ? renderCondParamHtml(curCond2Item, r.params2, '2') : '';
    const tgtOpts = mkOpts(tgtPool, r.target);
    const tgt2Opts = mkOpts(tgt2Pool, r.target2 || 'none');
    const tipAttr = formatSkillTooltip(curSk).replace(/"/g, '&quot;');
    const heroWp = h.equipment?.weapon?.weaponType || h.appearance?.weaponType || 'greatsword';
    const wpBlocked = !isPassiveDormant && curSk && !isSkillUsableWithWeapon(curSk, heroWp);
    const wpWarn = isPassiveDormant
      ? `<span style="color:#475569;font-weight:bold;">💤[被動常駐・免排程]｜</span>`
      : (wpBlocked ? `<span style="color:#b83227;font-weight:bold;">🔒需換武器（${curSk.weaponRuleLabel || '武器不符'}）｜</span>` : '');
    const shortInfo = curSk ? `${wpWarn}${curSk.ap ?? 1} AP${curSk.cd ? ` / CD ${curSk.cd}` : ''}｜${curSk.range ? `射程 ${curSk.range}` : '自身'}：${curSk.shortDesc || curSk.desc || ''}` : '';
    const ultTip = '勾選後（每人限 1 條）將以準時打出此絕招為第一優先：即使冷卻中也會精算 3 輪 FIFO AP 桶，扣除轉好前必過期的 AP，確保轉好當輪有足夠 AP 施放！';
    if (isPassiveDormant) {
      return `
        <div class="gambit-row" data-ri="${ri}" style="display:flex;flex-direction:column;gap:4px;padding:7px 9px;background:#ebe7dc;border:1.5px dashed #94a3b8;border-radius:6px;margin-bottom:5px;opacity:0.78;">
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:12px;line-height:1.8;">
            <select class="g-skill" data-skill-tip="${tipAttr}" style="${selStyle}font-weight:bold;">${skOpts}</select>
            <span style="padding:1px 7px;border-radius:4px;background:#e2e8f0;color:#334155;font-weight:bold;font-size:11.5px;">💤 被動常駐・免排程（不佔主動槽位）</span>
            <span style="margin-left:auto;display:inline-flex;align-items:center;gap:4px;">
              <button class="pixel-btn sm g-up" ${ri === 0 ? 'disabled' : ''}>▲</button>
              <button class="pixel-btn sm g-down" ${ri === h.gambits.length - 1 ? 'disabled' : ''}>▼</button>
            </span>
          </div>
          <div class="gambit-skill-note" style="font-size:11px;color:#5a452e;">${shortInfo}</div>
        </div>
      `;
    }
    return `
      <div class="gambit-row" data-ri="${ri}" style="display:flex;flex-direction:column;gap:4px;padding:7px 9px;background:${r.isUltimate ? '#fef6e4' : '#f7f0e0'};border:1.5px solid ${r.isUltimate ? '#d97706' : '#c5b08a'};border-radius:6px;margin-bottom:5px;opacity:${wpBlocked ? '0.55' : '1'};">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:4px;font-size:12px;line-height:1.8;">
          <input type="checkbox" class="g-enable" ${r.enabled ? 'checked' : ''} title="啟用規則" />
          <select class="g-skill" data-skill-tip="${tipAttr}" style="${selStyle}font-weight:bold;">${skOpts}</select>
          <span>當</span>
          <select class="g-cond" style="${selStyle}">${condOpts}</select>${cond1ParamHtml}
          <select class="g-logic-mode" title="單一條件／且 (AND)／或 (OR)" style="${selStyle}font-weight:bold;color:${hasC2 ? '#7c2d12' : '#64748b'};">
            <option value="none" ${!hasC2 ? 'selected' : ''}>單一</option>
            <option value="and" ${hasC2 && (r.condLogic || 'and') === 'and' ? 'selected' : ''}>且 (AND)</option>
            <option value="or" ${hasC2 && r.condLogic === 'or' ? 'selected' : ''}>或 (OR)</option>
          </select>
          ${hasC2 ? `<select class="g-cond2" style="${selStyle}">${cond2Opts}</select>${cond2ParamHtml}` : ''}
          <span>時，對</span>
          <select class="g-tgt" style="${selStyle}" ${selfSk ? 'disabled' : ''}>${tgtOpts}</select>
          ${!selfSk ? (hasT2 ? `
            <span style="color:#7c2d12;font-weight:bold;">或（打不到改打）</span>
            <select class="g-tgt2" style="${selStyle}">${tgt2Opts}</select>
            <button class="pixel-btn sm g-del-t2" title="移除次要目標" style="padding:0 5px;">×</button>
          ` : `<button class="pixel-btn sm g-add-t2" title="新增次要施放目標（主要目標打不到時改打此目標）" style="font-size:10.5px;padding:1px 6px;">＋或（次要目標）</button>`) : ''}
          <span>施放。</span>
          <span style="margin-left:auto;display:inline-flex;align-items:center;gap:4px;">
            <label style="cursor:pointer;display:inline-flex;align-items:center;gap:2px;font-size:11.5px;color:#92400e;font-weight:bold;background:#fde68a;padding:1px 6px;border-radius:4px;border:1px solid #d97706;" data-skill-tip="${ultTip}">
              <input type="checkbox" class="g-ult" ${r.isUltimate ? 'checked' : ''} /> 🔒絕招
            </label>
            <span style="cursor:help;font-size:12px;color:#78716c;" data-skill-tip="${ultTip}">❓</span>
            <button class="pixel-btn sm g-up" ${ri === 0 ? 'disabled' : ''}>▲</button>
            <button class="pixel-btn sm g-down" ${ri === h.gambits.length - 1 ? 'disabled' : ''}>▼</button>
          </span>
        </div>
        <div class="gambit-skill-note" style="font-size:11px;color:#5a452e;">${shortInfo}</div>
      </div>
    `;
  }).join('');

  bodyEl.innerHTML = `
    <div style="background:#efe5d0;border:1.5px solid #bfa67e;border-radius:6px;padding:7px 10px;margin-bottom:8px;font-size:12.5px;line-height:1.9;color:#2b2118;">
      <b style="color:#5c3a16;">🚩 全隊總方針：</b>
      全隊優先集中火力打倒 <select id="squadPolicySel" style="${selStyle}font-weight:bold;">${policyOpts}</select>，
      若已倒下或打不到則改打 <select id="squadPolicy2Sel" style="${selStyle}">${policy2Opts}</select>。
    </div>
    <div style="background:#f5eedc;border:1.5px solid #c5b08a;border-radius:6px;padding:7px 10px;margin-bottom:8px;">
      <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:12.5px;">
        <b style="color:#5c3a16;">🧭 個人模板：</b>
        <select id="gambitModeSel" style="${selStyle}font-weight:bold;">${modeOpts}</select>
        ${custBadge}
        <button id="btnApplyModePreset" class="pixel-btn sm" title="重設為此模板的預設走位、習慣與技能順序">✨ 套用預設</button>
      </div>
      <details style="margin-top:6px;">
        <summary style="cursor:pointer;font-size:11.5px;color:#4a3a26;padding:2px 0;">
          <b>⚙️ 微調細節</b>：${lineLabel} ｜ 搶「${terrLabel}」 ｜ 距「${rngLabel}」 ｜ 空檔「${idleLabel}」
        </summary>
        <div style="margin-top:6px;padding-top:6px;border-top:1px dashed #bfa67e;font-size:12px;line-height:2.1;color:#2b2118;">
          <div>
            進退採取 <select id="mpLineSel" style="${selStyle}">${mkOpts(MOVE_PREF_OPTIONS.line, h.movePrefs.line)}</select>；
            移動時優先搶佔 <select id="mpTerrSel" style="${selStyle}">${mkOpts(MOVE_PREF_OPTIONS.terrain, h.movePrefs.terrain)}</select>，
            並與敵人保持 <select id="mpRangeSel" style="${selStyle}">${mkOpts(MOVE_PREF_OPTIONS.range, h.movePrefs.range)}</select>；
            已站定位時 <select id="mpHoldSel" style="${selStyle}">${mkOpts(MOVE_PREF_OPTIONS.hold, h.movePrefs.hold)}</select>。
          </div>
          <div>
            遇到危險或殘血時，我選擇 <select id="gambitDiscSel" style="${selStyle}" title="控制 AI 撤退風險係數（死戰 R×0.6 / 見好就收 R×1.0 / 保命 R×1.4）">${mkOpts(SURVIVAL_DISCIPLINES, h.survivalDiscipline)}</select>。
          </div>
          <div>
            血量低於 <input id="gambitSeekSupInput" type="number" min="0" max="90" step="5" value="${Math.max(0, Math.min(90, Math.round(Number(h.seekSupportHpPct) || 0)))}" style="${selStyle}width:52px;text-align:center;" title="0 代表關閉；輸入 1–90 代表低於該血量%時，邊作戰邊主動靠進最近治療／護盾隊友射程內" />% 時，邊作戰邊走進最近治療／護盾隊友射程內
            <span style="font-size:11px;color:#7a6348;">（0＝關閉；20% 以下內建純保命撤退，除非可擊殺頭號集火目標）</span>
          </div>
          <div>
            這輪沒招可放時，我會 <select id="gambitIdleSel" style="${selStyle}" title="本輪無可用主動技能時的保底行為">${mkOpts(IDLE_ACTIONS, h.idleAction)}</select>。
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:5px;">${flagsHtml}</div>
        </div>
      </details>
    </div>
    <div style="font-size:12px;color:#5a452e;margin-bottom:4px;"><b>📜 招式執行順序</b>（由上往下，第一個符合條件就放；⭐ 為該招推薦）：</div>
    ${rulesHtml}
  `;

  document.getElementById('squadPolicySel').addEventListener('change', e => { squadTacticsConfig.policy = e.target.value; syncLiveBattleGambits(h); });
  document.getElementById('squadPolicy2Sel').addEventListener('change', e => { squadTacticsConfig.policy2 = e.target.value; syncLiveBattleGambits(h); });
  document.getElementById('gambitModeSel').addEventListener('change', e => {
    h.behaviorMode = e.target.value;
    const d = getDefaultUnitTactics(h.behaviorMode);
    h.movePrefs = { ...d.movePrefs };
    h.survivalDiscipline = d.survivalDiscipline;
    h.seekSupportHpPct = d.seekSupportHpPct ?? 0;
    h.idleAction = d.idleAction;
    h.tacticFlags = { ...d.tacticFlags };
    syncLiveBattleGambits(h);
    renderGambitEditor();
  });
  const bindMp = (id, key) => document.getElementById(id)?.addEventListener('change', e => {
    h.movePrefs[key] = e.target.value;
    syncLiveBattleGambits(h);
    renderGambitEditor();
  });
  bindMp('mpLineSel', 'line');
  bindMp('mpTerrSel', 'terrain');
  bindMp('mpRangeSel', 'range');
  bindMp('mpHoldSel', 'hold');
  document.getElementById('gambitDiscSel')?.addEventListener('change', e => { h.survivalDiscipline = e.target.value; syncLiveBattleGambits(h); renderGambitEditor(); });
  document.getElementById('gambitSeekSupInput')?.addEventListener('change', e => {
    const v = Math.max(0, Math.min(90, Math.round(Number(e.target.value) || 0)));
    h.seekSupportHpPct = v;
    e.target.value = String(v);
    syncLiveBattleGambits(h);
    renderGambitEditor();
  });
  document.getElementById('gambitIdleSel')?.addEventListener('change', e => { h.idleAction = e.target.value; syncLiveBattleGambits(h); renderGambitEditor(); });
  bodyEl.querySelectorAll('.g-flag').forEach(cb => {
    cb.addEventListener('change', e => { h.tacticFlags[cb.dataset.flag] = e.target.checked; syncLiveBattleGambits(h); renderGambitEditor(); });
  });
  document.getElementById('btnApplyModePreset').addEventListener('click', () => {
    const d = getDefaultUnitTactics(h.behaviorMode);
    h.movePrefs = { ...d.movePrefs };
    h.survivalDiscipline = d.survivalDiscipline;
    h.seekSupportHpPct = d.seekSupportHpPct ?? 0;
    h.idleAction = d.idleAction;
    h.tacticFlags = { ...d.tacticFlags };
    h.gambits = buildBehaviorPresetGambits(h.skills, h.behaviorMode);
    syncLiveBattleGambits(h);
    renderGambitEditor();
  });
  bodyEl.querySelectorAll('.gambit-row').forEach(row => {
    const ri = Number(row.dataset.ri);
    const rule = h.gambits[ri];
    row.querySelector('.g-enable')?.addEventListener('change', e => { rule.enabled = e.target.checked; syncLiveBattleGambits(h); });
    row.querySelector('.g-cond')?.addEventListener('change', e => { rule.condition = e.target.value; rule.params = {}; syncLiveBattleGambits(h); renderGambitEditor(); });
    row.querySelector('.g-logic-mode')?.addEventListener('change', e => {
      const mode = e.target.value;
      if (mode === 'none') {
        delete rule.condition2;
        delete rule.condLogic;
        delete rule.params2;
      } else {
        const curSkObj = h.skills.find(s => s.id === rule.skillId);
        const { condPool } = getSkillAwareGambitPools(curSkObj, h);
        const nonAlways = condPool.filter(c => c.id !== 'always');
        rule.condLogic = mode === 'or' ? 'or' : 'and';
        if (mode === 'or' && rule.condition === 'always' && nonAlways.length > 0) {
          rule.condition = nonAlways[0].id;
          rule.params = {};
        }
        if (!rule.condition2 || !nonAlways.some(c => c.id === rule.condition2)) {
          const fallbackC2 = nonAlways.find(c => c.id !== rule.condition) || nonAlways[0];
          rule.condition2 = fallbackC2 ? fallbackC2.id : 'self_ap_ge';
          rule.params2 = {};
        }
      }
      syncLiveBattleGambits(h);
      renderGambitEditor();
    });
    row.querySelector('.g-cond2')?.addEventListener('change', e => { rule.condition2 = e.target.value; rule.params2 = {}; syncLiveBattleGambits(h); renderGambitEditor(); });
    row.querySelectorAll('.g-param').forEach(ps => {
      ps.addEventListener('change', e => {
        const slot = ps.dataset.slot;
        const pkey = ps.dataset.pkey;
        const val = ps.dataset.ptype === 'num' ? Number(e.target.value) : e.target.value;
        if (slot === '2') { rule.params2 = { ...(rule.params2 || {}), [pkey]: val }; }
        else { rule.params = { ...(rule.params || {}), [pkey]: val }; }
        syncLiveBattleGambits(h);
      });
    });
    row.querySelector('.g-tgt')?.addEventListener('change', e => { rule.target = e.target.value; syncLiveBattleGambits(h); });
    row.querySelector('.g-tgt2')?.addEventListener('change', e => { rule.target2 = e.target.value === 'none' ? undefined : e.target.value; syncLiveBattleGambits(h); });
    row.querySelector('.g-add-t2')?.addEventListener('click', () => { rule.target2 = 'nearest_enemy'; syncLiveBattleGambits(h); renderGambitEditor(); });
    row.querySelector('.g-del-t2')?.addEventListener('click', () => { delete rule.target2; syncLiveBattleGambits(h); renderGambitEditor(); });
    row.querySelector('.g-ult')?.addEventListener('change', e => {
      if (e.target.checked) h.gambits.forEach((g, gi) => { g.isUltimate = (gi === ri); });
      else rule.isUltimate = false;
      syncLiveBattleGambits(h);
      renderGambitEditor();
    });
    row.querySelector('.g-skill')?.addEventListener('change', e => {
      const nextSk = h.skills.find(s => s.id === e.target.value);
      rule.skillId = e.target.value;
      const { condPool, tgtPool } = getSkillAwareGambitPools(nextSk, h);
      if (!condPool.some(c => c.id === rule.condition)) { rule.condition = condPool[0].id; rule.params = {}; }
      if (!tgtPool.some(t => t.id === rule.target)) rule.target = tgtPool[0].id;
      delete rule.condition2;
      delete rule.params2;
      delete rule.target2;
      syncLiveBattleGambits(h);
      renderGambitEditor();
    });
    row.querySelector('.g-up')?.addEventListener('click', () => {
      if (ri > 0) { [h.gambits[ri - 1], h.gambits[ri]] = [h.gambits[ri], h.gambits[ri - 1]]; syncLiveBattleGambits(h); renderGambitEditor(); }
    });
    row.querySelector('.g-down')?.addEventListener('click', () => {
      if (ri < h.gambits.length - 1) { [h.gambits[ri + 1], h.gambits[ri]] = [h.gambits[ri], h.gambits[ri + 1]]; syncLiveBattleGambits(h); renderGambitEditor(); }
    });
  });
  bindSkillTooltips(bodyEl);
}

function syncLiveBattleGambits(hero) {
  saveGameProgress();
  if (!battle) return;
  if (battle.squadTactics?.ally) {
    battle.squadTactics.ally.policy = squadTacticsConfig.policy;
    battle.squadTactics.ally.policy2 = squadTacticsConfig.policy2 || 'none';
    battle.squadTactics.ally.tempo = squadTacticsConfig.tempo;
    battle.squadTactics.ally.focusCycle = 0; // force refresh
  }
  const u = battle.getUnit(hero.id);
  if (u) {
    u.behaviorMode = hero.behaviorMode;
    u.movePrefs = hero.movePrefs ? { ...hero.movePrefs } : undefined;
    u.survivalDiscipline = hero.survivalDiscipline;
    u.seekSupportHpPct = hero.seekSupportHpPct ?? 0;
    u.idleAction = hero.idleAction;
    u.tacticFlags = { ...(hero.tacticFlags || {}) };
    u.gambits = hero.gambits;
  }
}

document.getElementById('btnEditGambit').addEventListener('click', openGambitEditor);
document.getElementById('btnCloseGambit').addEventListener('click', () => {
  document.getElementById('gambitModal').classList.remove('open');
  if (battle) syncPanels();
});

// ================= SCENE 4: LIVE BATTLEFIELD + PHYSICAL MOTION =================
function hexToPixel(col, row, height = 0) {
  const x = ORIGIN_X + col * HEX_W + (row & 1 ? HEX_W / 2 : 0);
  const y = ORIGIN_Y + row * (HEX_R * 1.5);
  const lift = height >= 999 ? 16 : height * 7;
  return { x, y: y - lift, baseY: y };
}

function pixelToTile(mx, my) {
  if (!currentMap) return null;
  let best = null;
  let bestDist = Infinity;
  for (const t of currentMap.tiles.values()) {
    const p = hexToPixel(t.col, t.row, t.height);
    const d = Math.hypot(mx - p.x, my - p.y);
    if (d < HEX_R * 0.92 && d < bestDist) {
      bestDist = d;
      best = t;
    }
  }
  return best;
}

function traceHex(cx, cy, r) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const ang = (Math.PI / 180) * (60 * i - 30);
    const px = cx + r * Math.cos(ang);
    const py = cy + r * Math.sin(ang);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function rollMonsterStats(baseStats, isBoss = false) {
  const baseTotal = STAT_KEYS.reduce((s, k) => s + (baseStats[k] || 10), 0);
  const mult = isBoss ? (0.96 + Math.random() * 0.08) : (0.92 + Math.random() * 0.20);
  const targetTotal = Math.round(baseTotal * mult);
  const keepRatio = isBoss ? 0.85 : 0.70;
  const out = {};
  let assigned = 0;
  for (const k of STAT_KEYS) {
    out[k] = Math.max(8, Math.round((baseStats[k] || 10) * keepRatio));
    assigned += out[k];
  }
  const flex = Math.max(0, targetTotal - assigned);
  if (flex > 0) {
    const shuffled = [...STAT_KEYS].sort(() => Math.random() - 0.5);
    const focus = [shuffled[0], shuffled[1]];
    const weights = {};
    let wSum = 0;
    for (const k of STAT_KEYS) {
      const w = focus.includes(k) ? 2.2 : 0.65;
      weights[k] = w;
      wSum += w;
    }
    for (const k of STAT_KEYS) {
      out[k] = Math.min(100, out[k] + Math.round((flex * weights[k]) / wSum));
    }
  }
  return out;
}

function hasHeroPersonality(h, name) {
  return (h?.personalities || []).some(p => (typeof p === 'string' ? p : p?.name) === name);
}

function persTagClass(p) {
  if (!p) return '';
  if (p.tier === 'red' || p.negative) return 'red';
  if (p.rare || p.tier === 'gold') return 'rare';
  return '';
}

function rollMonsterPersonalities(fixedNames = [], isBoss = false, isElite = false) {
  const result = [];
  const used = new Set();
  if (isBoss || isElite) {
    for (const n of fixedNames.slice(0, 1)) {
      const p = PERSONALITIES.find(x => x.name === n);
      result.push(p ? { ...p } : { name: n });
      used.add(n);
    }
  }
  const normalPool = PERSONALITIES.filter(p => !p.rare && !p.playerOnly && !used.has(p.name));
  const sharedGoldPool = PERSONALITIES.filter(p => p.rare && !p.playerOnly && !used.has(p.name));
  const goldChance = (isBoss || isElite) ? 0.015 : 0.005;
  if (sharedGoldPool.length > 0 && Math.random() < goldChance) {
    const pickGold = sharedGoldPool[Math.floor(Math.random() * sharedGoldPool.length)];
    result.push({ ...pickGold });
    used.add(pickGold.name);
  }
  if (normalPool.length > 0 && result.length < (isBoss || isElite ? 2 : 1)) {
    const pick = normalPool[Math.floor(Math.random() * normalPool.length)];
    result.push({ ...pick });
  }
  return result;
}

function makeEnemyFromDb(mid, col, row, idx) {
  const m = monsterDb[mid];
  const isBoss = !!m.is_boss;
  const isElite = !!m.is_elite || mid.startsWith('elite_') || mid === 'scissor_hand' || mid === 'gojo_dog' || mid === 'orange_tiger_dragon';
  const rolledStats = rollMonsterStats(m.stats, isBoss);
  const { variant, stats: varStats, derived, behaviorMode } = rollAndApplyMonsterVariant(
    rolledStats, mid, m.behavior_mode || 'vanguard', currentFloor, isBoss
  );
  return {
    id: `e_${idx}_${mid}`,
    name: m.name,
    faction: 'enemy',
    col,
    row,
    coord: offsetToCube(col, row),
    facing: 3,
    hp: derived.max_hp,
    maxHp: derived.max_hp,
    curMp: derived.max_mp,
    movePoints: derived.move_points,
    isMonster: true,
    boss: isBoss,
    elite: isElite,
    sprite: m.sprite,
    baseStats: varStats,
    derived,
    variant,
    race_trait: m.race_trait || '',
    personalities: rollMonsterPersonalities(m.personalities || [], isBoss, isElite),
    behaviorMode,
    skills: m.skills || [],
  };
}

async function startNodeBattle(node) {
  activeNode = node;
  stopBattleLoop();
  vfx.clear();
  showScene('battle');
  document.getElementById('battleMatBadge').textContent = `📦 材料：${runBag.materials}`;

  let enc;
  let customEnemies = null;
  const isArenaBattle = node.type === 'arena';
  const isReplayBattle = node.type === 'replay';
  const isSquadPvp = (node.type === 'ghost' || isArenaBattle || isReplayBattle) && node.ghostSquad;
  if (isSquadPvp) {
    const pvpMapId = node.mapId || 'map_campfire_rest';
    enc = { mapId: pvpMapId, enemies: [] };
    customEnemies = node.ghostSquad.members.map((m, i) => {
      const wt = m.weaponType || 'greatsword';
      const ac = m.armorClass || 'leather';
      const gTier = m.gearTier ?? node.ghostSquad.gearTier ?? (isArenaBattle ? 2 : 0);
      const slotTiers = node.ghostSquad.slotTiers || null;
      const gMode = node.ghostSquad.gearMode || null;
      const eqMap = m.equipment && Object.keys(m.equipment).length > 0
        ? m.equipment
        : makeStarterEquipment(wt, ac);
      if (!m.equipment && (gTier >= 1 || slotTiers)) {
        const slots = ['weapon', 'armor', 'helmet', 'boots', 'accessory'];
        for (const sl of slots) {
          const t = slotTiers ? (slotTiers[sl] ?? 0) : ((isArenaBattle || sl === 'weapon' || sl === 'armor') ? gTier : 0);
          if (t >= 1) {
            const item = forgeEquipment({
              slot: sl,
              tier: t,
              weaponType: sl === 'weapon' ? wt : undefined,
              subtypeId: sl === 'weapon' ? (m.subtypeId || null) : undefined,
              armorClass: (sl === 'armor' || sl === 'helmet' || sl === 'boots') ? ac : undefined,
            });
            if (gMode === 'f1_low_t0_t1' || gMode === 'f1_mid_t1') item.specialAffix = null;
            eqMap[sl] = item;
          }
        }
        sanitizeEquipmentAffixes(eqMap, m.stats);
      }
      const effStats = { ...m.stats };
      const extraDer = {};
      for (const eq of Object.values(eqMap)) {
        if (!eq) continue;
        if (eq.baseStat) effStats[eq.baseStat.key] = Math.min(150, (effStats[eq.baseStat.key] || 0) + eq.baseStat.val);
        if (eq.secondaryBaseStat) effStats[eq.secondaryBaseStat.key] = Math.min(150, (effStats[eq.secondaryBaseStat.key] || 0) + eq.secondaryBaseStat.val);
        for (const [dk, dv] of Object.entries(eq.derivedBonuses || {})) extraDer[dk] = (extraDer[dk] || 0) + dv;
      }
      const derived = computeCombatStats(effStats);
      for (const [dk, dv] of Object.entries(extraDer)) {
        const base = typeof derived[dk] === 'number' ? derived[dk] : 0;
        const isPct = dk.includes('pct') || dk === 'crit_rate' || dk === 'crit_dmg' || dk === 'universal_crit_dmg' || dk === 'status_res';
        derived[dk] = isPct ? Number((base + dv).toFixed(1)) : Math.round(base + dv);
      }
      if (wt === 'shield_sword') derived.block_pct = Number(Math.min(80, derived.block_pct + 8).toFixed(1));
      let skills = (m.skillIds || [])
        .map(sid => SKILL_LIBRARY.find(s => s.id === sid) || HERO_STARTER_SKILLS.find(s => s.id === sid))
        .filter(Boolean)
        .map(s => {
          const c = { ...s };
          if (wt === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
          return c;
        });
      const ghostApp = generateHumanAppearance(m.stats);
      if (m.weaponType) ghostApp.weaponType = m.weaponType;
      if (m.armorClass) ghostApp.armorType = m.armorClass;
      if (skills.length === 0) {
        skills = getAvailableWeaponSkills(m.stats, ghostApp.weaponType).slice(0, 3);
      }
      const ghostSprite = renderPaperDollDataUrl(ghostApp);
      const cloakSprite = renderCloakedSilhouetteDataUrl();
      preloadSprite(ghostSprite);
      const persObjs = Array.isArray(m.personalities) && m.personalities.length > 0
        ? m.personalities.map(n => typeof n === 'string' ? (PERSONALITIES.find(p => p.name === n) || { name: n }) : n)
        : [{ name: isArenaBattle ? '競技場好手' : '陌生冒險家', desc: `來自「${node.ghostSquad.name || node.ghostSquad.archetype || '其他公會'}」的隊員` }];
      const applyWear = (!isArenaBattle && !node.isLocalGhostTest && node.type === 'ghost') || isReplayBattle;
      const startHp = applyWear && m.entryHpPct ? Math.max(1, Math.round(derived.max_hp * m.entryHpPct)) : derived.max_hp;
      const startMp = applyWear && m.entryMpPct ? Math.round(derived.max_mp * m.entryMpPct) : derived.max_mp;
      return {
        id: `g_${i}_${node.ghostSquad.id || 'pvp'}`,
        name: isArenaBattle ? (m.name || m.role || `選手${i + 1}`) : '陌生冒險家',
        faction: 'enemy',
        col: 10,
        row: 4 + i,
        coord: offsetToCube(10, 4 + i),
        facing: 3,
        hp: startHp,
        maxHp: derived.max_hp,
        curMp: startMp,
        movePoints: derived.move_points,
        boss: false,
        cloaked: !isArenaBattle,
        realSprite: ghostSprite,
        appearance: ghostApp,
        equipment: eqMap,
        sprite: isArenaBattle ? ghostSprite : cloakSprite,
        baseStats: m.stats,
        derivedBase: computeCombatStats(m.stats),
        effectiveStats: effStats,
        derived,
        personalities: persObjs,
        behaviorMode: m.behaviorMode || 'vanguard',
        survivalDiscipline: m.survivalDiscipline || 'tactical',
        seekSupportHpPct: m.seekSupportHpPct !== undefined ? Number(m.seekSupportHpPct) : 35,
        idleAction: m.idleAction || 'basic_attack',
        keystones: Array.isArray(m.keystones) ? m.keystones : [],
        skillBranches: m.skillBranches || {},
        gambits: Array.isArray(m.gambits) && m.gambits.length > 0 ? m.gambits : buildBehaviorPresetGambits(skills, m.behaviorMode || 'vanguard'),
        skills,
      };
    });
  } else if (node.type === 'crystal_frog') {
    enc = { mapId: 'f1_01_forest_clearing', enemies: [] };
    const frogStats = { STR: 10, AGI: 36, CON: 28, PER: 18, MAG: 10, CHA: 12 };
    const frogDerived = computeCombatStats(frogStats);
    frogDerived.move_points = 6;
    customEnemies = [{
      id: 'e_crystal_frog',
      name: '結晶蛙',
      faction: 'enemy',
      col: 7,
      row: 6,
      coord: offsetToCube(7, 6),
      facing: 0,
      hp: frogDerived.max_hp,
      maxHp: frogDerived.max_hp,
      curMp: frogDerived.max_mp,
      movePoints: 6,
      boss: false,
      sprite: 'assets/monsters/enemies/forest_intruders/gift_frog.png',
      baseStats: frogStats,
      derived: frogDerived,
      personalities: [{ name: '謹慎游擊', desc: '只顧著往裂隙深處逃竄，不主動攻擊' }],
      behaviorMode: 'flee',
      skills: [],
    }];
  } else if (node.type === 'double_pack') {
    // True 8-monster double-pack high-pressure ambush for【林間狩獵殘局】
    enc = {
      mapId: 'f1_01_forest_clearing',
      enemies: [
        ['mon_boar', 10, 2], ['mon_boar', 10, 5], ['enemy_oathwood_pup', 10, 8], ['enemy_oathwood_pup', 10, 10],
        ['mon_cat', 11, 3], ['mon_cat', 11, 9], ['mon_axolotl', 12, 4], ['mon_axolotl', 12, 8],
      ],
    };
  } else if (node.type === 'f2_duke_patrol') {
    const pick = F2_ELITE_ENCOUNTERS[Math.floor(Math.random() * F2_ELITE_ENCOUNTERS.length)];
    enc = { ...buildEliteEncounter(pick, 2), patrolReinforce: true };
  } else if (node.type === 'f2_rogue_construction') {
    enc = { mapId: 'f2_04_scaffold_site', ePolicy: 'focus_fighter', eTempo: 'steady',
      enemies: [['construction_axolotl', 10, 4], ['construction_axolotl', 10, 8], ['bar_dog', 11, 3], ['bar_dog', 11, 9], ['longtail_dog', 11, 6]] };
  } else if (node.type === 'sandbox') {
    enc = { mapId: node.mapId || 'map_campfire_rest', enemies: [], ePolicy: 'balanced', eTempo: 'steady' };
  } else if (Array.isArray(node.fixedEnemies) && node.fixedEnemies.length > 0) {
    const fixedSpawns = [[10, 4], [10, 8], [11, 6], [12, 4], [12, 8]];
    enc = {
      mapId: node.preMapId || 'f1_01_forest_clearing',
      ePolicy: node.type === 'boss' || node.type === 'elite' ? 'focus_dps' : 'balanced',
      eTempo: 'steady',
      enemies: node.fixedEnemies.map((mid, idx) => [mid, fixedSpawns[idx % fixedSpawns.length][0], fixedSpawns[idx % fixedSpawns.length][1]]),
    };
  } else if (node.type === 'boss') {
    enc = currentFloor === 2 ? (currentFloorBoss || F2_BOSS_ENCOUNTERS[0]) : BOSS_ENCOUNTER;
  } else if (node.type === 'elite') {
    const rawElite = currentFloor === 2
      ? (F2_ELITE_ENCOUNTERS.find(e => e.mapId === node.preMapId) || F2_ELITE_ENCOUNTERS[Math.floor(Math.random() * F2_ELITE_ENCOUNTERS.length)])
      : ELITE_ENCOUNTER;
    enc = buildEliteEncounter(rawElite, currentFloor);
  } else {
    if (currentFloor === 2) {
      const tpl = F2_TERRAIN_ENCOUNTERS.find(t => t.mapId === node.preMapId)
        || F2_TERRAIN_ENCOUNTERS[Math.floor(Math.random() * F2_TERRAIN_ENCOUNTERS.length)];
      enc = buildTerrainEncounter(tpl, 2, false);
    } else {
      const tpl = F1_TERRAIN_ENCOUNTERS.find(t => t.mapId === node.preMapId)
        || pickTerrainTplForNode(1, node.col);
      enc = buildTerrainEncounter(tpl, 1, node.col < 5);
    }
  }

  stageTitleEl.textContent = `🌲 第 ${currentFloor} 層・第 ${node.col + 1} 階｜${node.label}`;
  document.getElementById('btnStartBattle').style.display = 'inline-block';
  document.getElementById('btnStartBattle').textContent = '▶ 開始戰鬥';
  document.getElementById('btnEditGambit').disabled = false;
  document.getElementById('leftBattleLogCard').style.display = 'none';

  const mapFolder = enc.mapId.startsWith('f2_') ? 'area1_floor2' : 'area1_floor1';
  const stageBgEl = document.querySelector('.forest-stage-bg');
  if (stageBgEl) {
    stageBgEl.classList.remove('bg-f2-road', 'bg-f2-duke', 'bg-f2-shallows');
    if (enc.mapId === 'f2_01_intrusion_road') stageBgEl.classList.add('bg-f2-road');
    else if (enc.mapId === 'f2_02_duke_march') stageBgEl.classList.add('bg-f2-duke');
    else if (enc.mapId === 'f2_03_rapid_shallows') stageBgEl.classList.add('bg-f2-shallows');
  }
  const mapUrl = (enc.mapId === 'map_campfire_rest' || enc.mapId.startsWith('map_arena_'))
    ? `data/maps/${enc.mapId}.json`
    : `data/maps/${mapFolder}/${enc.mapId}.json`;
  const res = await fetch(mapUrl);
  const baseData = await res.json();
  const baseMap = buildHexMap(baseData);
  currentMap = (node.type === 'boss' || node.type === 'elite' || node.type === 'crystal_frog' || node.type === 'sandbox' || node.type === 'arena' || node.type === 'replay') ? baseMap : mutateHexMap(baseMap, Date.now() & 65535);

  let allyCoords;
  if (isSquadPvp) {
    const sp = currentMap?.arena_spawns;
    const leftFront = sp?.left_front || [[5, 6], [5, 5], [5, 7], [5, 4], [5, 8]];
    const leftBack = sp?.left_back || [[3, 6], [3, 5], [3, 7], [3, 4], [3, 8]];
    const rightFront = sp?.right_front || [[9, 6], [9, 5], [9, 7], [9, 4], [9, 8]];
    const rightBack = sp?.right_back || [[11, 6], [11, 5], [11, 7], [11, 4], [11, 8]];
    let lfIdx = 0, lbIdx = 0;
    allyCoords = playerSquad.map(h => {
      const wt = h.equipment?.weapon?.weaponType || h.appearance?.weaponType;
      const isBack = wt === 'staff' || wt === 'bow' || h.behaviorMode === 'snipe' || h.behaviorMode === 'support';
      const [col, row] = isBack ? (leftBack[lbIdx++] || leftFront[lfIdx++]) : (leftFront[lfIdx++] || leftBack[lbIdx++]);
      return { col, row };
    });
    if (customEnemies) {
      let rfIdx = 0, rbIdx = 0;
      for (const ce of customEnemies) {
        const wt = ce.equipment?.weapon?.weaponType || ce.appearance?.weaponType;
        const isBack = wt === 'staff' || wt === 'bow' || ce.behaviorMode === 'snipe' || ce.behaviorMode === 'support';
        const [col, row] = isBack ? (rightBack[rbIdx++] || rightFront[rfIdx++]) : (rightFront[rfIdx++] || rightBack[rbIdx++]);
        ce.col = col; ce.row = row; ce.coord = offsetToCube(col, row);
      }
    }
  } else {
    allyCoords = [
      { col: 3, row: 4 },
      { col: 3, row: 8 },
      { col: 2, row: 2 },
      { col: 2, row: 6 },
      { col: 2, row: 10 },
    ];
  }
  const isSandboxBattle = node.type === 'sandbox';
  const isSpectateBattle = !!node.isSpectate;
  const btnSbExit = document.getElementById('btnSandboxSaveExit');
  if (btnSbExit) btnSbExit.style.display = isSandboxBattle ? 'inline-block' : 'none';
  let allies;
  if (isSandboxBattle) {
    allies = node.sandboxAllies;
  } else if ((isSpectateBattle || isReplayBattle) && node.spectateLeftSquad) {
    const sp = currentMap?.arena_spawns;
    const lFront = sp?.left_front || [[5, 6], [5, 5], [5, 7], [5, 4], [5, 8]];
    const lBack = sp?.left_back || [[3, 6], [3, 5], [3, 7], [3, 4], [3, 8]];
    let lfi = 0, lbi = 0;
    allies = (node.spectateLeftSquad.members || []).map((m, i) => {
      const wt = m.weaponType || m.equipment?.weapon?.weaponType || 'greatsword';
      const ac = m.armorClass || m.equipment?.armor?.armorClass || 'leather';
      const isBack = wt === 'staff' || wt === 'bow' || m.behaviorMode === 'snipe' || m.behaviorMode === 'support';
      const [col, row] = isBack ? (lBack[lbi++] || lFront[lfi++]) : (lFront[lfi++] || lBack[lbi++]);
      const eq = m.equipment ? JSON.parse(JSON.stringify(m.equipment)) : makeStarterEquipment(wt, ac);
      if (!m.equipment) {
        const gt = node.spectateLeftSquad.gearTier ?? 2;
        eq.weapon = forgeEquipment({ slot: 'weapon', tier: gt, weaponType: wt, subtypeId: m.subtypeId || null });
        eq.armor = forgeEquipment({ slot: 'armor', tier: gt, armorClass: ac });
        eq.helmet = forgeEquipment({ slot: 'helmet', tier: gt, armorClass: ac });
        eq.boots = forgeEquipment({ slot: 'boots', tier: gt, armorClass: ac });
        eq.accessory = forgeEquipment({ slot: 'accessory', tier: gt });
      }
      const sBrs = m.skillBranches || {};
      const skills = (m.skillIds || []).map(sid => {
        const base = SKILL_LIBRARY.find(s => s.id === sid);
        if (!base) return null;
        const c = applySkillBranches(base, sBrs[sid] || []);
        if (wt === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
        return c;
      }).filter(Boolean);
      const lApp = generateHumanAppearance(m.stats || {});
      lApp.weaponType = wt;
      lApp.armorType = ac;
      const persObjs = (m.personalities || []).map(p => (typeof p === 'string' ? PERSONALITIES.find(x => x.name === p) : p)).filter(Boolean);
      const u = {
        id: `spec_ally_${i}`,
        name: m.name || m.role || `藍方${i + 1}`,
        faction: 'ally',
        weaponType: wt,
        armorClass: ac,
        appearance: lApp,
        sprite: renderPaperDollDataUrl(lApp, eq),
        baseStats: { ...(m.stats || {}) },
        equipment: eq,
        personalities: persObjs,
        keystones: [...(m.keystones || [])],
        skillBranches: sBrs,
        behaviorMode: m.behaviorMode || 'vanguard',
        idleAction: (wt === 'shield_sword' || wt === 'polearm') ? 'guard' : 'basic_attack',
        skills,
        gambits: buildBehaviorPresetGambits(skills, m.behaviorMode || 'vanguard'),
        col,
        row,
        coord: offsetToCube(col, row),
        facing: 0,
      };
      refreshHeroStats(u, false);
      u.hp = (isReplayBattle && m.entryHpPct) ? Math.max(1, Math.round(u.derived.max_hp * m.entryHpPct)) : u.derived.max_hp;
      u.maxHp = u.derived.max_hp;
      u.curMp = (isReplayBattle && m.entryMpPct) ? Math.round(u.derived.max_mp * m.entryMpPct) : u.derived.max_mp;
      u.maxMp = u.derived.max_mp;
      return u;
    });
  } else {
    allies = playerSquad.map((h, i) => {
    const u = {
      ...h,
      col: allyCoords[i].col,
      row: allyCoords[i].row,
      coord: offsetToCube(allyCoords[i].col, allyCoords[i].row),
      facing: 0,
      hp: isArenaBattle ? h.derived.max_hp : h.hp,
      curMp: isArenaBattle ? h.derived.max_mp : h.curMp,
    };
    // 01. 【最佳第六人】: 若上一場戰鬥處於後備席，本場全六維有效素質 +5%（上限 150）
    if (h.wasReserveLastBattle && hasHeroPersonality(h, '最佳第六人')) {
      const hpRatio = h.derived?.max_hp > 0 ? (h.hp / h.derived.max_hp) : 1;
      const mpRatio = h.derived?.max_mp > 0 ? (h.curMp / h.derived.max_mp) : 1;
      u._sixthManActive = true;
      u.appearance = null; // 避免重繪紙娃娃，保留既有 sprite
      refreshHeroStats(u, false);
      u.appearance = h.appearance;
      u.sprite = h.sprite;
      u.hp = Math.min(u.derived.max_hp, Math.max(1, Math.round(u.derived.max_hp * hpRatio)));
      u.curMp = Math.min(u.derived.max_mp, Math.round(u.derived.max_mp * mpRatio));
    }
    return u;
    });
  }
  const enemies = isSandboxBattle ? node.sandboxEnemies : (customEnemies || enc.enemies.map(([mid, col, row], i) => makeEnemyFromDb(mid, col, row, i)));
  // 擊殺結晶蛙伏筆：本層第 16 階頭目戰由【晶背巨蛙王】前來復仇助陣！
  node._hadFrogKing = false;
  if (node.type === 'boss' && runBag.frogKingRevenge) {
    node._hadFrogKing = true;
    const occEnemyKeys = new Set(enemies.map(e => `${e.col},${e.row}`));
    const candSpots = [[11, 4], [11, 8], [10, 6], [12, 6], [10, 2], [10, 10], [12, 3], [12, 9]];
    let fkCol = 11, fkRow = 4;
    for (const [c, r] of candSpots) {
      const tile = currentMap.tiles.get(coordKey(offsetToCube(c, r)));
      if (tile && tile.terrain !== 'wall' && !occEnemyKeys.has(`${c},${r}`)) { fkCol = c; fkRow = r; break; }
    }
    const isF2 = currentFloor >= 2;
    const fkStats = isF2
      ? { STR: 40, AGI: 32, CON: 54, PER: 28, MAG: 32, CHA: 24 }
      : { STR: 34, AGI: 28, CON: 46, PER: 24, MAG: 26, CHA: 20 };
    const fkDerived = computeCombatStats(fkStats);
    const fkMaxHp = Math.round(fkDerived.max_hp * (isF2 ? 1.35 : 1.25));
    fkDerived.max_hp = fkMaxHp;
    enemies.push({
      id: 'e_crystal_frog_king',
      name: '晶背巨蛙王',
      faction: 'enemy',
      col: fkCol,
      row: fkRow,
      coord: offsetToCube(fkCol, fkRow),
      facing: 3,
      hp: fkMaxHp,
      maxHp: fkMaxHp,
      curMp: fkDerived.max_mp,
      maxMp: fkDerived.max_mp,
      boss: true,
      sprite: 'assets/monsters/enemies/forest_intruders/gift_frog.png',
      baseStats: fkStats,
      effectiveStats: { ...fkStats },
      derived: fkDerived,
      personalities: [{ name: '復仇共鳴', desc: '因結晶蛙遭擊殺而趕赴頭目戰助陣，擊敗可獲額外材料與靈果' }],
      behaviorMode: 'vanguard',
      skills: [
        { id: 'sk_418_1', name: '蛙舌牽引', kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 3, mult: 1.05 },
        { id: 'fk_crush', name: '晶背重壓', kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 1, mult: 1.15, aoe_radius: 1, aoe_center_self: true, stagger: 100, knockback: 1 },
      ],
    });
    stageTitleEl.textContent = `👑 第 ${currentFloor} 層・第 ${node.col + 1} 階｜${node.label} ＋ 🐸 晶背巨蛙王復仇助陣！`;
  }
  for (const u of [...allies, ...enemies]) preloadSprite(u.sprite);

  const opts = {
    floor: currentFloor,
    stageLabel: isSandboxBattle
      ? `🧪 假人測試場（${node.label}）`
      : isReplayBattle
        ? `📼 戰報重播（${node.label}）`
        : `第 ${currentFloor} 層・第 ${node.col + 1} 階（${node.label}）`,
    nodeType: node.type,
    seed: node.seed,
    allyCtbBonus: node.allyCtbBonus || 0,
    enemyCtbBonus: node.enemyCtbBonus || 0,
    sandboxFreeMode: !!node.sandboxFreeMode,
    allyFirstStrike: runBag.nextBattleFirstStrike,
    allyWarmupActive: !!runBag.nextBattleWarmup,
    allyAmbushPenalty: runBag.nextBattleAmbushPenalty,
    enemyRootPoison: runBag.nextBattleEnemyRootPoison,
    allyBleed: runBag.nextBattleBleedTurns,
    allyPoison: runBag.nextBattlePoisonStacks,
    allyVulnerable: node.type === 'ghost' ? 0 : (runBag.nextBattleAllyVulnerable || 0),
    constructionBomb: node.type === 'ghost' ? false : !!runBag.nextBattleConstructionBomb,
    patrolReinforceFactory: enc.patrolReinforce
      ? (col, row, idx) => makeEnemyFromDb(F2_PATROL_POOL[Math.floor(Math.random() * F2_PATROL_POOL.length)], col, row, idx)
      : null,
  };
  // Consume one-shot battle modifiers
  runBag.nextBattleFirstStrike = false;
  runBag.nextBattleWarmup = false;
  runBag.nextBattleAmbushPenalty = false;
  runBag.nextBattleEnemyRootPoison = false;
  runBag.nextBattleBleedTurns = 0;
  runBag.nextBattlePoisonStacks = 0;
  if (node.type !== 'ghost') {
    runBag.nextBattleAllyVulnerable = 0;
    runBag.nextBattleConstructionBomb = false;
  }
  runBag.activeBattleFullScout = node.type !== 'ghost' && !!runBag.nextBattleFullScout;
  if (node.type !== 'ghost') runBag.nextBattleFullScout = false;

  // Apply Overworld Wear Index (statMult) & per-unit Encumbrance onto allied combat units (strictly 0 grievous)
  const owSnaps = node.overworldBattleCtx?.memberSnapshots;
  if (Array.isArray(owSnaps) && Array.isArray(allies)) {
    const mainSnaps = owSnaps.filter(s => s.role !== 'reserve');
    allies.forEach((au, idx) => {
      const snap = owSnaps.find(s => s.id === au.id || s.name === au.name) || mainSnaps[idx];
      if (!snap) return;
      const wMult = Number(snap.statMult ?? 1.0);
      const atkMult = Number(snap.effectiveAtkMult ?? wMult);
      const ctbMult = Number(snap.ctbSpeedMult ?? 1.0);
      if (au.derived) {
        au.derived.phys_atk = Math.max(1, Math.round((au.derived.phys_atk || 20) * atkMult));
        au.derived.mag_atk = Math.max(1, Math.round((au.derived.mag_atk || 20) * atkMult));
        au.derived.phys_def = Math.max(0, Math.round((au.derived.phys_def || 10) * wMult));
        au.derived.mag_def = Math.max(0, Math.round((au.derived.mag_def || 10) * wMult));
        au.derived.ctb_speed = Math.max(30, Math.round((au.derived.ctb_speed || 120) * wMult * ctbMult));
        au.derived.dodge_pct = Math.max(0, Number(((au.derived.dodge_pct || 0) * wMult + (snap.dodgePctDelta || 0)).toFixed(1)));
        au.derived.move_points = Math.max(4, (au.derived.move_points || 6) + (snap.movePointsDelta || 0));
      }
      if (wMult < 1.0) {
        au.maxHp = Math.max(50, Math.round((au.maxHp || 300) * wMult));
      }
      const hpPctRatio = Math.max(0.01, Math.min(1.0, Number(snap.hpPct ?? 100) / 100));
      au.hp = Math.max(1, Math.min(au.maxHp, Math.round(au.maxHp * hpPctRatio)));
      au.movePoints = au.derived?.move_points || au.movePoints || 6;
      au.battleFatigue = Number(snap.battleFatigue || 0);
      au.battleFatigueHealMult = Number(snap.battleFatigueHealMult ?? 1.0);
      au.grievous = 0; // Hard L4/L2 firewall
    });
  }

  // Apply Overworld encounterSpec modifiers (Frenzied x1.20 stats & weakened NPC guild HP% carry-over)
  const owSpec = node.overworldBattleCtx?.encounterSpec;
  if (owSpec && Array.isArray(enemies)) {
    const sMult = Number(owSpec.statMult || 1.0);
    const hpRatio = Math.max(0.15, Math.min(1.0, Number(owSpec.enemyHpPct ?? 100) / 100));
    for (const eu of enemies) {
      if (sMult !== 1.0) {
        if (sMult > 1.0) eu.name = `【狂化】${eu.name}`;
        else if (owSpec.isJuniorSquad) eu.name = `【見習】${eu.name}`;
        if (eu.derived) {
          eu.derived.phys_atk = Math.max(1, Math.round((eu.derived.phys_atk || 20) * sMult));
          eu.derived.mag_atk = Math.max(1, Math.round((eu.derived.mag_atk || 20) * sMult));
          eu.derived.phys_def = Math.max(0, Math.round((eu.derived.phys_def || 10) * sMult));
          eu.derived.mag_def = Math.max(0, Math.round((eu.derived.mag_def || 10) * sMult));
        }
        eu.maxHp = Math.max(40, Math.round((eu.maxHp || 300) * sMult));
        eu.hp = eu.maxHp;
      }
      if (hpRatio < 1.0) {
        eu.hp = Math.max(1, Math.round((eu.maxHp || eu.hp || 100) * hpRatio));
      }
      if (Number(owSpec.enemyBattleFatigue || 0) > 0) {
        eu.battleFatigue = Number(owSpec.enemyBattleFatigue);
        eu.battleFatigueHealMult = Number(owSpec.enemyBattleFatigueHealMult ?? 1.0);
      }
    }
  }

  battle = new BattleSession(currentMap, [...allies, ...enemies], {
    ...opts,
    allySquadPolicy: (isSpectateBattle || isReplayBattle) ? (node.spectateLeftSquad?.squadPolicy || 'balanced') : squadTacticsConfig.policy,
    allySquadPolicy2: (isSpectateBattle || isReplayBattle) ? 'none' : (squadTacticsConfig.policy2 || 'none'),
    allySquadTempo: (isSpectateBattle || isReplayBattle) ? (node.spectateLeftSquad?.squadTempo || 'steady') : squadTacticsConfig.tempo,
    enemySquadPolicy: isSquadPvp ? node.ghostSquad?.squadPolicy : enc.ePolicy,
    enemySquadTempo: isSquadPvp ? node.ghostSquad?.squadTempo : enc.eTempo,
  });
  // Snapshot deterministic entry_state for cloud ghost replay report
  if (node.type === 'ghost' && !node.isLocalGhostTest && node.ghostSquad?.isCloud) {
    activeNode._replaySnapshot = {
      seed: battle.seed,
      floor: currentFloor || 1,
      map_id: enc.mapId || 'map_campfire_rest',
      campfire_result: node.campfireResult || {
        defender_choice: 'guard', challenger_choice: 'ambush', outcome: 'mutual_ambush',
        ctb_bonus: { defender: 0, challenger: 0 },
      },
      entry_state: {
        defender_hp_mp_pct: enemies.map(u => ({
          hp: Number((u.hp / Math.max(1, u.maxHp)).toFixed(3)),
          mp: Number((u.curMp / Math.max(1, u.maxMp)).toFixed(3)),
        })),
        challenger_hp_mp_pct: allies.map(u => ({
          hp: Number((u.hp / Math.max(1, u.maxHp)).toFixed(3)),
          mp: Number((u.curMp / Math.max(1, u.maxMp)).toFixed(3)),
        })),
      },
      defender_blueprint: {
        floor: currentFloor || 1,
        gearTier: node.ghostSquad.gearTier ?? 1,
        squadPolicy: node.ghostSquad.squadPolicy || 'focus_dps',
        squadTempo: node.ghostSquad.squadTempo || 'steady',
        members: node.ghostSquad.members,
      },
      challenger_blueprint: buildReplayBlueprint(playerSquad, squadTacticsConfig, currentFloor || 1),
    };
  }
  selectedUnitId = allies[0]?.id || null;
  initVisualStates();
  syncPanels();
  startRenderLoop();

  hintBarEl.textContent = '戰前整備中：可點選我方隊員調整出生格或「戰術規則」，完成後按「開始戰鬥」。';
}

function ensureVisualState(u) {
  if (!u || !currentMap) return null;
  let vs = visualState.get(u.id);
  if (!vs) {
    const t = currentMap.tiles.get(coordKey(u.coord));
    if (!t) return null;
    const p = hexToPixel(u.col, u.row, t.height);
    if (u.appearance && !u.poseSprites) {
      u.poseSprites = renderPaperDollPoses(u.appearance);
      for (const url of Object.values(u.poseSprites)) preloadSprite(url);
    }
    if (u.sprite) preloadSprite(u.sprite);
    vs = {
      x: p.x,
      y: p.y,
      faceRight: u.faction === 'ally',
      hopY: 0,
      tilt: 0,
      lungeX: 0,
      lungeY: 0,
      hitFlash: 0,
      pose: 'idle',
      displayHp: u.hp,
      displayAlive: u.alive,
      trailHp: u.hp,
      phase: Math.random() * Math.PI * 2,
    };
    visualState.set(u.id, vs);
    if (!visualCtb.has(u.id)) visualCtb.set(u.id, u.ctb ?? 1000);
  }
  return vs;
}

function initVisualStates() {
  visualState.clear();
  visualCtb.clear();
  koGhosts = [];
  ctbGlide = null;
  hitStopFrames = 0;
  currentAnim = null;
  for (const u of battle.units) {
    ensureVisualState(u);
  }
}

document.getElementById('btnPrepQuickStart').addEventListener('click', () => {
  document.getElementById('prepModal').classList.remove('open');
  startBattleLoop();
});
document.getElementById('btnPrepAdjust').addEventListener('click', () => {
  document.getElementById('prepModal').classList.remove('open');
  hintBarEl.textContent = '戰前整備中：點選我方角色可更換出生格，或按上方「戰術規則」微調，準備好後按「開始戰鬥」。';
});

const FAST_CLEAR_STORAGE_KEY = 'gate_tactics_fast_clear_cleared_v1';
let fastClearClearedEnabled = localStorage.getItem(FAST_CLEAR_STORAGE_KEY) === '1';
const chkFastClearEl = document.getElementById('chkFastClearCleared');
if (chkFastClearEl) {
  chkFastClearEl.checked = fastClearClearedEnabled;
  chkFastClearEl.addEventListener('change', () => {
    fastClearClearedEnabled = !!chkFastClearEl.checked;
    localStorage.setItem(FAST_CLEAR_STORAGE_KEY, fastClearClearedEnabled ? '1' : '0');
  });
}
document.getElementById('btnFastResolveBattle')?.addEventListener('click', () => {
  runFastResolveBattle();
});

function isCurrentNodeAlreadyCleared() {
  return !!(activeNode?.isExamStage && activeNode?.stageId && Array.isArray(guildVault.clearedStages) && guildVault.clearedStages.includes(activeNode.stageId));
}

function runFastResolveBattle() {
  if (!battle || battle.winner) return;
  stopBattleLoop();
  if (typeof battle._startAllyHpTotal !== 'number') {
    battle._startAllyHpTotal = battle.units
      .filter(u => u.faction === 'ally' && !u.isSummon)
      .reduce((s, u) => s + Math.max(0, u.hp || 0), 0);
  }
  for (const u of battle.units) {
    if (u.cloaked && u.realSprite) { u.sprite = u.realSprite; u.cloaked = false; }
  }
  battle.animQueue.length = 0;
  currentAnim = null;
  ctbGlide = null;
  vfx.clear();
  let guard = 0;
  while (!battle.winner && guard++ < 450) {
    try {
      battle.stepTurn();
    } catch (err) {
      console.error('[FastResolve.stepTurn] error:', err);
      battle.log(`⚠️ 戰鬥引擎異常已略過該步（${err.message}）`);
      break;
    }
    battle.animQueue.length = 0;
  }
  for (const u of battle.units) {
    const vs = ensureVisualState(u);
    const t = currentMap?.tiles.get(coordKey(u.coord));
    if (vs && t) {
      const p = hexToPixel(u.col, u.row, t.height);
      vs.x = p.x; vs.y = p.y; vs.hopY = 0; vs.lungeX = 0; vs.lungeY = 0; vs.tilt = 0;
      vs.displayHp = u.hp; vs.displayAlive = u.alive; vs.trailHp = u.hp;
    }
  }
  document.getElementById('btnStartBattle').style.display = 'none';
  document.getElementById('btnEditGambit').disabled = true;
  document.getElementById('leftBattleLogCard').style.display = 'flex';
  syncPanels();
  onBattleFinished();
}

function startBattleLoop() {
  if (!battle || battle.winner) return;
  if (fastClearClearedEnabled && isCurrentNodeAlreadyCleared()) {
    runFastResolveBattle();
    return;
  }
  if (typeof battle._startAllyHpTotal !== 'number') {
    battle._startAllyHpTotal = battle.units
      .filter(u => u.faction === 'ally' && !u.isSummon)
      .reduce((s, u) => s + Math.max(0, u.hp || 0), 0);
  }
  // Unveil cloaked ghost squad members the instant combat begins!
  let unveiled = false;
  for (const u of battle.units) {
    if (u.cloaked && u.realSprite) {
      u.sprite = u.realSprite;
      u.cloaked = false;
      unveiled = true;
    }
  }
  if (unveiled) {
    battle.log('🧥 陌生冒險小隊掀開兜帽斗篷，亮出兵器正式開戰！');
    syncPanels();
  }
  isRunning = true;
  document.getElementById('btnStartBattle').style.display = 'none';
  document.getElementById('btnPauseBattle').style.display = 'inline-block';
  document.getElementById('btnPauseBattle').textContent = '⏸ 暫停';
  const fastBtn = document.getElementById('btnFastResolveBattle');
  if (fastBtn) fastBtn.style.display = 'inline-block';
  document.getElementById('btnEditGambit').disabled = true;
  document.getElementById('leftBattleLogCard').style.display = 'flex';
  hintBarEl.textContent = '戰鬥進行中…（切去其他分頁也會在背景繼續自動打完，或點右上「⚡ 直接結算」秒算）';

  if (bgIntervalId) clearInterval(bgIntervalId);
  bgIntervalId = setInterval(() => {
    if (!document.hidden || !isRunning || !battle || battle.winner) return;
    // Drain visual queues and step combat cleanly while tab is hidden
    battle.animQueue.length = 0;
    currentAnim = null;
    vfx.clear();
    battle.stepTurn();
    for (const u of battle.units) {
      const vs = ensureVisualState(u);
      const t = currentMap?.tiles.get(coordKey(u.coord));
      if (vs && t) {
        const p = hexToPixel(u.col, u.row, t.height);
        vs.x = p.x; vs.y = p.y; vs.hopY = 0; vs.lungeX = 0; vs.lungeY = 0;
        vs.displayHp = u.hp; vs.displayAlive = u.alive; vs.trailHp = u.hp;
      }
    }
    syncPanels();
    if (battle.winner) onBattleFinished();
  }, 320);
}

function stopBattleLoop() {
  isRunning = false;
  if (bgIntervalId) {
    clearInterval(bgIntervalId);
    bgIntervalId = null;
  }
  document.getElementById('btnPauseBattle').style.display = 'none';
  const fastBtn = document.getElementById('btnFastResolveBattle');
  if (fastBtn) fastBtn.style.display = 'none';
}

function startRenderLoop() {
  if (rafId) cancelAnimationFrame(rafId);
  const tick = now => {
    try {
      updateBattleAndAnimations();
      draw(now);
    } catch (err) {
      console.error('[RenderLoop] error recovered:', err);
      currentAnim = null;
      ctbGlide = null;
    }
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

function updateCtbTokenPositions() {
  if (!battle || !ctbTrackTokensEl) return;
  const virtualMap = new Map(collectBattleVirtualCtbTokens(battle).map(t => [t.id, t.ctb]));
  ctbTrackTokensEl.querySelectorAll('.ctb-token').forEach(el => {
    const uid = el.dataset.uid;
    const fallback = battle.getUnit(uid)?.ctb ?? virtualMap.get(uid) ?? 1000;
    const cVal = visualCtb.has(uid) ? visualCtb.get(uid) : fallback;
    const pct = Math.max(0, Math.min(100, ((1120 - cVal) / 1120) * 100));
    el.style.left = `${pct.toFixed(1)}%`;
  });
}

function triggerVisualKo(u, vs) {
  if (!u || !vs || !vs.displayAlive) return;
  vs.displayAlive = false;
  vs.displayHp = 0;
  koGhosts.push({
    sprite: u.sprite,
    x: vs.x,
    y: vs.y,
    boss: !!u.boss,
    faceRight: vs.faceRight,
    vx: vs.faceRight ? -1.5 : 1.5,
    vy: -1.8,
    ttl: 24,
    maxTtl: 24,
  });
  vfx.spawn({
    shape: 'ko_burst',
    x1: vs.x,
    y1: vs.y,
    x2: vs.x,
    y2: vs.y,
    color: u.faction === 'ally' ? '#ffd666' : '#ff7875',
    size: u.boss ? 1.5 : 1.0,
    duration: 22,
  });
}

function updateBattleAndAnimations() {
  if (!battle) return;

  // Hit-Stop freeze frames on heavy/crit impact for tactile weight
  if (hitStopFrames > 0) {
    hitStopFrames--;
    if (screenShakeFrames > 0) screenShakeFrames--;
    return;
  }

  // Decay hit flashes, screen shake, HP damage trails (tracks displayHp so HP drops ONLY on impact!)
  if (screenShakeFrames > 0) screenShakeFrames--;
  for (const u of battle.units) {
    const vs = ensureVisualState(u);
    if (!vs) continue;
    if (vs.hitFlash > 0) vs.hitFlash--;
    if (typeof vs.displayHp !== 'number') vs.displayHp = u.hp;
    if (typeof vs.displayAlive !== 'boolean') vs.displayAlive = u.alive;
    if (typeof vs.trailHp !== 'number') vs.trailHp = vs.displayHp;
    vs.trailHp += (vs.displayHp - vs.trailHp) * 0.11;
    if (Math.abs(vs.trailHp - vs.displayHp) < 0.8) vs.trailHp = vs.displayHp;
    // Smoothly catch up visualCtb when not in dedicated pre-turn glide (e.g. stagger/pull shifts)
    if (!ctbGlide) {
      const cur = visualCtb.has(u.id) ? visualCtb.get(u.id) : u.ctb;
      const next = cur + (u.ctb - cur) * 0.22;
      visualCtb.set(u.id, Math.abs(next - u.ctb) < 1.5 ? u.ctb : next);
    }
  }
  if (!ctbGlide) {
    for (const vTok of collectBattleVirtualCtbTokens(battle)) {
      const cur = visualCtb.has(vTok.id) ? visualCtb.get(vTok.id) : vTok.ctb;
      const next = cur + (vTok.ctb - cur) * 0.24;
      visualCtb.set(vTok.id, Math.abs(next - vTok.ctb) < 1.5 ? vTok.ctb : next);
    }
    updateCtbTokenPositions();
  }

  // Advance KO dissolve ghosts
  for (const g of koGhosts) {
    g.x += g.vx * speedMult;
    g.y += g.vy * speedMult;
    g.vy += 0.14 * speedMult;
    g.ttl -= speedMult;
  }
  koGhosts = koGhosts.filter(g => g.ttl > 0);

  // Smooth CTB Glide between turns so portraits visibly race to the finish line
  if (ctbGlide) {
    ctbGlide.progress = Math.min(1, ctbGlide.progress + ctbGlide.speed * speedMult);
    const e = 1 - Math.pow(1 - ctbGlide.progress, 2); // easeOutQuad
    for (const [uid, pair] of ctbGlide.targets.entries()) {
      visualCtb.set(uid, pair.from + (pair.to - pair.from) * e);
    }
    updateCtbTokenPositions();
    if (ctbGlide.progress >= 1) {
      ctbGlide = null;
      try {
        battle.stepTurn();
      } catch (err) {
        console.error('[BattleSession.stepTurn] glide error:', err);
        battle.log(`⚠️ 戰鬥引擎異常已自動略過該步（${err.message}）`);
      }
      for (const u of battle.units) ensureVisualState(u);
      syncPanels();
      turnWaitFrames = 8;
    }
    return;
  }

  // Advance active animation if any
  if (currentAnim) {
    currentAnim.progress += (currentAnim.speed * speedMult);
    const vs = visualState.get(currentAnim.unitId);

    if (currentAnim.type === 'move' && vs) {
      const segs = currentAnim.points.length - 1;
      if (segs <= 0) {
        if (currentAnim.points[0]) { vs.x = currentAnim.points[0].x; vs.y = currentAnim.points[0].y; }
        vs.hopY = 0; vs.tilt = 0;
        currentAnim = null;
        return;
      }
      const clamped = Math.min(1, currentAnim.progress);
      const exact = clamped * segs;
      const idx = Math.min(segs - 1, Math.floor(exact));
      const localT = exact - idx;
      if (idx > (currentAnim.lastIdx || 0)) {
        currentAnim.lastIdx = idx;
        const stepPt = currentAnim.points[idx];
        vfx.spawn({ shape: 'dust_puff', x1: stepPt.x, y1: stepPt.y, x2: stepPt.x, y2: stepPt.y, color: '#d8cbb4', size: 0.9, duration: 14 });
      }
      const a = currentAnim.points[idx];
      const b = currentAnim.points[idx + 1];
      vs.x = a.x + (b.x - a.x) * localT;
      vs.y = a.y + (b.y - a.y) * localT;
      if (Math.abs(b.x - a.x) > 1) vs.faceRight = b.x > a.x;
      // Snappy hop-walk arc + directional forward lean
      vs.hopY = -Math.sin(localT * Math.PI) * 14;
      vs.tilt = (vs.faceRight ? 0.08 : -0.08) + Math.sin(localT * Math.PI * 2) * 0.11;
      if (currentAnim.progress >= 1) {
        const end = currentAnim.points[segs];
        vs.x = end.x;
        vs.y = end.y;
        vs.hopY = 0;
        vs.tilt = 0;
        vfx.spawn({ shape: 'dust_puff', x1: end.x, y1: end.y, x2: end.x, y2: end.y, color: '#d8cbb4', size: 1.0, duration: 14 });
        currentAnim = null;
      }
      return;
    }

    if (currentAnim.type === 'lunge' && vs) {
      // 3-Stage Attack: 0..0.30 Windup (pull back + charge pose) -> 0.30..0.65 Strike (explosive lunge + attack pose) -> 0.65..1.0 Recover
      const t = Math.min(1, currentAnim.progress);
      if (Math.abs(currentAnim.dx) > 1) vs.faceRight = currentAnim.dx > 0;
      const dirSign = vs.faceRight ? 1 : -1;
      if (t < 0.30) {
        const p = t / 0.30;
        const back = -0.32 * Math.sin(p * Math.PI * 0.5);
        vs.lungeX = currentAnim.dx * back;
        vs.lungeY = currentAnim.dy * back;
        vs.hopY = -p * 4;
        vs.tilt = -0.14 * dirSign * p;
        vs.pose = 'charge';
      } else if (t < 0.65) {
        const p = (t - 0.30) / 0.35;
        const fwd = -0.32 + 1.42 * Math.sin(p * Math.PI * 0.5);
        vs.lungeX = currentAnim.dx * fwd;
        vs.lungeY = currentAnim.dy * fwd;
        vs.hopY = -Math.sin(p * Math.PI) * (currentAnim.isRanged ? 9 : 11);
        vs.tilt = 0.18 * dirSign * Math.sin(p * Math.PI);
        vs.pose = 'attack';
      } else {
        const p = (t - 0.65) / 0.35;
        const rem = 1.10 * (1 - p);
        vs.lungeX = currentAnim.dx * rem;
        vs.lungeY = currentAnim.dy * rem;
        vs.hopY = 0;
        vs.tilt = 0.08 * dirSign * (1 - p);
        vs.pose = p < 0.45 ? 'attack' : 'idle';
      }
      if (currentAnim.progress >= 1) {
        vs.lungeX = 0;
        vs.lungeY = 0;
        vs.hopY = 0;
        vs.tilt = 0;
        vs.pose = 'idle';
        currentAnim = null;
      }
      return;
    }

    if (currentAnim.type === 'hit' && vs) {
      const t = Math.min(1, currentAnim.progress);
      const recoil = Math.sin(t * Math.PI);
      vs.lungeX = currentAnim.rx * recoil;
      vs.lungeY = currentAnim.ry * recoil;
      vs.tilt = (currentAnim.rx >= 0 ? 0.16 : -0.16) * recoil;
      if (currentAnim.progress >= 1) {
        vs.lungeX = 0;
        vs.lungeY = 0;
        vs.tilt = 0;
        currentAnim = null;
      }
      return;
    }

    if (currentAnim.type === 'vfx_wait') {
      currentAnim.frames -= speedMult;
      if (currentAnim.frames <= 0) currentAnim = null;
      return;
    }

    if (currentAnim.type === 'aerial_jump' && vs) {
      const pNorm = Math.min(1, currentAnim.progress);
      const arcCurve = v => (v < 0.25 ? (v / 0.25) * 0.45 : (v < 0.68 ? 0.45 + ((v - 0.25) / 0.43) * 0.12 : 0.57 + ((v - 0.68) / 0.32) * 0.43));
      const gt = arcCurve(pNorm);
      const mx = (currentAnim.from.x + currentAnim.to.x) * 0.5;
      const my = (currentAnim.from.y + currentAnim.to.y) * 0.5 - 82;
      vs.x = (1 - gt) * (1 - gt) * currentAnim.from.x + 2 * (1 - gt) * gt * mx + gt * gt * currentAnim.to.x;
      vs.y = (1 - gt) * (1 - gt) * currentAnim.from.y + 2 * (1 - gt) * gt * my + gt * gt * currentAnim.to.y;
      if (currentAnim.progress >= 1) {
        vs.x = currentAnim.to.x;
        vs.y = currentAnim.to.y;
        currentAnim = null;
      }
      return;
    }

    if (currentAnim.type === 'knockback' && vs) {
      const t = Math.min(1, currentAnim.progress);
      vs.x = currentAnim.from.x + (currentAnim.to.x - currentAnim.from.x) * t;
      vs.y = currentAnim.from.y + (currentAnim.to.y - currentAnim.from.y) * t;
      vs.hopY = -Math.sin(t * Math.PI) * 9;
      if (currentAnim.progress >= 1) {
        vs.x = currentAnim.to.x;
        vs.y = currentAnim.to.y;
        vs.hopY = 0;
        currentAnim = null;
      }
      return;
    }
    currentAnim = null;
  }

  // Pull next animation from battle.animQueue (VFX plays to impact frame BEFORE hit/popup/hp_sync!)
  while (battle.animQueue.length > 0 && (battle.animQueue[0].type === 'vfx' || battle.animQueue[0].type === 'popup' || battle.animQueue[0].type === 'hp_sync')) {
    const ev = battle.animQueue.shift();
    if (ev.type === 'vfx') {
      const fc = ev.fromCol ?? ev.x1 ?? 0;
      const fr = ev.fromRow ?? ev.y1 ?? 0;
      const tc = ev.toCol ?? ev.x2 ?? fc;
      const tr = ev.toRow ?? ev.y2 ?? fr;
      const ft = currentMap.tiles.get(coordKey(offsetToCube(fc, fr)));
      const tt = currentMap.tiles.get(coordKey(offsetToCube(tc, tr)));
      const p1 = hexToPixel(fc, fr, ft ? ft.height : 0);
      const p2 = hexToPixel(tc, tr, tt ? tt.height : 0);
      if (ev.fromYOffset) p1.y += ev.fromYOffset;
      vfx.spawn({
        shape: ev.shape,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        color: ev.color,
        color2: ev.color2,
        size: ev.size,
        duration: ev.duration,
        subShape: ev.subShape,
        subSize: ev.subSize,
        count: ev.count,
        delay: ev.delay,
      });
      const nxt = battle.animQueue[0];
      if (nxt && (nxt.type === 'hit' || nxt.type === 'popup' || nxt.type === 'hp_sync')) {
        currentAnim = { type: 'vfx_wait', frames: Math.max(7, Math.round((ev.duration || 16) * 0.55)) };
        return;
      }
    } else if (ev.type === 'popup') {
      battle.popups.push({ col: ev.col, row: ev.row, text: ev.text, color: ev.color, ttl: 34 });
    } else if (ev.type === 'hp_sync') {
      const u = battle.getUnit(ev.unitId);
      const vs = visualState.get(ev.unitId);
      if (vs) {
        vs.displayHp = ev.hp;
        if (!ev.alive && vs.displayAlive) triggerVisualKo(u, vs);
      }
    }
  }
  if (battle.animQueue.length > 0) {
    const ev = battle.animQueue.shift();
    if (ev.type === 'move') {
      const rawPath = Array.isArray(ev.path) && ev.path.length > 0
        ? ev.path
        : (ev.fromCol != null && ev.toCol != null
          ? [{ col: ev.fromCol, row: ev.fromRow }, { col: ev.toCol, row: ev.toRow }]
          : []);
      if (rawPath.length >= 2) {
        const points = rawPath.map(step => {
          const t = currentMap.tiles.get(coordKey(offsetToCube(step.col, step.row)));
          return hexToPixel(step.col, step.row, t ? t.height : 0);
        });
        currentAnim = { type: 'move', unitId: ev.unitId, points, progress: 0, speed: 0.14 / Math.max(1, points.length - 1) };
        return;
      }
    }
    if (ev.type === 'lunge') {
      const vs = visualState.get(ev.unitId);
      const tt = currentMap.tiles.get(coordKey(offsetToCube(ev.targetCol, ev.targetRow)));
      const tp = hexToPixel(ev.targetCol, ev.targetRow, tt ? tt.height : 0);
      const ang = vs ? Math.atan2(tp.y - vs.y, tp.x - vs.x) : 0;
      const dist = ev.isRanged ? 10 : 28;
      currentAnim = { type: 'lunge', unitId: ev.unitId, dx: Math.cos(ang) * dist, dy: Math.sin(ang) * dist, isRanged: ev.isRanged, progress: 0, speed: 0.14 };
      return;
    }
    if (ev.type === 'hit') {
      const vs = visualState.get(ev.unitId);
      const ft = currentMap.tiles.get(coordKey(offsetToCube(ev.fromCol, ev.fromRow)));
      const fp = hexToPixel(ev.fromCol, ev.fromRow, ft ? ft.height : 0);
      const ang = vs ? Math.atan2(vs.y - fp.y, vs.x - fp.x) : 0;
      if (vs) vs.hitFlash = 9;
      if (ev.shake) {
        screenShakeFrames = 10;
        hitStopFrames = 4; // ~65ms tactile hit-stop on crit/heavy strike
      }
      // Frame-perfect sync: fire immediately-following popup & hp_sync on the exact impact frame!
      while (battle.animQueue.length > 0 && (battle.animQueue[0].type === 'popup' || battle.animQueue[0].type === 'hp_sync')) {
        const sub = battle.animQueue.shift();
        if (sub.type === 'popup') {
          battle.popups.push({ col: sub.col, row: sub.row, text: sub.text, color: sub.color, ttl: 34 });
        } else if (sub.type === 'hp_sync') {
          const su = battle.getUnit(sub.unitId);
          const svs = visualState.get(sub.unitId);
          if (svs) {
            svs.displayHp = sub.hp;
            if (!sub.alive && svs.displayAlive) triggerVisualKo(su, svs);
          }
        }
      }
      currentAnim = { type: 'hit', unitId: ev.unitId, rx: Math.cos(ang) * 14, ry: Math.sin(ang) * 14, progress: 0, speed: 0.20 };
      return;
    }
    if (ev.type === 'aerial_jump') {
      const ft = currentMap.tiles.get(coordKey(offsetToCube(ev.fromCol, ev.fromRow)));
      const tt = currentMap.tiles.get(coordKey(offsetToCube(ev.toCol, ev.toRow)));
      currentAnim = {
        type: 'aerial_jump',
        unitId: ev.unitId,
        from: hexToPixel(ev.fromCol, ev.fromRow, ft ? ft.height : 0),
        to: hexToPixel(ev.toCol, ev.toRow, tt ? tt.height : 0),
        progress: 0,
        speed: 1 / (ev.duration || 54),
      };
      return;
    }
    if (ev.type === 'knockback') {
      const ft = currentMap.tiles.get(coordKey(offsetToCube(ev.fromCol, ev.fromRow)));
      const tt = currentMap.tiles.get(coordKey(offsetToCube(ev.toCol, ev.toRow)));
      if (ev.collided) screenShakeFrames = 10;
      currentAnim = {
        type: 'knockback',
        unitId: ev.unitId,
        from: hexToPixel(ev.fromCol, ev.fromRow, ft ? ft.height : 0),
        to: hexToPixel(ev.toCol, ev.toRow, tt ? tt.height : 0),
        progress: 0,
        speed: 0.16,
      };
      return;
    }
  }

  // Safety-net sync once all animations for this turn have finished (HP, KO, and exact logical tile coords!)
  for (const u of battle.units) {
    const vs = ensureVisualState(u);
    if (!vs) continue;
    if (vs.displayHp !== u.hp) vs.displayHp = u.hp;
    if (vs.displayAlive && !u.alive) triggerVisualKo(u, vs);
    else if (!vs.displayAlive && u.alive) vs.displayAlive = true;
    if (u.alive && currentMap) {
      const t = currentMap.tiles.get(coordKey(u.coord));
      if (t) {
        const p = hexToPixel(u.col, u.row, t.height);
        if (Math.abs(vs.x - p.x) > 1 || Math.abs(vs.y - p.y) > 1) {
          vs.x = p.x;
          vs.y = p.y;
          vs.hopY = 0;
          vs.lungeX = 0;
          vs.lungeY = 0;
          vs.tilt = 0;
        }
      }
    }
  }

  // Wait for final KO dissolve animation before popping the Victory / Defeat modal!
  if (isRunning && battle.winner) {
    if (koGhosts.length === 0) onBattleFinished();
    return;
  }

  // If no animation running & battle is active, smoothly glide CTB portraits to the next actor before stepping!
  if (isRunning && !battle.winner) {
    if (turnWaitFrames > 0) {
      turnWaitFrames -= speedMult;
      return;
    }
    const alive = battle.units.filter(u => u.alive && !u.inStandby);
    if (alive.length > 0) {
      let minTicks = Infinity;
      for (const u of alive) {
        const spd = Math.max(40, u.derived?.ctb_speed || 150);
        const ticks = Math.max(0, u.ctb) / spd;
        if (ticks < minTicks) minTicks = ticks;
      }
      if (minTicks > 0.02 && isFinite(minTicks)) {
        const targets = new Map();
        for (const u of alive) {
          const spd = Math.max(40, u.derived?.ctb_speed || 150);
          const from = visualCtb.has(u.id) ? visualCtb.get(u.id) : u.ctb;
          const to = Math.max(0, u.ctb - spd * minTicks);
          targets.set(u.id, { from, to });
        }
        for (const vTok of collectBattleVirtualCtbTokens(battle)) {
          const from = visualCtb.has(vTok.id) ? visualCtb.get(vTok.id) : vTok.ctb;
          const to = vTok.ctbSpeed > 0 ? Math.max(0, vTok.ctb - vTok.ctbSpeed * minTicks) : vTok.ctb;
          targets.set(vTok.id, { from, to });
        }
        ctbGlide = { progress: 0, speed: 0.055, targets };
        return;
      }
    }
    try {
      battle.stepTurn();
    } catch (err) {
      console.error('[BattleSession.stepTurn] error:', err);
      battle.log(`⚠️ 戰鬥引擎異常已自動略過該步（${err.message}）`);
    }
    for (const u of battle.units) ensureVisualState(u);
    syncPanels();
    turnWaitFrames = 8;
  }
}

function onBattleFinished() {
  stopBattleLoop();
  const isArena = activeNode?.type === 'arena';
  const isReplay = activeNode?.type === 'replay';
  // Strict expedition isolation: Arena & Replay battles never mutate playerSquad HP/MP, bag, growth, or tavern counter
  if (!isArena && !isReplay) {
    for (const h of playerSquad) {
      const bu = battle.getUnit(h.id);
      if (!bu) continue;
      if (battle.winner === 'ally') {
        h.hp = bu.alive ? bu.hp : Math.max(1, Math.round(h.derived.max_hp * 0.15));
        h.curMp = bu.curMp;
      } else {
        h.hp = bu.hp;
        h.curMp = bu.curMp;
      }
    }
  }

  // Silently send telemetry to local dev_server.py (#8) & Supabase cloud battle_logs
  const report = battle.getBattleReport();
  fetch('/api/telemetry', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(report),
  }).catch(() => {});
  sendCloudBattleLog(report, {
    stageLabel: activeNode ? `第${currentFloor}層・第${activeNode.col + 1}階 ${activeNode.label}` : '',
    nodeType: activeNode?.type || 'battle',
    allyPolicy: squadTacticsConfig.policy,
    allyTempo: squadTacticsConfig.tempo,
  });

  // Reward & per-battle 8:2 growth calculation
  let matGain = 0;
  let growthGain = 0;
  const growthSummary = [];
  const winMeta = {
    startHp: typeof battle._startAllyHpTotal === 'number'
      ? battle._startAllyHpTotal
      : battle.units.filter(u => u.faction === 'ally' && !u.isSummon).reduce((s, u) => s + (u.maxHp || 0), 0),
    endHp: battle.units.filter(u => u.faction === 'ally' && !u.isSummon).reduce((s, u) => s + (u.alive ? Math.max(0, u.hp || 0) : 0), 0),
    deadCount: battle.units.filter(u => u.faction === 'ally' && !u.isSummon && !u.alive).length,
    isExamStage: !!(activeNode?.isExamStage && activeNode?.stageId),
    isFirstClear: false,
    firstClearFreePts: 0,
    firstClearMaterials: 0,
    firstClearTavernRefresh: 0,
  };
  if (battle.winner === 'ally' && !activeNode?.isLocalGhostTest && !isArena && !isReplay) {
    recordTavernStageProgress(1);
    if (activeNode?.isExamStage && activeNode?.stageId) {
      // Phase 2 Exam Stage: Immediate first-clear guild free points + materials; 0 on repeat
      if (!Array.isArray(guildVault.clearedStages)) guildVault.clearedStages = [];
      const isFirstClear = !guildVault.clearedStages.includes(activeNode.stageId);
      winMeta.isFirstClear = isFirstClear;
      if (isFirstClear) {
        guildVault.clearedStages.push(activeNode.stageId);
        const freePts = activeNode.firstClearFreePts || 0;
        const firstMat = activeNode.firstClearMaterials || 0;
        const freeRef = activeNode.firstClearTavernRefresh || 0;
        winMeta.firstClearFreePts = freePts;
        winMeta.firstClearMaterials = firstMat;
        winMeta.firstClearTavernRefresh = freeRef;
        if (freePts > 0) {
          guildVault.guildFreePtsTotal = (guildVault.guildFreePtsTotal || 0) + freePts;
          syncAllRosterGuildFreePoints();
        }
        if (firstMat > 0) {
          guildVault.materials = (guildVault.materials || 0) + firstMat;
          matGain = firstMat;
        }
        if (freeRef > 0) {
          guildVault.freeTavernRefreshes = (guildVault.freeTavernRefreshes || 0) + freeRef;
        }
      } else {
        matGain = 0;
      }
      document.getElementById('battleMatBadge').textContent = `📦 公會材料：${guildVault.materials}`;
    } else {
      if (activeNode.type === 'crystal_frog') {
        runBag.frogKingRevenge = true;
      }
      const frogKingBonusMat = (activeNode.type === 'boss' && activeNode._hadFrogKing) ? 30 : 0;
      const baseGain = (activeNode.type === 'boss' ? 35 : activeNode.type === 'double_pack' ? 32 : activeNode.type === 'crystal_frog' ? 25 : activeNode.type === 'ghost' ? 22 : activeNode.type === 'elite' ? 16 : 8) + frogKingBonusMat;
      const hasLogistics = [...playerSquad, ...reserveSquad].some(h => hasHeroPersonality(h, '後勤專家'));
      const logisticsMult = hasLogistics ? 1.12 : 1;
      matGain = Math.round(baseGain * (1 + (runBag.materialBonusPct || 0) / 100) * logisticsMult);
      runBag.materials += matGain;
      if (activeNode.type === 'boss' && activeNode._hadFrogKing) {
        runBag.fruits = (runBag.fruits || 0) + 1;
        runBag.frogKingRevenge = false;
      }
      document.getElementById('battleMatBadge').textContent = `📦 材料：${runBag.materials}`;

      const baseNodeXp = activeNode.type === 'boss'
        ? 90
        : (activeNode.type === 'elite' || activeNode.type === 'double_pack' || activeNode.type === 'f2_duke_patrol')
          ? 60
          : (activeNode.type === 'ghost' || activeNode.type === 'crystal_frog')
            ? 45
            : 28;
      const cap = getFloorNakedCap(1, currentFloor);
      let cappedAllies = 0;
      for (const h of playerSquad) {
        const hardCap = Math.min(h.totalPotentialCap || 365, cap);
        const curTotal = getHeroGrowthSum(h);
        const decayMult = calcFloorLinearDecayMult(hardCap, curTotal);
        if (decayMult <= 0) {
          h.growth_xp = 0;
          cappedAllies++;
          continue;
        }
        const xpGain = Math.round(baseNodeXp * decayMult);
        h.growth_xp = Number(h.growth_xp || 0) + xpGain;
        let ptsGained = 0;
        while (h.growth_xp >= 100 && getHeroGrowthSum(h) < hardCap) {
          h.growth_xp -= 100;
          h.evUnspent = Number(h.evUnspent || 0) + 1;
          ptsGained += 1;
        }
        if (getHeroGrowthSum(h) >= hardCap) {
          h.growth_xp = 0;
        }
        const multTag = decayMult < 1 ? ` ×${decayMult.toFixed(2)}` : '';
        const ptTag = ptsGained > 0 ? ` ➔ 自由點+${ptsGained}` : '';
        growthSummary.push(`${h.name}(+${xpGain} XP${multTag}${ptTag})`);
      }
      if (cappedAllies > 0) {
        growthSummary.push(`${cappedAllies}人已達本層上限(${cap})`);
      }
      if (hasLogistics) {
        growthSummary.push('📦後勤專家材料+12%');
      }
    }
    // 5+2 Reserve Bench Recovery: benched units recover 5% max HP per battle
    const benchRecovered = [];
    for (const rh of reserveSquad) {
      const hpRec = Math.max(1, Math.round(rh.derived.max_hp * 0.05));
      const oldHp = rh.hp;
      rh.hp = Math.min(rh.derived.max_hp, rh.hp + hpRec);
      if (rh.hp > oldHp) benchRecovered.push(rh.name);
    }
    if (benchRecovered.length > 0) {
      growthSummary.push(`🪑後備輪休回血5%(${benchRecovered.join('、')})`);
    }
    // 追蹤上一場是否位於後備席（供 01.【最佳第六人】使用）
    for (const h of playerSquad) h.wasReserveLastBattle = false;
    for (const rh of reserveSquad) rh.wasReserveLastBattle = true;
    saveGameProgress();
  }

  // Send < 5 KB deterministic replay packet to cloud ghost owner when a real cloud ghost battle finishes
  if (activeNode?.type === 'ghost' && !activeNode?.isLocalGhostTest && activeNode?.ghostSquad?.isCloud && activeNode?.ghostSquad?.clientId && activeNode._replaySnapshot) {
    const snap = activeNode._replaySnapshot;
    const defenderWon = report.winner === 'enemy';
    const isDrawRes = report.winner === 'draw';
    sendCloudGhostReport(activeNode.ghostSquad.clientId, {
      report_id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      floor: snap.floor,
      map_id: snap.map_id,
      seed: snap.seed,
      defender_guild_name: activeNode.ghostSquad.guildName || '遠方公會',
      challenger_guild_name: guildVault.guildName || '邊境冒險者公會',
      campfire_result: snap.campfire_result,
      entry_state: snap.entry_state,
      winner: isDrawRes ? 'draw' : (defenderWon ? 'defender' : 'challenger'),
      reward_materials: defenderWon ? (snap.floor === 1 ? 25 : 35) : 0,
      defender_blueprint: snap.defender_blueprint,
      challenger_blueprint: snap.challenger_blueprint,
    });
  }

  showPostBattleModal(report, matGain, growthSummary, winMeta);
}

function showPostBattleModal(report, matGain, growthSummary = [], winMeta = null) {
  const isWin = report.winner === 'ally';
  const isEscaped = report.winner === 'escaped';
  const isDraw = report.winner === 'draw';
  const isBoss = activeNode && activeNode.type === 'boss';

  // Compute battle victory grade from (entry HP - remaining HP) / entry HP
  const startHp = Math.max(1, winMeta?.startHp || 1);
  const endHp = Math.max(0, winMeta?.endHp ?? startHp);
  const hpLossRatio = Math.max(0, startHp - endHp) / startHp;
  const deadCount = winMeta?.deadCount || 0;
  let winGradeIcon = '🏆';
  let winGradeLabel = '大獲全勝！';
  let winGradeFlavor = '全員狀態穩健，輕鬆壓制敵陣！';
  if (hpLossRatio > 0.60 || deadCount >= 2) {
    winGradeIcon = '🔥';
    winGradeLabel = '千鈞一髮！';
    winGradeFlavor = '在生死一線間險勝對手！';
  } else if (hpLossRatio > 0.25 || deadCount === 1) {
    winGradeIcon = '⚔️';
    winGradeLabel = '勢均力敵！';
    winGradeFlavor = '歷經一番激戰，成功擊退敵軍！';
  }

  document.getElementById('resTitle').textContent = isEscaped
    ? '🐸 結晶蛙逃走了！'
    : isDraw
      ? '⏳ 達 20 戰場輪次・平局結束'
      : isWin
        ? (isBoss ? `👑 第 ${currentFloor} 層層主討伐成功・${winGradeLabel}` : `${winGradeIcon} ${winGradeLabel}`)
        : '🏃 鎩羽而歸';

  const growthLine = growthSummary.length > 0 ? ` ${growthSummary.join('、')}。` : '';
  const frogKillWarn = (isWin && activeNode?.type === 'crystal_frog')
    ? ' ⚠️ 結晶蛙臨死前發出共鳴悲鳴——本層第 16 階頭目戰將有【晶背巨蛙王】前來復仇助陣（擊敗可額外獲得材料 +30 與 1 顆界門靈果）！'
    : '';
  const frogBossBonusNote = (isWin && isBoss && activeNode?._hadFrogKing)
    ? ' 🐸 一併擊退復仇助陣的【晶背巨蛙王】，額外奪得界門材料 +30 與界門靈果 × 1！'
    : '';
  let winSubtitle = `經歷 ${report.turns} 次行動，${winGradeFlavor}`;
  if (winMeta?.isExamStage) {
    if (winMeta.isFirstClear) {
      const rewardParts = [];
      if (winMeta.firstClearMaterials > 0) rewardParts.push(`界門材料 × ${winMeta.firstClearMaterials}`);
      if (winMeta.firstClearFreePts > 0) rewardParts.push(`全公會自由配點 +${winMeta.firstClearFreePts}`);
      if (winMeta.firstClearTavernRefresh > 0) rewardParts.push(`酒館免費刷新 +${winMeta.firstClearTavernRefresh} 次`);
      if (rewardParts.length > 0) winSubtitle += ` 🎉 首次通關獎勵：${rewardParts.join('、')}！`;
    }
    if (growthLine) winSubtitle += growthLine;
  } else if (isBoss) {
    winSubtitle = `你成功擊倒了【${activeNode?.label || '層主'}】，${winGradeFlavor}${matGain > 0 ? ` 獲得界門材料 × ${matGain}！` : ''}${frogBossBonusNote}${growthLine}`;
  } else {
    winSubtitle = `經歷 ${report.turns} 次行動，${winGradeFlavor}${matGain > 0 ? ` 獲得界門材料 × ${matGain}。` : ''}${frogKillWarn}${growthLine}`;
  }
  document.getElementById('resSubtitle').textContent = isEscaped
    ? '結晶蛙趁著包圍網露出的空隙鑽入裂隙深處，沒能攔下牠的結晶戰利品。'
    : isDraw
      ? `雙方鏖戰滿 20 戰場輪次未分勝負！本趟爬塔強制結束，你們可將先前已累積的 ${runBag.materials} 份界門材料全數帶回公會倉庫。`
      : isWin
        ? winSubtitle
        : '此役鎩羽而歸，已先行入帳的首通自由點與材料皆全數保留，先回公會整軍配裝再戰！';

  const maxVal = Math.max(
    1,
    ...report.allies.map(a => Math.max(a.dmgDealt, a.dmgTaken, (a.healDone || 0) + (a.shieldDone || 0)))
  );
  const allyList = (report.allies || []).filter(u => !u.isSummon);
  const enemyList = (report.enemies || []).filter(u => !u.isSummon);
  const allShownUnits = [...allyList, ...enemyList];
  const maxValShared = Math.max(
    1,
    ...allShownUnits.flatMap(a => [a.dmgDealt || 0, a.dmgTaken || 0, (a.healDone || 0) + (a.shieldDone || 0)])
  );

  const unitLookup = new Map();
  const renderStatRowCard = (a, sideTag, idx) => {
    const uKey = `${sideTag}_${idx}`;
    unitLookup.set(uKey, a);
    const supportTotal = (a.healDone || 0) + (a.shieldDone || 0);
    const supportLabel = (a.healDone > 0 && a.shieldDone > 0)
      ? `${a.healDone}/${a.shieldDone}`
      : `${supportTotal}`;
    const avatarSrc = a.sprite || (a.appearance ? renderPaperDollDataUrl(a.appearance) : '');
    const avatarHtml = avatarSrc
      ? `<img src="${avatarSrc}" alt="${a.name}" style="width:32px;height:32px;object-fit:contain;border-radius:5px;background:${sideTag === 'enemy' ? '#f3d9d9' : '#e6efdf'};border:1.5px solid ${sideTag === 'enemy' ? '#b85454' : '#6c8f58'};flex-shrink:0;" />`
      : `<div style="width:32px;height:32px;border-radius:5px;display:flex;align-items:center;justify-content:center;font-size:14px;background:${sideTag === 'enemy' ? '#f3d9d9' : '#e6efdf'};border:1.5px solid ${sideTag === 'enemy' ? '#b85454' : '#6c8f58'};flex-shrink:0;">${sideTag === 'enemy' ? '⚔️' : '🛡️'}</div>`;
    const koText = a.alive ? '' : (sideTag === 'ally' ? '（戰倒後救回）' : '（陣亡）');
    const skillEntries = Object.entries(a.skillsUsed || {}).filter(([, cnt]) => cnt > 0);
    const skillLineHtml = skillEntries.length > 0
      ? `<div style="font-size:10.5px;color:#6b5234;margin-top:4px;padding-top:3px;border-top:1px dashed #dfcfb2;line-height:1.35;">出招：${skillEntries.map(([skName, cnt]) => `${skName}×${cnt}`).join('・')}</div>`
      : '';
    return `
      <div class="stat-row-card" style="${sideTag === 'enemy' ? 'border-color:#c9908a;background:#fbf2ef;' : ''}">
        <div class="stat-row-top" style="align-items:center;gap:8px;">
          <div class="res-unit-hover-trigger" data-unit-key="${uKey}" style="display:flex;align-items:center;gap:7px;cursor:help;">
            ${avatarHtml}
            <span style="text-decoration:underline dotted #8a6d43;text-underline-offset:3px;">${a.name}${koText}${a.kills > 0 ? ` <small style="color:#a83226;">(${a.kills}殺)</small>` : ''}</span>
          </div>
          <span style="font-weight:normal; color:#5a452e;">剩餘 HP ${a.hpEnd}/${a.maxHp}</span>
        </div>
        <div class="bar-group">
          <span>輸出</span>
          <div class="bar-track"><div class="bar-fill dmg" style="width:${Math.round(((a.dmgDealt || 0) / maxValShared) * 100)}%"></div></div>
          <span style="text-align:right;">${a.dmgDealt || 0}</span>
        </div>
        <div class="bar-group">
          <span>承傷</span>
          <div class="bar-track"><div class="bar-fill tank" style="width:${Math.round(((a.dmgTaken || 0) / maxValShared) * 100)}%"></div></div>
          <span style="text-align:right;">${a.dmgTaken || 0}</span>
        </div>
        <div class="bar-group">
          <span>治／盾</span>
          <div class="bar-track"><div class="bar-fill heal" style="width:${Math.round((supportTotal / maxValShared) * 100)}%"></div></div>
          <span style="text-align:right;">${supportLabel}</span>
        </div>
        ${skillLineHtml}
      </div>
    `;
  };

  const statsBox = document.getElementById('resStatsBox');
  if (enemyList.length > 0) {
    statsBox.innerHTML = `
      <div style="font-size:11.5px;color:#6b4e2e;margin-bottom:6px;">💡 將滑鼠移至任一角色／魔物頭像或名稱上，即可檢視完整六維、天賦、個性、配招與裝備。</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:10px;">
        <div>
          <div style="font-weight:bold;color:#2f5a2b;font-size:13px;margin-bottom:5px;">🛡️ 我方出戰數據（${allyList.length} 人）</div>
          ${allyList.map((a, i) => renderStatRowCard(a, 'ally', i)).join('')}
        </div>
        <div>
          <div style="font-weight:bold;color:#8c2a2a;font-size:13px;margin-bottom:5px;">⚔️ 敵方出戰數據（${enemyList.length} 名）</div>
          ${enemyList.map((e, i) => renderStatRowCard(e, 'enemy', i)).join('')}
        </div>
      </div>
    `;
  } else {
    statsBox.innerHTML = allyList.map((a, i) => renderStatRowCard(a, 'ally', i)).join('');
  }

  // Hover / Click Inspector Popover for any unit avatar in post-battle stats
  let popEl = document.getElementById('resUnitInspectorPopover');
  if (!popEl) {
    popEl = document.createElement('div');
    popEl.id = 'resUnitInspectorPopover';
    popEl.style.cssText = 'position:fixed;z-index:99999;display:none;max-width:340px;background:#fcf6e8;border:2px solid #7a5c38;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,0.38);padding:10px 12px;font-size:12px;color:#2b2118;pointer-events:none;line-height:1.5;';
    document.body.appendChild(popEl);
  }
  const WT_ZH = { shield_sword: '劍盾', greatsword: '戰刃', polearm: '長柄', dagger: '雙匕', bow: '戰弓', staff: '法杖' };
  const AC_ZH = { plate: '重甲', leather: '輕甲', robe: '法袍' };
  const SLOT_ZH = { weapon: '武器', armor: '胸甲', helmet: '頭盔', boots: '鞋履', accessory: '飾品' };
  const COND_ZH = {
    always: '無條件施放',
    ally_hp_lt_65: '友軍 HP < 65%',
    ally_hp_lt_40: '友軍 HP < 40%',
    ally_has_ailment: '友軍有異常',
    enemy_hp_lt_50: '敵方 HP < 50%',
    enemy_charging: '敵方蓄力／詠唱中',
    enemy_has_ailment: '敵方有異常',
    enemy_has_shield: '敵方有護盾',
    enemy_in_range: '射程內有敵人',
    aoe_enemies_ge_2: '範圍內 ≥ 2 敵',
    aoe_enemies_ge_3: '範圍內 ≥ 3 敵',
    reserve_ap_2: '存滿 2 AP 施放',
    reserve_ap_3: '存滿 3 AP 施放',
    reserve_ap_4: '存滿 4 AP 施放',
  };
  const TGT_ZH = {
    self: '自身',
    nearest_enemy: '最近敵人',
    lowest_hp_enemy: '血量最低敵人',
    highest_threat: '最高威脅敵人',
    highest_atk_enemy: '最高攻敵人',
    max_aoe_enemies: '範圍最多敵人',
    lowest_hp_ally: '血量最低友軍',
    highest_atk_ally: '最高攻友軍',
    ally_has_ailment: '異常狀態友軍',
  };
  const buildUnitInspectorHtml = u => {
    const st = u.effectiveStats || u.baseStats || {};
    const nakedSum = ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'].reduce((s, k) => s + (Number(u.baseStats?.[k]) || 0), 0);
    const ksNames = (u.keystones || []).map(kid => CORE_KEYSTONES.find(k => k.id === kid)?.name || kid);
    const gambits = Array.isArray(u.gambits) ? u.gambits : [];
    const sortedSkills = [...(u.skills || [])].sort((a, b) => {
      const ia = gambits.findIndex(g => g.skillId === a.id);
      const ib = gambits.findIndex(g => g.skillId === b.id);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    const skLines = sortedSkills.map((sk, idx) => {
      const lib = SKILL_LIBRARY.find(x => x.id === sk.id);
      const brNames = (sk.branches || []).map(bid => {
        const bObj = lib?.branches?.find(b => b.id === bid);
        return bObj ? `${bObj.kind}・${bObj.name}` : bid;
      });
      const g = gambits.find(x => x.skillId === sk.id);
      const gTxt = g
        ? `<div style="margin-left:12px;font-size:10.5px;color:#5f4b32;">↳ 條件：${COND_ZH[g.condition] || g.condition} ｜ 目標：${TGT_ZH[g.target] || g.target}${g.enabled === false ? '（停用）' : ''}</div>`
        : '';
      return `<div>${idx + 1}. <b>${sk.name}</b> ${brNames.length ? `<span style="color:#8c4a00;background:#f5dfa0;padding:0 4px;border-radius:3px;font-size:11px;">${brNames.join(' / ')}</span>` : '<span style="color:#9a8870;font-size:11px;">（未點強化分支）</span>'}${gTxt}</div>`;
    });
    const eqLines = Object.entries(u.equipment || {}).map(([slot, eq]) =>
      `${SLOT_ZH[slot] || slot}：${eq.name}${eq.tier ? ` (T${eq.tier})` : ''}`
    );
    const d = u.derived || {};
    return `
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #d5c19c;padding-bottom:4px;margin-bottom:6px;">
        <b style="font-size:13.5px;color:${u.faction === 'enemy' ? '#8c2a2a' : '#2f5a2b'};">${u.faction === 'enemy' ? '⚔️' : '🛡️'} ${u.name}</b>
        <span style="font-size:11px;background:#ece0c4;padding:1px 6px;border-radius:4px;">${WT_ZH[u.weaponType] || u.weaponType || '-'} ／ ${AC_ZH[u.armorClass] || u.armorClass || '-'}</span>
      </div>
      <div style="margin-bottom:5px;">
        <b>有效六維</b>（裸體總和 ${nakedSum}）：<br/>
        STR ${st.STR ?? '-'} ｜ AGI ${st.AGI ?? '-'} ｜ CON ${st.CON ?? '-'}<br/>
        PER ${st.PER ?? '-'} ｜ MAG ${st.MAG ?? '-'} ｜ CHA ${st.CHA ?? '-'}
      </div>
      ${d.phys_atk != null ? `<div style="font-size:11px;color:#5a452e;margin-bottom:5px;">物攻 ${d.phys_atk}｜魔攻 ${d.mag_atk}｜物防 ${d.phys_def}｜魔防 ${d.mag_def}｜速 ${d.ctb_speed}｜暴 ${d.crit_rate}%｜閃 ${d.dodge_pct}%｜格 ${d.block_pct}%</div>` : ''}
      <div style="margin-bottom:4px;"><b>核心天賦</b>：${ksNames.length ? ksNames.join('、') : '無'}</div>
      <div style="margin-bottom:5px;"><b>個性</b>：${(u.personalities || []).length ? u.personalities.join('、') : '無'}</div>
      <div style="margin-bottom:5px;"><b>配招與 AI 優先序</b>：${skLines.length ? skLines.join('') : '<br/>基礎普攻'}</div>
      ${eqLines.length ? `<div style="font-size:11px;color:#5a452e;border-top:1px dashed #d5c19c;padding-top:4px;"><b>裝備</b>：${eqLines.join(' ／ ')}</div>` : ''}
    `;
  };
  const placePopover = ev => {
    const pad = 16;
    const w = popEl.offsetWidth || 330;
    const h = popEl.offsetHeight || 260;
    const modalRect = document.querySelector('#resultModal .modal-card')?.getBoundingClientRect();
    let left;
    if (modalRect && modalRect.right + w + 16 < window.innerWidth) {
      left = modalRect.right + 12; // Dock cleanly outside right of modal so it never covers cards
    } else if (modalRect && modalRect.left - w - 16 > 0) {
      left = modalRect.left - w - 12; // Or dock outside left of modal
    } else {
      left = ev.clientX + pad;
      if (left + w > window.innerWidth - 8) left = Math.max(8, ev.clientX - w - pad);
    }
    let top = Math.max(12, Math.min(window.innerHeight - h - 12, ev.clientY - 40));
    popEl.style.left = `${left}px`;
    popEl.style.top = `${top}px`;
  };
  statsBox.querySelectorAll('.res-unit-hover-trigger').forEach(el => {
    el.addEventListener('mouseenter', ev => {
      const u = unitLookup.get(el.dataset.unitKey);
      if (!u) return;
      popEl.innerHTML = buildUnitInspectorHtml(u);
      popEl.style.display = 'block';
      placePopover(ev);
    });
    el.addEventListener('mousemove', placePopover);
    el.addEventListener('mouseleave', () => { popEl.style.display = 'none'; });
  });

  // Post-battle round-by-round battle log review (第 1 輪 / 第 2 輪 / ...) with Ally/Enemy filter
  const cycleKeys = Object.keys(report.cycleLogs || {}).map(Number).sort((a, b) => a - b);
  if (cycleKeys.length > 0) {
    const reviewId = 'postBattleReviewWrap';
    const allyNames = (report.allies || []).map(u => u.name).filter(Boolean);
    const enemyNames = (report.enemies || []).map(u => u.name).filter(Boolean);
    let activeReviewCycle = cycleKeys[0];
    let activeReviewSide = 'all';
    const tabsHtml = cycleKeys.map((c, idx) =>
      `<button class="pixel-btn sm btn-review-cycle ${idx === 0 ? 'gold' : ''}" data-cycle="${c}" style="padding:2px 8px;font-size:11px;">第 ${c} 輪 (${report.cycleLogs[c].length})</button>`
    ).join(' ');
    document.getElementById('resStatsBox').insertAdjacentHTML('beforeend', `
      <details id="${reviewId}" style="margin-top:10px;background:rgba(44,34,24,0.08);border:1px solid #b89f78;border-radius:6px;padding:8px 10px;">
        <summary style="cursor:pointer;font-weight:bold;color:#4a351e;font-size:13px;">📜 戰後逐輪詳細戰報（共 ${cycleKeys.length} 戰場輪次｜點擊展開）</summary>
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;margin:8px 0;">
          <div style="display:flex;flex-wrap:wrap;gap:5px;">${tabsHtml}</div>
          <div style="display:flex;gap:4px;">
            <button class="pixel-btn sm btn-review-side gold" data-side="all" style="padding:2px 7px;font-size:11px;">全部</button>
            <button class="pixel-btn sm btn-review-side" data-side="ally" style="padding:2px 7px;font-size:11px;">🛡️ 我方</button>
            <button class="pixel-btn sm btn-review-side" data-side="enemy" style="padding:2px 7px;font-size:11px;">⚔️ 敵方</button>
          </div>
        </div>
        <div id="postBattleReviewBody" style="max-height:210px;overflow-y:auto;font-size:12px;line-height:1.55;background:#faf4e6;border:1px solid #cbb692;border-radius:4px;padding:6px 8px;color:#2b2118;"></div>
      </details>
    `);
    const matchSide = (line, side) => {
      if (side === 'all') return true;
      const clean = String(line || '').replace(/^[^\u4e00-\u9fffA-Za-z0-9]+/, '');
      if (side === 'ally') return allyNames.some(n => clean.startsWith(n) || line.includes(` ${n} `));
      return enemyNames.some(n => clean.startsWith(n) || line.includes(` ${n} `));
    };
    const renderCycle = (c, side = activeReviewSide) => {
      activeReviewCycle = c;
      activeReviewSide = side;
      const lines = (report.cycleLogs[c] || []).filter(line => matchSide(line, side));
      document.getElementById('postBattleReviewBody').innerHTML = lines.map((line, i) =>
        `<div style="padding:2px 0;border-bottom:1px dashed #e3d5ba;"><span style="color:#8a6d43;margin-right:6px;">#${i + 1}</span>${line}</div>`
      ).join('') || '<div style="color:#7a654a;">本輪此篩選無紀錄</div>';
      document.querySelectorAll(`#${reviewId} .btn-review-cycle`).forEach(btn => {
        btn.classList.toggle('gold', Number(btn.dataset.cycle) === c);
      });
      document.querySelectorAll(`#${reviewId} .btn-review-side`).forEach(btn => {
        btn.classList.toggle('gold', btn.dataset.side === side);
      });
    };
    renderCycle(cycleKeys[0], 'all');
    document.querySelectorAll(`#${reviewId} .btn-review-cycle`).forEach(btn => {
      btn.addEventListener('click', () => renderCycle(Number(btn.dataset.cycle), activeReviewSide));
    });
    document.querySelectorAll(`#${reviewId} .btn-review-side`).forEach(btn => {
      btn.addEventListener('click', () => renderCycle(activeReviewCycle, btn.dataset.side));
    });
  }

  const actionsEl = document.getElementById('resActions');
  if (activeNode?.overworldBattleCtx) {
    const owCtx = activeNode.overworldBattleCtx;
    const isWin = report.winner === 'ally';
    const isOwBoss = owCtx.encounterSpec?.tier === 'boss' || owCtx.isBoss;
    if (isWin && isOwBoss) {
      guildVault.bossClears = (guildVault.bossClears || 0) + 1;
      guildVault.maxUnlockedFloor = Math.max(guildVault.maxUnlockedFloor || 1, (currentFloor || 1) + 1);
      guildHallBridge?.awardBossRankPoints();
      saveGameProgress();
    }
    document.getElementById('resTitle').textContent = isWin
      ? `🔮 界門實戰勝利：${owCtx.label}`
      : `🔮 界門實戰受挫：${owCtx.label}`;
    document.getElementById('resSubtitle').textContent = '戰果將即時回寫至界門水晶球（累計每場負傷度並檢核戰後黃雀在後）。';
    actionsEl.innerHTML = `<button id="btnReturnToCrystalBall" class="pixel-btn gold">🔮 返回界門水晶球繼續探索 ▸</button>`;
    document.getElementById('btnReturnToCrystalBall').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      const allyUnits = (battle?.units || []).filter((u) => (u.faction === 'ally' || u.team === 'ally') && !u.isSummon);
      const avgHpPct = allyUnits.length
        ? Math.round((allyUnits.reduce((s, u) => s + Math.max(0, u.hp) / Math.max(1, u.maxHp), 0) / allyUnits.length) * 100)
        : (isWin ? 75 : 20);
      const koIds = allyUnits.filter((u) => u.hp <= 0 || !u.alive).map((u) => u.id);
      const memberHpPctMap = Object.fromEntries(
        allyUnits.map((u) => [
          u.id,
          u.alive && u.hp > 0 ? Math.max(1, Math.round((u.hp / Math.max(1, u.maxHp)) * 100)) : 15,
        ])
      );
      if (isWin) {
        for (const h of playerSquad) h.merit = Number(h.merit || 0) + (isOwBoss ? 8 : 2);
      } else if (allyUnits.length > 0 && koIds.length >= allyUnits.length) {
        guildHallBridge?.recordDemoProgress?.({ wipe: true });
      }
      saveGameProgress();
      stopBattleLoop();
      showScene('town');
      overworldBridge?.onRealBattleFinished({
        squadId: owCtx.squadId,
        victory: isWin,
        endHpPct: avgHpPct,
        memberHpPctMap,
        koIds,
        battleRounds: Number(battle?.cycleNum || 1),
        encounterSpec: owCtx.encounterSpec || null,
      });
    });
  } else if (activeNode?.type === 'sandbox') {
    document.getElementById('resTitle').textContent = '🧪 假人技能測試結算';
    document.getElementById('resSubtitle').textContent = '正在自動保存本次詳細測試戰報至 logs/sandbox_tests/ ...';
    saveSandboxBattleLog(report).then(saved => {
      document.getElementById('resSubtitle').textContent = saved?.file
        ? `✅ 測試戰報已自動存檔：logs/sandbox_tests/${saved.file}（完全隔離遠征進度）`
        : '⚠️ 本機伺服器未開啟存檔接口（已保留本頁數據可供檢視）';
    });
    actionsEl.innerHTML = `
      <button id="btnSandboxRetry" class="pixel-btn">🔄 調整配招／假人再測</button>
      <button id="btnSandboxBackTown" class="pixel-btn gold">🏰 返回公會大廳 ▸</button>
    `;
    document.getElementById('btnSandboxRetry').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      openTown('🧪 假人測試結束，已返回公會大廳。');
      openSandboxModal();
    });
    document.getElementById('btnSandboxBackTown').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      openTown('🧪 假人測試結束，已返回公會大廳。');
    });
  } else if (activeNode?.type === 'replay') {
    const rep = activeNode.replayReport;
    document.getElementById('resTitle').textContent = isDraw ? '📼 戰報重播：平局' : (report.winner === 'ally' ? '📼 戰報重播：左方小隊獲勝！' : '📼 戰報重播：右方小隊獲勝！');
    document.getElementById('resSubtitle').textContent = `戰報編號：${rep?.report_id || '-'}｜Seed：${rep?.seed ?? '-'}（0-Token 本地確定性重播）。`;
    actionsEl.innerHTML = `<button id="btnReplayBackTown" class="pixel-btn gold">🏰 返回公會大廳 ▸</button>`;
    document.getElementById('btnReplayBackTown').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      openTown('📼 戰報重播結束，已返回公會大廳。');
    });
  } else if (activeNode?.type === 'arena') {
    if (isWin && !String(activeNode.id || '').startsWith('simboard_')) {
      guildHallBridge?.recordDemoProgress?.({ arena_win: true });
    }
    document.getElementById('resTitle').textContent = isDraw
      ? '⏳ 競技場切磋平局！'
      : (isWin ? '🏆 競技場切磋勝利！' : '⚔️ 競技場切磋惜敗');
    document.getElementById('resSubtitle').textContent =
      `對手：${activeNode.ghostSquad?.name || '競技場隊伍'}（純切磋模式，已完全隔離爬塔血魔、行囊與進度）。`;
    actionsEl.innerHTML = `
      <button id="btnArenaRematch" class="pixel-btn">🔄 再戰一場</button>
      <button id="btnArenaBackHub" class="pixel-btn gold">🏟️ 返回公會競技場 ▸</button>
    `;
    document.getElementById('btnArenaRematch').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      startNodeBattle({ ...activeNode });
    });
    document.getElementById('btnArenaBackHub').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      openTown('🏟️ 競技場切磋結束，全隊狀態完好無損。');
      openArenaModal();
    });
  } else if (activeNode?.isLocalGhostTest) {
    actionsEl.innerHTML = `
      <button id="btnLocalGhostRetry" class="pixel-btn">🔄 再測一場（隨機匹配）</button>
      <button id="btnLocalGhostBackTown" class="pixel-btn gold">🏰 返回公會大廳 ▸</button>
    `;
    document.getElementById('btnLocalGhostRetry').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      for (const h of playerSquad) { h.hp = h.derived.max_hp; h.curMp = h.derived.max_mp; }
      const ghost = pickMatchedGhostSquad();
      if (!ghost) { openTown('幽靈測試結束，已返回公會大廳。'); return; }
      startNodeBattle({ id: 'local_ghost_test', col: 5, type: 'ghost', label: `🧪 本機幽靈測試・${ghost.name || '陌生小隊'}`, ghostSquad: ghost, isLocalGhostTest: true });
    });
    document.getElementById('btnLocalGhostBackTown').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      openTown('🧪 本機幽靈測試戰結束，已恢復全隊狀態並返回公會大廳。');
    });
  } else if (isWin && isBoss) {
    if (!Array.isArray(guildVault.clearedFloors)) guildVault.clearedFloors = [];
    if (!guildVault.clearedFloors.includes(currentFloor)) guildVault.clearedFloors.push(currentFloor);
    if (currentFloor === 1) {
      guildVault.maxUnlockedFloor = Math.max(guildVault.maxUnlockedFloor || 1, 2);
      saveGameProgress();
      actionsEl.innerHTML = `<button id="btnRunExtractTown" class="pixel-btn gold">👑 征服第 1 層！凱旋返回邊境公會（公會晉升積分 +20）▸</button>`;
    } else {
      actionsEl.innerHTML = `<button id="btnRunExtractTown" class="pixel-btn gold">👑 征服第 ${currentFloor} 層！凱旋返回邊境公會（公會晉升積分 +20）▸</button>`;
    }
    document.getElementById('btnRunExtractTown').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      const burialBonus = runBag.buriedFallenF1 ? 15 : 0;
      guildVault.materials += runBag.materials + burialBonus;
      guildVault.fruits += runBag.fruits;
      guildVault.bossClears++;
      guildHallBridge?.awardBossRankPoints();
      const burialNote = burialBonus > 0 ? `（另外，你在舊戰場安葬的冒險者遺族派人送來謝禮 +${burialBonus} 結晶能量！）` : '';
      openTown(`👑 恭喜征服第 ${currentFloor} 層！公會評級積分 +20！${burialNote}`, true);
    });
  } else if (isDraw) {
    actionsEl.innerHTML = `<button id="btnDrawToTown" class="pixel-btn gold">🏰 平局撤離，帶回 ${runBag.materials} 份材料回公會 ▸</button>`;
    document.getElementById('btnDrawToTown').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      guildVault.materials += runBag.materials;
      guildVault.fruits += runBag.fruits;
      openTown(`雙方鏖戰 20 輪平局撤離！先前累積的 ${runBag.materials} 份界門材料已全數存入公會倉庫。`, true);
    });
  } else if (isWin || isEscaped) {
    actionsEl.innerHTML = `<button id="btnWinToTown" class="pixel-btn gold">🏰 凱旋返回邊境公會 ▸</button>`;
    document.getElementById('btnWinToTown').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      openTown('🏆 戰鬥結束，已安全返回邊境公會！');
    });
  } else {
    actionsEl.innerHTML = `<button id="btnDefeatToTown" class="pixel-btn gold">🏰 鎩羽而歸，返回公會整軍 ▸</button>`;
    document.getElementById('btnDefeatToTown').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      openTown('鎩羽而歸！回公會重新配點、鍛造裝備與調整戰術後再挑戰吧。', true);
    });
  }

  document.getElementById('resultModal').classList.add('open');
}

function getUnitCastKind(u) {
  if (!u) return null;
  if (u.charging) return 'charge';
  if (u.casting) {
    const k = u.casting.skill?.kind;
    return (k === 'offensive_spell' || k === 'utility_spell') ? 'spell' : 'charge';
  }
  return null;
}

function getExpeditionMaxPer() {
  const pool = [...playerSquad, ...reserveSquad];
  let best = 15;
  for (const h of pool) {
    const base = (h.baseStats?.PER || 0) + (h.evStats?.PER || 0);
    let gear = 0;
    for (const eq of Object.values(h.equipment || {})) {
      if (eq?.baseStat?.key === 'PER') gear += eq.baseStat.val || 0;
      if (eq?.secondaryBaseStat?.key === 'PER') gear += eq.secondaryBaseStat.val || 0;
    }
    best = Math.max(best, Math.min(150, base + gear));
  }
  return best;
}

function formatUnitHoverTooltip(u) {
  if (!u) return '';
  const d = u.derived;
  const pers = (u.personalities || []).map(p => p.name).join('、') || '無';
  const sks = (u.skills || []).map(s => `【${s.name}】`).join(' ') || '基礎普攻';
  const tags = [];
  if (u.shield > 0) tags.push(`🛡️護盾 ${u.shield}`);
  if (u.stance === 'guard') tags.push('🛡️堅守警戒');
  const ck = getUnitCastKind(u);
  if (ck === 'charge') tags.push('⚔️蓄力中');
  else if (ck === 'spell') tags.push('🔮詠唱中');
  if (u.burn > 0) tags.push(`🔥點燃(${u.burn})`);
  if (u.bleed > 0) tags.push(`🩸流血(${u.bleed})`);
  if (u.poison > 0) tags.push(`☠️中毒×${u.poison}`);
  if (u.frost > 0) tags.push('❄️結霜');
  if (u.freeze > 0) tags.push('🧊冰凍');
  if (u.stun > 0) tags.push('💫暈眩');
  if (u.ccAdapt > 0) tags.push(`抗控+${u.ccAdapt}`);
  if (u.armorBreak > 0) tags.push('破甲');
  const statusLine = tags.length > 0 ? `\n狀態：${tags.join(' ')}` : '';
  const bmLabel = BEHAVIOR_LABELS[u.behaviorMode] || (u.behaviorMode === 'flee' ? '全力逃竄' : u.behaviorMode);

  if (u.faction === 'ally') {
    const spStr = (u.specialAp && u.specialAp.length > 0) ? ` (+${u.specialAp.join('/')})` : '';
    return `${u.name}（${bmLabel}）\n生命 ${u.hp}/${u.maxHp} ｜ 架勢 ${u.poise ?? 0}/${u.maxPoise ?? 0}${u.poiseLockedZero ? ' (失衡)' : ''} ｜ AP ${u.ap}${spStr}\n物攻 ${d.phys_atk} / 魔攻 ${d.mag_atk} ｜ 物防 ${d.phys_def} / 魔防 ${d.mag_def}\n暴擊 ${d.crit_rate}% ｜ 閃避 ${d.dodge_pct}% ｜ 速度 ${d.ctb_speed}\n個性：${pers}\n技能：${sks}${statusLine}`;
  }

  // Enemy 5-Tier Deterministic Scouting (Δ_scout = Expedition Max PER - Enemy AGI; Insight Eye forces >= +55)
  const teamPer = getExpeditionMaxPer();
  const enemyAgi = (u.baseStats?.AGI || 15) + (u.race_trait === '六眼術式感知' ? 15 : 0);
  const delta = runBag.activeBattleFullScout ? 99 : (teamPer - enemyAgi);
  const POLICY_MAP = { focus_fighter: '集火戰士', focus_support: '集火後勤', focus_dps: '集火DPS', max_damage: '傷害最大化' };
  const TEMPO_MAP = { push: '強攻', steady: '穩健', fortify: '固守' };
  const DISC_MAP = { reckless: '死戰不退', tactical: '見好就收', cautious: '保命優先' };
  const eTac = battle?.squadTactics?.enemy;
  const tacStr = eTac ? `${POLICY_MAP[eTac.policy] || eTac.policy}／${TEMPO_MAP[eTac.tempo] || eTac.tempo}` : '未知';

  // Tier 0: < -15 (Complete Mystery ???)
  if (delta < -15) {
    return `❓【未知威脅】${u.name}\n（遠征最高感知 ${teamPer} 不足以看穿此目標）\n生命：??? ｜ 物防／魔防：??? / ???\n敵方方針／走位：???\n招式與特質：???${statusLine}`;
  }

  // Tier 1: -15 ~ -1 (Rough Estimate + Evocative High-Stat Clues)
  if (delta < 0) {
    const lo = Math.max(100, Math.floor(u.maxHp / 100) * 100);
    const hi = lo + 100;
    const defGrade = v => (v >= 80 ? '高' : v >= 40 ? '中' : '低');
    const STAT_CLUES = {
      STR: '💪 肌力驚人、殺氣騰騰',
      AGI: '💨 似乎行動迅速',
      CON: '🛡️ 體格厚重、難以撼動',
      PER: '🎯 目光銳利、擅抓破綻',
      MAG: '🔮 體內湧動濃烈魔力',
      CHA: '✨ 散發指揮／支援氣場',
    };
    const topStat = STAT_KEYS.slice().sort((a, b) => (u.baseStats?.[b] || 0) - (u.baseStats?.[a] || 0))[0];
    const clueLine = STAT_CLUES[topStat] || '';
    return `👁️【粗略偵察】${u.name}\n直覺特徵：${clueLine}\n生命：約 ${lo}～${hi} ｜ 物防：${defGrade(d.phys_def)} / 魔防：${defGrade(d.mag_def)}\n敵方方針／走位：???（需最高 PER ≥ ${enemyAgi} 洞察）\n招式與特質：???${statusLine}`;
  }

  // Tier 2: 0 ~ +19 (Policy & Behavior Insight)
  if (delta < 20) {
    return `🎯【方針洞察】${u.name}（${bmLabel}）\n敵隊方針：${tacStr}\n生命 ${u.hp}/${u.maxHp} ｜ 架勢 ${u.poise ?? 0}/${u.maxPoise ?? 0}\n招式與特質：???（需最高 PER ≥ ${enemyAgi + 20} 看穿）${statusLine}`;
  }

  // Tier 3: +20 ~ +54 (Skills & Traits Revealed)
  const tierTrait = u.boss ? '👑 霸主威嚴（+25抗控・免疫位移）' : (u.elite || activeNode?.type === 'elite') ? '💀 菁英抗控（+15抗控）' : '一般魔物';
  if (delta < 55) {
    return `📜【招式看穿】${u.name}（${bmLabel}）\n敵隊方針：${tacStr} ｜ ${tierTrait}\n生命 ${u.hp}/${u.maxHp} ｜ 架勢 ${u.poise ?? 0}/${u.maxPoise ?? 0}\n個性：${pers}\n技能：${sks}\n精準雙防／紀律：???（需最高 PER ≥ ${enemyAgi + 55} 完全透視）${statusLine}`;
  }

  // Tier 4: >= +55 (Full Clairvoyance)
  const discStr = DISC_MAP[u.survivalDiscipline] || '見好就收';
  return `🔮【完全透視】${u.name}（${bmLabel}｜${discStr}）\n敵隊方針：${tacStr} ｜ ${tierTrait}\n生命 ${u.hp}/${u.maxHp} ｜ 架勢 ${u.poise ?? 0}/${u.maxPoise ?? 0} ｜ AP ${u.ap}\n物攻 ${d.phys_atk} / 魔攻 ${d.mag_atk} ｜ 物防 ${d.phys_def} / 魔防 ${d.mag_def}\n暴擊 ${d.crit_rate}% ｜ 閃避 ${d.dodge_pct}% ｜ 速度 ${d.ctb_speed}\n個性：${pers}\n技能：${sks}${statusLine}`;
}

function syncPanels() {
  if (!battle) return;
  if (activeNode) {
    stageTitleEl.textContent = `🌲 第 ${currentFloor} 層・第 ${activeNode.col + 1} 階｜${activeNode.label}（第 ${Math.min(20, battle.cycleNum || 1)} / 20 輪）`;
  }
  const allies = battle.units.filter(u => u.faction === 'ally');
  const enemies = battle.units.filter(u => u.faction === 'enemy');
  const canDeploySwap = !isRunning && !battle.winner && reserveSquad.length > 0 && activeNode
    && !['arena', 'replay', 'sandbox'].includes(activeNode.type) && !activeNode.isSpectate;

  const renderRow = u => {
    const spPips = (u.specialAp && u.specialAp.length > 0)
      ? ` <span style="color:#69c0ff;font-size:10px;">[${u.specialAp.join('·')}]</span>`
      : '';
    const poiseColor = u.poiseLockedZero ? '#ff7875' : '#fadb14';
    return `
    <div class="unit-row ${u.id === selectedUnitId ? 'selected' : ''} ${u.alive ? '' : 'dead'}" data-uid="${u.id}" style="${(canDeploySwap && selectedSwapReserveId && u.faction === 'ally') ? 'outline:1.5px dashed #ffd666;cursor:pointer;' : ''}" data-skill-tip="${formatUnitHoverTooltip(u).replace(/"/g, '&quot;')}">
      <img src="${u.sprite}" alt="${u.name}" />
      <div class="unit-info">
        <div class="unit-name" style="color:${u.faction === 'ally' ? '#8de08f' : '#f08a8a'}">${u.name}${u.shield > 0 ? ` 🛡️${u.shield}` : ''}${u.poiseLockedZero ? ' 💥' : ''}</div>
        <div class="unit-sub">HP ${u.hp}/${u.maxHp} ｜ <span style="color:${poiseColor};">架 ${u.poise ?? 0}</span> ｜ <span style="color:#ffd666;font-weight:bold;">AP ${u.ap}</span>${spPips}</div>
      </div>
    </div>
  `;
  };
  const deployReserveHtml = canDeploySwap
    ? `<div style="margin-top:8px;padding-top:6px;border-top:1px dashed #6b5a42;">
         <div style="font-size:11px;color:#ffd666;margin-bottom:4px;">🪑 戰前後備（點選後再點上方隊員互換）：</div>
         ${reserveSquad.map(rh => `
           <div class="unit-row btn-deploy-reserve ${selectedSwapReserveId === rh.id ? 'selected' : ''}" data-rhid="${rh.id}" style="cursor:pointer;border-color:${selectedSwapReserveId === rh.id ? '#ffd666' : '#5c4d38'};background:rgba(60,48,30,0.65);">
             <img src="${rh.sprite}" alt="${rh.name}" />
             <div class="unit-info">
               <div class="unit-name" style="color:#ffd666;">🪑 ${rh.name}</div>
               <div class="unit-sub">HP ${rh.hp}/${rh.derived.max_hp}</div>
             </div>
           </div>
         `).join('')}
       </div>`
    : '';
  allyListEl.innerHTML = allies.map(renderRow).join('') + deployReserveHtml;
  enemyListEl.innerHTML = enemies.map(renderRow).join('');
  bindSkillTooltips(allyListEl);
  bindSkillTooltips(enemyListEl);

  if (canDeploySwap) {
    allyListEl.querySelectorAll('.btn-deploy-reserve').forEach(el => {
      el.addEventListener('click', () => {
        selectedSwapReserveId = selectedSwapReserveId === el.dataset.rhid ? null : el.dataset.rhid;
        syncPanels();
      });
    });
    if (selectedSwapReserveId) {
      allyListEl.querySelectorAll('.unit-row[data-uid]').forEach(el => {
        el.addEventListener('click', () => {
          const sIdx = playerSquad.findIndex(x => x.id === el.dataset.uid);
          const rIdx = reserveSquad.findIndex(x => x.id === selectedSwapReserveId);
          const buIdx = battle.units.findIndex(u => u.id === el.dataset.uid);
          if (sIdx >= 0 && rIdx >= 0 && buIdx >= 0) {
            const oldUnit = battle.units[buIdx];
            const incoming = reserveSquad[rIdx];
            reserveSquad[rIdx] = playerSquad[sIdx];
            playerSquad[sIdx] = incoming;
            battle.units[buIdx] = {
              ...oldUnit,
              ...incoming,
              faction: 'ally',
              col: oldUnit.col,
              row: oldUnit.row,
              coord: oldUnit.coord,
              facing: oldUnit.facing,
              hp: incoming.hp,
              maxHp: incoming.derived.max_hp,
              curMp: incoming.curMp,
              maxMp: incoming.derived.max_mp,
              alive: incoming.hp > 0,
            };
            selectedUnitId = incoming.id;
            selectedSwapReserveId = null;
            initVisualStates();
            syncPanels();
          }
        });
      });
    }
  }

  // Top Horizontal Dynamic CTB Portrait Track (+ Virtual Formation & Horn Countdown Icons)
  const virtualTokens = collectBattleVirtualCtbTokens(battle);
  const zoneTokensHtml = virtualTokens.map((tok, zIdx) => {
    const cVal = visualCtb.has(tok.id) ? visualCtb.get(tok.id) : tok.ctb;
    return renderVirtualCtbTokenHtml(tok, cVal, zIdx + 1);
  }).join('');

  const aliveSorted = battle.units
    .filter(u => u.alive)
    .sort((a, b) => b.ctb - a.ctb);
  const unitTokensHtml = aliveSorted.map((u, idx) => {
    const cVal = visualCtb.has(u.id) ? visualCtb.get(u.id) : u.ctb;
    const pct = Math.max(0, Math.min(100, ((1120 - cVal) / 1120) * 100));
    const isAct = u.id === battle.activeUnitId && isRunning;
    const ck = getUnitCastKind(u);
    const badgeHtml = ck === 'charge'
      ? '<span class="ctb-badge" title="蓄力中">⚔️</span>'
      : (ck === 'spell' ? '<span class="ctb-badge" title="詠唱中">🔮</span>' : '');
    return `
      <div class="ctb-token ${u.faction} ${isAct ? 'active' : ''}" data-uid="${u.id}" style="left:${pct.toFixed(1)}%; z-index:${idx + 4};" title="${u.name}">
        <img src="${u.sprite}" alt="${u.name}" />
        ${badgeHtml}
      </div>
    `;
  }).join('');
  ctbTrackTokensEl.innerHTML = zoneTokensHtml + unitTokensHtml;

  ctbTrackTokensEl.querySelectorAll('.ctb-token').forEach(el => {
    el.addEventListener('click', () => {
      if (el.classList.contains('ctb-zone-token')) {
        const tip = el.dataset.zoneTip || '';
        const hb = document.getElementById('hintBar');
        if (hb && tip) hb.textContent = `🌀 戰場法陣／環境倒數：${tip}`;
        return;
      }
      selectedUnitId = el.dataset.uid;
      syncPanels();
    });
  });

  document.querySelectorAll('.unit-row').forEach(el => {
    el.addEventListener('click', () => {
      selectedUnitId = el.dataset.uid;
      syncPanels();
    });
  });

  // Compact Selected Unit indicator (#2: detailed stats moved to hover tooltip!)
  const sel = battle.getUnit(selectedUnitId);
  if (sel) {
    const isPrep = battle.turnCount === 0 && !isRunning;
    unitDetailEl.innerHTML = `
      目前選中：<b style="color:${sel.faction === 'ally' ? '#8de08f' : '#f08a8a'}">${sel.name}</b><br/>
      <span style="font-size:11px; color:#9eb09b;">${isPrep && sel.faction === 'ally' ? '點擊綠色高亮格可更換出生站位；' : ''}滑鼠移至右側名單或場上棋子即可查看詳細素質。</span>
    `;
  }

  battleLogEl.innerHTML = battle.logs.map(l => `<div>${l}</div>`).join('');
}

function isAllyDeployTile(t) {
  if (!t || t.terrain === 'wall') return false;
  const isPvp = activeNode && (activeNode.type === 'arena' || activeNode.type === 'ghost' || activeNode.isLocalGhostTest);
  if (isPvp) {
    // PvP / 競技場 / 幽靈隊：開放後方 2 排空間（col 2–5），讓弓手與法師可自由拉開起手射程
    if (t.col === 2 || t.col === 3) return t.row >= 2 && t.row <= 10;
    if (t.col === 4 || t.col === 5) return t.row >= 3 && t.row <= 9;
    return false;
  }
  if (t.col === 2) return t.row >= 2 && t.row <= 10;
  if (t.col === 3) return t.row >= 3 && t.row <= 9;
  if (t.col === 4) return t.row >= 5 && t.row <= 7;
  return false;
}

function drawForestBackdrop(now) {
  // Drifting forest fireflies / sunlit spores over the forest backdrop
  ctx.save();
  for (const f of forestFireflies) {
    f.x = (f.x + f.vx + LOGICAL_W) % LOGICAL_W;
    f.y = (f.y + f.vy + LOGICAL_H) % LOGICAL_H;
    const alpha = 0.20 + 0.30 * (0.5 + 0.5 * Math.sin(now * 0.0022 + f.phase));
    ctx.fillStyle = `rgba(224, 246, 156, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawTileArtDetails(t, x, y, now) {
  const seed = (t.col * 31 + t.row * 17) & 255;

  // Soft inner top highlight bevel on every hex (#5)
  traceHex(x, y, HEX_R - 2.6);
  ctx.strokeStyle = 'rgba(255, 255, 235, 0.09)';
  ctx.lineWidth = 1;
  ctx.stroke();

  if (t.terrain === 'plain') {
    // Deterministic grass blades & tiny pebbles
    ctx.strokeStyle = 'rgba(32, 58, 28, 0.45)';
    ctx.lineWidth = 1.2;
    const gx = x + ((seed % 15) - 7);
    const gy = y + (((seed >> 3) % 13) - 6);
    ctx.beginPath();
    ctx.moveTo(gx - 3, gy + 3); ctx.lineTo(gx - 4, gy - 2);
    ctx.moveTo(gx, gy + 3); ctx.lineTo(gx + 1, gy - 3);
    ctx.moveTo(gx + 3, gy + 3); ctx.lineTo(gx + 5, gy - 1);
    ctx.stroke();
    if (seed % 3 === 0) {
      ctx.fillStyle = 'rgba(130, 150, 110, 0.35)';
      ctx.beginPath();
      ctx.ellipse(x - ((seed % 9) - 4), y + 8, 3, 1.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (t.terrain === 'bush') {
    // Layered leafy shrub cluster
    ctx.fillStyle = '#1d3c20';
    ctx.beginPath();
    ctx.arc(x - 8, y + 4, 6.5, 0, Math.PI * 2);
    ctx.arc(x + 8, y + 4, 6.5, 0, Math.PI * 2);
    ctx.arc(x, y - 3, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2d5c31';
    ctx.beginPath();
    ctx.arc(x - 6, y + 1, 5, 0, Math.PI * 2);
    ctx.arc(x + 6, y + 2, 5, 0, Math.PI * 2);
    ctx.arc(x, y - 5, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4f8c4a';
    ctx.beginPath();
    ctx.arc(x - 2, y - 6, 3, 0, Math.PI * 2);
    ctx.arc(x + 5, y, 2.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (t.terrain === 'hill') {
    // Warm sunlit plateau rim + rock speckles
    traceHex(x, y, HEX_R - 4);
    ctx.strokeStyle = 'rgba(235, 212, 165, 0.28)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = 'rgba(72, 56, 36, 0.45)';
    ctx.beginPath();
    ctx.ellipse(x - 6, y + 4, 4, 2, 0.2, 0, Math.PI * 2);
    ctx.ellipse(x + 7, y - 3, 3, 1.5, -0.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (t.terrain === 'fragile') {
    // Wooden plank seams + crack warning
    ctx.strokeStyle = 'rgba(84, 54, 22, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x - 14, y - 6); ctx.lineTo(x + 14, y - 6);
    ctx.moveTo(x - 16, y + 2); ctx.lineTo(x + 16, y + 2);
    ctx.moveTo(x - 11, y + 10); ctx.lineTo(x + 11, y + 10);
    ctx.stroke();
    ctx.strokeStyle = '#3d240c';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x - 5, y - 9); ctx.lineTo(x + 1, y - 1); ctx.lineTo(x - 3, y + 6);
    ctx.stroke();
  } else if (t.terrain === 'canyon') {
    // Deep chasm crack lines + sunken shadow
    ctx.strokeStyle = 'rgba(179, 127, 235, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x - 12, y - 6); ctx.lineTo(x - 2, y + 1); ctx.lineTo(x + 11, y - 5);
    ctx.moveTo(x - 2, y + 1); ctx.lineTo(x + 3, y + 10);
    ctx.stroke();
  } else if (t.terrain === 'basin') {
    // Animated gentle water shimmer ripples
    const shift = Math.sin(now * 0.003 + seed) * 2.5;
    ctx.strokeStyle = 'rgba(175, 224, 240, 0.42)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(x - 9 + shift, y - 3); ctx.quadraticCurveTo(x + shift, y - 6, x + 9 + shift, y - 3);
    ctx.moveTo(x - 7 - shift, y + 5); ctx.quadraticCurveTo(x - shift, y + 2, x + 7 - shift, y + 5);
    ctx.stroke();
  } else if (t.terrain === 'wall') {
    // Ancient mossy tree trunk with wood rings & roots
    ctx.fillStyle = '#2d4728';
    ctx.beginPath();
    ctx.ellipse(x, y + 8, HEX_R * 0.56, HEX_R * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3b281a';
    ctx.beginPath();
    ctx.arc(x, y - 1, HEX_R * 0.52, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#63462d';
    ctx.beginPath();
    ctx.arc(x, y - 2, HEX_R * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3b281a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y - 2, HEX_R * 0.21, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function draw(now = performance.now()) {
  if (!currentMap || !battle) return;
  ctx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);
  drawForestBackdrop(now);

  ctx.save();
  if (screenShakeFrames > 0) {
    ctx.translate((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
  }

  const redZone = new Set();
  for (const u of battle.units) {
    if (u.alive && u.charging) {
      for (const c of u.charging.lineCoords) redZone.add(coordKey(c));
    }
  }

  const isPrep = battle.turnCount === 0 && !isRunning;
  const sel = battle.getUnit(selectedUnitId);

  const ordered = [...currentMap.tiles.values()].sort((a, b) => a.row - b.row || a.col - b.col);
  for (const t of ordered) {
    const pal = TERRAIN_PALETTE[t.terrain] || TERRAIN_PALETTE.plain;
    const { x, y, baseY } = hexToPixel(t.col, t.row, t.height);
    const k = coordKey(t.coord);

    if (t.height > 0) {
      traceHex(x, baseY, HEX_R - 1);
      ctx.fillStyle = pal.side;
      ctx.fill();
    } else if (t.height < 0) {
      // Sunken chasm rim at ground level
      traceHex(x, baseY, HEX_R - 1);
      ctx.fillStyle = 'rgba(18, 12, 24, 0.55)';
      ctx.fill();
    }

    traceHex(x, y, HEX_R - 1);
    ctx.fillStyle = pal.fill;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = pal.stroke;
    ctx.stroke();
    if (t.height !== 0 && t.terrain !== 'wall') {
      ctx.save();
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = t.height > 0 ? 'rgba(255,244,200,0.82)' : 'rgba(211,173,247,0.92)';
      ctx.fillText(t.height > 0 ? `+${t.height}` : `${t.height}`, x, y + HEX_R * 0.62);
      ctx.restore();
    }

    if (isPrep && isAllyDeployTile(t)) {
      traceHex(x, y, HEX_R - 3);
      ctx.fillStyle = sel && sel.faction === 'ally' ? 'rgba(120, 225, 130, 0.24)' : 'rgba(120, 225, 130, 0.14)';
      ctx.fill();
    }

    if (redZone.has(k)) {
      traceHex(x, y, HEX_R - 3);
      ctx.fillStyle = 'rgba(235, 65, 65, 0.42)';
      ctx.fill();
      ctx.strokeStyle = '#ff7875';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    drawTileArtDetails(t, x, y, now);

    // Render active Shield Wall guard tiles (402 雄心重盾)
    if (battle.units && battle.units.length > 0) {
      const tkCur = coordKey(t.coord);
      for (const u of battle.units) {
        if (u.alive && u.stance === 'shield_wall' && Array.isArray(u.shieldWallTiles) && u.shieldWallTiles.includes(tkCur)) {
          traceHex(x, y, HEX_R - 2.5);
          ctx.fillStyle = u.faction === 'ally' ? 'rgba(250, 204, 21, 0.22)' : 'rgba(248, 113, 113, 0.20)';
          ctx.fill();
          ctx.strokeStyle = u.faction === 'ally' ? 'rgba(253, 224, 71, 0.72)' : 'rgba(252, 165, 165, 0.65)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }
    }

    // Render active Ground Zones (formations / smoke / thunder jail / warning zone)
    if (battle.groundZones && battle.groundZones.length > 0) {
      const zoneColors = {
        smoke: 'rgba(203, 213, 225, 0.54)',
        arcane_amp: 'rgba(179, 127, 235, 0.30)',
        arcane_reverse: 'rgba(219, 39, 119, 0.34)',
        sanctuary: 'rgba(255, 214, 102, 0.28)',
        thunder_jail: 'rgba(105, 192, 255, 0.30)',
        mirage_mist: 'rgba(135, 232, 222, 0.28)',
        bagua: 'rgba(115, 209, 61, 0.26)',
        fire_warn: 'rgba(255, 120, 117, 0.24)',
        wind_field: 'rgba(135, 232, 222, 0.22)',
        tornado: 'rgba(92, 219, 211, 0.26)',
        cracked: 'rgba(138, 92, 46, 0.34)',
        haste_trail: 'rgba(92, 219, 211, 0.28)',
        poison_mist: 'rgba(34, 197, 94, 0.44)',
        anchor_zone: 'rgba(100, 116, 139, 0.36)',
        caltrops: 'rgba(71, 85, 105, 0.38)',
        frost_ground: 'rgba(125, 211, 252, 0.36)',
        abyss_vortex: 'rgba(30, 58, 138, 0.40)',
      };
      for (const z of battle.groundZones) {
        const inZone = Array.isArray(z.tileKeys)
          ? z.tileKeys.includes(coordKey(t.coord))
          : hexDistance(t.coord, z.centerCoord) <= z.radius;
        if (inZone) {
          traceHex(x, y, HEX_R - 3);
          ctx.fillStyle = (z.kind === 'mirage_mist' && z.backlash) ? 'rgba(168, 85, 247, 0.30)' : (zoneColors[z.kind] || 'rgba(255,255,255,0.2)');
          ctx.fill();
          if (z.kind === 'bagua') {
            ctx.save();
            traceHex(x, y, HEX_R - 3);
            ctx.strokeStyle = 'rgba(250, 204, 21, 0.80)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            if (coordKey(t.coord) === coordKey(z.centerCoord)) {
              const ang = now * 0.0012;
              ctx.translate(x, y);
              ctx.rotate(ang);
              ctx.strokeStyle = 'rgba(250, 204, 21, 0.92)';
              ctx.lineWidth = 1.8;
              ctx.beginPath();
              ctx.arc(0, 0, 14, 0, Math.PI * 2);
              ctx.stroke();
              ctx.fillStyle = 'rgba(254, 240, 138, 0.82)';
              ctx.beginPath();
              ctx.arc(0, 0, 11, -Math.PI / 2, Math.PI / 2);
              ctx.arc(0, 5.5, 5.5, Math.PI / 2, -Math.PI / 2, true);
              ctx.arc(0, -5.5, 5.5, Math.PI / 2, -Math.PI / 2, false);
              ctx.fill();
              ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
              ctx.beginPath();
              ctx.arc(0, -5.5, 2.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#fef9c3';
              ctx.beginPath();
              ctx.arc(0, 5.5, 2.2, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }
          if (z.kind === 'mirage_mist') {
            const isBacklash = !!z.backlash;
            const ripP = (now * 0.00085 + t.col * 0.29 + t.row * 0.17) % 1;
            const sway = Math.sin(now * 0.0024 + t.col * 1.1 + t.row * 0.8) * 4;
            ctx.save();
            traceHex(x, y, HEX_R - 3);
            ctx.strokeStyle = isBacklash ? 'rgba(244, 114, 182, 0.82)' : 'rgba(165, 243, 252, 0.82)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.strokeStyle = isBacklash ? `rgba(232, 121, 249, ${(1 - ripP) * 0.78})` : `rgba(224, 242, 254, ${(1 - ripP) * 0.82})`;
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.ellipse(x, y + 1, (4 + ripP * 14), (2 + ripP * 7), 0, 0, Math.PI * 2);
            ctx.stroke();
            const spX = x + sway;
            const spY = y - 4 + Math.cos(now * 0.0028 + t.row) * 3;
            ctx.fillStyle = isBacklash ? 'rgba(251, 207, 232, 0.9)' : 'rgba(254, 240, 138, 0.88)';
            ctx.beginPath();
            ctx.moveTo(spX, spY - 3.5); ctx.lineTo(spX + 1.5, spY); ctx.lineTo(spX, spY + 3.5); ctx.lineTo(spX - 1.5, spY);
            ctx.closePath();
            ctx.fill();
            if (coordKey(t.coord) === coordKey(z.centerCoord)) {
              ctx.strokeStyle = isBacklash ? 'rgba(244, 114, 182, 0.92)' : 'rgba(254, 249, 195, 0.92)';
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.arc(x, y, 9, -Math.PI * 0.65, Math.PI * 0.65);
              ctx.stroke();
              ctx.beginPath();
              ctx.ellipse(x, y + 1, 14, 7, 0, 0, Math.PI * 2);
              ctx.strokeStyle = isBacklash ? 'rgba(192, 132, 252, 0.65)' : 'rgba(125, 211, 252, 0.72)';
              ctx.lineWidth = 1.1;
              ctx.stroke();
            }
            ctx.restore();
          }
          if (z.kind === 'cracked') {
            ctx.save();
            ctx.strokeStyle = 'rgba(42, 24, 12, 0.78)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(x - 10, y - 6); ctx.lineTo(x - 2, y - 1); ctx.lineTo(x + 8, y - 7);
            ctx.moveTo(x - 2, y - 1); ctx.lineTo(x + 2, y + 8);
            ctx.moveTo(x - 8, y + 6); ctx.lineTo(x + 1, y + 3);
            ctx.stroke();
            ctx.restore();
          }
          if (z.kind === 'smoke' || z.kind === 'poison_mist') {
            const isToxic = z.kind === 'poison_mist';
            const drift = Math.sin(now * 0.003 + t.col * 1.3 + t.row * 0.9) * 3.5;
            ctx.save();
            traceHex(x, y, HEX_R - 3);
            ctx.strokeStyle = isToxic ? 'rgba(74, 222, 128, 0.85)' : 'rgba(226, 232, 240, 0.78)';
            ctx.lineWidth = 1.6;
            ctx.stroke();
            ctx.fillStyle = isToxic ? 'rgba(74, 222, 128, 0.42)' : 'rgba(241, 245, 249, 0.45)';
            for (const [ox, oy, rad] of [[-7 + drift, -3, 8], [6 - drift * 0.7, 2, 9], [0, -7 - drift * 0.4, 7]]) {
              ctx.beginPath();
              ctx.arc(x + ox, y + oy, rad, 0, Math.PI * 2);
              ctx.fill();
            }
            if (isToxic) {
              const bubY = ((now * 0.015 + t.col * 7 + t.row * 11) % 14) - 7;
              ctx.fillStyle = 'rgba(187, 247, 208, 0.85)';
              ctx.beginPath();
              ctx.arc(x - 4 + drift * 0.5, y - bubY, 2.2, 0, Math.PI * 2);
              ctx.arc(x + 5 - drift * 0.5, y + bubY * 0.6, 1.8, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }
          if (z.kind === 'caltrops') {
            ctx.save();
            for (const [ox, oy] of [[-9, -4], [7, -6], [-4, 6], [8, 5]]) {
              ctx.fillStyle = '#e2e8f0';
              ctx.strokeStyle = '#1e293b';
              ctx.lineWidth = 1.0;
              ctx.beginPath();
              ctx.moveTo(x + ox, y + oy - 5);
              ctx.lineTo(x + ox - 3.5, y + oy + 3);
              ctx.lineTo(x + ox + 3.5, y + oy + 3);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
            }
            ctx.restore();
          }
          if (z.kind === 'haste_trail') {
            const dIdx = z.dirIdx ?? 0;
            const dVec = HEX_DIRS[dIdx] || HEX_DIRS[0];
            const nxt = { q: t.coord.q + dVec.q, r: t.coord.r + dVec.r, s: t.coord.s + dVec.s };
            const nxtTile = currentMap.tiles.get(coordKey(nxt));
            const p0 = hexToPixel(t.col, t.row, 0);
            const p1 = nxtTile ? hexToPixel(nxtTile.col, nxtTile.row, 0) : { x: p0.x + 20, y: p0.y };
            const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
            const slide = ((now * 0.025) % 10) - 5;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(ang);
            ctx.strokeStyle = 'rgba(207, 250, 254, 0.92)';
            ctx.lineWidth = 2.0;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(-9 + slide * 0.4, -5); ctx.lineTo(-3 + slide * 0.4, 0); ctx.lineTo(-9 + slide * 0.4, 5);
            ctx.moveTo(0 + slide * 0.4, -5); ctx.lineTo(6 + slide * 0.4, 0); ctx.lineTo(0 + slide * 0.4, 5);
            ctx.stroke();
            ctx.restore();
          }
          if (z.kind === 'wind_field') {
            // Directional animated wind streaks & arrow showing exact blowing direction
            const dIdx = z.dirIdx ?? 0;
            const dVec = HEX_DIRS[dIdx] || HEX_DIRS[0];
            const nxt = { q: t.coord.q + dVec.q, r: t.coord.r + dVec.r, s: t.coord.s + dVec.s };
            const nxtTile = currentMap.tiles.get(coordKey(nxt));
            const p0 = hexToPixel(t.col, t.row, 0);
            const p1 = nxtTile ? hexToPixel(nxtTile.col, nxtTile.row, 0) : { x: p0.x + 20, y: p0.y };
            const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
            const flow = ((now * 0.04) % 16) - 8;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(ang);
            ctx.strokeStyle = 'rgba(230, 255, 251, 0.85)';
            ctx.lineWidth = 1.8;
            for (const oy of [-7, 0, 7]) {
              ctx.beginPath();
              ctx.moveTo(-11 + flow * 0.5, oy);
              ctx.lineTo(7 + flow * 0.5, oy);
              ctx.stroke();
            }
            ctx.beginPath();
            ctx.moveTo(4, -5); ctx.lineTo(11, 0); ctx.lineTo(4, 5);
            ctx.stroke();
            ctx.restore();
          }
          if (z.kind === 'smoke' || z.kind === 'poison_mist') {
            const isToxic = z.kind === 'poison_mist';
            const drift = Math.sin(now * 0.003 + t.col * 1.3 + t.row * 0.9) * 3.5;
            ctx.save();
            traceHex(x, y, HEX_R - 3);
            ctx.strokeStyle = isToxic ? 'rgba(74, 222, 128, 0.85)' : 'rgba(226, 232, 240, 0.78)';
            ctx.lineWidth = 1.6;
            ctx.stroke();
            ctx.fillStyle = isToxic ? 'rgba(74, 222, 128, 0.42)' : 'rgba(241, 245, 249, 0.45)';
            for (const [ox, oy, rad] of [[-7 + drift, -3, 8], [6 - drift * 0.7, 2, 9], [0, -7 - drift * 0.4, 7]]) {
              ctx.beginPath();
              ctx.arc(x + ox, y + oy, rad, 0, Math.PI * 2);
              ctx.fill();
            }
            if (isToxic) {
              const bubY = ((now * 0.015 + t.col * 7 + t.row * 11) % 14) - 7;
              ctx.fillStyle = 'rgba(187, 247, 208, 0.85)';
              ctx.beginPath();
              ctx.arc(x - 4 + drift * 0.5, y - bubY, 2.2, 0, Math.PI * 2);
              ctx.arc(x + 5 - drift * 0.5, y + bubY * 0.6, 1.8, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }
          if (z.kind === 'caltrops') {
            ctx.save();
            for (const [ox, oy] of [[-9, -4], [7, -6], [-4, 6], [8, 5]]) {
              ctx.fillStyle = '#e2e8f0';
              ctx.strokeStyle = '#1e293b';
              ctx.lineWidth = 1.0;
              ctx.beginPath();
              ctx.moveTo(x + ox, y + oy - 5);
              ctx.lineTo(x + ox - 3.5, y + oy + 3);
              ctx.lineTo(x + ox + 3.5, y + oy + 3);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
            }
            ctx.restore();
          }
          if (z.kind === 'haste_trail') {
            const dIdx = z.dirIdx ?? 0;
            const dVec = HEX_DIRS[dIdx] || HEX_DIRS[0];
            const nxt = { q: t.coord.q + dVec.q, r: t.coord.r + dVec.r, s: t.coord.s + dVec.s };
            const nxtTile = currentMap.tiles.get(coordKey(nxt));
            const p0 = hexToPixel(t.col, t.row, 0);
            const p1 = nxtTile ? hexToPixel(nxtTile.col, nxtTile.row, 0) : { x: p0.x + 20, y: p0.y };
            const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
            const slide = ((now * 0.025) % 10) - 5;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(ang);
            ctx.strokeStyle = 'rgba(207, 250, 254, 0.92)';
            ctx.lineWidth = 2.0;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(-9 + slide * 0.4, -5); ctx.lineTo(-3 + slide * 0.4, 0); ctx.lineTo(-9 + slide * 0.4, 5);
            ctx.moveTo(0 + slide * 0.4, -5); ctx.lineTo(6 + slide * 0.4, 0); ctx.lineTo(0 + slide * 0.4, 5);
            ctx.stroke();
            ctx.restore();
          } else if (z.kind === 'tornado' && coordKey(t.coord) === coordKey(z.centerCoord)) {
            // Animated spinning tornado funnel at center hex
            const spin = now * 0.008;
            ctx.save();
            for (let lv = 0; lv < 4; lv++) {
              const rx = 7 + lv * 4.5;
              const ry = 3 + lv * 1.4;
              const cy = y + 6 - lv * 7;
              const wobble = Math.sin(spin + lv * 1.1) * (2.5 - lv * 0.4);
              ctx.strokeStyle = `rgba(210, 255, 250, ${0.90 - lv * 0.14})`;
              ctx.lineWidth = 2.2;
              ctx.beginPath();
              ctx.ellipse(x + wobble, cy, rx, ry, 0, spin + lv, spin + lv + Math.PI * 1.55);
              ctx.stroke();
            }
            ctx.restore();
          }
        }
      }
    }

    // Render Ground Objects (🪓 embedded battle-axe / 🪤 snare trap / 💎 crystal wall / ❄️ ice prism)
    if (battle.groundObjects && battle.groundObjects.length > 0) {
      for (const obj of battle.groundObjects) {
        if (obj.kind === 'trap' && hexDistance(tile.coord, obj.coord) <= (obj.radius || 0)) {
          ctx.save();
          traceHex(x, y, HEX_R - 4);
          ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
          ctx.fill();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.setLineDash([]);
          if (coordKey(obj.coord) === k) {
            ctx.font = 'bold 16px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('🪤', x, y + 2);
          }
          ctx.restore();
          continue;
        }
        if (coordKey(obj.coord) === k) {
          ctx.save();
          if (obj.kind === 'crystal_wall' || obj.kind === 'ice_prism') {
            const isPrism = obj.kind === 'ice_prism';
            traceHex(x, y - 4, HEX_R * (isPrism ? 0.58 : 0.68));
            ctx.fillStyle = isPrism ? 'rgba(56, 189, 248, 0.78)' : 'rgba(34, 211, 238, 0.72)';
            ctx.fill();
            ctx.strokeStyle = isPrism ? '#f0f9ff' : '#cffafe';
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.font = 'bold 14px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(isPrism ? '❄️' : '💎', x, y);
          } else {
            ctx.font = 'bold 18px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(obj.kind === 'axe' ? '🪓' : '🪤', x, y + 2);
          }
          ctx.restore();
        }
      }
    }

    if (k === hoverKey && isPrep) {
      traceHex(x, y, HEX_R - 2);
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  }

  // Draw Units sorted by visual Y for clean depth overlap (uses displayAlive so units don't vanish before hit lands!)
  const aliveUnits = battle.units.filter(u => {
    const vs = visualState.get(u.id);
    return vs ? vs.displayAlive : u.alive;
  }).sort((a, b) => {
    const va = visualState.get(a.id);
    const vb = visualState.get(b.id);
    return (va ? va.y : 0) - (vb ? vb.y : 0);
  });

  for (const u of aliveUnits) {
    const vs = ensureVisualState(u);
    if (!vs) continue;
    const x = vs.x + vs.lungeX;
    const y = vs.y + vs.lungeY;

    // Ground shadow ellipse
    ctx.fillStyle = u.faction === 'ally' ? 'rgba(90, 210, 110, 0.34)' : 'rgba(225, 85, 85, 0.36)';
    ctx.beginPath();
    ctx.ellipse(x, y + 12, 17, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    if (u.id === battle.activeUnitId && isRunning) {
      ctx.strokeStyle = '#ffef99';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(x, y + 12, 22, 11, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (u.id === selectedUnitId) {
      ctx.strokeStyle = '#ffd95e';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(x, y + 12, 20, 10, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    const castKind = getUnitCastKind(u);

    // Back-layer Aura VFX for Charging (熾紅金鬥氣) or Casting (奧術旋轉法陣)
    if (castKind === 'charge') {
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.011 + (vs.phase || 0));
      ctx.save();
      // Fiery expanding ground aura ring
      const ringR = (u.boss ? 34 : 25) + pulse * 5;
      const gGrad = ctx.createRadialGradient(x, y + 10, 4, x, y + 10, ringR);
      gGrad.addColorStop(0, 'rgba(255, 214, 102, 0.48)');
      gGrad.addColorStop(0.55, 'rgba(255, 95, 45, 0.34)');
      gGrad.addColorStop(1, 'rgba(255, 50, 30, 0)');
      ctx.fillStyle = gGrad;
      ctx.beginPath();
      ctx.ellipse(x, y + 10, ringR, ringR * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 169, 64, ${0.55 + pulse * 0.4})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(x, y + 10, ringR * 0.85, ringR * 0.44, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Rising Battle-Qi flame wisps behind unit
      for (let i = 0; i < 6; i++) {
        const prog = ((now * 0.0022 + i * 0.167 + (vs.phase || 0)) % 1);
        const angle = (i / 6) * Math.PI * 2 + now * 0.002;
        const wx = x + Math.cos(angle) * (u.boss ? 24 : 17) * (1 - prog * 0.25);
        const wy = y + 8 - prog * (u.boss ? 56 : 44);
        const wr = (1 - prog) * (u.boss ? 7 : 5.2);
        ctx.fillStyle = i % 2 === 0
          ? `rgba(255, 214, 102, ${(1 - prog) * 0.82})`
          : `rgba(255, 92, 48, ${(1 - prog) * 0.78})`;
        ctx.beginPath();
        ctx.ellipse(wx, wy, wr * 0.65, wr * 1.65, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (castKind === 'spell') {
      const rot = now * 0.0024 + (vs.phase || 0);
      const rOuter = u.boss ? 32 : 24;
      ctx.save();
      ctx.translate(x, y + 11);
      ctx.scale(1, 0.5);
      ctx.rotate(rot);
      // Rotating arcane magic circle
      ctx.strokeStyle = 'rgba(179, 127, 235, 0.85)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, rOuter, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(105, 192, 255, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, rOuter * 0.72, 0, Math.PI * 2);
      ctx.stroke();
      // 6-point rotating rune spokes
      for (let i = 0; i < 6; i++) {
        const a1 = (i * Math.PI) / 3;
        const a2 = ((i + 2) * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a1) * rOuter, Math.sin(a1) * rOuter);
        ctx.lineTo(Math.cos(a2) * rOuter, Math.sin(a2) * rOuter);
        ctx.stroke();
      }
      ctx.restore();
    }

    const activePose = (vs.pose && vs.pose !== 'idle')
      ? vs.pose
      : (castKind ? 'charge' : ((u.stance === 'guard' || u.stance === 'deflect') ? 'guard' : 'idle'));
    const spriteUrl = (u.poseSprites && u.poseSprites[activePose]) ? u.poseSprites[activePose] : u.sprite;
    const img = spriteCache.get(spriteUrl) || spriteCache.get(u.sprite);
    const size = u.boss ? 84 : 64;
    if (img && img.complete && img.naturalWidth > 0) {
      // Subtle idle breathing (+ power-gathering tremor when charging!)
      const breath = 1 + Math.sin(now * 0.0045 + (vs.phase || 0)) * 0.032;
      const chargeShakeX = castKind === 'charge' ? Math.sin(now * 0.048 + (vs.phase || 0)) * 1.4 : 0;
      const scaleY = castKind === 'charge' ? breath * 0.96 : breath;
      ctx.save();
      ctx.translate(x + chargeShakeX, y + 8 + vs.hopY);
      if (vs.tilt) ctx.rotate(vs.tilt);
      // Most sprites naturally face right; forest_intruders/*.png naturally face left
      const isNativeLeft = typeof spriteUrl === 'string' && spriteUrl.includes('/forest_intruders/');
      const scaleX = isNativeLeft ? (vs.faceRight ? -1 : 1) : (vs.faceRight ? 1 : -1);
      ctx.scale(scaleX, scaleY);
      if (u.stealth > 0) ctx.globalAlpha = 0.55;
      if (vs.hitFlash > 0) ctx.filter = 'brightness(2.2)';
      ctx.drawImage(img, -size / 2, -size + 12, size, size);
      ctx.restore();
    }

    // Front-layer floating particles & overhead badge for Charging / Casting
    if (castKind) {
      ctx.save();
      if (castKind === 'spell') {
        for (let i = 0; i < 5; i++) {
          const prog = ((now * 0.0016 + i * 0.2 + (vs.phase || 0)) % 1);
          const ang = now * 0.003 + i * 1.256;
          const px = x + Math.cos(ang) * 18;
          const py = y + 2 - prog * 44;
          const pr = (1 - prog) * 3.4 + 1;
          ctx.fillStyle = i % 2 === 0 ? `rgba(211, 173, 247, ${(1 - prog) * 0.95})` : `rgba(145, 213, 255, ${(1 - prog) * 0.95})`;
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Crisp overhead pill tag
      const label = castKind === 'charge' ? '⚔️蓄力' : '🔮詠唱';
      const tagY = y - (u.boss ? 56 : 44);
      ctx.font = 'bold 11px "Microsoft JhengHei", sans-serif';
      const tw = ctx.measureText(label).width + 10;
      ctx.fillStyle = castKind === 'charge' ? 'rgba(92, 18, 12, 0.88)' : 'rgba(34, 18, 72, 0.88)';
      ctx.strokeStyle = castKind === 'charge' ? '#ffa940' : '#b37feb';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(x - tw / 2, tagY - 9, tw, 17, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = castKind === 'charge' ? '#ffd666' : '#efdbff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x, tagY);
      ctx.restore();
    }

    // Crisp HP bar with warm-white Damage Trail (tracks displayHp so HP drops right on impact!)
    const bw = u.boss ? 48 : 38;
    const shownHp = typeof vs.displayHp === 'number' ? vs.displayHp : u.hp;
    const trailW = Math.round((bw * Math.max(shownHp, vs.trailHp ?? shownHp)) / u.maxHp);
    const curW = Math.round((bw * shownHp) / u.maxHp);
    ctx.fillStyle = '#111';
    ctx.fillRect(x - bw / 2 - 1, y + 16, bw + 2, 6);
    if (trailW > curW) {
      ctx.fillStyle = '#ffe58f';
      ctx.fillRect(x - bw / 2, y + 17, trailW, 4);
    }
    ctx.fillStyle = u.faction === 'ally' ? '#5ed46b' : '#e35b5b';
    ctx.fillRect(x - bw / 2, y + 17, curW, 4);
    // v2 Innate Poise Bar directly underneath HP bar (replaces old MP bar slot)
    if ((u.maxPoise || 0) > 0) {
      const pW = Math.round((bw * Math.max(0, u.poise ?? u.maxPoise)) / u.maxPoise);
      ctx.fillStyle = '#111';
      ctx.fillRect(x - bw / 2 - 1, y + 22, bw + 2, 4);
      ctx.fillStyle = u.poiseLockedZero ? '#ff4d4f' : '#fadb14';
      ctx.fillRect(x - bw / 2, y + 23, u.poiseLockedZero ? bw : pW, 2);
    }

    // Overhead Spectator Status Badges (max 4 compact icons, data-driven for all 90 skills)
    const badges = [];
    if (u.stun > 0) badges.push({ ic: '💫', c: '#facc15', n: u.stun });
    if (u.freeze > 0) badges.push({ ic: '🧊', c: '#38bdf8', n: u.freeze });
    if (u.root > 0) badges.push({ ic: '⛓️', c: '#fb923c', n: u.root });
    if (u.armorBreak > 0) badges.push({ ic: '🔻', c: '#f97316', n: u.armorBreak });
    if (u.magDefBreak > 0) badges.push({ ic: '🔮', c: '#c084fc', n: u.magDefBreak });
    if (u.vulnerable > 0 || u.hunterMarkBy || u.flareBeaconBy) badges.push({ ic: '🎯', c: '#f43f5e', n: u.vulnerable || '' });
    if (u.stalkMarkBy) badges.push({ ic: '🗡️', c: '#ec4899', n: '' });
    if (u.grievous > 0) badges.push({ ic: '🩹', c: '#ef4444', n: u.grievous });
    if (u.weaken > 0) badges.push({ ic: '⬇️', c: '#94a3b8', n: u.weaken });
    if (u.shieldBreakTurns > 0) badges.push({ ic: '💔', c: '#fbbf24', n: u.shieldBreakTurns });
    if (u.bleed > 0) badges.push({ ic: '🩸', c: '#dc2626', n: u.bleed });
    if (u.poison > 0) badges.push({ ic: '☠️', c: '#4ade80', n: u.poison });
    if (u.burn > 0) badges.push({ ic: '🔥', c: '#fb923c', n: u.burn });
    if (u.frost > 0 || u.slowTurns > 0) badges.push({ ic: '❄️', c: '#7dd3fc', n: u.frost || u.slowTurns });
    if (u.stealth > 0) badges.push({ ic: '🌑', c: '#a78bfa', n: u.stealth });
    if (u.lifeBloomTurns > 0) badges.push({ ic: '🌸', c: '#4ade80', n: u.lifeBloomTurns });
    if (u.ailmentImmuneTurns > 0) badges.push({ ic: '✨', c: '#fef08a', n: u.ailmentImmuneTurns });
    if (badges.length > 0) {
      const shown = badges.slice(0, 4);
      const stepW = 16;
      const startX = x - ((shown.length - 1) * stepW) / 2;
      const by = y - (u.boss ? 68 : 50) - (castKind ? 16 : 0);
      ctx.save();
      for (let i = 0; i < shown.length; i++) {
        const b = shown[i];
        const bx = startX + i * stepW;
        ctx.fillStyle = 'rgba(12, 16, 14, 0.82)';
        ctx.strokeStyle = b.c;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(bx, by, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff';
        ctx.fillText(b.ic, bx, by + 0.5);
        if (b.n) {
          ctx.font = 'bold 8px sans-serif';
          ctx.fillStyle = b.c;
          ctx.fillText(String(b.n), bx + 6, by + 5);
        }
      }
      ctx.restore();
    }
  }

  // Render KO Dissolve Ghosts (knockback + flash + fade instead of instant vanish)
  for (const g of koGhosts) {
    const img = spriteCache.get(g.sprite);
    if (!img || !img.complete || img.naturalWidth === 0) continue;
    const p = Math.max(0, g.ttl / g.maxTtl);
    const size = (g.boss ? 84 : 64) * (0.72 + 0.28 * p);
    ctx.save();
    ctx.translate(g.x, g.y + 8);
    ctx.rotate((g.faceRight ? -0.45 : 0.45) * (1 - p));
    const gNativeLeft = typeof g.sprite === 'string' && g.sprite.includes('/forest_intruders/');
    ctx.scale(gNativeLeft ? (g.faceRight ? -1 : 1) : (g.faceRight ? 1 : -1), 1);
    ctx.globalAlpha = p * 0.92;
    if (p > 0.65) ctx.filter = 'brightness(2.5)';
    ctx.drawImage(img, -size / 2, -size + 12, size, size);
    ctx.restore();
  }

  // Persistent Wind Shadow Decoy (412 疾風踏歌・風影換位: glowing cyan silhouette at origin tile)
  for (const u of battle.units || []) {
    if (!u.alive || !u.windShadowCoord) continue;
    const wt = currentMap.tiles.get(coordKey(u.windShadowCoord));
    if (!wt) continue;
    const wp = hexToPixel(wt.col, wt.row, wt.height || 0);
    const bob = Math.sin(now * 0.008) * 3;
    ctx.save();
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(wp.x, wp.y + 8, 17, 8, 0, 0, Math.PI * 2);
    ctx.stroke();
    const img = spriteCache.get(u.sprite);
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.globalAlpha = 0.48;
      ctx.filter = 'hue-rotate(140deg) brightness(1.5)';
      ctx.drawImage(img, wp.x - 26, wp.y - 42 + bob, 52, 52);
    } else {
      ctx.fillStyle = 'rgba(94, 234, 212, 0.55)';
      ctx.beginPath();
      ctx.arc(wp.x, wp.y - 10 + bob, 13, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Persistent Earthen Hand Grip (408 大地抓握: rocky fingers clutching rooted target)
  for (const u of battle.units || []) {
    if (!u.alive || !(u.root > 0) || !(u.earthGraspTurns > 0)) continue;
    const vs = visualState.get(u.id);
    const uh = currentMap.tiles.get(coordKey(u.coord))?.height || 0;
    const pos = vs ? { x: vs.x, y: vs.y } : hexToPixel(u.col, u.row, uh);
    ctx.save();
    for (const [bx, midX, tipX, h] of [[-15, -17, -7, 24], [-6, -7, -2, 28], [6, 7, 2, 28], [15, 17, 7, 24]]) {
      ctx.beginPath();
      ctx.moveTo(pos.x + bx - 3, pos.y + 11);
      ctx.lineTo(pos.x + midX - 2, pos.y + 11 - h * 0.55);
      ctx.lineTo(pos.x + tipX, pos.y + 11 - h);
      ctx.lineTo(pos.x + midX + 2, pos.y + 11 - h * 0.55);
      ctx.lineTo(pos.x + bx + 3, pos.y + 11);
      ctx.closePath();
      ctx.fillStyle = 'rgba(146, 64, 14, 0.88)';
      ctx.fill();
      ctx.strokeStyle = '#fcd34d';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Persistent Turret Base (407 重座砲台: steel-gold grounded pedestal under turret stance units)
  for (const u of battle.units || []) {
    if (!u.alive || u.stance !== 'turret') continue;
    const vs = visualState.get(u.id);
    const uh = currentMap.tiles.get(coordKey(u.coord))?.height || 0;
    const pos = vs ? { x: vs.x, y: vs.y } : hexToPixel(u.col, u.row, uh);
    ctx.save();
    traceHex(pos.x, pos.y + 4, HEX_R * 0.72);
    ctx.fillStyle = 'rgba(120, 113, 108, 0.42)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.90)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 6, 20, 9, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.75)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  // Unified activeChannel Visual Rings (converge / stance_ring / aim_zone)
  for (const u of battle.units || []) {
    if (!u.alive) continue;
    if (typeof battle.syncUnitChannel === 'function') battle.syncUnitChannel(u);
    const ch = u.activeChannel;
    if (!ch) continue;
    const vs = visualState.get(u.id);
    const vp = vs ? { x: vs.x, y: vs.y } : hexToPixel(u.col, u.row, currentMap.tiles.get(coordKey(u.coord))?.height || 0);
    ctx.save();
    ctx.strokeStyle = ch.color || '#38bdf8';
    if (ch.vfxMode === 'converge') {
      const pulse = (now * 0.0025) % 1;
      const r = 28 - pulse * 14;
      ctx.globalAlpha = 0.25 + pulse * 0.65;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.ellipse(vp.x, vp.y + 6, r, r * 0.48, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (ch.vfxMode === 'aim_zone') {
      const rot = now * 0.002;
      ctx.translate(vp.x, vp.y + 6);
      ctx.globalAlpha = 0.82;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.ellipse(0, 0, 23, 11, 0, rot, rot + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      const rot = now * 0.0016;
      ctx.translate(vp.x, vp.y + 6);
      ctx.globalAlpha = 0.78;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.ellipse(0, 0, 22, 10, 0, rot, rot + Math.PI * 1.45);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Persistent Flame Blade Weapon Aura (419 炎鎧魔劍: flickering fiery weapon tongues + rising embers)
  for (const u of battle.units || []) {
    if (!u.alive || !(u.flameBladeTurns > 0)) continue;
    const vs = visualState.get(u.id);
    const vp = vs ? { x: vs.x, y: vs.y } : hexToPixel(u.col, u.row, currentMap.tiles.get(coordKey(u.coord))?.height || 0);
    const wx = vp.x + 12;
    const wy = vp.y - 16;
    ctx.save();
    const flick = Math.sin(now * 0.018 + (u.col || 0)) * 2.5;
    ctx.fillStyle = 'rgba(234, 88, 12, 0.52)';
    ctx.beginPath();
    ctx.moveTo(wx - 4, wy + 8);
    ctx.quadraticCurveTo(wx + 8 + flick, wy - 4, wx + 4, wy - 16 - flick * 0.6);
    ctx.quadraticCurveTo(wx - 5, wy - 5, wx - 4, wy + 8);
    ctx.fill();
    ctx.fillStyle = 'rgba(254, 240, 138, 0.88)';
    ctx.beginPath();
    ctx.moveTo(wx - 1.5, wy + 5);
    ctx.quadraticCurveTo(wx + 4 + flick * 0.6, wy - 3, wx + 2, wy - 11 - flick * 0.4);
    ctx.quadraticCurveTo(wx - 2.5, wy - 3, wx - 1.5, wy + 5);
    ctx.fill();
    for (let i = 0; i < 3; i++) {
      const ep = ((now * 0.0022 + i * 0.33) % 1);
      const ex = wx + Math.sin(now * 0.008 + i * 2.1) * 5;
      const ey = wy + 4 - ep * 24;
      ctx.fillStyle = i === 0 ? `rgba(254, 249, 195, ${(1 - ep) * 0.95})` : `rgba(251, 146, 60, ${(1 - ep) * 0.9})`;
      ctx.beginPath();
      ctx.arc(ex, ey, 2.0 * (1 - ep * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Persistent Shield Aura (animated energy bubble on every alive unit with shield > 0)
  for (const u of battle.units || []) {
    if (!u.alive || !(u.shield > 0)) continue;
    const vs = visualState.get(u.id);
    const uh = currentMap.tiles.get(coordKey(u.coord))?.height || 0;
    const pos = vs ? { x: vs.x, y: vs.y } : hexToPixel(u.col, u.row, uh);
    const pulse = 0.85 + 0.15 * Math.sin(now * 0.005 + (u.col || 0));
    const isOverload = (u.overloadShieldMax || 0) > 0;
    const rad = (u.boss ? 34 : 25) * (0.97 + 0.03 * Math.sin(now * 0.004));
    ctx.save();
    ctx.translate(pos.x, pos.y - 10);
    ctx.beginPath();
    ctx.arc(0, 0, rad, 0, Math.PI * 2);
    ctx.fillStyle = isOverload ? `rgba(250, 204, 21, ${(0.18 * pulse).toFixed(3)})` : `rgba(56, 189, 248, ${(0.15 * pulse).toFixed(3)})`;
    ctx.fill();
    ctx.strokeStyle = isOverload ? `rgba(253, 224, 71, ${(0.82 * pulse).toFixed(3)})` : `rgba(125, 211, 252, ${(0.78 * pulse).toFixed(3)})`;
    ctx.lineWidth = isOverload ? 2.2 : 1.7;
    ctx.stroke();
    const spin = now * 0.0022;
    ctx.strokeStyle = isOverload ? 'rgba(254, 249, 195, 0.92)' : 'rgba(224, 242, 254, 0.88)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(0, 0, rad + 2.5, spin, spin + 0.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, rad + 2.5, spin + Math.PI, spin + Math.PI + 0.9);
    ctx.stroke();
    ctx.restore();
  }

  // Persistent Magnetic Twin-Star Arc (411 磁極雙星: red-blue crackling arc between Pole A & Pole B)
  for (const owner of battle.units || []) {
    if (!owner.magneticLink) continue;
    const ua = battle.units.find(u => u.id === owner.magneticLink.aId && u.alive);
    const ub = battle.units.find(u => u.id === owner.magneticLink.bId && u.alive);
    if (!ua || !ub) continue;
    const va = visualState.get(ua.id);
    const vb = visualState.get(ub.id);
    const p1 = va ? { x: va.x, y: va.y - 12 } : { ...hexToPixel(ua.col, ua.row, currentMap.tiles.get(coordKey(ua.coord))?.height || 0) };
    const p2 = vb ? { x: vb.x, y: vb.y - 12 } : { ...hexToPixel(ub.col, ub.row, currentMap.tiles.get(coordKey(ub.coord))?.height || 0) };
    if (!va) p1.y -= 12;
    if (!vb) p2.y -= 12;
    const grad = ctx.createLinearGradient(p1.x, p1.y, p2.x, p2.y);
    grad.addColorStop(0, '#38bdf8');
    grad.addColorStop(1, '#ec4899');
    const dx = p2.x - p1.x, dy = p2.y - p1.y, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    for (let i = 1; i < 6; i++) {
      const f = i / 6;
      const zig = Math.sin(now * 0.02 + i * 2.1) * 7;
      ctx.lineTo(p1.x + dx * f + nx * zig, p1.y + dy * f + ny * zig);
    }
    ctx.lineTo(p2.x, p2.y);
    ctx.strokeStyle = grad;
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.restore();
  }

  // Persistent Mind's Eye (417 心眼) sightline & rotating cyan-silver lock-on crosshair
  for (const me of battle.units || []) {
    if (!me.alive || !(me.mindEyeTurns > 0) || !me.mindEyeTargetId) continue;
    const mt = battle.units.find(u => u.id === me.mindEyeTargetId && u.alive);
    if (!mt) continue;
    const vsC = visualState.get(me.id);
    const p1 = vsC ? { x: vsC.x, y: vsC.y - 14 } : { ...hexToPixel(me.col, me.row, currentMap.tiles.get(coordKey(me.coord))?.height || 0) };
    if (!vsC) p1.y -= 14;
    const vsT = visualState.get(mt.id);
    const p2 = vsT ? { x: vsT.x, y: vsT.y - 14 } : { ...hexToPixel(mt.col, mt.row, currentMap.tiles.get(coordKey(mt.coord))?.height || 0) };
    if (!vsT) p2.y -= 14;
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.58)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.setLineDash([]);
    const rot = now * 0.0028;
    ctx.translate(p2.x, p2.y);
    ctx.rotate(rot);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 21, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 15, Math.sin(a) * 15);
      ctx.lineTo(Math.cos(a) * 26, Math.sin(a) * 26);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Persistent Scapegoat Links (409 代罪羔羊: golden-amber tether from martyr to all allies)
  for (const sg of battle.units || []) {
    if (!sg.alive || !sg.scapegoatActive) continue;
    const vsC = visualState.get(sg.id);
    const p1 = vsC ? { x: vsC.x, y: vsC.y - 12 } : { ...hexToPixel(sg.col, sg.row, currentMap.tiles.get(coordKey(sg.coord))?.height || 0) };
    if (!vsC) p1.y -= 12;
    for (const al of battle.units) {
      if (!al.alive || al.faction !== sg.faction || al.id === sg.id) continue;
      const vsT = visualState.get(al.id);
      const p2 = vsT ? { x: vsT.x, y: vsT.y - 12 } : { ...hexToPixel(al.col, al.row, currentMap.tiles.get(coordKey(al.coord))?.height || 0) };
      if (!vsT) p2.y -= 12;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.42)';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(254, 243, 199, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Persistent Soul Link Beam (406 靈魂連結: continuous glowing tether between linked units)
  for (const lk of battle.soulLinks || []) {
    const c = battle.units.find(u => u.id === lk.casterId && u.alive);
    const t = battle.units.find(u => u.id === lk.targetId && u.alive);
    if (!c || !t) continue;
    const vc = visualState.get(c.id);
    const vt = visualState.get(t.id);
    const p1 = vc ? { x: vc.x, y: vc.y - 12 } : { ...hexToPixel(c.col, c.row, currentMap.tiles.get(coordKey(c.coord))?.height || 0) };
    const p2 = vt ? { x: vt.x, y: vt.y - 12 } : { ...hexToPixel(t.col, t.row, currentMap.tiles.get(coordKey(t.coord))?.height || 0) };
    if (!vc) p1.y -= 12;
    if (!vt) p2.y -= 12;
    const dx = p2.x - p1.x, dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const wave = Math.sin(now * 0.006) * 8;
    const mx = (p1.x + p2.x) * 0.5 + nx * wave;
    const my = (p1.y + p2.y) * 0.5 + ny * wave;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.quadraticCurveTo(mx, my, p2.x, p2.y);
    ctx.strokeStyle = 'rgba(244, 114, 182, 0.45)';
    ctx.lineWidth = 5.5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(251, 207, 232, 0.92)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    const t1 = (now * 0.0012) % 1;
    const t2 = (1 - t1);
    for (const pt of [t1, t2]) {
      const bx = (1 - pt) * (1 - pt) * p1.x + 2 * (1 - pt) * pt * mx + pt * pt * p2.x;
      const by = (1 - pt) * (1 - pt) * p1.y + 2 * (1 - pt) * pt * my + pt * pt * p2.y;
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(bx, by, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Render VFX layer
  vfx.updateAndDraw(ctx, speedMult);

  // Floating combat popups (punchy elastic scale for crits & big hits!)
  for (const pop of battle.popups) {
    const t = currentMap.tiles.get(coordKey(offsetToCube(pop.col, pop.row)));
    const { x, y } = hexToPixel(pop.col, pop.row, t ? t.height : 0);
    const isBig = pop.text.includes('暴擊') || pop.text.includes('!') || pop.text.includes('！');
    const age = 34 - pop.ttl;
    const scale = isBig
      ? (age < 5 ? 1.48 - age * 0.06 : 1.18)
      : (age < 4 ? 1.18 - age * 0.045 : 1.0);
    ctx.save();
    ctx.translate(x, y - 34 - age * 0.72);
    ctx.scale(scale, scale);
    ctx.font = `bold ${isBig ? 16 : 13.5}px "Microsoft JhengHei", sans-serif`;
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#111';
    ctx.lineWidth = isBig ? 3.8 : 3;
    ctx.strokeText(pop.text, 0, 0);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, 0, 0);
    ctx.restore();
    pop.ttl--;
  }
  battle.popups = battle.popups.filter(p => p.ttl > 0);
  ctx.restore();
}

// Canvas interaction (Pre-battle repositioning, Unit selection & Hover Stat Tooltip)
canvas.addEventListener('mousemove', e => {
  const rect = canvas.getBoundingClientRect();
  const mx = (e.clientX - rect.left) * (LOGICAL_W / rect.width);
  const my = (e.clientY - rect.top) * (LOGICAL_H / rect.height);
  const t = pixelToTile(mx, my);
  hoverKey = t ? coordKey(t.coord) : null;

  // Hover tooltip over any alive unit sprite on the hex board (#2)
  if (battle && t) {
    const hoveredUnit = battle.getUnitAt(hoverKey);
    if (hoveredUnit) {
      skillTooltipEl.textContent = formatUnitHoverTooltip(hoveredUnit);
      skillTooltipEl.style.display = 'block';
      positionTooltip(e);
      return;
    }
  }
  skillTooltipEl.style.display = 'none';
});
canvas.addEventListener('mouseleave', () => {
  skillTooltipEl.style.display = 'none';
});

canvas.addEventListener('click', e => {
  if (!battle) return;
  const rect = canvas.getBoundingClientRect();
  const mx = (e.clientX - rect.left) * (LOGICAL_W / rect.width);
  const my = (e.clientY - rect.top) * (LOGICAL_H / rect.height);
  const t = pixelToTile(mx, my);
  if (!t) return;
  const k = coordKey(t.coord);
  const clickedUnit = battle.getUnitAt(k);
  if (clickedUnit) {
    selectedUnitId = clickedUnit.id;
    syncPanels();
    return;
  }
  const sel = battle.getUnit(selectedUnitId);
  if (battle.turnCount === 0 && !isRunning && sel && sel.faction === 'ally') {
    if (isAllyDeployTile(t)) {
      sel.coord = t.coord;
      sel.col = t.col;
      sel.row = t.row;
      const p = hexToPixel(t.col, t.row, t.height);
      const vs = visualState.get(sel.id);
      if (vs) { vs.x = p.x; vs.y = p.y; }
    }
  }
});

// Topbar Battle Controls
document.getElementById('btnStartBattle').addEventListener('click', startBattleLoop);
document.getElementById('btnPauseBattle').addEventListener('click', () => {
  if (!battle || battle.winner) return;
  isRunning = !isRunning;
  document.getElementById('btnPauseBattle').textContent = isRunning ? '⏸ 暫停' : '▶ 繼續';
});
document.getElementById('btnSpeedBattle').addEventListener('click', () => {
  speedMult = speedMult === 1 ? 2 : 1;
  document.getElementById('btnSpeedBattle').textContent = `⏩ 速度 ${speedMult}×`;
});

// ================= IN-GAME CODEX (Extracted to web/js/codex_ui.js) =================
const { openCodex } = initCodexUI({
  getSkills: () => HERO_STARTER_SKILLS,
  isSkillUsableWithWeapon,
  SKILL_CATEGORIES,
  WEAPON_TYPES,
  CORE_KEYSTONES,
  PERSONALITIES,
  FORGE_TIERS,
  SPECIAL_AFFIXES,
  GUILD_REP_CURVES,
});

// ================= ARENA & DUMMY SANDBOX (Extracted to arena_ui.js & dummy_sandbox_ui.js) =================
const { openArenaModal } = initArenaUI({
  getPlayerSquad: () => playerSquad,
  getGuildVault: () => guildVault,
  getCurrentFloor: () => currentFloor,
  getSquadTacticsConfig: () => squadTacticsConfig,
  getNpcGhostSquads: () => npcGhostSquads,
  startNodeBattle,
});

const { openSandboxModal, saveSandboxBattleLog } = initDummySandboxUI({
  getBattle: () => battle,
  getActiveNode: () => activeNode,
  setPaused: (v) => { isRunning = !v; },
  openTown,
  startNodeBattle,
});

document.getElementById('btnRenameGuild')?.addEventListener('click', () => {
  const cur = guildVault.guildName || '邊境冒險者公會';
  const next = window.prompt('請輸入你的公會名稱（2～12 字，將顯示於公會大廳與競技場好友房碼）：', cur);
  if (next === null) return;
  const cleaned = next.trim().replace(/[<>"'&]/g, '').slice(0, 12);
  if (cleaned.length < 2) {
    alert('公會名稱至少需要 2 個字！');
    return;
  }
  guildVault.guildName = cleaned;
  saveGameProgress();
  renderTown();
  document.getElementById('townBanner').textContent = `🏰 公會已更名為「${cleaned}」！`;
});

// ================= BOOT =================
async function boot() {
  const [monRes, monRes2, evRes, ghostRes, skRes] = await Promise.all([
    fetch('data/monsters/area1_floor1.json'),
    fetch('data/monsters/area1_floor2.json'),
    fetch('data/events/manifest.json'),
    fetch('data/ghosts/npc_ghost_squads.json'),
    fetch('data/skills/all_90_skills.json'),
  ]);
  const skJson = await skRes.json();
  loadAll90Skills(skJson.skills || []);
  const monJson = await monRes.json();
  const monJson2 = await monRes2.json();
  monsterDb = {};
  for (const m of [...(monJson.monsters || []), ...(monJson2.monsters || [])]) monsterDb[m.id] = m;
  const evJson = await evRes.json();
  eventManifest = evJson.events || [];
  const ghostJson = await ghostRes.json();
  npcGhostSquads = ghostJson.squads || [];
  fetchCloudGhostSquads(50).then(cloudList => {
    if (cloudList.length > 0) npcGhostSquads = [...cloudList, ...npcGhostSquads];
  }).catch(() => {});

  if (loadGameProgress()) {
    openTown('歡迎回到邊境公會！已自動載入你上次的公會名冊與倉庫進度。');
  } else {
    renderIntro();
    showScene('intro');
  }
}

let overworldBridge = null;
let guildHallBridge = null;
boot();
initGuildHallUI({
  getGuildVault: () => guildVault,
  getGuildRoster: () => guildRoster,
  getPlayerSquad: () => playerSquad,
  getReserveSquad: () => reserveSquad,
  getMaxNakedCap: () => getGuildMaxNakedCap(),
  getNpcGhostSquads: () => npcGhostSquads,
  saveGameProgress,
  renderTown,
  startNodeBattle,
  openDeskDossier: () => openTavern(true),
  getDeskDossierInfo: () => ({
    count: guildVault.deskDossierMeta ? tavernCandidates.length : 0,
    recruitedCount: guildVault.deskDossierMeta ? tavernCandidates.filter((h) => h.recruited).length : 0,
    meta: guildVault.deskDossierMeta || null,
  }),
  onPrDossierDelivered: (order) => {
    const usedNames = new Set(guildRoster.map((h) => h.name));
    const rankLv = Math.max(1, Number(order?.rank_at_order || getGuildRepLevel()));
    tavernCandidates = generateTavernBatch(15, usedNames, rankLv);
    dossierPage = 0;
    guildVault.deskDossierMeta = {
      deliveredDay: order?.deliver_day || 1,
      orderedBy: order?.pr_officer_name || '公關室',
      count: 15,
      unread: true,
    };
    saveGameProgress();
  },
}).then((api) => {
  guildHallBridge = api;
  renderTown();
}).catch((err) => console.warn('[GuildHallUI] init skipped:', err));

initOverworldBridge({
  getActiveSquad: () => ({ starters: playerSquad || [], bench: reserveSquad || [] }),
  getExpeditionPotionCount: () => (guildHallBridge ? guildHallBridge.getExpeditionPotionCount() : 4),
  getGuildSupplies: () => ({
    tents: typeof guildVault.tents === 'number' ? guildVault.tents : 2,
    beacons: typeof guildVault.beacons === 'number' ? guildVault.beacons : 1,
  }),
  setGuildSupplies: ({ tents, beacons }) => {
    if (typeof tents === 'number') guildVault.tents = Math.max(0, Math.floor(tents));
    if (typeof beacons === 'number') guildVault.beacons = Math.max(0, Math.floor(beacons));
    saveGameProgress();
  },
  getPrIntelTier: () => (guildHallBridge ? guildHallBridge.getPrIntelTier() : 1),
  getOverworldSnapshot: () => guildVault.overworldSnap || null,
  saveOverworldSnapshot: (snap) => {
    if (snap) {
      guildVault.overworldSnap = snap;
      saveGameProgress();
    }
  },
  getDemoMilestoneState: () => (guildHallBridge ? guildHallBridge.getDemoMilestoneState() : null),
  onDemoMilestoneEvent: (patch) => guildHallBridge?.recordDemoProgress?.(patch),
  onOverworldDayAdvanced: (worldDay) => {
    guildHallBridge?.onOverworldDaySynced(worldDay);
  },
  spendMaterials: (cost) => {
    const wallet = syncVaultCrystals(guildVault);
    const plan = planCrystalPayment(wallet, cost, 1, false);
    if (!plan.ok) return false;
    commitVaultCrystalPayment(guildVault, plan);
    saveGameProgress();
    renderTown();
    return true;
  },
  launchRealBattle: (req) => {
    currentFloor = req.floor || 1;
    const matchedGhost = req.encounterSpec?.useGhostPool ? pickMatchedGhostSquad() : null;
    const owNode = {
      id: `ow_battle_${Date.now()}`,
      col: 1,
      row: 0,
      type: matchedGhost
        ? 'ghost'
        : (req.encounterSpec?.tier === 'boss' ? 'boss' : (req.encounterSpec?.tier === 'elite' ? 'elite' : 'normal')),
      ghostSquad: matchedGhost,
      mapId: req.encounterSpec?.mapId || (matchedGhost ? 'map_campfire_rest' : undefined),
      label: req.label || '界門大地圖遭遇戰',
      allyCtbBonus: req.allyCtbBonus || 0,
      enemyCtbBonus: req.enemyCtbBonus || 0,
      overworldBattleCtx: req,
    };
    activeNode = owNode;
    startNodeBattle(owNode);
  },
  onReturnToGuild: (crystalEnergy, returnSummary, collectedCrystals, collectedFruits = 0) => {
    if (guildHallBridge) {
      guildHallBridge.onExpeditionReturned(collectedCrystals, returnSummary, crystalEnergy);
    } else if (crystalEnergy > 0) {
      addVaultCrystals(guildVault, 1, crystalEnergy);
      saveGameProgress();
    }
    if (collectedFruits > 0) {
      guildVault.fruits = (guildVault.fruits || 0) + collectedFruits;
      saveGameProgress();
    }
    renderTown();
    const injuredCnt = (returnSummary || []).filter((r) => r.injured).length;
    const bannerEl = document.getElementById('townBanner');
    if (bannerEl) {
      bannerEl.textContent = `🔮 遠征隊已安全返城！入庫界門結晶能量 +${crystalEnergy}${collectedFruits > 0 ? `、🍎 界門靈果 +${collectedFruits}` : ''}（${injuredCnt} 名團員轉入醫務室靜養）。`;
    }
  },
}).then((api) => {
  overworldBridge = api;
}).catch((err) => console.warn('[OverworldBridge] init skipped:', err));

window.addEventListener('beforeunload', () => {
  if (!isResettingSave && guildRoster && guildRoster.length >= 5) saveGameProgress();
});

// Local Single-Player Save / Export / Import Controls
document.getElementById('btnManualSaveNow')?.addEventListener('click', () => {
  saveGameProgress();
  const stampEl = document.getElementById('saveStatusStamp');
  if (stampEl) stampEl.textContent += ' (手動已存)';
});

document.getElementById('btnExportSaveJson')?.addEventListener('click', () => {
  saveGameProgress();
  const raw = localStorage.getItem(SAVE_KEY);
  if (!raw) { alert('目前尚無可匯出的公會存檔！'); return; }
  const day = guildVault?.guildSim?.day || 1;
  const blob = new Blob([raw], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `gate_tactics_save_day${day}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

document.getElementById('btnImportSaveJson')?.addEventListener('click', () => {
  document.getElementById('inputImportSaveJson')?.click();
});

document.getElementById('inputImportSaveJson')?.addEventListener('change', (ev) => {
  const file = ev.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || ''));
      if (!parsed || !Array.isArray(parsed.roster) || parsed.roster.length < 5) {
        alert('存檔格式不正確（需包含有效的公會名冊）。');
        return;
      }
      localStorage.setItem(SAVE_KEY, JSON.stringify(parsed));
      alert('✅ 已成功匯入本機存檔！即將重新載入公會進度。');
      window.location.reload();
    } catch {
      alert('❌ 無法解析此存檔檔案，請確認選擇的是本遊戲匯出的 .json 存檔。');
    }
  };
  reader.readAsText(file, 'utf-8');
  ev.target.value = '';
});

initLiveGuildHall({
  getGuildHallBridge: () => guildHallBridge,
  getGuildRoster: () => guildRoster,
  getPlayerSquad: () => playerSquad,
  getReserveSquad: () => reserveSquad,
  isExpeditionActive: () => Boolean(overworldBridge?.isExpeditionDispatched?.()),
  actions: {
    openCrystalBall: () => document.getElementById('btnTownCrystalBall')?.click(),
    openRoster: () => openRosterModal(),
    openForge: () => openForgeModal(),
    openGambit: () => document.getElementById('btnTownGambit')?.click(),
    openTavern: () => guildHallBridge?.openGuildHallModal?.('logistics', 'tavern'),
    openArena: () => document.getElementById('btnTownArena')?.click(),
    openGuildHall: (tab, roomFocus = null) => guildHallBridge?.openGuildHallModal?.(tab, roomFocus),
    onBedRest: () => document.getElementById('btnQuickBedroomRest')?.click(),
  },
});
