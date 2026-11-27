"""WW2 character expansion pack: Allied, Airborne, Specialist, Winter, Opposing, and Home Front
modular torsos, legs, headwear, back gear, held weapons/props, and 12 named character presets.

Benchmarked against Synty POLYGON War Pack while obeying every RUN Chisel UAL1 joint,
clearance, and effective cross-pack triangle ceiling:
  torso <= 516 | legs <= 420 | headwear <= 166 (hides_hair=True) | back <= 134 | held <= 400.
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


def _torso_plate(part, body, height, index, grow, width, tall, depth, region, **options):
    center, normal, _ = pk.facet(pk.torso_ring(body, height, grow), index)
    with part.skinned(pk.SKIN_TORSO), part.anchored(pk.facet(pk.torso_ring(body, height), index)[0]):
        return part.plate(center, normal, Y, width, tall, depth, region, **options)


def _hat_hair(part, shape=ENVELOPE, *, temple=-0.024, side=-0.044, back=-0.132):
    pk.head_shell(part, 'hair', 0.011, front=BROW + 0.028, temple=BROW + temple, side=BROW + side, back=BROW + back,
                  top_lift=0.0, ao=-0.04, shape=shape)


def _epaulette(part, body, region, grow=0.018):
    sh = body.torso['shoulder']
    nb = body.torso['neck_base']
    p_sh = V(sh.w + grow * 0.85, sh.y, sh.zc)
    p_nb = V(nb.w + grow * 0.65, nb.y, nb.zc)
    slope = p_sh - p_nb
    slope.z = 0.0
    length = slope.length
    tangent = slope / max(length, 1e-4)
    normal = V(-tangent.y, tangent.x, 0.0)
    anchor = p_nb.lerp(p_sh, 0.54)
    center = anchor + normal * 0.004
    strap_len = min(0.056, length * 0.72)
    with part.skinned(pk.SKIN_TORSO), part.anchored(anchor):
        part.plate(center, normal, Z, strap_len, 0.036, 0.008, region, shrink=0.8)


def _split_front_flaps(part, body, *, y_top=1.148, y_mid=1.045, y_bot=0.935, x_in=0.016, x_out=0.098,
                       region='primary', hem_region='primary', inner_region='secondary'):
    """Split left/right hanging front overcoat flaps with skirt_skin so every leg clip clears."""
    t_skins = [pk.skirt_skin(1.0), pk.skirt_skin(0.18), pk.skirt_skin(0.0)]
    z_top = pk.torso_point(body, y_top, 0.04, 0.038).z
    z_mid = pk.torso_point(body, y_mid, 0.04, 0.072).z
    leg_bot = pk.leg_section_at_y(body, y_bot)
    z_bot = max(z_mid + 0.008, leg_bot[4] + leg_bot[2] + 0.068)
    rings = [
        [V(x_out, y_top, z_top - 0.004), V(x_in, y_top, z_top + 0.005)],
        [V(x_out + 0.012, y_mid, z_mid - 0.002), V(x_in + 0.002, y_mid, z_mid + 0.008)],
        [V(x_out + 0.020, y_bot, z_bot - 0.002), V(x_in + 0.004, y_bot, z_bot + 0.010)],
    ]
    with part.mirrored():
        part.loft(rings, region, closed=False, toward=Z, ring_skins=t_skins,
                  band_regions=[region, hem_region], band_ao=[0.02, 0.04],
                  two_sided=True, thickness=0.004, inner_region=inner_region, inner_ao=-0.20)


# --------------------------------------------------------------------------
# 6 New Modular WW2 Torsos (all <= 516 tris)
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
        with part.skinned(pk.SKIN_THUMB_L):
            path = [V(0.706, pk.WRIST.y + 0.002, pk.WRIST.z + 0.034), V(0.804, 1.476, 0.152)]
            part.tube(path, [0.015 + grow, 0.009 + grow], 4, region, up=Y, cap_end=True, phase=math.pi / 4)


def torso_ww2_bomber_jacket(part, body):
    """Fighter Pilot shearling leather bomber jacket with jaw-high wool fleece collar, zipper & leather flight gloves."""
    part.covers = ['chest', 'upperarm', 'forearm', 'hand', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.014, {'y': 1.095, 'hem': 0.011}),
        ('belt', 0.017),
        ('waist', 0.016),
        ('ribs', 0.020, {'front': 0.007}),
        ('chest', 0.024, {'front': 0.010}),
        ('shoulder', 0.022),
        ('neck_base', 0.016),
        ('neck_base', 0.032, {'y': neck + 0.074, 'widen': 0.024, 'front': 0.016, 'back': 0.024, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'primary', 'primary', 'primary', 'primary', 'accent', 'accent'],
        band_ao=[-0.08, -0.02, 0.02, 0.04, 0.05, 0.08, 0.14])
    _front_strip(part, body, [(1.110, 0.012, 0.032), (1.240, 0.012, 0.031), (1.360, 0.012, 0.040),
                              (body.torso['chest'].y, 0.012, 0.045)], 'metal', ao=0.10)
    _torso_plate(part, body, 1.430, 1, 0.048, 0.052, 0.024, 0.008, 'accent', shrink=0.78, ao=0.08)
    _belt(part, body, 1.132, 0.017, 0.042, 'secondary', bulge=0.007, ao=-0.06)
    _torso_plate(part, body, 1.132, 2, 0.030, 0.048, 0.038, 0.010, 'metal', ao=0.08)
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.012), (2, 0.016), (3, 0.011), (4, 0.014), (5.55, 0.016), (6.0, 0.011)],
                   'primary', armhole=armhole, cap_end=True,
                   band_regions=['primary', 'primary', 'primary', 'primary', 'secondary'],
                   band_ao=[0.04, 0.0, -0.02, 0.0, -0.06])
        _torso_plate(part, body, 1.245, 1, 0.034, 0.062, 0.066, 0.010, 'primary', shrink=0.84, ao=0.02)
        _gloved_hand(part, body, 'secondary', grow=0.003)


def torso_ww2_medic_tunic(part, body):
    """Combat Field Medic field tunic with white/red cross chest badge, sling straps, and waist kit."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.016, {'y': 1.078, 'hem': 0.011}),
        ('belt', 0.017),
        ('waist', 0.015),
        ('ribs', 0.015, {'front': 0.004}),
        ('chest', 0.017, {'front': 0.006}),
        ('shoulder', 0.015),
        ('neck_base', 0.012),
        ('neck_base', 0.020, {'y': neck + 0.060, 'widen': 0.014, 'back': 0.016, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'primary', 'secondary'],
        band_ao=[-0.04, 0.0, 0.02, 0.04, 0.04, 0.02, 0.05])
    # Bold white medic chest badge + crimson cross bar (Synty War Pack Medic!).
    _torso_plate(part, body, 1.410, 2, 0.040, 0.076, 0.076, 0.008, 'metal', shrink=0.90, ao=0.10)
    _torso_plate(part, body, 1.410, 2, 0.048, 0.050, 0.016, 0.005, 'accent', shrink=0.88, ao=0.06)
    _torso_plate(part, body, 1.410, 2, 0.048, 0.016, 0.050, 0.005, 'accent', shrink=0.88, ao=0.06)
    _belt(part, body, 1.132, 0.017, 0.050, 'secondary', bulge=0.007, ao=-0.06)
    _torso_plate(part, body, 1.132, 2, 0.030, 0.048, 0.038, 0.010, 'metal', ao=0.06)
    with part.mirrored():
        # Prominent white-and-red medic upper-arm armband band!
        _arm_stack(part, body, [(0, 0.010), (1.0, 0.013), (1.55, 0.015), (2.05, 0.012), (3, 0.009), (4, 0.010),
                                (5.55, 0.012), (6.0, 0.010), (6.0, 0.000, 0.654)], 'primary', armhole=armhole,
                   band_regions=['primary', 'metal', 'accent', 'primary', 'primary', 'primary', 'secondary', 'secondary'],
                   band_ao=[0.02, 0.12, 0.08, 0.0, -0.02, 0.0, -0.04, -0.22])
        _torso_plate(part, body, 1.120, 1, 0.027, 0.066, 0.072, 0.012, 'secondary', shrink=0.84, ao=0.0)


