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
  { id: 's_bolt', name: '裂隙奧彈', weapons: ['staff', 'mace'], reqStats: { MAG: 10 }, weight: 4, kind: 'offensive_spell', ap: 1, mp: 0, cd: 0, range: 5, direct: true, mult: 1.25, desc: '發射直射魔導彈，對 5 格內敵人造成 125% 魔法傷。' },
  { id: 's_heal', name: '聖光治癒', weapons: ['staff', 'mace'], reqStats: { CHA: 10 }, weight: 4, kind: 'utility_spell', ap: 2, mp: 0, cd: 1, range: 4, heal_base_mult: 0.11, desc: '引導聖光為 4 格內 1 名友軍回復 11% 最大生命（吃魅力加成）。' },
  { id: 's_frost_bolt', name: '寒霜魔箭', weapons: ['staff', 'mace'], reqStats: { MAG: 16 }, weight: 5, kind: 'offensive_spell', ap: 2, mp: 0, cd: 2, range: 4, direct: true, mult: 1.18, frost_turns: 1, slow_pct: 0.22, slow_turns: 2, desc: '冰霜魔箭造成 118% 魔法傷，附加【結霜】（1 輪）並緩速 22%（2 輪）。' },
  { id: 's_flame_orb', name: '熾炎火球', weapons: ['staff', 'mace'], reqStats: { MAG: 20 }, weight: 6, kind: 'offensive_spell', ap: 2, mp: 0, cd: 2, range: 4, arc: true, mult: 1.25, burn_turns: 3, desc: '曲射烈焰火球造成 125% 魔法傷並附加【點燃】（每輪 5% 最大生命，3 輪）。' },
  { id: 's_aegis_prayer', name: '聖盾庇護', weapons: ['staff', 'mace'], reqStats: { CHA: 18 }, weight: 5, kind: 'utility_spell', ap: 1, mp: 0, cd: 2, range: 4, shield_max_hp_pct: 0.12, desc: '為 4 格內 1 名友軍施加 12% 最大生命之聖光護盾（吃魅力加成）。' },

  // === Dual-Stat Signature Skills (407-421) ===
  { id: 's_flame_slash', name: '裂焰重斬', weapons: ['greatsword', 'polearm'], reqStats: { STR: 18, MAG: 16 }, weight: 6, kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 1, mult: 1.38, burn_turns: 3, desc: '【力魔】纏繞烈焰的斬擊，造成 138% 傷害並附加【點燃】（3 輪）。' },
  { id: 's_rock_armor', name: '晶岩重鎧', weapons: ['staff', 'mace', 'shield_sword'], reqStats: { CON: 18, MAG: 16 }, weight: 6, kind: 'utility_spell', ap: 1, mp: 0, cd: 3, range: 1, shield_max_hp_pct: 0.16, self_only: true, desc: '【體魔】凝聚晶岩護盾（16% 最大生命，吃魅力加成），搭配【魔鎧霸體】時免疫擊退！' },
  { id: 's_thunder_edge', name: '奔雷突刺', weapons: ['dagger', 'polearm'], reqStats: { AGI: 18, MAG: 16 }, weight: 6, kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 2, mult: 1.32, stagger: 100, desc: '【敏魔】雷光突襲造成 132% 傷害並觸發【失衡】（CTB +100）。' },
  { id: 's_war_horn', name: '軍陣號令', weapons: ['shield_sword', 'polearm', 'staff', 'mace'], reqStats: { STR: 16, CHA: 16 }, weight: 5, kind: 'utility_spell', ap: 1, mp: 0, cd: 3, range: 4, pull_ctb: 120, desc: '【力魅】鼓舞 4 格內友軍，使其行動條立刻拉進 120 軌距！' },
];

