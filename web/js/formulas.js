/**
 * Gate Tactics Arena — Pure 6-Stat Formulas & Tavern Hero Generator (100% 0-Token)
 * Player-facing clean version: no class titles, graded total potential, auto-unlocked starter skills.
 */

import { makeStarterEquipment } from './forge_engine.js';
import { generateHumanAppearance, renderPaperDollDataUrl } from './paperdoll.js';
import {
  CORE_KEYSTONES,
  SKILL_LIBRARY,
  checkKeystoneRequirement,
  getSurfacedKeystones,
  getUnlockedKeystoneSlots,
} from './skills_talents.js';

export const STAT_KEYS = ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'];

export const PERSONALITIES = [
  { id: 'shrewd', name: '精明幹練', rare: false, desc: '攻擊蓄力／詠唱或態勢中敵人時傷害 +15%，並額外【失衡】+50' },
  { id: 'bloodthirsty', name: '嗜血好戰', rare: false, desc: '攻擊【流血】中或血量 < 50% 的敵人時，造成傷害 +12%' },
  { id: 'ironwall', name: '銅牆鐵壁', rare: false, desc: '開啟【堅守】消耗 AP -1（0 AP 免費開啟，免後搖懲罰）' },
  { id: 'highground', name: '高地獵手', rare: false, desc: '位於 +1 以上高台時，每輪首次遠程攻擊消耗 AP -1（最低 0 AP）' },
  { id: 'tactician', name: '冷靜佈局', rare: false, desc: '開局第一輪自帶 -80 CTB 先手拉條' },
  { id: 'allin', name: '孤注一擲', rare: false, desc: '自身血量 < 50% 時造成傷害 +18%，但承受傷害 +10%' },
  { id: 'cautious', name: '謹慎游擊', rare: false, desc: '閃避率 +5%；輪末未與敵人相鄰時額外回復 +3 MP' },
  { id: 'elusive', name: '神出鬼沒', rare: false, desc: '自敵方側翼或背後命中時，暴擊率額外 +10%' },
  { id: 'reckless', name: '莽撞', rare: false, negative: true, desc: '雙攻（物攻／魔攻）+12%，但命中率 -8%、閃避率 -6%' },
  { id: 'chosen', name: '天選之人', rare: true, desc: '每輪首次暴擊或閃避判定自動擲骰兩次取優' },
];

export const BEHAVIOR_LABELS = {
  hold_line: '堅守陣地',
  vanguard: '衝鋒陷陣',
  flank: '側翼繞背',
  snipe: '高地狙擊',
  kite: '游擊風箏',
  support: '後方支援',
};

export const BEHAVIOR_DESCS = {
  hold_line: '卡位護排、穩守前線，近身時傾向開啟【堅守】吸收傷害。',
  vanguard: '主動拉近距離壓迫敵方前排，優先接戰最近的敵人。',
  flank: '優先尋找側翼或背後位置，切入突襲低血量敵人。',
  snipe: '優先搶佔高台並拉開射界，從遠處狙擊低血量目標。',
  kite: '維持安全射程邊打邊退，避免與近戰敵人正面貼臉。',
  support: '留在友軍後方安全位置，專注施放治療與輔助技能。',
};

// === v0.9.10 Unified Ally/Enemy 0-Token Tactical Schemas (docs/03) ===
export const SQUAD_POLICIES = [
  { id: 'focus_fighter', label: '集火戰士（斬斷突進，避開純坦）' },
  { id: 'focus_support', label: '集火後勤（專破補師與烏龜陣）' },
  { id: 'focus_dps', label: '集火 DPS（壓制大招與主核）' },
  { id: 'max_damage', label: '傷害最大化（AoE 壓血➔殘血收割）' },
];

export const SQUAD_TEMPOS = [
  { id: 'push', label: '強攻（前壓搶線、打光 AP）' },
  { id: 'steady', label: '穩健（依角色定位自然接戰）' },
  { id: 'fortify', label: '固守（不越中線、堅守反打）' },
];

export const SURVIVAL_DISCIPLINES = [
  { id: 'reckless', label: '死戰不退（R×0.6｜絕不撤離）' },
  { id: 'tactical', label: '見好就收（預設｜殘血或包夾抽身）' },
  { id: 'cautious', label: '保命優先（R×1.4｜無退路不出手）' },
];

export const IDLE_ACTIONS = [
  { id: 'standby', label: '原地待命（CTB 終點插隊）' },
  { id: 'auto_guard', label: '自動堅守（卡位警戒攔截）' },
  { id: 'basic_attack', label: '普攻補刀（首發 0 AP 免費）' },
];

