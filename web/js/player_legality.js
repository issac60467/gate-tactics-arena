/**
 * Gate Tactics Arena — Shared Strict Player-Legality Guard & RL Action-Masking Module (0-Token)
 * Enforces all 6 hard player-legality redlines across RL generators, share-code decoding,
 * arena JSON exports, and wiki synchronization.
 */
import { STAT_KEYS, getFloorNakedCap } from './formulas.js';
import { SKILL_LIBRARY, CORE_KEYSTONES, UNIVERSAL_422_MODULES, getEligibleUniversalModules } from './skills_talents.js';

export const VALID_SQUAD_POLICIES = ['balanced', 'focus_dps', 'focus_support', 'protect_core', 'aoe_pressure'];
export const VALID_SQUAD_TEMPOS = ['steady', 'blitz', 'turtle', 'push'];

export const TIER_REQ_NAKED_SUM = {
  0: 0,
  1: 0,
  2: 155,
  3: 180,
  4: 210,
  5: 245,
  6: 280,
  7: 320,
};

export const MELEE_WEAPONS = ['greatsword', 'shield_sword', 'polearm', 'dagger'];

// 5 explicit exclusive-weapon skills
export const EXCLUSIVE_WEAPON_SKILLS = {
  sk_403_1: ['dagger'],       // 毒刃
  sk_418_2: ['greatsword'],   // 裂地飛斧
  sk_402_4: ['shield_sword'], // 雄心重盾
  sk_404_1: ['bow'],          // 瞄準
  sk_407_3: ['bow'],          // 重座砲台
};

export function getNakedStats(member) {
  const src = member?.stats || member?.baseStats || {};
  const ev = member?.evStats || {};
  const out = {};
  for (const k of STAT_KEYS) {
    out[k] = Math.round(Number(src[k] || 0) + Number(ev[k] || 0));
  }
  return out;
}

export function getNakedSum(nakedStats) {
  return STAT_KEYS.reduce((acc, k) => acc + (Number(nakedStats?.[k]) || 0), 0);
}

export function getLoadoutCap(nakedSum) {
  return Math.min(30, Math.floor(Math.max(0, Number(nakedSum) || 0) / 10));
}

export function getKeystoneSlotCap(nakedSum) {
  if (nakedSum >= 330) return 3;
  if (nakedSum >= 250) return 2;
  if (nakedSum >= 150) return 1;
  return 0;
}

export function getMaxGearTierForFloor(floor = 1) {
  return Math.max(1, Math.min(7, Number(floor) || 1));
}

/**
 * Resolve canonical unlock threshold for a skill:
 * - Pure single-stat (401-406): nakedStats[stat] >= threshold
 * - Dual-stat (407-421): nakedStats[k1] + nakedStats[k2] >= threshold
 *   (Dual-stat ultimates sk_4XX_4 strictly require dual sum >= 155 per Wiki Book 06)
 */
export function getSkillReqThreshold(sk) {
  if (!sk || !sk.reqStats || typeof sk.reqStats !== 'object') {
    return { mode: 'none', stats: [], threshold: 0 };
  }
  const entries = Object.entries(sk.reqStats);
  if (entries.length === 0) return { mode: 'none', stats: [], threshold: 0 };
  const codeNum = Number(sk.code || 0);
  if (entries.length === 1 || (codeNum >= 401 && codeNum <= 406)) {
    const [k, v] = entries[0];
    return { mode: 'single', stats: [k], threshold: Number(v) || 0 };
  }
  const sumReq = entries.reduce((acc, [, v]) => acc + (Number(v) || 0), 0);
  const isDualUlt = codeNum >= 407 && codeNum <= 421 && (String(sk.id || '').endsWith('_4') || sumReq >= 140);
  const threshold = Number(sk.reqSum) || (isDualUlt ? Math.max(155, sumReq) : sumReq);
  return { mode: 'dual', stats: entries.map(([k]) => k), threshold };
}

export function getReducedSkillReqThreshold(sk) {
  const req = getSkillReqThreshold(sk);
  if (req.mode === 'single') {
    return { ...req, rawThreshold: req.threshold, threshold: Math.max(1, req.threshold - 25), inheritedReduced: true };
  }
  if (req.mode === 'dual') {
    return { ...req, rawThreshold: req.threshold, threshold: Math.max(10, req.threshold - 30), inheritedReduced: true };
  }
  return req;
}

