"""
L1 Hex Math — 100% 0-Token Pointy-Top Odd-R Cube Coordinate Geometry.
Matches docs/skills/400 & docs/03_Gambit (15 x 13 Hex Grid).
"""
from __future__ import annotations

import math
from typing import Iterable

from engine.constants import (
    FACING_MULT_BY_DIFF,
    HEX_DIRS,
    MAP_COLS,
    MAP_ROWS,
)
from engine.schemas import HexCoord

HEX_DIR_COORDS: tuple[HexCoord, ...] = tuple(HexCoord(q, r, s) for q, r, s in HEX_DIRS)


def offset_to_cube(col: int, row: int) -> HexCoord:
    """Convert Pointy-Top odd-r offset (col, row) to cube HexCoord (q+r+s=0)."""
    q = col - (row - (row & 1)) // 2
    r = row
    s = -q - r
    return HexCoord(q, r, s)


def cube_to_offset(coord: HexCoord) -> tuple[int, int]:
    """Convert cube HexCoord to Pointy-Top odd-r offset (col, row)."""
    col = coord.q + (coord.r - (coord.r & 1)) // 2
    row = coord.r
    return col, row


def in_rect_bounds(coord: HexCoord, cols: int = MAP_COLS, rows: int = MAP_ROWS) -> bool:
    col, row = cube_to_offset(coord)
    return 0 <= col < cols and 0 <= row < rows


def hex_distance(a: HexCoord, b: HexCoord) -> int:
    """2D planar hex distance D_hex."""
    return max(abs(a.q - b.q), abs(a.r - b.r), abs(a.s - b.s))


def distance_3d(a: HexCoord, h_a: int, b: HexCoord, h_b: int) -> int:
    """3D tactical distance D_3D = D_hex + |ΔH|."""
    return hex_distance(a, b) + abs(h_a - h_b)


def effective_range(base_range: int, h_src: int, h_dst: int) -> int:
    """High-ground range adjustment: base_range + floor((h_src - h_dst) * 0.5)."""
    return max(1, base_range + math.floor((h_src - h_dst) * 0.5))


def hex_neighbors(coord: HexCoord) -> list[HexCoord]:
    return [coord + d for d in HEX_DIR_COORDS]


def hex_direction_index(src: HexCoord, dst: HexCoord) -> int:
    """
    Return the closest canonical hex direction index (0..5) from src toward dst.
    If src == dst, returns 0.
    """
    if src == dst:
        return 0
    # Convert cube delta to pointy-top axial/pixel vector for exact angle
    dq = dst.q - src.q
    dr = dst.r - src.r
    # Pointy-top basis: q -> (sqrt(3), 0), r -> (sqrt(3)/2, 1.5)
    # Note: in our HEX_DIRS:
    # 0:(1,0,-1)  -> (+sqrt3, 0)         angle 0°
    # 1:(1,-1,0)  -> (+sqrt3/2, -1.5)    angle -60° (NE, screen y-down)
    # 2:(0,-1,1)  -> (-sqrt3/2, -1.5)    angle -120° (NW)
    # 3:(-1,0,1)  -> (-sqrt3, 0)         angle 180° (W)
    # 4:(-1,1,0)  -> (-sqrt3/2, +1.5)    angle +120° (SW)
    # 5:(0,1,-1)  -> (+sqrt3/2, +1.5)    angle +60° (SE)
    sq3 = math.sqrt(3.0)
    vx = sq3 * dq + (sq3 / 2.0) * dr
    vy = 1.5 * dr
    best_i = 0
    best_dot = -1e18
    for i, d in enumerate(HEX_DIR_COORDS):
        dx = sq3 * d.q + (sq3 / 2.0) * d.r
        dy = 1.5 * d.r
        dot = vx * dx + vy * dy
        if dot > best_dot:
            best_dot = dot
            best_i = i
    return best_i


def facing_multiplier(
    attacker_coord: HexCoord,
    target_coord: HexCoord,
    target_facing: int,
    shadow_stance: bool = False,
) -> float:
    """
    Compute 6-way facing damage multiplier:
      - Front / Front-side (diff 0, 1): 1.0x
      - Rear-side (diff 2): 1.3x (1.5x if attacker has Shadow Stance keystone)
      - Direct Rear (diff 3): 1.5x
    """
    if attacker_coord == target_coord:
        return 1.0
    dir_to_attacker = hex_direction_index(target_coord, attacker_coord)
    raw = (dir_to_attacker - target_facing) % 6
    diff = min(raw, 6 - raw)
    if shadow_stance and diff == 2:
        return 1.5
    return FACING_MULT_BY_DIFF[diff]


