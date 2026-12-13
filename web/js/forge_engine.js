/**
 * Gate Tactics Arena — Arcane Forge & 5-Slot Equipment Engine (0-Token)
 * Follows docs/formulas/04: 6 Weapon Types, 3 Armor Classes (slot-based AGI penalty),
 * T1-T5 forging tiers, 1 Base Stat + up to 2 Derived + up to 1 Special Affix (20 full pool).
 */

export const EQUIP_SLOTS = [
  { id: 'weapon', label: '⚔️ 武器' },
  { id: 'armor', label: '🛡️ 護甲' },
  { id: 'helmet', label: '🪖 頭盔' },
  { id: 'boots', label: '👢 鞋履' },
  { id: 'accessory', label: '💍 飾品' },
];

export const WEAPON_TYPES = [
  { id: 'greatsword', label: '重劍／巨斧', desc: '純力／高爆發近戰劈斬' },
  { id: 'shield_sword', label: '單手劍盾', desc: '穩健前排格擋與盾擊' },
  { id: 'polearm', label: '長槍／戰戟', desc: '射程 2 格的近戰穿刺與壓制' },
  { id: 'dagger', label: '雙匕首', desc: '高敏淬毒與側翼背刺' },
  { id: 'bow', label: '戰弓／重弩', desc: '超遠程狙擊與曲射壓制' },
  { id: 'staff', label: '魔導法杖', desc: '元素法術與聖光治療' },
];

export const ARMOR_CLASSES = [
  { id: 'plate', label: '重鎧', agiPenalty: { armor: 0, helmet: 0, boots: 0 } },
  { id: 'leather', label: '皮甲', agiPenalty: { armor: 0, helmet: 0, boots: 0 } },
  { id: 'robe', label: '法袍', agiPenalty: { armor: 0, helmet: 0, boots: 0 } },
];

export const FORGE_TIERS = [
  { tier: 1, name: 'T1 粗製凡品', quality: '粗製凡品', cost: 25, reqRepLv: 1, reqNakedSum: 0, baseRange: [0, 2], derivedCount: 1, weakChance: 0.15, strongChance: 0.00, color: '#a8b5a6' },
  { tier: 2, name: 'T2 精鍛良兵', quality: '精鍛良兵', cost: 70, reqRepLv: 2, reqNakedSum: 155, baseRange: [1, 3], derivedCount: 2, weakChance: 0.25, strongChance: 0.05, color: '#7cc97e' },
  { tier: 3, name: 'T3 百鍊名器', quality: '百鍊名器', cost: 180, reqRepLv: 3, reqNakedSum: 180, baseRange: [3, 5], derivedCount: 2, weakChance: 0.30, strongChance: 0.15, color: '#6bc4ff' },
  { tier: 4, name: 'T4 秘銀珍品', quality: '秘銀珍品', cost: 450, reqRepLv: 4, reqNakedSum: 210, baseRange: [5, 7], derivedCount: 2, weakChance: 0.35, strongChance: 0.25, color: '#c78aff' },
  { tier: 5, name: 'T5 無雙寶具', quality: '無雙寶具', cost: 1000, reqRepLv: 5, reqNakedSum: 245, baseRange: [6, 8], derivedCount: 2, weakChance: 0.35, strongChance: 0.35, color: '#ff9c6e' },
  { tier: 6, name: 'T6 傳世聖兵', quality: '傳世聖兵', cost: 2200, reqRepLv: 6, reqNakedSum: 280, baseRange: [8, 10], derivedCount: 2, weakChance: 0.30, strongChance: 0.50, color: '#ff6b6b' },
  { tier: 7, name: 'T7 絕世神兵', quality: '絕世神兵', cost: 4500, reqRepLv: 7, reqNakedSum: 320, baseRange: [10, 12], derivedCount: 2, weakChance: 0.25, strongChance: 0.65, color: '#ffd65a' },
];

export function getEquipReqNakedSum(eq) {
  if (!eq || eq.isStarter || (eq.tier || 0) <= 1) return 0;
  const tCfg = FORGE_TIERS.find(t => t.tier === eq.tier);
  return tCfg ? (tCfg.reqNakedSum || 0) : 0;
}

