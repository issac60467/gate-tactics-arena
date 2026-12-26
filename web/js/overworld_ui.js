/**
 * overworld_ui.js — Standalone UI & Duplex Controller for L4 Overworld Crystal Ball
 * Bridges overworld_engine.js cleanly into web/index.html & web/js/app.js with minimal invasive hooks.
 */

import {
  generateOverworldState,
  stepOverworldHours,
  calcVisionRadius,
  calcSquadEncumbrance,
  calcExpeditionPackPreview,
  EXPEDITION_CARRY_CAPS,
  calcWearIndex,
  startTentCamp,
  useTeleportBeacon,
  teleportSquadToRestPoint,
  returnFromUnlockedRestPoint,
  buildOverworldBattleEncounter,
  buildOverworldCombatSnapshot,
  resolvePendingDecision,
  finishSquadBattle,
  settleExpeditionReturnToInfirmary,
  switchFocusedSquad,
  tickRedAlertBanner,
  acceptRedAlertBanner,
  findHexPath,
  hexDistance,
} from './overworld_engine.js';

import { GATE_CRYSTAL_ENERGY } from './forge_engine.js';
import {
  PixelSpriteAtlas,
  PixelParticleSystem,
  preparePixelContext,
  drawWarmLightGlow,
} from './pixel_renderer.js';

const pixelAtlas = new PixelSpriteAtlas();
const miniParticles = new PixelParticleSystem(64);
pixelAtlas.loadManifest('data/pixel_sprite_manifest.json');

let owConfig = null;
let demoConfig = null;
let loadedEvents = [];
let world = null;
let bridge = null;
let expeditionDispatched = false;
let speedMult = 1;
let manualLock1x = false;
let brakeToastTimer = 0;
let isLyingInBed = false;
let godEye = false;
let renderedDecisionRef = null;
let renderedRestBoxHtml = '';
let renderedSquadTabsHtml = '';
let renderedRumorHtml = '';
let renderedMemberHtml = '';
let renderedLogHtml = '';
let stashedGuildSupplies = { tents: 0, beacons: 0 };
let rafStarted = false;
let lastTs = performance.now();
let owSnapSaveAccum = 0;

function exportOverworldSnapshot() {
  if (!world) return null;
  const sq = world.squads?.[0];
  const discoveredKeys = [];
  const clearedOutpostKeys = [];
  for (const [k, t] of world.tiles.entries()) {
    if (t.discovered) discoveredKeys.push(k);
    if (t.landmark === 'outpost' && t.outpostCleared) clearedOutpostKeys.push(k);
  }
  return {
    v: 3,
    seed: world.seed,
    expeditionDispatched: Boolean(expeditionDispatched && sq && sq.state !== 'returned'),
    day: world.day || 1,
    hour: world.hour || 6,
    totalHours: world.totalHours || 0,
    discoveredKeys,
    clearedOutpostKeys,
    unlockedRestPoints: [...(world.unlockedRestPoints || [])],
    clearedFloorBossBands: [...(world.clearedFloorBossBands || [])],
    squad: sq ? {
      q: sq.q,
      r: sq.r,
      s: sq.s,
      state: sq.state === 'in_battle' ? 'idle' : sq.state,
      policy: sq.policy || 'gather_and_push',
      autoExplore: Boolean(sq.autoExplore),
      autoReturnOnFullOrTired: Boolean(sq.autoReturnOnFullOrTired),
      inventory: {
        potions: sq.inventory?.potions ?? 4,
        beacons: sq.inventory?.beacons ?? 1,
        tents: sq.inventory?.tents ?? 2,
        fruits: sq.inventory?.fruits ?? 0,
        crystals: { ...(sq.inventory?.crystals || { T1: 0, T2: 0 }) },
      },
      members: (sq.members || []).map((m) => ({
        id: m.id,
        stamina: m.stamina,
        trauma: m.trauma || 0,
      })),
    } : null,
  };
}

function restoreOverworldSnapshot(snap) {
  if (!snap || snap.v !== 3 || typeof snap.seed !== 'number' || !owConfig) return false;
  try {
    world = generateOverworldState(snap.seed, owConfig, [buildSquadFromGuildBridge()]);
    world.eventPool = loadedEvents;
    world.enableInteractiveMonsterDecision = true;
    world.inTown = true;
    world.day = Number(snap.day || 1);
    world.hour = Number(snap.hour || 6);
    world.totalHours = Number(snap.totalHours || 0);
    world.unlockedRestPoints = Array.isArray(snap.unlockedRestPoints) ? [...snap.unlockedRestPoints] : [];
    world.clearedFloorBossBands = Array.isArray(snap.clearedFloorBossBands) ? [...snap.clearedFloorBossBands] : [];
    for (const k of snap.discoveredKeys || []) {
      const t = world.tiles.get(k);
      if (t) t.discovered = true;
    }
    for (const k of snap.clearedOutpostKeys || []) {
      const t = world.tiles.get(k);
      if (t && t.landmark === 'outpost') t.outpostCleared = true;
    }
    const sq = world.squads?.[0];
    if (sq && snap.squad) {
      sq.q = Number(snap.squad.q || 0);
      sq.r = Number(snap.squad.r || 0);
      sq.s = Number(snap.squad.s ?? -(sq.q + sq.r));
      sq.state = snap.squad.state || 'idle';
      sq.policy = snap.squad.policy || 'gather_and_push';
      sq.autoExplore = Boolean(snap.squad.autoExplore);
      sq.autoReturnOnFullOrTired = Boolean(snap.squad.autoReturnOnFullOrTired);
      if (snap.squad.inventory) {
        sq.inventory = {
          potions: snap.squad.inventory.potions ?? 4,
          beacons: snap.squad.inventory.beacons ?? 1,
          tents: snap.squad.inventory.tents ?? 2,
          fruits: snap.squad.inventory.fruits ?? 0,
          crystals: { ...(snap.squad.inventory.crystals || { T1: 0, T2: 0 }) },
        };
      }
      const mById = new Map((snap.squad.members || []).map((x) => [x.id, x]));
      for (const m of sq.members || []) {
        const saved = mById.get(m.id);
        if (saved) {
          if (typeof saved.stamina === 'number') m.stamina = saved.stamina;
          if (typeof saved.trauma === 'number') m.trauma = saved.trauma;
        }
      }
    }
    expeditionDispatched = Boolean(snap.expeditionDispatched && sq && sq.state !== 'returned');
    return true;
  } catch {
    return false;
  }
}

// Interactive Overworld Camera (Pan + Zoom, default zoomed-in 2.35x on squad)
const owCam = {
  zoom: 2.35,
  panX: 0,
  panY: 0,
  initialized: false,
  dragging: false,
  dragMoved: false,
  startX: 0,
  startY: 0,
  origPanX: 0,
  origPanY: 0,
};

function getBaseHexSize(canvas) {
  return Math.max(11, Math.min(canvas.width / 54, canvas.height / 40));
}

function centerCameraOnSquad(canvas) {
  if (!canvas || !world) return;
  const sq = getFocusedSquad();
  if (!sq) return;
  const size = getBaseHexSize(canvas) * owCam.zoom;
  const worldX = size * Math.sqrt(3) * (sq.q + sq.r / 2);
  const worldY = size * (3 / 2) * sq.r;
  owCam.panX = canvas.width * 0.44 - worldX;
  owCam.panY = canvas.height * 0.56 - worldY;
  owCam.initialized = true;
}

function ensureCameraControlsUi() {
  const canvas = document.getElementById('owHexCanvas');
  if (!canvas || !canvas.parentElement) return;
  const parent = canvas.parentElement;
  if (getComputedStyle(parent).position === 'static') {
    parent.style.position = 'relative';
  }
  if (!document.getElementById('owHexHoverTip')) {
    const tip = document.createElement('div');
    tip.id = 'owHexHoverTip';
    tip.style.cssText = 'display:none;position:absolute;z-index:15;pointer-events:none;max-width:250px;padding:7px 10px;background:rgba(12,17,26,0.94);border:1.5px solid #58a6ff;border-radius:7px;color:#e6edf7;font-size:11.5px;line-height:1.5;box-shadow:0 4px 16px rgba(0,0,0,0.65);';
    parent.appendChild(tip);
  }
  if (document.getElementById('owCamCtrlBar')) return;
  const ctrl = document.createElement('div');
  ctrl.id = 'owCamCtrlBar';
  ctrl.style.cssText = 'position:absolute;left:10px;bottom:10px;z-index:12;display:flex;align-items:center;gap:4px;padding:4px 7px;background:rgba(14,19,28,0.86);border:1px solid #415370;border-radius:6px;font-size:11px;color:#cbd5e1;';
  ctrl.innerHTML = `
    <button id="btnOwZoomOut" class="pixel-btn sm" style="padding:1px 6px;" title="縮小視角">➖</button>
    <button id="btnOwZoomIn" class="pixel-btn sm" style="padding:1px 6px;" title="放大六角格">➕</button>
    <button id="btnOwCenterSq" class="pixel-btn sm gold" style="padding:1px 7px;" title="鏡頭回到小隊">🎯 聚焦小隊</button>
    <span style="color:#94a3b8;font-size:10.5px;margin-left:3px;">拖曳平移｜滾輪縮放</span>
  `;
  parent.appendChild(ctrl);
  ctrl.querySelector('#btnOwZoomIn')?.addEventListener('click', () => {
    owCam.zoom = Math.min(3.6, +(owCam.zoom + 0.35).toFixed(2));
    centerCameraOnSquad(canvas);
    renderCanvases();
  });
  ctrl.querySelector('#btnOwZoomOut')?.addEventListener('click', () => {
    owCam.zoom = Math.max(0.95, +(owCam.zoom - 0.35).toFixed(2));
    centerCameraOnSquad(canvas);
    renderCanvases();
  });
  ctrl.querySelector('#btnOwCenterSq')?.addEventListener('click', () => {
    centerCameraOnSquad(canvas);
    renderCanvases();
  });
}

function syncSpeedButtons() {
  const effective = (!expeditionDispatched || world?.pausedReason || world?.pendingDecision) ? 0 : speedMult;
  document.querySelectorAll('[data-ow-speed]').forEach((b) => {
    b.classList.toggle('gold', Number(b.dataset.owSpeed) === effective);
  });
}

