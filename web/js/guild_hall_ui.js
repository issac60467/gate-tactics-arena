/**
 * Gate Tactics Arena — L4 Guild Hall 5-Logistics, 15-Bottle Alchemy, Town Commissions,
 * 30-Day Monthly Payday, Manual Rank Promotion & 10-Slot Sim Board UI + State Bridge (0-Token)
 */
import {
  STAT_KEYS,
  clamp,
  getNakedStatSum,
  createInitialGuildState,
  calcWeeklySalary,
  calcNaturalMonthlySalary,
  calcActualMonthlySalary,
  calcSigningFee,
  signLoyaltyContract,
  SELF_EXPECTATIONS,
  calcViceGuildmasterAura,
  assignViceGuildmaster,
  revokeViceGuildmaster,
  formatRecruitFogInfo,
  resolvePoachOffer,
  attemptPlayerPoachNpcMember,
  ensureNpcGuildRosters,
  applyRankPoints,
  promoteGuildRank,
  calcPrRecruitOdds,
  getNpcDiplomacyTier,
  applyNpcGuildDiplomacy,
  tickNpcGuildDiplomacyDecay,
  evalTeamCommission,
  calcCommissionXp,
  calcCommissionMat,
  addMemberGrowthXp,
  brewAlchemyPotion,
  drinkStaminaTonic,
  settleOutOfRiftOverdraft,
  holdExternalParty,
  calcPartyCost,
  advanceGuildDay,
  restInBedroomUntilNextNode,
  recordSimBoardSlot,
  togglePinSimBoardSlot,
  deleteSimBoardSlot,
  buildSimBoardMatchup,
  addCareerWear,
  getDormBedInfo,
  upgradeGuildDormitory,
  canUseGmProxy,
  consumeGmProxy,
  makeGmAlchemyProxyActor,
  retireFounderStaffOnReplace,
  rollRetirementChecks,
  resolveRetirementDecision,
  calcReducedInheritedThreshold,
  calcSeverance,
  recordSimTrace,
  buildGuildDebugBundle,
} from './guild_sim_engine.js';
import {
  GATE_CRYSTAL_ENERGY,
  calcBlacksmithBonus,
  calcCrystalWalletEnergy,
  planCrystalPayment,
} from './forge_engine.js';
import {
  syncVaultCrystals,
  addVaultCrystals,
  commitVaultCrystalPayment,
  renderCrystalWalletBarHtml,
} from './crystal_wallet_ui.js';
import { encodeArenaShareCode, decodeAndValidateShareCode } from './arena_share.js';
import { SKILL_LIBRARY } from './skills_talents.js';
import { getSkillReqThreshold } from './player_legality.js';

export const DEFAULT_NPC_GUILDS = [
  { id: 'npc_iron_wolf', name: '鐵狼戰團', style: '好戰掠奪型', relation: -15 },
  { id: 'npc_silver_crow', name: '銀鴉商會', style: '精算交易型', relation: 10 },
  { id: 'npc_moss_lantern', name: '苔燈互助會', style: '友善互助型', relation: 35 },
];

export const ROLE_LABELS = {
  idle: '☕ 大廳待命',
  mentor: '🎓 導師授課',
  trainee: '📘 隨堂受訓',
  forge: '🔨 駐守鐵匠',
  alchemy: '⚗️ 駐守煉藥',
  infirmary: '🩹 駐守醫護',
  pr: '📣 駐守公關',
};

function mapHeroTraitsForSalary(hero) {
  return (hero.personalities || []).map((p) => {
    if (typeof p === 'object' && p?.tier) return { name: p.name, color: p.tier };
    return { name: String(p || ''), color: 'white' };
  });
}

function computeHeroTotalCap(hero) {
  if (typeof hero.total_potential_cap === 'number' && hero.total_potential_cap >= 160 && hero.total_potential_cap <= 365) {
    return hero.total_potential_cap;
  }
  if (typeof hero.totalPotentialCap === 'number' && hero.totalPotentialCap >= 160) {
    return clamp(Math.round(hero.totalPotentialCap), 200, 365);
  }
  const g = hero.potentialGrade?.grade;
  const byGrade = { D: 210, C: 235, B: 260, A: 295, S: 335, SS: 360 };
  if (g && byGrade[g]) return byGrade[g];
  return clamp(Math.max(200, getNakedStatSum(hero) + 45), 200, 365);
}

/**
 * Synchronizes `guildVault.guildSim` bidirectionally with `guildVault.crystals` and `guildRoster`.
 */
export function syncGuildHallState(guildVault, guildRoster = [], playerSquad = [], reserveSquad = [], cfg) {
  if (!cfg) return null;
  const wallet = syncVaultCrystals(guildVault);

  if (!guildVault.guildSim || typeof guildVault.guildSim !== 'object') {
    const initRoster = guildRoster.map((h) => ({
      id: h.id,
      name: h.name,
      total_potential_cap: computeHeroTotalCap(h),
      role: h.logisticsRole || 'idle',
      weaponType: h.equipment?.weapon?.weaponType || h.appearance?.weaponType || null,
      baseStats: Object.fromEntries(STAT_KEYS.map((k) => [k, (h.baseStats?.[k] || 15) + (h.evStats?.[k] || 0)])),
      effStats: h.effectiveStats ? { ...h.effectiveStats } : null,
      traits: mapHeroTraitsForSalary(h),
      strain: Number(h.strain || 0),
      injured: Boolean(h.injured),
      injury_days: Number(h.injury_days || 0),
      growth_xp: Number(h.growth_xp || 0),
      forge_prof: Number(h.forge_prof || 0),
      alchemy_prof: Number(h.alchemy_prof || 0),
      medic_prof: Number(h.medic_prof || 0),
      pr_prof: Number(h.pr_prof || 0),
      merit: Number(h.merit || 0),
      career_wear: Number(h.career_wear || 0),
      pr_retire_warned: Boolean(h.pr_retire_warned),
      retire_cooldown_days: Number(h.retire_cooldown_days || 0),
      retire_retain_count: Number(h.retire_retain_count || 0),
      locked_from_combat: Boolean(h.locked_from_combat),
      logistics_transfer_used: Boolean(h.logistics_transfer_used),
      inherited_skill_id: h.inherited_skill_id || null,
      inherit_target_skill_id: h.inherit_target_skill_id || null,
      inherit_active_days: Number(h.inherit_active_days || 0),
    }));
    guildVault.guildSim = createInitialGuildState(cfg, initRoster);
  }

  const gs = guildVault.guildSim;
  if (!Array.isArray(gs.npc_guilds) || gs.npc_guilds.length === 0) {
    gs.npc_guilds = DEFAULT_NPC_GUILDS.map((g) => ({ ...g }));
  }
  if (!Array.isArray(gs.active_commissions)) gs.active_commissions = [];
  if (!Array.isArray(gs.potions)) gs.potions = [];
  if (!Array.isArray(gs.sim_board_slots)) gs.sim_board_slots = [];
  if (!Array.isArray(gs.chronicle_history)) gs.chronicle_history = [];
  if (!Array.isArray(gs.founder_handover_log)) gs.founder_handover_log = [];
  if (!Array.isArray(gs.pending_retirements)) gs.pending_retirements = [];
  if (!Array.isArray(gs.debug_trace_log)) gs.debug_trace_log = [];
  if (typeof gs.dorm_level !== 'number') gs.dorm_level = 0;
  if (typeof gs.gm_proxy_used_today !== 'boolean') gs.gm_proxy_used_today = false;
  if (typeof gs.forged_today !== 'boolean') gs.forged_today = false;

  // Sync crystal wallet <-> guildSim.gate_crystals & gate_materials
  gs.gate_crystals = wallet;
  gs.gate_materials = calcCrystalWalletEnergy(wallet, 1);

  // Keep founder staff + sync every guildRoster hero into gs.roster
  const founderStaff = (gs.roster || []).filter((m) => m.founder_staff);
  const simById = new Map((gs.roster || []).map((m) => [m.id, m]));
  const activeFieldSet = new Set([...(playerSquad || []), ...(reserveSquad || [])].map((h) => h.id));

  const syncedHeroes = guildRoster.map((h) => {
    const prev = simById.get(h.id) || {};
    const nakedStats = Object.fromEntries(
      STAT_KEYS.map((k) => [k, (h.baseStats?.[k] || 15) + (h.evStats?.[k] || 0)])
    );
    const effStats = h.effectiveStats ? { ...h.effectiveStats } : { ...nakedStats };
    // Heroes in active 5+2 expedition squad cannot simultaneously hold a resident room post
    let role = h.logisticsRole ?? prev.role ?? 'idle';
    if (activeFieldSet.has(h.id) && role !== 'idle') {
      role = 'idle';
      h.logisticsRole = 'idle';
    }
    if (prev.injured || h.injured) {
      if (role !== 'idle') {
        role = 'idle';
        h.logisticsRole = 'idle';
      }
    }
    // Pull back any newly earned free_stat_points into hero.evUnspent
    if ((prev.free_stat_points || 0) > 0) {
      h.evUnspent = Number(h.evUnspent || 0) + Number(prev.free_stat_points);
      prev.free_stat_points = 0;
    }
    h.logisticsRole = role;
    h.injured = Boolean(prev.injured ?? h.injured ?? false);
    h.injury_days = Number(prev.injury_days ?? h.injury_days ?? 0);
    h.strain = clamp(Number(prev.strain ?? h.strain ?? 0), 0, 100);
    h.growth_xp = Number(prev.growth_xp ?? h.growth_xp ?? 0);
    h.forge_prof = Number(prev.forge_prof ?? h.forge_prof ?? 0);
    h.alchemy_prof = Number(prev.alchemy_prof ?? h.alchemy_prof ?? 0);
    h.medic_prof = Number(prev.medic_prof ?? h.medic_prof ?? 0);
    h.pr_prof = Number(prev.pr_prof ?? h.pr_prof ?? 0);
    h.merit = Number(prev.merit ?? h.merit ?? 0);
    h.career_wear = Number(prev.career_wear ?? h.career_wear ?? 0);
    h.pr_retire_warned = Boolean(prev.pr_retire_warned ?? h.pr_retire_warned ?? false);
    h.retire_cooldown_days = Number(prev.retire_cooldown_days ?? h.retire_cooldown_days ?? 0);
    h.retire_retain_count = Number(prev.retire_retain_count ?? h.retire_retain_count ?? 0);
    h.locked_from_combat = Boolean(prev.locked_from_combat ?? h.locked_from_combat ?? false);
    h.logistics_transfer_used = Boolean(prev.logistics_transfer_used ?? h.logistics_transfer_used ?? false);
    h.inherited_skill_id = prev.inherited_skill_id ?? h.inherited_skill_id ?? null;
    h.inherit_target_skill_id = prev.inherit_target_skill_id ?? h.inherit_target_skill_id ?? null;
    h.inherit_active_days = Number(prev.inherit_active_days ?? h.inherit_active_days ?? 0);

    return {
      ...prev,
      id: h.id,
      name: h.name,
      founder_staff: false,
      occupies_bed: true,
      total_potential_cap: computeHeroTotalCap(h),
      role,
      weaponType: h.equipment?.weapon?.weaponType || h.appearance?.weaponType || null,
      baseStats: nakedStats,
      effStats,
      personalities: h.personalities || [],
      traits: mapHeroTraitsForSalary(h),
      strain: h.strain,
      injured: h.injured,
      injury_days: h.injury_days,
      growth_xp: h.growth_xp,
      unspent_ev_points: Number(h.evUnspent || 0),
      free_stat_points: 0,
      forge_prof: h.forge_prof,
      alchemy_prof: h.alchemy_prof,
      medic_prof: h.medic_prof,
      pr_prof: h.pr_prof,
      merit: h.merit,
      career_wear: h.career_wear,
      pr_retire_warned: h.pr_retire_warned,
      retire_cooldown_days: h.retire_cooldown_days,
      retire_retain_count: h.retire_retain_count,
      locked_from_combat: h.locked_from_combat,
      logistics_transfer_used: h.logistics_transfer_used,
      inherited_skill_id: h.inherited_skill_id,
      inherit_target_skill_id: h.inherit_target_skill_id,
      inherit_active_days: h.inherit_active_days,
    };
  });

  gs.roster = [...founderStaff, ...syncedHeroes];
  return gs;
}

/**
 * Computes resident blacksmith forge discount & proficiency bonus for `app.js` Forge Modal.
 */
export function getResidentBlacksmithForgeModifiers(guildSim, baseEnergyCost = 25, cfg = null) {
  const blacksmith = (guildSim?.roster || []).find((m) => m.role === 'forge' && !m.injured) || null;
  const bonus = calcBlacksmithBonus(blacksmith);
  const forgeProf = blacksmith ? Math.max(0, Math.min(20, Number(blacksmith.forge_prof || 0))) : 0;
  const discountedEnergy = Math.max(1, Math.round(baseEnergyCost * (1 - bonus.costDiscountPct)));
  const isUnstaffed = !blacksmith;
  const gmProxyUsed = Boolean(guildSim?.gm_proxy_used_today);
  return {
    blacksmith,
    forgeProf,
    forgeScore: bonus.forgeScore,
    costDiscountPct: bonus.costDiscountPct,
    tMinus2Reduction: bonus.tMinus2Reduction,
    discountedEnergy,
    isGmProxyEligible: isUnstaffed && !gmProxyUsed,
    isGmProxyBlocked: isUnstaffed && gmProxyUsed,
    gmProxyUsedRoom: guildSim?.gm_proxy_room_today || null,
  };
}

export function getPotionBagCount(guildSim) {
  return (guildSim?.potions || []).reduce((s, p) => s + Math.max(0, Number(p.qty || 0)), 0);
}

/**
 * Brews a potion into the 15-bottle expedition bag using crystal purity gate (`Tier >= targetTier`).
 * Supports `gm_daily_proxy` fallback (1/day across empty rooms, T1 single output only, 0 proficiency gain).
 */
export function craftGuildPotion(guildVault, guildSim, recipeId, targetTier, cfg, rng = Math.random) {
  const ar = cfg.alchemy_and_rift;
  const bagCap = Number(ar.bag_hard_cap || 15);
  const curBottles = getPotionBagCount(guildSim);
  if (curBottles >= bagCap) {
    return { ok: false, reason: 'bag_full_15', curBottles, bagCap };
  }
  let alchemist = (guildSim.roster || []).find((m) => m.role === 'alchemy' && !m.injured) || null;
  let usingGmProxy = false;
  if (!alchemist) {
    const proxyChk = canUseGmProxy(guildSim, 'alchemy', cfg);
    if (!proxyChk.allowed) {
      return {
        ok: false,
        reason: proxyChk.reason === 'daily_proxy_limit_reached' ? 'gm_proxy_exhausted' : 'no_resident_alchemist',
        usedRoom: proxyChk.usedRoom,
      };
    }
    if (Number(targetTier) > 1) {
      return { ok: false, reason: 'gm_proxy_t1_only', max_tier: 1 };
    }
    alchemist = makeGmAlchemyProxyActor(cfg);
    usingGmProxy = true;
  }
  const recipe = ar.recipes?.[recipeId];
  const tierObj = ar.tiers?.find((t) => t.tier === targetTier);
  if (!recipe || !tierObj) return { ok: false, reason: 'invalid_recipe_or_tier' };
  if (recipe.t8_only && targetTier !== 8) return { ok: false, reason: 'requires_t8_crystal' };

  const effMag = Number(alchemist.effStats?.MAG ?? alchemist.baseStats?.MAG ?? 0);
  if (guildSim.rank < tierObj.rank_req || effMag < tierObj.mag_req) {
    return { ok: false, reason: 'hard_gate_not_met', rank_req: tierObj.rank_req, mag_req: tierObj.mag_req };
  }

  const rawOverMag = Math.max(0, effMag - tierObj.mag_req);
  const bottlesToBrew = rawOverMag >= ar.double_output_over_mag ? 2 : 1;
  const unitCrystalEnergy = Math.round(tierObj.base_cost * recipe.cost_mult);
  const totalEnergy = unitCrystalEnergy * bottlesToBrew;

  const wallet = syncVaultCrystals(guildVault);
  const payPlan = planCrystalPayment(wallet, totalEnergy, targetTier, false);
  if (!payPlan.ok) {
    return { ok: false, reason: 'insufficient_purity_crystals', totalEnergy, minTier: targetTier };
  }

  // Execute brew against temporary material mirror, then commit exact crystal wallet deduction
  guildSim.gate_materials = totalEnergy;
  const res = brewAlchemyPotion(guildSim, alchemist, recipeId, targetTier, rng, cfg);
  if (!res.ok) return res;

  if (usingGmProxy) {
    consumeGmProxy(guildSim, 'alchemy', cfg);
  }
  commitVaultCrystalPayment(guildVault, payPlan);
  guildSim.gate_crystals = guildVault.crystals;
  guildSim.gate_materials = guildVault.materials;

  // Enforce strict 15-bottle hard cap on overflow bonus bottles
  let overflowTrimmed = 0;
  while (getPotionBagCount(guildSim) > bagCap) {
    const last = guildSim.potions[guildSim.potions.length - 1];
    if (!last || last.qty <= 0) break;
    last.qty -= 1;
    overflowTrimmed += 1;
    if (last.qty <= 0) guildSim.potions.pop();
  }

  return {
    ...res,
    payPlan,
    bagCount: getPotionBagCount(guildSim),
    bagCap,
    overflowTrimmed,
  };
}

/**
 * Drinks a Stamina Tonic from the 15-bottle bag (tracks out-of-rift overdraft).
 */
export function useGuildStaminaTonic(guildSim, memberId, tier, cfg) {
  const stackIdx = (guildSim.potions || []).findIndex(
    (p) => p.id === 'potion_stamina_tonic' && Number(p.tier) === Number(tier) && p.qty > 0
  );
  if (stackIdx === -1) return { ok: false, reason: 'no_tonic_in_bag' };
  const member = (guildSim.roster || []).find((m) => m.id === memberId);
  if (!member) return { ok: false, reason: 'member_not_found' };
  const res = drinkStaminaTonic(member, tier, cfg);
  if (!res.ok) return res;
  guildSim.potions[stackIdx].qty -= 1;
  if (guildSim.potions[stackIdx].qty <= 0) guildSim.potions.splice(stackIdx, 1);
  return { ...res, bagCount: getPotionBagCount(guildSim) };
}

/**
 * Dispatches & resolves a 1–3 person Town Stat Commission (`STR+CON` / `AGI+PER` / `MAG+CHA`).
 */
