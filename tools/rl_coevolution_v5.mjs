/**
 * Gate Tactics Arena — RL v5 Constrained Red-Blue Coevolution (0-Token)
 * Implements `00_常用與文件中心/怪物RL對抗演化標準_編修稿.txt` without touching formal wiki or monster JSONs.
 * - Blue (Player RL): 7-hero full genome (150 naked stats, strict reqStats/weapon/weight legality, 5+2 dynamic rotation by cluster + HP/fatigue).
 * - Red (Monster RL): Real 10 F1 monsters from `web/data/monsters/area1_floor1.json`, 4 semi-fixed clusters (3+2 late), ±20% stat budget with sum locked & signature stat #1, 4-quadrant defense specialization, Target-Range Fitness (early/mid/late/elite/boss).
 * - 30% Hall of Fame opponent sampling to prevent rock-paper-scissors oscillation.
 * - Continuous 9-battle tower gauntlet: 7 normal (2 early, 3 mid, 2 late) -> campfire -> 1 elite -> campfire -> 1 boss.
 *
 * Usage:
 *   node tools/rl_coevolution_v5.mjs --gens=20 --pop=20 --workers=2 --out=rl_v5_coevolution_20gen.md
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';

import { computeCombatStats, buildDefaultGambits, buildBehaviorPresetGambits } from '../web/js/formulas.js';
import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { loadAll90Skills } from '../web/js/skills_talents.js';
import { BattleSession } from '../web/js/combat_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const skillsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/skills/all_90_skills.json'), 'utf8'));
loadAll90Skills(skillsJson.skills);
const ALL_SKILLS = skillsJson.skills;
const skillById = new Map(ALL_SKILLS.map((s) => [s.id, s]));

const f1MonstersJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/monsters/area1_floor1.json'), 'utf8'));
const F1_MONSTERS = Array.isArray(f1MonstersJson) ? f1MonstersJson : (f1MonstersJson.monsters || Object.values(f1MonstersJson));
const monById = new Map(F1_MONSTERS.map((m) => [m.id, m]));

const MAP_FILES = [
  'map_arena_twin_hills.json',
  'map_arena_pillar_ruins.json',
  'map_arena_shallow_bridges.json',
  'map_arena_central_citadel.json',
  'map_campfire_rest.json',
];
const HMAPS = MAP_FILES.map((fn) => {
  const p = path.join(ROOT, 'web/data/maps', fn);
  return fs.existsSync(p) ? buildHexMap(JSON.parse(fs.readFileSync(p, 'utf8'))) : null;
}).filter(Boolean);

const STAT_KEYS = ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'];
const WEAPON_POOL = ['greatsword', 'shield_sword', 'polearm', 'dagger', 'bow', 'staff'];
const START_STAT_BUDGET = 145;
const STAGE_PLAYER_BUDGET = { early: 145, mid: 150, late: 158, elite: 158, boss: 165 };

// Round 2 simulation-only monster target stat sums (formal JSON/wiki untouched)
const MONSTER_TARGET_SUM = {
  mon_boar: 130, mon_cat: 130, enemy_oathwood_pup: 130, mon_axolotl: 130,
  v1_knight_boar: 155, v1_mage_cat: 155, v1_rogue_cat_girl: 155, wood_archer: 155,
  scissor_hand: 195, elite_scissor_hand: 210,
  boss_oathwood_mad_dog: 235,
};

function getScaledMonsterBaseStats(monId) {
  const tpl = monById.get(monId);
  const raw = tpl.stats;
  const origSum = STAT_KEYS.reduce((a, k) => a + raw[k], 0);
  const targetSum = MONSTER_TARGET_SUM[monId] || origSum;
  const scale = targetSum / Math.max(1, origSum);
  const out = {};
  let sum = 0;
  for (const k of STAT_KEYS) {
    out[k] = Math.max(6, Math.round(raw[k] * scale));
    sum += out[k];
  }
  const topKey = [...STAT_KEYS].sort((a, b) => out[b] - out[a])[0];
  out[topKey] += (targetSum - sum);
  return out;
}

// 4-Quadrant Defense Specialization & Signature Stat Lock (from draft spec)
const MONSTER_RULES = {
  mon_boar:              { sig: ['STR', 'CON'], quad: 'heavy_armor', modes: ['vanguard', 'hold_line'] },
  v1_knight_boar:        { sig: ['CON'],        quad: 'heavy_armor', modes: ['hold_line', 'vanguard'] },
  mon_axolotl:           { sig: ['CHA'],        quad: 'high_mdef',   modes: ['support', 'kite'] },
  v1_mage_cat:           { sig: ['MAG'],        quad: 'high_mdef',   modes: ['kite', 'snipe'] },
  mon_cat:               { sig: ['AGI'],        quad: 'high_dodge',  modes: ['flank', 'vanguard'] },
  v1_rogue_cat_girl:     { sig: ['AGI'],        quad: 'high_dodge',  modes: ['flank', 'vanguard'] },
  scissor_hand:          { sig: ['AGI'],        quad: 'elite_dodge', modes: ['flank', 'vanguard'] },
  elite_scissor_hand:    { sig: ['AGI'],        quad: 'elite_dodge', modes: ['flank', 'vanguard'] },
  enemy_oathwood_pup:    { sig: ['STR', 'AGI'], quad: 'balanced',    modes: ['vanguard', 'flank'] },
  wood_archer:           { sig: ['PER'],        quad: 'balanced',    modes: ['snipe', 'kite'] },
  boss_oathwood_mad_dog: { sig: ['CON'],        quad: 'balanced',    modes: ['vanguard', 'hold_line'] },
};

const EARLY_POOL = ['mon_boar', 'mon_cat', 'enemy_oathwood_pup', 'mon_axolotl'];

const CLUSTERS = {
  territorial_boar: {
    name: '🐗 守礦重裝群',
    earlyCore: ['mon_boar', 'mon_axolotl'],
    earlyFlex: ['mon_boar', 'mon_axolotl', 'enemy_oathwood_pup'],
    midCore:   ['v1_knight_boar', 'mon_boar', 'mon_axolotl'],
    lateCore:  ['v1_knight_boar', 'mon_boar', 'mon_boar'],
    flexPool:  ['mon_boar', 'mon_axolotl', 'v1_knight_boar'],
  },
  patrol_hound: {
    name: '🐺 巡邏獵犬群',
    earlyCore: ['enemy_oathwood_pup', 'enemy_oathwood_pup'],
    earlyFlex: ['enemy_oathwood_pup', 'mon_cat', 'mon_boar'],
    midCore:   ['enemy_oathwood_pup', 'enemy_oathwood_pup', 'mon_cat'],
    lateCore:  ['enemy_oathwood_pup', 'enemy_oathwood_pup', 'v1_mage_cat'],
    flexPool:  ['enemy_oathwood_pup', 'mon_cat', 'v1_mage_cat', 'wood_archer'],
  },
  stalker_cat: {
    name: '🐱 潛行黃雀群',
    earlyCore: ['mon_cat', 'enemy_oathwood_pup'],
    earlyFlex: ['mon_cat', 'enemy_oathwood_pup', 'mon_axolotl'],
    midCore:   ['v1_rogue_cat_girl', 'mon_cat', 'enemy_oathwood_pup'],
    lateCore:  ['v1_rogue_cat_girl', 'mon_cat', 'v1_rogue_cat_girl'],
    flexPool:  ['mon_cat', 'enemy_oathwood_pup', 'v1_mage_cat', 'wood_archer'],
  },
  magic_mix: {
    name: '🔮 魔導混編群',
    earlyCore: ['mon_axolotl', 'mon_boar'],
    earlyFlex: ['mon_axolotl', 'mon_boar', 'mon_cat'],
    midCore:   ['v1_mage_cat', 'mon_axolotl', 'v1_knight_boar'],
    lateCore:  ['v1_mage_cat', 'mon_axolotl', 'v1_mage_cat'],
    flexPool:  ['mon_axolotl', 'v1_knight_boar', 'v1_rogue_cat_girl', 'wood_archer'],
  },
};
const CLUSTER_IDS = Object.keys(CLUSTERS);
const ENCOUNTER_KEYS = [...CLUSTER_IDS, 'elite', 'boss'];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Strict Player Legality Helpers ----------
const WEAPON_STAT_AFFINITY = {
  greatsword:   ['STR', 'CON'],
  shield_sword: ['CON', 'STR', 'CHA'],
  polearm:      ['STR', 'CON', 'PER'],
  dagger:       ['AGI', 'PER', 'STR'],
  bow:          ['PER', 'AGI', 'STR'],
  staff:        ['MAG', 'CHA', 'CON'],
};

function randomStatBuild(rng, budget = START_STAT_BUDGET, weapon = null) {
  const st = { STR: 10, AGI: 10, CON: 10, PER: 10, MAG: 10, CHA: 10 };
  let rem = budget - 60;
  const aff = weapon && WEAPON_STAT_AFFINITY[weapon] ? WEAPON_STAT_AFFINITY[weapon] : null;
  const order = [...STAT_KEYS].sort(() => rng() - 0.5);
  const primaries = aff && rng() < 0.85 ? aff : order.slice(0, 2 + (rng() < 0.35 ? 1 : 0));
  while (rem > 0) {
    const k = rng() < 0.78 ? primaries[Math.floor(rng() * primaries.length)] : STAT_KEYS[Math.floor(rng() * 6)];
    if (st[k] >= 55) continue;
    const step = Math.min(rem, 55 - st[k], 1 + Math.floor(rng() * 4));
    st[k] += step;
    rem -= step;
  }
  return st;
}

function mutateStatBuild(st, rng) {
  const out = { ...st };
  const swaps = 1 + Math.floor(rng() * 3);
  for (let i = 0; i < swaps; i++) {
    const from = STAT_KEYS[Math.floor(rng() * 6)];
    const to = STAT_KEYS[Math.floor(rng() * 6)];
    if (from === to || out[from] <= 12 || out[to] >= 53) continue;
    const delta = Math.min(out[from] - 10, 55 - out[to], 2 + Math.floor(rng() * 6));
    out[from] -= delta;
    out[to] += delta;
  }
  return out;
}

function isSkillLegalForHero(sk, baseStats, weaponType) {
  if (!sk) return false;
  if (sk.weapons && Array.isArray(sk.weapons) && sk.weapons.length > 0) {
    if (!sk.weapons.includes(weaponType)) return false;
  }
  if (sk.reqStats) {
    for (const [k, req] of Object.entries(sk.reqStats)) {
      if ((baseStats[k] || 0) < req) return false;
    }
  }
  return true;
}

function getHeroWeightCap(baseStats) {
  const sum = STAT_KEYS.reduce((acc, k) => acc + (baseStats[k] || 0), 0);
  return Math.min(30, Math.floor(sum / 10));
}

function buildLegalLoadout(baseStats, weaponType, rng, preferredIds = [], preferredBranches = {}) {
  const weightCap = getHeroWeightCap(baseStats);
  const pool = ALL_SKILLS.filter((s) => isSkillLegalForHero(s, baseStats, weaponType));
  if (pool.length === 0) return { skills: [], branches: {} };
  const picked = [];
  let usedW = 0;
  for (const id of preferredIds) {
    if (picked.length >= 5) break;
    const sk = skillById.get(id);
    if (!sk || picked.includes(id) || !isSkillLegalForHero(sk, baseStats, weaponType)) continue;
    const w = sk.weight || 3;
    if (usedW + w <= weightCap) {
      picked.push(id);
      usedW += w;
    }
  }
  const shuffled = [...pool].sort(() => rng() - 0.5);
  for (const sk of shuffled) {
    if (picked.length >= 5) break;
    if (picked.includes(sk.id)) continue;
    const w = sk.weight || 3;
    if (usedW + w <= weightCap) {
      picked.push(sk.id);
      usedW += w;
    }
  }
  const branches = {};
  for (const id of picked) {
    const sk = skillById.get(id);
    if (!sk || !Array.isArray(sk.branches) || sk.branches.length === 0) continue;
    const prefB = preferredBranches?.[id];
    let chosen = prefB ? sk.branches.find((b) => b.id === prefB) : null;
    if (!chosen && rng() < 0.45) {
      chosen = sk.branches[Math.floor(rng() * sk.branches.length)];
    }
    if (chosen) {
      const bCost = chosen.cost || (chosen.kind === '質變' ? 2 : 1);
      if (usedW + bCost <= weightCap) {
        branches[id] = chosen.id;
        usedW += bCost;
      }
    }
  }
  return { skills: picked, branches };
}

function applySkillWithBranch(sk, branchId, weapon = null) {
  if (!sk) return null;
  const out = { ...sk, mods: [] };
  if (branchId && Array.isArray(sk.branches)) {
    const b = sk.branches.find((x) => x.id === branchId);
    if (b && b.mod) {
      Object.assign(out, b.mod);
      if (b.mod.apOverride !== undefined) out.ap = b.mod.apOverride;
      if (b.mod.cdOverride !== undefined) out.cd = b.mod.cdOverride;
      if (b.mod.cdDelta) out.cd = Math.max(0, (out.cd || 0) + b.mod.cdDelta);
      out.mods.push(b.id);
    }
  }
  if (weapon === 'polearm' && out.category === '武器戰技' && out.range === 1) {
    out.range = 2;
  }
  return out;
}

function inferHeroBehaviorMode(weapon, skills) {
  const hasSupport = (skills || []).some((s) => s.heal_base_mult || s.heal_max_hp_pct || s.shield_max_hp_pct || s.purify);
  if (weapon === 'staff') return hasSupport ? 'support' : 'kite';
  if (weapon === 'shield_sword' || weapon === 'polearm') return 'hold_line';
  if (weapon === 'bow') return 'snipe';
  if (weapon === 'dagger') return 'flank';
  return 'vanguard';
}

// ---------- Blue (Player 7-Hero) Genome ----------
function randomPlayerGenome(rng) {
  const heroes = [];
  for (let i = 0; i < 7; i++) {
    const weapon = WEAPON_POOL[i < 6 ? i : Math.floor(rng() * WEAPON_POOL.length)];
    const stats = randomStatBuild(rng, START_STAT_BUDGET, weapon);
    const lo = buildLegalLoadout(stats, weapon, rng);
    heroes.push({ stats, weapon, skills: lo.skills, branches: lo.branches });
  }
  heroes.sort(() => rng() - 0.5);
  // Rotation preferences: for each encounter type, ordered 7 hero indices (top 5 start)
  const rotationPrefs = {};
  for (const ek of ENCOUNTER_KEYS) {
    rotationPrefs[ek] = [0, 1, 2, 3, 4, 5, 6].sort(() => rng() - 0.5);
  }
  return {
    heroes,
    rotationPrefs,
    benchHpThreshold: Math.round(30 + rng() * 35), // swap out starter if hpPct < threshold
    benchFatigueThreshold: Math.round(4 + rng() * 4),
  };
}

function crossoverPlayer(a, b, rng) {
  const heroes = [];
  for (let i = 0; i < 7; i++) {
    const src = rng() < 0.5 ? a.heroes[i] : b.heroes[i];
    const lo = buildLegalLoadout(src.stats, src.weapon, rng, src.skills, src.branches);
    heroes.push({ stats: { ...src.stats }, weapon: src.weapon, skills: lo.skills, branches: lo.branches });
  }
  const rotationPrefs = {};
  for (const ek of ENCOUNTER_KEYS) {
    rotationPrefs[ek] = [...(rng() < 0.5 ? a.rotationPrefs[ek] : b.rotationPrefs[ek])];
  }
  return {
    heroes,
    rotationPrefs,
    benchHpThreshold: rng() < 0.5 ? a.benchHpThreshold : b.benchHpThreshold,
    benchFatigueThreshold: rng() < 0.5 ? a.benchFatigueThreshold : b.benchFatigueThreshold,
  };
}

function mutatePlayer(g, rng) {
  const out = {
    heroes: g.heroes.map((h) => ({ stats: { ...h.stats }, weapon: h.weapon, skills: [...h.skills], branches: { ...h.branches } })),
    rotationPrefs: {},
    benchHpThreshold: g.benchHpThreshold,
    benchFatigueThreshold: g.benchFatigueThreshold,
  };
  for (const ek of ENCOUNTER_KEYS) {
    const arr = [...g.rotationPrefs[ek]];
    if (rng() < 0.30) {
      const i = Math.floor(rng() * 7);
      const j = Math.floor(rng() * 7);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    out.rotationPrefs[ek] = arr;
  }
  if (rng() < 0.25) out.benchHpThreshold = Math.max(20, Math.min(75, out.benchHpThreshold + Math.round((rng() - 0.5) * 16)));
  if (rng() < 0.25) out.benchFatigueThreshold = Math.max(2, Math.min(9, out.benchFatigueThreshold + (rng() < 0.5 ? -1 : 1)));
  for (let i = 0; i < 7; i++) {
    const h = out.heroes[i];
    let dirty = false;
    if (rng() < 0.28) { h.stats = mutateStatBuild(h.stats, rng); dirty = true; }
    if (rng() < 0.14) { h.weapon = WEAPON_POOL[Math.floor(rng() * WEAPON_POOL.length)]; dirty = true; }
    if (rng() < 0.32 || dirty) {
      const keep = h.skills.filter(() => rng() < 0.65);
      const lo = buildLegalLoadout(h.stats, h.weapon, rng, keep, h.branches);
      h.skills = lo.skills;
      h.branches = lo.branches;
    }
  }
  return out;
}

// ---------- Red (Monster) Genome: ±20% Stat Budget, Sum Locked, Signature #1 ----------
function validateAndNormalizeMonsterStats(monId, rawStats, rng) {
  const base = getScaledMonsterBaseStats(monId);
  const rule = MONSTER_RULES[monId];
  const targetSum = STAT_KEYS.reduce((acc, k) => acc + base[k], 0);
  const bounds = {};
  for (const k of STAT_KEYS) {
    bounds[k] = [Math.max(4, Math.round(base[k] * 0.80)), Math.round(base[k] * 1.20)];
  }
  const st = {};
  for (const k of STAT_KEYS) {
    st[k] = Math.max(bounds[k][0], Math.min(bounds[k][1], Math.round(rawStats[k] ?? base[k])));
  }
  // Balance sum back to targetSum
  let curSum = STAT_KEYS.reduce((acc, k) => acc + st[k], 0);
  let guard = 0;
  while (curSum !== targetSum && guard++ < 80) {
    const k = STAT_KEYS[Math.floor(rng() * 6)];
    if (curSum < targetSum && st[k] < bounds[k][1]) { st[k]++; curSum++; }
    else if (curSum > targetSum && st[k] > bounds[k][0]) { st[k]--; curSum--; }
  }
  // Enforce signature stat strictly highest (or tied-highest among sig group)
  const sigMax = Math.max(...rule.sig.map((k) => st[k]));
  const nonSigMax = Math.max(...STAT_KEYS.filter((k) => !rule.sig.includes(k)).map((k) => st[k]));
  if (sigMax < nonSigMax) {
    return { ...base }; // fallback cleanly if mutation violated signature lock
  }
  return st;
}

function randomMonsterSpeciesGene(monId, rng) {
  const tpl = monById.get(monId);
  const base = getScaledMonsterBaseStats(monId);
  const rule = MONSTER_RULES[monId];
  const raw = {};
  for (const k of STAT_KEYS) {
    raw[k] = base[k] * (0.85 + rng() * 0.30);
  }
  const stats = validateAndNormalizeMonsterStats(monId, raw, rng);
  const behaviorMode = rule.modes[Math.floor(rng() * rule.modes.length)];
  const skillOrder = (tpl.skills || []).map((_, idx) => idx).sort(() => rng() - 0.5);
  return { stats, behaviorMode, skillOrder };
}

function mutateMonsterSpeciesGene(monId, g, rng) {
  const rule = MONSTER_RULES[monId];
  const raw = { ...g.stats };
  if (rng() < 0.45) {
    const k1 = STAT_KEYS[Math.floor(rng() * 6)];
    const k2 = STAT_KEYS[Math.floor(rng() * 6)];
    if (k1 !== k2) {
      const d = 1 + Math.floor(rng() * 4);
      raw[k1] += d;
      raw[k2] -= d;
    }
  }
  const stats = validateAndNormalizeMonsterStats(monId, raw, rng);
  const behaviorMode = rng() < 0.20 ? rule.modes[Math.floor(rng() * rule.modes.length)] : g.behaviorMode;
  const skillOrder = [...g.skillOrder];
  if (skillOrder.length >= 2 && rng() < 0.25) {
    const i = Math.floor(rng() * skillOrder.length);
    const j = Math.floor(rng() * skillOrder.length);
    [skillOrder[i], skillOrder[j]] = [skillOrder[j], skillOrder[i]];
  }
  return { stats, behaviorMode, skillOrder };
}

function randomRedGenome(rng) {
  const species = {};
  for (const m of F1_MONSTERS) {
    species[m.id] = randomMonsterSpeciesGene(m.id, rng);
  }
  const clusterFlex = {};
  for (const cid of CLUSTER_IDS) {
    const cl = CLUSTERS[cid];
    clusterFlex[cid] = {
      early: [cl.earlyFlex[Math.floor(rng() * cl.earlyFlex.length)], cl.earlyFlex[Math.floor(rng() * cl.earlyFlex.length)]],
      mid:   [cl.flexPool[Math.floor(rng() * cl.flexPool.length)], cl.flexPool[Math.floor(rng() * cl.flexPool.length)]],
      late:  [cl.flexPool[Math.floor(rng() * cl.flexPool.length)], cl.flexPool[Math.floor(rng() * cl.flexPool.length)]],
      frontFirst: rng() < 0.5,
    };
  }
  const allMidPool = ['mon_boar', 'mon_cat', 'enemy_oathwood_pup', 'mon_axolotl', 'v1_knight_boar', 'v1_mage_cat', 'v1_rogue_cat_girl', 'wood_archer'];
  const eliteFlex = [0, 1, 2, 3].map(() => allMidPool[Math.floor(rng() * allMidPool.length)]);
  return { species, clusterFlex, eliteFlex };
}

function crossoverRed(a, b, rng) {
  const species = {};
  for (const m of F1_MONSTERS) {
    const src = rng() < 0.5 ? a.species[m.id] : b.species[m.id];
    species[m.id] = { stats: { ...src.stats }, behaviorMode: src.behaviorMode, skillOrder: [...src.skillOrder] };
  }
  const clusterFlex = {};
  for (const cid of CLUSTER_IDS) {
    const src = rng() < 0.5 ? a.clusterFlex[cid] : b.clusterFlex[cid];
    clusterFlex[cid] = { early: [...src.early], mid: [...src.mid], late: [...src.late], frontFirst: src.frontFirst };
  }
  const eliteFlex = [...(rng() < 0.5 ? a.eliteFlex : b.eliteFlex)];
  return { species, clusterFlex, eliteFlex };
}

function mutateRed(g, rng) {
  const species = {};
  for (const m of F1_MONSTERS) {
    species[m.id] = mutateMonsterSpeciesGene(m.id, g.species[m.id], rng);
  }
  const clusterFlex = {};
  for (const cid of CLUSTER_IDS) {
    const cl = CLUSTERS[cid];
    const src = g.clusterFlex[cid];
    const cf = { early: [...src.early], mid: [...src.mid], late: [...src.late], frontFirst: src.frontFirst };
    if (rng() < 0.30) cf.early[Math.floor(rng() * 2)] = cl.earlyFlex[Math.floor(rng() * cl.earlyFlex.length)];
    if (rng() < 0.30) cf.mid[Math.floor(rng() * 2)] = cl.flexPool[Math.floor(rng() * cl.flexPool.length)];
    if (rng() < 0.30) cf.late[Math.floor(rng() * 2)] = cl.flexPool[Math.floor(rng() * cl.flexPool.length)];
    if (rng() < 0.20) cf.frontFirst = !cf.frontFirst;
    clusterFlex[cid] = cf;
  }
  const allMidPool = ['mon_boar', 'mon_cat', 'enemy_oathwood_pup', 'mon_axolotl', 'v1_knight_boar', 'v1_mage_cat', 'v1_rogue_cat_girl', 'wood_archer'];
  const eliteFlex = [...g.eliteFlex];
  if (rng() < 0.35) eliteFlex[Math.floor(rng() * eliteFlex.length)] = allMidPool[Math.floor(rng() * allMidPool.length)];
  return { species, clusterFlex, eliteFlex };
}

// ---------- Combat Unit Builders ----------
function pickWalkableCoord(activeMap, faction, idx, frontFirst = true) {
  const baseCol = faction === 'ally' ? (frontFirst ? 3 - (idx % 2) : 2 + (idx % 2)) : (frontFirst ? 10 + (idx % 2) : 11 + (idx % 2));
  const row = Math.min(11, Math.max(1, 2 + idx * 2));
  let coord = offsetToCube(baseCol, row);
  if (activeMap?.tiles) {
    const t = activeMap.tiles.get(`${coord.q},${coord.r}`);
    if (!t || t.terrain === 'wall' || t.terrain === 'chasm') {
      const cands = [...activeMap.tiles.values()].filter((x) => x.terrain !== 'wall' && x.terrain !== 'chasm' && (faction === 'ally' ? x.col <= 4 : x.col >= 10));
      if (cands.length > 0) coord = cands[idx % cands.length].coord;
    }
  }
  return coord;
}

function scaleHeroStatsForStage(baseStats, stage) {
  const targetSum = STAGE_PLAYER_BUDGET[stage] || START_STAT_BUDGET;
  const origSum = STAT_KEYS.reduce((a, k) => a + (baseStats[k] || 10), 0);
  if (targetSum <= origSum) return { ...baseStats };
  const extra = targetSum - origSum;
  const out = { ...baseStats };
  const sorted = [...STAT_KEYS].sort((a, b) => out[b] - out[a]);
  let rem = extra;
  let idx = 0;
  while (rem > 0 && idx < 40) {
    const k = sorted[idx % 3]; // grow top-3 natural affinities
    if (out[k] < 100) { out[k]++; rem--; }
    idx++;
  }
  return out;
}

function buildAllyUnit(heroGene, slotIdx, state, activeMap, stage = 'early') {
  const baseStats = scaleHeroStatsForStage(heroGene.stats, stage);
  const d = computeCombatStats(baseStats);
  if (heroGene.weapon === 'shield_sword') {
    d.block_pct = Number(Math.min(80, (d.block_pct || 0) + 8).toFixed(1));
  }
  const legalIds = heroGene.skills.filter((id) => isSkillLegalForHero(skillById.get(id), baseStats, heroGene.weapon));
  const skills = legalIds.map((id) => applySkillWithBranch(skillById.get(id), heroGene.branches?.[id], heroGene.weapon)).filter(Boolean);
  const maxHp = Math.max(60, Math.round(d.max_hp));
  const curHp = Math.max(1, Math.round(maxHp * Math.max(0.10, state.hpPct / 100)));
  const behaviorMode = inferHeroBehaviorMode(heroGene.weapon, skills);
  const bf = state.fatigue || 0;
  return {
    id: `ally_${slotIdx}`,
    name: `H${slotIdx + 1}`,
    faction: 'ally',
    isMonster: false,
    baseStats,
    effectiveStats: { ...baseStats },
    equipment: {},
    derived: d,
    maxHp,
    hp: curHp,
    alive: true,
    coord: pickWalkableCoord(activeMap, 'ally', slotIdx, true),
    facing: 0,
    skills,
    weaponType: heroGene.weapon,
    behaviorMode,
    gambits: buildBehaviorPresetGambits ? buildBehaviorPresetGambits(skills, behaviorMode) : (buildDefaultGambits ? buildDefaultGambits(skills) : []),
    battleFatigue: bf,
    battleFatigueHealMult: Math.max(0.5, 1 - bf * 0.05),
  };
}

function buildMonsterUnit(monId, redGene, idx, activeMap, frontFirst, rng) {
  const tpl = monById.get(monId);
  const mg = redGene.species[monId];
  const rule = MONSTER_RULES[monId];
  // 70/30 mild entry variance around evolved center stats
  const baseStats = {};
  for (const k of STAT_KEYS) {
    const jitter = (rng() - 0.5) * 0.06;
    baseStats[k] = Math.max(4, Math.round(mg.stats[k] * (1 + jitter)));
  }
  const d = computeCombatStats(baseStats);
  // Apply 4-Quadrant Defense Specialization (draft rules)
  let maxHp = Math.max(60, Math.round(d.max_hp));
  if (rule.quad === 'heavy_armor') {
    d.phys_def = Math.round(d.phys_def * 1.85);
    d.mag_def = Math.max(5, Math.round(d.mag_def * 0.70));
  } else if (rule.quad === 'high_mdef') {
    d.mag_def = Math.round(d.mag_def * 1.45);
    d.phys_def = Math.max(5, Math.round(d.phys_def * 0.70));
  } else if (rule.quad === 'high_dodge') {
    d.dodge_pct = Math.min(75, Number((d.dodge_pct + 22).toFixed(1)));
    maxHp = Math.max(60, Math.round(maxHp * 0.85));
  } else if (rule.quad === 'elite_dodge') {
    d.dodge_pct = Math.min(75, Number((d.dodge_pct + 12).toFixed(1)));
    maxHp = Math.max(60, Math.round(maxHp * 0.85));
  }
  const rawSkills = tpl.skills || [];
  const skills = mg.skillOrder.map((si) => rawSkills[si]).filter(Boolean).map((s) => ({ ...s }));
  const weaponType = tpl.archetype === 'caster' || tpl.archetype === 'healer' ? 'staff' : (tpl.archetype === 'assassin' ? 'dagger' : 'greatsword');
  const isBoss = tpl.tier === 'mini_boss';
  const isElite = tpl.tier === 'elite' || tpl.tier === 'elite_late';
  return {
    id: `mon_${idx}_${monId}`,
    name: tpl.name,
    faction: 'enemy',
    isMonster: true,
    boss: isBoss,
    elite: isElite,
    personalities: tpl.personalities || [],
    baseStats,
    effectiveStats: { ...baseStats },
    equipment: {},
    derived: d,
    maxHp,
    hp: maxHp,
    alive: true,
    coord: pickWalkableCoord(activeMap, 'enemy', idx, frontFirst),
    facing: 3,
    skills,
    weaponType,
    behaviorMode: mg.behaviorMode || tpl.behavior_mode || 'vanguard',
    gambits: buildDefaultGambits ? buildDefaultGambits(skills, tpl.archetype === 'healer' ? 'support' : 'dps') : [],
  };
}

// ---------- Target-Range Fitness Helper ----------
function rangeScore(val, lo, hi, scale = 1.0) {
  if (val >= lo && val <= hi) return 100 * scale;
  const dist = val < lo ? (lo - val) : (val - hi);
  const span = Math.max(1, hi - lo);
  return Math.max(-150 * scale, (100 - (dist / span) * 85) * scale);
}

// ---------- Run One 9-Battle Tower Gauntlet (Blue vs Red) ----------
function runTowerGauntlet(blueGene, redGene, seed) {
  const rng = mulberry32(seed);
  const heroStates = Array.from({ length: 7 }, () => ({ hpPct: 100, fatigue: 0 }));
  const anomalies = { combatErrors: 0, nanCount: 0, maxSteps: 0 };
  const stageRecords = { early: [], mid: [], late: [], elite: [], boss: [] };
  const usedRotation = {};

  // Build 9-battle sequence: 2 early, 3 mid, 2 late, campfire, 1 elite, campfire, 1 boss
  const cOrder = [...CLUSTER_IDS].sort(() => rng() - 0.5);
  const encounters = [
    { stage: 'early', key: cOrder[0], monIds: [...CLUSTERS[cOrder[0]].earlyCore, redGene.clusterFlex[cOrder[0]].early[0]] },
    { stage: 'early', key: cOrder[1], monIds: [...CLUSTERS[cOrder[1]].earlyCore, ...redGene.clusterFlex[cOrder[1]].early] },
    { stage: 'mid',   key: cOrder[2], monIds: [...CLUSTERS[cOrder[2]].midCore, redGene.clusterFlex[cOrder[2]].mid[0]] },
    { stage: 'mid',   key: cOrder[3], monIds: [...CLUSTERS[cOrder[3]].midCore, ...redGene.clusterFlex[cOrder[3]].mid] },
    { stage: 'mid',   key: cOrder[0], monIds: [...CLUSTERS[cOrder[0]].midCore, ...redGene.clusterFlex[cOrder[0]].mid] },
    { stage: 'late',  key: cOrder[1], monIds: [...CLUSTERS[cOrder[1]].lateCore, ...redGene.clusterFlex[cOrder[1]].late] },
    { stage: 'late',  key: cOrder[2], monIds: [...CLUSTERS[cOrder[2]].lateCore, ...redGene.clusterFlex[cOrder[2]].late] },
    { stage: 'campfire', healPct: 35 },
    { stage: 'elite', key: 'elite',   monIds: ['scissor_hand', ...redGene.eliteFlex.slice(0, 3)] },
    { stage: 'campfire', healPct: 50 },
    { stage: 'boss',  key: 'boss',    monIds: ['boss_oathwood_mad_dog', 'enemy_oathwood_pup', 'enemy_oathwood_pup', 'mon_axolotl'] },
  ];

  let wins = 0;
  let wipes = 0;
  let bossCleared = false;
  let totalHpRemain = 0;
  let battleCount = 0;

  for (const enc of encounters) {
    if (enc.stage === 'campfire') {
      for (const st of heroStates) {
        st.hpPct = Math.min(100, st.hpPct + enc.healPct);
        st.fatigue = Math.max(0, st.fatigue - 6);
      }
      continue;
    }

    // Dynamic 5+2 Rotation: sort by encounter preference, demote critically low HP / high fatigue heroes to bench
    const pref = blueGene.rotationPrefs[enc.key] || [0, 1, 2, 3, 4, 5, 6];
    const healthy = [];
    const tired = [];
    for (const hi of pref) {
      const st = heroStates[hi];
      if (st.hpPct < blueGene.benchHpThreshold || st.fatigue >= blueGene.benchFatigueThreshold) tired.push(hi);
      else healthy.push(hi);
    }
    const chosen5 = [...healthy, ...tired].slice(0, 5);
    if (!usedRotation[enc.key]) usedRotation[enc.key] = chosen5;

    const activeMap = HMAPS[Math.floor(rng() * HMAPS.length)];
    const startAvgHpPct = chosen5.reduce((acc, hi) => acc + heroStates[hi].hpPct, 0) / 5;
    const allyUnits = chosen5.map((hi, idx) => buildAllyUnit(blueGene.heroes[hi], idx, heroStates[hi], activeMap, enc.stage));
    const frontFirst = redGene.clusterFlex[enc.key]?.frontFirst ?? true;
    const enemyUnits = enc.monIds.map((mid, idx) => buildMonsterUnit(mid, redGene, idx, activeMap, frontFirst, rng));

    const session = new BattleSession(activeMap, [...allyUnits, ...enemyUnits], { rng });
    let steps = 0;
    const MAX_STEPS = 260;
    try {
      while (!session.finished && steps < MAX_STEPS) {
        session.stepTurn();
        steps++;
      }
    } catch {
      anomalies.combatErrors++;
      wipes++;
      break;
    }
    if (!session.finished && steps >= MAX_STEPS) anomalies.maxSteps++;

    const endAllies = session.units.filter((u) => u.faction === 'ally');
    const endEnemies = session.units.filter((u) => u.faction === 'enemy');
    for (const u of session.units) {
      if (Number.isNaN(u.hp) || Number.isNaN(u.ctb)) anomalies.nanCount++;
    }
    const aliveAllies = endAllies.filter((u) => u.alive).length;
    const aliveEnemies = endEnemies.filter((u) => u.alive).length;
    const victory = aliveEnemies === 0 && aliveAllies > 0;
    const wipe = aliveAllies === 0;
    const koCount = 5 - aliveAllies;
    const rounds = Number(session.cycleNum || 1);

    let endHpSum = 0;
    const addedFatigue = rounds <= 6 ? 0 : Math.min(6, Math.floor((rounds - 5) / 2));
    for (let idx = 0; idx < 5; idx++) {
      const hi = chosen5[idx];
      const u = endAllies[idx];
      const endPct = (!u || !u.alive) ? 10 : Math.max(5, Math.round((u.hp / Math.max(1, u.maxHp)) * 100));
      heroStates[hi].hpPct = endPct;
      heroStates[hi].fatigue = Math.min(10, heroStates[hi].fatigue + addedFatigue);
      endHpSum += endPct;
    }
    // Bench heroes rest slightly (-1 fatigue)
    for (let hi = 0; hi < 7; hi++) {
      if (!chosen5.includes(hi)) heroStates[hi].fatigue = Math.max(0, heroStates[hi].fatigue - 1);
    }

    const netHpLossPct = Math.max(0, startAvgHpPct - endHpSum / 5);
    stageRecords[enc.stage].push({ victory, wipe, koCount, netHpLossPct, rounds });
    battleCount++;
    totalHpRemain += endHpSum / 5;

    if (victory) {
      wins++;
      if (enc.stage === 'boss') bossCleared = true;
    } else if (wipe) {
      wipes++;
      // Reset squad HP to 65% after wipe only for continuing stage telemetry? No: real tower ends on wipe!
      break;
    }
  }

  const blueScore =
    wins * 180 +
    (bossCleared ? 1200 : 0) +
    Math.round((totalHpRemain / Math.max(1, battleCount)) * 8) -
    wipes * 900;

  return { blueScore, wins, wipes, bossCleared, stageRecords, usedRotation, anomalies };
}

function scoreRedFromRecords(allStageRecords) {
  let total = 0;
  const summary = {};
  const calc = (arr) => {
    const n = arr.length || 1;
    const avgLoss = arr.reduce((a, r) => a + r.netHpLossPct, 0) / n;
    const avgKo = arr.reduce((a, r) => a + r.koCount, 0) / n;
    const wipeRate = (arr.filter((r) => r.wipe).length / n) * 100;
    const avgRounds = arr.reduce((a, r) => a + r.rounds, 0) / n;
    return { n: arr.length, avgLoss, avgKo, wipeRate, avgRounds };
  };

  const e = calc(allStageRecords.early);
  let sEarly = rangeScore(e.avgLoss, 10, 20, 1.0) - (e.wipeRate > 1 ? (e.wipeRate - 1) * 25 : 0);
  summary.early = { ...e, score: Math.round(sEarly) };
  total += sEarly;

  const m = calc(allStageRecords.mid);
  let sMid = rangeScore(m.avgLoss, 20, 35, 1.0) - (m.wipeRate > 3 ? (m.wipeRate - 3) * 20 : 0);
  summary.mid = { ...m, score: Math.round(sMid) };
  total += sMid;

  const l = calc(allStageRecords.late);
  let sLate = rangeScore(l.avgLoss, 30, 45, 1.0) - (l.avgKo > 1 ? (l.avgKo - 1) * 60 : 0) - (l.wipeRate > 5 ? (l.wipeRate - 5) * 18 : 0);
  summary.late = { ...l, score: Math.round(sLate) };
  total += sLate;

  const el = calc(allStageRecords.elite);
  let sElite = el.n > 0 ? (rangeScore(el.avgKo, 1.0, 2.0, 1.2) - (el.wipeRate > 10 ? (el.wipeRate - 10) * 15 : 0)) : -50;
  summary.elite = { ...el, score: Math.round(sElite) };
  total += sElite;

  const b = calc(allStageRecords.boss);
  let sBoss = b.n > 0
    ? (rangeScore(b.wipeRate, 15, 25, 1.3) + rangeScore(b.avgRounds, 8, 14, 0.7) - (b.wipeRate > 35 ? (b.wipeRate - 35) * 8 : 0) - (b.wipeRate < 5 ? (5 - b.wipeRate) * 15 : 0))
    : -80;
  summary.boss = { ...b, score: Math.round(sBoss) };
  total += sBoss;

  return { redScore: Math.round(total), summary };
}

// ---------- Worker Thread ----------
if (!isMainThread) {
  parentPort.on('message', (msg) => {
    const results = [];
    for (const job of msg.jobs) {
      const res = runTowerGauntlet(job.blue, job.red, job.seed);
      results.push({ blueIdx: job.blueIdx, redIdx: job.redIdx, res });
    }
    parentPort.postMessage(results);
  });
}

// ---------- Main Evolution Loop ----------
async function main() {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? 'true'];
  }));
  const GENS = Math.max(1, Number(args.gens || 20));
  const POP = Math.max(6, Number(args.pop || 20));
  const RED_POP = Math.max(6, Number(args.redPop || 12));
  const WORKERS = Math.max(1, Math.min(os.cpus().length - 1, Number(args.workers || 2)));
  const OUT_FILE = args.out || 'rl_v5_coevolution_20gen.md';
  const LOG_DIR = path.join(ROOT, 'logs/RL資料庫/現行基準');
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const OUT_PATH = path.join(LOG_DIR, OUT_FILE);

  const rng = mulberry32(20261225);
  let bluePop = Array.from({ length: POP }, () => randomPlayerGenome(rng));
  let redPop = Array.from({ length: RED_POP }, () => randomRedGenome(rng));
  const blueHoF = [];
  const redHoF = [];

  const workers = Array.from({ length: WORKERS }, () => new Worker(__filename));
  const runBatch = (jobs) => new Promise((resolve, reject) => {
    const chunks = Array.from({ length: WORKERS }, () => []);
    jobs.forEach((j, i) => chunks[i % WORKERS].push(j));
    let done = 0;
    const all = [];
    workers.forEach((w, wi) => {
      const onMsg = (res) => {
        w.off('message', onMsg);
        w.off('error', onErr);
        all.push(...res);
        if (++done === WORKERS) resolve(all);
      };
      const onErr = (err) => { w.off('message', onMsg); reject(err); };
      w.on('message', onMsg);
      w.on('error', onErr);
      w.postMessage({ jobs: chunks[wi] });
    });
  });

  const startIso = new Date().toISOString();
  const curve = [];
  const skillStats = new Map();
  let totalErrs = 0, totalNan = 0, totalMaxSteps = 0;
  let globalBestBlue = null;
  let globalBestRed = null;
  const speciesHistory = {};
  for (const m of F1_MONSTERS) speciesHistory[m.id] = [];

  for (let gen = 1; gen <= GENS; gen++) {
    // Pair each blue with 3 red opponents (70% current redPop, 30% redHoF) + ensure every red gets evaluated
    const jobs = [];
    for (let bi = 0; bi < POP; bi++) {
      for (let k = 0; k < 3; k++) {
        const useHof = redHoF.length > 0 && rng() < 0.30;
        const ri = useHof ? -1 : ((bi * 3 + k) % RED_POP);
        const redObj = useHof ? redHoF[Math.floor(rng() * redHoF.length)] : redPop[ri];
        jobs.push({ blueIdx: bi, redIdx: ri, blue: bluePop[bi], red: redObj, seed: gen * 100000 + bi * 100 + k });
      }
    }
    // Also sample blueHoF vs current redPop (30% HoF check for Red)
    if (blueHoF.length > 0) {
      for (let ri = 0; ri < RED_POP; ri++) {
        const bh = blueHoF[Math.floor(rng() * blueHoF.length)];
        jobs.push({ blueIdx: -1, redIdx: ri, blue: bh, red: redPop[ri], seed: gen * 200000 + ri * 17 });
      }
    }

    const batchRes = await runBatch(jobs);
    const blueScores = Array.from({ length: POP }, () => []);
    const blueRotations = Array.from({ length: POP }, () => null);
    const blueBossCleared = Array.from({ length: POP }, () => 0);
    const redRecs = Array.from({ length: RED_POP }, () => ({ early: [], mid: [], late: [], elite: [], boss: [] }));
    const genStageAll = { early: [], mid: [], late: [], elite: [], boss: [] };

    for (const item of batchRes) {
      const { blueIdx, redIdx, res } = item;
      totalErrs += res.anomalies.combatErrors;
      totalNan += res.anomalies.nanCount;
      totalMaxSteps += res.anomalies.maxSteps;

      if (blueIdx >= 0) {
        blueScores[blueIdx].push(res.blueScore);
        if (!blueRotations[blueIdx]) blueRotations[blueIdx] = res.usedRotation;
        if (res.bossCleared) blueBossCleared[blueIdx]++;
      }
      if (redIdx >= 0) {
        for (const stg of Object.keys(genStageAll)) {
          redRecs[redIdx][stg].push(...res.stageRecords[stg]);
        }
      }
      for (const stg of Object.keys(genStageAll)) {
        genStageAll[stg].push(...res.stageRecords[stg]);
      }
    }

    const blueEval = bluePop.map((g, i) => {
      const avg = Math.round(blueScores[i].reduce((a, b) => a + b, 0) / Math.max(1, blueScores[i].length));
      // Record skill stats
      const seen = new Set();
      for (const h of g.heroes) {
        for (const sid of h.skills) {
          if (seen.has(sid)) continue;
          seen.add(sid);
          const cur = skillStats.get(sid) || { count: 0, sum: 0 };
          cur.count++;
          cur.sum += avg;
          skillStats.set(sid, cur);
        }
      }
      return { g, score: avg, rot: blueRotations[i], bossClears: blueBossCleared[i] };
    }).sort((a, b) => b.score - a.score);

    const redEval = redPop.map((g, i) => {
      const r = scoreRedFromRecords(redRecs[i]);
      return { g, score: r.redScore, summary: r.summary };
    }).sort((a, b) => b.score - a.score);

    const bestB = blueEval[0];
    const avgB = Math.round(blueEval.reduce((a, x) => a + x.score, 0) / POP);
    const bestR = redEval[0];
    const avgR = Math.round(redEval.reduce((a, x) => a + x.score, 0) / RED_POP);
    const genSummary = scoreRedFromRecords(genStageAll).summary;

    if (!globalBestBlue || bestB.score > globalBestBlue.score) globalBestBlue = bestB;
    if (!globalBestRed || bestR.score > globalBestRed.score) globalBestRed = bestR;
    blueHoF.push(bestB.g);
    redHoF.push(bestR.g);
    if (blueHoF.length > 10) blueHoF.shift();
    if (redHoF.length > 10) redHoF.shift();

    // Track top 3 red genomes' species stat vectors for subspecies detection
    for (let k = 0; k < Math.min(3, redEval.length); k++) {
      for (const m of F1_MONSTERS) {
        speciesHistory[m.id].push(redEval[k].g.species[m.id].stats);
      }
    }

    const bossClearPct = Math.round((blueEval.reduce((a, x) => a + x.bossClears, 0) / (POP * 3)) * 100);
    curve.push({ gen, bestB: bestB.score, avgB, bestR: bestR.score, avgR, bossClearPct, genSummary });

    console.log(`[Gen ${gen}/${GENS}] Blue best=${bestB.score} avg=${avgB} | Red best=${bestR.score} avg=${avgR} | BossClear=${bossClearPct}% errs=${totalErrs}`);

    // Write live checkpoint (compatible with rl_monitor.ps1)
    const top15 = [...skillStats.entries()]
      .filter(([, v]) => v.count >= 5)
      .map(([id, v]) => ({ id, name: skillById.get(id)?.name || id, count: v.count, avg: Math.round(v.sum / v.count) }))
      .sort((a, b) => b.avg - a.avg)
      .slice(0, 15);

    const lines = [
      `# 《界門裂隙》RL v5 紅藍對抗共同演化報告（${GENS}代 × 藍${POP}／紅${RED_POP} × 9戰連續爬塔）`,
      `- **規則基準**：依 \`00_常用與文件中心/怪物RL對抗演化標準_編修稿.txt\`（真實 F1 十一怪含枯木弓手、4 半固定群落、±20% 總和鎖死、四象限防禦、5＋2 動態輪替、30% 名人堂）`,
      `- **進度狀態**：已完成 **Gen ${gen} / ${GENS}**（${WORKERS} 執行緒背景運行）`,
      `- **開始時間**：${startIso} ｜ **最新寫入**：${new Date().toISOString()}`,
      '',
      '## 一、紅藍對抗演化曲線',
      '| 世代 | 藍方最佳 | 藍方平均 | 紅方目標分 | 紅方平均 | 層主通關率 |',
      '| :---: | :---: | :---: | :---: | :---: | :---: |',
      ...curve.filter((c, i) => i === 0 || c.gen % 5 === 0 || i === curve.length - 1).map((c) =>
        `| Gen ${c.gen} | **${c.bestB}** | ${c.avgB} | **${c.bestR}** | ${c.avgR} | ${c.bossClearPct}% |`
      ),
      '',
      '## 二、各階段怪物目標命中率（最新世代全場統計 vs. 編修稿目標）',
      '| 階段 | 編修稿目標區間 | 實測平均損血 | 實測平均 KO | 實測滅團率 | 平均輪次 | 目標評分 |',
      '| :--- | :--- | :---: | :---: | :---: | :---: | :---: |',
      `| 前段（1–4階） | 損血 10–20%、滅團 ≤1% | ${genSummary.early.avgLoss.toFixed(1)}% | ${genSummary.early.avgKo.toFixed(2)} | ${genSummary.early.wipeRate.toFixed(1)}% | ${genSummary.early.avgRounds.toFixed(1)} | ${genSummary.early.score} |`,
      `| 中段（5–8階） | 損血 20–35%、滅團 ≤3% | ${genSummary.mid.avgLoss.toFixed(1)}% | ${genSummary.mid.avgKo.toFixed(2)} | ${genSummary.mid.wipeRate.toFixed(1)}% | ${genSummary.mid.avgRounds.toFixed(1)} | ${genSummary.mid.score} |`,
      `| 後段（9–11階） | 損血 30–45%、KO ≤1、滅團 ≤5% | ${genSummary.late.avgLoss.toFixed(1)}% | ${genSummary.late.avgKo.toFixed(2)} | ${genSummary.late.wipeRate.toFixed(1)}% | ${genSummary.late.avgRounds.toFixed(1)} | ${genSummary.late.score} |`,
      `| 菁英戰 | KO 1–2 人、滅團 ≤10% | ${genSummary.elite.avgLoss.toFixed(1)}% | ${genSummary.elite.avgKo.toFixed(2)} | ${genSummary.elite.wipeRate.toFixed(1)}% | ${genSummary.elite.avgRounds.toFixed(1)} | ${genSummary.elite.score} |`,
      `| 層主戰 | 滅團 15–25%、8–14 輪 | ${genSummary.boss.avgLoss.toFixed(1)}% | ${genSummary.boss.avgKo.toFixed(2)} | ${genSummary.boss.wipeRate.toFixed(1)}% | ${genSummary.boss.avgRounds.toFixed(1)} | ${genSummary.boss.score} |`,
      '',
      '## 三、藍方冠軍 7 人陣容與 5＋2 動態輪替',
      `- **板凳輪替門檻**：血量 < \`${globalBestBlue.g.benchHpThreshold}%\` 或久戰疲勞 ≥ \`${globalBestBlue.g.benchFatigueThreshold}\` 層`,
      ...globalBestBlue.g.heroes.map((h, i) => {
        const sStr = STAT_KEYS.map((k) => `${k}${h.stats[k]}`).join('/');
        const skStr = h.skills.map((id) => `\`${skillById.get(id)?.name || id}\``).join('、');
        return `  - 英雄 #${i + 1}（${h.weapon}｜${sStr}）：${skStr}`;
      }),
      '- **各群落／關卡首發輪替名單**：',
      ...ENCOUNTER_KEYS.map((ek) => {
        const label = CLUSTERS[ek]?.name || (ek === 'elite' ? '💀 菁英戰' : '👑 層主戰');
        const list = (globalBestBlue.g.rotationPrefs[ek] || [0, 1, 2, 3, 4]).slice(0, 5).map((i) => `#${i + 1}`).join(', ');
        const bench = (globalBestBlue.g.rotationPrefs[ek] || [0, 1, 2, 3, 4, 5, 6]).slice(5).map((i) => `#${i + 1}`).join(', ');
        return `  - ${label}：首發 [${list}] ｜ 板凳 [${bench}]`;
      }),
      '',
      '## 四、90 招表現 Top 15',
      '| 排名 | 招式名稱 | 登場次數 | 平均藍方分數 |',
      '| :---: | :--- | :---: | :---: |',
      ...top15.map((x, i) => `| #${i + 1} | ${x.name} (\`${x.id}\`) | ${x.count} | **${x.avg}** |`),
      '',
      '## 五、紅方冠軍群落編組與物種亞種候選偵測（±20% 總和鎖死）',
      ...CLUSTER_IDS.map((cid) => {
        const cf = globalBestRed.g.clusterFlex[cid];
        return `- **${CLUSTERS[cid].name}**（後段 3＋2 自選）：彈性 [${cf.late.map((id) => monById.get(id)?.name || id).join('、')}]`;
      }),
      '',
      '| 怪物名稱 | 原基準六維 | 紅方冠軍六維（±20%） | 亞種分化訊號（歷代前 3 離散度） |',
      '| :--- | :--- | :--- | :--- |',
      ...F1_MONSTERS.map((m) => {
        const scBase = getScaledMonsterBaseStats(m.id);
        const bStr = STAT_KEYS.map((k) => `${k}${scBase[k]}`).join('/');
        const eSt = globalBestRed.g.species[m.id].stats;
        const eStr = STAT_KEYS.map((k) => `${k}${eSt[k]}`).join('/');
        const hist = speciesHistory[m.id];
        let maxSpread = 0;
        let spreadStat = '-';
        for (const k of STAT_KEYS) {
          const vals = hist.map((s) => s[k]);
          const sp = Math.max(...vals) - Math.min(...vals);
          if (sp > maxSpread) { maxSpread = sp; spreadStat = k; }
        }
        const sig = maxSpread >= 8 ? `⭐ 候選亞種（${spreadStat} 跨距 ${maxSpread}）` : `單一收斂（最大跨距 ${maxSpread}）`;
        return `| ${m.name} | ${bStr} | ${eStr} | ${sig} |`;
      }),
      '',
      '## 六、底層引擎健檢',
      `- 戰棋引擎拋錯：**${totalErrs}** ｜ 超 260 步場次：**${totalMaxSteps}** ｜ NaN 異常：**${totalNan}**`,
    ];
    fs.writeFileSync(OUT_PATH, lines.join('\n'), 'utf8');

    // Evolve next generation (Elitism + Tournament Crossover + Mutation)
    if (gen < GENS) {
      const nextBlue = [blueEval[0].g, blueEval[1].g];
      while (nextBlue.length < POP) {
        const p1 = blueEval[Math.floor(rng() * Math.min(8, POP))].g;
        const p2 = blueEval[Math.floor(rng() * Math.min(8, POP))].g;
        nextBlue.push(mutatePlayer(crossoverPlayer(p1, p2, rng), rng));
      }
      bluePop = nextBlue;

      const nextRed = [redEval[0].g, redEval[1].g];
      while (nextRed.length < RED_POP) {
        const p1 = redEval[Math.floor(rng() * Math.min(6, RED_POP))].g;
        const p2 = redEval[Math.floor(rng() * Math.min(6, RED_POP))].g;
        nextRed.push(mutateRed(crossoverRed(p1, p2, rng), rng));
      }
      redPop = nextRed;
    }
  }

  for (const w of workers) await w.terminate();
  console.log('=== RL v5 CONSTRAINED COEVOLUTION COMPLETE ===');
}

if (isMainThread) main();
