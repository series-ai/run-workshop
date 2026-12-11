"""Anime School Day mix-and-match student uniform parts, anime hairpieces, held items, and presets (`run-chisel-school`).

Every part obeys RUN Chisel UAL1 skinning, garment-leg clearance, and per-slot triangle budgets:
  torso <= 516 | legs <= 420 | headwear <= 220 (hides_hair=True) | back <= 180 | held <= 400.
"""

import math
from mathutils import Matrix
import polykit as pk
from polykit import X, Y, Z, V
from medieval_characters import (
    _torso_stack,
    _arm_stack,
    _leg_stack,
    _pelvis_shell,
    _belt,
    _front_strip,
    _torso_plate,
    _hat_hair,
    CLOTH,
    SKIN_NECK,
    SKIN_BACK,
    ENVELOPE,
    BROW,
)


# --------------------------------------------------------------------------
# Torsos (Mix-and-Match School Uniforms)
# --------------------------------------------------------------------------

def torso_school_sailor(part, body):
    """Classic Japanese serafuku sailor uniform top with wide striped collar, front ribbon bow & cuffs."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.014, {'y': 1.078, 'hem': 0.011}),
        ('belt', 0.014),
        ('waist', 0.013),
        ('ribs', 0.016, {'front': 0.006}),
        ('chest', 0.018, {'front': 0.008}),
        ('shoulder', 0.022, {'widen': 0.010, 'back': 0.016, 'front': 0.006}),
        ('neck_base', 0.014, {'back': 0.014}),
        ('neck_base', 0.024, {'y': neck + 0.044, 'widen': 0.012, 'back': 0.018, 'skin': SKIN_NECK}),
    ], 'secondary', sleeves=True,
        band_regions=['primary', 'secondary', 'secondary', 'secondary', 'primary', 'secondary', 'primary'],
        band_ao=[-0.04, 0.02, 0.04, 0.06, 0.04, 0.10, 0.06])
    # Iconic square navy sailor flap across the upper back (z < 0)
    cz_back = pk.torso_point(body, 1.47, 0.0, 0.024, 'back').z
    with part.skinned(SKIN_BACK):
        part.box(V(0.0, 1.465, cz_back - 0.012), (0.31, 0.19, 0.022), 'primary', bevel=0.006, ao=0.04)
        part.box(V(0.0, 1.385, cz_back - 0.022), (0.29, 0.022, 0.008), 'secondary', ao=0.10)
    # Knotted crimson sailor scarf ribbon bow on chest!
    _torso_plate(part, body, 1.410, 2, 0.056, 0.056, 0.036, 0.014, 'accent', shrink=0.72, ao=0.10)
    _front_strip(part, body, [(1.280, 0.024, 0.048), (1.355, 0.028, 0.050), (1.405, 0.022, 0.054)], 'accent', ao=0.08)
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.010), (1.0, 0.015), (2.0, 0.013), (3.0, 0.010), (4.0, 0.011),
                                (5.4, 0.014), (6.0, 0.011), (6.0, 0.000, 0.654)], 'secondary', armhole=armhole,
                   band_regions=['secondary', 'secondary', 'secondary', 'secondary', 'secondary', 'primary', 'secondary'],
                   band_ao=[0.04, 0.02, 0.0, -0.02, 0.0, 0.08, -0.20])


def torso_school_blazer(part, body):
    """Tailored anime prep-school blazer over white shirt, striped necktie & embroidered breast pocket."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.016, {'y': 1.072, 'hem': 0.012}),
        ('belt', 0.017),
        ('waist', 0.015),
        ('ribs', 0.018, {'front': 0.007}),
        ('chest', 0.021, {'front': 0.010}),
        ('shoulder', 0.020),
        ('neck_base', 0.012),
        ('neck_base', 0.022, {'y': neck + 0.046, 'widen': 0.014, 'back': 0.018, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'primary', 'secondary'],
        band_ao=[-0.04, 0.0, 0.04, 0.06, 0.04, 0.04, 0.10])
    # Crisp white shirt V-front & vibrant red necktie
    _front_strip(part, body, [(1.300, 0.030, 0.048), (1.410, 0.044, 0.052), (1.515, 0.048, 0.050)], 'secondary', ao=0.10)
    _front_strip(part, body, [(1.260, 0.018, 0.054), (1.385, 0.022, 0.058), (1.490, 0.016, 0.056)], 'accent', ao=0.10)
    # Embroidered school crest patch on left chest pocket & twin gold blazer buttons
    _torso_plate(part, body, 1.410, 1, 0.058, 0.042, 0.048, 0.008, 'accent', shrink=0.76, ao=0.12)
    for by in (1.165, 1.245):
        _torso_plate(part, body, by, 2, 0.052, 0.018, 0.018, 0.007, 'metal', shrink=0.72, ao=0.12)
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.010), (1.0, 0.017), (2.0, 0.014), (3.0, 0.011), (4.0, 0.012),
                                (5.4, 0.013), (6.0, 0.011), (6.0, 0.000, 0.654)], 'primary', armhole=armhole,
                   band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'secondary', 'primary'],
                   band_ao=[0.04, 0.02, 0.0, -0.02, 0.0, 0.08, -0.20])


