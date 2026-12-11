"""Medieval character expansion pack: modular court, combat, frontier, and townfolk outfits,
legs, headwear, back gear, held weapons/props, and 12 named character presets.

Benchmarked against Synty POLYGON Fantasy Kingdom and POLYGON Knights while obeying every
RUN Chisel UAL1 joint, clearance, and per-slot triangle ceiling:
  torso <= 516 | legs <= 420 | headwear <= 166 (hides_hair=True) | back <= 134 | held <= 400.
"""

import math
import numpy as np
from mathutils import Matrix
import polykit as pk
from polykit import X, Y, Z, V
from softkit import decal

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


def _torso_plate(part, body, height, index, grow, width, tall, depth, region, **options):
    center, normal, _ = pk.facet(pk.torso_ring(body, height, grow), index)
    with part.skinned(pk.SKIN_TORSO), part.anchored(pk.facet(pk.torso_ring(body, height), index)[0]):
        return part.plate(center, normal, Y, width, tall, depth, region, **options)


def _hat_hair(part, shape=ENVELOPE, *, temple=-0.024, side=-0.044, back=-0.132):
    pk.head_shell(part, 'hair', 0.011, front=BROW + 0.028, temple=BROW + temple, side=BROW + side, back=BROW + back,
                  top_lift=0.0, ao=-0.04, shape=shape)


def _split_front_flaps(part, body, *, y_top=1.148, y_mid=1.035, y_bot=0.915, x_in=0.016, x_out=0.094,
                       region='primary', hem_region='accent', inner_region='secondary'):
    """Split left/right hanging front tasset/coat flaps using skirt_skin so every leg clip clears."""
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
                  band_regions=[region, hem_region], band_ao=[0.04, 0.08],
                  two_sided=True, thickness=0.004, inner_region=inner_region, inner_ao=-0.20)


# --------------------------------------------------------------------------
# 6 New Modular Medieval Torsos (all <= 516 tris)
# --------------------------------------------------------------------------

def _gloved_hand(part, body, region='secondary', grow=0.003):
    """Crisp 4-sided chiseled Synty gloved hand matching UAL1 finger bones."""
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


def _asym_arm_ring(body, index, *, top, under, front, back, dy=0.0):
    base = pk.arm_ring(body, index, 0.0)
    cy = sum(p.y for p in base) / len(base)
    cz = sum(p.z for p in base) / len(base)
    out = []
    for p in base:
        vy, vz = p.y - cy, p.z - cz
        ln = math.hypot(vy, vz) or 1.0
        uy, uz = vy / ln, vz / ln
        out.append(V(p.x, p.y + (top if uy >= 0 else under) * uy + dy, p.z + (front if uz >= 0 else back) * uz))
    return out


def _asym_pauldron(part, body, region, trim_region, *, outer=0.038, under=0.010, front=0.038, back=0.038, start_idx=0.82, end_idx=1.60):
    r0 = _asym_arm_ring(body, start_idx, top=outer * 0.86, under=under, front=front * 0.90, back=back * 0.90, dy=0.005)
    r1 = _asym_arm_ring(body, 1.22, top=outer * 1.05, under=under + 0.002, front=front * 1.04, back=back * 1.04, dy=0.005)
    r2 = _asym_arm_ring(body, end_idx, top=outer * 0.90, under=under + 0.002, front=front * 0.88, back=back * 0.88, dy=0.002)
    with part.skinned(SKIN_PAULDRON_L):
        part.loft([r0, r1, r2], region, cap_start=False, cap_end=True,
                  band_regions=[region, trim_region], band_ao=[0.12, 0.06])


def torso_medieval_royal_coat(part, body):
    """King / Lord belted royal surcoat with jaw-high fur collar, squared gold pauldrons, royal leather gloves & split tails."""
    part.covers = ['chest', 'upperarm', 'forearm', 'hand', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('belt', 0.018, {'y': 1.142, 'front': 0.008, 'back': 0.007}),
        ('waist', 0.015, {'front': 0.004}),
        ('ribs', 0.020, {'front': 0.012}),
        ('chest', 0.026, {'front': 0.016}),
        ('shoulder', 0.022, {'front': 0.008}),
        ('neck_base', 0.016),
        ('neck_base', 0.030, {'y': neck + 0.070, 'widen': 0.024, 'front': 0.014, 'back': 0.024, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'primary', 'primary', 'primary', 'secondary', 'accent'],
        band_ao=[-0.08, 0.0, 0.04, 0.06, 0.04, 0.12])
    _front_strip(part, body, [(1.148, 0.044, 0.034), (1.240, 0.040, 0.032), (1.360, 0.044, 0.044),
                              (body.torso['chest'].y, 0.048, 0.052)], 'accent', ao=0.07)
    _torso_plate(part, body, 1.415, 2, 0.056, 0.048, 0.048, 0.012, 'primary', shrink=0.68, ao=0.06)
    _belt(part, body, 1.158, 0.018, 0.044, 'secondary', bulge=0.008, ao=-0.06)
    _torso_plate(part, body, 1.158, 2, 0.033, 0.056, 0.046, 0.014, 'accent', ao=0.09)
    _split_front_flaps(part, body, y_top=1.148, y_mid=1.045, y_bot=0.940, x_in=0.015, x_out=0.098,
                       region='primary', hem_region='accent', inner_region='secondary')
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.009), (2, 0.015), (3, 0.010), (4, 0.012), (5.5, 0.016), (6.0, 0.012)],
                   'primary', armhole=armhole, cap_end=True,
                   band_regions=['secondary', 'primary', 'primary', 'accent', 'accent'],
                   band_ao=[0.06, 0.02, -0.02, 0.08, 0.06])
        _asym_pauldron(part, body, 'secondary', 'accent', outer=0.042, under=0.010, front=0.040, back=0.040, start_idx=0.80, end_idx=1.60)
        _gloved_hand(part, body, 'secondary', grow=0.003)


