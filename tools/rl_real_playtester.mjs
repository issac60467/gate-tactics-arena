#!/usr/bin/env node
/**
 * tools/rl_real_playtester.mjs (v3 — Strict Legality + Free 150-pt Stat & Gear Allocation)
 * TRUE Evolutionary RL Autonomous Playtester (0-Token, Multi-Core Background Long-Run)
 * Integrates ALL FOUR real deterministic engines with 100% STRICT LEGALITY:
 *   1) Free 6-stat allocation per starter (fixed 150-pt starting budget, min 10 / max 55) + free weapon & armor class genes
 *   2) 100% strict `reqStats`, `weapons`, and deployment weight cap (`floor(nakedSum / 10)`) enforcement on all 90 skills
 *   3) Real 15x13 Hex Combat (v0.9.62 Battle Fatigue + v0.9.63 Summon 6/4 Resonance + v0.9.64 sk_406_1 CD 1)
 *   4) Real Overworld (48h World Coordinate Limit) + Real Forging + Real Guild Sim
 *
 * Usage:
 *   node tools/rl_real_playtester.mjs --gens=20 --pop=30 --days=180 --workers=2 --out=rl_v0964_strict_legal_20gen.md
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
import { forgeEquipment, FORGE_TIERS, getEquipReqNakedSum } from '../web/js/forge_engine.js';
import {
  generateOverworldState,
  stepOverworldHours,
  calcWearIndex,
  calcSquadEncumbrance,
  startTentCamp,
  useTeleportBeacon,
  returnFromUnlockedRestPoint,
  settleExpeditionReturnToInfirmary,
  finishSquadBattle,
  resolvePendingDecision,
  EXPEDITION_CARRY_CAPS,
  createRng,
} from '../web/js/overworld_engine.js';
import {
  createInitialGuildState,
  advanceGuildDay,
  signLoyaltyContract,
  assignViceGuildmaster,
  ensureNpcGuildRosters,
  resolvePoachOffer,
  attemptPlayerPoachNpcMember,
  resolveRetirementDecision,
  addMemberGrowthXp,
  calcActualMonthlySalary,
  getNakedStatSum,
} from '../web/js/guild_sim_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const skillsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/skills/all_90_skills.json'), 'utf8'));
loadAll90Skills(skillsJson.skills);
const ALL_SKILLS = skillsJson.skills;
const skillById = new Map(ALL_SKILLS.map((s) => [s.id, s]));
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
const owCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/overworld_config.json'), 'utf8'));
const guildCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/guild_sim_config.json'), 'utf8'));

const STAT_KEYS = ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'];
const START_STAT_BUDGET = 145; // Matches formulas.js real tavern recruit starting sum
const F1_FLOOR_CAP = 165;      // Matches formulas.js Area 1 Floor 1 naked cap
const POLICIES = ['gather_and_push', 'focus_push', 'gather_only'];
const FORGE_PRIOS = ['weapon_first', 'armor_first', 'balanced'];
const WEAPON_POOL = ['greatsword', 'shield_sword', 'polearm', 'dagger', 'bow', 'staff'];
const ARMOR_POOL = ['plate', 'leather', 'robe'];

// Load real F1 10 monsters (read-only; Round 2 simulation-only scaling & 4-quadrant defense)
const f1MonstersJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/monsters/area1_floor1.json'), 'utf8'));
const F1_MONSTERS = Array.isArray(f1MonstersJson) ? f1MonstersJson : (f1MonstersJson.monsters || Object.values(f1MonstersJson));
const monById = new Map(F1_MONSTERS.map((m) => [m.id, m]));
const MONSTER_TARGET_SUM = {
  mon_boar: 130, mon_cat: 130, enemy_oathwood_pup: 130, mon_axolotl: 130,
  v1_knight_boar: 155, v1_mage_cat: 155, v1_rogue_cat_girl: 155, wood_archer: 155,
  scissor_hand: 195, elite_scissor_hand: 210, boss_oathwood_mad_dog: 235,
};
const MONSTER_QUAD = {
  mon_boar: 'heavy_armor', v1_knight_boar: 'heavy_armor',
  mon_axolotl: 'high_mdef', v1_mage_cat: 'high_mdef',
  mon_cat: 'high_dodge', v1_rogue_cat_girl: 'high_dodge',
  scissor_hand: 'elite_dodge', elite_scissor_hand: 'elite_dodge',
  enemy_oathwood_pup: 'balanced', wood_archer: 'balanced', boss_oathwood_mad_dog: 'balanced',
};
const OW_CLUSTERS = {
  territorial_boar: {
    name: '🐗 守礦重裝群',
    early: ['mon_boar', 'mon_axolotl', 'mon_boar'],
    mid:   ['v1_knight_boar', 'mon_boar', 'mon_axolotl', 'mon_boar'],
    late:  ['v1_knight_boar', 'mon_boar', 'mon_boar', 'mon_axolotl', 'v1_knight_boar'],
  },
  patrol_hound: {
    name: '🐺 巡邏獵犬群',
    early: ['enemy_oathwood_pup', 'enemy_oathwood_pup', 'mon_cat'],
    mid:   ['enemy_oathwood_pup', 'enemy_oathwood_pup', 'wood_archer', 'v1_mage_cat'],
    late:  ['enemy_oathwood_pup', 'enemy_oathwood_pup', 'wood_archer', 'v1_mage_cat', 'mon_cat'],
  },
  stalker_cat: {
    name: '🐱 潛行黃雀群',
    early: ['mon_cat', 'enemy_oathwood_pup', 'mon_cat'],
    mid:   ['v1_rogue_cat_girl', 'mon_cat', 'wood_archer', 'enemy_oathwood_pup'],
    late:  ['v1_rogue_cat_girl', 'mon_cat', 'wood_archer', 'wood_archer', 'v1_mage_cat'],
  },
  magic_mix: {
    name: '🔮 魔導混編群',
    early: ['mon_axolotl', 'mon_boar', 'mon_cat'],
    mid:   ['v1_mage_cat', 'mon_axolotl', 'v1_knight_boar', 'wood_archer'],
    late:  ['v1_mage_cat', 'mon_axolotl', 'v1_mage_cat', 'v1_knight_boar', 'wood_archer'],
  },
};
const OW_CLUSTER_IDS = Object.keys(OW_CLUSTERS);

const WEAPON_STAT_AFFINITY = {
  greatsword:   { pri: ['STR', 'CON'], armor: ['plate', 'leather'] },
  shield_sword: { pri: ['CON', 'STR', 'CHA'], armor: ['plate', 'leather'] },
  polearm:      { pri: ['STR', 'CON', 'PER'], armor: ['plate', 'leather'] },
  dagger:       { pri: ['AGI', 'PER', 'STR'], armor: ['leather'] },
  bow:          { pri: ['PER', 'AGI', 'STR'], armor: ['leather', 'robe'] },
  staff:        { pri: ['MAG', 'CHA', 'CON'], armor: ['robe', 'leather'] },
};

function randomStatBuild(rng, weaponType = null) {
  const st = { STR: 10, AGI: 10, CON: 10, PER: 10, MAG: 10, CHA: 10 };
  let rem = START_STAT_BUDGET - 60;
  const aff = weaponType && WEAPON_STAT_AFFINITY[weaponType] ? WEAPON_STAT_AFFINITY[weaponType].pri : null;
  const p1 = aff && rng() < 0.85 ? aff[0] : STAT_KEYS[Math.floor(rng() * 6)];
  const p2 = aff && rng() < 0.80 ? aff[1 % aff.length] : STAT_KEYS[Math.floor(rng() * 6)];
  const p3 = aff && aff.length >= 3 && rng() < 0.65 ? aff[2] : STAT_KEYS[Math.floor(rng() * 6)];
  while (rem > 0) {
    const roll = rng();
    const k = roll < 0.42 ? p1 : (roll < 0.68 ? p2 : (roll < 0.82 ? p3 : STAT_KEYS[Math.floor(rng() * 6)]));
    if (st[k] < 55) {
      const add = Math.min(rem, 55 - st[k], 1 + Math.floor(rng() * 5));
      st[k] += add;
      rem -= add;
    }
  }
  return st;
}

function mutateStatBuild(sA, sB, rng) {
  const base = rng() < 0.5 ? { ...sA } : { ...sB };
  // Transfer points between stats while preserving exact START_STAT_BUDGET = 150
  const swaps = 1 + Math.floor(rng() * 3);
  for (let i = 0; i < swaps; i++) {
    const from = STAT_KEYS[Math.floor(rng() * 6)];
    const to = STAT_KEYS[Math.floor(rng() * 6)];
    if (from === to) continue;
    const maxMove = Math.min(base[from] - 10, 55 - base[to], 8);
    if (maxMove > 0) {
      const amt = 1 + Math.floor(rng() * maxMove);
      base[from] -= amt;
      base[to] += amt;
    }
  }
  return base;
}

function isSkillLegalForHero(sk, baseStats, weaponType) {
  if (!sk) return false;
  if (Array.isArray(sk.weapons) && sk.weapons.length > 0 && !sk.weapons.includes(weaponType)) return false;
  const req = sk.reqStats || {};
  for (const [k, v] of Object.entries(req)) {
    if ((baseStats[k] || 0) < Number(v || 0)) return false;
  }
  return true;
}

function getUnlockedPool(baseStats, weaponType) {
  return ALL_SKILLS.filter((sk) => isSkillLegalForHero(sk, baseStats, weaponType));
}

function repairLegalLoadout(preferredIds, baseStats, weaponType, rng) {
  const unlocked = getUnlockedPool(baseStats, weaponType);
  if (unlocked.length === 0) return [];
  const nakedSum = STAT_KEYS.reduce((s, k) => s + (baseStats[k] || 0), 0);
  const weightCap = Math.max(10, Math.floor(nakedSum / 10));
  const out = [];
  const used = new Set();
  let usedW = 0;

  // 1) Keep still-legal preferred skills within weightCap
  for (const id of preferredIds || []) {
    if (out.length >= 5) break;
    const sk = skillById.get(id);
    if (!sk || used.has(id) || !isSkillLegalForHero(sk, baseStats, weaponType)) continue;
    const w = Number(sk.weight || 2);
    if (usedW + w <= weightCap) {
      out.push(id);
      used.add(id);
      usedW += w;
    }
  }
  // 2) Fill remaining slots legally from unlocked pool
  let guard = 0;
  while (out.length < 5 && guard++ < 40) {
    const sk = unlocked[Math.floor(rng() * unlocked.length)];
    if (!sk || used.has(sk.id)) continue;
    const w = Number(sk.weight || 2);
    if (usedW + w <= weightCap) {
      out.push(sk.id);
      used.add(sk.id);
      usedW += w;
    }
  }
  return out;
}

function randomGenome(rng) {
  const weaponTypes = Array.from({ length: 7 }, (_, i) => WEAPON_POOL[i < 6 ? i : Math.floor(rng() * WEAPON_POOL.length)]);
  weaponTypes.sort(() => rng() - 0.5);
  const statBuilds = Array.from({ length: 7 }, (_, i) => randomStatBuild(rng, weaponTypes[i]));
  const armorClasses = Array.from({ length: 7 }, (_, i) => {
    const pool = WEAPON_STAT_AFFINITY[weaponTypes[i]]?.armor || ARMOR_POOL;
    return rng() < 0.85 ? pool[Math.floor(rng() * pool.length)] : ARMOR_POOL[Math.floor(rng() * ARMOR_POOL.length)];
  });
  const skillLoadouts = Array.from({ length: 7 }, (_, i) => repairLegalLoadout([], statBuilds[i], weaponTypes[i], rng));
  const branchPicks = Array.from({ length: 7 }, (_, i) => {
    const bp = {};
    for (const sid of skillLoadouts[i]) {
      const sk = skillById.get(sid);
      if (sk?.branches?.length && rng() < 0.35) {
        bp[sid] = sk.branches[Math.floor(rng() * sk.branches.length)].id;
      }
    }
    return bp;
  });
  const rotationPrefs = {};
  for (const cid of OW_CLUSTER_IDS) {
    rotationPrefs[cid] = [0, 1, 2, 3, 4, 5, 6].sort(() => rng() - 0.5);
  }
  return {
    policyIdx: Math.floor(rng() * 3),
    retreatWear: Math.round(45 + rng() * 55),
    fightFrenziedProb: Number(rng().toFixed(2)),
    carryTents: Math.floor(rng() * 3),
    carryBeacons: rng() < 0.6 ? 1 : 0,
    signContractProb: Number(rng().toFixed(2)),
    poachNpcProb: Number(rng().toFixed(2)),
    useViceGm: rng() < 0.5 ? 1 : 0,
    poachActionIdx: Math.floor(rng() * 3),
    maxExpedHours: Math.round(14 + rng() * 32), // 14..46h (respecting 48h coordinate limit!)
    forgeReserve: Math.round(30 + rng() * 140),
    targetForgeTier: 1 + Math.floor(rng() * 2), // T1..T2 (realistic F1/F2)
    forgePrioIdx: Math.floor(rng() * 3),
    benchHpThreshold: Math.round(30 + rng() * 35),
    benchFatigueThreshold: Math.round(4 + rng() * 4),
    rotationPrefs,
    statBuilds,
    weaponTypes,
    armorClasses,
    skillLoadouts,
    branchPicks,
  };
}

function mutateGenome(pA, pB, rng) {
  const pick = (k) => (rng() < 0.5 ? pA[k] : pB[k]);
  const statBuilds = Array.from({ length: 7 }, (_, i) =>
    rng() < 0.35 ? mutateStatBuild(pA.statBuilds[i], pB.statBuilds[i], rng) : { ...(rng() < 0.5 ? pA.statBuilds[i] : pB.statBuilds[i]) }
  );
  const weaponTypes = Array.from({ length: 7 }, (_, i) =>
    rng() < 0.15 ? WEAPON_POOL[Math.floor(rng() * WEAPON_POOL.length)] : (rng() < 0.5 ? pA.weaponTypes[i] : pB.weaponTypes[i])
  );
  const armorClasses = Array.from({ length: 7 }, (_, i) =>
    rng() < 0.15 ? ARMOR_POOL[Math.floor(rng() * ARMOR_POOL.length)] : (rng() < 0.5 ? pA.armorClasses[i] : pB.armorClasses[i])
  );
  const skillLoadouts = Array.from({ length: 7 }, (_, i) => {
    const src = [...(rng() < 0.5 ? pA.skillLoadouts[i] : pB.skillLoadouts[i])];
    if (rng() < 0.40 && src.length > 0) {
      const unlocked = getUnlockedPool(statBuilds[i], weaponTypes[i]);
      if (unlocked.length > 0) {
        const cand = unlocked[Math.floor(rng() * unlocked.length)].id;
        src[Math.floor(rng() * src.length)] = cand;
      }
    }
    return repairLegalLoadout(src, statBuilds[i], weaponTypes[i], rng);
  });
  const branchPicks = Array.from({ length: 7 }, (_, i) => {
    const bp = { ...((rng() < 0.5 ? pA.branchPicks?.[i] : pB.branchPicks?.[i]) || {}) };
    for (const sid of skillLoadouts[i]) {
      if (rng() < 0.25) {
        const sk = skillById.get(sid);
        if (sk?.branches?.length) {
          bp[sid] = rng() < 0.25 ? null : sk.branches[Math.floor(rng() * sk.branches.length)].id;
        }
      }
    }
    return bp;
  });
  const rotationPrefs = {};
  for (const cid of OW_CLUSTER_IDS) {
    const arr = [...((rng() < 0.5 ? pA.rotationPrefs?.[cid] : pB.rotationPrefs?.[cid]) || [0, 1, 2, 3, 4, 5, 6])];
    if (rng() < 0.30) {
      const i = Math.floor(rng() * 7);
      const j = Math.floor(rng() * 7);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    rotationPrefs[cid] = arr;
  }

  const g = {
    policyIdx: pick('policyIdx'),
    retreatWear: pick('retreatWear'),
    fightFrenziedProb: pick('fightFrenziedProb'),
    carryTents: pick('carryTents'),
    carryBeacons: pick('carryBeacons'),
    signContractProb: pick('signContractProb'),
    poachNpcProb: pick('poachNpcProb'),
    useViceGm: pick('useViceGm'),
    poachActionIdx: pick('poachActionIdx'),
    maxExpedHours: pick('maxExpedHours'),
    forgeReserve: pick('forgeReserve'),
    targetForgeTier: pick('targetForgeTier'),
    forgePrioIdx: pick('forgePrioIdx'),
    benchHpThreshold: pick('benchHpThreshold'),
    benchFatigueThreshold: pick('benchFatigueThreshold'),
    rotationPrefs,
    statBuilds,
    weaponTypes,
    armorClasses,
    skillLoadouts,
    branchPicks,
  };
  if (rng() < 0.25) g.benchHpThreshold = Math.max(20, Math.min(75, g.benchHpThreshold + Math.round((rng() - 0.5) * 16)));
  if (rng() < 0.25) g.benchFatigueThreshold = Math.max(2, Math.min(9, g.benchFatigueThreshold + (rng() < 0.5 ? -1 : 1)));
  if (rng() < 0.20) g.policyIdx = Math.floor(rng() * 3);
  if (rng() < 0.30) g.retreatWear = Math.max(35, Math.min(105, g.retreatWear + Math.round((rng() - 0.5) * 24)));
  if (rng() < 0.25) g.fightFrenziedProb = Number(Math.max(0, Math.min(1, g.fightFrenziedProb + (rng() - 0.5) * 0.4)).toFixed(2));
  if (rng() < 0.20) g.carryTents = Math.floor(rng() * 3);
  if (rng() < 0.20) g.carryBeacons = rng() < 0.5 ? 1 : 0;
  if (rng() < 0.25) g.signContractProb = Number(Math.max(0, Math.min(1, g.signContractProb + (rng() - 0.5) * 0.4)).toFixed(2));
  if (rng() < 0.25) g.poachNpcProb = Number(Math.max(0, Math.min(1, g.poachNpcProb + (rng() - 0.5) * 0.4)).toFixed(2));
  if (rng() < 0.15) g.useViceGm = 1 - g.useViceGm;
  if (rng() < 0.20) g.poachActionIdx = Math.floor(rng() * 3);
  if (rng() < 0.25) g.maxExpedHours = Math.max(12, Math.min(46, g.maxExpedHours + Math.round((rng() - 0.5) * 14)));
  if (rng() < 0.25) g.forgeReserve = Math.max(15, Math.min(240, g.forgeReserve + Math.round((rng() - 0.5) * 50)));
  if (rng() < 0.20) g.targetForgeTier = 1 + Math.floor(rng() * 2);
  if (rng() < 0.20) g.forgePrioIdx = Math.floor(rng() * 3);
  return g;
}

function applyGearToStats(baseStats, gearMap = {}) {
  const eff = { ...baseStats };
  for (const eq of Object.values(gearMap || {})) {
    if (!eq) continue;
    if (eq.baseStat?.key && eq.baseStat?.val) {
      eff[eq.baseStat.key] = Math.min(150, (eff[eq.baseStat.key] || 0) + Number(eq.baseStat.val));
    }
    if (eq.secondaryBaseStat?.key && eq.secondaryBaseStat?.val) {
      eff[eq.secondaryBaseStat.key] = Math.min(150, (eff[eq.secondaryBaseStat.key] || 0) + Number(eq.secondaryBaseStat.val));
    }
  }
  return eff;
}

function applySkillWithBranch(sk, branchId, weaponType = null) {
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
  if (weaponType === 'polearm' && out.category === '武器戰技' && out.range === 1) {
    out.range = 2;
  }
  return out;
}

function inferHeroBehaviorMode(weaponType, skills) {
  const hasSupport = (skills || []).some((s) => s.heal_base_mult || s.heal_max_hp_pct || s.shield_max_hp_pct || s.purify);
  if (weaponType === 'staff') return hasSupport ? 'support' : 'kite';
  if (hasSupport && weaponType === 'shield_sword') return 'hold_line';
  if (weaponType === 'shield_sword' || weaponType === 'polearm') return 'hold_line';
  if (weaponType === 'bow') return 'snipe';
  if (weaponType === 'dagger') return 'flank';
  return 'vanguard';
}

function makeCombatUnit(m, faction, idx, hpMult, statMult, loadoutIds, weaponType, gearMap = {}, wearInfo = null, activeMap = null, branchMap = null) {
  const baseStats = {};
  for (const k of STAT_KEYS) {
    baseStats[k] = Math.max(10, Math.round((m.baseStats?.[k] ?? 24) * statMult));
  }
  const effectiveStats = applyGearToStats(baseStats, gearMap);
  const d = computeCombatStats(effectiveStats);
  if (weaponType === 'shield_sword') {
    d.block_pct = Number(Math.min(80, (d.block_pct || 0) + 8).toFixed(1));
  }
  // Strict legality guard at battle entry (with optional evolved branch within weight cap!)
  const legalIds = faction === 'ally'
    ? (loadoutIds || []).filter((id) => isSkillLegalForHero(skillById.get(id), m.baseStats || baseStats, weaponType))
    : (loadoutIds || ['sk_401_1', 'sk_402_1', 'sk_405_1']);
  const skills = legalIds.map((id) => applySkillWithBranch(skillById.get(id), branchMap?.[id], weaponType)).filter(Boolean);
  // Pick guaranteed walkable tile on multi-terrain map
  let col = faction === 'ally' ? 2 + (idx % 2) : 11 + (idx % 2);
  let row = 2 + idx * 2;
  let coord = offsetToCube(col, row);
  if (activeMap?.tiles) {
    const k = `${coord.q},${coord.r}`;
    const t = activeMap.tiles.get(k);
    if (!t || t.terrain === 'wall' || t.terrain === 'chasm') {
      const cands = [...activeMap.tiles.values()].filter((x) => x.terrain !== 'wall' && x.terrain !== 'chasm' && (faction === 'ally' ? x.col <= 4 : x.col >= 10));
      if (cands.length > 0) {
        const pick = cands[idx % cands.length];
        coord = pick.coord;
      }
    }
  }
  const maxHp = Math.max(50, Math.round(d.max_hp));
  const curHp = Math.max(1, Math.round(maxHp * hpMult));
  const behaviorMode = inferHeroBehaviorMode(weaponType || 'greatsword', skills);
  const heroStub = { weaponType: weaponType || 'greatsword', skillBranches: branchMap || {} };
  return {
    id: `${faction}_${m.id || idx}`,
    name: m.name || `${faction}_${idx}`,
    faction,
    isMonster: faction === 'enemy',
    baseStats,
    effectiveStats,
    equipment: gearMap,
    derived: d,
    maxHp,
    hp: curHp,
    alive: true,
    coord,
    facing: faction === 'ally' ? 0 : 3,
    skills,
    weaponType: weaponType || 'greatsword',
    behaviorMode,
    gambits: buildBehaviorPresetGambits ? buildBehaviorPresetGambits(skills, behaviorMode) : (buildDefaultGambits ? buildDefaultGambits(skills, heroStub) : []),
    battleFatigue: Number(wearInfo?.battleFatigue || 0),
    battleFatigueHealMult: Number(wearInfo?.battleFatigueHealMult ?? 1.0),
  };
}

function getScaledF1MonsterStats(monId, isFrenzied, rng) {
  const tpl = monById.get(monId);
  const raw = tpl.stats;
  const origSum = STAT_KEYS.reduce((a, k) => a + raw[k], 0);
  const targetSum = Math.round((MONSTER_TARGET_SUM[monId] || origSum) * (isFrenzied ? 1.20 : 1.0));
  const scale = targetSum / Math.max(1, origSum);
  const out = {};
  for (const k of STAT_KEYS) {
    const jitter = (rng() - 0.5) * 0.06;
    out[k] = Math.max(6, Math.round(raw[k] * scale * (1 + jitter)));
  }
  return out;
}

function buildRealF1MonsterUnit(monId, idx, isFrenzied, activeMap, rng) {
  const tpl = monById.get(monId);
  const baseStats = getScaledF1MonsterStats(monId, isFrenzied, rng);
  const d = computeCombatStats(baseStats);
  let maxHp = Math.max(60, Math.round(d.max_hp));
  const quad = MONSTER_QUAD[monId] || 'balanced';
  if (quad === 'heavy_armor') {
    d.phys_def = Math.round(d.phys_def * 1.85);
    d.mag_def = Math.max(5, Math.round(d.mag_def * 0.70));
  } else if (quad === 'high_mdef') {
    d.mag_def = Math.round(d.mag_def * 1.45);
    d.phys_def = Math.max(5, Math.round(d.phys_def * 0.70));
  } else if (quad === 'high_dodge') {
    d.dodge_pct = Math.min(75, Number((d.dodge_pct + 22).toFixed(1)));
    maxHp = Math.max(60, Math.round(maxHp * 0.85));
  } else if (quad === 'elite_dodge') {
    d.dodge_pct = Math.min(75, Number((d.dodge_pct + 12).toFixed(1)));
    maxHp = Math.max(60, Math.round(maxHp * 0.85));
  }
  let col = 11 + (idx % 2);
  let row = Math.min(11, Math.max(1, 2 + idx * 2));
  let coord = offsetToCube(col, row);
  if (activeMap?.tiles) {
    const t = activeMap.tiles.get(`${coord.q},${coord.r}`);
    if (!t || t.terrain === 'wall' || t.terrain === 'chasm') {
      const cands = [...activeMap.tiles.values()].filter((x) => x.terrain !== 'wall' && x.terrain !== 'chasm' && x.col >= 10);
      if (cands.length > 0) coord = cands[idx % cands.length].coord;
    }
  }
  const skills = (tpl.skills || []).map((s) => ({ ...s }));
  const weaponType = tpl.archetype === 'archer' ? 'bow' : (tpl.archetype === 'caster' || tpl.archetype === 'healer' ? 'staff' : (tpl.archetype === 'assassin' ? 'dagger' : 'greatsword'));
  return {
    id: `mon_${idx}_${monId}`,
    name: `${isFrenzied ? '狂化' : ''}${tpl.name}`,
    faction: 'enemy',
    isMonster: true,
    defSpec: tpl.defSpec || quad,
    _defSpecApplied: true,
    boss: tpl.tier === 'mini_boss',
    elite: tpl.tier === 'elite' || tpl.tier === 'elite_late',
    personalities: tpl.personalities || [],
    baseStats,
    effectiveStats: { ...baseStats },
    equipment: {},
    derived: d,
    maxHp,
    hp: maxHp,
    alive: true,
    coord,
    facing: 3,
    skills,
    weaponType,
    behaviorMode: tpl.behavior_mode || 'vanguard',
    gambits: buildDefaultGambits ? buildDefaultGambits(skills, tpl.archetype === 'healer' ? 'support' : 'dps') : [],
  };
}

function classifyOverworldCluster(monsterObj, rng) {
  const beh = monsterObj?.behavior || monsterObj?.overworld_behavior;
  if (beh === 'territorial') return 'territorial_boar';
  if (beh === 'stalker') return 'stalker_cat';
  if (beh === 'patrol') return rng() < 0.65 ? 'patrol_hound' : 'magic_mix';
  return OW_CLUSTER_IDS[Math.floor(rng() * OW_CLUSTER_IDS.length)];
}

function runRealTacticalBattle(starters, monsterObj, clusterId, genome, heroGearMaps, rng, anomalies) {
  const activeMap = HMAPS[Math.floor(rng() * HMAPS.length)];
  const allyUnits = starters.slice(0, 5).map((m, idx) => {
    const slotIdx = Number(m.slotIdx ?? idx);
    const wear = calcWearIndex(m, owCfg);
    const statMult = wear.tierId === 'good' ? 1.0 : (wear.tierId === 'tired' ? 0.90 : (wear.tierId === 'exhausted' ? 0.78 : 0.65));
    return makeCombatUnit(
      m, 'ally', idx, Math.max(0.15, (m.hpPct ?? 100) / 100), statMult,
      genome.skillLoadouts[slotIdx], genome.weaponTypes[slotIdx], heroGearMaps.get(m.id) || {}, wear, activeMap, genome.branchPicks?.[slotIdx]
    );
  });

  const isFrenzied = !!monsterObj?.frenzied;
  const dist = Number(monsterObj?.d ?? monsterObj?.dist ?? 5);
  const stage = dist <= 4 ? 'early' : (dist <= 8 ? 'mid' : 'late');
  const monIds = OW_CLUSTERS[clusterId]?.[stage] || OW_CLUSTERS.patrol_hound.mid;
  const enemyUnits = monIds.map((mid, idx) => buildRealF1MonsterUnit(mid, idx, isFrenzied, activeMap, rng));

  const session = new BattleSession(activeMap, [...allyUnits, ...enemyUnits], { rng });
  let steps = 0;
  const MAX_STEPS = 300;
  try {
    while (!session.finished && steps < MAX_STEPS) {
      session.stepTurn();
      steps++;
    }
  } catch (err) {
    anomalies.combatErrors.push(String(err.message || err).slice(0, 180));
    return { victory: false, wipe: true, draw: false, memberHpPctMap: {}, koIds: [], battleRounds: Number(session.cycleNum || 1) };
  }
  if (!session.finished && steps >= MAX_STEPS) anomalies.maxTurnHits++;

  const alliesAlive = session.units.filter((u) => u.faction === 'ally' && u.alive);
  const enemiesAlive = session.units.filter((u) => u.faction === 'enemy' && u.alive);
  const victory = enemiesAlive.length === 0 && alliesAlive.length > 0;
  const wipe = alliesAlive.length === 0;
  const draw = !victory && !wipe;

  const memberHpPctMap = {};
  const koIds = [];
  for (let i = 0; i < starters.length && i < allyUnits.length; i++) {
    const u = session.units.find((x) => x.id === allyUnits[i].id);
    if (!u || !u.alive) {
      memberHpPctMap[starters[i].id] = 10;
      koIds.push(starters[i].id);
    } else {
      memberHpPctMap[starters[i].id] = Math.max(5, Math.round((u.hp / u.maxHp) * 100));
    }
  }
  return { victory, wipe, draw, memberHpPctMap, koIds, battleRounds: Number(session.cycleNum || 1) };
}

function evaluateGenome(genome, seed, simDays) {
  const rng = createRng(seed);
  const anomalies = { combatErrors: [], maxTurnHits: 0, nanCount: 0 };

  const founders = Array.from({ length: 8 }, (_, i) => ({
    id: `h_${i + 1}`,
    name: `團員${i + 1}`,
    grade: i < 2 ? 'A' : 'B',
    total_potential_cap: 240 + (i % 4) * 15,
    baseStats: i < 7 ? { ...genome.statBuilds[i] } : { STR: 20, AGI: 20, CON: 20, PER: 20, MAG: 15, CHA: 50 },
    slotIdx: i < 7 ? i : -1,
    role: i === 7 ? 'pr' : 'idle',
    pr_prof: i === 7 ? 20 : 0,
    traits: [{ name: '堅韌', color: 'blue' }],
    joined_day: 1,
  }));

  const gs = createInitialGuildState(guildCfg, founders);
  const npcGuilds = [
    { id: 'npc_iron', name: '鐵砧公會', bandId: 'F1', diplomacy: 10, relation: 10 },
    { id: 'npc_wolf', name: '灰狼商團', bandId: 'F2', diplomacy: -15, relation: -15 },
  ];
  ensureNpcGuildRosters(npcGuilds, 1, guildCfg);
  gs.relationships['h_1::h_2'] = { friendship: 60, hwm: 60, romance: 0, jealousy: 0 };

  const heroGearMaps = new Map();
  let battlesWon = 0, battlesLost = 0, battlesDraw = 0, frenziedKills = 0;
  let crystalsCollected = 0, itemsForged = 0, maxGearTierForged = 0;
  let coordLosses = 0, contractsSigned = 0, defections = 0;
  let tentsPitched = 0, beaconsBurned = 0, campRaids = 0;
  let campfireCoopWins = 0, campfireBattles = 0, campfireWithdraws = 0;
  let heavyLoadTrips = 0, overloadTrips = 0, dropLootEscapes = 0;
  let storedTents = 2, storedBeacons = 1;

  for (let day = 1; day <= simDays && !gs.game_over; day++) {
    // 1) Forging phase (all 7 expedition members)
    if (day % 6 === 0 && gs.gate_materials > genome.forgeReserve) {
      const starters = gs.roster.filter((m) => !m.founder_staff && m.role !== 'pr').slice(0, 7);
      const prio = FORGE_PRIOS[genome.forgePrioIdx];
      const slotOrder = prio === 'weapon_first'
        ? ['weapon', 'armor', 'helmet', 'boots']
        : prio === 'armor_first' ? ['armor', 'helmet', 'boots', 'weapon'] : ['weapon', 'armor', 'boots', 'helmet'];

      outerForge:
      for (const slot of slotOrder) {
        for (let si = 0; si < starters.length; si++) {
          const hero = starters[si];
          const gMap = heroGearMaps.get(hero.id) || {};
          const curTier = gMap[slot]?.tier || 0;
          const nakedSum = getNakedStatSum(hero);
          let desiredTier = Math.min(genome.targetForgeTier, 2);
          while (desiredTier > 1) {
            const tc = FORGE_TIERS.find((t) => t.tier === desiredTier);
            if (tc && nakedSum >= (tc.reqNakedSum || 0)) break;
            desiredTier--;
          }
          if (curTier >= desiredTier) continue;
          const tCfg = FORGE_TIERS.find((t) => t.tier === desiredTier);
          if (!tCfg || gs.gate_materials - tCfg.cost < genome.forgeReserve) continue;
          gs.gate_materials -= tCfg.cost;
          const eq = forgeEquipment({
            slot, tier: desiredTier, weaponType: genome.weaponTypes[si], armorClass: genome.armorClasses[si],
          });
          if (getEquipReqNakedSum(eq) <= nakedSum) {
            gMap[slot] = eq;
            heroGearMaps.set(hero.id, gMap);
            itemsForged++;
            maxGearTierForged = Math.max(maxGearTierForged, eq.tier);
          }
          break outerForge;
        }
      }
    }

    // 2) Real Overworld Expedition (with 48h World Coordinate Limit!)
    if (day % 6 === 1) {
      const ready = gs.roster.filter((m) => !m.founder_staff && !m.injured && m.role !== 'pr');
      if (ready.length >= 5) {
        while (storedTents < genome.carryTents && gs.gate_materials >= 8) { gs.gate_materials -= 8; storedTents++; }
        while (storedBeacons < genome.carryBeacons && gs.gate_materials >= 25) { gs.gate_materials -= 25; storedBeacons++; }
        const useTents = Math.min(EXPEDITION_CARRY_CAPS.tents, storedTents);
        const useBeacons = Math.min(EXPEDITION_CARRY_CAPS.beacons, storedBeacons);
        storedTents -= useTents;
        storedBeacons -= useBeacons;

        const party = ready.slice(0, 7).map((m, idx) => ({
          id: m.id, name: m.name, role: idx < 5 ? 'main' : 'reserve',
          slotIdx: Number(m.id.replace('h_', '')) - 1,
          baseStats: { ...m.baseStats },
          effStats: applyGearToStats(m.baseStats, heroGearMaps.get(m.id)),
        }));
        const ow = generateOverworldState((seed + day * 31) >>> 0, owCfg, [{
          id: 'sq_rl', name: 'RL遠征隊', policy: POLICIES[genome.policyIdx], members: party,
          inventory: { potions: 6, tents: useTents, beacons: useBeacons, fruits: 0, crystals: { T1: 0, T2: 0 } },
        }]);
        ow.enableInteractiveMonsterDecision = true;
        const avgNaked = party.reduce((s, p) => s + STAT_KEYS.reduce((a, k) => a + (p.baseStats[k] || 0), 0), 0) / Math.max(1, party.length);
        ow.autoExploreMaxD = avgNaked >= 162 ? 27 : (avgNaked >= 154 ? 20 : 13);
        const sq = ow.squads[0];
        sq.autoExplore = true;
        sq.autoReturnOnFullOrTired = true;

        let hours = 0;
        let runWiped = false;
        let hitHeavyThisTrip = false;
        let hitOverloadThisTrip = false;
        while (hours < genome.maxExpedHours && sq.state !== 'returned' && !runWiped) {
          stepOverworldHours(ow, 1.0, owCfg);
          hours += 1;
          const curEnc = calcSquadEncumbrance(sq, owCfg);
          if (curEnc.ratio > 0.70) hitHeavyThisTrip = true;
          if (curEnc.ratio >= 0.90) hitOverloadThisTrip = true;
          if (sq.coordinateLost) { coordLosses++; break; }

          if (ow.pendingDecision) {
            const dec = ow.pendingDecision;
            if (dec.campRaid) campRaids++;
            if (dec.type === 'monster_encounter' && dec.monster) {
              const fight = !dec.monster.frenzied || rng() < genome.fightFrenziedProb;
              if (fight) {
                resolvePendingDecision(ow, 'fight_monster_tactical', owCfg);
                // v5 Dynamic 5+2 Rotation before tactical battle (cluster preference + HP/fatigue bench threshold)
                const clusterId = classifyOverworldCluster(dec.monster, rng);
                const pref = genome.rotationPrefs?.[clusterId] || [0, 1, 2, 3, 4, 5, 6];
                const ordered = [...sq.members].sort((a, b) => pref.indexOf(a.slotIdx) - pref.indexOf(b.slotIdx));
                const healthy = [];
                const tired = [];
                for (const m of ordered) {
                  if ((m.hpPct ?? 100) < genome.benchHpThreshold || (m.battleFatigue || 0) >= genome.benchFatigueThreshold) tired.push(m);
                  else healthy.push(m);
                }
                const starters = [...healthy, ...tired].slice(0, 5);
                const starterSet = new Set(starters.map((x) => x.id));
                for (const m of sq.members) m.role = starterSet.has(m.id) ? 'main' : 'reserve';
                const bRes = runRealTacticalBattle(starters, dec.monster, clusterId, genome, heroGearMaps, rng, anomalies);
                if (bRes.victory) {
                  battlesWon++;
                  if (dec.monster.frenzied) frenziedKills++;
                  const rewQty = dec.monster.frenzied ? 10 : 6;
                  finishSquadBattle(ow, sq, { ...bRes, crystalReward: { tier: 'T1', qty: rewQty } }, owCfg);
                  for (const st of starters) {
                    const gm = gs.roster.find((x) => x.id === st.id);
                    if (gm) addMemberGrowthXp(gm, dec.monster.frenzied ? 45 : 28, Math.min(gm.total_potential_cap, F1_FLOOR_CAP), guildCfg);
                  }
                } else {
                  if (bRes.wipe) { battlesLost++; runWiped = true; }
                  else battlesDraw++;
                  finishSquadBattle(ow, sq, bRes, owCfg);
                }
              } else {
                resolvePendingDecision(ow, 'evade', owCfg);
              }
            } else if (dec.type === 'campfire_dilemma' && dec.npcGuild) {
              const defectP = dec.campfireIntel?.npcDefectProb ?? 0.35;
              const campChoice = defectP >= 0.45
                ? (sq.inventory.tents > 0 || sq.inventory.beacons > 0 ? 'campfire_withdraw' : 'campfire_betray')
                : 'campfire_coop';
              const cRes = resolvePendingDecision(ow, campChoice, owCfg);
              if (cRes?.outcome === 'mutual_coop') campfireCoopWins++;
              else if (cRes?.outcome?.startsWith('withdraw')) campfireWithdraws++;
              if (cRes?.enteredBattle) {
                campfireBattles++;
                const starters = sq.members.slice(0, 5);
                for (let i = 0; i < sq.members.length; i++) sq.members[i].role = i < 5 ? 'main' : 'reserve';
                const fakeNpcMon = { d: 8, frenzied: (cRes.enemyCtbBonus || 0) > 0, behavior: 'patrol' };
                const bRes = runRealTacticalBattle(starters, fakeNpcMon, 'magic_mix', genome, heroGearMaps, rng, anomalies);
                if (bRes.victory) {
                  battlesWon++;
                  finishSquadBattle(ow, sq, { ...bRes, defeatedNpcGuildId: dec.npcGuild.id, robbedNpcGuild: Boolean(cRes.campfireBattle?.robbedNpcGuild), campfireBetrayal: Boolean(cRes.campfireBattle?.campfireBetrayal) }, owCfg);
                } else {
                  if (bRes.wipe) { battlesLost++; runWiped = true; }
                  else battlesDraw++;
                  finishSquadBattle(ow, sq, bRes, owCfg);
                  if (!runWiped && sq.jammedRestKey && sq.inventory.beacons > 0) {
                    if (useTeleportBeacon(ow, sq, owCfg, 1).ok) beaconsBurned++;
                    break;
                  }
                }
              }
            } else if ((dec.type === 'npc_encounter' || dec.type === 'post_battle_ambush') && (dec.options || []).some((o) => o.id === 'drop_and_run')) {
              const avgHpNow = sq.members.reduce((s, m) => s + (m.hpPct ?? 100), 0) / sq.members.length;
              if (avgHpNow < 65 || curEnc.ratio > 0.70) {
                resolvePendingDecision(ow, 'drop_and_run', owCfg);
                dropLootEscapes++;
              } else {
                const fOpt = dec.options.find((o) => o.id.startsWith('fight') || o.id.includes('ambush'));
                resolvePendingDecision(ow, fOpt?.id || dec.options[0].id, owCfg);
                if (sq.state === 'in_battle') {
                  const starters = sq.members.slice(0, 5);
                  const bRes = runRealTacticalBattle(starters, { d: 8, frenzied: dec.initiator === 'npc', behavior: 'patrol' }, 'magic_mix', genome, heroGearMaps, rng, anomalies);
                  if (bRes.victory) battlesWon++;
                  else if (bRes.wipe) { battlesLost++; runWiped = true; }
                  else battlesDraw++;
                  finishSquadBattle(ow, sq, bRes, owCfg);
                }
              }
            } else {
              resolvePendingDecision(ow, dec.options?.[0]?.id || 'leave', owCfg);
              if (sq.state === 'in_battle') {
                finishSquadBattle(ow, sq, { victory: true, endHpPct: 80, battleRounds: 5 }, owCfg);
              }
            }
          }

          const avgWear = sq.members.reduce((s, m) => s + calcWearIndex(m, owCfg).wear, 0) / sq.members.length;
          if (avgWear >= genome.retreatWear || sq.expeditionElapsedHours >= 42) {
            const retRest = returnFromUnlockedRestPoint(ow, sq);
            if (retRest.ok) break;
            if (sq.inventory.tents > 0 && sq.state === 'moving' && sq.expeditionElapsedHours <= 38) {
              if (startTentCamp(ow, sq, owCfg).ok) tentsPitched++;
            } else if (sq.inventory.beacons > 0 && (sq.expeditionElapsedHours >= 43 || avgWear >= 82)) {
              if (useTeleportBeacon(ow, sq, owCfg, 1).ok) { beaconsBurned++; break; }
            } else sq.autoReturning = true;
          }
        }

        if (hitHeavyThisTrip) heavyLoadTrips++;
        if (hitOverloadThisTrip) overloadTrips++;
        const t1 = Number(sq.inventory.crystals?.T1 || 0);
        const t2 = Number(sq.inventory.crystals?.T2 || 0);
        const energy = (runWiped || sq.coordinateLost) ? 0 : (t1 + t2 * 3);
        crystalsCollected += energy;
        gs.gate_materials += energy;
        storedTents += Number(sq.inventory.tents || 0);
        storedBeacons += Number(sq.inventory.beacons || 0);
        settleExpeditionReturnToInfirmary(sq);
        for (const sm of sq.members) {
          const gm = gs.roster.find((x) => x.id === sm.id);
          if (gm) { gm.deployed_today = true; gm.deployed_role = sm.role === 'reserve' ? 'bench' : 'main'; }
        }
      }
    }

    // 3) Guild management
    if (day === 31 && genome.useViceGm && !gs.vice_guildmaster_id) {
      const cand = gs.roster.find((m) => !m.founder_staff && m.strain < 60);
      if (cand) assignViceGuildmaster(gs, cand.id);
    }
    if (day % 15 === 0 && rng() < genome.signContractProb && gs.gate_materials > 180) {
      const target = gs.roster.find((m) => !m.founder_staff && Number(m.contract_lock_days || 0) <= 10);
      if (target && signLoyaltyContract(gs, target.id, 'short', guildCfg).ok) contractsSigned++;
    }
    if (day % 20 === 0 && day >= 20 && rng() < genome.poachNpcProb && gs.gate_materials > 220) {
      const ng = npcGuilds[Math.floor(rng() * npcGuilds.length)];
      if (ng.roster.length > 0) attemptPlayerPoachNpcMember(gs, ng, ng.roster[0].id, 'formal', rng, guildCfg);
    }

    const dayRes = advanceGuildDay(gs, { npcGuilds }, rng, guildCfg);
    if (!dayRes.ok) break;
    for (const offer of [...(gs.pending_poach_offers || [])]) {
      resolvePoachOffer(gs, offer.id, ['match_wage', 'appeal_bond', 'release_comp'][genome.poachActionIdx], npcGuilds, rng, guildCfg);
    }
    for (const rt of [...(gs.pending_retirements || [])]) {
      resolveRetirementDecision(gs, rt.memberId, 'honor_retire', guildCfg);
    }
    for (const ev of dayRes.prBriefing?.alerts || []) {
      if (ev.code === 'MEMBER_DEFECTED_TO_NPC') defections++;
    }
    if (!Number.isFinite(gs.gate_materials)) anomalies.nanCount++;
    for (const m of gs.roster) {
      if (!Number.isFinite(calcActualMonthlySalary(m, guildCfg))) anomalies.nanCount++;
    }
  }

  const fitness =
    gs.gate_materials * 0.4 +
    battlesWon * 45 +
    frenziedKills * 100 +
    crystalsCollected * 2.5 +
    itemsForged * 35 +
    maxGearTierForged * 60 -
    (gs.game_over ? 2500 : 0) -
    battlesLost * 150 -
    coordLosses * 200 -
    defections * 120;

  return {
    fitness: Math.round(fitness),
    finalMaterials: Math.round(gs.gate_materials),
    bankrupt: Boolean(gs.game_over),
    battlesWon, battlesLost, battlesDraw, frenziedKills,
    crystalsCollected, itemsForged, maxGearTierForged, coordLosses,
    tentsPitched, beaconsBurned, campRaids,
    campfireCoopWins, campfireBattles, campfireWithdraws,
    heavyLoadTrips, overloadTrips, dropLootEscapes,
    contractsSigned, defections, anomalies,
  };
}

if (!isMainThread) {
  parentPort.on('message', (task) => {
    const res = evaluateGenome(task.genome, task.seed, task.simDays);
    parentPort.postMessage({ idx: task.idx, res });
  });
} else {
  const args = Object.fromEntries(
    process.argv.slice(2).map((a) => {
      const [k, v] = a.replace(/^--/, '').split('=');
      return [k, v ?? 'true'];
    })
  );
  const NUM_GENS = Math.max(2, Number(args.gens || 20));
  const POP_SIZE = Math.max(4, Number(args.pop || 30));
  const SIM_DAYS = Math.max(30, Number(args.days || 180));
  const BASE_SEED = Number(args.seed || 20261225);
  const OUT_NAME = String(args.out || 'rl_v0964_strict_legal_20gen.md');
  const NUM_WORKERS = Math.max(1, Math.min(Number(args.workers || Math.max(1, os.cpus().length - 2)), 6));
  const LOG_DIR = path.join(ROOT, 'logs/RL資料庫/現行基準');
  fs.mkdirSync(LOG_DIR, { recursive: true });

  const workers = Array.from({ length: NUM_WORKERS }, () => new Worker(__filename));

  function evalPopParallel(pop, gen) {
    return new Promise((resolve, reject) => {
      const results = new Array(pop.length);
      let nextIdx = 0, done = 0;
      const assign = (w) => {
        if (nextIdx >= pop.length) return;
        const idx = nextIdx++;
        w.postMessage({ idx, genome: pop[idx], seed: BASE_SEED + gen * 1009 + idx * 37, simDays: SIM_DAYS });
      };
      for (const w of workers) {
        w.removeAllListeners('message');
        w.removeAllListeners('error');
        w.on('message', ({ idx, res }) => {
          results[idx] = { genome: pop[idx], res };
          done++;
          if (done === pop.length) resolve(results);
          else assign(w);
        });
        w.on('error', reject);
        assign(w);
      }
    });
  }

  function writeCheckpoint(startedAt, curGen, genHistory, globalBest, totalAnomalies, skillStats, weaponStats) {
    const cg = globalBest.genome;
    const cr = globalBest.res;
    const topSkills = [...skillStats.entries()]
      .filter(([, v]) => v.picks >= 5)
      .sort((a, b) => (b[1].fitSum / b[1].picks) - (a[1].fitSum / a[1].picks))
      .slice(0, 15);
    const wpRows = [...weaponStats.entries()]
      .sort((a, b) => (b[1].fitSum / Math.max(1, b[1].picks)) - (a[1].fitSum / Math.max(1, a[1].picks)));

    const loadoutSummary = cg.skillLoadouts
      .map((arr, i) => {
        const sb = cg.statBuilds[i];
        const statTxt = STAT_KEYS.map((k) => `${k}${sb[k]}`).join('/');
        return `  - 位置 #${i + 1}（${cg.weaponTypes[i]}・${cg.armorClasses[i]}｜${statTxt}）：` + arr.map((id) => `\`${skillById.get(id)?.name || id}\``).join('、');
      })
      .join('\n');

    const rotSummary = OW_CLUSTER_IDS.map((cid) => {
      const pref = cg.rotationPrefs?.[cid] || [0, 1, 2, 3, 4, 5, 6];
      const mainStr = pref.slice(0, 5).map((i) => `#${i + 1}`).join(', ');
      const benchStr = pref.slice(5).map((i) => `#${i + 1}`).join(', ');
      return `  - ${OW_CLUSTERS[cid].name}：首發 [${mainStr}] ｜ 板凳 [${benchStr}]`;
    }).join('\n');

    const md = [
      `# 《界門裂隙》v0.9.75 全真大地圖 RL v5.4 演化報告（${NUM_GENS}代 × ${POP_SIZE}人 × ${SIM_DAYS}天）`,
      `- **規則環境**：結晶礦重 ×2（\`T1=3.0..T8=10.0\`）＋ 負重 \`round(6 + CON×0.25 + max(STR,MAG)×0.25)\`（藥水重 2、棄貨保底 25%/2顆）＋ 5 支活體公會梯隊 ＋ 篝火囚徒困境 ＋ 帳篷守夜 PER 檢定 ＋ **100% 嚴格合法性鎖定**`,
      `- **進度狀態**：已完成 **Gen ${curGen} / ${NUM_GENS}**（${NUM_WORKERS} 執行緒背景靜默運行）`,
      `- **開始時間**：${startedAt} ｜ **最新寫入**：${new Date().toISOString()}`,
      ``,
      `## 一、演化學習曲線`,
      `| 世代 | 最佳適應度 | 平均適應度 | 冠軍方針 | 勝場 | 滅團 | 紮營(遇襲)/信標 | 偏沉/過載趟數 | 篝火(合/戰/退) | 累計結晶能 |`,
      `| :---: | :---: | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: |`,
      ...genHistory
        .filter((h, i) => i === 0 || (h.gen % 5 === 0) || h.gen === curGen)
        .map((h) => `| Gen ${h.gen} | **${h.bestFit}** | ${h.avgFit} | \`${h.bestPolicy}\` | ${h.bestWins} | ${h.bestWipes} | ${h.bestTents}(${h.bestRaids})/${h.bestBeacons} | ${h.bestHeavy}/${h.bestOverload} | ${h.bestCampCoop}/${h.bestCampFight}/${h.bestCampWithdraw} | ${h.bestCrystals} |`),
      ``,
      `## 二、100% 合法冠軍 7 人遠征隊（145 起步真實成長＋5＋2 動態輪替）`,
      `- **探索方針**：\`${POLICIES[cg.policyIdx]}\` ｜ **單趟時長**：\`${cg.maxExpedHours}h / 48h\` ｜ **撤退負荷**：\`Wear >= ${cg.retreatWear}\``,
      `- **輪替門檻**：血量 < \`${cg.benchHpThreshold}%\` 或久戰疲勞 ≥ \`${cg.benchFatigueThreshold}\` 層 ｜ **狂化接戰**：\`${Math.round(cg.fightFrenziedProb * 100)}%\` ｜ **出團攜帶設定**：帳篷 \`${cg.carryTents}\`、信標 \`${cg.carryBeacons}\``,
      `- **冠軍 180 天負重＆補給＆篝火實績**：搭帳篷 **${cr.tentsPitched}** 次（遇襲 **${cr.campRaids}** 次）｜燒信標 **${cr.beaconsBurned}** 次｜踏入偏沉 **${cr.heavyLoadTrips}** 趟／滿載過載返城 **${cr.overloadTrips}** 趟｜棄貨突圍 **${cr.dropLootEscapes}** 次｜篝火雙贏 **${cr.campfireCoopWins}**／開戰 **${cr.campfireBattles}**／退避 **${cr.campfireWithdraws}**`,
      `- **鍛造策略**：保留底金 \`${cg.forgeReserve} 能\` ｜ 目標 \`T${cg.targetForgeTier}\` ｜ \`${FORGE_PRIOS[cg.forgePrioIdx]}\``,
      `- **冠軍 180 天戰績**：勝 **${cr.battlesWon}**／平 **${cr.battlesDraw}**／滅團 **${cr.battlesLost}**（狂化首殺 **${cr.frenziedKills}**｜超時失聯 **${cr.coordLosses}**）｜鍛造 **${cr.itemsForged}** 件｜累計結晶 **${cr.crystalsCollected}** 能`,
      `- **冠軍 7 人合法起手配點與配招（145 點起步）**：`,
      loadoutSummary,
      `- **各群落 5＋2 動態輪替偏好**：`,
      rotSummary,
      ``,
      `## 三、六大武器登場數與平均適應度`,
      `| 武器類型 | 累計席次數 | 平均戰役適應度 |`,
      `| :--- | :---: | :---: |`,
      ...wpRows.map(([wt, v]) => `| \`${wt}\` | ${v.picks} | **${Math.round(v.fitSum / Math.max(1, v.picks))}** |`),
      ``,
      `## 四、嚴格門檻下 90 招表現 Top 15`,
      `| 排名 | 招式名稱 | 登場次數 | 平均戰役適應度 |`,
      `| :---: | :--- | :---: | :---: |`,
      ...topSkills.map(([id, v], i) => `| #${i + 1} | ${skillById.get(id)?.name || id} (\`${id}\`) | ${v.picks} | **${Math.round(v.fitSum / v.picks)}** |`),
      ``,
      `## 五、底層引擎健檢`,
      `- 戰棋引擎拋錯：**${totalAnomalies.combatErrors.length}** ｜ 超 300 步場次：**${totalAnomalies.maxTurnHits}** ｜ NaN 異常：**${totalAnomalies.nanCount}**`,
    ].join('\n');

    fs.writeFileSync(path.join(LOG_DIR, OUT_NAME), md, 'utf8');
  }

  (async () => {
    const startedAt = new Date().toISOString();
    const evoRng = createRng(BASE_SEED);
    const totalAnomalies = { combatErrors: [], maxTurnHits: 0, nanCount: 0 };
    const skillStats = new Map();
    const weaponStats = new Map();
    let pop = Array.from({ length: POP_SIZE }, () => randomGenome(evoRng));
    const genHistory = [];
    let globalBest = null;

    for (let gen = 1; gen <= NUM_GENS; gen++) {
      const scored = await evalPopParallel(pop, gen);
      for (const { genome, res } of scored) {
        totalAnomalies.maxTurnHits += res.anomalies.maxTurnHits;
        totalAnomalies.nanCount += res.anomalies.nanCount;
        for (const e of res.anomalies.combatErrors) {
          if (totalAnomalies.combatErrors.length < 20) totalAnomalies.combatErrors.push(e);
        }
        for (const wt of genome.weaponTypes) {
          const wCur = weaponStats.get(wt) || { picks: 0, fitSum: 0 };
          wCur.picks += 1;
          wCur.fitSum += res.fitness;
          weaponStats.set(wt, wCur);
        }
        for (const slotArr of genome.skillLoadouts) {
          for (const sid of slotArr) {
            const cur = skillStats.get(sid) || { picks: 0, fitSum: 0 };
            cur.picks += 1;
            cur.fitSum += res.fitness;
            skillStats.set(sid, cur);
          }
        }
      }

      scored.sort((a, b) => b.res.fitness - a.res.fitness);
      const best = scored[0];
      const avgFit = Math.round(scored.reduce((s, x) => s + x.res.fitness, 0) / scored.length);
      if (!globalBest || best.res.fitness > globalBest.res.fitness) globalBest = best;

      genHistory.push({
        gen,
        bestFit: best.res.fitness,
        avgFit,
        bestPolicy: POLICIES[best.genome.policyIdx],
        bestWins: best.res.battlesWon,
        bestWipes: best.res.battlesLost,
        bestCoordLoss: best.res.coordLosses,
        bestTents: best.res.tentsPitched,
        bestRaids: best.res.campRaids,
        bestBeacons: best.res.beaconsBurned,
        bestHeavy: best.res.heavyLoadTrips,
        bestOverload: best.res.overloadTrips,
        bestCampCoop: best.res.campfireCoopWins,
        bestCampFight: best.res.campfireBattles,
        bestCampWithdraw: best.res.campfireWithdraws,
        bestForged: best.res.itemsForged,
        bestTier: best.res.maxGearTierForged,
        bestCrystals: best.res.crystalsCollected,
      });

      writeCheckpoint(startedAt, gen, genHistory, globalBest, totalAnomalies, skillStats, weaponStats);
      console.log(`[Gen ${gen}/${NUM_GENS}] best=${best.res.fitness} avg=${avgFit} policy=${POLICIES[best.genome.policyIdx]} wins=${best.res.battlesWon} coordLoss=${best.res.coordLosses} errs=${totalAnomalies.combatErrors.length}`);

      const eliteCnt = Math.max(3, Math.floor(POP_SIZE * 0.25));
      const elites = scored.slice(0, eliteCnt).map((x) => x.genome);
      const nextPop = [...elites];
      while (nextPop.length < POP_SIZE) {
        const pA = elites[Math.floor(evoRng() * elites.length)];
        const pB = elites[Math.floor(evoRng() * elites.length)];
        nextPop.push(mutateGenome(pA, pB, evoRng));
      }
      pop = nextPop;
    }

    for (const w of workers) await w.terminate();
    console.log('=== RL v0.9.64 STRICT LEGAL EVOLUTION COMPLETE ===');
  })();
}
