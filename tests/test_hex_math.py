"""
Zone_00 & Zone_01 Unit Tests — 15x13 Pointy-Top Hex Geometry, Symmetric LoS,
Auto-Climb Pathing, and Area 1 Floor 1 Map Integrity.
"""
from __future__ import annotations

import glob
import os
import sys
import unittest

# Ensure project root is importable
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from engine.constants import GroundLayerType, MAP_COLS, MAP_ROWS, TerrainType
from engine.hex_math import (
    cube_to_offset,
    distance_3d,
    effective_range,
    facing_multiplier,
    hex_disk,
    hex_distance,
    hex_front_fan_2row,
    hex_line,
    hex_ring,
    in_rect_bounds,
    mirror_vertical,
    offset_to_cube,
)
from engine.los_pathing import (
    find_reachable_tiles,
    has_direct_los,
    is_connected_bfs,
    step_move_cost,
)
from engine.map_loader import load_map_from_json, mutate_map
from engine.schemas import HexCoord, HexMap, HexTile


class TestZone01HexMath(unittest.TestCase):
    def test_offset_cube_roundtrip_full_15x13(self) -> None:
        seen = set()
        for r in range(MAP_ROWS):
            for c in range(MAP_COLS):
                cube = offset_to_cube(c, r)
                self.assertEqual(cube.q + cube.r + cube.s, 0)
                self.assertEqual(cube_to_offset(cube), (c, r))
                self.assertTrue(in_rect_bounds(cube))
                seen.add(cube)
        self.assertEqual(len(seen), MAP_COLS * MAP_ROWS)

    def test_disk_ring_and_fan_counts(self) -> None:
        origin = HexCoord(0, 0, 0)
        self.assertEqual(len(hex_disk(origin, 1)), 7)
        self.assertEqual(len(hex_disk(origin, 2)), 19)
        self.assertEqual(len(hex_ring(origin, 1)), 6)
        self.assertEqual(len(hex_ring(origin, 2)), 12)
        for facing in range(6):
            fan = hex_front_fan_2row(origin, facing)
            self.assertEqual(len(set(fan)), 8)

    def test_symmetric_cube_lerp_line(self) -> None:
        # Test 200 pairs across the 15x13 grid to guarantee strict symmetry
        pts = [offset_to_cube(c, r) for c in range(0, 15, 3) for r in range(0, 13, 3)]
        for a in pts:
            for b in pts:
                ab = hex_line(a, b)
                ba = hex_line(b, a)
                self.assertEqual(ab, list(reversed(ba)))
                self.assertEqual(ab[0], a)
                self.assertEqual(ab[-1], b)
                self.assertEqual(len(ab), hex_distance(a, b) + 1)

    def test_3d_distance_and_high_ground_range(self) -> None:
        a = offset_to_cube(3, 6)
        b = offset_to_cube(7, 6)
        self.assertEqual(hex_distance(a, b), 4)
        self.assertEqual(distance_3d(a, 2, b, -1), 7)
        self.assertEqual(effective_range(5, 2, 0), 6)
        self.assertEqual(effective_range(5, 0, 2), 4)
        self.assertEqual(effective_range(5, 2, -2), 7)

    def test_six_way_facing_multipliers(self) -> None:
        target = HexCoord(0, 0, 0)
        # Target faces East (dir 0: +1,0,-1)
        front = HexCoord(1, 0, -1)
        rear = HexCoord(-1, 0, 1)
        rear_side = HexCoord(-1, 1, 0)  # SW (dir 4, diff=2)
        self.assertEqual(facing_multiplier(front, target, 0), 1.0)
        self.assertEqual(facing_multiplier(rear, target, 0), 1.5)
        self.assertEqual(facing_multiplier(rear_side, target, 0, shadow_stance=False), 1.3)
        self.assertEqual(facing_multiplier(rear_side, target, 0, shadow_stance=True), 1.5)

    def test_los_wall_and_unit_blocking(self) -> None:
        hmap = HexMap("test", "test", 15, 13)
        for r in range(13):
            for c in range(15):
                co = offset_to_cube(c, r)
                hmap.tiles[co] = HexTile(co, c, r)
        src = offset_to_cube(2, 6)
        mid = offset_to_cube(5, 6)
        dst = offset_to_cube(8, 6)
        self.assertTrue(has_direct_los(hmap, src, dst))
        # Unit blocks unless ignore_units=True
        self.assertFalse(has_direct_los(hmap, src, dst, occupied={mid}))
        self.assertTrue(has_direct_los(hmap, src, dst, occupied={mid}, ignore_units=True))
        # Wall blocks even with ignore_units=True
        hmap.tiles[mid].terrain = TerrainType.WALL
        hmap.tiles[mid].height = 999
        self.assertFalse(has_direct_los(hmap, src, dst, ignore_units=True))

    def test_auto_climb_and_ground_layer_pathing(self) -> None:
        hmap = HexMap("test", "test", 15, 13)
        for r in range(13):
            for c in range(15):
                co = offset_to_cube(c, r)
                hmap.tiles[co] = HexTile(co, c, r)
        start = offset_to_cube(4, 6)
        cliff = offset_to_cube(5, 6)
        beyond = offset_to_cube(6, 6)
        hmap.tiles[cliff].terrain = TerrainType.HILL
        hmap.tiles[cliff].height = 2

        # Without can_climb, cliff (ΔH = +2) is unreachable directly from start
        cost, needs_climb = step_move_cost(hmap, start, cliff)
        self.assertTrue(needs_climb)
        reach_no_climb = find_reachable_tiles(hmap, start, move_points=2, can_climb=False)
        self.assertNotIn(cliff, reach_no_climb)

        # With can_climb=True, cliff is reachable with used_climb=True, and cannot walk past it
        reach_climb = find_reachable_tiles(hmap, start, move_points=2, can_climb=True)
        self.assertIn(cliff, reach_climb)
        self.assertTrue(reach_climb[cliff][2])
        self.assertNotIn(beyond, reach_climb)

        # Cracked ground adds +2 cost (plain 2 -> 4)
        cracked = offset_to_cube(3, 6)
        hmap.tiles[cracked].ground_layer = GroundLayerType.CRACKED
        c_cost, _ = step_move_cost(hmap, start, cracked)
        self.assertEqual(c_cost, 4)

    def test_area1_floor1_maps_and_mutations(self) -> None:
        map_files = sorted(glob.glob(os.path.join(ROOT, "data", "maps", "area1_floor1", "*.json")))
        self.assertEqual(len(map_files), 4)
        for mf in map_files:
            hmap = load_map_from_json(mf)
            self.assertEqual(len(hmap.tiles), 195)
            self.assertGreaterEqual(len(hmap.ally_spawns), 10)
            self.assertGreaterEqual(len(hmap.enemy_spawns), 10)
            self.assertTrue(is_connected_bfs(hmap, hmap.ally_spawns, hmap.enemy_spawns), mf)
            # Test 5 deterministic mutated seeds per map
            for seed in range(5):
                m = mutate_map(hmap, seed=seed)
                self.assertTrue(is_connected_bfs(m, m.ally_spawns, m.enemy_spawns))

    def test_mirror_vertical_involution(self) -> None:
        for r in range(MAP_ROWS):
            for c in range(MAP_COLS):
                co = offset_to_cube(c, r)
                self.assertEqual(mirror_vertical(mirror_vertical(co)), co)


if __name__ == "__main__":
    unittest.main()
