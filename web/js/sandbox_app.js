/**
 * Gate Tactics Arena — Standalone LOL-Style Local Practice Tool (sandbox_app.js)
 * 100% reuses real BattleSession, VfxManager, skill_vfx_map, formulas & skills_talents.
 */
import { BattleSession } from './combat_engine.js';
import { VfxManager } from './vfx_engine.js';
import { HEX_DIRS, buildHexMap, coordKey, hexDirectionIndex, hexDistance, offsetToCube } from './hex_engine.js';
import { computeCombatStats } from './formulas.js';
import { CORE_KEYSTONES, applySkillBranches } from './skills_talents.js';
import { generateHumanAppearance, renderPaperDollDataUrl } from './paperdoll.js';
import { makeStarterEquipment } from './forge_engine.js';

const HEX_R = 28;
const SQRT3 = Math.sqrt(3);
const canvas = document.getElementById('sandboxCanvas');
const ctx = canvas.getContext('2d');
const vfx = new VfxManager();

const TERRAIN_COLORS = {
  plain: '#4c6d40',
  bush: '#2e5230',
  hill: '#8c7450',
  fragile: '#b38646',
  basin: '#3d6373',
  canyon: '#2a1f33',
  wall: '#3d332a',
};

let allSkills = [];
let currentMap = null;
let battle = null;
let mode = 'cast'; // 'cast' | 'spawn' | 'teleport'
let speedMult = 1;
let selectedSkillId = 'sk_401_1';
let selectedBranches = {}; // skillId -> string[]
let selectedKeystones = new Set();
let hoverHex = null;
let dummySeq = 1;
let popups = [];
let castHistory = [];
let liveSyncTimer = null;
let pendingBarActions = []; // { unitId, label, color, elapsed, duration, onComplete }
let enemyAutoDrill = false;
let enemyAutoTimer = null;
const visPos = new Map(); // unitId -> { x, y }
const spriteCache = new Map();

function preloadSprite(url) {
  if (!url || spriteCache.has(url)) return;
  const img = new Image();
  img.src = url;
  spriteCache.set(url, img);
}

function getGridOrigin() {
  const cols = currentMap?.cols || 15;
  const rows = currentMap?.rows || 13;
  const w = cols * SQRT3 * HEX_R + HEX_R;
  const h = rows * 1.5 * HEX_R + HEX_R;
  return {
    ox: Math.round((canvas.width - w) / 2 + HEX_R),
    oy: Math.round((canvas.height - h) / 2 + HEX_R),
  };
}

function hexToPixel(col, row, height = 0) {
  const { ox, oy } = getGridOrigin();
  const x = ox + col * SQRT3 * HEX_R + (row % 2 === 1 ? (SQRT3 * HEX_R) / 2 : 0);
  const y = oy + row * 1.5 * HEX_R - height * 8;
  return { x, y };
}

