"""Rigged Alien Bosses & Swarmer Minions for `run-chisel-space`:
- `body_alien_blob_king` (Blob King Boss on canonical 22-joint `kaiju` rig)
- `body_alien_tentacle_pilot` (Tentacle Mothership Pilot on canonical 28-joint `arachnid` rig)
- `body_alien_swarmer` (Alien Swarmer Minion on canonical 23-joint `quadruped` rig)

Each creature body stays <= 1,100 triangles, 1 material (Poly_Atlas_Mat), all 7 UV regions,
explicit left/right socket skinning, grounded soles, and shares the canonical clip-bearing
rig GLBs in `run-chisel-monsters` (exported here with `animations=None` to avoid duplicate
`creatureRigs` entries).
"""

from __future__ import annotations

import math
from mathutils import Matrix, Vector

import polykit as pk
from polykit import V, X, Y, Z
from softkit import aim, decal, orb, stroke

KAIJU_CONTRACT = pk.load_json('kaiju-rig.json')
ARACHNID_CONTRACT = pk.load_json('arachnid-rig.json')
QUADRUPED_CONTRACT = pk.load_json('quadruped-rig.json')


def _v(contract, joint):
    return Vector(contract['worldPositions'][joint])


def _cone(part, base, tip, r, region, skin, *, n=4, cap=True, ao=0.0):
    axis = (tip - base).normalized()
    hint = X if abs(axis.x) < 0.8 else Y
    right, upward, _ = pk.frame_from(axis, hint)
    with part.skinned(skin):
        part.loft([pk.ring(base, right, upward, r, r, n)], region, tip_end=tip, cap_start=cap, ao=ao)


def _gem(part, centre, r, region, skin, *, ao=0.18):
    """A small octahedron: a bead, a bubble, or a gem."""
    centre = Vector(centre)
    with part.skinned(skin):
        part.loft([pk.ring(centre, X, Z, r, r, 4)], region, tip_start=centre - Y * r, tip_end=centre + Y * r, ao=ao)


def _drip(part, top, length, r, region, skin, *, n=4, ao=0.04):
    """A slime drip: a neck that hangs from `top` and a heavy drop at the end."""
    top = Vector(top)
    rings = [pk.ring(top, X, Z, r * 0.95, r * 0.95, n),
             pk.ring(top - Y * length * 0.50, X, Z, r * 0.55, r * 0.55, n),
             pk.ring(top - Y * length * 0.80, X, Z, r, r, n)]
    with part.skinned(skin):
        part.loft(rings, region, tip_end=top - Y * (length + r * 0.5), ao=ao, band_ao=[ao - 0.04, ao + 0.06])


def _eye(part, centre, normal, r, skin, *, pupil=(0.0, 0.0), slit=False, pupil_region='secondary'):
    """A bulging eye: a dome on the surface and a dark pupil. `pupil` moves the pupil in parts of the radius."""
    centre, normal = Vector(centre), Vector(normal).normalized()
    depth = r * 0.52
    with part.skinned(skin):
        with part.placed(aim(centre, normal)):
            part.lathe([(r, 0.0), (r * 0.88, depth * 0.58), (r * 0.60, depth)], 6, 'eye', cap_end=True, ao=0.26)
        right, upward, _ = pk.frame_from(normal, Y)
        middle = centre + normal * depth + right * (pupil[0] * r) + upward * (pupil[1] * r)
        width, height = (r * 0.34, r * 0.92) if slit else (r * 0.62, r * 0.74)
        decal(part, middle, normal, Y, width, height, pupil_region, ao=-0.10, lift=0.004)


# ==========================================================================
# 1. BLOB KING BOSS (`body_alien_blob_king` on `kaiju` rig)
# ==========================================================================

