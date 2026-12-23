/**
 * Gate Tactics Arena — Crystal Wallet UI + Overworld Event/Alert/Encounter Integration Tests (0-Token)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  syncVaultCrystals,
  addVaultCrystals,
  commitVaultCrystalPayment,
  formatPaymentConfirmText,
  renderCrystalWalletBarHtml,
  planCrystalPayment,
  calcCrystalWalletEnergy,
  calcDismantleCrystalReturn,
} from '../web/js/crystal_wallet_ui.js';
import {
  generateOverworldState,
  pickOverworldEvent,
  applyOverworldEventOption,
  buildOverworldBattleEncounter,
  raiseSquadAlertOrDecision,
  tickRedAlertBanner,
} from '../web/js/overworld_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'web', 'data');

// 1. Crystal Wallet UI: legacy sync, purity gate, greedy change, luxury Lv1/Lv2, dismantle 30%
{
  const vault = { materials: 30 };
  const w = syncVaultCrystals(vault);
  assert.equal(w.T1, 30);
  assert.equal(vault.materials, 30);

  // Legacy code adds +10 materials directly -> syncs into T1
  vault.materials += 10;
  syncVaultCrystals(vault);
  assert.equal(vault.crystals.T1, 40);

  // Purity gate: cannot forge T2 (need T2+ 75 energy) with only T1
  const failPlan = planCrystalPayment(vault.crystals, 75, 2, false);
  assert.equal(failPlan.ok, false);

  // Add T3 crystals (each 8 energy): 10 * T3 = 80 energy -> forge T2 (req 75 energy)
  addVaultCrystals(vault, 3, 10);
  assert.equal(vault.crystals.T3, 10);
  assert.equal(vault.materials, 40 + 80);

  const luxPlan = planCrystalPayment(vault.crystals, 75, 2, true);
  assert.equal(luxPlan.ok, true);
  assert.equal(luxPlan.usedHigherTier, true);
  assert.equal(luxPlan.needsConfirm, true);
  assert.equal(luxPlan.luxuryLevel, 1);
  assert.equal(luxPlan.paidEnergy - luxPlan.changeEnergy, 75, 'Energy conservation must hold');
  assert.equal(luxPlan.change.T2, 1, 'Greedy change for 5 energy at T2 cap should give 1x T2 (3) + 2x T1 (2)');
  assert.equal(luxPlan.change.T1, 2);

  const confirmMsg = formatPaymentConfirmText(luxPlan, 'T2 精良武器');
  assert.ok(confirmMsg.includes('T3×10') && confirmMsg.includes('奢華鍛造 Lv.1'));

  const beforeTotal = calcCrystalWalletEnergy(vault.crystals, 1);
  const res = commitVaultCrystalPayment(vault, luxPlan);
  assert.equal(res.ok, true);
  assert.equal(calcCrystalWalletEnergy(vault.crystals, 1), beforeTotal - 75);
  assert.equal(vault.materials, beforeTotal - 75);

  const barHtml = renderCrystalWalletBarHtml(vault);
  assert.ok(barHtml.includes('T1×42') && barHtml.includes('T2×1'));

  const ret = calcDismantleCrystalReturn(2, 25);
  assert.equal(ret.tier, 2);
  assert.equal(ret.qty, 7);
}
console.log('PASS [1/3] Crystal Wallet UI (legacy sync, purity gate, greedy change, luxury Lv1, HTML bar)');

function makeSampleSquad(id = 'sq_1') {
  const members = Array.from({ length: 7 }, (_, i) => ({
    id: `${id}_m${i}`,
    name: `隊員${i + 1}`,
    role: i < 5 ? 'main' : 'reserve',
    stats: { STR: 35, AGI: 25, CON: 35, PER: 30, MAG: 20, CHA: 20 },
    stamina: 100,
    staminaMax: 120,
    trauma: 10,
    dissatisfaction: 0,
    pocketMoney: 20,
    carryWeight: 5,
  }));
  return {
    id,
    name: '先鋒一隊',
    policy: 'gather_push',
    pos: { q: 2, r: -1 },
    members,
    bag: { crystals: { T1: 20, T2: 0 }, tents: { 1: 1 }, beacons: { 1: 1 }, potions: 4 },
  };
}

// 2. All 20 real exploration events wired through applyOverworldEventOption
{
  const cfg = JSON.parse(fs.readFileSync(path.join(DATA, 'overworld_config.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(DATA, 'events', 'manifest.json'), 'utf8'));
  const evtList = (manifest.events || []).map(item => {
    const rel = typeof item === 'string' ? item : item.path;
    const full = rel.startsWith('data/') ? path.join(ROOT, 'web', rel) : path.join(DATA, 'events', rel);
    return JSON.parse(fs.readFileSync(full, 'utf8'));
  });
  assert.ok(evtList.length >= 20, `Expected >= 20 events, got ${evtList.length}`);

  const world = generateOverworldState(20261222, cfg, [makeSampleSquad('sq_1')]);
  world.eventPool = evtList;
  const picked = pickOverworldEvent(world, 'F1', () => 0.1);
  assert.ok(picked && (picked.event_id || picked.id), 'pickOverworldEvent should return a valid event');

  const sq = world.squads[0];
  let testedOptions = 0;
  for (const ev of evtList) {
    for (const opt of (ev.options || [])) {
      const out = applyOverworldEventOption(world, sq, ev, opt.id, cfg);
      assert.ok(out && typeof out === 'object', `applyOverworldEventOption failed for ${ev.event_id}:${opt.id}`);
      for (const m of sq.members) {
        assert.ok(Number.isFinite(m.stamina), `NaN stamina after ${ev.event_id}:${opt.id}`);
        assert.ok(Number.isFinite(m.trauma), `NaN trauma after ${ev.event_id}:${opt.id}`);
      }
      testedOptions++;
    }
  }
  assert.ok(testedOptions >= 35, `Expected >= 35 tested event options, got ${testedOptions}`);
}
console.log('PASS [2/3] All 20 real exploration events & options executed cleanly (0 errors, 0 NaN)');

// 3. Frenzied pack (x1.20) + Weakened NPC guild encounter spec + 10s red-alert countdown auto-resolve
{
  const cfg = JSON.parse(fs.readFileSync(path.join(DATA, 'overworld_config.json'), 'utf8'));
  const world = generateOverworldState(20261222, cfg, [makeSampleSquad('sq_1')]);
  const sq = world.squads[0];

  const frenziedMob = {
    id: 'mob_test_frenzied',
    name: '暴走狂犬群',
    bandId: 'F1',
    behavior: 'stalker',
    frenzied: true,
  };
  const encMob = buildOverworldBattleEncounter(world, sq, frenziedMob, () => 0.5);
  assert.equal(encMob.kind, 'frenzied');
  assert.equal(encMob.statMult, 1.2);
  assert.equal(encMob.rewardMult, 1.5);
  assert.equal(encMob.bonusHigherCrystal, true);

  const weakGuild = {
    id: 'npc_test_weak',
    name: '殘血鐵狼團',
    type: 'npc_guild',
    hpPct: 55,
  };
  const encGuild = buildOverworldBattleEncounter(world, sq, weakGuild, () => 0.5);
  assert.equal(encGuild.kind, 'npc_guild');
  assert.equal(encGuild.enemyHpPct, 55);

  // 10s red-alert non-blocking banner (when player is outside Crystal Ball in Guild Hall)
  world.inTown = true;
  world.pendingDecision = null;
  const raised = raiseSquadAlertOrDecision(world, {
    type: 'guild_encounter',
    squadId: sq.id,
    npcGuild: weakGuild,
  }, false);
  assert.equal(raised, 'banner');
  assert.ok(world.redAlertBanner, 'Non-critical alert inTown should raise redAlertBanner');
  assert.equal(world.redAlertBanner.remainingRealSec, 10);

  // Tick 10.5 seconds -> banner auto-resolves without freezing player
  tickRedAlertBanner(world, 10.5, cfg);
  assert.equal(world.redAlertBanner, null, 'Red alert banner should auto-resolve after 10s');
}
console.log('PASS [3/3] Frenzied x1.20, Weakened NPC Guild encounter spec & 10s Red Alert auto-resolve');
console.log('ALL Overworld + Crystal Wallet integration tests PASSED!');
