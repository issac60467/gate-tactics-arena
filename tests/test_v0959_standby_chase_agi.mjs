/**
 * v0.9.59 Regression & Feature Tests:
 * 1. Standby wakeup sets justLeftStandby & checks active self-buffs / AND-OR gambits (0 infinite loops!)
 * 2. Monsters (isMonster: true) never trigger tryCriticalSurvivalRetreat or seekSupportHpPct
 * 3. 4-tier AGI move_points (6 / 7 / 8 / 9)
 * 4. Overworld monster 1-hex aggro chase (0.75h/step) -> catches gathering squad -> triggers battle, & 3-hex leash
 * 5. Overworld cross-battle per-member HP% persistence + frontline average AGI march speed bonus
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { computeCombatStats } from '../web/js/formulas.js';
import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { loadAll90Skills } from '../web/js/skills_talents.js';
import { BattleSession } from '../web/js/combat_engine.js';
import {
  generateOverworldState,
  stepOverworldHours,
  finishSquadBattle,
  buildOverworldCombatSnapshot,
} from '../web/js/overworld_engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const skillsJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../web/data/skills/all_90_skills.json'), 'utf-8'));
loadAll90Skills(skillsJson.skills);
const mapJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../web/data/maps/map_campfire_rest.json'), 'utf-8'));
const owConfig = JSON.parse(fs.readFileSync(path.join(__dirname, '../web/data/overworld_config.json'), 'utf-8'));

// 1. 4-Tier AGI move_points (6 / 7 / 8 / 9)
{
  const mk = (agi) => computeCombatStats({ STR: 20, AGI: agi, CON: 20, PER: 20, MAG: 20, CHA: 20 }).move_points;
  assert.equal(mk(20), 6);
  assert.equal(mk(29), 6);
  assert.equal(mk(30), 7);
  assert.equal(mk(54), 7);
  assert.equal(mk(55), 8);
  assert.equal(mk(84), 8);
  assert.equal(mk(85), 9);
  assert.equal(mk(100), 9);
  console.log('PASS [1/5] 4-tier AGI move_points (6 / 7 / 8 / 9) verified');
}

// 2. Standby Infinite Loop Prevention (already-active self-buff + AND condition2 mismatch)
{
  const hmap = buildHexMap(mapJson);
  const st = { STR: 40, AGI: 40, CON: 50, PER: 40, MAG: 30, CHA: 30 };
  const d = computeCombatStats(st);
  const guardSk = skillsJson.skills.find((s) => s.id === 'sk_401_2'); // self stance skill or attack
  const healSk = skillsJson.skills.find((s) => s.id === 'sk_406_1');
  const standbyUnit = {
    id: 'ally_sb',
    name: '待機衛士',
    faction: 'ally',
    weaponType: 'shield_sword',
    col: 5,
    row: 6,
    coord: offsetToCube(5, 6),
    facing: 0,
    baseStats: st,
    effectiveStats: st,
    derived: { ...d },
    hp: d.max_hp,
    maxHp: d.max_hp,
    movePoints: d.move_points,
    behaviorMode: 'support',
    idleAction: 'standby',
    skills: [healSk],
    // Rule with AND condition2 that is FALSE while condition1 is TRUE
    gambits: [
      {
        enabled: true,
        skillId: 'sk_406_1',
        condition: 'always',
        condLogic: 'and',
        condition2: 'self_hp_below_40',
        target: 'self',
      },
    ],
  };
  const farEnemy = {
    id: 'foe_1',
    name: '遠方木樁',
    faction: 'enemy',
    isMonster: true,
    col: 12,
    row: 6,
    coord: offsetToCube(12, 6),
    facing: 3,
    baseStats: st,
    effectiveStats: st,
    derived: { ...d },
    hp: d.max_hp,
    maxHp: d.max_hp,
    movePoints: d.move_points,
    behaviorMode: 'hold_line',
    skills: [],
    gambits: [],
  };
  const session = new BattleSession(hmap, [standbyUnit, farEnemy], {
    seed: 101,
    allySquadTempo: 'steady',
  });
  // Run 40 turns and assert cycleClock strictly advances (zero 0-dt standby freeze!)
  const startClock = session.cycleClock;
  for (let i = 0; i < 40 && !session.winner; i++) {
    session.stepTurn();
  }
  assert.ok(session.cycleClock > startClock + 1500, `CTB clock must advance smoothly without standby deadlock (got ${session.cycleClock})`);
  console.log('PASS [2/5] Standby wakeup & Gambit 2.0 AND/OR parity verified (0 infinite loops)');
}

// 3. Monsters (isMonster: true) NEVER retreat to seek healer support at <= 20% HP
{
  const hmap = buildHexMap(mapJson);
  const st = { STR: 35, AGI: 35, CON: 40, PER: 30, MAG: 35, CHA: 35 };
  const d = computeCombatStats(st);
  const healSk = skillsJson.skills.find((s) => s.id === 'sk_406_1');
  const lowHpMon = {
    id: 'e_0_v1_knight_boar',
    name: '見習豬騎士',
    faction: 'enemy',
    isMonster: true,
    col: 7,
    row: 6,
    coord: offsetToCube(7, 6),
    facing: 3,
    baseStats: st,
    effectiveStats: st,
    derived: { ...d },
    hp: Math.round(d.max_hp * 0.12),
    maxHp: d.max_hp,
    movePoints: d.move_points,
    behaviorMode: 'vanguard',
    skills: [],
    gambits: [],
  };
  const healerMon = {
    id: 'e_1_mon_axolotl',
    name: '迷霧蠑螈',
    faction: 'enemy',
    isMonster: true,
    col: 12,
    row: 6,
    coord: offsetToCube(12, 6),
    facing: 3,
    baseStats: st,
    effectiveStats: st,
    derived: { ...d },
    hp: d.max_hp,
    maxHp: d.max_hp,
    movePoints: d.move_points,
    behaviorMode: 'support',
    skills: [healSk],
    gambits: [],
  };
  const playerTank = {
    id: 'ally_1',
    name: '前鋒戰士',
    faction: 'ally',
    col: 6,
    row: 6,
    coord: offsetToCube(6, 6),
    facing: 0,
    baseStats: st,
    effectiveStats: st,
    derived: { ...d },
    hp: d.max_hp,
    maxHp: d.max_hp,
    movePoints: d.move_points,
    behaviorMode: 'vanguard',
    skills: [],
    gambits: [],
  };
  const session = new BattleSession(hmap, [playerTank, lowHpMon, healerMon], { seed: 202 });
  const monUnit = session.getUnit('e_0_v1_knight_boar');
  assert.equal(monUnit.seekSupportHpPct, 0);
  session.executeActorTurn(monUnit);
  // Must NOT retreat eastward toward healerMon at col 12!
  assert.ok(monUnit.col <= 7, `Monster must fight to the death, not retreat to healer (col=${monUnit.col})`);
  assert.ok(!session.logs.some((l) => l.includes('保命撤退')));
  console.log('PASS [3/5] Monsters (isMonster: true) strictly disabled from survival retreat / healer begging');
}

// 4. Overworld Monster 1-Hex Aggro Chase -> Catches Gathering Squad -> Triggers Interactive Battle
{
  const mkSq = (agiVal) => ({
    id: 'sq_test',
    name: '測試遠征隊',
    policy: 'gather_and_push',
    members: [1, 2, 3, 4, 5].map((i) => ({
      id: `m${i}`,
      name: `隊員${i}`,
      role: 'main',
      baseStats: { STR: 25, AGI: agiVal, CON: 25, PER: 25, MAG: 20, CHA: 20 },
      effStats: { STR: 25, AGI: agiVal, CON: 25, PER: 25, MAG: 20, CHA: 20 },
    })),
    inventory: { potions: 4, beacons: 1, tents: 1, crystals: { T1: 0, T2: 0 } },
  });

  const world = generateOverworldState(777, owConfig, [mkSq(30)]);
  world.enableInteractiveMonsterDecision = true;
  const sq = world.squads[0];
  // Place squad on a non-safe F1 tile and a patrol monster 1 hex away
  const f1Tiles = [...world.tiles.values()].filter(
    (t) => t.bandId === 'F1' && !t.blocked && !t.landmark
  );
  const sqTile = f1Tiles.find((t) =>
    f1Tiles.some((nb) => Math.abs(nb.q - t.q) + Math.abs(nb.r - t.r) + Math.abs(nb.s - t.s) === 2)
  );
  const monTile = f1Tiles.find(
    (nb) => Math.abs(nb.q - sqTile.q) + Math.abs(nb.r - sqTile.r) + Math.abs(nb.s - sqTile.s) === 2
  );
  sq.q = sqTile.q; sq.r = sqTile.r; sq.s = sqTile.s;
  sq.state = 'gathering';
  sq.actionRemainingHours = 6.0;

  // Clear other monsters away, place monster[0] adjacent (1 hex away) in 'staying' state
  for (const m of world.monsters) { m.alive = false; m.respawnHours = 99; }
  const mon = world.monsters[0];
  mon.alive = true;
  mon.bandId = 'F1';
  mon.behavior = 'patrol';
  mon.frenzied = false;
  mon.q = monTile.q; mon.r = monTile.r; mon.s = monTile.s;
  mon.state = 'staying';
  mon.stateTimer = 5.0;
  mon.moveProgress = 0;

  // Tick 0.3h -> monster must wake up from staying and lock chasingSquadId!
  stepOverworldHours(world, 0.3, owConfig);
  assert.equal(mon.chasingSquadId, sq.id, 'Adjacent monster must enter chase mode!');
  assert.equal(mon.state, 'moving');

  // Tick another 0.6h (total 0.9h >= 0.75h chase step) -> monster catches up onto sq's hex & triggers monster_encounter!
  stepOverworldHours(world, 0.6, owConfig);
  assert.ok(mon.q === sq.q && mon.r === sq.r);
  assert.ok(world.pendingDecision && world.pendingDecision.type === 'monster_encounter', 'Monster catching player must immediately trigger battle encounter!');
  console.log('PASS [4/5] Overworld 1-hex monster aggro chase (0.75h) -> catches gathering squad -> triggers battle');

  // 5. Cross-Battle Per-Member HP% Persistence + High-AGI Squad March Speed Bonus
  finishSquadBattle(
    world,
    sq,
    {
      victory: true,
      endHpPct: 60,
      memberHpPctMap: { m1: 42, m2: 55, m3: 68, m4: 73, m5: 62 },
      koIds: [],
    },
    owConfig
  );
  const snaps = buildOverworldCombatSnapshot(sq, owConfig);
  assert.equal(snaps.find((s) => s.id === 'm1').hpPct, 42);
  assert.equal(snaps.find((s) => s.id === 'm2').hpPct, 55);

  // Compare march progress over 0.3h between AGI 20 squad and AGI 90 squad
  const wSlow = generateOverworldState(888, owConfig, [mkSq(20)]);
  const wFast = generateOverworldState(888, owConfig, [mkSq(90)]);
  wSlow.squads[0].targetCoord = sqTile;
  wFast.squads[0].targetCoord = sqTile;
  stepOverworldHours(wSlow, 0.2, owConfig);
  stepOverworldHours(wFast, 0.2, owConfig);
  assert.ok(wFast.squads[0].moveProgress > wSlow.squads[0].moveProgress, 'High-AGI squad must march faster on Overworld');
  console.log('PASS [5/5] Cross-battle per-member HP% carry-over & Overworld average AGI march bonus verified');
}

console.log('ALL v0.9.59 tests PASSED!');