export const TACTIC_FLAGS = [
  { id: 'dodge_lethal_zone', label: '閃紅區', desc: '避開敵方已鎖定之蓄力／詠唱預警紅區（與風險係數脫鉤）。' },
  { id: 'avoid_guard_and_hazards', label: '避堅守陷阱', desc: '繞開敵方【堅守】攔截區、已知陷阱與【雷獄】地面。' },
  { id: 'bodyguard_squishy', label: '護衛脆皮', desc: '主動卡在敵方近戰威脅與我方最脆後排之間並開啟【堅守】。' },
  { id: 'priority_interrupt_break', label: '斷法破勢', desc: '優先打斷詠唱／蓄力敵人、拆除敵方態勢與高額護盾。' },
  { id: 'prefer_backstab', label: '執著側背', desc: '放大正後 1.5×（+50）與側後 1.3×（+30）繞背權重。' },
  { id: 'los_courtesy_and_cover', label: '射線與掩體', desc: '近戰避開友軍遠程直射線；後排被貼身時優先找掩體與草叢。' },
];

export const MODE_DEFAULT_TACTICS = {
  hold_line: {
    survivalDiscipline: 'tactical',
    idleAction: 'auto_guard',
    tacticFlags: { dodge_lethal_zone: true, avoid_guard_and_hazards: false, bodyguard_squishy: true, priority_interrupt_break: true, prefer_backstab: false, los_courtesy_and_cover: false },
  },
  vanguard: {
    survivalDiscipline: 'tactical',
    idleAction: 'basic_attack',
    tacticFlags: { dodge_lethal_zone: true, avoid_guard_and_hazards: false, bodyguard_squishy: false, priority_interrupt_break: true, prefer_backstab: false, los_courtesy_and_cover: false },
  },
  flank: {
    survivalDiscipline: 'tactical',
    idleAction: 'standby',
    tacticFlags: { dodge_lethal_zone: true, avoid_guard_and_hazards: true, bodyguard_squishy: false, priority_interrupt_break: false, prefer_backstab: true, los_courtesy_and_cover: false },
  },
  snipe: {
    survivalDiscipline: 'tactical',
    idleAction: 'basic_attack',
    tacticFlags: { dodge_lethal_zone: true, avoid_guard_and_hazards: true, bodyguard_squishy: false, priority_interrupt_break: false, prefer_backstab: false, los_courtesy_and_cover: true },
  },
  kite: {
    survivalDiscipline: 'tactical',
    idleAction: 'basic_attack',
    tacticFlags: { dodge_lethal_zone: true, avoid_guard_and_hazards: true, bodyguard_squishy: false, priority_interrupt_break: false, prefer_backstab: false, los_courtesy_and_cover: true },
  },
  support: {
    survivalDiscipline: 'tactical',
    idleAction: 'standby',
    tacticFlags: { dodge_lethal_zone: true, avoid_guard_and_hazards: true, bodyguard_squishy: false, priority_interrupt_break: false, prefer_backstab: false, los_courtesy_and_cover: true },
  },
};

export function getDefaultUnitTactics(behaviorMode = 'vanguard') {
  const tpl = MODE_DEFAULT_TACTICS[behaviorMode] || MODE_DEFAULT_TACTICS.vanguard;
  return {
    survivalDiscipline: tpl.survivalDiscipline,
    idleAction: tpl.idleAction,
    tacticFlags: { ...tpl.tacticFlags },
  };
}

export function isXCostSkill(sk) {
  return !!(sk && (sk.id === 'sk_413_4' || sk.id === 'sk_404_4'));
}

export function getReserveApConditionsForSkill(sk) {
  if (!sk) return [];
  if (isXCostSkill(sk)) {
    return [
      { id: 'reserve_ap_2', label: '存至 2 AP 施放（囤 AP）' },
      { id: 'reserve_ap_3', label: '存至 3 AP 施放（囤 AP）' },
      { id: 'reserve_ap_4', label: '存至 4 AP 施放（囤 AP）' },
    ];
  }
  if ((sk.ap || 1) >= 2) {
    return [{ id: 'reserve_ap_skill', label: `冷卻好就囤 AP 施放（需 ${sk.ap} AP）` }];
  }
  return [];
}

export function getReserveApTarget(cond, sk) {
  if (cond === 'reserve_ap_2') return 2;
  if (cond === 'reserve_ap_3') return 3;
  if (cond === 'reserve_ap_4') return 4;
  if (cond === 'reserve_ap_skill') return Math.max(2, sk?.ap || 2);
  return 0;
}

export const ENEMY_GAMBIT_CONDITIONS = [
  { id: 'always', label: '隨時（冷卻好就放）' },
  { id: 'enemy_in_range', label: '敵人在本招射程內' },
  { id: 'aoe_enemies_ge_2', label: '範圍可命中 ≥ 2 名敵人（AoE）' },
  { id: 'aoe_enemies_ge_3', label: '範圍可命中 ≥ 3 名敵人（AoE）' },
  { id: 'enemy_hp_lt_50', label: '目標敵人血量 < 50%' },
  { id: 'enemy_charging', label: '敵方正在蓄力／詠唱' },
  { id: 'enemy_has_ailment', label: '目標帶有異常（流血／中毒等）' },
  { id: 'enemy_has_shield', label: '目標持有護盾' },
  { id: 'self_hp_gt_40', label: '自身血量 > 40%' },
];

