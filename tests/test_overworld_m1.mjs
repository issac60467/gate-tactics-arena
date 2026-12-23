import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  isInSector,
  verifySectorConnectivity,
  calcStaminaMax,
  calcWearIndex,
  applyPostBattleOverworldTrauma,
  buildOverworldCombatSnapshot,
  calcSquadEncumbrance,
  dropLootToLight,
  calcVisionRadius,
  calcAmbushMult,
  resolveEncounterInitiative,
  tickHomeRestAndRelax,
  generateOverworldState,
  startTentCamp,
  useTeleportBeacon,
  teleportSquadToRestPoint,
  returnFromUnlockedRestPoint,
  buildOverworldBattleEncounter,
  pickOverworldEvent,
  applyOverworldEventOption,
  switchFocusedSquad,
  finishSquadBattle,
  stepOverworldHours,
  createRng,
} from '../web/js/overworld_engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'web', 'data', 'overworld_config.json'), 'utf8')
);

function makeSampleSquad(avgPer = 45) {
  const names = ['艾倫', '莉莉', '布蘭', '希婭', '凱爾', '托比', '妮娜'];
  return {
    id: 'sq_1',
    name: '先鋒一隊',
    policy: 'gather_and_push',
    members: names.map((name, idx) => ({
      id: `m_${idx + 1}`,
      name,
      role: idx < 5 ? 'main' : 'reserve',
      baseStats: { STR: 35, AGI: 30, CON: 40, PER: avgPer, MAG: 25, CHA: 20 },
      effStats: { STR: 38, AGI: 32, CON: 42, PER: avgPer, MAG: 26, CHA: 20 },
    })),
    inventory: { potions: 8, beacons: 1, tents: 2, crystals: { T1: 0, T2: 0 } },
  };
}

// 1. Sector geometry: strictly 561 cells for R_max=32 & 100% BFS connected
{
  assert.equal(isInSector(0, 0, 32), true);
  assert.equal(isInSector(10, -5, 32), true); // s = -5 <= 0
  assert.equal(isInSector(10, -12, 32), false); // s = +2 > 0 (must exclude 120-deg spill)
  const world = generateOverworldState(12345, config, [makeSampleSquad()]);
  assert.equal(world.tiles.size, 561, '60-deg sector R_max=32 must have exactly 561 hexes');
  const conn = verifySectorConnectivity(world.tiles, '0,0', 32);
  assert.equal(conn.connected, true, 'All walkable hexes must be 100% BFS connected');
}

// 2. Stamina + Per-Battle Trauma -> Merged Wear Index (and strict L4 isolation)
{
  assert.equal(calcStaminaMax(10, config), 92);
  assert.equal(calcStaminaMax(50, config), 140);
  assert.equal(calcStaminaMax(100, config), 200);

  const world = generateOverworldState(999, config, [makeSampleSquad()]);
  const sq = world.squads[0];
  const m = sq.members[0];
  assert.equal(calcWearIndex(m, config).tierId, 'good');

  // Simulate heavy battle damage + exhaustion
  applyPostBattleOverworldTrauma(m, { endHpPct: 20, ko: true, wipe: false }, config);
  m.stamina = Math.round(m.staminaMax * 0.25);
  const wear = calcWearIndex(m, config);
  assert.ok(wear.wear >= 70, `Expected high merged wear >= 70, got ${wear.wear}`);
  assert.ok(wear.statMult < 1.0, 'High wear must reduce pre-battle snapshot stat multiplier');
  assert.ok(wear.strainPerInterval > 0, 'High wear must accumulate strain over time');

  const snap = buildOverworldCombatSnapshot(sq, config);
  assert.equal(snap.every((u) => u.grievous === false), true, 'L4 snapshot must NEVER set L2 grievous');
}