def torso_school_gakuran(part, body):
    """Classic high stand-collar Japanese gakuran uniform jacket with gold front buttons."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.017, {'y': 1.072, 'hem': 0.012}),
        ('belt', 0.018),
        ('waist', 0.016),
        ('ribs', 0.020, {'front': 0.008}),
        ('chest', 0.022, {'front': 0.010}),
        ('shoulder', 0.021),
        ('neck_base', 0.015),
        ('neck_base', 0.026, {'y': neck + 0.072, 'widen': 0.016, 'front': 0.014, 'back': 0.018, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'primary', 'primary'],
        band_ao=[-0.04, 0.0, 0.04, 0.06, 0.04, 0.04, 0.08])
    # Iconic row of 4 gleaming gold brass gakuran buttons + white collar piping
    for by in (1.16, 1.26, 1.36, 1.46):
        _torso_plate(part, body, by, 2, 0.058, 0.020, 0.020, 0.008, 'accent', shrink=0.72, ao=0.14)
    _torso_plate(part, body, neck + 0.062, 2, 0.062, 0.044, 0.014, 0.008, 'secondary', shrink=0.84, ao=0.14)
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.011), (1.0, 0.018), (2.0, 0.015), (3.0, 0.012), (4.0, 0.013),
                                (5.4, 0.014), (6.0, 0.012), (6.0, 0.000, 0.654)], 'primary', armhole=armhole,
                   band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'accent', 'primary'],
                   band_ao=[0.04, 0.02, 0.0, -0.02, 0.0, 0.10, -0.20])


def torso_school_cardigan(part, body):
    """Relaxed knit school cardigan layered over a crisp collared shirt & bow/tie."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.016, {'y': 1.072, 'hem': 0.012}),
        ('belt', 0.017),
        ('waist', 0.015),
        ('ribs', 0.017, {'front': 0.006}),
        ('chest', 0.019, {'front': 0.008}),
        ('shoulder', 0.017),
        ('neck_base', 0.011),
        ('neck_base', 0.020, {'y': neck + 0.040, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['accent', 'primary', 'primary', 'primary', 'primary', 'primary', 'secondary'],
        band_ao=[-0.02, 0.02, 0.04, 0.06, 0.04, 0.04, 0.10])
    _front_strip(part, body, [(1.280, 0.032, 0.046), (1.400, 0.046, 0.050), (1.510, 0.050, 0.048)], 'secondary', ao=0.10)
    _front_strip(part, body, [(1.250, 0.018, 0.052), (1.390, 0.020, 0.054), (1.480, 0.016, 0.054)], 'accent', ao=0.10)
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.010), (1.0, 0.017), (2.0, 0.015), (3.0, 0.012), (4.0, 0.013),
                                (5.4, 0.016), (6.0, 0.012), (6.0, 0.000, 0.654)], 'primary', armhole=armhole,
                   band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'accent', 'primary'],
                   band_ao=[0.04, 0.02, 0.0, -0.02, 0.0, 0.08, -0.20])


