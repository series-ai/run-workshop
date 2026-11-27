"""Cyberpunk / Sci-Fi City character expansion pack: Corporate, Street Samurai, Ripperdoc,
Exo-Trooper, Nomad, Rigger, and Synth Idol modular torsos, legs, headwear, back gear,
held items, and 12 named character presets.

Benchmarked against Synty POLYGON Sci-Fi City / Cyberpunk while obeying every RUN Chisel UAL1
joint, clearance, and effective cross-pack triangle ceiling:
  torso <= 516 | legs <= 420 | headwear <= 166 (hides_hair=True) | back <= 134 |
  held (hand_r) <= 192 | held (hand_l) <= 152.
"""

import math
from mathutils import Matrix
import polykit as pk
from polykit import X, Y, Z, V

CLOTH, JACKET, OVER = 0.008, 0.014, 0.022
SKIN_NECK = pk.Skin(allowed=('spine_03', 'neck_01'))
SKIN_BACK = pk.Skin(allowed=('spine_02', 'spine_03'))
SKIN_PAULDRON_L = pk.rigid(upperarm_l=0.92, clavicle_l=0.08)
ENVELOPE = pk.HEAD_ENVELOPE
BROW = pk.HEAD_Y['brow']


# --------------------------------------------------------------------------
# Shared garment helpers (matching build_packs.py UAL1 skinning contracts)
# --------------------------------------------------------------------------

def _torso_stack(part, body, spec, region, *, sleeves=False, **options):
    rings, refs, skins = [], [], []
    for key, grow, *rest in spec:
        extra = dict(rest[0]) if rest else {}
        skins.append(extra.pop('skin', None))
        hem_clearance = extra.pop('hem', None)
        height_y = extra.get('y')
        if hem_clearance is not None:
            y_val = height_y if height_y is not None else (body.torso[key].y if isinstance(key, str) else key)
            rings.append(pk.hip_hem_torso_ring(
                body, y_val, grow, clearance=hem_clearance,
                extra_widen=extra.get('widen', 0.0),
                extra_front=extra.get('front', 0.0),
                extra_back=extra.get('back', 0.0),
            ))
        else:
            rings.append(pk.torso_ring(body, key, grow, **extra))
        refs.append(pk.torso_ring(body, key, 0.0, y=height_y))
    with part.skinned(pk.SKIN_TORSO):
        if sleeves:
            chest = next(i for i, row in enumerate(spec) if row[0] == 'chest')
            return pk.loft_sleeved_torso(part, rings, refs, chest, region, ring_skins=skins, **options)
        return part.loft(rings, region, refs=refs, ring_skins=skins, **options)


def _default_arm_skin(index):
    if index <= 0.05:
        return pk.SKIN_TORSO
    if index <= 1.05:
        return pk.SKIN_SHOULDER_CAP_L
    if 2.85 <= index <= 3.15:
        return pk.SKIN_ELBOW_HI_L
    if 3.85 <= index <= 4.15:
        return pk.SKIN_ELBOW_LO_L
    if index >= 5.45:
        return pk.SKIN_FOREARM_END_L
    return pk.SKIN_ARM_L


def _arm_stack(part, body, spec, region, *, armhole=None, **options):
    rings = [pk.arm_ring(body, index, grow, x=rest[0] if rest else None) for index, grow, *rest in spec]
    refs = [pk.arm_ring(body, index, 0.0, x=rest[0] if rest else None) for index, grow, *rest in spec]
    if armhole is not None:
        rings[0], refs[0] = armhole
    if 'ring_skins' not in options:
        options['ring_skins'] = [_default_arm_skin(index) for index, *_ in spec]
    with part.skinned(pk.SKIN_ARM_L):
        return part.loft(rings, region, refs=refs, **options)


def _default_leg_skin(index):
    if index <= 0.01:
        return pk.SKIN_HIP_SOCKET_L
    if 1.85 <= index <= 2.25:
        return pk.SKIN_KNEE_HI_L
    if 2.85 <= index <= 3.30:
        return pk.SKIN_KNEE_LO_L
    if 4.8 <= index < 5.5:
        return pk.SKIN_ANKLE_HI_L
    if 5.5 <= index < 6.5:
        return pk.SKIN_ANKLE_L
    if index >= 6.5:
        return pk.SKIN_ANKLE_IN_L
    return pk.SKIN_LEG_L


def _leg_stack(part, body, spec, region, **options):
    rings = [pk.leg_ring(body, index, grow, y=rest[0] if rest else None) for index, grow, *rest in spec]
    refs = [pk.leg_ring(body, index, 0.0, y=rest[0] if rest else None) for index, grow, *rest in spec]
    if 'ring_skins' not in options:
        options['ring_skins'] = [_default_leg_skin(index) for index, *_ in spec]
    with part.skinned(pk.SKIN_LEG_L):
        return part.loft(rings, region, refs=refs, **options)


def _pelvis_shell(part, body, region, *, grow=CLOTH, hips_grow=None, top=1.168, ao=0.0):
    hg = grow + 0.002 if hips_grow is None else hips_grow
    cell_tags, start_cap_tag = pk.pelvis_cell_tags()
    return _torso_stack(part, body, [('crotch', grow), ('hips', hg), ('belt', grow), ('belt', grow, {'y': top})],
                        region, cap_start=True, ao=ao, cell_tags=cell_tags, start_cap_tag=start_cap_tag)


def _belt(part, body, height, grow, width, region, *, bulge=0.008, ao=-0.05):
    half = width / 2
    rows = [(height - half, grow), (height, grow + bulge), (height + half, grow)]
    return _torso_stack(part, body, rows, region, ao=ao)


def _front_strip(part, body, rows, region, **options):
    rings, refs = [], []
    for height, half, grow in rows:
        rings.append([pk.torso_point(body, height, half, grow), pk.torso_point(body, height, -half, grow)])
        refs.append([pk.torso_point(body, height, half), pk.torso_point(body, height, -half)])
    with part.skinned(pk.SKIN_TORSO):
        return part.loft(rings, region, refs=refs, closed=False, toward=Z, **options)


def _torso_plate(part, body, height, facet_index, grow, width, tall, depth, region, **options):
    ring_pts = pk.torso_ring(body, height, grow)
    center, normal, _ = pk.facet(ring_pts, facet_index)
    anchor, _, _ = pk.facet(pk.torso_ring(body, height), facet_index)
    with part.skinned(pk.SKIN_TORSO), part.anchored(anchor):
        part.plate(center, normal, Y, width, tall, depth, region, **options)


