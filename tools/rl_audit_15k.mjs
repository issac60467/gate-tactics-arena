/**
 * Gate Tactics Arena — 15,000-Battle Dual-Floor Environment & RL Balance Auditor (0-Token)
 * Floor 1《密林外圍》: 7,500 battles (6,000 diverse sampling + 1,500 evolutionary RL)
 * Floor 2《密林入侵帶》: 7,500 battles (6,000 diverse sampling + 1,500 evolutionary RL)
 * Covers: 67 equipment subtypes, 10 rare derived stats, 49 personalities, 90 skills, 21 keystones,
 *         F1/F2 normal/elite/boss encounters + 10 RL Ghost Squads.
 * Output: logs/RL_15000場平衡體檢報告.md (optimized for web AI skill upload)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { SKILL_LIBRARY, CORE_KEYSTONES, loadAll90Skills } from '../web/js/skills_talents.js';
import {
  PERSONALITIES,
  STAT_KEYS,
  buildBehaviorPresetGambits,
  computeCombatStats,
  refreshHeroStats,
  isSkillUsableWithWeapon,
  rollAndApplyMonsterVariant,
} from '../web/js/formulas.js';
import {
  WEAPON_TYPES,
  WEAPON_SUBTYPES,
  ARMOR_CLASSES,
  forgeEquipment,
  makeStarterEquipment,
} from '../web/js/forge_engine.js';
import { BattleSession } from '../web/js/combat_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'web', 'data');

const rawSkills = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'skills', 'all_90_skills.json'), 'utf8'));
loadAll90Skills(Array.isArray(rawSkills) ? rawSkills : rawSkills.skills);

const f1Mons = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'monsters', 'area1_floor1.json'), 'utf8')).monsters;
const f2Mons = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'monsters', 'area1_floor2.json'), 'utf8')).monsters;
const monsterDb = Object.fromEntries([...f1Mons, ...f2Mons].map(m => [m.id, m]));

const rawGhosts = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'ghosts', 'npc_ghost_squads.json'), 'utf8'));
const ALL_GHOSTS = Array.isArray(rawGhosts) ? rawGhosts : (rawGhosts.squads || []);
const F1_GHOSTS = ALL_GHOSTS.filter(g => !g.id.includes('_f2_'));
const F2_GHOSTS = ALL_GHOSTS.filter(g => g.id.includes('_f2_'));

const mapDb = {};
for (const sub of ['area1_floor1', 'area1_floor2']) {
  const dir = path.join(DATA_DIR, 'maps', sub);
  for (const fn of fs.readdirSync(dir)) {
    if (!fn.endsWith('.json')) continue;
    mapDb[fn.replace('.json', '')] = JSON.parse(fs.readFileSync(path.join(dir, fn), 'utf8'));
  }
}

const ALLY_SPAWNS = [[3, 4], [3, 8], [2, 2], [2, 6], [2, 10]];
const GHOST_SPAWNS = [[10, 4], [10, 8], [11, 2], [11, 6], [11, 10]];
const WEAPON_KEYS = Object.keys(WEAPON_TYPES);
const ARMOR_KEYS = Object.keys(ARMOR_CLASSES);
const BEHAVIOR_MODES = ['vanguard', 'flank', 'snipe', 'support', 'disrupt'];
const POLICIES = ['balanced', 'focus_dps', 'protect_core', 'aoe_pressure'];
const TEMPOS = ['steady', 'blitz', 'turtle'];
const RARE_KEYS = [
  'phys_pen_pct', 'mag_pen_pct', 'heal_sustain_pct', 'shield_break_pct', 'anti_heal_pct',
  'dmg_red_pct', 'execute_dmg_pct', 'opening_ctb_pull', 'hit_stagger', 'universal_crit_dmg',
];
const RARE_LABELS = {
  phys_pen_pct: '★物穿%',
  mag_pen_pct: '★法穿%',
  heal_sustain_pct: '★續療%',
  shield_break_pct: '★破盾%',
  anti_heal_pct: '★減療%',
  dmg_red_pct: '★減傷%',
  execute_dmg_pct: '★處決%',
  opening_ctb_pull: '★先機',
  hit_stagger: '★壓制退條',
  universal_crit_dmg: '★通用暴傷%',
};

// Archetype stat templates
const ARCHETYPES = [
  { name: '重坦', wt: 'shield_sword', ac: 'plate', bm: 'vanguard', w: { STR: 20, AGI: 12, CON: 42, PER: 14, MAG: 12, CHA: 25 } },
  { name: '戰刃', wt: 'greatsword', ac: 'plate', bm: 'vanguard', w: { STR: 42, AGI: 24, CON: 28, PER: 14, MAG: 12, CHA: 12 } },
  { name: '長柄', wt: 'polearm', ac: 'plate', bm: 'vanguard', w: { STR: 34, AGI: 18, CON: 34, PER: 22, MAG: 12, CHA: 14 } },
  { name: '刺客', wt: 'dagger', ac: 'leather', bm: 'flank', w: { STR: 20, AGI: 42, CON: 18, PER: 34, MAG: 12, CHA: 12 } },
  { name: '射手', wt: 'bow', ac: 'leather', bm: 'snipe', w: { STR: 20, AGI: 28, CON: 16, PER: 42, MAG: 12, CHA: 14 } },
  { name: '砲法', wt: 'staff', ac: 'robe', bm: 'snipe', w: { STR: 12, AGI: 18, CON: 18, PER: 24, MAG: 44, CHA: 20 } },
  { name: '聖補', wt: 'staff', ac: 'robe', bm: 'support', w: { STR: 12, AGI: 16, CON: 28, PER: 16, MAG: 24, CHA: 44 } },
  { name: '魔劍', wt: 'greatsword', ac: 'leather', bm: 'flank', w: { STR: 34, AGI: 24, CON: 22, PER: 14, MAG: 34, CHA: 12 } },
  { name: '法坦', wt: 'staff', ac: 'plate', bm: 'disrupt', w: { STR: 14, AGI: 14, CON: 38, PER: 16, MAG: 38, CHA: 18 } },
  { name: '遊俠', wt: 'bow', ac: 'leather', bm: 'disrupt', w: { STR: 16, AGI: 30, CON: 18, PER: 34, MAG: 22, CHA: 16 } },
];

const F1_ELITE_FLEX = ['mon_boar', 'mon_cat', 'enemy_oathwood_pup', 'v1_mage_cat', 'v1_rogue_cat_girl'];
const F2_ELITE_FLEX = ['bar_dog', 'blood_chihuahua', 'longtail_dog', 'glass_cat', 'v1_mage_cat', 'v1_rogue_cat_girl'];

const F1_ENCOUNTERS = [
  { id: 'f1_norm_1', label: 'F1普怪・林道巡邏', type: 'normal', mapId: 'f1_01_forest_clearing', enemies: [['mon_boar', 10, 4], ['mon_cat', 11, 2], ['enemy_oathwood_pup', 10, 8], ['mon_axolotl', 11, 10]] },
  { id: 'f1_norm_2', label: 'F1普怪・雙徑伏兵', type: 'normal', mapId: 'f1_02_twin_trails', enemies: [['v1_knight_boar', 10, 5], ['v1_mage_cat', 11, 3], ['v1_rogue_cat_girl', 11, 8], ['mon_boar', 10, 9]] },
  { id: 'f1_norm_3', label: 'F1普怪・溪丘野群', type: 'normal', mapId: 'f1_03_creek_hill', enemies: [['mon_boar', 10, 3], ['v1_mage_cat', 11, 6], ['enemy_oathwood_pup', 10, 7], ['v1_rogue_cat_girl', 11, 10]] },
  { id: 'f1_elite', label: 'F1菁英・剪刀手伏擊', type: 'elite', mapId: 'f1_03_creek_hill', enemies: [['elite_scissor_hand', 10, 6], ['v1_knight_boar', 10, 3], ['mon_axolotl', 12, 6]], flexCoords: [[11, 2], [11, 9]] },
  { id: 'f1_boss', label: 'F1層主・誓木狂犬', type: 'boss', mapId: 'f1_boss_oathwood_den', enemies: [['boss_oathwood_mad_dog', 11, 6], ['enemy_oathwood_pup', 10, 3], ['enemy_oathwood_pup', 10, 9], ['v1_mage_cat', 11, 2]] },
  { id: 'f1_ghost', label: 'F1幽靈・陌生冒險隊', type: 'ghost', mapId: 'f1_01_forest_clearing', enemies: [] },
];

const F2_ENCOUNTERS = [
  { id: 'f2_norm_1', label: 'F2普怪・林道入侵者', type: 'normal', mapId: 'f2_01_intrusion_road', ePolicy: 'focus_dps', eTempo: 'blitz', enemies: [['bar_dog', 10, 4], ['blood_chihuahua', 10, 8], ['longtail_dog', 11, 2], ['glass_cat', 11, 6], ['human_cat_wulala', 11, 10]] },
  { id: 'f2_norm_2', label: 'F2普怪・違建工地群', type: 'normal', mapId: 'f2_01_intrusion_road', ePolicy: 'focus_dps', eTempo: 'steady', enemies: [['construction_axolotl', 10, 4], ['construction_axolotl', 10, 8], ['bar_dog', 11, 3], ['longtail_dog', 11, 9], ['v1_mage_cat', 11, 6]] },
  { id: 'f2_elite_gojo', label: 'F2菁英・五條狗小隊', type: 'elite', mapId: 'f2_01_intrusion_road', ePolicy: 'aoe_pressure', eTempo: 'steady', enemies: [['gojo_dog', 11, 6], ['construction_axolotl', 10, 4], ['human_cat_wulala', 12, 9]], flexCoords: [[10, 8], [12, 3]] },
  { id: 'f2_elite_tiger', label: 'F2菁英・橘虎龍小隊', type: 'elite', mapId: 'f2_01_intrusion_road', ePolicy: 'focus_dps', eTempo: 'blitz', enemies: [['orange_tiger_dragon', 10, 6], ['construction_axolotl', 10, 3], ['human_cat_wulala', 12, 6]], flexCoords: [[11, 9], [11, 4]] },
  { id: 'f2_boss_duke', label: 'F2層主・豬公爵行軍陣', type: 'boss', mapId: 'f2_02_duke_march', ePolicy: 'protect_core', eTempo: 'steady', enemies: [['boss_pig_duke', 11, 6], ['bar_dog', 10, 4], ['longtail_dog', 10, 8], ['v1_knight_boar', 10, 2], ['glass_cat', 11, 10]] },
  { id: 'f2_boss_bear', label: 'F2層主・巨浪巨熊淺灘', type: 'boss', mapId: 'f2_03_rapid_shallows', ePolicy: 'aoe_pressure', eTempo: 'blitz', enemies: [['boss_wave_bear', 11, 6], ['construction_axolotl', 10, 4], ['human_cat_wulala', 11, 2], ['blood_chihuahua', 10, 9]] },
  { id: 'f2_ghost', label: 'F2幽靈・高階冒險隊', type: 'ghost', mapId: 'f2_01_intrusion_road', enemies: [] },
];

const pick = arr => arr[Math.floor(Math.random() * arr.length)];

function scaleStats(weights, targetSum) {
  const sum = Object.values(weights).reduce((a, b) => a + b, 0);
  const out = {};
  for (const k of STAT_KEYS) {
    const jitter = 0.88 + Math.random() * 0.24;
    out[k] = Math.max(10, Math.min(100, Math.round((weights[k] / sum) * targetSum * jitter)));
  }
  return out;
}

function buildRandomHero(idx, floor, forceArchetype = null, genome = null) {
  const arch = forceArchetype || pick(ARCHETYPES);
  const wt = genome?.wt || arch.wt;
  const ac = genome?.ac || arch.ac;
  const bm = genome?.bm || arch.bm;
  const targetSum = floor === 1 ? (140 + Math.floor(Math.random() * 14)) : (164 + Math.floor(Math.random() * 16));
  const baseStats = scaleStats(arch.w, targetSum);

  const gearTier = floor === 1 ? (Math.random() < 0.65 ? 1 : 0) : (Math.random() < 0.70 ? 2 : 1);
  const equipment = makeStarterEquipment(wt, ac);
  if (gearTier >= 1) {
    const subs = WEAPON_SUBTYPES[wt] || [];
    const subId = genome?.subId || (subs.length ? pick(subs).id : undefined);
    equipment.weapon = forgeEquipment({ slot: 'weapon', tier: gearTier, weaponType: wt, subtypeId: subId });
    equipment.armor = forgeEquipment({ slot: 'armor', tier: gearTier, armorClass: ac });
    if (floor === 2 || Math.random() < 0.5) {
      equipment.helmet = forgeEquipment({ slot: 'helmet', tier: gearTier, armorClass: ac });
      equipment.boots = forgeEquipment({ slot: 'boots', tier: gearTier, armorClass: ac });
      equipment.accessory = forgeEquipment({ slot: 'accessory', tier: gearTier });
    }
  }

  // Assign 1-2 personalities uniformly across all 49 personalities
  const pers1 = genome?.pers ? (PERSONALITIES.find(p => p.name === genome.pers) || pick(PERSONALITIES)) : pick(PERSONALITIES);
  const personalities = [pers1];
  if (Math.random() < 0.35) {
    const pers2 = pick(PERSONALITIES);
    if (pers2.name !== pers1.name) personalities.push(pers2);
  }

  // Pick 3 compatible skills from all 90 skills
  const usable = SKILL_LIBRARY.filter(s => isSkillUsableWithWeapon(s, wt));
  const skills = [];
  if (genome?.skillIds) {
    for (const sid of genome.skillIds) {
      const sk = usable.find(s => s.id === sid);
      if (sk && !skills.some(x => x.id === sk.id)) skills.push({ ...sk });
    }
  }
  let guard = 0;
  while (skills.length < 3 && usable.length > 0 && guard++ < 40) {
    const sk = pick(usable);
    if (!skills.some(x => x.id === sk.id)) {
      const c = { ...sk };
      if (wt === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
      skills.push(c);
    }
  }

  // Pick 1 eligible keystone if stat meets reqMin (single >= 45) or reqSum (dual >= 120)
  const eligibleKs = CORE_KEYSTONES.filter(ks => {
    if (ks.reqMin) return (baseStats[ks.stats[0]] || 0) >= ks.reqMin;
    if (ks.reqSum) return ks.stats.reduce((s, k) => s + (baseStats[k] || 0), 0) >= ks.reqSum;
    return false;
  });
  const keystones = eligibleKs.length > 0 ? [pick(eligibleKs).id] : [];

  const h = {
    id: `a_${idx}`,
    name: `${arch.name}${idx}`,
    faction: 'ally',
    weaponType: wt,
    appearance: null,
    baseStats,
    evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
    autoStatCap: Object.fromEntries(STAT_KEYS.map(k => [k, 100])),
    equipment,
    personalities,
    keystones,
    behaviorMode: bm,
    idleAction: (wt === 'shield_sword' || wt === 'polearm') ? 'guard' : 'basic_attack',
    skills,
    gambits: buildBehaviorPresetGambits(skills, bm),
    _sixthManActive: personalities.some(p => p.name === '最佳第六人') && Math.random() < 0.5,
  };
  refreshHeroStats(h, false);
  const [col, row] = ALLY_SPAWNS[idx];
  return {
    ...h,
    col, row,
    coord: offsetToCube(col, row),
    facing: 0,
    hp: h.derived.max_hp,
    maxHp: h.derived.max_hp,
    curMp: h.derived.max_mp,
    maxMp: h.derived.max_mp,
    movePoints: h.derived.move_points,
    boss: false,
  };
}

function buildEnemyUnit(mid, col, row, idx, floor) {
  const m = monsterDb[mid];
  const isBoss = !!m.is_boss;
  const isElite = !!m.is_elite || mid.startsWith('elite_') || mid === 'gojo_dog' || mid === 'orange_tiger_dragon';
  const baseStats = (floor === 2 && mid.startsWith('v1_')) ? scaleStats(m.stats, 168) : { ...m.stats };
  const { variant, stats, derived, behaviorMode } = rollAndApplyMonsterVariant(
    baseStats, mid, m.behavior_mode || 'vanguard', floor, isBoss
  );
  const sharedPool = PERSONALITIES.filter(p => !p.playerOnly && !p.rare);
  const pers = [];
  if (isBoss || isElite) {
    for (const n of (m.personalities || []).slice(0, 1)) {
      const f = PERSONALITIES.find(x => x.name === n);
      pers.push(f ? { ...f } : { name: n });
    }
  }
  if (pers.length < (isBoss || isElite ? 2 : 1)) pers.push(pick(sharedPool));
  return {
    id: `e_${idx}_${mid}`,
    name: m.name,
    faction: 'enemy',
    col, row,
    coord: offsetToCube(col, row),
    facing: 3,
    hp: derived.max_hp,
    maxHp: derived.max_hp,
    curMp: derived.max_mp,
    maxMp: derived.max_mp,
    movePoints: derived.move_points,
    boss: isBoss,
    elite: isElite,
    baseStats: stats,
    derived,
    variant,
    race_trait: m.race_trait || '',
    personalities: pers,
    behaviorMode,
    skills: (m.skills || []).map(s => ({ ...s })),
  };
}

function buildGhostEnemies(floor) {
  const ghost = pick(floor === 1 ? F1_GHOSTS : F2_GHOSTS);
  return {
    ghost,
    units: ghost.members.map((m, i) => {
      const wt = m.weaponType || 'greatsword';
      const ac = m.armorClass || 'leather';
      const gTier = floor === 1 ? 1 : 2;
      const eqMap = makeStarterEquipment(wt, ac);
      eqMap.weapon = forgeEquipment({ slot: 'weapon', tier: gTier, weaponType: wt });
      eqMap.armor = forgeEquipment({ slot: 'armor', tier: gTier, armorClass: ac });
      const skills = (m.skillIds || [])
        .map(sid => SKILL_LIBRARY.find(s => s.id === sid))
        .filter(Boolean)
        .map(s => {
          const c = { ...s };
          if (wt === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
          return c;
        });
      const h = {
        id: `g_${i}`,
        name: `幽靈${i}`,
        faction: 'enemy',
        weaponType: wt,
        appearance: null,
        baseStats: { ...m.stats },
        evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
        equipment: eqMap,
        personalities: [],
        keystones: Array.isArray(m.keystones) ? m.keystones : [],
        behaviorMode: m.behaviorMode || 'vanguard',
        idleAction: m.idleAction || 'basic_attack',
        skills,
        gambits: Array.isArray(m.gambits) && m.gambits.length > 0 ? m.gambits : buildBehaviorPresetGambits(skills, m.behaviorMode || 'vanguard'),
      };
      refreshHeroStats(h, false);
      const [col, row] = GHOST_SPAWNS[i];
      return {
        ...h,
        col, row,
        coord: offsetToCube(col, row),
        facing: 3,
        hp: h.derived.max_hp,
        maxHp: h.derived.max_hp,
        curMp: h.derived.max_mp,
        maxMp: h.derived.max_mp,
        movePoints: h.derived.move_points,
        boss: false,
      };
    }),
  };
}

function createEmptyStats() {
  return {
    total: 0, wins: 0, losses: 0, draws: 0, errors: 0, errorSamples: [],
    totalTurns: 0, totalCycles: 0,
    byEnc: {},          // id -> { label, n, w, d, turns }
    byPers: {},         // name -> { n, w }
    byWeaponType: {},   // wt -> { n, w }
    byWeaponSub: {},    // subName -> { wt, n, w }
    byArmor: {},        // ac -> { n, w }
    byRare: {},         // rareKey -> { n, w }
    bySkill: {},        // skillName -> { n, w, casts, dmg, heal }
    byKeystone: {},     // ksName -> { n, w }
    topSquads: [],      // RL evolved squads
  };
}

function inc(map, key, win, extra = null) {
  if (!map[key]) map[key] = { n: 0, w: 0, ...(extra || {}) };
  map[key].n++;
  if (win) map[key].w++;
}

function runOneBattle(floor, allies, enc, policy, tempo, stats) {
  const mapObj = buildHexMap(mapDb[enc.mapId]);
  let enemies;
  let ePolicy = enc.ePolicy || 'balanced';
  let eTempo = enc.eTempo || 'steady';
  if (enc.type === 'ghost') {
    const built = buildGhostEnemies(floor);
    enemies = built.units;
    ePolicy = built.ghost.squadPolicy || 'balanced';
    eTempo = built.ghost.squadTempo || 'steady';
  } else {
    const flexPool = floor === 2 ? F2_ELITE_FLEX : F1_ELITE_FLEX;
    const specs = [
      ...enc.enemies,
      ...(enc.flexCoords || []).map(([c, r]) => [pick(flexPool), c, r]),
    ];
    enemies = specs.map(([mid, c, r], i) => buildEnemyUnit(mid, c, r, i, floor));
  }

  let session;
  try {
    session = new BattleSession(mapObj, [...allies, ...enemies], {
      floor,
      stageLabel: enc.label,
      nodeType: enc.type,
      allySquadPolicy: policy,
      allySquadTempo: tempo,
      enemySquadPolicy: ePolicy,
      enemySquadTempo: eTempo,
    });
    let safety = 0;
    while (!session.winner && safety++ < 260) {
      session.stepTurn();
    }
  } catch (err) {
    stats.errors++;
    if (stats.errorSamples.length < 5) stats.errorSamples.push(`${enc.id}: ${err.message}`);
    return false;
  }

  const win = session.winner === 'ally';
  const draw = session.winner === 'draw' || !session.winner;
  stats.total++;
  if (win) stats.wins++;
  else if (draw) stats.draws++;
  else stats.losses++;
  stats.totalTurns += session.turnCount || 0;
  stats.totalCycles += session.cycleNum || 1;

  if (!stats.byEnc[enc.id]) stats.byEnc[enc.id] = { label: enc.label, n: 0, w: 0, d: 0, turns: 0, cycles: 0, winHpPctSum: 0 };
  stats.byEnc[enc.id].n++;
  if (win) {
    stats.byEnc[enc.id].w++;
    const origAllies = session.units.filter(u => u.faction === 'ally' && !u.isSummon);
    const maxSum = origAllies.reduce((s, u) => s + (u.maxHp || 1), 0);
    const curSum = origAllies.reduce((s, u) => s + (u.alive ? Math.max(0, u.hp) : 0), 0);
    stats.byEnc[enc.id].winHpPctSum += maxSum > 0 ? (curSum / maxSum) * 100 : 0;
  }
  if (draw) stats.byEnc[enc.id].d++;
  stats.byEnc[enc.id].turns += session.turnCount || 0;
  stats.byEnc[enc.id].cycles += session.cycleNum || 1;

  // Tally skill usage from logs (lightweight regex)
  const castMap = {};
  for (const log of (session.logs || [])) {
    const m = log.match(/【([^】]+)】.*?造成\s*(\d+)\s*傷害/);
    if (m) {
      const sk = m[1];
      if (!castMap[sk]) castMap[sk] = { casts: 0, dmg: 0, heal: 0 };
      castMap[sk].casts++;
      castMap[sk].dmg += Number(m[2]);
      continue;
    }
    const mh = log.match(/【([^】]+)】.*?(?:回復|恢復|治療|護盾)[^0-9]*(\d+)/);
    if (mh) {
      const sk = mh[1];
      if (!castMap[sk]) castMap[sk] = { casts: 0, dmg: 0, heal: 0 };
      castMap[sk].casts++;
      castMap[sk].heal += Number(mh[2]);
    }
  }

  const seenSkillInBattle = new Set();
  for (const a of allies) {
    inc(stats.byWeaponType, a.weaponType, win);
    const wp = a.equipment?.weapon;
    const subLabel = wp?.subtypeLabel || (WEAPON_SUBTYPES[a.weaponType] || []).find(s => s.id === wp?.subtype)?.label;
    if (subLabel) {
      if (!stats.byWeaponSub[subLabel]) stats.byWeaponSub[subLabel] = { wt: a.weaponType, n: 0, w: 0 };
      stats.byWeaponSub[subLabel].n++;
      if (win) stats.byWeaponSub[subLabel].w++;
    }
    const ac = a.equipment?.armor?.armorClass || 'leather';
    inc(stats.byArmor, ac, win);

    // Rare derived stats genuinely rolled from the 0.35 rare pool (excludes innate / normal-pool heal_shield_pct)
    const seenRare = new Set();
    for (const eq of Object.values(a.equipment || {})) {
      for (const rk of (eq?.rareStatKeys || [])) {
        if (RARE_KEYS.includes(rk)) seenRare.add(rk);
      }
    }
    for (const rk of seenRare) inc(stats.byRare, rk, win);

    for (const p of (a.personalities || [])) {
      inc(stats.byPers, p.name, win);
    }
    for (const kid of (a.keystones || [])) {
      const ko = CORE_KEYSTONES.find(x => x.id === kid);
      if (ko) inc(stats.byKeystone, ko.name, win);
    }
    for (const sk of (a.skills || [])) {
      if (!stats.bySkill[sk.name]) stats.bySkill[sk.name] = { n: 0, w: 0, casts: 0, dmg: 0, heal: 0 };
      stats.bySkill[sk.name].n++;
      if (win) stats.bySkill[sk.name].w++;
      if (!seenSkillInBattle.has(sk.name) && castMap[sk.name]) {
        stats.bySkill[sk.name].casts += castMap[sk.name].casts;
        stats.bySkill[sk.name].dmg += castMap[sk.name].dmg;
        stats.bySkill[sk.name].heal += castMap[sk.name].heal;
        seenSkillInBattle.add(sk.name);
      }
    }
  }
  return win;
}

function randomGenome() {
  const members = [];
  for (let i = 0; i < 5; i++) {
    const arch = pick(ARCHETYPES);
    const subs = WEAPON_SUBTYPES[arch.wt] || [];
    const usable = SKILL_LIBRARY.filter(s => isSkillUsableWithWeapon(s, arch.wt));
    const skIds = [];
    while (skIds.length < 3 && usable.length > 0) {
      const s = pick(usable);
      if (!skIds.includes(s.id)) skIds.push(s.id);
    }
    members.push({
      archIdx: ARCHETYPES.indexOf(arch),
      wt: arch.wt,
      ac: arch.ac,
      bm: arch.bm,
      subId: subs.length ? pick(subs).id : undefined,
      pers: pick(PERSONALITIES).name,
      skillIds: skIds,
    });
  }
  return { policy: pick(POLICIES), tempo: pick(TEMPOS), members, wins: 0, games: 0 };
}

function mutateGenome(parent) {
  const g = JSON.parse(JSON.stringify(parent));
  g.wins = 0; g.games = 0;
  const idx = Math.floor(Math.random() * 5);
  const r = Math.random();
  if (r < 0.30) {
    const arch = pick(ARCHETYPES);
    const subs = WEAPON_SUBTYPES[arch.wt] || [];
    const usable = SKILL_LIBRARY.filter(s => isSkillUsableWithWeapon(s, arch.wt));
    g.members[idx] = {
      archIdx: ARCHETYPES.indexOf(arch),
      wt: arch.wt, ac: arch.ac, bm: arch.bm,
      subId: subs.length ? pick(subs).id : undefined,
      pers: pick(PERSONALITIES).name,
      skillIds: usable.slice(0, 3).map(() => pick(usable).id),
    };
  } else if (r < 0.65) {
    const m = g.members[idx];
    const usable = SKILL_LIBRARY.filter(s => isSkillUsableWithWeapon(s, m.wt));
    if (usable.length) m.skillIds[Math.floor(Math.random() * m.skillIds.length)] = pick(usable).id;
  } else if (r < 0.85) {
    g.members[idx].pers = pick(PERSONALITIES).name;
  } else {
    g.policy = pick(POLICIES);
    g.tempo = pick(TEMPOS);
  }
  return g;
}

if (!isMainThread) {
  const { floor, diverseCount, rlCount } = workerData;
  const encs = floor === 1 ? F1_ENCOUNTERS : F2_ENCOUNTERS;
  const stats = createEmptyStats();

  // Part A: Diverse uniform sampling
  for (let i = 0; i < diverseCount; i++) {
    const allies = [];
    for (let k = 0; k < 5; k++) allies.push(buildRandomHero(k, floor));
    const enc = encs[i % encs.length];
    runOneBattle(floor, allies, enc, pick(POLICIES), pick(TEMPOS), stats);
  }

  // Part B: Evolutionary RL (high-pressure elites/bosses/ghosts)
  if (rlCount > 0) {
    const hardEncs = encs.filter(e => e.type === 'elite' || e.type === 'boss' || e.type === 'ghost');
    let pop = Array.from({ length: 12 }, () => randomGenome());
    const evalsPerGenome = 5;
    const gens = Math.max(1, Math.floor(rlCount / (pop.length * evalsPerGenome)));
    for (let gen = 0; gen < gens; gen++) {
      for (const g of pop) {
        g.wins = 0; g.games = 0;
        for (let e = 0; e < evalsPerGenome; e++) {
          const allies = g.members.map((gm, k) => buildRandomHero(k, floor, ARCHETYPES[gm.archIdx], gm));
          const win = runOneBattle(floor, allies, pick(hardEncs), g.policy, g.tempo, stats);
          g.games++;
          if (win) g.wins++;
        }
      }
      pop.sort((a, b) => (b.wins / b.games) - (a.wins / a.games));
      const elites = pop.slice(0, 4);
      const next = [...elites];
      while (next.length < pop.length) next.push(mutateGenome(pick(elites)));
      pop = next;
    }
    pop.sort((a, b) => (b.wins / b.games) - (a.wins / a.games));
    stats.topSquads = pop.slice(0, 2).map(g => ({
      wr: Number(((g.wins / Math.max(1, g.games)) * 100).toFixed(1)),
      policy: g.policy,
      tempo: g.tempo,
      comp: g.members.map(m => `${ARCHETYPES[m.archIdx].name}(${m.pers})`).join(' / '),
      skills: g.members.flatMap(m => m.skillIds.map(sid => SKILL_LIBRARY.find(s => s.id === sid)?.name || sid)),
    }));
  }

  parentPort.postMessage(stats);
} else {
  const t0 = Date.now();
  const cpuCount = Math.max(2, Math.min(os.cpus().length, 10));
  const argIdx = process.argv.indexOf('--per-floor');
  const PER_FLOOR = argIdx >= 0 && Number(process.argv[argIdx + 1]) > 0 ? Number(process.argv[argIdx + 1]) : 7500;
  const DIVERSE_PER_FLOOR = Math.round(PER_FLOOR * 0.8);
  const RL_PER_FLOOR = PER_FLOOR - DIVERSE_PER_FLOOR;

  function mergeStats(list) {
    const acc = createEmptyStats();
    for (const s of list) {
      acc.total += s.total; acc.wins += s.wins; acc.losses += s.losses; acc.draws += s.draws;
      acc.errors += s.errors; acc.errorSamples.push(...s.errorSamples);
      acc.totalTurns += s.totalTurns; acc.totalCycles += s.totalCycles;
      for (const [k, v] of Object.entries(s.byEnc)) {
        if (!acc.byEnc[k]) acc.byEnc[k] = { label: v.label, n: 0, w: 0, d: 0, turns: 0, cycles: 0, winHpPctSum: 0 };
        acc.byEnc[k].n += v.n; acc.byEnc[k].w += v.w; acc.byEnc[k].d += v.d;
        acc.byEnc[k].turns += v.turns; acc.byEnc[k].cycles += (v.cycles || 0);
        acc.byEnc[k].winHpPctSum += (v.winHpPctSum || 0);
      }
      for (const dictKey of ['byPers', 'byWeaponType', 'byArmor', 'byRare', 'byKeystone']) {
        for (const [k, v] of Object.entries(s[dictKey])) {
          if (!acc[dictKey][k]) acc[dictKey][k] = { n: 0, w: 0 };
          acc[dictKey][k].n += v.n; acc[dictKey][k].w += v.w;
        }
      }
      for (const [k, v] of Object.entries(s.byWeaponSub)) {
        if (!acc.byWeaponSub[k]) acc.byWeaponSub[k] = { wt: v.wt, n: 0, w: 0 };
        acc.byWeaponSub[k].n += v.n; acc.byWeaponSub[k].w += v.w;
      }
      for (const [k, v] of Object.entries(s.bySkill)) {
        if (!acc.bySkill[k]) acc.bySkill[k] = { n: 0, w: 0, casts: 0, dmg: 0, heal: 0 };
        acc.bySkill[k].n += v.n; acc.bySkill[k].w += v.w;
        acc.bySkill[k].casts += v.casts; acc.bySkill[k].dmg += v.dmg; acc.bySkill[k].heal += v.heal;
      }
      acc.topSquads.push(...(s.topSquads || []));
    }
    return acc;
  }

  async function runFloor(floor) {
    const workers = [];
    const divPerW = Math.floor(DIVERSE_PER_FLOOR / cpuCount);
    const rlPerW = Math.floor(RL_PER_FLOOR / cpuCount);
    for (let i = 0; i < cpuCount; i++) {
      const dc = divPerW + (i === 0 ? (DIVERSE_PER_FLOOR - divPerW * cpuCount) : 0);
      const rc = rlPerW + (i === 0 ? (RL_PER_FLOOR - rlPerW * cpuCount) : 0);
      workers.push(new Promise((resolve, reject) => {
        const w = new Worker(__filename, { workerData: { floor, diverseCount: dc, rlCount: rc } });
        w.on('message', resolve);
        w.on('error', reject);
      }));
    }
    const parts = await Promise.all(workers);
    return mergeStats(parts);
  }

  console.log(`Launching 15,000-battle audit across ${cpuCount} CPU workers...`);
  const f1 = await runFloor(1);
  console.log(`Floor 1 done: ${f1.total} battles | WR ${((f1.wins / f1.total) * 100).toFixed(1)}% | errors: ${f1.errors}`);
  const f2 = await runFloor(2);
  console.log(`Floor 2 done: ${f2.total} battles | WR ${((f2.wins / f2.total) * 100).toFixed(1)}% | errors: ${f2.errors}`);
  const all = mergeStats([f1, f2]);
  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);

  const pct = (w, n) => n > 0 ? `${((w / n) * 100).toFixed(1)}%` : '-';
  const wrVal = (w, n) => n > 0 ? (w / n) * 100 : 0;
  const baseWr = wrVal(all.wins, all.total);

  // Build Markdown report
  const md = [];
  md.push(`# 《界門裂隙》15,000 場最新環境 RL 平衡體檢報告（v0.9.13）`);
  md.push(`- **執行時間**：${new Date().toISOString().slice(0, 16).replace('T', ' ')} ｜ 耗時 ${elapsedSec} 秒（${cpuCount} 核心平行，0-Token）`);
  md.push(`- **總樣本數**：**${all.total.toLocaleString()} 場**（第 1 層 ${f1.total.toLocaleString()} 場 ＋ 第 2 層 ${f2.total.toLocaleString()} 場；每層含 6,000 場均勻隨機構築 ＋ 1,500 場演化 RL 高壓對抗）`);
  md.push(`- **全域基準勝率**：**${pct(all.wins, all.total)}**（勝 ${all.wins} ／ 敗 ${all.losses} ／ 20輪平手 ${all.draws}）｜ 平均回合：${(all.totalTurns / all.total).toFixed(1)} 動 ／ ${(all.totalCycles / all.total).toFixed(1)} 戰場輪`);
  md.push(`- **程式異常監測**：**${all.errors} 筆錯誤**${all.errorSamples.length ? '（' + all.errorSamples.join('；') + '）' : '（零報錯通過）'}\n`);

  md.push(`## 一、第 1 層 vs. 第 2 層各戰場通關率與戰損總覽`);
  md.push(`| 樓層 | 戰場類型 | 場次 | 玩家勝率 | 勝場剩餘血量% | 平均輪數 | 平手率 | 平均總行動數 |`);
  md.push(`|---|---|---:|---:|---:|---:|---:|---:|`);
  for (const [flLabel, st] of [['F1 密林外圍', f1], ['F2 密林入侵帶', f2]]) {
    for (const v of Object.values(st.byEnc)) {
      const remHp = v.w > 0 ? `${(v.winHpPctSum / v.w).toFixed(1)}%` : '-';
      const avgCyc = (v.cycles / Math.max(1, v.n)).toFixed(1);
      md.push(`| ${flLabel} | ${v.label} | ${v.n} | ${pct(v.w, v.n)} | ${remHp} | ${avgCyc} | ${pct(v.d, v.n)} | ${(v.turns / Math.max(1, v.n)).toFixed(1)} |`);
    }
  }
  md.push('');

  md.push(`## 二、49 條純戰鬥個性勝率排行（基準線：${baseWr.toFixed(1)}%）`);
  const persRows = Object.entries(all.byPers).map(([name, v]) => {
    const pObj = PERSONALITIES.find(x => x.name === name);
    const tier = pObj?.tier === 'gold' ? '金' : pObj?.tier === 'red' ? '紅' : '藍';
    return { name, tier, n: v.n, wr: wrVal(v.w, v.n), delta: wrVal(v.w, v.n) - baseWr };
  }).sort((a, b) => b.wr - a.wr);
  md.push(`### Top 15 強勢個性（正貢獻最高）`);
  md.push(`| 排名 | 個性名稱 | 分級 | 樣本數 | 勝率 | 勝率差 |`);
  md.push(`|---:|---|---|---:|---:|---:|`);
  persRows.slice(0, 15).forEach((r, i) => md.push(`| ${i + 1} | ${r.name} | ${r.tier} | ${r.n} | ${r.wr.toFixed(1)}% | ${r.delta >= 0 ? '+' : ''}${r.delta.toFixed(1)}% |`));
  md.push(`\n### Bottom 15 弱勢／高代價個性（勝率最低）`);
  md.push(`| 排名 | 個性名稱 | 分級 | 樣本數 | 勝率 | 勝率差 |`);
  md.push(`|---:|---|---|---:|---:|---:|`);
  persRows.slice(-15).reverse().forEach((r, i) => md.push(`| ${i + 1} | ${r.name} | ${r.tier} | ${r.n} | ${r.wr.toFixed(1)}% | ${r.delta >= 0 ? '+' : ''}${r.delta.toFixed(1)}% |`));
  md.push('');

  md.push(`## 三、裝備系統體檢（6 大武器 × 25 副型 × 3 防具 × 10 條稀有衍生詞）`);
  md.push(`### 1. 六大武器大類與三大防具`);
  md.push(`| 類別 | 名稱 | 樣本數 | 勝率 | 勝率差 |`);
  md.push(`|---|---|---:|---:|---:|`);
  for (const [k, v] of Object.entries(all.byWeaponType).sort((a, b) => wrVal(b[1].w, b[1].n) - wrVal(a[1].w, a[1].n))) {
    const wr = wrVal(v.w, v.n);
    const wLabel = WEAPON_TYPES.find(x => x.id === k)?.label || k;
    md.push(`| 武器大類 | ${wLabel} | ${v.n} | ${wr.toFixed(1)}% | ${(wr - baseWr >= 0 ? '+' : '')}${(wr - baseWr).toFixed(1)}% |`);
  }
  for (const [k, v] of Object.entries(all.byArmor).sort((a, b) => wrVal(b[1].w, b[1].n) - wrVal(a[1].w, a[1].n))) {
    const wr = wrVal(v.w, v.n);
    const aLabel = ARMOR_CLASSES.find(x => x.id === k)?.label || k;
    md.push(`| 防具大類 | ${aLabel} | ${v.n} | ${wr.toFixed(1)}% | ${(wr - baseWr >= 0 ? '+' : '')}${(wr - baseWr).toFixed(1)}% |`);
  }

  md.push(`\n### 2. 全 25 種武器副型勝率排行`);
  md.push(`| 副型名稱 | 所屬大類 | 樣本數 | 勝率 | 勝率差 |`);
  md.push(`|---|---|---:|---:|---:|`);
  for (const [name, v] of Object.entries(all.byWeaponSub).sort((a, b) => wrVal(b[1].w, b[1].n) - wrVal(a[1].w, a[1].n))) {
    const wr = wrVal(v.w, v.n);
    const wLabel = WEAPON_TYPES.find(x => x.id === v.wt)?.label || v.wt;
    md.push(`| ${name} | ${wLabel} | ${v.n} | ${wr.toFixed(1)}% | ${(wr - baseWr >= 0 ? '+' : '')}${(wr - baseWr).toFixed(1)}% |`);
  }

  md.push(`\n### 3. 10 條特化稀有衍生詞勝率表現`);
  md.push(`| 稀有衍生詞 | 持有樣本數 | 勝率 | 勝率差 |`);
  md.push(`|---|---:|---:|---:|`);
  for (const [k, v] of Object.entries(all.byRare).sort((a, b) => wrVal(b[1].w, b[1].n) - wrVal(a[1].w, a[1].n))) {
    const wr = wrVal(v.w, v.n);
    md.push(`| ${RARE_LABELS[k] || k} | ${v.n} | ${wr.toFixed(1)}% | ${(wr - baseWr >= 0 ? '+' : '')}${(wr - baseWr).toFixed(1)}% |`);
  }
  md.push('');

  md.push(`## 四、90 招技能勝率與實戰表現排行`);
  const skRows = Object.entries(all.bySkill).map(([name, v]) => ({
    name, n: v.n, wr: wrVal(v.w, v.n), delta: wrVal(v.w, v.n) - baseWr,
    casts: v.casts, avgDmg: v.casts ? Math.round(v.dmg / v.casts) : 0, avgHeal: v.casts ? Math.round(v.heal / v.casts) : 0,
  })).sort((a, b) => b.wr - a.wr);
  md.push(`### Top 20 高勝率技能`);
  md.push(`| 排名 | 技能名稱 | 攜帶樣本 | 勝率 | 勝率差 | 命中/觸發次數 | 均傷 | 均治/盾 |`);
  md.push(`|---:|---|---:|---:|---:|---:|---:|---:|`);
  skRows.slice(0, 20).forEach((r, i) => md.push(`| ${i + 1} | ${r.name} | ${r.n} | ${r.wr.toFixed(1)}% | ${r.delta >= 0 ? '+' : ''}${r.delta.toFixed(1)}% | ${r.casts} | ${r.avgDmg} | ${r.avgHeal} |`));

  md.push(`\n### Bottom 20 低勝率／弱勢技能`);
  md.push(`| 排名 | 技能名稱 | 攜帶樣本 | 勝率 | 勝率差 | 命中/觸發次數 | 均傷 | 均治/盾 |`);
  md.push(`|---:|---|---:|---:|---:|---:|---:|---:|`);
  skRows.slice(-20).reverse().forEach((r, i) => md.push(`| ${i + 1} | ${r.name} | ${r.n} | ${r.wr.toFixed(1)}% | ${r.delta >= 0 ? '+' : ''}${r.delta.toFixed(1)}% | ${r.casts} | ${r.avgDmg} | ${r.avgHeal} |`));
  md.push('');

  md.push(`## 五、核心天賦盤（21 顆）勝率表現`);
  md.push(`| 核心天賦 | 樣本數 | 勝率 | 勝率差 |`);
  md.push(`|---|---:|---:|---:|`);
  for (const [name, v] of Object.entries(all.byKeystone).sort((a, b) => wrVal(b[1].w, b[1].n) - wrVal(a[1].w, a[1].n))) {
    const wr = wrVal(v.w, v.n);
    md.push(`| ${name} | ${v.n} | ${wr.toFixed(1)}% | ${(wr - baseWr >= 0 ? '+' : '')}${(wr - baseWr).toFixed(1)}% |`);
  }
  md.push('');

  md.push(`## 六、RL 演化收斂出的高壓強勢陣容樣本（高勝率 Meta 參考）`);
  for (const [lbl, st] of [['第 1 層高壓演練', f1], ['第 2 層高壓演練', f2]]) {
    md.push(`### ${lbl}`);
    const top = (st.topSquads || []).sort((a, b) => b.wr - a.wr).slice(0, 5);
    top.forEach((sq, i) => {
      md.push(`${i + 1}. **勝率 ${sq.wr}%**（方針：\`${sq.policy}\` ／ 節奏：\`${sq.tempo}\`）`);
      md.push(`   - 陣容：${sq.comp}`);
    });
  }

  const outPath = path.join(ROOT, 'logs', 'RL_15000場平衡體檢報告.md');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, md.join('\n') + '\n', 'utf8');
  console.log(`REPORT_WRITTEN: ${outPath} (${fs.statSync(outPath).size} bytes) | total elapsed: ${elapsedSec}s`);
}
