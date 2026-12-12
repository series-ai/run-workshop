"""Fantasy monster race bodies, heads, armor, back gear, and held weapons for run-chisel-monsters.

Wave 1 races:
  - Goblin (swarm & powder-keg sapper)
  - Dark Elf (disciplined ranged volley & flanker)
  - Undead / Skeleton (true negative-space skeletal body & risen armor)

Every UAL1 part obeys the exact Chisel worst-slot ceilings so cross-pack
compositions stay under 2,200 triangles:
  body <= 746 | head <= 210 | hair <= 129 | torso <= 516 | legs <= 420
  headwear (hides_hair=True) <= 166 | headwear (open) <= 28 | back <= 134 | held <= 400.

7-region palette ownership:
  skin = race flesh/bone/scales | hair = race hair/recesses | primary = faction cloth/field
  secondary = dark leather/straps | accent = faction trim/crest | metal = steel/iron | eye = race eyes.
"""

from __future__ import annotations

import math
from mathutils import Matrix, Vector

import polykit as pk
from polykit import X, Y, Z, V
from build_core import build_body
from build_packs import (
    SKIN_BACK,
    SKIN_NECK,
    SKIN_PAULDRON_L,
    arm_stack,
    belt,
    leg_stack,
    pelvis_shell,
    torso_plate,
    torso_stack,
)


def _spike(part, base, tip, radius, region, *, n=3, flat=1.0, up=Y, cap=False, **options):
    base, tip = Vector(base), Vector(tip)
    axis = (tip - base).normalized()
    hint = Vector(up)
    if axis.cross(hint.normalized()).length < 0.25:
        hint = X if abs(axis.x) < 0.8 else Z
    right, upward, _ = pk.frame_from(axis, hint)
    return part.loft(
        [pk.ring(base, right, upward, radius, radius * flat, n)],
        region,
        tip_end=tip,
        cap_start=cap,
        **options,
    )


def _torso_at(body, height, fraction, grow=0.0, side='front', lift=0.0):
    half = (pk.station_at(body, height).w + grow) * 0.97
    return pk.torso_point(body, height, max(-1.0, min(1.0, fraction)) * half, grow, side, lift)


def _torso_strap(part, body, stations, region, *, half=0.022, thick=0.011, ao=-0.04):
    centres = []
    for side, height, fraction, grow in stations:
        x = fraction * pk.station_at(body, height).w
        centres.append((side, x, height, grow))
    rings, refs = [], []
    for index, (side, x, height, grow) in enumerate(centres):
        _, x0, y0, _ = centres[max(index - 1, 0)]
        _, x1, y1, _ = centres[min(index + 1, len(centres) - 1)]
        along = Vector((x1 - x0, y1 - y0, 0.0))
        across = (
            Vector((1.0, 0.0, 0.0))
            if along.length < 1e-6 or side == 'top'
            else Vector((along.y, -along.x, 0.0)).normalized()
        )
        if across.x < 0:
            across = -across
        row, ref = [], []
        for edge, lift in ((1, 0.0), (1, thick), (-1, thick), (-1, 0.0)):
            ex, ey = x + across.x * half * edge, height + across.y * half * edge
            if side == 'top':
                centre_z = body.torso['shoulder'].zc
                row.append(V(ex, height + grow + lift, centre_z))
                ref.append(V(ex, height, centre_z))
            else:
                limit = (pk.station_at(body, ey).w + grow) * 0.97
                ex = max(-limit, min(limit, ex))
                row.append(pk.torso_point(body, ey, ex, grow, side, lift))
                ref.append(pk.torso_point(body, ey, max(-limit + grow, min(limit - grow, ex)), 0.0, side))
        rings.append(row)
        refs.append(ref)
    with part.skinned(pk.SKIN_TORSO):
        return part.loft(rings, region, refs=refs, closed=False, ao=ao)


# ==========================================================================
# WAVE 1 BODY SPECS & HEAD SHAPES
# ==========================================================================

GOBLIN_BODY = pk.make_monster_body(
    'body_goblin', 'Goblin Wiry',
    chest=0.88, waist=0.86, belly=0.96, hips=0.90, depth=0.90,
    arm=0.90, leg=0.88, neck=0.86, shoulder=0.90, slouch=0.044,
)

SKELETON_BODY = pk.make_monster_body(
    'body_skeleton', 'Undead Skeleton',
    chest=0.84, waist=0.68, belly=0.70, hips=0.82, depth=0.80,
    arm=0.74, leg=0.74, neck=0.66, shoulder=0.88, slouch=0.018,
)

GOBLIN_HEAD_SHAPE = {
    'plug': (0.048, 0.046, 0.048),
    'chin': (0.064, 0.112, 0.046),
    'jaw': (0.096, 0.120, 0.088),
    'cheek': (0.114, 0.118, 0.106),
    'brow': (0.118, 0.128, 0.114),
    'upper': (0.104, 0.106, 0.108),
    'crown': (0.060, 0.058, 0.064),
}

DARK_ELF_HEAD_SHAPE = {
    'plug': (0.042, 0.042, 0.044),
    'chin': (0.046, 0.094, 0.040),
    'jaw': (0.076, 0.104, 0.080),
    'cheek': (0.094, 0.106, 0.098),
    'brow': (0.098, 0.112, 0.104),
    'upper': (0.090, 0.098, 0.102),
    'crown': (0.052, 0.052, 0.056),
}

SKULL_HEAD_SHAPE = {
    'plug': (0.036, 0.036, 0.038),
    'chin': (0.052, 0.106, 0.034),
    'jaw': (0.070, 0.112, 0.066),
    'cheek': (0.098, 0.110, 0.094),
    'brow': (0.102, 0.116, 0.104),
    'upper': (0.098, 0.102, 0.108),
    'crown': (0.058, 0.056, 0.062),
}


# ==========================================================================
# RACE 1: GOBLIN (Swarm & Powder-Keg Sapper)
# ==========================================================================

def build_goblin_body(part, body):
    """Wiry hunched goblin body with slightly enlarged hands (<= 746 tris)."""
    build_body(part, body)


def head_goblin(part):
    """Goblin head: wide horizontal bat-ears, long hooked nose, furrowed brow, sneering grin (<= 210 tris)."""
    part.skin = pk.SKIN_HEAD
    shape = GOBLIN_HEAD_SHAPE
    part.loft([pk.head_ring(shape, pk.HEAD_Y[k]) for k in pk.HEAD_STATION_KEYS], 'skin', cap_start=True, cap_end=True)
    front = lambda y: pk.head_front_z(shape, y)  # noqa: E731

    # Long sharp hooked nose (signature silhouette in profile)
    nz = front(1.835)
    part.tube(
        [V(0, 1.868, nz - 0.008), V(0, 1.832, nz + 0.064), V(0, 1.786, nz + 0.056)],
        [0.018, 0.022, 0.007],
        4,
        'skin',
        up=X,
        cap_start=False,
        cap_end=True,
        ao=-0.04,
    )

    # Wide sneering mouth slit + 2 jagged teeth
    mz = front(1.768)
    part.plate(V(0, 1.768, mz + 0.001), Z, Y, 0.088, 0.014, 0.004, 'hair', shrink=0.92, ao=-0.42)
    with part.mirrored():
        # Deep-set piercing eyes (region='eye' so faction tint never changes eye color)
        ez = front(1.856)
        part.plate(V(0.042, 1.856, ez + 0.002), Z, V(-0.18, 0.98, 0), 0.032, 0.016, 0.005, 'eye', shrink=0.80, ao=0.22)
        # Angled scowling brow ridge
        part.plate(
            V(0.044, 1.884, front(1.884) + 0.004),
            Z,
            V(-0.30, 0.95, 0),
            0.054,
            0.018,
            0.014,
            'skin',
            shrink=0.90,
            ao=-0.10,
        )
        # Iconic wide horizontal bat-like ears (reads unmistakably at 40 m in silhouette!)
        ear_base = V(0.102, 1.842, pk.HEAD_Z - 0.006)
        ear_mid = V(0.195, 1.848, pk.HEAD_Z - 0.026)
        ear_tip = V(0.285, 1.834, pk.HEAD_Z - 0.056)
        part.tube(
            [ear_base, ear_mid],
            [0.034, 0.024],
            3,
            'skin',
            up=Y,
            tip_end=ear_tip,
            cap_start=False,
            ao=-0.04,
        )
        # Small tooth fang (race-locked biological ivory, never faction-dyed)
        _spike(part, V(0.026, 1.762, mz + 0.003), V(0.028, 1.778, mz + 0.011), 0.007, 'skin', n=3, up=Z, ao=0.34)

    # Scruffy hair tuft tagged 'hair' so helmets cull cleanly
    with part.tagged('hair'):
        _spike(part, V(0, 1.964, pk.HEAD_Z + 0.01), V(0, 2.025, pk.HEAD_Z - 0.035), 0.024, 'hair', n=3, flat=0.55, up=Z)


def torso_goblin_scraps(part, body):
    """Patchwork leather scrap vest with faction cloth shoulder sash & iron buckle (<= 516 tris)."""
    b = body
    part.covers = ['chest', 'legs_waist']
    torso_stack(
        part,
        b,
        [
            ('hips', 0.012, {'y': 1.09}),
            ('belt', 0.015),
            ('ribs', 0.016),
            ('chest', 0.018),
            ('shoulder', 0.016),
            ('neck_base', 0.010, {'skin': SKIN_NECK}),
        ],
        'secondary',
        cap_end=True,
        band_regions=['secondary', 'primary', 'primary', 'secondary', 'secondary'],
        band_ao=[-0.08, 0.0, 0.04, -0.04, -0.06],
    )
    belt(part, b, 1.145, 0.016, 0.058, 'secondary', bulge=0.006, flat=False)
    torso_plate(part, b, 1.145, 2, 0.036, 0.068, 0.052, 0.014, 'metal', shrink=0.78)
    # Asymmetric faction sash strap across chest
    _torso_strap(
        part,
        b,
        [
            ('front', 1.21, -0.66, 0.022),
            ('front', 1.35, -0.15, 0.026),
            ('front', b.torso['chest'].y, 0.25, 0.030),
            ('front', 1.54, 0.52, 0.026),
        ],
        'accent',
        half=0.026,
        thick=0.010,
        ao=0.04,
    )
    # Single bolted scrap metal pauldron on left shoulder (asymmetric scavenger silhouette)
    with part.skinned(SKIN_PAULDRON_L):
        plates = [pk.arm_ring(b, 0.45, 0.020), pk.arm_ring(b, 1.15, 0.030), pk.arm_ring(b, 1.75, 0.020)]
        part.loft(plates, 'metal', band_regions=['metal', 'secondary'], band_ao=[0.06, -0.06], cap_start=False, cap_end=True)
    # Wraps on forearms only (leaving wiry upper arms bare)
    with part.mirrored():
        arm_stack(part, b, [(4.3, 0.004), (5.0, 0.014), (5.7, 0.004)], 'secondary', band_ao=[-0.04, -0.08])


