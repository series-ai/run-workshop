"""Sim / Town character expansion pack: Civic, Emergency, Medical, Culinary, Trades, and
Neighborhood modular torsos, legs, headwear, back gear, held items, and 12 named presets.

Benchmarked against Synty POLYGON Town / City while obeying every RUN Chisel UAL1 joint,
clearance, and effective cross-pack triangle ceiling:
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
    """Left pack strap clearing jacket shoulders smoothly with 3-segment normal alignment."""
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


def _hat_hair(part, shape, *, temple=-0.018, side=-0.026, back=-0.108, grow=0.013):
    pk.head_shell(part, 'hair', grow, front=BROW + 0.008, temple=BROW + temple, side=BROW + side,
                  back=BROW + back, top_lift=0.004, shape=shape)


def _sneaker_boot(part, body, upper_region, sole_region='metal', *, grow=0.010, sole=0.020):
    pk.build_foot(part, body, upper_region, grow=grow, sole=sole, sole_region=sole_region)


# --------------------------------------------------------------------------
# 6 New Sim Torsos (each <= 516 tris)
# --------------------------------------------------------------------------

def _gloved_hand(part, body, region='secondary', grow=0.003):
    ref_body = pk.BODIES[pk.BASE_BODY]

    def section(target, x, half_y, half_z, lift=0.0, g=0.0):
        return pk.ring(V(x, pk.WRIST.y + lift, pk.WRIST.z), Z, Y,
                       half_z * target.hand + g, half_y * target.hand + g, 4, phase=math.pi / 4)

    specs = (
        (0.660, 0.020, 0.023, 0.000),
        (0.778, 0.024, 0.045, 0.003),
        (0.848, 0.018, 0.041, 0.004),
        (0.896, 0.013, 0.031, 0.002),
    )
    with part.tagged('hand'):
        rings = [section(body, x, hy, hz, lift, grow) for x, hy, hz, lift in specs]
        refs = [section(ref_body, x, hy, hz, lift, 0.0) for x, hy, hz, lift in specs]
        part.loft(rings, region, refs=refs, cap_start=True, cap_end=True,
                  ring_skins=[pk.SKIN_WRIST_HAND_L, pk.SKIN_HAND_ROOT_L, pk.SKIN_MITTEN_L, pk.SKIN_MITTEN_L],
                  band_ao=[-0.04, 0.02, -0.02])
        pk.build_thumb(part, body, region, grow, segments=2)


def torso_sim_police_uniform(part, body):
    """Collared civic police / EMS duty shirt with crisp collar, tie, badge, structured shoulders & utility belt."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.018, {'y': 1.072, 'hem': 0.011}),
        ('belt', 0.017),
        ('waist', 0.015),
        ('ribs', 0.020, {'front': 0.005}),
        ('chest', 0.024, {'front': 0.008}),
        ('shoulder', 0.023),
        ('neck_base', 0.014),
        ('neck_base', 0.026, {'y': neck + 0.080, 'widen': 0.020, 'front': 0.014, 'back': 0.022, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary'] * 6 + ['secondary'],
        band_ao=[-0.06, -0.02, 0.0, 0.02, 0.04, 0.02, 0.08])
    _front_strip(part, body, [
        (1.205, 0.014, 0.029),
        (1.355, 0.016, 0.033),
        (chest_y, 0.015, 0.039),
        (sh_y, 0.012, 0.032),
        (neck - 0.004, 0.013, 0.024),
    ], 'secondary', ao=-0.08)
    _torso_plate(part, body, 1.448, 1, 0.040, 0.044, 0.052, 0.009, 'accent', shrink=0.80, ao=0.14)
    _torso_plate(part, body, 1.448, 3, 0.040, 0.046, 0.036, 0.008, 'secondary', shrink=0.86, ao=-0.04)
    _belt(part, body, 1.132, 0.019, 0.048, 'secondary', bulge=0.008, ao=-0.08)
    _torso_plate(part, body, 1.132, 2, 0.032, 0.050, 0.040, 0.011, 'metal', shrink=0.86, ao=0.10)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.012), (1, 0.023), (2, 0.019), (3, 0.011),
            (4, 0.014), (5.5, 0.015), (5.7, 0.011), (6.0, 0.011), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['primary'] * 6 + ['accent', 'primary'],
            band_ao=[0.04, 0.02, 0.0, -0.04, 0.0, -0.10, 0.08, -0.20])


def torso_sim_firefighter_coat(part, body):
    """Heavy turnout bunker jacket with jaw-high storm collar, high-vis reflective bands & heavy turnout gloves."""
    part.covers = ['chest', 'upperarm', 'forearm', 'hand', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.022, {'y': 1.044, 'hem': 0.015}),
        ('belt', 0.024),
        ('waist', 0.023),
        ('ribs', 0.026, {'front': 0.006}),
        ('chest', 0.029, {'front': 0.009}),
        ('shoulder', 0.027),
        ('neck_base', 0.018),
        ('neck_base', 0.034, {'y': neck + 0.086, 'widen': 0.028, 'back': 0.032, 'front': 0.020, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['accent', 'primary', 'primary', 'accent', 'primary', 'secondary', 'secondary'],
        band_ao=[-0.08, -0.02, 0.0, 0.14, 0.04, 0.06, -0.02])
    _front_strip(part, body, [
        (1.060, 0.024, 0.034),
        (1.180, 0.024, 0.035),
        (1.355, 0.024, 0.042),
        (chest_y, 0.024, 0.046),
        (sh_y, 0.022, 0.039),
    ], 'secondary', ao=-0.06)
    for hy in (1.220, 1.380):
        _torso_plate(part, body, hy, 2, 0.046, 0.054, 0.022, 0.009, 'metal', shrink=0.86, ao=0.10)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.015), (2, 0.024), (3, 0.015), (4, 0.021), (5.5, 0.022), (6.0, 0.014),
        ], 'primary', armhole=armhole, cap_end=True,
            band_regions=['primary', 'primary', 'primary', 'accent', 'secondary'],
            band_ao=[0.04, 0.02, -0.04, 0.14, -0.08])
        _gloved_hand(part, body, 'secondary', grow=0.004)


