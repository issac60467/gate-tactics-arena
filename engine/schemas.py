"""
L0 Data Schemas — Pure Dataclasses & Contract Types (0-Token Engine).
Zero business logic here; imported by L1–L4.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Optional

from engine.constants import (
    BehaviorMode,
    FRAGILE_DEFAULT_HP,
    GroundLayerType,
    StatusLayer,
    TerrainType,
    WALL_HEIGHT,
)


@dataclass(frozen=True, slots=True)
class HexCoord:
    """Immutable cube coordinate (q + r + s == 0) for Pointy-Top Hex."""
    q: int
    r: int
    s: int

    def __post_init__(self) -> None:
        if self.q + self.r + self.s != 0:
            raise ValueError(f"Invalid cube coord: ({self.q}, {self.r}, {self.s}), sum != 0")

    def __add__(self, other: HexCoord) -> HexCoord:
        return HexCoord(self.q + other.q, self.r + other.r, self.s + other.s)

    def __sub__(self, other: HexCoord) -> HexCoord:
        return HexCoord(self.q - other.q, self.r - other.r, self.s - other.s)

    def scale(self, k: int) -> HexCoord:
        return HexCoord(self.q * k, self.r * k, self.s * k)


@dataclass(slots=True)
class HexTile:
    """Single tile state on the 15x13 hex battlefield."""
    coord: HexCoord
    col: int
    row: int
    terrain: TerrainType = TerrainType.PLAIN
    height: int = 0
    durability: int = 0  # > 0 only for fragile platforms or destructible rock pillars
    ground_layer: GroundLayerType = GroundLayerType.NONE
    ground_dir: Optional[int] = None  # 0..5 for directional wind / one-way vector
    ground_expire_cycle: int = 0
    ground_owner_faction: Optional[str] = None

    @property
    def is_wall(self) -> bool:
        return self.terrain == TerrainType.WALL or self.height >= WALL_HEIGHT

    @property
    def is_passable(self) -> bool:
        return not self.is_wall

    @property
    def is_fragile(self) -> bool:
        return self.terrain == TerrainType.FRAGILE and self.durability > 0


@dataclass(slots=True)
class HexMap:
    """15x13 battlefield map container indexed by HexCoord."""
    map_id: str
    name: str
    cols: int
    rows: int
    tiles: dict[HexCoord, HexTile] = field(default_factory=dict)
    ally_spawns: list[HexCoord] = field(default_factory=list)
    enemy_spawns: list[HexCoord] = field(default_factory=list)
    theme: str = "forest"

    def get(self, coord: HexCoord) -> Optional[HexTile]:
        return self.tiles.get(coord)

    def in_bounds(self, coord: HexCoord) -> bool:
        return coord in self.tiles


@dataclass(slots=True)
class Stats6:
    """Pure 6-stat block (no LUK, no SP)."""
    STR: int = 10
    AGI: int = 10
    CON: int = 10
    PER: int = 10
    MAG: int = 10
    CHA: int = 10

    def total(self) -> int:
        return self.STR + self.AGI + self.CON + self.PER + self.MAG + self.CHA


@dataclass(slots=True)
class GambitRule:
    """Single slot in a unit's 8-slot Gambit condition table."""
    priority: int
    skill_id: str
    target_selector: str = "nearest_enemy"
    condition_a: str = "always"
    condition_a_val: Any = None
    cond_logic: str = "none"  # "none" | "and" | "or"
    condition_b: Optional[str] = None
    condition_b_val: Any = None
    reserve_ap_when_ready: bool = False  # Block lower slots & fallback when CD==0 & lacking only AP


@dataclass(slots=True)
class CombatEventFlags:
    """
    6 mandatory anti-infinite-loop tags from docs/02_專案分層架構與分批糾錯SOP.txt.
    Every combat action/reaction event carries these flags.
    """
    is_linked: bool = False
    is_counter: bool = False
    is_followup: bool = False
    reflected_count: int = 0
    is_clone_mimic: bool = False
    is_reflected_displacement: bool = False


@dataclass(slots=True)
class StatusEffect:
    """Unified 5-layer status / debuff / curse / ailment record."""
    effect_id: str
    layer: StatusLayer
    category: str  # "buff" | "ailment" | "curse" | "stance" | "link" | "formation"
    remaining_turns: int
    caster_id: str = ""
    caster_power: float = 0.0
    value: float = 0.0
    stacks: int = 1
    undispellable: bool = False
    pair_id: Optional[str] = None


@dataclass(slots=True)
class UnitState:
    """Minimal L0 unit contract used by L1 pathing/LoS and L2 combat."""
    unit_id: str
    name: str
    faction: str  # "ally" | "enemy"
    coord: HexCoord
    facing: int = 0  # 0..5 index into HEX_DIRS
    alive: bool = True
    flying: bool = False
    is_boss: bool = False
    stealth: bool = False
    behavior_mode: BehaviorMode = BehaviorMode.HOLD_LINE
    base_stats: Stats6 = field(default_factory=Stats6)
    gambits: list[GambitRule] = field(default_factory=list)
    statuses: list[StatusEffect] = field(default_factory=list)
    keystones: list[str] = field(default_factory=list)
    affixes: list[str] = field(default_factory=list)

    def has_keystone(self, name: str) -> bool:
        return name in self.keystones

    def has_affix(self, affix_id: str) -> bool:
        return affix_id in self.affixes