export const ALLY_GAMBIT_CONDITIONS = [
  { id: 'ally_hp_lt_65', label: '我方有人血量 < 65%' },
  { id: 'ally_hp_lt_40', label: '我方有人血量 < 40%' },
  { id: 'ally_has_ailment', label: '我方有人帶有異常狀態' },
  { id: 'always', label: '隨時（冷卻好就放）' },
];

export const ENEMY_GAMBIT_TARGETS = [
  { id: 'nearest_enemy', label: '最近敵人' },
  { id: 'max_aoe_enemies', label: '範圍命中人數最多（AoE 專用）' },
  { id: 'lowest_hp_enemy', label: '血量最低敵人' },
  { id: 'highest_threat', label: '頭目／菁英優先' },
  { id: 'highest_atk_enemy', label: '攻擊力最高敵人' },
  { id: 'lowest_def_enemy', label: '防禦最低敵人' },
  { id: 'charging_enemy', label: '正在蓄力／詠唱者' },
];

export const ALLY_GAMBIT_TARGETS = [
  { id: 'lowest_hp_ally', label: '血量最低友軍' },
  { id: 'highest_atk_ally', label: '主核輸出（攻擊最高）' },
  { id: 'slowest_ally', label: 'CTB 最慢隊友' },
  { id: 'ally_has_ailment', label: '帶有異常之友軍' },
  { id: 'self', label: '自身' },
];

export const PULL_GAMBIT_TARGETS = [
  { id: 'highest_atk_ally', label: '拉主核輸出（攻擊最高）' },
  { id: 'casting_ally', label: '拉蓄力／詠唱中友軍' },
  { id: 'slowest_ally', label: '拉最慢的隊友（CTB 最長）' },
  { id: 'lowest_hp_ally', label: '拉前排／殘血急救' },
];

export const SELF_GAMBIT_CONDITIONS = [
  { id: 'always', label: '隨時（冷卻好就放）' },
  { id: 'enemy_in_range', label: '附近有敵人時' },
  { id: 'self_hp_lt_65', label: '自身血量 < 65%' },
  { id: 'self_hp_gt_40', label: '自身血量 > 40%' },
];

export const SELF_GAMBIT_TARGETS = [
  { id: 'self', label: '自身（自己）' },
];

export function isSelfBuffSkill(sk) {
  return !!(sk && sk.self_only);
}

export function isPullCtbSkill(sk) {
  return !!(sk && sk.pull_ctb);
}

export function isAllySupportSkill(sk) {
  return !!(sk && !sk.self_only && sk.kind === 'utility_spell' && (sk.heal_max_hp_pct || sk.heal_base_mult || sk.shield_max_hp_pct || sk.pull_ctb || sk.purify));
}

export function buildDefaultGambits(skills) {
  return skills.map(sk => {
    if (sk.self_only) {
      return { enabled: true, condition: 'always', target: 'self', skillId: sk.id };
    }
    if (sk.purify) {
      return { enabled: true, condition: 'ally_has_ailment', target: 'ally_has_ailment', skillId: sk.id };
    }
    if (sk.pull_ctb) {
      return { enabled: true, condition: 'always', target: 'highest_atk_ally', skillId: sk.id };
    }
    if (sk.heal_base_mult || sk.heal_max_hp_pct) {
      return { enabled: true, condition: 'ally_hp_lt_65', target: 'lowest_hp_ally', skillId: sk.id };
    }
    if (sk.shield_max_hp_pct) {
      return { enabled: true, condition: 'always', target: 'lowest_hp_ally', skillId: sk.id };
    }
    if (sk.aoe_radius > 0) {
      return { enabled: true, condition: 'aoe_enemies_ge_2', target: 'max_aoe_enemies', skillId: sk.id };
    }
    if (sk.stagger) {
      return { enabled: true, condition: 'enemy_in_range', target: 'nearest_enemy', skillId: sk.id };
    }
    if (sk.poison_stacks) {
      return { enabled: true, condition: 'always', target: 'highest_threat', skillId: sk.id };
    }
    return { enabled: true, condition: 'always', target: 'nearest_enemy', skillId: sk.id };
  });
}

