/**
 * Gate Tactics Arena — 2D Canvas VFX Engine (0-Asset, 60 FPS, Data-Driven)
 * Foundational Templates (13):
 *   slash, crescent_wave, cross_slash, thrust, arrow_arc, orb_bolt,
 *   impact_drop, shield_dome, heal_pillar, shockwave, curse_sigil,
 *   dust_puff, ko_burst
 * Batch 0 Geometric Primitives (+4):
 *   target_reticle, shadow_dash, tether_link, vortex_ring
 */

const PROJECTILE_SHAPES = new Set([
  'orb_bolt', 'arrow_arc', 'thrust', 'impact_drop', 'shadow_dash', 'crescent_wave',
  'beam_laser', 'lightning_bolt', 'dragon_bolt', 'sky_arrow', 'chain_hook',
]);

export class VfxManager {
  constructor() {
    this.effects = [];
  }

  clear() {
    this.effects = [];
  }

  spawn(cfg) {
    const count = Math.max(1, Math.round(cfg.count || 1));
    const baseDelay = Math.max(0, cfg.delay || 0);
    const baseSize = cfg.size || 1.0;
    const baseDur = cfg.duration || 18;
    for (let i = 0; i < count; i++) {
      this.effects.push({
        shape: cfg.shape || 'slash',
        x1: cfg.x1 ?? cfg.x ?? 0,
        y1: cfg.y1 ?? cfg.y ?? 0,
        x2: cfg.x2 ?? cfg.x ?? 0,
        y2: cfg.y2 ?? cfg.y ?? 0,
        color: cfg.color || '#fff3c4',
        color2: cfg.color2 || '#ffffff',
        size: baseSize,
        t: 0,
        duration: baseDur,
        delay: baseDelay + i * 3,
        subShape: (i === count - 1) ? (cfg.subShape || null) : null,
        subSize: cfg.subSize ?? Number((baseSize * 0.8).toFixed(2)),
        _subSpawned: false,
      });
    }
  }

  updateAndDraw(ctx, speedMult = 1) {
    const spawnedSubs = [];
    for (const fx of this.effects) {
      if (fx.delay > 0) {
        fx.delay -= speedMult;
        continue;
      }
      const p = Math.min(1, fx.t / fx.duration);
      this.drawEffect(ctx, fx, p, speedMult);

      if (fx.subShape && !fx._subSpawned) {
        const triggerAt = fx.shape === 'orbital_cannon'
          ? 0.42
          : (fx.shape === 'chain_hook'
            ? 0.55
            : ((fx.shape === 'beam_laser' || fx.shape === 'lightning_bolt')
              ? 0.60
              : (PROJECTILE_SHAPES.has(fx.shape) ? 0.65 : 0.45)));
        if (p >= triggerAt) {
          fx._subSpawned = true;
          spawnedSubs.push({
            shape: fx.subShape,
            x1: fx.x2,
            y1: fx.y2,
            x2: fx.x2,
            y2: fx.y2,
            color: fx.color,
            color2: fx.color2,
            size: fx.subSize ?? fx.size * 0.8,
            duration: Math.max(10, Math.round(fx.duration * 0.65)),
            subShape: null,
          });
        }
      }
      fx.t += speedMult;
    }
    this.effects = this.effects.filter(fx => fx.delay > 0 || fx.t <= fx.duration);
    for (const sub of spawnedSubs) this.spawn(sub);
  }

