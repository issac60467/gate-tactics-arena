/**
 * Gate Tactics Arena — 0-Token Headless Batch Battle Simulator (Node.js ESM)
 * Imports the exact production game engine (hex_engine, formulas, skills_talents, combat_engine)
 * to run hundreds of full 5v5 battles in ~1-2 seconds and output structured telemetry for balancing.
 *
 * Usage: node tools/sim_arena.mjs [--runs 40] [--tag v0.9.9]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { SKILL_LIBRARY, loadAll90Skills } from '../web/js/skills_talents.js';
import {
  buildBehaviorPresetGambits,
  computeCombatStats,
} from '../web/js/formulas.js';
import { makeStarterEquipment } from '../web/js/forge_engine.js';
import { BattleSession } from '../web/js/combat_engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'web', 'data');

// Parse CLI args
const args = process.argv.slice(2);
const getArg = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const RUNS_PER_PAIR = Number(getArg('--runs', '40'));
const TAG = getArg('--tag', 'v0.9.9');

// 1. Load production 90 skills, monster DB, and maps
const rawSkills = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'skills', 'all_90_skills.json'), 'utf8'));
loadAll90Skills(Array.isArray(rawSkills) ? rawSkills : rawSkills.skills);

const rawMonsters = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'monsters', 'area1_floor1.json'), 'utf8'));
const monsterDb = Object.fromEntries(rawMonsters.monsters.map(m => [m.id, m]));

const mapDb = {};
for (const fn of ['f1_01_forest_clearing.json', 'f1_02_twin_trails.json', 'f1_03_creek_hill.json', 'f1_boss_oathwood_den.json']) {
  const m = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor1', fn), 'utf8'));
  mapDb[fn.replace('.json', '')] = m;
  if (m.id) mapDb[m.id] = m;
  if (m.map_id) mapDb[m.map_id] = m;
}

const findSkill = name => {
  const sk = SKILL_LIBRARY.find(s => s.name === name);
  if (!sk) throw new Error(`Skill not found in all_90_skills.json: ${name}`);
  return { ...sk };
};

// 2. Hero & Enemy builders (100% identical schema to app.js)
function makeHero({ id, name, weaponType, armorClass, behaviorMode, stats, skillNames, personalities = [], keystones = [], faction = 'ally', col = 2, row = 6 }) {
  const equipment = makeStarterEquipment(weaponType, armorClass);
  const derived = computeCombatStats(stats, equipment);
  const skills = skillNames.map(findSkill);
  const gambits = buildBehaviorPresetGambits(behaviorMode, skills);
  return {
    id,
    name,
    faction,
    col,
    row,
    coord: offsetToCube(col, row),
    facing: faction === 'ally' ? 0 : 3,
    hp: derived.max_hp,
    maxHp: derived.max_hp,
    curMp: derived.max_mp,
    maxMp: derived.max_mp,
    movePoints: derived.move_points,
    boss: false,
    baseStats: { ...stats },
    evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
    derived,
    equipment,
    personalities: personalities.map(n => ({ name: n })),
    keystones,
    behaviorMode,
    skills,
    gambits,
    reserveApWhenReady: false,
  };
}

function makeEnemy(mid, col, row, idx) {
  const m = monsterDb[mid];
  if (!m) throw new Error(`Monster not found: ${mid}`);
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

// 3. Benchmark Squad Templates (early-to-mid Floor 1 stats: ~145-160 naked sum, realistic 1A1B3C mix)
const ALLY_SPAWNS = [[3, 4], [3, 8], [2, 2], [2, 6], [2, 10]];
const ENEMY_PVP_SPAWNS = [[11, 4], [11, 8], [12, 2], [12, 6], [12, 10]];

const SQUAD_BUILDERS = {
  '標準平衡隊': (faction = 'ally') => {
    const sp = faction === 'ally' ? ALLY_SPAWNS : ENEMY_PVP_SPAWNS;
    return [
      makeHero({ id: `${faction}_1`, name: '盾坦', weaponType: 'shield_sword', armorClass: 'plate', behaviorMode: 'hold_line', stats: { STR: 22, AGI: 14, CON: 48, PER: 14, MAG: 14, CHA: 28 }, skillNames: ['卸力', '重踏', '雄心重盾'], keystones: ['ks_con'], faction, col: sp[0][0], row: sp[0][1] }),
      makeHero({ id: `${faction}_2`, name: '重劍', weaponType: 'greatsword', armorClass: 'plate', behaviorMode: 'vanguard', stats: { STR: 48, AGI: 20, CON: 32, PER: 18, MAG: 12, CHA: 14 }, skillNames: ['裂甲重斬', '新月斬', '無畏突進'], keystones: ['ks_str'], faction, col: sp[1][0], row: sp[1][1] }),
      makeHero({ id: `${faction}_3`, name: '刺客', weaponType: 'dagger', armorClass: 'leather', behaviorMode: 'flank', stats: { STR: 34, AGI: 48, CON: 16, PER: 28, MAG: 12, CHA: 12 }, skillNames: ['毒刃', '見血封喉', '追殺印記'], keystones: ['ks_agi'], faction, col: sp[2][0], row: sp[2][1] }),
      makeHero({ id: `${faction}_4`, name: '法師', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'snipe', stats: { STR: 12, AGI: 18, CON: 18, PER: 24, MAG: 48, CHA: 22 }, skillNames: ['裂隙奧彈', '冰霜禁錮', '暴風雪'], keystones: ['ks_mag'], faction, col: sp[3][0], row: sp[3][1] }),
      makeHero({ id: `${faction}_5`, name: '補師', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'support', stats: { STR: 12, AGI: 16, CON: 22, PER: 18, MAG: 26, CHA: 48 }, skillNames: ['聖光治癒', '守護聖盾', '淨化術'], keystones: ['ks_cha'], faction, col: sp[4][0], row: sp[4][1] }),
    ];
  },

  '1坦4治癒烏龜隊': (faction = 'ally') => {
    const sp = faction === 'ally' ? ALLY_SPAWNS : ENEMY_PVP_SPAWNS;
    return [
      makeHero({ id: `${faction}_1`, name: '鐵坦', weaponType: 'shield_sword', armorClass: 'plate', behaviorMode: 'hold_line', stats: { STR: 20, AGI: 12, CON: 52, PER: 14, MAG: 14, CHA: 32 }, skillNames: ['卸力', '重踏', '雄心重盾'], keystones: ['ks_con'], faction, col: sp[0][0], row: sp[0][1] }),
      makeHero({ id: `${faction}_2`, name: '補師甲', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'support', stats: { STR: 12, AGI: 16, CON: 20, PER: 18, MAG: 28, CHA: 46 }, skillNames: ['聖光治癒', '守護聖盾', '裂隙奧彈'], keystones: ['ks_cha'], faction, col: sp[1][0], row: sp[1][1] }),
      makeHero({ id: `${faction}_3`, name: '補師乙', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'support', stats: { STR: 12, AGI: 16, CON: 20, PER: 18, MAG: 26, CHA: 44 }, skillNames: ['聖光治癒', '守護聖盾', '淨化術'], faction, col: sp[2][0], row: sp[2][1] }),
      makeHero({ id: `${faction}_4`, name: '補師丙', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'support', stats: { STR: 12, AGI: 16, CON: 20, PER: 18, MAG: 26, CHA: 44 }, skillNames: ['聖光治癒', '生命禱言', '淨化術'], faction, col: sp[3][0], row: sp[3][1] }),
      makeHero({ id: `${faction}_5`, name: '補師丁', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'support', stats: { STR: 12, AGI: 16, CON: 20, PER: 18, MAG: 26, CHA: 44 }, skillNames: ['聖光治癒', '庇護法陣', '裂隙奧彈'], faction, col: sp[4][0], row: sp[4][1] }),
    ];
  },

  '純菜刀爆發隊': (faction = 'ally') => {
    const sp = faction === 'ally' ? ALLY_SPAWNS : ENEMY_PVP_SPAWNS;
    return [
      makeHero({ id: `${faction}_1`, name: '重盾', weaponType: 'shield_sword', armorClass: 'plate', behaviorMode: 'hold_line', stats: { STR: 26, AGI: 14, CON: 46, PER: 14, MAG: 12, CHA: 24 }, skillNames: ['卸力', '重踏', '無畏突進'], keystones: ['ks_con'], faction, col: sp[0][0], row: sp[0][1] }),
      makeHero({ id: `${faction}_2`, name: '狂戰', weaponType: 'greatsword', armorClass: 'plate', behaviorMode: 'vanguard', stats: { STR: 50, AGI: 34, CON: 24, PER: 18, MAG: 10, CHA: 12 }, skillNames: ['裂地飛斧', '鉤索鎖鏈', '新月斬'], keystones: ['ks_str'], faction, col: sp[1][0], row: sp[1][1] }),
      makeHero({ id: `${faction}_3`, name: '刺客甲', weaponType: 'dagger', armorClass: 'leather', behaviorMode: 'flank', stats: { STR: 34, AGI: 50, CON: 16, PER: 28, MAG: 10, CHA: 12 }, skillNames: ['毒刃', '見血封喉', '暗影潛行'], keystones: ['ks_agi'], faction, col: sp[2][0], row: sp[2][1] }),
      makeHero({ id: `${faction}_4`, name: '刺客乙', weaponType: 'dagger', armorClass: 'leather', behaviorMode: 'flank', stats: { STR: 32, AGI: 46, CON: 16, PER: 28, MAG: 10, CHA: 12 }, skillNames: ['毒刃', '追殺印記', '裂脈斷生斬'], keystones: ['ks_agi'], faction, col: sp[3][0], row: sp[3][1] }),
      makeHero({ id: `${faction}_5`, name: '神射手', weaponType: 'bow', armorClass: 'leather', behaviorMode: 'snipe', stats: { STR: 22, AGI: 32, CON: 16, PER: 48, MAG: 12, CHA: 14 }, skillNames: ['瞄準', '信號箭', '弱點穿甲狙擊'], keystones: ['ks_per'], faction, col: sp[4][0], row: sp[4][1] }),
    ];
  },

  '法陣召喚控場隊': (faction = 'ally') => {
    const sp = faction === 'ally' ? ALLY_SPAWNS : ENEMY_PVP_SPAWNS;
    return [
      makeHero({ id: `${faction}_1`, name: '岩坦', weaponType: 'shield_sword', armorClass: 'plate', behaviorMode: 'hold_line', stats: { STR: 20, AGI: 12, CON: 46, PER: 14, MAG: 32, CHA: 20 }, skillNames: ['晶岩重鎧', '大地抓握', '重踏'], keystones: ['ks_con'], faction, col: sp[0][0], row: sp[0][1] }),
      makeHero({ id: `${faction}_2`, name: '熊軍師', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'support', stats: { STR: 14, AGI: 18, CON: 22, PER: 34, MAG: 22, CHA: 42 }, skillNames: ['戰熊夥伴', '束縛陷阱', '淨化術'], faction, col: sp[1][0], row: sp[1][1] }),
      makeHero({ id: `${faction}_3`, name: '鷹軍師', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'support', stats: { STR: 14, AGI: 18, CON: 18, PER: 38, MAG: 22, CHA: 42 }, skillNames: ['獵鷹夥伴', '裂隙奧彈', '守護聖盾'], faction, col: sp[2][0], row: sp[2][1] }),
      makeHero({ id: `${faction}_4`, name: '奧冰法', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'snipe', stats: { STR: 12, AGI: 18, CON: 16, PER: 28, MAG: 50, CHA: 18 }, skillNames: ['奧術增幅陣', '冰霜禁錮', '裂隙風暴'], keystones: ['ks_mag'], faction, col: sp[3][0], row: sp[3][1] }),
      makeHero({ id: `${faction}_5`, name: '聖官', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'support', stats: { STR: 12, AGI: 16, CON: 20, PER: 18, MAG: 26, CHA: 48 }, skillNames: ['聖光治癒', '生命禱言', '戰術授能'], keystones: ['ks_cha'], faction, col: sp[4][0], row: sp[4][1] }),
    ];
  },
};

// 4. Scenarios (PvE + high-pressure 5-mob 1-2 preview)
const SCENARIOS = [
  {
    name: '1-1 一般魔物(4怪)',
    mapId: 'f1_01_forest_clearing',
    nodeType: 'battle',
    buildEnemies: () => [
      makeEnemy('mon_boar', 10, 3, 0),
      makeEnemy('enemy_oathwood_pup', 10, 6, 1),
      makeEnemy('mon_cat', 11, 9, 2),
      makeEnemy('mon_axolotl', 12, 6, 3),
    ],
  },
  {
    name: '1-1 菁英小隊(4怪)',
    mapId: 'f1_02_twin_trails',
    nodeType: 'elite',
    buildEnemies: () => [
      makeEnemy('v1_knight_boar', 10, 5, 0),
      makeEnemy('elite_scissor_hand', 10, 8, 1),
      makeEnemy('v1_mage_cat', 12, 4, 2),
      makeEnemy('v1_rogue_cat_girl', 11, 10, 3),
    ],
  },
  {
    name: '1-1 層主【誓木狂犬】',
    mapId: 'f1_boss_oathwood_den',
    nodeType: 'boss',
    buildEnemies: () => [
      makeEnemy('boss_oathwood_mad_dog', 11, 6, 0),
      makeEnemy('enemy_oathwood_pup', 10, 3, 1),
      makeEnemy('enemy_oathwood_pup', 10, 9, 2),
      makeEnemy('mon_axolotl', 12, 6, 3),
    ],
  },
  {
    name: '1-2 預演高壓(5怪)',
    mapId: 'f1_03_creek_hill',
    nodeType: 'elite',
    buildEnemies: () => [
      makeEnemy('v1_knight_boar', 10, 4, 0),
      makeEnemy('elite_scissor_hand', 10, 8, 1),
      makeEnemy('v1_mage_cat', 12, 3, 2),
      makeEnemy('v1_mage_cat', 12, 9, 3),
      makeEnemy('v1_rogue_cat_girl', 11, 6, 4),
    ],
  },
];

function runBatch(allyBuilder, enemyBuilder, mapId, nodeType, runs) {
  let wins = 0, losses = 0, draws = 0;
  let totalCycles = 0, totalTurns = 0, totalHeroDeaths = 0;
  let totalAllyDmg = 0, totalEnemyDmg = 0, totalAllyHeal = 0;
  let zeroDmgHeroSlots = 0, zeroDmgMobSlots = 0;

  for (let r = 0; r < runs; r++) {
    const hmap = buildHexMap(mapDb[mapId]);
    const allies = allyBuilder('ally');
    const enemies = enemyBuilder('enemy');
    const battle = new BattleSession(hmap, [...allies, ...enemies], { nodeType });
    let safety = 0;
    while (!battle.winner && safety < 220) {
      battle.stepTurn();
      safety++;
    }
    if (battle.winner === 'ally') wins++;
    else if (battle.winner === 'enemy') losses++;
    else draws++;

    totalCycles += battle.cycleNum;
    totalTurns += battle.turnCount;

    for (const u of battle.units) {
      if (u.faction === 'ally' && !u.isSummon) {
        if (!u.alive) totalHeroDeaths++;
        totalAllyDmg += u.stats.dmgDealt;
        totalAllyHeal += u.stats.healDone;
        if (u.stats.dmgDealt === 0 && u.stats.healDone === 0 && u.stats.shieldDone === 0) zeroDmgHeroSlots++;
      } else if (u.faction === 'enemy' && !u.isSummon) {
        totalEnemyDmg += u.stats.dmgDealt;
        if (u.stats.dmgDealt === 0 && u.stats.healDone === 0) zeroDmgMobSlots++;
      }
    }
  }

  return {
    winRate: ((wins / runs) * 100).toFixed(1),
    drawRate: ((draws / runs) * 100).toFixed(1),
    avgCycles: (totalCycles / runs).toFixed(1),
    avgDeaths: (totalHeroDeaths / runs).toFixed(2),
    avgAllyDmg: Math.round(totalAllyDmg / runs),
    avgEnemyDmg: Math.round(totalEnemyDmg / runs),
    avgAllyHeal: Math.round(totalAllyHeal / runs),
    idleHeroRate: ((zeroDmgHeroSlots / (runs * 5)) * 100).toFixed(1),
    idleMobRate: ((zeroDmgMobSlots / (runs * 4)) * 100).toFixed(1),
  };
}

// 5. Execute Full Suite
const t0 = Date.now();
const out = [];
out.push(`================================================================================`);
out.push(`《界門裂隙》0-Token 批量戰鬥模擬報告 | 版本標籤：${TAG} | 每組場次：${RUNS_PER_PAIR}`);
out.push(`================================================================================`);
out.push(``);
out.push(`[一、PvE 測試：4 支代表性隊伍 × 4 種戰場場景]`);
out.push(`隊伍名稱         | 關卡場景             | 勝率%  | 平局% | 均輪 | 均陣亡 | 我方均傷 | 敵方均傷 | 我方均補 | 英雄發呆% | 怪物發呆%`);
out.push(`-----------------|----------------------|--------|-------|------|--------|----------|----------|----------|-----------|----------`);

for (const [sqName, sqFn] of Object.entries(SQUAD_BUILDERS)) {
  for (const sc of SCENARIOS) {
    const res = runBatch(sqFn, sc.buildEnemies, sc.mapId, sc.nodeType, RUNS_PER_PAIR);
    out.push(
      `${sqName.padEnd(10, '　')} | ${sc.name.padEnd(12, '　')} | ${res.winRate.padStart(5)}% | ${res.drawRate.padStart(4)}% | ${res.avgCycles.padStart(4)} | ${res.avgDeaths.padStart(6)} | ${String(res.avgAllyDmg).padStart(8)} | ${String(res.avgEnemyDmg).padStart(8)} | ${String(res.avgAllyHeal).padStart(8)} | ${res.idleHeroRate.padStart(8)}% | ${res.idleMobRate.padStart(8)}%`
    );
  }
}

out.push(``);
out.push(`[二、PvP 交叉測試：標準隊／菜刀隊 vs 1坦4治癒烏龜隊（地圖：雙徑林道）]`);
const pvpPairs = [
  ['標準平衡隊', '1坦4治癒烏龜隊'],
  ['純菜刀爆發隊', '1坦4治癒烏龜隊'],
  ['法陣召喚控場隊', '1坦4治癒烏龜隊'],
  ['標準平衡隊', '純菜刀爆發隊'],
];
for (const [aName, bName] of pvpPairs) {
  const res = runBatch(SQUAD_BUILDERS[aName], SQUAD_BUILDERS[bName], 'f1_02_twin_trails', 'ghost', RUNS_PER_PAIR);
  out.push(`  ${aName} vs ${bName} ➔ 勝率 ${res.winRate}% (平局 ${res.drawRate}%) | 均輪 ${res.avgCycles} | 均陣亡 ${res.avgDeaths} | 我傷 ${res.avgAllyDmg} / 敵傷 ${res.avgEnemyDmg}`);
}

const elapsedMs = Date.now() - t0;
const totalBattles = (Object.keys(SQUAD_BUILDERS).length * SCENARIOS.length + pvpPairs.length) * RUNS_PER_PAIR;
out.push(``);
out.push(`總計模擬：${totalBattles} 場完整 5v5 戰鬥｜耗時：${elapsedMs} ms (${(elapsedMs / totalBattles).toFixed(2)} ms/場)`);

const report = out.join('\n');
console.log(report);

const logDir = path.join(ROOT, 'logs');
if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
const outPath = path.join(logDir, `sim_report_${TAG}.txt`);
fs.writeFileSync(outPath, report, 'utf8');
console.log(`\n[已存檔至] ${outPath}`);
