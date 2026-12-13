/**
 * Gate Tactics Arena — Multi-Core 0-Token Local Evolutionary RL Trainer (Node.js worker_threads)
 * Automatically evolves 5-hero squad builds, weapon/armor loadouts, legal skills, Gambits,
 * squad policies, squad tempos, survival disciplines, idle actions, and 6 tactic flags
 * across ~5,000+ real battles using the exact production combat engine!
 *
 * Usage: node tools/evo_rl_trainer.mjs [--pop 32] [--gens 25] [--eval 6] [--verify 100]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { SKILL_LIBRARY, CORE_KEYSTONES, loadAll90Skills } from '../web/js/skills_talents.js';
import {
  buildBehaviorPresetGambits,
  computeCombatStats,
  getDefaultUnitTactics,
  isSkillUsableWithWeapon,
  meetsSkillReq,
} from '../web/js/formulas.js';
import { makeStarterEquipment } from '../web/js/forge_engine.js';
import { BattleSession } from '../web/js/combat_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'web', 'data');

// Load production data in both main thread and workers
const rawSkills = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'skills', 'all_90_skills.json'), 'utf8'));
loadAll90Skills(Array.isArray(rawSkills) ? rawSkills : rawSkills.skills);

const rawMonsters = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'monsters', 'area1_floor1.json'), 'utf8'));
const monsterDb = Object.fromEntries(rawMonsters.monsters.map(m => [m.id, m]));

const mapDb = {};
for (const fn of ['f1_02_twin_trails.json', 'f1_03_creek_hill.json', 'f1_boss_oathwood_den.json']) {
  mapDb[fn.replace('.json', '')] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor1', fn), 'utf8'));
}

const POLICIES = ['focus_fighter', 'focus_support', 'focus_dps', 'max_damage'];
const TEMPOS = ['push', 'steady', 'fortify'];
const MODES = ['hold_line', 'vanguard', 'flank', 'snipe', 'kite', 'support'];
const DISCS = ['reckless', 'tactical', 'cautious'];
const IDLES = ['standby', 'auto_guard', 'basic_attack'];
const FLAG_KEYS = ['dodge_lethal_zone', 'avoid_guard_and_hazards', 'bodyguard_squishy', 'priority_interrupt_break', 'prefer_backstab', 'los_courtesy_and_cover'];

// 10 realistic stat-archetype templates (strictly equal ~150 naked sum budget for fair comparison!)
const ARCHETYPES = [
  { name: '重盾坦', wt: 'shield_sword', ac: 'plate', mode: 'hold_line', stats: { STR: 22, AGI: 14, CON: 50, PER: 14, MAG: 14, CHA: 36 }, ks: 'ks_con' },
  { name: '重劍戰', wt: 'greatsword', ac: 'plate', mode: 'vanguard', stats: { STR: 50, AGI: 24, CON: 34, PER: 18, MAG: 12, CHA: 12 }, ks: 'ks_str' },
  { name: '長槍兵', wt: 'polearm', ac: 'plate', mode: 'vanguard', stats: { STR: 48, AGI: 28, CON: 32, PER: 18, MAG: 12, CHA: 12 }, ks: 'ks_str' },
  { name: '雙匕刺', wt: 'dagger', ac: 'leather', mode: 'flank', stats: { STR: 34, AGI: 50, CON: 16, PER: 28, MAG: 10, CHA: 12 }, ks: 'ks_agi' },
  { name: '神射手', wt: 'bow', ac: 'leather', mode: 'snipe', stats: { STR: 22, AGI: 34, CON: 16, PER: 50, MAG: 14, CHA: 14 }, ks: 'ks_per' },
  { name: '元素法', wt: 'staff', ac: 'robe', mode: 'snipe', stats: { STR: 12, AGI: 18, CON: 18, PER: 26, MAG: 52, CHA: 24 }, ks: 'ks_mag' },
  { name: '聖光補', wt: 'staff', ac: 'robe', mode: 'support', stats: { STR: 12, AGI: 16, CON: 22, PER: 18, MAG: 30, CHA: 52 }, ks: 'ks_cha' },
  { name: '召喚師', wt: 'staff', ac: 'robe', mode: 'support', stats: { STR: 12, AGI: 16, CON: 20, PER: 40, MAG: 20, CHA: 42 }, ks: null },
  { name: '魔劍士', wt: 'greatsword', ac: 'leather', mode: 'vanguard', stats: { STR: 44, AGI: 20, CON: 22, PER: 14, MAG: 38, CHA: 12 }, ks: null },
  { name: '游擊弓', wt: 'bow', ac: 'leather', mode: 'kite', stats: { STR: 18, AGI: 46, CON: 16, PER: 46, MAG: 12, CHA: 12 }, ks: 'ks_agi' },
];

const ALLY_SPAWNS = [[3, 4], [3, 8], [2, 2], [2, 6], [2, 10]];

const rand = arr => arr[Math.floor(Math.random() * arr.length)];

function getLegalSkillsFor(arch) {
  return SKILL_LIBRARY.filter(sk => isSkillUsableWithWeapon(sk, arch.wt) && meetsSkillReq(arch.stats, sk));
}

function randomHeroGene() {
  const archIdx = Math.floor(Math.random() * ARCHETYPES.length);
  const arch = ARCHETYPES[archIdx];
  const legal = getLegalSkillsFor(arch);
  const pool = [...legal].sort(() => Math.random() - 0.5);
  const picked = pool.slice(0, Math.min(3, pool.length)).map(s => s.id);
  const defTac = getDefaultUnitTactics(arch.mode);
  return {
    archIdx,
    mode: Math.random() < 0.8 ? arch.mode : rand(MODES),
    disc: Math.random() < 0.7 ? defTac.survivalDiscipline : rand(DISCS),
    idle: Math.random() < 0.7 ? defTac.idleAction : rand(IDLES),
    flags: { ...defTac.tacticFlags },
    skillIds: picked,
  };
}

function randomGenome() {
  return {
    policy: rand(POLICIES),
    tempo: rand(TEMPOS),
    heroes: Array.from({ length: 5 }, randomHeroGene),
  };
}

function cloneGenome(g) {
  return {
    policy: g.policy,
    tempo: g.tempo,
    heroes: g.heroes.map(h => ({ ...h, flags: { ...h.flags }, skillIds: [...h.skillIds] })),
  };
}

function crossover(a, b) {
  const child = cloneGenome(Math.random() < 0.5 ? a : b);
  child.policy = Math.random() < 0.5 ? a.policy : b.policy;
  child.tempo = Math.random() < 0.5 ? a.tempo : b.tempo;
  for (let i = 0; i < 5; i++) {
    if (Math.random() < 0.5) {
      child.heroes[i] = { ...b.heroes[i], flags: { ...b.heroes[i].flags }, skillIds: [...b.heroes[i].skillIds] };
    }
  }
  return child;
}

function mutate(g) {
  const c = cloneGenome(g);
  if (Math.random() < 0.20) c.policy = rand(POLICIES);
  if (Math.random() < 0.20) c.tempo = rand(TEMPOS);
  for (let i = 0; i < 5; i++) {
    const h = c.heroes[i];
    if (Math.random() < 0.14) {
      c.heroes[i] = randomHeroGene();
      continue;
    }
    if (Math.random() < 0.22) {
      // Swap 1 skill from legal pool
      const legal = getLegalSkillsFor(ARCHETYPES[h.archIdx]).filter(s => !h.skillIds.includes(s.id));
      if (legal.length > 0 && h.skillIds.length > 0) {
        h.skillIds[Math.floor(Math.random() * h.skillIds.length)] = rand(legal).id;
      }
    }
    if (Math.random() < 0.15) h.mode = rand(MODES);
    if (Math.random() < 0.15) h.disc = rand(DISCS);
    if (Math.random() < 0.15) h.idle = rand(IDLES);
    if (Math.random() < 0.18) {
      const fk = rand(FLAG_KEYS);
      h.flags[fk] = !h.flags[fk];
    }
  }
  return c;
}

function makeEnemy(mid, col, row, idx) {
  const m = monsterDb[mid];
  const derived = computeCombatStats(m.stats);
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
    maxMp: derived.max_mp,
    movePoints: derived.move_points,
    boss: !!m.is_boss,
    baseStats: { ...m.stats },
    derived,
    personalities: (m.personalities || []).map(n => ({ name: n })),
    behaviorMode: m.behavior_mode || 'vanguard',
    skills: (m.skills || []).map(s => ({ ...s })),
  };
}

const EVAL_SCENARIOS = [
  {
    name: '1-1 菁英(4怪)',
    mapId: 'f1_02_twin_trails',
    nodeType: 'elite',
    enemies: () => [
      makeEnemy('v1_knight_boar', 10, 5, 0),
      makeEnemy('elite_scissor_hand', 10, 8, 1),
      makeEnemy('v1_mage_cat', 12, 4, 2),
      makeEnemy('v1_rogue_cat_girl', 11, 10, 3),
    ],
  },
  {
    name: '1-1 誓木狂犬',
    mapId: 'f1_boss_oathwood_den',
    nodeType: 'boss',
    enemies: () => [
      makeEnemy('boss_oathwood_mad_dog', 11, 6, 0),
      makeEnemy('enemy_oathwood_pup', 10, 3, 1),
      makeEnemy('enemy_oathwood_pup', 10, 9, 2),
      makeEnemy('mon_axolotl', 12, 6, 3),
    ],
  },
  {
    name: '1-2 高壓(5怪)',
    mapId: 'f1_03_creek_hill',
    nodeType: 'elite',
    enemies: () => [
      makeEnemy('v1_knight_boar', 10, 4, 0),
      makeEnemy('elite_scissor_hand', 10, 8, 1),
      makeEnemy('v1_mage_cat', 12, 3, 2),
      makeEnemy('v1_mage_cat', 12, 9, 3),
      makeEnemy('v1_rogue_cat_girl', 11, 6, 4),
    ],
  },
];

function buildSquadFromGenome(g) {
  return g.heroes.map((hg, i) => {
    const arch = ARCHETYPES[hg.archIdx];
    const eq = makeStarterEquipment(arch.wt, arch.ac);
    const derived = computeCombatStats(arch.stats, eq);
    const skills = hg.skillIds.map(id => SKILL_LIBRARY.find(s => s.id === id)).filter(Boolean).map(s => ({ ...s }));
    const gambits = buildBehaviorPresetGambits(hg.mode, skills);
    const [col, row] = ALLY_SPAWNS[i];
    return {
      id: `a_${i}`,
      name: `${arch.name}${i + 1}`,
      faction: 'ally',
      col,
      row,
      coord: offsetToCube(col, row),
      facing: 0,
      hp: derived.max_hp,
      maxHp: derived.max_hp,
      curMp: derived.max_mp,
      maxMp: derived.max_mp,
      movePoints: derived.move_points,
      boss: false,
      baseStats: { ...arch.stats },
      evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
      derived,
      equipment: eq,
      personalities: [],
      keystones: arch.ks ? [arch.ks] : [],
      behaviorMode: hg.mode,
      survivalDiscipline: hg.disc,
      idleAction: hg.idle,
      tacticFlags: { ...hg.flags },
      skills,
      gambits,
    };
  });
}

function evaluateGenome(genome, runsPerScenario = 2) {
  let wins = 0, total = 0, survivors = 0, cycles = 0;
  const perScen = [];
  for (const sc of EVAL_SCENARIOS) {
    let sw = 0;
    for (let r = 0; r < runsPerScenario; r++) {
      const hmap = buildHexMap(mapDb[sc.mapId]);
      const allies = buildSquadFromGenome(genome);
      const enemies = sc.enemies();
      const b = new BattleSession(hmap, [...allies, ...enemies], {
        nodeType: sc.nodeType,
        allySquadPolicy: genome.policy,
        allySquadTempo: genome.tempo,
      });
      let safety = 0;
      while (!b.winner && safety++ < 220) b.stepTurn();
      total++;
      if (b.winner === 'ally') { wins++; sw++; }
      survivors += b.units.filter(u => u.faction === 'ally' && !u.isSummon && u.alive).length;
      cycles += b.cycleNum;
    }
    perScen.push((sw / runsPerScenario) * 100);
  }
  const winRate = (wins / total) * 100;
  const avgSurv = survivors / total;
  const avgCyc = cycles / total;
  const fitness = winRate + avgSurv * 8 - avgCyc * 1.5;
  return { fitness, winRate, avgSurv, avgCyc, perScen, battles: total };
}

// Worker Thread entry
if (!isMainThread) {
  const { genomes, runsPerScenario } = workerData;
  const results = genomes.map(g => evaluateGenome(g, runsPerScenario));
  parentPort.postMessage(results);
} else {
  // Main Thread Orchestrator
  const args = process.argv.slice(2);
  const getArg = (f, d) => { const i = args.indexOf(f); return i >= 0 && args[i + 1] ? Number(args[i + 1]) : d; };
  const POP_SIZE = getArg('--pop', 32);
  const GENS = getArg('--gens', 25);
  const RUNS_PER_SCEN = getArg('--eval', 2); // 2 * 3 scenarios = 6 battles/genome/gen => 32*25*6 = 4800 battles!
  const VERIFY_RUNS = getArg('--verify', 34); // 34 * 3 scenarios = ~102 battles per top-3 champion => +306 battles (~5,100 total!)
  const NUM_WORKERS = Math.max(1, Math.min(8, os.cpus().length - 1));

  function evalPopulationParallel(pop, runsPerScenario) {
    const chunkSize = Math.ceil(pop.length / NUM_WORKERS);
    const promises = [];
    for (let w = 0; w < NUM_WORKERS; w++) {
      const slice = pop.slice(w * chunkSize, (w + 1) * chunkSize);
      if (slice.length === 0) continue;
      promises.push(new Promise((resolve, reject) => {
        const worker = new Worker(__filename, { workerData: { genomes: slice, runsPerScenario } });
        worker.on('message', resolve);
        worker.on('error', reject);
      }));
    }
    return Promise.all(promises).then(chunks => chunks.flat());
  }

  const t0 = Date.now();
  let pop = Array.from({ length: POP_SIZE }, randomGenome);
  let totalBattles = 0;
  const genHistory = [];

  for (let gen = 1; gen <= GENS; gen++) {
    const scores = await evalPopulationParallel(pop, RUNS_PER_SCEN);
    totalBattles += scores.reduce((s, x) => s + x.battles, 0);
    const ranked = pop.map((g, i) => ({ g, ...scores[i] })).sort((a, b) => b.fitness - a.fitness);
    const avgWr = ranked.reduce((s, x) => s + x.winRate, 0) / ranked.length;
    genHistory.push({ gen, bestWr: ranked[0].winRate, avgWr, bestFit: ranked[0].fitness });
    if (gen === 1 || gen % 5 === 0 || gen === GENS) {
      console.log(`Gen ${String(gen).padStart(2)}/${GENS} | 最佳勝率 ${ranked[0].winRate.toFixed(1).padStart(5)}% | 族群均勝 ${avgWr.toFixed(1).padStart(5)}% | 最佳適應度 ${ranked[0].fitness.toFixed(1)}`);
    }
    if (gen < GENS) {
      const eliteCount = Math.max(4, Math.floor(POP_SIZE * 0.20));
      const nextPop = ranked.slice(0, eliteCount).map(x => cloneGenome(x.g));
      const topHalf = ranked.slice(0, Math.floor(POP_SIZE * 0.5)).map(x => x.g);
      while (nextPop.length < POP_SIZE) {
        nextPop.push(mutate(crossover(rand(topHalf), rand(topHalf))));
      }
      pop = nextPop;
    } else {
      // Final verification of Top 3 champions with ~100 battles each!
      const top3 = ranked.slice(0, 3).map(x => x.g);
      const verified = await evalPopulationParallel(top3, VERIFY_RUNS);
      totalBattles += verified.reduce((s, x) => s + x.battles, 0);

      // Meta frequency analysis across final surviving population
      const policyCnt = {}, tempoCnt = {}, archCnt = {}, skillCnt = {};
      for (const item of ranked) {
        policyCnt[item.g.policy] = (policyCnt[item.g.policy] || 0) + 1;
        tempoCnt[item.g.tempo] = (tempoCnt[item.g.tempo] || 0) + 1;
        for (const h of item.g.heroes) {
          const an = ARCHETYPES[h.archIdx].name;
          archCnt[an] = (archCnt[an] || 0) + 1;
          for (const sid of h.skillIds) {
            const sn = SKILL_LIBRARY.find(s => s.id === sid)?.name || sid;
            skillCnt[sn] = (skillCnt[sn] || 0) + 1;
          }
        }
      }
      const sortDesc = obj => Object.entries(obj).sort((a, b) => b[1] - a[1]);

      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      const lines = [];
      lines.push(`================================================================================`);
      lines.push(`《界門裂隙》0-Token 本地演化強化學習報告（多核心 ${NUM_WORKERS} 執行緒）`);
      lines.push(`總模擬場次：${totalBattles} 場｜耗時：${elapsed} 秒｜族群 ${POP_SIZE} × ${GENS} 代`);
      lines.push(`================================================================================`);
      lines.push(`\n[一、演化趨勢（第 1 代 ➔ 第 ${GENS} 代）]`);
      lines.push(`  Gen  1 ➔ 族群均勝 ${genHistory[0].avgWr.toFixed(1)}% / 最佳勝率 ${genHistory[0].bestWr.toFixed(1)}%`);
      lines.push(`  Gen ${String(GENS).padStart(2)} ➔ 族群均勝 ${genHistory[GENS - 1].avgWr.toFixed(1)}% / 最佳勝率 ${genHistory[GENS - 1].bestWr.toFixed(1)}%`);

      lines.push(`\n[二、演化前三強冠軍隊伍（各精準複驗 ${VERIFY_RUNS * 3} 場）]`);
      top3.forEach((g, idx) => {
        const v = verified[idx];
        lines.push(`  #🏆 第 ${idx + 1} 名｜方針:${g.policy} / 節奏:${g.tempo}｜綜合勝率 ${v.winRate.toFixed(1)}% (菁英 ${v.perScen[0].toFixed(0)}% / 狂犬 ${v.perScen[1].toFixed(0)}% / 1-2五怪 ${v.perScen[2].toFixed(0)}%)｜均活 ${v.avgSurv.toFixed(2)} 人｜均輪 ${v.avgCyc.toFixed(1)}`);
        for (const h of g.heroes) {
          const arch = ARCHETYPES[h.archIdx];
          const sks = h.skillIds.map(id => SKILL_LIBRARY.find(s => s.id === id)?.name || id).join('、');
          lines.push(`     • ${arch.name}(${h.mode}/${h.disc}/${h.idle})：${sks}`);
        }
      });

      lines.push(`\n[三、演化最終世代 Meta 生態分布（找出最強＆冷門）]`);
      lines.push(`  • 隊伍方針：${sortDesc(policyCnt).map(([k, v]) => `${k}(${v})`).join(' ｜ ')}`);
      lines.push(`  • 進退節奏：${sortDesc(tempoCnt).map(([k, v]) => `${k}(${v})`).join(' ｜ ')}`);
      lines.push(`  • 熱門職業：${sortDesc(archCnt).map(([k, v]) => `${k}(${v})`).join('、')}`);
      lines.push(`  • Top 12 強勢技能：${sortDesc(skillCnt).slice(0, 12).map(([k, v]) => `${k}(${v})`).join('、')}`);
      const coldArchs = ARCHETYPES.map(a => a.name).filter(n => (archCnt[n] || 0) <= 3);
      lines.push(`  • 冷門職業預警（最終代 ≤3 次）：${coldArchs.length > 0 ? coldArchs.join('、') : '無（各職業皆有登場）'}`);

      const report = lines.join('\n');
      console.log('\n' + report);
      const logDir = path.join(ROOT, 'logs');
      if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
      const outPath = path.join(logDir, 'evo_rl_report.txt');
      fs.writeFileSync(outPath, report, 'utf8');
      console.log(`\n[已存檔至] ${outPath}`);
    }
  }
}