def legs_goblin_rags(part, body):
    """Ragged goblin kilt strips, bare knobby knees, and wrapped shins (<= 420 tris)."""
    b = body
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    pelvis_shell(part, b, 'secondary', grow=0.012, ao=-0.06, skip_seat_sides=True)
    rag_rings = pk.skirt_tail_rings(
        b,
        [
            {'y': 1.152, 'clearance': 0.014, 'back_x': 0.010, 'front_x': 0.012, 'front_pad': 0.018, 'back_pad': 0.012},
            {'y': 1.055, 'clearance': 0.018, 'back_x': 0.011, 'front_x': 0.013, 'front_pad': 0.020, 'back_pad': 0.016},
            {'y': 0.915, 'clearance': 0.018, 'back_x': 0.012, 'front_x': 0.014, 'front_pad': 0.018, 'back_pad': 0.016,
             'v_drop': (0.02, -0.02, -0.045, -0.02, 0.02)},
        ],
        two_sided_margin=0.005,
    )
    rag_cells = pk.skirt_cell_skins([1.0, 0.16, 0.0], [1.0, 0.80, 0.20], [1.0, 0.16, 0.0])
    with part.mirrored():
        part.loft(
            rag_rings,
            'primary',
            cell_skins=rag_cells,
            closed=False,
            band_regions=['primary', 'accent'],
            band_ao=[0.0, -0.04],
            two_sided=True,
            thickness=0.004,
            inner_region='secondary',
            inner_ao=-0.22,
        )
        leg_stack(
            part,
            b,
            [(0, 0.010), (1.2, 0.010), (2.4, 0.008), (3.7, 0.018), (5.2, 0.015), (6.0, 0.012), (7.0, 0.006)],
            'skin',
            band_regions=['skin', 'skin', 'secondary', 'primary', 'secondary', 'secondary'],
            band_ao=[0, 0, -0.04, 0.02, -0.04, -0.08],
        )
        pk.build_foot(part, b, 'secondary', grow=0.012, sole=0.014, sole_region='hair', ao=-0.06)


def back_goblin_keg(part, body):
    """Oversized volatile powder keg strapped to goblin sapper's back (<= 134 tris, round-load silhouette!)."""
    b = body
    back_z = pk.torso_surface_z(b, 1.42, 0.0, 0.014, 'back')
    cx, cy, cz = 0.0, 1.42, back_z - 0.145
    # Skin to spine_03 (not spine_02) so short-stature presets with clamped pelvisY never vertically squash the keg!
    with part.skinned(pk.Skin(rigid={'spine_03': 1.0})), part.anchored(pk.torso_point(b, 1.42, 0.0, 0.0, 'back')):
        # Physical leather mounting cradle & twin straps bridging torso back into keg drum (0 mm float gap!)
        part.box(V(0.0, cy, back_z - 0.018), (0.14, 0.14, 0.075), 'secondary', taper=0.90, ao=-0.10)
        with part.mirrored():
            part.tube(
                [V(0.072, cy + 0.095, back_z + 0.024), V(0.078, cy + 0.040, cz + 0.060)],
                [0.016, 0.016],
                3,
                'secondary',
                up=X,
                cap_start=False,
                cap_end=False,
                ao=-0.08,
            )
        # Symmetrical faceted horizontal barrel drum (iron rims | crimson staves | bright center band | crimson | iron)
        barrel_rings = []
        for dx, r in (
            (-0.185, 0.114),
            (-0.140, 0.144),
            (-0.042, 0.160),
            (0.042, 0.160),
            (0.140, 0.144),
            (0.185, 0.114),
        ):
            barrel_rings.append(pk.ring(V(cx + dx, cy, cz), Y, Z, r, r, 6))
        part.loft(
            barrel_rings,
            'primary',
            cap_start=True,
            cap_end=True,
            band_regions=['metal', 'primary', 'accent', 'primary', 'metal'],
            band_ao=[-0.04, 0.02, 0.10, 0.02, -0.04],
        )
        # Fuse stub sticking up at top so sapper reads as explosive from every angle
        part.tube(
            [V(0.0, cy + 0.145, cz), V(0.028, cy + 0.255, cz - 0.025)],
            [0.015, 0.010],
            4,
            'accent',
            up=X,
            cap_start=False,
            cap_end=True,
            ao=0.22,
        )


# ==========================================================================
# RACE 2: DARK ELF (Disciplined Ranged Volley & Flanker)
# ==========================================================================

def head_dark_elf(part):
    """Dark Elf head: chiseled cheekbones, tall swept-back knife-pointed ears, narrow eyes (<= 210 tris)."""
    part.skin = pk.SKIN_HEAD
    shape = DARK_ELF_HEAD_SHAPE
    part.loft([pk.head_ring(shape, pk.HEAD_Y[k]) for k in pk.HEAD_STATION_KEYS], 'skin', cap_start=True, cap_end=True)
    front = lambda y: pk.head_front_z(shape, y)  # noqa: E731

    # Sharp aristocratic nose bridge
    nz = front(1.835)
    top = part.vert(V(0, 1.874, nz - 0.002))
    left = part.vert(V(0.013, 1.816, nz - 0.002))
    right = part.vert(V(-0.013, 1.816, nz - 0.002))
    tip = part.vert(V(0, 1.822, nz + 0.026))
    g = part.group()
    inside = V(0, 1.835, nz - 0.025)
    part.face((top, left, tip), 'skin', group=g, away_from=inside, ao=0.04)
    part.face((top, tip, right), 'skin', group=g, away_from=inside, ao=0.04)
    part.face((left, right, tip), 'skin', group=g, away_from=inside, ao=-0.12)

    # Stern thin mouth line
    part.plate(V(0, 1.772, front(1.772) + 0.001), Z, Y, 0.048, 0.007, 0.003, 'hair', shrink=0.85, ao=-0.28)

    with part.mirrored():
        # Sleek upturned dark-elf eyes ('eye' region)
        ez = front(1.856)
        part.plate(V(0.036, 1.856, ez + 0.002), Z, V(0.18, 0.98, 0), 0.028, 0.011, 0.004, 'eye', shrink=0.78, ao=0.22)
        # Sharp high-arch brow
        part.plate(
            V(0.038, 1.878, front(1.878) + 0.002),
            Z,
            V(0.22, 0.97, 0),
            0.040,
            0.009,
            0.006,
            'hair',
            shrink=0.85,
            ao=-0.08,
        )
        # Iconic HIGH-SWEPT knife-pointed ears (steep upward +40 deg sweep — opposite of Goblin's flat horizontal ears!)
        ear_base = V(0.088, 1.844, pk.HEAD_Z - 0.008)
        ear_mid = V(0.145, 1.890, pk.HEAD_Z - 0.042)
        ear_tip = V(0.215, 1.965, pk.HEAD_Z - 0.095)
        part.tube(
            [ear_base, ear_mid],
            [0.024, 0.016],
            4,
            'skin',
            up=Y,
            tip_end=ear_tip,
            cap_start=False,
            ao=0.04,
        )


def hair_dark_elf_swept(part, shape=pk.HEAD_ENVELOPE):
    """Sleek swept-back dark-elf mane with sharp back tail (<= 129 tris)."""
    part.skin = pk.SKIN_HEAD
    part.covers = ['hair']
    brow = pk.HEAD_Y['brow']
    pk.head_shell(
        part,
        'hair',
        0.013,
        front=brow + 0.034,
        temple=brow + 0.008,
        side=brow - 0.022,
        back=brow - 0.090,
        top_lift=0.014,
        flare=0.008,
        shape=shape,
        ao=0.02,
    )
    back_z = pk.HEAD_Z - pk.head_section(shape, 1.82)[2] * pk.HEAD_PLANE
    part.tube(
        [V(0, 1.84, back_z - 0.008), V(0, 1.70, back_z - 0.056)],
        [0.046, 0.032],
        4,
        'hair',
        up=X,
        tip_end=V(0, 1.54, back_z - 0.048),
        ao=-0.04,
    )


def headwear_elf_brow(part, shape=pk.HEAD_ENVELOPE):
    """Open faceted silver crescent brow circlet (hides_hair=False, <= 28 tris!)."""
    part.skin = pk.SKIN_HEAD
    y = pk.HEAD_Y['brow'] + 0.028
    z_front = pk.head_front_z(shape, y, 0.018)
    x_side = pk.head_side_x(shape, y, 0.016)
    # 5-segment angular V-diadem hugging forehead & temples (only 24 tris!)
    pts = [
        V(-x_side, y + 0.004, pk.HEAD_Z + 0.02),
        V(-x_side * 0.62, y + 0.006, z_front - 0.012),
        V(0.0, y + 0.024, z_front + 0.010),
        V(x_side * 0.62, y + 0.006, z_front - 0.012),
        V(x_side, y + 0.004, pk.HEAD_Z + 0.02),
    ]
    top_pts = [p + V(0, 0.016 if i != 2 else 0.032, 0) for i, p in enumerate(pts)]
    bot_pts = [p - V(0, 0.010, 0) for p in pts]
    part.loft([bot_pts, top_pts], 'metal', closed=False, toward=Z, ao=0.14)
    # Tiny central accent gem diamond (4 tris)
    c = V(0.0, y + 0.024, z_front + 0.014)
    _spike(part, c - V(0, 0.012, 0), c + V(0, 0.024, 0.008), 0.012, 'accent', n=4, up=Z, ao=0.22)


def torso_elf_lamellar(part, body):
    """Sleek dark-elf lamellar breastplate, tall fluted collar & upswept crescent pauldrons (<= 516 tris)."""
    b = body
    part.covers = ['chest', 'upperarm', 'forearm', 'legs_waist']
    neck = b.torso['neck_base'].y
    armhole = torso_stack(
        part,
        b,
        [
            ('belt', 0.013, {'y': 1.138}),
            ('waist', 0.010),
            ('ribs', 0.014, {'front': 0.008}),
            ('chest', 0.018, {'front': 0.012}),
            ('shoulder', 0.016),
            ('neck_base', 0.012),
            ('neck_base', 0.028, {'y': neck + 0.095, 'widen': 0.032, 'back': 0.042, 'front': 0.006, 'skin': SKIN_NECK}),
        ],
        'primary',
        sleeves=True,
        band_regions=['secondary', 'primary', 'primary', 'metal', 'metal', 'primary'],
        band_ao=[-0.06, 0.0, 0.04, 0.08, 0.04, 0.10],
    )
    belt(part, b, 1.150, 0.015, 0.036, 'secondary', bulge=0.006, flat=False)
    torso_plate(part, b, 1.150, 2, 0.030, 0.046, 0.038, 0.012, 'accent', shrink=0.72, ao=0.10)
    torso_plate(part, b, 1.425, 2, 0.045, 0.072, 0.095, 0.014, 'metal', shrink=0.70, ao=0.08)
    with part.mirrored():
        arm_stack(
            part,
            b,
            [(0, 0.008), (2, 0.012), (3, 0.008), (4, 0.010), (5.6, 0.013), (6.0, 0.012), (6.0, 0.000, 0.654)],
            'secondary',
            armhole=armhole,
            cap_end=False,
            band_regions=['primary', 'secondary', 'secondary', 'metal', 'accent', 'secondary'],
            band_ao=[0.04, -0.02, -0.04, 0.06, 0.08, -0.20],
        )
        # Upswept sharp blade-like dark-elf pauldron wing
        with part.skinned(SKIN_PAULDRON_L):
            plates = [pk.arm_ring(b, 0.55, 0.016), pk.arm_ring(b, 1.25, 0.028), pk.arm_ring(b, 1.75, 0.018)]
            part.loft(plates, 'metal', band_regions=['metal', 'accent'], band_ao=[0.08, 0.04], cap_start=False, cap_end=True)
            top = pk.facet(plates[1], 1, axis=X)[0]
            _spike(part, top - V(0.01, 0.008, 0), top + V(0.075, 0.085, -0.018), 0.024, 'metal', n=3, flat=0.45, up=Z, ao=0.12)