def _shoulder_strap(part, body, region, *, x=0.068, half=0.014, grow=0.032, low_front=1.30, low_back=1.36):
    sh, nb = body.torso['shoulder'], body.torso['neck_base']

    def _top_y(px):
        t = max(0.0, min(1.0, (px - nb.w) / max(1e-4, sh.w - nb.w)))
        return nb.y + t * (sh.y - nb.y) + grow + 0.008

    rows = [('back', low_back), ('back', 1.49), ('back', sh.y), ('top', 0.0),
            ('front', sh.y), ('front', 1.465), ('front', 1.38), ('front', low_front)]
    rings, refs = [], []
    for side, height in rows:
        if side == 'top':
            center = sh.zc
            y_in, y_out = _top_y(x - half), _top_y(x + half)
            rings.append([V(x - half, y_in, center), V(x + half, y_out, center)])
            refs.append([V(x - half, y_in - grow, center), V(x + half, y_out - grow, center)])
        else:
            limit = pk.station_at(body, height).w * 0.94
            x_in = min(x - half, limit - half)
            x_out = min(x + half, limit)
            rings.append([pk.torso_point(body, height, x_in, grow, side), pk.torso_point(body, height, x_out, grow, side)])
            refs.append([pk.torso_point(body, height, x_in, 0.0, side), pk.torso_point(body, height, x_out, 0.0, side)])
    with part.skinned(pk.SKIN_TORSO):
        part.loft(rings[:3], region, refs=refs[:3], closed=False, toward=-Z, ao=-0.04)
        part.loft(rings[2:5], region, refs=refs[2:5], closed=False, toward=Y, ao=0.02)
        part.loft(rings[4:], region, refs=refs[4:], closed=False, toward=Z, ao=0.02)


def _hat_hair(part, shape, *, temple=-0.018, side=-0.026, back=-0.108, grow=0.011):
    pk.head_shell(part, 'hair', grow, front=BROW + 0.008, temple=BROW + temple, side=BROW + side,
                  back=BROW + back, top_lift=0.003, shape=shape)


def _head_facet(height, index, grow, shape=ENVELOPE):
    return pk.facet(pk.head_ring(shape, height, grow), index)


# --------------------------------------------------------------------------
# 6 New Cyberpunk Torsos (each <= 516 tris)
# --------------------------------------------------------------------------

def torso_cyber_corp_suit(part, body):
    """High-collar corporate executive cyber-blazer with crisp standing collar, lapels & chrome cuffs."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.018, {'y': 1.052, 'hem': 0.013}),
        ('belt', 0.017),
        ('waist', 0.015),
        ('ribs', 0.016),
        ('chest', 0.018),
        ('shoulder', 0.017),
        ('neck_base', 0.010),
        ('neck_base', 0.014, {'y': neck + 0.036, 'back': 0.008, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary'] * 6 + ['accent'],
        band_ao=[-0.08, -0.02, 0.0, 0.02, 0.04, 0.02, 0.16])
    # Sleek glowing cyber-tie + armored corporate lapel panels + chest badge.
    _front_strip(part, body, [
        (1.135, 0.014, 0.026),
        (1.260, 0.016, 0.025),
        (1.360, 0.016, 0.026),
        (chest_y, 0.016, 0.028),
        (sh_y, 0.014, 0.026),
        (neck - 0.004, 0.013, 0.019),
    ], 'accent', ao=0.18)
    _torso_plate(part, body, 1.448, 1, 0.028, 0.052, 0.024, 0.009, 'metal', shrink=0.84, ao=0.12)
    _torso_plate(part, body, 1.448, 3, 0.028, 0.046, 0.040, 0.009, 'secondary', shrink=0.84, ao=0.04)
    _belt(part, body, 1.135, 0.017, 0.040, 'secondary', bulge=0.007, ao=-0.06)
    _torso_plate(part, body, 1.135, 2, 0.028, 0.048, 0.032, 0.010, 'metal', shrink=0.86, ao=0.12)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.011), (1, 0.013), (2, 0.012), (3, 0.010),
            (4, 0.011), (5.5, 0.012), (5.7, 0.011), (6.0, 0.010), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['primary'] * 5 + ['accent', 'metal', 'metal'],
            band_ao=[0.0, 0.02, 0.0, -0.04, 0.0, 0.16, 0.06, -0.20])


def torso_cyber_ripperdoc(part, body):
    """Neo-medical ripperdoc tech coat over dark tactical scrubs with glowing chest monitor."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.020, {'y': 1.036, 'hem': 0.014}),
        ('belt', 0.019),
        ('waist', 0.017),
        ('ribs', 0.017),
        ('chest', 0.019),
        ('shoulder', 0.017),
        ('neck_base', 0.010),
        ('neck_base', 0.016, {'y': neck + 0.040, 'back': 0.012, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary'] * 6 + ['secondary'],
        band_ao=[-0.06, -0.02, 0.0, 0.02, 0.04, 0.02, 0.08])
    # Dark surgical vest panel + glowing cyan diagnostic readout chest plate!
    _front_strip(part, body, [
        (1.060, 0.036, 0.027),
        (1.220, 0.038, 0.026),
        (1.360, 0.040, 0.026),
        (chest_y, 0.042, 0.028),
        (sh_y, 0.038, 0.026),
        (neck - 0.004, 0.026, 0.019),
    ], 'secondary', ao=-0.04)
    _torso_plate(part, body, 1.435, 1, 0.030, 0.056, 0.048, 0.010, 'metal', shrink=0.86, ao=0.06)
    _torso_plate(part, body, 1.435, 1, 0.038, 0.038, 0.026, 0.006, 'accent', shrink=0.90, ao=0.22)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.011), (1, 0.013), (2, 0.012), (3, 0.010),
            (4, 0.011), (5.5, 0.013), (5.7, 0.012), (6.0, 0.010), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['primary', 'primary', 'primary', 'secondary', 'metal', 'accent', 'metal', 'metal'],
            band_ao=[0.0, 0.02, 0.0, -0.06, 0.04, 0.18, 0.04, -0.20])


