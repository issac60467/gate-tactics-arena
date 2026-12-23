/**
 * Gate Tactics Arena — Floor 1 Exam Route Realistic Zero-to-Clear Progression Simulator (0-Token)
 * Tests sequential HP/MP carryover across W1 -> W2 -> W3 -> W4 -> Campfire (40%HP/30%MP) -> W5 Ghost -> W6 Elite -> W7 Boss
 * strictly using ONLY materials & free stat points earned from first-clearing prior stages (ZERO dispatch, ZERO extra farming).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAll90Skills, SKILL_LIBRARY } from '../web/js/skills_talents.js';
import {
  PERSONALITIES,
  STAT_KEYS,
  autoAllocateFreePoints,
  buildBehaviorPresetGambits,
  computeCombatStats,
  generateTavernHero,
  refreshHeroStats,
  syncHeroGuildFreePoints,
} from '../web/js/formulas.js';
import { forgeEquipment, makeStarterEquipment } from '../web/js/forge_engine.js';
import { getLegalKeystonePool, pickLegalSkillLoadout, sanitizeEquipmentAffixes } from '../web/js/player_legality.js';
import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { BattleSession } from '../web/js/combat_engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'web', 'data');

const rawSk = JSON.parse(fs.readFileSync(path.join(DATA, 'skills', 'all_90_skills.json'), 'utf8'));
loadAll90Skills(Array.isArray(rawSk) ? rawSk : rawSk.skills);
const route = JSON.parse(fs.readFileSync(path.join(DATA, 'maps', 'f1_exam_route.json'), 'utf8'));
const monDb = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(DATA, 'monsters', 'area1_floor1.json'), 'utf8')).monsters.map(m => [m.id, m]));
const ghosts = JSON.parse(fs.readFileSync(path.join(DATA, 'ghosts', 'npc_ghost_squads.json'), 'utf8')).squads;

const mapCache = {};
function loadMap(id) {
  if (!mapCache[id]) {
    const p1 = path.join(DATA, 'maps', 'area1_floor1', `${id}.json`);
    const p2 = path.join(DATA, 'maps', `${id}.json`);
    mapCache[id] = JSON.parse(fs.readFileSync(fs.existsSync(p1) ? p1 : p2, 'utf8'));
  }
  return mapCache[id];
}

// Realistic 5-hero balanced starter comp (Tank / Polearm / Greatsword / Bow / Support)
function buildPlayerSquad(freePts, t1ItemBudget, tunedTactics = false) {
  const roles = [
    { name: '重坦', wt: 'shield_sword', ac: 'plate', bm: 'hold_line', w: { STR: 20, AGI: 12, CON: 42, PER: 14, MAG: 12, CHA: 25 } },
    { name: '長柄', wt: 'polearm', ac: 'plate', bm: 'vanguard', w: { STR: 38, AGI: 16, CON: 36, PER: 20, MAG: 12, CHA: 12 } },
    { name: '戰刃', wt: 'greatsword', ac: 'plate', bm: 'vanguard', w: { STR: 42, AGI: 24, CON: 28, PER: 14, MAG: 12, CHA: 12 } },
    { name: '射手', wt: 'bow', ac: 'leather', bm: 'snipe', w: { STR: 20, AGI: 28, CON: 16, PER: 42, MAG: 12, CHA: 14 } },
    { name: '聖補', wt: 'staff', ac: 'robe', bm: 'support', w: { STR: 12, AGI: 16, CON: 28, PER: 16, MAG: 24, CHA: 44 } },
  ];
  const heroes = roles.map((r, i) => {
    const h = generateTavernHero(`p_${i}`, new Set(), 1);
    // Align baseStats (sum=145) to role archetype like a player picking matching tavern heroes
    const wSum = Object.values(r.w).reduce((a, b) => a + b, 0);
    let tot = 0;
    for (const k of STAT_KEYS) {
      h.baseStats[k] = Math.max(k === 'CON' ? 16 : 12, Math.round((145 * r.w[k]) / wSum));
      tot += h.baseStats[k];
    }
    while (tot > 145) { const hi = STAT_KEYS.reduce((a, b) => h.baseStats[a] > h.baseStats[b] ? a : b); h.baseStats[hi]--; tot--; }
    while (tot < 145) { const hi = STAT_KEYS.reduce((a, b) => r.w[a] > r.w[b] ? a : b); h.baseStats[hi]++; tot++; }
    h.weaponType = r.wt;
    h.behaviorMode = r.bm;
    h.equipment = makeStarterEquipment(r.wt, r.ac);
    syncHeroGuildFreePoints(h, freePts, 175);
    autoAllocateFreePoints(h, 175);
    return { h, r };
  });

  // Spend T1 forging budget greedily: weapons -> armors -> helmets -> boots -> accessories
  let budget = t1ItemBudget;
  for (const sl of ['weapon', 'armor', 'helmet', 'boots', 'accessory']) {
    for (const { h, r } of heroes) {
      if (budget <= 0) break;
      h.equipment[sl] = forgeEquipment({
        slot: sl,
        tier: 1,
        weaponType: sl === 'weapon' ? r.wt : undefined,
        armorClass: (sl === 'armor' || sl === 'helmet' || sl === 'boots') ? r.ac : undefined,
      });
      budget--;
    }
  }

  return heroes.map(({ h, r }) => {
    const naked = Object.fromEntries(STAT_KEYS.map(k => [k, h.baseStats[k] + (h.evStats[k] || 0)]));
    sanitizeEquipmentAffixes(h.equipment, naked);
    if (tunedTactics) {
      const { skillIds, skillBranches } = pickLegalSkillLoadout(naked, r.wt, SKILL_LIBRARY, { targetCount: 3 });
      h.skills = skillIds.map(id => SKILL_LIBRARY.find(s => s.id === id)).filter(Boolean).map(s => {
        const c = { ...s };
        if (r.wt === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
        return c;
      });
      h.skillBranches = skillBranches;
      const ksPool = getLegalKeystonePool(naked);
      if (ksPool.length) h.keystones = [ksPool[0].id];
    }
    refreshHeroStats(h, !tunedTactics);
    h.gambits = buildBehaviorPresetGambits(h.skills, r.bm);
    h.hp = h.derived.max_hp;
    h.curMp = h.derived.max_mp;
    h.tacticFlags = tunedTactics ? { dodge_lethal_zone: true, priority_interrupt_break: true, bodyguard_squishy: true } : {};
    return h;
  });
}

function buildEnemyUnits(nd) {
  if (nd.type === 'ghost' && nd.fixedGhostId) {
    const g = ghosts.find(x => x.id === nd.fixedGhostId) || ghosts.find(x => (x.floor || 1) === 1 && x.tierBand === 'mid');
    const front = [[9, 6], [9, 5], [9, 7], [9, 4], [9, 8]];
    const back = [[10, 6], [10, 5], [10, 7], [10, 4], [10, 8]];
    let fi = 0, bi = 0;
    return {
      policy: g.squadPolicy || 'balanced',
      tempo: g.squadTempo || 'steady',
      units: g.members.map((m, i) => {
        const wt = m.weaponType || 'greatsword';
        const ac = m.armorClass || 'leather';
        const bm = m.behaviorMode || 'vanguard';
        const isBack = wt === 'staff' || wt === 'bow' || bm === 'snipe' || bm === 'support';
        const [col, row] = isBack ? (back[bi++] || front[fi++]) : (front[fi++] || back[bi++]);
        const eq = makeStarterEquipment(wt, ac);
        for (const sl of ['weapon', 'armor', 'helmet', 'boots', 'accessory']) {
          const t = g.slotTiers ? (g.slotTiers[sl] ?? 0) : (g.gearTier || 1);
          if (t >= 1) {
            eq[sl] = forgeEquipment({ slot: sl, tier: t, weaponType: sl === 'weapon' ? wt : undefined, armorClass: sl !== 'weapon' && sl !== 'accessory' ? ac : undefined });
            eq[sl].specialAffix = null;
          }
        }
        sanitizeEquipmentAffixes(eq, m.stats);
        const skills = (m.skillIds || []).map(id => SKILL_LIBRARY.find(s => s.id === id)).filter(Boolean);
        const u = {
          id: `g_${i}`, name: m.role || `幽靈${i}`, faction: 'enemy', weaponType: wt,
          baseStats: { ...m.stats }, evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
          autoStatCap: Object.fromEntries(STAT_KEYS.map(k => [k, 100])),
          equipment: eq, keystones: m.keystones || [], skillBranches: m.skillBranches || {},
          personalities: (m.personalities || []).map(n => PERSONALITIES.find(p => p.name === n)).filter(Boolean),
          behaviorMode: bm, skills, gambits: buildBehaviorPresetGambits(skills, bm),
        };
        refreshHeroStats(u, false);
        return { ...u, col, row, coord: offsetToCube(col, row), facing: 3, hp: u.derived.max_hp, maxHp: u.derived.max_hp, curMp: u.derived.max_mp, maxMp: u.derived.max_mp, movePoints: u.derived.move_points, boss: false };
      }),
    };
  }
  const sp = [[10, 4], [10, 8], [11, 6], [12, 4], [12, 8]];
  return {
    policy: nd.type === 'boss' || nd.type === 'elite' ? 'focus_dps' : 'balanced',
    tempo: 'steady',
    units: nd.fixedEnemies.map((eid, i) => {
      const tpl = monDb[eid];
      const dv = computeCombatStats(tpl.stats);
      if (tpl.hp_mult) dv.max_hp = Math.round(dv.max_hp * tpl.hp_mult);
      const [col, row] = sp[i % sp.length];
      return {
        id: `e_${i}`, monsterId: eid, name: tpl.name, faction: 'enemy',
        tier: tpl.tier, boss: tpl.tier === 'boss' || tpl.tier === 'mini_boss', isElite: tpl.tier === 'elite',
        baseStats: { ...tpl.stats }, derived: dv, hp: dv.max_hp, maxHp: dv.max_hp, curMp: dv.max_mp, maxMp: dv.max_mp,
        movePoints: dv.move_points, col, row, coord: offsetToCube(col, row), facing: 3,
        skills: (tpl.skills || []).map(s => ({ ...s })), personalities: [], traits: tpl.traits || [], race_trait: tpl.race_trait || null,
      };
    }),
  };
}

function runGauntlet(label, freePts, t1Items, tuned, runs = 40) {
  const passCounts = Array(route.nodes.length).fill(0);
  let fullClear = 0;
  const allySpawns = [[2, 4], [2, 8], [3, 6], [1, 4], [1, 8]];
  for (let r = 0; r < runs; r++) {
    const squad = buildPlayerSquad(freePts, t1Items, tuned);
    let aliveRun = true;
    for (let ni = 0; ni < route.nodes.length; ni++) {
      const nd = route.nodes[ni];
      if (nd.type === 'safe_camp') {
        for (const h of squad) {
          h.hp = Math.min(h.derived.max_hp, h.hp + Math.round(h.derived.max_hp * (nd.healHpPct || 0.40)));
          h.curMp = Math.min(h.derived.max_mp, h.curMp + Math.round(h.derived.max_mp * (nd.healMpPct || 0.30)));
        }
        passCounts[ni]++;
        continue;
      }
      const allies = squad.map((h, i) => ({
        ...h, faction: 'ally', col: allySpawns[i][0], row: allySpawns[i][1],
        coord: offsetToCube(allySpawns[i][0], allySpawns[i][1]), facing: 0,
        maxHp: h.derived.max_hp, maxMp: h.derived.max_mp, movePoints: h.derived.move_points, boss: false,
      }));
      const en = buildEnemyUnits(nd);
      const sess = new BattleSession(buildHexMap(loadMap(nd.mapId)), [...allies, ...en.units], {
        floor: 1, nodeType: nd.type,
        allySquadPolicy: tuned ? 'focus_support' : 'balanced', allySquadTempo: 'steady',
        enemySquadPolicy: en.policy, enemySquadTempo: en.tempo,
      });
      let s = 0;
      while (!sess.winner && s++ < 220) sess.stepTurn();
      if (sess.winner !== 'ally') { aliveRun = false; break; }
      passCounts[ni]++;
      // Carry over HP/MP to next stage (KO allies revive at 15% HP like app.js)
      for (const h of squad) {
        const bu = sess.units.find(u => u.id === h.id);
        if (bu) {
          h.hp = bu.alive ? bu.hp : Math.max(1, Math.round(h.derived.max_hp * 0.15));
          h.curMp = bu.curMp;
        }
      }
    }
    if (aliveRun) fullClear++;
  }
  const pct = i => `${Math.round((passCounts[i] / runs) * 100)}%`.padStart(4);
  console.log(`${label.padEnd(32)} | W1:${pct(0)} W2:${pct(1)} W3:${pct(2)} W4:${pct(3)} | W5幽靈:${pct(5)} W6菁英:${pct(6)} W7王:${pct(7)} | 全通:${Math.round((fullClear / runs) * 100)}%`);
}

console.log('=== 第 1 層 7 戰 1 營火（40%HP/30%MP）零派遣真實開荒連打模擬（每組 40 趟）===');
runGauntlet('1. 全新開荒 (145｜0件T1｜預設)', 0, 0, false, 40);
runGauntlet('2. 通W1-W2回城 (154｜6件T1｜調策略)', 9, 6, true, 40);
runGauntlet('3. 通W1-W4回城 (162｜14件T1｜調策略)', 17, 14, true, 40);
runGauntlet('4. 通W1-W6回城 (170｜24件T1｜調策略)', 25, 24, true, 40);
