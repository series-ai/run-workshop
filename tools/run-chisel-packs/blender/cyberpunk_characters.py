"""Cyberpunk / Sci-Fi Cyber City character pack — completely redesigned and benchmarked
against Synty Studios' POLYGON Sci-Fi Cyber City!

Features Synty's iconic Cyber City silhouettes, layered outerwear, robotic/cybernetic parts,
and color discipline (75-80% grounded dark charcoal / ceramic white / warm tan neutrals +
chrome/titanium prosthetics + ONE razor-sharp neon accent per character):
  - 6 Torsos (<= 516 tris): Long Open Cyber Trenchcoat w/ crisp white lapel trim,
    Cropped Techwear Puffer/Bomber, Heavy Tactical Exo-Armor, Mercenary Vest + Exposed
    Chrome Cyber-Arms, Oversized Streetwear Tech Hoodie, Segmented Synthetic Android Chassis
  - 3 Legs (<= 420 tris): Heavy Exo-Greaves, Baggy Techwear Cargo Shorts + Exposed Chrome
    Cybernetic Lower Legs, Tapered Techwear Cargos w/ Armored Knee Guards
  - 6 Headwear (<= 166 tris, hides_hair=True): Cyber-Cat Screen-Face Helmet, Cyber Cowboy
    Bounty Hat + Skull Mask, Quad-Optics Riot Helmet, Heavy Tactical Visor Soldier Helmet,
    Spiky Swept Cyber Hair + Dual-Filter Gas Mask, Street Tech Bucket Hat
  - 3 Back Gear (<= 134 tris): Diagonal Cyber Katana Scabbard, Twin Exo-Thruster Jetpack,
    Spinal Cyberdeck & Comms Antenna
  - 5 Held Items (hand_r <= 192, hand_l <= 152): Glowing Energy Riot Shield (hand_l),
    Glowing Cyber Greatsword, Shock Stun Baton, Two-Tone Sci-Fi Pulse Rifle, Chunky Blaster
  - 12 Named Synty Cyber City Presets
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


def _front_bevel_panel(part, body, rows, region, *, inset=0.005, ao=0.06, cap_start=True, cap_end=True):
    rings, refs = [], []
    for height, x_hi, x_lo, g_base, g_face in rows:
        b_hi = pk.torso_point(body, height, x_hi, g_base)
        f_hi = pk.torso_point(body, height, x_hi - inset, g_face)
        f_lo = pk.torso_point(body, height, x_lo + inset, g_face)
        b_lo = pk.torso_point(body, height, x_lo, g_base)
        rings.append([b_hi, f_hi, f_lo, b_lo])
        refs.append([pk.torso_point(body, height, x_hi), pk.torso_point(body, height, x_hi - inset),
                     pk.torso_point(body, height, x_lo + inset), pk.torso_point(body, height, x_lo)])
    with part.skinned(pk.SKIN_TORSO):
        return part.loft(rings, region, refs=refs, closed=False, toward=Z,
                         cap_start=cap_start, cap_end=cap_end, ao=ao)


def _torso_plate(part, body, height, facet_index, grow, width, tall, depth, region, **options):
    ring_pts = pk.torso_ring(body, height, grow)
    center, normal, _ = pk.facet(ring_pts, facet_index)
    anchor, _, _ = pk.facet(pk.torso_ring(body, height), facet_index)
    with part.skinned(pk.SKIN_TORSO), part.anchored(anchor):
        part.plate(center, normal, Y, width, tall, depth, region, **options)


def _shoulder_strap(part, body, region, *, x=0.068, half=0.013, grow=0.032, low_front=1.30, low_back=1.36):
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


# --------------------------------------------------------------------------
# 6 Synty POLYGON Sci-Fi Cyber City Torsos (each <= 516 tris)
# --------------------------------------------------------------------------

def torso_cyber_trenchcoat(part, body):
    """Synty Cyber Detective long open trenchcoat with bold crisp white/ceramic lapel trim & high collar."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist', 'legs_seat_sides', 'legs_seat_back']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('belt', 0.015, {'y': 1.158}),
        ('waist', 0.016),
        ('ribs', 0.017),
        ('chest', 0.019),
        ('shoulder', 0.017),
        ('neck_base', 0.011),
    ], 'primary', sleeves=True, band_ao=[-0.04, 0.0, 0.02, 0.04, 0.02])
    # Dramatic Synty long open split-hem trenchcoat skirt down to mid-calf/knee (y=0.680),
    # matching torso_ww2_trenchcoat's 5-ring clearance curve so Jog & Sitting clear with 0 clip!
    skirt_rings = pk.skirt_tail_rings(body, [
        {'y': 1.158, 'clearance': 0.001, 'back_x': 0.012, 'front_x': 0.048},
        {'y': 1.060, 'clearance': 0.008, 'back_x': 0.014, 'front_x': 0.064, 'front_pad': 0.026, 'back_pad': 0.024},
        {'y': 0.985, 'clearance': 0.007, 'back_x': 0.016, 'front_x': 0.066, 'front_pad': 0.026, 'back_pad': 0.032},
        {'y': 0.900, 'clearance': 0.006, 'back_x': 0.018, 'front_x': 0.068, 'front_pad': 0.018, 'back_pad': 0.028},
        {'y': 0.680, 'clearance': 0.005, 'back_x': 0.020, 'front_x': 0.070, 'front_pad': 0.008, 'back_pad': 0.010},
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
    # Flared standing Blade Runner cyber-collar!
    _torso_stack(part, body, [
        ('neck_base', 0.012, {'y': neck - 0.004}),
        ('neck_base', 0.021, {'y': neck + 0.044, 'widen': 0.010, 'back': 0.020, 'skin': SKIN_NECK}),
    ], 'primary', ao=0.06)
    # Contrasting inner vest + waist belt visible between the open coat fronts!
    _front_strip(part, body, [
        (1.160, 0.036, 0.025),
        (1.260, 0.036, 0.024),
        (1.360, 0.038, 0.025),
        (chest_y, 0.040, 0.027),
        (sh_y, 0.038, 0.025),
        (neck - 0.004, 0.026, 0.019),
    ], 'secondary', ao=-0.04)
    _torso_plate(part, body, 1.185, 2, 0.029, 0.074, 0.038, 0.008, 'metal', shrink=0.88, ao=0.10)
    # Signature Synty BOLD BRIGHT WHITE/CERAMIC COAT LAPEL EDGE TRIM flanking the open front!
    with part.mirrored():
        with part.skinned(pk.SKIN_TORSO):
            lp_rings, lp_refs = [], []
            for y, x0, x1, g in (
                (1.160, 0.038, 0.062, 0.028),
                (1.280, 0.040, 0.066, 0.028),
                (chest_y, 0.042, 0.076, 0.031),
                (sh_y, 0.038, 0.070, 0.029),
            ):
                lim = pk.station_at(body, y).w * 0.80
                lp_rings.append([pk.torso_point(body, y, min(x0, lim - 0.012), g),
                                 pk.torso_point(body, y, min(x1, lim), g)])
                lp_refs.append([pk.torso_point(body, y, min(x0, lim - 0.012)),
                                pk.torso_point(body, y, min(x1, lim))])
            part.loft(lp_rings, 'metal', refs=lp_refs, closed=False, toward=Z, ao=0.18)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.011), (1, 0.013), (2, 0.012), (3, 0.010),
            (4, 0.011), (5.5, 0.012), (5.7, 0.011), (6.0, 0.010), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'accent', 'metal', 'metal'],
            band_ao=[0.0, 0.02, 0.0, -0.04, 0.0, 0.20, 0.08, -0.22])


