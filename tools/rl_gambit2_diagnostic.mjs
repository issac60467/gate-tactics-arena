/**
 * Gambit 2.0 + v2.0 RL Diagnostic Tournament
 * Compares Gambit 2.0 evolved squads against baseline squads, records per-feature win rates,
 * FIFO AP waste, empty turns, stagger/dispel/purify rates, and detects AI execution bottlenecks.
 */
import fs from 'node:fs';
import {
  STAT_KEYS, MOVE_PREF_OPTIONS, SQUAD_POLICIES, SQUAD_POLICY2_OPTIONS,
  SURVIVAL_DISCIPLINES, IDLE_ACTIONS,
  generateTavernHero, refreshHeroStats, getDefaultUnitTactics,
  getSkillAwareGambitPools, buildBehaviorPresetGambits,
} from '../web/js/formulas.js';
import { loadAll90Skills, UNIVERSAL_422_MODULES, getEligibleUniversalModules } from '../web/js/skills_talents.js';
import { forgeEquipment } from '../web/js/forge_engine.js';
import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { BattleSession } from '../web/js/combat_engine.js';

const skData = JSON.parse(fs.readFileSync('web/data/skills/all_90_skills.json', 'utf8'));
loadAll90Skills(skData.skills);

const mapFiles = [
  'web/data/maps/map_campfire_rest.json',
  'web/data/maps/map_arena_central_citadel.json',
  'web/data/maps/map_arena_pillar_ruins.json',
  'web/data/maps/map_arena_shallow_bridges.json',
  'web/data/maps/map_arena_twin_hills.json',
];
const maps = mapFiles.map(f => ({ name: f.split('/').pop(), hmap: buildHexMap(JSON.parse(fs.readFileSync(f, 'utf8'))) }));

const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const clone = x => JSON.parse(JSON.stringify(x));

function makeHero(id, enableG2 = true) {
  const h = generateTavernHero(id, new Set(), 7);
  // Equip T2 gear matching weapon/armor
  const wt = h.appearance.weaponType;
  const ac = h.appearance.armorType;
  h.equipment.weapon = forgeEquipment({ slot: 'weapon', tier: 2, weaponType: wt });
  h.equipment.armor = forgeEquipment({ slot: 'armor', tier: 2, armorClass: ac });
  // Give 35 free points to simulate F2 (180 total)
  const sorted = [...STAT_KEYS].sort((a, b) => h.baseStats[b] - h.baseStats[a]);
  for (let i = 0; i < 35; i++) {
    const k = i % 3 === 2 ? sorted[1] : sorted[0];
    if (h.baseStats[k] + (h.evStats[k] || 0) < (h.statCaps[k] || 100)) h.evStats[k] = (h.evStats[k] || 0) + 1;
  }
  // Occasionally attach 1 universal 422 module to first skill
  for (const sk of h.skills) {
    const uni = getEligibleUniversalModules(sk);
    if (uni.length > 0 && Math.random() < 0.35) {
      h.skillBranches[sk.id] = [pick(uni).id];
    }
  }
  refreshHeroStats(h, true);
  h.gambits = buildBehaviorPresetGambits(h.skills, h.behaviorMode);
  if (enableG2) {
    h.movePrefs = {
      line: pick(MOVE_PREF_OPTIONS.line).id,
      terrain: pick(MOVE_PREF_OPTIONS.terrain).id,
      range: pick(MOVE_PREF_OPTIONS.range).id,
      hold: pick(MOVE_PREF_OPTIONS.hold).id,
    };
    h.survivalDiscipline = pick(SURVIVAL_DISCIPLINES).id;
    h.idleAction = pick(IDLE_ACTIONS).id;
    // Mutate gambit rules with Gambit 2.0 features
    let hasUlt = false;
    for (const r of h.gambits) {
      const sk = h.skills.find(s => s.id === r.skillId);
      const { condPool, tgtPool } = getSkillAwareGambitPools(sk);
      if (Math.random() < 0.45 && condPool.length > 0) r.condition = pick(condPool.slice(0, Math.min(8, condPool.length))).id;
      if (Math.random() < 0.45 && tgtPool.length > 0) r.target = pick(tgtPool.slice(0, Math.min(8, tgtPool.length))).id;
      if (Math.random() < 0.30 && condPool.length > 1) {
        r.condLogic = Math.random() < 0.5 ? 'and' : 'or';
        r.condition2 = pick(condPool.filter(c => c.id !== 'always')).id;
      }
      if (Math.random() < 0.35 && tgtPool.length > 1 && r.target !== 'self') {
        r.target2 = pick(tgtPool).id;
      }
      if (!hasUlt && (sk?.ap || 1) >= 2 && Math.random() < 0.45) {
        r.isUltimate = true;
        hasUlt = true;
      }
    }
  }
  return h;
}

