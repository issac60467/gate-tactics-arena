/**
 * Gate Tactics Arena — Pure Player-Facing Web Prototype
 * Scene 1: 3-Page Cold Open (Comic Slot)
 * Scene 2: Border Tavern (5-Candidate Batch, No Auto-Refill, Starter Rarity Curve)
 * Scene 3: Horizontal 13-Stage Branching Tower Map (Explore -> Safe Campfire -> Mini-Boss)
 * Scene 4: Live 15x13 Hex Auto-Battle (Physical Motion, Gambit Editor, Persistent HP/MP, Telemetry)
 */
import { BattleSession } from './combat_engine.js';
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
  SKILL_CATEGORIES,
  SQUAD_POLICIES,
  SQUAD_TEMPOS,
  SURVIVAL_DISCIPLINES,
  IDLE_ACTIONS,
  TACTIC_FLAGS,
  getDefaultUnitTactics,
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
  respecEvPoints,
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
  applySkillBranches,
  checkKeystoneRequirement,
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

// ================= STORY PAGES =================
const INTRO_PAGES = [
  {
    chapter: '序章 1 / 3｜離家出走的富二代',
    img: 'assets/intro/intro_01_runaway.webp',
    text: '受夠了家裡安排好的繼承人課程，你趁著深夜打包了最後一箱私房金幣翻牆逃家——一路逃到界門裂隙最偏遠的邊境小鎮，花光半箱私房錢盤下了一間搖搖欲墜、連招牌都快掉下來的冒險者公會。',
  },
  {
    chapter: '序章 2 / 3｜空蕩蕩的公會大廳',
    img: 'assets/intro/intro_02_guild.webp',
    text: '推開吱呀作響的木門，大廳裡只有幾張積灰的長桌與一張泛黃的《幽暗森林・界門委託書》。箱子裡剩餘的私房錢只夠撐過這個月——在公會倒閉前，你必須立刻前往邊境酒館，招募願意跟著你闖界門的創始隊員！',
  },
  {
    chapter: '序章 3 / 3｜踏入邊境酒館',
    img: 'assets/intro/intro_03_tavern.webp',
    text: '推開喧鬧的酒館大門，裡頭坐著來自各地、性格迥異的流浪冒險者。先挑出 5 名合得來的夥伴組成創始小隊，馬上動身前往《幽暗森林》第 1 層打響公會的第一炮！',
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
const MAX_GUILD_ROSTER = 30;
const TAVERN_REFRESH_STAGES = 80;
const SAVE_KEY = 'gate_tactics_arena_save_v1';
const ACTIVE_RUN_KEY = 'gate_tactics_arena_active_run_v1';
const OPENING_TAVERN_KEY = 'gate_tactics_opening_tavern_v1';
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
  tavernStageProgress: 0,
  inventory: [],
  dispatch: null,
  mailReports: [],
};
let currentFloor = 1;
let selectedStartFloor = 1;
let currentFloorBoss = null;
let equipModalHeroId = null;
let buildModalHeroId = null;
let buildSkillCat = 'all';
let buildSkillSort = 'default';
let buildSkillQuery = '';

let monsterDb = {};
let eventManifest = [];
let npcGhostSquads = [];
let usedEventIds = new Set();
let pendingGhostEncounter = null;
let currentCampfireIsSafe = false;

// Ambient forest fireflies for Floor 1 atmosphere (#4)
const forestFireflies = Array.from({ length: 28 }, (_, i) => ({
  x: (i * 173) % LOGICAL_W,
  y: (i * 97) % LOGICAL_H,
  r: 1.5 + (i % 3) * 0.7,
  phase: i * 0.9,
  vx: ((i % 5) - 2) * 0.14,
  vy: -0.12 - (i % 4) * 0.05,
}));

// Run State (13-Stage Tower Climb)
let towerGraph = []; // array of 13 columns, each column is array of nodes
let currentNodeId = null;
let visitedNodeIds = new Set();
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
const sceneMap = document.getElementById('sceneMap');
const sceneBattle = document.getElementById('sceneBattle');
const battleTopbar = document.getElementById('battleTopbar');

const canvas = document.getElementById('hexCanvas');
const ctx = canvas.getContext('2d');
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
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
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
  sceneMap.classList.toggle('active', name === 'map');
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
  refreshHeroStats(hero, false);
  return hero;
}

function saveOpeningTavernState() {
  try {
    const strip = arr => (arr || []).map(h => { const { sprite, ...rest } = h; return rest; });
    localStorage.setItem(OPENING_TAVERN_KEY, JSON.stringify({
      candidates: strip(tavernCandidates),
      refreshesLeft: tavernRefreshesLeft,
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
    guildRoster = Array.isArray(d.roster) ? d.roster.map(hydrateSavedHero) : [];
    playerSquad = [...guildRoster];
    return true;
  } catch {
    return false;
  }
}

// ================= SCENE 2: BORDER TAVERN (NO AUTO-REFILL, 2 REFRESHES, ANTI-F5) =================
function openTavern(fromTown = false) {
  tavernFromTown = fromTown;
  showScene('tavern');
  document.getElementById('btnTavernBackTown').style.display = fromTown ? 'inline-block' : 'none';
  const repLv = getGuildRepLevel();
  const repTitle = GUILD_REP_CURVES[repLv - 1]?.title || 'Lv.1 落魄公會';
  document.querySelector('#sceneTavern h2').textContent = `🍺 邊境酒館（${repTitle}）`;
  const oddsEl = document.getElementById('tavernOddsBar');
  if (oddsEl) {
    const c = GUILD_REP_CURVES[Math.max(0, Math.min(GUILD_REP_CURVES.length - 1, repLv - 1))];
    const sText = c.s > 0 ? `S 級 ${c.s}%` : 'S 級 0%（聲望 Lv.3 解鎖）';
    const openingNote = !fromTown
      ? ' ｜ ⭐ 首輪創始保底 1 名 A 級（僅限該名，防重刷鎖定）'
      : ` ｜ 每累積推進 ${TAVERN_REFRESH_STAGES} 階換新一批客人（目前 ${guildVault.tavernStageProgress || 0}/${TAVERN_REFRESH_STAGES} 階）`;
    oddsEl.textContent = `目前招募機率：D ${c.d}% ｜ C ${c.c}% ｜ B ${c.b}% ｜ A ${c.a}% ｜ ${sText}${openingNote}`;
  }
  if (fromTown) {
    if (tavernNeedsFreshBatch || tavernCandidates.length === 0) {
      tavernRefreshesLeft = 2;
      const usedNames = new Set(guildRoster.map(h => h.name));
      tavernCandidates = generateTavernBatch(5, usedNames, repLv);
      tavernNeedsFreshBatch = false;
      saveGameProgress();
    }
  } else if (tavernCandidates.length === 0) {
    if (!loadOpeningTavernState()) {
      tavernRefreshesLeft = 2;
      guildRoster = [];
      playerSquad = [];
      // Opening session: guaranteed exactly 1 A-rank starter hero
      tavernCandidates = generateTavernBatch(5, new Set(), repLv, { guaranteeOneA: true });
      saveOpeningTavernState();
    }
  }
  renderTavern();
}

function renderTavern() {
  const grid = document.getElementById('tavernGrid');
  const full = tavernFromTown ? guildRoster.length >= MAX_GUILD_ROSTER : playerSquad.length >= 5;
  grid.innerHTML = tavernCandidates.map((h, idx) => {
    preloadSprite(h.sprite);
    const statRows = STAT_KEYS.map(k => {
      const g = gradeStat(h.autoStatCap[k]);
      return `<div class="stat-cell"><span>${k} ${h.baseStats[k]}</span><span class="${g.cls}">${g.grade}</span></div>`;
    }).join('');
    const persTags = h.personalities
      .map(p => `<span class="pers-tag ${persTagClass(p)}" style="cursor:help;" data-skill-tip="${(`【${p.name}】\n${p.desc || ''}`).replace(/"/g, '&quot;')}">${p.name}</span>`)
      .join('');
    const skillTags = h.skills
      .map(s => `<span class="skill-tag" data-skill-tip="${formatSkillTooltip(s).replace(/"/g, '&quot;')}">${s.name}</span>`)
      .join('');

    const btnLabel = h.recruited
      ? '✓ 已招募入會'
      : full
        ? (tavernFromTown ? '公會名冊已滿' : '創始小隊已滿')
        : (tavernFromTown ? '招募加入公會' : '招募入隊');
    const disabled = h.recruited || full ? 'disabled' : '';

    return `
      <div class="hero-card ${h.recruited ? 'recruited' : ''}">
        <div class="hero-head">
          <img src="${h.sprite}" alt="${h.name}" />
          <div>
            <div class="hero-name">${h.name}</div>
            <div class="hero-sub"><span class="${h.potentialGrade.cls}">${h.potentialGrade.label}</span> ｜ HP ${h.derived.max_hp}</div>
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


  grid.querySelectorAll('.btn-recruit').forEach(btn => {
    btn.addEventListener('click', () => {
      if (tavernFromTown) {
        if (guildRoster.length >= MAX_GUILD_ROSTER) return;
      } else {
        if (playerSquad.length >= 5) return;
      }
      const idx = Number(btn.dataset.idx);
      const picked = tavernCandidates[idx];
      if (!picked || picked.recruited) return;
      picked.recruited = true;
      guildRoster.push(picked);
      if (playerSquad.length < 5) playerSquad.push(picked);
      if (tavernFromTown) saveGameProgress();
      else saveOpeningTavernState();
      renderTavern();
    });
  });
  bindSkillTooltips(grid);

  const labelEl = document.querySelector('.squad-label');
  if (tavernFromTown) {
    labelEl.innerHTML = `公會名冊（<b id="squadCount">${guildRoster.length}</b> / ${MAX_GUILD_ROSTER}）｜出戰小隊 ${playerSquad.length}/5：`;
    document.getElementById('squadSlots').innerHTML = guildRoster.slice(-6).map(h => `
      <div class="squad-chip">
        <img src="${h.sprite}" alt="${h.name}" />
        <span>${h.name}</span>
      </div>
    `).join('');
  } else {
    labelEl.innerHTML = `已招募創始隊員（<b id="squadCount">${playerSquad.length}</b> / 5）：`;
    document.getElementById('squadSlots').innerHTML = playerSquad.map(h => `
      <div class="squad-chip">
        <img src="${h.sprite}" alt="${h.name}" />
        <span>${h.name}</span>
      </div>
    `).join('');
  }

  const btnRefresh = document.getElementById('btnRefreshTavern');
  btnRefresh.textContent = `🔄 重新物色冒險者（剩 ${tavernRefreshesLeft} 次）`;
  btnRefresh.disabled = tavernRefreshesLeft <= 0 || full;
  const btnDepart = document.getElementById('btnDepart');
  btnDepart.textContent = tavernFromTown ? '🏰 返回公會編隊' : '⚔️ 出發進入界門！';
  btnDepart.disabled = tavernFromTown ? false : playerSquad.length !== 5;
}

document.getElementById('btnTavernBackTown').addEventListener('click', () => {
  openTown('已回到公會大廳，可至「公會成員與編隊」自由挑選 5 人出戰！');
});

document.getElementById('btnRefreshTavern').addEventListener('click', () => {
  const full = tavernFromTown ? guildRoster.length >= MAX_GUILD_ROSTER : playerSquad.length >= 5;
  if (tavernRefreshesLeft <= 0 || full) return;
  tavernRefreshesLeft--;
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
    if (playerSquad.length !== 5) return;
    localStorage.removeItem(OPENING_TAVERN_KEY);
    tavernNeedsFreshBatch = true;
    saveGameProgress();
    startNewFloorRun();
  }
});

// ================= SCENE 2.5: BORDER TOWN / GUILD HUB (#6 + 30-MEMBER ROSTER) =================
let squadTacticsConfig = { policy: 'focus_dps', tempo: 'steady' };

function saveGameProgress() {
  try {
    const payload = {
      v: 1,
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
      guildName: (data.vault?.guildName || '').trim() || '邊境冒險者公會',
      materials: data.vault?.materials || 0,
      fruits: data.vault?.fruits || 0,
      bossClears: data.vault?.bossClears || 0,
      maxUnlockedFloor: Math.max(data.vault?.maxUnlockedFloor || 1, (data.vault?.bossClears || 0) >= 1 ? 2 : 1),
      clearedFloors: Array.isArray(data.vault?.clearedFloors)
        ? [...new Set(data.vault.clearedFloors)]
        : ((data.vault?.bossClears || 0) >= 1 ? [1] : []),
      tavernStageProgress: data.vault?.tavernStageProgress || 0,
      inventory: Array.isArray(data.vault?.inventory) ? data.vault.inventory.map(sanitizeEquipment) : [],
      dispatch: data.vault?.dispatch || null,
      mailReports: Array.isArray(data.vault?.mailReports) ? data.vault.mailReports : [],
    };
    if (data.squadTactics) {
      squadTacticsConfig = {
        policy: data.squadTactics.policy || 'focus_dps',
        tempo: data.squadTactics.tempo || 'steady',
      };
    }
    guildRoster = data.roster.map(hydrateSavedHero);
    const dispatchedSet = new Set(guildVault.dispatch?.active ? (guildVault.dispatch.heroIds || []) : []);
    for (const h of guildRoster) h.dispatched = dispatchedSet.has(h.id);
    const byId = new Map(guildRoster.map(h => [h.id, h]));
    playerSquad = (data.squadIds || []).map(id => byId.get(id)).filter(h => h && !h.dispatched);
    if (playerSquad.length < 5) {
      const avail = guildRoster.filter(h => !h.dispatched && !playerSquad.includes(h));
      playerSquad = [...playerSquad, ...avail].slice(0, 5);
    }
    const activeSet = new Set(playerSquad.map(h => h.id));
    reserveSquad = (data.reserveIds || []).map(id => byId.get(id)).filter(h => h && !h.dispatched && !activeSet.has(h.id)).slice(0, 2);
    if (data.tavern && Array.isArray(data.tavern.candidates)) {
      tavernCandidates = data.tavern.candidates.map(hydrateSavedHero);
      tavernRefreshesLeft = typeof data.tavern.refreshesLeft === 'number' ? data.tavern.refreshesLeft : 0;
      tavernNeedsFreshBatch = !!data.tavern.needsFresh;
    } else {
      tavernNeedsFreshBatch = true;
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

function saveActiveTowerRun() {
  try {
    if (!Array.isArray(towerGraph) || towerGraph.length === 0) return;
    const hpMp = {};
    for (const h of [...playerSquad, ...reserveSquad]) {
      hpMp[h.id] = { hp: h.hp, curMp: h.curMp };
    }
    localStorage.setItem(ACTIVE_RUN_KEY, JSON.stringify({
      v: 1,
      currentFloor,
      currentFloorBoss,
      towerGraph,
      currentNodeId,
      visitedNodeIds: [...visitedNodeIds],
      usedEventIds: [...usedEventIds],
      runBag,
      squadIds: playerSquad.map(h => h.id),
      reserveIds: reserveSquad.map(h => h.id),
      hpMp,
    }));
  } catch { /* ignore storage errors */ }
}

function clearActiveTowerRun() {
  try { localStorage.removeItem(ACTIVE_RUN_KEY); } catch { /* ignore */ }
}

function tryRestoreActiveTowerRun() {
  try {
    const raw = localStorage.getItem(ACTIVE_RUN_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw);
    if (!d || !Array.isArray(d.towerGraph) || d.towerGraph.length === 0) return false;
    currentFloor = d.currentFloor || 1;
    currentFloorBoss = d.currentFloorBoss || null;
    towerGraph = d.towerGraph;
    currentNodeId = d.currentNodeId || null;
    visitedNodeIds = new Set(Array.isArray(d.visitedNodeIds) ? d.visitedNodeIds : []);
    usedEventIds = new Set(Array.isArray(d.usedEventIds) ? d.usedEventIds : []);
    if (d.runBag && typeof d.runBag === 'object') runBag = { ...runBag, ...d.runBag };
    const byId = new Map(guildRoster.map(h => [h.id, h]));
    if (Array.isArray(d.squadIds) && d.squadIds.length === 5) {
      const restoredMain = d.squadIds.map(id => byId.get(id)).filter(Boolean);
      if (restoredMain.length === 5) playerSquad = restoredMain;
    }
    if (Array.isArray(d.reserveIds)) {
      const mainSet = new Set(playerSquad.map(h => h.id));
      reserveSquad = d.reserveIds.map(id => byId.get(id)).filter(h => h && !mainSet.has(h.id)).slice(0, 2);
    }
    if (d.hpMp && typeof d.hpMp === 'object') {
      for (const h of [...playerSquad, ...reserveSquad]) {
        const rec = d.hpMp[h.id];
        if (rec) {
          h.hp = Math.max(1, Math.min(h.derived.max_hp, Number(rec.hp) || h.derived.max_hp));
          h.curMp = Math.max(0, Math.min(h.derived.max_mp, Number(rec.curMp) ?? h.derived.max_mp));
        }
      }
    }
    showScene('map');
    renderTowerMap();
    return true;
  } catch {
    return false;
  }
}

function openTown(bannerText = '公會運作中——整補小隊、調配戰術，準備好就再次踏入界門裂隙！') {
  clearActiveTowerRun();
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
      const b = (s.branches || []).find(x => x.id === bid);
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

function renderTown() {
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
  document.getElementById('vaultMatBadge').textContent = `📦 公會倉庫：${guildVault.materials} 界門材料`;
  document.getElementById('vaultFruitBadge').textContent = `🍎 庫存靈果：${guildVault.fruits}`;
  document.getElementById('townRosterTitle').textContent = `公會成員與編隊（${guildRoster.length} / ${MAX_GUILD_ROSTER}）`;
  document.getElementById('townForgeTitle').textContent = `魔導作坊（倉庫 ${guildVault.inventory.length} 件）`;
  const tavCardDesc = document.querySelector('#btnTownTavern .town-card-desc');
  if (tavCardDesc) {
    const prog = guildVault.tavernStageProgress || 0;
    const ready = tavernNeedsFreshBatch || tavernCandidates.length === 0;
    tavCardDesc.textContent = ready
      ? `✨ 新一批流浪冒險者已到店！進店物色新成員（最多 ${MAX_GUILD_ROSTER} 人）`
      : `酒館換批進度：${prog} / ${TAVERN_REFRESH_STAGES} 階（滿 ${TAVERN_REFRESH_STAGES} 階自動換新一批客人）`;
  }

  const enterBtn = document.getElementById('btnTownEnterGate');
  enterBtn.disabled = playerSquad.length !== 5;
  const maxFl = Math.max(guildVault.maxUnlockedFloor || 1, (guildVault.bossClears || 0) >= 1 ? 2 : 1);
  guildVault.maxUnlockedFloor = maxFl;
  if (selectedStartFloor > maxFl) selectedStartFloor = maxFl;
  // Dynamic Guild Hall Dispatch Button status: 準備出發 vs. 自動收集材料中 X 材料/HR
  const dispBtn = document.getElementById('btnOpenDispatch');
  if (dispBtn) {
    const disp = guildVault.dispatch;
    if (disp && disp.active) {
      const p = computeDispatchProgress(disp);
      if (p.resting) {
        dispBtn.textContent = `🩹 派遣修整中（剩 ${p.restMinLeft}m）`;
      } else if (p.done) {
        dispBtn.textContent = `✅ 掛機完成可領取 (+${p.earnedMat})`;
      } else {
        dispBtn.textContent = `⚡ 自動收集材料中 ${p.hourlyRate} 材料/HR`;
      }
    } else {
      dispBtn.textContent = '🚀 幽靈派遣・準備出發';
    }
  }
  const resTag = reserveSquad.length > 0 ? `（含 🪑 ${reserveSquad.length} 名後備，進場戰前可 7 選 5 輪換）` : '（可於公會名冊額外編入最多 2 名後備）';
  enterBtn.querySelector('.town-card-desc').innerHTML = playerSquad.length === 5
    ? `點選選擇關卡與小節（目前推進：第 1 關・第 ${maxFl} 節）<br/>全隊滿血滿魔出征 16 階爬塔${resTag}`
    : `出戰小隊未滿 5 人（目前 ${playerSquad.length} / 5），請先於「公會成員與編隊」挑選成員`;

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

// ================= GUILD ROSTER & SQUAD BUILDER MODAL (MAX 30 + RENAME) =================
function openRosterModal() {
  renderRosterModal();
  document.getElementById('rosterModal').classList.add('open');
}

function renderRosterModal() {
  document.getElementById('rosterModalTitle').textContent = `👥 公會成員與編隊（${guildRoster.length} / ${MAX_GUILD_ROSTER} 人）`;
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
    const evAllocated = STAT_KEYS.reduce((s, k) => s + (h.evStats?.[k] || 0), 0);
    const statLine = STAT_KEYS.map(k => {
      const tot = (h.baseStats[k] || 0) + (h.evStats?.[k] || 0);
      const ev = h.evStats?.[k] || 0;
      const canPlus = (h.evUnspent || 0) > 0 && ev < 25 && tot < 100;
      return `<span>${k}:${tot}${ev > 0 ? `<b style="color:#2d6a2e;">(+${ev})</b>` : ''}${canPlus ? `<button class="roster-rename-btn btn-ev-plus" data-hid="${h.id}" data-stat="${k}" style="margin-left:2px;padding:0 4px;">+</button>` : ''}</span>`;
    }).join(' ');
    const persTags = h.personalities
      .map(p => `<span class="pers-tag ${persTagClass(p)}" style="cursor:help;" data-skill-tip="${(`【${p.name}】\n${p.desc || ''}`).replace(/"/g, '&quot;')}">${p.name}</span>`)
      .join('');
    const skTags = h.skills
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
              <span>${roleBadge}${h.name}</span>
              <button class="roster-rename-btn" data-hid="${h.id}" title="自由修改名字">✏️ 改名</button>
            </div>
            <div style="font-size:11px; color:#5a452e;">
              <span class="${h.potentialGrade.cls}" style="background:#242d25;padding:1px 5px;border-radius:3px;">${h.potentialGrade.label}</span>
              ｜ HP ${h.derived.max_hp} ｜ 速 ${h.derived.ctb_speed}
              ${(h.evUnspent || 0) > 0 ? `<b style="color:#8a4b08;"> ｜ ✨可配點 ${h.evUnspent}</b>` : ''}
            </div>
          </div>
        </div>
        <div class="roster-stat-line">${statLine}</div>
        <div class="tag-row">${persTags}</div>
        <div class="tag-row">${skTags}</div>
        ${warnLine}
        <div class="roster-actions">
          <button class="pixel-btn sm ${inSquad ? '' : 'gold'} btn-roster-toggle" data-hid="${h.id}" ${isDispatched || (!inSquad && playerSquad.length >= 5) ? 'disabled' : ''} title="${isDispatched ? '派遣駐守中，請至幽靈派遣視窗提前召回' : ''}">
            ${isDispatched ? '👻 派遣中' : (inSquad ? '移出主力' : '編入主力')}
          </button>
          ${!inSquad && !isDispatched ? `<button class="pixel-btn sm btn-reserve-toggle" data-hid="${h.id}" ${!inReserve && reserveSquad.length >= 2 ? 'disabled' : ''}>${inReserve ? '移出後備' : '🪑 編入後備'}</button>` : ''}
          <button class="pixel-btn sm btn-roster-equip" data-hid="${h.id}" ${isDispatched ? 'disabled' : ''}>🛡️ 裝備</button>
          <button class="pixel-btn sm btn-roster-build" data-hid="${h.id}" ${isDispatched ? 'disabled' : ''}>📚 技能/天賦</button>
          ${evAllocated > 0 && !isDispatched ? `<button class="pixel-btn sm btn-ev-respec" data-hid="${h.id}">↺ 洗點</button>` : ''}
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
    btn.addEventListener('click', () => openBuildModal(btn.dataset.hid));
  });

  grid.querySelectorAll('.btn-ev-plus').forEach(btn => {
    btn.addEventListener('click', () => {
      const h = guildRoster.find(x => x.id === btn.dataset.hid);
      if (h && allocateEvPoint(h, btn.dataset.stat)) {
        saveGameProgress();
        renderRosterModal();
        renderTown();
      }
    });
  });

  grid.querySelectorAll('.btn-ev-respec').forEach(btn => {
    btn.addEventListener('click', () => {
      const h = guildRoster.find(x => x.id === btn.dataset.hid);
      if (h && respecEvPoints(h)) {
        renderRosterModal();
        renderTown();
      }
    });
  });

  grid.querySelectorAll('.roster-rename-btn:not(.btn-ev-plus)').forEach(btn => {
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
      const g = applyGrowthPoints(h, 3, cap);
      if (g.capped) {
        document.getElementById('townBanner').textContent = `⚠️ ${h.name} 裸體總和已達目前已解鎖最高樓層上限（${cap}），無法繼續服用靈果，請將靈果留給隊內新人或等解鎖更深層！`;
        return;
      }
      guildVault.fruits--;
      const parts = Object.entries(g.auto).map(([k, v]) => `${k}+${v}`);
      if (g.ev > 0) parts.push(`自由點+${g.ev}`);
      h.hp = h.derived.max_hp;
      h.curMp = h.derived.max_mp;
      saveGameProgress();
      document.getElementById('townBanner').textContent = `🍎 ${h.name} 服下了【界門靈果】，獲得成長（${parts.join('、') || '已達潛力上限'}）！`;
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
      skills: h.skills,
    })),
  };
}

const GATE_CHAPTERS = [
  {
    area: 1,
    name: '第 1 關《幽暗森林》',
    desc: '邊境異界裂隙初現之地，野獸與異變魔物盤踞林間。共 4 節，每節 16 階。',
    cardImg: 'assets/bg/card_area1_forest.webp',
    overviewMapImg: 'assets/bg/map_area1_forest_overview.webp',
    open: true,
    sections: [
      { floor: 1, code: '1-1', name: '密林外圍', cap: 175, gear: 'T1', boss: '誓木狂犬', x: 16, y: 52, desc: '新手開荒起點，5 張多樣地形圖＋剪刀手主場。', playable: true },
      { floor: 2, code: '1-2', name: '密林入侵帶', cap: 182, gear: 'T2', boss: '豬公爵／巨浪巨熊', x: 38, y: 46, desc: '解鎖生物專屬異變、工地／暗巷／雙橋地形與五條狗／橘虎龍雙菁英主場。', playable: true },
      { floor: 3, code: '1-3', name: '深林秘境', cap: 189, gear: 'T2', boss: '待開放', x: 61, y: 48, desc: '迷霧古樹與石柱遺跡，後續版本開放。', playable: false },
      { floor: 4, code: '1-4', name: '森域核心・大區王', cap: 196, gear: 'T2', boss: '待開放', x: 85, y: 50, desc: '巨型枯木王座與裂隙深淵，後續版本開放。', playable: false },
    ],
  },
  { area: 2, name: '第 2 關《赤岩礦坑》', desc: '後續版本開放（解鎖 T3 鍛造與第 2 大區生態）。', open: false, sections: [] },
  { area: 3, name: '第 3 關《沉沒古城》', desc: '後續版本開放（解鎖 T4 鍛造）。', open: false, sections: [] },
  { area: 4, name: '第 4 關《永凍冰原》', desc: '後續版本開放（解鎖 T5 鍛造）。', open: false, sections: [] },
  { area: 5, name: '第 5 關《焦土荒漠》', desc: '後續版本開放（解鎖 T6 鍛造）。', open: false, sections: [] },
  { area: 6, name: '第 6 關《虛空尖塔》', desc: '後續版本開放（解鎖 T7 鍛造）。', open: false, sections: [] },
  { area: 7, name: '第 7 關《界門深淵》', desc: '終局大區，後續版本開放。', open: false, sections: [] },
];
let gateSelectedArea = 1;
let gateViewMode = 'chapters'; // 'chapters' | 'map'

function openGateSelectModal() {
  if (playerSquad.length !== 5) return;
  const maxFl = Math.max(guildVault.maxUnlockedFloor || 1, (guildVault.bossClears || 0) >= 1 ? 2 : 1);
  guildVault.maxUnlockedFloor = maxFl;
  if (selectedStartFloor > maxFl) selectedStartFloor = maxFl;
  gateViewMode = 'chapters';
  renderGateSelectModal();
  document.getElementById('gateSelectModal')?.classList.add('open');
}

