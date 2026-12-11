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
from mathutils import Vector

import polykit as pk
from polykit import V, X, Y, Z

KAIJU_CONTRACT = pk.load_json('kaiju-rig.json')
ARACHNID_CONTRACT = pk.load_json('arachnid-rig.json')
QUADRUPED_CONTRACT = pk.load_json('quadruped-rig.json')


def _v(contract, joint):
    return Vector(contract['worldPositions'][joint])


def _limb_seg(part, a, b, ra, rb, n, region, skin, *, cap_start=True, cap_end=True, ao=0.0):
    with part.skinned(skin):
        part.tube([a, b], [ra, rb], n, region, up=Z if abs((b - a).normalized().y) > 0.7 else Y,
                  cap_start=cap_start, cap_end=cap_end, ao=ao)


def _cone(part, base, tip, r, region, skin, *, n=4, ao=0.0):
    axis = (tip - base).normalized()
    hint = X if abs(axis.x) < 0.8 else Y
    right, upward, _ = pk.frame_from(axis, hint)
    with part.skinned(skin):
        part.loft([pk.ring(base, right, upward, r, r, n)], region, tip_end=tip, cap_start=True, ao=ao)


# ==========================================================================
# 1. BLOB KING BOSS (`body_alien_blob_king` on `kaiju` rig)
# ==========================================================================

