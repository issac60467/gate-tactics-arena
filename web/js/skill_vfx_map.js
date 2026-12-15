/**
 * Gate Tactics Arena — Data-Driven Skill VFX Registry (Batch 1: Single-Stat 401–406, 30 Skills)
 * Pure visual presentation layer (0-Asset, 60 FPS).
 * Unmapped dual-stat skills (407–421) return null and gracefully use existing fallback VFX.
 */

export const SKILL_VFX_MAP = {
  // === 401 STR（力量系）===
  sk_401_1: { shape: 'slash', color: '#f97316', color2: '#fef08a', size: 1.3, duration: 18, subShape: 'shockwave', subSize: 0.8 },
  sk_401_2: { shape: 'shadow_dash', color: '#d97706', color2: '#fde68a', size: 1.1, duration: 15, subShape: 'shockwave', subSize: 0.75 },
  sk_401_3: { shape: 'crescent_wave', color: '#fb923c', color2: '#ffffff', size: 1.1, duration: 18 },
  sk_401_4: {
    shape: 'crescent_wave', color: '#ea580c', color2: '#fef08a', size: 1.5, duration: 22, subShape: 'dust_puff', subSize: 1.0,
    variants: {
      sk_401_4_b2: { shape: 'vortex_ring', color: '#ea580c', color2: '#fef08a', size: 1.55, duration: 22, subShape: 'shockwave', subSize: 1.15 },
    },
  },
  sk_401_5: { shape: 'impact_drop', color: '#f59e0b', color2: '#ffffff', size: 1.35, duration: 24, subShape: 'shockwave', subSize: 1.1 },

  // === 402 CON（體質系）===
  sk_402_1: { shape: 'shield_dome', color: '#94a3b8', color2: '#e2e8f0', size: 0.9, duration: 14 },
  sk_402_2: {
    shape: 'shockwave', color: '#b45309', color2: '#fde68a', size: 1.4, duration: 20, subShape: 'dust_puff', subSize: 1.1,
    variants: {
      sk_402_2_b1: { shape: 'crescent_wave', color: '#b45309', color2: '#fde68a', size: 1.55, duration: 20, subShape: 'dust_puff', subSize: 1.2 },
    },
  },
  sk_402_3: { shape: 'shadow_dash', color: '#b45309', color2: '#fbbf24', size: 1.25, duration: 18, subShape: 'shockwave', subSize: 0.9 },
  sk_402_4: { shape: 'shield_dome', color: '#eab308', color2: '#fef9c3', size: 1.3, duration: 22, subShape: 'heal_pillar', subSize: 0.75 },
  sk_402_5: { shape: 'impact_drop', color: '#92400e', color2: '#fcd34d', size: 1.6, duration: 26, subShape: 'shockwave', subSize: 1.35 },

  // === 403 AGI（敏捷系）===
  sk_403_1: { shape: 'slash', color: '#22c55e', color2: '#bbf7d0', size: 0.95, duration: 14, subShape: 'curse_sigil', subSize: 0.65 },
  sk_403_2: { shape: 'target_reticle', color: '#ef4444', color2: '#fca5a5', size: 1.0, duration: 16 },
  sk_403_3: {
    shape: 'orb_bolt', color: '#94a3b8', color2: '#f1f5f9', size: 1.25, duration: 16, subShape: 'dust_puff', subSize: 1.85,
    variants: {
      sk_403_3_b1: { shape: 'orb_bolt', color: '#22c55e', color2: '#bbf7d0', size: 1.3, duration: 16, subShape: 'dust_puff', subSize: 1.9 },
    },
  },
  sk_403_4: { shape: 'shadow_dash', color: '#4c1d95', color2: '#a78bfa', size: 1.0, duration: 16, subShape: 'dust_puff', subSize: 0.85 },
  sk_403_5: { shape: 'thrust', color: '#dc2626', color2: '#ffffff', size: 1.3, duration: 16, subShape: 'ko_burst', subSize: 0.8 },

  // === 404 PER（感知系）===
  sk_404_1: { shape: 'target_reticle', color: '#38bdf8', color2: '#e0f2fe', size: 0.95, duration: 15 },
  sk_404_2: { shape: 'arrow_arc', color: '#f43f5e', color2: '#fef08a', size: 1.1, duration: 18, subShape: 'shockwave', subSize: 0.9 },
  sk_404_3: { shape: 'target_reticle', color: '#f59e0b', color2: '#fef3c7', size: 1.1, duration: 18, subShape: 'curse_sigil', subSize: 0.75 },
  sk_404_4: { shape: 'heal_pillar', color: '#0ea5e9', color2: '#e0f2fe', size: 0.95, duration: 16 },
  sk_404_5: { shape: 'thrust', color: '#0284c7', color2: '#ffffff', size: 1.45, duration: 20, subShape: 'target_reticle', subSize: 0.9 },

  // === 405 MAG（魔力系）===
  sk_405_1: { shape: 'orb_bolt', color: '#8b5cf6', color2: '#ede9fe', size: 1.0, duration: 16 },
  sk_405_2: { shape: 'heal_pillar', color: '#7c3aed', color2: '#ddd6fe', size: 1.0, duration: 18, subShape: 'curse_sigil', subSize: 0.8 },
  sk_405_3: { shape: 'curse_sigil', color: '#a855f7', color2: '#f3e8ff', size: 1.4, duration: 18 },
  sk_405_4: { shape: 'shield_dome', color: '#06b6d4', color2: '#cffafe', size: 1.25, duration: 20 },
  sk_405_5: { shape: 'vortex_ring', color: '#9333ea', color2: '#f0abfc', size: 1.65, duration: 28, subShape: 'shockwave', subSize: 1.25 },

  // === 406 CHA（魅力系）===
  sk_406_1: { shape: 'heal_pillar', color: '#4ade80', color2: '#fef9c3', size: 1.1, duration: 18 },
  sk_406_2: { shape: 'shield_dome', color: '#facc15', color2: '#ffffff', size: 1.2, duration: 18 },
  sk_406_3: { shape: 'tether_link', color: '#fbbf24', color2: '#fef08a', size: 1.0, duration: 18, subShape: 'heal_pillar', subSize: 0.7 },
  sk_406_4: { shape: 'tether_link', color: '#f472b6', color2: '#fbcfe8', size: 1.15, duration: 22, subShape: 'shield_dome', subSize: 0.8 },
  sk_406_5: { shape: 'heal_pillar', color: '#22c55e', color2: '#fef08a', size: 1.5, duration: 26, subShape: 'shockwave', subSize: 1.2 },

  // === 407 STR+PER（重弩／砲台系）===
  sk_407_1: { shape: 'thrust', color: '#f97316', color2: '#fef08a', size: 1.35, duration: 16, subShape: 'shockwave', subSize: 0.85 },
  sk_407_2: { shape: 'thrust', color: '#ea580c', color2: '#ffffff', size: 1.4, duration: 18, subShape: 'ko_burst', subSize: 0.85 },
  sk_407_3: { shape: 'shockwave', color: '#d97706', color2: '#fef08a', size: 1.15, duration: 16, subShape: 'target_reticle', subSize: 1.0 },
  sk_407_4: { shape: 'dragon_bolt', color: '#dc2626', color2: '#fef08a', size: 1.45, duration: 24, subShape: 'shockwave', subSize: 1.3 },

  // === 408 CON+MAG（岩土／重力系）===
  sk_408_1: { shape: 'shield_dome', color: '#a16207', color2: '#67e8f9', size: 1.3, duration: 20, subShape: 'earth_spikes', subSize: 0.7 },
  sk_408_2: { shape: 'impact_drop', color: '#ea580c', color2: '#fde047', size: 1.7, duration: 28, subShape: 'shockwave', subSize: 1.5 },
  sk_408_3: { shape: 'earth_hand', color: '#92400e', color2: '#fcd34d', size: 1.25, duration: 24, subShape: 'curse_sigil', subSize: 0.9 },
  sk_408_4: { shape: 'earth_spikes', color: '#78350f', color2: '#a855f7', size: 1.5, duration: 22, subShape: 'shockwave', subSize: 1.2 },

  // === 409 CON+CHA（聖光／庇護系）===
  sk_409_1: { shape: 'heal_pillar', color: '#38bdf8', color2: '#ffffff', size: 1.15, duration: 16, subShape: 'shockwave', subSize: 0.8 },
  sk_409_2: { shape: 'curse_sigil', color: '#facc15', color2: '#fef9c3', size: 1.45, duration: 22, subShape: 'shield_dome', subSize: 1.1 },
  sk_409_3: { shape: 'shield_dome', color: '#eab308', color2: '#ffffff', size: 1.5, duration: 24, subShape: 'shockwave', subSize: 1.1 },
  sk_409_4: { shape: 'tether_link', color: '#f59e0b', color2: '#fef3c7', size: 1.2, duration: 22, subShape: 'shield_dome', subSize: 0.85 },

  // === 410 AGI+PER（游擊／箭雨系）===
  sk_410_1: { shape: 'shadow_dash', color: '#312e81', color2: '#818cf8', size: 1.1, duration: 16, subShape: 'dust_puff', subSize: 0.9 },
  sk_410_2: { shape: 'arrow_rain', color: '#38bdf8', color2: '#ffffff', size: 1.45, duration: 24, subShape: 'dust_puff', subSize: 1.1 },
  sk_410_3: { shape: 'thrust', color: '#2dd4bf', color2: '#ccfbf1', size: 1.15, duration: 15, subShape: 'dust_puff', subSize: 0.9 },
  sk_410_4: {
    shape: 'impact_drop', color: '#0ea5e9', color2: '#fef08a', size: 1.35, duration: 18, subShape: 'target_reticle', subSize: 0.95,
    variants: {
      sk_410_4_b1: { shape: 'impact_drop', color: '#0284c7', color2: '#fef08a', size: 1.25, duration: 16, count: 3, subShape: 'target_reticle', subSize: 0.95 },
    },
  },

  // === 411 AGI+MAG（雷電／磁極系）===
  sk_411_1: { shape: 'shadow_dash', color: '#38bdf8', color2: '#fef08a', size: 1.15, duration: 14, subShape: 'lightning_bolt', subSize: 0.9 },
  sk_411_2: { shape: 'lightning_bolt', color: '#0284c7', color2: '#fef9c3', size: 1.3, duration: 18, subShape: 'shockwave', subSize: 0.9 },
  sk_411_3: { shape: 'lightning_bolt', color: '#2563eb', color2: '#fde047', size: 1.5, duration: 22, subShape: 'curse_sigil', subSize: 1.2 },
  sk_411_4: { shape: 'tether_link', color: '#ec4899', color2: '#38bdf8', size: 1.35, duration: 24, subShape: 'vortex_ring', subSize: 1.15 },

  // === 412 AGI+CHA（風行／鼓舞系）===
  sk_412_1: { shape: 'vortex_ring', color: '#2dd4bf', color2: '#ccfbf1', size: 1.5, duration: 22, subShape: 'shockwave', subSize: 1.2 },
  sk_412_2: { shape: 'shockwave', color: '#5eead4', color2: '#fef08a', size: 1.2, duration: 16, subShape: 'heal_pillar', subSize: 0.75 },
  sk_412_3: { shape: 'shadow_dash', color: '#38bdf8', color2: '#e0f2fe', size: 1.15, duration: 16, subShape: 'dust_puff', subSize: 0.9 },
  sk_412_4: { shape: 'tether_link', color: '#34d399', color2: '#fef9c3', size: 1.1, duration: 18, subShape: 'shockwave', subSize: 0.8 },

  // === 413 PER+MAG（冰霜／滅殺炮系）===
  sk_413_1: { shape: 'ice_shard', color: '#38bdf8', color2: '#e0f2fe', size: 1.2, duration: 20, subShape: 'curse_sigil', subSize: 0.85 },
  sk_413_2: { shape: 'shield_dome', color: '#0ea5e9', color2: '#ffffff', size: 1.25, duration: 20, subShape: 'ice_shard', subSize: 0.85 },
  sk_413_3: { shape: 'blizzard_snow', color: '#38bdf8', color2: '#f0f9ff', size: 1.45, duration: 36, subShape: 'vortex_ring', subSize: 1.25 },
  sk_413_4: { shape: 'beam_laser', color: '#06b6d4', color2: '#ffffff', size: 1.65, duration: 26, subShape: 'shockwave', subSize: 1.35 },

  // === 414 PER+CHA（夥伴／先知系）===
  sk_414_1: { shape: 'arrow_arc', color: '#f59e0b', color2: '#fef08a', size: 1.1, duration: 16, subShape: 'curse_sigil', subSize: 0.85 },
  sk_414_2: { shape: 'impact_drop', color: '#b45309', color2: '#fde68a', size: 1.25, duration: 18, subShape: 'dust_puff', subSize: 1.0 },
  sk_414_3: { shape: 'shadow_dash', color: '#38bdf8', color2: '#fef08a', size: 1.1, duration: 16, subShape: 'target_reticle', subSize: 0.8 },
  sk_414_4: { shape: 'vortex_ring', color: '#a855f7', color2: '#fef08a', size: 1.4, duration: 24, subShape: 'heal_pillar', subSize: 1.0 },

  // === 415 MAG+CHA（潮汐／心智系）===
  sk_415_1: { shape: 'water_vortex', color: '#67e8f9', color2: '#e0e7ff', size: 1.45, duration: 22 },
  sk_415_2: { shape: 'water_vortex', color: '#0ea5e9', color2: '#e0f2fe', size: 1.35, duration: 20, subShape: 'heal_pillar', subSize: 0.9 },
  sk_415_3: { shape: 'curse_sigil', color: '#7e22ce', color2: '#f472b6', size: 1.2, duration: 20, subShape: 'ko_burst', subSize: 0.8 },
  sk_415_4: { shape: 'water_vortex', color: '#1e3a8a', color2: '#38bdf8', size: 1.7, duration: 28, subShape: 'shockwave', subSize: 1.4 },

  // === 416 CON+AGI（武學／八卦系）===
  sk_416_1: { shape: 'impact_drop', color: '#d97706', color2: '#fef3c7', size: 1.2, duration: 18, subShape: 'shockwave', subSize: 0.95 },
  sk_416_2: { shape: 'chain_hook', color: '#94a3b8', color2: '#e0f2fe', size: 1.15, duration: 18, subShape: 'vortex_ring', subSize: 0.75 },
  sk_416_3: { shape: 'shadow_dash', color: '#e2e8f0', color2: '#38bdf8', size: 1.1, duration: 15, subShape: 'dust_puff', subSize: 0.8 },
  sk_416_4: { shape: 'curse_sigil', color: '#facc15', color2: '#1e293b', size: 1.5, duration: 22, subShape: 'shockwave', subSize: 1.1 },

  // === 417 STR+CON（突進／心眼／審判系）===
  sk_417_1: { shape: 'shadow_dash', color: '#f97316', color2: '#fef08a', size: 1.25, duration: 16, subShape: 'shockwave', subSize: 0.9 },
  sk_417_2: { shape: 'target_reticle', color: '#e2e8f0', color2: '#38bdf8', size: 1.05, duration: 16, subShape: 'shield_dome', subSize: 0.8 },
  sk_417_3: { shape: 'cross_slash', color: '#fb923c', color2: '#ffffff', size: 1.4, duration: 18, subShape: 'ko_burst', subSize: 0.9 },
  sk_417_4: { shape: 'shadow_dash', color: '#eab308', color2: '#ffffff', size: 1.45, duration: 22, subShape: 'impact_drop', subSize: 1.2 },

  // === 418 STR+AGI（鎖鏈／飛斧／狂獵系）===
  sk_418_1: { shape: 'chain_hook', color: '#94a3b8', color2: '#f97316', size: 1.25, duration: 18, subShape: 'ko_burst', subSize: 0.75 },
  sk_418_2: { shape: 'impact_drop', color: '#d97706', color2: '#fef08a', size: 1.35, duration: 20, subShape: 'shockwave', subSize: 1.0 },
  sk_418_3: { shape: 'crescent_wave', color: '#dc2626', color2: '#fca5a5', size: 1.35, duration: 18, subShape: 'ko_burst', subSize: 0.85 },
  sk_418_4: { shape: 'cross_slash', color: '#991b1b', color2: '#f87171', size: 1.35, duration: 20, count: 2, subShape: 'ko_burst', subSize: 0.95 },

  // === 419 STR+MAG（魔劍／烈焰／紅蓮系）===
  sk_419_1: { shape: 'crescent_wave', color: '#ea580c', color2: '#fde047', size: 1.35, duration: 18, subShape: 'fire_bloom', subSize: 0.75 },
  sk_419_2: { shape: 'shield_dome', color: '#ea580c', color2: '#fef08a', size: 1.25, duration: 20, subShape: 'fire_bloom', subSize: 0.85 },
  sk_419_3: { shape: 'fire_bloom', color: '#ef4444', color2: '#fde047', size: 1.3, duration: 20, subShape: 'curse_sigil', subSize: 0.85 },
  sk_419_4: { shape: 'fire_bloom', color: '#dc2626', color2: '#fef9c3', size: 1.75, duration: 28, subShape: 'shockwave', subSize: 1.45 },

  // === 420 STR+CHA（統帥／戰旗／號令系）===
  sk_420_1: { shape: 'rally_banner', color: '#f59e0b', color2: '#fef08a', size: 1.15, duration: 18, subShape: 'tether_link', subSize: 0.9 },
  sk_420_2: { shape: 'slash', color: '#dc2626', color2: '#facc15', size: 1.35, duration: 18, subShape: 'rally_banner', subSize: 1.0 },
  sk_420_3: { shape: 'shadow_dash', color: '#eab308', color2: '#ffffff', size: 1.25, duration: 18, subShape: 'rally_banner', subSize: 0.95 },
  sk_420_4: { shape: 'rally_banner', color: '#ef4444', color2: '#fde047', size: 1.6, duration: 26, subShape: 'shockwave', subSize: 1.4 },

  // === 421 CON+PER（火力警戒／援護射擊系）===
  sk_421_1: { shape: 'arrow_arc', color: '#38bdf8', color2: '#fef08a', size: 1.05, duration: 14, subShape: 'target_reticle', subSize: 0.75 },
  sk_421_2: { shape: 'target_reticle', color: '#ef4444', color2: '#fde047', size: 1.5, duration: 20, subShape: 'shockwave', subSize: 1.2 },
  sk_421_3: { shape: 'target_reticle', color: '#f59e0b', color2: '#ffffff', size: 1.15, duration: 16, subShape: 'shield_dome', subSize: 0.8 },
  sk_421_4: { shape: 'thrust', color: '#dc2626', color2: '#fef08a', size: 1.4, duration: 18, subShape: 'ko_burst', subSize: 0.9 },
};

export function resolveSkillVfx(skillId, variantKey = null) {
  const base = SKILL_VFX_MAP[skillId];
  if (!base) return null;
  const override = variantKey && base.variants ? base.variants[variantKey] : null;
  return override ? { ...base, ...override } : base;
}
