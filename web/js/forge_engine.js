/**
 * Gate Tactics Arena — Arcane Forge & 5-Slot Equipment Engine (0-Token)
 * Follows docs/formulas/04: 6 Weapon Types (25 subtypes), 3 Armor Classes x 3 slots (36 subtypes),
 * 6 Accessory subtypes = 67 total subtypes; T1-T7 forging tiers, innate outputs/dual-DEF + 1 random derived
 * (+ 0.35 specialized rare derived) + up to 1 Special Affix (20 full pool). Zero AGI penalty on all gear.
 */

export const EQUIP_SLOTS = [
  { id: 'weapon', label: '⚔️ 武器' },
  { id: 'armor', label: '🛡️ 護甲' },
  { id: 'helmet', label: '🪖 頭盔' },
  { id: 'boots', label: '👢 鞋履' },
  { id: 'accessory', label: '💍 飾品' },
];

export const WEAPON_TYPES = [
  { id: 'greatsword', label: '戰刃／輕兵', desc: '射程 1 貼身破盾與高頻爆發（鎚／斧／刀／魔劍）' },
  { id: 'shield_sword', label: '單手劍盾', desc: '射程 1 穩健前排格擋與護衛（塔盾／戰刃／騎士／聖徽）' },
  { id: 'polearm', label: '長柄／重兵', desc: '射程 2 外圍第 2 環堅守壓制（槍／巨斧／輕戟／統帥重劍）' },
  { id: 'dagger', label: '雙匕／短刃', desc: '射程 1 高敏潛行、繞背穿甲與異常游擊' },
  { id: 'bow', label: '戰弓／輕弩', desc: '超遠程狙擊、高命中破閃與破陣重弩' },
  { id: 'staff', label: '法杖／魔導書', desc: '遠程魔導普攻（不可物理格擋）、元素轟炸與聖光治療' },
];

export const ARMOR_CLASSES = [
  { id: 'plate', label: '重甲', agiPenalty: { armor: 0, helmet: 0, boots: 0 } },
  { id: 'leather', label: '輕甲', agiPenalty: { armor: 0, helmet: 0, boots: 0 } },
  { id: 'robe', label: '法袍', agiPenalty: { armor: 0, helmet: 0, boots: 0 } },
];

export const FORGE_TIERS = [
  { tier: 1, name: 'T1 粗製凡品', quality: '粗製凡品', cost: 25, reqRepLv: 1, reqNakedSum: 0, baseRange: [0, 2], derivedCount: 1, weakChance: 0.15, strongChance: 0.00, color: '#a8b5a6' },
  { tier: 2, name: 'T2 精鍛良兵', quality: '精鍛良兵', cost: 70, reqRepLv: 2, reqNakedSum: 155, baseRange: [1, 3], derivedCount: 1, weakChance: 0.25, strongChance: 0.05, color: '#7cc97e' },
  { tier: 3, name: 'T3 百鍊名器', quality: '百鍊名器', cost: 180, reqRepLv: 3, reqNakedSum: 180, baseRange: [3, 5], derivedCount: 1, weakChance: 0.30, strongChance: 0.15, color: '#6bc4ff' },
  { tier: 4, name: 'T4 秘銀珍品', quality: '秘銀珍品', cost: 450, reqRepLv: 4, reqNakedSum: 210, baseRange: [5, 7], derivedCount: 1, weakChance: 0.35, strongChance: 0.25, color: '#c78aff' },
  { tier: 5, name: 'T5 無雙寶具', quality: '無雙寶具', cost: 1000, reqRepLv: 5, reqNakedSum: 245, baseRange: [6, 8], derivedCount: 1, weakChance: 0.35, strongChance: 0.35, color: '#ff9c6e' },
  { tier: 6, name: 'T6 傳世聖兵', quality: '傳世聖兵', cost: 2200, reqRepLv: 6, reqNakedSum: 280, baseRange: [8, 10], derivedCount: 1, weakChance: 0.30, strongChance: 0.50, color: '#ff6b6b' },
  { tier: 7, name: 'T7 絕世神兵', quality: '絕世神兵', cost: 4500, reqRepLv: 7, reqNakedSum: 320, baseRange: [10, 12], derivedCount: 1, weakChance: 0.25, strongChance: 0.65, color: '#ffd65a' },
];

export function getEquipReqNakedSum(eq) {
  if (!eq || eq.isStarter || (eq.tier || 0) <= 1) return 0;
  const tCfg = FORGE_TIERS.find(t => t.tier === eq.tier);
  return tCfg ? (tCfg.reqNakedSum || 0) : 0;
}