def build_alien_blob_king_mesh(solver):
    """Gelatinous Alien Blob King: a pear-shaped slime body, slime drips, two large eyes, a wide grin, and a tilted crown."""
    part = pk.Part('body_alien_blob_king')
    c = KAIJU_CONTRACT
    t1, t2, t3 = _v(c, 'tail_01'), _v(c, 'tail_02'), _v(c, 'tail_03')

    # Pear-shaped slime body with 10 sides. One side faces +Z: this is the face.
    stations = [
        (0.36, -0.16, 0.34, 0.32, pk.rigid(pelvis=1.0)),
        (0.50, -0.14, 0.56, 0.52, pk.rigid(pelvis=1.0)),
        (0.76, -0.06, 0.64, 0.60, pk.rigid(pelvis=0.6, spine_01=0.4)),
        (1.00, 0.08, 0.58, 0.55, pk.rigid(spine_01=0.6, chest=0.4)),
        (1.22, 0.20, 0.48, 0.47, pk.rigid(chest=0.8, neck=0.2)),
        (1.44, 0.29, 0.44, 0.44, pk.rigid(neck=0.6, head=0.4)),
        (1.66, 0.34, 0.40, 0.40, pk.rigid(head=1.0)),
        (1.82, 0.35, 0.26, 0.26, pk.rigid(head=1.0)),
    ]
    part.loft([pk.ring(V(0, y, cz), X, Z, rx, rz, 10) for y, cz, rx, rz, _ in stations], 'primary', cap_start=True, cap_end=True,
              ring_skins=[skin for *_, skin in stations],
              band_regions=['secondary', 'secondary', 'primary', 'primary', 'primary', 'primary', 'skin'],
              band_ao=[-0.10, -0.04, 0.02, 0.06, 0.08, 0.10, 0.14])
    # Light belly patch on the front side.
    with part.skinned(pk.rigid(pelvis=0.3, spine_01=0.7)):
        decal(part, V(0, 0.88, 0.555), V(0, -0.35, 0.94), Y, 0.34, 0.23, 'skin', ao=0.10, lift=0.006)
    with part.skinned(pk.rigid(spine_01=0.3, chest=0.7)):
        decal(part, V(0, 1.11, 0.624), V(0, -0.21, 0.98), Y, 0.28, 0.19, 'skin', ao=0.12, lift=0.006)

    # Slime drips: a skirt below the belly, and one drip below each arm.
    for angle_deg, length, radius in ((18, 0.34, 0.09), (58, 0.26, 0.075), (118, 0.40, 0.10), (162, 0.28, 0.08), (214, 0.36, 0.09),
                                      (270, 0.26, 0.08), (322, 0.38, 0.095)):
        angle = math.radians(angle_deg)
        _drip(part, V(math.cos(angle) * 0.615, 0.74, -0.065 + math.sin(angle) * 0.575), length, radius, 'skin',
              pk.rigid(pelvis=0.7, spine_01=0.3), ao=0.08)
    with part.skinned(pk.rigid(head=1.0)):
        decal(part, V(-0.19, 1.745, 0.575), V(-0.45, 0.62, 0.80), Y, 0.11, 0.05, 'skin', ao=0.24, lift=0.006)
        decal(part, V(-0.285, 1.69, 0.50), V(-0.72, 0.50, 0.60), Y, 0.045, 0.045, 'skin', ao=0.24, lift=0.008)

    # Face: two large eyes of different size, heavy brows, and a wide grin with gold teeth.
    head_skin = pk.rigid(head=1.0)
    for sx, radius, pupil in ((1, 0.125, (-0.18, -0.10)), (-1, 0.105, (0.20, -0.08))):
        angle = math.radians(27)
        normal = V(sx * math.sin(angle), 0.08, math.cos(angle))
        centre = V(0, 1.61, 0.335) + V(normal.x, 0, normal.z) * 0.395
        _eye(part, centre, normal, radius, head_skin, pupil=pupil)
        with part.skinned(head_skin):
            part.box(centre + V(-sx * 0.012, radius * 0.86, 0.05), (radius * 2.2, 0.065, 0.10), 'secondary',
                     right=V(1.0, sx * 0.46, -sx * 0.42), up=Y, ao=-0.02)
    mouth_skin = pk.rigid(neck=0.6, head=0.4)

    def face_z(x, y):
        return 0.648 + (y - 1.22) * 0.28 - 0.95 * x * x

    with part.skinned(mouth_skin):
        outline = [(-0.27, 1.44), (0.27, 1.44), (0.23, 1.33), (0.10, 1.26), (-0.10, 1.26), (-0.23, 1.33)]
        part.slab([V(x, y, face_z(x, y) + 0.004) for x, y in outline], 0.012, 'secondary', normal=Z, shrink=0.92, ao=-0.24)
    for tx in (-0.18, -0.06, 0.06, 0.18):
        _cone(part, V(tx, 1.435, face_z(tx, 1.43) + 0.03), V(tx, 1.36, face_z(tx, 1.36) + 0.04), 0.036, 'accent', mouth_skin,
              cap=False, ao=0.16)
    jaw_skin = pk.rigid(jaw=1.0)
    with part.skinned(jaw_skin):
        lip = [V(x, y, face_z(x, y) + 0.03) for x, y in ((-0.29, 1.37), (-0.13, 1.25), (0.13, 1.25), (0.29, 1.37))]
        part.tube(lip, [0.04, 0.055, 0.055, 0.04], 4, 'primary', up=Z, cap_start=True, cap_end=True, ao=0.06)
        part.slab([V(-0.09, 1.30, 0.672), V(0.09, 1.30, 0.672), V(0.06, 1.375, 0.685), V(-0.06, 1.375, 0.685)], 0.012, 'metal',
                  normal=Z, shrink=0.80, ao=0.10)
    _drip(part, V(-0.20, 1.29, face_z(-0.20, 1.29) + 0.03), 0.13, 0.036, 'skin', jaw_skin, ao=0.10)
    for tx in (-0.12, 0.0, 0.12):
        _cone(part, V(tx, 1.285, face_z(tx, 1.29) + 0.05), V(tx, 1.355, face_z(tx, 1.35) + 0.055), 0.03, 'accent', jaw_skin,
              cap=False, ao=0.16)

    # Tilted royal crown with ball tips, a velvet lining, and gems.
    with part.skinned(head_skin):
        with part.placed(Matrix.Translation(V(0.03, 1.80, 0.34)) @ Matrix.Rotation(math.radians(-13), 4, 'Z')
                         @ Matrix.Rotation(math.radians(6), 4, 'X')):
            part.lathe([(0.20, 0.0), (0.235, 0.10), (0.21, 0.15), (0.15, 0.10)], 8, 'accent', cap_end=True,
                       band_regions=['accent', 'accent', 'metal'], band_ao=[0.14, 0.18, -0.04])
            for k in range(5):
                angle = math.radians(90 + 72 * k)
                ca, sa = math.cos(angle), math.sin(angle)
                tip = V(ca * 0.26, 0.31, sa * 0.26)
                part.loft([pk.ring(V(ca * 0.215, 0.13, sa * 0.215), V(-sa, 0, ca), V(ca, 0, sa), 0.06, 0.035, 4)], 'accent',
                          tip_end=tip, ao=0.20)
                part.loft([pk.ring(tip, X, Z, 0.036, 0.036, 4)], 'metal', tip_start=tip - Y * 0.036, tip_end=tip + Y * 0.036, ao=0.20)
            for angle_deg, region in ((90, 'metal'), (18, 'eye'), (162, 'eye')):
                angle = math.radians(angle_deg)
                ca, sa = math.cos(angle), math.sin(angle)
                decal(part, V(ca * 0.207, 0.05, sa * 0.207), V(ca, -0.3, sa), V(1, 1, 0) if angle_deg == 90 else Y, 0.07, 0.07, region,
                      ao=0.20, lift=0.012)

    # Slime tail that gets thin toward the tip.
    part.loft([pk.ring(t1 + V(0, 0.0, 0.16), X, Y, 0.30, 0.24, 6), pk.ring(t1, X, Y, 0.26, 0.20, 6), pk.ring(t2, X, Y, 0.19, 0.14, 6),
               pk.ring(t3, X, Y, 0.11, 0.08, 6)], 'primary', cap_start=True, tip_end=t3 + V(0, -0.08, -0.34),
              ring_skins=[pk.rigid(pelvis=0.6, tail_01=0.4), pk.rigid(tail_01=1.0), pk.rigid(tail_02=1.0), pk.rigid(tail_03=1.0)],
              band_regions=['secondary', 'primary', 'skin'], ao=0.02)

    # Bubbles in the slime.
    _gem(part, V(0.0, 1.22, -0.28), 0.12, 'hair', pk.rigid(chest=1.0), ao=0.14)
    _gem(part, V(0.30, 0.98, -0.40), 0.085, 'hair', pk.rigid(spine_01=1.0), ao=0.14)
    _gem(part, V(-0.34, 0.74, 0.44), 0.075, 'hair', pk.rigid(pelvis=0.6, spine_01=0.4), ao=0.14)
    _gem(part, t2 + V(0.0, 0.17, 0.06), 0.07, 'hair', pk.rigid(tail_02=1.0), ao=0.14)

    # Short slime arms with three pointed fingers (explicit left/right names).
    for side, sgn in (('l', 1.0), ('r', -1.0)):
        upper, lower, hand = (pk.rigid(**{f'arm_upper_{side}': 1.0}), pk.rigid(**{f'arm_lower_{side}': 1.0}),
                              pk.rigid(**{f'hand_{side}': 1.0}))
        part.tube([V(sgn * 0.32, 1.10, 0.25), V(sgn * 0.50, 1.08, 0.29), V(sgn * 0.64, 1.03, 0.33)], [0.15, 0.13, 0.12], 6, 'primary',
                  up=Y, cap_start=True, cap_end=True, ring_skins=[upper, lower, hand], ao=0.04)
        with part.skinned(hand):
            part.box(V(sgn * 0.71, 1.00, 0.35), (0.20, 0.20, 0.21), 'skin', bevel=0.05, ao=0.08)
        for dy, dz in ((0.06, 0.07), (0.05, -0.07), (-0.07, 0.01)):
            _cone(part, V(sgn * 0.78, 1.00 + dy, 0.35 + dz), V(sgn * 0.93, 0.95 + dy * 1.6, 0.36 + dz * 1.8), 0.048, 'skin', hand,
                  cap=False, ao=0.12)
        _drip(part, V(sgn * 0.50, 1.00, 0.29), 0.20, 0.05, 'primary', lower)

    # Short heavy legs. Each foot has three toes and stands on y = 0.
    for side, sgn in (('l', 1.0), ('r', -1.0)):
        upper, lower, foot = (pk.rigid(**{f'leg_upper_{side}': 1.0}),
                              pk.rigid(**{f'leg_lower_{side}': 0.7, f'leg_upper_{side}': 0.3}), pk.rigid(**{f'foot_{side}': 1.0}))
        part.tube([V(sgn * 0.23, 0.64, -0.17), V(sgn * 0.25, 0.40, -0.10), V(sgn * 0.26, 0.14, -0.14)], [0.17, 0.16, 0.17], 6,
                  'secondary', up=Z, cap_start=True, cap_end=True, ring_skins=[upper, lower, foot], ao=-0.04)
        with part.skinned(foot):
            part.box(V(sgn * 0.27, 0.08, -0.07), (0.32, 0.16, 0.40), 'primary', bevel=0.04, ao=-0.02)
        for dx in (-0.10, 0.0, 0.10):
            _cone(part, V(sgn * 0.27 + dx, 0.06, 0.11), V(sgn * 0.27 + dx * 1.25, 0.035, 0.24), 0.05, 'skin', foot, cap=False, ao=0.08)

    return part.to_mesh(solver=solver)