def _cube_round(fq: float, fr: float, fs: float) -> HexCoord:
    rq = round(fq)
    rr = round(fr)
    rs = round(fs)
    dq = abs(rq - fq)
    dr = abs(rr - fr)
    ds = abs(rs - fs)
    if dq > dr and dq > ds:
        rq = -rr - rs
    elif dr > ds:
        rr = -rq - rs
    else:
        rs = -rq - rr
    return HexCoord(int(rq), int(rr), int(rs))


def hex_line(a: HexCoord, b: HexCoord) -> list[HexCoord]:
    """
    100% Symmetric Cube Lerp line from a to b (inclusive).
    Guarantees hex_line(a, b) == list(reversed(hex_line(b, a))).
    """
    n = hex_distance(a, b)
    if n == 0:
        return [a]
    # Canonical ordering guarantees identical tie-breaking in both directions
    canonical = (a.q, a.r, a.s) <= (b.q, b.r, b.s)
    start, end = (a, b) if canonical else (b, a)
    eps_q, eps_r, eps_s = 1e-6, 2e-6, -3e-6
    pts: list[HexCoord] = []
    for i in range(n + 1):
        t = i / n
        fq = start.q + (end.q - start.q) * t + eps_q
        fr = start.r + (end.r - start.r) * t + eps_r
        fs = start.s + (end.s - start.s) * t + eps_s
        pts.append(_cube_round(fq, fr, fs))
    return pts if canonical else list(reversed(pts))


def hex_disk(center: HexCoord, radius: int) -> list[HexCoord]:
    """All hexes within planar distance <= radius (r=1 -> 7, r=2 -> 19)."""
    res: list[HexCoord] = []
    for dq in range(-radius, radius + 1):
        r_min = max(-radius, -dq - radius)
        r_max = min(radius, -dq + radius)
        for dr in range(r_min, r_max + 1):
            ds = -dq - dr
            res.append(HexCoord(center.q + dq, center.r + dr, center.s + ds))
    return res


def hex_ring(center: HexCoord, radius: int) -> list[HexCoord]:
    """Exact ring at planar distance == radius (r=1 -> 6, r=2 -> 12)."""
    if radius == 0:
        return [center]
    return [c for c in hex_disk(center, radius) if hex_distance(center, c) == radius]


def hex_front_fan_2row(origin: HexCoord, facing: int) -> list[HexCoord]:
    """
    Symmetric 2-row frontal fan (Row 1: 3 hexes, Row 2: 5 hexes, total 8 hexes)
    oriented along facing direction (0..5).
    """
    d_left = HEX_DIR_COORDS[(facing + 1) % 6]
    d_fwd = HEX_DIR_COORDS[facing % 6]
    d_right = HEX_DIR_COORDS[(facing - 1) % 6]
    row1 = [origin + d_left, origin + d_fwd, origin + d_right]
    row2 = [
        origin + d_left.scale(2),
        origin + d_left + d_fwd,
        origin + d_fwd.scale(2),
        origin + d_fwd + d_right,
        origin + d_right.scale(2),
    ]
    return row1 + row2


def hex_rear_fan_2row(origin: HexCoord, facing: int) -> list[HexCoord]:
    """Symmetric 2-row rear shield fan (opposite of facing direction)."""
    return hex_front_fan_2row(origin, (facing + 3) % 6)


def mirror_vertical(coord: HexCoord, rows: int = MAP_ROWS) -> HexCoord:
    """Mirror a hex vertically across the 15x13 map (row -> rows - 1 - row)."""
    col, row = cube_to_offset(coord)
    return offset_to_cube(col, rows - 1 - row)


def filter_in_bounds(
    coords: Iterable[HexCoord],
    cols: int = MAP_COLS,
    rows: int = MAP_ROWS,
) -> list[HexCoord]:
    return [c for c in coords if in_rect_bounds(c, cols, rows)]
