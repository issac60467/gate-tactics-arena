/**
 * Gate Tactics Arena — 0-Token RL Evolver for 5 Thematic Floor 2 NPC Ghost Squads (tierBand: 2)
 * Evolves 5 distinct, Floor-2-proven adventurer squads (avgNakedSum ~175, T2 gear, 1st Milestone Keystones)
 * against Floor 2 monsters (Elites + Bosses + Normal packs) and merges them into npc_ghost_squads.json!
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { SKILL_LIBRARY, loadAll90Skills } from '../web/js/skills_talents.js';
import { buildBehaviorPresetGambits, computeCombatStats, isSkillUsableWithWeapon } from '../web/js/formulas.js';
import { forgeEquipment, makeStarterEquipment } from '../web/js/forge_engine.js';
import { BattleSession } from '../web/js/combat_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'web', 'data');

const rawSkills = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'skills', 'all_90_skills.json'), 'utf8'));
loadAll90Skills(Array.isArray(rawSkills) ? rawSkills : rawSkills.skills);
const mon1 = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'monsters', 'area1_floor1.json'), 'utf8')).monsters;
const mon2 = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'monsters', 'area1_floor2.json'), 'utf8')).monsters;
const monsterDb = Object.fromEntries([...mon1, ...mon2].map(m => [m.id, m]));

const mapDb = {};
for (const fn of ['f2_01_intrusion_road.json', 'f2_02_duke_march.json', 'f2_03_rapid_shallows.json']) {
  mapDb[fn.replace('.json', '')] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor2', fn), 'utf8'));
}

const ALLY_SPAWNS = [[3, 4], [3, 8], [2, 2], [2, 6], [2, 10]];

const F2_ENCOUNTERS = [
  { mapId: 'f2_01_intrusion_road', ePolicy: 'focus_support', eTempo: 'push', enemies: [['bar_dog', 10, 4], ['bar_dog', 10, 8], ['blood_chihuahua', 11, 2], ['blood_chihuahua', 11, 10], ['human_cat_wulala', 12, 6]] },
  { mapId: 'f2_01_intrusion_road', ePolicy: 'focus_dps', eTempo: 'steady', enemies: [['construction_axolotl', 10, 4], ['construction_axolotl', 10, 8], ['longtail_dog', 11, 6], ['glass_cat', 12, 3], ['glass_cat', 12, 9]] },
  { mapId: 'f2_01_intrusion_road', ePolicy: 'focus_dps', eTempo: 'steady', enemies: [['gojo_dog', 11, 6], ['construction_axolotl', 10, 4], ['longtail_dog', 10, 8], ['glass_cat', 12, 3]] },
  { mapId: 'f2_01_intrusion_road', ePolicy: 'focus_support', eTempo: 'push', enemies: [['orange_tiger_dragon', 10, 6], ['bar_dog', 10, 3], ['blood_chihuahua', 11, 9], ['human_cat_wulala', 12, 6]] },
  { mapId: 'f2_02_duke_march', ePolicy: 'focus_dps', eTempo: 'steady', enemies: [['boss_pig_duke', 11, 6], ['construction_axolotl', 10, 4], ['bar_dog', 10, 8], ['human_cat_wulala', 12, 3], ['glass_cat', 12, 9]] },
  { mapId: 'f2_03_rapid_shallows', ePolicy: 'focus_fighter', eTempo: 'push', enemies: [['boss_wave_bear', 11, 6], ['blood_chihuahua', 10, 3], ['longtail_dog', 10, 9], ['glass_cat', 12, 4], ['human_cat_wulala', 12, 8]] },
];

const F2_THEMES = [
  {
    id: 'npc_ghost_f2_shieldbreaker',
    archetype: '破盾重刃衝鋒陣',
    doctrine: 'ambush',
    policy: 'focus_dps',
    tempo: 'push',
    intro_hint: '兩柄泛著魔導光澤的 T2 雙手重刃斜扛肩頭，前排晶岩法坦隨時準備掩護突進——這支深入密林第 2 層的老兵小隊專精拆盾與正面碾壓。',
    roles: [
      { label: '晶岩法坦', weaponType: 'shield_sword', armorClass: 'plate', stats: { STR: 24, AGI: 18, CON: 46, PER: 18, MAG: 38, CHA: 32 }, bm: 'hold_line', disc: 'cautious', idle: 'auto_guard', ks: ['ks_con'], pool: ['晶岩重鎧', '雄心重盾', '守護聖盾', '裂甲重斬', '大地抓握', '庇護法陣'] },
      { label: '破盾重劍', weaponType: 'greatsword', armorClass: 'plate', stats: { STR: 52, AGI: 26, CON: 38, PER: 22, MAG: 16, CHA: 20 }, bm: 'vanguard', disc: 'reckless', idle: 'basic_attack', ks: ['ks_str'], pool: ['新月斬', '裂脈斷生斬', '裂甲重斬', '無畏突進', '重踏', '橫掃千軍'] },
      { label: '斬將重刃', weaponType: 'greatsword', armorClass: 'plate', stats: { STR: 50, AGI: 28, CON: 34, PER: 24, MAG: 18, CHA: 22 }, bm: 'vanguard', disc: 'tactical', idle: 'basic_attack', ks: ['ks_str'], pool: ['裂甲重斬', '裂脈斷生斬', '新月斬', '斬將奪旗', '身先士卒', '無畏突進'] },
      { label: '狙擊弓手', weaponType: 'bow', armorClass: 'leather', stats: { STR: 26, AGI: 34, CON: 22, PER: 52, MAG: 16, CHA: 24 }, bm: 'snipe', disc: 'tactical', idle: 'basic_attack', ks: ['ks_per'], pool: ['穿甲破陣箭', '弱點穿甲狙擊', '散射箭雨', '疾風後跳射', '破陣弩'] },
      { label: '聖光神官', weaponType: 'staff', armorClass: 'robe', stats: { STR: 14, AGI: 22, CON: 28, PER: 22, MAG: 36, CHA: 54 }, bm: 'support', disc: 'cautious', idle: 'standby', ks: ['ks_cha'], pool: ['聖光治癒', '生命禱言', '守護聖盾', '淨化術', '庇護法陣', '裂隙奧彈'] },
    ],
  },
  {
    id: 'npc_ghost_f2_arcane_battery',
    archetype: '魔鎧雙法轟炸陣',
    doctrine: 'scout',
    policy: 'max_damage',
    tempo: 'steady',
    intro_hint: '法陣微光在營火四周隱約流轉，重盾法坦護著兩名高魔導師靜待敵軍踏入射程——一旦讓他們鋪開增幅陣與重詠唱，整片戰場都會化作焦土。',
    roles: [
      { label: '誓約盾坦', weaponType: 'shield_sword', armorClass: 'plate', stats: { STR: 26, AGI: 18, CON: 48, PER: 20, MAG: 24, CHA: 40 }, bm: 'hold_line', disc: 'cautious', idle: 'auto_guard', ks: ['ks_con'], pool: ['雄心重盾', '庇護法陣', '晶岩重鎧', '裂甲重斬', '卸力', '守護聖盾'] },
      { label: '副盾控場', weaponType: 'polearm', armorClass: 'plate', stats: { STR: 40, AGI: 26, CON: 42, PER: 22, MAG: 22, CHA: 24 }, bm: 'hold_line', disc: 'tactical', idle: 'auto_guard', ks: ['ks_con'], pool: ['裂甲重斬', '鐵山靠', '鉤索鎖鏈', '重踏', '新月斬'] },
      { label: '冰雷導師', weaponType: 'staff', armorClass: 'robe', stats: { STR: 14, AGI: 26, CON: 24, PER: 26, MAG: 54, CHA: 32 }, bm: 'snipe', disc: 'cautious', idle: 'basic_attack', ks: ['ks_mag'], pool: ['暴風雪', '冰霜禁錮', '裂隙奧彈', '奧術增幅陣', '雷獄', '冥想'] },
      { label: '烈焰術士', weaponType: 'staff', armorClass: 'robe', stats: { STR: 14, AGI: 24, CON: 26, PER: 24, MAG: 56, CHA: 32 }, bm: 'kite', disc: 'tactical', idle: 'basic_attack', ks: ['ks_mag'], pool: ['裂隙奧彈', '紅蓮煉獄', '隕星', '裂隙風暴', '奧術增幅陣', '鏡花水月'] },
      { label: '聖光神官', weaponType: 'staff', armorClass: 'robe', stats: { STR: 14, AGI: 22, CON: 28, PER: 22, MAG: 34, CHA: 56 }, bm: 'support', disc: 'cautious', idle: 'standby', ks: ['ks_cha'], pool: ['聖光治癒', '守護聖盾', '淨化術', '生命禱言', '戰術授能'] },
    ],
  },
  {
    id: 'npc_ghost_f2_blood_reapers',
    archetype: '嗜血雙刺收割組',
    doctrine: 'ambush',
    policy: 'focus_support',
    tempo: 'push',
    intro_hint: '兩名高速刺客早已借著密林灌木隱匿行蹤，搭配前排長槍與重刃強行撕開防線，專斬對方後排補師與詠唱法師。',
    roles: [
      { label: '開團重刃', weaponType: 'greatsword', armorClass: 'plate', stats: { STR: 48, AGI: 26, CON: 40, PER: 22, MAG: 16, CHA: 24 }, bm: 'vanguard', disc: 'tactical', idle: 'basic_attack', ks: ['ks_str'], pool: ['無畏突進', '裂甲重斬', '新月斬', '裂脈斷生斬', '重踏'] },
      { label: '反隱長槍', weaponType: 'polearm', armorClass: 'leather', stats: { STR: 42, AGI: 34, CON: 34, PER: 30, MAG: 14, CHA: 20 }, bm: 'hold_line', disc: 'tactical', idle: 'basic_attack', ks: ['ks_str'], pool: ['裂甲重斬', '鉤索鎖鏈', '新月斬', '鐵山靠', '過肩摔'] },
      { label: '影襲毒刺', weaponType: 'dagger', armorClass: 'leather', stats: { STR: 28, AGI: 54, CON: 24, PER: 36, MAG: 14, CHA: 18 }, bm: 'flank', disc: 'reckless', idle: 'basic_attack', ks: ['ks_agi'], pool: ['見血封喉', '毒刃', '暗影潛行', '過肩摔', '追殺印記'] },
      { label: '割喉刺客', weaponType: 'dagger', armorClass: 'leather', stats: { STR: 30, AGI: 52, CON: 24, PER: 38, MAG: 14, CHA: 18 }, bm: 'flank', disc: 'tactical', idle: 'basic_attack', ks: ['ks_agi'], pool: ['見血封喉', '毒刃', '暗影潛行', '梯雲蹤', '鐵山靠'] },
      { label: '戰地醫官', weaponType: 'staff', armorClass: 'robe', stats: { STR: 14, AGI: 28, CON: 26, PER: 24, MAG: 34, CHA: 50 }, bm: 'support', disc: 'cautious', idle: 'basic_attack', ks: ['ks_cha'], pool: ['聖光治癒', '守護聖盾', '淨化術', '裂隙奧彈', '鏡花水月'] },
    ],
  },
  {
    id: 'npc_ghost_f2_highground_hawks',
    archetype: '鷹眼雙狙壓制隊',
    doctrine: 'scout',
    policy: 'focus_dps',
    tempo: 'steady',
    intro_hint: '兩張精鍛長弓早早佔據制高點，搭配重盾與水霧掩護，無論敵方是遠程法師還是重裝突進都會在半途被穿甲箭雨點名。',
    roles: [
      { label: '鋼鐵重盾', weaponType: 'shield_sword', armorClass: 'plate', stats: { STR: 28, AGI: 18, CON: 50, PER: 20, MAG: 22, CHA: 38 }, bm: 'hold_line', disc: 'cautious', idle: 'auto_guard', ks: ['ks_con'], pool: ['雄心重盾', '守護聖盾', '晶岩重鎧', '裂甲重斬', '卸力'] },
      { label: '護衛長槍', weaponType: 'polearm', armorClass: 'plate', stats: { STR: 44, AGI: 28, CON: 38, PER: 26, MAG: 16, CHA: 22 }, bm: 'hold_line', disc: 'tactical', idle: 'auto_guard', ks: ['ks_con'], pool: ['裂甲重斬', '鐵山靠', '新月斬', '鉤索鎖鏈', '重踏'] },
      { label: '穿甲神狙', weaponType: 'bow', armorClass: 'leather', stats: { STR: 28, AGI: 36, CON: 22, PER: 54, MAG: 16, CHA: 20 }, bm: 'snipe', disc: 'cautious', idle: 'basic_attack', ks: ['ks_per'], pool: ['弱點穿甲狙擊', '穿甲破陣箭', '散射箭雨', '疾風後跳射', '破陣弩'] },
      { label: '游擊箭師', weaponType: 'bow', armorClass: 'leather', stats: { STR: 26, AGI: 40, CON: 22, PER: 50, MAG: 16, CHA: 22 }, bm: 'kite', disc: 'tactical', idle: 'basic_attack', ks: ['ks_per'], pool: ['疾風後跳射', '散射箭雨', '穿甲破陣箭', '弱點穿甲狙擊', '獵人印記'] },
      { label: '水霧祭司', weaponType: 'staff', armorClass: 'robe', stats: { STR: 14, AGI: 24, CON: 28, PER: 22, MAG: 36, CHA: 52 }, bm: 'support', disc: 'cautious', idle: 'standby', ks: ['ks_cha'], pool: ['聖光治癒', '庇護法陣', '鏡花水月', '淨化術', '守護聖盾'] },
    ],
  },
  {
    id: 'npc_ghost_f2_iron_command',
    archetype: '鐵血統帥雙坦陣',
    doctrine: 'cooperate',
    policy: 'focus_fighter',
    tempo: 'fortify',
    intro_hint: '雙重盾與統帥旗幟結成密不透風的圓陣，前排穩健反制消耗、後排持續奶盾與奧術支援——是第 2 層最難啃下的持久戰鐵板隊。',
    roles: [
      { label: '大盾壁壘', weaponType: 'shield_sword', armorClass: 'plate', stats: { STR: 28, AGI: 18, CON: 52, PER: 20, MAG: 22, CHA: 36 }, bm: 'hold_line', disc: 'cautious', idle: 'auto_guard', ks: ['ks_con'], pool: ['雄心重盾', '晶岩重鎧', '守護聖盾', '裂甲重斬', '卸力'] },
      { label: '統帥重劍', weaponType: 'greatsword', armorClass: 'plate', stats: { STR: 48, AGI: 24, CON: 42, PER: 22, MAG: 16, CHA: 24 }, bm: 'vanguard', disc: 'tactical', idle: 'basic_attack', ks: ['ks_str'], pool: ['裂甲重斬', '身先士卒', '斬將奪旗', '新月斬', '合擊號令', '裂脈斷生斬'] },
      { label: '魔劍鬥士', weaponType: 'shield_sword', armorClass: 'plate', stats: { STR: 34, AGI: 22, CON: 40, PER: 20, MAG: 38, CHA: 22 }, bm: 'vanguard', disc: 'tactical', idle: 'auto_guard', ks: ['ks_con'], pool: ['炎鎧魔劍', '晶岩重鎧', '裂焰重斬', '裂甲重斬', '卸力'] },
      { label: '控場導師', weaponType: 'staff', armorClass: 'robe', stats: { STR: 14, AGI: 24, CON: 26, PER: 26, MAG: 52, CHA: 34 }, bm: 'snipe', disc: 'cautious', idle: 'basic_attack', ks: ['ks_mag'], pool: ['冰霜禁錮', '裂隙奧彈', '暴風雪', '淨水潮汐', '鏡花水月'] },
      { label: '大聖官', weaponType: 'staff', armorClass: 'robe', stats: { STR: 14, AGI: 22, CON: 30, PER: 20, MAG: 34, CHA: 56 }, bm: 'support', disc: 'cautious', idle: 'standby', ks: ['ks_cha'], pool: ['聖光治癒', '生命禱言', '庇護法陣', '守護聖盾', '淨化術'] },
    ],
  },
];

function getSkillByName(name) {
  return SKILL_LIBRARY.find(s => s.name === name);
}

function buildHeroUnit(role, skillNames, idx) {
  const eq = makeStarterEquipment(role.weaponType, role.armorClass);
  eq.weapon = forgeEquipment({ slot: 'weapon', tier: 2, weaponType: role.weaponType });
  eq.armor = forgeEquipment({ slot: 'armor', tier: 2, armorClass: role.armorClass });
  const effStats = { ...role.stats };
  const extraDer = {};
  for (const item of Object.values(eq)) {
    if (!item) continue;
    if (item.baseStat) effStats[item.baseStat.key] = Math.min(150, (effStats[item.baseStat.key] || 0) + item.baseStat.val);
    for (const [dk, dv] of Object.entries(item.derivedBonuses || {})) extraDer[dk] = (extraDer[dk] || 0) + dv;
  }
  const derived = computeCombatStats(effStats);
  for (const [dk, dv] of Object.entries(extraDer)) {
    if (typeof derived[dk] === 'number') derived[dk] = dk.includes('pct') || dk === 'crit_rate' ? Number((derived[dk] + dv).toFixed(1)) : Math.round(derived[dk] + dv);
  }
  if (role.weaponType === 'shield_sword') derived.block_pct = Number(Math.min(80, derived.block_pct + 8).toFixed(1));
  const skills = skillNames.map(getSkillByName).filter(Boolean).filter(s => isSkillUsableWithWeapon(s, role.weaponType)).map(s => {
    const c = { ...s };
    if (role.weaponType === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
    return c;
  });
  const [col, row] = ALLY_SPAWNS[idx];
  return {
    id: `h_${idx}`,
    name: role.label,
    faction: 'ally',
    col, row,
    coord: offsetToCube(col, row),
    facing: 0,
    hp: derived.max_hp,
    maxHp: derived.max_hp,
    curMp: derived.max_mp,
    movePoints: derived.move_points,
    weaponType: role.weaponType,
    equipment: eq,
    baseStats: { ...role.stats },
    derived,
    keystones: role.ks || [],
    behaviorMode: role.bm,
    survivalDiscipline: role.disc,
    idleAction: role.idle,
    skills,
    gambits: buildBehaviorPresetGambits(skills, role.bm),
  };
}

function buildMonsterUnit(mid, col, row, idx) {
  const m = monsterDb[mid];
  const bs = m.stats || m.baseStats;
  const derived = computeCombatStats(bs);
  return {
    ...m,
    id: `${mid}_${idx}`,
    faction: 'enemy',
    col, row,
    coord: offsetToCube(col, row),
    facing: 3,
    hp: derived.max_hp,
    maxHp: derived.max_hp,
    curMp: derived.max_mp,
    movePoints: derived.move_points,
    baseStats: { ...bs },
    derived,
    boss: mid.startsWith('boss_'),
    elite: mid === 'gojo_dog' || mid === 'orange_tiger_dragon',
  };
}

function evaluateThemeGenome(theme, genome) {
  let wins = 0;
  let aliveSum = 0;
  let hpPctSum = 0;
  let total = 0;
  for (let rep = 0; rep < 2; rep++) {
    for (const enc of F2_ENCOUNTERS) {
      const map = buildHexMap(mapDb[enc.mapId]);
      const allies = theme.roles.map((r, i) => buildHeroUnit(r, genome.skills[i], i));
      const enemies = enc.enemies.map(([mid, c, r], i) => buildMonsterUnit(mid, c, r, i));
      const b = new BattleSession(map, [...allies, ...enemies], {
        allySquadPolicy: genome.policy,
        allySquadTempo: genome.tempo,
        enemySquadPolicy: enc.ePolicy,
        enemySquadTempo: enc.eTempo,
      });
      for (let t = 0; t < 180 && !b.winner; t++) b.stepTurn();
      total++;
      if (b.winner === 'ally') {
        wins++;
        const aList = b.units.filter(u => u.faction === 'ally' && !u.isSummon);
        aliveSum += aList.filter(u => u.alive).length;
        hpPctSum += aList.reduce((s, u) => s + Math.max(0, u.hp) / Math.max(1, u.maxHp), 0) / 5;
      }
    }
  }
  const winRate = wins / total;
  const avgAlive = aliveSum / Math.max(1, wins);
  const avgHp = hpPctSum / Math.max(1, wins);
  return { fitness: winRate * 100 + avgAlive * 4 + avgHp * 15, winRate, avgAlive };
}

function sampleUnique(arr, n) {
  const copy = [...arr];
  const out = [];
  while (out.length < n && copy.length > 0) {
    out.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
  }
  return out;
}

if (!isMainThread) {
  const { theme } = workerData;
  const policies = ['focus_dps', 'focus_support', 'focus_fighter', 'max_damage'];
  const tempos = ['push', 'steady', 'fortify'];
  let best = null;
  let pop = Array.from({ length: 14 }, () => ({
    policy: Math.random() < 0.6 ? theme.policy : policies[Math.floor(Math.random() * policies.length)],
    tempo: Math.random() < 0.6 ? theme.tempo : tempos[Math.floor(Math.random() * tempos.length)],
    skills: theme.roles.map(r => sampleUnique(r.pool, Math.min(3, r.pool.length))),
  }));
  for (let gen = 0; gen < 5; gen++) {
    const scored = pop.map(g => ({ g, res: evaluateThemeGenome(theme, g) })).sort((a, b) => b.res.fitness - a.res.fitness);
    if (!best || scored[0].res.fitness > best.res.fitness) best = scored[0];
    const elites = scored.slice(0, 4).map(x => x.g);
    const nextPop = [...elites];
    while (nextPop.length < 14) {
      const parent = elites[Math.floor(Math.random() * elites.length)];
      const child = {
        policy: Math.random() < 0.2 ? policies[Math.floor(Math.random() * policies.length)] : parent.policy,
        tempo: Math.random() < 0.2 ? tempos[Math.floor(Math.random() * tempos.length)] : parent.tempo,
        skills: parent.skills.map((skList, i) => Math.random() < 0.35 ? sampleUnique(theme.roles[i].pool, Math.min(3, theme.roles[i].pool.length)) : [...skList]),
      };
      nextPop.push(child);
    }
    pop = nextPop;
  }
  const members = theme.roles.map((r, i) => {
    const skillIds = best.g.skills[i].map(n => getSkillByName(n)?.id).filter(Boolean);
    return {
      name: '陌生冒險家',
      weaponType: r.weaponType,
      armorClass: r.armorClass,
      behaviorMode: r.bm,
      survivalDiscipline: r.disc,
      idleAction: r.idle,
      stats: r.stats,
      skillIds,
      keystones: r.ks || [],
    };
  });
  const avgNakedSum = Math.round(theme.roles.reduce((s, r) => s + Object.values(r.stats).reduce((a, b) => a + b, 0), 0) / 5);
  parentPort.postMessage({
    squad: {
      id: theme.id,
      tierBand: 2,
      avgNakedSum,
      gearTier: 2,
      archetype: theme.archetype,
      name: theme.archetype,
      doctrine: theme.doctrine,
      squadPolicy: best.g.policy,
      squadTempo: best.g.tempo,
      intro_hint: theme.intro_hint,
      rlWinRateF2: Number((best.res.winRate * 100).toFixed(1)),
      rlAvgAliveF2: Number(best.res.avgAlive.toFixed(2)),
      members,
    },
  });
} else {
  const t0 = Date.now();
  const promises = F2_THEMES.map(theme => new Promise((resolve, reject) => {
    const w = new Worker(__filename, { workerData: { theme } });
    w.on('message', msg => resolve(msg.squad));
    w.on('error', reject);
  }));
  const f2Squads = await Promise.all(promises);
  const outPath = path.join(DATA_DIR, 'ghosts', 'npc_ghost_squads.json');
  const existing = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  const f1Squads = (existing.squads || []).filter(s => (s.tierBand || 1) === 1).map(s => ({ ...s, tierBand: 1 }));
  const merged = {
    version: 'v0.9.13',
    generatedAt: new Date().toISOString(),
    squads: [...f1Squads, ...f2Squads],
  };
  fs.writeFileSync(outPath, JSON.stringify(merged, null, 2), 'utf8');
  console.log(`EVOLVED 5 FLOOR 2 GHOST SQUADS in ${((Date.now() - t0) / 1000).toFixed(1)}s (Total squads: ${merged.squads.length})`);
  for (const sq of f2Squads) {
    console.log(`  [F2] ${sq.archetype} (${sq.squadPolicy}/${sq.squadTempo}) | sum=${sq.avgNakedSum} T${sq.gearTier} | F2 WinRate=${sq.rlWinRateF2}% AvgAlive=${sq.rlAvgAliveF2}`);
  }
}
