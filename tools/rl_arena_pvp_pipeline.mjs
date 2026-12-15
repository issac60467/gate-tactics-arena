/**
 * Gate Tactics Arena — Pure PvP 5-Niche Co-Evolution & 32-Team 5-Map Arena Pipeline (0-Token)
 * Stage 1: 5-Niche Pure PvP Co-Evolution (5 niches x 12 pop x 8 gens vs Peers + Hall of Fame)
 * Stage 2: 32-Team Deduped 5-Map Bidirectional Round-Robin (496 pairs x 5 maps = 2,480 matches)
 * Stage 3: Dual Output:
 *   - web/data/arena/arena_top16_f{N}.json (guarded Top 16 with share_code, best_map_id, map_winrates)
 *   - logs/RL_競技場5圖報告_f{N}.md (includes Unfiltered Pure-WR Top 16 for meta-dominance auditing)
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
  getFloorNakedCap,
} from '../web/js/formulas.js';
import {
  WEAPON_TYPES,
  WEAPON_SUBTYPES,
  ARMOR_CLASSES,
  forgeEquipment,
  makeStarterEquipment,
} from '../web/js/forge_engine.js';
import { encodeArenaShareCode, decodeAndValidateShareCode } from '../web/js/arena_share.js';
import {
  getLegalKeystonePool,
  pickLegalSkillLoadout,
  sanitizeEquipmentAffixes,
  assertPlayerLegality,
} from '../web/js/player_legality.js';
import { BattleSession } from '../web/js/combat_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'web', 'data');
const LOG_DIR = path.join(ROOT, 'logs');

const rawSkills = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'skills', 'all_90_skills.json'), 'utf8'));
loadAll90Skills(Array.isArray(rawSkills) ? rawSkills : rawSkills.skills);

const ARENA_MAPS = [
  'map_campfire_rest',
  'map_arena_twin_hills',
  'map_arena_pillar_ruins',
  'map_arena_shallow_bridges',
  'map_arena_central_citadel',
];
const mapDb = {};
for (const mid of ARENA_MAPS) {
  mapDb[mid] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', `${mid}.json`), 'utf8'));
}

const POLICIES = ['balanced', 'focus_dps', 'protect_core', 'aoe_pressure'];
const TEMPOS = ['steady', 'blitz', 'turtle'];
const NICHES = ['近戰突進', '法砲陣', '重裝陣', '弓手高台', '雙匕刺客'];

const ARCHETYPES = [
  { name: '重坦', wt: 'shield_sword', ac: 'plate', bm: 'hold_line', w: { STR: 20, AGI: 12, CON: 42, PER: 14, MAG: 12, CHA: 25 } },
  { name: '戰刃', wt: 'greatsword', ac: 'plate', bm: 'vanguard', w: { STR: 42, AGI: 24, CON: 28, PER: 14, MAG: 12, CHA: 12 } },
  { name: '長柄', wt: 'polearm', ac: 'plate', bm: 'vanguard', w: { STR: 38, AGI: 16, CON: 36, PER: 20, MAG: 12, CHA: 12 } },
  { name: '刺客', wt: 'dagger', ac: 'leather', bm: 'flank', w: { STR: 20, AGI: 42, CON: 18, PER: 34, MAG: 12, CHA: 12 } },
  { name: '射手', wt: 'bow', ac: 'leather', bm: 'snipe', w: { STR: 20, AGI: 28, CON: 16, PER: 42, MAG: 12, CHA: 14 } },
  { name: '砲法', wt: 'staff', ac: 'robe', bm: 'snipe', w: { STR: 12, AGI: 18, CON: 18, PER: 24, MAG: 44, CHA: 20 } },
  { name: '聖補', wt: 'staff', ac: 'robe', bm: 'support', w: { STR: 12, AGI: 16, CON: 28, PER: 16, MAG: 24, CHA: 44 } },
  { name: '魔劍', wt: 'greatsword', ac: 'leather', bm: 'flank', w: { STR: 38, AGI: 22, CON: 20, PER: 12, MAG: 36, CHA: 12 } },
  { name: '法坦', wt: 'staff', ac: 'plate', bm: 'disrupt', w: { STR: 14, AGI: 14, CON: 38, PER: 16, MAG: 38, CHA: 18 } },
];

const NICHE_CORE_ROLES = {
  '近戰突進': ['戰刃', '魔劍'],
  '法砲陣': ['砲法', '砲法', '法坦', '聖補'],
  '重裝陣': ['重坦', '長柄'],
  '弓手高台': ['射手'],
  '雙匕刺客': ['刺客'],
};

// Skills that cause ranged backliners (bow/robe) to dive into enemy frontline and die
const RANGED_FORBIDDEN_SKILLS = new Set(['sk_420_3', 'sk_416_1', 'sk_401_3', 'sk_417_1', 'sk_419_2', 'sk_402_2']);

const pick = arr => arr[Math.floor(Math.random() * arr.length)];

function scaleStats(weights, targetSum) {
  const sum = Object.values(weights).reduce((a, b) => a + b, 0);
  const out = {};
  let total = 0;
  for (const k of STAT_KEYS) {
    out[k] = Math.max(10, Math.min(100, Math.round((weights[k] / sum) * targetSum)));
    total += out[k];
  }
  // Ensure strict compliance with floor naked cap
  while (total > targetSum) {
    const hi = STAT_KEYS.reduce((a, b) => (out[a] > out[b] ? a : b));
    out[hi]--;
    total--;
  }
  return out;
}

function buildMember(arch, floor) {
  const floorCap = getFloorNakedCap(1, floor);
  const minSum = Math.min(floorCap, floor === 1 ? 155 : 168);
  const maxSum = floorCap;
  const targetSum = minSum + Math.floor(Math.random() * (maxSum - minSum + 1));
  const baseStats = scaleStats(arch.w, targetSum);
  const subs = WEAPON_SUBTYPES[arch.wt] || [];
  const subId = subs.length ? pick(subs).id : null;

  // Strict Action Masking: only weapon-compatible + naked-stat-unlocked skills & branches within loadout_cap
  const filteredLib = (arch.wt === 'bow' || arch.ac === 'robe')
    ? SKILL_LIBRARY.filter(s => !RANGED_FORBIDDEN_SKILLS.has(s.id))
    : SKILL_LIBRARY;
  const { skillIds, skillBranches } = pickLegalSkillLoadout(baseStats, arch.wt, filteredLib, {
    targetCount: 3 + (Math.random() < 0.35 ? 1 : 0),
  });
  const eligKs = getLegalKeystonePool(baseStats);
  const keystones = eligKs.length ? [pick(eligKs).id] : [];
  const pers = [pick(PERSONALITIES).name];
  if (Math.random() < 0.35) {
    const p2 = pick(PERSONALITIES).name;
    if (p2 !== pers[0]) pers.push(p2);
  }
  return {
    role: arch.name,
    wt: arch.wt,
    subId,
    ac: arch.ac,
    bm: (arch.wt === 'bow' && Math.random() < 0.25) ? 'disrupt' : arch.bm,
    gearTier: floor,
    baseStats,
    personalities: pers,
    keystones,
    skillIds,
    skillBranches,
  };
}

function createNicheBlueprint(id, niche, floor) {
  const coreNames = NICHE_CORE_ROLES[niche] || ['戰刃'];
  const coreCount = (niche === '法砲陣' || niche === '重裝陣') ? 3 : 2;
  const members = [];
  for (let i = 0; i < 5; i++) {
    let arch;
    if (i < coreCount) {
      const targetName = pick(coreNames);
      arch = ARCHETYPES.find(a => a.name === targetName) || pick(ARCHETYPES);
    } else {
      arch = pick(ARCHETYPES);
    }
    members.push(buildMember(arch, floor));
  }
  return { id, niche, policy: pick(POLICIES), tempo: pick(TEMPOS), members };
}

function mutateNicheBlueprint(parent, newId, floor) {
  const bp = JSON.parse(JSON.stringify(parent));
  bp.id = newId;
  delete bp.fitness;
  const coreNames = NICHE_CORE_ROLES[bp.niche] || ['戰刃'];
  const coreCount = (bp.niche === '法砲陣' || bp.niche === '重裝陣') ? 3 : 2;
  const idx = Math.floor(Math.random() * 5);
  const r = Math.random();
  if (r < 0.28) {
    let arch;
    if (idx < coreCount) {
      const targetName = pick(coreNames);
      arch = ARCHETYPES.find(a => a.name === targetName) || pick(ARCHETYPES);
    } else {
      arch = pick(ARCHETYPES);
    }
    bp.members[idx] = buildMember(arch, floor);
  } else if (r < 0.65) {
    const m = bp.members[idx];
    const mLib = (m.wt === 'bow' || m.ac === 'robe')
      ? SKILL_LIBRARY.filter(s => !RANGED_FORBIDDEN_SKILLS.has(s.id))
      : SKILL_LIBRARY;
    const nextLoadout = pickLegalSkillLoadout(m.baseStats, m.wt, mLib, {
      targetCount: 3 + (Math.random() < 0.35 ? 1 : 0),
    });
    m.skillIds = nextLoadout.skillIds;
    m.skillBranches = nextLoadout.skillBranches;
    const eligKs = getLegalKeystonePool(m.baseStats);
    m.keystones = eligKs.length ? [pick(eligKs).id] : [];
  } else if (r < 0.85) {
    bp.members[idx].personalities[0] = pick(PERSONALITIES).name;
  } else {
    bp.policy = pick(POLICIES);
    bp.tempo = pick(TEMPOS);
  }
  return bp;
}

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

function instantiateSquad(bp, faction, mapObj) {
  const isLeft = faction === 'ally';
  const spawns = getArenaSpawns(bp, mapObj, isLeft);
  return bp.members.map((m, i) => {
    const eq = makeStarterEquipment(m.wt, m.ac);
    if (m.gearTier >= 1) {
      eq.weapon = forgeEquipment({ slot: 'weapon', tier: m.gearTier, weaponType: m.wt, subtypeId: m.subId });
      eq.armor = forgeEquipment({ slot: 'armor', tier: m.gearTier, armorClass: m.ac });
      eq.helmet = forgeEquipment({ slot: 'helmet', tier: m.gearTier, armorClass: m.ac });
      eq.boots = forgeEquipment({ slot: 'boots', tier: m.gearTier, armorClass: m.ac });
      eq.accessory = forgeEquipment({ slot: 'accessory', tier: m.gearTier });
      sanitizeEquipmentAffixes(eq, m.baseStats);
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
      skillBranches: m.skillBranches || {},
      behaviorMode: m.bm,
      idleAction: (m.wt === 'shield_sword' || m.wt === 'polearm') ? 'guard' : 'basic_attack',
      skills,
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

function runArenaMatch(bpA, bpB, mapId, floor) {
  const mapJson = mapDb[mapId];
  const left = instantiateSquad(bpA, 'ally', mapJson);
  const right = instantiateSquad(bpB, 'enemy', mapJson);
  const session = new BattleSession(buildHexMap(mapJson), [...left, ...right], {
    floor, stageLabel: `arena_${mapId}`, nodeType: 'arena',
    allySquadPolicy: bpA.policy, allySquadTempo: bpA.tempo,
    enemySquadPolicy: bpB.policy, enemySquadTempo: bpB.tempo,
  });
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
  const skillCasts = {};
  for (const u of session.units) {
    if (u.isSummon || !u.stats?.skillsUsed) continue;
    for (const [sn, cnt] of Object.entries(u.stats.skillsUsed)) {
      skillCasts[sn] = (skillCasts[sn] || 0) + cnt;
    }
  }
  return { winner: session.winner || 'draw', cycles: session.cycleNum || 1, skillCasts };
}

function weaponComboKey(bp) {
  return bp.members.map(m => m.wt).sort().join('+');
}

if (!isMainThread) {
  const { mode, floor, tasks, pool } = workerData;
  if (mode === 'coeval') {
    const scores = {};
    for (const { bp, opponents } of tasks) {
      let pts = 0, n = 0;
      for (let k = 0; k < opponents.length; k++) {
        const opp = opponents[k];
        const mapId = ARENA_MAPS[k % ARENA_MAPS.length];
        const swap = k % 2 === 1;
        const r = swap ? runArenaMatch(opp, bp, mapId, floor) : runArenaMatch(bp, opp, mapId, floor);
        const w = swap
          ? (r.winner === 'enemy' ? 1 : (r.winner === 'draw' ? 0.5 : 0))
          : (r.winner === 'ally' ? 1 : (r.winner === 'draw' ? 0.5 : 0));
        pts += w;
        n++;
      }
      scores[bp.id] = { fitness: pts / Math.max(1, n), n };
    }
    parentPort.postMessage(scores);
  } else if (mode === 'rr32') {
    const out = [];
    for (const [i, j] of tasks) {
      const bpA = pool[i], bpB = pool[j];
      for (let mIdx = 0; mIdx < ARENA_MAPS.length; mIdx++) {
        const mapId = ARENA_MAPS[mIdx];
        const swap = (i + j + mIdx) % 2 === 1;
        const r = swap ? runArenaMatch(bpB, bpA, mapId, floor) : runArenaMatch(bpA, bpB, mapId, floor);
        const winner = swap
          ? (r.winner === 'ally' ? 'B' : r.winner === 'enemy' ? 'A' : 'draw')
          : (r.winner === 'ally' ? 'A' : r.winner === 'enemy' ? 'B' : 'draw');
        out.push({ i, j, mapId, winner, cycles: r.cycles, skillCasts: r.skillCasts });
      }
    }
    parentPort.postMessage(out);
  }
} else {
  const t0 = Date.now();
  const flArg = process.argv.indexOf('--floor');
  const floor = flArg >= 0 ? Number(process.argv[flArg + 1]) : 2;
  const workers = Math.max(2, Math.min(8, os.cpus().length));

  function runWorkers(payloads) {
    return Promise.all(payloads.map(workerData => new Promise((resolve, reject) => {
      const w = new Worker(__filename, { workerData });
      w.on('message', resolve);
      w.on('error', reject);
    })));
  }

  // ==================== STAGE 1: 5-Niche Pure PvP Co-Evolution ====================
  const NICHE_POP = 16;
  const GENS = 12;
  const nichePops = {};
  for (const n of NICHES) {
    nichePops[n] = Array.from({ length: NICHE_POP }, (_, i) => createNicheBlueprint(`${n}_g0_${i}`, n, floor));
  }
  const hallOfFame = [];
  const lateGenArchive = []; // G6–G7 candidates only (zero generation gap!)
  let stage1Matches = 0;

  for (let gen = 0; gen < GENS; gen++) {
    const allCurrent = NICHES.flatMap(n => nichePops[n]);
    const chunks = Array.from({ length: workers }, () => []);
    allCurrent.forEach((bp, idx) => {
      // Each squad faces 4 random peers (cross-niche) + up to 2 Hall-of-Fame champions across 5 arena maps
      const opps = [];
      for (let k = 0; k < 4; k++) {
        let o = pick(allCurrent);
        if (o.id === bp.id) o = allCurrent[(idx + 1) % allCurrent.length];
        opps.push(o);
      }
      for (let k = 0; k < 2 && hallOfFame.length > 0; k++) {
        opps.push(pick(hallOfFame));
      }
      chunks[idx % workers].push({ bp, opponents: opps });
    });

    const resParts = await runWorkers(chunks.map(tasks => ({ mode: 'coeval', floor, tasks })));
    const scoreMap = Object.assign({}, ...resParts);

    for (const n of NICHES) {
      for (const bp of nichePops[n]) {
        const sc = scoreMap[bp.id];
        bp.fitness = sc?.fitness || 0;
        stage1Matches += sc?.n || 0;
        if (gen >= GENS - 2) lateGenArchive.push(JSON.parse(JSON.stringify(bp)));
      }
      nichePops[n].sort((a, b) => b.fitness - a.fitness);
      hallOfFame.push(JSON.parse(JSON.stringify(nichePops[n][0])));
      if (hallOfFame.length > 20) hallOfFame.shift();

      if (gen < GENS - 1) {
        const elites = nichePops[n].slice(0, 3);
        const next = elites.map(e => ({ ...e }));
        let c = 0;
        while (next.length < NICHE_POP) {
          next.push(mutateNicheBlueprint(pick(elites), `${n}_g${gen + 1}_${c++}`, floor));
        }
        nichePops[n] = next;
      }
    }
  }
  console.log(`Stage 1 Pure PvP Co-Evolution done: ${stage1Matches} matches across 5 niches x ${GENS} gens`);

  // ==================== STAGE 2: 32-Team Deduped 5-Map Round-Robin ====================
  // Pick up to 6-7 unique 5-weapon combos per niche from G6-G7 elites -> 32 teams
  const pool32 = [];
  const usedCombos = new Set();
  const byNicheSorted = Object.fromEntries(
    NICHES.map(n => [n, lateGenArchive.filter(b => b.niche === n).sort((a, b) => b.fitness - a.fitness)])
  );
  for (let round = 0; round < 10 && pool32.length < 32; round++) {
    for (const n of NICHES) {
      if (pool32.length >= 32) break;
      const pickCand = byNicheSorted[n].find(c => !usedCombos.has(weaponComboKey(c)) && !pool32.some(p => p.id === c.id));
      if (pickCand) {
        usedCombos.add(weaponComboKey(pickCand));
        pool32.push(pickCand);
      }
    }
  }
  // Fill any remainder from overall sorted G6-G7 if needed
  const allLateSorted = [...lateGenArchive].sort((a, b) => b.fitness - a.fitness);
  for (const c of allLateSorted) {
    if (pool32.length >= 32) break;
    if (!usedCombos.has(weaponComboKey(c)) && !pool32.some(p => p.id === c.id)) {
      usedCombos.add(weaponComboKey(c));
      pool32.push(c);
    }
  }

  const allPairs = [];
  for (let i = 0; i < pool32.length; i++) {
    for (let j = i + 1; j < pool32.length; j++) allPairs.push([i, j]);
  }
  const pairChunks = Array.from({ length: workers }, () => []);
  allPairs.forEach((p, idx) => pairChunks[idx % workers].push(p));
  const rrParts = await runWorkers(pairChunks.map(tasks => ({ mode: 'rr32', floor, tasks, pool: pool32 })));
  const rrMatches = rrParts.flat();
  console.log(`Stage 2 32-Team 5-Map Round-Robin done: ${rrMatches.length} matches`);

  // Aggregate 32-team overall + per-map stats
  const teamStats = pool32.map((bp, idx) => ({
    idx, bp, w: 0, l: 0, d: 0, n: 0, cycles: 0,
    byMap: Object.fromEntries(ARENA_MAPS.map(mid => [mid, { w: 0, d: 0, n: 0 }])),
  }));
  const mapEco = Object.fromEntries(ARENA_MAPS.map(mid => [mid, {
    n: 0, draws: 0, cycles: 0, byNiche: Object.fromEntries(NICHES.map(k => [k, { pts: 0, n: 0 }])),
  }]));
  const byWeapon = {}, byArmor = {}, bySkill = {}, byKs = {};
  const bump = (m, k, sc) => { if (!m[k]) m[k] = { n: 0, pts: 0 }; m[k].n++; m[k].pts += sc; };

  for (const m of rrMatches) {
    const tA = teamStats[m.i], tB = teamStats[m.j];
    const scA = m.winner === 'A' ? 1 : (m.winner === 'draw' ? 0.5 : 0);
    const scB = m.winner === 'B' ? 1 : (m.winner === 'draw' ? 0.5 : 0);
    tA.n++; tB.n++; tA.cycles += m.cycles; tB.cycles += m.cycles;
    tA.byMap[m.mapId].n++; tB.byMap[m.mapId].n++;
    if (m.winner === 'A') { tA.w++; tB.l++; tA.byMap[m.mapId].w++; }
    else if (m.winner === 'B') { tB.w++; tA.l++; tB.byMap[m.mapId].w++; }
    else { tA.d++; tB.d++; tA.byMap[m.mapId].d++; tB.byMap[m.mapId].d++; }

    const me = mapEco[m.mapId];
    me.n++; me.cycles += m.cycles;
    if (m.winner === 'draw') me.draws++;
    me.byNiche[tA.bp.niche].n++; me.byNiche[tA.bp.niche].pts += scA;
    me.byNiche[tB.bp.niche].n++; me.byNiche[tB.bp.niche].pts += scB;

    if (m.skillCasts) {
      for (const [sn, cnt] of Object.entries(m.skillCasts)) {
        if (!bySkill[sn]) bySkill[sn] = { n: 0, pts: 0, casts: 0 };
        bySkill[sn].casts = (bySkill[sn].casts || 0) + cnt;
      }
    }
    for (const [bp, sc] of [[tA.bp, scA], [tB.bp, scB]]) {
      for (const mem of bp.members) {
        bump(byWeapon, WEAPON_TYPES.find(x => x.id === mem.wt)?.label || mem.wt, sc);
        bump(byArmor, ARMOR_CLASSES.find(x => x.id === mem.ac)?.label || mem.ac, sc);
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

  // Compute scoreRate & best_map_id for all 32 teams
  for (const t of teamStats) {
    t.scoreRate = (t.w + 0.5 * t.d) / Math.max(1, t.n);
    t.winRate = t.w / Math.max(1, t.n);
    t.drawRate = t.d / Math.max(1, t.n);
    t.avgCycles = t.cycles / Math.max(1, t.n);
    t.mapWinrates = {};
    let bestMap = ARENA_MAPS[0], bestRate = -1;
    for (const mid of ARENA_MAPS) {
      const bm = t.byMap[mid];
      const sr = (bm.w + 0.5 * bm.d) / Math.max(1, bm.n);
      t.mapWinrates[mid] = Number((sr * 100).toFixed(1));
      if (sr > bestRate) { bestRate = sr; bestMap = mid; }
    }
    t.bestMapId = bestMap;
  }

  const rawTop32 = [...teamStats].sort((a, b) => b.scoreRate - a.scoreRate);
  const unfilteredTop16 = rawTop32.slice(0, 16);

  // ==================== STAGE 3: Guarded Top 10 All-Rounders + Dual Output ====================
  // Guardrails: max 3 per niche, min 1 per niche (5 niches), unique 5-weapon combo -> 10 all-rounder squads
  const TOP_ALL_ROUNDERS = 10;
  const guardedTop16 = [];
  const nicheCount = Object.fromEntries(NICHES.map(n => [n, 0]));
  const pickedIds = new Set();

  // Pass 1: Guarantee top 1 per niche
  for (const n of NICHES) {
    const best = rawTop32.find(t => t.bp.niche === n && !pickedIds.has(t.bp.id));
    if (best) {
      guardedTop16.push(best);
      nicheCount[n]++;
      pickedIds.add(best.bp.id);
    }
  }
  // Pass 2: Fill up to 10 by scoreRate respecting max 3 per niche
  for (const t of rawTop32) {
    if (guardedTop16.length >= TOP_ALL_ROUNDERS) break;
    if (pickedIds.has(t.bp.id)) continue;
    if (nicheCount[t.bp.niche] >= 3) continue;
    guardedTop16.push(t);
    nicheCount[t.bp.niche]++;
    pickedIds.add(t.bp.id);
  }
  // Pass 3: Guarantee exact 10 all-rounders if any niche had < 3 unique combos
  if (guardedTop16.length < TOP_ALL_ROUNDERS) {
    for (const t of rawTop32) {
      if (guardedTop16.length >= TOP_ALL_ROUNDERS) break;
      if (pickedIds.has(t.bp.id)) continue;
      guardedTop16.push(t);
      nicheCount[t.bp.niche]++;
      pickedIds.add(t.bp.id);
    }
  }
  if (guardedTop16.length !== TOP_ALL_ROUNDERS) {
    throw new Error(`Top ${TOP_ALL_ROUNDERS} 綜合強隊筆數不足（僅 ${guardedTop16.length} 支，須滿編 ${TOP_ALL_ROUNDERS} 支）`);
  }
  guardedTop16.sort((a, b) => b.scoreRate - a.scoreRate);

  const arenaDir = path.join(DATA_DIR, 'arena');
  fs.mkdirSync(arenaDir, { recursive: true });
  const exportSquads = guardedTop16.map((t, idx) => {
    const members = t.bp.members.map(m => ({
      name: m.role,
      role: m.role,
      weaponType: m.wt,
      subtypeId: m.subId || null,
      armorClass: m.ac,
      behaviorMode: m.bm,
      stats: m.baseStats,
      personalities: m.personalities,
      keystones: m.keystones,
      skillIds: m.skillIds,
      skillBranches: m.skillBranches || {},
    }));
    const squadObj = {
      id: `arena_pvp_f${floor}_s${idx + 1}`,
      policy: t.bp.policy,
      tempo: t.bp.tempo,
      gearTier: floor,
      members,
    };
    // Fail-Fast 6-redline player legality assertion BEFORE export
    assertPlayerLegality(squadObj, floor);
    const shareCode = encodeArenaShareCode({
      floor,
      name: `${t.bp.niche}演武團`,
      policy: t.bp.policy,
      tempo: t.bp.tempo,
      gearTier: floor,
      members,
    });
    // Self-verify share code passes strict anti-tamper + player legality validator!
    decodeAndValidateShareCode(shareCode);
    const srPct = Number((t.scoreRate * 100).toFixed(1));
    return {
      seed_rank: idx + 1,
      id: `arena_pvp_f${floor}_s${idx + 1}`,
      guildName: '', // Reserved for custom guild name immersion
      archetype: t.bp.niche,
      composition: t.bp.members.map(m => m.role).join('／'),
      best_map_id: t.bestMapId,
      best_map_name: mapDb[t.bestMapId].name,
      scoreRate: srPct,
      score_rate: srPct,
      winRate: Number((t.winRate * 100).toFixed(1)),
      drawRate: Number((t.drawRate * 100).toFixed(1)),
      avgCycles: Number(t.avgCycles.toFixed(1)),
      map_winrates: t.mapWinrates,
      gearTier: floor,
      policy: t.bp.policy,
      tempo: t.bp.tempo,
      squadPolicy: t.bp.policy,
      squadTempo: t.bp.tempo,
      share_code: shareCode,
    };
  });

  const arenaJsonPath = path.join(arenaDir, `arena_top16_f${floor}.json`);
  fs.writeFileSync(arenaJsonPath, JSON.stringify({
    floor,
    mode: 'pure_pvp_5map_niching',
    updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    maps: ARENA_MAPS.map(mid => ({ id: mid, name: mapDb[mid].name, front_gap: mapDb[mid].front_gap || 4 })),
    squads: exportSquads,
  }, null, 2), 'utf8');

  // Build Markdown Audit Report
  const pct = x => `${(x * 100).toFixed(1)}%`;
  const fmtDelta = x => `${x >= 0 ? '+' : ''}${x.toFixed(1)}%`;
  const totalRRDraws = rrMatches.filter(m => m.winner === 'draw').length;
  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);

  const md = [];
  md.push(`# 《界門裂隙》第 ${floor} 層純 PvP 競技場 5 圖生態體檢報告（v0.9.13）`);
  md.push(`- **執行耗時**：${elapsedSec} 秒（${workers} 核心平行，0-Token）`);
  md.push(`- **Stage 1（五大流派純 PvP 共演化）**：5 流派 × ${NICHE_POP} 隊 × ${GENS} 代 ＝ **${stage1Matches.toLocaleString()} 場** PvP 演練（含 Hall of Fame 名人堂，零世代落差）`);
  md.push(`- **Stage 2（32 強 5 圖雙向循環）**：**${rrMatches.length.toLocaleString()} 場**（496 對 × 5 張對稱賽場，總平手率 **${pct(totalRRDraws / rrMatches.length)}**）`);
  md.push(`- **遊戲匯出檔**：\`web/data/arena/arena_top16_f${floor}.json\`（全 10 支綜合強隊皆附已通過防篡改校驗之 \`share_code\`）\n`);

  md.push(`## 一、正式競技場 Top 10 綜合強隊榜單（防洗榜護欄：單流派 ≤ 3 席、五大流派各 ≥ 1 席）`);
  md.push(`| 種子 | 流派 | 陣容組成（5武器） | 方針／節奏 | 5圖得分率 | 純勝率 | 平手率 | 均輪 | 最佳主場 |`);
  md.push(`|---:|---|---|---|---:|---:|---:|---:|---|`);
  guardedTop16.forEach((t, i) => {
    md.push(`| ${i + 1} | ${t.bp.niche} | ${t.bp.members.map(m => m.role).join('/')} | ${t.bp.policy}/${t.bp.tempo} | **${pct(t.scoreRate)}** | ${pct(t.winRate)} | ${pct(t.drawRate)} | ${t.avgCycles.toFixed(1)} | ${mapDb[t.bestMapId].name} (${t.mapWinrates[t.bestMapId]}%) |`);
  });
  md.push('');

  md.push(`## 二、【毒瘤監控】無防洗榜護欄之純勝率前 16 名對照表`);
  const nicheDistUnf = Object.fromEntries(NICHES.map(n => [n, unfilteredTop16.filter(t => t.bp.niche === n).length]));
  md.push(`- **無護欄前 16 流派分布**：${NICHES.map(n => `${n} ${nicheDistUnf[n]} 席`).join(' ／ ')}`);
  md.push(`| 原始排名 | 流派 | 陣容組成（5武器） | 方針／節奏 | 5圖得分率 | 純勝率 | 平手率 | 最佳主場 |`);
  md.push(`|---:|---|---|---|---:|---:|---:|---|`);
  unfilteredTop16.forEach((t, i) => {
    md.push(`| ${i + 1} | ${t.bp.niche} | ${t.bp.members.map(m => m.role).join('/')} | ${t.bp.policy}/${t.bp.tempo} | **${pct(t.scoreRate)}** | ${pct(t.winRate)} | ${pct(t.drawRate)} | ${mapDb[t.bestMapId].name} |`);
  });
  md.push('');

  md.push(`## 三、5 張對稱競技場地圖分項生態`);
  md.push(`| 地圖名稱 | 場次 | 平手率 | 均輪 | ${NICHES.join(' | ')} |`);
  md.push(`|---|---:|---:|---:|${NICHES.map(() => '---:').join('|')}|`);
  for (const mid of ARENA_MAPS) {
    const me = mapEco[mid];
    const cells = NICHES.map(n => {
      const x = me.byNiche[n];
      return x.n > 0 ? pct(x.pts / x.n) : '-';
    });
    md.push(`| **${mapDb[mid].name}** | ${me.n} | ${pct(me.draws / Math.max(1, me.n))} | ${(me.cycles / Math.max(1, me.n)).toFixed(1)} | ${cells.join(' | ')} |`);
  }
  md.push('');

  md.push(`## 四、32 強純 PvP 武器／防具／天賦／技能得分率表（基準 50.0%）`);
  md.push(`### 1. 武器大類與防具`);
  md.push(`| 類別 | 名稱 | 出場人次 | 得分率 | 勝率差 |`);
  md.push(`|---|---|---:|---:|---:|`);
  for (const [k, v] of Object.entries(byWeapon).sort((a, b) => (b[1].pts / b[1].n) - (a[1].pts / a[1].n))) {
    const sr = (v.pts / v.n) * 100;
    md.push(`| 武器 | ${k} | ${v.n} | ${sr.toFixed(1)}% | ${fmtDelta(sr - 50)} |`);
  }
  for (const [k, v] of Object.entries(byArmor).sort((a, b) => (b[1].pts / b[1].n) - (a[1].pts / a[1].n))) {
    const sr = (v.pts / v.n) * 100;
    md.push(`| 防具 | ${k} | ${v.n} | ${sr.toFixed(1)}% | ${fmtDelta(sr - 50)} |`);
  }

  md.push(`\n### 2. 核心天賦得分率`);
  md.push(`| 核心天賦 | 出場人次 | 得分率 | 勝率差 |`);
  md.push(`|---|---:|---:|---:|`);
  for (const [k, v] of Object.entries(byKs).sort((a, b) => (b[1].pts / b[1].n) - (a[1].pts / a[1].n))) {
    const sr = (v.pts / v.n) * 100;
    md.push(`| ${k} | ${v.n} | ${sr.toFixed(1)}% | ${fmtDelta(sr - 50)} |`);
  }

  const skArr = Object.entries(bySkill).filter(([, v]) => v.n >= 100).map(([k, v]) => ({ k, n: v.n, sr: (v.pts / v.n) * 100 })).sort((a, b) => b.sr - a.sr);
  md.push(`\n### 3. Top 12 強勢技能 vs. Bottom 12 弱勢技能`);
  md.push(`| 類型 | 技能名稱 | 出場人次 | 得分率 | 勝率差 |`);
  md.push(`|---|---|---:|---:|---:|`);
  skArr.slice(0, 12).forEach(r => md.push(`| Top | ${r.k} | ${r.n} | ${r.sr.toFixed(1)}% | ${fmtDelta(r.sr - 50)} |`));
  skArr.slice(-12).reverse().forEach(r => md.push(`| Bottom | ${r.k} | ${r.n} | ${r.sr.toFixed(1)}% | ${fmtDelta(r.sr - 50)} |`));

  // Section 4.4: Equipped but Low-Usage / Zero-Cast Skills Diagnostic
  const lowUsage = Object.entries(bySkill)
    .filter(([, v]) => v.n >= 40)
    .map(([k, v]) => {
      const casts = v.casts || 0;
      const perMatch = casts / Math.max(1, v.n);
      return { k, n: v.n, casts, perMatch, sr: (v.pts / Math.max(1, v.n)) * 100 };
    })
    .filter(r => r.perMatch < 0.35)
    .sort((a, b) => a.perMatch - b.perMatch || b.n - a.n);
  md.push(`\n### 4. ⚠️ 攜帶但低使用率／零施放技能診斷（場均施放 < 0.35 次）`);
  if (lowUsage.length === 0) {
    md.push(`- 本輪所有攜帶技能場均施放皆 ≥ 0.35 次，無冷門未觸發技能。`);
  } else {
    md.push(`| 技能名稱 | 攜帶人次 | 實際施放總次 | 場均施放 | 攜帶得分率 | 初步判讀 |`);
    md.push(`|---|---:|---:|---:|---:|---|`);
    for (const r of lowUsage) {
      let note = '低頻（反制技或 AI 優先序偏低）';
      if (r.k === '暗影分身') note = '純被動【危急替身】不走主動施放計數';
      else if (r.casts === 0) note = '🚨 全場 0 施放（疑條件過嚴／無 AI 鉤子／耗藍過高）';
      else if (r.perMatch < 0.10) note = '⚠️ 極少施放（需檢查 AI 觸發門檻或射程／資源）';
      md.push(`| ${r.k} | ${r.n} | ${r.casts} | ${r.perMatch.toFixed(2)} | ${r.sr.toFixed(1)}% | ${note} |`);
    }
  }

  fs.mkdirSync(LOG_DIR, { recursive: true });
  const reportPath = path.join(LOG_DIR, `RL_競技場5圖報告_f${floor}.md`);
  fs.writeFileSync(reportPath, md.join('\n') + '\n', 'utf8');
  console.log(`ARENA_PVP_DONE | report: ${reportPath} (${fs.statSync(reportPath).size} bytes) | json: ${arenaJsonPath} | elapsed: ${elapsedSec}s`);
}
