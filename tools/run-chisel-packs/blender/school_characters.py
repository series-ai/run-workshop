"""Anime School Day mix-and-match student uniform parts, anime hairpieces, held items, and presets (`run-chisel-school`).

Every part obeys RUN Chisel UAL1 skinning, garment-leg clearance, and per-slot triangle budgets:
  torso <= 516 | legs <= 420 | headwear <= 220 (hides_hair=True) | back <= 180 | held <= 400.
"""

import math
from mathutils import Matrix
import polykit as pk
from polykit import X, Y, Z, V
from softkit import decal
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
# Shared anime detail helpers
# --------------------------------------------------------------------------

def _hairline(shape, height, grow, t):
    """A point on the front hairline. `t` is -1 at the right temple, 0 at the face centre, and +1 at the left temple."""
    ring = pk.head_ring(shape, height, grow)
    path = [ring[3], ring[2], ring[1], ring[0]]
    u = (t + 1.0) * 1.5
    index = min(int(u), 2)
    point = path[index].lerp(path[index + 1], u - index)
    tangent = (path[index + 1] - path[index]).normalized()
    return point, tangent, tangent.cross(Y).normalized()


def _bangs(part, shape, locks, *, base=BROW + 0.040, grow=0.018, region='hair', ao=0.07):
    """Crisp pointed bangs. Each lock is (t, width, drop, lean): position on the hairline, base width, length, and side lean."""
    for t, width, drop, lean in locks:
        point, tangent, outward = _hairline(shape, base, grow, t)
        tip, _, tip_out = _hairline(shape, base - drop, 0.020, max(-1.0, min(1.0, t + lean)))
        part.loft([pk.ring(point, tangent, outward, width / 2, 0.012, 4)], region, tip_end=tip + tip_out * 0.004, ao=ao)


def _bow(part, centre, across, up, out, size, region, *, tails=True, ao=0.12):
    """A ribbon bow: a knot, two loops that get wider, and two tails."""
    part.box(centre + out * size * 0.10, (size * 0.34, size * 0.40, size * 0.30), region, right=across, up=up, ao=ao + 0.02)
    for side in (-1, 1):
        end = centre + across * (side * size) + up * (size * 0.16) + out * (size * 0.06)
        part.loft([pk.ring(centre + across * (side * size * 0.14), up, out, size * 0.14, size * 0.10, 4),
                   pk.ring(end, up, out, size * 0.46, size * 0.16, 4)], region, cap_end=True, ao=ao)
        if tails:
            part.loft([pk.ring(centre + across * (side * size * 0.10) - up * (size * 0.12), across, out, size * 0.16, size * 0.07, 4)],
                      region, tip_end=centre + across * (side * size * 0.46) - up * (size * 1.05) + out * (size * 0.05), ao=ao - 0.04)


def _chest_bow(part, body, height, grow, size, region, **options):
    center, normal, _ = pk.facet(pk.torso_ring(body, height, grow), 2)
    with part.skinned(pk.SKIN_TORSO), part.anchored(pk.facet(pk.torso_ring(body, height), 2)[0]):
        _bow(part, center, X, Y, normal, size, region, **options)