def torso_cyber_cropped_tech(part, body):
    """Synty Cropped Techwear Puffer/Bomber Jacket over fitted high-contrast inner crop top."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    # Bulky wide-shouldered cropped outer jacket stepping IN sharply to tight lower waist/hips!
    armhole = _torso_stack(part, body, [
        ('hips', 0.012, {'y': 1.074, 'hem': 0.009}),
        ('belt', 0.011),
        ('waist', 0.013, {'y': 1.225}),
        ('waist', 0.023, {'y': 1.245, 'widen': 0.006}),
        ('ribs', 0.022, {'widen': 0.006}),
        ('chest', 0.024, {'widen': 0.006}),
        ('shoulder', 0.021, {'widen': 0.004}),
        ('neck_base', 0.012),
        ('neck_base', 0.022, {'y': neck + 0.046, 'widen': 0.012, 'back': 0.022, 'front': 0.006, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'accent', 'secondary', 'primary', 'primary', 'primary', 'primary', 'primary'],
        band_ao=[-0.08, 0.14, -0.14, 0.04, 0.06, 0.06, 0.04, 0.08])
    # Vibrant contrasting inner crop shirt visible inside the open cropped bomber jacket!
    _front_strip(part, body, [
        (1.135, 0.036, 0.021),
        (1.245, 0.038, 0.032),
        (1.360, 0.040, 0.031),
        (chest_y, 0.042, 0.033),
        (sh_y, 0.038, 0.030),
        (neck - 0.004, 0.026, 0.020),
    ], 'accent', ao=0.20)
    # Dark zipper lapel edges framing the bright inner shirt!
    with part.mirrored():
        with part.skinned(pk.SKIN_TORSO):
            zp_rings, zp_refs = [], []
            for y, x0, x1, g in (
                (1.250, 0.040, 0.056, 0.034),
                (1.360, 0.042, 0.058, 0.033),
                (chest_y, 0.044, 0.060, 0.035),
                (sh_y, 0.040, 0.054, 0.032),
            ):
                lim = pk.station_at(body, y).w * 0.78
                zp_rings.append([pk.torso_point(body, y, min(x0, lim - 0.010), g),
                                 pk.torso_point(body, y, min(x1, lim), g)])
                zp_refs.append([pk.torso_point(body, y, min(x0, lim - 0.010)),
                                pk.torso_point(body, y, min(x1, lim))])
            part.loft(zp_rings, 'secondary', refs=zp_refs, closed=False, toward=Z, ao=-0.08)
    with part.mirrored():
        # Puffy techwear bomber sleeves with metallic shoulder panel & glowing cuff ring!
        _arm_stack(part, body, [
            (0, 0.014), (1, 0.018), (2, 0.017), (3, 0.013),
            (4, 0.016), (5.45, 0.016), (5.75, 0.011), (6.0, 0.010), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['metal', 'primary', 'primary', 'secondary', 'primary', 'accent', 'secondary', 'secondary'],
            band_ao=[0.08, 0.04, 0.02, -0.06, 0.04, 0.22, -0.06, -0.22])


def torso_cyber_heavy_exo(part, body):
    """Synty Heavy Tactical Cyber Trooper exo-armor: dark carapace, beveled chestplate & thick pauldrons."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.018, {'y': 1.072, 'hem': 0.012}),
        ('belt', 0.017),
        ('waist', 0.015),
        ('ribs', 0.019),
        ('chest', 0.023),
        ('shoulder', 0.019),
        ('neck_base', 0.012),
        ('neck_base', 0.018, {'y': neck + 0.044, 'back': 0.014, 'skin': SKIN_NECK}),
    ], 'secondary', sleeves=True,
        band_regions=['secondary', 'primary', 'secondary', 'secondary', 'secondary', 'metal', 'secondary'],
        band_ao=[-0.08, 0.04, -0.06, 0.02, 0.04, 0.08, -0.04])
    # Sculpted beveled Synty tactical ballistic chestplate + glowing central core bar!
    _front_bevel_panel(part, body, [
        (1.310, 0.052, -0.052, 0.023, 0.034),
        (chest_y, 0.062, -0.062, 0.027, 0.038),
        (sh_y, 0.046, -0.046, 0.023, 0.033),
    ], 'primary', inset=0.006, ao=0.06)
    _torso_plate(part, body, chest_y - 0.012, 2, 0.040, 0.046, 0.026, 0.006, 'accent', shrink=0.88, ao=0.26)
    _belt(part, body, 1.132, 0.018, 0.052, 'primary', bulge=0.008, ao=0.02)
    _torso_plate(part, body, 1.132, 2, 0.030, 0.056, 0.042, 0.010, 'metal', shrink=0.84, ao=0.10)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.012), (1, 0.014), (2, 0.012), (3, 0.009),
            (4, 0.013), (5.5, 0.014), (5.7, 0.011), (6.0, 0.010), (6.0, 0.000, 0.654),
        ], 'secondary', armhole=armhole,
            band_regions=['secondary', 'secondary', 'metal', 'secondary', 'metal', 'accent', 'secondary', 'secondary'],
            band_ao=[0.0, 0.0, 0.06, -0.06, 0.06, 0.24, -0.04, -0.22])
        with part.skinned(SKIN_PAULDRON_L):
            part.loft([pk.arm_ring(body, 0.80, 0.026), pk.arm_ring(body, 1.16, 0.029), pk.arm_ring(body, 1.48, 0.019)],
                      'secondary', cap_start=False, cap_end=True, band_regions=['primary', 'accent'], ao=0.08)


