/**
 * overworld_engine.js — L4 Overworld Real-Time Exploration & Mini-Map Living Scene Engine (M1)
 * 100% 0-Token deterministic ES module.
 *
 * STRICT L4 ISOLATION CONTRACT:
 * - Zero dependency on L2 combat_engine.js or Gambit 2.0.
 * - Uses L4 trauma & stamina merged into Wear Index; NEVER writes L2 grievous.
 * - Pure 5v5 preservation: in_battle entities are immune to mid-battle third-party interruption;
 *   nearby monsters/rival guilds queue as post-battle watchers ("黃雀在後").
 */

export const HEX_DIRS = [
  { q: 1, r: 0, s: -1 },
  { q: 1, r: -1, s: 0 },
  { q: 0, r: -1, s: 1 },
  { q: -1, r: 0, s: 1 },
  { q: -1, r: 1, s: 0 },
  { q: 0, r: 1, s: -1 },
];

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function hexKey(q, r) {
  return `${q},${r}`;
}

export function hexDistance(a, b) {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  const ds = (a.s ?? (-a.q - a.r)) - (b.s ?? (-b.q - b.r));
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(ds));
}

/**
 * 60-degree pizza-slice sector in cube coords (q + r + s === 0):
 * q >= 0 && r <= 0 && s <= 0 && q <= rMax.
 * For rMax = 32, total cells = (33 * 34) / 2 = 561.
 */
export function isInSector(q, r, rMax = 41) {
  const row = -r;
  const col = q - Math.floor(row / 2);
  return row >= 0 && row < 28 && col >= 0 && col < 30;
}

export function createRng(seed = 20261221) {
  let a = (Number(seed) >>> 0) || 1;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getBandForDistance(d, config) {
  const bands = config.map.bands;
  for (const b of bands) {
    if (d >= b.d_min && d <= b.d_max) return b;
  }
  return d <= 0 ? bands[0] : bands[bands.length - 1];
}

export function getNeighborsInSector(q, r, rMax = 32, tilesMap = null) {
  const out = [];
  for (const dir of HEX_DIRS) {
    const nq = q + dir.q;
    const nr = r + dir.r;
    if (!isInSector(nq, nr, rMax)) continue;
    if (tilesMap) {
      const tile = tilesMap.get(hexKey(nq, nr));
      if (!tile || tile.blocked) continue;
    }
    out.push({ q: nq, r: nr, s: -nq - nr });
  }
  return out;
}

export function verifySectorConnectivity(tilesMap, startKey = '0,0', rMax = 32) {
  const walkable = [];
  for (const [k, tile] of tilesMap.entries()) {
    if (!tile.blocked) walkable.push(k);
  }
  if (!tilesMap.has(startKey) || tilesMap.get(startKey).blocked) {
    return { connected: false, visited: 0, totalWalkable: walkable.length };
  }
  const visited = new Set([startKey]);
  const queue = [tilesMap.get(startKey)];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const nb of getNeighborsInSector(cur.q, cur.r, rMax, tilesMap)) {
      const nk = hexKey(nb.q, nb.r);
      if (!visited.has(nk)) {
        visited.add(nk);
        queue.push(tilesMap.get(nk));
      }
    }
  }
  return {
    connected: visited.size === walkable.length,
    visited: visited.size,
    totalWalkable: walkable.length,
  };
}

export function findHexPath(tilesMap, start, goal, rMax = 32, avoidKeys = null) {
  const sk = hexKey(start.q, start.r);
  const gk = hexKey(goal.q, goal.r);
  if (sk === gk) return [];
  const open = [{ q: start.q, r: start.r, g: 0, f: hexDistance(start, goal) }];
  const cameFrom = new Map();
  const gScore = new Map([[sk, 0]]);
  const closed = new Set();

  while (open.length > 0) {
    open.sort((a, b) => a.f - b.f);
    const cur = open.shift();
    const ck = hexKey(cur.q, cur.r);
    if (ck === gk) {
      const path = [];
      let trace = gk;
      while (trace && trace !== sk) {
        const t = tilesMap.get(trace);
        path.push({ q: t.q, r: t.r, s: t.s });
        trace = cameFrom.get(trace);
      }
      return path.reverse();
    }
    closed.add(ck);
    for (const nb of getNeighborsInSector(cur.q, cur.r, rMax, tilesMap)) {
      const nk = hexKey(nb.q, nb.r);
      if (closed.has(nk)) continue;
      let stepCost = 1;
      if (avoidKeys && avoidKeys.has(nk) && nk !== gk) {
        stepCost = 6; // prefer detour around visible threats when pushing
      }
      const tentativeG = cur.g + stepCost;
      if (tentativeG < (gScore.get(nk) ?? Infinity)) {
        cameFrom.set(nk, ck);
        gScore.set(nk, tentativeG);
        open.push({ q: nb.q, r: nb.r, g: tentativeG, f: tentativeG + hexDistance(nb, goal) });
      }
    }
  }
  return [];
}

// ============================================================================
// Stamina + Per-Battle Trauma -> Merged Wear Index (Pure L4)
// ============================================================================

export function calcStaminaMax(baseCon, config) {
  const c = clamp(Number(baseCon || 0), 0, 100);
  return Math.round(config.stamina_and_wear.stamina_base + c * config.stamina_and_wear.stamina_con_mult);
}

export function calcBattleFatigueGain(battleRounds, config = null) {
  const bf = config?.stamina_and_wear?.battle_fatigue || {};
  const startR = Number(bf.start_round ?? 7);
  const step = Math.max(1, Number(bf.round_step ?? 2));
  const maxGain = Number(bf.max_gain_per_battle ?? 6);
  const r = Math.floor(Number(battleRounds || 0));
  if (r < startR) return 0;
  return Math.min(maxGain, Math.floor((r - startR) / step) + 1);
}

export function clearBattleFatigueByPotion(member, config = null) {
  const clearAmt = Number(config?.stamina_and_wear?.battle_fatigue?.potion_clear_stacks ?? 3);
  const before = Number(member?.battleFatigue || 0);
  member.battleFatigue = Math.max(0, Number((before - clearAmt).toFixed(3)));
  return { before, after: member.battleFatigue, cleared: Number((before - member.battleFatigue).toFixed(3)) };
}

export function calcWearIndex(member, config) {
  const sw = config.stamina_and_wear;
  const bfCfg = sw.battle_fatigue || {};
  const maxStam = member.staminaMax || calcStaminaMax(member.baseStats?.CON ?? 20, config);
  const curStam = clamp(member.stamina ?? maxStam, 0, maxStam);
  const fatigueRatio = 1 - curStam / Math.max(1, maxStam);
  const trauma = clamp(Number(member.trauma || 0), 0, 150);
  const analgesicFactor = member.analgesicActive ? 0.5 : 1.0;
  const traumaRatio = clamp((trauma * analgesicFactor) / 100, 0, 1.2);
  const bfMax = Number(bfCfg.max_stacks ?? 10);
  const battleFatigue = clamp(Math.floor(Number(member.battleFatigue || 0)), 0, bfMax);
  const bfWear = battleFatigue * Number(bfCfg.wear_per_stack ?? 3);
  const battleFatigueHealMult = Number(Math.max(0.5, 1 - battleFatigue * Number(bfCfg.heal_penalty_per_stack ?? 0.05)).toFixed(3));
  const wear = Math.round(fatigueRatio * sw.wear_fatigue_weight + traumaRatio * sw.wear_trauma_weight + bfWear);

  let tier = sw.wear_tiers[0];
  for (const t of sw.wear_tiers) {
    if (wear >= t.min_wear && wear <= t.max_wear) {
      tier = t;
      break;
    }
  }
  return {
    wear,
    tierId: tier.id,
    label: tier.label,
    statMult: tier.stat_mult,
    strainPerInterval: tier.strain_per_interval,
    fatigueRatio: Number(fatigueRatio.toFixed(3)),
    trauma,
    battleFatigue,
    battleFatigueHealMult,
  };
}

export function applyPostBattleOverworldTrauma(member, battleOutcome, config) {
  const endHpPct = clamp(Number(battleOutcome.endHpPct ?? 100), 0, 100);
  const startHpPct = clamp(Number(battleOutcome.startHpPct ?? 100), 0, 100);
  const netHpLoss = Math.max(0, startHpPct - endHpPct);
  const ko = battleOutcome.ko ? 1 : 0;
  const wipe = battleOutcome.wipe ? 1 : 0;
  const effCon = Number(member.effStats?.CON ?? member.baseStats?.CON ?? 20);
  const rawDelta = Math.max(
    0,
    Math.round(netHpLoss * 0.5) + ko * 50 + wipe * 25 - Math.floor(effCon * 0.15)
  );
  // Per-battle accumulation capped at 150 (reserve bench spares battle stamina cost, only spending stamina on march/gather)
  member.trauma = clamp((member.trauma || 0) + Math.round(rawDelta * 0.65), 0, 150);
  if (member.role !== 'reserve') {
    const maxStam = member.staminaMax || calcStaminaMax(member.baseStats?.CON ?? 20, config);
    member.stamina = clamp((member.stamina ?? maxStam) - config.stamina_and_wear.cost_battle, 0, maxStam);
  }
  return calcWearIndex(member, config);
}

export function buildOverworldCombatSnapshot(squad, config) {
  const alloc = allocateSquadCarryWeights(squad, config, squad.carryMode || 'reserve_first');
  const allocById = new Map(alloc.perMember.map((p) => [p.id, p]));
  return squad.members.map((m) => {
    const wearInfo = calcWearIndex(m, config);
    const encTier = allocById.get(m.id)?.tier || config.encumbrance.tiers[0];
    // Single clean Wear stat_mult combined with per-unit encumbrance atk_mult, NEVER mutating naked stats or L2 grievous
    const effectiveAtkMult = Number((wearInfo.statMult * encTier.atk_mult).toFixed(3));
    return {
      id: m.id,
      name: m.name,
      role: m.role,
      hpPct: m.hpPct ?? 100,
      wear: wearInfo.wear,
      wearTier: wearInfo.tierId,
      statMult: wearInfo.statMult,
      effectiveAtkMult,
      carryRatio: allocById.get(m.id)?.ratio ?? 0,
      carryTier: encTier.id,
      ctbSpeedMult: encTier.ctb_speed_mult,
      movePointsDelta: encTier.move_points_delta,
      dodgePctDelta: encTier.dodge_pct_delta,
      battleFatigue: wearInfo.battleFatigue,
      battleFatigueHealMult: wearInfo.battleFatigueHealMult,
      grievous: false, // Hard L4 isolation guarantee
    };
  });
}

/**
 * Default auto-allocation: 'reserve_first' fills the 2 reserve porters up to 70% light cap first,
 * keeping the 5 frontline starters light for combat. Also supports 'even'.
 */
export function allocateSquadCarryWeights(squad, config, mode = 'reserve_first') {
  const encCfg = config.encumbrance;
  const squadEnc = calcSquadEncumbrance(squad, config);
  let remWeight = squadEnc.totalWeight;
  const members = squad.members || [];
  const caps = members.map((m) => ({
    id: m.id,
    role: m.role,
    cap: calcUnitCarryCap(m, config),
    assigned: 0,
  }));

  if (mode === 'even') {
    const totalCap = Math.max(1, caps.reduce((s, c) => s + c.cap, 0));
    for (const c of caps) {
      c.assigned = Number(((c.cap / totalCap) * remWeight).toFixed(2));
    }
  } else {
    const reserves = caps.filter((c) => c.role === 'reserve');
    const mains = caps.filter((c) => c.role !== 'reserve');
    // Pass 1: Fill reserves up to 70% light threshold
    for (const r of reserves) {
      if (remWeight <= 0) break;
      const room = r.cap * 0.70;
      const take = Math.min(remWeight, room);
      r.assigned += take;
      remWeight -= take;
    }
    // Pass 2: Spread remaining evenly across mains up to 70%
    if (remWeight > 0 && mains.length > 0) {
      const mainLightCap = mains.reduce((s, c) => s + c.cap * 0.70, 0);
      const takeMain = Math.min(remWeight, mainLightCap);
      for (const m of mains) {
        const share = mainLightCap > 0 ? ((m.cap * 0.70) / mainLightCap) * takeMain : 0;
        m.assigned += share;
      }
      remWeight -= takeMain;
    }
    // Pass 3: Overflow goes to reserves first (70%->100%), then mains
    for (const c of [...reserves, ...mains]) {
      if (remWeight <= 0) break;
      const room = Math.max(0, c.cap - c.assigned);
      const take = Math.min(remWeight, room);
      c.assigned += take;
      remWeight -= take;
    }
  }

  const perMember = caps.map((c) => {
    const ratio = c.cap > 0 ? c.assigned / c.cap : 1;
    let tier = encCfg.tiers[encCfg.tiers.length - 1];
    for (const t of encCfg.tiers) {
      if (ratio <= t.max_ratio) {
        tier = t;
        break;
      }
    }
    return {
      id: c.id,
      role: c.role,
      cap: c.cap,
      assigned: Number(c.assigned.toFixed(2)),
      ratio: Number(ratio.toFixed(3)),
      tier,
    };
  });
  return { mode, totalWeight: squadEnc.totalWeight, perMember };
}

/**
 * Unified trauma scale on return to town: maps overworld trauma directly into L4 infirmary injury_days
 * (<40:0 / 40-64:1 / 65-89:2 / 90-114:3 / 115-144:4 / >=145:5), and settles stamina tonic overdraft.
 */
export function settleExpeditionReturnToInfirmary(squad) {
  const results = [];
  for (const m of squad.members || []) {
    const t = Math.max(0, Math.round(Number(m.trauma || 0)));
    let days = 0;
    if (t >= 145) days = 5;
    else if (t >= 115) days = 4;
    else if (t >= 90) days = 3;
    else if (t >= 65) days = 2;
    else if (t >= 40) days = 1;

    if (days > 0) {
      m.injured = true;
      m.injury_days = Math.min(5, Math.max(Number(m.injury_days || 0), days));
    }
    m.trauma = 0;
    m.battleFatigue = 0;
    m.analgesicActive = false;

    // Out-of-rift stamina tonic overdraft settlement
    let overdraftStrain = 0;
    const bottles = Number(m.tonic_overdraft_bottles || 0);
    if (bottles > 0) {
      overdraftStrain = bottles * 6;
      m.stamina = 0;
      m.strain = clamp(Number(m.strain || 0) + overdraftStrain, 0, 100);
      m.tonic_overdraft_bottles = 0;
      m.daily_tonic_count = 0;
    }
    results.push({
      id: m.id,
      name: m.name,
      injury_days: m.injury_days || 0,
      injured: Boolean(m.injured),
      overdraftStrain,
    });
  }
  squad.state = 'returned';
  squad.expeditionElapsedHours = 0;
  squad._coordWarned = false;
  return results;
}

// ============================================================================
// 7-Unit Encumbrance & Exploration Items
// ============================================================================

export function calcUnitCarryCap(member, config) {
  const eff = member.effStats || member.baseStats || {};
  const con = Number(eff.CON || 0);
  const str = Number(eff.STR || 0);
  const mag = Number(eff.MAG || 0);
  const baseCap = Number(config?.encumbrance?.base_cap ?? 6);
  const conMult = Number(config?.encumbrance?.con_carry_mult ?? 0.25);
  const powMult = Number(config?.encumbrance?.pow_carry_mult ?? 0.25);
  return Math.max(8, Math.round(baseCap + con * conMult + Math.max(str, mag) * powMult));
}

export function getTotalCarriedCrystals(squad) {
  let total = 0;
  for (const qty of Object.values(squad?.inventory?.crystals || {})) {
    total += Math.max(0, Number(qty || 0));
  }
  return total;
}

export const EXPEDITION_CARRY_CAPS = { potions: 15, tents: 2, beacons: 1 };

/**
 * Transparent pre-dispatch pack headroom preview:
 * Reserve 2 members absorb supplies first up to their 70% light-load line;
 * reports remaining headroom for crystals & warns if supplies spill over onto the 5 starters.
 */
export function calcExpeditionPackPreview(squad, config) {
  const encCfg = config.encumbrance;
  const members = squad?.members || [];
  const reserves = members.filter((m) => m.role === 'reserve');
  const reserveTotalCap = reserves.reduce((s, m) => s + calcUnitCarryCap(m, config), 0);
  const reserveLightCap = Number((reserveTotalCap * 0.70).toFixed(2));
  const inv = squad?.inventory || {};
  const potions = Math.min(EXPEDITION_CARRY_CAPS.potions, Math.max(0, Number(inv.potions || 0)));
  const tents = Math.min(EXPEDITION_CARRY_CAPS.tents, Math.max(0, Number(inv.tents || 0)));
  const beacons = Math.min(EXPEDITION_CARRY_CAPS.beacons, Math.max(0, Number(inv.beacons || 0)));
  const supplyWeight = Number(
    (potions * encCfg.potion_weight + tents * encCfg.tent_weight + beacons * encCfg.beacon_weight).toFixed(2)
  );
  const remainingForCrystals = Number(Math.max(0, reserveLightCap - supplyWeight).toFixed(2));
  const spillToStarters = supplyWeight > reserveLightCap;
  const spillWeight = Number(Math.max(0, supplyWeight - reserveLightCap).toFixed(2));
  const t1Weight = Number(config?.crystals?.T1?.weight ?? 3.0);
  const estT1Crystals = Math.floor(remainingForCrystals / t1Weight);
  return {
    potions,
    tents,
    beacons,
    supplyWeight,
    reserveLightCap,
    remainingForCrystals,
    estT1Crystals,
    spillToStarters,
    spillWeight,
  };
}

export function calcSquadEncumbrance(squad, config) {
  const encCfg = config.encumbrance;
  const totalCap = squad.members.reduce((sum, m) => sum + calcUnitCarryCap(m, config), 0);
  const inv = squad.inventory || {};
  const potionWeight = (inv.potions || 0) * encCfg.potion_weight;
  const beaconWeight = (inv.beacons || 0) * encCfg.beacon_weight;
  const tentWeight = (inv.tents || 0) * encCfg.tent_weight;

  let crystalWeight = 0;
  for (const [tier, qty] of Object.entries(inv.crystals || {})) {
    const cInfo = config.crystals[tier];
    if (cInfo && qty > 0) crystalWeight += qty * cInfo.weight;
  }

  const totalWeight = Number((potionWeight + beaconWeight + tentWeight + crystalWeight).toFixed(2));
  const ratio = totalCap > 0 ? totalWeight / totalCap : 1;
  let tier = encCfg.tiers[encCfg.tiers.length - 1];
  for (const t of encCfg.tiers) {
    if (ratio <= t.max_ratio) {
      tier = t;
      break;
    }
  }
  return {
    totalWeight,
    totalCap,
    ratio: Number(ratio.toFixed(3)),
    tier,
  };
}

/**
 * Emergency loot drop fuse: drops lowest-tier crystals first to bring ratio <= 0.70,
 * AND guarantees dropping at least max(2, ceil(25% of carried crystals)) as bait even when already in light load.
 * NEVER drops potions, beacons, or tents.
 */
export function dropLootToLight(squad, config) {
  const dropped = {};
  let droppedCount = 0;
  const tierOrder = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8'];
  const totalBefore = getTotalCarriedCrystals(squad);
  let enc = calcSquadEncumbrance(squad, config);
  if (totalBefore <= 0) return { dropped, droppedCount: 0, enc };
  const minDrop = Math.min(totalBefore, Math.max(2, Math.ceil(totalBefore * 0.25)));

  for (const t of tierOrder) {
    while ((squad.inventory.crystals?.[t] || 0) > 0 && (enc.ratio > 0.70 || droppedCount < minDrop)) {
      squad.inventory.crystals[t] -= 1;
      dropped[t] = (dropped[t] || 0) + 1;
      droppedCount += 1;
      enc = calcSquadEncumbrance(squad, config);
    }
    if (enc.ratio <= 0.70 && droppedCount >= minDrop) break;
  }
  return { dropped, droppedCount, enc };
}

