/**
 * Fast 5-Map Round-Robin Benchmark for the 21 Arena Squads (16 All-Rounders + 5 Specialists)
 * Evaluates post-fix strength of squads carrying 【火力警告 (sk_421_2)】 & 【一方通行 (sk_408_4)】
 * and identifies any newly rising top squads.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { SKILL_LIBRARY, loadAll90Skills } from '../web/js/skills_talents.js';
import { PERSONALITIES, buildBehaviorPresetGambits, refreshHeroStats } from '../web/js/formulas.js';
import { forgeEquipment, makeStarterEquipment } from '../web/js/forge_engine.js';
import { decodeAndValidateShareCode } from '../web/js/arena_share.js';
import { BattleSession } from '../web/js/combat_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'web', 'data');

const rawSkills = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'skills', 'all_90_skills.json'), 'utf8'));
loadAll90Skills(Array.isArray(rawSkills) ? rawSkills : rawSkills.skills);

const ARENA_MAPS = [
  'map_campfire_rest',
  'map_arena_twin_hills',
  'map_arena_pillar_ruins',
  'map_arena_shallow_bridges',
  'map_arena_central_citadel',
];
const mapDb = Object.fromEntries(
  ARENA_MAPS.map(mid => [mid, JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', `${mid}.json`), 'utf8'))])
);

function getSpawns(bp, mapJson, isLeft) {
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

function instantiate(bp, faction, mapJson) {
  const isLeft = faction === 'ally';
  const spawns = getSpawns(bp, mapJson, isLeft);
  return bp.members.map((m, i) => {
    const eq = makeStarterEquipment(m.wt, m.ac);
    if (m.gearTier >= 1) {
      eq.weapon = forgeEquipment({ slot: 'weapon', tier: m.gearTier, weaponType: m.wt, subtypeId: m.subId });
      eq.armor = forgeEquipment({ slot: 'armor', tier: m.gearTier, armorClass: m.ac });
      eq.helmet = forgeEquipment({ slot: 'helmet', tier: m.gearTier, armorClass: m.ac });
      eq.boots = forgeEquipment({ slot: 'boots', tier: m.gearTier, armorClass: m.ac });
      eq.accessory = forgeEquipment({ slot: 'accessory', tier: m.gearTier });
    }
    const skills = m.skillIds.map(sid => SKILL_LIBRARY.find(s => s.id === sid)).filter(Boolean).map(s => {
      const c = { ...s };
      if (m.wt === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
      return c;
    });
    const persObjs = m.personalities.map(n => PERSONALITIES.find(p => p.name === n)).filter(Boolean);
    const h = {
      id: `${faction}_${bp.id}_${i}`, name: `${m.role}${i}`, faction,
      weaponType: m.wt, armorClass: m.ac, baseStats: { ...m.baseStats }, equipment: eq,
      personalities: persObjs, keystones: [...(m.keystones || [])], skillBranches: m.skillBranches || {},
      behaviorMode: m.bm, idleAction: (m.wt === 'shield_sword' || m.wt === 'polearm') ? 'guard' : 'basic_attack',
      skills, gambits: buildBehaviorPresetGambits(skills, m.bm),
    };
    refreshHeroStats(h, false);
    const [col, row] = spawns[i];
    return {
      ...h, col, row, coord: offsetToCube(col, row), facing: isLeft ? 0 : 3,
      hp: h.derived.max_hp, maxHp: h.derived.max_hp, curMp: h.derived.max_mp, maxMp: h.derived.max_mp,
      movePoints: h.derived.move_points, boss: false,
    };
  });
}

function runMatch(bpA, bpB, mapId) {
  const mapJson = mapDb[mapId];
  const session = new BattleSession(buildHexMap(mapJson), [...instantiate(bpA, 'ally', mapJson), ...instantiate(bpB, 'enemy', mapJson)], {
    floor: 2, stageLabel: `bench_${mapId}`, nodeType: 'arena',
    allySquadPolicy: bpA.policy, allySquadTempo: bpA.tempo,
    enemySquadPolicy: bpB.policy, enemySquadTempo: bpB.tempo,
  });
  let steps = 0, prevDmg = 0, noDmg = 0, prevMinD = 99, noClose = 0, lastC = 0;
  while (!session.winner && steps < 360 && session.cycleNum <= 20) {
    session.stepTurn();
    steps++;
    if (session.cycleNum > lastC) {
      lastC = session.cycleNum;
      const curDmg = session.units.reduce((s, u) => s + (u.stats?.dmgDealt || 0), 0);
      if (curDmg > prevDmg) { prevDmg = curDmg; noDmg = 0; } else noDmg++;
      const aA = session.units.filter(u => u.alive && u.faction === 'ally' && !u.isSummon);
      const eA = session.units.filter(u => u.alive && u.faction === 'enemy' && !u.isSummon);
      let md = 99;
      for (const a of aA) for (const e of eA) {
        const d = Math.max(Math.abs(a.coord.q - e.coord.q), Math.abs(a.coord.r - e.coord.r), Math.abs(a.coord.s - e.coord.s));
        if (d < md) md = d;
      }
      if (md < prevMinD) { prevMinD = md; noClose = 0; } else noClose++;
      if (session.cycleNum >= 6 && noDmg >= 3 && noClose >= 2) { session.winner = 'draw'; break; }
    }
  }
  let w = session.winner;
  if (!w) {
    const aA = session.units.filter(u => u.alive && u.faction === 'ally' && !u.isSummon).length;
    const eA = session.units.filter(u => u.alive && u.faction === 'enemy' && !u.isSummon).length;
    w = aA - eA >= 2 ? 'ally' : (eA - aA >= 2 ? 'enemy' : 'draw');
  }
  return { winner: w, cycles: session.cycleNum };
}

if (!isMainThread) {
  const { tasks } = workerData;
  parentPort.postMessage(tasks.map(t => ({ i: t.i, j: t.j, mapId: t.mapId, ...runMatch(t.bpA, t.bpB, t.mapId) })));
} else {
  const t0 = Date.now();
  const data = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'arena', 'arena_top16_f2.json'), 'utf8'));
  const squads = data.squads.map((sq, idx) => {
    const dec = decodeAndValidateShareCode(sq.share_code);
    const allSk = dec.members.flatMap(m => m.skillIds || []);
    return {
      idx,
      id: sq.id,
      label: sq.is_specialist ? `👑${sq.specialist_map_name}專精` : `${sq.archetype}#${idx + 1}`,
      comp: sq.composition || (sq.roles || []).join('/'),
      isSpec: !!sq.is_specialist,
      specMapId: sq.specialist_map_id || null,
      oldRate: sq.score_rate,
      hasFireWarn: allSk.includes('sk_421_2'),
      hasOneWay: allSk.includes('sk_408_4'),
      bp: {
        id: sq.id, policy: dec.squadPolicy, tempo: dec.squadTempo,
        members: dec.members.map(m => ({
          role: m.role || m.name, wt: m.weaponType, subId: m.subtypeId, ac: m.armorClass, bm: m.behaviorMode,
          gearTier: dec.gearTier ?? 2, baseStats: m.stats, personalities: m.personalities,
          keystones: m.keystones, skillIds: m.skillIds, skillBranches: m.skillBranches || {},
        })),
      },
    };
  });

  const tasks = [];
  for (let i = 0; i < squads.length; i++) {
    for (let j = i + 1; j < squads.length; j++) {
      ARENA_MAPS.forEach((mid, mIdx) => {
        const swap = (i + j + mIdx) % 2 === 1;
        tasks.push({
          i: swap ? j : i,
          j: swap ? i : j,
          mapId: mid,
          bpA: swap ? squads[j].bp : squads[i].bp,
          bpB: swap ? squads[i].bp : squads[j].bp,
        });
      });
    }
  }

  const workers = Math.min(4, Math.max(2, os.cpus().length - 1));
  const chunks = Array.from({ length: workers }, () => []);
  tasks.forEach((t, k) => chunks[k % workers].push(t));
  const res = (await Promise.all(chunks.filter(c => c.length).map(chunk => new Promise((resolve, reject) => {
    const w = new Worker(__filename, { workerData: { tasks: chunk } });
    w.on('message', resolve);
    w.on('error', reject);
  })))).flat();

  const stats = squads.map(() => ({ pts: 0, wins: 0, draws: 0, n: 0, homePts: 0, homeN: 0 }));
  for (const r of res) {
    const sa = stats[r.i], sb = stats[r.j];
    sa.n++; sb.n++;
    if (r.winner === 'ally') { sa.pts += 1; sa.wins++; }
    else if (r.winner === 'enemy') { sb.pts += 1; sb.wins++; }
    else { sa.pts += 0.5; sa.draws++; sb.pts += 0.5; sb.draws++; }
    if (squads[r.i].specMapId === r.mapId) { sa.homeN++; sa.homePts += r.winner === 'ally' ? 1 : (r.winner === 'draw' ? 0.5 : 0); }
    if (squads[r.j].specMapId === r.mapId) { sb.homeN++; sb.homePts += r.winner === 'enemy' ? 1 : (r.winner === 'draw' ? 0.5 : 0); }
  }

  const ranked = squads.map((s, k) => ({
    ...s,
    newRate: Number(((stats[k].pts / stats[k].n) * 100).toFixed(1)),
    winRate: Number(((stats[k].wins / stats[k].n) * 100).toFixed(1)),
    drawRate: Number(((stats[k].draws / stats[k].n) * 100).toFixed(1)),
    homeRate: stats[k].homeN ? Number(((stats[k].homePts / stats[k].homeN) * 100).toFixed(1)) : null,
  })).sort((a, b) => b.newRate - a.newRate);

  console.log(`BENCH_21_DONE | matches=${res.length} | elapsed=${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log('\n=== 21 隊最新 5 圖交叉排行（修復火力警告 & 一方通行後） ===');
  ranked.forEach((r, idx) => {
    const tags = [r.hasFireWarn ? '🎯火力警告' : '', r.hasOneWay ? '🌍一方通行' : ''].filter(Boolean).join('+');
    const homeTxt = r.homeRate != null ? ` | 主場=${r.homeRate}%` : '';
    console.log(`#${String(idx + 1).padStart(2, ' ')} | ${r.label.padEnd(14, ' ')} | ${r.comp} | 新5圖=${r.newRate}% (舊=${r.oldRate}%${homeTxt}) | ${tags || '無'}`);
  });

  const avgOf = pred => {
    const sub = ranked.filter(pred);
    return sub.length ? (sub.reduce((a, x) => a + x.newRate, 0) / sub.length).toFixed(1) : '-';
  };
  console.log('\n=== 技能分組平均 5 圖得分率 ===');
  console.log(`帶【火力警告】(${ranked.filter(r => r.hasFireWarn).length}隊): ${avgOf(r => r.hasFireWarn)}%`);
  console.log(`帶【一方通行】(${ranked.filter(r => r.hasOneWay).length}隊): ${avgOf(r => r.hasOneWay)}%`);
  console.log(`兩招皆帶 (${ranked.filter(r => r.hasFireWarn && r.hasOneWay).length}隊): ${avgOf(r => r.hasFireWarn && r.hasOneWay)}%`);
  console.log(`兩招皆無 (${ranked.filter(r => !r.hasFireWarn && !r.hasOneWay).length}隊): ${avgOf(r => !r.hasFireWarn && !r.hasOneWay)}%`);
}
