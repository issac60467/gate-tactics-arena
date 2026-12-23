/**
 * guild_sim_engine.js — L4 Guild Operations & Simulation Engine (Formulas 1–5)
 * 100% 0-Token deterministic ES module.
 *
 * STRICT ISOLATION CONTRACT:
 * - Zero dependency on L2 combat_engine.js or Gambit 2.0.
 * - Post-battle injury is L4 【負傷 (injured / injury_days)】; NEVER sets L2 【重傷 (grievous)】.
 * - Pre-battle snapshots pass effective_stat_mult only and NEVER mutate naked stats.
 */

export const STAT_KEYS = ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'];

export function clamp(val, lo, hi) {
  return Math.max(lo, Math.min(hi, val));
}

export function getNakedStatSum(member) {
  const s = member?.baseStats || member?.stats || {};
  let sum = 0;
  for (const k of STAT_KEYS) sum += Number(s[k] || 0);
  return sum;
}

export function getEffStat(member, key) {
  if (member?.effStats && typeof member.effStats[key] === 'number') {
    return member.effStats[key];
  }
  return Number(member?.baseStats?.[key] ?? member?.stats?.[key] ?? 0);
}

export function getTopStatKey(member) {
  const s = member?.baseStats || member?.stats || {};
  let bestKey = 'STR';
  let bestVal = -Infinity;
  for (const k of STAT_KEYS) {
    const v = Number(s[k] || 0);
    if (v > bestVal) {
      bestVal = v;
      bestKey = k;
    }
  }
  return bestKey;
}

export function relPairKey(idA, idB) {
  return idA < idB ? `${idA}::${idB}` : `${idB}::${idA}`;
}

function normalizeMember(raw, isFounder = false) {
  const baseStats = {
    STR: Number(raw.baseStats?.STR ?? raw.stats?.STR ?? 20),
    AGI: Number(raw.baseStats?.AGI ?? raw.stats?.AGI ?? 20),
    CON: Number(raw.baseStats?.CON ?? raw.stats?.CON ?? 20),
    PER: Number(raw.baseStats?.PER ?? raw.stats?.PER ?? 20),
    MAG: Number(raw.baseStats?.MAG ?? raw.stats?.MAG ?? 20),
    CHA: Number(raw.baseStats?.CHA ?? raw.stats?.CHA ?? 20),
  };
  return {
    id: raw.id,
    name: raw.name || raw.id,
    grade: raw.grade || 'D',
    founder_staff: Boolean(raw.founder_staff || isFounder),
    occupies_bed: raw.occupies_bed !== undefined ? Boolean(raw.occupies_bed) : !Boolean(raw.founder_staff || isFounder),
    exclude_from_recruit_pool: Boolean(raw.exclude_from_recruit_pool),
    fixed_weekly_salary_mat: typeof raw.fixed_weekly_salary_mat === 'number' ? raw.fixed_weekly_salary_mat : null,
    total_potential_cap: Number(raw.total_potential_cap ?? 220),
    role: raw.role || raw.default_role || 'idle',
    weaponType: raw.weaponType || null,
    avg_gear_tier: Number(raw.avg_gear_tier || 0),
    baseStats,
    effStats: raw.effStats ? { ...raw.effStats } : null,
    traits: Array.isArray(raw.traits) ? [...raw.traits] : [],
    isBelligerent: Boolean(raw.isBelligerent),
    strain: clamp(Number(raw.strain || 0), 0, 100),
    injured: Boolean(raw.injured),
    injury_days: Number(raw.injury_days || 0),
    medic_shortened: Boolean(raw.medic_shortened),
    growth_xp: Number(raw.growth_xp || 0),
    free_stat_points: Number(raw.free_stat_points || 0),
    merit: Number(raw.merit || 0),
    alchemy_prof: Number(raw.alchemy_prof || 0),
    pr_prof: Number(raw.pr_prof || 0),
    medic_prof: Number(raw.medic_prof || 0),
    forge_prof: Number(raw.forge_prof || 0),
    career_wear: clamp(Math.round(Number(raw.career_wear || 0)), 0, 1000),
    trait_wear_mult: Number(raw.trait_wear_mult ?? 1.0),
    pr_retire_warned: Boolean(raw.pr_retire_warned),
    retire_cooldown_days: Math.max(0, Math.round(Number(raw.retire_cooldown_days || 0))),
    retire_retain_count: Math.max(0, Math.round(Number(raw.retire_retain_count || 0))),
    locked_from_combat: Boolean(raw.locked_from_combat),
    logistics_transfer_used: Boolean(raw.logistics_transfer_used),
    inherited_skill_id: raw.inherited_skill_id || null,
    inherit_target_skill_id: raw.inherit_target_skill_id || null,
    inherit_active_days: Math.max(0, Math.round(Number(raw.inherit_active_days || 0))),
    equipped_gear: Array.isArray(raw.equipped_gear) ? [...raw.equipped_gear] : [],
    deployed_today: false,
  };
}

// ============================================================================
// Startup State
// ============================================================================

export function createInitialGuildState(cfg, founderRoster = []) {
  const st = cfg.startup_state;
  const roster = [];

  for (const staff of st.founder_staff || []) {
    roster.push(normalizeMember(staff, true));
  }
  for (const m of founderRoster) {
    roster.push(normalizeMember(m, false));
  }

  return {
    day: 1,
    gate_materials: Number(st.initial_gate_materials ?? 120),
    rank: 1,
    rank_points: 0,
    demotion_warning: false,
    debt_days: 0,
    debt_warning: false,
    game_over: false,
    game_over_reason: null,
    party_cooldown_left: 0,
    free_recruit_tickets: Number(st.initial_free_recruit_tickets ?? 0),
    gear_warehouse_cap: Number(st.gear_warehouse_cap ?? 200),
    gear_warehouse: [],
    potions: (st.initial_potions || []).map((p) => ({ ...p })),
    sim_board_slots: [],
    dorm_level: 0,
    gm_proxy_used_today: false,
    gm_proxy_room_today: null,
    founder_handover_log: [],
    pending_retirements: [],
    debug_trace_log: [],
    roster,
    relationships: {},
    chronicle_history: [],
    last_pr_briefing: null,
  };
}

// ============================================================================
// Debug Trace Logger (Unthrottled Relationship & State Change Audit for Bug Hunting)
// ============================================================================

const MAX_IN_SAVE_TRACE = 300;

export function recordSimTrace(guildState, category, detail = {}) {
  if (!guildState || typeof guildState !== 'object') return null;
  if (!Array.isArray(guildState.debug_trace_log)) guildState.debug_trace_log = [];
  if (!Array.isArray(guildState._pending_trace_flush)) guildState._pending_trace_flush = [];
  const entry = {
    day: Number(guildState.day || 1),
    category,
    ...detail,
  };
  guildState.debug_trace_log.push(entry);
  if (guildState.debug_trace_log.length > MAX_IN_SAVE_TRACE) {
    guildState.debug_trace_log.splice(0, guildState.debug_trace_log.length - MAX_IN_SAVE_TRACE);
  }
  guildState._pending_trace_flush.push(entry);
  return entry;
}

export function buildGuildDebugBundle(guildState, vault = null) {
  const gs = guildState || {};
  const nameById = new Map((gs.roster || []).map((m) => [m.id, m.name]));
  const relList = Object.entries(gs.relationships || {}).map(([key, r]) => {
    const [a, b] = key.split('::');
    return {
      pairKey: key,
      pairNames: `${nameById.get(a) || a} ↔ ${nameById.get(b) || b}`,
      ...r,
    };
  });
  return {
    exported_at: new Date().toISOString(),
    day: gs.day || 1,
    rank: gs.rank || 1,
    rank_points: gs.rank_points || 0,
    dorm_level: gs.dorm_level || 0,
    gate_materials: gs.gate_materials || 0,
    gate_crystals: gs.gate_crystals || vault?.crystals || null,
    debt_warning: Boolean(gs.debt_warning),
    debt_days: gs.debt_days || 0,
    gm_proxy_used_today: Boolean(gs.gm_proxy_used_today),
    gm_proxy_room_today: gs.gm_proxy_room_today || null,
    founder_handover_log: gs.founder_handover_log || [],
    pending_retirements: gs.pending_retirements || [],
    roster_snapshot: (gs.roster || []).map((m) => ({
      id: m.id,
      name: m.name,
      role: m.role,
      founder_staff: Boolean(m.founder_staff),
      occupies_bed: m.occupies_bed !== false,
      strain: m.strain || 0,
      career_wear_hidden: m.career_wear || 0,
      pr_retire_warned: Boolean(m.pr_retire_warned),
      retire_cooldown_days: m.retire_cooldown_days || 0,
      retire_retain_count: m.retire_retain_count || 0,
      locked_from_combat: Boolean(m.locked_from_combat),
      injured: Boolean(m.injured),
      injury_days: m.injury_days || 0,
      merit: m.merit || 0,
      inherited_skill_id: m.inherited_skill_id || null,
      inherit_target_skill_id: m.inherit_target_skill_id || null,
      inherit_active_days: m.inherit_active_days || 0,
      prof: {
        forge: m.forge_prof || 0,
        alchemy: m.alchemy_prof || 0,
        medic: m.medic_prof || 0,
        pr: m.pr_prof || 0,
      },
    })),
    relationships_matrix: relList,
    unthrottled_trace_log: gs.debug_trace_log || [],
    chronicle_history: gs.chronicle_history || [],
  };
}

// ============================================================================
// P1 Helpers: Career Wear, GM Daily Proxy, Dormitory Beds & Founder Handover
// ============================================================================

export function addCareerWear(member, rawDelta, cfg = null) {
  if (!member || member.founder_staff) return 0;
  const cap = Number(cfg?.career_retirement?.cap ?? 1000);
  const mult = Number(member.trait_wear_mult ?? cfg?.career_retirement?.trait_hook?.default_wear_mult ?? 1.0);
  const add = Math.max(0, Math.round(Number(rawDelta || 0) * mult));
  member.career_wear = clamp(Number(member.career_wear || 0) + add, 0, cap);
  return member.career_wear;
}

export function getDormBedInfo(guildState, cfg) {
  const levels = cfg?.dormitory?.levels || [{ level: 0, beds: 12, cost_mat: 0, req_rank: 1, label: '創始木造通鋪' }];
  const curLv = clamp(Math.round(Number(guildState?.dorm_level || 0)), 0, levels.length - 1);
  const curCfg = levels[curLv];
  const nextCfg = curLv + 1 < levels.length ? levels[curLv + 1] : null;
  const occupied = (guildState?.roster || []).filter((m) => !m.founder_staff && m.occupies_bed !== false).length;
  return {
    level: curLv,
    label: curCfg.label,
    beds: curCfg.beds,
    occupied,
    free: Math.max(0, curCfg.beds - occupied),
    hardCap: Number(cfg?.dormitory?.hard_cap_beds ?? 60),
    nextLevel: nextCfg,
  };
}

export function upgradeGuildDormitory(guildState, cfg) {
  const info = getDormBedInfo(guildState, cfg);
  if (!info.nextLevel) return { ok: false, reason: 'max_dorm_level', level: info.level, beds: info.beds };
  const nxt = info.nextLevel;
  if ((guildState.rank || 1) < (nxt.req_rank || 1)) {
    return { ok: false, reason: 'rank_too_low', req_rank: nxt.req_rank };
  }
  if (Number(guildState.gate_materials || 0) < nxt.cost_mat) {
    return { ok: false, reason: 'insufficient_materials', cost: nxt.cost_mat };
  }
  guildState.gate_materials -= nxt.cost_mat;
  guildState.dorm_level = nxt.level;
  return { ok: true, level: nxt.level, beds: nxt.beds, cost: nxt.cost_mat, label: nxt.label };
}

export function canUseGmProxy(guildState, roomRole, cfg) {
  const gp = cfg?.early_game_pacing?.gm_daily_proxy;
  if (!gp) return { allowed: false, reason: 'not_configured' };
  if ((gp.forbidden_rooms || ['mentor']).includes(roomRole) || roomRole === 'mentor') {
    return { allowed: false, reason: 'forbidden_mentor_room' };
  }
  if (!(gp.allowed_rooms || ['forge', 'alchemy', 'infirmary', 'pr']).includes(roomRole)) {
    return { allowed: false, reason: 'room_not_allowed' };
  }
  const staffed = (guildState?.roster || []).find((m) => m.role === roomRole && !m.injured && !m.deployed_today);
  if (staffed) {
    return { allowed: false, reason: 'room_already_staffed', staffId: staffed.id };
  }
  if (guildState?.gm_proxy_used_today) {
    return { allowed: false, reason: 'daily_proxy_limit_reached', usedRoom: guildState.gm_proxy_room_today };
  }
  return { allowed: true, remaining: 1 };
}

export function consumeGmProxy(guildState, roomRole, cfg) {
  const chk = canUseGmProxy(guildState, roomRole, cfg);
  if (!chk.allowed) return chk;
  guildState.gm_proxy_used_today = true;
  guildState.gm_proxy_room_today = roomRole;
  return { allowed: true, consumed: true, roomRole, remaining: 0 };
}

