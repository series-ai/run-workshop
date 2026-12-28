"""Cyberpunk / Sci-Fi Cyber City character pack — artist-sculpted to Synty Studios'
POLYGON Sci-Fi Cyber City standard within RUN Chisel's S23 Ultra 120 Hz UAL1 contract!

Features:
  - True sculpted angular Synty helmets (curved Halo/Cyber-Soldier shell w/ V-angled glowing
    visor & armor cheeks; spaced 4-lens Quad-Optics riot helmet; flat-dome Cyber-Cat screen
    helmet w/ expressive slanted glowing cat-eyes; chiseled metallic Cyber-Skull Cowboy;
    layered jagged anime punk hair w/ hex dual-filter gas mask; street bucket hat w/ shades)
  - Chunky layered outerwear (open 5-ring white-trimmed trenchcoat, open V-lapel cropped
    techwear bomber, split-plate heavy exo-armor, tactical flak-vest w/ chrome cyber-arms,
    oversized draped-hood streetwear hoodie, clean-plated segmented synthetic android chassis)
  - Sculpted legs w/ 3D cargo pockets, thigh holsters, knee guards & sleek prosthetic shins
  - Detailed glowing weapons (bezeled Energy Riot Shield, winged Cyber Greatsword, hand-caged
    Shock Baton, two-tone Pulse Rifle w/ plasma core, heavy-shroud Rail Blaster)
  - Synty cool blue-slate charcoal palettes (#2b3242..#363f52) so every facet catches rim light,
    paired with zero-draw-call `accent` emissive glow in PolyAvatar.tsx.

Slot ceilings:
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


def _asym_arm_ring(body, index, *, top, under, front, back, dy=0.0, dx=0.0):
    """Authored asymmetric directional ring around the left upper arm (high sloped roof, dark tucked underside)."""
    base = pk.arm_ring(body, index, 0.0)
    cx = sum(p.x for p in base) / len(base)
    cy = sum(p.y for p in base) / len(base)
    cz = sum(p.z for p in base) / len(base)
    out = []
    for p in base:
        vy, vz = p.y - cy, p.z - cz
        ln = math.hypot(vy, vz) or 1.0
        uy, uz = vy / ln, vz / ln
        oy = (top if uy >= 0 else under) * uy
        oz = (front if uz >= 0 else back) * uz
        out.append(V(p.x + dx, p.y + oy + dy, p.z + oz))
    return out


def _gloved_hand(part, body, region='secondary', grow=0.004):
    """Crisp 4-sided chiseled Synty gloved hand matching UAL1 finger bones (~48 tris leaner than 6-sided build_hand)."""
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


def _asym_pauldron(part, body, region, trim_region, *, outer=0.042, under=0.010, front=0.042, back=0.042, start_idx=0.82, end_idx=1.68):
    """Sculpted Synty chunky squared armor pauldron (authored in T-pose for arm-down heroic silhouette:
    bridges cleanly from shoulder yoke at start_idx -> broad squared outer deltoid cap -> crisp cuff, ZERO spiky wings!)."""
    r0 = _asym_arm_ring(body, start_idx, top=outer * 0.86, under=under, front=front * 0.90, back=back * 0.90, dy=0.006)
    r1 = _asym_arm_ring(body, 1.24, top=outer * 1.06, under=under + 0.002, front=front * 1.04, back=back * 1.04, dy=0.006)
    r2 = _asym_arm_ring(body, end_idx, top=outer * 0.92, under=under + 0.002, front=front * 0.88, back=back * 0.88, dy=0.002)
    with part.skinned(SKIN_PAULDRON_L):
        part.loft([r0, r1, r2], region, cap_start=False, cap_end=True,
                  band_regions=[region, trim_region], band_ao=[0.14, 0.04])


def _asym_leg_ring(body, index, *, front, back, outer, inner, y=None):
    """Authored directional leg ring on left leg (+X outer, -X inner, +Z front, -Z back)."""
    base = pk.leg_ring(body, index, 0.0, y=y)
    cx = sum(p.x for p in base) / len(base)
    cz = sum(p.z for p in base) / len(base)
    out = []
    for p in base:
        vx, vz = p.x - cx, p.z - cz
        ln = math.hypot(vx, vz) or 1.0
        ux, uz = vx / ln, vz / ln
        ox = (outer if ux >= 0 else inner) * ux
        oz = (front if uz >= 0 else back) * uz
        out.append(V(p.x + ox, p.y, p.z + oz))
    return out


def _back_bevel_panel(part, body, rows, region, *, inset=0.005, ao=0.06, cap_start=True, cap_end=True):
    """Sculpted beveled armor carapace plate on the back torso so side profiles have real armor depth."""
    rings, refs = [], []
    for height, x_hi, x_lo, g_base, g_face in rows:
        lim = pk.station_at(body, height).w * 0.86
        xh = max(-lim, min(lim, x_hi))
        xl = max(-lim, min(lim, x_lo))
        if xh - xl < inset * 2.5:
            xh = min(lim, xl + inset * 2.5)
        b_hi = pk.torso_point(body, height, xh, g_base, 'back')
        f_hi = pk.torso_point(body, height, xh - inset, g_face, 'back')
        f_lo = pk.torso_point(body, height, xl + inset, g_face, 'back')
        b_lo = pk.torso_point(body, height, xl, g_base, 'back')
        rings.append([b_lo, f_lo, f_hi, b_hi])
        refs.append([pk.torso_point(body, height, xl, 0.0, 'back'), pk.torso_point(body, height, xl + inset, 0.0, 'back'),
                     pk.torso_point(body, height, xh - inset, 0.0, 'back'), pk.torso_point(body, height, xh, 0.0, 'back')])
    with part.skinned(pk.SKIN_TORSO):
        return part.loft(rings, region, refs=refs, closed=False, toward=-Z,
                         cap_start=cap_start, cap_end=cap_end, ao=ao)


def _diag_chest_strap(part, body, rows, region, *, ao=-0.06):
    """Asymmetric diagonal crossbody strap/closure crossing the torso (breaks horizontal ring banding)."""
    rings, refs = [], []
    for height, x_center, half_w, grow in rows:
        lim = pk.station_at(body, height).w * 0.86
        xh = max(-lim, min(lim, x_center + half_w))
        xl = max(-lim, min(lim, x_center - half_w))
        rings.append([pk.torso_point(body, height, xh, grow), pk.torso_point(body, height, xl, grow)])
        refs.append([pk.torso_point(body, height, xh), pk.torso_point(body, height, xl)])
    with part.skinned(pk.SKIN_TORSO):
        return part.loft(rings, region, refs=refs, closed=False, toward=Z, ao=ao)


# --------------------------------------------------------------------------
# 6 Synty POLYGON Sci-Fi Cyber City Torsos (each <= 516 tris)
# --------------------------------------------------------------------------

def torso_cyber_trenchcoat(part, body):
    """Synty Cyber Detective long open trenchcoat: jaw-high flared collar, bold white 3D lapels, tactical gloves & flared coat-tail trim."""
    part.covers = ['chest', 'upperarm', 'forearm', 'hand', 'legs_waist', 'legs_seat_sides', 'legs_seat_back']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('belt', 0.018, {'y': 1.158}),
        ('waist', 0.019),
        ('ribs', 0.021, {'front': 0.006}),
        ('chest', 0.025, {'front': 0.008}),
        ('shoulder', 0.024, {'front': 0.005}),
        ('neck_base', 0.016),
    ], 'primary', sleeves=True, band_ao=[-0.04, 0.0, 0.02, 0.06, 0.04])
    # Dramatic Synty A-LINE flared long open trenchcoat skirt (flares boldly out away from the legs like a real long coat!).
    skirt_rings = pk.skirt_tail_rings(body, [
        {'y': 1.158, 'clearance': 0.005, 'back_x': 0.012, 'front_x': 0.050},
        {'y': 1.060, 'clearance': 0.028, 'back_x': 0.014, 'front_x': 0.068, 'front_pad': 0.032, 'back_pad': 0.032},
        {'y': 0.960, 'clearance': 0.036, 'back_x': 0.016, 'front_x': 0.074, 'front_pad': 0.036, 'back_pad': 0.040},
        {'y': 0.820, 'clearance': 0.044, 'back_x': 0.018, 'front_x': 0.080, 'front_pad': 0.034, 'back_pad': 0.046},
        {'y': 0.610, 'clearance': 0.052, 'back_x': 0.020, 'front_x': 0.088, 'front_pad': 0.036, 'back_pad': 0.052},
    ], diag_deg=41.0, two_sided_margin=0.0045)
    skirt_cells = pk.skirt_cell_skins(
        [1.0, 0.35, 0.06, 0.0, 0.0],
        [1.0, 0.95, 0.92, 0.45, 0.0],
        [1.0, 0.32, 0.06, 0.0, 0.0],
        [1.0, 0.35, 0.06, 0.0, 0.0],
    )
    with part.mirrored():
        part.loft(skirt_rings, 'primary', cell_skins=skirt_cells, closed=False,
                  band_ao=[0.0, 0.02, 0.02, -0.02],
                  two_sided=True, thickness=0.004, inner_region='secondary', inner_ao=-0.20)
        # Extra-bold Synty ceramic-white vertical edge trim running continuously down the flared coat front!
        t_skins = [pk.skirt_skin(1.0), pk.skirt_skin(0.35), pk.skirt_skin(0.06), pk.skirt_skin(0.0), pk.skirt_skin(0.0)]
        edge_rings = [
            [r[-1] + V(0.002, 0.0, 0.007), r[-1] + V(0.036, 0.0, 0.004)]
            for r in skirt_rings
        ]
        part.loft(edge_rings, 'metal', closed=False, toward=Z, ring_skins=t_skins, ao=0.18)
    # High flared Blade Runner standing collar rising cleanly up beside the jawline!
    _torso_stack(part, body, [
        ('neck_base', 0.016, {'y': neck - 0.004, 'widen': 0.008}),
        ('neck_base', 0.032, {'y': neck + 0.072, 'widen': 0.024, 'back': 0.036, 'front': 0.012, 'skin': SKIN_NECK}),
    ], 'primary', ao=0.08)
    # Contrasting inner detective vest + metallic waist belt buckle + glowing cyan chest data pin!
    _front_strip(part, body, [
        (1.160, 0.038, 0.030),
        (1.265, 0.038, 0.031),
        (1.365, 0.040, 0.036),
        (chest_y, 0.042, 0.042),
        (sh_y, 0.040, 0.038),
        (neck - 0.004, 0.028, 0.026),
    ], 'secondary', ao=0.02)
    _torso_plate(part, body, 1.195, 2, 0.036, 0.084, 0.042, 0.010, 'metal', shrink=0.86, ao=0.12)
    _torso_plate(part, body, 1.440, 2, 0.046, 0.028, 0.016, 0.005, 'accent', shrink=0.90, ao=0.28)
    # Bold sculpted ceramic-white coat lapels seamlessly connecting to the coat-tail edge trim!
    with part.mirrored():
        with part.skinned(pk.SKIN_TORSO):
            lp_rings, lp_refs = [], []
            for y, x0, x1, g in (
                (1.160, 0.040, 0.072, 0.036),
                (1.290, 0.042, 0.078, 0.039),
                (chest_y, 0.044, 0.092, 0.046),
                (sh_y, 0.040, 0.084, 0.042),
            ):
                lim = pk.station_at(body, y).w * 0.84
                lp_rings.append([pk.torso_point(body, y, min(x0, lim - 0.014), g),
                                 pk.torso_point(body, y, min(x1, lim), g)])
                lp_refs.append([pk.torso_point(body, y, min(x0, lim - 0.014)),
                                pk.torso_point(body, y, min(x1, lim))])
            part.loft(lp_rings, 'metal', refs=lp_refs, closed=False, toward=Z, ao=0.18)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.012), (2, 0.019), (3, 0.011), (4, 0.018), (5.50, 0.018), (6.0, 0.011),
        ], 'primary', armhole=armhole, cap_end=True,
            band_regions=['primary', 'primary', 'primary', 'primary', 'accent'],
            band_ao=[0.04, 0.02, -0.04, 0.04, 0.26])
        _gloved_hand(part, body, 'secondary', grow=0.003)


def torso_cyber_cropped_tech(part, body):
    """Synty Cropped Techwear Bomber: jaw-high flared collar w/ dark lining, boxy overhanging cropped hem, tactical gloves & chunky bomber sleeves."""
    part.covers = ['chest', 'upperarm', 'forearm', 'hand', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.012, {'y': 1.074, 'hem': 0.010}),
        ('belt', 0.010),
        ('waist', 0.008, {'y': 1.225}),
        ('waist', 0.036, {'y': 1.258}),
        ('ribs', 0.035, {'front': 0.008}),
        ('chest', 0.034, {'front': 0.010}),
        ('shoulder', 0.030, {'front': 0.006}),
        ('neck_base', 0.018),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'secondary', 'secondary', 'primary', 'primary', 'primary', 'primary'],
        band_ao=[-0.12, -0.16, -0.26, 0.08, 0.12, 0.10, 0.04])
    # Tall flared standing open-V bomber collar w/ dark inner lining rising cleanly beside the jawline!
    _torso_stack(part, body, [
        ('neck_base', 0.020, {'y': neck - 0.004, 'widen': 0.010}),
        ('neck_base', 0.038, {'y': neck + 0.078, 'widen': 0.030, 'back': 0.042, 'front': 0.020, 'skin': SKIN_NECK}),
    ], 'primary', two_sided=True, thickness=0.005, inner_region='secondary', inner_ao=-0.26, ao=0.10)
    # Crisp high-contrast inner crop top framed by chunky asymmetric diagonal bomber lapels!
    _front_strip(part, body, [
        (1.135, 0.040, 0.018),
        (1.258, 0.048, 0.048),
        (1.365, 0.054, 0.050),
        (chest_y, 0.056, 0.051),
        (sh_y, 0.046, 0.044),
        (neck - 0.002, 0.030, 0.028),
    ], 'metal', ao=0.14)
    _front_bevel_panel(part, body, [
        (1.262, 0.104, 0.038, 0.042, 0.056),
        (chest_y, 0.112, 0.044, 0.046, 0.060),
        (sh_y, 0.092, 0.042, 0.039, 0.051),
    ], 'primary', inset=0.005, ao=0.10)
    _front_bevel_panel(part, body, [
        (1.262, -0.054, -0.104, 0.042, 0.055),
        (chest_y, -0.058, -0.112, 0.046, 0.059),
        (sh_y, -0.048, -0.092, 0.039, 0.050),
    ], 'primary', inset=0.005, ao=0.08)
    _torso_plate(part, body, 1.138, 2, 0.022, 0.056, 0.036, 0.010, 'accent', shrink=0.84, ao=0.26)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.013), (2, 0.027), (3, 0.012), (4, 0.026), (5.50, 0.026), (6.0, 0.012),
        ], 'primary', armhole=armhole, cap_end=True,
            band_regions=['primary', 'primary', 'secondary', 'primary', 'accent'],
            band_ao=[0.06, 0.04, -0.16, 0.08, 0.24])
        _asym_pauldron(part, body, 'metal', 'accent', outer=0.034, under=0.010, front=0.034, back=0.034, start_idx=0.84, end_idx=1.56)
        _gloved_hand(part, body, 'secondary', grow=0.003)


def torso_cyber_heavy_exo(part, body):
    """Synty Heavy Tactical Exo-Armor: high wide blast gorget, deep sculpted V-taper carapace, squared pauldrons, armored vambraces & tactical combat gloves."""
    part.covers = ['chest', 'upperarm', 'forearm', 'hand', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    # Deep sculpted Synty cuirass depth directly in torso rings over a tight dark under-suit waist (0.007)!
    armhole = _torso_stack(part, body, [
        ('hips', 0.018, {'y': 1.072, 'hem': 0.012}),
        ('belt', 0.024, {'front': 0.008, 'back': 0.006}),
        ('waist', 0.007),
        ('ribs', 0.026, {'front': 0.016, 'back': 0.010}),
        ('chest', 0.034, {'front': 0.024, 'back': 0.014}),
        ('shoulder', 0.030, {'front': 0.012, 'back': 0.010}),
        ('neck_base', 0.020),
        ('neck_base', 0.040, {'y': neck + 0.080, 'widen': 0.038, 'back': 0.038, 'front': 0.026, 'skin': SKIN_NECK}),
    ], 'secondary', sleeves=True,
        band_regions=['secondary', 'secondary', 'secondary', 'secondary', 'secondary', 'secondary', 'primary'],
        band_ao=[-0.10, -0.04, -0.22, 0.04, 0.08, -0.06, 0.10])
    # Broad projecting split pectoral armor carapace (adds crisp beveled plate contrast on top of the deep sculpted chest!).
    with part.mirrored():
        _front_bevel_panel(part, body, [
            (1.310, 0.108, 0.016, 0.044, 0.062),
            (chest_y, 0.124, 0.018, 0.056, 0.074),
            (sh_y, 0.100, 0.018, 0.044, 0.058),
        ], 'primary', inset=0.006, ao=0.10)
    _torso_plate(part, body, chest_y - 0.006, 2, 0.064, 0.034, 0.058, 0.010, 'accent', shrink=0.86, ao=0.28)
    _torso_plate(part, body, 1.135, 2, 0.038, 0.072, 0.052, 0.016, 'primary', shrink=0.82, ao=0.12)
    with part.mirrored():
        # Dark recessed articulated elbow -> bold brushed-metal forearm vambrace -> dark tactical combat gloves!
        _arm_stack(part, body, [
            (0, 0.014), (2, 0.018), (3, 0.006), (4, 0.029), (5.50, 0.031), (6.0, 0.012),
        ], 'secondary', armhole=armhole, cap_end=True,
            band_regions=['secondary', 'secondary', 'secondary', 'metal', 'metal'],
            band_ao=[-0.04, -0.18, -0.20, 0.14, 0.16])
        # Chunky squared Synty armored pauldrons bridging cleanly from the shoulder yoke (start_idx=0.78)!
        _asym_pauldron(part, body, 'primary', 'metal', outer=0.050, under=0.012, front=0.048, back=0.048, start_idx=0.78, end_idx=1.74)
        _gloved_hand(part, body, 'secondary', grow=0.004)


def torso_cyber_street_vest(part, body):
    """Synty Bulky Tactical Flak-Vest: jaw-high collar, broad chest armor over chrome cyber-arms, squared pauldrons & metallic cyber-gloves."""
    part.covers = ['chest', 'upperarm', 'forearm', 'hand', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.018, {'y': 1.072, 'hem': 0.012}),
        ('belt', 0.020),
        ('waist', 0.014),
        ('ribs', 0.024, {'front': 0.010, 'back': 0.006}),
        ('chest', 0.028, {'front': 0.014, 'back': 0.008}),
        ('shoulder', 0.024, {'front': 0.008}),
        ('neck_base', 0.018),
        ('neck_base', 0.034, {'y': neck + 0.072, 'widen': 0.026, 'back': 0.032, 'front': 0.016, 'skin': SKIN_NECK}),
    ], 'primary', sleeves=True,
        band_regions=['secondary', 'primary', 'primary', 'primary', 'primary', 'secondary', 'secondary'],
        band_ao=[-0.06, 0.02, 0.04, 0.08, 0.08, -0.02, 0.08])
    with part.mirrored():
        _front_bevel_panel(part, body, [
            (1.240, 0.092, 0.016, 0.038, 0.052),
            (chest_y, 0.104, 0.018, 0.049, 0.063),
            (sh_y, 0.084, 0.016, 0.040, 0.052),
        ], 'primary', inset=0.005, ao=0.08)
        _torso_plate(part, body, 1.410, 1, 0.052, 0.064, 0.048, 0.014, 'secondary', shrink=0.82, ao=-0.02)
    _belt(part, body, 1.135, 0.021, 0.054, 'accent', bulge=0.010, ao=0.18)
    _torso_plate(part, body, 1.135, 2, 0.035, 0.060, 0.046, 0.013, 'metal', shrink=0.82, ao=0.16)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.011), (2, 0.016), (3, 0.006), (4, 0.019), (5.50, 0.020), (6.0, 0.011),
        ], 'metal', armhole=armhole, cap_end=True,
            band_regions=['metal', 'secondary', 'metal', 'metal', 'accent'],
            band_ao=[0.12, -0.16, 0.10, 0.10, 0.26])
        _asym_pauldron(part, body, 'secondary', 'metal', outer=0.036, under=0.009, front=0.036, back=0.036, start_idx=0.82, end_idx=1.56)
        _gloved_hand(part, body, 'metal', grow=0.003)


def torso_cyber_street_hoodie(part, body):
    """Synty Massive Oversized Streetwear Hoodie: jaw-high draped cowl hood, boxy straight drop over layered amber hem, dark street gloves & diagonal crossbody sling."""
    part.covers = ['chest', 'upperarm', 'forearm', 'hand', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.024, {'y': 1.058, 'hem': 0.015}),
        ('belt', 0.024, {'y': 1.124}),
        ('belt', 0.035, {'y': 1.148}),
        ('waist', 0.036),
        ('ribs', 0.035),
        ('chest', 0.034),
        ('shoulder', 0.029),
        ('neck_base', 0.020),
    ], 'primary', sleeves=True,
        band_regions=['accent', 'secondary', 'primary', 'primary', 'primary', 'primary', 'primary'],
        band_ao=[0.18, -0.24, 0.06, 0.08, 0.08, 0.06, -0.04])
    # Massive draped streetwear hood cowl wrapping cleanly right up to the jawline w/ dark inner lining!
    _torso_stack(part, body, [
        ('neck_base', 0.022, {'y': neck - 0.006, 'widen': 0.016}),
        ('neck_base', 0.042, {'y': neck + 0.088, 'widen': 0.032, 'back': 0.060, 'front': 0.032, 'skin': SKIN_NECK}),
    ], 'primary', two_sided=True, thickness=0.006, inner_region='secondary', inner_ao=-0.26, ao=0.06)
    _diag_chest_strap(part, body, [
        (1.160, -0.076, 0.020, 0.049),
        (1.290, -0.030, 0.021, 0.050),
        (chest_y, 0.028, 0.021, 0.049),
        (sh_y, 0.066, 0.020, 0.045),
    ], 'secondary', ao=-0.14)
    _torso_plate(part, body, chest_y + 0.014, 2, 0.053, 0.042, 0.026, 0.008, 'accent', shrink=0.86, ao=0.28)
    _torso_plate(part, body, 1.215, 2, 0.048, 0.182, 0.088, 0.015, 'primary', shrink=0.84, ao=0.08)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.014), (2, 0.031), (3, 0.016), (4, 0.029), (5.50, 0.027), (6.0, 0.011),
        ], 'primary', armhole=armhole, cap_end=True,
            band_regions=['primary', 'primary', 'primary', 'primary', 'secondary'],
            band_ao=[0.06, 0.04, -0.08, 0.06, -0.10])
        _asym_pauldron(part, body, 'secondary', 'accent', outer=0.038, under=0.014, front=0.036, back=0.036, start_idx=0.84, end_idx=1.52)
        _gloved_hand(part, body, 'secondary', grow=0.003)


def torso_cyber_android_chassis(part, body):
    """Synty Clean-Plated Synthetic Android Frame: high segmented collar, deep sculpted carapace, squared robotic shoulders & armored mech hands."""
    part.covers = ['chest', 'upperarm', 'forearm', 'hand', 'legs_waist']
    neck = body.torso['neck_base'].y
    chest_y = body.torso['chest'].y
    sh_y = body.torso['shoulder'].y
    armhole = _torso_stack(part, body, [
        ('hips', 0.017, {'y': 1.074, 'hem': 0.011}),
        ('belt', 0.010, {'y': 1.145}),
        ('waist', 0.009, {'y': 1.200}),
        ('ribs', 0.020, {'front': 0.010, 'back': 0.006}),
        ('chest', 0.027, {'front': 0.016, 'back': 0.010}),
        ('shoulder', 0.024, {'front': 0.008}),
        ('neck_base', 0.014),
        ('neck_base', 0.024, {'y': neck + 0.068, 'widen': 0.016, 'back': 0.020, 'front': 0.012, 'skin': SKIN_NECK}),
    ], 'secondary', sleeves=True,
        band_regions=['secondary', 'secondary', 'secondary', 'metal', 'metal', 'secondary', 'primary'],
        band_ao=[-0.06, -0.20, -0.14, 0.10, 0.12, -0.16, 0.06])
    with part.mirrored():
        _front_bevel_panel(part, body, [
            (1.335, 0.094, 0.018, 0.042, 0.056),
            (chest_y, 0.108, 0.020, 0.052, 0.066),
            (sh_y, 0.084, 0.018, 0.042, 0.054),
        ], 'metal', inset=0.006, ao=0.14)
    _torso_plate(part, body, chest_y - 0.006, 2, 0.058, 0.038, 0.048, 0.008, 'accent', shrink=0.86, ao=0.28)
    with part.mirrored():
        _arm_stack(part, body, [
            (0, 0.009), (2, 0.018), (3, 0.007), (4, 0.022), (5.50, 0.021), (6.0, 0.011),
        ], 'secondary', armhole=armhole, cap_end=True,
            band_regions=['secondary', 'metal', 'secondary', 'metal', 'secondary'],
            band_ao=[-0.16, 0.12, -0.18, 0.12, -0.12])
        _asym_pauldron(part, body, 'primary', 'secondary', outer=0.038, under=0.010, front=0.038, back=0.038, start_idx=0.82, end_idx=1.58)
        _gloved_hand(part, body, 'secondary', grow=0.003)


# --------------------------------------------------------------------------
# 3 Synty POLYGON Sci-Fi Cyber City Legs (each <= 420 tris)
# --------------------------------------------------------------------------

def legs_cyber_exo_greaves(part, body):
    """Synty Directional Armored Greaves: recessed dark knee joints, jutting 3D knee cowl, overlapping flared shin cuff & chunky boots."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', grow=0.013, ao=-0.08)
    with part.mirrored():
        # Muscular balanced Synty power-trooper legs: armored thigh cuisses -> dark tucked knee joint -> tapered armored shin cuff -> recessed ankle!
        rings = [
            _asym_leg_ring(body, 0, front=0.022, back=0.020, outer=0.026, inner=0.015),
            _asym_leg_ring(body, 2, front=0.016, back=0.012, outer=0.018, inner=0.011),
            _asym_leg_ring(body, 3, front=0.018, back=0.011, outer=0.019, inner=0.011),
            _asym_leg_ring(body, 4, front=0.034, back=0.018, outer=0.027, inner=0.014),
            _asym_leg_ring(body, 5, front=0.033, back=0.012, outer=0.025, inner=0.013),
            pk.leg_ring(body, 6, 0.010),
            pk.leg_ring(body, 7, 0.007),
        ]
        refs = [pk.leg_ring(body, idx, 0.0) for idx in (0, 2, 3, 4, 5, 6, 7)]
        skins = [_default_leg_skin(idx) for idx in (0, 2, 3, 4, 5, 6, 7)]
        with part.skinned(pk.SKIN_LEG_L):
            part.loft(rings, 'secondary', refs=refs, ring_skins=skins,
                      band_regions=['secondary', 'secondary', 'metal', 'metal', 'secondary', 'secondary'],
                      band_ao=[-0.04, -0.22, 0.12, 0.16, -0.20, -0.10])
        # Bold projecting 3D beveled knee shield jutting clearly past the shin in side profile!
        center, normal, _ = pk.facet(pk.leg_ring(body, 2.5, 0.020), 1)
        with part.skinned(pk.SKIN_LEG_L), part.anchored(pk.facet(pk.leg_ring(body, 2.5), 1)[0]):
            part.plate(center + normal * 0.010, normal, Y, 0.098, 0.132, 0.044, 'primary', shrink=0.64, ao=0.14)
        # Outer armored thigh holster plate!
        c_side, n_side, _ = pk.facet(pk.leg_ring(body, 1.3, 0.016), 0)
        with part.skinned(pk.SKIN_LEG_L), part.anchored(pk.facet(pk.leg_ring(body, 1.3), 0)[0]):
            part.plate(c_side, n_side, Y, 0.072, 0.110, 0.014, 'primary', shrink=0.78, ao=0.06)
        pk.build_foot(part, body, 'secondary', grow=0.012, sole=0.022, sole_region='metal')