/** docs/03 Sec 7: 1-Click Behavior Preset Gambit Sorter */
export function buildBehaviorPresetGambits(skills, mode) {
  const rankSkill = (sk) => {
    const isHeal = !!(sk.heal_base_mult || sk.heal_max_hp_pct);
    const isPurify = !!sk.purify;
    const isShield = !!sk.shield_max_hp_pct;
    const isPull = !!sk.pull_ctb;
    const isSelf = !!sk.self_only;
    const isCc = !!(sk.stagger || sk.knockback || sk.slow_pct || sk.armor_break_turns);
    const isAoe = !!(sk.aoe || (sk.desc || '').includes('半徑'));
    if (mode === 'support') return isHeal ? 1 : isPurify ? 2 : isShield ? 3 : isPull ? 4 : isSelf ? 5 : 6;
    if (mode === 'hold_line') return isSelf ? 1 : isShield ? 2 : isCc ? 3 : isAoe ? 4 : 5;
    if (mode === 'vanguard') return isSelf ? 1 : isCc ? 2 : isAoe ? 3 : 4;
    if (mode === 'flank') return isSelf ? 1 : sk.bleed_bonus_mult ? 2 : sk.poison_stacks ? 3 : 4;
    if (mode === 'snipe') return isSelf ? 1 : sk.casting_track ? 2 : isAoe ? 4 : 3;
    if (mode === 'kite') return isCc ? 1 : isAoe ? 2 : isSelf ? 3 : 4;
    return 5;
  };
  const sorted = [...(skills || [])].sort((a, b) => rankSkill(a) - rankSkill(b));
  return buildDefaultGambits(sorted);
}

// Re-export full Skill Library as HERO_STARTER_SKILLS for compatibility
export const HERO_STARTER_SKILLS = SKILL_LIBRARY;

export const SKILL_CATEGORIES = ['遠程戰技', '武器戰技', '體術戰技', '輔助戰技', '傷害法術', '輔助法術'];

export function isSkillUsableWithWeapon(sk, weaponType) {
  if (!sk) return false;
  if (!sk.weapons || sk.weapons.length === 0) return true;
  const wt = weaponType || 'greatsword';
  return sk.weapons.includes(wt);
}

export function formatSkillTooltip(sk) {
  if (!sk) return '';
  const typeLabel = sk.category || (sk.kind === 'offensive_spell'
    ? '傷害法術'
    : sk.kind === 'utility_spell'
      ? '輔助法術'
      : sk.kind === 'utility_skill'
        ? '輔助戰技'
        : '武器戰技');
  const wpRule = sk.weaponRuleLabel ? `（${sk.weaponRuleLabel}）` : '';
  const costs = [`${sk.ap || 1} AP`];
  if (sk.mp > 0) costs.push(`${sk.mp} MP`);
  if (sk.cd > 0) costs.push(`冷卻 ${sk.cd} 輪`);
  const rng = sk.range ? `射程 ${sk.range}` : '自身';
  const desc = sk.shortDesc || sk.desc || (sk.heal_max_hp_pct ? `為友軍回復 ${Math.round(sk.heal_max_hp_pct * 100)}% 最大生命。` : `造成 ${Math.round((sk.mult || 1) * 100)}% 傷害。`);
  return `【${sk.name}】｜${typeLabel}${wpRule}\n消耗：${costs.join(' / ')} ｜ ${rng}\n${desc}\n（完整細節與分支請見 📖 冒險者手冊）`;
}

const HERO_NAMES = [
  '雷恩', '艾莉', '巴克', '米娜', '索爾', '菲奧', '格雷', '露比',
  '卡爾', '莉亞', '布魯', '雪莉', '凱恩', '諾亞', '薇拉', '奧托',
  '洛克', '希拉', '霍恩', '伊芙', '丹恩', '瑪雅', '阿爾', '克蘿',
];

const HERO_SPRITES = [
  'assets/monsters/enemies/base/v2_guardian_boar.png',
  'assets/monsters/enemies/base/v2_fencer_gray_girl.png',
  'assets/monsters/enemies/base/v2_scout_cat_girl.png',
  'assets/monsters/enemies/base/v2_storm_cat.png',
  'assets/monsters/enemies/base/v2_priestess_pink_girl.png',
  'assets/monsters/enemies/base/v2_oracle_axolotl.png',
  'assets/monsters/enemies/base/v1_duelist_gray_girl.png',
  'assets/monsters/enemies/base/v1_caster_pink_girl.png',
];

function scaledPctStat(v) {
  const c = Math.max(0, Math.min(150, v));
  if (c <= 85) return c;
  if (c <= 100) return 85 + (c - 85) * 0.5;
  return 92.5 + (c - 100) * 0.25;
}

export function gradeStat(capVal) {
  if (capVal >= 90) return { grade: 'S', cls: 'grade-s' };
  if (capVal >= 75) return { grade: 'A', cls: 'grade-a' };
  if (capVal >= 55) return { grade: 'B', cls: 'grade-b' };
  if (capVal >= 35) return { grade: 'C', cls: 'grade-c' };
  return { grade: 'D', cls: 'grade-d' };
}

export function gradeTotalPotential(totalCap) {
  if (totalCap >= 330) return { grade: 'S', label: 'S 級奇才', cls: 'grade-s' };
  if (totalCap >= 295) return { grade: 'A', label: 'A 級菁英', cls: 'grade-a' };
  if (totalCap >= 260) return { grade: 'B', label: 'B 級好手', cls: 'grade-b' };
  if (totalCap >= 230) return { grade: 'C', label: 'C 級常人', cls: 'grade-c' };
  return { grade: 'D', label: 'D 級庸才', cls: 'grade-d' };
}