export function makeGmAlchemyProxyActor(cfg) {
  const fb = cfg?.early_game_pacing?.gm_daily_proxy?.room_fallback_stats?.alchemy || { eff_mag: 20 };
  return {
    id: '__gm_proxy__',
    name: '會長親理代班',
    is_gm_proxy: true,
    injured: false,
    alchemy_prof: 0,
    max_tier: Number(fb.max_tier || 1),
    baseStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: Number(fb.eff_mag || 20), CHA: 0 },
  };
}

export function retireFounderStaffOnReplace(guildState, roomRole, cfg) {
  const mapRoleToId = { pr: 'founder_butler', infirmary: 'founder_medic' };
  const targetId = mapRoleToId[roomRole];
  if (!targetId) return { retired: false };
  const idx = (guildState.roster || []).findIndex((m) => m.id === targetId && m.founder_staff);
  if (idx === -1) return { retired: false };
  const [staff] = guildState.roster.splice(idx, 1);
  if (!Array.isArray(guildState.founder_handover_log)) guildState.founder_handover_log = [];
  guildState.founder_handover_log.push({ id: staff.id, name: staff.name, role: roomRole, day: guildState.day, reason: 'replaced_by_specialist' });
  guildState.chronicle_history.push({
    day: guildState.day,
    entries: [{ priority: 'P1', type: 'founder_handover', text: `【新血接班】${staff.name} 見新任專才正式接手，欣慰地交出鑰匙、告老還鄉（免榮退金、全團 0 離心力）。` }],
  });
  return { retired: true, staffId: staff.id, staffName: staff.name };
}

// ============================================================================
// Formula 1: Economy, Salaries, Threat Reward, Evac/Wipe, Severance, Rank, Debt
// ============================================================================

export function calcWeeklySalary(member, cfg) {
  if (typeof member?.fixed_weekly_salary_mat === 'number') {
    return member.fixed_weekly_salary_mat;
  }
  const f = cfg.economy.salary_formula;
  const x = Math.max(0, Number(member?.total_potential_cap ?? f.cap_offset) - f.cap_offset);
  const base = Math.round(f.base_coeff * Math.pow(f.exp_base, x));
  let traitSum = 0;
  for (const t of member?.traits || []) {
    const color = typeof t === 'string' ? t : t?.color;
    traitSum += Number(f.trait_color_mod?.[color] ?? 0);
  }
  return Math.max(f.min_weekly_mat, Math.round(base * (1 + traitSum)));
}

export function calcMonsterThreatMult(nativeEnemies, cfg) {
  const tr = cfg.economy.expedition_modifiers.monster_threat_reward;
  const list = (nativeEnemies || []).filter((e) => !(e?.isSummon || e?.isReinforcement));
  if (list.length === 0) return 1.0;

  let sum = 0;
  for (const e of list) {
    const dStat = Number(e.statRoll || 0) * tr.stat_roll_weight;
    const dMut = Number(tr.mutation_bonus?.[e.mutationType || 'normal'] ?? 0);
    const dTrait = Number(tr.trait_bonus?.[e.traitTier || 'standard'] ?? 0);
    const dFrenzy = e.isFrenzied ? tr.frenzied_bonus : 0;
    sum += 1 + dStat + dMut + dTrait + dFrenzy;
  }
  return clamp(sum / list.length, tr.min_mult, tr.max_mult);
}

export function calcExpeditionNodeReward(zone, subfloorIdx, nodeIdx, nativeEnemies, cfg) {
  const econ = cfg.economy;
  const zoneBase = Number(econ.expedition_run_mat_by_zone[String(zone)] ?? 100);
  const subMult = 1 + clamp(Number(subfloorIdx || 0), 0, 3) * econ.expedition_modifiers.subfloor_step_bonus;
  const floorRunMat = Math.round(zoneBase * subMult);
  const nodeWeight = Number(econ.expedition_modifiers.node_weights[nodeIdx] ?? 0);
  const threatMult = calcMonsterThreatMult(nativeEnemies, cfg);
  const reward = Math.round(floorRunMat * nodeWeight * threatMult);
  return { reward, threatMult, floorRunMat, nodeWeight };
}

export function applyRankPoints(guildState, delta, cfg) {
  const ranks = cfg.economy.guild_ranks;
  const curIdx = clamp((guildState.rank || 1) - 1, 0, ranks.length - 1);
  const curRankObj = ranks[curIdx];
  guildState.rank_points = Number(guildState.rank_points || 0) + Number(delta || 0);

  let demoted = false;
  let readyToPromote = false;

  // Proposal 29 Block 4: Cap at promote_points (100) without auto-promoting; player triggers promoteGuildRank()
  if (guildState.rank_points >= curRankObj.promote_points && guildState.rank < ranks.length) {
    guildState.rank_points = curRankObj.promote_points;
    guildState.demotion_warning = false;
    readyToPromote = true;
  } else if (guildState.rank_points < 0) {
    if (curRankObj.never_demote) {
      guildState.rank_points = 0;
      guildState.demotion_warning = false;
    } else if (guildState.demotion_warning) {
      guildState.rank = Math.max(1, guildState.rank - 1);
      guildState.rank_points = 50;
      guildState.demotion_warning = false;
      demoted = true;
    } else {
      guildState.rank_points = 0;
      guildState.demotion_warning = true;
    }
  } else if (guildState.rank_points >= 20) {
    guildState.demotion_warning = false;
  }

  return {
    rank: guildState.rank,
    rank_points: guildState.rank_points,
    promoted: false,
    readyToPromote,
    demoted,
    demotion_warning: guildState.demotion_warning,
  };
}

/** Manual Guild Rank Promotion: consumes 100 capped rank_points and grants 50% first-cycle upkeep discount. */
export function promoteGuildRank(guildState, cfg) {
  const ranks = cfg.economy.guild_ranks;
  const curIdx = clamp((guildState.rank || 1) - 1, 0, ranks.length - 1);
  const curRankObj = ranks[curIdx];
  if (guildState.rank >= ranks.length) {
    return { ok: false, reason: 'already_max_rank', rank: guildState.rank };
  }
  if (Number(guildState.rank_points || 0) < curRankObj.promote_points) {
    return { ok: false, reason: 'insufficient_rank_points', rank_points: guildState.rank_points };
  }
  guildState.rank += 1;
  guildState.rank_points = 0;
  guildState.demotion_warning = false;
  guildState.first_cycle_upkeep_half = true;
  return {
    ok: true,
    rank: guildState.rank,
    first_cycle_upkeep_half: true,
  };
}

/** Proposal 29 Block 3: Dynamic emergency free recruit check (anti-softlock) & Rank 1 S/SS cap. */
export function canUseEmergencyFreeRecruit(guildState, cfg) {
  const econ = cfg.economy;
  const rank = clamp(guildState.rank || 1, 1, 7);
  const refreshFee = econ.pr_refresh_base + (rank - 1) * econ.pr_refresh_per_rank;
  const healthyCombatCount = (guildState.roster || []).filter(
    (m) => !m.founder_staff && !m.injured && !m.locked_from_combat
  ).length;
  const bedInfo = getDormBedInfo(guildState, cfg);
  const totalEnergy = guildState.gate_crystals
    ? Object.entries(guildState.gate_crystals).reduce((s, [k, q]) => s + (L4_CRYSTAL_ENERGY[k] || 0) * Math.max(0, q), 0)
    : Number(guildState.gate_materials || 0);
  return {
    allowed: healthyCombatCount < 5 && totalEnergy < refreshFee && bedInfo.free > 0,
    bedFullBlocked: healthyCombatCount < 5 && totalEnergy < refreshFee && bedInfo.free <= 0,
    healthyCombatCount,
    totalEnergy,
    refreshFee,
    bedsFree: bedInfo.free,
  };
}

export function getMaxRecruitGradeForRank(rank = 1, cfg = null) {
  if (rank <= 1) return cfg?.economy?.rank1_max_recruit_grade || 'A';
  if (rank <= 3) return 'S';
  return 'SS';
}

const RANK_RECRUIT_BASE_ODDS = {
  1: { D: 45, C: 35, B: 15, A: 5,  S: 0  },
  2: { D: 30, C: 35, B: 23, A: 11, S: 1  },
  3: { D: 18, C: 30, B: 30, A: 18, S: 4  },
  4: { D: 10, C: 24, B: 32, A: 26, S: 8  },
  5: { D: 5,  C: 16, B: 32, A: 33, S: 14 },
  6: { D: 2,  C: 10, B: 28, A: 38, S: 22 },
  7: { D: 0,  C: 5,  B: 22, A: 43, S: 30 },
};

/** 85% Guild Rank base odds + up to 15% PR officer shift (never breaks Rank 1 S=0% lock). */
export function calcPrRecruitOdds(rank = 1, prOfficer = null) {
  const r = clamp(Math.round(Number(rank) || 1), 1, 7);
  const odds = { ...RANK_RECRUIT_BASE_ODDS[r] };
  if (!prOfficer) return odds;
  const prScore = clamp(
    getEffStat(prOfficer, 'CHA') + getEffStat(prOfficer, 'PER') + Math.min(20, Number(prOfficer.pr_prof || 0)),
    0,
    220
  );
  const shiftBudget = Number(((15 * prScore) / 220).toFixed(2));
  let moved = 0;
  for (const low of ['D', 'C']) {
    if (moved >= shiftBudget) break;
    const take = Math.min(odds[low], shiftBudget - moved);
    odds[low] = Number((odds[low] - take).toFixed(2));
    moved += take;
  }
  if (r <= 1) {
    // Rank 1 strictly keeps S = 0%, splits shifted weight 60/40 to B and A
    odds.B = Number((odds.B + moved * 0.6).toFixed(2));
    odds.A = Number((odds.A + moved * 0.4).toFixed(2));
  } else {
    odds.A = Number((odds.A + moved * 0.7).toFixed(2));
    odds.S = Number((odds.S + moved * 0.3).toFixed(2));
  }
  return odds;
}

const DIPLOMACY_DELTAS = {
  trade: 5,
  gift: 12,
  peaceful_pass: 2,
  open_fight: -18,
  ambush_or_stalk: -30,
};

export function getNpcDiplomacyTier(relation = 0) {
  if (relation >= 50) return 'allied';
  if (relation >= 15) return 'friendly';
  if (relation > -15) return 'neutral';
  if (relation > -50) return 'hostile_friction';
  return 'sworn_enemy';
}

export function applyNpcGuildDiplomacy(npcGuild, actionType, customDelta = null) {
  const delta = customDelta !== null ? Number(customDelta) : (DIPLOMACY_DELTAS[actionType] ?? 0);
  npcGuild.relation = clamp(Math.round(Number(npcGuild.relation || 0) + delta), -100, 100);
  return { relation: npcGuild.relation, delta, tier: getNpcDiplomacyTier(npcGuild.relation) };
}

/** Weekly natural regression toward 0 (-3/+3; deep grudge <= -75 only recovers +1). */
export function tickNpcGuildDiplomacyDecay(npcGuild) {
  const cur = Number(npcGuild.relation || 0);
  if (cur > 0) npcGuild.relation = Math.max(0, cur - 3);
  else if (cur <= -75) npcGuild.relation = Math.min(0, cur + 1);
  else if (cur < 0) npcGuild.relation = Math.min(0, cur + 3);
  return { relation: npcGuild.relation, tier: getNpcDiplomacyTier(npcGuild.relation) };
}

/** Proposal 29 Block 2: Anti-ATM cap on friendly NPC guild 5% crystal gift per run. */
export function calcFriendlyGuildGiftMat(accumMat, zone = 1, cfg) {
  const dgi = cfg.alchemy_and_rift.dynamic_guild_insertion;
  const raw = Math.round(Math.max(0, accumMat) * (dgi.friendly_gift_mat_ratio || 0.05));
  const cap = Number(dgi.friendly_gift_mat_cap_by_zone?.[String(zone)] ?? 15);
  return Math.min(cap, raw);
}

const COMMISSION_PERSONALITY_TAGS = {
  'STR+CON': ['剛猛', '鐵壁', '百折不撓', '巨力', '重甲', '銅牆', '血戰', '不動'],
  'AGI+PER': ['敏銳', '疾風', '高地獵手', '洞察', '閃避', '神射', '暗影', '迅捷'],
  'MAG+CHA': ['博學', '聖潔', '領袖', '處變不驚', '慈悲', '秘術', '奧術', '鼓舞'],
};

/**
 * Proposal 29 Block 1 (Formula 6 — C-2 Smooth Curve + Personality Affinity):
 * Lead contributes 100%, eligible assistants contribute 38% (if nakedSum >= 80% req),
 * matching pure combat personality adds +8% personal pairScore (team bonus cap +16%),
 * R >= 1.00 guarantees 0% minor_scratch; R > 1.05 opens great_success up to 45%; R < 1.00 opens minor_scratch up to 60%.
 */
