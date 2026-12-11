"""
Map Loader & 0-Token Map Mutator (15x13 Hex Maps).
Loads JSON map templates, applies optional vertical mirror + light random mutations,
and verifies 100% spawn connectivity via BFS.
"""
from __future__ import annotations

import json
import random
from pathlib import Path

from engine.constants import (
    ALLY_SPAWN_COLS,
    ENEMY_SPAWN_COLS,
    FRAGILE_DEFAULT_HP,
    MAP_COLS,
    MAP_ROWS,
    TerrainType,
    WALL_HEIGHT,
)
from engine.hex_math import offset_to_cube
from engine.los_pathing import is_connected_bfs
from engine.schemas import HexCoord, HexMap, HexTile


def load_map_from_json(path: str | Path) -> HexMap:
    """Load a 15x13 map JSON into a HexMap instance."""
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    cols = data.get("cols", MAP_COLS)
    rows = data.get("rows", MAP_ROWS)
    hmap = HexMap(
        map_id=data["map_id"],
        name=data["name"],
        cols=cols,
        rows=rows,
        theme=data.get("theme", "forest"),
    )
    # Initialize all tiles as flat plain
    for r in range(rows):
        for c in range(cols):
            coord = offset_to_cube(c, r)
            hmap.tiles[coord] = HexTile(coord=coord, col=c, row=r)

    # Apply overrides
    for cell in data.get("overrides", []):
        c, r = int(cell["col"]), int(cell["row"])
        coord = offset_to_cube(c, r)
        t_type = TerrainType(cell["terrain"])
        height = int(cell.get("height", WALL_HEIGHT if t_type == TerrainType.WALL else 0))
        dur = int(cell.get("durability", FRAGILE_DEFAULT_HP if t_type == TerrainType.FRAGILE else 0))
        hmap.tiles[coord] = HexTile(
            coord=coord,
            col=c,
            row=r,
            terrain=t_type,
            height=height,
            durability=dur,
        )

    # Default spawn pools (cols 2-3 vs cols 11-12, rows 2..10)
    hmap.ally_spawns = [
        offset_to_cube(c, r)
        for c in ALLY_SPAWN_COLS
        for r in range(2, rows - 2)
        if hmap.tiles[offset_to_cube(c, r)].is_passable
    ]
    hmap.enemy_spawns = [
        offset_to_cube(c, r)
        for c in ENEMY_SPAWN_COLS
        for r in range(2, rows - 2)
        if hmap.tiles[offset_to_cube(c, r)].is_passable
    ]
    return hmap


def mutate_map(
    base_map: HexMap,
    seed: int,
    allow_mirror: bool = True,
    num_tweaks: int = 4,
    tweak_terrains: tuple[TerrainType, ...] = (TerrainType.BUSH, TerrainType.FRAGILE),
) -> HexMap:
    """
    Deterministic 0-Token map variation:
      1. 50% vertical mirror (row -> rows - 1 - row)
      2. Mutate 3-5 mid-field plain tiles into bush/fragile/swamp
      3. Guarantee spawn connectivity via BFS
    """
    rng = random.Random(seed)
    do_mirror = allow_mirror and (rng.random() < 0.5)
    out = HexMap(
        map_id=f"{base_map.map_id}_s{seed}",
        name=base_map.name,
        cols=base_map.cols,
        rows=base_map.rows,
        theme=base_map.theme,
    )
    for tile in base_map.tiles.values():
        nr = (base_map.rows - 1 - tile.row) if do_mirror else tile.row
        nc = tile.col
        ncoord = offset_to_cube(nc, nr)
        out.tiles[ncoord] = HexTile(
            coord=ncoord,
            col=nc,
            row=nr,
            terrain=tile.terrain,
            height=tile.height,
            durability=tile.durability,
        )

    # Mid-field candidates (cols 4..10, plain tiles only)
    candidates = [
        t for t in out.tiles.values()
        if 4 <= t.col <= 10 and t.terrain == TerrainType.PLAIN
    ]
    rng.shuffle(candidates)
    for tile in candidates[:num_tweaks]:
        chosen = rng.choice(tweak_terrains)
        tile.terrain = chosen
        if chosen == TerrainType.FRAGILE:
            tile.height = 1
            tile.durability = FRAGILE_DEFAULT_HP
        elif chosen == TerrainType.SWAMP:
            tile.height = 0
        else:
            tile.height = 0

    out.ally_spawns = [
        offset_to_cube(c, r)
        for c in ALLY_SPAWN_COLS
        for r in range(2, out.rows - 2)
        if out.tiles[offset_to_cube(c, r)].is_passable
    ]
    out.enemy_spawns = [
        offset_to_cube(c, r)
        for c in ENEMY_SPAWN_COLS
        for r in range(2, out.rows - 2)
        if out.tiles[offset_to_cube(c, r)].is_passable
    ]
    assert is_connected_bfs(out, out.ally_spawns, out.enemy_spawns), "Mutated map disconnected!"
    return out