def torso_cyber_heavy_exo(part, body):
    """Heavy corporate tactical exo-rig with beveled carapace, glowing core & armored pauldrons."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.018, {'y': 1.072, 'hem': 0.012}),
        ('belt', 0.016),
        ('waist', 0.015),
        ('ribs', 0.019),
        ('chest', 0.023),
        ('shoulder', 0.019),
        ('neck_base', 0.012),
        ('neck_base', 0.018, {'y': neck + 0.044, 'back': 0.014, 'skin': SKIN_NECK}),
    ], 'secondary', sleeves=True,
        band_regions=['secondary', 'secondary', 'primary', 'primary', 'primary', 'metal', 'accent'],
        band_ao=[-0.08, -0.04, 0.04, 0.06, 0.04, 0.06, 0.18])
    # Sculpted glowing exo-core strip + reinforced pectoral chestplate.
    _front_strip(part, body, [
        (1.240, 0.022, 0.029),
        (1.360, 0.026, 0.031),
        (chest_y, 0.028, 0.034),
        (sh_y, 0.020, 0.030),
    ], 'metal', ao=0.06)
    _torso_plate(part, body, chest_y - 0.010, 2, 0.036, 0.044, 0.056, 0.008, 'accent', shrink=0.86, ao=0.22)
    _belt(part, body, 1.132, 0.017, 0.050, 'secondary', bulge=0.008, ao=-0.08)
    _torso_plate(part, body, 1.132, 2, 0.029, 0.054, 0.040, 0.010, 'metal', shrink=0.84, ao=0.10)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.011), (1, 0.013), (2, 0.012), (3, 0.009),
            (4, 0.012), (5.5, 0.013), (5.7, 0.011), (6.0, 0.010), (6.0, 0.000, 0.654),
        ], 'secondary', armhole=armhole,
            band_regions=['secondary', 'secondary', 'metal', 'metal', 'metal', 'accent', 'metal', 'metal'],
            band_ao=[0.0, 0.0, 0.04, 0.02, 0.04, 0.18, 0.02, -0.20])
        with part.skinned(SKIN_PAULDRON_L):
            part.loft([pk.arm_ring(body, 0.82, 0.025), pk.arm_ring(body, 1.18, 0.027), pk.arm_ring(body, 1.50, 0.018)],
                      'primary', cap_start=False, cap_end=True, band_regions=['primary', 'metal'], ao=0.06)


def torso_cyber_street_bomber(part, body):
    """Cropped neon-collar techwear street bomber jacket with chest harness & utility cuffs."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.017, {'y': 1.078, 'hem': 0.012}),
        ('belt', 0.019),
        ('waist', 0.017),
        ('ribs', 0.018),
        ('chest', 0.020),
        ('shoulder', 0.018),
        ('neck_base', 0.011),
        ('neck_base', 0.016, {'y': neck + 0.040, 'widen': 0.003, 'back': 0.010, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'primary', 'primary', 'primary', 'primary', 'primary', 'accent'],
        band_ao=[-0.08, 0.0, 0.02, 0.04, 0.04, 0.02, 0.20])
    # Central dark tactical zipper + glowing chest strip + chest rig buckle.
    _front_strip(part, body, [
        (1.135, 0.016, 0.028),
        (1.260, 0.016, 0.027),
        (1.360, 0.016, 0.028),
        (chest_y, 0.016, 0.030),
        (sh_y, 0.014, 0.028),
    ], 'secondary', ao=-0.06)
    _torso_plate(part, body, 1.430, 1, 0.032, 0.056, 0.042, 0.009, 'secondary', shrink=0.84, ao=-0.04)
    _torso_plate(part, body, 1.430, 3, 0.032, 0.052, 0.022, 0.008, 'accent', shrink=0.88, ao=0.20)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.012), (1, 0.015), (2, 0.014), (3, 0.011),
            (4, 0.012), (5.5, 0.014), (5.7, 0.011), (6.0, 0.010), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['primary', 'primary', 'secondary', 'primary', 'primary', 'accent', 'secondary', 'secondary'],
            band_ao=[0.02, 0.04, -0.06, 0.02, 0.02, 0.18, -0.04, -0.20])


def torso_cyber_nomad_vest(part, body):
    """Badlands cyber-nomad layered armored leather vest over rugged tech sleeves."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.018, {'y': 1.072, 'hem': 0.012}),
        ('belt', 0.018),
        ('waist', 0.016),
        ('ribs', 0.017),
        ('chest', 0.019),
        ('shoulder', 0.018),
        ('neck_base', 0.011),
        ('neck_base', 0.015, {'y': neck + 0.034, 'back': 0.008, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'metal', 'secondary'],
        band_ao=[-0.08, -0.02, 0.0, 0.02, 0.04, 0.04, -0.04])
    # Welded scrap-steel sternum plate + glowing nomad comm beacon + heavy belt.
    _front_strip(part, body, [
        (1.240, 0.032, 0.027),
        (1.360, 0.036, 0.028),
        (chest_y, 0.038, 0.030),
        (sh_y - 0.012, 0.032, 0.028),
    ], 'metal', ao=0.06)
    _torso_plate(part, body, 1.445, 3, 0.032, 0.046, 0.036, 0.010, 'accent', shrink=0.82, ao=0.18)
    _belt(part, body, 1.132, 0.018, 0.052, 'secondary', bulge=0.008, ao=-0.08)
    _torso_plate(part, body, 1.132, 2, 0.030, 0.054, 0.042, 0.011, 'metal', shrink=0.84, ao=0.10)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.010), (1, 0.012), (2, 0.011), (3, 0.010),
            (4, 0.011), (5.5, 0.013), (5.7, 0.010), (6.0, 0.010), (6.0, 0.000, 0.654),
        ], 'secondary', armhole=armhole,
            band_regions=['secondary', 'secondary', 'metal', 'secondary', 'secondary', 'accent', 'metal', 'metal'],
            band_ao=[0.0, 0.0, 0.06, -0.04, 0.0, 0.16, 0.04, -0.20])


def torso_cyber_idol_jacket(part, body):
    """Cropped holographic synth-pop stage jacket with neon collar, glowing trim & inner crop."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.016, {'y': 1.074, 'hem': 0.011}),
        ('belt', 0.014),
        ('waist', 0.013),
        ('ribs', 0.015),
        ('chest', 0.017),
        ('shoulder', 0.016),
        ('neck_base', 0.009),
        ('neck_base', 0.014, {'y': neck + 0.034, 'widen': 0.003, 'back': 0.008, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'accent', 'primary', 'primary', 'primary', 'primary', 'accent'],
        band_ao=[-0.04, 0.18, 0.02, 0.04, 0.06, 0.04, 0.22])
    # Sleek dark inner top V-front + glowing neon heart/star stage emblem!
    _front_strip(part, body, [
        (1.135, 0.034, 0.023),
        (1.250, 0.034, 0.022),
        (1.360, 0.036, 0.024),
        (chest_y, 0.038, 0.026),
        (sh_y, 0.036, 0.024),
        (neck - 0.004, 0.024, 0.017),
    ], 'secondary', ao=-0.04)
    _torso_plate(part, body, 1.430, 2, 0.030, 0.056, 0.040, 0.008, 'accent', shrink=0.80, ao=0.24)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.010), (1, 0.013), (2, 0.012), (3, 0.010),
            (4, 0.011), (5.5, 0.013), (5.7, 0.011), (6.0, 0.010), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['primary', 'accent', 'primary', 'primary', 'primary', 'accent', 'metal', 'metal'],
            band_ao=[0.02, 0.18, 0.02, -0.02, 0.02, 0.20, 0.06, -0.20])


# --------------------------------------------------------------------------
# 3 New Cyberpunk Legs (each <= 420 tris)
# --------------------------------------------------------------------------

def legs_cyber_exo_greaves(part, body):
    """Armored cybernetic combat greaves with glowing knee strips & heavy mag-boots."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', ao=-0.04)
    with part.mirrored():
        _leg_stack(part, body, [
            (0, CLOTH), (1, 0.012), (2, 0.013), (3, 0.015), (4, 0.015),
            (5, 0.017), (6, 0.016), (7, 0.012),
        ], 'primary',
            band_regions=['secondary', 'primary', 'accent', 'metal', 'primary', 'metal', 'metal'],
            band_ao=[0.0, 0.02, 0.20, 0.06, 0.02, 0.04, -0.08])
        # Angular armored shin guard plate on front facet!
        center, normal, _ = pk.facet(pk.leg_ring(body, 3.6, 0.017), 1)
        with part.skinned(pk.SKIN_LEG_L), part.anchored(pk.facet(pk.leg_ring(body, 3.6), 1)[0]):
            part.plate(center, normal, Y, 0.068, 0.115, 0.016, 'metal', shrink=0.78, ao=0.08)
        pk.build_foot(part, body, 'metal', grow=0.013, sole=0.022, sole_region='accent')


def legs_cyber_tech_cargos(part, body):
    """Strapped urban techwear cargo joggers with glowing calf bands & chunky hover-sneakers."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', ao=-0.04)
    with part.mirrored():
        _leg_stack(part, body, [
            (0, CLOTH), (1, 0.011), (2, 0.011), (3, 0.012), (4, 0.012),
            (5, 0.013), (6, 0.011), (7, 0.009),
        ], 'secondary',
            band_regions=['secondary', 'secondary', 'secondary', 'primary', 'accent', 'secondary', 'metal'],
            band_ao=[0.0, 0.0, 0.0, 0.02, 0.18, -0.04, -0.06])
        pk.build_foot(part, body, 'primary', grow=0.012, sole=0.022, sole_region='accent')