export function evalTeamCommission(members, rank, days, statPair = ['STR', 'CON'], rng = Math.random, cfg) {
  const tierCfg = cfg.growth.commission_growth.rank_tiers[String(rank)] || cfg.growth.commission_growth.rank_tiers['1'];
  const reqSum = tierCfg.req_stat_sum;
  const assistantMinSum = Math.round(reqSum * 0.80);
  const pairKey = `${statPair[0]}+${statPair[1]}`;
  const affKeywords = COMMISSION_PERSONALITY_TAGS[pairKey] || [];

  const scored = members.map((m) => {
    const rawPair = getEffStat(m, statPair[0]) + getEffStat(m, statPair[1]);
    const persNames = (m.personalities || []).map((p) => (typeof p === 'string' ? p : p?.name || '')).filter(Boolean);
    const hasAff = affKeywords.some((kw) => persNames.some((pn) => pn.includes(kw)));
    return {
      member: m,
      nakedSum: getNakedStatSum(m),
      pairScore: rawPair,
      hasAff,
    };
  });
  scored.sort((a, b) => b.pairScore - a.pairScore);

  let baseEffective = 0;
  let affBonusCount = 0;
  scored.forEach((s, idx) => {
    let contrib = 0;
    if (idx === 0) {
      contrib = s.pairScore;
    } else if (s.nakedSum >= assistantMinSum) {
      contrib = s.pairScore * 0.38;
    }
    if (contrib > 0 && s.hasAff && affBonusCount < 2) {
      contrib *= 1.08;
      affBonusCount++;
    }
    baseEffective += contrib;
  });

  const effectiveScore = baseEffective;
  const targetScore = Math.round((reqSum / 3) * 1.15);
  const ratio = effectiveScore / Math.max(1, targetScore);
  const pGreat = ratio > 1.05 ? Math.min(0.45, Math.max(0, (ratio - 1.05) * 1.0)) : 0;
  const pScratch = ratio < 1.00 ? Math.min(0.60, Math.max(0, (1.00 - ratio) * 1.2)) : 0;
  const roll = rng();
  let outcome = 'success';
  let rollMult = 1.0;
  if (pGreat > 0 && roll < pGreat) {
    outcome = 'great_success';
    rollMult = 1.5;
  } else if (pScratch > 0 && roll < pGreat + pScratch) {
    outcome = 'minor_scratch';
    rollMult = 0.5;
  }

  const matReward = calcCommissionMat(rank, days, rollMult, cfg);
  const commWearPerDay = Number(cfg?.career_retirement?.daily_wear?.commission ?? 2);
  const memberResults = scored.map((s) => {
    addCareerWear(s.member, commWearPerDay * Math.max(1, Number(days || 1)), cfg);
    let xp = calcCommissionXp(rank, s.nakedSum, days, rollMult, cfg);
    if (outcome === 'minor_scratch') {
      // Under-threshold rookies cannot farm 1.40x catchup XP on failed/scratched commissions
      if (s.nakedSum < assistantMinSum) {
        const cappedBase = Math.round(tierCfg.base_daily_xp * (cfg.growth.commission_growth.duration_mult[String(days)] || 1.0) * rollMult);
        xp = Math.min(xp, cappedBase);
      }
      s.member.injured = true;
      s.member.injury_days = Math.max(Number(s.member.injury_days || 0), cfg.injury_medical.commission_minor_scratch_days || 1);
    }
    return { id: s.member.id, xp, injured: Boolean(s.member.injured), injury_days: s.member.injury_days || 0 };
  });

  return { outcome, rollMult, effectiveScore: Number(effectiveScore.toFixed(1)), matReward, memberResults };
}

export function settleEvacOrWipe(guildState, partyStarters, partyBench, accumMat, zone, isWipe, cfg) {
  const ev = cfg.economy.evac_and_wipe;
  let keptMat = 0;
  let rescueFee = 0;

  if (!isWipe) {
    keptMat = Math.round(accumMat * ev.safe_retreat_keep_ratio);
    guildState.gate_materials += keptMat;
    for (const m of [...(partyStarters || []), ...(partyBench || [])]) {
      if (m.isBelligerent) {
        m.strain = clamp(m.strain + ev.safe_retreat_belligerent_strain, 0, 100);
      }
    }
  } else {
    keptMat = Math.round(accumMat * ev.wipe_keep_ratio);
    const zoneBase = Number(cfg.economy.expedition_run_mat_by_zone[String(zone)] ?? 0);
    rescueFee = zone <= 1 ? ev.wipe_rescue_fee_f1 : Math.round(zoneBase * ev.wipe_rescue_fee_ratio_f2_plus);
    guildState.gate_materials -= rescueFee;
    const wipeWear = Number(cfg?.career_retirement?.event_wear?.wipe ?? 25);
    for (const m of partyStarters || []) {
      m.strain = clamp(m.strain + ev.wipe_starter_strain, 0, 100);
      addCareerWear(m, wipeWear, cfg);
    }
    for (const m of partyBench || []) {
      m.strain = clamp(m.strain + ev.wipe_bench_strain, 0, 100);
      addCareerWear(m, wipeWear, cfg);
    }
    applyRankPoints(guildState, cfg.economy.rank_point_deltas.expedition_wipe, cfg);
  }

  if (guildState.gate_materials < cfg.economy.debt_warning.trigger_mat_lt) {
    guildState.debt_warning = true;
  }

  return { isWipe, keptMat, rescueFee, gate_materials: guildState.gate_materials };
}

export function calcSeverance(member, cfg) {
  if (!member || Number(member.merit || 0) <= 0) return 0;
  const sf = cfg.economy.severance_formula;
  const sal = calcWeeklySalary(member, cfg);
  const rawTotal = Math.round(sal * sf.base_salary_mult + member.merit * (sf.merit_flat + sf.merit_salary_ratio * sal));
  return Math.min(Math.round(sal * sf.max_salary_mult), rawTotal);
}

export function rollRetirementChecks(guildState, trigger = 'monthly_settlement', rng = Math.random, cfg) {
  const cr = cfg?.career_retirement;
  if (!cr) return [];
  const minWear = Number(cr.retire_roll?.min_wear ?? 800);
  const hardForce = Number(cr.retire_roll?.hard_force_wear ?? 1000);
  if (!Array.isArray(guildState.pending_retirements)) guildState.pending_retirements = [];
  const existingIds = new Set(guildState.pending_retirements.map((p) => p.memberId));
  const triggered = [];

  for (const m of guildState.roster || []) {
    if (m.founder_staff || existingIds.has(m.id)) continue;
    const wear = Number(m.career_wear || 0);
    if (wear < minWear) continue;
    const forced = wear >= hardForce;
    if (!forced && Number(m.retire_cooldown_days || 0) > 0) continue;

    let hit = forced;
    let prob = 1.0;
    if (!forced) {
      prob = clamp(0.15 + ((wear - minWear) / 10) * 0.03, 0.15, 0.75);
      hit = rng() < prob;
    }
    if (hit) {
      const sal = calcWeeklySalary(m, cfg);
      const multArr = cr.retention_actions?.bonus_stay?.cost_weekly_wage_mult || [2, 4, 8];
      const stayMult = multArr[Math.min(multArr.length - 1, Number(m.retire_retain_count || 0))];
      const entry = {
        memberId: m.id,
        memberName: m.name,
        trigger,
        day: guildState.day,
        forced,
        prob: Number(prob.toFixed(3)),
        honorBonusCost: calcSeverance(m, cfg),
        retainBonusCost: Math.round(sal * stayMult),
        canRetainBonus: !forced,
        canTransferLogistics: !forced && !m.locked_from_combat && !m.logistics_transfer_used,
      };
      guildState.pending_retirements.push(entry);
      triggered.push(entry);
    }
  }
  return triggered;
}

export function resolveRetirementDecision(guildState, memberId, action, cfg) {
  const cr = cfg?.career_retirement;
  if (!Array.isArray(guildState.pending_retirements)) guildState.pending_retirements = [];
  const pIdx = guildState.pending_retirements.findIndex((p) => p.memberId === memberId);
  const pending = pIdx >= 0 ? guildState.pending_retirements[pIdx] : null;
  const member = (guildState.roster || []).find((m) => m.id === memberId);
  if (!member) {
    if (pIdx >= 0) guildState.pending_retirements.splice(pIdx, 1);
    return { ok: false, reason: 'member_not_found' };
  }
  const forced = Number(member.career_wear || 0) >= Number(cr?.retire_roll?.hard_force_wear ?? 1000);

  if (action === 'honor_retire') {
    const bonus = calcSeverance(member, cfg);
    if (guildState.gate_materials < bonus) {
      return { ok: false, reason: 'insufficient_materials', cost: bonus };
    }
    const res = dismissMember(guildState, memberId, true, cfg);
    if (pIdx >= 0) guildState.pending_retirements.splice(pIdx, 1);
    guildState.chronicle_history.push({
      day: guildState.day,
      entries: [{ priority: 'P1', type: 'career_honor_retire', text: `【體面榮退】${member.name} 光榮退役（發放榮退金 ${bonus} 能，裝備全數歸庫）。` }],
    });
    return { ...res, action, cost: bonus, removed: true };
  }

  if (action === 'refuse_kick') {
    // Unpaid retirement ALWAYS applies +12 / +25 strain penalty even if merit == 0
    const allPen = Number(cr?.retirement_settlement?.refuse_bonus_strain_all ?? 12);
    const closePen = Number(cr?.retirement_settlement?.refuse_bonus_strain_close_friend_hwm60 ?? 25);
    const closeThreshold = Number(cfg?.daily_sim?.relationships?.close_bond_hwm_threshold ?? 60);
    for (const other of guildState.roster) {
      if (other.id === memberId) continue;
      const rel = guildState.relationships[relPairKey(memberId, other.id)];
      const isClose = (rel?.hwm || 0) >= closeThreshold;
      other.strain = clamp(other.strain + (isClose ? closePen : allPen), 0, 100);
    }
    if (Array.isArray(member.equipped_gear) && member.equipped_gear.length > 0) {
      guildState.gear_warehouse.push(...member.equipped_gear);
      member.equipped_gear = [];
    }
    guildState.roster = guildState.roster.filter((m) => m.id !== memberId);
    if (pIdx >= 0) guildState.pending_retirements.splice(pIdx, 1);
    guildState.chronicle_history.push({
      day: guildState.day,
      entries: [{ priority: 'P1', type: 'career_refuse_retire', text: `【薄情送客】拒付榮退金打發 ${member.name} 離隊，全團寒心（strain +${allPen}／摯友 +${closePen}）。` }],
    });
    return { ok: true, action, cost: 0, removed: true };
  }

  if (forced) {
    return { ok: false, reason: 'forced_retirement_cannot_retain' };
  }

  if (action === 'bonus_stay') {
    const sal = calcWeeklySalary(member, cfg);
    const multArr = cr?.retention_actions?.bonus_stay?.cost_weekly_wage_mult || [2, 4, 8];
    const stayMult = multArr[Math.min(multArr.length - 1, Number(member.retire_retain_count || 0))];
    const cost = pending ? pending.retainBonusCost : Math.round(sal * stayMult);
    if (guildState.gate_materials < cost) {
      return { ok: false, reason: 'insufficient_materials', cost };
    }
    guildState.gate_materials -= cost;
    member.retire_retain_count = Number(member.retire_retain_count || 0) + 1;
    member.retire_cooldown_days = Number(cr?.retention_actions?.bonus_stay?.cooldown_days ?? 30);
    if (pIdx >= 0) guildState.pending_retirements.splice(pIdx, 1);
    guildState.chronicle_history.push({
      day: guildState.day,
      entries: [{ priority: 'P2', type: 'career_retain_bonus', text: `【破財挽留】支付慰留獎金 ${cost} 能，成功留住 ${member.name} 續約 ${member.retire_cooldown_days} 天。` }],
    });
    return { ok: true, action, cost, removed: false, cooldownDays: member.retire_cooldown_days };
  }

  if (action === 'transfer_logistics') {
    if (member.locked_from_combat || member.logistics_transfer_used) {
      return { ok: false, reason: 'transfer_already_used' };
    }
    member.locked_from_combat = true;
    member.logistics_transfer_used = true;
    member.retire_cooldown_days = Number(cr?.retention_actions?.transfer_to_logistics?.cooldown_days ?? 45);
    if (pIdx >= 0) guildState.pending_retirements.splice(pIdx, 1);
    guildState.chronicle_history.push({
      day: guildState.day,
      entries: [{ priority: 'P2', type: 'career_transfer_logistics', text: `【退居二線】承諾讓 ${member.name} 卸下前線戰甲轉任館內後勤／導師（永久鎖定不出戰，獲 ${member.retire_cooldown_days} 天冷卻）。` }],
    });
    return { ok: true, action, cost: 0, removed: false, lockedFromCombat: true, cooldownDays: member.retire_cooldown_days };
  }

  return { ok: false, reason: 'unknown_action' };
}

