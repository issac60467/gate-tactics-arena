import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createInitialGuildState,
  calcWeeklySalary,
  calcMonsterThreatMult,
  calcExpeditionNodeReward,
  applyRankPoints,
  settleEvacOrWipe,
  calcSeverance,
  dismissMember,
  tickPaydayAndUpkeep,
  calcCommissionXp,
  calcCommissionMat,
  calcCatchupMult,
  calcMentorSynergy,
  tickHallTrainingDay,
  settleFieldMentoringXp,
  calcTraumaScore,
  traumaScoreToDays,
  applyPostBattleInjury,
  buildL4ToL2Snapshot,
  tickInfirmaryDay,
  getRelationship,
  applyRelationshipDelta,
  buildDailyPrBriefing,
  buildDailyChronicle,
  holdExternalParty,
  brewAlchemyPotion,
  buildCompact5NodeRiftRoute,
  rollDynamicGuildInsertion,
  getPrReconTier,
  advanceGuildDay,
  restInBedroomUntilNextNode,
  recordSimBoardSlot,
  togglePinSimBoardSlot,
  deleteSimBoardSlot,
  buildSimBoardMatchup,
} from '../web/js/guild_sim_engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cfgPath = path.resolve(__dirname, '../web/data/guild_sim_config.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));

// Deterministic PRNG (Mulberry32)
function makeRng(seed = 42) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 1. Startup state + 2 E-rank Founder Staff
{
  const state = createInitialGuildState(cfg, [
    { id: 'hero_1', name: '亞歷克斯', total_potential_cap: 240, baseStats: { STR: 35, AGI: 30, CON: 30, PER: 25, MAG: 20, CHA: 25 } },
  ]);
  assert.equal(state.gate_materials, 120);
  assert.equal(state.rank, 1);
  assert.equal(state.potions.length, 2);
  assert.equal(state.roster.length, 3);
  const butler = state.roster.find((m) => m.id === 'founder_butler');
  const medic = state.roster.find((m) => m.id === 'founder_medic');
  assert.equal(butler.grade, 'E');
  assert.equal(calcWeeklySalary(butler, cfg), 2);
  assert.equal(calcWeeklySalary(medic, cfg), 2);
  // Butler starting PR score: CHA(50) + PER(40) + gear(0) + pr_prof(5) = 95 => Tier 3
  const prTier = getPrReconTier(butler, false, cfg);
  assert.equal(prTier.eff_pr_score, 95);
  assert.equal(prTier.tier, 3);
  assert.equal(prTier.daily_commission_slots, 4);
}