def _chest_mark(part, body, height, half, grow, width, tall, region, *, up=Y, ao=0.10):
    """A flat mark (two triangles) on the chest front: a button, a pocket line, or a lapel edge."""
    with part.skinned(pk.SKIN_TORSO), part.anchored(pk.torso_point(body, height, half)):
        decal(part, pk.torso_point(body, height, half, grow), Z, up, width, tall, region, ao=ao, lift=0.0)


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
    # Sailor collar front: two navy bands that meet in a V at the chest, each with a white stripe.
    collar = [(1.484, 0.070, 0.034, 0.040), (1.444, 0.052, 0.018, 0.041), (1.400, 0.028, 0.002, 0.042)]
    with part.mirrored(), part.skinned(pk.SKIN_TORSO):
        part.loft([[pk.torso_point(body, h, outer, g), pk.torso_point(body, h, inner, g)] for h, outer, inner, g in collar], 'primary',
                  refs=[[pk.torso_point(body, h, outer), pk.torso_point(body, h, inner)] for h, outer, inner, _ in collar],
                  closed=False, toward=Z, ao=0.06)
        part.loft([[pk.torso_point(body, h, outer - 0.006, g + 0.003), pk.torso_point(body, h, outer - 0.014, g + 0.003)]
                   for h, outer, inner, g in collar], 'secondary',
                  refs=[[pk.torso_point(body, h, outer - 0.006), pk.torso_point(body, h, outer - 0.014)] for h, outer, inner, _ in collar],
                  closed=False, toward=Z, ao=0.14)
    # Knotted scarf bow with tails at the point of the V.
    _chest_bow(part, body, 1.385, 0.044, 0.050, 'accent')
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
    # Notched lapels (a darker edge on each side of the shirt front), and a pocket line on each hip.
    for side in (-1, 1):
        _chest_mark(part, body, 1.385, side * 0.060, 0.046, 0.024, 0.100, 'primary', up=V(side * 0.28, 1.0, 0.0), ao=-0.12)
        _chest_mark(part, body, 1.180, side * 0.056, 0.025, 0.046, 0.012, 'primary', ao=-0.14)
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
    # Three buttons below the V neck, and a knit pocket line on each hip.
    for by in (1.120, 1.165, 1.210):
        _chest_mark(part, body, by, 0.0, 0.025, 0.016, 0.016, 'metal', up=V(1, 1, 0), ao=0.14)
    for side in (-1, 1):
        _chest_mark(part, body, 1.170, side * 0.056, 0.025, 0.046, 0.012, 'accent', ao=0.06)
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
    # Pleats: every second hem point moves, so the flat facets alternate between light and shade.
    # Front and back points move out. Side points move in, because a held item swings next to the hip.
    for ring, push in ((skirt_rings[1], 0.008), (skirt_rings[2], 0.018)):
        centre_z = sum(point.z for point in ring) / len(ring)
        for index, point in enumerate(ring):
            if index % 2 == 1 and index < len(ring) - 1:
                out = V(point.x, 0.0, point.z - centre_z).normalized()
                front = min(max((0.50 - abs(out.x)) / 0.20, 0.0), 1.0)
                ring[index] = point + out * (push * front - push * 0.40 * (1.0 - front))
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
    # Crisp bangs: a centre lock, two inner locks, and two long side locks that frame the face.
    _bangs(part, shape, [(0.0, 0.050, 0.056, 0.0), (-0.32, 0.052, 0.070, -0.03), (0.32, 0.052, 0.070, 0.03),
                         (-0.72, 0.056, 0.150, -0.02), (0.72, 0.056, 0.150, 0.02)], grow=0.022)
    # Large ribbon bow on the left side of the head.
    _bow(part, V(0.118, BROW + 0.100, pk.HEAD_Z + 0.012), Z, Y, X, 0.060, 'accent')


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
    ):
        part.prism(V(bx, by, bz), V(tx, ty, tz), r, 0.005, 4, 'hair', up=Z, cap_start=False, ao=0.08)
    # Sharp bangs that sweep to one side, and one sideburn lock at each temple.
    _bangs(part, shape, [(-0.42, 0.050, 0.060, 0.16), (-0.06, 0.054, 0.074, 0.18), (0.30, 0.052, 0.062, 0.18),
                         (0.62, 0.044, 0.046, 0.10), (-0.84, 0.040, 0.085, 0.0), (0.88, 0.040, 0.085, 0.0)], grow=0.020)


def headwear_school_twintails(part, shape=ENVELOPE):
    """Bouncy faceted anime twin-tails with accent ribbon ties and front bangs."""
    part.skin = pk.SKIN_HEAD
    pk.head_shell(part, 'hair', 0.022, front=BROW + 0.014, temple=BROW - 0.030, side=BROW - 0.064,
                  back=BROW - 0.118, top_lift=0.022, ao=0.04, shape=shape)
    # Crisp bangs with a centre part, and a long side lock at each temple.
    _bangs(part, shape, [(-0.18, 0.050, 0.062, -0.10), (0.18, 0.050, 0.062, 0.10), (-0.50, 0.050, 0.070, -0.06),
                         (0.50, 0.050, 0.070, 0.06), (-0.84, 0.046, 0.130, 0.0), (0.84, 0.046, 0.130, 0.0)], grow=0.020)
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
    # Short bangs below the band.
    _bangs(part, shape, [(-0.30, 0.050, 0.040, 0.06), (0.06, 0.054, 0.048, 0.08), (0.42, 0.048, 0.038, 0.06)], base=y_lo + 0.004,
           grow=0.012)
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
    # Front flap across the full width, with two straps, two buckles, and a name tag.
    face = cx + 0.028
    part.plate(V(face, 0.024, 0.160), X, Y, 0.110, 0.222, 0.007, 'primary', shrink=0.94, ao=0.11)
    for sy in (-0.046, 0.094):
        decal(part, (face + 0.007, sy, 0.178), X, Y, 0.150, 0.020, 'secondary', ao=0.02, lift=0.0010)
        part.box(V(face + 0.008, sy, 0.226), (0.030, 0.024, 0.006), 'accent', right=Y, up=Z, ao=0.14)
    decal(part, (face + 0.007, 0.024, 0.150), X, Y, 0.034, 0.050, 'metal', ao=0.10, lift=0.0010)