// === 21 Authentic Core Keystones (1:1 from docs/skills/423_條件浮現核心天賦盤.txt) ===
export const CORE_KEYSTONES = [
  // 6 Pure Single-Stat (Naked stat >= 45)
  { id: 'ks_str', name: '引力', stats: ['STR'], reqMin: 45, desc: '對敵方觸發【擊退】改寫為朝自身【拉拽】1 格，並附加雙重緩速（移速與跑條速度同步下降）。', effect: { physDmgMult: 1.08 } },
  { id: 'ks_con', name: '不動如山', stats: ['CON'], reqMin: 45, desc: '完全免疫敵方【擊退】與【拉拽】；遭近戰擊退或任意拉拽時反作用力彈回施法者。', effect: { shieldCcImmune: true, drMult: 0.94 } },
  { id: 'ks_agi', name: '見縫插針', stats: ['AGI'], reqMin: 45, desc: '物理直接攻擊將 p = min(70%, 有效AGI × 0.25% × 方位倍率 1.0/1.3/1.6) 比例轉為無視物防之穿隙傷害；分支【借步】每輪首次背刺或潛行命中回 2 步並多 1 次步行。', effect: { exploitGap: true } },
  { id: 'ks_per', name: '洞察先機', stats: ['PER'], reqMin: 45, desc: '敵方準備施放主動技能時，依單向感知差 min(75%, ΔPER × 1.2%) 識破並阻止其本回合使用該技能（不消耗敵方資源，同敵單回合最多被封 1 招；自身每次行動間隔最多成功阻止 2 次，硬控或目標潛行時不觸發）。', effect: {} },
  { id: 'ks_mag', name: '秘術超載', stats: ['MAG'], reqMin: 45, desc: '施放任何消耗 AP 之主動技能（物／法／輔助全適用），依本次實際消耗總 AP（通用＋特供），每 1 AP 使本次技能之傷害、治療與護盾量 +7%（上限 +35%）。', effect: { apSpendScalePct: 0.07, apSpendScaleCap: 0.35 } },
  { id: 'ks_cha', name: '聖言迴響', stats: ['CHA'], reqMin: 45, desc: '單體治療或護盾自動以 35% 強度濺射給相鄰血量最低友軍；淨化／驅散削池 +8。', effect: { healMult: 1.18, dispelBonus: 8 } },

  // 15 Dual-Stat (Naked dual-stat sum >= 120)
  { id: 'ks_str_con', name: '後發先至', stats: ['STR', 'CON'], reqSum: 120, desc: '含裝有效 AGI ≤ 49 時生效：保底拉條由 8% 升至 12%，每受擊再自拉 -60 軌距（上限 -240）。', effect: { hitPull: 60, counterEmpower: 1.12 } },
  { id: 'ks_con_agi', name: '借力使力', stats: ['CON', 'AGI'], reqSum: 120, desc: '打空目標天然架勢條造成【失衡】時自身同步吸取 -100 軌距；閃避或格擋近戰時改為對攻擊者造成 1.2× 破勢衝擊（吃自身 AGI/CON）。', effect: { dodgePull: 100, counterPoiseMult: 1.2 } },
  { id: 'ks_con_per', name: '枕戈待旦', stats: ['CON', 'PER'], reqSum: 120, desc: '自身行動結束至下次行動前，獲得 20% 受擊減傷與 20% 回合外反擊增傷。', effect: { drMult: 0.85 } },
  { id: 'ks_agi_mag', name: '電光石火', stats: ['AGI', 'MAG'], reqSum: 120, desc: '① 自由分段移動；② 施放消耗 ≥ 1 AP 之主動技能或主動【傳送】後，回 2 點步數池（單輪上限 4）；③ 每輪限 1 次免費穿透敵方《堅守》相鄰 6 格免遭攔截。', effect: { spellStepRefund: 2, spellStepCap: 4, freeGuardPiercePerTurn: 1 } },
  { id: 'ks_agi_cha', name: '搖曳生姿', stats: ['AGI', 'CHA'], reqSum: 120, desc: '主動位移經過友軍時為其拉條 -80 並賦予輕身，自身疊加閃避（最高 +18%）與 -60 自拉條。', effect: { dodgeBonus: 8, dodgePull: 60 } },
  { id: 'ks_agi_per', name: '拒敵千里', stats: ['AGI', 'PER'], reqSum: 120, desc: '依與最近敵人 3D 距離自動切換狀態：4–5 格攻速傷 +10%、≥6 格攻速傷 +20%（≤2 格降傷 15%）。', effect: { speedMult: 1.10, physDmgMult: 1.10 } },
  { id: 'ks_per_mag', name: '寒冬', stats: ['PER', 'MAG'], reqSum: 120, desc: '命中已【結霜】敵人時施加【冰凍】（減速 -25%、破冰需額外 +1 AP）。', effect: { magDmgMult: 1.12 } },
  { id: 'ks_per_cha', name: '蓄勢待發', stats: ['PER', 'CHA'], reqSum: 120, desc: 'AP 跨輪繼承延至 4 輪；消耗舊 AP 施放技能每點 +7% 傷害／治療／護盾。', effect: { physDmgMult: 1.07, magDmgMult: 1.07 } },
  { id: 'ks_str_mag', name: '魔劍共振', stats: ['STR', 'MAG'], reqSum: 120, desc: '物理攻擊與進攻法術交替施放時，下一次異軌技能傷害 +25%。', effect: { alternateMult: 1.25 } },
  { id: 'ks_con_cha', name: '殉道聖光', stats: ['CON', 'CHA'], reqSum: 120, desc: '受擊傷害 25% 存入聖光池（上限 30% MaxHP），輪初均分治療半徑 2 環內受傷友軍。', effect: { lowHpDr: 0.85, healMult: 1.15 } },
  { id: 'ks_str_agi', name: '迅猛連擊', stats: ['STR', 'AGI'], reqSum: 120, desc: '近戰暴擊或擊殺時當輪 CTB 後搖 AP 懲罰歸 0，並回復 2 點步數池再走 1 格。', effect: { critPull: 80, vsBleedMult: 1.15 } },
  { id: 'ks_mag_cha', name: '厄咒主宰', stats: ['MAG', 'CHA'], reqSum: 120, desc: '詛咒建池 apply_power +15；目標每帶 1 種詛咒承受魔傷 +8%（上限 +24%），被解或死亡時爆出反噬魔傷。', effect: { magDmgMult: 1.12, curseApplyBonus: 15 } },
  { id: 'ks_str_per', name: '一箭穿心', stats: ['STR', 'PER'], reqSum: 120, desc: '單體直射攻擊技依雙方力量差＋高地差觸發【破勢】與撞牆【實體束縛】。', effect: { pierceArrowHeart: true } },
  { id: 'ks_str_cha', name: '勢如破竹', stats: ['STR', 'CHA'], reqSum: 120, desc: '造成失衡／暈眩／擊退時，為半徑 2 環友軍拉條 -50 並對目標附加魅力強化版【易傷】。', effect: { critPull: 50, applyVuln: true } },
  { id: 'ks_con_mag', name: '魔鎧霸體', stats: ['CON', 'MAG'], reqSum: 120, desc: '持盾（shield > 0）期間完全免疫【擊退／拉拽／暈眩】且護盾吸傷免詠唱退條。', effect: { shieldCcImmune: true } },
];

