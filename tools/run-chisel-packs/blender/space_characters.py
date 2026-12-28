"""Space & Alien character parts, held items, and named UAL1 presets for `run-chisel-space`.

Covers both Soft Space (chunky cute toy-proportioned astronauts and aliens) and Alien Minions
on the shared 53-joint Quaternius UAL1 rig.
Slot triangle budgets: torso <= 516 | legs <= 420 | headwear <= 220 (hides_hair=True) | back <= 180 | held <= 400.
"""

import math
from mathutils import Matrix
import polykit as pk
from polykit import X, Y, Z, V
from softkit import aim, decal
from medieval_characters import (
    _torso_stack,
    _arm_stack,
    _leg_stack,
    _pelvis_shell,
    _belt,
    _front_strip,
    _torso_plate,
    _gloved_hand,
    _asym_pauldron,
    _hat_hair,
    CLOTH,
    SKIN_NECK,
    SKIN_BACK,
    ENVELOPE,
    BROW,
)


# --------------------------------------------------------------------------
# Torsos
# --------------------------------------------------------------------------

def torso_space_astro_suit(part, body):
    """Puffy quilted EVA spacesuit with chest life-support control pack, collar ring & chunky mittens."""
    part.covers = ['chest', 'upperarm', 'forearm', 'hand', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.022, {'y': 1.072, 'hem': 0.014}),
        ('belt', 0.024),
        ('waist', 0.022),
        ('ribs', 0.028, {'front': 0.012}),
        ('chest', 0.032, {'front': 0.014}),
        ('shoulder', 0.028, {'widen': 0.008}),
        ('neck_base', 0.024),
        ('neck_base', 0.034, {'y': neck + 0.044, 'widen': 0.018, 'front': 0.016, 'back': 0.016, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'primary', 'primary', 'primary', 'primary', 'accent', 'metal'],
        band_ao=[-0.06, 0.02, 0.05, 0.06, 0.04, 0.08, 0.12])
    # Chest mission control telemetry box + glowing status screen
    _torso_plate(part, body, 1.385, 2, 0.054, 0.145, 0.110, 0.028, 'metal', shrink=0.86, ao=0.06)
    _torso_plate(part, body, 1.392, 2, 0.083, 0.086, 0.046, 0.008, 'eye', shrink=0.88, ao=0.18)
    _belt(part, body, 1.150, 0.024, 0.050, 'accent', bulge=0.012, ao=0.06)
    _torso_plate(part, body, 1.150, 2, 0.046, 0.064, 0.046, 0.014, 'metal', ao=0.08)
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.016), (1.0, 0.028), (2.0, 0.024), (3.0, 0.018), (4.0, 0.022),
                                (5.4, 0.024), (6.0, 0.018)], 'primary', armhole=armhole, cap_end=True,
                   band_regions=['accent', 'primary', 'secondary', 'primary', 'accent', 'metal'],
                   band_ao=[0.08, 0.04, -0.02, 0.04, 0.08, 0.06])
        _gloved_hand(part, body, 'secondary', grow=0.008)