export function dispatchTownStatCommission(
  guildVault,
  guildRoster,
  guildSim,
  memberIds,
  statPair = ['STR', 'CON'],
  days = 1,
  maxNakedCap = 165,
  cfg,
  rng = Math.random
) {
  if (!Array.isArray(memberIds) || memberIds.length < 1 || memberIds.length > 3) {
    return { ok: false, reason: 'invalid_team_size' };
  }
  const members = memberIds
    .map((id) => guildSim.roster.find((m) => m.id === id && !m.founder_staff))
    .filter(Boolean);
  if (members.length !== memberIds.length) return { ok: false, reason: 'member_not_found' };
  if (members.some((m) => m.injured || m.role !== 'idle')) {
    return { ok: false, reason: 'member_busy_or_injured' };
  }

  const d = clamp(Math.round(Number(days) || 1), 1, 3);
  const evalRes = evalTeamCommission(members, guildSim.rank, d, statPair, rng, cfg);
  const matEarned = evalRes.matReward;
  addVaultCrystals(guildVault, 1, matEarned);
  guildSim.gate_crystals = guildVault.crystals;
  guildSim.gate_materials = guildVault.materials;

  const xpById = new Map((evalRes.memberResults || []).map((mr) => [mr.id, mr.xp]));
  const xpAwards = [];
  for (const m of members) {
    const xp = xpById.has(m.id) ? xpById.get(m.id) : calcCommissionXp(guildSim.rank, getNakedStatSum(m), d, evalRes.rollMult, cfg);
    const g = addMemberGrowthXp(m, xp, maxNakedCap, cfg);
    const hero = (guildRoster || []).find((h) => h.id === m.id);
    if (hero) {
      if ((m.free_stat_points || 0) > 0) {
        hero.evUnspent = Number(hero.evUnspent || 0) + Number(m.free_stat_points);
        m.free_stat_points = 0;
      }
      hero.growth_xp = m.growth_xp;
      hero.injured = m.injured;
      hero.injury_days = m.injury_days;
    }
    xpAwards.push({ id: m.id, name: m.name, xpAdded: g.xpAdded, pointsGained: g.pointsGained });
  }

  const outcomeZh = {
    great_success: '🌟 大成功（1.5×）',
    success: '✅ 順利達成（1.0×）',
    minor_scratch: '🩹 擦傷慘勝（0.5×｜靜養 1 天）',
  }[evalRes.outcome] || evalRes.outcome;

  guildSim.chronicle_history.push({
    day: guildSim.day,
    entries: [{
      priority: 'P2',
      type: 'commission_done',
      text: `【城鎮委託】${members.map((m) => m.name).join('、')} 執行 ${d} 日（${statPair.join('+')}）➔ ${outcomeZh}，入庫 T1×${matEarned}`,
    }],
  });

  return {
    ok: true,
    days: d,
    statPair,
    ...evalRes,
    matEarned,
    xpAwards,
  };
}

export function resolveSkillInfoForInheritance(skillId) {
  const sk = SKILL_LIBRARY.find((s) => s.id === skillId);
  if (!sk) return null;
  const req = getSkillReqThreshold(sk);
  return { id: sk.id, name: sk.name, ...req };
}

export function getMentorNativeTeachableSkills(mentorMember) {
  if (!mentorMember || mentorMember.founder_staff) return [];
  const naked = mentorMember.baseStats || {};
  return SKILL_LIBRARY.filter((sk) => {
    // Secondhand inherited skill can NEVER be passed down
    if (mentorMember.inherited_skill_id && sk.id === mentorMember.inherited_skill_id) return false;
    const req = getSkillReqThreshold(sk);
    if (req.mode === 'none') return true;
    const val = req.stats.reduce((s, k) => s + Number(naked[k] || 0), 0);
    return val >= req.threshold;
  });
}