function pixelToHex(px, py) {
  if (!currentMap) return null;
  let best = null;
  let bestD = HEX_R * 0.98;
  for (const t of currentMap.tiles.values()) {
    const p = hexToPixel(t.col, t.row, t.height || 0);
    const d = Math.hypot(px - p.x, py - p.y);
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

function readHeroStatsInput() {
  const keys = ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA'];
  const st = {};
  for (const k of keys) {
    const el = document.getElementById(`st${k}`);
    st[k] = Math.max(10, Math.min(150, Number(el?.value || 100)));
  }
  return st;
}

function getHeroUnit() {
  return battle?.units.find(u => u.id === 'sandbox_hero');
}

function rebuildHeroDerived(resetHpMp = false) {
  const hero = getHeroUnit();
  if (!hero) return;
  const st = readHeroStatsInput();
  const wt = document.getElementById('weaponSelect').value;
  const ac = document.getElementById('armorSelect').value;
  const eq = makeStarterEquipment(wt, ac);
  const derived = computeCombatStats(st, eq);
  hero.baseStats = { ...st };
  hero.effectiveStats = derived.effectiveStats || { ...st };
  hero.derived = derived;
  hero.weaponType = wt;
  hero.armorClass = ac;
  hero.equipment = eq;
  hero.keystones = [...selectedKeystones];
  hero.maxHp = derived.max_hp;
  hero.maxMp = derived.max_mp;
  if (resetHpMp || hero.hp > hero.maxHp) hero.hp = hero.maxHp;
  if (resetHpMp || hero.curMp > hero.maxMp) hero.curMp = hero.maxMp;
  const app = generateHumanAppearance(st);
  app.weaponType = wt;
  app.armorType = ac;
  hero.sprite = renderPaperDollDataUrl(app, eq);
  preloadSprite(hero.sprite);
  renderRightPanels();
}

function createDummyUnit(preset, col, row) {
  const id = `dummy_${dummySeq++}`;
  const isAlly = preset === 'ally_dummy';
  const cfg = {
    standard: { name: '標準木樁', hp: 2000, stats: { STR: 20, AGI: 20, CON: 40, PER: 20, MAG: 20, CHA: 20 }, physDef: 55, magDef: 55, dodge: 0, ks: [] },
    tank: { name: '重甲鐵人', hp: 2400, stats: { STR: 30, AGI: 15, CON: 80, PER: 20, MAG: 20, CHA: 20 }, physDef: 130, magDef: 65, dodge: 0, ks: ['ks_con'] },
    mage: { name: '布甲法偶', hp: 1800, stats: { STR: 15, AGI: 20, CON: 25, PER: 25, MAG: 75, CHA: 30 }, physDef: 30, magDef: 125, dodge: 5, ks: [] },
    assassin: { name: '高閃刺客', hp: 1600, stats: { STR: 30, AGI: 85, CON: 25, PER: 55, MAG: 15, CHA: 15 }, physDef: 45, magDef: 45, dodge: 42, ks: [] },
    caster: { name: '詠唱靶機', hp: 2000, stats: { STR: 15, AGI: 20, CON: 35, PER: 30, MAG: 65, CHA: 20 }, physDef: 45, magDef: 75, dodge: 0, ks: [], casting: true },
    ally_dummy: { name: '友軍木樁', hp: 1600, stats: { STR: 25, AGI: 25, CON: 45, PER: 25, MAG: 25, CHA: 25 }, physDef: 60, magDef: 60, dodge: 0, ks: [] },
  }[preset] || { name: '標準木樁', hp: 2000, stats: { STR: 20, AGI: 20, CON: 40, PER: 20, MAG: 20, CHA: 20 }, physDef: 55, magDef: 55, dodge: 0, ks: [] };

  const derived = computeCombatStats(cfg.stats);
  derived.max_hp = cfg.hp;
  derived.phys_def = cfg.physDef;
  derived.mag_def = cfg.magDef;
  derived.dodge_pct = cfg.dodge;
  derived.block_pct = preset === 'tank' ? 25 : 0;

  const u = {
    id,
    name: `${cfg.name}#${dummySeq - 1}`,
    faction: isAlly ? 'ally' : 'enemy',
    col,
    row,
    coord: offsetToCube(col, row),
    facing: isAlly ? 0 : 3,
    alive: true,
    hp: isAlly ? Math.round(cfg.hp * 0.4) : cfg.hp,
    maxHp: cfg.hp,
    curMp: derived.max_mp,
    maxMp: derived.max_mp,
    ap: 6,
    ctb: 500,
    shield: 0,
    cds: {},
    baseStats: { ...cfg.stats },
    effectiveStats: { ...cfg.stats },
    derived,
    skills: [],
    skillBranches: {},
    keystones: cfg.ks,
    personalities: [],
    equipment: {},
    dummyPassive: true,
    casting: cfg.casting ? { skill: { name: '測試詠唱術', kind: 'offensive_spell' }, traveled: 100 } : null,
    stats: { dmgDealt: 0, dmgTaken: 0, healDone: 0, shieldDone: 0, kills: 0, skillsUsed: {} },
    sprite: isAlly
      ? 'assets/monsters/enemies/base/mon_axolotl.png'
      : 'assets/monsters/enemies/base/mon_boar.png',
  };
  preloadSprite(u.sprite);
  return u;
}

async function loadMapAndInit(mapId) {
  const path = mapId.includes('/') ? `data/maps/${mapId}.json` : `data/maps/${mapId}.json`;
  const res = await fetch(path);
  const mapJson = await res.json();
  currentMap = buildHexMap(mapJson);

  const st = readHeroStatsInput();
  const wt = document.getElementById('weaponSelect').value;
  const ac = document.getElementById('armorSelect').value;
  const eq = makeStarterEquipment(wt, ac);
  const derived = computeCombatStats(st, eq);
  const app = generateHumanAppearance(st);
  app.weaponType = wt;
  app.armorType = ac;

  const heroCfg = {
    id: 'sandbox_hero',
    name: '測試員',
    faction: 'ally',
    col: 5,
    row: 6,
    coord: offsetToCube(5, 6),
    facing: 0,
    weaponType: wt,
    armorClass: ac,
    baseStats: st,
    effectiveStats: derived.effectiveStats || st,
    derived,
    equipment: eq,
    hp: derived.max_hp,
    maxHp: derived.max_hp,
    curMp: derived.max_mp,
    maxMp: derived.max_mp,
    skills: allSkills.slice(0, 5),
    skillBranches: {},
    keystones: [...selectedKeystones],
    personalities: [],
    sprite: renderPaperDollDataUrl(app, eq),
  };
  preloadSprite(heroCfg.sprite);

  const initDummies = [
    createDummyUnit('ally_dummy', 4, 7),
    createDummyUnit('standard', 7, 6),
    createDummyUnit('tank', 8, 5),
    createDummyUnit('mage', 8, 7),
  ];

  vfx.clear();
  popups = [];
  pendingBarActions = [];
  visPos.clear();
  battle = new BattleSession(currentMap, [heroCfg, ...initDummies], { seed: 7777, floor: 2 });
  const h = getHeroUnit();
  if (h) {
    h.col = 5;
    h.row = 6;
    h.coord = offsetToCube(5, 6);
    h.ap = 100;
    h.maxAp = 100;
  }
  battle.log('🧪 獨立練習場已就緒！左鍵對棋盤／假人施放選中技能，右鍵隨時傳送測試員。');
  renderRightPanels();
}

function getActiveSkillWithBranches() {
  const base = allSkills.find(s => s.id === selectedSkillId) || allSkills[0];
  if (!base) return null;
  const brs = selectedBranches[base.id] || [];
  const applied = applySkillBranches(base, brs);
  const hero = getHeroUnit();
  if (hero?.weaponType === 'polearm' && applied.category === '武器戰技' && applied.range === 1) {
    applied.range = 2;
  }
  return { base, applied, brs };
}

const visHp = new Map();
const aerialJumps = new Map();
const pendingPosHolds = new Map(); // unitId -> { x, y, delay } (wait for VFX latch/impact before lerping move/knockback!)
let pendingHpSyncs = [];

function drainAnimQueue() {
  if (!battle || !battle.animQueue) return;
  let impactDelay = 0;
  while (battle.animQueue.length > 0) {
    const ev = battle.animQueue.shift();
    if (ev.type === 'vfx') {
      const fc = ev.fromCol ?? ev.x1 ?? 0;
      const fr = ev.fromRow ?? ev.y1 ?? 0;
      const tc = ev.toCol ?? ev.x2 ?? fc;
      const tr = ev.toRow ?? ev.y2 ?? fr;
      const ft = currentMap.tiles.get(coordKey(offsetToCube(fc, fr)));
      const tt = currentMap.tiles.get(coordKey(offsetToCube(tc, tr)));
      const p1 = hexToPixel(fc, fr, ft ? ft.height : 0);
      const p2 = hexToPixel(tc, tr, tt ? tt.height : 0);
      if (ev.fromYOffset) p1.y += ev.fromYOffset;
      vfx.spawn({
        shape: ev.shape,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        color: ev.color,
        color2: ev.color2,
        size: ev.size,
        duration: ev.duration,
        subShape: ev.subShape,
        subSize: ev.subSize,
        count: ev.count,
        delay: ev.delay,
      });
      impactDelay = Math.max(impactDelay, Math.max(8, Math.round((ev.duration || 16) * 0.55)));
    } else if (ev.type === 'popup') {
      const tt = currentMap.tiles.get(coordKey(offsetToCube(ev.col, ev.row)));
      const p = hexToPixel(ev.col, ev.row, tt ? tt.height : 0);
      popups.push({ x: p.x, y: p.y - 24, text: ev.text, color: ev.color || '#ffe58f', ttl: 42, maxTtl: 42, delay: impactDelay });
    } else if (ev.type === 'aerial_jump') {
      const ft = currentMap.tiles.get(coordKey(offsetToCube(ev.fromCol, ev.fromRow)));
      const tt = currentMap.tiles.get(coordKey(offsetToCube(ev.toCol, ev.toRow)));
      const p1 = hexToPixel(ev.fromCol, ev.fromRow, ft ? ft.height : 0);
      const p2 = hexToPixel(ev.toCol, ev.toRow, tt ? tt.height : 0);
      aerialJumps.set(ev.unitId, { p1, p2, elapsed: 0, duration: ev.duration || 54 });
    } else if (ev.type === 'move' || ev.type === 'knockback') {
      if (impactDelay > 0 && ev.unitId != null && ev.fromCol != null && ev.fromRow != null) {
        const ft = currentMap.tiles.get(coordKey(offsetToCube(ev.fromCol, ev.fromRow)));
        const p1 = hexToPixel(ev.fromCol, ev.fromRow, ft ? ft.height : 0);
        if (!pendingPosHolds.has(ev.unitId)) {
          pendingPosHolds.set(ev.unitId, { x: p1.x, y: p1.y, delay: impactDelay });
        }
      }
    } else if (ev.type === 'hp_sync') {
      pendingHpSyncs.push({ unitId: ev.unitId, hp: ev.hp, delay: impactDelay });
    }
  }
}

const SELF_CAST_IDS = new Set([
  'sk_402_1', 'sk_402_4', 'sk_403_4', 'sk_404_1', 'sk_404_4',
  'sk_405_2', 'sk_405_3', 'sk_405_4', 'sk_407_3',
  'sk_410_1', 'sk_412_3', 'sk_414_2', 'sk_414_3',
  'sk_416_4', 'sk_417_2', 'sk_419_2', 'sk_419_3',
]);
const HEAL_UTILITY_IDS = new Set([
  'sk_406_1', 'sk_406_2', 'sk_406_3', 'sk_406_4', 'sk_406_5',
  'sk_409_1', 'sk_409_2', 'sk_409_3', 'sk_409_4', 'sk_414_4',
  'sk_415_2', 'sk_420_4',
]);

const ROUTE_LABELS = {
  '401': '401 純力 (STR)',
  '402': '402 純體 (CON)',
  '403': '403 純敏 (AGI)',
  '404': '404 純感 (PER)',
  '405': '405 純魔 (MAG)',
  '406': '406 純魅 (CHA)',
  '407': '407 力感 (STR+PER)',
  '408': '408 體魔 (CON+MAG)',
  '409': '409 體魅 (CON+CHA)',
  '410': '410 敏感 (AGI+PER)',
  '411': '411 敏魔 (AGI+MAG)',
  '412': '412 敏魅 (AGI+CHA)',
  '413': '413 感魔 (PER+MAG)',
  '414': '414 感魅 (PER+CHA)',
  '415': '415 魔魅 (MAG+CHA)',
  '416': '416 體敏 (CON+AGI)',
  '417': '417 力體 (STR+CON)',
  '418': '418 力敏 (STR+AGI)',
  '419': '419 力魔 (STR+MAG)',
  '420': '420 力魅 (STR+CHA)',
  '421': '421 體感 (CON+PER)',
};
const openRoutes = new Set(['401']);

const DASH_SKILL_IDS = new Set([
  'sk_402_3', 'sk_402_5', 'sk_416_3', 'sk_417_1', 'sk_417_4',
]);

function skillNeedsCastBar(base, applied, brs) {
  if ((applied.cast_ctb || 0) > 0 || (applied.charge_ctb || 0) > 0 || (applied.casting_track || 0) > 0) return true;
  if (['sk_405_5', 'sk_408_2', 'sk_413_3', 'sk_413_4', 'sk_419_4'].includes(base.id)) return true;
  const selBrObjs = (base.branches || []).filter(b => brs.includes(b.id));
  return selBrObjs.some(b => /蓄力|詠唱/.test(b.desc || ''));
}

function executeSandboxSkillNow(tile, pack) {
  const hero = getHeroUnit();
  if (!hero || !pack || !tile) return;
  const { base, applied, brs } = pack;
  const execSkill = DASH_SKILL_IDS.has(applied.id) ? { ...applied, dash_to_target: true } : applied;

  // Practice Tool: keep real AP pool (max 100) so AP-recovery branches (e.g. 以戰養戰) are clearly observable!
  if (hero.ap < (execSkill.ap || 0)) hero.ap = Math.max(hero.ap, execSkill.ap || 0);
  hero.curMp = hero.maxMp;
  hero.cds = {};
  hero.didFreeBasicThisTurn = false;
  hero.skillBranches = { ...(hero.skillBranches || {}), [execSkill.id]: [...brs] };

  const apBefore = hero.ap;
  const beforeSnap = new Map(battle.units.filter(u => u.alive).map(u => [u.id, { hp: u.hp, shield: u.shield || 0, col: u.col, row: u.row, ctb: u.ctb || 0 }]));
  const unitOnTile = battle.units.find(u => u.alive && u.col === tile.col && u.row === tile.row);

  if (execSkill.id === 'sk_402_4') {
    const aimSkill = { ...execSkill, _aimCoord: { ...tile.coord } };
    if (aimSkill.shieldWallLeap) {
      const tgtAlly = (unitOnTile && unitOnTile.faction === 'ally' && unitOnTile.id !== hero.id) ? unitOnTile : null;
      battle.castHeal(hero, tgtAlly || hero, aimSkill);
    } else {
      battle.castSelfBuff(hero, aimSkill);
    }
  } else if (execSkill.id === 'sk_405_3') {
    battle.castSelfBuff(hero, { ...execSkill, _aimCoord: { ...tile.coord } });
  } else if (execSkill.self_only || SELF_CAST_IDS.has(execSkill.id)) {
    battle.castSelfBuff(hero, execSkill);
  } else if (execSkill.id === 'sk_406_1' && execSkill.holyJudgment && unitOnTile && unitOnTile.faction === 'enemy') {
    battle.executeAttack(hero, unitOnTile, { ...execSkill, kind: 'offensive_spell' }, false);
  } else if (HEAL_UTILITY_IDS.has(execSkill.id) || execSkill.grant_ap || execSkill.soul_link || (execSkill.kind === 'utility_spell' && (execSkill.heal_base_mult || execSkill.heal_max_hp_pct || execSkill.shield_max_hp_pct || execSkill.pull_ctb || execSkill.purify))) {
    const tgtAlly = (unitOnTile && unitOnTile.faction === 'ally') ? unitOnTile : hero;
    battle.castHeal(hero, tgtAlly, execSkill);
  } else {
    let tgtEnemy = (unitOnTile && unitOnTile.faction === 'enemy') ? unitOnTile : null;
    if (!tgtEnemy) {
      const near = (execSkill.ground_target_aoe || execSkill.id === 'sk_405_4')
        ? null
        : battle.units
          .filter(u => u.alive && u.faction === 'enemy')
          .sort((a, b) => hexDistance(tile.coord, a.coord) - hexDistance(tile.coord, b.coord))[0];
      if (near && hexDistance(tile.coord, near.coord) <= Math.max(1, execSkill.aoe_radius || 0)) {
        tgtEnemy = near;
      } else {
        tgtEnemy = {
          id: '__ground_anchor__',
          name: `(${tile.col},${tile.row})`,
          faction: 'enemy',
          alive: true,
          col: tile.col,
          row: tile.row,
          coord: { ...tile.coord },
          facing: 3,
          hp: 1,
          maxHp: 1,
          shield: 0,
          baseStats: { STR: 10, AGI: 10, CON: 10, PER: 10, MAG: 10, CHA: 10 },
          effectiveStats: { STR: 10, AGI: 10, CON: 10, PER: 10, MAG: 10, CHA: 10 },
          derived: { phys_def: 0, mag_def: 0, dodge_pct: 0, block_pct: 0, toughness_pct: 0 },
          keystones: [],
          personalities: [],
          equipment: {},
          stats: { dmgDealt: 0, dmgTaken: 0, healDone: 0, shieldDone: 0, kills: 0, skillsUsed: {} },
        };
      }
    }
    battle.executeAttack(hero, tgtEnemy, execSkill, false);
  }

  // Record per-cast delta summary into castHistory for LIVE_LATEST.md
  const deltas = [];
  for (const u of battle.units) {
    const prev = beforeSnap.get(u.id);
    if (!prev) continue;
    const hpDiff = u.hp - prev.hp;
    const shDiff = (u.shield || 0) - prev.shield;
    const moved = u.col !== prev.col || u.row !== prev.row;
    const ctbDiff = Math.round((u.ctb || 0) - prev.ctb);
    const parts = [];
    if (hpDiff < 0) parts.push(`傷害 ${Math.abs(hpDiff)}`);
    else if (hpDiff > 0) parts.push(`回復 +${hpDiff}`);
    if (shDiff > 0) parts.push(`護盾 +${shDiff}`);
    if (moved) parts.push(`位移 (${prev.col},${prev.row})→(${u.col},${u.row})`);
    if (ctbDiff !== 0) parts.push(`CTB ${ctbDiff > 0 ? `+${ctbDiff}` : ctbDiff}`);
    if (parts.length > 0) deltas.push(`${u.name}[${parts.join('、')}]`);
  }
  const apDiff = hero.ap - apBefore;
  if (apDiff !== 0) deltas.unshift(`AP ${apBefore}→${hero.ap} (${apDiff > 0 ? `+${apDiff}` : apDiff})`);
  const brLabel = (base.branches || []).filter(b => brs.includes(b.id)).map(b => b.name).join('+') || '無分支';
  castHistory.unshift({
    time: new Date().toLocaleTimeString('zh-TW'),
    skill: base.name,
    branches: brLabel,
    col: tile.col,
    row: tile.row,
    summary: deltas.length ? deltas.join('；') : '（已施放／場地或態勢生效）',
  });
  if (castHistory.length > 50) castHistory.pop();

  for (const u of battle.units) {
    if (u.alive && u.name.startsWith('詠唱靶機') && !u.casting) {
      u.casting = { skill: { name: '測試詠唱術', kind: 'offensive_spell' }, traveled: 100 };
    }
  }
  drainAnimQueue();
  renderRightPanels();
}

function castSelectedSkillAt(tile) {
  const hero = getHeroUnit();
  const pack = getActiveSkillWithBranches();
  if (!hero || !pack || !tile) return;
  if (skillNeedsCastBar(pack.base, pack.applied, pack.brs)) {
    const isSpell = pack.applied.kind === 'offensive_spell' || pack.applied.kind === 'utility_spell';
    pendingBarActions = pendingBarActions.filter(a => a.unitId !== hero.id);
    pendingBarActions.push({
      unitId: hero.id,
      label: isSpell ? `🔮 詠唱【${pack.base.name}】` : `⚔️ 蓄力【${pack.base.name}】`,
      color: isSpell ? '#b37feb' : '#ffa940',
      elapsed: 0,
      duration: 42,
      onComplete: () => executeSandboxSkillNow(tile, pack),
    });
    return;
  }
  executeSandboxSkillNow(tile, pack);
}

function commandEnemyDummiesWalk(steps = 2) {
  const hero = getHeroUnit();
  if (!hero || !battle) return;
  const enemies = battle.units.filter(u => u.alive && u.faction === 'enemy');
  if (enemies.length === 0) {
    battle.log('⚠️ 場上沒有敵方假人可移動。');
    renderRightPanels();
    return;
  }
  for (const e of enemies) {
    for (let s = 0; s < steps; s++) {
      if (!e.alive || hexDistance(e.coord, hero.coord) <= 1) break;
      const occ = battle.getOccupiedKeys(e.id);
      let bestTile = null;
      let bestD = hexDistance(e.coord, hero.coord);
      for (const t of currentMap.tiles.values()) {
        if (t.terrain === 'wall' || occ.has(coordKey(t.coord))) continue;
        if (hexDistance(e.coord, t.coord) !== 1) continue;
        const dToHero = hexDistance(t.coord, hero.coord);
        if (dToHero < bestD) {
          bestD = dToHero;
          bestTile = t;
        }
      }
      if (!bestTile) break;
      battle.moveUnit(e, bestTile.coord, occ);
    }
  }
  drainAnimQueue();
  renderRightPanels();
}

function commandEnemyDummyCastAtHero() {
  const hero = getHeroUnit();
  if (!hero || !battle) return;
  const enemies = battle.units
    .filter(u => u.alive && u.faction === 'enemy')
    .sort((a, b) => hexDistance(a.coord, hero.coord) - hexDistance(b.coord, hero.coord));
  const attacker = enemies[0];
  if (!attacker) {
    battle.log('⚠️ 場上沒有敵方假人可施放技能。');
    renderRightPanels();
    return;
  }
  const dist = hexDistance(attacker.coord, hero.coord);
  const isRanged = dist > 1 || attacker.name.includes('法偶') || attacker.name.includes('詠唱');
  const enemySkill = isRanged
    ? { id: 'dummy_bolt', name: '假人魔彈', kind: 'offensive_spell', ap: 2, mp: 0, cd: 0, range: 6, mult: 1.0 }
    : { id: 'dummy_strike', name: '假人重擊', kind: 'attack_skill', ap: 2, mp: 0, cd: 0, range: 1, mult: 1.0 };

  pendingBarActions = pendingBarActions.filter(a => a.unitId !== attacker.id);
  pendingBarActions.push({
    unitId: attacker.id,
    label: `⚠️ ${attacker.name} 準備【${enemySkill.name}】`,
    color: '#ff4d4f',
    elapsed: 0,
    duration: 40,
    onComplete: () => {
      if (!attacker.alive || !hero.alive) return;
      attacker.ap = 6;
      attacker.curMp = attacker.maxMp;
      attacker.didFreeBasicThisTurn = false;
      // Reset hero's insight counter so user can repeatedly test 洞察先機
      hero.insightBlocksUsed = 0;
      // Practice Tool: also trigger 411【磁極雙星】start-of-turn pull/repel + dual magic dmg when pole acts!
      if (hero.magneticLink) {
        const ml = hero.magneticLink;
        const ua = battle.getUnit(ml.aId);
        const ub = battle.getUnit(ml.bId);
        if (ua && ua.alive && ub && ub.alive) {
          const activePole = (attacker.id === ua.id || attacker.id === ub.id) ? attacker : ua;
          const otherPole = activePole.id === ua.id ? ub : ua;
          const baseDir = hexDirectionIndex(activePole.coord, otherPole.coord);
          const pushDir = ml.repel ? ((baseDir + 3) % 6) : baseDir;
          if (ml.repel || hexDistance(activePole.coord, otherPole.coord) > 1) {
            battle.applyKnockback(activePole, pushDir, 2, hero, true);
          }
          battle.animQueue.push({ type: 'vfx', shape: 'lightning_bolt', fromCol: ua.col, fromRow: ua.row, toCol: ub.col, toRow: ub.row, color: '#ec4899', color2: '#38bdf8', size: 1.3, duration: 16 });
          for (const pole of [ua, ub]) {
            if (!pole.alive) continue;
            const mDmg = Math.max(18, Math.round((hero.derived?.mag_atk || 100) * 0.55 * (100 / (100 + Math.max(0, pole.derived?.mag_def || 0)))));
            battle.applyRawDamage(pole, mDmg, `磁極 -${mDmg}`, '#ec4899', hero);
          }
          battle.log(`🧲 ${activePole.name} 輪次開始觸發【磁極雙星${ml.repel ? '・同極互斥' : ''}】，強制位移 2 格且 ${ua.name} 與 ${ub.name} 雙方皆承受磁力魔傷！`);
        } else {
          hero.magneticLink = null;
        }
      }
      let aimTarget = hero;
      if (hero.stance === 'shield_wall' && typeof battle.getShieldWallTiles === 'function') {
        const swTiles = battle.getShieldWallTiles(hero);
        const guardedAlly = battle.units.find(a => a.alive && a.faction === 'ally' && a.id !== hero.id && swTiles.has(coordKey(a.coord)));
        if (guardedAlly) aimTarget = guardedAlly;
      } else if (hero.scapegoatActive) {
        const linkedAlly = battle.units.find(a => a.alive && a.faction === 'ally' && a.id !== hero.id);
        if (linkedAlly) aimTarget = linkedAlly;
      } else if ((battle.soulLinks || []).length > 0) {
        const lk = battle.soulLinks.find(x => x.casterId === hero.id);
        const linkedAlly = lk && battle.units.find(a => a.alive && a.id === lk.targetId);
        if (linkedAlly) aimTarget = linkedAlly;
      }
      battle.executeAttack(attacker, aimTarget, enemySkill, false);
      drainAnimQueue();
      renderRightPanels();
    },
  });
}

function teleportHeroTo(tile) {
  const hero = getHeroUnit();
  if (!hero || !tile || tile.terrain === 'wall') return;
  const occ = battle.units.some(u => u.alive && u.id !== hero.id && u.col === tile.col && u.row === tile.row);
  if (occ) return;
  const p1 = hexToPixel(hero.col, hero.row, currentMap.tiles.get(coordKey(hero.coord))?.height || 0);
  const p2 = hexToPixel(tile.col, tile.row, tile.height || 0);
  vfx.spawn({ shape: 'shadow_dash', x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, color: '#38bdf8', color2: '#e0f2fe', size: 1.0, duration: 12 });
  hero.col = tile.col;
  hero.row = tile.row;
  hero.coord = { ...tile.coord };
  // Practice Tool: allow testing 411【奔雷】stance lightning/charge immediately when right-click moving!
  if (hero.stance === 'benlei') {
    if (hero.benleiChargeMode) {
      hero.benleiCharges = Math.min(5, (hero.benleiCharges || 0) + 1);
      battle.addPopup(hero, `⚡雷荷 ×${hero.benleiCharges}`, '#fde047');
    } else {
      const foes = battle.units.filter(f => f.alive && f.faction === 'enemy');
      if (foes.length > 0) {
        const foe = foes[Math.floor(Math.random() * foes.length)];
        const lDmg = Math.max(12, Math.round(hero.derived.mag_atk * 0.55 - foe.derived.mag_def * 0.25));
        battle.animQueue.push({ type: 'vfx', shape: 'lightning_bolt', fromCol: hero.col, fromRow: hero.row, toCol: foe.col, toRow: foe.row, color: '#0284c7', color2: '#fef9c3', size: 1.25, duration: 16 });
        battle.applyRawDamage(foe, lDmg, `奔雷 -${lDmg}`, '#91d5ff', hero);
      }
    }
    drainAnimQueue();
  }
  renderRightPanels();
}

function spawnOrRemoveDummyAt(tile) {
  if (!tile || tile.terrain === 'wall') return;
  const existing = battle.units.find(u => u.alive && u.col === tile.col && u.row === tile.row);
  if (existing) {
    if (existing.id === 'sandbox_hero') return;
    battle.units = battle.units.filter(u => u.id !== existing.id);
    battle.log(`🗑️ 移除假人 ${existing.name}。`);
    renderRightPanels();
    return;
  }
  const preset = document.getElementById('dummyPreset').value;
  const d = createDummyUnit(preset, tile.col, tile.row);
  battle.units.push(d);
  const p = hexToPixel(tile.col, tile.row, tile.height || 0);
  vfx.spawn({ shape: 'heal_pillar', x1: p.x, y1: p.y, x2: p.x, y2: p.y, color: '#ffd666', color2: '#fff', size: 0.9, duration: 14 });
  battle.log(`🪵 於 (${tile.col}, ${tile.row}) 生成 ${d.name}（HP ${d.hp}/${d.maxHp}）。`);
  renderRightPanels();
}

function renderSkillList() {
  const q = (document.getElementById('skillSearch').value || '').trim().toLowerCase();
  const listEl = document.getElementById('skillList');
  const filtered = allSkills.filter(s =>
    !q || s.name.toLowerCase().includes(q) || s.id.toLowerCase().includes(q) || (s.code || '').includes(q) || (s.route || '').toLowerCase().includes(q)
  );
  document.getElementById('skillCountBadge').textContent = `${filtered.length} / ${allSkills.length} 招`;
  const grouped = new Map();
  for (const s of filtered) {
    const code = s.code || '999';
    if (!grouped.has(code)) grouped.set(code, []);
    grouped.get(code).push(s);
  }
  const html = [];
  for (const [code, list] of grouped.entries()) {
    const isOpen = !!q || openRoutes.has(code);
    const title = ROUTE_LABELS[code] || `${code} ${list[0]?.route || ''}`;
    html.push(`<div class="route-group">
      <div class="route-hdr" data-code="${code}" style="cursor:pointer;padding:4px 6px;background:#263029;border:1px solid #48564b;border-radius:4px;font-size:11.5px;font-weight:bold;color:#f6d58e;display:flex;justify-content:space-between;align-items:center;">
        <span>${isOpen ? '▾' : '▸'} ${title}</span>
        <span style="font-size:10.5px;color:#9cc5a1;">${list.length} 招</span>
      </div>
      <div style="display:${isOpen ? 'flex' : 'none'};flex-direction:column;gap:3px;padding:4px 0 4px 6px;">
        ${list.map(s => {
          const sel = s.id === selectedSkillId;
          return `<div class="skill-item ${sel ? 'selected' : ''}" data-sid="${s.id}">
            <span>【${s.name}】</span>
            <span style="font-size:10.5px;color:#9cc5a1;">射程 ${s.range ?? 0}</span>
          </div>`;
        }).join('')}
      </div>
    </div>`);
  }
  listEl.innerHTML = html.join('');
  listEl.querySelectorAll('.route-hdr').forEach(hdr => {
    hdr.addEventListener('click', () => {
      const code = hdr.dataset.code;
      if (openRoutes.has(code)) openRoutes.delete(code);
      else openRoutes.add(code);
      renderSkillList();
    });
  });
  listEl.querySelectorAll('.skill-item').forEach(el => {
    el.addEventListener('click', () => {
      selectedSkillId = el.dataset.sid;
      const sk = allSkills.find(x => x.id === selectedSkillId);
      if (sk?.code) openRoutes.add(sk.code);
      renderSkillList();
      renderSelectedSkillInfo();
    });
  });
}

function renderSelectedSkillInfo() {
  const box = document.getElementById('selectedSkillInfo');
  const pack = getActiveSkillWithBranches();
  if (!pack) { box.innerHTML = ''; return; }
  const { base, applied, brs } = pack;
  const branchesHtml = (base.branches || []).map(b => {
    const on = brs.includes(b.id);
    return `<div class="branch-chip ${on ? 'on' : ''}" data-bid="${b.id}" title="${(b.desc || '').replace(/"/g, '&quot;')}">
      <b>${on ? '✅ ' : ''}[${b.kind}｜${b.cost}點] ${b.name}</b>
    </div>`;
  }).join('');
  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <div>
        <span style="color:#ffd666;font-weight:bold;">🎯 當前招式：【${base.name}】</span>
        <span style="font-size:11px;color:#9cc5a1;margin-left:6px;">${base.id}｜${base.weaponRuleLabel || '不限武器'}｜射程 ${applied.range ?? 0}｜範圍 ${applied.aoe_radius || 0}｜倍率 ${applied.mult ?? 0}×</span>
      </div>
      <div style="font-size:11px;color:#cfdcd1;max-width:460px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${(base.shortDesc || base.desc || '').replace(/"/g, '&quot;')}">${base.shortDesc || base.desc || ''}</div>
    </div>
    <div class="branch-wrap">${branchesHtml || '<span style="opacity:0.6;font-size:11px;">此招無分支模組</span>'}</div>
  `;
  box.querySelectorAll('.branch-chip').forEach(el => {
    el.addEventListener('click', () => {
      const bid = el.dataset.bid;
      const cur = selectedBranches[base.id] || [];
      selectedBranches[base.id] = cur.includes(bid) ? cur.filter(x => x !== bid) : [...cur, bid];
      renderSelectedSkillInfo();
    });
  });
}

function renderKeystones() {
  const grid = document.getElementById('keystoneGrid');
  grid.innerHTML = CORE_KEYSTONES.map(ks => {
    const on = selectedKeystones.has(ks.id);
    return `<div class="ks-chip ${on ? 'on' : ''}" data-ks="${ks.id}" title="${ks.desc || ''}">${on ? '✦ ' : ''}${ks.name}</div>`;
  }).join('');
  grid.querySelectorAll('.ks-chip').forEach(el => {
    el.addEventListener('click', () => {
      const id = el.dataset.ks;
      if (selectedKeystones.has(id)) selectedKeystones.delete(id);
      else selectedKeystones.add(id);
      renderKeystones();
      rebuildHeroDerived(false);
    });
  });
}

function buildSandboxMarkdownReport() {
  const hero = getHeroUnit();
  const pack = getActiveSkillWithBranches();
  const mapId = document.getElementById('mapSelect')?.value || 'map_campfire_rest';
  const ksNames = [...selectedKeystones].map(id => CORE_KEYSTONES.find(k => k.id === id)?.name || id);
  const lines = [
    `# 🧪 獨立練習場即時實測數據`,
    `- **更新時間**：${new Date().toLocaleString('zh-TW')}`,
    `- **地圖**：\`${mapId}\` ｜ **倍速**：${speedMult}×`,
  ];
  if (hero) {
    const st = hero.baseStats || {};
    const d = hero.derived || {};
    lines.push(`- **測試員六維**：STR ${st.STR} / AGI ${st.AGI} / CON ${st.CON} / PER ${st.PER} / MAG ${st.MAG} / CHA ${st.CHA}（武器：${hero.weaponType}／防具：${hero.armorClass}）`);
    lines.push(`- **衍生面板**：HP ${hero.hp}/${hero.maxHp}｜MP ${hero.curMp}/${hero.maxMp}｜物攻 ${d.phys_atk}｜魔攻 ${d.mag_atk}｜物防 ${d.phys_def}｜魔防 ${d.mag_def}｜暴擊 ${d.crit_rate}%｜閃避 ${d.dodge_pct}%`);
    lines.push(`- **啟用核心天賦**：${ksNames.length ? ksNames.join('、') : '無'}`);
  }
  if (pack) {
    const brNames = (pack.base.branches || []).filter(b => pack.brs.includes(b.id)).map(b => `[${b.kind}]${b.name}`);
    lines.push(`- **當前選中技能**：【${pack.base.name}】(\`${pack.base.id}\`)｜分支：${brNames.length ? brNames.join('、') : '無'}`);
  }
  lines.push('', '## 場上假人即時狀態');
  const others = (battle?.units || []).filter(u => u.alive && u.id !== 'sandbox_hero');
  if (others.length === 0) {
    lines.push('- （無假人）');
  } else {
    for (const u of others) {
      lines.push(`- ${u.name} (${u.col},${u.row})｜HP ${u.hp}/${u.maxHp}｜護盾 ${u.shield || 0}｜CTB ${Math.round(u.ctb || 0)}`);
    }
  }
  lines.push('', '## 施放紀錄（由新到舊，最多保留 40 筆）');
  if (castHistory.length === 0) {
    lines.push('- （尚未施放技能）');
  } else {
    for (const rec of castHistory.slice(0, 40)) {
      lines.push(`- **${rec.time}**｜【${rec.skill}】(${rec.branches}) ➔ (${rec.col},${rec.row})｜${rec.summary}`);
    }
  }
  lines.push('', '## 完整戰鬥日誌（最新 35 條）');
  for (const l of (battle?.logs || []).slice(0, 35)) {
    lines.push(`- ${l}`);
  }
  return lines.join('\n') + '\n';
}

