/**
 * Gate Tactics Arena — Multi-Core Floor 2《密林入侵帶》Difficulty & RL Validator (0-Token)
 * Part A: 4 Player Mastery Tiers × 6 Floor 2 Encounters (960 battles)
 * Part B: 18-Gen Evolutionary RL Stress Test on Floor 2 Elites & Dual Bosses (~2,400 battles)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { SKILL_LIBRARY, loadAll90Skills } from '../web/js/skills_talents.js';
import { buildBehaviorPresetGambits, computeCombatStats } from '../web/js/formulas.js';
import { forgeEquipment, makeStarterEquipment } from '../web/js/forge_engine.js';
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

const mapDb = {};
for (const fn of ['f1_02_twin_trails.json', 'f1_03_creek_hill.json', 'f1_boss_oathwood_den.json']) {
  mapDb[fn.replace('.json', '')] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor1', fn), 'utf8'));
}

const findSkill = name => ({ ...SKILL_LIBRARY.find(s => s.name === name) });
const ALLY_SPAWNS = [[3, 4], [3, 8], [2, 2], [2, 6], [2, 10]];

function scaleStats(baseStats, targetSum) {
  const cur = Object.values(baseStats).reduce((a, b) => a + b, 0);
  const ratio = targetSum / cur;
  const out = {};
  for (const [k, v] of Object.entries(baseStats)) out[k] = Math.max(12, Math.min(100, Math.round(v * ratio)));
  return out;
}

function makeHero({ id, name, weaponType, armorClass, behaviorMode, baseStats, skillNames, targetSum = 175, gearTier = 1, disc = 'tactical', idle = 'basic_attack' }) {
  const stats = scaleStats(baseStats, targetSum);
  const equipment = makeStarterEquipment(weaponType, armorClass);
  if (gearTier >= 1) {
    equipment.weapon = forgeEquipment({ slot: 'weapon', tier: gearTier, weaponType });
    equipment.armor = forgeEquipment({ slot: 'armor', tier: gearTier, armorClass });
  }
  const eff = { ...stats };
  const extra = {};
  for (const eq of Object.values(equipment)) {
    if (!eq) continue;
    if (eq.baseStat) eff[eq.baseStat.key] = Math.min(150, (eff[eq.baseStat.key] || 0) + eq.baseStat.val);
    for (const [dk, dv] of Object.entries(eq.derivedBonuses || {})) extra[dk] = (extra[dk] || 0) + dv;
  }
  const derived = computeCombatStats(eff);
  for (const [dk, dv] of Object.entries(extra)) {
    if (typeof derived[dk] === 'number') derived[dk] = dk.includes('pct') || dk === 'crit_rate' ? Number((derived[dk] + dv).toFixed(1)) : Math.round(derived[dk] + dv);
  }
  if (weaponType === 'shield_sword') derived.block_pct = Number(Math.min(80, derived.block_pct + 8).toFixed(1));
  const skills = skillNames.map(n => {
    const c = findSkill(n);
    if (weaponType === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
    return c;
  });
  return {
    id, name, faction: 'ally', weaponType,
    appearance: { weaponType, armorType: armorClass },
    hp: derived.max_hp, maxHp: derived.max_hp, curMp: derived.max_mp, maxMp: derived.max_mp,
    movePoints: derived.move_points, boss: false,
    baseStats: stats, evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
    derived, equipment, personalities: [], keystones: [],
    behaviorMode, survivalDiscipline: disc, idleAction: idle,
    skills, gambits: buildBehaviorPresetGambits(behaviorMode, skills),
  };
}

function makeF2Enemy(mid, col, row, idx) {
  const m = monsterDb[mid];
  if (!m) throw new Error(`Missing monster: ${mid}`);
  // Scale F1 v1_* mixed into F2 up to 168 total sum per spec
  const stats = mid.startsWith('v1_') ? scaleStats(m.stats, 168) : { ...m.stats };
  const derived = computeCombatStats(stats);
  const skills = (m.skills || []).map(s => ({ ...s }));
  const bm = m.behavior_mode || 'vanguard';
  return {
    id: `e_${idx}_${mid}`, name: m.name, faction: 'enemy',
    col, row, coord: offsetToCube(col, row), facing: 3,
    hp: derived.max_hp, maxHp: derived.max_hp, curMp: derived.max_mp, maxMp: derived.max_mp,
    movePoints: derived.move_points, boss: !!m.is_boss, elite: !!m.is_elite,
    baseStats: stats, derived, equipment: {},
    personalities: (m.personalities || []).map(n => ({ name: n })),
    keystones: [], behaviorMode: bm, skills, gambits: buildBehaviorPresetGambits(bm, skills),
  };
}

const F2_ENCOUNTERS = [
  { name: 'F2 醉犬撕裂隊(5怪)', mapId: 'f1_02_twin_trails', nodeType: 'battle', ePolicy: 'focus_support', eTempo: 'push',
    enemies: [['bar_dog', 10, 4], ['bar_dog', 10, 8], ['blood_chihuahua', 11, 3], ['blood_chihuahua', 11, 9], ['human_cat_wulala', 12, 6]] },
  { name: 'F2 工地封鎖陣(5怪)', mapId: 'f1_03_creek_hill', nodeType: 'battle', ePolicy: 'focus_dps', eTempo: 'steady',
    enemies: [['construction_axolotl', 10, 4], ['construction_axolotl', 10, 8], ['longtail_dog', 11, 6], ['glass_cat', 12, 3], ['v1_mage_cat', 12, 9]] },
  { name: 'F2 菁英【五條狗】(5怪)', mapId: 'f1_03_creek_hill', nodeType: 'elite', ePolicy: 'focus_dps', eTempo: 'steady',
    enemies: [['gojo_dog', 11, 6], ['construction_axolotl', 10, 4], ['longtail_dog', 10, 8], ['glass_cat', 12, 3], ['human_cat_wulala', 12, 9]] },
  { name: 'F2 菁英【橘虎龍】(5怪)', mapId: 'f1_03_creek_hill', nodeType: 'elite', ePolicy: 'focus_support', eTempo: 'push',
    enemies: [['orange_tiger_dragon', 10, 6], ['bar_dog', 10, 3], ['blood_chihuahua', 11, 9], ['longtail_dog', 11, 4], ['human_cat_wulala', 12, 6]] },
  { name: 'F2 層主【豬公爵】(5怪)', mapId: 'f1_boss_oathwood_den', nodeType: 'boss', ePolicy: 'focus_dps', eTempo: 'steady',
    enemies: [['boss_pig_duke', 11, 6], ['construction_axolotl', 10, 4], ['bar_dog', 10, 8], ['human_cat_wulala', 12, 4], ['glass_cat', 12, 8]] },
  { name: 'F2 層主【巨浪巨熊】(5怪)', mapId: 'f1_boss_oathwood_den', nodeType: 'boss', ePolicy: 'focus_fighter', eTempo: 'push',
    enemies: [['boss_wave_bear', 11, 6], ['blood_chihuahua', 10, 3], ['longtail_dog', 10, 9], ['v1_mage_cat', 12, 4], ['human_cat_wulala', 12, 8]] },
];

const STD_ROLES = [
  { id: 'h1', name: '重盾坦', weaponType: 'shield_sword', armorClass: 'plate', behaviorMode: 'hold_line', baseStats: { STR: 30, AGI: 18, CON: 42, PER: 18, MAG: 16, CHA: 28 }, skillNames: ['裂甲重斬', '雄心重盾', '守護聖盾'] },
  { id: 'h2', name: '重劍戰', weaponType: 'greatsword', armorClass: 'plate', behaviorMode: 'vanguard', baseStats: { STR: 42, AGI: 24, CON: 32, PER: 22, MAG: 14, CHA: 18 }, skillNames: ['新月斬', '無畏突進', '裂甲重斬'] },
  { id: 'h3', name: '游擊弓', weaponType: 'bow', armorClass: 'leather', behaviorMode: 'kite', baseStats: { STR: 26, AGI: 34, CON: 20, PER: 42, MAG: 14, CHA: 16 }, skillNames: ['弱點穿甲狙擊', '疾風後跳射', '散射箭雨'] },
  { id: 'h4', name: '元素法', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'snipe', baseStats: { STR: 14, AGI: 22, CON: 22, PER: 24, MAG: 44, CHA: 26 }, skillNames: ['裂隙奧彈', '奧術增幅陣', '冰霜禁錮'] },
  { id: 'h5', name: '聖光補', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'support', baseStats: { STR: 14, AGI: 22, CON: 24, PER: 20, MAG: 30, CHA: 42 }, skillNames: ['聖光治癒', '守護聖盾', '裂隙奧彈'] },
];

const TURTLE_ROLES = [
  STD_ROLES[0],
  { id: 'h2t', name: '副盾衛', weaponType: 'shield_sword', armorClass: 'plate', behaviorMode: 'hold_line', baseStats: { STR: 28, AGI: 18, CON: 42, PER: 18, MAG: 16, CHA: 30 }, skillNames: ['重踏', '守護聖盾', '庇護法陣'] },
  STD_ROLES[1],
  STD_ROLES[4],
  { id: 'h5t', name: '副聖補', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'support', baseStats: { STR: 14, AGI: 22, CON: 24, PER: 20, MAG: 28, CHA: 44 }, skillNames: ['聖光治癒', '庇護法陣', '淨化術'] },
];

function fightOnce(allies, enc, aPolicy, aTempo) {
  const map = buildHexMap(mapDb[enc.mapId]);
  const aUnits = allies.map((h, i) => ({ ...h, col: ALLY_SPAWNS[i][0], row: ALLY_SPAWNS[i][1], coord: offsetToCube(ALLY_SPAWNS[i][0], ALLY_SPAWNS[i][1]), facing: 0 }));
  const eUnits = enc.enemies.map(([mid, c, r], idx) => makeF2Enemy(mid, c, r, idx));
  const b = new BattleSession(map, [...aUnits, ...eUnits], {
    nodeType: enc.nodeType,
    allySquadPolicy: aPolicy,
    allySquadTempo: aTempo,
    enemySquadPolicy: enc.ePolicy,
    enemySquadTempo: enc.eTempo,
  });
  let s = 0;
  while (!b.winner && s < 220) { b.stepTurn(); s++; }
  const alive = b.units.filter(u => u.faction === 'ally' && !u.isSummon && u.alive).length;
  return { win: b.winner === 'ally', cycles: b.cycleNum, alive };
}

const RL_ARCHETYPES = [
  { name: '重盾坦', wt: 'shield_sword', ac: 'plate', stats: { STR: 30, AGI: 18, CON: 42, PER: 18, MAG: 16, CHA: 28 }, pool: ['裂甲重斬', '雄心重盾', '守護聖盾', '重踏', '庇護法陣', '身先士卒'] },
  { name: '重劍戰', wt: 'greatsword', ac: 'plate', stats: { STR: 42, AGI: 24, CON: 32, PER: 22, MAG: 14, CHA: 18 }, pool: ['新月斬', '無畏突進', '裂甲重斬', '重踏', '卸力', '過肩摔'] },
  { name: '長槍兵', wt: 'polearm', ac: 'leather', stats: { STR: 38, AGI: 28, CON: 28, PER: 24, MAG: 14, CHA: 20 }, pool: ['裂甲重斬', '新月斬', '鐵山靠', '過肩摔', '鉤索鎖鏈', '卸力'] },
  { name: '雙匕刺', wt: 'dagger', ac: 'leather', stats: { STR: 26, AGI: 42, CON: 20, PER: 34, MAG: 14, CHA: 16 }, pool: ['毒刃', '暗影潛行', '過肩摔', '鉤索鎖鏈', '卸力'] },
  { name: '游擊弓', wt: 'bow', ac: 'leather', stats: { STR: 26, AGI: 34, CON: 20, PER: 42, MAG: 14, CHA: 16 }, pool: ['弱點穿甲狙擊', '疾風後跳射', '散射箭雨', '穿甲破陣箭', '凌空射擊'] },
  { name: '元素法', wt: 'staff', ac: 'robe', stats: { STR: 14, AGI: 22, CON: 22, PER: 24, MAG: 44, CHA: 26 }, pool: ['裂隙奧彈', '奧術增幅陣', '冰霜禁錮', '鏡花水月', '束縛陷阱', '冥想'] },
  { name: '聖光補', wt: 'staff', ac: 'robe', stats: { STR: 14, AGI: 22, CON: 24, PER: 20, MAG: 30, CHA: 42 }, pool: ['聖光治癒', '守護聖盾', '庇護法陣', '淨化術', '裂隙奧彈', '鏡花水月'] },
];
const POLICIES = ['focus_dps', 'focus_fighter', 'focus_support', 'max_damage'];
const TEMPOS = ['push', 'steady', 'fortify'];
const MODES = ['hold_line', 'vanguard', 'flank', 'snipe', 'kite', 'support'];

function evalGenome(g, trialsPerEnc = 2) {
  const heroes = g.members.map((m, i) => {
    const a = RL_ARCHETYPES[m.archIdx];
    return makeHero({ id: `rl_${i}`, name: a.name, weaponType: a.wt, armorClass: a.ac, behaviorMode: m.bm, baseStats: a.stats, skillNames: m.skills, targetSum: 175, gearTier: 1 });
  });
  let wins = 0, aliveSum = 0, cycSum = 0, total = 0;
  // Eval on Elites + Dual Bosses (indices 2,3,4,5)
  for (const ei of [2, 3, 4, 5]) {
    for (let t = 0; t < trialsPerEnc; t++) {
      const r = fightOnce(heroes, F2_ENCOUNTERS[ei], g.policy, g.tempo);
      total++;
      if (r.win) { wins++; aliveSum += r.alive; cycSum += r.cycles; }
    }
  }
  const wr = wins / total;
  const avgAlive = wins > 0 ? aliveSum / wins : 0;
  const avgCyc = wins > 0 ? cycSum / wins : 12;
  return { wr, avgAlive, avgCyc, fitness: wr * 100 + avgAlive * 4 - avgCyc * 0.5 };
}

if (!isMainThread) {
  const { jobType } = workerData;
  if (jobType === 'matrix') {
    const { tierIdx, encIdx, runs, targetSum, gearTier, policy, tempo, useTurtle } = workerData;
    const roles = useTurtle ? TURTLE_ROLES : STD_ROLES;
    let wins = 0, cyc = 0, alive = 0;
    for (let i = 0; i < runs; i++) {
      const allies = roles.map(r => makeHero({ ...r, targetSum, gearTier }));
      const r = fightOnce(allies, F2_ENCOUNTERS[encIdx], policy, tempo);
      if (r.win) { wins++; cyc += r.cycles; alive += r.alive; }
    }
    parentPort.postMessage({ tierIdx, encIdx, runs, wins, avgCyc: wins > 0 ? cyc / wins : 0, avgAlive: wins > 0 ? alive / wins : 0 });
  } else if (jobType === 'rl_eval') {
    const { batch, trials } = workerData;
    parentPort.postMessage(batch.map(item => ({ id: item.id, res: evalGenome(item.g, trials) })));
  }
} else {
  const t0 = Date.now();
  const tiers = [
    { label: 'Lv1 白板硬衝(裸155/T0/無方針)', targetSum: 155, gearTier: 0, policy: 'max_damage', tempo: 'steady', useTurtle: false },
    { label: 'Lv2 滿1層養成(裸175/T1/切方針)', targetSum: 175, gearTier: 1, policy: 'focus_dps', tempo: 'steady', useTurtle: false },
    { label: 'Lv3 2層打磨隊(裸182/T2/強攻) ', targetSum: 182, gearTier: 2, policy: 'focus_dps', tempo: 'push', useTurtle: false },
    { label: 'Lv4 雙坦雙補隊(裸175/T1/固守) ', targetSum: 175, gearTier: 1, policy: 'focus_fighter', tempo: 'fortify', useTurtle: true },
  ];

  // Part A: Run Matrix
  const jobs = [];
  for (let ti = 0; ti < tiers.length; ti++) {
    for (let ei = 0; ei < F2_ENCOUNTERS.length; ei++) {
      jobs.push({ jobType: 'matrix', tierIdx: ti, encIdx: ei, runs: 35, ...tiers[ti] });
    }
  }
  const concurrency = Math.max(2, os.cpus().length - 1);
  let nextJ = 0;
  const matRes = [];
  await new Promise((resolve, reject) => {
    let active = 0;
    const go = () => {
      while (active < concurrency && nextJ < jobs.length) {
        const j = jobs[nextJ++];
        active++;
        const w = new Worker(__filename, { workerData: j });
        w.on('message', m => matRes.push(m));
        w.on('error', reject);
        w.on('exit', () => { active--; if (nextJ >= jobs.length && active === 0) resolve(); else go(); });
      }
    };
    go();
  });

  // Part B: 16-Gen RL on Floor 2 Elites & Dual Bosses (Pop 24, 16 gens)
  const randPick = arr => arr[Math.floor(Math.random() * arr.length)];
  const makeRandGenome = () => ({
    policy: randPick(POLICIES),
    tempo: randPick(TEMPOS),
    members: Array.from({ length: 5 }, () => {
      const archIdx = Math.floor(Math.random() * RL_ARCHETYPES.length);
      const sks = [...RL_ARCHETYPES[archIdx].pool].sort(() => Math.random() - 0.5).slice(0, 3);
      return { archIdx, bm: randPick(MODES), skills: sks };
    }),
  });
  const mutate = g => {
    const c = JSON.parse(JSON.stringify(g));
    if (Math.random() < 0.25) c.policy = randPick(POLICIES);
    if (Math.random() < 0.25) c.tempo = randPick(TEMPOS);
    const mi = Math.floor(Math.random() * 5);
    if (Math.random() < 0.4) {
      c.members[mi].archIdx = Math.floor(Math.random() * RL_ARCHETYPES.length);
      c.members[mi].skills = [...RL_ARCHETYPES[c.members[mi].archIdx].pool].sort(() => Math.random() - 0.5).slice(0, 3);
    } else {
      c.members[mi].skills = [...RL_ARCHETYPES[c.members[mi].archIdx].pool].sort(() => Math.random() - 0.5).slice(0, 3);
      if (Math.random() < 0.5) c.members[mi].bm = randPick(MODES);
    }
    return c;
  };

  let pop = Array.from({ length: 24 }, makeRandGenome);
  let gen1Avg = 0, genEndAvg = 0;
  for (let gen = 1; gen <= 16; gen++) {
    const chunks = Array.from({ length: concurrency }, () => []);
    pop.forEach((g, idx) => chunks[idx % concurrency].push({ id: idx, g }));
    const evals = new Array(pop.length);
    await Promise.all(chunks.filter(c => c.length > 0).map(batch => new Promise((res, rej) => {
      const w = new Worker(__filename, { workerData: { jobType: 'rl_eval', batch, trials: 2 } });
      w.on('message', arr => arr.forEach(x => { evals[x.id] = x.res; }));
      w.on('error', rej);
      w.on('exit', res);
    })));
    const ranked = pop.map((g, i) => ({ g, ...evals[i] })).sort((a, b) => b.fitness - a.fitness);
    const avgWr = ranked.reduce((s, x) => s + x.wr, 0) / ranked.length;
    if (gen === 1) gen1Avg = avgWr;
    if (gen === 16) genEndAvg = avgWr;
    const elites = ranked.slice(0, 6).map(x => x.g);
    const nextPop = [...elites];
    while (nextPop.length < pop.length) nextPop.push(mutate(randPick(elites)));
    pop = nextPop;
  }
  // Verify top 1 RL champion with 20 trials × 4 encounters = 80 battles
  const champ = pop[0];
  const champVer = evalGenome(champ, 20);

  const lines = [];
  lines.push('================================================================================');
  lines.push('《界門裂隙》第 2 層《密林入侵帶》多階難度交叉驗證 ＋ 16 代 RL 壓測報告');
  lines.push('================================================================================\n');
  lines.push('[一、玩家機制利用度 × 第 2 層 6 大戰點勝率矩陣（每格 35 場，共 840 場）]');
  lines.push('玩家打磨階層                  | 醉犬5怪 | 工地5怪 | 菁英五條狗 | 菁英橘虎龍 | 層主豬公爵 | 層主巨浪熊 | 綜合勝率');
  lines.push('------------------------------|---------|---------|------------|------------|------------|------------|---------');
  for (let ti = 0; ti < tiers.length; ti++) {
    const row = F2_ENCOUNTERS.map((_, ei) => matRes.find(x => x.tierIdx === ti && x.encIdx === ei));
    const avg = row.reduce((s, x) => s + x.wins / x.runs, 0) / row.length;
    const cols = row.map(x => `${((x.wins / x.runs) * 100).toFixed(0).padStart(5)}%`);
    lines.push(`${tiers[ti].label} | ${cols[0]}  | ${cols[1]}  |   ${cols[2]}   |   ${cols[3]}   |   ${cols[4]}   |   ${cols[5]}   | ${(avg * 100).toFixed(1).padStart(6)}%`);
  }
  lines.push('\n[二、第 2 層 16 代 RL 壓測（裸體 175 / T1 裝｜對決雙菁英＋雙層主）]');
  lines.push(`  • 演化趨勢：Gen 1 族群均勝 ${(gen1Avg * 100).toFixed(1)}% ➔ Gen 16 族群均勝 ${(genEndAvg * 100).toFixed(1)}%`);
  lines.push(`  • RL 冠軍隊（80 場精準複驗）：方針 ${champ.policy} / ${champ.tempo}｜勝率 ${(champVer.wr * 100).toFixed(1)}%｜均活 ${champVer.avgAlive.toFixed(2)} 人｜均輪 ${champVer.avgCyc.toFixed(1)}`);
  for (const m of champ.members) {
    lines.push(`    - ${RL_ARCHETYPES[m.archIdx].name}(${m.bm})：${m.skills.join('、')}`);
  }
  lines.push(`\n總耗時：${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
  const out = lines.join('\n');
  console.log(out);
  fs.mkdirSync(path.join(ROOT, 'logs'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'logs', 'sim_floor2_validate.txt'), out, 'utf8');
}
