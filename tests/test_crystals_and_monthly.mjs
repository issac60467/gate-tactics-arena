import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GATE_CRYSTAL_ENERGY,
  calcCrystalWalletEnergy,
  planCrystalPayment,
  executeCrystalPayment,
  calcDismantleCrystalReturn,
  forgeEquipment,
} from '../web/js/forge_engine.js';

import {
  createInitialGuildState,
  tickPaydayAndUpkeep,
  brewAlchemyPotion,
  drinkStaminaTonic,
  settleOutOfRiftOverdraft,
} from '../web/js/guild_sim_engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'web', 'data', 'guild_sim_config.json'), 'utf8')
);

// 1. Gate Crystal energy table, purity gate (no low-to-high), greedy change & zero arbitrage
{
  assert.equal(GATE_CRYSTAL_ENERGY[1], 1);
  assert.equal(GATE_CRYSTAL_ENERGY[7], 200);
  assert.equal(GATE_CRYSTAL_ENERGY[8], 400);

  // Purity gate: 1000 T1 cannot forge T2 (minTier = 2)
  const blocked = planCrystalPayment({ T1: 1000 }, 75, 2, false);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'insufficient_crystal_energy');

  // T8 forging T7 (required 5000 energy -> 13 * 400 = 5200 -> change 1 * T7 = 200)
  const wT8 = { T8: 15 };
  const planT8ToT7 = planCrystalPayment(wT8, 5000, 7, false);
  assert.equal(planT8ToT7.ok, true);
  assert.equal(planT8ToT7.spent.T8, 13);
  assert.equal(planT8ToT7.change.T7, 1);
  assert.equal(planT8ToT7.netEnergySpent, 5000, 'Energy must be strictly conserved');
  assert.equal(planT8ToT7.needsConfirm, true);
  assert.equal(planT8ToT7.isLuxury, true);
  assert.equal(planT8ToT7.luxuryLevel, 1);
  const afterT8 = executeCrystalPayment(wT8, planT8ToT7);
  assert.equal(afterT8.T8, 2);
  assert.equal(afterT8.T7, 1);

  // T2 forging T1 (required 25 energy -> 9 * 3 = 27 -> change 2 * T1 = 2)
  const planT2ToT1 = planCrystalPayment({ T2: 10 }, 25, 1, true);
  assert.equal(planT2ToT1.ok, true);
  assert.equal(planT2ToT1.spent.T2, 9);
  assert.equal(planT2ToT1.change.T1, 2);
  assert.equal(planT2ToT1.netEnergySpent, 25);

  // Dismantle 30% anti-arbitrage lock
  const ret = calcDismantleCrystalReturn(5, 25);
  assert.equal(ret.crystalKey, 'T5');
  assert.equal(ret.qty, 7);
}

// 2. Luxury Forge Lv1 & Lv2 guarantees (baseStat locked + upper half, Lv2 derived full tier & no extra slots)
{
  for (let i = 0; i < 30; i++) {
    const eq1 = forgeEquipment({ slot: 'weapon', tier: 7, weaponType: 'greatsword', luxuryLevel: 1 });
    assert.equal(eq1.baseStatTier, 7, 'Luxury >= 1 must lock baseStatTier to full tier');
    const totalBase = eq1.baseStat.val + (eq1.secondaryBaseStat?.val || 0);
    assert.ok(totalBase >= 11 && totalBase <= 12, `T7 luxury total baseStat must be 11-12, got ${totalBase}`);

    const eq2 = forgeEquipment({ slot: 'weapon', tier: 5, weaponType: 'bow', luxuryLevel: 2 });
    assert.equal(Object.keys(eq2.derivedTiers).length, 1, 'Luxury >= 2 must NOT add extra derived slots');
    for (const dt of Object.values(eq2.derivedTiers)) {
      assert.equal(dt, 5, 'Luxury >= 2 must lock derived affixTier to full tier');
    }
  }
}