// ============================================================================
// Perception, Vision, Initiative, Ambush & Fog Scouting
// ============================================================================

export function calcVisionRadius(squad, config) {
  const pa = config.perception_and_ambush;
  const maxPer = Math.max(...squad.members.map((m) => Number(m.effStats?.PER ?? m.baseStats?.PER ?? 0)), 0);
  return clamp(pa.vision_base + Math.floor(maxPer / pa.vision_per_divisor), pa.vision_base, pa.vision_max);
}

export function getMainlineAvgPer(squad) {
  const active = squad.members.filter((m) => m.role !== 'reserve').slice(0, 5);
  const list = active.length > 0 ? active : squad.members;
  if (list.length === 0) return 0;
  return list.reduce((s, m) => s + Number(m.effStats?.PER ?? m.baseStats?.PER ?? 0), 0) / list.length;
}

export function calcAmbushMult(attackerAvgPer, defenderAvgPer, config) {
  const pa = config.perception_and_ambush;
  const mult = clamp(pa.ambush_base_mult + (attackerAvgPer - defenderAvgPer) * pa.ambush_per_diff_slope, 0.0, 1.0);
  return {
    mult: Number(mult.toFixed(3)),
    ctbBonus: Math.round(pa.ambush_ctb_base * mult),
    perfectLock: mult >= pa.perfect_lock_threshold,
  };
}

export function resolveEncounterInitiative(playerSquad, npcGuild, playerContext, prTier, rng, config) {
  const pa = config.perception_and_ambush;
  const prBonus = Number(pa.pr_tier_per_bonus[String(prTier || 1)] || 0);
  const playerPer = getMainlineAvgPer(playerSquad) + prBonus;
  const npcPer = Number(npcGuild.avgPer || 35);
  const perDiff = playerPer - npcPer;

  // Fog-of-war PER scouting check to reveal real HP & crystal load
  const scoutChance = clamp(pa.per_scout_base_chance + perDiff * pa.per_scout_diff_slope, 10, 95);
  const scouted = rng() * 100 < scoutChance;

  const intel = scouted
    ? {
        scouted: true,
        hpLabel: npcGuild.hpPct >= 75 ? '血量充沛' : npcGuild.hpPct >= 45 ? '微損掛彩' : '殘血疲敝',
        lootLabel: npcGuild.carriedCrystals >= 12 ? '滿載結晶' : npcGuild.carriedCrystals >= 5 ? '略有收穫' : '輕裝行軍',
      }
    : { scouted: false, hpLabel: '???', lootLabel: '???' };

  const playerHasInitiative = perDiff >= 0;
  if (playerHasInitiative) {
    const options =
      playerContext === 'inside'
        ? [
            { id: 'lay_ambush', label: '就地埋伏（先手伏擊）' },
            { id: 'pack_and_leave', label: '提前收攤撤離' },
            { id: 'trade', label: '現身交易／放行' },
          ]
        : [
            { id: 'ambush', label: '主動偷襲（先手伏擊）' },
            { id: 'trade', label: '主動上前交易' },
            { id: 'evade', label: '繞道離去' },
          ];
    return {
      initiator: 'player',
      context: playerContext,
      perDiff: Number(perDiff.toFixed(1)),
      intel,
      ambushPreview: calcAmbushMult(playerPer, npcPer, config),
      options,
    };
  }

  // NPC guild spotted player first -> NPC chooses intent based on stance & relation
  const stanceCfg = config.npc_guilds.stances[npcGuild.stance] || config.npc_guilds.stances.restock_idle;
  const hostilePressure = stanceCfg.ambush_bias + (npcGuild.relation < 0 ? Math.abs(npcGuild.relation) * 0.004 : -0.15);
  const npcAmbush = rng() < clamp(hostilePressure, 0.05, 0.90);

  if (npcAmbush) {
    const ambush = calcAmbushMult(npcPer, playerPer, config);
    const curCrystals = getTotalCarriedCrystals(playerSquad);
    const estDrop = curCrystals > 0 ? Math.min(curCrystals, Math.max(2, Math.ceil(curCrystals * 0.25))) : 0;
    const defOpts = [{ id: 'fight_defend', label: ambush.perfectLock ? '迎戰（遭近完美鎖定）' : '迎戰' }];
    if (!ambush.perfectLock && curCrystals > 0) {
      defOpts.push({ id: 'drop_and_run', label: `棄貨突圍（丟棄至少 ${estDrop} 顆結晶）` });
    }
    if ((playerSquad.inventory?.beacons || 0) > 0 || ambush.perfectLock || curCrystals <= 0) {
      defOpts.push({ id: 'burn_beacon', label: ambush.perfectLock ? '緊急燒毀傳送信標撤離' : '燒毀傳送信標撤離' });
    }
    return {
      initiator: 'npc',
      npcIntent: 'ambush',
      context: playerContext,
      perDiff: Number(perDiff.toFixed(1)),
      intel,
      ambushPreview: ambush,
      options: defOpts,
    };
  }

  return {
    initiator: 'npc',
    npcIntent: 'hail_trade',
    context: playerContext,
    perDiff: Number(perDiff.toFixed(1)),
    intel,
    options: [
      { id: 'accept_trade', label: '接受對方交易／互換補給' },
      { id: 'peaceful_pass', label: '點頭致意、各自離去' },
      { id: 'counter_attack', label: '翻臉開打' },
    ],
  };
}

// ============================================================================
// Town Natural Rest + External Tavern / Casino Autonomous Relaxation
// ============================================================================

export function tickHomeRestAndRelax(member, days, rng, config) {
  const logs = [];
  const maxStam = member.staminaMax || calcStaminaMax(member.baseStats?.CON ?? 20, config);
  const dailyRec = Math.round(maxStam * config.stamina_and_wear.home_daily_stamina_recovery_pct);

  for (let d = 0; d < days; d++) {
    member.stamina = clamp((member.stamina ?? maxStam) + dailyRec, 0, maxStam);
    // Autonomous relaxation at Tavern or Casino during idle home rest (zero guild treasury cost)
    const roll = rng();
    if ((member.strain || 0) >= 10 && roll < 0.45) {
      const goCasino = roll < 0.20;
      if (goCasino) {
        const v = config.town_relax_venues.casino;
        member.strain = clamp((member.strain || 0) + v.strain_delta, 0, 100);
        member.stamina = clamp(member.stamina + Math.round(maxStam * v.stamina_bonus_pct), 0, maxStam);
        const lucky = rng() < 0.48;
        logs.push(
          lucky
            ? `[外部賭場] ${member.name}休整解壓 ➔ 拿私房錢去賭場小試手氣大贏一筆 ➔ 心情暢快（strain ${v.strain_delta}）`
            : `[外部賭場] ${member.name}休整解壓 ➔ 拿私房錢去賭場放鬆輸光零用錢 ➔ 壓力釋放但燃起下趟賺薪幹勁（strain ${v.strain_delta}）`
        );
      } else {
        const v = config.town_relax_venues.tavern;
        member.strain = clamp((member.strain || 0) + v.strain_delta, 0, 100);
        member.stamina = clamp(member.stamina + Math.round(maxStam * v.stamina_bonus_pct), 0, maxStam);
        logs.push(
          `[外部酒館] ${member.name}返城休整 ➔ 與同袍在酒館小酌閒聊 ➔ 精力回補且情誼升溫（strain ${v.strain_delta}）`
        );
      }
    }
  }
  return { member, logs };
}

// ============================================================================
// World Generation & Living Overworld Simulation
// ============================================================================

export function buildGuildRumorLine(npcGuild, config) {
  const sCfg = config.npc_guilds.stances[npcGuild.stance] || config.npc_guilds.stances.restock_idle;
  return sCfg.rumor_tpl.replace('{name}', npcGuild.name).replace('{band}', npcGuild.preferredBand);
}

export function generateOverworldState(seed, config, playerSquads = []) {
  const rng = createRng(seed);
  const rMax = config.map.sector_r_max;
  const tiles = new Map();

  const cols = Number(config.map.grid_cols || 30);
  const rows = Number(config.map.grid_rows || 28);

  // 1. Build Organic Square Dark Forest (~780 hexes; F1 ~150, F2 ~200, F3 ~230, F4 ~190)
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const r = -row;
      const q = col + Math.floor(row / 2);
      const s = -q - r;
      const d = (col === 0 && row === 0) ? 0 : Math.max(1, Math.round(Math.hypot(col, row)));
      // Carve organic jagged forest coastline on outer edges (protect entrance & far corner)
      const isOuterEdge = col === 0 || col === cols - 1 || row === 0 || row === rows - 1;
      const edgeNoise = Math.sin(col * 1.7 + row * 2.3 + (seed % 97)) * 0.5 + Math.cos(col * 0.9 - row * 1.4) * 0.5;
      if (isOuterEdge && d > 3 && d < 36 && edgeNoise > 0.32) continue;

      const band = getBandForDistance(d, config);
      tiles.set(hexKey(q, r), {
        q,
        r,
        s,
        col,
        row,
        d,
        bandId: band.id,
        blocked: false,
        isTrail: false,
        landmark: d === 0 ? 'gate_entrance' : null,
        resourceNode: null,
        hiddenEvent: false,
        discovered: d <= 3,
      });
    }
  }

  // 2. Natural Ancient-Tree Cliff Chokepoint between F1 & F2 (d === 13) + light forest obstacles (~7%)
  const allCoords = Array.from(tiles.values());
  for (const t of allCoords) {
    if (t.d <= 2 || t.d >= 36) continue;
    // F1 -> F2 cliff ridge at d=13 leaving main central pass (|col - row| <= 2) open for F1 Boss
    if (t.d === 13 && Math.abs(t.col - t.row) > 2 && rng() < 0.68) {
      t.blocked = true;
      continue;
    }
    if (rng() < 0.07) {
      t.blocked = true;
    }
  }
  // Ensure 100% BFS connectivity
  let conn = verifySectorConnectivity(tiles, '0,0', rMax);
  if (!conn.connected) {
    for (const t of allCoords) {
      if (t.blocked) {
        t.blocked = false;
        conn = verifySectorConnectivity(tiles, '0,0', rMax);
        if (conn.connected) break;
      }
    }
  }

  // 3. Place band landmarks (Public Rest Spots in F1/F2/F3, Boss Lairs at chokepoint passes, Outposts on left/right wings)
  const pickWalkableInBand = (bandId, predicate = () => true) => {
    const cands = allCoords.filter(
      (t) => !t.blocked && t.bandId === bandId && !t.landmark && !t.resourceNode && predicate(t)
    );
    if (cands.length === 0) return null;
    return cands[Math.floor(rng() * cands.length)];
  };

  for (const band of config.map.bands) {
    if (band.has_public_rest) {
      const midD = Math.round((band.d_min + band.d_max) * 0.55);
      const restTile = pickWalkableInBand(band.id, (t) => t.d >= midD - 1 && t.d <= midD + 2 && Math.abs(t.col - t.row) <= 4)
        || pickWalkableInBand(band.id, (t) => t.d >= band.d_min + 2 && t.d <= band.d_max - 2);
      if (restTile) restTile.landmark = 'public_rest';
    }
    const bossTile = pickWalkableInBand(band.id, (t) => t.d >= band.d_max - 1 && Math.abs(t.col - t.row) <= 2)
      || pickWalkableInBand(band.id, (t) => t.d >= band.d_max - 1);
    if (bossTile) bossTile.landmark = band.id === 'F4' ? 'area_boss' : 'floor_boss';

    const outpostCnt = Number(band.outpost_count || 0);
    for (let oi = 0; oi < outpostCnt; oi++) {
      // Spread outposts across left wing (row > col) and right wing (col > row)
      const wingPred = oi === 0 ? (t) => t.row > t.col + 1 : (t) => t.col > t.row + 1;
      const ot = pickWalkableInBand(band.id, (t) => t.d >= Math.max(4, band.d_min + 3) && t.d <= band.d_max - 2 && wingPred(t))
        || pickWalkableInBand(band.id, (t) => t.d >= Math.max(3, band.d_min + 2) && t.d <= band.d_max - 1);
      if (ot) {
        ot.landmark = 'outpost';
        ot.outpostId = `outpost_${band.id}_${oi + 1}`;
        ot.outpostLabel = `${band.name}${oi === 0 ? '北翼' : '東翼'}異變前哨`;
        ot.outpostCleared = false;
      }
    }

    const richnessTiers = config.time.gather_richness_tiers || [
      { id: 'normal', label: '普通晶簇', weight: 100, extra_hours: 4.0, yield_min: 4, yield_max: 6, bonus_higher_tier_prob: 0, radius_scale: 0.30 },
    ];
    const totalRichW = richnessTiers.reduce((s, r) => s + r.weight, 0);
    const pickRichness = () => {
      let roll = rng() * totalRichW;
      for (const rt of richnessTiers) {
        roll -= rt.weight;
        if (roll <= 0) return rt;
      }
      return richnessTiers[0];
    };

    for (let i = 0; i < band.node_count; i++) {
      const nt = pickWalkableInBand(band.id);
      if (nt) {
        const rt = pickRichness();
        const totalYield = rt.yield_min + Math.floor(rng() * (rt.yield_max - rt.yield_min + 1));
        const totalHours = Number(config.time.gather_base_hours ?? 4.0) + Number(rt.extra_hours ?? 4.0);
        nt.resourceNode = {
          id: `node_${band.id}_${i}`,
          crystalTier: band.crystal_tier,
          richnessId: rt.id,
          richnessLabel: rt.label,
          radiusScale: rt.radius_scale || 0.30,
          yieldQty: totalYield,
          remainingQty: totalYield,
          gatherHours: totalHours,
          bonusHigherTierProb: rt.bonus_higher_tier_prob || 0,
          cooldownHours: 0,
        };
      }
    }

    const minEv = Number(config.map.ambient_events_per_band_min ?? 1);
    const extraProb = Number(config.map.ambient_events_extra_prob ?? 0.40);
    const evCount = minEv + (rng() < extraProb ? 1 : 0);
    for (let i = 0; i < evCount; i++) {
      const et = pickWalkableInBand(band.id, (t) => !t.hiddenEvent);
      if (et) et.hiddenEvent = true;
    }
  }

  // 3.5 Carve winding ancient forest trails connecting Gate -> F1 Rest -> F1 Boss & F1 Outposts
  const markTrail = (fromTile, toTile) => {
    if (!fromTile || !toTile) return;
    const p = findHexPath(tiles, fromTile, toTile, rMax);
    for (const step of p) {
      const tt = tiles.get(hexKey(step.q, step.r));
      if (tt) tt.isTrail = true;
    }
  };
  const gateTile = tiles.get('0,0');
  const f1Rest = allCoords.find((t) => t.bandId === 'F1' && t.landmark === 'public_rest');
  const f1Boss = allCoords.find((t) => t.bandId === 'F1' && t.landmark === 'floor_boss');
  const f1Outposts = allCoords.filter((t) => t.bandId === 'F1' && t.landmark === 'outpost');
  if (f1Rest) {
    markTrail(gateTile, f1Rest);
    markTrail(f1Rest, f1Boss);
    for (const op of f1Outposts) markTrail(f1Rest, op);
  } else {
    markTrail(gateTile, f1Boss);
  }

  // 4. Spawn living Monsters (moving / staying / in_battle + behavior traits + Frenzied packs)
  const monsters = [];
  const behaviors = ['patrol', 'territorial', 'stalker'];
  let mIdx = 1;
  for (const band of config.map.bands) {
    let frenziedInBand = 0;
    const maxFrenzied = Number(band.frenzied_count ?? 1);
    for (let i = 0; i < band.monster_count; i++) {
      const behavior = behaviors[i % behaviors.length];
      const wantFrenzied = frenziedInBand < maxFrenzied && (i >= band.monster_count - maxFrenzied || rng() < 0.30);
      // F1 Frenzied packs strictly locked to deep band d:7..12 & off mandatory trail (always dodgeable)
      let mt = null;
      if (wantFrenzied && band.id === 'F1') {
        mt = pickWalkableInBand(band.id, (t) => t.d >= 7 && t.d <= 12 && !t.isTrail);
      }
      if (!mt) {
        mt = pickWalkableInBand(band.id, (t) => t.d >= 2);
      }
      if (!mt) continue;
      const isFrenzied = wantFrenzied && (
        band.id === 'F1'
          ? (mt.d >= 7 && mt.d <= 12 && !mt.isTrail)
          : mt.d >= Math.max(4, band.d_min + 3)
      );
      if (isFrenzied) frenziedInBand += 1;
      const basePow = Math.round(band.monster_power_base * (0.9 + rng() * 0.2));
      monsters.push({
        id: `mon_${mIdx++}`,
        name: `${isFrenzied ? '【狂化】' : ''}${band.name}魔物群#${i + 1}`,
        bandId: band.id,
        behavior,
        watcherAggro: behavior === 'territorial' ? 'low' : 'high',
        frenzied: isFrenzied,
        rewardMult: isFrenzied ? 1.5 : 1.0,
        q: mt.q,
        r: mt.r,
        s: mt.s,
        state: behavior === 'territorial' || rng() < 0.45 ? 'staying' : 'moving',
        stateTimer: behavior === 'territorial' ? 6 + Math.floor(rng() * 5) : 2 + Math.floor(rng() * 4),
        moveProgress: 0,
        power: isFrenzied ? Math.round(basePow * 1.2) : basePow,
        hpPct: 100,
        alive: true,
        respawnHours: 0,
        crystalTier: band.crystal_tier,
        battlePartnerId: null,
      });
    }
  }

  // 4.5 Place territorial guards adjacent to rich / motherlode crystal veins (mining risk balance)
  const highValueNodes = allCoords.filter(
    (t) => t.resourceNode && (t.resourceNode.richnessId === 'rich' || t.resourceNode.richnessId === 'motherlode')
  );
  const assignedGuards = new Set();
  for (const nt of highValueNodes) {
    const alreadyGuarded = monsters.some((m) => m.behavior === 'territorial' && hexDistance(m, nt) <= 1);
    if (alreadyGuarded) continue;
    const guard = monsters.find((m) => m.bandId === nt.bandId && m.behavior === 'territorial' && !assignedGuards.has(m.id));
    if (guard) {
      const adj = HEX_DIRS.map((d) => tiles.get(hexKey(nt.q + d.q, nt.r + d.r))).find((t) => t && !t.blocked && t.landmark !== 'public_rest');
      if (adj) {
        guard.q = adj.q;
        guard.r = adj.r;
        guard.s = adj.s;
        guard.state = 'staying';
        guard.guardingNodeKey = hexKey(nt.q, nt.r);
        assignedGuards.add(guard.id);
      }
    }
  }

  // 5. Spawn living NPC Competitive Guilds (Main veteran squads + Junior trainee squads sharing parentGuildId diplomacy/grudge)
  const stanceKeys = Object.keys(config.npc_guilds.stances);
  const publicRestTiles = Array.from(tiles.values()).filter((t) => t.landmark === 'public_rest');
  const npcGuilds = config.npc_guilds.roster.map((g, idx) => {
    let startTile = pickWalkableInBand(g.preferred_band, (t) => t.d >= 3) || tiles.get('2,-1');
    let initState = 'moving';
    let initTimer = 3;
    let initHp = 100;
    // Organic living world: 35% chance an F1/F2 squad starts resting at or near its band's public_rest campfire
    const bandRest = publicRestTiles.find((rt) => rt.bandId === g.preferred_band);
    if (bandRest && rng() < 0.35) {
      startTile = bandRest;
      initState = 'resting_public';
      initTimer = Number(config?.time?.npc_public_rest_hours ?? 5.0);
      initHp = 58 + Math.floor(rng() * 18);
    }
    const stance = g.relation < 0 ? 'hostile_hunt' : stanceKeys[(idx + 1) % stanceKeys.length];
    return {
      id: g.id,
      parentGuildId: g.parent_guild_id || g.id,
      isJuniorSquad: Boolean(g.is_junior_squad),
      name: g.name,
      level: g.level,
      relation: g.relation,
      avgPer: g.avg_per,
      power: g.power,
      preferredBand: g.preferred_band,
      color: g.color,
      stance,
      q: startTile.q,
      r: startTile.r,
      s: startTile.s,
      state: initState, // moving | staying | resting_public | in_battle | resting_town
      stateTimer: initTimer,
      moveProgress: 0,
      hpPct: initHp,
      carriedCrystals: (g.bonus_crystals || 4) + Math.floor(rng() * 6),
      battlePartnerId: null,
      battleRemainingHours: 0,
      tradedThisRun: false,
      encounterCooldownHours: 0,
      restCooldownHours: 0,
      restSpotCooldownHours: 0,
      campfireCooldownHours: 0,
      betrayedByPlayer: false,
      battleFatigue: 0,
    };
  });

  // 6. Initialize Player Squads
  const squads = playerSquads.map((sq, idx) => {
    const members = (sq.members || []).map((m) => {
      const stamMax = calcStaminaMax(m.baseStats?.CON ?? 30, config);
      return {
        ...m,
        staminaMax: stamMax,
        stamina: m.stamina ?? stamMax,
        trauma: m.trauma ?? 0,
        battleFatigue: m.battleFatigue ?? 0,
        strain: m.strain ?? 0,
        hpPct: m.hpPct ?? 100,
      };
    });
    const squadObj = {
      id: sq.id || `squad_${idx + 1}`,
      name: sq.name || `遠征第 ${idx + 1} 隊`,
      q: 0,
      r: 0,
      s: 0,
      policy: sq.policy || 'gather_and_push', // gather_and_push | focus_push
      standingOrder: sq.standingOrder || 'evade_first', // evade_first | fight_first
      popupMode: sq.popupMode || 'key_only', // auto | key_only | all
      autoExplore: Boolean(sq.autoExplore),
      autoReturnOnFullOrTired: Boolean(sq.autoReturnOnFullOrTired),
      autoReturning: false,
      expeditionElapsedHours: Number(sq.expeditionElapsedHours || 0),
      _coordWarned: false,
      state: 'moving', // moving | gathering | camping | resting_public | in_battle | returned
      moveProgress: 0,
      actionRemainingHours: 0,
      actionLabel: '',
      path: [],
      targetCoord: null,
      flowEventHours: 0,
      eventCooldownHours: 0,
      wearStrainClock: 0,
      members,
      inventory: {
        potions: sq.inventory?.potions ?? 8,
        beacons: sq.inventory?.beacons ?? 1,
        tents: sq.inventory?.tents ?? 2,
        crystals: { T1: 0, T2: 0, ...(sq.inventory?.crystals || {}) },
      },
      postBattleWatchers: [],
      miniMap: null,
    };
    return squadObj;
  });

  const world = {
    seed,
    day: 1,
    hour: config.time.day_reset_hour,
    totalHours: 0,
    guildRank: 1,
    prTier: 3,
    areaBossDefeated: false,
    unlockedRestPoints: [],
    eventPool: [],
    triggeredEventIds: [],
    focusedSquadId: squads[0]?.id || null,
    inTown: false,
    autoHandleAllAlerts: false,
    redAlertBanner: null,
    pausedReason: null,
    pendingDecision: null,
    enableInteractiveMonsterDecision: false,
    cruiseEventQueue: [],
    seenHostileIds: new Set(),
    seenNpcGuildIds: new Set(),
    clearedFloorBossBands: [],
    tiles,
    monsters,
    npcGuilds,
    squads,
    logs: [],
    rumors: npcGuilds.map((g) => buildGuildRumorLine(g, config)),
    _rngState: rng,
  };

  for (const sq of world.squads) {
    revealVision(world, sq, config, true);
  }
  return world;
}

