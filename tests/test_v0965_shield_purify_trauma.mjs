/**
 * Deterministic verification suite for v0.9.65:
 * 1. Shield ladder: sk_406_2 (0.14) > sk_409_3 (0.12) > sk_409_2 (3 AP, 0.10)
 * 2. sk_409_1 base = 0 unconditional heal; transformative【淨癒洗禮】heals per removed ailment
 * 3. Overworld Trauma uses net HP loss max(0, startHpPct - endHpPct) (no double-penalty on damaged entry)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { computeCombatStats } from '../web/js/formulas.js';
import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { loadAll90Skills } from '../web/js/skills_talents.js';
import { BattleSession } from '../web/js/combat_engine.js';
import { applyPostBattleOverworldTrauma } from '../web/js/overworld_engine.js';

const skillsJson = JSON.parse(fs.readFileSync('./web/data/skills/all_90_skills.json', 'utf8'));
loadAll90Skills(skillsJson.skills);
const mapJson = JSON.parse(fs.readFileSync('./web/data/maps/map_campfire_rest.json', 'utf8'));
const owCfg = JSON.parse(fs.readFileSync('./web/data/overworld_config.json', 'utf8'));

// 1. Shield ladder & AP
const s406_2 = skillsJson.skills.find((s) => s.id === 'sk_406_2');
const s409_2 = skillsJson.skills.find((s) => s.id === 'sk_409_2');
const s409_3 = skillsJson.skills.find((s) => s.id === 'sk_409_3');
const s409_1 = skillsJson.skills.find((s) => s.id === 'sk_409_1');
assert.equal(s406_2.shield_max_hp_pct, 0.14);
assert.equal(s409_3.shield_max_hp_pct, 0.12);
assert.equal(s409_2.shield_max_hp_pct, 0.10);
assert.equal(s409_2.ap, 3);
assert.equal(s409_1.heal_base_mult, 0);
console.log('PASS [1/3] Shield ladder (0.14 > 0.12 > 0.10 @ 3 AP) & Purify base 0-heal verified');

// 2. Purify base 0-heal vs Transformative【淨癒洗禮】per-removed heal
const hmap = buildHexMap(mapJson);
const st = { STR: 20, AGI: 20, CON: 40, PER: 20, MAG: 20, CHA: 50 };
const d = computeCombatStats(st);
const caster = { id: 'c1', name: '祭司', faction: 'ally', baseStats: st, effectiveStats: { ...st }, derived: d, maxHp: 500, hp: 300, alive: true, coord: offsetToCube(3, 5), facing: 0, skills: [], gambits: [], weaponType: 'staff' };
const ally = { id: 'a1', name: '隊友', faction: 'ally', baseStats: st, effectiveStats: { ...st }, derived: d, maxHp: 500, hp: 250, alive: true, coord: offsetToCube(4, 5), facing: 0, skills: [], gambits: [], weaponType: 'greatsword' };
const sess = new BattleSession(hmap, [caster, ally]);
const uC = sess.getUnit('c1');
const uA = sess.getUnit('a1');
uA.poison = 2;
sess.castHeal(uC, uA, { ...s409_1 });
assert.equal(uA.hp, 250, 'Base sk_409_1 must NOT heal unconditionally');

// With transformative【淨癒洗禮】
uA.poison = 2;
uA.bleed = 2;
sess.castHeal(uC, uA, { ...s409_1, purifyHealPerRemoved: true });
assert.ok(uA.hp > 250, 'Transformative【淨癒洗禮】must heal when removing ailments');
console.log('PASS [2/3] Purify base pure-cleanse & transformative【淨癒洗禮】verified');

// 3. Overworld trauma net HP loss (startHpPct=50, endHpPct=50 => 0 trauma!)
const mem = { baseStats: { CON: 20 }, effStats: { CON: 20 }, staminaMax: 100, stamina: 100, trauma: 0 };
applyPostBattleOverworldTrauma(mem, { startHpPct: 50, endHpPct: 50, ko: false, wipe: false }, owCfg);
assert.equal(mem.trauma, 0, 'Damaged entry with 0 net HP loss must incur 0 trauma');
applyPostBattleOverworldTrauma(mem, { startHpPct: 100, endHpPct: 40, ko: false, wipe: false }, owCfg);
assert.ok(mem.trauma > 0, '60% net HP loss must accumulate trauma');
console.log('PASS [3/3] Overworld trauma net HP loss formula verified');
console.log('ALL v0.9.65 tests PASSED!');
