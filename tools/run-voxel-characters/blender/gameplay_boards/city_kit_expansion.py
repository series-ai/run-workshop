"""Modular post-apocalypse building, fortification, interior, wreckage, clutter, and nature kit assemblies."""

from random import Random

import level_vehicles as vehicles
import voxchar as vk
from creature_kit import Sculpt
from level_geometry import box, span
from .common import BODY, DARK, GLASS, GLOW, GREEN, JOINT, MARK, METAL, RUBBER, STONE, WOOD

RUST = vk.vox('primary', -0.22)
BRICK = vk.vox('primary', 0.05)
PLASTER = vk.vox('skin', 0.08)
SAND = vk.vox('trim', -0.18)
ENAMEL = vk.vox('trim', 0.35)
FOLIAGE = vk.vox('detail', -0.05)
BARK = vk.vox('leather', -0.28)
TOXIC = vk.vox('accent', 0.35, mottle=False, emissive=True)


# --------------------------------------------------------------------------
# 1. Modular 4 m x 3 m building & fortification kit pieces
# --------------------------------------------------------------------------

def modular_brick_wall():
    """Snap-ready 4.0 m x 3.0 m x 0.5 m weathered brick wall with stone plinth and cornice."""
    shape = box(40, 30, 5, BRICK)
    box(40, 5, 6, STONE, y=0, sculpt=shape)
    box(40, 2, 6, STONE, y=28, sculpt=shape)
    for y in (8, 14, 20, 25):
        for x in range(-16, 17, 8):
            box(4, 1, 1, JOINT, x=x + (y % 4), y=y, z=3, sculpt=shape)
            box(4, 1, 1, JOINT, x=x - (y % 4), y=y, z=-3, sculpt=shape)
    box(10, 7, 1, PLASTER, x=-11, y=7, z=3, sculpt=shape)
    box(8, 5, 1, PLASTER, x=12, y=15, z=3, sculpt=shape)
    return shape


def modular_boarded_window_wall():
    """Snap-ready 4.0 m x 3.0 m wall with recessed window frame and nailed timber planks."""
    shape = modular_brick_wall()
    shape.cut(span(16), (9, 23), (-4, 4))
    box(18, 2, 7, STONE, y=8, sculpt=shape)
    box(18, 2, 6, STONE, y=24, sculpt=shape)
    for side in (-9, 9):
        box(2, 16, 6, STONE, x=side, y=9, sculpt=shape)
    box(14, 3, 1, GLASS, y=19, z=0, sculpt=shape)
    # Crossed timber boarding planks
    for y in (11, 16, 21):
        box(20, 2, 1, WOOD, y=y, z=3, sculpt=shape)
        box(20, 2, 1, WOOD, y=y, z=-3, sculpt=shape)
    for step in range(9):
        box(3, 2, 1, WOOD, x=-8 + step * 2, y=10 + step, z=3, sculpt=shape)
    return shape


def modular_reinforced_door_wall():
    """Snap-ready 4.0 m x 3.0 m entry wall with steel jambs and reinforced timber door."""
    shape = modular_brick_wall()
    shape.cut(span(14), (0, 23), (-4, 4))
    for side in (-8, 8):
        box(2, 24, 6, METAL, x=side, y=0, sculpt=shape)
    box(18, 2, 6, METAL, y=23, sculpt=shape)
    # Recessed reinforced door leaf (left side partially open for clear read)
    box(9, 22, 2, WOOD, x=-2, y=0, z=-1, sculpt=shape)
    for y in (5, 12, 19):
        box(9, 2, 3, METAL, x=-2, y=y, z=-1, sculpt=shape)
    box(2, 2, 3, MARK, x=1, y=11, z=0, sculpt=shape)
    return shape


def modular_corner_pillar():
    """0.6 m x 3.0 m reinforced concrete corner join pillar flush with 0.6 m modular walls."""
    shape = box(6, 30, 6, STONE)
    box(6, 4, 6, JOINT, y=0, sculpt=shape)
    box(6, 3, 6, JOINT, y=27, sculpt=shape)
    for y in (9, 17, 23):
        box(6, 1, 6, DARK, y=y, sculpt=shape)
    return shape


def modular_tin_roof():
    """Snap-ready 4.0 m x 4.0 m corrugated sheet-metal lean-to roof over exposed timber rafters."""
    shape = Sculpt()
    for x in (-17, -6, 6, 17):
        box(2, 3, 38, WOOD, x=x, y=0, sculpt=shape)
    for step in range(20):
        z = -19 + step * 2
        y = 3 + step // 4
        mat = METAL if step % 2 else RUST
        box(40, 2, 2, mat, y=y, z=z, sculpt=shape)
    box(40, 2, 2, DARK, y=3, z=-19, sculpt=shape)
    return shape