export function computeCombatStats(s) {
  const est = scaledPctStat(s.STR);
  const eag = scaledPctStat(s.AGI);
  const eco = scaledPctStat(s.CON);
  const epe = scaledPctStat(s.PER);
  const ema = scaledPctStat(s.MAG);
  const ech = scaledPctStat(s.CHA);

  const phys_atk = Math.round(12 + s.STR * 2.6);
  const mag_atk = Math.round(10 + s.MAG * 2.6);
  const phys_def = Math.round(5 + s.CON * 1.6 + s.STR * 0.7);
  const mag_def = Math.round(5 + s.MAG * 1.5 + s.PER * 0.8);
  const max_hp = Math.round(80 + s.CON * 14);
  const max_mp = Math.round(40 + s.MAG * 6);
  const ctb_speed = Math.round(100 + s.AGI * 3.0 + s.PER * 1.5);
  const crit_rate = Number(Math.max(1.0, Math.min(85.0, 4.0 + s.PER * 0.48 + s.AGI * 0.08)).toFixed(1));
  const phys_crit_dmg = Number(Math.max(110.0, 140.0 + s.STR * 1.8).toFixed(1));
  const mag_crit_dmg = Number(Math.max(110.0, 140.0 + s.MAG * 1.8).toFixed(1));
  const status_res = Number(Math.min(95.0, eco * 0.50 + ech * 0.44).toFixed(1));
  const heal_shield_pct = Number((100.0 + s.CHA * 4.5).toFixed(1));
  const mp_regen = Number((3 + s.CHA * 0.4).toFixed(1));

  const block_pct = Number(Math.min(73.5, est * 0.70).toFixed(1));
  const dodge_pct = Number(Math.max(0.0, Math.min(70.0, eag * 0.45)).toFixed(1));
  const toughness_pct = Number(Math.min(55.7, eco * 0.53).toFixed(1));
  const accuracy_pct = Number((epe * 0.55).toFixed(1));
  const phys_pen_pct = 0;
  const mag_pen_pct = 0;
  const heal_sustain_pct = 0;
  const leadership_ally_dmg_pct = Number(Math.min(44.1, ech * 0.42).toFixed(1));
  const move_points = s.AGI >= 30 ? 8 : 6;

  return {
    phys_atk, mag_atk, phys_def, mag_def, max_hp, max_mp, ctb_speed,
    crit_rate, phys_crit_dmg, mag_crit_dmg, status_res, heal_shield_pct, mp_regen,
    block_pct, dodge_pct, toughness_pct, accuracy_pct, phys_pen_pct, mag_pen_pct, heal_sustain_pct, leadership_ally_dmg_pct,
    move_points,
  };
}

export const WEAPON_PASSIVES = {
  greatsword: { name: '重刃破盾', desc: '普攻與武器戰技對護盾傷害 +35%，對持有【態勢】目標傷害 +10%。' },
  shield_sword: { name: '持盾守勢', desc: '基礎格擋率 +8%，格擋成功時回復自身 3% 失去生命（保底 +1）。' },
  polearm: { name: '長柄刺擊', desc: '普攻與武器戰技近戰射程 +1（共 2 格），隔格攻擊不觸發近身反擊。' },
  dagger: { name: '背刺穿隙', desc: '對敵方側背／正背攻擊時，額外無視目標 15% 物理防禦。' },
  bow: { name: '遠距狙心', desc: '攻擊距離 >= 4 格之目標時，暴擊率額外 +8%。' },
  staff: { name: '魔導共鳴', desc: '普攻為魔法傷害（不可物理格擋），且普攻命中時回復自身 3% 失去魔力（保底 +1）。' },
};

function inferBehaviorMode(stats, weaponType = null, skills = []) {
  if (weaponType === 'shield_sword' || weaponType === 'polearm') return 'hold_line';
  if (weaponType === 'greatsword') return 'vanguard';
  if (weaponType === 'dagger') return 'flank';
  if (weaponType === 'bow') return 'snipe';
  if (weaponType === 'staff') {
    const hasSupport = (skills || []).some(s => s.heal_base_mult || s.heal_max_hp_pct || s.shield_max_hp_pct || s.purify);
    return hasSupport ? 'support' : 'kite';
  }
  const { STR, AGI, CON, PER, MAG, CHA } = stats;
  if (CHA >= Math.max(STR, AGI, PER) && CHA >= 18) return 'support';
  if (CON >= 22 && STR >= 18) return 'hold_line';
  if (PER >= 20 && (MAG >= 18 || AGI >= 18)) return 'snipe';
  if (AGI >= 22) return 'flank';
  if (MAG >= 20) return 'kite';
  return 'vanguard';
}

export function meetsSkillReq(stats, sk) {
  if (sk.reqStats) {
    return Object.entries(sk.reqStats).every(([k, v]) => (stats[k] || 0) >= v);
  }
  return !sk.reqStat || (stats[sk.reqStat] || 0) >= (sk.reqVal || 0);
}