export const SPECIAL_AFFIXES = [
  // Weapon (2 strong + 2 weak — 100% aligned with docs/formulas/04)
  { id: 'aff_tempo_breaker', name: '勢大力沉', slot: 'weapon', tier: 'strong', reqStat: 'STR', reqVal: 60, weapons: ['greatsword', 'polearm'], desc: '命中蓄力／詠唱中敵人時施加【氣機受挫】（跑條速度 -25%）。' },
  { id: 'aff_eagle_pierce', name: '鷹眼貫空', slot: 'weapon', tier: 'strong', reqStat: 'PER', reqVal: 60, weapons: ['bow'], desc: '直射投射物越過 +1 高台；高打低或距離 ≥ 6 時無視 20% 物防。' },
  { id: 'aff_shadow_break', name: '破影一擊', slot: 'weapon', tier: 'weak', reqStat: 'AGI', reqVal: 45, weapons: ['dagger', 'bow', 'greatsword'], desc: '潛行或繞背首擊額外造成【失衡】（CTB +100）。' },
  { id: 'aff_toxic_crit', name: '毒蝕追擊', slot: 'weapon', tier: 'weak', reqStat: 'AGI', reqVal: 45, weapons: ['dagger', 'polearm', 'shield_sword', 'greatsword'], desc: '攻擊中毒目標時暴擊率 +25% 且不消耗毒層數。' },
  // Armor (2 strong + 2 weak — 100% aligned with docs/formulas/04)
  { id: 'aff_ready_for_battle', name: '整裝待戰', slot: 'armor', tier: 'strong', reqStat: 'CON', reqVal: 60, desc: '有效物防 ≥ 150 時，主動【堅守】0 AP，輪次正常結束自動免費進入【堅守】。' },
  { id: 'aff_stance_aegis', name: '磐石護勢', slot: 'armor', tier: 'strong', reqStat: 'CON', reqVal: 60, desc: '持有任一【態勢】時，免疫下一次【破勢】之拆勢效果（冷卻 4 輪）。' },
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
  { id: 'aff_steady_focus', name: '處變不驚', slot: 'accessory', tier: 'strong', reqStat: 'MAG', reqVal: 60, desc: '詠唱受擊退條減半，被打斷時返還 100% MP。' },
  { id: 'aff_field_med', name: '戰場慈悲', slot: 'accessory', tier: 'weak', reqStat: 'CHA', reqVal: 45, desc: '治療溢出量轉為等額護盾（上限 30% HP）。' },
  { id: 'aff_stance_extend', name: '久勢不墜', slot: 'accessory', tier: 'weak', reqStat: 'CON', reqVal: 45, desc: '回合制【態勢】持續時間 +1 輪。' },
];

const DERIVED_POOL = [
  { key: 'phys_atk', label: '物攻', scale: [3, 7], weight: 1.0 },
  { key: 'mag_atk', label: '魔攻', scale: [3, 7], weight: 1.0 },
  { key: 'phys_def', label: '物防', scale: [3, 6], weight: 1.0 },
  { key: 'mag_def', label: '魔防', scale: [3, 6], weight: 1.0 },
  { key: 'crit_rate', label: '暴擊%', scale: [1.5, 3.0], weight: 1.0 },
  { key: 'dodge_pct', label: '閃避%', scale: [1.5, 2.8], weight: 1.0 },
  { key: 'ctb_speed', label: '速度', scale: [3, 7], weight: 1.0 },
  { key: 'phys_pen_pct', label: '★物穿%', scale: [1.0, 2.0], weight: 0.35, rare: true, slots: ['weapon', 'accessory'] },
  { key: 'mag_pen_pct', label: '★法穿%', scale: [1.0, 2.0], weight: 0.35, rare: true, slots: ['weapon', 'accessory'] },
  { key: 'heal_sustain_pct', label: '★續療%', scale: [2.0, 3.5], weight: 0.35, rare: true, slots: ['weapon', 'accessory'] },
];

const WEAPON_STAT_POOLS = {
  greatsword: ['STR', 'CON', 'AGI'],
  shield_sword: ['CON', 'STR', 'CHA'],
  polearm: ['STR', 'AGI', 'CON'],
  dagger: ['AGI', 'STR', 'PER'],
  bow: ['PER', 'AGI', 'STR'],
  staff: ['MAG', 'CHA', 'PER'],
};

const ARMOR_STAT_POOLS = {
  plate: ['CON', 'STR', 'CHA'],
  leather: ['AGI', 'PER', 'STR', 'CON'],
  robe: ['MAG', 'CHA', 'PER', 'CON'],
};

const ARMOR_DERIVED_POOLS = {
  plate: ['phys_def', 'mag_def', 'ctb_speed'],
  leather: ['phys_def', 'mag_def', 'dodge_pct', 'crit_rate', 'ctb_speed'],
  robe: ['mag_def', 'phys_def', 'ctb_speed', 'dodge_pct'],
};

const STAT_KEYS = ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'];

