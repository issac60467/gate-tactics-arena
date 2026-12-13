/**
 * Gate Tactics Arena — Multi-Core Realistic Tavern-Grade 13-Floor Tower Simulator
 * Tests authentic tavern initial naked sums: A (~150), B (~133), C (~118)
 * Compares 1A3B1C vs 1A4B × (Pure 5 vs 5+2 Reserves) × (T0 Starter vs T1 Forged Weapon+Armor)
 * Usage: node tools/sim_tower_grades.mjs [--runs 100]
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
const rawMonsters = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'monsters', 'area1_floor1.json'), 'utf8'));
const monsterDb = Object.fromEntries(rawMonsters.monsters.map(m => [m.id, m]));

const mapDb = {};
for (const fn of ['f1_01_forest_clearing.json', 'f1_02_twin_trails.json', 'f1_03_creek_hill.json', 'f1_boss_oathwood_den.json']) {
  mapDb[fn.replace('.json', '')] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor1', fn), 'utf8'));
}

const findSkill = name => ({ ...SKILL_LIBRARY.find(s => s.name === name) });

// Authentic tavern starting naked sum targets (matches formulas.js generateTavernHero)
const GRADE_TARGET_SUM = { A: 150, B: 133, C: 118 };

function scaleStatsToGrade(baseStats, grade) {
  const target = GRADE_TARGET_SUM[grade] || 133;
  const cur = Object.values(baseStats).reduce((a, b) => a + b, 0);
  const ratio = target / cur;
  const out = {};
  for (const [k, v] of Object.entries(baseStats)) {
    out[k] = Math.max(12, Math.round(v * ratio));
  }
  return out;
}

function makeGradedHero({ id, name, weaponType, armorClass, behaviorMode, baseStats, skillNames, grade, gearTier }) {
  const stats = scaleStatsToGrade(baseStats, grade);
  const equipment = makeStarterEquipment(weaponType, armorClass);
  if (gearTier >= 1) {
    equipment.weapon = forgeEquipment({ slot: 'weapon', tier: gearTier, weaponType });
    equipment.armor = forgeEquipment({ slot: 'armor', tier: gearTier, armorClass });
  }
  const effective = { ...stats };
  const extraDerived = {};
  for (const eq of Object.values(equipment)) {
    if (!eq) continue;
    if (eq.baseStat) effective[eq.baseStat.key] = Math.min(150, (effective[eq.baseStat.key] || 0) + eq.baseStat.val);
    if (eq.agiPenalty) effective.AGI = Math.max(1, (effective.AGI || 0) + eq.agiPenalty);
    for (const [dk, dv] of Object.entries(eq.derivedBonuses || {})) extraDerived[dk] = (extraDerived[dk] || 0) + dv;
  }
  const derived = computeCombatStats(effective);
  for (const [dk, dv] of Object.entries(extraDerived)) {
    if (typeof derived[dk] === 'number') derived[dk] = dk.includes('pct') || dk === 'crit_rate' ? Number((derived[dk] + dv).toFixed(1)) : Math.round(derived[dk] + dv);
  }
  if (weaponType === 'shield_sword') derived.block_pct = Number(Math.min(80, derived.block_pct + 8).toFixed(1));
  const skills = skillNames.map(n => {
    const c = findSkill(n);
    if (weaponType === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
    return c;
  });
  const gambits = buildBehaviorPresetGambits(behaviorMode, skills);
  return {
    id, name, faction: 'ally', weaponType,
    appearance: { weaponType, armorType: armorClass },
    hp: derived.max_hp, maxHp: derived.max_hp, curMp: derived.max_mp, maxMp: derived.max_mp,
    movePoints: derived.move_points, boss: false,
    baseStats: stats, evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
    derived, equipment, personalities: [], keystones: [], behaviorMode, skills, gambits,
  };
}

function makeEnemy(mid, col, row, idx) {
  const m = monsterDb[mid];
  const derived = computeCombatStats(m.stats);
  const skills = (m.skills || []).map(s => {
    const lib = SKILL_LIBRARY.find(x => x.id === s.id || x.name === s.name);
    return lib ? { ...lib, ...s } : { ...s };
  });
  const bm = m.behavior_mode || 'vanguard';
  return {
    id: `e_${idx}_${mid}`, name: m.name, faction: 'enemy',
    col, row, coord: offsetToCube(col, row), facing: 3,
    hp: derived.max_hp, maxHp: derived.max_hp, curMp: derived.max_mp, maxMp: derived.max_mp,
    movePoints: derived.move_points, boss: !!m.is_boss, elite: mid.startsWith('elite_'),
    baseStats: { ...m.stats }, derived, equipment: {},
    personalities: (m.personalities || []).map(n => ({ name: n })),
    keystones: [], behaviorMode: bm, skills, gambits: buildBehaviorPresetGambits(bm, skills),
  };
}

const TOWER_ROUTE = [
  { kind: 'battle', mapId: 'f1_01_forest_clearing', enemies: [['mon_boar', 10, 4], ['mon_boar', 10, 8], ['mon_cat', 11, 3], ['mon_axolotl', 11, 9]] },
  { kind: 'battle', mapId: 'f1_02_twin_trails', enemies: [['v1_knight_boar', 10, 5], ['mon_boar', 10, 8], ['v1_mage_cat', 11, 3], ['v1_rogue_cat_girl', 11, 9], ['mon_axolotl', 12, 6]] },
  { kind: 'elite',  mapId: 'f1_03_creek_hill', enemies: [['elite_scissor_hand', 10, 6], ['v1_knight_boar', 10, 3], ['v1_mage_cat', 11, 9], ['v1_rogue_cat_girl', 11, 4]] },
  { kind: 'camp' },
  { kind: 'battle', mapId: 'f1_03_creek_hill', enemies: [['v1_knight_boar', 10, 4], ['enemy_oathwood_pup', 10, 7], ['v1_mage_cat', 11, 2], ['v1_rogue_cat_girl', 11, 10], ['mon_cat', 11, 6]] },
  { kind: 'elite',  mapId: 'f1_03_creek_hill', enemies: [['elite_scissor_hand', 10, 6], ['v1_knight_boar', 10, 3], ['v1_mage_cat', 11, 9], ['v1_rogue_cat_girl', 11, 4]] },
  { kind: 'camp' },
  { kind: 'boss',   mapId: 'f1_boss_oathwood_den', enemies: [['boss_oathwood_mad_dog', 11, 6], ['enemy_oathwood_pup', 10, 3], ['enemy_oathwood_pup', 10, 9], ['mon_axolotl', 12, 6]] },
];

const ALLY_SPAWNS = [[3, 4], [3, 8], [2, 2], [2, 6], [2, 10]];

const BASE_ROLES = [
  { id: 'h_tank', name: '重盾坦', weaponType: 'shield_sword', armorClass: 'plate', behaviorMode: 'hold_line', baseStats: { STR: 30, AGI: 18, CON: 42, PER: 18, MAG: 16, CHA: 28 }, skillNames: ['裂甲重斬', '雄心重盾', '守護聖盾'] },
  { id: 'h_gs', name: '重劍戰', weaponType: 'greatsword', armorClass: 'plate', behaviorMode: 'vanguard', baseStats: { STR: 42, AGI: 24, CON: 32, PER: 22, MAG: 14, CHA: 18 }, skillNames: ['新月斬', '無畏突進', '裂甲重斬'] },
  { id: 'h_bow', name: '游擊弓', weaponType: 'bow', armorClass: 'leather', behaviorMode: 'kite', baseStats: { STR: 26, AGI: 34, CON: 20, PER: 42, MAG: 14, CHA: 16 }, skillNames: ['弱點穿甲狙擊', '疾風後跳射', '散射箭雨'] },
  { id: 'h_mage', name: '元素法', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'snipe', baseStats: { STR: 14, AGI: 22, CON: 22, PER: 24, MAG: 44, CHA: 26 }, skillNames: ['裂隙奧彈', '奧術增幅陣', '冰霜禁錮'] },
  { id: 'h_heal', name: '聖光補', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'support', baseStats: { STR: 14, AGI: 22, CON: 24, PER: 20, MAG: 30, CHA: 42 }, skillNames: ['聖光治癒', '守護聖盾', '裂隙奧彈'] },
];
const RES_ROLES = [
  { id: 'h_spear', name: '長槍兵', weaponType: 'polearm', armorClass: 'leather', behaviorMode: 'hold_line', baseStats: { STR: 38, AGI: 28, CON: 28, PER: 24, MAG: 14, CHA: 20 }, skillNames: ['裂甲重斬', '新月斬', '鐵山靠'] },
  { id: 'h_heal2', name: '副聖補', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'support', baseStats: { STR: 14, AGI: 22, CON: 24, PER: 20, MAG: 28, CHA: 44 }, skillNames: ['聖光治癒', '庇護法陣', '淨化術'] },
];

function runOne(grades, resGrades, useRes, gearTier) {
  const starters = BASE_ROLES.map((r, i) => makeGradedHero({ ...r, grade: grades[i], gearTier }));
  const reserves = useRes ? RES_ROLES.map((r, i) => makeGradedHero({ ...r, grade: resGrades[i], gearTier })) : [];
  let clearedStages = 0, battlesFought = 0;

  for (const st of TOWER_ROUTE) {
    if (st.kind === 'camp') {
      for (const h of [...starters, ...reserves]) {
        h.hp = Math.min(h.derived.max_hp, h.hp + Math.round(h.derived.max_hp * 0.40));
        h.curMp = Math.min(h.derived.max_mp, h.curMp + Math.round(h.derived.max_mp * 0.50));
      }
      continue;
    }
    if (reserves.length > 0) {
      for (let r = 0; r < reserves.length; r++) {
        const res = reserves[r];
        const resPct = res.hp / res.derived.max_hp;
        let worstIdx = -1, worstPct = 0.70;
        for (let s = 0; s < starters.length; s++) {
          const sp = starters[s].hp / starters[s].derived.max_hp;
          if (sp < worstPct && resPct > sp + 0.12) { worstPct = sp; worstIdx = s; }
        }
        if (worstIdx >= 0) { const tmp = starters[worstIdx]; starters[worstIdx] = res; reserves[r] = tmp; }
      }
    }
    const map = buildHexMap(mapDb[st.mapId]);
    const allies = starters.map((h, i) => ({ ...h, col: ALLY_SPAWNS[i][0], row: ALLY_SPAWNS[i][1], coord: offsetToCube(ALLY_SPAWNS[i][0], ALLY_SPAWNS[i][1]), facing: 0 }));
    const enemies = st.enemies.map(([mid, c, r], idx) => makeEnemy(mid, c, r, idx));
    const battle = new BattleSession(map, [...allies, ...enemies], { nodeType: st.kind, allySquadPolicy: 'focus_dps', allySquadTempo: 'steady' });
    let safety = 0;
    while (!battle.winner && safety < 220) { battle.stepTurn(); safety++; }
    battlesFought++;
    if (battle.winner !== 'ally') return { cleared: false, clearedStages, endHpPct: 0, battlesFought };
    clearedStages++;
    for (const h of starters) {
      const bu = battle.getUnit(h.id);
      if (!bu) continue;
      h.hp = bu.alive ? bu.hp : Math.max(1, Math.round(h.derived.max_hp * 0.15));
      h.curMp = bu.curMp;
    }
    for (const rh of reserves) {
      rh.hp = Math.min(rh.derived.max_hp, rh.hp + Math.max(1, Math.round(rh.derived.max_hp * 0.05)));
      rh.curMp = Math.min(rh.derived.max_mp, rh.curMp + Math.max(1, Math.round(rh.derived.max_mp * 0.05)));
    }
  }
  const avgHpPct = starters.reduce((s, h) => s + h.hp / h.derived.max_hp, 0) / starters.length;
  return { cleared: true, clearedStages, endHpPct: avgHpPct * 100, battlesFought };
}

if (!isMainThread) {
  const { idx, label, grades, resGrades, useRes, gearTier, count } = workerData;
  let wins = 0, sumStages = 0, sumHp = 0, totalBattles = 0;
  for (let i = 0; i < count; i++) {
    const r = runOne(grades, resGrades, useRes, gearTier);
    if (r.cleared) { wins++; sumHp += r.endHpPct; }
    sumStages += r.clearedStages;
    totalBattles += r.battlesFought;
  }
  parentPort.postMessage({ idx, label, count, wins, sumStages, sumHp, totalBattles });
} else {
  const args = process.argv.slice(2);
  const RUNS = Number(args.includes('--runs') ? args[args.indexOf('--runs') + 1] : 100);
  const t0 = Date.now();
  const configs = [
    { label: '1A3B1C｜純 5 人｜T0 白板', grades: ['A', 'B', 'B', 'B', 'C'], resGrades: ['B', 'C'], useRes: false, gearTier: 0 },
    { label: '1A3B1C｜5+2後備｜T0 白板', grades: ['A', 'B', 'B', 'B', 'C'], resGrades: ['B', 'C'], useRes: true,  gearTier: 0 },
    { label: '1A3B1C｜純 5 人｜T1 鍛造', grades: ['A', 'B', 'B', 'B', 'C'], resGrades: ['B', 'C'], useRes: false, gearTier: 1 },
    { label: '1A3B1C｜5+2後備｜T1 鍛造', grades: ['A', 'B', 'B', 'B', 'C'], resGrades: ['B', 'C'], useRes: true,  gearTier: 1 },
    { label: '1A4B　｜純 5 人｜T0 白板', grades: ['A', 'B', 'B', 'B', 'B'], resGrades: ['B', 'B'], useRes: false, gearTier: 0 },
    { label: '1A4B　｜5+2後備｜T0 白板', grades: ['A', 'B', 'B', 'B', 'B'], resGrades: ['B', 'B'], useRes: true,  gearTier: 0 },
    { label: '1A4B　｜純 5 人｜T1 鍛造', grades: ['A', 'B', 'B', 'B', 'B'], resGrades: ['B', 'B'], useRes: false, gearTier: 1 },
    { label: '1A4B　｜5+2後備｜T1 鍛造', grades: ['A', 'B', 'B', 'B', 'B'], resGrades: ['B', 'B'], useRes: true,  gearTier: 1 },
  ];

  const concurrency = Math.max(2, Math.min(configs.length, os.cpus().length - 1));
  let next = 0;
  const results = [];
  await new Promise((resolve, reject) => {
    let active = 0;
    const launch = () => {
      while (active < concurrency && next < configs.length) {
        const idx = next++;
        active++;
        const w = new Worker(__filename, { workerData: { idx, ...configs[idx], count: RUNS } });
        w.on('message', msg => results.push(msg));
        w.on('error', reject);
        w.on('exit', () => { active--; if (next >= configs.length && active === 0) resolve(); else launch(); });
      }
    };
    launch();
  });

  results.sort((a, b) => a.idx - b.idx);
  let grandBattles = 0;
  const lines = [];
  lines.push('================================================================================');
  lines.push(`《界門裂隙》真實酒館階級（1A3B1C / 1A4B）13 階連續爬塔模擬｜每組 ${RUNS} 趟`);
  lines.push('（真實初始裸體總和：A ≈ 150、B ≈ 133、C ≈ 118｜標準平衡隊）');
  lines.push('================================================================================');
  lines.push('配置組合                   | 全通率% | 均過關數 | 通關剩餘HP%');
  lines.push('---------------------------|---------|----------|------------');
  for (const r of results) {
    grandBattles += r.totalBattles;
    const wr = ((r.wins / r.count) * 100).toFixed(1).padStart(6);
    const avgSt = (r.sumStages / r.count).toFixed(2).padStart(8);
    const avgHp = r.wins > 0 ? (r.sumHp / r.wins).toFixed(1).padStart(10) + '%' : '        N/A';
    lines.push(`${r.label} | ${wr}% | ${avgSt} | ${avgHp}`);
  }
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  lines.push(`\n總模擬：${configs.length * RUNS} 趟完整爬塔（共 ${grandBattles} 場實戰）｜耗時：${elapsed} 秒`);
  const out = lines.join('\n');
  console.log(out);
  fs.mkdirSync(path.join(ROOT, 'logs'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'logs', 'sim_tower_grades.txt'), out, 'utf8');
}