// 2. Formula 1: Salary, Monster Threat Reward, Evac/Wipe, Severance, 7-Day Debt GAME OVER
{
  const m200 = { total_potential_cap: 200, baseStats: { STR: 34, AGI: 34, CON: 33, PER: 33, MAG: 33, CHA: 33 }, traits: [] };
  const m300 = { total_potential_cap: 300, baseStats: { STR: 50, AGI: 50, CON: 50, PER: 50, MAG: 50, CHA: 50 }, traits: [{ color: 'gold' }] };
  assert.equal(calcWeeklySalary(m200, cfg), 3);
  assert.equal(calcWeeklySalary(m300, cfg), Math.round(Math.round(3 * Math.pow(1.0265, 100)) * 1.25));

  // Threat mult ignores summons/reinforcements and clamps [0.85, 2.20]
  const threat = calcMonsterThreatMult([
    { statRoll: 0.10, mutationType: 'species_mutation', traitTier: 'chosen_one', isFrenzied: true },
    { statRoll: 0.50, isSummon: true }, // ignored
  ], cfg);
  assert.equal(threat, 2.20); // 1 + 0.10 + 0.35 + 0.30 + 0.50 = 2.25 => clamped 2.20

  const nodeRew = calcExpeditionNodeReward(1, 0, 4, [{ statRoll: 0, mutationType: 'normal' }], cfg);
  assert.equal(nodeRew.reward, 38); // 100 * 1.0 * 0.38 * 1.0

  // Wipe in Z2 deducts 35% rescue fee (allowing negative)
  const st = createInitialGuildState(cfg, [
    { id: 'h1', total_potential_cap: 250, merit: 10, equipped_gear: ['sword_t2'] },
    { id: 'h2', total_potential_cap: 250, merit: 0 },
  ]);
  st.gate_materials = 20;
  const wipe = settleEvacOrWipe(st, [st.roster[2]], [st.roster[3]], 100, 2, true, cfg);
  assert.equal(wipe.rescueFee, 88); // round(250 * 0.35)
  assert.equal(st.gate_materials, -68);
  assert.equal(st.debt_warning, true);

  // Dismiss with 0 merit is free; dismissing with gear returns gear to warehouse
  assert.equal(calcSeverance(st.roster[3], cfg), 0);
  const dis = dismissMember(st, 'h1', true, cfg);
  assert.equal(dis.ok, true);
  assert.ok(st.gear_warehouse.includes('sword_t2'));

  // 10 consecutive days in debt => GAME OVER
  const stDebt = createInitialGuildState(cfg, [{ id: 'h1', total_potential_cap: 250 }]);
  stDebt.gate_materials = -50;
  for (let d = 1; d <= 9; d++) {
    stDebt.day = d;
    tickPaydayAndUpkeep(stDebt, cfg);
    assert.equal(stDebt.game_over, false);
  }
  stDebt.day = 10;
  tickPaydayAndUpkeep(stDebt, cfg);
  assert.equal(stDebt.debt_days, 10);
  assert.equal(stDebt.game_over, true);
  assert.equal(stDebt.game_over_reason, 'bankruptcy_10_days');
}

// 3. Formula 2: Commission XP, Catchup, Dual-Track Mentoring
{
  const xpOver = calcCommissionXp(2, 170, 2, 1.0, cfg); // delta = 190 - 170 = +20 => 1.40x
  assert.equal(xpOver, Math.round(26 * 2.15 * 1.40));
  assert.equal(calcCommissionMat(2, 2, 1.0, cfg), Math.round(22 * 2.15));
  assert.equal(calcCatchupMult(260, 180, cfg), 2.5); // gap 80 >= 70

  const st = createInitialGuildState(cfg, [
    { id: 'mentor', total_potential_cap: 300, weaponType: 'sword', baseStats: { STR: 60, AGI: 40, CON: 40, PER: 35, MAG: 30, CHA: 35 } }, // sum 240
    { id: 'rookie', total_potential_cap: 260, weaponType: 'sword', baseStats: { STR: 35, AGI: 25, CON: 25, PER: 25, MAG: 20, CHA: 20 } }, // sum 150
  ]);
  applyRelationshipDelta(st, 'mentor', 'rookie', { cap: 20, friendship: 30 }, cfg); // friendship = 40 => +10%
  const syn = calcMentorSynergy(st.roster[2], st.roster[3], getRelationship(st, 'mentor', 'rookie', cfg), cfg);
  assert.equal(syn, 1.3); // 1 + 0.15(top stat) + 0.05(weapon) + 0.10(rel 40)

  const hall = tickHallTrainingDay(st, 'mentor', ['rookie'], 240, cfg);
  assert.equal(hall.ok, true);
  assert.ok(hall.results[0].xpGain > 100);
  assert.ok(st.roster[3].free_stat_points >= 1);

  const field = settleFieldMentoringXp(st, [st.roster[2], st.roster[3]], 100, 220, 240, false, cfg);
  assert.equal(field[1].mentorId, 'mentor');
  assert.ok(field[1].xpGain > 100);
}