// === v2: 15 POE-Style Universal 422 Support Modules (1 pt each, tag-driven) ===
export const UNIVERSAL_422_MODULES = [
  // --- 架勢 × 態勢（7 顆） ---
  { id: 'mod_stance_breaker', kind: '強化', universal: true, category: '架勢', cost: 1, name: '破勢重擊', tags: ['attack_skill', 'heavy_impact_spell'], desc: '對「主動態勢池」附加倍率 +0.6×，並賦予「優先扣池斷反制」特權。', mod: { stanceBonusMult: 0.6, priorityStanceBreak: true } },
  { id: 'mod_heavy_stagger', kind: '強化', universal: true, category: '架勢', cost: 1, name: '重震失衡', tags: ['attack_skill', 'heavy_impact_spell', 'stagger'], desc: '對「天然架勢條」附加倍率 +0.5×；打空天然條觸發【失衡】時退條量由 +100 升至 +150。', mod: { innateBonusMult: 0.5, staggerCtbBonus: 50 } },
  { id: 'mod_steady_stance', kind: '強化', universal: true, category: '架勢', cost: 1, name: '穩固架勢', tags: ['stance'], desc: '本技能生成之主動態勢池上限 +30%（與同類加算）。', mod: { stancePoolPctBonus: 0.30 } },
  { id: 'mod_stance_efficiency', kind: '強化', universal: true, category: '架勢', cost: 1, name: '舉重若輕', tags: ['stance_self_decay'], desc: '本技能觸發專屬行為（攔截、反打、代扛、開火、移動、劈雷）時，態勢池自扣量 -30%。', mod: { stanceSelfDecayMult: 0.70 } },
  { id: 'mod_blunt_impact', kind: '強化', universal: true, category: '架勢', cost: 1, name: '鈍擊破架', tags: ['attack_skill', 'offensive_spell'], desc: '【代價】本技能直接傷害 -20%；換取對天然架勢條與主動態勢池之基礎破勢倍率雙雙 +0.6×。', mod: { dmgMultBonus: -0.20, basePoiseMultBonus: 0.6 } },
  { id: 'mod_poise_insight', kind: '強化', universal: true, category: '架勢', cost: 1, name: '洞悉破綻', tags: ['attack_skill', 'offensive_spell'], desc: '結算破勢力時無視守方高感知負向減免（M_PER 下限 0.75× 升至 1.0×）；攻方感知佔優上限放寬至 +35%。', mod: { perMinMult: 1.0, perMaxBonus: 0.35 } },
  { id: 'mod_exploit_stagger', kind: '強化', universal: true, category: '架勢', cost: 1, name: '乘虛而入', tags: ['attack_skill', 'offensive_spell'], desc: '命中天然架勢條已歸 0（鎖 0 空窗期）之敵方單位時，本技能造成傷害 +20%。', mod: { vsStaggeredDmgBonus: 0.20 } },
  // --- 增益 × 驅散（4 顆） ---
  { id: 'mod_buff_erode_aoe', kind: '強化', universal: true, category: '驅散', cost: 1, name: '蝕魔波紋', tags: ['aoe_offensive_spell'], desc: '命中時，對每名目標所有可驅散【增益】池扣除 round(0.15×MAG + 0.15×CHA)（多段只扣 1 次）。', mod: { buffErodeAoe: true } },
  { id: 'mod_buff_shatter', kind: '強化', universal: true, category: '驅散', cost: 1, name: '散靈破法', tags: ['attack_skill', 'offensive_spell'], desc: '【代價】直接傷害 -15%；命中時對目標所有可驅散【增益】池扣除 round(15 + 0.25×max(STR,MAG,CHA))（多段只扣 1 次）。', mod: { dmgMultBonus: -0.15, buffShatter: true } },
  { id: 'mod_buff_capacity', kind: '強化', universal: true, category: '增益', cost: 1, name: '餘韻悠長', tags: ['buff'], desc: '本技能賦予之【增益】池上限 +30%（與同類加算）。', mod: { buffPoolPctBonus: 0.30 } },
  { id: 'mod_buff_efficiency', kind: '強化', universal: true, category: '增益', cost: 1, name: '細水長流', tags: ['buff'], desc: '本技能賦予之【增益】池，自身輪末固定扣減與特定觸發扣減皆 -30%。', mod: { buffDecayMult: 0.70 } },
  // --- 軟控／詛咒 × 淨化（4 顆） ---
  { id: 'mod_debuff_capacity', kind: '強化', universal: true, category: '詛咒', cost: 1, name: '沉重枷鎖', tags: ['curse', 'soft_cc'], desc: '本技能施加之軟控／【詛咒】初始池值 +30%。', mod: { debuffPoolPctBonus: 0.30 } },
  { id: 'mod_debuff_decay_slow', kind: '強化', universal: true, category: '詛咒', cost: 1, name: '跗骨之蛆', tags: ['curse', 'soft_cc'], desc: '本技能施加之軟控／【詛咒】，目標輪末自然消退量 -25%。', mod: { debuffDecayMult: 0.75 } },
  { id: 'mod_debuff_extend', kind: '強化', universal: true, category: '詛咒', cost: 1, name: '深蝕烙印', tags: ['attack_skill', 'offensive_spell'], desc: '【代價】直接傷害 -15%；命中時為目標既有軟控／【詛咒】池補充 round(20 + 0.25×apply_power)（僅續命，多段只扣 1 次）。', mod: { dmgMultBonus: -0.15, debuffExtend: true } },
  { id: 'mod_purify_splash', kind: '強化', universal: true, category: '淨化', cost: 1, name: '清心滌蕩', tags: ['support_non_purify'], desc: '對友軍生效時，順帶對目標所有可淨化之軟控／【詛咒】池扣除 round(15 + 0.25×apply_power)。', mod: { purifySplash: true } },
];

export const STANCE_SKILL_IDS = new Set([
  'sk_402_4', 'sk_407_3', 'sk_402_1', 'sk_421_1', 'sk_421_3', 'sk_416_2', 'sk_416_3', 'sk_404_1', 'sk_411_2', 'sk_412_3',
]);
export const STANCE_SELF_DECAY_IDS = new Set([
  'sk_402_4', 'sk_407_3', 'sk_402_1', 'sk_421_1', 'sk_421_3', 'sk_416_2', 'sk_416_3', 'sk_404_1', 'sk_411_2',
]);
export const HEAVY_IMPACT_SPELL_IDS = new Set(['sk_408_2', 'sk_405_5', 'sk_415_4', 'sk_419_4', 'sk_411_4', 'sk_413_4']);

