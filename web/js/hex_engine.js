/**
 * Gate Tactics Arena — L0/L1 Pure JS Hex Engine (100% 0-Token, GitHub Pages Ready)
 * Exact 1:1 mirror of verified Python engine/hex_math.py & engine/los_pathing.py.
 */

export const MAP_COLS = 15;
export const MAP_ROWS = 13;
export const WALL_HEIGHT = 999;

// 0:E, 1:NE, 2:NW, 3:W, 4:SW, 5:SE
export const HEX_DIRS = [
  { q: 1, r: 0, s: -1 },
  { q: 1, r: -1, s: 0 },
  { q: 0, r: -1, s: 1 },
  { q: -1, r: 0, s: 1 },
  { q: -1, r: 1, s: 0 },
  { q: 0, r: 1, s: -1 },
];

export const FACING_MULT = { 0: 1.0, 1: 1.0, 2: 1.3, 3: 1.5 };

export function coordKey(c) {
  return `${c.q},${c.r},${c.s}`;
}

export function offsetToCube(col, row) {
  const q = col - Math.floor((row - (row & 1)) / 2);
  const r = row;
  const s = -q - r;
  return { q, r, s };
}

export function cubeToOffset(c) {
  const col = c.q + Math.floor((c.r - (c.r & 1)) / 2);
  const row = c.r;
  return { col, row };
}

export function hexDistance(a, b) {
  return Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.s - b.s));
}

export function distance3D(a, hA, b, hB) {
  return hexDistance(a, b) + Math.abs(hA - hB);
}

export function effectiveRange(baseRange, hSrc, hDst) {
  return Math.max(1, baseRange + Math.floor((hSrc - hDst) * 0.5));
}

export function hexNeighbors(c) {
  return HEX_DIRS.map(d => ({ q: c.q + d.q, r: c.r + d.r, s: c.s + d.s }));
}

export function hexDirectionIndex(src, dst) {
  if (src.q === dst.q && src.r === dst.r) return 0;
  const sq3 = Math.sqrt(3);
  const dq = dst.q - src.q;
  const dr = dst.r - src.r;
  const vx = sq3 * dq + (sq3 / 2) * dr;
  const vy = 1.5 * dr;
  let bestI = 0;
  let bestDot = -1e18;
  for (let i = 0; i < 6; i++) {
    const d = HEX_DIRS[i];
    const dx = sq3 * d.q + (sq3 / 2) * d.r;
    const dy = 1.5 * d.r;
    const dot = vx * dx + vy * dy;
    if (dot > bestDot) {
      bestDot = dot;
      bestI = i;
    }
  }
  return bestI;
}

export function facingMultiplier(attacker, target, targetFacing, shadowStance = false) {
  if (!attacker || !target || (attacker.q === target.q && attacker.r === target.r)) return 1.0;
  const dirToAtt = hexDirectionIndex(target, attacker);
  const tf = Number.isFinite(targetFacing) ? targetFacing : 0;
  const raw = ((dirToAtt - tf) % 6 + 6) % 6;
  const diff = Math.min(raw, 6 - raw);
  if (shadowStance && diff === 2) return 1.5;
  return FACING_MULT[diff] ?? 1.0;
}

function cubeRound(fq, fr, fs) {
  let rq = Math.round(fq);
  let rr = Math.round(fr);
  let rs = Math.round(fs);
  const dq = Math.abs(rq - fq);
  const dr = Math.abs(rr - fr);
  const ds = Math.abs(rs - fs);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  else rs = -rq - rr;
  return { q: rq, r: rr, s: rs };
}

/** 100% Symmetric Cube Lerp Line */
export function hexLine(a, b) {
  const n = hexDistance(a, b);
  if (n === 0) return [a];
  const canonical =
    a.q < b.q || (a.q === b.q && a.r < b.r) || (a.q === b.q && a.r === b.r && a.s <= b.s);
  const start = canonical ? a : b;
  const end = canonical ? b : a;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(
      cubeRound(
        start.q + (end.q - start.q) * t + 1e-6,
        start.r + (end.r - start.r) * t + 2e-6,
        start.s + (end.s - start.s) * t - 3e-6
      )
    );
  }
  return canonical ? pts : pts.reverse();
}