// 3. Single-use tent + encumbrance + emergency crystal drop fuse (never drops potions/beacons/tents)
{
  const world = generateOverworldState(777, config, [makeSampleSquad()]);
  const sq = world.squads[0];
  assert.equal(sq.inventory.tents, 2);
  const campRes = startTentCamp(world, sq, config);
  assert.equal(campRes.ok, true);
  assert.equal(sq.inventory.tents, 1, 'Single-use tent must decrement immediately');
  assert.equal(sq.state, 'camping');
  assert.ok(sq.miniMap && sq.miniMap.actors.length === 7, 'Camping must enter 7-actor RimWorld mini-map');

  // Overload squad with T1 & T2 crystals, verify emergency drop only drops lowest-tier crystals
  sq.inventory.crystals.T1 = 300;
  sq.inventory.crystals.T2 = 50;
  const beforePotions = sq.inventory.potions;
  const beforeBeacons = sq.inventory.beacons;
  const beforeTents = sq.inventory.tents;
  const encBefore = calcSquadEncumbrance(sq, config);
  assert.ok(encBefore.ratio > 0.70);
  const { dropped, enc } = dropLootToLight(sq, config);
  assert.ok(enc.ratio <= 0.70, 'Emergency drop must bring encumbrance ratio <= 0.70');
  assert.ok((dropped.T1 || 0) > 0, 'Must drop T1 crystals first');
  assert.equal(sq.inventory.potions, beforePotions, 'Must NEVER drop potions');
  assert.equal(sq.inventory.beacons, beforeBeacons, 'Must NEVER drop beacons');
  assert.equal(sq.inventory.tents, beforeTents, 'Must NEVER drop tents');
}

// 4. PER vision, ambush formula, and outside/inside encounter initiative
{
  const highPerSquad = makeSampleSquad(60);
  const lowPerSquad = makeSampleSquad(20);
  assert.equal(calcVisionRadius(highPerSquad, config), 6); // 4 + floor(60/25)
  const amb = calcAmbushMult(60, 40, config);
  assert.equal(amb.mult, 1.0);
  assert.equal(amb.ctbBonus, -200);
  assert.equal(amb.perfectLock, true);

  const npc = { id: 'npc_1', name: '鐵狼戰團', avgPer: 40, relation: -30, stance: 'hostile_hunt', hpPct: 40, carriedCrystals: 15 };
  const decOut = resolveEncounterInitiative(highPerSquad, npc, 'outside', 3, createRng(1), config);
  assert.equal(decOut.initiator, 'player');
  assert.ok(decOut.options.some((o) => o.id === 'ambush'));

  const decIn = resolveEncounterInitiative(highPerSquad, npc, 'inside', 3, createRng(1), config);
  assert.equal(decIn.initiator, 'player');
  assert.ok(decIn.options.some((o) => o.id === 'lay_ambush'));

  const decNpcFirst = resolveEncounterInitiative(lowPerSquad, npc, 'outside', 1, createRng(2), config);
  assert.equal(decNpcFirst.initiator, 'npc');
}

// 5. External living world keeps moving while focused squad is inside mini-map + post-battle watcher ("黃雀在後")
{
  const world = generateOverworldState(2026, config, [makeSampleSquad()]);
  const sq = world.squads[0];
  startTentCamp(world, sq, config);
  const beforePositions = world.npcGuilds.map((g) => `${g.q},${g.r},${g.state},${g.moveProgress}`);
  for (let i = 0; i < 6; i++) {
    stepOverworldHours(world, 0.5, config);
  }
  const afterPositions = world.npcGuilds.map((g) => `${g.q},${g.r},${g.state},${g.moveProgress}`);
  assert.notDeepEqual(beforePositions, afterPositions, 'External NPC guilds must keep moving while squad is inside mini-map');

  // Verify pure 5v5 immune to mid-battle interruption + post-battle watcher triggers after battle
  sq.state = 'in_battle';
  sq.postBattleWatchers = [{ type: 'npc_guild', id: 'npc_iron_wolf', name: '鐵狼戰團' }];
  const res = finishSquadBattle(world, sq, { victory: true, endHpPct: 60 }, config);
  assert.equal(res.triggeredWatcher?.id, 'npc_iron_wolf');
  assert.equal(world.pendingDecision?.type, 'post_battle_ambush');
}

// 6. Town natural rest + external tavern/casino autonomous relaxation
{
  const sq = makeSampleSquad();
  const m = sq.members[0];
  m.staminaMax = calcStaminaMax(40, config);
  m.stamina = 10;
  m.strain = 35;
  const { logs } = tickHomeRestAndRelax(m, 2, createRng(42), config);
  assert.equal(m.stamina, m.staminaMax, '2 days home rest must restore full stamina');
  assert.ok(Array.isArray(logs));
}