def torso_sim_doctor_coat(part, body):
    """Crisp clinical lab coat over colored scrub shirt with structured shoulders, raised collar, lapels & stethoscope."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.021, {'y': 1.036, 'hem': 0.014}),
        ('belt', 0.020),
        ('waist', 0.019),
        ('ribs', 0.022, {'front': 0.004}),
        ('chest', 0.025, {'front': 0.006}),
        ('shoulder', 0.024),
        ('neck_base', 0.015),
        ('neck_base', 0.026, {'y': neck + 0.078, 'widen': 0.022, 'back': 0.026, 'front': 0.012, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary'] * 6 + ['secondary'],
        band_ao=[-0.06, -0.02, 0.0, 0.02, 0.04, 0.02, 0.06])
    # Colored V-neck scrub shirt peeking cleanly through the open coat front + sculpted coat lapels & pockets.
    _front_strip(part, body, [
        (1.050, 0.036, 0.029),
        (1.180, 0.038, 0.029),
        (1.355, 0.042, 0.033),
        (chest_y, 0.044, 0.038),
        (sh_y, 0.044, 0.032),
        (neck - 0.004, 0.028, 0.022),
    ], 'secondary', ao=0.04)
    # 3D sculpted white lab-coat lapels flanking the scrubs + lower coat pockets + stethoscope chestpiece.
    _torso_plate(part, body, 1.445, 1, 0.041, 0.044, 0.048, 0.008, 'accent', shrink=0.84, ao=0.10)
    with part.mirrored():
        _torso_plate(part, body, 1.210, 1, 0.030, 0.064, 0.068, 0.009, 'primary', shrink=0.88, ao=0.06)
        with part.skinned(pk.SKIN_TORSO):
            # Crisp raised white lab-coat lapel collar edge flanking the teal scrubs opening!
            lp_rings, lp_refs = [], []
            for y, x0, x1, g in (
                (1.265, 0.036, 0.056, 0.036),
                (1.375, 0.040, 0.068, 0.038),
                (chest_y, 0.042, 0.074, 0.042),
                (sh_y, 0.038, 0.066, 0.037),
            ):
                lim = pk.station_at(body, y).w * 0.80
                lp_rings.append([pk.torso_point(body, y, min(x0, lim - 0.012), g),
                                 pk.torso_point(body, y, min(x1, lim), g)])
                lp_refs.append([pk.torso_point(body, y, min(x0, lim - 0.012)),
                                pk.torso_point(body, y, min(x1, lim))])
            part.loft(lp_rings, 'primary', refs=lp_refs, closed=False, toward=Z, ao=0.10)
            st_rows = [
                (sh_y - 0.004, 0.048, 0.040),
                (chest_y, 0.046, 0.045),
                (1.380, 0.042, 0.041),
                (1.310, 0.038, 0.038),
            ]
            s_rings, s_refs = [], []
            for y, wx, g in st_rows:
                lim = pk.station_at(body, y).w * 0.78
                cx = min(wx, lim)
                s_rings.append([pk.torso_point(body, y, cx - 0.007, g), pk.torso_point(body, y, cx + 0.007, g)])
                s_refs.append([pk.torso_point(body, y, cx - 0.007), pk.torso_point(body, y, cx + 0.007)])
            part.loft(s_rings, 'accent', refs=s_refs, closed=False, toward=Z, ao=-0.06)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.012), (1, 0.023), (2, 0.020), (3, 0.013),
            (4, 0.016), (5.5, 0.017), (5.7, 0.012), (6.0, 0.012), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['primary'] * 6 + ['secondary', 'secondary'],
            band_ao=[0.04, 0.02, 0.0, -0.04, 0.0, -0.10, 0.06, -0.20])


def torso_sim_chef_jacket(part, body):
    """Double-breasted culinary chef coat with knotted neckerchief & contrast cuffs."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.019, {'y': 1.064, 'hem': 0.013}),
        ('belt', 0.018),
        ('waist', 0.016),
        ('ribs', 0.016),
        ('chest', 0.018),
        ('shoulder', 0.016),
        ('neck_base', 0.013),
        ('neck_base', 0.022, {'y': neck + 0.060, 'widen': 0.016, 'front': 0.010, 'back': 0.014, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary'] * 6 + ['accent'],
        band_ao=[-0.06, -0.02, 0.0, 0.02, 0.04, 0.02, 0.06])
    # Double-breasted front placket panel + vertical button dots.
    _front_strip(part, body, [
        (1.080, 0.042, 0.026),
        (1.220, 0.042, 0.025),
        (1.360, 0.042, 0.025),
        (chest_y, 0.042, 0.027),
        (sh_y, 0.038, 0.025),
    ], 'primary', ao=0.08)
    # Neckerchief triangular knot at upper chest!
    _torso_plate(part, body, sh_y - 0.006, 2, 0.030, 0.068, 0.056, 0.012, 'accent', shrink=0.68, ao=0.08)
    for hy in (1.220, 1.335, 1.430):
        for side in (-1, 1):
            with part.skinned(pk.SKIN_TORSO), part.anchored(pk.torso_point(body, hy, side * 0.032)):
                part.plate(pk.torso_point(body, hy, side * 0.032, 0.028), Z, Y, 0.014, 0.014, 0.007,
                           'secondary', shrink=0.86, ao=-0.08)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.011), (1, 0.013), (2, 0.012), (3, 0.011),
            (4, 0.012), (5.5, 0.013), (5.7, 0.011), (6.0, 0.010), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['primary'] * 5 + ['secondary', 'secondary', 'primary'],
            band_ao=[0.0, 0.02, 0.0, -0.04, 0.0, -0.06, 0.04, -0.20])