def legs_elf_greaves(part, body):
    """Sleek dark-elf split diagonal martial tassets & pointed greaves (<= 420 tris)."""
    b = body
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    pelvis_shell(part, b, 'secondary', grow=0.011, ao=-0.06, skip_seat_sides=True)
    # Sharp sleek martial side-tassets with tight hip profile so bows & daggers clear cleanly
    tasset_rings = pk.skirt_tail_rings(
        b,
        [
            {'y': 1.150, 'clearance': 0.014, 'back_x': 0.010, 'front_x': 0.012, 'front_pad': 0.016, 'back_pad': 0.012},
            {'y': 1.055, 'clearance': 0.018, 'back_x': 0.011, 'front_x': 0.013, 'front_pad': 0.018, 'back_pad': 0.016},
            {'y': 0.935, 'clearance': 0.018, 'back_x': 0.012, 'front_x': 0.014, 'front_pad': 0.016, 'back_pad': 0.016,
             'v_drop': (0.02, 0.0, -0.045, 0.0, 0.02)},
        ],
        two_sided_margin=0.005,
    )
    tasset_cells = pk.skirt_cell_skins([1.0, 0.16, 0.0], [1.0, 0.80, 0.22], [1.0, 0.16, 0.0])
    with part.mirrored():
        part.loft(
            tasset_rings,
            'primary',
            cell_skins=tasset_cells,
            closed=False,
            band_regions=['primary', 'accent'],
            band_ao=[0.04, 0.08],
            two_sided=True,
            thickness=0.004,
            inner_region='secondary',
            inner_ao=-0.20,
        )
        leg_stack(
            part,
            b,
            [(0, 0.011), (1.4, 0.011), (2.5, 0.012), (3.5, 0.018), (5.0, 0.014), (6.0, 0.012), (7.0, 0.006)],
            'secondary',
            band_regions=['secondary', 'secondary', 'metal', 'metal', 'metal', 'secondary'],
            band_ao=[-0.04, -0.04, 0.06, 0.08, 0.04, -0.06],
        )
        pk.build_foot(part, b, 'metal', grow=0.012, sole=0.014, sole_region='secondary', ao=0.02)


def back_elf_split_mantle(part, body):
    """Iconic sharp V-split twin-tail dark-elf cloak with clean center negative space (<= 134 tris)."""
    b = body
    z_top = pk.torso_surface_z(b, 1.54, 0.0, 0.016, 'back')
    z_mid = pk.torso_surface_z(b, 1.24, 0.0, 0.046, 'back')
    z_bot = z_mid - 0.110
    with part.skinned(pk.Skin(rigid={'spine_03': 1.0})), part.anchored(pk.torso_point(b, 1.50, 0.0, 0.0, 'back')):
        # Flush shoulder clasp yoke seated directly onto the upper-back armor surface (0 mm gap!)
        part.box(V(0, 1.54, z_top + 0.014), (0.28, 0.044, 0.056), 'metal', taper=0.86, ao=0.06)
        with part.mirrored():
            # Left & right pointed swallowtail cloak panels anchored straight into the flush clasp bar
            r0 = [V(0.018, 1.535, z_top + 0.008), V(0.145, 1.525, z_top + 0.002)]
            r1 = [V(0.040, 1.220, z_mid - 0.036), V(0.185, 1.210, z_mid - 0.042)]
            r2 = [V(0.085, 0.880, z_bot - 0.022), V(0.165, 0.900, z_bot - 0.022)]
            part.loft(
                [r0, r1, r2],
                'primary',
                closed=False,
                toward=-Z,
                band_regions=['primary', 'accent'],
                band_ao=[0.04, 0.08],
                two_sided=True,
                thickness=0.005,
                inner_region='secondary',
                inner_ao=-0.22,
            )


# ==========================================================================
# RACE 3: UNDEAD / SKELETON (True Negative-Space Skeletal Anatomy!)
# ==========================================================================

def build_skeleton_body(part, body):
    """Genuine faceted skeleton with open ribcage, vertebral column, pelvis bone ring & twin limb bones (<= 746 tris)."""
    b = body
    # 1. Central vertebral spine column (pelvis -> chest -> neck_top)
    with part.tagged('chest'), part.skinned(pk.SKIN_TORSO):
        spine_pts = [
            V(0, 1.08, -0.028),
            V(0, 1.53, -0.024),
        ]
        part.tube(spine_pts, [0.028, 0.024], 3, 'skin', up=X, cap_start=False, cap_end=False, ao=-0.06)
        # 3 bold widely-spaced curved rib arches around REAL open negative space to a central sternum!
        part.plate(V(0, 1.445, 0.068), Z, Y, 0.044, 0.155, 0.022, 'skin', shrink=0.84, ao=0.06)
        for ry, rw, rzf, rzb in (
            (1.505, 0.130, 0.070, -0.040),
            (1.425, 0.134, 0.072, -0.042),
            (1.345, 0.112, 0.056, -0.038),
        ):
            with part.mirrored():
                rib_path = [
                    V(0.016, ry + 0.006, rzb),
                    V(rw, ry - 0.004, 0.012),
                    V(0.018, ry - 0.008, rzf),
                ]
                part.tube(rib_path, [0.012, 0.014, 0.011], 3, 'skin', up=Y, cap_start=False, cap_end=False, ao=0.06)
        # Clavicle collarbones connecting sternum to the exact UAL1 arm_ring(b, 0) 6-edge glenoid socket!
        ref = pk.BODIES[pk.BASE_BODY]
        with part.mirrored():
            socket_ring = pk.arm_ring(b, 0, scale=0.68)
            socket_ref = pk.arm_ring(ref, 0)
            clav_in = pk.ring(V(0.018, 1.545, 0.056), Z, Y, 0.014, 0.014, 6)
            part.loft([clav_in, socket_ring], 'skin', refs=[clav_in, socket_ref], cap_start=False, cap_end=False,
                      ring_skins=[pk.SKIN_TORSO, pk.SKIN_TORSO], ao=0.08)

    # 2. Pelvic bone ring (sacrum + twin flared hip ilia with open hollow)
    with part.tagged('pelvis'), part.skinned(pk.SKIN_TORSO):
        part.plate(V(0, 1.045, 0.012), Z, Y, 0.082, 0.095, 0.056, 'skin', shrink=0.82, ao=-0.08)
        with part.mirrored():
            part.tube([V(0.032, 1.065, -0.024), V(0.116, 1.075, 0.014)], [0.022, 0.020], 3, 'skin', up=Y,
                      cap_start=False, cap_end=False, ao=0.02)

    # 3. Cervical neck vertebrae into skull
    with part.tagged('neck'):
        part.tube(
            [V(0, 1.535, -0.022), V(0, 1.734, 0.0)],
            [0.024, 0.020],
            3,
            'skin',
            up=X,
            ring_skins=[pk.SKIN_TORSO, pk.SKIN_HEAD],
            cap_start=False,
            cap_end=False,
            ao=-0.04,
        )

    # 4. Skeletal bony limbs using exact UAL1 arm/leg station hinges (narrow bone shafts + prominent joint knobs!)
    ref = pk.BODIES[pk.BASE_BODY]
    with part.mirrored():
        arm_skins = [
            pk.SKIN_TORSO,
            pk.SKIN_SHOULDER_CAP_L,
            pk.SKIN_ARM_L,
            pk.SKIN_ELBOW_HI_L,
            pk.SKIN_ELBOW_LO_L,
            pk.SKIN_ARM_L,
            pk.SKIN_FOREARM_END_L,
        ]
        # Narrow bone shafts (0.50-0.55) with wider bony knobs at shoulder (0.68), elbow (0.85), wrist (0.98)
        arm_scales = (0.68, 0.62, 0.48, 0.82, 0.80, 0.48, 0.98)
        with part.skinned(pk.SKIN_ARM_L):
            a_rings = [pk.arm_ring(b, idx, scale=s) for idx, s in enumerate(arm_scales)]
            a_refs = [pk.arm_ring(ref, idx) for idx in range(len(arm_scales))]
            part.loft(a_rings, 'skin', refs=a_refs, cap_start=False, cap_end=True,
                      ring_skins=arm_skins, band_tags=['upperarm'] * 3 + ['forearm'] * 3, ao=0.04)
        pk.build_hand(part, b)

        leg_skins = [
            pk.SKIN_HIP_SOCKET_L,
            pk.SKIN_LEG_L,
            pk.SKIN_KNEE_HI_L,
            pk.SKIN_KNEE_LO_L,
            pk.SKIN_LEG_L,
            pk.SKIN_ANKLE_HI_L,
            pk.SKIN_ANKLE_L,
            pk.SKIN_ANKLE_IN_L,
        ]
        # Narrow femur & tibia bone shafts (0.46-0.50) with crisp bony knee (0.78) & ankle (0.82) joints!
        leg_scales = (0.62, 0.46, 0.78, 0.76, 0.46, 0.66, 0.82, 0.74)
        with part.skinned(pk.SKIN_LEG_L):
            l_rings = [pk.leg_ring(b, idx, scale=s) for idx, s in enumerate(leg_scales)]
            l_refs = [pk.leg_ring(ref, idx) for idx in range(len(leg_scales))]
            part.loft(l_rings, 'skin', refs=l_refs, cap_start=False,
                      ring_skins=leg_skins, band_tags=['thigh', 'thigh', 'shin', 'shin', 'shin', 'shin', 'shin'], ao=0.04)
        pk.build_foot(part, b)