export function getAvailableWeaponSkills(stats, weaponType) {
  const wt = weaponType || 'greatsword';
  return SKILL_LIBRARY
    .filter(sk => isSkillUsableWithWeapon(sk, wt) && meetsSkillReq(stats, sk))
    .map(sk => {
      const copy = { ...sk };
      // docs/04: Only 武器戰技 inherits polearm 2-hex melee range; 體術戰技 keeps fixed range 1
      if (wt === 'polearm' && copy.category === '武器戰技' && copy.range === 1) copy.range = 2;
      return copy;
    });
}

export function unlockWeaponSkills(stats, weaponType) {
  const compat = [...getAvailableWeaponSkills(stats, weaponType)];
  if (compat.length <= 3) return compat;
  // Fisher-Yates shuffle so tavern heroes randomly draw 3 distinct skills from all eligible skills
  for (let i = compat.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [compat[i], compat[j]] = [compat[j], compat[i]];
  }
  const picked = [];
  // Guarantee at least 1 active attack or heal skill so no hero spawns with 3 pure self-buffs
  const actIdx = compat.findIndex(s => !s.self_only && (s.kind === 'attack_skill' || s.kind === 'offensive_spell' || s.heal_base_mult || s.heal_max_hp_pct));
  if (actIdx >= 0) picked.push(compat.splice(actIdx, 1)[0]);
  while (picked.length < 3 && compat.length > 0) {
    picked.push(compat.shift());
  }
  return picked;
}

function randInt(lo, hi) {
  return lo + Math.floor(Math.random() * (hi - lo + 1));
}

export const GUILD_REP_CURVES = [
  { lv: 1, title: 'Lv.1 落魄公會', d: 55, c: 35, b: 9.5, a: 0.5, s: 0 },
  { lv: 2, title: 'Lv.2 邊境新星', d: 40, c: 40, b: 18, a: 2, s: 0 },
  { lv: 3, title: 'Lv.3 區域知名', d: 25, c: 40, b: 29, a: 5.5, s: 0.5 },
  { lv: 4, title: 'Lv.4 精銳公會', d: 12, c: 32, b: 42, a: 12, s: 2 },
  { lv: 5, title: 'Lv.5 雄踞一方', d: 5, c: 22, b: 46, a: 22, s: 5 },
  { lv: 6, title: 'Lv.6 傳奇殿堂', d: 0, c: 15, b: 45, a: 30, s: 10 },
  { lv: 7, title: 'Lv.7 界門霸主', d: 0, c: 8, b: 40, a: 37, s: 15 },
];