def torso_ww2_paratrooper_smock(part, body):
    """Airborne Paratrooper / Commando heavy jump smock with X-webbing harness, structured shoulders & chest ammo pouches."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.019, {'y': 1.072, 'hem': 0.012}),
        ('belt', 0.020),
        ('waist', 0.019),
        ('ribs', 0.021, {'front': 0.006}),
        ('chest', 0.025, {'front': 0.009}),
        ('shoulder', 0.024),
        ('neck_base', 0.016),
        ('neck_base', 0.030, {'y': neck + 0.082, 'widen': 0.024, 'back': 0.028, 'front': 0.016, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'secondary', 'secondary'],
        band_ao=[-0.05, 0.0, 0.02, 0.04, 0.04, 0.02, 0.08])
    # Heavy canvas parachute harness chest buckle + dual vertical harness webbing!
    _front_strip(part, body, [(1.140, 0.016, 0.036), (1.240, 0.016, 0.036), (1.360, 0.018, 0.042),
                              (body.torso['chest'].y, 0.018, 0.047)], 'secondary', ao=0.04)
    _torso_plate(part, body, 1.355, 2, 0.049, 0.054, 0.048, 0.012, 'metal', shrink=0.78, ao=0.08)
    _belt(part, body, 1.132, 0.020, 0.054, 'secondary', bulge=0.008, ao=-0.06)
    _torso_plate(part, body, 1.132, 2, 0.035, 0.052, 0.044, 0.012, 'metal', ao=0.08)
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.012), (1, 0.023), (2, 0.020), (3, 0.012), (4, 0.016), (5.55, 0.017),
                                (6.0, 0.012), (6.0, 0.000, 0.654)], 'primary', armhole=armhole,
                   band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'accent', 'secondary'],
                   band_ao=[0.06, 0.02, 0.0, -0.02, 0.0, 0.06, -0.22])
        # Chunky dual airborne chest magazine pouches + lower jump-smock cargo pockets!
        _torso_plate(part, body, 1.430, 1, 0.045, 0.066, 0.084, 0.014, 'secondary', shrink=0.84, ao=0.04)
        _torso_plate(part, body, 1.120, 1, 0.031, 0.072, 0.078, 0.014, 'secondary', shrink=0.84, ao=0.0)
        _epaulette(part, body, 'accent', grow=0.025)


def torso_ww2_winter_greatcoat(part, body):
    """Winter Front / Bastogne heavy double-breasted overcoat with massive fleece collar, winter gloves & split coat flaps."""
    part.covers = ['chest', 'upperarm', 'forearm', 'hand', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('belt', 0.020, {'y': 1.142, 'front': 0.006, 'back': 0.006}),
        ('waist', 0.020, {'front': 0.004}),
        ('ribs', 0.023, {'front': 0.008}),
        ('chest', 0.027, {'front': 0.011}),
        ('shoulder', 0.026, {'front': 0.006}),
        ('neck_base', 0.019),
        ('neck_base', 0.038, {'y': neck + 0.086, 'widen': 0.030, 'front': 0.018, 'back': 0.034, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary', 'primary', 'primary', 'primary', 'secondary', 'secondary'],
        band_ao=[-0.04, 0.0, 0.03, 0.05, 0.06, 0.12])
    # Double-breasted front placket + twin brass button columns!
    _front_strip(part, body, [(1.148, 0.042, 0.040), (1.350, 0.044, 0.046),
                              (body.torso['chest'].y, 0.046, 0.052)], 'primary', ao=0.05)
    for by in (1.30, 1.44):
        _torso_plate(part, body, by, 2, 0.056, 0.068, 0.014, 0.007, 'metal', shrink=0.78, ao=0.08)
    _belt(part, body, 1.156, 0.021, 0.050, 'secondary', bulge=0.008, ao=-0.06)
    _torso_plate(part, body, 1.156, 2, 0.037, 0.056, 0.044, 0.012, 'metal', ao=0.08)
    # Split knee-length winter overcoat skirts clearing Sitting_Idle_Loop & Jog_Fwd_Loop!
    _split_front_flaps(part, body, y_top=1.148, y_mid=1.040, y_bot=0.935, x_in=0.015, x_out=0.090,
                       region='primary', hem_region='primary', inner_region='secondary')
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.013), (2, 0.023), (3, 0.013), (4, 0.018), (5.50, 0.020), (6.0, 0.013)],
                   'primary', armhole=armhole, cap_end=True,
                   band_regions=['primary', 'primary', 'primary', 'secondary', 'secondary'],
                   band_ao=[0.06, 0.02, -0.02, 0.06, 0.06])
        _gloved_hand(part, body, 'secondary', grow=0.004)
        _epaulette(part, body, 'accent', grow=0.027)


def torso_ww2_nurse_uniform(part, body):
    """Field Hospital Nurse crisp collared tunic with white pinafore apron, red cross badge, and rolled sleeves."""
    part.covers = ['chest', 'upperarm', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('belt', 0.013, {'y': 1.142}),
        ('waist', 0.012),
        ('ribs', 0.013, {'front': 0.005}),
        ('chest', 0.015, {'front': 0.007}),
        ('shoulder', 0.012),
        ('neck_base', 0.008),
        ('neck_base', 0.012, {'y': neck + 0.028, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary', 'primary', 'primary', 'primary', 'secondary', 'secondary'],
        band_ao=[-0.04, 0.0, 0.03, 0.04, 0.08, 0.10])
    # White starched hospital pinafore front bib + red cross emblem!
    _front_strip(part, body, [(1.148, 0.042, 0.028), (1.235, 0.040, 0.030), (1.355, 0.044, 0.035),
                              (1.465, 0.044, 0.037)], 'secondary', ao=0.08)
    _torso_plate(part, body, 1.395, 2, 0.042, 0.050, 0.016, 0.006, 'accent', shrink=0.86, ao=0.06)
    _torso_plate(part, body, 1.395, 2, 0.042, 0.016, 0.050, 0.006, 'accent', shrink=0.86, ao=0.06)
    _belt(part, body, 1.152, 0.014, 0.034, 'secondary', bulge=0.006, ao=0.06)
    _torso_plate(part, body, 1.152, 2, 0.028, 0.038, 0.030, 0.008, 'metal', ao=0.06)
    with part.mirrored():
        # Neat rolled hospital-nurse sleeves ending cleanly proximal to elbow hinge (2.92)!
        _arm_stack(part, body, [(0, 0.009), (1, 0.012), (2.0, 0.011), (2.80, 0.014), (2.92, 0.016),
                                (2.92, 0.001), (2.76, 0.001)], 'primary', armhole=armhole,
                   band_regions=['primary', 'primary', 'primary', 'secondary', 'primary', 'primary'],
                   band_ao=[0.04, 0.02, 0.0, 0.08, -0.18, -0.18])


def torso_ww2_resistance_coat(part, body):
    """European Resistance partisan wool jacket with knotted crimson scarf & diagonal ammo bandolier."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.015, {'y': 1.084, 'hem': 0.011}),
        ('belt', 0.016),
        ('waist', 0.014),
        ('ribs', 0.015, {'front': 0.004}),
        ('chest', 0.017, {'front': 0.006}),
        ('shoulder', 0.015),
        ('neck_base', 0.014),
        ('neck_base', 0.028, {'y': neck + 0.066, 'widen': 0.018, 'front': 0.016, 'back': 0.018, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'accent', 'accent'],
        band_ao=[-0.05, 0.0, 0.02, 0.04, 0.04, 0.08, 0.10])
    # Knotted scarf tail + diagonal leather partisan bandolier across chest!
    _torso_plate(part, body, 1.495, 2, 0.038, 0.050, 0.050, 0.010, 'accent', shrink=0.72, ao=0.06)
    strap_rows = [(1.185, -0.022, -0.054, 0.032), (1.345, 0.014, -0.020, 0.036), (1.475, 0.046, 0.012, 0.038)]
    s_rings = [[pk.torso_point(body, h, xl, g), pk.torso_point(body, h, xr, g)] for h, xl, xr, g in strap_rows]
    s_refs = [[pk.torso_point(body, h, xl), pk.torso_point(body, h, xr)] for h, xl, xr, _ in strap_rows]
    with part.skinned(pk.SKIN_TORSO):
        part.loft(s_rings, 'secondary', refs=s_refs, closed=False, toward=Z, ao=-0.06)
    _belt(part, body, 1.140, 0.016, 0.044, 'secondary', bulge=0.007, ao=-0.06)
    _torso_plate(part, body, 1.140, 2, 0.030, 0.044, 0.036, 0.010, 'metal', ao=0.08)
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.009), (1, 0.012), (2, 0.011), (3, 0.009), (4, 0.010), (5.55, 0.012),
                                (6.0, 0.010), (6.0, 0.000, 0.654)], 'primary', armhole=armhole,
                   band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'secondary', 'secondary'],
                   band_ao=[0.02, 0.0, -0.02, -0.02, 0.0, -0.04, -0.22])
        _torso_plate(part, body, 1.125, 1, 0.026, 0.062, 0.066, 0.010, 'primary', shrink=0.84, ao=0.0)