export function revealVision(world, squad, config, silentInit = false) {
  const rad = calcVisionRadius(squad, config);
  for (const tile of world.tiles.values()) {
    if (hexDistance(squad, tile) <= rad) {
      if (!tile.discovered && tile.d > 0) {
        const rates = config?.map?.spirit_fruit_drop_rates || { F1: 0.0001, F2: 0.0005, F3: 0.0015, F4: 0.0035 };
        const rate = Number(rates[tile.bandId] ?? 0.0001);
        const rng = world._rngState || Math.random;
        if (rng() < rate) {
          squad.inventory.fruits = (squad.inventory.fruits || 0) + 1;
          world.logs.unshift(`✨【奇蹟發現】${squad.name} 在 ${tile.bandId} 未知裂隙中摘得極稀有【🍎 界門靈果】×1！`);
        }
      }
      tile.discovered = true;
    }
  }
  if (!world.seenHostileIds) world.seenHostileIds = new Set();
  if (!world.seenNpcGuildIds) world.seenNpcGuildIds = new Set();
  if (!Array.isArray(world.cruiseEventQueue)) world.cruiseEventQueue = [];

  for (const mon of world.monsters || []) {
    if (!mon.alive) continue;
    const dist = hexDistance(squad, mon);
    if (dist <= rad && !world.seenHostileIds.has(mon.id)) {
      world.seenHostileIds.add(mon.id);
      if (!silentInit && squad.id === world.focusedSquadId) {
        const isHardThreat = Boolean(mon.frenzied) || dist <= 2;
        world.cruiseEventQueue.push({
          action: isHardThreat ? 'pause' : 'slow_1x',
          trigger: 'new_hostile_in_vision',
          entityId: mon.id,
          coord: { q: mon.q, r: mon.r },
          message: isHardThreat
            ? `🛑 近距／【狂化】威脅逼近：${mon.name} (${mon.q},${mon.r})！已急煞交回指揮權。`
            : `👀 遠處發現巡邏怪：${mon.name}（距離 ${dist} 格），已切回 1x 繼續前進。`,
        });
      }
    }
  }
  for (const npc of world.npcGuilds || []) {
    if (hexDistance(squad, npc) <= rad && !world.seenNpcGuildIds.has(npc.id)) {
      world.seenNpcGuildIds.add(npc.id);
      if (!silentInit && squad.id === world.focusedSquadId) {
        world.cruiseEventQueue.push({
          action: 'pause',
          trigger: 'new_npc_guild_in_vision',
          entityId: npc.id,
          coord: { q: npc.q, r: npc.r },
          message: `🛑 視野內發現競爭公會【${npc.name}】(${npc.q},${npc.r})！已自動煞車。`,
        });
      }
    }
  }
}

export function createMiniMapScene(squad, mode, rng) {
  const tasksByMode = {
    gathering: ['採掘結晶', '警戒放哨', '整理行囊', '搬運礦石'],
    camping: ['搭單次帳篷', '守夜放哨', '生火煮食', '閉目養神'],
    resting_public: ['補給休整', '保養裝備', '營地閒聊', '喝水恢復'],
    event: ['檢視現場', '警戒周遭', '搜集線索', '待命掩護'],
  };
  const taskPool = tasksByMode[mode] || tasksByMode.gathering;
  const actors = squad.members.map((m, idx) => ({
    id: m.id,
    name: m.name,
    role: m.role,
    x: 0.2 + rng() * 0.6,
    y: 0.2 + rng() * 0.6,
    tx: 0.2 + rng() * 0.6,
    ty: 0.2 + rng() * 0.6,
    task: idx === 0 ? taskPool[1] : taskPool[idx % taskPool.length],
    bubble: '',
    bubbleTimer: 0,
  }));
  return {
    mode,
    q: squad.q,
    r: squad.r,
    actors,
    interactions: [],
  };
}

function tickMiniMapScene(world, squad, deltaHours, rng) {
  if (!squad.miniMap) return;
  const mm = squad.miniMap;
  for (const a of mm.actors) {
    const dx = a.tx - a.x;
    const dy = a.ty - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.04) {
      a.tx = 0.15 + rng() * 0.7;
      a.ty = 0.15 + rng() * 0.7;
    } else {
      const step = Math.min(dist, deltaHours * 0.22);
      a.x += (dx / dist) * step;
      a.y += (dy / dist) * step;
    }
    if (a.bubbleTimer > 0) {
      a.bubbleTimer = Math.max(0, a.bubbleTimer - deltaHours);
      if (a.bubbleTimer === 0) a.bubble = '';
    }
  }

  // RimWorld-style organic member interaction inside mini-map
  if (rng() < deltaHours * 0.35 && mm.actors.length >= 2) {
    const i = Math.floor(rng() * mm.actors.length);
    let j = Math.floor(rng() * mm.actors.length);
    if (j === i) j = (i + 1) % mm.actors.length;
    const a = mm.actors[i];
    const b = mm.actors[j];
    const lines = [
      `${a.name} 順手遞水給 ${b.name}`,
      `${a.name} 幫 ${b.name} 分攤了幾顆結晶`,
      `${a.name} 與 ${b.name} 低聲交換警戒視線`,
      `${a.name} 拍拍疲憊的 ${b.name} 打氣`,
    ];
    const line = lines[Math.floor(rng() * lines.length)];
    a.bubble = line;
    a.bubbleTimer = 2.0;
    mm.interactions.unshift(line);
    if (mm.interactions.length > 6) mm.interactions.pop();
    world.logs.unshift(`[小地圖互動] ${line}`);
  }
}

export function startTentCamp(world, squad, config, tentTier = 1) {
  if ((squad.inventory.tents || 0) <= 0) {
    return { ok: false, reason: 'no_tent' };
  }
  if (squad.state === 'in_battle' || squad.state === 'returned') {
    return { ok: false, reason: 'invalid_state' };
  }
  const curTile = world.tiles.get(hexKey(squad.q, squad.r));
  const reqMap = config.encumbrance.tent_required_tier_by_band || { F1: 1, F2: 1, F3: 2, F4: 2 };
  const reqTier = Number(reqMap[curTile?.bandId || 'F1'] ?? 1);
  const underTier = tentTier < reqTier;
  // Single-use tent consumed immediately on pitching (underTier leaks campfire scent +1 aggro ring & penalizes night-watch PER)
  squad.inventory.tents -= 1;
  squad.state = 'camping';
  squad.campUnderTier = underTier;
  squad.campRecoveryMult = underTier ? Number(config.encumbrance.tent_under_tier_recovery_mult ?? 0.5) : 1.0;
  squad.campRaidBonus = underTier ? Number(config.encumbrance.tent_under_tier_raid_bonus ?? 0.25) : 0;
  squad.actionRemainingHours = config.time.tent_camp_hours;
  squad.actionLabel = underTier ? `低階 T${tentTier} 帳篷紮營（氣味外洩・效率折半）` : `T${tentTier} 單次帳篷紮營中`;
  squad.miniMap = createMiniMapScene(squad, 'camping', world._rngState);
  world.logs.unshift(
    underTier
      ? `[紮營警戒] ${squad.name} 於深層使用低階 T${tentTier} 帳篷（回復折半且營火氣味外洩使周圍魔物與敵會嗅覺 +1 格）`
      : `[紮營] ${squad.name} 消耗 1 頂 T${tentTier} 單次帳篷原地紮營（預計 ${config.time.tent_camp_hours}h，由高 PER 成員守夜放哨）`
  );
  return { ok: true, underTier, recoveryMult: squad.campRecoveryMult };
}

/** Synchronize relation & betrayal grudge across all squads sharing the same parent guild (rookie trainee + main veteran). */
export function syncParentGuildDiplomacy(world, npc, nextRelation, betrayedFlag = false) {
  if (!npc) return;
  const clamped = clamp(Math.round(nextRelation), -100, 100);
  npc.relation = clamped;
  if (betrayedFlag) npc.betrayedByPlayer = true;
  const pId = npc.parentGuildId || npc.id;
  if (!world?.npcGuilds || !pId) return;
  let notifiedVeteran = false;
  for (const g of world.npcGuilds) {
    if ((g.parentGuildId || g.id) === pId) {
      g.relation = clamped;
      if (betrayedFlag) {
        g.betrayedByPlayer = true;
        if (g.id !== npc.id && !g.isJuniorSquad && npc.isJuniorSquad && !notifiedVeteran) {
          notifiedVeteran = true;
          world.logs?.unshift(`⚠️ [本家記仇] 我方劫掠【${npc.name}】的消息已傳回本家，深層【${g.name}】已將我方列為必殺報復目標！`);
        }
      }
    }
  }
}

/** Evaluate night-watch sentry PER check & apply proportional partial sleep recovery when a tent camp is raided mid-sleep. */
function resolveInterruptedTentCampSentry(world, squad, intruderPer, intruderName, config) {
  const tentHours = Math.max(0.5, Number(config?.time?.tent_camp_hours ?? 4.0));
  const sleptRatio = clamp(1 - Number(squad.actionRemainingHours || 0) / tentHours, 0.15, 0.75) * 0.5 * Number(squad.campRecoveryMult ?? 1.0);
  for (const m of squad.members || []) {
    m.stamina = clamp(m.stamina + Math.round(m.staminaMax * config.stamina_and_wear.tent_stamina_pct * sleptRatio), 0, m.staminaMax);
    m.hpPct = clamp(m.hpPct + Math.round(config.stamina_and_wear.tent_hp_pct * 100 * sleptRatio), 0, 100);
  }
  const prBonus = Number(config?.perception_and_ambush?.pr_tier_per_bonus?.[String(world?.prTier || 3)] ?? 0);
  const maxPer = Math.max(...(squad.members || []).map((m) => Number(m.effStats?.PER ?? m.baseStats?.PER ?? 20)), 20) + prBonus;
  const reqPer = Number(intruderPer || 32) + (squad.campUnderTier ? 8 : 0);
  const sentryPassed = maxPer >= reqPer;
  const surpriseCtb = sentryPassed ? 0 : Number(config?.campfire_dilemma?.camp_sentry_surprise_ctb ?? 150);
  squad.campUnderTier = false;
  squad.campRecoveryMult = 1.0;
  squad.campRaidBonus = 0;
  world.logs?.unshift(
    sentryPassed
      ? `👁️ [守夜驚醒] 放哨成員（有效 PER ${maxPer} ≥ ${reqPer}）提前察覺【${intruderName}】逼近踢醒全隊，免遭夜襲先手懲罰！`
      : `💥 [睡夢遭襲] 守夜哨兵未察覺異動（有效 PER ${maxPer} < ${reqPer}），【${intruderName}】掀翻帳篷突襲（敵方獲 -${surpriseCtb} CTB 先手）！`
  );
  return { sentryPassed, surpriseCtb, maxPer, reqPer };
}

export function teleportSquadToRestPoint(world, squad, restKey, config) {
  if (!world.unlockedRestPoints.includes(restKey)) {
    return { ok: false, reason: 'rest_point_not_unlocked' };
  }
  const tile = world.tiles.get(restKey);
  if (!tile || tile.landmark !== 'public_rest') {
    return { ok: false, reason: 'invalid_rest_point' };
  }
  squad.q = tile.q;
  squad.r = tile.r;
  squad.s = tile.s;
  squad.path = [];
  squad.state = 'moving';
  revealVision(world, squad, config);
  world.logs.unshift(`[錨點傳送] ${squad.name} 直接傳送至已解鎖的 ${tile.bandId} 公用休息處 (${tile.q},${tile.r})`);
  return { ok: true, coord: { q: tile.q, r: tile.r, s: tile.s } };
}

/** Free return to guild when standing on any unlocked public_rest safe hub (0 beacons spent; blocked while jammed by campfire ambush). */
export function returnFromUnlockedRestPoint(world, squad) {
  const rk = hexKey(squad.q, squad.r);
  const tile = world.tiles.get(rk);
  if (!tile || tile.landmark !== 'public_rest' || !world.unlockedRestPoints.includes(rk)) {
    return { ok: false, reason: 'not_on_unlocked_rest_point' };
  }
  if (squad.jammedRestKey === rk && Number(squad.jammedRestHours || 0) > 0) {
    return { ok: false, reason: 'rest_point_jammed' };
  }
  if (world.pendingDecision?.squadId === squad.id) {
    world.pendingDecision = null;
    world.pausedReason = null;
  }
  squad.q = 0;
  squad.r = 0;
  squad.s = 0;
  squad.path = [];
  squad.targetCoord = null;
  squad.autoExplore = false;
  squad.autoReturning = false;
  squad.actionRemainingHours = 0;
  squad.actionLabel = '已從休息處免費返城';
  squad.state = 'returned';
  squad.miniMap = null;
  squad.postBattleWatchers = [];
  world.logs.unshift(`[休息處返城] ${squad.name} 透過 ${tile.bandId} 公用休息處免費傳送回公會！`);
  return { ok: true, freeReturn: true };
}

/**
 * Depth-coupled Teleport Beacon:
 * - beaconTier >= required band tier (F1/F2=1, F3/F4=2) -> instant safe return to guild.
 * - beaconTier < required band tier -> emergency downgrade ejection to nearest unlocked public_rest (or outer band).
 */
export function useTeleportBeacon(world, squad, config = null, beaconTier = 1) {
  if ((squad.inventory.beacons || 0) <= 0) {
    return { ok: false, reason: 'no_beacon' };
  }
  squad.inventory.beacons -= 1;
  const curTile = world.tiles.get(hexKey(squad.q, squad.r));
  const reqMap = config?.encumbrance?.beacon_required_tier_by_band || { F1: 1, F2: 1, F3: 2, F4: 2 };
  const reqTier = Number(reqMap[curTile?.bandId || 'F1'] ?? 1);

  if (world.pendingDecision?.squadId === squad.id) {
    world.pendingDecision = null;
    world.pausedReason = null;
  }
  squad.miniMap = null;
  squad.postBattleWatchers = [];
  squad.path = [];

  if (beaconTier >= reqTier) {
    squad.q = 0;
    squad.r = 0;
    squad.s = 0;
    squad.state = 'returned';
    world.logs.unshift(`[傳送信標] ${squad.name} 燒毀 T${beaconTier} 傳送信標，安全瞬返公會！`);
    return { ok: true, mode: 'return_guild' };
  }

  // Downgrade emergency ejection to nearest unlocked public_rest (or fallback step toward gate)
  let dest = null;
  let bestDist = Infinity;
  for (const rk of world.unlockedRestPoints || []) {
    const rt = world.tiles.get(rk);
    if (!rt) continue;
    const d = hexDistance(squad, rt);
    if (d < bestDist) {
      bestDist = d;
      dest = rt;
    }
  }
  if (!dest) {
    // Fallback: eject outward by 1 ecological band (~8 hexes closer to gate)
    const targetD = Math.max(1, (curTile?.d || 10) - 9);
    for (const t of world.tiles.values()) {
      if (!t.blocked && Math.abs(t.d - targetD) <= 1) {
        dest = t;
        break;
      }
    }
  }
  if (dest) {
    squad.q = dest.q;
    squad.r = dest.r;
    squad.s = dest.s;
  }
  squad.state = 'moving';
  world.logs.unshift(`[信標降級彈射] 深層空間干擾過強！T${beaconTier} 信標將 ${squad.name} 緊急彈射至外圍安全點 (${squad.q},${squad.r})！`);
  return { ok: true, mode: 'downgrade_eject', coord: { q: squad.q, r: squad.r, s: squad.s } };
}