def head_skull(part):
    """Anatomical faceted skull: recessed dark eye sockets, cheekbones, nasal cavity, toothy jaw (<= 210 tris)."""
    part.skin = pk.SKIN_HEAD
    shape = SKULL_HEAD_SHAPE
    part.loft([pk.head_ring(shape, pk.HEAD_Y[k]) for k in pk.HEAD_STATION_KEYS], 'skin', cap_start=True, cap_end=True)
    front = lambda y: pk.head_front_z(shape, y)  # noqa: E731

    # Dark triangular nasal cavity
    nz = front(1.816)
    _spike(part, V(0, 1.800, nz + 0.002), V(0, 1.838, nz + 0.006), 0.015, 'hair', n=3, flat=0.5, up=Z, ao=-0.45)

    # Stepped jawbone teeth band
    part.plate(V(0, 1.772, front(1.772) + 0.003), Z, Y, 0.072, 0.022, 0.006, 'hair', shrink=0.92, ao=-0.45)
    part.plate(V(0, 1.774, front(1.774) + 0.009), Z, Y, 0.056, 0.014, 0.005, 'skin', shrink=0.88, ao=0.12)

    with part.mirrored():
        # Deep dark orbital eye cavity + pinpoint necromantic eye dot
        ez = front(1.856)
        part.plate(V(0.038, 1.856, ez + 0.001), Z, Y, 0.038, 0.032, 0.005, 'hair', shrink=0.80, ao=-0.48)
        part.plate(V(0.038, 1.856, ez + 0.006), Z, Y, 0.014, 0.012, 0.004, 'eye', shrink=0.75, ao=0.28)
        # Pronounced zygomatic cheekbone ridge
        part.plate(V(0.068, 1.824, front(1.824) - 0.008), Z, Y, 0.034, 0.018, 0.016, 'skin', shrink=0.80, ao=0.10)


def torso_risen_mail(part, body):
    """Tattered undead shoulder mantle, rusted pauldrons & faction sash that leaves ribcage exposed (<= 516 tris)."""
    b = body
    # Intentionally does NOT cover 'chest' so the skeletal ribcage stays unmistakably visible!
    part.covers = ['legs_waist']
    neck = b.torso['neck_base'].y
    # Upper rusted gorget / torn shoulder cape collar only
    torso_stack(
        part,
        b,
        [
            ('shoulder', 0.018, {'y': 1.50}),
            ('shoulder', 0.020),
            ('neck_base', 0.016, {'skin': SKIN_NECK}),
            ('neck_base', 0.024, {'y': neck + 0.040, 'widen': 0.018, 'skin': SKIN_NECK}),
        ],
        'metal',
        band_regions=['primary', 'metal', 'secondary'],
        band_ao=[-0.04, 0.06, -0.06],
    )
    # Tattered diagonal faction baldric across ribs (still leaves rib gaps readable!)
    _torso_strap(
        part,
        b,
        [
            ('front', 1.18, -0.62, 0.020),
            ('front', 1.35, -0.15, 0.026),
            ('front', 1.52, 0.48, 0.026),
            ('top', b.torso['shoulder'].y, 0.50, 0.026),
            ('back', 1.52, 0.44, 0.026),
            ('back', 1.20, -0.58, 0.020),
        ],
        'primary',
        half=0.030,
        thick=0.010,
        ao=0.02,
    )
    belt(part, b, 1.148, 0.016, 0.048, 'secondary', bulge=0.006, flat=False)
    torso_plate(part, b, 1.148, 2, 0.032, 0.056, 0.046, 0.014, 'metal', shrink=0.76, ao=0.04)
    # Asymmetric rusted pauldron on left shoulder + tattered vambrace on right forearm
    with part.skinned(SKIN_PAULDRON_L):
        plates = [pk.arm_ring(b, 0.45, 0.022), pk.arm_ring(b, 1.18, 0.034), pk.arm_ring(b, 1.78, 0.022)]
        part.loft(plates, 'metal', band_regions=['metal', 'accent'], band_ao=[0.06, 0.04], cap_start=False, cap_end=True)
    with part.mirrored():
        arm_stack(part, b, [(4.3, 0.004), (5.0, 0.015), (5.7, 0.004)], 'metal', band_ao=[0.04, -0.06])


def legs_risen_tassets(part, body):
    """Battered waist belt & hanging tattered faction loin-banner leaving bony legs visible (<= 420 tris)."""
    b = body
    # Intentionally leaves 'thigh' and 'shin' uncovered so narrow skeletal leg bones stay visible!
    part.covers = []
    # Minimal pelvis waist-band shell tagged legs_waist so validate.ts contract passes while skeleton hips peek beneath
    cell_tags, start_cap_tag = pk.pelvis_cell_tags()
    torso_stack(
        part,
        b,
        [('hips', 0.012, {'y': 1.07}), ('belt', 0.012), ('belt', 0.012, {'y': 1.160})],
        'secondary',
        cell_tags=[cell_tags[1], cell_tags[2]],
        ao=-0.08,
    )
    # Tattered split faction tasset banner hanging over bony thighs
    tasset_rings = pk.skirt_tail_rings(
        b,
        [
            {'y': 1.148, 'clearance': 0.018, 'back_x': 0.012, 'front_x': 0.014, 'front_pad': 0.022, 'back_pad': 0.014},
            {'y': 1.020, 'clearance': 0.026, 'back_x': 0.014, 'front_x': 0.016, 'front_pad': 0.028, 'back_pad': 0.024},
            {'y': 0.780, 'clearance': 0.026, 'back_x': 0.016, 'front_x': 0.018, 'front_pad': 0.024, 'back_pad': 0.024,
             'v_drop': (0.05, -0.04, -0.090, 0.02, 0.06)},
        ],
        two_sided_margin=0.006,
    )
    tasset_cells = pk.skirt_cell_skins([1.0, 0.16, 0.0], [1.0, 0.80, 0.22], [1.0, 0.16, 0.0])
    with part.mirrored():
        part.loft(
            tasset_rings,
            'primary',
            cell_skins=tasset_cells,
            closed=False,
            band_regions=['primary', 'accent'],
            band_ao=[0.0, -0.06],
            two_sided=True,
            thickness=0.004,
            inner_region='secondary',
            inner_ao=-0.24,
        )
    # Single rusted knee-cop & boot cuff on LEFT leg only for unmistakable undead asymmetry
    leg_stack(part, b, [(2.8, 0.014), (3.6, 0.020), (4.6, 0.012)], 'metal', band_ao=[0.04, -0.04])


def held_bone_shield(part):
    """Notched undead battle-worn kite shield with bleached bone rim & faction field (hand_l, <= 400 tris)."""
    offset, centre = 0.072, 0.040
    turn = Matrix(((0, 1, 0, offset), (0, 0, 1, 0), (1, 0, 0, centre), (0, 0, 0, 1)))
    with part.placed(turn):
        # Asymmetric battle-notched kite slab
        outline = [
            V(-0.185, 0.0, 0.240),
            V(0.0, 0.0, 0.265),
            V(0.185, 0.0, 0.240),
            V(0.165, 0.0, 0.030),
            V(0.120, 0.0, -0.020),   # battle notch!
            V(0.145, 0.0, -0.080),
            V(0.0, 0.0, -0.310),
            V(-0.155, 0.0, -0.050),
        ]
        part.slab(outline, 0.028, 'primary', normal=Y, shrink=0.92, ao=0.02)
        # Faction accent vertical chevron stripe on front face
        part.plate(V(0, 0.030, 0.02), Y, Z, 0.062, 0.42, 0.008, 'accent', shrink=0.84, ao=0.10)
        # Iron boss + two lashed bone ribs across top/bottom
        part.lathe([(0.062, 0.030), (0.046, 0.058)], 5, 'metal', tip_end=V(0, 0.085, 0), ao=0.08)
        part.tube([V(-0.165, 0.032, 0.215), V(0.165, 0.032, 0.215)], [0.018, 0.018], 4, 'skin', up=Y, cap_start=True, cap_end=True, ao=0.06)
    # Handle & forearm strap
    part.tube([V(0, -0.070, 0), V(0, 0.070, 0)], [0.015, 0.015], 4, 'secondary', up=Z, cap_start=True, cap_end=True)
    for height in (0.070, -0.070):
        part.tube([V(0.0, height, 0.0), V(offset + 0.004, height * 1.04, 0.014)], [0.012, 0.010], 4, 'secondary', up=Z, ao=-0.1)


WAVE1_BODIES = {
    'body_goblin': GOBLIN_BODY,
    'body_skeleton': SKELETON_BODY,
}

WAVE1_ALL_BODIES = {**pk.ALL_UAL1_BODIES, **WAVE1_BODIES}


# ==========================================================================
# WAVE 2 & WAVE 3 BODY SPECS & HEAD SHAPES
# ==========================================================================

OGRE_BODY = pk.make_monster_body(
    'body_ogre', 'Ogre Siege Juggernaut',
    chest=1.32, waist=1.44, belly=1.54, hips=1.32, depth=1.38,
    arm=1.24, leg=1.22, neck=1.38, shoulder=1.32, slouch=0.006,
)

KOBOLD_BODY = pk.make_monster_body(
    'body_kobold', 'Kobold Draconic',
    chest=0.84, waist=0.82, belly=0.86, hips=0.88, depth=0.86,
    arm=0.84, leg=0.88, neck=0.84, shoulder=0.86, slouch=0.050,
)

LIZARDMAN_BODY = pk.make_monster_body(
    'body_lizardman', 'Lizardman Reptilian',
    chest=1.06, waist=0.96, belly=1.00, hips=1.04, depth=1.06,
    arm=1.04, leg=1.06, neck=1.16, shoulder=1.10, slouch=0.024,
)

DEMON_BODY = pk.make_monster_body(
    'body_demon', 'Demon Fiend',
    chest=1.10, waist=0.88, belly=0.90, hips=0.98, depth=1.02,
    arm=1.06, leg=0.98, neck=1.08, shoulder=1.14, slouch=0.014,
)

OGRE_HEAD_SHAPE = {
    'plug': (0.064, 0.062, 0.062),
    'chin': (0.104, 0.136, 0.064),
    'jaw': (0.132, 0.140, 0.106),
    'cheek': (0.132, 0.128, 0.118),
    'brow': (0.128, 0.136, 0.120),
    'upper': (0.108, 0.104, 0.108),
    'crown': (0.068, 0.060, 0.066),
}

KOBOLD_HEAD_SHAPE = {
    'plug': (0.042, 0.044, 0.044),
    'chin': (0.056, 0.112, 0.042),
    'jaw': (0.080, 0.120, 0.078),
    'cheek': (0.092, 0.114, 0.092),
    'brow': (0.096, 0.122, 0.102),
    'upper': (0.084, 0.096, 0.104),
    'crown': (0.048, 0.046, 0.056),
}

LIZARDMAN_HEAD_SHAPE = {
    'plug': (0.054, 0.052, 0.052),
    'chin': (0.072, 0.126, 0.052),
    'jaw': (0.102, 0.134, 0.090),
    'cheek': (0.112, 0.122, 0.102),
    'brow': (0.112, 0.130, 0.110),
    'upper': (0.092, 0.098, 0.106),
    'crown': (0.054, 0.050, 0.060),
}

