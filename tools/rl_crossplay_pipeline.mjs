/**
 * Gate Tactics Arena — 3-Stage Local RL Pipeline (0-Token, Multi-Core)
 * Stage 1: PvE Floor Evolution (60 pop x 8 gens) -> logs/evolved_candidates_f{N}.json
 * Stage 2: Diversity Fingerprint Deduplication + Wildcards -> logs/meta_pool_f{N}.json
 * Stage 3: Bidirectional Round-Robin Cross-Play + 200-Match -300 CTB Ambush Test
 *          -> logs/RL_交叉互打報告_f{N}.md
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

import { buildHexMap, offsetToCube, hexDistance } from '../web/js/hex_engine.js';
import { SKILL_LIBRARY, CORE_KEYSTONES, loadAll90Skills } from '../web/js/skills_talents.js';
import {
  PERSONALITIES,
  STAT_KEYS,
  buildBehaviorPresetGambits,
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
const LOG_DIR = path.join(ROOT, 'logs');

const rawSkills = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'skills', 'all_90_skills.json'), 'utf8'));
loadAll90Skills(Array.isArray(rawSkills) ? rawSkills : rawSkills.skills);

const f1Mons = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'monsters', 'area1_floor1.json'), 'utf8')).monsters;
const f2Mons = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'monsters', 'area1_floor2.json'), 'utf8')).monsters;
const monsterDb = Object.fromEntries([...f1Mons, ...f2Mons].map(m => [m.id, m]));

const mapDb = {};
for (const sub of ['area1_floor1', 'area1_floor2']) {
  const dir = path.join(DATA_DIR, 'maps', sub);
  for (const fn of fs.readdirSync(dir)) {
    if (!fn.endsWith('.json')) continue;
    mapDb[fn.replace('.json', '')] = JSON.parse(fs.readFileSync(path.join(dir, fn), 'utf8'));
  }
}
const ARENA_MAP_IDS = [
  'map_campfire_rest',
  'map_arena_twin_hills',
  'map_arena_pillar_ruins',
  'map_arena_shallow_bridges',
  'map_arena_central_citadel',
];
for (const aid of ARENA_MAP_IDS) {
  mapDb[aid] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', `${aid}.json`), 'utf8'));
}

const LEFT_SPAWNS = [[3, 4], [3, 8], [2, 2], [2, 6], [2, 10]];
const RIGHT_SPAWNS = [[11, 4], [11, 8], [12, 2], [12, 6], [12, 10]];
const CROSSPLAY_MAPS = ARENA_MAP_IDS;

function getArenaSpawns(bp, mapObj, isLeft) {
  const sp = mapObj?.arena_spawns;
  const front = sp
    ? (isLeft ? sp.left_front : sp.right_front)
    : (isLeft ? [[5, 6], [5, 5], [5, 7], [5, 4], [5, 8]] : [[9, 6], [9, 5], [9, 7], [9, 4], [9, 8]]);
  const back = sp
    ? (isLeft ? sp.left_back : sp.right_back)
    : (isLeft ? [[4, 6], [4, 5], [4, 7], [4, 4], [4, 8]] : [[10, 6], [10, 5], [10, 7], [10, 4], [10, 8]]);
  let fi = 0, bi = 0;
  return bp.members.map(m => {
    const isBack = m.wt === 'staff' || m.wt === 'bow' || m.bm === 'snipe' || m.bm === 'support';
    return isBack ? (back[bi++] || front[fi++]) : (front[fi++] || back[bi++]);
  });
}

const POLICIES = ['balanced', 'focus_dps', 'protect_core', 'aoe_pressure'];
const TEMPOS = ['steady', 'blitz', 'turtle'];
const ARCHETYPES = [
  { name: '重坦', wt: 'shield_sword', ac: 'plate', bm: 'hold_line', w: { STR: 20, AGI: 12, CON: 42, PER: 14, MAG: 12, CHA: 25 } },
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

const F1_PVE_SUITE = [
  { id: 'f1_n1', type: 'normal', mapId: 'f1_01_forest_clearing', enemies: [['mon_boar', 10, 4], ['mon_cat', 11, 2], ['enemy_oathwood_pup', 10, 8], ['mon_axolotl', 11, 10]] },
  { id: 'f1_n2', type: 'normal', mapId: 'f1_02_twin_trails', enemies: [['v1_knight_boar', 10, 5], ['v1_mage_cat', 11, 3], ['v1_rogue_cat_girl', 11, 8], ['mon_boar', 10, 9]] },
  { id: 'f1_el', type: 'elite', mapId: 'f1_03_creek_hill', enemies: [['elite_scissor_hand', 10, 6], ['v1_knight_boar', 10, 3], ['mon_axolotl', 12, 6]], flexCoords: [[11, 2], [11, 9]] },
  { id: 'f1_bs', type: 'boss', mapId: 'f1_boss_oathwood_den', enemies: [['boss_oathwood_mad_dog', 11, 6], ['enemy_oathwood_pup', 10, 3], ['enemy_oathwood_pup', 10, 9], ['v1_mage_cat', 11, 2]] },
  { id: 'f1_bs2', type: 'boss', mapId: 'f1_boss_oathwood_den', enemies: [['boss_oathwood_mad_dog', 11, 6], ['enemy_oathwood_pup', 10, 3], ['enemy_oathwood_pup', 10, 9], ['v1_mage_cat', 11, 2]] },
];

const F2_PVE_SUITE = [
  { id: 'f2_n1', type: 'normal', mapId: 'f2_01_intrusion_road', ePolicy: 'focus_dps', eTempo: 'blitz', enemies: [['bar_dog', 10, 4], ['blood_chihuahua', 10, 8], ['longtail_dog', 11, 2], ['glass_cat', 11, 6], ['human_cat_wulala', 11, 10]] },
  { id: 'f2_n2', type: 'normal', mapId: 'f2_01_intrusion_road', ePolicy: 'focus_dps', eTempo: 'steady', enemies: [['construction_axolotl', 10, 4], ['construction_axolotl', 10, 8], ['bar_dog', 11, 3], ['longtail_dog', 11, 9], ['v1_mage_cat', 11, 6]] },
  { id: 'f2_eg', type: 'elite', mapId: 'f2_01_intrusion_road', ePolicy: 'aoe_pressure', eTempo: 'steady', enemies: [['gojo_dog', 11, 6], ['construction_axolotl', 10, 4], ['human_cat_wulala', 12, 9]], flexCoords: [[10, 8], [12, 3]] },
  { id: 'f2_et', type: 'elite', mapId: 'f2_01_intrusion_road', ePolicy: 'focus_dps', eTempo: 'blitz', enemies: [['orange_tiger_dragon', 10, 6], ['construction_axolotl', 10, 3], ['human_cat_wulala', 12, 6]], flexCoords: [[11, 9], [11, 4]] },
  { id: 'f2_bd', type: 'boss', mapId: 'f2_02_duke_march', ePolicy: 'protect_core', eTempo: 'steady', enemies: [['boss_pig_duke', 11, 6], ['bar_dog', 10, 4], ['longtail_dog', 10, 8], ['v1_knight_boar', 10, 2], ['glass_cat', 11, 10]] },
  { id: 'f2_bb', type: 'boss', mapId: 'f2_03_rapid_shallows', ePolicy: 'aoe_pressure', eTempo: 'blitz', enemies: [['boss_wave_bear', 11, 6], ['construction_axolotl', 10, 4], ['human_cat_wulala', 11, 2], ['blood_chihuahua', 10, 9]] },
];

const pick = arr => arr[Math.floor(Math.random() * arr.length)];

function scaleStatsDeterministic(weights, targetSum) {
  const sum = Object.values(weights).reduce((a, b) => a + b, 0);
  const out = {};
  for (const k of STAT_KEYS) {
    out[k] = Math.max(10, Math.min(100, Math.round((weights[k] / sum) * targetSum)));
  }
  return out;
}

function createRandomBlueprint(id, cfg, forceWeapon = null) {
  const [minSum, maxSum] = cfg.stage1_evolution.stat_sum_range_per_unit;
  const gearTier = cfg.stage1_evolution.gear_tier_cap;
  const members = [];
  for (let i = 0; i < 5; i++) {
    let arch;
    if (forceWeapon && i < 2) {
      const matching = ARCHETYPES.filter(a => a.wt === forceWeapon);
      arch = matching.length ? pick(matching) : pick(ARCHETYPES);
    } else {
      arch = pick(ARCHETYPES);
    }
    const targetSum = minSum + Math.floor(Math.random() * (maxSum - minSum + 1));
    const baseStats = scaleStatsDeterministic(arch.w, targetSum);
    const subs = WEAPON_SUBTYPES[arch.wt] || [];
    const subId = subs.length ? pick(subs).id : null;
    const usable = SKILL_LIBRARY.filter(s => isSkillUsableWithWeapon(s, arch.wt));
    const skillIds = [];
    if (arch.wt === 'dagger' && usable.some(s => s.id === 'sk_410_1') && Math.random() < 0.70) {
      skillIds.push('sk_410_1');
    }
    let guard = 0;
    while (skillIds.length < 3 && usable.length > 0 && guard++ < 40) {
      const s = pick(usable);
      if (!skillIds.includes(s.id)) skillIds.push(s.id);
    }
    const eligKs = CORE_KEYSTONES.filter(ks => {
      if (ks.reqMin) return (baseStats[ks.stats[0]] || 0) >= ks.reqMin;
      if (ks.reqSum) return ks.stats.reduce((s, k) => s + (baseStats[k] || 0), 0) >= ks.reqSum;
      return false;
    });
    const keystones = eligKs.length ? [pick(eligKs).id] : [];
    const pers = [pick(PERSONALITIES).name];
    if (Math.random() < 0.3) {
      const p2 = pick(PERSONALITIES).name;
      if (p2 !== pers[0]) pers.push(p2);
    }
    members.push({
      role: arch.name,
      wt: arch.wt,
      subId,
      ac: arch.ac,
      bm: arch.bm,
      gearTier,
      baseStats,
      personalities: pers,
      keystones,
      skillIds,
    });
  }
  return {
    id,
    policy: pick(POLICIES),
    tempo: pick(TEMPOS),
    members,
  };
}

function mutateBlueprint(parent, newId, cfg, lockWeapon = null) {
  const bp = JSON.parse(JSON.stringify(parent));
  bp.id = newId;
  delete bp.eval;
  const idx = Math.floor(Math.random() * 5);
  const r = Math.random();
  if (r < 0.30) {
    const tmp = createRandomBlueprint(newId, cfg, (lockWeapon && idx < 2) ? lockWeapon : null);
    bp.members[idx] = tmp.members[idx < 2 && lockWeapon ? 0 : 0];
  } else if (r < 0.65) {
    const m = bp.members[idx];
    const usable = SKILL_LIBRARY.filter(s => isSkillUsableWithWeapon(s, m.wt));
    if (usable.length) m.skillIds[Math.floor(Math.random() * m.skillIds.length)] = pick(usable).id;
  } else if (r < 0.85) {
    bp.members[idx].personalities[0] = pick(PERSONALITIES).name;
  } else {
    bp.policy = pick(POLICIES);
    bp.tempo = pick(TEMPOS);
  }
  return bp;
}

function instantiateSquad(bp, faction, spawns) {
  const isLeft = faction === 'ally';
  return bp.members.map((m, i) => {
    const eq = makeStarterEquipment(m.wt, m.ac);
    if (m.gearTier >= 1) {
      eq.weapon = forgeEquipment({ slot: 'weapon', tier: m.gearTier, weaponType: m.wt, subtypeId: m.subId });
      eq.armor = forgeEquipment({ slot: 'armor', tier: m.gearTier, armorClass: m.ac });
      eq.helmet = forgeEquipment({ slot: 'helmet', tier: m.gearTier, armorClass: m.ac });
      eq.boots = forgeEquipment({ slot: 'boots', tier: m.gearTier, armorClass: m.ac });
      eq.accessory = forgeEquipment({ slot: 'accessory', tier: m.gearTier });
    }
    const skills = m.skillIds
      .map(sid => SKILL_LIBRARY.find(s => s.id === sid))
      .filter(Boolean)
      .map(s => {
        const c = { ...s };
        if (m.wt === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
        return c;
      });
    const persObjs = m.personalities.map(n => PERSONALITIES.find(p => p.name === n)).filter(Boolean);
    const h = {
      id: `${faction}_${bp.id}_${i}`,
      name: `${m.role}${i}`,
      faction,
      weaponType: m.wt,
      appearance: null,
      baseStats: { ...m.baseStats },
      evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
      autoStatCap: Object.fromEntries(STAT_KEYS.map(k => [k, 100])),
      equipment: eq,
      personalities: persObjs,
      keystones: [...(m.keystones || [])],
      behaviorMode: m.bm,
      idleAction: (m.wt === 'shield_sword' || m.wt === 'polearm') ? 'guard' : 'basic_attack',
      skills,
      skillBranches: m.skillIds.includes('sk_410_1') ? { sk_410_1: ['sk_410_1_b2'] } : {},
      gambits: buildBehaviorPresetGambits(skills, m.bm),
    };
    refreshHeroStats(h, false);
    const [col, row] = spawns[i];
    return {
      ...h,
      col, row,
      coord: offsetToCube(col, row),
      facing: isLeft ? 0 : 3,
      hp: h.derived.max_hp,
      maxHp: h.derived.max_hp,
      curMp: h.derived.max_mp,
      maxMp: h.derived.max_mp,
      movePoints: h.derived.move_points,
      boss: false,
    };
  });
}

function buildPveEnemies(enc, floor) {
  const flexPool = floor === 2 ? F2_ELITE_FLEX : F1_ELITE_FLEX;
  const specs = [...enc.enemies, ...(enc.flexCoords || []).map(([c, r]) => [pick(flexPool), c, r])];
  const sharedPool = PERSONALITIES.filter(p => !p.playerOnly && !p.rare);
  return specs.map(([mid, col, row], idx) => {
    const m = monsterDb[mid];
    const isBoss = !!m.is_boss;
    const isElite = !!m.is_elite || mid.startsWith('elite_') || mid === 'gojo_dog' || mid === 'orange_tiger_dragon';
    const rawStats = (floor === 2 && mid.startsWith('v1_')) ? scaleStatsDeterministic(m.stats, 168) : { ...m.stats };
    const { variant, stats, derived, behaviorMode } = rollAndApplyMonsterVariant(rawStats, mid, m.behavior_mode || 'vanguard', floor, isBoss);
    const pers = [];
    if (isBoss || isElite) {
      for (const n of (m.personalities || []).slice(0, 1)) {
        const f = PERSONALITIES.find(x => x.name === n);
        pers.push(f ? { ...f } : { name: n });
      }
    }
    if (pers.length < (isBoss || isElite ? 2 : 1)) pers.push(pick(sharedPool));
    return {
      id: `e_${idx}_${mid}`, name: m.name, faction: 'enemy',
      col, row, coord: offsetToCube(col, row), facing: 3,
      hp: derived.max_hp, maxHp: derived.max_hp, curMp: derived.max_mp, maxMp: derived.max_mp,
      movePoints: derived.move_points, boss: isBoss, elite: isElite,
      baseStats: stats, derived, variant, race_trait: m.race_trait || '',
      personalities: pers, behaviorMode, skills: (m.skills || []).map(s => ({ ...s })),
    };
  });
}

function evalBlueprintOnPve(bp, floor, cfg) {
  const suite = floor === 2 ? F2_PVE_SUITE : F1_PVE_SUITE;
  let wins = 0, draws = 0, bossGames = 0, bossWins = 0, winHpPctSum = 0, cycleSum = 0;
  for (const enc of suite) {
    const allies = instantiateSquad(bp, 'ally', LEFT_SPAWNS);
    const enemies = buildPveEnemies(enc, floor);
    const session = new BattleSession(buildHexMap(mapDb[enc.mapId]), [...allies, ...enemies], {
      floor, stageLabel: enc.id, nodeType: enc.type,
      allySquadPolicy: bp.policy, allySquadTempo: bp.tempo,
      enemySquadPolicy: enc.ePolicy || 'balanced', enemySquadTempo: enc.eTempo || 'steady',
    });
    let safety = 0;
    while (!session.winner && safety++ < 260) session.stepTurn();
    const isWin = session.winner === 'ally';
    const isDraw = session.winner === 'draw' || !session.winner;
    if (enc.type === 'boss') { bossGames++; if (isWin) bossWins++; }
    if (isWin) {
      wins++;
      const orig = session.units.filter(u => u.faction === 'ally' && !u.isSummon);
      const mSum = orig.reduce((s, u) => s + (u.maxHp || 1), 0);
      const cSum = orig.reduce((s, u) => s + (u.alive ? Math.max(0, u.hp) : 0), 0);
      winHpPctSum += mSum > 0 ? (cSum / mSum) : 0;
    }
    if (isDraw) draws++;
    cycleSum += session.cycleNum || 1;
  }
  const n = suite.length;
  const wr = wins / n;
  const remHp = wins > 0 ? (winHpPctSum / wins) : 0;
  const avgCycles = cycleSum / n;
  const bossWr = bossGames > 0 ? (bossWins / bossGames) : wr;
  const drawRate = draws / n;
  const fw = cfg.stage1_evolution.fitness_weights;
  const speedScore = Math.max(0, 1 - avgCycles / 15);
  const fitness = fw.winrate * wr + fw.remaining_hp_pct * remHp + fw.speed_score * speedScore;
  return { fitness, wr, remHp, avgCycles, bossWr, drawRate, battles: n };
}

function runPvpMatch(bpA, bpB, mapId, floor, ambushOffset = 0) {
  const mapJson = mapDb[mapId];
  const left = instantiateSquad(bpA, 'ally', getArenaSpawns(bpA, mapJson, true));
  const right = instantiateSquad(bpB, 'enemy', getArenaSpawns(bpB, mapJson, false));
  const session = new BattleSession(buildHexMap(mapJson), [...left, ...right], {
    floor, stageLabel: 'arena_crossplay', nodeType: ambushOffset < 0 ? 'ghost' : 'arena',
    allySquadPolicy: bpA.policy, allySquadTempo: bpA.tempo,
    enemySquadPolicy: bpB.policy, enemySquadTempo: bpB.tempo,
  });
  if (ambushOffset < 0) {
    for (const u of session.units) {
      if (u.faction === 'ally') u.ctb = Math.max(0, u.ctb + ambushOffset);
    }
  }
  const minTeamDist = () => {
    const as = session.units.filter(u => u.faction === 'ally' && u.alive);
    const es = session.units.filter(u => u.faction === 'enemy' && u.alive);
    let best = 99;
    for (const a of as) for (const e of es) {
      const d = hexDistance(a.coord, e.coord);
      if (d < best) best = d;
    }
    return best;
  };
  let safety = 0;
  let lastDmgCycle = 1;
  let prevTotalDmg = 0;
  let lastCheckedCycle = 1;
  let prevCycleMinDist = minTeamDist();
  let noApproachCycles = 0;
  while (!session.winner && safety++ < 360) {
    session.stepTurn();
    const curCycle = session.cycleNum || 1;
    const curDmg = session.units.reduce((s, u) => s + (u.stats?.dmgDealt || 0), 0);
    if (curDmg > prevTotalDmg) {
      prevTotalDmg = curDmg;
      lastDmgCycle = curCycle;
    }
    if (curCycle > lastCheckedCycle) {
      const curMin = minTeamDist();
      if (curMin < prevCycleMinDist) noApproachCycles = 0;
      else noApproachCycles += (curCycle - lastCheckedCycle);
      prevCycleMinDist = curMin;
      lastCheckedCycle = curCycle;
      // stalemate_guard: (1) cycle >= 6, (2) 3 cycles zero raw damage, (3) min distance didn't shrink for 2 cycles
      if (curCycle >= 6 && (curCycle - lastDmgCycle) >= 3 && noApproachCycles >= 2) {
        const aAlive = session.units.filter(u => u.faction === 'ally' && !u.isSummon && u.alive).length;
        const eAlive = session.units.filter(u => u.faction === 'enemy' && !u.isSummon && u.alive).length;
        if (aAlive - eAlive >= 2) session.winner = 'ally';
        else if (eAlive - aAlive >= 2) session.winner = 'enemy';
        else session.winner = 'draw';
        break;
      }
    }
  }
  return { winner: session.winner || 'draw', cycles: session.cycleNum || 1 };
}

function classifyMacroArchetype(bp) {
  const wts = bp.members.map(m => m.wt);
  const cnt = k => wts.filter(x => x === k).length;
  if (cnt('dagger') >= 2) return '雙匕刺客';
  if (cnt('bow') >= 2) return '弓手高台';
  if (cnt('staff') >= 3) return '法砲陣';
  if (cnt('shield_sword') + cnt('polearm') >= 3) return '重裝陣';
  return '近戰突進';
}

function archetypeKey(bp) {
  // Pure 5-weapon composition key (no policy/tempo suffix) to prevent 1 comp taking 12 slots
  return bp.members.map(m => m.wt).sort().join('+');
}

if (!isMainThread) {
  const { mode, floor, cfg, batch, pool, pairs, ambushPairs } = workerData;
  if (mode === 'stage1_eval') {
    const out = batch.map(bp => ({ id: bp.id, eval: evalBlueprintOnPve(bp, floor, cfg) }));
    parentPort.postMessage(out);
  } else if (mode === 'stage3_rr') {
    const results = [];
    for (const [i, j] of pairs) {
      const bpA = pool[i];
      const bpB = pool[j];
      for (let k = 0; k < cfg.stage3_round_robin.seeds_per_pair; k++) {
        const mapId = CROSSPLAY_MAPS[k % CROSSPLAY_MAPS.length];
        const swap = cfg.stage3_round_robin.swap_sides && (k % 2 === 1);
        const res = swap
          ? runPvpMatch(bpB, bpA, mapId, floor, 0)
          : runPvpMatch(bpA, bpB, mapId, floor, 0);
        const mappedWinner = swap
          ? (res.winner === 'ally' ? 'B' : res.winner === 'enemy' ? 'A' : 'draw')
          : (res.winner === 'ally' ? 'A' : res.winner === 'enemy' ? 'B' : 'draw');
        results.push({ i, j, winner: mappedWinner, cycles: res.cycles });
      }
    }
    const ambushRes = [];
    for (const [i, j, mapIdx] of (ambushPairs || [])) {
      const res = runPvpMatch(pool[i], pool[j], CROSSPLAY_MAPS[mapIdx % CROSSPLAY_MAPS.length], floor, cfg.stage3_round_robin.ambush_ctb_offset);
      ambushRes.push({ winner: res.winner, cycles: res.cycles });
    }
    parentPort.postMessage({ results, ambushRes });
  }
} else {
  const t0 = Date.now();
  const cfgPath = path.join(__dirname, 'crossplay_config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  const flArg = process.argv.indexOf('--floor');
  const floor = flArg >= 0 ? Number(process.argv[flArg + 1]) : cfg.floor;
  if (floor === 1) {
    cfg.stage1_evolution.stat_sum_range_per_unit = [145, 165];
    cfg.stage1_evolution.gear_tier_cap = 1;
  }
  const workers = Math.max(2, Math.min(cfg.workers || 4, os.cpus().length));

  function runWorkers(payloads) {
    return Promise.all(payloads.map(workerData => new Promise((resolve, reject) => {
      const w = new Worker(__filename, { workerData });
      w.on('message', resolve);
      w.on('error', reject);
    })));
  }

  // ==================== STAGE 1: PvE Evolution ====================
  const popSize = cfg.stage1_evolution.population_size;
  const gens = cfg.stage1_evolution.generations;
  const eliteKeep = cfg.stage1_evolution.elite_keep;
  let pop = [];
  // Seed initial population with diverse squads including guaranteed dagger & bow seeds
  for (let i = 0; i < popSize; i++) {
    const fw = i < 6 ? 'dagger' : (i < 12 ? 'bow' : null);
    pop.push(createRandomBlueprint(`g0_${i}`, cfg, fw));
  }

  const allEvaluated = new Map();
  let stage1Battles = 0;

  for (let gen = 0; gen < gens; gen++) {
    const chunks = Array.from({ length: workers }, () => []);
    pop.forEach((bp, i) => chunks[i % workers].push(bp));
    const evalParts = await runWorkers(chunks.map(batch => ({ mode: 'stage1_eval', floor, cfg, batch })));
    const evalById = new Map(evalParts.flat().map(x => [x.id, x.eval]));
    for (const bp of pop) {
      bp.eval = evalById.get(bp.id);
      stage1Battles += bp.eval.battles;
      allEvaluated.set(bp.id, JSON.parse(JSON.stringify(bp)));
    }
    pop.sort((a, b) => b.eval.fitness - a.eval.fitness);
    if (gen < gens - 1) {
      const elites = pop.slice(0, eliteKeep);
      const next = elites.map(e => ({ ...e }));
      let c = 0;
      while (next.length < popSize) {
        next.push(mutateBlueprint(pick(elites), `g${gen + 1}_${c++}`, cfg));
      }
      pop = next;
    }
  }

  const candidates = [...allEvaluated.values()].sort((a, b) => b.eval.fitness - a.eval.fitness);

  // Dedicated 8-gen evolution tracks for wildcard weapons (dagger / bow) so wildcards are true Gen-7 top builds!
  const dedicatedWildcards = {};
  for (const wKey of (cfg.stage2_pool_selection.wildcard_weapons || [])) {
    let wPop = Array.from({ length: 16 }, (_, i) => createRandomBlueprint(`wc_${wKey}_g0_${i}`, cfg, wKey));
    const wEval = new Map();
    for (let gen = 0; gen < gens; gen++) {
      const wChunks = Array.from({ length: workers }, () => []);
      wPop.forEach((bp, i) => wChunks[i % workers].push(bp));
      const wParts = await runWorkers(wChunks.map(batch => ({ mode: 'stage1_eval', floor, cfg, batch })));
      const wMap = new Map(wParts.flat().map(x => [x.id, x.eval]));
      for (const bp of wPop) {
        bp.eval = wMap.get(bp.id);
        stage1Battles += bp.eval.battles;
        wEval.set(bp.id, JSON.parse(JSON.stringify(bp)));
      }
      wPop.sort((a, b) => b.eval.fitness - a.eval.fitness);
      if (gen < gens - 1) {
        const wElites = wPop.slice(0, 4);
        const wNext = wElites.map(e => ({ ...e }));
        let wc = 0;
        while (wNext.length < 16) {
          wNext.push(mutateBlueprint(pick(wElites), `wc_${wKey}_g${gen + 1}_${wc++}`, cfg, wKey));
        }
        wPop = wNext;
      }
    }
    const wSorted = [...wEval.values()].sort((a, b) => b.eval.fitness - a.eval.fitness);
    dedicatedWildcards[wKey] = wSorted[0];
  }

  fs.mkdirSync(LOG_DIR, { recursive: true });
  const candPath = path.join(LOG_DIR, `evolved_candidates_f${floor}.json`);
  fs.writeFileSync(candPath, JSON.stringify({ floor, totalBattles: stage1Battles, count: candidates.length, candidates: candidates.slice(0, 120), dedicatedWildcards }, null, 2), 'utf8');
  console.log(`Stage 1 done (F${floor}): ${stage1Battles} PvE battles | top fitness: ${(candidates[0].eval.fitness * 100).toFixed(1)}`);

  // ==================== STAGE 2: Diversity Deduplication ====================
  const minBossWr = cfg.stage1_evolution.min_boss_winrate;
  const maxDraw = cfg.stage1_evolution.max_draw_rate;
  const qualified = candidates.filter(c => c.eval.bossWr >= minBossWr && c.eval.drawRate <= maxDraw);
  const sourceList = qualified.length >= 16 ? qualified : candidates;

  const pool = [];
  const keyCount = {};
  const usedIds = new Set();
  // Pure 5-weapon dedup: max 1 squad per exact 5-weapon combo (fallback to 2 if pool < 16)
  for (const capPerKey of [1, 2]) {
    for (const c of sourceList) {
      if (pool.length >= cfg.stage2_pool_selection.target_pool_size) break;
      if (usedIds.has(c.id)) continue;
      const ak = archetypeKey(c);
      if ((keyCount[ak] || 0) >= capPerKey) continue;
      keyCount[ak] = (keyCount[ak] || 0) + 1;
      usedIds.add(c.id);
      pool.push({ ...c, wildcard: null, macro: classifyMacroArchetype(c) });
    }
  }
  // Wildcard injection using dedicated Gen-7 evolved dagger / bow squads
  for (const wKey of (cfg.stage2_pool_selection.wildcard_weapons || [])) {
    const hasMain = pool.some(p => p.members.filter(m => m.wt === wKey).length >= 2);
    if (!hasMain && dedicatedWildcards[wKey]) {
      const bestWc = dedicatedWildcards[wKey];
      usedIds.add(bestWc.id);
      pool.push({ ...bestWc, wildcard: `${wKey}-G7`, macro: classifyMacroArchetype(bestWc) });
    }
  }
  const poolPath = path.join(LOG_DIR, `meta_pool_f${floor}.json`);
  fs.writeFileSync(poolPath, JSON.stringify({ floor, size: pool.length, pool }, null, 2), 'utf8');
  console.log(`Stage 2 done: selected ${pool.length} squads (qualified=${qualified.length})`);

  // ==================== STAGE 3: Round-Robin + Ambush ====================
  const allPairs = [];
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) allPairs.push([i, j]);
  }
  const pairChunks = Array.from({ length: workers }, () => []);
  allPairs.forEach((p, idx) => pairChunks[idx % workers].push(p));

  const ambushChunks = Array.from({ length: workers }, () => []);
  if (cfg.stage3_round_robin.ambush_test_enabled) {
    for (let k = 0; k < cfg.stage3_round_robin.ambush_sample_matches; k++) {
      const i = Math.floor(Math.random() * pool.length);
      let j = Math.floor(Math.random() * pool.length);
      if (j === i) j = (i + 1) % pool.length;
      ambushChunks[k % workers].push([i, j, k % CROSSPLAY_MAPS.length]);
    }
  }

  const rrParts = await runWorkers(pairChunks.map((pairs, idx) => ({
    mode: 'stage3_rr', floor, cfg, pool, pairs, ambushPairs: ambushChunks[idx],
  })));
  const rrMatches = rrParts.flatMap(p => p.results);
  const ambushMatches = rrParts.flatMap(p => p.ambushRes);

  // Aggregate Stage 3 tables
  const teamStats = pool.map((p, idx) => ({ idx, bp: p, w: 0, l: 0, d: 0, n: 0, cycles: 0 }));
  const byWeapon = {}, byArmor = {}, bySkill = {}, byKs = {};
  const macroMatrix = {};

  const bump = (map, k, score) => {
    if (!map[k]) map[k] = { n: 0, pts: 0, w: 0, d: 0 };
    map[k].n++;
    map[k].pts += score;
    if (score === 1) map[k].w++;
    else if (score === 0.5) map[k].d++;
  };

  for (const m of rrMatches) {
    const tA = teamStats[m.i], tB = teamStats[m.j];
    tA.n++; tB.n++; tA.cycles += m.cycles; tB.cycles += m.cycles;
    const scA = m.winner === 'A' ? 1 : (m.winner === 'draw' ? 0.5 : 0);
    const scB = m.winner === 'B' ? 1 : (m.winner === 'draw' ? 0.5 : 0);
    if (m.winner === 'A') { tA.w++; tB.l++; }
    else if (m.winner === 'B') { tB.w++; tA.l++; }
    else { tA.d++; tB.d++; }

    // Macro matrix (uses (W + 0.5*D) / N)
    const mA = tA.bp.macro, mB = tB.bp.macro;
    if (!macroMatrix[mA]) macroMatrix[mA] = {};
    if (!macroMatrix[mB]) macroMatrix[mB] = {};
    if (!macroMatrix[mA][mB]) macroMatrix[mA][mB] = { n: 0, pts: 0 };
    if (!macroMatrix[mB][mA]) macroMatrix[mB][mA] = { n: 0, pts: 0 };
    macroMatrix[mA][mB].n++; macroMatrix[mB][mA].n++;
    macroMatrix[mA][mB].pts += scA;
    macroMatrix[mB][mA].pts += scB;

    // High-elo component stats using (W + 0.5*D) / N so baseline is strictly 50.0%
    for (const [bp, sc] of [[tA.bp, scA], [tB.bp, scB]]) {
      for (const mem of bp.members) {
        const wLabel = WEAPON_TYPES.find(x => x.id === mem.wt)?.label || mem.wt;
        const aLabel = ARMOR_CLASSES.find(x => x.id === mem.ac)?.label || mem.ac;
        bump(byWeapon, wLabel, sc);
        bump(byArmor, aLabel, sc);
        for (const sid of mem.skillIds) {
          const sk = SKILL_LIBRARY.find(s => s.id === sid);
          if (sk) bump(bySkill, sk.name, sc);
        }
        for (const kid of (mem.keystones || [])) {
          const ko = CORE_KEYSTONES.find(k => k.id === kid);
          if (ko) bump(byKs, ko.name, sc);
        }
      }
    }
  }

  teamStats.sort((a, b) => ((b.w + 0.5 * b.d) / Math.max(1, b.n)) - ((a.w + 0.5 * a.d) / Math.max(1, a.n)));
  const totalRR = rrMatches.length;
  const totalRRDraws = rrMatches.filter(m => m.winner === 'draw').length;
  const ambushWins = ambushMatches.filter(m => m.winner === 'ally').length;
  const ambushDraws = ambushMatches.filter(m => m.winner === 'draw').length;
  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);

  const pct = (w, n) => n > 0 ? `${((w / n) * 100).toFixed(1)}%` : '-';
  const fmtDelta = val => `${val >= 0 ? '+' : ''}${val.toFixed(1)}%`;
  const md = [];
  md.push(`# 《界門裂隙》第 ${floor} 層三階段 RL 新 META 交叉互打報告（v0.9.13）`);
  md.push(`- **執行耗時**：${elapsedSec} 秒（${workers} 核心平行，0-Token）`);
  md.push(`- **Stage 1（PvE 爬層演化）**：${popSize} 隊 × ${gens} 代 ＝ **${stage1Battles.toLocaleString()} 場** PvE 演練（過門檻 ${qualified.length} 隊）`);
  md.push(`- **Stage 2（去重抽池）**：選出 **${pool.length} 支**新 META 隊（含弱勢外卡：${pool.filter(p => p.wildcard).map(p => p.wildcard).join('、') || '無需補外卡'}）`);
  md.push(`- **Stage 3（全循環雙向互打）**：**${totalRR.toLocaleString()} 場**基準正面戰（平手率 **${pct(totalRRDraws, totalRR)}**）＋ **${ambushMatches.length} 場**偷襲壓力測試`);
  md.push(`- **計分口徑**：第二節與流派矩陣均採 \`(勝 + 0.5×平) / 總場次\`（精準以 \`50.0%\` 為基準線）；3 輪無傷快轉已改為偵測原始總傷害（含打在護盾上）。\n`);

  md.push(`## 一、Top ${pool.length} 新 META 交叉互打排行榜`);
  md.push(`| 排名 | 隊伍編號 | 陣容組成（5武器） | 方針／節奏 | 得分率(勝+0.5平) | 純勝率 | 平手率 | 平均輪數 | PvE 適應度 | 備註 |`);
  md.push(`|---:|---|---|---|---:|---:|---:|---:|---:|---|`);
  teamStats.forEach((t, i) => {
    const comp = t.bp.members.map(m => m.role).join('/');
    const note = t.bp.wildcard ? `外卡(${t.bp.wildcard})` : t.bp.macro;
    md.push(`| ${i + 1} | \`${t.bp.id}\` | ${comp} | ${t.bp.policy}/${t.bp.tempo} | **${pct(t.w + 0.5 * t.d, t.n)}** | ${pct(t.w, t.n)} | ${pct(t.d, t.n)} | ${(t.cycles / Math.max(1, t.n)).toFixed(1)} | ${(t.bp.eval.fitness * 100).toFixed(1)} | ${note} |`);
  });
  md.push('');

  md.push(`## 二、「高端內戰」武器／防具／技能／天賦得分率表（\`(勝+0.5平)/總\`，基準 50.0%）`);
  md.push(`### 1. 武器大類與防具`);
  md.push(`| 類別 | 名稱 | 出場人次 | 內戰得分率 | 勝率差 |`);
  md.push(`|---|---|---:|---:|---:|`);
  for (const [k, v] of Object.entries(byWeapon).sort((a, b) => (b[1].pts / b[1].n) - (a[1].pts / a[1].n))) {
    const wr = (v.pts / v.n) * 100;
    md.push(`| 武器 | ${k} | ${v.n} | ${wr.toFixed(1)}% | ${fmtDelta(wr - 50)} |`);
  }
  for (const [k, v] of Object.entries(byArmor).sort((a, b) => (b[1].pts / b[1].n) - (a[1].pts / a[1].n))) {
    const wr = (v.pts / v.n) * 100;
    md.push(`| 防具 | ${k} | ${v.n} | ${wr.toFixed(1)}% | ${fmtDelta(wr - 50)} |`);
  }

  const skArr = Object.entries(bySkill).filter(([, v]) => v.n >= 30).map(([k, v]) => ({ k, n: v.n, wr: (v.pts / v.n) * 100 })).sort((a, b) => b.wr - a.wr);
  md.push(`\n### 2. 高端內戰 Top 12 強勢技能 vs. Bottom 12 弱勢技能`);
  md.push(`| 類型 | 技能名稱 | 出場人次 | 內戰得分率 | 勝率差 |`);
  md.push(`|---|---|---:|---:|---:|`);
  skArr.slice(0, 12).forEach(r => md.push(`| Top | ${r.k} | ${r.n} | ${r.wr.toFixed(1)}% | ${fmtDelta(r.wr - 50)} |`));
  skArr.slice(-12).reverse().forEach(r => md.push(`| Bottom | ${r.k} | ${r.n} | ${r.wr.toFixed(1)}% | ${fmtDelta(r.wr - 50)} |`));

  const ksArr = Object.entries(byKs).map(([k, v]) => ({ k, n: v.n, wr: (v.pts / v.n) * 100 })).sort((a, b) => b.wr - a.wr);
  md.push(`\n### 3. 高端內戰核心天賦得分率`);
  md.push(`| 核心天賦 | 出場人次 | 內戰得分率 | 勝率差 |`);
  md.push(`|---|---:|---:|---:|`);
  ksArr.forEach(r => md.push(`| ${r.k} | ${r.n} | ${r.wr.toFixed(1)}% | ${fmtDelta(r.wr - 50)} |`));
  md.push('');

  md.push(`## 三、流派相剋矩陣（Archetype Matrix｜列對行得分率 \`(勝+0.5平)/總\`）`);
  const macros = Object.keys(macroMatrix);
  md.push(`| 進攻流派 \\ 對手 | ${macros.join(' | ')} |`);
  md.push(`|---|${macros.map(() => '---:').join('|')}|`);
  for (const r of macros) {
    const cells = macros.map(c => {
      const cell = macroMatrix[r]?.[c];
      return cell && cell.n > 0 ? `${pct(cell.pts, cell.n)} (${cell.n})` : '-';
    });
    md.push(`| **${r}** | ${cells.join(' | ')} |`);
  }
  md.push('');

  md.push(`## 四、火堆偷襲模式（${cfg.stage3_round_robin.ambush_ctb_offset} CTB）勝率檢定`);
  md.push(`- **偷襲方得分率 = ${pct(ambushWins + 0.5 * ambushDraws, ambushMatches.length)}** ｜ **純勝率 = ${pct(ambushWins, ambushMatches.length)}**（樣本 ${ambushMatches.length} 場，勝 ${ambushWins} ／ 平手 ${ambushDraws}）`);
  const ambushWrNum = ((ambushWins + 0.5 * ambushDraws) / Math.max(1, ambushMatches.length)) * 100;
  md.push(`- **健康判讀**：${ambushWrNum > 85 ? '⚠️ 超過 85% 警戒線，建議將火堆偷襲先手從 -300 下修至 -200 CTB！' : '✅ 落於合理風險回報區間（<= 85%），未發生無腦先手秒殺。'}`);

  const reportPath = path.join(LOG_DIR, `RL_交叉互打報告_f${floor}.md`);
  fs.writeFileSync(reportPath, md.join('\n') + '\n', 'utf8');

  // Export ranked Top 16 Arena Roster directly to web/data/arena/rl_top16_f{floor}.json
  const arenaDir = path.join(DATA_DIR, 'arena');
  fs.mkdirSync(arenaDir, { recursive: true });
  const top16Export = {
    floor,
    updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    maps: ARENA_MAP_IDS.map(id => ({ id, name: mapDb[id].name, front_gap: mapDb[id].front_gap || 4 })),
    squads: teamStats.slice(0, 16).map((t, idx) => ({
      rank: idx + 1,
      id: `arena_f${floor}_r${idx + 1}_${t.bp.id}`,
      name: `#${idx + 1} ${t.bp.macro}（${t.bp.members.map(m => m.role).join('／')}）`,
      macro: t.bp.macro,
      scoreRate: Number((((t.w + 0.5 * t.d) / Math.max(1, t.n)) * 100).toFixed(1)),
      winRate: Number(((t.w / Math.max(1, t.n)) * 100).toFixed(1)),
      drawRate: Number(((t.d / Math.max(1, t.n)) * 100).toFixed(1)),
      pveFitness: Number((t.bp.eval.fitness * 100).toFixed(1)),
      gearTier: t.bp.members[0]?.gearTier || floor,
      squadPolicy: t.bp.policy,
      squadTempo: t.bp.tempo,
      members: t.bp.members.map(m => ({
        role: m.role,
        weaponType: m.wt,
        subtypeId: m.subId || null,
        armorClass: m.ac,
        behaviorMode: m.bm,
        stats: m.baseStats,
        personalities: m.personalities,
        keystones: m.keystones,
        skillIds: m.skillIds,
        skillBranches: m.skillIds.includes('sk_410_1') ? { sk_410_1: ['sk_410_1_b2'] } : {},
      })),
    })),
  };
  const arenaOutPath = path.join(arenaDir, `rl_top16_f${floor}.json`);
  fs.writeFileSync(arenaOutPath, JSON.stringify(top16Export, null, 2), 'utf8');
  console.log(`CROSSPLAY_DONE | report: ${reportPath} (${fs.statSync(reportPath).size} bytes) | arena: ${arenaOutPath} | elapsed: ${elapsedSec}s`);
}
