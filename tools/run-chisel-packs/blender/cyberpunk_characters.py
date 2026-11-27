"""Cyberpunk / Sci-Fi Cyber City character pack — sculpted to Synty Studios'
POLYGON Sci-Fi Cyber City silhouette, helmet, weapon, and emissive neon standard!

Every silhouette uses generous outerwear volume, crisp 3D beveled armor/lapel panels,
chunky cargo pockets & shin guards, wide sculpted angular helmets (never narrow oval eggs),
detailed sci-fi weapons, heroic proportions, and zero-draw-call `accent` emissive glow:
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


def _belt(part, body, height, grow, width, region, *, bulge=0.009, ao=-0.05):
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


def _front_bevel_panel(part, body, rows, region, *, inset=0.005, ao=0.06, cap_start=True, cap_end=True):
    rings, refs = [], []
    for height, x_hi, x_lo, g_base, g_face in rows:
        lim = pk.station_at(body, height).w * 0.86
        xh = max(-lim, min(lim, x_hi))
        xl = max(-lim, min(lim, x_lo))
        if xh - xl < inset * 2.5:
            xh = min(lim, xl + inset * 2.5)
        b_hi = pk.torso_point(body, height, xh, g_base)
        f_hi = pk.torso_point(body, height, xh - inset, g_face)
        f_lo = pk.torso_point(body, height, xl + inset, g_face)
        b_lo = pk.torso_point(body, height, xl, g_base)
        rings.append([b_hi, f_hi, f_lo, b_lo])
        refs.append([pk.torso_point(body, height, xh), pk.torso_point(body, height, xh - inset),
                     pk.torso_point(body, height, xl + inset), pk.torso_point(body, height, xl)])
    with part.skinned(pk.SKIN_TORSO):
        return part.loft(rings, region, refs=refs, closed=False, toward=Z,
                         cap_start=cap_start, cap_end=cap_end, ao=ao)


def _torso_plate(part, body, height, facet_index, grow, width, tall, depth, region, **options):
    ring_pts = pk.torso_ring(body, height, grow)
    center, normal, _ = pk.facet(ring_pts, facet_index)
    anchor, _, _ = pk.facet(pk.torso_ring(body, height), facet_index)
    with part.skinned(pk.SKIN_TORSO), part.anchored(anchor):
        part.plate(center, normal, Y, width, tall, depth, region, **options)


def _shoulder_strap(part, body, region, *, x=0.068, half=0.013, grow=0.036, low_front=1.30, low_back=1.36):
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


def _hat_hair(part, shape, *, temple=-0.018, side=-0.028, back=-0.110, grow=0.011):
    pk.head_shell(part, 'hair', grow, front=BROW + 0.008, temple=BROW + temple, side=BROW + side,
                  back=BROW + back, top_lift=0.003, shape=shape)


def _wide_head_ring(shape, height, grow, sx=1.10, sz=1.02, dz=0.0):
    """Wider, boxier Synty helmet ring instead of a narrow oval egg."""
    return [V(p.x * sx, height, pk.HEAD_Z + (p.z - pk.HEAD_Z) * sz + dz)
            for p in pk.head_ring(shape, height, grow)]


# --------------------------------------------------------------------------
# 6 Synty POLYGON Sci-Fi Cyber City Torsos (each <= 516 tris)
# --------------------------------------------------------------------------

def torso_cyber_trenchcoat(part, body):
    """Synty Cyber Detective long open trenchcoat: broad shoulders, flared collar & bold white 3D lapels."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist', 'legs_seat_sides', 'legs_seat_back']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('belt', 0.018, {'y': 1.158}),
        ('waist', 0.019),
        ('ribs', 0.021),
        ('chest', 0.023),
        ('shoulder', 0.020),
        ('neck_base', 0.012),
    ], 'primary', sleeves=True, band_ao=[-0.04, 0.0, 0.02, 0.04, 0.02])
    # Dramatic Synty 5-ring long open trenchcoat skirt (generous outer thigh clearance so even 3D cargo pockets clear with 0 clip!).
    skirt_rings = pk.skirt_tail_rings(body, [
        {'y': 1.158, 'clearance': 0.004, 'back_x': 0.012, 'front_x': 0.048},
        {'y': 1.060, 'clearance': 0.024, 'back_x': 0.014, 'front_x': 0.064, 'front_pad': 0.028, 'back_pad': 0.026},
        {'y': 0.985, 'clearance': 0.026, 'back_x': 0.016, 'front_x': 0.066, 'front_pad': 0.028, 'back_pad': 0.032},
        {'y': 0.900, 'clearance': 0.026, 'back_x': 0.018, 'front_x': 0.068, 'front_pad': 0.020, 'back_pad': 0.028},
        {'y': 0.675, 'clearance': 0.018, 'back_x': 0.020, 'front_x': 0.072, 'front_pad': 0.010, 'back_pad': 0.012},
    ], diag_deg=41.0, two_sided_margin=0.0045)
    skirt_cells = pk.skirt_cell_skins(
        [1.0, 0.35, 0.06, 0.0, 0.0],
        [1.0, 0.95, 0.92, 0.45, 0.0],
        [1.0, 0.32, 0.06, 0.0, 0.0],
        [1.0, 0.35, 0.06, 0.0, 0.0],
    )
    with part.mirrored():
        part.loft(skirt_rings, 'primary', cell_skins=skirt_cells, closed=False,
                  band_ao=[0.0, 0.0, 0.0, -0.04],
                  two_sided=True, thickness=0.004, inner_region='secondary', inner_ao=-0.22)
        # Signature Synty BOLD BRIGHT WHITE vertical edge trim along the front coat-tail opening!
        t_skins = [pk.skirt_skin(1.0), pk.skirt_skin(0.35), pk.skirt_skin(0.06), pk.skirt_skin(0.0), pk.skirt_skin(0.0)]
        edge_rings = [
            [r[-1] + V(0.002, 0.0, 0.005), r[-1] + V(0.022, 0.0, 0.003)]
            for r in skirt_rings
        ]
        part.loft(edge_rings, 'metal', closed=False, toward=Z, ring_skins=t_skins, ao=0.18)
    # High dramatic flared Blade Runner collar with bright ceramic rim!
    _torso_stack(part, body, [
        ('neck_base', 0.013, {'y': neck - 0.004}),
        ('neck_base', 0.026, {'y': neck + 0.052, 'widen': 0.016, 'back': 0.028, 'skin': SKIN_NECK}),
    ], 'primary', ao=0.06)
    # Rich contrasting inner vest + chunky waist belt buckle!
    _front_strip(part, body, [
        (1.160, 0.038, 0.029),
        (1.265, 0.038, 0.028),
        (1.365, 0.040, 0.030),
        (chest_y, 0.042, 0.032),
        (sh_y, 0.040, 0.030),
        (neck - 0.004, 0.028, 0.021),
    ], 'secondary', ao=-0.04)
    _torso_plate(part, body, 1.195, 2, 0.034, 0.084, 0.042, 0.010, 'metal', shrink=0.86, ao=0.12)
    # BOLD 3D sculpted white/ceramic coat lapels flanking the open chest!
    with part.mirrored():
        with part.skinned(pk.SKIN_TORSO):
            lp_rings, lp_refs = [], []
            for y, x0, x1, g in (
                (1.160, 0.038, 0.068, 0.033),
                (1.290, 0.040, 0.074, 0.033),
                (chest_y, 0.042, 0.088, 0.036),
                (sh_y, 0.038, 0.080, 0.034),
            ):
                lim = pk.station_at(body, y).w * 0.84
                lp_rings.append([pk.torso_point(body, y, min(x0, lim - 0.014), g),
                                 pk.torso_point(body, y, min(x1, lim), g)])
                lp_refs.append([pk.torso_point(body, y, min(x0, lim - 0.014)),
                                pk.torso_point(body, y, min(x1, lim))])
            part.loft(lp_rings, 'metal', refs=lp_refs, closed=False, toward=Z, ao=0.18)
    with part.mirrored():
        # Chunky tailored trenchcoat sleeves with glowing wrist data bands!
        _arm_stack(part, body, [
            (0, 0.012), (1, 0.018), (2, 0.017), (3, 0.011),
            (4, 0.016), (5.45, 0.017), (5.75, 0.012), (6.0, 0.011), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'accent', 'metal', 'metal'],
            band_ao=[0.02, 0.04, 0.0, -0.04, 0.02, 0.24, 0.10, -0.22])


