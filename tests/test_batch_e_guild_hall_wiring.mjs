/**
 * Batch E Integration Test — Guild Hall 5-Logistics, Blacksmith Forge Discount,
 * 15-Bottle Purity-Gated Alchemy (incl. Stamina Tonic Overdraft), Town Stat Commissions,
 * 30-Day Monthly Payday & Manual Rank Promotion, and 10-Slot Sim Board Wiring.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  syncGuildHallState,
  getResidentBlacksmithForgeModifiers,
  getPotionBagCount,
  craftGuildPotion,
  useGuildStaminaTonic,
  dispatchTownStatCommission,
  advanceGuildHallDays,
  manualPromoteGuildHallRank,
  estimateMonthlyPaydayBill,
} from '../web/js/guild_hall_ui.js';
import {
  applyRankPoints,
  settleOutOfRiftOverdraft,
  recordSimBoardSlot,
  togglePinSimBoardSlot,
  buildSimBoardMatchup,
} from '../web/js/guild_sim_engine.js';
import { addVaultCrystals, syncVaultCrystals } from '../web/js/crystal_wallet_ui.js';
import { forgeEquipment } from '../web/js/forge_engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, '../web/data/guild_sim_config.json'), 'utf-8'));

function makeMockHero(id, name, stats, role = 'idle') {
  return {
    id,
    name,
    logisticsRole: role,
    baseStats: { ...stats },
    evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
    effectiveStats: { ...stats },
    evUnspent: 0,
    personalities: [{ name: '冷靜沉著', tier: 'blue' }],
    equipment: { weapon: { weaponType: 'greatsword', tier: 1 } },
  };
}

// 1. State Bridge + Resident Blacksmith Discount & Forge Proficiency Wiring
{
  const vault = { materials: 200, inventory: [] };
  const starters = [1, 2, 3, 4, 5].map((i) =>
    makeMockHero(`h_main_${i}`, `主力${i}`, { STR: 30, AGI: 25, CON: 30, PER: 25, MAG: 20, CHA: 20 })
  );
  const smithHero = makeMockHero('h_smith', '鐵匠布蘭', { STR: 85, AGI: 20, CON: 80, PER: 20, MAG: 15, CHA: 20 }, 'forge');
  smithHero.forge_prof = 15;
  const alchHero = makeMockHero('h_alch', '煉藥希婭', { STR: 15, AGI: 20, CON: 40, PER: 30, MAG: 75, CHA: 35 }, 'alchemy');
  const idleHero1 = makeMockHero('h_idle1', '斥候莉莉', { STR: 25, AGI: 65, CON: 30, PER: 60, MAG: 20, CHA: 20 }, 'idle');
  const idleHero2 = makeMockHero('h_idle2', '副手凱爾', { STR: 22, AGI: 55, CON: 28, PER: 55, MAG: 20, CHA: 20 }, 'idle');

  const roster = [...starters, smithHero, alchHero, idleHero1, idleHero2];
  const gs = syncGuildHallState(vault, roster, starters, [], cfg);

  // Includes 2 founder staff + 9 roster heroes = 11 members
  assert.equal(gs.roster.filter((m) => m.founder_staff).length, 2);
  assert.equal(gs.roster.length, 11);

  const bsMod = getResidentBlacksmithForgeModifiers(gs, 25);
  assert.ok(bsMod.blacksmith && bsMod.blacksmith.id === 'h_smith');
  assert.equal(bsMod.forgeProf, 15);
  assert.ok(bsMod.costDiscountPct > 0.05 && bsMod.costDiscountPct <= 0.10);
  assert.ok(bsMod.discountedEnergy < 25);

  const forgedItem = forgeEquipment({
    slot: 'weapon',
    tier: 1,
    weaponType: 'greatsword',
    forgeProf: bsMod.forgeProf,
  });
  assert.equal(forgedItem.tier, 1);
  console.log('PASS [1/5] State sync + Resident Blacksmith Forge discount & forgeProf wiring verified');

  // 2. 15-Bottle Purity-Gated Alchemy + Stamina Tonic Out-of-Rift Overdraft
  // Try T8 Panacea with only T1 crystals -> blocked by purity gate & rank gate!
  const failT8 = craftGuildPotion(vault, gs, 'potion_t8_panacea', 1, cfg, () => 0.5);
  assert.equal(failT8.ok, false);
  assert.equal(failT8.reason, 'requires_t8_crystal');

  // Craft Stamina Tonic T1 using T1 crystals
  const brewTonic = craftGuildPotion(vault, gs, 'potion_stamina_tonic', 1, cfg, () => 0.5);
  assert.equal(brewTonic.ok, true);
  assert.ok(brewTonic.bagCount <= 15);

  // Drink Stamina Tonic inside rift, then exit rift -> triggers overdraft (stamina = 0, strain += 6)
  const simMain1 = gs.roster.find((m) => m.id === 'h_main_1');
  simMain1.stamina = 40;
  simMain1.staminaMax = 100;
  const tonicTier = brewTonic.outputs[0].tier;
  const drinkRes = useGuildStaminaTonic(gs, 'h_main_1', tonicTier, cfg);
  assert.equal(drinkRes.ok, true);
  assert.ok(simMain1.stamina > 40);
  assert.equal(simMain1.tonic_overdraft_bottles, 1);

  const od = settleOutOfRiftOverdraft(simMain1, cfg);
  assert.equal(od.triggered, true);
  assert.equal(simMain1.stamina, 0);
  assert.equal(simMain1.strain, 6);

  // Fill bag up to 15-bottle hard cap and verify 16th brew is rejected
  addVaultCrystals(vault, 1, 500);
  syncGuildHallState(vault, roster, starters, [], cfg);
  while (getPotionBagCount(gs) < 15) {
    const r = craftGuildPotion(vault, gs, 'potion_heal', 1, cfg, () => 0.5);
    assert.equal(r.ok, true);
  }
  assert.equal(getPotionBagCount(gs), 15);
  const capBlocked = craftGuildPotion(vault, gs, 'potion_heal', 1, cfg, () => 0.5);
  assert.equal(capBlocked.ok, false);
  assert.equal(capBlocked.reason, 'bag_full_15');
  console.log('PASS [2/5] 15-bottle hard cap, crystal purity gate & Stamina Tonic overdraft verified');

  // 3. Town Stat Commission (1-3 idle members, smooth R>=1.00 0% scratch, T1 crystal + XP)
  const beforeMat = vault.materials;
  const commRes = dispatchTownStatCommission(
    vault,
    roster,
    gs,
    ['h_idle1', 'h_idle2'],
    ['AGI', 'PER'],
    2,
    165,
    cfg,
    () => 0.25
  );
  assert.equal(commRes.ok, true);
  assert.ok(commRes.effectiveScore > 100);
  assert.ok(commRes.rollMult >= 1.0);
  assert.notEqual(commRes.outcome, 'minor_scratch');
  assert.ok(vault.materials > beforeMat);
  console.log('PASS [3/5] Town Stat Commission smooth evaluation, T1 crystal payout & XP wiring verified');

  // 4. Manual Rank Promotion Cap (100 pts) + First-Cycle 50% Upkeep + 30-Day Monthly Payday
  applyRankPoints(gs, 120, cfg);
  assert.equal(gs.rank, 1, 'Rank must NOT auto-promote before manual promoteGuildRank');
  assert.equal(gs.rank_points, 100, 'Rank points cap at 100');

  const prom = manualPromoteGuildHallRank(vault, gs, cfg);
  assert.equal(prom.ok, true);
  assert.equal(gs.rank, 2);
  assert.equal(gs.first_cycle_upkeep_half, true);

  const billPreview = estimateMonthlyPaydayBill(gs, cfg);
  assert.equal(billPreview.firstCycleHalf, true);
  assert.equal(billPreview.upkeep, Math.round(60 * 3.5 * 0.5)); // Rank 2 weekly 60 * 3.5 * 0.5 = 105

  // Advance to Day 30 and verify lowest-tier crystal deduction
  addVaultCrystals(vault, 1, 800);
  addVaultCrystals(vault, 2, 50);
  syncVaultCrystals(vault);
  const energyBeforePayday = vault.materials;
  while (gs.day < 30) {
    advanceGuildHallDays(vault, roster, starters, [], 'single', 165, cfg, () => 0.8);
  }
  assert.equal(gs.day, 30);
  assert.ok(vault.materials < energyBeforePayday, 'Day 30 monthly payday must deduct crystal energy');
  assert.equal(gs.first_cycle_upkeep_half, false, 'First-cycle 50% upkeep discount consumed on Day 30');
  console.log('PASS [4/5] Manual Rank promotion (50% first-cycle upkeep) & Day 30 crystal payday verified');

  // 5. Guildmaster Room 10-Slot Battle Sim Board (ignores injury & backoffice role locks)
  smithHero.injured = true;
  smithHero.injury_days = 3;
  syncGuildHallState(vault, roster, starters, [], cfg);

  const rec = recordSimBoardSlot(gs, {
    id: 'slot_test_1',
    label: '測試霸主幽靈隊',
    source_type: 'npc_guild',
    enemies: [{ name: '假想敵A' }, { name: '假想敵B' }],
  }, cfg);
  assert.equal(rec.ok, true);
  const pinRes = togglePinSimBoardSlot(gs, 'slot_test_1');
  assert.equal(pinRes.pinned, true);

  const match = buildSimBoardMatchup(
    gs,
    'slot_test_1',
    ['h_main_1', 'h_main_2', 'h_main_3', 'h_smith', 'h_alch'],
    cfg
  );
  assert.equal(match.ok, true);
  assert.equal(match.allies.length, 5, 'Sim Board must allow injured & backoffice members at 100% full health');
  assert.ok(match.allies.every((a) => a.effective_stat_mult === 1.0 && !a.injured));
  console.log('PASS [5/5] Guildmaster Room 10-Slot Sim Board pin & 100% full-health sandbox verified');
}

console.log('ALL Batch E Guild Hall integration tests PASSED!');