def torso_space_alien_tunic(part, body):
    """Retro cosmic alien jumpsuit with glowing star-core emblem, ribbed belt & flared collar."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.016, {'y': 1.074, 'hem': 0.012}),
        ('belt', 0.016),
        ('waist', 0.015),
        ('ribs', 0.018, {'front': 0.006}),
        ('chest', 0.020, {'front': 0.008}),
        ('shoulder', 0.018),
        ('neck_base', 0.014),
        ('neck_base', 0.030, {'y': neck + 0.056, 'widen': 0.022, 'front': 0.012, 'back': 0.022, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'primary', 'primary', 'primary', 'accent', 'accent', 'eye'],
        band_ao=[-0.04, 0.02, 0.04, 0.06, 0.08, 0.10, 0.16])
    _torso_plate(part, body, 1.395, 2, 0.045, 0.084, 0.084, 0.016, 'eye', shrink=0.58, ao=0.18)
    _belt(part, body, 1.150, 0.018, 0.042, 'accent', bulge=0.010, ao=0.06)
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.010), (1.0, 0.018), (2.0, 0.014), (3.0, 0.012), (4.0, 0.014),
                                (5.4, 0.016), (6.0, 0.012), (6.0, 0.000, 0.654)], 'primary', armhole=armhole,
                   band_regions=['accent', 'primary', 'primary', 'secondary', 'secondary', 'eye', 'secondary'],
                   band_ao=[0.08, 0.02, 0.0, -0.02, 0.0, 0.16, -0.20])


def torso_space_minion_shell(part, body):
    """Alien grunt armored bio-carapace with chunky shoulder pods and glowing energy core."""
    part.covers = ['chest', 'upperarm', 'forearm', 'hand', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.020, {'y': 1.074, 'hem': 0.012}),
        ('belt', 0.020),
        ('waist', 0.018),
        ('ribs', 0.024, {'front': 0.014}),
        ('chest', 0.028, {'front': 0.018}),
        ('shoulder', 0.024),
        ('neck_base', 0.018),
        ('neck_base', 0.028, {'y': neck + 0.048, 'widen': 0.020, 'back': 0.024, 'skin': SKIN_NECK}),
    ], 'secondary', sleeves=True,
        band_regions=['secondary', 'primary', 'primary', 'primary', 'metal', 'accent', 'metal'],
        band_ao=[-0.06, 0.02, 0.05, 0.06, 0.08, 0.12, 0.08])
    _torso_plate(part, body, 1.390, 2, 0.064, 0.096, 0.092, 0.024, 'eye', shrink=0.55, ao=0.22)
    _belt(part, body, 1.150, 0.022, 0.046, 'metal', bulge=0.010, ao=0.04)
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.012), (2.0, 0.018), (3.0, 0.013), (4.0, 0.016), (5.5, 0.020), (6.0, 0.014)],
                   'primary', armhole=armhole, cap_end=True,
                   band_regions=['metal', 'primary', 'secondary', 'accent', 'metal'],
                   band_ao=[0.06, 0.02, -0.02, 0.10, 0.06])
        _asym_pauldron(part, body, 'primary', 'eye', outer=0.040, under=0.010, front=0.038, back=0.038)
        _gloved_hand(part, body, 'secondary', grow=0.005)


def torso_space_pilot_jacket(part, body):
    """Retro star-commander padded flight jacket with standing collar, mission patch, & stripes."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.018, {'y': 1.072, 'hem': 0.012}),
        ('belt', 0.020),
        ('waist', 0.018),
        ('ribs', 0.022, {'front': 0.010}),
        ('chest', 0.026, {'front': 0.012}),
        ('shoulder', 0.024),
        ('neck_base', 0.016),
        ('neck_base', 0.028, {'y': neck + 0.058, 'widen': 0.020, 'front': 0.012, 'back': 0.022, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'primary', 'primary', 'primary', 'accent', 'accent', 'primary'],
        band_ao=[-0.06, 0.02, 0.04, 0.06, 0.08, 0.08, 0.06])
    _front_strip(part, body, [(1.14, 0.036, 0.040), (1.30, 0.038, 0.044), (1.47, 0.040, 0.046)], 'secondary', ao=0.02)
    _torso_plate(part, body, 1.415, 1, 0.054, 0.052, 0.046, 0.010, 'accent', shrink=0.78, ao=0.12)
    _belt(part, body, 1.150, 0.020, 0.046, 'secondary', bulge=0.010, ao=-0.04)
    _torso_plate(part, body, 1.150, 2, 0.040, 0.056, 0.042, 0.012, 'eye', ao=0.14)
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.014), (1.0, 0.022), (2.0, 0.020), (3.0, 0.014), (4.0, 0.016),
                                (5.4, 0.018), (6.0, 0.014), (6.0, 0.000, 0.654)], 'primary', armhole=armhole,
                   band_regions=['accent', 'primary', 'primary', 'secondary', 'secondary', 'accent', 'secondary'],
                   band_ao=[0.08, 0.04, 0.0, -0.02, 0.0, 0.08, -0.20])