export async function flushGuildTraceToServer(gs) {
  if (!gs || !Array.isArray(gs._pending_trace_flush) || gs._pending_trace_flush.length === 0) return false;
  const batch = gs._pending_trace_flush.splice(0, gs._pending_trace_flush.length);
  if (typeof fetch !== 'function') return false;
  try {
    const resp = await fetch('/api/guild_trace/append', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: batch }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

/**
 * Advances Guild Hall by 1 day (or bedroom auto-rest), syncing payday crystal deductions & roster state.
 */
export function advanceGuildHallDays(
  guildVault,
  guildRoster,
  playerSquad,
  reserveSquad,
  mode = 'single',
  maxCap = 165,
  cfg,
  rng = Math.random
) {
  const gs = syncGuildHallState(guildVault, guildRoster, playerSquad, reserveSquad, cfg);
  const mentor = gs.roster.find((m) => m.role === 'mentor' && !m.injured && !m.founder_staff);
  const trainees = gs.roster.filter((m) => m.role === 'trainee' && !m.injured && !m.founder_staff).slice(0, 3);
  const dailyActions = {
    forgedToday: Boolean(gs.forged_today),
    hallTraining: mentor && trainees.length > 0
      ? {
          mentorId: mentor.id,
          studentIds: trainees.map((t) => t.id),
          highestFloorCap: maxCap,
          skillResolver: resolveSkillInfoForInheritance,
        }
      : null,
  };

  const prevDay = gs.day;
  const res = mode === 'bedroom'
    ? restInBedroomUntilNextNode(gs, { maxDays: 7, dailyActions }, rng, cfg)
    : advanceGuildDay(gs, dailyActions, rng, cfg);

  gs.forged_today = false;

  // Tick weekly NPC guild diplomacy natural decay toward 0 every 7th day crossed
  for (let d = prevDay + 1; d <= gs.day; d++) {
    if (d % 7 === 0) {
      for (const ng of gs.npc_guilds || []) tickNpcGuildDiplomacyDecay(ng);
    }
  }

  // Re-sync vault total energy from `gs.gate_crystals` (in case Day 30 payday deducted crystals)
  guildVault.crystals = gs.gate_crystals;
  const afterEnergy = calcCrystalWalletEnergy(guildVault.crystals, 1);
  guildVault.materials = afterEnergy;
  guildVault._lastSyncedMatEnergy = afterEnergy;

  // Push updated injuries, strain, proficiencies & earned free_stat_points back onto guildRoster
  const simById = new Map(gs.roster.map((m) => [m.id, m]));
  // Handle auto-quit members if strain hit 100
  for (let i = guildRoster.length - 1; i >= 0; i--) {
    const h = guildRoster[i];
    const sm = simById.get(h.id);
    if (!sm) {
      guildRoster.splice(i, 1);
      continue;
    }
    if ((sm.free_stat_points || 0) > 0) {
      h.evUnspent = Number(h.evUnspent || 0) + Number(sm.free_stat_points);
      sm.free_stat_points = 0;
    }
    h.injured = sm.injured;
    h.injury_days = sm.injury_days;
    h.strain = sm.strain;
    h.growth_xp = sm.growth_xp;
    h.forge_prof = sm.forge_prof;
    h.alchemy_prof = sm.alchemy_prof;
    h.medic_prof = sm.medic_prof;
    h.pr_prof = sm.pr_prof;
    h.logisticsRole = sm.role;
    h.career_wear = sm.career_wear;
    h.pr_retire_warned = sm.pr_retire_warned;
    h.retire_cooldown_days = sm.retire_cooldown_days;
    h.retire_retain_count = sm.retire_retain_count;
    h.locked_from_combat = sm.locked_from_combat;
    h.logistics_transfer_used = sm.logistics_transfer_used;
    h.inherited_skill_id = sm.inherited_skill_id || null;
    h.inherit_target_skill_id = sm.inherit_target_skill_id || null;
    h.inherit_active_days = sm.inherit_active_days || 0;
  }

  flushGuildTraceToServer(gs);
  return res;
}

/**
 * Manual Guild Rank Promotion (`rank_points >= 100` -> Rank + 1 & 50% first-cycle upkeep discount).
 */
export function manualPromoteGuildHallRank(guildVault, guildSim, cfg) {
  const res = promoteGuildRank(guildSim, cfg);
  if (res.ok && res.promoted) {
    guildSim.chronicle_history.push({
      day: guildSim.day,
      entries: [{
        priority: 'P1',
        type: 'rank_promoted',
        text: `🏆 公會正式手動晉升至 Rank ${res.newRank}【${res.title}】！（下期月結維持費享首期 50% 減免）`,
      }],
    });
  }
  return res;
}

/**
 * Estimates upcoming Day 30 monthly bill (`salaries × 3.5 + upkeep × 3.5`).
 */
export function estimateMonthlyPaydayBill(guildSim, cfg) {
  const econ = cfg.economy;
  const mult = Number(econ.monthly_salary_mult || 3.5);
  const cycle = Number(econ.payday_cycle_days || 30);
  let salaries = 0;
  for (const m of guildSim.roster || []) {
    salaries += calcActualMonthlySalary(m, cfg);
  }
  const rankObj = econ.guild_ranks[clamp((guildSim.rank || 1) - 1, 0, econ.guild_ranks.length - 1)];
  let upkeep = Math.round((rankObj?.weekly_upkeep_mat || 0) * mult);
  if (guildSim.first_cycle_upkeep_half) {
    upkeep = Math.round(upkeep * (1 - Number(econ.first_cycle_upkeep_discount ?? 0.5)));
  }
  const mod = (guildSim.day || 1) % cycle;
  const daysUntilPayday = mod === 0 ? cycle : cycle - mod;
  return {
    salaries,
    upkeep,
    totalDue: salaries + upkeep,
    daysUntilPayday,
    rankTitle: rankObj?.title || '見習',
    firstCycleHalf: Boolean(guildSim.first_cycle_upkeep_half),
  };
}

// ============================================================================
// Browser DOM Controller (`initGuildHallUI`)
// ============================================================================

export function getPrRecruitOrderCost(rank = 1) {
  const r = Math.max(1, Math.floor(Number(rank) || 1));
  return 60 + (r - 1) * 45;
}

export async function initGuildHallUI(deps) {
  const {
    getGuildVault,
    getGuildRoster,
    getPlayerSquad,
    getReserveSquad,
    getMaxNakedCap,
    getNpcGhostSquads,
    saveGameProgress,
    renderTown,
    startNodeBattle,
    openDeskDossier = null,
    getDeskDossierInfo = null,
    onPrDossierDelivered = null,
  } = deps;

  const cfg = await fetch('data/guild_sim_config.json').then((r) => r.json());
  let demoCfg = null;
  try {
    demoCfg = await fetch('data/demo_milestone_config.json').then((r) => (r.ok ? r.json() : null));
  } catch {
    demoCfg = null;
  }
  let activeTab = 'logistics';
  let activeRoomFocus = null; // null = full 5-tab hall; or 'mentor'|'alchemy'|'infirmary'|'pr'|'dorm'|'commissions'|'payday'|'simboard'|'social'
  let selectedCommIds = [];
  let selectedPartyIds = null;
  let socialFocusHeroId = null;
  const socialCam = { zoom: 1.0, panX: 0, panY: 0 };

  function checkPrDossierDelivery(gs) {
    if (!gs?.pr_recruit_order || gs.pr_recruit_order.status !== 'pending') return false;
    if (gs.day < (gs.pr_recruit_order.deliver_day || 1)) return false;
    gs.pr_recruit_order.status = 'delivered';
    gs.pr_recruit_order.unread = true;
    gs.pr_recruit_order.delivered_day = gs.day;
    onPrDossierDelivered?.(gs.pr_recruit_order);
    const entries = gs.chronicle_history?.[gs.chronicle_history.length - 1]?.entries;
    const msg = `📜 公關室（${gs.pr_recruit_order.pr_officer_name || '公關官'}）已將【15 人人才應徵名簿】送達會長房書桌！`;
    if (Array.isArray(entries)) {
      entries.unshift({ priority: 'P0', text: msg });
    } else {
      gs.chronicle_history = gs.chronicle_history || [];
      gs.chronicle_history.push({ day: gs.day, entries: [{ priority: 'P0', text: msg }] });
    }
    const banner = document.getElementById('townBanner');
    if (banner) banner.textContent = msg;
    return true;
  }

  function getSynced() {
    return syncGuildHallState(
      getGuildVault(),
      getGuildRoster(),
      getPlayerSquad(),
      getReserveSquad(),
      cfg
    );
  }

  function ensureDemoProgress(gs) {
    if (!gs.demo_progress || typeof gs.demo_progress !== 'object') {
      gs.demo_progress = {
        f1_rest: false,
        f1_outposts: 0,
        f1_boss: false,
        f2_rest: false,
        f2_outposts: 0,
        f2_boss: false,
        payday_zero_debt_passed: false,
        arena_wins: 0,
        expedition_runs: 0,
        wipe_count: 0,
        unpaid_kick_count: 0,
      };
    }
    return gs.demo_progress;
  }

  function evaluateDemoMilestones(gs) {
    const dp = ensureDemoProgress(gs);
    if (gs.day >= 30 && !gs.debt_warning && Number(gs.debt_days || 0) === 0) {
      dp.payday_zero_debt_passed = true;
    }
    const prReplaced = !gs.roster.some((m) => m.id === 'founder_butler') || gs.roster.some((m) => !m.founder_staff && m.role === 'pr');
    const medReplaced = !gs.roster.some((m) => m.id === 'founder_medic') || gs.roster.some((m) => !m.founder_staff && m.role === 'infirmary');
    const handoverOrPayday = (prReplaced && medReplaced) || dp.payday_zero_debt_passed;

    const f1Tasks = [
      { id: 'f1_rest', done: Boolean(dp.f1_rest), label: 'F1 休息處傳送' },
      { id: 'f1_outposts', done: Number(dp.f1_outposts || 0) >= 2, label: `F1 異變前哨(${Math.min(2, dp.f1_outposts || 0)}/2)` },
      { id: 'f1_boss', done: Boolean(dp.f1_boss), label: '討伐 F1 層主' },
      { id: 'f1_mgmt', done: handoverOrPayday, label: '老後勤接班/首月黑字' },
    ];
    const stage1Complete = Boolean(dp.f1_boss) && Boolean(dp.f1_rest) && Number(dp.f1_outposts || 0) >= 2;
    const stage1AllDone = f1Tasks.every((t) => t.done);

    const f2Tasks = [
      { id: 'f2_rest', done: Boolean(dp.f2_rest), label: 'F2 休息處傳送' },
      { id: 'f2_outposts', done: Number(dp.f2_outposts || 0) >= 2, label: `F2 異變前哨(${Math.min(2, dp.f2_outposts || 0)}/2)` },
      { id: 'f2_boss', done: Boolean(dp.f2_boss), label: '征服 F2 層主' },
      { id: 'f2_payday', done: Boolean(dp.payday_zero_debt_passed), label: '30 日零負債月結' },
    ];
    const stage2AllDone = f2Tasks.every((t) => t.done);
    const hasInheritedSkill = (gs.roster || []).some((m) => Boolean(m.inherited_skill_id));
    const hasArenaHonor = Number(dp.arena_wins || 0) >= 3;

    return {
      demoEnabled: Boolean(demoCfg?.demo_mode),
      dp,
      f1Tasks,
      f2Tasks,
      stage1UnlockedF2: Boolean(dp.f1_boss),
      stage1Complete,
      stage1AllDone,
      stage2AllDone,
      hasInheritedSkill,
      hasArenaHonor,
    };
  }

  function openDemoCertificateModal() {
    const gs = getSynced();
    const vault = getGuildVault();
    const ev = evaluateDemoMilestones(gs);
    let score = 0;
    if (ev.stage1AllDone) score += 40;
    else if (ev.dp.f1_boss) score += 25;
    if (ev.stage2AllDone) score += 35;
    else if (ev.dp.f2_boss) score += 20;
    if (ev.hasInheritedSkill) score += 10;
    if (ev.hasArenaHonor) score += 10;
    if ((ev.dp.wipe_count || 0) === 0 && (ev.dp.unpaid_kick_count || 0) === 0) score += 10;
    const grade = score >= 90 ? 'S' : score >= 70 ? 'A' : score >= 45 ? 'B' : 'C';

    const heroes = getGuildRoster() || [];
    const mvp = [...heroes].sort((a, b) => (Number(b.merit || 0) - Number(a.merit || 0)) || (getNakedStatSum(b) - getNakedStatSum(a)))[0];
    let shareCode = '';
    try {
      const sq = getPlayerSquad() || [];
      if (sq.length === 5) {
        const fl = ev.dp.f2_boss ? 2 : 1;
        shareCode = encodeArenaShareCode({
          floor: fl,
          name: `${vault.guildName || '邊境公會'}畢業隊`,
          policy: 'focus_dps',
          tempo: 'steady',
          gearTier: fl,
          members: sq.map((h) => ({
            name: h.name,
            role: h.name,
            weaponType: h.equipment?.weapon?.weaponType || h.appearance?.weaponType || 'greatsword',
            subtypeId: h.equipment?.weapon?.subtypeId || null,
            armorClass: h.equipment?.armor?.armorClass || h.appearance?.armorType || 'leather',
            behaviorMode: h.behaviorMode || 'vanguard',
            stats: Object.fromEntries(STAT_KEYS.map((k) => [k, (h.baseStats?.[k] || 15) + (h.evStats?.[k] || 0)])),
            personalities: (h.personalities || []).map((p) => (typeof p === 'string' ? p : p.name)),
            keystones: h.keystones || [],
            skillIds: (h.skills || []).map((s) => s.id),
            inherited_skill_id: h.inherited_skill_id || null,
            skillBranches: h.skillBranches || {},
            gambits: h.gambits || [],
          })),
        });
      }
    } catch {
      shareCode = '';
    }

    let modal = document.getElementById('demoMilestoneCertModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'demoMilestoneCertModal';
      modal.className = 'modal-backdrop';
      document.body.appendChild(modal);
    }
    modal.innerHTML = `
      <div class="event-book" style="width:min(640px,94vw);border:3px solid #cfa04c;background:#fcf6e6;">
        <div class="event-header">
          <div class="event-title">🏆 《界門裂隙》試玩版首月執照・榮譽結算證書</div>
          <button id="btnCloseDemoCert" class="pixel-btn">✕ 繼續自由經營</button>
        </div>
        <div style="padding:12px;font-size:13px;color:#3d2b16;line-height:1.65;">
          <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 14px;background:#2b2118;color:#ffd980;border-radius:8px;margin-bottom:10px;">
            <div>
              <div style="font-size:15px;font-weight:bold;">🏰 ${vault.guildName || '邊境冒險者公會'}（第 ${gs.day} 天）</div>
              <div style="font-size:12px;color:#e5cda0;">階段 1（完成 F1）：${ev.stage1AllDone ? '✅ 已達成' : '進行中'} ｜ 階段 2（完成 F2）：${ev.stage2AllDone ? '🌟 完美畢業' : '挑戰中'}</div>
            </div>
            <div style="font-size:28px;font-weight:bold;color:#ffcf56;border:2px solid #cfa04c;padding:2px 14px;border-radius:8px;">評級 ${grade}</div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;font-size:12.5px;">
            <div style="background:#f4ead3;padding:8px;border-radius:6px;">💎 庫存總結晶能：<b>${vault.materials || 0}</b></div>
            <div style="background:#f4ead3;padding:8px;border-radius:6px;">🧭 遠征出團趟數：<b>${ev.dp.expedition_runs || 0}</b> 趟</div>
            <div style="background:#f4ead3;padding:8px;border-radius:6px;">🛡️ 零團滅／零薄情送客：<b>${(ev.dp.wipe_count || 0) === 0 && (ev.dp.unpaid_kick_count || 0) === 0 ? '✅ 完美達成' : `團滅${ev.dp.wipe_count || 0}/拒付${ev.dp.unpaid_kick_count || 0}`}</b></div>
            <div style="background:#f4ead3;padding:8px;border-radius:6px;">👑 公會功績 MVP：<b>${mvp ? `${mvp.name}（裸體 ${getNakedStatSum(mvp)}）` : '—'}</b></div>
            <div style="background:#f4ead3;padding:8px;border-radius:6px;">🎓 榮譽【薪火相傳】：<b>${ev.hasInheritedSkill ? '✅ 已習得親授絕學' : '未達成'}</b></div>
            <div style="background:#f4ead3;padding:8px;border-radius:6px;">⚔️ 榮譽【競技場踢館】：<b>${ev.dp.arena_wins || 0} / 3 勝</b></div>
          </div>
          ${shareCode ? `
            <div style="background:#efe3c8;padding:9px;border-radius:6px;margin-bottom:10px;">
              <div style="font-weight:bold;font-size:12px;margin-bottom:4px;">📤 試玩版畢業 5 人代表隊分享碼（可貼給好友或於模擬棋盤對戰）：</div>
              <div style="display:flex;gap:6px;">
                <input id="demoCertShareInput" class="pixel-select" readonly value="${shareCode}" style="flex:1;font-size:11px;" />
                <button id="btnCopyDemoShare" class="pixel-btn sm gold">📋 複製房碼</button>
              </div>
            </div>
          ` : '<div style="font-size:12px;color:#7a6244;margin-bottom:8px;">（編滿 5 名主力隊員即可於此匯出畢業代表隊分享碼）</div>'}
          <div style="font-size:12px;color:#5c4427;">💡 關閉本證書後<b>不會刪除或鎖死存檔</b>，你可繼續無限期挑戰 F2 離線競技場 16 強、10 槽模擬棋盤與培育跨系親授絕學梯隊！</div>
        </div>
      </div>
    `;
    modal.classList.add('open');
    modal.querySelector('#btnCloseDemoCert')?.addEventListener('click', () => modal.classList.remove('open'));
    modal.querySelector('#btnCopyDemoShare')?.addEventListener('click', () => {
      const inp = modal.querySelector('#demoCertShareInput');
      if (inp) {
        inp.select();
        navigator.clipboard?.writeText(inp.value);
        modal.querySelector('#btnCopyDemoShare').textContent = '✅ 已複製';
      }
    });
  }

  function renderTownStatusStrip() {
    const strip = document.getElementById('guildSimStatusBar');
    if (!strip) return;
    const vault = getGuildVault();
    const gs = getSynced();
    const bill = estimateMonthlyPaydayBill(gs, cfg);
    const injuredCnt = gs.roster.filter((m) => m.injured).length;
    const bagCnt = getPotionBagCount(gs);
    const bs = getResidentBlacksmithForgeModifiers(gs, 25, cfg);
    const bedInfo = getDormBedInfo(gs, cfg);
    const proxyRem = gs.gm_proxy_used_today ? 0 : 1;
    const retirePendingCnt = (gs.pending_retirements || []).length;
    const canPromote = gs.rank < cfg.economy.guild_ranks.length && gs.rank_points >= 100;
    const p0Alerts = gs.last_pr_briefing?.alerts || [];
    const demoEv = evaluateDemoMilestones(gs);

    const cardDesc = document.querySelector('#btnTownGuildHall .town-card-desc');
    if (cardDesc) {
      cardDesc.textContent = `第 ${gs.day} 天｜Rank ${gs.rank}【${bill.rankTitle}】｜床位 ${bedInfo.occupied}/${bedInfo.beds}｜會長代班 ${proxyRem}/1｜藥水 ${bagCnt}/15｜傷患 ${injuredCnt} 人`;
    }

    const demoTargetBox = document.getElementById('hudDemoMilestoneBox');
    if (demoTargetBox) {
      if (demoEv.demoEnabled) {
        demoTargetBox.style.display = 'block';
        demoTargetBox.innerHTML = `
          <div style="font-weight:bold;color:#ffd980;margin-bottom:4px;">🎯 試玩版目標 1（完成 F1）</div>
          <div style="display:flex;flex-direction:column;gap:3px;margin-bottom:8px;font-size:12px;">
            ${demoEv.f1Tasks.map((t) => `<span style="color:${t.done ? '#7ee787' : '#e6d8be'};">${t.done ? '✅' : '⬜'} ${t.label}</span>`).join('')}
          </div>
          <div style="font-weight:bold;color:#9ad1ff;margin-bottom:4px;">🏆 試玩版目標 2（完成 F2）</div>
          <div style="display:flex;flex-direction:column;gap:3px;margin-bottom:10px;font-size:12px;">
            ${demoEv.f2Tasks.map((t) => `<span style="color:${t.done ? '#7ee787' : '#c7d5e6'};">${t.done ? '✅' : '⬜'} ${t.label}</span>`).join('')}
          </div>
          <button id="btnOpenDemoCert" class="pixel-btn sm ${demoEv.stage1AllDone || demoEv.stage2AllDone ? 'gold' : ''}" style="width:100%;">📜 開啟試玩版執照證書</button>
        `;
      } else {
        demoTargetBox.style.display = 'none';
      }
    }

    const compactEl = document.getElementById('hudCompactSummary');
    if (compactEl) {
      compactEl.innerHTML = `📅 第 <b>${gs.day}</b> 天 ｜ 🛏️ <b>${bedInfo.occupied}</b>/${bedInfo.beds}床 ｜ 👤 代班 <b>${proxyRem}</b>/1${injuredCnt > 0 ? ` ｜ <span style="color:#ff9b9b;">🩹傷${injuredCnt}</span>` : ''}${retirePendingCnt > 0 ? ` ｜ <span style="color:#ffd166;">🎖️退役${retirePendingCnt}</span>` : ''}`;
    }
    const p0Strip = document.getElementById('hudP0AlertStrip');
    if (p0Strip) {
      p0Strip.innerHTML = p0Alerts.length > 0
        ? `<div style="margin-top:4px;padding:3px 7px;background:rgba(120,24,24,0.94);color:#ffe8e8;border:1px solid #f85149;border-radius:5px;font-size:11px;">🚨 <b>P0</b>：${p0Alerts.map((a) => a.text).join(' ｜ ')}</div>`
        : '';
    }

    strip.innerHTML = `
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11.5px;">
        <span class="status-pill" style="background:#2b2118;color:#ffd980;border-color:#cfa04c;">📅 第 <b>${gs.day}</b> 天(距月結 <b>${bill.daysUntilPayday}</b> 天)</span>
        <span class="status-pill">🏅 R${gs.rank}【${bill.rankTitle}】<b>${gs.rank_points}</b>/100</span>
        <span class="status-pill" title="阿福與梅姨自有配房不佔床位；可於宿舍館買斷擴建至 60 床">🛏️ <b>${bedInfo.occupied}</b>/${bedInfo.beds}床</span>
        <span class="status-pill" title="會長每日可親自頂替 1 個空後勤崗（最低效率、不可當導師）">👤 代班 <b>${proxyRem}</b>/1</span>
        <span class="status-pill" title="月薪 ${bill.salaries} + 維持費 ${bill.upkeep}${bill.firstCycleHalf ? ' (首期減半)' : ''}">💰 月結 <b>${bill.totalDue}</b>能</span>
        <span class="status-pill">🧪 <b>${bagCnt}</b>/15</span>
        ${injuredCnt > 0 ? `<span class="status-pill" style="background:#6e2222;color:#ffe2e2;">🩹 傷 ${injuredCnt}</span>` : ''}
        ${retirePendingCnt > 0 ? `<button id="btnQuickRetireAlert" class="pixel-btn sm gold" style="background:#8f3a1d;color:#fff;padding:2px 7px;">🎖️ 退役待批 ${retirePendingCnt}</button>` : ''}
        ${gs.debt_warning ? `<span class="status-pill" style="background:#8f1d1d;color:#fff;">🚨 負債 ${gs.debt_days}/10天</span>` : ''}
        ${canPromote ? `<button id="btnQuickPromoteRank" class="pixel-btn sm gold" style="padding:2px 7px;">⬆️ 晉升評級</button>` : ''}
      </div>
    `;

    document.getElementById('btnOpenDemoCert')?.addEventListener('click', openDemoCertificateModal);
    document.getElementById('btnQuickRetireAlert')?.addEventListener('click', () => openGuildHallModal('logistics'));
    document.getElementById('btnQuickPromoteRank')?.addEventListener('click', () => {
      const r = manualPromoteGuildHallRank(vault, gs, cfg);
      if (r.ok) {
        saveGameProgress();
        renderTown();
      }
    });
    const nextDayBtn = document.getElementById('btnQuickNextDay');
    if (nextDayBtn && !nextDayBtn._bound) {
      nextDayBtn._bound = true;
      nextDayBtn.addEventListener('click', () => {
        advanceGuildHallDays(vault, getGuildRoster(), getPlayerSquad(), getReserveSquad(), 'single', getMaxNakedCap(), cfg);
        checkPrDossierDelivery(getSynced());
        saveGameProgress();
        renderTown();
      });
    }
    const bedBtn = document.getElementById('btnQuickBedroomRest');
    if (bedBtn && !bedBtn._bound) {
      bedBtn._bound = true;
      bedBtn.addEventListener('click', () => {
        const r = advanceGuildHallDays(vault, getGuildRoster(), getPlayerSquad(), getReserveSquad(), 'bedroom', getMaxNakedCap(), cfg);
        const delivered = checkPrDossierDelivery(getSynced());
        saveGameProgress();
        renderTown();
        const banner = document.getElementById('townBanner');
        if (banner && !delivered && r.days_slept !== undefined) {
          banner.textContent = `🛏️ 會長房快轉休整了 ${r.days_slept} 天（目前第 ${gs.day} 天，停下原因：${r.stop_reason}）。`;
        }
      });
    }
    const hallBtn = document.getElementById('btnQuickOpenHall');
    if (hallBtn && !hallBtn._bound) {
      hallBtn._bound = true;
      hallBtn.addEventListener('click', () => openGuildHallModal('logistics'));
    }
  }

  const ROOM_FOCUS_TITLES = {
    mentor: '🎓 駐館導師室（軌 A 特訓 × 跨系絕學親授）',
    alchemy: '⚗️ 魔導煉藥房（15 瓶遠征行囊 × 會長代班）',
    infirmary: '🩹 公會醫務室（負傷靜養照護 × 梅姨交接）',
    pr: '🕵️ 情報部（15 人人才招募委託 × NPC 外交 × 阿福交接）',
    front_desk: '🛎️ 公會接待前台（對外訪客窗口｜功能日後實裝）',
    tavern: '🚪 邊境城鎮外出區（酒館酒會 × 賭場 × 大街預告）',
    dorm: '🛏️ 公會後院宿舍館（床位擴建 12 → 60 床）',
    commissions: '📜 城鎮素質擲骰委託看板（1–3 人留守）',
    payday: '💰 會長書桌（15 人人才名簿 × 30 日月結與晉升）',
    simboard: '♟️ 會長房間・10 槽對戰模擬棋盤（0 損耗推演）',
    social: '💬 公會人際羈絆與編年史（含除錯包匯出）',
  };

  function openGuildHallModal(tab = 'logistics', roomFocus = null) {
    activeRoomFocus = roomFocus;
    if (['commissions', 'payday', 'simboard', 'social'].includes(roomFocus)) {
      activeTab = roomFocus;
    } else if (roomFocus) {
      activeTab = 'logistics';
    } else {
      activeTab = tab;
    }
    renderGuildHallModal();
    document.getElementById('guildHallModal')?.classList.add('open');
  }

  function renderGuildHallModal() {
    const vault = getGuildVault();
    const gs = getSynced();
    const activeFieldSet = new Set([...getPlayerSquad(), ...getReserveSquad()].map((h) => h.id));

    const tabsWrap = document.getElementById('guildHallTabs');
    if (tabsWrap) {
      tabsWrap.style.display = activeRoomFocus ? 'none' : 'flex';
    }
    const titleEl = document.querySelector('#guildHallModal .event-title');
    if (titleEl) {
      titleEl.textContent = activeRoomFocus && ROOM_FOCUS_TITLES[activeRoomFocus]
        ? ROOM_FOCUS_TITLES[activeRoomFocus]
        : '🏛️ 公會五大後勤・城鎮委託・30 日月結與模擬棋盤';
    }

    document.querySelectorAll('#guildHallTabs .gambit-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.ghtab === activeTab);
    });
    const walletEl = document.getElementById('guildHallWalletBar');
    if (walletEl) walletEl.innerHTML = renderCrystalWalletBarHtml(vault);

    const modalCard = document.querySelector('#guildHallModal .event-book, #guildHallModal .modal-card');
    if (modalCard) {
      if (activeTab === 'social') {
        modalCard.style.width = 'min(1180px, 95vw)';
        modalCard.style.maxWidth = '95vw';
      } else {
        modalCard.style.width = '';
        modalCard.style.maxWidth = '';
      }
    }
    const body = document.getElementById('guildHallBody');
    if (!body) return;

    if (activeTab === 'logistics') {
      const eligibleStaff = gs.roster.filter((m) => !activeFieldSet.has(m.id));
      const bs = getResidentBlacksmithForgeModifiers(gs, 25, cfg);
      const alchemist = gs.roster.find((m) => m.role === 'alchemy' && !m.injured) || null;
      const alchProxyChk = canUseGmProxy(gs, 'alchemy', cfg);
      const mentor = gs.roster.find((m) => m.role === 'mentor' && !m.injured && !m.founder_staff) || null;
      const trainees = gs.roster.filter((m) => m.role === 'trainee' && !m.injured && !m.founder_staff).slice(0, 3);
      const prOfficer = gs.roster.find((m) => m.role === 'pr' && !m.injured) || null;
      const prOdds = calcPrRecruitOdds(gs.rank, prOfficer);
      const bedInfo = getDormBedInfo(gs, cfg);
      const bagCnt = getPotionBagCount(gs);
      const ar = cfg.alchemy_and_rift;
      const proxyRem = gs.gm_proxy_used_today ? 0 : 1;

      // Initialize selectable party attendees (default: all hall/town members with strain > 0, or first 4)
      const hallPartyPool = gs.roster.filter((m) => !m.deployed_today);
      if (!Array.isArray(selectedPartyIds)) {
        const stressed = hallPartyPool.filter((m) => (m.strain || 0) > 0).map((m) => m.id);
        selectedPartyIds = stressed.length >= 2
          ? stressed
          : hallPartyPool.slice(0, Math.min(8, hallPartyPool.length)).map((m) => m.id);
      } else {
        selectedPartyIds = selectedPartyIds.filter((id) => hallPartyPool.some((m) => m.id === id));
      }
      const dynamicPartyCost = calcPartyCost(gs.rank, selectedPartyIds.length, cfg);
      const rankPricing = cfg.economy.party_pricing_by_rank?.[String(clamp(gs.rank, 1, 7))] || { base_fee: 10, per_head: 4 };

      const retireCardsHtml = (gs.pending_retirements || []).length > 0 ? `
        <div style="margin-bottom:10px;padding:9px 11px;background:#fff1e6;border:2px solid #c95b2c;border-radius:7px;font-size:12px;">
          <div style="font-weight:bold;color:#8a2c0d;margin-bottom:6px;">🎖️ 冒險者退役申請待會長批示（裝備離隊皆 100% 自動歸庫）：</div>
          ${(gs.pending_retirements || []).map((rt) => {
            const mObj = gs.roster.find((x) => x.id === rt.memberId);
            const liveHonorCost = mObj ? calcSeverance(mObj, cfg) : rt.honorBonusCost;
            return `
              <div style="padding:6px 8px;background:#fffaf4;border:1px solid #e2b89b;border-radius:6px;margin-bottom:5px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <div>
                  <b>${rt.memberName}</b> ${rt.forced ? '<span style="color:#b82525;font-weight:bold;">（職涯燃盡・強制退役）</span>' : '<span style="color:#8a5212;">（萌生退意）</span>'}
                  <div style="font-size:11px;color:#6b5539;">功績 ${mObj?.merit || 0} ｜ 榮退金 <b>${liveHonorCost}</b> 能 ${!rt.forced ? `｜ 慰留獎金 <b>${rt.retainBonusCost}</b> 能` : ''}</div>
                </div>
                <div style="display:flex;gap:5px;flex-wrap:wrap;">
                  <button class="pixel-btn sm gold gh-retire-act" data-mid="${rt.memberId}" data-act="honor_retire">① 體面榮退(${liveHonorCost}能)</button>
                  <button class="pixel-btn sm gh-retire-act" data-mid="${rt.memberId}" data-act="refuse_kick" title="0 材料送客，全團 strain+12（摯友+25）">② 薄情拒付(0能)</button>
                  ${rt.canRetainBonus ? `<button class="pixel-btn sm gh-retire-act" data-mid="${rt.memberId}" data-act="bonus_stay">③ 破財挽留(${rt.retainBonusCost}能|30天)</button>` : ''}
                  ${rt.canTransferLogistics ? `<button class="pixel-btn sm gh-retire-act" data-mid="${rt.memberId}" data-act="transfer_logistics" title="0 材料永久轉居館內後勤／導師，不可再出戰（45 天冷卻）">④ 轉調後勤(0能|禁出戰)</button>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : '';

      const roleRows = eligibleStaff.map((m) => {
        const founderNote = m.founder_staff ? `（首月老後勤｜第30天期滿或接班即告老還鄉｜不佔床）` : '';
        const lockNote = m.locked_from_combat ? ' <span style="color:#5b21b6;font-weight:bold;">[退居二線]</span>' : '';
        const inhSk = m.inherited_skill_id ? SKILL_LIBRARY.find((s) => s.id === m.inherited_skill_id) : null;
        const inhNote = inhSk ? ` <span style="color:#6d28d9;font-weight:bold;">🌟絕學:${inhSk.name}</span>` : '';
        const tag = m.founder_staff ? founderNote : `（總和 ${getNakedStatSum(m)}｜壓 ${m.strain}）`;
        const profStr = `鍛${m.forge_prof || 0} / 藥${m.alchemy_prof || 0} / 醫${m.medic_prof || 0} / 關${m.pr_prof || 0}`;
        const opts = Object.entries(ROLE_LABELS).map(([rk, lbl]) => {
          const dis = m.founder_staff && (rk === 'mentor' || rk === 'trainee') ? 'disabled' : '';
          return `<option value="${rk}" ${m.role === rk ? 'selected' : ''} ${dis}>${lbl}</option>`;
        }).join('');
        return `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 8px;background:#faf4e6;border:1px solid #d5c2a0;border-radius:6px;font-size:12px;">
            <div>
              <b>${m.name}</b>${lockNote}${inhNote} <span style="color:#6b5539;">${tag}</span>
              ${m.injured ? `<span style="color:#b83232;font-weight:bold;">🩹 靜養剩 ${m.injury_days} 天</span>` : ''}
              <div style="font-size:11px;color:#7a6244;">STR ${m.baseStats.STR} / CON ${m.baseStats.CON} / MAG ${m.baseStats.MAG} / PER ${m.baseStats.PER} / CHA ${m.baseStats.CHA} ｜ 熟練：${profStr}</div>
            </div>
            <select class="pixel-select gh-role-sel" style="min-width:128px;white-space:nowrap;flex-shrink:0;" data-mid="${m.id}" ${m.injured ? 'disabled' : ''}>${opts}</select>
          </div>
        `;
      }).join('');

      const recipeOpts = Object.entries(ar.recipes).map(([rid, r]) => {
        const note = rid === 'potion_stamina_tonic'
          ? '（⚠️ 出異界精力歸零＋透支壓力+6/瓶）'
          : (r.t8_only ? '（限定 T8 神話結晶）' : '');
        return `<option value="${rid}">${r.name}${note}</option>`;
      }).join('');

      const potionChips = gs.potions.length === 0
        ? '<span style="color:#7a6244;font-size:12px;">目前行囊無藥水</span>'
        : gs.potions.map((p) => {
            const rName = ar.recipes[p.id]?.name || p.id;
            return `<span class="status-pill" style="background:#efe3c8;color:#3a2812;">🧪 T${p.tier} ${rName} ×<b>${p.qty}</b></span>`;
          }).join(' ');

      // Mentor room & skill inheritance UI
      let mentorCardBody = '';
      if (!mentor) {
        mentorCardBody = `
          <div style="padding:6px 8px;background:#ece6da;color:#7a6d5a;border:1px dashed #b5a68e;border-radius:5px;font-size:11.5px;">
            🚫 <b>目前無駐館導師（會長不可代班此崗位）</b>：需於左側指派 1 名隊內冒險者擔任【🎓 導師授課】，方可啟動每日追趕特訓與跨系【絕學親授】（單系門檻 -25／雙系門檻 -30，終身限學 1 招）。
          </div>
        `;
      } else {
        const teachable = getMentorNativeTeachableSkills(mentor);
        const mentorSum = getNakedStatSum(mentor);
        const traineeHtml = trainees.length === 0
          ? '<div style="font-size:11.5px;color:#7a6244;">請於左側將 1～3 名未負傷成員設為【📘 隨堂受訓】以開始授課與傳授絕學。</div>'
          : trainees.map((stu) => {
              const stuSum = getNakedStatSum(stu);
              const capLim = Math.min(mentorSum, stu.total_potential_cap, getMaxNakedCap());
              const graduated = stuSum >= capLim;
              if (stu.inherited_skill_id) {
                const learnedSk = SKILL_LIBRARY.find((s) => s.id === stu.inherited_skill_id);
                return `<div style="padding:5px 7px;background:#f3ebff;border:1px solid #b794f4;border-radius:5px;font-size:11.5px;">
                  <b>${stu.name}</b>（裸體 ${stuSum}/${capLim}）｜🌟 已習得終身親授絕學：<b>《${learnedSk?.name || stu.inherited_skill_id}》</b>（終身唯一鎖定）
                </div>`;
              }
              const selId = stu.inherit_target_skill_id || '';
              let statusHint = '未指定傳授招式（純領特訓 XP）';
              if (selId) {
                const skObj = SKILL_LIBRARY.find((s) => s.id === selId);
                const req = skObj ? getSkillReqThreshold(skObj) : null;
                if (req && req.mode !== 'none') {
                  const redReq = calcReducedInheritedThreshold(req.mode, req.threshold, cfg);
                  const mVal = req.stats.reduce((s, k) => s + Number(mentor.baseStats[k] || 0), 0);
                  const tVal = req.stats.reduce((s, k) => s + Number(stu.baseStats[k] || 0), 0);
                  if (graduated) {
                    statusHint = `⚠️ 已達本階段出師上限（${capLim}），需提高樓層上限或換更高導師方可繼續累計`;
                  } else if (tVal < redReq) {
                    statusHint = `🔒 學員需裸體 ${req.stats.join('+')} ≥ <b>${redReq}</b>（原 ${req.threshold}，目前 ${tVal}）始計傳授日`;
                  } else {
                    const mB = clamp((mVal - req.threshold) * 0.005, 0, 0.12);
                    const tB = clamp((tVal - redReq) * 0.005, 0, 0.13);
                    const probPct = Math.round(clamp(0.05 + mB + tB, 0.05, 0.30) * 100);
                    statusHint = `✅ 有效特訓累計 <b>${(stu.inherit_active_days || 0) % 5} / 5</b> 日（滿5日擲骰率 <b>${probPct}%</b>）`;
                  }
                }
              }
              const skOpts = `<option value="">-- 選擇預定傳授招式（共 ${teachable.length} 招原生技） --</option>` +
                teachable.map((sk) => {
                  const req = getSkillReqThreshold(sk);
                  const red = calcReducedInheritedThreshold(req.mode, req.threshold, cfg);
                  return `<option value="${sk.id}" ${sk.id === selId ? 'selected' : ''}>【${sk.name}】折減門檻 ${req.stats.join('+')}≥${red} (原${req.threshold})</option>`;
                }).join('');
              return `<div style="padding:5px 7px;background:#faf4e6;border:1px solid #cbb692;border-radius:5px;font-size:11.5px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                  <span><b>${stu.name}</b>（裸體 ${stuSum}/${capLim}）</span>
                  <select class="pixel-select gh-inherit-sel" data-stuid="${stu.id}" style="max-width:250px;font-size:11px;">${skOpts}</select>
                </div>
                <div style="margin-top:3px;color:#5c3a16;">${statusHint}</div>
              </div>`;
            }).join('');
        mentorCardBody = `
          <div style="font-size:11.5px;color:#4a351d;margin-bottom:5px;">駐館導師：<b>${mentor.name}</b>（裸體總和 ${mentorSum}｜可親授原生技 ${teachable.length} 招，二手絕學禁轉傳）</div>
          <div style="display:flex;flex-direction:column;gap:5px;">${traineeHtml}</div>
        `;
      }

      const npcRows = (gs.npc_guilds || []).map((ng) => {
        const tier = getNpcDiplomacyTier(ng.relation);
        return `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 8px;background:#fcf7ec;border:1px dashed #cbb692;border-radius:5px;font-size:12px;">
            <div><b>${ng.name}</b>（${ng.style}）｜好感：<b>${ng.relation}</b>（${tier}）</div>
            <button class="pixel-btn sm gh-npc-gift" data-npcid="${ng.id}">🎁 贈禮交好（耗 T1×15｜好感+12）</button>
          </div>
        `;
      }).join('');

      const forgeStatusLine = bs.blacksmith
        ? `駐守鐵匠：<b>${bs.blacksmith.name}</b>（綜合分 ${bs.forgeScore}｜熟練 ${bs.forgeProf}/20）➔ 鍛造省料 <b>-${Math.round(bs.costDiscountPct * 100)}%</b>（25 能 ➔ <b>${bs.discountedEnergy}</b> 能）`
        : bs.isGmProxyEligible
          ? `<span style="color:#7a4308;">👤 無人駐守 ➔ 可於【魔導作坊】啟用<b>會長親自代班（今日剩餘 ${proxyRem}/1，最低效率：0% 省料／0% 降階保護）</b></span>`
          : `<span style="color:#a82323;">⚠️ 無人駐守且今日會長代班額度（0/1）已用於他處，請隔日再試或指派專職鐵匠！</span>`;

      const alchTierHtml = alchemist
        ? [1, 2, 3, 4, 5, 6, 7, 8].map((t) => `<option value="${t}">T${t} 階</option>`).join('')
        : `<option value="1" selected>T1 階（會長代班限定）</option>` + [2, 3, 4, 5, 6, 7, 8].map((t) => `<option value="${t}" disabled>T${t} 階（需專職煉藥師）</option>`).join('');

      const brewBtnLabel = alchemist
        ? '⚗️ 專才煉製入袋'
        : alchProxyChk.allowed
          ? `⚗️ 會長親自代班（今日剩 ${proxyRem}/1｜鎖 T1 單產）`
          : '🚫 今日會長代班已用罄（需指派煉藥師）';
      const brewBtnDisabled = (!alchemist && !alchProxyChk.allowed) ? 'disabled' : '';

      const dormUpgradeBtn = bedInfo.nextLevel
        ? `<button id="btnGhUpgradeDorm" class="pixel-btn sm gold" ${(gs.rank < bedInfo.nextLevel.req_rank) ? 'disabled' : ''}>
             🏗️ 擴建至 ${bedInfo.nextLevel.beds} 床（耗 ${bedInfo.nextLevel.cost_mat} 能${gs.rank < bedInfo.nextLevel.req_rank ? `｜需 Rank ${bedInfo.nextLevel.req_rank}` : ''}）
           </button>`
        : '<span style="font-size:11px;color:#2d6a2e;font-weight:bold;">✅ 已達 60 床技術上限</span>';

      const partyAttendeeChips = hallPartyPool.map((m) => {
        const picked = selectedPartyIds.includes(m.id);
        return `<label style="display:inline-flex;align-items:center;gap:3px;padding:2px 6px;border-radius:4px;border:1px solid ${picked ? '#c9922c' : '#cbb692'};background:${picked ? '#fff3cf' : '#faf4e6'};cursor:pointer;font-size:11px;">
          <input type="checkbox" class="gh-party-chk" data-mid="${m.id}" ${picked ? 'checked' : ''} />
          ${m.name}<small style="color:#7a6244;">(壓${m.strain || 0})</small>
        </label>`;
      }).join('');

      const dormCardHtml = `
        <div style="padding:8px 10px;background:#f6ecd6;border:1.5px solid #8c6d46;border-radius:6px;font-size:12px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div>
            <b>🛏️ 公會宿舍（Lv.${bedInfo.level} ${bedInfo.label}）</b>：目前床位 <b>${bedInfo.occupied} / ${bedInfo.beds}</b> 床
            <div style="font-size:11px;color:#6b5539;">（阿福與梅姨自有配房不佔床位；按需買斷擴建，最高 60 床硬頂；走進宿舍館點床鋪可直接指定床主）</div>
          </div>
          ${dormUpgradeBtn}
        </div>
      `;
      const forgeCardHtml = `
        <div style="padding:8px 10px;background:#f6ecd6;border:1.5px solid #cfa04c;border-radius:6px;font-size:12px;">
          <b>🔨 內建鍛造房即時紅利</b>（直連魔導作坊）：<br/>
          ${forgeStatusLine}
        </div>
      `;
      const curTents = typeof vault.tents === 'number' ? vault.tents : 2;
      const curBeacons = typeof vault.beacons === 'number' ? vault.beacons : 1;
      const alchemyCardHtml = `
        <div style="padding:8px 10px;background:#f6ecd6;border:1.5px solid #8c6d46;border-radius:6px;font-size:12px;">
          <div style="font-weight:bold;margin-bottom:4px;">⚗️ 魔導煉藥房（遠征 15 瓶硬上限：<b>${bagCnt} / 15</b>）</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
            <select id="ghAlchRecipe" class="pixel-select" style="flex:1;min-width:145px;">${recipeOpts}</select>
            <select id="ghAlchTier" class="pixel-select">${alchTierHtml}</select>
            <button id="btnGhBrew" class="pixel-btn sm gold" ${brewBtnDisabled}>${brewBtnLabel}</button>
          </div>
          <div id="ghAlchMsg" style="font-size:11.5px;color:#7a3e10;margin-bottom:4px;"></div>
          <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px;">${potionChips}</div>
          <div style="padding-top:7px;border-top:1px dashed #cbb692;display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <span>🎒 <b>遠征野外補給庫存</b>：⛺ 帳篷 <b>${curTents}</b> ｜ 🌀 傳送信標 <b>${curBeacons}</b></span>
            <div style="display:flex;gap:5px;">
              <button id="btnGhBuyTent" class="pixel-btn sm">🛒 補帳篷 (8能)</button>
              <button id="btnGhBuyBeacon" class="pixel-btn sm">🛒 補信標 (25能)</button>
            </div>
          </div>
        </div>
      `;
      const mentorCardHtml = `
        <div style="padding:8px 10px;background:#f6ecd6;border:1.5px solid #7c5c99;border-radius:6px;font-size:12px;">
          <div style="font-weight:bold;margin-bottom:4px;color:#42275a;">🎓 駐館導師室（軌 A 特訓 × 跨系絕學親授）</div>
          ${mentorCardBody}
        </div>
      `;
      const MAX_DEPT_SEATS = 3;
      const injuredList = [...gs.roster.filter((m) => m.injured)].sort((a, b) => (b.injury_days || 0) - (a.injury_days || 0));
      const medicStaff = gs.roster.filter((m) => m.role === 'infirmary' && !m.injured);
      const prStaff = gs.roster.filter((m) => m.role === 'pr' && !m.injured);
      const alchStaff = gs.roster.filter((m) => m.role === 'alchemy' && !m.injured);
      const mentorStaff = gs.roster.filter((m) => m.role === 'mentor' && !m.injured && !m.founder_staff);
      const medicCap = medicStaff.length * 4;
      const totalBedSlots = Math.max(4, injuredList.length);
      const bedCardsHtml = Array.from({ length: totalBedSlots }, (_, idx) => {
        const p = injuredList[idx] || null;
        if (!p) {
          return `<div style="padding:7px 9px;background:#faf6ec;border:1px dashed #cbb692;border-radius:6px;font-size:11.5px;color:#8a775d;">🛏️ <b>#${idx + 1} 號病床</b>｜空床待機</div>`;
        }
        const cared = idx < medicCap;
        const nurse = cared ? medicStaff[Math.floor(idx / 4)] : null;
        return `
          <div style="padding:7px 9px;background:${cared ? '#eef9f4' : '#fff7eb'};border:1.5px solid ${cared ? '#3da57c' : '#d97706'};border-radius:6px;font-size:11.5px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <b>🛏️ #${idx + 1} 號病床｜${p.name}</b>
              <span style="font-weight:bold;color:${cared ? '#1f6f50' : '#b45309'};">剩餘靜養 ${p.injury_days} 天</span>
            </div>
            <div style="margin-top:3px;font-size:11px;color:${cared ? '#2b6a4e' : '#92400e'};">
              ${cared
                ? `🩺 <b>專人照護中</b>（由 ${nurse?.name || '醫護'} 照看｜享縮時減費）`
                : '⏳ <b>無人照看</b>（自然靜養，恢復較慢；指派更多醫護可加快康復）'}
            </div>
          </div>
        `;
      }).join('');

      const infirmaryCardHtml = `
        <div style="padding:10px 12px;background:#f6ecd6;border:1.5px solid #58b896;border-radius:6px;font-size:12px;">
          <div style="font-weight:bold;margin-bottom:6px;color:#1f5c45;">
            🩹 醫務室病床動態（駐守醫護：<b>${medicStaff.length}/${MAX_DEPT_SEATS}</b> 人｜可專責照護 <b>${medicCap}</b> 張病床）
          </div>
          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px;">${bedCardsHtml}</div>
        </div>
      `;

      const buildDeptStaffPanelHtml = (deptRole, deptTitle, extraTraineeMode = false) => {
        const assigned = eligibleStaff.filter((m) => m.role === deptRole);
        const idlePool = eligibleStaff.filter((m) => m.role === 'idle' && !m.injured && !m.founder_staff);
        const full = assigned.length >= MAX_DEPT_SEATS;
        const coopBonusPct = Math.max(0, assigned.length - 1) * 15;
        const assignedHtml = assigned.length === 0
          ? `<div style="padding:8px;background:#f3ead6;border:1px dashed #bfa47a;border-radius:6px;font-size:11.5px;color:#7a6244;">目前無人駐守（最多可安排 ${MAX_DEPT_SEATS} 人）。</div>`
          : assigned.map((m, i) => `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 8px;background:#fffaf0;border:1.5px solid #cfa04c;border-radius:6px;font-size:12px;">
                <div>
                  <b>${m.name}</b> <span style="font-size:10.5px;color:#8a5a14;">${i === 0 ? '★主責(100%)' : '＋副手(+15%)'}</span>
                  ${m.founder_staff ? '<div style="font-size:10.5px;color:#7a6244;">首月老後勤（第30天期滿或接班即告老還鄉）</div>' : ''}
                  <div style="font-size:10.5px;color:#7a6244;">STR ${m.baseStats.STR} / CON ${m.baseStats.CON} / MAG ${m.baseStats.MAG} / PER ${m.baseStats.PER} / CHA ${m.baseStats.CHA}</div>
                </div>
                ${m.founder_staff ? '<span style="font-size:10.5px;color:#8a775d;">指派新人即交接</span>' : `<button class="pixel-btn sm gh-dept-remove" data-mid="${m.id}">✕ 調離</button>`}
              </div>
            `).join('');

        const idleHtml = idlePool.length === 0
          ? '<div style="font-size:11.5px;color:#7a6244;padding:6px;">目前沒有閒置在館的可調派成員（出征主力／其他部門駐守／負傷者不列於此）。</div>'
          : idlePool.map((m) => `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:5px 8px;background:#faf4e6;border:1px solid #d5c2a0;border-radius:6px;font-size:11.5px;">
                <div>
                  <b>${m.name}</b> <span style="color:#6b5539;">（總和 ${getNakedStatSum(m)}）</span>
                  <div style="font-size:10.5px;color:#7a6244;">CON ${m.baseStats.CON} / MAG ${m.baseStats.MAG} / PER ${m.baseStats.PER} / CHA ${m.baseStats.CHA}</div>
                </div>
                <div style="display:flex;gap:4px;">
                  <button class="pixel-btn sm gold gh-dept-assign" data-mid="${m.id}" data-role="${deptRole}" ${full ? 'disabled' : ''}>＋ 進駐</button>
                  ${extraTraineeMode ? `<button class="pixel-btn sm gh-dept-assign" data-mid="${m.id}" data-role="trainee" ${trainees.length >= 3 ? 'disabled' : ''}>📘 受訓</button>` : ''}
                </div>
              </div>
            `).join('');

        const traineeSec = extraTraineeMode ? `
          <div style="margin-top:8px;font-weight:bold;color:#42275a;font-size:12px;">📘 隨堂受訓學員（${trainees.length} / 3 人）</div>
          <div style="display:flex;flex-direction:column;gap:4px;margin-top:4px;">
            ${trainees.length === 0
              ? '<div style="font-size:11px;color:#7a6244;">尚未安排受訓學員</div>'
              : trainees.map((t) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:4px 8px;background:#f3ebff;border:1px solid #b794f4;border-radius:5px;font-size:11.5px;">
                  <span><b>${t.name}</b>（裸體 ${getNakedStatSum(t)}）</span>
                  <button class="pixel-btn sm gh-dept-remove" data-mid="${t.id}">✕ 結束受訓</button>
                </div>`).join('')}
          </div>
        ` : '';

        return `
          <div>
            <div style="font-weight:bold;color:#4a351d;margin-bottom:5px;">
              ${deptTitle}（<b>${assigned.length} / ${MAX_DEPT_SEATS}</b> 人${coopBonusPct > 0 ? `｜副手協作 +${coopBonusPct}%` : ''}）
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;margin-bottom:8px;">${assignedHtml}</div>
            ${traineeSec}
            <div style="font-weight:bold;color:#5a452e;margin:8px 0 4px;font-size:12px;">➕ 可調派之閒置成員（僅顯示未排班人員）</div>
            <div style="display:flex;flex-direction:column;gap:4px;max-height:240px;overflow-y:auto;">${idleHtml}</div>
          </div>
        `;
      };
      const prOrderCost = getPrRecruitOrderCost(gs.rank);
      const prOrder = gs.pr_recruit_order || null;
      const prOrderPending = prOrder?.status === 'pending';
      const prProxyChk = canUseGmProxy(gs, 'pr', cfg);
      const canOrderRecruit = !prOrderPending && (Boolean(prOfficer) || prProxyChk.allowed);
      const prOrderBtnText = prOrderPending
        ? `⏳ 招募物色中（預計第 ${prOrder.deliver_day} 日送達會長書桌）`
        : prOfficer
          ? `📣 委託 ${prOfficer.name} 招募 15 人名簿（耗 ${prOrderCost} 能｜1 天送達書桌）`
          : prProxyChk.allowed
            ? `📣 會長親自發佈招募（15 人名簿｜耗 ${prOrderCost} 能｜1 天送達）`
            : '🚫 無公關駐守且今日會長代班已用罄';

      const liveSchedules = typeof window !== 'undefined' && typeof window.__getLiveGuildSchedules === 'function'
        ? window.__getLiveGuildSchedules()
        : [];
      const atTavernNow = liveSchedules.filter((s) => s.location === 'outside_tavern');
      const atCasinoNow = liveSchedules.filter((s) => s.location === 'outside_casino');
      const liveRelaxHtml = (atTavernNow.length + atCasinoNow.length) > 0
        ? `<div style="margin-bottom:8px;padding:6px 8px;background:#fff8e6;border:1px solid #cfa04c;border-radius:5px;font-size:11.5px;color:#4a351d;">
            ${atTavernNow.length > 0 ? `<div>🍺 <b>此刻正在邊境酒館小酌</b>：${atTavernNow.map((s) => s.name).join('、')}</div>` : ''}
            ${atCasinoNow.length > 0 ? `<div>🎲 <b>此刻正在邊境賭場試手氣</b>：${atCasinoNow.map((s) => s.name).join('、')}</div>` : ''}
          </div>`
        : '<div style="margin-bottom:8px;font-size:11.5px;color:#7a6244;">（此刻暫無團員單獨溜來酒館或賭場，壓力升高或傍晚閒置時將自主前來放鬆。）</div>';

      const partyRelaxLogs = [...(gs.chronicle_history || [])]
        .reverse()
        .flatMap((d) => (d.entries || []).filter((e) => /酒館|賭場|放鬆|酒會/.test(e.text)).map((e) => `D${d.day} ${e.text}`))
        .slice(0, 6);
      const partyCardHtml = `
        <div style="display:flex;flex-direction:column;gap:10px;font-size:12px;">
          <div style="padding:10px 12px;background:#f6ecd6;border:1.5px solid #8c6d46;border-radius:6px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
              <b>🍻 邊境酒館：自選名單慶功酒會（包場 ${rankPricing.base_fee} + 每人 ${rankPricing.per_head} 能）</b>
              <div style="display:flex;gap:4px;">
                <button id="btnGhPartySelectAll" class="pixel-btn sm">全選在館</button>
                <button id="btnGhPartySelectStress" class="pixel-btn sm">僅選有壓力</button>
                <button id="btnGhHoldParty" class="pixel-btn sm gold" ${(gs.party_cooldown_left > 0 || selectedPartyIds.length < 2) ? 'disabled' : ''}>
                  🍻 開桌（${gs.party_cooldown_left > 0 ? `CD ${gs.party_cooldown_left}天` : `${selectedPartyIds.length}人｜耗 ${dynamicPartyCost} 能`}）
                </button>
              </div>
            </div>
            <div style="font-size:11px;color:#6b5539;margin-bottom:6px;">（最少 2 人出席；出席者 strain -15 且兩兩結算情誼+3／心門+3／醋意-10，未受邀者 0 懲罰）</div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;max-height:92px;overflow-y:auto;margin-bottom:8px;">${partyAttendeeChips}</div>
            ${liveRelaxHtml}
            <div style="font-weight:bold;color:#5a452e;margin-bottom:4px;">📖 近期外部放鬆動態（團員自費零用錢，不扣公會結晶）</div>
            <div style="background:#faf4e6;border:1px solid #d6c3a3;border-radius:5px;padding:6px 8px;font-size:11.5px;color:#5a452e;max-height:96px;overflow-y:auto;">
              ${partyRelaxLogs.length > 0 ? partyRelaxLogs.map((l) => `<div style="padding:2px 0;border-bottom:1px dashed #e2d2b5;">${l}</div>`).join('') : '近期尚無團員前往酒館或賭場的紀錄（休整與推進天數後將自動寫入）。'}
            </div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
            <div style="padding:8px 10px;background:#efe6d5;border:1.5px dashed #9e8259;border-radius:6px;color:#5a452e;">
              <div style="font-weight:bold;margin-bottom:3px;">🍺 邊境酒館（實景室內）</div>
              <div style="font-size:11px;">🚧 <b>尚未實裝</b>：預計製作可走入互動的酒館室內與各路邊境客人。</div>
            </div>
            <div style="padding:8px 10px;background:#efe6d5;border:1.5px dashed #9e8259;border-radius:6px;color:#5a452e;">
              <div style="font-weight:bold;margin-bottom:3px;">🎲 邊境賭場（實景與小遊戲）</div>
              <div style="font-size:11px;">🚧 <b>尚未實裝</b>：預計開放賭場實景與會長消遣小遊戲。</div>
            </div>
            <div style="padding:8px 10px;background:#efe6d5;border:1.5px dashed #9e8259;border-radius:6px;color:#5a452e;">
              <div style="font-weight:bold;margin-bottom:3px;">🌇 邊境大街（約會與市集）</div>
              <div style="font-size:11px;">🚧 <b>尚未實裝</b>：預計開放城鎮大街供情侶／曖昧對象外出約會。</div>
            </div>
          </div>
        </div>
      `;

      const prCardHtml = `
        <div style="padding:8px 10px;background:#f6ecd6;border:1.5px solid #8c6d46;border-radius:6px;font-size:12px;">
          <div style="padding:8px 10px;background:#fff8e6;border:1.5px solid #cfa04c;border-radius:6px;margin-bottom:8px;">
            <div style="font-weight:bold;color:#4a351d;margin-bottom:4px;">📜 公關室主動招募（15 人人才名簿 × 3 頁翻閱）</div>
            <div style="font-size:11.5px;color:#5a452e;margin-bottom:6px;">
              付款後由公關官外出物色，<b>1 天後</b>將整理好的 <b>15 人應徵名簿</b>送至【會長房間 ➔ 會長書桌】供少爺翻閱簽約。<br/>
              當前 Rank ${gs.rank} 預估抽率：<b>S ${Number(prOdds.S || 0).toFixed(1)}%</b> ｜ <b>A ${Number(prOdds.A || 0).toFixed(1)}%</b> ｜ B ${Number(prOdds.B || 0).toFixed(1)}% ｜ C ${Number(prOdds.C || 0).toFixed(1)}% ｜ D ${Number(prOdds.D || 0).toFixed(1)}%
            </div>
            <button id="btnGhPrRecruitOrder" class="pixel-btn sm gold" ${canOrderRecruit ? '' : 'disabled'}>${prOrderBtnText}</button>
          </div>
          <div style="font-weight:bold;margin-bottom:4px;">🤝 邊境 NPC 公會外交（駐守：${prOfficer ? prOfficer.name : '無人/會長代班 Tier 1 迷霧'}）</div>
          <div style="display:flex;flex-direction:column;gap:4px;">${npcRows}</div>
        </div>
      `;

      if (activeRoomFocus === 'dorm') {
        body.innerHTML = `<div style="display:flex;flex-direction:column;gap:10px;">${dormCardHtml}</div>`;
      } else if (activeRoomFocus === 'tavern') {
        body.innerHTML = `<div style="display:flex;flex-direction:column;gap:10px;">${partyCardHtml}</div>`;
      } else if (activeRoomFocus === 'mentor') {
        body.innerHTML = `
          <div style="display:grid;grid-template-columns:1fr 1.15fr;gap:12px;">
            ${buildDeptStaffPanelHtml('mentor', '🎓 駐館導師編制', true)}
            <div>${mentorCardHtml}</div>
          </div>
        `;
      } else if (activeRoomFocus === 'alchemy') {
        body.innerHTML = `
          <div style="display:grid;grid-template-columns:1fr 1.15fr;gap:12px;">
            ${buildDeptStaffPanelHtml('alchemy', '⚗️ 魔導煉藥房編制', false)}
            <div>${alchemyCardHtml}</div>
          </div>
        `;
      } else if (activeRoomFocus === 'infirmary') {
        body.innerHTML = `
          <div style="display:grid;grid-template-columns:1fr 1.15fr;gap:12px;">
            ${buildDeptStaffPanelHtml('infirmary', '🩹 醫務室駐守醫護', false)}
            <div>${infirmaryCardHtml}</div>
          </div>
        `;
      } else if (activeRoomFocus === 'front_desk') {
        body.innerHTML = `
          <div style="padding:14px 16px;background:#faf4e6;border:2px dashed #cfa04c;border-radius:8px;font-size:12.5px;color:#4a351d;line-height:1.7;">
            <div style="font-size:15px;font-weight:bold;margin-bottom:6px;">🛎️ 公會接待前台（1 人編制｜無人時會長可親自客串站櫃檯）</div>
            <div style="margin-bottom:8px;color:#8a4f12;">🚧 <b>已預留大廳正門實體櫃檯位置，以下五大活體訪客功能將於後續版本實裝：</b></div>
            <ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px;">
              <li><b>📜 限時急件委託</b>：農夫／商隊／貴族親自走進公會拜託高報酬特別單。</li>
              <li><b>🛒 流浪商人上門兜售</b>：不定期販售打折帳篷、傳送信標、稀有藥材或收購裝備。</li>
              <li><b>🙋 毛遂自薦的流浪冒險者</b>：偶爾有冒險者自己走進前台求職，會長可現場面試決定是否收編。</li>
              <li><b>🤝 NPC 公會使者上門</b>：友善公會送禮換補給、敵對公會下戰帖與當面談判。</li>
              <li><b>🎭 城鎮日常小插曲</b>：酒館報信、晉升賀禮等活體公會日常事件。</li>
            </ul>
          </div>
        `;
      } else if (activeRoomFocus === 'pr') {
        body.innerHTML = `
          ${retireCardsHtml}
          <div style="display:grid;grid-template-columns:1fr 1.15fr;gap:12px;">
            ${buildDeptStaffPanelHtml('pr', '🕵️ 情報部駐守人員', false)}
            <div>${prCardHtml}</div>
          </div>
        `;
      } else {
        body.innerHTML = `
          ${retireCardsHtml}
          <div style="display:grid;grid-template-columns:1.1fr 1.05fr;gap:12px;">
            <div style="display:flex;flex-direction:column;gap:8px;">
              ${dormCardHtml}
              <div style="font-weight:bold;color:#4a351d;">👥 留守成員與創始老後勤排班（主力 5+2 出征隊員不佔後勤室）</div>
              <div style="display:flex;flex-direction:column;gap:5px;max-height:430px;overflow-y:auto;">${roleRows}</div>
            </div>
            <div style="display:flex;flex-direction:column;gap:9px;">
              ${forgeCardHtml}
              ${alchemyCardHtml}
              ${mentorCardHtml}
              ${prCardHtml}
              ${partyCardHtml}
            </div>
          </div>
        `;
      }

      const assignMemberToRole = (mid, nextRole) => {
        const targetM = gs.roster.find((m) => m.id === mid);
        if (!targetM) return false;
        if (!targetM.founder_staff && (nextRole === 'pr' || nextRole === 'infirmary')) {
          const founderId = nextRole === 'pr' ? 'founder_butler' : 'founder_medic';
          const founderInRoster = gs.roster.find((m) => m.id === founderId && m.founder_staff);
          if (founderInRoster) {
            const ok = window.confirm(`指派新專才【${targetM.name}】進駐後，【${founderInRoster.name}】將正式告老還鄉並離開公會（免付榮退金、全團 0 離心力懲罰）。確定完成交接嗎？`);
            if (!ok) return false;
            retireFounderStaffOnReplace(gs, nextRole, cfg);
          }
        }
        // Up to 3 seats per department
        if (['mentor', 'forge', 'alchemy', 'infirmary', 'pr', 'trainee'].includes(nextRole)) {
          const currentCnt = gs.roster.filter((m) => m.id !== mid && m.role === nextRole).length;
          if (currentCnt >= MAX_DEPT_SEATS) {
            alert(`該部門已達上限（最多 ${MAX_DEPT_SEATS} 人），請先調離一位再指派！`);
            return false;
          }
        }
        targetM.role = nextRole;
        const targetH = getGuildRoster().find((h) => h.id === mid);
        if (targetH) targetH.logisticsRole = nextRole;
        saveGameProgress();
        renderGuildHallModal();
        renderTown();
        return true;
      };

      body.querySelectorAll('.gh-dept-assign').forEach((btn) => {
        btn.addEventListener('click', () => {
          assignMemberToRole(btn.dataset.mid, btn.dataset.role);
        });
      });

      body.querySelectorAll('.gh-dept-remove').forEach((btn) => {
        btn.addEventListener('click', () => {
          assignMemberToRole(btn.dataset.mid, 'idle');
        });
      });

      body.querySelectorAll('.gh-role-sel').forEach((sel) => {
        sel.addEventListener('change', (e) => {
          const ok = assignMemberToRole(e.target.dataset.mid, e.target.value);
          if (!ok) {
            const targetM = gs.roster.find((m) => m.id === e.target.dataset.mid);
            e.target.value = targetM?.role || 'idle';
          }
        });
      });

      body.querySelectorAll('.gh-inherit-sel').forEach((sel) => {
        sel.addEventListener('change', (e) => {
          const stuid = e.target.dataset.stuid;
          const skid = e.target.value || null;
          const sm = gs.roster.find((m) => m.id === stuid);
          const hero = getGuildRoster().find((h) => h.id === stuid);
          if (sm && sm.inherit_target_skill_id !== skid) {
            sm.inherit_target_skill_id = skid;
            sm.inherit_active_days = 0;
          }
          if (hero) {
            hero.inherit_target_skill_id = skid;
            hero.inherit_active_days = sm?.inherit_active_days || 0;
          }
          saveGameProgress();
          renderGuildHallModal();
        });
      });

      body.querySelectorAll('.gh-retire-act').forEach((btn) => {
        btn.addEventListener('click', () => {
          const mid = btn.dataset.mid;
          const act = btn.dataset.act;
          const mObj = gs.roster.find((m) => m.id === mid);
          if (!mObj) return;
          if (act === 'honor_retire' || act === 'bonus_stay') {
            const needCost = act === 'honor_retire'
              ? calcSeverance(mObj, cfg)
              : (gs.pending_retirements.find((p) => p.memberId === mid)?.retainBonusCost || 0);
            const wallet = syncVaultCrystals(vault);
            const plan = planCrystalPayment(wallet, needCost, 1, false);
            if (!plan.ok) {
              alert(`界門結晶能量不足（需 ${needCost} 能量）！`);
              return;
            }
            gs.gate_materials = vault.materials;
            const res = resolveRetirementDecision(gs, mid, act, cfg);
            if (!res.ok) return;
            if (needCost > 0) commitVaultCrystalPayment(vault, plan);
          } else {
            const res = resolveRetirementDecision(gs, mid, act, cfg);
            if (!res.ok) return;
            if (act === 'refuse_kick') {
              const dp = ensureDemoProgress(gs);
              dp.unpaid_kick_count = (dp.unpaid_kick_count || 0) + 1;
            }
          }
          // Sync removals / combat lock / strain back to app.js roster & squads
          const rosterArr = getGuildRoster();
          const pSq = getPlayerSquad();
          const rSq = getReserveSquad();
          if (act === 'honor_retire' || act === 'refuse_kick') {
            const rIdx = rosterArr.findIndex((h) => h.id === mid);
            if (rIdx >= 0) {
              const [removedHero] = rosterArr.splice(rIdx, 1);
              if (removedHero?.equipment) {
                for (const eq of Object.values(removedHero.equipment)) {
                  if (eq && (eq.tier || 0) >= 1) vault.inventory.push(eq);
                }
              }
            }
            const pIdx = pSq.findIndex((h) => h.id === mid);
            if (pIdx >= 0) pSq.splice(pIdx, 1);
            const bIdx = rSq.findIndex((h) => h.id === mid);
            if (bIdx >= 0) rSq.splice(bIdx, 1);
          } else if (act === 'transfer_logistics') {
            const hero = rosterArr.find((h) => h.id === mid);
            if (hero) {
              hero.locked_from_combat = true;
              hero.logistics_transfer_used = true;
            }
            const pIdx = pSq.findIndex((h) => h.id === mid);
            if (pIdx >= 0) pSq.splice(pIdx, 1);
            const bIdx = rSq.findIndex((h) => h.id === mid);
            if (bIdx >= 0) rSq.splice(bIdx, 1);
          }
          for (const h of rosterArr) {
            const sm = gs.roster.find((m) => m.id === h.id);
            if (sm) {
              h.strain = sm.strain;
              h.retire_cooldown_days = sm.retire_cooldown_days;
              h.retire_retain_count = sm.retire_retain_count;
            }
          }
          saveGameProgress();
          renderGuildHallModal();
          renderTown();
        });
      });

      document.getElementById('btnGhUpgradeDorm')?.addEventListener('click', () => {
        const nxt = bedInfo.nextLevel;
        if (!nxt) return;
        const wallet = syncVaultCrystals(vault);
        const plan = planCrystalPayment(wallet, nxt.cost_mat, 1, false);
        if (!plan.ok) {
          alert(`界門結晶能量不足（擴建至 ${nxt.beds} 床需 ${nxt.cost_mat} 能量）！`);
          return;
        }
        gs.gate_materials = vault.materials;
        const r = upgradeGuildDormitory(gs, cfg);
        if (!r.ok) return;
        commitVaultCrystalPayment(vault, plan);
        saveGameProgress();
        renderGuildHallModal();
        renderTown();
      });

      document.getElementById('btnGhBuyTent')?.addEventListener('click', () => {
        const wallet = syncVaultCrystals(vault);
        const plan = planCrystalPayment(wallet, 8, 1, false);
        if (!plan.ok) { alert('界門結晶能量不足（購買單次帳篷需 8 能量）！'); return; }
        commitVaultCrystalPayment(vault, plan);
        vault.tents = (typeof vault.tents === 'number' ? vault.tents : 2) + 1;
        gs.gate_crystals = vault.crystals;
        gs.gate_materials = vault.materials;
        saveGameProgress();
        renderGuildHallModal();
        renderTown();
      });

      document.getElementById('btnGhBuyBeacon')?.addEventListener('click', () => {
        const wallet = syncVaultCrystals(vault);
        const plan = planCrystalPayment(wallet, 25, 1, false);
        if (!plan.ok) { alert('界門結晶能量不足（購買傳送信標需 25 能量）！'); return; }
        commitVaultCrystalPayment(vault, plan);
        vault.beacons = (typeof vault.beacons === 'number' ? vault.beacons : 1) + 1;
        gs.gate_crystals = vault.crystals;
        gs.gate_materials = vault.materials;
        saveGameProgress();
        renderGuildHallModal();
        renderTown();
      });

      document.getElementById('btnGhBrew')?.addEventListener('click', () => {
        const rid = document.getElementById('ghAlchRecipe').value;
        const tier = Number(document.getElementById('ghAlchTier').value || 1);
        const r = craftGuildPotion(vault, gs, rid, tier, cfg);
        const msgEl = document.getElementById('ghAlchMsg');
        if (!r.ok) {
          const errMap = {
            bag_full_15: '❌ 遠征藥水行囊已達 15 瓶硬上限！',
            no_resident_alchemist: '❌ 請先於左側指派 1 名未負傷的【駐守煉藥】成員！',
            gm_proxy_exhausted: '❌ 今日會長代班額度（1/1）已用罄，請隔日再試或指派專職煉藥師！',
            gm_proxy_t1_only: '❌ 會長親自代班僅限煉製 T1 階藥水（單產 1 瓶）！',
            requires_t8_crystal: '❌【界門綜合秘藥】限定選擇 T8 神話結晶煉製！',
            hard_gate_not_met: `❌ 硬門檻未達標（需公會 Rank ≥ ${r.rank_req} 且煉藥師有效 MAG ≥ ${r.mag_req}）！`,
            insufficient_purity_crystals: `❌ T${r.minTier}+ 高純度界門結晶不足（需 ${r.totalEnergy} 能量，禁低打高）！`,
          };
          if (msgEl) msgEl.textContent = errMap[r.reason] || `❌ 煉製失敗：${r.reason}`;
          return;
        }
        saveGameProgress();
        renderGuildHallModal();
        renderTown();
        const m2 = document.getElementById('ghAlchMsg');
        if (m2) {
          const outDesc = r.outputs.map((o) => `T${o.tier}×${o.qty}`).join('、');
          const proxyTag = r.is_gm_proxy ? '（會長代班 0 熟練成長｜今日額度已鎖定）' : `（煉藥熟練 ${r.alchemy_prof}）`;
          m2.innerHTML = `<span style="color:#2b6e2e;font-weight:bold;">✅ 煉製完成：獲得 ${outDesc}（目前行囊 ${r.bagCount}/15 瓶）${proxyTag}！</span>`;
        }
      });

      body.querySelectorAll('.gh-party-chk').forEach((chk) => {
        chk.addEventListener('change', (e) => {
          const mid = e.target.dataset.mid;
          if (e.target.checked) {
            if (!selectedPartyIds.includes(mid)) selectedPartyIds.push(mid);
          } else {
            selectedPartyIds = selectedPartyIds.filter((x) => x !== mid);
          }
          renderGuildHallModal();
        });
      });
      document.getElementById('btnGhPartySelectAll')?.addEventListener('click', () => {
        selectedPartyIds = hallPartyPool.map((m) => m.id);
        renderGuildHallModal();
      });
      document.getElementById('btnGhPartySelectStress')?.addEventListener('click', () => {
        const stList = hallPartyPool.filter((m) => (m.strain || 0) > 0).map((m) => m.id);
        selectedPartyIds = stList.length >= 2 ? stList : hallPartyPool.slice(0, 2).map((m) => m.id);
        renderGuildHallModal();
      });

      document.getElementById('btnGhHoldParty')?.addEventListener('click', () => {
        if (selectedPartyIds.length < 2) {
          alert('酒會至少需勾選 2 名在館成員出席！');
          return;
        }
        const costNow = calcPartyCost(gs.rank, selectedPartyIds.length, cfg);
        const wallet = syncVaultCrystals(vault);
        const plan = planCrystalPayment(wallet, costNow, 1, false);
        if (!plan.ok) { alert(`界門結晶不足（${selectedPartyIds.length} 人出席需 ${costNow} 能量）！`); return; }
        gs.gate_materials = vault.materials;
        const r = holdExternalParty(gs, cfg, selectedPartyIds);
        if (!r.ok) return;
        commitVaultCrystalPayment(vault, plan);
        for (const h of getGuildRoster()) {
          const sm = gs.roster.find((m) => m.id === h.id);
          if (sm) h.strain = sm.strain;
        }
        saveGameProgress();
        renderGuildHallModal();
        renderTown();
      });

      document.getElementById('btnGhPrRecruitOrder')?.addEventListener('click', () => {
        if (gs.pr_recruit_order?.status === 'pending') return;
        const costNow = getPrRecruitOrderCost(gs.rank);
        const wallet = syncVaultCrystals(vault);
        const plan = planCrystalPayment(wallet, costNow, 1, false);
        if (!plan.ok) {
          alert(`界門結晶能量不足！委託招募 15 人名簿需 ${costNow} 能量。`);
          return;
        }
        if (!prOfficer) {
          const chk = canUseGmProxy(gs, 'pr', cfg);
          if (!chk.allowed) { alert('無人駐守公關室且今日會長代班額度已用罄！'); return; }
          gs.gm_proxy_used_today = true;
        }
        commitVaultCrystalPayment(vault, plan);
        gs.gate_crystals = vault.crystals;
        gs.gate_materials = vault.materials;
        gs.pr_recruit_order = {
          status: 'pending',
          ordered_day: gs.day,
          deliver_day: gs.day + 1,
          rank_at_order: gs.rank,
          pr_ratio: prOdds.pr_ratio || 0,
          pr_officer_name: prOfficer ? prOfficer.name : '會長代班',
          unread: false,
        };
        saveGameProgress();
        renderGuildHallModal();
        renderTown();
      });

      body.querySelectorAll('.gh-npc-gift').forEach((btn) => {
        btn.addEventListener('click', () => {
          const wallet = syncVaultCrystals(vault);
          const plan = planCrystalPayment(wallet, 15, 1, false);
          if (!plan.ok) { alert('界門結晶不足（贈禮需 15 點結晶能量）！'); return; }
          const ng = (gs.npc_guilds || []).find((g) => g.id === btn.dataset.npcid);
          if (!ng) return;
          commitVaultCrystalPayment(vault, plan);
          applyNpcGuildDiplomacy(ng, 'gift', 12);
          saveGameProgress();
          renderGuildHallModal();
          renderTown();
        });
      });
      return;
    }

    if (activeTab === 'commissions') {
      const idleHeroes = gs.roster.filter((m) => !m.founder_staff && !m.injured && m.role === 'idle' && !activeFieldSet.has(m.id));
      selectedCommIds = selectedCommIds.filter((id) => idleHeroes.some((m) => m.id === id));

      const cards = idleHeroes.length === 0
        ? '<div style="color:#7a6244;font-size:12.5px;padding:10px;">目前無閒置留守冒險者（主力 5+2、負傷靜養或已排班後勤人員不可接城鎮委託）。</div>'
        : idleHeroes.map((m) => {
            const sel = selectedCommIds.includes(m.id);
            return `
              <div class="gh-comm-pick" data-mid="${m.id}" style="cursor:pointer;padding:7px 10px;border-radius:6px;border:2px solid ${sel ? '#c9922c' : '#cbb692'};background:${sel ? '#fff3cf' : '#faf4e6'};font-size:12px;">
                <b>${sel ? '✅ ' : ''}${m.name}</b>（總和 ${getNakedStatSum(m)}）
                <div style="font-size:11px;color:#6b5539;margin-top:2px;">STR ${m.baseStats.STR} / CON ${m.baseStats.CON} ｜ AGI ${m.baseStats.AGI} / PER ${m.baseStats.PER} ｜ MAG ${m.baseStats.MAG} / CHA ${m.baseStats.CHA}</div>
              </div>
            `;
          }).join('');

      body.innerHTML = `
        <div style="font-size:12.5px;color:#4a351d;margin-bottom:8px;">
          📜 <b>城鎮素質擲骰委託（1–3 人留守小隊）</b>：隊長計 100% 雙屬性 ＋ 達標副手計 38% ＋ 契合戰鬥個性 +8%（上限 +16%）；達標率 <b>R ≥ 1.00 保證 0% 擦傷</b>！
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px;">
          <label style="font-size:12px;">委託類型：
            <select id="ghCommPair" class="pixel-select">
              <option value="STR,CON">🛡️ 護衛清剿（檢定 STR + CON）</option>
              <option value="AGI,PER">🏹 斥候巡邏（檢定 AGI + PER）</option>
              <option value="MAG,CHA">🔮 魔導交涉（檢定 MAG + CHA）</option>
            </select>
          </label>
          <label style="font-size:12px;">天數：
            <select id="ghCommDays" class="pixel-select">
              <option value="1">1 日委託（×1.0）</option>
              <option value="2">2 日委託（×2.15）</option>
              <option value="3">3 日委託（×3.4）</option>
            </select>
          </label>
          <button id="btnGhRunComm" class="pixel-btn gold" ${selectedCommIds.length === 0 ? 'disabled' : ''}>🚀 立即執行委託（已選 ${selectedCommIds.length}/3 人）</button>
        </div>
        <div id="ghCommResult" style="margin-bottom:10px;font-size:12.5px;"></div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:8px;">${cards}</div>
      `;

      body.querySelectorAll('.gh-comm-pick').forEach((el) => {
        el.addEventListener('click', () => {
          const mid = el.dataset.mid;
          if (selectedCommIds.includes(mid)) selectedCommIds = selectedCommIds.filter((x) => x !== mid);
          else if (selectedCommIds.length < 3) selectedCommIds.push(mid);
          renderGuildHallModal();
        });
      });

      document.getElementById('btnGhRunComm')?.addEventListener('click', () => {
        const pair = document.getElementById('ghCommPair').value.split(',');
        const days = Number(document.getElementById('ghCommDays').value || 1);
        const r = dispatchTownStatCommission(vault, getGuildRoster(), gs, selectedCommIds, pair, days, getMaxNakedCap(), cfg);
        if (!r.ok) return;
        selectedCommIds = [];
        saveGameProgress();
        renderGuildHallModal();
        renderTown();
        const resEl = document.getElementById('ghCommResult');
        if (resEl) {
          resEl.innerHTML = `<div style="padding:8px 10px;background:#eef7ea;border:1.5px solid #3a8c4a;border-radius:6px;">
            ✅ <b>委託結算（有效檢定分 ${r.effectiveScore}｜倍率 ${r.rollMult}×）</b>：入庫 <b>T1 結晶 ×${r.matEarned}</b>！
            ${r.xpAwards.map((a) => `${a.name} +${a.xpAdded} XP${a.pointsGained > 0 ? `（自由配點 +${a.pointsGained}！）` : ''}`).join('、')}
          </div>`;
        }
      });
      return;
    }

    if (activeTab === 'payday') {
      const bill = estimateMonthlyPaydayBill(gs, cfg);
      const mult = Number(cfg.economy.monthly_salary_mult || 3.5);
      const canPromote = gs.rank < cfg.economy.guild_ranks.length && gs.rank_points >= 100;
      const dossierInfo = getDeskDossierInfo?.() || { count: 0, recruitedCount: 0, meta: null };
      const prOrder = gs.pr_recruit_order || null;
      const hasDossier = (dossierInfo.count || 0) > 0;
      const dossierStatusHtml = hasDossier
        ? `<div>📜 <b>最新 15 人人才應徵名簿已放上書桌！</b>（第 ${dossierInfo.meta?.deliveredDay || '?'} 日由 ${dossierInfo.meta?.orderedBy || '公關室'} 呈交｜已簽約 ${dossierInfo.recruitedCount}/${dossierInfo.count} 人）</div>`
        : prOrder?.status === 'pending'
          ? `<div>⏳ <b>公關室正在物色 15 位應徵者</b>（預計第 <b>${prOrder.deliver_day}</b> 日送達會長書桌；可躺床或推進 1 日收件）。</div>`
          : `<div style="color:#6b5539;">📭 <b>書桌上尚無人才名簿</b>（請至右下【📣 公關室】付費委託招募 15 人名簿，1 天後送達）。</div>`;

      const viceAura = calcViceGuildmasterAura(gs);
      const viceBannerHtml = viceAura.member
        ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 12px;background:#eef6ff;border:1px solid #93c5fd;border-radius:6px;margin-bottom:10px;font-size:12px;">
            <span>🎖️ <b>現任副會長：${viceAura.member.name}</b>（${viceAura.active ? `威望 ${viceAura.viceScore}｜全團抗壓 -${viceAura.strainReductionPct}%｜館內摩擦 -${viceAura.frictionReductionPct}%` : '⚠️ 壓力過高或養傷中，光環暫停'}）</span>
            <button id="btnRevokeViceGm" class="pixel-btn sm">卸任副會長（strain +15）</button>
          </div>`
        : `<div style="padding:7px 12px;background:#f8fafc;border:1px dashed #cbd5e1;border-radius:6px;margin-bottom:10px;font-size:12px;color:#64748b;">🎖️ 尚未指派副會長（入會滿 30 天、非創始老後勤且 strain &lt; 60 之成員可於下方任命，享全團抗壓與摩擦減免光環）。</div>`;

      const poachOffers = gs.pending_poach_offers || [];
      const poachOffersHtml = poachOffers.length > 0
        ? `<div style="padding:10px 12px;background:#fff1f2;border:2px solid #f43f5e;border-radius:8px;margin-bottom:10px;font-size:12px;">
            <div style="font-weight:bold;color:#be123c;margin-bottom:6px;">🤝 待裁示他會挖角稟報（${poachOffers.length} 筆）</div>
            ${poachOffers.map((o) => `
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;padding:5px 0;border-top:1px dashed #fda4af;">
                <span><b>${o.memberName}</b> 遭 <b>【${o.guildName}】</b> 開出月薪 <b>${o.offer_monthly}</b> 能挖角</span>
                <span style="display:flex;gap:4px;">
                  <button class="pixel-btn sm gold" data-poach-act="match_wage" data-poach-id="${o.id}">💰 調薪留任</button>
                  <button class="pixel-btn sm" data-poach-act="appeal_bond" data-poach-id="${o.id}">❤️ 重情挽留</button>
                  ${o.allow_compensation ? `<button class="pixel-btn sm" data-poach-act="release_comp" data-poach-id="${o.id}">🤝 放行(+${o.compensation_mat}能)</button>` : ''}
                </span>
              </div>
            `).join('')}
          </div>`
        : '';

      const rows = gs.roster.map((m) => {
        const wk = calcWeeklySalary(m, cfg);
        const mo = calcActualMonthlySalary(m, cfg);
        const expMeta = SELF_EXPECTATIONS[m.self_expectation] || SELF_EXPECTATIONS.rotation;
        const lockDays = Number(m.contract_lock_days || 0);
        const canSignContract = !m.founder_staff && lockDays <= 10;
        const shortCost = Math.round(mo * 1.5);
        const coreCost = Math.round(mo * 3.0);
        const tenure = Math.max(0, Number(gs.day || 1) - Number(m.joined_day || 1));
        const canVice = !m.founder_staff && gs.vice_guildmaster_id !== m.id && tenure >= 30 && Number(m.strain || 0) < 60;
        return `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;padding:6px 8px;border-bottom:1px dashed #d8c6a3;font-size:12px;">
          <span>
            <b>${m.name}</b>
            ${gs.vice_guildmaster_id === m.id ? '<span style="color:#2563eb;font-weight:bold;">[副會長]</span>' : ''}
            ${m.founder_staff ? '（創始老後勤）' : `（潛力 ${m.total_potential_cap}｜${expMeta.icon}${expMeta.label.slice(0, 4)}）`}
            ${lockDays > 0 ? `<span style="color:#15803d;font-weight:bold;">🛡️防挖${lockDays}天</span>` : ''}
            ${Number(m.contract_bonus_monthly || 0) > 0 ? `<span style="color:#b45309;">[議價保底 ${m.contract_bonus_monthly}]</span>` : ''}
          </span>
          <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span>月薪 <b>${mo}</b> 能 <small style="color:#7a6244;">(70/30基 ${wk}×${mult})</small></span>
            ${canSignContract ? `<button class="pixel-btn sm" data-sign-contract="short" data-member-id="${m.id}" title="簽訂 60 天效忠約（免疫挖角，strain -10）">📜60天(${shortCost}能)</button><button class="pixel-btn sm gold" data-sign-contract="core" data-member-id="${m.id}" title="簽訂 120 天核心長約（免疫挖角，strain -20）">📜120天(${coreCost}能)</button>` : ''}
            ${canVice ? `<button class="pixel-btn sm" data-set-vice-gm="${m.id}">🎖️設副會長</button>` : ''}
          </span>
        </div>`;
      }).join('');

      const hofList = gs.hall_of_fame || [];
      const hofHtml = `
        <div style="margin-top:10px;padding:10px 12px;background:#faf5ff;border:1px solid #d8b4fe;border-radius:8px;font-size:12px;">
          <div style="font-weight:bold;color:#6b21a8;margin-bottom:6px;">🏛️ 公會榮譽殿堂（純紀念・0 數值加成｜共 ${hofList.length} 位榮退英傑）</div>
          ${hofList.length === 0
            ? '<div style="color:#7c6a92;">尚無登錄英傑（服役滿 90 天或參與層主／區王首殺之成員於【體面榮退】時自動永載於此）。</div>'
            : hofList.map((h) => `<div style="padding:4px 0;border-top:1px dashed #e9d5ff;">🌟 <b>${h.name}</b>【${h.title}】｜服役 ${h.tenure_days} 天（第 ${h.joined_day}～${h.retired_day} 日）｜出征 ${h.expedition_count} 次${h.first_kills?.length ? `｜首殺：${h.first_kills.join('、')}` : ''}${h.taught_skills?.length ? `｜親授絕學：${h.taught_skills.join('、')}` : ''}</div>`).join('')}
        </div>
      `;

      body.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding:10px 12px;background:#fff8e6;border:2px solid #cfa04c;border-radius:8px;margin-bottom:10px;font-size:12.5px;">
          ${dossierStatusHtml}
          <button id="btnOpenDeskDossier" class="pixel-btn sm gold" ${hasDossier ? '' : 'disabled'}>📖 翻閱 15 人人才名簿（3 頁）</button>
        </div>
        ${viceBannerHtml}
        ${poachOffersHtml}
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding:10px 12px;background:#f6ecd6;border:2px solid #cfa04c;border-radius:8px;margin-bottom:10px;">
          <div style="font-size:13px;">
            <div>🏅 當前公會評級：<b>Rank ${gs.rank}【${bill.rankTitle}】</b>（晉升積分：<b>${gs.rank_points} / 100</b>）</div>
            <div style="margin-top:4px;">💰 第 30 日月結預估總額：<b>${bill.totalDue}</b> 結晶能量（全員月薪 <b>${bill.salaries}</b> ＋ 評級月維持費 <b>${bill.upkeep}</b>${bill.firstCycleHalf ? ' 🌟首期減半中' : ''}）</div>
            <div style="font-size:11.5px;color:#6b5539;margin-top:3px;">規則：採 70/30 雙軌動態計薪，每逢第 30 日 06:00 發薪後重算下期月薪（期間帳單不亂跳）；專屬長約可 100% 免疫他會挖角與倒戈。</div>
          </div>
          ${canPromote ? `<button id="btnModalPromoteRank" class="pixel-btn gold">⬆️ 手動晉升至 Rank ${gs.rank + 1}</button>` : `<button class="pixel-btn" disabled>需滿 100 積分手動晉升</button>`}
        </div>
        <div style="max-height:240px;overflow-y:auto;background:#faf4e6;border:1px solid #cbb692;border-radius:6px;">${rows}</div>
        ${hofHtml}
      `;
      document.getElementById('btnRevokeViceGm')?.addEventListener('click', () => {
        if (revokeViceGuildmaster(gs).ok) { saveGameProgress(); renderGuildHallModal(); renderTown(); }
      });
      body.querySelectorAll('[data-set-vice-gm]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const r = assignViceGuildmaster(gs, btn.dataset.setViceGm);
          if (!r.ok) alert(`無法任命副會長：${r.reason}`);
          else { saveGameProgress(); renderGuildHallModal(); renderTown(); }
        });
      });
      body.querySelectorAll('[data-sign-contract]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const r = signLoyaltyContract(gs, btn.dataset.memberId, btn.dataset.signContract, cfg);
          if (!r.ok) alert(r.reason === 'insufficient_materials' ? `結晶能量不足（需 ${r.cost} 能）！` : `無法簽約：${r.reason}`);
          else {
            vault.materials = gs.gate_materials;
            saveGameProgress();
            renderGuildHallModal();
            renderTown();
          }
        });
      });
      body.querySelectorAll('[data-poach-act]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const r = resolvePoachOffer(gs, btn.dataset.poachId, btn.dataset.poachAct, gs.npc_guilds || [], Math.random, cfg);
          if (!r.ok) alert(`處理失敗：${r.reason}`);
          else {
            vault.materials = gs.gate_materials;
            saveGameProgress();
            renderGuildHallModal();
            renderTown();
          }
        });
      });
      document.getElementById('btnOpenDeskDossier')?.addEventListener('click', () => {
        if (!hasDossier) return;
        document.getElementById('guildHallModal')?.classList.remove('open');
        if (gs.pr_recruit_order) gs.pr_recruit_order.unread = false;
        openDeskDossier?.();
      });
      document.getElementById('btnModalPromoteRank')?.addEventListener('click', () => {
        if (manualPromoteGuildHallRank(vault, gs, cfg).ok) {
          saveGameProgress();
          renderGuildHallModal();
          renderTown();
        }
      });
      return;
    }

    if (activeTab === 'social') {
      const describeRel = (r) => {
        const f = Number(r?.friendship || 0);
        const c = Number(r?.cap || 40);
        const rom = Number(r?.romance || 0);
        const jea = Number(r?.jealousy || 0);
        // ring: 1 = closest & big, 2 = mid & medium, 3 = far & small, 4 = FARTHEST & BIG (conflict/rift!)
        if (r?.rift) return { label: '關係裂痕', color: '#dc2626', dashed: true, icon: '⚡', score: 130, ring: 4, scale: 1.18 };
        if (rom >= 80) return { label: '熱戀情侶', color: '#e11d48', dashed: false, icon: '💑', score: 125 + rom, ring: 1, scale: 1.22 };
        if (rom >= 60) return { label: '兩情相悅', color: '#ec4899', dashed: false, icon: '💗', score: 110 + rom, ring: 1, scale: 1.18 };
        if (rom >= 35) return { label: '心生好感', color: '#f472b6', dashed: false, icon: '🌸', score: 90 + rom, ring: 1, scale: 1.12 };
        if (jea >= 25) return { label: '暗生醋意', color: '#ea580c', dashed: true, icon: '💢', score: 95 + jea, ring: 4, scale: 1.14 };
        if (f >= 85) return { label: '生死之交', color: '#d97706', dashed: false, icon: '🌟', score: f + 20, ring: 1, scale: 1.20 };
        if (f >= 65) return { label: '莫逆摯友', color: '#16a34a', dashed: false, icon: '🤝', score: f + 10, ring: 1, scale: 1.15 };
        if (rom >= 15) return { label: '微微在意', color: '#db2777', dashed: false, icon: '✨', score: 65 + rom, ring: 2, scale: 1.04 };
        if (f >= 45) return { label: '信賴夥伴', color: '#2563eb', dashed: false, icon: '🛡️', score: f, ring: 2, scale: 1.04 };
        if (f >= 25) return { label: '談得來', color: '#0d9488', dashed: false, icon: '💬', score: f, ring: 2, scale: 1.0 };
        if (f > 10 || c > 40) return { label: '漸漸熟絡', color: '#65a30d', dashed: false, icon: '🌱', score: f + (c - 40), ring: 2, scale: 1.0 };
        return { label: '初識同事', color: '#9ca3af', dashed: false, icon: '👋', score: f, ring: 3, scale: 0.80 };
      };
      const describeMood = (strain) => {
        const s = Number(strain || 0);
        if (s >= 80) return { text: '瀕臨離隊', color: '#b91c1c' };
        if (s >= 50) return { text: '壓力緊繃', color: '#c2410c' };
        if (s >= 20) return { text: '略感疲憊', color: '#a16207' };
        return { text: '心情平穩', color: '#15803d' };
      };

      const rosterList = gs.roster || [];
      const heroSpriteById = new Map((getGuildRoster() || []).map((h) => [h.id, h.sprite || '']));

      if (!socialFocusHeroId || !rosterList.some((m) => m.id === socialFocusHeroId)) {
        let bestId = rosterList.find((m) => !m.founder_staff)?.id || rosterList[0]?.id || null;
        let bestScore = -1;
        for (const [k, r] of Object.entries(gs.relationships || {})) {
          const d = describeRel(r);
          if (d.score > bestScore) {
            const [a] = k.split('::');
            if (rosterList.some((m) => m.id === a)) {
              bestScore = d.score;
              bestId = a;
            }
          }
        }
        socialFocusHeroId = bestId;
      }

      const focusMember = rosterList.find((m) => m.id === socialFocusHeroId) || rosterList[0] || null;
      const focusEdges = [];
      if (focusMember) {
        for (const [k, r] of Object.entries(gs.relationships || {})) {
          const [a, b] = k.split('::');
          let otherId = null;
          if (a === focusMember.id) otherId = b;
          else if (b === focusMember.id) otherId = a;
          if (!otherId) continue;
          const other = rosterList.find((m) => m.id === otherId);
          if (!other) continue;
          const desc = describeRel(r);
          focusEdges.push({ other, desc, r });
        }
        focusEdges.sort((x, y) => y.desc.score - x.desc.score);
      }

      const shownEdges = focusEdges.slice(0, 24);
      const W = 740;
      const H = 560;
      const cx = W / 2;
      const cy = H / 2;
      const ringRadii = { 1: 126, 2: 182, 3: 235, 4: 278 };
      const ringBuckets = { 1: [], 2: [], 3: [], 4: [] };
      for (const e of shownEdges) ringBuckets[e.desc.ring].push(e);

      const svgLines = [];
      // Subtle concentric guide rings
      for (const rKey of [1, 2, 3, 4]) {
        const rr = ringRadii[rKey];
        svgLines.push(`<circle cx="${cx}" cy="${cy}" r="${rr}" fill="none" stroke="${rKey === 4 ? 'rgba(220,38,38,0.14)' : 'rgba(160,130,85,0.16)'}" stroke-width="1" stroke-dasharray="4,5" />`);
      }

      const outerNodesHtml = [];
      const angleOffsets = { 1: -Math.PI / 2, 2: -Math.PI / 2 + 0.35, 3: -Math.PI / 2 + 0.18, 4: -Math.PI / 2 + 0.52 };
      for (const rKey of [1, 2, 3, 4]) {
        const list = ringBuckets[rKey];
        const rad = ringRadii[rKey];
        list.forEach((edge, i) => {
          const angle = angleOffsets[rKey] + (i * Math.PI * 2) / Math.max(1, list.length);
          const nx = cx + Math.cos(angle) * rad;
          const ny = cy + Math.sin(angle) * (rad * 0.88);
          const lblT = rKey === 4 ? 0.62 : rKey === 3 ? 0.60 : 0.54;
          const mx = cx + (nx - cx) * lblT;
          const my = cy + (ny - cy) * lblT;
          const strokeW = rKey === 1 || rKey === 4 ? 2.8 : rKey === 2 ? 2.0 : 1.1;
          const lineOp = rKey === 3 ? 0.52 : 0.92;
          svgLines.push(`
            <line x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}"
              stroke="${edge.desc.color}" stroke-width="${strokeW}"
              ${edge.desc.dashed ? 'stroke-dasharray="6,4"' : ''} opacity="${lineOp}" />
            <g transform="translate(${mx.toFixed(1)}, ${my.toFixed(1)})">
              <rect x="-34" y="-9" width="68" height="17" rx="8" fill="#fffdf7" stroke="${edge.desc.color}" stroke-width="1.2" opacity="${rKey === 3 ? 0.85 : 1}" />
              <text x="0" y="3" text-anchor="middle" font-size="9.5" font-weight="bold" fill="${edge.desc.color}">${edge.desc.icon}${edge.desc.label}</text>
            </g>
          `);
          const sp = heroSpriteById.get(edge.other.id);
          const sc = edge.desc.scale || 1;
          const cardW = Math.round(64 * sc);
          const imgSz = Math.round(32 * sc);
          const shortName = edge.other.name.replace('老管家・', '').replace('老醫婆・', '');
          const conflictGlow = rKey === 4 ? 'box-shadow:0 0 12px rgba(220,38,38,0.45);background:#fff1f2;' : 'box-shadow:0 2px 6px rgba(0,0,0,0.16);background:#fffaf0;';
          outerNodesHtml.push(`
            <button class="gh-social-node" data-focus-id="${edge.other.id}" title="點擊以 ${edge.other.name} 為中心檢視關係網（${edge.desc.label}）"
              style="position:absolute;left:${(nx - cardW / 2).toFixed(1)}px;top:${(ny - (imgSz + 22) / 2).toFixed(1)}px;width:${cardW}px;padding:4px 2px;border:${rKey === 1 || rKey === 4 ? 2.4 : 1.6}px solid ${edge.desc.color};border-radius:10px;cursor:pointer;display:flex;flex-direction:column;align-items:center;${conflictGlow}">
              ${sp ? `<img src="${sp}" alt="${edge.other.name}" style="width:${imgSz}px;height:${imgSz}px;object-fit:contain;" />` : `<div style="font-size:${Math.round(18 * sc)}px;line-height:${imgSz}px;">👤</div>`}
              <span style="font-size:${Math.max(9.5, Math.round(10.5 * sc))}px;font-weight:bold;color:#3d2b16;white-space:nowrap;">${shortName}</span>
            </button>
          `);
        });
      }

      const focusSprite = focusMember ? heroSpriteById.get(focusMember.id) : '';
      const focusMood = focusMember ? describeMood(focusMember.strain) : { text: '', color: '#555' };
      const focusShortName = (focusMember?.name || '').replace('老管家・', '').replace('老醫婆・', '');
      const focusSelOpts = rosterList.map((m) => `<option value="${m.id}" ${m.id === focusMember?.id ? 'selected' : ''}>${m.name}${m.founder_staff ? '（老後勤）' : ''}</option>`).join('');

      const chronHtml = [...(gs.chronicle_history || [])].reverse().slice(0, 16).map((dayLog) => {
        const lines = (dayLog.entries || []).map((e) => `[${e.priority}] ${e.text}`).join('<br/>') || '平靜無波的一天。';
        return `<div style="padding:6px 8px;border-bottom:1px solid #e2d2b5;font-size:12px;"><b>📅 第 ${dayLog.day} 天</b><div style="color:#5a452e;margin-top:2px;">${lines}</div></div>`;
      }).join('') || '<div style="font-size:12px;color:#7a6244;padding:8px;">尚無編年史紀錄。</div>';

      const isLocalDev = typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
      body.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;padding:7px 10px;background:#efe6d2;border:1px solid #cbb692;border-radius:6px;font-size:12px;">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <b>🎯 中心人物：</b>
            <select id="selSocialFocusHero" class="pixel-select" style="font-size:12px;">${focusSelOpts}</select>
            <span style="font-size:11px;color:#6b5539;">（左鍵拖曳平移｜滾輪縮放｜點頭像切換圓心）</span>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${isLocalDev ? '<button id="btnGhSaveTraceServer" class="pixel-btn sm">💾 存本機快照 (logs/)</button>' : ''}
            <button id="btnGhDownloadDebug" class="pixel-btn sm gold">📥 下載人際除錯包 (.json)</button>
          </div>
        </div>
        <div id="ghTraceExportMsg" style="font-size:11.5px;color:#2b6e2e;margin-bottom:6px;"></div>
        <div style="display:grid;grid-template-columns:1.65fr 1fr;gap:12px;align-items:start;">
          <div style="background:#f8f0dc;border:1.5px solid #bfa47a;border-radius:8px;padding:8px;">
            <div id="socialWebViewport" style="position:relative;width:100%;height:450px;background:radial-gradient(circle,#fffaf0 0%,#efe3c8 100%);border:1px solid #d5c19c;border-radius:8px;overflow:hidden;cursor:grab;user-select:none;">
              <div id="socialWebStage" style="position:absolute;left:50%;top:50%;width:${W}px;height:${H}px;margin-left:${-W / 2}px;margin-top:${-H / 2}px;transform-origin:center center;">
                <svg width="${W}" height="${H}" style="position:absolute;inset:0;pointer-events:none;">${svgLines.join('')}</svg>
                ${outerNodesHtml.join('')}
                ${focusMember ? `
                  <div style="position:absolute;left:${cx - 46}px;top:${cy - 42}px;width:92px;padding:5px 4px;background:#fff5d6;border:2.8px solid #cfa04c;border-radius:14px;display:flex;flex-direction:column;align-items:center;box-shadow:0 4px 12px rgba(120,80,20,0.32);">
                    ${focusSprite ? `<img src="${focusSprite}" alt="${focusMember.name}" style="width:42px;height:42px;object-fit:contain;" />` : `<div style="font-size:24px;line-height:42px;">👑</div>`}
                    <div style="font-size:12px;font-weight:bold;color:#3d2b16;">${focusShortName}</div>
                    <div style="font-size:10px;font-weight:bold;color:${focusMood.color};">${focusMood.text}</div>
                  </div>
                ` : ''}
              </div>
              <div style="position:absolute;left:8px;bottom:8px;z-index:5;display:flex;gap:4px;background:rgba(255,250,240,0.92);padding:4px 6px;border:1px solid #c5ad85;border-radius:6px;">
                <button id="btnSocialZoomOut" class="pixel-btn sm" style="padding:1px 6px;">➖</button>
                <button id="btnSocialZoomIn" class="pixel-btn sm" style="padding:1px 6px;">➕</button>
                <button id="btnSocialResetCam" class="pixel-btn sm gold" style="padding:1px 7px;">🎯 置中</button>
              </div>
            </div>
            <div style="display:flex;justify-content:center;gap:12px;flex-wrap:wrap;margin-top:6px;font-size:10.5px;color:#6b5539;">
              <span><b>內圈大頭像</b>：💑情侶 / 🤝摯友 / 🌟生死之交</span>
              <span><b>中圈</b>：🌱漸熟 / 💬談得來</span>
              <span><b>外圈小頭像</b>：👋初識</span>
              <span style="color:#dc2626;"><b>最外圈大頭像</b>：⚡裂痕 / 💢醋意</span>
            </div>
          </div>
          <div style="background:#faf4e6;border:1px solid #cbb692;border-radius:8px;padding:8px 10px;height:488px;overflow-y:auto;">
            <div style="font-weight:bold;margin-bottom:6px;">📖 《公會編年史》近期紀錄</div>
            ${chronHtml}
          </div>
        </div>
      `;

      const stage = document.getElementById('socialWebStage');
      const vp = document.getElementById('socialWebViewport');
      const applySocialTransform = () => {
        if (stage) stage.style.transform = `translate(${socialCam.panX}px, ${socialCam.panY}px) scale(${socialCam.zoom})`;
      };
      applySocialTransform();

      let dragging = false;
      let dragMoved = false;
      let sx = 0, sy = 0, ox = 0, oy = 0;
      vp?.addEventListener('mousedown', (ev) => {
        if (ev.button !== 0) return;
        dragging = true;
        dragMoved = false;
        sx = ev.clientX; sy = ev.clientY;
        ox = socialCam.panX; oy = socialCam.panY;
        vp.style.cursor = 'grabbing';
      });
      const onMove = (ev) => {
        if (!dragging) return;
        const dx = ev.clientX - sx;
        const dy = ev.clientY - sy;
        if (Math.hypot(dx, dy) > 5) dragMoved = true;
        socialCam.panX = ox + dx;
        socialCam.panY = oy + dy;
        applySocialTransform();
      };
      const onUp = () => {
        if (!dragging) return;
        dragging = false;
        if (vp) vp.style.cursor = 'grab';
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      vp?.addEventListener('wheel', (ev) => {
        ev.preventDefault();
        socialCam.zoom = Math.max(0.55, Math.min(2.2, +(socialCam.zoom * (ev.deltaY < 0 ? 1.12 : 0.89)).toFixed(2)));
        applySocialTransform();
      }, { passive: false });

      document.getElementById('btnSocialZoomIn')?.addEventListener('click', () => {
        socialCam.zoom = Math.min(2.2, +(socialCam.zoom + 0.2).toFixed(2));
        applySocialTransform();
      });
      document.getElementById('btnSocialZoomOut')?.addEventListener('click', () => {
        socialCam.zoom = Math.max(0.55, +(socialCam.zoom - 0.2).toFixed(2));
        applySocialTransform();
      });
      document.getElementById('btnSocialResetCam')?.addEventListener('click', () => {
        socialCam.zoom = 1.0; socialCam.panX = 0; socialCam.panY = 0;
        applySocialTransform();
      });

      document.getElementById('selSocialFocusHero')?.addEventListener('change', (e) => {
        socialFocusHeroId = e.target.value;
        socialCam.panX = 0; socialCam.panY = 0;
        renderGuildHallModal();
      });
      body.querySelectorAll('.gh-social-node').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (dragMoved) return;
          socialFocusHeroId = btn.dataset.focusId;
          socialCam.panX = 0; socialCam.panY = 0;
          renderGuildHallModal();
        });
      });

      document.getElementById('btnGhDownloadDebug')?.addEventListener('click', () => {
        const bundle = buildGuildDebugBundle(gs, vault);
        const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `guild_social_debug_day${gs.day || 1}.json`;
        a.click();
        URL.revokeObjectURL(url);
        const msg = document.getElementById('ghTraceExportMsg');
        if (msg) msg.textContent = `✅ 已下載人際與經營除錯包（含 ${(gs.debug_trace_log || []).length} 筆未節流變遷紀錄與完整人際矩陣）。`;
      });

      document.getElementById('btnGhSaveTraceServer')?.addEventListener('click', async () => {
        const bundle = buildGuildDebugBundle(gs, vault);
        const msg = document.getElementById('ghTraceExportMsg');
        try {
          const resp = await fetch('/api/guild_trace/export_snapshot', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(bundle),
          });
          if (resp.ok) {
            const d = await resp.json();
            if (msg) msg.textContent = `✅ 已寫入本機除錯快照：logs/guild_sim_trace/${d.file}`;
          } else if (msg) {
            msg.textContent = '⚠️ 本機伺服器未開啟，請改用右側「📥 下載除錯包 (.json)」。';
          }
        } catch {
          if (msg) msg.textContent = '⚠️ 離線環境無法寫入本機資料夾，請改用右側「📥 下載除錯包 (.json)」。';
        }
      });
      return;
    }

    if (activeTab === 'simboard') {
      const slots = gs.sim_board_slots || [];
      const slotsHtml = slots.length === 0
        ? '<div style="padding:14px;text-align:center;color:#7a6244;background:#faf4e6;border:1px dashed #cbb692;border-radius:6px;">棋盤尚無收錄陣容。可點擊下方「隨機收錄幽靈隊」或貼上好友 `&lt; 3 KB` 藍圖碼立即進行 0 消耗滿狀態模擬戰！</div>'
        : slots.map((s) => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 10px;background:#faf4e6;border:1.5px solid ${s.pinned ? '#c9922c' : '#cbb692'};border-radius:6px;font-size:12px;">
              <div>
                <b>${s.pinned ? '📌 ' : ''}${s.label}</b> <span style="color:#6b5539;">（第 ${s.recorded_day} 天收錄｜${s.enemies.length} 單位）</span>
              </div>
              <div style="display:flex;gap:5px;">
                <button class="pixel-btn sm gold gh-sim-fight" data-sid="${s.id}">⚔️ 0消耗演練</button>
                <button class="pixel-btn sm gh-sim-pin" data-sid="${s.id}">${s.pinned ? '取消釘選' : '📌 釘選'}</button>
                <button class="pixel-btn sm gh-sim-del" data-sid="${s.id}">🗑️</button>
              </div>
            </div>
          `).join('');

      body.innerHTML = `
        <div style="font-size:12.5px;color:#4a351d;margin-bottom:8px;">
          ♟️ <b>會長房・對戰模擬棋盤（最多 10 槽｜${slots.length} / 10）</b>：無視成員負傷與後勤排班鎖定，雙方一律 100% 滿狀態零損耗實戰推演！
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
          <button id="btnGhRecordRandomGhost" class="pixel-btn sm gold">📥 收錄一支當層幽靈強隊</button>
          <input id="ghSimShareInput" class="pixel-select" placeholder="貼上 < 3 KB 競技場好友藍圖碼收錄..." style="flex:1;min-width:220px;" />
          <button id="btnGhRecordCode" class="pixel-btn sm">📥 藍圖碼入槽</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;max-height:310px;overflow-y:auto;">${slotsHtml}</div>
      `;

      document.getElementById('btnGhRecordRandomGhost')?.addEventListener('click', () => {
        const pool = getNpcGhostSquads() || [];
        if (pool.length === 0) return;
        const pick = pool[Math.floor(Math.random() * pool.length)];
        recordSimBoardSlot(gs, {
          label: `幽靈｜${pick.name || '陌生強隊'}`,
          source_type: 'npc_guild',
          terrain_id: 'map_campfire_rest',
          enemies: pick.members || [],
          ghostSquad: pick,
        }, cfg);
        const last = gs.sim_board_slots[gs.sim_board_slots.length - 1];
        if (last) last.ghostSquad = pick;
        saveGameProgress();
        renderGuildHallModal();
      });

      document.getElementById('btnGhRecordCode')?.addEventListener('click', () => {
        const raw = document.getElementById('ghSimShareInput')?.value || '';
        try {
          const sq = decodeAndValidateShareCode(raw);
          recordSimBoardSlot(gs, {
            label: `房碼｜${sq.name || '好友藍圖隊'}`,
            source_type: 'friend_blueprint',
            terrain_id: 'map_campfire_rest',
            enemies: sq.members || [],
          }, cfg);
          const last = gs.sim_board_slots[gs.sim_board_slots.length - 1];
          if (last) last.ghostSquad = sq;
          saveGameProgress();
          renderGuildHallModal();
        } catch (err) {
          alert(`藍圖碼解析失敗：${err.message}`);
        }
      });

      body.querySelectorAll('.gh-sim-pin').forEach((btn) => {
        btn.addEventListener('click', () => {
          togglePinSimBoardSlot(gs, btn.dataset.sid);
          saveGameProgress();
          renderGuildHallModal();
        });
      });
      body.querySelectorAll('.gh-sim-del').forEach((btn) => {
        btn.addEventListener('click', () => {
          deleteSimBoardSlot(gs, btn.dataset.sid);
          saveGameProgress();
          renderGuildHallModal();
        });
      });
      body.querySelectorAll('.gh-sim-fight').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (getPlayerSquad().length < 5) { alert('請先編滿 5 名主力隊員！'); return; }
          const slot = (gs.sim_board_slots || []).find((s) => s.id === btn.dataset.sid);
          if (!slot) return;
          buildSimBoardMatchup(gs, slot.id, getPlayerSquad().map((h) => h.id), cfg);
          const ghostSquad = slot.ghostSquad || {
            name: slot.label,
            floor: 1,
            squadPolicy: 'focus_dps',
            squadTempo: 'steady',
            members: slot.enemies,
          };
          document.getElementById('guildHallModal')?.classList.remove('open');
          startNodeBattle({
            id: `simboard_${slot.id}`,
            col: 5,
            type: 'arena',
            label: `♟️ 模擬棋盤・${slot.label}`,
            mapId: 'map_campfire_rest',
            ghostSquad,
          });
        });
      });
    }
  }

  document.getElementById('btnTownGuildHall')?.addEventListener('click', () => openGuildHallModal('logistics'));
  document.getElementById('btnCloseGuildHall')?.addEventListener('click', () => {
    document.getElementById('guildHallModal')?.classList.remove('open');
    renderTown();
  });
  document.querySelectorAll('#guildHallTabs .gambit-tab').forEach((btn) => {
    btn.addEventListener('click', () => openGuildHallModal(btn.dataset.ghtab));
  });

  return {
    cfg,
    demoCfg,
    getSynced,
    renderTownStatusStrip,
    openGuildHallModal,
    openDemoCertificateModal,
    getBedAssignments: () => {
      const gs = getSynced();
      if (!gs) return {};
      if (!gs.bed_assignments || typeof gs.bed_assignments !== 'object') gs.bed_assignments = {};
      const validHeroes = (gs.roster || []).filter((m) => !m.founder_staff && m.occupies_bed !== false);
      const validIds = new Set(validHeroes.map((m) => m.id));
      // Clean departed members & auto-assign unassigned members to lowest empty bed
      const assignedIds = new Set();
      for (const [bIdx, hid] of Object.entries(gs.bed_assignments)) {
        if (!validIds.has(hid) || assignedIds.has(hid)) delete gs.bed_assignments[bIdx];
        else assignedIds.add(hid);
      }
      const bedCap = getDormBedInfo(gs, cfg).beds;
      for (const m of validHeroes) {
        if (assignedIds.has(m.id)) continue;
        for (let i = 0; i < bedCap; i++) {
          if (!gs.bed_assignments[String(i)]) {
            gs.bed_assignments[String(i)] = m.id;
            assignedIds.add(m.id);
            break;
          }
        }
      }
      return gs.bed_assignments;
    },
    assignHeroToBed: (bedIndex, heroId) => {
      const gs = getSynced();
      if (!gs) return false;
      if (!gs.bed_assignments || typeof gs.bed_assignments !== 'object') gs.bed_assignments = {};
      const key = String(bedIndex);
      const prevOwner = gs.bed_assignments[key] || null;
      if (!heroId) {
        delete gs.bed_assignments[key];
      } else {
        // Swap if heroId already owns another bed
        let oldKey = null;
        for (const [k, v] of Object.entries(gs.bed_assignments)) {
          if (v === heroId) { oldKey = k; break; }
        }
        gs.bed_assignments[key] = heroId;
        if (oldKey && oldKey !== key) {
          if (prevOwner) gs.bed_assignments[oldKey] = prevOwner;
          else delete gs.bed_assignments[oldKey];
        }
      }
      saveGameProgress();
      return true;
    },
    getDormBedCap: () => {
      const gs = getSynced();
      return gs ? getDormBedInfo(gs, cfg).beds : 12;
    },
    getDormBedInfo: () => {
      const gs = getSynced();
      return gs ? getDormBedInfo(gs, cfg) : { level: 0, beds: 12, occupied: 0, free: 12 };
    },
    getForgeModifiers: (baseEnergyCost = 25) => getResidentBlacksmithForgeModifiers(getSynced(), baseEnergyCost, cfg),
    markForgedToday: () => {
      const gs = getSynced();
      if (!gs) return;
      gs.forged_today = true;
      const hasSmith = gs.roster.some((m) => m.role === 'forge' && !m.injured);
      if (!hasSmith) {
        consumeGmProxy(gs, 'forge', cfg);
      }
    },
    getExpeditionPotionCount: () => {
      const gs = getSynced();
      return Math.min(15, Math.max(0, getPotionBagCount(gs)));
    },
    awardBossRankPoints: () => {
      const gs = getSynced();
      if (gs) applyRankPoints(gs, Number(cfg.economy.rank_point_deltas?.floor_boss_clear || 20), cfg);
    },
    getDemoMilestoneState: () => evaluateDemoMilestones(getSynced()),
    recordDemoProgress: (patch = {}) => {
      const gs = getSynced();
      if (!gs) return null;
      const dp = ensureDemoProgress(gs);
      if (patch.f1_rest) dp.f1_rest = true;
      if (patch.f2_rest) dp.f2_rest = true;
      if (typeof patch.f1_outposts_add === 'number') dp.f1_outposts = Math.min(2, (dp.f1_outposts || 0) + patch.f1_outposts_add);
      if (typeof patch.f2_outposts_add === 'number') dp.f2_outposts = Math.min(2, (dp.f2_outposts || 0) + patch.f2_outposts_add);
      if (patch.f1_boss) {
        dp.f1_boss = true;
        applyRankPoints(gs, Number(cfg.economy.rank_point_deltas?.floor_boss_clear || 20), cfg);
      }
      if (patch.f2_boss) {
        dp.f2_boss = true;
        applyRankPoints(gs, Number(cfg.economy.rank_point_deltas?.floor_boss_clear || 20), cfg);
      }
      if (patch.arena_win) dp.arena_wins = (dp.arena_wins || 0) + 1;
      if (patch.wipe) dp.wipe_count = (dp.wipe_count || 0) + 1;
      saveGameProgress();
      renderTownStatusStrip();
      const after = evaluateDemoMilestones(gs);
      if ((patch.f1_boss && after.stage1AllDone) || (patch.f2_boss && after.stage2AllDone)) {
        openDemoCertificateModal();
      }
      return after;
    },
    onOverworldDaySynced: (targetWorldDay) => {
      const gs = getSynced();
      if (!gs) return;
      const target = Math.max(1, Math.floor(Number(targetWorldDay) || 1));
      const activeIds = new Set([...getPlayerSquad(), ...getReserveSquad()].map((h) => h.id));
      while (gs.day < target) {
        for (const m of gs.roster) {
          if (activeIds.has(m.id)) m.deployed_today = true;
        }
        advanceGuildHallDays(getGuildVault(), getGuildRoster(), getPlayerSquad(), getReserveSquad(), 'single', getMaxNakedCap(), cfg);
        checkPrDossierDelivery(gs);
      }
      saveGameProgress();
      renderTownStatusStrip();
    },
    hasUnreadDeskDossier: () => {
      const gs = getSynced();
      const info = getDeskDossierInfo?.();
      return Boolean(gs?.pr_recruit_order?.unread || info?.meta?.unread);
    },
    getPrIntelTier: () => {
      const gs = getSynced();
      if (!gs) return 1;
      const pr = gs.roster.find((m) => m.role === 'pr' && !m.injured);
      if (!pr) return 1;
      const cha = Number(pr.eff_stats?.CHA ?? pr.base_stats?.CHA ?? 0);
      const per = Number(pr.eff_stats?.PER ?? pr.base_stats?.PER ?? 0);
      const prof = Math.min(20, Number(pr.pr_prof || 0));
      const score = cha + per + prof;
      if (score >= 150) return 4;
      if (score >= 90) return 3;
      if (score >= 50) return 2;
      return 1;
    },
    advanceSingleDay: () => {
      const vault = getGuildVault();
      advanceGuildHallDays(vault, getGuildRoster(), getPlayerSquad(), getReserveSquad(), 'single', getMaxNakedCap(), cfg);
      const delivered = checkPrDossierDelivery(getSynced());
      saveGameProgress();
      renderTown();
      return { delivered, day: getSynced()?.day || 1 };
    },
    saveNow: () => saveGameProgress(),
    onExpeditionReturned: (collectedCrystals, returnSummary, fallbackEnergy = 0) => {
      const vault = getGuildVault();
      const gs = getSynced();
      const dp = ensureDemoProgress(gs);
      dp.expedition_runs = (dp.expedition_runs || 0) + 1;
      let addedAny = false;
      if (collectedCrystals && typeof collectedCrystals === 'object') {
        for (const [k, qty] of Object.entries(collectedCrystals)) {
          const t = Number(String(k).replace('T', '')) || 1;
          const n = Math.max(0, Math.floor(Number(qty) || 0));
          if (n > 0) {
            addVaultCrystals(vault, t, n);
            addedAny = true;
          }
        }
      }
      if (!addedAny && fallbackEnergy > 0) {
        addVaultCrystals(vault, 1, fallbackEnergy);
      }
      // Apply post-expedition injuries + settle Stamina Tonic overdraft + expedition career_wear & retirement check
      for (const rec of returnSummary || []) {
        const sm = gs.roster.find((m) => m.id === rec.id);
        const hero = getGuildRoster().find((h) => h.id === rec.id);
        if (sm) {
          addCareerWear(sm, Number(cfg.career_retirement?.daily_wear?.expedition ?? 4), cfg);
          if (rec.injured) {
            sm.injured = true;
            sm.injury_days = Math.max(sm.injury_days || 0, Number(rec.injury_days || 1));
          }
          settleOutOfRiftOverdraft(sm, cfg);
          if (hero) {
            hero.injured = sm.injured;
            hero.injury_days = sm.injury_days;
            hero.strain = sm.strain;
            hero.career_wear = sm.career_wear;
          }
        }
      }
      rollRetirementChecks(gs, 'expedition_return', Math.random, cfg);
      syncGuildHallState(vault, getGuildRoster(), getPlayerSquad(), getReserveSquad(), cfg);
      flushGuildTraceToServer(gs);
      saveGameProgress();
      renderTownStatusStrip();
    },
  };
}
