/**
 * Gate Tactics Arena — Expanded Skill Library & 21 Core Keystones (docs/skills/401-423)
 * Pure 0-Token data & helper functions for Skillbook loadouts (up to 5 active skills)
 * and 150 / 250 / 330 Milestone Keystones.
 */

export const SKILL_LIBRARY = [
  // === Pure STR / Greatsword / Polearm ===
  { id: 's_cleave', name: '裂甲重斬', weapons: ['greatsword', 'shield_sword', 'polearm'], reqStats: { STR: 10 }, weight: 4, kind: 'attack_skill', ap: 1, mp: 0, cd: 1, range: 1, mult: 1.25, armor_break_turns: 2, desc: '強力劈斬造成 125% 物理傷並附加【破甲】（物防 -25%，2 輪）。' },
  { id: 's_heavy_sweep', name: '順劈重擊', weapons: ['greatsword', 'polearm'], reqStats: { STR: 16 }, weight: 5, kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 1, mult: 1.35, knockback: 1, desc: '全力揮擊造成 135% 物理傷並【擊退】1 格（撞牆觸發碰撞傷與失衡）。' },
  { id: 's_spear_thrust', name: '長槍穿刺', weapons: ['polearm'], reqStats: { STR: 10 }, weight: 4, kind: 'attack_skill', ap: 1, mp: 0, cd: 0, range: 2, mult: 1.18, armor_break_turns: 2, desc: '隔前排突刺 2 格內敵人，造成 118% 物理傷並附加【破甲】。' },
  { id: 's_execute_slash', name: '處決重劈', weapons: ['greatsword', 'polearm'], reqStats: { STR: 26 }, weight: 6, kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 1, mult: 1.45, bleed_bonus_mult: 1.80, desc: '對敵人劈下重擊（145% 物理傷）；若目標處於【流血】，倍率暴增至 180%！' },

  // === Pure CON / Shield / Bruiser ===
  { id: 's_shield_bash', name: '舉盾猛擊', weapons: ['shield_sword'], reqStats: { CON: 10 }, weight: 4, kind: 'attack_skill', ap: 1, mp: 0, cd: 1, range: 1, mult: 1.05, knockback: 1, desc: '以盾牌猛撞造成 105% 物理傷並【擊退】1 格。' },
  { id: 's_stomp', name: '震地重踏', weapons: ['greatsword', 'shield_sword', 'polearm'], reqStats: { CON: 16 }, weight: 5, kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 1, radius: 1, mult: 0.92, stagger: 100, desc: '震踏地面重擊近身敵人，造成 92% 物理傷並使其【失衡】（CTB +100）。' },
  { id: 's_iron_bastion', name: '磐石護鎧', weapons: ['shield_sword', 'greatsword'], reqStats: { CON: 22 }, weight: 5, kind: 'utility_spell', ap: 1, mp: 0, cd: 3, range: 1, shield_max_hp_pct: 0.14, self_only: true, desc: '立刻為自身生成 14% 最大生命值之護盾（吃魅力加成）並進入【堅守】。' },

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
  { id: 's_heal', name: '聖光治癒', weapons: ['staff', 'mace'], reqStats: { CHA: 10 }, weight: 4, kind: 'utility_spell', ap: 2, mp: 10, cd: 1, range: 4, heal_base_mult: 0.11, desc: '引導聖光為 4 格內 1 名友軍回復 11% 最大生命（吃魅力加成）。' },
  { id: 's_frost_bolt', name: '寒霜魔箭', weapons: ['staff', 'mace'], reqStats: { MAG: 16 }, weight: 5, kind: 'offensive_spell', ap: 2, mp: 10, cd: 2, range: 4, direct: true, mult: 1.18, frost_turns: 1, slow_pct: 0.22, slow_turns: 2, desc: '冰霜魔箭造成 118% 魔法傷，附加【結霜】（1 輪）並緩速 22%（2 輪）。' },
  { id: 's_flame_orb', name: '熾炎火球', weapons: ['staff', 'mace'], reqStats: { MAG: 20 }, weight: 6, kind: 'offensive_spell', ap: 2, mp: 12, cd: 2, range: 4, arc: true, mult: 1.25, burn_turns: 3, desc: '曲射烈焰火球造成 125% 魔法傷並附加【點燃】（每輪 5% 最大生命，3 輪）。' },
  { id: 's_aegis_prayer', name: '聖盾庇護', weapons: ['staff', 'mace'], reqStats: { CHA: 18 }, weight: 5, kind: 'utility_spell', ap: 1, mp: 10, cd: 2, range: 4, shield_max_hp_pct: 0.12, desc: '為 4 格內 1 名友軍施加 12% 最大生命之聖光護盾（吃魅力加成）。' },

  // === Dual-Stat Signature Skills (407-421) ===
  { id: 's_flame_slash', name: '裂焰重斬', weapons: ['greatsword', 'polearm'], reqStats: { STR: 18, MAG: 16 }, weight: 6, kind: 'attack_skill', ap: 2, mp: 8, cd: 2, range: 1, mult: 1.38, burn_turns: 3, desc: '【力魔】纏繞烈焰的斬擊，造成 138% 傷害並附加【點燃】（3 輪）。' },
  { id: 's_rock_armor', name: '晶岩重鎧', weapons: ['staff', 'mace', 'shield_sword'], reqStats: { CON: 18, MAG: 16 }, weight: 6, kind: 'utility_spell', ap: 1, mp: 10, cd: 3, range: 1, shield_max_hp_pct: 0.16, self_only: true, desc: '【體魔】凝聚晶岩護盾（16% 最大生命，吃魅力加成），搭配【魔鎧霸體】時免疫擊退！' },
  { id: 's_thunder_edge', name: '奔雷突刺', weapons: ['dagger', 'polearm'], reqStats: { AGI: 18, MAG: 16 }, weight: 6, kind: 'attack_skill', ap: 2, mp: 8, cd: 2, range: 2, mult: 1.32, stagger: 100, desc: '【敏魔】雷光突襲造成 132% 傷害並觸發【失衡】（CTB +100）。' },
  { id: 's_war_horn', name: '軍陣號令', weapons: ['shield_sword', 'polearm', 'staff', 'mace'], reqStats: { STR: 16, CHA: 16 }, weight: 5, kind: 'utility_spell', ap: 1, mp: 8, cd: 3, range: 4, pull_ctb: 120, desc: '【力魅】鼓舞 4 格內友軍，使其行動條立刻拉進 120 軌距！' },
];