function renderGateSelectModal() {
  const maxFl = guildVault.maxUnlockedFloor || 1;
  const chView = document.getElementById('gateChaptersView');
  const mapView = document.getElementById('gateOverworldView');
  const backBtn = document.getElementById('btnGateBackChapters');
  const titleEl = document.getElementById('gateModalTitle');

  if (gateViewMode === 'chapters') {
    chView.style.display = 'block';
    mapView.style.display = 'none';
    backBtn.style.display = 'none';
    titleEl.textContent = '🚪 踏入界門・選擇界門關卡';

    const grid = document.getElementById('gateChapterGrid');
    grid.innerHTML = GATE_CHAPTERS.map(ch => {
      const bgStyle = ch.cardImg
        ? `background:linear-gradient(180deg, rgba(16,12,10,0.12) 0%, rgba(16,12,10,0.88) 72%), url('${ch.cardImg}') center/cover no-repeat;`
        : 'background:linear-gradient(180deg, rgba(35,30,26,0.88), rgba(20,17,15,0.95));';
      const badge = ch.open
        ? `<span style="background:#2e6b34;color:#fff;font-size:11px;padding:2px 7px;border-radius:4px;">✅ 已推進至 ${ch.area}-${maxFl}</span>`
        : '<span style="background:#555;color:#ddd;font-size:11px;padding:2px 7px;border-radius:4px;">🔒 待開放</span>';
      return `
        <div class="gate-chapter-card" data-area="${ch.area}" style="${bgStyle} min-height:142px; border-radius:8px; border:2px solid ${ch.open ? '#cfa04c' : '#4a4035'}; padding:10px 12px; display:flex; flex-direction:column; justify-content:space-between; cursor:${ch.open ? 'pointer' : 'not-allowed'}; opacity:${ch.open ? 1 : 0.58}; box-shadow:0 4px 12px rgba(0,0,0,0.45);">
          <div style="display:flex; justify-content:flex-end;">${badge}</div>
          <div>
            <div style="font-weight:bold; font-size:15px; color:#fff2cf; text-shadow:0 1px 3px #000;">${ch.open ? '🌲 ' : '🔒 '}${ch.name}</div>
            <div style="font-size:11.5px; color:#e0d0b0; margin-top:3px; line-height:1.4; text-shadow:0 1px 2px #000;">${ch.desc}</div>
          </div>
        </div>
      `;
    }).join('');
    grid.querySelectorAll('.gate-chapter-card').forEach(el => {
      el.addEventListener('click', () => {
        const area = Number(el.dataset.area);
        const ch = GATE_CHAPTERS.find(c => c.area === area);
        if (!ch || !ch.open) return;
        gateSelectedArea = area;
        gateViewMode = 'map';
        renderGateSelectModal();
      });
    });
    return;
  }

  // View 2: Overworld Bird's-Eye Map with Interactive Section Pins
  const ch = GATE_CHAPTERS.find(c => c.area === gateSelectedArea) || GATE_CHAPTERS[0];
  chView.style.display = 'none';
  mapView.style.display = 'block';
  backBtn.style.display = 'inline-block';
  titleEl.textContent = `🗺️ ${ch.name}・鳥瞰大地圖（點選節次出征）`;
  document.getElementById('gateOverworldImg').src = ch.overviewMapImg || '';

  // Draw subtle dashed path connecting 1-1 -> 1-2 -> 1-3 -> 1-4
  const secs = ch.sections || [];
  const pts = secs.map(s => `${s.x},${s.y}`).join(' ');
  document.getElementById('gateOverworldSvg').innerHTML = pts
    ? `<polyline points="${pts}" fill="none" stroke="rgba(255,232,168,0.75)" stroke-width="0.65" stroke-dasharray="1.6 1.2" />`
    : '';

  const pinsEl = document.getElementById('gateOverworldPins');
  pinsEl.innerHTML = secs.map(sec => {
    const unlocked = sec.playable && sec.floor <= maxFl;
    const isSel = unlocked && selectedStartFloor === sec.floor;
    const bg = !sec.playable ? 'rgba(42,38,35,0.88)' : (isSel ? '#c98e1e' : (unlocked ? 'rgba(30,74,38,0.92)' : 'rgba(72,46,24,0.9)'));
    const border = isSel ? '#fff4b8' : (unlocked ? '#a8e09f' : '#8a7a68');
    return `
      <button class="gate-map-pin" data-floor="${sec.floor}" style="position:absolute; left:${sec.x}%; top:${sec.y}%; transform:translate(-50%,-50%); background:${bg}; color:#fff; border:2.5px solid ${border}; border-radius:20px; padding:5px 11px; font-size:12px; font-weight:bold; cursor:${unlocked ? 'pointer' : 'not-allowed'}; box-shadow:${isSel ? '0 0 0 4px rgba(255,214,102,0.45), 0 4px 12px rgba(0,0,0,0.7)' : '0 3px 10px rgba(0,0,0,0.65)'}; white-space:nowrap; transition:transform 0.12s;">
        ${unlocked ? (isSel ? '⚔️ ' : '📍 ') : '🔒 '}${sec.code} ${sec.name}
      </button>
    `;
  }).join('');

  pinsEl.querySelectorAll('.gate-map-pin').forEach(btn => {
    btn.addEventListener('click', () => {
      const fl = Number(btn.dataset.floor);
      const sec = secs.find(s => s.floor === fl);
      if (!sec || !sec.playable || fl > maxFl) return;
      selectedStartFloor = fl;
      renderGateSelectModal();
    });
  });

  const curSec = secs.find(s => s.floor === selectedStartFloor) || secs[0];
  document.getElementById('gateSelectedInfo').innerHTML = `
    <div style="font-weight:bold; font-size:14px; color:#ffd980;">${curSec.code} ${curSec.name}（裸體上限 ${curSec.cap}｜鍛造 ${curSec.gear}｜層主：${curSec.boss}）</div>
    <div style="font-size:12px; color:#dfd0b4; margin-top:3px;">${curSec.desc}（出戰編制：5 主力 ＋ ${reserveSquad.length} 後備）</div>
  `;
}

document.getElementById('btnTownEnterGate').addEventListener('click', () => {
  if (playerSquad.length === 5) openGateSelectModal();
});
document.getElementById('btnGateBackChapters')?.addEventListener('click', () => {
  gateViewMode = 'chapters';
  renderGateSelectModal();
});
document.getElementById('btnCloseGateSelect')?.addEventListener('click', () => {
  document.getElementById('gateSelectModal')?.classList.remove('open');
});
document.getElementById('btnConfirmEnterGate')?.addEventListener('click', () => {
  if (playerSquad.length !== 5) return;
  document.getElementById('gateSelectModal')?.classList.remove('open');
  saveGameProgress();
  startNewFloorRun(selectedStartFloor, false);
});
document.getElementById('btnResetSave').addEventListener('click', () => {
  if (window.confirm('確定要清除目前公會存檔，從富二代逃家序章重新開始嗎？')) {
    localStorage.removeItem(SAVE_KEY);
    localStorage.removeItem(ACTIVE_RUN_KEY);
    localStorage.removeItem(OPENING_TAVERN_KEY);
    window.location.reload();
  }
});
document.getElementById('btnTownRoster').addEventListener('click', openRosterModal);
  document.getElementById('btnCloseRoster').addEventListener('click', () => {
    document.getElementById('rosterModal').classList.remove('open');
    saveGameProgress();
    renderTown();
  });
document.getElementById('rosterSortKey')?.addEventListener('change', () => renderRosterModal());
document.getElementById('rosterSortDir')?.addEventListener('change', () => renderRosterModal());
document.getElementById('btnTownGambit').addEventListener('click', openGambitEditor);
document.getElementById('btnTownForge').addEventListener('click', openForgeModal);
document.getElementById('btnTownTavern').addEventListener('click', () => openTavern(true));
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
  document.getElementById('forgeMatInfo').textContent = `📦 界門材料：${guildVault.materials}`;
  document.getElementById('forgeInvCount').textContent = String(guildVault.inventory.length);
  const tierVal = Number(document.getElementById('forgeTierSel').value || 1);
  const tCfg = FORGE_TIERS.find(t => t.tier === tierVal) || FORGE_TIERS[0];
  document.getElementById('btnDoForge').disabled = guildVault.materials < tCfg.cost || getGuildRepLevel() < (tCfg.reqRepLv || 1);

  const listEl = document.getElementById('forgeInvList');
  if (guildVault.inventory.length === 0) {
    listEl.innerHTML = '<div style="font-size:12px; color:#6b5539; padding:8px;">倉庫尚無未裝備物品，消耗界門材料鍛造第一件神裝吧！</div>';
    return;
  }
  listEl.innerHTML = guildVault.inventory.map(eq => {
    const refund = eq.tier <= 0 || eq.isStarter ? 0 : Math.max(2, Math.round((FORGE_TIERS[eq.tier - 1]?.cost || 10) * 0.3));
    return `
      <div class="gear-card" style="border-left-color:${eq.tierColor};">
        <div>
          <div style="font-weight:bold;">${eq.name}</div>
          <div style="color:#5a452e; margin-top:2px;">${formatEquipSummary(eq)}</div>
        </div>
        <button class="pixel-btn sm btn-salvage-gear" data-eqid="${eq.id}">${refund > 0 ? `拆解 (+${refund})` : '丟棄 (0材)'}</button>
      </div>
    `;
  }).join('');


  listEl.querySelectorAll('.btn-salvage-gear').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = guildVault.inventory.findIndex(x => x.id === btn.dataset.eqid);
      if (idx === -1) return;
      const eq = guildVault.inventory[idx];
      const refund = eq.tier <= 0 || eq.isStarter ? 0 : Math.max(2, Math.round((FORGE_TIERS[eq.tier - 1]?.cost || 10) * 0.3));
      guildVault.inventory.splice(idx, 1);
      guildVault.materials += refund;
      saveGameProgress();
      renderForgeModal();
      renderTown();
    });
  });
}

document.getElementById('forgeSlotSel').addEventListener('change', updateForgeSubSelector);
document.getElementById('forgeTierSel').addEventListener('change', renderForgeModal);
document.getElementById('btnDoForge').addEventListener('click', () => {
  const slot = document.getElementById('forgeSlotSel').value;
  const sub = document.getElementById('forgeSubSel').value;
  const tier = Number(document.getElementById('forgeTierSel').value || 1);
  const tCfg = FORGE_TIERS.find(t => t.tier === tier) || FORGE_TIERS[0];
  if (guildVault.materials < tCfg.cost || getGuildRepLevel() < (tCfg.reqRepLv || 1)) return;

  guildVault.materials -= tCfg.cost;
  const item = forgeEquipment({
    slot,
    tier,
    weaponType: slot === 'weapon' ? sub : 'greatsword',
    armorClass: slot !== 'weapon' && slot !== 'accessory' ? sub : 'leather',
  });
  guildVault.inventory.unshift(item);
  saveGameProgress();

  const out = document.getElementById('forgeOutput');
  out.style.display = 'block';
  out.innerHTML = `✨ 鍛造完成！獲得 <b>${item.name}</b>：${formatEquipSummary(item)}`;
  renderForgeModal();
  renderTown();
});
document.getElementById('btnCloseForge').addEventListener('click', () => {
  document.getElementById('forgeModal').classList.remove('open');
  renderTown();
});

// ================= HERO 5-SLOT EQUIPMENT MODAL =================
function openEquipModal(heroId) {
  equipModalHeroId = heroId;
  renderEquipModal();
  document.getElementById('equipModal').classList.add('open');
}

function renderEquipModal() {
  const h = guildRoster.find(x => x.id === equipModalHeroId);
  if (!h) return;
  if (!h.equipment) h.equipment = { weapon: null, armor: null, helmet: null, boots: null, accessory: null };

  const naked = {};
  let nakedSum = 0;
  for (const k of STAT_KEYS) {
    naked[k] = (h.baseStats[k] || 0) + (h.evStats?.[k] || 0);
    nakedSum += naked[k];
  }

  document.getElementById('equipModalTitle').textContent = `🛡️ ${h.name}・5 部位裝備配置（裸體總和 ${nakedSum}）`;
  const skTags = h.skills.map(s => `<span class="skill-tag" data-skill-tip="${formatSkillTooltip(s).replace(/"/g, '&quot;')}">${s.name}</span>`).join(' ');

  const slotsHtml = EQUIP_SLOTS.map(sl => {
    const cur = h.equipment[sl.id];
    const compatInv = guildVault.inventory.filter(eq => eq.slot === sl.id);
    const selectHtml = compatInv.length > 0
      ? `<select class="pixel-select eq-pick-sel" data-slot="${sl.id}" style="background:#f8f2e4;color:#2b2118;border-color:#9c7d54;font-size:12px;">
           <option value="">-- 從倉庫換裝 (${compatInv.length}件) --</option>
           ${compatInv.map(eq => {
             const req = getEquipReqNakedSum(eq);
             const locked = req > nakedSum;
             return `<option value="${eq.id}" ${locked ? 'disabled' : ''}>${locked ? `🔒[裸體${nakedSum}/${req}] ` : ''}${eq.name} [${formatEquipSummary(eq, naked)}]</option>`;
           }).join('')}
         </select>`
      : `<span style="font-size:11px; color:#7a654a;">倉庫無此部位裝備</span>`;

    return `
      <div class="equip-slot-row">
        <div style="flex:1; min-width:220px;">
          <b>${sl.label}</b>：${cur ? `<span style="color:#5c3a16;font-weight:bold;">${cur.name}</span>` : '<span style="color:#7a654a;">未裝備</span>'}
          <div style="font-size:11px; color:#5a452e; margin-top:2px;">${cur ? formatEquipSummary(cur, naked) : '—'}</div>
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          ${selectHtml}
          ${cur ? `<button class="pixel-btn sm btn-unequip-slot" data-slot="${sl.id}">卸下</button>` : ''}
        </div>
      </div>
    `;
  }).join('');


  const bodyEl = document.getElementById('equipBody');
  bodyEl.innerHTML = `
    <div class="equip-hero-top">
      <img src="${h.sprite}" alt="${h.name}" />
      <div style="flex:1; font-size:12px; line-height:1.6;">
        <b style="font-size:15px;">${h.name}</b> ｜ HP ${h.derived.max_hp} ｜ 物攻 ${h.derived.phys_atk} / 魔攻 ${h.derived.mag_atk} ｜ 物防 ${h.derived.phys_def} / 魔防 ${h.derived.mag_def} ｜ 速度 ${h.derived.ctb_speed}<br/>
        <div style="margin-top:4px; display:flex; flex-wrap:wrap; gap:4px; align-items:center;">當前武器對應技能：${skTags}</div>
      </div>
    </div>
    <div class="equip-slots-list">${slotsHtml}</div>
  `;

  bodyEl.querySelectorAll('.eq-pick-sel').forEach(sel => {
    sel.addEventListener('change', () => {
      const slot = sel.dataset.slot;
      const eqId = sel.value;
      if (!eqId) return;
      const idx = guildVault.inventory.findIndex(x => x.id === eqId);
      if (idx === -1) return;
      const reqSum = getEquipReqNakedSum(guildVault.inventory[idx]);
      if (reqSum > nakedSum) {
        window.alert(`🔒 ${h.name} 裸體總和（${nakedSum}）未達此裝備穿戴需求（需 ≥ ${reqSum}）！`);
        sel.value = '';
        return;
      }
      const [picked] = guildVault.inventory.splice(idx, 1);
      if (h.equipment[slot]) guildVault.inventory.unshift(h.equipment[slot]);
      h.equipment[slot] = picked;
      refreshHeroStats(h, slot === 'weapon');
      saveGameProgress();
      renderEquipModal();
      renderRosterModal();
      renderTown();
    });
  });

  bodyEl.querySelectorAll('.btn-unequip-slot').forEach(btn => {
    btn.addEventListener('click', () => {
      const slot = btn.dataset.slot;
      if (!h.equipment[slot]) return;
      guildVault.inventory.unshift(h.equipment[slot]);
      h.equipment[slot] = null;
      refreshHeroStats(h, slot === 'weapon');
      saveGameProgress();
      renderEquipModal();
      renderRosterModal();
      renderTown();
    });
  });

  bodyEl.querySelectorAll('.btn-br-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const skid = btn.dataset.skid;
      const brid = btn.dataset.brid;
      const sk = availSkills.find(s => s.id === skid);
      const br = sk?.branches?.find(b => b.id === brid);
      if (!sk || !br) return;
      if (!h.skillBranches) h.skillBranches = {};
      const list = h.skillBranches[skid] || [];
      if (list.includes(brid)) {
        h.skillBranches[skid] = list.filter(x => x !== brid);
      } else {
        // Max 2 branches per skill, max 1 質變 (2-pt), total <= 3 pts
        const curObjs = list.map(id => sk.branches.find(b => b.id === id)).filter(Boolean);
        const curPts = curObjs.reduce((s, o) => s + o.cost, 0);
        const hasCore = curObjs.some(o => o.kind === '質變');
        if (list.length >= 2 || (br.kind === '質變' && hasCore) || (curPts + br.cost > 3)) {
          window.alert('每招最多選 2 個分支（質變限 1 個、總點數上限 3 點），請先取消其他分支！');
          return;
        }
        h.skillBranches[skid] = [...list, brid];
      }
      saveGameProgress();
      renderBuildModal();
    });
  });

  bindSkillTooltips(bodyEl);
}

document.getElementById('btnCloseEquip').addEventListener('click', () => {
  document.getElementById('equipModal').classList.remove('open');
  renderRosterModal();
  renderTown();
});

// ================= HERO SKILLBOOK & 21 CORE KEYSTONES MODAL (v0.3) =================
function openBuildModal(heroId) {
  buildModalHeroId = heroId;
  renderBuildModal();
  document.getElementById('buildModal').classList.add('open');
}