  drawEffect(ctx, fx, p, speedMult = 1) {
    const alpha = Math.max(0, 1 - p);
    const s = fx.size;
    const c2 = fx.color2 || '#ffffff';
    const fast = speedMult >= 2;
    const fillCap = a => (fast ? Math.min(0.45, a) : a);
    const reduceCnt = n => (fast ? Math.max(1, Math.ceil(n * 0.6)) : n);
    ctx.save();

    if (fx.shape === 'slash') {
      const ang = Math.atan2(fx.y2 - fx.y1, fx.x2 - fx.x1);
      ctx.translate(fx.x2, fx.y2 - 8);
      ctx.rotate(ang + (-0.55 + p * 0.75));
      const a = Math.sin(p * Math.PI);
      ctx.globalAlpha = a;
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = (9 - p * 5) * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, 28 * s, -Math.PI * 0.62, Math.PI * 0.35);
      ctx.stroke();
      ctx.strokeStyle = c2;
      ctx.lineWidth = (3.5 - p * 2) * s;
      ctx.beginPath();
      ctx.arc(0, 0, 28 * s, -Math.PI * 0.52, Math.PI * 0.25);
      ctx.stroke();
    } else if (fx.shape === 'crescent_wave') {
      const ang = Math.atan2(fx.y2 - fx.y1, fx.x2 - fx.x1);
      const travel = Math.min(1, p * 1.25);
      const cx = fx.x1 + (fx.x2 - fx.x1) * (0.25 + travel * 0.95);
      const cy = fx.y1 + (fx.y2 - fx.y1) * (0.25 + travel * 0.95) - 10;
      const r = (34 + p * 18) * s;
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.globalAlpha = fillCap(Math.sin(Math.min(1, p) * Math.PI));
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.arc(0, 0, r, -Math.PI * 0.48, Math.PI * 0.48, false);
      ctx.arc(-10 * s, 0, r * 0.86, Math.PI * 0.45, -Math.PI * 0.45, true);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = c2;
      ctx.beginPath();
      ctx.arc(2 * s, 0, r * 0.92, -Math.PI * 0.40, Math.PI * 0.40, false);
      ctx.arc(-5 * s, 0, r * 0.84, Math.PI * 0.38, -Math.PI * 0.38, true);
      ctx.closePath();
      ctx.fill();
      const sparkSpan = fast ? 1 : 2;
      for (let i = -sparkSpan; i <= sparkSpan; i++) {
        ctx.fillStyle = i % 2 === 0 ? fx.color : c2;
        ctx.beginPath();
        ctx.arc((-14 - p * 16) * s, i * 11 * s, (3.2 - p * 2.2) * s, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (fx.shape === 'dust_puff') {
      ctx.globalAlpha = fillCap(alpha * 0.58);
      ctx.fillStyle = fx.color || '#d9cbb3';
      const cnt = reduceCnt(3);
      for (let i = 0; i < cnt; i++) {
        const ox = (i - (cnt - 1) / 2) * (6 + p * 10);
        const oy = 10 - p * 7 + (i % 2) * 3;
        ctx.beginPath();
        ctx.arc(fx.x2 + ox, fx.y2 + oy, (4.5 - p * 2.5) * s, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (fx.shape === 'ko_burst') {
      ctx.globalAlpha = fillCap(alpha);
      const cnt = reduceCnt(10);
      for (let i = 0; i < cnt; i++) {
        const a = (i / cnt) * Math.PI * 2 + 0.3;
        const d = (8 + p * 34) * s;
        const px = fx.x2 + Math.cos(a) * d;
        const py = fx.y2 - 6 + Math.sin(a) * d * 0.72 - p * 10;
        ctx.fillStyle = i % 2 === 0 ? fx.color : c2;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1, (4.5 - p * 3.5) * s), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (fx.shape === 'cross_slash') {
      ctx.translate(fx.x2, fx.y2 - 8);
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = Math.sin(p * Math.PI);
      ctx.lineWidth = (4.5 - p * 2.5) * s;
      ctx.lineCap = 'round';
      const r = 24 * s * (0.6 + 0.5 * p);
      ctx.beginPath();
      ctx.moveTo(-r, -r); ctx.lineTo(r, r);
      ctx.moveTo(r, -r); ctx.lineTo(-r, r);
      ctx.stroke();
      ctx.strokeStyle = c2;
      ctx.lineWidth = Math.max(1, (2.0 - p) * s);
      ctx.beginPath();
      ctx.moveTo(-r * 0.75, -r * 0.75); ctx.lineTo(r * 0.75, r * 0.75);
      ctx.moveTo(r * 0.75, -r * 0.75); ctx.lineTo(-r * 0.75, r * 0.75);
      ctx.stroke();
    } else if (fx.shape === 'thrust') {
      const ang = Math.atan2(fx.y2 - fx.y1, fx.x2 - fx.x1);
      const ex = fx.x1 + (fx.x2 - fx.x1) * Math.min(1, p * 1.4);
      const ey = fx.y1 + (fx.y2 - fx.y1) * Math.min(1, p * 1.4);
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 4.5 * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex - Math.cos(ang) * 30 * s, ey - Math.sin(ang) * 30 * s);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.strokeStyle = c2;
      ctx.lineWidth = 1.8 * s;
      ctx.beginPath();
      ctx.moveTo(ex - Math.cos(ang) * 18 * s, ey - Math.sin(ang) * 18 * s);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    } else if (fx.shape === 'arrow_arc') {
      const x = fx.x1 + (fx.x2 - fx.x1) * p;
      const y = fx.y1 + (fx.y2 - fx.y1) * p - Math.sin(p * Math.PI) * 56;
      const prevP = Math.max(0, p - 0.12);
      const px = fx.x1 + (fx.x2 - fx.x1) * prevP;
      const py = fx.y1 + (fx.y2 - fx.y1) * prevP - Math.sin(prevP * Math.PI) * 56;
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = 3 * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, py); ctx.lineTo(x, y);
      ctx.stroke();
      ctx.fillStyle = c2;
      ctx.beginPath();
      ctx.arc(x, y, 3.2 * s, 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.shape === 'orb_bolt') {
      const x = fx.x1 + (fx.x2 - fx.x1) * p;
      const y = fx.y1 + (fx.y2 - fx.y1) * p - 10;
      const tx = fx.x1 + (fx.x2 - fx.x1) * Math.max(0, p - 0.22);
      const ty = fx.y1 + (fx.y2 - fx.y1) * Math.max(0, p - 0.22) - 10;
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 6 * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx, ty); ctx.lineTo(x, y);
      ctx.stroke();
      ctx.globalAlpha = fillCap(1);
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.arc(x, y, 7 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = c2;
      ctx.beginPath();
      ctx.arc(x, y, 3.2 * s, 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.shape === 'impact_drop') {
      const dropY = fx.y2 - (1 - p) * 90;
      ctx.fillStyle = fx.color;
      ctx.globalAlpha = fillCap(alpha);
      ctx.beginPath();
      ctx.arc(fx.x2, dropY, 12 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = c2;
      ctx.beginPath();
      ctx.arc(fx.x2, dropY, 5.5 * s, 0, Math.PI * 2);
      ctx.fill();
      if (p > 0.6) {
        const rp = (p - 0.6) / 0.4;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(fx.x2, fx.y2 + 6, 30 * rp * s, 15 * rp * s, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (fx.shape === 'shield_dome') {
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.9;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(fx.x2, fx.y2 - 8, 28 * s, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = c2;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(fx.x2, fx.y2 - 8, 24 * s, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.fillStyle = fx.color;
      ctx.globalAlpha = fillCap(Math.sin(p * Math.PI) * 0.22);
      ctx.fill();
    } else if (fx.shape === 'heal_pillar') {
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = Math.sin(p * Math.PI);
      ctx.lineWidth = 2.5;
      const lift = p * 36;
      ctx.beginPath();
      ctx.ellipse(fx.x2, fx.y2 + 8 - lift, 20 * s, 9 * s, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = c2;
      ctx.globalAlpha = fillCap(Math.sin(p * Math.PI) * 0.22);
      ctx.fillRect(fx.x2 - 14 * s, fx.y2 - 38, 28 * s, 46);
    } else if (fx.shape === 'shockwave') {
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = (4 - p * 2.5) * s;
      ctx.beginPath();
      ctx.ellipse(fx.x2, fx.y2 + 6, (14 + p * 46) * s, (7 + p * 24) * s, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = c2;
      ctx.globalAlpha = alpha * 0.65;
      ctx.lineWidth = Math.max(1, (2 - p) * s);
      ctx.beginPath();
      ctx.ellipse(fx.x2, fx.y2 + 6, (10 + p * 36) * s, (5 + p * 18) * s, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (fx.shape === 'curse_sigil') {
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.85;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.ellipse(fx.x2, fx.y2 + 8, 24 * s, 12 * s, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (fx.shape === 'target_reticle') {
      // 1. Dynamic shrinking aiming reticle centered on (x2, y2)
      const cx = fx.x2;
      const cy = fx.y2 - 8;
      const fade = p > 0.7 ? Math.max(0, (1 - p) / 0.3) : Math.min(1, p / 0.15);
      const r = (36 - 20 * Math.min(1, p / 0.75)) * s;
      ctx.globalAlpha = fade;
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      // 4 inward 90-degree crosshair ticks
      const tickOut = r + 6 * s;
      const tickIn = Math.max(4 * s, r - 7 * s);
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.moveTo(cx + Math.cos(a) * tickOut, cy + Math.sin(a) * tickOut);
        ctx.lineTo(cx + Math.cos(a) * tickIn, cy + Math.sin(a) * tickIn);
      }
      ctx.stroke();
      // Center highlight dot
      ctx.fillStyle = c2;
      ctx.globalAlpha = fillCap(fade);
      ctx.beginPath();
      ctx.arc(cx, cy, 3.2 * s, 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.shape === 'shadow_dash') {
      // 2. Afterimage silhouettes + 2 parallel speed lines from (x1, y1) to (x2, y2)
      const dx = fx.x2 - fx.x1;
      const dy = fx.y2 - fx.y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const ghostCount = fast ? 2 : 3;
      for (let i = 0; i < ghostCount; i++) {
        const frac = Math.min(1, p * 0.85 + (i / ghostCount) * 0.35);
        const gx = fx.x1 + dx * frac;
        const gy = fx.y1 + dy * frac - 8;
        ctx.fillStyle = fx.color;
        ctx.globalAlpha = fillCap(alpha * (0.48 - i * 0.11));
        ctx.beginPath();
        ctx.ellipse(gx, gy, 11 * s, 16 * s, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // 2 parallel speed lines in color2
      ctx.strokeStyle = c2;
      ctx.globalAlpha = alpha * 0.85;
      ctx.lineWidth = 2 * s;
      ctx.lineCap = 'round';
      for (const offset of [-8 * s, 8 * s]) {
        const sx = fx.x1 + dx * Math.max(0, p - 0.35) + nx * offset;
        const sy = fx.y1 + dy * Math.max(0, p - 0.35) - 8 + ny * offset;
        const ex = fx.x1 + dx * Math.min(1, p + 0.15) + nx * offset;
        const ey = fx.y1 + dy * Math.min(1, p + 0.15) - 8 + ny * offset;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
    } else if (fx.shape === 'tether_link') {
      // 3. Curved dual-unit energy tether + sliding pulse orb(s)
      const x1 = fx.x1, y1 = fx.y1 - 10;
      const x2 = fx.x2, y2 = fx.y2 - 10;
      const mx = (x1 + x2) * 0.5;
      const my = (y1 + y2) * 0.5 - 18 * s * Math.sin(p * Math.PI * 2);
      const fade = p < 0.2 ? (p / 0.2) : (p > 0.75 ? Math.max(0, (1 - p) / 0.25) : 1);
      ctx.globalAlpha = fade * 0.85;
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = 5 * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(mx, my, x2, y2);
      ctx.stroke();
      ctx.strokeStyle = c2;
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(mx, my, x2, y2);
      ctx.stroke();
      // Sliding pulse orb(s) along quadratic Bezier
      const orbCount = fast ? 1 : 2;
      for (let i = 0; i < orbCount; i++) {
        const u = Math.min(1, (p * 1.15 + i * 0.35) % 1);
        const inv = 1 - u;
        const ox = inv * inv * x1 + 2 * inv * u * mx + u * u * x2;
        const oy = inv * inv * y1 + 2 * inv * u * my + u * u * y2;
        ctx.fillStyle = c2;
        ctx.globalAlpha = fillCap(fade);
        ctx.beginPath();
        ctx.arc(ox, oy, 4.2 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (fx.shape === 'vortex_ring') {
      // 4. Counter-rotating dual concentric broken arcs + soft center radial glow
      const cx = fx.x2;
      const cy = fx.y2 - 4;
      const radiusCurve = p < 0.7 ? (12 + (p / 0.7) * 30) : (42 - ((p - 0.7) / 0.3) * 10);
      const rOuter = radiusCurve * s;
      const rInner = rOuter * 0.62;
      const fade = p > 0.75 ? Math.max(0, (1 - p) / 0.25) : Math.min(1, p / 0.15);

      // Soft center radial glow (alpha <= 0.35)
      const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, rOuter);
      grad.addColorStop(0, fx.color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.globalAlpha = Math.min(0.35, fade * 0.35);
      ctx.beginPath();
      ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
      ctx.fill();

      // Outer 3x 60-degree arcs rotating clockwise
      ctx.globalAlpha = fade * 0.9;
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = 3.5 * s;
      ctx.lineCap = 'round';
      const spinOut = p * Math.PI * 2.2;
      for (let i = 0; i < 3; i++) {
        const start = spinOut + i * ((Math.PI * 2) / 3);
        ctx.beginPath();
        ctx.arc(cx, cy, rOuter, start, start + Math.PI / 3);
        ctx.stroke();
      }
      // Inner 3x 60-degree arcs rotating counter-clockwise
      ctx.strokeStyle = c2;
      ctx.lineWidth = 2.4 * s;
      const spinIn = -p * Math.PI * 2.8;
      for (let i = 0; i < 3; i++) {
        const start = spinIn + i * ((Math.PI * 2) / 3);
        ctx.beginPath();
        ctx.arc(cx, cy, rInner, start, start + Math.PI / 3);
        ctx.stroke();
      }
    } else if (fx.shape === 'earth_spikes') {
      // Batch 2 #1: Earth spikes / rocky pillars erupting at (x2, y2)
      const cx = fx.x2;
      const cy = fx.y2 + 6;
      const grow = p < 0.25 ? (p / 0.25) : (p > 0.7 ? Math.max(0, (1 - p) / 0.3) : 1);
      const fade = p > 0.7 ? Math.max(0, (1 - p) / 0.3) : 1;
      const spikes = fast
        ? [[-14, 0.72, 9], [0, 1.0, 12], [14, 0.75, 9]]
        : [[-22, 0.55, 8], [-11, 0.78, 10], [0, 1.0, 12], [11, 0.80, 10], [22, 0.58, 8]];
      ctx.globalAlpha = fade;
      for (const [ox, hScale, wHalf] of spikes) {
        const sx = cx + ox * s;
        const h = 38 * hScale * grow * s;
        const w = wHalf * s * 0.55;
        ctx.beginPath();
        ctx.moveTo(sx - w, cy);
        ctx.lineTo(sx - w * 0.35, cy - h * 0.58);
        ctx.lineTo(sx + ox * 0.08 * s, cy - h);
        ctx.lineTo(sx + w * 0.45, cy - h * 0.52);
        ctx.lineTo(sx + w, cy);
        ctx.closePath();
        ctx.fillStyle = fx.color;
        ctx.globalAlpha = fillCap(fade * 0.92);
        ctx.fill();
        ctx.globalAlpha = fade * 0.9;
        ctx.strokeStyle = '#1c1917';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        // Lit highlight ridge
        ctx.strokeStyle = c2;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(sx + ox * 0.08 * s, cy - h);
        ctx.lineTo(sx + w * 0.45, cy - h * 0.52);
        ctx.stroke();
      }
    } else if (fx.shape === 'arrow_rain') {
      // Batch 2 #2: Multi-arrow rain over radius 34*s around (x2, y2)
      const cx = fx.x2;
      const cy = fx.y2;
      const offsets = fast
        ? [[-18, -8, 0.0], [16, -6, 0.14], [-8, 12, 0.25], [14, 14, 0.36]]
        : [[-24, -10, 0.0], [0, -14, 0.08], [22, -8, 0.16], [-16, 4, 0.22], [8, 2, 0.28], [24, 10, 0.34], [-6, 16, 0.40], [12, 16, 0.46]];
      for (const [ox, oy, stagger] of offsets) {
        const lp = Math.max(0, Math.min(1, (p - stagger * 0.55) / 0.65));
        if (lp <= 0) continue;
        const tx = cx + ox * s;
        const ty = cy + oy * s;
        const fall = Math.min(1, lp * 1.45);
        const startX = tx - 26 * s;
        const startY = ty - 88 * s;
        const curX = startX + (tx - startX) * fall;
        const curY = startY + (ty - startY) * fall;
        const a = lp > 0.78 ? Math.max(0, (1 - lp) / 0.22) : 1;
        ctx.globalAlpha = a;
        if (fall < 1) {
          ctx.strokeStyle = fx.color;
          ctx.lineWidth = 2.2 * s;
          ctx.beginPath();
          ctx.moveTo(curX - 7 * s, curY - 22 * s);
          ctx.lineTo(curX, curY);
          ctx.stroke();
          ctx.fillStyle = c2;
          ctx.beginPath();
          ctx.arc(curX, curY, 2.2 * s, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Ground impact glint
          const flash = Math.max(0, 1 - (lp - 0.68) / 0.32);
          ctx.strokeStyle = c2;
          ctx.globalAlpha = flash * 0.9;
          ctx.lineWidth = 1.8 * s;
          ctx.beginPath();
          ctx.moveTo(tx - 6 * s * flash, ty);
          ctx.lineTo(tx + 6 * s * flash, ty);
          ctx.stroke();
        }
      }
    } else if (fx.shape === 'lightning_bolt') {
      // Batch 2 #3: Jagged multi-segment lightning bolt
      let sx = fx.x1;
      let sy = fx.y1 - 8;
      const ex = fx.x2;
      const ey = fx.y2 - 6;
      if (Math.hypot(ex - sx, ey - sy) < 8) {
        sx = ex;
        sy = ey - 120 * s;
      }
      const dx = ex - sx;
      const dy = ey - sy;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const segs = 6;
      const flickerPhase = p < 0.25 ? 1 : (p < 0.55 ? -1 : 0.6);
      const pts = [{ x: sx, y: sy }];
      for (let i = 1; i < segs; i++) {
        const frac = i / segs;
        const zig = ((i % 2 === 0 ? 1 : -1) * (10 + (i * 7) % 9) * flickerPhase) * s;
        pts.push({ x: sx + dx * frac + nx * zig, y: sy + dy * frac + ny * zig });
      }
      pts.push({ x: ex, y: ey });
      const flash = p < 0.15 ? 1 : (Math.abs(p - 0.2) < 0.06 || Math.abs(p - 0.5) < 0.06 ? 1 : alpha);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = Math.min(0.45, flash * 0.55);
      ctx.lineWidth = 5.5 * s;
      ctx.stroke();
      ctx.strokeStyle = c2;
      ctx.globalAlpha = flash;
      ctx.lineWidth = 2.0 * s;
      ctx.stroke();
    } else if (fx.shape === 'beam_laser') {
      // Batch 2 #4: Piercing heavy beam / cannon laser
      const sx = fx.x1;
      const sy = fx.y1 - 10;
      const dx = fx.x2 - sx;
      const dy = (fx.y2 - 10) - sy;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const ex = fx.x2 + ux * 18 * s;
      const ey = (fx.y2 - 10) + uy * 18 * s;
      const widthScale = p < 0.2 ? (p / 0.2) : (p > 0.55 ? Math.max(0, (1 - p) / 0.45) : 1);
      ctx.lineCap = 'round';
      // Origin focus ring
      ctx.strokeStyle = c2;
      ctx.globalAlpha = widthScale * 0.85;
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.arc(sx, sy, (8 + 4 * widthScale) * s, 0, Math.PI * 2);
      ctx.stroke();
      // Wide outer beam
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = Math.min(0.45, widthScale * 0.5);
      ctx.lineWidth = 14 * s * widthScale;
      ctx.stroke();
      // Bright thin core
      ctx.strokeStyle = c2;
      ctx.globalAlpha = widthScale;
      ctx.lineWidth = 4 * s * widthScale;
      ctx.stroke();
    } else if (fx.shape === 'dragon_bolt') {
      // Batch 2 Patch: Giant crossbow bolt + trailing geometric dragon head & serpentine energy body
      const sx = fx.x1;
      const sy = fx.y1 - 10;
      const ex = fx.x2;
      const ey = fx.y2 - 10;
      const ang = Math.atan2(ey - sy, ex - sx);
      const flightP = Math.min(1, p / 0.75);
      const fade = p > 0.75 ? Math.max(0, (1 - p) / 0.25) : 1;
      const cx = sx + (ex - sx) * flightP + Math.cos(ang) * (p > 0.75 ? (p - 0.75) * 60 * s : 0);
      const cy = sy + (ey - sy) * flightP + Math.sin(ang) * (p > 0.75 ? (p - 0.75) * 60 * s : 0);
      ctx.translate(cx, cy);
      ctx.rotate(ang);

      // 3. Serpentine dragon energy body (-26*s to -95*s)
      const tailLen = (26 + 69 * Math.min(1, flightP * 1.25)) * s;
      const segCount = fast ? 8 : 12;
      const spine = [];
      for (let i = 0; i <= segCount; i++) {
        const frac = i / segCount;
        const bx = -24 * s - frac * (tailLen - 24 * s);
        const by = Math.sin(i * 0.9 - fx.t * 0.45) * (6.5 * s) * (1 - frac * 0.45);
        spine.push({ x: bx, y: by, w: (1 - frac * 0.85) });
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(spine[0].x, spine[0].y);
      for (let i = 1; i < spine.length; i++) ctx.lineTo(spine[i].x, spine[i].y);
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = Math.min(0.45, fade * 0.55);
      ctx.lineWidth = 9.5 * s;
      ctx.stroke();
      ctx.strokeStyle = c2;
      ctx.globalAlpha = fade * 0.9;
      ctx.lineWidth = 2.6 * s;
      ctx.stroke();

      // Dorsal fins along mid-body (omitted when speedMult >= 2)
      if (!fast) {
        ctx.fillStyle = fx.color;
        ctx.globalAlpha = fillCap(fade * 0.75);
        for (const idx of [3, 6, 9]) {
          const pt = spine[idx];
          if (!pt) continue;
          ctx.beginPath();
          ctx.moveTo(pt.x + 3 * s, pt.y);
          ctx.lineTo(pt.x - 4 * s, pt.y - 7 * s * pt.w);
          ctx.lineTo(pt.x - 6 * s, pt.y);
          ctx.closePath();
          ctx.fill();
        }
      }

      // 2. Geometric dragon head aura (-4*s to -28*s)
      ctx.fillStyle = fx.color;
      ctx.strokeStyle = c2;
      ctx.lineWidth = 1.5 * s;
      for (const dirY of [-1, 1]) {
        ctx.globalAlpha = fillCap(fade * 0.45);
        ctx.beginPath();
        ctx.moveTo(-4 * s, dirY * 2 * s);
        ctx.lineTo(-14 * s, dirY * 13 * s);
        ctx.lineTo(-27 * s, dirY * 7 * s);
        ctx.lineTo(-20 * s, dirY * 2 * s);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = fade * 0.9;
        ctx.stroke();
        // Swept dragon horns / whiskers
        ctx.lineWidth = 2 * s;
        ctx.beginPath();
        ctx.moveTo(-16 * s, dirY * 8 * s);
        ctx.lineTo(-32 * s, dirY * 16 * s);
        ctx.stroke();
        // Glowing white dragon eye
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(-13 * s, dirY * 5.2 * s, 1.8 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = fx.color;
      }

      // 1. Giant crossbow bolt (+12*s to -14*s)
      ctx.globalAlpha = fade;
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.moveTo(-14 * s, 0);
      ctx.lineTo(8 * s, 0);
      ctx.stroke();
      ctx.fillStyle = c2;
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = 1.6 * s;
      ctx.beginPath();
      ctx.moveTo(14 * s, 0);
      ctx.lineTo(2 * s, -5.5 * s);
      ctx.lineTo(-4 * s, 0);
      ctx.lineTo(2 * s, 5.5 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (fx.shape === 'earth_hand') {
      // Giant rocky earthen hand erupting from ground and clenching around target (sk_408_3 大地抓握)
      const cx = fx.x2;
      const cy = fx.y2 + 8;
      const rise = Math.min(1, p / 0.30);
      const clench = p < 0.25 ? 0 : Math.min(1, (p - 0.25) / 0.35);
      const fade = p > 0.75 ? Math.max(0, (1 - p) / 0.25) : 1;
      ctx.globalAlpha = fade;
      // Ground crack base + palm mound
      ctx.fillStyle = '#451a03';
      ctx.globalAlpha = fillCap(fade * 0.78);
      ctx.beginPath();
      ctx.ellipse(cx, cy + 2, 22 * s * rise, 9 * s * rise, 0, 0, Math.PI * 2);
      ctx.fill();
      // 5 curved articulated rock fingers (left thumb + 4 gripping fingers)
      const fingers = fast
        ? [[-18, 28, -0.55, 0.35], [-6, 36, -0.18, 0.12], [7, 36, 0.18, -0.12], [18, 28, 0.55, -0.35]]
        : [[-21, 25, -0.68, 0.48], [-12, 35, -0.34, 0.25], [0, 39, 0.0, 0.0], [12, 35, 0.34, -0.25], [21, 25, 0.68, -0.48]];
      for (const [bxOff, lenBase, openTilt, clenchPull] of fingers) {
        const bx = cx + bxOff * s * (1 - clench * 0.28);
        const h = lenBase * rise * s;
        const midX = bx + openTilt * 14 * s * (1 - clench * 0.55);
        const midY = cy - h * 0.56;
        const tipX = midX + (clenchPull * 28 * clench + openTilt * 6 * (1 - clench)) * s;
        const tipY = cy - h * (1 - clench * 0.18);
        const w = 4.6 * s;
        ctx.beginPath();
        ctx.moveTo(bx - w, cy);
        ctx.lineTo(midX - w * 0.75, midY);
        ctx.lineTo(tipX, tipY);
        ctx.lineTo(midX + w * 0.75, midY);
        ctx.lineTo(bx + w, cy);
        ctx.closePath();
        ctx.fillStyle = fx.color;
        ctx.globalAlpha = fillCap(fade * 0.94);
        ctx.fill();
        ctx.globalAlpha = fade * 0.92;
        ctx.strokeStyle = '#1c1917';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        // Knuckle / claw highlight
        ctx.strokeStyle = c2;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(midX, midY);
        ctx.lineTo(tipX, tipY);
        ctx.stroke();
      }
    } else if (fx.shape === 'sky_vault') {
      // Clean parabolic wind ribbon + apex star (actual character sprite rides the exact same arc!)
      const sx = fx.x1, sy = fx.y1 - 8;
      const ex = fx.x2, ey = fx.y2 - 8;
      const mx = (sx + ex) * 0.5;
      const my = (sy + ey) * 0.5 - 75 * s;
      const fade = p > 0.78 ? Math.max(0, (1 - p) / 0.22) : 1;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = Math.min(0.40, fade * 0.48);
      ctx.lineWidth = 6 * s;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.strokeStyle = c2;
      ctx.globalAlpha = fade * 0.78;
      ctx.lineWidth = 1.8 * s;
      ctx.setLineDash([7, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (p >= 0.22 && p <= 0.72) {
        const apexA = Math.sin(((p - 0.22) / 0.50) * Math.PI);
        ctx.strokeStyle = c2;
        ctx.globalAlpha = apexA * 0.9;
        ctx.lineWidth = 2.2 * s;
        ctx.beginPath();
        ctx.moveTo(mx - 14 * s, my); ctx.lineTo(mx + 14 * s, my);
        ctx.moveTo(mx, my - 14 * s); ctx.lineTo(mx, my + 14 * s);
        ctx.stroke();
      }
      ctx.restore();
    } else if (fx.shape === 'sky_arrow') {
      // High-altitude diving sniper arrow flying cleanly from apex (x1,y1) to target (x2,y2)
      const sx = fx.x1, sy = fx.y1;
      const ex = fx.x2, ey = fx.y2 - 8;
      const ang = Math.atan2(ey - sy, ex - sx);
      const travel = Math.min(1, p / 0.78);
      const fade = p > 0.78 ? Math.max(0, (1 - p) / 0.22) : 1;
      const cx = sx + (ex - sx) * travel;
      const cy = sy + (ey - sy) * travel;
      const tailT = Math.max(0, travel - 0.42);
      const tx = sx + (ex - sx) * tailT;
      const ty = sy + (ey - sy) * tailT;
      ctx.save();
      // Long glowing arrow trail
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(cx, cy);
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = fade * 0.75;
      ctx.lineWidth = 5.5 * s;
      ctx.stroke();
      ctx.strokeStyle = c2;
      ctx.globalAlpha = fade;
      ctx.lineWidth = 2.4 * s;
      ctx.stroke();
      // Crisp arrowhead + fletching at tip
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.fillStyle = c2;
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(9 * s, 0);
      ctx.lineTo(-4 * s, -4.5 * s);
      ctx.lineTo(-1.5 * s, 0);
      ctx.lineTo(-4 * s, 4.5 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (fx.shape === 'ice_shard') {
      // Batch 3 #1: 6 radiating diamond ice crystals + floating ice splinters around (x2, y2)
      const cx = fx.x2;
      const cy = fx.y2 - 6;
      const grow = p < 0.25 ? (p / 0.25) : 1;
      const fade = p > 0.7 ? Math.max(0, (1 - p) / 0.3) : 1;
      ctx.save();
      ctx.translate(cx, cy);
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI) / 3 + (p > 0.7 ? (p - 0.7) * 0.4 : 0);
        const isBig = i % 2 === 0;
        const len = (isBig ? 34 : 23) * s * grow;
        const wid = (isBig ? 7.5 : 5.2) * s;
        ctx.save();
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(len * 0.45, -wid);
        ctx.lineTo(len, 0);
        ctx.lineTo(len * 0.45, wid);
        ctx.closePath();
        ctx.fillStyle = fx.color;
        ctx.globalAlpha = fillCap(fade * 0.45);
        ctx.fill();
        ctx.strokeStyle = c2;
        ctx.globalAlpha = fade * 0.92;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }
      // Center hexagonal ice core
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const r = 9 * s * grow;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.strokeStyle = c2;
      ctx.globalAlpha = fade;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      // Floating diamond splinters on shatter (omitted at speedMult >= 2)
      if (!fast && p > 0.55) {
        const sp = (p - 0.55) / 0.45;
        ctx.fillStyle = c2;
        ctx.globalAlpha = (1 - sp) * 0.85;
        for (let i = 0; i < 4; i++) {
          const a = i * 1.57 + 0.4;
          const dist = (14 + sp * 28) * s;
          const sx = Math.cos(a) * dist;
          const sy = Math.sin(a) * dist;
          ctx.beginPath();
          ctx.moveTo(sx, sy - 4 * s);
          ctx.lineTo(sx + 3 * s, sy);
          ctx.lineTo(sx, sy + 4 * s);
          ctx.lineTo(sx - 3 * s, sy);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();
    } else if (fx.shape === 'water_vortex') {
      // Batch 3 #2: 2-3 eccentric swirling water arcs + 2 outer water ripples around (x2, y2)
      const cx = fx.x2;
      const cy = fx.y2 + 2;
      const fade = p < 0.15 ? (p / 0.15) : (p > 0.72 ? Math.max(0, (1 - p) / 0.28) : 1);
      ctx.save();
      // Subtle translucent water pool fill (alpha <= 0.4)
      ctx.fillStyle = fx.color;
      ctx.globalAlpha = Math.min(0.4, fillCap(fade * 0.28));
      ctx.beginPath();
      ctx.ellipse(cx, cy, 34 * s, 17 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      // 2 outer elliptical ripples
      ctx.strokeStyle = c2;
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 2; i++) {
        const rp = (p + i * 0.35) % 1;
        ctx.globalAlpha = (1 - rp) * fade * 0.65;
        ctx.beginPath();
        ctx.ellipse(cx, cy, (18 + rp * 30) * s, (9 + rp * 15) * s, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      // 3 eccentric spiral water arcs with foam edge
      const layerCnt = fast ? 2 : 3;
      const spin = p * Math.PI * 2.6;
      ctx.lineCap = 'round';
      for (let i = 0; i < layerCnt; i++) {
        const r = (14 + i * 10) * s * (1 - p * 0.15);
        const startA = spin + i * 2.1;
        ctx.strokeStyle = fx.color;
        ctx.globalAlpha = Math.min(0.4, fade * 0.45);
        ctx.lineWidth = (6 - i) * s;
        ctx.beginPath();
        ctx.arc(cx, cy - 4, r, startA, startA + Math.PI * 0.95);
        ctx.stroke();
        ctx.strokeStyle = c2;
        ctx.globalAlpha = fade * 0.85;
        ctx.lineWidth = 1.8 * s;
        ctx.beginPath();
        ctx.arc(cx, cy - 4, r, startA + 0.1, startA + Math.PI * 0.8);
        ctx.stroke();
      }
      ctx.restore();
    } else if (fx.shape === 'chain_hook') {
      // Batch 3 #3: Extending & retracting alternating chain links + hook claw from (x1, y1) to (x2, y2)
      const sx = fx.x1, sy = fx.y1 - 8;
      const ex = fx.x2, ey = fx.y2 - 8;
      const dx = ex - sx, dy = ey - sy;
      const len = Math.hypot(dx, dy) || 1;
      const ang = Math.atan2(dy, dx);
      const ext = p <= 0.5 ? (p / 0.5) : Math.max(0, (1 - p) / 0.5);
      const fade = p > 0.7 ? Math.max(0, (1 - p) / 0.3) : 1;
      const curLen = len * ext;
      const stepPx = (fast ? 16 : 11) * s;
      const links = Math.max(1, Math.floor(curLen / stepPx));
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(ang);
      ctx.globalAlpha = fade;
      for (let i = 0; i < links; i++) {
        const lx = (i + 0.5) * stepPx;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 2.2 * s;
        ctx.beginPath();
        ctx.ellipse(lx, 0, 5.5 * s, (i % 2 === 0 ? 3.2 : 1.6) * s, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = c2;
        ctx.beginPath();
        ctx.arc(lx + 1.5 * s, -1 * s, 1.2 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      // Hook claw at tip
      const hx = curLen;
      ctx.strokeStyle = c2;
      ctx.lineWidth = 2.4 * s;
      ctx.beginPath();
      ctx.arc(hx, 0, 6.5 * s, -Math.PI * 0.65, Math.PI * 0.65);
      ctx.stroke();
      ctx.restore();
    } else if (fx.shape === 'blizzard_snow') {
      // Swirling blizzard snowfall & icy sleet raining onto target area (x2, y2) (sk_413_3 暴風雪)
      const cx = fx.x2;
      const cy = fx.y2;
      const fade = p < 0.15 ? (p / 0.15) : (p > 0.78 ? Math.max(0, (1 - p) / 0.22) : 1);
      const rad = 42 * s;
      ctx.save();
      // Soft icy blizzard mist cloud over the targeted hexes
      ctx.fillStyle = fx.color;
      ctx.globalAlpha = Math.min(0.32, fillCap(fade * 0.26));
      ctx.beginPath();
      ctx.ellipse(cx, cy, rad, rad * 0.56, 0, 0, Math.PI * 2);
      ctx.fill();
      // Diagonal wind-blown snow & sleet particles (deterministic per flake)
      const flakeCount = fast ? 8 : 16;
      for (let i = 0; i < flakeCount; i++) {
        const seedA = ((i * 73) % 100) / 100;
        const seedB = ((i * 37 + 19) % 100) / 100;
        const localP = (p * 1.45 + seedB) % 1;
        const endX = cx + (seedA - 0.5) * 2 * rad;
        const endY = cy + (((i * 53) % 100) / 100 - 0.5) * 1.15 * rad;
        const fxPos = endX - (1 - localP) * 32 * s;
        const fyPos = endY - (1 - localP) * 76 * s;
        const fa = fade * Math.sin(localP * Math.PI);
        // Wind-blown sleet streak
        ctx.strokeStyle = fx.color;
        ctx.globalAlpha = fa * 0.6;
        ctx.lineWidth = 1.4 * s;
        ctx.beginPath();
        ctx.moveTo(fxPos - 5 * s, fyPos - 10 * s);
        ctx.lineTo(fxPos, fyPos);
        ctx.stroke();
        // Crisp white-blue snowflake star
        const fr = (2.6 + (i % 3) * 1.0) * s;
        ctx.strokeStyle = c2;
        ctx.globalAlpha = fa * 0.95;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(fxPos - fr, fyPos); ctx.lineTo(fxPos + fr, fyPos);
        ctx.moveTo(fxPos, fyPos - fr); ctx.lineTo(fxPos, fyPos + fr);
        ctx.moveTo(fxPos - fr * 0.7, fyPos - fr * 0.7); ctx.lineTo(fxPos + fr * 0.7, fyPos + fr * 0.7);
        ctx.stroke();
      }
      ctx.restore();
    } else if (fx.shape === 'orbital_cannon') {
      // Overhead sky magic sigil -> vertical orbital beam slamming straight down onto (x2, y2) (sk_413_4 軌道轟炸)
      const cx = fx.x2;
      const cy = fx.y2;
      const skyY = cy - 145 * s;
      const sigilOpen = Math.min(1, p / 0.24);
      const sigilFade = p > 0.78 ? Math.max(0, (1 - p) / 0.22) : 1;
      const rx = 44 * s * (0.35 + 0.65 * sigilOpen);
      const ry = 17 * s * (0.35 + 0.65 * sigilOpen);
      const rot = p * Math.PI * 2.2;

      ctx.save();
      // 1) Overhead rotating magic sigil circle in the sky
      ctx.save();
      ctx.translate(cx, skyY);
      ctx.globalAlpha = sigilFade * 0.92;
      // Outer & inner elliptical perspective rings
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = 2.4 * s;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = c2;
      ctx.lineWidth = 1.4 * s;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 0.72, ry * 0.72, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Rotating arcane hexagram / rune spokes projected onto sky ellipse
      const pts = fast ? 3 : 6;
      ctx.strokeStyle = c2;
      ctx.globalAlpha = sigilFade * 0.8;
      ctx.lineWidth = 1.3 * s;
      ctx.beginPath();
      for (let i = 0; i < pts; i++) {
        const a1 = rot + (i * Math.PI * 2) / pts;
        const a2 = a1 + (Math.PI * 2) / 3;
        ctx.moveTo(Math.cos(a1) * rx * 0.92, Math.sin(a1) * ry * 0.92);
        ctx.lineTo(Math.cos(a2) * rx * 0.92, Math.sin(a2) * ry * 0.92);
      }
      ctx.stroke();

      // Converging charge core inside sky sigil
      const corePulse = p < 0.36 ? (p / 0.36) : 1;
      ctx.fillStyle = c2;
      ctx.globalAlpha = sigilFade * (0.45 + 0.45 * corePulse);
      ctx.beginPath();
      ctx.ellipse(0, 0, 12 * s * corePulse, 5 * s * corePulse, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 2) Vertical orbital beam slamming straight down from sky sigil to (cx, cy)
      if (p >= 0.30) {
        const slamP = Math.min(1, (p - 0.30) / 0.11);
        const beamEndY = skyY + (cy - skyY) * slamP;
        const beamFade = p > 0.68 ? Math.max(0, (1 - p) / 0.32) : 1;
        const wScale = p < 0.44 ? Math.min(1, (p - 0.30) / 0.14) : beamFade;
        const outerW = Math.max(2, 28 * s * wScale);
        const innerW = Math.max(1, 11 * s * wScale);

        // Outer cyan beam column
        ctx.fillStyle = fx.color;
        ctx.globalAlpha = Math.min(0.45, fillCap(beamFade * 0.45));
        ctx.fillRect(cx - outerW * 0.5, skyY, outerW, beamEndY - skyY);

        // Bright white-cyan core column
        ctx.fillStyle = c2;
        ctx.globalAlpha = beamFade * 0.95;
        ctx.fillRect(cx - innerW * 0.5, skyY, innerW, beamEndY - skyY);

        // High-energy descending edge streaks
        if (!fast) {
          ctx.strokeStyle = c2;
          ctx.lineWidth = 1.4 * s;
          ctx.globalAlpha = beamFade * 0.7;
          ctx.beginPath();
          ctx.moveTo(cx - outerW * 0.42, skyY + 6);
          ctx.lineTo(cx - outerW * 0.42, beamEndY);
          ctx.moveTo(cx + outerW * 0.42, skyY + 6);
          ctx.lineTo(cx + outerW * 0.42, beamEndY);
          ctx.stroke();
        }

        // Ground impact flare ellipse when beam hits target
        if (slamP >= 0.92) {
          ctx.fillStyle = fx.color;
          ctx.globalAlpha = Math.min(0.45, fillCap(beamFade * 0.42));
          ctx.beginPath();
          ctx.ellipse(cx, cy, 34 * s * wScale, 15 * s * wScale, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = c2;
          ctx.globalAlpha = beamFade * 0.9;
          ctx.beginPath();
          ctx.ellipse(cx, cy, 16 * s * wScale, 7 * s * wScale, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    } else if (fx.shape === 'fire_bloom') {
      // Batch 4 #1: Dual-layer blooming flame lotus petals + rising ember sparks around (x2, y2)
      const cx = fx.x2;
      const cy = fx.y2;
      const bloom = p < 0.30 ? (p / 0.30) : 1;
      const fade = p > 0.65 ? Math.max(0, (1 - p) / 0.35) : 1;
      const riseY = p > 0.65 ? ((p - 0.65) / 0.35) * 14 * s : 0;
      const petals = fast ? 5 : 7;
      ctx.save();
      ctx.translate(cx, cy - riseY);
      // Outer flame petals (color, alpha <= 0.45) + bright rim
      for (let i = 0; i < petals; i++) {
        const ang = (i * Math.PI * 2) / petals + p * 0.55;
        const len = (24 + (i % 2) * 6) * s * bloom;
        const wid = 8.5 * s * bloom;
        ctx.save();
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(len * 0.45, -wid, len, 0);
        ctx.quadraticCurveTo(len * 0.45, wid, 0, 0);
        ctx.closePath();
        ctx.fillStyle = fx.color;
        ctx.globalAlpha = Math.min(0.45, fillCap(fade * 0.45));
        ctx.fill();
        ctx.strokeStyle = c2;
        ctx.globalAlpha = fade * 0.85;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }
      // Inner rotated incandescent petals (color2)
      const innerCount = fast ? 4 : 6;
      for (let i = 0; i < innerCount; i++) {
        const ang = (i * Math.PI * 2) / innerCount - p * 0.4 + 0.35;
        const len = 14 * s * bloom;
        const wid = 4.8 * s * bloom;
        ctx.save();
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(len * 0.5, -wid, len, 0);
        ctx.quadraticCurveTo(len * 0.5, wid, 0, 0);
        ctx.closePath();
        ctx.fillStyle = c2;
        ctx.globalAlpha = fade * 0.82;
        ctx.fill();
        ctx.restore();
      }
      // Rising ember sparks (omitted at speedMult >= 2)
      if (!fast && p > 0.25) {
        const sp = (p - 0.25) / 0.75;
        ctx.fillStyle = c2;
        ctx.globalAlpha = (1 - sp) * 0.9;
        for (let i = 0; i < 4; i++) {
          const ex = ((i - 1.5) * 14 + Math.sin(p * 6 + i) * 4) * s;
          const ey = (-10 - sp * 34 - (i % 2) * 8) * s;
          ctx.beginPath();
          ctx.arc(ex, ey, 2.1 * s, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    } else if (fx.shape === 'rally_banner') {
      // Batch 4 #2: Planting war banner flagpole + waving swallowtail pennant + expanding command rings at (x2, y2)
      const cx = fx.x2;
      const cy = fx.y2 + 4;
      const plant = Math.min(1, p / 0.20);
      const fade = p > 0.75 ? Math.max(0, (1 - p) / 0.25) : 1;
      const dropOffset = (1 - plant) * 38 * s;
      const poleH = 44 * s;
      const wave = Math.sin(p * Math.PI * 5) * 3.5 * s;
      ctx.save();
      // Expanding golden command rings on ground once planted
      if (plant >= 0.85) {
        const ringCnt = fast ? 1 : 2;
        for (let i = 0; i < ringCnt; i++) {
          const rp = Math.min(1, Math.max(0, (p - 0.16 - i * 0.14) / 0.7));
          if (rp <= 0 || rp >= 1) continue;
          ctx.strokeStyle = i === 0 ? fx.color : c2;
          ctx.globalAlpha = (1 - rp) * fade * 0.85;
          ctx.lineWidth = (2.4 - i * 0.7) * s;
          ctx.beginPath();
          ctx.ellipse(cx, cy, (12 + rp * 36) * s, (6 + rp * 17) * s, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      // Flagpole + spearhead finial
      const baseY = cy - dropOffset;
      const topY = baseY - poleH;
      ctx.strokeStyle = c2;
      ctx.globalAlpha = fade * 0.95;
      ctx.lineWidth = 2.6 * s;
      ctx.beginPath();
      ctx.moveTo(cx, baseY);
      ctx.lineTo(cx, topY);
      ctx.stroke();
      // Waving swallowtail war banner pennant
      const fw = 26 * s;
      const fh = 16 * s;
      ctx.beginPath();
      ctx.moveTo(cx, topY + 3 * s);
      ctx.lineTo(cx + fw, topY + 4 * s + wave);
      ctx.lineTo(cx + fw * 0.72, topY + 3 * s + fh * 0.5 + wave * 0.6);
      ctx.lineTo(cx + fw, topY + 2 * s + fh + wave);
      ctx.lineTo(cx, topY + 3 * s + fh);
      ctx.closePath();
      ctx.fillStyle = fx.color;
      ctx.globalAlpha = Math.min(0.45, fillCap(fade * 0.45));
      ctx.fill();
      ctx.strokeStyle = c2;
      ctx.globalAlpha = fade * 0.92;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }
}