def legs_cyber_shorts_prosthetics(part, body):
    """Synty Extreme-Contrast Baggy Cargo Shorts overhanging ultra-slim prosthetic shins & chunky tech sneakers."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', grow=0.015, ao=-0.06)
    with part.mirrored():
        # Extreme Synty silhouette contrast: wide knee-length flared cargo shorts (0.042!) -> crisp dark overhang -> ultra-slim cyber shins!
        _leg_stack(part, body, [
            (0, 0.016), (1.0, 0.032), (1.85, 0.042), (2.06, 0.004),
            (3.0, 0.005), (4.2, 0.004), (5.15, 0.006), (6.0, 0.007), (7.0, 0.006),
        ], 'secondary',
            band_regions=['secondary', 'secondary', 'secondary', 'metal', 'secondary', 'accent', 'metal', 'secondary'],
            band_ao=[0.0, 0.08, -0.28, 0.12, -0.10, 0.28, 0.08, -0.06])
        pk.build_foot(part, body, 'primary', grow=0.012, sole=0.022, sole_region='accent')


def legs_cyber_street_cargos(part, body):
    """Synty Tapered Techwear Cargo Pants with 3D outer cargo pockets, beveled metallic knee pads & boots."""
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    _pelvis_shell(part, body, 'secondary', grow=0.011, ao=-0.04)
    with part.mirrored():
        _leg_stack(part, body, [
            (0, 0.012), (2, 0.017), (3, 0.014), (4, 0.014),
            (5, 0.015), (6, 0.012), (7, 0.008),
        ], 'secondary',
            band_regions=['secondary', 'secondary', 'secondary', 'secondary', 'metal', 'secondary'],
            band_ao=[0.02, -0.02, 0.02, 0.04, 0.12, -0.06])
        center, normal, _ = pk.facet(pk.leg_ring(body, 2.5, 0.017), 1)
        with part.skinned(pk.SKIN_LEG_L), part.anchored(pk.facet(pk.leg_ring(body, 2.5), 1)[0]):
            part.plate(center, normal, Y, 0.072, 0.096, 0.018, 'metal', shrink=0.76, ao=0.14)
        c_side, n_side, _ = pk.facet(pk.leg_ring(body, 1.3, 0.016), 0)
        with part.skinned(pk.SKIN_LEG_L), part.anchored(pk.facet(pk.leg_ring(body, 1.3), 0)[0]):
            part.plate(c_side, n_side, Y, 0.074, 0.108, 0.018, 'secondary', shrink=0.82, ao=0.02)
        pk.build_foot(part, body, 'secondary', grow=0.012, sole=0.022, sole_region='primary')


# --------------------------------------------------------------------------
# 6 Synty POLYGON Sci-Fi Cyber City Headwear (each <= 166 tris, hides_hair=True)
# --------------------------------------------------------------------------

def headwear_cyber_cat_screen(part, shape=ENVELOPE):
    """Synty Iconic Cyber-Cat Screen-Face Helmet: flat-curved rounded dome, expressive slanted cat-eyes & wide cat ears."""
    part.skin = pk.SKIN_HEAD
    grow = 0.020
    # Smooth rounded-cube dome (cap_end=True, NO pointy pyramid roof!).
    r_chin = _wide_head_ring(shape, pk.HEAD_Y['plug'] + 0.014, grow, sx=1.02, sz=1.02)
    r_jaw = _wide_head_ring(shape, pk.HEAD_Y['jaw'] + 0.008, grow + 0.004, sx=1.13, sz=1.06)
    r_brow = _wide_head_ring(shape, BROW + 0.012, grow + 0.006, sx=1.15, sz=1.08)
    r_top = _wide_head_ring(shape, pk.HEAD_Y['crown'] + 0.010, grow, sx=0.90, sz=0.88)
    part.loft([r_chin, r_jaw, r_brow, r_top], 'primary',
              cap_end=True,
              band_regions=['primary', 'primary', 'primary'],
              band_ao=[-0.04, 0.06, 0.12])
    # Huge edge-to-edge curved glossy black face screen!
    eye_y = pk.HEAD_Y['cheek'] + 0.016
    front_z = pk.head_front_z(shape, eye_y, grow + 0.008)
    part.plate(V(0.0, eye_y, front_z), Z, Y, 0.168, 0.134, 0.012, 'secondary', shrink=0.88, ao=-0.26)
    # Expressive slanted glowing cyan cat-eyes (^ ^) + cute glowing cat nose/smile!
    with part.mirrored():
        part.plate(V(0.039, eye_y + 0.018, front_z + 0.012), Z, V(-0.24, 0.97, 0.0),
                   0.036, 0.020, 0.004, 'accent', shrink=0.86, ao=0.28)
    part.plate(V(0.0, eye_y - 0.020, front_z + 0.012), Z, Y, 0.034, 0.012, 0.004, 'accent', shrink=0.65, ao=0.28)
    # Big wide sculpted triangular cat ears w/ glowing cyan inner faces + side headphone pods!
    top_y = pk.HEAD_Y['crown'] + 0.004
    with part.mirrored():
        part.prism(V(0.066, top_y, pk.HEAD_Z + 0.004), V(0.106, top_y + 0.092, pk.HEAD_Z + 0.004),
                   0.048, 0.007, 4, 'primary', up=Z, cap_start=False, ao=0.10)
        part.prism(V(0.066, top_y + 0.008, pk.HEAD_Z + 0.024), V(0.098, top_y + 0.070, pk.HEAD_Z + 0.020),
                   0.026, 0.004, 4, 'accent', up=Z, cap_start=False, ao=0.28)
        sx = pk.head_side_x(shape, 1.855, grow + 0.006) * 1.13
        part.box(V(sx + 0.006, 1.855, pk.HEAD_Z - 0.004), (0.026, 0.078, 0.068), 'metal', ao=0.10)


def headwear_cyber_cowboy_mask(part, shape=ENVELOPE):
    """Synty Cyber Cowboy Bounty Hunter: chiseled metallic skull mask, visible crimson eyes & wide up-curled cowboy hat."""
    part.skin = pk.SKIN_HEAD
    grow = 0.022
    r_chin = [V(p.x * 0.96, pk.HEAD_Y['plug'] + 0.008, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.02)
              for p in pk.head_ring(shape, pk.HEAD_Y['chin'], grow)]
    r_jaw = pk.head_ring(shape, pk.HEAD_Y['jaw'] + 0.006, grow + 0.002)
    r_brow = pk.head_ring(shape, BROW + 0.006, grow + 0.003)
    part.loft([r_chin, r_jaw, r_brow], 'secondary', band_ao=[-0.12, -0.06])
    # Chiseled metallic skull nose/cheekbone ridge + jaw respirator plate framing deep dark eye sockets!
    eye_y = pk.HEAD_Y['cheek'] + 0.012
    front_e = pk.head_front_z(shape, eye_y, grow + 0.003)
    part.plate(V(0.0, eye_y - 0.004, front_e + 0.003), Z, Y, 0.020, 0.042, 0.010, 'metal', shrink=0.72, ao=0.12)
    front_j = pk.head_front_z(shape, pk.HEAD_Y['jaw'] - 0.006, grow + 0.004)
    part.plate(V(0.0, pk.HEAD_Y['jaw'] - 0.006, front_j + 0.003), Z, Y, 0.068, 0.044, 0.012, 'metal', shrink=0.74, ao=0.12)
    # Menacing slanted V-shaped glowing crimson cyber-eyes clearly visible under the lifted front brim!
    with part.mirrored():
        part.plate(V(0.036, eye_y, front_e + 0.004), Z, V(0.24, 0.97, 0.0),
                   0.034, 0.018, 0.006, 'accent', shrink=0.80, ao=0.28)
    # Dramatic wide-brimmed Synty cyber-cowboy hat (front brim lifted cleanly so both red eyes gleam out!).
    low = BROW + 0.010
    c0 = pk.head_ring(shape, low, 0.024)
    c1 = pk.head_ring(shape, low + 0.022, 0.025)
    c2 = [V(p.x * 0.66, pk.HEAD_Y['crown'] + 0.018, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 0.90)
          for p in pk.head_ring(shape, pk.HEAD_Y['upper'], 0.020)]
    part.loft([c0, c1, c2], 'primary', cap_end=True,
              band_regions=['accent', 'primary'], band_ao=[0.28, 0.06])
    brim_in = pk.head_ring(shape, low + 0.002, 0.022)
    brim_out = []
    for i, p in enumerate(brim_in):
        dy = -0.004 if i in (1, 2) else (-0.002 if i in (5, 6) else 0.036)
        sx = 1.84 if i in (0, 3, 4, 7) else 1.44
        sz = 1.60 if i in (1, 2, 5, 6) else 1.48
        brim_out.append(V(p.x * sx, low + dy, pk.HEAD_Z + (p.z - pk.HEAD_Z) * sz))
    part.loft([brim_in, brim_out], 'primary', two_sided=True, thickness=0.006, ao=0.06, inner_ao=-0.10)


def headwear_cyber_quad_helm(part, shape=ENVELOPE):
    """Synty Boxy Industrial Riot Helmet: short wide dome, deep forward-projecting optic hood, 4 sculpted optic barrels & comms antenna."""
    part.skin = pk.SKIN_HEAD
    grow = 0.021
    # Short, wide, squared-off industrial riot crown (distinct silhouette from the sleek Soldier Helm even in unlit profile!).
    r_chin = _wide_head_ring(shape, pk.HEAD_Y['plug'] + 0.010, grow, sx=1.02, sz=1.04)
    r_jaw = _wide_head_ring(shape, pk.HEAD_Y['jaw'] + 0.006, grow + 0.003, sx=1.14, sz=1.08)
    r_brow = _wide_head_ring(shape, BROW + 0.010, grow + 0.006, sx=1.18, sz=1.10)
    r_top = _wide_head_ring(shape, pk.HEAD_Y['crown'] + 0.004, grow, sx=0.96, sz=0.92)
    part.loft([r_chin, r_jaw, r_brow, r_top], 'secondary',
              cap_end=True,
              band_regions=['secondary', 'secondary', 'metal'],
              band_ao=[-0.10, -0.24, 0.12])
    # DEEP forward-projecting armored optic hood (+0.044m projection!) framing a recessed dark optic bay!
    eye_y = pk.HEAD_Y['cheek'] + 0.020
    front_v = pk.head_front_z(shape, eye_y, grow + 0.008)
    part.box(V(0.0, BROW + 0.016, front_v + 0.022), (0.184, 0.028, 0.046), 'primary', taper=(0.90, 0.88), ao=0.14)
    part.plate(V(0.0, eye_y, front_v + 0.006), Z, Y, 0.172, 0.056, 0.024, 'secondary', shrink=0.90, ao=-0.26)
    # 4 protruding sculpted quad-optic barrels inside the deep hooded bay!
    with part.mirrored():
        part.plate(V(0.056, eye_y + 0.001, front_v + 0.030), Z, Y, 0.026, 0.026, 0.016, 'accent', shrink=0.72, ao=0.28)
        part.plate(V(0.019, eye_y + 0.001, front_v + 0.030), Z, Y, 0.022, 0.022, 0.014, 'accent', shrink=0.72, ao=0.28)
        sx = pk.head_side_x(shape, 1.855, grow + 0.005) * 1.16
        part.box(V(sx + 0.008, 1.855, pk.HEAD_Z - 0.004), (0.028, 0.072, 0.064), 'metal', ao=0.10)
    # Asymmetric left-ear tactical comms whip antenna (breaks pure bilateral symmetry in silhouette!).
    sx_l = pk.head_side_x(shape, 1.880, grow + 0.005) * 1.16
    part.prism(V(sx_l + 0.014, 1.885, pk.HEAD_Z - 0.012), V(sx_l + 0.022, 2.045, pk.HEAD_Z - 0.030),
               0.009, 0.003, 4, 'metal', up=Z, cap_end=True, ao=0.14)


def headwear_cyber_soldier_helm(part, shape=ENVELOPE):
    """Synty Aggressive Combat Helmet: forward-swept angled brow hood, cut-back cheeks & bold projecting chin respirator snout."""
    part.skin = pk.SKIN_HEAD
    grow = 0.021
    # Forward-swept aggressive brow + tapered rear crown (unmistakable combat profile even with visor dark!).
    r_chin = _wide_head_ring(shape, pk.HEAD_Y['plug'] + 0.010, grow, sx=0.90, sz=1.06, dz=0.014)
    r_jaw = _wide_head_ring(shape, pk.HEAD_Y['jaw'] + 0.008, grow + 0.002, sx=1.00, sz=1.10, dz=0.016)
    r_brow = _wide_head_ring(shape, BROW + 0.008, grow + 0.006, sx=1.12, sz=1.16, dz=0.018)
    r_upper = _wide_head_ring(shape, pk.HEAD_Y['upper'] + 0.006, grow + 0.002, sx=0.98, sz=1.02, dz=-0.004)
    r_top = _wide_head_ring(shape, pk.HEAD_Y['crown'] + 0.014, grow, sx=0.72, sz=0.78, dz=-0.016)
    part.loft([r_chin, r_jaw, r_brow, r_upper, r_top], 'secondary',
              cap_end=True,
              band_regions=['secondary', 'secondary', 'metal', 'primary'],
              band_ao=[-0.16, -0.24, 0.12, 0.14])
    # Sculpted V-angled glowing tactical visor tucked cleanly under the forward-swept brow hood!
    eye_y = pk.HEAD_Y['cheek'] + 0.020
    front_v = pk.head_front_z(shape, eye_y, grow + 0.024)
    with part.mirrored():
        part.plate(V(0.035, eye_y + 0.002, front_v + 0.006), V(0.38, 0.0, 0.92), Y,
                   0.076, 0.028, 0.014, 'accent', shrink=0.84, ao=0.28)
        # Cut-back angular armored cheek wings framing the forward-projecting respirator muzzle!
        part.plate(V(0.062, pk.HEAD_Y['jaw'] + 0.004, front_v - 0.012), V(0.58, 0.0, 0.81), Y,
                   0.056, 0.050, 0.018, 'metal', shrink=0.78, ao=0.12)
    # BOLD projecting faceted chin respirator snout (+0.046m forward!) + aggressive dorsal fin crest!
    front_c = pk.head_front_z(shape, pk.HEAD_Y['jaw'] - 0.006, grow + 0.022)
    part.plate(V(0.0, pk.HEAD_Y['jaw'] - 0.006, front_c + 0.006), V(0.0, -0.18, 0.98), Y,
               0.066, 0.052, 0.034, 'metal', shrink=0.64, ao=0.10)
    part.plate(V(0.0, pk.HEAD_Y['jaw'] - 0.012, front_c + 0.038), V(0.0, -0.18, 0.98), Y,
               0.036, 0.026, 0.008, 'secondary', shrink=0.80, ao=-0.22)
    part.box(V(0.0, pk.HEAD_Y['crown'] + 0.020, pk.HEAD_Z - 0.014), (0.034, 0.026, 0.148), 'primary', taper=(0.70, 0.84), ao=0.16)


def headwear_cyber_breather_hair(part, shape=ENVELOPE):
    """Synty Street Punk stylized jagged anime swept hair (5 layered locks) + angular dual-filter gas mask."""
    part.skin = pk.SKIN_HEAD
    # Base sculpted hair volume + 5 layered asymmetrical swept hair locks so silhouette is truly jagged & stylized!
    pk.head_shell(part, 'hair', 0.019, front=BROW + 0.002, temple=BROW - 0.040, side=BROW - 0.064,
                  back=BROW - 0.132, top_lift=0.020, flare=0.018, shape=shape)
    front_h = pk.head_front_z(shape, BROW + 0.022, 0.021)
    top_y = pk.HEAD_Y['crown'] + 0.008
    # Layered forehead swept bangs + angled temple locks + swept crown crest locks!
    part.prism(V(-0.032, BROW + 0.064, front_h - 0.010), V(0.038, BROW - 0.010, front_h + 0.036),
               0.036, 0.006, 4, 'hair', up=Y, cap_start=False, ao=0.12)
    part.prism(V(0.034, BROW + 0.060, front_h - 0.012), V(0.088, BROW - 0.024, front_h + 0.018),
               0.032, 0.006, 4, 'hair', up=Y, cap_start=False, ao=0.10)
    part.prism(V(-0.048, BROW + 0.056, front_h - 0.014), V(-0.090, BROW - 0.022, front_h + 0.016),
               0.032, 0.006, 4, 'hair', up=Y, cap_start=False, ao=0.10)
    part.prism(V(0.014, top_y + 0.004, pk.HEAD_Z + 0.010), V(0.072, top_y + 0.032, pk.HEAD_Z - 0.068),
               0.036, 0.008, 4, 'hair', up=Y, cap_start=False, ao=0.12)
    part.prism(V(-0.022, top_y + 0.002, pk.HEAD_Z + 0.004), V(-0.074, top_y + 0.026, pk.HEAD_Z - 0.072),
               0.034, 0.008, 4, 'hair', up=Y, cap_start=False, ao=0.10)
    # Sculpted angular stealth respirator mask wrapping nose bridge & jaw!
    y_bot, y_mid, y_top = pk.HEAD_Y['chin'] + 0.006, pk.HEAD_Y['jaw'] + 0.014, pk.HEAD_Y['cheek'] + 0.010
    m_rings = []
    for y_val, g_val in ((y_bot, 0.016), (y_mid, 0.028), (y_top, 0.018)):
        r = pk.head_ring(shape, y_val, g_val)
        m_rings.append([r[0], r[1], r[2], r[3]])
    part.loft(m_rings, 'secondary', closed=False, toward=Z, ao=-0.10)
    front_m = pk.head_front_z(shape, y_mid, 0.024)
    with part.mirrored():
        part.prism(V(0.038, y_mid - 0.004, front_m - 0.002), V(0.068, y_mid - 0.008, front_m + 0.030),
                   0.028, 0.026, 4, 'secondary', up=Y, cap_start=False, cap_end=True, ao=-0.04)
        part.prism(V(0.067, y_mid - 0.008, front_m + 0.029), V(0.074, y_mid - 0.009, front_m + 0.037),
                   0.020, 0.018, 4, 'accent', up=Y, cap_start=False, cap_end=True, ao=0.28)


def headwear_cyber_bucket_visor(part, shape=ENVELOPE):
    """Synty Streetwear Tech Bucket Hat with glowing band, buckle & sleek cyber-shades tucked under the brim."""
    part.skin = pk.SKIN_HEAD
    low = BROW + 0.006
    base = pk.head_ring(shape, low, 0.018)
    band = pk.head_ring(shape, low + 0.030, 0.020)
    crown = [V(p.x * 0.90, pk.HEAD_Y['crown'] + 0.022, pk.HEAD_Z + (p.z - pk.HEAD_Z) * 0.92)
             for p in pk.head_ring(shape, pk.HEAD_Y['upper'], 0.016)]
    part.loft([base, band, crown], 'secondary', cap_end=True,
              band_regions=['accent', 'secondary'], band_ao=[0.28, 0.0])
    front_b = pk.head_front_z(shape, low + 0.015, 0.021)
    part.plate(V(0.0, low + 0.015, front_b + 0.002), Z, Y, 0.048, 0.022, 0.008, 'metal', shrink=0.84, ao=0.12)
    # Sleek glowing amber cyber-shades clearly visible just below the sloped bucket brim!
    eye_y = pk.HEAD_Y['cheek'] + 0.013
    front_e = pk.head_front_z(shape, eye_y, 0.018)
    part.plate(V(0.0, eye_y, front_e + 0.002), Z, Y, 0.120, 0.022, 0.009, 'accent', shrink=0.88, ao=0.28)
    # Wide downward-sloped streetwear bucket brim lifted slightly in front so glowing cyber-shades gleam cleanly!
    brim_in = pk.head_ring(shape, low + 0.002, 0.016)
    brim_out = [
        V(p.x * 1.44, low - (0.008 if i in (1, 2) else 0.026), pk.HEAD_Z + (p.z - pk.HEAD_Z) * 1.44)
        for i, p in enumerate(brim_in)
    ]
    part.loft([brim_in, brim_out], 'secondary', two_sided=True, thickness=0.005, ao=-0.02, inner_ao=-0.14)
    _hat_hair(part, shape, back=-0.112, grow=0.011)


def headwear_cyber_merc_hair(part, shape=ENVELOPE):
    """Synty Asymmetric Techwear Hair: exposed right brow/eye, sweeping diagonal left fringe lock, high ponytail & glowing ear comm-pod."""
    part.skin = pk.SKIN_HEAD
    # High lifted hairline above the brow so the right eye & brow read completely open!
    pk.head_shell(part, 'hair', 0.015, front=BROW + 0.028, temple=BROW - 0.010, side=BROW - 0.044,
                  back=BROW - 0.105, top_lift=0.016, flare=0.012, shape=shape)
    front_h = pk.head_front_z(shape, BROW + 0.026, 0.018)
    # Bold asymmetric sweeping diagonal fringe across the LEFT temple while leaving RIGHT brow completely exposed!
    part.prism(V(-0.028, BROW + 0.058, front_h - 0.006), V(0.072, BROW - 0.042, front_h + 0.024),
               0.038, 0.007, 4, 'hair', up=Y, cap_start=False, ao=0.10)
    part.prism(V(0.024, BROW + 0.056, front_h - 0.014), V(0.096, BROW - 0.058, front_h + 0.004),
               0.032, 0.006, 4, 'hair', up=Y, cap_start=False, ao=0.08)
    # Swept top hair tuft + high angular Synty ponytail w/ glowing cyan hair tie!
    back_z = pk.HEAD_Z - 0.095
    top_y = pk.HEAD_Y['crown'] + 0.004
    part.prism(V(0.0, top_y - 0.006, back_z + 0.012), V(0.0, top_y + 0.024, back_z - 0.034),
               0.028, 0.022, 4, 'accent', up=Y, cap_start=False, cap_end=True, ao=0.28)
    part.prism(V(0.0, top_y + 0.020, back_z - 0.026), V(0.012, BROW - 0.110, back_z - 0.082),
               0.036, 0.008, 4, 'hair', up=Z, cap_start=False, cap_end=True, ao=0.08)
    # Glowing cyan tactical ear comm-piece on the exposed right ear!
    sx_r = pk.head_side_x(shape, 1.848, 0.016)
    part.box(V(-sx_r - 0.004, 1.848, pk.HEAD_Z + 0.006), (0.018, 0.034, 0.026), 'accent', ao=0.28)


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
        part.prism(p_bot, p_top, 0.024, 0.026, 4, 'secondary', up=Z, cap_start=True, cap_end=True, ao=-0.04)
        part.prism(p_bot + V(0, 0, -0.022), p_top + V(0, 0, -0.022), 0.008, 0.008, 4, 'accent', up=Z, ao=0.28)
        part.prism(p_top - V(0.007, 0.011, 0), p_top + V(0.011, 0.018, 0), 0.042, 0.042, 4, 'metal', up=Z, ao=0.14)
        part.prism(p_top + V(0.011, 0.018, 0), p_hilt, 0.018, 0.017, 4, 'metal', up=Z, cap_end=True, ao=0.12)
    with part.mirrored():
        _shoulder_strap(part, body, 'secondary', low_front=1.28)


def back_cyber_jet_thruster(part, body):
    """Compact dark charcoal & titanium twin exo-thrusters with glowing exhaust cones."""
    back = pk.torso_surface_z(body, 1.40, 0.0, 0.020, 'back')
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(body, 1.40, 0.0, 0.0, 'back')):
        part.box(V(0, 1.425, back - 0.048), (0.220, 0.265, 0.082), 'secondary', ao=-0.04)
        part.plate(V(0, 1.430, back - 0.090), -Z, Y, 0.104, 0.126, 0.010, 'accent', shrink=0.88, ao=0.28)
        for side in (-1, 1):
            part.tube([
                V(side * 0.118, 1.545, back - 0.060),
                V(side * 0.132, 1.295, back - 0.086),
            ], [0.042, 0.052], 6, 'metal', up=Z, cap_start=True, cap_end=True, ao=0.12)
            part.prism(V(side * 0.132, 1.295, back - 0.086), V(side * 0.136, 1.245, back - 0.094),
                       0.040, 0.026, 6, 'accent', up=Z, cap_start=False, cap_end=True, ao=0.28)
    with part.mirrored():
        _shoulder_strap(part, body, 'secondary', low_front=1.28)


def back_cyber_cat_tail(part, body):
    """Synty Iconic Curved Cyber-Cat Mechanical Tail sweeping out & up from the waist w/ blazing glowing tip!"""
    back = pk.torso_surface_z(body, 1.15, 0.0, 0.016, 'back')
    skin_tail = pk.rigid(pelvis=0.72, spine_01=0.28)
    with part.skinned(skin_tail), part.anchored(pk.torso_point(body, 1.15, 0.0, 0.0, 'back')):
        # Articulated white mechanical tail curving cleanly back, out to +X, and playfully UP (zero leg clip!).
        pts = [
            V(0.0, 1.145, back - 0.014),
            V(0.055, 1.125, back - 0.135),
            V(0.145, 1.155, back - 0.235),
            V(0.220, 1.245, back - 0.285),
            V(0.255, 1.355, back - 0.280),
            V(0.245, 1.440, back - 0.245),
        ]
        part.tube(pts, [0.020, 0.022, 0.022, 0.021, 0.022, 0.018], 6, 'primary', up=Y,
                  cap_start=True, cap_end=True,
                  band_regions=['secondary', 'primary', 'secondary', 'primary', 'accent'],
                  band_ao=[-0.10, 0.08, -0.10, 0.10, 0.28])


# --------------------------------------------------------------------------
# 5 Synty POLYGON Sci-Fi Cyber City Held Items (hand_r <= 192, hand_l <= 152)
# --------------------------------------------------------------------------

def held_cyber_riot_shield(part):
    """Synty 'CEASE' Glowing Energy Riot Shield (hand_l arm-mounted): bold wide steel bezel + blazing energy barrier."""
    offset, centre = 0.115, 0.045
    outline = [(-0.24, 0.40), (0.24, 0.40), (0.27, 0.33), (0.27, -0.33),
               (0.24, -0.40), (-0.24, -0.40), (-0.27, -0.33), (-0.27, 0.33)]
    part.slab([V(offset, y, centre + z) for z, y in outline], 0.018, 'accent', normal=X, shrink=0.96, back=True, ao=0.28)
    part.box(V(offset + 0.010, 0.375, centre), (0.046, 0.076, 0.510), 'secondary', taper=(0.88, 0.92), ao=-0.04)
    part.box(V(offset + 0.010, -0.375, centre), (0.046, 0.076, 0.510), 'secondary', taper=(0.88, 0.92), ao=-0.04)
    for sz in (-0.255, 0.255):
        part.box(V(offset + 0.012, 0.0, centre + sz), (0.034, 0.670, 0.036), 'secondary', ao=-0.02)
    part.box(V(offset + 0.012, 0.0, centre), (0.030, 0.700, 0.048), 'metal', ao=0.10)
    part.box(V(offset + 0.018, 0.0, centre), (0.042, 0.195, 0.210), 'metal', ao=0.12)
    part.plate(V(offset + 0.042, 0.0, centre), X, Y, 0.128, 0.118, 0.008, 'secondary', shrink=0.86, ao=-0.10)
    part.tube([V(0, -0.068, 0), V(0, 0.068, 0)], [0.015, 0.015], 4, 'secondary', up=Z)
    for height in (0.068, -0.068):
        part.tube([V(0.0, height, 0.0), V(offset + 0.004, height * 1.04, 0.010)], [0.012, 0.010], 4, 'secondary',
                  up=Z, ao=-0.1)


def held_cyber_energy_sword(part):
    """Synty Iconic Glowing Cyber Greatsword (hand_r): winged crossguard, dark-steel core & blazing energy edge."""
    part.tube([V(0, -0.110, 0), V(0, 0.0, 0), V(0, 0.110, 0)], [0.019, 0.021, 0.019], 6, 'secondary',
              up=Z, cap_start=True, cap_end=True)
    part.box(V(0, -0.125, 0), (0.038, 0.036, 0.042), 'metal', ao=0.12)
    part.box(V(0, 0.125, 0.0), (0.040, 0.036, 0.240), 'metal', taper=(0.86, 0.68), ao=0.14)
    for sz in (-1, 1):
        part.prism(V(0, 0.132, sz * 0.092), V(0, 0.195, sz * 0.145), 0.022, 0.006, 4, 'metal', up=X, cap_start=False, ao=0.12)
    part.plate(V(0, 0.125, 0.0), X, Y, 0.052, 0.052, 0.026, 'accent', shrink=0.70, ao=0.28)
    part.loft([
        [V(-0.008, 0.142, -0.056), V(0.008, 0.142, -0.056), V(0.008, 0.142, 0.056), V(-0.008, 0.142, 0.056)],
        [V(-0.007, 0.840, -0.068), V(0.007, 0.840, -0.068), V(0.007, 0.840, 0.068), V(-0.007, 0.840, 0.068)],
    ], 'accent', tip_end=V(0.0, 1.040, 0.0), ao=0.28)
    part.loft([
        [V(-0.011, 0.146, -0.030), V(0.011, 0.146, -0.030), V(0.011, 0.146, 0.030), V(-0.011, 0.146, 0.030)],
        [V(-0.009, 0.760, -0.032), V(0.009, 0.760, -0.032), V(0.009, 0.760, 0.032), V(-0.009, 0.760, 0.032)],
    ], 'secondary', tip_end=V(0.0, 0.900, 0.0), ao=-0.04)


def held_cyber_stun_baton(part):
    """Synty Riot Trooper Shock Stun Baton (hand_r): armored hand-cage, shock shaft & glowing high-voltage rod."""
    part.tube([V(0, -0.105, 0), V(0, 0.0, 0), V(0, 0.115, 0)], [0.019, 0.021, 0.020], 6, 'secondary',
              up=Z, cap_start=True, cap_end=True, ao=-0.04)
    part.box(V(0, 0.125, 0.0), (0.052, 0.030, 0.064), 'metal', ao=0.12)
    part.box(V(0, 0.015, 0.046), (0.016, 0.185, 0.016), 'metal', ao=0.10)
    part.tube([V(0, 0.135, 0), V(0, 0.320, 0)], [0.023, 0.026], 6, 'secondary', up=Z, cap_end=True, ao=-0.02)
    part.tube([V(0, 0.320, 0), V(0, 0.690, 0)], [0.025, 0.022], 6, 'accent', up=Z, cap_end=True, ao=0.28)
    for sz in (-0.022, 0.022):
        part.box(V(0, 0.725, sz), (0.012, 0.072, 0.012), 'metal', ao=0.14)


def held_cyber_plasma_rifle(part):
    """Synty Chunky Two-Tone Sci-Fi Pulse Rifle with angled shroud, glowing plasma core & holo-scope (hand_r)."""
    xform = Matrix.Translation(V(-0.017, 0.018, 0.022)) @ Matrix.Rotation(math.radians(-13), 4, 'Y')
    with part.placed(xform):
        grip = Matrix.Rotation(math.radians(-14), 4, 'X')
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ grip):
            part.box(V(0, 0, 0), (0.022, 0.094, 0.044), 'secondary', taper=0.90)
        part.box(V(0, 0.078, 0.305), (0.048, 0.052, 0.500), 'metal', taper=(0.88, 0.96), ao=0.12)
        part.box(V(0, 0.036, 0.265), (0.038, 0.036, 0.390), 'secondary', ao=-0.06)
        part.box(V(0, 0.062, 0.610), (0.044, 0.068, 0.195), 'primary', taper=(0.86, 0.94), ao=0.08)
        part.box(V(0, 0.064, 0.740), (0.028, 0.036, 0.085), 'secondary', ao=-0.04)
        part.box(V(0, 0.126, 0.250), (0.038, 0.046, 0.165), 'secondary', taper=(0.86, 0.90), ao=-0.02)
        part.plate(V(0, 0.126, 0.334), Z, Y, 0.028, 0.030, 0.006, 'accent', ao=0.28)
        for side in (-1, 1):
            part.box(V(side * 0.026, 0.068, 0.370), (0.012, 0.030, 0.360), 'accent', ao=0.28)
            part.box(V(side * 0.025, 0.038, 0.490), (0.010, 0.016, 0.160), 'metal', ao=0.12)
        part.box(V(0, 0.012, 0.165), (0.024, 0.048, 0.054), 'secondary', ao=-0.06)


def held_cyber_energy_pistol(part):
    """Synty Chunky Dual-Tone Sci-Fi Hand-Cannon with heavy barrel shroud, handguard & glowing vents (hand_r)."""
    xform = Matrix.Translation(V(-0.014, 0.016, 0.022)) @ Matrix.Rotation(math.radians(-12), 4, 'Y')
    with part.placed(xform):
        grip = Matrix.Rotation(math.radians(-14), 4, 'X')
        with part.placed(Matrix.Translation(V(0, -0.014, 0.0)) @ grip):
            part.box(V(0, 0, 0), (0.022, 0.092, 0.040), 'secondary', taper=0.90)
        part.box(V(0, 0.072, 0.115), (0.044, 0.048, 0.285), 'primary', taper=(0.88, 0.94), ao=0.10)
        part.box(V(0, 0.036, 0.135), (0.034, 0.032, 0.220), 'secondary', ao=-0.06)
        part.box(V(0, 0.058, 0.270), (0.032, 0.046, 0.068), 'metal', ao=0.12)
        part.box(V(0, 0.104, 0.065), (0.024, 0.022, 0.085), 'secondary', ao=-0.02)
        part.box(V(0, 0.008, 0.095), (0.022, 0.016, 0.090), 'metal', ao=0.10)
        for side in (-1, 1):
            part.box(V(side * 0.023, 0.068, 0.145), (0.009, 0.022, 0.185), 'accent', ao=0.28)


def _gun_slab(part, pts, half_w, role, taper=1.0, ao=0.0):
    """Extrude a convex side outline across X. A point is (z, y) or (z, y, width scale). `taper` narrows the top.

    A width scale below 1 on the rear points makes a narrow tang, so the receiver stays clear of the palm.
    """
    low = min(point[1] for point in pts)
    high = max(point[1] for point in pts)

    def half(point):
        scale = point[2] if len(point) > 2 else 1.0
        return half_w * scale * (1.0 + (taper - 1.0) * (point[1] - low) / (high - low))

    part.loft([[V(side * half(point), point[1], point[0]) for point in pts] for side in (-1, 1)], role,
              cap_start=True, cap_end=True, ao=ao)


def _gun_grip(part, rake=-14.0, y=-0.016, z=-0.004, depth=0.044, taper=0.90):
    """Raked pistol grip on the grip centre. The palm contract depends on this box."""
    with part.placed(Matrix.Translation(V(0, y, z)) @ Matrix.Rotation(math.radians(rake), 4, 'X')):
        part.box(V(0, 0, 0), (0.022, 0.094, depth), 'secondary', taper=taper)


def _gun_trigger(part, z0=0.012, z1=0.105, top=0.028):
    """Solid trigger plate that joins the frame to the front of the grip."""
    _gun_slab(part, [(z0, top), (z1, top), (z1 - 0.016, 0.002), (z0 + 0.010, -0.008)], 0.006, 'metal', ao=0.06)


def _gun_bipod(part, z0, z1, y):
    """Folded bipod: two three-sided legs that lie under the forend."""
    for side in (-1, 1):
        part.prism(V(side * 0.011, y, z0), V(side * 0.014, y - 0.004, z1), 0.008, 0.006, 3, 'metal', up=Y, ao=0.08)


def held_cyber_tactical_pistol(part):
    """Suppressed cyber sidearm: cut slide, dust cover, hex suppressor, laser module & micro red-dot (hand_r)."""
    xform = Matrix.Translation(V(-0.014, 0.016, 0.022)) @ Matrix.Rotation(math.radians(-12), 4, 'Y')
    with part.placed(xform):
        _gun_grip(part, y=-0.014, z=0.0, depth=0.040)
        part.box(V(0, -0.063, -0.012), (0.026, 0.016, 0.046), 'metal', taper=(0.90, 0.94), ao=0.12)
        _gun_trigger(part, z0=0.010, z1=0.100, top=0.032)
        # Dark frame with a dust cover, and the slide with a cut rear corner.
        _gun_slab(part, [(-0.016, 0.028), (0.186, 0.032), (0.186, 0.054), (-0.016, 0.054)], 0.014, 'secondary', ao=-0.06)
        _gun_slab(part, [(-0.022, 0.050), (0.194, 0.050), (0.194, 0.086), (-0.008, 0.086), (-0.022, 0.072)], 0.016,
                  'metal', taper=0.84, ao=0.14)
        # Locking collar and hex suppressor.
        part.box(V(0, 0.067, 0.204), (0.036, 0.036, 0.026), 'primary', ao=0.10)
        part.tube([V(0, 0.067, 0.214), V(0, 0.067, 0.400)], [0.0195, 0.0185], 6, 'secondary', up=Y,
                  cap_start=True, cap_end=True, ao=-0.04)
        # Under-barrel laser module with a glowing emitter.
        part.box(V(0, 0.020, 0.150), (0.022, 0.024, 0.070), 'secondary', ao=-0.04)
        part.plate(V(0, 0.020, 0.185), Z, Y, 0.014, 0.014, 0.005, 'accent', ao=0.28)
        # Micro red-dot optic with a glowing lens, and one status bar that shows on both sides of the slide.
        part.box(V(0, 0.097, 0.034), (0.024, 0.024, 0.046), 'secondary', taper=(0.88, 0.92), ao=-0.02)
        part.plate(V(0, 0.097, 0.057), Z, Y, 0.016, 0.014, 0.004, 'accent', ao=0.28)
        part.box(V(0, 0.068, 0.100), (0.036, 0.010, 0.120), 'accent', ao=0.28)


def held_cyber_shotgun(part):
    """Pump-action combat shotgun: cut receiver, twin tubes, hex pump with collar, heat shield & breacher brake (hand_r)."""
    xform = Matrix.Translation(V(-0.017, 0.018, 0.022)) @ Matrix.Rotation(math.radians(-13), 4, 'Y')
    with part.placed(xform):
        _gun_grip(part)
        _gun_trigger(part)
        # One receiver outline: raked rear tang, flat top rail and a chamfered front.
        _gun_slab(part, [(-0.018, 0.026, 0.5), (0.060, 0.026), (0.330, 0.026), (0.352, 0.050), (0.352, 0.094),
                         (0.330, 0.104), (0.050, 0.104), (-0.018, 0.074, 0.5)], 0.022, 'primary', taper=0.86, ao=0.10)
        # Barrel over tubular magazine, with a heat shield and a front bead.
        part.tube([V(0, 0.084, 0.340), V(0, 0.084, 0.745)], [0.017, 0.016], 5, 'metal', up=Y, cap_end=True, ao=0.12)
        part.tube([V(0, 0.050, 0.300), V(0, 0.050, 0.700)], [0.014, 0.014], 5, 'metal', up=Y, cap_end=True, ao=0.06)
        part.box(V(0, 0.098, 0.500), (0.034, 0.012, 0.270), 'secondary', taper=(0.80, 0.96), ao=-0.02)
        part.box(V(0, 0.110, 0.622), (0.008, 0.014, 0.020), 'accent', ao=0.28)
        # Hex pump forend above the support hand, with a square action collar.
        part.tube([V(0, 0.052, 0.285), V(0, 0.052, 0.495)], [0.026, 0.024], 6, 'secondary', up=Y,
                  cap_start=True, cap_end=True, ao=-0.04)
        part.box(V(0, 0.052, 0.390), (0.054, 0.052, 0.044), 'primary', ao=0.10)
        # Flared breacher brake.
        part.box(V(0, 0.072, 0.755), (0.040, 0.074, 0.050), 'metal', up=Z, right=X, taper=(1.14, 1.10), ao=0.14)
        # Holographic sight with a glowing window, and one shell-counter bar that shows on both sides.
        part.box(V(0, 0.118, 0.175), (0.030, 0.030, 0.090), 'secondary', taper=(0.86, 0.92), ao=-0.02)
        part.plate(V(0, 0.118, 0.221), Z, Y, 0.022, 0.020, 0.005, 'accent', ao=0.28)
        part.box(V(0, 0.070, 0.200), (0.050, 0.016, 0.190), 'accent', ao=0.28)


def held_cyber_sniper(part):
    """Rail sniper rifle: cut receiver, raked magazine, split accelerator rails, belled scope & folded bipod (hand_r)."""
    xform = Matrix.Translation(V(-0.017, 0.018, 0.022)) @ Matrix.Rotation(math.radians(-13), 4, 'Y')
    with part.placed(xform):
        _gun_grip(part)
        _gun_trigger(part, top=0.026)
        _gun_slab(part, [(-0.018, 0.024, 0.58), (0.060, 0.024), (0.360, 0.024), (0.385, 0.046), (0.385, 0.090),
                         (0.350, 0.100), (0.050, 0.100), (-0.018, 0.070, 0.58)], 0.019, 'primary', taper=0.86, ao=0.10)
        _gun_slab(part, [(0.150, 0.030), (0.215, 0.030), (0.204, -0.018), (0.153, -0.012)], 0.012, 'secondary', ao=-0.08)
        # Handguard, folded bipod, twin accelerator rails with a glowing core, and the slotted brake.
        part.box(V(0, 0.062, 0.480), (0.036, 0.200, 0.042), 'secondary', up=Z, right=X, taper=(0.80, 0.86), ao=-0.04)
        _gun_bipod(part, 0.540, 0.720, 0.038)
        part.box(V(0, 0.090, 0.740), (0.018, 0.016, 0.540), 'metal', ao=0.14)
        part.box(V(0, 0.056, 0.730), (0.018, 0.016, 0.520), 'metal', ao=0.10)
        part.box(V(0, 0.073, 0.720), (0.012, 0.020, 0.470), 'accent', ao=0.28)
        part.box(V(0, 0.073, 1.015), (0.034, 0.078, 0.056), 'metal', up=Z, right=X, taper=(1.12, 1.08), ao=0.14)
        # Scope: riser, tube with an objective bell and a glowing lens.
        part.box(V(0, 0.108, 0.175), (0.018, 0.020, 0.170), 'metal', ao=0.10)
        part.tube([V(0, 0.134, 0.020), V(0, 0.134, 0.250), V(0, 0.134, 0.345)], [0.016, 0.016, 0.024], 5,
                  'secondary', up=Y, cap_start=True, cap_end=True, ao=0.02)
        part.plate(V(0, 0.134, 0.347), Z, Y, 0.028, 0.028, 0.005, 'accent', ao=0.28)


def held_cyber_grenade(part):
    """Cyber EMP grenade: faceted shell with a glowing core band, 4 cage ribs, fuse, bent safety lever & pin (hand_r)."""
    # A 6-sided canister on the palm grip centre. The waist radius is 0.026 m, so minX stays above -0.032 m.
    part.lathe([
        (0.020, -0.054), (0.030, -0.038), (0.026, -0.012),
        (0.026, 0.012), (0.030, 0.038), (0.020, 0.054),
    ], 6, 'secondary', cap_start=True, cap_end=True,
        band_regions=['secondary', 'primary', 'accent', 'primary', 'secondary'],
        band_ao=[-0.06, 0.08, 0.28, 0.08, -0.06])
    # Cage ribs. They touch the shell at both shoulders.
    for sx in (-1, 1):
        for sz in (-1, 1):
            part.box(V(sx * 0.022, 0.0, sz * 0.022), (0.008, 0.084, 0.008), 'metal', ao=0.12)
    # Hex fuse neck and striker cap.
    part.lathe([(0.015, 0.054), (0.015, 0.068)], 6, 'metal', ao=0.06)
    part.box(V(0, 0.076, 0.0), (0.034, 0.016, 0.034), 'metal', taper=(0.86, 0.86), ao=0.12)
    # Safety lever: over the cap, then down the +Z side of the shell.
    part.box(V(0, 0.087, 0.012), (0.014, 0.006, 0.044), 'metal', ao=0.10)
    with part.placed(Matrix.Translation(V(0, 0.048, 0.038)) @ Matrix.Rotation(math.radians(6), 4, 'X')):
        part.box(V(0, 0, 0), (0.014, 0.076, 0.007), 'metal', ao=0.10)
    # Pull-pin through the cap, with a glowing arming tab on the -Z side.
    part.box(V(0, 0.076, -0.024), (0.026, 0.007, 0.020), 'accent', ao=0.26)


def held_cyber_revolver(part):
    """Heavy cyber revolver: one-piece frame, exposed 6-shot cylinder with charge ring, lugged barrel & hammer (hand_r)."""
    xform = Matrix.Translation(V(-0.014, 0.016, 0.022)) @ Matrix.Rotation(math.radians(-12), 4, 'Y')
    with part.placed(xform):
        _gun_grip(part, rake=-16.0, y=-0.014, z=0.0, depth=0.040, taper=0.88)
        part.box(V(0, -0.062, -0.014), (0.025, 0.014, 0.044), 'metal', ao=0.12)
        _gun_trigger(part, z0=0.010, z1=0.096, top=0.032)
        # Frame with a raked back strap, and the spurred hammer.
        _gun_slab(part, [(-0.014, 0.028), (0.126, 0.034), (0.126, 0.096), (0.012, 0.096), (-0.020, 0.064)], 0.013,
                  'secondary', ao=-0.04)
        with part.placed(Matrix.Translation(V(0, 0.094, -0.004)) @ Matrix.Rotation(math.radians(-30), 4, 'X')):
            part.box(V(0, 0, 0), (0.012, 0.028, 0.014), 'metal', ao=0.14)
        # Exposed 6-sided cylinder with a glowing charge ring.
        part.tube([V(0, 0.066, 0.044), V(0, 0.066, 0.116)], [0.0245, 0.0245], 6, 'metal', up=Y,
                  cap_start=True, cap_end=True, ao=0.12)
        part.tube([V(0, 0.066, 0.070), V(0, 0.066, 0.092)], [0.0262, 0.0262], 6, 'accent', up=Y, ao=0.28)
        # Barrel shroud with a cut muzzle, under-lug, top rib and a glowing sight blade.
        _gun_slab(part, [(0.120, 0.054), (0.322, 0.058), (0.338, 0.068), (0.338, 0.088), (0.120, 0.092)], 0.015,
                  'primary', taper=0.86, ao=0.10)
        part.box(V(0, 0.046, 0.212), (0.022, 0.176, 0.024), 'metal', up=Z, right=X, taper=(0.9, 0.6), ao=0.08)
        part.box(V(0, 0.096, 0.215), (0.012, 0.010, 0.180), 'secondary', ao=-0.02)
        part.box(V(0, 0.106, 0.310), (0.008, 0.016, 0.024), 'accent', ao=0.28)


def held_cyber_heavy_lmg(part):
    """Cyber squad LMG: cut receiver, feed cover, carry handle, box magazine, hex shroud & folded bipod (hand_r)."""
    xform = Matrix.Translation(V(-0.017, 0.018, 0.022)) @ Matrix.Rotation(math.radians(-13), 4, 'Y')
    with part.placed(xform):
        _gun_grip(part)
        _gun_slab(part, [(-0.018, 0.030, 0.42), (0.066, 0.030), (0.360, 0.030), (0.375, 0.050), (0.375, 0.104),
                         (0.060, 0.112), (-0.018, 0.080, 0.42)], 0.027, 'primary', taper=0.90, ao=0.10)
        part.box(V(0, 0.116, 0.205), (0.044, 0.018, 0.240), 'secondary', taper=(0.84, 0.96), ao=-0.04)
        # Carry handle: raked rear strut, top bar and front post.
        _gun_slab(part, [(0.120, 0.122), (0.140, 0.122), (0.170, 0.154), (0.150, 0.154)], 0.008, 'metal', ao=0.10)
        part.box(V(0, 0.147, 0.228), (0.016, 0.014, 0.156), 'metal', ao=0.12)
        part.box(V(0, 0.134, 0.296), (0.016, 0.030, 0.020), 'metal', ao=0.10)
        # Underslung box magazine with one ammo readout bar that shows on both sides.
        part.box(V(0, 0.020, 0.185), (0.068, 0.064, 0.092), 'secondary', taper=(0.92, 0.96), ao=-0.08)
        part.box(V(0, 0.020, 0.185), (0.072, 0.022, 0.064), 'accent', ao=0.28)
        # Hex barrel shroud with thermal vents, barrel, flared flash hider and the folded bipod.
        part.tube([V(0, 0.076, 0.365), V(0, 0.076, 0.570)], [0.027, 0.025], 6, 'metal', up=Y, cap_end=True, ao=0.12)
        part.box(V(0, 0.076, 0.462), (0.056, 0.016, 0.150), 'accent', ao=0.28)
        part.tube([V(0, 0.076, 0.560), V(0, 0.076, 0.785)], [0.018, 0.017], 5, 'metal', up=Y, cap_end=True, ao=0.12)
        part.box(V(0, 0.076, 0.805), (0.032, 0.068, 0.034), 'secondary', up=Z, right=X, taper=(1.16, 1.16), ao=-0.02)
        _gun_bipod(part, 0.540, 0.730, 0.046)


def held_cyber_launcher(part):
    """Twin-cell micro-missile launcher: chamfered housing, blast collar, exhaust bell, foregrip & targeting pod (hand_r)."""
    xform = Matrix.Translation(V(-0.017, 0.018, 0.022)) @ Matrix.Rotation(math.radians(-13), 4, 'Y')
    with part.placed(xform):
        _gun_grip(part)
        _gun_trigger(part, top=0.040)
        # Lower chassis rail from the grip tang to the collar, and the foregrip. The rail underside and the
        # foregrip keep the envelope that the support hand of Ranged_2H_Aiming clears on body_athletic.
        _gun_slab(part, [(-0.016, 0.022, 0.58), (0.075, 0.039), (0.480, 0.039), (0.480, 0.066), (-0.016, 0.066, 0.58)],
                  0.019, 'secondary', ao=-0.06)
        part.box(V(0, 0.024, 0.285), (0.024, 0.050, 0.034), 'secondary', taper=0.90, ao=-0.04)
        # Housing with chamfered long edges, flared blast collar and a necked exhaust bell.
        part.box(V(0, 0.104, 0.300), (0.072, 0.440, 0.086), 'primary', up=Z, right=X, corner=0.016, ao=0.10)
        part.box(V(0, 0.104, 0.540), (0.076, 0.052, 0.090), 'metal', up=Z, right=X, taper=(1.12, 1.10), ao=0.14)
        part.box(V(0, 0.104, 0.066), (0.064, 0.044, 0.076), 'metal', up=Z, right=X, taper=(0.84, 0.86), ao=0.08)
        # Dark muzzle face with two glowing warhead tips.
        part.plate(V(0, 0.104, 0.566), Z, Y, 0.056, 0.074, 0.004, 'secondary', shrink=0.92, ao=-0.16)
        for ty in (0.124, 0.084):
            part.box(V(0, ty, 0.572), (0.026, 0.022, 0.014), 'accent', ao=0.28)
        # Outboard targeting pod with a glowing lens, flip-up sight and the inboard status strip.
        part.box(V(-0.048, 0.118, 0.275), (0.028, 0.038, 0.145), 'secondary', ao=-0.02)
        part.plate(V(-0.048, 0.118, 0.349), Z, Y, 0.020, 0.026, 0.005, 'accent', ao=0.28)
        part.box(V(0, 0.156, 0.200), (0.014, 0.020, 0.050), 'metal', ao=0.12)
        part.box(V(0.036, 0.104, 0.305), (0.007, 0.022, 0.260), 'accent', ao=0.28)


def held_cyber_flashbang(part):
    """Cyber flashbang: hex core with 6 glowing flash ports, hex shock bumpers, arming collar, lever & pin (hand_r)."""
    # A tall 6-sided core on the palm grip centre. The largest radius is 0.027 m, so minX stays above -0.032 m.
    part.lathe([(0.022, -0.058), (0.022, 0.050)], 6, 'metal', ao=0.12)
    part.lathe([(0.027, -0.075), (0.027, -0.056)], 6, 'secondary', cap_start=True, cap_end=True, ao=-0.08)
    part.lathe([(0.027, 0.052), (0.027, 0.070)], 6, 'secondary', cap_start=True, cap_end=True, ao=-0.06)
    part.lathe([(0.0245, 0.036), (0.0245, 0.052)], 6, 'primary', ao=0.10)
    # Three bars go through the core. Each bar shows a glowing flash port on two opposite facets.
    for k in range(3):
        with part.placed(Matrix.Rotation(math.radians(60.0 * k), 4, 'Y')):
            part.box(V(0, -0.012, 0), (0.0415, 0.066, 0.012), 'accent', ao=0.28)
    # Striker cap, safety lever over the cap and down the +Z side, and the pull-pin.
    part.box(V(0, 0.080, 0.0), (0.028, 0.020, 0.030), 'metal', taper=(0.86, 0.86), ao=0.14)
    part.box(V(0, 0.093, 0.010), (0.012, 0.006, 0.040), 'metal', ao=0.10)
    with part.placed(Matrix.Translation(V(0, 0.050, 0.033)) @ Matrix.Rotation(math.radians(4), 4, 'X')):
        part.box(V(0, 0, 0), (0.012, 0.084, 0.007), 'metal', ao=0.10)
    part.box(V(0, 0.082, -0.022), (0.024, 0.007, 0.020), 'accent', ao=0.26)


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
    ('headwear', headwear_cyber_merc_hair, 'Asymmetric Cyber Ponytail', {'hides_hair': True}),
    ('back', back_cyber_katana_sheath, 'Diagonal Katana Scabbard', {}),
    ('back', back_cyber_jet_thruster, 'Twin Exo-Thruster Pack', {}),
    ('back', back_cyber_cat_tail, 'Cyber-Cat Mechanical Tail', {}),
]

CYBERPUNK_EXTRA_HELD = [
    (held_cyber_riot_shield, 'Energy Riot Shield', 'hand_l'),
    (held_cyber_energy_sword, 'Cyber Energy Greatsword', 'hand_r'),
    (held_cyber_stun_baton, 'Riot Shock Baton', 'hand_r'),
    (held_cyber_plasma_rifle, 'Sci-Fi Pulse Rifle', 'hand_r'),
    (held_cyber_energy_pistol, 'Cyber Rail Blaster', 'hand_r'),
    (held_cyber_tactical_pistol, 'Suppressed Cyber Pistol', 'hand_r'),
    (held_cyber_shotgun, 'Cyber Pump Shotgun', 'hand_r'),
    (held_cyber_sniper, 'Cyber Rail Sniper', 'hand_r'),
    (held_cyber_grenade, 'Cyber EMP Grenade', 'hand_r'),
    (held_cyber_revolver, 'Cyber Heavy Revolver', 'hand_r'),
    (held_cyber_heavy_lmg, 'Cyber Squad LMG', 'hand_r'),
    (held_cyber_launcher, 'Cyber Micro-Missile Launcher', 'hand_r'),
    (held_cyber_flashbang, 'Cyber Flashbang Grenade', 'hand_r'),
]


def cyberpunk_extra_presets(preset_fn):
    """Build 12 named Synty POLYGON Sci-Fi Cyber City-benchmarked presets w/ true 5.8-head Synty heroic proportions."""
    return [
        # ---- Row 1: Trenchcoat Detective, Quad-Optic Riot Trooper, Lime Heavy Soldier, Crimson Cyber-Knight ----
        preset_fn('cyberpunk', 'cyber_corp_exec', 'Cyber Detective', 'Walk_Formal_Loop',
                  {'skin': '#ecc4a8', 'hair': '#26242c', 'primary': '#2d3d62', 'secondary': '#222836',
                   'accent': '#38f5e8', 'metal': '#eef4fa', 'eye': '#38f5e8'},
                  body='body_athletic', head='head_angular', hair='hair_swept',
                  torso='torso_cyber_trenchcoat', legs='legs_cyber_street_cargos',
                  headwear='headwear_cyber_visor', back='back_cyber_katana_sheath',
                  height=1.00, legRatio=0.92, headScale=1.12, shoulderWidth=1.18, torsoBulk=1.12, waistScale=0.96, limbThickness=1.14, handScale=1.16, footScale=1.18,
                  faceJaw=0.25, faceNose=0.20, faceBrow=-0.35, faceSmile=-0.15),
        preset_fn('cyberpunk', 'cyber_heavy_trooper', 'Riot Quad-Trooper', 'Idle_Shield_Loop',
                  {'skin': '#bc8358', 'hair': '#262830', 'primary': '#ec7424', 'secondary': '#222836',
                   'accent': '#ff3634', 'metal': '#b8c8de', 'eye': '#ff3634'},
                  body='body_heavy', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_cyber_heavy_exo', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_quad_helm', right='held_cyber_stun_baton', left='held_cyber_riot_shield',
                  height=1.04, legRatio=0.90, headScale=0.98, shoulderWidth=1.40, torsoBulk=1.34, waistScale=0.96, limbThickness=1.22, handScale=1.16, footScale=1.20,
                  faceJaw=0.55, faceBrow=-0.45),
        preset_fn('cyberpunk', 'cyber_corp_sec', 'Heavy Lime Soldier', 'Ranged_2H_Aiming',
                  {'skin': '#d8a67e', 'hair': '#2e2a26', 'primary': '#466648', 'secondary': '#212734',
                   'accent': '#72ff3c', 'metal': '#a8bad0', 'eye': '#72ff3c'},
                  body='body_heavy', head='head_hero', hair='hair_short_part',
                  torso='torso_cyber_heavy_exo', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_soldier_helm', back='back_cyber_jet_thruster',
                  right='held_cyber_plasma_rifle',
                  height=1.03, legRatio=0.90, headScale=0.98, shoulderWidth=1.18, torsoBulk=1.12, waistScale=0.94, limbThickness=1.04, handScale=1.00, footScale=1.18,
                  faceJaw=0.40, faceBrow=-0.35),
        preset_fn('cyberpunk', 'cyber_street_samurai', 'Crimson Cyber-Knight', 'Idle_Shield_Loop',
                  {'skin': '#e4b894', 'hair': '#22242e', 'primary': '#cc2c3a', 'secondary': '#1f2534',
                   'accent': '#38f4ff', 'metal': '#dce6f4', 'eye': '#38f4ff'},
                  body='body_heavy', head='head_angular', hair='hair_swept',
                  torso='torso_cyber_heavy_exo', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_soldier_helm', right='held_cyber_energy_sword',
                  height=1.02, legRatio=0.90, headScale=0.98, shoulderWidth=1.36, torsoBulk=1.28, waistScale=0.92, limbThickness=1.18, handScale=1.14, footScale=1.18,
                  faceJaw=0.35, faceBrow=-0.50, faceSmile=-0.30),
        # ---- Row 2: Cyber Cowboy Merc, Teal Techwear Merc, Breather Street Punk, Street Hoodie Runner ----
        preset_fn('cyberpunk', 'cyber_bounty_hunter', 'Cyber Cowboy Merc', 'Pistol_Idle_Loop',
                  {'skin': '#945d3b', 'hair': '#25242a', 'primary': '#425676', 'secondary': '#222836',
                   'accent': '#ff3640', 'metal': '#c2d2e6', 'eye': '#ff3640'},
                  body='body_heavy', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_cyber_street_vest', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_cowboy_mask', right='held_cyber_energy_pistol',
                  height=1.02, legRatio=0.90, headScale=1.06, shoulderWidth=1.28, torsoBulk=1.20, waistScale=0.94, limbThickness=1.12, handScale=1.12, footScale=1.18,
                  faceJaw=0.60, faceBrow=-0.45, faceSmile=-0.25),
        preset_fn('cyberpunk', 'cyber_bio_mechanic', 'Techwear Mercenary', 'Pistol_Idle_Loop',
                  {'skin': '#f0cab0', 'hair': '#22242e', 'primary': '#2ea08e', 'secondary': '#222836',
                   'accent': '#3ef5e8', 'metal': '#eef4fa', 'eye': '#3ef5e8'},
                  body='body_slim', head='head_cheerful', hair='hair_ponytail',
                  torso='torso_cyber_cropped_tech', legs='legs_cyber_shorts_prosthetics',
                  headwear='headwear_cyber_merc_hair', back='back_cyber_katana_sheath', right='held_cyber_energy_pistol',
                  height=0.95, legRatio=0.95, headScale=1.10, shoulderWidth=1.12, torsoBulk=1.04, waistScale=0.84, limbThickness=1.02, handScale=1.10, footScale=1.14,
                  faceJaw=-0.25, faceBrow=-0.20, faceSmile=0.15),
        preset_fn('cyberpunk', 'cyber_ripperdoc', 'Breather Street Punk', 'Idle_FoldArms_Loop',
                  {'skin': '#e4b898', 'hair': '#eef4fc', 'primary': '#38508a', 'secondary': '#212734',
                   'accent': '#3cf4ff', 'metal': '#dce6f4', 'eye': '#3cf4ff'},
                  body='body_athletic', head='head_angular', hair='hair_short_part',
                  torso='torso_cyber_street_vest', legs='legs_cyber_street_cargos',
                  headwear='headwear_cyber_breather_hair', back='back_cyber_katana_sheath',
                  height=0.99, legRatio=0.92, headScale=1.14, shoulderWidth=1.16, torsoBulk=1.12, limbThickness=1.14, handScale=1.16, footScale=1.18,
                  faceJaw=-0.10, faceBrow=-0.35, faceSmile=0.10),
        preset_fn('cyberpunk', 'cyber_drone_rigger', 'Hoodie Tech Runner', 'Walk_Loop',
                  {'skin': '#8e5a3b', 'hair': '#242028', 'primary': '#dfd6c8', 'secondary': '#242b3a',
                   'accent': '#ff9420', 'metal': '#a8b8ce', 'eye': '#ff9420'},
                  body='body_slim', head='head_hero', hair='hair_short_part',
                  torso='torso_cyber_street_hoodie', legs='legs_cyber_shorts_prosthetics',
                  headwear='headwear_cyber_bucket_visor',
                  height=0.95, legRatio=0.91, headScale=1.08, shoulderWidth=1.22, torsoBulk=1.22, waistScale=1.12, limbThickness=0.98, handScale=1.12, footScale=1.22,
                  faceJaw=-0.15, faceBrow=0.15, faceSmile=0.35),
        # ---- Row 3: Wasteland Heavy Merc, Cyber-Cat Screen Idol, Violet Street Runner, Ceramic Helper Bot ----
        preset_fn('cyberpunk', 'cyber_nomad', 'Wasteland Heavy Merc', 'Ranged_2H_Aiming',
                  {'skin': '#d8a67e', 'hair': '#4a3222', 'primary': '#68764c', 'secondary': '#242934',
                   'accent': '#ffbc2e', 'metal': '#b8c6d8', 'eye': '#ffbc2e'},
                  body='body_athletic', head='head_trimmed_beard', hair='hair_short_part',
                  torso='torso_cyber_street_vest', legs='legs_cyber_street_cargos',
                  headwear='headwear_cyber_visor', back='back_cyber_deck',
                  right='held_cyber_plasma_rifle',
                  height=1.00, legRatio=0.93, headScale=1.12, shoulderWidth=1.00, torsoBulk=1.00, limbThickness=1.00, footScale=1.18,
                  faceJaw=0.45, faceNose=0.30, faceBrow=-0.30),
        preset_fn('cyberpunk', 'cyber_synth_idol', 'Cyber-Cat Android', 'Dance_Loop',
                  {'skin': '#f2d0ba', 'hair': '#dce4f0', 'primary': '#edf2fa', 'secondary': '#1f2432',
                   'accent': '#38f6ff', 'metal': '#ec3692', 'eye': '#38f6ff'},
                  body='body_slim', head='head_cheerful', hair='hair_bob',
                  torso='torso_cyber_cropped_tech', legs='legs_cyber_street_cargos',
                  headwear='headwear_cyber_cat_screen', back='back_cyber_cat_tail',
                  height=0.95, legRatio=0.93, headScale=1.14, shoulderWidth=1.14, torsoBulk=1.10, waistScale=0.92, limbThickness=1.10, handScale=1.14, footScale=1.16,
                  faceJaw=-0.35, faceNose=-0.25, faceBrow=0.30, faceSmile=0.75),
        preset_fn('cyberpunk', 'cyber_neon_hacker', 'Neon Street Runner', 'Idle_Loop',
                  {'skin': '#eabca0', 'hair': '#242030', 'primary': '#7c32ea', 'secondary': '#212734',
                   'accent': '#38f6ff', 'metal': '#e8f0fa', 'eye': '#38f6ff'},
                  body='body_slim', head='head_cheerful', hair='hair_ponytail',
                  torso='torso_cyber_cropped_tech', legs='legs_cyber_street_cargos',
                  headwear='headwear_cyber_merc_hair', left='held_holo_deck',
                  height=0.97, legRatio=0.93, headScale=1.12, shoulderWidth=1.12, torsoBulk=1.06, waistScale=0.88, limbThickness=1.06, handScale=1.12, footScale=1.16,
                  faceJaw=-0.20, faceBrow=-0.10, faceSmile=0.20),
        preset_fn('cyberpunk', 'cyber_street_vendor', 'Ceramic Helper Bot', 'Idle_Talking_Loop',
                  {'skin': '#343e50', 'hair': '#262830', 'primary': '#e89624', 'secondary': '#222a38',
                   'accent': '#3cf4e8', 'metal': '#e6eef6', 'eye': '#3cf4e8'},
                  body='body_athletic', head='head_stern', hair='hair_short_part',
                  torso='torso_cyber_android_chassis', legs='legs_cyber_exo_greaves',
                  headwear='headwear_cyber_quad_helm', back='back_cyber_deck',
                  height=0.99, legRatio=0.92, headScale=1.14, shoulderWidth=1.18, torsoBulk=1.14, limbThickness=1.14, handScale=1.16, footScale=1.18,
                  faceJaw=0.20, faceBrow=0.0, faceSmile=0.0),
    ]
