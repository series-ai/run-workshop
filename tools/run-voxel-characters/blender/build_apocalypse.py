"""Build the post-apocalypse UAL1 character pack: modular survivor/raider/infected heads,
headwear, outfits, backpacks, 14 firearms/melee/survival held items, 4 grounded diorama props,
and 14 presets on the shared 53-joint 96-clip Quaternius UAL1 rig.

Usage (Blender 5.1, headless):
  blender --background --factory-startup --python build_apocalypse.py -- \
      --core <core-rig.glb> --stage <stage_dir> --meta <meta_dir>

Output:
  <stage>/run-cubix-apocalypse/3D/characters/apocalypse-pack.glb
  <stage>/run-cubix-apocalypse/3D/characters/held_apoc_*.glb
  <stage>/run-cubix-apocalypse/3D/post-apocalypse/prop_apoc_*.glb
  <meta>/apocalypse.json
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_core as core  # noqa: E402
import build_heist as heist  # noqa: E402
import voxchar as vk  # noqa: E402
from build_core import (  # noqa: E402
    ARM_LOWER_X, ARM_UPPER_X, ARM_Y, ARM_Z, BELT_Y, CALF_BACK, CALF_FRONT, CALF_OUTER_Z, CALF_Y, CALF_Z,
    CHEST_HALF_X, HEAD_EAR_Z, HEAD_FACE_Z, HEAD_HALF_X, HEAD_JAW_Y, HEAD_MOUTH_Y, HEAD_NOSE_Y, HEAD_SHELL,
    HEAD_TOP_Y, PAD_BACK, PAD_GARMENT, PAD_GARMENT_OUTER, PAD_JOINT, SHOULDER_Y, TAG_HEAD, THIGH_BACK,
    THIGH_FRONT, THIGH_X, THIGH_Y, THIGH_Z, TORSO_BACK, TORSO_FRONT, TORSO_OUTER_Z, TORSO_Y, TROUSER_CALF_X,
    paired, seg,
)
from voxchar import vox  # noqa: E402

PACK = 'apocalypse'
PARTS_FILE = 'apocalypse-pack.glb'
HELD_VOX = 0.026
SHIELD_VOX = core.HELD_VOX
PROP_VOX = core.PROP_VOX

OUTER_FRONT = TORSO_FRONT + 1
OUTER_BACK = TORSO_BACK - 1
THIGH_OUTER_Z = (THIGH_BACK, THIGH_FRONT + 1)
KNEE_Y = THIGH_Y[0]
CUFF_Y = CALF_Y[0]


def static_part(name: str, bounds: tuple[int, int, int, int, int, int], vox_size: float,
                *, center_x: bool = False, center_y: bool = False, center_z: bool = False):
    part = vk.VoxelPart(name)
    grid = part.add_grid(vk.VoxelGrid(
        *bounds, voxel_size=vox_size, center_x=center_x, center_y=center_y, center_z=center_z,
    ))
    return part, grid


# --------------------------------------------------------------------------
# Sculpted apocalypse heads (3 x 5 x 4 canonical skull)
# --------------------------------------------------------------------------

def head_apoc_survivor_bandaged():
    """Weathered survivor with stitched cheek bandage, resolute brow, and stubble."""
    part = vk.VoxelPart('head_apoc_survivor_bandaged', covers=(TAG_HEAD,))
    grid = core.head_base(part)
    bandage = vox('trim', 0.35, mottle=False)
    eye = vox('hair', -0.45, mottle=False)
    core.paint_face(grid, (
        'BsB',
        'EsE',
        'GnB',
        'smw',
        'wLw',
    ), (
        '...',
        '...',
        '+.+',
        '...',
        '...',
    ), {**core.FACE_TONES, 'E': eye, 'G': bandage, 'B': vox('hair', -0.25, mottle=False)})
    grid.set(-1, HEAD_NOSE_Y, HEAD_FACE_Z + 1, bandage)
    grid.set(1, HEAD_NOSE_Y, HEAD_FACE_Z, vox('skin', -0.22))
    for side in (-HEAD_SHELL + 1, HEAD_SHELL - 1):
        grid.paint_if_filled(side, HEAD_JAW_Y, HEAD_EAR_Z + 1, side, HEAD_JAW_Y, HEAD_EAR_Z + 1, vox('hair', -0.1))
    return part


def head_apoc_raider_goggles():
    """Wasteland raider with war-paint cheek stripes, dark grit, and brow scar."""
    part = vk.VoxelPart('head_apoc_raider_goggles', covers=(TAG_HEAD,))
    grid = core.head_base(part)
    paint = vox('detail', 0.05, mottle=False)
    eye = vox('visor', 0.1, mottle=False)
    core.paint_face(grid, (
        'BGB',
        'EsE',
        'PnP',
        'wmw',
        'sGs',
    ), (
        '+.+',
        '...',
        '.+.',
        '...',
        '...',
    ), {**core.FACE_TONES, 'E': eye, 'P': paint, 'G': vox('skin', -0.35)})
    return part


def head_apoc_infected_shambler():
    """Infected shambler: hollow sunken sockets, gaunt cheeks, and pale slack jaw."""
    part = vk.VoxelPart('head_apoc_infected_shambler', covers=(TAG_HEAD,))
    grid = core.head_base(part)
    hollow = vox('hair', -0.55, mottle=False)
    bruise = vox('skin', -0.42)
    tooth = vox('trim', 0.25, mottle=False)
    core.paint_face(grid, (
        'Hsw',
        'EsE',
        'Hnw',
        'HTH',
        'wHw',
    ), (
        '...',
        '-.-',
        '.+.',
        '...',
        '...',
    ), {**core.FACE_TONES, 'E': hollow, 'H': bruise, 'T': tooth})
    grid.paint_if_filled(-HEAD_HALF_X, HEAD_JAW_Y, HEAD_EAR_Z, HEAD_HALF_X, HEAD_JAW_Y, HEAD_FACE_Z, bruise)
    return part


def head_apoc_infected_feral():
    """Feral runner head: glowing pale eyes, snarling brow, and stained jaw."""
    part = vk.VoxelPart('head_apoc_infected_feral', covers=(TAG_HEAD,))
    grid = core.head_base(part)
    glare = vox('accent', 0.35, mottle=False, emissive=True)
    stain = vox('detail', -0.35)
    bruise = vox('skin', -0.38)
    core.paint_face(grid, (
        'BHB',
        'EsE',
        'HnH',
        'SDS',
        'SHS',
    ), (
        '+.+',
        '...',
        '.+.',
        '.-.',
        '...',
    ), {**core.FACE_TONES, 'E': glare, 'H': bruise, 'S': stain, 'D': vox('hair', -0.5, mottle=False)})
    return part


# --------------------------------------------------------------------------
# Snug 2.5 cm headwear (HAT_VOX)
# --------------------------------------------------------------------------

def headwear_apoc_gas_mask():
    """Quarantine respirator mask with twin side filter canisters, tinted goggles, and hood."""
    part = vk.VoxelPart('headwear_apoc_gas_mask', covers=('hair',))
    hood = vox('primary', -0.15)
    hood_dark = vox('primary', -0.35)
    rubber = vox('secondary', -0.25)
    metal = vox('metal', 0.1, mottle=False)
    lens = vox('visor', 0.15, mottle=False)
    y0, y1 = core.HAT_NOSE_Y - 3, core.HAT_CROWN_Y + 3
    grid = core.hat_seg(part, core.HAT_BRIM_X, (y0, y1), (-4, core.HAT_VISOR_Z + 1))
    # Protective fabric hood shell around sides, back, and crown.
    grid.fill(-4, core.HAT_NOSE_Y - 1, -4, 3, core.HAT_CROWN_Y + 2, 4, hood)
    grid.clear(-3, core.HAT_NOSE_Y - 1, -3, 2, core.HAT_CROWN_Y + 1, 4)
    grid.fill(-3, core.HAT_CROWN_Y + 3, -3, 2, core.HAT_CROWN_Y + 3, 3, hood_dark)
    grid.fill(-4, core.HAT_CROWN_Y, 4, 3, core.HAT_CROWN_Y + 2, 5, hood)
    # Rubber respirator faceplate + tinted dual eye lenses + twin filter canisters.
    grid.fill(-3, core.HAT_EYE_Y, 6, 2, core.HAT_BROW_Y, 6, rubber)
    core.hat_fill_sym(grid, -3, -2, core.HAT_EYE_Y, core.HAT_EYE_Y + 1, core.HAT_VISOR_Z, core.HAT_VISOR_Z, lens)
    grid.fill(-3, core.HAT_NOSE_Y - 2, 6, 2, core.HAT_NOSE_Y, 6, rubber)
    grid.fill(-2, core.HAT_NOSE_Y - 3, 6, 1, core.HAT_NOSE_Y - 1, core.HAT_VISOR_Z, rubber)
    core.hat_fill_sym(grid, -4, -3, core.HAT_NOSE_Y - 3, core.HAT_NOSE_Y - 1, 6, core.HAT_VISOR_Z + 1, metal)
    grid.fill(-1, core.HAT_NOSE_Y - 2, core.HAT_VISOR_Z + 1, 0, core.HAT_NOSE_Y - 1, core.HAT_VISOR_Z + 1, vox('accent', 0.1, mottle=False))
    return part


def headwear_apoc_hazmat_hood():
    """Sealed biohazard hood with reflective panoramic tinted faceplate proud of projecting noses and collar ring."""
    part = vk.VoxelPart('headwear_apoc_hazmat_hood', covers=('hair',))
    suit = vox('accent', 0.05)
    suit_dark = vox('accent', -0.22)
    visor = vox('visor', 0.12, mottle=False)
    visor_glint = vox('trim', 0.45, mottle=False)
    visor_lo = vox('visor', -0.40, mottle=False)
    seal = vox('secondary', -0.25)
    y0, y1 = core.HAT_NOSE_Y - 2, core.HAT_CROWN_Y + 3
    grid = core.hat_seg(part, core.HAT_SHELL_X, (y0, y1), (-4, core.HAT_VISOR_Z + 1))
    grid.fill(-4, y0, -4, 3, core.HAT_CROWN_Y + 2, 5, suit)
    grid.clear(-3, y0, -3, 2, core.HAT_CROWN_Y + 1, 4)
    grid.fill(-3, core.HAT_CROWN_Y + 3, -3, 2, core.HAT_CROWN_Y + 3, 4, suit_dark)
    # Collar gasket
    grid.fill(-4, y0, -4, 3, y0, 6, seal)
    # Sealed gasket backing at z=6 + panoramic reflective glass visor pane proud at HAT_VISOR_Z (z=7)
    grid.fill(-4, core.HAT_NOSE_Y - 1, 6, 3, core.HAT_BROW_Y + 1, 6, seal)
    grid.fill(-3, core.HAT_NOSE_Y, core.HAT_VISOR_Z, 2, core.HAT_BROW_Y, core.HAT_VISOR_Z, visor)
    # High-contrast diagonal specular glare streak + shaded lower glass band so visor reads as curved glass at 256px
    grid.fill(-3, core.HAT_NOSE_Y, core.HAT_VISOR_Z, 2, core.HAT_NOSE_Y, core.HAT_VISOR_Z, visor_lo)
    grid.fill(-3, core.HAT_BROW_Y, core.HAT_VISOR_Z, -1, core.HAT_BROW_Y, core.HAT_VISOR_Z, visor_glint)
    grid.fill(-3, core.HAT_BROW_Y - 1, core.HAT_VISOR_Z, -2, core.HAT_BROW_Y - 1, core.HAT_VISOR_Z, visor_glint)
    grid.set(1, core.HAT_BROW_Y, core.HAT_VISOR_Z, visor_glint)
    grid.fill(-3, core.HAT_BROW_Y + 1, core.HAT_VISOR_Z, 2, core.HAT_BROW_Y + 1, core.HAT_VISOR_Z, seal)
    grid.fill(-3, core.HAT_NOSE_Y - 1, core.HAT_VISOR_Z, 2, core.HAT_NOSE_Y - 1, core.HAT_VISOR_Z, seal)
    grid.fill(-4, core.HAT_NOSE_Y, core.HAT_VISOR_Z, -4, core.HAT_BROW_Y, core.HAT_VISOR_Z, seal)
    grid.fill(3, core.HAT_NOSE_Y, core.HAT_VISOR_Z, 3, core.HAT_BROW_Y, core.HAT_VISOR_Z, seal)
    # Chin speech diaphragm / filter valve
    grid.fill(-2, core.HAT_NOSE_Y - 2, 6, 1, core.HAT_NOSE_Y - 1, core.HAT_VISOR_Z + 1, vox('metal', 0.15, mottle=False))
    return part


def headwear_apoc_riot_helmet():
    """Scratched tactical/riot helmet with raised brow brim, ear guards, and visor shield."""
    part = vk.VoxelPart('headwear_apoc_riot_helmet', covers=('hair',))
    shell = vox('secondary', -0.05)
    shell_dark = vox('secondary', -0.28)
    metal = vox('metal', 0.15, mottle=False)
    visor = vox('visor', 0.1, mottle=False)
    rim = core.HAT_CROWN_Y - 1
    grid = core.hat_seg(part, core.HAT_BRIM_X, (core.HAT_NOSE_Y, rim + 4), (-4, core.HAT_VISOR_Z))
    # Rear neck guard and ear shells
    grid.fill(-4, core.HAT_NOSE_Y, -4, 3, rim, -3, shell_dark)
    core.hat_fill_sym(grid, -4, -4, core.HAT_NOSE_Y, rim, -3, 2, shell_dark)
    # Main dome
    grid.fill(-4, rim, -4, 3, rim + 2, 5, shell)
    grid.fill(-3, rim + 3, -3, 2, rim + 3, 4, shell)
    grid.fill(-1, rim + 4, -2, 0, rim + 4, 4, metal)
    # Flip-down riot visor pane + side hinges
    grid.fill(-4, core.HAT_EYE_Y, core.HAT_VISOR_Z, 3, core.HAT_BROW_Y + 1, core.HAT_VISOR_Z, visor)
    grid.fill(-4, core.HAT_BROW_Y + 1, 6, 3, core.HAT_BROW_Y + 1, core.HAT_VISOR_Z, shell_dark)
    core.hat_fill_sym(grid, -5, -5, core.HAT_EYE_Y + 1, core.HAT_BROW_Y + 1, 3, 6, metal)
    return part


def headwear_apoc_riot_helmet_broken():
    """Breached infected riot helmet with shattered visor and torn-off right ear guard exposing half the face."""
    part = vk.VoxelPart('headwear_apoc_riot_helmet_broken', covers=('hair',))
    shell = vox('secondary', -0.08)
    shell_dark = vox('secondary', -0.3)
    metal = vox('metal', 0.1, mottle=False)
    visor = vox('visor', 0.1, mottle=False)
    grime = vox('detail', -0.25)
    rim = core.HAT_CROWN_Y - 1
    grid = core.hat_seg(part, core.HAT_BRIM_X, (core.HAT_NOSE_Y, rim + 4), (-4, core.HAT_VISOR_Z))
    # Rear neck guard + surviving left ear shell only (right ear shell ripped off)
    grid.fill(-4, core.HAT_NOSE_Y, -4, 3, rim, -3, shell_dark)
    grid.fill(3, core.HAT_NOSE_Y, -3, 3, rim, 2, shell_dark)
    # Cracked dome with jagged notch on right brow exposing mossy infected forehead
    grid.fill(-4, rim, -4, 3, rim + 2, 5, shell)
    grid.clear(-4, rim, 3, -2, rim + 1, 5)
    grid.fill(-3, rim + 3, -3, 2, rim + 3, 4, shell)
    grid.fill(-1, rim + 4, -2, 0, rim + 4, 3, metal)
    grid.set(-2, rim + 1, 5, grime)
    # Jagged surviving left half of flip-down visor + single left hinge
    grid.fill(0, core.HAT_EYE_Y, core.HAT_VISOR_Z, 3, core.HAT_BROW_Y + 1, core.HAT_VISOR_Z, visor)
    grid.clear(0, core.HAT_EYE_Y, core.HAT_VISOR_Z, 0, core.HAT_EYE_Y, core.HAT_VISOR_Z)
    grid.fill(-1, core.HAT_BROW_Y + 1, 6, 3, core.HAT_BROW_Y + 1, core.HAT_VISOR_Z, shell_dark)
    grid.fill(4, core.HAT_EYE_Y + 1, 3, 4, core.HAT_BROW_Y + 1, 6, metal)
    return part


def headwear_apoc_raider_helm():
    """Welded scrap-metal raider helmet with bolted Mohawk crest and slit visor."""
    part = vk.VoxelPart('headwear_apoc_raider_helm', covers=('hair',))
    rust = vox('primary', -0.1)
    steel = vox('metal', -0.2)
    rivet = vox('metal', 0.45, mottle=False)
    slit = vox('accent', 0.25, mottle=False, emissive=True)
    rim = core.HAT_CROWN_Y - 1
    grid = core.hat_seg(part, core.HAT_BRIM_X, (core.HAT_NOSE_Y - 1, rim + 4), (-4, core.HAT_VISOR_Z))
    grid.fill(-4, core.HAT_NOSE_Y, -4, 3, rim + 2, 5, rust)
    grid.clear(-3, core.HAT_NOSE_Y, -3, 2, rim + 1, 4)
    grid.fill(-3, rim + 3, -3, 2, rim + 3, 4, steel)
    # Welded center ridge with rivets
    grid.fill(-1, rim + 3, -4, 0, rim + 4, 5, steel)
    for z in (-3, 0, 3):
        grid.set(0, rim + 4, z, rivet)
    # Slotted welder faceplate over upper face
    grid.fill(-4, core.HAT_NOSE_Y, 6, 3, core.HAT_BROW_Y + 1, 6, steel)
    grid.fill(-2, core.HAT_EYE_Y, 6, 1, core.HAT_EYE_Y, 6, slit)
    core.hat_fill_sym(grid, -4, -4, core.HAT_NOSE_Y - 1, core.HAT_BROW_Y, 5, 5, rust)
    return part


def headwear_apoc_scavenger_hood():
    """Weathered cloth hood with wrapped lower-face dust scarf."""
    part = vk.VoxelPart('headwear_apoc_scavenger_hood', covers=('hair',))
    cloth = vox('primary', 0.05)
    cloth_dark = vox('primary', -0.25)
    scarf = vox('detail', -0.1)
    y0, y1 = core.HAT_NOSE_Y - 2, core.HAT_CROWN_Y + 3
    grid = core.hat_seg(part, core.HAT_SHELL_X, (y0, y1), (-4, 6))
    grid.fill(-4, core.HAT_NOSE_Y, -4, 3, core.HAT_CROWN_Y + 2, 4, cloth)
    grid.clear(-3, core.HAT_NOSE_Y, -3, 2, core.HAT_CROWN_Y + 1, 4)
    grid.fill(-3, core.HAT_CROWN_Y + 3, -3, 2, core.HAT_CROWN_Y + 3, 4, cloth_dark)
    grid.fill(-4, core.HAT_CROWN_Y + 1, 5, 3, core.HAT_CROWN_Y + 2, 5, cloth_dark)
    # Dust scarf over nose/mouth
    grid.fill(-4, y0, 4, 3, core.HAT_NOSE_Y - 1, 6, scarf)
    grid.clear(-3, y0, 4, 2, core.HAT_NOSE_Y - 1, 5)
    grid.fill(-3, y0, -4, 2, y0 + 1, -4, scarf)
    return part


def headwear_apoc_boonie_hat():
    """Wide-brim militia patrol boonie hat with foliage strap and tucked brim."""
    part = vk.VoxelPart('headwear_apoc_boonie_hat', covers=('hair',))
    cloth = vox('primary', 0.05)
    brim_col = vox('primary', -0.2)
    band = vox('leather', -0.3)
    y_brim = core.HAT_CROWN_Y
    grid = core.hat_seg(part, core.HAT_BRIM_X, (core.HAT_BROW_Y, y_brim + 3), (-4, core.HAT_VISOR_Z))
    # Subtle cropped nape hair under hat
    grid.fill(-3, core.HAT_BROW_Y, -3, 2, y_brim - 1, -3, vox('hair', -0.15))
    # Beveled wide patrol brim
    grid.fill(-5, y_brim, -4, 4, y_brim, 6, brim_col)
    for cx in (-5, 4):
        for cz in (-4, 6):
            grid.clear(cx, y_brim, cz, cx, y_brim, cz)
    # Crown with looped camo band
    grid.fill(-4, y_brim + 1, -3, 3, y_brim + 1, 4, band)
    for x in (-3, -1, 1, 3):
        grid.set(x, y_brim + 1, 4, vox('accent', -0.1, mottle=False))
    grid.fill(-4, y_brim + 2, -3, 3, y_brim + 2, 4, cloth)
    grid.fill(-3, y_brim + 3, -2, 2, y_brim + 3, 3, cloth)
    return part


# --------------------------------------------------------------------------
# Modular torso outfits (5 cm lattice)
# --------------------------------------------------------------------------

def long_sleeves(part, color, cuff_color, *, detail=None, pad=PAD_GARMENT_OUTER):
    def upper(grid):
        grid.fill(ARM_UPPER_X[0], ARM_Y[0], ARM_Z[0], ARM_UPPER_X[1], ARM_Y[1], ARM_Z[1], color)
        core.round_shoulder_cap(grid)
        if detail is not None:
            detail(grid)

    def lower(grid):
        grid.fill(ARM_LOWER_X[0], ARM_Y[0], ARM_Z[0], ARM_LOWER_X[1], ARM_Y[1], ARM_Z[1], color)
        grid.fill(ARM_LOWER_X[1], ARM_Y[0], ARM_Z[0], ARM_LOWER_X[1], ARM_Y[1], ARM_Z[1], cuff_color)

    paired(part, 'upperarm_l', ARM_UPPER_X, ARM_Y, ARM_Z, upper, pad=pad)
    paired(part, 'lowerarm_l', ARM_LOWER_X, ARM_Y, ARM_Z, lower, pad=pad)


def torso_apoc_scavenger_coat():
    """Layered wasteland field coat with cross-chest leather bandolier and welded shoulder pad."""
    part = vk.VoxelPart('torso_apoc_scavenger_coat', covers=core.SLEEVED_TORSO_COVERS)
    coat = vox('primary', 0.0)
    coat_dark = vox('primary', -0.25)
    shirt = vox('trim', -0.2)
    strap = vox('leather', -0.3)
    steel = vox('metal', 0.05, mottle=False)
    torso = core.shirt_torso(part, coat, hem=coat_dark, grid_y=(BELT_Y, SHOULDER_Y), z=TORSO_OUTER_Z)
    # Open coat lapels showing inner shirt
    torso.fill(-1, TORSO_Y[0], TORSO_FRONT, 1, SHOULDER_Y - 1, TORSO_FRONT, shirt)
    for side in (-2, 2):
        torso.fill(side, BELT_Y, OUTER_FRONT, side, SHOULDER_Y - 1, OUTER_FRONT, coat)
    # Diagonal bandolier strap + ammo loops
    for i, x in enumerate((-2, -1, 0, 1, 2)):
        y = SHOULDER_Y - 1 - i
        if y >= TORSO_Y[0]:
            torso.set(x, y, OUTER_FRONT, strap)
            if i in (1, 3):
                torso.set(x, y, OUTER_FRONT, vox('accent', 0.15, mottle=False))
    # Back utility belt pack
    torso.fill(-2, BELT_Y, OUTER_BACK, 2, BELT_Y + 2, OUTER_BACK, strap)
    core.low_collar(part, coat_dark)

    def left_pad(arm):
        arm.fill(ARM_UPPER_X[0], ARM_Y[0], ARM_Z[0], ARM_UPPER_X[1], ARM_Y[1], ARM_Z[1], coat)
        arm.fill(ARM_UPPER_X[0], ARM_Y[1], ARM_Z[0], ARM_UPPER_X[0] + 2, ARM_Y[1], ARM_Z[1], steel)
        core.round_shoulder_cap(arm)

    def right_arm(arm):
        arm.fill(ARM_UPPER_X[0], ARM_Y[0], ARM_Z[0], ARM_UPPER_X[1], ARM_Y[1], ARM_Z[1], coat)
        core.round_shoulder_cap(arm)

    paired(part, 'upperarm_l', ARM_UPPER_X, ARM_Y, ARM_Z, left_pad, right_arm, pad=PAD_GARMENT_OUTER)
    paired(part, 'lowerarm_l', ARM_LOWER_X, ARM_Y, ARM_Z,
           lambda g: (g.fill(ARM_LOWER_X[0], ARM_Y[0], ARM_Z[0], ARM_LOWER_X[1], ARM_Y[1], ARM_Z[1], coat),
                      g.fill(14, ARM_Y[0], ARM_Z[0], 15, ARM_Y[1], ARM_Z[1], strap)),
           pad=PAD_GARMENT_OUTER)
    return part


def torso_apoc_medic_jacket():
    """Quarantine field medic parka with chest trauma cross, hip pouches, and medical armband."""
    part = vk.VoxelPart('torso_apoc_medic_jacket', covers=core.SLEEVED_TORSO_COVERS)
    coat = vox('primary', 0.05)
    coat_dark = vox('primary', -0.22)
    patch = vox('trim', 0.4, mottle=False)
    cross = vox('detail', 0.15, mottle=False)
    strap = vox('leather', -0.3)
    torso = core.shirt_torso(part, coat, hem=coat_dark, grid_y=(BELT_Y, SHOULDER_Y), z=TORSO_OUTER_Z)
    # White medical chest panel with a full 3x3 crimson '+' trauma cross
    torso.fill(-2, SHOULDER_Y - 4, OUTER_FRONT, 2, SHOULDER_Y - 2, OUTER_FRONT, patch)
    torso.fill(-1, SHOULDER_Y - 3, OUTER_FRONT, 1, SHOULDER_Y - 3, OUTER_FRONT, cross)
    torso.fill(0, SHOULDER_Y - 4, OUTER_FRONT, 0, SHOULDER_Y - 2, OUTER_FRONT, cross)
    torso.fill(-3, BELT_Y, OUTER_FRONT, -2, BELT_Y + 1, OUTER_FRONT, strap)
    torso.fill(2, BELT_Y, OUTER_FRONT, 3, BELT_Y + 1, OUTER_FRONT, strap)
    torso.fill(-2, SHOULDER_Y - 4, OUTER_BACK, 2, SHOULDER_Y - 2, OUTER_BACK, patch)
    torso.fill(-1, SHOULDER_Y - 3, OUTER_BACK, 1, SHOULDER_Y - 3, OUTER_BACK, cross)
    torso.fill(0, SHOULDER_Y - 4, OUTER_BACK, 0, SHOULDER_Y - 2, OUTER_BACK, cross)
    core.low_collar(part, patch)

    def medic_arm(arm):
        arm.fill(6, ARM_Y[0], ARM_Z[0], 7, ARM_Y[1], ARM_Z[1], patch)
        arm.set(7, ARM_Y[1], ARM_Z[1], cross)

    long_sleeves(part, coat, coat_dark, detail=medic_arm)
    core.claw_hands(part, palm=vox('visor', 0.1), fingers=vox('visor', -0.15), cuff=coat_dark, pad=PAD_GARMENT_OUTER)
    return part


def torso_apoc_hazmat_suit():
    """Sealed biohazard containment suit with taped cuffs, chest dosimeter, and rubber gloves."""
    part = vk.VoxelPart('torso_apoc_hazmat_suit', covers=core.SLEEVED_TORSO_COVERS)
    suit = vox('accent', 0.0)
    suit_dark = vox('accent', -0.25)
    tape = vox('secondary', -0.25)
    gauge = vox('visor', 0.3, mottle=False, emissive=True)
    torso = core.shirt_torso(part, suit, hem=tape, grid_y=(BELT_Y, SHOULDER_Y), z=TORSO_OUTER_Z)
    # Sealed vertical zipper seam + hazard chest stripe
    torso.fill(0, TORSO_Y[0], TORSO_FRONT, 0, SHOULDER_Y - 1, TORSO_FRONT, tape)
    torso.fill(-CHEST_HALF_X, TORSO_Y[0] + 2, TORSO_BACK, CHEST_HALF_X, TORSO_Y[0] + 2, TORSO_FRONT, suit_dark)
    torso.fill(1, SHOULDER_Y - 3, OUTER_FRONT, 2, SHOULDER_Y - 2, OUTER_FRONT, tape)
    torso.set(2, SHOULDER_Y - 2, OUTER_FRONT, gauge)
    core.low_collar(part, tape)
    long_sleeves(part, suit, tape)
    core.claw_hands(part, palm=tape, fingers=vox('secondary', -0.4), cuff=tape, pad=PAD_GARMENT_OUTER)
    return part


def torso_apoc_raider_armor():
    """Scrap-armored wasteland raider vest with spiked shoulder pauldron and tire-tread harness."""
    part = vk.VoxelPart('torso_apoc_raider_armor', covers=core.TORSO_COVERS)
    vest = vox('leather', -0.2)
    rust = vox('primary', -0.1)
    steel = vox('metal', 0.15, mottle=False)
    rivet = vox('metal', 0.55, mottle=False)
    torso = core.shirt_torso(part, vest, hem=vox('leather', -0.4), grid_y=(BELT_Y, SHOULDER_Y), z=TORSO_OUTER_Z)
    # Welded scrap chest plate
    torso.fill(-2, SHOULDER_Y - 5, OUTER_FRONT, 2, SHOULDER_Y - 2, OUTER_FRONT, rust)
    for x in (-2, 2):
        torso.set(x, SHOULDER_Y - 2, OUTER_FRONT, rivet)
        torso.set(x, SHOULDER_Y - 5, OUTER_FRONT, rivet)
    torso.fill(-3, BELT_Y, OUTER_FRONT, 3, BELT_Y, OUTER_FRONT, steel)
    # Bare tattooed/wrapped arms with heavy bolted left shoulder plate
    def pauldron_arm(arm):
        arm.fill(ARM_UPPER_X[0], ARM_Y[0], ARM_Z[0], ARM_UPPER_X[0] + 2, ARM_Y[1], ARM_Z[1], rust)
        arm.fill(ARM_UPPER_X[0], ARM_Y[1], ARM_Z[0], ARM_UPPER_X[0] + 1, ARM_Y[1], ARM_Z[1], steel)
        arm.set(ARM_UPPER_X[0], ARM_Y[1], ARM_Z[1], rivet)

    def bare_strap_arm(arm):
        arm.fill(7, ARM_Y[0], ARM_Z[0], 8, ARM_Y[1], ARM_Z[1], vest)

    paired(part, 'upperarm_l', ARM_UPPER_X, ARM_Y, ARM_Z, pauldron_arm, bare_strap_arm, pad=PAD_GARMENT_OUTER)
    heist.arm_band(part, 'lowerarm_l', (13, 15), vest, detail=lambda b: b.set(14, ARM_Y[1], ARM_Z[1], rivet))
    heist.arm_band(part, 'lowerarm_l', (13, 15), vest, right=True)
    return part


def torso_apoc_tactical_vest():
    """Survivor plate carrier with magazine pouches over rolled-sleeve combat shirt."""
    part = vk.VoxelPart('torso_apoc_tactical_vest', covers=core.TORSO_COVERS)
    shirt = vox('primary', 0.05)
    shirt_dark = vox('primary', -0.22)
    plate = vox('secondary', -0.15)
    pouch = vox('leather', -0.25)
    steel = vox('metal', 0.3, mottle=False)
    torso = core.shirt_torso(part, shirt, hem=shirt_dark, grid_y=(BELT_Y, SHOULDER_Y), z=TORSO_OUTER_Z)
    # Front and back ballistic plates
    torso.fill(-2, TORSO_Y[0] + 1, OUTER_FRONT, 2, SHOULDER_Y - 2, OUTER_FRONT, plate)
    torso.fill(-2, TORSO_Y[0] + 1, OUTER_BACK, 2, SHOULDER_Y - 2, OUTER_BACK, plate)
    # Three mag pouches across lower chest
    for x in (-2, 0, 2):
        torso.fill(x, TORSO_Y[0] + 1, OUTER_FRONT, x, TORSO_Y[0] + 2, OUTER_FRONT, pouch)
    torso.set(-2, SHOULDER_Y - 2, OUTER_FRONT, steel)
    torso.set(2, SHOULDER_Y - 2, OUTER_FRONT, steel)
    core.low_collar(part, shirt_dark)
    core.short_sleeves(part, shirt, shirt_dark)
    core.claw_hands(part, palm=vox('leather', -0.35), fingers=vox('skin', -0.05), cuff=plate, pad=PAD_GARMENT_OUTER)
    return part


def torso_apoc_militia_poncho():
    """Weathered rain poncho over utility shirt for wasteland scouts and snipers."""
    part = vk.VoxelPart('torso_apoc_militia_poncho', covers=core.SLEEVED_TORSO_COVERS)
    poncho = vox('primary', 0.0)
    trim = vox('trim', -0.15)
    shade = vox('primary', -0.28)
    torso = core.shirt_torso(part, poncho, hem=trim, grid_y=(BELT_Y, SHOULDER_Y), z=TORSO_OUTER_Z)
    # Layered poncho cowl drape front and back
    torso.fill(-3, SHOULDER_Y - 4, OUTER_FRONT, 3, SHOULDER_Y - 1, OUTER_FRONT, poncho)
    torso.fill(-2, SHOULDER_Y - 5, OUTER_FRONT, 2, SHOULDER_Y - 5, OUTER_FRONT, trim)
    torso.fill(-3, SHOULDER_Y - 5, OUTER_BACK, 3, SHOULDER_Y - 1, OUTER_BACK, poncho)
    torso.fill(-3, SHOULDER_Y - 5, OUTER_BACK, 3, SHOULDER_Y - 5, OUTER_BACK, trim)
    core.low_collar(part, shade)
    long_sleeves(part, shade, vox('leather', -0.3))
    return part


def torso_apoc_infected_rags():
    """Torn civilian jacket with missing sleeve cuff, grime streaks, and ragged hem."""
    part = vk.VoxelPart('torso_apoc_infected_rags', covers=core.TORSO_COVERS)
    rag = vox('primary', -0.08)
    tear = vox('primary', -0.35)
    grime = vox('detail', -0.3)
    skin = vox('skin', -0.15)
    torso = core.shirt_torso(part, rag, hem=tear, grid_y=(BELT_Y, SHOULDER_Y), z=TORSO_OUTER_Z)
    # Torn patches exposing grime and pale skin
    torso.fill(-2, SHOULDER_Y - 4, TORSO_FRONT, -1, SHOULDER_Y - 3, TORSO_FRONT, skin)
    torso.fill(1, TORSO_Y[0] + 1, TORSO_FRONT, 2, TORSO_Y[0] + 3, TORSO_FRONT, grime)
    torso.fill(-3, BELT_Y, OUTER_FRONT, -2, BELT_Y + 1, OUTER_FRONT, tear)
    torso.fill(1, SHOULDER_Y - 3, TORSO_BACK, 2, SHOULDER_Y - 1, TORSO_BACK, tear)
    core.short_sleeves(part, rag, tear)
    return part


def torso_apoc_infected_riot():
    """Asymmetric shattered riot vest: cracked chest plate, surviving left pauldron, torn-off right sleeve."""
    part = vk.VoxelPart('torso_apoc_infected_riot', covers=core.TORSO_COVERS)
    suit = vox('secondary', -0.1)
    suit_dark = vox('secondary', -0.35)
    plate = vox('metal', -0.2)
    crack = vox('detail', -0.22)
    skin = vox('skin', -0.08)
    torso = core.shirt_torso(part, suit, hem=suit_dark, grid_y=(BELT_Y, SHOULDER_Y), z=TORSO_OUTER_Z)
    # Shattered diagonal chest plate exposing mossy infected skin and grime on right chest
    torso.fill(-2, TORSO_Y[0] + 1, OUTER_FRONT, 2, SHOULDER_Y - 2, OUTER_FRONT, plate)
    torso.fill(-2, SHOULDER_Y - 4, OUTER_FRONT, -1, SHOULDER_Y - 2, OUTER_FRONT, skin)
    torso.set(-1, SHOULDER_Y - 4, OUTER_FRONT, crack)
    torso.set(0, SHOULDER_Y - 3, OUTER_FRONT, crack)
    torso.set(1, SHOULDER_Y - 5, OUTER_FRONT, crack)
    torso.fill(-2, TORSO_Y[0] + 2, OUTER_BACK, 2, SHOULDER_Y - 2, OUTER_BACK, plate)
    torso.fill(-2, SHOULDER_Y - 3, OUTER_BACK, -1, SHOULDER_Y - 2, OUTER_BACK, suit_dark)
    core.low_collar(part, suit_dark)

    # Left arm keeps battered riot pauldron + torn sleeve; right arm is ripped bare to mossy infected skin
    def left_pauldron(arm):
        arm.fill(ARM_UPPER_X[0], ARM_Y[0], ARM_Z[0], ARM_UPPER_X[0] + 3, ARM_Y[1], ARM_Z[1], suit)
        arm.fill(ARM_UPPER_X[0], ARM_Y[1], ARM_Z[0], ARM_UPPER_X[0] + 2, ARM_Y[1], ARM_Z[1], plate)
        arm.set(ARM_UPPER_X[0] + 1, ARM_Y[1], ARM_Z[1], crack)
        core.round_shoulder_cap(arm)

    def right_ripped(arm):
        arm.fill(ARM_UPPER_X[0], ARM_Y[0], ARM_Z[0], ARM_UPPER_X[0] + 1, ARM_Y[1], ARM_Z[1], suit_dark)
        arm.set(ARM_UPPER_X[0] + 1, ARM_Y[0], ARM_Z[1], crack)
        core.round_shoulder_cap(arm)

    paired(part, 'upperarm_l', ARM_UPPER_X, ARM_Y, ARM_Z, left_pauldron, right_ripped, pad=PAD_GARMENT_OUTER)
    return part


# --------------------------------------------------------------------------
# Modular legs (5 cm lattice)
# --------------------------------------------------------------------------

def legs_apoc_cargo_boots():
    """Survivor cargo pants with reinforced knee pads, thigh pouch, and field boots."""
    part = vk.VoxelPart('legs_apoc_cargo_boots', covers=core.LEGS_COVERS)
    cloth = vox('secondary', 0.0)
    cloth_dark = vox('secondary', -0.22)
    pouch = vox('leather', -0.25)
    core.trouser_hips(part, cloth, belt=vox('leather', -0.4), buckle=vox('metal', 0.45, mottle=False))
    tx0, tx1 = THIGH_X
    cx0, cx1 = TROUSER_CALF_X

    def thigh_l(g):
        g.fill(tx1, THIGH_Y[1] - 4, THIGH_FRONT + 1, tx1, THIGH_Y[1] - 2, THIGH_FRONT + 1, pouch)
        g.fill(tx0, KNEE_Y, THIGH_FRONT, tx1, KNEE_Y + 1, THIGH_FRONT, cloth_dark)

    def thigh_r(g):
        g.fill(tx0, KNEE_Y, THIGH_FRONT, tx1, KNEE_Y + 1, THIGH_FRONT, cloth_dark)

    def calf(g):
        g.fill(cx0, CALF_Y[1] - 2, CALF_FRONT + 1, cx1, CALF_Y[1] - 1, CALF_FRONT + 1, pouch)
        g.fill(cx0, CUFF_Y, CALF_BACK, cx1, CUFF_Y + 1, CALF_FRONT, vox('leather', -0.45))

    heist.trouser_legs(part, cloth, thigh_detail=thigh_l, thigh_detail_right=thigh_r, calf_detail=calf,
                       thigh_z=THIGH_OUTER_Z, calf_z=CALF_OUTER_Z)
    core.shoes(part, core.Shoe(
        upper=vox('leather', -0.45), sole=vox('leather', -0.65), toe=vox('leather', -0.55),
        collar=vox('leather', -0.2),
    ), wide=True)
    return part


def legs_apoc_hazmat_boots():
    """Sealed biohazard suit trousers tucked into tall rubber decontamination boots."""
    part = vk.VoxelPart('legs_apoc_hazmat_boots', covers=core.LEGS_COVERS)
    suit = vox('accent', 0.0)
    boot = vox('secondary', -0.3)
    tape = vox('secondary', -0.15)
    core.trouser_hips(part, suit, belt=tape, buckle=vox('metal', 0.35, mottle=False))
    cx0, cx1 = TROUSER_CALF_X

    def calf(g):
        g.fill(cx0, CALF_Y[0], CALF_BACK, cx1, CALF_Y[0] + 4, CALF_FRONT, boot)
        g.fill(cx0, CALF_Y[0] + 4, CALF_BACK, cx1, CALF_Y[0] + 4, CALF_FRONT, tape)

    heist.trouser_legs(part, suit, calf_detail=calf)
    core.shoes(part, core.Shoe(upper=boot, sole=vox('hair', -0.2), toe=boot, tread=tape), wide=True)
    return part


def legs_apoc_raider_greaves():
    """Patched denim/leather trousers with strapped scrap-metal shin guards."""
    part = vk.VoxelPart('legs_apoc_raider_greaves', covers=core.LEGS_COVERS)
    cloth = vox('secondary', 0.0)
    rust = vox('primary', -0.15)
    steel = vox('metal', 0.05, mottle=False)
    strap = vox('leather', -0.35)
    core.trouser_hips(part, cloth, belt=strap, buckle=steel)
    tx0, tx1 = THIGH_X
    cx0, cx1 = TROUSER_CALF_X

    def thigh(g):
        g.fill(tx0, KNEE_Y, THIGH_FRONT, tx1, KNEE_Y + 1, THIGH_FRONT, rust)

    def calf(g):
        g.fill(cx0, CUFF_Y + 1, CALF_FRONT + 1, cx1, CALF_Y[1] - 2, CALF_FRONT + 1, steel)
        g.fill(cx0, CUFF_Y + 3, CALF_BACK, cx1, CUFF_Y + 3, CALF_FRONT, strap)

    heist.trouser_legs(part, cloth, thigh_detail=thigh, calf_detail=calf, calf_z=CALF_OUTER_Z)
    core.shoes(part, core.Shoe(
        upper=vox('leather', -0.5), sole=vox('metal', -0.4), toe=steel,
    ), wide=True)
    return part


def legs_apoc_tactical_pants():
    """Armored knee-pad combat trousers with drop-leg holster and dark combat boots."""
    part = vk.VoxelPart('legs_apoc_tactical_pants', covers=core.LEGS_COVERS)
    cloth = vox('secondary', 0.05)
    pad_col = vox('secondary', -0.3)
    holster = vox('leather', -0.35)
    steel = vox('metal', 0.3, mottle=False)
    core.trouser_hips(part, cloth, belt=holster, buckle=steel)
    tx0, tx1 = THIGH_X
    cx0, cx1 = TROUSER_CALF_X
    strap_y = THIGH_Y[1] - 2

    def thigh_l(g):
        g.fill(tx0, strap_y, THIGH_BACK, tx1, strap_y, THIGH_FRONT, holster)
        g.fill(tx1, strap_y - 3, THIGH_FRONT + 1, tx1, strap_y - 1, THIGH_FRONT + 1, pad_col)

    def calf(g):
        g.fill(cx0, CALF_Y[1] - 2, CALF_FRONT + 1, cx1, CALF_Y[1] - 1, CALF_FRONT + 1, pad_col)
        g.fill(cx0, CUFF_Y, CALF_BACK, cx1, CUFF_Y + 2, CALF_FRONT, holster)

    heist.trouser_legs(part, cloth, thigh_detail=thigh_l, thigh_detail_right=lambda g: None,
                       calf_detail=calf, thigh_z=THIGH_OUTER_Z, calf_z=CALF_OUTER_Z)
    core.shoes(part, core.Shoe(upper=holster, sole=pad_col, toe=holster), wide=True)
    return part


def legs_apoc_tattered_jeans():
    """Ripped worn trousers with frayed knees and scuffed sneakers (scavengers & infected)."""
    part = vk.VoxelPart('legs_apoc_tattered_jeans', covers=core.LEGS_COVERS)
    denim = vox('secondary', 0.08)
    fade = vox('secondary', 0.28)
    skin = vox('skin', -0.15)
    core.trouser_hips(part, denim, belt=vox('leather', -0.35), buckle=vox('metal', 0.15, mottle=False))
    tx0, tx1 = THIGH_X
    cx0, cx1 = TROUSER_CALF_X

    def thigh_l(g):
        g.fill(tx0 + 1, KNEE_Y, THIGH_FRONT, tx1, KNEE_Y + 1, THIGH_FRONT, skin)

    def thigh_r(g):
        g.fill(tx0, KNEE_Y, THIGH_FRONT, tx1 - 1, KNEE_Y + 1, THIGH_FRONT, fade)

    def calf(g):
        g.fill(cx0, CUFF_Y, CALF_BACK, cx1, CUFF_Y, CALF_FRONT, fade)

    heist.trouser_legs(part, denim, thigh_detail=thigh_l, thigh_detail_right=thigh_r, calf_detail=calf)
    core.shoes(part, core.Shoe(
        upper=vox('trim', 0.1), sole=vox('leather', -0.55), toe=vox('trim', 0.25),
    ), wide=True)
    return part


def legs_apoc_infected_trousers():
    """Grimy torn infected trousers with dark, mud-caked uneven footwear so feet never distract from the face."""
    part = vk.VoxelPart('legs_apoc_infected_trousers', covers=core.LEGS_COVERS)
    cloth = vox('secondary', -0.05)
    grime = vox('leather', -0.35)
    skin = vox('skin', -0.18)
    core.trouser_hips(part, cloth, belt=vox('leather', -0.45), buckle=vox('metal', -0.2, mottle=False))
    tx0, tx1 = THIGH_X
    cx0, cx1 = TROUSER_CALF_X

    def thigh_l(g):
        g.fill(tx0 + 1, KNEE_Y, THIGH_FRONT, tx1, KNEE_Y + 1, THIGH_FRONT, skin)

    def thigh_r(g):
        g.fill(tx0, KNEE_Y, THIGH_FRONT, tx1 - 1, KNEE_Y + 1, THIGH_FRONT, grime)

    def calf(g):
        g.fill(cx0, CUFF_Y, CALF_BACK, cx1, CUFF_Y + 1, CALF_FRONT, grime)

    heist.trouser_legs(part, cloth, thigh_detail=thigh_l, thigh_detail_right=thigh_r, calf_detail=calf)
    core.shoes(part, core.Shoe(
        upper=vox('leather', -0.42), sole=vox('hair', -0.35), toe=vox('leather', -0.62),
    ), wide=True)
    return part


# --------------------------------------------------------------------------
# Back attachments (5 cm lattice)
# --------------------------------------------------------------------------

def back_apoc_survival_pack():
    """Tall hiking rucksack with top bedroll, strapped steel canteen, and shoulder harness."""
    part = vk.VoxelPart('back_apoc_survival_pack')
    near, far = OUTER_BACK, OUTER_BACK - 2
    y0, y1 = SHOULDER_Y - 6, SHOULDER_Y - 1
    grid = seg(part, 'spine_02', (-3, 3), (y0, SHOULDER_Y + 1), (far, near), pad=PAD_BACK)
    pack_col = vox('leather', -0.1)
    pack_dark = vox('leather', -0.35)
    roll = vox('trim', -0.1)
    steel = vox('metal', 0.2, mottle=False)
    grid.fill(-2, y0, far + 1, 2, y1, near, pack_col)
    grid.fill(-2, y0, far, 2, y0 + 2, far, pack_dark)
    grid.fill(-3, SHOULDER_Y, far + 1, 3, SHOULDER_Y + 1, near, roll)        # Top bedroll
    grid.fill(-2, SHOULDER_Y, far + 1, -2, SHOULDER_Y + 1, near, pack_dark)
    grid.fill(2, SHOULDER_Y, far + 1, 2, SHOULDER_Y + 1, near, pack_dark)
    grid.fill(3, y0 + 1, far + 1, 3, y0 + 3, near, steel)                    # Side canteen
    core.harness_straps(part, pack_dark, (-2, 2), y0 + 1, pad=PAD_BACK)
    return part


def back_apoc_oxygen_tank():
    """Twin biohazard air cylinders with manifold bar and pressure gauge."""
    part = vk.VoxelPart('back_apoc_oxygen_tank')
    near, far = OUTER_BACK, OUTER_BACK - 1
    y0, y1 = SHOULDER_Y - 6, SHOULDER_Y
    grid = seg(part, 'spine_02', (-2, 2), (y0, y1 + 1), (far, near), pad=PAD_BACK)
    tank = vox('metal', 0.15)
    band = vox('secondary', -0.25)
    valve = vox('accent', 0.2, mottle=False)
    for x in (-2, 1):
        grid.fill(x, y0, far, x + 1, y1 - 1, near, tank)
        grid.fill(x, y0 + 2, far, x + 1, y0 + 2, near, band)
        grid.fill(x, y1 - 2, far, x + 1, y1 - 2, near, band)
        grid.set(x, y1, near, valve)
    grid.fill(-1, y1, near, 1, y1, near, band)
    core.harness_straps(part, band, (-2, 2), y0 + 1, pad=PAD_BACK)
    return part


def back_apoc_radio_pack():
    """Military evacuation comms pack with handset bracket, status LED, and whip antenna."""
    part = vk.VoxelPart('back_apoc_radio_pack')
    near, far = OUTER_BACK, OUTER_BACK - 1
    y0 = SHOULDER_Y - 5
    grid = seg(part, 'spine_02', (-2, 2), (y0, SHOULDER_Y + 3), (far, near), pad=PAD_BACK)
    body = vox('secondary', -0.1)
    dark = vox('secondary', -0.35)
    steel = vox('metal', 0.25, mottle=False)
    glow = vox('accent', 0.35, mottle=False, emissive=True)
    grid.fill(-2, y0, far, 2, SHOULDER_Y - 1, near, body)
    grid.fill(-2, SHOULDER_Y - 1, far, 2, SHOULDER_Y - 1, near, dark)
    grid.fill(-1, y0 + 1, far, 1, y0 + 2, far, dark)
    grid.set(-1, SHOULDER_Y - 2, far, glow)
    grid.fill(2, SHOULDER_Y, far, 2, SHOULDER_Y + 3, far, steel)
    core.harness_straps(part, vox('leather', -0.3), (-2, 2), y0 + 1, pad=PAD_BACK)
    return part


def back_apoc_scrap_quiver():
    """Welded scavenger utility frame carrying a strapped red fuel canister and bedroll."""
    part = vk.VoxelPart('back_apoc_scrap_quiver')
    near, far = OUTER_BACK, OUTER_BACK - 1
    y0 = SHOULDER_Y - 5
    grid = seg(part, 'spine_02', (-2, 2), (y0, SHOULDER_Y + 1), (far, near), pad=PAD_BACK)
    frame = vox('metal', -0.25)
    can = vox('detail', 0.05)
    strap = vox('leather', -0.35)
    grid.fill(-2, y0, near, 2, SHOULDER_Y, near, frame)
    grid.fill(-2, y0 + 1, far, 0, SHOULDER_Y - 1, far, can)
    grid.fill(1, y0, far, 2, SHOULDER_Y, far, vox('trim', -0.15))
    grid.fill(-2, y0 + 2, far, 2, y0 + 2, near, strap)
    core.harness_straps(part, strap, (-2, 2), y0 + 1, pad=PAD_BACK)
    return part


# --------------------------------------------------------------------------
# Held weapons & survival gear (@ 2.6 cm HELD_VOX, forearm shield @ 2.8 cm)
# Bounds keep X in [-1..0] for handle items so palm clearance passes cleanly.
# --------------------------------------------------------------------------

def held_apoc_pump_shotgun():
    part, g = static_part('held_apoc_pump_shotgun', (-1, 0, -4, 5, -9, 17), HELD_VOX)
    wood, steel, dark = vox('leather', -0.15), vox('metal', -0.15), vox('secondary', -0.35)
    g.fill(-1, -4, -1, 0, 1, 0, wood)                 # Pistol grip
    g.fill(-1, 0, -9, 0, 3, -2, wood)                # Buttstock
    g.fill(-1, 1, -1, 0, 4, 5, dark)                 # Receiver
    g.fill(-1, 3, 6, 0, 4, 17, steel)                # Barrel
    g.fill(-1, 1, 6, 0, 2, 14, dark)                 # Under-barrel tube
    g.fill(-1, 1, 8, 0, 2, 12, wood)                 # Pump forend
    g.set(-1, 5, 16, vox('accent', 0.25, mottle=False))
    return part


def held_apoc_assault_rifle():
    part, g = static_part('held_apoc_assault_rifle', (-1, 0, -5, 6, -9, 16), HELD_VOX)
    dark, steel, tan = vox('secondary', -0.3), vox('metal', -0.1), vox('trim', -0.25)
    g.fill(-1, -4, -1, 0, 0, 0, dark)                # Grip
    g.fill(-1, -5, 4, 0, 0, 6, steel)                # Curved mag
    g.fill(-1, 0, -9, 0, 3, -2, dark)                # Stock
    g.fill(-1, 1, -2, 0, 4, 9, dark)                 # Receiver + handguard
    g.fill(-1, 2, 5, 0, 3, 9, tan)                   # Rail cover
    g.fill(-1, 2, 10, 0, 3, 16, steel)               # Barrel & flash hider
    g.fill(-1, 5, 1, 0, 6, 4, steel)                 # Reflex optic
    g.set(-1, 5, 4, vox('visor', 0.3, mottle=False, emissive=True))
    return part


def held_apoc_hunting_rifle():
    part, g = static_part('held_apoc_hunting_rifle', (-1, 0, -4, 7, -10, 24), HELD_VOX)
    wood, steel, dark = vox('leather', -0.1), vox('metal', 0.08), vox('secondary', -0.35)
    optic = vox('visor', 0.3, mottle=False, emissive=True)
    g.fill(-1, -4, -1, 0, 1, 0, wood)                # Grip
    g.fill(-1, 0, -10, 0, 3, -1, wood)               # Rifle stock
    g.fill(-1, 1, 0, 0, 3, 11, wood)                 # Forend
    g.fill(-1, 3, 0, 0, 4, 24, steel)                # Extended long sniper barrel
    g.fill(-1, 2, 22, 0, 4, 24, dark)                # Muzzle brake
    g.fill(-1, 1, 12, 0, 2, 16, dark)                # Folded front bipod
    g.fill(-1, 5, 2, 0, 5, 3, steel)                 # Scope mount rings
    g.fill(-1, 5, 7, 0, 5, 8, steel)
    g.fill(-1, 6, 0, 0, 7, 10, dark)                 # Elevated sniper scope tube
    g.fill(-1, 6, 10, 0, 7, 10, optic)               # Front optic lens
    return part


def held_apoc_submachine_gun():
    part, g = static_part('held_apoc_submachine_gun', (-1, 0, -6, 5, -6, 11), HELD_VOX)
    dark, steel, rust = vox('secondary', -0.3), vox('metal', 0.0), vox('primary', -0.15)
    g.fill(-1, -4, -1, 0, 0, 0, dark)                # Grip
    g.fill(-1, -6, 3, 0, 0, 4, steel)                # Tall stick mag
    g.fill(-1, 1, -6, 0, 3, -3, steel)               # Wire folding stock
    g.fill(-1, 1, -2, 0, 4, 7, dark)                 # Receiver
    g.fill(-1, 2, 1, 0, 3, 5, rust)                  # Heat shroud
    g.fill(-1, 2, 8, 0, 3, 11, steel)                # Suppressor/barrel
    g.set(-1, 5, 6, steel)
    return part


def held_apoc_revolver():
    part, g = static_part('held_apoc_revolver', (-1, 0, -4, 4, -2, 8), HELD_VOX)
    wood, steel, dark = vox('leather', -0.2), vox('metal', 0.15), vox('secondary', -0.35)
    g.fill(-1, -4, -1, 0, 0, 0, wood)                # Walnut grip
    g.fill(-1, 1, -2, 0, 3, 3, dark)                 # Frame & cylinder
    g.fill(-1, 2, 0, 0, 3, 2, steel)                 # Fluted cylinder
    g.fill(-1, 2, 4, 0, 3, 8, steel)                 # Long barrel
    g.set(-1, 4, 7, steel)
    return part


def held_apoc_fire_axe():
    part, g = static_part('held_apoc_fire_axe', (-1, 0, -6, 18, -3, 6), HELD_VOX)
    wood, red, edge = vox('leather', 0.05), vox('detail', 0.1), vox('metal', 0.4, mottle=False)
    g.fill(-1, -6, -1, 0, 17, 0, wood)
    g.fill(-1, -6, -1, 0, -3, 0, vox('secondary', -0.35))
    g.fill(-1, 13, -3, 0, 17, 4, red)                # Red axe head + back pick
    g.fill(-1, 12, 4, 0, 18, 6, edge)                # Honed cutting edge
    g.fill(-1, 15, -3, 0, 16, -2, edge)              # Rear pick spike
    return part


def held_apoc_spiked_bat():
    part, g = static_part('held_apoc_spiked_bat', (-1, 0, -5, 21, -3, 3), HELD_VOX)
    wood, tape, nail = vox('leather', 0.15), vox('secondary', -0.35), vox('metal', 0.45, mottle=False)
    g.fill(-1, -5, -1, 0, 5, 0, tape)                # Taped handle
    g.fill(-1, 6, -1, 0, 21, 1, wood)                # Extended heavy barrel clears shield silhouette
    g.fill(-1, 11, -1, 0, 12, 1, vox('metal', -0.1)) # Steel collar band
    for y in (14, 17, 20):
        g.fill(-1, y, -3, 0, y, 3, nail)             # Driven spikes
    return part


def held_apoc_machete():
    part, g = static_part('held_apoc_machete', (-1, 0, -5, 16, -2, 3), HELD_VOX)
    grip, guard, blade, edge = vox('leather', -0.3), vox('secondary', -0.35), vox('metal', -0.1), vox('metal', 0.45, mottle=False)
    g.fill(-1, -5, -1, 0, 1, 0, grip)
    g.fill(-1, 2, -2, 0, 2, 2, guard)
    g.fill(-1, 3, -1, 0, 14, 1, blade)
    g.fill(-1, 3, 2, 0, 15, 2, edge)
    g.fill(-1, 15, 0, 0, 16, 1, edge)
    return part


def held_apoc_crowbar():
    part, g = static_part('held_apoc_crowbar', (-1, 0, -5, 16, -2, 5), HELD_VOX)
    red, steel = vox('detail', -0.05), vox('metal', 0.2, mottle=False)
    g.fill(-1, -5, -1, 0, 13, 0, red)
    g.fill(-1, -5, -1, 0, -3, 0, steel)
    g.fill(-1, 13, 0, 0, 16, 2, steel)
    g.fill(-1, 14, 3, 0, 16, 5, steel)
    g.fill(-1, 12, 4, 0, 13, 5, steel)
    return part


def held_apoc_scrap_shield():
    """Forearm-mounted octagonal stop-sign / welded scrap barricade shield (`gripStyle: 'forearm_shield'`)."""
    part = vk.VoxelPart('held_apoc_scrap_shield')
    board_x = 4
    grid = part.add_grid(vk.VoxelGrid(
        -1, board_x + 1, -5, 5, -12, 3,
        voxel_size=SHIELD_VOX, center_x=True, center_y=True, center_z=True,
    ))
    strap = vox('leather', -0.4)
    steel = vox('metal', -0.12)
    sign_red = vox('detail', 0.08)
    rim = vox('trim', 0.42, mottle=False)
    rivet = vox('metal', 0.52, mottle=False)
    # Fist grip bar + open forearm strap matching held_heater_shield contract
    grid.fill(0, -2, 0, 0, 2, 0, strap)
    grid.fill(1, -2, 0, board_x - 1, -2, 0, strap)
    grid.fill(-1, -2, -8, -1, 3, -8, strap)
    grid.fill(0, -2, -8, board_x - 1, -2, -8, strap)
    grid.fill(0, 3, -8, board_x - 1, 3, -8, strap)
    # Deeply beveled 8-sided octagonal salvaged road sign plate (centered y=0, z=-4.5)
    grid.fill(board_x, -5, -8, board_x, 5, -1, steel)
    grid.fill(board_x, -4, -9, board_x, 4, 0, steel)
    grid.fill(board_x, -3, -10, board_x, 3, 1, steel)
    grid.fill(board_x, -2, -11, board_x, 2, 2, steel)
    # Crisp white octagonal road-sign border inset inside the steel backing
    grid.fill(board_x, -4, -8, board_x, 4, -1, rim)
    grid.fill(board_x, -3, -9, board_x, 3, 0, rim)
    grid.fill(board_x, -2, -10, board_x, 2, 1, rim)
    # Crimson stop-sign face
    grid.fill(board_x, -3, -7, board_x, 3, -2, sign_red)
    grid.fill(board_x, -2, -8, board_x, 2, -1, sign_red)
    grid.fill(board_x, -1, -9, board_x, 1, 0, sign_red)
    # Bold HORIZONTAL white DO NOT ENTER / STOP bar spanning across z
    grid.fill(board_x, -1, -8, board_x, 0, -1, rim)
    for y, z in ((-3, -9), (3, -9), (-3, 0), (3, 0)):
        grid.set(board_x + 1, y, z, rivet)
    return part


def held_apoc_flashlight():
    part, g = static_part('held_apoc_flashlight', (-1, 0, -2, 2, -5, 6), HELD_VOX)
    body, bezel, lens = vox('secondary', -0.25), vox('metal', 0.15), vox('accent', 0.45, mottle=False, emissive=True)
    g.fill(-1, -1, -5, 0, 1, 3, body)
    g.fill(-1, -2, 4, 0, 2, 5, bezel)
    g.fill(-1, -1, 6, 0, 1, 6, lens)
    g.set(-1, 2, 1, vox('detail', 0.15, mottle=False))
    return part


def held_apoc_medkit():
    part, g = static_part('held_apoc_medkit', (-3, 0, -9, 1, -5, 5), HELD_VOX)
    shell, cross, dark, latch = vox('trim', 0.35), vox('detail', 0.15, mottle=False), vox('secondary', -0.3), vox('metal', 0.25, mottle=False)
    g.fill(-1, -1, -2, 0, 1, 2, dark)                # Top carry handle stays in [-1..0] for clean grip
    g.clear(-1, -1, -1, 0, 0, 1)
    g.fill(-3, -9, -5, 0, -2, 5, shell)              # Volumetric 4-voxel-thick trauma case body on palm side
    g.fill(-3, -2, -5, 0, -2, 5, dark)               # Top lid seam
    for z in (-3, 3):
        g.fill(-3, -3, z, 0, -2, z, latch)           # Steel latches
    for face_x in (-3, 0):                           # Bold red cross on both broad faces
        g.fill(face_x, -7, -1, face_x, -4, 1, cross)
        g.fill(face_x, -6, -2, face_x, -5, 2, cross)
    return part


def held_apoc_molotov():
    part, g = static_part('held_apoc_molotov', (-1, 0, -5, 7, -2, 2), HELD_VOX)
    glass, fuel, rag, flame = vox('visor', -0.15), vox('primary', 0.15), vox('trim', 0.2), vox('accent', 0.45, mottle=False, emissive=True)
    g.fill(-1, -5, -2, 0, 0, 2, glass)
    g.fill(-1, -4, -1, 0, -1, 1, fuel)
    g.fill(-1, 1, -1, 0, 3, 1, glass)
    g.fill(-1, 4, -1, 0, 5, 0, rag)
    g.fill(-1, 5, -1, 0, 7, 1, flame)
    return part


def held_apoc_jerrycan():
    part, g = static_part('held_apoc_jerrycan', (-3, 0, -11, 1, -5, 5), HELD_VOX)
    red, stamp, cap, seam = (
        vox('detail', 0.08),
        vox('secondary', -0.35, mottle=False),
        vox('metal', 0.38, mottle=False),
        vox('detail', -0.25),
    )
    g.fill(-1, -1, -3, 0, 1, 2, red)                 # Top handle bar stays in [-1..0] for clean grip
    g.clear(-1, -1, -2, 0, 0, 1)
    g.fill(-3, -11, -5, 0, -2, 5, red)               # Volumetric 4-voxel-thick steel fuel can on palm side
    g.fill(-3, -2, -5, 0, -2, 5, seam)               # Top welded shoulder seam
    for face_x in (-3, 0):                           # Bold high-contrast 7-voxel stamped X on both broad faces
        for step in range(7):
            g.set(face_x, -10 + step, -3 + step, stamp)
            g.set(face_x, -10 + step, 3 - step, stamp)
    g.fill(-1, -1, 3, 0, 1, 4, cap)                  # Bright metallic pour spout
    return part


# --------------------------------------------------------------------------
# Grounded diorama world props for Context Stage (5.0 cm PROP_VOX)
# --------------------------------------------------------------------------

def prop_apoc_barricade():
    """Jersey barrier topped with sandbags and welded razor-wire posts."""
    part, g = static_part('prop_apoc_barricade', (-12, 12, 0, 20, -6, 6), PROP_VOX, center_x=True)
    conc, conc_dark = vox('skin', -0.1), vox('skin', -0.35)
    bag, bag_dark = vox('trim', -0.15), vox('trim', -0.35)
    stripe, steel = vox('accent', 0.15, mottle=False), vox('metal', 0.05)
    g.fill(-12, 0, -5, 12, 2, 5, conc_dark)
    g.fill(-12, 3, -4, 12, 9, 4, conc)
    g.fill(-12, 10, -3, 12, 13, 3, conc)
    for x in (-9, -3, 3, 9):
        g.fill(x, 6, 4, x + 2, 8, 4, stripe)
    # Sandbag row along top
    for x in (-9, -3, 3, 9):
        g.fill(x - 2, 14, -3, x + 2, 16, 3, bag)
        g.fill(x - 2, 14, -3, x + 2, 14, 3, bag_dark)
    # Barbed-wire angle posts
    for x in (-10, 10):
        g.fill(x, 14, -1, x + 1, 20, 0, steel)
    g.fill(-10, 19, -1, 11, 19, 0, steel)
    return part


def prop_apoc_burn_barrel():
    """Dented steel burn drum with recessed glowing ember clusters inside a dark scorched rim."""
    part, g = static_part('prop_apoc_burn_barrel', (-6, 6, 0, 18, -6, 6), PROP_VOX, center_x=True)
    rust, dark, ember, glow = vox('primary', -0.15), vox('secondary', -0.35), vox('detail', 0.15), vox('accent', 0.45, mottle=False, emissive=True)
    g.fill(-5, 0, -5, 5, 16, 5, rust)
    for y in (0, 6, 12, 16):
        g.fill(-6, y, -5, 6, y, 5, dark)
        g.fill(-5, y, -6, 5, y, 6, dark)
    # Hollow recessed fire pit inside the dark top steel rim
    g.clear(-4, 13, -4, 4, 16, 4)
    g.fill(-3, 13, -3, 3, 14, 3, dark)               # Charred wood bed
    g.fill(-3, 14, -2, 3, 15, 2, ember)              # Red glowing coals
    # Two unequal low ember/flame tongues recessed inside the dark rim (no floating yellow cube)
    g.fill(-2, 15, -2, 0, 17, 0, glow)
    g.fill(1, 15, 0, 2, 16, 2, glow)
    g.set(-1, 18, -1, glow)
    return part


def prop_apoc_supply_stash():
    """Quarantine relief pallet stacked with medical cases, ammo box, and fuel cans."""
    part, g = static_part('prop_apoc_supply_stash', (-10, 10, 0, 16, -8, 8), PROP_VOX, center_x=True)
    wood, wood_dark = vox('leather', 0.05), vox('leather', -0.25)
    case, cross, green, red = vox('trim', 0.25), vox('detail', 0.15, mottle=False), vox('primary', -0.05), vox('detail', -0.05)
    g.fill(-10, 0, -8, 10, 2, 8, wood_dark)
    g.fill(-10, 2, -8, 10, 2, 8, wood)
    # Medical crate
    g.fill(-9, 3, -6, 0, 11, 3, case)
    g.fill(-6, 6, 3, -3, 8, 3, cross)
    g.fill(-5, 5, 3, -4, 9, 3, cross)
    # Military ammo chest
    g.fill(2, 3, -6, 9, 9, 2, green)
    g.fill(2, 8, -6, 9, 9, 2, vox('metal', -0.1))
    # Stacked jerrycans
    g.fill(-4, 12, -5, 2, 16, 1, red)
    g.fill(4, 10, -4, 8, 15, 0, red)
    return part


def prop_apoc_field_generator():
    """Portable diesel emergency generator in steel roll cage with lit gauge panel."""
    part, g = static_part('prop_apoc_field_generator', (-9, 9, 0, 15, -6, 6), PROP_VOX, center_x=True)
    frame, body, dark = vox('metal', -0.1), vox('accent', -0.1), vox('secondary', -0.35)
    glow = vox('visor', 0.35, mottle=False, emissive=True)
    g.fill(-9, 0, -6, 9, 1, 6, dark)
    g.fill(-7, 2, -4, 6, 11, 4, body)
    g.fill(-6, 11, -3, 5, 13, 3, dark)               # Top fuel tank
    g.fill(6, 3, -3, 8, 10, 3, dark)                 # Control panel
    g.fill(8, 7, -2, 8, 9, 1, glow)                  # Lit gauge
    # Steel roll-cage corners
    for x in (-9, 8):
        for z in (-6, 5):
            g.fill(x, 1, z, x + 1, 15, z + 1, frame)
    g.fill(-9, 14, -6, 9, 15, -5, frame)
    g.fill(-9, 14, 5, 9, 15, 6, frame)
    return part


# --------------------------------------------------------------------------
# Pack catalog & 14 presets
# --------------------------------------------------------------------------

PARTS = (
    (head_apoc_survivor_bandaged, 'head', 'Bandaged Survivor', False, False),
    (head_apoc_raider_goggles, 'head', 'War-Paint Raider', False, False),
    (head_apoc_infected_shambler, 'head', 'Infected Shambler', False, False),
    (head_apoc_infected_feral, 'head', 'Feral Infected', False, False),
    (headwear_apoc_gas_mask, 'headwear', 'Respirator Gas Mask', True, False),
    (headwear_apoc_hazmat_hood, 'headwear', 'Biohazard Hood', True, False),
    (headwear_apoc_riot_helmet, 'headwear', 'Riot Helmet', True, False),
    (headwear_apoc_riot_helmet_broken, 'headwear', 'Breached Riot Helmet', True, False),
    (headwear_apoc_raider_helm, 'headwear', 'Welded Raider Helm', True, False),
    (headwear_apoc_scavenger_hood, 'headwear', 'Scavenger Dust Hood', True, False),
    (headwear_apoc_boonie_hat, 'headwear', 'Patrol Boonie Hat', True, False),
    (torso_apoc_scavenger_coat, 'torso', 'Scavenger Field Coat', False, False),
    (torso_apoc_medic_jacket, 'torso', 'Quarantine Medic Parka', False, False),
    (torso_apoc_hazmat_suit, 'torso', 'Biohazard Containment Suit', False, False),
    (torso_apoc_raider_armor, 'torso', 'Scrap Raider Armor', False, False),
    (torso_apoc_tactical_vest, 'torso', 'Tactical Plate Carrier', False, False),
    (torso_apoc_militia_poncho, 'torso', 'Militia Rain Poncho', False, False),
    (torso_apoc_infected_rags, 'torso', 'Tattered Infected Jacket', False, False),
    (torso_apoc_infected_riot, 'torso', 'Shattered Riot Vest', False, False),
    (legs_apoc_cargo_boots, 'legs', 'Survivor Cargo & Boots', False, True),
    (legs_apoc_hazmat_boots, 'legs', 'Hazmat Trousers & Boots', False, True),
    (legs_apoc_raider_greaves, 'legs', 'Scrap Raider Greaves', False, True),
    (legs_apoc_tactical_pants, 'legs', 'Tactical Knee-Pad Pants', False, True),
    (legs_apoc_tattered_jeans, 'legs', 'Tattered Jeans & Sneakers', False, True),
    (legs_apoc_infected_trousers, 'legs', 'Grimy Infected Trousers', False, True),
    (back_apoc_survival_pack, 'back', 'Survival Rucksack', False, False),
    (back_apoc_oxygen_tank, 'back', 'Twin Oxygen Cylinders', False, False),
    (back_apoc_radio_pack, 'back', 'Evacuation Radio Pack', False, False),
    (back_apoc_scrap_quiver, 'back', 'Scavenger Fuel Frame', False, False),
)

HELD = (
    (held_apoc_pump_shotgun, 'Pump Shotgun', 'hand_r', 'handle'),
    (held_apoc_assault_rifle, 'Tactical Carbine', 'hand_r', 'handle'),
    (held_apoc_hunting_rifle, 'Scoped Hunting Rifle', 'hand_r', 'handle'),
    (held_apoc_submachine_gun, 'Scrap SMG', 'hand_r', 'handle'),
    (held_apoc_revolver, 'Survival Revolver', 'hand_r', 'handle'),
    (held_apoc_fire_axe, 'Fire Axe', 'hand_r', 'handle'),
    (held_apoc_spiked_bat, 'Spiked Salvager Bat', 'hand_r', 'handle'),
    (held_apoc_machete, 'Survival Machete', 'hand_r', 'handle'),
    (held_apoc_crowbar, 'Steel Crowbar', 'hand_r', 'handle'),
    (held_apoc_scrap_shield, 'Stop-Sign Scrap Shield', 'hand_l', 'forearm_shield'),
    (held_apoc_flashlight, 'Tactical Flashlight', 'hand_l', 'handle'),
    (held_apoc_medkit, 'Quarantine Trauma Kit', 'hand_l', 'handle'),
    (held_apoc_molotov, 'Molotov Cocktail', 'hand_l', 'handle'),
    (held_apoc_jerrycan, 'Steel Fuel Can', 'hand_l', 'handle'),
)

PROPS = (
    (prop_apoc_barricade, 'Quarantine Barricade'),
    (prop_apoc_burn_barrel, 'Burn Barrel'),
    (prop_apoc_supply_stash, 'Relief Supply Pallet'),
    (prop_apoc_field_generator, 'Field Diesel Generator'),
)


def make_preset(pid, label, clip, body, head, hair, torso, legs, headwear, back,
                held_right, held_left, palette, proportions=None):
    return core.preset(
        pid, PACK, label, clip, palette,
        body=body, head=head, hair=hair, torso=torso, legs=legs,
        headwear=headwear, back=back, held_right=held_right, held_left=held_left,
        proportions=proportions,
    )


PRESETS = [
    make_preset(
        'apoc_scavenger', 'Urban Scavenger', 'Idle_Loop',
        'body_athletic', 'head_apoc_survivor_bandaged', 'hair_cropped_fade',
        'torso_apoc_scavenger_coat', 'legs_apoc_cargo_boots', 'headwear_apoc_scavenger_hood', 'back_apoc_survival_pack',
        'held_apoc_pump_shotgun', None,
        {'skin': '#dda078', 'hair': '#3c2b21', 'primary': '#6d5e4c', 'secondary': '#4b5257',
         'accent': '#d9a441', 'metal': '#8d9699', 'trim': '#d4cab4', 'leather': '#664834',
         'visor': '#5db3bf', 'detail': '#a84438'},
    ),
    make_preset(
        'apoc_medic', 'Quarantine Medic', 'Idle_Loop',
        'body_athletic', 'head_keen_scout', 'hair_bob_cut',
        'torso_apoc_medic_jacket', 'legs_apoc_cargo_boots', 'headwear_apoc_gas_mask', 'back_apoc_survival_pack',
        None, 'held_apoc_medkit',
        {'skin': '#c78862', 'hair': '#2e241d', 'primary': '#6e8474', 'secondary': '#465456',
         'accent': '#e0b048', 'metal': '#98a3a8', 'trim': '#e6dfd0', 'leather': '#5d4332',
         'visor': '#68c2cc', 'detail': '#c63b32'},
    ),
    make_preset(
        'apoc_hazmat', 'Biohazard Tech', 'Walk_Loop',
        'body_athletic', 'head_rugged_hero', 'hair_buzz_crew',
        'torso_apoc_hazmat_suit', 'legs_apoc_hazmat_boots', 'headwear_apoc_hazmat_hood', 'back_apoc_oxygen_tank',
        None, 'held_apoc_flashlight',
        {'skin': '#e2a680', 'hair': '#352820', 'primary': '#58646a', 'secondary': '#424a4f',
         'accent': '#d8a832', 'metal': '#9ca6ad', 'trim': '#ddd7c5', 'leather': '#564030',
         'visor': '#56c6df', 'detail': '#b83c30'},
    ),
    make_preset(
        'apoc_raider_bruiser', 'Wasteland Raider', 'Walk_Loop',
        'body_heavy', 'head_apoc_raider_goggles', 'hair_buzz_crew',
        'torso_apoc_raider_armor', 'legs_apoc_raider_greaves', 'headwear_apoc_raider_helm', 'back_apoc_scrap_quiver',
        'held_apoc_spiked_bat', 'held_apoc_scrap_shield',
        {'skin': '#d4956e', 'hair': '#2d2420', 'primary': '#94543c', 'secondary': '#4c4a46',
         'accent': '#e28836', 'metal': '#8d9499', 'trim': '#cfc2aa', 'leather': '#5e402e',
         'visor': '#e88b3a', 'detail': '#b2382e'},
        proportions={'height': 1.03, 'torsoBulk': 1.12, 'shoulderWidth': 1.52, 'limbThickness': 1.12},
    ),
    make_preset(
        'apoc_raider_gunner', 'Scrap Gunner', 'Walk_Loop',
        'body_slim', 'head_apoc_raider_goggles', 'hair_short_quiff',
        'torso_apoc_raider_armor', 'legs_apoc_tattered_jeans', None, 'back_apoc_scrap_quiver',
        'held_apoc_submachine_gun', None,
        {'skin': '#a46542', 'hair': '#7f3524', 'primary': '#8a5940', 'secondary': '#4a5562',
         'accent': '#d49a38', 'metal': '#929aa1', 'trim': '#d4c9b2', 'leather': '#614230',
         'visor': '#58c0cc', 'detail': '#be3d32'},
        proportions={'height': 0.96, 'build': -0.4},
    ),
    make_preset(
        'apoc_riot_survivor', 'Riot Trooper', 'Idle_Shield_Loop',
        'body_athletic', 'head_scarred_veteran', 'hair_buzz_crew',
        'torso_apoc_tactical_vest', 'legs_apoc_tactical_pants', 'headwear_apoc_riot_helmet', None,
        'held_apoc_revolver', 'held_apoc_scrap_shield',
        {'skin': '#e0a57e', 'hair': '#2c2824', 'primary': '#4d606c', 'secondary': '#424c54',
         'accent': '#d9a83c', 'metal': '#939da6', 'trim': '#d8dce0', 'leather': '#503d30',
         'visor': '#52b8d6', 'detail': '#b43c32'},
    ),
    make_preset(
        'apoc_militia_sniper', 'Outpost Sniper', 'Idle_Loop',
        'body_slim', 'head_apoc_survivor_bandaged', 'hair_cropped_fade',
        'torso_apoc_militia_poncho', 'legs_apoc_cargo_boots', 'headwear_apoc_boonie_hat', 'back_apoc_radio_pack',
        'held_apoc_hunting_rifle', None,
        {'skin': '#c68a62', 'hair': '#3a2b20', 'primary': '#5c6e4e', 'secondary': '#4e4b40',
         'accent': '#c99f42', 'metal': '#869092', 'trim': '#c8be9e', 'leather': '#5f4634',
         'visor': '#60a8b2', 'detail': '#9e4434'},
        proportions={'height': 0.99, 'build': -0.3},
    ),
    make_preset(
        'apoc_breacher', 'Firehouse Breacher', 'Sword_Idle',
        'body_heavy', 'head_bearded_craftsman', 'hair_buzz_crew',
        'torso_apoc_scavenger_coat', 'legs_apoc_tactical_pants', 'headwear_apoc_gas_mask', 'back_apoc_survival_pack',
        'held_apoc_fire_axe', None,
        {'skin': '#dca07a', 'hair': '#4a3022', 'primary': '#7c4e3e', 'secondary': '#484d52',
         'accent': '#e0a838', 'metal': '#98a1a8', 'trim': '#dcd4c0', 'leather': '#614230',
         'visor': '#62bcc8', 'detail': '#c83b32'},
        proportions={'height': 1.02, 'torsoBulk': 1.1, 'limbThickness': 1.08},
    ),
    make_preset(
        'apoc_commando', 'Evacuation Soldier', 'Ranged_2H_Aiming',
        'body_athletic', 'head_rugged_hero', 'hair_cropped_fade',
        'torso_apoc_tactical_vest', 'legs_apoc_tactical_pants', 'headwear_apoc_riot_helmet', 'back_apoc_radio_pack',
        'held_apoc_assault_rifle', None,
        {'skin': '#9c603e', 'hair': '#262322', 'primary': '#5b6852', 'secondary': '#485046',
         'accent': '#d4a442', 'metal': '#8c9699', 'trim': '#d0c8b2', 'leather': '#574232',
         'visor': '#52c2d6', 'detail': '#b04036'},
    ),
    make_preset(
        'apoc_drifter', 'Road Drifter', 'Idle_Loop',
        'body_athletic', 'head_apoc_survivor_bandaged', 'hair_slick_back',
        'torso_apoc_militia_poncho', 'legs_apoc_tattered_jeans', 'headwear_apoc_scavenger_hood', 'back_apoc_survival_pack',
        'held_apoc_machete', 'held_apoc_molotov',
        {'skin': '#e6ad86', 'hair': '#4c3525', 'primary': '#785a46', 'secondary': '#4a5460',
         'accent': '#e69438', 'metal': '#96a0a6', 'trim': '#d9ceb6', 'leather': '#664834',
         'visor': '#70b4bc', 'detail': '#bc4232'},
    ),
    make_preset(
        'apoc_evacuee', 'Safehouse Survivor', 'Idle_Loop',
        'body_slim', 'head_core_runner', 'hair_wavy_blonde',
        'torso_apoc_scavenger_coat', 'legs_apoc_tattered_jeans', None, 'back_apoc_survival_pack',
        'held_apoc_crowbar', 'held_apoc_jerrycan',
        {'skin': '#ecc09e', 'hair': '#b88c48', 'primary': '#586d78', 'secondary': '#4d5c6e',
         'accent': '#d9a441', 'metal': '#949ea6', 'trim': '#e0d8c6', 'leather': '#634634',
         'visor': '#60b8c8', 'detail': '#be3d32'},
    ),
    make_preset(
        'apoc_shambler', 'Infected Shambler', 'Zombie_Idle_Loop',
        'body_athletic', 'head_apoc_infected_shambler', 'hair_cropped_fade',
        'torso_apoc_infected_rags', 'legs_apoc_infected_trousers', None, None,
        None, None,
        {'skin': '#869a72', 'hair': '#444236', 'primary': '#6e6c54', 'secondary': '#4c5448',
         'accent': '#a89c52', 'metal': '#7c8482', 'trim': '#bdb89e', 'leather': '#544638',
         'visor': '#6b7d64', 'detail': '#7e3a32'},
    ),
    make_preset(
        'apoc_runner', 'Feral Runner', 'Walk_Loop',
        'body_slim', 'head_apoc_infected_feral', 'hair_short_quiff',
        'torso_apoc_infected_rags', 'legs_apoc_infected_trousers', None, None,
        None, None,
        {'skin': '#a4aa82', 'hair': '#3c463e', 'primary': '#9c6242', 'secondary': '#4e4b43',
         'accent': '#e4b84a', 'metal': '#828a88', 'trim': '#c8c2aa', 'leather': '#584434',
         'visor': '#809278', 'detail': '#8f362e'},
        proportions={'height': 0.98, 'build': -0.6, 'limbThickness': 0.9},
    ),
    make_preset(
        'apoc_armored_infected', 'Armored Infected', 'Push_Loop',
        'body_heavy', 'head_apoc_infected_shambler', 'hair_buzz_crew',
        'torso_apoc_infected_riot', 'legs_apoc_tactical_pants', 'headwear_apoc_riot_helmet_broken', None,
        None, None,
        {'skin': '#7a916e', 'hair': '#3e443b', 'primary': '#50594d', 'secondary': '#475049',
         'accent': '#c49844', 'metal': '#7e8886', 'trim': '#b8b4a0', 'leather': '#4c4036',
         'visor': '#5c7a76', 'detail': '#8a342e'},
        proportions={'height': 1.04, 'torsoBulk': 1.1, 'shoulderWidth': 1.45, 'limbThickness': 1.04},
    ),
]


def main():
    args = vk.script_args('Build the Cubix post-apocalypse character pack.', 'core', 'stage', 'meta')
    rig = vk.RigData(args.core, vk.RIG_CONTRACT['joints'])
    core.load_pose(rig, args.meta)
    core_parts = json.loads((Path(args.meta) / 'core.json').read_text(encoding='utf-8'))['parts']
    char_dir = vk.leaf_dir(args.stage, PACK, 'characters')
    world_dir = vk.leaf_dir(args.stage, PACK, 'world')
    char_dir.mkdir(parents=True, exist_ok=True)
    world_dir.mkdir(parents=True, exist_ok=True)

    builder = vk.GlbBuilder()
    builder.add_rig(rig, with_clips=False)
    parts_meta = []
    for builder_fn, slot, label, hides_hair, hides_legs_upper in PARTS:
        mesh = core.skinned_mesh(builder_fn(), rig)
        builder.add_mesh(mesh)
        parts_meta.append(vk.part_entry(
            mesh, PACK, slot, label, PARTS_FILE,
            hides_hair=hides_hair, hides_legs_upper=hides_legs_upper,
        ))
        print(f'  {slot:<8} {mesh.name:<30} {mesh.triangles:>5} triangles')
    builder.write(char_dir / PARTS_FILE)

    held_meta = []
    for builder_fn, label, hand, grip_style in HELD:
        mesh = builder_fn().to_mesh(static=True)
        rel = f'{mesh.name}.glb'
        size = vk.write_static_glb(char_dir / rel, mesh)
        held_meta.append(vk.held_entry(mesh, PACK, label, hand, rel, size, grip_style=grip_style))
        b = mesh.bounds()
        print(f'  held     {mesh.name:<30} {mesh.triangles:>5} triangles  x {b["min"][0]:+.3f}..{b["max"][0]:+.3f}')

    props_meta = []
    for builder_fn, label in PROPS:
        mesh = builder_fn().to_mesh(static=True)
        rel = f'{mesh.name}.glb'
        size = vk.write_static_glb(world_dir / rel, mesh)
        props_meta.append(vk.prop_entry(mesh, PACK, label, rel, size))
        print(f'  prop     {mesh.name:<30} {mesh.triangles:>5} triangles  size {mesh.bounds()["size"]}')

    core.check_preset_budgets(PRESETS, [*core_parts, *parts_meta], held_meta)
    catalog = vk.pack_catalog(PACK, parts=parts_meta, held=held_meta, props=props_meta, presets=PRESETS)
    path = core.write_catalog(args.meta, catalog)
    print(f'[build_apocalypse] Wrote {PARTS_FILE} ({len(parts_meta)} parts), {len(held_meta)} held items, '
          f'{len(props_meta)} world props, {len(PRESETS)} presets -> {path}.')


if __name__ == '__main__':
    main()