export function generateTavernHero(uid, usedNames = new Set(), guildLevel = 1, opts = {}) {
  const curve = GUILD_REP_CURVES[Math.max(0, Math.min(GUILD_REP_CURVES.length - 1, guildLevel - 1))];
  let totalPotentialCap;
  if (opts.forceGrade === 'A') {
    totalPotentialCap = randInt(295, 329);
  } else {
    const r = Math.random() * 100;
    if (!opts.forbidA && r < curve.s) totalPotentialCap = randInt(330, 365);
    else if (!opts.forbidA && r < curve.s + curve.a) totalPotentialCap = randInt(295, 329);
    else if (r < curve.s + curve.a + curve.b) totalPotentialCap = randInt(260, 294);
    else if (r < curve.s + curve.a + curve.b + curve.c) totalPotentialCap = randInt(230, 259);
    else totalPotentialCap = randInt(200, 229);
  }
  const evCap = Math.round(totalPotentialCap * 0.20);
  const autoCapTotal = totalPotentialCap - evCap;

  const shuffled = [...STAT_KEYS].sort(() => Math.random() - 0.5);
  const primary = [shuffled[0], shuffled[1]];
  const weights = {};
  let wSum = 0;
  for (const k of STAT_KEYS) {
    const w = primary.includes(k) ? 1.9 + Math.random() * 0.9 : 0.6 + Math.random() * 0.65;
    weights[k] = w;
    wSum += w;
  }

  const autoStatCap = {};
  let assigned = 0;
  for (const k of STAT_KEYS) {
    const val = Math.min(98, Math.max(15, Math.round((autoCapTotal * weights[k]) / wSum)));
    autoStatCap[k] = val;
    assigned += val;
  }
  while (assigned !== autoCapTotal) {
    const k = STAT_KEYS[Math.floor(Math.random() * 6)];
    if (assigned < autoCapTotal && autoStatCap[k] < 98) {
      autoStatCap[k]++; assigned++;
    } else if (assigned > autoCapTotal && autoStatCap[k] > 15) {
      autoStatCap[k]--; assigned--;
    }
  }

  const baseStats = {};
  for (const k of STAT_KEYS) {
    const floorVal = k === 'CON' ? 16 : 12;
    baseStats[k] = Math.max(floorVal, Math.round(autoStatCap[k] * (0.56 + Math.random() * 0.08)));
  }

  const normalPool = PERSONALITIES.filter(p => !p.rare);
  const pickedPers = [];
  if (Math.random() < 0.008) pickedPers.push(PERSONALITIES.find(p => p.id === 'chosen'));
  const pCount = pickedPers.length > 0 ? 1 : (Math.random() < 0.55 ? 2 : 1);
  const shuffledP = [...normalPool].sort(() => Math.random() - 0.5);
  for (let i = 0; i < pCount; i++) pickedPers.push(shuffledP[i]);

  if (pickedPers.some(p => p.id === 'reckless')) {
    baseStats[primary[0]] += 2;
  }

  const derived = computeCombatStats(baseStats);
  const availNames = HERO_NAMES.filter(n => !usedNames.has(n));
  const name = availNames.length > 0
    ? availNames[randInt(0, availNames.length - 1)]
    : HERO_NAMES[randInt(0, HERO_NAMES.length - 1)];
  const appearance = generateHumanAppearance(baseStats);
  const sprite = renderPaperDollDataUrl(appearance);
  const skills = unlockWeaponSkills(baseStats, appearance.weaponType);
  const behaviorMode = inferBehaviorMode(baseStats, appearance.weaponType, skills);
  const gambits = buildBehaviorPresetGambits(skills, behaviorMode);
  const heroObj = {
    id: uid,
    name,
    faction: 'ally',
    appearance,
    sprite,
    totalPotentialCap,
    potentialGrade: gradeTotalPotential(totalPotentialCap),
    evCap,
    autoCapTotal,
    autoStatCap,
    baseStats,
    evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
    evUnspent: 0,
    growthCounter: 0,
    equipment: makeStarterEquipment(appearance.weaponType, appearance.armorType),
    keystones: [],
    skillBranches: {},
    derived,
    hp: derived.max_hp,
    maxHp: derived.max_hp,
    curMp: derived.max_mp,
    maxMp: derived.max_mp,
    movePoints: derived.move_points,
    personalities: pickedPers,
    behaviorMode,
    ...getDefaultUnitTactics(behaviorMode),
    skills,
    gambits,
    recruited: false,
  };
  // Auto-pick first keystone only if hero already meets its exact 423 threshold
  if (getUnlockedKeystoneSlots(heroObj) >= 1) {
    const readyKs = getSurfacedKeystones(heroObj).find(ks => checkKeystoneRequirement(heroObj, ks).met);
    if (readyKs) heroObj.keystones = [readyKs.id];
  }
  return heroObj;
}

export function generateTavernBatch(count = 5, usedNames = new Set(), guildLevel = 1, opts = {}) {
  const list = [];
  const names = new Set(usedNames);
  const guaranteedIdx = opts.guaranteeOneA ? Math.floor(Math.random() * count) : -1;
  for (let i = 0; i < count; i++) {
    const heroOpts = i === guaranteedIdx
      ? { forceGrade: 'A' }
      : (opts.guaranteeOneA || opts.forbidA ? { forbidA: true } : {});
    const h = generateTavernHero(`h_${Date.now()}_${i}_${Math.floor(Math.random() * 999)}`, names, guildLevel, heroOpts);
    names.add(h.name);
    list.push(h);
  }
  return list;
}

/** Recompute derived stats (including equipped gear & heavy armor AGI penalty) and sync paper-doll & weapon skills. */
export function refreshHeroStats(h, syncSkills = false) {
  const naked = {};
  const effective = {};
  for (const k of STAT_KEYS) {
    naked[k] = Math.min(100, (h.baseStats[k] || 0) + (h.evStats?.[k] || 0));
    effective[k] = naked[k];
  }

  const eqMap = h.equipment || {};
  const extraDerived = {};
  for (const eq of Object.values(eqMap)) {
    if (!eq) continue;
    if (eq.baseStat) {
      effective[eq.baseStat.key] = Math.min(150, (effective[eq.baseStat.key] || 0) + eq.baseStat.val);
    }
    if (eq.agiPenalty) {
      effective.AGI = Math.max(1, (effective.AGI || 0) + eq.agiPenalty);
    }
    for (const [dk, dv] of Object.entries(eq.derivedBonuses || {})) {
      extraDerived[dk] = (extraDerived[dk] || 0) + dv;
    }
  }

  const prevMax = h.derived?.max_hp || 200;
  const computed = computeCombatStats(effective);
  for (const [dk, dv] of Object.entries(extraDerived)) {
    if (typeof computed[dk] === 'number') {
      computed[dk] = dk.includes('pct') || dk === 'crit_rate'
        ? Number((computed[dk] + dv).toFixed(1))
        : Math.round(computed[dk] + dv);
    }
  }
  const activeWeaponType = eqMap.weapon?.weaponType || h.appearance?.weaponType || 'greatsword';
  if (activeWeaponType === 'shield_sword') {
    computed.block_pct = Number(Math.min(80.0, (computed.block_pct || 0) + 8.0).toFixed(1));
  }
  h.derived = computed;
  const deltaHp = Math.max(0, h.derived.max_hp - prevMax);
  h.maxHp = h.derived.max_hp;
  h.maxMp = h.derived.max_mp;
  h.hp = Math.min(h.maxHp, (h.hp || h.maxHp) + deltaHp);
  h.curMp = Math.min(h.maxMp, h.curMp ?? h.maxMp);
  h.movePoints = h.derived.move_points;

  // Sync Paper-Doll layers from equipped gear
  if (h.appearance) {
    if (eqMap.weapon?.weaponType) h.appearance.weaponType = eqMap.weapon.weaponType;
    if (eqMap.armor?.armorClass) h.appearance.armorType = eqMap.armor.armorClass;
    h.appearance.helmetType = eqMap.helmet?.armorClass || 'none';
    h.sprite = renderPaperDollDataUrl(h.appearance);
  }

  // docs/04: Preserve learned skills on weapon swap (incompatible skills simply pause until swapped back)
  if (syncSkills && Array.isArray(h.skills)) {
    const wt = eqMap.weapon?.weaponType || h.appearance?.weaponType || 'greatsword';
    h.skills = h.skills.map(sk => {
      const base = SKILL_LIBRARY.find(lat => lat.id === sk.id) || sk;
      const copy = { ...base };
      if (wt === 'polearm' && copy.category === '武器戰技' && copy.range === 1) copy.range = 2;
      return copy;
    });
  }
}