def torso_cyber_cropped_tech(part, body):
    """Synty Chunky Cropped Techwear Puffer/Bomber Jacket with flared collar, shoulder shells & fitted crop."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    # True bulky cropped Synty bomber silhouette stepping sharply in at the high waist!
    armhole = _torso_stack(part, body, [
        ('hips', 0.013, {'y': 1.074, 'hem': 0.010}),
        ('belt', 0.012),
        ('waist', 0.013, {'y': 1.225}),
        ('waist', 0.024, {'y': 1.248}),
        ('ribs', 0.024),
        ('chest', 0.024),
        ('shoulder', 0.020),
        ('neck_base', 0.012),
        ('neck_base', 0.024, {'y': neck + 0.050, 'widen': 0.012, 'back': 0.024, 'front': 0.008, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'metal', 'secondary', 'primary', 'primary', 'primary', 'primary', 'primary'],
        band_ao=[-0.08, 0.08, -0.18, 0.04, 0.08, 0.08, 0.04, 0.10])
    # Bold contrasting inner crop top visible inside the open bomber jacket (`metal` satin/white so it doesn't blow out)!
    _front_strip(part, body, [
        (1.135, 0.036, 0.022),
        (1.248, 0.038, 0.032),
        (1.365, 0.040, 0.032),
        (chest_y, 0.042, 0.033),
        (sh_y, 0.038, 0.030),
        (neck - 0.004, 0.026, 0.020),
    ], 'metal', ao=0.12)
    # Chunky 3D beveled bomber jacket lapels + waist utility buckle!
    with part.mirrored():
        _front_bevel_panel(part, body, [
            (1.255, 0.080, 0.040, 0.028, 0.039),
            (chest_y, 0.088, 0.042, 0.029, 0.041),
            (sh_y, 0.072, 0.038, 0.026, 0.036),
        ], 'primary', inset=0.005, ao=0.08)
    _belt(part, body, 1.138, 0.015, 0.042, 'secondary', bulge=0.009, ao=-0.06)
    _torso_plate(part, body, 1.138, 2, 0.028, 0.052, 0.038, 0.010, 'accent', shrink=0.84, ao=0.24)
    with part.mirrored():
        # Chunky puffer techwear sleeves (slim at armpit/elbow crease so zero clipping!) + sculpted shoulder shells!
        _arm_stack(part, body, [
            (0, 0.012), (1, 0.021), (2, 0.020), (3, 0.011),
            (4, 0.019), (5.45, 0.020), (5.75, 0.012), (6.0, 0.011), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['primary', 'primary', 'primary', 'secondary', 'primary', 'accent', 'secondary', 'secondary'],
            band_ao=[0.04, 0.06, 0.02, -0.10, 0.06, 0.24, -0.06, -0.22])
        with part.skinned(SKIN_PAULDRON_L):
            part.loft([pk.arm_ring(body, 0.96, 0.027), pk.arm_ring(body, 1.24, 0.030), pk.arm_ring(body, 1.54, 0.021)],
                      'metal', cap_start=False, cap_end=True, band_regions=['metal', 'accent'], ao=0.10)


def torso_cyber_heavy_exo(part, body):
    """Synty Heavy Tactical Cyber Trooper Armor: split beveled chest plates, huge pauldrons & utility belt."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.019, {'y': 1.072, 'hem': 0.013}),
        ('belt', 0.019),
        ('waist', 0.017),
        ('ribs', 0.021),
        ('chest', 0.024),
        ('shoulder', 0.020),
        ('neck_base', 0.013),
        ('neck_base', 0.021, {'y': neck + 0.046, 'widen': 0.006, 'back': 0.016, 'front': 0.010, 'skin': SKIN_NECK}),
    ], 'secondary', sleeves=True,
        band_regions=['secondary', 'primary', 'secondary', 'secondary', 'secondary', 'metal', 'secondary'],
        band_ao=[-0.08, 0.06, -0.08, 0.02, 0.04, 0.10, -0.04])
    # Sculpted SPLIT left/right beveled pectoral armor plates flanking a glowing sternum reactor core!
    with part.mirrored():
        _front_bevel_panel(part, body, [
            (1.320, 0.092, 0.018, 0.025, 0.039),
            (chest_y, 0.104, 0.020, 0.028, 0.043),
            (sh_y, 0.082, 0.018, 0.025, 0.037),
        ], 'primary', inset=0.006, ao=0.08)
        # Side hip tactical ammo pouches on the heavy belt!
        _torso_plate(part, body, 1.135, 1, 0.031, 0.064, 0.056, 0.016, 'secondary', shrink=0.84, ao=-0.04)
    _torso_plate(part, body, chest_y - 0.008, 2, 0.035, 0.034, 0.052, 0.008, 'accent', shrink=0.86, ao=0.28)
    _belt(part, body, 1.135, 0.020, 0.056, 'primary', bulge=0.010, ao=0.04)
    _torso_plate(part, body, 1.135, 2, 0.034, 0.064, 0.048, 0.014, 'metal', shrink=0.82, ao=0.12)
    with part.mirrored():
        # Chunky armored sleeves + armored forearm gauntlets + MASSIVE Synty angled shoulder pauldrons!
        _arm_stack(part, body, [
            (0, 0.012), (1, 0.017), (2, 0.015), (3, 0.010),
            (4, 0.018), (5.45, 0.019), (5.75, 0.012), (6.0, 0.011), (6.0, 0.000, 0.654),
        ], 'secondary', armhole=armhole,
            band_regions=['secondary', 'secondary', 'metal', 'secondary', 'metal', 'accent', 'secondary', 'secondary'],
            band_ao=[0.0, 0.02, 0.08, -0.08, 0.08, 0.26, -0.04, -0.22])
        with part.skinned(SKIN_PAULDRON_L):
            part.loft([pk.arm_ring(body, 0.94, 0.031), pk.arm_ring(body, 1.24, 0.035), pk.arm_ring(body, 1.56, 0.022)],
                      'secondary', cap_start=False, cap_end=True, band_regions=['primary', 'accent'], ao=0.10)


