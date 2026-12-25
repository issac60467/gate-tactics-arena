/**
 * tools/sim_180d_guild_stress.mjs
 * Type A: 0-Token 180-Day Long-Horizon Guild Economy × Poaching × Expedition Stress Simulator
 * Runs 3 player archetypes × 10 seeds = 30 full 180-day campaigns (5,400 game days)
 * to catch NaN leaks, bankruptcy spirals, poaching deadlocks, or salary imbalance.
 *
 * Usage:
 *   node tools/sim_180d_guild_stress.mjs [--days=180] [--seeds=10]
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  createInitialGuildState,
  advanceGuildDay,
  calcActualMonthlySalary,
  signLoyaltyContract,
  assignViceGuildmaster,
  calcViceGuildmasterAura,
  ensureNpcGuildRosters,
  resolvePoachOffer,
  attemptPlayerPoachNpcMember,
  resolveRetirementDecision,
  upgradeGuildDormitory,
  addMemberGrowthXp,
  getNakedStatSum,
} from '../web/js/guild_sim_engine.js';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? 'true'];
  })
);
const SIM_DAYS = Math.max(30, Number(args.days || 180));
const NUM_SEEDS = Math.max(1, Number(args.seeds || 10));

const guildCfg = JSON.parse(fs.readFileSync('./web/data/guild_sim_config.json', 'utf8'));
const LOG_DIR = path.resolve('logs/qa_bot');
fs.mkdirSync(LOG_DIR, { recursive: true });

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function makeFounders(archetype, rng) {
  const specs = [
    { name: '先鋒甲', cap: 270, exp: 'vanguard', role: 'idle', stats: { STR: 32, AGI: 28, CON: 30, PER: 24, MAG: 18, CHA: 22 } },
    { name: '輸出乙', cap: 285, exp: 'vanguard', role: 'idle', stats: { STR: 34, AGI: 32, CON: 24, PER: 26, MAG: 18, CHA: 18 } },
    { name: '游俠丙', cap: 255, exp: 'rotation', role: 'idle', stats: { STR: 24, AGI: 34, CON: 22, PER: 32, MAG: 20, CHA: 20 } },
    { name: '秘術丁', cap: 260, exp: 'rotation', role: 'idle', stats: { STR: 18, AGI: 22, CON: 22, PER: 28, MAG: 36, CHA: 24 } },
    { name: '支援戊', cap: 245, exp: 'rotation', role: 'idle', stats: { STR: 18, AGI: 22, CON: 26, PER: 22, MAG: 30, CHA: 34 } },
    { name: '後備己', cap: 230, exp: 'rotation', role: 'idle', stats: { STR: 26, AGI: 24, CON: 26, PER: 24, MAG: 22, CHA: 22 } },
    { name: '後備庚', cap: 225, exp: 'chill',    role: 'idle', stats: { STR: 24, AGI: 24, CON: 24, PER: 24, MAG: 24, CHA: 24 } },
    {
      name: '專才辛',
      cap: archetype === 'pr_poacher' ? 275 : 235,
      exp: 'logistics',
      role: archetype === 'pr_poacher' ? 'pr' : 'idle',
      stats: archetype === 'pr_poacher'
        ? { STR: 16, AGI: 20, CON: 22, PER: 52, MAG: 24, CHA: 64 }
        : { STR: 20, AGI: 20, CON: 24, PER: 28, MAG: 24, CHA: 32 },
      pr_prof: archetype === 'pr_poacher' ? 30 : 0,
    },
  ];
  return specs.map((sp, i) => ({
    id: `f_${i + 1}`,
    name: sp.name,
    grade: sp.cap >= 270 ? 'A' : 'B',
    total_potential_cap: sp.cap,
    self_expectation: sp.exp,
    role: sp.role,
    pr_prof: sp.pr_prof || 0,
    baseStats: { ...sp.stats },
    traits: [{ name: rng() < 0.25 ? '星辰之子' : '實幹派', color: rng() < 0.25 ? 'purple' : 'blue' }],
    joined_day: 1,
    first_kills: i < 5 ? ['F1・暗林魔狼王'] : [],
  }));
}

function runCampaign(archetype, seed) {
  const rng = makeRng(seed);
  const gs = createInitialGuildState(guildCfg, makeFounders(archetype, rng));
  const npcGuilds = [
    { id: 'npc_iron', name: '鐵砧公會', bandId: 'F1', diplomacy: 10, relation: 10 },
    { id: 'npc_wolf', name: '灰狼商團', bandId: 'F2', diplomacy: -15, relation: -15 },
    { id: 'npc_dawn', name: '黎明聖約', bandId: 'F2', diplomacy: 25, relation: 25 },
  ];
  ensureNpcGuildRosters(npcGuilds, 1, guildCfg);

  // Seed some friendships among core starters
  gs.relationships['f_1::f_2'] = { friendship: 55, hwm: 55, romance: 0, jealousy: 0 };
  gs.relationships['f_1::f_5'] = { friendship: 65, hwm: 65, romance: 0, jealousy: 0 };

  const stats = {
    bankrupt: false,
    bankruptDay: null,
    nanErrors: [],
    softlockTriggered: false,
    paydayBills: [],
    contractsSigned: 0,
    pathAOffers: 0,
    pathBDefections: 0,
    playerPoachAttempts: 0,
    playerPoachWins: 0,
    hofInductees: 0,
    viceAssigned: false,
    finalMaterials: 0,
    finalRosterCount: 0,
  };

  for (let d = 1; d <= SIM_DAYS; d++) {
    // 1) Simulate expedition every 3 days (earns crystals + XP + expedition_count)
    if (d % 3 === 0) {
      const combatReady = gs.roster.filter((m) => !m.founder_staff && !m.injured && !m.locked_from_combat && m.role !== 'pr');
      const starters = combatReady.slice(0, 5);
      const bench = combatReady.slice(5, 7);
      for (const s of starters) {
        s.deployed_today = true;
        s.deployed_role = 'main';
        s.expedition_count = Number(s.expedition_count || 0) + 1;
        addMemberGrowthXp(s, 42, Math.min(s.total_potential_cap, 195), guildCfg);
      }
      for (const b of bench) {
        b.deployed_today = true;
        b.deployed_role = 'bench';
        b.expedition_count = Number(b.expedition_count || 0) + 1;
      }
      // Realistic F1/F2 expedition net crystal income (~45..85 energy per run)
      const income = Math.round(52 + rng() * 32 + (archetype === 'elite_small' ? 12 : 0));
      gs.gate_materials += income;
    }

    // 2) Archetype decisions
    if (d === 32 && archetype !== 'rookie' && !gs.vice_guildmaster_id) {
      const cand = gs.roster.find((m) => !m.founder_staff && m.strain < 60);
      if (cand && assignViceGuildmaster(gs, cand.id).ok) stats.viceAssigned = true;
    }

    if (archetype === 'elite_small' && d % 15 === 0) {
      const star = gs.roster.find((m) => !m.founder_staff && Number(m.contract_lock_days || 0) <= 10);
      if (star && gs.gate_materials > 260) {
        if (signLoyaltyContract(gs, star.id, 'short', guildCfg).ok) stats.contractsSigned++;
      }
    }

    if (archetype === 'pr_poacher' && d % 20 === 0 && d >= 40) {
      if (gs.roster.filter((m) => m.occupies_bed).length >= 11 && gs.gate_materials > 200) {
        upgradeGuildDormitory(gs, guildCfg);
      }
      const targetGuild = npcGuilds[Math.floor(rng() * npcGuilds.length)];
      if (targetGuild.roster.length > 0 && gs.gate_materials > 220) {
        const res = attemptPlayerPoachNpcMember(gs, targetGuild, targetGuild.roster[0].id, 'formal', rng, guildCfg);
        if (res.ok) {
          stats.playerPoachAttempts++;
          if (res.succeeded) stats.playerPoachWins++;
        }
      }
    }

    // 3) Advance 1 full guild day (with NPC poaching enabled)
    const dayRes = advanceGuildDay(gs, { npcGuilds }, rng, guildCfg);
    if (!dayRes.ok) {
      stats.bankrupt = true;
      stats.bankruptDay = d;
      break;
    }

    if (dayRes.paydayRes?.isPayday) {
      stats.paydayBills.push({ day: gs.day, salaries: dayRes.paydayRes.totalSalaries, materialsAfter: gs.gate_materials });
    }

    // Resolve any Path A poach offers
    for (const offer of [...(gs.pending_poach_offers || [])]) {
      stats.pathAOffers++;
      const act = archetype === 'rookie' ? 'appeal_bond' : 'match_wage';
      resolvePoachOffer(gs, offer.id, act, npcGuilds, rng, guildCfg);
    }

    // Resolve any retirements honorably if affordable
    for (const rt of [...(gs.pending_retirements || [])]) {
      resolveRetirementDecision(gs, rt.memberId, 'honor_retire', guildCfg);
    }

    for (const ev of dayRes.prBriefing?.alerts || []) {
      if (ev.code === 'MEMBER_DEFECTED_TO_NPC') stats.pathBDefections++;
    }

    // 4) Strict invariant & NaN watchdog
    if (!Number.isFinite(gs.gate_materials)) stats.nanErrors.push(`Day ${d}: gate_materials=${gs.gate_materials}`);
    for (const m of gs.roster) {
      if (!Number.isFinite(m.strain) || !Number.isFinite(m.expect_meter) || !Number.isFinite(calcActualMonthlySalary(m, guildCfg))) {
        stats.nanErrors.push(`Day ${d} ${m.name}: NaN stat detected`);
      }
    }
    const playable = gs.roster.filter((m) => !m.founder_staff).length;
    if (playable < 5) stats.softlockTriggered = true;
  }

  stats.hofInductees = (gs.hall_of_fame || []).length;
  stats.finalMaterials = Math.round(gs.gate_materials);
  stats.finalRosterCount = gs.roster.filter((m) => !m.founder_staff).length;
  return stats;
}

const archetypes = ['rookie', 'elite_small', 'pr_poacher'];
const reportLines = [
  `# 《界門裂隙》180 天長程經濟 × 挖角 × 遠征壓力模擬報告（Type A）`,
  `- **模擬規模**：${archetypes.length} 種玩家風格 × ${NUM_SEEDS} 隨機種子 × ${SIM_DAYS} 遊戲日（總計 **${archetypes.length * NUM_SEEDS * SIM_DAYS}** 遊戲日）`,
  ``,
  `| 玩家風格 | 破產率 | 軟鎖率(<5人) | NaN異常 | 第30日均薪 | 第180日均薪 | 期末均餘額 | 簽長約數 | NPC挖角(A/倒戈B) | 我方反挖(勝/試) | 榮譽殿堂 |`,
  `| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |`,
];

let totalNan = 0;
let totalSoftlocks = 0;
for (const arch of archetypes) {
  const runs = [];
  for (let i = 0; i < NUM_SEEDS; i++) {
    runs.push(runCampaign(arch, 1000 + i * 97 + arch.length * 13));
  }
  const avg = (fn) => (runs.reduce((s, r) => s + fn(r), 0) / runs.length).toFixed(1);
  const bankruptPct = ((runs.filter((r) => r.bankrupt).length / runs.length) * 100).toFixed(0) + '%';
  const softPct = ((runs.filter((r) => r.softlockTriggered).length / runs.length) * 100).toFixed(0) + '%';
  const nanCnt = runs.reduce((s, r) => s + r.nanErrors.length, 0);
  totalNan += nanCnt;
  totalSoftlocks += runs.filter((r) => r.softlockTriggered).length;
  const avgD30 = avg((r) => r.paydayBills[0]?.salaries || 0);
  const avgD180 = avg((r) => r.paydayBills[r.paydayBills.length - 1]?.salaries || 0);
  reportLines.push(
    `| **${arch}** | ${bankruptPct} | ${softPct} | ${nanCnt} | ${avgD30} | ${avgD180} | ${avg((r) => r.finalMaterials)} | ${avg((r) => r.contractsSigned)} | ${avg((r) => r.pathAOffers)} / ${avg((r) => r.pathBDefections)} | ${avg((r) => r.playerPoachWins)} / ${avg((r) => r.playerPoachAttempts)} | ${avg((r) => r.hofInductees)} |`
  );
}

reportLines.push(
  ``,
  `## 總結判定`,
  `- 總 NaN／數值溢位異常：**${totalNan}**（目標：0）`,
  `- 總人員軟鎖（<5 可戰人數）：**${totalSoftlocks}**（目標：0）`
);

const md = reportLines.join('\n');
fs.writeFileSync(path.join(LOG_DIR, 'sim_180d_report.md'), md, 'utf8');
console.log(md);
if (totalNan > 0 || totalSoftlocks > 0) process.exit(1);