/**
 * Deterministic 8:2 Dual-Track Growth (growth_counter % 5 === 0 -> Free EV pool).
 * Respects autoStatCap, single-stat 100 cap, evCap, and two-way overflow.
 */
/** docs/00: 7 Areas x 4 Floors = 28-floor linear naked-stat hard cap (175 -> 365, +7/floor, +28/area) */
export function getFloorNakedCap(area = 1, floor = 1) {
  const idx = Math.max(0, (area - 1) * 4 + (floor - 1));
  return idx >= 27 ? 365 : 175 + idx * 7;
}

export function getHeroGrowthSum(h) {
  if (!h) return 0;
  return STAT_KEYS.reduce((s, k) => s + (h.baseStats?.[k] || 0) + (h.evStats?.[k] || 0), 0) + (h.evUnspent || 0);
}

export function applyGrowthPoints(h, points, maxNakedSum = 365) {
  const gained = { auto: {}, ev: 0, capped: false, cap: maxNakedSum };
  if (typeof h.growthCounter !== 'number') h.growthCounter = 0;
  if (typeof h.evUnspent !== 'number') h.evUnspent = 0;

  const curTotal = getHeroGrowthSum(h);
  const allowed = Math.max(0, Math.min(points, maxNakedSum - curTotal));
  if (allowed <= 0 && curTotal >= maxNakedSum) {
    gained.capped = true;
    return gained;
  }

  const evUsedTotal = () => STAT_KEYS.reduce((s, k) => s + (h.evStats[k] || 0), 0) + h.evUnspent;
  const autoRoom = k => Math.min(h.autoStatCap[k] - h.baseStats[k], 100 - (h.baseStats[k] + (h.evStats[k] || 0)));

  for (let i = 0; i < allowed; i++) {
    const availAuto = STAT_KEYS.filter(k => autoRoom(k) > 0);
    const canEv = evUsedTotal() < h.evCap;
    if (availAuto.length === 0 && !canEv) break;

    h.growthCounter++;
    const wantEv = (h.growthCounter % 5 === 0);

    if ((wantEv && canEv) || (availAuto.length === 0 && canEv)) {
      h.evUnspent++;
      gained.ev++;
    } else if (availAuto.length > 0) {
      // Pick stat with largest remaining headroom to grow smoothly toward natural build
      availAuto.sort((a, b) => autoRoom(b) - autoRoom(a));
      const topRoom = autoRoom(availAuto[0]);
      const tied = availAuto.filter(k => autoRoom(k) === topRoom);
      const pickKey = tied[Math.floor(Math.random() * tied.length)];
      h.baseStats[pickKey]++;
      gained.auto[pickKey] = (gained.auto[pickKey] || 0) + 1;
    }
  }
  refreshHeroStats(h);
  return gained;
}

export function allocateEvPoint(h, statKey) {
  if (!h || h.evUnspent <= 0) return false;
  const curEv = h.evStats[statKey] || 0;
  const curTotal = (h.baseStats[statKey] || 0) + curEv;
  if (curEv >= 25 || curTotal >= 100) return false;
  h.evStats[statKey] = curEv + 1;
  h.evUnspent--;
  refreshHeroStats(h);
  return true;
}

export function respecEvPoints(h) {
  let refunded = 0;
  for (const k of STAT_KEYS) {
    refunded += (h.evStats[k] || 0);
    h.evStats[k] = 0;
  }
  if (refunded === 0) return false;
  h.evUnspent += refunded;
  refreshHeroStats(h);
  return true;
}