def torso_cyber_street_vest(part, body):
    """Synty Mercenary Heavy Tactical Vest over exposed metallic/chrome cybernetic arms & neon belt."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.017, {'y': 1.072, 'hem': 0.012}),
        ('belt', 0.018),
        ('waist', 0.017),
        ('ribs', 0.020),
        ('chest', 0.022),
        ('shoulder', 0.019),
        ('neck_base', 0.011),
        ('neck_base', 0.019, {'y': neck + 0.042, 'widen': 0.008, 'back': 0.016, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'primary', 'primary', 'primary', 'primary', 'secondary', 'secondary'],
        band_ao=[-0.08, 0.0, 0.02, 0.04, 0.04, -0.04, 0.06])
    # Center vest zipper + armored tactical chest buckles + bold high-vis utility belt!
    _front_strip(part, body, [
        (1.160, 0.014, 0.028),
        (1.280, 0.014, 0.028),
        (1.380, 0.014, 0.030),
        (chest_y, 0.014, 0.032),
        (sh_y, 0.014, 0.029),
    ], 'secondary', ao=-0.08)
    with part.mirrored():
        _torso_plate(part, body, 1.430, 1, 0.033, 0.056, 0.044, 0.010, 'secondary', shrink=0.84, ao=-0.04)
        _torso_plate(part, body, 1.430, 1, 0.042, 0.036, 0.014, 0.005, 'metal', shrink=0.88, ao=0.14)
    _belt(part, body, 1.135, 0.019, 0.046, 'accent', bulge=0.008, ao=0.14)
    _torso_plate(part, body, 1.135, 2, 0.031, 0.052, 0.038, 0.010, 'metal', shrink=0.84, ao=0.12)
    with part.mirrored():
        # Signature Synty EXPOSED CHROME / METALLIC CYBERNETIC ARMS with dark mechanical elbow joints!
        _arm_stack(part, body, [
            (0, 0.011), (1, 0.014), (2, 0.011), (3, 0.006),
            (4, 0.012), (5.5, 0.013), (5.7, 0.010), (6.0, 0.010), (6.0, 0.000, 0.654),
        ], 'metal', armhole=armhole,
            band_regions=['metal', 'metal', 'secondary', 'metal', 'metal', 'accent', 'secondary', 'secondary'],
            band_ao=[0.08, 0.06, -0.14, 0.06, 0.06, 0.22, -0.06, -0.22])


def torso_cyber_street_hoodie(part, body):
    """Synty Oversized Streetwear Tech Hoodie with folded cowl hood & bright layered under-shirt hem."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.019, {'y': 1.055, 'hem': 0.013}),
        ('belt', 0.023, {'y': 1.135, 'widen': 0.006}),
        ('waist', 0.022, {'widen': 0.006}),
        ('ribs', 0.022, {'widen': 0.005}),
        ('chest', 0.023, {'widen': 0.004}),
        ('shoulder', 0.020),
        ('neck_base', 0.015),
        ('neck_base', 0.025, {'y': neck + 0.044, 'widen': 0.014, 'back': 0.026, 'front': 0.010, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['accent', 'primary', 'primary', 'primary', 'primary', 'primary', 'secondary'],
        band_ao=[0.14, -0.06, 0.02, 0.04, 0.04, 0.02, -0.06])
    # Bold geometric street-brand chest graphic block + kangaroo pocket front!
    _torso_plate(part, body, 1.410, 2, 0.032, 0.086, 0.056, 0.007, 'secondary', shrink=0.90, ao=-0.06)
    _torso_plate(part, body, 1.410, 2, 0.038, 0.060, 0.018, 0.004, 'accent', shrink=0.90, ao=0.22)
    _torso_plate(part, body, 1.210, 2, 0.030, 0.138, 0.072, 0.011, 'primary', shrink=0.86, ao=0.04)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.014), (1, 0.018), (2, 0.017), (3, 0.014),
            (4, 0.016), (5.5, 0.016), (5.7, 0.011), (6.0, 0.010), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'secondary', 'secondary', 'secondary'],
            band_ao=[0.04, 0.04, 0.02, -0.04, 0.02, -0.08, -0.08, -0.22])


def torso_cyber_android_chassis(part, body):
    """Synty Segmented Synthetic Android chassis: beveled armor shells + recessed dark mechanical joints."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    # Unmistakable robotic pinch at dark waist/ribs joints vs proud chest shell!
    armhole = _torso_stack(part, body, [
        ('hips', 0.016, {'y': 1.074, 'hem': 0.011}),
        ('belt', 0.009),
        ('waist', 0.015),
        ('ribs', 0.009),
        ('chest', 0.021),
        ('shoulder', 0.018),
        ('neck_base', 0.008),
        ('neck_base', 0.010, {'y': neck + 0.032, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary', 'secondary', 'primary', 'secondary', 'primary', 'secondary', 'secondary'],
        band_ao=[0.02, -0.16, 0.04, -0.16, 0.08, -0.14, -0.10])
    # Sculpted robotic chest armor plate + glowing synthetic core status bar!
    _front_bevel_panel(part, body, [
        (1.335, 0.048, -0.048, 0.018, 0.029),
        (chest_y, 0.058, -0.058, 0.024, 0.035),
        (sh_y, 0.042, -0.042, 0.020, 0.030),
    ], 'primary', inset=0.006, ao=0.08)
    _torso_plate(part, body, chest_y - 0.006, 2, 0.037, 0.056, 0.022, 0.006, 'accent', shrink=0.88, ao=0.26)
    with part.mirrored():
        # Segmented robotic arms with pinched dark mechanical shoulder/elbow joints!
        _arm_stack(part, body, [
            (0, 0.008), (1, 0.014), (2, 0.013), (3, 0.006),
            (4, 0.013), (5.5, 0.013), (5.7, 0.008), (6.0, 0.009), (6.0, 0.000, 0.654),
        ], 'primary', armhole=armhole,
            band_regions=['secondary', 'primary', 'secondary', 'primary', 'primary', 'secondary', 'metal', 'metal'],
            band_ao=[-0.16, 0.08, -0.16, 0.08, 0.06, -0.14, 0.06, -0.20])


# --------------------------------------------------------------------------
# 3 Synty POLYGON Sci-Fi Cyber City Legs (each <= 420 tris)
# --------------------------------------------------------------------------

def legs_cyber_exo_greaves(part, body):
    """Synty Heavy Tactical Cyber Trooper greaves with bold knee/shin armor plates & mag-boots."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', ao=-0.06)
    with part.mirrored():
        _leg_stack(part, body, [
            (0, CLOTH), (1, 0.014), (2, 0.015), (3, 0.015), (4, 0.015),
            (5, 0.016), (6, 0.013), (7, 0.009),
        ], 'secondary',
            band_regions=['primary', 'primary', 'secondary', 'secondary', 'secondary', 'primary', 'secondary'],
            band_ao=[0.04, 0.04, -0.08, 0.0, 0.02, 0.06, -0.08])
        # Angular beveled armored knee/shin plate!
        center, normal, _ = pk.facet(pk.leg_ring(body, 2.5, 0.016), 1)
        with part.skinned(pk.SKIN_LEG_L), part.anchored(pk.facet(pk.leg_ring(body, 2.5), 1)[0]):
            part.plate(center, normal, Y, 0.072, 0.092, 0.018, 'metal', shrink=0.76, ao=0.10)
        pk.build_foot(part, body, 'primary', grow=0.012, sole=0.022, sole_region='secondary')


def legs_cyber_shorts_prosthetics(part, body):
    """Synty Baggy Techwear Cargo Shorts over sleek exposed cybernetic prosthetic lower legs & chunky sneakers."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', grow=0.012, ao=-0.06)
    with part.mirrored():
        # Wide baggy shorts ending above knee (index 1.9), stepping sharply into sleek cybernetic lower legs!
        _leg_stack(part, body, [
            (0, 0.012), (1.0, 0.020), (1.85, 0.021), (2.10, 0.006),
            (3.0, 0.008), (4.2, 0.007), (5.2, 0.009), (6.0, 0.009), (7.0, 0.008),
        ], 'secondary',
            band_regions=['secondary', 'secondary', 'secondary', 'metal', 'accent', 'metal', 'secondary', 'secondary'],
            band_ao=[0.0, 0.02, -0.18, 0.08, 0.22, 0.06, -0.04, -0.08])
        # Chunky futuristic tech-sneakers with bright accent sole!
        pk.build_foot(part, body, 'primary', grow=0.012, sole=0.022, sole_region='accent')


def legs_cyber_street_cargos(part, body):
    """Synty Tapered Matte Techwear Cargos with armored knee-cap guards & sleek street boots."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', ao=-0.06)
    with part.mirrored():
        _leg_stack(part, body, [
            (0, CLOTH), (1, 0.012), (2, 0.012), (3, 0.011), (4, 0.011),
            (5, 0.012), (6, 0.011), (7, 0.009),
        ], 'secondary',
            band_regions=['secondary', 'secondary', 'secondary', 'secondary', 'secondary', 'metal', 'secondary'],
            band_ao=[0.0, 0.0, -0.02, 0.0, 0.0, 0.08, -0.08])
        # Sleek metallic knee armor pad (like Synty Cyber-Cat Idol & Techwear Runner)!
        center, normal, _ = pk.facet(pk.leg_ring(body, 2.5, 0.013), 1)
        with part.skinned(pk.SKIN_LEG_L), part.anchored(pk.facet(pk.leg_ring(body, 2.5), 1)[0]):
            part.plate(center, normal, Y, 0.062, 0.086, 0.015, 'metal', shrink=0.78, ao=0.10)
        pk.build_foot(part, body, 'secondary', grow=0.012, sole=0.020, sole_region='primary')


