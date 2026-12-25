/**
 * Gate Tactics Arena — Modern 2D Pixel Art Rendering Pipeline (0-Token, 60 FPS)
 * Style: Crisp integer-scaled pixel sprites (imageSmoothingEnabled = false)
 *        + soft 2D warm radial lighting + grounded elliptical shadows + pixel particles.
 * Supports seamless hot-swapping external PNG assets via web/data/pixel_sprite_manifest.json.
 */

export const PIXEL_TEMPLATES = {
  gate_portal: {
    palette: { '.': null, K: '#0f172a', S: '#475569', L: '#94a3b8', B: '#2563eb', C: '#38bdf8', W: '#e0f2fe' },
    grid: [
      '....KKKKKKKK....',
      '..KKSSSSSSSSKK..',
      '.KSSLLBBBBLLSSK.',
      '.KSLBBCCCCBBLSK.',
      'KSLBBCCWWCCBBLSK',
      'KSLBCWWWWWWCBLSK',
      'KSLBCWCCCCWCBLSK',
      'KSLBCWCWWCWCBLSK',
      'KSLBCWCCCCWCBLSK',
      'KSLBCWWWWWWCBLSK',
      'KSLBBCCWWCCBBLSK',
      'KSLBBBCCCCBBBLSK',
      'KSSLLBBBBBBLLSSK',
      'KKSSSSSSSSSSSSKK',
      '.KKKKKKKKKKKKKK.',
      '................',
    ],
  },
  campfire_rest: {
    palette: { '.': null, K: '#1c1917', W: '#78350f', L: '#b45309', R: '#ea580c', O: '#f97316', Y: '#fde047', H: '#fef9c3' },
    grid: [
      '.......YY.......',
      '......YOOY......',
      '.....YOYYOY.....',
      '....ROYYYYOR....',
      '....ROYHHYOR....',
      '...RROYYYYORR...',
      '...RROYHHYORR...',
      '....RROYYORR....',
      '.....RRRRRR.....',
      '..KKWWLLLLWWKK..',
      '.KWWLLWWWWLLWWK.',
      '.KLLWWKKKKWWLLK.',
      '..KKWWLLLLWWKK..',
      '....KKKKKKKK....',
      '................',
      '................',
    ],
  },
  tent_camp: {
    palette: { '.': null, K: '#1c1917', C: '#d97706', L: '#f59e0b', H: '#fde68a', D: '#78350f', I: '#292524' },
    grid: [
      '.......KK.......',
      '......KHHK......',
      '.....KHLLHK.....',
      '....KHLLLLHK....',
      '...KHLLCCLLHK...',
      '..KHLLCCCCLLHK..',
      '..KLLCCCCCCLLK..',
      '.KLLCCKKKKCCLLK.',
      '.KLCCKIIIIKCCLK.',
      'KLCCKIIIIIIKCCLK',
      'KCCCKIIIIIIKCCCK',
      'KCCDKIIIIIIKDCCK',
      'KDDDKIIIIIIKDDDK',
      'KKKKKKKKKKKKKKKK',
      '................',
      '................',
    ],
  },
  crystal_t1: {
    palette: { '.': null, K: '#0f172a', D: '#1d4ed8', M: '#38bdf8', L: '#bae6fd', W: '#f0f9ff' },
    grid: [
      '................',
      '.......KK.......',
      '......KWWK......',
      '.....KWLMMK.....',
      '....KWLMMMDK....',
      '...KWLMMMMDK....',
      '..KKWLMMMMDKK...',
      '.KWLKMMMMDKLMK..',
      '.KWMKMMMMDKMDK..',
      '.KMDKMMMMDKDDK..',
      '..KDKMMMMDKDK...',
      '..KDDMMMMDDDK...',
      '...KKDDDDDKK....',
      '....KKKKKKK.....',
      '................',
      '................',
    ],
  },
  crystal_t2: {
    palette: { '.': null, K: '#1e1b4b', D: '#6d28d9', M: '#a855f7', L: '#e9d5ff', W: '#faf5ff' },
    grid: [
      '......KK........',
      '.....KWWK.......',
      '....KWLMMK..KK..',
      '...KWLMMMDKKWLK.',
      '...KWLMMMMDKWMK.',
      '..KWLMMMMMDKMDK.',
      '.KKWLMMMMMDKDDK.',
      'KWLKMMMMMMDKDK..',
      'KWMKMMMMMMDKDK..',
      'KMDKMMMMMMDDK...',
      '.KDKMMMMMMDDK...',
      '.KDDMMMMMMDK....',
      '..KKDDDDDDKK....',
      '....KKKKKK......',
      '................',
      '................',
    ],
  },
  crystal_motherlode: {
    palette: { '.': null, K: '#1c1917', D: '#b45309', M: '#f59e0b', L: '#fde047', W: '#fefce8', P: '#c084fc' },
    grid: [
      '.......KK.......',
      '......KWWK......',
      '....KKWLMMKK....',
      '...KWLWLMMMWK...',
      '..KWLMLMMMMMPK..',
      '.KKWMLMMMMMMPKK.',
      'KWLKMLMMMMMPKLMK',
      'KWMKMLMMMMMPKMDK',
      'KMDKMMMMMMMMKDDK',
      '.KDKMMMMMMMMKDK.',
      '.KDDMMMMMMMMDDK.',
      '..KDDMMMMMMDDK..',
      '...KKDDDDDDKK...',
      '....KKKKKKKK....',
      '................',
      '................',
    ],
  },
  monster_normal: {
    palette: { '.': null, K: '#111827', R: '#b91c1c', M: '#ef4444', L: '#fca5a5', Y: '#fde047', W: '#ffffff' },
    grid: [
      '................',
      '..KK........KK..',
      '.KRRK......KRRK.',
      '.KRMKKKKKKKKMRK.',
      '..KRMMMMMMMMRK..',
      '..KMMLLMMLLMMK..',
      '.KMMYYKMMKYYMMK.',
      '.KMMMMMMMMMMMMK.',
      '.KMMRRRRRRRRMMK.',
      '.KMRWWRRRRWWMRK.',
      '..KRRRRRRRRRRK..',
      '...KRRKKKKRRK...',
      '..KRRK....KRRK..',
      '..KKK......KKK..',
      '................',
      '................',
    ],
  },
  monster_frenzied: {
    palette: { '.': null, K: '#1f0933', P: '#a21caf', M: '#ec4899', L: '#f0abfc', Y: '#fef08a', W: '#ffffff' },
    grid: [
      '.LL..........LL.',
      '..KK........KK..',
      '.KPPK..LL..KPPK.',
      '.KPMKKKKKKKKMPK.',
      'L.KPMMMMMMMMPK.L',
      '..KMMLLMMLLMMK..',
      '.KMMYYKMMKYYMMK.',
      '.KMMMMMMMMMMMMK.',
      '.KMMPPPPPPPPMMK.',
      '.KMPWWPPPPWWMPK.',
      '..KPPPPPPPPPPK..',
      '...KPPKKKKPPK...',
      '..KPPK....KPPK..',
      '..KKK......KKK..',
      '................',
      '................',
    ],
  },
  monster_boss: {
    palette: { '.': null, K: '#111827', G: '#f59e0b', Y: '#fde047', R: '#991b1b', M: '#ea580c', W: '#ffffff' },
    grid: [
      '...K..KKKK..K...',
      '..KGYKGGGGKYGK..',
      '..KGGGGGGGGGGK..',
      '.KKMMMMMMMMMMKK.',
      'KRRMMMMMMMMMMRRK',
      'KRMMYYKMMKYYMMRK',
      'KRMMMMMMMMMMMMRK',
      'KRMMRRRRRRRRMMRK',
      '.KMRWWRRRRWWMRK.',
      '.KMRRRRRRRRRMRK.',
      '..KRRRRRRRRRRK..',
      '..KRRKKRRKKRRK..',
      '.KRRK..KK..KRRK.',
      '.KKK........KKK.',
      '................',
      '................',
    ],
  },
  area_boss: {
    palette: { '.': null, K: '#09090b', G: '#fbbf24', R: '#e11d48', D: '#881337', F: '#fb7185', W: '#ffffff' },
    grid: [
      '.KK...KKKK...KK.',
      'KGGK.KGGGGK.KGGK',
      '.KGKKRRRRRRKKGK.',
      '..KRRFFFFFFRRK..',
      '.KRRFRRRRRRFRRK.',
      'KDRRWWKRRKWWDRDK',
      'KDRRRRRRRRRRRDDK',
      'KDRRDDDDDDDDRDDK',
      'KDRDWWRRRRWWDDRK',
      '.KDDDDDDDDDDDDK.',
      '..KDDDRRRRDDDKK.',
      '..KDDK.KK.KDDK..',
      '.KDDK......KDDK.',
      '.KKK........KKK.',
      '................',
      '................',
    ],
  },
  squad_player: {
    palette: { '.': null, K: '#0f172a', G: '#f59e0b', Y: '#fde047', B: '#2563eb', L: '#60a5fa', W: '#ffffff' },
    grid: [
      '.......KK.......',
      '......KYYK......',
      '.....KGGGGK.....',
      '....KGBWWBGK....',
      '....KGBLLBGK....',
      '...KGBBLLBBGK...',
      '...KGBBWWBBGK...',
      '...KGBBLLBBGK...',
      '....KGBBBBGK....',
      '....KGGGGGGK....',
      '.....KGGGGK.....',
      '......KGGK......',
      '.......KK.......',
      '......KWWK......',
      '......KKKK......',
      '................',
    ],
  },
  squad_npc: {
    palette: { '.': null, K: '#0f172a', S: '#94a3b8', W: '#e2e8f0', C: '#38bdf8', D: '#0284c7' },
    grid: [
      '.......KK.......',
      '......KWWK......',
      '.....KSSSSK.....',
      '....KSCWWCSK....',
      '....KSCCCCSK....',
      '...KSCCDDCCSK...',
      '...KSCDWWCDSK...',
      '...KSCCCCCCSK...',
      '....KSDDDDSK....',
      '....KSSSSSSK....',
      '.....KSSSSK.....',
      '......KSSK......',
      '.......KK.......',
      '......KSSK......',
      '......KKKK......',
      '................',
    ],
  },
  actor_main: {
    palette: { '.': null, K: '#0f172a', H: '#92400e', S: '#fed7aa', G: '#f59e0b', Y: '#fde047', B: '#1d4ed8', D: '#1e293b' },
    grid: [
      '.....KKKKKK.....',
      '....KHHHHHHK....',
      '...KHHHHHHHHK...',
      '...KHSSSSSSHK...',
      '...KSSKSSKSSK...',
      '....KSSSSSSK....',
      '...KKGGGGGGKK...',
      '..KGGGYGGYGGGK..',
      '..KGGGBBBBGGGK..',
      '..KSKBBBBBBKSK..',
      '...KKBBBBBBKK...',
      '....KDDDDDDK....',
      '....KDDKKDDK....',
      '....KKK..KKK....',
      '................',
      '................',
    ],
  },
  actor_reserve: {
    palette: { '.': null, K: '#0f172a', H: '#475569', S: '#fed7aa', C: '#0284c7', L: '#38bdf8', B: '#78350f', D: '#1e293b' },
    grid: [
      '.....KKKKKK.....',
      '....KHHHHHHK....',
      '...KHHHHHHHHK...',
      '...KHSSSSSSHK...',
      '...KSSKSSKSSK...',
      '....KSSSSSSK....',
      '..KKKCCCCCCKK...',
      '.KBBKCLCCLCKK...',
      '.KBBKCCCCCCK....',
      '.KBBKCCCCCCKSK..',
      '..KKKCCCCCCKK...',
      '....KDDDDDDK....',
      '....KDDKKDDK....',
      '....KKK..KKK....',
      '................',
      '................',
    ],
  },
};

