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
HAZARD = vk.vox('accent', 0.12, mottle=False)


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
    # Recessed remaining upper glass pane seated directly into both stone jambs and top header
    shape.box((-8, 7), (19, 23), (0, 0), GLASS)
    # Crossed timber boarding planks
    for y in (11, 16, 21):
        box(20, 2, 1, WOOD, y=y, z=3, sculpt=shape)
        box(20, 2, 1, WOOD, y=y, z=-3, sculpt=shape)
    for step in range(9):
        box(3, 2, 1, WOOD, x=-8 + step * 2, y=10 + step, z=3, sculpt=shape)
    return shape


def modular_reinforced_door_wall():
    """Snap-ready 4.0 m x 3.0 m entry wall with exterior storm hood, steel jambs, and interior open hinged door."""
    shape = modular_brick_wall()
    shape.cut(span(14), (0, 23), (-4, 4))
    # Heavy welded steel door jambs + header lintel flush with brick plinth (-3..+2) so y=0..1 clears adjacent floor slab
    shape.box((-9, -8), (0, 23), (-3, 2), METAL)
    shape.box((7, 8), (0, 23), (-3, 2), METAL)
    shape.box((-9, 8), (23, 24), (-3, 2), METAL)
    # Exterior (-Z) corrugated storm awning, steel gusset brackets, and entry threshold step (z=-5..-3)
    shape.box((-10, 9), (25, 26), (-4, -3), RUST)
    shape.box((-10, 9), (24, 25), (-5, -4), METAL)
    for sx in (-9, 8):
        shape.box((sx, sx), (21, 24), (-4, -3), DARK)
    shape.box((-8, 7), (0, 1), (-5, -3), STONE)
    # Interior (+Z) full reinforced timber door leaf swung open against inner wall (y>=2 clears 0.2 m floor slab)
    shape.box((-19, -7), (2, 22), (4, 5), WOOD)
    for y in (5, 12, 19):
        shape.box((-19, -8), (y, y + 1), (2, 5), METAL)        # Steel strap hinges welded into x=-9..-8 jamb
    shape.box((-18, -17), (10, 12), (5, 5), MARK)              # Brass lever handle near free edge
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
    """Snap-ready 4.0 m x 4.0 m corrugated sheet-metal lean-to roof seated directly on both wall caps."""
    shape = Sculpt()
    # Extended timber rafters (length 44 -> z=-22..+21) bear directly on top of the 3.0 m east & west wall caps
    for x in (-17, -6, 6, 17):
        box(2, 3, 44, WOOD, x=x, y=0, sculpt=shape)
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
    """3.2 m x 5.4 m braced timber-and-steel watchtower with connected cross-braces, 2.1 m standing headroom, and searchlight."""
    shape = Sculpt()
    # Continuous corner posts from ground (y=0) up to canopy roof (y=52)
    for x in (-13, 13):
        for z in (-13, 13):
            box(3, 52, 3, WOOD, x=x, y=0, z=z, sculpt=shape)
    # Continuous 6-face-connected diagonal cross bracing spanning between x=-13 and x=+13 posts
    for step in range(13):
        y = 2 + step * 2
        x = -12 + step * 2
        box(3, 3, 2, WOOD, x=x, y=y, z=13, sculpt=shape)
        box(3, 3, 2, WOOD, x=-x, y=y, z=-13, sculpt=shape)
    # Access ladder on -X face solidly anchored to deck and rungs
    for z in (-4, 4):
        box(2, 31, 2, METAL, x=-15, y=0, z=z, sculpt=shape)
    for y in range(3, 31, 4):
        box(2, 1, 9, METAL, x=-15, y=y, sculpt=shape)
    # Platform deck at y=28..30 (2.8 m elevation) + 1.0 m waist-high armored parapet (y=31..40)
    box(32, 3, 32, WOOD, y=28, sculpt=shape)
    for z in (-15, 15):
        box(32, 10, 2, RUST, y=31, z=z, sculpt=shape)
    for x in (-15, 15):
        box(2, 10, 28, METAL, x=x, y=31, sculpt=shape)
    shape.cut((-16, -13), (31, 40), (-5, 5))                  # Open ladder hatchway
    # Upper corner steel reinforcements + high canopy roof at y=52..53 (2.1 m clear standing headroom + 1.1 m lookout window)
    for x in (-13, 13):
        for z in (-13, 13):
            box(3, 12, 3, DARK, x=x, y=40, z=z, sculpt=shape)
    box(34, 2, 34, DARK, y=52, sculpt=shape)
    # Searchlight mounted under canopy front eave
    box(6, 4, 4, METAL, x=8, y=49, z=15, sculpt=shape)
    box(4, 3, 1, GLOW, x=8, y=49, z=17, sculpt=shape)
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
    """Crossed steel Czech hedgehogs wrapped with continuous 6-face-connected coiled razor wire."""
    shape = Sculpt()
    for cx in (-12, 0, 12):
        for step in range(9):
            box(2, 2, 2, DARK, x=cx - 4 + step, y=step, z=-4 + step, sculpt=shape)
            box(2, 2, 2, DARK, x=cx + 4 - step, y=step, z=-4 + step, sculpt=shape)
            box(2, 2, 2, METAL, x=cx, y=step, z=4 - step, sculpt=shape)
    # Continuous steel spine cable + coiled concertina loops anchored across all three hedgehogs
    shape.box((-17, 17), (5, 6), (-1, 0), DARK)
    coil_ring = ((5, -4), (6, -3), (8, -2), (9, 0), (8, 2), (6, 3), (5, 4), (4, 2), (4, -2))
    prev = None
    for idx, x in enumerate(range(-17, 18)):
        cy, cz = coil_ring[idx % len(coil_ring)]
        shape.box((x, x + 1), (cy, cy + 1), (cz, cz + 1), METAL)
        if prev is not None:
            py, pz = prev
            y0, y1 = min(py, cy), max(py, cy) + 1
            z0, z1 = min(pz, cz), max(pz, cz) + 1
            shape.box((x, x), (y0, y1), (z0, z1), METAL)
        prev = (cy, cz)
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
        box(3, 43, 3, METAL, x=x, y=0, sculpt=shape)
        box(6, 4, 6, STONE, x=x, y=0, sculpt=shape)
    box(46, 3, 3, METAL, y=39, sculpt=shape)
    box(46, 3, 3, METAL, y=31, sculpt=shape)
    # Green highway board raised to 2.9 m bottom clearance (clears 2.6 m loaded evacuation bus)
    box(38, 13, 2, GREEN, y=29, z=2, sculpt=shape)
    box(36, 1, 1, ENAMEL, y=41, z=3, sculpt=shape)
    box(36, 1, 1, ENAMEL, y=30, z=3, sculpt=shape)
    for x in (-17, 17):
        box(1, 12, 1, ENAMEL, x=x, y=30, z=3, sculpt=shape)
    # Crisp voxel route numeral "I-95" on the left/center
    # "I"
    box(3, 1, 1, ENAMEL, x=-13, y=38, z=3, sculpt=shape)
    box(1, 7, 1, ENAMEL, x=-13, y=32, z=3, sculpt=shape)
    box(3, 1, 1, ENAMEL, x=-13, y=32, z=3, sculpt=shape)
    # "-"
    box(2, 1, 1, ENAMEL, x=-9, y=35, z=3, sculpt=shape)
    # "9"
    box(5, 1, 1, ENAMEL, x=-4, y=38, z=3, sculpt=shape)
    box(5, 1, 1, ENAMEL, x=-4, y=35, z=3, sculpt=shape)
    box(5, 1, 1, ENAMEL, x=-4, y=32, z=3, sculpt=shape)
    box(1, 4, 1, ENAMEL, x=-6, y=35, z=3, sculpt=shape)
    box(1, 7, 1, ENAMEL, x=-2, y=32, z=3, sculpt=shape)
    # "5"
    box(5, 1, 1, ENAMEL, x=2, y=38, z=3, sculpt=shape)
    box(5, 1, 1, ENAMEL, x=2, y=35, z=3, sculpt=shape)
    box(5, 1, 1, ENAMEL, x=2, y=32, z=3, sculpt=shape)
    box(1, 4, 1, ENAMEL, x=0, y=35, z=3, sculpt=shape)
    box(1, 4, 1, ENAMEL, x=4, y=32, z=3, sculpt=shape)
    # Stepped amber exit arrow pointing down-right on the right panel
    for step in range(5):
        box(2, 2, 1, MARK, x=8 + step, y=38 - step, z=3, sculpt=shape)
    box(5, 1, 1, MARK, x=12, y=32, z=3, sculpt=shape)
    box(1, 5, 1, MARK, x=14, y=32, z=3, sculpt=shape)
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
    """Gnarled wasteland tree with cracked trunk, mossy roots, and continuous spreading limbs."""
    shape = Sculpt()
    rng = Random(91)
    for x, z in ((-4, -3), (4, -2), (-3, 4), (4, 3)):
        box(4, 4, 4, BARK, x=x, y=0, z=z, sculpt=shape)
    box(6, 26, 6, BARK, y=0, sculpt=shape)
    box(5, 10, 5, FOLIAGE, x=1, y=2, z=2, sculpt=shape)    # Moss climbing trunk
    branches = (
        (-1, 1, 18, 14), (1, 1, 20, 13), (-1, -1, 21, 15), (1, -1, 19, 12),
        (0, 1, 24, 11), (-1, 0, 23, 13), (1, 0, 24, 12),
    )
    for dx, dz, start_y, length in branches:
        prev = (0, start_y, 0)
        for step in range(length):
            bx = dx * (step + 2)
            bz = dz * (step + 2)
            by = start_y + step + (step // 4)
            thick = 3 if step < 4 else 2 if step < 9 else 2
            # Face-connected orthogonal elbow bridge from previous segment so no twig or leaf cluster detaches
            px, py, pz = prev
            shape.box((min(px, bx), max(px, bx)), (py, py + 1), (pz, pz + 1), BARK)
            shape.box((bx, bx + 1), (py, by + 1), (min(pz, bz), max(pz, bz)), BARK)
            box(thick, thick, thick, BARK, x=bx, y=by, z=bz, sculpt=shape)
            if step > 6 and rng.randrange(3) == 0:
                box(5, 4, 5, FOLIAGE, x=bx, y=by + 1, z=bz, sculpt=shape)
            prev = (bx, by, bz)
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
    box(2, 8, 2, METAL, y=18, z=0, sculpt=shape)           # Aviation beacon mast stem anchored to pedestal
    box(2, 2, 2, GLOW, y=26, z=0, sculpt=shape)            # Top aviation beacon
    return shape


# --------------------------------------------------------------------------
# 4. Wave 2 Hero POIs: Gas Station, Fallout Bunker, Crashed Heli & Containers
# --------------------------------------------------------------------------

def gas_station_canopy():
    """3.6 m x 4.8 m weathered roadside fuel-station canopy on twin steel I-beam columns."""
    shape = Sculpt()
    # Solid steel canopy pillars anchored to concrete plinth pads (y=0..32), clearing the 2.6 m central pump island
    for z in (-19, 19):
        box(6, 3, 5, STONE, x=0, y=0, z=z, sculpt=shape)
        box(4, 30, 4, METAL, x=0, y=3, z=z, sculpt=shape)
        box(5, 3, 5, RUST, x=0, y=27, z=z, sculpt=shape)
    # Overhead steel roof deck + bold retro red/enamel fascia band
    box(36, 2, 48, DARK, y=32, sculpt=shape)
    box(36, 4, 48, ENAMEL, y=34, sculpt=shape)
    box(36, 2, 48, BODY, y=35, sculpt=shape)                # Signature retro crimson fuel stripe
    box(34, 1, 46, RUST, y=38, sculpt=shape)                # Weathered tar/rust roof cap
    # Underside hanging fluorescent light housings
    for z in (-7, 7):
        box(18, 1, 3, METAL, y=31, z=z, sculpt=shape)
        box(14, 1, 1, GLOW, y=31, z=z, sculpt=shape)
    return shape


def gas_pump_island():
    """Raised concrete fuel island with twin retro gasoline pumps, hoses, and yellow bollards."""
    shape = Sculpt()
    box(12, 2, 26, STONE, y=0, sculpt=shape)
    box(10, 1, 24, JOINT, y=2, sculpt=shape)
    # Yellow steel corner bumper bollards
    for z in (-12, 12):
        box(3, 8, 3, HAZARD, x=0, y=2, z=z, sculpt=shape)
        box(3, 1, 3, DARK, x=0, y=8, z=z, sculpt=shape)
    # Twin retro fuel dispensers (z=-6 and z=+6)
    for pz in (-6, 6):
        box(6, 15, 7, BODY, y=3, z=pz, sculpt=shape)
        box(6, 5, 7, ENAMEL, y=10, z=pz, sculpt=shape)
        box(6, 3, 5, GLASS, y=11, z=pz, sculpt=shape)       # Meter display face
        box(7, 2, 8, METAL, y=18, z=pz, sculpt=shape)       # Top cap bezel
        # Hanging rubber nozzle hose loop cleanly anchored to side of pump
        box(1, 7, 1, RUBBER, x=3, y=8, z=pz + 2, sculpt=shape)
        box(1, 2, 3, RUBBER, x=3, y=7, z=pz + 1, sculpt=shape)
        box(1, 4, 1, METAL, x=3, y=9, z=pz, sculpt=shape)
    return shape


def fuel_price_monolith():
    """Roadside steel gas-station price pylon with weathered sign board and red LED numerals."""
    shape = Sculpt()
    box(8, 3, 6, STONE, y=0, sculpt=shape)
    for x in (-4, 4):
        box(2, 38, 2, METAL, x=x, y=3, sculpt=shape)
    box(16, 18, 4, ENAMEL, y=21, sculpt=shape)
    box(16, 5, 4, BODY, y=34, sculpt=shape)                 # Top red brand header
    box(12, 2, 5, MARK, y=36, sculpt=shape)                 # Retro bar emblem
    # Dark digital price board + amber/red digits on both faces
    box(14, 10, 4, DARK, y=22, sculpt=shape)
    for z_face in (-2, 2):
        for y_row, col in ((29, GLOW), (25, MARK)):
            for x in (-4, 0, 4):
                box(2, 3, 1, col, x=x, y=y_row, z=z_face, sculpt=shape)
    return shape


def vending_machine():
    """Cracked roadside soda vending machine with illuminated product display and dispense bay."""
    shape = box(12, 20, 10, BODY)
    box(12, 2, 10, DARK, y=0, sculpt=shape)
    box(8, 10, 1, GLASS, x=-1, y=8, z=5, sculpt=shape)
    box(6, 8, 1, GLOW, x=-1, y=9, z=5, sculpt=shape)        # Lit beverage panel
    box(2, 5, 1, METAL, x=4, y=10, z=5, sculpt=shape)       # Coin slot & keypad
    box(8, 4, 2, DARK, x=-1, y=2, z=5, sculpt=shape)        # Pickup chute
    box(12, 1, 10, RUST, y=20, sculpt=shape)
    return shape


def abandoned_shopping_cart():
    """Wire-frame grocery cart on casters loaded with a salvaged ration crate."""
    shape = Sculpt()
    for x in (-3, 3):
        for z in (-5, 4):
            box(1, 2, 1, RUBBER, x=x, y=0, z=z, sculpt=shape)
    # Under-frame chassis + rear riser posts
    box(7, 1, 10, METAL, y=2, sculpt=shape)
    for x in (-3, 3):
        box(1, 8, 1, METAL, x=x, y=3, z=-5, sculpt=shape)
        box(1, 5, 1, METAL, x=x, y=3, z=4, sculpt=shape)
    box(8, 1, 2, BODY, y=10, z=-5, sculpt=shape)            # Red plastic push handle
    # Open wire basket walls + stray supply box inside
    box(7, 1, 10, METAL, y=5, sculpt=shape)
    for x in (-3, 3):
        box(1, 4, 10, METAL, x=x, y=6, sculpt=shape)
    box(7, 4, 1, METAL, y=6, z=4, sculpt=shape)
    box(5, 3, 5, WOOD, y=6, z=0, sculpt=shape)              # Salvaged ration box
    return shape


def alley_dumpster():
    """Weathered green steel alley dumpster on casters with angled open lid and distinct trash bags."""
    shape = Sculpt()
    for x in (-9, 9):
        for z in (-5, 5):
            box(2, 2, 2, RUBBER, x=x, y=0, z=z, sculpt=shape)
    box(22, 11, 14, GREEN, y=2, sculpt=shape)
    shape.cut((-9, 9), (5, 13), (-5, 5))
    box(23, 2, 15, DARK, y=12, sculpt=shape)                # Heavy steel top collar
    box(8, 5, 1, RUST, x=-6, y=5, z=7, sculpt=shape)        # Rust wear patch
    # Angled half-open lid propped back on left + two distinct tied trash bag mounds on right
    box(11, 2, 9, DARK, x=-5, y=14, z=-2, sculpt=shape)
    box(11, 4, 2, DARK, x=-5, y=15, z=-6, sculpt=shape)
    box(6, 6, 7, RUBBER, x=3, y=10, z=-1, sculpt=shape)
    box(5, 5, 6, ENAMEL, x=7, y=11, z=1, sculpt=shape)
    return shape


def fallout_bunker_hatch():
    """Sloped reinforced concrete civil-defense bunker bulkhead with octagonal circular blast vault door."""
    shape = Sculpt()
    # Heavy reinforced sloped concrete shell (3.2 m wide x 2.6 m deep x 2.2 m tall)
    box(32, 16, 26, STONE, y=0, sculpt=shape)
    box(30, 4, 22, STONE, y=16, z=-2, sculpt=shape)
    box(26, 2, 18, JOINT, y=20, z=-3, sculpt=shape)
    # Recessed blast surround + stepped octagonal circular steel vault door on +Z face
    box(18, 15, 2, DARK, y=1, z=12, sculpt=shape)
    box(14, 10, 2, METAL, y=3, z=13, sculpt=shape)          # Octagon horizontal band
    box(10, 14, 2, METAL, y=1, z=13, sculpt=shape)          # Octagon vertical band
    box(10, 8, 2, DARK, y=4, z=14, sculpt=shape)            # Recessed inner circular hatch bevel
    box(8, 10, 2, DARK, y=3, z=14, sculpt=shape)
    box(8, 6, 2, METAL, y=5, z=14, sculpt=shape)
    # Projecting 4-spoke brass vault handwheel crank + radiation hazard lintel stripe
    box(6, 2, 2, HAZARD, y=7, z=15, sculpt=shape)
    box(2, 6, 2, HAZARD, y=5, z=15, sculpt=shape)
    box(2, 2, 2, DARK, y=7, z=16, sculpt=shape)             # Center crank hub
    box(22, 2, 1, HAZARD, y=16, z=12, sculpt=shape)
    for x in (-8, -2, 4, 10):
        box(2, 2, 1, DARK, x=x, y=16, z=12, sculpt=shape)
    # Twin roof steel NBC air-intake snorkel vents + perimeter lamp
    for x in (-8, 8):
        box(4, 7, 4, METAL, x=x, y=22, z=-5, sculpt=shape)
        box(6, 2, 5, DARK, x=x, y=27, z=-4, sculpt=shape)
    box(3, 2, 2, GLOW, x=11, y=14, z=13, sculpt=shape)      # Bulkhead amber status light
    return shape


def automated_scrap_turret():
    """Tripod-mounted wasteland sentry turret with armored housing, ammo drum, twin barrels, and red optic."""
    shape = Sculpt()
    # Chunky 6-face-connected tripod legs rising from y=0 to pedestal hub y=10 (overlapping steps by 1 cell)
    for lx, lz in ((-5, -5), (5, -5), (0, 5)):
        box(3, 5, 3, DARK, x=lx, y=0, z=lz, sculpt=shape)
        mx, mz = lx // 2, lz // 2
        box(3, 5, 3, DARK, x=mx, y=3, z=mz, sculpt=shape)
        box(3, 4, 3, DARK, x=mx // 2, y=7, z=mz // 2, sculpt=shape)
    box(5, 4, 5, METAL, y=10, sculpt=shape)                 # Rotating yoke
    box(9, 6, 10, GREEN, y=14, z=-1, sculpt=shape)          # Armored turret box
    box(3, 4, 5, MARK, x=-6, y=14, z=-1, sculpt=shape)      # Side brass ammo drum
    box(2, 2, 7, METAL, x=-2, y=16, z=7, sculpt=shape)      # Left heavy barrel
    box(2, 2, 7, METAL, x=2, y=16, z=7, sculpt=shape)       # Right heavy barrel
    box(3, 3, 4, DARK, y=20, z=2, sculpt=shape)             # Top sensor pod
    box(3, 2, 1, GLOW, y=20, z=4, sculpt=shape)             # Glowing targeting optic (matches standalone red optic via palette)
    return shape


def anti_horde_spike_wall():
    """Angled timber-and-rebar anti-horde spike cheval-de-frise defense wall with tapered metallic tips."""
    shape = Sculpt()
    box(24, 3, 8, DARK, y=0, z=-2, sculpt=shape)            # Heavy base sleeper beam
    box(24, 3, 4, WOOD, y=6, z=0, sculpt=shape)             # Timber crossbar log
    for idx, sx in enumerate((-9, -3, 3, 9)):
        mat = WOOD if idx % 2 == 0 else METAL
        box(2, 7, 4, mat, x=sx, y=2, z=-3, sculpt=shape)
        box(2, 7, 4, mat, x=sx, y=8, z=1, sculpt=shape)
        box(2, 3, 3, METAL, x=sx, y=13, z=3, sculpt=shape)  # Honed tapered steel spike base
        box(1, 3, 2, METAL, x=sx, y=15, z=4, sculpt=shape)  # Tapered sharp tip
    return shape


def alarm_siren_pole():
    """Tall steel civil-defense air-raid siren pole with twin flared acoustic horns and beacon."""
    shape = Sculpt()
    box(6, 4, 6, STONE, y=0, sculpt=shape)
    box(3, 34, 3, METAL, y=4, sculpt=shape)
    box(5, 6, 4, DARK, y=10, z=2, sculpt=shape)             # Power relay box
    # Twin flared civil-defense siren horns at y=33..36
    box(12, 3, 3, DARK, y=34, sculpt=shape)
    for sx in (-6, 6):
        box(3, 5, 5, HAZARD, x=sx, y=33, sculpt=shape)
    box(3, 3, 3, GLOW, y=38, sculpt=shape)                  # Top amber warning strobe
    return shape


def salvage_loot_cache():
    """Timber pallet stacked with olive military ammo chest, purified blue water jugs, and red toolbox."""
    shape = Sculpt()
    box(16, 2, 12, WOOD, y=0, sculpt=shape)
    box(9, 6, 7, GREEN, x=-3, y=2, z=-1, sculpt=shape)      # Olive ammo crate
    box(7, 1, 1, MARK, x=-3, y=5, z=3, sculpt=shape)        # Yellow stencil band
    box(5, 8, 5, GLASS, x=4, y=2, z=-1, sculpt=shape)       # Purified blue water jug
    box(3, 2, 3, ENAMEL, x=4, y=10, z=-1, sculpt=shape)     # Jug cap
    box(7, 4, 5, BODY, x=-2, y=8, z=-1, sculpt=shape)       # Red salvage toolbox
    box(4, 1, 1, METAL, x=-2, y=12, z=-1, sculpt=shape)     # Toolbox handle
    return shape


def crashed_evac_helicopter():
    """Downed military evacuation helicopter with irregular scorched crater, bent skid, displaced tail, and drooped rotors."""
    shape = Sculpt()
    # Irregular stepped charred impact crater & debris chunks (not a rectangular pad)
    box(26, 1, 38, DARK, y=0, z=2, sculpt=shape)
    box(32, 1, 20, DARK, x=-2, y=0, z=8, sculpt=shape)
    box(20, 1, 22, DARK, x=4, y=0, z=-14, sculpt=shape)
    box(6, 2, 5, STONE, x=-13, y=0, z=14, sculpt=shape)     # Ploughed impact berm
    box(5, 2, 4, RUST, x=13, y=0, z=-4, sculpt=shape)       # Torn fuselage cowl debris
    # Intact port skid (-X) vs crushed/bent starboard skid (+X) tilting the wreckage convincingly
    box(2, 2, 24, METAL, x=-10, y=1, z=4, sculpt=shape)
    for sz in (-4, 10):
        box(2, 4, 2, METAL, x=-10, y=3, z=sz, sculpt=shape)
    box(2, 2, 14, METAL, x=10, y=1, z=9, sculpt=shape)      # Forward half of snapped starboard skid
    box(2, 3, 2, METAL, x=10, y=2, z=10, sculpt=shape)
    box(3, 2, 10, METAL, x=12, y=1, z=-2, sculpt=shape)     # Bent aft skid splaying outward
    box(2, 3, 2, METAL, x=10, y=2, z=-4, sculpt=shape)
    # Olive-drab Huey cabin fuselage + stepped nose cone (settled low on impact)
    box(18, 12, 24, GREEN, y=5, z=4, sculpt=shape)
    box(16, 8, 10, GREEN, y=5, z=18, sculpt=shape)
    box(14, 5, 6, DARK, y=5, z=24, sculpt=shape)            # Nose radome bumper
    # Hollow open side cabin doors with bench seat & crisp white/red rescue cross emblem
    shape.cut((-9, 9), (7, 15), (-1, 9))
    box(16, 2, 10, DARK, y=6, z=4, sculpt=shape)            # Cabin floor
    box(14, 4, 3, WOOD, y=7, z=0, sculpt=shape)             # Interior troop bench
    for sx in (-9, 9):
        box(1, 6, 6, ENAMEL, x=sx, y=8, z=-5, sculpt=shape) # White evac square
        box(1, 4, 2, BODY, x=sx, y=9, z=-5, sculpt=shape)   # Red rescue cross vertical
        box(1, 2, 4, BODY, x=sx, y=10, z=-5, sculpt=shape)  # Red rescue cross horizontal
    # Angular cockpit windscreen & instrument glareshield
    box(16, 6, 7, GLASS, y=11, z=17, sculpt=shape)
    box(16, 2, 8, DARK, y=16, z=14, sculpt=shape)           # Overhead cockpit brow
    # Engine cowling + central rotor mast + continuous 6-face-connected bent main rotor blades
    box(12, 5, 16, DARK, y=17, z=2, sculpt=shape)
    box(4, 5, 4, METAL, y=21, z=4, sculpt=shape)            # Rotor hub mast
    for step in range(9):
        bx = -2 - step * 2
        bz = 5 + step * 2
        by = 24 - (step // 2)
        box(3, 1, 3, DARK, x=bx, y=by, z=bz, sculpt=shape)
        if step > 0:
            box(3, 2, 2, DARK, x=bx + 2, y=by, z=bz - 1, sculpt=shape)
    for step in range(9):
        bx = 2 + step * 2
        bz = 3 - step * 2
        by = 24 - (step // 2)
        box(3, 1, 3, DARK, x=bx, y=by, z=bz, sculpt=shape)
        if step > 0:
            box(3, 2, 2, DARK, x=bx - 2, y=by, z=bz + 1, sculpt=shape)
    # Displaced fractured tail boom bent +X & drooping onto crater floor
    box(10, 8, 10, GREEN, x=0, y=8, z=-12, sculpt=shape)
    box(8, 5, 4, DARK, x=2, y=6, z=-17, sculpt=shape)       # Exposed buckled tail fracture seam
    box(7, 6, 10, GREEN, x=3, y=5, z=-21, sculpt=shape)     # Displaced drooping aft tail boom
    box(7, 6, 3, HAZARD, x=3, y=5, z=-22, sculpt=shape)     # Yellow evacuation tail band
    box(4, 13, 7, GREEN, x=3, y=5, z=-26, sculpt=shape)     # Vertical tail stabilizer fin
    box(2, 6, 2, METAL, x=6, y=13, z=-27, sculpt=shape)     # Tail rotor hub & blade
    return shape


def airdrop_supply_crate():
    """Military parachute supply drop crate with stepped draped orange chute folds and glowing red flare."""
    shape = Sculpt()
    box(18, 2, 16, DARK, y=0, sculpt=shape)                 # Drop skid pallet
    box(15, 11, 13, GREEN, y=2, sculpt=shape)               # Armored military drop crate
    for x in (-7, 7):
        box(2, 11, 13, DARK, x=x, y=2, sculpt=shape)        # Corner bumper rails
    box(11, 4, 1, ENAMEL, y=6, z=7, sculpt=shape)           # Stencil manifest panel
    # Stepped organic high-vis orange parachute folds bundled over top & cascading to ground
    box(12, 2, 10, HAZARD, y=13, z=-1, sculpt=shape)
    box(8, 2, 6, BODY, x=2, y=15, z=-1, sculpt=shape)
    box(5, 9, 9, HAZARD, x=8, y=5, z=-1, sculpt=shape)
    box(6, 5, 10, HAZARD, x=9, y=0, z=-1, sculpt=shape)
    box(4, 7, 6, BODY, x=9, y=2, z=-1, sculpt=shape)
    # Glowing red smoke/signal flare tube at skid corner
    box(2, 4, 2, BODY, x=-8, y=0, z=7, sculpt=shape)
    box(2, 2, 2, GLOW, x=-8, y=4, z=7, sculpt=shape)
    return shape


def shipping_container_closed():
    """2.2 m x 4.2 m x 2.4 m weathered corrugated steel cargo container with locked rear bars."""
    shape = box(22, 24, 42, RUST)
    for x in (-10, 10):
        for z in (-20, 20):
            box(2, 24, 2, DARK, x=x, y=0, z=z, sculpt=shape)
    box(22, 2, 42, DARK, y=0, sculpt=shape)
    box(22, 2, 42, DARK, y=22, sculpt=shape)
    for z in range(-18, 19, 4):
        for sx in (-11, 11):
            box(1, 20, 2, RUST, x=sx, y=2, z=z, sculpt=shape)
    for x in (-5, -2, 2, 5):
        box(1, 20, 1, METAL, x=x, y=2, z=21, sculpt=shape)
    return shape


def shipping_container_open():
    """2.2 m x 4.2 m x 2.4 m walk-in lootable cargo container with clear hollow interior and open doors."""
    shape = box(22, 24, 42, GREEN)
    shape.cut((-9, 9), (2, 21), (-19, 22))                  # Clear unobstructed walk-in interior
    for x in (-10, 10):
        for z in (-20, 20):
            box(2, 24, 2, DARK, x=x, y=0, z=z, sculpt=shape)
    box(22, 2, 42, DARK, y=0, sculpt=shape)
    box(22, 2, 42, DARK, y=22, sculpt=shape)
    # Exterior-only corrugated vertical steel side ribs (never cross the hollow walk-in interior!)
    for z in range(-18, 19, 4):
        for sx in (-11, 11):
            box(1, 20, 2, GREEN, x=sx, y=2, z=z, sculpt=shape)
    # Twin heavy steel cargo doors swung open outward on +Z end
    for sx in (-11, 11):
        box(2, 20, 9, GREEN, x=sx, y=2, z=25, sculpt=shape)
        box(2, 18, 1, METAL, x=sx, y=3, z=29, sculpt=shape)
    # Furnished survivor stash interior with >=0.90 m wide central walk-in aisle straight to workbench
    box(16, 2, 8, WOOD, y=9, z=-14, sculpt=shape)
    for sx in (-7, 7):
        box(2, 9, 6, WOOD, x=sx, y=2, z=-14, sculpt=shape)
    box(5, 15, 7, METAL, x=-7, y=2, z=-2, sculpt=shape)     # Tall steel weapon locker flush against left wall (x=-9..-5)
    box(4, 6, 7, WOOD, x=8, y=2, z=4, sculpt=shape)         # Supply crate flush against right wall (x=6..9) -> 1.0 m aisle!
    box(3, 5, 4, BODY, x=8, y=8, z=4, sculpt=shape)         # Red fuel jerrycan on crate
    box(6, 4, 5, HAZARD, x=-4, y=11, z=-14, sculpt=shape)   # Salvage kit on bench
    return shape


def wooden_pallet_stack():
    """Staggered timber cargo pallets stacked with strapped supply crates and canvas tarp."""
    shape = Sculpt()
    box(16, 2, 14, WOOD, y=0, sculpt=shape)
    box(16, 2, 14, WOOD, y=2, z=1, sculpt=shape)
    box(8, 6, 8, WOOD, x=-3, y=4, z=-1, sculpt=shape)
    box(7, 5, 7, GREEN, x=4, y=4, z=1, sculpt=shape)
    box(9, 4, 8, SAND, x=-1, y=10, z=0, sculpt=shape)       # Draped canvas tarp bundle
    return shape


def fire_hydrant_and_cones():
    """Cast-iron red street fire hydrant flanked by two striped high-vis orange traffic cones."""
    shape = Sculpt()
    # Cast-iron red street hydrant on concrete curb plinth
    box(5, 2, 5, STONE, x=-4, y=0, z=0, sculpt=shape)
    box(4, 8, 4, BODY, x=-4, y=2, z=0, sculpt=shape)
    box(6, 2, 2, METAL, x=-4, y=7, z=0, sculpt=shape)       # Twin hose nozzles
    box(3, 2, 3, BODY, x=-4, y=10, z=0, sculpt=shape)
    # Two striped orange safety traffic cones
    for cx, cz in ((4, -3), (5, 4)):
        box(4, 1, 4, DARK, x=cx, y=0, z=cz, sculpt=shape)
        box(3, 3, 3, HAZARD, x=cx, y=1, z=cz, sculpt=shape)
        box(2, 2, 2, ENAMEL, x=cx, y=4, z=cz, sculpt=shape)
        box(1, 2, 1, HAZARD, x=cx, y=6, z=cz, sculpt=shape)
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
    a('Radio relay dish', radio_relay_dish(), 35.4, -35.4, 2, height=5.4)
    a('Solar scavenger array', solar_scavenger_array(), 32.0, -33.6, 2)
    a('Sandbag firing emplacement', sandbag_emplacement(), 28.0, -36.8, 0)
    place('Sandbag firing emplacement', 21.4, -31.9, 3)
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

    # --- Assembly 4: Abandoned Roadside Gas Station (East-Central Apron x=34.5..39.8, z=-8..6) ---
    a('Gas station canopy', gas_station_canopy(), 37.2, -1.2, 0)
    a('Fuel pump island', gas_pump_island(), 37.2, -1.2, 0)
    board.light(37.2, 3.0, -1.2, '#ffe0a8', 580, 8)
    a('Fuel price monolith', fuel_price_monolith(), 39.1, 4.6, 0)
    a('Roadside soda vending machine', vending_machine(), 38.8, -5.6, 0)
    a('Abandoned shopping cart', abandoned_shopping_cart(), 36.6, -5.6, 1)
    a('Weathered alley dumpster', alley_dumpster(), 38.9, -2.6, 3)
    board.vehicle('Wasteland dirt bike', 'utility', vehicles.wasteland_dirt_bike(), 37.0, 2.8, 1,
                  primary='#c25838', detail='#c83e36', accent='#e0ae42', trim='#e6dfd0')

    # --- Assembly 5: Concrete Fallout Bunker & Blast Hatch (West-North Yard x=-39.6..-33.4, z=0.2..5.8) ---
    a('Concrete fallout bunker hatch', fallout_bunker_hatch(), -37.2, 3.2, 1)
    board.light(-35.2, 2.0, 3.2, '#ffb668', 420, 6)
    a('Automated scrap sentry turret', automated_scrap_turret(), -34.6, 4.8, 1)
    a('Anti-horde spike barricade', anti_horde_spike_wall(), -34.7, 0.8, 0)
    a('Civil-defense alarm siren pole', alarm_siren_pole(), -38.8, 0.8, 0)
    a('Salvage loot supply cache', salvage_loot_cache(), -36.8, 0.8, 0)

    # --- Assembly 6: Crashed Evac Helicopter & Military Airdrop (Stadium Pitch x=10..21, z=-8..2) ---
    a('Crashed evacuation helicopter', crashed_evac_helicopter(), 14.8, 0.0, 1)
    a('Military airdrop supply crate', airdrop_supply_crate(), 20.4, 1.6, 0)
    board.light(20.4, 1.2, 1.6, '#ff6e4e', 480, 6)
    place('Automated scrap sentry turret', 16.4, -6.6, 2)
    place('Anti-horde spike barricade', 19.2, -6.8, 2)
    board.vehicle('Military armored APC', 'transport', vehicles.military_apc(), 11.8, -6.4, 1,
                  primary='#566852', detail='#c84238', accent='#d6a844', trim='#e2dcc8')
    board.vehicle('Interceptor police cruiser', 'utility', vehicles.police_cruiser(), -0.9, 2.4, 0,
                  primary='#2d343b', secondary='#2b3138', trim='#e4e0d2', detail='#d63a32', accent='#4a96dc')

    # --- Assembly 7: Shipping Container Outpost (East-Central Yard x=34.2..39.8, z=-22.8..-14.2) ---
    # Open doors at z=-17.3 have a wide-open 2+ m approach clear of pallets & hydrant!
    a('Open lootable shipping container', shipping_container_open(), 35.6, -20.2, 0)
    board.light(35.6, 2.0, -19.8, '#ffe0a8', 520, 6)
    a('Closed corrugated shipping container', shipping_container_closed(), 38.6, -20.2, 0)
    a('Stacked wooden cargo pallets', wooden_pallet_stack(), 38.6, -16.4, 0)
    a('Street fire hydrant and cones', fire_hydrant_and_cones(), 37.6, -14.6, 0)
    place('Street fire hydrant and cones', -2.2, 5.4, 0)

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
    for label in ('Gas station canopy', 'Fuel pump island', 'Fuel price monolith', 'Roadside soda vending machine'):
        board.set_palette(label, primary='#b2493b', trim='#dfd7c2', accent='#e0a83e', secondary='#3e464c')
    board.set_palette('Concrete fallout bunker hatch', skin='#9e9c90', secondary='#42484d', accent='#e2b43c')
    board.set_palette('Automated scrap sentry turret', detail='#52684c', accent='#e2483c', trim='#d8a844')
    board.set_palette('Crashed evacuation helicopter', detail='#566a50', primary='#b84438', trim='#e2dcc8', accent='#e0b244')
    board.set_palette('Military airdrop supply crate', detail='#52684c', accent='#e87c32', primary='#c23e34', trim='#e4dec8')
    board.set_palette('Closed corrugated shipping container', primary='#4e6a7c', secondary='#3c444c')
    board.set_palette('Open lootable shipping container', detail='#526a54', primary='#b4483a', leather='#7c5a40', accent='#e2a83c')
    board.set_palette('Street fire hydrant and cones', primary='#be4236', accent='#e67e2c', trim='#e6e0cc')


def shots(board):
    """Append review cameras for the expanded modular assemblies (after Board overview)."""
    board.shot('Fortified outpost yard', [21.2, 4.6, -29.2], [30.2, 2.0, -35.4])
    board.shot('Modular corner shelter', [-27.8, 2.5, -38.8], [-35.0, 1.5, -43.2])
    board.shot('Highway roadblock', [34.8, 3.2, -97.6], [24.6, 1.9, -91.8])
    board.shot('Abandoned gas station', [35.8, 2.7, 7.6], [37.6, 1.7, -1.6])
    board.shot('Fallout bunker hatch', [-30.2, 2.3, 2.8], [-36.8, 1.3, 3.0])
    board.shot('Crashed evac helicopter', [19.4, 4.5, -10.4], [15.4, 1.2, -0.6])
    board.shot('Shipping container yard', [36.0, 2.0, -13.0], [36.0, 1.2, -20.2])
    board.shot('Police cruiser roadblock', [3.4, 2.4, 6.2], [-0.9, 1.0, 2.4])