export function dismissMember(guildState, memberId, paid, cfg) {
  const idx = guildState.roster.findIndex((m) => m.id === memberId);
  if (idx === -1) return { ok: false, reason: 'not_found' };

  const member = guildState.roster[idx];
  const severance = calcSeverance(member, cfg);
  let paidCost = 0;

  if (paid) {
    paidCost = severance;
    guildState.gate_materials -= paidCost;
  } else if (severance > 0) {
    const sf = cfg.economy.severance_formula;
    const closeThreshold = cfg.daily_sim.relationships.close_bond_hwm_threshold;
    for (const other of guildState.roster) {
      if (other.id === memberId) continue;
      const rel = guildState.relationships[relPairKey(memberId, other.id)];
      const isClose = (rel?.hwm || 0) >= closeThreshold;
      other.strain = clamp(other.strain + (isClose ? sf.unpaid_fire_strain_close : sf.unpaid_fire_strain_all), 0, 100);
    }
  }

  // Always return equipped gear to warehouse (0 equipment loss)
  if (Array.isArray(member.equipped_gear) && member.equipped_gear.length > 0) {
    guildState.gear_warehouse.push(...member.equipped_gear);
    member.equipped_gear = [];
  }

  guildState.roster.splice(idx, 1);
  return { ok: true, memberId, severance, paidCost };
}

const L4_CRYSTAL_ENERGY = { T1: 1, T2: 3, T3: 8, T4: 20, T5: 45, T6: 100, T7: 200, T8: 400 };

function deductLowestTierCrystals(wallet, amount) {
  let rem = Math.max(0, Math.round(amount));
  const spent = {};
  for (const k of ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8']) {
    if (rem <= 0) break;
    const avail = Math.max(0, Math.floor(Number(wallet[k] || 0)));
    if (avail <= 0) continue;
    const unitE = L4_CRYSTAL_ENERGY[k];
    const take = Math.min(avail, Math.ceil(rem / unitE));
    wallet[k] = avail - take;
    spent[k] = take;
    rem -= take * unitE;
  }
  return { spent, remainingDebt: Math.max(0, rem) };
}

export function tickPaydayAndUpkeep(guildState, cfg) {
  const econ = cfg.economy;
  const dw = econ.debt_warning;
  const cycleDays = econ.payday_cycle_days || 30;
  const salaryMult = Number(econ.monthly_salary_mult || 1.0);
  const warnBefore = Number(econ.payday_warning_days_before || 5);
  let isPayday = false;
  const paydayWarning = (guildState.day % cycleDays) === (cycleDays - warnBefore);
  let totalSalaries = 0;
  let upkeep = 0;
  let unpaidUpkeep = false;
  let debtResolved = false;
  let crystalSpent = null;

  if (guildState.day % cycleDays === 0) {
    isPayday = true;
    for (const m of guildState.roster) {
      totalSalaries += Math.round(calcWeeklySalary(m, cfg) * salaryMult);
    }
    const rankObj = econ.guild_ranks[clamp(guildState.rank - 1, 0, econ.guild_ranks.length - 1)];
    let rawUpkeep = Math.round(rankObj.weekly_upkeep_mat * salaryMult);
    if (guildState.first_cycle_upkeep_half) {
      rawUpkeep = Math.round(rawUpkeep * (1 - Number(econ.first_cycle_upkeep_discount ?? 0.5)));
      guildState.first_cycle_upkeep_half = false;
    }
    upkeep = rawUpkeep;
    const wasInDebt = guildState.debt_warning;
    const dueTotal = totalSalaries + upkeep;

    if (guildState.gate_crystals && typeof guildState.gate_crystals === 'object') {
      const res = deductLowestTierCrystals(guildState.gate_crystals, dueTotal);
      crystalSpent = res.spent;
      guildState.gate_materials = Math.max(0, guildState.gate_materials - dueTotal);
      if (res.remainingDebt > 0) {
        guildState.gate_materials = -res.remainingDebt;
      }
    } else {
      guildState.gate_materials -= dueTotal;
    }

    if (guildState.gate_materials < dw.trigger_mat_lt) {
      if (upkeep > 0) {
        unpaidUpkeep = true;
        applyRankPoints(guildState, econ.rank_point_deltas.unpaid_upkeep, cfg);
      }
      if (wasInDebt) {
        for (const m of guildState.roster) {
          if (!m.founder_staff && m.total_potential_cap >= dw.protected_cap_lt) {
            m.strain = clamp(m.strain + dw.consecutive_payday_strain, 0, 100);
          }
        }
      }
    }
  }

  // Daily consecutive debt tracking (10 days = Bankruptcy GAME OVER)
  if (guildState.gate_materials < dw.trigger_mat_lt) {
    guildState.debt_warning = true;
    guildState.debt_days = Number(guildState.debt_days || 0) + 1;
    for (const m of guildState.roster) {
      if (!m.founder_staff && m.total_potential_cap >= dw.protected_cap_lt) {
        m.strain = clamp(m.strain + dw.daily_strain, 0, 100);
      }
    }
    if (guildState.debt_days >= dw.bankruptcy_gameover_days) {
      guildState.game_over = true;
      guildState.game_over_reason = `bankruptcy_${dw.bankruptcy_gameover_days}_days`;
    }
  } else if (guildState.debt_warning) {
    guildState.debt_warning = false;
    guildState.debt_days = 0;
    debtResolved = true;
    for (const m of guildState.roster) {
      m.strain = clamp(m.strain + dw.resolve_strain_relief, 0, 100);
    }
  }

  return {
    isPayday,
    paydayWarning,
    totalSalaries,
    upkeep,
    crystalSpent,
    unpaidUpkeep,
    debt_warning: guildState.debt_warning,
    debt_days: guildState.debt_days,
    debtResolved,
    game_over: guildState.game_over,
  };
}

// ============================================================================
// Formula 2: Growth & Dual-Track Mentoring
// ============================================================================

export function calcFloorLinearDecayMult(floorCap, currentStatSum, cfg = null) {
  const span = Math.max(1, Number(cfg?.growth?.floor_linear_decay_span ?? 20));
  const gap = Number(floorCap ?? 365) - Number(currentStatSum ?? 0);
  if (gap <= 0) return 0;
  return Number(clamp(gap / span, 0, 1).toFixed(4));
}

export function addMemberGrowthXp(member, xpGain, maxStatSumCap, cfg) {
  const perPt = cfg.growth.xp_per_free_stat;
  const hardCap = Math.min(Number(member.total_potential_cap ?? 365), Number(maxStatSumCap ?? 365));
  const getCurTotal = () => getNakedStatSum(member) + Number(member.unspent_ev_points || 0) + Number(member.free_stat_points || 0);
  if (getCurTotal() >= hardCap || xpGain <= 0) {
    return { xpAdded: 0, pointsGained: 0 };
  }

  member.growth_xp = Number(member.growth_xp || 0) + xpGain;
  let pointsGained = 0;
  while (member.growth_xp >= perPt && getCurTotal() < hardCap) {
    member.growth_xp -= perPt;
    member.free_stat_points += 1;
    pointsGained += 1;
  }
  if (getCurTotal() >= hardCap) {
    member.growth_xp = 0;
  }
  return { xpAdded: xpGain, pointsGained };
}

export function calcCommissionXp(rank, nakedSum, days, rollMult, cfg) {
  const cg = cfg.growth.commission_growth;
  const tier = cg.rank_tiers[String(clamp(rank, 1, 7))];
  const delta = tier.req_stat_sum - nakedSum;
  let diffMult = 0.25;
  for (const row of cg.stat_diff_xp_mult) {
    if (delta >= row.min_delta) {
      diffMult = row.mult;
      break;
    }
  }
  const durMult = Number(cg.duration_mult[String(days)] ?? days);
  return Math.round(tier.base_daily_xp * durMult * diffMult * rollMult);
}

export function calcCommissionMat(rank, days, rollMult, cfg) {
  const base = Number(cfg.economy.commission_daily_mat_by_rank[String(clamp(rank, 1, 7))] ?? 10);
  const durMult = Number(cfg.economy.commission_duration_mult[String(days)] ?? days);
  return Math.round(base * durMult * rollMult);
}

export function calcCatchupMult(highestFloorCap, studentNakedSum, cfg) {
  const gap = Math.max(0, highestFloorCap - studentNakedSum);
  for (const row of cfg.growth.mentor_system.catchup_tiers) {
    if (gap >= row.min_gap) return row.mult;
  }
  return 1.0;
}

export function calcMentorSynergy(mentor, student, relObj, cfg) {
  const syn = cfg.growth.mentor_system.synergy;
  let bonus = 0;
  if (getTopStatKey(mentor) === getTopStatKey(student)) {
    bonus += syn.same_top_stat_bonus;
  }
  if (mentor?.weaponType && mentor.weaponType === student?.weaponType) {
    bonus += syn.same_weapon_bonus;
  }
  const relScore = relObj ? Math.max(Number(relObj.friendship || 0), Number(relObj.romance || 0)) : 0;
  const relBonus = Math.min(syn.rel_score_bonus_cap, Math.floor(relScore / syn.rel_score_step) * syn.rel_score_bonus_per_step);
  return Number((1 + bonus + relBonus).toFixed(4));
}

export function calcReducedInheritedThreshold(reqMode, rawThreshold, cfg = null) {
  const tr = cfg?.mentor_skill_inheritance?.threshold_reduction || {
    single_stat: 25,
    single_stat_min: 1,
    dual_stat: 30,
    dual_stat_min: 10,
  };
  if (reqMode === 'single') {
    return Math.max(Number(tr.single_stat_min ?? 1), Number(rawThreshold || 0) - Number(tr.single_stat ?? 25));
  }
  if (reqMode === 'dual') {
    return Math.max(Number(tr.dual_stat_min ?? 10), Number(rawThreshold || 0) - Number(tr.dual_stat ?? 30));
  }
  return 0;
}

export function tickHallTrainingDay(guildState, mentorId, studentIds, highestFloorCap, cfg, skillResolver = null, rng = Math.random) {
  const ht = cfg.growth.mentor_system.hall_training;
  const msi = cfg.mentor_skill_inheritance;
  const mentor = guildState.roster.find((m) => m.id === mentorId && !m.injured && !m.founder_staff);
  if (!mentor) return { ok: false, results: [] };

  const mentorSum = getNakedStatSum(mentor);
  const results = [];
  const chosen = (studentIds || []).slice(0, ht.max_students_per_mentor);

  for (const sid of chosen) {
    const stu = guildState.roster.find((m) => m.id === sid && !m.injured && !m.founder_staff && m.id !== mentorId);
    if (!stu) continue;
    const stuSum = getNakedStatSum(stu);
    const stuTotal = stuSum + Number(stu.unspent_ev_points || 0) + Number(stu.free_stat_points || 0);
    const mentorGap = mentorSum - stuTotal;
    const statDiffBonus = Math.min(ht.stat_diff_xp_cap, Math.max(0, Math.round(mentorGap * ht.stat_diff_xp_ratio)));
    const mentorSpan = Math.max(1, Number(ht.mentor_linear_decay_span ?? 20));
    const catchup = mentorGap <= 0
      ? 0
      : (mentorGap < mentorSpan
        ? Number((mentorGap / mentorSpan).toFixed(4))
        : calcCatchupMult(mentorSum, stuTotal, cfg));
    const relObj = getRelationship(guildState, mentor.id, stu.id, cfg);
    const synergy = calcMentorSynergy(mentor, stu, relObj, cfg);
    const xpGain = catchup <= 0 ? 0 : Math.round((ht.base_daily_xp + statDiffBonus) * catchup * synergy);
    const capLimit = ht.cap_by_mentor_naked_sum ? Math.min(mentorSum, highestFloorCap) : highestFloorCap;
    const applied = addMemberGrowthXp(stu, xpGain, capLimit, cfg);
    applyRelationshipDelta(guildState, mentor.id, stu.id, { friendship: ht.daily_friendship_gain }, cfg);

    let inheritRoll = null;
    if (
      msi &&
      applied.xpAdded > 0 &&
      !stu.inherited_skill_id &&
      stu.inherit_target_skill_id &&
      stu.inherit_target_skill_id !== mentor.inherited_skill_id &&
      typeof skillResolver === 'function'
    ) {
      const skInfo = skillResolver(stu.inherit_target_skill_id);
      if (skInfo && skInfo.mode !== 'none') {
        const mentorStatVal = skInfo.stats.reduce((s, k) => s + Number(mentor.baseStats?.[k] || 0), 0);
        const traineeStatVal = skInfo.stats.reduce((s, k) => s + Number(stu.baseStats?.[k] || 0), 0);
        const reducedReq = calcReducedInheritedThreshold(skInfo.mode, skInfo.threshold, cfg);
        // Mentor must natively know the skill (>= raw threshold) and trainee must meet reduced naked threshold
        if (mentorStatVal >= skInfo.threshold && traineeStatVal >= reducedReq) {
          stu.inherit_active_days = Number(stu.inherit_active_days || 0) + 1;
          const interval = Math.max(1, Number(msi.roll_rules?.interval_active_days ?? 5));
          if (stu.inherit_active_days % interval === 0) {
            const rr = msi.roll_rules || {};
            const mBonus = clamp((mentorStatVal - skInfo.threshold) * (rr.mentor_excess_stat_rate ?? 0.005), 0, rr.mentor_bonus_cap ?? 0.12);
            const tBonus = clamp((traineeStatVal - reducedReq) * (rr.trainee_excess_stat_rate ?? 0.005), 0, rr.trainee_bonus_cap ?? 0.13);
            const prob = clamp((rr.base_prob ?? 0.05) + mBonus + tBonus, rr.final_prob_min ?? 0.05, rr.final_prob_max ?? 0.30);
            const rolled = rng();
            const learned = rolled < prob;
            if (learned) {
              stu.inherited_skill_id = stu.inherit_target_skill_id;
              stu.inherit_target_skill_id = null;
            }
            inheritRoll = {
              skillId: skInfo.id,
              skillName: skInfo.name,
              activeDays: stu.inherit_active_days,
              prob: Number(prob.toFixed(4)),
              learned,
            };
          }
        }
      }
    }

    results.push({ studentId: stu.id, xpGain, ...applied, catchup, synergy, inheritRoll });
  }

  return { ok: true, mentorId, results };
}