// === 21 Authentic Core Keystones (1:1 from docs/skills/423_條件浮現核心天賦盤.txt) ===
export const CORE_KEYSTONES = [
  // 6 Pure Single-Stat (Naked stat >= 45)
  { id: 'ks_str', name: '引力', stats: ['STR'], reqMin: 45, desc: '對敵方觸發【擊退】改寫為朝自身【拉拽】1 格，並附加雙重緩速（移速與跑條速度同步下降）。', effect: { physDmgMult: 1.08 } },
  { id: 'ks_con', name: '不動如山', stats: ['CON'], reqMin: 45, desc: '完全免疫敵方【擊退】與【拉拽】；遭近戰擊退或任意拉拽時反作用力彈回施法者。', effect: { shieldCcImmune: true, drMult: 0.94 } },
  { id: 'ks_agi', name: '見縫插針', stats: ['AGI'], reqMin: 45, desc: '物理直接攻擊將 p = min(70%, 有效AGI × 0.25% × 方位倍率 1.0/1.3/1.6) 比例轉為無視物防之穿隙傷害；分支【借步】每輪首次背刺或潛行命中回 2 步並多 1 次步行。', effect: { exploitGap: true } },
  { id: 'ks_per', name: '洞察先機', stats: ['PER'], reqMin: 45, desc: '敵方準備施放主動技能時，依單向感知差 min(75%, ΔPER × 1.2%) 識破並阻止其本回合使用該技能（不消耗敵方資源，同敵單回合最多被封 1 招；自身每次行動間隔最多成功阻止 2 次，硬控或目標潛行時不觸發）。', effect: {} },
  { id: 'ks_mag', name: '奧術超載', stats: ['MAG'], reqMin: 45, desc: 'MP ≥ 50% 時自動超載：多耗 25% MP，使法術傷害或護盾量 +20%（詠唱軌距 -100）。', effect: { magDmgMult: 1.20 } },
  { id: 'ks_cha', name: '聖言迴響', stats: ['CHA'], reqMin: 45, desc: '單體治療或護盾自動以 35% 強度濺射給相鄰血量最低友軍；淨化／驅散差額 +8。', effect: { healMult: 1.18 } },

  // 15 Dual-Stat (Naked dual-stat sum >= 120)
  { id: 'ks_str_con', name: '後發先至', stats: ['STR', 'CON'], reqSum: 120, desc: '含裝有效 AGI ≤ 49 時生效：保底拉條由 8% 升至 12%，每受擊再自拉 -60 軌距（上限 -240）。', effect: { hitPull: 60, counterEmpower: 1.12 } },
  { id: 'ks_con_agi', name: '借力使力', stats: ['CON', 'AGI'], reqSum: 120, desc: '造成【失衡】時自身同步吸取 +100 軌距；閃避或格擋近戰時反施 1 次【失衡】。', effect: { dodgePull: 100 } },
  { id: 'ks_con_per', name: '枕戈待旦', stats: ['CON', 'PER'], reqSum: 120, desc: '自身行動結束至下次行動前，獲得 20% 受擊減傷與 20% 回合外反擊增傷。', effect: { drMult: 0.85 } },
  { id: 'ks_agi_mag', name: '電光石火', stats: ['AGI', 'MAG'], reqSum: 120, desc: '可分段移動；施放耗 MP 技後回復步數滑步，並可耗 MP 雷閃穿過敵方《堅守》。', effect: { spellPull: 50 } },
  { id: 'ks_agi_cha', name: '搖曳生姿', stats: ['AGI', 'CHA'], reqSum: 120, desc: '主動位移經過友軍時為其拉條 -80 並賦予輕身，自身疊加閃避（最高 +18%）與 -60 自拉條。', effect: { dodgeBonus: 8, dodgePull: 60 } },
  { id: 'ks_agi_per', name: '拒敵千里', stats: ['AGI', 'PER'], reqSum: 120, desc: '依與最近敵人 3D 距離自動切換狀態：4–5 格攻速傷 +10%、≥6 格攻速傷 +20%（≤2 格降傷 15%）。', effect: { speedMult: 1.10, physDmgMult: 1.10 } },
  { id: 'ks_per_mag', name: '寒冬', stats: ['PER', 'MAG'], reqSum: 120, desc: '命中已【結霜】敵人時施加【冰凍】（減速 -25%、破冰需額外 +1 AP）。', effect: { magDmgMult: 1.12 } },
  { id: 'ks_per_cha', name: '蓄勢待發', stats: ['PER', 'CHA'], reqSum: 120, desc: 'AP 跨輪繼承延至 4 輪；消耗舊 AP 施放技能每點 +7% 傷害／治療／護盾。', effect: { physDmgMult: 1.07, magDmgMult: 1.07 } },
  { id: 'ks_str_mag', name: '魔劍共振', stats: ['STR', 'MAG'], reqSum: 120, desc: '物理攻擊與進攻法術交替施放時，下一次異軌技能傷害 +25%。', effect: { alternateMult: 1.25 } },
  { id: 'ks_con_cha', name: '殉道聖光', stats: ['CON', 'CHA'], reqSum: 120, desc: '受擊傷害 25% 存入聖光池（上限 30% MaxHP），輪初均分治療半徑 2 環內受傷友軍。', effect: { lowHpDr: 0.85, healMult: 1.15 } },
  { id: 'ks_str_agi', name: '迅猛連擊', stats: ['STR', 'AGI'], reqSum: 120, desc: '近戰暴擊或擊殺時當輪 CTB 後搖 AP 懲罰歸 0，並回復 2 點步數池再走 1 格。', effect: { critPull: 80, vsBleedMult: 1.15 } },
  { id: 'ks_mag_cha', name: '厄咒主宰', stats: ['MAG', 'CHA'], reqSum: 120, desc: '詛咒抵抗強度 +15；目標每帶 1 種詛咒承受魔傷 +8%（上限 +24%），被解或死亡時爆出反噬魔傷。', effect: { magDmgMult: 1.12, healMpRefund: 6 } },
  { id: 'ks_str_per', name: '一箭穿心', stats: ['STR', 'PER'], reqSum: 120, desc: '單體直射攻擊技依雙方力量差＋高地差觸發【破勢】與撞牆【實體束縛】。', effect: { physPen: 0.15 } },
  { id: 'ks_str_cha', name: '勢如破竹', stats: ['STR', 'CHA'], reqSum: 120, desc: '造成失衡／暈眩／擊退時，為半徑 2 環友軍拉條 -50 並對目標附加魅力強化版【易傷】。', effect: { critPull: 50, applyVuln: true } },
  { id: 'ks_con_mag', name: '魔鎧霸體', stats: ['CON', 'MAG'], reqSum: 120, desc: '持盾（shield > 0）期間完全免疫【擊退／拉拽／暈眩】且護盾吸傷免詠唱退條。', effect: { shieldCcImmune: true } },
];