/**
 * Deterministic Overworld -> 15x13 Battle Encounter Builder:
 * Maps hex distance, monster behavior (territorial/stalker/patrol), frenzied flag, or NPC guild HP% into combat encounter specs.
 */
export function buildOverworldBattleEncounter(world, squad, sourceEntity, rng = Math.random) {
  if (sourceEntity?.type === 'npc_guild' || sourceEntity?.relation !== undefined) {
    return {
      kind: 'npc_guild',
      guildId: sourceEntity.id,
      parentGuildId: sourceEntity.parentGuildId || sourceEntity.id,
      isJuniorSquad: Boolean(sourceEntity.isJuniorSquad),
      name: sourceEntity.name,
      mapId: sourceEntity.mapId || 'map_campfire_rest',
      robbedNpcGuild: Boolean(sourceEntity.robbedNpcGuild),
      campfireBetrayal: Boolean(sourceEntity.campfireBetrayal),
      enemyHpPct: clamp(Number(sourceEntity.hpPct ?? 100), 15, 100),
      enemyBattleFatigue: Math.floor(Number(sourceEntity.battleFatigue || 0)),
      enemyBattleFatigueHealMult: Number(Math.max(0.5, 1 - Math.floor(Number(sourceEntity.battleFatigue || 0)) * 0.05).toFixed(3)),
      useGhostPool: true,
      statMult: sourceEntity.isJuniorSquad ? 0.88 : 1.0,
      rewardMult: sourceEntity.isJuniorSquad ? 1.15 : 1.25,
    };
  }

  const curTile = world.tiles.get(hexKey(squad.q, squad.r));
  const bandId = sourceEntity?.bandId || curTile?.bandId || 'F1';
  const d = curTile?.d ?? 1;
  const isF2Plus = bandId !== 'F1' && d >= 10;

  if (sourceEntity?.kind === 'floor_boss' || sourceEntity?.kind === 'area_boss') {
    const enemyIds = isF2Plus
      ? ['elite_scissor_hand', 'blood_chihuahua', 'longtail_dog', 'glass_cat', 'construction_axolotl']
      : ['enemy_oathwood_pup', 'v1_knight_boar', 'v1_mage_cat', 'v1_rogue_cat_girl', 'elite_scissor_hand'];
    return {
      kind: 'floor_boss',
      tier: 'boss',
      bandId,
      floor: isF2Plus ? 2 : 1,
      landmarkKey: hexKey(squad.q, squad.r),
      enemyIds,
      enemyHpPct: 100,
      statMult: 1.15,
      rewardMult: 2.0,
      crystalRewardQty: isF2Plus ? 14 : 12,
    };
  }

  if (sourceEntity?.kind === 'outpost') {
    const enemyIds = isF2Plus
      ? ['bar_dog', 'blood_chihuahua', 'glass_cat', 'human_cat_wulala', 'construction_axolotl']
      : ['elite_scissor_hand', 'v1_knight_boar', 'v1_mage_cat', 'v1_rogue_cat_girl', 'mon_axolotl'];
    return {
      kind: 'outpost',
      tier: 'elite',
      bandId,
      floor: isF2Plus ? 2 : 1,
      landmarkKey: hexKey(squad.q, squad.r),
      outpostId: sourceEntity.outpostId || null,
      enemyIds,
      enemyHpPct: 100,
      statMult: 1.08,
      rewardMult: 1.5,
      crystalRewardQty: isF2Plus ? 9 : 8,
    };
  }

  const behavior = sourceEntity?.behavior || 'patrol';
  const isFrenzied = Boolean(sourceEntity?.frenzied);

  const poolsByBehavior = isF2Plus
    ? {
        territorial: { early: ['bar_dog', 'construction_axolotl'], mid: ['bar_dog', 'human_cat_wulala', 'construction_axolotl'] },
        stalker: { early: ['blood_chihuahua', 'glass_cat'], mid: ['blood_chihuahua', 'longtail_dog', 'glass_cat'] },
        patrol: { early: ['bar_dog', 'longtail_dog', 'v1_mage_cat'], mid: ['longtail_dog', 'glass_cat', 'v1_rogue_cat_girl'] },
      }
    : {
        territorial: { early: ['mon_boar', 'mon_axolotl'], mid: ['v1_knight_boar', 'mon_boar', 'mon_axolotl'] },
        stalker: { early: ['mon_cat', 'enemy_oathwood_pup'], mid: ['v1_rogue_cat_girl', 'mon_cat', 'wood_archer', 'enemy_oathwood_pup'] },
        patrol: { early: ['enemy_oathwood_pup', 'mon_boar', 'mon_cat'], mid: ['v1_mage_cat', 'wood_archer', 'enemy_oathwood_pup', 'v1_knight_boar'] },
      };
  const pool = poolsByBehavior[behavior] || poolsByBehavior.patrol;

  let count = 4;
  let includeMid = false;
  let eliteChance = 0;
  if (isFrenzied) {
    count = 5;
    includeMid = true;
    eliteChance = 1.0;
  } else if (d <= 3) {
    count = rng() < 0.5 ? 3 : 4;
  } else if (d <= 6) {
    count = rng() < 0.5 ? 4 : 5;
    includeMid = true;
    eliteChance = 0.15;
  } else {
    count = 5;
    includeMid = true;
    eliteChance = 0.30;
  }

  const enemyIds = [];
  if (rng() < eliteChance) {
    enemyIds.push(d >= 7 || isFrenzied ? 'elite_scissor_hand' : 'scissor_hand');
  }
  while (enemyIds.length < count) {
    const srcList = includeMid && enemyIds.length < 3 ? pool.mid : pool.early;
    enemyIds.push(srcList[Math.floor(rng() * srcList.length)]);
  }

  return {
    kind: isFrenzied ? 'frenzied' : 'monster',
    bandId,
    floor: isF2Plus ? 2 : 1,
    behavior,
    enemyIds,
    enemyHpPct: clamp(Number(sourceEntity?.hpPct ?? 100), 20, 100),
    statMult: isFrenzied ? 1.2 : 1.0,
    rewardMult: isFrenzied ? 1.5 : 1.0,
    bonusHigherCrystal: isFrenzied,
    crystalRewardQty: isFrenzied ? 7 : 4,
  };
}

function chooseSquadNextTarget(world, squad, config) {
  const rMax = config.map.sector_r_max;
  const maxD = Number(world.autoExploreMaxD || rMax);
  const tiles = Array.from(world.tiles.values()).filter((t) => !t.blocked && t.d <= maxD && (t.q !== squad.q || t.r !== squad.r));
  const rad = calcVisionRadius(squad, config);

  const pickNearest = (list) => {
    let best = null;
    let bestDist = Infinity;
    for (const t of list) {
      const dist = hexDistance(squad, t);
      if (dist < bestDist) {
        bestDist = dist;
        best = t;
      }
    }
    return best ? { q: best.q, r: best.r, s: best.s } : null;
  };

  if (squad.policy === 'gather_only') {
    const readyNodes = tiles.filter((t) => t.resourceNode && t.resourceNode.cooldownHours <= 0);
    const n = pickNearest(readyNodes);
    if (n) return n;
    const undisc = tiles.filter((t) => !t.discovered);
    const u = pickNearest(undisc);
    if (u) return u;
  }

  if (squad.policy === 'gather_and_push') {
    const nearNodes = tiles.filter((t) => t.resourceNode && t.resourceNode.cooldownHours <= 0 && hexDistance(squad, t) <= rad + 4);
    const n = pickNearest(nearNodes);
    if (n) return n;
    const undisc = tiles.filter((t) => !t.discovered);
    const u = pickNearest(undisc);
    if (u) return u;
    const anyNodes = tiles.filter((t) => t.resourceNode && t.resourceNode.cooldownHours <= 0);
    const an = pickNearest(anyNodes);
    if (an) return an;
  }

  if (squad.policy === 'focus_push') {
    const unlitRest = tiles.filter((t) => t.landmark === 'public_rest' && !(world.unlockedRestPoints || []).includes(hexKey(t.q, t.r)));
    const r = pickNearest(unlitRest);
    if (r) return r;
    const outposts = tiles.filter((t) => t.landmark === 'outpost' && !t.outpostCleared);
    const o = pickNearest(outposts);
    if (o) return o;
    const boss = tiles.find((t) => (t.landmark === 'floor_boss' || t.landmark === 'area_boss') && t.d <= maxD);
    if (boss) return { q: boss.q, r: boss.r, s: boss.s };
    const undisc = tiles.filter((t) => !t.discovered);
    const u = pickNearest(undisc);
    if (u) return u;
  }

  // Fallback: push toward deepest available tile or area_boss
  const boss = tiles.find((t) => t.landmark === 'floor_boss' || t.landmark === 'area_boss');
  if (boss) return { q: boss.q, r: boss.r, s: boss.s };
  return tiles.length > 0 ? { q: tiles[tiles.length - 1].q, r: tiles[tiles.length - 1].r, s: tiles[tiles.length - 1].s } : { q: 0, r: 0, s: 0 };
}

function resolveBackgroundMonsterVsNpc(world, npc, mon, rng, config) {
  const bfMax = Number(config?.stamina_and_wear?.battle_fatigue?.max_stacks ?? 10);
  const ratio = (npc.power * (npc.hpPct / 100)) / Math.max(1, mon.power * (mon.hpPct / 100));
  if (ratio >= 1.0) {
    mon.alive = false;
    mon.respawnHours = config.map.monster_respawn_hours;
    mon.state = 'staying';
    mon.battlePartnerId = null;
    npc.hpPct = clamp(Math.round(npc.hpPct - (12 + rng() * 14)), 20, 100);
    npc.battleFatigue = clamp(Number(npc.battleFatigue || 0) + 2, 0, bfMax);
    npc.carriedCrystals += 3;
    npc.state = 'moving';
    npc.battlePartnerId = null;
  } else {
    npc.hpPct = clamp(Math.round(npc.hpPct - (28 + rng() * 15)), 15, 100);
    npc.battleFatigue = clamp(Number(npc.battleFatigue || 0) + 4, 0, bfMax);
    mon.hpPct = clamp(Math.round(mon.hpPct - 35), 25, 100);
    npc.state = 'moving';
    npc.battlePartnerId = null;
    mon.state = 'staying';
    mon.battlePartnerId = null;
  }
}

export function finishSquadBattle(world, squad, battleResult, config) {
  squad.state = 'moving';
  squad.actionLabel = '';

  // Apply per-battle HP% persistence, trauma, battleFatigue (+1/2 rounds from R7, starters only) + stamina cost
  const bfGain = calcBattleFatigueGain(battleResult?.battleRounds, config);
  const bfMax = Number(config?.stamina_and_wear?.battle_fatigue?.max_stacks ?? 10);
  for (const m of squad.members) {
    const startHpPct = clamp(Number(m.hpPct ?? 100), 1, 100);
    if (m.role === 'reserve') {
      if (battleResult.victory) {
        m.hpPct = clamp(Math.round((m.hpPct ?? 100) + 10), 1, 100);
      }
    } else {
      if (bfGain > 0) {
        m.battleFatigue = clamp(Number(m.battleFatigue || 0) + bfGain, 0, bfMax);
      }
      if (battleResult.memberHpPctMap && typeof battleResult.memberHpPctMap[m.id] === 'number') {
        m.hpPct = clamp(Math.round(battleResult.memberHpPctMap[m.id]), 1, 100);
      } else if (typeof battleResult.endHpPct === 'number') {
        m.hpPct = clamp(Math.round(battleResult.endHpPct), 1, 100);
      }
    }
    applyPostBattleOverworldTrauma(
      m,
      {
        startHpPct,
        endHpPct: m.hpPct ?? battleResult.endHpPct ?? 75,
        ko: Boolean(battleResult.koIds?.includes(m.id)),
        wipe: Boolean(battleResult.wipe),
      },
      config
    );
  }

  if (bfGain > 0) {
    world.logs.unshift(`[久戰疲勞] 歷經 ${battleResult.battleRounds} 輪鏖戰，出戰主力累計 +${bfGain} 層【久戰疲勞】（每小時自然退 1 層，紮營／休息處 -6 層）。`);
  }

  if (battleResult.victory && battleResult.crystalReward) {
    const { tier, qty } = battleResult.crystalReward;
    squad.inventory.crystals[tier] = (squad.inventory.crystals[tier] || 0) + qty;
  }

  if (battleResult.victory && battleResult.defeatedNpcGuildId) {
    const npc = (world.npcGuilds || []).find((g) => g.id === battleResult.defeatedNpcGuildId);
    if (npc) {
      markNpcGuildDefeatedInOverworld(
        world,
        squad,
        npc,
        Boolean(battleResult.robbedNpcGuild),
        world._rngState || Math.random,
        Boolean(battleResult.campfireBetrayal)
      );
    }
  }

  // Check post-battle watchers ("黃雀在後")
  if (squad.postBattleWatchers.length > 0 && squad.state !== 'returned') {
    const watcher = squad.postBattleWatchers.shift();
    if (watcher.type === 'monster') {
      world.logs.unshift(`[戰後襲擊] 剛結束戰鬥，場外徘徊的 ${watcher.name} 立刻撲上！`);
      if (squad.id === world.focusedSquadId) {
        raiseSquadAlertOrDecision(
          world,
          {
            type: 'post_battle_ambush',
            squadId: squad.id,
            watcher,
            options: [
              { id: 'fight_watcher', label: '硬著頭皮迎戰' },
              { id: 'burn_beacon', label: '燒毀傳送信標逃命' },
            ],
          },
          true
        );
      }
      return { triggeredWatcher: watcher };
    }
    if (watcher.type === 'npc_guild') {
      world.logs.unshift(`[黃雀在後] 剛打完戰棋，在旁觀戰的 ${watcher.name} 趁機逼近！`);
      if (squad.id === world.focusedSquadId) {
        const curCrystals = getTotalCarriedCrystals(squad);
        const estDrop = curCrystals > 0 ? Math.min(curCrystals, Math.max(2, Math.ceil(curCrystals * 0.25))) : 0;
        const wOpts = [{ id: 'fight_watcher', label: '迎擊敵對公會' }];
        if (curCrystals > 0) wOpts.push({ id: 'drop_and_run', label: `棄貨突圍（丟棄至少 ${estDrop} 顆結晶）` });
        wOpts.push({ id: 'burn_beacon', label: '燒毀傳送信標撤離' });
        raiseSquadAlertOrDecision(
          world,
          {
            type: 'post_battle_ambush',
            squadId: squad.id,
            watcher,
            options: wOpts,
          },
          true
        );
      }
      return { triggeredWatcher: watcher };
    }
  }
  return { triggeredWatcher: null };
}

export function switchFocusedSquad(world, squadId) {
  if (world.squads.some((s) => s.id === squadId)) {
    world.focusedSquadId = squadId;
    return true;
  }
  return false;
}

/**
 * Raise a decision either directly (when watching crystal ball) or via a 10-second non-blocking
 * red-alert notification banner (when player exited crystal ball back to the guild hall).
 */
export function raiseSquadAlertOrDecision(world, decision, isCritical = false) {
  if (world.inTown && !world.pendingDecision) {
    world.redAlertBanner = {
      squadId: decision.squadId,
      isCritical: Boolean(isCritical),
      remainingRealSec: 10.0,
      decision,
      title:
        decision.type === 'post_battle_ambush'
          ? `戰後黃雀在後：${decision.watcher?.name || '敵襲'}`
          : decision.type === 'witness_battle'
          ? `目擊交戰：${decision.npcGuild?.name || 'NPC 公會'}`
          : decision.type === 'campfire_dilemma'
          ? `🔥 篝火囚徒困境：${decision.npcGuild?.name || 'NPC 公會'}`
          : `公會遭遇：${decision.npcGuild?.name || 'NPC 公會'}`,
    };
    return 'banner';
  }
  world.pendingDecision = decision;
  world.pausedReason = decision.type || 'decision';
  if (Array.isArray(world.cruiseEventQueue)) {
    world.cruiseEventQueue.push({
      action: 'pause',
      trigger: 'event_triggered',
      message: `🛑 觸發關鍵遭遇決策，時間已自動暫停！`,
    });
  }
  return 'modal';
}

/**
 * Tick the 10-second duplex red-alert banner in real seconds while player is in the guild hall.
 * - General encounter: after 10s without player intervention, auto-resolves via standingOrder.
 * - Critical encounter (Boss / Elite / Hostile Ambush): after 10s, freezes & pops up unless autoHandleAllAlerts is on.
 */
export function tickRedAlertBanner(world, dtRealSec, config) {
  const b = world.redAlertBanner;
  if (!b || dtRealSec <= 0) return { resolved: false };
  b.remainingRealSec = Math.max(0, Number((b.remainingRealSec - dtRealSec).toFixed(2)));
  if (b.remainingRealSec > 0) return { resolved: false, remainingRealSec: b.remainingRealSec };

  world.redAlertBanner = null;
  if (b.isCritical && !world.autoHandleAllAlerts) {
    world.pendingDecision = b.decision;
    world.pausedReason = b.decision.type || 'critical_alert';
    world.logs.unshift(`[關鍵凍結] ${b.title} 10 秒未介入，強制凍結等待會長佈陣！`);
    return { resolved: false, escalatedToModal: true };
  }

  // Auto-resolve via standing order (never stalls world time)
  const sq = world.squads.find((s) => s.id === b.squadId);
  const opts = b.decision.options || [];
  let chosen = opts[opts.length - 1]?.id || 'evade';
  if (sq?.standingOrder === 'fight_first') {
    const fightOpt = opts.find((o) => ['ambush', 'lay_ambush', 'fight_defend', 'fight_watcher', 'campfire_betray'].includes(o.id));
    if (fightOpt) chosen = fightOpt.id;
  } else {
    if (b.decision.type === 'campfire_dilemma') {
      const safeCampId = (b.decision.npcGuild?.relation ?? 0) >= 20 ? 'campfire_coop' : 'campfire_withdraw';
      const cOpt = opts.find((o) => o.id === safeCampId);
      if (cOpt) chosen = cOpt.id;
    } else {
      const safeOpt = opts.find((o) => ['evade', 'pack_and_leave', 'peaceful_pass', 'accept_trade', 'trade', 'drop_and_run'].includes(o.id));
      if (safeOpt) chosen = safeOpt.id;
    }
  }
  world.pendingDecision = b.decision;
  resolvePendingDecision(world, chosen, config);
  world.logs.unshift(`[保底自動接管] ${b.title} 逾 10 秒未介入，隊伍依保底方針自動處理`);
  return { resolved: true, chosen };
}

export function acceptRedAlertBanner(world) {
  if (!world.redAlertBanner) return false;
  const dec = world.redAlertBanner.decision;
  world.redAlertBanner = null;
  world.inTown = false;
  world.focusedSquadId = dec.squadId;
  world.pendingDecision = dec;
  world.pausedReason = dec.type || 'decision';
  return true;
}

/**
 * Pick an eligible event from loaded 20-event pool (global / zone_1 / zone_1_f1) respecting max_per_run.
 */