// 4. Formula 3: L4 Injury (【負傷】), L4->L2 Firewall, Infirmary & One-time Shorten Guard
{
  const st = createInitialGuildState(cfg, [
    { id: 'tank', total_potential_cap: 250, baseStats: { STR: 30, AGI: 20, CON: 40, PER: 20, MAG: 20, CHA: 20 } },
  ]);
  const tank = st.roster[2];
  const score = calcTraumaScore({ endHpPct: 10, koCount: 1, forcedDeploy: false, isWipe: false, effCon: 40 }, cfg);
  // round(90*0.5) + 50 - floor(40*0.15) = 45 + 50 - 6 = 89 => 2 days
  assert.equal(score, 89);
  assert.equal(traumaScoreToDays(score, cfg), 2);

  applyPostBattleInjury(tank, { endHpPct: 0, koCount: 2, isWipe: true }, cfg);
  assert.equal(tank.injured, true);
  assert.equal(tank.injury_days, 5); // capped at 5

  // Strict L4->L2 firewall check
  const snapRaw = buildL4ToL2Snapshot(tank, null, cfg);
  assert.equal(snapRaw.effective_stat_mult, 0.75);
  assert.deepEqual(snapRaw.initial_statuses, []);
  assert.equal(snapRaw.naked_stats_untouched, true);
  assert.equal(tank.baseStats.CON, 40);

  const snapPain = buildL4ToL2Snapshot(tank, 3, cfg);
  assert.equal(snapPain.effective_stat_mult, 0.92);

  // Infirmary tick with founder_medic (CHA 44 + CON 42 + medic_prof 5 = 91 => Tier >=80 => -1 day once, -15% fee)
  const inf1 = tickInfirmaryDay(st, cfg);
  assert.equal(inf1.patientsCount, 1);
  assert.equal(tank.medic_shortened, true);
  assert.equal(tank.injury_days, 3); // 5 - 1(medic once) - 1(day tick) = 3
  assert.equal(st.roster.find((m) => m.id === 'founder_medic').medic_prof, 6);

  // Day 2: medic_shortened already true, only -1 day tick
  tickInfirmaryDay(st, cfg);
  assert.equal(tank.injury_days, 2);
}

// 5. Formula 4: PR Briefing P0 Separation, Chronicle Throttle, Party 5-Day Cooldown
{
  const st = createInitialGuildState(cfg, [{ id: 'h1', total_potential_cap: 250, strain: 85 }]);
  const prBrief = buildDailyPrBriefing(st, [{ code: 'TEST_P0', text: '緊急測試紅燈' }], cfg);
  assert.equal(prBrief.is_manned, true);
  assert.equal(prBrief.presenter, '老管家・阿福');
  assert.ok(prBrief.alerts.some((a) => a.code === 'YELLOW_CARD_WARNING'));
  assert.ok(prBrief.alerts.some((a) => a.code === 'TEST_P0'));

  const chron = buildDailyChronicle(
    [{ priority: 'P0', text: 'should be filtered' }, { priority: 'P1', text: 'p1_a' }],
    [{ priority: 'P2', text: 'p2_a' }, { priority: 'P2', text: 'p2_b' }],
    [{ priority: 'P3', text: 'p3_a' }, { priority: 'P3', text: 'p3_b' }, { priority: 'P3', text: 'p3_c' }],
    cfg
  );
  assert.equal(chron.length, 5);
  assert.ok(chron.every((e) => e.priority !== 'P0'));

  const p1 = holdExternalParty(st, cfg);
  assert.equal(p1.ok, true);
  assert.equal(st.party_cooldown_left, 12);
  const p2 = holdExternalParty(st, cfg);
  assert.equal(p2.ok, false);
  assert.equal(p2.reason, 'cooldown');
}