def torso_school_gym_jersey(part, body):
    """Athletic PE track jersey top with stand zip collar, bold stripes & rolled cuffs."""
    part.covers = ['chest', 'upperarm', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.015, {'y': 1.076, 'hem': 0.012}),
        ('belt', 0.015),
        ('waist', 0.014),
        ('ribs', 0.016, {'front': 0.006}),
        ('chest', 0.018, {'front': 0.008}),
        ('shoulder', 0.017),
        ('neck_base', 0.012),
        ('neck_base', 0.022, {'y': neck + 0.052, 'skin': SKIN_NECK}),
    ], 'secondary', sleeves=True,
        band_regions=['primary', 'secondary', 'secondary', 'secondary', 'primary', 'primary', 'accent'],
        band_ao=[-0.04, 0.04, 0.06, 0.06, 0.06, 0.08, 0.10])
    # Athletic zip stripe + chest name tag
    _front_strip(part, body, [(1.10, 0.016, 0.048), (1.34, 0.018, 0.052), (1.53, 0.018, 0.050)], 'accent', ao=0.10)
    _torso_plate(part, body, 1.405, 1, 0.056, 0.056, 0.028, 0.007, 'secondary', shrink=0.86, ao=0.10)
    with part.mirrored():
        # Short athletic PE jersey sleeves ending proximal to elbow (2.94)
        _arm_stack(part, body, [(0, 0.010), (1.0, 0.016), (2.0, 0.015), (2.82, 0.016), (2.94, 0.018),
                                (2.98, 0.003)], 'primary', armhole=armhole,
                   band_regions=['primary', 'accent', 'primary', 'secondary', 'secondary'],
                   band_ao=[0.04, 0.10, 0.04, 0.08, -0.22])


# --------------------------------------------------------------------------
# Legs (Pleated Skirt, Slacks, PE Shorts)
# --------------------------------------------------------------------------

def legs_school_pleated_skirt(part, body):
    """Flared pleated anime school uniform skirt with knee-high socks and polished loafers."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'primary', grow=CLOTH, ao=-0.02)
    skirt_rings = pk.skirt_tail_rings(body, [
        {'y': 1.148, 'clearance': 0.008, 'back_x': 0.004, 'front_x': 0.004, 'front_pad': 0.010},
        {'y': 0.960, 'clearance': 0.020, 'back_x': 0.006, 'front_x': 0.006, 'front_pad': 0.024, 'back_pad': 0.028},
        {'y': 0.785, 'clearance': 0.022, 'back_x': 0.008, 'front_x': 0.008, 'front_pad': 0.020, 'back_pad': 0.024},
    ], two_sided_margin=0.0045)
    skirt_cells = pk.skirt_cell_skins(
        [1.0, 0.32, 0.0], [1.0, 0.92, 0.0], [1.0, 0.18, 0.0])
    with part.mirrored():
        part.loft(skirt_rings, 'primary', cell_skins=skirt_cells, closed=False,
                  band_regions=['primary', 'accent'], band_ao=[0.02, 0.08],
                  two_sided=True, thickness=0.004, inner_region='primary', inner_ao=-0.20)
        _leg_stack(part, body, [(0, 0.002), (2.0, 0.002), (4.0, 0.010),
                                (5.0, 0.010), (6.0, 0.010), (7.0, 0.009)], 'skin',
                   band_regions=['skin', 'accent', 'secondary', 'secondary', 'secondary'],
                   band_ao=[0.0, 0.06, 0.06, 0.04, 0.02])
        pk.build_foot(part, body, 'hair', grow=0.011, sole=0.014, sole_region='metal', top=1.04, ao=-0.04)


def legs_school_slacks(part, body):
    """Tailored school uniform trousers with crisp crease & polished loafers."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'primary', grow=0.009, ao=-0.03)
    with part.mirrored():
        _leg_stack(part, body, [(0, 0.009), (1, 0.011), (2, 0.011), (3.2, 0.012), (4.5, 0.012),
                                (5.0, 0.012), (6.0, 0.011), (7.0, 0.010)], 'primary',
                   band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'primary', 'secondary'],
                   band_ao=[-0.02, 0.0, 0.02, 0.02, 0.0, -0.02, 0.04])
        pk.build_foot(part, body, 'hair', grow=0.011, sole=0.014, sole_region='metal', top=1.04, ao=-0.05)