def modular_interior_floor():
    """Snap-ready 4.0 m x 4.0 m interior tiled concrete floor slab (0.2 m thick)."""
    shape = box(40, 2, 40, STONE)
    for ix, x in enumerate((-15, -9, -3, 3, 9, 15)):
        for iz, z in enumerate((-15, -9, -3, 3, 9, 15)):
            if (ix + iz) % 2 == 0:
                box(5, 1, 5, PLASTER, x=x, y=1, z=z, sculpt=shape)
    return shape


def scrap_fortification_wall():
    """4.0 m x 2.6 m welded corrugated scrap-iron fortress wall with firing slit and I-beams."""
    shape = box(40, 22, 4, RUST)
    for x in (-18, -6, 6, 18):
        box(3, 26, 6, DARK, x=x, y=0, sculpt=shape)
    box(14, 12, 2, METAL, x=-11, y=4, z=2, sculpt=shape)
    box(12, 10, 2, BODY, x=10, y=6, z=2, sculpt=shape)
    box(8, 2, 1, MARK, x=10, y=11, z=3, sculpt=shape)
    shape.cut((-5, 5), (14, 17), (-3, 4))                  # Armored firing slit
    box(40, 2, 5, DARK, y=22, sculpt=shape)
    for x in range(-17, 18, 5):
        box(2, 4, 2, METAL, x=x, y=23, sculpt=shape)       # Jagged steel pickets
    return shape


def scrap_fortification_gate():
    """4.0 m x 2.6 m double-leaf scrap barricade gate with hazard stripes and steel crossbar."""
    shape = Sculpt()
    for side in (-18, 18):
        box(4, 26, 6, DARK, x=side, y=0, sculpt=shape)
    box(40, 3, 5, METAL, y=24, sculpt=shape)
    for side in (-9, 9):
        box(15, 22, 3, METAL, x=side, y=1, sculpt=shape)
        box(13, 4, 4, DARK, x=side, y=10, sculpt=shape)
        box(11, 2, 4, MARK, x=side, y=11, sculpt=shape)
    box(26, 2, 2, WOOD, y=13, z=-2, sculpt=shape)          # Locking beam
    return shape


def watchtower_deck():
    """3.2 m x 4.8 m braced timber-and-steel outpost watchtower with parapet and searchlight."""
    shape = Sculpt()
    for x in (-13, 13):
        for z in (-13, 13):
            box(3, 34, 3, WOOD, x=x, y=0, z=z, sculpt=shape)
    # Cross bracing
    for step in range(10):
        y = 3 + step * 3
        x = -11 + step * 2
        box(3, 2, 2, WOOD, x=x, y=y, z=13, sculpt=shape)
        box(3, 2, 2, WOOD, x=-x, y=y, z=-13, sculpt=shape)
    # Access ladder on -X face
    for z in (-4, 4):
        box(2, 34, 2, METAL, x=-15, y=0, z=z, sculpt=shape)
    for y in range(3, 33, 4):
        box(2, 1, 9, METAL, x=-15, y=y, sculpt=shape)
    # Platform deck + armored parapet walls
    box(32, 3, 32, WOOD, y=32, sculpt=shape)
    for z in (-15, 15):
        box(32, 11, 2, RUST, y=35, z=z, sculpt=shape)
    for x in (-15, 15):
        box(2, 11, 28, METAL, x=x, y=35, sculpt=shape)
    shape.cut((-16, -13), (35, 45), (-5, 5))               # Ladder hatch opening
    # Corner canopy roof + searchlight
    for x in (-14, 14):
        for z in (-14, 14):
            box(2, 14, 2, DARK, x=x, y=35, z=z, sculpt=shape)
    box(34, 2, 34, DARK, y=47, sculpt=shape)
    box(6, 4, 4, METAL, x=8, y=45, z=15, sculpt=shape)
    box(4, 3, 1, GLOW, x=8, y=45, z=17, sculpt=shape)
    return shape


def sandbag_emplacement():
    """Crescent sandbag bunker wall with wooden ammo crate shelf."""
    shape = Sculpt()
    for row in range(4):
        y = row * 3
        for x in range(-14 + row, 15 - row, 5):
            box(5, 3, 5, SAND if (x + row) % 2 else STONE, x=x, y=y, z=6, sculpt=shape)
    for side in (-14, 14):
        for row in range(3):
            box(5, 3, 11, SAND, x=side, y=row * 3, z=-1, sculpt=shape)
    box(14, 6, 8, WOOD, x=-3, y=0, z=-4, sculpt=shape)
    box(10, 4, 6, GREEN, x=5, y=0, z=-5, sculpt=shape)
    return shape