// 6. Formula 5: Alchemy Hard Gates & Discrete Tiers, Compact 5-Node Rift, Dynamic Guild Insertion
{
  const st = createInitialGuildState(cfg, [
    { id: 'alch', role: 'alchemy', total_potential_cap: 250, alchemy_prof: 20, baseStats: { STR: 15, AGI: 20, CON: 40, PER: 30, MAG: 55, CHA: 30 } },
  ]);
  const alch = st.roster[2];
  // Hard gate: Rank 1 cannot brew T2 even with MAG 55 and alchemy_prof 20
  const blocked = brewAlchemyPotion(st, alch, 'potion_heal', 2, makeRng(1), cfg);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'hard_gate_not_met');

  // T1: MAG 55 - 20 = 35 >= 30 => double output (2 bottles/day), prof capped at 20
  const okBrew = brewAlchemyPotion(st, alch, 'potion_heal', 1, makeRng(7), cfg);
  assert.equal(okBrew.ok, true);
  assert.equal(okBrew.bottlesToBrew, 2);
  assert.equal(okBrew.totalCost, 16);
  assert.equal(okBrew.pDown, 0); // eff_over_mag = 35 + 20 = 55 => 0% downgrade
  assert.equal(alch.alchemy_prof, 20);

  // Compact 5-Node Rift Route
  const route = buildCompact5NodeRiftRoute(1, 0, cfg);
  assert.equal(route.campfire_removed, true);
  assert.equal(route.nodes.length, 5);
  assert.equal(route.bench_hp_regen_per_win, 0.10);

  // Dynamic Guild Insertion (deterministic trigger with rng returning 0.01)
  const insFriendly = rollDynamicGuildInsertion(95, 'friendly', 'fight', () => 0.01, cfg);
  assert.equal(insFriendly.triggered, true);
  assert.equal(insFriendly.outcome, 'friendly_aid');

  const insAmbush = rollDynamicGuildInsertion(0, 'hostile', 'fight', () => 0.05, cfg);
  assert.equal(insAmbush.triggered, true);
  assert.equal(insAmbush.outcome, 'guild_battle');
  assert.equal(insAmbush.ambush_ctb, -190);
  assert.equal(insAmbush.pve_surge_disabled, true);
}

// 7. Full 30-Day Guild Lifecycle Smoke Test (0 NaN, stable economy)
{
  const rng = makeRng(2026);
  const st = createInitialGuildState(cfg, [
    { id: 'v1', name: '戰士甲', total_potential_cap: 230, baseStats: { STR: 35, AGI: 25, CON: 35, PER: 25, MAG: 15, CHA: 25 } },
    { id: 'v2', name: '遊俠乙', total_potential_cap: 240, baseStats: { STR: 25, AGI: 40, CON: 25, PER: 35, MAG: 15, CHA: 25 } },
    { id: 'v3', name: '法師丙', role: 'alchemy', total_potential_cap: 245, baseStats: { STR: 15, AGI: 25, CON: 25, PER: 30, MAG: 40, CHA: 30 } },
  ]);

  for (let d = 1; d <= 30; d++) {
    // Simulate daily expedition income so guild stays solvent
    st.gate_materials += 25;
    const res = advanceGuildDay(
      st,
      {
        alchemy: d % 3 === 0 ? { alchemistId: 'v3', recipeId: 'potion_heal', targetTier: 1 } : null,
      },
      rng,
      cfg
    );
    assert.equal(res.ok, true);
    assert.ok(!Number.isNaN(st.gate_materials));
    assert.ok(res.chronicle.length <= 5);
    if (st.day === 30) {
      assert.equal(st.roster.find((m) => m.id === 'founder_butler').pr_prof, 20); // capped at 20 on Day 30
    }
  }
  assert.equal(st.day, 31);
  assert.equal(st.game_over, false);
  // On Day 31 (after 30-day starter tenure), both founder staff peacefully retire
  assert.equal(st.roster.filter((m) => m.founder_staff).length, 0);
  assert.equal(st.founder_handover_log.length, 2);
}