export function pickOverworldEvent(world, bandId = 'F1', rng = Math.random) {
  const pool = world.eventPool || [];
  if (pool.length === 0) return null;
  const allowPools = new Set(['global', 'zone_1']);
  if (bandId === 'F1') allowPools.add('zone_1_f1');
  if (bandId === 'F2') allowPools.add('zone_1_f2');
  const eligible = pool.filter((ev) => {
    if (!allowPools.has(ev.pool)) return false;
    if (ev.max_per_run && world.triggeredEventIds.filter((id) => id === ev.event_id).length >= ev.max_per_run) {
      return false;
    }
    return true;
  });
  if (eligible.length === 0) return null;
  const totalW = eligible.reduce((s, e) => s + Number(e.weight || 10), 0);
  let r = rng() * totalW;
  for (const ev of eligible) {
    r -= Number(ev.weight || 10);
    if (r <= 0) return ev;
  }
  return eligible[0];
}

/**
 * Execute chosen option effects of a real 20-event JSON card inside Overworld (pure L4, 0 MP residue).
 */
export function applyOverworldEventOption(world, squad, eventObj, optionId, config) {
  const rng = world._rngState || Math.random;
  const opt = (eventObj?.options || []).find((o) => o.id === optionId);
  if (!opt) return { ok: false };
  world.triggeredEventIds.push(eventObj.event_id);

  let launchBattle = null;
  const summaries = [];

  const runEffect = (eff) => {
    if (!eff || !eff.type) return;
    switch (eff.type) {
      case 'gain_crystals': {
        const tier = eff.tier || 'T1';
        const qty = Number(eff.qty || 2);
        squad.inventory.crystals[tier] = (squad.inventory.crystals[tier] || 0) + qty;
        summaries.push(`${tier} 結晶 +${qty}`);
        break;
      }
      case 'gain_materials':
      case 'gain_materials_blindbox': {
        const qty = eff.tier === 'large' ? 8 : eff.tier === 'medium' ? 5 : 3;
        squad.inventory.crystals.T1 = (squad.inventory.crystals.T1 || 0) + qty;
        summaries.push(`T1 結晶 +${qty}`);
        break;
      }
      case 'gain_overworld_item': {
        const qty = Number(eff.qty || 1);
        if (eff.item === 'tent') {
          squad.inventory.tents = Math.min(config.encumbrance.tent_limit, (squad.inventory.tents || 0) + qty);
          summaries.push(`單次帳篷 +${qty}`);
        } else if (eff.item === 'beacon') {
          squad.inventory.beacons = Math.min(config.encumbrance.beacon_limit, (squad.inventory.beacons || 0) + qty);
          summaries.push(`傳送信標 +${qty}`);
        } else {
          squad.inventory.potions = Math.min(config.encumbrance.potion_limit, (squad.inventory.potions || 0) + qty);
          summaries.push(`藥水 +${qty}`);
        }
        break;
      }
      case 'consume_overworld_item': {
        if (eff.item === 'potion') {
          squad.inventory.potions = Math.max(0, (squad.inventory.potions || 0) - Number(eff.qty || 1));
          summaries.push(`消耗藥水 ×${eff.qty || 1}`);
        }
        break;
      }
      case 'heal_party': {
        const hpPct = Number(eff.hp_pct || 0);
        // Legacy mp_pct unified into expedition stamina_pct (25%–30% recovery)
        const stamPct = Number(eff.stamina_pct ?? (eff.mp_pct ? clamp(eff.mp_pct, 0.25, 0.30) : 0));
        for (const m of squad.members) {
          if (hpPct) m.hpPct = clamp(Math.round((m.hpPct ?? 100) + hpPct * 100), 1, 100);
          if (stamPct) m.stamina = clamp((m.stamina ?? m.staminaMax) + Math.round(m.staminaMax * stamPct), 0, m.staminaMax);
        }
        summaries.push(`全隊回復 HP ${Math.round(hpPct * 100)}% / 精力 ${Math.round(stamPct * 100)}%`);
        break;
      }
      case 'damage_party_current_hp': {
        const hpLoss = Number(eff.pct || 0);
        // Legacy mp_cost_pct unified into expedition stamina_cost_pct (15%–20%), floored at 10% stamina
        const stamLoss = Number(eff.stamina_cost_pct ?? (eff.mp_cost_pct ? clamp(eff.mp_cost_pct, 0.15, 0.20) : 0));
        for (const m of squad.members) {
          if (hpLoss) m.hpPct = clamp(Math.round((m.hpPct ?? 100) * (1 - hpLoss)), 10, 100);
          if (stamLoss) {
            const minFloor = Math.ceil((m.staminaMax || 100) * 0.10);
            const nextStam = (m.stamina ?? m.staminaMax) - Math.round((m.staminaMax || 100) * stamLoss);
            m.stamina = Math.max(minFloor, nextStam);
          }
        }
        summaries.push(`消耗少許生命與精力（精力保底 ≥10%）`);
        break;
      }
      case 'party_strain_delta': {
        const d = Number(eff.delta || 0);
        for (const m of squad.members) m.strain = clamp((m.strain || 0) + d, 0, 100);
        summaries.push(`全隊 strain ${d >= 0 ? '+' : ''}${d}`);
        break;
      }
      case 'reduce_highest_trauma': {
        const amt = Number(eff.amount || 20);
        const sorted = [...squad.members].sort((a, b) => (b.trauma || 0) - (a.trauma || 0));
        if (sorted[0] && (sorted[0].trauma || 0) > 0) {
          sorted[0].trauma = Math.max(0, sorted[0].trauma - amt);
          summaries.push(`${sorted[0].name} 負傷度 -${amt}`);
        }
        break;
      }
      case 'reveal_fog_radius':
      case 'reveal_nearby_poi': {
        const rad = Number(eff.radius || 6);
        for (const t of world.tiles.values()) {
          if (hexDistance(squad, t) <= rad) t.discovered = true;
        }
        summaries.push(`點亮周圍 ${rad} 格迷霧`);
        break;
      }
      case 'npc_guild_diplomacy': {
        const targetG = world.npcGuilds[0];
        if (targetG) {
          syncParentGuildDiplomacy(world, targetG, targetG.relation + Number(eff.delta || 0), false);
          summaries.push(`${targetG.name}好感 ${eff.delta >= 0 ? '+' : ''}${eff.delta}`);
        }
        break;
      }
      case 'start_ghost_battle':
      case 'start_battle': {
        launchBattle = {
          kind: eff.type === 'start_ghost_battle' ? 'npc_guild' : 'monster',
          enemyHpPct: Number(eff.enemy_hp_pct || 100),
          label: eventObj.title,
        };
        break;
      }
      case 'weighted_branch': {
        const branches = eff.branches || [];
        let roll = rng();
        let chosen = branches[branches.length - 1];
        for (const br of branches) {
          roll -= Number(br.prob || 0);
          if (roll <= 0) { chosen = br; break; }
        }
        if (chosen?.result_text) summaries.push(chosen.result_text);
        if (chosen?.action) runEffect(chosen.action);
        break;
      }
      default:
        break;
    }
  };

  for (const eff of opt.effects || []) runEffect(eff);
  world.logs.unshift(`[事件・${eventObj.title}] ${opt.label} ➔ ${summaries.join('、') || '平安落幕'}`);
  return { ok: true, summaries, launchBattle };
}

/**
 * Deterministic Campfire Prisoner's Dilemma evaluator at shared `public_rest` hubs:
 * Barrier blocks monsters, NOT rival guilds. Computes NPC defection probability & PER-gated asymmetric intel.
 */
export function evaluateCampfireDilemma(world, squad, npc, config) {
  const cdCfg = config?.campfire_dilemma || {};
  const prBonus = Number(config?.perception_and_ambush?.pr_tier_per_bonus?.[String(world?.prTier || 3)] ?? 0);
  const maxPer = Math.max(...(squad.members || []).map((m) => Number(m.effStats?.PER ?? m.baseStats?.PER ?? 20)), 20) + prBonus;
  const scouted = maxPer >= Number(npc.avgPer || 35);

  const stanceBaseMap = {
    hostile_hunt: 0.65,
    aggressive_push: 0.32,
    restock_idle: 0.15,
    friendly_coop: 0.05,
  };
  const baseProb = stanceBaseMap[npc.stance] ?? 0.25;
  const relMod = -clamp(Number(npc.relation || 0), -100, 100) * 0.0045;
  const grudgeMod = npc.betrayedByPlayer ? 0.45 : 0;
  const carriedEnergy =
    Number(squad.inventory?.crystals?.T1 || 0) +
    Number(squad.inventory?.crystals?.T2 || 0) * 3 +
    Number(squad.inventory?.fruits || 0) * 15;
  const lootTemptMod = clamp(carriedEnergy / 80, 0, 0.28);
  const playerAvgHp = (squad.members || []).reduce((s, m) => s + Number(m.hpPct ?? 100), 0) / Math.max(1, (squad.members || []).length);
  const hpAdvMod = clamp((Number(npc.hpPct ?? 100) - playerAvgHp) * 0.004, -0.15, 0.20);
  const npcDefectProb = Number(clamp(baseProb + relMod + grudgeMod + lootTemptMod + hpAdvMod, 0.03, 0.95).toFixed(3));

  let intentHint = '篝火搖曳，看不透對方真實意圖（PER 未識破）';
  if (scouted) {
    if (npcDefectProb >= 0.55) intentHint = `⚠️ 殺機畢露（對方手按兵刃頻瞄我方行囊｜血量 ${Math.round(npc.hpPct)}%、攜結晶 ${npc.carriedCrystals || 0} 顆）`;
    else if (npcDefectProb >= 0.25) intentHint = `👀 暗藏戒心（對方神色猶豫、視線游移｜血量 ${Math.round(npc.hpPct)}%、攜結晶 ${npc.carriedCrystals || 0} 顆）`;
    else intentHint = `🍵 神態放鬆（對方卸甲烤火無明顯敵意｜血量 ${Math.round(npc.hpPct)}%、攜結晶 ${npc.carriedCrystals || 0} 顆）`;
  }
  return { scouted, maxPer, npcDefectProb, intentHint, carriedEnergy };
}

function raiseCampfireDilemma(world, squad, npc, config) {
  const intel = evaluateCampfireDilemma(world, squad, npc, config);
  const body =
    `公用休息處結界僅阻擋裂隙魔物，無法阻攔其他冒險者公會！目前【${npc.name}】（外交 ${npc.relation}）正與我方同處一室圍繞篝火。\n` +
    `🔍 偵查判讀：${intel.intentHint}`;
  const options = [
    { id: 'campfire_coop', label: '🤝 共享篝火（雙贏回 85% 精力＋55% 血＋外交 +8＋礦點情報；若遭背刺吃 -200 CTB 且封鎖傳送陣）' },
    { id: 'campfire_betray', label: '🗡️ 暴起黑吃黑（若對方無防備享 -200 CTB 先手搶 40%–50% 結晶；外交 -35 結深仇，若同時拔刀則雙輸火併）' },
    { id: 'campfire_withdraw', label: '🛡️ 戒備退避（免遭火堆背刺且不結仇，但放棄本次休整退入林間，需改搭帳篷或返城）' },
  ];
  world.logs.unshift(`🔥 [篝火共處] ${squad.name} 於公用休息處撞見【${npc.name}】，陷入篝火囚徒困境！`);
  return raiseSquadAlertOrDecision(
    world,
    {
      type: 'campfire_dilemma',
      squadId: squad.id,
      npcGuild: npc,
      campfireIntel: intel,
      title: `🔥 篝火共處・囚徒困境：遭遇【${npc.name}】`,
      body,
      options,
    },
    intel.npcDefectProb >= 0.45 || npc.relation < 0
  );
}

export function resolvePendingDecision(world, choiceId, config) {
  const dec = world.pendingDecision;
  if (!dec) return { ok: false };
  const squad = world.squads.find((s) => s.id === dec.squadId);
  world.pendingDecision = null;
  world.pausedReason = null;
  if (!squad) return { ok: false };

  if (dec.type === 'campfire_dilemma' && dec.npcGuild) {
    const npc = dec.npcGuild;
    const rng = world._rngState || Math.random;
    const cdCfg = config?.campfire_dilemma || {};
    const intel = dec.campfireIntel || evaluateCampfireDilemma(world, squad, npc, config);
    const npcDefects = rng() < intel.npcDefectProb;
    const ambushCtb = Number(cdCfg.ambush_ctb ?? 200);
    npc.campfireCooldownHours = 12;

    if (choiceId === 'campfire_withdraw') {
      const rMax = config.map.sector_r_max;
      const nbs = getNeighborsInSector(squad.q, squad.r, rMax, world.tiles);
      if (nbs.length > 0) {
        const stepOut = nbs[Math.floor(rng() * nbs.length)];
        squad.q = stepOut.q;
        squad.r = stepOut.r;
        squad.s = stepOut.s;
      }
      squad.state = 'moving';
      squad.miniMap = null;
      squad.actionRemainingHours = 0;
      squad.actionLabel = '戒備退離休息處';
      squad.avoidRestHours = 4;
      world.logs.unshift(
        npcDefects
          ? `🛡️ [識破殺機] ${squad.name} 果斷退離篝火，恰見【${npc.name}】手按刀柄撲空！雖未獲休整，但成功免遭 -${ambushCtb} CTB 背刺！`
          : `🛡️ [謹慎退避] ${squad.name} 不願冒險共用篝火，悄然退回林間（未獲休整，可改搭單次帳篷）。`
      );
      return { ok: true, outcome: npcDefects ? 'withdraw_dodged_betrayal' : 'withdraw_safe', npcDefects };
    }

    if (choiceId === 'campfire_coop') {
      if (!npcDefects) {
        const stamPct = Number(cdCfg.coop_stamina_pct ?? 0.85);
        const hpPct = Number(cdCfg.coop_hp_pct ?? 0.55);
        const relDelta = Number(cdCfg.coop_relation_delta ?? 8);
        const bfClear = Number(config?.stamina_and_wear?.battle_fatigue?.camp_rest_clear_stacks ?? 6);
        for (const m of squad.members) {
          m.stamina = clamp(m.stamina + Math.round(m.staminaMax * stamPct), 0, m.staminaMax);
          m.hpPct = clamp(m.hpPct + Math.round(hpPct * 100), 0, 100);
          m.battleFatigue = Math.max(0, Number(m.battleFatigue || 0) - bfClear);
        }
        npc.hpPct = clamp(Math.round((npc.hpPct ?? 70) + hpPct * 100), 1, 100);
        npc.battleFatigue = Math.max(0, Number(npc.battleFatigue || 0) - bfClear);
        npc.restSpotCooldownHours = 10;
        npc.state = 'moving';
        syncParentGuildDiplomacy(world, npc, Number(npc.relation || 0) + relDelta, false);
        let revealed = 0;
        const maxRev = Number(cdCfg.coop_reveal_nodes ?? 2);
        for (const t of world.tiles.values()) {
          if (revealed >= maxRev) break;
          if (!t.discovered && t.resourceNode && hexDistance(squad, t) <= 9) {
            t.discovered = true;
            revealed++;
          }
        }
        squad.state = 'moving';
        squad.miniMap = null;
        squad.actionRemainingHours = 0;
        squad.actionLabel = '共享篝火休整完畢';
        world.logs.unshift(`🤝 [篝火雙贏] 與【${npc.name}】共享熱湯與情報！全隊回 ${Math.round(stamPct * 100)}% 精力／${Math.round(hpPct * 100)}% 生命、好感 +${relDelta}${revealed > 0 ? `，並獲贈 ${revealed} 處礦點座標` : ''}！`);
        return { ok: true, outcome: 'mutual_coop', npcDefects: false, revealed };
      }
      // Sucker's Payoff: betrayed while trusting! Jam teleport anchor & suffer enemy -200 CTB ambush!
      squad.jammedRestKey = hexKey(squad.q, squad.r);
      squad.jammedRestHours = Number(cdCfg.rest_lock_hours_on_sucker ?? 6);
      squad.state = 'in_battle';
      squad.miniMap = null;
      squad.actionRemainingHours = config.time.battle_duration_hours;
      squad.actionLabel = `遭 ${npc.name} 篝火背刺交戰中`;
      npc.encounterCooldownHours = 8;
      world.logs.unshift(`🗡️ [慘遭背刺] 我方卸甲共享篝火時，【${npc.name}】突然暴起發難並封鎖休息處傳送陣（敵方獲 -${ambushCtb} CTB 伏擊先手）！`);
      return {
        ok: true,
        enteredBattle: true,
        outcome: 'sucker_betrayed',
        npcDefects: true,
        allyCtbBonus: 0,
        enemyCtbBonus: ambushCtb,
        campfireBattle: { ...npc, type: 'npc_guild', mapId: 'map_campfire_rest', robbedNpcGuild: false, campfireBetrayal: false },
      };
    }

    if (choiceId === 'campfire_betray') {
      const relDrop = Number(cdCfg.betray_relation_delta ?? -35);
      syncParentGuildDiplomacy(world, npc, Number(npc.relation || 0) + relDrop, true);
      npc.encounterCooldownHours = 8;
      squad.state = 'in_battle';
      squad.miniMap = null;
      squad.actionRemainingHours = config.time.battle_duration_hours;
      if (!npcDefects) {
        squad.actionLabel = `伏擊 ${npc.name}（篝火黑吃黑）`;
        world.logs.unshift(`🗡️ [完美黑吃黑] 趁【${npc.name}】毫無防備暴起突襲（我方享 -${ambushCtb} CTB 先手，外交 ${relDrop} 結下深仇）！`);
        return {
          ok: true,
          enteredBattle: true,
          outcome: 'temptation_ambush',
          npcDefects: false,
          allyCtbBonus: ambushCtb,
          enemyCtbBonus: 0,
          campfireBattle: { ...npc, type: 'npc_guild', mapId: 'map_campfire_rest', robbedNpcGuild: true, campfireBetrayal: true },
        };
      }
      squad.actionLabel = `與 ${npc.name} 踢翻篝火火併中`;
      world.logs.unshift(`⚔️ [雙輸火併] 我方與【${npc.name}】竟在同一刻拔刀踢翻篝火！雙方皆無先手且泡湯休整，正面慘烈開戰（外交 ${relDrop}）！`);
      return {
        ok: true,
        enteredBattle: true,
        outcome: 'mutual_defection',
        npcDefects: true,
        allyCtbBonus: 0,
        enemyCtbBonus: 0,
        campfireBattle: { ...npc, type: 'npc_guild', mapId: 'map_campfire_rest', robbedNpcGuild: true, campfireBetrayal: true },
      };
    }
  }

  if (dec.type === 'exploration_event' && dec.eventObj) {
    const evRes = applyOverworldEventOption(world, squad, dec.eventObj, choiceId, config);
    if (evRes.launchBattle) {
      squad.state = 'in_battle';
      squad.miniMap = null;
      squad.actionRemainingHours = config.time.battle_duration_hours;
      return { ok: true, enteredBattle: true, eventBattle: evRes.launchBattle };
    }
    return { ok: true, summaries: evRes.summaries };
  }

  if (dec.type === 'landmark_challenge') {
    if (choiceId === 'challenge_outpost' || choiceId === 'challenge_boss') {
      squad.state = 'in_battle';
      squad.miniMap = null;
      squad.actionRemainingHours = config.time.battle_duration_hours;
      squad.actionLabel = choiceId === 'challenge_boss' ? '討伐守門層主中' : '掃蕩異變前哨中';
      return {
        ok: true,
        enteredBattle: true,
        landmarkChallenge: {
          kind: choiceId === 'challenge_boss' ? 'floor_boss' : 'outpost',
          bandId: dec.bandId,
          outpostId: dec.outpostId || null,
          label: dec.title || '裂隙據點討伐戰',
        },
      };
    }
    return { ok: true };
  }

  if (dec.type === 'monster_encounter' && dec.monster) {
    if (choiceId === 'fight_monster_tactical') {
      dec.monster.alive = false;
      dec.monster.respawnHours = config.map.monster_respawn_hours;
      squad.state = 'in_battle';
      squad.miniMap = null;
      squad.actionRemainingHours = config.time.battle_duration_hours;
      squad.actionLabel = `與 ${dec.monster.name} 15×13 戰棋演武中`;
      return { ok: true, enteredBattle: true, monsterEntity: dec.monster };
    }
    if (choiceId === 'quick_skim_monster') {
      dec.monster.alive = false;
      dec.monster.respawnHours = config.map.monster_respawn_hours;
      squad.state = 'in_battle';
      squad.actionRemainingHours = config.time.battle_duration_hours;
      squad.actionLabel = `快速清剿 ${dec.monster.name}`;
      return { ok: true };
    }
  }
  if (dec.npcGuild) {
    dec.npcGuild.encounterCooldownHours = 5;
  }
  if (choiceId === 'burn_beacon') {
    return useTeleportBeacon(world, squad);
  }
  if (choiceId === 'drop_and_run') {
    const res = dropLootToLight(squad, config);
    const dropTxt = Object.entries(res.dropped || {}).map(([k, v]) => `${k}×${v}`).join('、') || '0 顆';
    world.logs.unshift(`[棄貨突圍] ${squad.name} 忍痛拋出 ${dropTxt} 結晶引開追兵，成功脫身！`);
    return { ok: true, dropped: res.dropped, droppedCount: res.droppedCount };
  }
  if (choiceId === 'ambush' || choiceId === 'lay_ambush' || choiceId === 'fight_defend' || choiceId === 'fight_watcher' || choiceId === 'counter_attack') {
    squad.state = 'in_battle';
    squad.miniMap = null;
    squad.actionRemainingHours = config.time.battle_duration_hours;
    squad.actionLabel = '15×13 戰棋演武中（免疫亂入）';
    world.logs.unshift(`[開戰] ${squad.name} 進入純 5v5 戰棋演武（大世界持續流動）`);
    return { ok: true, enteredBattle: true };
  }
  if (choiceId === 'trade' || choiceId === 'accept_trade') {
    if (dec.npcGuild && !dec.npcGuild.tradedThisRun) {
      dec.npcGuild.tradedThisRun = true;
      syncParentGuildDiplomacy(world, dec.npcGuild, dec.npcGuild.relation + 5, false);
      squad.inventory.potions = Math.min(config.encumbrance.potion_limit, (squad.inventory.potions || 0) + 1);
      world.logs.unshift(`[公會交易] ${squad.name} 與 ${dec.npcGuild.name} 互換補給，獲得 1 瓶藥水（母公會好感同步 +5）`);
    }
    return { ok: true };
  }
  if (choiceId === 'stalk_wait_battle') {
    world.logs.unshift(`[蹲點待戰] ${squad.name} 按兵不動，準備等 ${dec.npcGuild?.name || '目標'} 打完後趁虛而入！`);
    return { ok: true, stalking: true };
  }

  world.logs.unshift(`[離去] ${squad.name} 選擇避開正面衝突，繼續行程。`);
  return { ok: true };
}