# ==========================================================================
# 2. TENTACLE MOTHERSHIP PILOT (`body_alien_tentacle_pilot` on `arachnid` rig)
# ==========================================================================

def build_alien_tentacle_pilot_mesh(solver):
    """Tentacle Mothership Pilot: a soft mantle with two eyes, a brain in a ribbed glass pod, a power sac, and 8 curved tentacles."""
    part = pk.Part('body_alien_tentacle_pilot')
    c = ARACHNID_CONTRACT

    body_p = _v(c, 'body')
    head_p = _v(c, 'head')
    abd_p = _v(c, 'abdomen')
    body_skin = pk.rigid(body=1.0)
    centre_z = body_p.z - 0.02

    with part.skinned(body_skin):
        # Soft mantle.
        orb(part, (0.0, 0.46, centre_z), 0.31, 0.30, 8, 'primary', stacks=3, pole=0.42,
            band_regions=['secondary', 'primary', 'skin'], band_ao=[-0.08, 0.02, 0.08])
        # Metal pod collar with status lights.
        part.lathe([(0.25, 0.70), (0.33, 0.77), (0.27, 0.85)], 8, 'metal', center=(0, 0, centre_z), cap_end=True, band_ao=[0.02, 0.10])
        for angle_deg in (45, 90, 135, 225, 315):
            angle = math.radians(angle_deg)
            ca, sa = math.cos(angle), math.sin(angle)
            decal(part, V(ca * 0.292, 0.735, centre_z + sa * 0.292), V(ca, -0.75, sa), Y, 0.07, 0.05,
                  'eye' if angle_deg == 90 else 'accent', ao=0.24, lift=0.006)
        # Brain: two lobes with fold lines, on a stem.
        part.lathe([(0.10, 0.85), (0.07, 0.94)], 6, 'primary', center=(0, 0, centre_z), ao=-0.02)
        for sx in (-1, 1):
            orb(part, (sx * 0.088, 1.05, centre_z), 0.125, 0.15, 6, 'skin', rz=0.19, stacks=3, pole=0.40, ao=0.12)
            for z0, z1, y in ((0.10, 0.02, 1.13), (-0.02, -0.11, 1.12), (0.13, 0.05, 1.03)):
                stroke(part, V(sx * 0.19, y, centre_z + z0), V(sx * 0.17, y + 0.05, centre_z + z1), V(sx, 0.5, 0), 0.022, 'accent',
                       ao=0.10, lift=0.012)
        # Glass pod: two rib arches, a top cap with an antenna, and light marks on the glass.
        for angle_deg in (45, 135):
            angle = math.radians(angle_deg)
            ca, sa = math.cos(angle), math.sin(angle)
            arch = [V(ca * r, y, centre_z + sa * r) for r, y in ((0.27, 0.85), (0.29, 1.06), (0.19, 1.25), (0.0, 1.32), (-0.19, 1.25),
                                                                   (-0.29, 1.06), (-0.27, 0.85))]
            part.tube(arch, [0.02] * 7, 3, 'metal', up=V(-sa, 0, ca), ao=0.10)
        part.lathe([(0.07, 1.30), (0.05, 1.35)], 6, 'metal', center=(0, 0, centre_z), cap_end=True, ao=0.12)
        part.tube([V(0, 1.35, centre_z), V(0.02, 1.50, centre_z - 0.03)], [0.012, 0.010], 3, 'metal', up=Z, ao=0.10)
        for mark_y, mark_x, height in ((1.12, -0.10, 0.16), (1.02, -0.02, 0.09)):
            decal(part, V(mark_x, mark_y, centre_z + 0.275), V(mark_x * 1.2, 0.35, 1.0), Y, 0.045, height, 'hair', ao=0.26, lift=0.0)
        # Face on the mantle: two large eyes with slit pupils and brows.
        for sx in (-1, 1):
            angle = math.radians(27)
            normal = V(sx * math.sin(angle), 0.36, math.cos(angle))
            centre = V(sx * math.sin(angle) * 0.262, 0.585, centre_z + math.cos(angle) * 0.262)
            _eye(part, centre, normal, 0.085, body_skin, slit=True)
            part.box(centre + V(0, 0.085, 0.018), (0.17, 0.04, 0.06), 'secondary', right=V(1.0, sx * 0.30, -sx * 0.42), up=Y, ao=-0.02)
    _gem(part, V(0.02, 1.52, centre_z - 0.03), 0.032, 'eye', body_skin, ao=0.28)

    # Siphon mouth on `head`.
    with part.skinned(pk.rigid(head=1.0)):
        with part.placed(aim(head_p + V(0, 0.07, 0.03), V(0, -0.15, 1.0))):
            part.lathe([(0.075, 0.0), (0.05, 0.09), (0.065, 0.12), (0.04, 0.10)], 5, 'accent', cap_end=True,
                       band_regions=['skin', 'accent', 'secondary'], band_ao=[0.04, 0.14, -0.20])

    # Power sac with a glow band, and two feed tubes to the pod collar on `abdomen`.
    with part.skinned(pk.rigid(abdomen=1.0)):
        orb(part, (0.0, abd_p.y + 0.12, abd_p.z - 0.22), 0.20, 0.19, 6, 'primary', rz=0.24, stacks=3, pole=0.42,
            band_regions=['secondary', 'hair', 'primary'], band_ao=[-0.06, 0.22, 0.04])
    for sx in (-1, 1):
        part.tube([V(sx * 0.09, abd_p.y + 0.26, abd_p.z - 0.26), V(sx * 0.15, 0.80, abd_p.z - 0.20), V(sx * 0.15, 0.76, centre_z - 0.24)],
                  [0.028] * 3, 3, 'hair', up=X, ring_skins=[pk.rigid(abdomen=1.0), pk.rigid(abdomen=0.5, body=0.5), body_skin], ao=0.16)

    # 8 curved tentacles (explicit left/right bone names). Each one arches up, comes down, and curls at the tip.
    for leg_i in (1, 2, 3, 4):
        for side, sgn in (('l', 1.0), ('r', -1.0)):
            b_coxa, b_femur, b_tibia = f'leg_{leg_i}_{side}_coxa', f'leg_{leg_i}_{side}_femur', f'leg_{leg_i}_{side}_tibia'
            p_coxa, p_femur, p_tibia = _v(c, b_coxa), _v(c, b_femur), _v(c, b_tibia)
            out = V(p_tibia.x - body_p.x, 0.0, p_tibia.z - body_p.z).normalized()
            across = Y.cross(out)
            curl = across * (0.10 if leg_i % 2 else -0.10)
            path = [p_coxa, p_femur, p_femur.lerp(p_tibia, 0.62) + Y * 0.045, p_tibia + out * 0.03,
                    V(p_tibia.x, 0.33, p_tibia.z) + out * 0.17, V(p_tibia.x, 0.085, p_tibia.z) + out * 0.25,
                    V(p_tibia.x, 0.05, p_tibia.z) + out * 0.39 + curl * 0.4]
            tip = V(p_tibia.x, 0.15, p_tibia.z) + out * 0.50 + curl
            coxa, femur, tibia = pk.rigid(**{b_coxa: 1.0}), pk.rigid(**{b_femur: 1.0}), pk.rigid(**{b_tibia: 1.0})
            part.tube(path, [0.082, 0.078, 0.072, 0.066, 0.056, 0.046, 0.034], 5, 'primary', up=across, tip_end=tip,
                      ring_skins=[coxa, pk.rigid(**{b_femur: 0.6, b_coxa: 0.4}), femur, pk.rigid(**{b_tibia: 0.6, b_femur: 0.4}),
                                  tibia, tibia, tibia],
                      band_regions=['primary', 'primary', 'skin', 'skin', 'accent', 'accent'],
                      band_ao=[0.0, 0.03, 0.06, 0.08, 0.10, 0.14])

    return part.to_mesh(solver=solver)


