/**
 * Gate Tactics Arena — Pure 6-Stat Formulas & Tavern Hero Generator (100% 0-Token)
 * Player-facing clean version: no class titles, graded total potential, auto-unlocked starter skills.
 */

import { generateHumanAppearance, renderPaperDollDataUrl } from './paperdoll.js';

export const STAT_KEYS = ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'];

export const PERSONALITIES = [
  { id: 'shrewd', name: '精明幹練', rare: false, desc: '優先打斷詠唱、破勢與拆陣' },
  { id: 'bloodthirsty', name: '嗜血好戰', rare: false, desc: '優先追擊殘血與流血目標' },
  { id: 'ironwall', name: '銅牆鐵壁', rare: false, desc: '優先卡位護排與開啟防禦態勢' },
  { id: 'highground', name: '高地獵手', rare: false, desc: '偏好搶佔高台與拉開射界' },
  { id: 'wrecker', name: '地形破壞狂', rare: false, desc: '擅長將敵人推撞牆壁或高台' },
  { id: 'tactician', name: '冷靜佈局', rare: false, desc: '偏好先手增益與異常前置' },
  { id: 'allin', name: '孤注一擲', rare: false, desc: '低血量時全力進攻爆發' },
  { id: 'cautious', name: '謹慎游擊', rare: false, desc: '偏好避開敵方警戒與集火區' },
  { id: 'elusive', name: '神出鬼沒', rare: false, desc: '偏好側翼繞背襲擊後排' },
  { id: 'careless', name: '粗心大意', rare: false, negative: true, desc: '走位較大意，但天生體格略優' },
  { id: 'chosen', name: '天選之人', rare: true, desc: '每輪首次判定自動兩次取優' },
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

export const ENEMY_GAMBIT_CONDITIONS = [
  { id: 'always', label: '隨時（冷卻好就放）' },
  { id: 'enemy_in_range', label: '敵人在射程內' },
  { id: 'enemy_hp_lt_50', label: '目標敵人血量 < 50%' },
  { id: 'enemy_charging', label: '敵方正在蓄力／詠唱' },
  { id: 'self_hp_gt_40', label: '自身血量 > 40%' },
];

export const ALLY_GAMBIT_CONDITIONS = [
  { id: 'ally_hp_lt_65', label: '我方有人血量 < 65%' },
  { id: 'ally_hp_lt_40', label: '我方有人血量 < 40%' },
  { id: 'always', label: '隨時（冷卻好就放）' },
];

export const ENEMY_GAMBIT_TARGETS = [
  { id: 'nearest_enemy', label: '最近敵人' },
  { id: 'lowest_hp_enemy', label: '血量最低敵人' },
  { id: 'highest_threat', label: '頭目／菁英優先' },
];

export const ALLY_GAMBIT_TARGETS = [
  { id: 'lowest_hp_ally', label: '血量最低友軍' },
  { id: 'self', label: '自身' },
];

export function isAllySupportSkill(sk) {
  return !!(sk && sk.kind === 'utility_spell' && (sk.heal_max_hp_pct || sk.heal_base_mult));
}

export function buildDefaultGambits(skills) {
  return skills.map(sk => {
    if (sk.heal_base_mult) {
      return { enabled: true, condition: 'ally_hp_lt_65', target: 'lowest_hp_ally', skillId: sk.id };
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

// Plan A: Weapon-Compatible Starter Skill Pool (each weapon has 2-3 dedicated skills)
export const HERO_STARTER_SKILLS = [
  // Greatsword / Polearm / Shield-Sword Melee
  { id: 's_cleave', name: '裂甲重斬', weapons: ['greatsword', 'shield_sword', 'polearm'], reqStat: 'STR', reqVal: 10, kind: 'attack_skill', ap: 1, mp: 0, cd: 0, range: 1, mult: 1.25, armor_break_turns: 2, desc: '強力劈斬，造成 125% 物理傷害並附加【破甲】（物防 -25%，持續 2 輪）。' },
  { id: 's_heavy_sweep', name: '順劈重擊', weapons: ['greatsword', 'polearm'], reqStat: 'STR', reqVal: 16, kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 1, mult: 1.30, knockback: 1, desc: '全力揮擊造成 130% 物理傷害並【擊退】1 格（撞牆觸發碰撞傷與失衡）。' },
  { id: 's_stomp', name: '震地重踏', weapons: ['greatsword', 'shield_sword'], reqStat: 'CON', reqVal: 16, kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 1, radius: 1, mult: 0.90, stagger: 100, desc: '震踏地面重擊近身敵人，造成 90% 物理傷害並使其【失衡】（退條 +100）。' },
  { id: 's_shield_bash', name: '舉盾猛擊', weapons: ['shield_sword'], reqStat: 'CON', reqVal: 10, kind: 'attack_skill', ap: 1, mp: 0, cd: 1, range: 1, mult: 1.05, knockback: 1, desc: '以盾牌猛撞目標造成 105% 物理傷害並【擊退】1 格。' },
  { id: 's_spear_thrust', name: '長槍穿刺', weapons: ['polearm'], reqStat: 'STR', reqVal: 10, kind: 'attack_skill', ap: 1, mp: 0, cd: 0, range: 2, mult: 1.15, armor_break_turns: 2, desc: '隔著前排突刺 2 格內敵人，造成 115% 物理傷害並附加【破甲】。' },
  // Daggers
  { id: 's_venom', name: '淬毒短刃', weapons: ['dagger'], reqStat: 'AGI', reqVal: 10, kind: 'attack_skill', ap: 1, mp: 0, cd: 1, range: 1, mult: 1.00, poison_stacks: 3, desc: '以淬毒短刃突刺，造成 100% 物理傷害並疊加 3 層【中毒】。' },
  { id: 's_flank_cut', name: '側襲切脈', weapons: ['dagger'], reqStat: 'AGI', reqVal: 14, kind: 'attack_skill', ap: 1, mp: 0, cd: 1, range: 1, mult: 1.10, flank_bleed_turns: 3, desc: '俐落短刃割擊；自側翼或背後命中時必附加【流血】（3 輪）。' },
  { id: 's_shadow_stab', name: '影步背刺', weapons: ['dagger'], reqStat: 'AGI', reqVal: 18, kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 1, mult: 1.20, guaranteed_crit_stealth_or_rear: true, desc: '突襲要害造成 120% 物理傷害；自正背後命中時必定暴擊！' },
  // Bows / Crossbows (Strictly Ranged!)
  { id: 's_snipe', name: '信號箭', weapons: ['bow'], reqStat: 'PER', reqVal: 10, kind: 'attack_skill', ap: 1, mp: 0, cd: 0, range: 5, arc: true, mult: 1.05, desc: '遠程曲射（無視前排阻擋），對 5 格內目標造成 105% 物理傷害。' },
  { id: 's_pierce_shot', name: '貫穿狙擊', weapons: ['bow'], reqStat: 'PER', reqVal: 16, kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 5, direct: true, mult: 1.35, armor_break_turns: 2, desc: '遠程直線狙擊造成 135% 物理傷害並附加【破甲】（2 輪）。' },
  { id: 's_poison_arrow', name: '牽制毒箭', weapons: ['bow'], reqStat: 'AGI', reqVal: 12, kind: 'attack_skill', ap: 1, mp: 0, cd: 2, range: 4, arc: true, mult: 0.90, poison_stacks: 2, slow_pct: 0.15, slow_turns: 2, desc: '曲射毒箭造成 90% 傷害，疊加 2 層【中毒】並緩速 15%（2 輪）。' },
  // Staff / Mace (Spells & Healing)
  { id: 's_bolt', name: '裂隙奧彈', weapons: ['staff', 'mace'], reqStat: 'MAG', reqVal: 10, kind: 'offensive_spell', ap: 1, mp: 6, cd: 0, range: 5, direct: true, mult: 1.25, desc: '發射直射魔導彈，對 5 格內敵人造成 125% 魔法傷害。' },
  { id: 's_heal', name: '聖光治癒', weapons: ['staff', 'mace'], reqStat: 'CHA', reqVal: 10, kind: 'utility_spell', ap: 1, mp: 8, cd: 0, range: 4, heal_base_mult: 0.24, desc: '引導聖光為 4 格內 1 名友軍回復 24% 最大生命（受魅力治療加成）。' },
  { id: 's_frost_bolt', name: '寒霜魔箭', weapons: ['staff', 'mace'], reqStat: 'MAG', reqVal: 16, kind: 'offensive_spell', ap: 2, mp: 10, cd: 2, range: 4, direct: true, mult: 1.15, slow_pct: 0.20, slow_turns: 2, desc: '發射冰霜魔箭造成 115% 魔法傷害並使目標緩速 20%（2 輪）。' },
];

export function formatSkillTooltip(sk) {
  if (!sk) return '';
  const typeLabel = sk.kind === 'offensive_spell' ? '攻擊法術' : sk.kind === 'utility_spell' ? '輔助法術' : '物理戰技';
  const costs = [`${sk.ap || 1} AP`];
  if (sk.mp > 0) costs.push(`${sk.mp} MP`);
  if (sk.cd > 0) costs.push(`冷卻 ${sk.cd} 輪`);
  const rng = sk.range ? `射程 ${sk.range}` : '自身';
  const desc = sk.desc || (sk.heal_max_hp_pct ? `為友軍回復 ${Math.round(sk.heal_max_hp_pct * 100)}% 最大生命。` : `造成 ${Math.round((sk.mult || 1) * 100)}% 傷害。`);
  return `【${sk.name}】｜${typeLabel}\n消耗：${costs.join(' / ')} ｜ ${rng}\n${desc}`;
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

  const phys_atk = Math.round(12 + s.STR * 2.2 + s.AGI * 0.7);
  const mag_atk = Math.round(10 + s.MAG * 2.6);
  const phys_def = Math.round(5 + s.CON * 1.6 + s.STR * 0.7);
  const mag_def = Math.round(5 + s.MAG * 1.5 + s.PER * 0.8);
  const max_hp = Math.round(80 + s.CON * 14);
  const max_mp = Math.round(40 + s.MAG * 6);
  const ctb_speed = Math.round(100 + s.AGI * 3.0 + s.PER * 1.5);
  const crit_rate = Number(Math.max(1.0, Math.min(85.0, 4.0 + s.AGI * 0.28 + s.PER * 0.28)).toFixed(1));
  const phys_crit_dmg = Number(Math.max(110.0, 140.0 + s.STR * 1.8).toFixed(1));
  const mag_crit_dmg = Number(Math.max(110.0, 140.0 + s.MAG * 1.8).toFixed(1));
  const status_res = Number(Math.min(95.0, eco * 0.50 + ech * 0.44).toFixed(1));
  const heal_shield_pct = Number((100.0 + s.CHA * 4.5).toFixed(1));
  const mp_regen = Number((3 + s.CHA * 0.4).toFixed(1));

  const block_pct = Number(Math.min(73.5, est * 0.70).toFixed(1));
  const dodge_pct = Number(Math.max(0.0, Math.min(70.0, eag * 0.45)).toFixed(1));
  const toughness_pct = Number(Math.min(55.7, eco * 0.53).toFixed(1));
  const accuracy_pct = Number((epe * 0.55).toFixed(1));
  const mag_pen_pct = Number(Math.min(49.4, ema * 0.47).toFixed(1));
  const leadership_ally_dmg_pct = Number(Math.min(44.1, ech * 0.42).toFixed(1));
  const move_points = s.AGI >= 30 ? 8 : 6;

  return {
    phys_atk, mag_atk, phys_def, mag_def, max_hp, max_mp, ctb_speed,
    crit_rate, phys_crit_dmg, mag_crit_dmg, status_res, heal_shield_pct, mp_regen,
    block_pct, dodge_pct, toughness_pct, accuracy_pct, mag_pen_pct, leadership_ally_dmg_pct,
    move_points,
  };
}

function inferBehaviorMode(stats) {
  const { STR, AGI, CON, PER, MAG, CHA } = stats;
  if (CHA >= Math.max(STR, AGI, PER) && CHA >= 18) return 'support';
  if (CON >= 22 && STR >= 18) return 'hold_line';
  if (PER >= 20 && (MAG >= 18 || AGI >= 18)) return 'snipe';
  if (AGI >= 22) return 'flank';
  if (MAG >= 20) return 'kite';
  return 'vanguard';
}

export function unlockWeaponSkills(stats, weaponType) {
  const wt = weaponType || 'greatsword';
  const compat = HERO_STARTER_SKILLS.filter(sk => (!sk.weapons || sk.weapons.includes(wt)) && (stats[sk.reqStat] || 0) >= sk.reqVal);
  compat.sort((a, b) => (stats[b.reqStat] || 0) - (stats[a.reqStat] || 0));
  return compat.slice(0, 3).map(sk => {
    const copy = { ...sk };
    // Polearms inherit 2-hex range on melee skills per 04 spec
    if (wt === 'polearm' && copy.range === 1) copy.range = 2;
    return copy;
  });
}

function randInt(lo, hi) {
  return lo + Math.floor(Math.random() * (hi - lo + 1));
}

export function generateTavernHero(uid, usedNames = new Set(), guildLevel = 1) {
  const r = Math.random();
  // Starter rundown guild (Lv.1): mostly D/C/B, rare A (5%), no S-grade legends yet
  let totalPotentialCap;
  if (guildLevel <= 1) {
    totalPotentialCap = r < 0.05 ? randInt(295, 318) : r < 0.40 ? randInt(260, 294) : randInt(205, 259);
  } else {
    totalPotentialCap = r < 0.04 ? randInt(330, 360) : r < 0.25 ? randInt(295, 329) : randInt(230, 294);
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

  if (pickedPers.some(p => p.id === 'careless')) {
    baseStats[primary[0]] += 4;
  }

  const derived = computeCombatStats(baseStats);
  const availNames = HERO_NAMES.filter(n => !usedNames.has(n));
  const name = availNames.length > 0
    ? availNames[randInt(0, availNames.length - 1)]
    : HERO_NAMES[randInt(0, HERO_NAMES.length - 1)];
  const appearance = generateHumanAppearance(baseStats);
  const sprite = renderPaperDollDataUrl(appearance);
  const behaviorMode = inferBehaviorMode(baseStats);
  const skills = unlockWeaponSkills(baseStats, appearance.weaponType);
  const gambits = buildDefaultGambits(skills);

  return {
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
    equipment: { weapon: null, armor: null, helmet: null, boots: null, accessory: null },
    derived,
    hp: derived.max_hp,
    maxHp: derived.max_hp,
    curMp: derived.max_mp,
    maxMp: derived.max_mp,
    movePoints: derived.move_points,
    personalities: pickedPers,
    behaviorMode,
    skills,
    gambits,
    reserveApWhenReady: false,
    recruited: false,
  };
}

export function generateTavernBatch(count = 5, usedNames = new Set()) {
  const list = [];
  const names = new Set(usedNames);
  for (let i = 0; i < count; i++) {
    const h = generateTavernHero(`h_${Date.now()}_${i}_${Math.floor(Math.random() * 999)}`, names);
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

  // Re-filter skills strictly by current weapon type when weapon changes
  if (syncSkills) {
    const wt = eqMap.weapon?.weaponType || h.appearance?.weaponType || 'greatsword';
    h.skills = unlockWeaponSkills(naked, wt);
    h.gambits = buildDefaultGambits(h.skills);
  }
}

/**
 * Deterministic 8:2 Dual-Track Growth (growth_counter % 5 === 0 -> Free EV pool).
 * Respects autoStatCap, single-stat 100 cap, evCap, and two-way overflow.
 */
export function applyGrowthPoints(h, points) {
  const gained = { auto: {}, ev: 0 };
  if (typeof h.growthCounter !== 'number') h.growthCounter = 0;
  if (typeof h.evUnspent !== 'number') h.evUnspent = 0;

  const evUsedTotal = () => STAT_KEYS.reduce((s, k) => s + (h.evStats[k] || 0), 0) + h.evUnspent;
  const autoRoom = k => Math.min(h.autoStatCap[k] - h.baseStats[k], 100 - (h.baseStats[k] + (h.evStats[k] || 0)));

  for (let i = 0; i < points; i++) {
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