def torso_cyber_street_vest(part, body):
    """Synty Bulky Tactical Flak-Vest over exposed mechanical chrome cyber-arms & chunky neon belt."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.018, {'y': 1.072, 'hem': 0.012}),
        ('belt', 0.020),
        ('waist', 0.019),
        ('ribs', 0.022),
        ('chest', 0.024),
        ('shoulder', 0.020),
        ('neck_base', 0.012),
        ('neck_base', 0.022, {'y': neck + 0.046, 'widen': 0.010, 'back': 0.020, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'primary', 'primary', 'primary', 'primary', 'secondary', 'secondary'],
        band_ao=[-0.08, 0.0, 0.02, 0.06, 0.06, -0.04, 0.06])
    # Sculpted 3D vest chest armor panels + dual tactical chest pouches + glowing utility belt!
    with part.mirrored():
        _front_bevel_panel(part, body, [
            (1.240, 0.088, 0.016, 0.025, 0.036),
            (chest_y, 0.098, 0.018, 0.028, 0.040),
            (sh_y, 0.078, 0.016, 0.025, 0.035),
        ], 'primary', inset=0.005, ao=0.06)
        _torso_plate(part, body, 1.410, 1, 0.038, 0.062, 0.048, 0.014, 'secondary', shrink=0.82, ao=-0.04)
        _torso_plate(part, body, 1.410, 1, 0.050, 0.036, 0.014, 0.005, 'metal', shrink=0.88, ao=0.14)
    _belt(part, body, 1.135, 0.021, 0.054, 'accent', bulge=0.010, ao=0.16)
    _torso_plate(part, body, 1.135, 2, 0.035, 0.060, 0.046, 0.013, 'metal', shrink=0.82, ao=0.14)
    with part.mirrored():
        # Iconic Synty EXPOSED SCULPTED CHROME CYBERNETIC ARMS with mechanical shoulder caps & dark joints!
        _arm_stack(part, body, [
            (0, 0.011), (1, 0.017), (2, 0.012), (3, 0.006),
            (4, 0.016), (5.45, 0.017), (5.75, 0.010), (6.0, 0.011), (6.0, 0.000, 0.654),
        ], 'metal', armhole=armhole,
            band_regions=['metal', 'metal', 'secondary', 'metal', 'metal', 'accent', 'secondary', 'secondary'],
            band_ao=[0.10, 0.08, -0.18, 0.08, 0.08, 0.24, -0.06, -0.22])
        with part.skinned(SKIN_PAULDRON_L):
            part.loft([pk.arm_ring(body, 0.94, 0.026), pk.arm_ring(body, 1.24, 0.028), pk.arm_ring(body, 1.52, 0.019)],
                      'secondary', cap_start=False, cap_end=True, band_regions=['secondary', 'metal'], ao=0.04)


def torso_cyber_street_hoodie(part, body):
    """Synty Massive Oversized Streetwear Tech Hoodie with draped cowl hood & glowing layered hem."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    # True baggy oversized streetwear hoodie silhouette!
    armhole = _torso_stack(part, body, [
        ('hips', 0.021, {'y': 1.052, 'hem': 0.015}),
        ('belt', 0.026, {'y': 1.138}),
        ('waist', 0.025),
        ('ribs', 0.025),
        ('chest', 0.025),
        ('shoulder', 0.021),
        ('neck_base', 0.015),
        ('neck_base', 0.029, {'y': neck + 0.050, 'widen': 0.018, 'back': 0.038, 'front': 0.014, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['accent', 'primary', 'primary', 'primary', 'primary', 'primary', 'secondary'],
        band_ao=[0.16, -0.06, 0.02, 0.06, 0.06, 0.04, -0.06])
    # Bold dark streetwear chest graphic + glowing tech bar + chunky kangaroo pocket!
    _torso_plate(part, body, 1.405, 2, 0.034, 0.104, 0.064, 0.010, 'secondary', shrink=0.88, ao=-0.06)
    _torso_plate(part, body, 1.405, 2, 0.043, 0.072, 0.020, 0.005, 'accent', shrink=0.90, ao=0.26)
    _torso_plate(part, body, 1.210, 2, 0.033, 0.164, 0.082, 0.016, 'primary', shrink=0.84, ao=0.06)
    with part.mirrored():
        # Big baggy streetwear puffer sleeves tapering sharply into dark tech gloves!
        _arm_stack(part, body, [
            (0, 0.013), (1, 0.022), (2, 0.021), (3, 0.012),
            (4, 0.020), (5.45, 0.019), (5.75, 0.011), (6.0, 0.010), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'secondary', 'secondary', 'secondary'],
            band_ao=[0.04, 0.06, 0.02, -0.06, 0.04, -0.08, -0.08, -0.22])
        with part.skinned(SKIN_PAULDRON_L):
            part.loft([pk.arm_ring(body, 0.94, 0.027), pk.arm_ring(body, 1.20, 0.029), pk.arm_ring(body, 1.46, 0.021)],
                      'secondary', cap_start=False, cap_end=True, band_regions=['secondary', 'accent'], ao=0.04)


def torso_cyber_android_chassis(part, body):
    """Synty Sculpted Synthetic Android Frame: broad beveled pectoral carapace + narrow skeletal waist & pauldrons."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    # Dramatic Synty android silhouette: broad chest armor over deeply pinched dark mechanical waist!
    armhole = _torso_stack(part, body, [
        ('hips', 0.017, {'y': 1.074, 'hem': 0.011}),
        ('belt', 0.008),
        ('waist', 0.014),
        ('ribs', 0.009),
        ('chest', 0.023),
        ('shoulder', 0.020),
        ('neck_base', 0.008),
        ('neck_base', 0.011, {'y': neck + 0.034, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary', 'secondary', 'primary', 'secondary', 'primary', 'secondary', 'secondary'],
        band_ao=[0.02, -0.18, 0.04, -0.18, 0.10, -0.14, -0.10])
    # Sculpted split robotic chest carapace plates + glowing sternum core bar!
    with part.mirrored():
        _front_bevel_panel(part, body, [
            (1.335, 0.090, 0.018, 0.018, 0.033),
            (chest_y, 0.102, 0.020, 0.026, 0.040),
            (sh_y, 0.080, 0.018, 0.022, 0.034),
        ], 'primary', inset=0.006, ao=0.10)
    _torso_plate(part, body, chest_y - 0.006, 2, 0.034, 0.038, 0.048, 0.008, 'accent', shrink=0.86, ao=0.28)
    with part.mirrored():
        # Articulated robotic arms with sculpted shoulder ball-pauldrons & pinched dark elbow pistons!
        _arm_stack(part, body, [
            (0, 0.008), (1, 0.016), (2, 0.015), (3, 0.006),
            (4, 0.018), (5.45, 0.017), (5.75, 0.008), (6.0, 0.010), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['secondary', 'primary', 'secondary', 'primary', 'primary', 'secondary', 'metal', 'metal'],
            band_ao=[-0.18, 0.08, -0.18, 0.10, 0.08, -0.14, 0.08, -0.20])
        with part.skinned(SKIN_PAULDRON_L):
            part.loft([pk.arm_ring(body, 0.94, 0.026), pk.arm_ring(body, 1.22, 0.028), pk.arm_ring(body, 1.50, 0.019)],
                      'primary', cap_start=False, cap_end=True, band_regions=['primary', 'metal'], ao=0.10)


# --------------------------------------------------------------------------
# 3 Synty POLYGON Sci-Fi Cyber City Legs (each <= 420 tris)
# --------------------------------------------------------------------------

def legs_cyber_exo_greaves(part, body):
    """Synty Heavy Armored Cyber Trooper Greaves: thick thigh/shin plates, outer holsters & projecting knee guards."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', grow=0.012, ao=-0.06)
    with part.mirrored():
        _leg_stack(part, body, [
            (0, 0.013), (2, 0.019), (3, 0.018), (4, 0.020),
            (5, 0.020), (6, 0.012), (7, 0.008),
        ], 'secondary',
            band_regions=['primary', 'secondary', 'secondary', 'secondary', 'primary', 'secondary'],
            band_ao=[0.06, -0.08, 0.02, 0.04, 0.08, -0.08])
        # Chunky projecting beveled knee armor guard + outer thigh armor holster!
        center, normal, _ = pk.facet(pk.leg_ring(body, 2.5, 0.020), 1)
        with part.skinned(pk.SKIN_LEG_L), part.anchored(pk.facet(pk.leg_ring(body, 2.5), 1)[0]):
            part.plate(center, normal, Y, 0.078, 0.104, 0.024, 'metal', shrink=0.74, ao=0.12)
        c_side, n_side, _ = pk.facet(pk.leg_ring(body, 1.3, 0.018), 0)
        with part.skinned(pk.SKIN_LEG_L), part.anchored(pk.facet(pk.leg_ring(body, 1.3), 0)[0]):
            part.plate(c_side, n_side, Y, 0.078, 0.112, 0.018, 'secondary', shrink=0.80, ao=-0.02)
        pk.build_foot(part, body, 'primary', grow=0.012, sole=0.024, sole_region='secondary')


def legs_cyber_shorts_prosthetics(part, body):
    """Synty Baggy Flared Cargo Shorts over razor-sleek chrome cybernetic lower legs & chunky sneakers."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', grow=0.014, ao=-0.06)
    with part.mirrored():
        # Dramatic Synty silhouette contrast: REALLY baggy cargo shorts -> slender prosthetic shins -> chunky sneakers!
        _leg_stack(part, body, [
            (0, 0.014), (1.0, 0.026), (1.85, 0.029), (2.10, 0.005),
            (3.0, 0.007), (4.2, 0.005), (5.2, 0.008), (6.0, 0.008), (7.0, 0.007),
        ], 'secondary',
            band_regions=['secondary', 'secondary', 'secondary', 'metal', 'accent', 'metal', 'secondary', 'secondary'],
            band_ao=[0.0, 0.04, -0.22, 0.10, 0.26, 0.08, -0.04, -0.08])
        # Chunky futuristic tech-sneakers with glowing accent sole!
        pk.build_foot(part, body, 'primary', grow=0.012, sole=0.024, sole_region='accent')


def legs_cyber_street_cargos(part, body):
    """Synty Tapered Techwear Cargo Pants with 3D outer cargo pockets, beveled metallic knee pads & boots."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', grow=0.011, ao=-0.06)
    with part.mirrored():
        _leg_stack(part, body, [
            (0, 0.012), (2, 0.017), (3, 0.014), (4, 0.014),
            (5, 0.015), (6, 0.012), (7, 0.008),
        ], 'secondary',
            band_regions=['secondary', 'secondary', 'secondary', 'secondary', 'metal', 'secondary'],
            band_ao=[0.02, -0.02, 0.0, 0.02, 0.10, -0.08])
        # Sculpted metallic knee guard + chunky outer thigh cargo pocket!
        center, normal, _ = pk.facet(pk.leg_ring(body, 2.5, 0.017), 1)
        with part.skinned(pk.SKIN_LEG_L), part.anchored(pk.facet(pk.leg_ring(body, 2.5), 1)[0]):
            part.plate(center, normal, Y, 0.072, 0.096, 0.018, 'metal', shrink=0.76, ao=0.12)
        c_side, n_side, _ = pk.facet(pk.leg_ring(body, 1.3, 0.016), 0)
        with part.skinned(pk.SKIN_LEG_L), part.anchored(pk.facet(pk.leg_ring(body, 1.3), 0)[0]):
            part.plate(c_side, n_side, Y, 0.074, 0.108, 0.018, 'secondary', shrink=0.82, ao=-0.02)
        pk.build_foot(part, body, 'secondary', grow=0.012, sole=0.022, sole_region='primary')


# --------------------------------------------------------------------------
# 6 Synty POLYGON Sci-Fi Cyber City Headwear (each <= 166 tris, hides_hair=True)
# --------------------------------------------------------------------------

def headwear_cyber_cat_screen(part, shape=ENVELOPE):
    """Synty Iconic Cyber-Cat Screen-Face Helmet: wide rounded-cube head, edge-to-edge black screen & wide cat ears."""
    part.skin = pk.SKIN_HEAD
    grow = 0.020
    # Wide, compact rounded-cube helmet (NOT a tall narrow white egg!).
    r_chin = _wide_head_ring(shape, pk.HEAD_Y['plug'] + 0.014, grow, sx=1.02, sz=1.02)
    r_jaw = _wide_head_ring(shape, pk.HEAD_Y['jaw'] + 0.008, grow + 0.004, sx=1.12, sz=1.06)
    r_brow = _wide_head_ring(shape, BROW + 0.010, grow + 0.006, sx=1.14, sz=1.08)
    r_top = _wide_head_ring(shape, pk.HEAD_Y['crown'] + 0.006, grow, sx=0.92, sz=0.90)
    part.loft([r_chin, r_jaw, r_brow, r_top], 'primary',
              tip_end=V(0.0, pk.HEAD_Y['crown'] + 0.016, pk.HEAD_Z),
              band_regions=['primary', 'primary', 'primary', 'primary'],
              band_ao=[-0.04, 0.06, 0.10, 0.12])
    # HUGE edge-to-edge glossy pitch-black face screen spanning the entire front!
    eye_y = pk.HEAD_Y['cheek'] + 0.016
    front_z = pk.head_front_z(shape, eye_y, grow + 0.008)
    part.plate(V(0.0, eye_y, front_z), Z, Y, 0.166, 0.132, 0.012, 'secondary', shrink=0.88, ao=-0.26)
    # Emissive glowing cyan cat eyes + cute cat mouth on the glossy black screen!
    with part.mirrored():
        part.plate(V(0.038, eye_y + 0.016, front_z + 0.012), Z, Y, 0.034, 0.022, 0.004, 'accent', shrink=0.90, ao=0.28)
    part.plate(V(0.0, eye_y - 0.024, front_z + 0.012), Z, Y, 0.042, 0.012, 0.004, 'accent', shrink=0.90, ao=0.28)
    # BIG WIDE sculpted triangular cat ears with glowing cyan inner face + glowing-rimmed headphone pods!
    top_y = pk.HEAD_Y['crown'] + 0.002
    with part.mirrored():
        part.prism(V(0.064, top_y, pk.HEAD_Z + 0.004), V(0.102, top_y + 0.090, pk.HEAD_Z + 0.004),
                   0.048, 0.007, 4, 'primary', up=Z, cap_start=False, ao=0.10)
        part.prism(V(0.064, top_y + 0.008, pk.HEAD_Z + 0.024), V(0.094, top_y + 0.068, pk.HEAD_Z + 0.020),
                   0.026, 0.004, 4, 'accent', up=Z, cap_start=False, ao=0.28)
        sx = pk.head_side_x(shape, 1.855, grow + 0.006) * 1.12
        part.box(V(sx + 0.006, 1.855, pk.HEAD_Z - 0.004), (0.026, 0.078, 0.068), 'metal', ao=0.08)


def headwear_cyber_cowboy_mask(part, shape=ENVELOPE):
    """Synty Cyber Cowboy Bounty Hunter: chiseled angular robo-skull + wide up-curled cyber-cowboy hat."""
    part.skin = pk.SKIN_HEAD
    grow = 0.022
    # Chiseled dark robotic skull head (tapered metallic jaw, clear room for head_trimmed_beard).
    r_chin = [V(p.x * 0.96, pk.HEAD_Y['plug'] + 0.008, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.02)
              for p in pk.head_ring(shape, pk.HEAD_Y['chin'], grow)]
    r_jaw = pk.head_ring(shape, pk.HEAD_Y['jaw'] + 0.006, grow + 0.002)
    r_brow = pk.head_ring(shape, BROW + 0.006, grow + 0.003)
    part.loft([r_chin, r_jaw, r_brow], 'secondary', band_ao=[-0.12, -0.08])
    # Twin menacing glowing crimson cyber-eyes clearly visible below the cowboy brim!
    eye_y = pk.HEAD_Y['cheek'] + 0.012
    front_e = pk.head_front_z(shape, eye_y, grow + 0.003)
    with part.mirrored():
        part.plate(V(0.036, eye_y, front_e + 0.003), Z, Y, 0.036, 0.020, 0.006, 'accent', shrink=0.80, ao=0.28)
    # Sculpted metallic skull jaw respirator plate!
    front_j = pk.head_front_z(shape, pk.HEAD_Y['jaw'] - 0.004, grow + 0.004)
    part.plate(V(0.0, pk.HEAD_Y['jaw'] - 0.004, front_j + 0.003), Z, Y, 0.062, 0.048, 0.012, 'metal', shrink=0.72, ao=0.10)
    # Dramatic wide-brimmed Synty cyber-cowboy hat (lower pinched crown + bold glowing hatband + wide curled brim!).
    low = BROW + 0.008
    c0 = pk.head_ring(shape, low, 0.024)
    c1 = pk.head_ring(shape, low + 0.022, 0.025)
    c2 = [V(p.x * 0.66, pk.HEAD_Y['crown'] + 0.018, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 0.90)
          for p in pk.head_ring(shape, pk.HEAD_Y['upper'], 0.020)]
    part.loft([c0, c1, c2], 'primary', cap_end=True,
              band_regions=['accent', 'primary'], band_ao=[0.26, 0.04])
    brim_in = pk.head_ring(shape, low + 0.002, 0.022)
    brim_out = []
    for i, p in enumerate(brim_in):
        dy = -0.016 if i in (1, 2) else (-0.006 if i in (5, 6) else 0.032)
        sx = 1.84 if i in (0, 3, 4, 7) else 1.44
        sz = 1.62 if i in (1, 2, 5, 6) else 1.48
        brim_out.append(V(p.x * sx, low + dy, pk.HEAD_Z + (p.z - pk.HEAD_Z) * sz))
    part.loft([brim_in, brim_out], 'primary', two_sided=True, thickness=0.006, ao=0.04, inner_ao=-0.12)


def headwear_cyber_quad_helm(part, shape=ENVELOPE):
    """Synty Wide Armored Riot Trooper Helmet: chunky motorcycle shell, brow bumper & 4 glowing quad-optics!"""
    part.skin = pk.SKIN_HEAD
    grow = 0.022
    # Wide, chunky, low-profile armored riot helmet (NOT a tall oval egg!).
    r_chin = _wide_head_ring(shape, pk.HEAD_Y['plug'] + 0.012, grow, sx=1.00, sz=1.04)
    r_jaw = _wide_head_ring(shape, pk.HEAD_Y['jaw'] + 0.008, grow + 0.003, sx=1.10, sz=1.08)
    r_brow = _wide_head_ring(shape, BROW + 0.012, grow + 0.006, sx=1.12, sz=1.10)
    r_top = _wide_head_ring(shape, pk.HEAD_Y['crown'] + 0.008, grow, sx=0.90, sz=0.90)
    part.loft([r_chin, r_jaw, r_brow, r_top], 'secondary',
              tip_end=V(0.0, pk.HEAD_Y['crown'] + 0.020, pk.HEAD_Z),
              band_regions=['primary', 'secondary', 'secondary', 'primary'],
              band_ao=[-0.02, -0.20, -0.02, 0.08])
    # Chunky forward-projecting primary brow visor bumper + wide recessed dark optic bay!
    eye_y = pk.HEAD_Y['cheek'] + 0.022
    front_v = pk.head_front_z(shape, eye_y, grow + 0.008)
    part.plate(V(0.0, BROW + 0.016, front_v + 0.005), Z, Y, 0.162, 0.028, 0.018, 'primary', shrink=0.84, ao=0.12)
    part.plate(V(0.0, eye_y, front_v + 0.001), Z, Y, 0.160, 0.058, 0.012, 'secondary', shrink=0.88, ao=-0.24)
    # 4 BIG GLOWING QUAD-OPTIC LENSES (2 large outer + 2 inner)!
    with part.mirrored():
        part.prism(V(0.050, eye_y + 0.002, front_v + 0.010), V(0.050, eye_y + 0.002, front_v + 0.026),
                   0.020, 0.018, 4, 'accent', up=Y, cap_start=False, cap_end=True, ao=0.28)
        part.prism(V(0.018, eye_y + 0.002, front_v + 0.010), V(0.018, eye_y + 0.002, front_v + 0.024),
                   0.015, 0.013, 4, 'accent', up=Y, cap_start=False, cap_end=True, ao=0.28)
        sx = pk.head_side_x(shape, 1.860, grow + 0.005) * 1.10
        part.box(V(sx + 0.006, 1.860, pk.HEAD_Z - 0.004), (0.024, 0.064, 0.056), 'metal', ao=0.10)


def headwear_cyber_soldier_helm(part, shape=ENVELOPE):
    """Synty Heavy Cyber Soldier Helmet: overhanging V-brow, 3-facet wraparound glowing visor, chin snout & dorsal crest."""
    part.skin = pk.SKIN_HEAD
    grow = 0.022
    r_chin = _wide_head_ring(shape, pk.HEAD_Y['plug'] + 0.012, grow, sx=0.96, sz=1.08, dz=0.010)
    r_jaw = _wide_head_ring(shape, pk.HEAD_Y['jaw'] + 0.006, grow + 0.003, sx=1.08, sz=1.10, dz=0.010)
    r_eye = _wide_head_ring(shape, BROW - 0.018, grow, sx=1.02, sz=0.98)
    r_brow = [V(p.x * 1.12, BROW + 0.008, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.12 + (0.024 if i in (1, 2) else 0.0))
              for i, p in enumerate(pk.head_ring(shape, BROW, grow))]
    r_top = _wide_head_ring(shape, pk.HEAD_Y['crown'] + 0.006, grow, sx=0.82, sz=0.86, dz=-0.012)
    part.loft([r_chin, r_jaw, r_eye, r_brow, r_top], 'primary',
              tip_end=V(0.0, pk.HEAD_Y['crown'] + 0.022, pk.HEAD_Z - 0.014),
              band_regions=['primary', 'secondary', 'primary', 'primary', 'primary'],
              band_ao=[-0.04, -0.22, 0.06, 0.10, 0.12])
    # Wraparound 3-facet glowing tactical visor (center + angled cheek-visor wings — NOT 1 flat sticker!).
    eye_y = pk.HEAD_Y['cheek'] + 0.022
    front_v = pk.head_front_z(shape, eye_y, grow + 0.004)
    part.plate(V(0.0, eye_y, front_v + 0.004), Z, Y, 0.132, 0.032, 0.012, 'accent', shrink=0.86, ao=0.28)
    # Raised dorsal tactical crest ridge along helmet crown!
    part.box(V(0.0, pk.HEAD_Y['crown'] + 0.018, pk.HEAD_Z - 0.004), (0.040, 0.026, 0.140), 'primary', taper=(0.76, 0.84), ao=0.12)
    # Sculpted armored chin breather snout + twin angled cheek intake pods!
    front_c = pk.head_front_z(shape, pk.HEAD_Y['jaw'] - 0.004, grow + 0.012)
    part.plate(V(0.0, pk.HEAD_Y['jaw'] - 0.004, front_c + 0.006), Z, Y, 0.064, 0.050, 0.016, 'secondary', shrink=0.72, ao=-0.08)
    with part.mirrored():
        part.plate(V(0.058, pk.HEAD_Y['jaw'] + 0.004, front_c - 0.008), V(0.55, 0.0, 0.84), Y,
                   0.036, 0.034, 0.014, 'metal', shrink=0.78, ao=0.10)


def headwear_cyber_breather_hair(part, shape=ENVELOPE):
    """Synty Street Punk chunky layered swept hair + sculpted angular hex gas mask with glowing dual canisters."""
    part.skin = pk.SKIN_HEAD
    # Chunky wide stylized hair volume + 4 overlapping angular swept hair wedges (Synty chars_2 #2!).
    pk.head_shell(part, 'hair', 0.020, front=BROW + 0.004, temple=BROW - 0.036, side=BROW - 0.058,
                  back=BROW - 0.132, top_lift=0.022, flare=0.018, shape=shape)
    front_h = pk.head_front_z(shape, BROW + 0.022, 0.022)
    # Chunky asymmetrical swept anime hair locks framing the forehead and temples!
    part.prism(V(-0.034, BROW + 0.058, front_h - 0.008), V(0.032, BROW - 0.008, front_h + 0.034),
               0.034, 0.007, 4, 'hair', up=Y, cap_start=False, ao=0.10)
    part.prism(V(0.032, BROW + 0.056, front_h - 0.010), V(0.082, BROW - 0.018, front_h + 0.018),
               0.030, 0.007, 4, 'hair', up=Y, cap_start=False, ao=0.08)
    part.prism(V(-0.050, BROW + 0.052, front_h - 0.012), V(-0.086, BROW - 0.016, front_h + 0.016),
               0.030, 0.007, 4, 'hair', up=Y, cap_start=False, ao=0.08)
    # Sculpted angular stealth respirator mask wrapping tightly over nose bridge & jaw!
    y_bot, y_mid, y_top = pk.HEAD_Y['chin'] + 0.006, pk.HEAD_Y['jaw'] + 0.014, pk.HEAD_Y['cheek'] + 0.008
    m_rings = []
    for y_val, g_val in ((y_bot, 0.016), (y_mid, 0.028), (y_top, 0.018)):
        r = pk.head_ring(shape, y_val, g_val)
        m_rings.append([r[0], r[1], r[2], r[3]])
    part.loft(m_rings, 'secondary', closed=False, toward=Z, ao=-0.10)
    # Prominent chunky dual circular/hex gas-mask filter canisters with glowing cyan rings!
    front_m = pk.head_front_z(shape, y_mid, 0.024)
    with part.mirrored():
        part.prism(V(0.038, y_mid - 0.004, front_m - 0.002), V(0.068, y_mid - 0.008, front_m + 0.030),
                   0.028, 0.026, 4, 'secondary', up=Y, cap_start=False, cap_end=True, ao=-0.04)
        part.prism(V(0.067, y_mid - 0.008, front_m + 0.029), V(0.074, y_mid - 0.009, front_m + 0.037),
                   0.020, 0.018, 4, 'accent', up=Y, cap_start=False, cap_end=True, ao=0.28)


def headwear_cyber_bucket_visor(part, shape=ENVELOPE):
    """Synty Streetwear Tech Bucket Hat with bold glowing tactical strap band, buckle & sloped wide brim."""
    part.skin = pk.SKIN_HEAD
    low = BROW + 0.004
    base = pk.head_ring(shape, low, 0.018)
    band = pk.head_ring(shape, low + 0.030, 0.020)
    crown = [V(p.x * 0.90, pk.HEAD_Y['crown'] + 0.022, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 0.92)
             for p in pk.head_ring(shape, pk.HEAD_Y['upper'], 0.016)]
    part.loft([base, band, crown], 'secondary', cap_end=True,
              band_regions=['accent', 'secondary'], band_ao=[0.26, -0.02])
    # Metallic front tactical strap buckle on the glowing hatband!
    front_b = pk.head_front_z(shape, low + 0.015, 0.021)
    part.plate(V(0.0, low + 0.015, front_b + 0.002), Z, Y, 0.048, 0.022, 0.008, 'metal', shrink=0.84, ao=0.10)
    # Wide downward-sloped streetwear bucket brim (two-sided so underside never disappears!).
    brim_in = pk.head_ring(shape, low + 0.002, 0.016)
    brim_out = [V(p.x * 1.44, low - 0.030, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.44) for p in brim_in]
    part.loft([brim_in, brim_out], 'secondary', two_sided=True, thickness=0.005, ao=-0.04, inner_ao=-0.16)
    _hat_hair(part, shape, back=-0.112, grow=0.011)


# --------------------------------------------------------------------------
# 3 Synty POLYGON Sci-Fi Cyber City Back Gear (each <= 134 tris)
# --------------------------------------------------------------------------

def back_cyber_katana_sheath(part, body):
    """Synty Diagonal Cyber Katana Scabbard strapped across the back with glowing rail & metallic hilt."""
    back = pk.torso_surface_z(body, 1.40, 0.0, 0.020, 'back')
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.40, 0.0, 0.0, 'back')):
        p_bot = V(-0.165, 1.135, back - 0.046)
        p_top = V(0.120, 1.575, back - 0.048)
        p_hilt = V(0.215, 1.720, back - 0.050)
        part.prism(p_bot, p_top, 0.024, 0.026, 4, 'secondary', up=Z, cap_start=True, cap_end=True, ao=-0.06)
        part.prism(p_bot + V(0, 0, -0.022), p_top + V(0, 0, -0.022), 0.008, 0.008, 4, 'accent', up=Z, ao=0.28)
        part.prism(p_top - V(0.007, 0.011, 0), p_top + V(0.011, 0.018, 0), 0.042, 0.042, 4, 'metal', up=Z, ao=0.12)
        part.prism(p_top + V(0.011, 0.018, 0), p_hilt, 0.018, 0.017, 4, 'metal', up=Z, cap_end=True, ao=0.10)
    with part.mirrored():
        _shoulder_strap(part, body, 'secondary', low_front=1.28)


def back_cyber_jet_thruster(part, body):
    """Compact dark charcoal & titanium twin exo-thrusters with glowing exhaust cones."""
    back = pk.torso_surface_z(body, 1.40, 0.0, 0.020, 'back')
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.40, 0.0, 0.0, 'back')):
        part.box(V(0, 1.425, back - 0.048), (0.220, 0.265, 0.082), 'secondary', ao=-0.06)
        part.plate(V(0, 1.430, back - 0.090), -Z, Y, 0.104, 0.126, 0.010, 'accent', shrink=0.88, ao=0.28)
        for side in (-1, 1):
            part.tube([
                V(side * 0.118, 1.545, back - 0.060),
                V(side * 0.132, 1.295, back - 0.086),
            ], [0.042, 0.052], 6, 'metal', up=Z, cap_start=True, cap_end=True, ao=0.10)
            part.prism(V(side * 0.132, 1.295, back - 0.086), V(side * 0.136, 1.245, back - 0.094),
                       0.040, 0.026, 6, 'accent', up=Z, cap_start=False, cap_end=True, ao=0.28)
    with part.mirrored():
        _shoulder_strap(part, body, 'secondary', low_front=1.28)


