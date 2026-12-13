/**
 * Gate Tactics Arena — Multi-Core 0-Token 13-Floor Continuous Tower Simulator (5-Hero vs 5+2 Reserve Rotation)
 * Usage: node tools/sim_tower_5plus2.mjs [--runs 150]
 * Default: 4 archetypes × 2 modes × 150 runs = 1,200 full continuous tower climbs (~7,200 real 5v5 battles)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { SKILL_LIBRARY, loadAll90Skills } from '../web/js/skills_talents.js';
import { buildBehaviorPresetGambits, computeCombatStats } from '../web/js/formulas.js';
import { makeStarterEquipment } from '../web/js/forge_engine.js';
import { BattleSession } from '../web/js/combat_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'web', 'data');

const rawSkills = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'skills', 'all_90_skills.json'), 'utf8'));
loadAll90Skills(Array.isArray(rawSkills) ? rawSkills : rawSkills.skills);

const rawMonsters = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'monsters', 'area1_floor1.json'), 'utf8'));
const monsterDb = Object.fromEntries(rawMonsters.monsters.map(m => [m.id, m]));

const mapDb = {};
for (const fn of ['f1_01_forest_clearing.json', 'f1_02_twin_trails.json', 'f1_03_creek_hill.json', 'f1_boss_oathwood_den.json']) {
  const m = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor1', fn), 'utf8'));
  mapDb[fn.replace('.json', '')] = m;
}

const findSkill = name => {
  const sk = SKILL_LIBRARY.find(s => s.name === name);
  if (!sk) throw new Error(`Skill not found: ${name}`);
  return { ...sk };
};

function makeHero({ id, name, weaponType, armorClass, behaviorMode, stats, skillNames }) {
  const equipment = makeStarterEquipment(weaponType, armorClass);
  const derived = computeCombatStats(stats);
  if (weaponType === 'shield_sword') derived.block_pct = Number(Math.min(80, derived.block_pct + 8).toFixed(1));
  const skills = skillNames.map(n => {
    const c = findSkill(n);
    if (weaponType === 'polearm' && c.category === '武器戰技' && c.range === 1) c.range = 2;
    return c;
  });
  const gambits = buildBehaviorPresetGambits(behaviorMode, skills);
  return {
    id, name, faction: 'ally', weaponType,
    appearance: { weaponType, armorType: armorClass },
    hp: derived.max_hp, maxHp: derived.max_hp, curMp: derived.max_mp, maxMp: derived.max_mp,
    movePoints: derived.move_points, boss: false,
    baseStats: { ...stats }, evStats: { STR: 0, AGI: 0, CON: 0, PER: 0, MAG: 0, CHA: 0 },
    derived, equipment, personalities: [], keystones: [], behaviorMode, skills, gambits,
  };
}

function makeEnemy(mid, col, row, idx) {
  const m = monsterDb[mid];
  if (!m) throw new Error(`Monster not found: ${mid}`);
  const derived = computeCombatStats(m.stats);
  const skills = (m.skills || []).map(s => {
    const lib = SKILL_LIBRARY.find(x => x.id === s.id || x.name === s.name);
    return lib ? { ...lib, ...s } : { ...s };
  });
  const bm = m.behavior_mode || 'vanguard';
  return {
    id: `e_${idx}_${mid}`, name: m.name, faction: 'enemy',
    col, row, coord: offsetToCube(col, row), facing: 3,
    hp: derived.max_hp, maxHp: derived.max_hp,
    curMp: derived.max_mp, maxMp: derived.max_mp, movePoints: derived.move_points,
    boss: !!m.is_boss, elite: mid.startsWith('elite_'),
    baseStats: { ...m.stats }, derived,
    equipment: {}, personalities: (m.personalities || []).map(n => ({ name: n })),
    keystones: [], behaviorMode: bm, skills, gambits: buildBehaviorPresetGambits(bm, skills),
  };
}

const TOWER_ROUTE = [
  { kind: 'battle', mapId: 'f1_01_forest_clearing', enemies: [['mon_boar', 10, 4], ['mon_boar', 10, 8], ['mon_cat', 11, 3], ['mon_axolotl', 11, 9]] },
  { kind: 'battle', mapId: 'f1_02_twin_trails', enemies: [['v1_knight_boar', 10, 5], ['mon_boar', 10, 8], ['v1_mage_cat', 11, 3], ['v1_rogue_cat_girl', 11, 9], ['mon_axolotl', 12, 6]] },
  { kind: 'elite',  mapId: 'f1_03_creek_hill', enemies: [['elite_scissor_hand', 10, 6], ['v1_knight_boar', 10, 3], ['v1_mage_cat', 11, 9], ['v1_rogue_cat_girl', 11, 4]] },
  { kind: 'camp' },
  { kind: 'battle', mapId: 'f1_03_creek_hill', enemies: [['v1_knight_boar', 10, 4], ['enemy_oathwood_pup', 10, 7], ['v1_mage_cat', 11, 2], ['v1_rogue_cat_girl', 11, 10], ['mon_cat', 11, 6]] },
  { kind: 'elite',  mapId: 'f1_03_creek_hill', enemies: [['elite_scissor_hand', 10, 6], ['v1_knight_boar', 10, 3], ['v1_mage_cat', 11, 9], ['v1_rogue_cat_girl', 11, 4]] },
  { kind: 'camp' },
  { kind: 'boss',   mapId: 'f1_boss_oathwood_den', enemies: [['boss_oathwood_mad_dog', 11, 6], ['enemy_oathwood_pup', 10, 3], ['enemy_oathwood_pup', 10, 9], ['mon_axolotl', 12, 6]] },
];

const ALLY_SPAWNS = [[3, 4], [3, 8], [2, 2], [2, 6], [2, 10]];

function buildArchetypes() {
  const H = {
    tank: () => makeHero({ id: 'h_tank', name: '重盾坦', weaponType: 'shield_sword', armorClass: 'plate', behaviorMode: 'hold_line', stats: { STR: 30, AGI: 18, CON: 42, PER: 18, MAG: 16, CHA: 28 }, skillNames: ['裂甲重斬', '雄心重盾', '守護聖盾'] }),
    tank2: () => makeHero({ id: 'h_tank2', name: '副盾衛', weaponType: 'shield_sword', armorClass: 'plate', behaviorMode: 'hold_line', stats: { STR: 28, AGI: 18, CON: 40, PER: 18, MAG: 18, CHA: 30 }, skillNames: ['重踏', '守護聖盾', '庇護法陣'] }),
    gs: () => makeHero({ id: 'h_gs', name: '重劍戰', weaponType: 'greatsword', armorClass: 'plate', behaviorMode: 'vanguard', stats: { STR: 42, AGI: 24, CON: 32, PER: 22, MAG: 14, CHA: 18 }, skillNames: ['新月斬', '無畏突進', '裂甲重斬'] }),
    spear: () => makeHero({ id: 'h_spear', name: '長槍兵', weaponType: 'polearm', armorClass: 'leather', behaviorMode: 'hold_line', stats: { STR: 38, AGI: 28, CON: 28, PER: 24, MAG: 14, CHA: 20 }, skillNames: ['裂甲重斬', '新月斬', '鐵山靠'] }),
    rogue: () => makeHero({ id: 'h_rogue', name: '雙匕刺', weaponType: 'dagger', armorClass: 'leather', behaviorMode: 'flank', stats: { STR: 26, AGI: 42, CON: 20, PER: 34, MAG: 14, CHA: 16 }, skillNames: ['毒刃', '暗影潛行', '過肩摔'] }),
    bow: () => makeHero({ id: 'h_bow', name: '游擊弓', weaponType: 'bow', armorClass: 'leather', behaviorMode: 'kite', stats: { STR: 26, AGI: 34, CON: 20, PER: 42, MAG: 14, CHA: 16 }, skillNames: ['弱點穿甲狙擊', '疾風後跳射', '散射箭雨'] }),
    mage: () => makeHero({ id: 'h_mage', name: '元素法', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'snipe', stats: { STR: 14, AGI: 22, CON: 22, PER: 24, MAG: 44, CHA: 26 }, skillNames: ['裂隙奧彈', '奧術增幅陣', '冰霜禁錮'] }),
    heal: () => makeHero({ id: 'h_heal', name: '聖光補', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'support', stats: { STR: 14, AGI: 22, CON: 24, PER: 20, MAG: 30, CHA: 42 }, skillNames: ['聖光治癒', '守護聖盾', '裂隙奧彈'] }),
    heal2: () => makeHero({ id: 'h_heal2', name: '副聖補', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'support', stats: { STR: 14, AGI: 22, CON: 24, PER: 20, MAG: 28, CHA: 44 }, skillNames: ['聖光治癒', '庇護法陣', '淨化術'] }),
  };
  return [
    {
      name: '標準平衡隊',
      policy: 'focus_dps', tempo: 'steady',
      starters: () => [H.tank(), H.gs(), H.bow(), H.mage(), H.heal()],
      reserves: () => [H.spear(), H.heal2()],
    },
    {
      name: '純菜刀爆發隊',
      policy: 'focus_dps', tempo: 'push',
      starters: () => [H.gs(), H.spear(), H.rogue(), H.bow(), makeHero({ id: 'h_rogue2', name: '影匕二', weaponType: 'dagger', armorClass: 'leather', behaviorMode: 'flank', stats: { STR: 28, AGI: 40, CON: 22, PER: 32, MAG: 14, CHA: 16 }, skillNames: ['毒刃', '暗影潛行', '鉤索鎖鏈'] })],
      reserves: () => [H.tank(), H.heal()],
    },
    {
      name: '法陣控場隊',
      policy: 'focus_dps', tempo: 'steady',
      starters: () => [H.tank(), H.mage(), makeHero({ id: 'h_mage2', name: '冰雷法', weaponType: 'staff', armorClass: 'robe', behaviorMode: 'snipe', stats: { STR: 14, AGI: 24, CON: 22, PER: 24, MAG: 42, CHA: 26 }, skillNames: ['裂隙奧彈', '冰霜禁錮', '鏡花水月'] }), H.bow(), H.heal()],
      reserves: () => [H.gs(), H.tank2()],
    },
    {
      name: '雙坦雙補持久隊',
      policy: 'focus_fighter', tempo: 'steady',
      starters: () => [H.tank(), H.tank2(), H.gs(), H.heal(), H.heal2()],
      reserves: () => [H.mage(), H.spear()],
    },
  ];
}

function runOneTower(arch, useReserves) {
  const starters = arch.starters();
  const reserves = useReserves ? arch.reserves() : [];
  let swaps = 0;
  let clearedStages = 0;
  let battlesFought = 0;

  for (const st of TOWER_ROUTE) {
    if (st.kind === 'camp') {
      for (const h of [...starters, ...reserves]) {
        h.hp = Math.min(h.derived.max_hp, h.hp + Math.round(h.derived.max_hp * 0.40));
        h.curMp = Math.min(h.derived.max_mp, h.curMp + Math.round(h.derived.max_mp * 0.50));
      }
      continue;
    }

    if (reserves.length > 0) {
      for (let r = 0; r < reserves.length; r++) {
        const res = reserves[r];
        const resPct = res.hp / res.derived.max_hp;
        let worstIdx = -1;
        let worstPct = 0.70;
        for (let s = 0; s < starters.length; s++) {
          const sp = starters[s].hp / starters[s].derived.max_hp;
          if (sp < worstPct && resPct > sp + 0.12) {
            worstPct = sp;
            worstIdx = s;
          }
        }
        if (worstIdx >= 0) {
          const tmp = starters[worstIdx];
          starters[worstIdx] = res;
          reserves[r] = tmp;
          swaps++;
        }
      }
    }

    const map = buildHexMap(mapDb[st.mapId]);
    const allyUnits = starters.map((h, i) => ({
      ...h,
      col: ALLY_SPAWNS[i][0],
      row: ALLY_SPAWNS[i][1],
      coord: offsetToCube(ALLY_SPAWNS[i][0], ALLY_SPAWNS[i][1]),
      facing: 0,
    }));
    const enemyUnits = st.enemies.map(([mid, c, r], idx) => makeEnemy(mid, c, r, idx));
    const battle = new BattleSession(map, [...allyUnits, ...enemyUnits], {
      nodeType: st.kind,
      allySquadPolicy: arch.policy,
      allySquadTempo: arch.tempo,
    });
    let safety = 0;
    while (!battle.winner && safety < 220) {
      battle.stepTurn();
      safety++;
    }
    battlesFought++;

    if (battle.winner !== 'ally') {
      return { cleared: false, clearedStages, swaps, endHpPct: 0, battlesFought };
    }
    clearedStages++;

    for (const h of starters) {
      const bu = battle.getUnit(h.id);
      if (!bu) continue;
      h.hp = bu.alive ? bu.hp : Math.max(1, Math.round(h.derived.max_hp * 0.15));
      h.curMp = bu.curMp;
    }
    for (const rh of reserves) {
      rh.hp = Math.min(rh.derived.max_hp, rh.hp + Math.max(1, Math.round(rh.derived.max_hp * 0.05)));
      rh.curMp = Math.min(rh.derived.max_mp, rh.curMp + Math.max(1, Math.round(rh.derived.max_mp * 0.05)));
    }
  }

  const avgHpPct = starters.reduce((s, h) => s + h.hp / h.derived.max_hp, 0) / starters.length;
  return { cleared: true, clearedStages, swaps, endHpPct: avgHpPct * 100, battlesFought };
}

if (!isMainThread) {
  const archetypes = buildArchetypes();
  const { archIdx, useRes, count } = workerData;
  const arch = archetypes[archIdx];
  let wins = 0, sumStages = 0, sumSwaps = 0, sumHp = 0, totalBattles = 0;
  for (let i = 0; i < count; i++) {
    const r = runOneTower(arch, useRes);
    if (r.cleared) { wins++; sumHp += r.endHpPct; }
    sumStages += r.clearedStages;
    sumSwaps += r.swaps;
    totalBattles += r.battlesFought;
  }
  parentPort.postMessage({ archIdx, useRes, count, wins, sumStages, sumSwaps, sumHp, totalBattles });
} else {
  const args = process.argv.slice(2);
  const RUNS = Number(args.includes('--runs') ? args[args.indexOf('--runs') + 1] : 150);
  const t0 = Date.now();
  const archetypes = buildArchetypes();
  const jobs = [];
  for (let a = 0; a < archetypes.length; a++) {
    for (const useRes of [false, true]) {
      jobs.push({ archIdx: a, useRes, count: RUNS });
    }
  }

  const concurrency = Math.max(2, Math.min(jobs.length, os.cpus().length - 1));
  let nextJob = 0;
  const results = [];

  await new Promise((resolve, reject) => {
    let active = 0;
    const launch = () => {
      while (active < concurrency && nextJob < jobs.length) {
        const job = jobs[nextJob++];
        active++;
        const w = new Worker(__filename, { workerData: job });
        w.on('message', msg => results.push(msg));
        w.on('error', reject);
        w.on('exit', () => {
          active--;
          if (nextJob >= jobs.length && active === 0) resolve();
          else launch();
        });
      }
    };
    launch();
  });

  results.sort((a, b) => a.archIdx - b.archIdx || Number(a.useRes) - Number(b.useRes));
  let grandBattles = 0;
  const lines = [];
  lines.push('================================================================================');
  lines.push(`《界門裂隙》13 階連續爬塔模擬（多核心）：純 5 人 vs 5＋2 後備輪換｜每組 ${RUNS} 趟`);
  lines.push('（路線：初戰4怪 ➔ 中段5怪 ➔ 菁英 ➔ ⛺休息 ➔ 後段5怪 ➔ 二菁英 ➔ ⛺安全帳棚 ➔ 👑狂犬）');
  lines.push('================================================================================');
  lines.push('隊伍流派         | 編制模式      | 全通率% | 均過關數 | 均換人次 | 通關剩餘HP%');
  lines.push('-----------------|---------------|---------|----------|----------|------------');
  for (const r of results) {
    grandBattles += r.totalBattles;
    const label = r.useRes ? '5+2 後備輪換' : '純 5 人出征 ';
    const wr = ((r.wins / r.count) * 100).toFixed(1).padStart(6);
    const avgSt = (r.sumStages / r.count).toFixed(2).padStart(8);
    const avgSw = (r.sumSwaps / r.count).toFixed(2).padStart(8);
    const avgHp = r.wins > 0 ? (r.sumHp / r.wins).toFixed(1).padStart(10) + '%' : '        N/A';
    lines.push(`${archetypes[r.archIdx].name.padEnd(10, '　')} | ${label} | ${wr}% | ${avgSt} | ${avgSw} | ${avgHp}`);
  }
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  lines.push(`\n總模擬：${archetypes.length * 2 * RUNS} 趟完整 13 階爬塔（共 ${grandBattles} 場實戰）｜耗時：${elapsed} 秒`);
  const out = lines.join('\n');
  console.log(out);
  fs.mkdirSync(path.join(ROOT, 'logs'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'logs', 'sim_tower_5plus2.txt'), out, 'utf8');
}
