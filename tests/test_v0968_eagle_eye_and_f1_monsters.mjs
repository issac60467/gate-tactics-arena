import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { computeCombatStats, WEAPON_PASSIVES, buildDefaultGambits } from '../web/js/formulas.js';
import { buildHexMap, offsetToCube, coordKey } from '../web/js/hex_engine.js';
import { loadAll90Skills } from '../web/js/skills_talents.js';
import { BattleSession } from '../web/js/combat_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const skillsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/skills/all_90_skills.json'), 'utf8'));
loadAll90Skills(skillsJson.skills);
const hmap = buildHexMap(JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/maps/map_arena_twin_hills.json'), 'utf8')));

let passed = 0;

// Test 1: Bow passive【鷹眼精射】(v0.9.69 stat-independent spatial sniper: +8% acc, dist >= 4 +14% dmg, dist >= 4 & hDiff >= 1 +22% dmg)
{
  assert.ok(WEAPON_PASSIVES.bow.desc.includes('+8%') && WEAPON_PASSIVES.bow.desc.includes('+14%') && WEAPON_PASSIVES.bow.desc.includes('+22%'));
  const bowStats = { STR: 40, AGI: 25, CON: 20, PER: 30, MAG: 10, CHA: 10 };
  const foeStats = { STR: 10, AGI: 10, CON: 60, PER: 10, MAG: 10, CHA: 10 };
  const mkBow = (col, row) => ({
    id: 'archer', name: 'archer', faction: 'ally', col, row, coord: offsetToCube(col, row),
    baseStats: bowStats, effectiveStats: bowStats, derived: { ...computeCombatStats(bowStats), crit_rate: 0 },
    hp: 400, maxHp: 400, shield: 0, ap: 6, apBuckets: [6], specialAp: [], ctb: 0, alive: true,
    weaponType: 'bow', appearance: { weaponType: 'bow' }, equipment: {}, skills: [], gambits: [], cds: {},
  });
  const mkDummy = (col, row) => ({
    id: 'dummy', name: 'dummy', faction: 'enemy', col, row, coord: offsetToCube(col, row),
    baseStats: foeStats, effectiveStats: foeStats, derived: { ...computeCombatStats(foeStats), dodge_pct: 0, block_pct: 0 },
    hp: 9999, maxHp: 9999, shield: 0, ap: 3, apBuckets: [3], specialAp: [], ctb: 500, alive: true,
    weaponType: 'greatsword', appearance: { weaponType: 'greatsword' }, equipment: {}, skills: [], gambits: [], cds: {},
  });
  const shot = { id: 'basic_attack', name: '遠程普攻', kind: 'basic_attack', ap: 0, mp: 0, cd: 0, range: 6, mult: 1.0 };

  // Close range (dist 2, flat): no +14% bonus
  const sessClose = new BattleSession(hmap, [mkBow(4, 4), mkDummy(6, 4)], { rng: () => 0.99 });
  sessClose.rand = () => 0.99;
  const fClose = sessClose.getUnit('dummy'); fClose.hp = 9999; fClose.maxHp = 9999;
  const tA1 = sessClose.map.tiles.get(coordKey(sessClose.getUnit('archer').coord));
  const tF1 = sessClose.map.tiles.get(coordKey(fClose.coord));
  tA1.height = 0; tF1.height = 0;
  sessClose.executeAttack(sessClose.getUnit('archer'), fClose, shot);
  const dmgClose = 9999 - fClose.hp;

  // Long range (dist 4, flat): +14% bonus
  const sessFar = new BattleSession(hmap, [mkBow(2, 4), mkDummy(6, 4)], { rng: () => 0.99 });
  sessFar.rand = () => 0.99;
  const fFar = sessFar.getUnit('dummy'); fFar.hp = 9999; fFar.maxHp = 9999;
  const tA2 = sessFar.map.tiles.get(coordKey(sessFar.getUnit('archer').coord));
  const tF2 = sessFar.map.tiles.get(coordKey(fFar.coord));
  tA2.height = 0; tF2.height = 0;
  sessFar.executeAttack(sessFar.getUnit('archer'), fFar, shot);
  const dmgFar = 9999 - fFar.hp;
  assert.ok(dmgFar > dmgClose, `Expected dist >= 4 dmg (${dmgFar}) > close dmg (${dmgClose})`);

  // Long range + high ground (dist 4, hDiff +1): +22% passive + height mult > flat far dmg
  const sessHigh = new BattleSession(hmap, [mkBow(2, 4), mkDummy(6, 4)], { rng: () => 0.99 });
  sessHigh.rand = () => 0.99;
  const fHigh = sessHigh.getUnit('dummy'); fHigh.hp = 9999; fHigh.maxHp = 9999;
  const tA3 = sessHigh.map.tiles.get(coordKey(sessHigh.getUnit('archer').coord));
  const tF3 = sessHigh.map.tiles.get(coordKey(fHigh.coord));
  tA3.height = 1; tF3.height = 0;
  sessHigh.executeAttack(sessHigh.getUnit('archer'), fHigh, shot);
  const dmgHigh = 9999 - fHigh.hp;
  assert.ok(dmgHigh > dmgFar, `Expected high-ground dist >= 4 dmg (${dmgHigh}) > flat dist >= 4 dmg (${dmgFar})`);
  passed++;
}

// Test 2: Cleaned gambits for sk_405_3 & sk_413_2
{
  const sk405 = skillsJson.skills.find(s => s.id === 'sk_405_3');
  const sk413 = skillsJson.skills.find(s => s.id === 'sk_413_2');
  const g405 = buildDefaultGambits([sk405], 'dps');
  const g413 = buildDefaultGambits([sk413], 'dps');
  assert.ok(g405.length > 0 && g405[0].cond !== 'sk_405_3_covers_caster_or_ally' && g405[0].target === 'self');
  assert.ok(g413.length > 0 && g413[0].cond !== 'sk_413_2_detonation_ready');
  passed++;
}

// Test 3: area1_floor1.json upgraded (11 monsters including wood_archer) + BattleSession auto-applies defSpec once
{
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/monsters/area1_floor1.json'), 'utf8'));
  const arr = Array.isArray(raw) ? raw : raw.monsters;
  assert.equal(arr.length, 11, 'F1 should now have 11 monsters including wood_archer');
  const archer = arr.find(m => m.id === 'wood_archer');
  assert.ok(archer && archer.archetype === 'archer');
  const boar = arr.find(m => m.id === 'mon_boar');
  assert.equal(boar.defSpec, 'heavy_armor');
  const baseDerived = computeCombatStats(boar.stats);
  const sess = new BattleSession(hmap, [{
    id: 'boar', name: boar.name, faction: 'enemy', isMonster: true, defSpec: boar.defSpec,
    col: 8, row: 4, coord: offsetToCube(8, 4),
    baseStats: boar.stats, effectiveStats: boar.stats, derived: { ...baseDerived },
    hp: baseDerived.max_hp, maxHp: baseDerived.max_hp, shield: 0, ap: 3, apBuckets: [3], specialAp: [], ctb: 0, alive: true,
    skills: [], gambits: [], cds: {},
  }], { rng: () => 0.5 });
  const b = sess.getUnit('boar');
  assert.equal(b.derived.phys_def, Math.round(baseDerived.phys_def * 1.85), 'heavy_armor defSpec should apply 1.85x phys_def');
  passed++;
}

console.log(`ALL v0.9.68 TESTS PASSED (${passed}/3)`);