# --------------------------------------------------------------------------
# Legs
# --------------------------------------------------------------------------

def legs_space_astro_boots(part, body):
    """Puffy toy spacesuit trousers with oversized cushioned lunar moon-boots."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'primary', grow=0.014, ao=-0.02)
    with part.mirrored():
        _leg_stack(part, body, [(0, 0.012), (1, 0.015), (2, 0.015), (3.2, 0.022), (4.2, 0.022),
                                (5.0, 0.017), (6.0, 0.014), (7.0, 0.011)], 'primary',
                   band_regions=['primary', 'primary', 'accent', 'secondary', 'secondary', 'metal', 'secondary'],
                   band_ao=[0.02, 0.04, 0.08, 0.02, 0.0, 0.06, -0.04])
        pk.build_foot(part, body, 'secondary', grow=0.012, sole=0.015, sole_region='accent', top=1.04, ao=0.02)


def legs_space_alien_greaves(part, body):
    """Sleek segmented cosmic leggings with glowing neon sole rims."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', grow=0.010, ao=-0.04)
    with part.mirrored():
        _leg_stack(part, body, [(0, 0.010), (1, 0.012), (2, 0.012), (3.3, 0.018), (4.5, 0.018),
                                (5.0, 0.016), (6.0, 0.014), (7.0, 0.011)], 'secondary',
                   band_regions=['secondary', 'primary', 'accent', 'primary', 'metal', 'metal', 'eye'],
                   band_ao=[-0.02, 0.02, 0.08, 0.04, 0.04, 0.04, 0.16])
        pk.build_foot(part, body, 'metal', grow=0.012, sole=0.015, sole_region='eye', top=1.04, ao=0.04)


# --------------------------------------------------------------------------
# Headwear (hides_hair=True)
# --------------------------------------------------------------------------

def _head_scale(shape):
    ring = pk.head_ring(shape, BROW, 0.0)
    rx = max(abs(p.x) for p in ring)
    rz = max(abs(p.z - pk.HEAD_Z) for p in ring)
    return rx / 0.110, rz / 0.122


def headwear_space_bubble_helm(part, shape=ENVELOPE):
    """Chunky retro toy bubble astronaut helmet with glossy tinted face dome & collar ring."""
    part.skin = pk.SKIN_HEAD
    sx, sz = _head_scale(shape)
    s = max(sx, sz)
    cy = 1.848
    cz = pk.HEAD_Z + 0.008 * sz
    profile = [
        (0.118 * s, cy - 0.132),
        (0.168 * s, cy - 0.072),
        (0.184 * s, cy + 0.012),
        (0.162 * s, cy + 0.098),
        (0.088 * s, cy + 0.164),
    ]
    part.lathe(profile, 8, 'primary', center=(0.0, 0.0, cz), cap_start=True, cap_end=True,
               band_regions=['metal', 'primary', 'primary', 'accent'],
               band_ao=[0.06, 0.08, 0.10, 0.08])
    # Round glass face dome that bulges out of the front side.
    with part.placed(aim(V(0.0, cy + 0.010, cz + 0.158 * s), Z)):
        part.lathe([(0.112 * s, 0.0), (0.094 * s, 0.034), (0.050 * s, 0.050)], 6, 'eye', cap_end=True, band_ao=[0.16, 0.24])
    with part.mirrored():
        part.box(V(0.186 * s, cy, cz), (0.044, 0.084, 0.084), 'accent', ao=0.10)
    part.tube([V(0.14 * s, cy + 0.11, cz), V(0.17 * s, cy + 0.21, cz)], [0.010, 0.008], 4, 'metal', up=Z)
    part.box(V(0.17 * s, cy + 0.225, cz), (0.032, 0.032, 0.032), 'accent', ao=0.14)