def razor_wire_roadblock():
    """Crossed steel Czech hedgehogs wrapped with coiled razor wire."""
    shape = Sculpt()
    for cx in (-12, 0, 12):
        for step in range(9):
            box(2, 2, 2, DARK, x=cx - 4 + step, y=step, z=-4 + step, sculpt=shape)
            box(2, 2, 2, DARK, x=cx + 4 - step, y=step, z=-4 + step, sculpt=shape)
            box(2, 2, 2, METAL, x=cx, y=step, z=4 - step, sculpt=shape)
    for x in range(-18, 19, 3):
        box(2, 2, 2, METAL, x=x, y=6 + (x % 3), z=4 if x % 2 else -4, sculpt=shape)
        box(2, 2, 2, METAL, x=x, y=9 - (x % 2), z=0, sculpt=shape)
    return shape


# --------------------------------------------------------------------------
# 2. Interior room & furniture kit pieces
# --------------------------------------------------------------------------

def rusty_stove():
    shape = box(12, 11, 10, ENAMEL)
    box(12, 2, 10, DARK, y=0, sculpt=shape)
    box(10, 1, 8, METAL, y=11, sculpt=shape)
    for x in (-3, 3):
        for z in (-2, 2):
            box(3, 1, 3, DARK, x=x, y=12, z=z, sculpt=shape)
    box(9, 5, 1, DARK, y=3, z=5, sculpt=shape)
    box(8, 1, 2, METAL, y=9, z=5, sculpt=shape)
    box(4, 3, 4, RUST, x=-2, y=13, z=-1, sculpt=shape)     # Kettle
    return shape


def abandoned_fridge():
    shape = box(12, 22, 11, ENAMEL)
    box(12, 1, 11, DARK, y=14, sculpt=shape)
    box(10, 2, 1, RUST, y=2, z=6, sculpt=shape)
    box(1, 5, 2, METAL, x=4, y=16, z=6, sculpt=shape)
    box(1, 6, 2, METAL, x=4, y=7, z=6, sculpt=shape)
    box(10, 1, 9, DARK, y=0, sculpt=shape)
    return shape


def safehouse_workbench():
    shape = Sculpt()
    for x in (-12, 11):
        for z in (-5, 4):
            box(2, 9, 2, WOOD, x=x, y=0, z=z, sculpt=shape)
    box(26, 2, 12, WOOD, y=9, sculpt=shape)
    box(24, 1, 10, DARK, y=3, sculpt=shape)                # Lower tool shelf
    box(26, 8, 2, DARK, y=11, z=-5, sculpt=shape)          # Back pegboard
    box(4, 3, 4, METAL, x=-9, y=11, z=2, sculpt=shape)     # Bench vice
    box(8, 4, 5, BODY, x=6, y=11, z=0, sculpt=shape)       # Tool box
    box(3, 4, 3, GLOW, x=-4, y=15, z=-4, sculpt=shape)     # Work lamp
    return shape


def office_desk():
    shape = Sculpt()
    box(22, 2, 12, WOOD, y=8, sculpt=shape)
    box(6, 8, 10, DARK, x=-7, y=0, sculpt=shape)
    box(6, 8, 10, DARK, x=7, y=0, sculpt=shape)
    for y in (2, 5):
        box(4, 1, 1, METAL, x=-7, y=y, z=5, sculpt=shape)
        box(4, 1, 1, METAL, x=7, y=y, z=5, sculpt=shape)
    box(7, 6, 6, STONE, x=3, y=10, z=-2, sculpt=shape)     # Cracked CRT monitor
    box(5, 4, 1, GLASS, x=3, y=11, z=1, sculpt=shape)
    box(6, 1, 4, ENAMEL, x=-5, y=10, z=1, sculpt=shape)    # Scattered files
    return shape


def battered_sofa():
    shape = box(24, 5, 11, BODY, y=1)
    box(24, 10, 3, BODY, y=1, z=-4, sculpt=shape)
    for x in (-11, 11):
        box(3, 8, 11, DARK, x=x, y=1, sculpt=shape)
    for x in (-6, 0, 6):
        box(5, 2, 7, SAND if x == 0 else RUST, x=x, y=6, z=1, sculpt=shape)
    for x in (-10, 10):
        for z in (-4, 4):
            box(2, 1, 2, WOOD, x=x, y=0, z=z, sculpt=shape)
    return shape