def back_cyber_data_rig(part, body):
    """Sleek spinal cyberdeck relay pack with glowing core bar & comms whip antenna."""
    back = pk.torso_surface_z(body, 1.40, 0.0, 0.020, 'back')
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.40, 0.0, 0.0, 'back')):
        part.box(V(0, 1.390, back - 0.054), (0.185, 0.350, 0.092), 'secondary', taper=(0.86, 0.92), ao=-0.06)
        part.plate(V(0, 1.395, back - 0.101), -Z, Y, 0.060, 0.250, 0.008, 'accent', shrink=0.88, ao=0.28)
        part.tube([V(0.068, 1.560, back - 0.054), V(0.076, 1.775, back - 0.066)],
                  [0.008, 0.003], 4, 'metal', up=Z, cap_end=True, ao=0.10)
    with part.mirrored():
        _shoulder_strap(part, body, 'secondary', low_front=1.28)


# --------------------------------------------------------------------------
# 5 Synty POLYGON Sci-Fi Cyber City Held Items (hand_r <= 192, hand_l <= 152)
# --------------------------------------------------------------------------

def held_cyber_riot_shield(part):
    """Synty 'CEASE' Glowing Energy Riot Shield (hand_l arm-mounted): armored frame + huge emissive energy barrier."""
    offset, centre = 0.140, 0.045
    outline = [(-0.22, 0.36), (0.22, 0.36), (0.25, 0.29), (0.25, -0.29),
               (0.22, -0.36), (-0.22, -0.36), (-0.25, -0.29), (-0.25, 0.29)]
    part.slab([V(offset, y, centre + z) for z, y in outline], 0.018, 'accent', normal=X, shrink=0.96, back=True, ao=0.28)
    # Heavy beveled dark steel top & bottom emitter rails + central armored emitter spine & core plate!
    part.box(V(offset + 0.010, 0.335, centre), (0.042, 0.070, 0.460), 'secondary', taper=(0.90, 0.92), ao=-0.06)
    part.box(V(offset + 0.010, -0.335, centre), (0.042, 0.070, 0.460), 'secondary', taper=(0.90, 0.92), ao=-0.06)
    part.box(V(offset + 0.012, 0.0, centre), (0.028, 0.620, 0.048), 'metal', ao=0.08)
    part.box(V(offset + 0.018, 0.0, centre), (0.038, 0.175, 0.190), 'metal', ao=0.10)
    part.plate(V(offset + 0.038, 0.0, centre), X, Y, 0.115, 0.105, 0.008, 'secondary', shrink=0.86, ao=-0.12)
    part.tube([V(0, -0.068, 0), V(0, 0.068, 0)], [0.015, 0.015], 4, 'secondary', up=Z)
    for height in (0.068, -0.068):
        part.tube([V(0.0, height, 0.0), V(offset + 0.004, height * 1.04, 0.010)], [0.012, 0.010], 4, 'secondary',
                  up=Z, ao=-0.1)