function scheduleLiveSync() {
  if (liveSyncTimer) clearTimeout(liveSyncTimer);
  liveSyncTimer = setTimeout(async () => {
    const statusEl = document.getElementById('liveSyncStatus');
    try {
      const res = await fetch('/api/sandbox/live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ markdown: buildSandboxMarkdownReport() }),
      });
      if (res.ok && statusEl) {
        statusEl.textContent = `📡 已即時同步 LIVE_LATEST.md（${new Date().toLocaleTimeString('zh-TW')}）`;
      }
    } catch {
      if (statusEl) statusEl.textContent = '⚠️ 本機伺服器未回應，暫未寫入 LIVE_LATEST.md';
    }
  }, 220);
}

async function saveSandboxSnapshot() {
  const pack = getActiveSkillWithBranches();
  const tag = pack ? pack.base.name : 'sandbox';
  const statusEl = document.getElementById('liveSyncStatus');
  try {
    const res = await fetch('/api/sandbox/save_log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag, markdown: buildSandboxMarkdownReport() }),
    });
    const data = await res.json();
    if (data.ok && statusEl) {
      statusEl.textContent = `💾 已另存快照：logs/sandbox_tests/${data.file}`;
    }
  } catch {
    if (statusEl) statusEl.textContent = '⚠️ 快照存檔失敗';
  }
}