/**
 * Advance the entire living overworld by deltaHours (0-Token).
 * Even when the focused squad is inside a mini-map (gathering/camping/resting),
 * external monsters and NPC guilds keep moving, staying, and battling!
 */
export function stepOverworldHours(world, deltaHours, config) {
  if (world.pausedReason || deltaHours <= 0) return world;
  const rng = world._rngState;
  const rMax = config.map.sector_r_max;

  const prevDay = world.day;
  world.totalHours = Number((world.totalHours + deltaHours).toFixed(3));
  world.hour += deltaHours;
  while (world.hour >= 24) {
    world.hour -= 24;
    world.day += 1;
  }

  // Daily 06:00 rollover: refresh scarce Track-A hidden events & weekly NPC stance rotation
  if (world.day > prevDay) {
    // Clear yesterday's unvisited Track-A hidden events and re-seed 1 (+40% 2nd) per band
    const allTiles = Array.from(world.tiles.values());
    for (const t of allTiles) t.hiddenEvent = false;
    const minEv = Number(config.map.ambient_events_per_band_min ?? 1);
    const extraProb = Number(config.map.ambient_events_extra_prob ?? 0.40);
    for (const band of config.map.bands) {
      const cands = allTiles.filter((t) => !t.blocked && t.bandId === band.id && !t.landmark && !t.resourceNode);
      const cnt = minEv + (rng() < extraProb ? 1 : 0);
      for (let i = 0; i < cnt && cands.length > 0; i++) {
        const pickIdx = Math.floor(rng() * cands.length);
        const chosen = cands.splice(pickIdx, 1)[0];
        if (chosen) chosen.hiddenEvent = true;
      }
    }

    if (world.day % config.npc_guilds.cycle_days === 0) {
      const stanceKeys = Object.keys(config.npc_guilds.stances);
      for (const g of world.npcGuilds) {
        g.stance = g.relation < -15 ? 'hostile_hunt' : stanceKeys[Math.floor(rng() * stanceKeys.length)];
      }
      world.rumors = world.npcGuilds.map((g) => buildGuildRumorLine(g, config));
      world.logs.unshift(`[公關晨報] 邊境各公會本週動向已更新：${world.rumors[0]}`);
    }
    if (world.day % config.time.monthly_payday_day === 25) {
      world.logs.unshift(`[P0 預警] 距離每月 30 日月薪與評級維持費結算還有 5 天！`);
    }
  }

  // Cooldown ticks on resource nodes
  for (const t of world.tiles.values()) {
    if (t.resourceNode && t.resourceNode.cooldownHours > 0) {
      t.resourceNode.cooldownHours = Math.max(0, t.resourceNode.cooldownHours - deltaHours);
      if (t.resourceNode.cooldownHours === 0) {
        t.resourceNode.remainingQty = t.resourceNode.yieldQty;
      }
    }
  }

  // 1. Living Monsters tick (behavior-differentiated speed + 1-hex aggro chase -> battle!)
  const isSafeLandmarkForMonster = (q, r) => {
    const t = world.tiles.get(hexKey(q, r));
    return !t || t.landmark === 'public_rest' || t.landmark === 'gate_entrance';
  };
  const activeFieldSquads = (world.squads || []).filter(
    (s) => s.state !== 'in_battle' && s.state !== 'returned' && !isSafeLandmarkForMonster(s.q, s.r)
  );

  for (const mon of world.monsters) {
    if (!mon.alive) {
      mon.respawnHours -= deltaHours;
      if (mon.respawnHours <= 0) {
        mon.alive = true;
        mon.hpPct = 100;
        mon.state = 'moving';
        mon.chasingSquadId = null;
      }
      continue;
    }
    if (mon.state === 'in_battle') continue;

    // 1-Hex Aggro Detection & 3-Hex Leash Disengage
    let chaseTarget = mon.chasingSquadId
      ? activeFieldSquads.find((s) => s.id === mon.chasingSquadId)
      : null;
    if (
      chaseTarget &&
      (world.tiles.get(hexKey(chaseTarget.q, chaseTarget.r))?.bandId !== mon.bandId ||
        hexDistance(mon, chaseTarget) > 3)
    ) {
      chaseTarget = null;
      mon.chasingSquadId = null;
    }
    if (!chaseTarget) {
      const baseAggro = mon.behavior === 'stalker' ? 2 : 1;
      const nearby = activeFieldSquads
        .filter((s) => {
          const st = world.tiles.get(hexKey(s.q, s.r));
          if (!st || st.bandId !== mon.bandId) return false;
          const d = hexDistance(mon, s);
          if (d <= 1) return true;
          const scentExtra = s.state === 'camping' && s.campUnderTier ? 1 : 0;
          const effAggro = baseAggro + scentExtra;
          return effAggro >= 2 && d <= effAggro && (s.state === 'gathering' || s.state === 'camping');
        })
        .sort((a, b) => hexDistance(mon, a) - hexDistance(mon, b))[0];
      if (nearby) {
        chaseTarget = nearby;
        mon.chasingSquadId = nearby.id;
        mon.state = 'moving';
        mon.stateTimer = 4;
      }
    }

    const stepHours = chaseTarget
      ? 0.75
      : mon.behavior === 'stalker'
      ? 0.90
      : mon.behavior === 'patrol'
      ? 1.05
      : 1.70;

    mon.stateTimer -= deltaHours;
    if (!chaseTarget && mon.state === 'staying') {
      if (mon.stateTimer <= 0) {
        mon.state = 'moving';
        mon.stateTimer = mon.behavior === 'patrol' ? 6 + Math.floor(rng() * 4) : 3 + Math.floor(rng() * 4);
      }
    } else if (mon.state === 'moving') {
      mon.moveProgress += deltaHours / stepHours;
      if (mon.moveProgress >= 1) {
        mon.moveProgress -= 1;
        const nbs = getNeighborsInSector(mon.q, mon.r, rMax, world.tiles).filter(
          (nb) =>
            world.tiles.get(hexKey(nb.q, nb.r))?.bandId === mon.bandId &&
            !isSafeLandmarkForMonster(nb.q, nb.r)
        );
        if (nbs.length > 0) {
          let pick;
          if (chaseTarget) {
            if (mon.q === chaseTarget.q && mon.r === chaseTarget.r) {
              pick = { q: mon.q, r: mon.r, s: mon.s };
            } else {
              const sorted = [...nbs].sort(
                (a, b) => hexDistance(a, chaseTarget) - hexDistance(b, chaseTarget)
              );
              const bestD = hexDistance(sorted[0], chaseTarget);
              const bestPool = sorted.filter((x) => hexDistance(x, chaseTarget) === bestD);
              pick = bestPool[Math.floor(rng() * bestPool.length)];
            }
          } else {
            pick = nbs[Math.floor(rng() * nbs.length)];
          }
          mon.q = pick.q || 0;
          mon.r = pick.r || 0;
          mon.s = pick.s || 0;

          // If chasing/roaming monster stepped directly onto an active squad -> trigger battle immediately!
          const caughtSq = activeFieldSquads.find((s) => s.q === mon.q && s.r === mon.r);
          if (caughtSq) {
            mon.chasingSquadId = null;
            const wasCampingHere = caughtSq.state === 'camping';
            let campSentry = null;
            if (caughtSq.state === 'gathering' || wasCampingHere) {
              if (wasCampingHere) {
                campSentry = resolveInterruptedTentCampSentry(world, caughtSq, 30 + (mon.frenzied ? 10 : 0), mon.name, config);
              }
              caughtSq.miniMap = null;
              caughtSq.state = 'moving';
            }
            if (
              world.enableInteractiveMonsterDecision &&
              !world.autoHandleAllAlerts &&
              caughtSq.id === world.focusedSquadId &&
              !world.pendingDecision
            ) {
              const opts = mon.frenzied || (wasCampingHere && campSentry && !campSentry.sentryPassed)
                ? [
                    { id: 'fight_monster_tactical', label: `⚔️ ${wasCampingHere ? '倉促迎戰夜襲魔物' : '迎戰【狂化魔物群】'}${campSentry?.surpriseCtb ? `（敵享 -${campSentry.surpriseCtb} CTB）` : ''}` },
                    { id: 'burn_beacon', label: '🌀 緊急燒毀傳送信標撤離' },
                  ]
                : [
                    { id: 'fight_monster_tactical', label: '⚔️ 迎戰追擊魔物（進入 15×13 戰棋實戰）' },
                    { id: 'quick_skim_monster', label: '⚡ 大地圖戰術速決（耗時 1.5h）' },
                  ];
              const mode = raiseSquadAlertOrDecision(
                world,
                {
                  type: 'monster_encounter',
                  squadId: caughtSq.id,
                  monster: mon,
                  campRaid: wasCampingHere,
                  enemyAmbushCtb: campSentry?.surpriseCtb || 0,
                  title: wasCampingHere
                    ? `⛺ 帳篷夜襲：${mon.name} 撲破營地！`
                    : `❗ 遭魔物追上突襲：${mon.name}`,
                  body: wasCampingHere
                    ? (campSentry?.sentryPassed
                        ? '守夜哨兵及時踢醒全隊備戰，雖帳篷折損但免受偷襲先手懲罰！'
                        : `守夜哨兵未察覺異動，敵群趁睡夢撲入營帳（敵方獲 -${campSentry?.surpriseCtb || 150} CTB 夜襲先手）！`)
                    : '附近警戒的裂隙魔物群已追上我方小隊並發起突襲，即將展開戰鬥！',
                  options: opts,
                },
                true
              );
              world.logs.unshift(`[${wasCampingHere ? '帳篷夜襲' : '遭怪追上'}] ${mon.name} 突襲了 ${caughtSq.name}！`);
              if (mode === 'modal') return world;
            } else {
              caughtSq.state = 'in_battle';
              caughtSq.actionRemainingHours = config.time.battle_duration_hours;
              caughtSq.actionLabel = `遭 ${mon.name} 追上・緊急迎戰`;
              mon.alive = false;
              mon.respawnHours = config.map.monster_respawn_hours;
              world.logs.unshift(`[遇襲打斷] ${caughtSq.name} 被 ${mon.name} 追上，直接進入戰鬥！`);
            }
          }
        }
      }
      if (!chaseTarget && mon.stateTimer <= 0) {
        mon.state = 'staying';
        mon.stateTimer =
          mon.behavior === 'patrol'
            ? 0.5 + rng() * 1.0
            : mon.behavior === 'stalker'
            ? 1.0 + Math.floor(rng() * 2)
            : 2 + Math.floor(rng() * 3);
      }
    }
  }

  // 2. Living NPC Guilds tick (moving / staying / in_battle / resting_town) — runs even outside player vision
  for (const npc of world.npcGuilds) {
    if (Number(npc.restCooldownHours || 0) > 0) {
      npc.restCooldownHours = Math.max(0, npc.restCooldownHours - deltaHours);
      if (npc.restCooldownHours <= 0) {
        npc.state = 'moving';
        npc.hpPct = 100;
        npc.battleFatigue = 0;
        npc.carriedCrystals = 4 + Math.floor(rng() * 5);
        world.logs.unshift(`[敵會復出] ${npc.name} 結束城內休整，重新派遣隊伍進入裂隙！`);
      }
      continue;
    }
    if (npc.state !== 'in_battle' && Number(npc.battleFatigue || 0) > 0) {
      const bfDec = Number(config?.stamina_and_wear?.battle_fatigue?.decay_per_game_hour ?? 1.0);
      npc.battleFatigue = Math.max(0, Number((Number(npc.battleFatigue) - deltaHours * bfDec).toFixed(4)));
    }
    if (npc.encounterCooldownHours > 0) {
      npc.encounterCooldownHours = Math.max(0, npc.encounterCooldownHours - deltaHours);
    }
    if ((npc.restSpotCooldownHours || 0) > 0) {
      npc.restSpotCooldownHours = Math.max(0, npc.restSpotCooldownHours - deltaHours);
    }
    if ((npc.campfireCooldownHours || 0) > 0) {
      npc.campfireCooldownHours = Math.max(0, npc.campfireCooldownHours - deltaHours);
    }
    if (npc.state === 'in_battle') {
      npc.battleRemainingHours -= deltaHours;
      if (npc.battleRemainingHours <= 0) {
        const partner = world.monsters.find((m) => m.id === npc.battlePartnerId);
        if (partner) {
          resolveBackgroundMonsterVsNpc(world, npc, partner, rng, config);
        } else {
          npc.state = 'moving';
          npc.battlePartnerId = null;
        }
      }
      continue;
    }

    npc.stateTimer -= deltaHours;
    if (npc.state === 'resting_public') {
      if (npc.stateTimer <= 0) {
        const bfClear = Number(config?.stamina_and_wear?.battle_fatigue?.camp_rest_clear_stacks ?? 6);
        npc.hpPct = clamp(Math.round((npc.hpPct ?? 60) + 45), 1, 100);
        npc.battleFatigue = Math.max(0, Number(npc.battleFatigue || 0) - bfClear);
        npc.restSpotCooldownHours = 10;
        npc.state = 'moving';
        npc.stateTimer = 4 + Math.floor(rng() * 4);
      }
      continue;
    }
    if (npc.state === 'staying') {
      // Resting or gathering crystals in tile
      if (npc.stateTimer <= 0) {
        const curTile = world.tiles.get(hexKey(npc.q, npc.r));
        if (curTile?.resourceNode && curTile.resourceNode.cooldownHours <= 0) {
          npc.carriedCrystals += curTile.resourceNode.yieldQty;
          curTile.resourceNode.cooldownHours = config.map.resource_node_respawn_hours;
        }
        npc.hpPct = clamp(npc.hpPct + 10, 0, 100);
        npc.state = 'moving';
        npc.stateTimer = 4 + Math.floor(rng() * 5);
      }
    } else if (npc.state === 'moving') {
      npc.moveProgress += deltaHours / 1.35;
      if (npc.moveProgress >= 1) {
        npc.moveProgress -= 1;
        const seekHp = Number(config?.campfire_dilemma?.npc_seek_rest_hp_pct ?? 65);
        const seekBf = Number(config?.campfire_dilemma?.npc_seek_rest_fatigue ?? 4);
        const wantPublicRest =
          (npc.restSpotCooldownHours || 0) <= 0 &&
          ((npc.hpPct ?? 100) <= seekHp || Number(npc.battleFatigue || 0) >= seekBf || (npc.stance === 'restock_idle' && rng() < 0.55));
        let movedByIntent = false;
        if (wantPublicRest) {
          let bestRest = null;
          let bestDist = Infinity;
          for (const t of world.tiles.values()) {
            if (t.landmark === 'public_rest') {
              const d = hexDistance(npc, t);
              if (d < bestDist) { bestDist = d; bestRest = t; }
            }
          }
          if (bestRest && (bestRest.q !== npc.q || bestRest.r !== npc.r)) {
            const p = findHexPath(world.tiles, npc, bestRest, rMax);
            if (p.length > 0) {
              npc.q = p[0].q;
              npc.r = p[0].r;
              npc.s = p[0].s;
              movedByIntent = true;
            }
          }
        }
        // Hostile / grudging NPC squads spot player campfire smoke or mining within 2-3 hexes and stalk in to raid!
        if (!movedByIntent && (npc.encounterCooldownHours || 0) <= 0 && (npc.stance === 'hostile_hunt' || npc.betrayedByPlayer || (npc.relation ?? 0) <= -20)) {
          const preySq = activeFieldSquads.find((s) => {
            if (s.state !== 'camping' && s.state !== 'gathering') return false;
            const smokeRange = s.state === 'camping' && s.campUnderTier ? 3 : 2;
            return hexDistance(npc, s) <= smokeRange;
          });
          if (preySq && (preySq.q !== npc.q || preySq.r !== npc.r)) {
            const p = findHexPath(world.tiles, npc, preySq, rMax);
            if (p.length > 0) {
              npc.q = p[0].q;
              npc.r = p[0].r;
              npc.s = p[0].s;
              movedByIntent = true;
            }
          }
        }
        if (!movedByIntent) {
          const nbs = getNeighborsInSector(npc.q, npc.r, rMax, world.tiles);
          if (nbs.length > 0) {
            const pick = nbs[Math.floor(rng() * nbs.length)];
            npc.q = pick.q;
            npc.r = pick.r;
            npc.s = pick.s;
          }
        }
        const npcTile = world.tiles.get(hexKey(npc.q, npc.r));
        if (npcTile?.landmark === 'public_rest' && (npc.restSpotCooldownHours || 0) <= 0) {
          npc.state = 'resting_public';
          npc.stateTimer = Number(config?.time?.npc_public_rest_hours ?? config.time.public_rest_hours ?? 5.0);
          const sharedSq = world.squads.find(
            (s) => s.state !== 'returned' && s.state !== 'in_battle' && s.q === npc.q && s.r === npc.r
          );
          if (sharedSq && (npc.campfireCooldownHours || 0) <= 0 && sharedSq.id === world.focusedSquadId && !world.pendingDecision && !world.redAlertBanner) {
            const mode = raiseCampfireDilemma(world, sharedSq, npc, config);
            if (mode === 'modal') return world;
          }
          continue;
        }
        // NPC guild silently consumes any unvisited Track-A hidden event on this hex (NEVER notifies player!)
        if (npcTile?.hiddenEvent) {
          npcTile.hiddenEvent = false;
          npc.carriedCrystals += 2;
          npc.hpPct = clamp(npc.hpPct + 10, 0, 100);
        }
        // Check background encounter with alive non-battling monster
        const hitMon = world.monsters.find(
          (m) => m.alive && m.state !== 'in_battle' && m.q === npc.q && m.r === npc.r
        );
        if (hitMon) {
          npc.state = 'in_battle';
          npc.battlePartnerId = hitMon.id;
          npc.battleRemainingHours = config.time.battle_duration_hours;
          hitMon.state = 'in_battle';
          hitMon.battlePartnerId = npc.id;
          continue;
        }
      }
      if (npc.stateTimer <= 0) {
        npc.state = 'staying';
        npc.stateTimer = 2 + Math.floor(rng() * 3);
      }
    }
  }

  // 3. Player Squads tick
  const bfDecayPerHour = Number(config?.stamina_and_wear?.battle_fatigue?.decay_per_game_hour ?? 1.0);
  for (const sq of world.squads) {
    if (sq.state === 'returned') continue;

    // Natural Battle Fatigue decay (-1 stack per game hour while exploring/resting outside combat)
    if (sq.state !== 'in_battle' && bfDecayPerHour > 0) {
      for (const m of sq.members) {
        if (Number(m.battleFatigue || 0) > 0) {
          m.battleFatigue = Math.max(0, Number((Number(m.battleFatigue) - deltaHours * bfDecayPerHour).toFixed(4)));
        }
      }
    }

    // 48h World Coordinate Limit: exceeding 48h causes loss of world coordinates (forced emergency ejection, run crystals lost)
    const maxHours = Number(config?.time?.expedition_max_hours ?? 48);
    const warnHours = Number(config?.time?.coordinate_warning_hours ?? 40);
    sq.expeditionElapsedHours = Number((Number(sq.expeditionElapsedHours || 0) + deltaHours).toFixed(3));
    if (sq.expeditionElapsedHours >= warnHours && !sq._coordWarned && sq.expeditionElapsedHours < maxHours) {
      sq._coordWarned = true;
      const leftH = Math.max(0, Math.round(maxHours - sq.expeditionElapsedHours));
      world.logs.unshift(`⚠️ [世界座標衰退] ${sq.name} 滯留裂隙已滿 ${Math.floor(sq.expeditionElapsedHours)}h（僅剩約 ${leftH}h），超時將失去世界座標無法帶回戰利品！`);
      if (sq.id === world.focusedSquadId && Array.isArray(world.cruiseEventQueue)) {
        world.cruiseEventQueue.push({
          action: 'slow_1x',
          trigger: 'coordinate_warning',
          message: `⏳【世界座標警戒】距 48h 返城時限僅剩 ${leftH} 小時，請儘速前往休息處／界門入口或燒毀信標！`,
        });
      }
    }
    if (sq.expeditionElapsedHours >= maxHours) {
      sq.q = 0;
      sq.r = 0;
      sq.s = 0;
      sq.path = [];
      sq.miniMap = null;
      sq.autoExplore = false;
      sq.autoReturning = false;
      sq.inventory.crystals = { T1: 0, T2: 0 };
      sq.inventory.fruits = 0;
      for (const m of sq.members) {
        m.strain = clamp(Number(m.strain || 0) + 15, 0, 100);
      }
      sq.state = 'returned';
      sq.coordinateLost = true;
      sq.actionLabel = '世界座標失效・緊急彈回';
      world.logs.unshift(`🌀 [世界座標失效] ${sq.name} 滯留裂隙超過 ${maxHours}h 失去世界座標，遭空間亂流緊急彈回公會（本趟結晶全數遺失，全員 strain +15，裝備完整保留）！`);
      continue;
    }

    // Periodic Wear -> strain accumulation + track wear_tier_crossed brake trigger
    const wearOrder = { good: 0, tired: 1, strained: 2, critical: 3 };
    for (const m of sq.members) {
      const wNow = calcWearIndex(m, config);
      const prevRank = wearOrder[m._lastWearTierId || 'good'] ?? 0;
      const curRank = wearOrder[wNow.tierId] ?? 0;
      if (curRank > prevRank && sq.id === world.focusedSquadId && Array.isArray(world.cruiseEventQueue)) {
        world.cruiseEventQueue.push({
          action: 'slow_1x',
          trigger: 'wear_tier_crossed',
          message: `⚠️ ${m.name} 身心負荷跨入【${wNow.label}】（負荷 ${wNow.wear}）！巡航已自動降回 1x。`,
        });
      }
      m._lastWearTierId = wNow.tierId;
    }
    const encCheck = calcSquadEncumbrance(sq, config);
    const nowFull = encCheck.ratio >= 0.90;
    const anyStrained = sq.members.some((m) => calcWearIndex(m, config).wear >= 70);
    if (nowFull && !sq._wasInventoryFull && sq.id === world.focusedSquadId && Array.isArray(world.cruiseEventQueue)) {
      world.cruiseEventQueue.push({
        action: 'slow_1x',
        trigger: 'inventory_full',
        message: `🎒 行囊負重已達過載線（${encCheck.totalWeight}/${encCheck.totalCap}）！巡航已自動降回 1x，建議返城或前往公用休息處。`,
      });
    }
    sq._wasInventoryFull = nowFull;

    // Optional autonomous return-to-town loop when full (>=90% weight) or strained (wear >= 70)
    if (sq.autoReturnOnFullOrTired && !sq.autoReturning && sq.state === 'moving' && (nowFull || anyStrained)) {
      let bestDest = { q: 0, r: 0, s: 0, label: '界門入口 (0,0)' };
      let bestDist = hexDistance(sq, bestDest);
      for (const rk of world.unlockedRestPoints || []) {
        const rt = world.tiles.get(rk);
        if (!rt) continue;
        const d = hexDistance(sq, rt);
        if (d < bestDist) {
          bestDist = d;
          bestDest = { q: rt.q, r: rt.r, s: rt.s, label: `${rt.bandId} 公用休息處` };
        }
      }
      sq.autoReturning = true;
      sq.targetCoord = { q: bestDest.q, r: bestDest.r, s: bestDest.s };
      sq.path = findHexPath(world.tiles, sq, sq.targetCoord, rMax);
      sq.actionLabel = `🤖 自動返城中（前往 ${bestDest.label}）`;
      world.logs.unshift(`[自主返城] ${sq.name} 因${nowFull ? '行囊滿載' : '隊員疲勞達標'}，自動啟程前往 ${bestDest.label} 返城卸貨！`);
    }

    sq.wearStrainClock += deltaHours;
    if (sq.wearStrainClock >= config.stamina_and_wear.wear_strain_interval_hours) {
      sq.wearStrainClock -= config.stamina_and_wear.wear_strain_interval_hours;
      for (const m of sq.members) {
        const w = calcWearIndex(m, config);
        if (w.strainPerInterval > 0) {
          m.strain = clamp((m.strain || 0) + w.strainPerInterval, 0, 100);
        }
      }
    }

    if (sq.eventCooldownHours > 0) {
      sq.eventCooldownHours = Math.max(0, sq.eventCooldownHours - deltaHours);
    }
    if ((sq.jammedRestHours || 0) > 0) {
      sq.jammedRestHours = Math.max(0, sq.jammedRestHours - deltaHours);
      if (sq.jammedRestHours <= 0) sq.jammedRestKey = null;
    }
    if ((sq.avoidRestHours || 0) > 0) {
      sq.avoidRestHours = Math.max(0, sq.avoidRestHours - deltaHours);
    }

    // In-battle squad stays in place, immune to mid-battle interruption, records watchers
    if (sq.state === 'in_battle') {
      for (const mon of world.monsters) {
        if (mon.alive && mon.state !== 'in_battle' && mon.watcherAggro !== 'low' && hexDistance(sq, mon) <= 1) {
          if (!sq.postBattleWatchers.some((w) => w.id === mon.id)) {
            sq.postBattleWatchers.push({ type: 'monster', id: mon.id, name: mon.name });
          }
        }
      }
      for (const npc of world.npcGuilds) {
        if (npc.state !== 'in_battle' && npc.relation < 0 && hexDistance(sq, npc) <= 1) {
          if (!sq.postBattleWatchers.some((w) => w.id === npc.id)) {
            sq.postBattleWatchers.push({ type: 'npc_guild', id: npc.id, name: npc.name });
          }
        }
      }

      sq.actionRemainingHours -= deltaHours;
      if (sq.actionRemainingHours <= 0) {
        const curTile = world.tiles.get(hexKey(sq.q, sq.r));
        const band = config.map.bands.find((b) => b.id === curTile?.bandId) || config.map.bands[0];
        finishSquadBattle(
          world,
          sq,
          { victory: true, endHpPct: 72, crystalReward: { tier: band.crystal_tier, qty: 6 } },
          config
        );
      }
      continue;
    }

    // Mini-map indoor states: gathering / camping / resting_public
    if (sq.state === 'gathering' || sq.state === 'camping' || sq.state === 'resting_public') {
      tickMiniMapScene(world, sq, deltaHours, rng);

      // Shared public_rest barrier blocks monsters, NOT rival guilds -> trigger Campfire Prisoner's Dilemma!
      if (sq.state === 'resting_public') {
        const coNpc = world.npcGuilds.find(
          (g) => g.state !== 'in_battle' && g.state !== 'resting_town' && (g.campfireCooldownHours || 0) <= 0 && g.q === sq.q && g.r === sq.r
        );
        if (coNpc && sq.id === world.focusedSquadId && !world.pendingDecision && !world.redAlertBanner) {
          const mode = raiseCampfireDilemma(world, sq, coNpc, config);
          if (mode === 'modal') return world;
        }
      }

      // External moving monsters can walk onto the tile and interrupt! (except public_rest safe zone)
      if (sq.state !== 'resting_public') {
        const intrudingMon = world.monsters.find(
          (m) => m.alive && m.state !== 'in_battle' && m.q === sq.q && m.r === sq.r
        );
        if (intrudingMon) {
          intrudingMon.chasingSquadId = null;
          const wasCampingHere = sq.state === 'camping';
          const campSentry = wasCampingHere
            ? resolveInterruptedTentCampSentry(world, sq, 30 + (intrudingMon.frenzied ? 10 : 0), intrudingMon.name, config)
            : null;
          sq.miniMap = null;
          if (
            world.enableInteractiveMonsterDecision &&
            !world.autoHandleAllAlerts &&
            sq.id === world.focusedSquadId &&
            !world.pendingDecision
          ) {
            sq.state = 'moving';
            const opts = intrudingMon.frenzied || (wasCampingHere && campSentry && !campSentry.sentryPassed)
              ? [
                  { id: 'fight_monster_tactical', label: `⚔️ ${wasCampingHere ? '倉促迎戰夜襲魔物' : '迎戰【狂化魔物群】'}${campSentry?.surpriseCtb ? `（敵享 -${campSentry.surpriseCtb} CTB）` : ''}` },
                  { id: 'burn_beacon', label: '🌀 緊急燒毀傳送信標撤離' },
                ]
              : [
                  { id: 'fight_monster_tactical', label: '⚔️ 迎戰突襲魔物（進入 15×13 戰棋實戰）' },
                  { id: 'quick_skim_monster', label: '⚡ 大地圖戰術速決（耗時 1.5h）' },
                ];
            const mode = raiseSquadAlertOrDecision(
              world,
              {
                type: 'monster_encounter',
                squadId: sq.id,
                monster: intrudingMon,
                campRaid: wasCampingHere,
                enemyAmbushCtb: campSentry?.surpriseCtb || 0,
                title: wasCampingHere ? `⛺ 帳篷夜襲：${intrudingMon.name} 撲破營地！` : `❗ 作業遇襲：${intrudingMon.name} 撲入現場！`,
                body: wasCampingHere
                  ? (campSentry?.sentryPassed
                      ? '守夜哨兵提前察覺草叢異動踢醒全隊，免遭夜襲先手懲罰！'
                      : `守夜哨兵未察覺異動，魔物趁睡夢撲入營帳（敵方獲 -${campSentry?.surpriseCtb || 150} CTB 夜襲先手）！`)
                  : `${sq.name} 正在現場作業時遭外部魔物群追上闖入，立即中斷作業迎戰！`,
                options: opts,
              },
              true
            );
            world.logs.unshift(`[${wasCampingHere ? '帳篷夜襲' : '遇襲打斷'}] ${sq.name} 正在現場作業時被 ${intrudingMon.name} 突襲！`);
            if (mode === 'modal') return world;
          }
          sq.state = 'in_battle';
          sq.actionRemainingHours = config.time.battle_duration_hours;
          sq.actionLabel = '遭巡邏魔物撞見・緊急迎戰';
          intrudingMon.alive = false;
          intrudingMon.respawnHours = config.map.monster_respawn_hours;
          world.logs.unshift(`[遇襲打斷] ${sq.name} 正在現場作業時被 ${intrudingMon.name} 撞上，直接進入戰鬥！`);
          continue;
        }

        const intrudingNpc = world.npcGuilds.find(
          (g) => g.state !== 'in_battle' && g.state !== 'resting_town' && (g.encounterCooldownHours || 0) <= 0 && g.q === sq.q && g.r === sq.r
        );
        if (intrudingNpc && sq.id === world.focusedSquadId && !world.pendingDecision && !world.redAlertBanner) {
          const wasCampingNpc = sq.state === 'camping';
          let campSentryNpc = null;
          if (wasCampingNpc && (intrudingNpc.stance === 'hostile_hunt' || intrudingNpc.betrayedByPlayer || (intrudingNpc.relation ?? 0) <= -20)) {
            campSentryNpc = resolveInterruptedTentCampSentry(world, sq, intrudingNpc.avgPer, intrudingNpc.name, config);
            sq.miniMap = null;
            sq.state = 'moving';
          }
          const dec = resolveEncounterInitiative(sq, intrudingNpc, 'inside', world.prTier, rng, config);
          if (campSentryNpc && !campSentryNpc.sentryPassed) {
            dec.initiator = 'npc';
            dec.npcIntent = 'ambush';
            dec.ambushPreview = { ...(dec.ambushPreview || {}), ctbBonus: Math.max(dec.ambushPreview?.ctbBonus || 0, campSentryNpc.surpriseCtb) };
          }
          const isCrit = dec.initiator === 'npc' && dec.npcIntent === 'ambush';
          const mode = raiseSquadAlertOrDecision(
            world,
            {
              type: 'npc_encounter',
              squadId: sq.id,
              npcGuild: intrudingNpc,
              campRaid: wasCampingNpc,
              ...dec,
            },
            isCrit
          );
          world.logs.unshift(`[${wasCampingNpc ? '公會摸營' : '外部逼近'}] ${intrudingNpc.name} 摸近了 ${sq.name} 所在的${wasCampingNpc ? '帳篷營地' : '作業區'}！`);
          if (mode === 'modal') return world;
        }
      }

      sq.actionRemainingHours -= deltaHours;

      // Incremental gathering payout every ~1 game hour (20s real at 1x) so mid-gather interruption never wastes progress
      if (sq.state === 'gathering') {
        const curTile = world.tiles.get(hexKey(sq.q, sq.r));
        const rn = curTile?.resourceNode;
        if (rn && rn.remainingQty > 0) {
          sq.gatherPayoutClock = (sq.gatherPayoutClock || 0) + deltaHours;
          if (sq.gatherPayoutClock >= 1.0) {
            sq.gatherPayoutClock -= 1.0;
            const totalTicks = Math.max(1, Math.floor(rn.gatherHours || 4));
            const chunk = Math.min(rn.remainingQty, Math.max(1, Math.round(rn.yieldQty / totalTicks)));
            rn.remainingQty -= chunk;
            sq.inventory.crystals[rn.crystalTier] = (sq.inventory.crystals[rn.crystalTier] || 0) + chunk;
            const fruitRates = config?.map?.spirit_fruit_drop_rates || { F1: 0.0001, F2: 0.0005, F3: 0.0015, F4: 0.0035 };
            if (rng() < Number(fruitRates[curTile?.bandId] ?? 0.0001)) {
              sq.inventory.fruits = (sq.inventory.fruits || 0) + 1;
              world.logs.unshift(`✨【奇蹟發現】${sq.name} 採集時意外摘得極稀有【🍎 界門靈果】×1！`);
            }
            world.logs.unshift(`[分段採集] ${sq.name} 從${rn.richnessLabel || '礦點'}先採收 ${rn.crystalTier} 結晶 ×${chunk}`);
          }
        }
      }

      if (sq.actionRemainingHours <= 0) {
        const curTile = world.tiles.get(hexKey(sq.q, sq.r));
        if (sq.state === 'gathering' && curTile?.resourceNode) {
          const rn = curTile.resourceNode;
          const rem = Math.max(0, rn.remainingQty ?? rn.yieldQty);
          if (rem > 0) {
            sq.inventory.crystals[rn.crystalTier] = (sq.inventory.crystals[rn.crystalTier] || 0) + rem;
            rn.remainingQty = 0;
          }
          // Bonus higher-tier crystal chance on rich / motherlode veins
          if ((rn.bonusHigherTierProb || 0) > 0 && rng() < rn.bonusHigherTierProb) {
            const curNum = Number(String(rn.crystalTier).replace('T', '')) || 1;
            const hiKey = `T${Math.min(8, curNum + 1)}`;
            sq.inventory.crystals[hiKey] = (sq.inventory.crystals[hiKey] || 0) + 1;
            world.logs.unshift(`[富礦驚喜] ${sq.name} 在${rn.richnessLabel}深處挖出額外 ${hiKey} 結晶 ×1！`);
          }
          rn.cooldownHours = config.map.resource_node_respawn_hours;
          sq.gatherPayoutClock = 0;
          for (const m of sq.members) {
            m.stamina = clamp(m.stamina - config.stamina_and_wear.cost_gather, 0, m.staminaMax);
          }
          world.logs.unshift(`[採集完成] ${sq.name} 採空${rn.richnessLabel || '礦點'}（${rn.crystalTier} 共 ×${rn.yieldQty}）`);
          if (sq.id === world.focusedSquadId && Array.isArray(world.cruiseEventQueue)) {
            world.cruiseEventQueue.push({
              action: 'slow_1x',
              trigger: 'destination_reached',
              message: `⛏️【採集完成】${rn.richnessLabel || '礦點'}已採收完畢，流速自動降回 1x 等待下一步指令。`,
            });
          }
        } else if (sq.state === 'camping') {
          const recMult = Number(sq.campRecoveryMult ?? 1.0);
          const bfClear = Number(config?.stamina_and_wear?.battle_fatigue?.camp_rest_clear_stacks ?? 6);
          const traumaRelief = Math.round(Number(config?.stamina_and_wear?.tent_trauma_relief ?? 15) * recMult);
          for (const m of sq.members) {
            m.stamina = clamp(m.stamina + Math.round(m.staminaMax * config.stamina_and_wear.tent_stamina_pct * recMult), 0, m.staminaMax);
            m.hpPct = clamp(m.hpPct + Math.round(config.stamina_and_wear.tent_hp_pct * 100 * recMult), 0, 100);
            m.trauma = Math.max(0, Number(m.trauma || 0) - traumaRelief);
            m.battleFatigue = Math.max(0, Number(m.battleFatigue || 0) - bfClear);
          }
          sq.campUnderTier = false;
          sq.campRecoveryMult = 1.0;
          sq.campRaidBonus = 0;
          world.logs.unshift(`[紮營完成] ${sq.name} 結束帳篷休整，精力血量回復${traumaRelief > 0 ? `、負傷 -${traumaRelief}` : ''}${recMult < 1 ? '（低階帳篷折半）' : ''}且久戰疲勞 -${bfClear} 層`);
        } else if (sq.state === 'resting_public') {
          const bfClear = Number(config?.stamina_and_wear?.battle_fatigue?.camp_rest_clear_stacks ?? 6);
          for (const m of sq.members) {
            m.stamina = clamp(m.stamina + Math.round(m.staminaMax * config.stamina_and_wear.public_rest_stamina_pct), 0, m.staminaMax);
            m.hpPct = clamp(m.hpPct + Math.round(config.stamina_and_wear.public_rest_hp_pct * 100), 0, 100);
            m.battleFatigue = Math.max(0, Number(m.battleFatigue || 0) - bfClear);
          }
          world.logs.unshift(`[公用休息處] ${sq.name} 在安全營地完成休整，精力血量回復且久戰疲勞 -${bfClear} 層`);
        }
        sq.state = 'moving';
        sq.miniMap = null;
        sq.actionLabel = '';
      }
      continue;
    }

    // Moving on Overworld Hex Sector (frontline average AGI grants up to +20% march speed)
    const enc = calcSquadEncumbrance(sq, config);
    const mainsForAgi = (sq.members || []).filter((m) => m.role !== 'reserve');
    const avgAgi = mainsForAgi.length > 0
      ? mainsForAgi.reduce((s, m) => s + Number(m.effStats?.AGI ?? m.baseStats?.AGI ?? 20), 0) / mainsForAgi.length
      : 20;
    const agiMarchMult = 1 + clamp((avgAgi - 20) * 0.003, 0, 0.20);
    const hoursPerHex = config.time.base_hours_per_hex / (enc.tier.overworld_speed_mult * agiMarchMult);
    sq.moveProgress += deltaHours / hoursPerHex;

    if (sq.moveProgress >= 1) {
      sq.moveProgress -= 1;

      if (!sq.path || sq.path.length === 0) {
        if (!sq.targetCoord && !sq.autoExplore && !sq.autoReturning) {
          continue;
        }
        const goal = sq.targetCoord || chooseSquadNextTarget(world, sq, config);
        if (goal && goal.q === sq.q && goal.r === sq.r) {
          sq.targetCoord = null;
          if (!sq.autoExplore) continue;
        }
        const effectiveGoal = (sq.targetCoord && (sq.targetCoord.q !== sq.q || sq.targetCoord.r !== sq.r))
          ? sq.targetCoord
          : chooseSquadNextTarget(world, sq, config);
        const avoidKeys =
          sq.policy === 'focus_push'
            ? new Set(world.monsters.filter((m) => m.alive).map((m) => hexKey(m.q, m.r)))
            : null;
        sq.path = findHexPath(world.tiles, sq, effectiveGoal, rMax, avoidKeys);
      }

      if (sq.path.length > 0) {
        const nextHex = sq.path.shift();
        sq.q = nextHex.q;
        sq.r = nextHex.r;
        sq.s = nextHex.s;
        for (const m of sq.members) {
          m.stamina = clamp(m.stamina - config.stamina_and_wear.cost_move_hex, 0, m.staminaMax);
        }
        revealVision(world, sq, config);
        if (sq.targetCoord && sq.q === sq.targetCoord.q && sq.r === sq.targetCoord.r) {
          sq.targetCoord = null;
          if (sq.id === world.focusedSquadId && Array.isArray(world.cruiseEventQueue)) {
            world.cruiseEventQueue.push({
              action: 'slow_1x',
              trigger: 'destination_reached',
              message: `📍 已抵達指定座標 (${sq.q},${sq.r})，巡航自動降回 1x。`,
            });
          }
        }

        const curTile = world.tiles.get(hexKey(sq.q, sq.r));

        // Autonomous return arrival check (gate_entrance or unlocked public_rest)
        if (sq.autoReturning && curTile) {
          const rkNow = hexKey(curTile.q, curTile.r);
          if (curTile.landmark === 'public_rest' && (world.unlockedRestPoints || []).includes(rkNow)) {
            sq.autoReturning = false;
            returnFromUnlockedRestPoint(world, sq);
            continue;
          }
          if (curTile.landmark === 'gate_entrance' || (curTile.q === 0 && curTile.r === 0)) {
            sq.autoReturning = false;
            sq.path = [];
            sq.state = 'returned';
            sq.miniMap = null;
            sq.actionLabel = '已自動返城卸貨';
            world.logs.unshift(`[自主返城完成] ${sq.name} 已平安走回界門入口並自動返城卸貨！`);
            continue;
          }
        }

        // 0) Check Outpost or Floor/Area Boss Landmark!
        if (curTile?.landmark === 'outpost' && !curTile.outpostCleared && sq.id === world.focusedSquadId && !world.pendingDecision) {
          const mode = raiseSquadAlertOrDecision(
            world,
            {
              type: 'landmark_challenge',
              squadId: sq.id,
              bandId: curTile.bandId,
              outpostId: curTile.outpostId,
              title: `⚔️ 裂隙異變前哨：${curTile.outpostLabel || '菁英據點'}`,
              body: `前方盤踞著守護層主護盾的精銳異變魔物群！拔除此據點可獲得豐厚結晶並削弱本層守門層主護盾。`,
              options: [
                { id: 'challenge_outpost', label: '⚔️ 展開 15×13 戰棋攻堅戰（拔除前哨）' },
                { id: 'evade', label: '暫時退避整補' },
              ],
            },
            true
          );
          if (mode === 'modal') return world;
        }

        if ((curTile?.landmark === 'floor_boss' || curTile?.landmark === 'area_boss') && sq.id === world.focusedSquadId && !world.pendingDecision) {
          const remOutposts = Array.from(world.tiles.values()).filter(
            (t) => t.bandId === curTile.bandId && t.landmark === 'outpost' && !t.outpostCleared
          ).length;
          if (remOutposts > 0) {
            const mode = raiseSquadAlertOrDecision(
              world,
              {
                type: 'landmark_challenge',
                squadId: sq.id,
                bandId: curTile.bandId,
                title: `🛡️ ${curTile.bandId} 守門層主巢穴（瘴氣護盾封鎖中）`,
                body: `巢穴外圍受【裂隙異變前哨】共鳴護盾保護（本層尚餘 ${remOutposts} 座異變前哨未拔除）！請先探索本層迷霧並掃蕩所有異變前哨再來討伐層主。`,
                options: [
                  { id: 'evade', label: `了解，先去拔除剩餘 ${remOutposts} 座異變前哨` },
                ],
              },
              false
            );
            if (mode === 'modal') return world;
          } else {
            const alreadyCleared = (world.clearedFloorBossBands || []).includes(curTile.bandId);
            const mode = raiseSquadAlertOrDecision(
              world,
              {
                type: 'landmark_challenge',
                squadId: sq.id,
                bandId: curTile.bandId,
                title: `👑 ${curTile.bandId} 守門層主決戰${alreadyCleared ? '（已討伐・可再次挑戰）' : ''}`,
                body: `異變前哨護盾已全數碎裂！守門層主正率領精銳親衛鎮守裂隙深處——勝利即可打通本層里程碑並奪取大量界門結晶與公會晉升積分！`,
                options: [
                  { id: 'challenge_boss', label: '👑 親自指揮 15×13 守門層主討伐戰！' },
                  { id: 'evade', label: '先回休息處／帳篷整備狀態再戰' },
                ],
              },
              true
            );
            if (mode === 'modal') return world;
          }
        }

        // 1) Check alive Monster on same hex
        const hitMon = world.monsters.find(
          (m) => m.alive && m.state !== 'in_battle' && m.q === sq.q && m.r === sq.r
        );
        if (hitMon) {
          if (world.enableInteractiveMonsterDecision && !world.autoHandleAllAlerts && sq.id === world.focusedSquadId && !world.pendingDecision) {
            const opts = hitMon.frenzied
              ? [
                  { id: 'fight_monster_tactical', label: '⚔️ 迎戰【狂化魔物群】（15×13 戰棋｜1.5× 豐厚結晶）' },
                  { id: 'burn_beacon', label: '🌀 緊急燒毀傳送信標撤離' },
                ]
              : [
                  { id: 'fight_monster_tactical', label: '⚔️ 親自指揮 15×13 戰棋實戰（完整結晶與功績）' },
                  { id: 'quick_skim_monster', label: '⚡ 大地圖戰術速決（耗時 1.5h）' },
                ];
            const mode = raiseSquadAlertOrDecision(
              world,
              {
                type: 'monster_encounter',
                squadId: sq.id,
                monster: hitMon,
                title: `${hitMon.frenzied ? '🔥 遭遇狂化強敵' : '⚔️ 遭遇裂隙魔物'}：${hitMon.name}`,
                body: hitMon.frenzied
                  ? '此魔物群受高濃度界門瘴氣狂化（全屬性 ×1.20，擊破可獲 1.5× 結晶與高階掉落）！'
                  : '巡邏魔物群攔住了去路，請選擇親自進入 15×13 戰棋指揮或快速清剿。',
                options: opts,
              },
              Boolean(hitMon.frenzied)
            );
            if (mode === 'modal') return world;
          }
          sq.state = 'in_battle';
          sq.actionRemainingHours = config.time.battle_duration_hours;
          sq.actionLabel = `與 ${hitMon.name} 戰棋交戰中`;
          hitMon.alive = false;
          hitMon.respawnHours = config.map.monster_respawn_hours;
          world.logs.unshift(`[明雷遇戰] ${sq.name} 遭遇 ${hitMon.name}，開打 5v5 戰棋！`);
          continue;
        }

        // 2) Check NPC Guild on same/adjacent hex
        const hitNpc = world.npcGuilds.find(
          (g) => (g.encounterCooldownHours || 0) <= 0 && hexDistance(sq, g) <= 1
        );
        if (hitNpc && sq.id === world.focusedSquadId && !world.pendingDecision && !world.redAlertBanner) {
          if (hitNpc.state === 'in_battle') {
            // Pure 5v5 rule: never interrupt ongoing battle, offer post-battle stalking choice!
            const mode = raiseSquadAlertOrDecision(
              world,
              {
                type: 'witness_battle',
                squadId: sq.id,
                npcGuild: hitNpc,
                options: [
                  { id: 'stalk_wait_battle', label: '在旁蹲點（等打完趁殘血襲擊）' },
                  { id: 'trade', label: '等打完上前打招呼交易' },
                  { id: 'evade', label: '趁亂繞道離去' },
                ],
              },
              false
            );
            world.logs.unshift(`[目擊交戰] ${sq.name} 撞見 ${hitNpc.name} 正在與魔物苦戰（不可中途亂入）`);
            if (mode === 'modal') return world;
          } else {
            const dec = resolveEncounterInitiative(sq, hitNpc, 'outside', world.prTier, rng, config);
            const isCrit = dec.initiator === 'npc' && dec.npcIntent === 'ambush';
            const mode = raiseSquadAlertOrDecision(
              world,
              {
                type: 'npc_encounter',
                squadId: sq.id,
                npcGuild: hitNpc,
                ...dec,
              },
              isCrit
            );
            world.logs.unshift(`[公會遭遇] ${sq.name} 在大地圖遭遇 ${hitNpc.name}（先手：${dec.initiator === 'player' ? '我方' : '對方'}）`);
            if (mode === 'modal') return world;
          }
        }

        // 3) Check Public Rest Spot (permanently unlock as teleport anchor on first arrival; shared with rival NPC guilds!)
        if (curTile?.landmark === 'public_rest') {
          const rk = hexKey(curTile.q, curTile.r);
          if (!world.unlockedRestPoints.includes(rk)) {
            world.unlockedRestPoints.push(rk);
            world.logs.unshift(`[解鎖傳送點] ${sq.name} 點亮了 ${curTile.bandId} 公用休息處！日後出征可直接傳送至此。`);
          }
          const restNpc = world.npcGuilds.find(
            (g) => g.state !== 'in_battle' && g.state !== 'resting_town' && (g.campfireCooldownHours || 0) <= 0 && g.q === sq.q && g.r === sq.r
          );
          if (restNpc && sq.id === world.focusedSquadId && !world.pendingDecision && !world.redAlertBanner) {
            const mode = raiseCampfireDilemma(world, sq, restNpc, config);
            if (mode === 'modal') return world;
          }
          const avgWear = sq.members.reduce((s, m) => s + calcWearIndex(m, config).wear, 0) / sq.members.length;
          if ((sq.avoidRestHours || 0) <= 0 && avgWear >= 35) {
            sq.state = 'resting_public';
            sq.actionRemainingHours = config.time.public_rest_hours;
            sq.actionLabel = '公用休息處休整中';
            sq.miniMap = createMiniMapScene(sq, 'resting_public', rng);
            world.logs.unshift(`[安全據點] ${sq.name} 進入公用休息處小地圖休整`);
            continue;
          }
        }

        // 4) Check Resource Node (enter RimWorld mini-map to gather; duration = base + richness)
        if (curTile?.resourceNode && curTile.resourceNode.cooldownHours <= 0 && (sq.policy === 'gather_and_push' || sq.policy === 'gather_only')) {
          const rn = curTile.resourceNode;
          sq.state = 'gathering';
          sq.actionRemainingHours = rn.gatherHours || config.time.gather_hours;
          sq.gatherPayoutClock = 0;
          sq.actionLabel = `採集【${rn.richnessLabel || '結晶'}】${rn.crystalTier}（${sq.actionRemainingHours}h）`;
          sq.miniMap = createMiniMapScene(sq, 'gathering', rng);
          world.logs.unshift(`[進入小地圖] ${sq.name} 發現${rn.richnessLabel || '礦點'}（預計 ${sq.actionRemainingHours} 遊戲小時），展開採集與放哨`);
          continue;
        }

        // 5) Hidden Track-A ambient event (scarce, silently claimable by NPC guilds) + low-prob Track-B flow event
        const triggerEventPopup = (bandId) => {
          const evObj = pickOverworldEvent(world, bandId, rng);
          if (evObj && sq.id === world.focusedSquadId && !world.pendingDecision && !world.redAlertBanner) {
            const maxPer = Math.max(...sq.members.map((m) => Number(m.effStats?.PER ?? m.baseStats?.PER ?? 0)), 0);
            const opts = (evObj.options || [])
              .filter((o) => !o.require_max_per || maxPer >= o.require_max_per)
              .map((o) => ({ id: o.id, label: `${o.label}（${o.desc || ''}）` }));
            raiseSquadAlertOrDecision(
              world,
              {
                type: 'exploration_event',
                squadId: sq.id,
                eventObj: evObj,
                options: opts,
              },
              false
            );
            world.logs.unshift(`[隱藏奇遇] ${sq.name} 觸發事件《${evObj.title}》！`);
            return true;
          }
          return false;
        };

        if (curTile?.hiddenEvent && sq.eventCooldownHours <= 0) {
          curTile.hiddenEvent = false;
          sq.eventCooldownHours = config.hidden_events.cooldown_hours;
          if (!triggerEventPopup(curTile.bandId)) {
            sq.inventory.crystals.T1 = (sq.inventory.crystals.T1 || 0) + 2;
            world.logs.unshift(`[暗雷奇遇] ${sq.name} 觸發隱藏場景奇遇，悄悄收入 T1 結晶 ×2`);
          }
        } else if (sq.eventCooldownHours <= 0) {
          const flowCheck = Number(config.hidden_events.flow_check_hours ?? 12.0);
          sq.flowEventHours = (sq.flowEventHours || 0) + hoursPerHex;
          if (sq.flowEventHours >= flowCheck) {
            sq.flowEventHours -= flowCheck;
            const baseProb = Number(config.hidden_events.daily_flow_prob ?? 0.22) * (flowCheck / 24);
            const effProb = baseProb * (sq.policy === 'focus_push' ? config.hidden_events.focus_push_flow_mult : 1.0);
            if (rng() < effProb) {
              sq.eventCooldownHours = config.hidden_events.cooldown_hours;
              const band = config.map.bands.find((b) => b.id === curTile?.bandId) || config.map.bands[0];
              if (!triggerEventPopup(band.id)) {
                sq.inventory.crystals[band.crystal_tier] = (sq.inventory.crystals[band.crystal_tier] || 0) + 2;
                world.logs.unshift(`[流動奇遇] ${sq.name} 在行軍途中偶遇散逸界門結晶（${band.crystal_tier} ×2）`);
              }
            }
          }
        }
      }
    }
  }

  return world;
}

