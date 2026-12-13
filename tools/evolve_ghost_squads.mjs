/**
 * Gate Tactics Arena — 0-Token RL Evolver for 5 Thematic Floor 1 NPC Ghost Squads
 * Evolves 5 distinct, instructive Floor 1 adventurer squads (stat sum ~130-136)
 * so players can observe & learn real weapon/skill/tactic synergies at campfires!
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { SKILL_LIBRARY, loadAll90Skills } from '../web/js/skills_talents.js';
import { buildBehaviorPresetGambits, computeCombatStats, isSkillUsableWithWeapon } from '../web/js/formulas.js';
import { makeStarterEquipment } from '../web/js/forge_engine.js';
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
for (const fn of ['f1_01_forest_clearing.json', 'f1_02_twin_trails.json', 'f1_03_creek_hill.json']) {
  mapDb[fn.replace('.json', '')] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor1', fn), 'utf8'));
}

const ALLY_SPAWNS = [[3, 4], [3, 8], [2, 2], [2, 6], [2, 10]];

const THEMES = [
  {
    id: 'npc_ghost_iron_bastion',
    archetype: '鐵壁反衝重陣',
    doctrine: 'cooperate',
    policy: 'focus_fighter',
    tempo: 'fortify',
    intro_hint: '營火旁兩名手持重盾與巨劍的壯漢正穩穩卡住隘口，後方長槍與法杖並肩戒備——一看就是擅長「固守誘敵、後手反衝」的老練重裝小隊。',
    roles: [
      { label: '重盾坦', weaponType: 'shield_sword', armorClass: 'plate', stats: { STR: 24, AGI: 15, CON: 36, PER: 15, MAG: 16, CHA: 26 }, bm: 'hold_line', disc: 'cautious', idle: 'auto_guard', pool: ['裂甲重斬', '雄心重盾', '守護聖盾', '重踏', '庇護法陣', '鐵山靠'] },
      { label: '副盾衛', weaponType: 'shield_sword', armorClass: 'plate', stats: { STR: 26, AGI: 16, CON: 34, PER: 15, MAG: 16, CHA: 25 }, bm: 'hold_line', disc: 'tactical', idle: 'auto_guard', pool: ['裂甲重斬', '守護聖盾', '重踏', '身先士卒', '卸力', '鐵山靠'] },
      { label: '重劍戰', weaponType: 'greatsword', armorClass: 'plate', stats: { STR: 36, AGI: 20, CON: 28, PER: 18, MAG: 14, CHA: 16 }, bm: 'vanguard', disc: 'tactical', idle: 'basic_attack', pool: ['新月斬', '無畏突進', '裂甲重斬', '重踏', '卸力'] },
      { label: '元素法', weaponType: 'staff', armorClass: 'robe', stats: { STR: 14, AGI: 20, CON: 20, PER: 20, MAG: 38, CHA: 22 }, bm: 'snipe', disc: 'cautious', idle: 'basic_attack', pool: ['裂隙奧彈', '冰霜禁錮', '奧術增幅陣', '鏡花水月', '冥想'] },
      { label: '聖光補', weaponType: 'staff', armorClass: 'robe', stats: { STR: 14, AGI: 18, CON: 22, PER: 16, MAG: 26, CHA: 36 }, bm: 'support', disc: 'cautious', idle: 'standby', pool: ['聖光治癒', '守護聖盾', '庇護法陣', '淨化術', '裂隙奧彈'] },
    ],
  },
  {
    id: 'npc_ghost_polearm_phalanx',
    archetype: '雙槍穿刺推進隊',
    doctrine: 'scout',
    policy: 'focus_dps',
    tempo: 'push',
    intro_hint: '兩支白蠟長槍斜插在營火旁，這支隊伍陣型極其緊湊，前排盾衛配合長柄雙槍拉出兩格控距防線，專門針對敵方核心強攻拆陣。',
    roles: [
      { label: '重盾坦', weaponType: 'shield_sword', armorClass: 'plate', stats: { STR: 26, AGI: 16, CON: 34, PER: 16, MAG: 16, CHA: 24 }, bm: 'hold_line', disc: 'tactical', idle: 'auto_guard', pool: ['裂甲重斬', '雄心重盾', '守護聖盾', '重踏', '身先士卒'] },
      { label: '長槍手', weaponType: 'polearm', armorClass: 'leather', stats: { STR: 34, AGI: 26, CON: 24, PER: 20, MAG: 14, CHA: 16 }, bm: 'hold_line', disc: 'tactical', idle: 'basic_attack', pool: ['新月斬', '裂甲重斬', '鐵山靠', '過肩摔', '鉤索鎖鏈', '卸力'] },
      { label: '副長槍', weaponType: 'polearm', armorClass: 'leather', stats: { STR: 32, AGI: 28, CON: 22, PER: 22, MAG: 14, CHA: 16 }, bm: 'vanguard', disc: 'reckless', idle: 'basic_attack', pool: ['新月斬', '裂甲重斬', '無畏突進', '鉤索鎖鏈', '鐵山靠'] },
      { label: '重劍戰', weaponType: 'greatsword', armorClass: 'plate', stats: { STR: 36, AGI: 20, CON: 28, PER: 18, MAG: 14, CHA: 16 }, bm: 'vanguard', disc: 'tactical', idle: 'basic_attack', pool: ['新月斬', '無畏突進', '裂甲重斬', '重踏'] },
      { label: '聖光補', weaponType: 'staff', armorClass: 'robe', stats: { STR: 14, AGI: 20, CON: 20, PER: 18, MAG: 26, CHA: 36 }, bm: 'support', disc: 'cautious', idle: 'basic_attack', pool: ['聖光治癒', '守護聖盾', '裂隙奧彈', '淨化術', '庇護法陣'] },
    ],
  },
  {
    id: 'npc_ghost_shadow_venom',
    archetype: '暗林毒刃奇襲隊',
    doctrine: 'ambush',
    policy: 'focus_support',
    tempo: 'push',
    intro_hint: '營火旁的兩道輕甲身影將斗篷壓得很低，短匕泛著幽綠微光，眼神直勾勾盯著你們隊伍裡最脆弱的後排補師。',
    roles: [
      { label: '重劍戰', weaponType: 'greatsword', armorClass: 'plate', stats: { STR: 36, AGI: 22, CON: 28, PER: 18, MAG: 14, CHA: 16 }, bm: 'vanguard', disc: 'reckless', idle: 'basic_attack', pool: ['無畏突進', '新月斬', '裂甲重斬', '重踏'] },
      { label: '雙匕刺', weaponType: 'dagger', armorClass: 'leather', stats: { STR: 24, AGI: 38, CON: 18, PER: 28, MAG: 12, CHA: 14 }, bm: 'flank', disc: 'tactical', idle: 'basic_attack', pool: ['毒刃', '暗影潛行', '過肩摔', '卸力', '鐵山靠'] },
      { label: '影匕二', weaponType: 'dagger', armorClass: 'leather', stats: { STR: 22, AGI: 38, CON: 18, PER: 30, MAG: 12, CHA: 14 }, bm: 'flank', disc: 'reckless', idle: 'basic_attack', pool: ['毒刃', '暗影潛行', '鉤索鎖鏈', '過肩摔', '卸力'] },
      { label: '長槍手', weaponType: 'polearm', armorClass: 'leather', stats: { STR: 32, AGI: 26, CON: 24, PER: 20, MAG: 14, CHA: 16 }, bm: 'hold_line', disc: 'tactical', idle: 'auto_guard', pool: ['裂甲重斬', '新月斬', '鉤索鎖鏈', '鐵山靠'] },
      { label: '聖光補', weaponType: 'staff', armorClass: 'robe', stats: { STR: 14, AGI: 20, CON: 20, PER: 18, MAG: 26, CHA: 36 }, bm: 'support', disc: 'cautious', idle: 'basic_attack', pool: ['聖光治癒', '守護聖盾', '鏡花水月', '裂隙奧彈'] },
    ],
  },
  {
    id: 'npc_ghost_ranger_volley',
    archetype: '高台箭雨風箏隊',
    doctrine: 'scout',
    policy: 'focus_dps',
    tempo: 'steady',
    intro_hint: '兩名背著戰弓的遊俠正佔據林道高處警戒，目光極其銳利——他們擅長靠遠距狙擊與後跳風箏，把靠近的近戰放血放乾。',
    roles: [
      { label: '重盾坦', weaponType: 'shield_sword', armorClass: 'plate', stats: { STR: 24, AGI: 16, CON: 36, PER: 16, MAG: 16, CHA: 24 }, bm: 'hold_line', disc: 'cautious', idle: 'auto_guard', pool: ['裂甲重斬', '雄心重盾', '守護聖盾', '重踏', '庇護法陣'] },
      { label: '游擊弓', weaponType: 'bow', armorClass: 'leather', stats: { STR: 22, AGI: 32, CON: 18, PER: 38, MAG: 12, CHA: 14 }, bm: 'kite', disc: 'tactical', idle: 'basic_attack', pool: ['疾風後跳射', '散射箭雨', '弱點穿甲狙擊', '凌空射擊', '穿甲破陣箭'] },
      { label: '神射手', weaponType: 'bow', armorClass: 'leather', stats: { STR: 24, AGI: 28, CON: 18, PER: 40, MAG: 12, CHA: 14 }, bm: 'snipe', disc: 'cautious', idle: 'basic_attack', pool: ['弱點穿甲狙擊', '穿甲破陣箭', '散射箭雨', '疾風後跳射', '凌空射擊'] },
      { label: '元素法', weaponType: 'staff', armorClass: 'robe', stats: { STR: 14, AGI: 20, CON: 20, PER: 22, MAG: 36, CHA: 22 }, bm: 'snipe', disc: 'cautious', idle: 'basic_attack', pool: ['裂隙奧彈', '冰霜禁錮', '奧術增幅陣', '鏡花水月', '束縛陷阱'] },
      { label: '聖光補', weaponType: 'staff', armorClass: 'robe', stats: { STR: 14, AGI: 18, CON: 20, PER: 18, MAG: 26, CHA: 36 }, bm: 'support', disc: 'cautious', idle: 'standby', pool: ['聖光治癒', '守護聖盾', '庇護法陣', '淨化術', '裂隙奧彈'] },
    ],
  },
  {
    id: 'npc_ghost_arcane_coven',
    archetype: '奧術法陣共鳴隊',
    doctrine: 'cooperate',
    policy: 'max_damage',
    tempo: 'steady',
    intro_hint: '營火周圍隱隱浮現淡藍色的魔導微光，兩名元素法師與聖光祭司正低聲核對法陣距離，顯然是一支以法陣增幅與控場見長的魔導小隊。',
    roles: [
      { label: '重盾坦', weaponType: 'shield_sword', armorClass: 'plate', stats: { STR: 24, AGI: 16, CON: 36, PER: 16, MAG: 16, CHA: 24 }, bm: 'hold_line', disc: 'cautious', idle: 'auto_guard', pool: ['裂甲重斬', '雄心重盾', '守護聖盾', '重踏', '庇護法陣'] },
      { label: '重劍戰', weaponType: 'greatsword', armorClass: 'plate', stats: { STR: 34, AGI: 20, CON: 28, PER: 18, MAG: 14, CHA: 18 }, bm: 'vanguard', disc: 'tactical', idle: 'auto_guard', pool: ['新月斬', '裂甲重斬', '無畏突進', '卸力', '重踏'] },
      { label: '元素法', weaponType: 'staff', armorClass: 'robe', stats: { STR: 12, AGI: 20, CON: 20, PER: 20, MAG: 38, CHA: 24 }, bm: 'snipe', disc: 'cautious', idle: 'basic_attack', pool: ['裂隙奧彈', '奧術增幅陣', '冰霜禁錮', '鏡花水月', '冥想'] },
      { label: '冰霧法', weaponType: 'staff', armorClass: 'robe', stats: { STR: 12, AGI: 22, CON: 20, PER: 20, MAG: 36, CHA: 24 }, bm: 'kite', disc: 'cautious', idle: 'basic_attack', pool: ['冰霜禁錮', '鏡花水月', '裂隙奧彈', '束縛陷阱', '奧術增幅陣'] },
      { label: '聖光補', weaponType: 'staff', armorClass: 'robe', stats: { STR: 14, AGI: 18, CON: 20, PER: 16, MAG: 28, CHA: 36 }, bm: 'support', disc: 'cautious', idle: 'basic_attack', pool: ['聖光治癒', '庇護法陣', '守護聖盾', '淨化術', '裂隙奧彈'] },
    ],
  },
];

const findSkill = name => ({ ...SKILL_LIBRARY.find(s => s.name === name) });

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
    personalities: [], keystones: [], behaviorMode: bm, skills, gambits: buildBehaviorPresetGambits(bm, skills),
  };
}

function buildSquadUnits(theme, skillPicks) {
  return theme.roles.map((r, i) => {
    const equipment = makeStarterEquipment(r.weaponType, r.armorClass);
    const derived = computeCombatStats(r.stats);
    if (r.weaponType === 'shield_sword') derived.block_pct = Number(Math.min(80, derived.block_pct + 8).toFixed(1));
    const skills = skillPicks[i].map(n => {
      const c = findSkill(n);
      if (r.weaponType === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
      return c;
    });
    return {
      id: `g_${i}`, name: r.label, faction: 'ally', weaponType: r.weaponType,
      appearance: { weaponType: r.weaponType, armorType: r.armorClass },
      col: ALLY_SPAWNS[i][0], row: ALLY_SPAWNS[i][1], coord: offsetToCube(ALLY_SPAWNS[i][0], ALLY_SPAWNS[i][1]), facing: 0,
      hp: derived.max_hp, maxHp: derived.max_hp, curMp: derived.max_mp, maxMp: derived.max_mp,
      movePoints: derived.move_points, boss: false,
      baseStats: { ...r.stats }, derived, equipment, personalities: [], keystones: [],
      behaviorMode: r.bm, survivalDiscipline: r.disc, idleAction: r.idle,
      skills, gambits: buildBehaviorPresetGambits(r.bm, skills),
    };
  });
}

function evalCandidate(theme, skillPicks, trials = 8) {
  const encounters = [
    { mapId: 'f1_02_twin_trails', nodeType: 'battle', enemies: [['v1_knight_boar', 10, 5], ['mon_boar', 10, 8], ['v1_mage_cat', 11, 3], ['v1_rogue_cat_girl', 11, 9], ['mon_axolotl', 12, 6]] },
    { mapId: 'f1_03_creek_hill', nodeType: 'elite', enemies: [['elite_scissor_hand', 10, 6], ['v1_knight_boar', 10, 3], ['v1_mage_cat', 11, 9], ['v1_rogue_cat_girl', 11, 4]] },
  ];
  let wins = 0, aliveSum = 0, total = 0;
  for (const enc of encounters) {
    for (let t = 0; t < trials; t++) {
      const map = buildHexMap(mapDb[enc.mapId]);
      const allies = buildSquadUnits(theme, skillPicks);
      const enemies = enc.enemies.map(([mid, c, r], idx) => makeEnemy(mid, c, r, idx));
      const b = new BattleSession(map, [...allies, ...enemies], {
        nodeType: enc.nodeType,
        allySquadPolicy: theme.policy,
        allySquadTempo: theme.tempo,
      });
      let s = 0;
      while (!b.winner && s < 200) { b.stepTurn(); s++; }
      total++;
      if (b.winner === 'ally') {
        wins++;
        aliveSum += b.units.filter(u => u.faction === 'ally' && !u.isSummon && u.alive).length;
      }
    }
  }
  return { wr: wins / total, avgAlive: wins > 0 ? aliveSum / wins : 0, score: (wins / total) * 100 + (wins > 0 ? (aliveSum / wins) * 5 : 0) };
}

function sampleSkills(pool) {
  const arr = [...pool].sort(() => Math.random() - 0.5);
  return arr.slice(0, 3);
}

if (!isMainThread) {
  const { themeIdx } = workerData;
  const theme = THEMES[themeIdx];
  let bestPicks = theme.roles.map(r => r.pool.slice(0, 3));
  let bestEval = evalCandidate(theme, bestPicks, 6);
  // 18 rounds of evolutionary mutation per theme
  for (let gen = 0; gen < 18; gen++) {
    const cand = bestPicks.map((p, idx) => Math.random() < 0.45 ? sampleSkills(theme.roles[idx].pool) : [...p]);
    const ev = evalCandidate(theme, cand, 6);
    if (ev.score > bestEval.score) {
      bestPicks = cand;
      bestEval = ev;
    }
  }
  const verified = evalCandidate(theme, bestPicks, 25); // 50-battle verification
  parentPort.postMessage({ themeIdx, bestPicks, verified });
} else {
  const t0 = Date.now();
  const results = [];
  await new Promise((resolve, reject) => {
    let done = 0;
    for (let i = 0; i < THEMES.length; i++) {
      const w = new Worker(__filename, { workerData: { themeIdx: i } });
      w.on('message', m => results.push(m));
      w.on('error', reject);
      w.on('exit', () => { if (++done === THEMES.length) resolve(); });
    }
  });
  results.sort((a, b) => a.themeIdx - b.themeIdx);
  const squads = results.map(r => {
    const th = THEMES[r.themeIdx];
    console.log(`✅ 【${th.archetype}】(${th.policy}/${th.tempo}) | 50場驗證勝率 ${(r.verified.wr * 100).toFixed(1)}% | 均活 ${r.verified.avgAlive.toFixed(2)}`);
    return {
      id: th.id,
      archetype: th.archetype,
      doctrine: th.doctrine,
      squadPolicy: th.policy,
      squadTempo: th.tempo,
      intro_hint: th.intro_hint,
      members: th.roles.map((role, i) => ({
        name: '陌生冒險家',
        roleHint: role.label,
        weaponType: role.weaponType,
        armorClass: role.armorClass,
        behaviorMode: role.bm,
        survivalDiscipline: role.disc,
        idleAction: role.idle,
        stats: role.stats,
        skillIds: r.bestPicks[i].map(n => findSkill(n).id),
        skillNames: r.bestPicks[i],
      })),
    };
  });
  const out = { version: '2.0', tier: 'area1_floor1', squads };
  fs.writeFileSync(path.join(DATA_DIR, 'ghosts', 'npc_ghost_squads.json'), JSON.stringify(out, null, 2), 'utf8');
  console.log(`\n已寫入 web/data/ghosts/npc_ghost_squads.json（5 支特色教學幽靈隊）｜耗時 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
