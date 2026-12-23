import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createInitialGuildState,
  applyRankPoints,
  promoteGuildRank,
  tickPaydayAndUpkeep,
  canUseEmergencyFreeRecruit,
  getMaxRecruitGradeForRank,
  calcPrRecruitOdds,
  applyNpcGuildDiplomacy,
  tickNpcGuildDiplomacyDecay,
  calcFriendlyGuildGiftMat,
  evalTeamCommission,
} from '../web/js/guild_sim_engine.js';
import { calcBlacksmithBonus } from '../web/js/forge_engine.js';
import { PERSONALITIES } from '../web/js/formulas.js';

import {
  allocateSquadCarryWeights,
  settleExpeditionReturnToInfirmary,
  buildOverworldCombatSnapshot,
  generateOverworldState,
} from '../web/js/overworld_engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const guildCfg = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'web', 'data', 'guild_sim_config.json'), 'utf8')
);
const owCfg = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'web', 'data', 'overworld_config.json'), 'utf8')
);

// 1. Proposal 29 Block 4: Manual promotion cap at 100 + 50% first-cycle upkeep discount
{
  const gs = createInitialGuildState(guildCfg);
  const r1 = applyRankPoints(gs, 130, guildCfg);
  assert.equal(gs.rank, 1, 'Must NOT auto-promote before manual promoteGuildRank()');
  assert.equal(gs.rank_points, 100, 'Rank points must cap at 100');
  assert.equal(r1.readyToPromote, true);

  const prom = promoteGuildRank(gs, guildCfg);
  assert.equal(prom.ok, true);
  assert.equal(gs.rank, 2);
  assert.equal(gs.rank_points, 0);
  assert.equal(gs.first_cycle_upkeep_half, true);

  // First payday at Rank 2: normal upkeep = round(60 * 3.5) = 210 -> discounted 50% = 105
  gs.gate_materials = 1000;
  gs.day = 30;
  const pay1 = tickPaydayAndUpkeep(gs, guildCfg);
  assert.equal(pay1.upkeep, 105, 'First payday after promotion must have 50% upkeep discount');
  assert.equal(gs.first_cycle_upkeep_half, false);

  // Second payday at Rank 2: full upkeep = 210
  gs.day = 60;
  const pay2 = tickPaydayAndUpkeep(gs, guildCfg);
  assert.equal(pay2.upkeep, 210, 'Subsequent paydays must charge full upkeep');
}

// 2. Proposal 29 Blocks 1-3: Team commission, friendly gift cap, emergency recruit & Rank 1 grade cap
{
  assert.equal(getMaxRecruitGradeForRank(1, guildCfg), 'A');
  assert.equal(calcFriendlyGuildGiftMat(99999, 1, guildCfg), 15, 'Friendly gift must respect per-run zone cap');

  const gs = createInitialGuildState(guildCfg);
  gs.rank = 2; // refresh fee = 20 + 15 = 35
  gs.gate_materials = 30;
  const em = canUseEmergencyFreeRecruit(gs, guildCfg);
  assert.equal(em.allowed, true, 'Healthy < 5 and energy < dynamic refreshFee (35) must allow emergency recruit');
  gs.gate_materials = 40;
  assert.equal(canUseEmergencyFreeRecruit(gs, guildCfg).allowed, false);

  // Team commission with under-threshold D-rank assistant cannot farm 1.40x XP on scratch
  const lead = { id: 'l1', baseStats: { STR: 20, AGI: 20, CON: 20, PER: 20, MAG: 20, CHA: 20 }, effStats: { STR: 20, CON: 20 } };
  const rookie = { id: 'r1', baseStats: { STR: 10, AGI: 10, CON: 10, PER: 10, MAG: 10, CHA: 10 }, effStats: { STR: 10, CON: 10 } };
  const res = evalTeamCommission([lead, rookie], 3, 2, ['STR', 'CON'], () => 0.1, guildCfg);
  assert.equal(res.outcome, 'minor_scratch');
  assert.equal(rookie.injured, true);
  assert.equal(rookie.injury_days, 1);
}