DEMON_HEAD_SHAPE = {
    'plug': (0.046, 0.046, 0.046),
    'chin': (0.048, 0.104, 0.044),
    'jaw': (0.082, 0.112, 0.084),
    'cheek': (0.102, 0.114, 0.100),
    'brow': (0.108, 0.122, 0.108),
    'upper': (0.096, 0.100, 0.106),
    'crown': (0.056, 0.054, 0.060),
}


# ==========================================================================
# RACE 4 (WAVE 2): LICH (Necromantic Commander, Floating Crown & Shroud)
# ==========================================================================

def headwear_lich_crown(part, shape=pk.HEAD_ENVELOPE):
    """Floating broken iron-and-bone crown hovering above the skull with tall spires (hides_hair=True, <= 166 tris)."""
    part.skin = pk.SKIN_HEAD
    # Hover 3.2 cm above crown so clear daylight / negative space separates skull from crown!
    base_y = pk.HEAD_Y['crown'] + 0.032
    r_x = pk.head_side_x(shape, pk.HEAD_Y['brow'], 0.004) + 0.008
    r_z = pk.head_section(shape, pk.HEAD_Y['brow'])[1] + 0.008
    # Broken diadem ring (6 front/side segments leaving a dramatic rear fracture gap!)
    ring_angles = (-125, -75, -30, 0, 30, 75, 125)
    bot_pts = [V(math.sin(math.radians(a)) * r_x, base_y, pk.HEAD_Z + math.cos(math.radians(a)) * r_z) for a in ring_angles]
    top_pts = [p + V(0, 0.036, 0) for p in bot_pts]
    part.loft([bot_pts, top_pts], 'metal', closed=False, toward=Z, two_sided=True, thickness=0.010, ao=0.08)
    # Five jagged asymmetrical spires rising high into silhouette (center spire tallest!)
    for idx, (ang, height, reg) in enumerate((
        (-105, 0.145, 'metal'),
        (-52, 0.185, 'metal'),
        (0, 0.255, 'accent'),
        (52, 0.185, 'metal'),
        (105, 0.145, 'metal'),
    )):
        rad = math.radians(ang)
        bx = math.sin(rad) * r_x
        bz = pk.HEAD_Z + math.cos(rad) * r_z
        out_x = math.sin(rad) * 0.032
        out_z = math.cos(rad) * 0.032
        _spike(part, V(bx, base_y + 0.026, bz), V(bx + out_x, base_y + 0.026 + height, bz + out_z),
               0.022 if idx == 2 else 0.018, reg, n=4, up=Z, ao=0.14 if idx == 2 else 0.06)


def torso_lich_gorget(part, body):
    """High winged necromantic collar, open-rib funerary vestment & flared bell sleeves (<= 516 tris)."""
    b = body
    # Leave 'chest' uncovered so skeleton ribs peek cleanly between the funerary stole panels!
    part.covers = ['upperarm', 'forearm', 'legs_waist']
    neck = b.torso['neck_base'].y
    # Tall dramatic flared funerary collar behind the skull
    torso_stack(
        part,
        b,
        [
            ('shoulder', 0.020, {'y': 1.50}),
            ('shoulder', 0.022),
            ('neck_base', 0.018, {'skin': SKIN_NECK}),
            ('neck_base', 0.044, {'y': neck + 0.165, 'widen': 0.065, 'back': 0.068, 'front': -0.010, 'skin': SKIN_NECK}),
        ],
        'primary',
        band_regions=['metal', 'primary', 'accent'],
        band_ao=[0.06, 0.04, 0.12],
    )
    # Twin vertical funerary stole strips framing the exposed glowing ribcage center
    with part.mirrored():
        stole_rings = [
            [_torso_at(b, 1.54, 0.36, 0.022), _torso_at(b, 1.54, 0.78, 0.020)],
            [_torso_at(b, 1.34, 0.32, 0.024), _torso_at(b, 1.34, 0.72, 0.022)],
            [_torso_at(b, 1.14, 0.30, 0.024), _torso_at(b, 1.14, 0.68, 0.022)],
        ]
        with part.skinned(pk.SKIN_TORSO):
            part.loft(stole_rings, 'primary', closed=False, toward=Z, band_regions=['primary', 'accent'],
                      two_sided=True, thickness=0.005, inner_region='secondary', inner_ao=-0.20)
        # Flared necromantic sleeves + pointed bone-trimmed shoulder mantles (with closed inward cuff return!)
        arm_stack(
            part,
            b,
            [(0, 0.014), (1.4, 0.024), (3.0, 0.016), (4.0, 0.022), (5.5, 0.034), (6.0, 0.038), (6.0, 0.000, 0.654)],
            'primary',
            cap_start=False,
            cap_end=False,
            ring_skins=[
                pk.SKIN_TORSO,
                pk.SKIN_SHOULDER_CAP_L,
                pk.SKIN_ELBOW_HI_L,
                pk.SKIN_ELBOW_LO_L,
                pk.SKIN_ARM_L,
                pk.SKIN_FOREARM_END_L,
                pk.SKIN_FOREARM_END_L,
            ],
            band_regions=['secondary', 'primary', 'primary', 'primary', 'accent', 'secondary'],
            band_ao=[0.04, 0.0, -0.02, 0.04, 0.10, -0.22],
        )
    belt(part, b, 1.148, 0.018, 0.052, 'secondary', bulge=0.008, flat=False)
    torso_plate(part, b, 1.148, 2, 0.036, 0.060, 0.056, 0.014, 'accent', shrink=0.72, ao=0.14)


def legs_lich_shroud(part, body):
    """Long hovering split funerary shroud robes with open negative space near the ground (<= 420 tris)."""
    b = body
    part.covers = ['pelvis']
    pelvis_shell(part, b, 'secondary', grow=0.014, ao=-0.08, skip_seat_sides=True)
    # Long billowing split shroud stopping well above ground (y=0.34) with pointed tattered robe hem!
    shroud_rings = pk.skirt_tail_rings(
        b,
        [
            {'y': 1.152, 'clearance': 0.018, 'back_x': 0.011, 'front_x': 0.013, 'front_pad': 0.022, 'back_pad': 0.015},
            {'y': 0.960, 'clearance': 0.026, 'back_x': 0.013, 'front_x': 0.016, 'front_pad': 0.028, 'back_pad': 0.024},
            {'y': 0.650, 'clearance': 0.032, 'back_x': 0.015, 'front_x': 0.018, 'front_pad': 0.032, 'back_pad': 0.030},
            {'y': 0.360, 'clearance': 0.036, 'back_x': 0.016, 'front_x': 0.020, 'front_pad': 0.034, 'back_pad': 0.032,
             'v_drop': (0.06, -0.05, -0.10, -0.04, 0.06)},
        ],
        two_sided_margin=0.006,
    )
    shroud_cells = pk.skirt_cell_skins(
        [1.0, 0.16, 0.0, 0.0],
        [1.0, 0.80, 0.20, 0.0],
        [1.0, 0.16, 0.0, 0.0],
        calf_shares=[0.0, 0.0, 0.25, 0.65],
    )
    with part.mirrored():
        part.loft(
            shroud_rings,
            'primary',
            cell_skins=shroud_cells,
            closed=False,
            band_regions=['primary', 'primary', 'secondary'],
            band_ao=[0.02, -0.04, -0.10],
            two_sided=True,
            thickness=0.005,
            inner_region='secondary',
            inner_ao=-0.24,
        )


def back_lich_mantle(part, body):
    """Tall twin-spired skeletal dorsal halo framing the Lich's floating crown (<= 134 tris)."""
    b = body
    z_top = pk.torso_surface_z(b, 1.54, 0.0, 0.034, 'back')
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(b, 1.50, 0.0, 0.0, 'back')):
        part.box(V(0, 1.52, z_top - 0.020), (0.24, 0.050, 0.034), 'metal', taper=0.84, ao=0.06)
        with part.mirrored():
            # Curved outer bone-iron spire arch rising past shoulders
            arch = [
                V(0.085, 1.52, z_top - 0.024),
                V(0.220, 1.72, z_top - 0.078),
                V(0.245, 1.98, z_top - 0.110),
            ]
            part.tube(arch, [0.024, 0.020, 0.012], 4, 'metal', up=Z,
                      tip_end=V(0.165, 2.18, z_top - 0.095), cap_start=True, ao=0.08)
            # Hanging tattered shroud banner ribbon behind spire
            r0 = [V(0.04, 1.50, z_top - 0.028), V(0.14, 1.48, z_top - 0.034)]
            r1 = [V(0.06, 0.96, z_top - 0.125), V(0.16, 0.98, z_top - 0.130)]
            part.loft([r0, r1], 'primary', closed=False, toward=-Z, two_sided=True, thickness=0.004,
                      inner_region='secondary', inner_ao=-0.22)


def held_lich_staff(part):
    """Necromantic curved crook staff with suspended diamond phylactery crystal (hand_r, <= 400 tris)."""
    # Canonical staff grip: stop butt at -0.04 like held_wizard_staff so hips & robes clear in every animation!
    part.tube([V(0, -0.04, 0), V(0, 0.0, 0), V(0, 0.28, 0), V(0, 0.62, 0.014)],
              [0.018, 0.020, 0.020, 0.022], 5, 'secondary', up=Z, cap_start=True, ao=-0.06)
    part.lathe([(0.024, 0.56), (0.032, 0.61), (0.024, 0.65)], 5, 'accent', ao=0.10)
    # Curved crescent hook head
    hook = [
        V(0, 0.62, 0.014),
        V(0, 0.74, 0.068),
        V(0, 0.88, 0.088),
        V(0, 0.99, 0.014),
        V(0, 0.93, -0.072),
    ]
    part.tube(hook, [0.022, 0.024, 0.022, 0.018, 0.011], 5, 'metal', up=X,
              tip_end=V(0, 0.83, -0.084), ao=0.08)
    # Suspended phylactery diamond crystal floating cleanly inside the crook!
    c = V(0, 0.81, 0.004)
    part.loft([pk.ring(c, X, Z, 0.040, 0.040, 4)], 'eye',
              tip_start=c - V(0, 0.068, 0), tip_end=c + V(0, 0.076, 0), ao=0.28)