export function buildHexMap(jsonData) {
  const cols = jsonData.cols || MAP_COLS;
  const rows = jsonData.rows || MAP_ROWS;
  const tiles = new Map();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const coord = offsetToCube(c, r);
      tiles.set(coordKey(coord), {
        coord,
        col: c,
        row: r,
        terrain: 'plain',
        height: 0,
        durability: 0,
      });
    }
  }
  for (const ov of jsonData.overrides || []) {
    const coord = offsetToCube(ov.col, ov.row);
    const isWall = ov.terrain === 'wall';
    tiles.set(coordKey(coord), {
      coord,
      col: ov.col,
      row: ov.row,
      terrain: ov.terrain,
      height: ov.height ?? (isWall ? WALL_HEIGHT : 0),
      durability: ov.durability ?? (ov.terrain === 'fragile' ? 3 : 0),
    });
  }
  return { ...jsonData, cols, rows, tiles };
}

export function mutateHexMap(baseMap, seed) {
  // Simple deterministic LCG PRNG
  let s = (seed * 1664525 + 1013904223) >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const mirror = rand() < 0.5;
  const tiles = new Map();
  for (const t of baseMap.tiles.values()) {
    const nr = mirror ? baseMap.rows - 1 - t.row : t.row;
    const coord = offsetToCube(t.col, nr);
    tiles.set(coordKey(coord), { ...t, coord, row: nr });
  }
  const cands = [...tiles.values()].filter(t => t.col >= 4 && t.col <= 10 && t.terrain === 'plain');
  for (let i = cands.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [cands[i], cands[j]] = [cands[j], cands[i]];
  }
  for (const t of cands.slice(0, 4)) {
    if (rand() < 0.55) {
      t.terrain = 'bush';
      t.height = 0;
    } else {
      t.terrain = 'fragile';
      t.height = 1;
      t.durability = 3;
    }
  }
  return { ...baseMap, tiles, mutated: true, mirrored: mirror };
}

export function hasDirectLoS(hmap, src, dst, occupiedKeys = new Set(), ignoreUnits = false, eaglePierce = false) {
  const st = hmap.tiles.get(coordKey(src));
  const dt = hmap.tiles.get(coordKey(dst));
  if (!st || !dt || dt.terrain === 'wall') return false;
  const line = hexLine(src, dst);
  const n = line.length - 1;
  if (n <= 1) return true;
  for (let i = 1; i < n; i++) {
    const k = coordKey(line[i]);
    const t = hmap.tiles.get(k);
    if (!t || t.terrain === 'wall') return false;
    if (!ignoreUnits && occupiedKeys.has(k)) return false;
    const sightH = st.height + ((dt.height - st.height) * i) / n;
    if (eaglePierce && t.height === 1) continue; // docs/04【鷹眼貫空】: ignore intermediate +1 high ground
    if (t.height > sightH) return false;
  }
  return true;
}

export function stepMoveCost(hmap, cur, nxt, opts = {}) {
  const ct = hmap.tiles.get(coordKey(cur));
  const nt = hmap.tiles.get(coordKey(nxt));
  if (!ct || !nt || nt.terrain === 'wall') return { cost: null, climb: false };
  const dh = nt.height - ct.height;
  if (dh >= 2) return { cost: 0, climb: true };
  const isRough = nt.terrain === 'basin' || nt.terrain === 'swamp' || nt.terrain === 'lava';
  let base = isRough && !opts.levitate ? 3 : 2;
  if (dh === 1) base += 1;
  if (dh < 0 && opts.acrobat) base = Math.max(1, base - 1);
  return { cost: Math.max(1, base), climb: false };
}

export function findReachableTiles(hmap, start, movePoints, occupiedKeys = new Set(), canClimb = true, opts = {}) {
  const best = new Map();
  best.set(coordKey(start), { cost: 0, path: [start], climb: false });
  const queue = [{ coord: start, cost: 0, path: [start], climb: false }];

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    const ck = coordKey(cur.coord);
    if (cur.cost > best.get(ck).cost) continue;
    if (cur.climb) continue;

    for (const nxt of hexNeighbors(cur.coord)) {
      const nk = coordKey(nxt);
      if (!hmap.tiles.has(nk) || occupiedKeys.has(nk)) continue;
      const { cost: sc, climb } = stepMoveCost(hmap, cur.coord, nxt, opts);
      if (sc === null) continue;
      if (climb && !canClimb) continue;
      const nc = cur.cost + sc;
      if (nc > movePoints) continue;
      const prev = best.get(nk);
      if (!prev || nc < prev.cost || (nc === prev.cost && prev.climb && !climb)) {
        const entry = { cost: nc, path: [...cur.path, nxt], climb };
        best.set(nk, entry);
        queue.push({ coord: nxt, ...entry });
      }
    }
  }
  return best;
}