# ==========================================================================
# 3. ALIEN SWARMER MINION (`body_alien_swarmer` on `quadruped` rig)
# ==========================================================================

def build_alien_swarmer_mesh(solver):
    """Alien swarmer: an armoured hound body, one large eye, a fanged jaw, glowing spore pods, clawed legs, and a stinger tail."""
    part = pk.Part('body_alien_swarmer')
    c = QUADRUPED_CONTRACT

    pelvis, s1, s2, chest = _v(c, 'pelvis'), _v(c, 'spine_01'), _v(c, 'spine_02'), _v(c, 'chest')
    neck, head, jaw = _v(c, 'neck'), _v(c, 'head'), _v(c, 'jaw')
    t1, t2, t3 = _v(c, 'tail_01'), _v(c, 'tail_02'), _v(c, 'tail_03')
    flat = math.pi / 8

    # Body with a flat back for the armour plates.
    stations = [
        (pelvis + V(0, 0.0, -0.12), 0.12, 0.11, pk.rigid(pelvis=1.0)),
        (pelvis, 0.20, 0.19, pk.rigid(pelvis=1.0)),
        (s1, 0.24, 0.21, pk.rigid(spine_01=1.0)),
        (s2, 0.26, 0.22, pk.rigid(spine_02=1.0)),
        (chest, 0.25, 0.23, pk.rigid(chest=1.0)),
        (neck + V(0, -0.03, -0.03), 0.17, 0.17, pk.rigid(neck=1.0)),
    ]
    part.loft([pk.ring(pos, X, Y, rx, ry, 8, phase=flat) for pos, rx, ry, _ in stations], 'primary', cap_start=True, cap_end=True,
              ring_skins=[skin for *_, skin in stations], band_regions=['secondary', 'primary', 'primary', 'primary', 'skin'],
              band_ao=[-0.06, 0.0, 0.02, 0.04, 0.08])
    # Three armour plates that overlap, each with a back spike.
    for pos, bone, width, length in ((s1 + V(0, 0.205, -0.03), 'spine_01', 0.36, 0.24), (s2 + V(0, 0.225, 0.0), 'spine_02', 0.42, 0.25),
                                     (chest + V(0, 0.235, 0.02), 'chest', 0.38, 0.24)):
        skin = pk.rigid(**{bone: 1.0})
        with part.skinned(skin):
            part.box(pos, (width, 0.07, length), 'metal', right=X, up=V(0, 1.0, 0.22), bevel=0.022, taper=(0.72, 0.9), ao=0.08)
        _cone(part, pos + V(0, 0.02, -0.04), pos + V(0, 0.20, -0.16), 0.05, 'hair', skin, cap=False, ao=0.14)
    # Glowing spore pods on the flanks and the rump.
    for pos, radius, bone in ((s1 + V(0.21, 0.10, -0.08), 0.075, 'spine_01'), (s1 + V(-0.21, 0.10, -0.08), 0.075, 'spine_01'),
                              (s2 + V(0.24, 0.08, 0.06), 0.06, 'spine_02'), (s2 + V(-0.24, 0.08, 0.06), 0.06, 'spine_02'),
                              (pelvis + V(0, 0.20, -0.02), 0.085, 'pelvis')):
        _gem(part, pos, radius, 'accent', pk.rigid(**{bone: 1.0}), ao=0.24)

    # Head: a wide skull, one large eye with a heavy lid, antennae, and fangs.
    head_skin = pk.rigid(head=1.0)
    skull = [(head + V(0, 0.02, -0.13), 0.17, 0.16), (head + V(0, 0.05, 0.02), 0.25, 0.21), (head + V(0, 0.05, 0.16), 0.23, 0.19),
             (head + V(0, 0.04, 0.27), 0.14, 0.12)]
    with part.skinned(head_skin):
        part.loft([pk.ring(pos, X, Y, rx, ry, 8, phase=flat) for pos, rx, ry in skull], 'skin', cap_start=True, cap_end=True,
                  band_regions=['primary', 'skin', 'skin'], band_ao=[0.02, 0.08, 0.10])
        part.box(head + V(0, 0.215, 0.20), (0.30, 0.07, 0.13), 'primary', right=X, up=V(0, 1.0, -0.42), bevel=0.02, ao=0.0)
    _eye(part, head + V(0, 0.085, 0.255), V(0, 0.22, 1.0), 0.125, head_skin, slit=True)
    for sx in (-1, 1):
        with part.skinned(head_skin):
            part.tube([head + V(sx * 0.11, 0.20, 0.0), head + V(sx * 0.18, 0.38, -0.06), head + V(sx * 0.22, 0.44, -0.20)],
                      [0.022, 0.016, 0.012], 3, 'hair', up=Z, ao=0.10)
        _gem(part, head + V(sx * 0.225, 0.45, -0.23), 0.035, 'accent', head_skin, ao=0.26)
        _cone(part, head + V(sx * 0.21, -0.02, 0.14), head + V(sx * 0.12, -0.10, 0.36), 0.04, 'metal', head_skin, cap=False, ao=0.14)
        _cone(part, head + V(sx * 0.07, -0.10, 0.25), head + V(sx * 0.07, -0.19, 0.27), 0.03, 'metal', head_skin, cap=False, ao=0.16)
    jaw_skin = pk.rigid(jaw=1.0)
    with part.skinned(jaw_skin):
        part.box(jaw + V(0, -0.05, 0.04), (0.26, 0.07, 0.26), 'secondary', right=X, up=Y, bevel=0.02, taper=(0.78, 0.8), ao=-0.04)
    for tx, tz in ((-0.085, 0.12), (0.085, 0.12), (-0.10, 0.0), (0.10, 0.0)):
        _cone(part, jaw + V(tx, -0.02, tz), jaw + V(tx, 0.065, tz + 0.01), 0.026, 'metal', jaw_skin, cap=False, ao=0.16)

    # Whip tail that curls up to a glowing bulb with a stinger.
    part.loft([pk.ring(t1, X, Y, 0.10, 0.10, 5), pk.ring(t2, X, Y, 0.075, 0.075, 5), pk.ring(t3, X, Y, 0.052, 0.052, 5),
               pk.ring(t3 + V(0, 0.07, -0.13), X, Y, 0.04, 0.04, 5)], 'secondary', cap_start=True, cap_end=True,
              ring_skins=[pk.rigid(tail_01=1.0), pk.rigid(tail_02=1.0), pk.rigid(tail_03=1.0), pk.rigid(tail_03=1.0)],
              band_regions=['secondary', 'primary', 'primary'], ao=0.04)
    _gem(part, t3 + V(0, 0.13, -0.19), 0.075, 'accent', pk.rigid(tail_03=1.0), ao=0.26)
    _cone(part, t3 + V(0, 0.17, -0.22), t3 + V(0, 0.33, -0.16), 0.035, 'hair', pk.rigid(tail_03=1.0), cap=False, ao=0.16)

    # Four legs with knee spikes and three claws. Each paw stands on y = 0.
    for tag, sgn in (('fl', 1.0), ('fr', -1.0), ('bl', 1.0), ('br', -1.0)):
        u, lo, pw = _v(c, f'leg_{tag}_upper'), _v(c, f'leg_{tag}_lower'), _v(c, f'leg_{tag}_paw')
        upper, lower, paw = (pk.rigid(**{f'leg_{tag}_upper': 1.0}), pk.rigid(**{f'leg_{tag}_lower': 0.8, f'leg_{tag}_upper': 0.2}),
                             pk.rigid(**{f'leg_{tag}_paw': 1.0}))
        part.tube([u + V(sgn * 0.04, 0.02, 0), lo + V(sgn * 0.03, 0, 0), pw + V(sgn * 0.02, 0.03, 0)], [0.10, 0.068, 0.055], 6, 'primary',
                  up=Z, cap_start=True, cap_end=True, ring_skins=[upper, lower, paw], band_regions=['primary', 'metal'], ao=0.02)
        back = -1.0 if tag[0] == 'f' else 1.0
        _cone(part, lo + V(sgn * 0.03, 0.02, back * -0.04), lo + V(sgn * 0.05, 0.10, back * -0.19), 0.04, 'metal',
              pk.rigid(**{f'leg_{tag}_lower': 1.0}), cap=False, ao=0.12)
        with part.skinned(paw):
            part.box(V(pw.x + sgn * 0.02, 0.04, pw.z + 0.03), (0.15, 0.08, 0.19), 'secondary', bevel=0.02, ao=-0.02)
        for dx in (-0.05, 0.0, 0.05):
            _cone(part, V(pw.x + sgn * 0.02 + dx, 0.045, pw.z + 0.11), V(pw.x + sgn * 0.02 + dx * 1.3, 0.012, pw.z + 0.21), 0.028,
                  'metal', paw, cap=False, ao=0.14)
    for tag, sgn in (('fl', 1.0), ('fr', -1.0)):
        u = _v(c, f'leg_{tag}_upper')
        with part.skinned(pk.rigid(**{f'leg_{tag}_upper': 1.0})):
            part.box(u + V(sgn * 0.12, 0.06, 0.0), (0.07, 0.17, 0.19), 'metal', right=X, up=V(sgn * 0.25, 1.0, 0), bevel=0.02, ao=0.08)

    return part.to_mesh(solver=solver)