export function meetsStrictSkillReq(nakedStats, sk, inheritedSkillId = null) {
  const isInherited = Boolean(inheritedSkillId && sk && sk.id === inheritedSkillId);
  const req = isInherited ? getReducedSkillReqThreshold(sk) : getSkillReqThreshold(sk);
  if (req.mode === 'none') return true;
  if (req.mode === 'single') {
    return (nakedStats[req.stats[0]] || 0) >= req.threshold;
  }
  const curSum = req.stats.reduce((acc, k) => acc + (nakedStats[k] || 0), 0);
  return curSum >= req.threshold;
}

export function isStrictSkillWeaponCompatible(sk, weaponType) {
  if (!sk) return false;
  const wt = weaponType || 'greatsword';
  if (EXCLUSIVE_WEAPON_SKILLS[sk.id]) {
    if (!EXCLUSIVE_WEAPON_SKILLS[sk.id].includes(wt)) return false;
  }
  if (sk.category === '遠程戰技') {
    if (wt !== 'bow') return false;
  }
  if (sk.category === '武器戰技') {
    if (!MELEE_WEAPONS.includes(wt)) return false;
  }
  if (Array.isArray(sk.weapons) && sk.weapons.length > 0) {
    if (!sk.weapons.includes(wt)) return false;
  }
  return true;
}

export function getLegalSkillPool(nakedStats, weaponType, skillLib = SKILL_LIBRARY) {
  return (skillLib || []).filter(
    sk => isStrictSkillWeaponCompatible(sk, weaponType) && meetsStrictSkillReq(nakedStats, sk)
  );
}

export function getLegalKeystonePool(nakedStats, effStats = null) {
  const nakedSum = getNakedSum(nakedStats);
  if (getKeystoneSlotCap(nakedSum) <= 0) return [];
  const effAgi = effStats ? Number(effStats.AGI ?? nakedStats.AGI ?? 0) : Number(nakedStats.AGI ?? 0);
  return CORE_KEYSTONES.filter(ks => {
    if (ks.reqMin && (nakedStats[ks.stats[0]] || 0) < ks.reqMin) return false;
    if (ks.reqSum) {
      const sSum = ks.stats.reduce((acc, k) => acc + (nakedStats[k] || 0), 0);
      if (sSum < ks.reqSum) return false;
    }
    if (ks.id === 'ks_str_con' && effAgi > 49) return false;
    return true;
  });
}

/**
 * RL Action-Masking helper: builds a 100% legal active skill + branch loadout
 * strictly respecting weapon compatibility, naked-stat thresholds, <= 5 skills,
 * <= loadout_cap, <= 2 modules/skill, and <= 1 core ('質變') module/skill.
 */
export function pickLegalSkillLoadout(nakedStats, weaponType, skillLib = SKILL_LIBRARY, options = {}) {
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const nakedSum = getNakedSum(nakedStats);
  const loadoutCap = getLoadoutCap(nakedSum);
  const desiredCount = Math.min(5, Math.max(1, options.targetCount ?? 3));
  const legalPool = getLegalSkillPool(nakedStats, weaponType, skillLib);

  const skillIds = [];
  const skillBranches = {};
  let usedWeight = 0;

  // Optional dagger signature preference: 暗影分身 (sk_410_1) + 危急替身 (sk_410_1_b2) only if legal & affordable
  if (weaponType === 'dagger' && Math.random() < 0.75) {
    const subSk = legalPool.find(s => s.id === 'sk_410_1');
    if (subSk) {
      const baseW = Number(subSk.weight) || 0;
      const b2 = (subSk.branches || []).find(b => b.id === 'sk_410_1_b2');
      const b2Cost = b2 ? (Number(b2.cost) || (b2.kind === '質變' ? 2 : 1)) : 0;
      if (usedWeight + baseW + b2Cost <= loadoutCap) {
        skillIds.push('sk_410_1');
        usedWeight += baseW;
        if (b2) {
          skillBranches['sk_410_1'] = ['sk_410_1_b2'];
          usedWeight += b2Cost;
        }
      }
    }
  }

  // Pick base skills strictly within remaining weight budget
  let guard = 0;
  while (skillIds.length < desiredCount && guard++ < 60) {
    const remaining = loadoutCap - usedWeight;
    const candidates = legalPool.filter(s => !skillIds.includes(s.id) && (Number(s.weight) || 0) <= remaining);
    if (candidates.length === 0) break;
    const chosen = pick(candidates);
    skillIds.push(chosen.id);
    usedWeight += Number(chosen.weight) || 0;
  }

  // Fill legal branches within remaining loadoutCap (<= 2 modules/skill, <= 1 質變/skill)
  for (const sid of skillIds) {
    if (sid === 'sk_410_1' && skillBranches[sid]?.length) continue;
    const skObj = legalPool.find(s => s.id === sid);
    const brs = skObj?.branches || [];
    if (brs.length === 0) continue;
    const remaining = loadoutCap - usedWeight;
    if (remaining <= 0) break;

    const morphs = brs.filter(b => b.kind === '質變');
    const enhs = brs.filter(b => b.kind !== '質變');
    const chosenBrs = [];

    if (morphs.length && remaining >= 2 && Math.random() < 0.45) {
      const m = pick(morphs);
      const cost = Number(m.cost) || 2;
      if (usedWeight + cost <= loadoutCap) {
        chosenBrs.push(m.id);
        usedWeight += cost;
      }
    }
    if (enhs.length && chosenBrs.length < 2 && usedWeight + 1 <= loadoutCap) {
      const shuffled = [...enhs].sort(() => Math.random() - 0.5);
      for (const e of shuffled) {
        if (chosenBrs.length >= 2) break;
        const cost = Number(e.cost) || 1;
        if (usedWeight + cost <= loadoutCap) {
          chosenBrs.push(e.id);
          usedWeight += cost;
        }
      }
    }
    if (chosenBrs.length > 0) skillBranches[sid] = chosenBrs;
  }

  return { skillIds, skillBranches, usedWeight, loadoutCap };
}