// 3. Reserve-first auto weight allocation keeps frontline 5 starters light
{
  const squadDef = {
    id: 'sq_1',
    name: '先鋒隊',
    members: Array.from({ length: 7 }, (_, i) => ({
      id: `m_${i + 1}`,
      name: `成員${i + 1}`,
      role: i < 5 ? 'main' : 'reserve',
      baseStats: { STR: 24, AGI: 24, CON: 24, PER: 24, MAG: 24, CHA: 24 },
      effStats: { STR: 24, AGI: 24, CON: 24, PER: 24, MAG: 24, CHA: 24 },
    })),
    inventory: { potions: 15, beacons: 2, tents: 2, crystals: { T1: 60 } }, // weight = 60+4+24+90 = 178
  };
  const world = generateOverworldState(42, owCfg, [squadDef]);
  const sq = world.squads[0];
  const alloc = allocateSquadCarryWeights(sq, owCfg, 'reserve_first');
  const reserves = alloc.perMember.filter((p) => p.role === 'reserve');
  const mains = alloc.perMember.filter((p) => p.role === 'main');
  assert.ok(reserves.every((r) => r.ratio >= 0.69), 'Reserves must absorb up to 70% first');
  assert.ok(mains.every((m) => m.ratio < 0.30 && m.tier.id === 'light'), 'Frontline 5 must remain light');

  const snap = buildOverworldCombatSnapshot(sq, owCfg);
  assert.ok(snap.filter((u) => u.role === 'main').every((u) => u.carryTier === 'light'));
}

// 4. Unified trauma -> infirmary injury_days scale on return + stamina tonic overdraft
{
  const squad = {
    state: 'moving',
    members: [
      { id: 'u1', name: '輕傷', trauma: 39, stamina: 80, strain: 0 },
      { id: 'u2', name: '中傷', trauma: 65, stamina: 80, strain: 10, tonic_overdraft_bottles: 2 },
      { id: 'u3', name: '重傷', trauma: 145, stamina: 50, strain: 5 },
    ],
  };
  const ret = settleExpeditionReturnToInfirmary(squad);
  assert.equal(ret[0].injury_days, 0);
  assert.equal(ret[1].injury_days, 2);
  assert.equal(squad.members[1].stamina, 0, 'Tonic overdraft must zero stamina on return');
  assert.equal(squad.members[1].strain, 22, '2 tonic bottles must add +12 strain on return');
  assert.equal(ret[2].injury_days, 5);
  assert.equal(squad.members[2].trauma, 0, 'Overworld trauma resets once transferred to infirmary');
}

// 5. PR Recruit Odds (85%/15%), Blacksmith Bonus, NPC Diplomacy Decay, and removal of 碰撞大師
{
  assert.equal(PERSONALITIES.some((p) => p.name === '碰撞大師'), false, '碰撞大師 must be removed');

  const prMax = { effStats: { CHA: 100, PER: 100 }, pr_prof: 20 };
  const r1Odds = calcPrRecruitOdds(1, prMax);
  assert.equal(r1Odds.S, 0, 'Rank 1 must strictly keep S=0% even with maxed PR officer');
  assert.equal(Math.round(r1Odds.D + r1Odds.C + r1Odds.B + r1Odds.A + r1Odds.S), 100);

  const r5Odds = calcPrRecruitOdds(5, prMax);
  assert.ok(r5Odds.S > 14, 'Max PR officer must shift odds into S tier at Rank 5');

  const bs = calcBlacksmithBonus({ effStats: { STR: 100, CON: 100 }, forge_prof: 20 });
  assert.equal(bs.costDiscountPct, 0.10);
  assert.equal(bs.tMinus2Reduction, 0.10);

  const npc = { relation: 10 };
  applyNpcGuildDiplomacy(npc, 'ambush_or_stalk');
  assert.equal(npc.relation, -20);
  tickNpcGuildDiplomacyDecay(npc);
  assert.equal(npc.relation, -17);
  npc.relation = -80;
  tickNpcGuildDiplomacyDecay(npc);
  assert.equal(npc.relation, -79, 'Deep grudge <= -75 only decays +1/week');
}

console.log('ALL Proposal 29 + Reserve-First Carry + Unified Trauma Return tests PASSED!');
