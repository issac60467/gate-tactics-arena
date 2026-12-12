/**
 * Gate Tactics Arena — 10 Foundational 2D Canvas VFX Templates (0-Asset, 60 FPS)
 * Templates:
 * 1. slash        - Single curved melee slash arc
 * 2. cross_slash  - X-shaped dual cross slash (crit / scissor skills)
 * 3. thrust       - Linear piercing thrust streak
 * 4. arrow_arc    - Parabolic arced projectile (arrows / mud / thrown)
 * 5. orb_bolt     - Straight magic orb projectile with glow trail
 * 6. impact_drop  - Overhead meteor / flame pillar drop impact
 * 7. shield_dome  - Defensive stance / guard dome ring
 * 8. heal_pillar  - Rising green/gold healing light pillar & rings
 * 9. shockwave    - Expanding ground shockwave ring (stomp / howl / wall slam)
 * 10. curse_sigil - Expanding debuff / poison / root rune circle
 */

export class VfxManager {
  constructor() {
    this.effects = [];
  }

  clear() {
    this.effects = [];
  }

  spawn(cfg) {
    this.effects.push({
      shape: cfg.shape || 'slash',
      x1: cfg.x1 ?? cfg.x ?? 0,
      y1: cfg.y1 ?? cfg.y ?? 0,
      x2: cfg.x2 ?? cfg.x ?? 0,
      y2: cfg.y2 ?? cfg.y ?? 0,
      color: cfg.color || '#fff3c4',
      size: cfg.size || 1.0,
      t: 0,
      duration: cfg.duration || 18,
    });
  }

  updateAndDraw(ctx, speedMult = 1) {
    for (const fx of this.effects) {
      const p = Math.min(1, fx.t / fx.duration);
      this.drawEffect(ctx, fx, p);
      fx.t += speedMult;
    }
    this.effects = this.effects.filter(fx => fx.t <= fx.duration);
  }

  drawEffect(ctx, fx, p) {
    const alpha = Math.max(0, 1 - p);
    const s = fx.size;
    ctx.save();

    if (fx.shape === 'slash') {
      const ang = Math.atan2(fx.y2 - fx.y1, fx.x2 - fx.x1);
      ctx.translate(fx.x2, fx.y2 - 8);
      ctx.rotate(ang + (-0.55 + p * 0.75));
      const a = Math.sin(p * Math.PI);
      ctx.globalAlpha = a;
      // Outer colored blade arc
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = (9 - p * 5) * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, 28 * s, -Math.PI * 0.62, Math.PI * 0.35);
      ctx.stroke();
      // Bright white hot edge core
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = (3.5 - p * 2) * s;
      ctx.beginPath();
      ctx.arc(0, 0, 28 * s, -Math.PI * 0.52, Math.PI * 0.25);
      ctx.stroke();
    } else if (fx.shape === 'crescent_wave') {
      // True flying wide crescent sword-aura (新月斬 / 橫掃千軍 / 裂焰重斬)
      const ang = Math.atan2(fx.y2 - fx.y1, fx.x2 - fx.x1);
      const travel = Math.min(1, p * 1.25);
      const cx = fx.x1 + (fx.x2 - fx.x1) * (0.25 + travel * 0.95);
      const cy = fx.y1 + (fx.y2 - fx.y1) * (0.25 + travel * 0.95) - 10;
      const r = (34 + p * 18) * s;
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.globalAlpha = Math.sin(Math.min(1, p) * Math.PI);
      // Outer glowing aura crescent
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.arc(0, 0, r, -Math.PI * 0.48, Math.PI * 0.48, false);
      ctx.arc(-10 * s, 0, r * 0.86, Math.PI * 0.45, -Math.PI * 0.45, true);
      ctx.closePath();
      ctx.fill();
      // Razor-sharp white inner crescent core
      ctx.fillStyle = '#fffbe6';
      ctx.beginPath();
      ctx.arc(2 * s, 0, r * 0.92, -Math.PI * 0.40, Math.PI * 0.40, false);
      ctx.arc(-5 * s, 0, r * 0.84, Math.PI * 0.38, -Math.PI * 0.38, true);
      ctx.closePath();
      ctx.fill();
      // Trailing slash sparks
      for (let i = -2; i <= 2; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#ffd666' : '#ffffff';
        ctx.beginPath();
        ctx.arc((-14 - p * 16) * s, i * 11 * s, (3.2 - p * 2.2) * s, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (fx.shape === 'dust_puff') {
      ctx.globalAlpha = alpha * 0.58;
      ctx.fillStyle = fx.color || '#d9cbb3';
      for (let i = 0; i < 3; i++) {
        const ox = (i - 1) * (6 + p * 10);
        const oy = 10 - p * 7 + (i % 2) * 3;
        ctx.beginPath();
        ctx.arc(fx.x2 + ox, fx.y2 + oy, (4.5 - p * 2.5) * s, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (fx.shape === 'ko_burst') {
      ctx.globalAlpha = alpha;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.3;
        const d = (8 + p * 34) * s;
        const px = fx.x2 + Math.cos(a) * d;
        const py = fx.y2 - 6 + Math.sin(a) * d * 0.72 - p * 10;
        ctx.fillStyle = i % 2 === 0 ? fx.color : '#fffbe6';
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
    } else if (fx.shape === 'thrust') {
      const ang = Math.atan2(fx.y2 - fx.y1, fx.x2 - fx.x1);
      const ex = fx.x1 + (fx.x2 - fx.x1) * Math.min(1, p * 1.4);
      const ey = fx.y1 + (fx.y2 - fx.y1) * Math.min(1, p * 1.4);
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 4 * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex - Math.cos(ang) * 28 * s, ey - Math.sin(ang) * 28 * s);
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
      ctx.fillStyle = '#fff';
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
      ctx.globalAlpha = 1;
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.arc(x, y, 7 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x, y, 3.2 * s, 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.shape === 'impact_drop') {
      const dropY = fx.y2 - (1 - p) * 90;
      ctx.fillStyle = fx.color;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(fx.x2, dropY, 12 * s, 0, Math.PI * 2);
      ctx.fill();
      if (p > 0.6) {
        const rp = (p - 0.6) / 0.4;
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
      ctx.fillStyle = fx.color;
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.22;
      ctx.fill();
    } else if (fx.shape === 'heal_pillar') {
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = Math.sin(p * Math.PI);
      ctx.lineWidth = 2.5;
      const lift = p * 36;
      ctx.beginPath();
      ctx.ellipse(fx.x2, fx.y2 + 8 - lift, 20 * s, 9 * s, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = fx.color;
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.22;
      ctx.fillRect(fx.x2 - 14 * s, fx.y2 - 38, 28 * s, 46);
    } else if (fx.shape === 'shockwave') {
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = (4 - p * 2.5) * s;
      ctx.beginPath();
      ctx.ellipse(fx.x2, fx.y2 + 6, (14 + p * 46) * s, (7 + p * 24) * s, 0, 0, Math.PI * 2);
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
    }

    ctx.restore();
  }
}