export function settleFieldMentoringXp(guildState, starters, rawNodeXp, floorCap, highestFloorCap, isWipe, cfg) {
  const fm = cfg.growth.mentor_system.field_mentoring;
  const results = [];

  for (const stu of starters || []) {
    const stuSum = getNakedStatSum(stu);
    let bestMentor = null;
    let bestSyn = 0;

    for (const cand of starters || []) {
      if (cand.id === stu.id) continue;
      if (getNakedStatSum(cand) - stuSum >= fm.min_naked_stat_lead) {
        const relObj = getRelationship(guildState, cand.id, stu.id, cfg);
        const syn = calcMentorSynergy(cand, stu, relObj, cfg);
        if (syn > bestSyn) {
          bestSyn = syn;
          bestMentor = cand;
        }
      }
    }

    if (isWipe) {
      if (bestMentor) {
        applyRelationshipDelta(guildState, bestMentor.id, stu.id, { friendship: fm.wipe_friendship_gain }, cfg);
      }
      results.push({ memberId: stu.id, mentorId: bestMentor?.id || null, xpGain: 0, pointsGained: 0 });
      continue;
    }

    const capLimit = fm.cap_by_floor_limit ? floorCap : highestFloorCap;
    const stuTotal = stuSum + Number(stu.free_stat_points || 0);
    const floorDecay = calcFloorLinearDecayMult(capLimit, stuTotal, cfg);

    let finalXp = Math.round(rawNodeXp * floorDecay);
    if (bestMentor) {
      const catchup = fm.apply_catchup_to_expedition_xp ? calcCatchupMult(highestFloorCap, stuTotal, cfg) : 1.0;
      finalXp = floorDecay <= 0 ? 0 : Math.round(rawNodeXp * floorDecay * catchup * bestSyn);
      applyRelationshipDelta(guildState, bestMentor.id, stu.id, { friendship: fm.run_friendship_gain }, cfg);
    }

    const applied = addMemberGrowthXp(stu, finalXp, capLimit, cfg);
    results.push({ memberId: stu.id, mentorId: bestMentor?.id || null, xpGain: finalXp, floorDecay, ...applied });
  }

  return results;
}

// ============================================================================
// Formula 3: Injury (L4 【負傷】) & Infirmary
// ============================================================================

export function calcTraumaScore({ endHpPct = 100, koCount = 0, forcedDeploy = false, usedPainkiller = false, isWipe = false, effCon = 0 }, cfg) {
  const tf = cfg.injury_medical.trauma_score_formula;
  const missingHpScore = Math.round((100 - clamp(endHpPct, 0, 100)) * tf.missing_hp_weight);
  const koScore = Math.max(0, koCount) * tf.ko_count_points;
  const forcedScore = forcedDeploy ? (usedPainkiller ? tf.forced_deploy_painkiller_penalty : tf.forced_deploy_penalty) : 0;
  const wipeScore = isWipe ? tf.wipe_bonus : 0;
  const conMit = Math.floor(Math.max(0, effCon) * tf.con_mitigation_ratio);
  return Math.max(0, missingHpScore + koScore + forcedScore + wipeScore - conMit);
}

export function traumaScoreToDays(score, cfg) {
  for (const tier of cfg.injury_medical.trauma_days_tiers) {
    if (score >= tier.min_score) return tier.days;
  }
  return 0;
}

export function applyPostBattleInjury(member, traumaParams, cfg) {
  const im = cfg.injury_medical;
  const score = calcTraumaScore(
    { ...traumaParams, effCon: traumaParams.effCon ?? getEffStat(member, 'CON') },
    cfg
  );
  const calcDays = traumaScoreToDays(score, cfg);
  const mergedDays = Math.min(im.max_injury_days_cap, Math.max(Number(member.injury_days || 0), calcDays));

  member.injury_days = mergedDays;
  member.injured = mergedDays > 0;
  if (!member.injured) {
    member.medic_shortened = false;
  }

  if (traumaParams.forcedDeploy) {
    const fd = im.forced_deploy_while_injured;
    const strainAdd = traumaParams.usedPainkiller ? fd.painkiller_strain_gain : fd.strain_gain;
    member.strain = clamp(member.strain + strainAdd, 0, 100);
    addCareerWear(member, Number(cfg?.career_retirement?.event_wear?.forced_injured_sortie ?? 15), cfg);
  }

  return { score, calcDays, injury_days: member.injury_days, injured: member.injured };
}

/**
 * STRICT L4 -> L2 SNAPSHOT FIREWALL:
 * Returns pre-battle stat multiplier only; NEVER modifies naked stats and NEVER applies L2 grievous.
 */
export function buildL4ToL2Snapshot(member, painkillerTier = null, cfg) {
  const fd = cfg.injury_medical.forced_deploy_while_injured;
  let effective_stat_mult = 1.0;

  if (member?.injured) {
    if (painkillerTier !== null && painkillerTier !== undefined) {
      effective_stat_mult = Number(fd.painkiller_stat_mult_by_tier[String(painkillerTier)] ?? 0.88);
    } else {
      effective_stat_mult = fd.effective_stat_mult;
    }
  }

  return {
    unit_id: member.id,
    effective_stat_mult,
    initial_statuses: [], // NEVER injects L2 'grievous'
    naked_stats_untouched: true,
  };
}

export function tickInfirmaryDay(guildState, cfg) {
  const inf = cfg.injury_medical.infirmary;
  const profCfg = cfg.backoffice_proficiency;

  const patients = guildState.roster
    .filter((m) => m.injured && m.injury_days > 0 && !m.deployed_today)
    .sort((a, b) => b.injury_days - a.injury_days);

  const medics = guildState.roster.filter((m) => m.role === 'infirmary' && !m.injured && !m.deployed_today);
  const medicSlots = [];
  for (const medic of medics) {
    const medScore = getEffStat(medic, 'CHA') + getEffStat(medic, 'CON') + Math.min(profCfg.max_proficiency_cap, medic.medic_prof || 0);
    let tierObj = inf.medic_tiers[inf.medic_tiers.length - 1];
    for (const t of inf.medic_tiers) {
      if (medScore >= t.min_score) {
        tierObj = t;
        break;
      }
    }
    medicSlots.push({ medic, medScore, tierObj, treated: 0 });
  }

  let totalFee = 0;
  const recovered = [];

  for (let i = 0; i < patients.length; i++) {
    const p = patients[i];
    const slotIdx = Math.floor(i / inf.patients_per_medic);
    const slot = medicSlots[slotIdx] || null;
    let feeDiscount = 0;

    if (slot) {
      slot.treated += 1;
      feeDiscount = slot.tierObj.fee_discount;
      if (!p.medic_shortened && slot.tierObj.days_reduce > 0) {
        p.injury_days = Math.max(inf.min_rest_days, p.injury_days - slot.tierObj.days_reduce);
        p.medic_shortened = true;
      }
    }

    const baseFee = Math.max(inf.daily_fee_min_mat, Math.round(calcWeeklySalary(p, cfg) * inf.daily_fee_salary_ratio));
    const actualFee = Math.round(baseFee * (1 - feeDiscount));
    guildState.gate_materials -= actualFee;
    totalFee += actualFee;

    p.injury_days = Math.max(0, p.injury_days - 1);
    if (p.injury_days === 0) {
      p.injured = false;
      p.medic_shortened = false;
      recovered.push(p.id);
    }
  }

  for (const slot of medicSlots) {
    if (slot.treated > 0) {
      slot.medic.medic_prof = Math.min(
        profCfg.max_proficiency_cap,
        Number(slot.medic.medic_prof || 0) + profCfg.gain_per_active_duty_day
      );
    }
  }

  return { patientsCount: patients.length, totalFee, recovered };
}

// ============================================================================
// Formula 4: Relationships, Idle Wishes, Friction, PR Briefing, Chronicle, Party
// ============================================================================

export function getRelationship(guildState, idA, idB, cfg) {
  const key = relPairKey(idA, idB);
  if (!guildState.relationships[key]) {
    const r = cfg.daily_sim.relationships;
    guildState.relationships[key] = {
      cap: r.initial_cap,
      friendship: r.initial_friendship,
      hwm: r.initial_friendship,
      romance: 0,
      jealousy: 0,
      rift: false,
    };
  }
  return guildState.relationships[key];
}

export function applyRelationshipDelta(guildState, idA, idB, deltas, cfg, reason = 'interaction') {
  const rCfg = cfg.daily_sim.relationships;
  const rel = getRelationship(guildState, idA, idB, cfg);
  const before = {
    cap: rel.cap,
    friendship: rel.friendship,
    hwm: rel.hwm,
    romance: rel.romance,
    jealousy: rel.jealousy,
    rift: rel.rift,
  };

  if (deltas.cap) {
    rel.cap = clamp(rel.cap + deltas.cap, 0, rCfg.max_score);
  }

  if (deltas.friendship) {
    let df = deltas.friendship;
    if (df > 0 && rel.friendship < rel.hwm) {
      const belowGap = rel.hwm - rel.friendship;
      const boosted = df * rCfg.hwm_recovery_mult;
      if (boosted <= belowGap) {
        df = Math.round(boosted);
      } else {
        const usedRaw = belowGap / rCfg.hwm_recovery_mult;
        df = Math.round(belowGap + (df - usedRaw));
      }
    }
    rel.friendship = clamp(rel.friendship + df, 0, rel.cap);
  }

  if (rel.friendship > rel.hwm) {
    rel.hwm = rel.friendship;
  }
  rel.rift = (rel.hwm - rel.friendship) >= rCfg.hwm_rift_drop_threshold;

  if (deltas.romance) {
    rel.romance = clamp(rel.romance + deltas.romance, 0, rCfg.max_score);
  }
  if (deltas.jealousy) {
    rel.jealousy = clamp(rel.jealousy + deltas.jealousy, 0, rCfg.max_score);
  }

  const changed =
    before.cap !== rel.cap ||
    before.friendship !== rel.friendship ||
    before.romance !== rel.romance ||
    before.jealousy !== rel.jealousy ||
    before.rift !== rel.rift;
  if (changed) {
    const nameA = (guildState.roster || []).find((m) => m.id === idA)?.name || idA;
    const nameB = (guildState.roster || []).find((m) => m.id === idB)?.name || idB;
    recordSimTrace(guildState, 'relationship_delta', {
      pair: relPairKey(idA, idB),
      names: `${nameA} ↔ ${nameB}`,
      reason,
      deltas: { ...deltas },
      before,
      after: {
        cap: rel.cap,
        friendship: rel.friendship,
        hwm: rel.hwm,
        romance: rel.romance,
        jealousy: rel.jealousy,
        rift: rel.rift,
      },
    });
  }

  return rel;
}