def torso_medieval_noble_bodice(part, body):
    """Queen / Princess court corset bodice with royal jeweled collar ruff, puffed Renaissance sleeves & flared peplum."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('belt', 0.013, {'y': 1.140}),
        ('waist', 0.010),
        ('ribs', 0.015, {'front': 0.009}),
        ('chest', 0.018, {'front': 0.012}),
        ('shoulder', 0.016),
        ('neck_base', 0.012),
        ('neck_base', 0.026, {'y': neck + 0.080, 'widen': 0.026, 'back': 0.036, 'front': 0.010, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['accent', 'primary', 'primary', 'primary', 'primary', 'accent'],
        band_ao=[-0.04, 0.02, 0.06, 0.06, 0.04, 0.14])
    _front_strip(part, body, [(1.148, 0.042, 0.023), (1.235, 0.040, 0.027), (1.355, 0.048, 0.037),
                              (1.460, 0.054, 0.041)], 'secondary', ao=0.05)
    _torso_plate(part, body, 1.452, 2, 0.043, 0.112, 0.018, 0.008, 'accent', shrink=0.84, ao=0.09)
    _torso_plate(part, body, 1.410, 2, 0.045, 0.034, 0.038, 0.010, 'accent', shrink=0.60, ao=0.10)
    _belt(part, body, 1.152, 0.013, 0.030, 'accent', bulge=0.006, ao=0.06)
    _split_front_flaps(part, body, y_top=1.148, y_mid=1.088, y_bot=1.032, x_in=0.018, x_out=0.088,
                       region='primary', hem_region='accent', inner_region='secondary')
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.012), (1, 0.035), (2, 0.033), (2.75, 0.013), (3, 0.010), (4, 0.011),
                                (5.4, 0.012), (6.0, 0.012), (6.0, 0.000, 0.654)], 'primary', armhole=armhole,
                   band_regions=['primary', 'primary', 'accent', 'secondary', 'secondary', 'secondary', 'accent', 'secondary'],
                   band_ao=[0.08, 0.12, 0.06, -0.02, -0.02, 0.0, 0.08, -0.20])


def torso_medieval_ranger_jerkin(part, body):
    """Ranger / Archer quilted leather scout jerkin with tall cowl mantle, asymmetric leather pauldron, archer gloves & bracers."""
    part.covers = ['chest', 'upperarm', 'forearm', 'hand', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('belt', 0.016, {'y': 1.142}),
        ('waist', 0.015),
        ('ribs', 0.020, {'front': 0.007}),
        ('chest', 0.024, {'front': 0.010}),
        ('shoulder', 0.022),
        ('neck_base', 0.016),
        ('neck_base', 0.032, {'y': neck + 0.084, 'widen': 0.026, 'front': 0.018, 'back': 0.034, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'primary', 'primary', 'secondary', 'secondary', 'primary'],
        band_ao=[-0.06, 0.0, 0.04, 0.04, 0.02, 0.08])
    strap_rows = [(1.195, -0.020, -0.052, 0.033), (1.345, 0.016, -0.018, 0.040), (1.475, 0.048, 0.014, 0.044)]
    s_rings = [[pk.torso_point(body, h, xl, g), pk.torso_point(body, h, xr, g)] for h, xl, xr, g in strap_rows]
    s_refs = [[pk.torso_point(body, h, xl), pk.torso_point(body, h, xr)] for h, xl, xr, _ in strap_rows]
    with part.skinned(pk.SKIN_TORSO):
        part.loft(s_rings, 'secondary', refs=s_refs, closed=False, toward=Z, ao=-0.06)
    _torso_plate(part, body, 1.385, 2, 0.045, 0.032, 0.028, 0.009, 'accent', shrink=0.72, ao=0.08)
    _belt(part, body, 1.156, 0.017, 0.042, 'secondary', bulge=0.008, ao=-0.06)
    _torso_plate(part, body, 1.156, 2, 0.032, 0.046, 0.040, 0.012, 'accent', ao=0.08)
    _split_front_flaps(part, body, y_top=1.148, y_mid=1.036, y_bot=0.920, x_in=0.018, x_out=0.094,
                       region='primary', hem_region='accent', inner_region='secondary')
    # Asymmetric single left sculpted leather archer shoulder guard!
    _asym_pauldron(part, body, 'secondary', 'accent', outer=0.042, under=0.010, front=0.040, back=0.040, start_idx=0.80, end_idx=1.60)
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.012), (2, 0.020), (3, 0.011), (4, 0.014), (5.3, 0.020), (6.0, 0.013)],
                   'primary', armhole=armhole, cap_end=True,
                   band_regions=['primary', 'primary', 'secondary', 'secondary', 'accent'],
                   band_ao=[0.04, -0.02, -0.04, 0.04, 0.08])
        _gloved_hand(part, body, 'secondary', grow=0.003)


def torso_medieval_wizard_robe(part, body):
    """Arcane Wizard / Scholar belted robe top with gold rune stole, high flared arcane collar, and dramatic bell sleeves."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('belt', 0.017, {'y': 1.140}),
        ('waist', 0.016),
        ('ribs', 0.020, {'front': 0.008}),
        ('chest', 0.024, {'front': 0.011}),
        ('shoulder', 0.025, {'front': 0.008, 'back': 0.012}),
        ('neck_base', 0.018),
        ('neck_base', 0.034, {'y': neck + 0.086, 'widen': 0.034, 'front': 0.014, 'back': 0.044, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['primary', 'primary', 'primary', 'primary', 'secondary', 'accent'],
        band_ao=[-0.04, 0.0, 0.03, 0.04, 0.05, 0.14])
    _front_strip(part, body, [(1.146, 0.038, 0.031), (1.235, 0.036, 0.032), (1.355, 0.038, 0.040),
                              (body.torso['chest'].y, 0.042, 0.046)], 'accent', ao=0.08)
    _torso_plate(part, body, 1.430, 2, 0.050, 0.040, 0.040, 0.012, 'eye', shrink=0.58, ao=0.12)
    _belt(part, body, 1.156, 0.018, 0.038, 'accent', bulge=0.007, ao=0.06)
    _split_front_flaps(part, body, y_top=1.148, y_mid=1.028, y_bot=0.900, x_in=0.014, x_out=0.082,
                       region='primary', hem_region='accent', inner_region='secondary')
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.012), (1, 0.022), (2, 0.020), (3, 0.016), (4, 0.020), (5.55, 0.030),
                                (6.0, 0.013), (6.0, 0.000, 0.654)], 'primary', armhole=armhole,
                   band_regions=['primary', 'primary', 'primary', 'primary', 'primary', 'accent', 'secondary'],
                   band_ao=[0.06, 0.02, 0.0, 0.02, 0.08, 0.10, -0.22])


def torso_medieval_peasant_shirt(part, body):
    """Villager / Tavern Peasant laced vest over open-collar rolled-sleeve linen shirt (exposed forearms!)."""
    part.covers = ['chest', 'upperarm', 'legs_waist']
    armhole = _torso_stack(part, body, [
        ('belt', 0.014, {'y': 1.140}),
        ('waist', 0.013),
        ('ribs', 0.014, {'front': 0.004}),
        ('chest', 0.015, {'front': 0.006}),
        ('shoulder', 0.013),
        ('neck_base', 0.007),
    ], 'secondary', sleeves=True,
        band_regions=['secondary', 'secondary', 'secondary', 'primary', 'primary'],
        band_ao=[-0.06, 0.0, 0.04, 0.05, 0.04])
    # Open linen chest shirt placket + crisp horizontal lace ties (Synty Fantasy Kingdom tavern keeper!).
    _front_strip(part, body, [(1.152, 0.040, 0.024), (1.240, 0.038, 0.025), (1.360, 0.042, 0.029),
                              (1.480, 0.044, 0.031)], 'primary', ao=0.05)
    for ly in (1.31, 1.38, 1.44):
        _torso_plate(part, body, ly, 2, 0.033, 0.054, 0.010, 0.005, 'accent', shrink=0.86, ao=0.04)
    _belt(part, body, 1.154, 0.015, 0.038, 'secondary', bulge=0.007, ao=-0.08)
    _torso_plate(part, body, 1.154, 2, 0.028, 0.040, 0.034, 0.010, 'metal', ao=0.06)
    _split_front_flaps(part, body, y_top=1.146, y_mid=1.084, y_bot=1.028, x_in=0.020, x_out=0.090,
                       region='secondary', hem_region='primary', inner_region='secondary')
    with part.mirrored():
        # Rolled linen sleeves ending cleanly proximal to the elbow hinge (2.94) so bare forearms flex cleanly!
        _arm_stack(part, body, [(0, 0.010), (1, 0.013), (2.0, 0.012), (2.82, 0.015), (2.94, 0.017),
                                (2.94, 0.001), (2.78, 0.001)], 'primary', armhole=armhole,
                   band_regions=['primary', 'primary', 'primary', 'accent', 'primary', 'primary'],
                   band_ao=[0.04, 0.02, 0.0, 0.06, -0.18, -0.18])


def torso_medieval_rogue_vest(part, body):
    """Shadow Rogue / Brigand jaw-high stealth cowl scarf, buckled doublet, dark leather shoulder caps & stealth gloves."""
    part.covers = ['chest', 'upperarm', 'forearm', 'hand', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('belt', 0.015, {'y': 1.140}),
        ('waist', 0.014),
        ('ribs', 0.019, {'front': 0.008}),
        ('chest', 0.023, {'front': 0.011}),
        ('shoulder', 0.021),
        ('neck_base', 0.017),
        ('neck_base', 0.032, {'y': neck + 0.086, 'widen': 0.026, 'front': 0.022, 'back': 0.028, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'primary', 'primary', 'primary', 'secondary', 'primary'],
        band_ao=[-0.08, -0.02, 0.02, 0.04, 0.02, 0.08])
    for sy in (1.29, 1.38, 1.46):
        _torso_plate(part, body, sy, 2, 0.041, 0.088, 0.016, 0.006, 'secondary', shrink=0.88, ao=-0.04)
        _torso_plate(part, body, sy, 2, 0.047, 0.022, 0.020, 0.006, 'metal', shrink=0.78, ao=0.09)
    _belt(part, body, 1.154, 0.017, 0.044, 'secondary', bulge=0.008, ao=-0.08)
    _torso_plate(part, body, 1.154, 2, 0.032, 0.046, 0.038, 0.012, 'metal', ao=0.08)
    _split_front_flaps(part, body, y_top=1.146, y_mid=1.032, y_bot=0.918, x_in=0.020, x_out=0.092,
                       region='primary', hem_region='secondary', inner_region='secondary')
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.011), (2, 0.019), (3, 0.010), (4, 0.015), (5.3, 0.020), (6.0, 0.013)],
                   'primary', armhole=armhole, cap_end=True,
                   band_regions=['primary', 'primary', 'secondary', 'metal', 'accent'],
                   band_ao=[0.02, -0.02, -0.04, 0.08, 0.06])
        _asym_pauldron(part, body, 'secondary', 'primary', outer=0.038, under=0.009, front=0.036, back=0.036, start_idx=0.82, end_idx=1.56)
        _gloved_hand(part, body, 'secondary', grow=0.003)


# --------------------------------------------------------------------------
# 3 New Modular Medieval Legs (all <= 420 tris)
# --------------------------------------------------------------------------