export function loadAll90Skills(jsonSkills) {
  if (!Array.isArray(jsonSkills) || jsonSkills.length === 0) return;
  SKILL_LIBRARY.splice(0, SKILL_LIBRARY.length, ...jsonSkills);
}

/** Apply selected [質變]/[強化] branches onto a skill copy deterministically. */
export function applySkillBranches(skill, selectedBranchIds = []) {
  if (!skill || !Array.isArray(selectedBranchIds) || selectedBranchIds.length === 0) return skill;
  const copy = { ...skill };
  for (const bid of selectedBranchIds) {
    const br = (skill.branches || []).find(b => b.id === bid);
    if (!br || !br.mod) continue;
    const m = br.mod;
    if (m.multBonus) copy.mult = Number(((copy.mult || 1.0) + m.multBonus).toFixed(2));
    if (m.cdDelta) copy.cd = Math.max(0, (copy.cd || 0) + m.cdDelta);
    if (m.apDelta) copy.ap = Math.max(1, (copy.ap || 1) + m.apDelta);
    if (m.apOverride !== undefined) copy.ap = Math.max(0, m.apOverride);
    if (m.knockbackBonus) copy.knockback = (copy.knockback || 0) + m.knockbackBonus;
    if (m.knockbackOverride !== undefined) copy.knockback = Math.max(0, m.knockbackOverride);
    if (m.rangeOverride !== undefined) copy.range = Math.max(0, m.rangeOverride);
    if (m.aoeRadiusOverride !== undefined) copy.aoe_radius = Math.max(0, m.aoeRadiusOverride);
    if (m.staggerBonus) copy.stagger = (copy.stagger || 0) + m.staggerBonus;
    if (m.pullRing2) copy.pullRing2 = true;
    if (m.ring2DmgMult !== undefined) copy.ring2DmgMult = m.ring2DmgMult;
    if (m.extraBoltMult) copy.extraBoltMult = m.extraBoltMult;
    if (m.bleed_turns) copy.bleed_turns = Math.max(copy.bleed_turns || 0, m.bleed_turns);
    if (m.poison_stacks) copy.poison_stacks = (copy.poison_stacks || 0) + m.poison_stacks;
    if (m.burn_turns) copy.burn_turns = Math.max(copy.burn_turns || 0, m.burn_turns);
    if (m.frost_turns) copy.frost_turns = Math.max(copy.frost_turns || 0, m.frost_turns);
    if (m.armor_break_turns) copy.armor_break_turns = Math.max(copy.armor_break_turns || 0, m.armor_break_turns);
    if (m.shieldBonus && copy.shield_max_hp_pct) copy.shield_max_hp_pct = Number((copy.shield_max_hp_pct + m.shieldBonus).toFixed(2));
  }
  return copy;
}

