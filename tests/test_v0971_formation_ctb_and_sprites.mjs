import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BattleSession } from '../web/js/combat_engine.js';
import { buildHexMap, offsetToCube } from '../web/js/hex_engine.js';
import { computeCombatStats } from '../web/js/formulas.js';
import {
  GAME_ICON_PATHS,
  FORMATION_CTB_META,
  collectBattleVirtualCtbTokens,
  renderVirtualCtbTokenHtml,
} from '../web/js/formation_ctb_icons.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function makeUnit(id, faction, col, row) {
  const baseStats = { STR: 30, CON: 30, AGI: 30, PER: 30, MAG: 35, CHA: 35 };
  return {
    id,
    name: id,
    faction,
    col,
    row,
    coord: offsetToCube(col, row),
    baseStats,
    effectiveStats: { ...baseStats },
    derived: computeCombatStats(baseStats),
    skills: [],
    gambits: [],
    equipment: {},
  };
}

function checkPng16x16(filePath) {
  assert.ok(fs.existsSync(filePath), `Missing PNG: ${filePath}`);
  const buf = fs.readFileSync(filePath);
  assert.ok(buf.length > 60, `Empty/corrupt PNG: ${filePath}`);
  // PNG magic: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at bytes 16..23
  assert.equal(buf[0], 0x89);
  assert.equal(buf[1], 0x50);
  assert.equal(buf[2], 0x4e);
  assert.equal(buf[3], 0x47);
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  assert.equal(w, 16, `${path.basename(filePath)} width=${w} != 16`);
  assert.equal(h, 16, `${path.basename(filePath)} height=${h} != 16`);
}

// 1. Verify all 10 Game-icons.net CC-BY 3.0 vector paths & formation metadata
assert.equal(Object.keys(GAME_ICON_PATHS).length, 10, '10 distinct Game-icons SVG paths expected');
for (const [k, d] of Object.entries(GAME_ICON_PATHS)) {
  assert.ok(typeof d === 'string' && d.startsWith('M') && d.length > 80, `Invalid SVG path for ${k}`);
}
for (const reqKind of [
  'thunder_jail', 'burning', 'fire_warn', 'abyss_vortex', 'sanctuary',
  'frost_ground', 'smoke', 'mirage_mist', 'bagua', 'tornado', 'wind_field', 'patrol_horn',
]) {
  assert.ok(FORMATION_CTB_META[reqKind], `Missing FORMATION_CTB_META[${reqKind}]`);
}
console.log('PASS [1/3] 10 Game-icons.net CC-BY 3.0 formation/horn SVG definitions verified');

// 2. Verify live BattleSession virtual CTB token extraction, speeds (280/200/150), ticking & patrol_horn countdown
const map = buildHexMap(JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/maps/map_arena_twin_hills.json'), 'utf8')));
const uAlly = makeUnit('ally_mage', 'ally', 2, 2);
const uEnemy = makeUnit('enemy_orc', 'enemy', 5, 3);
const sess = new BattleSession(map, [uAlly, uEnemy], {
  seed: 42,
  campfire_center: null,
  patrolReinforceFactory: (c, r, idx) => makeUnit(`reinforce_${idx}`, 'enemy', c, r),
});
const a = sess.getUnit('ally_mage');
const e = sess.getUnit('enemy_orc');
sess.placeGroundZone(a, 'thunder_jail', e.coord, 2, 2, 100); // speed 280
sess.placeGroundZone(a, 'sanctuary', a.coord, 1, 3, 1.0);    // speed 150
sess.placeGroundZone(e, 'frost_ground', a.coord, 1, 2, 1.0); // speed 200

let tokens = collectBattleVirtualCtbTokens(sess);
assert.equal(tokens.length, 4, 'Expected 3 ground zone tokens + 1 patrol_horn token');
const tj = tokens.find(t => t.kind === 'thunder_jail');
const sc = tokens.find(t => t.kind === 'sanctuary');
const fg = tokens.find(t => t.kind === 'frost_ground');
const ph = tokens.find(t => t.kind === 'patrol_horn');
assert.equal(tj.ctbSpeed, 280);
assert.equal(sc.ctbSpeed, 150);
assert.equal(fg.ctbSpeed, 200);
assert.equal(ph.badgeText, '5輪');

sess.tickGroundZoneVirtualBars(1.5); // 1.5 ticks -> tj: 1000-420=580, sc: 1000-225=775, fg: 1000-300=700
sess.cycleClock = 4350; // 650 clock distance away from cycle 6 (5000) -> final cycle glide!
sess.cycleNum = 5;
tokens = collectBattleVirtualCtbTokens(sess);
assert.equal(Math.round(tokens.find(t => t.kind === 'thunder_jail').ctb), 580);
assert.equal(Math.round(tokens.find(t => t.kind === 'sanctuary').ctb), 775);
assert.equal(Math.round(tokens.find(t => t.kind === 'frost_ground').ctb), 700);
const phFinal = tokens.find(t => t.kind === 'patrol_horn');
assert.equal(Math.round(phFinal.ctb), 650);
assert.equal(phFinal.badgeText, '將至');
const html = renderVirtualCtbTokenHtml(tj, tj.ctb, 1);
assert.ok(html.includes('ctb-zone-token') && html.includes('<svg') && html.includes('×2'));
console.log('PASS [2/3] Live BattleSession virtual CTB formation & patrol horn token extraction/ticking verified');

// 3. Verify all 14 Overworld manifest 16x16 PNGs & all 23 Guild Hall Kenney 16x16 PNGs exist on disk
const manifestPath = path.join(ROOT, 'web', 'data', 'pixel_sprite_manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
assert.equal(manifest.autoProbeExternalPng, true, 'autoProbeExternalPng should be enabled');
const spriteIds = Object.keys(manifest.sprites);
assert.equal(spriteIds.length, 14, 'Expected 14 manifest sprite entries');
for (const [, entry] of Object.entries(manifest.sprites)) {
  checkPng16x16(path.join(ROOT, 'web', manifest.assetBaseDir, entry.png));
}

const guildTileKeys = [
  'floor_stone', 'floor_wood', 'floor_brick', 'door_wood', 'door_arch',
  'bed', 'table', 'stool', 'anvil', 'forge_furnace', 'bookshelf',
  'alchemy_basin', 'chest', 'barrel', 'crate', 'potion_red',
  'potion_blue', 'potion_green', 'sword', 'shield', 'hammer',
  'signpost', 'target_dummy',
];
for (const gk of guildTileKeys) {
  checkPng16x16(path.join(ROOT, 'web', 'assets', 'pixel_sprites', 'guild', `${gk}.png`));
}
console.log('PASS [3/3] All 14 Overworld + 23 Guild Hall Kenney 16x16 CC0 PNG sprites verified on disk');