// 8. Bedroom Rest Auto-Advance + 10-Slot Simulation Board + 3-Part Causal Chronicle
{
  const rng = makeRng(99);
  const st = createInitialGuildState(cfg, [
    { id: 'hero_a', name: '戰士甲', total_potential_cap: 240, injured: true, injury_days: 3, baseStats: { STR: 40, AGI: 25, CON: 35, PER: 20, MAG: 15, CHA: 20 } },
    { id: 'hero_b', name: '法師乙', total_potential_cap: 240, baseStats: { STR: 15, AGI: 25, CON: 25, PER: 30, MAG: 45, CHA: 30 } },
  ]);

  // Bedroom rest stops as soon as hero_a recovers (founder_medic reduces 3 -> 2 on day 2, recovers on day 3)
  const rest1 = restInBedroomUntilNextNode(st, { maxDays: 10 }, rng, cfg);
  assert.equal(rest1.ok, true);
  assert.equal(rest1.stop_reason, 'patient_recovered');
  assert.equal(rest1.days_slept, 2);
  assert.equal(st.roster.find((m) => m.id === 'hero_a').injured, false);

  // Bedroom rest wakes immediately on P0 red alert (yellow card stays >= 80 even after idle relief)
  st.roster.find((m) => m.id === 'hero_b').strain = 92;
  const rest2 = restInBedroomUntilNextNode(st, { maxDays: 10 }, rng, cfg);
  assert.equal(rest2.stop_reason, 'p0_pr_alert');
  assert.equal(rest2.days_slept, 1);

  // 10-slot Simulation Board: fill 10 slots, pin slot 1, add slot 11 -> overwrites slot 2 (oldest unpinned)
  for (let i = 1; i <= 10; i++) {
    const r = recordSimBoardSlot(st, {
      id: `slot_${i}`,
      label: `測試對手 #${i}`,
      source_type: i % 2 === 0 ? 'npc_guild' : 'rift_monsters',
      terrain_id: `map_${i}`,
      enemies: [{ id: `mob_${i}`, hp: 100 }],
    }, cfg);
    assert.equal(r.ok, true);
  }
  assert.equal(st.sim_board_slots.length, 10);
  togglePinSimBoardSlot(st, 'slot_1');
  const r11 = recordSimBoardSlot(st, {
    id: 'slot_11',
    label: '好友公會藍圖',
    source_type: 'friend_blueprint',
    terrain_id: 'arena',
    enemies: [{ id: 'friend_1', hp: 150 }],
  }, cfg);
  assert.equal(r11.ok, true);
  assert.equal(st.sim_board_slots.length, 10);
  assert.ok(st.sim_board_slots.some((s) => s.id === 'slot_1')); // pinned kept
  assert.ok(!st.sim_board_slots.some((s) => s.id === 'slot_2')); // oldest unpinned evicted

  // Sandbox ignores injury & role locks (injured hero_a enters simulation 100% healthy)
  st.roster.find((m) => m.id === 'hero_a').injured = true;
  st.roster.find((m) => m.id === 'hero_a').injury_days = 4;
  const sim = buildSimBoardMatchup(st, 'slot_11', ['hero_a', 'hero_b'], cfg);
  assert.equal(sim.ok, true);
  assert.equal(sim.is_simulation, true);
  assert.equal(sim.consumes_day, false);
  assert.equal(sim.applies_injury, false);
  assert.equal(sim.allies[0].injured, false);
  assert.equal(sim.allies[0].effective_stat_mult, 1.0);
  // Real guild member remains injured (never mutated)
  assert.equal(st.roster.find((m) => m.id === 'hero_a').injured, true);

  const del = deleteSimBoardSlot(st, 'slot_11');
  assert.equal(del.ok, true);
  assert.equal(st.sim_board_slots.length, 9);
}

console.log('ALL FORMULAS 1-5 + BEDROOM REST + 10-SLOT SIM BOARD + 30-DAY GUILD SIM TESTS PASS!');