/**
 * Anti-farming cooldown & diplomacy revenge link when an NPC guild is defeated/robbed in the overworld:
 * - Forces 10–15 days town recovery (`restCooldownHours = 240..360`)
 * - If robbed, steals 30%–50% of carried crystals and drops diplomacy by -30 (feeds Case 5 hostile poaching)
 */
export function markNpcGuildDefeatedInOverworld(world, squad, npcGuild, robbed = false, rng = Math.random, campfireBetrayal = false) {
  if (!npcGuild) return null;
  const restDays = 10 + Math.floor(rng() * 6); // 10..15 days
  npcGuild.restCooldownHours = restDays * 24;
  npcGuild.state = 'resting_town';
  npcGuild.hpPct = 100;
  npcGuild.battlePartnerId = null;
  if (squad?.jammedRestKey) {
    squad.jammedRestKey = null;
    squad.jammedRestHours = 0;
  }

  let looted = 0;
  if (robbed) {
    const minR = campfireBetrayal ? 0.40 : 0.30;
    const maxR = 0.50;
    const ratio = minR + rng() * (maxR - minR);
    looted = Math.max(0, Math.round(Number(npcGuild.carriedCrystals || 0) * ratio));
    npcGuild.carriedCrystals = Math.max(0, Number(npcGuild.carriedCrystals || 0) - looted);
    if (!campfireBetrayal) {
      syncParentGuildDiplomacy(world, npcGuild, Number(npcGuild.relation || 0) - 30, true);
    }
    if (squad?.inventory?.crystals) {
      squad.inventory.crystals.T1 = (squad.inventory.crystals.T1 || 0) + looted;
    }
    world?.logs?.unshift(`[劫掠結仇] 擊潰【${npcGuild.name}】並奪得 ${looted} 顆結晶（目前好感 ${npcGuild.relation}，對方回城休整 ${restDays} 天，日後見面背叛率大增且將伺機策反我方邊緣人）！`);
  } else {
    world?.logs?.unshift(`[敵會敗退] 【${npcGuild.name}】敗退回城休整 ${restDays} 天。`);
  }
  return { restDays, looted, relation: npcGuild.relation };
}