// 7. Depth-coupled beacon downgrade ejection, tiered tent penalty, two-way free rest teleport, and battle encounter builder
{
  assert.equal(config.encumbrance.tent_cost_crystals_same_tier, 8);
  assert.equal(config.encumbrance.beacon_cost_crystals_same_tier, 25);

  const world = generateOverworldState(31415, config, [makeSampleSquad()]);
  const sq = world.squads[0];
  sq.inventory.beacons = 2;

  // Find F1 public rest & F3 deep tile
  const f1Rest = Array.from(world.tiles.values()).find((t) => t.landmark === 'public_rest' && t.bandId === 'F1');
  const f3Tile = Array.from(world.tiles.values()).find((t) => !t.blocked && t.bandId === 'F3');
  assert.ok(f1Rest && f3Tile);
  const f1Key = `${f1Rest.q},${f1Rest.r}`;
  world.unlockedRestPoints.push(f1Key);

  // Move squad to F3 and pitch under-tier T1 tent -> recovery halved + raid bonus
  sq.q = f3Tile.q; sq.r = f3Tile.r; sq.s = f3Tile.s;
  const underCamp = startTentCamp(world, sq, config, 1);
  assert.equal(underCamp.ok, true);
  assert.equal(underCamp.underTier, true);
  assert.equal(underCamp.recoveryMult, 0.5);
  sq.state = 'moving';

  // Burn T1 beacon in F3 -> downgrade ejects to F1 public rest (NOT guild!)
  const ej = useTeleportBeacon(world, sq, config, 1);
  assert.equal(ej.ok, true);
  assert.equal(ej.mode, 'downgrade_eject');
  assert.equal(sq.q, f1Rest.q);
  assert.equal(sq.r, f1Rest.r);

  // Standing on unlocked public_rest allows free return to guild (0 beacons spent)
  const beforeBeacons = sq.inventory.beacons;
  const freeRet = returnFromUnlockedRestPoint(world, sq);
  assert.equal(freeRet.ok, true);
  assert.equal(sq.state, 'returned');
  assert.equal(sq.inventory.beacons, beforeBeacons);

  // Re-deploy directly to unlocked F1 rest point
  const tp = teleportSquadToRestPoint(world, sq, f1Key, config);
  assert.equal(tp.ok, true);
  assert.equal(sq.q, f1Rest.q);

  // Battle encounter builder: frenzied 5-unit pack & weakened NPC guild HP% carry-over
  const frenz = buildOverworldBattleEncounter(world, sq, { behavior: 'stalker', frenzied: true }, createRng(7));
  assert.equal(frenz.enemyIds.length, 5);
  assert.equal(frenz.statMult, 1.2);
  assert.equal(frenz.rewardMult, 1.5);

  const npcEnc = buildOverworldBattleEncounter(world, sq, { type: 'npc_guild', id: 'npc_iron_wolf', name: '鐵狼戰團', hpPct: 58 }, createRng(7));
  assert.equal(npcEnc.kind, 'npc_guild');
  assert.equal(npcEnc.enemyHpPct, 58);
}

// 8. Real 20-event JSON executor & multi-squad focus switch
{
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'web', 'data', 'events', 'manifest.json'), 'utf8'));
  const evPool = manifest.events.map((e) =>
    JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'web', e.path), 'utf8'))
  );
  assert.equal(evPool.length, 20);
  const world = generateOverworldState(888, config, [makeSampleSquad(), { ...makeSampleSquad(), id: 'sq_2', name: '二隊' }]);
  world.eventPool = evPool;
  assert.equal(switchFocusedSquad(world, 'sq_2'), true);
  assert.equal(world.focusedSquadId, 'sq_2');

  const picked = pickOverworldEvent(world, 'F1', createRng(5));
  assert.ok(picked && picked.event_id);

  // Execute warm spring trauma reduction
  const springEv = evPool.find((e) => e.event_id === 'evt_z1_warm_spring_pool');
  const sq = world.squads[0];
  sq.members[0].trauma = 65;
  const res = applyOverworldEventOption(world, sq, springEv, 'warm_compress', config);
  assert.equal(res.ok, true);
  assert.equal(sq.members[0].trauma, 45);
}

console.log('ALL overworld M1 tests PASSED (8/8 suites)');
