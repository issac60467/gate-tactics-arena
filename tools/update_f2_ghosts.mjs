/**
 * Gate Tactics Arena — Update Floor 2 NPC Ghost Squads (5 PvE Strong + 5 Mid-Tier PvP = 10 F2 Ghosts)
 * Preserves all 5 F1 ghost squads untouched; merges into web/data/ghosts/npc_ghost_squads.json.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { SKILL_LIBRARY, CORE_KEYSTONES, loadAll90Skills, applySkillBranches } from '../web/js/skills_talents.js';
import {
  PERSONALITIES,
  STAT_KEYS,
  buildBehaviorPresetGambits,
  refreshHeroStats,
  isSkillUsableWithWeapon,
} from '../web/js/formulas.js';
import { WEAPON_SUBTYPES, forgeEquipment, makeStarterEquipment } from '../web/js/forge_engine.js';
import { decodeAndValidateShareCode } from '../web/js/arena_share.js';
import { BattleSession } from '../web/js/combat_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'web', 'data');

const rawSkills = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'skills', 'all_90_skills.json'), 'utf8'));
loadAll90Skills(Array.isArray(rawSkills) ? rawSkills : rawSkills.skills);

const f2MonDb = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'monsters', 'area1_floor2.json'), 'utf8')).monsters;
const mapF2Road = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor2', 'f2_01_intrusion_road.json'), 'utf8'));
const mapF2Duke = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor2', 'f2_02_duke_march.json'), 'utf8'));
const mapF2Bear = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps', 'area1_floor2', 'f2_03_rapid_shallows.json'), 'utf8'));

const PVE_TESTS = [
  { map: mapF2Road, enemies: ['elite_gojo_dog', 'construction_axolotl', 'human_cat_wulala', 'bar_dog', 'blood_chihuahua'] },
  { map: mapF2Road, enemies: ['elite_orange_tiger_dragon', 'construction_axolotl', 'human_cat_wulala', 'glass_cat', 'longtail_dog'] },
  { map: mapF2Duke, enemies: ['boss_pig_duke', 'construction_axolotl', 'human_cat_wulala', 'bar_dog', 'longtail_dog'] },
  { map: mapF2Bear, enemies: ['boss_wave_bear', 'blood_chihuahua', 'longtail_dog', 'glass_cat', 'human_cat_wulala'] },
];

const ARCHETYPES = [
  { name: '重坦', wt: 'shield_sword', ac: 'plate', bm: 'hold_line', w: { STR: 20, AGI: 12, CON: 42, PER: 14, MAG: 12, CHA: 25 } },
  { name: '戰刃', wt: 'greatsword', ac: 'plate', bm: 'vanguard', w: { STR: 42, AGI: 24, CON: 28, PER: 14, MAG: 12, CHA: 12 } },
  { name: '長柄', wt: 'polearm', ac: 'plate', bm: 'vanguard', w: { STR: 34, AGI: 18, CON: 34, PER: 22, MAG: 12, CHA: 14 } },
  { name: '刺客', wt: 'dagger', ac: 'leather', bm: 'flank', w: { STR: 20, AGI: 42, CON: 18, PER: 34, MAG: 12, CHA: 12 } },
  { name: '射手', wt: 'bow', ac: 'leather', bm: 'snipe', w: { STR: 20, AGI: 28, CON: 16, PER: 42, MAG: 12, CHA: 14 } },
  { name: '砲法', wt: 'staff', ac: 'robe', bm: 'snipe', w: { STR: 12, AGI: 18, CON: 18, PER: 24, MAG: 44, CHA: 20 } },
  { name: '聖補', wt: 'staff', ac: 'robe', bm: 'support', w: { STR: 12, AGI: 16, CON: 28, PER: 16, MAG: 24, CHA: 44 } },
  { name: '魔劍', wt: 'greatsword', ac: 'leather', bm: 'flank', w: { STR: 34, AGI: 24, CON: 22, PER: 14, MAG: 34, CHA: 12 } },
  { name: '法坦', wt: 'staff', ac: 'plate', bm: 'disrupt', w: { STR: 14, AGI: 14, CON: 38, PER: 16, MAG: 38, CHA: 18 } },
];

const PVE_TEMPLATES = [
  {
    id: 'npc_ghost_f2_pve_bastion',
    niche: '重裝陣',
    archetype: '【PvE】鋼鐵壁壘開荒團',
    doctrine: 'cooperate',
    policy: 'protect_core',
    tempo: 'steady',
    roles: ['重坦', '長柄', '聖補', '砲法', '射手'],
    intro_hint: '營火旁整齊排開重盾與長槍，後方聖光牧師正為隊友檢修護甲——這是一支專門用來穩推第 2 層層主的標準開荒鐵三角。',
  },
  {
    id: 'npc_ghost_f2_pve_frenzy',
    niche: '近戰突進',
    archetype: '【PvE】狂戰破陣突擊隊',
    doctrine: 'cooperate',
    policy: 'focus_dps',
    tempo: 'blitz',
    roles: ['戰刃', '戰刃', '重坦', '聖補', '法坦'],
    intro_hint: '兩名戰刃狂戰士正在磨刀，身上還留著剛從橘虎龍巢穴殺出的焦痕，配合重坦與聖補續戰，專擅正面撕裂敵陣。',
  },
  {
    id: 'npc_ghost_f2_pve_arcane',
    niche: '法砲陣',
    archetype: '【PvE】星界法陣遠征團',
    doctrine: 'cooperate',
    policy: 'aoe_pressure',
    tempo: 'steady',
    roles: ['法坦', '砲法', '砲法', '重坦', '聖補'],
    intro_hint: '數道魔導符文在營地邊緣若隱若現，雙砲法搭配晶岩法坦與重盾守門，是第 2 層最常見的穩定清怪遠征陣容。',
  },
  {
    id: 'npc_ghost_f2_pve_stalker',
    niche: '雙匕刺客',
    archetype: '【PvE】密林暗影獵殺組',
    doctrine: 'betray',
    policy: 'focus_dps',
    tempo: 'blitz',
    roles: ['刺客', '刺客', '重坦', '聖補', '砲法'],
    intro_hint: '兩名身披輕甲的雙匕刺客低調坐在陰影裡擦拭短刃，重坦與聖補則警惕地盯著營火入口——眼神不太友善。',
  },
  {
    id: 'npc_ghost_f2_pve_sniper',
    niche: '弓手高台',
    archetype: '【PvE】強弓斥候狩獵團',
    doctrine: 'cooperate',
    policy: 'focus_dps',
    tempo: 'steady',
    roles: ['射手', '射手', '重坦', '長柄', '聖補'],
    intro_hint: '兩把張力驚人的戰弓靠在樹幹旁，搭配重坦與長柄卡位保排，顯然是專為狙殺第 2 層法系菁英組建的狩獵小隊。',
  },
];

const pick = arr => arr[Math.floor(Math.random() * arr.length)];

function scaleStats(weights, targetSum) {
  const sum = Object.values(weights).reduce((a, b) => a + b, 0);
  const out = {};
  let total = 0;
  for (const k of STAT_KEYS) {
    out[k] = Math.max(10, Math.min(100, Math.round((weights[k] / sum) * targetSum)));
    total += out[k];
  }
  while (total > targetSum) {
    const hi = STAT_KEYS.reduce((a, b) => (out[a] > out[b] ? a : b));
    out[hi]--; total--;
  }
  return out;
}

function buildF2Member(roleName) {
  const arch = ARCHETYPES.find(a => a.name === roleName) || ARCHETYPES[0];
  const targetSum = 172 + Math.floor(Math.random() * 8); // 172..179
  const stats = scaleStats(arch.w, targetSum);
  const subs = WEAPON_SUBTYPES[arch.wt] || [];
  const subId = subs.length ? pick(subs).id : null;
  const usable = SKILL_LIBRARY.filter(s => isSkillUsableWithWeapon(s, arch.wt));
  const skillIds = [];
  if (arch.wt === 'dagger' && usable.some(s => s.id === 'sk_410_1')) skillIds.push('sk_410_1');
  let guard = 0;
  while (skillIds.length < 3 && usable.length > 0 && guard++ < 40) {
    const s = pick(usable);
    if (!skillIds.includes(s.id)) skillIds.push(s.id);
  }
  const skillBranches = {};
  for (const sid of skillIds) {
    if (sid === 'sk_410_1') { skillBranches[sid] = ['sk_410_1_b2']; continue; }
    const skObj = SKILL_LIBRARY.find(s => s.id === sid);
    const brs = skObj?.branches || [];
    if (!brs.length) continue;
    const morphs = brs.filter(b => b.kind === '質變');
    const enhs = brs.filter(b => b.kind !== '質變');
    if (morphs.length && Math.random() < 0.5) skillBranches[sid] = [pick(morphs).id];
    else if (enhs.length) skillBranches[sid] = [...enhs].sort(() => Math.random() - 0.5).slice(0, Math.min(2, enhs.length)).map(b => b.id);
  }
  const eligKs = CORE_KEYSTONES.filter(ks =>
    (ks.reqMin && (stats[ks.stats[0]] || 0) >= ks.reqMin) ||
    (ks.reqSum && ks.stats.reduce((a, k) => a + (stats[k] || 0), 0) >= ks.reqSum)
  );
  const keystones = eligKs.length ? [pick(eligKs).id] : [];
  const pers = [pick(PERSONALITIES).name];
  if (Math.random() < 0.4) {
    const p2 = pick(PERSONALITIES).name;
    if (p2 !== pers[0]) pers.push(p2);
  }
  return {
    name: '陌生冒險家',
    roleHint: roleName,
    weaponType: arch.wt,
    subtypeId: subId,
    armorClass: arch.ac,
    behaviorMode: arch.bm,
    idleAction: (arch.wt === 'shield_sword' || arch.wt === 'polearm') ? 'guard' : 'basic_attack',
    stats,
    personalities: pers,
    keystones,
    skillIds,
    skillNames: skillIds.map(id => SKILL_LIBRARY.find(s => s.id === id)?.name || id),
    skillBranches,
  };
}

function evalPveSquad(sq) {
  let wins = 0, hpRatioSum = 0;
  for (const test of PVE_TESTS) {
    const aCoords = [[3, 4], [3, 8], [2, 2], [2, 6], [2, 10]];
    const allies = sq.members.map((m, i) => {
      const eq = makeStarterEquipment(m.weaponType, m.armorClass);
      eq.weapon = forgeEquipment({ slot: 'weapon', tier: 2, weaponType: m.weaponType, subtypeId: m.subtypeId });
      eq.armor = forgeEquipment({ slot: 'armor', tier: 2, armorClass: m.armorClass });
      eq.helmet = forgeEquipment({ slot: 'helmet', tier: 2, armorClass: m.armorClass });
      eq.boots = forgeEquipment({ slot: 'boots', tier: 2, armorClass: m.armorClass });
      eq.accessory = forgeEquipment({ slot: 'accessory', tier: 2 });
      const skills = m.skillIds.map(sid => {
        const b = SKILL_LIBRARY.find(s => s.id === sid);
        return b ? applySkillBranches(b, m.skillBranches?.[sid] || []) : null;
      }).filter(Boolean);
      const h = {
        id: `a_${i}`, name: m.roleHint, faction: 'ally', weaponType: m.weaponType, armorClass: m.armorClass,
        baseStats: { ...m.stats }, equipment: eq,
        personalities: (m.personalities || []).map(n => PERSONALITIES.find(p => p.name === n)).filter(Boolean),
        keystones: [...(m.keystones || [])], skillBranches: m.skillBranches || {},
        behaviorMode: m.behaviorMode, idleAction: m.idleAction, skills,
        gambits: buildBehaviorPresetGambits(skills, m.behaviorMode),
      };
      refreshHeroStats(h, false);
      const [col, row] = aCoords[i];
      return { ...h, col, row, coord: offsetToCube(col, row), facing: 0, hp: h.derived.max_hp, maxHp: h.derived.max_hp, curMp: h.derived.max_mp, maxMp: h.derived.max_mp };
    });
    const eCoords = [[10, 4], [10, 8], [11, 3], [11, 6], [11, 9]];
    const enemies = test.enemies.map((mid, i) => {
      const raw = f2MonDb.find(x => x.id === mid) || f2MonDb[0];
      const skills = (raw.skills || []).map(s => (typeof s === 'string' ? SKILL_LIBRARY.find(x => x.id === s) : s)).filter(Boolean);
      const m = {
        ...raw, id: `e_${i}`, faction: 'enemy', baseStats: { ...(raw.stats || raw.baseStats) },
        equipment: {}, personalities: [], keystones: [], skills,
        gambits: buildBehaviorPresetGambits(skills, raw.behaviorMode || 'vanguard'),
      };
      refreshHeroStats(m, false);
      const [col, row] = eCoords[i];
      return { ...m, col, row, coord: offsetToCube(col, row), facing: 3, hp: raw.maxHp || m.derived.max_hp, maxHp: raw.maxHp || m.derived.max_hp, curMp: m.derived.max_mp, maxMp: m.derived.max_mp };
    });
    const session = new BattleSession(buildHexMap(test.map), [...allies, ...enemies], {
      floor: 2, stageLabel: 'pve_eval', nodeType: 'elite',
      allySquadPolicy: sq.squadPolicy, allySquadTempo: sq.squadTempo,
    });
    let steps = 0;
    while (!session.winner && steps++ < 320 && session.cycleNum <= 20) session.stepTurn();
    if (session.winner === 'ally') {
      wins++;
      const aUnits = session.units.filter(u => u.faction === 'ally' && !u.isSummon);
      hpRatioSum += aUnits.reduce((s, u) => s + (u.alive ? u.hp : 0), 0) / Math.max(1, aUnits.reduce((s, u) => s + u.maxHp, 0));
    }
  }
  return wins * 1.0 + (hpRatioSum / PVE_TESTS.length) * 0.5;
}

if (!isMainThread) {
  const { candidates } = workerData;
  parentPort.postMessage(candidates.map(c => ({ idx: c.idx, score: evalPveSquad(c.sq) })));
} else {
  const t0 = Date.now();
  const candidates = [];
  PVE_TEMPLATES.forEach((tpl, tIdx) => {
    for (let k = 0; k < 5; k++) {
      candidates.push({
        tIdx,
        idx: candidates.length,
        sq: {
          id: tpl.id,
          floor: 2,
          gearTier: 2,
          archetype: tpl.archetype,
          doctrine: tpl.doctrine,
          squadPolicy: tpl.policy,
          squadTempo: tpl.tempo,
          intro_hint: tpl.intro_hint,
          members: tpl.roles.map(r => buildF2Member(r)),
        },
      });
    }
  });

  const workers = Math.min(4, Math.max(2, os.cpus().length - 1));
  const chunks = Array.from({ length: workers }, () => []);
  candidates.forEach((c, i) => chunks[i % workers].push(c));
  const scores = (await Promise.all(chunks.filter(c => c.length).map(chunk => new Promise((resolve, reject) => {
    const w = new Worker(__filename, { workerData: { candidates: chunk } });
    w.on('message', resolve);
    w.on('error', reject);
  })))).flat();
  const scoreMap = new Map(scores.map(s => [s.idx, s.score]));

  const bestPve5 = PVE_TEMPLATES.map((tpl, tIdx) => {
    const group = candidates.filter(c => c.tIdx === tIdx).sort((a, b) => scoreMap.get(b.idx) - scoreMap.get(a.idx));
    console.log(`[PvE] ${tpl.archetype} | bestScore=${scoreMap.get(group[0].idx).toFixed(2)}/4.50`);
    return group[0].sq;
  });

  // Pick 5 Mid-Tier PvP squads (1 per archetype, avoiding #1 extreme monster) from current golden arena_top16_f2.json
  const arenaData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'arena', 'arena_top16_f2.json'), 'utf8'));
  const allRounders = (arenaData.squads || []).filter(s => !s.is_specialist);
  const pvpMeta = [
    { niche: '重裝陣', id: 'npc_ghost_f2_pvp_iron', title: '【PvP】鐵壁競技中堅團', doctrine: 'cooperate', hint: '這支重裝小隊的站位與護盾銜接極為熟練，一看就是在公會競技場歷練過的中堅勁旅。' },
    { niche: '法砲陣', id: 'npc_ghost_f2_pvp_arcane', title: '【PvP】魔導競技砲火團', doctrine: 'betray', hint: '幾名法袍施法者在營火邊低聲商議著集火順序，顯然習慣了針對冒險者小隊的實戰節奏。' },
    { niche: '雙匕刺客', id: 'npc_ghost_f2_pvp_shadow', title: '【PvP】危急影舞暗殺組', doctrine: 'betray', hint: '兩名刺客腰間掛著雙匕與替身符咒，目光正不動聲色地丈量著你隊伍後排的距離。' },
    { niche: '近戰突進', id: 'npc_ghost_f2_pvp_blade', title: '【PvP】狂熱戰刃突襲團', doctrine: 'betray', hint: '戰刃與魔劍在火光下泛著寒芒，這支進攻節奏極快的競技小隊隨時準備搶先發難。' },
    { niche: '弓手高台', id: 'npc_ghost_f2_pvp_bow', title: '【PvP】洞察強弓狙擊團', doctrine: 'cooperate', hint: '兩名神色冷靜的射手正居高臨下觀察營地視野，任何魯莽起手恐怕都會被他們一眼看穿。' },
  ];
  const midPvp5 = pvpMeta.map(meta => {
    const group = allRounders.filter(s => s.archetype === meta.niche);
    // Prefer mid-tier (2nd ranked in niche if >= 2, else 1st) so it's competitive but fair for tower runs
    const picked = group.length >= 2 ? group[Math.min(1, group.length - 1)] : (group[0] || allRounders[Math.floor(allRounders.length / 2)]);
    const dec = decodeAndValidateShareCode(picked.share_code);
    console.log(`[PvP Mid] ${meta.title} <- ${picked.id} (${picked.composition || picked.roles?.join('/')}, rate=${picked.score_rate}%)`);
    return {
      id: meta.id,
      floor: 2,
      gearTier: 2,
      archetype: meta.title,
      doctrine: meta.doctrine,
      squadPolicy: dec.squadPolicy || 'balanced',
      squadTempo: dec.squadTempo || 'steady',
      intro_hint: meta.hint,
      members: dec.members.map(m => ({
        name: '陌生冒險家',
        roleHint: m.role || m.name,
        weaponType: m.weaponType,
        subtypeId: m.subtypeId || null,
        armorClass: m.armorClass,
        behaviorMode: m.behaviorMode || 'vanguard',
        idleAction: (m.weaponType === 'shield_sword' || m.weaponType === 'polearm') ? 'guard' : 'basic_attack',
        stats: { ...m.stats },
        personalities: [...(m.personalities || [])],
        keystones: [...(m.keystones || [])],
        skillIds: [...(m.skillIds || [])],
        skillNames: (m.skillIds || []).map(sid => SKILL_LIBRARY.find(s => s.id === sid)?.name || sid),
        skillBranches: m.skillBranches ? { ...m.skillBranches } : {},
      })),
    };
  });

  // Preserve original 5 F1 ghosts untouched (explicitly tag floor: 1)
  const ghostPath = path.join(DATA_DIR, 'ghosts', 'npc_ghost_squads.json');
  const oldGhost = JSON.parse(fs.readFileSync(ghostPath, 'utf8'));
  const f1Ghosts = (oldGhost.squads || []).filter(s => (s.floor || s.gearTier || 1) === 1).map(s => ({ ...s, floor: 1, gearTier: 1 }));

  const outJson = {
    version: 'v0.9.13',
    generatedAt: new Date().toISOString(),
    squads: [...f1Ghosts, ...bestPve5, ...midPvp5],
  };
  fs.writeFileSync(ghostPath, JSON.stringify(outJson, null, 2), 'utf8');
  console.log(`F2_GHOSTS_UPDATED | f1=${f1Ghosts.length} | f2_pve=${bestPve5.length} | f2_pvp=${midPvp5.length} | total=${outJson.squads.length} | elapsed=${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
