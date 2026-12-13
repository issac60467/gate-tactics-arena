/**
 * Gate Tactics Arena — Floor 1 Campfire NPC Ghost Squad Matchup Simulator (0-Token)
 * Tests 4 realistic Floor 1 player squads vs all 5 RL-evolved NPC Ghost Squads (1,000 battles)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { SKILL_LIBRARY, loadAll90Skills } from '../web/js/skills_talents.js';
import { buildBehaviorPresetGambits, computeCombatStats } from '../web/js/formulas.js';
import { forgeEquipment, makeStarterEquipment } from '../web/js/forge_engine.js';
import { BattleSession } from '../web/js/combat_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'web', 'data');

const rawSkills = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'skills', 'all_90_skills.json'), 'utf8'));
loadAll90Skills(Array.isArray(rawSkills) ? rawSkills : rawSkills.skills);
const ghostData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'ghosts', 'npc_ghost_squads.json'), 'utf8'));
const mapData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor1', 'f1_01_forest_clearing.json'), 'utf8'));

const ALLY_SPAWNS = [[3, 4], [3, 8], [2, 2], [2, 6], [2, 10]];
const GHOST_SPAWNS = [[10, 4], [10, 8], [11, 2], [11, 6], [11, 10]];

const findSkill = name => ({ ...SKILL_LIBRARY.find(s => s.name === name) });

function scaleStats(baseStats, targetSum) {
  const cur = Object.values(baseStats).reduce((a, b) => a + b, 0);
  const ratio = targetSum / cur;
  const out = {};
  for (const [k, v] of Object.entries(baseStats)) out[k] = Math.max(12, Math.round(v * ratio));
  return out;
}

function makePlayerHero(r, i, targetSum, gearTier) {
  const stats = scaleStats(r.baseStats, targetSum);
  const equipment = makeStarterEquipment(r.weaponType, r.armorClass);
  if (gearTier >= 1) {
    equipment.weapon = forgeEquipment({ slot: 'weapon', tier: gearTier, weaponType: r.weaponType });
    equipment.armor = forgeEquipment({ slot: 'armor', tier: gearTier, armorClass: r.armorClass });
  }
  const eff = { ...stats };
  const extra = {};
  for (const eq of Object.values(equipment)) {
    if (!eq) continue;
    if (eq.baseStat) eff[eq.baseStat.key] = Math.min(150, (eff[eq.baseStat.key] || 0) + eq.baseStat.val);
    for (const [dk, dv] of Object.entries(eq.derivedBonuses || {})) extra[dk] = (extra[dk] || 0) + dv;
  }
  const derived = computeCombatStats(eff);
  for (const [dk, dv] of Object.entries(extra)) {
    if (typeof derived[dk] === 'number') derived[dk] = dk.includes('pct') || dk === 'crit_rate' ? Number((derived[dk] + dv).toFixed(1)) : Math.round(derived[dk] + dv);
  }
  if (r.weaponType === 'shield_sword') derived.block_pct = Number(Math.min(80, derived.block_pct + 8).toFixed(1));
  const skills = r.skillNames.map(n => {
    const c = findSkill(n);
    if (r.weaponType === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
    return c;
  });
  return {
    id: `p_${i}`, name: r.name, faction: 'ally', weaponType: r.weaponType,
    appearance: { weaponType: r.weaponType, armorType: r.armorClass },
    col: ALLY_SPAWNS[i][0], row: ALLY_SPAWNS[i][1], coord: offsetToCube(ALLY_SPAWNS[i][0], ALLY_SPAWNS[i][1]), facing: 0,
    hp: derived.max_hp, maxHp: derived.max_hp, curMp: derived.max_mp, maxMp: derived.max_mp,
    movePoints: derived.move_points, boss: false,
    baseStats: stats, derived, equipment, personalities: [], keystones: [],
    behaviorMode: r.behaviorMode, survivalDiscipline: 'tactical', idleAction: 'basic_attack',
    skills, gambits: buildBehaviorPresetGambits(r.behaviorMode, skills),
  };
}

function makeGhostUnit(m, i, targetAvg) {
  const wt = m.weaponType || 'greatsword';
  const ac = m.armorClass || 'leather';
  const gTier = targetAvg >= 145 ? 1 : 0;
  const scaledStats = scaleStats(m.stats, targetAvg);
  const equipment = makeStarterEquipment(wt, ac);
  if (gTier >= 1) {
    equipment.weapon = forgeEquipment({ slot: 'weapon', tier: gTier, weaponType: wt });
    equipment.armor = forgeEquipment({ slot: 'armor', tier: gTier, armorClass: ac });
  }
  const eff = { ...scaledStats };
  const extra = {};
  for (const eq of Object.values(equipment)) {
    if (!eq) continue;
    if (eq.baseStat) eff[eq.baseStat.key] = Math.min(150, (eff[eq.baseStat.key] || 0) + eq.baseStat.val);
    for (const [dk, dv] of Object.entries(eq.derivedBonuses || {})) extra[dk] = (extra[dk] || 0) + dv;
  }
  const derived = computeCombatStats(eff);
  for (const [dk, dv] of Object.entries(extra)) {
    if (typeof derived[dk] === 'number') derived[dk] = dk.includes('pct') || dk === 'crit_rate' ? Number((derived[dk] + dv).toFixed(1)) : Math.round(derived[dk] + dv);
  }
  if (wt === 'shield_sword') derived.block_pct = Number(Math.min(80, derived.block_pct + 8).toFixed(1));
  const skills = (m.skillIds || []).map(sid => {
    const base = SKILL_LIBRARY.find(s => s.id === sid);
    const c = { ...base };
    if (wt === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
    return c;
  });
  return {
    id: `g_${i}`, name: m.roleHint || '陌生冒險家', faction: 'enemy', weaponType: wt,
    appearance: { weaponType: wt, armorType: ac },
    col: GHOST_SPAWNS[i][0], row: GHOST_SPAWNS[i][1], coord: offsetToCube(GHOST_SPAWNS[i][0], GHOST_SPAWNS[i][1]), facing: 3,
    hp: derived.max_hp, maxHp: derived.max_hp, curMp: derived.max_mp, maxMp: derived.max_mp,
    movePoints: derived.move_points, boss: false,
    baseStats: scaledStats, derived, equipment,
    personalities: [], keystones: [],
    behaviorMode: m.behaviorMode || 'vanguard',
    survivalDiscipline: m.survivalDiscipline || 'tactical',
    idleAction: m.idleAction || 'basic_attack',
    skills, gambits: buildBehaviorPresetGambits(m.behaviorMode || 'vanguard', skills),
  };
}

const STD_ROLES = [
  { name: '重盾坦', weaponType: 'shield_sword', armorClass: 'plate', behaviorMode: 'hold_line', baseStats: { STR: 30, AGI: 18, CON: 42, PER: 18, MAG: 16, CHA: 28 }, skillNames: ['裂甲重斬', '雄心重盾', '守護聖盾'] },
  { name: '重劍戰', weaponType: 'greatsword', armorClass: 'plate', behaviorMode: 'vanguard', baseStats: { STR: 42, AGI: 24, CON: 32, PER: 22, MAG: 14, CHA: 18 }, skillNames: ['新月斬', '無畏突進', '裂甲重斬'] },
  { name: '游擊弓', weaponType: 'bow', armorClass: 'leather', behaviorMode: 'kite', baseStats: { STR: 26, AGI: 34, CON: 20, PER: 42, MAG: 14, CHA: 16 }, skillNames: ['弱點穿甲狙擊', '疾風後跳射', '散射箭雨'] },
  { name: '元素法', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'snipe', baseStats: { STR: 14, AGI: 22, CON: 22, PER: 24, MAG: 44, CHA: 26 }, skillNames: ['裂隙奧彈', '奧術增幅陣', '冰霜禁錮'] },
  { name: '聖光補', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'support', baseStats: { STR: 14, AGI: 22, CON: 24, PER: 20, MAG: 30, CHA: 42 }, skillNames: ['聖光治癒', '守護聖盾', '裂隙奧彈'] },
];

const PLAYER_TIERS = [
  { label: '新手開局(1A3B1C/裸130/T0)', targetSum: 130, gearTier: 0, policy: 'focus_dps', tempo: 'steady' },
  { label: '第1層中段(成長裸148/T0) ', targetSum: 148, gearTier: 0, policy: 'focus_dps', tempo: 'steady' },
  { label: '第1層打磨(成長裸160/T1) ', targetSum: 160, gearTier: 1, policy: 'focus_dps', tempo: 'push' },
];

if (!isMainThread) {
  const { pIdx, gIdx, runs } = workerData;
  const pt = PLAYER_TIERS[pIdx];
  const gs = ghostData.squads[gIdx];
  let wins = 0, draws = 0, cyc = 0;
  for (let i = 0; i < runs; i++) {
    const map = buildHexMap(mapData);
    const allies = STD_ROLES.map((r, idx) => makePlayerHero(r, idx, pt.targetSum, pt.gearTier));
    const matchedAvg = Math.max(115, Math.round(pt.targetSum * (0.90 + Math.random() * 0.20)));
    const enemies = gs.members.map((m, idx) => makeGhostUnit(m, idx, matchedAvg));
    const b = new BattleSession(map, [...allies, ...enemies], {
      nodeType: 'ghost',
      allySquadPolicy: pt.policy,
      allySquadTempo: pt.tempo,
      enemySquadPolicy: gs.squadPolicy,
      enemySquadTempo: gs.squadTempo,
    });
    let s = 0;
    while (!b.winner && s < 220) { b.stepTurn(); s++; }
    if (b.winner === 'ally') wins++;
    else if (b.winner === 'draw') draws++;
    cyc += b.cycleNum;
  }
  parentPort.postMessage({ pIdx, gIdx, runs, wins, draws, avgCyc: cyc / runs });
} else {
  const t0 = Date.now();
  const RUNS = 50;
  const jobs = [];
  for (let pIdx = 0; pIdx < PLAYER_TIERS.length; pIdx++) {
    for (let gIdx = 0; gIdx < ghostData.squads.length; gIdx++) {
      jobs.push({ pIdx, gIdx, runs: RUNS });
    }
  }
  const concurrency = Math.max(2, os.cpus().length - 1);
  let next = 0;
  const res = [];
  await new Promise((resolve, reject) => {
    let active = 0;
    const go = () => {
      while (active < concurrency && next < jobs.length) {
        const j = jobs[next++];
        active++;
        const w = new Worker(__filename, { workerData: j });
        w.on('message', m => res.push(m));
        w.on('error', reject);
        w.on('exit', () => { active--; if (next >= jobs.length && active === 0) resolve(); else go(); });
      }
    };
    go();
  });

  const lines = [];
  lines.push('================================================================================');
  lines.push(`《界門裂隙》第 1 層休息處 NPC 幽靈隊實戰勝率驗證（每格 ${RUNS} 場，共 ${jobs.length * RUNS} 場）`);
  lines.push('================================================================================');
  const gNames = ghostData.squads.map(s => s.archetype.slice(0, 6));
  lines.push(`玩家階段                  | ${gNames.join(' | ')} | 平均勝率`);
  lines.push('--------------------------|--------------|--------------|--------------|--------------|--------------|---------');
  for (let pIdx = 0; pIdx < PLAYER_TIERS.length; pIdx++) {
    const row = ghostData.squads.map((_, gIdx) => res.find(x => x.pIdx === pIdx && x.gIdx === gIdx));
    const avg = row.reduce((s, x) => s + x.wins / x.runs, 0) / row.length;
    const cols = row.map(x => `${((x.wins / x.runs) * 100).toFixed(0).padStart(11)}%`);
    lines.push(`${PLAYER_TIERS[pIdx].label} | ${cols.join(' | ')} | ${(avg * 100).toFixed(1).padStart(6)}%`);
  }
  lines.push(`\n耗時：${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
  const out = lines.join('\n');
  console.log(out);
  fs.mkdirSync(path.join(ROOT, 'logs'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'logs', 'sim_ghost_matchups.txt'), out, 'utf8');
}