function renderRightPanels() {
  const hero = getHeroUnit();
  if (hero) {
    const d = hero.derived || {};
    const apPct = Math.max(0, Math.min(100, Math.round(((hero.ap || 0) / 100) * 100)));
    document.getElementById('heroStatsPanel').innerHTML = `
      <div><b>HP</b> ${hero.hp}/${hero.maxHp} ｜ <b>MP</b> ${hero.curMp}/${hero.maxMp} ｜ <b>護盾</b> ${hero.shield || 0}</div>
      <div style="margin:4px 0;">
        <div style="display:flex;justify-content:space-between;font-size:11px;">
          <span>⚡ <b>AP 條</b>：${hero.ap ?? 100} / 100</span>
          <button id="btnInlineRefillAp" class="btn" style="padding:0 6px;font-size:10.5px;">一鍵補滿 AP</button>
        </div>
        <div style="background:#101511;border:1px solid #48564b;border-radius:4px;height:8px;overflow:hidden;margin-top:2px;">
          <div style="width:${apPct}%;height:100%;background:linear-gradient(90deg,#d97706,#facc15);"></div>
        </div>
      </div>
      <div><b>物攻</b> ${d.phys_atk} ｜ <b>魔攻</b> ${d.mag_atk} ｜ <b>物防</b> ${d.phys_def} ｜ <b>魔防</b> ${d.mag_def}</div>
      <div><b>暴擊</b> ${d.crit_rate}% ｜ <b>閃避</b> ${d.dodge_pct}% ｜ <b>態勢</b> ${hero.stance || '無'}</div>
      <div><b>位置</b> (${hero.col}, ${hero.row}) ｜ <b>場地數</b> ${battle?.groundZones?.length || 0}</div>
    `;
    document.getElementById('btnInlineRefillAp')?.addEventListener('click', () => {
      hero.ap = 100;
      renderRightPanels();
    });
  }
  const dPanel = document.getElementById('dummiesPanel');
  const others = (battle?.units || []).filter(u => u.alive && u.id !== 'sandbox_hero');
  dPanel.innerHTML = others.length === 0
    ? '<div style="font-size:11.5px;opacity:0.65;">場上無假人（切「放假人」點棋盤生成）</div>'
    : others.map(u => `
      <div class="dummy-row">
        <span>${u.faction === 'ally' ? '💚' : '🎯'} <b>${u.name}</b> (${u.col},${u.row})</span>
        <span style="color:${u.faction === 'ally' ? '#73d13d' : '#ff9c6e'};">${u.hp}/${u.maxHp}${u.shield > 0 ? ` (+${u.shield})` : ''}</span>
      </div>
    `).join('');

  const logEl = document.getElementById('sandboxLog');
  logEl.innerHTML = (battle?.logs || []).slice(0, 35).map(l => `<div class="log-line">${l}</div>`).join('');
  scheduleLiveSync();
}

function traceHex(x, y, r = HEX_R - 1) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 30);
    const vx = x + r * Math.cos(a);
    const vy = y + r * Math.sin(a);
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.closePath();
}

