/**
 * Deterministic verification suite for v0.9.64:
 * 1. 48h World Coordinate Limit (40h warning, 48h forced emergency ejection with crystals lost & strain +15)
 * 2. sk_406_1 (聖光治癒) cooldown is strictly CD 1 (and branch sk_406_1_b1 cdDelta = 0)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { generateOverworldState, stepOverworldHours } from '../web/js/overworld_engine.js';

const owCfg = JSON.parse(fs.readFileSync('./web/data/overworld_config.json', 'utf8'));
const skillsJson = JSON.parse(fs.readFileSync('./web/data/skills/all_90_skills.json', 'utf8'));

// 1. sk_406_1 CD 1
const healSk = skillsJson.skills.find((s) => s.id === 'sk_406_1');
assert.equal(healSk.cd, 1, 'sk_406_1 must be CD 1');
const bloomBranch = healSk.branches.find((b) => b.id === 'sk_406_1_b1');
assert.equal(bloomBranch.mod.cdDelta, 0, 'sk_406_1_b1 must keep CD 1 (cdDelta=0)');
console.log('PASS [1/2] sk_406_1 CD 1 & branch cdDelta=0 verified');

// 2. 48h World Coordinate Limit
const sqInit = {
  id: 'sq1', name: '探險隊',
  members: [{ id: 'm1', name: '甲', role: 'main', strain: 10, baseStats: { STR: 25, AGI: 25, CON: 25, PER: 25, MAG: 20, CHA: 20 }, effStats: { STR: 25, AGI: 25, CON: 25, PER: 25, MAG: 20, CHA: 20 } }],
  inventory: { potions: 4, tents: 1, beacons: 1, crystals: { T1: 25, T2: 5 }, fruits: 1 },
};
const world = generateOverworldState(4800, owCfg, [sqInit]);
const sq = world.squads[0];
for (let h = 0; h < 40; h++) {
  world.pendingDecision = null;
  world.pausedReason = null;
  stepOverworldHours(world, 1.0, owCfg);
}
assert.equal(sq._coordWarned, true, '40h must trigger coordinate decay warning');
assert.notEqual(sq.state, 'returned', 'Must not eject before 48h');

for (let h = 0; h < 8; h++) {
  world.pendingDecision = null;
  world.pausedReason = null;
  stepOverworldHours(world, 1.0, owCfg);
}
assert.equal(sq.state, 'returned', '48h must force emergency return');
assert.equal(sq.coordinateLost, true);
assert.equal(sq.inventory.crystals.T1, 0, 'Run crystals lost on coordinate loss');
assert.equal(sq.inventory.crystals.T2, 0);
assert.ok(sq.members[0].strain >= 25, 'All members gain +15 strain on coordinate loss');
console.log('PASS [2/2] 48h World Coordinate Limit (40h warning + 48h forced ejection) verified');
console.log('ALL v0.9.64 tests PASSED!');