export const SPECIAL_AFFIXES = [
  // Weapon (3 strong + 2 weak — bow gains 強弓勁弩 in strong pool as of v0.9.66)
  { id: 'aff_tempo_breaker', name: '勢大力沉', slot: 'weapon', tier: 'strong', reqStat: 'STR', reqVal: 60, weapons: ['greatsword', 'polearm'], desc: '命中蓄力／詠唱中敵人時施加【氣機受挫】（跑條速度 -25%）。' },
  { id: 'aff_eagle_pierce', name: '鷹眼貫空', slot: 'weapon', tier: 'strong', reqStat: 'PER', reqVal: 60, weapons: ['bow'], desc: '直射投射物越過 +1 高台；高打低或距離 ≥ 6 時無視 20% 物防。' },
  { id: 'aff_strong_bow', name: '強弓勁弩', slot: 'weapon', tier: 'strong', reqStat: 'PER', reqVal: 60, weapons: ['bow'], desc: '全距離物理攻擊無視目標固定物防（10 + 0.30 × 感知）。' },
  { id: 'aff_shadow_break', name: '破影一擊', slot: 'weapon', tier: 'weak', reqStat: 'AGI', reqVal: 45, weapons: ['dagger', 'bow', 'greatsword'], desc: '潛行或繞背首擊對目標天然架勢條額外附加 +1.0× 破勢倍率。' },
  { id: 'aff_toxic_crit', name: '毒蝕追擊', slot: 'weapon', tier: 'weak', reqStat: 'AGI', reqVal: 45, weapons: ['dagger', 'polearm', 'shield_sword', 'greatsword'], desc: '攻擊中毒目標時暴擊率 +25% 且不消耗毒層數。' },
  // Armor (2 strong + 2 weak)
  { id: 'aff_ready_for_battle', name: '整裝待戰', slot: 'armor', tier: 'strong', reqStat: 'CON', reqVal: 60, desc: '有效物防 ≥ 150 時，主動【堅守】0 AP，輪次正常結束（非以【攀爬】強制結束）自動免費進入【堅守】。' },
  { id: 'aff_stance_aegis', name: '磐石護勢', slot: 'armor', tier: 'strong', reqStat: 'CON', reqVal: 60, desc: '免疫下一次攻擊對自身所有主動態勢池的破勢削扣（天然架勢條與自身行為自扣照常結算；冷卻 4 輪）。' },
  { id: 'aff_block_counter', name: '盾反架勢', slot: 'armor', tier: 'weak', reqStat: 'CON', reqVal: 45, desc: '格擋成功後立即對攻擊者反擊 60% 物理傷害。' },
  { id: 'aff_heavy_impact', name: '橫衝直撞', slot: 'armor', tier: 'weak', reqStat: 'STR', reqVal: 45, armors: ['plate', 'leather'], desc: '擊退／拉拽撞牆與撞人碰撞傷害 +35%，撞牆目標額外附加 1 輪【破甲】。' },
  // Helmet (2 strong + 2 weak)
  { id: 'aff_mana_echo', name: '魔力迴響', slot: 'helmet', tier: 'strong', reqStat: 'MAG', reqVal: 60, desc: '施放法術後有 30% 機率不進入冷卻。' },
  { id: 'aff_tactical_foresight', name: '戰術預判', slot: 'helmet', tier: 'strong', reqStat: 'PER', reqVal: 60, desc: '每輪首次受單體攻擊時臨時 +25% 閃避，閃避成功拉條 -100。' },
  { id: 'aff_formation_extend', name: '陣地精通', slot: 'helmet', tier: 'weak', reqStat: 'MAG', reqVal: 45, desc: '自身法陣與障礙物持續時間 +1 輪。' },
  { id: 'aff_lucky_graze', name: '絕境擦邊', slot: 'helmet', tier: 'weak', reqStat: 'PER', reqVal: 45, desc: '受到致命傷時有 25% 機率保留 1 HP。' },
  // Boots (2 strong + 2 weak)
  { id: 'aff_acrobat_boots', name: '飛簷走壁', slot: 'boots', tier: 'strong', reqStat: 'AGI', reqVal: 60, desc: '跨上高台免耗 AP，高處向下移動更省步數。' },
  { id: 'aff_iron_root_boots', name: '鐵履紮根', slot: 'boots', tier: 'strong', reqStat: 'STR', reqVal: 60, desc: '原地未移動時近戰無視 20% 物防，受擊退格數 -1。' },
  { id: 'aff_levitate_boots', name: '浮空魔靴', slot: 'boots', tier: 'weak', reqStat: 'MAG', reqVal: 45, desc: '無視淺灘與地面異常之步數懲罰與踏入傷。' },
  { id: 'aff_graceful_step', name: '優雅步履', slot: 'boots', tier: 'weak', reqStat: 'CHA', reqVal: 45, desc: '施放治療／輔助後獲得 +2 移動步數並減免攔截傷 30%。' },
  // Accessory (2 strong + 2 weak)
  { id: 'aff_edict_relay', name: '聖諭傳導', slot: 'accessory', tier: 'strong', reqStat: 'CHA', reqVal: 60, desc: '單體增益／拉條技能 50% 濺射給半徑 2 格內最近友軍。' },
  { id: 'aff_steady_focus', name: '處變不驚', slot: 'accessory', tier: 'strong', reqStat: 'MAG', reqVal: 60, desc: '詠唱期間一般受擊退條減半（+80→+40）；遭【暈眩】或強制位移硬打斷時，立即自拉 CTB -150 並縮短該技能冷卻 1 輪。' },
  { id: 'aff_field_med', name: '戰場慈悲', slot: 'accessory', tier: 'weak', reqStat: 'CHA', reqVal: 45, desc: '治療溢出量轉為等額護盾（上限 30% HP）。' },
  { id: 'aff_stance_extend', name: '久勢不墜', slot: 'accessory', tier: 'weak', reqStat: 'CON', reqVal: 45, desc: '回合制【態勢】持續時間 +1 輪。' },
];

// All regular & specialized rare derived stats (no max_hp / max_mp!)
export const DERIVED_POOL = [
  // Regular derived stats
  { key: 'phys_atk',        label: '物攻',     scale: [3, 6],     isPct: false },
  { key: 'mag_atk',         label: '魔攻',     scale: [3, 6],     isPct: false },
  { key: 'phys_def',        label: '物防',     scale: [3, 6],     isPct: false },
  { key: 'mag_def',         label: '魔防',     scale: [3, 6],     isPct: false },
  { key: 'crit_rate',       label: '暴擊%',    scale: [1.5, 3.0], isPct: true },
  { key: 'crit_dmg',        label: '暴傷%',    scale: [2.5, 4.5], isPct: true },
  { key: 'dodge_pct',       label: '閃避%',    scale: [1.5, 2.8], isPct: true },
  { key: 'accuracy_pct',    label: '命中%',    scale: [2.0, 3.5], isPct: true },
  { key: 'block_pct',       label: '格擋%',    scale: [1.5, 3.0], isPct: true },
  { key: 'heal_shield_pct', label: '治護%',    scale: [3.0, 5.5], isPct: true },
  { key: 'ctb_speed',       label: '速度',     scale: [3, 7],     isPct: false },
  { key: 'toughness_pct',   label: '韌性%',    scale: [2.5, 4.5], isPct: true },
  { key: 'cc_resist',       label: '抗控',     scale: [2, 4],     isPct: false },
  { key: 'status_res',      label: '異常減傷%', scale: [3.0, 5.5], isPct: true },
  // 10 Specialized Rare Derived Stats (weight 0.35 when rolled on matching subtypes)
  { key: 'phys_pen_pct',       label: '★物穿%',     scale: [1.2, 2.2], isPct: true,  rare: true },
  { key: 'mag_pen_pct',        label: '★法穿%',     scale: [1.2, 2.2], isPct: true,  rare: true },
  { key: 'heal_sustain_pct',   label: '★續療%',     scale: [2.0, 3.5], isPct: true,  rare: true },
  { key: 'shield_break_pct',   label: '★破盾%',     scale: [5.0, 8.5], isPct: true,  rare: true },
  { key: 'anti_heal_pct',      label: '★減療%',     scale: [4.0, 6.5], isPct: true,  rare: true },
  { key: 'dmg_red_pct',        label: '★減傷%',     scale: [1.0, 1.8], isPct: true,  rare: true },
  { key: 'execute_dmg_pct',    label: '★處決%',     scale: [3.0, 5.0], isPct: true,  rare: true },
  { key: 'opening_ctb_pull',   label: '★先機',      scale: [14, 24],   isPct: false, rare: true },
  { key: 'hit_stagger',        label: '★壓制退條',   scale: [8, 14],    isPct: false, rare: true },
  { key: 'universal_crit_dmg', label: '★通用暴傷%',  scale: [2.5, 4.5], isPct: true,  rare: true },
  { key: 'phys_atk_pct',       label: '★物攻%',     scale: [2.0, 3.5], isPct: true,  rare: true },
  { key: 'mag_atk_pct',        label: '★魔攻%',     scale: [2.0, 3.5], isPct: true,  rare: true },
  { key: 'phys_def_pct',       label: '★物防%',     scale: [2.0, 3.5], isPct: true,  rare: true },
];

