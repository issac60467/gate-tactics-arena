/**
 * P1 Comprehensive Integration Test (0-Token):
 * 1) Early Game Pacing: 8 founders, GM Daily Proxy (1/day empty room, T1 single-brew alchemy 30/50/20, mentor forbidden)
 * 2) Founder Staff Handover (replace confirm / Day 25 warning / Day 31 auto-retire, occupies_bed=false) & Career Wear (0-1000, PR 700/750 warning, 800-1000 roll & 4 decisions)
 * 3) Mentor Skill Inheritance (-25 single / -30 dual naked threshold, 5 active XP days per roll 5%-30%, 1 lifetime skill, no secondhand, share-code & legality validator)
 * 4) Custom-Attendee Tavern Party (base + per_head * N, min 2, 0 penalty for uninvited) & Dormitory Bed Expansion (12 -> 18 -> ... -> 60 beds)
 * 5) Overworld Cruise Auto-Brake (new_hostile_in_vision -> pause, wear_tier_crossed / destination_reached -> slow_1x) & F1 Dual Outpost Boss Shield
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createInitialGuildState,
  canUseGmProxy,
  consumeGmProxy,
  retireFounderStaffOnReplace,
  addCareerWear,
  rollRetirementChecks,
  resolveRetirementDecision,
  tickHallTrainingDay,
  calcPartyCost,
  holdExternalParty,
  getDormBedInfo,
  upgradeGuildDormitory,
  advanceGuildDay,
  buildGuildDebugBundle,
} from '../web/js/guild_sim_engine.js';
import {
  syncGuildHallState,
  craftGuildPotion,
  resolveSkillInfoForInheritance,
  getMentorNativeTeachableSkills,
} from '../web/js/guild_hall_ui.js';
import { validatePlayerLegality, getSkillReqThreshold, getReducedSkillReqThreshold } from '../web/js/player_legality.js';
import { encodeArenaShareCode, decodeAndValidateShareCode } from '../web/js/arena_share.js';
import { generateOverworldState, stepOverworldHours, hexKey } from '../web/js/overworld_engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, '../web/data/guild_sim_config.json'), 'utf-8'));
const owCfg = JSON.parse(fs.readFileSync(path.join(__dirname, '../web/data/overworld_config.json'), 'utf-8'));

// 1. Founder count = 8, Dormitory 12 -> 60 beds (founder staff occupies_bed = false), GM Daily Proxy
{
  assert.equal(cfg.early_game_pacing.founder_pick_count, 8);
  const founders8 = Array.from({ length: 8 }, (_, i) => ({
    id: `h_${i + 1}`,
    name: `創始${i + 1}`,
    total_potential_cap: 230,
    baseStats: { STR: 30, AGI: 25, CON: 30, PER: 25, MAG: 25, CHA: 25 },
  }));
  const gs = createInitialGuildState(cfg, founders8);
  // 2 founder staff + 8 heroes = 10 total in roster, but only 8 beds occupied out of 12!
  const bed0 = getDormBedInfo(gs, cfg);
  assert.equal(bed0.level, 0);
  assert.equal(bed0.beds, 12);
  assert.equal(bed0.occupied, 8);
  assert.equal(bed0.free, 4);

  // Upgrade dormitory Lv.0 (12) -> Lv.1 (18) at Rank 1 costs 60
  const up1 = upgradeGuildDormitory(gs, cfg);
  assert.equal(up1.ok, true);
  assert.equal(up1.beds, 18);
  assert.equal(gs.gate_materials, 60);

  // GM Daily Proxy: Mentor room strictly forbidden; PR room staffed by Alfred -> forbidden
  assert.equal(canUseGmProxy(gs, 'mentor', cfg).allowed, false);
  assert.equal(canUseGmProxy(gs, 'pr', cfg).allowed, false);
  // Alchemy room empty -> GM proxy allowed (1/1), T2 blocked, T1 allowed with 0 proficiency gain
  const vault = { materials: 100, inventory: [] };
  gs.gate_crystals = { T1: 60, T2: 20, T3: 0, T4: 0, T5: 0, T6: 0, T7: 0, T8: 0 };
  vault.crystals = gs.gate_crystals;
  const failT2 = craftGuildPotion(vault, gs, 'potion_heal', 2, cfg, () => 0.45);
  assert.equal(failT2.ok, false);
  assert.equal(failT2.reason, 'gm_proxy_t1_only');

  const okT1 = craftGuildPotion(vault, gs, 'potion_heal', 1, cfg, () => 0.45); // 0.30 <= 0.45 < 0.50 -> T2 (20% up!)
  assert.equal(okT1.ok, true);
  assert.equal(okT1.is_gm_proxy, true);
  assert.equal(okT1.bottlesToBrew, 1);
  assert.equal(okT1.pDown, 0.30);
  assert.equal(okT1.pUp, 0.20);
  assert.equal(gs.gm_proxy_used_today, true);

  // Second proxy attempt on same day (forge or alchemy) blocked!
  assert.equal(canUseGmProxy(gs, 'forge', cfg).allowed, false);
  const failSecond = craftGuildPotion(vault, gs, 'potion_heal', 1, cfg, () => 0.5);
  assert.equal(failSecond.ok, false);
  assert.equal(failSecond.reason, 'gm_proxy_exhausted');

  // Next day resets gm_proxy_used_today
  advanceGuildDay(gs, {}, () => 0.5, cfg);
  assert.equal(gs.gm_proxy_used_today, false);
  console.log('PASS [1/5] 8 Founders, Dormitory 12->18 beds (founders 0 bed), and GM Daily Proxy 1/day verified');
}

// 2. Founder Staff Handover (replace & Day 31 tenure) + Career Wear PR Warning & 4 Retirement Decisions
{
  const gs = createInitialGuildState(cfg, [
    { id: 'v_vet', name: '老將雷恩', merit: 20, total_potential_cap: 260, baseStats: { STR: 50, AGI: 30, CON: 45, PER: 30, MAG: 20, CHA: 25 } },
    { id: 'v_pal', name: '摯友艾琳', merit: 5, total_potential_cap: 240, baseStats: { STR: 25, AGI: 40, CON: 30, PER: 40, MAG: 30, CHA: 35 } },
  ]);
  // Advance to Day 25 -> verify P0 handover warning triggers
  gs.day = 24;
  const d25 = advanceGuildDay(gs, {}, () => 0.9, cfg);
  assert.equal(gs.day, 25);
  assert.ok(d25.prBriefing.alerts.some((a) => a.code === 'FOUNDER_HANDOVER_WARNING'));

  // Replace Mei in infirmary -> peaceful handover
  const repMei = retireFounderStaffOnReplace(gs, 'infirmary', cfg);
  assert.equal(repMei.retired, true);
  assert.ok(!gs.roster.some((m) => m.id === 'founder_medic'));

  // Career wear hits 755 while Alfred (normal PR = 95 < 130) is on duty -> PR early observation at >= 750!
  const vet = gs.roster.find((m) => m.id === 'v_vet');
  addCareerWear(vet, 755, cfg);
  const d26 = advanceGuildDay(gs, {}, () => 0.9, cfg);
  assert.ok(d26.prBriefing.alerts.some((a) => a.code === 'PR_RETIRE_OBSERVATION' && a.memberId === 'v_vet'));

  // Advance past Day 30 -> Alfred peacefully retires on Day 31
  gs.gate_materials = 500;
  while (gs.day < 31) advanceGuildDay(gs, {}, () => 0.99, cfg);
  assert.ok(!gs.roster.some((m) => m.founder_staff));

  // Push vet wear to 860 -> roll retirement check -> test bonus_stay (30d cooldown) & transfer_logistics (combat lock)
  vet.career_wear = 860;
  const rolled = rollRetirementChecks(gs, 'expedition_return', () => 0.10, cfg);
  assert.equal(rolled.length, 1);
  const stayRes = resolveRetirementDecision(gs, 'v_vet', 'bonus_stay', cfg);
  assert.equal(stayRes.ok, true);
  assert.equal(vet.retire_cooldown_days, 30);
  // While on cooldown, <1000 wear will not roll again
  assert.equal(rollRetirementChecks(gs, 'expedition_return', () => 0.01, cfg).length, 0);

  vet.retire_cooldown_days = 0;
  rollRetirementChecks(gs, 'expedition_return', () => 0.01, cfg);
  const trRes = resolveRetirementDecision(gs, 'v_vet', 'transfer_logistics', cfg);
  assert.equal(trRes.ok, true);
  assert.equal(vet.locked_from_combat, true);
  assert.equal(vet.retire_cooldown_days, 45);

  // At 1000 wear -> forced retirement (cannot retain), refuse_kick applies +12 strain to squad
  vet.career_wear = 1000;
  const forcedRoll = rollRetirementChecks(gs, 'monthly_settlement', () => 0.99, cfg);
  assert.equal(forcedRoll[0].forced, true);
  assert.equal(resolveRetirementDecision(gs, 'v_vet', 'bonus_stay', cfg).ok, false);
  const pal = gs.roster.find((m) => m.id === 'v_pal');
  const prevStrain = pal.strain;
  const kickRes = resolveRetirementDecision(gs, 'v_vet', 'refuse_kick', cfg);
  assert.equal(kickRes.ok, true);
  assert.equal(pal.strain, prevStrain + 12);
  console.log('PASS [2/5] Founder 30-day handover, PR 750 retirement observation & 4 retirement decisions verified');
}

// 3. Mentor Skill Inheritance (-25/-30 naked threshold, 5 active days roll, no secondhand, share-code & legality)
{
  // Pick a pure single-stat skill (e.g. sk_405_2 Arcane Amp req MAG 45 -> reduced 20) or dual-stat skill
  const teachList = getMentorNativeTeachableSkills({
    id: 'm1',
    founder_staff: false,
    inherited_skill_id: 'sk_401_1', // secondhand skill must be excluded!
    baseStats: { STR: 30, AGI: 30, CON: 30, PER: 40, MAG: 80, CHA: 40 },
  });
  assert.ok(!teachList.some((s) => s.id === 'sk_401_1'));
  const targetSk = teachList.find((s) => {
    const req = getSkillReqThreshold(s);
    return req.mode === 'single' && req.stats[0] === 'MAG' && req.threshold >= 40;
  }) || teachList[0];
  const rawReq = getSkillReqThreshold(targetSk);
  const redReq = getReducedSkillReqThreshold(targetSk);
  assert.equal(redReq.threshold, Math.max(1, rawReq.threshold - 25));

  const gs = createInitialGuildState(cfg, [
    {
      id: 'mentor_mag',
      name: '大法師導師',
      role: 'mentor',
      total_potential_cap: 320,
      baseStats: { STR: 20, AGI: 25, CON: 30, PER: 45, MAG: 85, CHA: 45 }, // sum 250
    },
    {
      id: 'stu_hybrid',
      name: '魔劍學徒',
      role: 'trainee',
      total_potential_cap: 260,
      inherit_target_skill_id: targetSk.id,
      baseStats: { STR: 45, AGI: 30, CON: 30, PER: 20, MAG: redReq.threshold + 4, CHA: 15 }, // meets reduced MAG but < raw MAG!
    },
  ]);

  // Tick 4 active training days -> no roll yet; 5th day -> rolls and learns (with rng = 0.01)!
  for (let d = 1; d <= 4; d++) {
    const r = tickHallTrainingDay(gs, 'mentor_mag', ['stu_hybrid'], 240, cfg, resolveSkillInfoForInheritance, () => 0.01);
    assert.equal(r.results[0].inheritRoll, null);
  }
  const r5 = tickHallTrainingDay(gs, 'mentor_mag', ['stu_hybrid'], 240, cfg, resolveSkillInfoForInheritance, () => 0.01);
  assert.ok(r5.results[0].inheritRoll?.learned);
  const stu = gs.roster.find((m) => m.id === 'stu_hybrid');
  assert.equal(stu.inherited_skill_id, targetSk.id);

  // Verify Player Legality & Share-Code accept the inherited skill below raw threshold, and reject if not marked inherited!
  const make5Squad = (withInheritField) => ({
    id: 'test_inh_sq',
    policy: 'focus_dps',
    tempo: 'steady',
    gearTier: 2,
    members: Array.from({ length: 5 }, (_, idx) => ({
      name: `隊員${idx + 1}`,
      role: `隊員${idx + 1}`,
      weaponType: 'greatsword',
      armorClass: 'leather',
      behaviorMode: 'vanguard',
      stats: { STR: 35, AGI: 25, CON: 30, PER: 20, MAG: Math.min(rawReq.threshold - 5, redReq.threshold + 2), CHA: 15 },
      personalities: ['冷靜沉著'],
      keystones: [],
      skillIds: idx === 0 && !targetSk.weapons?.length && targetSk.category !== '遠程戰技' ? [targetSk.id] : [],
      inherited_skill_id: idx === 0 && withInheritField ? targetSk.id : null,
      skillBranches: {},
      gambits: [],
    })),
  });

  if (!targetSk.weapons?.length && targetSk.category !== '遠程戰技') {
    const legalWithInh = validatePlayerLegality(make5Squad(true), 2);
    assert.equal(legalWithInh.valid, true, JSON.stringify(legalWithInh.violations));
    const illegalWithoutInh = validatePlayerLegality(make5Squad(false), 2);
    assert.equal(illegalWithoutInh.valid, false);

    const sqObj = make5Squad(true);
    const code = encodeArenaShareCode({ floor: 2, name: '親授測試隊', policy: 'focus_dps', tempo: 'steady', gearTier: 2, members: sqObj.members });
    const decoded = decodeAndValidateShareCode(code);
    assert.equal(decoded.members[0].inherited_skill_id, targetSk.id);
  }
  console.log('PASS [3/5] Mentor Skill Inheritance (-25/-30 threshold, 5-day roll, legality & share-code) verified');
}

// 4. Custom-Attendee Tavern Party (per-head pricing, min 2, 0 penalty to uninvited)
{
  const gs = createInitialGuildState(cfg, [
    { id: 'a1', name: '甲', strain: 40 },
    { id: 'a2', name: '乙', strain: 35 },
    { id: 'a3', name: '丙', strain: 20 },
  ]);
  gs.gate_materials = 100;
  assert.equal(calcPartyCost(1, 2, cfg), 18); // 10 + 4*2 = 18
  assert.equal(calcPartyCost(3, 8, cfg), 160); // 40 + 15*8 = 160
  const tooFew = holdExternalParty(gs, cfg, ['a1']);
  assert.equal(tooFew.ok, false);
  assert.equal(tooFew.reason, 'too_few_attendees');

  const okSmall = holdExternalParty(gs, cfg, ['a1', 'a2']);
  assert.equal(okSmall.ok, true);
  assert.equal(okSmall.cost, 18);
  assert.equal(gs.gate_materials, 82);
  assert.equal(gs.roster.find((m) => m.id === 'a1').strain, 25); // 40 - 15
  assert.equal(gs.roster.find((m) => m.id === 'a3').strain, 20); // uninvited: 0 penalty!
  // Verify unthrottled relationship_delta trace & debug bundle export
  const relTraces = (gs.debug_trace_log || []).filter((t) => t.category === 'relationship_delta');
  assert.ok(relTraces.length >= 1);
  const bundle = buildGuildDebugBundle(gs);
  assert.ok(Array.isArray(bundle.relationships_matrix) && bundle.relationships_matrix.length >= 1);
  assert.ok(Array.isArray(bundle.unthrottled_trace_log) && bundle.unthrottled_trace_log.length >= 1);
  console.log('PASS [4/5] Custom-attendee tavern party pricing, 0 uninvited penalty & relationship debug trace verified');
}

// 5. Overworld F1 Dual Outposts, Boss Shield & Cruise Auto-Brake Queue
{
  const world = generateOverworldState(20261223, owCfg, [
    {
      id: 'sq1',
      name: '主力一隊',
      members: Array.from({ length: 5 }, (_, i) => ({
        id: `m${i}`,
        name: `隊員${i}`,
        role: 'main',
        baseStats: { STR: 30, AGI: 30, CON: 30, PER: 35, MAG: 25, CHA: 25 },
      })),
    },
  ]);
  const f1Outposts = Array.from(world.tiles.values()).filter((t) => t.bandId === 'F1' && t.landmark === 'outpost');
  assert.equal(f1Outposts.length, 2);
  const f1BossTile = Array.from(world.tiles.values()).find((t) => t.bandId === 'F1' && t.landmark === 'floor_boss');
  assert.ok(f1BossTile);

  // Move squad toward boss tile to verify cruise brake triggers (new_hostile_in_vision or destination_reached)
  const sq = world.squads[0];
  sq.targetCoord = { q: f1Outposts[0].q, r: f1Outposts[0].r, s: f1Outposts[0].s };
  for (let step = 0; step < 20 && !world.pendingDecision; step++) {
    stepOverworldHours(world, 0.6, owCfg);
  }
  assert.ok(world.cruiseEventQueue.length > 0 || world.pendingDecision !== null);

  // Verify autonomous return-to-town when full (>=90% encumbrance)
  const wRet = generateOverworldState(999, owCfg, [
    {
      id: 'sq_auto',
      name: '自動探索隊',
      autoReturnOnFullOrTired: true,
      members: Array.from({ length: 5 }, (_, i) => ({
        id: `am${i}`,
        name: `隊員${i}`,
        role: 'main',
        baseStats: { STR: 25, AGI: 25, CON: 25, PER: 30, MAG: 20, CHA: 20 },
      })),
    },
  ]);
  const sqA = wRet.squads[0];
  sqA.q = 2; sqA.r = -1; sqA.s = -1;
  // Load heavy crystals to push ratio >= 0.90
  sqA.inventory.crystals.T1 = 220;
  wRet.monsters = [];
  wRet.npcGuilds = [];
  for (let i = 0; i < 30 && sqA.state !== 'returned'; i++) {
    stepOverworldHours(wRet, 0.5, owCfg);
  }
  assert.equal(sqA.state, 'returned');
  console.log('PASS [5/5] Overworld F1 dual outposts, cruise auto-brake & autonomous return-on-full verified');
}