function makeSquad(id, enableG2 = true) {
  const members = [];
  for (let i = 0; i < 5; i++) members.push(makeHero(`${id}_m${i}`, enableG2));
  return {
    id,
    enableG2,
    policy: pick(SQUAD_POLICIES).id,
    policy2: enableG2 ? pick(SQUAD_POLICY2_OPTIONS).id : 'none',
    tempo: 'steady',
    members,
    wins: 0,
    games: 0,
  };
}

function mutateSquad(parent, newId) {
  const child = clone(parent);
  child.id = newId;
  child.wins = 0;
  child.games = 0;
  if (Math.random() < 0.30) child.policy = pick(SQUAD_POLICIES).id;
  if (Math.random() < 0.30) child.policy2 = pick(SQUAD_POLICY2_OPTIONS).id;
  const m = pick(child.members);
  if (Math.random() < 0.55) {
    const k = pick(['line', 'terrain', 'range', 'hold']);
    m.movePrefs[k] = pick(MOVE_PREF_OPTIONS[k]).id;
  }
  if (Math.random() < 0.30) m.idleAction = pick(IDLE_ACTIONS).id;
  if (Math.random() < 0.30) m.survivalDiscipline = pick(SURVIVAL_DISCIPLINES).id;
  if (m.gambits.length > 0 && Math.random() < 0.70) {
    const ri = Math.floor(Math.random() * m.gambits.length);
    const r = m.gambits[ri];
    const sk = m.skills.find(s => s.id === r.skillId);
    const { condPool, tgtPool } = getSkillAwareGambitPools(sk);
    const act = Math.random();
    if (act < 0.25 && condPool.length) r.condition = pick(condPool).id;
    else if (act < 0.45 && tgtPool.length) r.target = pick(tgtPool).id;
    else if (act < 0.65 && condPool.length > 1) {
      if (r.condition2) { delete r.condition2; delete r.condLogic; }
      else { r.condLogic = Math.random() < 0.5 ? 'and' : 'or'; r.condition2 = pick(condPool.filter(c => c.id !== 'always')).id; }
    } else if (act < 0.85 && tgtPool.length > 1 && r.target !== 'self') {
      if (r.target2) delete r.target2;
      else r.target2 = pick(tgtPool).id;
    } else {
      m.gambits.forEach((g, gi) => { g.isUltimate = (gi === ri) ? !g.isUltimate : false; });
    }
  }
  return child;
}

function runBattle(sqA, sqB, seed) {
  const mObj = maps[seed % maps.length];
  const units = [];
  sqA.members.forEach((h, i) => {
    units.push({ ...clone(h), faction: 'ally', col: 2, row: 3 + i, coord: offsetToCube(2, 3 + i), facing: 0 });
  });
  sqB.members.forEach((h, i) => {
    units.push({ ...clone(h), faction: 'enemy', col: 10, row: 3 + i, coord: offsetToCube(10, 3 + i), facing: 3 });
  });
  const bs = new BattleSession(mObj.hmap, units, {
    seed, floor: 2, nodeType: 'arena',
    allySquadPolicy: sqA.policy, allySquadPolicy2: sqA.policy2, allySquadTempo: sqA.tempo,
    enemySquadPolicy: sqB.policy, enemySquadPolicy2: sqB.policy2, enemySquadTempo: sqB.tempo,
  });
  let steps = 0;
  while (!bs.winner && steps < 450) { bs.stepTurn(); steps++; }
  return { winner: bs.winner || 'draw', cycle: bs.cycleNum, stats: bs.gambitStats, units: bs.units, logs: bs.logs || [] };
}