const DERIVED_BY_KEY = Object.fromEntries(DERIVED_POOL.map(d => [d.key, d]));

// 25 Weapon Subtypes (innate main output + stats + 4-choice regular derived pool + specialized rare)
export const WEAPON_SUBTYPES = {
  greatsword: [
    { id: 'war_hammer',     label: '破甲戰鎚', stats: ['STR'],        innate: { phys_atk: 1.0 },                pool: ['phys_atk', 'crit_dmg', 'cc_resist', 'accuracy_pct'], rare: ['shield_break_pct'] },
    { id: 'berserker_axes', label: '狂戰雙斧', stats: ['STR', 'AGI'], innate: { phys_atk: 1.0 },                pool: ['ctb_speed', 'crit_rate', 'crit_dmg', 'dodge_pct'],   rare: ['anti_heal_pct'] },
    { id: 'scimitar',       label: '闊刃彎刀', stats: ['STR', 'CON'], innate: { phys_atk: 1.0 },                pool: ['phys_atk', 'phys_def', 'crit_rate', 'toughness_pct'], rare: ['execute_dmg_pct'] },
    { id: 'runeblade',      label: '魔導戰劍', stats: ['STR', 'MAG'], innate: { phys_atk: 0.5, mag_atk: 0.5 },  pool: ['mag_atk', 'crit_rate', 'accuracy_pct', 'phys_atk'],  rare: ['mag_pen_pct'] },
  ],
  shield_sword: [
    { id: 'tower_shield',  label: '塔盾',     stats: ['CON'],        innate: { phys_def: 0.7, block_pct: 0.3 },        pool: ['phys_def', 'mag_def', 'block_pct', 'cc_resist'],     rare: ['dmg_red_pct'] },
    { id: 'blade_shield',  label: '戰刃盾',   stats: ['STR'],        innate: { phys_atk: 1.0 },                        pool: ['phys_atk', 'block_pct', 'phys_def', 'crit_dmg'],     rare: ['shield_break_pct'] },
    { id: 'knight_shield', label: '騎士劍盾', stats: ['STR', 'CON'], innate: { phys_atk: 0.5, phys_def: 0.5 },         pool: ['phys_atk', 'phys_def', 'block_pct', 'status_res'],   rare: ['phys_pen_pct'] },
    { id: 'holy_shield',   label: '聖徽盾',   stats: ['CON', 'CHA'], innate: { phys_def: 0.5, heal_shield_pct: 0.5 },  pool: ['mag_def', 'block_pct', 'heal_shield_pct', 'status_res'], rare: ['heal_sustain_pct'] },
  ],
  polearm: [
    { id: 'pike',                 label: '拒馬長槍', stats: ['CON', 'PER'], innate: { phys_atk: 1.0 }, pool: ['phys_def', 'accuracy_pct', 'cc_resist', 'toughness_pct'], rare: ['dmg_red_pct'] },
    { id: 'heavy_axe',            label: '破陣巨斧', stats: ['STR', 'PER'], innate: { phys_atk: 1.0 }, pool: ['phys_atk', 'crit_dmg', 'accuracy_pct', 'cc_resist'],      rare: ['phys_pen_pct'] },
    { id: 'skirmish_halberd',     label: '游擊輕戟', stats: ['CON', 'AGI'], innate: { phys_atk: 1.0 }, pool: ['ctb_speed', 'dodge_pct', 'toughness_pct', 'status_res'],  rare: ['hit_stagger'] },
    { id: 'commander_greatsword', label: '統帥重劍', stats: ['STR', 'CHA'], innate: { phys_atk: 1.0 }, pool: ['phys_atk', 'status_res', 'cc_resist', 'heal_shield_pct'], rare: ['opening_ctb_pull'] },
  ],
  dagger: [
    { id: 'shadow_dagger',   label: '影舞短匕', stats: ['AGI'],        innate: { phys_atk: 1.0 },               pool: ['ctb_speed', 'dodge_pct', 'crit_rate', 'status_res'],    rare: ['opening_ctb_pull'] },
    { id: 'assassin_dagger', label: '暗殺短匕', stats: ['AGI', 'PER'], innate: { phys_atk: 1.0 },               pool: ['crit_rate', 'crit_dmg', 'dodge_pct', 'accuracy_pct'],   rare: ['execute_dmg_pct'] },
    { id: 'thunder_dagger',  label: '雷閃魔匕', stats: ['AGI', 'MAG'], innate: { phys_atk: 0.5, mag_atk: 0.5 }, pool: ['mag_atk', 'ctb_speed', 'dodge_pct', 'crit_rate'],       rare: ['mag_pen_pct'] },
    { id: 'phantom_dagger',  label: '魅影毒刃', stats: ['AGI', 'CHA'], innate: { phys_atk: 1.0 },               pool: ['ctb_speed', 'dodge_pct', 'mag_def', 'status_res'],      rare: ['anti_heal_pct'] },
  ],
  bow: [
    { id: 'sniper_bow',     label: '鷹眼狙擊弓', stats: ['PER'],        innate: { phys_atk: 1.0 },               pool: ['crit_rate', 'accuracy_pct', 'crit_dmg', 'ctb_speed'],   rare: ['execute_dmg_pct'] },
    { id: 'hunter_bow',     label: '獵人長弓',   stats: ['PER', 'AGI'], innate: { phys_atk: 1.0 },               pool: ['ctb_speed', 'crit_rate', 'accuracy_pct', 'dodge_pct'],  rare: ['opening_ctb_pull'] },
    { id: 'heavy_crossbow', label: '重型破陣弩', stats: ['PER', 'STR'], innate: { phys_atk: 1.0 },               pool: ['phys_atk', 'crit_dmg', 'accuracy_pct', 'cc_resist'],    rare: ['shield_break_pct'] },
    { id: 'arcane_bow',     label: '魔導長弓',   stats: ['PER', 'MAG'], innate: { phys_atk: 0.5, mag_atk: 0.5 }, pool: ['mag_atk', 'accuracy_pct', 'crit_rate', 'crit_dmg'],     rare: ['mag_pen_pct'] },
    { id: 'scout_bow',      label: '斥候號角弓', stats: ['PER', 'CHA'], innate: { phys_atk: 1.0 },               pool: ['accuracy_pct', 'ctb_speed', 'mag_def', 'status_res'],   rare: ['hit_stagger'] },
  ],
  staff: [
    { id: 'elemental_staff',  label: '毀滅元素杖', stats: ['MAG'],        innate: { mag_atk: 1.0 },                        pool: ['mag_atk', 'crit_dmg', 'accuracy_pct', 'crit_rate'],      rare: ['mag_pen_pct'] },
    { id: 'holy_scepter',     label: '聖光權杖',   stats: ['CHA'],        innate: { heal_shield_pct: 1.0 },                pool: ['heal_shield_pct', 'cc_resist', 'mag_def', 'status_res'], rare: ['heal_sustain_pct'] },
    { id: 'grimoire',         label: '魔導法典',   stats: ['MAG', 'CHA'], innate: { mag_atk: 0.5, heal_shield_pct: 0.5 },  pool: ['mag_atk', 'heal_shield_pct', 'mag_def', 'status_res'],   rare: ['mag_pen_pct', 'heal_sustain_pct'] },
    { id: 'battlemage_staff', label: '戰法長杖',   stats: ['MAG', 'CON'], innate: { mag_atk: 1.0 },                        pool: ['mag_atk', 'phys_def', 'mag_def', 'cc_resist'],           rare: ['dmg_red_pct'] },
  ],
};

