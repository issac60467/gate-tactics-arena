/**
 * Gate Tactics Arena — 10-Hour Active Guild Dispatch Engine (100% 0-Token)
 * 15 rounds × 40 minutes = 10 hours max.
 * Features:
 *   - Floor Cost-Cap Dual Gate (team naked sum <= C_team, hero <= C_F, 25-slot gear Tier sum <= T_cap)
 *   - Fixed 3x3 Doctrine Matrix (cooperate / ambush / guard) with ±190 CTB first strike
 *   - Full-HP 5v5 deterministic battles + 1-round rest skip on defeat + 20-cycle draw 20%保底
 *   - <5 KB deterministic replay packets per battle for instant 60fps local replay
 */
import { BattleSession } from './combat_engine.js';
import { buildHexMap, offsetToCube } from './hex_engine.js';
import {
  PERSONALITIES,
  STAT_KEYS,
  buildBehaviorPresetGambits,
  refreshHeroStats,
} from './formulas.js';
import { forgeEquipment, makeStarterEquipment } from './forge_engine.js';
import { sanitizeEquipmentAffixes } from './player_legality.js';

export const DISPATCH_MAX_ROUNDS = 15;
export const DISPATCH_ROUND_MS = 40 * 60 * 1000; // 40 minutes per round
export const DISPATCH_DURATION_MS = DISPATCH_MAX_ROUNDS * DISPATCH_ROUND_MS; // 10 hours

export const DISPATCH_FLOOR_RULES = {
  // 各層派遣的裸體上限對齊「下一層（F+1）」上限，避免玩家推下一層配點後立刻被鎖出當前層派遣
  1: { floor: 1, maxTeamNaked: 900, maxHeroNaked: 180, maxTeamGearTier: 25, maxItemTier: 2, winReward: 15, mapPool: ['map_campfire_rest', 'f1_05_thorn_labyrinth'] },
  2: { floor: 2, maxTeamNaked: 960, maxHeroNaked: 192, maxTeamGearTier: 50, maxItemTier: 3, winReward: 30, mapPool: ['map_campfire_rest', 'map_arena_twin_hills', 'map_arena_pillar_ruins'] },
  3: { floor: 3, maxTeamNaked: 1020, maxHeroNaked: 204, maxTeamGearTier: 55, maxItemTier: 4, winReward: 45, mapPool: ['map_campfire_rest', 'map_arena_shallow_bridges'] },
  4: { floor: 4, maxTeamNaked: 1060, maxHeroNaked: 212, maxTeamGearTier: 75, maxItemTier: 4, winReward: 60, mapPool: ['map_campfire_rest', 'map_arena_central_citadel'] },
};

export function getDispatchFloorRule(floor = 1) {
  return DISPATCH_FLOOR_RULES[floor] || DISPATCH_FLOOR_RULES[1];
}

export function getHeroNakedTotal(h) {
  if (!h) return 0;
  const base = h.baseStats || h.stats || {};
  const ev = h.evStats || {};
  return STAT_KEYS.reduce((s, k) => s + (Number(base[k]) || 0) + (Number(ev[k]) || 0), 0);
}

export function getHeroGearTierSum(h) {
  let sum = 0;
  let maxItem = 0;
  const eq = h?.equipment || {};
  for (const slot of ['weapon', 'armor', 'helmet', 'boots', 'accessory']) {
    const t = Number(eq[slot]?.tier || 0);
    sum += t;
    if (t > maxItem) maxItem = t;
  }
  return { sum, maxItem };
}

export function validateDispatchEligibility(heroes, floor = 1) {
  const rules = getDispatchFloorRule(floor);
  const errors = [];
  if (!Array.isArray(heroes) || heroes.length !== 5) {
    errors.push('必須選滿 5 名成員才能出發派遣');
    return { ok: false, teamNakedSum: 0, maxHeroNaked: 0, teamGearTier: 0, maxItemTier: 0, rules, errors };
  }
  let teamNakedSum = 0;
  let maxHeroNaked = 0;
  let teamGearTier = 0;
  let maxItemTier = 0;
  for (const h of heroes) {
    const ns = getHeroNakedTotal(h);
    teamNakedSum += ns;
    if (ns > maxHeroNaked) maxHeroNaked = ns;
    const gt = getHeroGearTierSum(h);
    teamGearTier += gt.sum;
    if (gt.maxItem > maxItemTier) maxItemTier = gt.maxItem;
  }
  if (teamNakedSum > rules.maxTeamNaked) {
    errors.push(`五人裸體總和 ${teamNakedSum} 超出第 ${floor} 層上限 ${rules.maxTeamNaked}`);
  }
  if (maxHeroNaked > rules.maxHeroNaked) {
    errors.push(`單人最高裸體 ${maxHeroNaked} 超出第 ${floor} 層上限 ${rules.maxHeroNaked}`);
  }
  if (teamGearTier > rules.maxTeamGearTier) {
    errors.push(`25 槽裝備 Tier 總和 ${teamGearTier} 超出第 ${floor} 層上限 ${rules.maxTeamGearTier}`);
  }
  if (maxItemTier > rules.maxItemTier) {
    errors.push(`單件裝備最高 T${maxItemTier} 超出第 ${floor} 層上限 T${rules.maxItemTier}`);
  }
  return { ok: errors.length === 0, teamNakedSum, maxHeroNaked, teamGearTier, maxItemTier, rules, errors };
}

