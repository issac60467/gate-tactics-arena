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

export const STAT_CAP_BOOST_NAMES = {
  STR: { blue: '身強力壯', purple: '力大無窮', gold: '天生神力' },
  AGI: { blue: '身手矯健', purple: '疾風迅影', gold: '電光絕影' },
  CON: { blue: '體魄強健', purple: '銅筋鐵骨', gold: '金剛不壞' },
  PER: { blue: '耳聰目明', purple: '洞察秋毫', gold: '天眼通玄' },
  MAG: { blue: '魔力充盈', purple: '奧秘深邃', gold: '秘術之子' },
  CHA: { blue: '儀態不凡', purple: '眾望所歸', gold: '天命領袖' },
};

export const PERSONALITY_TIER_COLORS = {
  white: '#d6dfd4',
  blue: '#6bc4ff',
  purple: '#c78aff',
  gold: '#ffd65a',
  red: '#ff6b6b',
};

export function instantiateCapBoostPersonality(tpl, targetStat) {
  const st = STAT_KEYS.includes(targetStat) ? targetStat : STAT_KEYS[Math.floor(Math.random() * STAT_KEYS.length)];
  const bonus = tpl.capBonus || (tpl.tier === 'gold' ? 10 : tpl.tier === 'purple' ? 5 : 3);
  const name = STAT_CAP_BOOST_NAMES[st]?.[tpl.tier] || tpl.name;
  return {
    id: tpl.id,
    name,
    tier: tpl.tier,
    rare: !!tpl.rare,
    playerOnly: true,
    mutexGroup: 'stat_cap_boost',
    targetStat: st,
    capBonus: bonus,
    desc: `${st} 單項裸體上限 +${bonus}（可突破 100 硬上限至 ${100 + bonus}，不額外贈送自由點）`,
  };
}

export const PERSONALITIES = [
  // === ⚪ 白（8 條：基礎／場景型） ===
  { id: 'steadfast_cast', name: '巋然不動', tier: 'white', rare: false, desc: '處於蓄力或詠唱期間，受擊退條量減少 25%（+50→+38、+80→+60）' },
  { id: 'calm_surrounded', name: '臨危不亂', tier: 'white', rare: false, desc: '相鄰 1 格內被 ≥ 2 名敵人包圍時，閃避 +8%、受擊減傷 +8%' },
  { id: 'giant_slayer', name: '以小博大', tier: 'white', rare: false, desc: '攻擊最大生命值高於自身 1.5 倍之敵人時，傷害 +15%、暴擊率 +8%' },
  { id: 'charge_momentum', name: '奔襲蓄勢', tier: 'white', rare: false, desc: '本輪每消耗 2 點移動步數池，當輪首次攻擊傷害 +4%（上限 +16%）' },
  { id: 'vendetta', name: '睚眥必報', tier: 'blue', rare: false, desc: '記錄本場曾對自身造成直接傷害之敵人，對名單內敵人造成傷害 +14%（純增傷，不干涉目標選擇）' },
  { id: 'logistics', name: '後勤專家', tier: 'white', rare: false, playerOnly: true, desc: '編入 5＋2 遠征名單時，全隊戰後獲得之界門材料 +12%' },
  { id: 'sore_loser', name: '不服輸', tier: 'white', rare: false, desc: '每當其他友軍擊殺敵人或打出暴擊、或自身攻擊被閃避／格擋時，下次攻擊或法術傷害 +10%（上限 2 層，出手後重置）' },

  // === 🔵 藍（12 條：標準機制 ＋ 單維上限 +3 模板） ===
  { id: 'battle_fervor', name: '越戰越勇', tier: 'blue', rare: false, desc: '每經過 1 戰場輪次，自身造成傷害 +4%（上限 +20%，第 5 輪疊滿）' },
  { id: 'field_medic', name: '戰地急救', tier: 'blue', rare: false, desc: '對血量 < 30% 之友軍施放治療或護盾時，該次效果 +30%' },
  { id: 'opportunist', name: '伺機而動', tier: 'blue', rare: false, desc: '回合外攻擊或反擊（含堅守攔截、援護射擊等）暴擊率 +10%、傷害 +8%' },
  { id: 'unyielding_will', name: '百折不撓', tier: 'blue', rare: false, desc: '硬控（暈眩／冰凍／定身）解除瞬間，獲 10% MaxHP 護盾並自拉 CTB -50（每場限 2 次）' },
  { id: 'poised_reserve', name: '游刃有餘', tier: 'blue', rare: false, desc: '輪次結束時若保有 ≥ 1 點未耗 AP，立即獲 6% MaxHP 護盾並自拉 CTB -30' },
  { id: 'highground', name: '高地獵手', tier: 'blue', rare: false, desc: '周身 3 環內無敵人（距離 ≥ 4）時，每輪首次【普攻】消耗一律為 0 AP（即使已先施放主動技仍可免費補 1 發，每輪限 1 次）' },
  { id: 'elusive', name: '神出鬼沒', tier: 'blue', rare: false, desc: '自敵方側翼或背後命中時，暴擊率額外 +10%' },
  { id: 'bloodthirsty', name: '嗜血好戰', tier: 'blue', rare: false, desc: '攻擊【流血】中或血量 < 50% 的敵人時，造成傷害 +12%' },
  { id: 'righteous_fury', name: '見義勇為', tier: 'blue', rare: false, desc: '其他友軍陷入硬控時，自身自拉 CTB -40 且下次攻擊傷害 +10%（每場限 3 次）' },
  { id: 'sixth_man', name: '最佳第六人', tier: 'blue', rare: false, playerOnly: true, desc: '若上一場戰鬥處於後備席，本場戰鬥全六維有效素質 +5%（上限 150）' },
  { id: 'cap_boost_blue', name: '單維潛質', tier: 'blue', rare: false, playerOnly: true, isCapBoost: true, capBonus: 3, mutexGroup: 'stat_cap_boost', desc: '隨機單一屬性裸體上限 +3（最高 103）' },

  // === 🟣 紫（10 條：高價值機制 ＋ 單維上限 +5 模板） ===
  { id: 'ironwall', name: '銅牆鐵壁', tier: 'purple', rare: false, desc: '開啟【堅守】消耗 AP -1（0 AP 免費開啟，免後搖懲罰）' },
  { id: 'first_strike_flow', name: '先聲奪人', tier: 'purple', rare: false, desc: '第 1 戰場輪首次施放耗 AP 主動技時，免除該次 AP 帶來的 CTB 後搖懲罰' },
  { id: 'emperor_engine', name: '帝王引擎', tier: 'purple', rare: false, desc: '開局第 1 輪入場瞬間，對 4 格內所有敵人施加【虛弱】（傷害 -15%）' },
  { id: 'tactician', name: '冷靜佈局', tier: 'purple', rare: false, desc: '開局第一輪自帶 -80 CTB 先手拉條' },
  { id: 'momentum_kill', name: '乘勝追擊', tier: 'purple', rare: false, desc: '擊殺任意敵人時自拉 CTB -120 並回復 8% 最大生命（每場限 2 次）' },
  { id: 'shrewd', name: '精明幹練', tier: 'purple', rare: false, desc: '攻擊蓄力／詠唱或態勢中敵人時傷害 +15%，並額外強化破勢／失衡' },
  { id: 'frontline_core', name: '陣線核心', tier: 'purple', rare: false, desc: '周圍 1 格每有 1 名友軍，自身受擊減傷 +5%（上限 3 人），該友軍抗控 +10' },
  { id: 'avenging_spirit', name: '哀兵必勝', tier: 'purple', rare: false, desc: '場上每陣亡 1 名友軍，自身立即自拉 CTB -100 且剩餘戰鬥傷害 +10%' },
  { id: 'one_trick', name: '一招鮮', tier: 'purple', rare: false, desc: '連續以同一招式（含普攻）造成傷害每次 +10%（上限 +30%）；換招歸零' },
  { id: 'cap_boost_purple', name: '單維天賦', tier: 'purple', rare: false, playerOnly: true, isCapBoost: true, capBonus: 5, mutexGroup: 'stat_cap_boost', desc: '隨機單一屬性裸體上限 +5（最高 105）' },

  // === 🟡 金（6 條：傳說質變 ＋ 單維上限 +10 模板） ===
  { id: 'chosen', name: '天選之人', tier: 'gold', rare: true, playerOnly: true, desc: '每輪首次暴擊或閃避判定自動擲骰兩次取優' },
  { id: 'lone_rescuer', name: '單騎救主', tier: 'gold', rare: true, desc: '半徑 2 環內有友軍血量 < 35% 時自拉 CTB -100（每隊友限 1 次，全場限 3 次）' },
  { id: 'undying_soul', name: '不屈之魂', tier: 'gold', rare: true, desc: '每場限 1 次：受致命傷保留 1 HP，立即獲 15% MaxHP 護盾、淨化 1 異常並拉條 -150' },
  { id: 'mastermind', name: '算無遺策', tier: 'gold', rare: true, desc: '每場限 1 次：主動技能預估傷害 > 目標 25% MaxHP 時強制必中（無視閃避與格擋）' },
  { id: 'last_stand', name: '破釜沉舟', tier: 'gold', rare: true, desc: '每場限 1 次：血量首次跌破 15% 時立即重置所有技能冷卻並自拉 CTB -200' },
  { id: 'cap_boost_gold', name: '單維奇才', tier: 'gold', rare: true, playerOnly: true, isCapBoost: true, capBonus: 10, mutexGroup: 'stat_cap_boost', desc: '隨機單一屬性裸體上限 +10（最高 110，不扣最低項）' },

  // === 🔴 紅（14 條：高風險雙面刃） ===
  { id: 'allin', name: '孤注一擲', tier: 'red', rare: false, negative: true, desc: '自身血量 < 50% 時造成傷害 +18%，但承受傷害 +10%' },
  { id: 'stubborn', name: '固執', tier: 'red', rare: false, negative: true, desc: '基礎抗控 +20、承受【失衡】退條量 -30%；但承受來自友軍的治療與護盾效果 -15%' },
  { id: 'lone_wolf', name: '獨行俠', tier: 'red', rare: false, negative: true, desc: '周圍 2 格無友軍時傷害 +15%、閃避 +5%；與友軍相鄰（1 格）時傷害 -10%' },
  { id: 'razor_edge', name: '刀尖舔血', tier: 'red', rare: false, negative: true, desc: '造成所有傷害 +20%，但基礎抗控 -25 且承受傷害 +10%' },
  { id: 'heavy_step', name: '步履沉重', tier: 'red', rare: false, negative: true, desc: '移動步數固定 -2（保底 2 步），但受擊減傷 +10% 且基礎抗控 +15' },
  { id: 'close_quarters', name: '短兵相接', tier: 'red', rare: false, negative: true, desc: '攻擊相鄰（1 格）敵人傷害 +15%；攻擊距離 ≥ 3 格敵人傷害 -15%' },
  { id: 'impatient', name: '性情急躁', tier: 'red', rare: false, negative: true, desc: '開局第 1 輪額外獲得 +1 通用 AP；第 2、3 個個人輪次開始時各少獲得 -1 通用 AP（保底 ≥ 0，不影響特供 AP）' },
  { id: 'tunnel_vision', name: '死盯不放', tier: 'red', rare: false, negative: true, desc: '連續攻擊同一目標每次傷害 +8%（上限 +16%）；切換目標時首擊傷害 -10%' },
  { id: 'wide_swing', name: '大開大合', tier: 'red', rare: false, negative: true, desc: '暴擊傷害 +20%，但非暴擊時造成傷害 -12%' },
  { id: 'slow_starter', name: '慢熱', tier: 'red', rare: false, negative: true, desc: '第 1 戰場輪造成傷害／治療／護盾 -12%；自第 3 戰場輪起，造成所有傷害／治療／護盾 +14%' },
  { id: 'extreme_skew', name: '嚴重偏科', tier: 'red', rare: false, negative: true, playerOnly: true, desc: '最高真實裸體素質 +7（上限 100），最低真實裸體素質 -7（可低於 15，保底 1），總和不變' },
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
  { id: 'focus_dps', label: '敵方最痛的輸出手', desc: '優先集火高物攻／高魔攻主核與大招手' },
  { id: 'focus_support', label: '敵方補師與輔助', desc: '優先斬首治療、護盾與淨化後勤' },
  { id: 'focus_fighter', label: '敵方前排戰士', desc: '優先斬斷突進戰士，避開純肉坦' },
  { id: 'max_damage', label: '殘血或能一次打多人的目標', desc: '不綁定單一目標，AoE 壓血後收割殘血' },
];

export const SQUAD_POLICY2_OPTIONS = [
  { id: 'none', label: '不指定（依個人就近處理）' },
  ...SQUAD_POLICIES,
];

export const SQUAD_TEMPOS = [
  { id: 'push', label: '主動越過中線壓迫（強攻）', desc: '積極前壓搶線' },
  { id: 'steady', label: '以中線為界穩健接戰（穩健）', desc: '依角色定位自然接戰' },
  { id: 'fortify', label: '絕不越過中線，等敵人過來（固守）', desc: '守住我方半場反打' },
];

export const MOVE_PREF_OPTIONS = {
  line: [
    { id: 'push', label: '主動越過中線壓迫（強攻）' },
    { id: 'steady', label: '以中線為界穩健接戰（穩健）' },
    { id: 'fortify', label: '絕不越過中線，等敵人過來（固守）' },
  ],
  terrain: [
    { id: 'any', label: '不挑地形（怎麼好打怎麼站）' },
    { id: 'highground', label: '+1/+2 高台' },
    { id: 'cover', label: '掩體或草叢' },
    { id: 'ally_near', label: '友軍身旁（互相照應／吃光環）' },
    { id: 'flank_rear', label: '敵方側翼或背後' },
    { id: 'front_block', label: '隊友前方卡位' },
  ],
  range: [
    { id: 'melee_1', label: '貼臉（1 格近戰）' },
    { id: 'reach_2', label: '外圈（2 格隔格）' },
    { id: 'mid_2_3', label: '中距（2–3 格進退）' },
    { id: 'far_4_6', label: '中遠距（4–6 格安全輸出）' },
    { id: 'max_range', label: '最遠有效射程' },
    { id: 'behind_allies', label: '留在友軍後方' },
  ],
  hold: [
    { id: 'stay', label: '原地不動，專心出手' },
    { id: 'kite_back', label: '打完就拉開，不讓敵人貼臉' },
    { id: 'circle_rear', label: '微調角度，緊盯敵人側背' },
    { id: 'stick', label: '緊貼敵人，不讓對方脫身' },
    { id: 'guard_near', label: '敵人靠近就架起《堅守》' },
  ],
};

export const PERSONAL_TEMPLATE_LABELS = {
  hold_line: '🛡️ 鐵壁護排坦',
  vanguard: '⚔️ 破陣先鋒戰',
  flank: '🗡️ 繞背斬殺刺',
  snipe: '🎯 高台狙擊手',
  kite: '🏹 游擊風箏手',
  support: '✨ 後方聖光補',
};

export const SURVIVAL_DISCIPLINES = [
  { id: 'reckless', label: '死戰不退，絕不輕易後撤', desc: '風險係數 R×0.6，幾乎不撤離' },
  { id: 'tactical', label: '見好就收，不妙就先拉開', desc: '預設 R×1.0，殘血或遭包夾時抽身' },
  { id: 'cautious', label: '保命優先，沒有退路就不硬衝', desc: '風險係數 R×1.4，極度避險' },
];

export const IDLE_ACTIONS = [
  { id: 'basic_attack', label: '順手補一發免費普攻', desc: '本輪首發普攻 0 AP 免費補刀' },
  { id: 'auto_guard', label: '自動架起《堅守》警戒攔截', desc: '空檔時進入堅守卡位反打' },
  { id: 'standby', label: '原地待機，等敵人動完再趁機插手', desc: 'CTB 終點插隊保留後手' },
];

export const TACTIC_FLAGS = [
  { id: 'dodge_lethal_zone', label: '看到敵人紅圈大招就躲開', desc: '避開敵方已鎖定之蓄力／詠唱預警紅區。' },
  { id: 'avoid_guard_and_hazards', label: '盡量繞開敵人的堅守與陷阱', desc: '繞開敵方【堅守】攔截區、已知陷阱與【雷獄】地面。' },
  { id: 'bodyguard_squishy', label: '敵人衝向脆皮時主動去擋', desc: '主動卡在敵方近戰威脅與我方最脆後排之間並開啟【堅守】。' },
  { id: 'priority_interrupt_break', label: '優先打斷詠唱／蓄力與破勢', desc: '優先打斷詠唱／蓄力敵人、拆除敵方態勢與高額護盾。' },
  { id: 'prefer_backstab', label: '盡量繞到敵人側邊或背後打', desc: '放大正後 1.5×（+50）與側後 1.3×（+30）繞背權重。' },
  { id: 'los_courtesy_and_cover', label: '幫隊友讓開射線，自己靠掩體', desc: '近戰避開友軍遠程直射線；後排被貼身時優先找掩體與草叢。' },
];

export const MODE_DEFAULT_TACTICS = {
  hold_line: {
    movePrefs: { line: 'steady', terrain: 'front_block', range: 'melee_1', hold: 'guard_near' },
    survivalDiscipline: 'reckless',
    seekSupportHpPct: 30,
    idleAction: 'auto_guard',
    tacticFlags: { dodge_lethal_zone: true, avoid_guard_and_hazards: false, bodyguard_squishy: true, priority_interrupt_break: true, prefer_backstab: false, los_courtesy_and_cover: false },
  },
  vanguard: {
    movePrefs: { line: 'push', terrain: 'any', range: 'melee_1', hold: 'stick' },
    survivalDiscipline: 'tactical',
    seekSupportHpPct: 45,
    idleAction: 'basic_attack',
    tacticFlags: { dodge_lethal_zone: true, avoid_guard_and_hazards: false, bodyguard_squishy: false, priority_interrupt_break: true, prefer_backstab: false, los_courtesy_and_cover: false },
  },
  flank: {
    movePrefs: { line: 'push', terrain: 'flank_rear', range: 'melee_1', hold: 'circle_rear' },
    survivalDiscipline: 'tactical',
    seekSupportHpPct: 45,
    idleAction: 'standby',
    tacticFlags: { dodge_lethal_zone: true, avoid_guard_and_hazards: true, bodyguard_squishy: false, priority_interrupt_break: false, prefer_backstab: true, los_courtesy_and_cover: false },
  },
  snipe: {
    movePrefs: { line: 'fortify', terrain: 'highground', range: 'far_4_6', hold: 'stay' },
    survivalDiscipline: 'tactical',
    seekSupportHpPct: 45,
    idleAction: 'basic_attack',
    tacticFlags: { dodge_lethal_zone: true, avoid_guard_and_hazards: true, bodyguard_squishy: false, priority_interrupt_break: false, prefer_backstab: false, los_courtesy_and_cover: true },
  },
  kite: {
    movePrefs: { line: 'steady', terrain: 'cover', range: 'max_range', hold: 'kite_back' },
    survivalDiscipline: 'cautious',
    seekSupportHpPct: 45,
    idleAction: 'basic_attack',
    tacticFlags: { dodge_lethal_zone: true, avoid_guard_and_hazards: true, bodyguard_squishy: false, priority_interrupt_break: false, prefer_backstab: false, los_courtesy_and_cover: true },
  },
  support: {
    movePrefs: { line: 'fortify', terrain: 'ally_near', range: 'behind_allies', hold: 'stay' },
    survivalDiscipline: 'cautious',
    seekSupportHpPct: 0,
    idleAction: 'standby',
    tacticFlags: { dodge_lethal_zone: true, avoid_guard_and_hazards: true, bodyguard_squishy: false, priority_interrupt_break: false, prefer_backstab: false, los_courtesy_and_cover: true },
  },
};

export function getDefaultUnitTactics(behaviorMode = 'vanguard') {
  const tpl = MODE_DEFAULT_TACTICS[behaviorMode] || MODE_DEFAULT_TACTICS.vanguard;
  return {
    movePrefs: { ...tpl.movePrefs },
    survivalDiscipline: tpl.survivalDiscipline,
    seekSupportHpPct: tpl.seekSupportHpPct ?? 0,
    idleAction: tpl.idleAction,
    tacticFlags: { ...tpl.tacticFlags },
  };
}

