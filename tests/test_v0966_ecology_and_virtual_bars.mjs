import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { computeCombatStats, WEAPON_PASSIVES } from '../web/js/formulas.js';
import { SPECIAL_AFFIXES } from '../web/js/forge_engine.js';
import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { loadAll90Skills } from '../web/js/skills_talents.js';
import { BattleSession } from '../web/js/combat_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const skillsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/skills/all_90_skills.json'), 'utf8'));
loadAll90Skills(skillsJson.skills);
const skillMap = new Map(skillsJson.skills.map(s => [s.id, s]));
const hmap = buildHexMap(JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/maps/map_arena_twin_hills.json'), 'utf8')));

function mkUnit(id, faction, col, row, stats, weaponType = 'staff', skills = [], equipment = {}) {
  const d = computeCombatStats(stats);
  return {
    id, name: id, faction, col, row, coord: offsetToCube(col, row),
    baseStats: { ...stats }, effectiveStats: { ...stats }, derived: { ...d },
    hp: d.max_hp, maxHp: d.max_hp, shield: 0, ap: 6, apBuckets: [6], specialAp: [],
    ctb: 0, alive: true, weaponType, appearance: { weaponType }, equipment,
    skills, gambits: [], cds: {}, behaviorMode: 'tactical',
  };
}

let passed = 0;

// Test 1: Dual-track cast speed uses max(MAG, CHA) and does NOT inflate cycleClock avgSpd
{
  const mage = mkUnit('mage', 'ally', 2, 4, { STR: 10, AGI: 10, CON: 20, PER: 20, MAG: 70, CHA: 10 }, 'staff', [skillMap.get('sk_405_1')]);
  const foe = mkUnit('foe', 'enemy', 6, 4, { STR: 30, AGI: 30, CON: 30, PER: 20, MAG: 10, CHA: 10 }, 'greatsword', []);
  const sess = new BattleSession(hmap, [mage, foe], { rng: () => 0.5 });
  const m = sess.getUnit('mage');
  const normalSpd = sess.effectiveSpeed(m);
  m.casting = { skill: { id: 'sk_406_5', kind: 'utility_spell', ap: 2, casting_track: 500 }, targetId: m.id, traveled: 0, isHealCast: true, origAp: 2, origCastTrack: 500 };
  const castSpd = sess.getTrackSpeed(m);
  assert.ok(castSpd > normalSpd + 150, `Expected castSpd (${castSpd}) >> normalSpd (${normalSpd})`);
  assert.equal(sess.effectiveSpeed(m), normalSpd, 'effectiveSpeed (used by cycleClock avgSpd) must stay untouched');
  passed++;
}

// Test 2: sk_406_5 生命禱言 specs (500 cast track, 0.22 heal_base_mult, purify 1, 50% overflow shield) & Staff passive boost
{
  const sk = skillMap.get('sk_406_5');
  assert.equal(sk.casting_track, 500);
  assert.equal(sk.heal_base_mult, 0.22);
  assert.equal(sk.prayer_purify, 1);
  assert.equal(sk.prayer_overflow_shield_pct, 0.5);
  assert.ok(WEAPON_PASSIVES.bow.name === '鷹眼精射');
  assert.ok(SPECIAL_AFFIXES.some(a => a.id === 'aff_strong_bow' && a.tier === 'strong' && a.weapons.includes('bow')));
  passed++;
}

// Test 3: sk_405_3 奧術超載 self-buff & sk_413_2 寒冰稜鏡 immediate ice dmg + enemy reflect + secondary nova
{
  const sk405 = skillMap.get('sk_405_3');
  assert.equal(sk405.name, '奧術超載');
  assert.equal(sk405.self_only, true);
  const mage = mkUnit('mage', 'ally', 3, 4, { STR: 10, AGI: 20, CON: 20, PER: 35, MAG: 50, CHA: 15 }, 'staff', [sk405, skillMap.get('sk_413_2')]);
  const foe = mkUnit('foe', 'enemy', 4, 4, { STR: 40, AGI: 20, CON: 30, PER: 20, MAG: 10, CHA: 10 }, 'greatsword', []);
  const sess = new BattleSession(hmap, [mage, foe], { rng: () => 0.5 });
  const m = sess.getUnit('mage');
  const f = sess.getUnit('foe');
  const hpBefore = f.hp;
  sess.castSelfBuff(m, { ...skillMap.get('sk_413_2'), _aimCoord: m.coord });
  assert.ok(f.hp < hpBefore, 'Placing Ice Prism should immediately deal 0.65x ice damage to adjacent enemy');
  const mHpBefore = m.hp;
  const fHpBeforeReflect = f.hp;
  sess.executeAttack(f, m, { id: 'basic_attack', name: '普攻', kind: 'basic_attack', ap: 1, mp: 0, cd: 0, range: 1, mult: 1.0 });
  assert.equal(m.hp, mHpBefore, 'Ice Prism should intercept and protect target from reflected attack');
  assert.ok(f.hp < fHpBeforeReflect, 'Enemy attacker should suffer reflected damage + secondary ice nova');
  passed++;
}

// Test 4: Fixed-speed ground zone virtual CTB expiration & hidden debuff pool decay bar (coexisting with resistance)
{
  const mage = mkUnit('mage', 'ally', 2, 4, { STR: 10, AGI: 20, CON: 20, PER: 20, MAG: 50, CHA: 20 }, 'staff', []);
  const foe = mkUnit('foe', 'enemy', 5, 4, { STR: 30, AGI: 20, CON: 30, PER: 20, MAG: 10, CHA: 10 }, 'greatsword', []);
  const sess = new BattleSession(hmap, [mage, foe], { rng: () => 0.5 });
  const m = sess.getUnit('mage');
  const f = sess.getUnit('foe');
  sess.placeGroundZone(m, 'thunder_jail', f.coord, 2, 1, 100);
  sess.placeGroundZone(m, 'sanctuary', m.coord, 1, 1, 100);
  const tj = sess.groundZones.find(z => z.kind === 'thunder_jail');
  const sc = sess.groundZones.find(z => z.kind === 'sanctuary');
  assert.equal(tj.ctbSpeed, 280);
  assert.equal(sc.ctbSpeed, 150);
  // Advance 4.0 time units: thunder_jail loses 1120 (>1000 -> expires), sanctuary loses 600 (<1000 -> remains)
  sess.tickGroundZoneVirtualBars(4.0);
  assert.ok(!sess.groundZones.some(z => z.kind === 'thunder_jail'), 'Fast zone (280) should expire after dt=4.0');
  assert.ok(sess.groundZones.some(z => z.kind === 'sanctuary'), 'Slow zone (150) should remain after dt=4.0');
  // Hidden debuff pool bar: speed 200, track 500 -> dt=2.5 ticks once (-10 flat)
  sess.applyDebuffPool(m, f, 'weaken', 'magic', 1.0);
  const initCur = f.debuffPools.weaken.cur;
  sess.tickHiddenPoolBars(2.5);
  assert.equal(f.debuffPools.weaken.cur, initCur - 10, 'Hidden pool bar should decay exactly -10 after dt=2.5 (500 track at spd 200)');
  passed++;
}

console.log(`ALL v0.9.66 TESTS PASSED (${passed}/4)`);