def build_alien_blob_king_mesh(solver):
    """Massive gelatinous Alien Blob King wearing a golden royal crown (`kaiju` rig, <= 1,100 tris)."""
    part = pk.Part('body_alien_blob_king')
    c = KAIJU_CONTRACT

    pelvis = _v(c, 'pelvis')
    spine = _v(c, 'spine_01')
    chest = _v(c, 'chest')
    neck = _v(c, 'neck')
    head = _v(c, 'head')
    jaw = _v(c, 'jaw')
    t1, t2, t3 = _v(c, 'tail_01'), _v(c, 'tail_02'), _v(c, 'tail_03')

    # Bulbous royal slime torso (pelvis -> spine -> massive belly -> chest -> domed crown head)
    torso_stations = [
        (pelvis + V(0, -0.22, -0.04), 0.44, 0.42, pk.rigid(pelvis=1.0)),
        (pelvis + V(0, 0.04, 0.04), 0.56, 0.52, pk.rigid(pelvis=0.7, spine_01=0.3)),
        (spine + V(0, 0.06, 0.08), 0.54, 0.50, pk.rigid(spine_01=0.65, chest=0.35)),
        (chest + V(0, 0.04, 0.04), 0.48, 0.44, pk.rigid(chest=0.85, neck=0.15)),
        (neck + V(0, 0.02, 0.02), 0.36, 0.34, pk.rigid(neck=0.6, head=0.4)),
        (head + V(0, 0.04, 0.02), 0.34, 0.34, pk.rigid(head=1.0)),
        (head + V(0, 0.24, 0.00), 0.22, 0.22, pk.rigid(head=1.0)),
    ]
    rings = [pk.ring(pos, X, Z, rx, rz, 8) for pos, rx, rz, _ in torso_stations]
    r_skins = [sk for *_, sk in torso_stations]
    part.loft(rings, 'primary', cap_start=True, cap_end=True, ring_skins=r_skins,
              band_regions=['secondary', 'primary', 'primary', 'primary', 'skin', 'skin'],
              band_ao=[-0.06, 0.02, 0.06, 0.08, 0.08, 0.12])

    # Dripping slime belly jewel & lower jaw grin
    with part.skinned(pk.rigid(jaw=1.0)):
        part.box(jaw + V(0, -0.02, 0.20), (0.34, 0.14, 0.22), 'secondary', bevel=0.025, ao=-0.04)
        for tx in (-0.10, 0.0, 0.10):
            _cone(part, jaw + V(tx, 0.04, 0.29), jaw + V(tx, 0.11, 0.31), 0.028, 'accent', pk.rigid(jaw=1.0), ao=0.14)

    # Three glowing alien eyes + crooked royal gold crown atop Blob King's dome!
    with part.skinned(pk.rigid(head=1.0)):
        for ex, ey, ez, s in ((-0.12, 0.06, 0.31, 0.075), (0.0, 0.13, 0.32, 0.088), (0.12, 0.06, 0.31, 0.075)):
            part.plate(head + V(ex, ey, ez), Z, Y, s, s, 0.025, 'eye', shrink=0.68, ao=0.26)
        # Royal gold crown
        crown_y = head.y + 0.23
        part.lathe([(0.19, crown_y), (0.23, crown_y + 0.10), (0.20, crown_y + 0.16)], 8, 'accent',
                   center=(head.x, 0, head.z), cap_start=True, cap_end=True, ao=0.16)
        for k in range(5):
            ang = k * math.tau / 5
            px = head.x + math.cos(ang) * 0.20
            pz = head.z + math.sin(ang) * 0.20
            _cone(part, V(px, crown_y + 0.14, pz), V(px * 1.05, crown_y + 0.28, pz * 1.05), 0.042, 'accent',
                  pk.rigid(head=1.0), ao=0.18)
        part.plate(V(head.x, crown_y + 0.08, head.z + 0.23), Z, Y, 0.07, 0.07, 0.02, 'metal', shrink=0.6, ao=0.18)

    # Thick oozing gelatinous tail (tail_01 -> tail_02 -> tail_03)
    tail_rings = [
        pk.ring(t1 + V(0, 0.02, 0.10), X, Y, 0.32, 0.26, 6),
        pk.ring(t1, X, Y, 0.28, 0.22, 6),
        pk.ring(t2, X, Y, 0.20, 0.16, 6),
        pk.ring(t3, X, Y, 0.11, 0.09, 6),
    ]
    part.loft(tail_rings, 'primary', cap_start=True, tip_end=t3 + V(0, -0.05, -0.34),
              ring_skins=[pk.rigid(pelvis=0.6, tail_01=0.4), pk.rigid(tail_01=1.0),
                          pk.rigid(tail_02=1.0), pk.rigid(tail_03=1.0)],
              band_regions=['secondary', 'primary', 'skin'], ao=0.02)

    # Heavy slime arms (explicit left/right, no Part.mirrored on embedded names)
    for side, sgn in (('l', 1.0), ('r', -1.0)):
        u = _v(c, f'arm_upper_{side}') + V(sgn * 0.04, 0.0, 0.0)
        lo = _v(c, f'arm_lower_{side}')
        h = _v(c, f'hand_{side}')
        _limb_seg(part, u, lo, 0.11, 0.10, 6, 'primary', pk.rigid(**{f'arm_upper_{side}': 0.75, f'arm_lower_{side}': 0.25}), ao=0.04)
        _limb_seg(part, lo, h, 0.10, 0.11, 6, 'skin', pk.rigid(**{f'arm_lower_{side}': 0.7, f'hand_{side}': 0.3}), ao=0.06)
        with part.skinned(pk.rigid(**{f'hand_{side}': 1.0})):
            part.box(h + V(sgn * 0.08, 0.0, 0.02), (0.18, 0.16, 0.16), 'skin', bevel=0.028, ao=0.08)
            for dz in (-0.05, 0.05):
                _cone(part, h + V(sgn * 0.15, -0.02, dz), h + V(sgn * 0.24, -0.05, dz), 0.028, 'accent',
                      pk.rigid(**{f'hand_{side}': 1.0}), ao=0.14)

    # Thick stubby stomping slime legs grounded cleanly at y = 0.0
    for side, sgn in (('l', 1.0), ('r', -1.0)):
        lu = _v(c, f'leg_upper_{side}') + V(sgn * 0.04, 0.0, 0.0)
        ll = _v(c, f'leg_lower_{side}') + V(sgn * 0.02, 0.0, 0.0)
        ft = _v(c, f'foot_{side}')
        _limb_seg(part, lu, ll, 0.14, 0.13, 6, 'secondary', pk.rigid(**{f'leg_upper_{side}': 0.8, f'leg_lower_{side}': 0.2}), ao=-0.04)
        _limb_seg(part, ll, ft + V(0, 0.04, 0), 0.13, 0.14, 6, 'primary', pk.rigid(**{f'leg_lower_{side}': 0.8, f'foot_{side}': 0.2}), ao=0.0)
        with part.skinned(pk.rigid(**{f'foot_{side}': 1.0})):
            part.box(V(ft.x, 0.075, ft.z + 0.06), (0.24, 0.15, 0.34), 'secondary', bevel=0.025, ao=-0.04)

    # Dorsal slime bubbles for rich 7-region silhouette
    with part.skinned(pk.rigid(chest=1.0)):
        part.box(chest + V(0.0, 0.12, -0.34), (0.20, 0.20, 0.18), 'hair', bevel=0.03, ao=0.10)

    return part.to_mesh(solver=solver)


# ==========================================================================
# 2. TENTACLE MOTHERSHIP PILOT (`body_alien_tentacle_pilot` on `arachnid` rig)
# ==========================================================================