def legs_school_gym_shorts(part, body):
    """Athletic striped PE gym shorts with crew socks and indoor court sneakers."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'primary', grow=0.010, ao=-0.02)
    with part.mirrored():
        _leg_stack(part, body, [(0, 0.011), (1.0, 0.014), (1.75, 0.015), (1.85, 0.003), (2.2, 0.002),
                                (4.1, 0.003), (5.0, 0.010), (6.0, 0.010), (7.0, 0.009)], 'primary',
                   band_regions=['primary', 'accent', 'skin', 'skin', 'skin', 'accent', 'secondary', 'secondary'],
                   band_ao=[0.02, 0.08, -0.16, 0.0, 0.0, 0.08, 0.06, 0.04])
        pk.build_foot(part, body, 'secondary', grow=0.012, sole=0.015, sole_region='accent', top=1.04, ao=0.04)


# --------------------------------------------------------------------------
# Headwear / Stylized Anime Hairpieces (hides_hair=True)
# --------------------------------------------------------------------------

def headwear_school_ribbon_bob(part, shape=ENVELOPE):
    """Stylized anime layered bob hair with oversized side hair ribbon."""
    part.skin = pk.SKIN_HEAD
    pk.head_shell(part, 'hair', 0.024, front=BROW + 0.014, temple=BROW - 0.048, side=BROW - 0.095,
                  back=BROW - 0.145, top_lift=0.026, flare=0.018, ao=0.04, shape=shape)
    fz = pk.head_front_z(shape, BROW + 0.036, 0.026)
    for bx, h in ((-0.044, 0.056), (0.044, 0.056)):
        part.prism(V(bx, BROW + 0.046, fz), V(bx * 0.95, BROW + 0.046 - h, fz + 0.016),
                   0.028, 0.004, 3, 'hair', up=Z, cap_start=False, ao=0.06)
    part.box(V(0.122, BROW + 0.092, pk.HEAD_Z + 0.02), (0.032, 0.054, 0.135), 'accent', ao=0.14)


def headwear_school_spiky_cut(part, shape=ENVELOPE):
    """Iconic anime protagonist spiky swept hair with dynamic crown tufts."""
    part.skin = pk.SKIN_HEAD
    pk.head_shell(part, 'hair', 0.022, front=BROW + 0.020, temple=BROW - 0.024, side=BROW - 0.056,
                  back=BROW - 0.126, top_lift=0.024, ao=0.02, shape=shape)
    crown = pk.HEAD_Y['crown']
    for bx, by, bz, tx, ty, tz, r in (
        (0.0, crown + 0.01, pk.HEAD_Z + 0.04, 0.02, crown + 0.11, pk.HEAD_Z + 0.10, 0.042),
        (-0.05, crown + 0.01, pk.HEAD_Z + 0.02, -0.11, crown + 0.09, pk.HEAD_Z + 0.06, 0.038),
        (0.05, crown + 0.01, pk.HEAD_Z + 0.02, 0.11, crown + 0.09, pk.HEAD_Z + 0.06, 0.038),
        (0.0, crown + 0.01, pk.HEAD_Z - 0.03, 0.0, crown + 0.10, pk.HEAD_Z - 0.12, 0.040),
        (-0.06, BROW + 0.04, pk.HEAD_Z + 0.08, -0.08, BROW - 0.02, pk.HEAD_Z + 0.12, 0.028),
        (0.06, BROW + 0.04, pk.HEAD_Z + 0.08, 0.08, BROW - 0.02, pk.HEAD_Z + 0.12, 0.028),
    ):
        part.prism(V(bx, by, bz), V(tx, ty, tz), r, 0.005, 4, 'hair', up=Z, cap_start=False, ao=0.08)


def headwear_school_twintails(part, shape=ENVELOPE):
    """Bouncy faceted anime twin-tails with accent ribbon ties and front bangs."""
    part.skin = pk.SKIN_HEAD
    pk.head_shell(part, 'hair', 0.022, front=BROW + 0.014, temple=BROW - 0.030, side=BROW - 0.064,
                  back=BROW - 0.118, top_lift=0.022, ao=0.04, shape=shape)
    with part.mirrored():
        part.box(V(0.132, BROW + 0.062, pk.HEAD_Z - 0.018), (0.040, 0.046, 0.046), 'accent', ao=0.14)
        part.tube([
            V(0.142, BROW + 0.054, pk.HEAD_Z - 0.022),
            V(0.215, BROW - 0.060, pk.HEAD_Z - 0.054),
            V(0.205, BROW - 0.245, pk.HEAD_Z - 0.052),
        ], [0.036, 0.050, 0.012], 4, 'hair', up=Z, cap_end=True, ao=0.06)


def headwear_school_headband(part, shape=ENVELOPE):
    """Athletic PE / festival hachimaki headband tied over swept school hair."""
    part.skin = pk.SKIN_HEAD
    _hat_hair(part, shape, temple=-0.022, side=-0.042, back=-0.128)
    y_lo = BROW + 0.018
    y_hi = BROW + 0.056
    part.loft([pk.head_ring(shape, y_lo, 0.020), pk.head_ring(shape, y_hi, 0.020)], 'accent', band_ao=[0.12])
    # Tied trailing cloth tails behind head
    bz = pk.HEAD_Z - 0.138
    part.box(V(0.0, y_lo + 0.018, bz), (0.044, 0.040, 0.028), 'accent', bevel=0.006, ao=0.12)
    for sx in (-0.024, 0.024):
        part.prism(V(sx, y_lo + 0.014, bz - 0.010), V(sx * 1.9, y_lo - 0.105, bz - 0.045),
                   0.018, 0.006, 4, 'accent', up=Z, cap_start=False, ao=0.10)


# --------------------------------------------------------------------------
# Back Gear
# --------------------------------------------------------------------------

def back_school_randoseru(part, body):
    """Structured boxy Japanese leather school satchel (randoseru) with clasp flap."""
    cz = pk.torso_point(body, 1.35, 0.0, 0.028, 'back').z
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.35, 0.0, 0.0, 'back')):
        part.box(V(0.0, 1.34, cz - 0.088), (0.28, 0.34, 0.16), 'primary', bevel=0.022, ao=0.04)
        part.box(V(0.0, 1.38, cz - 0.172), (0.28, 0.26, 0.024), 'accent', bevel=0.008, ao=0.10)
        part.box(V(0.0, 1.24, cz - 0.180), (0.05, 0.05, 0.024), 'metal', ao=0.12)


def back_school_club_bag(part, body):
    """Athletic club duffel pack with protruding racket handle."""
    cz = pk.torso_point(body, 1.36, 0.0, 0.028, 'back').z
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.36, 0.0, 0.0, 'back')):
        part.box(V(0.0, 1.35, cz - 0.085), (0.26, 0.38, 0.15), 'secondary', bevel=0.026, ao=0.02)
        part.box(V(0.0, 1.38, cz - 0.164), (0.20, 0.06, 0.02), 'accent', ao=0.12)
        # Protruding tennis / badminton club racket handle
        part.tube([V(0.08, 1.50, cz - 0.09), V(0.14, 1.72, cz - 0.11)], [0.015, 0.015], 5, 'accent', up=Z, cap_end=True)


# --------------------------------------------------------------------------
# Held Items
# --------------------------------------------------------------------------

def held_school_book_bag(part):
    """Classic Japanese handheld leather student bookbag hanging cleanly below hand_l."""
    part.tube([V(0.006, -0.056, 0.0), V(0.006, 0.0, 0.0), V(0.006, 0.056, 0.0)],
              [0.012, 0.012, 0.012], 4, 'secondary', up=Z, cap_start=True, cap_end=True)
    cx = 0.102
    for side in (-1, 1):
        sy = side * 0.050
        part.loft([
            pk.rect_ring(V(0.008, sy, -0.004), X, Y, 0.008, 0.008),
            pk.rect_ring(V(0.054, sy + 0.010, 0.044), X, Y, 0.008, 0.008),
            pk.rect_ring(V(cx, sy + 0.024, 0.095), X, Y, 0.009, 0.009),
        ], 'secondary', cap_start=True, cap_end=True)
    # Classic flat school satchel hanging cleanly along +Z (outward at +X, clear of pleated skirt)
    part.box(V(cx, 0.024, 0.195), (0.24, 0.19, 0.056), 'primary', right=Y, up=Z, bevel=0.010, ao=0.04)
    part.plate(V(cx + 0.030, 0.024, 0.205), X, Y, 0.17, 0.12, 0.008, 'secondary', shrink=0.88, ao=0.06)
    part.box(V(cx + 0.036, 0.105, 0.145), (0.022, 0.024, 0.036), 'accent', bevel=0.005, ao=0.14)


def held_school_textbook(part):
    """Thick bound study textbook held cleanly outward on hand_l (like held_sim_clipboard)."""
    part.box(V(0.022, 0.042, 0.020), (0.145, 0.210, 0.016), 'primary', right=Z, up=Y, ao=0.06)
    part.box(V(0.023, 0.042, 0.024), (0.132, 0.194, 0.012), 'secondary', right=Z, up=Y, ao=0.10)
    part.box(V(0.024, 0.142, 0.042), (0.022, 0.046, 0.006), 'accent', right=Z, up=Y, ao=0.14)


def held_school_bento(part):
    """Cloth-wrapped (furoshiki) stacked Japanese bento lunchbox hanging cleanly below hand_l."""
    part.tube([V(0.006, -0.042, 0.0), V(0.006, 0.042, 0.0)], [0.012, 0.012], 4, 'accent',
              up=Z, cap_start=True, cap_end=True, ao=0.12)
    cx = 0.056
    part.tube([V(0.008, 0.0, 0.0), V(cx, 0.0, 0.095)], [0.012, 0.014], 4, 'accent', up=Y, ao=0.12)
    for sy in (-0.024, 0.024):
        part.prism(V(cx, sy * 0.4, 0.092), V(cx + 0.018, sy * 1.5, 0.068), 0.012, 0.005, 4, 'accent', up=Z, ao=0.14)
    part.box(V(cx, 0.0, 0.165), (0.16, 0.11, 0.13), 'accent', right=Y, up=Z, bevel=0.014, ao=0.08)


def held_school_chalk_pointer(part):
    """Teacher wooden classroom chalkboard pointer wand angled cleanly from hand_r."""
    part.tube([V(-0.008, -0.026, 0.0), V(-0.010, 0.080, 0.002)], [0.012, 0.011], 6, 'secondary',
              up=Z, cap_start=True, ao=0.06)
    xform = Matrix.Translation(V(-0.010, 0.080, 0.002)) @ Matrix.Rotation(math.radians(14), 4, 'Z') @ Matrix.Rotation(math.radians(-14), 4, 'X')
    with part.placed(xform):
        part.tube([V(0, 0.0, 0), V(0, 0.36, 0)], [0.011, 0.007], 6, 'secondary', up=Z, cap_end=True, ao=0.06)
        part.box(V(0, 0.375, 0), (0.020, 0.024, 0.020), 'accent', bevel=0.005, ao=0.14)


def held_school_basketball(part):
    """Faceted orange gym basketball carried cleanly in a mesh sling below hand_r."""
    part.tube([V(-0.006, -0.048, 0.0), V(-0.006, 0.0, 0.0), V(-0.006, 0.048, 0.0)],
              [0.012, 0.012, 0.012], 4, 'secondary', up=Z, cap_start=True, cap_end=True)
    cx, cz = -0.056, 0.162
    for sy in (-0.042, 0.042):
        part.tube([V(-0.008, sy, 0.0), V(cx, sy * 0.6, cz - 0.085)], [0.008, 0.008], 4, 'secondary', up=X)
    with part.placed(Matrix.Translation(V(cx, 0.0, cz)) @ Matrix.Rotation(math.radians(90), 4, 'X')):
        part.lathe([(0.040, -0.102), (0.094, -0.064), (0.108, 0.0), (0.094, 0.064), (0.040, 0.102)],
                   8, 'accent', cap_start=True, cap_end=True, ao=0.10)
        part.lathe([(0.111, -0.009), (0.111, 0.009)], 8, 'secondary', ao=-0.10)


SCHOOL_PARTS = [
    ('torso', torso_school_sailor, 'Sailor Uniform Top', {}),
    ('torso', torso_school_blazer, 'Prep School Blazer', {}),
    ('torso', torso_school_gakuran, 'Gakuran Stand-Collar Jacket', {}),
    ('torso', torso_school_cardigan, 'Knit School Cardigan', {}),
    ('torso', torso_school_gym_jersey, 'Track & Gym Jersey', {}),
    ('legs', legs_school_pleated_skirt, 'Pleated Uniform Skirt', {}),
    ('legs', legs_school_slacks, 'Uniform Slacks & Loafers', {}),
    ('legs', legs_school_gym_shorts, 'PE Gym Shorts & Sneakers', {}),
    ('headwear', headwear_school_ribbon_bob, 'Anime Ribbon Hair', {'hides_hair': True}),
    ('headwear', headwear_school_spiky_cut, 'Anime Spiky Hair', {'hides_hair': True}),
    ('headwear', headwear_school_twintails, 'Anime Twin-Tails', {'hides_hair': True}),
    ('headwear', headwear_school_headband, 'Sports Headband Hair', {'hides_hair': True}),
    ('back', back_school_randoseru, 'Structured School Satchel', {}),
    ('back', back_school_club_bag, 'Sports Club Duffel Pack', {}),
]

SCHOOL_HELD = [
    (held_school_book_bag, 'Leather Student Bookbag', 'hand_l'),
    (held_school_textbook, 'Study Textbook', 'hand_l'),
    (held_school_bento, 'Wrapped Bento Lunchbox', 'hand_l'),
    (held_school_chalk_pointer, 'Teacher Chalk Pointer', 'hand_r'),
    (held_school_basketball, 'Gym Basketball', 'hand_r'),
]


def school_presets(preset_fn):
    return [
        preset_fn('school', 'school_sailor_student', 'Class Representative', 'Idle_Loop',
                  {'skin': '#f2cab0', 'hair': '#262b42', 'primary': '#263c66', 'secondary': '#eceff5',
                   'accent': '#de4856', 'metal': '#b8c4d2', 'eye': '#386ca8'},
                  body='body_slim', head='head_cheerful', hair='hair_bob',
                  torso='torso_school_sailor', legs='legs_school_pleated_skirt',
                  headwear='headwear_school_ribbon_bob', left='held_school_textbook',
                  height=0.92, legRatio=0.95, headScale=1.14, shoulderWidth=1.08, torsoBulk=0.96,
                  waistScale=0.86, limbThickness=0.96, faceJaw=-0.35, faceSmile=0.55),
        preset_fn('school', 'school_gakuran_hero', 'Transfer Student', 'Walk_Loop',
                  {'skin': '#ecc0a0', 'hair': '#202436', 'primary': '#232838', 'secondary': '#eceef4',
                   'accent': '#e6b83e', 'metal': '#b4c0ce', 'eye': '#2c5488'},
                  body='body_athletic', head='head_hero', hair='hair_swept',
                  torso='torso_school_gakuran', legs='legs_school_slacks',
                  headwear='headwear_school_spiky_cut', back='back_school_randoseru',
                  left='held_school_textbook',
                  height=0.98, legRatio=0.94, headScale=1.12, shoulderWidth=1.12, torsoBulk=1.04,
                  limbThickness=1.02, faceJaw=-0.10, faceSmile=0.35),
        preset_fn('school', 'school_blazer_senior', 'Student Council President', 'Idle_Loop',
                  {'skin': '#f0c6ac', 'hair': '#6c3448', 'primary': '#2d3f68', 'secondary': '#eceef4',
                   'accent': '#d94858', 'metal': '#d8b44c', 'eye': '#4c62a8'},
                  body='body_slim', head='head_angular', hair='hair_ponytail',
                  torso='torso_school_blazer', legs='legs_school_pleated_skirt',
                  headwear='headwear_school_twintails', right='held_school_chalk_pointer',
                  height=0.94, legRatio=0.95, headScale=1.14, shoulderWidth=1.10, torsoBulk=0.98,
                  waistScale=0.86, limbThickness=0.98, faceJaw=-0.30, faceSmile=0.40),
        preset_fn('school', 'school_cardigan_friend', 'After-School Study Buddy', 'Idle_Loop',
                  {'skin': '#e6b692', 'hair': '#5a3a26', 'primary': '#c9945c', 'secondary': '#eef0f5',
                   'accent': '#386ca6', 'metal': '#a8b6c6', 'eye': '#4e6844'},
                  body='body_athletic', head='head_cheerful', hair='hair_short_part',
                  torso='torso_school_cardigan', legs='legs_school_slacks',
                  back='back_school_randoseru', left='held_school_bento',
                  height=0.95, legRatio=0.94, headScale=1.12, shoulderWidth=1.08, torsoBulk=1.02,
                  limbThickness=1.02, faceSmile=0.65),
        preset_fn('school', 'school_gym_ace', 'Gym Club Captain', 'Jog_Fwd_Loop',
                  {'skin': '#e0ac84', 'hair': '#2d282c', 'primary': '#2c5496', 'secondary': '#edf0f5',
                   'accent': '#eb6638', 'metal': '#b0bcc8', 'eye': '#345e88'},
                  body='body_heavy', head='head_hero', hair='hair_swept',
                  torso='torso_school_gym_jersey', legs='legs_school_gym_shorts',
                  headwear='headwear_school_headband', back='back_school_club_bag',
                  right='held_school_basketball',
                  height=0.99, legRatio=0.94, headScale=1.12, shoulderWidth=1.18, torsoBulk=1.10,
                  limbThickness=1.08, faceSmile=0.50),
        preset_fn('school', 'school_club_manager', 'Blazer Club Manager', 'Walk_Loop',
                  {'skin': '#eec4a8', 'hair': '#382c42', 'primary': '#6e2e42', 'secondary': '#edf0f5',
                   'accent': '#e2b244', 'metal': '#b8c4d2', 'eye': '#386292'},
                  body='body_athletic', head='head_cheerful', hair='hair_short_part',
                  torso='torso_school_blazer', legs='legs_school_slacks',
                  headwear='headwear_school_ribbon_bob', left='held_school_book_bag',
                  height=0.96, legRatio=0.94, headScale=1.12, shoulderWidth=1.08, torsoBulk=1.02,
                  limbThickness=1.00, faceSmile=0.45),
    ]