function setOverworldSpeed(nextSpeed) {
  speedMult = Number(nextSpeed);
  if (speedMult > 0 && world && !world.pendingDecision) {
    world.pausedReason = null;
  }
  syncSpeedButtons();
}

function showBrakeToast(msg, durationSec = 5.5) {
  const el = document.getElementById('owBrakeToast');
  if (!el) return;
  el.textContent = msg;
  el.style.display = 'block';
  brakeToastTimer = durationSec;
}

function hasActiveVisibleThreat(sq) {
  if (!world || !sq || !owConfig) return false;
  const rad = calcVisionRadius(sq, owConfig);
  for (const mon of world.monsters || []) {
    if (mon.alive && hexDistance(sq, mon) <= 2) return true;
  }
  for (const npc of world.npcGuilds || []) {
    if (npc.relation < 0 && hexDistance(sq, npc) <= Math.min(3, rad)) return true;
  }
  return false;
}

function tryActivateCruiseSpeed(sq) {
  if (manualLock1x || world?.pendingDecision || world?.pausedReason) return;
  const cruiseSpd = Number(owConfig?.time?.world_map_cruise?.default_cruise_speed ?? 8);
  if (!hasActiveVisibleThreat(sq)) {
    setOverworldSpeed(cruiseSpd);
  }
}

function buildSquadFromGuildBridge() {
  const { starters = [], bench = [] } = bridge.getActiveSquad();
  const toMember = (u, role, idx) => ({
    id: u.id || `ow_m_${idx}`,
    name: u.name || `隊員${idx + 1}`,
    role,
    baseStats: { ...(u.baseStats || u.stats || { STR: 25, AGI: 25, CON: 25, PER: 25, MAG: 20, CHA: 20 }) },
    effStats: { ...(u.effectiveStats || u.baseStats || u.stats || { STR: 25, AGI: 25, CON: 25, PER: 25, MAG: 20, CHA: 20 }) },
  });
  const members = [
    ...starters.map((u, i) => toMember(u, 'main', i)),
    ...bench.map((u, i) => toMember(u, 'reserve', i + starters.length)),
  ];
  const potionCount = Math.min(
    EXPEDITION_CARRY_CAPS.potions,
    bridge?.getExpeditionPotionCount ? bridge.getExpeditionPotionCount() : 4
  );
  const supplies = bridge?.getGuildSupplies?.() || { tents: 2, beacons: 1 };
  const carryTents = Math.min(EXPEDITION_CARRY_CAPS.tents, Math.max(0, Number(supplies.tents || 0)));
  const carryBeacons = Math.min(EXPEDITION_CARRY_CAPS.beacons, Math.max(0, Number(supplies.beacons || 0)));
  stashedGuildSupplies = {
    tents: Math.max(0, Number(supplies.tents || 0) - carryTents),
    beacons: Math.max(0, Number(supplies.beacons || 0) - carryBeacons),
  };
  return {
    id: 'sq_main',
    name: '遠征主力隊',
    policy: 'gather_and_push',
    standingOrder: 'evade_first',
    members,
    inventory: { potions: potionCount, beacons: carryBeacons, tents: carryTents, fruits: 0, crystals: { T1: 0, T2: 0 } },
  };
}

function calcCollectedEnergy(crystals = {}) {
  let total = 0;
  for (const [k, qty] of Object.entries(crystals)) {
    const t = Number(String(k).replace('T', '')) || 1;
    total += (GATE_CRYSTAL_ENERGY[t] || 1) * Math.max(0, Number(qty || 0));
  }
  return total;
}

function getFocusedSquad() {
  if (!world) return null;
  return world.squads.find((s) => s.id === world.focusedSquadId) || world.squads[0];
}

function hexToPixel(canvas, q, r) {
  const size = getBaseHexSize(canvas) * owCam.zoom;
  return {
    x: owCam.panX + size * Math.sqrt(3) * (q + r / 2),
    y: owCam.panY + size * (3 / 2) * r,
    size,
  };
}

function drawHex(ctx, cx, cy, size, fill, stroke, opts = {}) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 30);
    const px = cx + size * Math.cos(a);
    const py = cy + size * Math.sin(a);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (opts.bevel && size >= 16) {
    // Subtle top-left bevel highlight for refined tabletop depth
    ctx.save();
    ctx.strokeStyle = opts.inVis ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 3; i <= 5; i++) {
      const a = (Math.PI / 180) * (60 * i - 30);
      const px = cx + (size - 1.5) * Math.cos(a);
      const py = cy + (size - 1.5) * Math.sin(a);
      if (i === 3) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = opts.lineWidth || (size >= 22 ? 1.15 : 0.75);
    ctx.stroke();
  }
}

function drawHexMicroDetail(ctx, x, y, size, q, r, bandId, blocked) {
  if (size < 18) return;
  const h = Math.abs((q * 73856093) ^ (r * 19349663)) % 100;
  if (blocked) {
    ctx.fillStyle = 'rgba(15,20,28,0.55)';
    ctx.fillRect(Math.round(x - size * 0.25), Math.round(y - size * 0.12), Math.round(size * 0.5), Math.round(size * 0.24));
    ctx.fillStyle = 'rgba(148,163,184,0.22)';
    ctx.fillRect(Math.round(x - size * 0.2), Math.round(y - size * 0.14), Math.round(size * 0.35), 2);
    return;
  }
  if (h < 38) {
    // Subtle grass / moss / crystal dust speckles
    ctx.fillStyle = bandId === 'F1' ? 'rgba(134,239,172,0.18)'
      : bandId === 'F2' ? 'rgba(167,243,208,0.15)'
      : bandId === 'F3' ? 'rgba(216,180,254,0.16)'
      : 'rgba(251,146,60,0.16)';
    const ox = ((h % 7) - 3) * (size * 0.12);
    const oy = (((h >> 2) % 5) - 2) * (size * 0.12);
    ctx.fillRect(Math.round(x + ox), Math.round(y + oy), 2, 3);
    ctx.fillRect(Math.round(x + ox + 3), Math.round(y + oy + 1), 2, 2);
  }
}

function drawTinyPillLabel(ctx, text, x, y, bg = 'rgba(12,17,26,0.82)', fg = '#f1f5f9') {
  ctx.font = 'bold 10px sans-serif';
  const w = Math.min(92, ctx.measureText(text).width + 10);
  ctx.fillStyle = bg;
  ctx.fillRect(Math.round(x - w / 2), Math.round(y - 9), Math.round(w), 14);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.fillText(text, Math.round(x), Math.round(y + 2));
  ctx.textAlign = 'left';
}