export function tickIdleWishesDay(guildState, rng, cfg) {
  const iw = cfg.daily_sim.idle_wish_engine;
  const rCfg = cfg.daily_sim.relationships;
  const jCfg = rCfg.jealousy;

  const idleMembers = guildState.roster.filter(
    (m) => !m.injured && !m.deployed_today && (!m.role || m.role === 'idle')
  );
  const patients = guildState.roster.filter((m) => m.injured && m.injury_days > 0);
  const events = [];

  for (const m of idleMembers) {
    if (rng() >= iw.daily_trigger_prob) {
      m.strain = clamp(m.strain + iw.no_wish_hall_idle_strain_relief, 0, 100);
      continue;
    }

    const candidates = ['solitude', 'train'];
    const confidePartners = idleMembers.filter(
      (o) => o.id !== m.id && getRelationship(guildState, m.id, o.id, cfg).friendship >= iw.wishes.confide.min_friendship
    );
    if (confidePartners.length > 0) candidates.push('confide');
    if (patients.length > 0) candidates.push('care');
    const datePartners = idleMembers.filter(
      (o) => o.id !== m.id && getRelationship(guildState, m.id, o.id, cfg).romance >= iw.wishes.date.min_romance_mutual
    );
    if (datePartners.length > 0) candidates.push('date');

    const pick = candidates[Math.floor(rng() * candidates.length)];

    if (pick === 'train') {
      const w = iw.wishes.train;
      const others = idleMembers.filter((o) => o.id !== m.id);
      addMemberGrowthXp(m, w.xp, m.total_potential_cap, cfg);
      if (others.length > 0) {
        const partner = others[Math.floor(rng() * others.length)];
        addMemberGrowthXp(partner, w.xp, partner.total_potential_cap, cfg);
        applyRelationshipDelta(guildState, m.id, partner.id, { friendship: w.friendship }, cfg);
        m.strain = clamp(m.strain + w.strain, 0, 100);
        partner.strain = clamp(partner.strain + w.strain, 0, 100);
        events.push({ priority: 'P3', type: 'wish_train', actors: [m.id, partner.id], text: `[館內切磋] ${m.name} 拉著 ${partner.name} 對練切磋 ➔ 雙方各獲 +${w.xp} xp，友情 +${w.friendship}（strain ${w.strain}）` });
      } else {
        events.push({ priority: 'P3', type: 'wish_train_solo', actors: [m.id], text: `[獨自苦練] ${m.name} 趁空檔獨自練習基本功 ➔ 獲得 +${w.xp} xp` });
      }
    } else if (pick === 'confide') {
      const w = iw.wishes.confide;
      const partner = confidePartners[Math.floor(rng() * confidePartners.length)];
      m.strain = clamp(m.strain + w.strain, 0, 100);
      partner.strain = clamp(partner.strain + w.strain, 0, 100);
      applyRelationshipDelta(guildState, m.id, partner.id, { friendship: w.friendship, cap: w.cap }, cfg);
      const cause = m.strain + Math.abs(w.strain) >= 40 ? '因連日承壓' : '在休整空檔';
      events.push({ priority: 'P3', type: 'wish_confide', actors: [m.id, partner.id], text: `[交心傾訴] ${m.name} ${cause}找上 ${partner.name} 吐苦水 ➔ 雙方 strain ${w.strain}，友情 +${w.friendship}（心門 +${w.cap}）` });
    } else if (pick === 'care') {
      const w = iw.wishes.care;
      const patient = patients[Math.floor(rng() * patients.length)];
      patient.strain = clamp(patient.strain + w.patient_strain, 0, 100);
      const rel = getRelationship(guildState, m.id, patient.id, cfg);
      const romAdd = rel.romance >= 20 ? w.romance_if_ge_20 : 0;
      applyRelationshipDelta(guildState, m.id, patient.id, { friendship: w.friendship, romance: romAdd, cap: w.cap }, cfg);
      const romNote = romAdd > 0 ? `、好感 +${romAdd}` : '';
      events.push({ priority: 'P3', type: 'wish_care', actors: [m.id, patient.id], text: `[醫務探病] ${m.name} 帶熱湯到醫務室照看負傷的 ${patient.name} ➔ 傷患 strain ${w.patient_strain}，友情 +${w.friendship}${romNote}` });
    } else if (pick === 'date') {
      const w = iw.wishes.date;
      const partner = datePartners[Math.floor(rng() * datePartners.length)];
      m.strain = clamp(m.strain + w.strain, 0, 100);
      partner.strain = clamp(partner.strain + w.strain, 0, 100);
      applyRelationshipDelta(guildState, m.id, partner.id, { romance: w.romance, friendship: w.friendship, cap: w.cap }, cfg);
      events.push({ priority: 'P1', type: 'wish_date', actors: [m.id, partner.id], text: `[館內約會] ${m.name} 與 ${partner.name} 結伴小聚 ➔ 愛情 +${w.romance}、友情 +${w.friendship}（雙方 strain ${w.strain}）` });

      // Third-party jealousy check
      for (const third of guildState.roster) {
        if (third.id === m.id || third.id === partner.id) continue;
        const relM = getRelationship(guildState, third.id, m.id, cfg);
        const relP = getRelationship(guildState, third.id, partner.id, cfg);
        if (relM.romance >= jCfg.trigger_romance_min) {
          applyRelationshipDelta(guildState, third.id, partner.id, { jealousy: jCfg.rival_gain }, cfg);
          applyRelationshipDelta(guildState, third.id, m.id, { jealousy: jCfg.target_gain }, cfg);
          third.strain = clamp(third.strain + jCfg.self_strain, 0, 100);
          events.push({ priority: 'P1', type: 'jealousy_spike', actors: [third.id, m.id, partner.id], text: `[醋意暗湧] ${third.name} 撞見 ${m.name} 與 ${partner.name} 約會 ➔ 對 ${partner.name} 嫉妒 +${jCfg.rival_gain}（strain +${jCfg.self_strain}）` });
        } else if (relP.romance >= jCfg.trigger_romance_min) {
          applyRelationshipDelta(guildState, third.id, m.id, { jealousy: jCfg.rival_gain }, cfg);
          applyRelationshipDelta(guildState, third.id, partner.id, { jealousy: jCfg.target_gain }, cfg);
          third.strain = clamp(third.strain + jCfg.self_strain, 0, 100);
          events.push({ priority: 'P1', type: 'jealousy_spike', actors: [third.id, partner.id, m.id], text: `[醋意暗湧] ${third.name} 撞見 ${partner.name} 與 ${m.name} 約會 ➔ 對 ${m.name} 嫉妒 +${jCfg.rival_gain}（strain +${jCfg.self_strain}）` });
        }
      }
    } else {
      const w = iw.wishes.solitude;
      m.strain = clamp(m.strain + w.strain, 0, 100);
    }
  }

  // Daily jealousy decay across all pairs
  for (const rel of Object.values(guildState.relationships)) {
    if (rel.jealousy > 0) {
      rel.jealousy = Math.max(0, rel.jealousy + jCfg.daily_decay);
    }
  }

  return events;
}

