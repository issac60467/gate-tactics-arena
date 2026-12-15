/**
 * Gate Tactics Arena — 3-Tier Floor NPC Ghost Squad Generator (0-Token, 4-Core Parallel)
 * Generates 15 strictly player-legal ghost squads per floor (F1 & F2 = 30 total):
 *   - 7 Low-Tier Tower Squads  (F1: 145-158 T0+T1 | F2: 163-172 T1 peak)
 *   - 5 Mid-Tier Tower Squads  (F1: 159-168 T1    | F2: 173-178 T1/T2 mixed)
 *   - 2 High-Tier Tower Squads (F1: 169-175 T1max | F2: 179-182 T2 peak)
 *   - 1 High-Tier Anti-Tower PvP Hunter (co-evolved against the 14 Tower squads on campfire map under worn HP/MP!)
 * Every squad is verified under worn campfire entry HP/MP (65-85% HP, 70-90% MP) and 100% passes assertPlayerLegality().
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
  computeCombatStats,
} from '../web/js/formulas.js';
import { WEAPON_SUBTYPES, forgeEquipment, makeStarterEquipment } from '../web/js/forge_engine.js';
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

const rawSkills = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'skills', 'all_90_skills.json'), 'utf8'));
loadAll90Skills(Array.isArray(rawSkills) ? rawSkills : rawSkills.skills);

const f1MonDb = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'monsters', 'area1_floor1.json'), 'utf8')).monsters;
const f2MonDb = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'monsters', 'area1_floor2.json'), 'utf8')).monsters;
const mapCampfire = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'map_campfire_rest.json'), 'utf8'));
const mapF1Clear = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor1', 'f1_01_forest_clearing.json'), 'utf8'));
const mapF1Boss = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor1', 'f1_boss_oathwood_den.json'), 'utf8'));
const mapF2Road = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor2', 'f2_01_intrusion_road.json'), 'utf8'));
const mapF2Duke = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor2', 'f2_02_duke_march.json'), 'utf8'));
const mapF2Bear = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor2', 'f2_03_rapid_shallows.json'), 'utf8'));

const PVE_TESTS_BY_FLOOR = {
  1: [
    { map: mapF1Clear, monDb: f1MonDb, enemies: ['v1_knight_boar', 'v1_mage_cat', 'v1_rogue_cat_girl', 'mon_axolotl'] },
    { map: mapF1Clear, monDb: f1MonDb, enemies: ['scissor_hand', 'v1_knight_boar', 'mon_axolotl', 'v1_mage_cat'] },
    { map: mapF1Boss, monDb: f1MonDb, enemies: ['boss_oathwood_mad_dog', 'v1_knight_boar', 'mon_axolotl', 'enemy_oathwood_pup'] },
  ],
  2: [
    { map: mapF2Road, monDb: f2MonDb, enemies: ['elite_gojo_dog', 'construction_axolotl', 'human_cat_wulala', 'bar_dog', 'blood_chihuahua'] },
    { map: mapF2Road, monDb: f2MonDb, enemies: ['elite_orange_tiger_dragon', 'construction_axolotl', 'human_cat_wulala', 'glass_cat', 'longtail_dog'] },
    { map: mapF2Duke, monDb: f2MonDb, enemies: ['boss_pig_duke', 'construction_axolotl', 'human_cat_wulala', 'bar_dog', 'longtail_dog'] },
    { map: mapF2Bear, monDb: f2MonDb, enemies: ['boss_wave_bear', 'blood_chihuahua', 'longtail_dog', 'glass_cat', 'human_cat_wulala'] },
  ],
};

// 9 clean archetypes (Ranger removed)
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

const POLICIES = ['balanced', 'focus_dps', 'protect_core', 'aoe_pressure'];
const TEMPOS = ['steady', 'blitz', 'turtle'];
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

// 14 diverse Tower-Climbing templates per floor (7 Low, 5 Mid, 2 High)
function getTowerTemplates(floor) {
  const fTag = `第 ${floor} 層`;
  const lowRange = floor === 1 ? [145, 158] : [163, 172];
  const midRange = floor === 1 ? [159, 168] : [173, 178];
  const highRange = floor === 1 ? [169, 175] : [179, 182];
  const lowGear = floor === 1
    ? { gearTier: 1, gearMode: 'f1_low_t0_t1', slotTiers: { weapon: 1, armor: 1, helmet: 0, boots: 0, accessory: 0 } }
    : { gearTier: 1, gearMode: 'prev_max', slotTiers: { weapon: 1, armor: 1, helmet: 1, boots: 1, accessory: 1 } };
  const midGear = floor === 1
    ? { gearTier: 1, gearMode: 'f1_mid_t1', slotTiers: { weapon: 1, armor: 1, helmet: 1, boots: 1, accessory: 1 } }
    : { gearTier: 2, gearMode: 'mixed', slotTiers: { weapon: 2, armor: 2, helmet: 1, boots: 1, accessory: 2 } };
  const highGear = { gearTier: floor, gearMode: 'cur_max', slotTiers: { weapon: floor, armor: floor, helmet: floor, boots: floor, accessory: floor } };

  return [
    // === 7 Low-Tier Tower Squads ===
    { idx: 1, tierBand: 'low', statRange: lowRange, ...lowGear, archetype: '鐵盾開荒新兵團', doctrine: 'cooperate', policy: 'protect_core', tempo: 'steady', roles: ['重坦', '戰刃', '長柄', '聖補', '射手'], hint: `五名裝備略顯斑駁的新銳冒險者正在火堆旁檢修盾牌，看來剛踏入${fTag}不久，陣型中規中矩。` },
    { idx: 2, tierBand: 'low', statRange: lowRange, ...lowGear, archetype: '林間巡邏戰槍隊', doctrine: 'cooperate', policy: 'focus_dps', tempo: 'steady', roles: ['長柄', '長柄', '重坦', '聖補', '砲法'], hint: `兩柄長槍交錯架在營火旁，後方牧師正替前排包紮，是標準的${fTag}穩紮穩打探索編制。` },
    { idx: 3, tierBand: 'low', statRange: lowRange, ...lowGear, archetype: '火石法導見習組', doctrine: 'cooperate', policy: 'aoe_pressure', tempo: 'steady', roles: ['法坦', '砲法', '重坦', '聖補', '射手'], hint: `營地邊緣飄著淡薄的奧術餘燼，法坦守在最外側警戒，是一支還在磨合中的法系爬塔團。` },
    { idx: 4, tierBand: 'low', statRange: lowRange, ...lowGear, archetype: '疾行斥候採集班', doctrine: 'scout', policy: 'focus_dps', tempo: 'blitz', roles: ['射手', '刺客', '戰刃', '重坦', '聖補'], hint: `幾名輕甲斥候正在清點行囊裡的界門材料，神色警覺，隨時準備應對突發遭遇。` },
    { idx: 5, tierBand: 'low', statRange: lowRange, ...lowGear, archetype: '赤刃傭兵先遣隊', doctrine: 'scout', policy: 'focus_dps', tempo: 'blitz', roles: ['戰刃', '戰刃', '長柄', '重坦', '聖補'], hint: `兩名戰刃傭兵靠著樹幹擦拭刀口，身旁重坦與聖補默契十足，專靠前排推進清怪。` },
    { idx: 6, tierBand: 'low', statRange: lowRange, ...lowGear, archetype: '符文劍士遠征班', doctrine: 'cooperate', policy: 'balanced', tempo: 'steady', roles: ['魔劍', '戰刃', '重坦', '聖補', '砲法'], hint: `魔劍與法杖在火光下泛著微弱魔力，這支混編小隊顯然正準備挑戰${fTag}的菁英關卡。` },
    { idx: 7, tierBand: 'low', statRange: lowRange, ...lowGear, archetype: '長弓哨兵守望組', doctrine: 'scout', policy: 'protect_core', tempo: 'steady', roles: ['射手', '射手', '重坦', '長柄', '聖補'], hint: `兩張戰弓上著弦放在手邊，前排盾槍半蹲在火堆內側，防備任何從暗處逼近的身影。` },

    // === 5 Mid-Tier Tower Squads ===
    { idx: 8, tierBand: 'mid', statRange: midRange, ...midGear, archetype: '鋼鐵壁壘遠征團', doctrine: 'cooperate', policy: 'protect_core', tempo: 'steady', roles: ['重坦', '重坦', '長柄', '聖補', '砲法'], hint: `厚重甲冑與精鍛長槍在火光下閃著冷光，顯然已在${fTag}歷經多次實戰、裝備半數換新。` },
    { idx: 9, tierBand: 'mid', statRange: midRange, ...midGear, archetype: '狂戰破陣突擊團', doctrine: 'scout', policy: 'focus_dps', tempo: 'blitz', roles: ['戰刃', '戰刃', '魔劍', '重坦', '聖補'], hint: `三名近戰主力身上帶著剛換裝的新兵刃，戰意高昂，是專擅快節奏碾壓魔物群的突擊編制。` },
    { idx: 10, tierBand: 'mid', statRange: midRange, ...midGear, archetype: '星界法陣清剿團', doctrine: 'cooperate', policy: 'aoe_pressure', tempo: 'steady', roles: ['法坦', '砲法', '砲法', '重坦', '聖補'], hint: `雙砲法配合晶岩法坦與重坦坐鎮，魔導書頁無風自動，是${fTag}中段最具火力壓制力的遠征隊。` },
    { idx: 11, tierBand: 'mid', statRange: midRange, ...midGear, archetype: '密林暗影獵殺組', doctrine: 'scout', policy: 'focus_dps', tempo: 'blitz', roles: ['刺客', '刺客', '戰刃', '重坦', '聖補'], hint: `兩名雙匕刺客隱在營火陰影處磨拭短刃，搭配戰刃與聖補收尾，對殘血目標極具威脅。` },
    { idx: 12, tierBand: 'mid', statRange: midRange, ...midGear, archetype: '鷹眼穿甲狩獵團', doctrine: 'cooperate', policy: 'focus_dps', tempo: 'steady', roles: ['射手', '射手', '法坦', '重坦', '聖補'], hint: `雙射手架在高處觀察四周，法坦與重坦護住側翼，裝備精良且配合純熟。` },

    // === 2 High-Tier Tower Squads ===
    { idx: 13, tierBand: 'high', statRange: highRange, ...highGear, archetype: '破界層主攻略團', doctrine: 'cooperate', policy: 'balanced', tempo: 'steady', roles: ['戰刃', '魔劍', '重坦', '法坦', '聖補'], hint: `全員身披${fTag}頂配精鍛裝備、氣場沉穩凌厲——這是一支正要直衝層主領域的頂尖攻略鐵三角。` },
    { idx: 14, tierBand: 'high', statRange: highRange, ...highGear, archetype: '秘銀聖火遠征王牌', doctrine: 'scout', policy: 'aoe_pressure', tempo: 'blitz', roles: ['法坦', '砲法', '長柄', '重坦', '射手'], hint: `精良的法陣與重甲毫無破綻，五人站位進可攻退可守，是${fTag}最難纏的頂配爬塔王牌之一。` },
  ];
}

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
    out[hi]--; total--;
  }
  while (total < targetSum) {
    const hi = STAT_KEYS.reduce((a, b) => (weights[a] > weights[b] ? a : b));
    out[hi]++; total++;
  }
  return out;
}

function buildMember(roleName, floor, statRange, gearTier) {
  const arch = ARCHETYPES.find(a => a.name === roleName) || pick(ARCHETYPES);
  const [lo, hi] = statRange;
  const targetSum = lo + Math.floor(Math.random() * (hi - lo + 1));
  const stats = scaleStats(arch.w, targetSum);
  const subs = WEAPON_SUBTYPES[arch.wt] || [];
  const subId = subs.length ? pick(subs).id : null;
  const { skillIds, skillBranches } = pickLegalSkillLoadout(stats, arch.wt, SKILL_LIBRARY, {
    targetCount: 3 + (Math.random() < 0.35 ? 1 : 0),
  });
  const eligKs = getLegalKeystonePool(stats);
  const keystones = eligKs.length ? [pick(eligKs).id] : [];
  const pers = [pick(PERSONALITIES).name];
  if (Math.random() < 0.35) {
    const p2 = pick(PERSONALITIES).name;
    if (p2 !== pers[0]) pers.push(p2);
  }
  return {
    name: '陌生冒險家',
    role: arch.name,
    weaponType: arch.wt,
    subtypeId: subId,
    armorClass: arch.ac,
    behaviorMode: (arch.wt === 'bow' && Math.random() < 0.25) ? 'disrupt' : arch.bm,
    survivalDiscipline: 'tactical',
    idleAction: (arch.wt === 'shield_sword' || arch.wt === 'polearm') ? 'guard' : 'basic_attack',
    gearTier,
    stats,
    personalities: pers,
    keystones,
    skillIds,
    skillBranches,
  };
}

function forgeTieredEquipment(m, slotTiers, gearMode) {
  const eq = makeStarterEquipment(m.weaponType, m.armorClass);
  const slots = ['weapon', 'armor', 'helmet', 'boots', 'accessory'];
  for (const sl of slots) {
    const t = slotTiers?.[sl] ?? m.gearTier ?? 1;
    if (t >= 1) {
      const item = forgeEquipment({
        slot: sl,
        tier: t,
        weaponType: sl === 'weapon' ? m.weaponType : undefined,
        subtypeId: sl === 'weapon' ? m.subtypeId : undefined,
        armorClass: (sl === 'armor' || sl === 'helmet' || sl === 'boots') ? m.armorClass : undefined,
      });
      // Strip special affixes on low-tier / regular T1 so High-tier peak gear clearly stands out
      if (gearMode === 'f1_low_t0_t1' || gearMode === 'f1_mid_t1') {
        item.specialAffix = null;
      }
      eq[sl] = item;
    }
  }
  return sanitizeEquipmentAffixes(eq, m.stats);
}

function isFrontlineMember(m) {
  return ['shield_sword', 'greatsword', 'polearm', 'dagger'].includes(m.weaponType)
    || ['hold_line', 'vanguard', 'flank'].includes(m.behaviorMode);
}

function instantiateSquad(sq, faction, mapJson, wearProfile = null) {
  const isLeft = faction === 'ally';
  const sp = mapJson.arena_spawns || mapJson.spawn || {};
  const front = (isLeft ? sp.left_front : sp.right_front)
    || (isLeft ? [[5, 6], [5, 5], [5, 7], [5, 4], [5, 8]] : [[9, 6], [9, 5], [9, 7], [9, 4], [9, 8]]);
  const back = (isLeft ? sp.left_back : sp.right_back)
    || (isLeft ? [[4, 6], [4, 5], [4, 7], [4, 4], [4, 8]] : [[10, 6], [10, 5], [10, 7], [10, 4], [10, 8]]);
  let fi = 0, bi = 0;

  return sq.members.map((m, i) => {
    const eq = forgeTieredEquipment(m, sq.slotTiers, sq.gearMode);
    const skills = (m.skillIds || [])
      .map(sid => SKILL_LIBRARY.find(s => s.id === sid))
      .filter(Boolean)
      .map(s => {
        const c = { ...s };
        if (m.weaponType === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
        return c;
      });
    const persObjs = (m.personalities || []).map(n => PERSONALITIES.find(p => p.name === n)).filter(Boolean);
    const h = {
      id: `${faction}_${sq.id}_${i}`,
      name: `${m.role}${i}`,
      faction,
      weaponType: m.weaponType,
      armorClass: m.armorClass,
      baseStats: { ...m.stats },
      evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
      autoStatCap: Object.fromEntries(STAT_KEYS.map(k => [k, 100])),
      equipment: eq,
      personalities: persObjs,
      keystones: [...(m.keystones || [])],
      skillBranches: m.skillBranches || {},
      behaviorMode: m.behaviorMode,
      idleAction: m.idleAction || 'basic_attack',
      skills,
      gambits: buildBehaviorPresetGambits(skills, m.behaviorMode),
    };
    refreshHeroStats(h, false);
    const isBack = !isFrontlineMember(m);
    const [col, row] = isBack ? (back[bi++] || front[fi++]) : (front[fi++] || back[bi++]);
    let hpPct = 1.0, mpPct = 1.0;
    if (wearProfile) {
      const delta = isBack ? 0.05 : -0.05;
      hpPct = Math.max(0.65, Math.min(1.0, wearProfile.baseHp + delta));
      mpPct = Math.max(0.70, Math.min(1.0, wearProfile.baseMp + delta * 0.5));
    }
    return {
      ...h,
      col, row,
      coord: offsetToCube(col, row),
      facing: isLeft ? 0 : 3,
      hp: Math.max(1, Math.round(h.derived.max_hp * hpPct)),
      maxHp: h.derived.max_hp,
      curMp: Math.round(h.derived.max_mp * mpPct),
      maxMp: h.derived.max_mp,
      movePoints: h.derived.move_points,
      boss: false,
    };
  });
}

function instantiateMonsters(monDb, enemyIds, floor) {
  const spawns = [[10, 6], [10, 4], [10, 8], [11, 5], [11, 7]];
  return enemyIds.map((eid, i) => {
    const tpl = monDb.find(m => m.id === eid) || monDb[0];
    const derived = computeCombatStats(tpl.stats);
    if (tpl.hp_mult) derived.max_hp = Math.round(derived.max_hp * tpl.hp_mult);
    const [col, row] = spawns[i % spawns.length];
    return {
      id: `mon_${eid}_${i}`,
      monsterId: eid,
      name: tpl.name,
      faction: 'enemy',
      tier: tpl.tier || 'normal',
      boss: tpl.tier === 'boss' || tpl.tier === 'mini_boss',
      isElite: tpl.tier === 'elite' || tpl.tier === 'elite_late',
      baseStats: { ...tpl.stats },
      derived,
      hp: derived.max_hp,
      maxHp: derived.max_hp,
      curMp: derived.max_mp,
      maxMp: derived.max_mp,
      movePoints: derived.move_points,
      col, row,
      coord: offsetToCube(col, row),
      facing: 3,
      skills: (tpl.skills || []).map(s => ({ ...s })),
      personalities: (tpl.personalities || []).map(n => PERSONALITIES.find(p => p.name === n)).filter(Boolean),
      traits: tpl.traits || [],
      race_trait: tpl.race_trait || null,
      aiTactics: floor >= 2 || tpl.tier === 'elite' || tpl.tier === 'boss' || tpl.tier === 'mini_boss'
        ? { dodge_lethal_zone: true, priority_interrupt_break: true }
        : {},
    };
  });
}

function runPveSuite(sq, floor, wearProfile) {
  const suite = PVE_TESTS_BY_FLOOR[floor];
  let wins = 0, totalRemHp = 0, totalDmg = 0;
  for (const test of suite) {
    const allies = instantiateSquad(sq, 'ally', test.map, wearProfile);
    const enemies = instantiateMonsters(test.monDb, test.enemies, floor);
    const sess = new BattleSession(buildHexMap(test.map), [...allies, ...enemies], {
      floor, stageLabel: `ghost_pve_f${floor}`, nodeType: 'battle',
      allySquadPolicy: sq.squadPolicy, allySquadTempo: sq.squadTempo,
    });
    let safety = 0;
    while (!sess.winner && safety++ < 280) sess.stepTurn();
    const myUnits = sess.units.filter(u => u.faction === 'ally' && !u.isSummon);
    const remHp = myUnits.reduce((s, u) => s + Math.max(0, u.hp) / Math.max(1, u.maxHp), 0) / Math.max(1, myUnits.length);
    const dmg = myUnits.reduce((s, u) => s + (u.stats?.dmgDealt || 0), 0);
    if (sess.winner === 'ally') wins++;
    totalRemHp += remHp;
    totalDmg += dmg;
  }
  return {
    winRate: wins / suite.length,
    wins,
    total: suite.length,
    avgRemHp: totalRemHp / suite.length,
    avgDmg: Math.round(totalDmg / suite.length),
  };
}

function runCampfirePvp(sqA, sqB, floor, wearA, wearB) {
  const left = instantiateSquad(sqA, 'ally', mapCampfire, wearA);
  const right = instantiateSquad(sqB, 'enemy', mapCampfire, wearB);
  const sess = new BattleSession(buildHexMap(mapCampfire), [...left, ...right], {
    floor, stageLabel: `campfire_pvp_f${floor}`, nodeType: 'arena',
    allySquadPolicy: sqA.squadPolicy, allySquadTempo: sqA.squadTempo,
    enemySquadPolicy: sqB.squadPolicy, enemySquadTempo: sqB.squadTempo,
  });
  let safety = 0;
  while (!sess.winner && safety++ < 320) sess.stepTurn();
  const aUnits = sess.units.filter(u => u.faction === 'ally' && !u.isSummon);
  const bUnits = sess.units.filter(u => u.faction === 'enemy' && !u.isSummon);
  const aDmg = aUnits.reduce((s, u) => s + (u.stats?.dmgDealt || 0), 0);
  const bKills = bUnits.filter(u => !u.alive).length;
  return { winner: sess.winner || 'draw', cycles: sess.cycleNum || 1, aDmg, bKills };
}

if (!isMainThread) {
  const { mode, floor, tasks } = workerData;
  if (mode === 'pve_select') {
    const results = [];
    for (const tpl of tasks) {
      const wear = tpl.tierBand === 'high' ? { baseHp: 0.72, baseMp: 0.78 } : { baseHp: 0.76, baseMp: 0.82 };
      let bestSq = null, bestScore = -1, bestStats = null;
      const attempts = tpl.tierBand === 'low' ? 6 : 8;
      for (let a = 0; a < attempts; a++) {
        const members = tpl.roles.map(r => buildMember(r, floor, tpl.statRange, tpl.gearTier));
        const avgNakedSum = Math.round(members.reduce((s, m) => s + STAT_KEYS.reduce((x, k) => x + m.stats[k], 0), 0) / 5);
        const sq = {
          id: `npc_ghost_f${floor}_${tpl.tierBand}_${String(tpl.idx).padStart(2, '0')}`,
          floor,
          tierBand: tpl.tierBand,
          roleType: 'pve',
          archetype: `【爬塔・${tpl.tierBand === 'low' ? '低檔' : tpl.tierBand === 'mid' ? '中檔' : '高檔'}】${tpl.archetype}`,
          doctrine: tpl.doctrine,
          gearTier: tpl.gearTier,
          gearMode: tpl.gearMode,
          slotTiers: tpl.slotTiers,
          avgNakedSum,
          squadPolicy: tpl.policy,
          squadTempo: tpl.tempo,
          intro_hint: tpl.hint,
          members,
        };
        assertPlayerLegality(sq, floor);
        const res = runPveSuite(sq, floor, wear);
        // Prioritize winRate + worn-HP lethality (avgDmg) + remaining HP
        const score = res.winRate * 100 + res.avgRemHp * 25 + Math.min(20, res.avgDmg / 200);
        if (score > bestScore) {
          bestScore = score;
          bestSq = sq;
          bestStats = res;
        }
        if (res.winRate >= 1.0 && res.avgRemHp >= 0.45) break;
      }
      bestSq.pve_verified = bestStats;
      results.push(bestSq);
    }
    parentPort.postMessage(results);
  } else if (mode === 'pvp_eval') {
    const out = [];
    for (const { cand, targets } of tasks) {
      let pts = 0, wins = 0, totalDmg = 0, totalKills = 0, n = 0;
      for (let i = 0; i < targets.length; i++) {
        const opp = targets[i];
        // Both sides enter with realistic worn campfire HP/MP (hunter tested at tough 70% HP / 75% MP!)
        const hunterWear = { baseHp: 0.72, baseMp: 0.78 };
        const oppWear = { baseHp: 0.80, baseMp: 0.85 };
        const swap = i % 2 === 1;
        const r = swap
          ? runCampfirePvp(opp, cand, floor, oppWear, hunterWear)
          : runCampfirePvp(cand, opp, floor, hunterWear, oppWear);
        const won = swap ? r.winner === 'enemy' : r.winner === 'ally';
        const draw = r.winner === 'draw';
        if (won) { pts += 1; wins++; }
        else if (draw) pts += 0.5;
        totalDmg += r.aDmg;
        totalKills += r.bKills;
        n++;
      }
      out.push({ id: cand.id, score: pts / Math.max(1, n), wins, n, avgDmg: Math.round(totalDmg / Math.max(1, n)) });
    }
    parentPort.postMessage(out);
  }
} else {
  const t0 = Date.now();
  const workers = Math.max(2, Math.min(4, os.cpus().length));
  const runWorkers = payloads => Promise.all(payloads.map(wd => new Promise((res, rej) => {
    const w = new Worker(__filename, { workerData: wd });
    w.on('message', res);
    w.on('error', rej);
  })));

  const allSquads = [];
  const summaryLines = [];

  for (const floor of [1, 2]) {
    console.log(`\n=== Generating Floor ${floor} (14 PvE + 1 Anti-Tower PvP Hunter) ===`);
    const templates = getTowerTemplates(floor);
    const chunks = Array.from({ length: workers }, () => []);
    templates.forEach((t, i) => chunks[i % workers].push(t));
    const pveParts = await runWorkers(chunks.filter(c => c.length > 0).map(tasks => ({ mode: 'pve_select', floor, tasks })));
    const tower14 = pveParts.flat().sort((a, b) => a.id.localeCompare(b.id));

    for (const sq of tower14) {
      assertPlayerLegality(sq, floor);
      console.log(`  [PvE ${sq.tierBand.toUpperCase()}] ${sq.id} | avg=${sq.avgNakedSum} T${sq.gearTier}(${sq.gearMode}) | worn-PvE=${sq.pve_verified.wins}/${sq.pve_verified.total} avgDmg=${sq.pve_verified.avgDmg}`);
    }

    // Co-evolve 1 High-Tier Anti-Tower PvP Hunter specifically against these 14 Tower squads under worn HP/MP!
    const highRange = floor === 1 ? [169, 175] : [179, 182];
    const highSlotTiers = { weapon: floor, armor: floor, helmet: floor, boots: floor, accessory: floor };
    const makeHunter = id => {
      const rolePool = ['法坦', '戰刃', '重坦', '長柄', '射手', '刺客', '砲法', '聖補', '魔劍'];
      const members = Array.from({ length: 5 }, () => buildMember(pick(rolePool), floor, highRange, floor));
      const avgNakedSum = Math.round(members.reduce((s, m) => s + STAT_KEYS.reduce((x, k) => x + m.stats[k], 0), 0) / 5);
      const sq = {
        id,
        floor,
        tierBand: 'high',
        roleType: 'pvp_hunter',
        archetype: `【PvP獵手・高檔】第${floor}層營火劫掠王牌`,
        doctrine: 'ambush',
        gearTier: floor,
        gearMode: 'cur_max',
        slotTiers: highSlotTiers,
        avgNakedSum,
        squadPolicy: pick(POLICIES),
        squadTempo: pick(TEMPOS),
        intro_hint: `五道身著第 ${floor} 層極限精鍛裝甲的危險身影封住了營火退路，兵器出鞘半寸——這支隊伍顯然不是來爬塔的，而是專獵遠征隊的職業劫掠者！`,
        members,
      };
      assertPlayerLegality(sq, floor);
      return sq;
    };
    const mutateHunter = (parent, newId) => {
      const bp = JSON.parse(JSON.stringify(parent));
      bp.id = newId;
      const idx = Math.floor(Math.random() * 5);
      const r = Math.random();
      if (r < 0.35) {
        const rolePool = ['法坦', '戰刃', '重坦', '長柄', '射手', '刺客', '砲法', '聖補', '魔劍'];
        bp.members[idx] = buildMember(pick(rolePool), floor, highRange, floor);
      } else if (r < 0.75) {
        const m = bp.members[idx];
        const nextL = pickLegalSkillLoadout(m.stats, m.weaponType, SKILL_LIBRARY, { targetCount: 3 + (Math.random() < 0.35 ? 1 : 0) });
        m.skillIds = nextL.skillIds;
        m.skillBranches = nextL.skillBranches;
        const eligKs = getLegalKeystonePool(m.stats);
        m.keystones = eligKs.length ? [pick(eligKs).id] : [];
      } else {
        bp.squadPolicy = pick(POLICIES);
        bp.squadTempo = pick(TEMPOS);
      }
      bp.avgNakedSum = Math.round(bp.members.reduce((s, m) => s + STAT_KEYS.reduce((x, k) => x + m.stats[k], 0), 0) / 5);
      assertPlayerLegality(bp, floor);
      return bp;
    };

    let pop = Array.from({ length: 16 }, (_, i) => makeHunter(`hunter_f${floor}_g0_${i}`));
    let bestHunter = null;
    for (let gen = 0; gen < 5; gen++) {
      const hChunks = Array.from({ length: workers }, () => []);
      pop.forEach((cand, i) => hChunks[i % workers].push({ cand, targets: tower14 }));
      const evalParts = await runWorkers(hChunks.filter(c => c.length > 0).map(tasks => ({ mode: 'pvp_eval', floor, tasks })));
      const scoreMap = Object.fromEntries(evalParts.flat().map(x => [x.id, x]));
      pop.forEach(c => { c._eval = scoreMap[c.id]; });
      pop.sort((a, b) => (b._eval.score - a._eval.score) || (b._eval.avgDmg - a._eval.avgDmg));
      bestHunter = pop[0];
      if (gen < 4) {
        const elites = pop.slice(0, 4);
        const next = elites.map(e => ({ ...e }));
        let c = 0;
        while (next.length < 16) next.push(mutateHunter(pick(elites), `hunter_f${floor}_g${gen + 1}_${c++}`));
        pop = next;
      }
    }

    const finalHunter = JSON.parse(JSON.stringify(bestHunter));
    finalHunter.id = `npc_ghost_f${floor}_high_15_pvp`;
    finalHunter.vs_tower14 = finalHunter._eval;
    delete finalHunter._eval;
    assertPlayerLegality(finalHunter, floor);
    console.log(`  [PvP HUNTER] ${finalHunter.id} | roles=${finalHunter.members.map(m => m.role).join('/')} | worn vs 14 Tower=${finalHunter.vs_tower14.wins}/${finalHunter.vs_tower14.n} (${(finalHunter.vs_tower14.score * 100).toFixed(1)}%)`);

    const floorSquads = [...tower14, finalHunter];
    allSquads.push(...floorSquads);
    summaryLines.push(`Floor ${floor}: 15 squads (7 Low / 5 Mid / 2 High PvE + 1 High PvP Hunter [${finalHunter.members.map(m => m.role).join('/')}] ${(finalHunter.vs_tower14.score * 100).toFixed(1)}% vs 14 Tower under worn HP/MP)`);
  }

  // Final Fail-Fast legality verification on all 30 squads
  for (const sq of allSquads) {
    assertPlayerLegality(sq, sq.floor);
  }

  const outPath = path.join(DATA_DIR, 'ghosts', 'npc_ghost_squads.json');
  fs.writeFileSync(outPath, JSON.stringify({
    version: 'v0.9.13-tiered30',
    updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    tierPolicy: 'Per floor: 7 Low (PvE) + 5 Mid (PvE) + 2 High (PvE) + 1 High (Anti-Tower PvP Hunter); 100% validate_player_legality verified under worn campfire HP/MP.',
    squads: allSquads,
  }, null, 2) + '\n', 'utf8');

  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\nTIERED_GHOSTS_DONE | total=${allSquads.length} | elapsed=${elapsed}s`);
  summaryLines.forEach(l => console.log('  ' + l));
}
