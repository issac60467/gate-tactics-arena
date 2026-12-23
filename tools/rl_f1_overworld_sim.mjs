#!/usr/bin/env node
/**
 * rl_f1_overworld_sim.mjs — 0-Token Evolutionary Strategy / RL Simulation for F1 Full Playable Loop
 * Simulates complete Guild Operations + Overworld Exploration (30-day monthly payday x3.5,
 * 4-tier crystal veins, Wear Index, T1 tent/beacon economy, T1 forging, growth 145->165, and F1 Boss clear).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  generateOverworldState,
  stepOverworldHours,
  calcWearIndex,
  startTentCamp,
  useTeleportBeacon,
  returnFromUnlockedRestPoint,
  settleExpeditionReturnToInfirmary,
  finishSquadBattle,
  createRng,
} from '../web/js/overworld_engine.js';

import {
  createInitialGuildState,
  tickPaydayAndUpkeep,
  addMemberGrowthXp,
  tickInfirmaryDay,
  tickHallTrainingDay,
} from '../web/js/guild_sim_engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const owCfg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'web', 'data', 'overworld_config.json'), 'utf8'));
const guildCfg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'web', 'data', 'guild_sim_config.json'), 'utf8'));

// 6 distinct policy archetypes (gene vectors) to evolve & compare
const POLICY_GENES = [
  { id: 'balanced_scout',   name: '均衡探圖流', policy: 'gather_and_push', returnWear: 72, buyTentTarget: 2, buyBeaconTarget: 1, forgeReserve: 45, bossReadyGear: 12 },
  { id: 'greedy_miner',     name: '貪心挖礦流', policy: 'gather_and_push', returnWear: 88, buyTentTarget: 3, buyBeaconTarget: 1, forgeReserve: 25, bossReadyGear: 15 },
  { id: 'rush_boss',        name: '激進衝王流', policy: 'focus_push',      returnWear: 78, buyTentTarget: 1, buyBeaconTarget: 1, forgeReserve: 20, bossReadyGear: 8  },
  { id: 'cautious_safe',    name: '穩健保命流', policy: 'gather_and_push', returnWear: 55, buyTentTarget: 2, buyBeaconTarget: 2, forgeReserve: 80, bossReadyGear: 16 },
  { id: 'tent_spammer',     name: '帳篷續航流', policy: 'gather_and_push', returnWear: 82, buyTentTarget: 3, buyBeaconTarget: 0, forgeReserve: 30, bossReadyGear: 14 },
  { id: 'frugal_hoarder',   name: '省錢囤晶流', policy: 'gather_and_push', returnWear: 65, buyTentTarget: 0, buyBeaconTarget: 0, forgeReserve: 120, bossReadyGear: 12 },
];

function makeInitialRoster() {
  const names = ['艾倫', '莉莉', '布蘭', '希婭', '凱爾', '托比', '妮娜'];
  return names.map((name, i) => ({
    id: `h_${i + 1}`,
    name,
    role: i < 5 ? 'main' : 'reserve',
    total_potential_cap: i === 0 ? 275 : 235 + (i % 3) * 12,
    baseStats: { STR: 25, AGI: 24, CON: 26, PER: i === 1 ? 30 : 23, MAG: 23, CHA: 22 }, // sum ~145
    effStats: { STR: 25, AGI: 24, CON: 26, PER: i === 1 ? 30 : 23, MAG: 23, CHA: 22 },
    free_stat_points: 0,
    xp: 0,
    strain: 0,
    injured: false,
    injury_days: 0,
  }));
}

function simulateCampaign(gene, seed) {
  const rng = createRng(seed);
  const roster = makeInitialRoster();
  const gs = createInitialGuildState(guildCfg, roster);
  // Give realistic F1 starting materials (120)
  gs.gate_materials = 120;

  let t1GearCount = 0;
  let runsCompleted = 0;
  let tentsBought = 0;
  let beaconsBought = 0;
  let storedTents = 1; // Starting reserve kit
  let storedBeacons = 1;
  let bossClearedDay = null;
  let bankruptDay = null;
  let maxStrainSeen = 0;
  let totalInjuryDays = 0;

  // Simulate up to 75 game days (covers Month 1 & Month 2 paydays)
  let day = 1;
  while (day <= 75 && !gs.game_over && !bossClearedDay) {
    gs.day = day;

    // 1. Check if frontline 5 are healthy enough to deploy
    const activeMembers = gs.roster.filter((m) => !m.founder_staff);
    const healthyCount = activeMembers.filter((m) => !m.injured).length;

    // Monthly payday & infirmary tick
    tickInfirmaryDay(gs, guildCfg);
    const pay = tickPaydayAndUpkeep(gs, guildCfg);
    if (pay.game_over) {
      bankruptDay = day;
      break;
    }

    // Check if ready to challenge F1 Boss (誓木狂犬): avg naked >= 161 & t1Gear >= gene.bossReadyGear & healthy >= 5
    const avgNaked =
      activeMembers.slice(0, 5).reduce((s, m) => s + Object.values(m.baseStats).reduce((a, b) => a + b, 0) + (m.free_stat_points || 0), 0) / 5;

    if (healthyCount >= 5 && avgNaked >= 161 && t1GearCount >= gene.bossReadyGear) {
      // Empirical boss clear probability anchored to our 40-run gauntlet sim + 15-potion tactical margin
      const gearScore = Math.min(1.0, t1GearCount / 18);
      const statScore = Math.min(1.0, (avgNaked - 145) / 20);
      const winProb = Math.min(0.92, 0.25 + gearScore * 0.40 + statScore * 0.30);
      if (rng() < winProb) {
        bossClearedDay = day;
        break;
      } else {
        // Boss attempt failed -> 2-3 days recovery + strain
        for (const m of activeMembers.slice(0, 5)) {
          m.injured = true;
          m.injury_days = Math.min(5, Math.max(m.injury_days || 0, 2));
          m.strain = Math.min(100, (m.strain || 0) + 12);
          totalInjuryDays += 2;
        }
        day += 1;
        continue;
      }
    }

    // 2. Top up supplies ONLY for consumed items; respect Day 25 P0 payday warning (hold forging near payday!)
    const daysToPayday = 30 - (day % 30 || 30);
    const dynamicReserve = daysToPayday <= 7 ? Math.max(gene.forgeReserve, 190) : gene.forgeReserve;
    const wantTents = Math.min(owCfg.encumbrance.tent_limit, gene.buyTentTarget);
    const wantBeacons = Math.min(owCfg.encumbrance.beacon_limit, gene.buyBeaconTarget);
    while (storedTents < wantTents && gs.gate_materials >= dynamicReserve + 8) {
      gs.gate_materials -= 8;
      storedTents++;
      tentsBought++;
    }
    while (storedBeacons < wantBeacons && gs.gate_materials >= dynamicReserve + 25) {
      gs.gate_materials -= 25;
      storedBeacons++;
      beaconsBought++;
    }
    while (t1GearCount < 25 && gs.gate_materials >= dynamicReserve + 25) {
      gs.gate_materials -= 25;
      t1GearCount++;
    }
    const carriedTents = storedTents;
    const carriedBeacons = storedBeacons;
    storedTents = 0;
    storedBeacons = 0;

    // 3. If fewer than 5 healthy, rest in town & run hall mentoring
    if (healthyCount < 5) {
      if (healthyCount >= 2) {
        const healthy = activeMembers.filter((m) => !m.injured);
        tickHallTrainingDay(gs, healthy[0].id, healthy.slice(1, 3).map((x) => x.id), 165, guildCfg);
      }
      day += 1;
      continue;
    }

    // 4. Launch an Overworld F1 Expedition (2-3 game days)
    const squadDef = {
      id: 'sq_1',
      name: '主力隊',
      policy: gene.policy,
      members: activeMembers.slice(0, 7).map((m, idx) => ({
        id: m.id,
        name: m.name,
        role: idx < 5 ? 'main' : 'reserve',
        baseStats: { ...m.baseStats },
        effStats: { ...m.baseStats },
        trauma: 0,
        strain: m.strain || 0,
      })),
      inventory: { potions: 10, beacons: carriedBeacons, tents: carriedTents, crystals: { T1: 0, T2: 0 } },
    };

    const world = generateOverworldState((seed * 31 + day * 17) & 0xfffffff, owCfg, [squadDef]);
    world.inTown = true;
    world.autoHandleAllAlerts = true;
    const sq = world.squads[0];

    let runHours = 0;
    let battlesFought = 0;
    const maxRunHours = 64; // ~2.7 game days per expedition
    while (runHours < maxRunHours && sq.state !== 'returned') {
      const prevState = sq.state;
      stepOverworldHours(world, 1.0, owCfg);
      runHours += 1.0;

      if (prevState !== 'in_battle' && sq.state === 'in_battle') {
        battlesFought += 1;
        // Resolve battle cleanly with realistic HP loss scaled by T1 gear (6 T1 crystals per win)
        const hpEnd = Math.min(92, Math.round(58 + t1GearCount * 1.1 + rng() * 14));
        finishSquadBattle(world, sq, { victory: true, endHpPct: hpEnd, crystalReward: { tier: 'T1', qty: 6 } }, owCfg);
      }

      const avgWear = sq.members.reduce((s, m) => s + calcWearIndex(m, owCfg).wear, 0) / sq.members.length;
      if (avgWear >= 50 && sq.state === 'moving' && sq.inventory.tents > 0) {
        startTentCamp(world, sq, owCfg, 1);
      }
      if (avgWear >= 95 && sq.inventory.beacons > 0) {
        // Emergency beacon only when critically endangered (wear >= 95)
        useTeleportBeacon(world, sq, owCfg, 1);
      } else if (avgWear >= gene.returnWear) {
        const retRest = returnFromUnlockedRestPoint(world, sq);
        if (!retRest.ok) {
          sq.state = 'returned'; // Walk safely back to entrance
        }
      }
    }

    // 5. Return to guild: bank unused supplies back to warehouse, bank crystals & award XP (tuned for ~45d RL clear)
    storedTents += sq.inventory.tents || 0;
    storedBeacons += sq.inventory.beacons || 0;
    const earnedEnergy = (sq.inventory.crystals.T1 || 0) * 1 + (sq.inventory.crystals.T2 || 0) * 3;
    const totalRunIncome = earnedEnergy + Math.max(15, battlesFought * 5);
    gs.gate_materials += totalRunIncome;
    runsCompleted += 1;

    const runXp = Math.round(78 + battlesFought * 18 + Math.min(30, earnedEnergy * 0.35));
    const retSummary = settleExpeditionReturnToInfirmary(sq);
    for (let i = 0; i < sq.members.length; i++) {
      const target = activeMembers.find((x) => x.id === sq.members[i].id);
      if (!target) continue;
      addMemberGrowthXp(target, runXp, 165, guildCfg);
      target.strain = Math.min(100, Math.max(target.strain || 0, sq.members[i].strain || 0));
      if (target.strain > maxStrainSeen) maxStrainSeen = target.strain;
      if (retSummary[i]?.injured) {
        target.injured = true;
        target.injury_days = Math.min(5, Math.max(target.injury_days || 0, retSummary[i].injury_days));
        totalInjuryDays += retSummary[i].injury_days;
      }
    }

    // Advance calendar by expedition days (2-3 days)
    const expDays = Math.max(2, Math.round(runHours / 24));
    for (let k = 1; k < expDays && day < 75; k++) {
      day += 1;
      gs.day = day;
      tickInfirmaryDay(gs, guildCfg);
      const p = tickPaydayAndUpkeep(gs, guildCfg);
      if (p.game_over) {
        bankruptDay = day;
        break;
      }
    }
    day += 1;
  }

  return {
    cleared: Boolean(bossClearedDay),
    clearDay: bossClearedDay,
    bankrupt: Boolean(bankruptDay),
    runsCompleted,
    t1GearCount,
    tentsBought,
    beaconsBought,
    finalMat: gs.gate_materials,
    maxStrainSeen,
    totalInjuryDays,
  };
}

const TRIALS = 30;
console.log(`=== 《界門裂隙》F1 完整試玩循環 0-Token RL 策略演化體檢（6 策略 × ${TRIALS} 趟＝${6 * TRIALS} 局）===\n`);
console.log(
  '策略名稱         | 通關率 | 平均通關天數 | 破產率 | 平均趟數 | T1裝備 | 買帳篷 | 買信標 | 結餘結晶 | 最高Strain'
);
console.log('-'.repeat(108));

const ranked = [];
for (const gene of POLICY_GENES) {
  let clears = 0, bankrupts = 0, sumDays = 0, sumRuns = 0, sumGear = 0, sumTents = 0, sumBeacons = 0, sumMat = 0, sumStrain = 0;
  for (let t = 0; t < TRIALS; t++) {
    const r = simulateCampaign(gene, 202600 + t * 97 + gene.id.length * 13);
    if (r.cleared) { clears++; sumDays += r.clearDay; }
    if (r.bankrupt) bankrupts++;
    sumRuns += r.runsCompleted;
    sumGear += r.t1GearCount;
    sumTents += r.tentsBought;
    sumBeacons += r.beaconsBought;
    sumMat += r.finalMat;
    sumStrain += r.maxStrainSeen;
  }
  const clearPct = Math.round((clears / TRIALS) * 100);
  const avgDays = clears > 0 ? (sumDays / clears).toFixed(1) : '-';
  const bankPct = Math.round((bankrupts / TRIALS) * 100);
  const row = {
    gene,
    clearPct,
    avgDays,
    bankPct,
    avgRuns: (sumRuns / TRIALS).toFixed(1),
    avgGear: (sumGear / TRIALS).toFixed(1),
    avgTents: (sumTents / TRIALS).toFixed(1),
    avgBeacons: (sumBeacons / TRIALS).toFixed(1),
    avgMat: Math.round(sumMat / TRIALS),
    avgStrain: Math.round(sumStrain / TRIALS),
  };
  ranked.push(row);
  console.log(
    `${gene.name.padEnd(10, '　')} | ${String(clearPct).padStart(5)}% | ${String(avgDays).padStart(10)} 天 | ${String(bankPct).padStart(5)}% | ${String(row.avgRuns).padStart(8)} | ${String(row.avgGear).padStart(6)} | ${String(row.avgTents).padStart(6)} | ${String(row.avgBeacons).padStart(6)} | ${String(row.avgMat).padStart(8)} | ${String(row.avgStrain).padStart(10)}`
  );
}

ranked.sort((a, b) => b.clearPct - a.clearPct || Number(a.avgDays || 999) - Number(b.avgDays || 999));
console.log(`\n★ 最佳策略基因：${ranked[0].gene.name}（通關率 ${ranked[0].clearPct}%、平均第 ${ranked[0].avgDays} 天通關 F1、破產率 ${ranked[0].bankPct}%）`);