def build_space_creatures(characters_dir, parts):
    """Build rigged alien bosses & minions as part GLBs sharing canonical Mesh2Motion rigs."""
    specs = [
        ('kaiju', 'space-kaiju-parts.glb', 'Space_Kaiju_Rig', KAIJU_CONTRACT,
         [(build_alien_blob_king_mesh, 'Blob King Boss')]),
        ('arachnid', 'space-arachnid-parts.glb', 'Space_Arachnid_Rig', ARACHNID_CONTRACT,
         [(build_alien_tentacle_pilot_mesh, 'Tentacle Mothership Pilot')]),
        ('quadruped', 'space-quadruped-parts.glb', 'Space_Quadruped_Rig', QUADRUPED_CONTRACT,
         [(build_alien_swarmer_mesh, 'Alien Swarmer Minion')]),
    ]
    for rig_id, rig_file, rig_name, contract, builders in specs:
        path = characters_dir / rig_file
        shell = pk.GlbBuilder()
        shell.add_custom_rig(contract, None, rig_name=rig_name)
        shell.write(path)
        rig = pk.Rig(path, expected_joints=contract['joints'])
        rig.check_contract(contract=contract)
        solver = pk.SegmentWeightSolver(rig)
        meshes = [fn(solver) for fn, _ in builders]
        full = pk.GlbBuilder()
        full.add_custom_rig(contract, None, rig_name=rig_name)
        for mesh, (_, label) in zip(meshes, builders):
            full.add_mesh(mesh)
            parts.append(pk.part_entry(mesh, 'space', 'body', label, rig_file, rig_id=rig_id))
        full.write(path)