// Track feature win rates
const feat = {};
const recFeat = (group, key, won) => {
  const k = `${group}:${key}`;
  if (!feat[k]) feat[k] = { w: 0, n: 0 };
  feat[k].n++;
  if (won) feat[k].w++;
};

const agg = {
  battles: 0, draws: 0, totalCycles: 0,
  apExpired: 0, spExpired: 0, ultBlocks: 0, cond2Eval: 0, tgt2Fb: 0,
  emptyTurns: 0, totalTurns: 0, staggers: 0, dispels: 0, purifies: 0,
  skillCasts: 0, basicCasts: 0, spamCases: {},
  castsByCond: {}, worstEmpty: null,
};

// 1. Evolve 24 Gambit 2.0 squads for 6 generations (round-robin subsets)
let pop = Array.from({ length: 24 }, (_, i) => makeSquad(`g0_${i}`, true));
let seed = 1000;
for (let gen = 0; gen < 6; gen++) {
  for (const s of pop) { s.wins = 0; s.games = 0; }
  for (let i = 0; i < pop.length; i++) {
    for (let k = 1; k <= 4; k++) {
      const j = (i + k + gen) % pop.length;
      const res = runBattle(pop[i], pop[j], seed++);
      pop[i].games++; pop[j].games++;
      const aWon = res.winner === 'ally';
      const bWon = res.winner === 'enemy';
      if (aWon) pop[i].wins++;
      else if (bWon) pop[j].wins++;
      else agg.draws++;

      agg.battles++; agg.totalCycles += res.cycle;
      const st = res.stats;
      agg.apExpired += st.apExpiredTotal; agg.spExpired += st.specialApExpiredTotal;
      agg.ultBlocks += st.ultReserveBlocks; agg.cond2Eval += st.cond2Evaluated;
      agg.tgt2Fb += st.tgt2Fallbacks; agg.emptyTurns += st.emptyTurns;
      agg.totalTurns += st.totalTurns; agg.staggers += st.staggers;
      agg.dispels += st.dispels; agg.purifies += st.purifies;
      agg.skillCasts += st.skillCasts; agg.basicCasts += st.basicCasts;
      for (const [ck, cv] of Object.entries(st.castsByCond)) agg.castsByCond[ck] = (agg.castsByCond[ck] || 0) + cv;
      for (const u of res.units) {
        if (u.isSummon) continue;
        for (const [sn, sc] of Object.entries(u.stats?.skillsUsed || {})) {
          if (sc >= 8) agg.spamCases[sn] = (agg.spamCases[sn] || 0) + 1;
        }
      }
      if (st.totalTurns > 0) {
        const er = st.emptyTurns / st.totalTurns;
        if (!agg.worstEmpty || er > agg.worstEmpty.er) agg.worstEmpty = { er, seed: seed - 1, empty: st.emptyTurns, tot: st.totalTurns, apExp: st.apExpiredTotal, ultB: st.ultReserveBlocks };
      }

      if (aWon || bWon) {
        for (const [sq, won] of [[pop[i], aWon], [pop[j], bWon]]) {
          recFeat('policy', sq.policy, won);
          recFeat('policy2', sq.policy2, won);
          for (const m of sq.members) {
            recFeat('line', m.movePrefs.line, won);
            recFeat('terrain', m.movePrefs.terrain, won);
            recFeat('range', m.movePrefs.range, won);
            recFeat('hold', m.movePrefs.hold, won);
            recFeat('idle', m.idleAction, won);
            recFeat('disc', m.survivalDiscipline, won);
            recFeat('weapon', m.appearance.weaponType, won);
            recFeat('armor', m.appearance.armorType, won);
            recFeat('hasUlt', m.gambits.some(g => g.isUltimate) ? 'yes' : 'no', won);
            recFeat('hasCond2', m.gambits.some(g => g.condition2) ? 'yes' : 'no', won);
            recFeat('hasTgt2', m.gambits.some(g => g.target2) ? 'yes' : 'no', won);
          }
        }
      }
    }
  }
  pop.sort((a, b) => (b.wins / Math.max(1, b.games)) - (a.wins / Math.max(1, a.games)));
  const elites = pop.slice(0, 8);
  const next = [...elites];
  let ci = 0;
  while (next.length < 24) {
    next.push(mutateSquad(elites[ci % elites.length], `g${gen + 1}_${ci}`));
    ci++;
  }
  pop = next;
}