# --------------------------------------------------------------------------
# 6 Synty POLYGON Sci-Fi Cyber City Headwear (each <= 166 tris, hides_hair=True)
# --------------------------------------------------------------------------

def headwear_cyber_cat_screen(part, shape=ENVELOPE):
    """Synty Iconic Cyber-Cat Screen-Face Helmet: glossy black face screen, glowing cyan cat visor & cat ears."""
    part.skin = pk.SKIN_HEAD
    grow = 0.020
    # Sleek rounded ceramic-white helmet shell wrapping the full head!
    r_chin = [V(p.x * 0.94, pk.HEAD_Y['plug'] + 0.010, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.02)
              for p in pk.head_ring(shape, pk.HEAD_Y['chin'], grow)]
    r_jaw = pk.head_ring(shape, pk.HEAD_Y['jaw'] + 0.008, grow + 0.002)
    r_brow = pk.head_ring(shape, BROW + 0.006, grow + 0.004)
    r_top = [V(p.x * 0.78, pk.HEAD_Y['crown'] + 0.012, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 0.84)
             for p in pk.head_ring(shape, pk.HEAD_Y['upper'], grow)]
    part.loft([r_chin, r_jaw, r_brow, r_top], 'primary',
              tip_end=V(0.0, pk.HEAD_Y['crown'] + 0.026, pk.HEAD_Z),
              band_regions=['primary', 'primary', 'primary', 'primary'],
              band_ao=[-0.04, 0.04, 0.08, 0.10])
    # Glossy pitch-black curved front face screen!
    eye_y = pk.HEAD_Y['cheek'] + 0.014
    front_z = pk.head_front_z(shape, eye_y, grow + 0.003)
    part.plate(V(0.0, eye_y, front_z), Z, Y, 0.148, 0.124, 0.010, 'secondary', shrink=0.86, ao=-0.24)
    # Glowing cyan cat-eyes + cute glowing cat mouth on the black face screen!
    with part.mirrored():
        part.plate(V(0.034, eye_y + 0.014, front_z + 0.010), Z, Y, 0.030, 0.020, 0.004, 'accent', shrink=0.90, ao=0.28)
    part.plate(V(0.0, eye_y - 0.022, front_z + 0.010), Z, Y, 0.036, 0.010, 0.004, 'accent', shrink=0.90, ao=0.28)
    # Iconic white cat ears with glowing cyan inner linings neatly tucked inside!
    top_y = pk.HEAD_Y['crown'] + 0.008
    with part.mirrored():
        part.prism(V(0.056, top_y, pk.HEAD_Z + 0.004), V(0.082, top_y + 0.082, pk.HEAD_Z + 0.004),
                   0.036, 0.006, 4, 'primary', up=Z, cap_start=False, ao=0.10)
        part.prism(V(0.056, top_y + 0.008, pk.HEAD_Z + 0.018), V(0.076, top_y + 0.062, pk.HEAD_Z + 0.016),
                   0.018, 0.003, 4, 'accent', up=Z, cap_start=False, ao=0.28)
        sx = pk.head_side_x(shape, 1.855, grow + 0.002)
        part.box(V(sx + 0.008, 1.855, pk.HEAD_Z - 0.004), (0.022, 0.072, 0.060), 'metal', ao=0.06)


def headwear_cyber_cowboy_mask(part, shape=ENVELOPE):
    """Synty Cyber Cowboy Bounty Hunter: wide-brimmed cyber-hat + dark metallic skull head & glowing red eyes."""
    part.skin = pk.SKIN_HEAD
    grow = 0.022
    # Full dark robotic cyber-skull head shell wrapping cleanly outside head_trimmed_beard (zero skin poke!).
    r_chin = [V(p.x * 0.96, pk.HEAD_Y['plug'] + 0.008, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.02)
              for p in pk.head_ring(shape, pk.HEAD_Y['chin'], grow)]
    r_jaw = pk.head_ring(shape, pk.HEAD_Y['jaw'] + 0.006, grow + 0.002)
    r_brow = pk.head_ring(shape, BROW + 0.006, grow + 0.002)
    part.loft([r_chin, r_jaw, r_brow], 'secondary', band_ao=[-0.12, -0.08])
    # Twin menacing glowing crimson cyber-eyes peering cleanly from under the cowboy hat brim!
    eye_y = pk.HEAD_Y['cheek'] + 0.015
    front_e = pk.head_front_z(shape, eye_y, grow + 0.002)
    with part.mirrored():
        part.plate(V(0.036, eye_y, front_e + 0.003), Z, Y, 0.034, 0.018, 0.006, 'accent', shrink=0.82, ao=0.28)
    # Metallic skull respirator mandible on front jaw!
    front_j = pk.head_front_z(shape, pk.HEAD_Y['jaw'], grow + 0.004)
    part.plate(V(0.0, pk.HEAD_Y['jaw'], front_j + 0.002), Z, Y, 0.056, 0.044, 0.010, 'metal', shrink=0.76, ao=0.08)
    # Iconic wide-brimmed futuristic cyber-cowboy hat (sleek low pinched crown + wide two-sided curled brim!).
    low = BROW + 0.006
    c0 = pk.head_ring(shape, low, 0.024)
    c1 = pk.head_ring(shape, low + 0.022, 0.025)
    c2 = [V(p.x * 0.72, pk.HEAD_Y['crown'] + 0.022, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 0.90)
          for p in pk.head_ring(shape, pk.HEAD_Y['upper'], 0.020)]
    part.loft([c0, c1, c2], 'primary', cap_end=True,
              band_regions=['accent', 'primary'], band_ao=[0.24, 0.04])
    # Wide two-sided cowboy brim: dipped at front & back, boldly flared and upturned on sides!
    brim_in = pk.head_ring(shape, low + 0.002, 0.022)
    brim_out = []
    for i, p in enumerate(brim_in):
        dy = -0.018 if i in (1, 2) else (-0.008 if i in (5, 6) else 0.022)
        sx = 1.72 if i in (0, 3, 4, 7) else 1.40
        sz = 1.56 if i in (1, 2, 5, 6) else 1.44
        brim_out.append(V(p.x * sx, low + dy, pk.HEAD_Z + (p.z - pk.HEAD_Z) * sz))
    part.loft([brim_in, brim_out], 'primary', two_sided=True, thickness=0.006, ao=0.02, inner_ao=-0.12)