// 36 Armor/Helmet/Boots Subtypes (same 12 lineages across all 3 slots; innate dual-DEF 75/25, 50/50, 25/75)
export const ARMOR_SUBTYPES = {
  armor: {
    plate: [
      { id: 'fortress_plate', label: '堅壁板甲', stats: ['CON'],        pool: ['toughness_pct', 'block_pct', 'cc_resist', 'status_res'], rare: ['phys_def_pct'] },
      { id: 'vanguard_plate', label: '破陣重鎧', stats: ['STR', 'CON'], pool: ['phys_atk', 'block_pct', 'cc_resist', 'toughness_pct'], rare: ['phys_def_pct'] },
      { id: 'paladin_plate',  label: '聖殿戰甲', stats: ['CON', 'CHA'], pool: ['heal_shield_pct', 'status_res', 'block_pct', 'toughness_pct'], rare: ['phys_def_pct'] },
      { id: 'runic_plate',    label: '魔紋重甲', stats: ['CON', 'MAG'], pool: ['mag_atk', 'cc_resist', 'status_res', 'toughness_pct'], rare: ['phys_def_pct'] },
    ],
    leather: [
      { id: 'scout_leather',      label: '斥候皮甲', stats: ['AGI', 'PER'], pool: ['dodge_pct', 'crit_rate', 'ctb_speed', 'accuracy_pct'], rare: ['phys_atk_pct'] },
      { id: 'raider_leather',     label: '狂襲戰皮', stats: ['STR', 'AGI'], pool: ['phys_atk', 'ctb_speed', 'crit_dmg', 'dodge_pct'], rare: ['phys_atk_pct'] },
      { id: 'skirmisher_leather', label: '游擊護甲', stats: ['CON', 'AGI'], pool: ['dodge_pct', 'toughness_pct', 'ctb_speed', 'status_res'], rare: ['phys_atk_pct'] },
      { id: 'warden_leather',     label: '巡林獵甲', stats: ['CON', 'PER'], pool: ['accuracy_pct', 'crit_rate', 'cc_resist', 'toughness_pct'], rare: ['phys_atk_pct'] },
    ],
    robe: [
      { id: 'arcane_robe', label: '奧術法袍', stats: ['MAG'],        pool: ['mag_atk', 'crit_dmg', 'accuracy_pct', 'crit_rate'], rare: ['mag_atk_pct'] },
      { id: 'holy_robe',   label: '聖光祭袍', stats: ['CHA'],        pool: ['heal_shield_pct', 'mag_def', 'status_res', 'cc_resist'], rare: ['mag_atk_pct', 'heal_sustain_pct'] },
      { id: 'sage_robe',   label: '賢者法衣', stats: ['MAG', 'CHA'], pool: ['mag_atk', 'heal_shield_pct', 'mag_def', 'status_res'], rare: ['mag_atk_pct'] },
      { id: 'astral_robe', label: '星象織袍', stats: ['PER', 'MAG'], pool: ['mag_atk', 'crit_rate', 'accuracy_pct', 'ctb_speed'], rare: ['mag_atk_pct'] },
    ],
  },
  helmet: {
    plate: [
      { id: 'fortress_helm', label: '堅壁面甲', stats: ['CON'],        pool: ['cc_resist', 'status_res', 'block_pct', 'toughness_pct'], rare: ['phys_def_pct'] },
      { id: 'vanguard_helm', label: '破陣戰盔', stats: ['STR', 'CON'], pool: ['accuracy_pct', 'cc_resist', 'crit_dmg', 'block_pct'], rare: ['phys_def_pct'] },
      { id: 'paladin_helm',  label: '聖殿冠盔', stats: ['CON', 'CHA'], pool: ['toughness_pct', 'heal_shield_pct', 'status_res', 'cc_resist'], rare: ['phys_def_pct'] },
      { id: 'runic_helm',    label: '魔紋鐵盔', stats: ['CON', 'MAG'], pool: ['toughness_pct', 'cc_resist', 'mag_atk', 'status_res'], rare: ['phys_def_pct'] },
    ],
    leather: [
      { id: 'scout_hood',      label: '斥候兜帽', stats: ['AGI', 'PER'], pool: ['accuracy_pct', 'crit_rate', 'ctb_speed', 'dodge_pct'], rare: ['phys_atk_pct'] },
      { id: 'raider_bandana',  label: '狂襲戰巾', stats: ['STR', 'AGI'], pool: ['crit_rate', 'crit_dmg', 'accuracy_pct', 'ctb_speed'], rare: ['phys_atk_pct'] },
      { id: 'skirmisher_helm', label: '游擊皮盔', stats: ['CON', 'AGI'], pool: ['status_res', 'dodge_pct', 'cc_resist', 'ctb_speed'], rare: ['phys_atk_pct'] },
      { id: 'warden_hat',      label: '巡林獵帽', stats: ['CON', 'PER'], pool: ['accuracy_pct', 'crit_rate', 'cc_resist', 'status_res'], rare: ['phys_atk_pct'] },
    ],
    robe: [
      { id: 'arcane_hat',     label: '奧術尖帽', stats: ['MAG'],        pool: ['crit_rate', 'accuracy_pct', 'crit_dmg', 'mag_atk'], rare: ['mag_atk_pct'] },
      { id: 'holy_circlet',   label: '聖光頭環', stats: ['CHA'],        pool: ['mag_def', 'heal_shield_pct', 'cc_resist', 'status_res'], rare: ['mag_atk_pct', 'heal_sustain_pct'] },
      { id: 'sage_crown',     label: '賢者冠冕', stats: ['MAG', 'CHA'], pool: ['mag_def', 'heal_shield_pct', 'status_res', 'accuracy_pct'], rare: ['mag_atk_pct'] },
      { id: 'astral_hat',     label: '星象法帽', stats: ['PER', 'MAG'], pool: ['accuracy_pct', 'crit_rate', 'mag_atk', 'ctb_speed'], rare: ['mag_atk_pct'] },
    ],
  },
  boots: {
    plate: [
      { id: 'fortress_boots', label: '堅壁鐵靴', stats: ['CON'],        pool: ['cc_resist', 'toughness_pct', 'block_pct', 'status_res'], rare: ['phys_def_pct'] },
      { id: 'vanguard_boots', label: '破陣戰靴', stats: ['STR', 'CON'], pool: ['cc_resist', 'ctb_speed', 'toughness_pct', 'phys_atk'], rare: ['phys_def_pct'] },
      { id: 'paladin_boots',  label: '聖殿護脛', stats: ['CON', 'CHA'], pool: ['cc_resist', 'status_res', 'ctb_speed', 'heal_shield_pct'], rare: ['phys_def_pct'] },
      { id: 'runic_boots',    label: '魔紋鐵履', stats: ['CON', 'MAG'], pool: ['cc_resist', 'ctb_speed', 'status_res', 'toughness_pct'], rare: ['phys_def_pct'] },
    ],
    leather: [
      { id: 'scout_boots',      label: '斥候軟靴', stats: ['AGI', 'PER'], pool: ['ctb_speed', 'dodge_pct', 'crit_rate', 'accuracy_pct'], rare: ['phys_atk_pct'] },
      { id: 'raider_boots',     label: '狂襲疾靴', stats: ['STR', 'AGI'], pool: ['ctb_speed', 'dodge_pct', 'crit_dmg', 'phys_atk'], rare: ['phys_atk_pct'] },
      { id: 'skirmisher_boots', label: '游擊皮靴', stats: ['CON', 'AGI'], pool: ['ctb_speed', 'dodge_pct', 'toughness_pct', 'cc_resist'], rare: ['phys_atk_pct'] },
      { id: 'warden_boots',     label: '巡林獵靴', stats: ['CON', 'PER'], pool: ['ctb_speed', 'cc_resist', 'accuracy_pct', 'dodge_pct'], rare: ['phys_atk_pct'] },
    ],
    robe: [
      { id: 'arcane_shoes', label: '奧術法履', stats: ['MAG'],        pool: ['ctb_speed', 'dodge_pct', 'crit_rate', 'mag_atk'], rare: ['mag_atk_pct'] },
      { id: 'holy_shoes',   label: '聖光絨靴', stats: ['CHA'],        pool: ['ctb_speed', 'dodge_pct', 'status_res', 'heal_shield_pct'], rare: ['mag_atk_pct', 'heal_sustain_pct'] },
      { id: 'sage_shoes',   label: '賢者布履', stats: ['MAG', 'CHA'], pool: ['ctb_speed', 'heal_shield_pct', 'status_res', 'dodge_pct'], rare: ['mag_atk_pct'] },
      { id: 'astral_shoes', label: '星象輕履', stats: ['PER', 'MAG'], pool: ['ctb_speed', 'dodge_pct', 'accuracy_pct', 'crit_rate'], rare: ['mag_atk_pct'] },
    ],
  },
};

