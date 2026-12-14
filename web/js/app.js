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
  checkKeystoneRequirement,
  getHeroNakedSum,
  getMaxSkillWeight,
  getSurfacedKeystones,
  getUnlockedKeystoneSlots,
  loadAll90Skills,
} from './skills_talents.js';
import { VfxManager } from './vfx_engine.js';
import { fetchCloudGhostSquads, sendCloudBattleLog, uploadCloudGhostSquad } from './cloud_sync.js';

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

// ================= ENCOUNTER POOLS (AREA 1 FLOOR 1) =================
const NORMAL_ENCOUNTERS_EARLY = [
  { mapId: 'f1_01_forest_clearing', enemies: [['mon_boar', 10, 4], ['mon_boar', 10, 8], ['mon_cat', 11, 3], ['mon_axolotl', 11, 9]] },
  { mapId: 'f1_02_twin_trails', enemies: [['mon_boar', 10, 3], ['enemy_oathwood_pup', 10, 6], ['mon_cat', 11, 9], ['mon_axolotl', 11, 5]] },
];
const NORMAL_ENCOUNTERS_MID = [
  { mapId: 'f1_02_twin_trails', enemies: [['v1_knight_boar', 10, 5], ['mon_boar', 10, 8], ['v1_mage_cat', 11, 3], ['v1_rogue_cat_girl', 11, 9], ['mon_axolotl', 12, 6]] },
  { mapId: 'f1_03_creek_hill', enemies: [['v1_knight_boar', 10, 4], ['enemy_oathwood_pup', 10, 7], ['v1_mage_cat', 11, 2], ['v1_rogue_cat_girl', 11, 10], ['mon_cat', 11, 6]] },
];
const F1_ELITE_FLEX_POOL = ['mon_boar', 'mon_cat', 'enemy_oathwood_pup', 'v1_mage_cat', 'v1_rogue_cat_girl'];
const F2_ELITE_FLEX_POOL = ['bar_dog', 'blood_chihuahua', 'longtail_dog', 'glass_cat', 'v1_mage_cat', 'v1_rogue_cat_girl'];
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
  mapId: 'f1_03_creek_hill',
  fixedEnemies: [['scissor_hand', 10, 6], ['v1_knight_boar', 10, 3], ['mon_axolotl', 12, 6]],
  flexCoords: [[11, 2], [11, 9]],
};
const BOSS_ENCOUNTER = {
  mapId: 'f1_boss_oathwood_den',
  enemies: [['boss_oathwood_mad_dog', 11, 6], ['enemy_oathwood_pup', 10, 3], ['enemy_oathwood_pup', 10, 9], ['mon_axolotl', 12, 6]],
};