def headwear_space_alien_antennae(part, shape=ENVELOPE):
    """Cute round vinyl-toy alien dome head with twin bobble antennae and oversized glossy eyes."""
    part.skin = pk.SKIN_HEAD
    sx, sz = _head_scale(shape)
    s = max(sx, sz)
    cy = 1.850
    cz = pk.HEAD_Z + 0.004 * sz
    profile = [
        (0.105 * s, cy - 0.124),
        (0.156 * s, cy - 0.056),
        (0.164 * s, cy + 0.034),
        (0.114 * s, cy + 0.138),
    ]
    part.lathe(profile, 8, 'skin', center=(0.0, 0.0, cz), cap_start=True, cap_end=True, ao=0.08)
    with part.mirrored():
        part.plate(V(0.066 * s, cy + 0.004, cz + 0.152 * s), V(0.28, 0.0, 0.96), Y, 0.072, 0.082, 0.016, 'eye', shrink=0.68, ao=0.22)
        part.tube([V(0.064 * s, cy + 0.125, cz), V(0.108 * s, cy + 0.225, cz + 0.020)], [0.013, 0.010], 4, 'skin', up=Z)
        part.box(V(0.116 * s, cy + 0.242, cz + 0.024), (0.044, 0.044, 0.044), 'accent', ao=0.16)
    part.plate(V(0.0, cy - 0.056, cz + 0.150 * s), Z, Y, 0.066, 0.016, 0.008, 'secondary', shrink=0.85, ao=-0.20)


def headwear_space_minion_visor(part, shape=ENVELOPE):
    """Alien grunt dome helmet with giant glowing cyclops scanner lens and side ear vents."""
    part.skin = pk.SKIN_HEAD
    sx, sz = _head_scale(shape)
    s = max(sx, sz)
    cy = 1.848
    cz = pk.HEAD_Z + 0.004 * sz
    profile = [
        (0.116 * s, cy - 0.126),
        (0.154 * s, cy - 0.062),
        (0.160 * s, cy + 0.024),
        (0.136 * s, cy + 0.108),
        (0.076 * s, cy + 0.152),
    ]
    part.lathe(profile, 8, 'primary', center=(0.0, 0.0, cz), cap_start=True, cap_end=True,
               band_regions=['metal', 'primary', 'primary', 'accent'], ao=0.04)
    part.plate(V(0.0, cy + 0.018, cz + 0.158 * s), Z, Y, 0.124 * s, 0.094, 0.028, 'metal', shrink=0.72, ao=0.08)
    part.plate(V(0.0, cy + 0.018, cz + 0.184 * s), Z, Y, 0.082 * s, 0.062, 0.012, 'eye', shrink=0.76, ao=0.26)
    part.box(V(0.0, cy + 0.164, cz), (0.032, 0.038, 0.160 * s), 'accent', taper=0.70, ao=0.12)


def headwear_space_star_crown(part, shape=ENVELOPE):
    """Retro star commander helmet cap with sweeping tinted visor band."""
    part.skin = pk.SKIN_HEAD
    _hat_hair(part, shape, temple=-0.020, side=-0.030, back=-0.120)
    rim = BROW + 0.004
    pk.head_shell(part, 'primary', 0.026, front=rim, temple=rim, side=rim - 0.012, back=rim - 0.020,
                  top_lift=0.024, shape=shape)
    part.loft([pk.head_ring(shape, rim + 0.004, 0.030), pk.head_ring(shape, rim + 0.048, 0.032)],
              'eye', band_ao=[0.20])
    part.box(V(0.0, pk.HEAD_Y['crown'] + 0.042, pk.HEAD_Z + 0.010), (0.028, 0.030, 0.170), 'accent', taper=0.68, ao=0.12)


# --------------------------------------------------------------------------
# Back Gear
# --------------------------------------------------------------------------

def back_space_jetpack(part, body):
    """Chunky toy-proportioned twin-thruster rocket jetpack with glowing exhaust cones."""
    cz = pk.torso_point(body, 1.38, 0.0, 0.034, 'back').z
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.38, 0.0, 0.0, 'back')):
        part.box(V(0.0, 1.38, cz - 0.046), (0.28, 0.24, 0.10), 'metal', bevel=0.024, ao=0.04)
        for sx in (-0.11, 0.11):
            part.lathe([(0.054, 1.18), (0.074, 1.24), (0.074, 1.52), (0.048, 1.58)], 5, 'primary',
                       center=(sx, 0.0, cz - 0.095), cap_start=True, cap_end=True,
                       band_regions=['metal', 'primary', 'accent'], ao=0.06)
            part.lathe([(0.052, 1.12), (0.036, 1.19)], 5, 'eye', center=(sx, 0.0, cz - 0.095),
                       cap_start=True, ao=0.22)


