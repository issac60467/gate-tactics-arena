/**
 * Gate Tactics Arena — Pixel 2D Renderer & Sprite Manifest Unit Test (0-Token)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PIXEL_TEMPLATES,
  PixelSpriteAtlas,
  PixelParticleSystem,
  preparePixelContext,
} from '../web/js/pixel_renderer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

// 1. Validate manifest JSON & 1-to-1 coverage with procedural 16x16 templates
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'web', 'data', 'pixel_sprite_manifest.json'), 'utf8'));
const spriteIds = Object.keys(manifest.sprites || {});
assert.equal(spriteIds.length, 14, `Expected 14 manifest sprites, got ${spriteIds.length}`);

for (const id of spriteIds) {
  const tpl = PIXEL_TEMPLATES[id];
  assert.ok(tpl, `Missing procedural pixel template for ${id}`);
  assert.equal(tpl.grid.length, 16, `Template ${id} must have 16 rows`);
  for (let r = 0; r < 16; r++) {
    assert.equal(tpl.grid[r].length, 16, `Template ${id} row ${r} must be 16 chars`);
    for (const ch of tpl.grid[r]) {
      assert.ok(ch in tpl.palette, `Unknown palette key '${ch}' in template ${id} row ${r}`);
    }
  }
}
console.log('PASS [1/3] 14/14 16x16 pixel sprite templates & manifest schema verified');

// 2. Context setup & Atlas glow metadata
const fakeCtx = { imageSmoothingEnabled: true, webkitImageSmoothingEnabled: true };
preparePixelContext(fakeCtx);
assert.equal(fakeCtx.imageSmoothingEnabled, false);
assert.equal(fakeCtx.webkitImageSmoothingEnabled, false);

const atlas = new PixelSpriteAtlas();
atlas.manifest = manifest;
assert.ok(atlas.getGlowMeta('campfire_rest').glow.includes('251,146,60'));
assert.ok(atlas.getGlowMeta('monster_frenzied').glowRadius > 1.5);
console.log('PASS [2/3] Crisp pixel context & 2D warm light glow metadata verified');

// 3. Particle system lifecycle & cap enforcement
const ps = new PixelParticleSystem(8);
for (let i = 0; i < 12; i++) {
  ps.spawn({ x: 10, y: 20, vx: 5, vy: -10, size: 2, color: '#fde047', life: 0.5 });
}
assert.equal(ps.particles.length, 8, 'Particle system must enforce maxParticles cap');
ps.update(0.25);
assert.equal(ps.particles.length, 8);
assert.ok(ps.particles[0].y < 20, 'Particles must move upward');
ps.update(0.30);
assert.equal(ps.particles.length, 0, 'Expired particles must be pruned');
console.log('PASS [3/3] PixelParticleSystem cap, physics & pruning verified');
console.log('ALL Pixel 2D Rendering Pipeline tests PASSED!');