export const MILESTONE_THRESHOLDS = [150, 250, 330];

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

export function checkKeystoneRequirement(h, ks) {
  const val = k => (h.baseStats?.[k] || 0) + (h.evStats?.[k] || 0);
  if (ks.reqMin) {
    const cur = val(ks.stats[0]);
    return { met: cur >= ks.reqMin, text: `裸體 ${ks.stats[0]} ≥ ${ks.reqMin}（目前 ${cur}）` };
  }
  const cur = ks.stats.reduce((s, k) => s + val(k), 0);
  return { met: cur >= (ks.reqSum || 120), text: `裸體 ${ks.stats.join('+')} ≥ ${ks.reqSum || 120}（目前 ${cur}）` };
}

/** Return keystones relevant to hero's top 3 stats (with met/unmet threshold status). */
export function getSurfacedKeystones(h) {
  const keys = ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'];
  const sorted = [...keys].sort(
    (a, b) => ((h.baseStats?.[b] || 0) + (h.evStats?.[b] || 0)) - ((h.baseStats?.[a] || 0) + (h.evStats?.[a] || 0))
  );
  const top3 = new Set(sorted.slice(0, 3));
  return CORE_KEYSTONES
    .filter(ks => ks.stats.every(s => top3.has(s)))
    .sort((a, b) => (checkKeystoneRequirement(h, b).met ? 1 : 0) - (checkKeystoneRequirement(h, a).met ? 1 : 0));
}