def legs_medieval_robe_skirt(part, body):
    """Full-length faceted court gown / arcane wizard robe skirt with fitted shoes & inner legs."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'primary', ao=-0.04)
    # Full flared court/wizard robe skirt split cleanly down front/back seams with skirt_cell_skins
    # so legs never poke through during Walk_Loop, Jog_Fwd_Loop, or Sitting_Idle_Loop!
    skirt_rings = pk.skirt_tail_rings(body, [
        {'y': 1.156, 'clearance': 0.006, 'back_x': 0.003, 'front_x': 0.003},
        {'y': 0.920, 'clearance': 0.014, 'back_x': 0.004, 'front_x': 0.004, 'front_pad': 0.032, 'back_pad': 0.024},
        {'y': 0.600, 'clearance': 0.024, 'back_x': 0.005, 'front_x': 0.005, 'front_pad': 0.044, 'back_pad': 0.032},
        {'y': 0.325, 'clearance': 0.034, 'back_x': 0.006, 'front_x': 0.006, 'front_pad': 0.038, 'back_pad': 0.034},
    ], two_sided_margin=0.005)
    skirt_cells = pk.skirt_cell_skins([1.0, 0.06, 0.0, 0.0], [1.0, 0.88, 0.0, 0.0], [1.0, 0.06, 0.0, 0.0],
                                      calf_shares=[0.0, 0.0, 0.62, 1.0])
    with part.mirrored():
        part.loft(skirt_rings, 'primary', cell_skins=skirt_cells, closed=False,
                  band_regions=['primary', 'primary', 'accent'], band_ao=[0.02, 0.04, 0.08],
                  two_sided=True, thickness=0.004, inner_region='secondary', inner_ao=-0.20)
        # Clean inner ankle/shin shaft + sleek court slippers (satisfies ankleIn & knee ring audits cleanly!).
        _leg_stack(part, body, [(0, 0.004), (2, 0.005), (3, 0.005), (5, 0.006), (6, 0.007), (7, 0.007)],
                   'secondary', band_ao=[-0.12, -0.10, -0.10, -0.08, -0.06])
        pk.build_foot(part, body, 'secondary', grow=0.010, sole=0.014, sole_region='accent', top=0.92, ao=-0.04)


def legs_medieval_ranger_boots(part, body):
    """Strapped leather ranger leggings & tall turned-cuff frontier boots."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', ao=-0.04)
    with part.mirrored():
        _leg_stack(part, body, [(0, CLOTH), (1, 0.010), (2, 0.010), (2.75, 0.012), (2.95, 0.018),
                                (3.65, 0.018), (5, 0.015), (6, 0.014), (7, 0.011)], 'secondary',
                   band_regions=['secondary', 'primary', 'accent', 'secondary', 'secondary', 'secondary', 'accent', 'secondary'],
                   band_ao=[0.04, 0.04, 0.06, -0.16, 0.08, -0.04, 0.05, -0.08])
        pk.build_foot(part, body, 'secondary', grow=0.014, sole=0.018, sole_region='metal', top=1.04, ao=-0.06)


