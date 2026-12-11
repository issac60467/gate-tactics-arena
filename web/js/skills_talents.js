/**
 * Gate Tactics Arena — Expanded Skill Library & 21 Core Keystones (docs/skills/401-423)
 * Pure 0-Token data & helper functions for Skillbook loadouts (up to 5 active skills)
 * and 80 / 170 / 260 Milestone Keystones.
 */

export const SKILL_LIBRARY = [
  // === Pure STR / Greatsword / Polearm ===
  { id: 's_cleave', name: '裂甲重斬', weapons: ['greatsword', 'shield_sword', 'polearm'], reqStats: { STR: 10 }, weight: 4, kind: 'attack_skill', ap: 1, mp: 0, cd: 0, range: 1, mult: 1.25, armor_break_turns: 2, desc: '強力劈斬造成 125% 物理傷並附加【破甲】（物防 -25%，2 輪）。' },
  { id: 's_heavy_sweep', name: '順劈重擊', weapons: ['greatsword', 'polearm'], reqStats: { STR: 16 }, weight: 5, kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 1, mult: 1.35, knockback: 1, desc: '全力揮擊造成 135% 物理傷並【擊退】1 格（撞牆觸發碰撞傷與失衡）。' },
  { id: 's_spear_thrust', name: '長槍穿刺', weapons: ['polearm'], reqStats: { STR: 10 }, weight: 4, kind: 'attack_skill', ap: 1, mp: 0, cd: 0, range: 2, mult: 1.18, armor_break_turns: 2, desc: '隔前排突刺 2 格內敵人，造成 118% 物理傷並附加【破甲】。' },
  { id: 's_execute_slash', name: '處決重劈', weapons: ['greatsword', 'polearm'], reqStats: { STR: 26 }, weight: 6, kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 1, mult: 1.45, bleed_bonus_mult: 1.80, desc: '對敵人劈下重擊（145% 物理傷）；若目標處於【流血】，倍率暴增至 180%！' },

  // === Pure CON / Shield / Bruiser ===
  { id: 's_shield_bash', name: '舉盾猛擊', weapons: ['shield_sword'], reqStats: { CON: 10 }, weight: 4, kind: 'attack_skill', ap: 1, mp: 0, cd: 1, range: 1, mult: 1.05, knockback: 1, desc: '以盾牌猛撞造成 105% 物理傷並【擊退】1 格。' },
  { id: 's_stomp', name: '震地重踏', weapons: ['greatsword', 'shield_sword', 'polearm'], reqStats: { CON: 16 }, weight: 5, kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 1, radius: 1, mult: 0.92, stagger: 100, desc: '震踏地面重擊近身敵人，造成 92% 物理傷並使其【失衡】（CTB +100）。' },
  { id: 's_iron_bastion', name: '磐石護鎧', weapons: ['shield_sword', 'greatsword'], reqStats: { CON: 22 }, weight: 5, kind: 'utility_spell', ap: 1, mp: 0, cd: 3, range: 1, shield_max_hp_pct: 0.22, self_only: true, desc: '立刻為自身生成 22% 最大生命值之護盾並進入【堅守】。' },

  // === Pure AGI / Dagger ===
  { id: 's_venom', name: '淬毒短刃', weapons: ['dagger'], reqStats: { AGI: 10 }, weight: 4, kind: 'attack_skill', ap: 1, mp: 0, cd: 1, range: 1, mult: 1.00, poison_stacks: 3, desc: '淬毒突刺造成 100% 物理傷並疊加 3 層【中毒】。' },
  { id: 's_flank_cut', name: '側襲切脈', weapons: ['dagger'], reqStats: { AGI: 14 }, weight: 4, kind: 'attack_skill', ap: 1, mp: 0, cd: 1, range: 1, mult: 1.12, flank_bleed_turns: 3, desc: '俐落割擊；自側翼或背後命中時必附加【流血】（3 輪）。' },
  { id: 's_shadow_stab', name: '影步背刺', weapons: ['dagger'], reqStats: { AGI: 18 }, weight: 6, kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 1, mult: 1.25, guaranteed_crit_stealth_or_rear: true, desc: '突襲要害造成 125% 物理傷；自正背後命中時必定暴擊！' },

  // === Pure PER / Bow ===
  { id: 's_snipe', name: '信號箭', weapons: ['bow'], reqStats: { PER: 10 }, weight: 4, kind: 'attack_skill', ap: 1, mp: 0, cd: 0, range: 5, arc: true, mult: 1.05, desc: '遠程曲射（無視前排阻擋），對 5 格內目標造成 105% 物理傷。' },
  { id: 's_pierce_shot', name: '貫穿狙擊', weapons: ['bow'], reqStats: { PER: 16 }, weight: 5, kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 5, direct: true, mult: 1.38, armor_break_turns: 2, desc: '直線狙擊造成 138% 物理傷並附加【破甲】（2 輪）。' },
  { id: 's_poison_arrow', name: '牽制毒箭', weapons: ['bow'], reqStats: { AGI: 12, PER: 12 }, weight: 5, kind: 'attack_skill', ap: 1, mp: 0, cd: 2, range: 4, arc: true, mult: 0.92, poison_stacks: 2, slow_pct: 0.15, slow_turns: 2, desc: '曲射毒箭造成 92% 傷害，疊加 2 層【中毒】並緩速 15%（2 輪）。' },
  { id: 's_hawk_salvo', name: '蒼鷹連射', weapons: ['bow'], reqStats: { PER: 24 }, weight: 6, kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 5, arc: true, mult: 1.55, stagger: 80, desc: '高空曲射三連矢造成 155% 物理傷並附加【失衡】（CTB +80）。' },

  // === Pure MAG & CHA / Staff & Mace ===
  { id: 's_bolt', name: '裂隙奧彈', weapons: ['staff', 'mace'], reqStats: { MAG: 10 }, weight: 4, kind: 'offensive_spell', ap: 1, mp: 6, cd: 0, range: 5, direct: true, mult: 1.25, desc: '發射直射魔導彈，對 5 格內敵人造成 125% 魔法傷。' },
  { id: 's_heal', name: '聖光治癒', weapons: ['staff', 'mace'], reqStats: { CHA: 10 }, weight: 4, kind: 'utility_spell', ap: 1, mp: 8, cd: 0, range: 4, heal_base_mult: 0.24, desc: '引導聖光為 4 格內 1 名友軍回復 24% 最大生命（吃魅力加成）。' },
  { id: 's_frost_bolt', name: '寒霜魔箭', weapons: ['staff', 'mace'], reqStats: { MAG: 16 }, weight: 5, kind: 'offensive_spell', ap: 2, mp: 10, cd: 2, range: 4, direct: true, mult: 1.18, slow_pct: 0.22, slow_turns: 2, desc: '冰霜魔箭造成 118% 魔法傷並使目標緩速 22%（2 輪）。' },
  { id: 's_flame_orb', name: '熾炎火球', weapons: ['staff', 'mace'], reqStats: { MAG: 20 }, weight: 6, kind: 'offensive_spell', ap: 2, mp: 12, cd: 2, range: 4, arc: true, mult: 1.25, burn_turns: 3, desc: '曲射烈焰火球造成 125% 魔法傷並附加【點燃】（每輪 5% 最大生命，3 輪）。' },
  { id: 's_aegis_prayer', name: '聖盾庇護', weapons: ['staff', 'mace'], reqStats: { CHA: 18 }, weight: 5, kind: 'utility_spell', ap: 1, mp: 10, cd: 2, range: 4, shield_max_hp_pct: 0.20, desc: '為 4 格內 1 名友軍施加 20% 最大生命之聖光護盾。' },

  // === Dual-Stat Signature Skills (407-421) ===
  { id: 's_flame_slash', name: '裂焰重斬', weapons: ['greatsword', 'polearm'], reqStats: { STR: 18, MAG: 16 }, weight: 6, kind: 'attack_skill', ap: 2, mp: 8, cd: 2, range: 1, mult: 1.38, burn_turns: 3, desc: '【力魔】纏繞烈焰的斬擊，造成 138% 傷害並附加【點燃】（3 輪）。' },
  { id: 's_rock_armor', name: '晶岩重鎧', weapons: ['staff', 'mace', 'shield_sword'], reqStats: { CON: 18, MAG: 16 }, weight: 6, kind: 'utility_spell', ap: 1, mp: 10, cd: 3, range: 1, shield_max_hp_pct: 0.28, self_only: true, desc: '【體魔】凝聚晶岩護盾（28% 最大生命），搭配【魔鎧霸體】時免疫擊退！' },
  { id: 's_thunder_edge', name: '奔雷突刺', weapons: ['dagger', 'polearm'], reqStats: { AGI: 18, MAG: 16 }, weight: 6, kind: 'attack_skill', ap: 2, mp: 8, cd: 2, range: 2, mult: 1.32, stagger: 100, desc: '【敏魔】雷光突襲造成 132% 傷害並觸發【失衡】（CTB +100）。' },
  { id: 's_war_horn', name: '軍陣號令', weapons: ['shield_sword', 'polearm', 'staff', 'mace'], reqStats: { STR: 16, CHA: 16 }, weight: 5, kind: 'utility_spell', ap: 1, mp: 8, cd: 3, range: 4, pull_ctb: 120, desc: '【力魅】鼓舞 4 格內友軍，使其行動條立刻拉進 120 軌距！' },
];