/**
 * Sanitize forged equipment so special affixes strictly obey:
 * - Unique-name lock across all 5 slots
 * - 1:1 naked stat load (strong=60, weak=45; sum per stat <= nakedStats[stat])
 */
export function sanitizeEquipmentAffixes(equipment, nakedStats) {
  if (!equipment || typeof equipment !== 'object') return equipment;
  const seenAffixNames = new Set();
  const statLoadUsed = {};
  for (const slot of ['weapon', 'armor', 'helmet', 'boots', 'accessory']) {
    const item = equipment[slot];
    if (!item || !item.specialAffix) continue;
    const aff = item.specialAffix;
    const affName = aff.name || aff.id;
    const reqStat = aff.reqStat;
    const reqVal = Number(aff.reqVal) || (aff.tier === 'strong' ? 60 : 45);
    const curUsed = statLoadUsed[reqStat] || 0;
    const nakedVal = Number(nakedStats?.[reqStat]) || 0;
    if (seenAffixNames.has(affName) || (reqStat && curUsed + reqVal > nakedVal)) {
      item.specialAffix = null;
    } else {
      seenAffixNames.add(affName);
      if (reqStat) statLoadUsed[reqStat] = curUsed + reqVal;
    }
  }
  return equipment;
}

/**
 * Strict 6-Redline Player-Legality Validator (0-Token, Deterministic)
 * Accepts either a squad blueprint ({ id, policy/squadPolicy, tempo/squadTempo, gearTier, members })
 * or a decoded share-code object.
 */