def _hardcover(part, center, thick, height, width):
    """A bound book. It is thin on X and tall on Y. The spine is on the -Z edge. All parts stay inside the box."""
    cx, cy, cz = center
    board = 0.003
    spine = 0.006
    part.box(V(cx, cy, cz - width / 2 + spine / 2), (thick, height, spine), 'primary', ao=0.02)
    for sx in (-1, 1):
        part.box(V(cx + sx * (thick - board) / 2, cy, cz + spine / 2), (board, height, width - spine), 'primary', ao=0.05)
    part.box(V(cx, cy, cz + 0.001), (thick - 2 * board, height - 0.012, width - spine - 0.004), 'secondary', ao=0.10)
    face = thick / 2
    # Title plate, two text lines, and an emblem on the front board.
    decal(part, (cx + face, cy + height * 0.22, cz + 0.004), X, Y, width * 0.56, 0.044, 'secondary', ao=0.10, lift=0.0010)
    for dy in (0.008, -0.008):
        decal(part, (cx + face, cy + height * 0.22 + dy, cz + 0.004), X, Y, width * 0.40, 0.0045, 'accent',
              ao=0.06, lift=0.0016)
    decal(part, (cx + face, cy - height * 0.16, cz + 0.004), X, Y + Z, 0.040, 0.040, 'accent', ao=0.12, lift=0.0010)
    decal(part, (cx - face, cy, cz + 0.004), -X, Y, width * 0.50, 0.060, 'secondary', ao=0.04, lift=0.0010)
    # Two bands on the spine.
    for dy in (0.30, -0.30):
        decal(part, (cx, cy + height * dy, cz - width / 2), -Z, Y, thick * 0.9, 0.010, 'accent', ao=0.10, lift=0.0010)


def held_school_textbook(part):
    """Thick bound study textbook held cleanly outward on hand_l (like held_sim_clipboard)."""
    _hardcover(part, (0.022, 0.042, 0.020), 0.016, 0.210, 0.145)
    # Bookmark tab above the pages.
    part.box(V(0.022, 0.146, 0.046), (0.020, 0.022, 0.004), 'accent', right=Z, up=Y, ao=0.14)


def held_school_bento(part):
    """Cloth-wrapped (furoshiki) stacked Japanese bento lunchbox hanging cleanly below hand_l."""
    part.tube([V(0.006, -0.042, 0.0), V(0.006, 0.042, 0.0)], [0.012, 0.012], 4, 'accent',
              up=Z, cap_start=True, cap_end=True, ao=0.12)
    cx = 0.056
    part.tube([V(0.008, 0.0, 0.0), V(cx, 0.0, 0.095)], [0.012, 0.014], 4, 'accent', up=Y, ao=0.12)
    for sy in (-0.024, 0.024):
        part.prism(V(cx, sy * 0.4, 0.092), V(cx + 0.018, sy * 1.5, 0.068), 0.012, 0.005, 4, 'accent', up=Z, ao=0.14)
    # Two stacked lacquer tiers with a pale seam, inside a cloth wrap band and a knot pad.
    part.box(V(cx, 0.0, 0.1385), (0.154, 0.051, 0.124), 'primary', right=Y, up=Z, ao=0.05)
    part.box(V(cx, 0.0, 0.1650), (0.158, 0.006, 0.128), 'secondary', right=Y, up=Z, cap_start=False, cap_end=False, ao=0.10)
    part.box(V(cx, 0.0, 0.1925), (0.154, 0.051, 0.124), 'primary', right=Y, up=Z, ao=0.00)
    part.box(V(cx, 0.0, 0.1650), (0.060, 0.110, 0.130), 'accent', right=Y, up=Z, ao=0.08)
    for sx in (-1, 1):
        decal(part, (cx + sx * 0.065, 0.0, 0.165), X * sx, Y + Z, 0.026, 0.026, 'secondary', ao=0.12, lift=0.0010)


def held_school_chalk_pointer(part):
    """Teacher wooden classroom chalkboard pointer wand angled cleanly from hand_r."""
    part.tube([V(-0.008, -0.026, 0.0), V(-0.010, 0.080, 0.002)], [0.012, 0.011], 6, 'secondary',
              up=Z, cap_start=True, ao=0.06)
    part.prism(V(-0.008, -0.026, 0.0), V(-0.008, -0.036, 0.0), 0.0135, 0.009, 6, 'accent', up=Z, cap_start=False, ao=0.12)
    xform = Matrix.Translation(V(-0.010, 0.080, 0.002)) @ Matrix.Rotation(math.radians(14), 4, 'Z') @ Matrix.Rotation(math.radians(-14), 4, 'X')
    with part.placed(xform):
        part.tube([V(0, -0.004, 0), V(0, 0.022, 0)], [0.0135, 0.0125], 6, 'metal', up=Z, cap_end=True, ao=0.10)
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