// 3. 30-day monthly payday (x3.5) with lowest-tier crystal deduction, Day 25 warning & 10-day debt bankruptcy
{
  const gs = createInitialGuildState(cfg);
  gs.gate_crystals = { T1: 20, T2: 20, T3: 0, T4: 0, T5: 0, T6: 0, T7: 0, T8: 0 };
  gs.gate_materials = calcCrystalWalletEnergy(gs.gate_crystals);

  gs.day = 25;
  const warnRes = tickPaydayAndUpkeep(gs, cfg);
  assert.equal(warnRes.isPayday, false);
  assert.equal(warnRes.paydayWarning, true, 'Day 25 must trigger P0 payday warning');

  gs.day = 30;
  const payRes = tickPaydayAndUpkeep(gs, cfg);
  assert.equal(payRes.isPayday, true);
  assert.ok(payRes.totalSalaries >= 14, 'Founder salaries at x3.5 must be >= 14');
  assert.ok(payRes.crystalSpent.T1 > 0, 'Must spend lowest-tier T1 crystals first');

  // Test 10-day bankruptcy grace period
  const gsDebt = createInitialGuildState(cfg);
  gsDebt.gate_materials = -10;
  for (let d = 1; d <= 9; d++) {
    gsDebt.day = d;
    const r = tickPaydayAndUpkeep(gsDebt, cfg);
    assert.equal(r.game_over, false, `Day ${d} of debt must NOT trigger game over before 10 days`);
  }
  gsDebt.day = 10;
  const r10 = tickPaydayAndUpkeep(gsDebt, cfg);
  assert.equal(r10.game_over, true, 'Day 10 consecutive debt must trigger bankruptcy game over');
}

// 4. 15-bottle bag cap, Stamina Tonic (daily limit 2 + out-of-rift overdraft), T8 Panacea & 3-brew prof gain
{
  assert.equal(cfg.alchemy_and_rift.bag_hard_cap, 15);
  const member = { id: 'm1', name: '前鋒', staminaMax: 140, stamina: 30, strain: 10 };
  const d1 = drinkStaminaTonic(member, 1, cfg);
  assert.equal(d1.ok, true);
  assert.ok(member.stamina > 30);
  const d2 = drinkStaminaTonic(member, 1, cfg);
  assert.equal(d2.ok, true);
  const d3 = drinkStaminaTonic(member, 1, cfg);
  assert.equal(d3.ok, false);
  assert.equal(d3.reason, 'daily_tonic_limit_reached');

  // Exiting rift triggers overdraft: stamina drops to 0 + strain +12 (2 bottles * 6)
  const od = settleOutOfRiftOverdraft(member, cfg);
  assert.equal(od.triggered, true);
  assert.equal(member.stamina, 0);
  assert.equal(member.strain, 22);

  // T8 Panacea requires tier 8 + Rank 7 + MAG 150
  const gs = createInitialGuildState(cfg);
  gs.rank = 7;
  gs.gate_materials = 5000;
  const alch = { id: 'a1', effStats: { MAG: 150, CON: 60 }, alchemy_prof: 0, injured: false };
  const badT7 = brewAlchemyPotion(gs, alch, 'potion_t8_panacea', 7, () => 0.5, cfg);
  assert.equal(badT7.ok, false);
  const okT8 = brewAlchemyPotion(gs, alch, 'potion_t8_panacea', 8, () => 0.5, cfg);
  assert.equal(okT8.ok, true);
  assert.equal(alch.alchemy_prof, 0, 'Proficiency must require 3 brews for +1');
  brewAlchemyPotion(gs, alch, 'potion_heal', 1, () => 0.5, cfg);
  brewAlchemyPotion(gs, alch, 'potion_heal', 1, () => 0.5, cfg);
  assert.equal(alch.alchemy_prof, 1, 'After 3 brews, alchemy_prof must increment by +1');
}

console.log('ALL Gate Crystal (C) + 30-Day Monthly & Stamina Tonic (B) tests PASSED!');