def back_space_life_pack(part, body):
    """Plump rounded astronaut EVA life-support backpack with gauge & comms whip."""
    cz = pk.torso_point(body, 1.37, 0.0, 0.032, 'back').z
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.37, 0.0, 0.0, 'back')):
        part.box(V(0.0, 1.36, cz - 0.085), (0.32, 0.38, 0.16), 'primary', bevel=0.036, ao=0.06)
        part.plate(V(0.0, 1.44, cz - 0.168), -Z, Y, 0.20, 0.10, 0.014, 'accent', shrink=0.84, ao=0.10)
        part.plate(V(0.0, 1.28, cz - 0.168), -Z, Y, 0.16, 0.08, 0.012, 'eye', shrink=0.84, ao=0.18)
        part.tube([V(0.12, 1.54, cz - 0.075), V(0.14, 1.78, cz - 0.090)], [0.010, 0.007], 4, 'metal', up=Z)
        part.box(V(0.14, 1.795, cz - 0.090), (0.028, 0.028, 0.028), 'accent', bevel=0.006, ao=0.14)


def back_space_alien_pods(part, body):
    """Glowing alien plasma-canister backpack with twin pulsing energy vials."""
    cz = pk.torso_point(body, 1.37, 0.0, 0.032, 'back').z
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.37, 0.0, 0.0, 'back')):
        part.box(V(0.0, 1.36, cz - 0.050), (0.26, 0.30, 0.09), 'secondary', ao=-0.04)
        for sx in (-0.09, 0.09):
            part.lathe([(0.048, 1.18), (0.056, 1.22), (0.056, 1.50), (0.048, 1.54)], 6, 'eye',
                       center=(sx, 0.0, cz - 0.105), cap_start=True, cap_end=True,
                       band_regions=['metal', 'eye', 'metal'], ao=0.18)


# --------------------------------------------------------------------------
# Held Items
# --------------------------------------------------------------------------

def held_space_raygun(part):
    """Chunky retro bubble raygun with concentric emitter rings & glowing bulb tip."""
    # Tilt barrel slightly upward (-22 deg X) and outward (-24 deg Y) to clear short alien shins in all clips.
    xform = (Matrix.Translation(V(-0.014, 0.032, 0.036))
             @ Matrix.Rotation(math.radians(-24), 4, 'Y')
             @ Matrix.Rotation(math.radians(-22), 4, 'X'))
    with part.placed(xform):
        part.tube([V(0, -0.042, -0.006), V(0, 0.072, 0.006)], [0.012, 0.013], 5, 'secondary', up=Z, cap_start=True)
        part.box(V(0, 0.102, 0.048), (0.062, 0.072, 0.145), 'primary', bevel=0.016, ao=0.06)
        with part.placed(Matrix.Translation(V(0, 0.106, 0.120)) @ Matrix.Rotation(math.radians(90), 4, 'X')):
            part.lathe([(0.030, 0.0), (0.042, 0.032), (0.020, 0.054), (0.034, 0.082),
                        (0.015, 0.110)], 6, 'accent',
                       band_regions=['accent', 'metal', 'accent', 'metal'], ao=0.10)
            part.lathe([(0.017, 0.110), (0.028, 0.132), (0.013, 0.152)], 6, 'eye', cap_end=True, ao=0.26)
        part.box(V(0, 0.148, 0.020), (0.028, 0.030, 0.080), 'accent', ao=0.12)