def headwear_cyber_quad_helm(part, shape=ENVELOPE):
    """Synty Quad-Optics Riot Trooper Helmet: dark assault shell + armored brow/chin + 4 glowing optical lenses!"""
    part.skin = pk.SKIN_HEAD
    grow = 0.022
    # Sculpted armored riot helmet: colored jaw bumper + dark recessed quad-optic face + colored top brow visor!
    r_chin = [V(p.x * 0.90, pk.HEAD_Y['plug'] + 0.010, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.02)
              for p in pk.head_ring(shape, pk.HEAD_Y['chin'], grow)]
    r_jaw = pk.head_ring(shape, pk.HEAD_Y['jaw'] + 0.006, grow + 0.002)
    r_brow = pk.head_ring(shape, BROW + 0.010, grow + 0.006)
    r_top = [V(p.x * 0.78, pk.HEAD_Y['crown'] + 0.012, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 0.84)
             for p in pk.head_ring(shape, pk.HEAD_Y['upper'], grow)]
    part.loft([r_chin, r_jaw, r_brow, r_top], 'secondary',
              tip_end=V(0.0, pk.HEAD_Y['crown'] + 0.026, pk.HEAD_Z),
              band_regions=['primary', 'secondary', 'secondary', 'primary'],
              band_ao=[-0.04, -0.18, -0.02, 0.08])
    # Armored primary brow visor crest + dark quad-optic faceplate + 4 DISTINCT GLOWING OPTICAL LENSES!
    eye_y = pk.HEAD_Y['cheek'] + 0.022
    front_v = pk.head_front_z(shape, eye_y, grow + 0.003)
    part.plate(V(0.0, BROW + 0.014, front_v + 0.004), Z, Y, 0.140, 0.024, 0.014, 'primary', shrink=0.88, ao=0.10)
    part.plate(V(0.0, eye_y, front_v), Z, Y, 0.144, 0.056, 0.012, 'secondary', shrink=0.88, ao=-0.22)
    with part.mirrored():
        part.prism(V(0.046, eye_y + 0.002, front_v + 0.008), V(0.046, eye_y + 0.002, front_v + 0.024),
                   0.018, 0.016, 4, 'accent', up=Y, cap_start=False, cap_end=True, ao=0.28)
        part.prism(V(0.016, eye_y + 0.002, front_v + 0.008), V(0.016, eye_y + 0.002, front_v + 0.022),
                   0.013, 0.011, 4, 'accent', up=Y, cap_start=False, cap_end=True, ao=0.28)
        sx = pk.head_side_x(shape, 1.860, grow + 0.002)
        part.box(V(sx + 0.008, 1.860, pk.HEAD_Z - 0.004), (0.020, 0.056, 0.050), 'metal', ao=0.08)


def headwear_cyber_soldier_helm(part, shape=ENVELOPE):
    """Synty Heavy Tactical Cyber Trooper / Android Helmet: armored jaw + overhanging brow + glowing angular visor."""
    part.skin = pk.SKIN_HEAD
    grow = 0.022
    r_chin = [V(p.x * 0.88, pk.HEAD_Y['plug'] + 0.010, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.04 + 0.008)
              for p in pk.head_ring(shape, pk.HEAD_Y['chin'], grow)]
    r_jaw = [V(p.x * 0.98, pk.HEAD_Y['jaw'] + 0.006, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.08 + 0.008)
             for p in pk.head_ring(shape, pk.HEAD_Y['jaw'], grow)]
    r_eye = [V(p.x * 0.94, pk.HEAD_Y['cheek'] + 0.024, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 0.96)
             for p in pk.head_ring(shape, BROW - 0.018, grow)]
    r_brow = [V(p.x * 1.04, BROW + 0.006, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.08 + (0.018 if i in (1, 2) else 0.0))
              for i, p in enumerate(pk.head_ring(shape, BROW, grow))]
    r_top = [V(p.x * 0.72, pk.HEAD_Y['crown'] + 0.008, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 0.82 - 0.012)
             for p in pk.head_ring(shape, pk.HEAD_Y['upper'], grow)]
    # Both lower jaw armor AND brow/dome are colored primary armor; ONLY the recessed eye-slit band is dark secondary!
    part.loft([r_chin, r_jaw, r_eye, r_brow, r_top], 'primary',
              tip_end=V(0.0, pk.HEAD_Y['crown'] + 0.024, pk.HEAD_Z - 0.016),
              band_regions=['primary', 'secondary', 'primary', 'primary', 'primary'],
              band_ao=[-0.04, -0.20, 0.06, 0.08, 0.10])
    # Razor-sharp glowing angular visor tucked under the overhanging brow!
    eye_y = pk.HEAD_Y['cheek'] + 0.024
    front_v = pk.head_front_z(shape, eye_y, grow)
    part.plate(V(0.0, eye_y, front_v + 0.004), Z, Y, 0.132, 0.028, 0.010, 'accent', shrink=0.86, ao=0.28)
    # Sculpted dark chin respirator grill + metallic side ear comms!
    front_c = pk.head_front_z(shape, pk.HEAD_Y['jaw'] - 0.004, grow + 0.008)
    part.plate(V(0.0, pk.HEAD_Y['jaw'] - 0.004, front_c + 0.004), Z, Y, 0.056, 0.044, 0.012, 'secondary', shrink=0.76, ao=-0.06)
    with part.mirrored():
        sx = pk.head_side_x(shape, 1.860, grow)
        part.box(V(sx + 0.009, 1.860, pk.HEAD_Z - 0.006), (0.020, 0.060, 0.050), 'metal', ao=0.06)


def headwear_cyber_breather_hair(part, shape=ENVELOPE):
    """Synty Street Punk messy swept anime/cyberpunk hair + chunky dual-filter glowing gas mask."""
    part.skin = pk.SKIN_HEAD
    # Full messy swept cyberpunk hair with angular forward forehead bangs (NO upright bunny ears!).
    pk.head_shell(part, 'hair', 0.018, front=BROW + 0.004, temple=BROW - 0.032, side=BROW - 0.054,
                  back=BROW - 0.128, top_lift=0.018, flare=0.014, shape=shape)
    front_h = pk.head_front_z(shape, BROW + 0.022, 0.020)
    # 3 layered forward-sweeping jagged anime bangs across forehead & temples (Synty chars_2 #2!).
    part.prism(V(-0.022, BROW + 0.050, front_h - 0.010), V(0.036, BROW - 0.004, front_h + 0.030),
               0.028, 0.005, 4, 'hair', up=Y, cap_start=False, ao=0.10)
    part.prism(V(0.036, BROW + 0.048, front_h - 0.014), V(0.074, BROW - 0.012, front_h + 0.016),
               0.024, 0.005, 4, 'hair', up=Y, cap_start=False, ao=0.08)
    part.prism(V(-0.046, BROW + 0.046, front_h - 0.014), V(-0.078, BROW - 0.010, front_h + 0.014),
               0.024, 0.005, 4, 'hair', up=Y, cap_start=False, ao=0.08)
    # Chunky matte dark lower-face respirator wrapping chin-to-nose!
    y_bot, y_mid, y_top = pk.HEAD_Y['chin'] + 0.008, pk.HEAD_Y['jaw'] + 0.014, pk.HEAD_Y['cheek'] + 0.004
    m_rings = []
    for y_val, g_val in ((y_bot, 0.015), (y_mid, 0.025), (y_top, 0.016)):
        r = pk.head_ring(shape, y_val, g_val)
        m_rings.append([r[0], r[1], r[2], r[3]])
    part.loft(m_rings, 'secondary', closed=False, toward=Z, ao=-0.08)
    # Prominent angled dual gas-mask filter canisters on cheeks with glowing cyan rings!
    front_m = pk.head_front_z(shape, y_mid, 0.022)
    with part.mirrored():
        part.prism(V(0.036, y_mid - 0.004, front_m - 0.004), V(0.062, y_mid - 0.008, front_m + 0.028),
                   0.026, 0.024, 4, 'secondary', up=Y, cap_start=False, cap_end=True, ao=-0.04)
        part.prism(V(0.061, y_mid - 0.008, front_m + 0.027), V(0.067, y_mid - 0.009, front_m + 0.034),
                   0.018, 0.016, 4, 'accent', up=Y, cap_start=False, cap_end=True, ao=0.28)


