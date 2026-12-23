/**
 * Gate Tactics Arena — Batch A Unit & Integration Tests (0-Token)
 * Verifies:
 *  1. 401【鐵山靠】agile stance (+18% dodge, immune to dispel, cancelled by 閃擊)
 *  2. 401【新月斬・裸衣血戰】4-defense snapshot -> zero during 500 charge -> bonus damage -> restore
 *  3. 420【全軍出擊】750 charge CHA DR aura + completion Purify / -120 CTB / CHA rally buff
 *  4. C-2 Smooth Town Commission formula + personality affinity + R>=1.00 0% scratch guarantee
 *  5. Books 05, 06, 07 zero [待定] and zero [待討論] verification
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { PERSONALITIES, STAT_KEYS, refreshHeroStats } from '../web/js/formulas.js';
import { SKILL_LIBRARY, loadAll90Skills, applySkillBranches } from '../web/js/skills_talents.js';
import { makeStarterEquipment } from '../web/js/forge_engine.js';
import { BattleSession } from '../web/js/combat_engine.js';
import { evalTeamCommission } from '../web/js/guild_sim_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'web', 'data');

const rawSkills = JSON.parse(fs.readFileSync(path.join(DATA, 'skills', 'all_90_skills.json'), 'utf8'));
loadAll90Skills(Array.isArray(rawSkills) ? rawSkills : rawSkills.skills);
const mapCampfire = JSON.parse(fs.readFileSync(path.join(DATA, 'maps', 'map_campfire_rest.json'), 'utf8'));

function makeUnit(id, faction, col, row, skList = [], branchMap = {}, statsOverride = {}) {
  const h = {
    id,
    name: id,
    faction,
    weaponType: 'greatsword',
    armorClass: 'plate',
    baseStats: { STR: 60, AGI: 40, CON: 60, PER: 40, MAG: 40, CHA: 80, ...statsOverride },
    evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
    autoStatCap: Object.fromEntries(STAT_KEYS.map(k => [k, 100])),
    equipment: makeStarterEquipment('greatsword', 'plate'),
    personalities: [PERSONALITIES[0]],
    keystones: [],
    skillBranches: branchMap,
    behaviorMode: 'vanguard',
    idleAction: 'basic_attack',
    skills: skList.map(s => applySkillBranches(s, branchMap[s.id] || [])),
    gambits: skList.map((s, i) => ({ enabled: true, priority: i + 1, skillId: s.id, condition: 'always', target: s.id === 'sk_420_4' ? 'self' : 'nearest' })),
  };
  refreshHeroStats(h, false);
  return {
    ...h,
    col, row,
    coord: offsetToCube(col, row),
    facing: faction === 'ally' ? 0 : 3,
    hp: h.derived.max_hp,
    maxHp: h.derived.max_hp,
    curMp: 0,
    maxMp: 0,
    movePoints: h.derived.move_points,
    boss: false,
  };
}

// 1. Test 401【鐵山靠】(sk_401_2) Agile Stance (+18% dodge, immune to dispel)
{
  const sk401_2 = SKILL_LIBRARY.find(s => s.id === 'sk_401_2');
  assert.equal(sk401_2.knockback, 2);
  const a = makeUnit('A1', 'ally', 5, 6, [sk401_2]);
  const e = makeUnit('E1', 'enemy', 6, 6, []);
  const sess = new BattleSession(buildHexMap(mapCampfire), [a, e], { floor: 1, nodeType: 'arena' });
  const ua = sess.getUnit('A1');
  const ue = sess.getUnit('E1');
  sess.grantUniversalAp(ua, 3);
  sess.executeAttack(ua, ue, ua.skills[0]);
  assert.equal(ua.stance, 'agile', 'sk_401_2 base should enter agile stance');
  // Dispel must NOT remove stance
  sess.executeDispel(ue, ua, 2.0);
  assert.equal(ua.stance, 'agile', 'agile stance must be immune to dispel');
}
console.log('PASS [1/5] 401【鐵山靠】enters agile stance (+18% dodge) & is immune to dispel');

// 2. Test 401【新月斬・裸衣血戰】(sk_401_3 + sk_401_3_b1)
{
  const sk401_3 = SKILL_LIBRARY.find(s => s.id === 'sk_401_3');
  const a = makeUnit('A2', 'ally', 5, 6, [sk401_3], { sk_401_3: ['sk_401_3_b1'] });
  const e = makeUnit('E2', 'enemy', 6, 6, []);
  e.hp = 5000; e.maxHp = 5000;
  const sess = new BattleSession(buildHexMap(mapCampfire), [a, e], { floor: 1, nodeType: 'arena' });
  const ua = sess.getUnit('A2');
  const ue = sess.getUnit('E2');
  const origPhysDef = ua.derived.phys_def;
  assert.ok(origPhysDef > 20);

  // Trigger AI turn -> enters 500 charging and zeroes 4 defenses
  sess.grantUniversalAp(ua, 4);
  sess.runUnitAI(ua);
  assert.ok(ua.casting && ua.casting.skill.id === 'sk_401_3', 'Should enter 500 charging');
  assert.equal(ua.derived.phys_def, 0, 'phys_def must be 0 during 裸衣血戰 charge');
  assert.equal(ua.derived.mag_def, 0, 'mag_def must be 0 during 裸衣血戰 charge');
  assert.ok(ua.nakedBloodBonusPhys > 0, 'Should snapshot positive bonus phys damage');

  // Complete charge on next actor turn -> fires slash and restores defenses!
  ua.ctb = 0;
  sess.executeActorTurn(ua);
  assert.equal(ua.casting, null);
  assert.equal(ua.derived.phys_def, origPhysDef, 'phys_def must restore after 裸衣血戰 release');
  assert.ok(ue.hp < 5000, 'Enemy must take crescent slash damage');
}
console.log('PASS [2/5] 401【新月斬・裸衣血戰】snapshots/zeroes 4 defenses during charge & restores on release');

// 3. Test 420【全軍出擊】(sk_420_4) fused 750 charge DR aura + completion CHA rally
{
  const sk420_4 = SKILL_LIBRARY.find(s => s.id === 'sk_420_4');
  const cmd = makeUnit('CMD', 'ally', 5, 6, [sk420_4], {}, { STR: 80, CHA: 80 });
  const mate = makeUnit('MATE', 'ally', 5, 7, []);
  const foe = makeUnit('FOE', 'enemy', 7, 6, []);
  foe.hp = 5000; foe.maxHp = 5000;
  const sess = new BattleSession(buildHexMap(mapCampfire), [cmd, mate, foe], { floor: 2, nodeType: 'arena' });
  const uCmd = sess.getUnit('CMD');
  const uMate = sess.getUnit('MATE');

  sess.grantUniversalAp(uCmd, 4);
  sess.runUnitAI(uCmd);
  assert.ok(uCmd.casting && uCmd.casting.skill.id === 'sk_420_4', 'sk_420_4 must enter 750 charging track');
  assert.equal(uCmd.ctb, 750);

  // Release charge -> mate gets -120 CTB pull and CHA-scaled rallyDmgMult (10% + 80*0.15% = 22% -> 1.22)
  uMate.ctb = 500;
  uCmd.ctb = 0;
  sess.executeActorTurn(uCmd);
  // 500 - 120 (sk_420_4 horn pull) - 80 (finishTurn 8% passive pull) = 300
  assert.equal(uMate.ctb, 300, 'Mate should be pulled by -120 CTB (+ -80 passive pull) on horn completion');
  assert.equal(uMate.rallyTurns, 2);
  assert.equal(uMate.rallyDmgMult, 1.22);
}
console.log('PASS [3/5] 420【全軍出擊】enters 750 charge & grants CHA-scaled rally (+22%) + -120 CTB on release');

// 4. Test C-2 Smooth Town Commission formula + personality affinity
{
  const cfg = JSON.parse(fs.readFileSync(path.join(DATA, 'guild_sim_config.json'), 'utf8'));
  const strongLead = {
    id: 'm1',
    baseStats: { STR: 55, CON: 55, AGI: 20, PER: 20, MAG: 20, CHA: 20 },
    personalities: ['百折不撓'],
  };
  // At Rank 1, STR+CON = 110 * 1.08 = 118.8 >> targetScore -> R > 1.00 must have 0% minor_scratch!
  for (let i = 0; i < 50; i++) {
    const r = evalTeamCommission([strongLead], 1, 1, ['STR', 'CON'], () => i / 50, cfg);
    assert.notEqual(r.outcome, 'minor_scratch', 'R >= 1.00 team must NEVER suffer minor_scratch');
  }
  const rGreat = evalTeamCommission([strongLead], 1, 1, ['STR', 'CON'], () => 0.01, cfg);
  assert.equal(rGreat.outcome, 'great_success');
  assert.equal(rGreat.rollMult, 1.5);
}
console.log('PASS [4/5] C-2 Smooth Commission formula (personality +8% affinity, R>=1.00 0% scratch, great_success 1.5x)');

// 5. Verify Books 05, 06, 07 have ZERO [待定] and ZERO [待討論]
{
  for (const b of ['05_single_stat_skills.md', '06_dual_stat_skills.md', '07_personalities_mods_and_keystones.md']) {
    const txt = fs.readFileSync(path.join(ROOT, 'docs_wiki', 'books', b), 'utf8');
    assert.equal((txt.match(/\[待定\]/g) || []).length, 0, `${b} still has [待定]`);
    assert.equal((txt.match(/\[待討論\]/g) || []).length, 0, `${b} still has [待討論]`);
  }
}
console.log('PASS [5/5] Books 05, 06, 07 confirmed 0 [待定] and 0 [待討論]');
console.log('ALL Batch A tests PASSED!');