function drawFrame(now) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (currentMap && battle) {
    const hero = getHeroUnit();
    const pack = getActiveSkillWithBranches();
    const castRange = pack?.applied?.range ?? 1;
    const aoeR = pack?.applied?.aoe_radius || 0;
    const centerSelf = !!pack?.applied?.aoe_center_self;
    const crescentKeys = (mode === 'cast' && hero && hoverHex && ((pack?.applied?.id === 'sk_401_3' && !pack?.applied?.crescentSplit) || (pack?.applied?.id === 'sk_402_2' && pack?.applied?.stompFan)))
      ? battle.getCrescentWaveKeys(hero.coord, hexDirectionIndex(hero.coord, hoverHex.coord), castRange)
      : (mode === 'cast' && hero && hoverHex && pack?.applied?.id === 'sk_401_4')
        ? battle.getSweepArcKeys(hero.coord, hexDirectionIndex(hero.coord, hoverHex.coord), !!pack?.applied?.sweep360)
        : null;

    // 1. Draw hexes
    for (const t of currentMap.tiles.values()) {
      const p = hexToPixel(t.col, t.row, t.height || 0);
      traceHex(p.x, p.y, HEX_R - 1);
      ctx.fillStyle = TERRAIN_COLORS[t.terrain] || TERRAIN_COLORS.plain;
      ctx.fill();
      ctx.strokeStyle = 'rgba(20, 26, 20, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Range / AoE preview highlights
      if (mode === 'cast' && hero && t.terrain !== 'wall') {
        const dHero = hexDistance(hero.coord, t.coord);
        if (dHero <= castRange && dHero > 0) {
          traceHex(p.x, p.y, HEX_R - 2);
          ctx.fillStyle = 'rgba(116, 198, 157, 0.14)';
          ctx.fill();
        }
        if (crescentKeys && crescentKeys.has(coordKey(t.coord))) {
          traceHex(p.x, p.y, HEX_R - 2);
          ctx.fillStyle = 'rgba(251, 146, 60, 0.34)';
          ctx.fill();
        } else if (hoverHex && pack?.applied?.id === 'sk_410_4') {
          const dMid = hexDistance(hoverHex.coord, t.coord);
          const symEnd = {
            q: 2 * hoverHex.coord.q - hero.coord.q,
            r: 2 * hoverHex.coord.r - hero.coord.r,
            s: 2 * hoverHex.coord.s - hero.coord.s,
          };
          if (coordKey(t.coord) === coordKey(symEnd)) {
            traceHex(p.x, p.y, HEX_R - 2);
            ctx.fillStyle = 'rgba(74, 222, 128, 0.45)';
            ctx.fill();
          } else if (dMid === 0) {
            traceHex(p.x, p.y, HEX_R - 2);
            ctx.fillStyle = 'rgba(14, 165, 233, 0.48)';
            ctx.fill();
          } else if (dMid <= 2) {
            traceHex(p.x, p.y, HEX_R - 2);
            ctx.fillStyle = 'rgba(251, 146, 60, 0.22)';
            ctx.fill();
          }
        } else if (hoverHex && pack?.applied?.id === 'sk_401_5') {
          const dLeap = hexDistance(hoverHex.coord, t.coord);
          if (dLeap === 0) {
            traceHex(p.x, p.y, HEX_R - 2);
            ctx.fillStyle = 'rgba(251, 146, 60, 0.42)';
            ctx.fill();
          } else if (dLeap === 2 && t.terrain !== 'wall') {
            traceHex(p.x, p.y, HEX_R - 2);
            ctx.fillStyle = 'rgba(168, 85, 247, 0.28)';
            ctx.fill();
          }
        } else if (hoverHex && aoeR > 0) {
          const aoeCenter = centerSelf ? hero.coord : hoverHex.coord;
          if (hexDistance(aoeCenter, t.coord) <= aoeR) {
            traceHex(p.x, p.y, HEX_R - 2);
            ctx.fillStyle = 'rgba(255, 169, 64, 0.28)';
            ctx.fill();
          }
        }
      }

      // Active Shield Wall guard tiles (402 雄心重盾: 7-hex back fan or 6-hex 360° Iron Fortress)
      for (const u of battle.units || []) {
        if (u.alive && u.stance === 'shield_wall' && Array.isArray(u.shieldWallTiles) && u.shieldWallTiles.includes(coordKey(t.coord))) {
          traceHex(p.x, p.y, HEX_R - 2.5);
          ctx.fillStyle = 'rgba(250, 204, 21, 0.24)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(253, 224, 71, 0.72)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // Crystal walls (405 結晶壁壘), Ice Prisms (413 寒冰稜鏡), Snare Traps (414 擴散繩網)
      for (const o of battle.groundObjects || []) {
        if ((o.kind === 'crystal_wall' || o.kind === 'ice_prism') && coordKey(o.coord) === coordKey(t.coord)) {
          const isPrism = o.kind === 'ice_prism';
          ctx.save();
          traceHex(p.x, p.y - 4, HEX_R * (isPrism ? 0.58 : 0.68));
          ctx.fillStyle = isPrism ? 'rgba(56, 189, 248, 0.78)' : 'rgba(34, 211, 238, 0.72)';
          ctx.fill();
          ctx.strokeStyle = isPrism ? '#f0f9ff' : '#cffafe';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.fillStyle = '#ecfeff';
          ctx.font = 'bold 12px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(isPrism ? '❄️' : '💎', p.x, p.y);
          ctx.restore();
        } else if (o.kind === 'trap' && hexDistance(t.coord, o.coord) <= (o.radius || 0)) {
          ctx.save();
          traceHex(p.x, p.y, HEX_R - 4);
          ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
          ctx.fill();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.setLineDash([]);
          if (coordKey(o.coord) === coordKey(t.coord)) {
            ctx.font = 'bold 15px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('🪤', p.x, p.y + 1);
          }
          ctx.restore();
        } else if (o.kind === 'axe' && coordKey(o.coord) === coordKey(t.coord)) {
          ctx.save();
          ctx.font = 'bold 18px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('🪓', p.x, p.y + 2);
          ctx.restore();
        }
      }

      // Ground zones
      for (const z of battle.groundZones || []) {
        const inZone = Array.isArray(z.tileKeys) ? z.tileKeys.includes(coordKey(t.coord)) : (hexDistance(t.coord, z.centerCoord) <= z.radius);
        if (inZone) {
          traceHex(p.x, p.y, HEX_R - 3);
          const zCol = {
            smoke: 'rgba(203,213,225,0.54)',
            wind_field: 'rgba(135,232,222,0.24)',
            tornado: 'rgba(135,232,222,0.32)',
            fire_warn: 'rgba(250,173,20,0.28)',
            thunder_jail: 'rgba(145,213,255,0.28)',
            arcane_amp: 'rgba(168,85,247,0.28)',
            arcane_reverse: 'rgba(219,39,119,0.34)',
            bagua: 'rgba(135,232,222,0.28)',
            mirage_mist: 'rgba(115,209,215,0.28)',
            burning: 'rgba(255,122,69,0.32)',
            cracked: 'rgba(138,92,46,0.36)',
            haste_trail: 'rgba(92,219,211,0.28)',
            poison_mist: 'rgba(34,197,94,0.44)',
            anchor_zone: 'rgba(100,116,139,0.38)',
            caltrops: 'rgba(71,85,105,0.40)',
            frost_ground: 'rgba(125,211,252,0.38)',
            abyss_vortex: 'rgba(30,58,138,0.42)',
          }[z.kind] || 'rgba(255,214,102,0.24)';
          ctx.fillStyle = (z.kind === 'mirage_mist' && z.backlash) ? 'rgba(168,85,247,0.30)' : zCol;
          ctx.fill();
          if (z.kind === 'bagua') {
            ctx.save();
            traceHex(p.x, p.y, HEX_R - 3);
            ctx.strokeStyle = 'rgba(250, 204, 21, 0.80)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            if (coordKey(t.coord) === coordKey(z.centerCoord)) {
              const ang = now * 0.0012;
              ctx.translate(p.x, p.y);
              ctx.rotate(ang);
              ctx.strokeStyle = 'rgba(250, 204, 21, 0.92)';
              ctx.lineWidth = 1.8;
              ctx.beginPath();
              ctx.arc(0, 0, 14, 0, Math.PI * 2);
              ctx.stroke();
              ctx.fillStyle = 'rgba(254, 240, 138, 0.82)';
              ctx.beginPath();
              ctx.arc(0, 0, 11, -Math.PI / 2, Math.PI / 2);
              ctx.arc(0, 5.5, 5.5, Math.PI / 2, -Math.PI / 2, true);
              ctx.arc(0, -5.5, 5.5, Math.PI / 2, -Math.PI / 2, false);
              ctx.fill();
              ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
              ctx.beginPath();
              ctx.arc(0, -5.5, 2.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#fef9c3';
              ctx.beginPath();
              ctx.arc(0, 5.5, 2.2, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }
          if (z.kind === 'mirage_mist') {
            const isBacklash = !!z.backlash;
            const ripP = (now * 0.00085 + t.col * 0.29 + t.row * 0.17) % 1;
            const sway = Math.sin(now * 0.0024 + t.col * 1.1 + t.row * 0.8) * 4;
            ctx.save();
            // Iridescent mirror rim
            traceHex(p.x, p.y, HEX_R - 3);
            ctx.strokeStyle = isBacklash ? 'rgba(244, 114, 182, 0.82)' : 'rgba(165, 243, 252, 0.82)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            // Expanding water-mirror ripple ellipse
            ctx.strokeStyle = isBacklash ? `rgba(232, 121, 249, ${(1 - ripP) * 0.78})` : `rgba(224, 242, 254, ${(1 - ripP) * 0.82})`;
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.ellipse(p.x, p.y + 1, (4 + ripP * 14), (2 + ripP * 7), 0, 0, Math.PI * 2);
            ctx.stroke();
            // Floating moonlit petal / stardust glint
            const spX = p.x + sway;
            const spY = p.y - 4 + Math.cos(now * 0.0028 + t.row) * 3;
            ctx.fillStyle = isBacklash ? 'rgba(251, 207, 232, 0.9)' : 'rgba(254, 240, 138, 0.88)';
            ctx.beginPath();
            ctx.moveTo(spX, spY - 3.5); ctx.lineTo(spX + 1.5, spY); ctx.lineTo(spX, spY + 3.5); ctx.lineTo(spX - 1.5, spY);
            ctx.closePath();
            ctx.fill();
            // Center hex: shimmering crescent moon water reflection
            if (coordKey(t.coord) === coordKey(z.centerCoord)) {
              ctx.strokeStyle = isBacklash ? 'rgba(244, 114, 182, 0.92)' : 'rgba(254, 249, 195, 0.92)';
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.arc(p.x, p.y, 9, -Math.PI * 0.65, Math.PI * 0.65);
              ctx.stroke();
              ctx.beginPath();
              ctx.ellipse(p.x, p.y + 1, 14, 7, 0, 0, Math.PI * 2);
              ctx.strokeStyle = isBacklash ? 'rgba(192, 132, 252, 0.65)' : 'rgba(125, 211, 252, 0.72)';
              ctx.lineWidth = 1.1;
              ctx.stroke();
            }
            ctx.restore();
          }
          if (z.kind === 'smoke' || z.kind === 'poison_mist') {
            const isToxic = z.kind === 'poison_mist';
            const drift = Math.sin(now * 0.003 + t.col * 1.3 + t.row * 0.9) * 3.5;
            ctx.save();
            traceHex(p.x, p.y, HEX_R - 3);
            ctx.strokeStyle = isToxic ? 'rgba(74, 222, 128, 0.85)' : 'rgba(226, 232, 240, 0.78)';
            ctx.lineWidth = 1.6;
            ctx.stroke();
            ctx.fillStyle = isToxic ? 'rgba(74, 222, 128, 0.42)' : 'rgba(241, 245, 249, 0.45)';
            for (const [ox, oy, rad] of [[-7 + drift, -3, 8], [6 - drift * 0.7, 2, 9], [0, -7 - drift * 0.4, 7]]) {
              ctx.beginPath();
              ctx.arc(p.x + ox, p.y + oy, rad, 0, Math.PI * 2);
              ctx.fill();
            }
            if (isToxic) {
              const bubY = ((now * 0.015 + t.col * 7 + t.row * 11) % 14) - 7;
              ctx.fillStyle = 'rgba(187, 247, 208, 0.85)';
              ctx.beginPath();
              ctx.arc(p.x - 4 + drift * 0.5, p.y - bubY, 2.2, 0, Math.PI * 2);
              ctx.arc(p.x + 5 - drift * 0.5, p.y + bubY * 0.6, 1.8, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }
          if (z.kind === 'caltrops') {
            ctx.save();
            for (const [ox, oy] of [[-9, -4], [7, -6], [-4, 6], [8, 5]]) {
              ctx.fillStyle = '#e2e8f0';
              ctx.strokeStyle = '#1e293b';
              ctx.lineWidth = 1.0;
              ctx.beginPath();
              ctx.moveTo(p.x + ox, p.y + oy - 5);
              ctx.lineTo(p.x + ox - 3.5, p.y + oy + 3);
              ctx.lineTo(p.x + ox + 3.5, p.y + oy + 3);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
            }
            ctx.restore();
          }
          if (z.kind === 'wind_field') {
            const dIdx = z.dirIdx ?? 0;
            const dVec = HEX_DIRS[dIdx] || HEX_DIRS[0];
            const nxt = { q: t.coord.q + dVec.q, r: t.coord.r + dVec.r, s: t.coord.s + dVec.s };
            const nxtTile = currentMap.tiles.get(coordKey(nxt));
            const p0 = hexToPixel(t.col, t.row, 0);
            const p1 = nxtTile ? hexToPixel(nxtTile.col, nxtTile.row, 0) : { x: p0.x + 20, y: p0.y };
            const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
            const flow = ((now * 0.04) % 16) - 8;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(ang);
            ctx.strokeStyle = 'rgba(230, 255, 251, 0.88)';
            ctx.lineWidth = 1.8;
            for (const oy of [-7, 0, 7]) {
              ctx.beginPath();
              ctx.moveTo(-11 + flow * 0.5, oy);
              ctx.lineTo(7 + flow * 0.5, oy);
              ctx.stroke();
            }
            ctx.beginPath();
            ctx.moveTo(4, -5); ctx.lineTo(11, 0); ctx.lineTo(4, 5);
            ctx.stroke();
            ctx.restore();
          }
          if (z.kind === 'haste_trail') {
            const dIdx = z.dirIdx ?? 0;
            const dVec = HEX_DIRS[dIdx] || HEX_DIRS[0];
            const nxt = { q: t.coord.q + dVec.q, r: t.coord.r + dVec.r, s: t.coord.s + dVec.s };
            const nxtTile = currentMap.tiles.get(coordKey(nxt));
            const p0 = hexToPixel(t.col, t.row, 0);
            const p1 = nxtTile ? hexToPixel(nxtTile.col, nxtTile.row, 0) : { x: p0.x + 20, y: p0.y };
            const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
            const slide = ((now * 0.025) % 10) - 5;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(ang);
            ctx.strokeStyle = 'rgba(207, 250, 254, 0.92)';
            ctx.lineWidth = 2.0;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(-9 + slide * 0.4, -5); ctx.lineTo(-3 + slide * 0.4, 0); ctx.lineTo(-9 + slide * 0.4, 5);
            ctx.moveTo(0 + slide * 0.4, -5); ctx.lineTo(6 + slide * 0.4, 0); ctx.lineTo(0 + slide * 0.4, 5);
            ctx.stroke();
            ctx.restore();
          }
          if (z.kind === 'cracked') {
            ctx.save();
            ctx.strokeStyle = 'rgba(38, 20, 8, 0.82)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(p.x - 10, p.y - 5); ctx.lineTo(p.x - 2, p.y + 1); ctx.lineTo(p.x + 9, p.y - 6);
            ctx.moveTo(p.x - 2, p.y + 1); ctx.lineTo(p.x + 4, p.y + 9);
            ctx.stroke();
            ctx.restore();
          }
          if (z.kind === 'tornado' && coordKey(t.coord) === coordKey(z.centerCoord)) {
            ctx.save();
            ctx.strokeStyle = '#e6fffb';
            ctx.lineWidth = 2;
            const spin = now * 0.008;
            ctx.beginPath();
            ctx.arc(p.x, p.y - 4, 14, spin, spin + Math.PI * 1.4);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      if (t.height && t.height !== 0) {
        ctx.fillStyle = t.height > 0 ? '#ffe58f' : '#d3adf7';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(t.height > 0 ? `+${t.height}` : `${t.height}`, p.x, p.y + 12);
      }
    }

    // Hover outline
    if (hoverHex) {
      const hp = hexToPixel(hoverHex.col, hoverHex.row, hoverHex.height || 0);
      traceHex(hp.x, hp.y, HEX_R - 1);
      ctx.strokeStyle = mode === 'cast' ? '#ffd666' : mode === 'spawn' ? '#74c69d' : '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // 2. Draw units with smooth visual position glide + overhead cast/charge bars
    const aliveUnits = battle.units.filter(u => u.alive).sort((a, b) => a.row - b.row);
    for (const u of aliveUnits) {
      const t = currentMap.tiles.get(coordKey(u.coord));
      const targetP = hexToPixel(u.col, u.row, t ? t.height : 0);
      let vp = visPos.get(u.id);
      if (!vp) {
        vp = { x: targetP.x, y: targetP.y };
        visPos.set(u.id, vp);
      } else {
      const aj = aerialJumps.get(u.id);
      if (aj) {
        aj.elapsed += speedMult;
        const pNorm = Math.min(1, aj.elapsed / aj.duration);
        const arcCurve = v => (v < 0.25 ? (v / 0.25) * 0.45 : (v < 0.68 ? 0.45 + ((v - 0.25) / 0.43) * 0.12 : 0.57 + ((v - 0.68) / 0.32) * 0.43));
        const gt = arcCurve(pNorm);
        const mx = (aj.p1.x + aj.p2.x) * 0.5;
        const my = (aj.p1.y + aj.p2.y) * 0.5 - 82;
        vp.x = (1 - gt) * (1 - gt) * aj.p1.x + 2 * (1 - gt) * gt * mx + gt * gt * aj.p2.x;
        vp.y = (1 - gt) * (1 - gt) * aj.p1.y + 2 * (1 - gt) * gt * my + gt * gt * aj.p2.y;
        if (aj.elapsed >= aj.duration) aerialJumps.delete(u.id);
      } else {
        const hold = pendingPosHolds.get(u.id);
        if (hold) {
          hold.delay -= speedMult;
          vp.x = hold.x;
          vp.y = hold.y;
          if (hold.delay <= 0) pendingPosHolds.delete(u.id);
        } else {
          const lerp = Math.min(1, 0.24 * speedMult);
          vp.x += (targetP.x - vp.x) * lerp;
          vp.y += (targetP.y - vp.y) * lerp;
        }
      }
      }
      const p = vp;
      // Base faction ring
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 10, 18, 8, 0, 0, Math.PI * 2);
      ctx.fillStyle = u.faction === 'ally' ? 'rgba(82,196,26,0.35)' : 'rgba(255,77,79,0.35)';
      ctx.fill();

      const isHovering = u.flying && (u.stance === 'hover' || u.stance === 'cruise');
      const hoverLift = isHovering ? (-14 + Math.sin(now * 0.006) * 4) : 0;
      if (isHovering) {
        ctx.save();
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.78)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y + 8, 17, 7, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (u.sprite && !spriteCache.has(u.sprite)) preloadSprite(u.sprite);
      const img = spriteCache.get(u.sprite);
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, p.x - 26, p.y - 40 + hoverLift, 52, 52);
      } else {
        ctx.fillStyle = u.faction === 'ally' ? '#52c41a' : '#ff4d4f';
        ctx.beginPath();
        ctx.arc(p.x, p.y - 8 + hoverLift, 13, 0, Math.PI * 2);
        ctx.fill();
      }
      // Name + HP bar (synced to impact frame via visHp so HP drops AFTER VFX hits!)
      const bw = 38;
      const shownHp = visHp.has(u.id) ? visHp.get(u.id) : u.hp;
      const hpR = Math.max(0, Math.min(1, shownHp / Math.max(1, u.maxHp)));
      ctx.fillStyle = 'rgba(0,0,0,0.72)';
      ctx.fillRect(p.x - bw / 2, p.y + 13, bw, 5);
      ctx.fillStyle = u.faction === 'ally' ? '#73d13d' : '#ff7875';
      ctx.fillRect(p.x - bw / 2, p.y + 13, bw * hpR, 5);
      ctx.fillStyle = '#fffbe6';
      ctx.font = 'bold 10px "Microsoft JhengHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(u.name, p.x, p.y - 42);

      // Overhead Spectator Status Badges (max 4 compact icons, data-driven for all 90 skills)
      const badges = [];
      if (u.stun > 0) badges.push({ ic: '💫', c: '#facc15', n: u.stun });
      if (u.freeze > 0) badges.push({ ic: '🧊', c: '#38bdf8', n: u.freeze });
      if (u.root > 0) badges.push({ ic: '⛓️', c: '#fb923c', n: u.root });
      if (u.armorBreak > 0) badges.push({ ic: '🔻', c: '#f97316', n: u.armorBreak });
      if (u.magDefBreak > 0) badges.push({ ic: '🔮', c: '#c084fc', n: u.magDefBreak });
      if (u.vulnerable > 0 || u.hunterMarkBy || u.flareBeaconBy) badges.push({ ic: '🎯', c: '#f43f5e', n: u.vulnerable || '' });
      if (u.stalkMarkBy) badges.push({ ic: '🗡️', c: '#ec4899', n: '' });
      if (u.grievous > 0) badges.push({ ic: '🩹', c: '#ef4444', n: u.grievous });
      if (u.weaken > 0) badges.push({ ic: '⬇️', c: '#94a3b8', n: u.weaken });
      if (u.shieldBreakTurns > 0) badges.push({ ic: '💔', c: '#fbbf24', n: u.shieldBreakTurns });
      if (u.bleed > 0) badges.push({ ic: '🩸', c: '#dc2626', n: u.bleed });
      if (u.poison > 0) badges.push({ ic: '☠️', c: '#4ade80', n: u.poison });
      if (u.burn > 0) badges.push({ ic: '🔥', c: '#fb923c', n: u.burn });
      if (u.frost > 0 || u.slowTurns > 0) badges.push({ ic: '❄️', c: '#7dd3fc', n: u.frost || u.slowTurns });
      if (u.stealth > 0) badges.push({ ic: '🌑', c: '#a78bfa', n: u.stealth });
      if (u.lifeBloomTurns > 0) badges.push({ ic: '🌸', c: '#4ade80', n: u.lifeBloomTurns });
      if (u.ailmentImmuneTurns > 0) badges.push({ ic: '✨', c: '#fef08a', n: u.ailmentImmuneTurns });
      if (badges.length > 0) {
        const shown = badges.slice(0, 4);
        const stepW = 16;
        const startX = p.x - ((shown.length - 1) * stepW) / 2;
        const by = p.y - 56;
        ctx.save();
        for (let i = 0; i < shown.length; i++) {
          const b = shown[i];
          const bx = startX + i * stepW;
          ctx.fillStyle = 'rgba(12, 16, 14, 0.82)';
          ctx.strokeStyle = b.c;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.arc(bx, by, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.font = '10px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#fff';
          ctx.fillText(b.ic, bx, by + 0.5);
          if (b.n) {
            ctx.font = 'bold 8px sans-serif';
            ctx.fillStyle = b.c;
            ctx.fillText(String(b.n), bx + 6, by + 5);
          }
        }
        ctx.restore();
      }
    }

    // 2.5 Update & draw overhead charge / cast / enemy-windup progress bars
    const completedBars = [];
    for (const bar of pendingBarActions) {
      bar.elapsed += speedMult;
      const pct = Math.min(1, bar.elapsed / bar.duration);
      const u = battle.units.find(x => x.id === bar.unitId && x.alive);
      if (u) {
        const vp = visPos.get(u.id) || hexToPixel(u.col, u.row, 0);
        const bx = vp.x - 36;
        const by = vp.y - 62;
        ctx.save();
        ctx.fillStyle = 'rgba(15, 18, 16, 0.88)';
        ctx.fillRect(bx, by, 72, 9);
        ctx.fillStyle = bar.color;
        ctx.fillRect(bx + 1, by + 1, 70 * pct, 7);
        ctx.strokeStyle = '#fffbe6';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, by, 72, 9);
        ctx.fillStyle = bar.color;
        ctx.font = 'bold 10.5px "Microsoft JhengHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(bar.label, vp.x, by - 4);
        ctx.restore();
      }
      if (bar.elapsed >= bar.duration) completedBars.push(bar);
    }
    if (completedBars.length > 0) {
      pendingBarActions = pendingBarActions.filter(b => b.elapsed < b.duration);
      for (const cb of completedBars) cb.onComplete();
    }

    // Persistent Wind Shadow Decoy (412 疾風踏歌・風影換位: glowing cyan silhouette at origin tile)
    for (const u of battle.units || []) {
      if (!u.alive || !u.windShadowCoord) continue;
      const wt = currentMap.tiles.get(coordKey(u.windShadowCoord));
      if (!wt) continue;
      const wp = hexToPixel(wt.col, wt.row, wt.height || 0);
      const bob = Math.sin(now * 0.008) * 3;
      ctx.save();
      ctx.strokeStyle = 'rgba(94, 234, 212, 0.88)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(wp.x, wp.y + 8, 17, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (u.sprite && !spriteCache.has(u.sprite)) preloadSprite(u.sprite);
      const img = spriteCache.get(u.sprite);
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.globalAlpha = 0.52;
        ctx.filter = 'hue-rotate(140deg) brightness(1.5)';
        ctx.drawImage(img, wp.x - 26, wp.y - 42 + bob, 52, 52);
      } else {
        ctx.fillStyle = 'rgba(94, 234, 212, 0.55)';
        ctx.beginPath();
        ctx.arc(wp.x, wp.y - 10 + bob, 13, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ccfbf1';
      ctx.font = 'bold 9.5px "Microsoft JhengHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('風影', wp.x, wp.y - 44 + bob);
      ctx.restore();
    }

    // Persistent Earthen Hand Grip (408 大地抓握: rocky fingers clutching rooted target)
    for (const u of battle.units || []) {
      if (!u.alive || !(u.root > 0) || !(u.earthGraspTurns > 0)) continue;
      const vp = visPos.get(u.id) || hexToPixel(u.col, u.row, currentMap.tiles.get(coordKey(u.coord))?.height || 0);
      ctx.save();
      for (const [bx, midX, tipX, h] of [[-15, -17, -7, 24], [-6, -7, -2, 28], [6, 7, 2, 28], [15, 17, 7, 24]]) {
        ctx.beginPath();
        ctx.moveTo(vp.x + bx - 3, vp.y + 11);
        ctx.lineTo(vp.x + midX - 2, vp.y + 11 - h * 0.55);
        ctx.lineTo(vp.x + tipX, vp.y + 11 - h);
        ctx.lineTo(vp.x + midX + 2, vp.y + 11 - h * 0.55);
        ctx.lineTo(vp.x + bx + 3, vp.y + 11);
        ctx.closePath();
        ctx.fillStyle = 'rgba(146, 64, 14, 0.88)';
        ctx.fill();
        ctx.strokeStyle = '#fcd34d';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Persistent Turret Base (407 重座砲台: steel-gold grounded pedestal under turret stance units)
    for (const u of battle.units || []) {
      if (!u.alive || u.stance !== 'turret') continue;
      const vp = visPos.get(u.id) || hexToPixel(u.col, u.row, currentMap.tiles.get(coordKey(u.coord))?.height || 0);
      ctx.save();
      traceHex(vp.x, vp.y + 4, HEX_R * 0.72);
      ctx.fillStyle = 'rgba(120, 113, 108, 0.42)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.90)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(vp.x, vp.y + 6, 20, 9, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.75)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    }

    // Unified activeChannel Visual Rings (converge / stance_ring / aim_zone)
    for (const u of battle.units || []) {
      if (!u.alive) continue;
      if (typeof battle.syncUnitChannel === 'function') battle.syncUnitChannel(u);
      const ch = u.activeChannel;
      if (!ch) continue;
      const vp = visPos.get(u.id) || hexToPixel(u.col, u.row, currentMap.tiles.get(coordKey(u.coord))?.height || 0);
      ctx.save();
      ctx.strokeStyle = ch.color || '#38bdf8';
      if (ch.vfxMode === 'converge') {
        const pulse = (now * 0.0025) % 1;
        const r = 28 - pulse * 14;
        ctx.globalAlpha = 0.25 + pulse * 0.65;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.ellipse(vp.x, vp.y + 6, r, r * 0.48, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ch.vfxMode === 'aim_zone') {
        const rot = now * 0.002;
        ctx.translate(vp.x, vp.y + 6);
        ctx.globalAlpha = 0.82;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.ellipse(0, 0, 23, 11, 0, rot, rot + Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        const rot = now * 0.0016;
        ctx.translate(vp.x, vp.y + 6);
        ctx.globalAlpha = 0.78;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.ellipse(0, 0, 22, 10, 0, rot, rot + Math.PI * 1.45);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Persistent Flame Blade Weapon Aura (419 炎鎧魔劍: flickering fiery weapon tongues + rising embers)
    for (const u of battle.units || []) {
      if (!u.alive || !(u.flameBladeTurns > 0)) continue;
      const vp = visPos.get(u.id) || hexToPixel(u.col, u.row, currentMap.tiles.get(coordKey(u.coord))?.height || 0);
      const wx = vp.x + 12;
      const wy = vp.y - 16;
      ctx.save();
      // Glowing fire aura around weapon blade
      const flick = Math.sin(now * 0.018 + (u.col || 0)) * 2.5;
      ctx.fillStyle = 'rgba(234, 88, 12, 0.52)';
      ctx.beginPath();
      ctx.moveTo(wx - 4, wy + 8);
      ctx.quadraticCurveTo(wx + 8 + flick, wy - 4, wx + 4, wy - 16 - flick * 0.6);
      ctx.quadraticCurveTo(wx - 5, wy - 5, wx - 4, wy + 8);
      ctx.fill();
      ctx.fillStyle = 'rgba(254, 240, 138, 0.88)';
      ctx.beginPath();
      ctx.moveTo(wx - 1.5, wy + 5);
      ctx.quadraticCurveTo(wx + 4 + flick * 0.6, wy - 3, wx + 2, wy - 11 - flick * 0.4);
      ctx.quadraticCurveTo(wx - 2.5, wy - 3, wx - 1.5, wy + 5);
      ctx.fill();
      // 3 rising ember sparks from the blazing weapon
      for (let i = 0; i < 3; i++) {
        const ep = ((now * 0.0022 + i * 0.33) % 1);
        const ex = wx + Math.sin(now * 0.008 + i * 2.1) * 5;
        const ey = wy + 4 - ep * 24;
        ctx.fillStyle = i === 0 ? `rgba(254, 249, 195, ${(1 - ep) * 0.95})` : `rgba(251, 146, 60, ${(1 - ep) * 0.9})`;
        ctx.beginPath();
        ctx.arc(ex, ey, 2.0 * (1 - ep * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Persistent Shield Aura (animated energy bubble on every alive unit with shield > 0)
    for (const u of battle.units || []) {
      if (!u.alive || !(u.shield > 0)) continue;
      const vp = visPos.get(u.id) || hexToPixel(u.col, u.row, currentMap.tiles.get(coordKey(u.coord))?.height || 0);
      const pulse = 0.85 + 0.15 * Math.sin(now * 0.005 + (u.col || 0));
      const isOverload = (u.overloadShieldMax || 0) > 0;
      const rad = 25 * (0.97 + 0.03 * Math.sin(now * 0.004));
      ctx.save();
      ctx.translate(vp.x, vp.y - 10);
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.fillStyle = isOverload ? `rgba(250, 204, 21, ${(0.18 * pulse).toFixed(3)})` : `rgba(56, 189, 248, ${(0.15 * pulse).toFixed(3)})`;
      ctx.fill();
      ctx.strokeStyle = isOverload ? `rgba(253, 224, 71, ${(0.82 * pulse).toFixed(3)})` : `rgba(125, 211, 252, ${(0.78 * pulse).toFixed(3)})`;
      ctx.lineWidth = isOverload ? 2.2 : 1.7;
      ctx.stroke();
      const spin = now * 0.0022;
      ctx.strokeStyle = isOverload ? 'rgba(254, 249, 195, 0.92)' : 'rgba(224, 242, 254, 0.88)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(0, 0, rad + 2.5, spin, spin + 0.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, rad + 2.5, spin + Math.PI, spin + Math.PI + 0.9);
      ctx.stroke();
      ctx.restore();
    }

    // Persistent Magnetic Twin-Star Arc (411 磁極雙星: red-blue crackling arc between Pole A & Pole B)
    for (const owner of battle.units || []) {
      if (!owner.magneticLink) continue;
      const ua = battle.units.find(u => u.id === owner.magneticLink.aId && u.alive);
      const ub = battle.units.find(u => u.id === owner.magneticLink.bId && u.alive);
      if (!ua || !ub) continue;
      const va = visPos.get(ua.id) || hexToPixel(ua.col, ua.row, currentMap.tiles.get(coordKey(ua.coord))?.height || 0);
      const vb = visPos.get(ub.id) || hexToPixel(ub.col, ub.row, currentMap.tiles.get(coordKey(ub.coord))?.height || 0);
      const p1 = { x: va.x, y: va.y - 12 };
      const p2 = { x: vb.x, y: vb.y - 12 };
      const grad = ctx.createLinearGradient(p1.x, p1.y, p2.x, p2.y);
      grad.addColorStop(0, '#38bdf8');
      grad.addColorStop(1, '#ec4899');
      const dx = p2.x - p1.x, dy = p2.y - p1.y, len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      for (let i = 1; i < 6; i++) {
        const f = i / 6;
        const zig = Math.sin(now * 0.02 + i * 2.1) * 7;
        ctx.lineTo(p1.x + dx * f + nx * zig, p1.y + dy * f + ny * zig);
      }
      ctx.lineTo(p2.x, p2.y);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.restore();
    }

    // Persistent Mind's Eye (417 心眼) sightline & rotating cyan-silver lock-on crosshair
    for (const me of battle.units || []) {
      if (!me.alive || !(me.mindEyeTurns > 0) || !me.mindEyeTargetId) continue;
      const mt = battle.units.find(u => u.id === me.mindEyeTargetId && u.alive);
      if (!mt) continue;
      const p1 = visPos.get(me.id) || hexToPixel(me.col, me.row, currentMap.tiles.get(coordKey(me.coord))?.height || 0);
      const p2 = visPos.get(mt.id) || hexToPixel(mt.col, mt.row, currentMap.tiles.get(coordKey(mt.coord))?.height || 0);
      ctx.save();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.58)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y - 14);
      ctx.lineTo(p2.x, p2.y - 14);
      ctx.stroke();
      ctx.setLineDash([]);
      const rot = now * 0.0028;
      ctx.translate(p2.x, p2.y - 14);
      ctx.rotate(rot);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, 21, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 15, Math.sin(a) * 15);
        ctx.lineTo(Math.cos(a) * 26, Math.sin(a) * 26);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Persistent Scapegoat Links (409 代罪羔羊: golden-amber tether from martyr to all allies)
    for (const sg of battle.units || []) {
      if (!sg.alive || !sg.scapegoatActive) continue;
      const vc = visPos.get(sg.id) || hexToPixel(sg.col, sg.row, currentMap.tiles.get(coordKey(sg.coord))?.height || 0);
      for (const al of battle.units) {
        if (!al.alive || al.faction !== sg.faction || al.id === sg.id) continue;
        const vt = visPos.get(al.id) || hexToPixel(al.col, al.row, currentMap.tiles.get(coordKey(al.coord))?.height || 0);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(vc.x, vc.y - 12);
        ctx.lineTo(vt.x, vt.y - 12);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.42)';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(254, 243, 199, 0.85)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 5]);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Persistent Soul Link Beam (406 靈魂連結: continuous glowing tether between linked units)
    for (const lk of battle.soulLinks || []) {
      const c = battle.units.find(u => u.id === lk.casterId && u.alive);
      const t = battle.units.find(u => u.id === lk.targetId && u.alive);
      if (!c || !t) continue;
      const vc = visPos.get(c.id) || hexToPixel(c.col, c.row, currentMap.tiles.get(coordKey(c.coord))?.height || 0);
      const vt = visPos.get(t.id) || hexToPixel(t.col, t.row, currentMap.tiles.get(coordKey(t.coord))?.height || 0);
      const p1 = { x: vc.x, y: vc.y - 12 };
      const p2 = { x: vt.x, y: vt.y - 12 };
      const dx = p2.x - p1.x, dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const wave = Math.sin(now * 0.006) * 8;
      const mx = (p1.x + p2.x) * 0.5 + nx * wave;
      const my = (p1.y + p2.y) * 0.5 + ny * wave;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.quadraticCurveTo(mx, my, p2.x, p2.y);
      ctx.strokeStyle = 'rgba(244, 114, 182, 0.45)';
      ctx.lineWidth = 5.5;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(251, 207, 232, 0.92)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      const t1 = (now * 0.0012) % 1;
      const t2 = (1 - t1);
      for (const pt of [t1, t2]) {
        const bx = (1 - pt) * (1 - pt) * p1.x + 2 * (1 - pt) * pt * mx + pt * pt * p2.x;
        const by = (1 - pt) * (1 - pt) * p1.y + 2 * (1 - pt) * pt * my + pt * pt * p2.y;
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(bx, by, 3.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 3. VFX, delayed HP syncs & floating popups (VFX strikes first -> then HP drops & damage pops!)
    if (pendingHpSyncs.length > 0) {
      const stillPending = [];
      for (const s of pendingHpSyncs) {
        s.delay -= speedMult;
        if (s.delay <= 0) visHp.set(s.unitId, s.hp);
        else stillPending.push(s);
      }
      pendingHpSyncs = stillPending;
    }
    for (const u of battle.units || []) {
      if (!pendingHpSyncs.some(s => s.unitId === u.id)) visHp.set(u.id, u.hp);
    }
    vfx.updateAndDraw(ctx, speedMult);
    for (const pop of popups) {
      if ((pop.delay || 0) > 0) {
        pop.delay -= speedMult;
        continue;
      }
      pop.y -= 0.7 * speedMult;
      pop.ttl -= speedMult;
      ctx.save();
      ctx.globalAlpha = Math.max(0, pop.ttl / pop.maxTtl);
      ctx.font = 'bold 13px "Microsoft JhengHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 3;
      ctx.strokeText(pop.text, pop.x, pop.y);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }
    popups = popups.filter(p => p.ttl > 0);
  }
  requestAnimationFrame(drawFrame);
}

function setMode(m) {
  mode = m;
  document.getElementById('modeCast').classList.toggle('active', m === 'cast');
  document.getElementById('modeSpawn').classList.toggle('active', m === 'spawn');
  document.getElementById('modeTeleport').classList.toggle('active', m === 'teleport');
}

function bindEvents() {
  document.getElementById('modeCast').addEventListener('click', () => setMode('cast'));
  document.getElementById('modeSpawn').addEventListener('click', () => setMode('spawn'));
  document.getElementById('modeTeleport').addEventListener('click', () => setMode('teleport'));
  document.getElementById('btnBackMain').addEventListener('click', () => { location.href = 'index.html'; });
  document.getElementById('mapSelect').addEventListener('change', e => loadMapAndInit(e.target.value));
  document.getElementById('btnSpeed').addEventListener('click', () => {
    speedMult = speedMult === 1 ? 2 : speedMult === 2 ? 4 : 1;
    document.getElementById('btnSpeed').textContent = `⏩ 速度 ${speedMult}×`;
  });
  document.getElementById('btnEnemyWalk').addEventListener('click', () => commandEnemyDummiesWalk(2));
  document.getElementById('btnEnemyAttack').addEventListener('click', () => commandEnemyDummyCastAtHero());
  document.getElementById('btnEnemyAuto').addEventListener('click', () => {
    enemyAutoDrill = !enemyAutoDrill;
    const btn = document.getElementById('btnEnemyAuto');
    btn.textContent = enemyAutoDrill ? '🔁 敵方演練：開' : '🔁 敵方演練：關';
    btn.classList.toggle('active', enemyAutoDrill);
    if (enemyAutoTimer) { clearInterval(enemyAutoTimer); enemyAutoTimer = null; }
    if (enemyAutoDrill) {
      let tick = 0;
      enemyAutoTimer = setInterval(() => {
        if (tick % 2 === 0) commandEnemyDummiesWalk(1);
        else commandEnemyDummyCastAtHero();
        tick++;
      }, 2200);
    }
  });
  document.getElementById('btnResetHero').addEventListener('click', () => {
    const h = getHeroUnit();
    if (!h) return;
    h.hp = h.maxHp; h.curMp = h.maxMp; h.ap = 100; h.cds = {}; h.shield = 0; h.stance = null;
    battle.log('🔄 測試員已補滿血魔、AP (100/100) 與重置全部冷卻。');
    renderRightPanels();
  });
  document.getElementById('btnClearZones').addEventListener('click', () => {
    if (!battle) return;
    battle.groundZones = [];
    battle.groundObjects = [];
    for (const tile of currentMap.tiles.values()) {
      if (tile._tempWallExpires) {
        tile.terrain = tile._origTerrain || 'plain';
        tile.height = tile._origHeight || 0;
        delete tile._tempWallExpires;
      }
    }
    battle.log('🧹 已清除場上所有持續場地、物件與臨時障礙壁。');
    renderRightPanels();
  });
  document.getElementById('btnResetDummies').addEventListener('click', () => {
    if (!battle) return;
    battle.units = battle.units.filter(u => u.id === 'sandbox_hero');
    battle.log('🗑️ 已清空場上全部假人。');
    renderRightPanels();
  });
  document.getElementById('btnHealDummies').addEventListener('click', () => {
    if (!battle) return;
    for (const u of battle.units) {
      if (u.id !== 'sandbox_hero' && u.alive) { u.hp = u.maxHp; u.shield = 0; }
    }
    renderRightPanels();
  });
  document.getElementById('btnSaveSnap').addEventListener('click', saveSandboxSnapshot);
  document.getElementById('btnClearLog').addEventListener('click', () => {
    if (battle) battle.logs = [];
    castHistory = [];
    renderRightPanels();
  });
  document.getElementById('btnMaxStats').addEventListener('click', () => {
    for (const k of ['STR', 'AGI', 'CON', 'PER', 'MAG', 'CHA']) document.getElementById(`st${k}`).value = 100;
    rebuildHeroDerived(true);
  });
  document.getElementById('btnClearKs').addEventListener('click', () => {
    selectedKeystones.clear();
    renderKeystones();
    rebuildHeroDerived(false);
  });
  document.getElementById('btnCastSelfNow').addEventListener('click', () => {
    const h = getHeroUnit();
    if (!h) return;
    const t = currentMap.tiles.get(coordKey(h.coord));
    if (t) castSelectedSkillAt(t);
  });
  document.getElementById('btnQuickSpawnRow').addEventListener('click', () => {
    const preset = document.getElementById('dummyPreset').value;
    for (const [c, r] of [[7, 5], [7, 6], [7, 7]]) {
      const t = currentMap.tiles.get(coordKey(offsetToCube(c, r)));
      if (t && t.terrain !== 'wall' && !battle.units.some(u => u.alive && u.col === c && u.row === r)) {
        battle.units.push(createDummyUnit(preset, c, r));
      }
    }
    renderRightPanels();
  });
  document.getElementById('btnQuickSpawnAlly').addEventListener('click', () => {
    const h = getHeroUnit();
    if (!h) return;
    const cands = [
      [h.col - 1, h.row], [h.col, h.row + 1], [h.col, h.row - 1],
      [h.col - 1, h.row + 1], [h.col - 1, h.row - 1], [h.col + 1, h.row + 1],
    ];
    for (const [c, r] of cands) {
      const t = currentMap.tiles.get(coordKey(offsetToCube(c, r)));
      if (t && t.terrain !== 'wall' && !battle.units.some(u => u.alive && u.col === c && u.row === r)) {
        const d = createDummyUnit('ally_dummy', c, r);
        battle.units.push(d);
        battle.log(`💚 於 (${c}, ${r}) 生成友軍假人 ${d.name}（殘血 40%，可測治療／護盾／連線）。`);
        renderRightPanels();
        return;
      }
    }
  });

  for (const id of ['stSTR', 'stAGI', 'stCON', 'stPER', 'stMAG', 'stCHA', 'weaponSelect', 'armorSelect']) {
    document.getElementById(id).addEventListener('change', () => rebuildHeroDerived(true));
  }
  document.getElementById('skillSearch').addEventListener('input', renderSkillList);

  canvas.addEventListener('mousemove', e => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const px = (e.clientX - rect.left) * scaleX;
    const py = (e.clientY - rect.top) * scaleY;
    hoverHex = pixelToHex(px, py);
    document.getElementById('hoverCoordBadge').textContent = hoverHex
      ? `格位：(${hoverHex.col}, ${hoverHex.row})｜${hoverHex.terrain} (H=${hoverHex.height || 0})`
      : '格位：--';
  });

  canvas.addEventListener('click', () => {
    if (!hoverHex) return;
    if (mode === 'cast') castSelectedSkillAt(hoverHex);
    else if (mode === 'spawn') spawnOrRemoveDummyAt(hoverHex);
    else if (mode === 'teleport') teleportHeroTo(hoverHex);
  });

  canvas.addEventListener('contextmenu', e => {
    e.preventDefault();
    if (hoverHex) teleportHeroTo(hoverHex);
  });
}

async function boot() {
  const res = await fetch('data/skills/all_90_skills.json');
  allSkills = (await res.json()).skills || [];
  renderSkillList();
  renderSelectedSkillInfo();
  renderKeystones();
  bindEvents();
  await loadMapAndInit('map_campfire_rest');
  requestAnimationFrame(drawFrame);
}

boot();