export function preparePixelContext(ctx) {
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  if ('webkitImageSmoothingEnabled' in ctx) ctx.webkitImageSmoothingEnabled = false;
  if ('mozImageSmoothingEnabled' in ctx) ctx.mozImageSmoothingEnabled = false;
}

export function bakePixelSpriteCanvas(templateId, tintOverride = null) {
  const tpl = PIXEL_TEMPLATES[templateId];
  if (!tpl || typeof document === 'undefined') return null;
  const h = tpl.grid.length;
  const w = tpl.grid[0].length;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  preparePixelContext(ctx);
  for (let y = 0; y < h; y++) {
    const row = tpl.grid[y];
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      let col = tpl.palette[ch];
      if (!col) continue;
      if (tintOverride && (ch === 'C' || ch === 'D')) {
        col = tintOverride;
      }
      ctx.fillStyle = col;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return canvas;
}

export function drawGroundShadow(ctx, x, y, rx = 8, ry = 3.5, alpha = 0.42) {
  if (!ctx) return;
  ctx.save();
  ctx.fillStyle = `rgba(4, 8, 16, ${alpha})`;
  ctx.beginPath();
  ctx.ellipse(Math.round(x), Math.round(y), Math.max(2, Math.round(rx)), Math.max(1, Math.round(ry)), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawWarmLightGlow(ctx, x, y, radius, colorRgba = 'rgba(251,146,60,0.45)', pulsePhase = 0) {
  if (!ctx || !colorRgba || radius <= 0) return;
  const r = Math.max(4, radius * (1 + 0.08 * Math.sin(pulsePhase)));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const grad = ctx.createRadialGradient(x, y, 1, x, y, r);
  grad.addColorStop(0, colorRgba);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(Math.round(x), Math.round(y), r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export class PixelSpriteAtlas {
  constructor() {
    this.manifest = null;
    this.cache = new Map();
    this.externalImages = new Map();
  }

  async loadManifest(url = 'data/pixel_sprite_manifest.json') {
    if (typeof fetch !== 'function') return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      this.manifest = await res.json();
      if (this.manifest?.autoProbeExternalPng && typeof Image !== 'undefined') {
        const base = this.manifest.assetBaseDir || 'assets/pixel_sprites';
        for (const [id, entry] of Object.entries(this.manifest.sprites || {})) {
          if (!entry?.png) continue;
          const img = new Image();
          img.onload = () => { this.externalImages.set(id, img); };
          img.src = `${base}/${entry.png}`;
        }
      }
      return this.manifest;
    } catch {
      return null;
    }
  }

  getSprite(id, tintOverride = null) {
    if (this.externalImages.has(id)) {
      const extImg = this.externalImages.get(id);
      if (!tintOverride) return extImg;
      const extTintKey = `ext::${id}::${tintOverride}`;
      if (this.cache.has(extTintKey)) return this.cache.get(extTintKey);
      if (typeof document !== 'undefined') {
        const w = extImg.naturalWidth || 16;
        const h = extImg.naturalHeight || 16;
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const g = c.getContext('2d');
        preparePixelContext(g);
        g.drawImage(extImg, 0, 0, w, h);
        // Crisp 3x3 guild-color plume/badge at top-right so rival NPC guilds keep distinct colors
        g.fillStyle = '#0f172a';
        g.fillRect(w - 5, 0, 5, 5);
        g.fillStyle = tintOverride;
        g.fillRect(w - 4, 1, 3, 3);
        this.cache.set(extTintKey, c);
        return c;
      }
      return extImg;
    }
    const cacheKey = tintOverride ? `${id}::${tintOverride}` : id;
    if (this.cache.has(cacheKey)) return this.cache.get(cacheKey);
    const baked = bakePixelSpriteCanvas(id, tintOverride);
    if (baked) this.cache.set(cacheKey, baked);
    return baked;
  }

  getGlowMeta(id) {
    const entry = this.manifest?.sprites?.[id];
    if (entry) return { glow: entry.glow || null, glowRadius: entry.glowRadius || 0 };
    const fallback = {
      gate_portal: { glow: 'rgba(88,166,255,0.42)', glowRadius: 1.6 },
      campfire_rest: { glow: 'rgba(251,146,60,0.48)', glowRadius: 1.9 },
      tent_camp: { glow: 'rgba(251,191,36,0.34)', glowRadius: 1.5 },
      crystal_t1: { glow: 'rgba(121,192,255,0.34)', glowRadius: 1.2 },
      crystal_t2: { glow: 'rgba(210,168,255,0.42)', glowRadius: 1.35 },
      crystal_motherlode: { glow: 'rgba(255,216,102,0.52)', glowRadius: 1.7 },
      monster_frenzied: { glow: 'rgba(217,70,239,0.55)', glowRadius: 1.75 },
      monster_boss: { glow: 'rgba(249,115,22,0.48)', glowRadius: 1.8 },
      area_boss: { glow: 'rgba(244,63,94,0.58)', glowRadius: 2.1 },
      squad_player: { glow: 'rgba(255,216,102,0.36)', glowRadius: 1.45 },
    };
    return fallback[id] || { glow: null, glowRadius: 0 };
  }

  drawSprite(ctx, id, cx, cy, drawSize = 16, opts = {}) {
    if (!ctx) return false;
    const { shadow = true, glow = true, pulsePhase = 0, tint = null } = opts;
    const sz = Math.max(8, Math.round(drawSize));
    if (glow) {
      const gm = this.getGlowMeta(id);
      if (gm.glow) drawWarmLightGlow(ctx, cx, cy, sz * gm.glowRadius * 0.65, gm.glow, pulsePhase);
    }
    if (shadow) {
      drawGroundShadow(ctx, cx, cy + sz * 0.42, sz * 0.38, sz * 0.16);
    }
    const img = this.getSprite(id, tint);
    if (!img) return false;
    preparePixelContext(ctx);
    ctx.drawImage(img, Math.round(cx - sz / 2), Math.round(cy - sz / 2), sz, sz);
    return true;
  }
}

export class PixelParticleSystem {
  constructor(maxParticles = 96) {
    this.maxParticles = maxParticles;
    this.particles = [];
  }

  spawn({ x, y, vx = 0, vy = -12, size = 2, color = '#fde047', life = 1.0 }) {
    if (this.particles.length >= this.maxParticles) {
      this.particles.shift();
    }
    this.particles.push({ x, y, vx, vy, size: Math.max(1, Math.round(size)), color, life, maxLife: Math.max(0.05, life) });
  }

  update(dtSec = 0.016) {
    const dt = Math.max(0, Math.min(0.25, dtSec));
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
  }

  render(ctx) {
    if (!ctx || this.particles.length === 0) return;
    ctx.save();
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
    ctx.restore();
  }
}