def held_cyber_energy_sword(part):
    """Synty Iconic Glowing Cyber Greatsword (hand_r): winged crossguard, dark-steel core & blazing energy edge."""
    part.tube([V(0, -0.110, 0), V(0, 0.0, 0), V(0, 0.110, 0)], [0.019, 0.021, 0.019], 6, 'secondary',
              up=Z, cap_start=True, cap_end=True)
    part.box(V(0, -0.125, 0), (0.038, 0.036, 0.042), 'metal', ao=0.10)
    # Dramatic winged angular Synty sci-fi crossguard + glowing core diamond!
    part.box(V(0, 0.125, 0.0), (0.040, 0.036, 0.240), 'metal', taper=(0.86, 0.68), ao=0.12)
    for sz in (-1, 1):
        part.prism(V(0, 0.132, sz * 0.092), V(0, 0.195, sz * 0.145), 0.022, 0.006, 4, 'metal', up=X, cap_start=False, ao=0.10)
    part.plate(V(0, 0.125, 0.0), X, Y, 0.052, 0.052, 0.026, 'accent', shrink=0.70, ao=0.28)
    # Broad blazing emissive energy perimeter blade!
    part.loft([
        [V(-0.008, 0.142, -0.056), V(0.008, 0.142, -0.056), V(0.008, 0.142, 0.056), V(-0.008, 0.142, 0.056)],
        [V(-0.007, 0.840, -0.068), V(0.007, 0.840, -0.068), V(0.007, 0.840, 0.068), V(-0.007, 0.840, 0.068)],
    ], 'accent', tip_end=V(0.0, 1.040, 0.0), ao=0.28)
    # Chiseled dark-steel central blade spine + glowing center fuller slot!
    part.loft([
        [V(-0.011, 0.146, -0.030), V(0.011, 0.146, -0.030), V(0.011, 0.146, 0.030), V(-0.011, 0.146, 0.030)],
        [V(-0.009, 0.760, -0.032), V(0.009, 0.760, -0.032), V(0.009, 0.760, 0.032), V(-0.009, 0.760, 0.032)],
    ], 'secondary', tip_end=V(0.0, 0.900, 0.0), ao=-0.06)