def headwear_cyber_bucket_visor(part, shape=ENVELOPE):
    """Synty Streetwear Tech Bucket Hat with bold glowing neon band & downward-sloped brim."""
    part.skin = pk.SKIN_HEAD
    low = BROW + 0.004
    base = pk.head_ring(shape, low, 0.016)
    band = pk.head_ring(shape, low + 0.026, 0.018)
    crown = [V(p.x * 0.90, pk.HEAD_Y['crown'] + 0.024, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 0.92)
             for p in pk.head_ring(shape, pk.HEAD_Y['upper'], 0.015)]
    part.loft([base, band, crown], 'secondary', cap_end=True,
              band_regions=['accent', 'secondary'], band_ao=[0.22, -0.02])
    # Classic sloped streetwear bucket-hat brim angling cleanly downward all around!
    brim_in = pk.head_ring(shape, low + 0.002, 0.015)
    brim_out = [V(p.x * 1.38, low - 0.026, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.38) for p in brim_in]
    part.loft([brim_in, brim_out], 'secondary', ao=-0.06)
    _hat_hair(part, shape, back=-0.112, grow=0.011)


# --------------------------------------------------------------------------
# 3 Synty POLYGON Sci-Fi Cyber City Back Gear (each <= 134 tris)
# --------------------------------------------------------------------------

def back_cyber_katana_sheath(part, body):
    """Synty Diagonal Cyber Katana Scabbard strapped across the back with glowing hilt over right shoulder."""
    back = pk.torso_surface_z(body, 1.40, 0.0, 0.016, 'back')
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.40, 0.0, 0.0, 'back')):
        # Sleek diagonal armored scabbard from lower-left hip up to right shoulder!
        p_bot = V(-0.155, 1.135, back - 0.044)
        p_top = V(0.115, 1.565, back - 0.046)
        p_hilt = V(0.200, 1.700, back - 0.048)
        part.prism(p_bot, p_top, 0.022, 0.024, 4, 'secondary', up=Z, cap_start=True, cap_end=True, ao=-0.06)
        # Glowing neon rail accent along sheath + metallic tsuba guard + wrapped katana hilt!
        part.prism(p_bot + V(0, 0, -0.020), p_top + V(0, 0, -0.020), 0.007, 0.007, 4, 'accent', up=Z, ao=0.26)
        part.prism(p_top - V(0.006, 0.010, 0), p_top + V(0.010, 0.016, 0), 0.036, 0.036, 4, 'metal', up=Z, ao=0.10)
        part.prism(p_top + V(0.010, 0.016, 0), p_hilt, 0.016, 0.015, 4, 'metal', up=Z, cap_end=True, ao=0.08)
    with part.mirrored():
        _shoulder_strap(part, body, 'secondary', low_front=1.28)


def back_cyber_jet_thruster(part, body):
    """Compact dark charcoal & titanium twin exo-thrusters with glowing exhaust cones."""
    back = pk.torso_surface_z(body, 1.40, 0.0, 0.015, 'back')
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.40, 0.0, 0.0, 'back')):
        part.box(V(0, 1.425, back - 0.046), (0.210, 0.255, 0.078), 'secondary', ao=-0.06)
        part.plate(V(0, 1.430, back - 0.086), -Z, Y, 0.098, 0.118, 0.010, 'accent', shrink=0.88, ao=0.24)
        for side in (-1, 1):
            part.tube([
                V(side * 0.112, 1.540, back - 0.058),
                V(side * 0.124, 1.300, back - 0.082),
            ], [0.038, 0.048], 6, 'metal', up=Z, cap_start=True, cap_end=True, ao=0.08)
            part.prism(V(side * 0.124, 1.300, back - 0.082), V(side * 0.128, 1.252, back - 0.089),
                       0.036, 0.024, 6, 'accent', up=Z, cap_start=False, cap_end=True, ao=0.26)
    with part.mirrored():
        _shoulder_strap(part, body, 'secondary', low_front=1.28)


def back_cyber_data_rig(part, body):
    """Sleek spinal cyberdeck relay pack with glowing status bar & comms whip antenna."""
    back = pk.torso_surface_z(body, 1.40, 0.0, 0.015, 'back')
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.40, 0.0, 0.0, 'back')):
        part.box(V(0, 1.390, back - 0.052), (0.175, 0.340, 0.088), 'secondary', taper=(0.86, 0.92), ao=-0.06)
        part.plate(V(0, 1.395, back - 0.097), -Z, Y, 0.054, 0.240, 0.008, 'accent', shrink=0.88, ao=0.26)
        part.tube([V(0.066, 1.555, back - 0.052), V(0.074, 1.770, back - 0.064)],
                  [0.007, 0.003], 4, 'metal', up=Z, cap_end=True, ao=0.10)
    with part.mirrored():
        _shoulder_strap(part, body, 'secondary', low_front=1.28)


# --------------------------------------------------------------------------
# 5 Synty POLYGON Sci-Fi Cyber City Held Items (hand_r <= 192, hand_l <= 152)
# --------------------------------------------------------------------------

def held_cyber_riot_shield(part):
    """Synty Glowing Energy Riot Shield (hand_l arm-mounted): dark armored emitter frame + huge glowing barrier."""
    offset, centre = 0.140, 0.045
    # Rectangular beveled glowing cyber energy barrier panel (like Synty 'CEASE' Energy Riot Shield!).
    outline = [(-0.20, 0.34), (0.20, 0.34), (0.23, 0.28), (0.23, -0.28),
               (0.20, -0.34), (-0.20, -0.34), (-0.23, -0.28), (-0.23, 0.28)]
    part.slab([V(offset, y, centre + z) for z, y in outline], 0.018, 'accent', normal=X, shrink=0.96, back=True, ao=0.26)
    # Heavy matte dark steel top & bottom emitter rails + central armored core emitter bar!
    part.box(V(offset + 0.010, 0.315, centre), (0.036, 0.064, 0.430), 'secondary', ao=-0.06)
    part.box(V(offset + 0.010, -0.315, centre), (0.036, 0.064, 0.430), 'secondary', ao=-0.06)
    part.box(V(offset + 0.016, 0.0, centre), (0.034, 0.145, 0.165), 'metal', ao=0.10)
    part.plate(V(offset + 0.034, 0.0, centre), X, Y, 0.095, 0.088, 0.008, 'secondary', shrink=0.88, ao=-0.10)
    # Arm-mount grip bar + twin struts (exact proven held_heater_shield contract!).
    part.tube([V(0, -0.068, 0), V(0, 0.068, 0)], [0.015, 0.015], 4, 'secondary', up=Z)
    for height in (0.068, -0.068):
        part.tube([V(0.0, height, 0.0), V(offset + 0.004, height * 1.04, 0.010)], [0.012, 0.010], 4, 'secondary',
                  up=Z, ao=-0.1)


def held_cyber_energy_sword(part):
    """Synty Iconic Glowing Cyber Greatsword (hand_r): broad dark-metal core + razor glowing neon edge!"""
    part.tube([V(0, -0.105, 0), V(0, 0.0, 0), V(0, 0.105, 0)], [0.018, 0.020, 0.018], 6, 'secondary',
              up=Z, cap_start=True, cap_end=True)
    part.box(V(0, -0.115, 0), (0.034, 0.032, 0.034), 'metal', ao=0.08)
    # Bold winged angular sci-fi crossguard + glowing center core gem!
    part.box(V(0, 0.120, 0.0), (0.036, 0.032, 0.195), 'metal', taper=(0.86, 0.72), ao=0.10)
    part.plate(V(0, 0.120, 0.0), X, Y, 0.044, 0.044, 0.022, 'accent', shrink=0.72, ao=0.28)
    # Broad glowing neon outer energy blade shell!
    part.loft([
        [V(-0.007, 0.136, -0.048), V(0.007, 0.136, -0.048), V(0.007, 0.136, 0.048), V(-0.007, 0.136, 0.048)],
        [V(-0.006, 0.800, -0.056), V(0.006, 0.800, -0.056), V(0.006, 0.800, 0.056), V(-0.006, 0.800, 0.056)],
    ], 'accent', tip_end=V(0.0, 0.990, 0.0), ao=0.28)
    # Solid dark-steel central spine core inset along the blade (signature Synty contrast!)
    part.loft([
        [V(-0.010, 0.140, -0.026), V(0.010, 0.140, -0.026), V(0.010, 0.140, 0.026), V(-0.010, 0.140, 0.026)],
        [V(-0.008, 0.740, -0.028), V(0.008, 0.740, -0.028), V(0.008, 0.740, 0.028), V(-0.008, 0.740, 0.028)],
    ], 'secondary', tip_end=V(0.0, 0.870, 0.0), ao=-0.06)