def space_creature_presets():
    def _cpreset(preset_id, label, rig_id, clip, body_id, palette, props=None):
        return {
            'id': preset_id,
            'pack': 'space',
            'label': label,
            'rigId': rig_id,
            'clip': clip,
            'body': body_id,
            'head': None,
            'hair': None,
            'torso': None,
            'legs': None,
            'headwear': None,
            'back': None,
            'heldRight': None,
            'heldLeft': None,
            'palette': palette,
            'proportions': {
                'height': 1.0, 'shoulderWidth': 1.0, 'torsoBulk': 1.0, 'waistScale': 1.0,
                'headScale': 1.0, 'limbThickness': 1.0,
                **(props or {}),
            },
        }

    return [
        _cpreset(
            'space_blob_king', 'Blob King Boss', 'kaiju', 'Roar', 'body_alien_blob_king',
            {'skin': '#7ef266', 'hair': '#54d8a2', 'primary': '#42c462', 'secondary': '#2a7846',
             'accent': '#f0c43c', 'metal': '#d84266', 'eye': '#fff05c'},
            {'height': 1.28, 'torsoBulk': 1.16, 'headScale': 1.12},
        ),
        _cpreset(
            'space_tentacle_pilot', 'Tentacle Mothership Pilot', 'arachnid', 'Threat', 'body_alien_tentacle_pilot',
            {'skin': '#a472e8', 'hair': '#64d8f2', 'primary': '#6e46b8', 'secondary': '#2d2248',
             'accent': '#ff5492', 'metal': '#9ab0cc', 'eye': '#4af6e4'},
            {'height': 1.24, 'torsoBulk': 1.12},
        ),
        _cpreset(
            'space_swarmer_minion', 'Alien Swarmer Minion', 'quadruped', 'Run', 'body_alien_swarmer',
            {'skin': '#7ef27a', 'hair': '#44b85e', 'primary': '#387868', 'secondary': '#243c44',
             'accent': '#ff6a4a', 'metal': '#8ea4bc', 'eye': '#ffea48'},
            {'height': 0.85, 'headScale': 1.18},
        ),
    ]
