/**
 * Gate Tactics Arena — Batch C Gambit 2.0 Three-State Second Condition (NONE / AND / OR) Unit Tests
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { PERSONALITIES, STAT_KEYS, normalizeGambitRule, refreshHeroStats } from '../web/js/formulas.js';
import { SKILL_LIBRARY, loadAll90Skills } from '../web/js/skills_talents.js';
import { makeStarterEquipment } from '../web/js/forge_engine.js';
import { BattleSession } from '../web/js/combat_engine.js';
import { encodeArenaShareCode, decodeAndValidateShareCode } from '../web/js/arena_share.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'web', 'data');

const rawSkills = JSON.parse(fs.readFileSync(path.join(DATA, 'skills', 'all_90_skills.json'), 'utf8'));
loadAll90Skills(Array.isArray(rawSkills) ? rawSkills : rawSkills.skills);
const mapCampfire = JSON.parse(fs.readFileSync(path.join(DATA, 'maps', 'map_campfire_rest.json'), 'utf8'));

// 1. normalizeGambitRule three-state normalization (NONE / AND / OR)
{
  const rNone = normalizeGambitRule({ condition: 'enemy_hp_lt_50', logicOp: 'NONE', condition2: 'enemy_staggered' });
  assert.equal(rNone.condition2, undefined);
  assert.equal(rNone.condLogic, undefined);

  const rAnd = normalizeGambitRule({ condition: 'enemy_hp_lt_50', logicOp: 'AND', condition2: 'self_ap_ge_3' });
  assert.equal(rAnd.condLogic, 'and');
  assert.equal(rAnd.condition2, 'self_ap_ge');
  assert.equal(rAnd.params2.min_ap, 3);

  const rOr = normalizeGambitRule({ condition: 'enemy_hp_lt_30', condLogic: 'or', condition2: 'enemy_has_shield' });
  assert.equal(rOr.condLogic, 'or');
  assert.equal(rOr.condition2, 'enemy_has_shield');
}
console.log('PASS [1/4] normalizeGambitRule 3-state (NONE / AND / OR) & legacy param migration');

function makeCombatant(id, faction, col, row, skills, gambits) {
  const h = {
    id, name: id, faction,
    weaponType: 'greatsword', armorClass: 'plate',
    baseStats: { STR: 35, AGI: 25, CON: 35, PER: 25, MAG: 20, CHA: 20 },
    evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
    autoStatCap: Object.fromEntries(STAT_KEYS.map(k => [k, 100])),
    equipment: makeStarterEquipment('greatsword', 'plate'),
    personalities: [PERSONALITIES[0]],
    keystones: [], skillBranches: {},
    behaviorMode: 'vanguard', idleAction: 'guard',
    skills: skills.map(s => ({ ...s })),
    gambits,
  };
  refreshHeroStats(h, false);
  return {
    ...h, col, row, coord: offsetToCube(col, row), facing: faction === 'ally' ? 0 : 3,
    hp: h.derived.max_hp, maxHp: h.derived.max_hp, curMp: 0, maxMp: 0,
    movePoints: h.derived.move_points, boss: false,
  };
}

// 2. Complete 2x2 Truth Tables for AND & OR inside BattleSession.evaluateGambitRuleCondition
{
  const sk = SKILL_LIBRARY.find(s => s.id === 'sk_401_1');
  const a = makeCombatant('A', 'ally', 5, 6, [sk], []);
  const e = makeCombatant('E', 'enemy', 6, 6, [], []);
  const sess = new BattleSession(buildHexMap(mapCampfire), [a, e], { floor: 1, nodeType: 'arena' });
  const ua = sess.getUnit('A');
  const ue = sess.getUnit('E');
  const foes = [ue];
  const allies = [ua];

  const andRule = { enabled: true, skillId: 'sk_401_1', condition: 'enemy_hp_lt_50', condLogic: 'and', condition2: 'enemy_has_shield', target: 'nearest' };
  const orRule = { enabled: true, skillId: 'sk_401_1', condition: 'enemy_hp_lt_50', condLogic: 'or', condition2: 'enemy_has_shield', target: 'nearest' };

  // Case FF: HP=100%, Shield=0
  ue.hp = ue.maxHp; ue.shield = 0;
  assert.equal(sess.evaluateGambitRuleCondition(andRule, ua, ue, foes, allies, sk), false);
  assert.equal(sess.evaluateGambitRuleCondition(orRule, ua, ue, foes, allies, sk), false);

  // Case TF: HP=40%, Shield=0
  ue.hp = Math.round(ue.maxHp * 0.40); ue.shield = 0;
  assert.equal(sess.evaluateGambitRuleCondition(andRule, ua, ue, foes, allies, sk), false);
  assert.equal(sess.evaluateGambitRuleCondition(orRule, ua, ue, foes, allies, sk), true);

  // Case FT: HP=100%, Shield=50
  ue.hp = ue.maxHp; ue.shield = 50;
  assert.equal(sess.evaluateGambitRuleCondition(andRule, ua, ue, foes, allies, sk), false);
  assert.equal(sess.evaluateGambitRuleCondition(orRule, ua, ue, foes, allies, sk), true);

  // Case TT: HP=40%, Shield=50
  ue.hp = Math.round(ue.maxHp * 0.40); ue.shield = 50;
  assert.equal(sess.evaluateGambitRuleCondition(andRule, ua, ue, foes, allies, sk), true);
  assert.equal(sess.evaluateGambitRuleCondition(orRule, ua, ue, foes, allies, sk), true);
}
console.log('PASS [2/4] Complete 2x2 truth tables for AND & OR verified');

// 3. Bugfix verification: reserve_ap_* paired with AND condition2 must NOT bypass condition2!
{
  const sk2Ap = SKILL_LIBRARY.find(s => s.id === 'sk_402_2'); // 2 AP 重踏
  const rule = {
    enabled: true,
    skillId: 'sk_402_2',
    condition: 'reserve_ap_skill',
    condLogic: 'and',
    condition2: 'enemy_has_shield',
    target: 'nearest',
  };

  // Subcase A: 3 AP, enemy has NO shield -> AND condition2 is FALSE -> must NOT cast sk_402_2!
  const sessNoShield = new BattleSession(
    buildHexMap(mapCampfire),
    [makeCombatant('A3', 'ally', 3, 6, [sk2Ap], [rule]), makeCombatant('E3', 'enemy', 4, 6, [], [])],
    { floor: 1, nodeType: 'arena' }
  );
  const ua1 = sessNoShield.getUnit('A3');
  const ue1 = sessNoShield.getUnit('E3');
  sessNoShield.grantUniversalAp(ua1, 3);
  ue1.shield = 0;
  sessNoShield.runUnitAI(ua1);
  assert.equal(ua1.cds.sk_402_2 || 0, 0, 'reserve_ap_skill AND enemy_has_shield must NOT fire when shield == 0');

  // Subcase B: 3 AP, enemy HAS shield = 80 -> both conditions TRUE -> MUST cast sk_402_2!
  const sessWithShield = new BattleSession(
    buildHexMap(mapCampfire),
    [makeCombatant('A3', 'ally', 3, 6, [sk2Ap], [rule]), makeCombatant('E3', 'enemy', 4, 6, [], [])],
    { floor: 1, nodeType: 'arena' }
  );
  const ua2 = sessWithShield.getUnit('A3');
  const ue2 = sessWithShield.getUnit('E3');
  sessWithShield.grantUniversalAp(ua2, 3);
  ue2.shield = 80;
  sessWithShield.runUnitAI(ua2);
  assert.ok((ua2.cds.sk_402_2 || 0) > 0, 'reserve_ap_skill AND enemy_has_shield MUST fire when shield > 0 & AP >= 2');
}
console.log('PASS [3/4] reserve_ap_* + AND condition2 strictly respects second tactical condition');

// 4. < 3 KB Share-Code roundtrip preserves condLogic (and/or), condition2 & params2
{
  const members = Array.from({ length: 5 }, (_, i) => ({
    name: `隊員${i + 1}`,
    role: '戰刃',
    weaponType: 'greatsword',
    armorClass: 'plate',
    behaviorMode: 'vanguard',
    stats: { STR: 45, AGI: 25, CON: 35, PER: 20, MAG: 15, CHA: 15 },
    personalities: [PERSONALITIES[0].name],
    keystones: ['ks_str'],
    skillIds: ['sk_401_1'],
    skillBranches: {},
    gambits: [
      {
        enabled: true,
        skillId: 'sk_401_1',
        condition: 'enemy_hp_lt_50',
        condLogic: i % 2 === 0 ? 'and' : 'or',
        condition2: 'self_ap_ge',
        params2: { min_ap: 3 },
        target: 'nearest',
      },
    ],
  }));
  const code = encodeArenaShareCode({ floor: 1, name: '雙條件測試團', policy: 'balanced', tempo: 'steady', gearTier: 1, members });
  assert.ok(code.length < 3072, `Share code must stay < 3 KB (got ${code.length} bytes)`);
  const dec = decodeAndValidateShareCode(code);
  assert.equal(dec.members[0].gambits[0].condLogic, 'and');
  assert.equal(dec.members[0].gambits[0].condition2, 'self_ap_ge');
  assert.equal(dec.members[0].gambits[0].params2.min_ap, 3);
  assert.equal(dec.members[1].gambits[0].condLogic, 'or');
}
console.log('PASS [4/4] < 3 KB Share-Code roundtrip preserves condLogic (and/or), condition2 & params2');
console.log('ALL Batch C Gambit 2.0 (NONE / AND / OR) tests PASSED!');