def held_cyber_stun_baton(part):
    """Synty Riot Trooper Shock Stun Baton (hand_r): armored shaft + bright glowing shock emitter tip!"""
    part.tube([V(0, -0.100, 0), V(0, 0.0, 0), V(0, 0.110, 0)], [0.018, 0.020, 0.019], 6, 'secondary',
              up=Z, cap_start=True, cap_end=True, ao=-0.06)
    part.box(V(0, 0.120, 0.0), (0.046, 0.026, 0.052), 'metal', ao=0.08)
    part.tube([V(0, 0.130, 0), V(0, 0.310, 0)], [0.021, 0.023], 6, 'secondary', up=Z, cap_end=True, ao=-0.04)
    # High-voltage glowing emitter rod + twin metallic arc prongs!
    part.tube([V(0, 0.310, 0), V(0, 0.650, 0)], [0.022, 0.020], 6, 'accent', up=Z, cap_end=True, ao=0.28)
    for sz in (-0.018, 0.018):
        part.box(V(0, 0.680, sz), (0.010, 0.062, 0.010), 'metal', ao=0.12)


def held_cyber_plasma_rifle(part):
    """Synty Chunky Hi-Contrast Sci-Fi Pulse Rifle with angled shroud & glowing energy core (hand_r, Ranged_2H)."""
    xform = Matrix.Translation(V(-0.017, 0.022, 0.024)) @ Matrix.Rotation(math.radians(-13), 4, 'Y')
    with part.placed(xform):
        grip = Matrix.Rotation(math.radians(-14), 4, 'X')
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ grip):
            part.box(V(0, 0, 0), (0.022, 0.094, 0.044), 'secondary', taper=0.90)
        # Chunky two-tone Synty upper shroud (metal ceramic) + dark lower frame + glowing energy core!
        part.box(V(0, 0.072, 0.295), (0.044, 0.054, 0.480), 'metal', ao=0.10)
        part.box(V(0, 0.036, 0.255), (0.036, 0.036, 0.360), 'secondary', ao=-0.08)
        part.box(V(0, 0.062, 0.595), (0.038, 0.058, 0.180), 'primary', ao=0.06)
        part.box(V(0, 0.064, 0.715), (0.024, 0.032, 0.075), 'secondary', ao=-0.06)
        # Chunky elevated sci-fi holo-optic + glowing side plasma cell bars!
        part.box(V(0, 0.120, 0.240), (0.034, 0.042, 0.140), 'secondary', ao=-0.04)
        part.plate(V(0, 0.120, 0.312), Z, Y, 0.024, 0.026, 0.005, 'accent', ao=0.28)
        for side in (-1, 1):
            part.plate(V(side * 0.023, 0.070, 0.355), X * side, Y, 0.360, 0.024, 0.006, 'accent', ao=0.28)
        # Compact Ranged_2H_Reload-safe magazine!
        part.box(V(0, 0.016, 0.165), (0.024, 0.048, 0.054), 'secondary', ao=-0.08)