function renderBuildModal() {
  const h = guildRoster.find(x => x.id === buildModalHeroId);
  if (!h) return;
  if (!Array.isArray(h.keystones)) h.keystones = [];

  const naked = {};
  for (const k of STAT_KEYS) naked[k] = (h.baseStats[k] || 0) + (h.evStats?.[k] || 0);
  const nakedSum = getHeroNakedSum(h);
  const maxKs = getUnlockedKeystoneSlots(h);
  const surfacedKs = getSurfacedKeystones(h);
  const wt = h.equipment?.weapon?.weaponType || h.appearance?.weaponType || 'greatsword';
  const availSkills = getAvailableWeaponSkills(naked, wt);
  const availIds = new Set(availSkills.map(s => s.id));
  // Ensure equipped dormant skills (e.g. after weapon swap) stay visible at top so player can unequip them!
  const dormantEquipped = (h.skills || []).filter(s => !availIds.has(s.id));
  const allModalSkills = [...dormantEquipped, ...availSkills];
  const maxWeight = getMaxSkillWeight(h);
  const calcBranchCost = (sk) => {
    const chosen = (h.skillBranches && h.skillBranches[sk.id]) || [];
    return chosen.reduce((acc, bid) => {
      const bObj = (sk.branches || []).find(b => b.id === bid);
      return acc + (bObj ? (bObj.cost || 1) : 0);
    }, 0);
  };
  const usedWeight = (h.skills || []).reduce((s, sk) => s + (sk.weight || 4) + calcBranchCost(sk), 0);

  document.getElementById('buildModalTitle').textContent = `📚 ${h.name}・技能書與核心天賦盤`;

  const milestonesHtml = MILESTONE_THRESHOLDS.map((t, i) =>
    `<span style="padding:2px 7px;border-radius:3px;background:${nakedSum >= t ? '#4f8c4a' : '#b59d78'};color:#fff;font-size:11px;">槽位 ${i + 1}（裸體 ${t}）${nakedSum >= t ? '✅' : '🔒'}</span>`
  ).join(' ');

  const ksHtml = surfacedKs.map(ks => {
    const active = h.keystones.includes(ks.id);
    const req = checkKeystoneRequirement(h, ks);
    const disabled = (!active && (h.keystones.length >= maxKs || !req.met)) ? 'disabled' : '';
    return `
      <div class="equip-slot-row" style="${active ? 'border-color:#4f8c4a;background:#e4ebd9;' : (!req.met ? 'opacity:0.65;' : '')}">
        <div style="flex:1;">
          <b>✨ ${ks.name}</b> <span style="font-size:11px;color:${req.met ? '#2d6a2e' : '#8a4b08'};">【${req.met ? '✅' : '🔒'} ${req.text}】</span>
          <div style="font-size:11px;color:#4a3a26;margin-top:2px;">${ks.desc}</div>
        </div>
        <button class="pixel-btn sm ${active ? '' : 'gold'} btn-ks-toggle" data-ksid="${ks.id}" ${disabled}>
          ${active ? '已裝備（點此卸下）' : req.met ? '裝備核心天賦' : '未達門檻'}
        </button>
      </div>
    `;
  }).join('');


  const equippedSkillIds = new Set((h.skills || []).map(s => s.id));
  if (!h.skillBranches) h.skillBranches = {};
  const renderSkillItemsHtml = () => {
    const q = (buildSkillQuery || '').trim().toLowerCase();
    const filtered = allModalSkills.filter(sk => {
      const active = equippedSkillIds.has(sk.id);
      if (buildSkillCat === 'equipped' && !active) return false;
      if (buildSkillCat === 'attack_skill' && sk.kind !== 'attack_skill') return false;
      if (buildSkillCat === 'offensive_spell' && sk.kind !== 'offensive_spell') return false;
      if (buildSkillCat === 'utility' && sk.kind !== 'utility_spell' && sk.kind !== 'utility_skill') return false;
      if (q) {
        const hay = `${sk.name || ''} ${sk.route || ''} ${sk.category || ''} ${sk.shortDesc || ''} ${sk.desc || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const sorted = [...filtered].sort((a, b) => {
      const ea = equippedSkillIds.has(a.id) ? 0 : 1;
      const eb = equippedSkillIds.has(b.id) ? 0 : 1;
      if (ea !== eb) return ea - eb; // Equipped skills ALWAYS pinned to top!
      if (buildSkillSort === 'weight_desc') return (b.weight || 4) - (a.weight || 4);
      if (buildSkillSort === 'weight_asc') return (a.weight || 4) - (b.weight || 4);
      if (buildSkillSort === 'ap_asc') return (a.ap || 1) - (b.ap || 1);
      if (buildSkillSort === 'mult_desc') return (b.mult || 0) - (a.mult || 0);
      return 0;
    });
    if (sorted.length === 0) {
      return '<div style="padding:12px;text-align:center;color:#7a654a;font-size:12px;">沒有符合篩選條件的招式</div>';
    }
    return sorted.map(sk => {
      const active = equippedSkillIds.has(sk.id);
      const w = sk.weight || 4;
      const overWeight = !active && (usedWeight + w > maxWeight || h.skills.length >= 5);
      const tip = formatSkillTooltip(sk).replace(/"/g, '&quot;');
      const chosenBrs = h.skillBranches[sk.id] || [];
      const branchHtml = Array.isArray(sk.branches) && sk.branches.length > 0
        ? `<div style="width:100%; margin-top:5px; padding-top:5px; border-top:1px dashed #b59d78; display:flex; flex-wrap:wrap; gap:5px; align-items:center;">
            <span style="font-size:11px; color:#6b5539;">${active ? '分支（點擊切換）：' : '可選分支（裝配後啟用）：'}</span>
            ${sk.branches.map(br => {
              const picked = active && chosenBrs.includes(br.id);
              const isMorph = br.kind === '質變';
              const brTip = `[${br.kind}｜${br.cost}點] ${br.name}\n${br.desc}`.replace(/"/g, '&quot;');
              const st = picked
                ? 'background:#4f8c4a;color:#fff;border-color:#2d5a29;'
                : isMorph
                  ? 'background:#f0e4fa;color:#4a236b;border-color:#9b6bc7;'
                  : 'background:#f4ebd8;color:#3d2d1d;';
              const cantAfford = active && !picked && (usedWeight + (br.cost || 1) > maxWeight);
              return `<button class="pixel-btn sm btn-br-toggle" data-skid="${sk.id}" data-brid="${br.id}" data-skill-tip="${brTip}" style="${st}" ${(!active || cantAfford) ? 'disabled' : ''}>${picked ? '✓ ' : ''}[${br.kind}｜${br.cost}點] ${br.name}</button>`;
            }).join('')}
          </div>`
        : '';
      const isDormant = active && !isSkillUsableWithWeapon(sk, wt);
      const wpRuleTag = sk.weaponRuleLabel
        ? `<span style="background:${isDormant ? '#a82323' : '#e7dcc6'};color:${isDormant ? '#fff' : '#5c3a16'};border:1px solid ${isDormant ? '#751515' : '#bfa67e'};font-size:10px;padding:1px 5px;border-radius:3px;margin-right:4px;font-weight:bold;">${sk.weaponRuleLabel}</span>`
        : '<span style="background:#e7dcc6;color:#5c3a16;border:1px solid #bfa67e;font-size:10px;padding:1px 5px;border-radius:3px;margin-right:4px;">不限武器</span>';
      const eqBadge = isDormant
        ? '<span style="background:#a82323;color:#fff;font-size:10px;padding:1px 5px;border-radius:3px;margin-right:4px;">⚠️武器不符・休眠</span>'
        : (active ? '<span style="background:#2e6b34;color:#fff;font-size:10px;padding:1px 5px;border-radius:3px;margin-right:4px;">✓已裝配</span>' : '');
      return `
        <div class="equip-slot-row" style="${isDormant ? 'border-color:#c93838;background:#fce8e8;' : (active ? 'border-color:#4f8c4a;background:#e4ebd9;' : '')}">
          <div style="flex:1;" data-skill-tip="${tip}">
            ${eqBadge}${wpRuleTag}<b>【${sk.name}】</b> <span style="font-size:11px;color:#6b5539;">[${sk.route || '通用'}] 配重 ${w} ｜ ${sk.ap} AP${sk.mp ? ` / ${sk.mp} MP` : ''}${sk.cd ? ` / CD ${sk.cd}` : ''} ｜ ${sk.range ? `射程 ${sk.range}` : '自身'}</span>
            <div style="font-size:11px;color:#4a3a26;margin-top:2px;">${sk.shortDesc || sk.desc}</div>
          </div>
          <button class="pixel-btn sm ${active ? '' : 'gold'} btn-sk-toggle" data-skid="${sk.id}" ${overWeight ? 'disabled' : ''}>
            ${isDormant ? '卸下休眠技' : (active ? '已裝配（卸下）' : '裝配招式')}
          </button>
          ${branchHtml}
        </div>
      `;
    }).join('');
  };

  const bodyEl = document.getElementById('buildBody');
  bodyEl.innerHTML = `
    <div style="margin-bottom:10px; display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:12px;">
      <b>裸體素質總和：${nakedSum}</b> ｜ ${milestonesHtml} ｜ 已裝天賦 <b>${h.keystones.length} / ${maxKs}</b>
    </div>
    <div style="font-size:13px; font-weight:bold; color:#5c3a16; margin-bottom:6px;">✨ 依你的前三高素質浮現之核心天賦（免費切換）：</div>
    <div class="equip-slots-list" style="margin-bottom:14px; max-height:24vh; overflow-y:auto;">${ksHtml}</div>
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
      <div style="font-size:13px; font-weight:bold; color:#5c3a16;">
        📚 當前武器相容技能書（已裝 ${h.skills.length} / 5 招 ｜ 配重 ${usedWeight} / ${maxWeight}）：
      </div>
      <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
        <select id="buildSkillCatSel" class="pixel-select" style="background:#f8f2e4;color:#2b2118;border-color:#9c7d54;font-size:11.5px;padding:2px 6px;">
          <option value="all" ${buildSkillCat === 'all' ? 'selected' : ''}>全部分類</option>
          <option value="equipped" ${buildSkillCat === 'equipped' ? 'selected' : ''}>只看已裝配</option>
          <option value="attack_skill" ${buildSkillCat === 'attack_skill' ? 'selected' : ''}>⚔️ 武器戰技</option>
          <option value="offensive_spell" ${buildSkillCat === 'offensive_spell' ? 'selected' : ''}>🔮 攻擊法術</option>
          <option value="utility" ${buildSkillCat === 'utility' ? 'selected' : ''}>✨ 輔助／態勢</option>
        </select>
        <select id="buildSkillSortSel" class="pixel-select" style="background:#f8f2e4;color:#2b2118;border-color:#9c7d54;font-size:11.5px;padding:2px 6px;">
          <option value="default" ${buildSkillSort === 'default' ? 'selected' : ''}>預設排序</option>
          <option value="weight_desc" ${buildSkillSort === 'weight_desc' ? 'selected' : ''}>配重高→低</option>
          <option value="weight_asc" ${buildSkillSort === 'weight_asc' ? 'selected' : ''}>配重低→高</option>
          <option value="ap_asc" ${buildSkillSort === 'ap_asc' ? 'selected' : ''}>AP 消耗低→高</option>
          <option value="mult_desc" ${buildSkillSort === 'mult_desc' ? 'selected' : ''}>傷害倍率高→低</option>
        </select>
        <input id="buildSkillSearch" type="text" value="${buildSkillQuery.replace(/"/g, '&quot;')}" placeholder="🔍 搜招式／關鍵字..." style="width:130px;padding:3px 7px;font-size:11.5px;border:1.5px solid #9c7d54;border-radius:4px;background:#fffaf0;color:#2b2118;" />
      </div>
    </div>
    <div id="buildSkillList" class="equip-slots-list" style="max-height:28vh; overflow-y:auto;">${renderSkillItemsHtml()}</div>
  `;

  const bindSkillListEvents = () => {
    const listEl = document.getElementById('buildSkillList');
    if (!listEl) return;
    listEl.querySelectorAll('.btn-sk-toggle').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.skid;
        if (h.skills.some(s => s.id === id)) {
          if (h.skills.length <= 1) return;
          h.skills = h.skills.filter(s => s.id !== id);
        } else {
          const picked = availSkills.find(s => s.id === id);
          if (!picked) return;
          h.skills.push(picked);
        }
        h.gambits = buildDefaultGambits(h.skills);
        saveGameProgress();
        renderBuildModal();
        renderRosterModal();
        renderTown();
      });
    });
    listEl.querySelectorAll('.btn-br-toggle').forEach(btn => {
      btn.addEventListener('click', () => {
        const skid = btn.dataset.skid;
        const brid = btn.dataset.brid;
        const sk = availSkills.find(s => s.id === skid);
        const br = sk?.branches?.find(b => b.id === brid);
        if (!sk || !br) return;
        if (!h.skillBranches) h.skillBranches = {};
        const list = h.skillBranches[skid] || [];
        if (list.includes(brid)) {
          h.skillBranches[skid] = list.filter(x => x !== brid);
        } else {
          const curObjs = list.map(id => sk.branches.find(b => b.id === id)).filter(Boolean);
          const curPts = curObjs.reduce((s, o) => s + o.cost, 0);
          const hasCore = curObjs.some(o => o.kind === '質變');
          if (list.length >= 2 || (br.kind === '質變' && hasCore) || (curPts + br.cost > 3)) {
            window.alert('每招最多選 2 個分支（質變限 1 個、總點數上限 3 點），請先取消其他分支！');
            return;
          }
          if (usedWeight + br.cost > maxWeight) {
            window.alert(`總出戰配重不足（目前 ${usedWeight} / ${maxWeight}，此分支需 +${br.cost} 點）！`);
            return;
          }
          h.skillBranches[skid] = [...list, brid];
        }
        saveGameProgress();
        renderBuildModal();
      });
    });
    bindSkillTooltips(listEl);
  };

  document.getElementById('buildSkillCatSel')?.addEventListener('change', e => {
    buildSkillCat = e.target.value;
    document.getElementById('buildSkillList').innerHTML = renderSkillItemsHtml();
    bindSkillListEvents();
  });
  document.getElementById('buildSkillSortSel')?.addEventListener('change', e => {
    buildSkillSort = e.target.value;
    document.getElementById('buildSkillList').innerHTML = renderSkillItemsHtml();
    bindSkillListEvents();
  });
  document.getElementById('buildSkillSearch')?.addEventListener('input', e => {
    buildSkillQuery = e.target.value;
    document.getElementById('buildSkillList').innerHTML = renderSkillItemsHtml();
    bindSkillListEvents();
  });

  bodyEl.querySelectorAll('.btn-ks-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.ksid;
      if (h.keystones.includes(id)) {
        h.keystones = h.keystones.filter(x => x !== id);
      } else if (h.keystones.length < maxKs) {
        h.keystones.push(id);
      }
      saveGameProgress();
      renderBuildModal();
    });
  });

  bindSkillListEvents();
  bindSkillTooltips(bodyEl);
}

document.getElementById('btnCloseBuild').addEventListener('click', () => {
  document.getElementById('buildModal').classList.remove('open');
  renderRosterModal();
  renderTown();
});

// ================= SCENE 3: HORIZONTAL 16-STAGE TOWER MAP =================
function pickTerrainTplForNode(floor, col) {
  const pool = floor === 2 ? F2_TERRAIN_ENCOUNTERS : F1_TERRAIN_ENCOUNTERS;
  const band = col < 5 ? pool.filter(t => t.stageBand === 'early') : pool;
  const list = band.length > 0 ? band : pool;
  return list[Math.floor(Math.random() * list.length)];
}

function buildFloor1Graph(floorNum = 1) {
  // 16 columns (index 0..15 => stage 1..16):
  // 1-5 opening, 5-6 Campfire #1, 7-10 mid counterplay, 10-11 Campfire #2, 12-14 pre-boss, 15 Safe Camp, 16 Boss
  const cols = [];
  const laneYs = [96, 205, 314];
  const colSpacing = 64;
  const startX = 36;

  for (let c = 0; c < 16; c++) {
    const x = startX + c * colSpacing;
    if (c === 14) {
      // Stage 15: Fixed Safe Rest Tent
      cols.push([{ id: 'n_14_1', col: 14, lane: 1, x, y: laneYs[1], type: 'safe_camp', label: '安全休息處', icon: '⛺', next: ['n_15_1'] }]);
      continue;
    }
    if (c === 15) {
      // Stage 16: Floor Boss
      const bossLbl = currentFloorBoss?.label || '誓木狂犬';
      cols.push([{ id: 'n_15_1', col: 15, lane: 1, x, y: laneYs[1], type: 'boss', label: bossLbl, icon: '👑', next: [] }]);
      continue;
    }

    const colNodes = [];
    // Guarantee ~2 mid-run campfires: Campfire #1 at col 4..5, Campfire #2 at col 9..10
    const camp1Lane = (c === 4) ? Math.floor(Math.random() * 3) : -1;
    const camp2Lane = (c === 9) ? Math.floor(Math.random() * 3) : -1;

    for (let lane = 0; lane < 3; lane++) {
      let type = 'battle';
      if (c === 0) {
        type = 'battle';
      } else if (lane === camp1Lane || lane === camp2Lane) {
        type = 'campfire';
      } else if (c <= 3) {
        type = Math.random() < 0.62 ? 'battle' : 'event';
      } else if (c === 4 || c === 5 || c === 9 || c === 10) {
        const r = Math.random();
        if (r < 0.45) type = 'battle';
        else if (r < 0.78) type = 'event';
        else if (r < 0.90) type = 'elite';
        else type = 'campfire';
      } else {
        // Mid counterplay (c=6..8) & Pre-boss gatekeeper (c=11..13): zero campfire right before Stage 15
        const r = Math.random();
        if (r < 0.44) type = 'battle';
        else if (r < 0.72) type = 'event';
        else type = 'elite';
      }

      let preMapId = null;
      const label = { battle: '魔物', elite: '菁英', event: '事件', campfire: '休息處' }[type];
      const icon = { battle: '⚔️', elite: '💀', event: '❓', campfire: '⛺' }[type];
      if (type === 'battle') {
        const tpl = pickTerrainTplForNode(floorNum, c);
        preMapId = tpl.mapId;
      } else if (type === 'elite') {
        const eTpl = floorNum === 2
          ? F2_ELITE_ENCOUNTERS[Math.floor(Math.random() * F2_ELITE_ENCOUNTERS.length)]
          : ELITE_ENCOUNTER;
        preMapId = eTpl.mapId;
      }

      colNodes.push({
        id: `n_${c}_${lane}`,
        col: c,
        lane,
        x,
        y: laneYs[lane] + (Math.random() * 14 - 7),
        type,
        icon,
        label,
        preMapId,
        next: [],
      });
    }
    cols.push(colNodes);
  }

  // Wire branching paths cleanly from col c -> col c+1
  for (let c = 0; c < 14; c++) {
    const cur = cols[c];
    const nxt = cols[c + 1];
    if (c === 13) {
      for (const n of cur) n.next = ['n_14_1'];
      continue;
    }
    for (const n of cur) {
      n.next.push(nxt[n.lane].id);
      if (n.lane > 0 && Math.random() < 0.45) n.next.push(nxt[n.lane - 1].id);
      if (n.lane < 2 && Math.random() < 0.45) n.next.push(nxt[n.lane + 1].id);
    }
  }

  // Enforce zero consecutive Rest Sites (⛺->⛺) and zero consecutive Elites (💀->💀)
  const nodeById = new Map();
  for (const col of cols) for (const n of col) nodeById.set(n.id, n);
  for (let c = 0; c < 14; c++) {
    for (const n of cols[c]) {
      if (n.type !== 'campfire' && n.type !== 'elite') continue;
      for (const nxtId of n.next) {
        const dst = nodeById.get(nxtId);
        if (!dst) continue;
        const clashRest = n.type === 'campfire' && (dst.type === 'campfire' || dst.type === 'safe_camp');
        const clashElite = n.type === 'elite' && dst.type === 'elite';
        if (clashRest || clashElite) {
          if (dst.type === 'safe_camp') {
            n.type = 'event'; n.icon = '❓'; n.label = '事件'; n.preMapId = null;
          } else {
            if (Math.random() < 0.55) {
              const tpl = pickTerrainTplForNode(floorNum, dst.col);
              dst.type = 'battle'; dst.icon = '⚔️'; dst.label = '魔物'; dst.preMapId = tpl.mapId;
            } else {
              dst.type = 'event'; dst.icon = '❓'; dst.label = '事件'; dst.preMapId = null;
            }
          }
        }
      }
    }
  }

  return cols;
}

function startNewFloorRun(floorNum = 1, keepBag = false) {
  currentFloor = floorNum;
  currentFloorBoss = floorNum === 2
    ? F2_BOSS_ENCOUNTERS[Math.floor(Math.random() * F2_BOSS_ENCOUNTERS.length)]
    : { id: 'boss_oathwood_mad_dog', label: '誓木狂犬', ...BOSS_ENCOUNTER };
  towerGraph = buildFloor1Graph(floorNum);
  if (towerGraph[15] && towerGraph[15][0]) {
    towerGraph[15][0].label = currentFloorBoss.label;
  }
  currentNodeId = null;
  visitedNodeIds = new Set();
  usedEventIds = new Set();
  showedFirstPrepPrompt = false;
  if (!keepBag) {
    runBag = {
      materials: 0,
      fruits: 0,
      catalysts: 0,
      materialBonusPct: floorNum >= 2 ? 35 : 0,
      freeNextJump: false,
      skipNextPveBattle: false,
      satchel: {
        decoy_dummy: 1,
        toxic_vine_trap: 0,
        insight_eye: 0,
        construction_bomb: 0,
      },
      nextBattleFirstStrike: false,
      nextBattleAmbushPenalty: false,
      nextBattleEnemyRootPoison: false,
      nextBattleBleedTurns: 0,
      nextBattlePoisonStacks: 0,
      nextBattleAllyVulnerable: 0,
      nextBattleFullScout: false,
      frogKingRevenge: false,
      nextBattleConstructionBomb: false,
      nextCampfireSafe: false,
    };
  } else {
    runBag.materialBonusPct = Math.max(runBag.materialBonusPct || 0, floorNum >= 2 ? 35 : 0);
    runBag.uploadedGhostThisRun = false;
  }
  selectedSwapReserveId = null;
  for (const h of [...playerSquad, ...reserveSquad]) {
    if (!keepBag) {
      h.hp = h.derived.max_hp;
      h.curMp = h.derived.max_mp;
      h.wasReserveLastBattle = false;
    } else {
      h.hp = Math.min(h.derived.max_hp, h.hp + Math.round(h.derived.max_hp * 0.30));
      h.curMp = Math.min(h.derived.max_mp, h.curMp + Math.round(h.derived.max_mp * 0.40));
    }
  }
  showScene('map');
  renderTowerMap();
}

function getAvailableNodeIds() {
  if (!currentNodeId) {
    return new Set(towerGraph[0].map(n => n.id));
  }
  const cur = getNodeById(currentNodeId);
  if (!cur) return new Set();
  // Scissor-Hand secret shortcut: unlock ALL nodes in the next column!
  if (runBag.freeNextJump && towerGraph[cur.col + 1]) {
    return new Set(towerGraph[cur.col + 1].map(n => n.id));
  }
  return new Set(cur.next);
}

function getNodeById(id) {
  for (const col of towerGraph) {
    const f = col.find(n => n.id === id);
    if (f) return f;
  }
  return null;
}

function renderTowerMap() {
  saveActiveTowerRun();
  const avail = getAvailableNodeIds();
  const curNode = currentNodeId ? getNodeById(currentNodeId) : null;
  const stepNum = curNode ? curNode.col + 1 : 0;

  const floorTag = currentFloor === 2 ? '第 2 層《密林入侵帶》・' : '第 1 層《密林外圍》・';
  document.getElementById('mapStepBadge').textContent = `${floorTag}第 ${stepNum} / 16 階`;
  const mapVp = document.querySelector('.map-viewport');
  if (mapVp) mapVp.classList.toggle('floor-2', currentFloor === 2);
  document.getElementById('bagMatBadge').textContent = `📦 界門材料：${runBag.materials}`;
  const fruitEl = document.getElementById('bagFruitBadge');
  fruitEl.style.display = runBag.fruits > 0 ? 'inline-block' : 'none';
  fruitEl.textContent = `🍎 界門靈果：${runBag.fruits}`;

  const buffs = [];
  if (runBag.freeNextJump) buffs.push('✂️ 秘徑暢通（下階任選）');
  if (runBag.skipNextPveBattle) buffs.push('🪆 假人誘餌已備妥');
  if (runBag.nextBattleFirstStrike) buffs.push('⚡ 下戰先手');
  if (runBag.nextBattleEnemyRootPoison) buffs.push('🌿 毒藤埋伏');
  if (runBag.nextBattleBleedTurns > 0) buffs.push('🩸 流血負傷');
  if (runBag.nextBattlePoisonStacks > 0) buffs.push('☠️ 餘毒未清');
  if (runBag.nextBattleFullScout) buffs.push('👁️ 洞察之眼就緒');
  if (runBag.nextBattleConstructionBomb) buffs.push('🧨 爆破包就緒');
  const buffEl = document.getElementById('bagBuffBadge');
  buffEl.style.display = buffs.length > 0 ? 'inline-block' : 'none';
  buffEl.textContent = buffs.join(' ｜ ');

  // Draw SVG edges (plus glowing golden shortcut lines when freeNextJump is active)
  const svg = document.getElementById('towerMapSvg');
  let linesHtml = '';
  const drawnEdges = new Set();
  for (const col of towerGraph) {
    for (const n of col) {
      for (const tid of n.next) {
        const tn = getNodeById(tid);
        if (!tn) continue;
        drawnEdges.add(`${n.id}->${tid}`);
        const isActiveEdge = n.id === currentNodeId && avail.has(tid);
        const isDoneEdge = visitedNodeIds.has(n.id) && visitedNodeIds.has(tid);
        const stroke = isActiveEdge ? '#e6b85c' : isDoneEdge ? '#62b36a' : '#3a4a3c';
        const width = isActiveEdge ? 3.5 : isDoneEdge ? 2.5 : 2;
        const dash = isActiveEdge ? '6,4' : 'none';
        linesHtml += `<line x1="${n.x}" y1="${n.y}" x2="${tn.x}" y2="${tn.y}" stroke="${stroke}" stroke-width="${width}" stroke-dasharray="${dash}" />`;
      }
    }
  }
  if (runBag.freeNextJump && curNode && towerGraph[curNode.col + 1]) {
    for (const tn of towerGraph[curNode.col + 1]) {
      if (drawnEdges.has(`${curNode.id}->${tn.id}`)) continue;
      linesHtml += `<line x1="${curNode.x}" y1="${curNode.y}" x2="${tn.x}" y2="${tn.y}" stroke="#ffd666" stroke-width="3.5" stroke-dasharray="6,4" />`;
    }
  }
  svg.innerHTML = linesHtml;

  // Draw column headers + node buttons
  const nodesWrap = document.getElementById('towerMapNodes');
  let html = '';
  for (let c = 0; c < towerGraph.length; c++) {
    const col = towerGraph[c];
    html += `<div class="stage-col-label" style="left:${col[0].x}px;">第 ${c + 1} 階</div>`;
    for (const n of col) {
      const isAvail = avail.has(n.id);
      const isVisited = visitedNodeIds.has(n.id);
      const isCurrent = n.id === currentNodeId;
      const cls = [
        'map-node',
        n.type === 'boss' ? 'boss' : '',
        n.type === 'safe_camp' ? 'safe' : '',
        isCurrent ? 'current' : isVisited ? 'visited' : isAvail ? 'available' : 'locked',
      ].filter(Boolean).join(' ');
      html += `
        <button class="${cls}" data-nid="${n.id}" style="left:${n.x}px; top:${n.y}px;" ${isAvail ? '' : 'disabled'}>
          <span>${isVisited && !isCurrent ? '✓' : n.icon}</span>
          <span class="node-sub">${n.label}</span>
        </button>
      `;
    }
  }
  nodesWrap.innerHTML = html;

  nodesWrap.querySelectorAll('.map-node.available').forEach(btn => {
    btn.addEventListener('click', () => enterTowerNode(btn.dataset.nid));
  });

  // Squad HP/MP strip (5 Starters + up to 2 Reserves with one-click 7-pick-5 swap)
  const stripEl = document.getElementById('mapSquadStrip');
  const starterHtml = playerSquad.map(h => {
    const hpPct = Math.round((h.hp / h.derived.max_hp) * 100);
    const mpPct = Math.round((h.curMp / h.derived.max_mp) * 100);
    const swapTargetStyle = selectedSwapReserveId ? 'cursor:pointer; outline:2px dashed #ffd666;' : '';
    return `
      <div class="strip-hero strip-starter" data-hid="${h.id}" style="${swapTargetStyle}" title="${selectedSwapReserveId ? '點擊將選取之後備與此主力互換' : '主力出戰成員'}">
        <img src="${h.sprite}" alt="${h.name}" />
        <div>
          <div style="font-weight:bold;">${h.name} <span style="color:#9eb09b;font-weight:normal;">${h.hp}/${h.derived.max_hp}</span></div>
          <div class="strip-bars">
            <div class="mini-bar"><div class="mini-bar-fill hp" style="width:${hpPct}%"></div></div>
            <div class="mini-bar"><div class="mini-bar-fill mp" style="width:${mpPct}%"></div></div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  const reserveHtml = reserveSquad.length > 0
    ? `<div style="font-size:11px;color:#ffd666;align-self:center;padding:0 4px;">｜🪑後備(點選替換)：</div>` + reserveSquad.map(h => {
        const hpPct = Math.round((h.hp / h.derived.max_hp) * 100);
        const mpPct = Math.round((h.curMp / h.derived.max_mp) * 100);
        const isSel = selectedSwapReserveId === h.id;
        return `
          <div class="strip-hero strip-reserve" data-hid="${h.id}" style="cursor:pointer; opacity:${isSel ? '1' : '0.88'}; border-color:${isSel ? '#ffd666' : '#6c5a3e'}; background:${isSel ? 'rgba(130,98,42,0.55)' : 'rgba(54,44,30,0.65)'};" title="點擊選取後備，再點任意主力即可 7 選 5 替換（坐板凳每戰自動回 5% 血魔、無實戰成長）">
            <img src="${h.sprite}" alt="${h.name}" />
            <div>
              <div style="font-weight:bold;color:#ffe7ba;">🪑${h.name} <span style="color:#d6c3a3;font-weight:normal;">${h.hp}/${h.derived.max_hp}</span></div>
              <div class="strip-bars">
                <div class="mini-bar"><div class="mini-bar-fill hp" style="width:${hpPct}%"></div></div>
                <div class="mini-bar"><div class="mini-bar-fill mp" style="width:${mpPct}%"></div></div>
              </div>
            </div>
          </div>
        `;
      }).join('')
    : '';
  stripEl.innerHTML = starterHtml + reserveHtml;
  stripEl.querySelectorAll('.strip-reserve').forEach(el => {
    el.addEventListener('click', () => {
      selectedSwapReserveId = selectedSwapReserveId === el.dataset.hid ? null : el.dataset.hid;
      renderTowerMap();
    });
  });
  stripEl.querySelectorAll('.strip-starter').forEach(el => {
    el.addEventListener('click', () => {
      if (!selectedSwapReserveId) return;
      const sIdx = playerSquad.findIndex(x => x.id === el.dataset.hid);
      const rIdx = reserveSquad.findIndex(x => x.id === selectedSwapReserveId);
      if (sIdx >= 0 && rIdx >= 0) {
        const tmp = playerSquad[sIdx];
        playerSquad[sIdx] = reserveSquad[rIdx];
        reserveSquad[rIdx] = tmp;
        selectedSwapReserveId = null;
        saveGameProgress();
        renderTowerMap();
      }
    });
  });
}

function enterTowerNode(nid) {
  const node = getNodeById(nid);
  if (!node) return;
  if (runBag.freeNextJump) runBag.freeNextJump = false;
  activeNode = node;
  currentNodeId = node.id;
  visitedNodeIds.add(node.id);

  if (node.type === 'battle' || node.type === 'elite' || node.type === 'boss') {
    if (runBag.skipNextPveBattle && node.type !== 'boss') {
      runBag.skipNextPveBattle = false;
      window.alert('🪆【假人誘餌】成功引開了林間魔物！小隊無傷繞過這場戰鬥，直接前進！');
      renderTowerMap();
      return;
    }
    startNodeBattle(node);
  } else if (node.type === 'campfire' || node.type === 'safe_camp') {
    const isSafe = node.type === 'safe_camp' || runBag.nextCampfireSafe;
    if (runBag.nextCampfireSafe && node.type === 'campfire') runBag.nextCampfireSafe = false;
    currentCampfireIsSafe = isSafe;
    runBag.ghostTriggeredThisCamp = false;
    // Stage 1 Campfire Arrival Check (25% Ghost Squad encounter, 0% on Safe Campfire)
    if (!isSafe && npcGhostSquads.length > 0 && Math.random() < 0.25) {
      runBag.ghostTriggeredThisCamp = true;
      openGhostEncounterModal('before_rest');
    } else {
      openCampfireModal(isSafe);
    }
  } else if (node.type === 'event') {
    openRandomEventModal();
  }
}

// ================= CAMPFIRE MODAL (REST VS. TRAIN) =================
function openCampfireModal(isSafe) {
  document.getElementById('campTitle').textContent = isSafe ? '⛺ 第 15 階・安全休息處' : '⛺ 休息處';
  document.getElementById('campDesc').textContent = isSafe
    ? `這裡是層主領域前的安全帳棚休息處，不會遭到任何突襲。選擇「紮營休整（全員回 30% 血／20% 魔）」或「潛心修練」，再迎接第 16 階的【${currentFloorBoss?.label || '層主頭目'}】！`
    : '簡陋的旅人帳棚能暫時遮蔽密林的寒意。你可以在「紮營休整」與「潛心修練」之間擇一進行，並隨時免費調整戰術規則。';
  document.getElementById('btnCampRest').disabled = false;
  document.getElementById('btnCampTrain').disabled = false;
  const fruitBtn = document.getElementById('btnCampFruit');
  fruitBtn.style.display = runBag.fruits > 0 ? 'block' : 'none';
  fruitBtn.disabled = false;
  document.getElementById('campResult').style.display = 'none';
  document.getElementById('btnCampLeave').style.display = 'inline-block';
  document.getElementById('campfireModal').classList.add('open');
}

document.getElementById('btnCampRest').addEventListener('click', () => {
  for (const h of [...playerSquad, ...reserveSquad]) {
    h.hp = Math.min(h.derived.max_hp, h.hp + Math.round(h.derived.max_hp * 0.30));
    h.curMp = Math.min(h.derived.max_mp, h.curMp + Math.round(h.derived.max_mp * 0.20));
  }
  document.getElementById('btnCampRest').disabled = true;
  document.getElementById('btnCampTrain').disabled = true;
  const res = document.getElementById('campResult');
  res.style.display = 'block';
  res.textContent = '✨ 全隊（含後備成員）在休息處帳棚內休整完畢，回復了 30% 生命與 20% 魔力！';
  renderTowerMap();
});

document.getElementById('btnCampTrain').addEventListener('click', () => {
  const cap = getFloorNakedCap(1, currentFloor);
  const summaries = [];
  let cappedCount = 0;
  for (const h of playerSquad) {
    const g = applyGrowthPoints(h, 2, cap);
    if (g.capped) { cappedCount++; continue; }
    const parts = Object.entries(g.auto).map(([k, v]) => `${k}+${v}`);
    if (g.ev > 0) parts.push(`自由點+${g.ev}`);
    if (parts.length > 0) summaries.push(`${h.name}(${parts.join('、')})`);
  }
  saveGameProgress();
  document.getElementById('btnCampRest').disabled = true;
  document.getElementById('btnCampTrain').disabled = true;
  const res = document.getElementById('campResult');
  res.style.display = 'block';
  const capNote = cappedCount > 0 ? `（另有 ${cappedCount} 名隊員已達本層裸體上限 ${cap}）` : '';
  res.textContent = `💪 全隊在休息處潛心演武！獲得成長：${summaries.join('、') || `全隊皆已達本層上限（${cap}）`}${summaries.length > 0 ? capNote : ''}`;
  renderTowerMap();
});

document.getElementById('btnCampGambit').addEventListener('click', () => {
  openGambitEditor();
});

document.getElementById('btnCampFruit').addEventListener('click', () => {
  if (runBag.fruits <= 0) return;
  const cap = getFloorNakedCap(1, currentFloor);
  const h = playerSquad.find(u => getHeroGrowthSum(u) < cap) || playerSquad[0];
  const g = applyGrowthPoints(h, 3, cap);
  const res = document.getElementById('campResult');
  res.style.display = 'block';
  if (g.capped) {
    res.textContent = `⚠️ 全隊皆已達本層裸體總和上限（${cap}），靈果已自動保留在背包內！`;
    return;
  }
  runBag.fruits--;
  const parts = Object.entries(g.auto).map(([k, v]) => `${k}+${v}`);
  if (g.ev > 0) parts.push(`自由點+${g.ev}`);
  h.hp = Math.min(h.derived.max_hp, h.hp + 30);
  saveGameProgress();
  document.getElementById('btnCampFruit').style.display = runBag.fruits > 0 ? 'block' : 'none';
  res.textContent = `🍎 ${h.name} 服下了【界門靈果】，獲得成長（${parts.join('、')}）！`;
  renderTowerMap();
});

document.getElementById('btnCampLeave').addEventListener('click', () => {
  document.getElementById('campfireModal').classList.remove('open');
  recordTavernStageProgress(1);
  // Stage 2 Campfire Departure Check (25% Ghost Squad encounter if not already triggered on arrival, 0% on Safe Campfire)
  if (!currentCampfireIsSafe && !runBag.ghostTriggeredThisCamp && npcGhostSquads.length > 0 && Math.random() < 0.25) {
    runBag.ghostTriggeredThisCamp = true;
    openGhostEncounterModal('after_rest');
    return;
  }
  renderTowerMap();
});

/**
 * Apply realistic 0-Token campfire entry HP/MP wear to a tower ghost squad:
 * - before_rest (already resting at camp): HP 75-100%, MP 80-100%
 * - after_rest  (just arrived from combat): HP 65-85%,  MP 70-90%
 * - event       (roaming treasure ambush):  HP 70-90%,  MP 75-95%
 * Frontline -5% HP / Backline +5% HP, strictly clamped to HP [65%, 100%] & MP [70%, 100%].
 */
function applyCampfireGhostWear(ghost, phase = 'after_rest') {
  if (!ghost) return null;
  const [hpLo, hpHi, mpLo, mpHi] = phase === 'before_rest'
    ? [0.75, 1.00, 0.80, 1.00]
    : phase === 'event'
      ? [0.70, 0.90, 0.75, 0.95]
      : [0.65, 0.85, 0.70, 0.90];
  const baseHp = hpLo + Math.random() * (hpHi - hpLo);
  const baseMp = mpLo + Math.random() * (mpHi - mpLo);
  const members = (ghost.members || []).map(m => {
    const isFront = ['shield_sword', 'greatsword', 'polearm', 'dagger'].includes(m.weaponType)
      || ['hold_line', 'vanguard', 'flank'].includes(m.behaviorMode);
    const delta = isFront ? -0.05 : 0.05;
    const jitter = (Math.random() - 0.5) * 0.04;
    const entryHpPct = Number(Math.max(0.65, Math.min(1.00, baseHp + delta + jitter)).toFixed(3));
    const entryMpPct = Number(Math.max(0.70, Math.min(1.00, baseMp + delta * 0.5 + jitter)).toFixed(3));
    return { ...m, entryHpPct, entryMpPct };
  });
  const avgEntryHpPct = members.reduce((s, m) => s + m.entryHpPct, 0) / Math.max(1, members.length);
  const avgEntryMpPct = members.reduce((s, m) => s + m.entryMpPct, 0) / Math.max(1, members.length);
  return { ...ghost, entryWearPhase: phase, avgEntryHpPct, avgEntryMpPct, members };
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

/**
 * 0-Token Campfire Pre-Encounter Scouting (Δ_scout + Δ_power + 3-tier HP/MP fog):
 * Stage 1: Δ_scout = (max eff PER across all 7 expedition heroes + 精明幹練 +12) - enemy 5-member avg eff AGI
 * Stage 2: Δ_power = ((enemyNakedSum - allyNakedSum) / allyNakedSum) * 100 + (enemyAvgTier - allyAvgTier) * 8
 */
function evaluateCampfireScouting(ghost) {
  const allExpedition = [...playerSquad, ...reserveSquad];
  let bestScoutPer = 15;
  for (const h of allExpedition) {
    const effPer = Number(h.effectiveStats?.PER ?? ((h.baseStats?.PER || 15) + (h.evStats?.PER || 0)));
    const hasShrewd = (h.personalities || []).some(p => (typeof p === 'string' ? p : p?.name) === '精明幹練');
    bestScoutPer = Math.max(bestScoutPer, effPer + (hasShrewd ? 12 : 0));
  }

  const enemyMembers = ghost?.members || [];
  const enemyAvgAgi = enemyMembers.length > 0
    ? enemyMembers.reduce((s, m) => s + Number(m.effectiveStats?.AGI ?? m.stats?.AGI ?? 20), 0) / enemyMembers.length
    : 20;
  const deltaScout = bestScoutPer - enemyAvgAgi;

  const allyNakedSum = playerSquad.reduce((s, h) => s + getHeroGrowthSum(h), 0);
  const enemyNakedSum = enemyMembers.reduce(
    (s, m) => s + STAT_KEYS.reduce((a, k) => a + Number(m.stats?.[k] || 15), 0),
    0
  );
  const slots = ['weapon', 'armor', 'helmet', 'boots', 'accessory'];
  const allyAvgTier = playerSquad.length > 0
    ? playerSquad.reduce((s, h) => s + slots.reduce((a, sl) => a + Number(h.equipment?.[sl]?.tier || 0), 0) / 5, 0) / playerSquad.length
    : 0;
  const enemyAvgTier = ghost?.slotTiers
    ? slots.reduce((a, sl) => a + Number(ghost.slotTiers[sl] || 0), 0) / 5
    : Number(ghost?.gearTier ?? 1);

  const deltaPower = ((enemyNakedSum - Math.max(1, allyNakedSum)) / Math.max(1, allyNakedSum)) * 100
    + (enemyAvgTier - allyAvgTier) * 8;

  if (deltaScout < -15) {
    return {
      deltaScout,
      deltaPower,
      powerLabel: '看不出隊伍實力深淺。',
      hintText: '【斥候偵察】看不出隊伍實力深淺（無法判斷對方體力與裝備狀態）。',
    };
  }
  const powerLabel = deltaPower <= -6 ? '微不足道' : (deltaPower >= 6 ? '不可小覷' : '值得一戰');
  const hpPctNum = Math.round((ghost.avgEntryHpPct || 1) * 100);
  const mpPctNum = Math.round((ghost.avgEntryMpPct || 1) * 100);
  if (deltaScout < 0) {
    const roughWear = hpPctNum >= 90 ? '精神飽滿' : (hpPctNum >= 78 ? '略顯疲態' : '傷痕明顯');
    return {
      deltaScout,
      deltaPower,
      powerLabel,
      hintText: `【斥候偵察】實力評估：「${powerLabel}」｜對方狀態看起來${roughWear}。`,
    };
  }
  return {
    deltaScout,
    deltaPower,
    powerLabel,
    hintText: `【斥候偵察】實力評估：「${powerLabel}」｜精準狀態：平均體力 ${hpPctNum}%、魔力 ${mpPctNum}%。`,
  };
}

// ================= GHOST SQUAD PRISONER'S DILEMMA MODAL =================
function openGhostEncounterModal(phase) {
  const baseGhost = pickMatchedGhostSquad();
  if (!baseGhost) { openCampfireModal(currentCampfireIsSafe); return; }
  const ghost = applyCampfireGhostWear(baseGhost, phase);
  const scoutInfo = evaluateCampfireScouting(ghost);
  pendingGhostEncounter = { ghost, scoutInfo, startBattle: false };
  const titleEl = document.getElementById('ghostTitle');
  const storyEl = document.getElementById('ghostStory');
  const optsEl = document.getElementById('ghostOptions');
  const resEl = document.getElementById('ghostResult');
  const procBtn = document.getElementById('btnGhostProceed');

  resEl.style.display = 'none';
  procBtn.style.display = 'none';
  const wearNote = `\n${scoutInfo.hintText}`;

  if (phase === 'before_rest') {
    titleEl.textContent = '🔥 營火異動・發現其他冒險小隊';
    storyEl.textContent = `剛靠近營火，你們便遠遠察覺火堆旁已有五道陌生身影——${ghost.intro_hint}${wearNote}`;
    optsEl.innerHTML = `
      <button class="event-opt" id="btnGhostTurnAway">
        <div class="opt-title">▸ 趁還沒被發現，悄悄轉身離開</div>
        <div class="opt-desc">放棄本次營火休整，但零風險、不損失任何材料。</div>
      </button>
      <button class="event-opt" id="btnGhostApproach">
        <div class="opt-title">▸ 靠近營火接觸對方</div>
        <div class="opt-desc">上前試探對方意圖（進入合作／突襲／戒備／撤退 4 選 1 博弈）。</div>
      </button>
    `;
    document.getElementById('btnGhostTurnAway').addEventListener('click', () => {
      document.getElementById('ghostModal').classList.remove('open');
      renderTowerMap();
    });
    document.getElementById('btnGhostApproach').addEventListener('click', () => {
      renderGhostDilemmaChoices(ghost);
    });
  } else {
    titleEl.textContent = '⚠️ 休整結束・陌生冒險小隊逼近';
    storyEl.textContent = `你們剛收拾好行囊準備起身，林間突然步出另一支五人小隊！${ghost.intro_hint}${wearNote}`;
    renderGhostDilemmaChoices(ghost);
  }

  document.getElementById('ghostModal').classList.add('open');
}

function resolveGhostDoctrine(ghost) {
  if (ghost.doctrine === 'ambush') return 'ambush';
  if (ghost.doctrine === 'guard') return 'guard';
  if (ghost.doctrine === 'cooperate') return 'cooperate';
  // Scout doctrine: ambush if player squad average HP < 70%; guard if ghost itself is worn (< 80%) or cautious; else cooperate
  const playerHpPct = playerSquad.reduce((s, h) => s + h.hp / h.derived.max_hp, 0) / Math.max(1, playerSquad.length);
  const ghostHpPct = ghost.avgEntryHpPct ?? 0.85;
  if (playerHpPct < 0.70) return 'ambush';
  if (ghostHpPct < 0.80) return 'guard';
  return 'cooperate';
}

function renderGhostDilemmaChoices(ghost) {
  const optsEl = document.getElementById('ghostOptions');
  const resEl = document.getElementById('ghostResult');
  const procBtn = document.getElementById('btnGhostProceed');
  optsEl.innerHTML = `
    <button class="event-opt" data-act="cooperate">
      <div class="opt-title">▸ 合作（舉手示意，深度共享）</div>
      <div class="opt-desc">互信合作：立即獲得現有材料 +10%；遇對方戒備：本趟材料收益 +3%；遇對方突襲：遭敵 -190 CTB 偷襲開戰。</div>
    </button>
    <button class="event-opt" data-act="ambush">
      <div class="opt-title">▸ 突襲（先發制人主動搶劫）</div>
      <div class="opt-desc">撞到合作：我方 -190 CTB 奇襲先手；撞到突襲：雙方 0 先手正面火拼；撞到戒備：中計反殺，敵方 -190 CTB 先手！</div>
    </button>
    <button class="event-opt" data-act="guard">
      <div class="opt-title">▸ 戒備（穩健架勢，防範反制）</div>
      <div class="opt-desc">反制突襲：我方 -190 CTB 先手開戰；遇對方合作：謹慎共享（本趟材料 +3%）；雙方戒備：僵持散去（0 收益不開戰）。</div>
    </button>
    <button class="event-opt" data-act="leave">
      <div class="opt-title">▸ 撤退（丟下一成材料保命止損）</div>
      <div class="opt-desc">放棄現有 10% 界門材料換取安全脫身，無論對方意圖為何皆不發生戰鬥。</div>
    </button>
  `;

  optsEl.querySelectorAll('.event-opt').forEach(btn => {
    btn.addEventListener('click', () => {
      const playerAct = btn.dataset.act;
      optsEl.querySelectorAll('.event-opt').forEach(b => (b.disabled = true));
      resEl.style.display = 'block';
      procBtn.style.display = 'inline-block';

      if (playerAct === 'leave') {
        const lost = Math.round(runBag.materials * 0.10);
        runBag.materials = Math.max(0, runBag.materials - lost);
        resEl.textContent = `你們丟下 ${lost} 份界門材料作為過路費，在對方戒備的目光中順利抽身離開。`;
        pendingGhostEncounter.startBattle = false;
        procBtn.textContent = '返回路線圖 ▸';
        return;
      }

      const foeAct = resolveGhostDoctrine(ghost);
      const ctbBonus = { defender: 0, challenger: 0 };
      let outcome = 'mutual_ambush';
      if (playerAct === 'cooperate' && foeAct === 'cooperate') {
        outcome = 'deep_cooperate';
        const gain = Math.round(runBag.materials * 0.10);
        runBag.materials += gain;
        resEl.textContent = `✨ 雙方放下武器達成深度共享！立即獲得現有材料 +10%（+${gain} 份界門材料），和平道別。`;
        pendingGhostEncounter.startBattle = false;
        procBtn.textContent = '道別並繼續前行 ▸';
      } else if ((playerAct === 'cooperate' && foeAct === 'guard') || (playerAct === 'guard' && foeAct === 'cooperate')) {
        outcome = 'cautious_cooperate';
        runBag.materialBonusPct += 3;
        resEl.textContent = '🤝 雙方保持安全距離完成謹慎交換，互不侵犯！本趟爬塔界門材料收益 +3%。';
        pendingGhostEncounter.startBattle = false;
        procBtn.textContent = '道別並繼續前行 ▸';
      } else if (playerAct === 'guard' && foeAct === 'guard') {
        outcome = 'mutual_guard';
        resEl.textContent = '🛡️ 雙方同時擺出戒備架勢，在營火旁對峙片刻後各自退散（不開戰、0 收益）。';
        pendingGhostEncounter.startBattle = false;
        procBtn.textContent = '返回路線圖 ▸';
      } else if (playerAct === 'ambush' && foeAct === 'cooperate') {
        outcome = 'challenger_ambush';
        ctbBonus.challenger = -190;
        runBag.nextBattleFirstStrike = true;
        resEl.textContent = '⚡ 對方毫無防備，奇襲得手！我方全員開戰獲得 -190 CTB 先手拉條優勢！';
        pendingGhostEncounter.startBattle = true;
        procBtn.textContent = '發動奇襲戰 ⚔️';
      } else if (playerAct === 'guard' && foeAct === 'ambush') {
        outcome = 'challenger_counter_ambush';
        ctbBonus.challenger = -190;
        runBag.nextBattleFirstStrike = true;
        resEl.textContent = '🛡️ 反制成功！對方試圖偷襲卻一頭撞進你們早已設好的戒備陣型，我方奪得 -190 CTB 先手優勢！';
        pendingGhostEncounter.startBattle = true;
        procBtn.textContent = '反制開戰 ⚔️';
      } else if (playerAct === 'cooperate' && foeAct === 'ambush') {
        outcome = 'defender_ambush';
        ctbBonus.defender = -190;
        runBag.nextBattleAmbushPenalty = true;
        resEl.textContent = '💥 對方假意靠近竟突然暴起偷襲！我方措手不及，敵方獲得 -190 CTB 先手優勢！';
        pendingGhostEncounter.startBattle = true;
        procBtn.textContent = '倉促迎戰 ⚔️';
      } else if (playerAct === 'ambush' && foeAct === 'guard') {
        outcome = 'defender_counter_ambush';
        ctbBonus.defender = -190;
        runBag.nextBattleAmbushPenalty = true;
        resEl.textContent = '⚠️ 中計反殺！對方早已暗中戒備，你們的突襲撲空反被迎頭痛擊，敵方獲得 -190 CTB 先手優勢！';
        pendingGhostEncounter.startBattle = true;
        procBtn.textContent = '倉促迎戰 ⚔️';
      } else {
        outcome = 'mutual_ambush';
        resEl.textContent = '⚔️ 雙方同時發動突襲正面火拼，雙方 0 先手立刻展開 5v5 決戰！';
        pendingGhostEncounter.startBattle = true;
        procBtn.textContent = '正面開戰 ⚔️';
      }
      pendingGhostEncounter.campfireResult = {
        defender_choice: foeAct,
        challenger_choice: playerAct,
        outcome,
        ctb_bonus: ctbBonus,
      };
      // Send peaceful cooperation/guard notification to cloud ghost owner if applicable
      if (!pendingGhostEncounter.startBattle && ghost?.isCloud && ghost?.clientId && (outcome === 'deep_cooperate' || outcome === 'cautious_cooperate')) {
        sendCloudGhostReport(ghost.clientId, {
          report_id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          floor: currentFloor || 1,
          map_id: 'map_campfire_rest',
          seed: 0,
          defender_guild_name: ghost.guildName || '遠方公會',
          challenger_guild_name: guildVault.guildName || '邊境冒險者公會',
          campfire_result: pendingGhostEncounter.campfireResult,
          entry_state: null,
          winner: 'peace',
          reward_materials: outcome === 'deep_cooperate' ? 15 : 8,
          defender_blueprint: null,
          challenger_blueprint: null,
        });
      }
    });
  });
}

document.getElementById('btnGhostProceed').addEventListener('click', () => {
  document.getElementById('ghostModal').classList.remove('open');
  if (pendingGhostEncounter && pendingGhostEncounter.startBattle) {
    const ghost = pendingGhostEncounter.ghost;
    const campfireResult = pendingGhostEncounter.campfireResult || null;
    pendingGhostEncounter = null;
    startNodeBattle({ ...activeNode, type: 'ghost', label: '陌生冒險小隊遭遇戰', ghostSquad: ghost, campfireResult });
  } else {
    pendingGhostEncounter = null;
    renderTowerMap();
  }
});

// ================= RANDOM EVENT MODAL =================
async function openRandomEventModal() {
  const allowedPools = currentFloor === 2 ? ['global', 'zone_1', 'zone_1_f2'] : ['global', 'zone_1', 'zone_1_f1'];
  const floorEvents = eventManifest.filter(e => allowedPools.includes(e.pool));
  const pool = floorEvents.filter(e => !usedEventIds.has(e.event_id));
  const pick = (pool.length > 0 ? pool : floorEvents)[Math.floor(Math.random() * (pool.length || floorEvents.length))];
  if (!pick) { renderTowerMap(); return; }
  usedEventIds.add(pick.event_id);

  const res = await fetch(pick.path);
  const ev = await res.json();

  document.getElementById('evTitle').textContent = `❓ ${ev.title}`;
  document.getElementById('evStory').textContent = ev.story;
  const spBox = document.getElementById('evSpriteBox');
  if (ev.sprite) {
    spBox.style.display = 'flex';
    document.getElementById('evSpriteImg').src = ev.sprite;
  } else {
    spBox.style.display = 'none';
  }

  const resEl = document.getElementById('evResult');
  resEl.style.display = 'none';
  const closeBtn = document.getElementById('btnCloseEvent');
  closeBtn.style.display = 'none';
  pendingAfterEventBattle = null;

  // Special interactive 7-roll handler for Floor 2【失控的空間裂縫】
  if (ev.special_handler === 'unstable_rift') {
    const optsEl = document.getElementById('evOptions');
    let tries = 0;
    let closed = false;
    const costPerTry = 10;
    const explodeProbs = [0.15, 0.30, 0.45, 0.60, 0.80, 0.80, 0.80];
    const renderRift = () => {
      const canRoll = !closed && tries < 7 && runBag.materials >= costPerTry;
      const probPct = Math.round((explodeProbs[Math.min(tries, 6)] || 0.80) * 100);
      optsEl.innerHTML = `
        <button id="btnRiftRoll" class="event-opt" ${canRoll ? '' : 'disabled'}>
          <div class="opt-title">▸ 投入 ${costPerTry} 界門材料置換（第 ${tries + 1}/7 次｜過載風險 ${probPct}%）</div>
          <div class="opt-desc">目前背包材料：${runBag.materials}｜可能吐出 2×/3× 材料、全隊回血魔 20%/25%、假人誘餌或界門靈果！</div>
        </button>
        <button id="btnRiftLeave" class="event-opt">
          <div class="opt-title">▸ 見好就收／轉身離開</div>
          <div class="opt-desc">停止投入並離開裂縫。</div>
        </button>
      `;
      const rollBtn = document.getElementById('btnRiftRoll');
      if (rollBtn) {
        rollBtn.addEventListener('click', () => {
          if (closed || tries >= 7 || runBag.materials < costPerTry) return;
          runBag.materials -= costPerTry;
          const failP = explodeProbs[Math.min(tries, 6)];
          tries++;
          resEl.style.display = 'block';
          if (Math.random() < failP) {
            closed = true;
            for (const h of playerSquad) h.hp = Math.max(1, h.hp - Math.round(h.hp * 0.10));
            resEl.textContent = `💥 第 ${tries} 次投入過載爆炸！空間裂縫瞬間崩塌並吞噬了材料，全隊承受 10% 當前血量傷害！`;
            optsEl.innerHTML = '';
            closeBtn.style.display = 'inline-block';
          } else {
            const r = Math.random();
            if (r < 0.20) {
              resEl.textContent = `🌌 第 ${tries} 次【虛空靜默】：裂縫毫無反應，投入的材料打水漂了……`;
            } else if (r < 0.55) {
              runBag.materials += costPerTry * 2;
              resEl.textContent = `✨ 第 ${tries} 次【原礦增殖】：裂縫吐出 ${costPerTry * 2} 份界門材料！`;
            } else if (r < 0.80) {
              for (const h of playerSquad) {
                h.hp = Math.min(h.derived.max_hp, h.hp + Math.round(h.derived.max_hp * 0.20));
                h.curMp = Math.min(h.derived.max_mp, h.curMp + Math.round(h.derived.max_mp * 0.25));
              }
              resEl.textContent = `💚 第 ${tries} 次【魔力溢流】：溫和魔導氣流湧出，全隊回復 20% 生命與 25% 魔力！`;
            } else if (r < 0.95) {
              if (Math.random() < 0.65) {
                runBag.materials += costPerTry * 3;
                resEl.textContent = `💎 第 ${tries} 次【走私暗格】：裂縫吐出高達 ${costPerTry * 3} 份界門材料！`;
              } else {
                runBag.satchel.decoy_dummy = (runBag.satchel.decoy_dummy || 0) + 1;
                resEl.textContent = `🪆 第 ${tries} 次【走私暗格】：裂縫吐出 PvE 消耗品【假人誘餌 × 1】！`;
              }
            } else {
              runBag.fruits += 1;
              resEl.textContent = `🍎 第 ${tries} 次【異界奇物】：奇蹟發生！裂縫吐出一顆【界門靈果 × 1】！`;
            }
            if (tries >= 7) {
              closed = true;
              resEl.textContent += '（裂縫已達 7 次上限，平靜地自然消散了。）';
              optsEl.innerHTML = '';
              closeBtn.style.display = 'inline-block';
            } else {
              renderRift();
            }
          }
          renderTowerMap();
        });
      }
      document.getElementById('btnRiftLeave').addEventListener('click', () => {
        closed = true;
        optsEl.innerHTML = '';
        resEl.style.display = 'block';
        if (!resEl.textContent) resEl.textContent = '你們見好就收，平靜地離開了空間裂縫。';
        closeBtn.style.display = 'inline-block';
      });
    };
    renderRift();
    document.getElementById('eventModal').classList.add('open');
    return;
  }

  // Roll 2 distinct dynamic stat locks if event defines dynamic_lock_pool (e.g. Arcane Box)
  let rolledLocks = [];
  if (Array.isArray(ev.dynamic_lock_pool) && ev.dynamic_lock_pool.length >= 2) {
    const shuffled = [...ev.dynamic_lock_pool].sort(() => Math.random() - 0.5);
    rolledLocks = shuffled.slice(0, 2);
  }
  const STAT_ZH = { STR: '力量 STR', AGI: '敏捷 AGI', CON: '體質 CON', PER: '感知 PER', MAG: '魔力 MAG', CHA: '魅力 CHA' };

  const optsEl = document.getElementById('evOptions');
  let lockIdx = 0;
  optsEl.innerHTML = ev.options.map((o, i) => {
    let label = o.label;
    let desc = o.desc || '';
    let disabledAttr = '';

    if ((o.dynamic_lock || o.id === 'lock_a' || o.id === 'lock_b') && rolledLocks[lockIdx]) {
      const lock = rolledLocks[lockIdx++];
      const lockTitle = o.id === 'lock_a' ? '解除共鳴鎖 A' : o.id === 'lock_b' ? '解除共鳴鎖 B' : o.label;
      // Scale threshold gently for Floor 1 starter squads (Floor 1 = 0.65x of endgame 55/95)
      if (lock.stat) {
        const req = Math.round(lock.min * 0.65);
        const bestHero = [...playerSquad].sort((a, b) => (b.baseStats[lock.stat] || 0) - (a.baseStats[lock.stat] || 0))[0];
        const bestVal = bestHero ? (bestHero.baseStats[lock.stat] || 0) : 0;
        const pass = bestVal >= req;
        label = `${lockTitle}【要求：${STAT_ZH[lock.stat] || lock.stat} ≥ ${req}】`;
        desc = pass
          ? `✅ 達標（${bestHero.name} ${bestVal} ≥ ${req}）— 可無傷開啟封印箱取得【界門靈果 × 1】。`
          : `❌ 未達標（全隊最高 ${bestHero ? bestHero.name : ''} ${bestVal} / ${req}）— 無法與此鎖共鳴。`;
        if (!pass) disabledAttr = 'disabled';
      } else if (Array.isArray(lock.stats)) {
        const req = Math.round(lock.min_sum * 0.65);
        const [s1, s2] = lock.stats;
        const bestHero = [...playerSquad].sort(
          (a, b) => ((b.baseStats[s1] || 0) + (b.baseStats[s2] || 0)) - ((a.baseStats[s1] || 0) + (a.baseStats[s2] || 0))
        )[0];
        const bestVal = bestHero ? ((bestHero.baseStats[s1] || 0) + (bestHero.baseStats[s2] || 0)) : 0;
        const pass = bestVal >= req;
        label = `${lockTitle}【要求：${s1} + ${s2} ≥ ${req}】`;
        desc = pass
          ? `✅ 達標（${bestHero.name} ${bestVal} ≥ ${req}）— 可無傷開啟封印箱取得【界門靈果 × 1】。`
          : `❌ 未達標（全隊最高 ${bestHero ? bestHero.name : ''} ${bestVal} / ${req}）— 無法與此鎖共鳴。`;
        if (!pass) disabledAttr = 'disabled';
      }
    }

    return `
      <button class="event-opt" data-idx="${i}" ${disabledAttr}>
        <div class="opt-title">▸ ${label}</div>
        <div class="opt-desc">${desc}</div>
      </button>
    `;
  }).join('');

  optsEl.querySelectorAll('.event-opt').forEach(btn => {
    btn.addEventListener('click', () => {
      const opt = ev.options[Number(btn.dataset.idx)];
      const isMineOpt = (opt.effects || []).some(e => e.type === 'push_your_luck_mine');
      const outcomeText = applyEventEffects(opt);
      resEl.style.display = 'block';
      resEl.textContent = outcomeText;
      if (isMineOpt && !opt._mineClosed && (opt._mineStep || 0) < 4) {
        // Allow pushing luck for up to 4 mining attempts!
        btn.querySelector('.opt-title').textContent = `▸ 繼續深挖（第 ${(opt._mineStep || 0) + 1} / 4 次）`;
        closeBtn.style.display = 'inline-block';
        closeBtn.textContent = '見好就收，離開礦脈 ▸';
      } else {
        optsEl.querySelectorAll('.event-opt').forEach(b => (b.disabled = true));
        closeBtn.style.display = 'inline-block';
        closeBtn.textContent = pendingAfterEventBattle ? '迎戰強敵 ⚔️' : '繼續前行 ▸';
      }
      renderTowerMap();
    });
  });

  document.getElementById('eventModal').classList.add('open');
}

function applyEventEffects(opt) {
  const msgs = [];
  let pickedHero = null;
  for (const ef of opt.effects || []) {
    if (ef.type === 'pick_unit_growth') {
      pickedHero = [...playerSquad].sort((a, b) => b.hp - a.hp)[0] || playerSquad[0];
      if (pickedHero) {
        const cap = getFloorNakedCap(1, currentFloor);
        const g = applyGrowthPoints(pickedHero, ef.points || 2, cap);
        const parts = Object.entries(g.auto).map(([k, v]) => `${k} +${v}`);
        if (g.ev > 0) parts.push(`自由配點 +${g.ev}`);
        saveGameProgress();
        msgs.push(g.capped
          ? `🌳 ${pickedHero.name} 鑽入空洞吸收靈光，但已達本層裸體上限（${cap}）！`
          : `🌳 ${pickedHero.name} 鑽入空洞吸收靈光！永久提升了【${parts.join('、') || '已達潛力上限'}】！`);
      }
    } else if (ef.type === 'damage_picked_unit_current_hp') {
      const target = pickedHero || playerSquad[0];
      if (target) {
        const dmg = Math.round(target.hp * (ef.pct || 0.2));
        target.hp = Math.max(1, target.hp - dmg);
        msgs.push(`但 ${target.name} 被樹刺劃傷，損失 ${dmg} 點生命，`);
      }
    } else if (ef.type === 'add_pve_event_debuff_unit') {
      if (ef.status === 'bleed') {
        runBag.nextBattleBleedTurns = Math.max(runBag.nextBattleBleedTurns || 0, ef.turns || 3);
        msgs.push(`下一場魔物戰開局將承受【流血】${ef.turns || 3} 輪。`);
      }
    } else if (ef.type === 'heal_team' || ef.type === 'heal_party') {
      for (const h of playerSquad) {
        h.hp = Math.min(h.derived.max_hp, h.hp + Math.round(h.derived.max_hp * (ef.hp_pct || 0.2)));
        h.curMp = Math.min(h.derived.max_mp, h.curMp + Math.round(h.derived.max_mp * (ef.mp_pct || 0.2)));
      }
      msgs.push(`✨ 全隊回復了 ${Math.round((ef.hp_pct || 0.2) * 100)}% 生命與 ${Math.round((ef.mp_pct || 0.2) * 100)}% 魔力！`);
    } else if (ef.type === 'clear_pve_event_debuffs') {
      runBag.nextBattleBleedTurns = 0;
      runBag.nextBattlePoisonStacks = 0;
      msgs.push('清冽的泉水洗淨了身上的負面狀態。');
    } else if (ef.type === 'add_pve_event_debuff' || ef.type === 'team_debuff_pve') {
      runBag.nextBattlePoisonStacks += (ef.stacks || 2);
      msgs.push(`泉水隱含毒素，接下來戰鬥開局將承受 ${ef.stacks || 2} 層【中毒】。`);
    } else if (ef.type === 'bank_materials_pct') {
      const banked = Math.round(runBag.materials * (ef.pct || 0.4));
      runBag.materials = Math.max(0, runBag.materials - banked);
      guildVault.materials += banked;
      saveGameProgress();
      msgs.push(`📡 信標啟動成功！已將 ${banked} 份界門材料安全傳送回公會倉庫（團滅也不會遺失）。`);
    } else if (ef.type === 'gain_materials_blindbox') {
      const r = Math.random();
      const [lbl, amt] = r < 0.15 ? ['極少', 3] : r < 0.40 ? ['少量', 7] : r < 0.70 ? ['中量', 13] : r < 0.90 ? ['大量', 20] : ['超大量', 30];
      runBag.materials += amt;
      msgs.push(`從行囊裡搜出${lbl}界門材料（+${amt} 份）！`);
    } else if (ef.type === 'chance_flag') {
      if (Math.random() < (ef.prob || 0.5)) {
        runBag.revengeSquadPending = true;
        msgs.push('遠處似乎傳來微弱的求救訊號閃光……');
      }
    } else if (ef.type === 'gain_explore_item') {
      if (ef.item_id === 'item_decoy_dummy') {
        runBag.satchel.decoy_dummy = (runBag.satchel.decoy_dummy || 0) + (ef.qty || 1);
        msgs.push(`獲得探索消耗品【🪆 假人誘餌 × ${ef.qty || 1}】（已收入探索行囊）！`);
      }
    } else if (ef.type === 'team_buff_next_battle' || ef.type === 'set_next_pve_enemy_debuff') {
      runBag.satchel.toxic_vine_trap = (runBag.satchel.toxic_vine_trap || 0) + 1;
      msgs.push('已獲得【🌿 腐化毒藤陷阱 × 1】收入探索行囊（可在選路時於背包內啟用）！');
    } else if (ef.type === 'push_your_luck_mine') {
      // Interactive step-by-step mining (0% -> 25% -> 50% -> 75% collapse)
      const stepIdx = opt._mineStep || 0;
      const steps = ef.steps || [];
      const curStep = steps[Math.min(stepIdx, steps.length - 1)] || { fail_prob: 0, reward_tier: 'small' };
      if (Math.random() < curStep.fail_prob) {
        for (const h of playerSquad) h.hp = Math.max(1, h.hp - Math.round(h.hp * 0.20));
        opt._mineClosed = true;
        msgs.push('💥 礦壁轟然崩塌！開採被迫中止，全隊被落石砸傷（承受 20% 當前生命傷害）！');
      } else {
        const gain = curStep.reward_tier === 'large' ? 18 : curStep.reward_tier === 'medium' ? 11 : 6;
        runBag.materials += gain;
        opt._mineStep = stepIdx + 1;
        msgs.push(`⛏️ 第 ${stepIdx + 1} 次開採成功！取得 ${gain} 份界門材料！`);
      }
    } else if (ef.type === 'weighted_branch') {
      const r = Math.random();
      let acc = 0;
      let chosen = ef.branches[ef.branches.length - 1];
      for (const br of ef.branches || []) {
        acc += br.prob || 0;
        if (r <= acc) { chosen = br; break; }
      }
      msgs.push(chosen.result_text || '');
      if (chosen.action?.type === 'start_ghost_battle') {
        pendingAfterEventBattle = 'ghost_random';
      } else if (chosen.action?.type === 'start_battle') {
        pendingAfterEventBattle = 'battle';
      } else if (chosen.action?.type === 'gain_materials') {
        runBag.materials += 12;
        msgs.push('（獲得 12 份界門材料）');
      }
    } else if (ef.type === 'party_hp_pct') {
      const pct = ef.pct || -0.25;
      for (const h of playerSquad) {
        h.hp = Math.max(1, Math.min(h.derived.max_hp, h.hp + Math.round(h.hp * pct)));
      }
      msgs.push(`全隊承受了 ${Math.round(Math.abs(pct) * 100)}% 當前血量反噬傷害！`);
    } else if (ef.type === 'grant_materials') {
      const gain = Math.round((ef.amount || 15) * (1 + (runBag.materialBonusPct || 0) / 100));
      runBag.materials += gain;
      msgs.push(`安全獲得了 ${gain} 份界門材料！`);
    } else if (ef.type === 'spend_material_pct') {
      const cost = Math.max(1, Math.round(runBag.materials * (ef.pct || 0.15)));
      runBag.materials = Math.max(0, runBag.materials - cost);
      msgs.push(`支付了 ${cost} 份界門材料買通工頭，`);
    } else if (ef.type === 'grant_satchel') {
      runBag.satchel[ef.item_id] = (runBag.satchel[ef.item_id] || 0) + (ef.qty || 1);
      const itemLabel = ef.item_id === 'insight_eye' ? '👁️ 洞察之眼' : ef.item_id === 'construction_bomb' ? '🧨 工地爆破包' : ef.item_id;
      msgs.push(`獲得探索行囊道具【${itemLabel} × ${ef.qty || 1}】！`);
    } else if (ef.type === 'team_hp_cost' || ef.type === 'damage_party_current_hp') {
      for (const h of playerSquad) {
        h.hp = Math.max(1, h.hp - Math.round(h.hp * (ef.pct || 0.15)));
      }
      msgs.push('小隊在過程中受了點輕傷。');
    } else if (ef.type === 'gain_materials') {
      const gain = ef.tier === 'huge' ? 28 : ef.tier === 'large' ? 18 : ef.tier === 'medium' ? 10 : 5;
      runBag.materials += gain;
      msgs.push(`獲得了 ${gain} 份界門材料。`);
    } else if (ef.type === 'gain_item' || ef.type === 'gain_loot_item') {
      if (ef.item_id === 'gate_spirit_fruit' || ef.item_id === 'item_gate_fruit') {
        runBag.fruits += (ef.qty || 1);
        msgs.push('獲得了【界門靈果 × 1】（可在營火或背包現場服用，或帶回公會）。');
      } else {
        runBag.materials += 8;
        msgs.push('將發現的特殊戰利品妥善收入行囊。');
      }
    } else if (ef.type === 'set_flag') {
      if (ef.flag === 'next_route_free_jump' && ef.value) {
        runBag.freeNextJump = true;
        msgs.push('✂️ 沿著整齊切口開出秘徑！下一階的所有路口都已為你連通，可任意選擇前進！');
      } else if (ef.flag === 'next_campfire_safe' && ef.value) {
        runBag.nextCampfireSafe = true;
        msgs.push('🔥 記下了隱密營地位置，下一次營火休整將 100% 安全不受打擾。');
      } else if (ef.flag === 'buried_fallen_f1' && ef.value) {
        runBag.buriedFallenF1 = true;
        msgs.push('🪦 你們妥善安葬了陣亡的冒險者遺骨，並記下了他們公會徽章的標記。');
      } else if (ef.flag === 'next_battle_ally_vulnerable' && ef.value) {
        runBag.nextBattleAllyVulnerable = Math.max(runBag.nextBattleAllyVulnerable || 0, ef.value);
        msgs.push(`下一場 PvE 戰鬥開局全員將承受【易傷】${ef.value} 輪。`);
      }
    } else if (ef.type === 'start_battle') {
      if (ef.encounter_id === 'enc_crystal_frog') {
        pendingAfterEventBattle = 'crystal_frog';
        msgs.push('結晶蛙正要溜走，快展開包圍攔截！');
      } else if (ef.encounter_id === 'f2_duke_patrol') {
        pendingAfterEventBattle = 'f2_duke_patrol';
        if (ef.ally_ctb_bonus) runBag.nextBattleFirstStrike = true;
        msgs.push('🚨 伏擊成功！第 2 層菁英巡邏隊迎戰，第 6/12/18 輪將有巡邏援軍抵達！');
      } else if (ef.encounter_id === 'f2_rogue_construction') {
        pendingAfterEventBattle = 'f2_rogue_construction';
        msgs.push('🔨 工地蠑螈與酒吧犬怒吼著抄起傢伙朝你們衝過來了！');
      } else if (ef.encounter_kind === 'double_pack') {
        pendingAfterEventBattle = 'double_pack';
        msgs.push('⚠️ 兩群魔物同時停下撕咬，雙倍規模的敵群轉頭朝你們撲來！');
      } else {
        pendingAfterEventBattle = ef.encounter_id === 'enc_scissor_hand' ? 'elite' : 'battle';
        if (ef.ally_ctb_bonus) runBag.nextBattleFirstStrike = true;
        msgs.push('林間殺氣逼近，立刻擺開陣型迎戰！');
      }
    }
  }
  return opt.result_text || (msgs.length > 0 ? msgs.join('').replace(/！([^，。！])/g, '！$1') : '你們整理好裝備，平靜地繼續深入密林。');
}

document.getElementById('btnCloseEvent').addEventListener('click', () => {
  document.getElementById('eventModal').classList.remove('open');
  if (pendingAfterEventBattle) {
    const type = pendingAfterEventBattle;
    pendingAfterEventBattle = null;
    if (type === 'ghost_random' && npcGhostSquads.length > 0) {
      const ghost = applyCampfireGhostWear(pickMatchedGhostSquad(), 'event');
      startNodeBattle({ ...activeNode, type: 'ghost', label: '藏寶點・陌生冒險小隊', ghostSquad: ghost });
      return;
    }
    const lbl = type === 'crystal_frog'
      ? '結晶蛙攔截戰'
      : type === 'double_pack'
        ? '雙倍魔物圍毆戰'
        : type === 'f2_duke_patrol'
          ? '豬公爵巡邏隊伏擊戰'
          : type === 'f2_rogue_construction'
            ? '失控違建工地混戰'
            : type === 'elite'
              ? '事件突襲・菁英'
              : '事件遭遇戰';
    startNodeBattle({ ...activeNode, type, label: lbl });
  } else {
    recordTavernStageProgress(1);
    renderTowerMap();
  }
});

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
  const tabsEl = document.getElementById('gambitHeroTabs');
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
        <span>魔力：<b>${h.curMp ?? d.max_mp}/${d.max_mp}</b></span>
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
  if (!h.survivalDiscipline) h.survivalDiscipline = defTac.survivalDiscipline;
  if (!h.idleAction) h.idleAction = defTac.idleAction;
  if (!h.tacticFlags) h.tacticFlags = { ...defTac.tacticFlags };

  const policyOpts = SQUAD_POLICIES.map(p => `<option value="${p.id}" ${squadTacticsConfig.policy === p.id ? 'selected' : ''}>${p.label}</option>`).join('');
  const tempoOpts = SQUAD_TEMPOS.map(t => `<option value="${t.id}" ${squadTacticsConfig.tempo === t.id ? 'selected' : ''}>${t.label}</option>`).join('');
  const modeOpts = Object.entries(BEHAVIOR_LABELS)
    .map(([k, v]) => `<option value="${k}" ${h.behaviorMode === k ? 'selected' : ''}>${v}</option>`)
    .join('');
  const discOpts = SURVIVAL_DISCIPLINES.map(d => `<option value="${d.id}" ${h.survivalDiscipline === d.id ? 'selected' : ''}>${d.label}</option>`).join('');
  const idleOpts = IDLE_ACTIONS.map(a => `<option value="${a.id}" ${h.idleAction === a.id ? 'selected' : ''}>${a.label}</option>`).join('');
  const flagsHtml = TACTIC_FLAGS.filter(f => f.id !== 'dodge_lethal_zone').map(f => `
    <label style="cursor:pointer;display:inline-flex;align-items:center;gap:4px;font-size:11.5px;background:#efe6d2;padding:3px 7px;border-radius:4px;border:1px solid #c5b08a;" title="${f.desc}">
      <input type="checkbox" class="g-flag" data-flag="${f.id}" ${h.tacticFlags[f.id] ? 'checked' : ''} />
      ${f.label}
    </label>
  `).join('');

  const rulesHtml = (h.gambits || []).map((r, ri) => {
    const curSk = h.skills.find(s => s.id === r.skillId) || h.skills[0];
    const selfSk = isSelfBuffSkill(curSk);
    const pullSk = isPullCtbSkill(curSk);
    const allySk = isAllySupportSkill(curSk);
    const isAoe = !!(curSk && curSk.aoe_radius > 0);
    const rawCondPool = selfSk ? SELF_GAMBIT_CONDITIONS : (allySk ? ALLY_GAMBIT_CONDITIONS : ENEMY_GAMBIT_CONDITIONS);
    const rawTgtPool = selfSk ? SELF_GAMBIT_TARGETS : (pullSk ? PULL_GAMBIT_TARGETS : (allySk ? ALLY_GAMBIT_TARGETS : ENEMY_GAMBIT_TARGETS));
    const baseConds = isAoe ? rawCondPool : rawCondPool.filter(c => !c.id.startsWith('aoe_'));
    const condPool = [...baseConds, ...getReserveApConditionsForSkill(curSk)];
    const tgtPool = isAoe ? rawTgtPool : rawTgtPool.filter(t => t.id !== 'max_aoe_enemies');
    if (!condPool.some(c => c.id === r.condition)) r.condition = condPool[0].id;
    if (!tgtPool.some(t => t.id === r.target)) r.target = tgtPool[0].id;

    const skOpts = h.skills.map(s => `<option value="${s.id}" ${r.skillId === s.id ? 'selected' : ''}>${s.name}</option>`).join('');
    const condOpts = condPool.map(c => `<option value="${c.id}" ${r.condition === c.id ? 'selected' : ''}>${c.label}</option>`).join('');
    const tgtOpts = tgtPool.map(t => `<option value="${t.id}" ${r.target === t.id ? 'selected' : ''}>${t.label}</option>`).join('');
    const tipAttr = formatSkillTooltip(curSk).replace(/"/g, '&quot;');
    const heroWp = h.equipment?.weapon?.weaponType || h.appearance?.weaponType || 'greatsword';
    const wpBlocked = curSk && !isSkillUsableWithWeapon(curSk, heroWp);
    const wpWarn = wpBlocked ? `<span style="color:#b83227;font-weight:bold;">🔒需換武器（${curSk.weaponRuleLabel || '武器不符'}）｜</span>` : '';
    const shortInfo = curSk ? `${wpWarn}${curSk.ap || 1} AP${curSk.mp ? ` / ${curSk.mp} MP` : ''}${curSk.cd ? ` / CD ${curSk.cd}` : ''}｜${curSk.range ? `射程 ${curSk.range}` : '自身'}：${curSk.shortDesc || curSk.desc || ''}` : '';
    return `
      <div class="gambit-row" data-ri="${ri}">
        <input type="checkbox" class="g-enable" ${r.enabled ? 'checked' : ''} title="啟用規則" />
        <select class="g-skill" data-skill-tip="${tipAttr}">${skOpts}</select>
        <select class="g-cond">${condOpts}</select>
        <select class="g-tgt">${tgtOpts}</select>
        <div style="display:flex;gap:3px;">
          <button class="pixel-btn sm g-up" ${ri === 0 ? 'disabled' : ''}>▲</button>
          <button class="pixel-btn sm g-down" ${ri === h.gambits.length - 1 ? 'disabled' : ''}>▼</button>
        </div>
        <div class="gambit-skill-note">${shortInfo}</div>
      </div>
    `;
  }).join('');


  bodyEl.innerHTML = `
    <div style="background:#efe5d0;border:1.5px solid #bfa67e;border-radius:6px;padding:6px 8px;margin-bottom:8px;display:flex;flex-wrap:nowrap;gap:6px;align-items:center;">
      <span style="font-weight:bold;color:#5c3a16;font-size:12px;white-space:nowrap;">🚩 全隊方針：</span>
      <select id="squadPolicySel" class="pixel-select" style="flex:1;min-width:0;background:#f8f2e4;color:#2b2118;border-color:#9c7d54;font-size:12px;padding:4px 6px;">${policyOpts}</select>
      <span style="font-weight:bold;color:#5c3a16;font-size:12px;white-space:nowrap;margin-left:4px;">進退節奏：</span>
      <select id="squadTempoSel" class="pixel-select" style="flex:1;min-width:0;background:#f8f2e4;color:#2b2118;border-color:#9c7d54;font-size:12px;padding:4px 6px;">${tempoOpts}</select>
    </div>
    <div style="display:flex; align-items:center; flex-wrap:wrap; gap:6px; font-size:12px;">
      <b>走位傾向：</b>
      <select id="gambitModeSel" class="pixel-select" style="background:#f8f2e4;color:#2b2118;border-color:#9c7d54;font-size:12px;">${modeOpts}</select>
      <button id="btnApplyModePreset" class="pixel-btn sm" title="依目前走位傾向自動套用建議 Gambit、空檔與開關">✨ 套用預設</button>
      <span style="margin-left:4px;"><b>空檔行為：</b></span>
      <select id="gambitIdleSel" class="pixel-select" style="flex:1;min-width:140px;background:#f8f2e4;color:#2b2118;border-color:#9c7d54;font-size:12px;">${idleOpts}</select>
    </div>
    <details style="margin:6px 0 4px 0;background:#f5eedc;border:1px dashed #bfa67e;border-radius:5px;padding:4px 8px;">
      <summary style="cursor:pointer;font-size:11.5px;color:#5c3a16;font-weight:bold;">▸ 進階戰術開關（已依走位傾向自動套用，可展開微調）</summary>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">${flagsHtml}</div>
    </details>
    <div id="gambitBehaviorDesc" class="behavior-desc-box">${BEHAVIOR_DESCS[h.behaviorMode] || ''}</div>
    <div style="font-size:12px; color:#5a452e;">由上而下依序判斷（先選技能 ➔ 觸發條件【高耗能技可選囤 AP】➔ 對應目標）：</div>
    ${rulesHtml}
  `;

  document.getElementById('squadPolicySel').addEventListener('change', e => {
    squadTacticsConfig.policy = e.target.value;
    syncLiveBattleGambits(h);
  });
  document.getElementById('squadTempoSel').addEventListener('change', e => {
    squadTacticsConfig.tempo = e.target.value;
    syncLiveBattleGambits(h);
  });
  document.getElementById('gambitModeSel').addEventListener('change', e => {
    h.behaviorMode = e.target.value;
    const d = getDefaultUnitTactics(h.behaviorMode);
    h.survivalDiscipline = d.survivalDiscipline;
    h.idleAction = d.idleAction;
    h.tacticFlags = { ...d.tacticFlags };
    syncLiveBattleGambits(h);
    renderGambitEditor();
  });
  document.getElementById('gambitDiscSel')?.addEventListener('change', e => {
    h.survivalDiscipline = e.target.value;
    syncLiveBattleGambits(h);
  });
  document.getElementById('gambitIdleSel').addEventListener('change', e => {
    h.idleAction = e.target.value;
    syncLiveBattleGambits(h);
  });
  bodyEl.querySelectorAll('.g-flag').forEach(cb => {
    cb.addEventListener('change', e => {
      h.tacticFlags[cb.dataset.flag] = e.target.checked;
      syncLiveBattleGambits(h);
    });
  });
  document.getElementById('btnApplyModePreset').addEventListener('click', () => {
    const d = getDefaultUnitTactics(h.behaviorMode);
    h.survivalDiscipline = d.survivalDiscipline;
    h.idleAction = d.idleAction;
    h.tacticFlags = { ...d.tacticFlags };
    h.gambits = buildBehaviorPresetGambits(h.skills, h.behaviorMode);
    syncLiveBattleGambits(h);
    renderGambitEditor();
  });
  bodyEl.querySelectorAll('.gambit-row').forEach(row => {
    const ri = Number(row.dataset.ri);
    row.querySelector('.g-enable').addEventListener('change', e => { h.gambits[ri].enabled = e.target.checked; syncLiveBattleGambits(h); });
    row.querySelector('.g-cond').addEventListener('change', e => { h.gambits[ri].condition = e.target.value; syncLiveBattleGambits(h); });
    row.querySelector('.g-tgt').addEventListener('change', e => { h.gambits[ri].target = e.target.value; syncLiveBattleGambits(h); });
    row.querySelector('.g-skill').addEventListener('change', e => {
      const nextSk = h.skills.find(s => s.id === e.target.value);
      h.gambits[ri].skillId = e.target.value;
      const selfSk = isSelfBuffSkill(nextSk);
      const pullSk = isPullCtbSkill(nextSk);
      const allySk = isAllySupportSkill(nextSk);
      const isAoe = !!(nextSk && nextSk.aoe_radius > 0);
      const rawCondPool = selfSk ? SELF_GAMBIT_CONDITIONS : (allySk ? ALLY_GAMBIT_CONDITIONS : ENEMY_GAMBIT_CONDITIONS);
      const rawTgtPool = selfSk ? SELF_GAMBIT_TARGETS : (pullSk ? PULL_GAMBIT_TARGETS : (allySk ? ALLY_GAMBIT_TARGETS : ENEMY_GAMBIT_TARGETS));
      const baseConds = isAoe ? rawCondPool : rawCondPool.filter(c => !c.id.startsWith('aoe_'));
      const condPool = [...baseConds, ...getReserveApConditionsForSkill(nextSk)];
      const tgtPool = isAoe ? rawTgtPool : rawTgtPool.filter(t => t.id !== 'max_aoe_enemies');
      if (!condPool.some(c => c.id === h.gambits[ri].condition)) h.gambits[ri].condition = condPool[0].id;
      if (!tgtPool.some(t => t.id === h.gambits[ri].target)) h.gambits[ri].target = tgtPool[0].id;
      syncLiveBattleGambits(h);
      renderGambitEditor();
    });
    row.querySelector('.g-up').addEventListener('click', () => {
      if (ri > 0) {
        [h.gambits[ri - 1], h.gambits[ri]] = [h.gambits[ri], h.gambits[ri - 1]];
        syncLiveBattleGambits(h);
        renderGambitEditor();
      }
    });
    row.querySelector('.g-down').addEventListener('click', () => {
      if (ri < h.gambits.length - 1) {
        [h.gambits[ri + 1], h.gambits[ri]] = [h.gambits[ri], h.gambits[ri + 1]];
        syncLiveBattleGambits(h);
        renderGambitEditor();
      }
    });
  });
  bodyEl.querySelectorAll('.btn-br-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const skid = btn.dataset.skid;
      const brid = btn.dataset.brid;
      const sk = availSkills.find(s => s.id === skid);
      const br = sk?.branches?.find(b => b.id === brid);
      if (!sk || !br) return;
      if (!h.skillBranches) h.skillBranches = {};
      const list = h.skillBranches[skid] || [];
      if (list.includes(brid)) {
        h.skillBranches[skid] = list.filter(x => x !== brid);
      } else {
        // Max 2 branches per skill, max 1 質變 (2-pt), total <= 3 pts
        const curObjs = list.map(id => sk.branches.find(b => b.id === id)).filter(Boolean);
        const curPts = curObjs.reduce((s, o) => s + o.cost, 0);
        const hasCore = curObjs.some(o => o.kind === '質變');
        if (list.length >= 2 || (br.kind === '質變' && hasCore) || (curPts + br.cost > 3)) {
          window.alert('每招最多選 2 個分支（質變限 1 個、總點數上限 3 點），請先取消其他分支！');
          return;
        }
        h.skillBranches[skid] = [...list, brid];
      }
      saveGameProgress();
      renderBuildModal();
    });
  });

  bindSkillTooltips(bodyEl);
}

function syncLiveBattleGambits(hero) {
  saveGameProgress();
  if (!battle) return;
  if (battle.squadTactics?.ally) {
    battle.squadTactics.ally.policy = squadTacticsConfig.policy;
    battle.squadTactics.ally.tempo = squadTacticsConfig.tempo;
    battle.squadTactics.ally.focusCycle = 0; // force refresh
  }
  const u = battle.getUnit(hero.id);
  if (u) {
    u.behaviorMode = hero.behaviorMode;
    u.survivalDiscipline = hero.survivalDiscipline;
    u.idleAction = hero.idleAction;
    u.tacticFlags = { ...(hero.tacticFlags || {}) };
    u.gambits = hero.gambits;
  }
}

document.getElementById('btnMapGambit').addEventListener('click', openGambitEditor);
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
    const leftBack = sp?.left_back || [[4, 6], [4, 5], [4, 7], [4, 4], [4, 8]];
    const rightFront = sp?.right_front || [[9, 6], [9, 5], [9, 7], [9, 4], [9, 8]];
    const rightBack = sp?.right_back || [[10, 6], [10, 5], [10, 7], [10, 4], [10, 8]];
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
    const lBack = sp?.left_back || [[4, 6], [4, 5], [4, 7], [4, 4], [4, 8]];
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

  battle = new BattleSession(currentMap, [...allies, ...enemies], {
    ...opts,
    allySquadPolicy: (isSpectateBattle || isReplayBattle) ? (node.spectateLeftSquad?.squadPolicy || 'balanced') : squadTacticsConfig.policy,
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

function initVisualStates() {
  visualState.clear();
  visualCtb.clear();
  koGhosts = [];
  ctbGlide = null;
  hitStopFrames = 0;
  currentAnim = null;
  for (const u of battle.units) {
    const t = currentMap.tiles.get(coordKey(u.coord));
    const p = hexToPixel(u.col, u.row, t ? t.height : 0);
    if (u.appearance) {
      u.poseSprites = renderPaperDollPoses(u.appearance);
      for (const url of Object.values(u.poseSprites)) preloadSprite(url);
    }
    visualState.set(u.id, {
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
    });
    visualCtb.set(u.id, u.ctb);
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

function startBattleLoop() {
  if (!battle || battle.winner) return;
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
  document.getElementById('btnEditGambit').disabled = true;
  document.getElementById('leftBattleLogCard').style.display = 'flex';
  hintBarEl.textContent = '戰鬥進行中…（切去其他分頁也會在背景繼續自動打完）';

  if (bgIntervalId) clearInterval(bgIntervalId);
  bgIntervalId = setInterval(() => {
    if (!document.hidden || !isRunning || !battle || battle.winner) return;
    // Drain visual queues and step combat cleanly while tab is hidden
    battle.animQueue.length = 0;
    currentAnim = null;
    vfx.clear();
    battle.stepTurn();
    for (const u of battle.units) {
      let vs = visualState.get(u.id);
      const t = currentMap?.tiles.get(coordKey(u.coord));
      if (!vs && t) {
        const p = hexToPixel(u.col, u.row, t.height);
        vs = { x: p.x, y: p.y, hopY: 0, lungeX: 0, lungeY: 0, faceRight: u.faction === 'ally', flash: 0 };
        visualState.set(u.id, vs);
        if (u.sprite) preloadSprite(u.sprite);
      } else if (vs && t) {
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
}

function startRenderLoop() {
  if (rafId) cancelAnimationFrame(rafId);
  const tick = now => {
    updateBattleAndAnimations();
    draw(now);
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

function updateCtbTokenPositions() {
  if (!battle || !ctbTrackTokensEl) return;
  ctbTrackTokensEl.querySelectorAll('.ctb-token').forEach(el => {
    const uid = el.dataset.uid;
    const cVal = visualCtb.has(uid) ? visualCtb.get(uid) : (battle.getUnit(uid)?.ctb ?? 1000);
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
    const vs = visualState.get(u.id);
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
  if (!ctbGlide) updateCtbTokenPositions();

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
      battle.stepTurn();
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
      const points = ev.path.map(step => {
        const t = currentMap.tiles.get(coordKey(offsetToCube(step.col, step.row)));
        return hexToPixel(step.col, step.row, t ? t.height : 0);
      });
      currentAnim = { type: 'move', unitId: ev.unitId, points, progress: 0, speed: 0.14 / Math.max(1, points.length - 1) };
      return;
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

  // Safety-net sync once all animations for this turn have finished
  for (const u of battle.units) {
    const vs = visualState.get(u.id);
    if (!vs) continue;
    if (vs.displayHp !== u.hp) vs.displayHp = u.hp;
    if (vs.displayAlive && !u.alive) triggerVisualKo(u, vs);
    else if (!vs.displayAlive && u.alive) vs.displayAlive = true;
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
    const alive = battle.units.filter(u => u.alive);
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
  if (battle.winner === 'ally' && !activeNode?.isLocalGhostTest && !isArena && !isReplay) {
    recordTavernStageProgress(1);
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

    growthGain = activeNode.type === 'boss' ? 4 : (activeNode.type === 'elite' || activeNode.type === 'ghost' || activeNode.type === 'f2_duke_patrol') ? 2 : 1;
    const cap = getFloorNakedCap(1, currentFloor);
    let cappedAllies = 0;
    for (const h of playerSquad) {
      const g = applyGrowthPoints(h, growthGain, cap);
      if (g.capped) { cappedAllies++; continue; }
      const parts = Object.entries(g.auto).map(([k, v]) => `${k}+${v}`);
      if (g.ev > 0) parts.push(`自由點+${g.ev}`);
      if (parts.length > 0) growthSummary.push(`${h.name}(${parts.join('、')})`);
    }
    if (cappedAllies > 0) {
      growthSummary.push(`${cappedAllies}人已達本層上限(${cap})`);
    }
    // 5+2 Reserve Bench Recovery: benched units gain 0 growth but recover 5% max HP & 5% max MP per battle
    const benchRecovered = [];
    for (const rh of reserveSquad) {
      const hpRec = Math.max(1, Math.round(rh.derived.max_hp * 0.05));
      const mpRec = Math.max(1, Math.round(rh.derived.max_mp * 0.05));
      const oldHp = rh.hp;
      const oldMp = rh.curMp;
      rh.hp = Math.min(rh.derived.max_hp, rh.hp + hpRec);
      rh.curMp = Math.min(rh.derived.max_mp, rh.curMp + mpRec);
      if (rh.hp > oldHp || rh.curMp > oldMp) benchRecovered.push(rh.name);
    }
    if (benchRecovered.length > 0) {
      growthSummary.push(`🪑後備輪休回血魔5%(${benchRecovered.join('、')})`);
    }
    if (hasLogistics) {
      growthSummary.push('📦後勤專家材料+12%');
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

  showPostBattleModal(report, matGain, growthSummary);
}

function showPostBattleModal(report, matGain, growthSummary = []) {
  const isWin = report.winner === 'ally';
  const isEscaped = report.winner === 'escaped';
  const isDraw = report.winner === 'draw';
  const isBoss = activeNode && activeNode.type === 'boss';
  const salvagedMat = !isWin && !isEscaped && !isDraw ? Math.floor(runBag.materials * 0.30) : 0;

  document.getElementById('resTitle').textContent = isEscaped
    ? '🐸 結晶蛙逃走了！'
    : isDraw
      ? '⏳ 達 20 戰場輪次・平局結束'
      : isWin
        ? (isBoss ? `👑 第 ${currentFloor} 層層主討伐成功！` : '🏆 戰鬥勝利！')
        : '🏃 戰敗緊急撤離';

  const growthLine = growthSummary.length > 0 ? ` 實戰成長：${growthSummary.join('、')}。` : '';
  const frogKillWarn = (isWin && activeNode?.type === 'crystal_frog')
    ? ' ⚠️ 結晶蛙臨死前發出共鳴悲鳴——本層第 16 階頭目戰將有【晶背巨蛙王】前來復仇助陣（擊敗可額外獲得材料 +30 與 1 顆界門靈果）！'
    : '';
  const frogBossBonusNote = (isWin && isBoss && activeNode?._hadFrogKing)
    ? ' 🐸 一併擊退復仇助陣的【晶背巨蛙王】，額外奪得界門材料 +30 與界門靈果 × 1！'
    : '';
  document.getElementById('resSubtitle').textContent = isEscaped
    ? '結晶蛙趁著包圍網露出的空隙鑽入裂隙深處，沒能攔下牠的結晶戰利品。'
    : isDraw
      ? `雙方鏖戰滿 20 戰場輪次未分勝負！本趟爬塔強制結束，你們可將先前已累積的 ${runBag.materials} 份界門材料全數帶回公會倉庫。`
      : isWin
        ? (isBoss
            ? `你成功擊倒了【${activeNode?.label || '層主'}】，獲得界門材料 × ${matGain}！${frogBossBonusNote}目前背包共累積 ${runBag.materials} 份界門材料。${growthLine}`
            : `經歷 ${report.turns} 次行動擊退目標，獲得界門材料 × ${matGain}。${frogKillWarn}${growthLine}`)
        : `你們在危急關頭匆忙逃離了界門裂隙……混亂中護住了 30%（${salvagedMat} 份）界門材料帶回公會，已累積的實戰成長全數保留，其餘未撤離戰利品則遺落於裂隙之中。`;

  const maxVal = Math.max(
    1,
    ...report.allies.map(a => Math.max(a.dmgDealt, a.dmgTaken, (a.healDone || 0) + (a.shieldDone || 0)))
  );
  const isArenaOrGhost = activeNode?.type === 'arena' || activeNode?.type === 'ghost' || activeNode?.type === 'replay' || activeNode?.type === 'sandbox' || !!activeNode?.isLocalGhostTest;
  const allyList = (report.allies || []).filter(u => !u.isSummon);
  const enemyList = (report.enemies || []).filter(u => !u.isSummon);
  const allShownUnits = isArenaOrGhost ? [...allyList, ...enemyList] : allyList;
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
      </div>
    `;
  };

  const statsBox = document.getElementById('resStatsBox');
  if (isArenaOrGhost) {
    statsBox.innerHTML = `
      <div style="font-size:11.5px;color:#6b4e2e;margin-bottom:6px;">💡 將滑鼠移至任一角色頭像／名稱上，即可檢視雙方完整六維、核心天賦、個性、配招與裝備。</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:10px;">
        <div>
          <div style="font-weight:bold;color:#2f5a2b;font-size:13px;margin-bottom:5px;">🛡️ 我方出戰數據（${allyList.length} 人）</div>
          ${allyList.map((a, i) => renderStatRowCard(a, 'ally', i)).join('')}
        </div>
        <div>
          <div style="font-weight:bold;color:#8c2a2a;font-size:13px;margin-bottom:5px;">⚔️ 敵方出戰數據（${enemyList.length} 人）</div>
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

  // Post-battle round-by-round battle log review (第 1 輪 / 第 2 輪 / ...)
  const cycleKeys = Object.keys(report.cycleLogs || {}).map(Number).sort((a, b) => a - b);
  if (cycleKeys.length > 0) {
    const reviewId = 'postBattleReviewWrap';
    const tabsHtml = cycleKeys.map((c, idx) =>
      `<button class="pixel-btn sm btn-review-cycle ${idx === 0 ? 'gold' : ''}" data-cycle="${c}" style="padding:2px 8px;font-size:11px;">第 ${c} 輪 (${report.cycleLogs[c].length})</button>`
    ).join(' ');
    document.getElementById('resStatsBox').insertAdjacentHTML('beforeend', `
      <details id="${reviewId}" style="margin-top:10px;background:rgba(44,34,24,0.08);border:1px solid #b89f78;border-radius:6px;padding:8px 10px;">
        <summary style="cursor:pointer;font-weight:bold;color:#4a351e;font-size:13px;">📜 戰後逐輪戰報回顧（共 ${cycleKeys.length} 戰場輪次｜點擊展開）</summary>
        <div style="display:flex;flex-wrap:wrap;gap:5px;margin:8px 0;">${tabsHtml}</div>
        <div id="postBattleReviewBody" style="max-height:190px;overflow-y:auto;font-size:12px;line-height:1.55;background:#faf4e6;border:1px solid #cbb692;border-radius:4px;padding:6px 8px;color:#2b2118;"></div>
      </details>
    `);
    const renderCycle = c => {
      const lines = report.cycleLogs[c] || [];
      document.getElementById('postBattleReviewBody').innerHTML = lines.map((line, i) =>
        `<div style="padding:2px 0;border-bottom:1px dashed #e3d5ba;"><span style="color:#8a6d43;margin-right:6px;">#${i + 1}</span>${line}</div>`
      ).join('') || '<div style="color:#7a654a;">本輪無紀錄</div>';
      document.querySelectorAll(`#${reviewId} .btn-review-cycle`).forEach(btn => {
        btn.classList.toggle('gold', Number(btn.dataset.cycle) === c);
      });
    };
    renderCycle(cycleKeys[0]);
    document.querySelectorAll(`#${reviewId} .btn-review-cycle`).forEach(btn => {
      btn.addEventListener('click', () => renderCycle(Number(btn.dataset.cycle)));
    });
  }

  const actionsEl = document.getElementById('resActions');
  if (activeNode?.type === 'sandbox') {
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
    document.getElementById('resTitle').textContent = isDraw
      ? '📼 遭遇戰報重播：平局'
      : (report.winner === 'ally' ? '📼 遭遇戰報重播：我方派遣隊獲勝！' : '📼 遭遇戰報重播：我方派遣隊戰敗（進入 30 分鐘修整）');
    document.getElementById('resSubtitle').textContent =
      `戰報編號：${rep?.report_id || '-'}｜Seed：${rep?.seed ?? '-'}（0-Token 本地確定性重播，完全隔離遠征進度）。`;
    actionsEl.innerHTML = `
      <button id="btnReplayAgain" class="pixel-btn">🔄 重新重播一次</button>
      <button id="btnReplayBackMailbox" class="pixel-btn gold">📬 返回戰報信箱 ▸</button>
      <button id="btnReplayBackTown" class="pixel-btn">🏰 返回公會大廳</button>
    `;
    document.getElementById('btnReplayAgain').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      if (rep) startReplayFromReport(rep);
    });
    document.getElementById('btnReplayBackMailbox').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      openTown('📼 戰報重播結束。');
      openDispatchModal('mailbox');
    });
    document.getElementById('btnReplayBackTown').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      openTown('📼 戰報重播結束，已返回公會大廳。');
    });
  } else if (activeNode?.type === 'arena') {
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
      actionsEl.innerHTML = `
        <button id="btnRunExtractTown" class="pixel-btn">🏰 安全撤離回公會（戰利品入庫）</button>
        <button id="btnDescendFloor2" class="pixel-btn gold">🔥 繼續深入第 2 層《密林入侵帶》（1.35× 材料・上限 182）▸</button>
      `;
      document.getElementById('btnDescendFloor2').addEventListener('click', () => {
        document.getElementById('resultModal').classList.remove('open');
        guildVault.bossClears++;
        saveGameProgress();
        startNewFloorRun(2, true);
      });
    } else {
      actionsEl.innerHTML = `<button id="btnRunExtractTown" class="pixel-btn gold">👑 征服第 2 層！凱旋回邊境公會（戰利品入庫）▸</button>`;
    }
    document.getElementById('btnRunExtractTown').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      const burialBonus = runBag.buriedFallenF1 ? 15 : 0;
      guildVault.materials += runBag.materials + burialBonus;
      guildVault.fruits += runBag.fruits;
      guildVault.bossClears++;
      const burialNote = burialBonus > 0 ? `（另外，你在舊戰場安葬的冒險者遺族派人送來謝禮 +${burialBonus} 界門材料！）` : '';
      openTown(`🎉 安全撤離成功！帶回 ${runBag.materials} 份界門材料${runBag.fruits > 0 ? `與 ${runBag.fruits} 顆界門靈果` : ''}存入公會倉庫！${burialNote}`, true);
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
    actionsEl.innerHTML = `<button id="btnBackToMap" class="pixel-btn gold">返回爬塔路線圖 ▸</button>`;
    document.getElementById('btnBackToMap').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      showScene('map');
      renderTowerMap();
    });
  } else {
    actionsEl.innerHTML = `<button id="btnDefeatToTown" class="pixel-btn gold">🏰 帶著搶救出的 ${salvagedMat} 份材料逃回公會 ▸</button>`;
    document.getElementById('btnDefeatToTown').addEventListener('click', () => {
      document.getElementById('resultModal').classList.remove('open');
      guildVault.materials += salvagedMat;
      openTown(`你們匆忙逃回了邊境公會！搶救出的 ${salvagedMat} 份界門材料已存入倉庫，本趟累積的實戰成長也全數保留！`, true);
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
    return `${u.name}（${bmLabel}）\n生命 ${u.hp}/${u.maxHp} ｜ 魔力 ${u.curMp}/${u.maxMp} ｜ AP ${u.ap}\n物攻 ${d.phys_atk} / 魔攻 ${d.mag_atk} ｜ 物防 ${d.phys_def} / 魔防 ${d.mag_def}\n暴擊 ${d.crit_rate}% ｜ 閃避 ${d.dodge_pct}% ｜ 速度 ${d.ctb_speed}\n個性：${pers}\n技能：${sks}${statusLine}`;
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
    return `🎯【方針洞察】${u.name}（${bmLabel}）\n敵隊方針：${tacStr}\n生命 ${u.hp}/${u.maxHp} ｜ 魔力 ${u.curMp}/${u.maxMp}\n招式與特質：???（需最高 PER ≥ ${enemyAgi + 20} 看穿）${statusLine}`;
  }

  // Tier 3: +20 ~ +54 (Skills & Traits Revealed)
  const tierTrait = u.boss ? '👑 霸主威嚴（+25抗控・免疫位移）' : (u.elite || activeNode?.type === 'elite') ? '💀 菁英抗控（+15抗控）' : '一般魔物';
  if (delta < 55) {
    return `📜【招式看穿】${u.name}（${bmLabel}）\n敵隊方針：${tacStr} ｜ ${tierTrait}\n生命 ${u.hp}/${u.maxHp} ｜ 魔力 ${u.curMp}/${u.maxMp}\n個性：${pers}\n技能：${sks}\n精準雙防／紀律：???（需最高 PER ≥ ${enemyAgi + 55} 完全透視）${statusLine}`;
  }

  // Tier 4: >= +55 (Full Clairvoyance)
  const discStr = DISC_MAP[u.survivalDiscipline] || '見好就收';
  return `🔮【完全透視】${u.name}（${bmLabel}｜${discStr}）\n敵隊方針：${tacStr} ｜ ${tierTrait}\n生命 ${u.hp}/${u.maxHp} ｜ 魔力 ${u.curMp}/${u.maxMp} ｜ AP ${u.ap}\n物攻 ${d.phys_atk} / 魔攻 ${d.mag_atk} ｜ 物防 ${d.phys_def} / 魔防 ${d.mag_def}\n暴擊 ${d.crit_rate}% ｜ 閃避 ${d.dodge_pct}% ｜ 速度 ${d.ctb_speed}\n個性：${pers}\n技能：${sks}${statusLine}`;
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

  const renderRow = u => `
    <div class="unit-row ${u.id === selectedUnitId ? 'selected' : ''} ${u.alive ? '' : 'dead'}" data-uid="${u.id}" style="${(canDeploySwap && selectedSwapReserveId && u.faction === 'ally') ? 'outline:1.5px dashed #ffd666;cursor:pointer;' : ''}" data-skill-tip="${formatUnitHoverTooltip(u).replace(/"/g, '&quot;')}">
      <img src="${u.sprite}" alt="${u.name}" />
      <div class="unit-info">
        <div class="unit-name" style="color:${u.faction === 'ally' ? '#8de08f' : '#f08a8a'}">${u.name}${u.shield > 0 ? ` 🛡️${u.shield}` : ''}</div>
        <div class="unit-sub">HP ${u.hp}/${u.maxHp} ｜ MP ${u.curMp} ｜ <span style="color:#ffd666;font-weight:bold;">AP ${u.ap}</span></div>
      </div>
    </div>
  `;
  const deployReserveHtml = canDeploySwap
    ? `<div style="margin-top:8px;padding-top:6px;border-top:1px dashed #6b5a42;">
         <div style="font-size:11px;color:#ffd666;margin-bottom:4px;">🪑 戰前後備（點選後再點上方隊員互換）：</div>
         ${reserveSquad.map(rh => `
           <div class="unit-row btn-deploy-reserve ${selectedSwapReserveId === rh.id ? 'selected' : ''}" data-rhid="${rh.id}" style="cursor:pointer;border-color:${selectedSwapReserveId === rh.id ? '#ffd666' : '#5c4d38'};background:rgba(60,48,30,0.65);">
             <img src="${rh.sprite}" alt="${rh.name}" />
             <div class="unit-info">
               <div class="unit-name" style="color:#ffd666;">🪑 ${rh.name}</div>
               <div class="unit-sub">HP ${rh.hp}/${rh.derived.max_hp} ｜ MP ${rh.curMp}</div>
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

  // Top Horizontal Dynamic CTB Portrait Track
  const aliveSorted = battle.units
    .filter(u => u.alive)
    .sort((a, b) => b.ctb - a.ctb);
  ctbTrackTokensEl.innerHTML = aliveSorted.map((u, idx) => {
    const cVal = visualCtb.has(u.id) ? visualCtb.get(u.id) : u.ctb;
    const pct = Math.max(0, Math.min(100, ((1120 - cVal) / 1120) * 100));
    const isAct = u.id === battle.activeUnitId && isRunning;
    const ck = getUnitCastKind(u);
    const badgeHtml = ck === 'charge'
      ? '<span class="ctb-badge" title="蓄力中">⚔️</span>'
      : (ck === 'spell' ? '<span class="ctb-badge" title="詠唱中">🔮</span>' : '');
    return `
      <div class="ctb-token ${u.faction} ${isAct ? 'active' : ''}" data-uid="${u.id}" style="left:${pct.toFixed(1)}%; z-index:${idx + 2};" title="${u.name}">
        <img src="${u.sprite}" alt="${u.name}" />
        ${badgeHtml}
      </div>
    `;
  }).join('');

  ctbTrackTokensEl.querySelectorAll('.ctb-token').forEach(el => {
    el.addEventListener('click', () => {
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
    let vs = visualState.get(u.id);
    if (!vs) {
      const ut = currentMap?.tiles.get(coordKey(u.coord));
      if (!ut) continue;
      const p = hexToPixel(u.col, u.row, ut.height);
      vs = { x: p.x, y: p.y, hopY: 0, lungeX: 0, lungeY: 0, faceRight: u.faction === 'ally', flash: 0 };
      visualState.set(u.id, vs);
      if (u.sprite) preloadSprite(u.sprite);
    }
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
      const breath = 1 + Math.sin(now * 0.0045 + vs.phase) * 0.032;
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

// ================= DUAL-TAB IN-RUN BACKPACK MODAL (#3) =================
let currentBagTab = 'loot';

function openBagModal(tab = 'loot') {
  currentBagTab = tab;
  renderBagModal();
  document.getElementById('bagModal').classList.add('open');
}

function renderBagModal() {
  document.querySelectorAll('#bagTabs .gambit-tab').forEach(b => {
    b.classList.toggle('active', b.dataset.btab === currentBagTab);
  });
  const bodyEl = document.getElementById('bagBody');

  if (currentBagTab === 'loot') {
    bodyEl.innerHTML = `
      <div class="equip-slot-row">
        <div>
          <b>📦 界門材料 × ${runBag.materials}</b>
          <div style="font-size:11px;color:#5a452e;">通關層主安全撤離 100% 入庫（戰敗緊急撤離可搶救 30%），用於主城魔導作坊鍛造裝備。</div>
        </div>
      </div>
      <div class="equip-slot-row">
        <div>
          <b>🍎 界門靈果 × ${runBag.fruits}</b>
          <div style="font-size:11px;color:#5a452e;">可現場餵給主力隊員（主屬性永久 +3），或背回公會給替補新人服用。</div>
        </div>
        ${runBag.fruits > 0 ? `<button id="btnBagEatFruit" class="pixel-btn sm gold">現場服用 (+3)</button>` : ''}
      </div>
    `;
    const eatBtn = document.getElementById('btnBagEatFruit');
    if (eatBtn) {
      eatBtn.addEventListener('click', () => {
        if (runBag.fruits <= 0 || playerSquad.length === 0) return;
        const cap = getFloorNakedCap(1, currentFloor);
        const h = playerSquad.find(u => getHeroGrowthSum(u) < cap) || playerSquad[0];
        const g = applyGrowthPoints(h, 3, cap);
        if (g.capped) {
          alert(`全隊皆已達本層裸體總和上限（${cap}），靈果將保留在背包內待帶回公會給新人或深層使用！`);
          return;
        }
        runBag.fruits--;
        saveGameProgress();
        renderBagModal();
        renderTowerMap();
      });
    }
  } else {
    const dummyQty = runBag.satchel?.decoy_dummy || 0;
    const vineQty = runBag.satchel?.toxic_vine_trap || 0;
    const eyeQty = runBag.satchel?.insight_eye || 0;
    const bombQty = runBag.satchel?.construction_bomb || 0;
    bodyEl.innerHTML = `
      <div class="equip-slot-row">
        <div style="flex:1;">
          <b>🪆 假人誘餌 × ${dummyQty}</b>
          <div style="font-size:11px;color:#5a452e;">啟用後，下一次進入非頭目魔物節點可直接無傷繞過（對頭目與野生玩家無效；出塔清空）。</div>
        </div>
        <button id="btnUseDummy" class="pixel-btn sm gold" ${dummyQty <= 0 || runBag.skipNextPveBattle ? 'disabled' : ''}>
          ${runBag.skipNextPveBattle ? '已部署' : '部署誘餌'}
        </button>
      </div>
      <div class="equip-slot-row">
        <div style="flex:1;">
          <b>🌿 腐化毒藤陷阱 × ${vineQty}</b>
          <div style="font-size:11px;color:#5a452e;">啟用後，下一場魔物戰開局使全體敵人附加 1 輪【實體束縛】與 2 層【中毒】（出塔清空）。</div>
        </div>
        <button id="btnUseVine" class="pixel-btn sm gold" ${vineQty <= 0 || runBag.nextBattleEnemyRootPoison ? 'disabled' : ''}>
          ${runBag.nextBattleEnemyRootPoison ? '已備妥' : '佈置陷阱'}
        </button>
      </div>
      <div class="equip-slot-row">
        <div style="flex:1;">
          <b>👁️ 洞察之眼 × ${eyeQty}</b>
          <div style="font-size:11px;color:#5a452e;">啟用後，下一場 PvE 非幽靈戰無視感知差額，強制解鎖最高階【🔮 完全透視】（出塔清空）。</div>
        </div>
        <button id="btnUseEye" class="pixel-btn sm gold" ${eyeQty <= 0 || runBag.nextBattleFullScout ? 'disabled' : ''}>
          ${runBag.nextBattleFullScout ? '已啟動' : '啟動洞察'}
        </button>
      </div>
      <div class="equip-slot-row">
        <div style="flex:1;">
          <b>🧨 工地爆破包 × ${bombQty}</b>
          <div style="font-size:11px;color:#5a452e;">啟用後，下一場 PvE 開局震碎所有脆弱平台並使敵全體【失衡】+100（對野生玩家無效；出塔清空）。</div>
        </div>
        <button id="btnUseBomb" class="pixel-btn sm gold" ${bombQty <= 0 || runBag.nextBattleConstructionBomb ? 'disabled' : ''}>
          ${runBag.nextBattleConstructionBomb ? '已埋設' : '埋設爆破'}
        </button>
      </div>
    `;
    document.getElementById('btnUseDummy').addEventListener('click', () => {
      if ((runBag.satchel?.decoy_dummy || 0) <= 0 || runBag.skipNextPveBattle) return;
      runBag.satchel.decoy_dummy--;
      runBag.skipNextPveBattle = true;
      renderBagModal();
      renderTowerMap();
    });
    document.getElementById('btnUseVine').addEventListener('click', () => {
      if ((runBag.satchel?.toxic_vine_trap || 0) <= 0 || runBag.nextBattleEnemyRootPoison) return;
      runBag.satchel.toxic_vine_trap--;
      runBag.nextBattleEnemyRootPoison = true;
      renderBagModal();
      renderTowerMap();
    });
    document.getElementById('btnUseEye').addEventListener('click', () => {
      if ((runBag.satchel?.insight_eye || 0) <= 0 || runBag.nextBattleFullScout) return;
      runBag.satchel.insight_eye--;
      runBag.nextBattleFullScout = true;
      renderBagModal();
      renderTowerMap();
    });
    document.getElementById('btnUseBomb').addEventListener('click', () => {
      if ((runBag.satchel?.construction_bomb || 0) <= 0 || runBag.nextBattleConstructionBomb) return;
      runBag.satchel.construction_bomb--;
      runBag.nextBattleConstructionBomb = true;
      renderBagModal();
      renderTowerMap();
    });
  }
}

document.getElementById('btnOpenBag').addEventListener('click', () => openBagModal('loot'));
document.getElementById('btnCloseBag').addEventListener('click', () => {
  document.getElementById('bagModal').classList.remove('open');
});
document.querySelectorAll('#bagTabs .gambit-tab').forEach(btn => {
  btn.addEventListener('click', () => openBagModal(btn.dataset.btab));
});

// ================= IN-GAME CODEX (PLAYER-FACING HANDBOOK) =================
const CODEX_PAGES = {
  stats: `
    <div class="codex-section">
      <h4>六大基礎素質說明</h4>
      <b>STR（力量）</b>：<b>物理攻擊唯一素質來源（×2.6）</b>，同時提升物理防禦、物理暴擊傷害與物理格擋率。<br/>
      <b>AGI（敏捷）</b>：大幅提升行動條跑速、移動步數與閃避率（微量暴擊 +0.08%/點，不加物攻）。<br/>
      <b>CON（體質）</b>：大幅提升最大生命值、物理防禦、受擊韌性（減傷）與異常抗性。<br/>
      <b>PER（感知）</b>：<b>暴擊率主要來源（+0.48%/點）</b>，同時提升命中率、魔法防禦與行動條跑速。<br/>
      <b>MAG（魔力）</b>：<b>魔法攻擊唯一素質來源（×2.6）</b>，同時提升最大魔力（MP）、魔法防禦與法術暴擊傷害。<br/>
      <b>CHA（魅力）</b>：大幅提升治療與護盾量、每輪魔力回復與異常抗性。
    </div>
    <div class="codex-section">
      <h4>潛力等級與技能解鎖</h4>
      每位冒險者都有天生的潛力等級（D ～ S），代表長期成長上限。<br/>
      無職業綁定：只要隊員的基礎素質達標，就能自然習得對應流派的招式並自由搭配戰術（Gambit）。
    </div>
  `,
  combat: `
    <div class="codex-section">
      <h4>動態行動跑條（CTB）</h4>
      戰場上方橫條即為即時行動順序：頭像跑到最右側「⚔️ 行動」線時輪到該單位出手。出手越耗 AP，下次輪到自己的間隔越長；每當有人行動結束，場上其餘單位都會微幅往前推進。
    </div>
    <div class="codex-section">
      <h4>方位背刺與高低差</h4>
      • <b>正面受擊</b>：1.0× 傷害 ｜ <b>側翼命中</b>：1.3× 傷害 ｜ <b>正背後偷襲</b>：1.5× 傷害！<br/>
      • <b>居高臨下</b>：站上高台（+1）攻擊低處敵人可獲得傷害加成與遠程射程延長。
    </div>
    <div class="codex-section">
      <h4>六大森林地形與擊退撞牆</h4>
      • <b>草叢</b>：站在其中獲得 +10% 額外閃避。<br/>
      • <b>高台／脆弱木台</b>：提供高度優勢；脆弱木台承受重擊會崩塌。<br/>
      • <b>淺灘</b>：涉水移動消耗較多步數。<br/>
      • <b>古木巨柱</b>：完全阻擋移動與直射視線；將敵人擊退撞上巨柱（或讓衝鋒中的頭目撞柱）會造成額外碰撞傷並觸發【失衡／暈眩】！
    </div>
  `,
  status: `
    <div class="codex-section">
      <h4>三大持續傷害異常（皆受異常抗性減傷）</h4>
      • <b>🔥 點燃</b>：固定扣除目標 <b>5% 最大生命</b>（持續 3 輪），專燒高血量重裝頭目。<br/>
      • <b>🩸 流血</b>：依施加者的<b>物理攻擊</b>結算傷害（持續 3 輪）；除了輪初結算，目標每次移動或被擊退都會再觸發 1 次流血傷！<br/>
      • <b>☠️ 中毒</b>：可疊加至最高 <b>10 層</b>，依施加者的敏捷／魔力計算每層傷害；輪初結算後層數 -1（越疊越痛、先打先消）。
    </div>
    <div class="codex-section">
      <h4>常見控制與戰術狀態</h4>
      • <b>💫 失衡</b>：行動條立刻往後退 10%（+100 軌距）。<br/>
      • <b>💫 暈眩</b>：輪到自己時直接跳過整個回合。<br/>
      • <b>🛡️ 破甲</b>：物理防禦降低 25%（持續 2 輪）。<br/>
      • <b>🛡️ 堅守</b>：進入防禦態勢，大幅減免下次承受的物理傷害。
    </div>
  `,
  tower: `
    <div class="codex-section">
      <h4>橫向 13 階界門爬塔</h4>
      • <b>第 1–11 階</b>：自由選擇推進路線（⚔️ 普通魔物／💀 菁英強敵／❓ 未知事件／🔥 營火休整）。<br/>
      • <b>第 12 階（固定安全營火）</b>：層主前的絕對安全點，可安心回血回魔、調整戰術與服用靈果。<br/>
      • <b>第 13 階（層主頭目）</b>：擊敗【誓木狂犬】後可將本趟界門材料與靈果安全帶回公會倉庫！
    </div>
    <div class="codex-section">
      <h4>血魔延續與營火陌生小隊</h4>
      • 單趟爬塔中，每場戰鬥結束的殘血與魔力會<b>直接延續到下一階</b>。<br/>
      • 一般營火（非第 12 階）偶爾會遇見其他公會的「陌生冒險小隊」：可選擇<b>偷襲、和平合作（共享 +5% 材料收益）或棄 10% 材料抽身</b>。<br/>
      • 若不幸在界門中戰敗，小隊會撤回邊境公會休養滿血（僅遺失本趟未撤離的戰利品），可在公會重新整補或招募新夥伴再戰！
    </div>
  `,
};

function renderCodexSkillsTab() {
  const bodyEl = document.getElementById('codexBody');
  const catOpts = `<option value="all">全部 6 大分類（90 招）</option>` +
    SKILL_CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join('');
  const wpOpts = `<option value="all">全部武器（不限）</option>` +
    WEAPON_TYPES.map(w => `<option value="${w.id}">持「${w.label}」可用</option>`).join('');
  bodyEl.innerHTML = `
    <div style="font-size:11.5px;color:#5a452e;margin-bottom:8px;line-height:1.5;">
      <b>武器約束規則：</b>遠程戰技限戰弓／重弩（法杖不可）；武器戰技限近戰武器；體術戰技、傷害法術、輔助法術與通用輔助戰技<b>完全不限武器</b>；另有 5 招專武（毒刃、裂地飛斧、雄心重盾、瞄準、重座砲台）。換武器不洗技能，僅暫停不符約束之招式。
    </div>
    <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px; align-items:center;">
      <select id="codexSkCat" class="pixel-select" style="background:#f8f2e4;color:#2b2118;border-color:#9c7d54;">${catOpts}</select>
      <select id="codexSkWp" class="pixel-select" style="background:#f8f2e4;color:#2b2118;border-color:#9c7d54;">${wpOpts}</select>
      <input id="codexSkSearch" type="text" placeholder="搜尋技能名稱或關鍵字…" style="flex:1;min-width:150px;padding:5px 8px;border:1.5px solid #9c7d54;border-radius:4px;background:#f8f2e4;color:#2b2118;font-size:12px;" />
    </div>
    <div id="codexSkList" style="display:flex; flex-direction:column; gap:8px;"></div>
  `;
  const renderList = () => {
    const cat = document.getElementById('codexSkCat').value;
    const wp = document.getElementById('codexSkWp').value;
    const kw = (document.getElementById('codexSkSearch').value || '').trim();
    const list = HERO_STARTER_SKILLS.filter(s => {
      if (cat !== 'all' && s.category !== cat) return false;
      if (wp !== 'all' && !isSkillUsableWithWeapon(s, wp)) return false;
      if (kw && !s.name.includes(kw) && !(s.fullDesc || s.desc || '').includes(kw) && !(s.weaponRuleLabel || '').includes(kw)) return false;
      return true;
    });
    document.getElementById('codexSkList').innerHTML = list.map(s => {
      const req = s.reqStats
        ? Object.entries(s.reqStats).map(([k, v]) => `${k}≥${v}`).join(' + ')
        : (s.reqStat ? `${s.reqStat}≥${s.reqVal || 0}` : '無門檻');
      const cost = `${s.ap || 1} AP${s.mp ? ` / ${s.mp} MP` : ''}${s.cd ? ` / CD ${s.cd}` : ''}｜${s.range ? `射程 ${s.range}` : '自身'}`;
      const catTag = `<span style="background:#e7dcc6;color:#5c3a16;border:1px solid #bfa67e;border-radius:4px;padding:1px 6px;font-size:11px;font-weight:bold;">${s.category || '戰技'}｜${s.weaponRuleLabel || '不限武器'}</span>`;
      const brHtml = (s.branches || []).length > 0
        ? `<div style="margin-top:6px;padding-top:5px;border-top:1px dashed #bfa67e;font-size:11px;color:#4a3a26;">` +
          s.branches.map(b => {
            const isMorph = b.kind === '質變';
            const col = isMorph ? '#6b2fa0' : '#2d6a2e';
            return `<div>• <b style="color:${col};">[${b.kind}｜${b.cost}點] ${b.name}</b>：${b.desc || ''}</div>`;
          }).join('') +
          `</div>`
        : '';
      return `
        <div class="codex-section" style="padding:8px 10px;">
          <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px;align-items:center;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <b style="font-size:13px;color:#5c3a16;">【${s.name}】</b>
              ${catTag}
            </div>
            <span style="font-size:11px;color:#6e522e;">${cost} ｜ 門檻：${req}</span>
          </div>
          <div style="font-size:12px;margin-top:4px;line-height:1.6;">${s.fullDesc || s.desc || ''}</div>
          ${brHtml}
        </div>
      `;
    }).join('') || '<div style="color:#6e522e;padding:10px;">找不到符合條件的技能。</div>';
  };
  document.getElementById('codexSkCat').addEventListener('change', renderList);
  document.getElementById('codexSkWp').addEventListener('change', renderList);
  document.getElementById('codexSkSearch').addEventListener('input', renderList);
  renderList();
}

function renderCodexDynamicTab(tab) {
  const bodyEl = document.getElementById('codexBody');
  if (tab === 'talents') {
    const ksList = CORE_KEYSTONES.map(k => {
      const reqStr = k.reqStats
        ? Object.entries(k.reqStats).map(([s, v]) => `${s}≥${v}`).join(' + ')
        : `${k.reqStat}≥${k.reqVal}`;
      return `<div style="padding:5px 0;border-bottom:1px dashed #cbb692;"><b>✨ ${k.name}</b> <span style="font-size:11px;color:#6e522e;">（裸體門檻：${reqStr}）</span><br/><span style="font-size:12px;">${k.desc}</span></div>`;
    }).join('');
    const persList = PERSONALITIES.map(p =>
      `<div style="padding:4px 0;border-bottom:1px dashed #cbb692;"><b>${p.rare ? '🌟 ' : '• '}【${p.name}】</b>${p.negative ? ' <span style="color:#a82a2a;font-size:11px;">(雙面刃)</span>' : ''}：${p.desc}</div>`
    ).join('');
    bodyEl.innerHTML = `
      <div class="codex-section">
        <h4>核心天賦盤（全 21 顆｜槽位解鎖：裸體總和 150 / 250 / 330；第 3 顆為 S 級專屬終局特權）</h4>
        <div style="font-size:12px;margin-bottom:6px;">依角色前三高裸體素質自動浮現候選天賦，可在公會免費切換。</div>
        ${ksList}
      </div>
      <div class="codex-section">
        <h4>純戰鬥個性字典（全 10 種）</h4>
        ${persList}
      </div>
    `;
    return;
  }
  if (tab === 'forge') {
    const tierRows = [
      `<tr><td><b>T0 破銅爛鐵</b></td><td>初心者自帶</td><td>無</td><td>+1</td><td>0（拆解 0）</td><td>0%</td></tr>`,
      ...FORGE_TIERS.map(t => `<tr><td><b style="color:${t.color};background:#232b24;padding:1px 5px;border-radius:3px;">${t.name}</b></td><td>Lv.${t.reqRepLv}</td><td>${t.reqNakedSum > 0 ? `≥ ${t.reqNakedSum}` : '無'}</td><td>+${t.baseRange[0]}～${t.baseRange[1]}</td><td>${t.cost} 材（拆解 +${Math.round(t.cost * 0.3)}）</td><td>${Math.round((t.weakChance + t.strongChance) * 100)}%</td></tr>`),
    ].join('');
    const slotLabels = { weapon: '⚔️ 武器', armor: '🛡️ 護甲', helmet: '🪖 頭盔', boots: '👢 鞋履', accessory: '💍 飾品' };
    const affList = SPECIAL_AFFIXES.map(a =>
      `<div style="padding:4px 0;border-bottom:1px dashed #cbb692;"><b>${slotLabels[a.slot] || ''}【${a.name}】</b> <span style="font-size:11px;color:${a.tier === 'strong' ? '#7a2fa0' : '#2d6a2e'};">[${a.tier === 'strong' ? '強詞' : '弱詞'}｜裸體 ${a.reqStat}≥${a.reqVal}]</span>：${a.desc}</div>`
    ).join('');
    bodyEl.innerHTML = `
      <div class="codex-section">
        <h4>T0～T7 鍛造品質階梯（對應 7 區／公會聲望 Lv.1–7）</h4>
        <table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:6px;">
          <thead><tr style="border-bottom:2px solid #9c7d54;text-align:left;"><th>品質</th><th>解鎖</th><th>穿戴裸體</th><th>基礎素質</th><th>材料</th><th>詞綴率</th></tr></thead>
          <tbody>${tierRows}</tbody>
        </table>
        <div style="font-size:11px;color:#5a452e;margin-top:6px;">※ 物理武器不出魔攻、法杖不出物攻；三種防具（重鎧／皮甲／法袍）同預算且皆 <b>0 扣敏</b>，依材質分流詞條池。武器與飾品低機率骰出三軌稀有衍生詞：<b>★物穿%</b>（物理武／飾）、<b>★法穿%</b>（法杖／飾）、<b>★續療%</b>（法杖／飾，抵銷單輪治療遞減與怪物減療折損，最高還原至 100%）。</div>
      </div>
      <div class="codex-section">
        <h4>六大武器類型・天生被動特性（0-Token）</h4>
        <div style="font-size:12px;line-height:1.6;">
          • <b>戰刃／輕兵【破陣重擊・戰鬥狂熱】</b>：普攻與武器戰技對護盾傷害 +35%、對【態勢】目標 +10%；近戰直接傷害回復本次傷害 8% 生命。<br/>
          • <b>單手劍盾【持盾守勢】</b>：基礎格擋率 +8%，格擋成功時回復自身 3% 失去生命（保底 +1）。<br/>
          • <b>長槍／戰戟【長柄刺擊】</b>：普攻與武器戰技近戰射程 +1（共 2 格），隔格攻擊不觸發近身反擊。<br/>
          • <b>雙匕／短刃【背刺穿隙】</b>：對敵方側背／正背攻擊時，額外無視目標 15% 物理防禦。<br/>
          • <b>戰弓／輕弩【強弓勁弩】</b>：全距離物理攻擊依目標有效物防越低傷害越高，額外增傷 45% × (100 / (100 + 有效物防))²。<br/>
          • <b>法杖／魔導書【魔導共鳴】</b>：普攻為魔法傷害（不可物理格擋），且普攻命中時回復自身 3% 失去魔力（保底 +1）。
        </div>
      </div>
      <div class="codex-section">
        <h4>5 部位特殊詞綴總表（全 20 條｜1:1 裸體承載：強詞 60 / 弱詞 45）</h4>
        ${affList}
      </div>
    `;
    return;
  }
  if (tab === 'tower') {
    const repRows = GUILD_REP_CURVES.map(c =>
      `<tr><td><b>${c.title}</b></td><td>${c.d}%</td><td>${c.c}%</td><td>${c.b}%</td><td>${c.a}%</td><td>${c.s > 0 ? c.s + '%' : '🔒未解鎖'}</td></tr>`
    ).join('');
    bodyEl.innerHTML = `
      <div class="codex-section">
        <h4>橫向 16 階界門爬塔與 ⛺ 休息處</h4>
        • <b>第 1–14 階</b>：自由選擇推進路線（⚔️ 魔物／💀 菁英／❓ 事件／⛺ 休息處，中途第 5–6 階與第 10–11 階各約 1 處火堆），相鄰路線絕不連出兩個休息處或兩個菁英。<br/>
        • <b>第 15 階（安全休息處）</b>：層主前的絕對安全帳棚（0% 入侵），可於「紮營休整（全員回 30% 血 / 20% 魔）」與「潛心修練（全隊 +2 成長點）」二選一。<br/>
        • <b>第 16 階（層主頭目）</b>：擊敗該層層主安全帶回全部界門材料與靈果；若不幸戰敗撤退，仍可保底帶回 <b>30% 材料</b>與本趟已累積之實戰成長！<br/>
        • <b>5＋2 遠征後備制（7 選 5）</b>：開局先招 5 人，進入公會後可於名冊額外編入最多 <b>2 名後備</b>隨隊入塔；於爬塔地圖列點擊後備即可與主力互換。僅實際上場的 5 人獲得實戰成長，坐板凳後備每過 1 場勝戰自動回復 <b>5% 生命與 5% 魔力</b>。<br/>
        • <b>樓層裸體總和硬上限（防卡層農怪）</b>：全遊戲 7 區 × 4 層採等差階梯 <b>175 ➔ 365</b>（每深入 1 層 +7、每大區 +28：第 1 區 175/182/189/196 … 第 7 區 343/350/357/365）。達當層上限後該層戰鬥成長＝0（仍可帶隊內新人成長與刷材料），靈果亦受已解鎖最高樓層上限約束。
      </div>
      <div class="codex-section">
        <h4>邊境酒館・公會聲望招募機率表（防 F5 重刷鎖定）</h4>
        <div style="font-size:12px;margin-bottom:5px;">首輪創始酒館保底 1 名 A 級（僅限該名）；遊戲中每次出征歸來自動換新一批冒險者。</div>
        <table style="width:100%;border-collapse:collapse;font-size:12px;">
          <thead><tr style="border-bottom:2px solid #9c7d54;text-align:left;"><th>聲望等級</th><th>D 級</th><th>C 級</th><th>B 級</th><th>A 級</th><th>S 級</th></tr></thead>
          <tbody>${repRows}</tbody>
        </table>
      </div>
    `;
    return;
  }
  bodyEl.innerHTML = CODEX_PAGES[tab] || CODEX_PAGES.stats;
}

function openCodex(tab = 'stats') {
  if (tab === 'skills') {
    renderCodexSkillsTab();
  } else {
    renderCodexDynamicTab(tab);
  }
  document.querySelectorAll('#codexTabs .gambit-tab').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  document.getElementById('codexModal').classList.add('open');
}

document.querySelectorAll('.btn-open-codex').forEach(btn => {
  btn.addEventListener('click', () => openCodex('stats'));
});
document.querySelectorAll('#codexTabs .gambit-tab').forEach(btn => {
  btn.addEventListener('click', () => openCodex(btn.dataset.tab));
});
document.getElementById('btnCloseCodex').addEventListener('click', () => {
  document.getElementById('codexModal').classList.remove('open');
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
  // Asynchronously merge real-player cloud ghost squads from Supabase unified pool (non-blocking, offline-safe)
  fetchCloudGhostSquads(50).then(cloudList => {
    if (cloudList.length > 0) npcGhostSquads = [...cloudList, ...npcGhostSquads];
  }).catch(() => {});

  if (loadGameProgress()) {
    if (!tryRestoreActiveTowerRun()) {
      openTown('歡迎回到邊境公會！已自動載入你上次的公會名冊與倉庫進度。');
    }
  } else {
    renderIntro();
    showScene('intro');
  }
}

// ================= GUILD ARENA (5 SYMMETRIC MAPS + RL TOP 16 + GHOST ROOM CODE) =================
const ARENA_MAP_POOL = [
  'map_campfire_rest',
  'map_arena_twin_hills',
  'map_arena_pillar_ruins',
  'map_arena_shallow_bridges',
  'map_arena_central_citadel',
];
let arenaTop16Cache = null;

function pickArenaMapId() {
  const sel = document.getElementById('arenaMapSelect')?.value || 'random';
  if (sel !== 'random') return sel;
  return ARENA_MAP_POOL[Math.floor(Math.random() * ARENA_MAP_POOL.length)];
}

function encodeMySquadRoomCode() {
  const floor = Math.max(1, guildVault.maxUnlockedFloor || currentFloor || 2);
  const maxTier = Math.max(0, ...playerSquad.flatMap(h => Object.values(h.equipment || {}).map(e => e?.tier || 0)));
  return encodeArenaShareCode({
    floor,
    name: `${guildVault.guildName || '邊境冒險者公會'}（${playerSquad.map(h => h.name).slice(0, 2).join('、')}等）`,
    policy: squadTacticsConfig.policy,
    tempo: squadTacticsConfig.tempo,
    gearTier: maxTier,
    members: playerSquad.map(h => ({
      name: h.name,
      role: h.name,
      weaponType: h.equipment?.weapon?.weaponType || h.appearance?.weaponType || 'greatsword',
      subtypeId: h.equipment?.weapon?.subtype || null,
      armorClass: h.equipment?.armor?.armorClass || h.appearance?.armorType || 'leather',
      behaviorMode: h.behaviorMode || 'vanguard',
      stats: Object.fromEntries(STAT_KEYS.map(k => [k, (h.baseStats?.[k] || 15) + (h.evStats?.[k] || 0)])),
      equipment: h.equipment || null,
      personalities: (h.personalities || []).map(p => (typeof p === 'string' ? p : p.name)),
      keystones: h.keystones || [],
      skillIds: (h.skills || []).map(s => s.id),
      skillBranches: h.skillBranches || {},
      gambits: h.gambits || [],
    })),
  });
}

function decodeFriendRoomCode(rawCode) {
  return decodeAndValidateShareCode(rawCode);
}

function launchArenaBattle(squadObj) {
  if (playerSquad.length < 5) {
    alert('請先於公會名冊編滿 5 名出戰主力再進入競技場！');
    return;
  }
  document.getElementById('arenaModal')?.classList.remove('open');
  const mapId = pickArenaMapId();
  startNodeBattle({
    id: `arena_${Date.now()}`,
    col: 0,
    type: 'arena',
    mapId,
    label: `🏟️ 競技場・${squadObj.name}`,
    ghostSquad: squadObj,
  });
}

async function openArenaModal() {
  const modal = document.getElementById('arenaModal');
  if (!modal) return;
  modal.classList.add('open');
  const grid = document.getElementById('arenaTop16Grid');
  if (!arenaTop16Cache) {
    grid.innerHTML = '<div style="padding:16px;color:#5e4932;">載入競技場 16 強隊伍中...</div>';
    try {
      const r = await fetch('data/arena/arena_top16_f2.json');
      arenaTop16Cache = await r.json();
    } catch (e) {
      grid.innerHTML = `<div style="padding:16px;color:#a02b2b;">讀取競技場 16 強失敗：${e.message}</div>`;
      return;
    }
  }
  const list = arenaTop16Cache?.squads || [];
  // Intentionally hide seed_rank for immersion; display custom guildName or archetype/specialist title + best map
  grid.innerHTML = list.map((sq, idx) => {
    const isSpec = !!sq.is_specialist;
    const defaultTitle = isSpec ? `${sq.specialist_map_name || ''}專精團` : `${sq.archetype}演武團`;
    const displayTitle = (sq.guildName && sq.guildName.trim()) ? sq.guildName.trim() : defaultTitle;
    const bestMapLabel = isSpec
      ? (sq.specialist_badge || `🏟️ 主場專精：${sq.specialist_map_name || ''}`)
      : (sq.best_map_name ? `主場：${sq.best_map_name}` : '');
    const compText = sq.composition || (Array.isArray(sq.roles) ? sq.roles.join(' / ') : '');
    const tierVal = sq.gearTier ?? arenaTop16Cache?.floor ?? 2;
    const cardStyle = isSpec
      ? 'background:#fbf2d8; border:1.5px solid #c9922a; border-radius:7px; padding:10px 12px; display:flex; flex-direction:column; gap:6px;'
      : 'background:#f8f0dc; border:1px solid #bba47d; border-radius:7px; padding:10px 12px; display:flex; flex-direction:column; gap:6px;';
    const badgeStyle = isSpec
      ? 'font-size:11px; color:#7c4a03; background:#f5dfa0; padding:2px 6px; border-radius:4px; font-weight:700;'
      : 'font-size:11px; color:#6b4e2e; background:#ece0c4; padding:2px 6px; border-radius:4px;';
    return `
      <div style="${cardStyle}">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
          <b style="font-size:13px; color:#2b2118;">${isSpec ? '👑' : '🛡️'} ${displayTitle}</b>
          <span style="${badgeStyle}">${sq.archetype} ｜ T${tierVal}</span>
        </div>
        <div style="font-size:12px; color:#4a3824;">陣容：${compText}</div>
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:11.5px; color:#6a543c;">
          <span>${bestMapLabel}</span>
          <button class="pixel-btn gold sm btn-challenge-top16" data-idx="${idx}">⚔️ 挑戰</button>
        </div>
      </div>
    `;
  }).join('');
  grid.querySelectorAll('.btn-challenge-top16').forEach(btn => {
    btn.addEventListener('click', () => {
      const sq = list[Number(btn.dataset.idx)];
      if (!sq?.share_code) return;
      try {
        // Unified loader: 100% shared anti-tamper decoder with friend room codes
        const loaded = decodeAndValidateShareCode(sq.share_code);
        const fallbackTitle = sq.is_specialist ? `${sq.specialist_map_name || ''}專精團` : `${sq.archetype}演武團`;
        loaded.name = (sq.guildName && sq.guildName.trim()) ? sq.guildName.trim() : fallbackTitle;
        launchArenaBattle(loaded);
      } catch (err) {
        alert(`隊伍載入校驗失敗：${err.message}`);
      }
    });
  });
  // Local-only 2-Squad AI vs AI Spectate tab inside Arena Modal
  const isLocalHost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  const specTabBtn = document.getElementById('btnArenaTabSpectate');
  if (specTabBtn) specTabBtn.style.display = isLocalHost ? 'inline-block' : 'none';
  if (isLocalHost) {
    const selL = document.getElementById('arenaSpecLeftSelect');
    const selR = document.getElementById('arenaSpecRightSelect');
    if (selL && selR) {
      const opts = [];
      if (playerSquad.length === 5) opts.push({ val: 'player', label: '🛡️ 我方現行 5 人主力' });
      list.forEach((sq, idx) => {
        const nm = (sq.guildName && sq.guildName.trim())
          ? sq.guildName.trim()
          : (sq.is_specialist ? `👑 ${sq.specialist_map_name}專精團` : `${sq.archetype}演武團 #${idx + 1}`);
        const comp = sq.composition || (sq.roles || []).join('/');
        opts.push({ val: `arena:${idx}`, label: `[競技場] ${nm}（${comp}）` });
      });
      (npcGhostSquads || []).forEach((g, idx) => {
        opts.push({ val: `ghost:${idx}`, label: `[幽靈隊] ${g.archetype || g.name}` });
      });
      const html = opts.map(o => `<option value="${o.val}">${o.label}</option>`).join('');
      const prevL = selL.value, prevR = selR.value;
      selL.innerHTML = html;
      selR.innerHTML = html;
      if (prevL && [...selL.options].some(o => o.value === prevL)) selL.value = prevL;
      else if (selL.options.length > 0) selL.selectedIndex = 0;
      if (prevR && [...selR.options].some(o => o.value === prevR)) selR.value = prevR;
      else if (selR.options.length > 1) selR.selectedIndex = 1;
    }
  }
}

document.getElementById('btnTownArena')?.addEventListener('click', openArenaModal);
document.getElementById('btnCloseArena')?.addEventListener('click', () => {
  document.getElementById('arenaModal')?.classList.remove('open');
});
document.querySelectorAll('#arenaTabs .gambit-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('#arenaTabs .gambit-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    const tName = tab.dataset.tab;
    document.getElementById('arenaTabTop16').style.display = tName === 'top16' ? 'block' : 'none';
    document.getElementById('arenaTabRoomcode').style.display = tName === 'roomcode' ? 'block' : 'none';
    const specPane = document.getElementById('arenaTabSpectate');
    if (specPane) specPane.style.display = tName === 'spectate' ? 'block' : 'none';
  });
});
document.getElementById('btnArenaSpecSwap')?.addEventListener('click', () => {
  const selL = document.getElementById('arenaSpecLeftSelect');
  const selR = document.getElementById('arenaSpecRightSelect');
  if (selL && selR) { const tmp = selL.value; selL.value = selR.value; selR.value = tmp; }
});
document.getElementById('btnStartArenaSpectate')?.addEventListener('click', () => {
  const selL = document.getElementById('arenaSpecLeftSelect')?.value;
  const selR = document.getElementById('arenaSpecRightSelect')?.value;
  const resolveSquad = val => {
    if (!val) return null;
    if (val === 'player') {
      return {
        name: '我方現行主力',
        squadPolicy: squadTacticsConfig.policy,
        squadTempo: squadTacticsConfig.tempo,
        gearTier: currentFloor,
        members: playerSquad.map(h => ({
          name: h.name, role: h.name,
          weaponType: h.equipment?.weapon?.weaponType || 'greatsword',
          armorClass: h.equipment?.armor?.armorClass || 'leather',
          behaviorMode: h.behaviorMode || 'vanguard',
          stats: { ...h.baseStats },
          equipment: h.equipment,
          personalities: h.personalities || [],
          keystones: h.keystones || [],
          skillIds: (h.skills || []).map(s => s.id),
          skillBranches: h.skillBranches || {},
        })),
      };
    }
    if (val.startsWith('arena:')) {
      const sq = (arenaTop16Cache?.squads || [])[Number(val.slice(6))];
      if (!sq?.share_code) return null;
      const dec = decodeAndValidateShareCode(sq.share_code);
      dec.name = (sq.guildName && sq.guildName.trim()) ? sq.guildName.trim() : (sq.is_specialist ? `${sq.specialist_map_name}專精團` : `${sq.archetype}演武團`);
      return dec;
    }
    if (val.startsWith('ghost:')) {
      const g = (npcGhostSquads || [])[Number(val.slice(6))];
      if (!g) return null;
      return { ...g, name: g.archetype || g.name || '幽靈小隊' };
    }
    return null;
  };
  try {
    const leftSq = resolveSquad(selL);
    const rightSq = resolveSquad(selR);
    if (!leftSq || !rightSq) { alert('請選擇有效的左右雙方隊伍！'); return; }
    document.getElementById('arenaModal')?.classList.remove('open');
    const mapId = pickArenaMapId();
    startNodeBattle({
      id: `spectate_${Date.now()}`,
      col: 0,
      type: 'arena',
      isSpectate: true,
      mapId,
      label: `🍿 觀戰・${leftSq.name} vs ${rightSq.name}`,
      spectateLeftSquad: leftSq,
      ghostSquad: rightSq,
    });
  } catch (err) {
    alert(`觀戰載入失敗：${err.message}`);
  }
});
document.getElementById('btnCopyMyRoomCode')?.addEventListener('click', async () => {
  if (playerSquad.length < 5) { alert('請先編滿 5 名主力！'); return; }
  const code = encodeMySquadRoomCode();
  const inp = document.getElementById('arenaMyRoomCode');
  if (inp) inp.value = code;
  try {
    await navigator.clipboard.writeText(code);
    document.getElementById('arenaRoomCodeMsg').textContent = '✅ 已複製你的 5 人幽靈房碼！傳給好友即可開打。';
  } catch {
    document.getElementById('arenaRoomCodeMsg').textContent = '✅ 已生成房碼，請手動複製上方文字。';
  }
});
document.getElementById('btnFightFriendCode')?.addEventListener('click', () => {
  const raw = document.getElementById('arenaFriendCodeInput')?.value || '';
  const msgEl = document.getElementById('arenaRoomCodeMsg');
  try {
    const squad = decodeFriendRoomCode(raw);
    msgEl.textContent = '';
    launchArenaBattle(squad);
  } catch (e) {
    msgEl.textContent = `❌ ${e.message}`;
  }
});

// ================= LOCAL-ONLY SKILL & DUMMY SANDBOX =================
const SANDBOX_DUMMY_PRESETS = {
  standard: { label: '🪵 標準木樁', wt: 'shield_sword', ac: 'leather', hp: 2000, stats: { STR: 20, AGI: 15, CON: 60, PER: 15, MAG: 15, CHA: 15 }, skills: [], keystones: [], passive: true, castLoop: false },
  heavy:    { label: '🛡️ 重甲鐵人', wt: 'shield_sword', ac: 'plate',   hp: 2200, stats: { STR: 25, AGI: 10, CON: 100, PER: 12, MAG: 10, CHA: 25 }, skills: [], keystones: ['ks_con'], passive: true, castLoop: false },
  robe:     { label: '🧙 布甲法偶', wt: 'staff',        ac: 'robe',    hp: 1800, stats: { STR: 10, AGI: 12, CON: 25, PER: 15, MAG: 80, CHA: 30 }, skills: [], keystones: [], passive: true, castLoop: false },
  assassin: { label: '🥷 高閃刺客', wt: 'dagger',       ac: 'leather', hp: 1800, stats: { STR: 20, AGI: 95, CON: 25, PER: 40, MAG: 10, CHA: 15 }, skills: ['sk_410_1'], skillBranches: { sk_410_1: ['sk_410_1_b2'] }, keystones: [], passive: true, castLoop: false },
  caster:   { label: '🔮 詠唱靶機', wt: 'staff',        ac: 'robe',    hp: 1800, stats: { STR: 10, AGI: 20, CON: 35, PER: 20, MAG: 70, CHA: 20 }, skills: [], keystones: [], passive: false, castLoop: true },
};

const sandboxState = {
  selectedSkills: ['sk_421_2', 'sk_404_5', 'sk_414_1'],
  selectedBranches: {},
  dummies: ['standard', 'heavy', 'robe'],
};

function renderSandboxSelectedSkills() {
  const el = document.getElementById('sbSelectedSkills');
  if (!el) return;
  if (sandboxState.selectedSkills.length === 0) {
    el.innerHTML = '<div style="color:#8a7355;">尚未選擇技能，請由右側技能庫點擊加入（最多 5 招）。</div>';
    return;
  }
  el.innerHTML = sandboxState.selectedSkills.map(sid => {
    const sk = SKILL_LIBRARY.find(s => s.id === sid);
    if (!sk) return '';
    const chosen = sandboxState.selectedBranches[sid] || [];
    const brHtml = (sk.branches || []).map(b => {
      const checked = chosen.includes(b.id) ? 'checked' : '';
      return `<label style="display:inline-flex;align-items:center;gap:3px;background:#efe2c4;padding:1px 5px;border-radius:4px;font-size:11px;cursor:pointer;" title="${b.desc || ''}">
        <input type="checkbox" class="sb-br-chk" data-sid="${sid}" data-bid="${b.id}" ${checked} />
        <span>[${b.kind}] ${b.name}</span>
      </label>`;
    }).join(' ');
    return `<div style="border-bottom:1px dashed #d6c3a0;padding-bottom:4px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span><b>${sk.name}</b> <small style="color:#6b4e2e;">(${sk.ap ?? 0}AP / ${sk.mp ?? 0}MP / CD${sk.cd ?? 0})</small></span>
        <button class="pixel-btn sm sb-rm-sk" data-sid="${sid}" style="padding:1px 6px;font-size:10.5px;">移除</button>
      </div>
      ${brHtml ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:3px;">${brHtml}</div>` : ''}
    </div>`;
  }).join('');
  el.querySelectorAll('.sb-rm-sk').forEach(btn => {
    btn.addEventListener('click', () => {
      sandboxState.selectedSkills = sandboxState.selectedSkills.filter(id => id !== btn.dataset.sid);
      delete sandboxState.selectedBranches[btn.dataset.sid];
      renderSandboxSelectedSkills();
    });
  });
  el.querySelectorAll('.sb-br-chk').forEach(chk => {
    chk.addEventListener('change', () => {
      const sid = chk.dataset.sid, bid = chk.dataset.bid;
      const cur = new Set(sandboxState.selectedBranches[sid] || []);
      if (chk.checked) cur.add(bid); else cur.delete(bid);
      sandboxState.selectedBranches[sid] = [...cur];
    });
  });
}

function renderSandboxCatalog() {
  const el = document.getElementById('sbSkillCatalog');
  if (!el) return;
  const q = (document.getElementById('sbSkillSearch')?.value || '').trim().toLowerCase();
  const list = SKILL_LIBRARY.filter(s => !q || s.name.toLowerCase().includes(q) || (s.desc || '').toLowerCase().includes(q) || (s.route || '').toLowerCase().includes(q));
  el.innerHTML = list.slice(0, 95).map(s => `
    <button class="pixel-btn sm sb-add-sk" data-sid="${s.id}" style="text-align:left;padding:3px 6px;font-size:11px;display:flex;justify-content:space-between;align-items:center;">
      <span>${s.name}</span><small style="opacity:0.75;">${s.route || ''}</small>
    </button>
  `).join('');
  el.querySelectorAll('.sb-add-sk').forEach(btn => {
    btn.addEventListener('click', () => {
      const sid = btn.dataset.sid;
      if (sandboxState.selectedSkills.includes(sid)) return;
      if (sandboxState.selectedSkills.length >= 5) { alert('最多同時裝配 5 招測試技能！'); return; }
      sandboxState.selectedSkills.push(sid);
      renderSandboxSelectedSkills();
    });
  });
}

function renderSandboxDummies() {
  const el = document.getElementById('sbDummyList');
  if (!el) return;
  if (sandboxState.dummies.length === 0) {
    el.innerHTML = '<div style="color:#8a7355;">請至少新增 1 隻測試假人。</div>';
    return;
  }
  el.innerHTML = sandboxState.dummies.map((k, idx) => {
    const p = SANDBOX_DUMMY_PRESETS[k] || SANDBOX_DUMMY_PRESETS.standard;
    return `<div style="display:flex;justify-content:space-between;align-items:center;background:#efe2c4;padding:3px 7px;border-radius:4px;">
      <span>#${idx + 1} <b>${p.label}</b>（HP ${p.hp}）</span>
      <button class="pixel-btn sm sb-rm-dummy" data-idx="${idx}" style="padding:1px 6px;font-size:10.5px;">✕</button>
    </div>`;
  }).join('');
  el.querySelectorAll('.sb-rm-dummy').forEach(btn => {
    btn.addEventListener('click', () => {
      sandboxState.dummies.splice(Number(btn.dataset.idx), 1);
      renderSandboxDummies();
    });
  });
}

async function openSandboxModal() {
  const modal = document.getElementById('sandboxModal');
  if (!modal) return;
  const ksSel = document.getElementById('sbKeystone');
  if (ksSel && ksSel.options.length === 0) {
    ksSel.innerHTML = '<option value="">（無）</option>' + CORE_KEYSTONES.map(k => `<option value="${k.id}">${k.name}（${k.stats.join('+')}）</option>`).join('');
  }
  const psSel = document.getElementById('sbPersonality');
  if (psSel && psSel.options.length === 0) {
    psSel.innerHTML = '<option value="">（無）</option>' + PERSONALITIES.map(p => `<option value="${p.name}">${p.name}</option>`).join('');
  }
  renderSandboxSelectedSkills();
  renderSandboxCatalog();
  renderSandboxDummies();
  modal.classList.add('open');
  try {
    const r = await fetch('/api/sandbox/list');
    if (r.ok) {
      const d = await r.json();
      const hint = document.getElementById('sbSavedLogsHint');
      if (hint && d.files?.length) {
        hint.innerHTML = `📂 已有 <b>${d.files.length}</b> 份測試紀錄於 <code>logs/sandbox_tests/</code>（最新：<code>${d.files[0].file}</code>）`;
      }
    }
  } catch { /* ignore if offline */ }
}

async function saveSandboxBattleLog(reportObj = null) {
  if (!battle) return null;
  const rep = reportObj || battle.getBattleReport();
  const cfg = activeNode?.sandboxMeta || {};
  const tag = (cfg.skillNames || ['sandbox']).slice(0, 2).join('_') || 'sandbox';
  const lines = [
    `# 🧪 假人技能測試場戰報（${new Date().toLocaleString('zh-TW')}）`,
    `- **測試地形**：${cfg.mapName || activeNode?.mapId || '-'}`,
    `- **沙盒連測模式（滿 AP/MP/0 CD）**：${cfg.freeMode ? '開啟' : '關閉（真實資源）'}`,
    `- **測試員配置**：${cfg.weapon || '-'}／${cfg.armor || '-'}｜六維：${JSON.stringify(cfg.stats || {})}｜天賦：${cfg.keystone || '無'}｜個性：${cfg.personality || '無'}`,
    `- **配招與分支**：${(cfg.skillDetail || []).join('；') || '基礎普攻'}`,
    `- **假人陣容**：${(cfg.dummyLabels || []).join('、')}`,
    `- **總輪次**：第 ${rep.cycles} 輪（共 ${rep.turns} 動）`,
    '',
    '## 一、雙方實戰數據',
    '| 陣營 | 名稱 | 剩餘 HP | 總輸出 | 總承傷 | 治／盾 | 擊殺 |',
    '|---|---|---:|---:|---:|---:|---:|',
    ...(rep.allies || []).map(u => `| 我方 | ${u.name} | ${u.hpEnd}/${u.maxHp} | ${u.dmgDealt || 0} | ${u.dmgTaken || 0} | ${(u.healDone || 0) + (u.shieldDone || 0)} | ${u.kills || 0} |`),
    ...(rep.enemies || []).map(u => `| 假人 | ${u.name} | ${u.hpEnd}/${u.maxHp} | ${u.dmgDealt || 0} | ${u.dmgTaken || 0} | ${(u.healDone || 0) + (u.shieldDone || 0)} | ${u.kills || 0} |`),
    '',
    '## 二、逐輪精細戰鬥日誌',
  ];
  const cycleKeys = Object.keys(rep.cycleLogs || {}).map(Number).sort((a, b) => a - b);
  for (const c of cycleKeys) {
    lines.push(`### 第 ${c} 戰場輪`);
    (rep.cycleLogs[c] || []).forEach((l, i) => lines.push(`${i + 1}. ${l}`));
    lines.push('');
  }
  try {
    const resp = await fetch('/api/sandbox/save_log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag, markdown: lines.join('\n') }),
    });
    if (resp.ok) return await resp.json();
  } catch { /* ignore */ }
  return null;
}

function launchSandboxBattle() {
  if (sandboxState.dummies.length === 0) { alert('請至少新增 1 隻測試假人！'); return; }
  const mapId = document.getElementById('sbMapSelect')?.value || 'map_campfire_rest';
  const freeMode = !!document.getElementById('sbFreeMode')?.checked;
  const passiveAll = !!document.getElementById('sbPassiveDummies')?.checked;
  const stats = {};
  for (const k of ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA']) {
    stats[k] = Math.max(10, Math.min(150, Number(document.getElementById(`sbStat${k}`)?.value) || 100));
  }
  const wt = document.getElementById('sbWeapon')?.value || 'bow';
  const ac = document.getElementById('sbArmor')?.value || 'leather';
  const ksId = document.getElementById('sbKeystone')?.value || '';
  const persName = document.getElementById('sbPersonality')?.value || '';

  const eq = makeStarterEquipment(wt, ac);
  eq.weapon = forgeEquipment({ slot: 'weapon', tier: 2, weaponType: wt });
  eq.armor = forgeEquipment({ slot: 'armor', tier: 2, armorClass: ac });
  eq.helmet = forgeEquipment({ slot: 'helmet', tier: 2, armorClass: ac });
  eq.boots = forgeEquipment({ slot: 'boots', tier: 2, armorClass: ac });
  eq.accessory = forgeEquipment({ slot: 'accessory', tier: 2 });

  const skillBranches = JSON.parse(JSON.stringify(sandboxState.selectedBranches));
  const skills = sandboxState.selectedSkills.map(sid => {
    const base = SKILL_LIBRARY.find(s => s.id === sid);
    if (!base) return null;
    const brs = skillBranches[sid] || [];
    const applied = applySkillBranches(base, brs);
    if (wt === 'polearm' && applied.category === '武器戰技' && applied.range === 1) applied.range = 2;
    return applied;
  }).filter(Boolean);

  const heroApp = generateHumanAppearance(stats);
  heroApp.weaponType = wt;
  heroApp.armorType = ac;
  const hero = {
    id: 'sandbox_hero_1',
    name: '全滿測試員',
    faction: 'ally',
    weaponType: wt,
    armorClass: ac,
    appearance: heroApp,
    sprite: renderPaperDollDataUrl(heroApp, eq),
    baseStats: stats,
    equipment: eq,
    personalities: persName ? PERSONALITIES.filter(p => p.name === persName) : [],
    keystones: ksId ? [ksId] : [],
    skillBranches,
    behaviorMode: 'vanguard',
    idleAction: 'basic_attack',
    skills,
    gambits: buildBehaviorPresetGambits(skills, 'vanguard'),
    col: 5,
    row: 6,
    coord: offsetToCube(5, 6),
    facing: 0,
  };
  refreshHeroStats(hero, false);
  hero.hp = hero.derived.max_hp;
  hero.maxHp = hero.derived.max_hp;
  hero.curMp = hero.derived.max_mp;
  hero.maxMp = hero.derived.max_mp;

  const dummyCoords = [[9, 6], [9, 5], [9, 7], [10, 5], [10, 7]];
  const dummies = sandboxState.dummies.map((k, idx) => {
    const p = SANDBOX_DUMMY_PRESETS[k] || SANDBOX_DUMMY_PRESETS.standard;
    const dEq = makeStarterEquipment(p.wt, p.ac);
    dEq.weapon = forgeEquipment({ slot: 'weapon', tier: 2, weaponType: p.wt });
    dEq.armor = forgeEquipment({ slot: 'armor', tier: 2, armorClass: p.ac });
    const dSkills = (p.skills || []).map(sid => SKILL_LIBRARY.find(s => s.id === sid)).filter(Boolean);
    const dApp = generateHumanAppearance(p.stats);
    dApp.weaponType = p.wt;
    dApp.armorType = p.ac;
    const [col, row] = dummyCoords[idx] || [9, 6];
    const du = {
      id: `sandbox_dummy_${idx + 1}`,
      name: `${p.label.replace(/^[^\u4e00-\u9fff]+/, '')}#${idx + 1}`,
      faction: 'enemy',
      weaponType: p.wt,
      armorClass: p.ac,
      appearance: dApp,
      sprite: renderPaperDollDataUrl(dApp, dEq),
      baseStats: { ...p.stats },
      equipment: dEq,
      personalities: [],
      keystones: [...(p.keystones || [])],
      skillBranches: p.skillBranches ? { ...p.skillBranches } : {},
      behaviorMode: 'hold_line',
      idleAction: 'guard',
      skills: dSkills,
      gambits: buildBehaviorPresetGambits(dSkills, 'hold_line'),
      dummyPassive: p.castLoop ? false : (passiveAll ? true : false),
      dummyCastLoop: !!p.castLoop,
      col,
      row,
      coord: offsetToCube(col, row),
      facing: 3,
    };
    refreshHeroStats(du, false);
    du.maxHp = Math.max(p.hp, du.derived.max_hp);
    du.hp = du.maxHp;
    du.curMp = du.derived.max_mp;
    du.maxMp = du.derived.max_mp;
    return du;
  });

  const skillDetail = skills.map(s => {
    const brs = (skillBranches[s.id] || []).map(bid => {
      const b = SKILL_LIBRARY.find(x => x.id === s.id)?.branches?.find(y => y.id === bid);
      return b ? `[${b.kind}]${b.name}` : bid;
    });
    return `${s.name}${brs.length ? '(' + brs.join('/') + ')' : ''}`;
  });
  const mapOptText = document.querySelector(`#sbMapSelect option[value="${mapId}"]`)?.textContent || mapId;
  document.getElementById('sandboxModal')?.classList.remove('open');
  startNodeBattle({
    id: `sandbox_${Date.now()}`,
    col: 0,
    type: 'sandbox',
    mapId,
    label: mapOptText,
    sandboxFreeMode: freeMode,
    sandboxAllies: [hero],
    sandboxEnemies: dummies,
    sandboxMeta: {
      mapName: mapOptText,
      freeMode,
      weapon: wt,
      armor: ac,
      stats,
      keystone: CORE_KEYSTONES.find(k => k.id === ksId)?.name || '無',
      personality: persName || '無',
      skillNames: skills.map(s => s.name),
      skillDetail,
      dummyLabels: dummies.map(d => d.name),
    },
  });
}

document.getElementById('btnOpenSandbox')?.addEventListener('click', () => {
  window.open('sandbox.html', '_blank');
});
document.getElementById('btnCloseSandbox')?.addEventListener('click', () => {
  document.getElementById('sandboxModal')?.classList.remove('open');
});
document.getElementById('sbSkillSearch')?.addEventListener('input', renderSandboxCatalog);
document.querySelectorAll('.btn-sb-add-dummy').forEach(btn => {
  btn.addEventListener('click', () => {
    if (sandboxState.dummies.length >= 5) { alert('最多放置 5 隻測試假人！'); return; }
    sandboxState.dummies.push(btn.dataset.kind);
    renderSandboxDummies();
  });
});
document.getElementById('btnLaunchSandbox')?.addEventListener('click', launchSandboxBattle);
document.getElementById('btnSandboxSaveExit')?.addEventListener('click', async () => {
  if (activeNode?.type !== 'sandbox' || !battle) return;
  const saved = await saveSandboxBattleLog();
  paused = true;
  document.getElementById('btnSandboxSaveExit').style.display = 'none';
  openTown(saved?.file ? `✅ 假人測試戰報已存檔至 logs/sandbox_tests/${saved.file}` : '🧪 已結束假人測試並返回公會大廳。');
  openSandboxModal();
});

// ================= 8H GHOST SQUAD DISPATCH & ASYNC REPLAY MAILBOX =================
const DISPATCH_DURATION_MS = 8 * 3600 * 1000;
const DISPATCH_REST_MS = 30 * 60 * 1000;
const DISPATCH_MAX_WIN_REWARDS = 5;
const DISPATCH_SIM_RUNS = 100;
const dispatchBossMapCache = new Map();
let dispatchSelectedIds = [];

function getDispatchHourlyRate(floor) {
  return floor >= 2 ? 28 : 14;
}

function getClearedFloorsForDispatch() {
  const set = new Set(Array.isArray(guildVault.clearedFloors) ? guildVault.clearedFloors : []);
  if ((guildVault.bossClears || 0) >= 1 || (guildVault.maxUnlockedFloor || 1) >= 2) set.add(1);
  if ((guildVault.maxUnlockedFloor || 1) >= 3) set.add(2);
  return [...set].filter(f => f >= 1 && f <= 2).sort((a, b) => a - b);
}

async function getCachedBossHexMap(mapId) {
  if (dispatchBossMapCache.has(mapId)) return dispatchBossMapCache.get(mapId);
  const folder = mapId.startsWith('f2_') ? 'area1_floor2' : 'area1_floor1';
  const res = await fetch(`data/maps/${folder}/${mapId}.json`);
  const data = await res.json();
  const hMap = buildHexMap(data);
  dispatchBossMapCache.set(mapId, hMap);
  return hMap;
}

async function simulateDispatchBossWinRate(chosenHeroes, floor, onProgress) {
  const bossEncs = floor >= 2 ? F2_BOSS_ENCOUNTERS : [BOSS_ENCOUNTER];
  const runsPerBoss = Math.floor(DISPATCH_SIM_RUNS / bossEncs.length);
  const totalRuns = runsPerBoss * bossEncs.length;
  const allySpawns = [[3, 4], [3, 8], [2, 2], [2, 6], [2, 10]];

  const loadedMaps = [];
  for (const enc of bossEncs) {
    loadedMaps.push(await getCachedBossHexMap(enc.mapId));
  }

  let totalWins = 0;
  let completed = 0;
  const breakdown = [];

  for (let bi = 0; bi < bossEncs.length; bi++) {
    const enc = bossEncs[bi];
    const hMap = loadedMaps[bi];
    let bossWins = 0;

    for (let r = 0; r < runsPerBoss; r++) {
      const allies = chosenHeroes.map((h, i) => {
        const c = allySpawns[i];
        const wt = h.equipment?.weapon?.weaponType || h.appearance?.weaponType || 'greatsword';
        const ac = h.equipment?.armor?.armorClass || h.appearance?.armorType || 'leather';
        const sBrs = h.skillBranches || {};
        const skills = (h.skills || []).map(sk => {
          const applied = applySkillBranches(sk, sBrs[sk.id] || []);
          const copy = { ...applied };
          if (wt === 'polearm' && copy.category === '武器戰技' && copy.range === 1) copy.range = 2;
          return copy;
        });
        const maxHp = h.derived?.max_hp || h.maxHp || 300;
        const maxMp = h.derived?.max_mp || h.maxMp || 100;
        return {
          id: h.id || `disp_a_${i}`,
          name: h.name,
          faction: 'ally',
          weaponType: wt,
          armorClass: ac,
          col: c[0],
          row: c[1],
          coord: offsetToCube(c[0], c[1]),
          facing: 0,
          baseStats: { ...(h.baseStats || {}) },
          effectiveStats: { ...(h.effectiveStats || h.baseStats || {}) },
          derived: { ...(h.derived || {}) },
          equipment: h.equipment || {},
          hp: Math.max(1, Math.round(maxHp * 0.85)),
          maxHp,
          curMp: Math.round(maxMp * 0.85),
          maxMp,
          skills,
          skillBranches: sBrs,
          keystones: [...(h.keystones || [])],
          personalities: [...(h.personalities || [])],
          behaviorMode: h.behaviorMode || 'vanguard',
          gambits: Array.isArray(h.gambits) ? h.gambits.map(g => ({ ...g })) : [],
        };
      });
      const enemies = enc.enemies.map(([mid, col, row], idx) => makeEnemyFromDb(mid, col, row, idx));
      const seed = 20001 + bi * 500 + r;
      const sim = new BattleSession(hMap, [...allies, ...enemies], {
        seed,
        floor,
        nodeType: 'boss',
        allySquadPolicy: squadTacticsConfig.policy,
        allySquadTempo: squadTacticsConfig.tempo,
        enemySquadPolicy: enc.ePolicy || 'focus_dps',
        enemySquadTempo: enc.eTempo || 'steady',
      });
      while (!sim.winner && sim.turnCount < 180) sim.stepTurn();
      if (sim.winner === 'ally') {
        bossWins++;
        totalWins++;
      }
      completed++;
      if (completed % 5 === 0 || completed === totalRuns) {
        if (onProgress) onProgress(completed, totalRuns);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    breakdown.push({ label: enc.label || (floor === 1 ? '誓木狂犬' : '層主'), wins: bossWins, runs: runsPerBoss, pct: Math.round((bossWins / runsPerBoss) * 100) });
  }

  const winRatePct = Math.round((totalWins / totalRuns) * 100);
  const maxHourly = getDispatchHourlyRate(floor);
  const ratePerHr = winRatePct > 0 ? Math.max(1, Math.round(maxHourly * (winRatePct / 100))) : 0;
  return { totalWins, totalRuns, winRatePct, maxHourly, ratePerHr, breakdown };
}

function updateMailboxBadge() {
  const reports = guildVault.mailReports || [];
  const unread = reports.filter(r => !r.claimed && (r.reward_materials > 0 || !r.read)).length;
  const badge = document.getElementById('mailboxBadge');
  if (badge) {
    badge.style.display = unread > 0 ? 'inline' : 'none';
    badge.textContent = String(unread);
  }
  const tabCnt = document.getElementById('mailboxTabCount');
  if (tabCnt) tabCnt.textContent = String(reports.length);
}

function computeDispatchProgress(disp) {
  if (!disp || !disp.active) return { elapsedHrs: 0, earnedMat: 0, hourlyRate: 0, done: false, resting: false, restMinLeft: 0 };
  const now = Date.now();
  const resting = !!(disp.restUntil && disp.restUntil > now);
  const restMinLeft = resting ? Math.ceil((disp.restUntil - now) / 60000) : 0;
  const pausedMs = (disp.pausedTotalMs || 0) + (resting ? (now - (disp.restStartedAt || now)) : 0);
  const activeMs = Math.max(0, Math.min(DISPATCH_DURATION_MS, (now - disp.startedAt) - pausedMs));
  const elapsedHrs = Math.min(8, Math.floor(activeMs / 3600000));
  const claimableHrs = Math.max(0, elapsedHrs - (disp.claimedHours || 0));
  const hourlyRate = Number.isFinite(disp.ratePerHr) ? disp.ratePerHr : getDispatchHourlyRate(disp.floor || 1);
  const earnedMat = claimableHrs * hourlyRate;
  return { elapsedHrs, activeMs, claimableHrs, hourlyRate, earnedMat, done: activeMs >= DISPATCH_DURATION_MS, resting, restMinLeft };
}

function openDispatchModal(defaultTab = 'dispatch') {
  if (!guildVault.mailReports) guildVault.mailReports = [];
  const floorSel = document.getElementById('dispatchFloorSelect');
  if (floorSel) {
    const cleared = getClearedFloorsForDispatch();
    if (cleared.length === 0) {
      floorSel.innerHTML = `<option value="0">🔒 尚未通關任何樓層（請先討伐第 1 層頭目）</option>`;
      floorSel.disabled = true;
    } else {
      floorSel.disabled = false;
      floorSel.innerHTML = cleared.map(f => `<option value="${f}">第 ${f} 層（滿勝率上限 ${getDispatchHourlyRate(f)} 材料/HR，依 85% 血量百場頭目實測浮動）</option>`).join('');
      floorSel.value = String(cleared[cleared.length - 1]);
    }
  }
  const simBtn = document.getElementById('btnSimLocalReport');
  if (simBtn) simBtn.style.display = isLocalDevHost() ? 'inline-block' : 'none';

  switchDispatchTab(defaultTab);
  document.getElementById('dispatchModal')?.classList.add('open');
  syncCloudMailbox();
}

function switchDispatchTab(tab) {
  const isMail = tab === 'mailbox';
  document.getElementById('dispatchTabPanel').style.display = isMail ? 'none' : 'flex';
  document.getElementById('mailboxTabPanel').style.display = isMail ? 'flex' : 'none';
  document.getElementById('tabDispatchBtn').classList.toggle('gold', !isMail);
  document.getElementById('tabMailboxBtn').classList.toggle('gold', isMail);
  if (isMail) renderMailboxPanel();
  else renderDispatchPanel();
  updateMailboxBadge();
}

function renderDispatchPanel() {
  const box = document.getElementById('dispatchStatusBox');
  const setupWrap = document.getElementById('dispatchSetupWrap');
  const disp = guildVault.dispatch;

  if (disp && disp.active) {
    const prog = computeDispatchProgress(disp);
    const pct = Math.min(100, Math.round((prog.activeMs / DISPATCH_DURATION_MS) * 100));
    const names = (disp.heroIds || []).map(id => guildRoster.find(h => h.id === id)?.name || '隊員').join('、');
    const docZh = { cooperate: '合作', ambush: '突襲', guard: '戒備', scout: '偵查自決' }[disp.doctrine] || disp.doctrine;
    const statusTag = prog.resting
      ? `<span style="color:#b83232;font-weight:bold;">🩹 修整中（剩餘 ${prog.restMinLeft} 分鐘｜暫停掛機產出與匹配）</span>`
      : prog.done
        ? `<span style="color:#2b6e2e;font-weight:bold;">✅ 8 小時駐守完成，可領取全額材料並召回！</span>`
        : `<span style="color:#2b6e2e;font-weight:bold;">⚡ 自動收集材料中：${prog.hourlyRate} 材料/HR（進度 ${pct}%｜已滿 ${prog.elapsedHrs}/8 小時）</span>`;
    const simNote = Number.isFinite(disp.winRatePct)
      ? `<div style="font-size:11.5px;color:#4a3a22;margin-bottom:6px;">🎯 85% 血魔百場頭目實測勝率：<b>${disp.winRatePct}%</b>${Array.isArray(disp.simBreakdown) && disp.simBreakdown.length ? `（${disp.simBreakdown.map(b => `${b.label} ${b.pct}%`).join(' ／ ')}）` : ''} ➔ 時薪 <b>${prog.hourlyRate} 材料/HR</b>（同時登錄為第 ${disp.floor} 層雲端幽靈隊）</div>`
      : '';
    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
        <div><b>第 ${disp.floor} 層派遣小隊</b>（方針：${docZh}）｜${statusTag}</div>
        <div style="font-size:12px;">勝場計獎：${disp.winsClaimed || 0} / ${DISPATCH_MAX_WIN_REWARDS} 場</div>
      </div>
      ${simNote}
      <div style="font-size:12px;color:#5a452e;margin-bottom:8px;">鎖定隊員（5 人）：${names}</div>
      <div style="background:#e5d8bc;height:10px;border-radius:5px;overflow:hidden;margin-bottom:8px;">
        <div style="width:${pct}%;height:100%;background:${prog.resting ? '#c95656' : '#3a8c4a'};"></div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
        <span>可領掛機材料：<b>+${prog.earnedMat}</b> 份（0 實戰成長點）</span>
        <div style="display:flex;gap:6px;">
          ${prog.earnedMat > 0 ? `<button id="btnClaimDispatchMat" class="pixel-btn sm gold">📦 領取掛機材料 (+${prog.earnedMat})</button>` : ''}
          <button id="btnRecallDispatch" class="pixel-btn sm" style="background:#7a2e2e;color:#fff;border-color:#a84848;">${prog.done ? '🏠 完成並召回小隊' : '↩️ 提前召回（解鎖 5 人）'}</button>
        </div>
      </div>
    `;
    setupWrap.style.display = 'none';
    document.getElementById('btnClaimDispatchMat')?.addEventListener('click', () => {
      const p2 = computeDispatchProgress(guildVault.dispatch);
      if (p2.earnedMat > 0) {
        guildVault.materials += p2.earnedMat;
        guildVault.dispatch.claimedHours = p2.elapsedHrs;
        saveGameProgress();
        renderTown();
        renderDispatchPanel();
      }
    });
    document.getElementById('btnRecallDispatch')?.addEventListener('click', () => {
      const p2 = computeDispatchProgress(guildVault.dispatch);
      if (p2.earnedMat > 0) guildVault.materials += p2.earnedMat;
      for (const h of guildRoster) h.dispatched = false;
      guildVault.dispatch = null;
      saveGameProgress();
      renderTown();
      renderDispatchPanel();
      document.getElementById('townBanner').textContent = `🏠 已召回派遣小隊並解鎖全部 5 名成員${p2.earnedMat > 0 ? `（順帶領回 ${p2.earnedMat} 份掛機界門材料）` : ''}！`;
    });
    return;
  }

  setupWrap.style.display = 'flex';
  const availHeroes = guildRoster.filter(h => !h.dispatched);
  const softlockNote = availHeroes.length < 10
    ? `<span style="color:#a84b10;">⚠️ 目前公會共 ${availHeroes.length} 人，若派出 5 人將剩 ${Math.max(0, availHeroes.length - 5)} 人可爬塔（隨時可「提前召回」解除鎖定）。</span>`
    : `<span style="color:#2b6e2e;">✅ 目前公會有 ${availHeroes.length} 名可用成員，足以保留一隊爬塔並派出二隊駐守。</span>`;
  box.innerHTML = `<div>目前無派遣中隊伍。請從 30 人公會名冊挑選 <b>5 名成員</b> 駐守已解鎖樓層 8 小時。</div><div style="margin-top:4px;font-size:12px;">${softlockNote}</div>`;

  dispatchSelectedIds = dispatchSelectedIds.filter(id => availHeroes.some(h => h.id === id));
  document.getElementById('dispatchPickCount').textContent = `已選 ${dispatchSelectedIds.length} / 5 人`;
  const grid = document.getElementById('dispatchRosterGrid');
  const mainSet = new Set(playerSquad.map(h => h.id));
  grid.innerHTML = availHeroes.map(h => {
    const sel = dispatchSelectedIds.includes(h.id);
    const inMain = mainSet.has(h.id);
    return `
      <div class="dispatch-hero-card" data-hid="${h.id}" style="cursor:pointer;padding:6px 8px;border-radius:5px;border:1.5px solid ${sel ? '#c9922c' : '#cbb692'};background:${sel ? '#fff3cf' : '#faf4e6'};display:flex;align-items:center;gap:6px;">
        <img src="${h.sprite}" style="width:32px;height:32px;image-rendering:pixelated;" />
        <div style="flex:1;min-width:0;">
          <div style="font-size:12px;font-weight:bold;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${sel ? '✅ ' : ''}${h.name}</div>
          <div style="font-size:10.5px;color:#5a452e;">總和 ${getHeroGrowthSum(h)}${inMain ? '｜⚔️現任主力' : ''}</div>
        </div>
      </div>
    `;
  }).join('');
  grid.querySelectorAll('.dispatch-hero-card').forEach(el => {
    el.addEventListener('click', () => {
      const hid = el.dataset.hid;
      if (dispatchSelectedIds.includes(hid)) {
        dispatchSelectedIds = dispatchSelectedIds.filter(x => x !== hid);
      } else if (dispatchSelectedIds.length < 5) {
        dispatchSelectedIds.push(hid);
      }
      renderDispatchPanel();
    });
  });
}

async function startGhostDispatch() {
  const cleared = getClearedFloorsForDispatch();
  const floor = Number(document.getElementById('dispatchFloorSelect')?.value || 0);
  if (cleared.length === 0 || !cleared.includes(floor)) {
    alert('請先通關該樓層頭目，才能派遣隊伍前往掛機收集材料！');
    return;
  }
  if (dispatchSelectedIds.length !== 5) {
    alert('請選滿 5 名成員才能派出駐守！');
    return;
  }
  const chosen = dispatchSelectedIds.map(id => guildRoster.find(h => h.id === id)).filter(Boolean);
  if (chosen.length !== 5) return;
  const doctrine = document.getElementById('dispatchDoctrineSelect')?.value || 'scout';
  const dispatchId = `disp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const btn = document.getElementById('btnStartDispatch');
  btn.disabled = true;
  btn.textContent = '⚔️ 85% 血魔實戰測評頭目中... 0/100';
  let simRes;
  try {
    simRes = await simulateDispatchBossWinRate(chosen, floor, (done, total) => {
      btn.textContent = `⚔️ 85% 血魔實戰測評頭目中... ${done}/${total}`;
    });
  } catch (err) {
    console.error('[dispatch sim error]', err);
    btn.disabled = false;
    btn.textContent = '🚀 準備出發（百場實測並派遣 8H）';
    alert('模擬頭目戰時發生錯誤，請稍後再試。');
    return;
  }

  if (simRes.winRatePct <= 0 || simRes.ratePerHr <= 0) {
    btn.disabled = false;
    btn.textContent = '🚀 準備出發（百場實測並派遣 8H）';
    const detail = simRes.breakdown.map(b => `${b.label} ${b.wins}/${b.runs} 勝`).join('、');
    alert(`❌ 85% 血魔百場實戰測評結果：0% 勝率（${detail}）。\n此隊伍尚無法穩定擊敗第 ${floor} 層頭目，無法啟動自動收集材料，請先強化裝備或調整戰術後再出發！`);
    return;
  }

  btn.textContent = `⏳ 勝率 ${simRes.winRatePct}% (${simRes.ratePerHr} 材料/HR)｜登錄幽靈隊中...`;
  const ok = await uploadCloudGhostSquad(chosen, squadTacticsConfig, `f${floor}`, {
    floor,
    doctrine,
    dispatchId,
    guildName: guildVault.guildName || '邊境冒險者公會',
  });
  btn.disabled = false;
  btn.textContent = '🚀 準備出發（百場實測並派遣 8H）';

  for (const h of chosen) h.dispatched = true;
  // Remove dispatched heroes from active/reserve expedition squads cleanly
  const dSet = new Set(dispatchSelectedIds);
  playerSquad = playerSquad.filter(h => !dSet.has(h.id));
  reserveSquad = reserveSquad.filter(h => !dSet.has(h.id));
  if (playerSquad.length < 5) {
    const fill = guildRoster.filter(h => !h.dispatched && !playerSquad.includes(h));
    playerSquad = [...playerSquad, ...fill].slice(0, 5);
  }
  guildVault.dispatch = {
    active: true,
    id: dispatchId,
    floor,
    doctrine,
    heroIds: [...dispatchSelectedIds],
    winRatePct: simRes.winRatePct,
    ratePerHr: simRes.ratePerHr,
    simBreakdown: simRes.breakdown,
    blueprint: buildReplayBlueprint(chosen, squadTacticsConfig, floor),
    startedAt: Date.now(),
    claimedHours: 0,
    winsClaimed: 0,
    restUntil: 0,
    pausedTotalMs: 0,
  };
  dispatchSelectedIds = [];
  saveGameProgress();
  renderTown();
  renderDispatchPanel();
  const detail = simRes.breakdown.map(b => `${b.label} ${b.pct}%`).join(' ／ ');
  document.getElementById('townBanner').textContent = ok
    ? `⚡ 自動收集材料中：第 ${floor} 層 ${simRes.ratePerHr} 材料/HR（85% 血魔百場實測勝率 ${simRes.winRatePct}%：${detail}），並已登錄為該層雲端幽靈隊！`
    : `⚡ 自動收集材料中：第 ${floor} 層 ${simRes.ratePerHr} 材料/HR（85% 血魔百場實測勝率 ${simRes.winRatePct}%：${detail}；雲端暫離線）。`;
}

async function syncCloudMailbox() {
  const incoming = await fetchMyCloudGhostReports(30);
  if (!guildVault.mailReports) guildVault.mailReports = [];
  const seen = new Set(guildVault.mailReports.map(r => r.report_id));
  let added = 0;
  for (const rep of incoming) {
    if (!seen.has(rep.report_id)) {
      guildVault.mailReports.unshift({ ...rep, read: false, claimed: false });
      seen.add(rep.report_id);
      added++;
      // If our active dispatched squad suffered a defeat, trigger 30-min rest cooldown
      if (rep.winner === 'challenger' && guildVault.dispatch?.active) {
        const now = Date.now();
        if (!guildVault.dispatch.restUntil || guildVault.dispatch.restUntil < now) {
          guildVault.dispatch.restStartedAt = now;
          guildVault.dispatch.restUntil = now + DISPATCH_REST_MS;
        }
      }
    }
  }
  if (added > 0) {
    guildVault.mailReports = guildVault.mailReports.slice(0, 40);
    saveGameProgress();
  }
  updateMailboxBadge();
  if (document.getElementById('mailboxTabPanel')?.style.display !== 'none') renderMailboxPanel();
}

function renderMailboxPanel() {
  const listEl = document.getElementById('mailboxList');
  const reports = guildVault.mailReports || [];
  if (reports.length === 0) {
    listEl.innerHTML = '<div style="padding:18px;text-align:center;color:#7a654a;background:#faf4e6;border:1px dashed #cbb692;border-radius:6px;">目前信箱尚無遭遇戰報。派出 5 人小隊駐守後，遭其他冒險者遇見即會收到可重播戰報。</div>';
    return;
  }
  const outcomeZh = {
    deep_cooperate: '✨ 深度共享（和平）',
    cautious_cooperate: '🤝 謹慎共享（和平）',
    mutual_guard: '🛡️ 雙方戒備（僵持）',
    defender_ambush: '⚡ 我方奇襲得手（-190 CTB）',
    defender_counter_ambush: '🛡️ 我方戒備反殺（-190 CTB）',
    challenger_ambush: '💥 遭敵偷襲（敵 -190 CTB）',
    challenger_counter_ambush: '⚠️ 突襲中計（敵 -190 CTB）',
    mutual_ambush: '⚔️ 雙方突襲正面火拼',
  };
  listEl.innerHTML = reports.map((r, idx) => {
    const isPeace = r.winner === 'peace';
    const isWin = r.winner === 'defender';
    const badge = isPeace
      ? '<span style="background:#2d6b4f;color:#fff;padding:1px 6px;border-radius:3px;font-size:11px;">和平共享</span>'
      : isWin
        ? '<span style="background:#b57c16;color:#fff;padding:1px 6px;border-radius:3px;font-size:11px;">🏆 防守獲勝</span>'
        : r.winner === 'draw'
          ? '<span style="background:#666;color:#fff;padding:1px 6px;border-radius:3px;font-size:11px;">⏳ 平局</span>'
          : '<span style="background:#9e2f2f;color:#fff;padding:1px 6px;border-radius:3px;font-size:11px;">🩹 戰敗修整30分</span>';
    const canReplay = !isPeace && r.defender_blueprint && r.challenger_blueprint;
    const canClaim = !r.claimed && (r.reward_materials || 0) > 0;
    return `
      <div style="background:#faf4e6;border:1.5px solid ${r.read ? '#cbb692' : '#c9922c'};border-radius:6px;padding:8px 10px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
        <div style="flex:1;min-width:220px;">
          <div style="display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:bold;">
            ${badge}
            <span>第 ${r.floor || 1} 層・${outcomeZh[r.campfire_result?.outcome] || '營火遭遇'}${r.challenger_guild_name ? `｜對手：【${r.challenger_guild_name}】` : ''}</span>
          </div>
          <div style="font-size:11px;color:#6b5539;margin-top:3px;">編號：${r.report_id}｜Seed：${r.seed || '-'}｜獎勵：${r.reward_materials || 0} 份材料${r.claimed ? '（已領取）' : ''}</div>
        </div>
        <div style="display:flex;gap:6px;">
          ${canClaim ? `<button class="pixel-btn sm gold btn-mail-claim" data-idx="${idx}">📦 領獎 (+${r.reward_materials})</button>` : ''}
          ${canReplay ? `<button class="pixel-btn sm btn-mail-replay" data-idx="${idx}" style="background:#3a4f78;color:#fff;border-color:#6886bf;">▶ 0-Token 重播</button>` : ''}
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('.btn-mail-claim').forEach(btn => {
    btn.addEventListener('click', () => {
      const r = guildVault.mailReports[Number(btn.dataset.idx)];
      if (!r || r.claimed) return;
      if (r.winner === 'defender' && guildVault.dispatch?.active) {
        if ((guildVault.dispatch.winsClaimed || 0) >= DISPATCH_MAX_WIN_REWARDS) {
          alert(`本趟派遣勝場計獎已達上限（${DISPATCH_MAX_WIN_REWARDS} 場），無法再領取額外勝場材料。`);
          r.claimed = true;
          saveGameProgress();
          renderMailboxPanel();
          return;
        }
        guildVault.dispatch.winsClaimed = (guildVault.dispatch.winsClaimed || 0) + 1;
      }
      guildVault.materials += (r.reward_materials || 0);
      r.claimed = true;
      r.read = true;
      saveGameProgress();
      renderTown();
      renderMailboxPanel();
      updateMailboxBadge();
    });
  });

  listEl.querySelectorAll('.btn-mail-replay').forEach(btn => {
    btn.addEventListener('click', () => {
      const r = guildVault.mailReports[Number(btn.dataset.idx)];
      if (!r) return;
      r.read = true;
      saveGameProgress();
      updateMailboxBadge();
      document.getElementById('dispatchModal')?.classList.remove('open');
      startReplayFromReport(r);
    });
  });
}

function startReplayFromReport(report) {
  if (!report?.defender_blueprint || !report?.challenger_blueprint) return;
  const defHpMp = report.entry_state?.defender_hp_mp_pct || [];
  const chlHpMp = report.entry_state?.challenger_hp_mp_pct || [];
  const leftSq = {
    ...report.defender_blueprint,
    members: (report.defender_blueprint.members || []).map((m, i) => ({
      ...m,
      name: `派遣隊員${i + 1}`,
      entryHpPct: defHpMp[i]?.hp ?? 1,
      entryMpPct: defHpMp[i]?.mp ?? 1,
    })),
  };
  const rightSq = {
    ...report.challenger_blueprint,
    members: (report.challenger_blueprint.members || []).map((m, i) => ({
      ...m,
      name: `陌生挑戰者${i + 1}`,
      entryHpPct: chlHpMp[i]?.hp ?? 1,
      entryMpPct: chlHpMp[i]?.mp ?? 1,
    })),
  };
  currentFloor = report.floor || 1;
  startNodeBattle({
    id: `replay_${report.report_id}`,
    col: 5,
    type: 'replay',
    label: `第 ${currentFloor} 層營火遭遇重播`,
    mapId: report.map_id || 'map_campfire_rest',
    seed: report.seed,
    allyCtbBonus: report.campfire_result?.ctb_bonus?.defender || 0,
    enemyCtbBonus: report.campfire_result?.ctb_bonus?.challenger || 0,
    spectateLeftSquad: leftSq,
    ghostSquad: rightSq,
    replayReport: report,
  });
}

function simulateLocalGhostReport() {
  const floor = guildVault.dispatch?.floor || selectedStartFloor || 2;
  const defBp = guildVault.dispatch?.blueprint
    || buildReplayBlueprint(playerSquad.length === 5 ? playerSquad : guildRoster.slice(0, 5), squadTacticsConfig, floor);
  const foePool = npcGhostSquads.filter(g => !g.isCloud && (g.floor || 1) === floor);
  const foe = foePool.length ? foePool[Math.floor(Math.random() * foePool.length)] : npcGhostSquads[0];
  if (!foe) { alert('尚無可用幽靈對手資料'); return; }
  const rep = {
    report_id: `rep_sim_${Date.now().toString(36)}`,
    floor,
    map_id: 'map_campfire_rest',
    seed: (Date.now() ^ Math.floor(Math.random() * 0xffffff)) >>> 0,
    campfire_result: {
      defender_choice: 'guard',
      challenger_choice: 'ambush',
      outcome: 'defender_counter_ambush',
      ctb_bonus: { defender: -190, challenger: 0 },
    },
    entry_state: {
      defender_hp_mp_pct: [
        { hp: 0.78, mp: 0.85 }, { hp: 0.74, mp: 0.82 }, { hp: 0.81, mp: 0.90 }, { hp: 0.85, mp: 0.88 }, { hp: 0.83, mp: 0.92 },
      ],
      challenger_hp_mp_pct: [
        { hp: 0.90, mp: 0.95 }, { hp: 0.88, mp: 0.90 }, { hp: 0.92, mp: 0.85 }, { hp: 1.00, mp: 1.00 }, { hp: 0.95, mp: 0.90 },
      ],
    },
    winner: 'defender',
    reward_materials: floor === 1 ? 25 : 35,
    defender_blueprint: defBp,
    challenger_blueprint: {
      floor,
      gearTier: foe.gearTier ?? floor,
      slotTiers: foe.slotTiers || null,
      gearMode: foe.gearMode || null,
      squadPolicy: foe.squadPolicy || 'focus_dps',
      squadTempo: foe.squadTempo || 'steady',
      members: foe.members,
    },
    read: false,
    claimed: false,
  };
  if (!guildVault.mailReports) guildVault.mailReports = [];
  guildVault.mailReports.unshift(rep);
  saveGameProgress();
  switchDispatchTab('mailbox');
}

document.getElementById('btnRenameGuild')?.addEventListener('click', () => {
  const cur = guildVault.guildName || '邊境冒險者公會';
  const next = window.prompt('請輸入你的公會名稱（2～12 字，將顯示於戰報信箱、8H 幽靈派遣與好友房碼）：', cur);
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

document.getElementById('btnOpenDispatch')?.addEventListener('click', () => openDispatchModal('dispatch'));
document.getElementById('btnOpenMailbox')?.addEventListener('click', () => openDispatchModal('mailbox'));
document.getElementById('btnCloseDispatch')?.addEventListener('click', () => document.getElementById('dispatchModal')?.classList.remove('open'));
document.getElementById('tabDispatchBtn')?.addEventListener('click', () => switchDispatchTab('dispatch'));
document.getElementById('tabMailboxBtn')?.addEventListener('click', () => switchDispatchTab('mailbox'));
document.getElementById('btnStartDispatch')?.addEventListener('click', startGhostDispatch);
document.getElementById('btnSyncMailbox')?.addEventListener('click', () => syncCloudMailbox());
document.getElementById('btnSimLocalReport')?.addEventListener('click', simulateLocalGhostReport);

boot();