def held_goblin_blade(part):
    """Serrated curved goblin/assassin shiv along +Y grip axis (hand_r, <= 400 tris)."""
    part.tube([V(0, -0.075, 0), V(0, 0.085, 0)], [0.016, 0.017], 5, 'secondary', up=Z, cap_start=True, ao=-0.06)
    part.box(V(0, 0.095, 0.006), (0.028, 0.020, 0.088), 'metal', taper=(0.82, 0.86), ao=0.06)
    blade = [
        [V(0.008, 0.105, -0.012), V(-0.008, 0.105, -0.012), V(-0.008, 0.105, 0.036), V(0.008, 0.105, 0.036)],
        [V(0.009, 0.235, -0.018), V(-0.009, 0.235, -0.018), V(-0.009, 0.235, 0.048), V(0.009, 0.235, 0.048)],
        [V(0.006, 0.345, -0.008), V(-0.006, 0.345, -0.008), V(-0.006, 0.345, 0.030), V(0.006, 0.345, 0.030)],
    ]
    part.loft(blade, 'metal', cap_start=True, tip_end=V(0, 0.435, 0.014), ao=0.10)


def held_ogre_hammer(part):
    """Heavy iron-bound ogre siege battering maul along +Y grip axis (hand_r, <= 400 tris)."""
    part.tube([V(0, -0.09, 0), V(0, 0.0, 0), V(0, 0.56, 0)], [0.022, 0.024, 0.028], 6, 'secondary',
              up=Z, cap_start=True, cap_end=True, ao=-0.06)
    part.lathe([(0.026, -0.10), (0.038, -0.08), (0.026, -0.06)], 6, 'metal', cap_start=True, ao=0.04)
    part.lathe([(0.030, 0.42), (0.038, 0.47), (0.030, 0.51)], 6, 'accent', ao=0.08)
    # Chunky octagonal iron siege ram block (+Z flat face, -Z wedged breaker spike)
    part.box(V(0, 0.585, 0.018), (0.125, 0.135, 0.210), 'metal', taper=0.88, ao=0.06)
    part.box(V(0, 0.585, 0.132), (0.138, 0.148, 0.034), 'accent', taper=0.84, ao=0.10)
    _spike(part, V(0, 0.585, -0.082), V(0, 0.585, -0.185), 0.048, 'metal', n=4, up=Y, ao=0.08)


# ==========================================================================
# RACE 5 (WAVE 2): OGRE (Upright Rectangular Armored Siege Juggernaut)
# ==========================================================================

def build_ogre_body(part, body):
    """Massive upright barrel-bodied Ogre juggernaut (<= 746 tris)."""
    build_body(part, body)


def head_ogre(part):
    """Heavy square-jawed Ogre bull-head with thick flat brow & stubby tusks (<= 210 tris)."""
    part.skin = pk.SKIN_HEAD
    shape = OGRE_HEAD_SHAPE
    part.loft([pk.head_ring(shape, pk.HEAD_Y[k]) for k in pk.HEAD_STATION_KEYS], 'skin', cap_start=True, cap_end=True)
    front = lambda y: pk.head_front_z(shape, y)  # noqa: E731
    # Broad flat boxer nose
    part.box(V(0, 1.825, front(1.825) + 0.012), (0.056, 0.040, 0.030), 'skin', taper=0.84, ao=-0.04)
    # Heavy overhanging monolithic brow block
    part.box(V(0, 1.886, front(1.886) + 0.008), (0.205, 0.036, 0.034), 'skin', taper=0.88, ao=-0.08)
    # Wide grimacing jaw mouth
    part.plate(V(0, 1.768, front(1.768) + 0.002), Z, Y, 0.112, 0.018, 0.005, 'hair', shrink=0.92, ao=-0.42)
    with part.mirrored():
        part.plate(V(0.050, 1.856, front(1.856) + 0.002), Z, Y, 0.030, 0.013, 0.005, 'eye', shrink=0.82, ao=0.20)
        # Compact thick ears (distinct from Troll's huge drooping ears & Orc's pointed ears)
        part.box(V(0.130, 1.838, pk.HEAD_Z - 0.008), (0.028, 0.050, 0.028), 'skin', taper=0.80, ao=-0.06)
        # Stubby thick biological tusk (race-locked, never faction-dyed)
        t_base = V(0.056, 1.762, front(1.762) + 0.002)
        _spike(part, t_base, t_base + V(0.008, 0.046, 0.016), 0.015, 'skin', n=4, up=X, ao=0.32)


def torso_ogre_siege(part, body):
    """Iconic domed iron gut-plate across belly, chain harness & massive furnace pauldron (<= 516 tris)."""
    b = body
    part.covers = ['legs_waist']
    # Wide heavy leather girdle & massive iron gut-plate (distinct rectangular frontal armor plane!)
    belt(part, b, 1.165, 0.028, 0.125, 'secondary', bulge=0.016, flat=False)
    torso_plate(part, b, 1.258, 2, 0.056, 0.310, 0.268, 0.042, 'metal', corner=0.048, shrink=0.76, ao=0.08)
    # Faction heraldic boss plate riveted dead-center on the gut-plate
    torso_plate(part, b, 1.258, 2, 0.100, 0.140, 0.132, 0.018, 'primary', corner=0.024, shrink=0.78, ao=0.06)
    torso_plate(part, b, 1.258, 2, 0.118, 0.058, 0.058, 0.010, 'accent', shrink=0.70, ao=0.14)
    # Heavy diagonal shoulder harness leaving right shoulder & back recovery straps visible
    _torso_strap(
        part,
        b,
        [
            ('front', 1.24, -0.68, 0.024),
            ('front', 1.40, -0.12, 0.030),
            ('front', 1.54, 0.48, 0.032),
            ('top', b.torso['shoulder'].y, 0.50, 0.030),
            ('back', 1.50, 0.44, 0.028),
            ('back', 1.22, -0.60, 0.020),
        ],
        'secondary',
        half=0.036,
        thick=0.016,
        ao=-0.06,
    )
    # Massive bolted iron siege pauldron on LEFT shoulder only (asymmetric artillery profile)
    with part.skinned(SKIN_PAULDRON_L):
        plates = [pk.arm_ring(b, 0.35, 0.030), pk.arm_ring(b, 1.15, 0.052), pk.arm_ring(b, 1.90, 0.032)]
        part.loft(plates, 'metal', band_regions=['metal', 'primary'], band_ao=[0.10, 0.02], cap_start=False, cap_end=True)
    # Heavy iron forearm bracers on both arms
    with part.mirrored():
        arm_stack(part, b, [(4.1, 0.008), (4.9, 0.024), (5.7, 0.010)], 'metal',
                  band_regions=['secondary', 'metal'], band_ao=[-0.04, 0.08])


def legs_ogre_plate(part, body):
    """Heavy faction war-apron & riveted iron siege greaves (<= 420 tris)."""
    b = body
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    pelvis_shell(part, b, 'secondary', grow=0.016, ao=-0.06, skip_seat_sides=True)
    plate_rings = pk.skirt_tail_rings(
        b,
        [
            {'y': 1.155, 'clearance': 0.024, 'back_x': 0.014, 'front_x': 0.016, 'front_pad': 0.030, 'back_pad': 0.018},
            {'y': 1.030, 'clearance': 0.036, 'back_x': 0.015, 'front_x': 0.018, 'front_pad': 0.038, 'back_pad': 0.030},
            {'y': 0.855, 'clearance': 0.036, 'back_x': 0.017, 'front_x': 0.020, 'front_pad': 0.032, 'back_pad': 0.028},
        ],
        two_sided_margin=0.006,
    )
    plate_cells = pk.skirt_cell_skins([1.0, 0.16, 0.0], [1.0, 0.80, 0.22], [1.0, 0.16, 0.0])
    with part.mirrored():
        part.loft(plate_rings, 'primary', cell_skins=plate_cells, closed=False,
                  band_regions=['primary', 'metal'], band_ao=[0.02, 0.06],
                  two_sided=True, thickness=0.006, inner_region='secondary', inner_ao=-0.22)
        leg_stack(
            part,
            b,
            [(0, 0.016), (1.3, 0.016), (2.4, 0.016), (3.6, 0.026), (5.0, 0.020), (6.0, 0.014), (7.0, 0.006)],
            'secondary',
            band_regions=['secondary', 'secondary', 'metal', 'metal', 'metal', 'secondary'],
            band_ao=[-0.04, -0.04, 0.06, 0.08, 0.04, -0.08],
        )
        pk.build_foot(part, b, 'metal', grow=0.014, sole=0.016, sole_region='secondary', ao=0.02)


def headwear_ogre_visor(part, shape=pk.HEAD_ENVELOPE):
    """Flat-topped riveted iron siege pot-helm & brow visor (hides_hair=True, <= 166 tris)."""
    part.skin = pk.SKIN_HEAD
    rim = pk.HEAD_Y['brow'] - 0.006
    pk.head_shell(part, 'metal', 0.032, front=rim, temple=rim, side=rim - 0.024, back=rim - 0.032,
                  top_lift=0.018, flare=0.014, shape=shape, ao=0.06)
    # Thick flat iron visor brow bar with faction accent crest strip
    part.plate(V(0, rim + 0.008, pk.head_front_z(shape, rim, 0.034) + 0.008), Z, Y, 0.210, 0.034, 0.018, 'metal', shrink=0.90, ao=0.08)
    part.box(V(0, pk.HEAD_Y['crown'] + 0.028, pk.HEAD_Z), (0.042, 0.036, 0.175), 'accent', taper=0.84, ao=0.12)


# ==========================================================================
# RACE 6 (WAVE 3): KOBOLD (Draconic Tunneler with Long Low Tail & Snout)
# ==========================================================================

def build_kobold_body(part, body):
    """Compact draconic Kobold body with integrated long low counterweight tail (<= 746 tris)."""
    build_body(part, body)
    # Replace nothing; add a lean 4-sided pelvis-skinned horizontal reptile tail (+28 tris -> 764? Wait: trim!
    # Wait: body_athletic is 736 tris, ceiling is 746 tris! So attach tail on legs_kobold_wraps or back_kobold_traps
    # so body_kobold stays 736 <= 746 tris while EVERY Kobold always shows its long horizontal tail!)


def head_kobold(part):
    """Draconic Kobold head: long forward snout, swept twin horns, narrow reptilian eyes (<= 210 tris)."""
    part.skin = pk.SKIN_HEAD
    shape = KOBOLD_HEAD_SHAPE
    part.loft([pk.head_ring(shape, pk.HEAD_Y[k]) for k in pk.HEAD_STATION_KEYS], 'skin', cap_start=True, cap_end=True)
    front = lambda y: pk.head_front_z(shape, y)  # noqa: E731
    # Broad blunt draconic muzzle snout (distinct reptilian snout, never a narrow beak!)
    snout_z = front(1.812)
    part.tube(
        [V(0, 1.816, snout_z - 0.018), V(0, 1.810, snout_z + 0.052), V(0, 1.805, snout_z + 0.092)],
        [0.056, 0.044, 0.032],
        5,
        'skin',
        up=Y,
        cap_start=False,
        cap_end=True,
        ao=0.04,
    )
    part.plate(V(0, 1.784, snout_z + 0.054), Z, Y, 0.064, 0.012, 0.006, 'hair', shrink=0.90, ao=-0.42)
    with part.mirrored():
        # Side-set reptilian eyes
        part.plate(V(0.058, 1.854, front(1.854) - 0.012), V(0.55, 0.10, 0.82), Y, 0.028, 0.014, 0.005, 'eye', shrink=0.80, ao=0.24)
        # Swept-back twin draconic horns (race-locked biological keratin, never faction-dyed!)
        hb = V(0.052, 1.915, pk.HEAD_Z - 0.010)
        hm = V(0.078, 1.968, pk.HEAD_Z - 0.115)
        ht = V(0.092, 1.995, pk.HEAD_Z - 0.215)
        part.tube([hb, hm], [0.024, 0.016], 4, 'hair', up=Y, tip_end=ht, cap_start=False, ao=0.16)