def held_space_plasma_blaster(part):
    """Bulbous alien plasma cannon with glowing energy chamber and forked muzzle."""
    xform = Matrix.Translation(V(-0.016, 0.032, 0.042)) @ Matrix.Rotation(math.radians(-24), 4, 'Y')
    with part.placed(xform):
        part.tube([V(0, -0.042, -0.006), V(0, 0.072, 0.006)], [0.012, 0.013], 6, 'secondary', up=Z, cap_start=True)
        part.box(V(0, 0.112, 0.082), (0.082, 0.090, 0.210), 'primary', bevel=0.018, ao=0.04)
        part.box(V(0, 0.118, 0.096), (0.090, 0.048, 0.100), 'eye', bevel=0.008, ao=0.22)
        for sx in (-0.028, 0.028):
            part.box(V(sx, 0.112, 0.224), (0.022, 0.048, 0.105), 'metal', bevel=0.006, ao=0.08)


def held_space_flag(part):
    """Astronaut lunar mission flag with top crossbar, a waving cloth, and a square mission badge."""
    part.tube([V(0, -0.22, 0), V(0, 0.78, 0)], [0.015, 0.014], 6, 'metal', up=Z, cap_start=True, cap_end=True, ao=0.08)
    part.prism(V(0, 0.78, 0), V(0, 0.815, 0), 0.020, 0.004, 4, 'accent', up=Z, cap_start=False, ao=0.14)
    part.box(V(0, 0.76, 0.17), (0.016, 0.018, 0.34), 'metal', ao=0.08)
    # The cloth waves along +Z. The middle bay is flat, so the badge sits on it.
    bays = [(0.012, 0.000, 0.620, 0.120), (0.110, 0.007, 0.620, 0.120), (0.230, 0.007, 0.620, 0.120),
            (0.330, -0.004, 0.613, 0.112)]
    part.loft([pk.rect_ring(V(x, y, z), Y, X, half, 0.005) for z, x, y, half in bays], 'accent',
              cap_start=True, cap_end=True, band_ao=[0.04, 0.12, 0.06])
    for side in (-1, 1):
        decal(part, (0.007 + side * 0.005, 0.620, 0.170), X * side, Y, 0.104, 0.104, 'primary', ao=0.14, lift=0.0010)
        decal(part, (0.007 + side * 0.005, 0.620, 0.170), X * side, Y + Z, 0.046, 0.046, 'eye', ao=0.22, lift=0.0018)


def held_space_scanner(part):
    """Handheld cosmic bio-scanner with mini radar dish and glowing readout screen."""
    part.tube([V(0, -0.065, 0), V(0, 0.086, 0)], [0.016, 0.018], 6, 'secondary', up=Z, cap_start=True)
    part.box(V(0, 0.144, 0.020), (0.095, 0.115, 0.055), 'primary', bevel=0.014, ao=0.06)
    part.plate(V(0, 0.148, 0.048), Z, Y, 0.068, 0.064, 0.008, 'eye', shrink=0.86, ao=0.22)
    # Two buttons below the screen.
    decal(part, (-0.018, 0.108, 0.0475), Z, Y, 0.016, 0.008, 'accent', ao=0.14, lift=0.0010)
    decal(part, (0.018, 0.108, 0.0475), Z, Y, 0.016, 0.008, 'eye', ao=0.22, lift=0.0010)
    part.lathe([(0.018, 0.200), (0.044, 0.232)], 8, 'accent', center=(0, 0, 0.015), cap_end=True, ao=0.12)


SPACE_PARTS = [
    ('torso', torso_space_astro_suit, 'Chunky Astro Suit', {}),
    ('torso', torso_space_alien_tunic, 'Cosmic Alien Tunic', {}),
    ('torso', torso_space_minion_shell, 'Alien Minion Carapace', {}),
    ('torso', torso_space_pilot_jacket, 'Star Pilot Flight Jacket', {}),
    ('legs', legs_space_astro_boots, 'Puffy Astro Moon-Boots', {}),
    ('legs', legs_space_alien_greaves, 'Alien Hover-Treads', {}),
    ('headwear', headwear_space_bubble_helm, 'Round Bubble Helmet', {'hides_hair': True}),
    ('headwear', headwear_space_alien_antennae, 'Cute Alien Antenna Dome', {'hides_hair': True}),
    ('headwear', headwear_space_minion_visor, 'Alien Minion Cyclops Helm', {'hides_hair': True}),
    ('headwear', headwear_space_star_crown, 'Star Commander Visor Cap', {'hides_hair': True}),
    ('back', back_space_jetpack, 'Chunky Twin Jetpack', {}),
    ('back', back_space_life_pack, 'Astro Life-Support Pack', {}),
    ('back', back_space_alien_pods, 'Alien Spore Tank', {}),
]