def locker_bank():
    shape = box(24, 24, 8, METAL)
    box(24, 2, 8, DARK, y=0, sculpt=shape)
    for x in (-8, 0, 8):
        box(7, 20, 1, DARK, x=x, y=2, z=4, sculpt=shape)
        box(6, 18, 1, GREEN if x == 0 else METAL, x=x, y=3, z=4, sculpt=shape)
        box(4, 1, 1, DARK, x=x, y=19, z=5, sculpt=shape)
        box(1, 3, 1, MARK, x=x + 2, y=11, z=5, sculpt=shape)
    return shape


def medical_triage_cart():
    shape = Sculpt()
    for x in (-6, 6):
        for z in (-4, 4):
            box(1, 10, 1, METAL, x=x, y=1, z=z, sculpt=shape)
            box(2, 2, 2, RUBBER, x=x, y=0, z=z, sculpt=shape)
    box(14, 1, 10, ENAMEL, y=4, sculpt=shape)
    box(14, 2, 10, ENAMEL, y=10, sculpt=shape)
    box(6, 3, 5, BODY, x=-3, y=12, z=0, sculpt=shape)
    box(4, 2, 4, GLASS, x=3, y=12, z=1, sculpt=shape)
    box(1, 10, 1, METAL, x=6, y=11, z=-4, sculpt=shape)    # IV pole
    box(4, 1, 1, METAL, x=5, y=21, z=-4, sculpt=shape)
    return shape


def water_purification_rig():
    shape = Sculpt()
    for x in (-9, 9):
        for z in (-4, 4):
            box(2, 10, 2, WOOD, x=x, y=0, z=z, sculpt=shape)
    box(22, 2, 12, WOOD, y=9, sculpt=shape)
    # Rainwater catch barrel + filter drum + spigot
    box(9, 10, 9, GREEN, x=-5, y=11, sculpt=shape)
    box(10, 1, 10, DARK, x=-5, y=15, sculpt=shape)
    box(8, 8, 8, METAL, x=6, y=11, sculpt=shape)
    box(6, 2, 2, METAL, x=1, y=15, sculpt=shape)           # Connecting pipe
    box(2, 2, 4, MARK, x=6, y=12, z=5, sculpt=shape)       # Brass spigot
    return shape


# --------------------------------------------------------------------------
# 3. Survival camp, urban clutter, wrecked vehicles & overgrown nature
# --------------------------------------------------------------------------

def survivor_lean_to():
    shape = Sculpt()
    for x in (-15, 15):
        box(2, 22, 2, WOOD, x=x, y=0, z=10, sculpt=shape)
        box(2, 14, 2, WOOD, x=x, y=0, z=-10, sculpt=shape)
    for step in range(11):
        z = -10 + step * 2
        y = 14 + (step * 8) // 10
        box(32, 2, 3, SAND if step % 3 else RUST, y=y, z=z, sculpt=shape)
    box(32, 14, 2, GREEN, y=0, z=-10, sculpt=shape)
    box(16, 2, 12, BODY, x=-4, y=0, z=-2, sculpt=shape)    # Sleeping mat
    box(8, 5, 6, WOOD, x=9, y=0, z=-4, sculpt=shape)       # Supply crate
    return shape


def campfire_tripod():
    shape = Sculpt()
    for x, z in ((-6, -2), (-5, 3), (-1, 6), (4, 5), (6, 0), (4, -5), (-2, -6), (-6, -4)):
        box(3, 3, 3, STONE, x=x, y=0, z=z, sculpt=shape)
    box(7, 2, 7, DARK, y=0, sculpt=shape)
    box(5, 3, 5, BODY, y=1, sculpt=shape)
    box(3, 4, 3, GLOW, y=2, sculpt=shape)
    for sx, sz in ((-6, 5), (6, 5), (0, -6)):
        for step in range(11):
            t = step / 10
            box(1, 2, 1, DARK, x=int(round(sx * (1 - t))), y=step + 2, z=int(round(sz * (1 - t))), sculpt=shape)
    box(5, 4, 5, DARK, y=7, sculpt=shape)                  # Hanging iron pot
    return shape


def stacked_tire_barricade():
    shape = Sculpt()
    for x, y, z in ((-9, 0, 0), (0, 0, 2), (9, 0, -1), (-5, 4, 1), (5, 4, 0), (0, 8, 1)):
        box(8, 4, 8, RUBBER, x=x, y=y, z=z, sculpt=shape)
        shape.cut((x - 1, x + 1), (y, y + 3), (z - 1, z + 1))
    box(10, 4, 6, STONE, x=-4, y=0, z=-4, sculpt=shape)
    return shape


