/**
 * Deterministic verification suite for v0.9.63:
 * 1. Base Summon Soul Resonance: 60% summon / 40% owner
 * 2. Bear Transformative【忠熊代傷】: 0% to owner on bear hit; 40% to bear on owner hit (with lethal overflow back to owner)
 * 3. Falcon Transformative【血羽護主】: 100% absorbed by owner on falcon hit; triggers uncounterable guard basic attack (max 2/cycle)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { computeCombatStats } from '../web/js/formulas.js';
import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { loadAll90Skills } from '../web/js/skills_talents.js';
import { BattleSession } from '../web/js/combat_engine.js';

const skillsJson = JSON.parse(fs.readFileSync('./web/data/skills/all_90_skills.json', 'utf8'));
loadAll90Skills(skillsJson.skills);
const mapJson = JSON.parse(fs.readFileSync('./web/data/maps/map_campfire_rest.json', 'utf8'));
const hmap = buildHexMap(mapJson);

function mkUnit(id, name, faction, col, row, stats = { STR: 40, AGI: 40, CON: 50, PER: 45, MAG: 30, CHA: 45 }) {
  const d = computeCombatStats(stats);
  return {
    id, name, faction, baseStats: stats, effectiveStats: { ...stats }, derived: d,
    maxHp: 500, hp: 500, alive: true, coord: offsetToCube(col, row), facing: faction === 'ally' ? 0 : 3,
    skills: [], gambits: [], weaponType: 'bow',
  };
}

// 1. Base 60/40 Soul Resonance on Bear
{
  const owner = mkUnit('o1', '馴獸師', 'ally', 3, 5);
  const foe = mkUnit('e1', '敵人', 'enemy', 6, 5);
  const sess = new BattleSession(hmap, [owner, foe]);
  const uO = sess.getUnit('o1');
  const uE = sess.getUnit('e1');
  const bearSk = { ...skillsJson.skills.find((s) => s.id === 'sk_414_2') };
  sess.summonCompanion(uO, bearSk);
  const bear = sess.units.find((u) => u.isSummon && u.summonKind === 'bear');
  assert.ok(bear, 'Bear must spawn');
  const bearBefore = bear.hp;
  const ownerBefore = uO.hp;
  sess.applyRawDamage(bear, 100, '測試 -100', '#fff', uE);
  assert.equal(bearBefore - bear.hp, 60, 'Bear takes 60%');
  assert.equal(ownerBefore - uO.hp, 40, 'Owner absorbs 40% via Soul Resonance');
  console.log('PASS [1/3] Base 60/40 Soul Resonance verified');
}

// 2. Bear Transformative【忠熊代傷】
{
  const owner = mkUnit('o2', '馴獸師2', 'ally', 3, 5);
  const foe = mkUnit('e2', '敵人2', 'enemy', 6, 5);
  const sess = new BattleSession(hmap, [owner, foe]);
  const uO = sess.getUnit('o2');
  const uE = sess.getUnit('e2');
  const bearSk = { ...skillsJson.skills.find((s) => s.id === 'sk_414_2'), loyalBearGuard: true };
  sess.summonCompanion(uO, bearSk);
  const bear = sess.units.find((u) => u.isSummon && u.loyalBearGuard);
  assert.ok(bear, 'Loyal Bear must spawn');

  // Bear hit -> 0% to owner
  const o0 = uO.hp;
  const b0 = bear.hp;
  sess.applyRawDamage(bear, 100, '打熊 -100', '#fff', uE);
  assert.equal(uO.hp, o0, 'Owner takes 0% when Loyal Bear is hit');
  assert.equal(b0 - bear.hp, 100, 'Loyal Bear takes 100% of its own hit');

  // Owner hit -> 40% absorbed by Loyal Bear
  const o1 = uO.hp;
  const b1 = bear.hp;
  sess.applyRawDamage(uO, 100, '打主人 -100', '#fff', uE);
  assert.equal(o1 - uO.hp, 60, 'Owner takes 60% when Loyal Bear guards');
  assert.equal(b1 - bear.hp, 40, 'Loyal Bear absorbs 40% of owner damage');
  console.log('PASS [2/3] Bear Transformative【忠熊代傷】verified');
}

// 3. Falcon Transformative【血羽護主】
{
  const owner = mkUnit('o3', '馴獸師3', 'ally', 3, 5);
  const foe = mkUnit('e3', '敵人3', 'enemy', 6, 5);
  const sess = new BattleSession(hmap, [owner, foe]);
  const uO = sess.getUnit('o3');
  const uE = sess.getUnit('e3');
  const falcSk = { ...skillsJson.skills.find((s) => s.id === 'sk_414_3'), bloodFeatherGuard: true };
  sess.summonCompanion(uO, falcSk);
  const falcon = sess.units.find((u) => u.isSummon && u.bloodFeatherGuard);
  assert.ok(falcon, 'Blood Feather Falcon must spawn');

  const fBefore = falcon.hp;
  const oBefore = uO.hp;
  const foeBefore = uE.hp;
  // Hit falcon -> 100% absorbed by owner, falcon takes 0, falcon triggers guard counter on foe!
  sess.applyRawDamage(falcon, 80, '射鷹 -80', '#fff', uE);
  assert.equal(falcon.hp, fBefore, 'Blood Feather Falcon takes 0 damage');
  assert.equal(oBefore - uO.hp, 80, 'Owner absorbs 100% of falcon damage');
  assert.ok(uE.hp < foeBefore, 'Falcon must trigger uncounterable guard attack on attacker');
  assert.equal(falcon.guardCounterCount, 1);

  // Trigger 2nd & 3rd times in same cycle -> cap at 2
  sess.applyRawDamage(uO, 20, '打主人2', '#fff', uE);
  assert.equal(falcon.guardCounterCount, 2);
  const foeAfter2 = uE.hp;
  sess.applyRawDamage(uO, 20, '打主人3', '#fff', uE);
  assert.equal(falcon.guardCounterCount, 2, 'Guard counter capped at 2 per cycle');
  assert.equal(uE.hp, foeAfter2, '3rd hit in same cycle must not trigger extra guard counter');
  console.log('PASS [3/3] Falcon Transformative【血羽護主】(100% owner absorb + uncounterable guard cap 2/cycle) verified');
}

console.log('ALL v0.9.63 Summon Resonance tests PASSED!');