def legs_cyber_pleated_tech(part, body):
    """Sleek cyber-streetwear knee-length armored skirt (y >= 0.435) with neon hem & chrome boots."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', ao=-0.04)
    # Sleek knee-length hem at y=0.435 (tight modern techwear flare, covers [0.32..0.52] shin band!).
    skirt_rings = pk.skirt_tail_rings(body, [
        {'y': 1.156, 'clearance': 0.004, 'back_x': 0.003, 'front_x': 0.003},
        {'y': 0.920, 'clearance': 0.007, 'back_x': 0.004, 'front_x': 0.004, 'front_pad': 0.012, 'back_pad': 0.014},
        {'y': 0.640, 'clearance': 0.013, 'back_x': 0.005, 'front_x': 0.005, 'front_pad': 0.015, 'back_pad': 0.017},
        {'y': 0.435, 'clearance': 0.018, 'back_x': 0.005, 'front_x': 0.005, 'front_pad': 0.018, 'back_pad': 0.020},
    ], two_sided_margin=0.005)
    skirt_cells = pk.skirt_cell_skins([1.0, 0.22, 0.04, 0.0], [1.0, 0.92, 0.96, 0.0], [1.0, 0.18, 0.04, 0.0])
    with part.mirrored():
        part.loft(skirt_rings, 'primary', cell_skins=skirt_cells, closed=False,
                  band_regions=['primary', 'secondary', 'accent'], band_ao=[0.02, 0.04, 0.22],
                  two_sided=True, thickness=0.004, inner_region='secondary', inner_ao=-0.20)
        _leg_stack(part, body, [(0, 0.003), (2, 0.004), (3, 0.004), (5, 0.006), (6, 0.008), (7, 0.008)],
                   'secondary', band_regions=['secondary', 'secondary', 'secondary', 'metal', 'metal'],
                   band_ao=[-0.08, -0.04, 0.0, 0.06, 0.02])
        pk.build_foot(part, body, 'metal', grow=0.010, sole=0.016, sole_region='accent', top=0.90, ao=0.04)


# --------------------------------------------------------------------------
# 6 New Cyberpunk Headwear (each <= 166 tris, hides_hair=True with integrated hair)
# --------------------------------------------------------------------------

def headwear_cyber_oni_mask(part, shape=ENVELOPE):
    """Street Samurai wraparound Oni half-mask with glowing fangs/vents + dramatic swept Oni horns."""
    part.skin = pk.SKIN_HEAD
    _hat_hair(part, shape, temple=-0.022, side=-0.040, back=-0.126, grow=0.014)
    # Wraparound armored lower-face Oni mask wrapping cheek-to-cheek (cols 0,1,2,3) over jaw/nose!
    y_bot, y_mid, y_top = pk.HEAD_Y['chin'] + 0.010, pk.HEAD_Y['jaw'] + 0.018, pk.HEAD_Y['cheek'] + 0.006
    m_rings = []
    for y_val, g_val in ((y_bot, 0.014), (y_mid, 0.022), (y_top, 0.016)):
        r = pk.head_ring(shape, y_val, g_val)
        m_rings.append([r[0], r[1], r[2], r[3]])
    part.loft(m_rings, 'secondary', closed=False, toward=Z, ao=-0.04)
    # Glowing crimson/cyan Oni fang vent stripes across front cheeks!
    front_m = pk.head_front_z(shape, y_mid, 0.024)
    with part.mirrored():
        part.plate(V(0.028, y_mid - 0.004, front_m + 0.001), Z, Y, 0.028, 0.014, 0.006, 'accent', shrink=0.84, ao=0.24)
    # Sleek armored brow headband + dramatic bold swept Oni horns!
    low = BROW + 0.004
    part.loft([pk.head_ring(shape, low, 0.017), pk.head_ring(shape, low + 0.024, 0.018)], 'metal', ao=0.06)
    front = pk.head_front_z(shape, low + 0.016, 0.018)
    with part.mirrored():
        part.tube([V(0.034, low + 0.016, front - 0.002),
                   V(0.066, low + 0.054, front + 0.026),
                   V(0.078, low + 0.106, front + 0.014)],
                  [0.017, 0.012, 0.003], 4, 'accent', up=Z, cap_start=False, cap_end=True, ao=0.20)


def headwear_cyber_vr_visor(part, shape=ENVELOPE):
    """Wrap-around glowing netrunner VR/AR visor deck with temple jack over swept hair."""
    part.skin = pk.SKIN_HEAD
    _hat_hair(part, shape, temple=-0.022, side=-0.038, back=-0.126, grow=0.014)
    # Sleek wraparound VR goggles block + glowing front optical visor bar + side antenna!
    y_lo, y_hi = 1.832, 1.894
    r_in = pk.head_ring(shape, y_lo, 0.018)
    r_mid = pk.head_ring(shape, (y_lo + y_hi) * 0.5, 0.026)
    r_hi = pk.head_ring(shape, y_hi, 0.018)
    part.loft([r_in, r_mid, r_hi], 'secondary', ao=-0.04)
    front = pk.head_front_z(shape, (y_lo + y_hi) * 0.5, 0.026)
    part.plate(V(0.0, (y_lo + y_hi) * 0.5, front + 0.001), Z, Y, 0.128, 0.042, 0.010, 'accent', shrink=0.88, ao=0.24)
    sx = pk.head_side_x(shape, 1.870, 0.024)
    part.tube([V(sx, 1.870, pk.HEAD_Z + 0.006), V(sx + 0.012, 1.985, pk.HEAD_Z - 0.006)],
              [0.007, 0.003], 4, 'metal', up=Z, cap_end=True, ao=0.10)


def headwear_cyber_mech_helm(part, shape=ENVELOPE):
    """Synty Sci-Fi angled tactical assault helmet: sloped aerodynamic crown, recessed wrap visor & mandible guard."""
    part.skin = pk.SKIN_HEAD
    grow = 0.022
    # Sculpted aerodynamic tapered trooper shell (narrow jaw mandible -> wide armored brow hood -> swept tapered dome!).
    r_chin = [V(p.x * 0.88, pk.HEAD_Y['plug'] + 0.010, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.04 + 0.008)
              for p in pk.head_ring(shape, pk.HEAD_Y['chin'], grow)]
    r_jaw = [V(p.x * 0.98, pk.HEAD_Y['jaw'] + 0.006, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.08 + 0.010)
             for p in pk.head_ring(shape, pk.HEAD_Y['jaw'], grow)]
    # Recessed dark wrap visor band at eye height!
    r_eye = [V(p.x * 0.94, pk.HEAD_Y['cheek'] + 0.024, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 0.96)
             for p in pk.head_ring(shape, BROW - 0.018, grow)]
    # Aggressive overhanging brow visor hood jutting forward over the visor!
    r_brow = [V(p.x * 1.04, BROW + 0.006, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.08 + (0.018 if i in (1, 2) else 0.0))
              for i, p in enumerate(pk.head_ring(shape, BROW, grow))]
    # Tapered sloped crown (NOT a tall flat soup-can cylinder!)
    r_top = [V(p.x * 0.72, pk.HEAD_Y['crown'] + 0.008, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 0.82 - 0.012)
             for p in pk.head_ring(shape, pk.HEAD_Y['upper'], grow)]
    part.loft([r_chin, r_jaw, r_eye, r_brow, r_top], 'primary',
              tip_end=V(0.0, pk.HEAD_Y['crown'] + 0.024, pk.HEAD_Z - 0.016),
              band_regions=['secondary', 'secondary', 'primary', 'primary', 'primary'],
              band_ao=[-0.08, -0.14, 0.06, 0.08, 0.10])
    # Glowing wraparound horizontal tactical optic visor strip tucked under the overhanging brow hood!
    eye_y = pk.HEAD_Y['cheek'] + 0.024
    front_v = pk.head_front_z(shape, eye_y, grow)
    part.plate(V(0.0, eye_y, front_v + 0.004), Z, Y, 0.126, 0.024, 0.010, 'accent', shrink=0.88, ao=0.24)
    # Chiseled metallic respirator vent on chin mandible + angled ear comms pods!
    front_c = pk.head_front_z(shape, pk.HEAD_Y['jaw'] - 0.004, grow + 0.010)
    part.plate(V(0.0, pk.HEAD_Y['jaw'] - 0.004, front_c + 0.004), Z, Y, 0.056, 0.044, 0.012, 'metal', shrink=0.78, ao=0.06)
    with part.mirrored():
        sx = pk.head_side_x(shape, 1.860, grow)
        part.box(V(sx + 0.010, 1.860, pk.HEAD_Z - 0.006), (0.020, 0.062, 0.052), 'metal', ao=0.08)


def headwear_cyber_mohawk_implant(part, shape=ENVELOPE):
    """Segmented 3-spike punk cyber-mohawk crest over shaved tech-cap with glowing temple neural jacks."""
    part.skin = pk.SKIN_HEAD
    pk.head_shell(part, 'secondary', 0.011, front=BROW + 0.010, temple=BROW - 0.018, side=BROW - 0.030,
                  back=BROW - 0.105, top_lift=0.004, shape=shape, ao=-0.06)
    # 3 distinct swept punk mohawk spikes (front, tall crown, rear) instead of one flat wedge!
    top_y = pk.HEAD_Y['crown']
    spikes = [
        (V(0.0, BROW + 0.034, pk.HEAD_Z + 0.072), V(0.0, top_y + 0.072, pk.HEAD_Z + 0.095), 0.022, 0.004),
        (V(0.0, top_y + 0.008, pk.HEAD_Z + 0.006), V(0.0, top_y + 0.092, pk.HEAD_Z + 0.018), 0.026, 0.004),
        (V(0.0, top_y - 0.010, pk.HEAD_Z - 0.068), V(0.0, top_y + 0.062, pk.HEAD_Z - 0.095), 0.022, 0.004),
    ]
    for p0, p1, r0, r1 in spikes:
        part.prism(p0, p1, r0, r1, 4, 'hair', up=Z, cap_start=False, ao=0.08)
    # Glowing metallic temple neural interface rails on both sides!
    with part.mirrored():
        sx = pk.head_side_x(shape, BROW - 0.008, 0.013)
        part.plate(V(sx, BROW - 0.008, pk.HEAD_Z + 0.014), X, Y, 0.044, 0.020, 0.009, 'metal', shrink=0.84, ao=0.08)
        part.plate(V(sx + 0.009, BROW - 0.008, pk.HEAD_Z + 0.014), X, Y, 0.022, 0.009, 0.004, 'accent', shrink=0.90, ao=0.24)


def headwear_cyber_cat_headphones(part, shape=ENVELOPE):
    """Synth-pop idol glowing cyber-cat-ear headphones resting cleanly over a sleek lifted bob."""
    part.skin = pk.SKIN_HEAD
    # Sleek flared bob haircut lifted cleanly above eyebrows so face & eyes shine!
    pk.head_shell(part, 'hair', 0.016, front=BROW + 0.006, temple=BROW - 0.062, side=BROW - 0.118,
                  back=BROW - 0.138, top_lift=0.010, flare=0.014, shape=shape)
    top_y = pk.HEAD_Y['crown'] + 0.024
    part.box(V(0.0, top_y, pk.HEAD_Z - 0.002), (0.184, 0.018, 0.032), 'secondary', ao=0.04)
    with part.mirrored():
        sx = pk.head_side_x(shape, 1.845, 0.020)
        part.prism(V(sx + 0.008, 1.882, pk.HEAD_Z - 0.002), V(0.088, top_y, pk.HEAD_Z - 0.002),
                   0.012, 0.011, 4, 'secondary', up=Z, cap_start=False, cap_end=False, ao=0.02)
        part.box(V(sx + 0.010, 1.850, pk.HEAD_Z - 0.004), (0.024, 0.078, 0.064), 'secondary', ao=0.04)
        part.plate(V(sx + 0.022, 1.850, pk.HEAD_Z - 0.004), X, Y, 0.044, 0.044, 0.006, 'accent', shrink=0.86, ao=0.24)
        part.prism(V(0.056, top_y + 0.006, pk.HEAD_Z - 0.002), V(0.074, top_y + 0.068, pk.HEAD_Z - 0.002),
                   0.022, 0.004, 4, 'accent', up=Z, cap_start=False, ao=0.22)


def headwear_cyber_nomad_goggles(part, shape=ENVELOPE):
    """Badlands scavenger bandana/head-wrap with chunky twin glowing goggles on forehead."""
    part.skin = pk.SKIN_HEAD
    low = BROW + 0.002
    pk.head_shell(part, 'primary', 0.018, front=low, temple=low - 0.012, side=low - 0.028, back=low - 0.056,
                  top_lift=0.008, shape=shape, ao=0.02)
    # Twin glowing scavenger goggle lenses on forehead + central bridge (compact <= 156 tris!).
    front = pk.head_front_z(shape, low + 0.022, 0.021)
    part.box(V(0.0, low + 0.022, front + 0.004), (0.044, 0.014, 0.014), 'secondary', ao=-0.06)
    with part.mirrored():
        part.prism(V(0.036, low + 0.022, front - 0.004), V(0.036, low + 0.022, front + 0.020),
                   0.025, 0.023, 4, 'metal', up=Y, cap_start=False, cap_end=True, ao=0.08)
        part.prism(V(0.036, low + 0.022, front + 0.019), V(0.036, low + 0.022, front + 0.025),
                   0.017, 0.015, 4, 'accent', up=Y, cap_start=False, cap_end=True, ao=0.24)
    _hat_hair(part, shape, back=-0.112, grow=0.011)


# --------------------------------------------------------------------------
# 3 New Cyberpunk Back Gear (each <= 134 tris)
# --------------------------------------------------------------------------

def back_cyber_jet_thruster(part, body):
    """Twin angled micro-thruster exo-jetpack with glowing exhaust nozzles & straps."""
    back = pk.torso_surface_z(body, 1.40, 0.0, 0.015, 'back')
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.40, 0.0, 0.0, 'back')):
        part.box(V(0, 1.425, back - 0.048), (0.220, 0.270, 0.084), 'secondary', ao=-0.04)
        part.plate(V(0, 1.430, back - 0.090), -Z, Y, 0.105, 0.130, 0.010, 'accent', shrink=0.88, ao=0.22)
        for side in (-1, 1):
            part.tube([
                V(side * 0.115, 1.545, back - 0.062),
                V(side * 0.128, 1.295, back - 0.088),
            ], [0.042, 0.052], 6, 'metal', up=Z, cap_start=True, cap_end=True, ao=0.08)
            part.prism(V(side * 0.128, 1.295, back - 0.088), V(side * 0.132, 1.245, back - 0.095),
                       0.040, 0.026, 6, 'accent', up=Z, cap_start=False, cap_end=True, ao=0.24)
    with part.mirrored():
        _shoulder_strap(part, body, 'secondary', low_front=1.28)


def back_cyber_data_rig(part, body):
    """Netrunner spinal neural server deck with glowing cooling fins & comms whip."""
    back = pk.torso_surface_z(body, 1.40, 0.0, 0.015, 'back')
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.40, 0.0, 0.0, 'back')):
        part.box(V(0, 1.385, back - 0.056), (0.180, 0.370, 0.098), 'secondary', ao=-0.04)
        for side in (-1, 1):
            part.box(V(side * 0.105, 1.390, back - 0.082), (0.022, 0.300, 0.062), 'accent', ao=0.20)
        part.tube([V(0.068, 1.565, back - 0.056), V(0.076, 1.780, back - 0.068)],
                  [0.008, 0.004], 4, 'metal', up=Z, cap_end=True, ao=0.10)
    with part.mirrored():
        _shoulder_strap(part, body, 'secondary', low_front=1.28)


def back_cyber_drone_dock(part, body):
    """Rigger magnetic spine dock carrying an angled V-wing stealth micro-drone."""
    back = pk.torso_surface_z(body, 1.40, 0.0, 0.015, 'back')
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.40, 0.0, 0.0, 'back')):
        # Tapered armored dock spine + central stealth fuselage + swept V-wing shrouds + glowing thruster core!
        part.box(V(0, 1.390, back - 0.046), (0.200, 0.290, 0.074), 'secondary', taper=(0.82, 0.90), ao=-0.04)
        part.box(V(0, 1.410, back - 0.095), (0.125, 0.210, 0.052), 'primary', taper=(0.76, 0.88), ao=0.06)
        part.plate(V(0, 1.425, back - 0.122), -Z, Y, 0.068, 0.068, 0.012, 'accent', shrink=0.82, ao=0.24)
        for sx in (-1, 1):
            part.prism(V(sx * 0.062, 1.445, back - 0.092), V(sx * 0.175, 1.355, back - 0.118),
                       0.048, 0.016, 4, 'metal', up=Z, cap_start=False, cap_end=True, ao=0.08)
    with part.mirrored():
        _shoulder_strap(part, body, 'secondary', low_front=1.28)


# --------------------------------------------------------------------------
# 5 New Cyberpunk Held Items (hand_r <= 192 tris, hand_l <= 152 tris)
# --------------------------------------------------------------------------

def held_cyber_plasma_rifle(part):
    """Chunky Synty Sci-Fi pulse carbine with shrouded barrel, holo-optic & dual plasma coils (hand_r, Ranged_2H)."""
    xform = Matrix.Translation(V(-0.017, 0.022, 0.024)) @ Matrix.Rotation(math.radians(-13), 4, 'Y')
    with part.placed(xform):
        grip = Matrix.Rotation(math.radians(-14), 4, 'X')
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ grip):
            part.box(V(0, 0, 0), (0.022, 0.094, 0.044), 'secondary', taper=0.90)
        # Bold shrouded futuristic receiver + extended barrel shroud + prominent holo-sight + glowing side plasma rails!
        part.box(V(0, 0.062, 0.285), (0.040, 0.072, 0.480), 'primary', ao=0.06)
        part.box(V(0, 0.056, 0.590), (0.036, 0.056, 0.190), 'metal', ao=0.08)
        part.box(V(0, 0.064, 0.710), (0.024, 0.032, 0.080), 'secondary', ao=-0.04)
        # Elevated sci-fi holo-optic sight hood on top rail!
        part.box(V(0, 0.118, 0.240), (0.032, 0.044, 0.135), 'metal', ao=0.08)
        part.plate(V(0, 0.118, 0.308), Z, Y, 0.022, 0.026, 0.005, 'accent', ao=0.24)
        for side in (-1, 1):
            part.plate(V(side * 0.021, 0.064, 0.335), X * side, Y, 0.380, 0.022, 0.006, 'accent', ao=0.24)
        part.box(V(0, 0.016, 0.165), (0.024, 0.048, 0.054), 'secondary', ao=-0.08)


def held_cyber_mono_blade(part):
    """Heavy cybernetic mono-edge mantis wakizashi with glowing plasma cutting edge (hand_r)."""
    part.tube([V(0, -0.090, 0), V(0, 0.0, 0), V(0, 0.090, 0)], [0.018, 0.020, 0.018], 6, 'secondary',
              up=Z, cap_start=True, cap_end=True)
    part.box(V(0, 0.105, 0.008), (0.038, 0.024, 0.135), 'metal', ao=0.08)
    # Wide angular cyber cleaver spine + glowing plasma cutting edge along +Z!
    part.loft([
        [V(-0.007, 0.118, -0.022), V(0.007, 0.118, -0.022), V(0.0, 0.118, 0.044)],
        [V(-0.006, 0.720, -0.018), V(0.006, 0.720, -0.018), V(0.0, 0.720, 0.052)],
    ], 'metal', tip_end=V(0.0, 0.900, 0.062), ao=0.06)
    part.loft([
        [V(-0.003, 0.120, 0.038), V(0.003, 0.120, 0.038), V(0.0, 0.120, 0.054)],
        [V(-0.003, 0.720, 0.046), V(0.003, 0.720, 0.046), V(0.0, 0.720, 0.062)],
    ], 'accent', tip_end=V(0.0, 0.900, 0.070), ao=0.24)


def held_cyber_energy_pistol(part):
    """Sleek high-tech cyber rail-pistol with glowing accelerator strip (hand_r)."""
    xform = Matrix.Translation(V(-0.014, 0.016, 0.022)) @ Matrix.Rotation(math.radians(-12), 4, 'Y')
    with part.placed(xform):
        grip = Matrix.Rotation(math.radians(-14), 4, 'X')
        with part.placed(Matrix.Translation(V(0, -0.014, 0.0)) @ grip):
            part.box(V(0, 0, 0), (0.022, 0.092, 0.040), 'secondary', taper=0.90)
        part.box(V(0, 0.054, 0.095), (0.030, 0.054, 0.240), 'metal', ao=0.08)
        part.box(V(0, 0.048, 0.220), (0.024, 0.036, 0.070), 'secondary', ao=-0.04)
        for side in (-1, 1):
            part.plate(V(side * 0.016, 0.058, 0.115), X * side, Y, 0.155, 0.014, 0.005, 'accent', ao=0.24)


def held_cyber_med_injector(part):
    """Ripperdoc glowing bio-stim hypospray / cyber-diagnostic tool aimed forward along +Z (hand_r)."""
    xform = Matrix.Translation(V(-0.008, 0.016, 0.022)) @ Matrix.Rotation(math.radians(-10), 4, 'Y')
    with part.placed(xform):
        part.tube([V(0, 0.0, -0.065), V(0, 0.0, 0.0), V(0, 0.0, 0.085)], [0.017, 0.018, 0.018], 6, 'secondary',
                  up=Y, cap_start=True, cap_end=True, ao=-0.04)
        # Glowing cyan bio-vial chamber + chrome needle nozzle at +Z!
        with part.placed(Matrix.Rotation(math.radians(90), 4, 'X')):
            part.lathe([(0.022, 0.085), (0.024, 0.155), (0.016, 0.170)], 6, 'accent', cap_end=True, ao=0.24)
            part.lathe([(0.009, 0.168), (0.003, 0.215)], 6, 'metal', cap_end=True, ao=0.12)


def held_cyber_scanner_pad(part):
    """Compact glowing holographic data tablet carried outward (+X) in hand_l."""
    part.box(V(0.021, 0.040, 0.014), (0.132, 0.184, 0.013), 'secondary', right=Z, up=Y, ao=-0.08)
    part.plate(V(0.0145, 0.040, 0.014), -X, Y, 0.110, 0.152, 0.003, 'accent', shrink=0.96, ao=0.24)
    part.box(V(0.021, 0.134, 0.014), (0.095, 0.018, 0.015), 'metal', right=Z, up=Y, ao=0.10)


# --------------------------------------------------------------------------
# Registry Exports for build_packs.py
# --------------------------------------------------------------------------

CYBERPUNK_EXTRA_PARTS = [
    ('torso', torso_cyber_corp_suit, 'Corp Exec Cyber-Suit', {}),
    ('torso', torso_cyber_ripperdoc, 'Ripperdoc Med-Coat', {}),
    ('torso', torso_cyber_heavy_exo, 'Heavy Tactical Exo-Rig', {}),
    ('torso', torso_cyber_street_bomber, 'Neon Street Bomber', {}),
    ('torso', torso_cyber_nomad_vest, 'Badlands Nomad Vest', {}),
    ('torso', torso_cyber_idol_jacket, 'Synth Idol Jacket', {}),
    ('legs', legs_cyber_exo_greaves, 'Exo Combat Greaves', {}),
    ('legs', legs_cyber_tech_cargos, 'Techwear Cargo Joggers', {}),
    ('legs', legs_cyber_pleated_tech, 'Neon Tech Skirt', {}),
    ('headwear', headwear_cyber_oni_mask, 'Oni Cyber Mask', {'hides_hair': True}),
    ('headwear', headwear_cyber_vr_visor, 'Netrunner VR Visor', {'hides_hair': True}),
    ('headwear', headwear_cyber_mech_helm, 'Corp Trooper Helm', {'hides_hair': True}),
    ('headwear', headwear_cyber_mohawk_implant, 'Chrome Mohawk Implant', {'hides_hair': True}),
    ('headwear', headwear_cyber_cat_headphones, 'Synth Cat-Ear Headset', {'hides_hair': True}),
    ('headwear', headwear_cyber_nomad_goggles, 'Nomad Scavenger Goggles', {'hides_hair': True}),
    ('back', back_cyber_jet_thruster, 'Micro-Thruster Jetpack', {}),
    ('back', back_cyber_data_rig, 'Spinal Data Server Rig', {}),
    ('back', back_cyber_drone_dock, 'Rigger Drone Cradle', {}),
]

CYBERPUNK_EXTRA_HELD = [
    (held_cyber_plasma_rifle, 'Plasma Pulse Carbine', 'hand_r'),
    (held_cyber_mono_blade, 'Mono-Edge Cleaver', 'hand_r'),
    (held_cyber_energy_pistol, 'Rail Energy Pistol', 'hand_r'),
    (held_cyber_med_injector, 'Bio-Stim Injector', 'hand_r'),
    (held_cyber_scanner_pad, 'Holo Scanner Tablet', 'hand_l'),
]


def cyberpunk_extra_presets(preset_fn):
    """Build 12 named Synty POLYGON Sci-Fi City / Cyberpunk-benchmarked presets."""
    return [
        # ---- Corporate & Security ----
        preset_fn('cyberpunk', 'cyber_corp_exec', 'Corp Executive', 'Walk_Formal_Loop',
                  {'skin': '#ecc8aa', 'hair': '#262832', 'primary': '#222838', 'secondary': '#181c28',
                   'accent': '#3ce6ff', 'metal': '#b8c8dc', 'eye': '#3ce6ff'},
                  body='body_athletic', head='head_angular', hair='hair_swept',
                  torso='torso_cyber_corp_suit', legs='legs_cyber_tech_cargos',
                  left='held_cyber_scanner_pad',
                  height=1.04, legRatio=0.95, shoulderWidth=1.10, torsoBulk=1.04, waistScale=0.95, limbThickness=1.02,
                  faceJaw=0.20, faceNose=0.20, faceBrow=-0.35, faceSmile=-0.15),
        preset_fn('cyberpunk', 'cyber_heavy_trooper', 'Heavy Exo-Trooper', 'Ranged_2H_Aiming',
                  {'skin': '#bc8358', 'hair': '#22242a', 'primary': '#d8e4f0', 'secondary': '#2a3248',
                   'accent': '#ff4458', 'metal': '#7888a4', 'eye': '#ff4458'},
                  body='body_athletic', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_cyber_heavy_exo', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_mech_helm', back='back_cyber_jet_thruster',
                  right='held_cyber_plasma_rifle',
                  height=1.05, legRatio=0.96, shoulderWidth=1.02, torsoBulk=1.02, limbThickness=1.00,
                  faceJaw=0.55, faceBrow=-0.45),
        preset_fn('cyberpunk', 'cyber_corp_sec', 'Corp Sec Officer', 'Pistol_Idle_Loop',
                  {'skin': '#d8a67e', 'hair': '#38302a', 'primary': '#2c3650', 'secondary': '#1c2030',
                   'accent': '#40f5ce', 'metal': '#92a2bc', 'eye': '#40f5ce'},
                  body='body_athletic', head='head_hero', hair='hair_short_part',
                  torso='torso_cyber_heavy_exo', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_mech_helm', right='held_cyber_energy_pistol',
                  height=1.02, legRatio=0.94, shoulderWidth=1.12, torsoBulk=1.06, limbThickness=1.04,
                  faceJaw=0.40, faceBrow=-0.35),
        # ---- Underground & Mercs ----
        preset_fn('cyberpunk', 'cyber_street_samurai', 'Street Samurai', 'Idle_Shield_Loop',
                  {'skin': '#e4b894', 'hair': '#1f222e', 'primary': '#b82848', 'secondary': '#242636',
                   'accent': '#40f5ce', 'metal': '#a6b6cc', 'eye': '#ff3e66'},
                  body='body_athletic', head='head_angular', hair='hair_swept',
                  torso='torso_cyber_street_bomber', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_oni_mask', right='held_cyber_mono_blade',
                  height=1.02, legRatio=0.95, shoulderWidth=1.10, torsoBulk=1.04, limbThickness=1.04,
                  faceJaw=0.35, faceBrow=-0.50, faceSmile=-0.30),
        preset_fn('cyberpunk', 'cyber_bounty_hunter', 'Bounty Hunter', 'Pistol_Idle_Loop',
                  {'skin': '#945d3b', 'hair': '#25242a', 'primary': '#584434', 'secondary': '#282632',
                   'accent': '#ff9e38', 'metal': '#8e9cb2', 'eye': '#ff9e38'},
                  body='body_heavy', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_cyber_nomad_vest', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_nomad_goggles', back='back_cyber_jet_thruster',
                  right='held_cyber_energy_pistol',
                  height=1.04, legRatio=0.93, shoulderWidth=1.14, torsoBulk=1.10, limbThickness=1.08,
                  faceJaw=0.60, faceBrow=-0.45, faceSmile=-0.25),
        preset_fn('cyberpunk', 'cyber_bio_mechanic', 'Chrome Punk', 'Idle_Shield_Loop',
                  {'skin': '#ecc8aa', 'hair': '#f64c87', 'primary': '#38305a', 'secondary': '#202230',
                   'accent': '#40f5ce', 'metal': '#b8c8dc', 'eye': '#f64c87'},
                  body='body_slim', head='head_angular', hair='hair_short_part',
                  torso='torso_cyber_street_bomber', legs='legs_cyber_cyberlegs',
                  headwear='headwear_cyber_mohawk_implant', back='back_cyber_data_rig',
                  right='held_cyber_mono_blade',
                  height=0.98, legRatio=0.96, shoulderWidth=1.06, torsoBulk=1.00, waistScale=0.94, limbThickness=1.00,
                  faceJaw=-0.15, faceBrow=-0.45, faceSmile=0.30),
        # ---- Tech, Med & Badlands ----
        preset_fn('cyberpunk', 'cyber_ripperdoc', 'Clinic Ripperdoc', 'Idle_Lantern_Loop',
                  {'skin': '#d8a67e', 'hair': '#8c94a4', 'primary': '#dce8f2', 'secondary': '#283448',
                   'accent': '#3ce6ff', 'metal': '#9cb0c8', 'eye': '#3ce6ff'},
                  body='body_athletic', head='head_mustache', hair='hair_short_part',
                  torso='torso_cyber_ripperdoc', legs='legs_cyber_tech_cargos',
                  headwear='headwear_cyber_vr_visor', back='back_cyber_data_rig',
                  right='held_cyber_med_injector',
                  height=1.00, legRatio=0.94, shoulderWidth=1.08, torsoBulk=1.04, limbThickness=1.02,
                  faceJaw=-0.10, faceNose=0.30, faceBrow=0.25, faceSmile=0.35),
        preset_fn('cyberpunk', 'cyber_drone_rigger', 'Drone Rigger', 'Idle_Loop',
                  {'skin': '#bc8358', 'hair': '#2a2232', 'primary': '#326888', 'secondary': '#24283c',
                   'accent': '#ffe052', 'metal': '#9cb0c8', 'eye': '#ffe052'},
                  body='body_slim', head='head_cheerful', hair='hair_short_part',
                  torso='torso_cyber_street_bomber', legs='legs_cyber_tech_cargos',
                  headwear='headwear_cyber_vr_visor', back='back_cyber_drone_dock',
                  left='held_cyber_scanner_pad',
                  height=0.96, legRatio=0.96, shoulderWidth=1.04, torsoBulk=0.98, limbThickness=1.00,
                  faceJaw=-0.25, faceBrow=0.25, faceSmile=0.55),
        preset_fn('cyberpunk', 'cyber_nomad', 'Badlands Nomad', 'Ranged_2H_Aiming',
                  {'skin': '#d8a67e', 'hair': '#5c3c28', 'primary': '#7c5234', 'secondary': '#38302c',
                   'accent': '#f2b838', 'metal': '#8c98a8', 'eye': '#f2b838'},
                  body='body_athletic', head='head_stern', hair='hair_short_part',
                  torso='torso_cyber_nomad_vest', legs='legs_cyber_cargo',
                  headwear='headwear_cyber_nomad_goggles', back='back_cyber_drone_dock',
                  right='held_cyber_plasma_rifle',
                  height=1.02, legRatio=0.96, shoulderWidth=1.00, torsoBulk=1.00, limbThickness=1.00,
                  faceJaw=0.45, faceNose=0.30, faceBrow=-0.30),
        # ---- Night Market & Neon Culture ----
        preset_fn('cyberpunk', 'cyber_synth_idol', 'Synth Pop Idol', 'Dance_Loop',
                  {'skin': '#f2d0ba', 'hair': '#48d6f0', 'primary': '#e84898', 'secondary': '#242240',
                   'accent': '#40f5ce', 'metal': '#dce8f6', 'eye': '#ff58b4'},
                  body='body_slim', head='head_cheerful', hair='hair_bob',
                  torso='torso_cyber_idol_jacket', legs='legs_cyber_pleated_tech',
                  headwear='headwear_cyber_cat_headphones',
                  height=0.94, legRatio=0.96, shoulderWidth=1.02, torsoBulk=0.96, waistScale=0.92, limbThickness=0.98,
                  faceJaw=-0.35, faceNose=-0.25, faceBrow=0.30, faceSmile=0.75),
        preset_fn('cyberpunk', 'cyber_neon_hacker', 'Neon Hacker', 'Idle_Loop',
                  {'skin': '#e4b894', 'hair': '#a852e8', 'primary': '#5c3ca8', 'secondary': '#202238',
                   'accent': '#40f5ce', 'metal': '#a8bcd4', 'eye': '#40f5ce'},
                  body='body_slim', head='head_angular', hair='hair_bob',
                  torso='torso_cyber_idol_jacket', legs='legs_cyber_pleated_tech',
                  headwear='headwear_cyber_vr_visor', back='back_cyber_data_rig',
                  height=0.95, legRatio=0.96, shoulderWidth=1.03, torsoBulk=0.96, waistScale=0.92, limbThickness=0.98,
                  faceJaw=-0.30, faceBrow=0.15, faceSmile=0.40),
        preset_fn('cyberpunk', 'cyber_street_vendor', 'Night Market Fixer', 'Idle_Talking_Loop',
                  {'skin': '#bc8358', 'hair': '#383034', 'primary': '#6e3858', 'secondary': '#282638',
                   'accent': '#ff9e38', 'metal': '#9cb0c8', 'eye': '#ff9e38'},
                  body='body_heavy', head='head_mustache', hair='hair_short_part',
                  torso='torso_cyber_corp_suit', legs='legs_cyber_cargo',
                  back='back_cyber_drone_dock',
                  height=0.99, legRatio=0.92, shoulderWidth=1.12, torsoBulk=1.12, waistScale=1.08, limbThickness=1.08,
                  faceJaw=0.50, faceNose=0.35, faceBrow=0.20, faceSmile=0.65),
    ]