# --------------------------------------------------------------------------
# 3 New Modular WW2 Legs (all <= 420 tris)
# --------------------------------------------------------------------------

def legs_ww2_jump_trousers(part, body):
    """Airborne Paratrooper / Commando reinforced cargo trousers & high-laced combat jump boots."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'primary', ao=-0.05)
    with part.mirrored():
        _leg_stack(part, body, [(0, 0.009), (1, 0.013), (2, 0.011), (2.95, 0.012), (3.15, 0.019),
                                (4.10, 0.017), (5, 0.015), (6, 0.014), (7, 0.011)], 'primary',
                   band_regions=['primary', 'secondary', 'primary', 'secondary', 'secondary', 'secondary', 'secondary', 'secondary'],
                   band_ao=[-0.04, 0.04, -0.04, -0.14, 0.04, -0.04, -0.06, -0.08])
        pk.build_foot(part, body, 'secondary', grow=0.014, sole=0.016, sole_region='metal', top=1.04, ao=-0.06)


def legs_ww2_winter_boots(part, body):
    """Winter Front quilted snow trousers tucked into thick fur-cuffed winter combat boots."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'primary', ao=-0.04)
    with part.mirrored():
        _leg_stack(part, body, [(0, 0.010), (1, 0.014), (2, 0.013), (3.10, 0.014), (3.30, 0.022),
                                (4.00, 0.018), (5, 0.016), (6, 0.015), (7, 0.012)], 'primary',
                   band_regions=['primary', 'primary', 'primary', 'accent', 'secondary', 'secondary', 'secondary', 'secondary'],
                   band_ao=[-0.02, 0.02, 0.0, 0.08, 0.04, -0.04, -0.06, -0.08])
        pk.build_foot(part, body, 'secondary', grow=0.014, sole=0.018, sole_region='metal', top=1.04, ao=-0.06)