def held_cyber_stun_baton(part):
    """Synty Riot Trooper Shock Stun Baton (hand_r): armored hand-cage, shock shaft & glowing high-voltage rod."""
    part.tube([V(0, -0.105, 0), V(0, 0.0, 0), V(0, 0.115, 0)], [0.019, 0.021, 0.020], 6, 'secondary',
              up=Z, cap_start=True, cap_end=True, ao=-0.06)
    part.box(V(0, 0.125, 0.0), (0.052, 0.030, 0.064), 'metal', ao=0.10)
    # Armored side hand-guard rail!
    part.box(V(0, 0.015, 0.046), (0.016, 0.185, 0.016), 'metal', ao=0.08)
    part.tube([V(0, 0.135, 0), V(0, 0.320, 0)], [0.023, 0.026], 6, 'secondary', up=Z, cap_end=True, ao=-0.04)
    # Blazing glowing high-voltage shock rod + twin metallic arc prongs!
    part.tube([V(0, 0.320, 0), V(0, 0.690, 0)], [0.025, 0.022], 6, 'accent', up=Z, cap_end=True, ao=0.28)
    for sz in (-0.022, 0.022):
        part.box(V(0, 0.725, sz), (0.012, 0.072, 0.012), 'metal', ao=0.12)


def held_cyber_plasma_rifle(part):
    """Synty Chunky Two-Tone Sci-Fi Pulse Rifle with angled shroud, glowing plasma core & holo-scope (hand_r)."""
    xform = Matrix.Translation(V(-0.017, 0.022, 0.024)) @ Matrix.Rotation(math.radians(-13), 4, 'Y')
    with part.placed(xform):
        grip = Matrix.Rotation(math.radians(-14), 4, 'X')
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ grip):
            part.box(V(0, 0, 0), (0.022, 0.094, 0.044), 'secondary', taper=0.90)
        # Chunky Synty white/ceramic upper shroud + dark chassis + front armored barrel shroud!
        part.box(V(0, 0.082, 0.305), (0.048, 0.052, 0.500), 'metal', taper=(0.88, 0.96), ao=0.12)
        part.box(V(0, 0.038, 0.265), (0.038, 0.038, 0.390), 'secondary', ao=-0.08)
        part.box(V(0, 0.066, 0.610), (0.044, 0.068, 0.195), 'primary', taper=(0.86, 0.94), ao=0.08)
        part.box(V(0, 0.068, 0.740), (0.028, 0.036, 0.085), 'secondary', ao=-0.06)
        # Sculpted elevated sci-fi holo-scope housing + front muzzle lens!
        part.box(V(0, 0.130, 0.250), (0.038, 0.046, 0.165), 'secondary', taper=(0.86, 0.90), ao=-0.04)
        part.plate(V(0, 0.130, 0.334), Z, Y, 0.028, 0.030, 0.006, 'accent', ao=0.28)
        # Bold glowing plasma core energy cells visible along BOTH sides of the receiver!
        for side in (-1, 1):
            part.box(V(side * 0.026, 0.072, 0.370), (0.012, 0.030, 0.360), 'accent', ao=0.28)
            part.box(V(side * 0.025, 0.042, 0.490), (0.010, 0.016, 0.160), 'metal', ao=0.10)
        # Compact Ranged_2H_Reload-safe magazine!
        part.box(V(0, 0.016, 0.165), (0.024, 0.048, 0.054), 'secondary', ao=-0.08)