export function tickFrictionAndPeacemaker(guildState, rng, cfg) {
  const fp = cfg.daily_sim.friction_and_peacemaker;
  const candidates = [];
  const roster = guildState.roster;

  for (let i = 0; i < roster.length; i++) {
    for (let j = i + 1; j < roster.length; j++) {
      const a = roster[i];
      const b = roster[j];
      const rel = getRelationship(guildState, a.id, b.id, cfg);
      const maxStrain = Math.max(a.strain, b.strain);
      if (maxStrain >= fp.trigger_strain_min || rel.jealousy >= fp.trigger_jealousy_min) {
        const prob = clamp(0.03 + (Math.max(0, maxStrain - 45) * 0.005) + (rel.jealousy * 0.003), fp.prob_min, fp.prob_max);
        candidates.push({ a, b, rel, prob });
      }
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((x, y) => y.prob - x.prob);
  const chosen = candidates[0];
  if (rng() >= chosen.prob) return null;

  // Find eligible peacemaker
  const peacemaker = roster.find((p) => {
    if (p.id === chosen.a.id || p.id === chosen.b.id || p.injured || p.deployed_today) return false;
    if (p.strain > fp.peacemaker_max_strain) return false;
    if (getEffStat(p, 'CHA') < fp.peacemaker_min_cha) return false;
    const fA = getRelationship(guildState, p.id, chosen.a.id, cfg).friendship;
    const fB = getRelationship(guildState, p.id, chosen.b.id, cfg).friendship;
    return fA >= fp.peacemaker_min_friendship || fB >= fp.peacemaker_min_friendship;
  });

  const frictionCause = chosen.rel.jealousy >= fp.trigger_jealousy_min ? '積壓醋意' : '高壓煩躁';

  if (peacemaker) {
    const pSucc = clamp(0.45 + (getEffStat(peacemaker, 'CHA') - 45) * 0.008, 0.45, 0.85);
    if (rng() < pSucc) {
      const eff = fp.success_effect;
      chosen.a.strain = clamp(chosen.a.strain + eff.pair_strain, 0, 100);
      chosen.b.strain = clamp(chosen.b.strain + eff.pair_strain, 0, 100);
      applyRelationshipDelta(guildState, chosen.a.id, chosen.b.id, { friendship: eff.pair_friendship }, cfg);
      applyRelationshipDelta(guildState, peacemaker.id, chosen.a.id, { friendship: eff.peacemaker_friendship }, cfg);
      applyRelationshipDelta(guildState, peacemaker.id, chosen.b.id, { friendship: eff.peacemaker_friendship }, cfg);
      return { priority: 'P1', type: 'friction_mediated', actors: [chosen.a.id, chosen.b.id, peacemaker.id], text: `[和事佬勸架] ${chosen.a.name} 與 ${chosen.b.name} 因${frictionCause}起口角，${peacemaker.name} 出面打圓場 ➔ 僅 strain +${eff.pair_strain}、友情 ${eff.pair_friendship}` };
    }
  }

  const fail = fp.fail_effect;
  chosen.a.strain = clamp(chosen.a.strain + fail.pair_strain, 0, 100);
  chosen.b.strain = clamp(chosen.b.strain + fail.pair_strain, 0, 100);
  applyRelationshipDelta(
    guildState,
    chosen.a.id,
    chosen.b.id,
    { friendship: fail.pair_friendship, jealousy: chosen.rel.romance > 0 ? fail.jealousy_if_romance : 0 },
    cfg
  );
  return { priority: 'P1', type: 'friction_escalated', actors: [chosen.a.id, chosen.b.id], text: `[大廳摩擦] ${chosen.a.name} 與 ${chosen.b.name} 因${frictionCause}在大廳大吵一架 ➔ 雙方 strain +${fail.pair_strain}、友情 ${fail.pair_friendship}` };
}

export function buildDailyPrBriefing(guildState, extraP0Events = [], cfg) {
  const prCfg = cfg.daily_sim.daily_pr_briefing;
  const dw = cfg.economy.debt_warning;
  const st = cfg.daily_sim.strain_thresholds;
  const prOfficer = guildState.roster.find((m) => m.role === 'pr' && !m.injured && !m.deployed_today);

  const alerts = [];
  if (guildState.game_over) {
    alerts.push({ code: 'BANKRUPTCY_GAME_OVER', severity: 'P0', text: `連續負債達 ${dw.bankruptcy_gameover_days} 天，公會正式破產倒閉（GAME OVER）` });
  } else if (guildState.debt_warning) {
    const left = Math.max(0, dw.bankruptcy_gameover_days - guildState.debt_days);
    alerts.push({ code: 'DEBT_COUNTDOWN', severity: 'P0', text: `公會材料為負（${guildState.gate_materials}），距破產倒閉尚餘 ${left} 天` });
  }

  if (guildState.demotion_warning) {
    alerts.push({ code: 'RANK_DEMOTION_WARNING', severity: 'P0', text: `公會評級處於降階警戒線，請儘速補齊積分或維持費` });
  }

  const yellowCards = guildState.roster.filter((m) => m.strain >= st.yellow_card_warning);
  if (yellowCards.length > 0) {
    alerts.push({
      code: 'YELLOW_CARD_WARNING',
      severity: 'P0',
      members: yellowCards.map((m) => m.id),
      text: `黃牌最後通牒：${yellowCards.map((m) => `${m.name}(${m.strain})`).join('、')}`,
    });
  }

  for (const ev of extraP0Events || []) {
    alerts.push({ ...ev, severity: 'P0' });
  }

  // Founder staff Day 25 handover reminder
  const fh = cfg?.founder_staff_handover;
  if (fh && guildState.day === Number(fh.warning_day ?? 25)) {
    const remainingFounders = guildState.roster.filter((m) => m.founder_staff);
    if (remainingFounders.length > 0) {
      alerts.push({
        code: 'FOUNDER_HANDOVER_WARNING',
        severity: 'P0',
        text: `創始老後勤交接提醒：${remainingFounders.map((m) => m.name).join('、')} 將於第 ${fh.max_service_days ?? 30} 天月結後告老還鄉，請儘早招募專才接班！`,
      });
    }
  }

  // PR early retirement observation warning (700 for high PR >= 130, 750 for normal PR; none if empty)
  const crWarn = cfg?.career_retirement?.pr_warning;
  if (prOfficer && crWarn) {
    const recon = getPrReconTier(prOfficer, false, cfg);
    const highMin = Number(crWarn.high_pr_score_min ?? 130);
    const warnThreshold = recon.eff_pr_score >= highMin
      ? Number(crWarn.thresholds?.pr_staffed_high ?? 700)
      : Number(crWarn.thresholds?.pr_staffed_normal ?? 750);
    const tpl = crWarn.template || '【人事觀察】{unit_name}似乎已心生退意。';
    for (const m of guildState.roster) {
      if (m.founder_staff || m.pr_retire_warned) continue;
      if (Number(m.career_wear || 0) >= warnThreshold) {
        m.pr_retire_warned = true;
        alerts.push({
          code: 'PR_RETIRE_OBSERVATION',
          severity: 'P0',
          memberId: m.id,
          text: tpl.replace('{unit_name}', m.name),
        });
      }
    }
  }

  return {
    day: guildState.day,
    is_manned: Boolean(prOfficer),
    presenter: prOfficer ? prOfficer.name : prCfg.presenter_fallback_when_unmanned,
    alerts,
  };
}

export function buildDailyChronicle(p1Events = [], p2Events = [], p3Events = [], cfg) {
  const th = cfg.daily_sim.chronicle_throttle;
  const merged = [
    ...(p1Events || []).filter((e) => e.priority !== 'P0'),
    ...(p2Events || []).filter((e) => e.priority !== 'P0'),
    ...(p3Events || []).filter((e) => e.priority !== 'P0'),
  ];
  return merged.slice(0, th.target_daily_max);
}

export function calcPartyCost(rank, attendeeCount, cfg) {
  const rKey = String(clamp(rank || 1, 1, 7));
  const pricing = cfg?.economy?.party_pricing_by_rank?.[rKey];
  const n = Math.max(0, Math.round(Number(attendeeCount || 0)));
  if (pricing) {
    return Math.round(Number(pricing.base_fee || 10) + Number(pricing.per_head || 4) * n);
  }
  return Number(cfg?.economy?.party_cost_by_rank?.[rKey] ?? 40);
}

export function holdExternalParty(guildState, cfg, attendeeIds = null) {
  if (guildState.party_cooldown_left > 0) {
    return { ok: false, reason: 'cooldown', cooldown_left: guildState.party_cooldown_left };
  }
  const minAtt = Number(cfg?.economy?.party_min_attendees ?? 2);
  const availableInHall = guildState.roster.filter((m) => !m.deployed_today && !m.on_commission);
  const attendees = Array.isArray(attendeeIds)
    ? availableInHall.filter((m) => attendeeIds.includes(m.id))
    : availableInHall;

  if (attendees.length < minAtt) {
    return { ok: false, reason: 'too_few_attendees', minAttendees: minAtt, count: attendees.length };
  }

  const cost = Array.isArray(attendeeIds)
    ? calcPartyCost(guildState.rank, attendees.length, cfg)
    : Number(cfg.economy.party_cost_by_rank[String(clamp(guildState.rank, 1, 7))] ?? calcPartyCost(guildState.rank, attendees.length, cfg));
  if (guildState.gate_materials < cost) {
    return { ok: false, reason: 'insufficient_materials', cost };
  }

  guildState.gate_materials -= cost;
  guildState.party_cooldown_left = cfg.economy.party_cooldown_days;
  const gains = cfg.daily_sim.relationships.party_all_gains;

  for (const m of attendees) {
    m.strain = clamp(m.strain + gains.strain, 0, 100);
  }
  for (let i = 0; i < attendees.length; i++) {
    for (let j = i + 1; j < attendees.length; j++) {
      applyRelationshipDelta(
        guildState,
        attendees[i].id,
        attendees[j].id,
        { cap: gains.cap, friendship: gains.friendship, jealousy: gains.jealousy },
        cfg
      );
    }
  }

  return {
    ok: true,
    cost,
    attendeeCount: attendees.length,
    attendeeIds: attendees.map((m) => m.id),
    cooldown_set: guildState.party_cooldown_left,
  };
}

// ============================================================================
// Formula 5: Alchemy Discrete Tiers, Compact 5-Node Rift, Dynamic Guild Insertion, PR Recon
// ============================================================================

export function brewAlchemyPotion(guildState, alchemist, recipeId, targetTier, rng, cfg) {
  const ar = cfg.alchemy_and_rift;
  const profCfg = cfg.backoffice_proficiency;
  const recipe = ar.recipes[recipeId];
  const tierObj = ar.tiers.find((t) => t.tier === targetTier);

  if (!recipe || !tierObj || targetTier < 1 || targetTier > 8) {
    return { ok: false, reason: 'invalid_recipe_or_tier' };
  }
  if (recipe.t8_only && targetTier !== 8) {
    return { ok: false, reason: 'requires_t8_crystal' };
  }
  if (!alchemist || alchemist.injured) {
    return { ok: false, reason: 'alchemist_unavailable' };
  }
  if (alchemist.is_gm_proxy && targetTier > Number(alchemist.max_tier || 1)) {
    return { ok: false, reason: 'gm_proxy_t1_only', max_tier: Number(alchemist.max_tier || 1) };
  }

  // Strict hard unlock gates (alchemy_prof NEVER bypasses!)
  const effMag = getEffStat(alchemist, 'MAG');
  if (guildState.rank < tierObj.rank_req || effMag < tierObj.mag_req) {
    return { ok: false, reason: 'hard_gate_not_met', rank_req: tierObj.rank_req, mag_req: tierObj.mag_req };
  }

  const rawOverMag = Math.max(0, effMag - tierObj.mag_req);
  const bottlesToBrew = rawOverMag >= ar.double_output_over_mag ? 2 : 1;
  const unitCost = Math.round(tierObj.base_cost * recipe.cost_mult);
  const totalCost = unitCost * bottlesToBrew;

  if (guildState.gate_materials < totalCost) {
    return { ok: false, reason: 'insufficient_materials', totalCost };
  }
  guildState.gate_materials -= totalCost;

  // Proficiency improves stability/upgrade after hard gates are met
  const effOverMag = rawOverMag + Math.min(profCfg.max_proficiency_cap, Number(alchemist.alchemy_prof || 0));
  const pDown = clamp(0.30 - effOverMag * 0.0075, 0, 0.30);
  const pUp = clamp(0.20 + effOverMag * 0.005, 0.20, 0.40);

  const subStatVal = getEffStat(alchemist, recipe.substat);
  const pBonus = Math.min(
    ar.bonus_bottle_cap,
    Math.floor(subStatVal / ar.bonus_bottle_substat_step) * ar.bonus_bottle_per_step
  );

  const outputs = [];
  for (let i = 0; i < bottlesToBrew; i++) {
    const r = rng();
    let outTier = targetTier;
    if (r < pDown) outTier = Math.max(0, targetTier - 1);
    else if (r < pDown + pUp) outTier = Math.min(8, targetTier + 1);

    const qty = rng() < pBonus ? 2 : 1;
    outputs.push({ id: recipeId, tier: outTier, qty });

    const existing = guildState.potions.find((p) => p.id === recipeId && p.tier === outTier);
    if (existing) existing.qty += qty;
    else guildState.potions.push({ id: recipeId, tier: outTier, qty });
  }

  // Proficiency gain: +1 per duty_days_per_prof_gain (default 3) active brews, cap 20 (locked at 0 for GM proxy)
  if (!alchemist.is_gm_proxy) {
    const step = Math.max(1, Number(profCfg.duty_days_per_prof_gain || 1));
    alchemist.alchemy_duty_acc = Number(alchemist.alchemy_duty_acc || 0) + 1;
    if (alchemist.alchemy_duty_acc >= step) {
      alchemist.alchemy_duty_acc -= step;
      alchemist.alchemy_prof = Math.min(
        profCfg.max_proficiency_cap,
        Number(alchemist.alchemy_prof || 0) + profCfg.gain_per_active_duty_day
      );
    }
  }

  return { ok: true, bottlesToBrew, totalCost, pDown, pUp, pBonus, outputs, alchemy_prof: Number(alchemist.alchemy_prof || 0), is_gm_proxy: Boolean(alchemist.is_gm_proxy) };
}

/**
 * Stamina Tonic: instant single-member stamina recovery inside rift (daily limit 2).
 * Marks overdraft count so exiting the rift triggers stamina zero-out + strain penalty.
 */
export function drinkStaminaTonic(member, tier = 1, cfg) {
  const recipe = cfg.alchemy_and_rift?.recipes?.potion_stamina_tonic;
  if (!member || !recipe) return { ok: false, reason: 'invalid_target_or_recipe' };
  const limit = Number(recipe.daily_limit_per_member || 2);
  const usedToday = Number(member.daily_tonic_count || 0);
  if (usedToday >= limit) {
    return { ok: false, reason: 'daily_tonic_limit_reached', limit };
  }
  const t = clamp(Math.round(Number(tier) || 1), 0, recipe.stamina_pct_by_tier.length - 1);
  const pct = recipe.stamina_pct_by_tier[t];
  const maxStam = Number(member.staminaMax || 100);
  const gain = Math.round(maxStam * pct);
  member.stamina = clamp(Number(member.stamina ?? maxStam) + gain, 0, maxStam);
  member.daily_tonic_count = usedToday + 1;
  member.tonic_overdraft_bottles = Number(member.tonic_overdraft_bottles || 0) + 1;
  return {
    ok: true,
    gain,
    stamina: member.stamina,
    overdraftBottles: member.tonic_overdraft_bottles,
  };
}

/** Settle stamina tonic overdraft immediately upon exiting the rift back to town. */
export function settleOutOfRiftOverdraft(member, cfg) {
  const bottles = Number(member?.tonic_overdraft_bottles || 0);
  if (bottles <= 0) return { triggered: false, bottles: 0, strainAdded: 0 };
  const perBottle = Number(cfg.alchemy_and_rift?.recipes?.potion_stamina_tonic?.overdraft_strain_per_bottle || 6);
  const wearPerBottle = Number(cfg?.career_retirement?.event_wear?.stamina_potion_overdraft_per_bottle ?? 5);
  const strainAdded = bottles * perBottle;
  member.stamina = 0;
  member.strain = clamp(Number(member.strain || 0) + strainAdded, 0, 100);
  addCareerWear(member, bottles * wearPerBottle, cfg);
  member.tonic_overdraft_bottles = 0;
  member.daily_tonic_count = 0;
  return { triggered: true, bottles, strainAdded, stamina: 0, strain: member.strain };
}

export function buildCompact5NodeRiftRoute(zone, subfloorIdx, cfg) {
  const weights = cfg.economy.expedition_modifiers.node_weights;
  const types = ['normal', 'normal', 'normal', 'elite', 'boss'];
  return {
    zone,
    subfloorIdx,
    campfire_removed: true,
    bench_hp_regen_per_win: cfg.alchemy_and_rift.bench_hp_regen_per_win,
    nodes: types.map((type, idx) => ({
      node: idx + 1,
      type,
      reward_weight: weights[idx],
    })),
  };
}

export function rollDynamicGuildInsertion(prScore, relationState, policy, rng, cfg) {
  const dgi = cfg.alchemy_and_rift.dynamic_guild_insertion;
  for (const cp of dgi.checkpoints) {
    if (rng() < cp.prob) {
      if (relationState === 'friendly') {
        return {
          triggered: true,
          checkpoint: cp,
          outcome: 'friendly_aid',
          heal_pct: dgi.friendly_heal_pct,
          gift_mat_ratio: dgi.friendly_gift_mat_ratio,
        };
      }

      const pCounter = Math.min(dgi.pr_counter_scout_cap, Math.floor(Math.max(0, prScore) / 10) * dgi.pr_counter_scout_per_10);
      const scouted = rng() < pCounter;

      if (scouted && policy === 'avoid') {
        return { triggered: true, checkpoint: cp, outcome: 'evaded_cleanly', scouted: true, ambush_ctb: 0 };
      }
      if (!scouted && policy === 'retreat') {
        return { triggered: true, checkpoint: cp, outcome: 'ambush_retreat', scouted: false, lose_mat_ratio: dgi.retreat_lose_ratio };
      }

      return {
        triggered: true,
        checkpoint: cp,
        outcome: 'guild_battle',
        scouted,
        ambush_ctb: scouted ? 0 : dgi.ambush_ctb_advantage,
        pve_surge_disabled: true,
        win_bonus_mat_ratio: dgi.counter_win_bonus_mat_ratio,
        win_bonus_xp: dgi.counter_win_bonus_xp,
      };
    }
  }
  return { triggered: false };
}

export function getPrReconTier(prOfficer, friendlyBonus = false, cfg) {
  const ds = cfg.daily_sim;
  const profCfg = cfg.backoffice_proficiency;

  if (!prOfficer || prOfficer.injured) {
    return {
      eff_pr_score: 0,
      tier: friendlyBonus ? 5 : 1,
      label: friendlyBonus ? ds.pr_recon_tiers[0].label : ds.pr_recon_tiers[ds.pr_recon_tiers.length - 1].label,
      daily_commission_slots: ds.daily_commission_board_base,
    };
  }

  const eff_pr_score =
    getEffStat(prOfficer, 'CHA') +
    getEffStat(prOfficer, 'PER') +
    Math.round(Number(prOfficer.avg_gear_tier || 0) * 10) +
    Math.min(profCfg.max_proficiency_cap, Number(prOfficer.pr_prof || 0));

  let tierObj = ds.pr_recon_tiers[ds.pr_recon_tiers.length - 1];
  if (friendlyBonus) {
    tierObj = ds.pr_recon_tiers[0];
  } else {
    for (const t of ds.pr_recon_tiers) {
      if (eff_pr_score >= t.min_score) {
        tierObj = t;
        break;
      }
    }
  }

  const daily_commission_slots =
    eff_pr_score >= ds.daily_commission_board_pr_bonus_score
      ? ds.daily_commission_board_pr_max
      : ds.daily_commission_board_base;

  return { eff_pr_score, tier: tierObj.tier, label: tierObj.label, daily_commission_slots };
}

// ============================================================================
// Unified 1-Day Calendar Orchestrator
// ============================================================================

export function advanceGuildDay(guildState, dayActions = {}, rng = Math.random, cfg) {
  if (guildState.game_over) {
    return { ok: false, reason: 'already_game_over' };
  }

  const profCfg = cfg.backoffice_proficiency;
  guildState.day += 1;
  guildState.party_cooldown_left = Math.max(0, Number(guildState.party_cooldown_left || 0) - 1);
  guildState.gm_proxy_used_today = false;
  guildState.gm_proxy_room_today = null;

  const p0Events = [...(dayActions.p0Events || [])];
  const p1Events = [...(dayActions.p1Events || [])];
  const p2Events = [...(dayActions.p2Events || [])];
  const p3Events = [...(dayActions.p3Events || [])];

  // 0. Founder staff max service tenure check (retire peacefully at start of Day 31 after Day 30 settlement)
  const fhCfg = cfg?.founder_staff_handover;
  const maxFounderDays = Number(fhCfg?.max_service_days ?? 30);
  if (fhCfg && guildState.day > maxFounderDays) {
    const retiringFounders = guildState.roster.filter((m) => m.founder_staff);
    if (retiringFounders.length > 0) {
      const names = retiringFounders.map((m) => m.name).join('、');
      guildState.roster = guildState.roster.filter((m) => !m.founder_staff);
      if (!Array.isArray(guildState.founder_handover_log)) guildState.founder_handover_log = [];
      for (const rf of retiringFounders) {
        guildState.founder_handover_log.push({ id: rf.id, name: rf.name, role: rf.role, day: guildState.day, reason: 'tenure_30d_completed' });
      }
      p0Events.push({
        code: 'FOUNDER_TENURE_COMPLETED',
        text: `首月 30 天期滿：${names} 已完成扶植少爺的使命、正式告老還鄉！（空缺房間可指派新專才，或由會長每日代班 1 崗過渡）`,
      });
      p1Events.push({
        priority: 'P1',
        type: 'founder_tenure_retire',
        text: `【告老還鄉】${names} 撐滿首月 30 天後安心退休返鄉，全團列隊歡送。`,
      });
    }
  }

  // 1. Infirmary tick
  const infirmaryRes = tickInfirmaryDay(guildState, cfg);
  if (infirmaryRes.recovered.length > 0) {
    p2Events.push({ priority: 'P2', type: 'infirmary_recovered', text: `康復出院：${infirmaryRes.recovered.join('、')}` });
  }

  // 2. Hall mentoring tick (optional)
  let trainingRes = null;
  if (dayActions.hallTraining) {
    const { mentorId, studentIds, highestFloorCap, skillResolver } = dayActions.hallTraining;
    trainingRes = tickHallTrainingDay(guildState, mentorId, studentIds, highestFloorCap, cfg, skillResolver, rng);
    for (const tr of trainingRes.results || []) {
      if (tr.inheritRoll?.learned) {
        const stuName = guildState.roster.find((x) => x.id === tr.studentId)?.name || tr.studentId;
        p1Events.push({
          priority: 'P1',
          type: 'mentor_skill_inherited',
          text: `🌟【絕學親授】${stuName} 在駐館導師傾囊相授下頓悟，成功習得終身絕學《${tr.inheritRoll.skillName}》！`,
        });
      }
    }
  }

  // 3. Alchemy brewing tick (optional)
  let alchemyRes = null;
  if (dayActions.alchemy) {
    const { alchemistId, recipeId, targetTier } = dayActions.alchemy;
    const alch = guildState.roster.find((m) => m.id === alchemistId);
    alchemyRes = brewAlchemyPotion(guildState, alch, recipeId, targetTier, rng, cfg);
  }

  // 4. PR & Forge proficiency daily ticks
  for (const m of guildState.roster) {
    if (m.injured || m.deployed_today) continue;
    if (m.role === 'pr') {
      m.pr_prof = Math.min(profCfg.max_proficiency_cap, Number(m.pr_prof || 0) + profCfg.gain_per_active_duty_day);
    } else if (m.role === 'forge' && dayActions.forgedToday) {
      m.forge_prof = Math.min(profCfg.max_proficiency_cap, Number(m.forge_prof || 0) + profCfg.gain_per_active_duty_day);
    }
  }

  // 5. Idle wishes & Friction
  const wishEvents = tickIdleWishesDay(guildState, rng, cfg);
  for (const e of wishEvents) {
    if (e.priority === 'P1') p1Events.push(e);
    else p3Events.push(e);
  }

  const frictionEv = tickFrictionAndPeacemaker(guildState, rng, cfg);
  if (frictionEv) p1Events.push(frictionEv);

  // 6. Auto-quit check (strain >= 100)
  const st = cfg.daily_sim.strain_thresholds;
  const quitIds = guildState.roster.filter((m) => m.strain >= st.auto_quit).map((m) => m.id);
  for (const qid of quitIds) {
    const m = guildState.roster.find((x) => x.id === qid);
    if (!m) continue;
    const closeThreshold = cfg.daily_sim.relationships.close_bond_hwm_threshold;
    for (const other of guildState.roster) {
      if (other.id === qid) continue;
      const rel = guildState.relationships[relPairKey(qid, other.id)];
      if ((rel?.hwm || 0) >= closeThreshold) {
        other.strain = clamp(other.strain + st.auto_quit_close_bond_strain, 0, 100);
      }
    }
    if (Array.isArray(m.equipped_gear) && m.equipped_gear.length > 0) {
      guildState.gear_warehouse.push(...m.equipped_gear);
      m.equipped_gear = [];
    }
    guildState.roster = guildState.roster.filter((x) => x.id !== qid);
    p0Events.push({ code: 'MEMBER_AUTO_QUIT', text: `${m.name} 因壓力爆表正式離隊（裝備已全數歸庫）` });
  }

  // 7. Payday, Upkeep & 10-day Bankruptcy GAME OVER
  const paydayRes = tickPaydayAndUpkeep(guildState, cfg);

  // 8. Daily Career Wear accumulation (+4 expedition / +1 logistics or idle), cooldown tick & monthly retirement check
  const dwCfg = cfg?.career_retirement?.daily_wear || { expedition: 4, logistics: 1, idle: 1 };
  for (const m of guildState.roster) {
    if (!m.founder_staff) {
      if (Number(m.retire_cooldown_days || 0) > 0) {
        m.retire_cooldown_days = Math.max(0, m.retire_cooldown_days - 1);
      }
      const wAdd = m.deployed_today
        ? Number(dwCfg.expedition ?? 4)
        : (m.role && m.role !== 'idle' ? Number(dwCfg.logistics ?? 1) : Number(dwCfg.idle ?? 1));
      addCareerWear(m, wAdd, cfg);
    }
    m.deployed_today = false;
  }

  if (paydayRes.isPayday) {
    const retTriggered = rollRetirementChecks(guildState, 'monthly_settlement', rng, cfg);
    for (const rt of retTriggered) {
      p0Events.push({
        code: 'MEMBER_RETIREMENT_REQUEST',
        memberId: rt.memberId,
        text: `${rt.memberName} 於月結後向會長提出退役申請${rt.forced ? '（職涯已達極限，強制退役）' : '（請於後勤廳決定榮退或慰留）'}！`,
      });
    }
  }

  // 9. Build P0 PR Briefing & P1-P3 Chronicle + Unthrottled Daily Debug Trace Snapshot
  const prBriefing = buildDailyPrBriefing(guildState, p0Events, cfg);
  const chronicle = buildDailyChronicle(p1Events, p2Events, p3Events, cfg);
  guildState.last_pr_briefing = prBriefing;
  guildState.chronicle_history.push({ day: guildState.day, entries: chronicle });

  recordSimTrace(guildState, 'daily_summary', {
    gate_materials: guildState.gate_materials,
    rank: guildState.rank,
    dorm_level: guildState.dorm_level || 0,
    p0_alerts: prBriefing.alerts.map((a) => a.code || a.text),
    chronicle_count: chronicle.length,
    wishes_and_friction: [...p1Events, ...p3Events].map((e) => ({ type: e.type, actors: e.actors, text: e.text })),
    training_inherit: (trainingRes?.results || []).filter((r) => r.inheritRoll).map((r) => ({ studentId: r.studentId, ...r.inheritRoll })),
    roster_vitals: (guildState.roster || []).map((m) => ({
      id: m.id,
      name: m.name,
      role: m.role,
      strain: m.strain,
      career_wear: m.career_wear || 0,
      injured: Boolean(m.injured),
    })),
  });

  return {
    ok: true,
    day: guildState.day,
    infirmaryRes,
    trainingRes,
    alchemyRes,
    paydayRes,
    prBriefing,
    chronicle,
  };
}

// ============================================================================
// Guild Master Room: Bedroom Rest (Auto-advance) & 10-Slot Simulation Board
// ============================================================================

export function restInBedroomUntilNextNode(guildState, options = {}, rng = Math.random, cfg) {
  const brCfg = cfg.bedroom_rest || { default_max_auto_days: 14, wake_on_p0_alert: true, wake_on_patient_recovered: true, wake_on_payday: true };
  const maxDays = Math.max(1, Number(options.maxDays ?? brCfg.default_max_auto_days ?? 14));
  const dailySummaries = [];
  let stopReason = 'max_days_reached';

  for (let i = 0; i < maxDays; i++) {
    const dayRes = advanceGuildDay(guildState, options.dailyActions || {}, rng, cfg);
    if (!dayRes.ok) {
      stopReason = dayRes.reason || 'stopped';
      break;
    }
    dailySummaries.push({
      day: dayRes.day,
      recovered: dayRes.infirmaryRes.recovered,
      isPayday: dayRes.paydayRes.isPayday,
      p0Count: dayRes.prBriefing.alerts.length,
      chronicleCount: dayRes.chronicle.length,
    });

    if (guildState.game_over) {
      stopReason = 'game_over';
      break;
    }
    if (brCfg.wake_on_p0_alert && dayRes.prBriefing.alerts.length > 0) {
      stopReason = 'p0_pr_alert';
      break;
    }
    if (brCfg.wake_on_patient_recovered && dayRes.infirmaryRes.recovered.length > 0) {
      stopReason = 'patient_recovered';
      break;
    }
    if (options.commissionDueDay && guildState.day >= options.commissionDueDay) {
      stopReason = 'commission_completed';
      break;
    }
    if (brCfg.wake_on_payday && dayRes.paydayRes.isPayday) {
      stopReason = 'payday';
      break;
    }
  }

  return {
    ok: true,
    days_slept: dailySummaries.length,
    current_day: guildState.day,
    stop_reason: stopReason,
    daily_summaries: dailySummaries,
    last_pr_briefing: guildState.last_pr_briefing,
  };
}

export function recordSimBoardSlot(guildState, snapshot, cfg) {
  const maxSlots = Number(cfg?.sim_board?.max_slots ?? 10);
  if (!Array.isArray(guildState.sim_board_slots)) {
    guildState.sim_board_slots = [];
  }
  const slot = {
    id: snapshot.id || `sim_${guildState.day}_${guildState.sim_board_slots.length + 1}`,
    label: snapshot.label || '未命名對手陣容',
    source_type: snapshot.source_type || 'rift_monsters', // 'rift_monsters' | 'npc_guild' | 'friend_blueprint'
    terrain_id: snapshot.terrain_id || 'default',
    recorded_day: guildState.day,
    pinned: Boolean(snapshot.pinned),
    enemies: Array.isArray(snapshot.enemies) ? snapshot.enemies.map((e) => ({ ...e })) : [],
  };

  // Replace if same id already exists
  const existIdx = guildState.sim_board_slots.findIndex((s) => s.id === slot.id);
  if (existIdx !== -1) {
    guildState.sim_board_slots[existIdx] = slot;
    return { ok: true, action: 'updated', slot, total: guildState.sim_board_slots.length };
  }

  if (guildState.sim_board_slots.length >= maxSlots) {
    const victimIdx = guildState.sim_board_slots.findIndex((s) => !s.pinned);
    if (victimIdx === -1) {
      return { ok: false, reason: 'all_slots_pinned', maxSlots };
    }
    guildState.sim_board_slots.splice(victimIdx, 1);
  }

  guildState.sim_board_slots.push(slot);
  return { ok: true, action: 'added', slot, total: guildState.sim_board_slots.length };
}

export function togglePinSimBoardSlot(guildState, slotId) {
  const slot = (guildState.sim_board_slots || []).find((s) => s.id === slotId);
  if (!slot) return { ok: false, reason: 'not_found' };
  slot.pinned = !slot.pinned;
  return { ok: true, slotId, pinned: slot.pinned };
}

export function deleteSimBoardSlot(guildState, slotId) {
  const slots = guildState.sim_board_slots || [];
  const idx = slots.findIndex((s) => s.id === slotId);
  if (idx === -1) return { ok: false, reason: 'not_found' };
  slots.splice(idx, 1);
  return { ok: true, slotId, total: slots.length };
}

export function buildSimBoardMatchup(guildState, slotId, memberIds = [], cfg) {
  const slot = (guildState.sim_board_slots || []).find((s) => s.id === slotId);
  if (!slot) return { ok: false, reason: 'slot_not_found' };

  const squad = [];
  for (const mid of memberIds) {
    const m = guildState.roster.find((x) => x.id === mid);
    if (!m) continue;
    // Sandbox ignores injury & role locks: always 100% healthy full-stat clone
    squad.push({
      unit_id: m.id,
      name: m.name,
      baseStats: { ...m.baseStats },
      effStats: m.effStats ? { ...m.effStats } : { ...m.baseStats },
      effective_stat_mult: 1.0,
      injured: false,
      initial_statuses: [],
    });
  }

  return {
    ok: true,
    is_simulation: true,
    consumes_day: false,
    consumes_potions: false,
    applies_injury: false,
    applies_strain: false,
    grants_rewards: false,
    terrain_id: slot.terrain_id,
    opponent_label: slot.label,
    opponent_source: slot.source_type,
    allies: squad,
    enemies: slot.enemies.map((e) => ({ ...e })),
  };
}