function randInt(lo, hi) {
  return lo + Math.floor(Math.random() * (hi - lo + 1));
}
function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function forgeEquipment({ slot, tier = 1, weaponType = 'greatsword', armorClass = 'leather' }) {
  const tCfg = FORGE_TIERS.find(t => t.tier === tier) || FORGE_TIERS[0];
  const isArmorSlot = slot === 'armor' || slot === 'helmet' || slot === 'boots';

  // 1 Base Stat (matched to weapon type or armor material class!)
  const baseStatPool = slot === 'weapon'
    ? (WEAPON_STAT_POOLS[weaponType] || STAT_KEYS)
    : isArmorSlot
      ? (ARMOR_STAT_POOLS[armorClass] || STAT_KEYS)
      : STAT_KEYS;
  const baseStatKey = pick(baseStatPool);
  const baseStatVal = randInt(tCfg.baseRange[0], tCfg.baseRange[1]);

  // 1-2 Derived Stats (no max_hp/max_mp; armor excludes pure phys_atk/mag_atk and matches material pool)
  const filteredDerived = DERIVED_POOL.filter(d => {
    if (d.slots && !d.slots.includes(slot)) return false;
    if (slot === 'weapon') {
      if (weaponType === 'staff' && (d.key === 'phys_atk' || d.key === 'phys_pen_pct')) return false;
      if (weaponType !== 'staff' && (d.key === 'mag_atk' || d.key === 'mag_pen_pct' || d.key === 'heal_sustain_pct')) return false;
    } else if (isArmorSlot) {
      const allowed = ARMOR_DERIVED_POOLS[armorClass] || ['phys_def', 'mag_def', 'ctb_speed'];
      if (!allowed.includes(d.key)) return false;
    }
    return true;
  });
  // Weighted draw without replacement so rare penetration affixes stay genuinely rare (~1/3 weight)
  const remPool = [...filteredDerived];
  const dPool = [];
  for (let i = 0; i < tCfg.derivedCount && remPool.length > 0; i++) {
    const totalW = remPool.reduce((s, x) => s + (x.weight || 1), 0);
    let rW = Math.random() * totalW;
    let idx = 0;
    for (; idx < remPool.length - 1; idx++) {
      rW -= (remPool[idx].weight || 1);
      if (rW <= 0) break;
    }
    dPool.push(remPool.splice(idx, 1)[0]);
  }
  const derivedBonuses = {};
  for (const d of dPool) {
    const raw = (d.scale[0] + Math.random() * (d.scale[1] - d.scale[0])) * tier;
    derivedBonuses[d.key] = d.key.includes('pct') || d.key === 'crit_rate' ? Number(raw.toFixed(1)) : Math.round(raw);
  }

  // Armor class innate bonus & heavy armor AGI penalty
  let agiPenalty = 0;
  if (slot === 'armor' || slot === 'helmet' || slot === 'boots') {
    const ac = ARMOR_CLASSES.find(a => a.id === armorClass) || ARMOR_CLASSES[1];
    agiPenalty = ac.agiPenalty[slot] || 0;
    if (armorClass === 'plate') derivedBonuses.phys_def = (derivedBonuses.phys_def || 0) + tier * 4;
    if (armorClass === 'robe') derivedBonuses.mag_def = (derivedBonuses.mag_def || 0) + tier * 4;
  }

  // Optional Special Affix (0 or 1)
  let specialAffix = null;
  const roll = Math.random();
  let wantTier = null;
  if (roll < tCfg.strongChance) wantTier = 'strong';
  else if (roll < tCfg.strongChance + tCfg.weakChance) wantTier = 'weak';
  if (wantTier) {
    const candidates = SPECIAL_AFFIXES.filter(a => {
      if (a.slot !== slot || a.tier !== wantTier) return false;
      if (slot === 'weapon' && a.weapons && !a.weapons.includes(weaponType)) return false;
      if (isArmorSlot && a.armors && !a.armors.includes(armorClass)) return false;
      return true;
    });
    if (candidates.length > 0) specialAffix = { ...pick(candidates) };
  }

  const slotLabel = slot === 'weapon'
    ? (WEAPON_TYPES.find(w => w.id === weaponType)?.label || '武器')
    : (slot === 'armor' || slot === 'helmet' || slot === 'boots')
      ? `${ARMOR_CLASSES.find(a => a.id === armorClass)?.label || ''}${EQUIP_SLOTS.find(s => s.id === slot)?.label.slice(2) || ''}`
      : '界門飾品';

  const prefix = specialAffix ? `【${specialAffix.name}】` : '';
  return {
    id: `eq_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
    name: `${prefix}${tCfg.quality}・${slotLabel}`,
    tier,
    tierColor: tCfg.color,
    slot,
    weaponType: slot === 'weapon' ? weaponType : null,
    armorClass: (slot === 'armor' || slot === 'helmet' || slot === 'boots') ? armorClass : null,
    baseStat: { key: baseStatKey, val: baseStatVal },
    derivedBonuses,
    agiPenalty,
    specialAffix,
  };
}

export function makeStarterEquipment(weaponType = 'greatsword', armorClass = 'leather') {
  const wNames = {
    greatsword: '破銅爛鐵・生鏽巨劍',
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
      name: wNames[weaponType] || 'T0 初心者武器',
      tier: 0,
      tierColor: '#7f8a7e',
      slot: 'weapon',
      weaponType: wt,
      armorClass: null,
      baseStat: { key: wStat[weaponType] || 'STR', val: 1 },
      derivedBonuses: {},
      agiPenalty: 0,
      specialAffix: null,
      isStarter: true,
    },
    armor: {
      id: `eq_t0_a_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
      name: aNames[armorClass] || 'T0 初心者便服',
      tier: 0,
      tierColor: '#7f8a7e',
      slot: 'armor',
      weaponType: null,
      armorClass,
      baseStat: { key: aStat[armorClass] || 'CON', val: 1 },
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

/** Auto-migrate legacy overpowered/mismatched saved gear to docs/formulas/04 T0-T7 caps & quality names. */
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
  const isArmorSlot = eq.slot === 'armor' || eq.slot === 'helmet' || eq.slot === 'boots';
  if (eq.baseStat) {
    if (eq.baseStat.val > tCfg.baseRange[1]) eq.baseStat.val = tCfg.baseRange[1];
    if (eq.slot === 'weapon' && eq.weaponType) {
      const pool = WEAPON_STAT_POOLS[eq.weaponType];
      if (pool && !pool.includes(eq.baseStat.key)) eq.baseStat.key = pool[0];
    } else if (isArmorSlot && eq.armorClass) {
      const pool = ARMOR_STAT_POOLS[eq.armorClass];
      if (pool && !pool.includes(eq.baseStat.key)) eq.baseStat.key = pool[0];
    }
  }
  if (eq.derivedBonuses) {
    delete eq.derivedBonuses.max_hp;
    if (eq.slot === 'weapon') {
      if (eq.weaponType !== 'staff' && eq.derivedBonuses.mag_atk) {
        eq.derivedBonuses.phys_atk = (eq.derivedBonuses.phys_atk || 0) + eq.derivedBonuses.mag_atk;
        delete eq.derivedBonuses.mag_atk;
      } else if (eq.weaponType === 'staff' && eq.derivedBonuses.phys_atk) {
        eq.derivedBonuses.mag_atk = (eq.derivedBonuses.mag_atk || 0) + eq.derivedBonuses.phys_atk;
        delete eq.derivedBonuses.phys_atk;
      }
    } else if (isArmorSlot && eq.armorClass) {
      const allowed = ARMOR_DERIVED_POOLS[eq.armorClass] || ['phys_def', 'mag_def', 'ctb_speed'];
      const fallbackKey = eq.armorClass === 'robe' ? 'mag_def' : 'phys_def';
      for (const k of Object.keys(eq.derivedBonuses)) {
        if (!allowed.includes(k)) {
          const val = Math.max(3, Math.round(Number(eq.derivedBonuses[k]) || 4));
          eq.derivedBonuses[fallbackKey] = (eq.derivedBonuses[fallbackKey] || 0) + val;
          delete eq.derivedBonuses[k];
        }
      }
    }
  }
  // Auto-migrate legacy pre-v0.9.4 special affixes to canonical docs/formulas/04 IDs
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
  if (eq.baseStat && eq.baseStat.val > 0) parts.push(`${eq.baseStat.key} +${eq.baseStat.val}`);
  for (const [k, v] of Object.entries(eq.derivedBonuses || {})) {
    const lbl = DERIVED_POOL.find(d => d.key === k)?.label || k;
    parts.push(`${lbl} +${v}`);
  }
  if (eq.agiPenalty < 0) parts.push(`重甲扣敏 ${eq.agiPenalty}`);
  if (eq.specialAffix) {
    const a = eq.specialAffix;
    const active = nakedStats ? (nakedStats[a.reqStat] || 0) >= a.reqVal : null;
    const tag = active === null ? `(${a.reqStat} ${a.reqVal})` : active ? '✅已啟動' : `🔒需裸體 ${a.reqStat} ${a.reqVal}`;
    parts.push(`★${a.name}${tag}`);
  }
  return parts.join(' ｜ ');
}
