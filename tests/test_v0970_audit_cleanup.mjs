import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { computeCombatStats, GAMBIT_COND_CATALOG } from '../web/js/formulas.js';
import { getLoadoutCap } from '../web/js/player_legality.js';
import { loadAll90Skills, getMaxSkillWeight, applySkillBranches } from '../web/js/skills_talents.js';
import { buildHexMap, offsetToCube, coordKey } from '../web/js/hex_engine.js';
import { BattleSession } from '../web/js/combat_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const skillsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/skills/all_90_skills.json'), 'utf8'));
loadAll90Skills(skillsJson.skills);
const hmap = buildHexMap(JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/maps/map_arena_twin_hills.json'), 'utf8')));

let passed = 0;

// Test 1: getMaxSkillWeight === getLoadoutCap across all naked stat sums
{
  for (const sum of [110, 145, 150, 165, 225, 300, 365]) {
    const hero = { baseStats: { STR: sum - 50, AGI: 10, CON: 10, PER: 10, MAG: 10, CHA: 10 } };
    assert.equal(getMaxSkillWeight(hero), getLoadoutCap(sum), `Weight cap mismatch at sum=${sum}`);
  }
  passed++;
}

// Test 2: applySkillBranches forwards ALL 90 skills' branch mod keys (zero dropped flags!)
{
  const TRANSFORMED = new Set([
    'multBonus', 'multAdd', 'multOverride', 'cdDelta', 'cdOverride', 'base_cd_override',
    'apDelta', 'apOverride', 'rangeOverride', 'rangeBonus', 'knockbackBonus', 'knockbackOverride',
    'aoeRadiusOverride', 'stunOverride', 'aoeCenterSelf', 'arcOverride', 'castTrackDelta',
    'castTrackOverride', 'purifyKOverride', 'frostBonusTurns', 'shieldBonus',
  ]);
  for (const sk of skillsJson.skills) {
    for (const br of (sk.branches || [])) {
      const applied = applySkillBranches(sk, [br.id]);
      for (const mk of Object.keys(br.mod || {})) {
        if (!TRANSFORMED.has(mk)) {
          assert.notEqual(applied[mk], undefined, `Branch flag ${sk.id}/${br.id}:${mk} was dropped by applySkillBranches`);
        }
      }
    }
  }
  passed++;
}

// Test 3: 0 orphan Gambit conditions in GAMBIT_COND_CATALOG
{
  const fmSrc = fs.readFileSync(path.join(ROOT, 'web/js/formulas.js'), 'utf8');
  const orphans = Object.keys(GAMBIT_COND_CATALOG).filter(ck => fmSrc.split(ck).length <= 2);
  assert.deepEqual(orphans, [], `Unexpected orphan gambit conditions: ${orphans.join(', ')}`);
  passed++;
}

// Test 4: ks_str_per【一箭穿心】stance break + fragile durability -1 + wall-pin physicalRoot
{
  const aStats = { STR: 65, AGI: 25, CON: 25, PER: 60, MAG: 10, CHA: 10 };
  const fStats = { STR: 15, AGI: 15, CON: 40, PER: 15, MAG: 10, CHA: 10 }; // ΔSTR = +50 -> 100% prob!
  const archer = {
    id: 'archer', name: 'archer', faction: 'ally', col: 11, row: 4, coord: offsetToCube(11, 4),
    baseStats: aStats, effectiveStats: aStats, derived: computeCombatStats(aStats),
    hp: 400, maxHp: 400, shield: 0, ap: 6, apBuckets: [6], specialAp: [], ctb: 0, alive: true,
    weaponType: 'bow', appearance: { weaponType: 'bow' }, equipment: {}, keystones: ['ks_str_per'],
    skills: [], gambits: [], cds: {},
  };
  const foe = {
    id: 'foe', name: 'foe', faction: 'enemy', col: 14, row: 4, coord: offsetToCube(14, 4), // col 14 right against east map edge!
    baseStats: fStats, effectiveStats: fStats, derived: { ...computeCombatStats(fStats), dodge_pct: 0, block_pct: 0 },
    hp: 2000, maxHp: 2000, shield: 0, ap: 3, apBuckets: [3], specialAp: [], ctb: 500, alive: true,
    weaponType: 'shield_sword', appearance: { weaponType: 'shield_sword' }, equipment: {},
    stance: 'guard', skills: [], gambits: [], cds: {},
  };
  const sess = new BattleSession(hmap, [archer, foe], { rng: () => 0.5 });
  const a = sess.getUnit('archer');
  const f = sess.getUnit('foe');
  f.stance = 'guard';
  const fTile = sess.map.tiles.get(coordKey(f.coord));
  fTile.terrain = 'fragile';
  fTile.durability = 3;
  const heavyArrow = { id: 'sk_407_1', name: '破陣弩', kind: 'attack_skill', ap: 2, mp: 0, cd: 2, range: 5, direct: true, mult: 1.2, knockback: 2 };
  sess.executeAttack(a, f, heavyArrow);
  assert.equal(f.stance, null, 'ks_str_per should trigger 重矢破勢 and clear target stance');
  assert.equal(fTile.durability, 2, 'ks_str_per should damage fragile platform durability by 1');
  assert.equal(f.physicalRoot, 1, 'ks_str_per should trigger 貫穿釘擊 physicalRoot=1 on wall collision');
  passed++;
}

console.log(`ALL v0.9.70 AUDIT CLEANUP TESTS PASSED (${passed}/4)`);