def hazard_barrel_cluster():
    shape = Sculpt()
    for x, z, mat in ((-6, -3, RUST), (5, -2, GREEN)):
        box(8, 12, 8, mat, x=x, y=0, z=z, sculpt=shape)
        for y in (2, 6, 10):
            box(9, 1, 9, DARK, x=x, y=y, z=z, sculpt=shape)
    # Tipped leaking drum + toxic puddle
    box(12, 8, 8, MARK, x=2, y=0, z=5, sculpt=shape)
    box(10, 1, 7, TOXIC, x=-6, y=0, z=6, sculpt=shape)
    return shape


def highway_overhead_sign():
    shape = Sculpt()
    for x in (-22, 22):
        box(3, 39, 3, METAL, x=x, y=0, sculpt=shape)
        box(6, 4, 6, STONE, x=x, y=0, sculpt=shape)
    box(46, 3, 3, METAL, y=35, sculpt=shape)
    box(46, 3, 3, METAL, y=27, sculpt=shape)
    # Green highway board with white perimeter border
    box(38, 13, 2, GREEN, y=25, z=2, sculpt=shape)
    box(36, 1, 1, ENAMEL, y=37, z=3, sculpt=shape)
    box(36, 1, 1, ENAMEL, y=26, z=3, sculpt=shape)
    for x in (-17, 17):
        box(1, 12, 1, ENAMEL, x=x, y=26, z=3, sculpt=shape)
    # Crisp voxel route numeral "I-95" on the left/center
    # "I"
    box(3, 1, 1, ENAMEL, x=-13, y=34, z=3, sculpt=shape)
    box(1, 7, 1, ENAMEL, x=-13, y=28, z=3, sculpt=shape)
    box(3, 1, 1, ENAMEL, x=-13, y=28, z=3, sculpt=shape)
    # "-"
    box(2, 1, 1, ENAMEL, x=-9, y=31, z=3, sculpt=shape)
    # "9"
    box(5, 1, 1, ENAMEL, x=-4, y=34, z=3, sculpt=shape)
    box(5, 1, 1, ENAMEL, x=-4, y=31, z=3, sculpt=shape)
    box(5, 1, 1, ENAMEL, x=-4, y=28, z=3, sculpt=shape)
    box(1, 4, 1, ENAMEL, x=-6, y=31, z=3, sculpt=shape)
    box(1, 7, 1, ENAMEL, x=-2, y=28, z=3, sculpt=shape)
    # "5"
    box(5, 1, 1, ENAMEL, x=2, y=34, z=3, sculpt=shape)
    box(5, 1, 1, ENAMEL, x=2, y=31, z=3, sculpt=shape)
    box(5, 1, 1, ENAMEL, x=2, y=28, z=3, sculpt=shape)
    box(1, 4, 1, ENAMEL, x=0, y=31, z=3, sculpt=shape)
    box(1, 4, 1, ENAMEL, x=4, y=28, z=3, sculpt=shape)
    # Stepped amber exit arrow pointing down-right on the right panel
    for step in range(5):
        box(2, 2, 1, MARK, x=8 + step, y=34 - step, z=3, sculpt=shape)
    box(5, 1, 1, MARK, x=12, y=28, z=3, sculpt=shape)
    box(1, 5, 1, MARK, x=14, y=28, z=3, sculpt=shape)
    return shape