def torso_kobold_miner(part, body):
    """Kobold sapper mining harness with iron shoulder rivets & faction cloth wrap (<= 516 tris)."""
    b = body
    part.covers = ['chest', 'legs_waist']
    torso_stack(
        part,
        b,
        [
            ('hips', 0.011, {'y': 1.09}),
            ('belt', 0.014),
            ('ribs', 0.015),
            ('chest', 0.017),
            ('shoulder', 0.015),
            ('neck_base', 0.010, {'skin': SKIN_NECK}),
        ],
        'secondary',
        cap_end=True,
        band_regions=['secondary', 'primary', 'primary', 'secondary', 'accent'],
        band_ao=[-0.06, 0.02, 0.04, -0.04, 0.08],
    )
    belt(part, b, 1.145, 0.015, 0.052, 'secondary', bulge=0.006, flat=False)
    torso_plate(part, b, 1.145, 2, 0.034, 0.058, 0.046, 0.012, 'metal', shrink=0.78)
    with part.mirrored():
        arm_stack(part, b, [(4.2, 0.004), (5.0, 0.014), (5.7, 0.004)], 'secondary', band_ao=[-0.04, -0.08])


def legs_kobold_wraps(part, body):
    """Kobold wrapped leg bindings + long low horizontal draconic tail (<= 420 tris)."""
    b = body
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    pelvis_shell(part, b, 'secondary', grow=0.011, ao=-0.06, skip_seat_sides=True)
    # Iconic long low horizontal draconic tail skinned to pelvis (keeps body_kobold <= 746 tris!)
    back_z = pk.torso_surface_z(b, 1.05, 0.0, 0.010, 'back')
    with part.skinned(pk.SKIN_TORSO):
        part.tube(
            [V(0, 1.05, back_z + 0.015), V(0, 0.96, back_z - 0.24), V(0, 0.88, back_z - 0.52)],
            [0.056, 0.038, 0.020],
            5,
            'skin',
            up=Y,
            tip_end=V(0, 0.84, back_z - 0.74),
            cap_start=False,
            ao=0.04,
        )
    with part.mirrored():
        leg_stack(
            part,
            b,
            [(0, 0.010), (1.3, 0.010), (2.4, 0.009), (3.6, 0.016), (5.0, 0.014), (6.0, 0.012), (7.0, 0.006)],
            'skin',
            band_regions=['skin', 'skin', 'primary', 'secondary', 'secondary', 'secondary'],
            band_ao=[0, 0, 0.02, -0.04, -0.04, -0.08],
        )
        pk.build_foot(part, b, 'skin', grow=0.008, sole=0.012, sole_region='hair', ao=-0.04)


def back_kobold_traps(part, body):
    """Angular sapper trap-frame & iron stakes pack (sharp silhouette vs Goblin's round keg!, <= 134 tris)."""
    b = body
    z_back = pk.torso_surface_z(b, 1.40, 0.0, 0.030, 'back')
    with part.skinned(SKIN_BACK), part.anchored(pk.torso_point(b, 1.40, 0.0, 0.0, 'back')):
        part.box(V(0, 1.40, z_back - 0.055), (0.24, 0.28, 0.11), 'secondary', taper=0.88, ao=-0.04)
        # Angular crossed iron trap jaws / sapper stakes jutting diagonally above shoulders
        with part.mirrored():
            part.tube([V(0.06, 1.28, z_back - 0.085), V(0.16, 1.72, z_back - 0.125)], [0.018, 0.014], 4, 'metal', up=Z,
                      tip_end=V(0.19, 1.82, z_back - 0.135), cap_start=True, ao=0.10)
        part.plate(V(0, 1.41, z_back - 0.112), -Z, Y, 0.14, 0.14, 0.012, 'accent', shrink=0.80, ao=0.10)


# ==========================================================================
# RACE 7 (WAVE 3): LIZARDMAN (Broad Neck Fan, Heavy Tail, Phalanx Shield & Spear)
# ==========================================================================

def build_lizardman_body(part, body):
    """Broad reptilian Lizardman body (<= 746 tris)."""
    build_body(part, body)


def head_lizardman(part):
    """Lizardman crocodilian snout + iconic broad scalloped neck fan frill (<= 210 tris)."""
    part.skin = pk.SKIN_HEAD
    shape = LIZARDMAN_HEAD_SHAPE
    part.loft([pk.head_ring(shape, pk.HEAD_Y[k]) for k in pk.HEAD_STATION_KEYS], 'skin', cap_start=True, cap_end=True)
    front = lambda y: pk.head_front_z(shape, y)  # noqa: E731
    # Heavy blunt crocodilian snout
    sz = front(1.816)
    part.tube(
        [V(0, 1.818, sz - 0.020), V(0, 1.814, sz + 0.068), V(0, 1.808, sz + 0.108)],
        [0.064, 0.052, 0.036],
        6,
        'skin',
        up=Y,
        cap_start=False,
        cap_end=True,
        ao=0.04,
    )
    with part.mirrored():
        part.plate(V(0.066, 1.858, front(1.858) - 0.014), V(0.55, 0.12, 0.82), Y, 0.030, 0.015, 0.005, 'eye', shrink=0.80, ao=0.24)
        # Broad flared scalloped neck fan / crest frill framing the skull (race-locked reptilian biology!)
        for dy, dx, dz, rad in ((0.085, 0.195, -0.055, 0.030), (0.015, 0.220, -0.060, 0.032), (-0.055, 0.185, -0.055, 0.026)):
            base = V(0.095, 1.845 + dy * 0.4, pk.HEAD_Z - 0.020)
            tip = V(dx, 1.845 + dy, pk.HEAD_Z + dz)
            _spike(part, base, tip, rad, 'skin', n=3, flat=0.35, up=Z, ao=0.26)


def torso_lizard_scale(part, body):
    """Reptilian warrior pectoral collar, diagonal woven sash & scale bracers (<= 516 tris)."""
    b = body
    part.covers = ['legs_waist']
    # Wide tribal gold/metal pectoral collar leaving broad scaled chest & shoulders visible
    torso_stack(
        part,
        b,
        [
            ('chest', 0.018, {'y': 1.46}),
            ('shoulder', 0.022),
            ('neck_base', 0.016, {'skin': SKIN_NECK}),
        ],
        'metal',
        band_regions=['accent', 'metal'],
        band_ao=[0.10, 0.06],
    )
    _torso_strap(
        part,
        b,
        [
            ('front', 1.18, -0.64, 0.018),
            ('front', 1.35, -0.10, 0.024),
            ('front', 1.50, 0.48, 0.028),
        ],
        'primary',
        half=0.036,
        thick=0.012,
        ao=0.04,
    )
    belt(part, b, 1.148, 0.018, 0.062, 'primary', bulge=0.008, flat=False)
    torso_plate(part, b, 1.148, 2, 0.038, 0.072, 0.058, 0.016, 'metal', shrink=0.76, ao=0.10)
    with part.mirrored():
        arm_stack(part, b, [(4.1, 0.006), (5.0, 0.020), (5.7, 0.006)], 'metal',
                  band_regions=['primary', 'metal'], band_ao=[0.02, 0.08])


def legs_lizard_wraps(part, body):
    """Lizardman war-kilt, heavy counterweight crocodile tail & shin bindings (<= 420 tris)."""
    b = body
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    pelvis_shell(part, b, 'primary', grow=0.014, ao=-0.04, skip_seat_sides=True)
    # Thick heavy crocodilian tail extending backward & downward (starts outside pelvis shell for zero bind clip!)
    back_z = pk.torso_surface_z(b, 1.04, 0.0, 0.024, 'back')
    with part.skinned(pk.SKIN_TORSO):
        part.tube(
            [V(0, 1.04, back_z - 0.030), V(0, 0.90, back_z - 0.28), V(0, 0.72, back_z - 0.58)],
            [0.072, 0.054, 0.030],
            5,
            'skin',
            up=Y,
            tip_end=V(0, 0.62, back_z - 0.84),
            cap_start=True,
            ao=0.04,
        )
    kilt_rings = pk.skirt_tail_rings(
        b,
        [
            {'y': 1.150, 'clearance': 0.016, 'back_x': 0.012, 'front_x': 0.014, 'front_pad': 0.020, 'back_pad': 0.014},
            {'y': 1.030, 'clearance': 0.022, 'back_x': 0.013, 'front_x': 0.016, 'front_pad': 0.024, 'back_pad': 0.020},
            {'y': 0.900, 'clearance': 0.022, 'back_x': 0.014, 'front_x': 0.017, 'front_pad': 0.022, 'back_pad': 0.018},
        ],
        two_sided_margin=0.006,
    )
    kilt_cells = pk.skirt_cell_skins([1.0, 0.16, 0.0], [1.0, 0.80, 0.22], [1.0, 0.16, 0.0])
    with part.mirrored():
        part.loft(kilt_rings, 'primary', cell_skins=kilt_cells, closed=False,
                  band_regions=['primary', 'accent'], band_ao=[0.02, 0.08],
                  two_sided=True, thickness=0.005, inner_region='secondary', inner_ao=-0.20)
        leg_stack(
            part,
            b,
            [(0, 0.010), (1.3, 0.010), (2.4, 0.010), (3.6, 0.018), (5.0, 0.016), (6.0, 0.012), (7.0, 0.006)],
            'skin',
            band_regions=['skin', 'skin', 'metal', 'primary', 'secondary', 'skin'],
            band_ao=[0, 0, 0.06, 0.02, -0.04, 0],
        )
        pk.build_foot(part, b, 'skin', grow=0.010, sole=0.012, sole_region='hair', ao=-0.04)


def held_scale_shield(part):
    """Hexagonal sun-crested Lizardman phalanx scale shield (hand_l, <= 400 tris)."""
    offset, centre = 0.098, 0.068
    turn = Matrix(((0, 1, 0, offset), (0, 0, 1, 0), (1, 0, 0, centre), (0, 0, 0, 1)))
    with part.placed(turn):
        part.lathe([(0.205, 0.0), (0.196, 0.028)], 6, 'primary', cap_start=True, cap_end=True, ao=0.02)
        part.lathe([(0.200, -0.004), (0.224, 0.013), (0.198, 0.030)], 6, 'metal', band_ao=[-0.06, 0.08])
        part.lathe([(0.082, 0.030), (0.058, 0.058)], 6, 'accent', tip_end=V(0, 0.084, 0), ao=0.14)
    part.tube([V(0, -0.070, 0), V(0, 0.070, 0)], [0.015, 0.015], 4, 'secondary', up=Z, cap_start=True, cap_end=True)
    for height in (0.070, -0.070):
        part.tube([V(0.0, height, 0.0), V(offset + 0.004, height * 1.04, 0.014)], [0.012, 0.010], 4, 'secondary', up=Z, ao=-0.1)


