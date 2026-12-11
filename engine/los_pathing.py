"""
L1 Line-of-Sight & Pathing — 0-Token Deterministic LoS, Step Costs, Auto-Climb & BFS/Dijkstra.
Matches docs/skills/400 & docs/05_地形格與15x13地圖池規格.txt.
"""
from __future__ import annotations

import heapq
from collections import deque
from typing import Optional

from engine.constants import (
    BASE_STEP_COST,
    BASIN_STEP_COST,
    CRACKED_GROUND_MOD,
    GroundLayerType,
    LAVA_STEP_COST,
    SWAMP_STEP_COST,
    TerrainType,
)
from engine.hex_math import (
    hex_direction_index,
    hex_distance,
    hex_line,
    hex_neighbors,
)
from engine.schemas import HexCoord, HexMap, HexTile


def has_direct_los(
    hmap: HexMap,
    src: HexCoord,
    dst: HexCoord,
    occupied: set[HexCoord] | None = None,
    ignore_units: bool = False,
    ignore_plus1_terrain: bool = False,
) -> bool:
    """
    Deterministic Direct Projectile LoS check along symmetric Cube Lerp line:
      - Blocked by out-of-bounds or WALL (H = ∞) on any intermediate tile.
      - Blocked by intervening unit unless ignore_units=True.
      - Blocked by intermediate tile height strictly above linear sightline
        (with optional ignore_plus1_terrain for 【高拋越障】).
    """
    src_tile = hmap.get(src)
    dst_tile = hmap.get(dst)
    if src_tile is None or dst_tile is None or dst_tile.is_wall:
        return False
    line = hex_line(src, dst)
    n = len(line) - 1
    if n <= 1:
        return True
    occ = occupied or set()
    h0 = src_tile.height
    h1 = dst_tile.height
    for i in range(1, n):
        c = line[i]
        t = hmap.get(c)
        if t is None or t.is_wall:
            return False
        if not ignore_units and c in occ:
            return False
        sight_h = h0 + (h1 - h0) * (i / n)
        if t.height > sight_h:
            if ignore_plus1_terrain and t.height == 1 and t.height - sight_h <= 1.0:
                continue
            return False
    return True


def _native_base_cost(tile: HexTile) -> int:
    if tile.terrain == TerrainType.BASIN:
        return BASIN_STEP_COST
    if tile.terrain == TerrainType.SWAMP:
        return SWAMP_STEP_COST
    if tile.terrain == TerrainType.LAVA:
        return LAVA_STEP_COST
    return BASE_STEP_COST


def _ground_layer_mod(
    cur_tile: HexTile,
    nxt_tile: HexTile,
    mover_faction: str,
) -> int:
    mod = 0
    # Exiting frost ground costs +1
    if cur_tile.ground_layer == GroundLayerType.FROST_GROUND:
        mod += 1
    # Entering independent ground layer on nxt_tile
    gl = nxt_tile.ground_layer
    if gl == GroundLayerType.CRACKED:
        mod += CRACKED_GROUND_MOD
    elif gl == GroundLayerType.HASTE_PATH and nxt_tile.ground_owner_faction == mover_faction:
        mod -= 1
    elif gl in (GroundLayerType.WIND_TAIL, GroundLayerType.VECTOR_ONEWAY):
        if nxt_tile.ground_dir is not None:
            move_dir = hex_direction_index(cur_tile.coord, nxt_tile.coord)
            raw = (move_dir - nxt_tile.ground_dir) % 6
            if raw == 0:
                mod -= 1
            elif raw == 3:
                mod += 2 if gl == GroundLayerType.VECTOR_ONEWAY else 1
    return mod


def step_move_cost(
    hmap: HexMap,
    cur: HexCoord,
    nxt: HexCoord,
    mover_faction: str = "ally",
    flying: bool = False,
) -> tuple[Optional[int], bool]:
    """
    Compute (move_point_cost, needs_climb) for stepping from cur -> nxt (adjacent).
    Returns (None, False) if impassable.
    """
    cur_tile = hmap.get(cur)
    nxt_tile = hmap.get(nxt)
    if cur_tile is None or nxt_tile is None or not nxt_tile.is_passable:
        return None, False
    if hex_distance(cur, nxt) != 1:
        return None, False
    if flying:
        return BASE_STEP_COST, False

    dh = nxt_tile.height - cur_tile.height
    if dh >= 2:
        # Auto-climb rule: ΔH >= +2 costs 1 AP and ends turn immediately
        return 0, True

    cost = _native_base_cost(nxt_tile)
    if dh == 1:
        cost += 1
    cost += _ground_layer_mod(cur_tile, nxt_tile, mover_faction)
    return max(1, cost), False


def find_reachable_tiles(
    hmap: HexMap,
    start: HexCoord,
    move_points: int,
    occupied: set[HexCoord] | None = None,
    mover_faction: str = "ally",
    can_climb: bool = False,
    flying: bool = False,
) -> dict[HexCoord, tuple[int, list[HexCoord], bool]]:
    """
    0-Token Dijkstra reachable tile solver.
    Returns {coord: (total_mp_cost, path_including_start, used_climb)}.
    Note: Stepping onto a climb tile (ΔH >= +2) terminates further movement.
    """
    occ = occupied or set()
    # Priority queue: (cost, tie_q, tie_r, coord, used_climb, path)
    pq: list[tuple[int, int, int, HexCoord, bool, list[HexCoord]]] = [
        (0, start.q, start.r, start, False, [start])
    ]
    best: dict[HexCoord, tuple[int, list[HexCoord], bool]] = {start: (0, [start], False)}

    while pq:
        cost, _, _, cur, climbed, path = heapq.heappop(pq)
        if cur in best and cost > best[cur][0]:
            continue
        if climbed:
            # Climb immediately ends turn; cannot continue walking past climb tile
            continue
        for nxt in hex_neighbors(cur):
            if not hmap.in_bounds(nxt) or nxt in occ:
                continue
            step_cost, needs_climb = step_move_cost(hmap, cur, nxt, mover_faction, flying)
            if step_cost is None:
                continue
            if needs_climb and not can_climb:
                continue
            new_cost = cost + step_cost
            if new_cost > move_points:
                continue
            prev = best.get(nxt)
            # Prefer non-climb over climb at equal cost; otherwise strictly lower cost
            if prev is None or new_cost < prev[0] or (new_cost == prev[0] and prev[2] and not needs_climb):
                new_path = path + [nxt]
                best[nxt] = (new_cost, new_path, needs_climb)
                heapq.heappush(pq, (new_cost, nxt.q, nxt.r, nxt, needs_climb, new_path))

    return best


def is_connected_bfs(
    hmap: HexMap,
    starts: list[HexCoord],
    targets: list[HexCoord],
) -> bool:
    """Verify every target hex is reachable from at least one start hex (ignoring units)."""
    valid_starts = [s for s in starts if (t := hmap.get(s)) is not None and t.is_passable]
    if not valid_starts:
        return False
    visited: set[HexCoord] = set(valid_starts)
    q: deque[HexCoord] = deque(valid_starts)
    while q:
        cur = q.popleft()
        for nxt in hex_neighbors(cur):
            if nxt in visited:
                continue
            t = hmap.get(nxt)
            if t is not None and t.is_passable:
                visited.add(nxt)
                q.append(nxt)
    return all(tg in visited for tg in targets)