// 6 Pure Single-Stat Accessory Subtypes
export const ACCESSORY_SUBTYPES = [
  { id: 'war_emblem',     label: '戰神徽章', stats: ['STR'], pool: ['phys_atk', 'crit_dmg', 'block_pct', 'cc_resist'],     rare: ['phys_pen_pct'] },
  { id: 'bastion_amulet', label: '磐石護符', stats: ['CON'], pool: ['phys_def', 'mag_def', 'toughness_pct', 'cc_resist'],   rare: ['dmg_red_pct'] },
  { id: 'gale_pendant',   label: '疾風掛墜', stats: ['AGI'], pool: ['ctb_speed', 'dodge_pct', 'crit_rate', 'status_res'],   rare: ['phys_pen_pct'] },
  { id: 'truesight_ring', label: '真視指環', stats: ['PER'], pool: ['crit_rate', 'accuracy_pct', 'ctb_speed', 'mag_def'],   rare: ['universal_crit_dmg'] },
  { id: 'arcane_orb',     label: '奧術寶珠', stats: ['MAG'], pool: ['mag_atk', 'crit_dmg', 'crit_rate', 'accuracy_pct'],     rare: ['mag_pen_pct'] },
  { id: 'sacred_emblem',  label: '聖輝聖徽', stats: ['CHA'], pool: ['heal_shield_pct', 'cc_resist', 'status_res', 'mag_def'], rare: ['heal_sustain_pct'] },
];

const STAT_KEYS = ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'];

function randInt(lo, hi) {
  return lo + Math.floor(Math.random() * (hi - lo + 1));
}
function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function rollDerivedValue(key, tier, mult = 1.0, upperHalfOnly = false) {
  const d = DERIVED_BY_KEY[key];
  if (!d) return 0;
  const u = upperHalfOnly ? 0.5 + Math.random() * 0.5 : Math.random();
  const raw = (d.scale[0] + u * (d.scale[1] - d.scale[0])) * tier * mult;
  return d.isPct ? Number(raw.toFixed(1)) : Math.max(1, Math.round(raw));
}

// ============================================================================
// Gate Crystal (T1-T8) Energy Wallet, Purity Gate, Greedy Change & Luxury Forge
// ============================================================================
export const GATE_CRYSTAL_ENERGY = {
  1: 1,
  2: 3,
  3: 8,
  4: 20,
  5: 45,
  6: 100,
  7: 200,
  8: 400,
};

export function normalizeCrystalWallet(wallet = {}) {
  const out = { T1: 0, T2: 0, T3: 0, T4: 0, T5: 0, T6: 0, T7: 0, T8: 0 };
  for (let t = 1; t <= 8; t++) {
    const key = `T${t}`;
    const v = Number(wallet[key] ?? wallet[t] ?? 0);
    out[key] = Math.max(0, Math.floor(Number.isFinite(v) ? v : 0));
  }
  return out;
}