function renderCanvases() {
  const modal = document.getElementById('overworldModal');
  if (!world || !modal || !modal.classList.contains('open')) return;
  const hexCanvas = document.getElementById('owHexCanvas');
  const miniCanvas = document.getElementById('owMiniCanvas');
  if (!hexCanvas) return;

  if (hexCanvas.width !== hexCanvas.clientWidth || hexCanvas.height !== hexCanvas.clientHeight) {
    hexCanvas.width = hexCanvas.clientWidth || 720;
    hexCanvas.height = hexCanvas.clientHeight || 480;
    if (!owCam.initialized) centerCameraOnSquad(hexCanvas);
  }
  if (!owCam.initialized) centerCameraOnSquad(hexCanvas);
  ensureCameraControlsUi();

  const ctx = hexCanvas.getContext('2d');
  preparePixelContext(ctx);
  // Rich deep atmospheric background gradient
  const bgGrad = ctx.createRadialGradient(
    hexCanvas.width * 0.45, hexCanvas.height * 0.5, 40,
    hexCanvas.width * 0.5, hexCanvas.height * 0.5, Math.max(hexCanvas.width, hexCanvas.height) * 0.8
  );
  bgGrad.addColorStop(0, '#141c28');
  bgGrad.addColorStop(1, '#090d14');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, hexCanvas.width, hexCanvas.height);

  const pulsePhase = performance.now() * 0.004;
  const sq = getFocusedSquad();
  const rad = calcVisionRadius(sq, owConfig);
  const bandColor = Object.fromEntries(owConfig.map.bands.map((b) => [b.id, b.color]));

  for (const tile of world.tiles.values()) {
    const { x, y, size } = hexToPixel(hexCanvas, tile.q, tile.r);
    // Viewport culling for fast 60 FPS even at high zoom
    if (x < -size * 2 || x > hexCanvas.width + size * 2 || y < -size * 2 || y > hexCanvas.height + size * 2) {
      continue;
    }
    const inVis = hexDistance(sq, tile) <= rad;
    const demoEv = bridge?.getDemoMilestoneState?.();
    const isHardFog = Boolean(demoConfig?.demo_mode) && tile.d >= Number(demoConfig?.hard_fog_wall_distance ?? 19);
    const isStage1LockedF2 = Boolean(demoConfig?.demo_mode) && !demoEv?.stage1UnlockedF2 && tile.d > Number(demoConfig?.max_distance_stage1 ?? 9) && !isHardFog;
    let fill = '#0f141e';
    let stroke = '#1c2536';
    if (isHardFog) {
      fill = '#1a1026';
      stroke = '#42225e';
    } else if (isStage1LockedF2) {
      fill = '#181a2c';
      stroke = '#383d60';
    } else if (tile.discovered || godEye) {
      fill = tile.blocked
        ? '#1a2029'
        : tile.isTrail
        ? (tile.bandId === 'F1' ? '#4a5a44' : '#535846')
        : (bandColor[tile.bandId] || '#2c3d38');
      stroke = inVis ? (tile.isTrail ? '#8ea378' : '#63806f') : '#263242';
    }
    const isF1Border = tile.d === Number(demoConfig?.max_distance_stage1 ?? 13);
    const isF2Border = tile.d === Number(demoConfig?.max_distance_stage2 ?? 20);
    if (isF1Border && !tile.discovered && !godEye) {
      stroke = 'rgba(250,204,21,0.52)';
    } else if (isF2Border && !tile.discovered && !godEye) {
      stroke = 'rgba(192,132,252,0.55)';
    }
    drawHex(ctx, x, y, size * 0.95, fill, stroke, {
      bevel: !isHardFog && (tile.discovered || godEye),
      inVis,
      lineWidth: (isF1Border || isF2Border) ? 1.8 : undefined,
    });

    if (!isHardFog && (tile.discovered || godEye)) {
      drawHexMicroDetail(ctx, x, y, size, tile.q, tile.r, tile.bandId, tile.blocked);
      if (!inVis && !godEye) {
        drawHex(ctx, x, y, size * 0.95, 'rgba(8,13,24,0.48)', null);
      }
      const spSz = Math.max(16, Math.round(size * 1.38));
      if (tile.landmark === 'gate_entrance') {
        drawWarmLightGlow(ctx, x, y, size * 1.15, 'rgba(56,189,248,0.32)', pulsePhase);
        pixelAtlas.drawSprite(ctx, 'gate_portal', x, y, spSz, { pulsePhase });
        if (size >= 22) drawTinyPillLabel(ctx, '界門入口', x, y + size * 0.62, 'rgba(15,23,42,0.85)', '#7dd3fc');
      } else if (tile.landmark === 'public_rest') {
        drawWarmLightGlow(ctx, x, y, size * 1.2, 'rgba(251,146,60,0.38)', pulsePhase);
        pixelAtlas.drawSprite(ctx, 'campfire_rest', x, y, spSz, { pulsePhase });
        if (size >= 22) drawTinyPillLabel(ctx, `${tile.bandId}休息處`, x, y + size * 0.62, 'rgba(42,24,10,0.88)', '#fde68a');
      } else if (tile.landmark === 'outpost') {
        if (!tile.outpostCleared) {
          drawWarmLightGlow(ctx, x, y, size * 1.35, 'rgba(236,72,153,0.45)', pulsePhase * 1.8);
          pixelAtlas.drawSprite(ctx, 'monster_frenzied', x, y, Math.round(spSz * 1.1), { pulsePhase });
          if (size >= 22) drawTinyPillLabel(ctx, '異變前哨', x, y + size * 0.62, 'rgba(74,14,46,0.9)', '#fbcfe8');
        } else {
          ctx.fillStyle = '#7ee787';
          ctx.font = `bold ${Math.max(11, Math.round(size * 0.5))}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText('✓', x, y + 5);
          ctx.textAlign = 'left';
        }
      } else if (tile.landmark === 'floor_boss' || tile.landmark === 'area_boss') {
        const bKey = tile.landmark === 'area_boss' ? 'area_boss' : 'monster_boss';
        drawWarmLightGlow(ctx, x, y, size * 1.45, 'rgba(255,196,61,0.48)', pulsePhase * 1.5);
        pixelAtlas.drawSprite(ctx, bKey, x, y, Math.round(spSz * 1.18), { pulsePhase });
        if (size >= 22) drawTinyPillLabel(ctx, tile.landmark === 'area_boss' ? '區王巢穴' : `${tile.bandId}守門層主`, x, y + size * 0.64, 'rgba(66,32,6,0.92)', '#fde047');
      } else if (tile.resourceNode && tile.resourceNode.cooldownHours <= 0) {
        const rn = tile.resourceNode;
        const cKey = rn.richnessId === 'motherlode'
          ? 'crystal_motherlode'
          : rn.crystalTier === 'T2'
          ? 'crystal_t2'
          : 'crystal_t1';
        const cSz = Math.max(14, Math.round(size * (rn.richnessId === 'motherlode' ? 1.35 : 1.05)));
        if (inVis && rn.richnessId === 'motherlode') {
          drawWarmLightGlow(ctx, x, y, size * 1.1, 'rgba(250,204,21,0.34)', pulsePhase * 1.6);
        }
        pixelAtlas.drawSprite(ctx, cKey, x, y, cSz, { pulsePhase, shadow: false });
      }
    }
  }

  if (sq.path?.length) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,224,115,0.75)';
    ctx.lineWidth = Math.max(2, Math.round(owCam.zoom * 1.2));
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    const p0 = hexToPixel(hexCanvas, sq.q, sq.r);
    ctx.moveTo(p0.x, p0.y);
    let lastP = p0;
    for (const st of sq.path) {
      const p = hexToPixel(hexCanvas, st.q, st.r);
      ctx.lineTo(p.x, p.y);
      lastP = p;
    }
    ctx.stroke();
    ctx.setLineDash([]);
    // Target beacon ring
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(lastP.x, lastP.y, 7 + Math.sin(pulsePhase * 2.5) * 2.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  for (const mon of world.monsters) {
    if (!mon.alive || (!godEye && hexDistance(sq, mon) > rad)) continue;
    const { x, y, size } = hexToPixel(hexCanvas, mon.q, mon.r);
    const mKey = mon.frenzied ? 'monster_frenzied' : 'monster_normal';
    const mSz = Math.max(16, Math.round(size * (mon.frenzied ? 1.48 : 1.25)));
    if (mon.chasingSquadId) {
      drawWarmLightGlow(ctx, x, y, size * 1.15, 'rgba(239,68,68,0.52)', pulsePhase * 3);
    }
    pixelAtlas.drawSprite(ctx, mKey, x, y, mSz, { pulsePhase });
    if (mon.chasingSquadId && size >= 18) {
      drawTinyPillLabel(ctx, '❗追擊', x, y - size * 0.68, 'rgba(153,27,27,0.92)', '#fef2f2');
    }
    if (mon.state === 'in_battle') {
      drawWarmLightGlow(ctx, x, y, size * 1.2, 'rgba(255,159,28,0.55)', pulsePhase * 2);
    }
  }
  for (const g of world.npcGuilds) {
    if (!godEye && hexDistance(sq, g) > rad) continue;
    const { x, y, size } = hexToPixel(hexCanvas, g.q, g.r);
    pixelAtlas.drawSprite(ctx, 'squad_npc', x, y, Math.max(16, Math.round(size * 1.38)), { tint: g.color, pulsePhase });
    if (size >= 22) drawTinyPillLabel(ctx, g.name.slice(0, 5), x, y + size * 0.62, 'rgba(15,23,42,0.85)', '#cbd5e1');
  }

  const sp = hexToPixel(hexCanvas, sq.q, sq.r);
  drawWarmLightGlow(ctx, sp.x, sp.y, sp.size * 1.25, 'rgba(56,189,248,0.34)', pulsePhase);
  pixelAtlas.drawSprite(ctx, 'squad_player', sp.x, sp.y, Math.max(18, Math.round(sp.size * 1.55)), { pulsePhase });
  if (sp.size >= 20) drawTinyPillLabel(ctx, '🚩 遠征隊', sp.x, sp.y + sp.size * 0.65, 'rgba(12,45,72,0.9)', '#bae6fd');

  // Floating Ecological Zone Labels (F1 / F2 / F3-F4) — pure macro borders, zero landmark spoilers!
  const demoEvLbl = bridge?.getDemoMilestoneState?.();
  const zoneMarkers = [
    { col: 5, row: 5, text: '🌿 F1 密林外圍', bg: 'rgba(20,45,35,0.86)', fg: '#86efac' },
    { col: 12, row: 12, text: demoEvLbl?.stage1UnlockedF2 ? '⚔️ F2 密林入侵帶（已解鎖）' : '🔒 F2 密林入侵帶（破 F1 層主解鎖）', bg: 'rgba(28,32,56,0.88)', fg: '#c7d2fe' },
    { col: 18, row: 17, text: '🌫️ F3 腐化林界（正式版開放）', bg: 'rgba(42,18,58,0.86)', fg: '#e9d5ff' },
    { col: 24, row: 23, text: '🔥 F4 黑樹核心（區王禁區）', bg: 'rgba(66,20,30,0.86)', fg: '#fca5a5' },
  ];
  for (const zm of zoneMarkers) {
    const r = -zm.row;
    const q = zm.col + Math.floor(zm.row / 2);
    const p = hexToPixel(hexCanvas, q, r);
    if (p.x > -80 && p.x < hexCanvas.width + 80 && p.y > -40 && p.y < hexCanvas.height + 40) {
      drawTinyPillLabel(ctx, zm.text, p.x, p.y, zm.bg, zm.fg);
    }
  }

  const miniWrap = document.getElementById('owMiniOverlay');
  if (miniWrap && miniCanvas) {
    if (sq.miniMap) {
      miniWrap.style.display = 'flex';
      document.getElementById('owMiniTitle').textContent = `小地圖：${sq.actionLabel}`;
      miniCanvas.width = miniCanvas.clientWidth || 290;
      miniCanvas.height = miniCanvas.clientHeight || 190;
      const mctx = miniCanvas.getContext('2d');
      preparePixelContext(mctx);
      mctx.clearRect(0, 0, miniCanvas.width, miniCanvas.height);
      mctx.fillStyle = '#141e28';
      mctx.fillRect(0, 0, miniCanvas.width, miniCanvas.height);
      // Subtle pixel-tiled floor grid
      mctx.strokeStyle = 'rgba(255,255,255,0.035)';
      mctx.lineWidth = 1;
      for (let gx = 0; gx < miniCanvas.width; gx += 16) {
        mctx.beginPath(); mctx.moveTo(gx, 0); mctx.lineTo(gx, miniCanvas.height); mctx.stroke();
      }
      for (let gy = 0; gy < miniCanvas.height; gy += 16) {
        mctx.beginPath(); mctx.moveTo(0, gy); mctx.lineTo(miniCanvas.width, gy); mctx.stroke();
      }
      const cx = miniCanvas.width / 2;
      const cy = miniCanvas.height / 2;
      const centerSprite = sq.state === 'camping' ? 'tent_camp' : sq.state === 'resting_public' ? 'campfire_rest' : 'crystal_t1';
      pixelAtlas.drawSprite(mctx, centerSprite, cx, cy, 32, { pulsePhase });
      if (Math.random() < 0.25) {
        miniParticles.spawn({
          x: cx + (Math.random() - 0.5) * 14,
          y: cy - 6,
          vx: (Math.random() - 0.5) * 8,
          vy: -12 - Math.random() * 14,
          size: 2,
          color: sq.state === 'camping' || sq.state === 'resting_public' ? '#fb923c' : '#79c0ff',
          life: 0.7 + Math.random() * 0.5,
        });
      }
      miniParticles.update(0.016);
      miniParticles.render(mctx);

      for (const a of sq.miniMap.actors) {
        const ax = Math.round(a.x * miniCanvas.width);
        const ay = Math.round(a.y * miniCanvas.height);
        const aSprite = a.role === 'main' ? 'actor_main' : 'actor_reserve';
        pixelAtlas.drawSprite(mctx, aSprite, ax, ay, 22, { glow: false });
        mctx.fillStyle = '#e6edf7';
        mctx.font = '10px sans-serif';
        mctx.fillText(a.name.slice(0, 5), ax - 12, ay - 14);
        if (a.bubble) {
          mctx.fillStyle = 'rgba(10,14,22,0.84)';
          mctx.fillRect(Math.max(4, ax - 52), Math.max(4, ay + 12), 120, 15);
          mctx.fillStyle = '#9be9a8';
          mctx.fillText(a.bubble.slice(0, 13), Math.max(8, ax - 48), Math.max(15, ay + 23));
        }
      }
    } else {
      miniWrap.style.display = 'none';
    }
  }
}

function buildEncounterIntelHtml(decision, sq) {
  const target = decision.watcher || decision.npcGuild || decision.monsterEntity || decision.landmarkChallenge || null;
  if (!target) return '';

  const isNpc = Boolean(decision.npcGuild || decision.watcher?.type === 'npc_guild');
  // NPC rival guilds use PR Office intel capability; wild monsters / outposts / bosses strictly use expedition squad PER!
  let intelLv = 1;
  if (isNpc) {
    intelLv = Math.max(1, Math.min(4, Number(bridge?.getPrIntelTier?.() || 1)));
  } else {
    const maxPer = sq?.members?.length
      ? Math.max(...sq.members.map((m) => Number(m.effStats?.PER ?? m.baseStats?.PER ?? 0)), 0)
      : 30;
    intelLv = maxPer >= 80 ? 4 : maxPer >= 55 ? 3 : maxPer >= 35 ? 2 : 1;
  }
  const isFrenzied = Boolean(target.frenzied || /狂化/.test(target.name || ''));
  const isBoss = Boolean(target.kind === 'floor_boss' || target.kind === 'area_boss' || target.landmark === 'floor_boss');
  const isOutpost = Boolean(target.kind === 'outpost' || target.landmark === 'outpost');

  const count = isNpc ? 5 : isBoss ? 5 : isOutpost ? 5 : isFrenzied ? 5 : 4;
  const bandId = target.bandId || 'F1';
  const baseStatEst = bandId === 'F4' ? 255 : bandId === 'F3' ? 215 : bandId === 'F2' ? 180 : 148;
  const powerEst = Math.round(baseStatEst * (isBoss ? 1.25 : isFrenzied ? 1.15 : isOutpost ? 1.12 : 1.0));
  const myAvgPower = sq?.members?.length
    ? Math.round(sq.members.slice(0, 5).reduce((a, m) => a + Object.values(m.baseStats || {}).reduce((s, v) => s + Number(v || 0), 0), 0) / Math.min(5, sq.members.length))
    : 150;
  const ratio = powerEst / Math.max(80, myAvgPower);
  const threatLabel = ratio >= 1.18 ? '🔴 極度危險' : ratio >= 0.98 ? '🟠 勢均力敵' : '🟢 相對可控';
  const hpPctEst = Math.round(Number(target.hpPct ?? (isNpc ? 88 : 100)));

  if (intelLv <= 1) {
    return `
      <div style="font-size:11.5px;color:#cbd5e1;line-height:1.6;">
        <div>👥 預估規模：約 <b>${count}</b> 個單位</div>
        <div>⚠️ 威脅直覺：<b>${threatLabel}</b></div>
        <div style="color:#8b9bb4;margin-top:4px;">（前方被迷霧遮蔽，只能隱約辨認輪廓與人數，素質與技能皆為 <b>???</b>）</div>
      </div>
    `;
  }

  if (intelLv === 2) {
    return `
      <div style="font-size:11.5px;color:#cbd5e1;line-height:1.6;">
        <div>🏷️ 目標識別：<b>${target.name || (isNpc ? '敵對冒險團' : '裂隙魔物群')}</b>（約 <b>${count}</b> 名）</div>
        <div>⚠️ 威脅評估：<b>${threatLabel}</b>${isFrenzied ? ' ｜ 🔥 偵測到【狂化】氣息' : ''}${isBoss ? ' ｜ 👑 霸主威壓' : ''}</div>
        <div>📊 預估單體均能：約 <b>${powerEst - 15} ～ ${powerEst + 15}</b></div>
        <div style="color:#8b9bb4;margin-top:4px;">（個別成員詳細素質與招式尚未看清…）</div>
      </div>
    `;
  }

  // Tier 3 & 4: unit-level breakdown (Tier 4 adds exact stats & skills)
  const roles = isNpc
    ? [
        { name: `${(target.name || '敵團').slice(0, 4)}・先鋒`, role: '重裝前排', hp: Math.round(powerEst * 2.5), main: 'STR/CON', skill: '破甲重擊／堅守' },
        { name: `${(target.name || '敵團').slice(0, 4)}・突擊`, role: '近戰輸出', hp: Math.round(powerEst * 2.1), main: 'STR/AGI', skill: '旋風斬／突進' },
        { name: `${(target.name || '敵團').slice(0, 4)}・游俠`, role: '遠程狙擊', hp: Math.round(powerEst * 1.9), main: 'AGI/PER', skill: '貫穿箭／獵殺' },
        { name: `${(target.name || '敵團').slice(0, 4)}・秘術`, role: '元素法師', hp: Math.round(powerEst * 1.8), main: 'MAG/PER', skill: '奧術脈衝／元素轟擊' },
        { name: `${(target.name || '敵團').slice(0, 4)}・支援`, role: '治癒輔助', hp: Math.round(powerEst * 1.95), main: 'MAG/CHA', skill: '聖光治癒／淨化術' },
      ]
    : [
        { name: isBoss ? '守門層主本體' : (isFrenzied ? '狂化領頭怪' : '前排魔獸'), role: isBoss ? '霸主首領' : '狂暴突擊', hp: Math.round(powerEst * (isBoss ? 3.8 : 2.3)), main: 'STR/CON', skill: '猛衝撞擊／破勢重擊' },
        { name: '裂隙獵手', role: '高速繞背', hp: Math.round(powerEst * 1.85), main: 'AGI/PER', skill: '毒牙撕咬／側翼突襲' },
        { name: '腐林投擲者', role: '中程干擾', hp: Math.round(powerEst * 1.75), main: 'PER/MAG', skill: '毒刺齊射／緩速' },
        { name: '裂隙幼獸', role: '側翼協戰', hp: Math.round(powerEst * 1.65), main: 'AGI/STR', skill: '群體撲擊' },
      ].slice(0, count);

  const unitRows = roles.map((u) => `
    <div style="display:flex;justify-content:space-between;gap:6px;padding:3px 0;border-bottom:1px dashed rgba(148,163,184,0.2);">
      <span><b>${u.name}</b> <small style="color:#94a3b8;">[${u.role}]</small></span>
      <span style="color:#fde68a;">HP ~${u.hp}${intelLv >= 4 ? ` ｜ ${u.main} ｜ ${u.skill}` : ''}</span>
    </div>
  `).join('');

  return `
    <div style="font-size:11.5px;color:#cbd5e1;line-height:1.55;">
      <div style="margin-bottom:4px;">🏷️ <b>${target.name || '敵方隊伍'}</b> ｜ ${threatLabel} ｜ 預估剩餘血量 <b>${hpPctEst}%</b>${intelLv >= 4 ? ` ｜ 均能 ~${powerEst}` : ''}</div>
      ${unitRows}
    </div>
  `;
}

function renderSidebarAndBanner() {
  if (!world) return;
  const sq = getFocusedSquad();

  // Floating 10-second Red Alert Banner when player is back in Guild Hall
  const banner = document.getElementById('overworldRedAlertBar');
  if (banner) {
    if (world.redAlertBanner && world.inTown) {
      banner.style.display = 'flex';
      document.getElementById('owRedAlertText').textContent =
        `🔴 ${world.redAlertBanner.title}（${Math.ceil(world.redAlertBanner.remainingRealSec)}s 後${world.redAlertBanner.isCritical && !world.autoHandleAllAlerts ? '強制凍結' : '保底自動處理'}）`;
    } else {
      banner.style.display = 'none';
    }
  }

  const modal = document.getElementById('overworldModal');
  if (!modal || !modal.classList.contains('open')) return;
  syncSpeedButtons();

  const hh = String(Math.floor(world.hour)).padStart(2, '0');
  const mm = String(Math.floor((world.hour % 1) * 60)).padStart(2, '0');
  const maxH = Number(owConfig?.time?.expedition_max_hours ?? 48);
  const leftH = Math.max(0, maxH - Number(sq.expeditionElapsedHours || 0));
  document.getElementById('owClockText').textContent = `第 ${world.day} 天 ${hh}:${mm} ｜ ⏳座標剩餘 ${leftH.toFixed(1)}h/${maxH}h`;
  document.getElementById('owStateBadge').textContent = sq.actionLabel || (sq.state === 'returned' ? '已返城' : '大地圖行軍中');
  const enc = calcSquadEncumbrance(sq, owConfig);
  document.getElementById('owEncText').textContent = `${enc.totalWeight}/${enc.totalCap}（${enc.tier.label}）`;
  document.getElementById('owInvText').textContent =
    `藥水 ${sq.inventory.potions}/15 ｜ 信標 ${sq.inventory.beacons} ｜ 帳篷 ${sq.inventory.tents} ｜ 結晶 T1×${sq.inventory.crystals.T1 || 0} T2×${sq.inventory.crystals.T2 || 0}`;
  const campBtn = document.getElementById('btnOwCamp');
  if (campBtn) {
    campBtn.textContent = `⛺ 紮營（庫存帳篷 ${sq.inventory.tents || 0}）`;
    campBtn.disabled = !expeditionDispatched || (sq.inventory.tents || 0) <= 0;
  }
  const beaconBtn = document.getElementById('btnOwBeacon');
  if (beaconBtn) {
    beaconBtn.textContent = `🌀 信標回程（庫存信標 ${sq.inventory.beacons || 0}）`;
    beaconBtn.disabled = !expeditionDispatched || (sq.inventory.beacons || 0) <= 0;
  }
  const retGateBtn = document.getElementById('btnOwReturnGate');
  if (retGateBtn) {
    retGateBtn.disabled = !expeditionDispatched || sq.state === 'returned';
  }

  const restBox = document.getElementById('owRestTeleportBox');
  if (restBox) {
    const curKey = `${sq.q},${sq.r}`;
    const onUnlockedRest = world.unlockedRestPoints.includes(curKey);
    const isJammedHere = sq.jammedRestKey === curKey && Number(sq.jammedRestHours || 0) > 0;
    const btns = [];
    if (onUnlockedRest && sq.state !== 'returned') {
      if (isJammedHere) {
        btns.push(`<button class="pixel-btn sm" disabled title="遭敵對公會篝火背刺干擾，擊退敵方或等待消散後恢復">🔒 傳送陣遭干擾封鎖中</button>`);
      } else {
        btns.push(`<button class="pixel-btn gold sm" data-ow-rest-return="1">🏠 從休息處免費返城</button>`);
      }
    }
    for (const rk of world.unlockedRestPoints) {
      if (rk === curKey && sq.state !== 'returned') continue;
      const rt = world.tiles.get(rk);
      if (rt) {
        btns.push(`<button class="pixel-btn sm" data-ow-rest-tp="${rk}">🏛️ 傳送至 ${rt.bandId} 休息處</button>`);
      }
    }
    const restHtml = btns.length
      ? btns.join('')
      : '<span style="font-size:11px;color:#7f90a8;">（首次踏上 F1/F2/F3 公用休息處即可解鎖雙向免費傳送）</span>';
    if (restHtml !== renderedRestBoxHtml) {
      renderedRestBoxHtml = restHtml;
      restBox.innerHTML = restHtml;
    }
  }

  const sqTabs = document.getElementById('owSquadTabs');
  if (sqTabs) {
    const tabsHtml = world.squads
      .map((s) => `<button class="pixel-btn sm ${s.id === world.focusedSquadId ? 'gold' : ''}" data-ow-sqtab="${s.id}">${s.name}</button>`)
      .join('');
    if (tabsHtml !== renderedSquadTabsHtml) {
      renderedSquadTabsHtml = tabsHtml;
      sqTabs.innerHTML = tabsHtml;
    }
  }

  const rumorHtml = world.rumors
    .map((r) => `<div style="padding:3px 6px;border-left:3px solid #d29922;background:#1c2433;margin-bottom:4px;font-size:11.5px;">${r}</div>`)
    .join('');
  if (rumorHtml !== renderedRumorHtml) {
    renderedRumorHtml = rumorHtml;
    document.getElementById('owRumorBox').innerHTML = rumorHtml;
  }
  const memberHtml = sq.members
    .map((m) => {
      const w = calcWearIndex(m, owConfig);
      const col = w.tierId === 'good' ? '#3fb950' : w.tierId === 'tired' ? '#d29922' : '#f85149';
      const bfTxt = w.battleFatigue > 0 ? `|久戰疲勞${w.battleFatigue}層` : '';
      return `<div style="display:flex;justify-content:space-between;font-size:11.5px;margin:2px 0;"><span>${m.name}</span><span style="color:${col}">${w.label}(負荷${w.wear}|精${m.stamina}/${m.staminaMax}|傷${m.trauma}${bfTxt})</span></div>`;
    })
    .join('');
  if (memberHtml !== renderedMemberHtml) {
    renderedMemberHtml = memberHtml;
    document.getElementById('owMemberList').innerHTML = memberHtml;
  }
  const logHtml = world.logs.slice(0, 24).map((l) => `<div>${l}</div>`).join('');
  if (logHtml !== renderedLogHtml) {
    renderedLogHtml = logHtml;
    document.getElementById('owLogList').innerHTML = logHtml;
  }

  // Encounter decision modal (only rebuild when pendingDecision ref changes!)
  const decBox = document.getElementById('owDecisionBackdrop');
  if (world.pendingDecision) {
    decBox.style.display = 'flex';
    if (renderedDecisionRef !== world.pendingDecision) {
      renderedDecisionRef = world.pendingDecision;
      const d = world.pendingDecision;
      document.getElementById('owDecTitle').textContent =
        d.title
          ? d.title
          : d.type === 'exploration_event'
          ? `✨ 界門奇遇：${d.eventObj?.title || '未知事件'}`
          : d.type === 'witness_battle'
          ? `目擊交戰：${d.npcGuild.name}（不可中途亂入）`
          : d.type === 'post_battle_ambush'
          ? `戰後黃雀在後：${d.watcher.name}`
          : `公會遭遇：${d.npcGuild.name}（先手：${d.initiator === 'player' ? '我方' : '對方'}）`;
      document.getElementById('owDecBody').textContent =
        d.body
          ? d.body
          : d.type === 'exploration_event'
          ? (d.eventObj?.story || '')
          : d.intel
          ? `PER 迷霧識破：${d.intel.scouted ? `成功（${d.intel.hpLabel}／${d.intel.lootLabel}）` : '未識破（???）'}`
          : '對方正在場外等待戰果！';
      const actEl = document.getElementById('owDecActions');
      actEl.innerHTML = '';

      // Optional expandable Enemy Intel button (no meta "PR Tier X" text shown!)
      const hasCombatTarget = ['post_battle_ambush', 'npc_encounter', 'witness_battle', 'campfire_dilemma', 'monster_encounter', 'landmark_challenge'].includes(d.type);
      if (hasCombatTarget) {
        const intelBtn = document.createElement('button');
        intelBtn.className = 'pixel-btn sm';
        intelBtn.style.cssText = 'width:100%;margin-bottom:4px;border-color:#58a6ff;color:#bae6fd;background:#162436;';
        intelBtn.textContent = d.type === 'post_battle_ambush' ? '🔍 查看埋伏敵方情報' : '🔍 查看敵方情報';
        const intelPanel = document.createElement('div');
        intelPanel.style.cssText = 'display:none;padding:8px 10px;margin-bottom:6px;background:rgba(10,16,26,0.9);border:1px solid #3b5578;border-radius:6px;text-align:left;';
        intelPanel.innerHTML = buildEncounterIntelHtml(d, sq);
        intelBtn.onclick = () => {
          const open = intelPanel.style.display === 'block';
          intelPanel.style.display = open ? 'none' : 'block';
          intelBtn.textContent = open
            ? (d.type === 'post_battle_ambush' ? '🔍 查看埋伏敵方情報' : '🔍 查看敵方情報')
            : '▲ 收合敵方情報';
        };
        actEl.appendChild(intelBtn);
        actEl.appendChild(intelPanel);
      }

      for (const opt of d.options) {
        const b = document.createElement('button');
        b.className = 'pixel-btn';
        b.style.width = '100%';
        b.textContent = opt.label;
        b.onclick = () => {
          const ambushCtb = d.ambushPreview?.ctbBonus || 0;
          const res = resolvePendingDecision(world, opt.id, owConfig);
          renderedDecisionRef = null;
          if (res?.enteredBattle && bridge?.launchRealBattle) {
            document.getElementById('overworldModal').classList.remove('open');
            world.inTown = false;
            const encSpec = res.landmarkChallenge
              ? buildOverworldBattleEncounter(world, sq, res.landmarkChallenge, world._rngState)
              : res.monsterEntity
              ? buildOverworldBattleEncounter(world, sq, res.monsterEntity, world._rngState)
              : res.campfireBattle
              ? buildOverworldBattleEncounter(world, sq, res.campfireBattle, world._rngState)
              : res.eventBattle
              ? {
                  kind: res.eventBattle.kind,
                  enemyHpPct: res.eventBattle.enemyHpPct || 100,
                  statMult: 1.0,
                  rewardMult: 1.2,
                  floor: 1,
                  enemyIds: ['mon_boar', 'mon_cat', 'enemy_oathwood_pup', 'mon_axolotl'],
                }
              : buildOverworldBattleEncounter(world, sq, { ...(d.npcGuild || d.watcher || {}), robbedNpcGuild: opt.id === 'ambush' || opt.id === 'lay_ambush' }, world._rngState);
            const effAllyCtb = typeof res.allyCtbBonus === 'number' ? res.allyCtbBonus : (d.initiator === 'player' ? ambushCtb : 0);
            const effEnemyCtb = typeof res.enemyCtbBonus === 'number'
              ? res.enemyCtbBonus
              : (Number(d.enemyAmbushCtb || 0) > 0 ? Number(d.enemyAmbushCtb) : (d.initiator === 'npc' ? ambushCtb : 0));
            bridge.launchRealBattle({
              squadId: sq.id,
              label: res.landmarkChallenge?.label || res.monsterEntity?.name || res.campfireBattle?.name || res.eventBattle?.label || d.npcGuild?.name || d.watcher?.name || '界門遭遇戰',
              allyCtbBonus: effAllyCtb,
              enemyCtbBonus: effEnemyCtb,
              floor: encSpec.floor || 1,
              encounterSpec: encSpec,
              memberSnapshots: buildOverworldCombatSnapshot(sq, owConfig),
            });
          } else if (sq.state === 'returned') {
            handleSquadReturned(sq);
          } else {
            if (speedMult === 0) setOverworldSpeed(1);
            if (sq.autoExplore || (sq.path && sq.path.length > 0)) {
              tryActivateCruiseSpeed(sq);
            }
          }
          renderSidebarAndBanner();
        };
        actEl.appendChild(b);
      }
    }
  } else {
    renderedDecisionRef = null;
    decBox.style.display = 'none';
  }
}

function renderDispatchStagingBar() {
  const modal = document.getElementById('overworldModal');
  if (!modal) return;
  let bar = document.getElementById('owDispatchStagingBar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'owDispatchStagingBar';
    bar.style.cssText = 'display:none;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:8px 14px;background:linear-gradient(90deg,#2a1f12,#3d2b14);border-bottom:2px solid #cfa04c;color:#ffe8a3;font-size:12.5px;flex-shrink:0;';
    const card = modal.querySelector('.modal-card');
    if (card) card.insertBefore(bar, card.firstChild);
    else modal.appendChild(bar);
  }
  if (!expeditionDispatched) {
    const active = bridge?.getActiveSquad?.() || { starters: [], bench: [] };
    const stCnt = (active.starters || []).length;
    const bnCnt = (active.bench || []).length;
    const sup = bridge?.getGuildSupplies?.() || { tents: 2, beacons: 1 };
    const previewSq = buildSquadFromGuildBridge();
    const packPrev = owConfig ? calcExpeditionPackPreview(previewSq, owConfig) : null;
    const headroomHtml = packPrev
      ? (packPrev.spillToStarters
          ? `<span style="color:#facc15;font-weight:bold;">⚠️ 補給已超出後備 70% 輕裝線 ${packPrev.spillWeight}kg，將溢出至主力 5 人！</span>`
          : `<span style="color:#86efac;">📦 後備輕裝淨空餘量：<b>${packPrev.remainingForCrystals}kg</b>（約可裝 <b>${packPrev.estT1Crystals}</b> 顆 T1 結晶）</span>`)
      : '';
    bar.style.display = 'flex';
    bar.innerHTML = `
      <div>
        🏠 <b>遠征隊在公會待命</b>｜庫存：⛺${sup.tents} 🌀${sup.beacons}（單趟上限：藥水${EXPEDITION_CARRY_CAPS.potions}／帳篷${EXPEDITION_CARRY_CAPS.tents}／信標${EXPEDITION_CARRY_CAPS.beacons}）
        <div style="font-size:11.5px;margin-top:2px;">${headroomHtml}</div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
        <button id="btnOwGuildBuyTent" class="pixel-btn sm">🛒 館內補帳篷(8能)</button>
        <button id="btnOwGuildBuyBeacon" class="pixel-btn sm">🛒 館內補信標(25能)</button>
        <button id="btnOwConfirmDispatch" class="pixel-btn sm gold" ${stCnt < 5 ? 'disabled' : ''}>🚀 正式派遣遠征隊出發（${stCnt}+${bnCnt}）</button>
      </div>
    `;
    bar.querySelector('#btnOwGuildBuyTent')?.addEventListener('click', () => {
      if (!bridge?.spendMaterials?.(8)) { alert('公會結晶能量不足（需 8 能）！'); return; }
      const cur = bridge?.getGuildSupplies?.() || { tents: 2, beacons: 1 };
      bridge?.setGuildSupplies?.({ tents: cur.tents + 1, beacons: cur.beacons });
      if (world?.squads?.[0]) world.squads[0].inventory.tents = cur.tents + 1;
      renderDispatchStagingBar();
      renderSidebarAndBanner();
    });
    bar.querySelector('#btnOwGuildBuyBeacon')?.addEventListener('click', () => {
      if (!bridge?.spendMaterials?.(25)) { alert('公會結晶能量不足（需 25 能）！'); return; }
      const cur = bridge?.getGuildSupplies?.() || { tents: 2, beacons: 1 };
      bridge?.setGuildSupplies?.({ tents: cur.tents, beacons: cur.beacons + 1 });
      if (world?.squads?.[0]) world.squads[0].inventory.beacons = cur.beacons + 1;
      renderDispatchStagingBar();
      renderSidebarAndBanner();
    });
    bar.querySelector('#btnOwConfirmDispatch')?.addEventListener('click', () => {
      if (stCnt < 5) return;
      world = generateOverworldState(Date.now() & 0xfffffff, owConfig, [buildSquadFromGuildBridge()]);
      world.eventPool = loadedEvents;
      world.enableInteractiveMonsterDecision = true;
      world.inTown = false;
      const demoEvNow = bridge?.getDemoMilestoneState?.();
      world.autoExploreMaxD = demoConfig?.demo_mode
        ? (demoEvNow?.stage1UnlockedF2 ? Number(demoConfig.max_distance_stage2 ?? 20) : Number(demoConfig.max_distance_stage1 ?? 13))
        : (owConfig?.map?.sector_r_max || 41);
      world.autoHandleAllAlerts = Boolean(document.getElementById('btnOwAutoAll')?.checked);
      const sq0 = world.squads?.[0];
      if (sq0) {
        sq0.policy = document.getElementById('selOwPolicy')?.value || 'gather_and_push';
        sq0.autoExplore = Boolean(document.getElementById('chkOwAutoExplore')?.checked);
        sq0.autoReturnOnFullOrTired = Boolean(document.getElementById('chkOwAutoReturn')?.checked);
      }
      expeditionDispatched = true;
      setOverworldSpeed(1);
      if (sq0?.autoExplore) tryActivateCruiseSpeed(sq0);
      world.logs.unshift(`🚀【正式派遣】遠征小隊（${stCnt} 主力＋${bnCnt} 後備）已離開公會本館，踏入界門裂隙！`);
      bridge?.saveOverworldSnapshot?.(exportOverworldSnapshot());
      renderDispatchStagingBar();
      renderCanvases();
      renderSidebarAndBanner();
    });
  } else {
    bar.style.display = 'none';
  }
}

function handleSquadReturned(sq) {
  expeditionDispatched = false;
  const collectedCrystals = { ...(sq.inventory.crystals || {}) };
  const collectedFruits = Math.max(0, Number(sq.inventory.fruits || 0));
  // Return any remaining unused tents & beacons + stashed guild storage back to guild storage
  bridge?.setGuildSupplies?.({
    tents: Math.max(0, Number(sq.inventory.tents || 0)) + Math.max(0, Number(stashedGuildSupplies.tents || 0)),
    beacons: Math.max(0, Number(sq.inventory.beacons || 0)) + Math.max(0, Number(stashedGuildSupplies.beacons || 0)),
  });
  stashedGuildSupplies = { tents: 0, beacons: 0 };
  const energy = calcCollectedEnergy(collectedCrystals);
  const summary = settleExpeditionReturnToInfirmary(sq);
  sq.inventory.crystals = { T1: 0, T2: 0 };
  sq.inventory.fruits = 0;
  if (bridge?.onReturnToGuild) {
    bridge.onReturnToGuild(energy, summary, collectedCrystals, collectedFruits);
  }
  bridge?.saveOverworldSnapshot?.(exportOverworldSnapshot());
  renderDispatchStagingBar();
}

function tickLoop(now) {
  const dtSec = Math.min(0.1, (now - lastTs) / 1000);
  lastTs = now;
  if (brakeToastTimer > 0) {
    brakeToastTimer = Math.max(0, brakeToastTimer - dtSec);
    if (brakeToastTimer === 0) {
      const el = document.getElementById('owBrakeToast');
      if (el) el.style.display = 'none';
    }
  }
  if (world && owConfig) {
    if (world.redAlertBanner && world.inTown) {
      const r = tickRedAlertBanner(world, dtSec, owConfig);
      if (r.escalatedToModal) {
        world.inTown = false;
        document.getElementById('overworldModal')?.classList.add('open');
      }
    }
    const prevState = getFocusedSquad()?.state;
    const prevRestCnt = (world.unlockedRestPoints || []).length;
    if (expeditionDispatched && speedMult > 0 && !world.pausedReason) {
      const prevDayInt = Math.floor(world.day || 1);
      const deltaHours = dtSec * (24 / owConfig.time.base_real_seconds_per_game_day) * speedMult;
      stepOverworldHours(world, deltaHours, owConfig);
      const nextDayInt = Math.floor(world.day || 1);
      if (nextDayInt > prevDayInt) {
        bridge?.onOverworldDayAdvanced?.(nextDayInt);
      }
      owSnapSaveAccum += dtSec;
      if (owSnapSaveAccum >= 5) {
        owSnapSaveAccum = 0;
        bridge?.saveOverworldSnapshot?.(exportOverworldSnapshot());
      }
    }
    const curSq = getFocusedSquad();
    // Auto-settle if squad autonomously returned to town during tick
    if (curSq && prevState !== 'returned' && curSq.state === 'returned') {
      handleSquadReturned(curSq);
      showBrakeToast('🤖 遠征隊已自動返城卸貨並入庫界門結晶！', 5.5);
    }
    // Auto-cruise 8x when entering gathering mini-map if no visible threat & 1x lock off
    if (curSq && prevState !== 'gathering' && curSq.state === 'gathering') {
      tryActivateCruiseSpeed(curSq);
    }
    // Sync newly unlocked public_rest landmarks to Demo Milestone progress
    if ((world.unlockedRestPoints || []).length > prevRestCnt) {
      for (const rk of world.unlockedRestPoints) {
        const rt = world.tiles.get(rk);
        if (rt?.bandId === 'F1') bridge?.onDemoMilestoneEvent?.({ f1_rest: true });
        if (rt?.bandId === 'F2') bridge?.onDemoMilestoneEvent?.({ f2_rest: true });
      }
    }
    // Process cruise auto-brake events (0x pause for threats/events, 1x slow + toast for status/arrival)
    if (Array.isArray(world.cruiseEventQueue) && world.cruiseEventQueue.length > 0) {
      const evs = world.cruiseEventQueue.splice(0, world.cruiseEventQueue.length);
      if (!world.autoHandleAllAlerts) {
        let shouldPause = false;
        let shouldSlow1x = false;
        let toastMsg = '';
        for (const ce of evs) {
          if (ce.action === 'pause') {
            shouldPause = true;
            toastMsg = ce.message || toastMsg;
          } else if (ce.action === 'slow_1x') {
            shouldSlow1x = true;
            if (!shouldPause) toastMsg = ce.message || toastMsg;
          }
        }
        if (shouldPause && !world.autoHandleAllAlerts) {
          setOverworldSpeed(0);
          if (toastMsg) showBrakeToast(toastMsg, 6.5);
        } else if ((shouldSlow1x || shouldPause) && speedMult > 1 && !world.autoHandleAllAlerts) {
          setOverworldSpeed(1);
          if (toastMsg) showBrakeToast(toastMsg, 5.0);
        }
      }
    }
    renderCanvases();
    renderSidebarAndBanner();
  }
  requestAnimationFrame(tickLoop);
}

export async function initOverworldBridge(bridgeCallbacks) {
  bridge = bridgeCallbacks;
  owConfig = await fetch('data/overworld_config.json').then((r) => r.json());
  try {
    demoConfig = await fetch('data/demo_milestone_config.json').then((r) => (r.ok ? r.json() : null));
  } catch {
    demoConfig = null;
  }
  try {
    const manifest = await fetch('data/events/manifest.json').then((r) => r.json());
    const evList = await Promise.all(
      (manifest.events || []).map((e) => fetch(e.path).then((r) => r.json()).catch(() => null))
    );
    loadedEvents = evList.filter(Boolean);
  } catch {
    loadedEvents = [];
  }

  // Restore saved mid-expedition / unlocked rest points snapshot on load
  const initialSnap = bridge?.getOverworldSnapshot?.();
  if (initialSnap) {
    restoreOverworldSnapshot(initialSnap);
  }

  const ensureWorld = () => {
    if (!world || world.squads[0]?.state === 'returned') {
      world = generateOverworldState(Date.now() & 0xfffffff, owConfig, [buildSquadFromGuildBridge()]);
      world.eventPool = loadedEvents;
      world.enableInteractiveMonsterDecision = true;
    }
  };

  document.getElementById('btnTownCrystalBall')?.addEventListener('click', () => {
    ensureWorld();
    world.inTown = false;
    const gmSleeping = Boolean(typeof window !== 'undefined' && window.__isGmSleepingInBed?.());
    const bedBadge = document.getElementById('owBedStatusBadge');
    if (bedBadge) bedBadge.style.display = gmSleeping ? 'inline-block' : 'none';
    if (!expeditionDispatched) {
      setOverworldSpeed(0);
    } else if (gmSleeping && speedMult < 4 && !manualLock1x) {
      setOverworldSpeed(4);
    }
    document.getElementById('overworldModal')?.classList.add('open');
    owCam.initialized = false;
    renderDispatchStagingBar();
    renderCanvases();
    renderSidebarAndBanner();
  });

  document.getElementById('btnOwBackToGuild')?.addEventListener('click', () => {
    if (world) world.inTown = true;
    document.getElementById('overworldModal')?.classList.remove('open');
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    renderSidebarAndBanner();
  });

  document.getElementById('btnOwRedAlertOpen')?.addEventListener('click', () => {
    if (world && acceptRedAlertBanner(world)) {
      document.getElementById('overworldModal')?.classList.add('open');
      renderCanvases();
      renderSidebarAndBanner();
    }
  });

  document.querySelectorAll('[data-ow-speed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setOverworldSpeed(Number(btn.dataset.owSpeed));
    });
  });

  document.getElementById('chkOwLock1x')?.addEventListener('change', (e) => {
    manualLock1x = Boolean(e.target.checked);
    if (manualLock1x && speedMult > 1) {
      setOverworldSpeed(1);
      showBrakeToast('🔒 已開啟【鎖定 1x】觀賞模式（停用自動 8x 巡航快轉）', 3.5);
    }
  });

  document.getElementById('selOwPolicy')?.addEventListener('change', (e) => {
    if (!world) return;
    const sq = getFocusedSquad();
    if (!sq) return;
    sq.policy = e.target.value || 'gather_and_push';
    if (sq.autoExplore) {
      sq.targetCoord = null;
      sq.path = [];
    }
    const labels = { gather_and_push: '⛏️ 邊推邊採', focus_push: '⚔️ 專心推進', gather_only: '💎 專職採礦' };
    world.logs.unshift(`[方針切換] ${sq.name} 已切換為【${labels[sq.policy] || sq.policy}】。`);
  });

  document.getElementById('chkOwAutoExplore')?.addEventListener('change', (e) => {
    if (!world) return;
    const sq = getFocusedSquad();
    if (!sq) return;
    const enabled = Boolean(e.target.checked);
    sq.autoExplore = enabled;
    const demoEv = bridge?.getDemoMilestoneState?.();
    if (demoConfig?.demo_mode) {
      world.autoExploreMaxD = demoEv?.stage1UnlockedF2
        ? Number(demoConfig.max_distance_stage2 ?? 20)
        : Number(demoConfig.max_distance_stage1 ?? 13);
    } else {
      world.autoExploreMaxD = owConfig?.map?.sector_r_max || 41;
    }
    if (enabled) {
      sq.targetCoord = null;
      sq.path = [];
      if (sq.state === 'idle') sq.state = 'moving';
      if (expeditionDispatched && speedMult === 0) setOverworldSpeed(1);
      if (expeditionDispatched) tryActivateCruiseSpeed(sq);
      const polLabel = (document.getElementById('selOwPolicy')?.selectedOptions?.[0]?.textContent || sq.policy).replace(/^方針：/, '');
      world.logs.unshift(`[自動探索] 🧭 已開啟自動探索（方針：${polLabel}）！`);
    } else {
      sq.path = [];
      sq.targetCoord = null;
      world.logs.unshift('[自動探索] 已關閉自動探索，切回手動點擊行軍。');
    }
  });
  document.getElementById('btnOwGodEye')?.addEventListener('click', (e) => {
    godEye = !godEye;
    e.target.textContent = `透視迷霧：${godEye ? '開' : '關'}`;
  });
  document.getElementById('btnOwAutoAll')?.addEventListener('change', (e) => {
    if (world) world.autoHandleAllAlerts = Boolean(e.target.checked);
  });
  document.getElementById('chkOwAutoReturn')?.addEventListener('change', (e) => {
    if (world) {
      const enabled = Boolean(e.target.checked);
      for (const s of world.squads) s.autoReturnOnFullOrTired = enabled;
      world.logs.unshift(`[自主探索] ${enabled ? '已開啟' : '已關閉'}【滿載／疲勞自動返城】閉環模式。`);
    }
  });
  // Lying-in-bed speed boost is strictly triggered by physically lying on gm_bed in the Guild Hall (no manual fake toggle)
  document.getElementById('owSquadTabs')?.addEventListener('click', (ev) => {
    const tab = ev.target.closest('[data-ow-sqtab]');
    if (tab && world) {
      switchFocusedSquad(world, tab.dataset.owSqtab);
      renderCanvases();
      renderSidebarAndBanner();
    }
  });
  document.getElementById('btnOwCamp')?.addEventListener('click', () => {
    if (!world || !expeditionDispatched) return;
    startTentCamp(world, getFocusedSquad(), owConfig);
  });
  document.getElementById('btnOwBeacon')?.addEventListener('click', () => {
    if (!world || !expeditionDispatched) return;
    const sq = getFocusedSquad();
    const res = useTeleportBeacon(world, sq, owConfig, 1);
    if (res.ok && res.mode === 'return_guild') handleSquadReturned(sq);
  });
  document.getElementById('btnOwReturnGate')?.addEventListener('click', () => {
    if (!world || !expeditionDispatched) return;
    const sq = getFocusedSquad();
    if (!sq || sq.state === 'returned') return;
    if (sq.q === 0 && sq.r === 0) {
      sq.state = 'returned';
      handleSquadReturned(sq);
      renderSidebarAndBanner();
      return;
    }
    const curKey = `${sq.q},${sq.r}`;
    if (world.unlockedRestPoints.includes(curKey)) {
      const res = returnFromUnlockedRestPoint(world, sq);
      if (res.ok) {
        handleSquadReturned(sq);
        showBrakeToast('🏠 已透過公用休息處免費傳送回公會！', 4.5);
        renderCanvases();
        renderSidebarAndBanner();
        return;
      }
    }
    sq.autoExplore = false;
    const chk = document.getElementById('chkOwAutoExplore');
    if (chk) chk.checked = false;
    sq.autoReturning = true;
    sq.state = 'moving';
    sq.miniMap = null;
    sq.targetCoord = { q: 0, r: 0, s: 0 };
    sq.path = findHexPath(world.tiles, sq, sq.targetCoord, owConfig.map.sector_r_max);
    if (speedMult === 0) setOverworldSpeed(1);
    tryActivateCruiseSpeed(sq);
    world.logs.unshift(`🚪 [返城指令] ${sq.name} 正在沿最短路徑返回界門入口 (0,0)！`);
    renderSidebarAndBanner();
  });
  document.getElementById('owRestTeleportBox')?.addEventListener('click', (ev) => {
    if (!world) return;
    const sq = getFocusedSquad();
    if (!sq) return;
    const retBtn = ev.target.closest('[data-ow-rest-return]');
    if (retBtn) {
      const res = returnFromUnlockedRestPoint(world, sq);
      if (res.ok) {
        handleSquadReturned(sq);
        showBrakeToast('🏠 已透過公用休息處免費傳送回公會！', 4.5);
        renderCanvases();
        renderSidebarAndBanner();
      }
      return;
    }
    const tpBtn = ev.target.closest('[data-ow-rest-tp]');
    if (tpBtn) {
      const res = teleportSquadToRestPoint(world, sq, tpBtn.dataset.owRestTp, owConfig);
      if (res.ok) {
        renderCanvases();
        renderSidebarAndBanner();
      }
    }
  });

  const hexCanvasEl = document.getElementById('owHexCanvas');
  if (hexCanvasEl) {
    hexCanvasEl.style.cursor = 'grab';
    hexCanvasEl.addEventListener('mousedown', (ev) => {
      if (ev.button !== 0) return;
      owCam.dragging = true;
      owCam.dragMoved = false;
      owCam.startX = ev.clientX;
      owCam.startY = ev.clientY;
      owCam.origPanX = owCam.panX;
      owCam.origPanY = owCam.panY;
      hexCanvasEl.style.cursor = 'grabbing';
    });
    window.addEventListener('mousemove', (ev) => {
      if (owCam.dragging) {
        const dx = ev.clientX - owCam.startX;
        const dy = ev.clientY - owCam.startY;
        if (Math.hypot(dx, dy) > 6) owCam.dragMoved = true;
        owCam.panX = owCam.origPanX + dx;
        owCam.panY = owCam.origPanY + dy;
        const tip = document.getElementById('owHexHoverTip');
        if (tip) tip.style.display = 'none';
        renderCanvases();
        return;
      }
    });
    hexCanvasEl.addEventListener('mouseleave', () => {
      const tip = document.getElementById('owHexHoverTip');
      if (tip) tip.style.display = 'none';
    });
    hexCanvasEl.addEventListener('mousemove', (ev) => {
      const tip = document.getElementById('owHexHoverTip');
      if (!tip || !world || owCam.dragging) return;
      const rect = hexCanvasEl.getBoundingClientRect();
      const mx = ev.clientX - rect.left;
      const my = ev.clientY - rect.top;
      let best = null;
      let bestDist = Infinity;
      for (const tile of world.tiles.values()) {
        const { x, y, size } = hexToPixel(hexCanvasEl, tile.q, tile.r);
        const dist = Math.hypot(mx - x, my - y);
        if (dist < size * 0.95 && dist < bestDist) {
          bestDist = dist;
          best = tile;
        }
      }
      if (!best) {
        tip.style.display = 'none';
        return;
      }
      const sq = getFocusedSquad();
      const rad = sq ? calcVisionRadius(sq, owConfig) : 5;
      const inVis = sq ? hexDistance(sq, best) <= rad : false;
      const demoEv = bridge?.getDemoMilestoneState?.();
      const isHardFog = Boolean(demoConfig?.demo_mode) && best.d >= Number(demoConfig?.hard_fog_wall_distance ?? 21);
      const isStage1LockedF2 = Boolean(demoConfig?.demo_mode) && !demoEv?.stage1UnlockedF2 && best.d > Number(demoConfig?.max_distance_stage1 ?? 13) && !isHardFog;
      const lines = [];
      if (isHardFog) {
        lines.push(`<b>🌫️ ${best.bandId} 濃重瘴氣封鎖區</b>`);
        lines.push('<span style="color:#c4b5fd;">正式版開放探索</span>');
      } else if (isStage1LockedF2) {
        lines.push(`<b>🔒 F2 密林入侵帶（尚未解鎖）</b>`);
        lines.push('<span style="color:#a5b4fc;">討伐 F1 守門層主後開放通行</span>');
      } else if (!best.discovered && !godEye) {
        lines.push(`<b>🌫️ 未知迷霧（${best.bandId}）</b>`);
        lines.push('<span style="color:#94a3b8;">派遣小隊靠近即可揭開視野</span>');
      } else {
        const bandNames = { F1: '🌿 F1 密林外圍', F2: '⚔️ F2 密林入侵帶', F3: '☠️ F3 腐化林界', F4: '🔥 F4 黑樹核心' };
        const terrainNote = best.blocked ? '（🪨 古樹岩壁阻礙）' : best.isTrail ? '（🛤️ 林間古道）' : '';
        lines.push(`<b>${bandNames[best.bandId] || best.bandId}</b> ${terrainNote}`);
        if (best.landmark === 'gate_entrance') lines.push('🚪 <b>界門入口</b>：返回公會據點');
        else if (best.landmark === 'public_rest') lines.push('🔥 <b>公用休息處</b>：免費休整，首次抵達解鎖雙向免費傳送');
        else if (best.landmark === 'outpost') lines.push(best.outpostCleared ? '✅ <b>已拔除的異變前哨</b>' : `⚠️ <b>${best.outpostLabel || '異變前哨'}</b>：拔除可削弱本層層主護盾`);
        else if (best.landmark === 'floor_boss') lines.push(`👑 <b>${best.bandId} 守門層主巢穴</b>：擊敗解鎖下一層`);
        else if (best.landmark === 'area_boss') lines.push('🐉 <b>區王【誓木炎龍】巢穴</b>');
        if (best.resourceNode) {
          const rn = best.resourceNode;
          lines.push(rn.cooldownHours > 0
            ? `⛏️ ${rn.richnessLabel}（再生冷卻 ${Math.ceil(rn.cooldownHours)}h）`
            : `💎 <b>${rn.richnessLabel}</b>（${rn.crystalTier}｜約 ${rn.remainingQty} 顆｜採集 ${rn.gatherHours}h）`);
        }
        if (sq && sq.q === best.q && sq.r === best.r) lines.push('🚩 <b>我方遠征主力隊</b>');
        if (inVis || godEye) {
          const mon = (world.monsters || []).find((m) => m.alive && m.q === best.q && m.r === best.r);
          if (mon) lines.push(`${mon.frenzied ? '🔥' : '👹'} <b>${mon.name}</b>${mon.frenzied ? '（狂化強敵｜1.5×報酬）' : '（巡邏魔物群）'}`);
          const npc = (world.npcGuilds || []).find((g) => g.q === best.q && g.r === best.r);
          if (npc) lines.push(`🛡️ <b>NPC 公會：${npc.name}</b>（好感 ${npc.relation}）`);
        }
      }
      tip.innerHTML = lines.join('<br/>');
      tip.style.display = 'block';
      const tipX = Math.min(rect.width - 240, mx + 14);
      const tipY = Math.max(8, my - 12);
      tip.style.left = `${Math.max(8, tipX)}px`;
      tip.style.top = `${tipY}px`;
    });
    window.addEventListener('mouseup', () => {
      if (!owCam.dragging) return;
      owCam.dragging = false;
      hexCanvasEl.style.cursor = 'grab';
    });
    hexCanvasEl.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const rect = hexCanvasEl.getBoundingClientRect();
      const mx = ev.clientX - rect.left;
      const my = ev.clientY - rect.top;
      const oldZoom = owCam.zoom;
      const nextZoom = Math.max(0.95, Math.min(3.6, +(oldZoom * (ev.deltaY < 0 ? 1.15 : 0.87)).toFixed(2)));
      if (nextZoom === oldZoom) return;
      const ratio = nextZoom / oldZoom;
      owCam.panX = mx - (mx - owCam.panX) * ratio;
      owCam.panY = my - (my - owCam.panY) * ratio;
      owCam.zoom = nextZoom;
      renderCanvases();
    }, { passive: false });

    hexCanvasEl.addEventListener('click', (ev) => {
      if (!world) return;
      if (owCam.dragMoved) {
        owCam.dragMoved = false;
        return;
      }
      if (!expeditionDispatched) {
        showBrakeToast('🏠 隊伍尚未派遣！請先點擊上方【🚀 正式派遣遠征隊出發】再下達行軍指令。', 3.5);
        return;
      }
      const canvas = ev.currentTarget;
      const rect = canvas.getBoundingClientRect();
      const mx = ev.clientX - rect.left;
      const my = ev.clientY - rect.top;
      let best = null;
      let bestDist = Infinity;
      for (const tile of world.tiles.values()) {
        if (tile.blocked) continue;
        const { x, y, size } = hexToPixel(canvas, tile.q, tile.r);
        const dist = Math.hypot(mx - x, my - y);
        if (dist < size && dist < bestDist) {
          bestDist = dist;
          best = tile;
        }
      }
      if (best) {
        const demoEv = bridge?.getDemoMilestoneState?.();
        if (demoConfig?.demo_mode) {
          if (best.d >= Number(demoConfig.hard_fog_wall_distance ?? 19)) {
            showBrakeToast(demoConfig.hard_fog_wall_notice || '🌫️ 前方為試玩版瘴氣封鎖區（正式版開放）！', 5.0);
            return;
          }
          if (!demoEv?.stage1UnlockedF2 && best.d > Number(demoConfig.max_distance_stage1 ?? 9)) {
            showBrakeToast(demoConfig.stage1_gate_notice || '🛡️ 請先討伐 F1 守門層主解鎖 F2《密林入侵帶》！', 5.0);
            return;
          }
        }
        const sq = getFocusedSquad();
        sq.targetCoord = { q: best.q, r: best.r, s: best.s };
        sq.path = findHexPath(world.tiles, sq, sq.targetCoord, owConfig.map.sector_r_max);
        world.logs.unshift(`[指令] 指派 ${sq.name} 前往 (${best.q},${best.r})（${best.bandId}）`);
        if (speedMult === 0) setOverworldSpeed(1);
        tryActivateCruiseSpeed(sq);
      }
    });
  }

  if (!rafStarted) {
    rafStarted = true;
    requestAnimationFrame(tickLoop);
  }

  return {
    isExpeditionDispatched: () => Boolean(expeditionDispatched && world && world.squads[0]?.state !== 'returned'),
    exportOverworldSnapshot,
    onRealBattleFinished({ squadId, victory, endHpPct, memberHpPctMap = null, koIds, battleRounds = 1, encounterSpec = null }) {
      if (!world) return;
      const sq = world.squads.find((s) => s.id === squadId) || getFocusedSquad();
      const bandId = encounterSpec?.bandId || 'F1';
      const rewardTier = bandId === 'F3' || bandId === 'F4' ? 'T2' : 'T1';
      const rewardQty = Number(encounterSpec?.crystalRewardQty || 4);
      if (victory && encounterSpec) {
        if (encounterSpec.kind === 'outpost' && encounterSpec.landmarkKey) {
          const ot = world.tiles.get(encounterSpec.landmarkKey);
          if (ot && ot.landmark === 'outpost' && !ot.outpostCleared) {
            ot.outpostCleared = true;
            world.logs.unshift(`🏆【拔除異變前哨】成功攻克 ${ot.outpostLabel || '異變前哨'}！守門層主護盾已削弱！`);
            if (bandId === 'F1') bridge?.onDemoMilestoneEvent?.({ f1_outposts_add: 1 });
            if (bandId === 'F2') bridge?.onDemoMilestoneEvent?.({ f2_outposts_add: 1 });
          }
        } else if (encounterSpec.kind === 'floor_boss') {
          if (!Array.isArray(world.clearedFloorBossBands)) world.clearedFloorBossBands = [];
          if (!world.clearedFloorBossBands.includes(bandId)) world.clearedFloorBossBands.push(bandId);
          world.logs.unshift(`👑【征服守門層主】成功討伐 ${bandId} 守門層主！獲得大量界門結晶與晉升積分！`);
          if (bandId === 'F1') bridge?.onDemoMilestoneEvent?.({ f1_boss: true });
          if (bandId === 'F2') bridge?.onDemoMilestoneEvent?.({ f2_boss: true });
        }
      }
      finishSquadBattle(
        world,
        sq,
        {
          victory,
          endHpPct,
          memberHpPctMap,
          koIds,
          battleRounds,
          defeatedNpcGuildId: victory && encounterSpec?.kind === 'npc_guild' ? encounterSpec.guildId : null,
          robbedNpcGuild: Boolean(victory && encounterSpec?.robbedNpcGuild),
          campfireBetrayal: Boolean(victory && encounterSpec?.campfireBetrayal),
          crystalReward: victory && encounterSpec?.kind !== 'npc_guild' ? { tier: rewardTier, qty: rewardQty } : null,
        },
        owConfig
      );
      setOverworldSpeed(1);
      world.inTown = false;
      document.getElementById('overworldModal')?.classList.add('open');
      renderCanvases();
      renderSidebarAndBanner();
    },
  };
}