def torso_sim_work_overalls(part, body):
    """Heavy canvas/denim construction & gardener bib overalls over contrast work shirt."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.018, {'y': 1.072, 'hem': 0.012}),
        ('belt', 0.018),
        ('waist', 0.016),
        ('ribs', 0.015),
        ('chest', 0.016),
        ('shoulder', 0.015),
        ('neck_base', 0.008),
    ], 'secondary', sleeves=True,
        band_regions=['primary', 'primary', 'secondary', 'secondary', 'secondary', 'secondary'],
        band_ao=[-0.06, -0.02, 0.0, 0.02, 0.02, 0.0])
    # Bold front overalls bib panel proud of the shirt + chest tool pocket + clean brass clasp buttons (zero shoulder-crest pokes!).
    _front_strip(part, body, [
        (1.135, 0.044, 0.026),
        (1.245, 0.045, 0.025),
        (1.360, 0.044, 0.025),
        (chest_y, 0.043, 0.027),
        (sh_y - 0.018, 0.040, 0.026),
    ], 'primary', ao=0.04)
    _torso_plate(part, body, 1.385, 2, 0.032, 0.072, 0.056, 0.009, 'accent', shrink=0.88, ao=0.06)
    with part.mirrored():
        # Clean front suspender straps ending flush below the shoulder crest + brass bib buttons (zero shoulder-top clipping!).
        with part.skinned(pk.SKIN_TORSO):
            f_rows = [(sh_y - 0.008, 0.054, 0.027), (chest_y, 0.052, 0.029), (1.415, 0.048, 0.028)]
            f_rings, f_refs = [], []
            for y, wx, g in f_rows:
                lim = pk.station_at(body, y).w * 0.84
                ox = min(wx + 0.013, lim)
                f_rings.append([pk.torso_point(body, y, ox - 0.024, g), pk.torso_point(body, y, ox, g)])
                f_refs.append([pk.torso_point(body, y, ox - 0.024), pk.torso_point(body, y, ox)])
            part.loft(f_rings, 'primary', refs=f_refs, closed=False, toward=Z, ao=0.02)
            b_rows = [(1.210, 0.052, 0.026), (1.380, 0.054, 0.026), (chest_y, 0.054, 0.027), (sh_y - 0.008, 0.054, 0.026)]
            b_rings, b_refs = [], []
            for y, wx, g in b_rows:
                lim = pk.station_at(body, y).w * 0.84
                ox = min(wx + 0.013, lim)
                b_rings.append([pk.torso_point(body, y, ox - 0.024, g, 'back'), pk.torso_point(body, y, ox, g, 'back')])
                b_refs.append([pk.torso_point(body, y, ox - 0.024, 0.0, 'back'), pk.torso_point(body, y, ox, 0.0, 'back')])
            part.loft(b_rings, 'primary', refs=b_refs, closed=False, toward=-Z, ao=-0.04)
            with part.anchored(pk.torso_point(body, 1.430, 0.042)):
                part.plate(pk.torso_point(body, 1.430, 0.042, 0.030), Z, Y, 0.016, 0.016, 0.007, 'metal', shrink=0.86, ao=0.14)
        _arm_stack(part, body, [
            (0, 0.010), (1, 0.012), (2, 0.011), (3, 0.010),
            (4, 0.010), (5.5, 0.011), (5.7, 0.009), (6.0, 0.009), (6.0, 0.000, 0.654),
        ], 'secondary', armhole=armhole,
            band_ao=[0.0, 0.02, 0.0, -0.04, 0.0, -0.08, 0.02, -0.20])


def torso_sim_cardigan_top(part, body):
    """Smart-casual tailored cardigan over blouse with waist belt & lapel neckline."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.017, {'y': 1.072, 'hem': 0.011}),
        ('belt', 0.016),
        ('waist', 0.013),
        ('ribs', 0.014),
        ('chest', 0.016),
        ('shoulder', 0.014),
        ('neck_base', 0.008),
    ], 'primary', sleeves=True,
        band_ao=[-0.06, -0.02, 0.0, 0.02, 0.04, 0.02])
    # Contrast inner blouse V-front.
    _front_strip(part, body, [
        (1.135, 0.026, 0.023),
        (1.240, 0.030, 0.022),
        (1.360, 0.036, 0.023),
        (chest_y, 0.040, 0.025),
        (sh_y, 0.040, 0.023),
        (neck - 0.004, 0.024, 0.016),
    ], 'secondary', ao=0.06)
    # Waist cinch belt + gold clasp.
    _belt(part, body, 1.155, 0.015, 0.034, 'accent', bulge=0.006, ao=0.02)
    _torso_plate(part, body, 1.155, 2, 0.025, 0.036, 0.028, 0.008, 'metal', shrink=0.86, ao=0.10)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.009), (1, 0.011), (2, 0.010), (3, 0.009),
            (4, 0.010), (5.5, 0.011), (5.7, 0.009), (6.0, 0.009), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['primary'] * 6 + ['accent', 'primary'],
            band_ao=[0.0, 0.02, 0.0, -0.04, 0.0, -0.08, 0.06, -0.20])


# --------------------------------------------------------------------------
# 3 New Sim Legs (each <= 420 tris)
# --------------------------------------------------------------------------

def legs_sim_cargo_pants(part, body):
    """Civic/trades utility cargo trousers with thigh pocket plates and rugged work boots."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', ao=-0.04)
    with part.mirrored():
        _leg_stack(part, body, [
            (0, CLOTH), (1, 0.011), (2, 0.011), (3, 0.012), (4, 0.012),
            (5, 0.015), (6, 0.016), (7, 0.010),
        ], 'secondary',
            band_regions=['secondary', 'secondary', 'secondary', 'secondary', 'secondary', 'primary', 'primary'],
            band_ao=[0.0, 0.0, 0.0, 0.0, 0.04, -0.04, -0.08])
        # Outer-thigh cargo pocket plate (6 tris/side -> well inside 420 budget!).
        center, normal, _ = pk.facet(pk.leg_ring(body, 1.35, 0.014), 0)
        with part.skinned(pk.SKIN_LEG_L), part.anchored(pk.facet(pk.leg_ring(body, 1.35), 0)[0]):
            part.plate(center, normal, Y, 0.072, 0.115, 0.011, 'secondary', shrink=0.84, ao=0.04)
        _sneaker_boot(part, body, 'primary', 'metal', grow=0.011, sole=0.020)


def legs_sim_turnout_pants(part, body):
    """Firefighter heavy bunker trousers with bright hi-vis shin stripes and tall rubber boots."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'primary', ao=-0.04)
    with part.mirrored():
        _leg_stack(part, body, [
            (0, 0.012), (1, 0.014), (2, 0.014), (3, 0.016), (4, 0.016),
            (5, 0.018), (6, 0.017), (7, 0.012),
        ], 'primary',
            band_regions=['primary', 'primary', 'primary', 'accent', 'secondary', 'secondary', 'secondary'],
            band_ao=[0.0, 0.0, 0.02, 0.14, -0.04, -0.06, -0.10])
        _sneaker_boot(part, body, 'secondary', 'accent', grow=0.012, sole=0.022)