export function getSkillSupportTags(sk) {
  const tags = new Set();
  if (!sk) return tags;
  if (sk.kind === 'attack_skill') tags.add('attack_skill');
  if (sk.kind === 'offensive_spell') {
    tags.add('offensive_spell');
    if ((sk.aoe_radius > 0 || sk.radius > 0 || sk.aoe) && !sk.dispel) tags.add('aoe_offensive_spell');
  }
  if (HEAVY_IMPACT_SPELL_IDS.has(sk.id) || sk.heavy_impact_spell) tags.add('heavy_impact_spell');
  if (sk.stagger || sk.knockback) tags.add('stagger');
  if (STANCE_SKILL_IDS.has(sk.id) || sk.stance) tags.add('stance');
  if (STANCE_SELF_DECAY_IDS.has(sk.id)) tags.add('stance_self_decay');
  const desc = sk.desc || '';
  const isHeal = !!(sk.heal_base_mult || sk.heal_max_hp_pct);
  const isShield = !!sk.shield_max_hp_pct;
  const isBuff = !!(sk.buff || isShield || desc.includes('增益') || desc.includes('護盾') || sk.id === 'sk_419_2' || sk.id === 'sk_419_3' || sk.id === 'sk_406_1' || sk.id === 'sk_406_2' || sk.id === 'sk_420_4');
  if (isBuff && !STANCE_SKILL_IDS.has(sk.id)) tags.add('buff');
  if (sk.weaken_turns || sk.vulnerable_turns || sk.armor_break_turns || sk.grievous_turns || sk.res_shred_turns || desc.includes('虛弱') || desc.includes('易傷') || desc.includes('碎盾') || desc.includes('蝕抗') || desc.includes('重傷') || desc.includes('詛咒')) {
    tags.add('curse');
  }
  if (sk.frost_turns || sk.slow_pct || sk.slow_turns || desc.includes('結霜') || desc.includes('緩速')) {
    tags.add('soft_cc');
  }
  if ((isHeal || isShield || isBuff) && !sk.purify && !sk.self_only) {
    tags.add('support_non_purify');
  }
  return tags;
}

export function getEligibleUniversalModules(sk) {
  const tags = getSkillSupportTags(sk);
  const existingNames = new Set((sk?.branches || []).map(b => b.name));
  return UNIVERSAL_422_MODULES.filter(m => !existingNames.has(m.name) && m.tags.some(t => tags.has(t)));
}

export function getAllSkillModules(sk) {
  if (!sk) return [];
  return [...(sk.branches || []), ...getEligibleUniversalModules(sk)];
}

export function loadAll90Skills(jsonSkills) {
  if (!Array.isArray(jsonSkills) || jsonSkills.length === 0) return;
  SKILL_LIBRARY.splice(0, SKILL_LIBRARY.length, ...jsonSkills);
}