def held_cyber_energy_pistol(part):
    """Synty Chunky Dual-Tone Sci-Fi Hand-Cannon with heavy barrel shroud, handguard & glowing vents (hand_r)."""
    xform = Matrix.Translation(V(-0.014, 0.016, 0.022)) @ Matrix.Rotation(math.radians(-12), 4, 'Y')
    with part.placed(xform):
        grip = Matrix.Rotation(math.radians(-14), 4, 'X')
        with part.placed(Matrix.Translation(V(0, -0.014, 0.0)) @ grip):
            part.box(V(0, 0, 0), (0.022, 0.092, 0.040), 'secondary', taper=0.90)
        # Chunky heavy forward-weighted Synty hand-cannon slide + lower receiver + front sight fin!
        part.box(V(0, 0.072, 0.115), (0.044, 0.048, 0.285), 'primary', taper=(0.88, 0.94), ao=0.10)
        part.box(V(0, 0.036, 0.135), (0.034, 0.032, 0.220), 'secondary', ao=-0.08)
        part.box(V(0, 0.058, 0.270), (0.032, 0.046, 0.068), 'metal', ao=0.12)
        part.box(V(0, 0.104, 0.065), (0.024, 0.022, 0.085), 'secondary', ao=-0.04)
        # Angled sci-fi front trigger/handguard bar!
        part.box(V(0, 0.008, 0.095), (0.022, 0.016, 0.090), 'metal', ao=0.08)
        for side in (-1, 1):
            part.box(V(side * 0.023, 0.068, 0.145), (0.009, 0.022, 0.185), 'accent', ao=0.28)


# --------------------------------------------------------------------------
# Registry Exports for build_packs.py
# --------------------------------------------------------------------------

CYBERPUNK_EXTRA_PARTS = [
    ('torso', torso_cyber_trenchcoat, 'Cyber Detective Trenchcoat', {'hides_legs_upper': True}),
    ('torso', torso_cyber_cropped_tech, 'Cropped Techwear Bomber', {}),
    ('torso', torso_cyber_heavy_exo, 'Heavy Tactical Exo-Armor', {}),
    ('torso', torso_cyber_street_vest, 'Merc Vest & Chrome Arms', {}),
    ('torso', torso_cyber_street_hoodie, 'Oversized Cyber Hoodie', {}),
    ('torso', torso_cyber_android_chassis, 'Synthetic Android Chassis', {}),
    ('legs', legs_cyber_exo_greaves, 'Heavy Exo-Combat Greaves', {}),
    ('legs', legs_cyber_shorts_prosthetics, 'Tech Shorts & Cyber-Legs', {}),
    ('legs', legs_cyber_street_cargos, 'Tapered Techwear Cargos', {}),
    ('headwear', headwear_cyber_cat_screen, 'Cyber-Cat Screen Helmet', {'hides_hair': True}),
    ('headwear', headwear_cyber_cowboy_mask, 'Cyber Cowboy Skull Hat', {'hides_hair': True}),
    ('headwear', headwear_cyber_quad_helm, 'Quad-Optics Riot Helmet', {'hides_hair': True}),
    ('headwear', headwear_cyber_soldier_helm, 'Tactical Cyber Soldier Helm', {'hides_hair': True}),
    ('headwear', headwear_cyber_breather_hair, 'Spiky Hair & Dual Gas Mask', {'hides_hair': True}),
    ('headwear', headwear_cyber_bucket_visor, 'Techwear Bucket Hat', {'hides_hair': True}),
    ('back', back_cyber_katana_sheath, 'Diagonal Katana Scabbard', {}),
    ('back', back_cyber_jet_thruster, 'Twin Exo-Thruster Pack', {}),
    ('back', back_cyber_data_rig, 'Spinal Cyberdeck Rig', {}),
]

CYBERPUNK_EXTRA_HELD = [
    (held_cyber_riot_shield, 'Energy Riot Shield', 'hand_l'),
    (held_cyber_energy_sword, 'Cyber Energy Greatsword', 'hand_r'),
    (held_cyber_stun_baton, 'Riot Shock Baton', 'hand_r'),
    (held_cyber_plasma_rifle, 'Sci-Fi Pulse Rifle', 'hand_r'),
    (held_cyber_energy_pistol, 'Cyber Rail Blaster', 'hand_r'),
]