export function calcCrystalWalletEnergy(wallet = {}, minTier = 1) {
  const w = normalizeCrystalWallet(wallet);
  let total = 0;
  for (let t = Math.max(1, minTier); t <= 8; t++) {
    total += w[`T${t}`] * GATE_CRYSTAL_ENERGY[t];
  }
  return total;
}

/**
 * Plan crystal deduction with strict purity gate (tier >= minTier), luxury check,
 * and energy-conserving greedy change (change denominations strictly <= minTier and < highest spent tier).
 */
export function planCrystalPayment(wallet = {}, requiredEnergy = 0, minTier = 1, preferLuxury = false) {
  const req = Math.max(0, Math.round(Number(requiredEnergy) || 0));
  const floorTier = Math.max(1, Math.min(8, Math.round(Number(minTier) || 1)));
  const w = normalizeCrystalWallet(wallet);
  const startTier = preferLuxury ? Math.min(8, floorTier + 1) : floorTier;

  if (req === 0) {
    return {
      ok: true,
      requiredEnergy: 0,
      minTier: floorTier,
      spent: {},
      paidEnergy: 0,
      change: {},
      changeEnergy: 0,
      usedHigherTier: false,
      needsConfirm: false,
      isLuxury: false,
      luxuryLevel: 0,
    };
  }

  const spent = {};
  let paidEnergy = 0;
  let minSpentTier = 9;
  let maxSpentTier = 0;

  // Spend lowest eligible tier first to preserve higher-purity crystals
  for (let t = startTier; t <= 8 && paidEnergy < req; t++) {
    const key = `T${t}`;
    const avail = w[key];
    if (avail <= 0) continue;
    const unitE = GATE_CRYSTAL_ENERGY[t];
    const remain = req - paidEnergy;
    const needCount = Math.ceil(remain / unitE);
    const take = Math.min(avail, needCount);
    if (take > 0) {
      spent[key] = take;
      paidEnergy += take * unitE;
      if (t < minSpentTier) minSpentTier = t;
      if (t > maxSpentTier) maxSpentTier = t;
    }
  }

  if (paidEnergy < req) {
    return {
      ok: false,
      reason: 'insufficient_crystal_energy',
      requiredEnergy: req,
      availableEnergy: calcCrystalWalletEnergy(w, startTier),
      minTier: floorTier,
      spent: {},
      paidEnergy: 0,
      change: {},
      changeEnergy: 0,
      usedHigherTier: false,
      needsConfirm: false,
      isLuxury: false,
      luxuryLevel: 0,
    };
  }

  // Greedy change: denominations strictly <= floorTier and < maxSpentTier (zero tier-laundering)
  let changeRem = paidEnergy - req;
  const change = {};
  const maxChangeTier = Math.min(floorTier, Math.max(1, maxSpentTier - 1));
  for (let t = maxChangeTier; t >= 1 && changeRem > 0; t--) {
    const unitE = GATE_CRYSTAL_ENERGY[t];
    const cnt = Math.floor(changeRem / unitE);
    if (cnt > 0) {
      change[`T${t}`] = cnt;
      changeRem -= cnt * unitE;
    }
  }
  const changeEnergy = (paidEnergy - req) - changeRem;
  const usedHigherTier = maxSpentTier > floorTier;
  // Luxury bonus requires 100% of spent energy to come from Tier >= floorTier + 1
  const luxuryLevel = minSpentTier > floorTier ? (minSpentTier - floorTier) : 0;

  return {
    ok: true,
    requiredEnergy: req,
    minTier: floorTier,
    spent,
    paidEnergy,
    change,
    changeEnergy,
    netEnergySpent: paidEnergy - changeEnergy,
    usedHigherTier,
    needsConfirm: usedHigherTier,
    isLuxury: luxuryLevel >= 1,
    luxuryLevel,
  };
}

export function executeCrystalPayment(wallet = {}, plan) {
  const next = normalizeCrystalWallet(wallet);
  if (!plan?.ok) return next;
  for (const [k, qty] of Object.entries(plan.spent || {})) {
    next[k] = Math.max(0, (next[k] || 0) - qty);
  }
  for (const [k, qty] of Object.entries(plan.change || {})) {
    next[k] = (next[k] || 0) + qty;
  }
  return next;
}

/** Dismantle anti-arbitrage lock: strictly returns 30% of same-tier crystals (base 25 -> 7). */
export function calcDismantleCrystalReturn(equipTier = 1, baseForgeCrystals = 25) {
  const t = Math.max(1, Math.min(7, Math.round(Number(equipTier) || 1)));
  return {
    tier: t,
    crystalKey: `T${t}`,
    qty: Math.max(1, Math.floor(baseForgeCrystals * 0.30)),
  };
}

function addDerived(map, key, val) {
  if (!val) return;
  const d = DERIVED_BY_KEY[key];
  const prev = map[key] || 0;
  map[key] = d?.isPct ? Number((prev + val).toFixed(1)) : Math.round(prev + val);
}

/** Blacksmith resident bonus: forge_score = eff_STR + eff_CON + min(20, forge_prof). */
export function calcBlacksmithBonus(blacksmith = null) {
  if (!blacksmith) return { forgeScore: 0, costDiscountPct: 0, tMinus2Reduction: 0 };
  const eff = blacksmith.effStats || blacksmith.baseStats || {};
  const prof = Math.max(0, Math.min(20, Number(blacksmith.forge_prof || 0)));
  const forgeScore = Math.max(0, Math.min(220, Number(eff.STR || 0) + Number(eff.CON || 0) + prof));
  const costDiscountPct = Math.min(0.10, Math.floor(forgeScore / 20) * 0.01);
  const tMinus2Reduction = Math.min(0.10, prof * 0.005);
  return {
    forgeScore,
    costDiscountPct: Number(costDiscountPct.toFixed(3)),
    tMinus2Reduction: Number(tMinus2Reduction.toFixed(3)),
  };
}

/** Roll random affix tier within [max(1, tier - 2), tier] (white innate stats stay locked at full tier). */
export function rollAffixTier(equipTier = 1, forgeProf = 0) {
  const t = Math.max(1, Math.round(Number(equipTier) || 1));
  if (t <= 1) return 1;
  const r = Math.random();
  if (t === 2) return r < 0.65 ? 2 : 1;
  // T >= 3: base T (55%) / T-1 (30%) / T-2 (15%); forgeProf shifts up to 10% from T-2 to T
  const shift = Math.min(0.10, Math.max(0, Math.min(20, Number(forgeProf || 0))) * 0.005);
  if (r < 0.55 + shift) return t;
  if (r < 0.85 + shift) return t - 1;
  return Math.max(1, t - 2);
}