def build_alien_tentacle_pilot_mesh(solver):
    """Big rigged Tentacle Mothership Pilot with bulbous brain dome, visor & 8 tentacles (`arachnid` rig, <= 1,100 tris)."""
    part = pk.Part('body_alien_tentacle_pilot')
    c = ARACHNID_CONTRACT

    body_p = _v(c, 'body')
    head_p = _v(c, 'head')
    abd_p = _v(c, 'abdomen')

    # Command harness collar & central alien torso
    with part.skinned(pk.rigid(body=1.0)):
        part.lathe([(0.24, body_p.y - 0.12), (0.30, body_p.y + 0.04), (0.26, body_p.y + 0.24),
                    (0.34, body_p.y + 0.34)], 8, 'metal', center=(0.0, 0.0, body_p.z),
                   cap_start=True, cap_end=True, band_regions=['secondary', 'metal', 'accent'], ao=0.06)
        # Tall bulbous ribbed alien brain-case pilot dome rising above command collar
        part.lathe([(0.26, body_p.y + 0.32), (0.34, body_p.y + 0.56), (0.32, body_p.y + 0.80),
                    (0.20, body_p.y + 0.96)], 8, 'skin', center=(0.0, 0.0, body_p.z + 0.04),
                   cap_start=True, cap_end=True, band_regions=['skin', 'primary', 'skin'], ao=0.10)
        # Glowing pilot command visor across front of brain dome
        part.plate(V(0.0, body_p.y + 0.54, body_p.z + 0.36), Z, Y, 0.34, 0.16, 0.04, 'eye', shrink=0.72, ao=0.26)
        for sx in (-0.18, 0.18):
            part.box(V(sx, body_p.y + 0.44, body_p.z + 0.26), (0.09, 0.14, 0.12), 'accent', bevel=0.015, ao=0.14)

    # Front alien mandible/rebreather pod on `head`
    with part.skinned(pk.rigid(head=1.0)):
        part.box(head_p + V(0, 0.02, 0.06), (0.24, 0.18, 0.20), 'metal', bevel=0.02, ao=0.06)
        part.plate(head_p + V(0, 0.02, 0.16), Z, Y, 0.14, 0.08, 0.02, 'eye', ao=0.22)

    # Pulsing rear alien power-sac & mothership umbilical pack on `abdomen`
    with part.skinned(pk.rigid(abdomen=1.0)):
        part.lathe([(0.16, -0.26), (0.28, -0.06), (0.26, 0.16), (0.14, 0.28)], 8, 'primary',
                   center=(0.0, abd_p.y + 0.12, abd_p.z - 0.18), cap_start=True, cap_end=True,
                   band_regions=['secondary', 'primary', 'hair'], ao=0.04)
        part.box(V(0.0, abd_p.y + 0.28, abd_p.z - 0.20), (0.16, 0.16, 0.26), 'eye', bevel=0.02, ao=0.20)

    # 8 articulated writhing alien tentacles (explicit left/right bone names!)
    for leg_i in (1, 2, 3, 4):
        for side, sgn in (('l', 1.0), ('r', -1.0)):
            b_coxa = f'leg_{leg_i}_{side}_coxa'
            b_femur = f'leg_{leg_i}_{side}_femur'
            b_tibia = f'leg_{leg_i}_{side}_tibia'
            p_coxa = _v(c, b_coxa)
            p_femur = _v(c, b_femur)
            p_tibia = _v(c, b_tibia)
            # Grounded tentacle tip reaching y = 0.0 slightly outward from tibia knee
            out_dir = V(p_tibia.x - body_p.x, 0.0, p_tibia.z - body_p.z)
            if out_dir.length > 1e-4:
                out_dir.normalize()
            else:
                out_dir = V(sgn, 0.0, 0.0)
            p_tip = V(p_tibia.x + out_dir.x * 0.24, 0.02, p_tibia.z + out_dir.z * 0.24)
            _limb_seg(part, p_coxa, p_femur, 0.068, 0.060, 5, 'primary',
                      pk.rigid(**{b_coxa: 0.75, b_femur: 0.25}), ao=0.02)
            _limb_seg(part, p_femur, p_tibia, 0.060, 0.048, 5, 'skin',
                      pk.rigid(**{b_femur: 0.75, b_tibia: 0.25}), ao=0.06)
            _limb_seg(part, p_tibia, p_tip, 0.048, 0.026, 5, 'accent',
                      pk.rigid(**{b_tibia: 1.0}), ao=0.10)

    return part.to_mesh(solver=solver)


# ==========================================================================
# 3. ALIEN SWARMER MINION (`body_alien_swarmer` on `quadruped` rig)
# ==========================================================================