SPACE_HELD = [
    (held_space_raygun, 'Retro Bubble Raygun', 'hand_r'),
    (held_space_plasma_blaster, 'Alien Plasma Cannon', 'hand_r'),
    (held_space_flag, 'Lunar Mission Flag', 'hand_l'),
    (held_space_scanner, 'Cosmic Bio-Scanner', 'hand_l'),
]


def space_ual1_presets(preset_fn):
    return [
        preset_fn('space', 'space_astronaut', 'Bubble Astronaut', 'Idle_Loop',
                  {'skin': '#ecc4a4', 'hair': '#4a3228', 'primary': '#e6eaf2', 'secondary': '#3b4e74',
                   'accent': '#ef5b4a', 'metal': '#9cb0c8', 'eye': '#46e8d4'},
                  body='body_heavy', head='head_cheerful', hair='hair_short_part',
                  torso='torso_space_astro_suit', legs='legs_space_astro_boots',
                  headwear='headwear_space_bubble_helm', back='back_space_life_pack',
                  right='held_space_raygun', left='held_space_flag',
                  height=0.86, legRatio=0.86, headScale=1.36, shoulderWidth=1.18, torsoBulk=1.22,
                  limbThickness=1.18, footScale=1.20),
        preset_fn('space', 'space_cute_alien', 'Squeeze Alien', 'Dance_Loop',
                  {'skin': '#74e688', 'hair': '#3ea868', 'primary': '#5874e6', 'secondary': '#323a62',
                   'accent': '#f5c244', 'metal': '#a8b8d2', 'eye': '#1e2540'},
                  body='body_slim', head='head_cheerful', hair='hair_short_part',
                  torso='torso_space_alien_tunic', legs='legs_space_alien_greaves',
                  headwear='headwear_space_alien_antennae', back='back_space_jetpack',
                  right='held_space_raygun',
                  height=0.80, legRatio=0.88, headScale=1.40, shoulderWidth=1.08, torsoBulk=1.14,
                  limbThickness=1.12, footScale=1.14),
        preset_fn('space', 'space_star_commander', 'Star Commander', 'Idle_Loop',
                  {'skin': '#d8a47c', 'hair': '#2a2d3c', 'primary': '#34589a', 'secondary': '#e4e8f0',
                   'accent': '#f07444', 'metal': '#a0b2c8', 'eye': '#4ceee0'},
                  body='body_athletic', head='head_hero', hair='hair_swept',
                  torso='torso_space_pilot_jacket', legs='legs_space_astro_boots',
                  headwear='headwear_space_star_crown', back='back_space_jetpack',
                  right='held_space_raygun', left='held_space_scanner',
                  height=0.98, legRatio=0.92, headScale=1.12, shoulderWidth=1.18, torsoBulk=1.10,
                  limbThickness=1.08),
        preset_fn('space', 'space_alien_minion', 'Alien Grunt Minion', 'Jog_Fwd_Loop',
                  {'skin': '#8c6ce6', 'hair': '#543c9c', 'primary': '#4e3c7a', 'secondary': '#292442',
                   'accent': '#6ef264', 'metal': '#8ea2bc', 'eye': '#6ef264'},
                  body='body_heavy', head='head_stern', hair='hair_short_part',
                  torso='torso_space_minion_shell', legs='legs_space_alien_greaves',
                  headwear='headwear_space_minion_visor', back='back_space_alien_pods',
                  right='held_space_plasma_blaster',
                  height=0.74, legRatio=0.84, headScale=1.34, shoulderWidth=1.22, torsoBulk=1.26,
                  limbThickness=1.18, footScale=1.14),
    ]