export function forgeEquipment({ slot, tier = 1, weaponType = 'greatsword', armorClass = 'leather', subtypeId = null, luxuryLevel = 0, forgeProf = 0 }) {
  const tCfg = FORGE_TIERS.find(t => t.tier === tier) || FORGE_TIERS[0];
  const isArmorSlot = slot === 'armor' || slot === 'helmet' || slot === 'boots';
  const lux = Math.max(0, Math.floor(Number(luxuryLevel) || 0));

  // Pick subtype from the 67-subtype matrix
  let subtype = null;
  if (slot === 'weapon') {
    const pool = WEAPON_SUBTYPES[weaponType] || WEAPON_SUBTYPES.greatsword;
    subtype = (subtypeId && pool.find(s => s.id === subtypeId)) || pick(pool);
  } else if (isArmorSlot) {
    const pool = ARMOR_SUBTYPES[slot]?.[armorClass] || ARMOR_SUBTYPES.armor.leather;
    subtype = (subtypeId && pool.find(s => s.id === subtypeId)) || pick(pool);
  } else {
    subtype = (subtypeId && ACCESSORY_SUBTYPES.find(s => s.id === subtypeId)) || pick(ACCESSORY_SUBTYPES);
  }

  // 1. Base Stat (Luxury >= 1 locks full baseStatTier and upper half of baseRange)
  const baseStatTier = lux >= 1 ? tier : rollAffixTier(tier, forgeProf);
  const baseTierCfg = FORGE_TIERS.find(t => t.tier === baseStatTier) || tCfg;
  const loBase = lux >= 1
    ? Math.ceil((baseTierCfg.baseRange[0] + baseTierCfg.baseRange[1]) / 2)
    : baseTierCfg.baseRange[0];
  const baseStatVal = randInt(loBase, baseTierCfg.baseRange[1]);
  let baseStat = null;
  let secondaryBaseStat = null;
  if (subtype.stats.length === 2) {
    const v1 = Math.max(1, Math.ceil(baseStatVal / 2));
    const v2 = Math.max(1, Math.floor(baseStatVal / 2));
    baseStat = { key: subtype.stats[0], val: v1 };
    secondaryBaseStat = { key: subtype.stats[1], val: v2 };
  } else {
    baseStat = { key: subtype.stats[0], val: baseStatVal };
  }

  // 2. Innate Guaranteed Base Output (Weapon) or Innate Dual-DEF (Armor/Helmet/Boots)
  const derivedBonuses = {};
  if (slot === 'weapon' && subtype.innate) {
    // Linear T1-T7 weapon main output budget (does not occupy the random derived slot!)
    for (const [k, frac] of Object.entries(subtype.innate)) {
      const basePerTier = k === 'block_pct' ? 3.5 : (k === 'heal_shield_pct' ? 6.0 : 6.0);
      const val = DERIVED_BY_KEY[k]?.isPct
        ? Number((basePerTier * tier * frac).toFixed(1))
        : Math.max(1, Math.round(basePerTier * tier * frac));
      addDerived(derivedBonuses, k, val);
    }
  } else if (isArmorSlot) {
    // Same total dual-DEF budget across Plate (75/25), Leather (50/50), Robe (25/75); Helmet/Boots = 60% of Chest
    const totalDefBudget = (slot === 'armor' ? 8 : 5) * tier;
    const pRatio = armorClass === 'plate' ? 0.75 : (armorClass === 'robe' ? 0.25 : 0.50);
    const pDef = Math.max(1, Math.round(totalDefBudget * pRatio));
    const mDef = Math.max(1, Math.round(totalDefBudget * (1 - pRatio)));
    addDerived(derivedBonuses, 'phys_def', pDef);
    addDerived(derivedBonuses, 'mag_def', mDef);
  }

  // 3. Random Derived Slot(s) from Subtype Pool (Weapons & Armor: 1 random; Accessories: 1 at T1, 2 at T2+)
  // Luxury >= 1 raises rare weight 0.35 -> 0.55; Luxury >= 2 locks full affixTier & upper-half roll (no extra slots!)
  const randCount = slot === 'accessory' ? (tier >= 2 ? 2 : 1) : 1;
  const weightedCandidates = subtype.pool.map(k => ({ key: k, weight: 1.0, isRare: false }));
  if (Array.isArray(subtype.rare) && subtype.rare.length > 0) {
    const rarePoolWeight = lux >= 1 ? 0.55 : 0.35;
    const rWeight = rarePoolWeight / subtype.rare.length;
    for (const rk of subtype.rare) weightedCandidates.push({ key: rk, weight: rWeight, isRare: true });
  }
  const rem = [...weightedCandidates];
  const rareStatKeys = [];
  const derivedTiers = {};
  for (let i = 0; i < randCount && rem.length > 0; i++) {
    const totalW = rem.reduce((s, x) => s + x.weight, 0);
    let r = Math.random() * totalW;
    let idx = 0;
    for (; idx < rem.length - 1; idx++) {
      r -= rem[idx].weight;
      if (r <= 0) break;
    }
    const chosen = rem.splice(idx, 1)[0];
    if (chosen.isRare) rareStatKeys.push(chosen.key);
    const affixTier = lux >= 2 ? tier : rollAffixTier(tier, forgeProf);
    derivedTiers[chosen.key] = affixTier;
    addDerived(derivedBonuses, chosen.key, rollDerivedValue(chosen.key, affixTier, 1.0, lux >= 2));
  }

  // 4. Optional Special Affix (0 or 1, 20-affix canonical pool; Luxury >= 1 adds +10% capped at 100%)
  let specialAffix = null;
  let strongChance = tCfg.strongChance;
  let weakChance = tCfg.weakChance;
  if (lux >= 1) {
    if (tier >= 2) {
      strongChance = Math.min(1.0, Number((strongChance + 0.10).toFixed(3)));
    } else {
      // T1 keeps strongChance = 0, adds +10% to weakChance instead
      weakChance = Math.min(1.0, Number((weakChance + 0.10).toFixed(3)));
    }
  }
  const roll = Math.random();
  let wantTier = null;
  if (roll < strongChance) wantTier = 'strong';
  else if (roll < strongChance + weakChance) wantTier = 'weak';
  if (wantTier) {
    const candidates = SPECIAL_AFFIXES.filter(a => {
      if (a.slot !== slot || a.tier !== wantTier) return false;
      if (slot === 'weapon' && a.weapons && !a.weapons.includes(weaponType)) return false;
      if (isArmorSlot && a.armors && !a.armors.includes(armorClass)) return false;
      return true;
    });
    if (candidates.length > 0) specialAffix = { ...pick(candidates) };
  }

  const prefix = specialAffix ? `【${specialAffix.name}】` : '';
  return {
    id: `eq_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
    name: `${prefix}${tCfg.quality}・${subtype.label}`,
    tier,
    tierColor: tCfg.color,
    slot,
    subtype: subtype.id,
    subtypeLabel: subtype.label,
    weaponType: slot === 'weapon' ? weaponType : null,
    armorClass: isArmorSlot ? armorClass : null,
    baseStat,
    baseStatTier,
    secondaryBaseStat,
    derivedBonuses,
    derivedTiers,
    rareStatKeys,
    agiPenalty: 0,
    specialAffix,
  };
}

export function makeStarterEquipment(weaponType = 'greatsword', armorClass = 'leather') {
  const wNames = {
    greatsword: '破銅爛鐵・鈍口戰斧',
    shield_sword: '破銅爛鐵・木盾鐵劍',
    polearm: '破銅爛鐵・白蠟木槍',
    dagger: '破銅爛鐵・舊短匕',
    bow: '破銅爛鐵・獵人短弓',
    staff: '破銅爛鐵・學徒木杖',
    mace: '破銅爛鐵・學徒木杖',
  };
  const wStat = { greatsword: 'STR', shield_sword: 'CON', polearm: 'STR', dagger: 'AGI', bow: 'PER', staff: 'MAG', mace: 'CHA' };
  const aNames = { plate: '破銅爛鐵・舊鐵甲', leather: '破銅爛鐵・破舊皮衣', robe: '破銅爛鐵・學徒布袍' };
  const aStat = { plate: 'CON', leather: 'AGI', robe: 'MAG' };
  const wt = weaponType === 'mace' ? 'staff' : weaponType;
  return {
    weapon: {
      id: `eq_t0_w_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
      name: wNames[weaponType] || '破銅爛鐵・鈍口戰斧',
      tier: 0,
      tierColor: '#7f8a7e',
      slot: 'weapon',
      weaponType: wt,
      armorClass: null,
      baseStat: { key: wStat[weaponType] || 'STR', val: 1 },
      secondaryBaseStat: null,
      derivedBonuses: {},
      agiPenalty: 0,
      specialAffix: null,
      isStarter: true,
    },
    armor: {
      id: `eq_t0_a_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
      name: aNames[armorClass] || '破銅爛鐵・破舊皮衣',
      tier: 0,
      tierColor: '#7f8a7e',
      slot: 'armor',
      weaponType: null,
      armorClass,
      baseStat: { key: aStat[armorClass] || 'CON', val: 1 },
      secondaryBaseStat: null,
      derivedBonuses: {},
      agiPenalty: 0,
      specialAffix: null,
      isStarter: true,
    },
    helmet: null,
    boots: null,
    accessory: null,
  };
}

/** Auto-migrate legacy saved gear safely while preserving all 67 new subtype rolls. */
export function sanitizeEquipment(eq) {
  if (!eq) return eq;
  if (eq.isStarter || (eq.tier || 0) <= 0) {
    if (eq.name && eq.name.startsWith('T0 初心者')) {
      eq.name = eq.name.replace('T0 初心者', '破銅爛鐵・');
    }
    return eq;
  }
  const tCfg = FORGE_TIERS.find(t => t.tier === eq.tier) || FORGE_TIERS[0];
  if (eq.name) {
    const legacyMap = {
      '邊境精鐵': '粗製凡品・',
      '裂隙鋼鍛': '精鍛良兵・',
      '魔導秘銀': '百鍊名器・',
      '界門星鐵': '秘銀珍品・',
      '裂隙傳奇': '無雙寶具・',
    };
    for (const [oldN, newN] of Object.entries(legacyMap)) {
      if (eq.name.includes(oldN)) eq.name = eq.name.replace(oldN, newN);
    }
  }
  if (eq.agiPenalty && eq.agiPenalty < 0) eq.agiPenalty = 0;
  if (eq.baseStat && eq.baseStat.val > tCfg.baseRange[1]) eq.baseStat.val = tCfg.baseRange[1];
  if (eq.derivedBonuses) {
    delete eq.derivedBonuses.max_hp;
    delete eq.derivedBonuses.max_mp;
    delete eq.derivedBonuses.mp_regen;
  }
  if (eq.specialAffix) {
    const LEGACY_AFFIX_MAP = {
      aff_fortress_plate: 'aff_ready_for_battle',
      aff_iron_charge: 'aff_heavy_impact',
      aff_thorns_shell: 'aff_block_counter',
      aff_mist_cloak: 'aff_heavy_impact',
      aff_toxic_edge: 'aff_toxic_crit',
      aff_pierce_eye: 'aff_eagle_pierce',
    };
    const mappedId = LEGACY_AFFIX_MAP[eq.specialAffix.id];
    if (mappedId) {
      const canonical = SPECIAL_AFFIXES.find(a => a.id === mappedId);
      if (canonical) {
        const oldName = eq.specialAffix.name;
        eq.specialAffix = { ...canonical };
        if (eq.name && oldName) eq.name = eq.name.replace(`【${oldName}】`, `【${canonical.name}】`);
      }
    }
  }
  return eq;
}

export function formatEquipSummary(eq, nakedStats = null) {
  if (!eq) return '空槽位';
  const parts = [];
  const reqSum = getEquipReqNakedSum(eq);
  if (reqSum > 0) parts.push(`需裸體≥${reqSum}`);
  const showTierTag = (eq.tier || 0) >= 2;
  const bTag = (showTierTag && eq.baseStatTier) ? `[T${eq.baseStatTier}] ` : '';
  if (eq.baseStat && eq.baseStat.val > 0) parts.push(`${bTag}${eq.baseStat.key} +${eq.baseStat.val}`);
  if (eq.secondaryBaseStat && eq.secondaryBaseStat.val > 0) parts.push(`${bTag}${eq.secondaryBaseStat.key} +${eq.secondaryBaseStat.val}`);
  for (const [k, v] of Object.entries(eq.derivedBonuses || {})) {
    const d = DERIVED_BY_KEY[k];
    const lbl = d?.label || k;
    const dTag = (showTierTag && eq.derivedTiers?.[k]) ? `[T${eq.derivedTiers[k]}] ` : '';
    parts.push(`${dTag}${lbl} +${v}`);
  }
  if (eq.specialAffix) {
    const a = eq.specialAffix;
    const active = nakedStats ? (nakedStats[a.reqStat] || 0) >= a.reqVal : null;
    const tag = active === null ? `(${a.reqStat} ${a.reqVal})` : active ? '✅已啟動' : `🔒需裸體 ${a.reqStat} ${a.reqVal}`;
    parts.push(`★${a.name}${tag}`);
  }
  return parts.join(' ｜ ');
}