def legs_ww2_nurse_skirt(part, body):
    """Field Nurse / Civilian crisp knee-to-mid-calf service skirt with clean stockings & low service shoes."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'primary', ao=-0.04)
    # Hem at y=0.355 (mid-calf, cleanly above ankleHi [0.180..0.245] while covering [0.32..0.52] shin band!).
    skirt_rings = pk.skirt_tail_rings(body, [
        {'y': 1.156, 'clearance': 0.004, 'back_x': 0.003, 'front_x': 0.003},
        {'y': 0.920, 'clearance': 0.007, 'back_x': 0.004, 'front_x': 0.004, 'front_pad': 0.018, 'back_pad': 0.020},
        {'y': 0.560, 'clearance': 0.018, 'back_x': 0.005, 'front_x': 0.005, 'front_pad': 0.024, 'back_pad': 0.026},
        {'y': 0.355, 'clearance': 0.026, 'back_x': 0.006, 'front_x': 0.006, 'front_pad': 0.028, 'back_pad': 0.030},
    ], two_sided_margin=0.005)
    skirt_cells = pk.skirt_cell_skins([1.0, 0.22, 0.04, 0.0], [1.0, 0.92, 0.96, 0.0], [1.0, 0.18, 0.04, 0.0])
    with part.mirrored():
        part.loft(skirt_rings, 'primary', cell_skins=skirt_cells, closed=False,
                  band_regions=['primary', 'primary', 'secondary'], band_ao=[0.02, 0.04, 0.08],
                  two_sided=True, thickness=0.004, inner_region='secondary', inner_ao=-0.20)
        # Clean inner stockings & low ankle-to-foot shoes (satisfies shin [0.12..0.32] & ankleHi [0.18..0.245]!).
        _leg_stack(part, body, [(0, 0.003), (2, 0.004), (3, 0.004), (5, 0.005), (6, 0.006), (7, 0.006)],
                   'skin', band_ao=[-0.06, -0.04, -0.02, 0.0, -0.02])
        pk.build_foot(part, body, 'secondary', grow=0.010, sole=0.014, sole_region='metal', top=0.90, ao=-0.04)


# --------------------------------------------------------------------------
# 6 New Modular WW2 Headwear (all <= 166 tris, hides_hair=True)
# --------------------------------------------------------------------------

def headwear_pilot_goggles(part, shape=ENVELOPE):
    """WW2 Aviator leather flight cap with ear flaps & brass-rimmed twin flying goggles on brow."""
    part.skin = pk.SKIN_HEAD
    # Close-fitting leather flight helmet covering ears & nape.
    pk.head_shell(part, 'secondary', 0.016, front=BROW + 0.008, temple=BROW - 0.046, side=BROW - 0.118,
                  back=BROW - 0.140, top_lift=0.012, shape=shape, ao=-0.04)
    # Goggle leather strap band around the helmet crown.
    gy = BROW + 0.024
    part.loft([pk.head_ring(shape, gy - 0.010, 0.020), pk.head_ring(shape, gy + 0.016, 0.020)],
              'primary', band_ao=[0.04])
    # Twin projecting brass-rimmed glass flight goggles perched on the forehead!
    fz = pk.head_front_z(shape, gy + 0.004, 0.020)
    for side in (-1, 1):
        cx = side * 0.036
        part.prism(V(cx, gy + 0.004, fz - 0.004), V(cx, gy + 0.004, fz + 0.022),
                   0.024, 0.022, 6, 'metal', up=Y, cap_start=False, cap_end=False, ao=0.08)
        part.prism(V(cx, gy + 0.004, fz + 0.016), V(cx, gy + 0.004, fz + 0.025),
                   0.017, 0.015, 6, 'eye', up=Y, cap_start=False, cap_end=True, ao=0.18)


def headwear_stahlhelm(part, shape=ENVELOPE):
    """Classic flared-skirt coal-scuttle WW2 steel war helmet (Opposing / Storm Infantry)."""
    part.skin = pk.SKIN_HEAD
    _hat_hair(part, shape, temple=-0.026, side=-0.056, back=-0.122)
    rim = BROW - 0.004
    # Deep flared rear & side steel skirt — unmistakable silhouette contrast vs M1 pot helmet!
    pk.head_shell(part, 'metal', 0.030, front=rim + 0.008, temple=rim - 0.032, side=rim - 0.072,
                  back=rim - 0.088, top_lift=0.022, flare=0.034, shape=shape, ao=-0.04)
    # Subtle side vent bosses + front brow shade lip.
    fz = pk.head_front_z(shape, rim + 0.010, 0.036)
    part.plate(V(0.0, rim + 0.012, fz), Z, Y, 0.132, 0.018, 0.014, 'metal', shrink=0.78, ao=-0.08)


def headwear_brodie_helmet(part, shape=ENVELOPE):
    """British / Commonwealth wide-brimmed saucer Brodie steel helmet."""
    part.skin = pk.SKIN_HEAD
    _hat_hair(part, shape, temple=-0.024, side=-0.052, back=-0.124)
    brim_y = BROW + 0.016
    # Wide flat-angled saucer brim + shallow steel dome crown!
    inner = pk.head_ring(shape, brim_y, 0.014)
    mid_top = pk.head_ring(shape, brim_y + 0.014, 0.020)
    outer_hi = pk.head_ring(shape, brim_y + 0.004, 0.092)
    outer_lo = pk.head_ring(shape, brim_y - 0.014, 0.090)
    part.loft([inner, outer_lo, outer_hi, mid_top], 'primary',
              band_ao=[-0.18, -0.02, 0.08])
    # Shallow domed steel bowl atop the brim.
    dome_mid = pk.head_ring(shape, pk.HEAD_Y['upper'] + 0.026, 0.028)
    dome_top = pk.head_ring(shape, pk.HEAD_Y['crown'] + 0.020, 0.014)
    part.loft([mid_top, dome_mid, dome_top], 'primary',
              tip_end=V(0.0, pk.HEAD_Y['crown'] + 0.046, pk.HEAD_Z), band_ao=[0.04, 0.08])


def headwear_commando_beret(part, shape=ENVELOPE):
    """Slanted military Commando / Resistance wool beret with gleaming metal regimental badge."""
    part.skin = pk.SKIN_HEAD
    _hat_hair(part, shape, temple=-0.028, side=-0.068, back=-0.132)
    low = BROW + 0.008
    band_hi = BROW + 0.030
    base = pk.head_ring(shape, low, 0.014)
    band = pk.head_ring(shape, band_hi, 0.018)
    # Asymmetrical jaunty tilt (+X left side puffed higher, -X right side draped over ear!).
    puff = []
    top_ring = []
    for p in band:
        side_shift = 0.026 if p.x > 0 else -0.010
        lift = 0.052 if p.x > 0 else 0.026
        puff.append(V(p.x * 1.18 + side_shift, band_hi + lift, p.z * 1.08))
        top_ring.append(V(p.x * 0.72 + side_shift * 0.8, band_hi + lift + 0.032, p.z * 0.72))
    part.loft([base, band, puff, top_ring], 'accent',
              band_regions=['secondary', 'accent', 'accent'],
              tip_end=V(0.016, pk.HEAD_Y['crown'] + 0.044, pk.HEAD_Z), band_ao=[-0.06, 0.06, 0.08])
    # Gleaming metal regimental cap badge on front-left brow!
    fz = pk.head_front_z(shape, band_hi + 0.016, 0.026)
    part.plate(V(0.034, band_hi + 0.016, fz), V(0.18, 0.12, 1.0), Y, 0.030, 0.032, 0.008, 'metal', shrink=0.62, ao=0.12)


def headwear_ushanka_cap(part, shape=ENVELOPE):
    """Winter Front thick fur ushanka ear-flap hat with front emblem."""
    part.skin = pk.SKIN_HEAD
    _hat_hair(part, shape, temple=-0.022, side=-0.052, back=-0.126)
    low = BROW + 0.006
    hi = BROW + 0.072
    # Tall squared winter fur crown + chunky upturned forehead fur cuff!
    part.loft([pk.head_ring(shape, low, 0.024), pk.head_ring(shape, hi, 0.030),
               pk.head_ring(shape, pk.HEAD_Y['crown'] + 0.034, 0.020)],
              'secondary', tip_end=V(0.0, pk.HEAD_Y['crown'] + 0.050, pk.HEAD_Z),
              band_regions=['secondary', 'primary'], band_ao=[0.04, 0.06])
    # Front fur visor panel + metal front star/emblem!
    fz = pk.head_front_z(shape, low + 0.038, 0.034)
    part.plate(V(0.0, low + 0.038, fz), Z, Y, 0.140, 0.066, 0.018, 'secondary', shrink=0.88, ao=0.06)
    part.plate(V(0.0, low + 0.042, fz + 0.018), Z, Y, 0.032, 0.032, 0.008, 'accent', shrink=0.52, ao=0.12)
    # Twin side fur ear flaps hanging neatly down over the ears!
    with part.mirrored():
        part.box(V(0.106, BROW - 0.032, pk.HEAD_Z - 0.006), (0.034, 0.112, 0.088),
                 'secondary', taper=0.82, ao=0.02)


def headwear_nurse_cap(part, shape=ENVELOPE):
    """Vintage WW2 Field Nurse folded starched winged cap with red-cross badge over sculpted bob hair."""
    part.skin = pk.SKIN_HEAD
    # Neat shoulder-length bob hair shell framing cheeks cleanly.
    pk.head_shell(part, 'hair', 0.016, front=BROW + 0.004, temple=BROW - 0.086, side=BROW - 0.148,
                  back=BROW - 0.168, top_lift=0.012, flare=0.016, shape=shape, ao=0.02)
    # Crisp folded white starched nurse cap perched high on the crown!
    cy = pk.HEAD_Y['crown'] + 0.010
    cz = pk.HEAD_Z - 0.012
    part.box(V(0.0, cy + 0.028, cz), (0.156, 0.066, 0.086), 'secondary', taper=(0.86, 0.72), ao=0.10)
    # Crisp turned-up front headband cuff + red-cross hospital badge!
    part.plate(V(0.0, cy + 0.024, cz + 0.044), Z, Y, 0.168, 0.052, 0.014, 'secondary', shrink=0.88, ao=0.12)
    part.plate(V(0.0, cy + 0.026, cz + 0.058), Z, Y, 0.036, 0.012, 0.005, 'accent', shrink=0.88, ao=0.06)
    part.plate(V(0.0, cy + 0.026, cz + 0.058), Z, Y, 0.012, 0.036, 0.005, 'accent', shrink=0.88, ao=0.06)


# --------------------------------------------------------------------------
# 3 New Modular WW2 Back Accessories (all <= 134 tris)
# --------------------------------------------------------------------------

def back_ww2_radio_pack(part, body):
    """Signalman SCR-300 steel field radio backpack with dial face & tall whip antenna."""
    anchor = pk.torso_point(body, 1.38, 0.0, 0.0, 'back')
    back_c = pk.torso_point(body, 1.375, 0.0, 0.094, 'back')
    with part.skinned(SKIN_BACK), part.anchored(anchor):
        # Heavy olive/steel radio chassis + battery lower housing.
        part.box(back_c, (0.245, 0.340, 0.145), 'metal', taper=0.96, ao=-0.04)
        part.box(back_c + V(0.0, -0.115, -0.004), (0.252, 0.095, 0.150), 'primary', ao=-0.06)
        # Rear tuning dial plate + speaker louvre panel.
        part.plate(back_c + V(0.0, 0.075, -0.076), -Z, Y, 0.185, 0.110, 0.012, 'secondary', shrink=0.88, ao=0.06)
        part.plate(back_c + V(-0.045, 0.075, -0.088), -Z, Y, 0.042, 0.042, 0.010, 'accent', shrink=0.65, ao=0.10)
        # Tall segmented steel whip antenna rising cleanly above the right shoulder!
        ant_base = back_c + V(-0.088, 0.168, -0.012)
        part.prism(ant_base, ant_base + V(-0.018, 0.620, -0.025), 0.012, 0.004, 4, 'metal', up=Z,
                   cap_start=True, cap_end=True, ao=0.10)
        part.box(ant_base + V(-0.018, 0.615, -0.025), (0.020, 0.020, 0.020), 'accent', ao=0.14)


def back_ww2_parachute_pack(part, body):
    """Airborne Paratrooper & Pilot boxy canvas parachute pack with brass ripcord frame."""
    anchor = pk.torso_point(body, 1.38, 0.0, 0.0, 'back')
    back_c = pk.torso_point(body, 1.365, 0.0, 0.096, 'back')
    with part.skinned(SKIN_BACK), part.anchored(anchor):
        # Tapered ribbed canvas main chute pack.
        part.box(back_c, (0.285, 0.365, 0.155), 'secondary', bevel=0.018, taper=0.92, ao=-0.02)
        # Crossed harness webbing straps across the pack face.
        part.plate(back_c + V(0.0, 0.0, -0.082), -Z, Y, 0.275, 0.034, 0.010, 'primary', shrink=0.90, ao=0.04)
        part.plate(back_c + V(0.0, 0.0, -0.082), -Z, Y, 0.034, 0.340, 0.010, 'primary', shrink=0.90, ao=0.04)
        # Center metallic ripcord buckle + upper pilot chute bulge.
        part.plate(back_c + V(0.0, 0.0, -0.092), -Z, Y, 0.048, 0.048, 0.012, 'metal', shrink=0.72, ao=0.10)
        part.box(back_c + V(0.0, 0.185, 0.008), (0.210, 0.068, 0.125), 'secondary', taper=0.86, ao=0.06)


def back_ww2_medic_satchel(part, body):
    """Combat Medic canvas field pack with bold white/red cross insignia & rolled blanket."""
    anchor = pk.torso_point(body, 1.38, 0.0, 0.0, 'back')
    back_c = pk.torso_point(body, 1.365, 0.0, 0.088, 'back')
    with part.skinned(SKIN_BACK), part.anchored(anchor):
        part.box(back_c, (0.255, 0.305, 0.140), 'secondary', taper=0.94, ao=-0.02)
        # Bold white badge + raised crimson medical cross on back!
        part.plate(back_c + V(0.0, 0.010, -0.072), -Z, Y, 0.148, 0.148, 0.010, 'metal', shrink=0.92, ao=0.10)
        part.plate(back_c + V(0.0, 0.010, -0.082), -Z, Y, 0.096, 0.030, 0.006, 'accent', shrink=0.88, ao=0.06)
        part.plate(back_c + V(0.0, 0.010, -0.082), -Z, Y, 0.030, 0.096, 0.006, 'accent', shrink=0.88, ao=0.06)
        # Rolled olive field blanket strapped across top.
        part.prism(back_c + V(-0.156, 0.186, 0.004), back_c + V(0.156, 0.186, 0.004),
                   0.052, 0.052, 6, 'primary', up=Y, cap_start=True, cap_end=True, ao=0.04)


# --------------------------------------------------------------------------
# 5 New WW2 Held Weapons & Gear (canonical grip frame, <= 400 tris)
# --------------------------------------------------------------------------

def held_sniper_rifle(part):
    """Scoped bolt-action marksman sniper rifle with telescopic optic sight (hand_r)."""
    # Exact proven held_rifle right-hand alignment clearing palm, forearm, and chest!
    def section(z, y, half_w, half_h):
        return pk.ring(V(0, y, z), X, Y, half_w, half_h, 6, squareness=0.8, phase=math.pi / 6)

    xform = Matrix.Translation(V(-0.017, 0.022, 0.024)) @ Matrix.Rotation(math.radians(-13), 4, 'Y')
    with part.placed(xform):
        grip = Matrix.Rotation(math.radians(-14), 4, 'X')
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ grip):
            part.box(V(0, 0, 0), (0.028, 0.094, 0.044), 'secondary', taper=0.9)
        part.loft([section(-0.060, 0.038, 0.020, 0.032), section(0.120, 0.040, 0.021, 0.028),
                   section(0.560, 0.042, 0.017, 0.020)], 'secondary', cap_start=True, cap_end=True)
        part.box(V(0, 0.066, 0.065), (0.032, 0.040, 0.230), 'metal', bevel=0.007)
        # Extended precision marksman barrel + muzzle flash hider!
        part.tube([V(0, 0.066, 0.180), V(0, 0.066, 0.980)], [0.014, 0.011], 6, 'metal', up=Y, cap_end=True)
        part.tube([V(0, 0.066, 0.945), V(0, 0.066, 1.020)], [0.016, 0.018], 6, 'metal', up=Y, cap_start=True, cap_end=True)
        # Prominent elevated telescopic rifle scope with front/rear lens bells!
        for sz in (0.010, 0.140):
            part.box(V(0, 0.100, sz), (0.018, 0.034, 0.018), 'metal')
        part.tube([V(0, 0.128, -0.056), V(0, 0.128, 0.240)], [0.017, 0.022], 6, 'metal', up=Y,
                  cap_start=True, cap_end=True, ao=0.08)
        part.box(V(0, 0.016, 0.155), (0.024, 0.048, 0.054), 'metal')


def held_bazooka(part):
    """WW2 heavy anti-tank rocket launcher (Bazooka) with flared exhaust bell & iron sight (hand_r)."""
    # Positioned cleanly forward of z=-0.058 and above palm box (y_min > 0.048) matching held_rifle!
    xform = Matrix.Translation(V(-0.017, 0.018, 0.022)) @ Matrix.Rotation(math.radians(-13), 4, 'Y')
    with part.placed(xform):
        grip = Matrix.Rotation(math.radians(-14), 4, 'X')
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ grip):
            part.box(V(0, 0, 0), (0.026, 0.094, 0.044), 'secondary', taper=0.9)
        # Main olive-drab steel launch tube offset outward (-X=-0.016, y=0.112 -> world y_min=0.092 > 0.078 palm box)!
        tx = -0.016
        ty = 0.112
        part.tube([V(tx, ty, -0.045), V(tx, ty, 0.840)], [0.032, 0.032], 8, 'primary', up=Y,
                  cap_start=True, cap_end=True, ao=0.04)
        # Compact rear exhaust vent flare + bold front armored blast ring!
        part.tube([V(tx, ty, -0.058), V(tx, ty, -0.036)], [0.038, 0.034], 8, 'metal', up=Y,
                  cap_start=True, cap_end=False, ao=0.06)
        part.tube([V(tx, ty, 0.785), V(tx, ty, 0.865)], [0.046, 0.046], 8, 'metal', up=Y,
                  cap_start=True, cap_end=True, ao=0.08)
        # Grip mount centered at x=0 (minX=-0.029 >= -0.032) + forward handgrip & outer (-X) side iron leaf sight!
        part.box(V(0.0, 0.062, 0.012), (0.022, 0.052, 0.052), 'metal')
        part.box(V(tx, 0.046, 0.250), (0.024, 0.070, 0.036), 'secondary', taper=0.88)
        part.plate(V(tx - 0.036, ty + 0.028, 0.200), -X, Y, 0.052, 0.060, 0.010, 'metal', shrink=0.78, ao=0.08)
        # Brass rocket warhead nose peeking cleanly at the muzzle!
        part.tube([V(tx, ty, 0.840), V(tx, ty, 0.940)], [0.026, 0.008], 6, 'accent', up=Y, cap_end=True, ao=0.10)


def held_binoculars(part):
    """Chunky twin-barrel field binoculars carried in hand_l (offset outward +X to clear thigh_l!)."""
    # Strap grip centered at palm (+0.006, y=0, z=0) with mid-ring so SEAM CONTAIN = 0mm & maxX=0.020 <= 0.032!
    part.tube([V(0.006, -0.048, 0.0), V(0.006, 0.0, 0.0), V(0.006, 0.048, 0.0)],
              [0.014, 0.014, 0.014], 4, 'secondary', up=Z, cap_start=True, cap_end=True)
    # Twin binoculars barrels offset cleanly outward (+X) and forward (+Z > 0.055) outside palm box!
    cx, cz = 0.072, 0.105
    for hy in (-0.048, 0.048):
        part.prism(V(0.006, hy, 0.0), V(cx, hy * 0.78, cz - 0.015), 0.010, 0.010, 4, 'secondary', up=X, ao=-0.04)
    part.box(V(cx, 0.0, cz + 0.012), (0.048, 0.072, 0.042), 'metal', ao=0.04)
    for dy in (-0.036, 0.036):
        part.tube([V(cx, dy, cz - 0.024), V(cx, dy, cz + 0.092)], [0.020, 0.028], 6, 'metal', up=Y,
                  cap_start=True, cap_end=True, ao=0.06)
        part.prism(V(cx, dy, cz + 0.088), V(cx, dy, cz + 0.098), 0.022, 0.020, 6, 'eye', up=Y,
                   cap_start=False, cap_end=True, ao=0.18)


def held_medkit_case(part):
    """Combat Medic / Field Nurse steel-latched medical carry case with bold red cross (hand_l)."""
    # Exact proven held_briefcase / held_ammo_can outward (+X) carry frame clearing thigh_l & nurse skirt!
    part.tube([V(0.006, -0.060, 0.0), V(0.006, 0.0, 0.0), V(0.006, 0.060, 0.0)],
              [0.014, 0.014, 0.014], 4, 'metal', up=Z, cap_start=True, cap_end=True)
    cx = 0.180
    for side in (1, -1):
        sy = side * 0.060
        part.loft([
            pk.rect_ring(V(0.008, sy, -0.004), X, Y, 0.009, 0.009),
            pk.rect_ring(V(0.022, sy, 0.028), X, Y, 0.009, 0.009),
            pk.rect_ring(V(cx, sy, 0.092), X, Y, 0.010, 0.009),
        ], 'metal', cap_start=True, cap_end=True)
    # Crisp white/canvas medical satchel box + bold red cross on both outer faces!
    part.box(V(cx, 0.0, 0.195), (0.310, 0.215, 0.092), 'metal', right=Y, up=Z, ao=0.06)
    for side in (1, -1):
        part.plate(V(cx + side * 0.047, 0.0, 0.195), X * side, Y, 0.120, 0.036, 0.006, 'accent', shrink=0.90, ao=0.06)
        part.plate(V(cx + side * 0.047, 0.0, 0.195), X * side, Y, 0.036, 0.120, 0.006, 'accent', shrink=0.90, ao=0.06)
    part.plate(V(cx, 0.0, 0.092), -Z, Y, 0.056, 0.190, 0.010, 'secondary', shrink=0.88, ao=0.04)


def held_wrench_tool(part):
    """Heavy forged-steel mechanic spanner wrench for field engineers & depot workers (hand_r)."""
    part.tube([V(0, -0.085, 0), V(0, 0.0, 0), V(0, 0.245, 0)], [0.016, 0.019, 0.018], 6, 'metal',
              up=Z, cap_start=True, cap_end=True, ao=0.06)
    # Iconic C-shaped open-end spanner jaws at top (+Y)!
    part.box(V(0, 0.265, 0), (0.024, 0.052, 0.092), 'metal', bevel=0.006, ao=0.08)
    for sz in (-0.032, 0.032):
        part.box(V(0, 0.312, sz), (0.022, 0.058, 0.026), 'metal', ao=0.08)


# --------------------------------------------------------------------------
# Registry Exports for build_packs.py
# --------------------------------------------------------------------------

WW2_EXTRA_PARTS = [
    ('torso', torso_ww2_bomber_jacket, 'Flight Bomber Jacket', {}),
    ('torso', torso_ww2_medic_tunic, 'Combat Medic Tunic', {}),
    ('torso', torso_ww2_paratrooper_smock, 'Paratrooper Jump Smock', {}),
    ('torso', torso_ww2_winter_greatcoat, 'Winter Overcoat', {}),
    ('torso', torso_ww2_nurse_uniform, 'Field Nurse Uniform', {}),
    ('torso', torso_ww2_resistance_coat, 'Resistance Partisan Coat', {}),
    ('legs', legs_ww2_jump_trousers, 'Jump Trousers and Boots', {}),
    ('legs', legs_ww2_winter_boots, 'Winter Boots and Trousers', {}),
    ('legs', legs_ww2_nurse_skirt, 'Field Nurse Skirt', {}),
    ('headwear', headwear_pilot_goggles, 'Aviator Cap and Goggles', {'hides_hair': True}),
    ('headwear', headwear_stahlhelm, 'Stahlhelm War Helmet', {'hides_hair': True}),
    ('headwear', headwear_brodie_helmet, 'Brodie Steel Helmet', {'hides_hair': True}),
    ('headwear', headwear_commando_beret, 'Commando Beret', {'hides_hair': True}),
    ('headwear', headwear_ushanka_cap, 'Winter Fur Ushanka', {'hides_hair': True}),
    ('headwear', headwear_nurse_cap, 'Field Nurse Cap', {'hides_hair': True}),
    ('back', back_ww2_radio_pack, 'SCR-300 Field Radio', {}),
    ('back', back_ww2_parachute_pack, 'Airborne Parachute Pack', {}),
    ('back', back_ww2_medic_satchel, 'Medic Field Satchel', {}),
]

WW2_EXTRA_HELD = [
    (held_sniper_rifle, 'Scoped Sniper Rifle', 'hand_r'),
    (held_bazooka, 'Anti-Tank Bazooka', 'hand_r'),
    (held_binoculars, 'Field Binoculars', 'hand_l'),
    (held_medkit_case, 'Field Medkit Case', 'hand_l'),
    (held_wrench_tool, 'Mechanic Spanner Wrench', 'hand_r'),
]


def ww2_extra_presets(preset_fn):
    """Build 12 named Synty POLYGON War Pack-benchmarked WW2 presets w/ heroic proportions."""
    return [
        # ---- Allied Frontline & Airborne ----
        preset_fn('ww2', 'ww2_paratrooper', 'Airborne Paratrooper', 'Pistol_Idle_Loop',
                  {'skin': '#d8a67e', 'hair': '#3a281d', 'primary': '#6e6a4f', 'secondary': '#4f4432',
                   'accent': '#c89b44', 'metal': '#464d54', 'eye': '#2a3d52'},
                  body='body_athletic', head='head_hero', hair='hair_short_part',
                  torso='torso_ww2_paratrooper_smock', legs='legs_ww2_jump_trousers',
                  headwear='headwear_m1_helmet', back='back_ww2_parachute_pack',
                  right='held_smg', height=1.01, legRatio=0.91, headScale=1.10,
                  shoulderWidth=1.28, torsoBulk=1.20, limbThickness=1.14, footScale=1.16,
                  faceJaw=0.45, faceBrow=-0.25, faceSmile=0.15),
        preset_fn('ww2', 'ww2_medic', 'Combat Medic', 'Idle_Loop',
                  {'skin': '#ecc8aa', 'hair': '#5c3c24', 'primary': '#586246', 'secondary': '#7b6c4e',
                   'accent': '#b8322c', 'metal': '#e6e4dc', 'eye': '#2e5d8c'},
                  body='body_athletic', head='head_cheerful', hair='hair_short_part',
                  torso='torso_ww2_medic_tunic', legs='legs_ww2_field_trousers',
                  headwear='headwear_m1_helmet', back='back_ww2_medic_satchel',
                  left='held_medkit_case', height=0.98, legRatio=0.92, headScale=1.08,
                  shoulderWidth=1.16, torsoBulk=1.10, limbThickness=1.06, footScale=1.10,
                  faceJaw=-0.10, faceBrow=0.20, faceSmile=0.55),
        preset_fn('ww2', 'ww2_commando', 'British Commando', 'Pistol_Idle_Loop',
                  {'skin': '#d8a67e', 'hair': '#4a2e1f', 'primary': '#665b44', 'secondary': '#443a2c',
                   'accent': '#7e262e', 'metal': '#8c949e', 'eye': '#1f2634'},
                  body='body_heavy', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_ww2_paratrooper_smock', legs='legs_ww2_jump_trousers',
                  headwear='headwear_commando_beret', back='back_ww2_field_pack',
                  right='held_smg', height=1.03, legRatio=0.90, headScale=1.04,
                  shoulderWidth=1.28, torsoBulk=1.20, limbThickness=1.14, build=0.18, footScale=1.14,
                  faceJaw=0.55, faceBrow=-0.45, faceSmile=-0.25),
        preset_fn('ww2', 'ww2_tommy', 'Commonwealth Rifleman', 'Ranged_2H_Aiming',
                  {'skin': '#e4b894', 'hair': '#7d4d2c', 'primary': '#75684b', 'secondary': '#5a4e3a',
                   'accent': '#b88c42', 'metal': '#484e54', 'eye': '#346b4c'},
                  body='body_athletic', head='head_mustache', hair='hair_short_part',
                  torso='torso_ww2_field_jacket', legs='legs_ww2_field_trousers',
                  headwear='headwear_brodie_helmet', back='back_ww2_field_pack',
                  right='held_rifle', height=1.00, legRatio=0.93, headScale=1.06,
                  shoulderWidth=1.00, torsoBulk=1.00, limbThickness=1.00, footScale=1.12,
                  faceJaw=0.15, faceNose=0.20, faceBrow=0.10, faceSmile=0.25),
        # ---- Specialists & Heavy Units ----
        preset_fn('ww2', 'ww2_pilot', 'Fighter Pilot', 'Pistol_Idle_Loop',
                  {'skin': '#ecc8aa', 'hair': '#b88246', 'primary': '#5a3a26', 'secondary': '#3b2c22',
                   'accent': '#d8cbb2', 'metal': '#9ca4ae', 'eye': '#4888b0'},
                  body='body_athletic', head='head_angular', hair='hair_swept',
                  torso='torso_ww2_bomber_jacket', legs='legs_ww2_officer_breeches',
                  headwear='headwear_pilot_goggles', back='back_ww2_parachute_pack',
                  right='held_pistol', height=1.01, legRatio=0.91, waistScale=0.92, headScale=1.06,
                  shoulderWidth=1.22, torsoBulk=1.14, limbThickness=1.10, footScale=1.12,
                  faceJaw=0.35, faceNose=0.15, faceBrow=-0.10, faceSmile=0.40),
        preset_fn('ww2', 'ww2_sniper', 'Recon Sniper', 'Ranged_2H_Aiming',
                  {'skin': '#bc8358', 'hair': '#25262b', 'primary': '#4d5940', 'secondary': '#3c3b2e',
                   'accent': '#384632', 'metal': '#444b52', 'eye': '#2a3d52'},
                  body='body_slim', head='head_angular', hair='hair_short_part',
                  torso='torso_ww2_paratrooper_smock', legs='legs_ww2_jump_trousers',
                  headwear='headwear_commando_beret', back='back_ww2_field_pack',
                  right='held_sniper_rifle', height=0.99, legRatio=0.94, headScale=1.06,
                  shoulderWidth=1.00, torsoBulk=1.00, limbThickness=1.00, footScale=1.10,
                  faceJaw=-0.25, faceNose=0.25, faceBrow=-0.40, faceSmile=-0.25),
        preset_fn('ww2', 'ww2_radioman', 'Signal Radioman', 'Idle_Loop',
                  {'skin': '#945d3b', 'hair': '#22242a', 'primary': '#586246', 'secondary': '#827354',
                   'accent': '#c49642', 'metal': '#505860', 'eye': '#2c4b66'},
                  body='body_athletic', head='head_hero', hair='hair_short_part',
                  torso='torso_ww2_field_jacket', legs='legs_ww2_field_trousers',
                  headwear='headwear_m1_helmet', back='back_ww2_radio_pack',
                  left='held_binoculars', height=0.97, legRatio=0.92, waistScale=0.94, headScale=1.08,
                  shoulderWidth=1.16, torsoBulk=1.08, limbThickness=1.06, footScale=1.10,
                  faceJaw=-0.20, faceNose=0.20, faceBrow=0.15, faceSmile=0.45),
        preset_fn('ww2', 'ww2_antitank', 'Anti-Tank Gunner', 'Ranged_2H_Aiming',
                  {'skin': '#d8a67e', 'hair': '#443226', 'primary': '#545c58', 'secondary': '#3a342e',
                   'accent': '#c49a3c', 'metal': '#4a525a', 'eye': '#1f2634'},
                  body='body_athletic', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_ww2_winter_greatcoat', legs='legs_ww2_winter_boots',
                  headwear='headwear_stahlhelm', right='held_bazooka',
                  height=1.04, legRatio=0.92, headScale=1.06,
                  shoulderWidth=1.02, torsoBulk=1.02, limbThickness=1.00, footScale=1.14,
                  faceJaw=0.60, faceBrow=-0.50, faceSmile=-0.30),
        # ---- Winter Front, Opposing Forces & Home Front ----
        preset_fn('ww2', 'ww2_winter_trooper', 'Winter Front Trooper', 'Ranged_2H_Aiming',
                  {'skin': '#ecc8aa', 'hair': '#6e4e34', 'primary': '#7a725e', 'secondary': '#4a3d30',
                   'accent': '#a63830', 'metal': '#525a62', 'eye': '#2e5d8c'},
                  body='body_athletic', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_ww2_winter_greatcoat', legs='legs_ww2_winter_boots',
                  headwear='headwear_ushanka_cap', back='back_ww2_field_pack',
                  right='held_rifle', height=1.03, legRatio=0.92, headScale=1.08,
                  shoulderWidth=1.00, torsoBulk=1.00, limbThickness=1.00, footScale=1.12,
                  faceJaw=0.45, faceNose=0.30, faceBrow=-0.30),
        preset_fn('ww2', 'ww2_axis_infantry', 'Storm Infantry', 'Pistol_Idle_Loop',
                  {'skin': '#e4b894', 'hair': '#8c6e46', 'primary': '#565f5a', 'secondary': '#332e2a',
                   'accent': '#8d3e34', 'metal': '#4e565e', 'eye': '#2e5d8c'},
                  body='body_athletic', head='head_angular', hair='hair_short_part',
                  torso='torso_ww2_field_jacket', legs='legs_ww2_officer_breeches',
                  headwear='headwear_stahlhelm', right='held_smg',
                  height=1.02, legRatio=0.91, headScale=1.06,
                  shoulderWidth=1.20, torsoBulk=1.14, limbThickness=1.10, footScale=1.12,
                  faceJaw=0.45, faceNose=0.25, faceBrow=-0.55, faceSmile=-0.35),
        preset_fn('ww2', 'ww2_field_nurse', 'Field Nurse', 'Idle_Loop',
                  {'skin': '#f0ceb2', 'hair': '#a8522e', 'primary': '#425874', 'secondary': '#e8e4d8',
                   'accent': '#b8322c', 'metal': '#e6e4dc', 'eye': '#346b4c'},
                  body='body_slim', head='head_cheerful', hair='hair_bob',
                  torso='torso_ww2_nurse_uniform', legs='legs_ww2_nurse_skirt',
                  headwear='headwear_nurse_cap',
                  height=0.94, legRatio=0.94, headScale=1.08,
                  shoulderWidth=1.08, torsoBulk=1.00, waistScale=0.88, limbThickness=1.02, footScale=1.08,
                  faceJaw=-0.30, faceNose=-0.25, faceBrow=0.25, faceSmile=0.55),
        preset_fn('ww2', 'ww2_resistance', 'Resistance Partisan', 'Pistol_Idle_Loop',
                  {'skin': '#d8a67e', 'hair': '#2a221e', 'primary': '#3c404a', 'secondary': '#5a3c28',
                   'accent': '#a63434', 'metal': '#5a626a', 'eye': '#63462c'},
                  body='body_slim', head='head_angular', hair='hair_ponytail',
                  torso='torso_ww2_resistance_coat', legs='legs_ww2_jump_trousers',
                  headwear='headwear_commando_beret', right='held_pistol',
                  height=0.96, legRatio=0.93, headScale=1.08,
                  shoulderWidth=1.12, torsoBulk=1.04, waistScale=0.90, limbThickness=1.04, footScale=1.10,
                  faceJaw=-0.35, faceNose=-0.15, faceBrow=-0.35, faceSmile=-0.15),
    ]