export function validatePlayerLegality(squad, floor = 2, options = {}) {
  const skillLib = options.skillLib || SKILL_LIBRARY;
  const violations = [];
  const squadId = squad?.id || squad?.name || 'unknown_squad';
  const addV = (memberIndex, memberName, rule, field, message) => {
    violations.push({ squadId, memberIndex, memberName, rule, field, message });
  };

  if (!squad || !Array.isArray(squad.members) || squad.members.length !== 5) {
    addV(-1, 'squad', 'R0_SQUAD_SIZE', 'members', `隊伍成員數必須為 5（目前 ${squad?.members?.length ?? 0}）`);
    return { valid: false, violations };
  }

  // Redline 6: squad_policy & squad_tempo must be valid enums (never undefined)
  const policy = squad.policy ?? squad.squadPolicy ?? squad.squad_policy;
  const tempo = squad.tempo ?? squad.squadTempo ?? squad.squad_tempo;
  if (!policy || !VALID_SQUAD_POLICIES.includes(policy)) {
    addV(-1, 'squad', 'R6_TACTICS_ENUM', 'squad_policy', `squad_policy 非法或為空：${String(policy)}`);
  }
  if (!tempo || !VALID_SQUAD_TEMPOS.includes(tempo)) {
    addV(-1, 'squad', 'R6_TACTICS_ENUM', 'squad_tempo', `squad_tempo 非法或為空：${String(tempo)}`);
  }

  const maxNakedCap = getFloorNakedCap(1, floor);
  const maxFloorTier = getMaxGearTierForFloor(floor);
  const squadGearTier = squad.gearTier ?? squad.gear_tier ?? floor;
  if (squadGearTier > maxFloorTier) {
    addV(-1, 'squad', 'R6_GEAR_TIER', 'gearTier', `隊伍裝備檔位 T${squadGearTier} 超出第 ${floor} 層上限 T${maxFloorTier}`);
  }

  squad.members.forEach((m, idx) => {
    const mName = m.role || m.name || `member_${idx + 1}`;
    const naked = getNakedStats(m);
    const nakedSum = getNakedSum(naked);
    const persList = Array.isArray(m.personalities) ? m.personalities : [];
    const persNames = persList.map(p => (typeof p === 'string' ? p : p?.name)).filter(Boolean);
    const hasExtremeSkew = persNames.includes('嚴重偏科') || persList.some(p => p?.id === 'extreme_skew');
    const capBoostObj = persList.find(p => p && (p.mutexGroup === 'stat_cap_boost' || String(p.id || '').startsWith('cap_boost_')));
    const capBoostMax = capBoostObj ? (100 + (capBoostObj.capBonus || (capBoostObj.tier === 'gold' ? 10 : capBoostObj.tier === 'purple' ? 5 : 3))) : (persNames.includes('天縱奇才') ? 110 : 100);

    // === Redline 1: Naked 6-stat sum & single-stat cap ===
    if (nakedSum > maxNakedCap) {
      addV(idx, mName, 'R1_NAKED_SUM', 'stats', `裸體總和 ${nakedSum} 超出第 ${floor} 層硬上限 ${maxNakedCap}`);
    }
    const minSingle = hasExtremeSkew ? 1 : 10;
    let over100Count = 0;
    for (const k of STAT_KEYS) {
      const v = naked[k];
      const statCap = m.statCaps?.[k] || (capBoostObj?.targetStat === k ? capBoostMax : (capBoostObj ? 100 : capBoostMax));
      const maxSingle = Math.max(100, Math.min(110, statCap));
      if (!Number.isFinite(v) || v < minSingle || v > maxSingle) {
        addV(idx, mName, 'R1_SINGLE_STAT', `stats.${k}`, `裸體 ${k}=${v} 超出合法範圍 [${minSingle}, ${maxSingle}]`);
      }
      if (v > 100) over100Count++;
    }
    if (over100Count > 1) {
      addV(idx, mName, 'R1_PRODIGY_CAP', 'stats', `有 ${over100Count} 項素質 > 100（最多僅 1 項可破百）`);
    }
    // Check effective stats <= 150 if available
    const effStats = m.effectiveStats || m.effStats || null;
    if (effStats) {
      for (const k of STAT_KEYS) {
        if ((effStats[k] || 0) > 150) {
          addV(idx, mName, 'R1_EFF_CAP', `effectiveStats.${k}`, `穿裝有效 ${k}=${effStats[k]} 超出硬上限 150`);
        }
      }
    }

    // === Redline 2, 3, 4: Skills, weapon compatibility, loadout weight, branches ===
    const wt = m.weaponType || m.wt || 'greatsword';
    const inheritedSkillId = m.inherited_skill_id ?? m.inheritedSkillId ?? null;
    if (inheritedSkillId !== null) {
      if (typeof inheritedSkillId !== 'string' || !skillLib.some(s => s.id === inheritedSkillId)) {
        addV(idx, mName, 'R2_INVALID_INHERITED_SKILL', 'inherited_skill_id', `非法或未知的親授絕學 ID：${String(inheritedSkillId)}`);
      }
    }
    const skillIds = Array.isArray(m.skillIds)
      ? m.skillIds
      : (Array.isArray(m.skills) ? m.skills.map(s => (typeof s === 'string' ? s : s.id)) : []);
    const skillBranches = (m.skillBranches && typeof m.skillBranches === 'object') ? m.skillBranches : {};

    if (skillIds.length > 5) {
      addV(idx, mName, 'R4_SKILL_COUNT', 'skillIds', `主動技能數 ${skillIds.length} 超出上限 5`);
    }
    const seenSkills = new Set();
    let totalWeight = 0;

    for (const sid of skillIds) {
      if (seenSkills.has(sid)) {
        addV(idx, mName, 'R4_DUP_SKILL', 'skillIds', `重複攜帶技能 ${sid}`);
        continue;
      }
      seenSkills.add(sid);
      const sk = skillLib.find(s => s.id === sid);
      if (!sk) {
        addV(idx, mName, 'R2_UNKNOWN_SKILL', 'skillIds', `未知技能 ID：${sid}`);
        continue;
      }
      // Redline 2: Naked stat unlock threshold (with -25/-30 reduction for the 1 inherited_skill_id)
      if (!meetsStrictSkillReq(naked, sk, inheritedSkillId)) {
        const req = sid === inheritedSkillId ? getReducedSkillReqThreshold(sk) : getSkillReqThreshold(sk);
        const cur = req.mode === 'single'
          ? naked[req.stats[0]]
          : req.stats.reduce((a, k) => a + (naked[k] || 0), 0);
        addV(idx, mName, 'R2_SKILL_THRESHOLD', `skillIds.${sid}`, `技能【${sk.name}】(${sid}) 未達${sid === inheritedSkillId ? '親授折減' : ''}裸體門檻：需 ${req.stats.join('+')} >= ${req.threshold}（目前 ${cur}）`);
      }
      // Redline 3: Weapon compatibility & 5 exclusive locks
      if (!isStrictSkillWeaponCompatible(sk, wt)) {
        addV(idx, mName, 'R3_WEAPON_INCOMPAT', `skillIds.${sid}`, `技能【${sk.name}】(${sid}｜${sk.category}) 與武器 ${wt} 不相容`);
      }
      // Redline 4: Weight & branches
      totalWeight += Number(sk.weight) || 0;
      const brIds = Array.isArray(skillBranches[sid]) ? skillBranches[sid] : [];
      if (brIds.length > 2) {
        addV(idx, mName, 'R4_BRANCH_COUNT', `skillBranches.${sid}`, `技能【${sk.name}】裝配 ${brIds.length} 個模組，超出上限 2`);
      }
      const seenBr = new Set();
      let coreCount = 0;
      for (const bid of brIds) {
        if (seenBr.has(bid)) {
          addV(idx, mName, 'R4_DUP_BRANCH', `skillBranches.${sid}`, `技能【${sk.name}】重複裝配模組 ${bid}`);
          continue;
        }
        seenBr.add(bid);
        const eligibleUni = getEligibleUniversalModules(sk);
        const br = (sk.branches || []).find(b => b.id === bid) || eligibleUni.find(u => u.id === bid);
        if (!br) {
          addV(idx, mName, 'R4_UNKNOWN_BRANCH', `skillBranches.${sid}`, `技能【${sk.name}】包含無效模組 ID：${bid}`);
          continue;
        }
        if (br.kind === '質變') coreCount++;
        totalWeight += Number(br.cost) || (br.kind === '質變' ? 2 : 1);
      }
      if (coreCount > 1) {
        addV(idx, mName, 'R4_CORE_LIMIT', `skillBranches.${sid}`, `技能【${sk.name}】裝配 ${coreCount} 個質變模組（上限 1）`);
      }
    }

    const loadoutCap = getLoadoutCap(nakedSum);
    if (totalWeight > loadoutCap) {
      addV(idx, mName, 'R4_LOADOUT_CAP', 'skillIds', `出戰總配重 ${totalWeight} 超出上限 ${loadoutCap}（裸體總和 ${nakedSum}）`);
    }

    // === Redline 5: Core Keystones ===
    const keystones = Array.isArray(m.keystones) ? m.keystones : [];
    const maxKsSlots = getKeystoneSlotCap(nakedSum);
    if (keystones.length > maxKsSlots) {
      addV(idx, mName, 'R5_KS_SLOTS', 'keystones', `核心天賦數 ${keystones.length} 超出裸體總和 ${nakedSum} 解鎖槽位 ${maxKsSlots}`);
    }
    const seenKs = new Set();
    for (const kid of keystones) {
      if (seenKs.has(kid)) {
        addV(idx, mName, 'R5_DUP_KS', 'keystones', `重複攜帶核心天賦 ${kid}`);
        continue;
      }
      seenKs.add(kid);
      const ks = CORE_KEYSTONES.find(k => k.id === kid);
      if (!ks) {
        addV(idx, mName, 'R5_UNKNOWN_KS', 'keystones', `未知核心天賦 ${kid}`);
        continue;
      }
      if (ks.reqMin && (naked[ks.stats[0]] || 0) < ks.reqMin) {
        addV(idx, mName, 'R5_KS_THRESHOLD', `keystones.${kid}`, `核心天賦【${ks.name}】未達門檻：需裸體 ${ks.stats[0]} >= ${ks.reqMin}（目前 ${naked[ks.stats[0]]}）`);
      }
      if (ks.reqSum) {
        const sSum = ks.stats.reduce((a, k) => a + (naked[k] || 0), 0);
        if (sSum < ks.reqSum) {
          addV(idx, mName, 'R5_KS_THRESHOLD', `keystones.${kid}`, `核心天賦【${ks.name}】未達門檻：需裸體 ${ks.stats.join('+')} >= ${ks.reqSum}（目前 ${sSum}）`);
        }
      }
      if (ks.id === 'ks_str_con') {
        const effAgi = effStats ? Number(effStats.AGI ?? naked.AGI) : naked.AGI;
        if (effAgi > 49) {
          addV(idx, mName, 'R5_KS_DYNAMIC', `keystones.${kid}`, `核心天賦【後發先至】動態條件不符：有效 AGI=${effAgi} > 49`);
        }
      }
    }

    // === Redline 6: Gear Tier & Special Affix Load ===
    const memberTier = m.gearTier ?? squadGearTier;
    if (memberTier > maxFloorTier) {
      addV(idx, mName, 'R6_GEAR_TIER', 'gearTier', `裝備檔位 T${memberTier} 超出第 ${floor} 層上限 T${maxFloorTier}`);
    }
    const reqNakedForTier = TIER_REQ_NAKED_SUM[memberTier] || 0;
    if (nakedSum < reqNakedForTier) {
      addV(idx, mName, 'R6_TIER_NAKED_REQ', 'gearTier', `裸體總和 ${nakedSum} 未達 T${memberTier} 穿戴門檻 ${reqNakedForTier}`);
    }
    if (m.equipment && typeof m.equipment === 'object') {
      const seenAffix = new Set();
      const loadByStat = {};
      for (const slot of ['weapon', 'armor', 'helmet', 'boots', 'accessory']) {
        const item = m.equipment[slot];
        if (!item) continue;
        const t = Number(item.tier) || 0;
        if (t > maxFloorTier) {
          addV(idx, mName, 'R6_SLOT_TIER', `equipment.${slot}`, `${slot} 裝備 T${t} 超出第 ${floor} 層上限 T${maxFloorTier}`);
        }
        const slotReq = TIER_REQ_NAKED_SUM[t] || 0;
        if (nakedSum < slotReq) {
          addV(idx, mName, 'R6_SLOT_NAKED_REQ', `equipment.${slot}`, `裸體總和 ${nakedSum} 未達 ${slot} T${t} 穿戴門檻 ${slotReq}`);
        }
        const aff = item.specialAffix;
        if (aff) {
          const affName = aff.name || aff.id;
          if (seenAffix.has(affName)) {
            addV(idx, mName, 'R6_AFFIX_UNIQUE', `equipment.${slot}`, `特殊詞綴【${affName}】違反同名唯一鎖`);
          }
          seenAffix.add(affName);
          if (aff.reqStat) {
            const cost = Number(aff.reqVal) || (aff.tier === 'strong' ? 60 : 45);
            loadByStat[aff.reqStat] = (loadByStat[aff.reqStat] || 0) + cost;
          }
        }
      }
      for (const [st, used] of Object.entries(loadByStat)) {
        if (used > (naked[st] || 0)) {
          addV(idx, mName, 'R6_AFFIX_LOAD', `equipment.affix.${st}`, `特殊詞綴 ${st} 承載總和 ${used} 超出裸體 ${st}（${naked[st] || 0}）`);
        }
      }
    }
  });

  return { valid: violations.length === 0, violations };
}

export const validate_player_legality = validatePlayerLegality;

export function assertPlayerLegality(squad, floor = 2, options = {}) {
  const res = validatePlayerLegality(squad, floor, options);
  if (!res.valid) {
    const details = res.violations
      .slice(0, 12)
      .map(v => `  - [${v.rule}] squad=${v.squadId} member#${v.memberIndex + 1}(${v.memberName}) field=${v.field}: ${v.message}`)
      .join('\n');
    throw new Error(`玩家合法性硬防呆檢核失敗（共 ${res.violations.length} 筆違規）：\n${details}`);
  }
  return res;
}