// === 21 Full Core Keystones (docs/skills/423) ===
export const CORE_KEYSTONES = [
  // 6 Pure Single-Stat
  { id: 'ks_str', name: '力拔山兮', stats: ['STR'], desc: '物理攻擊與撞牆碰撞傷害常駐 +10%。', effect: { physDmgMult: 1.10 } },
  { id: 'ks_agi', name: '疾風連影', stats: ['AGI'], desc: '行動條跑速常駐 +8%，閃避成功時拉條 -60。', effect: { speedMult: 1.08, dodgePull: 60 } },
  { id: 'ks_con', name: '鋼筋鐵骨', stats: ['CON'], desc: '最大生命 +10%，全受擊傷害常駐減免 6%。', effect: { drMult: 0.94 } },
  { id: 'ks_per', name: '洞悉弱點', stats: ['PER'], desc: '暴擊率常駐 +8%，高地增傷額外提升。', effect: { critBonus: 8 } },
  { id: 'ks_mag', name: '魔能湧泉', stats: ['MAG'], desc: '法術傷害常駐 +10%，每輪魔力回復 +4。', effect: { magDmgMult: 1.10, mpRegenBonus: 4 } },
  { id: 'ks_cha', name: '聖光恩澤', stats: ['CHA'], desc: '治療與護盾效果常駐 +15%。', effect: { healMult: 1.15 } },

  // 15 Dual-Stat
  { id: 'ks_str_agi', name: '狂血追擊', stats: ['STR', 'AGI'], desc: '攻擊處於【流血】狀態的敵人時，傷害 +18%。', effect: { vsBleedMult: 1.18 } },
  { id: 'ks_str_con', name: '後發先至', stats: ['STR', 'CON'], desc: '承受敵方攻擊後自身獲得 -60 CTB 拉條，且下一次攻擊傷害 +12%。', effect: { hitPull: 60, counterEmpower: 1.12 } },
  { id: 'ks_str_per', name: '破甲貫心', stats: ['STR', 'PER'], desc: '物理攻擊無視目標 15% 物理防禦。', effect: { physPen: 0.15 } },
  { id: 'ks_str_mag', name: '魔劍共振', stats: ['STR', 'MAG'], desc: '物理攻擊與法術交替施放時，傷害 +25%。', effect: { alternateMult: 1.25 } },
  { id: 'ks_str_cha', name: '勢如破竹', stats: ['STR', 'CHA'], desc: '暴擊或擊殺時自身拉條 -50，並對目標附加【易傷】（+15% 承傷）。', effect: { critPull: 50, applyVuln: true } },
  { id: 'ks_agi_con', name: '柔韌卸力', stats: ['AGI', 'CON'], desc: '閃避率 +5%，且承受暴擊傷害降低 20%。', effect: { dodgeBonus: 5, drMult: 0.95 } },
  { id: 'ks_agi_per', name: '死角狙殺', stats: ['AGI', 'PER'], desc: '側翼或背後命中時暴擊率額外 +15%。', effect: { flankCritBonus: 15 } },
  { id: 'ks_agi_mag', name: '電光石火', stats: ['AGI', 'MAG'], desc: '施放法術後自身拉條 -50。', effect: { spellPull: 50 } },
  { id: 'ks_agi_cha', name: '搖曳生姿', stats: ['AGI', 'CHA'], desc: '閃避率 +6%，閃避成功時自身拉條 -60。', effect: { dodgeBonus: 6, dodgePull: 60 } },
  { id: 'ks_con_per', name: '不動狙位', stats: ['CON', 'PER'], desc: '未移動直接出手時，傷害 +14%。', effect: { stationaryMult: 1.14 } },
  { id: 'ks_con_mag', name: '魔鎧霸體', stats: ['CON', 'MAG'], desc: '身上持有護盾時免疫【擊退】與【暈眩】！', effect: { shieldCcImmune: true } },
  { id: 'ks_con_cha', name: '殉道聖光', stats: ['CON', 'CHA'], desc: '低於 50% 血量時受擊減傷 +15% 且受治療量 +20%。', effect: { lowHpDr: 0.85 } },
  { id: 'ks_per_mag', name: '奧術鎖定', stats: ['PER', 'MAG'], desc: '遠程法術傷害 +12%，無視草叢閃避。', effect: { magDmgMult: 1.12 } },
  { id: 'ks_per_cha', name: '蓄勢待發', stats: ['PER', 'CHA'], desc: '保留 AP 未耗盡時，下輪首次攻擊傷害 +12%。', effect: { physDmgMult: 1.07, magDmgMult: 1.07 } },
  { id: 'ks_mag_cha', name: '星輝共鳴', stats: ['MAG', 'CHA'], desc: '施放治療或護盾時，回復自身 6 點魔力。', effect: { healMpRefund: 6 } },
];

export const MILESTONE_THRESHOLDS = [80, 170, 260];

export function getHeroNakedSum(h) {
  const keys = ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'];
  return keys.reduce((acc, k) => acc + (h.baseStats?.[k] || 0) + (h.evStats?.[k] || 0), 0);
}

export function getUnlockedKeystoneSlots(h) {
  const sum = getHeroNakedSum(h);
  return MILESTONE_THRESHOLDS.filter(t => sum >= t).length;
}

export function getMaxSkillWeight(h) {
  return Math.min(30, Math.max(12, Math.floor(getHeroNakedSum(h) / 10) + 4));
}

/** Return keystones surfaced for a hero based on their top 3 naked stats. */
export function getSurfacedKeystones(h) {
  const keys = ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'];
  const sorted = [...keys].sort(
    (a, b) => ((h.baseStats?.[b] || 0) + (h.evStats?.[b] || 0)) - ((h.baseStats?.[a] || 0) + (h.evStats?.[a] || 0))
  );
  const top3 = new Set(sorted.slice(0, 3));
  return CORE_KEYSTONES.filter(ks => ks.stats.every(s => top3.has(s)));
}