def held_cyber_energy_pistol(part):
    """Synty Chunky Dual-Tone Cyber Blaster Pistol with bold upper shroud & glowing side vents (hand_r)."""
    xform = Matrix.Translation(V(-0.014, 0.016, 0.022)) @ Matrix.Rotation(math.radians(-12), 4, 'Y')
    with part.placed(xform):
        grip = Matrix.Rotation(math.radians(-14), 4, 'X')
        with part.placed(Matrix.Translation(V(0, -0.014, 0.0)) @ grip):
            part.box(V(0, 0, 0), (0.022, 0.092, 0.040), 'secondary', taper=0.90)
        part.box(V(0, 0.064, 0.100), (0.036, 0.042, 0.250), 'primary', ao=0.08)
        part.box(V(0, 0.036, 0.115), (0.028, 0.028, 0.190), 'secondary', ao=-0.08)
        part.box(V(0, 0.054, 0.235), (0.026, 0.036, 0.055), 'metal', ao=0.10)
        for side in (-1, 1):
            part.plate(V(side * 0.019, 0.062, 0.125), X * side, Y, 0.165, 0.018, 0.005, 'accent', ao=0.28)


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
    """Build 12 named presets benchmarked directly against Synty POLYGON Sci-Fi Cyber City."""
    return [
        # ---- Row 1: Trenchcoat Detective, Quad-Optic Riot Trooper, Lime Heavy Soldier, Crimson Cyber-Knight ----
        preset_fn('cyberpunk', 'cyber_corp_exec', 'Cyber Detective', 'Pistol_Idle_Loop',
                  {'skin': '#ecc4a8', 'hair': '#222026', 'primary': '#1d212c', 'secondary': '#323848',
                   'accent': '#38f5e8', 'metal': '#eaf0f8', 'eye': '#38f5e8'},
                  body='body_athletic', head='head_angular', hair='hair_swept',
                  torso='torso_cyber_trenchcoat', legs='legs_cyber_street_cargos',
                  headwear='headwear_cyber_visor', back='back_cyber_katana_sheath',
                  right='held_cyber_energy_pistol',
                  height=1.04, legRatio=0.95, shoulderWidth=1.10, torsoBulk=1.04, waistScale=0.95, limbThickness=1.02,
                  faceJaw=0.25, faceNose=0.20, faceBrow=-0.35, faceSmile=-0.15),
        preset_fn('cyberpunk', 'cyber_heavy_trooper', 'Riot Quad-Trooper', 'Idle_Shield_Loop',
                  {'skin': '#bc8358', 'hair': '#22242a', 'primary': '#e86f24', 'secondary': '#242832',
                   'accent': '#ff3a38', 'metal': '#78869a', 'eye': '#ff3a38'},
                  body='body_athletic', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_cyber_heavy_exo', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_quad_helm', right='held_cyber_stun_baton', left='held_cyber_riot_shield',
                  height=1.04, legRatio=0.95, shoulderWidth=1.10, torsoBulk=1.06, limbThickness=1.04,
                  faceJaw=0.55, faceBrow=-0.45),
        preset_fn('cyberpunk', 'cyber_corp_sec', 'Heavy Lime Soldier', 'Ranged_2H_Aiming',
                  {'skin': '#d8a67e', 'hair': '#2e2a26', 'primary': '#384638', 'secondary': '#20242c',
                   'accent': '#68f238', 'metal': '#728090', 'eye': '#68f238'},
                  body='body_athletic', head='head_hero', hair='hair_short_part',
                  torso='torso_cyber_heavy_exo', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_soldier_helm', back='back_cyber_jet_thruster',
                  right='held_cyber_plasma_rifle',
                  height=1.04, legRatio=0.96, shoulderWidth=1.02, torsoBulk=1.02, limbThickness=1.00,
                  faceJaw=0.40, faceBrow=-0.35),
        preset_fn('cyberpunk', 'cyber_street_samurai', 'Crimson Cyber-Knight', 'Idle_Shield_Loop',
                  {'skin': '#e4b894', 'hair': '#1e2028', 'primary': '#c22e36', 'secondary': '#222530',
                   'accent': '#38f2ff', 'metal': '#dce4ee', 'eye': '#38f2ff'},
                  body='body_athletic', head='head_angular', hair='hair_swept',
                  torso='torso_cyber_heavy_exo', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_soldier_helm', right='held_cyber_energy_sword',
                  height=1.03, legRatio=0.95, shoulderWidth=1.10, torsoBulk=1.04, limbThickness=1.04,
                  faceJaw=0.35, faceBrow=-0.50, faceSmile=-0.30),
        # ---- Row 2: Cyber Cowboy Merc, Teal Techwear Merc, Breather Street Punk, Street Hoodie Runner ----
        preset_fn('cyberpunk', 'cyber_bounty_hunter', 'Cyber Cowboy Merc', 'Pistol_Idle_Loop',
                  {'skin': '#945d3b', 'hair': '#25242a', 'primary': '#2d3240', 'secondary': '#1c202a',
                   'accent': '#ff3842', 'metal': '#92a0b6', 'eye': '#ff3842'},
                  body='body_heavy', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_cyber_street_vest', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_cowboy_mask', right='held_cyber_energy_pistol',
                  height=1.05, legRatio=0.94, shoulderWidth=1.12, torsoBulk=1.08, limbThickness=1.06,
                  faceJaw=0.60, faceBrow=-0.45, faceSmile=-0.25),
        preset_fn('cyberpunk', 'cyber_bio_mechanic', 'Techwear Mercenary', 'Pistol_Idle_Loop',
                  {'skin': '#f0cab0', 'hair': '#1e2028', 'primary': '#2e8f80', 'secondary': '#1e222c',
                   'accent': '#f2f6fa', 'metal': '#dce4ee', 'eye': '#38f2e0'},
                  body='body_slim', head='head_cheerful', hair='hair_ponytail',
                  torso='torso_cyber_cropped_tech', legs='legs_cyber_shorts_prosthetics',
                  back='back_cyber_katana_sheath', right='held_cyber_energy_pistol',
                  height=0.96, legRatio=0.97, shoulderWidth=1.04, torsoBulk=0.98, waistScale=0.92, limbThickness=0.98,
                  faceJaw=-0.25, faceBrow=-0.20, faceSmile=0.15),
        preset_fn('cyberpunk', 'cyber_ripperdoc', 'Breather Street Punk', 'Pistol_Idle_Loop',
                  {'skin': '#e4b898', 'hair': '#e6ecf4', 'primary': '#242834', 'secondary': '#1b1f28',
                   'accent': '#3cf2ff', 'metal': '#dce4f0', 'eye': '#3cf2ff'},
                  body='body_athletic', head='head_angular', hair='hair_short_part',
                  torso='torso_cyber_street_vest', legs='legs_cyber_street_cargos',
                  headwear='headwear_cyber_breather_hair', right='held_cyber_energy_pistol',
                  height=1.00, legRatio=0.95, shoulderWidth=1.08, torsoBulk=1.02, limbThickness=1.02,
                  faceJaw=-0.10, faceBrow=-0.35, faceSmile=0.10),
        preset_fn('cyberpunk', 'cyber_drone_rigger', 'Hoodie Tech Runner', 'Walk_Loop',
                  {'skin': '#bc8358', 'hair': '#242028', 'primary': '#b89a80', 'secondary': '#222630',
                   'accent': '#ff9c28', 'metal': '#8e9ab0', 'eye': '#ff9c28'},
                  body='body_slim', head='head_hero', hair='hair_short_part',
                  torso='torso_cyber_street_hoodie', legs='legs_cyber_shorts_prosthetics',
                  headwear='headwear_cyber_bucket_visor', back='back_cyber_data_rig',
                  height=0.97, legRatio=0.96, shoulderWidth=1.06, torsoBulk=1.00, limbThickness=1.00,
                  faceJaw=-0.15, faceBrow=0.15, faceSmile=0.35),
        # ---- Row 3: Wasteland Heavy Merc, Cyber-Cat Screen Idol, Golden Synth Android, Mint Helper Bot ----
        preset_fn('cyberpunk', 'cyber_nomad', 'Wasteland Heavy Merc', 'Ranged_2H_Aiming',
                  {'skin': '#d8a67e', 'hair': '#4a3222', 'primary': '#4c5a44', 'secondary': '#242830',
                   'accent': '#ffb830', 'metal': '#9ca8ba', 'eye': '#ffb830'},
                  body='body_athletic', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_cyber_street_vest', legs='legs_cyber_street_cargos',
                  headwear='headwear_cyber_visor', back='back_cyber_data_rig',
                  right='held_cyber_plasma_rifle',
                  height=1.02, legRatio=0.96, shoulderWidth=1.00, torsoBulk=1.00, limbThickness=1.00,
                  faceJaw=0.45, faceNose=0.30, faceBrow=-0.30),
        preset_fn('cyberpunk', 'cyber_synth_idol', 'Cyber-Cat Android', 'Dance_Loop',
                  {'skin': '#f2d0ba', 'hair': '#dce4f0', 'primary': '#e4eaf2', 'secondary': '#1a1e28',
                   'accent': '#38f5ff', 'metal': '#b8c6d8', 'eye': '#38f5ff'},
                  body='body_slim', head='head_cheerful', hair='hair_bob',
                  torso='torso_cyber_cropped_tech', legs='legs_cyber_street_cargos',
                  headwear='headwear_cyber_cat_screen',
                  height=0.95, legRatio=0.97, shoulderWidth=1.02, torsoBulk=0.96, waistScale=0.92, limbThickness=0.98,
                  faceJaw=-0.35, faceNose=-0.25, faceBrow=0.30, faceSmile=0.75),
        preset_fn('cyberpunk', 'cyber_neon_hacker', 'Synth Android Unit', 'Idle_Loop',
                  {'skin': '#e4b894', 'hair': '#22242a', 'primary': '#e6a622', 'secondary': '#222630',
                   'accent': '#38f5ff', 'metal': '#b8c2d0', 'eye': '#38f5ff'},
                  body='body_slim', head='head_angular', hair='hair_short_part',
                  torso='torso_cyber_android_chassis', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_soldier_helm', left='held_holo_deck',
                  height=0.98, legRatio=0.96, shoulderWidth=1.04, torsoBulk=0.98, waistScale=0.94, limbThickness=0.98,
                  faceJaw=-0.20, faceBrow=0.0, faceSmile=0.0),
        preset_fn('cyberpunk', 'cyber_street_vendor', 'Weathered Helper Bot', 'Idle_Loop',
                  {'skin': '#bc8358', 'hair': '#22242a', 'primary': '#669e8a', 'secondary': '#242b32',
                   'accent': '#48f5e8', 'metal': '#92a6a2', 'eye': '#48f5e8'},
                  body='body_athletic', head='head_stern', hair='hair_short_part',
                  torso='torso_cyber_android_chassis', legs='legs_cyber_shorts_prosthetics',
                  headwear='headwear_cyber_quad_helm', back='back_cyber_data_rig',
                  height=1.00, legRatio=0.95, shoulderWidth=1.06, torsoBulk=1.02, limbThickness=1.02,
                  faceJaw=0.20, faceBrow=0.0, faceSmile=0.0),
    ]