def legs_medieval_royal_hose(part, body):
    """Puffed noble hose with gold-trimmed knee bands & buckled court riding boots."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'primary', ao=-0.02)
    with part.mirrored():
        _leg_stack(part, body, [(0, 0.008), (1, 0.011), (2, 0.010), (3.10, 0.011), (3.30, 0.021),
                                (3.95, 0.018), (5, 0.015), (6, 0.014), (7, 0.011)], 'primary',
                   band_regions=['primary', 'accent', 'primary', 'accent', 'secondary', 'secondary', 'secondary', 'secondary'],
                   band_ao=[0.06, 0.08, 0.02, 0.09, 0.06, -0.04, -0.06, -0.08])
        pk.build_foot(part, body, 'secondary', grow=0.013, sole=0.016, sole_region='accent', top=1.02, ao=-0.04)


# --------------------------------------------------------------------------
# 6 New Modular Medieval Headwear (all <= 166 tris, hides_hair=True)
# --------------------------------------------------------------------------

def _crown_point(part, point, centre, height, *, width=0.022, lean=0.012, bead=None):
    """One crown point on a band vertex: a flat spike that leans out, with an optional bead on the tip."""
    outward = V(point.x - centre.x, 0.0, point.z - centre.z).normalized()
    tip = point + outward * lean + Y * height
    part.loft([pk.ring(point - Y * 0.006, Y.cross(outward), outward, width, 0.008, 4)], 'accent', tip_end=tip, ao=0.14)
    if bead:
        part.loft([pk.ring(tip, X, Z, 0.011, 0.011, 4)], bead, tip_start=tip - Y * 0.011, tip_end=tip + Y * 0.011, ao=0.16)
    return tip


def headwear_royal_crown(part, shape=ENVELOPE):
    """Royal gold crown over court hair (King / Queen): a flared band, eight points, a front cross, and gems."""
    part.skin = pk.SKIN_HEAD
    _hat_hair(part, shape, temple=-0.036, side=-0.082, back=-0.142)
    base_y = BROW + 0.018
    band_hi = base_y + 0.040
    ring_lo = pk.head_ring(shape, base_y, 0.018)
    ring_hi = pk.head_ring(shape, band_hi, 0.028)
    part.loft([ring_lo, ring_hi], 'accent', band_ao=[0.10])
    centre = V(0.0, band_hi, pk.HEAD_Z)
    for col, height in ((0, 0.050), (1, 0.058), (2, 0.058), (3, 0.050), (4, 0.044), (5, 0.050), (6, 0.050), (7, 0.044)):
        _crown_point(part, ring_hi[col], centre, height, bead='primary' if col in (1, 2) else None)
    # Front cross above the band, a large front gem, and one gem on each temple side.
    front_z = pk.head_front_z(shape, band_hi, 0.028)
    part.box(V(0.0, band_hi + 0.038, front_z), (0.014, 0.080, 0.012), 'accent', ao=0.14)
    part.box(V(0.0, band_hi + 0.054, front_z), (0.044, 0.014, 0.012), 'accent', ao=0.14)
    decal(part, V(0.0, base_y + 0.020, pk.head_front_z(shape, base_y + 0.020, 0.023)), Z, V(1, 1, 0), 0.026, 0.026, 'primary',
          ao=0.12, lift=0.004)
    for a, b in ((0, 1), (2, 3)):
        middle = (ring_lo[a] + ring_lo[b] + ring_hi[a] + ring_hi[b]) / 4
        outward = V(middle.x, 0.0, middle.z - pk.HEAD_Z).normalized()
        decal(part, middle, outward, Y, 0.020, 0.020, 'primary', ao=0.12, lift=0.004)


def headwear_wizard_hat(part, shape=ENVELOPE):
    """Wide-brimmed pointed wizard hat with gold buckle band and bent arcane spire."""
    part.skin = pk.SKIN_HEAD
    _hat_hair(part, shape, temple=-0.036, side=-0.096, back=-0.160)
    rim_y = BROW + 0.016
    # Wide sweeping octagonal wizard brim + gold hatband.
    part.loft([
        pk.head_ring(shape, rim_y - 0.022, 0.145),
        pk.head_ring(shape, rim_y + 0.006, 0.026),
        pk.head_ring(shape, rim_y + 0.040, 0.024),
    ], 'primary', band_regions=['primary', 'accent'], band_ao=[0.04, 0.09],
        two_sided=True, thickness=0.004, inner_region='secondary', inner_ao=-0.22)
    # Iconic 3-stage bent & drooping faceted wizard cone spire!
    c0 = pk.head_ring(shape, rim_y + 0.038, 0.023)
    c1 = pk.ring(V(0.0, rim_y + 0.150, pk.HEAD_Z - 0.012), X, Z, 0.072, 0.074, 8, phase=math.pi / 8)
    c2 = pk.ring(V(0.014, rim_y + 0.255, pk.HEAD_Z - 0.048), X, Z, 0.038, 0.040, 8, phase=math.pi / 8)
    tip = V(0.032, rim_y + 0.340, pk.HEAD_Z - 0.118)
    part.loft([c0, c1, c2], 'primary', tip_end=tip, band_ao=[0.04, 0.06, 0.08])


def headwear_ranger_hood(part, shape=ENVELOPE):
    """Deep Synty pointed medieval ranger / assassin cowl hood with gold trim border."""
    part.skin = pk.SKIN_HEAD
    _hat_hair(part, shape, temple=-0.024, side=-0.056, back=-0.112)
    # Overhanging cowl shell enclosing skull and framing the face with a subtle brow shadow peak.
    pk.head_shell(part, 'primary', 0.028, front=BROW - 0.006, temple=BROW - 0.068, side=BROW - 0.140,
                  back=BROW - 0.178, top_lift=0.040, flare=0.016, shape=shape, ao=0.04)
    # Contrasting front hood rim trim arching over the brow and cheeks.
    r_front = pk.head_ring(shape, BROW - 0.004, 0.032)
    r_hi = pk.head_ring(shape, BROW + 0.024, 0.034)
    part.loft([[r_front[0], r_front[1], r_front[2], r_front[3]],
               [r_hi[0], r_hi[1], r_hi[2], r_hi[3]]],
              'accent', closed=False, toward=Z, ao=0.08)
    # Trailing pointed medieval hood tail sweeping back cleanly behind the crown!
    bz = pk.HEAD_Z - (shape['upper'][2] + 0.026) * pk.HEAD_PLANE
    part.prism(V(0.0, pk.HEAD_Y['upper'] + 0.016, bz + 0.024),
               V(0.0, pk.HEAD_Y['cheek'] - 0.024, bz - 0.125),
               0.062, 0.010, 4, 'primary', up=Y, cap_start=False, ao=-0.04)


def headwear_jester_cap(part, shape=ENVELOPE):
    """Pied medieval court jester hood with 3 drooping belled horns (Synty Fantasy Kingdom Jester!)."""
    part.skin = pk.SKIN_HEAD
    pk.head_shell(part, 'primary', 0.018, front=BROW + 0.006, temple=BROW - 0.044, side=BROW - 0.112,
                  back=BROW - 0.156, top_lift=0.014, shape=shape, ao=0.04)
    # Contrasting forehead trim band.
    part.loft([pk.head_ring(shape, BROW + 0.006, 0.021), pk.head_ring(shape, BROW + 0.030, 0.021)],
              'accent', band_ao=[0.08])
    top = pk.HEAD_Y['crown'] + 0.018
    # Twin side floppy jester horns (mirrored) + faceted gold bells at tips!
    with part.mirrored():
        p_side = [V(0.048, top - 0.008, pk.HEAD_Z + 0.008),
                  V(0.135, top + 0.048, pk.HEAD_Z + 0.018),
                  V(0.205, top - 0.018, pk.HEAD_Z + 0.028)]
        part.tube(p_side, [0.036, 0.028, 0.012], 4, 'primary', band_regions=['primary', 'accent'],
                  up=Z, cap_start=False, cap_end=False, ao=0.06)
        part.box(p_side[-1] + V(0.008, -0.012, 0.0), (0.030, 0.030, 0.030), 'accent', taper=0.72, ao=0.12)
    # Center-rear jester horn curving back + gold bell!
    p_back = [V(0.0, top, pk.HEAD_Z - 0.024),
              V(0.0, top + 0.064, pk.HEAD_Z - 0.095),
              V(0.0, top + 0.004, pk.HEAD_Z - 0.165)]
    part.tube(p_back, [0.034, 0.026, 0.012], 4, 'accent', band_regions=['accent', 'primary'],
              up=X, cap_start=False, cap_end=False, ao=0.08)
    part.box(p_back[-1] + V(0.0, -0.014, -0.006), (0.030, 0.030, 0.030), 'accent', taper=0.72, ao=0.12)


def headwear_sallet_helm(part, shape=ENVELOPE):
    """Open-face Gothic sallet / halberdier steel war helm with sleek brass dorsal comb & brow trim."""
    part.skin = pk.SKIN_HEAD
    _hat_hair(part, shape, temple=-0.028, side=-0.064, back=-0.128)
    rim = BROW - 0.006
    # Arched steel dome + swept lobster-tail rear neck flare.
    pk.head_shell(part, 'metal', 0.026, front=rim + 0.010, temple=rim - 0.026, side=rim - 0.062,
                  back=rim - 0.088, top_lift=0.044, flare=0.028, shape=shape, ao=0.06)
    # Sleek Gothic dorsal brass ridge nestled cleanly along the crown + compact crest finial!
    part.box(V(0.0, pk.HEAD_Y['crown'] + 0.036, pk.HEAD_Z - 0.006), (0.020, 0.026, 0.132),
             'accent', taper=(0.48, 0.72), ao=0.10)
    part.lathe([(0.018, pk.HEAD_Y['crown'] + 0.046), (0.004, pk.HEAD_Y['crown'] + 0.086)], 5, 'accent', ao=0.12)
    # Flush brass brow rim band sitting cleanly proud of the steel front brow.
    fz = pk.head_front_z(shape, rim + 0.012, 0.035)
    part.plate(V(0.0, rim + 0.014, fz), Z, Y, 0.128, 0.022, 0.010, 'accent', shrink=0.78, ao=0.09)


def headwear_noble_circlet(part, shape=ENVELOPE):
    """Long royal swept hair crowned by a gleaming jeweled gold court circlet tiara."""
    part.skin = pk.SKIN_HEAD
    # Flowing long shoulder-length noble hair shell framing the cheeks cleanly (no protruding cap bill!).
    pk.head_shell(part, 'hair', 0.017, front=BROW + 0.002, temple=BROW - 0.108, side=BROW - 0.180,
                  back=BROW - 0.205, top_lift=0.016, flare=0.020, levels=(BROW - 0.112,), shape=shape, ao=0.03)
    # Gleaming gold court circlet tiara + 3 delicate royal tiara peaks & central gemstone!
    cy = BROW + 0.020
    part.loft([pk.head_ring(shape, cy, 0.021), pk.head_ring(shape, cy + 0.020, 0.023)],
              'accent', band_ao=[0.10])
    ring_hi = pk.head_ring(shape, cy + 0.020, 0.023)
    for col, ph in ((1, 0.030), (2, 0.030)):
        p = ring_hi[col]
        part.prism(V(p.x, cy + 0.018, p.z), V(p.x * 1.04, cy + 0.018 + ph, p.z + 0.004),
                   0.014, 0.003, 4, 'accent', up=Z, cap_start=False, ao=0.12)
    fz = pk.head_front_z(shape, cy + 0.016, 0.024)
    part.plate(V(0.0, cy + 0.020, fz), Z, Y, 0.030, 0.034, 0.010, 'primary', shrink=0.50, ao=0.10)


# --------------------------------------------------------------------------
# 3 New Modular Medieval Back Accessories (all <= 134 tris)
# --------------------------------------------------------------------------

def back_medieval_quiver(part, body):
    """Diagonal leather arrow quiver strapped across the back with 3 fletched arrows."""
    top_pt = pk.torso_point(body, 1.545, 0.068, 0.048, 'back')
    bot_pt = pk.torso_point(body, 1.185, -0.045, 0.048, 'back')
    axis = (top_pt - bot_pt).normalized()
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.38, 0.0, 0.0, 'back')):
        # Tapered leather quiver cylinder + brass mouth & base rings.
        part.prism(bot_pt, top_pt, 0.036, 0.052, 6, 'secondary', up=Z, cap_start=True, cap_end=False, ao=-0.04)
        part.prism(top_pt - axis * 0.032, top_pt + axis * 0.008, 0.055, 0.056, 6, 'accent', up=Z,
                   cap_start=False, cap_end=True, ao=0.08)
        # 3 fletched arrow shafts poking proudly over the right shoulder!
        side = axis.cross(Z).normalized()
        for dx, dz, extra in ((-0.020, 0.008, 0.155), (0.002, -0.014, 0.175), (0.022, 0.006, 0.145)):
            a0 = top_pt + side * dx + Z * dz - axis * 0.02
            a1 = a0 + axis * extra
            part.prism(a0, a1, 0.006, 0.005, 4, 'metal', up=Z, cap_start=False, cap_end=True, ao=0.06)
            part.plate(a1 - axis * 0.026, side, axis, 0.030, 0.048, 0.005, 'primary', shrink=0.72, ao=0.08)


def back_medieval_royal_mantle(part, body):
    """Royal mantle: an ermine fur collar with spots, a gold clasp, and a long cape with a gold hem and a coloured lining."""
    columns = [6, 7, 8, 9]
    neck = body.torso['neck_base'].y
    skin_cape = pk.Skin(allowed=('pelvis', 'spine_01', 'spine_02', 'spine_03'))
    _torso_stack(part, body, [
        ('shoulder', 0.044, {'y': 1.535, 'widen': 0.008, 'front': 0.014, 'back': 0.020, 'skin': SKIN_BACK}),
        ('shoulder', 0.044, {'widen': 0.008, 'front': 0.014, 'back': 0.018, 'skin': SKIN_BACK}),
        ('neck_base', 0.028, {'y': neck + 0.032, 'skin': SKIN_NECK}),
    ], 'metal', band_regions=['metal', 'metal'], band_ao=[0.10, 0.14])
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.545, 0.0)):
        part.plate(pk.torso_point(body, 1.545, 0.0, 0.056), Z, Y, 0.072, 0.052, 0.015, 'accent', shrink=0.66, ao=0.10)
    # Ermine spots on the fur collar.
    for index in (0, 1, 3, 4):
        spot, normal, _ = pk.facet(pk.torso_ring(body, 'shoulder', 0.046, y=1.540, widen=0.008, front=0.014, back=0.020), index)
        with part.skinned(SKIN_BACK), part.anchored(pk.facet(pk.torso_ring(body, 'shoulder', 0.0, y=1.540), index)[0]):
            decal(part, spot + Y * 0.012, normal, Y, 0.016, 0.026, 'secondary', ao=-0.12, lift=0.004)
    rows = [
        ('shoulder', 0.052, 1.540, 0.014, 0.016, 0.0),
        ('chest', 0.058, 1.410, 0.022, 0.028, 0.012),
        ('belt', 0.066, 1.110, 0.034, 0.044, 0.018),
        ('hips', 0.076, 0.800, 0.050, 0.062, 0.024),
        ('hips', 0.084, 0.520, 0.064, 0.078, 0.029),
        ('hips', 0.086, 0.420, 0.068, 0.082, 0.030),
    ]
    rings, refs = [], []
    sway_weights = (0.35, -0.65, 0.90, -0.55)
    for key, grow, height, widen, back, fold in rows:
        points = pk.torso_ring(body, key, grow, y=height, widen=widen, back=back)
        base = pk.torso_ring(body, key, 0.0, y=height)
        middle = pk.centroid(points)
        row = []
        for slot, column in enumerate(columns):
            point = points[column]
            outward = V(point.x - middle.x, 0, point.z - middle.z).normalized()
            row.append(point + outward * (fold * sway_weights[slot]))
        rings.append(row)
        refs.append([base[column] for column in columns])
    with part.skinned(skin_cape):
        part.loft(rings, 'secondary', refs=refs, closed=False, toward=-Z,
                  band_regions=['secondary', 'secondary', 'secondary', 'secondary', 'accent'],
                  band_ao=[0.04, 0.02, 0.0, 0.0, 0.10],
                  two_sided=True, thickness=0.005, inner_region='primary', inner_ao=-0.14)


def back_medieval_travel_pack(part, body):
    """Merchant / Alchemist wooden-framed leather rucksack with bedroll & twin glass flasks."""
    anchor = pk.torso_point(body, 1.38, 0.0, 0.0, 'back')
    back_c = pk.torso_point(body, 1.375, 0.0, 0.092, 'back')
    with part.skinned(SKIN_BACK), part.anchored(anchor):
        # Main leather satchel body + flap lid + brass buckle.
        part.box(back_c, (0.240, 0.285, 0.145), 'secondary', taper=0.90, ao=-0.04)
        part.box(back_c + V(0.0, 0.088, -0.012), (0.248, 0.095, 0.155), 'secondary', bevel=0.014, ao=0.04)
        part.plate(back_c + V(0.0, 0.038, -0.082), -Z, Y, 0.044, 0.036, 0.012, 'accent', shrink=0.76, ao=0.09)
        # Rolled woven travel blanket lashed across the top!
        part.prism(back_c + V(-0.148, 0.176, 0.008), back_c + V(0.148, 0.176, 0.008),
                   0.056, 0.056, 6, 'primary', up=Y, cap_start=True, cap_end=True, ao=0.06)
        # Twin glowing alchemist potion vials strapped to left & right sides!
        for side in (-1, 1):
            vx = side * 0.142
            part.prism(back_c + V(vx, -0.058, -0.010), back_c + V(vx, 0.036, -0.010),
                       0.028, 0.022, 4, 'eye', up=Z, cap_start=True, cap_end=True, ao=0.14)
            part.prism(back_c + V(vx, 0.036, -0.010), back_c + V(vx, 0.062, -0.010),
                       0.012, 0.014, 4, 'accent', up=Z, cap_start=False, cap_end=True, ao=0.06)


# --------------------------------------------------------------------------
# 5 New Medieval Held Weapons & Props (canonical grip frame, <= 400 tris)
# --------------------------------------------------------------------------

def held_halberd(part):
    """Keep Halberdier poleaxe: oak shaft, sweeping steel crescent blade, armor-piercing beak & spear tip."""
    # Straight commanding poleaxe grip (r=0.020 at palm y=0) audited under Sword_Idle & Sword_Attack!
    part.tube([V(0, -0.24, 0), V(0, 0.0, 0), V(0, 0.84, 0)], [0.019, 0.020, 0.020], 6, 'secondary', up=Z, cap_start=True)
    part.lathe([(0.022, -0.245), (0.025, -0.205), (0.020, -0.185)], 6, 'accent', cap_start=True, ao=0.06)
    # Forged brass/steel socket collar.
    part.lathe([(0.024, 0.66), (0.032, 0.70), (0.030, 0.86), (0.022, 0.88)], 6, 'accent', ao=0.08)
    # Top forged steel spear point (+Y).
    part.loft([pk.ring(V(0, 0.87, 0), Z, X, 0.034, 0.015, 4),
               pk.ring(V(0, 1.03, 0), Z, X, 0.024, 0.011, 4)], 'metal', tip_end=V(0, 1.18, 0), ao=0.10)
    # Sweeping crescent axe blade (+Z) — Synty Fantasy Kingdom Halberdier!
    blade_outline = [
        (0.020, 0.82), (0.145, 0.92), (0.215, 0.82), (0.215, 0.69), (0.135, 0.60), (0.020, 0.70),
    ]
    part.slab([V(-0.008, y, z) for z, y in blade_outline], 0.016, 'metal', normal=X, shrink=0.72, back=True, ao=0.08)
    # Rear armor-piercing fluke beak (-Z).
    part.prism(V(0, 0.77, -0.022), V(0, 0.72, -0.170), 0.024, 0.004, 4, 'metal', up=X, cap_start=False, ao=0.06)


def held_wizard_staff(part):
    """Arcane Wizard hardwood staff with gold bands, forked iron crook, and floating glowing crystal."""
    part.tube([V(0, -0.038, 0), V(0, 0.0, 0), V(0, 0.28, 0), V(0, 0.74, 0.016)],
              [0.018, 0.020, 0.020, 0.024], 6, 'secondary', up=Z, cap_start=True, cap_end=True)
    part.lathe([(0.020, 0.048), (0.024, 0.064), (0.020, 0.078)], 6, 'accent', ao=0.06)
    part.lathe([(0.026, 0.66), (0.036, 0.72), (0.028, 0.76)], 6, 'accent', ao=0.10)
    # Twin curved gold-and-iron crescent prongs cradling a glowing arcane gem!
    for side in (-1, 1):
        part.tube([
            V(0, 0.73, 0.016),
            V(side * 0.068, 0.82, 0.020),
            V(side * 0.056, 0.96, 0.018),
            V(side * 0.018, 1.03, 0.016),
        ], [0.016, 0.014, 0.011, 0.006], 4, 'accent', up=Z, cap_start=False, cap_end=True, ao=0.08)
    # Faceted glowing arcane diamond crystal floating inside the crook!
    part.lathe([(0.004, 0.79), (0.046, 0.88), (0.004, 0.98)], 5, 'eye', cap_start=True, cap_end=True, ao=0.22)


# Exact bow-local draw-finger contact (`middle_02_r`) in `Bow_Shoot` / `Bow_Draw_Hold` hold pose
# when `held_recurve_bow` is attached to `hand_l` via `UAL1_RIG.heldSockets.hand_l`.
BOW_REST_NOCK_LOCAL = (0.0, 0.0, -0.055)
BOW_DRAW_NOCK_LOCAL = (-0.0484, 0.0257, -0.5393)


def _recurve_bow_geometry(part, nock_pos, limb_flex=0.0):
    """Build recurve bow + 2-segment taut string with a movable center nock point."""
    # Grip at (0, 0, 0); limbs arch cleanly away in +Z and subtly flex back toward the archer when drawn!
    path = [
        V(0, -0.52 + 0.015 * limb_flex, -0.055 - 0.036 * limb_flex),
        V(0, -0.34, 0.095 - 0.012 * limb_flex),
        V(0, -0.12, 0.036),
        V(0, 0.0, 0.0),
        V(0, 0.12, 0.036),
        V(0, 0.34, 0.095 - 0.012 * limb_flex),
        V(0, 0.52 - 0.015 * limb_flex, -0.055 - 0.036 * limb_flex),
    ]
    radii = [0.009, 0.016, 0.020, 0.022, 0.020, 0.016, 0.009]
    part.tube(path, radii, 5, 'secondary', up=X,
              band_regions=['accent', 'secondary', 'primary', 'primary', 'secondary', 'accent'],
              cap_start=True, cap_end=True, ao=0.04)
    # 2-segment taut bowstring spanning lower nock -> movable center nock -> upper nock.
    bot_nock = V(0, -0.51 + 0.015 * limb_flex, -0.055 - 0.036 * limb_flex)
    top_nock = V(0, 0.51 - 0.015 * limb_flex, -0.055 - 0.036 * limb_flex)
    part.tube([bot_nock, V(*nock_pos), top_nock], [0.004, 0.0055, 0.004], 4, 'metal', up=X,
              band_regions=['metal', 'metal'], cap_start=True, cap_end=True, ao=0.08)


def held_recurve_bow(part):
    """Forest Ranger recurve wooden hunting bow held in hand_l with movable center-nock bowstring."""
    _recurve_bow_geometry(part, BOW_REST_NOCK_LOCAL, limb_flex=0.0)


def finalize_held_recurve_bow(part):
    """Attach `Draw`, `NockX`, `NockY`, `NockZ` morph targets & `Bow_Draw_Hold`/`Bow_Shoot` clips."""
    draw_part = pk.Part('held_recurve_bow')
    _recurve_bow_geometry(draw_part, BOW_DRAW_NOCK_LOCAL, limb_flex=1.0)
    mesh = part.to_mesh(variants={'Draw': draw_part})
    # Identify the center nock ring vertices (near BOW_REST_NOCK_LOCAL) for pure rigid 3-axis tracking!
    pos = mesh.positions
    rx, ry, rz = BOW_REST_NOCK_LOCAL
    dist_to_nock = np.sqrt((pos[:, 0] - rx) ** 2 + (pos[:, 1] - ry) ** 2 + (pos[:, 2] - rz) ** 2)
    nock_mask = dist_to_nock < 0.015
    assert int(nock_mask.sum()) >= 4, f'held_recurve_bow expected >=4 nock vertices, found {int(nock_mask.sum())}'
    for axis_idx, morph_name in enumerate(('NockX', 'NockY', 'NockZ')):
        delta = np.zeros_like(pos, dtype=np.float32)
        delta[nock_mask, axis_idx] = 1.0
        mesh.morphs[morph_name] = delta

    # Embedded glTF morph-weight animations synced to core-rig `Bow_Draw_Hold` (1.60 s) & `Bow_Shoot` (1.10 s)
    hold_times = [0.0, 0.8, 1.6]
    hold_weights = [[1.0, 0.0, 0.0, 0.0], [1.0, 0.0, 0.0, 0.0], [1.0, 0.0, 0.0, 0.0]]
    shoot_dur = 1.1
    shoot_keyframes = [
        (0.00, 1.00),
        (0.18, 1.00),
        (0.25, 0.00),
        (0.30, -0.06),
        (0.36, 0.025),
        (0.42, 0.00),
        (0.84, 0.00),
        (1.00, 1.00),
    ]
    shoot_times = [u * shoot_dur for u, _ in shoot_keyframes]
    shoot_weights = [[w, 0.0, 0.0, 0.0] for _, w in shoot_keyframes]
    return mesh, [
        ('Bow_Draw_Hold', hold_times, hold_weights),
        ('Bow_Shoot', shoot_times, shoot_weights),
    ]


def held_tankard(part):
    """Chunky iron-banded oak tavern ale tankard gripped closely by its side handle (Synty Tavern Keeper!)."""
    # Vertical grip bar centered in right palm (-X outward) with compact curved C-handle straight into the mug body.
    part.tube([V(-0.006, -0.052, 0.0), V(-0.006, 0.0, 0.0), V(-0.006, 0.052, 0.0)],
              [0.012, 0.012, 0.012], 4, 'secondary', up=Z, cap_start=True, cap_end=True)
    cx, cz = -0.046, 0.113
    for hy in (-0.048, 0.048):
        part.prism(V(-0.006, hy, 0.0), V(cx + 0.020, hy, cz - 0.016), 0.010, 0.010, 4, 'secondary', up=X, ao=-0.04)
    # Barrel-stave oak mug body tucked cleanly ahead of the knuckles (z > 0.025), clearing palm and thigh_r!
    with part.placed(Matrix.Translation(V(cx, 0.006, cz)) @ Matrix.Rotation(math.radians(-10), 4, 'X')):
        profile = [
            (0.046, -0.076), (0.051, -0.058), (0.053, -0.040), (0.049, -0.040),
            (0.047, 0.038), (0.051, 0.038), (0.049, 0.056), (0.042, 0.074),
        ]
        regions = ['secondary', 'metal', 'metal', 'secondary', 'metal', 'metal', 'secondary']
        part.lathe([(r, y) for r, y in profile], 8, 'secondary', band_regions=regions, cap_start=True, ao=0.02)
        # Creamy ale foam crown!
        part.lathe([(0.040, 0.070), (0.044, 0.086), (0.020, 0.098)], 6, 'accent', cap_end=True, ao=0.12)


def held_smith_hammer(part):
    """Heavy forged-steel cross-peen blacksmith hammer with ash handle & brass collar."""
    part.tube([V(0, -0.14, 0), V(0, 0.0, 0), V(0, 0.28, 0)], [0.018, 0.020, 0.021], 6, 'secondary',
              up=Z, cap_start=True, cap_end=True)
    part.lathe([(0.023, 0.22), (0.026, 0.25), (0.023, 0.27)], 6, 'accent', ao=0.08)
    # Heavy beveled forged-steel hammer head (+Z flat striking face, -Z tapered cross-peen!).
    part.box(V(0, 0.305, 0.025), (0.068, 0.072, 0.120), 'metal', bevel=0.012, ao=0.08)
    part.prism(V(0, 0.305, -0.025), V(0, 0.305, -0.118), 0.036, 0.012, 4, 'metal', up=Y, cap_start=False, ao=0.04)


def torso_medieval_prince_doublet(part, body):
    """Crown Prince court doublet: a diagonal sash, a high collar, a lace jabot, gold epaulettes, and cuff trim."""
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = body.torso['neck_base'].y
    armhole = _torso_stack(part, body, [
        ('belt', 0.015, {'y': 1.142}),
        ('waist', 0.013),
        ('ribs', 0.017, {'front': 0.008}),
        ('chest', 0.021, {'front': 0.012}),
        ('shoulder', 0.019),
        ('neck_base', 0.013),
        ('neck_base', 0.026, {'y': neck + 0.068, 'widen': 0.020, 'front': 0.014, 'back': 0.020, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'primary', 'primary', 'primary', 'primary', 'accent'],
        band_ao=[-0.06, 0.02, 0.05, 0.06, 0.04, 0.12])
    # Royal diagonal brocade baldric sash + gold royal crest medallion
    sash_rows = [(1.195, -0.018, -0.052, 0.034), (1.340, 0.018, -0.020, 0.039), (1.475, 0.054, 0.016, 0.043)]
    s_rings = [[pk.torso_point(body, h, xl, g), pk.torso_point(body, h, xr, g)] for h, xl, xr, g in sash_rows]
    s_refs = [[pk.torso_point(body, h, xl), pk.torso_point(body, h, xr)] for h, xl, xr, _ in sash_rows]
    with part.skinned(pk.SKIN_TORSO):
        part.loft(s_rings, 'accent', refs=s_refs, closed=False, toward=Z, ao=0.08)
    _torso_plate(part, body, 1.400, 2, 0.045, 0.038, 0.042, 0.010, 'metal', shrink=0.68, ao=0.10)
    _belt(part, body, 1.156, 0.016, 0.040, 'secondary', bulge=0.008, ao=-0.06)
    _torso_plate(part, body, 1.156, 2, 0.030, 0.050, 0.040, 0.012, 'accent', ao=0.10)
    _split_front_flaps(part, body, y_top=1.146, y_mid=1.055, y_bot=0.960, x_in=0.016, x_out=0.094,
                       region='primary', hem_region='accent', inner_region='secondary')
    with part.mirrored():
        _arm_stack(part, body, [(0, 0.010), (1.0, 0.024), (2.0, 0.016), (3.0, 0.010), (4.0, 0.011),
                                (5.4, 0.014), (6.0, 0.012), (6.0, 0.000, 0.654)], 'primary', armhole=armhole,
                   band_regions=['accent', 'primary', 'primary', 'secondary', 'secondary', 'accent', 'secondary'],
                   band_ao=[0.10, 0.04, 0.0, -0.02, 0.0, 0.08, -0.20])
        _asym_pauldron(part, body, 'accent', 'secondary', outer=0.030, under=0.008, front=0.030, back=0.030, start_idx=0.80,
                       end_idx=1.50)
    # Lace jabot below the collar.
    _front_strip(part, body, [(1.480, 0.026, 0.047), (1.446, 0.034, 0.053), (1.412, 0.014, 0.055)], 'secondary', ao=0.12)


def headwear_princess_tiara(part, shape=ENVELOPE):
    """Princess tiara over long court hair: a gold front band, five peaks with a tall centre, a large gem, and two pearls."""
    part.skin = pk.SKIN_HEAD
    pk.head_shell(part, 'hair', 0.017, front=BROW + 0.004, temple=BROW - 0.108, side=BROW - 0.186, back=BROW - 0.215,
                  top_lift=0.016, flare=0.022, levels=(BROW - 0.112,), shape=shape, ao=0.03)
    y_lo, y_hi = BROW + 0.030, BROW + 0.054
    r_lo = pk.head_ring(shape, y_lo, 0.022)
    r_hi = pk.head_ring(shape, y_hi, 0.027)
    cols = (0, 1, 2, 3)
    part.loft([[r_lo[col] for col in cols], [r_hi[col] for col in cols]], 'accent', closed=False, toward=Z, band_ao=[0.12])
    centre = V(0.0, y_hi, pk.HEAD_Z)
    middle = (r_hi[1] + r_hi[2]) / 2
    for point, height, width, bead in ((r_hi[0], 0.030, 0.016, None), (r_hi[1], 0.052, 0.018, 'primary'),
                                       (middle, 0.086, 0.022, None), (r_hi[2], 0.052, 0.018, 'primary'), (r_hi[3], 0.030, 0.016, None)):
        _crown_point(part, point, centre, height, width=width, lean=0.006, bead=bead)
    # Large centre gem at the base of the tall peak, and a pearl drop at each temple.
    gem = V(0.0, y_hi + 0.012, middle.z + 0.010)
    part.loft([pk.ring(gem, X, Y, 0.015, 0.019, 4)], 'primary', tip_start=gem - Z * 0.006, tip_end=gem + Z * 0.012, ao=0.16)
    for col in (0, 3):
        pearl = r_lo[col] + V(0.0, -0.016, 0.0) + V(r_lo[col].x, 0.0, 0.0).normalized() * 0.006
        part.loft([pk.ring(pearl, X, Z, 0.010, 0.010, 4)], 'metal', tip_start=pearl - Y * 0.014, tip_end=pearl + Y * 0.010, ao=0.18)


def held_royal_scepter(part):
    """Ceremonial gilded royal scepter with jeweled orb finial and velvet grip."""
    # Straight grip inside palm box (minX >= -0.032), upper staff angled cleanly outward (-X, +Z).
    part.tube([V(-0.008, -0.034, 0.0), V(-0.008, 0.080, 0.004)], [0.014, 0.014], 5, 'primary',
              up=Z, cap_start=True, ao=-0.02)
    xform = Matrix.Translation(V(-0.008, 0.080, 0.004)) @ Matrix.Rotation(math.radians(16), 4, 'Z') @ Matrix.Rotation(math.radians(8), 4, 'X')
    with part.placed(xform):
        part.tube([V(0, 0.0, 0), V(0, 0.16, 0)], [0.014, 0.015], 5, 'accent',
                  up=Z, cap_end=True, ao=0.08)
        # Sculpted lotus collar + jeweled sovereign orb + finial cross
        part.lathe([(0.018, 0.145), (0.048, 0.210), (0.048, 0.245), (0.018, 0.280)], 6, 'primary',
                   cap_start=True, cap_end=True, band_regions=['accent', 'primary', 'accent'], ao=0.12)
        part.box(V(0, 0.312, 0), (0.016, 0.062, 0.016), 'accent', ao=0.14)
        part.box(V(0, 0.322, 0), (0.046, 0.016, 0.016), 'accent', ao=0.14)


def held_royal_orb(part):
    """Sovereign jeweled globus cruciger held cleanly outward on the left hand."""
    # Match held_sim_toolbox grip (x=+0.006, r=0.012) so 0mm seam gap and 0mm back protrusion across handScale 0.8-1.3.
    part.tube([V(0.006, -0.044, 0.0), V(0.006, 0.0, 0.0), V(0.006, 0.044, 0.0)],
              [0.012, 0.012, 0.012], 5, 'accent', up=Z, cap_start=True, cap_end=True, ao=0.08)
    part.tube([V(0.006, 0.0, 0.0), V(0.012, 0.0, 0.036), V(0.062, 0.0, 0.076)],
              [0.010, 0.010, 0.011], 5, 'accent', up=Y)
    with part.placed(Matrix.Translation(V(0.070, 0.0, 0.088))):
        part.lathe([(0.018, -0.050), (0.050, -0.018), (0.050, 0.018), (0.018, 0.050)], 6, 'primary',
                   cap_start=True, cap_end=True, band_regions=['primary', 'accent', 'primary'], ao=0.10)
        part.box(V(0, 0.076, 0), (0.012, 0.044, 0.012), 'accent', ao=0.14)
        part.box(V(0, 0.084, 0), (0.036, 0.012, 0.012), 'accent', ao=0.14)


# --------------------------------------------------------------------------
# Registry Exports for build_packs.py
# --------------------------------------------------------------------------

MEDIEVAL_EXTRA_PARTS = [
    ('torso', torso_medieval_royal_coat, 'Royal Surcoat', {}),
    ('torso', torso_medieval_noble_bodice, 'Court Bodice', {}),
    ('torso', torso_medieval_prince_doublet, 'Prince Court Doublet', {}),
    ('torso', torso_medieval_ranger_jerkin, 'Ranger Jerkin', {}),
    ('torso', torso_medieval_wizard_robe, 'Arcane Robe', {}),
    ('torso', torso_medieval_peasant_shirt, 'Peasant Laced Vest', {}),
    ('torso', torso_medieval_rogue_vest, 'Rogue Doublet', {}),
    ('legs', legs_medieval_robe_skirt, 'Court Robe Skirt', {}),
    ('legs', legs_medieval_ranger_boots, 'Ranger Boots', {}),
    ('legs', legs_medieval_royal_hose, 'Royal Hose and Boots', {}),
    ('headwear', headwear_royal_crown, 'Royal Crown', {'hides_hair': True}),
    ('headwear', headwear_princess_tiara, 'Princess Jeweled Tiara', {'hides_hair': True}),
    ('headwear', headwear_wizard_hat, 'Wizard Hat', {'hides_hair': True}),
    ('headwear', headwear_ranger_hood, 'Ranger Hood', {'hides_hair': True}),
    ('headwear', headwear_jester_cap, 'Jester Cap', {'hides_hair': True}),
    ('headwear', headwear_sallet_helm, 'Sallet War Helm', {'hides_hair': True}),
    ('headwear', headwear_noble_circlet, 'Noble Circlet', {'hides_hair': True}),
    ('back', back_medieval_quiver, 'Arrow Quiver', {}),
    ('back', back_medieval_royal_mantle, 'Royal Mantle', {}),
    ('back', back_medieval_travel_pack, 'Traveler Pack', {}),
]

MEDIEVAL_EXTRA_HELD = [
    (held_halberd, 'Halberd Poleaxe', 'hand_r'),
    (held_wizard_staff, 'Arcane Staff', 'hand_r'),
    (held_recurve_bow, 'Recurve Bow', 'hand_l'),
    (held_tankard, 'Oak Ale Tankard', 'hand_r'),
    (held_smith_hammer, 'Blacksmith Hammer', 'hand_r'),
    (held_royal_scepter, 'Royal Scepter', 'hand_r'),
    (held_royal_orb, 'Sovereign Orb', 'hand_l'),
]


def medieval_extra_presets(preset_fn):
    """Build 13 named Synty-benchmarked Medieval character presets (Royal Court, Combat, Townfolk) w/ heroic proportions."""
    return [
        # ---- Royal Court ----
        preset_fn('medieval', 'medieval_king', 'King Sovereign', 'Idle_Shield_Loop',
                  {'skin': '#d8a67e', 'hair': '#b8bcc4', 'primary': '#264b8a', 'secondary': '#5a2224',
                   'accent': '#e5b23c', 'metal': '#9ca6b2', 'eye': '#2e5d8c'},
                  body='body_heavy', head='head_stern', hair='hair_short_part',
                  torso='torso_medieval_royal_coat', legs='legs_medieval_royal_hose',
                  headwear='headwear_royal_crown', back='back_medieval_royal_mantle',
                  right='held_royal_scepter', height=1.04, legRatio=0.90, build=0.15, headScale=1.08,
                  shoulderWidth=1.34, torsoBulk=1.26, waistScale=0.96, limbThickness=1.16, footScale=1.16,
                  faceJaw=0.55, faceNose=0.25, faceBrow=-0.25, faceSmile=0.15),
        preset_fn('medieval', 'medieval_queen', 'Queen Regent', 'Idle_Loop',
                  {'skin': '#ecc8aa', 'hair': '#7a4428', 'primary': '#8e2430', 'secondary': '#e2d2b5',
                   'accent': '#e8b63e', 'metal': '#a5aeb9', 'eye': '#2e5d8c'},
                  body='body_slim', head='head_angular', hair='hair_bob',
                  torso='torso_medieval_noble_bodice', legs='legs_medieval_robe_skirt',
                  headwear='headwear_royal_crown', back='back_medieval_royal_mantle',
                  left='held_royal_orb',
                  height=0.97, legRatio=0.92, headScale=1.12, shoulderWidth=1.14, torsoBulk=1.06, waistScale=0.86, limbThickness=1.06, footScale=1.10,
                  faceJaw=-0.35, faceNose=-0.20, faceBrow=0.10, faceSmile=0.30),
        preset_fn('medieval', 'medieval_prince', 'Crown Prince', 'Sword_Idle',
                  {'skin': '#e8be9a', 'hair': '#4a2e1e', 'primary': '#244e8c', 'secondary': '#eae0cc',
                   'accent': '#eab840', 'metal': '#a8b2be', 'eye': '#2e5d8c'},
                  body='body_athletic', head='head_hero', hair='hair_swept',
                  torso='torso_medieval_prince_doublet', legs='legs_medieval_royal_hose',
                  headwear='headwear_noble_circlet', back='back_medieval_cloak',
                  right='held_broadsword',
                  height=0.96, legRatio=0.94, headScale=1.08, shoulderWidth=1.16, torsoBulk=1.06, waistScale=0.90,
                  limbThickness=1.04, footScale=1.08,
                  faceJaw=-0.10, faceNose=-0.10, faceBrow=0.15, faceSmile=0.45),
        preset_fn('medieval', 'medieval_princess', 'Royal Princess', 'Idle_Loop',
                  {'skin': '#f0ceb2', 'hair': '#b5562e', 'primary': '#a8365e', 'secondary': '#ece0cc',
                   'accent': '#eab842', 'metal': '#b0b8c4', 'eye': '#386ca6'},
                  body='body_slim', head='head_cheerful', hair='hair_ponytail',
                  torso='torso_medieval_noble_bodice', legs='legs_medieval_robe_skirt',
                  headwear='headwear_princess_tiara', back='back_medieval_royal_mantle',
                  height=0.94, legRatio=0.94, headScale=1.08,
                  shoulderWidth=1.06, torsoBulk=1.00, waistScale=0.85, limbThickness=1.00, footScale=1.08,
                  faceJaw=-0.40, faceNose=-0.30, faceBrow=0.25, faceSmile=0.65),
        preset_fn('medieval', 'medieval_noble', 'Court Noble', 'Idle_Talking_Loop',
                  {'skin': '#e4b894', 'hair': '#5c3622', 'primary': '#2a5d84', 'secondary': '#3b2d26',
                   'accent': '#e0ad3e', 'metal': '#98a2ae', 'eye': '#2e5d8c'},
                  body='body_athletic', head='head_mustache', hair='hair_short_part',
                  torso='torso_medieval_royal_coat', legs='legs_medieval_royal_hose',
                  back='back_medieval_cloak', height=1.01, legRatio=0.92, waistScale=0.92, headScale=1.08,
                  shoulderWidth=1.20, torsoBulk=1.12, limbThickness=1.08, footScale=1.10,
                  faceJaw=0.10, faceNose=0.15, faceBrow=0.10, faceSmile=0.30),
        preset_fn('medieval', 'medieval_jester', 'Court Jester', 'Idle_Loop',
                  {'skin': '#e4b894', 'hair': '#4a2e1f', 'primary': '#28529a', 'secondary': '#4b2f24',
                   'accent': '#e6b42c', 'metal': '#9ca6b2', 'eye': '#63462c'},
                  body='body_slim', head='head_angular', hair='hair_short_part',
                  torso='torso_medieval_inn_doublet', legs='legs_medieval_royal_hose',
                  headwear='headwear_jester_cap', height=0.94, legRatio=0.94, headScale=1.10,
                  shoulderWidth=1.08, torsoBulk=1.02, limbThickness=1.02, footScale=1.12,
                  faceJaw=-0.35, faceNose=0.45, faceBrow=0.45, faceSmile=0.85),
        # ---- Combat & Frontier ----
        preset_fn('medieval', 'medieval_halberdier', 'Keep Halberdier', 'Idle_Shield_Loop',
                  {'skin': '#bc8358', 'hair': '#2d2826', 'primary': '#2d5c62', 'secondary': '#4e3422',
                   'accent': '#dcb048', 'metal': '#9aa4b0', 'eye': '#1f2634'},
                  body='body_heavy', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_medieval_knight', legs='legs_medieval_greaves',
                  headwear='headwear_sallet_helm', right='held_halberd',
                  height=1.04, legRatio=0.90, build=0.15, headScale=1.08, shoulderWidth=1.34, torsoBulk=1.26, waistScale=0.94, limbThickness=1.16, footScale=1.16,
                  faceJaw=0.55, faceBrow=-0.45, faceSmile=-0.30),
        preset_fn('medieval', 'medieval_ranger', 'Forest Ranger', 'Idle_Loop',
                  {'skin': '#d8a67e', 'hair': '#5a3a22', 'primary': '#386442', 'secondary': '#5a3b24',
                   'accent': '#d8a444', 'metal': '#8d96a2', 'eye': '#346b4c'},
                  body='body_athletic', head='head_trimmed_beard', hair='hair_swept',
                  torso='torso_medieval_ranger_jerkin', legs='legs_medieval_ranger_boots',
                  headwear='headwear_ranger_hood', back='back_medieval_quiver', left='held_recurve_bow',
                  height=1.00, legRatio=0.91, headScale=1.12, shoulderWidth=1.24, torsoBulk=1.16, waistScale=0.92, limbThickness=1.12, footScale=1.14,
                  faceJaw=0.20, faceNose=0.10, faceBrow=-0.30, faceSmile=0.10),
        preset_fn('medieval', 'medieval_rogue', 'Shadow Rogue', 'Idle_Loop',
                  {'skin': '#bc8358', 'hair': '#22242a', 'primary': '#343844', 'secondary': '#4e3526',
                   'accent': '#a64234', 'metal': '#8c96a4', 'eye': '#1f2634'},
                  body='body_slim', head='head_angular', hair='hair_short_part',
                  torso='torso_medieval_rogue_vest', legs='legs_medieval_ranger_boots',
                  headwear='headwear_ranger_hood', right='held_medieval_thorn_dagger',
                  height=0.96, legRatio=0.93, headScale=1.10, shoulderWidth=1.14, torsoBulk=1.04, waistScale=0.88, limbThickness=1.02, footScale=1.12,
                  faceJaw=-0.30, faceNose=0.15, faceBrow=-0.50, faceSmile=-0.25),
        preset_fn('medieval', 'medieval_wizard', 'Arcane Wizard', 'Idle_Shield_Loop',
                  {'skin': '#e4b894', 'hair': '#ced2da', 'primary': '#363b7a', 'secondary': '#2a2648',
                   'accent': '#e4b23c', 'metal': '#9ca6b2', 'eye': '#4ce6ff'},
                  body='body_athletic', head='head_stern', hair='hair_swept',
                  torso='torso_medieval_wizard_robe', legs='legs_medieval_robe_skirt',
                  headwear='headwear_wizard_hat', right='held_wizard_staff',
                  height=1.02, legRatio=0.91, waistScale=0.92, headScale=1.12, shoulderWidth=1.26, torsoBulk=1.16, limbThickness=1.12, footScale=1.14,
                  faceJaw=-0.25, faceNose=0.45, faceBrow=0.20, faceSmile=0.25),
        # ---- Town & Village ----
        preset_fn('medieval', 'medieval_peasant', 'Tavern Peasant', 'Idle_Loop',
                  {'skin': '#d8a67e', 'hair': '#9e5028', 'primary': '#dfd0b4', 'secondary': '#60422b',
                   'accent': '#748846', 'metal': '#8a94a0', 'eye': '#63462c'},
                  body='body_heavy', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_medieval_peasant_shirt', legs='legs_medieval_breeches',
                  right='held_tankard', height=0.97, legRatio=0.89, build=0.20, headScale=1.08,
                  shoulderWidth=1.22, torsoBulk=1.20, waistScale=1.10, limbThickness=1.14, footScale=1.12,
                  faceJaw=0.35, faceNose=0.40, faceBrow=0.25, faceSmile=0.65),
        preset_fn('medieval', 'medieval_merchant', 'Guild Merchant', 'Idle_Talking_Loop',
                  {'skin': '#bc8358', 'hair': '#3e2a20', 'primary': '#7c3448', 'secondary': '#563c28',
                   'accent': '#e0ad42', 'metal': '#98a2ae', 'eye': '#63462c'},
                  body='body_heavy', head='head_mustache', hair='hair_swept',
                  torso='torso_medieval_inn_doublet', legs='legs_medieval_royal_hose',
                  back='back_medieval_travel_pack', height=0.98, legRatio=0.90, build=0.18, headScale=1.08,
                  shoulderWidth=1.22, torsoBulk=1.20, waistScale=1.10, limbThickness=1.12, footScale=1.12,
                  faceJaw=0.40, faceNose=0.30, faceBrow=0.20, faceSmile=0.60),
        preset_fn('medieval', 'medieval_alchemist', 'Town Alchemist', 'Idle_Loop',
                  {'skin': '#ecc8aa', 'hair': '#a84f2b', 'primary': '#4a685e', 'secondary': '#5e422c',
                   'accent': '#c8883c', 'metal': '#9ca6b2', 'eye': '#3ce0a8'},
                  body='body_slim', head='head_angular', hair='hair_ponytail',
                  torso='torso_medieval_smith_apron', legs='legs_medieval_ranger_boots',
                  headwear='headwear_smith_goggles', back='back_medieval_travel_pack',
                  height=0.95, legRatio=0.93, headScale=1.08, shoulderWidth=1.10, torsoBulk=1.04, limbThickness=1.04, footScale=1.10,
                  faceJaw=-0.35, faceNose=-0.10, faceBrow=0.25, faceSmile=0.40),
    ]