/** Apply selected [質變]/[強化] branches (incl. 422 universal modules) onto a skill copy deterministically. */
export function applySkillBranches(skill, selectedBranchIds = []) {
  if (!skill || !Array.isArray(selectedBranchIds) || selectedBranchIds.length === 0) return skill;
  const copy = { ...skill };
  for (const bid of selectedBranchIds) {
    const br = (skill.branches || []).find(b => b.id === bid) || UNIVERSAL_422_MODULES.find(m => m.id === bid);
    if (!br || !br.mod) continue;
    const m = br.mod;
    // v2 422 universal & reworked skill mods
    if (m.stanceBonusMult) copy.stanceBonusMult = (copy.stanceBonusMult || 0) + m.stanceBonusMult;
    if (m.priorityStanceBreak) copy.priorityStanceBreak = true;
    if (m.innateBonusMult) copy.innateBonusMult = (copy.innateBonusMult || 0) + m.innateBonusMult;
    if (m.staggerCtbBonus) copy.staggerCtbBonus = (copy.staggerCtbBonus || 0) + m.staggerCtbBonus;
    if (m.stancePoolPctBonus) copy.stancePoolPctBonus = (copy.stancePoolPctBonus || 0) + m.stancePoolPctBonus;
    if (m.stanceSelfDecayMult) copy.stanceSelfDecayMult = (copy.stanceSelfDecayMult || 1) * m.stanceSelfDecayMult;
    if (m.dmgMultBonus) copy.dmgMultBonus = (copy.dmgMultBonus || 0) + m.dmgMultBonus;
    if (m.basePoiseMultBonus) copy.basePoiseMultBonus = (copy.basePoiseMultBonus || 0) + m.basePoiseMultBonus;
    if (m.perMinMult !== undefined) copy.perMinMult = Math.max(copy.perMinMult || 0.75, m.perMinMult);
    if (m.perMaxBonus !== undefined) copy.perMaxBonus = Math.max(copy.perMaxBonus || 0.25, m.perMaxBonus);
    if (m.vsStaggeredDmgBonus) copy.vsStaggeredDmgBonus = (copy.vsStaggeredDmgBonus || 0) + m.vsStaggeredDmgBonus;
    if (m.buffErodeAoe) copy.buffErodeAoe = true;
    if (m.buffShatter) copy.buffShatter = true;
    if (m.buffPoolPctBonus) copy.buffPoolPctBonus = (copy.buffPoolPctBonus || 0) + m.buffPoolPctBonus;
    if (m.buffDecayMult) copy.buffDecayMult = (copy.buffDecayMult || 1) * m.buffDecayMult;
    if (m.debuffPoolPctBonus) copy.debuffPoolPctBonus = (copy.debuffPoolPctBonus || 0) + m.debuffPoolPctBonus;
    if (m.debuffDecayMult) copy.debuffDecayMult = (copy.debuffDecayMult || 1) * m.debuffDecayMult;
    if (m.debuffExtend) copy.debuffExtend = true;
    if (m.purifySplash) copy.purifySplash = true;
    if (m.noApRecoveryPenaltyInZone) copy.noApRecoveryPenaltyInZone = true;
    if (m.manaGeneralize) copy.manaGeneralize = true;
    if (m.manaConverge) copy.manaConverge = true;
    if (m.zoneCastTrackDelta) copy.zoneCastTrackDelta = (copy.zoneCastTrackDelta || 0) + m.zoneCastTrackDelta;
    if (m.lifeDrainPct) copy.lifeDrainPct = Math.max(copy.lifeDrainPct || 0, m.lifeDrainPct);
    if (m.bloodToUniversalAp) copy.bloodToUniversalAp = true;
    if (m.guerrillaAim) copy.guerrillaAim = true;
    if (m.comboChainPct) copy.comboChainPct = (copy.comboChainPct || 0) + m.comboChainPct;
    if (m.multBonus) copy.mult = Number(((copy.mult || 1.0) + m.multBonus).toFixed(2));
    if (m.cdDelta) copy.cd = Math.max(0, (copy.cd || 0) + m.cdDelta);
    if (m.cdOverride !== undefined) copy.cd = Math.max(0, m.cdOverride);
    if (m.apDelta) copy.ap = Math.max(1, (copy.ap || 1) + m.apDelta);
    if (m.apOverride !== undefined) copy.ap = Math.max(0, m.apOverride);
    if (m.charge_ctb !== undefined) {
      copy.charge_ctb = m.charge_ctb;
      if (copy.casting_track) copy.casting_track = m.charge_ctb;
    }
    if (m.nakedBlood) copy.nakedBlood = true;
    if (m.stance_break) copy.stance_break = true;
    if (m.shieldBreakMult) copy.shieldBreakMult = Math.max(copy.shieldBreakMult || 1, m.shieldBreakMult);
    if (m.armorBreakPct) copy.armorBreakPct = Math.max(copy.armorBreakPct || 25, m.armorBreakPct);
    if (m.armorBreakSelfPullCtb) copy.armorBreakSelfPullCtb = (copy.armorBreakSelfPullCtb || 0) + m.armorBreakSelfPullCtb;
    if (m.followUpDash) copy.followUpDash = true;
    if (m.followUpMult) copy.followUpMult = m.followUpMult;
    if (m.followUpStagger) copy.followUpStagger = m.followUpStagger;
    if (m.collisionArmorBreak) copy.collisionArmorBreak = Math.max(copy.collisionArmorBreak || 0, m.collisionArmorBreak);
    if (m.bloodDuel) copy.bloodDuel = true;
    if (m.sweep360) copy.sweep360 = true;
    if (m.apOnHit) {
      copy.apOnHit = m.apOnHit;
      copy.apOnHitCap = m.apOnHitCap || 4;
    }
    if (m.fragileBonusDmg) copy.fragileBonusDmg = (copy.fragileBonusDmg || 0) + m.fragileBonusDmg;
    if (m.fragileInstantBreak) copy.fragileInstantBreak = true;
    if (m.ironCage) copy.ironCage = true;
    if (m.ignoreIntercept) copy.ignoreIntercept = true;
    if (m.leaveCrackedGround) copy.leaveCrackedGround = Math.max(copy.leaveCrackedGround || 0, m.leaveCrackedGround);
    if (m.deflectShockwave) copy.deflectShockwave = true;
    if (m.lightRecovery) copy.lightRecovery = true;
    if (m.desperateDeflect) copy.desperateDeflect = true;
    if (m.chargeShieldAoE) copy.chargeShieldAoE = true;
    if (m.leaveHasteTrail) copy.leaveHasteTrail = Math.max(copy.leaveHasteTrail || 0, m.leaveHasteTrail);
    if (m.firstTurnApDiscount) copy.firstTurnApDiscount = Math.max(copy.firstTurnApDiscount || 0, m.firstTurnApDiscount);
    if (m.ironFortress) copy.ironFortress = true;
    if (m.desperateGuard) copy.desperateGuard = true;
    if (m.shieldWallLeap) {
      copy.shieldWallLeap = true;
      copy.self_only = false;
    }
    if (m.stunOverride !== undefined) copy.stun_turns = Math.max(0, m.stunOverride);
    if (m.aoeCenterSelf) copy.aoe_center_self = true;
    if (m.quakeDepress) copy.quakeDepress = true;
    if (m.noCritDmgBonus) copy.noCritDmgBonus = (copy.noCritDmgBonus || 0) + m.noCritDmgBonus;
    if (m.poisonLifestealPct) copy.poisonLifestealPct = Math.max(copy.poisonLifestealPct || 0, m.poisonLifestealPct);
    if (m.poisonHitApRefund) copy.poisonHitApRefund = Math.max(copy.poisonHitApRefund || 0, m.poisonHitApRefund);
    if (m.stalkFlankPen) copy.stalkFlankPen = Math.max(copy.stalkFlankPen || 0, m.stalkFlankPen);
    if (m.poisonMistZone) copy.poisonMistZone = true;
    if (m.stealthAmbush) copy.stealthAmbush = true;
    if (m.stealthMoveBonus) copy.stealthMoveBonus = Math.max(copy.stealthMoveBonus || 0, m.stealthMoveBonus);
    if (m.xSuperLinearAp) copy.xSuperLinearAp = true;
    if (m.killStealth) copy.killStealth = Math.max(copy.killStealth || 0, m.killStealth);
    if (m.rearShadowStep) copy.rearShadowStep = true;
    if (m.aimDoubleShot) copy.aimDoubleShot = true;
    if (m.aimHighGroundBonus) copy.aimHighGroundBonus = (copy.aimHighGroundBonus || 0) + m.aimHighGroundBonus;
    if (m.flareFocusBeacon) copy.flareFocusBeacon = true;
    if (m.flareRevealStealth) copy.flareRevealStealth = true;
    if (m.chainHunt) copy.chainHunt = true;
    if (m.aceHunterSureHit) copy.aceHunterSureHit = true;
    if (m.storeApCritRush) copy.storeApCritRush = true;
    if (m.storeApExtra) copy.storeApExtra = (copy.storeApExtra || 0) + m.storeApExtra;
    if (m.storeApHalfKeep) copy.storeApHalfKeep = true;
    if (m.snipePierceLine) copy.snipePierceLine = true;
    if (m.snipeExtraApCritDmg) copy.snipeExtraApCritDmg = (copy.snipeExtraApCritDmg || 0) + m.snipeExtraApCritDmg;
    if (m.snipeKillRefundAp) copy.snipeKillRefundAp = true;
    if (m.cdOverride !== undefined) copy.cd = Math.max(0, m.cdOverride);
    if (m.base_cd_override !== undefined) copy.cd = Math.max(0, m.base_cd_override);
    if (m.multOverride !== undefined) copy.mult = m.multOverride;
    if (m.multAdd) copy.mult = Number(((copy.mult || 0) + m.multAdd).toFixed(2));
    if (m.purifyKOverride !== undefined) copy.purifyK = m.purifyKOverride;
    if (m.castTrackOverride !== undefined) copy.casting_track = Math.max(0, m.castTrackOverride);
    if (m.meditateBurst4Ap) copy.meditateBurst4Ap = true;
    if (m.meditateZoneBonusAp) copy.meditateZoneBonusAp = (copy.meditateZoneBonusAp || 0) + m.meditateZoneBonusAp;
    if (m.zoneRadiusBonus) copy.zoneRadiusBonus = (copy.zoneRadiusBonus || 0) + m.zoneRadiusBonus;
    if (m.crystalExplodeBreak) copy.crystalExplodeBreak = true;
    if (m.crystalCoverDr) copy.crystalCoverDr = Math.max(copy.crystalCoverDr || 0, m.crystalCoverDr);
    if (m.stormMultiPulse) copy.stormMultiPulse = true;
    if (m.castTrackDelta && copy.casting_track) copy.casting_track = Math.max(100, copy.casting_track + m.castTrackDelta);
    if (m.steadyCastPushback) copy.steadyCastPushback = true;
    if (m.lifeBloom) copy.lifeBloom = true;
    if (m.overhealToShieldPct) copy.overhealToShieldPct = Math.max(copy.overhealToShieldPct || 0, m.overhealToShieldPct);
    if (m.grantAilmentImmune) copy.grantAilmentImmune = Math.max(copy.grantAilmentImmune || 0, m.grantAilmentImmune);
    if (m.holyJudgment) copy.holyJudgment = true;
    if (m.holyOverloadShield) copy.holyOverloadShield = true;
    if (m.shieldReflectPct) copy.shieldReflectPct = Math.max(copy.shieldReflectPct || 0, m.shieldReflectPct);
    if (m.lowHpEmergencyBonus) copy.lowHpEmergencyBonus = (copy.lowHpEmergencyBonus || 0) + m.lowHpEmergencyBonus;
    if (m.shieldAoERadius) { copy.shieldAoERadius = m.shieldAoERadius; copy.shieldAoERatio = m.shieldAoERatio || 0.60; }
    if (m.dualEmpower) copy.dualEmpower = true;
    if (m.empowerCdReduce) copy.empowerCdReduce = (copy.empowerCdReduce || 0) + m.empowerCdReduce;
    if (m.linkApResonance) copy.linkApResonance = true;
    if (m.linkCtbShare) copy.linkCtbShare = Math.max(copy.linkCtbShare || 0, m.linkCtbShare);
    if (m.linkLongRange) copy.linkLongRange = true;
    if (m.linkShareBonus) copy.linkShareBonus = (copy.linkShareBonus || 0) + m.linkShareBonus;
    if (m.linkDmgBonus) copy.linkDmgBonus = (copy.linkDmgBonus || 0) + m.linkDmgBonus;
    if (m.prayerSuperAoe) copy.prayerSuperAoe = true;
    if (m.skewerDrag) copy.skewerDrag = true;
    if (m.impalePin) copy.impalePin = true;
    if (m.anchorLockZone) copy.anchorLockZone = Math.max(copy.anchorLockZone || 0, m.anchorLockZone);
    if (m.physPenPct) copy.physPenPct = (copy.physPenPct || 0) + m.physPenPct;
    if (m.collisionStaggerBonus) copy.collisionStaggerBonus = (copy.collisionStaggerBonus || 0) + m.collisionStaggerBonus;
    if (m.arcOverride) { copy.arc = true; copy.direct = false; }
    if (m.breakBleedTurns) copy.breakBleedTurns = Math.max(copy.breakBleedTurns || 0, m.breakBleedTurns);
    if (m.highGroundDmgBonus) copy.highGroundDmgBonus = (copy.highGroundDmgBonus || 0) + m.highGroundDmgBonus;
    if (m.turretRampDmg) copy.turretRampDmg = true;
    if (m.turretKbBonus) copy.turretKbBonus = (copy.turretKbBonus || 0) + m.turretKbBonus;
    if (m.siegeCorridor) copy.siegeCorridor = true;
    if (m.giantSlayer) copy.giantSlayer = true;
    if (m.bloodToShield) copy.bloodToShield = true;
    if (m.crystalShellBurst) copy.crystalShellBurst = true;
    if (m.twinMeteor) copy.twinMeteor = true;
    if (m.earthDrainLink) copy.earthDrainLink = true;
    if (m.vectorTrailExtend) copy.vectorTrailExtend = (copy.vectorTrailExtend || 0) + m.vectorTrailExtend;
    if (m.purifyAoE) copy.purifyAoE = true;
    if (m.purifyApRefund) copy.purifyApRefund = Math.max(copy.purifyApRefund || 0, m.purifyApRefund);
    if (m.sanctuarySelfGuardAp) copy.sanctuarySelfGuardAp = true;
    if (m.zoneDurBonus) copy.zoneDurBonus = (copy.zoneDurBonus || 0) + m.zoneDurBonus;
    if (m.oathWeakenShield) copy.oathWeakenShield = true;
    if (m.scapegoatTakeAilments) copy.scapegoatTakeAilments = true;
    if (m.desperateShieldBonus) copy.desperateShieldBonus = (copy.desperateShieldBonus || 0) + m.desperateShieldBonus;
    if (m.shadowStepDecoy) copy.shadowStepDecoy = true;
    if (m.leaveCaltrops) copy.leaveCaltrops = Math.max(copy.leaveCaltrops || 0, m.leaveCaltrops);
    if (m.vaultBehindBackstab) copy.vaultBehindBackstab = true;
    if (m.dodgeBuffPct) copy.dodgeBuffPct = Math.max(copy.dodgeBuffPct || 0, m.dodgeBuffPct);
    if (m.hawkTripleBarrage) copy.hawkTripleBarrage = true;
    if (m.vanishOnLand) copy.vanishOnLand = true;
    if (m.killPullCtb) copy.killPullCtb = Math.max(copy.killPullCtb || 0, m.killPullCtb);
    if (m.instantThunderBlink) copy.instantThunderBlink = true;
    if (m.flankMagPen) copy.flankMagPen = (copy.flankMagPen || 0) + m.flankMagPen;
    if (m.thunderChargeMode) copy.thunderChargeMode = true;
    if (m.thunderParalyzeField) copy.thunderParalyzeField = true;
    if (m.thunderStaticShock) copy.thunderStaticShock = true;
    if (m.magneticRepel) copy.magneticRepel = true;
    if (m.windShadowSwap) copy.windShadowSwap = true;
    if (m.weakenExtraTurns) copy.weakenExtraTurns = (copy.weakenExtraTurns || 0) + m.weakenExtraTurns;
    if (m.windCruiseMode) copy.windCruiseMode = true;
    if (m.hoverHighGroundBonus) copy.hoverHighGroundBonus = (copy.hoverHighGroundBonus || 0) + m.hoverHighGroundBonus;
    if (m.tempoSwapCtb) copy.tempoSwapCtb = true;
    if (m.pullDmgBonusPer100) copy.pullDmgBonusPer100 = (copy.pullDmgBonusPer100 || 0) + m.pullDmgBonusPer100;
    if (m.heavyFrostSlow) copy.heavyFrostSlow = true;
    if (m.frostBonusTurns) copy.frost_turns = (copy.frost_turns || 0) + m.frostBonusTurns;
    if (m.prismNovaAoE) copy.prismNovaAoE = true;
    if (m.leaveFrostGround) copy.leaveFrostGround = Math.max(copy.leaveFrostGround || 0, m.leaveFrostGround);
    if (m.orbitalStrike) copy.orbitalStrike = true;
    if (m.magPenPct) copy.magPenPct = (copy.magPenPct || 0) + m.magPenPct;
    if (m.snareTrapZone) {
      copy.snareTrapZone = true;
      copy.ground_target_aoe = true;
    }
    if (m.rootCritVuln) copy.rootCritVuln = Math.max(copy.rootCritVuln || 0, m.rootCritVuln);
    if (m.goldenBear) copy.goldenBear = true;
    if (m.bearImmovable) copy.bearImmovable = true;
    if (m.reconFalcon) copy.reconFalcon = true;
    if (m.falconSpeedBonus) copy.falconSpeedBonus = (copy.falconSpeedBonus || 0) + m.falconSpeedBonus;
    if (m.timeStasis) copy.timeStasis = true;
    if (m.mistBacklash) copy.mistBacklash = true;
    if (m.mistMissStagger) copy.mistMissStagger = true;
    if (m.karmaBacklash) copy.karmaBacklash = true;
    if (m.lowHpHealBonus) copy.lowHpHealBonus = (copy.lowHpHealBonus || 0) + m.lowHpHealBonus;
    if (m.curseStackDmgBonus) copy.curseStackDmgBonus = (copy.curseStackDmgBonus || 0) + m.curseStackDmgBonus;
    if (m.chaInterruptCast) copy.chaInterruptCast = true;
    if (m.debuffDurBonus) copy.debuffDurBonus = (copy.debuffDurBonus || 0) + m.debuffDurBonus;
    if (m.abyssVortex) copy.abyssVortex = true;
    if (m.steadyCastHalvePushback) copy.steadyCastHalvePushback = true;
    if (m.humanProjectile) copy.humanProjectile = true;
    if (m.heavyStaggerBonus) copy.heavyStaggerBonus = (copy.heavyStaggerBonus || 0) + m.heavyStaggerBonus;
    if (m.taijiPartnerDance) copy.taijiPartnerDance = true;
    if (m.chainCloudStep) copy.chainCloudStep = true;
    if (m.landTaijiStance) copy.landTaijiStance = true;
    if (m.rearLandArmorPen) copy.rearLandArmorPen = (copy.rearLandArmorPen || 0) + m.rearLandArmorPen;
    if (m.baguaQiShiPassive) copy.baguaQiShiPassive = true;
    if (m.baguaFleshReflect) copy.baguaFleshReflect = true;
    if (m.noQiShiDecay) copy.noQiShiDecay = true;
    if (m.crushBreakthrough) copy.crushBreakthrough = true;
    if (m.guardCounterStore) copy.guardCounterStore = true;
    if (m.duelContract) copy.duelContract = true;
    if (m.calmMindPullReveal) copy.calmMindPullReveal = true;
    if (m.knightHonorDuel) copy.knightHonorDuel = true;
    if (m.lockRangeBonus) copy.lockRangeBonus = (copy.lockRangeBonus || 0) + m.lockRangeBonus;
    if (m.shieldShatterCleave) copy.shieldShatterCleave = true;
    if (m.killRefundAp) copy.killRefundAp = (copy.killRefundAp || 0) + m.killRefundAp;
    if (m.divineShockwave) copy.divineShockwave = true;
    if (m.chargeNonTargetDr) copy.chargeNonTargetDr = Math.max(copy.chargeNonTargetDr || 0, m.chargeNonTargetDr);
    if (m.rootStepsForShieldDmg) copy.rootStepsForShieldDmg = true;
    if (m.vanguardWillBuff) copy.vanguardWillBuff = true;
    if (m.relentlessReset) copy.relentlessReset = true;
    if (m.objectHookSmash) {
      copy.objectHookSmash = true;
      copy.ground_target_aoe = true;
    }
    if (m.bloodRushFrenzy) copy.bloodRushFrenzy = true;
    if (m.vsMultiDebuffBonus) copy.vsMultiDebuffBonus = (copy.vsMultiDebuffBonus || 0) + m.vsMultiDebuffBonus;
    if (m.backstabKickKb) copy.backstabKickKb = Math.max(copy.backstabKickKb || 0, m.backstabKickKb);
    if (m.frenzyRampPct) copy.frenzyRampPct = (copy.frenzyRampPct || 0) + m.frenzyRampPct;
    if (m.burnFormationDetonate) copy.burnFormationDetonate = true;
    if (m.flameArmorBurst) copy.flameArmorBurst = true;
    if (m.flameBladeDurBonus) copy.flameBladeDurBonus = (copy.flameBladeDurBonus || 0) + m.flameBladeDurBonus;
    if (m.lowHpShieldBonus) copy.lowHpShieldBonus = (copy.lowHpShieldBonus || 0) + m.lowHpShieldBonus;
    if (m.bloodResetSpellCd) copy.bloodResetSpellCd = true;
    if (m.bloodDebtInstallments) copy.bloodDebtInstallments = m.bloodDebtInstallments;
    if (m.bloodForAp) copy.bloodForAp = true;
    if (m.lostHpBonusScale) copy.lostHpBonusScale = true;
    if (m.infernoDetonate) copy.infernoDetonate = true;
    if (m.phoenixRebirth) copy.phoenixRebirth = true;
    if (m.chainBurnSplash) copy.chainBurnSplash = true;
    if (m.fullVolleyAssist) copy.fullVolleyAssist = true;
    if (m.killTeamApRefund) copy.killTeamApRefund = (copy.killTeamApRefund || 0) + m.killTeamApRefund;
    if (m.orderVulnTurns) copy.orderVulnTurns = Math.max(copy.orderVulnTurns || 0, m.orderVulnTurns);
    if (m.killTeamPullCtb) copy.killTeamPullCtb = Math.max(copy.killTeamPullCtb || 0, m.killTeamPullCtb);
    if (m.tacticalInspire) copy.tacticalInspire = true;
    if (m.bannerMoveBonus) copy.bannerMoveBonus = (copy.bannerMoveBonus || 0) + m.bannerMoveBonus;
    if (m.commanderSwapGuard) copy.commanderSwapGuard = true;
    if (m.warDrumChargePull) copy.warDrumChargePull = Math.max(copy.warDrumChargePull || 0, m.warDrumChargePull);
    if (m.bannerKillAp) copy.bannerKillAp = Math.max(copy.bannerKillAp || 0, m.bannerKillAp);
    if (m.unlimitedAssistFire) copy.unlimitedAssistFire = true;
    if (m.tacticalAssistTrigger) copy.tacticalAssistTrigger = true;
    if (m.mortarZoneMode) copy.mortarZoneMode = true;
    if (m.overwatchSnipeCrit) copy.overwatchSnipeCrit = true;
    if (m.doubleOverwatch) copy.doubleOverwatch = true;
    if (m.instantPunishStance) {
      copy.instantPunishStance = true;
      copy.casting_track = 0;
    }
    if (m.vsStanceDmgBonus) copy.vsStanceDmgBonus = (copy.vsStanceDmgBonus || 0) + m.vsStanceDmgBonus;
    if (m.knockbackBonus) copy.knockback = (copy.knockback || 0) + m.knockbackBonus;
    if (m.knockbackOverride !== undefined) copy.knockback = Math.max(0, m.knockbackOverride);
    if (m.rangeOverride !== undefined) copy.range = Math.max(0, m.rangeOverride);
    if (m.rangeBonus) copy.range = Math.max(0, (copy.range || 1) + m.rangeBonus);
    if (m.aoeRadiusOverride !== undefined) copy.aoe_radius = Math.max(0, m.aoeRadiusOverride);
    if (m.crescentSplit) {
      copy.crescentSplit = true;
      copy.splitMultRatio = m.splitMultRatio ?? 0.5;
      copy.splitCount = m.splitCount ?? 2;
      copy.aoe_radius = 0;
    }
    if (m.staggerBonus) copy.stagger = (copy.stagger || 0) + m.staggerBonus;
    if (m.pullRing2) copy.pullRing2 = true;
    if (m.stompFan) {
      copy.stompFan = true;
      copy.aoe_center_self = false;
    }
    if (m.ring2DmgMult !== undefined) copy.ring2DmgMult = m.ring2DmgMult;
    if (m.extraBoltMult) copy.extraBoltMult = m.extraBoltMult;
    if (m.bleed_turns) copy.bleed_turns = Math.max(copy.bleed_turns || 0, m.bleed_turns);
    if (m.poison_stacks) copy.poison_stacks = (copy.poison_stacks || 0) + m.poison_stacks;
    if (m.burn_turns) copy.burn_turns = Math.max(copy.burn_turns || 0, m.burn_turns);
    if (m.frost_turns) copy.frost_turns = Math.max(copy.frost_turns || 0, m.frost_turns);
    if (m.armor_break_turns) copy.armor_break_turns = Math.max(copy.armor_break_turns || 0, m.armor_break_turns);
    if (m.shieldBonus && copy.shield_max_hp_pct) copy.shield_max_hp_pct = Number((copy.shield_max_hp_pct + m.shieldBonus).toFixed(2));
    // Generic pass-through for direct boolean/numeric flags (bearProtectOwner, falconBloodGuard, purifyHealPerRemoved, overload*, etc.)
    const TRANSFORMED_KEYS = new Set([
      'multBonus', 'multAdd', 'multOverride', 'cdDelta', 'cdOverride', 'base_cd_override',
      'apDelta', 'apOverride', 'rangeOverride', 'rangeBonus', 'knockbackBonus', 'knockbackOverride',
      'aoeRadiusOverride', 'stunOverride', 'aoeCenterSelf', 'arcOverride', 'castTrackDelta',
      'castTrackOverride', 'purifyKOverride', 'frostBonusTurns', 'shieldBonus',
    ]);
    for (const [mk, mv] of Object.entries(m)) {
      if (!TRANSFORMED_KEYS.has(mk) && copy[mk] === undefined) {
        copy[mk] = mv;
      }
    }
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
  return Math.min(30, Math.floor(Math.max(0, getHeroNakedSum(h)) / 10));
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