def smashed_traffic_signal():
    shape = Sculpt()
    box(5, 4, 5, STONE, y=0, sculpt=shape)
    for step in range(28):
        box(2, 2, 2, METAL, x=step // 7, y=3 + step, sculpt=shape)
    box(12, 2, 2, METAL, x=7, y=30, sculpt=shape)
    box(4, 10, 4, DARK, x=11, y=22, sculpt=shape)
    box(2, 2, 1, BODY, x=11, y=29, z=2, sculpt=shape)
    box(2, 2, 1, GLOW, x=11, y=26, z=2, sculpt=shape)      # Flickering amber lamp
    box(2, 2, 1, GREEN, x=11, y=23, z=2, sculpt=shape)
    return shape


def overturned_kiosk():
    shape = box(18, 12, 12, GREEN)
    box(16, 8, 2, DARK, y=2, z=6, sculpt=shape)
    box(20, 2, 14, RUST, y=11, sculpt=shape)
    for x, z in ((-7, 8), (-1, 9), (6, 8)):
        box(4, 2, 3, ENAMEL, x=x, y=0, z=z, sculpt=shape)  # Spilled paper bundles
    return shape


def collapsed_overpass_pier():
    shape = box(28, 14, 18, STONE)
    box(22, 10, 14, JOINT, y=14, sculpt=shape)
    shape.cut((-4, 14), (16, 26), (-8, 9))
    for x in (-1, 3, 7, 10):
        box(1, 8, 1, RUST, x=x, y=15, z=(x % 3) - 1, sculpt=shape)   # Exposed rebar
    box(12, 5, 10, STONE, x=10, y=0, z=5, sculpt=shape)
    return shape


def burned_sedan_shell():
    """Gutted rusted car wreck on flat rims for post-apocalyptic street cover."""
    shape = box(17, 6, 34, RUST, y=2)
    box(15, 5, 16, DARK, y=8, z=-2, sculpt=shape)
    shape.cut((-6, 6), (8, 12), (-9, 4))                   # Hollow shattered cabin
    box(16, 1, 14, RUST, y=13, z=-2, sculpt=shape)         # Buckled roof
    box(16, 2, 2, METAL, y=3, z=17, sculpt=shape)
    box(16, 2, 2, METAL, y=3, z=-17, sculpt=shape)
    for x in (-8, 8):
        for z in (-11, 11):
            box(3, 4, 5, RUBBER, x=x, y=0, z=z, sculpt=shape)
    return shape


def derelict_van_hull():
    """Stripped cargo van shell with open rear doors for cover or loot interiors."""
    shape = box(20, 16, 36, RUST, y=3)
    shape.cut((-8, 8), (5, 17), (-18, 6))                  # Open hollow cargo bay
    box(18, 2, 34, DARK, y=19, sculpt=shape)               # Roof
    box(18, 6, 10, DARK, y=11, z=12, sculpt=shape)
    shape.cut((-7, 7), (12, 16), (8, 17))                  # Broken windshield
    # Open rear cargo doors swung outward
    box(2, 14, 9, RUST, x=-10, y=4, z=-21, sculpt=shape)
    box(2, 14, 9, RUST, x=10, y=4, z=-21, sculpt=shape)
    for x in (-9, 9):
        for z in (-12, 12):
            box(3, 5, 6, RUBBER, x=x, y=0, z=z, sculpt=shape)
    return shape


def overgrown_dead_oak():
    """Gnarled wasteland tree with cracked trunk, mossy roots, and bare spreading limbs."""
    shape = Sculpt()
    rng = Random(91)
    for x, z in ((-4, -3), (4, -2), (-3, 4), (4, 3)):
        box(4, 4, 4, BARK, x=x, y=0, z=z, sculpt=shape)
    box(6, 22, 6, BARK, y=0, sculpt=shape)
    box(5, 10, 5, FOLIAGE, x=1, y=2, z=2, sculpt=shape)    # Moss climbing trunk
    branches = (
        (-1, 1, 18, 14), (1, 1, 20, 13), (-1, -1, 21, 15), (1, -1, 19, 12),
        (0, 1, 26, 11), (-1, 0, 24, 13), (1, 0, 25, 12),
    )
    for dx, dz, start_y, length in branches:
        for step in range(length):
            bx = dx * (step + 2)
            bz = dz * (step + 2)
            by = start_y + step + (step // 4)
            thick = 3 if step < 4 else 2 if step < 9 else 1
            box(thick, thick, thick, BARK, x=bx, y=by, z=bz, sculpt=shape)
            if step > 6 and rng.randrange(3) == 0:
                box(5, 4, 5, FOLIAGE, x=bx, y=by + 1, z=bz, sculpt=shape)
    return shape


def wasteland_bramble():
    shape = Sculpt()
    rng = Random(47)
    box(16, 2, 16, STONE, y=0, sculpt=shape)
    for _ in range(18):
        x, z = rng.randint(-9, 9), rng.randint(-9, 9)
        h = rng.randint(4, 10)
        box(3, h, 3, FOLIAGE if h % 2 else BARK, x=x, y=1, z=z, sculpt=shape)
    return shape


def solar_scavenger_array():
    shape = Sculpt()
    box(18, 2, 12, STONE, y=0, sculpt=shape)
    for x in (-7, 7):
        box(2, 14, 2, METAL, x=x, y=2, z=-2, sculpt=shape)
    for step in range(8):
        z = -5 + step * 2
        y = 10 + step
        box(22, 2, 2, DARK, y=y, z=z, sculpt=shape)
        box(20, 1, 1, GLASS, y=y + 2, z=z, sculpt=shape)
    box(6, 6, 4, BODY, x=0, y=2, z=2, sculpt=shape)        # Inverter box
    box(2, 2, 1, GLOW, x=0, y=5, z=4, sculpt=shape)
    return shape


def radio_relay_dish():
    shape = Sculpt()
    for sx, sz in ((-6, -6), (6, -6), (0, 6)):
        for step in range(12):
            t = step / 11
            box(2, 2, 2, METAL, x=int(round(sx * (1 - t))), y=step, z=int(round(sz * (1 - t))), sculpt=shape)
    box(4, 8, 4, DARK, y=11, sculpt=shape)
    # Parabolic voxel dish facing +Z
    box(14, 12, 2, ENAMEL, y=14, z=2, sculpt=shape)
    box(10, 8, 2, METAL, y=16, z=3, sculpt=shape)
    box(2, 2, 6, DARK, y=19, z=6, sculpt=shape)
    box(2, 2, 2, GLOW, y=26, z=0, sculpt=shape)            # Top aviation beacon
    return shape


# --------------------------------------------------------------------------
# Scene integration onto Last Light (open perimeter pockets, zero route clashes)
# --------------------------------------------------------------------------

def scene(board):
    a, place = board.add, board.place

    # --- Assembly 1: Fortified Survivor Outpost (East-Central open yard x=21..39, z=-38..-29) ---
    a('Scrap metal fortification wall', scrap_fortification_wall(), 23.0, -38.0, 0)
    place('Scrap metal fortification wall', 27.0, -38.0, 0)
    place('Scrap metal fortification wall', 35.0, -38.0, 0)
    place('Scrap metal fortification wall', 38.0, -35.6, 1)
    a('Scrap fortification gate', scrap_fortification_gate(), 31.0, -38.0, 0)
    a('Timber watchtower deck', watchtower_deck(), 35.4, -35.4, 2)
    a('Radio relay dish', radio_relay_dish(), 35.4, -35.4, 2, height=4.9)
    a('Solar scavenger array', solar_scavenger_array(), 32.0, -33.6, 2)
    a('Sandbag firing emplacement', sandbag_emplacement(), 28.0, -36.8, 0)
    place('Sandbag firing emplacement', 21.4, -32.2, 3)
    a('Razor wire roadblock', razor_wire_roadblock(), 19.0, -37.2, 0)
    place('Razor wire roadblock', 29.4, -29.2, 0)
    a('Survivor lean-to shelter', survivor_lean_to(), 22.8, -35.4, 3)
    a('Campfire and cooking tripod', campfire_tripod(), 23.8, -29.8, 0)
    board.light(23.8, 0.9, -29.8, '#ffae5c', 90, 7)
    a('Water purification barrel rig', water_purification_rig(), 29.8, -35.2, 0)
    a('Safehouse workbench', safehouse_workbench(), 26.2, -35.2, 0)
    board.vehicle('Armored war-rig', 'utility', vehicles.armored_pickup(), 27.6, -31.2, 3,
                  primary='#697558', detail='#b84a38')
    board.stage_actor('riot_trooper', 31.0, -36.5, yaw=175)
    board.stage_actor('wasteland_raider', 25.0, -33.2, yaw=40)

    # --- Assembly 2: Modular Boarded Corner Shelter + Interior Set (West Mid pocket x=-38..-30, z=-48..-38) ---
    # Exact 4.0 m x 4.0 m snap grid: floors, walls, corner pillars, and roofs meet flush with zero overlap.
    a('Modular interior floor slab', modular_interior_floor(), -35.2, -45.0, 0)
    place('Modular interior floor slab', -35.2, -41.0, 0)
    a('Modular brick wall', modular_brick_wall(), -37.5, -45.0, 1)
    place('Modular brick wall', -37.5, -41.0, 1)
    a('Modular boarded window wall', modular_boarded_window_wall(), -35.2, -47.3, 0)
    place('Modular boarded window wall', -35.2, -38.7, 2)
    a('Modular reinforced door wall', modular_reinforced_door_wall(), -32.9, -45.0, 3)
    a('Modular concrete corner pillar', modular_corner_pillar(), -37.5, -47.3, 0)
    place('Modular concrete corner pillar', -32.9, -47.3, 0)
    place('Modular concrete corner pillar', -37.5, -38.7, 0)
    place('Modular concrete corner pillar', -32.9, -38.7, 0)
    a('Modular tin lean-to roof', modular_tin_roof(), -35.2, -45.0, 3, height=3.0)
    place('Modular tin lean-to roof', -35.2, -41.0, 3, height=3.0)
    # Furnished interior inside the modular corner house (warm interior lamp + raised onto floor slab)
    board.light(-35.2, 2.55, -42.6, '#ffe4b5', 3800, 8)
    a('Rusty kitchen stove', rusty_stove(), -36.4, -46.0, 1, height=0.2)
    a('Abandoned refrigerator', abandoned_fridge(), -36.4, -44.4, 1, height=0.2)
    a('Steel storage locker bank', locker_bank(), -36.4, -41.2, 1, height=0.2)
    a('Battered sofa couch', battered_sofa(), -34.6, -40.2, 2, height=0.2)
    a('Salvaged office desk', office_desk(), -34.6, -42.8, 3, height=0.2)
    a('Medical triage cart', medical_triage_cart(), -34.6, -45.8, 0, height=0.2)
    board.stage_actor('hazmat_tech', -31.2, -44.6, yaw=80)

    # --- Assembly 3: Highway Roadblock, Wreckage, Clutter & Overgrown Nature (South highway z=-96..-92) ---
    a('Rusting highway overhead sign', highway_overhead_sign(), 24.4, -94.0, 1)
    a('Smashed traffic signal', smashed_traffic_signal(), 22.2, -91.2, 1)
    a('Collapsed concrete overpass pier', collapsed_overpass_pier(), 39.2, -94.4, 1)
    a('Overturned newspaper kiosk', overturned_kiosk(), 29.6, -91.2, 2)
    a('Burned sedan shell', burned_sedan_shell(), 20.4, -95.0, 1)
    place('Burned sedan shell', -22.2, 5.4, 2)
    a('Derelict delivery van hull', derelict_van_hull(), 35.4, -95.2, 1)
    a('Stacked tire barricade', stacked_tire_barricade(), 23.0, -92.6, 0)
    place('Stacked tire barricade', 17.2, -94.8, 1)
    place('Stacked tire barricade', -20.2, 2.2, 0)
    a('Leaking hazard barrel cluster', hazard_barrel_cluster(), 20.0, -92.6, 0)
    place('Leaking hazard barrel cluster', 27.4, -92.0, 2)
    place('Leaking hazard barrel cluster', -19.2, 5.2, 1)
    a('Overgrown dead oak', overgrown_dead_oak(), 29.8, -89.6, 0)
    place('Overgrown dead oak', -35.0, -50.2, 1)
    place('Overgrown dead oak', -23.0, 1.4, 2)
    a('Wild wasteland bramble', wasteland_bramble(), 15.2, -95.2, 0)
    place('Wild wasteland bramble', 29.8, -86.2, 1)
    place('Wild wasteland bramble', -30.8, -46.4, 2)
    place('Wild wasteland bramble', -31.2, -39.4, 3)
    place('Wild wasteland bramble', -15.0, 7.2, 0)

    # Animated vehicles in open pockets
    board.vehicle('Scrap scout buggy', 'utility', vehicles.wasteland_buggy(), -14.6, 4.0, 0,
                  primary='#9a6440', detail='#d4a644')
    board.vehicle('Evacuation transit bus', 'transport', vehicles.evacuation_bus(), 29.4, -94.6, 1,
                  primary='#5e7672', detail='#d4ac50')

    # Cohesive Last Light palette overrides for new families
    for label in ('Modular brick wall', 'Modular boarded window wall', 'Modular reinforced door wall'):
        board.set_palette(label, primary='#b57756', skin='#cbc0a8', leather='#7c5c43')
    for label in ('Overgrown dead oak', 'Wild wasteland bramble'):
        board.set_palette(label, leather='#6c5a46', detail='#5b7346', skin='#8b8a7d')
    board.set_palette('Rusting highway overhead sign', detail='#3f6e5c', trim='#ded8c2')
    board.set_palette('Leaking hazard barrel cluster', primary='#9e563c', detail='#526b48', accent='#98e86a')
    board.set_palette('Survivor lean-to shelter', trim='#c7bc98', detail='#586e56', primary='#8f5c42')


def shots(board):
    """Append review cameras for the expanded modular assemblies (after Board overview)."""
    board.shot('Fortified outpost yard', [21.8, 4.3, -29.4], [30.6, 1.9, -35.2])
    board.shot('Modular corner shelter', [-27.8, 2.5, -38.8], [-35.0, 1.5, -43.2])
    board.shot('Highway roadblock', [33.8, 3.2, -92.4], [25.6, 1.8, -94.4])
