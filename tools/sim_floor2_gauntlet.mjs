/**
 * Gate Tactics Arena — Floor 2《密林入侵帶》9-Stage Sequential Tower Gauntlet Simulator (0-Token, Multi-Core)
 * Format per run (mirrors real expedition dispatch):
 *   7 random normal mob battles -> 1 random elite (Gojo Dog / Orange Tiger Dragon) -> 1 random boss (Pig Duke / Wave Bear)
 *   - Persistent HP/MP carryover across all 9 battles (dead members stay dead unless revived at campfire with 30% HP)
 *   - 2 Campfire rests (after Battle 4 & before Boss Battle 9: +30% HP / +20% MP)
 *   - Includes full monster race_trait + hp_mult (100% real combat_engine parity)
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

function makeHero({ id, name, weaponType, armorClass, behaviorMode, baseStats, skillNames, targetSum, weaponTier, armorTier }) {
  const stats = scaleStats(baseStats, targetSum);
  const equipment = makeStarterEquipment(weaponType, armorClass);
  if (weaponTier >= 1) equipment.weapon = forgeEquipment({ slot: 'weapon', tier: weaponTier, weaponType });
  if (armorTier >= 1) equipment.armor = forgeEquipment({ slot: 'armor', tier: armorTier, armorClass });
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
    behaviorMode, survivalDiscipline: 'tactical', idleAction: 'basic_attack',
    skills, gambits: buildBehaviorPresetGambits(behaviorMode, skills),
  };
}

function makeF2Enemy(mid, col, row, idx) {
  const m = monsterDb[mid];
  const stats = mid.startsWith('v1_') ? scaleStats(m.stats, 168) : { ...m.stats };
  const derived = computeCombatStats(stats);
  const scaledMaxHp = Math.round(derived.max_hp * (m.hp_mult || 1.0));
  derived.max_hp = scaledMaxHp;
  const skills = (m.skills || []).map(s => ({ ...s }));
  const bm = m.behavior_mode || 'vanguard';
  return {
    id: `e_${idx}_${mid}`, name: m.name, faction: 'enemy',
    col, row, coord: offsetToCube(col, row), facing: 3,
    hp: scaledMaxHp, maxHp: scaledMaxHp, curMp: derived.max_mp, maxMp: derived.max_mp,
    movePoints: derived.move_points, boss: !!m.is_boss, elite: !!m.is_elite,
    race_trait: m.race_trait || null,
    baseStats: stats, derived, equipment: {},
    personalities: (m.personalities || []).map(n => ({ name: n })),
    keystones: [], behaviorMode: bm, skills, gambits: buildBehaviorPresetGambits(bm, skills),
  };
}

const MOB_ENCOUNTERS = [
  { key: 'mob_dog', name: '醉犬5怪', mapId: 'f1_02_twin_trails', nodeType: 'battle', ePolicy: 'focus_support', eTempo: 'push',
    enemies: [['bar_dog', 10, 4], ['bar_dog', 10, 8], ['blood_chihuahua', 11, 3], ['blood_chihuahua', 11, 9], ['human_cat_wulala', 12, 6]] },
  { key: 'mob_site', name: '工地5怪', mapId: 'f1_03_creek_hill', nodeType: 'battle', ePolicy: 'focus_dps', eTempo: 'steady',
    enemies: [['construction_axolotl', 10, 4], ['construction_axolotl', 10, 8], ['longtail_dog', 11, 6], ['glass_cat', 12, 3], ['v1_mage_cat', 12, 9]] },
];
const ELITE_ENCOUNTERS = [
  { key: 'elite_gojo', name: '五條狗', mapId: 'f1_03_creek_hill', nodeType: 'elite', ePolicy: 'focus_dps', eTempo: 'steady',
    enemies: [['gojo_dog', 11, 6], ['construction_axolotl', 10, 4], ['longtail_dog', 10, 8], ['glass_cat', 12, 3], ['human_cat_wulala', 12, 9]] },
  { key: 'elite_otd', name: '橘虎龍', mapId: 'f1_03_creek_hill', nodeType: 'elite', ePolicy: 'focus_support', eTempo: 'push',
    enemies: [['orange_tiger_dragon', 10, 6], ['bar_dog', 10, 3], ['blood_chihuahua', 11, 9], ['longtail_dog', 11, 4], ['human_cat_wulala', 12, 6]] },
];
const BOSS_ENCOUNTERS = [
  { key: 'boss_duke', name: '豬公爵', mapId: 'f1_boss_oathwood_den', nodeType: 'boss', ePolicy: 'focus_dps', eTempo: 'steady',
    enemies: [['boss_pig_duke', 11, 6], ['construction_axolotl', 10, 4], ['bar_dog', 10, 8], ['human_cat_wulala', 12, 4], ['glass_cat', 12, 8]] },
  { key: 'boss_bear', name: '巨浪熊', mapId: 'f1_boss_oathwood_den', nodeType: 'boss', ePolicy: 'focus_fighter', eTempo: 'push',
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

function restCampfire(roster) {
  for (const h of roster) {
    if (h.hp <= 0) h.hp = Math.round(h.maxHp * 0.30);
    else h.hp = Math.min(h.maxHp, h.hp + Math.round(h.maxHp * 0.30));
    h.curMp = Math.min(h.maxMp, h.curMp + Math.round(h.maxMp * 0.25));
  }
}

function runOneGauntlet(cfg) {
  const roles = cfg.turtle ? TURTLE_ROLES : STD_ROLES;
  const roster = roles.map((r, i) => makeHero({
    ...r,
    targetSum: cfg.sum,
    weaponTier: Array.isArray(cfg.wTier) ? cfg.wTier[i] : cfg.wTier,
    armorTier: Array.isArray(cfg.aTier) ? cfg.aTier[i] : cfg.aTier,
  }));

  const stages = [];
  for (let i = 0; i < 7; i++) stages.push(MOB_ENCOUNTERS[Math.floor(Math.random() * MOB_ENCOUNTERS.length)]);
  stages.push(ELITE_ENCOUNTERS[Math.floor(Math.random() * ELITE_ENCOUNTERS.length)]);
  const bossEnc = BOSS_ENCOUNTERS[Math.floor(Math.random() * BOSS_ENCOUNTERS.length)];
  stages.push(bossEnc);

  let cleared = 0;
  let enterBossHpPct = null;
  for (let sIdx = 0; sIdx < stages.length; sIdx++) {
    if (sIdx === 4 || sIdx === 8) restCampfire(roster);
    if (sIdx === 8) {
      const totHp = roster.reduce((a, h) => a + Math.max(0, h.hp), 0);
      const totMax = roster.reduce((a, h) => a + h.maxHp, 0);
      enterBossHpPct = totHp / Math.max(1, totMax);
    }
    const aliveRoster = roster.filter(h => h.hp > 0);
    if (aliveRoster.length === 0) return { cleared, won: false, failAt: stages[sIdx].key, bossKey: bossEnc.key, enterBossHpPct };

    const enc = stages[sIdx];
    const map = buildHexMap(mapDb[enc.mapId]);
    const aUnits = aliveRoster.map((h, i) => ({
      ...h,
      col: ALLY_SPAWNS[i][0],
      row: ALLY_SPAWNS[i][1],
      coord: offsetToCube(ALLY_SPAWNS[i][0], ALLY_SPAWNS[i][1]),
      facing: 0,
    }));
    const eUnits = enc.enemies.map(([mid, c, r], idx) => makeF2Enemy(mid, c, r, idx));
    const b = new BattleSession(map, [...aUnits, ...eUnits], {
      nodeType: enc.nodeType,
      allySquadPolicy: cfg.policy,
      allySquadTempo: cfg.tempo,
      enemySquadPolicy: enc.ePolicy,
      enemySquadTempo: enc.eTempo,
    });
    let steps = 0;
    while (!b.winner && steps < 220) { b.stepTurn(); steps++; }
    // Sync surviving HP/MP back to roster
    for (const h of roster) {
      const u = b.units.find(x => x.id === h.id);
      if (!u || !u.alive) { h.hp = 0; }
      else { h.hp = u.hp; h.curMp = u.curMp; }
    }
    if (b.winner !== 'ally') {
      return { cleared, won: false, failAt: enc.key, bossKey: bossEnc.key, enterBossHpPct };
    }
    cleared++;
  }
  return { cleared, won: true, failAt: null, bossKey: bossEnc.key, enterBossHpPct };
}

if (!isMainThread) {
  const { cfg, runs } = workerData;
  const out = [];
  for (let i = 0; i < runs; i++) out.push(runOneGauntlet(cfg));
  parentPort.postMessage(out);
} else {
  const t0 = Date.now();
  const RUNS_PER_TIER = 100;
  const workers = Math.max(2, Math.min(8, os.cpus().length));
  const TIERS = [
    { label: '全 T1 進場 (裸175｜目標 0%)     ', sum: 175, wTier: 1, aTier: 1, policy: 'focus_support', tempo: 'steady', turtle: false },
    { label: '半 T2 過渡 (裸178｜目標 20-30%) ', sum: 178, wTier: [2, 2, 2, 1, 1], aTier: [2, 2, 1, 1, 1], policy: 'focus_support', tempo: 'steady', turtle: false },
    { label: '全 T2 打磨 (裸182｜目標 40-50%) ', sum: 182, wTier: 2, aTier: 2, policy: 'focus_support', tempo: 'steady', turtle: false },
    { label: '全 T3 掛機 (裸190｜目標 80-90%) ', sum: 190, wTier: 3, aTier: 3, policy: 'focus_support', tempo: 'steady', turtle: false },
    { label: '雙坦雙補 T2 (裸182｜固守對照)   ', sum: 182, wTier: 2, aTier: 2, policy: 'focus_support', tempo: 'fortify', turtle: true },
  ];

  console.log('===========================================================================================');
  console.log('《界門裂隙》第 2 層《密林入侵帶》真實 9 戰連續爬塔模擬（7 小怪 ➔ 1 隨機菁英 ➔ 1 隨機層主）');
  console.log('（每組 100 趟｜跨關繼承血魔｜第 4 戰後與王前各 1 次火堆休整 +30% HP / +25% MP｜含全怪物特性）');
  console.log('===========================================================================================');
  console.log('隊伍階層                        | 全通率 | 均過關/9 | 進王HP% | 死於小怪 | 死於菁英 | 豬公爵勝率 | 巨浪熊勝率');
  console.log('--------------------------------|--------|----------|---------|----------|----------|------------|-----------');

  for (const cfg of TIERS) {
    const perW = Math.floor(RUNS_PER_TIER / workers);
    const rem = RUNS_PER_TIER % workers;
    const promises = Array.from({ length: workers }, (_, wi) => new Promise((res, rej) => {
      const n = perW + (wi < rem ? 1 : 0);
      if (n <= 0) return res([]);
      const w = new Worker(__filename, { workerData: { cfg, runs: n } });
      w.on('message', res);
      w.on('error', rej);
    }));
    const results = (await Promise.all(promises)).flat();
    const won = results.filter(r => r.won).length;
    const avgClr = results.reduce((a, r) => a + r.cleared, 0) / results.length;
    const reachedBoss = results.filter(r => r.enterBossHpPct !== null);
    const avgBossHp = reachedBoss.length ? (reachedBoss.reduce((a, r) => a + r.enterBossHpPct, 0) / reachedBoss.length * 100) : 0;
    const failMob = results.filter(r => r.failAt && r.failAt.startsWith('mob_')).length;
    const failElite = results.filter(r => r.failAt && r.failAt.startsWith('elite_')).length;
    const dukeRuns = reachedBoss.filter(r => r.bossKey === 'boss_duke');
    const bearRuns = reachedBoss.filter(r => r.bossKey === 'boss_bear');
    const dukeWr = dukeRuns.length ? `${Math.round(dukeRuns.filter(r => r.won).length / dukeRuns.length * 100)}%` : '-';
    const bearWr = bearRuns.length ? `${Math.round(bearRuns.filter(r => r.won).length / bearRuns.length * 100)}%` : '-';
    console.log(
      `${cfg.label}| ${String(won + '%').padStart(6)} | ${avgClr.toFixed(2).padStart(8)} | ${String(Math.round(avgBossHp) + '%').padStart(7)} | ${String(failMob + '%').padStart(8)} | ${String(failElite + '%').padStart(8)} | ${dukeWr.padStart(10)} | ${bearWr.padStart(9)}`
    );
  }
  console.log(`\n總耗時：${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
}
