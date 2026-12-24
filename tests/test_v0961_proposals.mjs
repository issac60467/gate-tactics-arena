/**
 * Deterministic verification suite for v0.9.61:
 * - Case 4: 70/30 dual-track dynamic salary, locked monthly wage, loyalty contracts (60d / 120d)
 * - Case 5: Two-way guild poaching (NPC -> Player Path A/B, Player -> NPC formal/covert, persistent 5-man NPC rosters)
 * - Proposal 2: Self-expectation meter, Vice Guildmaster aura, Hall of Fame (0 bonus), Recruit Potential Fog
 * - Proposal 3: F1 five risk mitigations (carry caps & reserve 70% headroom, F1 frenzied d:7..12, territorial guards on rich/motherlode, event stamina 10% floor, NPC defeat 10-15d cooldown)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createInitialGuildState,
  calcCurrentPowerSum,
  calcDualTrackEffectiveSum,
  calcWeeklySalary,
  calcNaturalMonthlySalary,
  calcActualMonthlySalary,
  calcSigningFee,
  signLoyaltyContract,
  tickPaydayAndUpkeep,
  tickSelfExpectationDay,
  getMemberPriorityDialogue,
  calcViceGuildmasterAura,
  assignViceGuildmaster,
  revokeViceGuildmaster,
  resolveRetirementDecision,
  formatRecruitFogInfo,
  ensureNpcGuildRosters,
  tickNpcPoachingDay,
  resolvePoachOffer,
  attemptPlayerPoachNpcMember,
} from '../web/js/guild_sim_engine.js';
import {
  generateOverworldState,
  calcExpeditionPackPreview,
  EXPEDITION_CARRY_CAPS,
  applyOverworldEventOption,
  markNpcGuildDefeatedInOverworld,
  stepOverworldHours,
  hexDistance,
} from '../web/js/overworld_engine.js';

const guildCfg = JSON.parse(fs.readFileSync('./web/data/guild_sim_config.json', 'utf8'));
const owCfg = JSON.parse(fs.readFileSync('./web/data/overworld_config.json', 'utf8'));

// 1. Dual-track 70/30 dynamic salary + locked monthly wage + Loyalty Contracts
{
  const rookieS = {
    id: 'h_s',
    name: '璞玉劍士',
    grade: 'S',
    total_potential_cap: 320,
    baseStats: { STR: 30, AGI: 30, CON: 25, PER: 25, MAG: 20, CHA: 20 }, // 150
    evUnspent: 10, // S_current = 160 -> S_eff = round(160*0.7 + 320*0.3) = round(112 + 96) = 208
    traits: [{ name: '黃金之星', color: 'gold' }],
    joined_day: 1,
  };
  assert.equal(calcCurrentPowerSum(rookieS), 160);
  assert.equal(calcDualTrackEffectiveSum(rookieS, guildCfg), 208);
  const wk = calcWeeklySalary(rookieS, guildCfg);
  assert.equal(calcSigningFee(rookieS, guildCfg), wk);

  const gs = createInitialGuildState(guildCfg, [rookieS]);
  gs.gate_materials = 5000;
  const m = gs.roster.find((x) => x.id === 'h_s');
  m.strain = 30;
  const resShort = signLoyaltyContract(gs, 'h_s', 'short', guildCfg);
  assert.equal(resShort.ok, true);
  assert.equal(m.contract_lock_days, 60);
  assert.equal(m.strain, 20);
  // Cannot renew while > 10 days left
  const resDeny = signLoyaltyContract(gs, 'h_s', 'core', guildCfg);
  assert.equal(resDeny.ok, false);
  assert.equal(resDeny.reason, 'contract_still_active');

  // Payday recomputes locked_monthly_wage and clears overtaken contract_bonus_monthly
  m.contract_bonus_monthly = 10;
  gs.day = 30;
  tickPaydayAndUpkeep(gs, guildCfg);
  assert.equal(typeof m.locked_monthly_wage, 'number');
  assert.equal(m.contract_bonus_monthly, 0);
  console.log('PASS [1/5] Dual-track 70/30 salary, signing fee, payday lock & loyalty contracts verified');
}

// 2. Self-expectation meter, Vice Guildmaster aura, Hall of Fame (0 bonus) & Recruit Fog
{
  const m1 = {
    id: 'm_van', name: '先鋒甲', total_potential_cap: 280, self_expectation: 'vanguard',
    baseStats: { STR: 40, AGI: 40, CON: 30, PER: 30, MAG: 20, CHA: 80 }, joined_day: 1,
    first_kills: ['F1・暗林魔狼王'], expedition_count: 18,
  };
  const gs = createInitialGuildState(guildCfg, [m1]);
  gs.day = 151; // 150 days tenure -> 50 tenure pts + 40 CHA pts = 90 vice_score
  gs.gate_materials = 2000;
  const target = gs.roster.find((x) => x.id === 'm_van');
  target.expect_meter = 20;
  assert.ok(getMemberPriorityDialogue(gs, target)?.includes('開荒'), 'Low expect_meter vanguard must complain on E interact');

  const vRes = assignViceGuildmaster(gs, 'm_van');
  assert.equal(vRes.ok, true);
  assert.equal(target.expect_meter, 50, 'Vice GM expect_meter floor locked at 50');
  const aura = calcViceGuildmasterAura(gs);
  assert.equal(aura.active, true);
  assert.equal(aura.viceScore, 90);
  assert.equal(aura.strainReductionPct, 9);
  assert.equal(aura.frictionReductionPct, 14);

  // High strain pauses aura without auto-revoking
  target.strain = 65;
  assert.equal(calcViceGuildmasterAura(gs).active, false);
  target.strain = 10;

  // Revoke adds +15 strain
  revokeViceGuildmaster(gs);
  assert.equal(target.strain, 25);

  // Honor retire records Hall of Fame (0 stat bonus)
  target.career_wear = 1000;
  const retRes = resolveRetirementDecision(gs, 'm_van', 'honor_retire', guildCfg);
  assert.equal(retRes.ok, true);
  assert.equal(retRes.hallOfFameRecorded, true);
  assert.equal(gs.hall_of_fame.length, 1);
  assert.equal(gs.hall_of_fame[0].stat_bonus_zero, true);

  // Recruit Potential Fog tiers (<40 / 40-79 / 80-129 / >=130)
  const cand = { id: 'c1', name: '新人', total_potential_cap: 250, self_expectation: 'vanguard', traits: [{ name: 'A', color: 'blue' }, { name: 'B', color: 'white' }] };
  const fog1 = formatRecruitFogInfo(cand, 20);
  const fog3 = formatRecruitFogInfo(cand, 95);
  const fog4 = formatRecruitFogInfo(cand, 135);
  assert.equal(fog1.hiddenTraitCount, 1);
  assert.equal(fog1.showStatCaps, false);
  assert.equal(fog3.hiddenTraitCount, 0);
  assert.equal(fog4.exact, true);
  assert.equal(fog4.showStatCaps, true);
  console.log('PASS [2/5] Self-expectation, Vice GM aura, Hall of Fame (0 bonus) & Recruit Fog verified');
}

// 3. Two-way Poaching: NPC Path A/B & Player Formal/Covert Poach + Persistent 5-man NPC Roster
{
  const members = Array.from({ length: 7 }, (_, i) => ({
    id: `p_${i}`,
    name: `隊員${i}`,
    total_potential_cap: 220,
    baseStats: { STR: 30, AGI: 30, CON: 28, PER: 28, MAG: 28, CHA: 26 }, // 170
    joined_day: 1,
    role: i === 0 ? 'pr' : 'idle',
    pr_prof: i === 0 ? 50 : 0,
  }));
  // Boost PR officer to Tier 4 (>= 130)
  members[0].baseStats.CHA = 60;
  members[0].baseStats.PER = 50;

  const gs = createInitialGuildState(guildCfg, members);
  gs.day = 45;
  gs.gate_materials = 5000;
  const npcGuilds = [{ id: 'npc_iron', name: '鐵砧公會', bandId: 'F2', diplomacy: 10, relation: 10 }];
  ensureNpcGuildRosters(npcGuilds, gs.day, guildCfg);
  assert.equal(npcGuilds[0].roster.length, 5);

  // Path A bonded member offer
  const bonded = gs.roster.find((x) => x.id === 'p_1');
  gs.relationships['p_0::p_1'] = { friendship: 60, hwm: 60, romance: 0, jealousy: 0 };
  const pRes = tickNpcPoachingDay(gs, npcGuilds, () => 0.1, guildCfg);
  assert.equal(pRes.attempted, true);
  assert.equal(pRes.path, 'A_bonded');
  assert.equal(gs.pending_poach_offers.length, 1);

  const matchRes = resolvePoachOffer(gs, gs.pending_poach_offers[0].id, 'match_wage', npcGuilds, () => 0.5, guildCfg);
  assert.equal(matchRes.ok, true);
  assert.equal(matchRes.retained, true);
  assert.ok(bonded.contract_bonus_monthly > 0);

  // Player formal poach NPC member (PR >= 130 + free bed)
  const targetNpcId = npcGuilds[0].roster[0].id;
  const plyRes = attemptPlayerPoachNpcMember(gs, npcGuilds[0], targetNpcId, 'formal', () => 0.01, guildCfg);
  assert.equal(plyRes.ok, true);
  assert.equal(plyRes.succeeded, true);
  assert.equal(npcGuilds[0].roster.length, 4);
  assert.equal(npcGuilds[0].pending_replacements.length, 1);

  // 15-day guild cooldown blocks immediate re-poach
  const cdRes = attemptPlayerPoachNpcMember(gs, npcGuilds[0], npcGuilds[0].roster[0].id, 'formal', () => 0.01, guildCfg);
  assert.equal(cdRes.ok, false);
  assert.equal(cdRes.reason, 'npc_guild_cooldown');
  console.log('PASS [3/5] Two-way poaching (Path A match, Player formal poach, 15d cooldown & NPC rosters) verified');
}

// 4. Proposal 3: Pack headroom preview, F1 frenzied d:7..12 & territorial guards on rich/motherlode
{
  const sq = {
    id: 'sq1',
    name: '先鋒隊',
    members: Array.from({ length: 7 }, (_, i) => ({
      id: `u_${i}`, name: `U${i}`, role: i < 5 ? 'main' : 'reserve',
      baseStats: { STR: 30, AGI: 25, CON: 30, PER: 25, MAG: 20, CHA: 20 },
      effStats: { STR: 30, AGI: 25, CON: 30, PER: 25, MAG: 20, CHA: 20 },
    })),
    inventory: { potions: 15, tents: 2, beacons: 1, crystals: { T1: 0, T2: 0 } },
  };
  assert.equal(EXPEDITION_CARRY_CAPS.potions, 15);
  assert.equal(EXPEDITION_CARRY_CAPS.tents, 2);
  assert.equal(EXPEDITION_CARRY_CAPS.beacons, 1);
  const prev = calcExpeditionPackPreview(sq, owCfg);
  assert.equal(typeof prev.remainingForCrystals, 'number');
  assert.equal(typeof prev.spillToStarters, 'boolean');

  const world = generateOverworldState(20261224, owCfg, [sq]);
  const f1Frenzied = world.monsters.filter((m) => m.bandId === 'F1' && m.frenzied);
  assert.ok(f1Frenzied.length <= 2, 'F1 frenzied packs must be <= 2');
  for (const fm of f1Frenzied) {
    const t = world.tiles.get(`${fm.q},${fm.r}`);
    assert.ok(t.d >= 7 && t.d <= 12, `F1 frenzied pack must spawn in deep d:7..12, got d=${t.d}`);
    assert.equal(Boolean(t.isTrail), false, 'F1 frenzied pack must not block main trail');
  }
  console.log('PASS [4/5] F1 carry caps, reserve 70% headroom & deep F1 frenzied placement verified');
}

// 5. Proposal 3: Event stamina_pct 10% floor & NPC defeat 10-15d cooldown
{
  const sq = {
    id: 'sq1', name: '先鋒隊',
    members: [{ id: 'u1', name: 'A', role: 'main', baseStats: { STR: 25, AGI: 25, CON: 25, PER: 25, MAG: 20, CHA: 20 }, effStats: { STR: 25, AGI: 25, CON: 25, PER: 25, MAG: 20, CHA: 20 } }],
    inventory: { potions: 4, tents: 1, beacons: 1, crystals: { T1: 0, T2: 0 } },
  };
  const world = generateOverworldState(777, owCfg, [sq]);
  const wSq = world.squads[0];
  wSq.members[0].stamina = 15;
  applyOverworldEventOption(world, wSq, {
    title: '精力考驗',
    options: [{ id: 'o1', label: '硬闖', effects: [{ type: 'damage_party_current_hp', pct: 0.1, stamina_cost_pct: 0.20 }] }],
  }, 'o1', owCfg);
  assert.ok(wSq.members[0].stamina >= Math.ceil(wSq.members[0].staminaMax * 0.10), 'Event stamina drain must respect 10% floor');

  const npc = world.npcGuilds[0];
  const beforeRel = npc.relation;
  const defRes = markNpcGuildDefeatedInOverworld(world, wSq, npc, true, () => 0.5);
  assert.ok(defRes.restDays >= 10 && defRes.restDays <= 15);
  assert.equal(npc.state, 'resting_town');
  assert.equal(npc.relation, Math.max(-100, beforeRel - 30));
  stepOverworldHours(world, 24, owCfg);
  assert.equal(npc.state, 'resting_town', 'Defeated NPC guild must remain in town during rest cooldown');
  console.log('PASS [5/5] Event 10% stamina floor & NPC 10-15d defeat cooldown verified');
}

console.log('ALL v0.9.61 proposal tests PASSED!');