/** Canonical 3x3 Doctrine Matrix (cooperate / ambush / guard) */
export function resolveDoctrineMatrix(myDoctrine = 'guard', oppDoctrine = 'guard') {
  const norm = d => (d === 'cooperate' || d === 'ambush' || d === 'guard') ? d : 'guard';
  const a = norm(myDoctrine);
  const b = norm(oppDoctrine);
  if (a === 'cooperate' && b === 'cooperate') {
    return { fight: false, rate: 0.60, outcome: 'peace', myCtbDelta: 0, oppCtbDelta: 0, label: '🤝 和平共享（不開戰｜+60% 材料）' };
  }
  if ((a === 'cooperate' && b === 'guard') || (a === 'guard' && b === 'cooperate')) {
    return { fight: false, rate: 0.40, outcome: 'peace', myCtbDelta: 0, oppCtbDelta: 0, label: '🤝 謹慎交易（不開戰｜+40% 材料）' };
  }
  if (a === 'guard' && b === 'guard') {
    return { fight: false, rate: 0.20, outcome: 'standoff', myCtbDelta: 0, oppCtbDelta: 0, label: '🛡️ 僵持散去（不開戰｜+20% 巡邏保底）' };
  }
  if (a === 'ambush' && b === 'cooperate') {
    return { fight: true, rate: 1.0, myCtbDelta: -190, oppCtbDelta: 0, label: '🗡️ 奇襲得手（我方 -190 CTB 先手）' };
  }
  if (a === 'cooperate' && b === 'ambush') {
    return { fight: true, rate: 1.0, myCtbDelta: 0, oppCtbDelta: -190, label: '⚠️ 遭敵奇襲（敵方 -190 CTB 先手）' };
  }
  if (a === 'ambush' && b === 'ambush') {
    return { fight: true, rate: 1.0, myCtbDelta: 0, oppCtbDelta: 0, label: '⚔️ 正面火拼（雙方 0 先手）' };
  }
  if (a === 'ambush' && b === 'guard') {
    return { fight: true, rate: 1.0, myCtbDelta: 0, oppCtbDelta: -190, label: '⚠️ 中伏反制（敵方 -190 CTB 先手）' };
  }
  // guard vs ambush
  return { fight: true, rate: 1.0, myCtbDelta: -190, oppCtbDelta: 0, label: '🛡️ 識破埋伏（我方 -190 CTB 先手）' };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function instantiateBlueprintSide(bp, faction, skillLibrary, rng) {
  const isLeft = faction === 'ally';
  const front = isLeft ? [[5, 6], [5, 5], [5, 7], [5, 4], [5, 8]] : [[9, 6], [9, 5], [9, 7], [9, 4], [9, 8]];
  const back = isLeft ? [[4, 6], [4, 5], [4, 7], [4, 4], [4, 8]] : [[10, 6], [10, 5], [10, 7], [10, 4], [10, 8]];
  let fi = 0;
  let bi = 0;
  const members = bp.members || [];
  return members.map((m, i) => {
    const wt = m.weaponType || 'greatsword';
    const ac = m.armorClass || 'leather';
    const bm = m.behaviorMode || 'vanguard';
    const isBack = wt === 'staff' || wt === 'bow' || bm === 'snipe' || bm === 'support';
    const [col, row] = isBack ? (back[bi++] || front[fi++]) : (front[fi++] || back[bi++]);
    const st = m.stats || m.baseStats || { STR: 25, AGI: 25, CON: 25, PER: 25, MAG: 25, CHA: 25 };
    let eq = m.equipment && Object.keys(m.equipment).length > 0 ? m.equipment : makeStarterEquipment(wt, ac);
    if (!m.equipment && (bp.gearTier >= 1 || bp.slotTiers)) {
      const slotTiers = bp.slotTiers || null;
      for (const sl of ['weapon', 'armor', 'helmet', 'boots', 'accessory']) {
        const t = slotTiers ? (slotTiers[sl] ?? 0) : (bp.gearTier || 1);
        if (t >= 1) {
          eq[sl] = forgeEquipment({
            slot: sl,
            tier: t,
            weaponType: sl === 'weapon' ? wt : undefined,
            subtypeId: sl === 'weapon' ? (m.subtypeId || null) : undefined,
            armorClass: (sl === 'armor' || sl === 'helmet' || sl === 'boots') ? ac : undefined,
          });
        }
      }
      sanitizeEquipmentAffixes(eq, st);
    }
    const skills = (m.skillIds || [])
      .map(id => skillLibrary.find(s => s.id === id))
      .filter(Boolean)
      .map(s => {
        const c = { ...s };
        if (wt === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
        return c;
      });
    const h = {
      id: `${faction}_${i}`,
      name: m.name || `${isLeft ? '我方' : '敵方'}${i + 1}`,
      faction,
      weaponType: wt,
      appearance: null,
      baseStats: { ...st },
      evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
      autoStatCap: Object.fromEntries(STAT_KEYS.map(k => [k, 100])),
      equipment: eq,
      personalities: (m.personalities || []).map(n => typeof n === 'string' ? PERSONALITIES.find(p => p.name === n) : n).filter(Boolean),
      keystones: [...(m.keystones || [])],
      skillBranches: m.skillBranches || {},
      behaviorMode: bm,
      idleAction: (wt === 'shield_sword' || wt === 'polearm') ? 'guard' : 'basic_attack',
      skills,
      gambits: Array.isArray(m.gambits) && m.gambits.length > 0 ? m.gambits : buildBehaviorPresetGambits(skills, bm),
    };
    refreshHeroStats(h, false);
    return {
      ...h,
      col,
      row,
      coord: offsetToCube(col, row),
      facing: isLeft ? 0 : 3,
      hp: h.derived.max_hp,
      maxHp: h.derived.max_hp,
      maxPoise: h.derived.max_poise,
      movePoints: h.derived.move_points,
      boss: false,
    };
  });
}

function pickDispatchOpponent(disp, ghostPool, rng) {
  const floor = disp.floor || 1;
  const mySum = (disp.blueprint?.members || []).reduce((s, m) => s + getHeroNakedTotal(m), 0) || 850;
  // Prefer cloud player ghosts within ±10% stat sum & matching floor
  const cloud = (ghostPool || []).filter(g => {
    if (!g.isCloud) return false;
    if (g.floor && g.floor !== floor) return false;
    const gSum = (g.members || []).reduce((s, m) => s + getHeroNakedTotal(m), 0);
    return Math.abs(gSum - mySum) / Math.max(1, mySum) <= 0.12;
  });
  if (cloud.length > 0 && rng() < 0.70) {
    return cloud[Math.floor(rng() * cloud.length)];
  }
  const npcFloor = (ghostPool || []).filter(g => !g.isCloud && (g.floor || 1) === floor);
  const pool = npcFloor.length > 0 ? npcFloor : (ghostPool || []);
  return pool.length > 0 ? pool[Math.floor(rng() * pool.length)] : null;
}

/**
 * Deterministically catch up all elapsed 40-min dispatch rounds (up to 15 rounds / 10 hours).
 * Mutates disp.timeline in place and returns { newlyResolved, totalRounds, done, totalEarned, unclaimedMat }.
 */
export function advanceDispatchTimeline(disp, { nowMs = Date.now(), ghostPool = [], mapById = {}, skillLibrary = [], forceRounds = null } = {}) {
  if (!disp || !disp.active) return { newlyResolved: 0, totalRounds: 0, done: true, totalEarned: 0, unclaimedMat: 0 };
  if (!Array.isArray(disp.timeline)) disp.timeline = [];
  if (!disp.baseSeed) disp.baseSeed = (disp.startedAt || Date.now()) >>> 0;

  const rules = getDispatchFloorRule(disp.floor || 1);
  const elapsedMs = Math.max(0, nowMs - (disp.startedAt || nowMs));
  const targetRounds = forceRounds !== null
    ? Math.max(disp.timeline.length, Math.min(DISPATCH_MAX_ROUNDS, forceRounds))
    : Math.min(DISPATCH_MAX_ROUNDS, Math.floor(elapsedMs / DISPATCH_ROUND_MS));

  let newlyResolved = 0;
  for (let k = disp.timeline.length; k < targetRounds; k++) {
    const prev = k > 0 ? disp.timeline[k - 1] : null;
    if (prev && prev.outcome === 'loss') {
      disp.timeline.push({
        round: k + 1,
        outcome: 'rest',
        reward: 0,
        oppName: '—',
        doctrineLabel: '🩹 上輪戰敗修整中（跳過 40 分鐘抽取，0 收益）',
        replayReport: null,
      });
      newlyResolved++;
      continue;
    }

    const roundSeed = (disp.baseSeed + (k + 1) * 7919) >>> 0;
    const rng = mulberry32(roundSeed);
    const opp = pickDispatchOpponent(disp, ghostPool, rng);
    if (!opp) break;

    const oppDoc = opp.doctrine === 'scout' ? (['cooperate', 'guard', 'ambush'][Math.floor(rng() * 3)]) : (opp.doctrine || 'guard');
    const matrix = resolveDoctrineMatrix(disp.doctrine || 'guard', oppDoc);
    const oppName = opp.isCloud ? `☁️ ${opp.guildName || '雲端冒險團'}` : `🤖 ${opp.name || opp.archetype || '陌生幽靈隊'}`;

    if (!matrix.fight) {
      const reward = Math.round(rules.winReward * matrix.rate);
      disp.timeline.push({
        round: k + 1,
        outcome: matrix.outcome,
        reward,
        oppName,
        oppDoctrine: oppDoc,
        doctrineLabel: matrix.label,
        replayReport: null,
      });
      newlyResolved++;
      continue;
    }

    // Run 100% Full-HP deterministic 5v5 battle
    const mapId = rules.mapPool[Math.floor(rng() * rules.mapPool.length)] || 'map_campfire_rest';
    const mapJson = mapById[mapId] || Object.values(mapById)[0];
    let outcome = 'draw';
    let reward = Math.round(rules.winReward * 0.20);
    let turns = 0;

    if (mapJson) {
      const left = instantiateBlueprintSide(disp.blueprint, 'ally', skillLibrary, rng);
      const right = instantiateBlueprintSide(opp, 'enemy', skillLibrary, rng);
      const sess = new BattleSession(buildHexMap(mapJson), [...left, ...right], {
        floor: disp.floor || 1,
        nodeType: 'arena',
        allySquadPolicy: disp.blueprint?.squadPolicy || 'balanced',
        allySquadTempo: disp.blueprint?.squadTempo || 'steady',
        enemySquadPolicy: opp.squadPolicy || opp.policy || 'balanced',
        enemySquadTempo: opp.squadTempo || opp.tempo || 'steady',
        seed: roundSeed,
      });
      if (matrix.myCtbDelta) {
        for (const u of sess.units) if (u.faction === 'ally') u.ctb = Math.max(0, u.ctb + matrix.myCtbDelta);
      }
      if (matrix.oppCtbDelta) {
        for (const u of sess.units) if (u.faction === 'enemy') u.ctb = Math.max(0, u.ctb + matrix.oppCtbDelta);
      }
      let safety = 0;
      while (!sess.winner && safety++ < 260) sess.stepTurn();
      turns = sess.turnCount || 0;
      if (sess.winner === 'ally') {
        outcome = 'win';
        reward = rules.winReward;
      } else if (sess.winner === 'enemy') {
        outcome = 'loss';
        reward = 0;
      } else {
        outcome = 'draw';
        reward = Math.round(rules.winReward * 0.20);
      }
    }

    disp.timeline.push({
      round: k + 1,
      outcome,
      reward,
      turns,
      oppName,
      oppDoctrine: oppDoc,
      doctrineLabel: matrix.label,
      replayReport: {
        report_id: `disp_${disp.id}_r${k + 1}`,
        floor: disp.floor || 1,
        map_id: mapId,
        seed: roundSeed,
        winner: outcome === 'win' ? 'defender' : (outcome === 'loss' ? 'challenger' : 'draw'),
        campfire_result: matrix.label,
        defender_blueprint: disp.blueprint,
        challenger_blueprint: {
          guildName: oppName,
          squadPolicy: opp.squadPolicy || opp.policy || 'balanced',
          squadTempo: opp.squadTempo || opp.tempo || 'steady',
          gearTier: opp.gearTier || disp.floor || 1,
          members: opp.members || [],
        },
        entry_state: { defender_hp: 100, challenger_hp: 100 },
        myCtbDelta: matrix.myCtbDelta,
        oppCtbDelta: matrix.oppCtbDelta,
      },
    });
    newlyResolved++;
  }

  const totalEarned = disp.timeline.reduce((s, r) => s + (r.reward || 0), 0);
  const claimedMat = disp.claimedMat || 0;
  const unclaimedMat = Math.max(0, totalEarned - claimedMat);
  const done = disp.timeline.length >= DISPATCH_MAX_ROUNDS;
  return { newlyResolved, totalRounds: disp.timeline.length, done, totalEarned, unclaimedMat };
}