// ================= ENCOUNTER POOLS (AREA 1 FLOOR 2《密林入侵帶》) =================
const F2_NORMAL_ENCOUNTERS = [
  { mapId: 'f2_01_intrusion_road', ePolicy: 'focus_support', eTempo: 'push',
    enemies: [['bar_dog', 10, 4], ['bar_dog', 10, 8], ['blood_chihuahua', 11, 3], ['blood_chihuahua', 11, 9], ['human_cat_wulala', 12, 6]] },
  { mapId: 'f2_01_intrusion_road', ePolicy: 'focus_dps', eTempo: 'steady',
    enemies: [['construction_axolotl', 10, 4], ['construction_axolotl', 10, 8], ['longtail_dog', 11, 6], ['glass_cat', 12, 3], ['v1_mage_cat', 12, 9]] },
  { mapId: 'f2_01_intrusion_road', ePolicy: 'max_damage', eTempo: 'steady',
    enemies: [['v1_knight_boar', 10, 5], ['longtail_dog', 10, 8], ['v1_rogue_cat_girl', 11, 3], ['glass_cat', 12, 4], ['human_cat_wulala', 12, 9]] },
];
const F2_ELITE_ENCOUNTERS = [
  { name: '五條狗巡邏隊', mapId: 'f2_01_intrusion_road', ePolicy: 'focus_dps', eTempo: 'steady',
    fixedEnemies: [['gojo_dog', 11, 6], ['construction_axolotl', 10, 4], ['human_cat_wulala', 12, 9]],
    flexCoords: [[10, 8], [12, 3]] },
  { name: '橘虎龍突擊隊', mapId: 'f2_01_intrusion_road', ePolicy: 'focus_support', eTempo: 'push',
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
const TAVERN_REFRESH_STAGES = 40;
const SAVE_KEY = 'gate_tactics_arena_save_v1';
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
  materials: 0,
  fruits: 0,
  bossClears: 0,
  maxUnlockedFloor: 1,
  tavernStageProgress: 0,
  inventory: [],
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
      materials: data.vault?.materials || 0,
      fruits: data.vault?.fruits || 0,
      bossClears: data.vault?.bossClears || 0,
      maxUnlockedFloor: Math.max(data.vault?.maxUnlockedFloor || 1, (data.vault?.bossClears || 0) >= 1 ? 2 : 1),
      tavernStageProgress: data.vault?.tavernStageProgress || 0,
      inventory: Array.isArray(data.vault?.inventory) ? data.vault.inventory.map(sanitizeEquipment) : [],
    };
    if (data.squadTactics) {
      squadTacticsConfig = {
        policy: data.squadTactics.policy || 'focus_dps',
        tempo: data.squadTactics.tempo || 'steady',
      };
    }
    guildRoster = data.roster.map(hydrateSavedHero);
    const byId = new Map(guildRoster.map(h => [h.id, h]));
    playerSquad = (data.squadIds || []).map(id => byId.get(id)).filter(Boolean);
    if (playerSquad.length < 5) playerSquad = guildRoster.slice(0, 5);
    const activeSet = new Set(playerSquad.map(h => h.id));
    reserveSquad = (data.reserveIds || []).map(id => byId.get(id)).filter(h => h && !activeSet.has(h.id)).slice(0, 2);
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

function renderTown() {
  document.getElementById('vaultMatBadge').textContent = `📦 公會倉庫：${guildVault.materials} 界門材料`;
  document.getElementById('vaultFruitBadge').textContent = `🍎 庫存靈果：${guildVault.fruits}`;
  document.getElementById('vaultClearBadge').textContent = `👑 層主討伐：${guildVault.bossClears} 次`;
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
  const flTitle = selectedStartFloor === 2 ? '第 1 區《幽暗森林》・第 2 層《密林入侵帶》' : '第 1 區《幽暗森林》・第 1 層《密林外圍》';
  const resTag = reserveSquad.length > 0 ? `（含 🪑 ${reserveSquad.length} 名後備，戰前可 7 選 5 輪換）` : '（可於公會名冊額外編入最多 2 名後備）';
  const switchHint = maxFl >= 2
    ? `<div style="margin-top:6px;"><span id="btnSwitchStartFloor" style="display:inline-block;padding:2px 8px;background:#3a4f38;color:#ffd666;border:1px solid #b89852;border-radius:4px;font-size:11px;cursor:pointer;">🔁 切換出發樓層（目前：第 ${selectedStartFloor} 層 / 已解鎖 1–${maxFl} 層）</span></div>`
    : '';
  enterBtn.querySelector('.town-card-desc').innerHTML = playerSquad.length === 5
    ? `${flTitle}<br/>全隊滿血滿魔出征 13 階爬塔${resTag}${switchHint}`
    : `出戰小隊未滿 5 人（目前 ${playerSquad.length} / 5），請先於「公會成員與編隊」挑選成員`;
  const swEl = document.getElementById('btnSwitchStartFloor');
  if (swEl) {
    swEl.addEventListener('click', e => {
      e.stopPropagation();
      selectedStartFloor = selectedStartFloor >= maxFl ? 1 : selectedStartFloor + 1;
      renderTown();
    });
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
    const roleBadge = inSquad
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
        <div class="roster-actions">
          <button class="pixel-btn sm ${inSquad ? '' : 'gold'} btn-roster-toggle" data-hid="${h.id}" ${!inSquad && playerSquad.length >= 5 ? 'disabled' : ''}>
            ${inSquad ? '移出主力' : '編入主力'}
          </button>
          ${!inSquad ? `<button class="pixel-btn sm btn-reserve-toggle" data-hid="${h.id}" ${!inReserve && reserveSquad.length >= 2 ? 'disabled' : ''}>${inReserve ? '移出後備' : '🪑 編入後備'}</button>` : ''}
          <button class="pixel-btn sm btn-roster-equip" data-hid="${h.id}">🛡️ 裝備</button>
          <button class="pixel-btn sm btn-roster-build" data-hid="${h.id}">📚 技能/天賦</button>
          ${evAllocated > 0 ? `<button class="pixel-btn sm btn-ev-respec" data-hid="${h.id}">↺ 洗點</button>` : ''}
          ${guildVault.fruits > 0 ? `<button class="pixel-btn sm btn-roster-fruit" data-hid="${h.id}">🍎 靈果 (+3)</button>` : ''}
          ${!inSquad && !inReserve && guildRoster.length > 5 ? `<button class="pixel-btn sm btn-roster-fire" data-hid="${h.id}" style="margin-left:auto;">解雇</button>` : ''}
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

document.getElementById('btnTownEnterGate').addEventListener('click', () => {
  if (playerSquad.length === 5) {
    saveGameProgress();
    startNewFloorRun(selectedStartFloor, false);
  }
});
document.getElementById('btnResetSave').addEventListener('click', () => {
  if (window.confirm('確定要清除目前公會存檔，從富二代逃家序章重新開始嗎？')) {
    localStorage.removeItem(SAVE_KEY);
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
document.getElementById('btnRegisterGhostSquad')?.addEventListener('click', async () => {
  if (playerSquad.length !== 5) {
    document.getElementById('townBanner').textContent = '⚠️ 必須編滿 5 名現行主力才能登錄幽靈小隊！';
    return;
  }
  const btn = document.getElementById('btnRegisterGhostSquad');
  btn.disabled = true;
  btn.textContent = '⏳ 登錄中...';
  const ok = await uploadCloudGhostSquad(playerSquad, squadTacticsConfig, 'global');
  btn.disabled = false;
  btn.textContent = '👻 登錄 5 人幽靈小隊';
  if (ok) {
    const avgSum = Math.round(playerSquad.reduce((s, h) => s + getHeroGrowthSum(h), 0) / 5);
    const avgTier = Math.round(playerSquad.reduce((s, h) => s + ((h.equipment?.weapon?.tier || 0) + (h.equipment?.armor?.tier || 0)) / 2, 0) / 5);
    document.getElementById('townBanner').textContent = `👻 已成功登錄目前 5 人主力為幽靈小隊（均裸體 ${avgSum}・均裝 T${avgTier}，原汁原味不縮放，將供相近強度玩家遭遇）！`;
    fetchCloudGhostSquads(50).then(cloudList => {
      const npcOnly = npcGhostSquads.filter(g => !g.isCloud);
      if (cloudList.length > 0) npcGhostSquads = [...cloudList, ...npcOnly];
    }).catch(() => {});
  } else {
    document.getElementById('townBanner').textContent = '⚠️ 雲端連線失敗，暫時無法登錄幽靈小隊，請稍後再試。';
  }
});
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
    const filtered = availSkills.filter(sk => {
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
      const eqBadge = active ? '<span style="background:#2e6b34;color:#fff;font-size:10px;padding:1px 5px;border-radius:3px;margin-right:4px;">✓已裝配</span>' : '';
      return `
        <div class="equip-slot-row" style="${active ? 'border-color:#4f8c4a;background:#e4ebd9;' : ''}">
          <div style="flex:1;" data-skill-tip="${tip}">
            ${eqBadge}<b>【${sk.name}】</b> <span style="font-size:11px;color:#6b5539;">[${sk.route || '通用'}] 配重 ${w} ｜ ${sk.ap} AP${sk.mp ? ` / ${sk.mp} MP` : ''}${sk.cd ? ` / CD ${sk.cd}` : ''} ｜ ${sk.range ? `射程 ${sk.range}` : '自身'}</span>
            <div style="font-size:11px;color:#4a3a26;margin-top:2px;">${sk.shortDesc || sk.desc}</div>
          </div>
          <button class="pixel-btn sm ${active ? '' : 'gold'} btn-sk-toggle" data-skid="${sk.id}" ${overWeight ? 'disabled' : ''}>
            ${active ? '已裝配（卸下）' : '裝配招式'}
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

// ================= SCENE 3: HORIZONTAL 13-STAGE TOWER MAP =================
function buildFloor1Graph() {
  // 13 columns (index 0..12 => stage 1..13)
  const cols = [];
  const laneYs = [96, 205, 314];
  const colSpacing = 82;
  const startX = 46;

  for (let c = 0; c < 13; c++) {
    const x = startX + c * colSpacing;
    if (c === 11) {
      // Stage 12: Fixed Safe Rest Tent
      cols.push([{ id: 'n_11_1', col: 11, lane: 1, x, y: laneYs[1], type: 'safe_camp', label: '安全休息處', icon: '⛺', next: ['n_12_1'] }]);
      continue;
    }
    if (c === 12) {
      // Stage 13: Floor 1 Mini-Boss
      cols.push([{ id: 'n_12_1', col: 12, lane: 1, x, y: laneYs[1], type: 'boss', label: '誓木狂犬', icon: '👑', next: [] }]);
      continue;
    }

    const colNodes = [];
    for (let lane = 0; lane < 3; lane++) {
      let type = 'battle';
      if (c === 0) {
        type = 'battle';
      } else {
        const r = Math.random();
        if (c >= 4) {
          if (r < 0.34) type = 'battle';
          else if (r < 0.64) type = 'event';
          else if (r < 0.84) type = 'elite';
          else type = (c === 10) ? 'event' : 'campfire'; // Never put rest right before Stage 12 safe rest
        } else {
          type = r < 0.58 ? 'battle' : 'event';
        }
      }
      const meta = {
        battle: { icon: '⚔️', label: '魔物' },
        elite: { icon: '💀', label: '菁英' },
        event: { icon: '❓', label: '事件' },
        campfire: { icon: '⛺', label: '休息處' },
      }[type];
      colNodes.push({
        id: `n_${c}_${lane}`,
        col: c,
        lane,
        x,
        y: laneYs[lane] + (Math.random() * 14 - 7),
        type,
        icon: meta.icon,
        label: meta.label,
        next: [],
      });
    }
    cols.push(colNodes);
  }

  // Wire branching paths cleanly from col c -> col c+1
  for (let c = 0; c < 11; c++) {
    const cur = cols[c];
    const nxt = cols[c + 1];
    if (c === 10) {
      for (const n of cur) n.next = ['n_11_1'];
      continue;
    }
    for (const n of cur) {
      // Always connect straight ahead
      n.next.push(nxt[n.lane].id);
      // Optionally branch to adjacent lane
      if (n.lane > 0 && Math.random() < 0.45) n.next.push(nxt[n.lane - 1].id);
      if (n.lane < 2 && Math.random() < 0.45) n.next.push(nxt[n.lane + 1].id);
    }
  }

  // Enforce zero consecutive Rest Sites (⛺->⛺) and zero consecutive Elites (💀->💀) along any connected edge
  const nodeById = new Map();
  for (const col of cols) for (const n of col) nodeById.set(n.id, n);
  for (let c = 0; c < 11; c++) {
    for (const n of cols[c]) {
      if (n.type !== 'campfire' && n.type !== 'elite') continue;
      for (const nxtId of n.next) {
        const dst = nodeById.get(nxtId);
        if (!dst) continue;
        const clashRest = n.type === 'campfire' && (dst.type === 'campfire' || dst.type === 'safe_camp');
        const clashElite = n.type === 'elite' && dst.type === 'elite';
        if (clashRest || clashElite) {
          if (dst.type === 'safe_camp') {
            n.type = 'event'; n.icon = '❓'; n.label = '事件';
          } else {
            const rep = Math.random() < 0.5 ? { type: 'battle', icon: '⚔️', label: '魔物' } : { type: 'event', icon: '❓', label: '事件' };
            dst.type = rep.type; dst.icon = rep.icon; dst.label = rep.label;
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
  towerGraph = buildFloor1Graph();
  if (towerGraph[12] && towerGraph[12][0]) {
    towerGraph[12][0].label = currentFloorBoss.label;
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
  const avail = getAvailableNodeIds();
  const curNode = currentNodeId ? getNodeById(currentNodeId) : null;
  const stepNum = curNode ? curNode.col + 1 : 0;

  const floorTag = currentFloor === 2 ? '第 2 層《密林入侵帶》・' : '第 1 層《密林外圍》・';
  document.getElementById('mapStepBadge').textContent = `${floorTag}第 ${stepNum} / 13 階`;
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
  document.getElementById('campTitle').textContent = isSafe ? '⛺ 第 12 階・安全休息處' : '⛺ 休息處';
  document.getElementById('campDesc').textContent = isSafe
    ? '這裡是層主領域前的安全帳棚休息處，不會遭到任何突襲。選擇「紮營休整」或「潛心修練」，再迎接第 13 階的【誓木狂犬】！'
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

function pickMatchedGhostSquad(forcedBase = null) {
  if (!npcGhostSquads || npcGhostSquads.length === 0) return null;
  const playerAvg = playerSquad.length > 0
    ? Math.round(playerSquad.reduce((s, h) => s + getHeroGrowthSum(h), 0) / playerSquad.length)
    : 140;
  const playerGearTier = playerSquad.length > 0
    ? Math.round(playerSquad.reduce((s, h) => s + ((h.equipment?.weapon?.tier || 0) + (h.equipment?.armor?.tier || 0)) / 2, 0) / playerSquad.length)
    : 0;

  // Helper: scale ONLY NPC fallback squads (real player cloud ghosts are NEVER stat-scaled!)
  const scaleNpcGhost = (base) => {
    const targetAvg = Math.max(115, Math.round(playerAvg * (0.90 + Math.random() * 0.20)));
    const gearTier = Math.min(base.gearTier ?? (targetAvg >= 172 ? 2 : 1), playerGearTier);
    return {
      ...base,
      avgNakedSum: targetAvg,
      gearTier,
      members: (base.members || []).map(m => {
        const cur = STAT_KEYS.reduce((s, k) => s + (m.stats?.[k] || 15), 0);
        const ratio = targetAvg / Math.max(1, cur);
        const scaledStats = {};
        for (const k of STAT_KEYS) scaledStats[k] = Math.max(12, Math.min(100, Math.round((m.stats?.[k] || 15) * ratio)));
        return { ...m, stats: scaledStats };
      }),
    };
  };

  if (forcedBase) {
    return forcedBase.isCloud ? forcedBase : scaleNpcGhost(forcedBase);
  }

  // Unified weighted pool: matching Cloud Player Ghosts (weight 3x, UNSCALED) + matching tier-band NPC Ghosts (weight 1x)
  const cloudSquads = npcGhostSquads.filter(g => g.isCloud);
  let matchedCloud = [];
  for (const pct of [0.10, 0.15]) {
    matchedCloud = cloudSquads.filter(g =>
      Math.abs((g.avgNakedSum || 140) - playerAvg) <= playerAvg * pct &&
      Math.abs((g.gearTier ?? 0) - playerGearTier) <= 1
    );
    if (matchedCloud.length > 0) break;
  }

  const npcAll = npcGhostSquads.filter(g => !g.isCloud);
  const wantBand = (playerAvg >= 162 || playerGearTier >= 2 || currentFloor >= 2) ? 2 : 1;
  const bandNpc = npcAll.filter(g => (g.tierBand || 1) === wantBand);
  const npcPool = bandNpc.length > 0 ? bandNpc : npcAll;

  const weightedPool = [];
  for (const cg of matchedCloud) weightedPool.push({ squad: cg, weight: 3, isCloud: true });
  for (const ng of npcPool) weightedPool.push({ squad: ng, weight: 1, isCloud: false });
  if (weightedPool.length === 0) return null;

  const totalW = weightedPool.reduce((s, x) => s + x.weight, 0);
  let r = Math.random() * totalW;
  let picked = weightedPool[weightedPool.length - 1];
  for (const item of weightedPool) {
    r -= item.weight;
    if (r <= 0) { picked = item; break; }
  }
  return picked.isCloud ? picked.squad : scaleNpcGhost(picked.squad);
}

// ================= GHOST SQUAD PRISONER'S DILEMMA MODAL =================
function openGhostEncounterModal(phase) {
  const ghost = pickMatchedGhostSquad();
  if (!ghost) { openCampfireModal(currentCampfireIsSafe); return; }
  pendingGhostEncounter = { ghost, startBattle: false };
  const titleEl = document.getElementById('ghostTitle');
  const storyEl = document.getElementById('ghostStory');
  const optsEl = document.getElementById('ghostOptions');
  const resEl = document.getElementById('ghostResult');
  const procBtn = document.getElementById('btnGhostProceed');

  resEl.style.display = 'none';
  procBtn.style.display = 'none';

  if (phase === 'before_rest') {
    titleEl.textContent = '🔥 營火異動・發現其他冒險小隊';
    storyEl.textContent = `剛靠近營火，你們便遠遠察覺火堆旁已有五道陌生身影——${ghost.intro_hint}`;
    optsEl.innerHTML = `
      <button class="event-opt" id="btnGhostTurnAway">
        <div class="opt-title">▸ 趁還沒被發現，悄悄轉身離開</div>
        <div class="opt-desc">放棄本次營火休整，但零風險、不損失任何材料。</div>
      </button>
      <button class="event-opt" id="btnGhostApproach">
        <div class="opt-title">▸ 靠近營火接觸對方</div>
        <div class="opt-desc">上前試探對方意圖（進入偷襲／合作／抽身抉擇）。</div>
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
    storyEl.textContent = `你們剛收拾好行囊準備起身，林間突然步出另一支五人小隊！${ghost.intro_hint}`;
    renderGhostDilemmaChoices(ghost);
  }

  document.getElementById('ghostModal').classList.add('open');
}

function resolveGhostDoctrine(ghost) {
  if (ghost.doctrine === 'ambush') return 'ambush';
  if (ghost.doctrine === 'cooperate') return 'cooperate';
  // Scout doctrine: ambush if player squad average HP < 70%, otherwise cooperate
  const avgHpPct = playerSquad.reduce((s, h) => s + h.hp / h.derived.max_hp, 0) / Math.max(1, playerSquad.length);
  return avgHpPct < 0.70 ? 'ambush' : 'cooperate';
}

function renderGhostDilemmaChoices(ghost) {
  const optsEl = document.getElementById('ghostOptions');
  const resEl = document.getElementById('ghostResult');
  const procBtn = document.getElementById('btnGhostProceed');
  optsEl.innerHTML = `
    <button class="event-opt" data-act="ambush">
      <div class="opt-title">▸ 先發制人發動偷襲</div>
      <div class="opt-desc">若對方打算和平相處，我方將奪得先手奇襲優勢；若對方同樣懷有殺意，則正面開戰。</div>
    </button>
    <button class="event-opt" data-act="cooperate">
      <div class="opt-title">▸ 舉手示意，提議和平合作</div>
      <div class="opt-desc">若雙方互信，和平共享物資並獲得本趟材料收益 +5%；若遭對方暗算，則會陷入被動。</div>
    </button>
    <button class="event-opt" data-act="leave">
      <div class="opt-title">▸ 丟下一成材料，趁機抽身離開</div>
      <div class="opt-desc">放棄現有 10% 界門材料換取安全脫身，不發生戰鬥。</div>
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
      if (playerAct === 'cooperate' && foeAct === 'cooperate') {
        runBag.materialBonusPct += 5;
        resEl.textContent = '✨ 雙方放下武器、和平共享了情報與物資！本趟爬塔界門材料收益永久 +5%。';
        pendingGhostEncounter.startBattle = false;
        procBtn.textContent = '道別並繼續前行 ▸';
      } else if (playerAct === 'ambush' && foeAct === 'cooperate') {
        runBag.nextBattleFirstStrike = true;
        resEl.textContent = '⚡ 對方毫無防備，你們的奇襲大獲成功！我方全員開戰獲得先手拉條優勢！';
        pendingGhostEncounter.startBattle = true;
        procBtn.textContent = '發動奇襲戰 ⚔️';
      } else if (playerAct === 'cooperate' && foeAct === 'ambush') {
        runBag.nextBattleAmbushPenalty = true;
        resEl.textContent = '💥 對方假意靠近竟突然暴起偷襲！我方措手不及，開戰陷入先手劣勢！';
        pendingGhostEncounter.startBattle = true;
        procBtn.textContent = '倉促迎戰 ⚔️';
      } else {
        resEl.textContent = '⚔️ 雙方同時識破彼此殺意，劍拔弩張，立刻展開 5v5 正面對決！';
        pendingGhostEncounter.startBattle = true;
        procBtn.textContent = '正面開戰 ⚔️';
      }
    });
  });
}

document.getElementById('btnGhostProceed').addEventListener('click', () => {
  document.getElementById('ghostModal').classList.remove('open');
  if (pendingGhostEncounter && pendingGhostEncounter.startBattle) {
    const ghost = pendingGhostEncounter.ghost;
    pendingGhostEncounter = null;
    startNodeBattle({ ...activeNode, type: 'ghost', label: '陌生冒險小隊遭遇戰', ghostSquad: ghost });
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
      const ghost = pickMatchedGhostSquad();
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
  const isSquadPvp = (node.type === 'ghost' || isArenaBattle) && node.ghostSquad;
  if (isSquadPvp) {
    const pvpMapId = node.mapId || 'map_campfire_rest';
    enc = { mapId: pvpMapId, enemies: [] };
    customEnemies = node.ghostSquad.members.map((m, i) => {
      const wt = m.weaponType || 'greatsword';
      const ac = m.armorClass || 'leather';
      const gTier = node.ghostSquad.gearTier ?? (isArenaBattle ? 2 : 0);
      const eqMap = m.equipment && Object.keys(m.equipment).length > 0
        ? m.equipment
        : makeStarterEquipment(wt, ac);
      if (!m.equipment && gTier >= 1) {
        eqMap.weapon = forgeEquipment({ slot: 'weapon', tier: gTier, weaponType: wt, subtypeId: m.subtypeId || null });
        eqMap.armor = forgeEquipment({ slot: 'armor', tier: gTier, armorClass: ac });
        if (isArenaBattle) {
          eqMap.helmet = forgeEquipment({ slot: 'helmet', tier: gTier, armorClass: ac });
          eqMap.boots = forgeEquipment({ slot: 'boots', tier: gTier, armorClass: ac });
          eqMap.accessory = forgeEquipment({ slot: 'accessory', tier: gTier });
        }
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
      return {
        id: `g_${i}_${node.ghostSquad.id || 'pvp'}`,
        name: isArenaBattle ? (m.name || m.role || `選手${i + 1}`) : '陌生冒險家',
        faction: 'enemy',
        col: 10,
        row: 4 + i,
        coord: offsetToCube(10, 4 + i),
        facing: 3,
        hp: derived.max_hp,
        maxHp: derived.max_hp,
        curMp: derived.max_mp,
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
    enc = { mapId: 'f2_01_intrusion_road', ePolicy: 'focus_fighter', eTempo: 'steady',
      enemies: [['construction_axolotl', 10, 4], ['construction_axolotl', 10, 8], ['bar_dog', 11, 3], ['bar_dog', 11, 9], ['longtail_dog', 11, 6]] };
  } else if (node.type === 'boss') {
    enc = currentFloor === 2 ? (currentFloorBoss || F2_BOSS_ENCOUNTERS[0]) : BOSS_ENCOUNTER;
  } else if (node.type === 'elite') {
    const rawElite = currentFloor === 2 ? F2_ELITE_ENCOUNTERS[Math.floor(Math.random() * F2_ELITE_ENCOUNTERS.length)] : ELITE_ENCOUNTER;
    enc = buildEliteEncounter(rawElite, currentFloor);
  } else {
    if (currentFloor === 2) {
      enc = F2_NORMAL_ENCOUNTERS[Math.floor(Math.random() * F2_NORMAL_ENCOUNTERS.length)];
    } else {
      const pool = node.col < 4 ? NORMAL_ENCOUNTERS_EARLY : NORMAL_ENCOUNTERS_MID;
      enc = pool[Math.floor(Math.random() * pool.length)];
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
  currentMap = node.type === 'boss' || node.type === 'crystal_frog' ? baseMap : mutateHexMap(baseMap, Date.now() & 65535);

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
  const allies = playerSquad.map((h, i) => {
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
  const enemies = customEnemies || enc.enemies.map(([mid, col, row], i) => makeEnemyFromDb(mid, col, row, i));
  for (const u of [...allies, ...enemies]) preloadSprite(u.sprite);

  const opts = {
    floor: currentFloor,
    stageLabel: `第 ${currentFloor} 層・第 ${node.col + 1} 階（${node.label}）`,
    nodeType: node.type,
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
    allySquadPolicy: squadTacticsConfig.policy,
    allySquadTempo: squadTacticsConfig.tempo,
    enemySquadPolicy: isSquadPvp ? node.ghostSquad?.squadPolicy : enc.ePolicy,
    enemySquadTempo: isSquadPvp ? node.ghostSquad?.squadTempo : enc.eTempo,
  });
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

  // Pull next animation from battle.animQueue (vfx, popup, hp_sync fire in exact chronological order!)
  while (battle.animQueue.length > 0 && (battle.animQueue[0].type === 'vfx' || battle.animQueue[0].type === 'popup' || battle.animQueue[0].type === 'hp_sync')) {
    const ev = battle.animQueue.shift();
    if (ev.type === 'vfx') {
      const ft = currentMap.tiles.get(coordKey(offsetToCube(ev.fromCol, ev.fromRow)));
      const tt = currentMap.tiles.get(coordKey(offsetToCube(ev.toCol, ev.toRow)));
      const p1 = hexToPixel(ev.fromCol, ev.fromRow, ft ? ft.height : 0);
      const p2 = hexToPixel(ev.toCol, ev.toRow, tt ? tt.height : 0);
      vfx.spawn({ shape: ev.shape, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, color: ev.color, size: ev.size });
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
  // Strict expedition isolation: Arena battles never mutate playerSquad HP/MP, bag, growth, or tavern counter
  if (!isArena) {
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
  if (battle.winner === 'ally' && !activeNode?.isLocalGhostTest && !isArena) {
    recordTavernStageProgress(1);
    const baseGain = activeNode.type === 'boss' ? 35 : activeNode.type === 'double_pack' ? 32 : activeNode.type === 'crystal_frog' ? 25 : activeNode.type === 'ghost' ? 22 : activeNode.type === 'elite' ? 16 : 8;
    const hasLogistics = [...playerSquad, ...reserveSquad].some(h => hasHeroPersonality(h, '後勤專家'));
    const logisticsMult = hasLogistics ? 1.12 : 1;
    matGain = Math.round(baseGain * (1 + (runBag.materialBonusPct || 0) / 100) * logisticsMult);
    runBag.materials += matGain;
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
        ? (isBoss ? '👑 第 1 層層主討伐成功！' : '🏆 戰鬥勝利！')
        : '🏃 戰敗緊急撤離';

  const growthLine = growthSummary.length > 0 ? ` 實戰成長：${growthSummary.join('、')}。` : '';
  document.getElementById('resSubtitle').textContent = isEscaped
    ? '結晶蛙趁著包圍網露出的空隙鑽入裂隙深處，沒能攔下牠的結晶戰利品。'
    : isDraw
      ? `雙方鏖戰滿 20 戰場輪次未分勝負！本趟爬塔強制結束，你們可將先前已累積的 ${runBag.materials} 份界門材料全數帶回公會倉庫。`
      : isWin
        ? (isBoss
            ? `你成功擊倒了【誓木狂犬】，獲得界門材料 × ${matGain}！目前背包共累積 ${runBag.materials} 份界門材料。${growthLine}`
            : `經歷 ${report.turns} 次行動擊退目標，獲得界門材料 × ${matGain}。${growthLine}`)
        : `你們在危急關頭匆忙逃離了界門裂隙……混亂中護住了 30%（${salvagedMat} 份）界門材料帶回公會，已累積的實戰成長全數保留，其餘未撤離戰利品則遺落於裂隙之中。`;

  const maxVal = Math.max(
    1,
    ...report.allies.map(a => Math.max(a.dmgDealt, a.dmgTaken, (a.healDone || 0) + (a.shieldDone || 0)))
  );
  const isArenaOrGhost = activeNode?.type === 'arena' || activeNode?.type === 'ghost' || !!activeNode?.isLocalGhostTest;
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
          <div class="res-unit-hover-trigger" data-unit-key="${uKey}" title="滑鼠移上查看完整配招與素質" style="display:flex;align-items:center;gap:7px;cursor:help;">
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
  const buildUnitInspectorHtml = u => {
    const st = u.effectiveStats || u.baseStats || {};
    const nakedSum = ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'].reduce((s, k) => s + (Number(u.baseStats?.[k]) || 0), 0);
    const ksNames = (u.keystones || []).map(kid => CORE_KEYSTONES.find(k => k.id === kid)?.name || kid);
    const skLines = (u.skills || []).map(sk => {
      const lib = SKILL_LIBRARY.find(x => x.id === sk.id);
      const brNames = (sk.branches || []).map(bid => lib?.branches?.find(b => b.id === bid)?.name || bid);
      return `• <b>${sk.name}</b>${brNames.length ? ` <span style="color:#7c4a03;">[${brNames.join(' / ')}]</span>` : ''}`;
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
      <div style="margin-bottom:5px;"><b>配招清單</b>：<br/>${skLines.length ? skLines.join('<br/>') : '基礎普攻'}</div>
      ${eqLines.length ? `<div style="font-size:11px;color:#5a452e;border-top:1px dashed #d5c19c;padding-top:4px;"><b>裝備</b>：${eqLines.join(' ／ ')}</div>` : ''}
    `;
  };
  const placePopover = ev => {
    const pad = 14;
    const w = popEl.offsetWidth || 320;
    const h = popEl.offsetHeight || 240;
    let left = ev.clientX + pad;
    let top = ev.clientY + pad;
    if (left + w > window.innerWidth - 8) left = Math.max(8, ev.clientX - w - pad);
    if (top + h > window.innerHeight - 8) top = Math.max(8, window.innerHeight - h - 8);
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
  if (activeNode?.type === 'arena') {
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
    stageTitleEl.textContent = `🌲 第 1 層・第 ${activeNode.col + 1} 階｜${activeNode.label}（第 ${Math.min(20, battle.cycleNum || 1)} / 20 輪）`;
  }
  const allies = battle.units.filter(u => u.faction === 'ally');
  const enemies = battle.units.filter(u => u.faction === 'enemy');

  const renderRow = u => `
    <div class="unit-row ${u.id === selectedUnitId ? 'selected' : ''} ${u.alive ? '' : 'dead'}" data-uid="${u.id}" data-skill-tip="${formatUnitHoverTooltip(u).replace(/"/g, '&quot;')}">
      <img src="${u.sprite}" alt="${u.name}" />
      <div class="unit-info">
        <div class="unit-name" style="color:${u.faction === 'ally' ? '#8de08f' : '#f08a8a'}">${u.name}${u.shield > 0 ? ` 🛡️${u.shield}` : ''}</div>
        <div class="unit-sub">HP ${u.hp}/${u.maxHp} ｜ MP ${u.curMp} ｜ <span style="color:#ffd666;font-weight:bold;">AP ${u.ap}</span></div>
      </div>
    </div>
  `;
  allyListEl.innerHTML = allies.map(renderRow).join('');
  enemyListEl.innerHTML = enemies.map(renderRow).join('');
  bindSkillTooltips(allyListEl);
  bindSkillTooltips(enemyListEl);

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
    }

    traceHex(x, y, HEX_R - 1);
    ctx.fillStyle = pal.fill;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = pal.stroke;
    ctx.stroke();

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

    // Render active Ground Zones (formations / smoke / thunder jail / warning zone)
    if (battle.groundZones && battle.groundZones.length > 0) {
      const zoneColors = {
        smoke: 'rgba(180, 190, 195, 0.34)',
        arcane_amp: 'rgba(179, 127, 235, 0.30)',
        sanctuary: 'rgba(255, 214, 102, 0.28)',
        thunder_jail: 'rgba(105, 192, 255, 0.30)',
        mirage_mist: 'rgba(135, 232, 222, 0.28)',
        bagua: 'rgba(115, 209, 61, 0.26)',
        fire_warn: 'rgba(255, 120, 117, 0.24)',
      };
      for (const z of battle.groundZones) {
        if (hexDistance(t.coord, z.centerCoord) <= z.radius) {
          traceHex(x, y, HEX_R - 3);
          ctx.fillStyle = zoneColors[z.kind] || 'rgba(255,255,255,0.2)';
          ctx.fill();
        }
      }
    }

    // Render Ground Objects (🪓 embedded battle-axe / 🪤 snare trap)
    if (battle.groundObjects && battle.groundObjects.length > 0) {
      for (const obj of battle.groundObjects) {
        if (coordKey(obj.coord) === k) {
          ctx.save();
          ctx.font = 'bold 18px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(obj.kind === 'axe' ? '🪓' : '🪤', x, y + 2);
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
      // Sprites naturally face right -> scale(+1) faces right, scale(-1) faces left (#1)
      ctx.scale(vs.faceRight ? 1 : -1, scaleY);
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
    ctx.scale(g.faceRight ? 1 : -1, 1);
    ctx.globalAlpha = p * 0.92;
    if (p > 0.65) ctx.filter = 'brightness(2.5)';
    ctx.drawImage(img, -size / 2, -size + 12, size, size);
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
          • <b>重劍／巨斧【重刃破盾】</b>：普攻與武器戰技對護盾傷害 +35%，對持有【態勢】目標傷害 +10%。<br/>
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
        <h4>橫向 13 階界門爬塔與 ⛺ 休息處</h4>
        • <b>第 1–11 階</b>：自由選擇推進路線（⚔️ 魔物／💀 菁英／❓ 事件／⛺ 休息處），相鄰路線絕不連出兩個休息處或兩個菁英。<br/>
        • <b>第 12 階（安全休息處）</b>：層主前的絕對安全帳棚，可於「紮營休整（回 30% 血 / 20% 魔）」與「潛心修練（全隊 +2 成長點）」二選一。<br/>
        • <b>第 13 階（層主頭目）</b>：擊敗【誓木狂犬】安全帶回全部界門材料與靈果；若不幸戰敗撤退，仍可保底帶回 <b>30% 材料</b>與本趟已累積之實戰成長！<br/>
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
    openTown('歡迎回到邊境公會！已自動載入你上次的公會名冊與倉庫進度。');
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
    name: `好友公會小隊（${playerSquad.map(h => h.name).slice(0, 2).join('、')}等）`,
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
}

document.getElementById('btnTownArena')?.addEventListener('click', openArenaModal);
document.getElementById('btnCloseArena')?.addEventListener('click', () => {
  document.getElementById('arenaModal')?.classList.remove('open');
});
document.querySelectorAll('#arenaTabs .gambit-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('#arenaTabs .gambit-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    const isTop = tab.dataset.tab === 'top16';
    document.getElementById('arenaTabTop16').style.display = isTop ? 'block' : 'none';
    document.getElementById('arenaTabRoomcode').style.display = isTop ? 'none' : 'block';
  });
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

boot();