export function isHeroTacticsCustomized(h) {
  if (!h) return false;
  const def = getDefaultUnitTactics(h.behaviorMode || 'vanguard');
  if (h.survivalDiscipline && h.survivalDiscipline !== def.survivalDiscipline) return true;
  if (h.seekSupportHpPct !== undefined && Number(h.seekSupportHpPct) !== Number(def.seekSupportHpPct ?? 0)) return true;
  if (h.idleAction && h.idleAction !== def.idleAction) return true;
  if (h.movePrefs) {
    for (const k of ['line', 'terrain', 'range', 'hold']) {
      if (h.movePrefs[k] && h.movePrefs[k] !== def.movePrefs[k]) return true;
    }
  }
  if (h.tacticFlags) {
    for (const k of Object.keys(def.tacticFlags)) {
      if (k === 'dodge_lethal_zone') continue;
      if (Boolean(h.tacticFlags[k]) !== Boolean(def.tacticFlags[k])) return true;
    }
  }
  return false;
}

export function isXCostSkill(sk) {
  return !!(sk && (sk.id === 'sk_413_4' || sk.id === 'sk_404_4' || sk.id === 'sk_404_5'));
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

export const RISK_LEVEL_OPTIONS = [
  { id: 'safe', label: '安全（<15%）' },
  { id: 'non_high', label: '≤ 中度（非高危）' },
  { id: 'moderate_plus', label: '≥ 中度（≥15%）' },
  { id: 'high_plus', label: '≥ 高度（≥45%）' },
  { id: 'lethal', label: '致命（≥85%）' },
];

export const ALLY_RISK_LEVEL_OPTIONS = [
  { id: 'moderate', label: '≥ 中度' },
  { id: 'high', label: '≥ 高度' },
  { id: 'lethal', label: '致命' },
];

export const GAMBIT_COND_CATALOG = {
  always: { label: '沒有額外限制（輪到就放）' },
  self_ap_ge: { label: '自身 AP ≥ [N]', param: { type: 'num', key: 'min_ap', min: 2, max: 6, def: 3, suffix: 'AP' } },
  self_hp_lt_65: { label: '自身血量 < 65%' },
  self_hp_gt_40: { label: '自身血量 > 40%' },
  self_not_moved: { label: '本輪尚未移動' },
  self_no_buff: { label: '自身無此增益／態勢' },
  enemy_in_range: { label: '敵人在本招射程內' },
  enemy_melee_le_2: { label: '敵方近戰 ≤ 2 格' },
  enemy_hp_lt_50: { label: '目標血量 < 50%' },
  enemy_hp_lt_30: { label: '目標殘血可斬殺（< 30%）' },
  enemy_hit_this_cycle: { label: '目標本輪已受我方傷害' },
  enemy_staggered: { label: '目標已失衡（+10% 傷）' },
  enemy_poise_lt_35: { label: '目標天然架勢 < 35%' },
  enemy_has_stance: { label: '目標持有主動態勢' },
  enemy_has_buff: { label: '目標有可驅散增益' },
  enemy_charging: { label: '敵方正在蓄力／詠唱' },
  enemy_has_shield: { label: '目標持有護盾' },
  enemy_no_vulnerable: { label: '目標尚未易傷' },
  enemy_not_rooted: { label: '目標尚未被定身／硬控' },
  enemy_has_bleed: { label: '目標正在流血' },
  enemy_has_ailment: { label: '目標帶有異常狀態' },
  aoe_enemies_ge: { label: '範圍可命中 ≥ [N] 名敵人', param: { type: 'num', key: 'min_hits', min: 2, max: 5, def: 2, suffix: '敵' } },
  ally_hp_lt_65: { label: '我方有人血量 < 65%' },
  ally_hp_lt_40: { label: '我方有人血量 < 40%' },
  ally_no_shield: { label: '我方有友軍尚未持盾' },
  ally_has_debuff: { label: '我方有可淨化詛咒／異常' },
  ally_has_ailment: { label: '我方有人帶有異常狀態' },
  knockback_can_collide: { label: '擊退可撞牆／撞人／墜台' },
  enemy_imminent_action: { label: '敵方即將行動（CTB ≤ 350）' },
  target_dist_ge: { label: '目標距離 ≥ [N] 格', param: { type: 'num', key: 'min_dist', min: 2, max: 6, def: 3, suffix: '格' } },
  self_risk_level: { label: '自身風險程度為 [等級]', param: { type: 'select', key: 'level', options: RISK_LEVEL_OPTIONS, def: 'moderate_plus' } },
  allies_at_risk_ge: {
    label: '我方有 ≥ [N] 名成員處於 [等級] 風險',
    param: { type: 'dual_risk', countKey: 'min_count', min: 1, max: 5, defCount: 1, riskKey: 'min_risk', options: ALLY_RISK_LEVEL_OPTIONS, defRisk: 'high' },
  },
  target_high_dodge: { label: '目標閃避率 ≥ [N]%', param: { type: 'num', key: 'min_dodge', min: 15, max: 60, step: 5, def: 25, suffix: '%' } },
  enemy_debuffs_ge_2: { label: '目標帶有 ≥ 2 種負面狀態' },
  // Pure single-stat (401-406) skill-specific conditions
  sk_401_1_no_armor_break: { label: '目標尚未處於【破甲】' },
  sk_401_1_target_broken: { label: '目標已處於【破甲】（搶 -50 CTB）' },
  sk_401_3_has_shield_or_cover: { label: '自身持盾或受重盾／減傷保護' },
  sk_401_3_split_ready: { label: '單體分裂斬就緒（可接斬殺／高傷）' },
  sk_401_4_has_def_buff: { label: '自身持有護盾／減傷／反擊態勢' },
  sk_401_4_has_fragile_platform: { label: '範圍覆蓋脆弱平台／岩台上有敵人' },
  sk_401_5_enemy_highground: { label: '內圈可震平高台（H ≥ +1）上敵人' },
  sk_402_1_engaged_ge: { label: '自身 1 環內敵人 ≥ [N] 名', param: { type: 'num', key: 'min_hits', min: 1, max: 4, def: 1, suffix: '敵' } },
  sk_402_2_outer_pull_value: { label: '外圈 2 環有敵可拉進 1 環' },
  sk_402_3_shield_allies_ge: { label: '落地 1 環可罩 ≥ [N] 名其他友軍', param: { type: 'num', key: 'min_count', min: 1, max: 4, def: 1, suffix: '友' } },
  sk_402_5_enemy_highground: { label: '1 環內有敵人站高台或脆弱平台' },
  sk_403_1_not_poisoned: { label: '目標尚未處於【中毒】' },
  sk_403_1_target_poisoned: { label: '目標已處於【中毒】' },
  sk_403_2_self_stealthed: { label: '自身正處於【潛行】' },
  sk_403_3_unpoisoned_in_aoe: { label: '範圍內有尚未【中毒】之敵人' },
  sk_403_4_enemy_guarding_path: { label: '場上有敵方處於《堅守》警戒' },
  sk_403_4_marked_ready: { label: '自身已掛出【追殺印記】' },
  sk_403_4_can_followup_strike: { label: '當輪或下輪可接續破隱首擊' },
  sk_403_5_can_backstab: { label: '可繞至目標正後方 1.5× 背刺角' },
  sk_403_5_stealth_or_marked: { label: '自身【潛行】或目標帶【追殺印記】' },
  sk_404_1_unlocks_target: { label: '射程＋1 後可打到新目標' },
  sk_404_1_highground_advantage: { label: '站於高台（H ≥ +1）或高打低' },
  sk_404_1_double_shot_ready: { label: '射程內有高價單體且可接續射擊' },
  sk_404_2_mark_most_neighbors: { label: '目標鄰近敵人最多（利於二段追蹤）' },
  sk_404_2_focus_ranged_ready: { label: '場上有非近戰友軍可集火該目標' },
  sk_404_2_stealth_in_range: { label: '射程內有【潛行】敵人可照明破隱' },
  sk_404_3_target_stealthed_or_fogged: { label: '目標處於【潛行】或煙霧內' },
  sk_404_3_chain_ready: { label: '目標 3 環內另有存活敵人可跳印' },
  sk_404_4_has_expiring_ap: { label: '本輪有將過期舊桶或特供 AP' },
  sk_404_4_safe_from_forced_move: { label: '未處於敵方推拉射程或紅區內' },
  sk_404_4_followup_burst_ready: { label: '下輪有高倍率技能就緒可爆發' },
  sk_405_1_in_formation: { label: '自身正位於我方【法陣】內' },
  sk_405_2_in_formation: { label: '自身位於我方【法陣】內' },
  sk_405_2_has_mag_spec_ap: { label: '當輪持有 MAG 特供 AP' },
  sk_405_2_has_other_spec_ap: { label: '當輪持有他系特供 AP' },
  sk_405_3_covers_caster_or_ally: { label: '法陣可涵蓋 ≥ [N] 名我方單位', param: { type: 'num', key: 'min_count', min: 1, max: 4, def: 1, suffix: '友' } },
  sk_405_3_ally_casting_or_burst: { label: '可罩住詠唱中或持進攻法術友軍' },
  sk_405_4_wall_slots_avail: { label: '場上結晶壁壘未達 3 格上限' },
  sk_405_4_ally_can_shatter: { label: '有友軍或範圍技可擊碎結晶爆破' },
  sk_406_1_ally_no_bloom: { label: '目標友軍尚未持有【生命綻放】' },
  sk_406_2_overload_bomb_ready: { label: '友軍近戰 ≤ 2 格或 1 環 ≥ 2 敵' },
  sk_406_3_ally_needs_ap: { label: '目標友軍通用 AP ≤ [N] 且未暈眩', param: { type: 'num', key: 'max_ap', min: 2, max: 6, def: 4, suffix: 'AP' } },
  sk_406_3_ally_imminent_turn: { label: '目標友軍即將行動（CTB ≤ 350）' },
  sk_406_3_ally_has_cd: { label: '目標友軍有冷卻中之技能' },
  sk_406_5_injured_allies_ge: { label: '範圍內 ≥ [N] 名友軍受傷(<80%)或高危', param: { type: 'num', key: 'min_count', min: 2, max: 5, def: 2, suffix: '友' } },
  // STR dual-stat (417/418/419/420/407) skill-specific conditions
  sk_417_2_target_evasive_or_blocker: { label: '目標高閃(≥20%)／高格擋(≥25%)或具洞察先機' },
  sk_417_2_target_stealthed: { label: '5 格內有【潛行】敵人可瞬破隱' },
  sk_417_4_dive_3_enemies: { label: '目標周圍 2 環內存活敵人 ≥ 3 名' },
  sk_418_1_object_fan_ge: { label: '碎物扇形可波及 ≥ [N] 名敵人', param: { type: 'num', key: 'min_hits', min: 1, max: 4, def: 2, suffix: '敵' } },
  sk_418_3_enemy_has_healer: { label: '敵陣有存活治療者或目標帶緩補增益' },
  sk_418_4_chain_ready: { label: '3 格內 ≥ [N] 名帶【流血】或殘血敵人', param: { type: 'num', key: 'min_hits', min: 1, max: 4, def: 1, suffix: '敵' } },
  sk_419_1_hits_enemy_formation: { label: '直線可焚毀敵方【法陣】' },
  sk_419_2_adjacent_enemies_ge: { label: '自身 1 環內敵人 ≥ [N] 名', param: { type: 'num', key: 'min_hits', min: 1, max: 4, def: 1, suffix: '敵' } },
  sk_419_3_has_spell_on_cd: { label: '自身有處於冷卻中之法術技能' },
  sk_419_3_has_str_or_mag_spec_ap: { label: '當輪持有 STR 或 MAG 特供 AP' },
  sk_419_4_burning_enemies_ge: { label: '2 環內已帶【點燃】敵人 ≥ [N] 名', param: { type: 'num', key: 'min_hits', min: 1, max: 4, def: 1, suffix: '敵' } },
  sk_420_1_followup_allies_ge: { label: '可響應合擊友軍 ≥ [N] 名', param: { type: 'num', key: 'min_count', min: 1, max: 4, def: 1, suffix: '友' } },
  sk_420_3_melee_ally_nearby: { label: '2 環內有可跟進之近戰／前排友軍' },
  sk_420_4_allies_debuffed_ge: { label: '5 環內身中可淨化異常成員 ≥ [N] 名', param: { type: 'num', key: 'min_count', min: 1, max: 5, def: 2, suffix: '友' } },
  sk_407_1_pin_can_root: { label: '目標身後緊貼實心牆／障礙可釘定' },
  sk_407_3_good_firing_line: { label: '架設後強化射程內 ≥ [N] 名無阻敵人', param: { type: 'num', key: 'min_hits', min: 1, max: 4, def: 1, suffix: '敵' } },
  sk_407_3_on_highground: { label: '自身正位於高台（H ≥ +1）' },
  sk_407_4_target_is_giant_or_boss: { label: '目標最大 HP 高於自身或為頭目／大型' },
  // Remaining dual-stat (408-416, 421) skill-specific conditions
  sk_408_1_ally_casting: { label: '有友軍正在蓄力／詠唱中' },
  sk_408_1_target_adjacent_enemies_ge: { label: '目標友軍 1 環內敵人 ≥ [N] 名', param: { type: 'num', key: 'min_hits', min: 1, max: 4, def: 2, suffix: '敵' } },
  sk_408_2_enemy_on_highground: { label: '目標位於 H ≥ +1 高台或脆弱平台' },
  sk_408_4_enemy_on_highground: { label: '直線主軸存在 H ≥ +1 高台或脆弱平台敵人' },
  sk_409_1_ally_has_critical_debuff: { label: '友軍身中高危可淨化異常／詛咒' },
  sk_409_1_allies_debuffed_in_aoe_ge: { label: '1 環內身中可淨化異常友軍 ≥ [N] 名', param: { type: 'num', key: 'min_count', min: 1, max: 5, def: 2, suffix: '友' } },
  sk_409_2_cover_allies_ge: { label: '法陣範圍內可罩我方成員 ≥ [N] 名', param: { type: 'num', key: 'min_count', min: 1, max: 5, def: 2, suffix: '友' } },
  sk_409_3_adjacent_allies_ge: { label: '自身 1 環內可護持友軍 ≥ [N] 名', param: { type: 'num', key: 'min_count', min: 1, max: 4, def: 2, suffix: '友' } },
  sk_409_4_enemy_cc_or_ailment_imminent: { label: '敵方高危控場／異常技即將出手' },
  sk_411_4_collision_reachable: { label: '雙目標拉拽路徑可相撞觸發雷爆雙暈' },
  sk_411_4_def_gap_ge: { label: '雙目標有效雙防落差 ≥ [N]%', param: { type: 'select', key: 'min_gap', def: '35', options: [{ id: '25', label: '≥25%' }, { id: '35', label: '≥35%' }, { id: '50', label: '≥50%' }] } },
  sk_412_4_swap_gap_ge: { label: '敵我剩餘 CTB 軌距差 ≥ [N]', param: { type: 'select', key: 'min_gap', def: '300', options: [{ id: '200', label: '≥200' }, { id: '300', label: '≥300' }, { id: '450', label: '≥450' }] } },
  sk_413_2_detonation_ready: { label: '立鏡後本輪可立即射爆或友軍搶先引爆' },
  sk_413_4_ally_formation_in_line: { label: '範圍內存在可引爆加乘之己方【法陣】' },
  sk_414_3_enemy_stealthed: { label: '場上存在處於【潛行】之敵人' },
  sk_416_2_transfer_target_ready: { label: '換位落點 1 環內 ≥ 2 名敵人可承接轉傷' },
  sk_416_3_chain_stomp_ge: { label: '可免費連踩不同敵人 ≥ [N] 名', param: { type: 'num', key: 'min_hits', min: 2, max: 3, def: 2, suffix: '敵' } },
  sk_416_4_allies_in_1ring_ge: { label: '1 環內受威脅我方成員 ≥ [N] 名', param: { type: 'num', key: 'min_count', min: 1, max: 5, def: 1, suffix: '友' } },
  sk_421_1_targets_in_los_ge: { label: '直射無阻射程內敵人 ≥ [N] 名', param: { type: 'num', key: 'min_hits', min: 1, max: 4, def: 1, suffix: '敵' } },
  sk_421_1_allies_acting_soon_ge: { label: '下輪前即將出手順位友軍 ≥ [N] 名', param: { type: 'num', key: 'min_count', min: 1, max: 4, def: 1, suffix: '友' } },
  sk_421_2_enemies_approaching_ge: { label: '警戒區外即將前壓敵人 ≥ [N] 名', param: { type: 'num', key: 'min_hits', min: 1, max: 4, def: 1, suffix: '敵' } },
  sk_421_3_threats_in_los_ge: { label: '直射射程內未控高威脅敵人 ≥ [N] 名', param: { type: 'num', key: 'min_hits', min: 1, max: 4, def: 1, suffix: '敵' } },
};

export const GAMBIT_TGT_CATALOG = {
  focus_target_enemy: { label: '全隊集火目標' },
  nearest_enemy: { label: '最近敵人' },
  lowest_hp_enemy: { label: '血量最低敵人' },
  highest_atk_enemy: { label: '攻擊力最高敵人' },
  lowest_def_enemy: { label: '防禦最低敵人' },
  highest_threat: { label: '頭目／菁英優先' },
  staggered_enemy: { label: '已失衡的敵人（破架斬殺）' },
  stance_enemy: { label: '持有態勢的敵人' },
  buffed_enemy: { label: '持有可驅散增益的敵人' },
  charging_enemy: { label: '正在蓄力／詠唱者' },
  max_aoe_enemies: { label: '範圍命中人數最多（AoE）' },
  hit_this_cycle_enemy: { label: '本輪已受我方傷害者' },
  bleeding_enemy: { label: '正在流血之敵人' },
  unmarked_high_hp: { label: '未易傷之高血量敵人' },
  non_focus_melee: { label: '非集火之敵方近戰' },
  shielded_enemy: { label: '持有護盾的敵人' },
  self: { label: '👤 自身（自己）' },
  lowest_hp_ally: { label: '血量最低友軍' },
  no_shield_ally: { label: '無護盾的友軍（前排優先）' },
  highest_atk_ally: { label: '主核輸出（攻擊最高）' },
  slowest_ally: { label: 'CTB 最慢隊友' },
  casting_ally: { label: '蓄力／詠唱中友軍' },
  ally_has_ailment: { label: '帶有詛咒／異常之友軍' },
  cc_ally: { label: '遭硬控之友軍' },
  highest_risk_ally: { label: '風險程度最高之友軍' },
  // Skill-specific targets (401-406)
  sk_401_1_broken_enemy: { label: '已處於【破甲】之敵人' },
  sk_401_5_cage_ranged: { label: '敵方遠程／法師群（圍籠）' },
  sk_402_2_ranged_outer: { label: '外圈遠程／法師優先（拉拽）' },
  sk_402_3_near_allies: { label: '最靠近我方前排／殘血友軍之敵人' },
  sk_403_1_poisoned_enemy: { label: '已處於【中毒】之敵人' },
  sk_403_3_self_center: { label: '以自身所在格為中心（霧中單挑）' },
  sk_405_4_block_lane: { label: '阻斷直射彈道卡位格' },
  sk_406_3_lowest_ap_ally: { label: '通用 AP 最低之友軍' },
  sk_406_3_longest_cd_ally: { label: '技能冷卻最長之友軍' },
  sk_406_4_ap_generator_ally: { label: '具產 AP 機制之友軍' },
  sk_406_4_ctb_engine_ally: { label: '具拉條機制之友軍' },
  sk_406_4_farthest_ally: { label: '距離最遠之友軍' },
  // STR dual-stat (417/418/419/420/407) skill-specific targets
  sk_418_1_hook_target: { label: '優先鉤索目標（可拉拽／飛身）' },
  sk_418_1_best_object_anchor: { label: '最佳可動物件爆破錨點' },
  sk_418_4_bleeding_cluster: { label: '3 格內最多【流血】／殘血站位' },
  sk_419_1_enemy_formation_anchor: { label: '敵方【法陣】中心目標' },
  sk_419_4_most_burning_cluster: { label: '2 環內最多已【點燃】敵人中心' },
  sk_420_1_most_allies_in_range: { label: '可響應合擊友軍最多之敵人' },
  // Remaining dual-stat (408-416, 421) skill-specific targets
  sk_409_1_most_debuffed_cluster: { label: '1 環內最多可淨化異常友軍中心' },
  sk_409_2_most_allies_cluster: { label: '範圍內罩住最多受威脅友軍中心' },
  sk_411_4_swap_enemy_high_to_ally_fragile: { label: '敵方高防 ⇄ 我方脆皮／高危友軍' },
  sk_411_4_swap_enemy_high_to_enemy_low: { label: '敵方高防 ⇄ 敵方最低防（內耗破防）' },
  sk_411_4_swap_ally_tank_to_ally_endangered: { label: '我方最高防坦 ⇄ 風險最高友軍' },
  sk_416_3_best_stomp_chain: { label: '最佳連環踏空踩踏路徑' },
  sk_421_2_chokepoint_ahead: { label: '敵方前壓必經要道（2 環前沿）' },
};

/** Normalize legacy Gambit rules (self_ap_ge_3/4/5, aoe_enemies_ge_2/3, first_turn, ally_risk_level) */
export function normalizeGambitRule(rule) {
  if (!rule || typeof rule !== 'object') return rule;
  const r = { ...rule, params: { ...(rule.params || {}) } };
  const normOne = (cond, paramsObj) => {
    if (!cond) return cond;
    if (cond === 'first_turn') return 'always';
    const mAp = /^self_ap_ge_(\d+)$/.exec(cond);
    if (mAp) { paramsObj.min_ap = Number(mAp[1]); return 'self_ap_ge'; }
    const mAoe = /^aoe_enemies_ge_(\d+)$/.exec(cond);
    if (mAoe) { paramsObj.min_hits = Number(mAoe[1]); return 'aoe_enemies_ge'; }
    if (cond === 'ally_risk_level') {
      if (!paramsObj.min_count) paramsObj.min_count = 1;
      if (!paramsObj.min_risk) paramsObj.min_risk = 'high';
      return 'allies_at_risk_ge';
    }
    return cond;
  };
  r.condition = normOne(r.condition, r.params);
  const rawLogic = String(r.condLogic ?? r.logicOp ?? (r.condition2 ? 'and' : 'none')).toLowerCase();
  if (rawLogic === 'none' || !r.condition2) {
    delete r.condition2;
    delete r.condLogic;
    delete r.logicOp;
    delete r.params2;
  } else {
    r.condLogic = rawLogic === 'or' ? 'or' : 'and';
    delete r.logicOp;
    r.params2 = { ...(r.params2 || {}) };
    r.condition2 = normOne(r.condition2, r.params2);
  }
  return r;
}

export const ENEMY_GAMBIT_CONDITIONS = [
  'always', 'enemy_staggered', 'enemy_poise_lt_35', 'enemy_has_stance', 'enemy_has_buff',
  'enemy_charging', 'enemy_imminent_action', 'enemy_in_range', 'enemy_melee_le_2',
  'aoe_enemies_ge', 'knockback_can_collide', 'target_dist_ge', 'target_high_dodge',
  'enemy_hp_lt_50', 'enemy_hp_lt_30', 'enemy_hit_this_cycle', 'enemy_no_vulnerable',
  'enemy_not_rooted', 'enemy_has_bleed', 'enemy_has_ailment', 'enemy_has_shield',
  'self_ap_ge', 'self_hp_gt_40', 'self_risk_level',
].map(id => ({ id, ...GAMBIT_COND_CATALOG[id] }));

export const ALLY_GAMBIT_CONDITIONS = [
  'always', 'allies_at_risk_ge', 'ally_hp_lt_65', 'ally_hp_lt_40', 'ally_no_shield',
  'ally_has_debuff', 'ally_has_ailment', 'enemy_imminent_action', 'self_ap_ge', 'self_risk_level',
].map(id => ({ id, ...GAMBIT_COND_CATALOG[id] }));

export const ENEMY_GAMBIT_TARGETS = [
  'focus_target_enemy', 'nearest_enemy', 'staggered_enemy', 'stance_enemy', 'buffed_enemy',
  'shielded_enemy', 'charging_enemy', 'max_aoe_enemies', 'lowest_hp_enemy',
  'hit_this_cycle_enemy', 'bleeding_enemy', 'unmarked_high_hp', 'non_focus_melee',
  'highest_threat', 'highest_atk_enemy', 'lowest_def_enemy',
].map(id => ({ id, ...GAMBIT_TGT_CATALOG[id] }));

export const ALLY_GAMBIT_TARGETS = [
  'highest_risk_ally', 'lowest_hp_ally', 'no_shield_ally', 'highest_atk_ally',
  'casting_ally', 'cc_ally', 'slowest_ally', 'ally_has_ailment', 'self',
].map(id => ({ id, ...GAMBIT_TGT_CATALOG[id] }));

export const PULL_GAMBIT_TARGETS = [
  { id: 'highest_atk_ally', label: '拉主核輸出（攻擊最高）' },
  { id: 'casting_ally', label: '拉蓄力／詠唱中友軍' },
  { id: 'slowest_ally', label: '拉最慢的隊友（CTB 最長）' },
  { id: 'lowest_hp_ally', label: '拉前排／殘血急救' },
];

export const SELF_GAMBIT_CONDITIONS = [
  'always', 'self_no_buff', 'self_risk_level', 'allies_at_risk_ge', 'self_not_moved',
  'enemy_melee_le_2', 'enemy_in_range', 'enemy_imminent_action', 'self_hp_lt_65', 'self_hp_gt_40', 'self_ap_ge',
].map(id => ({ id, ...GAMBIT_COND_CATALOG[id] }));

export const SELF_GAMBIT_TARGETS = [
  { id: 'self', label: '👤 自身（自己）' },
];

/** Data-driven Gambit 2.0 profiles for Pure Single-Stat 30 Skills (401-406) */
export const SKILL_GAMBIT_PROFILES = {
  // === 401 純力 STR ===
  sk_401_1: {
    conds: ['always', 'enemy_in_range', 'enemy_poise_lt_35', 'enemy_staggered', 'enemy_hp_lt_50', 'sk_401_1_no_armor_break'],
    starConds: ['always'],
    tgts: ['focus_target_enemy', 'nearest_enemy', 'highest_threat', 'lowest_hp_enemy', 'highest_atk_enemy'],
    starTgts: ['focus_target_enemy'],
    branches: {
      sk_401_1_b3: { addConds: ['sk_401_1_target_broken'], addStarConds: ['sk_401_1_target_broken'], addTgts: ['sk_401_1_broken_enemy'] },
      sk_401_1_b1: {
        conds: ['enemy_has_stance', 'enemy_has_shield', 'enemy_staggered', 'enemy_poise_lt_35', 'self_ap_ge'],
        starConds: ['enemy_has_stance', 'enemy_has_shield'],
        tgts: ['stance_enemy', 'shielded_enemy', 'focus_target_enemy', 'highest_threat', 'nearest_enemy'],
        starTgts: ['stance_enemy', 'shielded_enemy'],
      },
    },
  },
  sk_401_2: {
    conds: ['knockback_can_collide', 'enemy_melee_le_2', 'self_no_buff', 'self_hp_lt_65', 'enemy_poise_lt_35', 'enemy_charging'],
    starConds: ['knockback_can_collide', 'enemy_melee_le_2'],
    tgts: ['nearest_enemy', 'non_focus_melee', 'charging_enemy', 'highest_atk_enemy', 'focus_target_enemy'],
    starTgts: ['nearest_enemy'],
    branches: {
      sk_401_2_b1: {
        conds: ['always', 'enemy_hp_lt_50', 'enemy_staggered', 'enemy_poise_lt_35', 'enemy_charging', 'knockback_can_collide'],
        starConds: ['always'],
        tgts: ['focus_target_enemy', 'lowest_hp_enemy', 'nearest_enemy', 'charging_enemy', 'highest_atk_enemy'],
        starTgts: ['focus_target_enemy'],
      },
    },
    gravityHide: ['knockback_can_collide'],
  },
  sk_401_3: {
    conds: ['aoe_enemies_ge', 'enemy_has_shield', 'enemy_staggered', 'self_hp_gt_40'],
    starConds: ['aoe_enemies_ge'],
    tgts: ['max_aoe_enemies', 'focus_target_enemy', 'nearest_enemy', 'highest_threat', 'staggered_enemy'],
    starTgts: ['max_aoe_enemies'],
    branches: {
      sk_401_3_b1: { removeConds: ['self_hp_gt_40'], addConds: ['self_risk_level', 'sk_401_3_has_shield_or_cover'], addStarConds: ['self_risk_level'], defRisk: 'non_high' },
      sk_401_3_b2: {
        conds: ['always', 'enemy_in_range', 'enemy_hp_lt_50', 'enemy_staggered', 'enemy_has_shield', 'sk_401_3_split_ready'],
        starConds: ['always'],
        tgts: ['focus_target_enemy', 'lowest_hp_enemy', 'lowest_def_enemy', 'highest_threat', 'highest_atk_enemy'],
        starTgts: ['focus_target_enemy'],
      },
      sk_401_3_b4: { addStarConds: ['enemy_has_shield'], addTgts: ['shielded_enemy'] },
    },
  },
  sk_401_4: {
    conds: ['aoe_enemies_ge', 'knockback_can_collide', 'enemy_melee_le_2', 'enemy_charging', 'self_hp_lt_65'],
    starConds: ['aoe_enemies_ge', 'knockback_can_collide'],
    tgts: ['max_aoe_enemies', 'nearest_enemy', 'charging_enemy', 'non_focus_melee', 'highest_atk_enemy'],
    starTgts: ['max_aoe_enemies'],
    branches: {
      sk_401_4_b1: {
        conds: ['sk_401_4_has_def_buff', 'aoe_enemies_ge', 'self_hp_gt_40', 'enemy_staggered', 'enemy_hp_lt_50'],
        starConds: ['sk_401_4_has_def_buff'],
        tgts: ['max_aoe_enemies', 'focus_target_enemy', 'lowest_hp_enemy', 'staggered_enemy', 'nearest_enemy'],
        starTgts: ['max_aoe_enemies'],
      },
      sk_401_4_b4: { addConds: ['sk_401_4_has_fragile_platform'] },
    },
    gravityHide: ['knockback_can_collide'],
  },
  sk_401_5: {
    conds: ['aoe_enemies_ge', 'enemy_charging', 'self_ap_ge', 'self_hp_gt_40', 'knockback_can_collide', 'sk_401_5_enemy_highground'],
    starConds: ['aoe_enemies_ge'],
    tgts: ['max_aoe_enemies', 'highest_atk_enemy', 'charging_enemy', 'focus_target_enemy', 'highest_threat'],
    starTgts: ['max_aoe_enemies', 'highest_atk_enemy'],
    branches: {
      sk_401_5_b1: { addTgts: ['sk_401_5_cage_ranged'], addStarTgts: ['sk_401_5_cage_ranged'] },
    },
    gravityHide: ['knockback_can_collide'],
  },
  // === 402 純體 CON ===
  sk_402_1: {
    conds: ['self_risk_level', 'enemy_melee_le_2', 'self_no_buff', 'self_hp_lt_65', 'enemy_charging', 'self_ap_ge', 'sk_402_1_engaged_ge'],
    starConds: ['self_risk_level', 'enemy_melee_le_2'],
    tgts: ['self'],
    starTgts: ['self'],
    defRisk: 'moderate_plus',
    branches: {
      sk_402_1_b1: { addStarConds: ['sk_402_1_engaged_ge'], defEngaged: 2 },
    },
  },
  sk_402_2: {
    conds: ['aoe_enemies_ge', 'enemy_imminent_action', 'enemy_poise_lt_35', 'enemy_charging', 'enemy_has_stance', 'self_ap_ge', 'enemy_in_range'],
    starConds: ['aoe_enemies_ge', 'enemy_imminent_action'],
    tgts: ['max_aoe_enemies', 'charging_enemy', 'stance_enemy', 'highest_atk_enemy', 'nearest_enemy'],
    starTgts: ['max_aoe_enemies'],
    branches: {
      sk_402_2_b1: { addConds: ['knockback_can_collide'], addStarConds: ['knockback_can_collide'] },
      sk_402_2_b2: { addConds: ['sk_402_2_outer_pull_value'], addStarConds: ['sk_402_2_outer_pull_value'], addTgts: ['sk_402_2_ranged_outer'] },
    },
  },
  sk_402_3: {
    conds: ['target_dist_ge', 'self_ap_ge', 'enemy_poise_lt_35', 'enemy_in_range'],
    starConds: ['target_dist_ge'],
    tgts: ['focus_target_enemy', 'nearest_enemy', 'highest_atk_enemy', 'highest_threat', 'charging_enemy'],
    starTgts: ['focus_target_enemy'],
    branches: {
      sk_402_3_b1: { addConds: ['knockback_can_collide', 'enemy_charging'], addStarConds: ['knockback_can_collide', 'enemy_charging'], addStarTgts: ['charging_enemy'] },
      sk_402_3_b2: { addConds: ['ally_hp_lt_65', 'ally_no_shield', 'enemy_imminent_action', 'sk_402_3_shield_allies_ge'], addStarConds: ['ally_hp_lt_65'], addTgts: ['sk_402_3_near_allies'], addStarTgts: ['sk_402_3_near_allies'] },
    },
  },
  sk_402_4: {
    conds: ['allies_at_risk_ge', 'ally_hp_lt_65', 'ally_hp_lt_40', 'enemy_imminent_action', 'enemy_charging', 'self_hp_gt_40'],
    starConds: ['allies_at_risk_ge', 'ally_hp_lt_65'],
    tgts: ['self'],
    starTgts: ['self'],
    nonSelfCast: true,
    defAllyRisk: { min_count: 2, min_risk: 'moderate' },
    branches: {
      sk_402_4_b4: {
        tgts: ['highest_risk_ally', 'lowest_hp_ally', 'highest_atk_ally', 'casting_ally', 'cc_ally'],
        starTgts: ['highest_risk_ally', 'lowest_hp_ally', 'highest_atk_ally'],
        defAllyRisk: { min_count: 1, min_risk: 'high' },
      },
    },
  },
  sk_402_5: {
    conds: ['enemy_not_rooted', 'enemy_charging', 'enemy_has_stance', 'enemy_imminent_action', 'enemy_has_shield', 'enemy_hp_lt_50'],
    starConds: ['enemy_not_rooted', 'enemy_charging'],
    tgts: ['highest_atk_enemy', 'charging_enemy', 'stance_enemy', 'focus_target_enemy', 'highest_threat'],
    starTgts: ['highest_atk_enemy', 'charging_enemy'],
    branches: {
      sk_402_5_b1: {
        conds: ['aoe_enemies_ge', 'enemy_imminent_action', 'enemy_poise_lt_35', 'enemy_has_shield', 'enemy_hp_lt_50', 'sk_402_5_enemy_highground'],
        starConds: ['aoe_enemies_ge'],
        tgts: ['max_aoe_enemies', 'focus_target_enemy', 'highest_atk_enemy', 'nearest_enemy', 'highest_threat'],
        starTgts: ['max_aoe_enemies'],
      },
      sk_402_5_b3: { addStarConds: ['enemy_has_shield'], addTgts: ['shielded_enemy'] },
    },
  },
  // === 403 純敏 AGI ===
  sk_403_1: {
    conds: ['always', 'enemy_in_range', 'enemy_has_ailment', 'enemy_poise_lt_35', 'enemy_staggered', 'sk_403_1_not_poisoned'],
    starConds: ['always'],
    tgts: ['focus_target_enemy', 'highest_threat', 'nearest_enemy', 'highest_atk_enemy', 'lowest_def_enemy'],
    starTgts: ['focus_target_enemy'],
    branches: {
      sk_403_1_b1: { addConds: ['target_dist_ge'] },
      sk_403_1_b2: { addConds: ['sk_403_1_target_poisoned', 'self_hp_lt_65'], addTgts: ['sk_403_1_poisoned_enemy'] },
      sk_403_1_b3: { addConds: ['sk_403_1_target_poisoned'], addStarConds: ['sk_403_1_target_poisoned'], addTgts: ['sk_403_1_poisoned_enemy'] },
    },
  },
  sk_403_2: {
    conds: ['target_dist_ge', 'enemy_in_range', 'enemy_charging', 'self_hp_gt_40', 'self_ap_ge', 'sk_403_2_self_stealthed'],
    starConds: ['target_dist_ge'],
    tgts: ['highest_atk_enemy', 'lowest_def_enemy', 'charging_enemy', 'focus_target_enemy', 'highest_threat'],
    starTgts: ['highest_atk_enemy', 'lowest_def_enemy'],
    branches: {
      sk_403_2_b1: {
        conds: ['target_dist_ge', 'always', 'self_not_moved', 'enemy_in_range', 'enemy_hp_lt_50', 'enemy_staggered'],
        starConds: ['target_dist_ge', 'always'],
        addStarTgts: ['focus_target_enemy'],
      },
      sk_403_2_b4: { addConds: ['enemy_hp_lt_30', 'enemy_hp_lt_50'], addStarConds: ['enemy_hp_lt_30'], addTgts: ['lowest_hp_enemy'], addStarTgts: ['lowest_hp_enemy'] },
    },
  },
  sk_403_3: {
    conds: ['aoe_enemies_ge', 'enemy_imminent_action', 'enemy_charging', 'enemy_melee_le_2', 'self_hp_lt_65', 'ally_hp_lt_65'],
    starConds: ['aoe_enemies_ge', 'enemy_imminent_action'],
    tgts: ['highest_atk_enemy', 'max_aoe_enemies', 'charging_enemy', 'nearest_enemy', 'highest_threat', 'sk_403_3_self_center'],
    starTgts: ['highest_atk_enemy', 'max_aoe_enemies'],
    branches: {
      sk_403_3_b1: {
        conds: ['aoe_enemies_ge', 'enemy_in_range', 'enemy_imminent_action', 'self_ap_ge', 'sk_403_3_unpoisoned_in_aoe'],
        starConds: ['aoe_enemies_ge'],
        tgts: ['max_aoe_enemies', 'highest_threat', 'focus_target_enemy', 'highest_atk_enemy', 'nearest_enemy'],
        starTgts: ['max_aoe_enemies'],
      },
    },
  },
  sk_403_4: {
    conds: ['self_no_buff', 'self_risk_level', 'self_hp_lt_65', 'enemy_melee_le_2', 'self_ap_ge', 'sk_403_4_enemy_guarding_path', 'sk_403_4_marked_ready'],
    starConds: ['self_no_buff'],
    tgts: ['self'],
    starTgts: ['self'],
    defRisk: 'high_plus',
    branches: {
      sk_403_4_b1: { addConds: ['sk_403_4_can_followup_strike'], addStarConds: ['sk_403_4_can_followup_strike', 'self_ap_ge'] },
      sk_403_4_b2: { addConds: ['self_not_moved'], addStarConds: ['self_not_moved'] },
    },
  },
  sk_403_5: {
    conds: ['enemy_hp_lt_30', 'enemy_hp_lt_50', 'enemy_staggered', 'always', 'self_ap_ge', 'sk_403_5_can_backstab', 'sk_403_5_stealth_or_marked'],
    starConds: ['enemy_hp_lt_30', 'enemy_hp_lt_50'],
    tgts: ['lowest_hp_enemy', 'focus_target_enemy', 'lowest_def_enemy', 'highest_atk_enemy', 'highest_threat'],
    starTgts: ['lowest_hp_enemy', 'focus_target_enemy'],
    branches: {
      sk_403_5_b1: { addStarConds: ['self_ap_ge'], defAp: 4, addStarTgts: ['highest_atk_enemy', 'focus_target_enemy'] },
      sk_403_5_b3: { addStarConds: ['sk_403_5_can_backstab'] },
    },
  },
  // === 404 純感 PER ===
  sk_404_1: {
    conds: ['self_no_buff', 'self_ap_ge', 'enemy_charging', 'enemy_has_shield', 'enemy_hp_lt_50', 'sk_404_1_unlocks_target', 'sk_404_1_highground_advantage'],
    starConds: ['self_no_buff', 'sk_404_1_unlocks_target'],
    tgts: ['self'],
    starTgts: ['self'],
    branches: {
      sk_404_1_b1: { addConds: ['sk_404_1_double_shot_ready'], addStarConds: ['self_ap_ge'] },
      sk_404_1_b4: { addConds: ['self_not_moved'] },
      sk_404_1_b3: { addStarConds: ['sk_404_1_highground_advantage'] },
    },
  },
  sk_404_2: {
    conds: ['aoe_enemies_ge', 'enemy_in_range', 'enemy_imminent_action', 'enemy_hp_lt_50', 'enemy_staggered', 'self_ap_ge', 'sk_404_2_mark_most_neighbors'],
    starConds: ['aoe_enemies_ge'],
    tgts: ['max_aoe_enemies', 'focus_target_enemy', 'highest_threat', 'highest_atk_enemy', 'lowest_hp_enemy'],
    starTgts: ['max_aoe_enemies'],
    branches: {
      sk_404_2_b1: {
        conds: ['enemy_in_range', 'self_hp_gt_40', 'enemy_imminent_action', 'enemy_hp_lt_50', 'sk_404_2_focus_ranged_ready'],
        starConds: ['enemy_in_range'],
        tgts: ['focus_target_enemy', 'highest_atk_enemy', 'highest_threat', 'lowest_hp_enemy', 'lowest_def_enemy'],
        starTgts: ['focus_target_enemy', 'highest_atk_enemy'],
      },
      sk_404_2_b2: { addConds: ['sk_404_2_stealth_in_range'] },
    },
  },
  sk_404_3: {
    conds: ['always', 'enemy_in_range', 'enemy_no_vulnerable', 'target_high_dodge', 'enemy_charging', 'enemy_hp_lt_50', 'sk_404_3_target_stealthed_or_fogged'],
    starConds: ['always', 'enemy_no_vulnerable'],
    tgts: ['focus_target_enemy', 'highest_threat', 'highest_atk_enemy', 'lowest_def_enemy', 'lowest_hp_enemy'],
    starTgts: ['focus_target_enemy'],
    branches: {
      sk_404_3_b1: { addConds: ['enemy_hp_lt_30', 'sk_404_3_chain_ready'], addStarConds: ['enemy_hp_lt_50'], addStarTgts: ['lowest_hp_enemy'] },
      sk_404_3_b2: { addStarConds: ['target_high_dodge'] },
    },
  },
  sk_404_4: {
    conds: ['self_ap_ge', 'self_risk_level', 'sk_404_4_has_expiring_ap', 'sk_404_4_safe_from_forced_move'],
    starConds: ['self_ap_ge'],
    tgts: ['self'],
    starTgts: ['self'],
    defRisk: 'non_high',
    branches: {
      sk_404_4_b1: { addConds: ['sk_404_4_followup_burst_ready'], addStarConds: ['sk_404_4_followup_burst_ready'] },
    },
  },
  sk_404_5: {
    conds: ['self_ap_ge', 'target_high_dodge', 'enemy_hp_lt_30', 'enemy_hp_lt_50', 'enemy_staggered', 'enemy_has_shield', 'always'],
    starConds: ['self_ap_ge'],
    tgts: ['focus_target_enemy', 'highest_atk_enemy', 'highest_threat', 'lowest_hp_enemy', 'lowest_def_enemy'],
    starTgts: ['focus_target_enemy', 'highest_atk_enemy'],
    defAp: 4,
    branches: {
      sk_404_5_b1: { addConds: ['aoe_enemies_ge'], addStarConds: ['aoe_enemies_ge'], addTgts: ['max_aoe_enemies'], addStarTgts: ['max_aoe_enemies'] },
      sk_404_5_b3: { addStarConds: ['enemy_hp_lt_30'], addStarTgts: ['lowest_hp_enemy'] },
    },
  },
  // === 405 純魔 MAG ===
  sk_405_1: {
    conds: ['always', 'enemy_in_range', 'enemy_hp_lt_50', 'enemy_staggered', 'enemy_poise_lt_35', 'sk_405_1_in_formation'],
    starConds: ['always'],
    tgts: ['focus_target_enemy', 'lowest_hp_enemy', 'lowest_def_enemy', 'highest_atk_enemy', 'highest_threat'],
    starTgts: ['focus_target_enemy'],
    branches: {
      sk_405_1_b1: {
        conds: ['aoe_enemies_ge', 'enemy_in_range', 'enemy_imminent_action', 'enemy_hp_lt_50', 'self_ap_ge'],
        starConds: ['aoe_enemies_ge'],
        tgts: ['max_aoe_enemies', 'focus_target_enemy', 'highest_threat', 'highest_atk_enemy', 'lowest_hp_enemy'],
        starTgts: ['max_aoe_enemies'],
      },
    },
  },
  sk_405_2: {
    conds: ['self_ap_ge', 'self_risk_level', 'enemy_melee_le_2', 'enemy_imminent_action', 'sk_405_2_in_formation'],
    starConds: ['self_ap_ge'],
    tgts: ['self'],
    starTgts: ['self'],
    defRisk: 'non_high',
    branches: {
      sk_405_2_b1: { addConds: ['sk_405_2_has_mag_spec_ap'], addStarConds: ['sk_405_2_has_mag_spec_ap'] },
      sk_405_2_b4: { addConds: ['sk_405_2_has_other_spec_ap'], addStarConds: ['sk_405_2_has_other_spec_ap'] },
      sk_405_2_b2: { addStarConds: ['sk_405_2_in_formation'] },
    },
  },
  sk_405_3: {
    conds: ['self_no_buff', 'self_ap_ge', 'enemy_imminent_action', 'enemy_charging', 'enemy_hp_lt_50', 'sk_405_3_covers_caster_or_ally', 'sk_405_3_ally_casting_or_burst'],
    starConds: ['self_no_buff', 'self_ap_ge', 'sk_405_3_covers_caster_or_ally'],
    tgts: ['self', 'highest_atk_ally', 'casting_ally'],
    starTgts: ['self'],
    branches: {
      sk_405_3_b1: {
        conds: ['aoe_enemies_ge', 'enemy_in_range', 'enemy_imminent_action', 'enemy_hp_lt_50', 'self_ap_ge'],
        starConds: ['aoe_enemies_ge'],
        tgts: ['focus_target_enemy', 'highest_atk_enemy', 'highest_threat', 'max_aoe_enemies', 'lowest_hp_enemy'],
        starTgts: ['focus_target_enemy', 'highest_atk_enemy'],
      },
      sk_405_3_b2: { addStarConds: ['sk_405_3_ally_casting_or_burst'] },
      sk_405_3_b4: { addConds: ['target_high_dodge'], addStarConds: ['target_high_dodge', 'sk_405_3_ally_casting_or_burst'] },
    },
  },
  sk_405_4: {
    conds: ['self_ap_ge', 'allies_at_risk_ge', 'enemy_melee_le_2', 'enemy_imminent_action', 'ally_hp_lt_65', 'sk_405_4_wall_slots_avail'],
    starConds: ['self_ap_ge', 'sk_405_4_wall_slots_avail'],
    tgts: ['sk_405_4_block_lane', 'highest_risk_ally', 'highest_atk_ally', 'lowest_hp_ally', 'nearest_enemy'],
    starTgts: ['sk_405_4_block_lane'],
    defAllyRisk: { min_count: 1, min_risk: 'high' },
    branches: {
      sk_405_4_b1: { addConds: ['aoe_enemies_ge', 'enemy_poise_lt_35', 'sk_405_4_ally_can_shatter'], addStarConds: ['aoe_enemies_ge'] },
    },
  },
  sk_405_5: {
    conds: ['self_ap_ge', 'aoe_enemies_ge', 'self_risk_level', 'enemy_not_rooted', 'enemy_has_stance', 'enemy_imminent_action', 'always'],
    starConds: ['self_ap_ge', 'aoe_enemies_ge'],
    tgts: ['max_aoe_enemies', 'highest_atk_enemy', 'stance_enemy', 'focus_target_enemy', 'highest_threat'],
    starTgts: ['max_aoe_enemies'],
    defAp: 4,
    defRisk: 'non_high',
  },
  // === 406 純魅 CHA ===
  sk_406_1: {
    conds: ['ally_hp_lt_65', 'ally_hp_lt_40', 'self_ap_ge', 'enemy_imminent_action'],
    starConds: ['ally_hp_lt_65', 'ally_hp_lt_40'],
    tgts: ['lowest_hp_ally', 'highest_atk_ally', 'casting_ally', 'cc_ally'],
    starTgts: ['lowest_hp_ally'],
    branches: {
      sk_406_1_b1: { removeConds: ['ally_hp_lt_40'], addConds: ['sk_406_1_ally_no_bloom', 'allies_at_risk_ge'], addStarConds: ['sk_406_1_ally_no_bloom'], addTgts: ['highest_risk_ally'], defAllyRisk: { min_count: 1, min_risk: 'moderate' } },
      sk_406_1_b4: { addConds: ['enemy_no_vulnerable', 'enemy_in_range'], addTgts: ['focus_target_enemy', 'highest_threat', 'highest_atk_enemy'] },
    },
  },
  sk_406_2: {
    conds: ['ally_no_shield', 'allies_at_risk_ge', 'enemy_imminent_action', 'ally_hp_lt_65', 'ally_hp_lt_40', 'self_ap_ge'],
    starConds: ['ally_no_shield', 'allies_at_risk_ge'],
    tgts: ['highest_risk_ally', 'highest_atk_ally', 'lowest_hp_ally', 'casting_ally', 'cc_ally'],
    starTgts: ['highest_risk_ally', 'highest_atk_ally'],
    defAllyRisk: { min_count: 1, min_risk: 'high' },
    branches: {
      sk_406_2_b1: { addConds: ['sk_406_2_overload_bomb_ready'], addStarConds: ['sk_406_2_overload_bomb_ready'] },
      sk_406_2_b3: { addStarConds: ['ally_hp_lt_40'] },
      sk_406_2_b4: { defAllyRisk: { min_count: 2, min_risk: 'moderate' } },
    },
  },
  sk_406_3: {
    conds: ['self_ap_ge', 'always', 'self_risk_level', 'enemy_imminent_action', 'enemy_charging', 'sk_406_3_ally_needs_ap', 'sk_406_3_ally_imminent_turn'],
    starConds: ['self_ap_ge', 'sk_406_3_ally_needs_ap'],
    tgts: ['highest_atk_ally', 'highest_risk_ally', 'lowest_hp_ally', 'sk_406_3_lowest_ap_ally'],
    starTgts: ['highest_atk_ally'],
    defRisk: 'non_high',
    branches: {
      sk_406_3_b2: { addConds: ['sk_406_3_ally_has_cd'], addTgts: ['sk_406_3_longest_cd_ally'], addStarTgts: ['sk_406_3_longest_cd_ally'] },
    },
  },
  sk_406_4: {
    conds: ['allies_at_risk_ge', 'self_risk_level', 'ally_hp_lt_65', 'self_ap_ge'],
    starConds: ['allies_at_risk_ge', 'self_risk_level'],
    tgts: ['highest_risk_ally', 'highest_atk_ally', 'lowest_hp_ally', 'casting_ally'],
    starTgts: ['highest_risk_ally', 'highest_atk_ally'],
    nonSelfCast: true,
    defRisk: 'non_high',
    defAllyRisk: { min_count: 1, min_risk: 'high' },
    branches: {
      sk_406_4_b1: { addTgts: ['sk_406_4_ap_generator_ally'], addStarTgts: ['sk_406_4_ap_generator_ally'] },
      sk_406_4_b2: { addTgts: ['sk_406_4_ctb_engine_ally'], addStarTgts: ['sk_406_4_ctb_engine_ally'] },
      sk_406_4_b3: { addConds: ['target_dist_ge'], addTgts: ['sk_406_4_farthest_ally'], addStarTgts: ['sk_406_4_farthest_ally'] },
    },
  },
  sk_406_5: {
    conds: ['ally_hp_lt_65', 'ally_hp_lt_40', 'allies_at_risk_ge', 'self_risk_level', 'self_ap_ge', 'sk_406_5_injured_allies_ge'],
    starConds: ['ally_hp_lt_65', 'ally_hp_lt_40', 'sk_406_5_injured_allies_ge'],
    tgts: ['lowest_hp_ally', 'highest_risk_ally', 'highest_atk_ally', 'self'],
    starTgts: ['lowest_hp_ally', 'highest_risk_ally'],
    defRisk: 'non_high',
    defAllyRisk: { min_count: 2, min_risk: 'moderate' },
    branches: {
      sk_406_5_b1: { defAp: 4 },
      sk_406_5_b2: { addStarConds: ['ally_hp_lt_40'] },
    },
  },
  // === 417 力體 STR+CON ===
  sk_417_1: {
    conds: ['knockback_can_collide', 'enemy_charging', 'self_no_buff', 'enemy_imminent_action', 'self_not_moved', 'always'],
    starConds: ['knockback_can_collide', 'enemy_charging'],
    tgts: ['nearest_enemy', 'charging_enemy', 'focus_target_enemy', 'highest_atk_enemy', 'highest_threat'],
    starTgts: ['nearest_enemy', 'charging_enemy'],
    branches: {
      sk_417_1_b1: { removeConds: ['self_no_buff'], addConds: ['aoe_enemies_ge', 'target_dist_ge'], addStarConds: ['aoe_enemies_ge'], addTgts: ['max_aoe_enemies'], addStarTgts: ['max_aoe_enemies'] },
      sk_417_1_b2: { addConds: ['self_risk_level'], addStarConds: ['self_risk_level'], defRisk: 'moderate_plus' },
    },
    gravityHide: ['knockback_can_collide'],
  },
  sk_417_2: {
    conds: ['self_ap_ge', 'enemy_in_range', 'enemy_imminent_action', 'enemy_hp_lt_50', 'self_not_moved', 'sk_417_2_target_evasive_or_blocker'],
    starConds: ['self_ap_ge', 'sk_417_2_target_evasive_or_blocker'],
    tgts: ['highest_atk_enemy', 'focus_target_enemy', 'highest_threat', 'lowest_def_enemy', 'nearest_enemy'],
    starTgts: ['highest_atk_enemy', 'focus_target_enemy'],
    branches: {
      sk_417_2_b1: { addConds: ['allies_at_risk_ge'], addStarConds: ['allies_at_risk_ge'], defAllyRisk: { min_count: 1, min_risk: 'high' } },
      sk_417_2_b2: { addStarConds: ['self_not_moved'], addConds: ['sk_417_2_target_stealthed'] },
    },
  },
  sk_417_3: {
    conds: ['enemy_has_shield', 'enemy_hp_lt_50', 'self_not_moved', 'enemy_hp_lt_30', 'enemy_imminent_action', 'always'],
    starConds: ['enemy_has_shield', 'enemy_hp_lt_50'],
    tgts: ['shielded_enemy', 'focus_target_enemy', 'lowest_hp_enemy', 'highest_threat', 'nearest_enemy'],
    starTgts: ['shielded_enemy', 'focus_target_enemy'],
    branches: {
      sk_417_3_b1: {
        conds: ['enemy_has_shield', 'self_not_moved', 'enemy_not_rooted', 'enemy_charging', 'enemy_imminent_action'],
        starConds: ['enemy_has_shield'],
        tgts: ['shielded_enemy', 'charging_enemy', 'focus_target_enemy', 'highest_threat', 'nearest_enemy'],
        starTgts: ['shielded_enemy'],
      },
      sk_417_3_b2: { addStarConds: ['enemy_hp_lt_30'], addStarTgts: ['lowest_hp_enemy'] },
    },
  },
  sk_417_4: {
    conds: ['target_dist_ge', 'enemy_not_rooted', 'self_risk_level', 'self_not_moved', 'self_ap_ge', 'enemy_has_stance'],
    starConds: ['target_dist_ge', 'enemy_not_rooted'],
    tgts: ['highest_atk_enemy', 'focus_target_enemy', 'highest_threat', 'stance_enemy', 'lowest_def_enemy'],
    starTgts: ['highest_atk_enemy', 'focus_target_enemy'],
    defRisk: 'non_high',
    branches: {
      sk_417_4_b1: { addConds: ['aoe_enemies_ge'], addStarConds: ['aoe_enemies_ge'], addTgts: ['max_aoe_enemies'] },
      sk_417_4_b3: { addStarConds: ['self_not_moved'] },
      sk_417_4_b4: { addConds: ['sk_417_4_dive_3_enemies'] },
      sk_417_4_b5: { addConds: ['enemy_hp_lt_50'] },
    },
  },
  // === 418 力敏 STR+AGI ===
  sk_418_1: {
    conds: ['target_dist_ge', 'enemy_charging', 'enemy_in_range', 'self_not_moved', 'enemy_imminent_action', 'self_ap_ge'],
    starConds: ['target_dist_ge', 'enemy_charging'],
    tgts: ['sk_418_1_hook_target', 'highest_atk_enemy', 'charging_enemy', 'focus_target_enemy', 'highest_threat'],
    starTgts: ['sk_418_1_hook_target'],
    branches: {
      sk_418_1_b1: { addConds: ['sk_418_1_object_fan_ge'], addStarConds: ['sk_418_1_object_fan_ge'], addTgts: ['sk_418_1_best_object_anchor'], addStarTgts: ['sk_418_1_best_object_anchor'] },
      sk_418_1_b3: { addConds: ['enemy_has_stance'], addTgts: ['stance_enemy'] },
    },
  },
  sk_418_2: {
    conds: ['knockback_can_collide', 'aoe_enemies_ge', 'enemy_charging', 'enemy_in_range', 'enemy_has_ailment', 'always'],
    starConds: ['knockback_can_collide', 'aoe_enemies_ge'],
    tgts: ['max_aoe_enemies', 'highest_atk_enemy', 'charging_enemy', 'focus_target_enemy', 'highest_threat'],
    starTgts: ['max_aoe_enemies', 'highest_atk_enemy'],
    gravityHide: ['knockback_can_collide'],
  },
  sk_418_3: {
    conds: ['always', 'enemy_in_range', 'enemy_hp_lt_50', 'self_hp_lt_65', 'enemy_staggered', 'enemy_has_ailment', 'sk_418_3_enemy_has_healer'],
    starConds: ['always'],
    tgts: ['focus_target_enemy', 'highest_threat', 'lowest_hp_enemy', 'highest_atk_enemy', 'nearest_enemy'],
    starTgts: ['focus_target_enemy', 'highest_threat'],
    branches: {
      sk_418_3_b1: { addConds: ['self_risk_level', 'self_hp_gt_40'], addStarConds: ['self_risk_level'], defRisk: 'non_high' },
      sk_418_3_b3: { addConds: ['enemy_debuffs_ge_2'], addStarConds: ['enemy_debuffs_ge_2'] },
    },
  },
  sk_418_4: {
    conds: ['sk_418_4_chain_ready', 'aoe_enemies_ge', 'enemy_hp_lt_30', 'self_risk_level', 'self_ap_ge'],
    starConds: ['sk_418_4_chain_ready', 'aoe_enemies_ge'],
    tgts: ['sk_418_4_bleeding_cluster', 'max_aoe_enemies', 'lowest_hp_enemy', 'focus_target_enemy'],
    starTgts: ['sk_418_4_bleeding_cluster', 'max_aoe_enemies'],
    defRisk: 'non_high',
    branches: {
      sk_418_4_b1: { addConds: ['knockback_can_collide'] },
      sk_418_4_b3: { addStarConds: ['enemy_hp_lt_30'], addStarTgts: ['lowest_hp_enemy'] },
    },
    gravityHide: ['knockback_can_collide'],
  },
  // === 419 力魔 STR+MAG ===
  sk_419_1: {
    conds: ['aoe_enemies_ge', 'knockback_can_collide', 'enemy_charging', 'enemy_in_range', 'enemy_poise_lt_35', 'always'],
    starConds: ['aoe_enemies_ge', 'knockback_can_collide'],
    tgts: ['max_aoe_enemies', 'focus_target_enemy', 'charging_enemy', 'highest_atk_enemy', 'highest_threat'],
    starTgts: ['max_aoe_enemies', 'focus_target_enemy'],
    branches: {
      sk_419_1_b1: { addConds: ['sk_419_1_hits_enemy_formation'], addStarConds: ['sk_419_1_hits_enemy_formation'], addTgts: ['sk_419_1_enemy_formation_anchor'], addStarTgts: ['sk_419_1_enemy_formation_anchor'] },
      sk_419_1_b3: { addConds: ['enemy_has_shield'], addTgts: ['shielded_enemy'] },
    },
    gravityHide: ['knockback_can_collide'],
  },
  sk_419_2: {
    conds: ['self_no_buff', 'self_risk_level', 'enemy_in_range', 'self_ap_ge', 'self_hp_lt_65'],
    starConds: ['self_no_buff', 'self_risk_level'],
    tgts: ['self'],
    starTgts: ['self'],
    defRisk: 'moderate_plus',
    branches: {
      sk_419_2_b1: { addConds: ['sk_419_2_adjacent_enemies_ge'] },
      sk_419_2_b3: { addStarConds: ['self_hp_lt_65'] },
    },
  },
  sk_419_3: {
    conds: ['self_no_buff', 'self_ap_ge', 'self_risk_level', 'self_hp_gt_40', 'enemy_in_range'],
    starConds: ['self_no_buff', 'self_ap_ge'],
    tgts: ['self'],
    starTgts: ['self'],
    defRisk: 'non_high',
    branches: {
      sk_419_3_b1: { removeConds: ['enemy_in_range'], addConds: ['sk_419_3_has_spell_on_cd'], addStarConds: ['sk_419_3_has_spell_on_cd'] },
      sk_419_3_b5: { conds: ['sk_419_3_has_str_or_mag_spec_ap', 'self_risk_level', 'self_hp_gt_40'], starConds: ['sk_419_3_has_str_or_mag_spec_ap'] },
    },
  },
  sk_419_4: {
    conds: ['aoe_enemies_ge', 'self_risk_level', 'enemy_imminent_action', 'enemy_in_range', 'self_ap_ge'],
    starConds: ['aoe_enemies_ge', 'self_risk_level'],
    tgts: ['max_aoe_enemies', 'highest_threat', 'focus_target_enemy', 'highest_atk_enemy', 'lowest_def_enemy'],
    starTgts: ['max_aoe_enemies', 'highest_threat'],
    defRisk: 'non_high',
    branches: {
      sk_419_4_b1: { addConds: ['self_hp_lt_65'], addStarConds: ['self_hp_lt_65'] },
      sk_419_4_b2: { addConds: ['sk_419_4_burning_enemies_ge'], addStarConds: ['sk_419_4_burning_enemies_ge'], addTgts: ['sk_419_4_most_burning_cluster'], addStarTgts: ['sk_419_4_most_burning_cluster'] },
      sk_419_4_b3: { addConds: ['sk_419_4_burning_enemies_ge', 'self_hp_lt_65'], addStarConds: ['sk_419_4_burning_enemies_ge'], addTgts: ['sk_419_4_most_burning_cluster'], addStarTgts: ['sk_419_4_most_burning_cluster'] },
      sk_419_4_b4: { addConds: ['sk_419_4_burning_enemies_ge'], addStarConds: ['sk_419_4_burning_enemies_ge'], addTgts: ['sk_419_4_most_burning_cluster'] },
    },
  },
  // === 420 力魅 STR+CHA ===
  sk_420_1: {
    conds: ['sk_420_1_followup_allies_ge', 'enemy_staggered', 'enemy_hp_lt_50', 'enemy_hp_lt_30', 'enemy_has_shield', 'self_ap_ge'],
    starConds: ['sk_420_1_followup_allies_ge'],
    tgts: ['sk_420_1_most_allies_in_range', 'focus_target_enemy', 'highest_threat', 'highest_atk_enemy', 'lowest_hp_enemy'],
    starTgts: ['sk_420_1_most_allies_in_range', 'focus_target_enemy'],
    branches: {
      sk_420_1_b2: { addStarConds: ['enemy_hp_lt_30'], addStarTgts: ['lowest_hp_enemy'] },
    },
  },
  sk_420_2: {
    conds: ['enemy_hp_lt_30', 'enemy_hp_lt_50', 'enemy_hit_this_cycle', 'enemy_in_range', 'enemy_staggered', 'always'],
    starConds: ['enemy_hp_lt_30', 'enemy_hp_lt_50'],
    tgts: ['lowest_hp_enemy', 'focus_target_enemy', 'highest_atk_enemy', 'highest_threat', 'nearest_enemy'],
    starTgts: ['lowest_hp_enemy', 'focus_target_enemy'],
    branches: {
      sk_420_2_b2: { addStarConds: ['always'] },
      sk_420_2_b4: { addConds: ['enemy_debuffs_ge_2'], addStarConds: ['enemy_debuffs_ge_2'] },
    },
  },
  sk_420_3: {
    conds: ['target_dist_ge', 'self_not_moved', 'self_risk_level', 'enemy_in_range', 'self_ap_ge', 'sk_420_3_melee_ally_nearby'],
    starConds: ['target_dist_ge'],
    tgts: ['focus_target_enemy', 'highest_atk_enemy', 'highest_threat', 'lowest_def_enemy'],
    starTgts: ['focus_target_enemy', 'highest_atk_enemy'],
    defRisk: 'non_high',
    branches: {
      sk_420_3_b1: {
        conds: ['allies_at_risk_ge', 'ally_hp_lt_40', 'ally_hp_lt_65', 'enemy_imminent_action', 'self_risk_level'],
        starConds: ['allies_at_risk_ge'],
        tgts: ['highest_risk_ally', 'highest_atk_ally', 'lowest_hp_ally', 'casting_ally', 'cc_ally'],
        starTgts: ['highest_risk_ally', 'highest_atk_ally'],
        defAllyRisk: { min_count: 1, min_risk: 'high' },
      },
    },
  },
  sk_420_4: {
    conds: ['allies_at_risk_ge', 'enemy_imminent_action', 'ally_hp_lt_65', 'self_risk_level', 'self_ap_ge', 'sk_420_4_allies_debuffed_ge'],
    starConds: ['allies_at_risk_ge', 'enemy_imminent_action', 'sk_420_4_allies_debuffed_ge'],
    tgts: ['self'],
    starTgts: ['self'],
    defRisk: 'non_high',
    defAllyRisk: { min_count: 2, min_risk: 'moderate' },
    branches: {
      sk_420_4_b2: { addConds: ['enemy_hp_lt_50', 'enemy_poise_lt_35'] },
    },
  },
  // === 407 力感 STR+PER ===
  sk_407_1: {
    conds: ['knockback_can_collide', 'enemy_charging', 'enemy_melee_le_2', 'enemy_imminent_action', 'enemy_in_range', 'always'],
    starConds: ['knockback_can_collide', 'enemy_charging'],
    tgts: ['charging_enemy', 'nearest_enemy', 'focus_target_enemy', 'highest_atk_enemy', 'highest_threat'],
    starTgts: ['charging_enemy', 'nearest_enemy'],
    branches: {
      sk_407_1_b1: { removeConds: ['knockback_can_collide'], addConds: ['aoe_enemies_ge', 'enemy_has_ailment'], addStarConds: ['aoe_enemies_ge'], addTgts: ['max_aoe_enemies'], addStarTgts: ['max_aoe_enemies'] },
      sk_407_1_b2: { removeConds: ['knockback_can_collide'], addConds: ['sk_407_1_pin_can_root', 'enemy_not_rooted'], addStarConds: ['sk_407_1_pin_can_root'], addStarTgts: ['highest_atk_enemy'] },
      sk_407_1_b3: { conds: ['enemy_not_rooted', 'target_dist_ge', 'enemy_in_range', 'enemy_imminent_action'], starConds: ['enemy_not_rooted', 'target_dist_ge'], tgts: ['highest_atk_enemy', 'nearest_enemy', 'focus_target_enemy', 'highest_threat'], starTgts: ['highest_atk_enemy', 'nearest_enemy'] },
      sk_407_1_b4: { addConds: ['enemy_has_shield'], addTgts: ['shielded_enemy'] },
    },
    gravityHide: ['knockback_can_collide'],
  },
  sk_407_2: {
    conds: ['enemy_has_stance', 'enemy_has_shield', 'enemy_in_range', 'enemy_imminent_action', 'enemy_poise_lt_35', 'always'],
    starConds: ['enemy_has_stance', 'enemy_has_shield'],
    tgts: ['stance_enemy', 'shielded_enemy', 'highest_threat', 'focus_target_enemy', 'highest_atk_enemy'],
    starTgts: ['stance_enemy', 'shielded_enemy'],
  },
  sk_407_3: {
    conds: ['self_no_buff', 'self_risk_level', 'self_ap_ge', 'self_not_moved', 'enemy_in_range', 'sk_407_3_good_firing_line', 'sk_407_3_on_highground'],
    starConds: ['self_no_buff', 'self_risk_level', 'sk_407_3_good_firing_line'],
    tgts: ['self'],
    starTgts: ['self'],
    defRisk: 'non_high',
    branches: {
      sk_407_3_b3: { addConds: ['enemy_melee_le_2'] },
    },
  },
  sk_407_4: {
    conds: ['enemy_has_stance', 'enemy_has_shield', 'aoe_enemies_ge', 'self_risk_level', 'self_ap_ge', 'enemy_in_range'],
    starConds: ['enemy_has_stance', 'enemy_has_shield'],
    tgts: ['highest_threat', 'highest_atk_enemy', 'stance_enemy', 'shielded_enemy', 'focus_target_enemy'],
    starTgts: ['highest_threat', 'highest_atk_enemy'],
    defRisk: 'non_high',
    branches: {
      sk_407_4_b1: { addStarConds: ['aoe_enemies_ge'], addTgts: ['max_aoe_enemies'], addStarTgts: ['max_aoe_enemies'] },
      sk_407_4_b2: { addConds: ['sk_407_4_target_is_giant_or_boss'], addStarTgts: ['highest_threat'] },
    },
  },
  // === 408 體魔 CON+MAG ===
  sk_408_1: {
    conds: ['allies_at_risk_ge', 'enemy_imminent_action', 'ally_hp_lt_40', 'ally_hp_lt_65', 'self_ap_ge', 'sk_408_1_ally_casting'],
    starConds: ['allies_at_risk_ge', 'enemy_imminent_action', 'sk_408_1_ally_casting'],
    tgts: ['highest_risk_ally', 'casting_ally', 'self', 'lowest_hp_ally', 'no_shield_ally'],
    starTgts: ['highest_risk_ally', 'casting_ally'],
    defAllyRisk: { min_count: 1, min_risk: 'moderate' },
    branches: {
      sk_408_1_b1: { addConds: ['self_hp_gt_40', 'self_risk_level'], defRisk: 'safe' },
      sk_408_1_b2: { addConds: ['sk_408_1_target_adjacent_enemies_ge'] },
    },
  },
  sk_408_2: {
    conds: ['aoe_enemies_ge', 'self_risk_level', 'enemy_imminent_action', 'enemy_poise_lt_35', 'enemy_in_range', 'self_ap_ge', 'sk_408_2_enemy_on_highground'],
    starConds: ['aoe_enemies_ge', 'self_risk_level'],
    tgts: ['max_aoe_enemies', 'highest_atk_enemy', 'focus_target_enemy', 'highest_threat', 'stance_enemy'],
    starTgts: ['max_aoe_enemies', 'highest_atk_enemy'],
    defRisk: 'non_high',
    branches: {
      sk_408_2_b1: {
        conds: ['enemy_imminent_action', 'sk_408_2_enemy_on_highground', 'self_risk_level', 'enemy_poise_lt_35', 'enemy_in_range', 'self_ap_ge'],
        starConds: ['enemy_imminent_action', 'sk_408_2_enemy_on_highground'],
        tgts: ['highest_atk_enemy', 'highest_threat', 'focus_target_enemy', 'stance_enemy', 'lowest_def_enemy'],
        starTgts: ['highest_atk_enemy', 'highest_threat'],
      },
    },
  },
  sk_408_3: {
    conds: ['enemy_not_cc', 'target_dist_ge', 'enemy_melee_le_2', 'enemy_imminent_action', 'enemy_in_range', 'self_ap_ge'],
    starConds: ['enemy_not_cc', 'target_dist_ge'],
    tgts: ['highest_atk_enemy', 'nearest_enemy', 'highest_threat', 'focus_target_enemy', 'non_focus_melee'],
    starTgts: ['highest_atk_enemy', 'nearest_enemy'],
    branches: {
      sk_408_3_b1: { addStarTgts: ['highest_threat', 'highest_atk_enemy'] },
    },
  },
  sk_408_4: {
    conds: ['aoe_enemies_ge', 'self_risk_level', 'self_ap_ge', 'enemy_imminent_action', 'enemy_in_range'],
    starConds: ['aoe_enemies_ge', 'self_risk_level'],
    tgts: ['max_aoe_enemies', 'focus_target_enemy', 'highest_atk_enemy', 'highest_threat', 'lowest_def_enemy'],
    starTgts: ['max_aoe_enemies', 'focus_target_enemy'],
    defRisk: 'non_high',
    branches: {
      sk_408_4_b1: { addStarConds: ['enemy_imminent_action'], addConds: ['sk_408_4_enemy_on_highground'] },
    },
  },
  // === 409 體魅 CON+CHA ===
  sk_409_1: {
    conds: ['ally_has_debuff', 'sk_409_1_ally_has_critical_debuff', 'ally_hp_lt_40', 'allies_at_risk_ge', 'enemy_imminent_action', 'self_ap_ge'],
    starConds: ['ally_has_debuff', 'sk_409_1_ally_has_critical_debuff'],
    tgts: ['cc_ally', 'highest_atk_ally', 'highest_risk_ally', 'lowest_hp_ally', 'casting_ally'],
    starTgts: ['cc_ally', 'highest_atk_ally'],
    defAllyRisk: { min_count: 1, min_risk: 'high' },
    branches: {
      sk_409_1_b1: { addConds: ['sk_409_1_allies_debuffed_in_aoe_ge'], addStarConds: ['sk_409_1_allies_debuffed_in_aoe_ge'], addTgts: ['sk_409_1_most_debuffed_cluster'], addStarTgts: ['sk_409_1_most_debuffed_cluster'] },
      sk_409_1_b4: {
        conds: ['allies_at_risk_ge', 'enemy_imminent_action', 'ally_hp_lt_65', 'self_ap_ge'],
        starConds: ['allies_at_risk_ge', 'enemy_imminent_action'],
        tgts: ['highest_risk_ally', 'highest_atk_ally', 'no_shield_ally', 'casting_ally'],
        starTgts: ['highest_risk_ally', 'highest_atk_ally'],
        defAllyRisk: { min_count: 1, min_risk: 'moderate' },
      },
    },
  },
  sk_409_2: {
    conds: ['allies_at_risk_ge', 'sk_409_2_cover_allies_ge', 'enemy_imminent_action', 'ally_hp_lt_65', 'ally_hp_lt_40', 'self_ap_ge'],
    starConds: ['allies_at_risk_ge', 'sk_409_2_cover_allies_ge', 'enemy_imminent_action'],
    tgts: ['sk_409_2_most_allies_cluster', 'highest_risk_ally', 'no_shield_ally', 'highest_atk_ally', 'lowest_hp_ally'],
    starTgts: ['sk_409_2_most_allies_cluster', 'highest_risk_ally'],
    defAllyRisk: { min_count: 2, min_risk: 'moderate' },
    branches: {
      sk_409_2_b1: { defAllyRisk: { min_count: 3, min_risk: 'moderate' } },
      sk_409_2_b2: { addStarTgts: ['no_shield_ally'] },
    },
  },
  sk_409_3: {
    conds: ['allies_at_risk_ge', 'enemy_melee_le_2', 'self_no_buff', 'enemy_imminent_action', 'ally_hp_lt_65', 'sk_409_3_adjacent_allies_ge'],
    starConds: ['allies_at_risk_ge', 'enemy_melee_le_2', 'sk_409_3_adjacent_allies_ge'],
    tgts: ['self'],
    starTgts: ['self'],
    defAllyRisk: { min_count: 2, min_risk: 'moderate' },
  },
  sk_409_4: {
    conds: ['allies_at_risk_ge', 'ally_hp_lt_40', 'enemy_imminent_action', 'enemy_charging', 'self_hp_gt_40'],
    starConds: ['allies_at_risk_ge', 'ally_hp_lt_40'],
    tgts: ['self'],
    starTgts: ['self'],
    nonSelfCast: true,
    defAllyRisk: { min_count: 2, min_risk: 'high' },
    branches: {
      sk_409_4_b1: { defAllyRisk: { min_count: 2, min_risk: 'moderate' }, addConds: ['sk_409_4_enemy_cc_or_ailment_imminent'] },
      sk_409_4_b2: { addConds: ['self_hp_lt_65'] },
    },
  },
  // === 410 敏感 AGI+PER ===
  sk_410_1: {
    conds: ['self_no_buff', 'self_ap_ge', 'enemy_in_range', 'enemy_imminent_action', 'self_risk_level'],
    starConds: ['self_no_buff', 'self_ap_ge'],
    tgts: ['focus_target_enemy', 'highest_atk_enemy', 'highest_threat', 'lowest_def_enemy'],
    starTgts: ['focus_target_enemy', 'highest_atk_enemy'],
    defRisk: 'safe',
    passiveWhenBranch: ['sk_410_1_b2'],
    branches: {
      sk_410_1_b1: {
        conds: ['self_risk_level', 'enemy_melee_le_2', 'self_no_buff', 'enemy_imminent_action', 'self_ap_ge'],
        starConds: ['self_risk_level', 'enemy_melee_le_2'],
        tgts: ['self'],
        starTgts: ['self'],
        defRisk: 'moderate_plus',
      },
    },
  },
  sk_410_2: {
    conds: ['aoe_enemies_ge', 'enemy_in_range', 'enemy_imminent_action', 'enemy_hp_lt_50', 'self_ap_ge'],
    starConds: ['aoe_enemies_ge'],
    tgts: ['max_aoe_enemies', 'focus_target_enemy', 'highest_atk_enemy', 'lowest_def_enemy', 'lowest_hp_enemy'],
    starTgts: ['max_aoe_enemies', 'focus_target_enemy'],
    branches: {
      sk_410_2_b1: { addConds: ['enemy_not_cc', 'target_dist_ge'], addStarConds: ['enemy_not_cc', 'enemy_imminent_action'], addTgts: ['nearest_enemy'] },
    },
  },
  sk_410_3: {
    conds: ['enemy_melee_le_2', 'self_risk_level', 'enemy_imminent_action', 'enemy_in_range', 'self_ap_ge', 'always'],
    starConds: ['enemy_melee_le_2', 'self_risk_level'],
    tgts: ['nearest_enemy', 'focus_target_enemy', 'highest_atk_enemy', 'lowest_def_enemy', 'lowest_hp_enemy'],
    starTgts: ['nearest_enemy', 'focus_target_enemy'],
    defRisk: 'moderate_plus',
    branches: {
      sk_410_3_b1: {
        conds: ['self_ap_ge', 'self_risk_level', 'target_dist_ge', 'enemy_in_range', 'enemy_hp_lt_50'],
        starConds: ['self_ap_ge', 'self_risk_level'],
        tgts: ['highest_atk_enemy', 'lowest_def_enemy', 'focus_target_enemy', 'highest_threat', 'lowest_hp_enemy'],
        starTgts: ['highest_atk_enemy', 'lowest_def_enemy'],
        defRisk: 'safe',
        defAp: 3,
      },
    },
  },
  sk_410_4: {
    conds: ['aoe_enemies_ge', 'self_risk_level', 'self_ap_ge', 'enemy_hp_lt_50', 'enemy_imminent_action'],
    starConds: ['aoe_enemies_ge', 'self_risk_level'],
    tgts: ['max_aoe_enemies', 'highest_atk_enemy', 'focus_target_enemy', 'lowest_def_enemy', 'lowest_hp_enemy'],
    starTgts: ['max_aoe_enemies', 'highest_atk_enemy'],
    defRisk: 'safe',
    branches: {
      sk_410_4_b1: {
        conds: ['enemy_in_range', 'self_risk_level', 'enemy_hp_lt_50', 'enemy_imminent_action', 'self_ap_ge'],
        starConds: ['enemy_in_range', 'self_risk_level'],
        tgts: ['highest_atk_enemy', 'highest_threat', 'focus_target_enemy', 'lowest_def_enemy', 'lowest_hp_enemy'],
        starTgts: ['highest_atk_enemy', 'highest_threat'],
      },
      sk_410_4_b2: { defRisk: 'non_high' },
      sk_410_4_b3: { addConds: ['enemy_has_shield'], addTgts: ['shielded_enemy'] },
      sk_410_4_b4: { addConds: ['enemy_hp_lt_30'] },
    },
  },
  // === 411 敏魔 AGI+MAG ===
  sk_411_1: {
    conds: ['target_dist_ge', 'self_risk_level', 'aoe_enemies_ge', 'enemy_in_range', 'self_ap_ge'],
    starConds: ['target_dist_ge', 'self_risk_level'],
    tgts: ['highest_atk_enemy', 'lowest_def_enemy', 'focus_target_enemy', 'highest_threat', 'max_aoe_enemies'],
    starTgts: ['highest_atk_enemy', 'lowest_def_enemy'],
    defRisk: 'safe',
    branches: {
      sk_411_1_b1: { addConds: ['enemy_hp_lt_30', 'enemy_hp_lt_50'], addStarConds: ['enemy_hp_lt_30'], addTgts: ['lowest_hp_enemy'], addStarTgts: ['lowest_hp_enemy'] },
    },
  },
  sk_411_2: {
    conds: ['self_no_buff', 'self_not_moved', 'self_ap_ge', 'self_risk_level', 'enemy_imminent_action'],
    starConds: ['self_no_buff', 'self_not_moved'],
    tgts: ['self'],
    starTgts: ['self'],
    defRisk: 'safe',
    branches: {
      sk_411_2_b1: { addStarConds: ['enemy_imminent_action'] },
    },
  },
  sk_411_3: {
    conds: ['aoe_enemies_ge', 'enemy_imminent_action', 'allies_at_risk_ge', 'enemy_in_range', 'self_ap_ge'],
    starConds: ['aoe_enemies_ge', 'enemy_imminent_action'],
    tgts: ['max_aoe_enemies', 'focus_target_enemy', 'highest_atk_enemy', 'nearest_enemy', 'highest_threat'],
    starTgts: ['max_aoe_enemies', 'focus_target_enemy'],
    defAllyRisk: { min_count: 1, min_risk: 'moderate' },
  },
  sk_411_4: {
    conds: ['enemy_not_cc', 'self_risk_level', 'enemy_imminent_action', 'aoe_enemies_ge', 'self_ap_ge', 'sk_411_4_collision_reachable'],
    starConds: ['enemy_not_cc', 'self_risk_level', 'sk_411_4_collision_reachable'],
    tgts: ['max_aoe_enemies', 'highest_atk_enemy', 'highest_threat', 'focus_target_enemy'],
    starTgts: ['max_aoe_enemies', 'highest_atk_enemy'],
    defRisk: 'safe',
    branches: {
      sk_411_4_b1: {
        conds: ['knockback_can_collide', 'enemy_imminent_action', 'self_risk_level', 'enemy_in_range', 'self_ap_ge'],
        starConds: ['knockback_can_collide', 'enemy_imminent_action'],
        tgts: ['highest_atk_enemy', 'highest_threat', 'focus_target_enemy', 'nearest_enemy'],
        starTgts: ['highest_atk_enemy', 'highest_threat'],
      },
      sk_411_4_b3: {
        conds: ['sk_411_4_def_gap_ge', 'self_risk_level', 'enemy_imminent_action', 'allies_at_risk_ge', 'self_ap_ge'],
        starConds: ['sk_411_4_def_gap_ge', 'self_risk_level'],
        tgts: ['sk_411_4_swap_enemy_high_to_ally_fragile', 'sk_411_4_swap_enemy_high_to_enemy_low', 'sk_411_4_swap_ally_tank_to_ally_endangered'],
        starTgts: ['sk_411_4_swap_enemy_high_to_ally_fragile'],
        defAllyRisk: { min_count: 1, min_risk: 'high' },
      },
    },
  },
  // === 412 敏魅 AGI+CHA ===
  sk_412_1: {
    conds: ['aoe_enemies_ge', 'knockback_can_collide', 'enemy_imminent_action', 'enemy_charging', 'self_ap_ge'],
    starConds: ['aoe_enemies_ge', 'knockback_can_collide'],
    tgts: ['max_aoe_enemies', 'focus_target_enemy', 'highest_atk_enemy', 'highest_threat', 'stance_enemy'],
    starTgts: ['max_aoe_enemies', 'focus_target_enemy'],
    gravityHide: ['knockback_can_collide'],
  },
  sk_412_2: {
    conds: ['aoe_enemies_ge', 'self_risk_level', 'enemy_imminent_action', 'self_not_moved', 'self_ap_ge'],
    starConds: ['aoe_enemies_ge', 'self_risk_level'],
    tgts: ['max_aoe_enemies', 'highest_atk_enemy', 'focus_target_enemy', 'highest_threat'],
    starTgts: ['max_aoe_enemies', 'highest_atk_enemy'],
    defRisk: 'safe',
    branches: {
      sk_412_2_b1: { defRisk: 'non_high' },
    },
  },
  sk_412_3: {
    conds: ['self_no_buff', 'enemy_melee_le_2', 'self_risk_level', 'enemy_imminent_action', 'self_ap_ge'],
    starConds: ['self_no_buff', 'enemy_melee_le_2'],
    tgts: ['self'],
    starTgts: ['self'],
    defRisk: 'safe',
    branches: {
      sk_412_3_b1: { addConds: ['self_not_moved'] },
    },
  },
  sk_412_4: {
    conds: ['allies_at_risk_ge', 'enemy_imminent_action', 'enemy_charging', 'self_ap_ge', 'ally_hp_lt_40'],
    starConds: ['allies_at_risk_ge', 'enemy_imminent_action'],
    tgts: ['highest_atk_ally', 'casting_ally', 'slowest_ally', 'lowest_hp_ally'],
    starTgts: ['highest_atk_ally', 'casting_ally'],
    nonSelfCast: true,
    defAllyRisk: { min_count: 1, min_risk: 'high' },
    branches: {
      sk_412_4_b1: { addConds: ['sk_412_4_swap_gap_ge'] },
    },
  },
  // === 413 感魔 PER+MAG ===
  sk_413_1: {
    conds: ['enemy_imminent_action', 'enemy_melee_le_2', 'target_dist_ge', 'enemy_in_range', 'self_ap_ge', 'always'],
    starConds: ['enemy_imminent_action', 'enemy_melee_le_2'],
    tgts: ['highest_atk_enemy', 'nearest_enemy', 'focus_target_enemy', 'highest_threat', 'non_focus_melee'],
    starTgts: ['highest_atk_enemy', 'nearest_enemy'],
    branches: {
      sk_413_1_b1: { addStarConds: ['target_dist_ge', 'enemy_melee_le_2'] },
    },
  },
  sk_413_2: {
    conds: ['aoe_enemies_ge', 'self_ap_ge', 'enemy_imminent_action', 'enemy_in_range', 'self_risk_level', 'sk_413_2_detonation_ready'],
    starConds: ['aoe_enemies_ge', 'self_ap_ge', 'sk_413_2_detonation_ready'],
    tgts: ['max_aoe_enemies', 'focus_target_enemy', 'highest_atk_enemy', 'highest_threat', 'lowest_def_enemy'],
    starTgts: ['max_aoe_enemies', 'focus_target_enemy'],
    defRisk: 'safe',
  },
  sk_413_3: {
    conds: ['aoe_enemies_ge', 'self_risk_level', 'enemy_imminent_action', 'enemy_in_range', 'self_ap_ge'],
    starConds: ['aoe_enemies_ge', 'self_risk_level'],
    tgts: ['max_aoe_enemies', 'focus_target_enemy', 'highest_atk_enemy', 'highest_threat', 'lowest_def_enemy'],
    starTgts: ['max_aoe_enemies', 'focus_target_enemy'],
    defRisk: 'safe',
    branches: {
      sk_413_3_b1: { addStarConds: ['enemy_imminent_action'] },
      sk_413_3_b2: {
        conds: ['enemy_in_range', 'self_risk_level', 'enemy_imminent_action', 'enemy_hp_lt_50', 'self_ap_ge'],
        starConds: ['enemy_in_range'],
        tgts: ['focus_target_enemy', 'highest_atk_enemy', 'highest_threat', 'lowest_def_enemy', 'lowest_hp_enemy'],
        starTgts: ['focus_target_enemy', 'highest_atk_enemy'],
      },
    },
  },
  sk_413_4: {
    conds: ['self_ap_ge', 'self_risk_level', 'aoe_enemies_ge', 'enemy_in_range', 'enemy_imminent_action', 'sk_413_4_ally_formation_in_line'],
    starConds: ['self_ap_ge', 'self_risk_level', 'aoe_enemies_ge'],
    tgts: ['max_aoe_enemies', 'focus_target_enemy', 'highest_atk_enemy', 'highest_threat', 'lowest_def_enemy'],
    starTgts: ['max_aoe_enemies', 'focus_target_enemy'],
    defRisk: 'safe',
    defAp: 4,
    branches: {
      sk_413_4_b3: { addConds: ['enemy_has_shield'], addTgts: ['shielded_enemy'] },
    },
  },
  // === 414 感魅 PER+CHA ===
  sk_414_1: {
    conds: ['enemy_not_cc', 'target_dist_ge', 'enemy_melee_le_2', 'enemy_imminent_action', 'enemy_in_range', 'self_ap_ge'],
    starConds: ['enemy_not_cc', 'target_dist_ge'],
    tgts: ['highest_atk_enemy', 'nearest_enemy', 'non_focus_melee', 'highest_threat', 'focus_target_enemy'],
    starTgts: ['highest_atk_enemy', 'nearest_enemy'],
    branches: {
      sk_414_1_b1: { addConds: ['aoe_enemies_ge'], addStarConds: ['aoe_enemies_ge'], addTgts: ['max_aoe_enemies'], addStarTgts: ['max_aoe_enemies'] },
    },
  },
  sk_414_2: {
    conds: ['self_no_buff', 'allies_at_risk_ge', 'enemy_melee_le_2', 'enemy_imminent_action', 'self_ap_ge'],
    starConds: ['self_no_buff', 'allies_at_risk_ge'],
    tgts: ['highest_risk_ally', 'nearest_enemy', 'self', 'no_shield_ally'],
    starTgts: ['highest_risk_ally', 'nearest_enemy'],
    defAllyRisk: { min_count: 1, min_risk: 'moderate' },
  },
  sk_414_3: {
    conds: ['self_no_buff', 'enemy_in_range', 'enemy_imminent_action', 'self_risk_level', 'self_ap_ge'],
    starConds: ['self_no_buff', 'enemy_in_range'],
    tgts: ['highest_atk_enemy', 'lowest_def_enemy', 'focus_target_enemy', 'self'],
    starTgts: ['highest_atk_enemy', 'lowest_def_enemy'],
    defRisk: 'safe',
    branches: {
      sk_414_3_b1: { addConds: ['sk_414_3_enemy_stealthed'], addStarTgts: ['focus_target_enemy', 'highest_threat'] },
    },
  },
  sk_414_4: {
    conds: ['allies_at_risk_ge', 'enemy_imminent_action', 'enemy_hp_lt_50', 'self_ap_ge', 'enemy_in_range'],
    starConds: ['allies_at_risk_ge', 'enemy_imminent_action'],
    tgts: ['highest_risk_ally', 'highest_atk_ally', 'no_shield_ally', 'highest_atk_enemy', 'highest_threat'],
    starTgts: ['highest_risk_ally', 'highest_atk_ally'],
    defAllyRisk: { min_count: 1, min_risk: 'high' },
    branches: {
      sk_414_4_b1: {
        conds: ['allies_at_risk_ge', 'ally_hp_lt_40', 'enemy_imminent_action', 'self_ap_ge'],
        starConds: ['allies_at_risk_ge', 'ally_hp_lt_40'],
        tgts: ['highest_risk_ally', 'lowest_hp_ally', 'highest_atk_ally', 'no_shield_ally'],
        starTgts: ['highest_risk_ally', 'lowest_hp_ally'],
      },
    },
  },
  // === 415 魔魅 MAG+CHA ===
  sk_415_1: {
    conds: ['allies_at_risk_ge', 'aoe_enemies_ge', 'enemy_imminent_action', 'ally_hp_lt_65', 'self_ap_ge'],
    starConds: ['allies_at_risk_ge', 'aoe_enemies_ge'],
    tgts: ['highest_risk_ally', 'highest_atk_enemy', 'max_aoe_enemies', 'no_shield_ally', 'lowest_hp_ally'],
    starTgts: ['highest_risk_ally', 'highest_atk_enemy'],
    defAllyRisk: { min_count: 1, min_risk: 'moderate' },
    branches: {
      sk_415_1_b1: {
        conds: ['aoe_enemies_ge', 'enemy_imminent_action', 'enemy_in_range', 'self_ap_ge'],
        starConds: ['aoe_enemies_ge', 'enemy_imminent_action'],
        tgts: ['max_aoe_enemies', 'highest_atk_enemy', 'focus_target_enemy', 'highest_threat'],
        starTgts: ['max_aoe_enemies', 'highest_atk_enemy'],
      },
    },
  },
  sk_415_2: {
    conds: ['enemy_has_buff', 'ally_has_debuff', 'ally_hp_lt_65', 'ally_hp_lt_40', 'enemy_imminent_action', 'self_ap_ge'],
    starConds: ['enemy_has_buff', 'ally_has_debuff'],
    tgts: ['buffed_enemy', 'ally_has_ailment', 'max_aoe_enemies', 'lowest_hp_ally', 'highest_atk_enemy'],
    starTgts: ['buffed_enemy', 'ally_has_ailment'],
    branches: {
      sk_415_2_b1: { addStarConds: ['enemy_imminent_action'] },
    },
  },
  sk_415_3: {
    conds: ['aoe_enemies_ge', 'enemy_imminent_action', 'enemy_has_ailment', 'enemy_in_range', 'self_ap_ge'],
    starConds: ['aoe_enemies_ge', 'enemy_imminent_action'],
    tgts: ['max_aoe_enemies', 'highest_atk_enemy', 'focus_target_enemy', 'highest_threat', 'lowest_def_enemy'],
    starTgts: ['max_aoe_enemies', 'highest_atk_enemy'],
    branches: {
      sk_415_3_b1: { addStarConds: ['enemy_has_ailment'] },
      sk_415_3_b2: { addConds: ['enemy_charging'], addStarConds: ['enemy_charging'], addTgts: ['charging_enemy'], addStarTgts: ['charging_enemy'] },
    },
  },
  sk_415_4: {
    conds: ['allies_at_risk_ge', 'aoe_enemies_ge', 'self_risk_level', 'ally_hp_lt_65', 'enemy_has_buff', 'self_ap_ge'],
    starConds: ['allies_at_risk_ge', 'aoe_enemies_ge', 'self_risk_level'],
    tgts: ['max_aoe_enemies', 'highest_risk_ally', 'lowest_hp_ally', 'buffed_enemy', 'highest_atk_enemy'],
    starTgts: ['max_aoe_enemies', 'highest_risk_ally'],
    defRisk: 'safe',
    defAllyRisk: { min_count: 2, min_risk: 'moderate' },
    branches: {
      sk_415_4_b1: {
        conds: ['aoe_enemies_ge', 'self_risk_level', 'enemy_imminent_action', 'enemy_has_buff', 'allies_at_risk_ge', 'self_ap_ge'],
        starConds: ['aoe_enemies_ge', 'self_risk_level'],
        tgts: ['max_aoe_enemies', 'highest_atk_enemy', 'buffed_enemy', 'focus_target_enemy', 'highest_risk_ally'],
        starTgts: ['max_aoe_enemies', 'highest_atk_enemy'],
      },
    },
  },
  // === 416 體敏 CON+AGI ===
  sk_416_1: {
    conds: ['knockback_can_collide', 'enemy_charging', 'enemy_imminent_action', 'enemy_has_ailment', 'enemy_in_range', 'always'],
    starConds: ['knockback_can_collide', 'enemy_charging'],
    tgts: ['charging_enemy', 'highest_atk_enemy', 'focus_target_enemy', 'nearest_enemy', 'highest_threat'],
    starTgts: ['charging_enemy', 'highest_atk_enemy'],
    branches: {
      sk_416_1_b1: { addConds: ['aoe_enemies_ge'], addStarConds: ['aoe_enemies_ge'], addTgts: ['max_aoe_enemies'], addStarTgts: ['max_aoe_enemies'] },
    },
  },
  sk_416_2: {
    conds: ['enemy_imminent_action', 'enemy_charging', 'self_risk_level', 'self_no_buff', 'enemy_has_ailment', 'enemy_in_range', 'sk_416_2_transfer_target_ready'],
    starConds: ['enemy_imminent_action', 'enemy_charging'],
    tgts: ['charging_enemy', 'highest_atk_enemy', 'nearest_enemy', 'focus_target_enemy', 'highest_threat'],
    starTgts: ['charging_enemy', 'highest_atk_enemy'],
    defRisk: 'moderate_plus',
    branches: {
      sk_416_2_b1: { addConds: ['allies_at_risk_ge'], addStarConds: ['allies_at_risk_ge'], addTgts: ['highest_risk_ally', 'highest_atk_ally', 'no_shield_ally'], addStarTgts: ['highest_risk_ally'], defAllyRisk: { min_count: 1, min_risk: 'high' } },
    },
  },
  sk_416_3: {
    conds: ['target_dist_ge', 'enemy_imminent_action', 'self_ap_ge', 'self_risk_level', 'self_not_moved', 'enemy_in_range'],
    starConds: ['target_dist_ge', 'enemy_imminent_action'],
    tgts: ['highest_atk_enemy', 'focus_target_enemy', 'highest_threat', 'lowest_def_enemy', 'charging_enemy'],
    starTgts: ['highest_atk_enemy', 'focus_target_enemy'],
    defRisk: 'safe',
    defAp: 3,
    branches: {
      sk_416_3_b1: { addConds: ['sk_416_3_chain_stomp_ge'], addStarConds: ['sk_416_3_chain_stomp_ge'], addTgts: ['sk_416_3_best_stomp_chain'], addStarTgts: ['sk_416_3_best_stomp_chain'] },
      sk_416_3_b2: { addConds: ['self_no_buff'], defRisk: 'non_high' },
    },
  },
  sk_416_4: {
    conds: ['allies_at_risk_ge', 'enemy_imminent_action', 'enemy_charging', 'self_risk_level', 'self_ap_ge', 'sk_416_4_allies_in_1ring_ge'],
    starConds: ['allies_at_risk_ge', 'enemy_imminent_action'],
    tgts: ['self'],
    starTgts: ['self'],
    defRisk: 'moderate_plus',
    defAllyRisk: { min_count: 1, min_risk: 'high' },
    passiveWhenBranch: ['sk_416_4_b1', 'sk_416_4_b2'],
  },
  // === 421 體感 CON+PER ===
  sk_421_1: {
    conds: ['self_no_buff', 'enemy_in_range', 'self_risk_level', 'self_not_moved', 'self_ap_ge', 'sk_421_1_targets_in_los_ge', 'sk_421_1_allies_acting_soon_ge'],
    starConds: ['self_no_buff', 'sk_421_1_targets_in_los_ge'],
    tgts: ['self'],
    starTgts: ['self'],
    defRisk: 'safe',
    branches: {
      sk_421_1_b1: { addStarConds: ['sk_421_1_allies_acting_soon_ge'] },
    },
  },
  sk_421_2: {
    conds: ['enemy_imminent_action', 'allies_at_risk_ge', 'target_dist_ge', 'enemy_in_range', 'self_ap_ge', 'sk_421_2_enemies_approaching_ge'],
    starConds: ['enemy_imminent_action', 'allies_at_risk_ge', 'sk_421_2_enemies_approaching_ge'],
    tgts: ['sk_421_2_chokepoint_ahead', 'highest_risk_ally', 'highest_atk_ally', 'no_shield_ally', 'focus_target_enemy'],
    starTgts: ['sk_421_2_chokepoint_ahead', 'highest_risk_ally'],
    defAllyRisk: { min_count: 1, min_risk: 'moderate' },
    branches: {
      sk_421_2_b1: {
        conds: ['aoe_enemies_ge', 'enemy_imminent_action', 'enemy_in_range', 'self_ap_ge', 'always'],
        starConds: ['aoe_enemies_ge'],
        tgts: ['max_aoe_enemies', 'focus_target_enemy', 'highest_atk_enemy', 'highest_threat', 'stance_enemy'],
        starTgts: ['max_aoe_enemies', 'focus_target_enemy'],
      },
    },
  },
  sk_421_3: {
    conds: ['self_no_buff', 'enemy_imminent_action', 'allies_at_risk_ge', 'enemy_in_range', 'self_risk_level', 'self_ap_ge', 'sk_421_3_threats_in_los_ge'],
    starConds: ['self_no_buff', 'enemy_imminent_action', 'sk_421_3_threats_in_los_ge'],
    tgts: ['self'],
    starTgts: ['self'],
    defRisk: 'safe',
    defAllyRisk: { min_count: 1, min_risk: 'high' },
  },
  sk_421_4: {
    conds: ['allies_at_risk_ge', 'enemy_imminent_action', 'self_risk_level', 'self_ap_ge', 'enemy_in_range'],
    starConds: ['allies_at_risk_ge', 'enemy_imminent_action'],
    tgts: ['self'],
    starTgts: ['self'],
    nonSelfCast: true,
    defRisk: 'safe',
    defAllyRisk: { min_count: 2, min_risk: 'moderate' },
    branches: {
      sk_421_4_b1: { addConds: ['self_no_buff'] },
      sk_421_4_b3: { addConds: ['enemy_has_shield'] },
    },
  },
};

/** v2 Skill-aware Gambit 2.0 pool filter with data-driven 401-406 profiles, dynamic bounds & ⭐ sorting */
export function getSkillAwareGambitPools(sk, hero = null) {
  const prof = sk?.id ? SKILL_GAMBIT_PROFILES[sk.id] : null;
  if (prof) {
    const activeBranches = new Set((hero?.skillBranches?.[sk.id]) || []);
    const hasGravity = (hero?.keystones || []).includes('ks_str');
    let condIds = [...prof.conds];
    let starConds = new Set(prof.starConds || []);
    let tgtIds = [...prof.tgts];
    let starTgts = new Set(prof.starTgts || []);
    let defRisk = prof.defRisk || 'moderate_plus';
    let defAllyRisk = prof.defAllyRisk ? { ...prof.defAllyRisk } : { min_count: 1, min_risk: 'high' };
    let defAp = prof.defAp || Math.min(6, Math.max(2, (sk.ap || 1) + 1));

    for (const bid of activeBranches) {
      const ov = prof.branches?.[bid];
      if (!ov) continue;
      if (ov.conds) { condIds = [...ov.conds]; starConds = new Set(ov.starConds || []); }
      if (ov.tgts) { tgtIds = [...ov.tgts]; starTgts = new Set(ov.starTgts || []); }
      if (ov.removeConds) condIds = condIds.filter(c => !ov.removeConds.includes(c));
      if (ov.addConds) for (const c of ov.addConds) if (!condIds.includes(c)) condIds.push(c);
      if (ov.addStarConds) for (const c of ov.addStarConds) starConds.add(c);
      if (ov.addTgts) for (const t of ov.addTgts) if (!tgtIds.includes(t)) tgtIds.push(t);
      if (ov.addStarTgts) for (const t of ov.addStarTgts) starTgts.add(t);
      if (ov.defRisk) defRisk = ov.defRisk;
      if (ov.defAllyRisk) defAllyRisk = { ...ov.defAllyRisk };
      if (ov.defAp) defAp = ov.defAp;
    }
    if (hasGravity && prof.gravityHide) {
      condIds = condIds.filter(c => !prof.gravityHide.includes(c));
    }

    const baseApMin = Math.min(6, Math.max(2, (sk.ap || 1) + 1));
    const maxDist = Math.max(2, Math.min(6, (sk.globalRange || activeBranches.has('sk_403_2_b2')) ? 6 : (sk.range || 4)));
    const maxAllyCount = prof.nonSelfCast ? 4 : 5;

    const mapCond = (id, idx) => {
      const base = GAMBIT_COND_CATALOG[id] || { label: id };
      let param = base.param ? { ...base.param } : null;
      if (id === 'self_ap_ge' && param) { param.min = baseApMin; param.def = Math.max(baseApMin, defAp); }
      if (id === 'target_dist_ge' && param) { param.max = maxDist; param.def = Math.min(maxDist, param.def); }
      if (id === 'self_risk_level' && param) { param.def = defRisk; }
      if (id === 'allies_at_risk_ge' && param) { param.max = maxAllyCount; param.defCount = Math.min(maxAllyCount, defAllyRisk.min_count); param.defRisk = defAllyRisk.min_risk; }
      return { id, label: starConds.has(id) ? `⭐ ${base.label}` : base.label, param, _r: starConds.has(id) ? 0 : 1, _i: idx };
    };
    const mapTgt = (id, idx) => {
      const base = GAMBIT_TGT_CATALOG[id] || { label: id };
      return { id, label: starTgts.has(id) ? `⭐ ${base.label}` : base.label, _r: starTgts.has(id) ? 0 : 1, _i: idx };
    };
    const isPassiveDormant = Array.isArray(prof.passiveWhenBranch) && prof.passiveWhenBranch.some(b => activeBranches.has(b));
    return {
      condPool: condIds.map(mapCond).sort((a, b) => a._r - b._r || a._i - b._i),
      tgtPool: tgtIds.map(mapTgt).sort((a, b) => a._r - b._r || a._i - b._i),
      profileMeta: { defRisk, defAllyRisk, defAp, isPassiveDormant },
      isPassiveDormant,
    };
  }

  // Fallback for dual-stat skills (407-421)
  const selfSk = isSelfBuffSkill(sk);
  const pullSk = isPullCtbSkill(sk);
  const allySk = isAllySupportSkill(sk);
  const isAoe = !!(sk && (sk.aoe_radius > 0 || sk.radius > 0 || sk.aoe));
  const isHeal = !!(sk && (sk.heal_base_mult || sk.heal_max_hp_pct));
  const isShield = !!(sk && sk.shield_max_hp_pct);
  const isPurify = !!(sk && sk.purify);
  const isDispel = !!(sk && sk.dispel);
  const isBreak = !!(sk && (sk.stance_break || sk.stance_bonus_mult || sk.priority_stance_break));
  const isCc = !!(sk && (sk.stun_turns || sk.stagger || sk.knockback || sk.innate_bonus_mult));

  const rawCond = selfSk ? SELF_GAMBIT_CONDITIONS : (allySk ? ALLY_GAMBIT_CONDITIONS : ENEMY_GAMBIT_CONDITIONS);
  const rawTgt = selfSk ? SELF_GAMBIT_TARGETS : (pullSk ? PULL_GAMBIT_TARGETS : (allySk ? ALLY_GAMBIT_TARGETS : ENEMY_GAMBIT_TARGETS));
  let conds = isAoe ? [...rawCond] : rawCond.filter(c => c.id !== 'aoe_enemies_ge');
  let tgts = isAoe ? [...rawTgt] : rawTgt.filter(t => t.id !== 'max_aoe_enemies');

  const recCond = new Set();
  const recTgt = new Set();
  if (selfSk) { recCond.add('self_no_buff'); if (sk?.id === 'sk_411_2') recCond.add('self_not_moved'); }
  if (isHeal) { recCond.add('ally_hp_lt_65'); recCond.add('ally_hp_lt_40'); recTgt.add('lowest_hp_ally'); }
  if (isShield) { recCond.add('ally_no_shield'); recCond.add('allies_at_risk_ge'); recTgt.add('highest_risk_ally'); }
  if (isPurify) { recCond.add('ally_has_debuff'); recTgt.add('ally_has_ailment'); }
  if (isDispel) { recCond.add('enemy_has_buff'); recTgt.add('buffed_enemy'); }
  if (isBreak) { recCond.add('enemy_has_stance'); recTgt.add('stance_enemy'); }
  if (isCc) { recCond.add('enemy_charging'); recCond.add('enemy_poise_lt_35'); recTgt.add('charging_enemy'); }
  if (isAoe) { recCond.add('aoe_enemies_ge'); recTgt.add('max_aoe_enemies'); }
  if (sk?.id === 'sk_420_2') { recCond.add('enemy_hit_this_cycle'); recTgt.add('hit_this_cycle_enemy'); }
  if (sk?.id === 'sk_418_4' || sk?.bleed_bonus_mult) { recCond.add('enemy_has_bleed'); recTgt.add('bleeding_enemy'); }
  if (!selfSk && !allySk && (sk?.mult || 0) >= 1.35) { recCond.add('enemy_staggered'); recTgt.add('staggered_enemy'); }

  const sortByRec = (arr, set) => arr
    .map((item, idx) => ({ ...item, label: set.has(item.id) ? `⭐ ${item.label}` : item.label, _r: set.has(item.id) ? 0 : 1, _i: idx }))
    .sort((a, b) => a._r - b._r || a._i - b._i);

  return { condPool: sortByRec(conds, recCond), tgtPool: sortByRec(tgts, recTgt) };
}

export function isSelfBuffSkill(sk) {
  return !!(sk && sk.self_only);
}

export function isPullCtbSkill(sk) {
  return !!(sk && sk.pull_ctb);
}

export function isAllySupportSkill(sk) {
  return !!(sk && !sk.self_only && sk.kind === 'utility_spell' && (sk.heal_max_hp_pct || sk.heal_base_mult || sk.shield_max_hp_pct || sk.pull_ctb || sk.purify));
}

export function buildDefaultGambits(skills, hero = null) {
  return skills.map(sk => {
    if (SKILL_GAMBIT_PROFILES[sk.id]) {
      const { condPool, tgtPool } = getSkillAwareGambitPools(sk, hero);
      const c0 = condPool[0];
      const t0 = tgtPool[0];
      const params = {};
      if (c0?.param) {
        if (c0.param.type === 'dual_risk') {
          params[c0.param.countKey] = c0.param.defCount;
          params[c0.param.riskKey] = c0.param.defRisk;
        } else {
          params[c0.param.key] = c0.param.def;
        }
      }
      return { enabled: true, condition: c0?.id || 'always', target: t0?.id || 'nearest_enemy', skillId: sk.id, params };
    }
    if (sk.id === 'sk_411_2') {
      return { enabled: true, condition: 'self_not_moved', target: 'self', skillId: sk.id };
    }
    if (sk.id === 'sk_419_3') {
      return { enabled: true, condition: 'self_hp_gt_40', target: 'self', skillId: sk.id };
    }
    if (sk.self_only || sk.id === 'sk_420_4') {
      return { enabled: true, condition: 'always', target: 'self', skillId: sk.id };
    }
    if (sk.id === 'sk_420_2') {
      return { enabled: true, condition: 'enemy_hit_this_cycle', target: 'hit_this_cycle_enemy', skillId: sk.id };
    }
    if (sk.id === 'sk_408_3') {
      return { enabled: true, condition: 'enemy_not_rooted', target: 'non_focus_melee', skillId: sk.id };
    }
    if (sk.id === 'sk_404_3') {
      return { enabled: true, condition: 'enemy_no_vulnerable', target: 'unmarked_high_hp', skillId: sk.id };
    }
    if (sk.id === 'sk_418_4') {
      return { enabled: true, condition: 'enemy_has_bleed', target: 'bleeding_enemy', skillId: sk.id };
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
      return { enabled: true, condition: 'allies_at_risk_ge', target: 'highest_risk_ally', skillId: sk.id, params: { min_count: 1, min_risk: 'high' } };
    }
    if (sk.aoe_radius > 0) {
      return { enabled: true, condition: 'aoe_enemies_ge', target: 'max_aoe_enemies', skillId: sk.id, params: { min_hits: 2 } };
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
    const isTeamAura = sk.id === 'sk_420_4' || sk.id === 'sk_409_2' || sk.id === 'sk_405_3' || sk.id === 'sk_413_2' || sk.id === 'sk_416_4';
    if (isTeamAura) return 0; // Prioritize team-wide rally / aura buffs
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
  const costs = [`${sk.ap ?? 1} AP`];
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

/** v2: Naked-only 6-stat Special AP orbs (Scheme 1: a>=85, a+0.8b>=166, a+0.8b+0.7c>=224 & c>=60). */
export function computeSpecialApStats(nakedStats) {
  if (!nakedStats) return [];
  const sorted = STAT_KEYS
    .map(k => ({ k, v: Math.max(0, Number(nakedStats[k]) || 0) }))
    .sort((x, y) => y.v - x.v);
  const [a, b, c] = sorted;
  const orbs = [];
  if (a && a.v >= 85) {
    orbs.push(a.k);
    if (b && a.v + 0.8 * b.v >= 166) {
      orbs.push(b.k);
      if (c && c.v >= 60 && a.v + 0.8 * b.v + 0.7 * c.v >= 224) {
        orbs.push(c.k);
      }
    }
  }
  return orbs;
}

/** v2: Innate Poise Bar max (50 + top1 * 1.1 + top2 * 0.6 over {CON, STR, MAG}; applies to all units incl. summons). */
export function computeInnatePoiseMax(effStats) {
  const s = effStats || {};
  const vals = [Number(s.CON) || 0, Number(s.STR) || 0, Number(s.MAG) || 0].sort((a, b) => b - a);
  return Math.max(10, Math.round(50 + vals[0] * 1.1 + vals[1] * 0.6));
}

/** v2: Unified 0.7 / 0.3 dual-core apply_power for Soft CC, Curses, Hard CC, Displacement, Buffs, Dispel, Purify. */
export function computeApplyPower(effStats, track = 'magic', useConApply = false) {
  const s = effStats || {};
  if (track === 'physical' || track === 'phys') {
    const a = useConApply ? Math.max(Number(s.STR) || 0, Number(s.CON) || 0) : (Number(s.STR) || 0);
    const b = Number(s.PER) || 0;
    return Math.max(a, b) * 0.7 + Math.min(a, b) * 0.3;
  }
  const a = Number(s.MAG) || 0;
  const b = Number(s.CHA) || 0;
  return Math.max(a, b) * 0.7 + Math.min(a, b) * 0.3;
}

/** v2: Unified top-2-of-3 average resist_power for Soft CC, Curses, Hard CC, Displacement. */
export function computeResistPower(effStats, track = 'magic') {
  const s = effStats || {};
  const vals = (track === 'physical' || track === 'phys')
    ? [Number(s.CON) || 0, Number(s.STR) || 0, Number(s.PER) || 0]
    : [Number(s.CON) || 0, Number(s.MAG) || 0, Number(s.CHA) || 0];
  vals.sort((a, b) => b - a);
  return (vals[0] + vals[1]) * 0.5;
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
  const max_poise = computeInnatePoiseMax(s);
  const ctb_speed = Math.round(100 + s.AGI * 3.0 + s.PER * 1.5);
  const crit_rate = Number(Math.max(1.0, Math.min(85.0, 4.0 + s.PER * 0.48 + s.AGI * 0.08)).toFixed(1));
  const phys_crit_dmg = Number(Math.max(110.0, 140.0 + s.STR * 1.2 + s.PER * 1.2).toFixed(1));
  const mag_crit_dmg = Number(Math.max(110.0, 140.0 + s.MAG * 1.2 + s.PER * 1.2).toFixed(1));
  const status_res = Number(Math.min(95.0, eco * 0.50 + ech * 0.44).toFixed(1));
  const heal_shield_pct = Number((100.0 + s.CHA * 4.5).toFixed(1));

  const block_pct = Number(Math.min(73.5, est * 0.70).toFixed(1));
  const dodge_pct = Number(Math.max(0.0, Math.min(70.0, eag * 0.45)).toFixed(1));
  const toughness_pct = Number(Math.min(55.7, eco * 0.53).toFixed(1));
  const accuracy_pct = Number((epe * 0.55).toFixed(1));
  const phys_pen_pct = 0;
  const mag_pen_pct = 0;
  const heal_sustain_pct = 0;
  const leadership_ally_dmg_pct = Number(Math.min(44.1, ech * 0.42).toFixed(1));
  const move_points = s.AGI >= 85 ? 9 : (s.AGI >= 55 ? 8 : (s.AGI >= 30 ? 7 : 6));

  return {
    phys_atk, mag_atk, phys_def, mag_def, max_hp, max_poise, ctb_speed,
    crit_rate, phys_crit_dmg, mag_crit_dmg, status_res, heal_shield_pct,
    block_pct, dodge_pct, toughness_pct, accuracy_pct, phys_pen_pct, mag_pen_pct, heal_sustain_pct, leadership_ally_dmg_pct,
    move_points,
  };
}

export const WEAPON_PASSIVES = {
  greatsword: { name: '戰鬥狂熱', desc: '近戰直接傷害回復本次傷害 8% 生命（受重傷與久戰疲勞約束）；連續對同一目標造成傷害可疊加 2 層狂熱破甲（每層 +12% 物穿，最高 24%；切換目標立即重置）。' },
  shield_sword: { name: '持盾守勢', desc: '基礎格擋率 +8%，格擋成功時回復自身 3% 失去生命（保底 +1）。' },
  polearm: { name: '長柄刺擊', desc: '普攻與武器戰技近戰射程 +1（共 2 格），隔格攻擊不觸發近身反擊。' },
  dagger: { name: '背刺穿隙', desc: '側背攻擊（1.3×）自動升級為正背（1.5×）；物理攻擊依目標有效物防越低傷害越高：額外增傷 45% × (100 / (100 + 目標有效物防))²（專剋法袍與破甲目標）。' },
  bow: { name: '強弓勁弩', desc: '全距離物理攻擊無視目標固定物防（10 + 0.30 × 感知；精準壓制刺客、法師與戰士，打重甲有用但不越界）。' },
  staff: { name: '魔導共鳴', desc: '普攻為魔法傷害（不可物理格擋），普攻 CTB 後搖減半（+120 ➔ +60）。' },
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

export function meetsSkillReq(stats, sk, inheritedSkillId = null) {
  const isInherited = Boolean(inheritedSkillId && sk && sk.id === inheritedSkillId);
  if (sk.reqStats && typeof sk.reqStats === 'object') {
    const entries = Object.entries(sk.reqStats);
    if (entries.length === 0) return true;
    const codeNum = Number(sk.code || 0);
    if (entries.length === 1 || (codeNum >= 401 && codeNum <= 406)) {
      const [k, v] = entries[0];
      const rawReq = Number(v) || 0;
      const effReq = isInherited ? Math.max(1, rawReq - 25) : rawReq;
      return (stats[k] || 0) >= effReq;
    }
    if (isInherited) {
      const sumReq = entries.reduce((acc, [, v]) => acc + (Number(v) || 0), 0);
      const isDualUlt = codeNum >= 407 && codeNum <= 421 && (String(sk.id || '').endsWith('_4') || sumReq >= 140);
      const rawThreshold = Number(sk.reqSum) || (isDualUlt ? Math.max(155, sumReq) : sumReq);
      const effThreshold = Math.max(10, rawThreshold - 30);
      const curSum = entries.reduce((acc, [k]) => acc + (stats[k] || 0), 0);
      return curSum >= effThreshold;
    }
    return entries.every(([k, v]) => (stats[k] || 0) >= v);
  }
  const rawVal = sk.reqVal || 0;
  return !sk.reqStat || (stats[sk.reqStat] || 0) >= (isInherited ? Math.max(1, rawVal - 25) : rawVal);
}

export function getAvailableWeaponSkills(stats, weaponType, inheritedSkillId = null) {
  const wt = weaponType || 'greatsword';
  return SKILL_LIBRARY
    .filter(sk => isSkillUsableWithWeapon(sk, wt) && (sk.id === inheritedSkillId || meetsSkillReq(stats, sk, inheritedSkillId)))
    .map(sk => {
      const copy = { ...sk };
      if (inheritedSkillId && copy.id === inheritedSkillId) copy._isInherited = true;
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
    const w = primary.includes(k) ? 1.45 + Math.random() * 0.50 : 0.70 + Math.random() * 0.45;
    weights[k] = w;
    wSum += w;
  }

  // Per-hero independent 6-stat individual caps (sum ≈ totalPotentialCap * 1.12 > available free points + 145)
  const statCaps = {};
  const targetCapSum = Math.min(540, Math.round(totalPotentialCap * 1.12));
  let capSum = 0;
  for (const k of STAT_KEYS) {
    const raw = Math.round((targetCapSum * weights[k]) / wSum);
    statCaps[k] = Math.min(100, Math.max(30, raw));
    capSum += statCaps[k];
  }
  while (capSum !== targetCapSum) {
    const cands = STAT_KEYS.filter(k => (capSum < targetCapSum ? statCaps[k] < 100 : statCaps[k] > 30));
    if (cands.length === 0) break;
    cands.sort((a, b) => (capSum < targetCapSum ? weights[b] - weights[a] : weights[a] - weights[b]));
    statCaps[cands[0]] += (capSum < targetCapSum ? 1 : -1);
    capSum += (capSum < targetCapSum ? 1 : -1);
  }
  const autoStatCap = { ...statCaps };

  const baseStats = {};
  let baseSum = 0;
  const TARGET_BASE_SUM = 145;
  for (const k of STAT_KEYS) {
    const floorVal = k === 'CON' ? 16 : 12;
    const val = Math.max(floorVal, Math.round((TARGET_BASE_SUM * weights[k]) / wSum));
    baseStats[k] = Math.min(statCaps[k], val);
    baseSum += baseStats[k];
  }
  while (baseSum !== TARGET_BASE_SUM) {
    const candidates = STAT_KEYS.filter(k => {
      const floorVal = k === 'CON' ? 16 : 12;
      return baseSum < TARGET_BASE_SUM ? baseStats[k] < Math.min(80, statCaps[k]) : baseStats[k] > floorVal;
    });
    if (candidates.length === 0) break;
    candidates.sort((a, b) => (baseSum < TARGET_BASE_SUM ? weights[b] - weights[a] : weights[a] - weights[b]));
    const pickKey = candidates[0];
    baseStats[pickKey] += (baseSum < TARGET_BASE_SUM ? 1 : -1);
    baseSum += (baseSum < TARGET_BASE_SUM ? 1 : -1);
  }
  for (const k of STAT_KEYS) {
    if (baseStats[k] > statCaps[k]) statCaps[k] = Math.min(100, baseStats[k] + 5);
    autoStatCap[k] = statCaps[k];
  }

  // v2: 50-personality 5-color draw with stat_cap_boost mutex lock
  const normalPool = PERSONALITIES.filter(p => !p.rare);
  const goldPool = PERSONALITIES.filter(p => p.rare);
  const pickedPers = [];
  const usedMutex = new Set();
  const tryAddPers = (raw) => {
    if (!raw) return false;
    if (raw.mutexGroup && usedMutex.has(raw.mutexGroup)) return false;
    if (pickedPers.some(p => p.id === raw.id)) return false;
    const inst = raw.isCapBoost
      ? instantiateCapBoostPersonality(raw, STAT_KEYS[Math.floor(Math.random() * STAT_KEYS.length)])
      : { ...raw };
    if (inst.mutexGroup) usedMutex.add(inst.mutexGroup);
    pickedPers.push(inst);
    return true;
  };
  if (Math.random() < 0.035 && goldPool.length > 0) {
    tryAddPers(goldPool[Math.floor(Math.random() * goldPool.length)]);
  }
  const pCount = pickedPers.length > 0 ? 1 : (Math.random() < 0.55 ? 2 : 1);
  const shuffledP = [...normalPool].sort(() => Math.random() - 0.5);
  let added = 0;
  for (const cand of shuffledP) {
    if (added >= pCount) break;
    if (tryAddPers(cand)) added++;
  }

  // Apply stat_cap_boost template (+3 / +5 / +10, no penalty to lowest stat)
  const capBoost = pickedPers.find(p => p.mutexGroup === 'stat_cap_boost' && p.targetStat && p.capBonus);
  if (capBoost) {
    const tk = capBoost.targetStat;
    statCaps[tk] = Math.min(100 + capBoost.capBonus, (statCaps[tk] || 100) + capBoost.capBonus);
    autoStatCap[tk] = statCaps[tk];
  }
  // Apply red【嚴重偏科】: highest real naked stat +7 (cap 100), lowest -7 (floor 1), can coexist with stat_cap_boost
  if (pickedPers.some(p => p.id === 'extreme_skew')) {
    const sortedBase = [...STAT_KEYS].sort((a, b) => baseStats[b] - baseStats[a]);
    const hiKey = sortedBase[0];
    const loKey = sortedBase[sortedBase.length - 1];
    const delta = Math.max(0, Math.min(7, 100 - baseStats[hiKey], baseStats[loKey] - 1));
    baseStats[hiKey] += delta;
    baseStats[loKey] -= delta;
    if (baseStats[hiKey] > statCaps[hiKey]) {
      statCaps[hiKey] = Math.min(capBoost && capBoost.targetStat === hiKey ? 100 + capBoost.capBonus : 100, baseStats[hiKey]);
      autoStatCap[hiKey] = statCaps[hiKey];
    }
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
    statCaps,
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
    maxPoise: derived.max_poise,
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

/** Recompute derived stats (equipped gear, zero armor AGI penalty) and sync paper-doll & weapon skills. */
export function refreshHeroStats(h, syncSkills = false) {
  const naked = {};
  const effective = {};
  for (const k of STAT_KEYS) {
    const nakedCap = Math.max(100, h.statCaps?.[k] || h.autoStatCap?.[k] || 100);
    naked[k] = Math.min(nakedCap, (h.baseStats[k] || 0) + (h.evStats?.[k] || 0));
    effective[k] = naked[k];
  }

  const eqMap = h.equipment || {};
  const extraDerived = {};
  for (const eq of Object.values(eqMap)) {
    if (!eq) continue;
    if (eq.baseStat) {
      effective[eq.baseStat.key] = Math.min(150, (effective[eq.baseStat.key] || 0) + eq.baseStat.val);
    }
    if (eq.secondaryBaseStat) {
      effective[eq.secondaryBaseStat.key] = Math.min(150, (effective[eq.secondaryBaseStat.key] || 0) + eq.secondaryBaseStat.val);
    }
    if (eq.agiPenalty) {
      effective.AGI = Math.max(1, (effective.AGI || 0) + eq.agiPenalty);
    }
    for (const [dk, dv] of Object.entries(eq.derivedBonuses || {})) {
      extraDerived[dk] = (extraDerived[dk] || 0) + dv;
    }
  }
  if (h._sixthManActive) {
    for (const k of STAT_KEYS) {
      effective[k] = Math.min(150, Math.round((effective[k] || 0) * 1.05));
    }
  }

  const prevMax = h.derived?.max_hp || 200;
  h.derivedBase = computeCombatStats(naked);
  h.effectiveStats = effective;
  const computed = computeCombatStats(effective);
  for (const [dk, dv] of Object.entries(extraDerived)) {
    const base = typeof computed[dk] === 'number' ? computed[dk] : 0;
    const isPct = dk.includes('pct') || dk === 'crit_rate' || dk === 'crit_dmg' || dk === 'universal_crit_dmg' || dk === 'status_res';
    computed[dk] = isPct ? Number((base + dv).toFixed(1)) : Math.round(base + dv);
  }
  // Apply armor-exclusive % derived multipliers (皮甲★物攻% / 布甲★魔攻% / 鎧甲★物防%)
  if (computed.phys_atk_pct > 0) computed.phys_atk = Math.round(computed.phys_atk * (1 + computed.phys_atk_pct / 100));
  if (computed.mag_atk_pct > 0) computed.mag_atk = Math.round(computed.mag_atk * (1 + computed.mag_atk_pct / 100));
  if (computed.phys_def_pct > 0) computed.phys_def = Math.round(computed.phys_def * (1 + computed.phys_def_pct / 100));
  const activeWeaponType = eqMap.weapon?.weaponType || h.appearance?.weaponType || 'greatsword';
  if (activeWeaponType === 'shield_sword') {
    computed.block_pct = Number(Math.min(80.0, (computed.block_pct || 0) + 8.0).toFixed(1));
  }
  const hasPers = (name) => (h.personalities || []).some(p => (typeof p === 'string' ? p : p?.name) === name);
  if (hasPers('步履沉重')) computed.move_points = Math.max(2, (computed.move_points || 6) - 2);
  delete computed.mp_regen;
  delete computed.max_mp;
  h.derived = computed;
  h.specialApStats = computeSpecialApStats(naked);
  const deltaHp = Math.max(0, h.derived.max_hp - prevMax);
  h.maxHp = h.derived.max_hp;
  h.maxPoise = h.derived.max_poise;
  h.hp = Math.min(h.maxHp, (h.hp || h.maxHp) + deltaHp);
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
/** Canonical 28-floor (7 Areas x 4 Floors) naked-stat hard cap: Area 1 = 165/180/192/204 -> Area 7 = 346/352/358/365 */
const FLOOR_NAKED_CAPS = [
  165, 180, 192, 204, // 第 1 區：+20 / +15 / +12 / +12
  212, 220, 228, 236, // 第 2 區：+8／層
  244, 252, 260, 268, // 第 3 區：+8／層（跨過 250 第 2 核心天賦）
  274, 280, 286, 292, // 第 4 區：+6／層
  298, 304, 310, 316, // 第 5 區：+6／層
  322, 328, 334, 340, // 第 6 區：+6／層（跨過 330 第 3 核心天賦）
  346, 352, 358, 365, // 第 7 區：+6／層，終局對齊 365
];

export function getFloorNakedCap(area = 1, floor = 1) {
  const idx = Math.max(0, Math.min(27, (area - 1) * 4 + (floor - 1)));
  return FLOOR_NAKED_CAPS[idx];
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
  const maxSingleCap = (k) => Math.max(100, h.autoStatCap?.[k] || 100);
  const autoRoom = k => Math.min(h.autoStatCap[k] - h.baseStats[k], maxSingleCap(k) - (h.baseStats[k] + (h.evStats[k] || 0)));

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

export function syncHeroGuildFreePoints(h, guildFreePtsTotal = 0, maxNakedSum = 365) {
  if (!h) return 0;
  if (!h.evStats) h.evStats = { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 };
  if (typeof h.evUnspent !== 'number') h.evUnspent = 0;
  const baseSum = STAT_KEYS.reduce((s, k) => s + (h.baseStats?.[k] || 0), 0);
  const ownedFree = STAT_KEYS.reduce((s, k) => s + (h.evStats?.[k] || 0), 0) + h.evUnspent;
  const capSum = Math.min(h.totalPotentialCap || 365, maxNakedSum || 365);
  const maxFreeRoom = Math.max(0, capSum - baseSum);
  const targetFree = Math.min(Math.max(0, Math.round(guildFreePtsTotal || 0)), maxFreeRoom);
  if (ownedFree < targetFree) {
    const delta = targetFree - ownedFree;
    h.evUnspent += delta;
    return delta;
  }
  return 0;
}

export function allocateEvPoint(h, statKey, maxNakedSum = 365) {
  if (!h || (h.evUnspent || 0) <= 0) return false;
  if (!h.evStats) h.evStats = { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 };
  const curEv = h.evStats[statKey] || 0;
  const curTotal = (h.baseStats?.[statKey] || 0) + curEv;
  const singleCap = h.statCaps?.[statKey] ?? Math.min(100, h.autoStatCap?.[statKey] || 100);
  const curNakedSum = STAT_KEYS.reduce((s, k) => s + (h.baseStats?.[k] || 0) + (h.evStats?.[k] || 0), 0);
  const sumCap = Math.min(h.totalPotentialCap || 365, maxNakedSum || 365);
  if (curTotal >= singleCap || curNakedSum >= sumCap) return false;
  h.evStats[statKey] = curEv + 1;
  h.evUnspent--;
  refreshHeroStats(h);
  return true;
}

export function autoAllocateFreePoints(h, maxNakedSum = 365) {
  if (!h || (h.evUnspent || 0) <= 0) return 0;
  const wt = h.equipment?.weapon?.weaponType || h.appearance?.weaponType || 'greatsword';
  const bm = h.behaviorMode || 'vanguard';
  let priority;
  if (bm === 'support') priority = ['CHA', 'CON', 'MAG', 'PER', 'AGI', 'STR'];
  else if (wt === 'shield_sword') priority = ['CON', 'CHA', 'STR', 'PER', 'MAG', 'AGI'];
  else if (wt === 'greatsword') priority = ['STR', 'CON', 'AGI', 'MAG', 'PER', 'CHA'];
  else if (wt === 'polearm') priority = ['STR', 'CON', 'PER', 'AGI', 'CHA', 'MAG'];
  else if (wt === 'dagger') priority = ['AGI', 'PER', 'STR', 'CON', 'CHA', 'MAG'];
  else if (wt === 'bow') priority = ['PER', 'AGI', 'STR', 'CON', 'CHA', 'MAG'];
  else if (wt === 'staff') priority = ['MAG', 'CON', 'PER', 'CHA', 'AGI', 'STR'];
  else priority = ['STR', 'CON', 'AGI', 'PER', 'MAG', 'CHA'];

  // Distribute in 60% primary / 40% secondary ratio for balanced build progression
  let spent = 0;
  while ((h.evUnspent || 0) > 0) {
    const k = spent % 5 < 3 ? priority[0] : (spent % 5 === 3 ? priority[1] : priority[2]);
    if (allocateEvPoint(h, k, maxNakedSum)) {
      spent++;
      continue;
    }
    let placed = false;
    for (const pk of priority) {
      if (allocateEvPoint(h, pk, maxNakedSum)) { spent++; placed = true; break; }
    }
    if (!placed) break;
  }
  return spent;
}

// =========================================================================
// 2+1 Monster Variant System (24 Common Role Variants + Floor 2 Signature)
// =========================================================================
export const MONSTER_COMMON_VARIANTS = {
  tank: [
    { id: 'var_heavy_bastion', name: '重裝壁壘型', statMods: { CON: 1.15 }, derivedMods: { block_pct: 8 }, bm: 'hold_line' },
    { id: 'var_counter_ram', name: '反衝破陣型', statMods: { STR: 1.15 }, bm: 'vanguard', effect: 'col_dmg_25' },
    { id: 'var_thorn_shell', name: '荊棘反刺型', statMods: { CON: 1.10, STR: 1.10 }, bm: 'hold_line', effect: 'thorn_12' },
    { id: 'var_aegis_guard', name: '魔盾護衛型', statMods: { CON: 1.10, CHA: 1.15 }, bm: 'hold_line', effect: 'open_aegis_15' },
  ],
  warrior: [
    { id: 'var_berserk_rend', name: '狂暴撕裂型', statMods: { STR: 1.15 }, bm: 'vanguard', effect: 'low_hp_dmg_15' },
    { id: 'var_swift_intercept', name: '疾行截殺型', statMods: { AGI: 1.15 }, bm: 'flank' },
    { id: 'var_armor_breaker', name: '破甲猛擊型', statMods: { STR: 1.10, PER: 1.10 }, bm: 'vanguard', effect: 'basic_pen_15' },
    { id: 'var_blood_sustain', name: '嗜血續戰型', statMods: { STR: 1.10, CON: 1.10 }, bm: 'vanguard', effect: 'melee_leech_12' },
  ],
  assassin: [
    { id: 'var_shadow_step', name: '影襲疾行型', statMods: { AGI: 1.15, PER: 1.10 }, bm: 'flank', effect: 'flank_crit_12' },
    { id: 'var_venom_blade', name: '淬毒耗殺型', statMods: { AGI: 1.10, CON: 1.10 }, bm: 'kite', effect: 'basic_poison' },
    { id: 'var_reaper', name: '殘血收割型', statMods: { AGI: 1.10, STR: 1.10 }, bm: 'flank', effect: 'exec_40_20' },
    { id: 'var_mirage_dodge', name: '幻步閃避型', statMods: { AGI: 1.15 }, derivedMods: { dodge_pct: 10 }, bm: 'kite', effect: 'dodge_pull_60' },
  ],
  ranged: [
    { id: 'var_hawkeye', name: '鷹眼狙擊型', statMods: { PER: 1.15 }, bm: 'snipe', effect: 'long_pen_15' },
    { id: 'var_skirmish_kite', name: '游擊風箏型', statMods: { AGI: 1.15 }, derivedMods: { dodge_pct: 8 }, bm: 'kite' },
    { id: 'var_suppress_shot', name: '壓制牽制型', statMods: { PER: 1.10, STR: 1.10 }, bm: 'snipe', effect: 'ranged_stagger_40' },
    { id: 'var_high_sentry', name: '高台哨兵型', statMods: { PER: 1.10, CON: 1.10 }, bm: 'snipe', effect: 'high_bonus_10' },
  ],
  mage: [
    { id: 'var_arcane_overload', name: '秘法超載型', statMods: { MAG: 1.15 }, derivedMods: { phys_def_mult: 0.90 }, bm: 'snipe', effect: 'spell_dmg_12' },
    { id: 'var_sage_scholar', name: '賢者博學型', statMods: { MAG: 1.10, CHA: 1.15 }, bm: 'kite', effect: 'cast_steady' },
    { id: 'var_mana_ward', name: '魔抗護體型', statMods: { MAG: 1.10, CON: 1.10 }, derivedMods: { mag_def_mult: 1.20 }, bm: 'kite', effect: 'open_shield_12' },
    { id: 'var_quick_cast', name: '迅詠連發型', statMods: { MAG: 1.10, AGI: 1.15 }, bm: 'snipe', effect: 'fast_spell_15' },
  ],
  support: [
    { id: 'var_holy_ward', name: '聖護賢者型', statMods: { CHA: 1.15 }, bm: 'support', effect: 'overheal_shield' },
    { id: 'var_disrupt_tact', name: '干擾策士型', statMods: { CHA: 1.10, AGI: 1.10 }, bm: 'kite', effect: 'basic_debuff' },
    { id: 'var_war_drum', name: '戰鼓激勵型', statMods: { CHA: 1.15, CON: 1.10 }, bm: 'support', effect: 'end_pull_40' },
    { id: 'var_swift_cleanse', name: '靈活淨化型', statMods: { CHA: 1.10, MAG: 1.10 }, bm: 'support', effect: 'aid_cleanse' },
  ],
};

export const MONSTER_SIGNATURE_VARIANTS = {
  bar_dog: { id: 'sig_bar_dog', name: '烈酒噴吐型', statMods: { STR: 1.10, CON: 1.10 }, effect: 'sig_alcohol_vuln' },
  blood_chihuahua: { id: 'sig_chihuahua', name: '神經質狂顫型', statMods: { AGI: 1.12 }, derivedMods: { dodge_pct: 8 }, effect: 'sig_hit_pull_40' },
  longtail_dog: { id: 'sig_longtail', name: '哨戒警犬型', statMods: { PER: 1.10, CON: 1.10 }, effect: 'sig_auto_guard' },
  glass_cat: { id: 'sig_glass_cat', name: '碎鏡反光型', statMods: { MAG: 1.12 }, effect: 'sig_mirror_burst' },
  human_cat_wulala: { id: 'sig_wulala', name: '尖叫回音型', statMods: { CHA: 1.12 }, effect: 'sig_scream_stagger' },
  construction_axolotl: { id: 'sig_axolotl', name: '安全帽護頭型', statMods: { CON: 1.12 }, derivedMods: { block_pct: 10 }, effect: 'sig_crit_halve' },
  gojo_dog: { id: 'sig_gojo_dog', name: '犬籠領域型', statMods: { MAG: 1.12, AGI: 1.08 }, effect: 'sig_domain_curse' },
  orange_tiger_dragon: { id: 'sig_tiger_dragon', name: '橘色霸體型', statMods: { STR: 1.12, CON: 1.08 }, effect: 'sig_charge_steady' },
  v1_knight_boar: { id: 'sig_v1_boar', name: '鐵蹄踐踏型', statMods: { STR: 1.10, CON: 1.10 }, effect: 'sig_move_kb' },
  v1_mage_cat: { id: 'sig_v1_mage', name: '炸毛靜電型', statMods: { MAG: 1.12 }, effect: 'sig_static_frost' },
  v1_rogue_cat_girl: { id: 'sig_v1_rogue', name: '暗爪割喉型', statMods: { AGI: 1.12 }, effect: 'sig_flank_grievous' },
};

function inferMonsterRole(monsterId, bm, stats) {
  if (bm === 'hold_line' || monsterId.includes('axolotl') || monsterId.includes('knight_boar')) return 'tank';
  if (bm === 'flank' || monsterId.includes('chihuahua') || monsterId.includes('rogue') || monsterId.includes('scissor')) return 'assassin';
  if (bm === 'support' || monsterId.includes('wulala') || monsterId.includes('diva')) return 'support';
  if ((stats?.MAG || 0) >= 32 || monsterId.includes('mage') || monsterId.includes('glass_cat') || monsterId.includes('gojo')) return 'mage';
  if (bm === 'snipe') return 'ranged';
  return 'warrior';
}

export function rollAndApplyMonsterVariant(baseStats, monsterId, behaviorMode = 'vanguard', floor = 1, isBoss = false) {
  const stats = { ...baseStats };
  let variant = null;
  let bm = behaviorMode;
  if (!isBoss) {
    const role = inferMonsterRole(monsterId, behaviorMode, stats);
    const commonPool = MONSTER_COMMON_VARIANTS[role] || MONSTER_COMMON_VARIANTS.warrior;
    const sig = floor >= 2 ? MONSTER_SIGNATURE_VARIANTS[monsterId] : null;
    const r = Math.random();
    if (floor >= 2) {
      if (sig && r < 0.25) variant = sig;
      else if (r < 0.75) variant = commonPool[Math.floor(Math.random() * commonPool.length)];
    } else {
      if (r < 0.60) variant = commonPool[Math.floor(Math.random() * commonPool.length)];
    }
  }
  if (variant?.statMods) {
    for (const [k, mult] of Object.entries(variant.statMods)) {
      if (typeof stats[k] === 'number') stats[k] = Math.min(100, Math.round(stats[k] * mult));
    }
  }
  const derived = computeCombatStats(stats);
  if (variant?.derivedMods) {
    if (variant.derivedMods.block_pct) derived.block_pct = Number(Math.min(80, (derived.block_pct || 0) + variant.derivedMods.block_pct).toFixed(1));
    if (variant.derivedMods.dodge_pct) derived.dodge_pct = Number(Math.min(75, (derived.dodge_pct || 0) + variant.derivedMods.dodge_pct).toFixed(1));
    if (variant.derivedMods.phys_def_mult) derived.phys_def = Math.round((derived.phys_def || 0) * variant.derivedMods.phys_def_mult);
    if (variant.derivedMods.mag_def_mult) derived.mag_def = Math.round((derived.mag_def || 0) * variant.derivedMods.mag_def_mult);
  }
  if (variant?.bm) bm = variant.bm;
  return { variant, stats, derived, behaviorMode: bm };
}