def legs_sim_casual_skirt(part, body):
    """Sleek tailored knee-length pencil/A-line city skirt (y >= 0.430) over clean legs & heels."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', ao=-0.04)
    # Sleek knee-length hem at y=0.435 (covers [0.32..0.52] shin band cleanly without wide lampshade flare!).
    skirt_rings = pk.skirt_tail_rings(body, [
        {'y': 1.156, 'clearance': 0.006, 'back_x': 0.003, 'front_x': 0.003},
        {'y': 0.920, 'clearance': 0.014, 'back_x': 0.004, 'front_x': 0.004, 'front_pad': 0.030, 'back_pad': 0.022},
        {'y': 0.600, 'clearance': 0.022, 'back_x': 0.005, 'front_x': 0.005, 'front_pad': 0.040, 'back_pad': 0.028},
        {'y': 0.435, 'clearance': 0.024, 'back_x': 0.005, 'front_x': 0.005, 'front_pad': 0.030, 'back_pad': 0.026},
    ], two_sided_margin=0.005)
    skirt_cells = pk.skirt_cell_skins([1.0, 0.06, 0.0, 0.0], [1.0, 0.88, 0.0, 0.0], [1.0, 0.06, 0.0, 0.0],
                                      calf_shares=[0.0, 0.0, 0.62, 1.0])
    with part.mirrored():
        part.loft(skirt_rings, 'secondary', cell_skins=skirt_cells, closed=False,
                  band_regions=['secondary', 'secondary', 'secondary'], band_ao=[0.02, 0.0, -0.04],
                  two_sided=True, thickness=0.004, inner_region='secondary', inner_ao=-0.20)
        _leg_stack(part, body, [(0, 0.003), (2, 0.004), (3, 0.004), (5, 0.005), (6, 0.006), (7, 0.006)],
                   'skin', band_ao=[-0.06, -0.04, -0.02, 0.0, -0.02])
        pk.build_foot(part, body, 'primary', grow=0.009, sole=0.014, sole_region='secondary', top=0.90, ao=-0.04)


# --------------------------------------------------------------------------
# 6 New Sim Headwear (each <= 166 tris, hides_hair=True with integrated hair)
# --------------------------------------------------------------------------

def headwear_sim_police_cap(part, shape=ENVELOPE):
    """Peaked municipal police cap with flat crown, dark visor, band & front shield badge."""
    part.skin = pk.SKIN_HEAD
    low = BROW + 0.004
    base = pk.head_ring(shape, low, 0.014)
    band = pk.head_ring(shape, low + 0.024, 0.016)
    flare = [V(p.x * 1.16, low + 0.072, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.14 + 0.014) for p in band]
    top = [V(p.x * 1.06, pk.HEAD_Y['crown'] + 0.028, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.04 + 0.010) for p in band]
    part.loft([base, band, flare, top], 'primary',
              band_regions=['secondary', 'primary', 'primary'],
              cap_end=True, ao=0.04)
    front = pk.head_front_z(shape, low, 0.015)
    part.slab([V(0.072, low + 0.002, front - 0.020), V(0.058, low - 0.012, front + 0.062),
               V(-0.058, low - 0.012, front + 0.062), V(-0.072, low + 0.002, front - 0.020)],
              0.009, 'secondary', normal=Y, back=True, ao=-0.10)
    # Gold shield badge on front crown!
    part.plate(V(0.0, low + 0.044, front + 0.016), Z, Y, 0.030, 0.034, 0.009, 'accent', shrink=0.78, ao=0.14)
    _hat_hair(part, shape)


def headwear_sim_fire_helmet(part, shape=ENVELOPE):
    """Iconic firefighter helmet with swept rear neck guard, dorsal comb & front shield."""
    part.skin = pk.SKIN_HEAD
    low = BROW + 0.002
    r0 = pk.head_ring(shape, low, 0.018)
    r1 = pk.head_ring(shape, low + 0.048, 0.020)
    r2 = pk.head_ring(shape, pk.HEAD_Y['crown'] + 0.014, 0.016)
    part.loft([r0, r1, r2], 'primary', tip_end=V(0.0, pk.HEAD_Y['crown'] + 0.036, pk.HEAD_Z), ao=0.04)
    # Asymmetric swept fire helmet brim (short front visor + long sloped rear neck shield!).
    brim_in = pk.head_ring(shape, low + 0.002, 0.016)
    brim_out = []
    for i, p in enumerate(brim_in):
        dz = p.z - pk.HEAD_Z
        is_back = i in (4, 5, 6, 7)
        scale_x = 1.24 if is_back else 1.20
        extra_z = -0.052 if i in (5, 6) else (-0.026 if i in (4, 7) else 0.038)
        dy = -0.022 if i in (5, 6) else (-0.010 if i in (4, 7) else -0.006)
        brim_out.append(V(p.x * scale_x, low + dy, pk.HEAD_Z + dz * 1.16 + extra_z))
    part.loft([brim_in, brim_out], 'primary', ao=-0.04)
    # Crisp dorsal reinforcing comb (<= 0.135m Z!) + yellow front badge shield!
    part.box(V(0.0, pk.HEAD_Y['crown'] + 0.030, pk.HEAD_Z + 0.004), (0.026, 0.046, 0.132), 'primary', ao=0.08)
    front = pk.head_front_z(shape, low + 0.042, 0.020)
    part.plate(V(0.0, low + 0.044, front + 0.002), Z, Y, 0.046, 0.054, 0.010, 'accent', shrink=0.78, ao=0.14)
    _hat_hair(part, shape, back=-0.100)


def headwear_sim_chef_toque(part, shape=ENVELOPE):
    """Crisp white culinary chef toque hat with bright band & rounded pleated mushroom puff."""
    part.skin = pk.SKIN_HEAD
    low = BROW + 0.004
    base = pk.head_ring(shape, low, 0.018)
    band = pk.head_ring(shape, low + 0.048, 0.020)
    puff_lo = [V(p.x * 1.24, low + 0.092, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.20) for p in band]
    puff_hi = [V(p.x * 1.06, low + 0.148, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.06) for p in band]
    part.loft([base, band, puff_lo, puff_hi], 'primary',
              tip_end=V(0.0, low + 0.172, pk.HEAD_Z),
              band_regions=['primary', 'primary', 'primary', 'primary'],
              band_ao=[0.06, 0.08, 0.10, 0.12])
    _hat_hair(part, shape, grow=0.011)


def headwear_sim_hard_hat(part, shape=ENVELOPE):
    """Construction safety hard hat with low safety rib, wrap-around brim lip & front visor."""
    part.skin = pk.SKIN_HEAD
    low = BROW + 0.004
    r0 = pk.head_ring(shape, low, 0.019)
    r1 = pk.head_ring(shape, low + 0.046, 0.021)
    r2 = pk.head_ring(shape, pk.HEAD_Y['crown'] + 0.012, 0.016)
    part.loft([r0, r1, r2], 'accent', tip_end=V(0.0, pk.HEAD_Y['crown'] + 0.032, pk.HEAD_Z), ao=0.06)
    # Continuous subtle safety brim lip around the shell + protruding front visor!
    brim_in = pk.head_ring(shape, low + 0.002, 0.017)
    brim_out = [
        V(p.x * 1.12, low - (0.006 if i in (1, 2) else 0.002),
          pk.HEAD_Z + (p.z - pk.HEAD_Z) * (1.36 if i in (1, 2) else 1.12))
        for i, p in enumerate(brim_in)
    ]
    part.loft([brim_in, brim_out], 'accent', ao=0.04)
    # Sleek low central reinforcing crown rib (reads like a real OSHA hard hat!).
    part.box(V(0.0, pk.HEAD_Y['crown'] + 0.024, pk.HEAD_Z + 0.006), (0.044, 0.020, 0.126), 'accent', ao=0.10)
    _hat_hair(part, shape, grow=0.011)


def headwear_sim_fedora(part, shape=ENVELOPE):
    """Classic pinched-crown detective fedora / warm straw sun hat with wrap ribbon."""
    part.skin = pk.SKIN_HEAD
    low = BROW + 0.004
    base = pk.head_ring(shape, low, 0.015)
    ribbon = pk.head_ring(shape, low + 0.024, 0.017)
    crown = pk.head_ring(shape, pk.HEAD_Y['crown'] + 0.018, 0.008)
    top = [V(p.x * 0.72, pk.HEAD_Y['crown'] + 0.026, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 0.88) for p in crown]
    part.loft([base, ribbon, crown, top], 'primary',
              band_regions=['accent', 'primary', 'primary'],
              cap_end=True, ao=0.02)
    # Classic full wraparound brim dipped subtly at front!
    brim_in = pk.head_ring(shape, low + 0.002, 0.014)
    brim_out = []
    for i, p in enumerate(brim_in):
        dy = -0.012 if i in (1, 2) else (0.004 if i in (5, 6) else -0.004)
        brim_out.append(V(p.x * 1.44, low + dy, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.44))
    part.loft([brim_in, brim_out], 'primary', ao=-0.04)
    _hat_hair(part, shape, grow=0.011)


def headwear_sim_bike_helmet(part, shape=ENVELOPE):
    """True aerodynamic sloped urban bicycle helmet with lifted temple cut, swept rear tail & EPS liner."""
    part.skin = pk.SKIN_HEAD
    low = BROW + 0.008
    base_in = pk.head_ring(shape, low - 0.002, 0.015)
    # Aerodynamic temple arch (higher over ears, dipped slightly at nose visor, swept sharp tail in rear!).
    r0 = []
    for i, p in enumerate(base_in):
        is_back = i in (5, 6)
        is_side = i in (0, 3, 4, 7)
        is_front = i in (1, 2)
        dz = -0.054 if is_back else (-0.018 if i in (4, 7) else (0.026 if is_front else 0.004))
        dy = 0.014 if is_back else (0.012 if is_side else -0.004)
        sx = 0.86 if is_back else (1.03 if is_front else 1.00)
        r0.append(V(p.x * sx, low + dy, p.z + dz))
    r1 = []
    for i, p in enumerate(pk.head_ring(shape, low + 0.044, 0.019)):
        is_back = i in (5, 6)
        dz = -0.044 if is_back else (-0.014 if i in (4, 7) else 0.008)
        r1.append(V(p.x * (0.82 if is_back else 0.98), low + 0.046, p.z + dz))
    r2 = [V(p.x * 0.58, pk.HEAD_Y['crown'] + 0.016, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 0.78 - 0.018) for p in base_in]
    part.loft([base_in, r0, r1, r2], 'primary',
              band_regions=['secondary', 'primary', 'primary', 'primary'],
              tip_end=V(0.0, pk.HEAD_Y['crown'] + 0.028, pk.HEAD_Z - 0.016),
              band_ao=[-0.10, 0.04, 0.08, 0.10])
    # Flush racing center vent stripe (sits cleanly on crown).
    part.box(V(0.0, pk.HEAD_Y['crown'] + 0.021, pk.HEAD_Z - 0.016), (0.024, 0.010, 0.118), 'accent', ao=0.12)
    _hat_hair(part, shape, back=-0.115, grow=0.011)


# --------------------------------------------------------------------------
# 3 New Sim Back Gear (each <= 134 tris)
# --------------------------------------------------------------------------

def back_sim_scba_tank(part, body):
    """Firefighter SCBA pressurized air cylinder + valve head & harness straps."""
    back = pk.torso_surface_z(body, 1.40, 0.0, 0.015, 'back')
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.40, 0.0, 0.0, 'back')):
        # Backplate frame + central yellow air cylinder + brass regulator valve.
        part.box(V(0, 1.380, back - 0.022), (0.200, 0.360, 0.036), 'secondary', ao=-0.06)
        part.lathe([
            (0.052, 1.195), (0.064, 1.220), (0.064, 1.495), (0.042, 1.545), (0.020, 1.560), (0.020, 1.595),
        ], 6, 'accent', center=(0.0, 0.0, back - 0.095), cap_start=True, cap_end=True,
            band_regions=['accent', 'accent', 'accent', 'metal', 'metal'], ao=0.06)
    with part.mirrored():
        _shoulder_strap(part, body, 'secondary', low_front=1.26)


def back_sim_delivery_bag(part, body):
    """Sleek athletic insulated bike courier delivery backpack with lid & reflective stripe."""
    back = pk.torso_surface_z(body, 1.40, 0.0, 0.015, 'back')
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.40, 0.0, 0.0, 'back')):
        part.box(V(0, 1.385, back - 0.105), (0.300, 0.355, 0.195), 'primary', taper=(0.90, 0.96), ao=0.04)
        part.box(V(0, 1.568, back - 0.102), (0.312, 0.036, 0.205), 'secondary', ao=0.02)
        part.plate(V(0, 1.375, back - 0.202), -Z, Y, 0.220, 0.048, 0.008, 'accent', shrink=0.92, ao=0.16)
    with part.mirrored():
        _shoulder_strap(part, body, 'secondary', low_front=1.26)


def back_sim_hiking_pack(part, body):
    """Outdoor / gardener / skater canvas rucksack with top flap & rolled bedroll."""
    back = pk.torso_surface_z(body, 1.40, 0.0, 0.015, 'back')
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.40, 0.0, 0.0, 'back')):
        part.box(V(0, 1.365, back - 0.088), (0.285, 0.380, 0.160), 'primary', taper=(0.88, 0.96), ao=0.02)
        part.plate(V(0, 1.280, back - 0.168), -Z, Y, 0.190, 0.130, 0.030, 'secondary', shrink=0.86, ao=-0.04)
        # Rolled canvas mat/sleeping pad strapped horizontally on top!
        part.tube([V(-0.155, 1.588, back - 0.085), V(0.155, 1.588, back - 0.085)],
                  [0.048, 0.048], 6, 'accent', up=Y, cap_start=True, cap_end=True, ao=0.06)
    with part.mirrored():
        _shoulder_strap(part, body, 'secondary', low_front=1.26)


# --------------------------------------------------------------------------
# 5 New Sim Held Items (hand_r <= 192 tris, hand_l <= 152 tris)
# --------------------------------------------------------------------------

def held_sim_fire_axe(part):
    """Firefighter steel pick-head axe on long hickory handle (hand_r)."""
    part.tube([V(0, -0.16, 0), V(0, 0.0, 0), V(0, 0.62, 0)], [0.017, 0.019, 0.020], 6, 'secondary',
              up=Z, cap_start=True, cap_end=True)
    # Red painted axe poll + gleaming steel cutting blade (+Z) + rear pick spike (-Z)!
    part.box(V(0, 0.60, 0.012), (0.036, 0.082, 0.082), 'accent', ao=0.06)
    part.loft([
        [V(-0.016, 0.555, 0.045), V(0.016, 0.555, 0.045), V(0.016, 0.645, 0.045), V(-0.016, 0.645, 0.045)],
        [V(-0.004, 0.525, 0.165), V(0.004, 0.525, 0.165), V(0.004, 0.675, 0.165), V(-0.004, 0.675, 0.165)],
    ], 'metal', cap_end=True, ao=0.10)
    part.prism(V(0, 0.610, -0.026), V(0, 0.585, -0.135), 0.024, 0.005, 4, 'accent', up=X, cap_start=False, ao=0.04)


def held_sim_frying_pan(part):
    """Cast-iron culinary chef skillet held by its sturdy handle (hand_r)."""
    part.tube([V(0, -0.075, 0), V(0, -0.025, 0), V(0, 0.0, 0), V(0, 0.025, 0), V(0, 0.145, 0)],
              [0.018, 0.022, 0.022, 0.022, 0.019], 6, 'secondary',
              up=Z, cap_start=True, cap_end=True)
    # Shallow flared cast-iron pan body positioned cleanly forward along +Y (zero palm box conflict!).
    with part.placed(Matrix.Translation(V(0.0, 0.255, 0.0)) @ Matrix.Rotation(math.radians(90), 4, 'Z')):
        part.lathe([
            (0.095, -0.020), (0.116, 0.018), (0.106, 0.018), (0.088, -0.008),
        ], 8, 'metal', cap_start=True, cap_end=True, ao=-0.04, band_ao=[-0.02, 0.08, -0.10])


def held_sim_flashlight(part):
    """Heavy patrol police & noir detective cylindrical D-cell flashlight gripped cleanly along +Y (hand_r)."""
    # Align barrel squarely along the natural fist grip axis (+Y), offset 14mm outward (-X) with a flush
    # tailcap so curled fingers wrap cleanly around the grip and clear thigh_r & cargo pockets in all clips.
    with part.placed(Matrix.Translation(V(-0.014, 0.0, 0.0))):
        # Flush rear anodized aluminum tailcap + sturdy cylindrical battery barrel + raised thumb switch.
        part.lathe([
            (0.0175, -0.038), (0.0185, -0.028), (0.0165, -0.026),
        ], 8, 'metal', cap_start=True, cap_end=False, ao=0.06)
        part.lathe([
            (0.0165, -0.028), (0.0165, 0.092),
        ], 8, 'secondary', cap_start=False, cap_end=False, ao=-0.06)
        # Tactile thumb power switch just ahead of the palm along +Y!
        part.box(V(0.0, 0.072, 0.0175), (0.011, 0.024, 0.011), 'accent', ao=0.14)
        # Stepped silver neck collar + chunky flared tactical head + recessed bright glowing lens at +Y front.
        part.lathe([
            (0.0175, 0.090), (0.0225, 0.100), (0.036, 0.142), (0.037, 0.168), (0.031, 0.173), (0.028, 0.163),
        ], 8, 'secondary',
            band_regions=['metal', 'secondary', 'secondary', 'metal', 'metal'],
            band_ao=[0.08, -0.04, -0.02, 0.10, 0.04],
            cap_start=False, cap_end=False)
        part.lathe([(0.029, 0.163), (0.002, 0.168)], 8, 'metal', cap_start=False, cap_end=True, ao=0.36)


def held_sim_clipboard(part):
    """Medical / inspector clipboard with white paper sheet & metal spring clip (hand_l)."""
    # Positioned cleanly outward (+X) at palm like held_phone / held_holo_deck (maxX <= 0.032 inside palm box!).
    part.box(V(0.024, 0.044, 0.018), (0.138, 0.198, 0.010), 'secondary', right=Z, up=Y, ao=-0.06)
    part.plate(V(0.018, 0.042, 0.018), -X, Y, 0.116, 0.168, 0.003, 'metal', shrink=0.96, ao=0.14)
    part.box(V(0.017, 0.132, 0.018), (0.056, 0.024, 0.012), 'accent', right=Z, up=Y, ao=0.08)


def held_sim_toolbox(part):
    """Red steel builder / mechanic carry toolbox hanging cleanly below hand_l."""
    part.tube([V(0.006, -0.058, 0.0), V(0.006, 0.0, 0.0), V(0.006, 0.058, 0.0)],
              [0.012, 0.012, 0.012], 4, 'metal', up=Z, cap_start=True, cap_end=True)
    cx = 0.052
    for side in (1, -1):
        sy = side * 0.058
        part.loft([
            pk.rect_ring(V(0.008, sy, -0.004), X, Y, 0.008, 0.008),
            pk.rect_ring(V(0.030, sy, 0.040), X, Y, 0.008, 0.008),
            pk.rect_ring(V(cx, sy, 0.092), X, Y, 0.009, 0.009),
        ], 'metal', cap_start=True, cap_end=True)
    # Red steel toolbox body + gabled lid + metal latches!
    part.box(V(cx, 0.0, 0.195), (0.330, 0.185, 0.096), 'accent', right=Y, up=Z, ao=0.06)
    part.box(V(cx, 0.0, 0.112), (0.336, 0.042, 0.102), 'accent', right=Y, up=Z, ao=0.10)
    for sy in (-0.090, 0.090):
        part.plate(V(cx + 0.052, sy, 0.132), X, Y, 0.026, 0.034, 0.006, 'metal', shrink=0.86, ao=0.10)


# --------------------------------------------------------------------------
# Registry Exports for build_packs.py
# --------------------------------------------------------------------------

SIM_EXTRA_PARTS = [
    ('torso', torso_sim_police_uniform, 'Police Duty Shirt', {}),
    ('torso', torso_sim_firefighter_coat, 'Turnout Bunker Coat', {}),
    ('torso', torso_sim_doctor_coat, 'Clinical Lab Coat', {}),
    ('torso', torso_sim_chef_jacket, 'Culinary Chef Jacket', {}),
    ('torso', torso_sim_work_overalls, 'Work Bib Overalls', {}),
    ('torso', torso_sim_cardigan_top, 'Tailored Cardigan', {}),
    ('legs', legs_sim_cargo_pants, 'Utility Cargo Pants', {}),
    ('legs', legs_sim_turnout_pants, 'Turnout Bunker Pants', {}),
    ('legs', legs_sim_casual_skirt, 'Tailored Casual Skirt', {}),
    ('headwear', headwear_sim_police_cap, 'Police Peaked Cap', {'hides_hair': True}),
    ('headwear', headwear_sim_fire_helmet, 'Firefighter Helmet', {'hides_hair': True}),
    ('headwear', headwear_sim_chef_toque, 'Chef Toque Hat', {'hides_hair': True}),
    ('headwear', headwear_sim_hard_hat, 'Safety Hard Hat', {'hides_hair': True}),
    ('headwear', headwear_sim_fedora, 'Brimmed Fedora Hat', {'hides_hair': True}),
    ('headwear', headwear_sim_bike_helmet, 'Urban Bike Helmet', {'hides_hair': True}),
    ('back', back_sim_scba_tank, 'SCBA Air Tank', {}),
    ('back', back_sim_delivery_bag, 'Courier Delivery Pack', {}),
    ('back', back_sim_hiking_pack, 'Outdoor Rucksack', {}),
]

SIM_EXTRA_HELD = [
    (held_sim_fire_axe, 'Firefighter Pick Axe', 'hand_r'),
    (held_sim_frying_pan, 'Cast-Iron Frying Pan', 'hand_r'),
    (held_sim_flashlight, 'Patrol Flashlight', 'hand_r'),
    (held_sim_clipboard, 'Medical Clipboard', 'hand_l'),
    (held_sim_toolbox, 'Steel Toolbox', 'hand_l'),
]


def sim_extra_presets(preset_fn):
    """Build 12 named Synty POLYGON Town/City-benchmarked Sim citizen presets w/ heroic proportions."""
    return [
        # ---- Civic & Emergency Services ----
        preset_fn('sim', 'sim_police', 'City Officer', 'Idle_Loop',
                  {'skin': '#d8a67e', 'hair': '#3a281d', 'primary': '#2d4b7a', 'secondary': '#232b3a',
                   'accent': '#e5b842', 'metal': '#b8c4d0', 'eye': '#2a4d78'},
                  body='body_athletic', head='head_mustache', hair='hair_short_part',
                  torso='torso_sim_police_uniform', legs='legs_sim_cargo_pants',
                  headwear='headwear_sim_police_cap', right='held_sim_flashlight',
                  height=1.01, legRatio=0.90, headScale=1.12, shoulderWidth=1.26, torsoBulk=1.18, limbThickness=1.14, footScale=1.16,
                  faceJaw=0.35, faceBrow=-0.30, faceSmile=-0.10),
        preset_fn('sim', 'sim_firefighter', 'Firefighter', 'Idle_Shield_Loop',
                  {'skin': '#bc8358', 'hair': '#262428', 'primary': '#2e3440', 'secondary': '#20242c',
                   'accent': '#e6c229', 'metal': '#b8c2cc', 'eye': '#3d2c22'},
                  body='body_heavy', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_sim_firefighter_coat', legs='legs_sim_turnout_pants',
                  headwear='headwear_sim_fire_helmet', back='back_sim_scba_tank',
                  right='held_sim_fire_axe',
                  height=1.03, legRatio=0.90, headScale=1.10, shoulderWidth=1.34, torsoBulk=1.26, limbThickness=1.18, footScale=1.18,
                  faceJaw=0.55, faceBrow=-0.25, faceSmile=0.10),
        preset_fn('sim', 'sim_doctor', 'City Doctor', 'Idle_Loop',
                  {'skin': '#ecc8aa', 'hair': '#543c2c', 'primary': '#e8edf2', 'secondary': '#2b8a9c',
                   'accent': '#323a48', 'metal': '#c8d2dc', 'eye': '#2e5d8c'},
                  body='body_athletic', head='head_angular', hair='hair_swept',
                  torso='torso_sim_doctor_coat', legs='legs_sim_jeans',
                  left='held_sim_clipboard',
                  height=1.00, legRatio=0.91, headScale=1.12, shoulderWidth=1.22, torsoBulk=1.14, limbThickness=1.12, footScale=1.14,
                  faceJaw=-0.15, faceNose=0.15, faceBrow=0.15, faceSmile=0.45),
        preset_fn('sim', 'sim_paramedic', 'EMS Paramedic', 'Idle_Loop',
                  {'skin': '#945d3b', 'hair': '#222026', 'primary': '#287a8c', 'secondary': '#243044',
                   'accent': '#e65242', 'metal': '#dce4ec', 'eye': '#3e78a8'},
                  body='body_slim', head='head_cheerful', hair='hair_ponytail',
                  torso='torso_sim_police_uniform', legs='legs_sim_cargo_pants',
                  back='back_sim_hiking_pack', left='held_sim_clipboard',
                  height=0.96, legRatio=0.94, headScale=1.08, shoulderWidth=1.10, torsoBulk=1.04, waistScale=0.90, limbThickness=1.04, footScale=1.10,
                  faceJaw=-0.25, faceBrow=0.20, faceSmile=0.55),
        # ---- Culinary, Trades & Urban Commuters ----
        preset_fn('sim', 'sim_chef', 'Head Chef', 'Idle_Lantern_Loop',
                  {'skin': '#e4b894', 'hair': '#442c20', 'primary': '#f0efe9', 'secondary': '#2f343e',
                   'accent': '#d9483b', 'metal': '#48505a', 'eye': '#5a3c28'},
                  body='body_heavy', head='head_mustache', hair='hair_short_part',
                  torso='torso_sim_chef_jacket', legs='legs_sim_jeans',
                  headwear='headwear_sim_chef_toque', right='held_sim_frying_pan',
                  height=0.98, legRatio=0.90, headScale=1.08, shoulderWidth=1.22, torsoBulk=1.20, waistScale=1.10, limbThickness=1.12, footScale=1.12,
                  faceJaw=0.45, faceNose=0.35, faceBrow=0.20, faceSmile=0.70),
        preset_fn('sim', 'sim_builder', 'Site Builder', 'Idle_Loop',
                  {'skin': '#d8a67e', 'hair': '#5c3c24', 'primary': '#385884', 'secondary': '#d88432',
                   'accent': '#f0c428', 'metal': '#8c96a4', 'eye': '#346b4c'},
                  body='body_heavy', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_sim_work_overalls', legs='legs_sim_cargo_pants',
                  headwear='headwear_sim_hard_hat', left='held_sim_toolbox',
                  height=1.02, legRatio=0.90, headScale=1.06, shoulderWidth=1.26, torsoBulk=1.20, limbThickness=1.14, footScale=1.14,
                  faceJaw=0.55, faceNose=0.30, faceBrow=-0.20, faceSmile=0.25),
        preset_fn('sim', 'sim_courier', 'Bike Courier', 'Jog_Fwd_Loop',
                  {'skin': '#ecc8aa', 'hair': '#a84f2b', 'primary': '#2ba884', 'secondary': '#2a3242',
                   'accent': '#f4a836', 'metal': '#dce4ec', 'eye': '#2e5d8c'},
                  body='body_slim', head='head_hero', hair='hair_short_part',
                  torso='torso_sim_varsity', legs='legs_sim_shorts',
                  headwear='headwear_sim_bike_helmet', back='back_sim_delivery_bag',
                  left='held_phone',
                  height=0.96, legRatio=0.93, headScale=1.08, shoulderWidth=1.10, torsoBulk=1.04, limbThickness=1.04, footScale=1.12,
                  faceJaw=-0.15, faceBrow=0.25, faceSmile=0.60),
        preset_fn('sim', 'sim_detective', 'City Detective', 'Walk_Formal_Loop',
                  {'skin': '#d8a67e', 'hair': '#3c342e', 'primary': '#7c6b54', 'secondary': '#3b3228',
                   'accent': '#a64234', 'metal': '#dce2e8', 'eye': '#385c7c'},
                  body='body_athletic', head='head_angular', hair='hair_short_part',
                  torso='torso_sim_blazer', legs='legs_sim_jeans',
                  headwear='headwear_sim_fedora', right='held_sim_flashlight',
                  height=1.01, legRatio=0.92, headScale=1.08, shoulderWidth=1.16, torsoBulk=1.08, waistScale=0.93, limbThickness=1.06, footScale=1.10,
                  faceJaw=0.25, faceNose=0.25, faceBrow=-0.45, faceSmile=-0.25),
        # ---- Neighborhood & Lifestyle ----
        preset_fn('sim', 'sim_businesswoman', 'City Director', 'Walk_Formal_Loop',
                  {'skin': '#f0ceb2', 'hair': '#2a2224', 'primary': '#324a6e', 'secondary': '#283040',
                   'accent': '#d9a441', 'metal': '#c8d2dc', 'eye': '#3a5a78'},
                  body='body_slim', head='head_angular', hair='hair_bob',
                  torso='torso_sim_cardigan_top', legs='legs_sim_casual_skirt',
                  height=0.96, legRatio=0.94, headScale=1.08, shoulderWidth=1.08, torsoBulk=1.00, waistScale=0.86, limbThickness=1.02, footScale=1.08,
                  faceJaw=-0.30, faceNose=-0.15, faceBrow=0.10, faceSmile=0.35),
        preset_fn('sim', 'sim_gardener', 'Park Gardener', 'Idle_Loop',
                  {'skin': '#bc8358', 'hair': '#b4b8c0', 'primary': '#4c7648', 'secondary': '#e2d4b0',
                   'accent': '#d99842', 'metal': '#8a94a0', 'eye': '#346b4c'},
                  body='body_athletic', head='head_stern', hair='hair_short_part',
                  torso='torso_sim_work_overalls', legs='legs_sim_cargo_pants',
                  headwear='headwear_sim_fedora', back='back_sim_hiking_pack',
                  height=0.98, legRatio=0.91, headScale=1.08, shoulderWidth=1.16, torsoBulk=1.12, limbThickness=1.08, footScale=1.12,
                  faceJaw=0.35, faceNose=0.35, faceBrow=0.25, faceSmile=0.65),
        preset_fn('sim', 'sim_skater', 'Street Skater', 'Idle_Loop',
                  {'skin': '#e4b894', 'hair': '#d49a42', 'primary': '#4d66c8', 'secondary': '#343a4c',
                   'accent': '#f26a58', 'metal': '#dce4ec', 'eye': '#2e5d8c'},
                  body='body_slim', head='head_cheerful', hair='hair_swept',
                  torso='torso_sim_hoodie', legs='legs_sim_shorts',
                  headwear='headwear_sim_bike_helmet', back='back_sim_hiking_pack',
                  right='held_coffee_cup',
                  height=0.95, legRatio=0.91, headScale=1.14, shoulderWidth=1.22, torsoBulk=1.18, limbThickness=1.12, footScale=1.20,
                  faceJaw=-0.25, faceBrow=0.30, faceSmile=0.65),
        preset_fn('sim', 'sim_barista', 'Cafe Barista', 'Idle_Loop',
                  {'skin': '#d8a67e', 'hair': '#5c3824', 'primary': '#486858', 'secondary': '#e8dcc8',
                   'accent': '#d47c48', 'metal': '#b8c4d0', 'eye': '#4c382c'},
                  body='body_slim', head='head_trimmed_beard', hair='hair_swept',
                  torso='torso_sim_counter_apron', legs='legs_sim_jeans',
                  right='held_coffee_cup',
                  height=0.98, legRatio=0.93, headScale=1.08, shoulderWidth=1.12, torsoBulk=1.06, waistScale=0.92, limbThickness=1.04, footScale=1.10,
                  faceJaw=-0.10, faceNose=0.10, faceBrow=0.20, faceSmile=0.60),
    ]