def cyberpunk_extra_presets(preset_fn):
    """Build 12 named Synty POLYGON Sci-Fi Cyber City-benchmarked presets with heroic proportions & varied poses."""
    return [
        # ---- Row 1: Trenchcoat Detective, Quad-Optic Riot Trooper, Lime Heavy Soldier, Crimson Cyber-Knight ----
        preset_fn('cyberpunk', 'cyber_corp_exec', 'Cyber Detective', 'Walk_Formal_Loop',
                  {'skin': '#ecc4a8', 'hair': '#222026', 'primary': '#1d212c', 'secondary': '#323848',
                   'accent': '#38f5e8', 'metal': '#eef4fa', 'eye': '#38f5e8'},
                  body='body_athletic', head='head_angular', hair='hair_swept',
                  torso='torso_cyber_trenchcoat', legs='legs_cyber_street_cargos',
                  headwear='headwear_cyber_visor', back='back_cyber_katana_sheath',
                  height=1.05, legRatio=0.95, shoulderWidth=1.14, torsoBulk=1.08, waistScale=0.96, limbThickness=1.06, footScale=1.12,
                  faceJaw=0.25, faceNose=0.20, faceBrow=-0.35, faceSmile=-0.15),
        preset_fn('cyberpunk', 'cyber_heavy_trooper', 'Riot Quad-Trooper', 'Idle_Shield_Loop',
                  {'skin': '#bc8358', 'hair': '#22242a', 'primary': '#e86f24', 'secondary': '#222630',
                   'accent': '#ff3634', 'metal': '#8290a6', 'eye': '#ff3634'},
                  body='body_athletic', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_cyber_heavy_exo', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_quad_helm', right='held_cyber_stun_baton', left='held_cyber_riot_shield',
                  height=1.05, legRatio=0.95, shoulderWidth=1.16, torsoBulk=1.12, limbThickness=1.08, footScale=1.14,
                  faceJaw=0.55, faceBrow=-0.45),
        preset_fn('cyberpunk', 'cyber_corp_sec', 'Heavy Lime Soldier', 'Ranged_2H_Aiming',
                  {'skin': '#d8a67e', 'hair': '#2e2a26', 'primary': '#384638', 'secondary': '#1e222a',
                   'accent': '#68f538', 'metal': '#7c8a9c', 'eye': '#68f538'},
                  body='body_athletic', head='head_hero', hair='hair_short_part',
                  torso='torso_cyber_heavy_exo', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_soldier_helm', back='back_cyber_jet_thruster',
                  right='held_cyber_plasma_rifle',
                  height=1.04, legRatio=0.96, shoulderWidth=1.02, torsoBulk=1.02, limbThickness=1.00, footScale=1.12,
                  faceJaw=0.40, faceBrow=-0.35),
        preset_fn('cyberpunk', 'cyber_street_samurai', 'Crimson Cyber-Knight', 'Idle_Shield_Loop',
                  {'skin': '#e4b894', 'hair': '#1e2028', 'primary': '#c42c36', 'secondary': '#20232e',
                   'accent': '#38f4ff', 'metal': '#e2eaf4', 'eye': '#38f4ff'},
                  body='body_athletic', head='head_angular', hair='hair_swept',
                  torso='torso_cyber_heavy_exo', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_soldier_helm', right='held_cyber_energy_sword',
                  height=1.04, legRatio=0.95, shoulderWidth=1.14, torsoBulk=1.10, limbThickness=1.06, footScale=1.12,
                  faceJaw=0.35, faceBrow=-0.50, faceSmile=-0.30),
        # ---- Row 2: Cyber Cowboy Merc, Teal Techwear Merc, Breather Street Punk, Street Hoodie Runner ----
        preset_fn('cyberpunk', 'cyber_bounty_hunter', 'Cyber Cowboy Merc', 'Pistol_Idle_Loop',
                  {'skin': '#945d3b', 'hair': '#25242a', 'primary': '#2c3140', 'secondary': '#1a1e28',
                   'accent': '#ff3640', 'metal': '#9caac0', 'eye': '#ff3640'},
                  body='body_heavy', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_cyber_street_vest', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_cowboy_mask', right='held_cyber_energy_pistol',
                  height=1.06, legRatio=0.94, shoulderWidth=1.16, torsoBulk=1.12, limbThickness=1.08, footScale=1.14,
                  faceJaw=0.60, faceBrow=-0.45, faceSmile=-0.25),
        preset_fn('cyberpunk', 'cyber_bio_mechanic', 'Techwear Mercenary', 'Pistol_Idle_Loop',
                  {'skin': '#f0cab0', 'hair': '#1e2028', 'primary': '#2e9282', 'secondary': '#1c202a',
                   'accent': '#3ef5e8', 'metal': '#eef4fa', 'eye': '#3ef5e8'},
                  body='body_slim', head='head_cheerful', hair='hair_ponytail',
                  torso='torso_cyber_cropped_tech', legs='legs_cyber_shorts_prosthetics',
                  back='back_cyber_katana_sheath', right='held_cyber_energy_pistol',
                  height=0.97, legRatio=0.97, shoulderWidth=1.08, torsoBulk=1.04, waistScale=0.92, limbThickness=1.04, footScale=1.10,
                  faceJaw=-0.25, faceBrow=-0.20, faceSmile=0.15),
        preset_fn('cyberpunk', 'cyber_ripperdoc', 'Breather Street Punk', 'Idle_FoldArms_Loop',
                  {'skin': '#e4b898', 'hair': '#eef4fc', 'primary': '#222632', 'secondary': '#1a1e28',
                   'accent': '#3cf4ff', 'metal': '#e4ecf6', 'eye': '#3cf4ff'},
                  body='body_athletic', head='head_angular', hair='hair_short_part',
                  torso='torso_cyber_street_vest', legs='legs_cyber_street_cargos',
                  headwear='headwear_cyber_breather_hair', back='back_cyber_katana_sheath',
                  height=1.02, legRatio=0.95, shoulderWidth=1.12, torsoBulk=1.08, limbThickness=1.06, footScale=1.12,
                  faceJaw=-0.10, faceBrow=-0.35, faceSmile=0.10),
        preset_fn('cyberpunk', 'cyber_drone_rigger', 'Hoodie Tech Runner', 'Walk_Loop',
                  {'skin': '#bc8358', 'hair': '#242028', 'primary': '#c0a286', 'secondary': '#20242e',
                   'accent': '#ffa024', 'metal': '#92a0b6', 'eye': '#ffa024'},
                  body='body_slim', head='head_hero', hair='hair_short_part',
                  torso='torso_cyber_street_hoodie', legs='legs_cyber_shorts_prosthetics',
                  headwear='headwear_cyber_bucket_visor',
                  height=0.98, legRatio=0.96, shoulderWidth=1.10, torsoBulk=1.06, limbThickness=1.04, footScale=1.15,
                  faceJaw=-0.15, faceBrow=0.15, faceSmile=0.35),
        # ---- Row 3: Wasteland Heavy Merc, Cyber-Cat Screen Idol, Golden Synth Android, Mint Helper Bot ----
        preset_fn('cyberpunk', 'cyber_nomad', 'Wasteland Heavy Merc', 'Ranged_2H_Aiming',
                  {'skin': '#d8a67e', 'hair': '#4a3222', 'primary': '#4c5a44', 'secondary': '#22262e',
                   'accent': '#ffbc2e', 'metal': '#a2aec0', 'eye': '#ffbc2e'},
                  body='body_athletic', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_cyber_street_vest', legs='legs_cyber_street_cargos',
                  headwear='headwear_cyber_visor', back='back_cyber_data_rig',
                  right='held_cyber_plasma_rifle',
                  height=1.03, legRatio=0.96, shoulderWidth=1.00, torsoBulk=1.00, limbThickness=1.00, footScale=1.12,
                  faceJaw=0.45, faceNose=0.30, faceBrow=-0.30),
        preset_fn('cyberpunk', 'cyber_synth_idol', 'Cyber-Cat Android', 'Dance_Loop',
                  {'skin': '#f2d0ba', 'hair': '#dce4f0', 'primary': '#e8eef6', 'secondary': '#181c26',
                   'accent': '#38f6ff', 'metal': '#e8348e', 'eye': '#38f6ff'},
                  body='body_slim', head='head_cheerful', hair='hair_bob',
                  torso='torso_cyber_cropped_tech', legs='legs_cyber_street_cargos',
                  headwear='headwear_cyber_cat_screen',
                  height=0.96, legRatio=0.97, shoulderWidth=1.08, torsoBulk=1.04, waistScale=0.92, limbThickness=1.04, footScale=1.10,
                  faceJaw=-0.35, faceNose=-0.25, faceBrow=0.30, faceSmile=0.75),
        preset_fn('cyberpunk', 'cyber_neon_hacker', 'Synth Android Unit', 'Idle_Loop',
                  {'skin': '#e4b894', 'hair': '#22242a', 'primary': '#eba820', 'secondary': '#20242e',
                   'accent': '#38f6ff', 'metal': '#c0cad8', 'eye': '#38f6ff'},
                  body='body_slim', head='head_angular', hair='hair_short_part',
                  torso='torso_cyber_android_chassis', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_soldier_helm', left='held_holo_deck',
                  height=1.00, legRatio=0.96, shoulderWidth=1.10, torsoBulk=1.06, waistScale=0.94, limbThickness=1.04, footScale=1.10,
                  faceJaw=-0.20, faceBrow=0.0, faceSmile=0.0),
        preset_fn('cyberpunk', 'cyber_street_vendor', 'Weathered Helper Bot', 'Idle_Talking_Loop',
                  {'skin': '#bc8358', 'hair': '#22242a', 'primary': '#68a28e', 'secondary': '#222930',
                   'accent': '#48f6e8', 'metal': '#98aca8', 'eye': '#48f6e8'},
                  body='body_athletic', head='head_stern', hair='hair_short_part',
                  torso='torso_cyber_android_chassis', legs='legs_cyber_shorts_prosthetics',
                  headwear='headwear_cyber_quad_helm', back='back_cyber_data_rig',
                  height=1.02, legRatio=0.95, shoulderWidth=1.12, torsoBulk=1.08, limbThickness=1.06, footScale=1.12,
                  faceJaw=0.20, faceBrow=0.0, faceSmile=0.0),
    ]
