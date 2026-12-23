/**
 * Gate Tactics Arena — Zone_02~Zone_06 Full Regression Test (0-Token)
 * Covers:
 *  1. 90/90 skills schema & pure-AP sanity (no legacy mpCost / 調息)
 *  2. 21 keystones, 15 422 universal modules, 45 personalities (0 NaN stats)
 *  3. Real 5v5 BattleSession stress across all 90 skills + F1 Boss + F2 Bosses
 *  4. All 20 exploration events (0 legacy mp_pct) & F1/F2 monster pools
 *  5. SKILL_VFX_MAP integrity
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import {
  PERSONALITIES,
  STAT_KEYS,
  buildBehaviorPresetGambits,
  refreshHeroStats,
  computeCombatStats,
} from '../web/js/formulas.js';
import {
  SKILL_LIBRARY,
  CORE_KEYSTONES,
  UNIVERSAL_422_MODULES,
  loadAll90Skills,
} from '../web/js/skills_talents.js';
import { makeStarterEquipment } from '../web/js/forge_engine.js';
import { BattleSession } from '../web/js/combat_engine.js';
import { SKILL_VFX_MAP } from '../web/js/skill_vfx_map.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'web', 'data');

// 1. Load & verify all 90 skills
const rawSkills = JSON.parse(fs.readFileSync(path.join(DATA, 'skills', 'all_90_skills.json'), 'utf8'));
const skillArr = Array.isArray(rawSkills) ? rawSkills : rawSkills.skills;
loadAll90Skills(skillArr);
assert.equal(SKILL_LIBRARY.length, 90, `Expected 90 skills, got ${SKILL_LIBRARY.length}`);

for (const sk of SKILL_LIBRARY) {
  assert.ok(sk.id && sk.name, `Skill missing id/name: ${JSON.stringify(sk)}`);
  assert.ok(Number.isFinite(Number(sk.apCost ?? 1)), `Invalid apCost on ${sk.id}`);
  assert.ok(Number.isFinite(Number(sk.cooldown ?? 0)), `Invalid cooldown on ${sk.id}`);
  assert.ok(!sk.name.includes('調息'), `Legacy 調息 found in ${sk.id}`);
}
console.log('PASS [1/5] 90/90 skills schema & pure-AP check');

// 2. Verify 21 keystones, 15 422 modules, 45 personalities (no NaN)
assert.equal(CORE_KEYSTONES.length, 21, `Expected 21 keystones, got ${CORE_KEYSTONES.length}`);
assert.equal(UNIVERSAL_422_MODULES.length, 15, `Expected 15 422 modules, got ${UNIVERSAL_422_MODULES.length}`);
assert.ok(PERSONALITIES.length >= 45, `Expected >= 45 personalities, got ${PERSONALITIES.length}`);

for (const p of PERSONALITIES) {
  const h = {
    id: `pers_${p.id || p.name}`,
    name: p.name,
    faction: 'ally',
    weaponType: 'greatsword',
    armorClass: 'plate',
    baseStats: { STR: 40, AGI: 30, CON: 40, PER: 30, MAG: 30, CHA: 30 },
    evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
    equipment: makeStarterEquipment('greatsword', 'plate'),
    personalities: [p],
    keystones: [],
    skillBranches: {},
    skills: [],
    gambits: [],
  };
  refreshHeroStats(h, false);
  for (const [k, v] of Object.entries(h.derived)) {
    if (typeof v === 'number') {
      assert.ok(Number.isFinite(v), `Non-finite derived.${k} for personality ${p.name}: ${v}`);
    }
  }
}
console.log(`PASS [2/5] 21 keystones, 15 422 modules, ${PERSONALITIES.length} personalities (0 NaN)`);

// Helper to create test combatant with specific skills
function makeHero(id, faction, skills, col, row, ksId = null) {
  const wt = skills.some(s => s.category === '遠程戰技') ? 'bow'
    : skills.some(s => s.id === 'sk_403_1') ? 'dagger'
    : skills.some(s => s.id === 'sk_402_4') ? 'shield_sword'
    : 'greatsword';
  const h = {
    id,
    name: id,
    faction,
    weaponType: wt,
    armorClass: wt === 'bow' || wt === 'dagger' ? 'leather' : 'plate',
    baseStats: { STR: 55, AGI: 50, CON: 55, PER: 50, MAG: 55, CHA: 50 },
    evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
    autoStatCap: Object.fromEntries(STAT_KEYS.map(k => [k, 100])),
    equipment: makeStarterEquipment(wt, 'plate'),
    personalities: [PERSONALITIES[0]],
    keystones: ksId ? [ksId] : [],
    skillBranches: {},
    behaviorMode: wt === 'bow' ? 'snipe' : 'vanguard',
    idleAction: 'basic_attack',
    skills: skills.map(s => ({ ...s })),
    gambits: buildBehaviorPresetGambits(skills, wt === 'bow' ? 'snipe' : 'vanguard'),
  };
  refreshHeroStats(h, false);
  return {
    ...h,
    col, row,
    coord: offsetToCube(col, row),
    facing: faction === 'ally' ? 0 : 3,
    hp: h.derived.max_hp,
    maxHp: h.derived.max_hp,
    curMp: h.derived.max_mp,
    maxMp: h.derived.max_mp,
    movePoints: h.derived.move_points,
    boss: false,
  };
}

// 3. Stress-test all 90 skills + all 21 keystones across 9 real 5v5 battles + F1/F2 Bosses
const mapCampfire = JSON.parse(fs.readFileSync(path.join(DATA, 'maps', 'map_campfire_rest.json'), 'utf8'));
const leftPos = [[5, 6], [5, 5], [5, 7], [4, 5], [4, 7]];
const rightPos = [[9, 6], [9, 5], [9, 7], [10, 5], [10, 7]];

for (let b = 0; b < 9; b++) {
  const allies = [];
  const enemies = [];
  for (let i = 0; i < 5; i++) {
    const aIdx = (b * 10 + i * 2) % 90;
    const eIdx = (b * 10 + i * 2 + 1) % 90;
    const ksA = CORE_KEYSTONES[(b * 5 + i) % CORE_KEYSTONES.length].id;
    const ksE = CORE_KEYSTONES[(b * 5 + i + 10) % CORE_KEYSTONES.length].id;
    allies.push(makeHero(`A_${b}_${i}`, 'ally', [SKILL_LIBRARY[aIdx], SKILL_LIBRARY[(aIdx + 30) % 90]], leftPos[i][0], leftPos[i][1], ksA));
    enemies.push(makeHero(`E_${b}_${i}`, 'enemy', [SKILL_LIBRARY[eIdx], SKILL_LIBRARY[(eIdx + 60) % 90]], rightPos[i][0], rightPos[i][1], ksE));
  }
  const sess = new BattleSession(buildHexMap(mapCampfire), [...allies, ...enemies], {
    floor: 2, stageLabel: `reg_90sk_${b}`, nodeType: 'arena',
  });
  let steps = 0;
  while (!sess.winner && steps++ < 120) {
    sess.stepTurn();
    for (const u of sess.units) {
      assert.ok(Number.isFinite(u.hp), `NaN hp on ${u.id} at battle ${b} step ${steps}`);
      assert.ok(Number.isFinite(u.ctb ?? 0), `NaN ctb on ${u.id} at battle ${b} step ${steps}`);
    }
  }
}

// Boss regression (F1 Boss + F2 Bosses)
const f1Mons = JSON.parse(fs.readFileSync(path.join(DATA, 'monsters', 'area1_floor1.json'), 'utf8')).monsters;
const f2Mons = JSON.parse(fs.readFileSync(path.join(DATA, 'monsters', 'area1_floor2.json'), 'utf8')).monsters;
const bossCases = [
  { floor: 1, db: f1Mons, ids: ['boss_oathwood_mad_dog', 'v1_knight_boar', 'mon_axolotl'] },
  { floor: 2, db: f2Mons, ids: ['boss_pig_duke', 'construction_axolotl', 'bar_dog'] },
  { floor: 2, db: f2Mons, ids: ['boss_wave_bear', 'blood_chihuahua', 'glass_cat'] },
];
for (const bc of bossCases) {
  const allies = leftPos.map((p, i) => makeHero(`BA_${i}`, 'ally', [SKILL_LIBRARY[i * 5], SKILL_LIBRARY[i * 5 + 1]], p[0], p[1]));
  const enemies = bc.ids.map((eid, i) => {
    const tpl = bc.db.find(m => m.id === eid);
    assert.ok(tpl, `Missing monster ${eid}`);
    const derived = computeCombatStats(tpl.stats);
    if (tpl.hp_mult) derived.max_hp = Math.round(derived.max_hp * tpl.hp_mult);
    return {
      id: `B_${eid}_${i}`, monsterId: eid, name: tpl.name, faction: 'enemy',
      tier: tpl.tier || 'normal', boss: tpl.tier === 'boss',
      baseStats: { ...tpl.stats }, derived,
      hp: derived.max_hp, maxHp: derived.max_hp,
      curMp: derived.max_mp, maxMp: derived.max_mp,
      movePoints: derived.move_points,
      col: rightPos[i][0], row: rightPos[i][1],
      coord: offsetToCube(rightPos[i][0], rightPos[i][1]),
      facing: 3, skills: (tpl.skills || []).map(s => ({ ...s })),
      personalities: [], traits: tpl.traits || [], race_trait: tpl.race_trait || null,
    };
  });
  const sess = new BattleSession(buildHexMap(mapCampfire), [...allies, ...enemies], {
    floor: bc.floor, stageLabel: `boss_reg_${bc.ids[0]}`, nodeType: 'boss',
  });
  let steps = 0;
  while (!sess.winner && steps++ < 150) {
    sess.stepTurn();
    for (const u of sess.units) {
      assert.ok(Number.isFinite(u.hp), `NaN hp in boss battle ${bc.ids[0]}`);
    }
  }
}
console.log('PASS [3/5] 9x 5v5 90-skill/21-keystone battles + 3 F1/F2 Boss battles (0 errors, 0 NaN)');

// 4. All 20 exploration events check (0 legacy mp_pct)
const manifest = JSON.parse(fs.readFileSync(path.join(DATA, 'events', 'manifest.json'), 'utf8'));
const evtFiles = manifest.files || manifest.events || [];
assert.ok(evtFiles.length >= 20, `Expected >= 20 events in manifest, got ${evtFiles.length}`);
for (const rel of evtFiles) {
  const relPath = typeof rel === 'string' ? rel : (rel.path || rel.file);
  const full = relPath.startsWith('data/') ? path.join(ROOT, 'web', relPath) : path.join(DATA, 'events', relPath);
  const raw = fs.readFileSync(full, 'utf8');
  assert.ok(!raw.includes('mp_pct'), `Legacy mp_pct found in event ${relPath}`);
  const ev = JSON.parse(raw);
  const opts = ev.options || ev.choices || [];
  assert.ok((ev.event_id || ev.id) && ev.title && (opts.length >= 2 || ev.special_handler), `Invalid event schema: ${relPath}`);
}
console.log(`PASS [4/5] ${evtFiles.length} exploration events verified (0 legacy mp_pct)`);

// 5. SKILL_VFX_MAP integrity
const vfxKeys = Object.keys(SKILL_VFX_MAP);
assert.ok(vfxKeys.length >= 30, `Expected >= 30 VFX entries, got ${vfxKeys.length}`);
for (const k of vfxKeys) {
  const v = SKILL_VFX_MAP[k];
  assert.ok(v.shape && v.color && v.duration > 0, `Invalid VFX entry for ${k}`);
}
console.log(`PASS [5/5] SKILL_VFX_MAP (${vfxKeys.length} entries) integrity verified`);
console.log('ALL Zone_02~Zone_06 regression tests PASSED!');
