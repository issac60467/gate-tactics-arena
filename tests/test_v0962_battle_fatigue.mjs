/**
 * Deterministic verification suite for v0.9.62: PvE Cross-Battle【久戰疲勞】
 * - Rounds 1..6 => +0 stacks; Round 7/9/11/13/15/17 => +1..+6 stacks (cap 10), starters only (reserves 0)
 * - Wear +3 per stack & Combat heal penalty -5% per stack (max -50%)
 * - Natural decay -1 stack/game hour, Tent/Public Rest -6 stacks, Potion -3 stacks, Return to Guild => 0
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  generateOverworldState,
  calcBattleFatigueGain,
  calcWearIndex,
  clearBattleFatigueByPotion,
  finishSquadBattle,
  buildOverworldCombatSnapshot,
  stepOverworldHours,
  startTentCamp,
  settleExpeditionReturnToInfirmary,
} from '../web/js/overworld_engine.js';

const owCfg = JSON.parse(fs.readFileSync('./web/data/overworld_config.json', 'utf8'));

// 1. Round-to-stack curve
assert.equal(calcBattleFatigueGain(1, owCfg), 0);
assert.equal(calcBattleFatigueGain(6, owCfg), 0);
assert.equal(calcBattleFatigueGain(7, owCfg), 1);
assert.equal(calcBattleFatigueGain(8, owCfg), 1);
assert.equal(calcBattleFatigueGain(9, owCfg), 2);
assert.equal(calcBattleFatigueGain(17, owCfg), 6);
assert.equal(calcBattleFatigueGain(20, owCfg), 6);
console.log('PASS [1/4] Battle Fatigue round curve (R1-6: 0, R7+: +1/2r, cap +6/battle) verified');

// 2. Starters accumulate stacks, Reserves get 0, Wear +3/stack & HealMult -5%/stack
const sqInit = {
  id: 'sq1',
  name: '測疲隊',
  members: [
    { id: 'm1', name: '主力1', role: 'main', baseStats: { STR: 30, AGI: 30, CON: 30, PER: 30, MAG: 30, CHA: 30 }, effStats: { STR: 30, AGI: 30, CON: 30, PER: 30, MAG: 30, CHA: 30 } },
    { id: 'r1', name: '後備1', role: 'reserve', baseStats: { STR: 30, AGI: 30, CON: 30, PER: 30, MAG: 30, CHA: 30 }, effStats: { STR: 30, AGI: 30, CON: 30, PER: 30, MAG: 30, CHA: 30 } },
  ],
  inventory: { potions: 4, tents: 2, beacons: 1, crystals: { T1: 0, T2: 0 } },
};
const world = generateOverworldState(101, owCfg, [sqInit]);
const sq = world.squads[0];
const m1 = sq.members[0];
const r1 = sq.members[1];

const wearBefore = calcWearIndex(m1, owCfg).wear;
finishSquadBattle(world, sq, { victory: true, endHpPct: 100, battleRounds: 15 }, owCfg); // +5 stacks
assert.equal(m1.battleFatigue, 5);
assert.equal(r1.battleFatigue, 0, 'Reserve members must NOT gain battle fatigue');

const snap = buildOverworldCombatSnapshot(sq, owCfg);
const s1 = snap.find((x) => x.id === 'm1');
assert.equal(s1.battleFatigue, 5);
assert.equal(s1.battleFatigueHealMult, 0.75, '5 stacks => -25% heal mult (0.75)');

// Check +3 Wear per stack (isolate by resetting stamina/trauma)
m1.stamina = m1.staminaMax;
m1.trauma = 0;
assert.equal(calcWearIndex(m1, owCfg).wear, wearBefore + 15, '5 stacks must add +15 Wear');

// Cap at 10 stacks
finishSquadBattle(world, sq, { victory: true, endHpPct: 100, battleRounds: 20 }, owCfg); // +6 -> capped at 10
assert.equal(m1.battleFatigue, 10);
assert.equal(calcWearIndex(m1, owCfg).battleFatigueHealMult, 0.5);
console.log('PASS [2/4] Starter-only accumulation, cap 10, Wear +3/stack & HealMult -5%/stack verified');

// 3. Natural hourly decay (-1/h), Potion (-3), Tent camp (-6 + hourly)
stepOverworldHours(world, 2.0, owCfg); // -2 stacks -> 8
assert.equal(Math.round(m1.battleFatigue), 8);

clearBattleFatigueByPotion(m1, owCfg); // -3 stacks -> 5
assert.equal(Math.round(m1.battleFatigue), 5);

m1.battleFatigue = 10;
startTentCamp(world, sq, owCfg);
// Advance 4h tent camp -> 4h natural decay (-4) + camp finish (-6) => 0
for (let i = 0; i < 4; i++) {
  world.pendingDecision = null;
  world.pausedReason = null;
  stepOverworldHours(world, 1.0, owCfg);
}
assert.equal(m1.battleFatigue, 0, 'Tent camp must clear -6 stacks on top of natural hourly decay');
console.log('PASS [3/4] 1h natural decay (-1), potion (-3), and tent camp (-6) verified');

// 4. Return to guild clears all stacks to 0
m1.battleFatigue = 7;
settleExpeditionReturnToInfirmary(sq);
assert.equal(m1.battleFatigue, 0);
console.log('PASS [4/4] Return to guild resets Battle Fatigue to 0');
console.log('ALL v0.9.62 Battle Fatigue tests PASSED!');