def build_alien_swarmer_mesh(solver):
    """Compact agile 4-legged alien swarmer minion with cyclops eye & dorsal pods (`quadruped` rig)."""
    part = pk.Part('body_alien_swarmer')
    c = QUADRUPED_CONTRACT

    pelvis = _v(c, 'pelvis')
    s1 = _v(c, 'spine_01')
    s2 = _v(c, 'spine_02')
    chest = _v(c, 'chest')
    neck = _v(c, 'neck')
    head = _v(c, 'head')
    jaw = _v(c, 'jaw')
    t1, t2, t3 = _v(c, 'tail_01'), _v(c, 'tail_02'), _v(c, 'tail_03')

    # Chunky bulbous alien hound torso
    body_rings = [
        pk.ring(pelvis + V(0, 0.0, -0.10), X, Y, 0.16, 0.16, 6),
        pk.ring(pelvis, X, Y, 0.20, 0.20, 6),
        pk.ring(s1, X, Y, 0.22, 0.22, 6),
        pk.ring(s2, X, Y, 0.23, 0.22, 6),
        pk.ring(chest, X, Y, 0.22, 0.22, 6),
        pk.ring(neck, X, Y, 0.16, 0.16, 6),
    ]
    part.loft(body_rings, 'primary', cap_start=True, cap_end=True,
              ring_skins=[pk.rigid(pelvis=1.0), pk.rigid(pelvis=0.8, spine_01=0.2),
                          pk.rigid(spine_01=1.0), pk.rigid(spine_02=1.0),
                          pk.rigid(chest=1.0), pk.rigid(neck=1.0)],
              band_regions=['secondary', 'primary', 'primary', 'metal', 'skin'], ao=0.04)

    # Dorsal glowing spore pods
    with part.skinned(pk.rigid(spine_02=1.0)):
        for dz in (-0.10, 0.10):
            part.box(s2 + V(0, 0.22, dz), (0.12, 0.12, 0.12), 'accent', bevel=0.02, ao=0.14)

    # Bulbous alien cyclops head + lower jaw + twin antennae
    with part.skinned(pk.rigid(head=1.0)):
        part.box(head + V(0, 0.04, 0.06), (0.28, 0.24, 0.28), 'skin', bevel=0.04, ao=0.08)
        part.plate(head + V(0, 0.06, 0.20), Z, Y, 0.15, 0.12, 0.025, 'eye', shrink=0.70, ao=0.26)
        for sx in (-0.10, 0.10):
            _cone(part, head + V(sx, 0.14, 0.02), head + V(sx * 1.4, 0.30, -0.06), 0.026, 'hair',
                  pk.rigid(head=1.0), ao=0.12)
    with part.skinned(pk.rigid(jaw=1.0)):
        part.box(jaw + V(0, -0.02, 0.06), (0.20, 0.09, 0.18), 'secondary', bevel=0.015, ao=-0.04)

    # Whip-like glowing alien tail
    tail_rings = [
        pk.ring(t1, X, Y, 0.10, 0.10, 5),
        pk.ring(t2, X, Y, 0.075, 0.075, 5),
        pk.ring(t3, X, Y, 0.050, 0.050, 5),
    ]
    part.loft(tail_rings, 'secondary', cap_start=True, tip_end=t3 + V(0, 0.08, -0.22),
              ring_skins=[pk.rigid(tail_01=1.0), pk.rigid(tail_02=1.0), pk.rigid(tail_03=1.0)],
              band_regions=['secondary', 'accent'], ao=0.04)

    # Four chunky alien legs grounded on y = 0.0
    for tag in ('fl', 'fr', 'bl', 'br'):
        u = _v(c, f'leg_{tag}_upper')
        lo = _v(c, f'leg_{tag}_lower')
        pw = _v(c, f'leg_{tag}_paw')
        _limb_seg(part, u, lo, 0.085, 0.068, 5, 'primary',
                  pk.rigid(**{f'leg_{tag}_upper': 0.8, f'leg_{tag}_lower': 0.2}), ao=0.02)
        _limb_seg(part, lo, pw + V(0, 0.02, 0), 0.068, 0.058, 5, 'metal',
                  pk.rigid(**{f'leg_{tag}_lower': 0.8, f'leg_{tag}_paw': 0.2}), ao=0.04)
        with part.skinned(pk.rigid(**{f'leg_{tag}_paw': 1.0})):
            part.box(V(pw.x, 0.04, pw.z + 0.02), (0.12, 0.08, 0.15), 'secondary', bevel=0.015, ao=-0.02)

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
