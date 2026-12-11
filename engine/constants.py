"""
L0 Constants — Single Source of Truth for Gate Tactics Arena (0-Token Engine).
Matches:
  - docs/00_總設計規格書_5v5爬塔與即時競技場.txt
  - docs/03_Gambit戰術腳本與行為模式規格.txt
  - docs/05_地形格與15x13地圖池規格.txt
  - docs/formulas/03_六大基礎素質與戰鬥衍生公式.txt
  - docs/skills/400_通用基礎指令與狀態位移規則.txt
"""
from __future__ import annotations

from enum import Enum

# ======================================================================
# 1. Battlefield Geometry (15 x 13 Pointy-Top Odd-R Hex Grid)
# ======================================================================
MAP_COLS: int = 15
MAP_ROWS: int = 13
ALLY_SPAWN_COLS: tuple[int, ...] = (2, 3)
ENEMY_SPAWN_COLS: tuple[int, ...] = (11, 12)

# Discrete elevation bounds
MIN_HEIGHT: int = -3
MAX_HEIGHT: int = 2
WALL_HEIGHT: int = 999  # Represents H = ∞ (impassable, blocks all lines/beams)

# Pointy-top hex 6 canonical directions in cube coordinates (q, r, s), q+r+s=0
# Index 0=E, 1=NE, 2=NW, 3=W, 4=SW, 5=SE (counter-clockwise)
HEX_DIRS: tuple[tuple[int, int, int], ...] = (
    (1, 0, -1),   # 0: E
    (1, -1, 0),   # 1: NE
    (0, -1, 1),   # 2: NW
    (-1, 0, 1),   # 3: W
    (-1, 1, 0),   # 4: SW
    (0, 1, -1),   # 5: SE
)

# 6-way facing damage multipliers by angular step difference (0..3)
# diff=0: attacking from target's front (target faces attacker) -> 1.0x
# diff=1: front-side -> 1.0x
# diff=2: rear-side -> 1.3x (1.5x with Shadow Stance keystone)
# diff=3: direct rear -> 1.5x
FACING_MULT_BY_DIFF: dict[int, float] = {
    0: 1.0,
    1: 1.0,
    2: 1.3,
    3: 1.5,
}

# ======================================================================
# 2. Movement & Terrain Costs
# ======================================================================
BASE_STEP_COST: int = 2         # Plain flat hex = 2 move points (1 hex)
BASIN_STEP_COST: int = 3        # H = -1 shallow water / basin
SWAMP_STEP_COST: int = 3        # Native poison swamp
LAVA_STEP_COST: int = 3         # Native lava fissure
CRACKED_GROUND_MOD: int = 2     # Independent ground: cracked (+2 move points)
FRAGILE_DEFAULT_HP: int = 3     # Fragile +1/+2 platform default durability
CLIMB_AP_COST: int = 1          # ΔH >= +2 auto-climb costs 1 AP & ends turn

# ======================================================================
# 3. CTB, AP & Turn Flow Constants
# ======================================================================
CTB_TRACK_LEN: int = 1000
CTB_AP_PENALTY: int = 120       # Post-action CTB penalty per AP spent
CTB_PASSIVE_PULL_5V5: int = 80  # 8% passive pull when another unit ends turn
MAX_ACTIONS_PER_TURN: int = 8   # Anti-infinite-loop safety cap
MAX_BATTLE_CYCLES: int = 20     # Sudden settlement cap
STALEMATE_ZERO_DMG_CYCLES: int = 3  # Plan B stalemate fast-forward

# Charging (physical, unstoppable) & Casting (magic, interruptible) tracks
CHARGE_LIGHT: int = 500
CHARGE_MEDIUM: int = 750
CHARGE_HEAVY: int = 1000
CHARGE_UNSTOPPABLE_THRESHOLD: int = 900  # Cleanses control on completion

CAST_LIGHT: int = 150
CAST_MEDIUM: int = 350
CAST_HEAVY: int = 500
CAST_HIT_PUSHBACK: int = 80

# ======================================================================
# 4. Enums (Pure 6-Stat, Terrain, Behavior Modes, 5 Status Layers)
# ======================================================================
class StatKey(str, Enum):
    STR = "STR"
    AGI = "AGI"
    CON = "CON"
    PER = "PER"
    MAG = "MAG"
    CHA = "CHA"


class TerrainType(str, Enum):
    PLAIN = "plain"       # H = 0, cost 2
    BASIN = "basin"       # H = -1, cost 3
    HILL = "hill"         # H = +1/+2, indestructible
    FRAGILE = "fragile"   # H = +1/+2, 3 durability -> collapses to 0 + cracked
    WALL = "wall"         # H = ∞, blocks movement & all straight lines
    SWAMP = "swamp"       # H = 0/-1, cost 3, cycle-end +1 poison
    LAVA = "lava"         # H = -1, cost 3, enter/cycle-end 5% max_hp burn dmg
    BUSH = "bush"         # H = 0, cost 2, +10% dodge_pct


class GroundLayerType(str, Enum):
    NONE = "none"
    CRACKED = "cracked"           # +2 move cost
    WIND_TAIL = "wind"            # directional -1 / +1 / 0
    VECTOR_ONEWAY = "vector"      # directional -1 / +2 / 0
    THUNDER_PRISON = "thunder"    # step-in lightning
    FROST_GROUND = "frost_ground" # cycle-end stagger + step-out +1 cost
    HASTE_PATH = "haste_path"     # ally -1 move cost


class StatusLayer(str, Enum):
    STANCE = "stance"
    BUFF = "buff"
    FORMATION = "formation"
    GROUND = "ground"
    LINK = "link"


class SkillKind(str, Enum):
    BASIC_ATTACK = "basic_attack"
    ATTACK_SKILL = "attack_skill"
    OFFENSIVE_SPELL = "offensive_spell"
    UTILITY_SPELL = "utility_spell"
    TACTICAL_SKILL = "tactical_skill"


class BehaviorMode(str, Enum):
    HOLD_LINE = "hold_line"   # R = 0.4
    VANGUARD = "vanguard"     # R = 0.2
    FLANK = "flank"           # R = 1.2
    SNIPE = "snipe"           # R = 1.0
    KITE = "kite"             # R = 1.3
    SUPPORT = "support"       # R = 1.5


BEHAVIOR_RISK_R: dict[BehaviorMode, float] = {
    BehaviorMode.HOLD_LINE: 0.4,
    BehaviorMode.VANGUARD: 0.2,
    BehaviorMode.FLANK: 1.2,
    BehaviorMode.SNIPE: 1.0,
    BehaviorMode.KITE: 1.3,
    BehaviorMode.SUPPORT: 1.5,
}