def held_lizard_blade(part):
    """Barbed obsidian-tipped Lizardman phalanx spear / dart-lance (hand_r, <= 400 tris)."""
    part.tube([V(0, -0.04, 0), V(0, 0.62, 0)], [0.017, 0.018], 5, 'secondary', up=Z, cap_start=True, ao=-0.06)
    part.lathe([(0.025, 0.52), (0.031, 0.58), (0.023, 0.64)], 5, 'accent', ao=0.10)
    # Barbed broad leaf obsidian spearhead
    blade = [
        [V(0.009, 0.62, 0.020), V(-0.009, 0.62, 0.020), V(-0.009, 0.62, -0.020), V(0.009, 0.62, -0.020)],
        [V(0.011, 0.74, 0.056), V(-0.011, 0.74, 0.056), V(-0.011, 0.74, -0.056), V(0.011, 0.74, -0.056)],
    ]
    part.loft(blade, 'metal', cap_start=True, tip_end=V(0, 0.98, 0), ao=0.12)


# ==========================================================================
# RACE 8 (WAVE 3): DEMON (Tall Forked Horns, Obsidian V-Armor, Rift Jammer)
# ==========================================================================

def build_demon_body(part, body):
    """Sharp V-tapered athletic Demon fiend body (<= 746 tris)."""
    build_body(part, body)


def head_demon(part):
    """Angular Demon head with massive tall forked swept-up horns & glowing eyes (<= 210 tris)."""
    part.skin = pk.SKIN_HEAD
    shape = DEMON_HEAD_SHAPE
    part.loft([pk.head_ring(shape, pk.HEAD_Y[k]) for k in pk.HEAD_STATION_KEYS], 'skin', cap_start=True, cap_end=True)
    front = lambda y: pk.head_front_z(shape, y)  # noqa: E731
    # Sharp brow + glowing demon eyes + gaunt jaw
    part.plate(V(0, 1.772, front(1.772) + 0.002), Z, Y, 0.062, 0.012, 0.004, 'hair', shrink=0.90, ao=-0.42)
    with part.mirrored():
        part.plate(V(0.040, 1.858, front(1.858) + 0.003), Z, V(-0.24, 0.97, 0), 0.032, 0.012, 0.005, 'eye', shrink=0.78, ao=0.28)
        # Signature TALL FORKED HORNS curving up & outward (race-locked dark obsidian keratin, never faction-dyed!)
        hb = V(0.056, 1.918, pk.HEAD_Z + 0.010)
        hm = V(0.135, 2.040, pk.HEAD_Z + 0.032)
        ht = V(0.185, 2.240, pk.HEAD_Z - 0.035)
        part.tube([hb, hm], [0.030, 0.022], 4, 'hair', up=Z, tip_end=ht, cap_start=False,
                  band_regions=['hair', 'hair'], band_ao=[-0.12, 0.16])
        # Secondary forward fork tine
        _spike(part, hm, hm + V(0.045, 0.088, 0.062), 0.015, 'hair', n=3, up=Z, ao=0.16)


def torso_demon_obsidian(part, body):
    """Jagged obsidian V-armor with glowing chest fracture & sharp angular pauldrons (<= 516 tris)."""
    b = body
    part.covers = ['chest', 'legs_waist']
    torso_stack(
        part,
        b,
        [
            ('belt', 0.013, {'y': 1.135}),
            ('waist', 0.011),
            ('ribs', 0.016, {'front': 0.008}),
            ('chest', 0.022, {'front': 0.014}),
            ('shoulder', 0.020),
            ('neck_base', 0.014, {'skin': SKIN_NECK}),
        ],
        'secondary',
        cap_end=True,
        band_regions=['secondary', 'primary', 'primary', 'metal', 'metal'],
        band_ao=[-0.08, 0.0, 0.04, 0.08, 0.04],
    )
    # Narrow illuminated ember fracture down chest sternum (respects <1% emission area!)
    torso_plate(part, b, 1.405, 2, 0.056, 0.028, 0.100, 0.010, 'eye', shrink=0.55, ao=0.28)
    belt(part, b, 1.148, 0.016, 0.046, 'metal', bulge=0.008, flat=False)
    with part.mirrored():
        # Razor-angular obsidian pauldron spikes
        with part.skinned(SKIN_PAULDRON_L):
            plates = [pk.arm_ring(b, 0.45, 0.022), pk.arm_ring(b, 1.20, 0.038), pk.arm_ring(b, 1.85, 0.024)]
            part.loft(plates, 'metal', band_regions=['metal', 'primary'], band_ao=[0.08, 0.02], cap_start=False, cap_end=True)
            top = pk.facet(plates[1], 1, axis=X)[0]
            _spike(part, top - V(0.01, 0.01, 0), top + V(0.085, 0.135, -0.020), 0.028, 'metal', n=4, up=Z, ao=0.10)
        arm_stack(part, b, [(4.1, 0.006), (5.0, 0.018), (5.7, 0.006)], 'metal', band_ao=[0.06, -0.06])


def legs_demon_hoof(part, body):
    """Angular obsidian demon greaves, jagged faction loin-plates & cloven hooves (<= 420 tris)."""
    b = body
    part.covers = ['pelvis', 'thigh', 'shin', 'foot']
    pelvis_shell(part, b, 'secondary', grow=0.012, ao=-0.08, skip_seat_sides=True)
    tasset_rings = pk.skirt_tail_rings(
        b,
        [
            {'y': 1.150, 'clearance': 0.020, 'back_x': 0.012, 'front_x': 0.014, 'front_pad': 0.022, 'back_pad': 0.014},
            {'y': 1.020, 'clearance': 0.028, 'back_x': 0.014, 'front_x': 0.016, 'front_pad': 0.028, 'back_pad': 0.022},
            {'y': 0.820, 'clearance': 0.028, 'back_x': 0.016, 'front_x': 0.018, 'front_pad': 0.022, 'back_pad': 0.022,
             'v_drop': (0.04, -0.03, -0.085, -0.02, 0.04)},
        ],
        two_sided_margin=0.006,
    )
    tasset_cells = pk.skirt_cell_skins([1.0, 0.16, 0.0], [1.0, 0.80, 0.22], [1.0, 0.16, 0.0])
    with part.mirrored():
        part.loft(tasset_rings, 'primary', cell_skins=tasset_cells, closed=False,
                  band_regions=['primary', 'accent'], band_ao=[0.02, 0.08],
                  two_sided=True, thickness=0.005, inner_region='secondary', inner_ao=-0.22)
        leg_stack(
            part,
            b,
            [(0, 0.012), (1.3, 0.012), (2.4, 0.014), (3.6, 0.022), (5.0, 0.018), (6.0, 0.014), (7.0, 0.008)],
            'skin',
            band_regions=['skin', 'skin', 'metal', 'metal', 'hair', 'hair'],
            band_ao=[0, 0, 0.06, 0.08, -0.10, -0.14],
        )
        pk.build_foot(part, b, 'hair', grow=0.016, sole=0.018, sole_region='metal', ao=-0.10)


def back_demon_spines(part, body):
    """Swept angular demonic wing-spines flaring out behind shoulders (race-locked biology, thick roots, <= 134 tris)."""
    b = body
    z_back_hi = pk.torso_surface_z(b, 1.48, 0.0, 0.0, 'back')
    z_back_lo = pk.torso_surface_z(b, 1.40, 0.0, 0.0, 'back')
    with part.skinned(pk.Skin(rigid={'spine_03': 1.0})), part.anchored(pk.torso_point(b, 1.48, 0.0, 0.0, 'back')):
        with part.mirrored():
            # Upper primary swept wing-spar with thick muscular root anchored deep into upper back
            part.tube(
                [V(0.056, 1.48, z_back_hi + 0.042), V(0.280, 1.72, z_back_hi - 0.095), V(0.420, 1.88, z_back_hi - 0.165)],
                [0.046, 0.028, 0.014],
                4,
                'hair',
                up=Z,
                tip_end=V(0.495, 1.78, z_back_hi - 0.200),
                cap_start=True,
                ao=-0.06,
            )
            # Lower secondary splayed wing-rib extended cleanly into animated back surface (0 mm detachment in jog!)
            part.tube(
                [V(0.056, 1.42, z_back_lo + 0.052), V(0.260, 1.46, z_back_lo - 0.115)],
                [0.036, 0.018],
                4,
                'hair',
                up=Z,
                tip_end=V(0.385, 1.32, z_back_lo - 0.175),
                cap_start=True,
                ao=0.06,
            )


def held_demon_staff(part):
    """Geometric split-ring arcane rift jammer staff with suspended core shard (hand_r, <= 400 tris)."""
    part.tube([V(0, -0.04, 0), V(0, 0.62, 0.010)], [0.019, 0.021], 5, 'secondary', up=Z, cap_start=True, ao=-0.06)
    # Angular hexagonal open rift ring at staff head
    cy = 0.80
    pts_a = [V(0.0, cy + math.sin(math.radians(a)) * 0.155, math.cos(math.radians(a)) * 0.155) for a in (-70, -25, 25, 70)]
    pts_b = [V(0.0, cy + math.sin(math.radians(a)) * 0.155, math.cos(math.radians(a)) * 0.155) for a in (110, 155, 205, 250)]
    part.tube(pts_a, [0.016, 0.020, 0.020, 0.016], 4, 'metal', up=X, cap_start=True, cap_end=True, ao=0.10)
    part.tube(pts_b, [0.016, 0.020, 0.020, 0.016], 4, 'metal', up=X, cap_start=True, cap_end=True, ao=0.10)
    # Glowing core shard suspended inside the open rift ring
    c = V(0.0, cy, 0.0)
    part.loft([pk.ring(c, X, Z, 0.038, 0.038, 4)], 'eye',
              tip_start=c - V(0, 0.065, 0), tip_end=c + V(0, 0.065, 0), ao=0.28)


ALL_MONSTER_RACE_BODIES = {
    'body_goblin': GOBLIN_BODY,
    'body_skeleton': SKELETON_BODY,
    'body_ogre': OGRE_BODY,
    'body_kobold': KOBOLD_BODY,
    'body_lizardman': LIZARDMAN_BODY,
    'body_demon': DEMON_BODY,
}

ALL_EXPANDED_BODIES = {**pk.ALL_UAL1_BODIES, **ALL_MONSTER_RACE_BODIES}