// 2. Benchmark top 8 evolved Gambit 2.0 squads vs 8 baseline default squads (64 battles)
const baselines = Array.from({ length: 8 }, (_, i) => makeSquad(`base_${i}`, false));
let g2Wins = 0, baseWins = 0, vsDraws = 0;
for (let i = 0; i < 8; i++) {
  for (let j = 0; j < 8; j++) {
    const r = runBattle(pop[i], baselines[j], 9000 + i * 10 + j);
    if (r.winner === 'ally') g2Wins++;
    else if (r.winner === 'enemy') baseWins++;
    else vsDraws++;
  }
}

const fmtGroup = (g) => Object.entries(feat)
  .filter(([k]) => k.startsWith(g + ':'))
  .map(([k, v]) => ({ k: k.split(':')[1], wr: (v.w / v.n * 100).toFixed(1), n: v.n }))
  .sort((a, b) => Number(b.wr) - Number(a.wr));

console.log('=== GAMBIT 2.0 RL DIAGNOSTIC ===');
console.log('Co-evo battles:', agg.battles, 'draws:', agg.draws, 'avgCycle:', (agg.totalCycles / agg.battles).toFixed(1));
console.log('Top 8 Gambit2 vs 8 Baseline:', { g2Wins, baseWins, vsDraws, g2WR: (g2Wins / 64 * 100).toFixed(1) + '%' });
console.log('Per-battle averages:', {
  apExpired: (agg.apExpired / agg.battles).toFixed(2),
  ultReserveBlocks: (agg.ultBlocks / agg.battles).toFixed(2),
  cond2Evaluated: (agg.cond2Eval / agg.battles).toFixed(2),
  tgt2Fallbacks: (agg.tgt2Fb / agg.battles).toFixed(2),
  emptyTurnPct: (agg.emptyTurns / Math.max(1, agg.totalTurns) * 100).toFixed(1) + '%',
  staggers: (agg.staggers / agg.battles).toFixed(2),
  dispels: (agg.dispels / agg.battles).toFixed(2),
  purifies: (agg.purifies / agg.battles).toFixed(2),
  skillCasts: (agg.skillCasts / agg.battles).toFixed(1),
  basicCasts: (agg.basicCasts / agg.battles).toFixed(1),
});
console.log('Worst empty-turn battle:', agg.worstEmpty);
console.log('Spam cases (>=8 casts/unit/battle):', Object.entries(agg.spamCases).sort((a, b) => b[1] - a[1]).slice(0, 8));
console.log('Top cast conditions:', Object.entries(agg.castsByCond).sort((a, b) => b[1] - a[1]).slice(0, 12));
for (const g of ['policy', 'policy2', 'line', 'terrain', 'range', 'hold', 'idle', 'disc', 'hasUlt', 'hasCond2', 'hasTgt2', 'weapon', 'armor']) {
  console.log(`WR[${g}]:`, fmtGroup(g).map(x => `${x.k}=${x.wr}%(${x.n})`).join(', '));
}
