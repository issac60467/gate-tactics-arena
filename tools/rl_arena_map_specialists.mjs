/**
 * Gate Tactics Arena — 5-Map Home-Turf Specialist Co-Evolution (0-Token, 4-Core Parallel)
 * Evolves 1 dedicated home-map specialist per symmetric arena map against the existing
 * 16 all-rounder squads, merges them into web/data/arena/arena_top16_f{N}.json (16 + 5 = 21 squads),
 * and outputs logs/RL_競技場5圖專精報告_f{N}.md.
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
  refreshHeroStats,
  getFloorNakedCap,
} from '../web/js/formulas.js';
import { WEAPON_SUBTYPES, forgeEquipment, makeStarterEquipment } from '../web/js/forge_engine.js';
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
  { id: 'map_campfire_rest', badge: '🔥 營火角鬥場・主場專精', defaultTitle: '營火角鬥場專精團' },
  { id: 'map_arena_twin_hills', badge: '⛰️ 雙翼高台・主場專精', defaultTitle: '雙翼高台專精團' },
  { id: 'map_arena_pillar_ruins', badge: '🏛️ 石柱斷垣・主場專精', defaultTitle: '石柱斷垣專精團' },
  { id: 'map_arena_shallow_bridges', badge: '🌊 淺灘雙橋・主場專精', defaultTitle: '淺灘雙橋專精團' },
  { id: 'map_arena_central_citadel', badge: '🏰 中央高台・主場專精', defaultTitle: '中央高台專精團' },
];
const mapDb = {};
for (const m of ARENA_MAPS) {
  mapDb[m.id] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', `${m.id}.json`), 'utf8'));
}

const POLICIES = ['balanced', 'focus_dps', 'protect_core', 'aoe_pressure'];
const TEMPOS = ['steady', 'blitz', 'turtle'];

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

function createRandomBlueprint(id, floor) {
  const members = [];
  for (let i = 0; i < 5; i++) members.push(buildMember(pick(ARCHETYPES), floor));
  return { id, policy: pick(POLICIES), tempo: pick(TEMPOS), members };
}

function mutateBlueprint(parent, newId, floor) {
  const bp = JSON.parse(JSON.stringify(parent));
  bp.id = newId;
  delete bp.fitness;
  const idx = Math.floor(Math.random() * 5);
  const r = Math.random();
  if (r < 0.30) {
    bp.members[idx] = buildMember(pick(ARCHETYPES), floor);
  } else if (r < 0.65) {
    const m = bp.members[idx];
    const nextLoadout = pickLegalSkillLoadout(m.baseStats, m.wt, SKILL_LIBRARY, {
      targetCount: 3 + (Math.random() < 0.35 ? 1 : 0),
    });
    m.skillIds = nextLoadout.skillIds;
    m.skillBranches = nextLoadout.skillBranches;
    const eligKs = getLegalKeystonePool(m.baseStats);
    m.keystones = eligKs.length ? [pick(eligKs).id] : [];
  } else if (r < 0.85) {
    const m = bp.members[idx];
    m.personalities = [pick(PERSONALITIES).name];
    if (Math.random() < 0.35) {
      const p2 = pick(PERSONALITIES).name;
      if (p2 !== m.personalities[0]) m.personalities.push(p2);
    }
  } else {
    bp.policy = pick(POLICIES);
    bp.tempo = pick(TEMPOS);
  }
  return bp;
}

function decodedToBlueprint(decoded, id) {
  return {
    id,
    policy: decoded.squadPolicy || 'balanced',
    tempo: decoded.squadTempo || 'steady',
    members: decoded.members.map(m => ({
      role: m.role || m.name,
      wt: m.weaponType,
      subId: m.subtypeId || null,
      ac: m.armorClass || 'leather',
      bm: m.behaviorMode || 'vanguard',
      gearTier: decoded.gearTier ?? decoded.floor ?? 2,
      baseStats: { ...m.stats },
      personalities: [...(m.personalities || [])],
      keystones: [...(m.keystones || [])],
      skillIds: [...(m.skillIds || [])],
      skillBranches: m.skillBranches ? { ...m.skillBranches } : {},
    })),
  };
}

function getArenaSpawns(bp, mapJson, isLeft) {
  const sp = mapJson.spawn || {};
  const front = (isLeft ? sp.left_front : sp.right_front)?.length
    ? (isLeft ? sp.left_front : sp.right_front)
    : (isLeft ? [[5, 6], [5, 5], [5, 7], [5, 4], [5, 8]] : [[9, 6], [9, 5], [9, 7], [9, 4], [9, 8]]);
  const back = (isLeft ? sp.left_back : sp.right_back)?.length
    ? (isLeft ? sp.left_back : sp.right_back)
    : (isLeft ? [[4, 6], [4, 5], [4, 7], [4, 4], [4, 8]] : [[10, 6], [10, 5], [10, 7], [10, 4], [10, 8]]);
  let fi = 0, bi = 0;
  return bp.members.map(m => {
    const isBack = m.wt === 'staff' || m.wt === 'bow' || m.bm === 'snipe' || m.bm === 'support';
    return isBack ? (back[bi++] || front[fi++]) : (front[fi++] || back[bi++]);
  });
}

function instantiateSquad(bp, faction, mapJson) {
  const isLeft = faction === 'ally';
  const spawns = getArenaSpawns(bp, mapJson, isLeft);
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
      armorClass: m.ac,
      baseStats: { ...m.baseStats },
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
    floor, stageLabel: `spec_${mapId}`, nodeType: 'arena',
    allySquadPolicy: bpA.policy, allySquadTempo: bpA.tempo,
    enemySquadPolicy: bpB.policy, enemySquadTempo: bpB.tempo,
  });
  let steps = 0;
  let prevTotalDmg = 0;
  let noDmgCycles = 0;
  let prevMinDist = 99;
  let noCloseCycles = 0;
  let lastCycleChecked = 0;

  while (!session.winner && steps < 360 && session.cycleNum <= 20) {
    session.stepTurn();
    steps++;
    if (session.cycleNum > lastCycleChecked) {
      lastCycleChecked = session.cycleNum;
      const curDmg = session.units.reduce((s, u) => s + (u.stats?.dmgDealt || 0), 0);
      if (curDmg > prevTotalDmg) { prevTotalDmg = curDmg; noDmgCycles = 0; }
      else noDmgCycles++;
      const aAlive = session.units.filter(u => u.alive && u.faction === 'ally' && !u.isSummon);
      const eAlive = session.units.filter(u => u.alive && u.faction === 'enemy' && !u.isSummon);
      let minD = 99;
      for (const a of aAlive) for (const e of eAlive) {
        const d = Math.max(Math.abs(a.coord.q - e.coord.q), Math.abs(a.coord.r - e.coord.r), Math.abs(a.coord.s - e.coord.s));
        if (d < minD) minD = d;
      }
      if (minD < prevMinDist) { prevMinDist = minD; noCloseCycles = 0; }
      else noCloseCycles++;
      if (session.cycleNum >= 6 && noDmgCycles >= 3 && noCloseCycles >= 2) { session.winner = 'draw'; break; }
    }
  }
  let winner = session.winner;
  if (!winner) {
    const aAlive = session.units.filter(u => u.alive && u.faction === 'ally' && !u.isSummon).length;
    const eAlive = session.units.filter(u => u.alive && u.faction === 'enemy' && !u.isSummon).length;
    if (aAlive - eAlive >= 2) winner = 'ally';
    else if (eAlive - aAlive >= 2) winner = 'enemy';
    else winner = 'draw';
  }
  return { winner, cycles: session.cycleNum };
}

if (!isMainThread) {
  const { tasks, floor } = workerData;
  const results = tasks.map(t => {
    const r = runArenaMatch(t.bpA, t.bpB, t.mapId, floor);
    return { key: t.key, side: t.side, mapId: t.mapId, winner: r.winner, cycles: r.cycles };
  });
  parentPort.postMessage(results);
} else {
  const args = process.argv.slice(2);
  const floorIdx = args.indexOf('--floor');
  const floor = floorIdx >= 0 ? Number(args[floorIdx + 1]) || 2 : 2;
  const workers = Math.min(4, Math.max(2, os.cpus().length - 1));
  const t0 = Date.now();

  const arenaJsonPath = path.join(DATA_DIR, 'arena', `arena_top16_f${floor}.json`);
  if (!fs.existsSync(arenaJsonPath)) {
    throw new Error(`Missing ${arenaJsonPath}; run rl_arena_pvp_pipeline.mjs first.`);
  }
  const existingJson = JSON.parse(fs.readFileSync(arenaJsonPath, 'utf8'));
  const baseSquads = (existingJson.squads || []).filter(s => !s.is_specialist);
  const benchmarks = baseSquads.map(sq => decodedToBlueprint(decodeAndValidateShareCode(sq.share_code), sq.id));
  console.log(`Loaded ${benchmarks.length} all-rounder benchmarks from ${arenaJsonPath}`);

  async function runBatch(tasks) {
    if (tasks.length === 0) return [];
    const chunks = Array.from({ length: workers }, () => []);
    tasks.forEach((t, i) => chunks[i % workers].push(t));
    const promises = chunks.filter(c => c.length > 0).map(chunk => new Promise((resolve, reject) => {
      const w = new Worker(__filename, { workerData: { tasks: chunk, floor } });
      w.on('message', resolve);
      w.on('error', reject);
      w.on('exit', code => { if (code !== 0) reject(new Error(`Worker exit ${code}`)); });
    }));
    return (await Promise.all(promises)).flat();
  }

  const POP_SIZE = 20;
  const GENS = 10;
  const specialists = [];
  let totalMatches = 0;

  for (const mapMeta of ARENA_MAPS) {
    const mid = mapMeta.id;
    let pop = [];
    // Seed 6 from top benchmarks + 10 fresh random squads so evolution explores both refinements & novel builds
    for (let i = 0; i < 6 && i < benchmarks.length; i++) {
      pop.push(mutateBlueprint(benchmarks[i], `sp_${mid}_g0_${i}`, floor));
    }
    while (pop.length < POP_SIZE) {
      pop.push(createRandomBlueprint(`sp_${mid}_g0_${pop.length}`, floor));
    }

    for (let g = 0; g < GENS; g++) {
      const tasks = [];
      for (const cand of pop) {
        // Test against 8 random benchmarks (4 left, 4 right) strictly on this home map
        const oppIdx = [...Array(benchmarks.length).keys()].sort(() => Math.random() - 0.5).slice(0, Math.min(8, benchmarks.length));
        oppIdx.forEach((oi, k) => {
          const isLeft = k < Math.floor(oppIdx.length / 2);
          tasks.push({
            key: cand.id,
            side: isLeft ? 'left' : 'right',
            mapId: mid,
            bpA: isLeft ? cand : benchmarks[oi],
            bpB: isLeft ? benchmarks[oi] : cand,
          });
        });
      }
      const res = await runBatch(tasks);
      totalMatches += res.length;
      const scores = new Map();
      for (const r of res) {
        if (!scores.has(r.key)) scores.set(r.key, { pts: 0, n: 0 });
        const s = scores.get(r.key);
        const won = (r.side === 'left' && r.winner === 'ally') || (r.side === 'right' && r.winner === 'enemy');
        s.pts += won ? 1 : (r.winner === 'draw' ? 0.5 : 0);
        s.n++;
      }
      pop.forEach(c => {
        const s = scores.get(c.id) || { pts: 0, n: 1 };
        c.fitness = s.pts / s.n;
      });
      pop.sort((a, b) => b.fitness - a.fitness);

      if (g < GENS - 1) {
        const elites = pop.slice(0, 5);
        const nextPop = [...elites];
        while (nextPop.length < POP_SIZE - 2) {
          nextPop.push(mutateBlueprint(pick(elites), `sp_${mid}_g${g + 1}_${nextPop.length}`, floor));
        }
        while (nextPop.length < POP_SIZE) {
          nextPop.push(createRandomBlueprint(`sp_${mid}_g${g + 1}_${nextPop.length}`, floor));
        }
        pop = nextPop;
      }
    }

    // Final Gauntlet: Top 4 finalists play 2 full bidirectional rounds (40 matches vs all 10 benchmarks) on home map
    const finalists = pop.slice(0, 4);
    const fTasks = [];
    for (const f of finalists) {
      for (let rep = 0; rep < 2; rep++) {
        for (const bm of benchmarks) {
          fTasks.push({ key: f.id, side: 'left', mapId: mid, bpA: f, bpB: bm });
          fTasks.push({ key: f.id, side: 'right', mapId: mid, bpA: bm, bpB: f });
        }
      }
    }
    const fRes = await runBatch(fTasks);
    totalMatches += fRes.length;
    const fStats = new Map();
    for (const r of fRes) {
      if (!fStats.has(r.key)) fStats.set(r.key, { pts: 0, wins: 0, draws: 0, n: 0, cycles: 0 });
      const s = fStats.get(r.key);
      const won = (r.side === 'left' && r.winner === 'ally') || (r.side === 'right' && r.winner === 'enemy');
      if (won) { s.wins++; s.pts += 1; }
      else if (r.winner === 'draw') { s.draws++; s.pts += 0.5; }
      s.cycles += r.cycles;
      s.n++;
    }
    finalists.sort((a, b) => (fStats.get(b.id).pts / fStats.get(b.id).n) - (fStats.get(a.id).pts / fStats.get(a.id).n));
    const champ = finalists[0];
    const cs = fStats.get(champ.id);

    // Away-map check: test champ on the other 4 maps (4 benchmarks x 4 maps = 16 matches) to measure Home-Turf Edge
    const otherMaps = ARENA_MAPS.filter(m => m.id !== mid);
    const awayTasks = [];
    for (const om of otherMaps) {
      for (let i = 0; i < 4 && i < benchmarks.length; i++) {
        const isLeft = i % 2 === 0;
        awayTasks.push({
          key: om.id, side: isLeft ? 'left' : 'right', mapId: om.id,
          bpA: isLeft ? champ : benchmarks[i * 3 % benchmarks.length],
          bpB: isLeft ? benchmarks[i * 3 % benchmarks.length] : champ,
        });
      }
    }
    const awayRes = await runBatch(awayTasks);
    totalMatches += awayRes.length;
    let awayPts = 0;
    const mapWr = { [mid]: Number(((cs.pts / cs.n) * 100).toFixed(1)) };
    for (const om of otherMaps) {
      const sub = awayRes.filter(r => r.mapId === om.id);
      const pts = sub.reduce((acc, r) => {
        const won = (r.side === 'left' && r.winner === 'ally') || (r.side === 'right' && r.winner === 'enemy');
        return acc + (won ? 1 : (r.winner === 'draw' ? 0.5 : 0));
      }, 0);
      awayPts += pts;
      mapWr[om.id] = Number(((pts / Math.max(1, sub.length)) * 100).toFixed(1));
    }
    const awayRate = awayPts / Math.max(1, awayRes.length);

    const sharePayload = {
      floor,
      name: mapMeta.defaultTitle,
      policy: champ.policy,
      tempo: champ.tempo,
      gearTier: floor,
      members: champ.members.map((m, idx) => ({
        name: m.role + (idx + 1),
        role: m.role,
        weaponType: m.wt,
        subtypeId: m.subId,
        armorClass: m.ac,
        behaviorMode: m.bm,
        stats: m.baseStats,
        personalities: m.personalities,
        keystones: m.keystones,
        skillIds: m.skillIds,
        skillBranches: m.skillBranches || {},
      })),
    };
    assertPlayerLegality({ id: `arena_spec_f${floor}_${mid}`, ...sharePayload }, floor);
    const shareCode = encodeArenaShareCode(sharePayload);
    decodeAndValidateShareCode(shareCode); // strict self-verification

    specialists.push({
      id: `arena_spec_f${floor}_${mid}`,
      guildName: '',
      is_specialist: true,
      specialist_map_id: mid,
      specialist_map_name: mapDb[mid].name,
      specialist_badge: mapMeta.badge,
      archetype: '主場專精',
      policy: champ.policy,
      tempo: champ.tempo,
      squadPolicy: champ.policy,
      squadTempo: champ.tempo,
      roles: champ.members.map(m => m.role),
      score_rate: Number(((cs.pts / cs.n) * 100).toFixed(1)),
      win_rate: Number(((cs.wins / cs.n) * 100).toFixed(1)),
      draw_rate: Number(((cs.draws / cs.n) * 100).toFixed(1)),
      away_score_rate: Number((awayRate * 100).toFixed(1)),
      avg_cycles: Number((cs.cycles / cs.n).toFixed(1)),
      best_map_id: mid,
      best_map_name: mapDb[mid].name,
      map_winrates: mapWr,
      share_code: shareCode,
    });
    console.log(`[${mapDb[mid].name}] Specialist crowned: ${champ.members.map(m => m.role).join('/')} | Home=${((cs.pts / cs.n) * 100).toFixed(1)}% vs Away=${(awayRate * 100).toFixed(1)}%`);
  }

  // Merge 10 all-rounders + 5 specialists = 15 squads (Fail-Fast legality assertion)
  if (baseSquads.length !== 10 || specialists.length !== 5) {
    throw new Error(`合併筆數異常：綜合強隊=${baseSquads.length}（須 10）、主場專精=${specialists.length}（須 5）`);
  }
  const mergedSquads = [...baseSquads, ...specialists];
  for (const sq of mergedSquads) {
    const dec = decodeAndValidateShareCode(sq.share_code);
    assertPlayerLegality({ ...dec, id: sq.id }, floor);
  }
  const mergedJson = {
    ...existingJson,
    generated_at: new Date().toISOString(),
    total_squads: mergedSquads.length,
    all_rounder_count: baseSquads.length,
    specialist_count: specialists.length,
    squads: mergedSquads,
  };
  fs.writeFileSync(arenaJsonPath, JSON.stringify(mergedJson, null, 2), 'utf8');

  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
  const md = [
    `# 《界門裂隙》第 ${floor} 層競技場 5 圖主場專精演化報告（v0.9.13）`,
    `- **執行耗時**：${elapsedSec} 秒（${workers} 核心平行，0-Token，總計 **${totalMatches.toLocaleString()} 場** 演練）`,
    `- **對撞標竿**：以現行 **10 支 5 圖綜合強隊** 作為全體假想敵，單圖演化 10 代後由 Top 4 打滿 40 場雙向決選`,
    `- **合併輸出**：\`web/data/arena/arena_top16_f${floor}.json\`（現為 **${baseSquads.length} 綜合 ＋ ${specialists.length} 主場專精 ＝ ${mergedJson.total_squads} 隊**，全數通過防篡改 \`share_code\` 校驗）\n`,
    `## 一、5 座賽場主場專精霸主總覽`,
    `| 賽場主場 | 陣容組成（5 武器） | 方針／節奏 | 主場得分率 (40場) | 純勝率 | 平手率 | 客場得分率 | 主場紅利差 | 均輪 |`,
    `|---|---|---|---:|---:|---:|---:|---:|---:|`,
  ];
  for (const sp of specialists) {
    const edge = sp.score_rate - sp.away_score_rate;
    const edgeStr = `${edge >= 0 ? '+' : ''}${edge.toFixed(1)}%`;
    md.push(`| **${sp.specialist_map_name}** | ${sp.roles.join('/')} | ${sp.policy}/${sp.tempo} | **${sp.score_rate}%** | ${sp.win_rate}% | ${sp.draw_rate}% | ${sp.away_score_rate}% | ${edgeStr} | ${sp.avg_cycles} |`);
  }
  const reportPath = path.join(LOG_DIR, `RL_競技場5圖專精報告_f${floor}.md`);
  fs.writeFileSync(reportPath, md.join('\n') + '\n', 'utf8');
  console.log(`SPECIALISTS_DONE | total_squads=${mergedJson.total_squads} | report=${reportPath} | elapsed=${elapsedSec}s`);
}
