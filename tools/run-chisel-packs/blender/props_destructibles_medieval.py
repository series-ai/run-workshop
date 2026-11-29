"""14 BattleBit 80.lv-style bone-per-fragment destructible medieval structures.

Every module uses 14..19 rigid-weighted fragment bones (`frag_00`..`frag_18` under `root`)
in ONE single-draw-call SkinnedMesh GLB + sibling `.fragments.json` with exact AABBs,
authored or vertex-centroid pivots, material types (`stone | wood | timber | foliage`),
HP, physically-contacting structural support DAG edges (enforced at <= 0.08 m gap),
and atomic per-leaf / per-breach navmesh region IDs.

Proportions match existing RUN Chisel medieval castle & village modules:
  - 2.0 m / 4.0 m footprint grid
  - 2.40 m curtain walk deck & village wall plate
  - 1.02..1.12 m clear doorway width, ~2.06 m doorway clearance
"""

from __future__ import annotations

import math
from mathutils import Matrix

from destructible_kit import DestructibleBuilder
import polykit as pk
from polykit import V, X, Y, Z


def _block(p, x, z, y0, y1, w, d, region, **opts):
    p.box(V(x, (y0 + y1) * 0.5, z), (w, y1 - y0, d), region, **opts)


def _staggered_ashlar(p, x, y0, y1, z_face, sign_z, w, seed_idx, region_a='skin', region_b='primary'):
    """Two-course staggered running-bond ashlar stone relief keeping module ends crisp."""
    h = (y1 - y0) * 0.44
    y_lo = y0 + (y1 - y0) * 0.26
    y_hi = y0 + (y1 - y0) * 0.74
    if seed_idx % 2 == 0:
        # Lower course: wide left + narrow right; upper course: narrow left + wide right
        p.plate(V(x - w * 0.16, y_lo, z_face), Z * sign_z, Y, w * 0.56, h, 0.022, region_a, shrink=0.90, ao=0.04)
        p.plate(V(x + w * 0.29, y_lo, z_face), Z * sign_z, Y, w * 0.30, h, 0.020, region_b, shrink=0.90, ao=-0.02)
        p.plate(V(x - w * 0.29, y_hi, z_face), Z * sign_z, Y, w * 0.30, h, 0.020, region_b, shrink=0.90, ao=0.01)
        p.plate(V(x + w * 0.16, y_hi, z_face), Z * sign_z, Y, w * 0.56, h, 0.024, region_a, shrink=0.90, ao=0.05)
    else:
        p.plate(V(x - w * 0.28, y_lo, z_face), Z * sign_z, Y, w * 0.32, h, 0.020, region_b, shrink=0.90, ao=-0.01)
        p.plate(V(x + w * 0.15, y_lo, z_face), Z * sign_z, Y, w * 0.56, h, 0.022, region_a, shrink=0.90, ao=0.04)
        p.plate(V(x - w * 0.15, y_hi, z_face), Z * sign_z, Y, w * 0.56, h, 0.024, region_a, shrink=0.90, ao=0.05)
        p.plate(V(x + w * 0.28, y_hi, z_face), Z * sign_z, Y, w * 0.32, h, 0.020, region_b, shrink=0.90, ao=0.01)


# ==========================================================================
# 1. CASTLE FORTIFICATION DESTRUCTIBLES (5 modules)
# ==========================================================================

def dest_castle_curtain_wall(db: DestructibleBuilder):
    """4.0 m x 3.28 m staggered-ashlar curtain wall with ground-breachable plinths & merlons (16 fragments)."""
    p = db.part
    xs = (-1.50, -0.50, 0.50, 1.50)

    # Row 0: 4 ground-anchored battered stone plinth blocks (y = 0.0..0.84)
    # Center columns carry breach_low IDs so removing base + mid creates a true walkable breach.
    base_ids = []
    for i, x in enumerate(xs):
        with db.fragment('stone', 260.0, supported_by=(), navmesh_region=f'curtain_breach_low_{i}') as bid:
            _block(p, x, 0.0, 0.0, 0.40, 0.98, 0.94, 'primary', bevel=0.02, taper=0.94, ao=-0.08)
            _block(p, x, 0.0, 0.40, 0.84, 0.98, 0.82, 'skin', bevel=0.015, ao=-0.03)
            _staggered_ashlar(p, x, 0.42, 0.82, 0.41, 1, 0.90, i)
            base_ids.append(bid)

    # Row 1: 4 mid-height staggered ashlar wall segments (y = 0.84..1.72)
    mid_ids = []
    for i, x in enumerate(xs):
        with db.fragment('stone', 210.0, supported_by=[base_ids[i]], navmesh_region=f'curtain_breach_mid_{i}') as bid:
            _block(p, x, 0.0, 0.84, 1.72, 0.98, 0.78, 'skin', bevel=0.015, ao=0.0)
            for sz in (-1, 1):
                _staggered_ashlar(p, x, 0.88, 1.68, sz * 0.39, sz, 0.90, i + (0 if sz > 0 else 1))
            mid_ids.append(bid)

    # Row 2: 4 upper wall + projecting corbel cornice & parapet breastwork (y = 1.72..2.74)
    upper_ids = []
    for i, x in enumerate(xs):
        with db.fragment('stone', 175.0, supported_by=[mid_ids[i]]) as bid:
            _block(p, x, 0.0, 1.72, 2.26, 0.98, 0.78, 'skin', bevel=0.015, ao=0.02)
            _block(p, x, 0.03, 2.26, 2.40, 1.00, 0.92, 'primary', bevel=0.018, ao=0.06)
            _block(p, x, 0.24, 2.40, 2.74, 0.98, 0.38, 'skin', bevel=0.012, ao=0.03)
            for dx in (-0.28, 0.28):
                _block(p, x + dx, 0.45, 2.08, 2.26, 0.16, 0.15, 'primary', bevel=0.01, ao=-0.04)
            upper_ids.append(bid)

    # Row 3: 4 crenellated merlons with sloped chamfered coping caps (y = 2.74..3.28)
    for i, x in enumerate(xs):
        with db.fragment('stone', 115.0, supported_by=[upper_ids[i]]):
            # Split merlon around a genuine recessed central arrow slit
            _block(p, x - 0.18, 0.24, 2.74, 3.18, 0.26, 0.36, 'skin', bevel=0.012, ao=0.04)
            _block(p, x + 0.18, 0.24, 2.74, 3.18, 0.26, 0.36, 'skin', bevel=0.012, ao=0.04)
            _block(p, x, 0.14, 2.74, 3.18, 0.12, 0.14, 'primary', ao=-0.08)
            _block(p, x, 0.24, 3.18, 3.28, 0.68, 0.42, 'primary', bevel=0.018, taper=0.84, ao=0.10)


def dest_castle_wall_doorway(db: DestructibleBuilder):
    """4.0 m x 3.28 m fortified stone gate doorway with recessed surround & hinged oak leaves (16 fragments)."""
    p = db.part

    # 2 ground-anchored outer pier bases & 2 recessed inner stone jamb bases (y = 0..0.98)
    with db.fragment('stone', 300.0, supported_by=()) as outer_l:
        _block(p, -1.56, 0.0, 0.0, 0.42, 0.88, 0.94, 'primary', bevel=0.02, taper=0.94, ao=-0.08)
        _block(p, -1.56, 0.0, 0.42, 0.98, 0.88, 0.84, 'skin', bevel=0.015, ao=-0.02)
    with db.fragment('stone', 260.0, supported_by=()) as jamb_l:
        _block(p, -0.84, 0.0, 0.0, 0.98, 0.56, 0.86, 'primary', bevel=0.018, ao=-0.04)
        # Stepped recessed stone door surround reveal
        _block(p, -0.60, 0.0, 0.0, 0.98, 0.10, 0.60, 'skin', bevel=0.01, ao=-0.06)
    with db.fragment('stone', 260.0, supported_by=()) as jamb_r:
        _block(p, 0.84, 0.0, 0.0, 0.98, 0.56, 0.86, 'primary', bevel=0.018, ao=-0.04)
        _block(p, 0.60, 0.0, 0.0, 0.98, 0.10, 0.60, 'skin', bevel=0.01, ao=-0.06)
    with db.fragment('stone', 300.0, supported_by=()) as outer_r:
        _block(p, 1.56, 0.0, 0.0, 0.42, 0.88, 0.94, 'primary', bevel=0.02, taper=0.94, ao=-0.08)
        _block(p, 1.56, 0.0, 0.42, 0.98, 0.88, 0.84, 'skin', bevel=0.015, ao=-0.02)

    # 4 mid-height piers (y = 0.98..2.06) leaving 1.10 m clear doorway opening
    with db.fragment('stone', 220.0, supported_by=[outer_l]) as mid_ol:
        _block(p, -1.56, 0.0, 0.98, 2.06, 0.88, 0.80, 'skin', bevel=0.015)
        _staggered_ashlar(p, -1.56, 1.04, 2.00, 0.40, 1, 0.78, 0)
    with db.fragment('stone', 220.0, supported_by=[jamb_l]) as mid_jl:
        _block(p, -0.84, 0.0, 0.98, 2.06, 0.56, 0.84, 'primary', bevel=0.015, ao=0.02)
        _block(p, -0.60, 0.0, 0.98, 2.06, 0.10, 0.58, 'skin', bevel=0.01, ao=-0.05)
    with db.fragment('stone', 220.0, supported_by=[jamb_r]) as mid_jr:
        _block(p, 0.84, 0.0, 0.98, 2.06, 0.56, 0.84, 'primary', bevel=0.015, ao=0.02)
        _block(p, 0.60, 0.0, 0.98, 2.06, 0.10, 0.58, 'skin', bevel=0.01, ao=-0.05)
    with db.fragment('stone', 220.0, supported_by=[outer_r]) as mid_or:
        _block(p, 1.56, 0.0, 0.98, 2.06, 0.88, 0.80, 'skin', bevel=0.015)
        _staggered_ashlar(p, 1.56, 1.04, 2.00, 0.40, 1, 0.78, 1)

    # 2 breakable heavy iron-strapped oak gate doors — distinct navmesh IDs + outer-jamb hinge pivots
    with db.fragment('wood', 110.0, supported_by=[jamb_l, mid_jl],
                     navmesh_region='doorway_leaf_left', pivot=(-0.54, 1.02, 0.02)) as _door_l:
        _block(p, -0.28, 0.02, 0.02, 2.02, 0.54, 0.11, 'secondary', bevel=0.01, ao=-0.04)
        # Outer hinge knuckles + tapered iron strap hinges
        for hy in (0.40, 1.06, 1.66):
            _block(p, -0.52, 0.02, hy - 0.02, hy + 0.10, 0.07, 0.15, 'metal', ao=0.08)
            _block(p, -0.32, 0.02, hy, hy + 0.07, 0.42, 0.14, 'metal', ao=0.04)
        # Iron pull ring near center stile
        _block(p, -0.09, 0.09, 0.96, 1.12, 0.05, 0.04, 'metal', ao=0.08)
    with db.fragment('wood', 110.0, supported_by=[jamb_r, mid_jr],
                     navmesh_region='doorway_leaf_right', pivot=(0.54, 1.02, 0.02)) as _door_r:
        _block(p, 0.28, 0.02, 0.02, 2.02, 0.54, 0.11, 'secondary', bevel=0.01, ao=-0.02)
        for hy in (0.40, 1.06, 1.66):
            _block(p, 0.52, 0.02, hy - 0.02, hy + 0.10, 0.07, 0.15, 'metal', ao=0.08)
            _block(p, 0.32, 0.02, hy, hy + 0.07, 0.42, 0.14, 'metal', ao=0.04)
        _block(p, 0.09, 0.09, 0.96, 1.12, 0.05, 0.04, 'metal', ao=0.08)

    # 3 arch lintel & upper cornice sections (y = 2.06..2.74)
    with db.fragment('stone', 190.0, supported_by=[mid_ol, mid_jl]) as up_l:
        _block(p, -1.32, 0.0, 2.06, 2.38, 1.36, 0.86, 'skin', bevel=0.015)
        _block(p, -1.32, 0.24, 2.38, 2.74, 1.36, 0.38, 'skin', bevel=0.012)
    with db.fragment('stone', 210.0, supported_by=[mid_jl, mid_jr]) as up_c:
        _block(p, 0.0, 0.0, 2.06, 2.40, 1.28, 0.90, 'primary', bevel=0.018, ao=0.05)
        # Raised keystone + flanking voussoir stones + iron portcullis teeth
        _block(p, 0.0, 0.46, 2.04, 2.38, 0.26, 0.09, 'skin', bevel=0.012, ao=0.09)
        for vx in (-0.34, 0.34):
            _block(p, vx, 0.44, 2.05, 2.30, 0.28, 0.06, 'skin', bevel=0.01, ao=0.04)
        for tx in (-0.36, -0.12, 0.12, 0.36):
            p.prism((tx, 2.06, 0.14), (tx, 1.90, 0.14), 0.025, 0.005, 4, 'metal', up=Z)
        _block(p, 0.0, 0.24, 2.40, 2.74, 1.28, 0.38, 'skin', bevel=0.012)
    with db.fragment('stone', 190.0, supported_by=[mid_jr, mid_or]) as up_r:
        _block(p, 1.32, 0.0, 2.06, 2.38, 1.36, 0.86, 'skin', bevel=0.015)
        _block(p, 1.32, 0.24, 2.38, 2.74, 1.36, 0.38, 'skin', bevel=0.012)

    # 3 crenellated merlons with sloped coping (y = 2.74..3.28)
    for x, sup in ((-1.36, up_l), (0.0, up_c), (1.36, up_r)):
        with db.fragment('stone', 120.0, supported_by=[sup]):
            _block(p, x, 0.24, 2.74, 3.18, 0.72, 0.36, 'skin', bevel=0.015, ao=0.04)
            _block(p, x, 0.24, 3.18, 3.28, 0.78, 0.42, 'primary', bevel=0.016, taper=0.84, ao=0.10)


def dest_castle_wall_window(db: DestructibleBuilder):
    """4.0 m x 3.28 m crenellated castle wall with deeply recessed window, drip sill & shutters (16 fragments)."""
    p = db.part

    # 4 ground-anchored base plinth sections (y = 0..1.02)
    with db.fragment('stone', 280.0, supported_by=()) as b0:
        _block(p, -1.48, 0.0, 0.0, 0.44, 1.04, 0.92, 'primary', bevel=0.02, taper=0.94, ao=-0.08)
        _block(p, -1.48, 0.0, 0.44, 0.98, 1.04, 0.82, 'skin', bevel=0.015)
    with db.fragment('stone', 240.0, supported_by=()) as b1:
        _block(p, -0.48, 0.0, 0.0, 0.92, 0.96, 0.84, 'skin', bevel=0.015, ao=-0.04)
        # Deep projecting drip-edge stone window sill
        _block(p, -0.48, 0.07, 0.90, 1.04, 0.98, 1.02, 'primary', bevel=0.016, ao=0.07)
        _block(p, -0.48, 0.49, 0.82, 0.90, 0.90, 0.14, 'primary', ao=-0.06)
    with db.fragment('stone', 240.0, supported_by=()) as b2:
        _block(p, 0.48, 0.0, 0.0, 0.92, 0.96, 0.84, 'skin', bevel=0.015, ao=-0.04)
        _block(p, 0.48, 0.07, 0.90, 1.04, 0.98, 1.02, 'primary', bevel=0.016, ao=0.07)
        _block(p, 0.48, 0.49, 0.82, 0.90, 0.90, 0.14, 'primary', ao=-0.06)
    with db.fragment('stone', 280.0, supported_by=()) as b3:
        _block(p, 1.48, 0.0, 0.0, 0.44, 1.04, 0.92, 'primary', bevel=0.02, taper=0.94, ao=-0.08)
        _block(p, 1.48, 0.0, 0.44, 0.98, 1.04, 0.82, 'skin', bevel=0.015)

    # 2 flanking mid piers + 2 recessed inner window jamb piers
    with db.fragment('stone', 220.0, supported_by=[b0]) as m_l:
        _block(p, -1.48, 0.0, 0.98, 1.98, 1.04, 0.80, 'skin', bevel=0.015)
        _staggered_ashlar(p, -1.48, 1.04, 1.94, 0.40, 1, 0.92, 0)
    with db.fragment('stone', 200.0, supported_by=[b1]) as j_l:
        _block(p, -0.74, 0.0, 1.02, 1.98, 0.44, 0.82, 'primary', bevel=0.015, ao=0.02)
        _block(p, -0.54, -0.02, 1.02, 1.98, 0.09, 0.56, 'skin', bevel=0.01, ao=-0.06)
    with db.fragment('stone', 200.0, supported_by=[b2]) as j_r:
        _block(p, 0.74, 0.0, 1.02, 1.98, 0.44, 0.82, 'primary', bevel=0.015, ao=0.02)
        _block(p, 0.54, -0.02, 1.02, 1.98, 0.09, 0.56, 'skin', bevel=0.01, ao=-0.06)
    with db.fragment('stone', 220.0, supported_by=[b3]) as m_r:
        _block(p, 1.48, 0.0, 0.98, 1.98, 1.04, 0.80, 'skin', bevel=0.015)
        _staggered_ashlar(p, 1.48, 1.04, 1.94, 0.40, 1, 0.92, 1)

    # 2 breakable recessed window shutters + iron grille — distinct navmesh IDs + hinge pivots
    with db.fragment('wood', 70.0, supported_by=[b1, j_l],
                     navmesh_region='castle_window_left', pivot=(-0.50, 1.50, 0.06)) as _win_l:
        _block(p, -0.25, 0.04, 1.04, 1.94, 0.48, 0.08, 'secondary', bevel=0.008)
        _block(p, -0.25, -0.04, 1.04, 1.94, 0.04, 0.14, 'metal')
        for hy in (1.24, 1.72):
            _block(p, -0.32, 0.08, hy, hy + 0.055, 0.36, 0.03, 'metal', ao=0.06)
    with db.fragment('wood', 70.0, supported_by=[b2, j_r],
                     navmesh_region='castle_window_right', pivot=(0.50, 1.50, 0.06)) as _win_r:
        _block(p, 0.25, 0.04, 1.04, 1.94, 0.48, 0.08, 'secondary', bevel=0.008)
        _block(p, 0.25, -0.04, 1.04, 1.94, 0.04, 0.14, 'metal')
        for hy in (1.24, 1.72):
            _block(p, 0.32, 0.08, hy, hy + 0.055, 0.36, 0.03, 'metal', ao=0.06)

    # 3 upper lintel & parapet breastwork blocks (y = 1.98..2.74)
    with db.fragment('stone', 190.0, supported_by=[m_l, j_l]) as u_l:
        _block(p, -1.34, 0.0, 1.98, 2.38, 1.32, 0.84, 'skin', bevel=0.015)
        _block(p, -1.34, 0.24, 2.38, 2.74, 1.32, 0.38, 'skin', bevel=0.012)
    with db.fragment('stone', 190.0, supported_by=[j_l, j_r]) as u_c:
        _block(p, 0.0, 0.0, 1.98, 2.38, 1.34, 0.88, 'primary', bevel=0.018, ao=0.05)
        # Hood molding over recessed window
        _block(p, 0.0, 0.44, 1.96, 2.10, 1.18, 0.12, 'skin', bevel=0.012, ao=0.08)
        _block(p, 0.0, 0.24, 2.38, 2.74, 1.34, 0.38, 'skin', bevel=0.012)
    with db.fragment('stone', 190.0, supported_by=[j_r, m_r]) as u_r:
        _block(p, 1.34, 0.0, 1.98, 2.38, 1.32, 0.84, 'skin', bevel=0.015)
        _block(p, 1.34, 0.24, 2.38, 2.74, 1.32, 0.38, 'skin', bevel=0.012)

    # 3 top merlons with sloped coping
    for x, sup in ((-1.36, u_l), (0.0, u_c), (1.36, u_r)):
        with db.fragment('stone', 120.0, supported_by=[sup]):
            _block(p, x, 0.24, 2.74, 3.18, 0.70, 0.36, 'skin', bevel=0.015, ao=0.04)
            _block(p, x, 0.24, 3.18, 3.28, 0.76, 0.42, 'primary', bevel=0.016, taper=0.84, ao=0.10)


def dest_stone_staircase(db: DestructibleBuilder):
    """2.0 m x 2.40 m x 4.0 m BattleBit signature breachable stone rampart staircase (16 fragments).

    Every under-stair pier is shaped strictly BELOW its flight's stepped walking surface so
    destroying any flight opens a real vertical breach. Lowered cheek walls expose the tread rhythm.
    """
    p = db.part

    # 4 ground-anchored under-stair masonry foundation piers along Z (-1.5, -0.5, 0.5, 1.5).
    # Each pier stays strictly BELOW the treads it supports (leaving clean passage cut when tread breaks).
    # 1 ground plinth under flight 0 + twin flanking side masonry piers under flights 1..3
    # (leaving a full 1.24 m wide ground-to-sky center opening X in [-0.62, +0.62] when any flight is destroyed!)
    pier_l_ids = []
    pier_r_ids = []
    for i in range(4):
        pz = -1.50 + i * 1.00
        if i == 0:
            # Stepped plinth strictly beneath treads 0 (top 0.20), 1 (top 0.40), 2 (top 0.60)
            with db.fragment('stone', 240.0, supported_by=(), pivot=(0.0, 0.14, pz)) as pid:
                _block(p, 0.0, -1.83, 0.0, 0.09, 1.96, 0.34, 'primary', bevel=0.01, ao=-0.08)
                _block(p, 0.0, -1.50, 0.0, 0.22, 1.96, 0.34, 'primary', bevel=0.01, ao=-0.07)
                _block(p, 0.0, -1.17, 0.0, 0.38, 1.96, 0.34, 'primary', bevel=0.012, ao=-0.06)
                pier_l_ids.append(pid)
                pier_r_ids.append(pid)
        else:
            # Twin flanking masonry piers at X = +/-0.81 (width 0.38 -> inner clear span X in [-0.62, +0.62] open to y=0!)
            # Stepped strictly below all 3 treads (zero protrusion through treads; each pivot solidly inside its pier!)
            t0_top = (i * 3 + 1) * 0.20
            t1_top = (i * 3 + 2) * 0.20
            t2_top = (i * 3 + 3) * 0.20
            s0_y = t0_top - 0.14
            s1_y = t1_top - 0.14
            s2_y = t2_top - 0.14
            for sx, bucket in ((-0.81, pier_l_ids), (0.81, pier_r_ids)):
                with db.fragment('stone', 240.0, supported_by=(), pivot=(sx, s1_y * 0.5, pz)) as pid:
                    _block(p, sx, pz - 0.33, 0.0, s0_y, 0.38, 0.34, 'primary', bevel=0.012, ao=-0.06)
                    _block(p, sx, pz,        0.0, s1_y, 0.38, 0.34, 'primary', bevel=0.012, ao=-0.06)
                    _block(p, sx, pz + 0.33, 0.0, s2_y, 0.38, 0.34, 'primary', bevel=0.012, ao=-0.06)
                    bucket.append(pid)

    # 4 climbable stepped stair flights (3 distinct treads per fragment, rising 0.60 m each to 2.40 m deck)
    # Each upper flight carries its own spanning stone soffit between the flanking piers so destroying
    # `stair_flight_i` breaches the entire 1.24 m walking span straight down to ground (y = 0.00 m)!
    flight_ids = []
    for f_idx in range(4):
        if f_idx == 0:
            sups = [pier_l_ids[0]]
        else:
            sups = [pier_l_ids[f_idx], pier_r_ids[f_idx], flight_ids[f_idx - 1]]
        with db.fragment('stone', 175.0, supported_by=sups, navmesh_region=f'stair_flight_{f_idx}') as fid:
            for s in range(3):
                step_i = f_idx * 3 + s
                top_y = (step_i + 1) * 0.20
                bot_y = max(0.08 if step_i == 0 else 0.0, top_y - 0.20)
                sz = -2.0 + (step_i + 0.5) / 3.0
                # 1.64 m wide slab bears 0.20 m onto both left & right side piers (X = [-0.82, +0.82])
                _block(p, 0.0, sz, bot_y, top_y, 1.64, 0.34, 'skin', bevel=0.01, ao=0.03 * (s % 2))
                # Overhanging dressed bullnose tread lip so step rhythm pops visually
                _block(p, 0.0, sz - 0.145, top_y - 0.045, top_y + 0.008, 1.60, 0.07, 'primary', bevel=0.008, ao=0.07)
            if f_idx > 0:
                # Removable under-flight keystone vault beam tied to the flight (falls with the treads!)
                pz = -1.50 + f_idx * 1.00
                mid_top = (f_idx * 3 + 2) * 0.20
                _block(p, 0.0, pz, mid_top - 0.30, mid_top - 0.18, 1.26, 0.62, 'primary', bevel=0.012, ao=-0.06)
            flight_ids.append(fid)

    # 4 left + 4 right lowered stepped cheek stringer walls (exposing tread profile in 3/4 view!)
    for side_sign in (-1, 1):
        cx = side_sign * 0.89
        pier_bucket = pier_l_ids if side_sign < 0 else pier_r_ids
        for f_idx in range(4):
            y_base = max(0.08, f_idx * 0.60 + 0.08)
            y_top = (f_idx + 1) * 0.60 + 0.22
            cz = -1.50 + f_idx * 1.00
            with db.fragment('stone', 120.0, supported_by=[pier_bucket[f_idx], flight_ids[f_idx]]):
                _block(p, cx, cz, y_base, y_top, 0.22, 0.96, 'skin', bevel=0.012, ao=0.02)
                _block(p, cx, cz, y_top, y_top + 0.07, 0.26, 0.98, 'primary', bevel=0.012, taper=0.86, ao=0.08)


def dest_castle_tower_section(db: DestructibleBuilder):
    """3.2 m x 3.2 m x 4.2 m fortified corner turret wall with carved recessed arrow slits (18 fragments)."""
    p = db.part
    r_out = 1.52
    r_in = 1.06
    r_mid = (r_out + r_in) * 0.5
    thick = r_out - r_in

    angles_base = [math.radians(-45 + k * 67.5) for k in range(4)]
    base_ids = []
    for k, ang in enumerate(angles_base):
        with db.fragment('stone', 320.0, supported_by=()) as bid:
            with p.placed(Matrix.Rotation(ang, 4, 'Y')):
                _block(p, 0.0, r_mid + 0.05, 0.0, 0.80, 1.56, thick + 0.14, 'primary', bevel=0.02, taper=0.94, ao=-0.08)
                _block(p, 0.0, r_mid, 0.80, 1.30, 1.48, thick, 'skin', bevel=0.015, ao=-0.02)
                _staggered_ashlar(p, 0.0, 0.84, 1.26, r_out, 1, 1.32, k)
            base_ids.append(bid)

    # 6 mid-tower chamber wall segments with GENUINELY RECESSED arrow slits (y = 1.30..2.95)
    mid_angles = [math.radians(-60 + k * 48.0) for k in range(6)]
    mid_ids = []
    for k, ang in enumerate(mid_angles):
        sup_b = base_ids[min(3, k * 4 // 6)]
        with db.fragment('stone', 240.0, supported_by=[sup_b]) as mid:
            with p.placed(Matrix.Rotation(ang, 4, 'Y')):
                if k % 2 == 0:
                    # Carve real 0.18 m deep arrow-slit embrasure between left/right jambs + sill + lintel
                    _block(p, 0.0, r_mid, 1.30, 1.72, 1.18, thick, 'skin', bevel=0.015, ao=0.0)
                    _block(p, -0.34, r_mid, 1.72, 2.52, 0.50, thick, 'skin', bevel=0.014, ao=0.02)
                    _block(p, 0.34, r_mid, 1.72, 2.52, 0.50, thick, 'skin', bevel=0.014, ao=0.02)
                    # Recessed dark inner splay wall (0.18 m behind outer face)
                    _block(p, 0.0, r_in + 0.12, 1.72, 2.52, 0.24, 0.18, 'eye', ao=-0.12)
                    # Recessed chamfered slit sill & lintel
                    _block(p, 0.0, r_mid, 2.52, 2.86, 1.18, thick, 'skin', bevel=0.015, ao=0.02)
                else:
                    _block(p, 0.0, r_mid, 1.30, 2.86, 1.18, thick, 'skin', bevel=0.015, ao=0.02)
                    _staggered_ashlar(p, 0.0, 1.48, 2.70, r_out, 1, 1.04, k)
                _block(p, 0.0, r_mid, 2.84, 2.96, 1.24, thick + 0.08, 'primary', bevel=0.012, ao=0.06)
            mid_ids.append(mid)

    # 4 corbelled machicolation parapet segments (y = 2.95..3.64)
    parapet_ids = []
    for k, ang in enumerate(angles_base):
        m0 = mid_ids[min(5, k + k // 2)]
        m1 = mid_ids[min(5, m0 - base_ids[-1] - 1 + 1)] if k < 3 else mid_ids[-1]
        sups = sorted({m0, m1})
        with db.fragment('stone', 180.0, supported_by=sups) as pid:
            with p.placed(Matrix.Rotation(ang, 4, 'Y')):
                _block(p, 0.0, r_mid + 0.06, 2.95, 3.22, 1.54, thick + 0.16, 'primary', bevel=0.016, ao=0.04)
                _block(p, 0.0, r_out - 0.10, 3.22, 3.64, 1.52, 0.34, 'skin', bevel=0.012, ao=0.03)
                for sx in (-0.42, 0.42):
                    _block(p, sx, r_out + 0.06, 2.76, 2.98, 0.18, 0.16, 'primary', bevel=0.01, ao=-0.04)
            parapet_ids.append(pid)

    # 4 crown merlons with sloped coping caps (y = 3.64..4.20)
    for k, ang in enumerate(angles_base):
        with db.fragment('stone', 120.0, supported_by=[parapet_ids[k]]):
            with p.placed(Matrix.Rotation(ang, 4, 'Y')):
                _block(p, 0.0, r_out - 0.10, 3.64, 4.10, 0.82, 0.34, 'skin', bevel=0.015, ao=0.05)
                _block(p, 0.0, r_out - 0.10, 4.10, 4.20, 0.88, 0.40, 'primary', bevel=0.016, taper=0.84, ao=0.10)


# ==========================================================================
# 2. VILLAGE HALF-TIMBERED BUILDING DESTRUCTIBLES (5 modules)
# ==========================================================================

def dest_village_timber_wall(db: DestructibleBuilder):
    """4.0 m x 2.40 m half-timbered wall with recessed plaster & touching wall-plate supports (15 fragments)."""
    p = db.part

    # 3 ground-anchored stone plinth sections (y = 0..0.48)
    plinths = []
    for i, (x, w) in enumerate(((-1.33, 1.32), (0.0, 1.32), (1.33, 1.32))):
        with db.fragment('stone', 220.0, supported_by=(), navmesh_region=f'village_plinth_{i}') as bid:
            _block(p, x, 0.0, 0.0, 0.48, w, 0.36, 'primary', bevel=0.016, ao=-0.06)
            plinths.append(bid)

    # 4 vertical heavy oak timber posts (y = 0.48..2.22)
    post_xs = (-1.88, -0.64, 0.64, 1.88)
    posts = []
    for i, px in enumerate(post_xs):
        sup = plinths[0] if i == 0 else (plinths[2] if i == 3 else plinths[1])
        with db.fragment('timber', 150.0, supported_by=[sup]) as pid:
            _block(p, px, 0.0, 0.48, 2.22, 0.22, 0.34, 'secondary', bevel=0.012, ao=-0.02)
            posts.append(pid)

    # 3 lower recessed plaster infill panels + proud mid rail (y = 0.48..1.34)
    low_panels = []
    for i, (cx, w) in enumerate(((-1.26, 1.04), (0.0, 1.08), (1.26, 1.04))):
        with db.fragment('wood', 85.0, supported_by=[plinths[i], posts[i], posts[i + 1]],
                         navmesh_region=f'village_wall_breach_{i}') as lid:
            # Deeply recessed plaster behind proud timber framing
            _block(p, cx, 0.0, 0.48, 1.26, w, 0.17, 'skin', ao=0.02)
            _block(p, cx, 0.0, 1.24, 1.36, w + 0.06, 0.30, 'secondary', bevel=0.01, ao=-0.01)
            low_panels.append(lid)

    # 3 upper recessed plaster + proud diagonal timber braces (y = 1.36..2.22)
    for i, (cx, w) in enumerate(((-1.26, 1.04), (0.0, 1.08), (1.26, 1.04))):
        with db.fragment('wood', 80.0, supported_by=[low_panels[i], posts[i], posts[i + 1]]):
            _block(p, cx, 0.0, 1.36, 2.22, w, 0.17, 'skin', ao=0.04)
            for sz in (-0.115, 0.115):
                p.prism((cx - w * 0.43, 1.40, sz), (cx + w * 0.43, 2.18, sz), 0.048, 0.048, 4, 'secondary', up=Z)
                if i == 1:
                    p.prism((cx + w * 0.43, 1.40, sz), (cx - w * 0.43, 2.18, sz), 0.048, 0.048, 4, 'secondary', up=Z)

    # 2 top oak wall-plate header beams — supported ONLY by posts directly under each beam's X span!
    with db.fragment('timber', 140.0, supported_by=[posts[0], posts[1]]):
        _block(p, -1.0, 0.0, 2.22, 2.40, 2.00, 0.36, 'secondary', bevel=0.012, ao=0.04)
    with db.fragment('timber', 140.0, supported_by=[posts[2], posts[3]]):
        _block(p, 1.0, 0.0, 2.22, 2.40, 2.00, 0.36, 'secondary', bevel=0.012, ao=0.04)


def dest_village_wall_door(db: DestructibleBuilder):
    """4.0 m x 2.40 m half-timbered doorway with recessed plaster & hinged Dutch door leaves (15 fragments)."""
    p = db.part

    with db.fragment('stone', 220.0, supported_by=()) as pl_l:
        _block(p, -1.26, 0.0, 0.0, 0.46, 1.46, 0.36, 'primary', bevel=0.015, ao=-0.06)
    with db.fragment('stone', 220.0, supported_by=()) as pl_r:
        _block(p, 1.26, 0.0, 0.0, 0.46, 1.46, 0.36, 'primary', bevel=0.015, ao=-0.06)

    with db.fragment('timber', 150.0, supported_by=[pl_l]) as p_ol:
        _block(p, -1.88, 0.0, 0.46, 2.22, 0.22, 0.34, 'secondary', bevel=0.012)
    with db.fragment('timber', 160.0, supported_by=[pl_l]) as p_jl:
        _block(p, -0.60, 0.0, 0.0, 2.22, 0.20, 0.34, 'secondary', bevel=0.012)
    with db.fragment('timber', 160.0, supported_by=[pl_r]) as p_jr:
        _block(p, 0.60, 0.0, 0.0, 2.22, 0.20, 0.34, 'secondary', bevel=0.012)
    with db.fragment('timber', 150.0, supported_by=[pl_r]) as p_or:
        _block(p, 1.88, 0.0, 0.46, 2.22, 0.22, 0.34, 'secondary', bevel=0.012)

    # Recessed plaster infill behind proud timber framing
    with db.fragment('wood', 85.0, supported_by=[pl_l, p_ol, p_jl]) as lw_l:
        _block(p, -1.24, 0.0, 0.46, 1.26, 1.10, 0.17, 'skin', ao=0.02)
        _block(p, -1.24, 0.0, 1.24, 1.36, 1.14, 0.30, 'secondary', bevel=0.008)
    with db.fragment('wood', 85.0, supported_by=[pl_r, p_jr, p_or]) as lw_r:
        _block(p, 1.24, 0.0, 0.46, 1.26, 1.10, 0.17, 'skin', ao=0.02)
        _block(p, 1.24, 0.0, 1.24, 1.36, 1.14, 0.30, 'secondary', bevel=0.008)
    with db.fragment('wood', 80.0, supported_by=[lw_l, p_ol, p_jl]):
        _block(p, -1.24, 0.0, 1.36, 2.22, 1.10, 0.17, 'skin', ao=0.04)
        for sz in (-0.115, 0.115):
            p.prism((-1.72, 1.40, sz), (-0.76, 2.18, sz), 0.046, 0.046, 4, 'secondary', up=Z)
    with db.fragment('wood', 80.0, supported_by=[lw_r, p_jr, p_or]):
        _block(p, 1.24, 0.0, 1.36, 2.22, 1.10, 0.17, 'skin', ao=0.04)
        for sz in (-0.115, 0.115):
            p.prism((1.72, 1.40, sz), (0.76, 2.18, sz), 0.046, 0.046, 4, 'secondary', up=Z)

    # 2 breakable planked Dutch door leaves — distinct navmesh IDs + clear left-jamb hinge hardware & pivots
    with db.fragment('wood', 75.0, supported_by=[p_jl, p_jr],
                     navmesh_region='village_door_lower', pivot=(-0.50, 0.52, 0.0)) as d_bot:
        _block(p, 0.0, 0.0, 0.02, 1.04, 1.02, 0.09, 'primary', bevel=0.008, ao=-0.02)
        # Left hinge knuckle + strap tapering toward latch side
        _block(p, -0.47, 0.0, 0.28, 0.44, 0.08, 0.14, 'metal', ao=0.08)
        _block(p, -0.14, 0.0, 0.32, 0.40, 0.68, 0.12, 'metal', ao=0.04)
        _block(p, 0.0, 0.02, 0.98, 1.04, 1.02, 0.12, 'secondary', ao=0.02)
    with db.fragment('wood', 75.0, supported_by=[d_bot, p_jl, p_jr],
                     navmesh_region='village_door_upper', pivot=(-0.50, 1.56, 0.0)):
        _block(p, 0.0, 0.0, 1.06, 2.08, 1.02, 0.09, 'primary', bevel=0.008, ao=0.03)
        _block(p, -0.47, 0.0, 1.62, 1.78, 0.08, 0.14, 'metal', ao=0.08)
        _block(p, -0.14, 0.0, 1.66, 1.74, 0.68, 0.12, 'metal', ao=0.04)
        # Latch plate & drop handle on right opening stile
        _block(p, 0.38, 0.06, 1.16, 1.34, 0.08, 0.05, 'metal', ao=0.09)

    with db.fragment('timber', 140.0, supported_by=[p_ol, p_jl]):
        _block(p, -1.26, 0.0, 2.22, 2.40, 1.48, 0.36, 'secondary', bevel=0.012)
    with db.fragment('timber', 150.0, supported_by=[p_jl, p_jr]):
        _block(p, 0.0, 0.0, 2.08, 2.40, 1.24, 0.36, 'secondary', bevel=0.012, ao=0.04)
        # Projecting pentice rain hood with support brackets
        _block(p, 0.0, 0.25, 2.16, 2.26, 1.32, 0.30, 'accent', bevel=0.012, ao=0.06)
        for bx in (-0.54, 0.54):
            _block(p, bx, 0.20, 2.04, 2.16, 0.08, 0.18, 'secondary', ao=-0.04)
    with db.fragment('timber', 140.0, supported_by=[p_jr, p_or]):
        _block(p, 1.26, 0.0, 2.22, 2.40, 1.48, 0.36, 'secondary', bevel=0.012)


def dest_village_wall_window(db: DestructibleBuilder):
    """4.0 m x 2.40 m half-timbered wall with recessed plaster, projecting sill & twin shutters (15 fragments)."""
    p = db.part

    plinths = []
    for x, w in ((-1.33, 1.32), (0.0, 1.32), (1.33, 1.32)):
        with db.fragment('stone', 220.0, supported_by=()) as bid:
            _block(p, x, 0.0, 0.0, 0.46, w, 0.36, 'primary', bevel=0.015, ao=-0.06)
            plinths.append(bid)

    posts = []
    for i, px in enumerate((-1.88, -0.64, 0.64, 1.88)):
        sup = plinths[0] if i == 0 else (plinths[2] if i == 3 else plinths[1])
        with db.fragment('timber', 150.0, supported_by=[sup]) as pid:
            _block(p, px, 0.0, 0.46, 2.22, 0.22, 0.34, 'secondary', bevel=0.012)
            posts.append(pid)

    # Lower panels — center carries a bold projecting timber window sill with corbel brackets
    with db.fragment('wood', 85.0, supported_by=[plinths[0], posts[0], posts[1]]) as lw_l:
        _block(p, -1.26, 0.0, 0.46, 1.32, 1.06, 0.17, 'skin', ao=0.02)
        _block(p, -1.26, 0.0, 1.24, 1.34, 1.10, 0.28, 'secondary')
    with db.fragment('wood', 90.0, supported_by=[plinths[1], posts[1], posts[2]]) as lw_c:
        _block(p, 0.0, 0.0, 0.46, 0.96, 1.08, 0.18, 'skin', ao=0.02)
        _block(p, 0.0, 0.08, 0.96, 1.08, 1.28, 0.46, 'primary', bevel=0.014, ao=0.07)
        for bx in (-0.42, 0.42):
            _block(p, bx, 0.20, 0.80, 0.96, 0.10, 0.18, 'secondary', ao=-0.05)
    with db.fragment('wood', 85.0, supported_by=[plinths[2], posts[2], posts[3]]) as lw_r:
        _block(p, 1.26, 0.0, 0.46, 1.32, 1.06, 0.17, 'skin', ao=0.02)
        _block(p, 1.26, 0.0, 1.24, 1.34, 1.10, 0.28, 'secondary')

    # Upper recessed plaster + proud diagonal braces
    with db.fragment('wood', 80.0, supported_by=[lw_l, posts[0], posts[1]]):
        _block(p, -1.26, 0.0, 1.32, 2.22, 1.06, 0.17, 'skin', ao=0.04)
        for sz in (-0.115, 0.115):
            p.prism((-1.72, 1.36, sz), (-0.80, 2.18, sz), 0.046, 0.046, 4, 'secondary', up=Z)
    with db.fragment('wood', 80.0, supported_by=[lw_r, posts[2], posts[3]]):
        _block(p, 1.26, 0.0, 1.32, 2.22, 1.06, 0.17, 'skin', ao=0.04)
        for sz in (-0.115, 0.115):
            p.prism((1.72, 1.36, sz), (0.80, 2.18, sz), 0.046, 0.046, 4, 'secondary', up=Z)

    # 2 breakable casements + hinged painted shutters — distinct navmesh IDs + outer hinge pivots
    with db.fragment('wood', 45.0, supported_by=[lw_c, posts[1]],
                     navmesh_region='village_window_left', pivot=(-0.52, 1.52, 0.08)):
        _block(p, -0.26, -0.02, 1.08, 1.96, 0.50, 0.06, 'eye', ao=0.14)
        _block(p, -0.26, -0.02, 1.50, 1.54, 0.50, 0.09, 'secondary')
        _block(p, -0.68, 0.19, 1.08, 1.94, 0.34, 0.06, 'accent', bevel=0.008, ao=0.04)
        for hy in (1.26, 1.74):
            _block(p, -0.64, 0.22, hy, hy + 0.04, 0.24, 0.03, 'metal', ao=0.06)
    with db.fragment('wood', 45.0, supported_by=[lw_c, posts[2]],
                     navmesh_region='village_window_right', pivot=(0.52, 1.52, 0.08)):
        _block(p, 0.26, -0.02, 1.08, 1.96, 0.50, 0.06, 'eye', ao=0.14)
        _block(p, 0.26, -0.02, 1.50, 1.54, 0.50, 0.09, 'secondary')
        _block(p, 0.68, 0.19, 1.08, 1.94, 0.34, 0.06, 'accent', bevel=0.008, ao=0.04)
        for hy in (1.26, 1.74):
            _block(p, 0.64, 0.22, hy, hy + 0.04, 0.24, 0.03, 'metal', ao=0.06)

    with db.fragment('timber', 150.0, supported_by=[posts[0], posts[1], posts[2], posts[3]]):
        _block(p, 0.0, 0.0, 1.98, 2.22, 1.12, 0.26, 'skin', ao=0.02)
        _block(p, 0.0, 0.0, 2.22, 2.40, 4.00, 0.36, 'secondary', bevel=0.012, ao=0.04)


def dest_village_floor_bay(db: DestructibleBuilder):
    """4.0 m x 0.24 m x 4.0 m breachable timber-joisted upper floor deck with symmetric joist graph (16 fragments)."""
    p = db.part

    # 4 perimeter structural oak bearer beams (anchored to supporting wall plates)
    bearers = []
    for bx, bz, bw, bd in (
        (0.0, -1.86, 4.00, 0.28),
        (0.0, 1.86, 4.00, 0.28),
        (-1.86, 0.0, 0.28, 3.44),
        (1.86, 0.0, 0.28, 3.44),
    ):
        with db.fragment('timber', 190.0, supported_by=()) as bid:
            _block(p, bx, bz, 0.0, 0.22, bw, bd, 'secondary', bevel=0.012, ao=-0.04)
            bearers.append(bid)

    b_south, b_north, b_west, b_east = bearers
    col_xs = (-1.14, 0.0, 1.14)
    row_zs = (-1.29, -0.43, 0.43, 1.29)
    panel_grid: dict[tuple[int, int], int] = {}

    # Emit all 12 panels cleanly first; wire symmetric joist-based supports independently of export order
    for ri in range(4):
        for ci in range(3):
            cx, cz = col_xs[ci], row_zs[ri]
            with db.fragment('wood', 85.0, supported_by=[b_west], navmesh_region=f'floor_bay_{ci}_{ri}') as pid:
                # Two exposed under-floor oak joists per bay (ends clearly visible when neighbor breaks)
                for jz in (cz - 0.22, cz + 0.22):
                    _block(p, cx, jz, 0.0, 0.14, 1.14, 0.11, 'secondary', bevel=0.008, ao=-0.10)
                # 3 chamfered floor planks resting on the joists
                for k in range(3):
                    pz = cz + (k - 1) * 0.28
                    _block(p, cx, pz, 0.14, 0.24, 1.12, 0.26, 'primary', bevel=0.008,
                           ao=0.03 * ((k + ci) % 3) - 0.02)
                panel_grid[(ci, ri)] = pid

    # Order-independent symmetric support assignment based on joist bearing (joists span X between b_west & b_east)
    for ri in range(4):
        for ci in range(3):
            pid = panel_grid[(ci, ri)]
            sups = []
            if ri == 0:
                sups.append(b_south)
            if ri == 3:
                sups.append(b_north)
            if ci == 0:
                sups.append(b_west)
            if ci == 2:
                sups.append(b_east)
            if not sups:
                # Inner center bays (1,1) and (1,2) span symmetrically onto their touching X-joist neighbors
                # AND their touching N/S bearer-anchored neighbor (acyclic, strictly symmetric!)
                sups = [panel_grid[(0, ri)], panel_grid[(2, ri)]]
                if ri == 1:
                    sups.append(panel_grid[(1, 0)])
                elif ri == 2:
                    sups.append(panel_grid[(1, 3)])
            db.set_supports(pid, sups)


def dest_village_roof_bay(db: DestructibleBuilder):
    """4.0 m x 1.54 m x 4.0 m pitched medieval shingled gable roof bay with continuous purlins & ridge (19 fragments)."""
    p = db.part

    # 2 ground/wall-anchored eaves wall-plates
    with db.fragment('timber', 180.0, supported_by=()) as eave_l:
        _block(p, -1.90, 0.0, 0.0, 0.18, 0.22, 4.00, 'secondary', bevel=0.01, ao=-0.06)
    with db.fragment('timber', 180.0, supported_by=()) as eave_r:
        _block(p, 1.90, 0.0, 0.0, 0.18, 0.22, 4.00, 'secondary', bevel=0.01, ao=-0.06)

    # 2 gable A-frame timber trusses with solid king-post pivots
    with db.fragment('timber', 190.0, supported_by=[eave_l, eave_r], pivot=(0.0, 0.56, -1.86)) as truss_s:
        _block(p, 0.0, -1.86, 0.0, 0.18, 3.82, 0.18, 'secondary')
        p.prism((-1.88, 0.14, -1.86), (0.0, 1.44, -1.86), 0.08, 0.08, 4, 'secondary', up=Z)
        p.prism((1.88, 0.14, -1.86), (0.0, 1.44, -1.86), 0.08, 0.08, 4, 'secondary', up=Z)
        _block(p, 0.0, -1.86, 0.18, 1.40, 0.16, 0.14, 'secondary')
    with db.fragment('timber', 190.0, supported_by=[eave_l, eave_r], pivot=(0.0, 0.56, 1.86)) as truss_n:
        _block(p, 0.0, 1.86, 0.0, 0.18, 3.82, 0.18, 'secondary')
        p.prism((-1.88, 0.14, 1.86), (0.0, 1.44, 1.86), 0.08, 0.08, 4, 'secondary', up=Z)
        p.prism((1.88, 0.14, 1.86), (0.0, 1.44, 1.86), 0.08, 0.08, 4, 'secondary', up=Z)
        _block(p, 0.0, 1.86, 0.18, 1.40, 0.16, 0.14, 'secondary')

    # 3 continuous longitudinal bearing beams spanning truss_s <-> truss_n (zero air gap for center bays!)
    with db.fragment('timber', 155.0, supported_by=[truss_s, truss_n]) as purlin_l:
        _block(p, -0.98, 0.0, 0.72, 0.88, 0.16, 3.84, 'secondary', bevel=0.01, ao=-0.04)
    with db.fragment('timber', 155.0, supported_by=[truss_s, truss_n]) as purlin_r:
        _block(p, 0.98, 0.0, 0.72, 0.88, 0.16, 3.84, 'secondary', bevel=0.01, ao=-0.04)
    with db.fragment('timber', 165.0, supported_by=[truss_s, truss_n]) as ridge_beam:
        _block(p, 0.0, 0.0, 1.32, 1.50, 0.18, 3.88, 'secondary', bevel=0.012, ao=0.04)

    # 12 shingled roof slope panels: 2 slopes x 3 Z-bays x 2 tiers — staggered shingle ends breaking broad stripes
    slope_angle = math.atan2(1.30, 1.98)
    slope_len = math.hypot(1.98, 1.30)
    z_bays = (-1.33, 0.0, 1.33)
    for side in (-1, 1):
        eave_sup = eave_l if side < 0 else eave_r
        purlin_sup = purlin_l if side < 0 else purlin_r
        for zi, cz in enumerate(z_bays):
            end_truss = [truss_s] if zi == 0 else ([truss_n] if zi == 2 else [])
            # Lower slope course rests directly on eave + continuous mid purlin (+ end truss if end bay)
            with db.fragment('wood', 75.0, supported_by=[eave_sup, purlin_sup, *end_truss]) as low_s:
                cx = side * 1.48
                cy = 0.50
                rot = Matrix.Rotation(-side * slope_angle, 4, 'Z')
                with p.placed(Matrix.Translation(V(cx, cy, cz)) @ rot):
                    p.box(V(0, 0, 0), (slope_len * 0.54, 0.09, 1.32), 'primary', bevel=0.01, ao=-0.02)
                    # Staggered individual shingle blocks breaking up solid stripe bands
                    for row_i, r in enumerate((-0.30, 0.16)):
                        for sub_i in range(3):
                            sz = (sub_i - 1) * 0.42 + (0.06 if (row_i + zi) % 2 else -0.04)
                            sw = 0.39 if (sub_i + row_i) % 2 == 0 else 0.36
                            p.box(V(r, 0.055, sz), (0.44, 0.04, sw),
                                  'accent' if (sub_i + row_i + zi) % 2 == 0 else 'primary',
                                  ao=0.03 + 0.02 * (sub_i % 2))
            # Upper ridge slope course rests directly on mid purlin + continuous ridge beam (+ lower course)
            with db.fragment('wood', 70.0, supported_by=[purlin_sup, ridge_beam, low_s, *end_truss]):
                cx = side * 0.50
                cy = 1.14
                rot = Matrix.Rotation(-side * slope_angle, 4, 'Z')
                with p.placed(Matrix.Translation(V(cx, cy, cz)) @ rot):
                    p.box(V(0, 0, 0), (slope_len * 0.54, 0.09, 1.32), 'primary', bevel=0.01, ao=0.03)
                    for row_i, r in enumerate((-0.24, 0.22)):
                        for sub_i in range(3):
                            sz = (sub_i - 1) * 0.42 + (-0.05 if (row_i + zi) % 2 else 0.05)
                            sw = 0.38 if (sub_i + row_i) % 2 == 0 else 0.35
                            p.box(V(r, 0.055, sz), (0.44, 0.04, sw),
                                  'accent' if (sub_i + row_i + zi) % 2 else 'primary',
                                  ao=0.06 + 0.02 * (sub_i % 2))
                _block(p, side * 0.06, cz, 1.44, 1.54, 0.16, 1.32, 'secondary', bevel=0.01, ao=0.08)


# ==========================================================================
# 3. FIELD FORTIFICATION & BRIDGE DESTRUCTIBLES (2 modules)
# ==========================================================================

def dest_palisade_wall(db: DestructibleBuilder):
    """4.0 m x 2.46 m sharpened log palisade wall with stone-rubble berm, varied tips & rear rail (16 fragments)."""
    p = db.part
    xs = (-1.50, -0.50, 0.50, 1.50)

    # 4 ground-anchored stone-and-rubble field embankment berms (material='stone' matches stony curb look & HP)
    berms = []
    for i, x in enumerate(xs):
        with db.fragment('stone', 240.0, supported_by=()) as bid:
            _block(p, x, 0.0, 0.0, 0.38, 0.98, 0.56, 'skin', bevel=0.03, taper=0.84, ao=-0.10)
            _block(p, x + (0.14 if i % 2 == 0 else -0.14), 0.24, 0.0, 0.24, 0.34, 0.18, 'primary', bevel=0.02, ao=-0.06)
            berms.append(bid)

    # 8 sharpened upright palisade timber stakes (varied tip heights + front & rear horizontal rails)
    stakes = []
    tip_heights = (
        (2.44, 2.22), (2.34, 2.48),
        (2.26, 2.40), (2.46, 2.20),
        (2.38, 2.18), (2.42, 2.30),
        (2.24, 2.45), (2.36, 2.16),
    )
    for i, bx in enumerate(xs):
        for j, dx in enumerate((-0.24, 0.24)):
            sx = bx + dx
            h_l, h_r = tip_heights[i * 2 + j]
            with db.fragment('timber', 110.0, supported_by=[berms[i]], navmesh_region=f'palisade_stake_{i}_{j}') as sid:
                for lx, h_var in ((-0.11, h_l), (0.11, h_r)):
                    p.lathe(
                        [(0.115, 0.22), (0.108, h_var - 0.36), (0.092, h_var - 0.28)],
                        6, 'primary', center=(sx + lx, 0, 0.04),
                        cap_start=True, tip_end=V(sx + lx, h_var, 0.04),
                        band_ao=[-0.04, 0.02],
                    )
                # Front iron-pegged ledger rail + visible REAR horizontal tie rail
                _block(p, sx, 0.16, 1.48, 1.62, 0.48, 0.08, 'secondary', ao=-0.02)
                _block(p, sx, 0.19, 1.52, 1.58, 0.08, 0.04, 'metal', ao=0.06)
                _block(p, sx, -0.10, 1.24, 1.38, 0.48, 0.09, 'secondary', ao=-0.05)
                stakes.append(sid)

    # 4 ground-anchored rear timber firing-step banquettes (standalone legs carry the load to y = 0!)
    for i, bx in enumerate(xs):
        with db.fragment('wood', 95.0, supported_by=()):
            _block(p, bx, -0.34, 0.68, 0.80, 0.96, 0.44, 'primary', bevel=0.01, ao=0.03)
            for dx in (-0.38, 0.38):
                _block(p, bx + dx, -0.44, 0.0, 0.68, 0.12, 0.12, 'secondary', ao=-0.06)
                _block(p, bx + dx, -0.22, 0.0, 0.68, 0.12, 0.12, 'secondary', ao=-0.06)


def dest_bridge_parapet(db: DestructibleBuilder):
    """4.0 m x 1.26 m dressed stone bridge parapet with sloped saddleback coping & edge navmesh IDs (14 fragments)."""
    p = db.part

    pier_xs = (-1.72, 0.0, 1.72)
    piers = []
    for px in pier_xs:
        with db.fragment('stone', 260.0, supported_by=()) as pid:
            _block(p, px, 0.0, 0.0, 0.66, 0.56, 0.52, 'primary', bevel=0.02, ao=-0.06)
            piers.append(pid)

    # 4 lower stone parapet wall panels — carry bridge edge traversal region IDs
    low_xs = (-1.14, -0.58, 0.58, 1.14)
    lows = []
    for i, lx in enumerate(low_xs):
        with db.fragment('stone', 190.0, supported_by=(), navmesh_region=f'bridge_edge_low_{i}') as lid:
            _block(p, lx, 0.0, 0.0, 0.22, 0.56, 0.48, 'primary', bevel=0.015, ao=-0.08)
            _block(p, lx, 0.0, 0.22, 0.64, 0.56, 0.40, 'skin', bevel=0.012, ao=-0.02)
            lows.append(lid)

    # 4 upper parapet wall & continuous sloped saddleback coping stone blocks (y = 0.64..1.14)
    for i, lx in enumerate(low_xs):
        p_near = piers[0] if i == 0 else (piers[2] if i == 3 else piers[1])
        with db.fragment('stone', 140.0, supported_by=[lows[i], p_near], navmesh_region=f'bridge_edge_cover_{i}'):
            _block(p, lx, 0.0, 0.64, 0.98, 0.56, 0.38, 'skin', bevel=0.012, ao=0.03)
            # Continuous sloped saddleback coping ridge across bridge segments
            _block(p, lx, 0.0, 0.98, 1.06, 0.58, 0.46, 'primary', bevel=0.012, ao=0.07)
            _block(p, lx, 0.0, 1.06, 1.14, 0.58, 0.40, 'primary', bevel=0.016, taper=0.58, ao=0.10)

    # 3 upper pier shafts & pyramidal stone cap finials (y = 0.66..1.28)
    for i, px in enumerate(pier_xs):
        with db.fragment('stone', 160.0, supported_by=[piers[i]]):
            _block(p, px, 0.0, 0.66, 1.12, 0.52, 0.48, 'skin', bevel=0.015, ao=0.03)
            _block(p, px, 0.0, 1.12, 1.28, 0.58, 0.54, 'primary', bevel=0.02, taper=0.66, ao=0.10)


# ==========================================================================
# 4. DESTRUCTIBLE TREES (2 modules: Oak & Pine)
# ==========================================================================

def dest_tree_oak(db: DestructibleBuilder):
    """~3.65 m faceted Chisel oak with extended upper fork reaching every upper crown lobe (14 fragments)."""
    p = db.part

    # 1. Ground-anchored gnarled root stump (y = 0..0.74)
    with db.fragment('timber', 240.0, supported_by=()) as stump:
        p.lathe([(0.34, 0.0), (0.24, 0.28), (0.19, 0.74)], 7, 'secondary', cap_start=True, cap_end=True,
                band_ao=[-0.10, -0.04])
        for k in range(4):
            a = k * math.tau / 4 + 0.35
            p.prism((0.14 * math.cos(a), 0.36, 0.14 * math.sin(a)),
                    (0.46 * math.cos(a), 0.02, 0.46 * math.sin(a)), 0.075, 0.025, 4, 'secondary', ao=-0.08)

    # 2. Lower trunk (y = 0.70..1.44)
    with db.fragment('timber', 170.0, supported_by=[stump]) as trunk_lo:
        p.lathe([(0.19, 0.70), (0.16, 1.44)], 7, 'primary', cap_start=True, cap_end=True, ao=-0.02)

    # 3. Upper trunk + central leader fork extending up to y = 2.98 with rings crossing canopy undersides (0.0 m gap!)
    with db.fragment('timber', 145.0, supported_by=[trunk_lo]) as trunk_hi:
        p.lathe([(0.16, 1.40), (0.14, 1.84), (0.10, 2.38), (0.072, 2.82), (0.055, 2.98)], 6, 'primary',
                cap_start=True, cap_end=True, ao=0.02)
        # Forward-upward leader fork with intermediate ring crossing right through frag_09's underside shell
        p.tube([V(0.0, 1.96, 0.0), V(-0.05, 2.16, 0.30), V(-0.08, 2.28, 0.48), V(-0.10, 2.48, 0.68)],
               [0.08, 0.064, 0.050, 0.036], 5, 'primary', up=Y, cap_start=True, cap_end=True, ao=0.0)

    # 4..6. Three splayed gnarled main oak boughs (intermediate rings cross right through canopy shell for 0.0 m surface contact)
    boughs = []
    bough_paths = (
        ([V(0, 1.72, 0), V(-0.46, 2.08, 0.20), V(-0.68, 2.24, 0.28), V(-0.92, 2.42, 0.36)], (-0.54, 2.74, 0.18)),
        ([V(0, 1.76, 0), V(0.46, 2.12, 0.14), V(0.68, 2.28, 0.20), V(0.90, 2.46, 0.26)], (0.56, 2.76, 0.12)),
        ([V(0, 1.74, 0), V(0.04, 2.10, -0.44), V(0.06, 2.26, -0.66), V(0.06, 2.46, -0.88)], (0.02, 2.80, -0.44)),
    )
    for main_pts, up_tip in bough_paths:
        with db.fragment('timber', 95.0, supported_by=[trunk_hi]) as bid:
            p.tube(main_pts, [0.095, 0.072, 0.056, 0.040], 5, 'primary', up=Y, cap_start=True, cap_end=True, ao=-0.02)
            # Upward secondary fork reaching cleanly across upper crown underside (rings at shell entry!)
            mid_a = main_pts[1].lerp(V(*up_tip), 0.50)
            mid_b = main_pts[1].lerp(V(*up_tip), 0.78)
            p.tube([main_pts[1], mid_a, mid_b, V(*up_tip)], [0.060, 0.050, 0.042, 0.034], 5, 'primary', up=Y,
                   cap_start=True, cap_end=True, ao=0.0)
            boughs.append(bid)

    # 7..10. Four distinct lower canopy lobes (with clear silhouette breathing gaps exposing dark boughs)
    low_crowns = []
    lower_specs = (
        (-0.96, 2.46, 0.38, 0.56, boughs[0], 11),
        (0.94, 2.52, 0.28, 0.55, boughs[1], 23),
        (0.08, 2.50, -0.92, 0.56, boughs[2], 37),
        (-0.12, 2.48, 0.78, 0.52, trunk_hi, 51),
    )
    for cx, cy, cz, r, sup, seed in lower_specs:
        with db.fragment('foliage', 55.0, supported_by=[sup]) as cid:
            pk.faceted_foliage_cluster(p, [(cx, cy, cz, r, 0.76)], region='hair', seed=seed)
            low_crowns.append(cid)

    # 11..14. Four upper sunlit crown lobes — each physically touches its bough fork / trunk_hi leader!
    upper_specs = (
        (-0.56, 3.00, 0.18, 0.56, [boughs[0], low_crowns[0]], 67),
        (0.58, 3.04, 0.12, 0.54, [boughs[1], low_crowns[1]], 79),
        (0.02, 3.06, -0.44, 0.54, [boughs[2], low_crowns[2]], 89),
        (0.0, 3.32, 0.06, 0.54, [trunk_hi], 101),
    )
    for cx, cy, cz, r, sups, seed in upper_specs:
        with db.fragment('foliage', 45.0, supported_by=sups):
            pk.faceted_foliage_cluster(p, [(cx, cy, cz, r, 0.78)], region='hair', seed=seed)


def dest_tree_pine(db: DestructibleBuilder):
    """~3.95 m faceted alpine pine with visible bare lower trunk & uneven organic needle whorls (14 fragments)."""
    p = db.part

    # 1. Ground-anchored flared pine root stump (y = 0..0.76)
    with db.fragment('timber', 220.0, supported_by=()) as stump:
        p.lathe([(0.25, 0.0), (0.16, 0.30), (0.135, 0.76)], 7, 'secondary', cap_start=True, cap_end=True, ao=-0.08)
        for k in range(5):
            a = k * math.tau / 5 + 0.2
            p.prism((0.10 * math.cos(a), 0.30, 0.10 * math.sin(a)),
                    (0.42 * math.cos(a), 0.02, 0.42 * math.sin(a)), 0.055, 0.018, 4, 'secondary', ao=-0.06)

    # 2..4. Three stacked trunk sections (exposing ~1.10 m of bare reddish-brown trunk below first whorl!)
    with db.fragment('timber', 150.0, supported_by=[stump]) as tr1:
        p.lathe([(0.135, 0.74), (0.11, 1.72)], 7, 'secondary', cap_start=True, cap_end=True, ao=-0.02)
    with db.fragment('timber', 120.0, supported_by=[tr1]) as tr2:
        p.lathe([(0.11, 1.70), (0.078, 2.62)], 6, 'secondary', cap_start=True, cap_end=True, ao=0.0)
    with db.fragment('timber', 90.0, supported_by=[tr2]) as tr3:
        p.lathe([(0.078, 2.60), (0.058, 2.98), (0.04, 3.36)], 6, 'secondary', cap_start=True, cap_end=True, ao=0.04)

    def _bough_sector(y_base, radius, height, a_start, a_span, reg, ao_val, droop=0.16):
        """Author a crisp 3-frond asymmetric drooping pine bough sector."""
        for k in range(3):
            ang = a_start + (k + 0.5) * a_span / 3.0
            r_mod = radius * (1.08 if k == 1 else (0.90 if k == 0 else 0.98))
            radial = V(math.cos(ang), 0.0, math.sin(ang))
            across = V(-math.sin(ang), 0.0, math.cos(ang))
            root = V(0.0, y_base + 0.06 * (k % 2), 0.0)
            mid = root + radial * (r_mod * 0.52)
            tip = root + radial * r_mod - Y * (droop + 0.05 * (k % 2))
            wing = across * (r_mod * 0.34)
            p.loft(
                [[root - radial * 0.04, mid + wing, tip, mid - wing]],
                reg if k != 1 else 'hair',
                tip_start=mid - Y * 0.11,
                tip_end=root + radial * (r_mod * 0.24) + Y * height,
                ao=ao_val + 0.02 * k,
            )

    # 5..8. Four uneven lower needle whorl quadrants (starting at y = 1.10..1.26 so bare trunk shows clearly!)
    lo_var = ((1.10, 1.16, 0.22), (1.24, 0.98, 0.16), (1.14, 1.10, 0.20), (1.20, 1.02, 0.15))
    for q, (yb, rad, drp) in enumerate(lo_var):
        with db.fragment('foliage', 50.0, supported_by=[tr1]):
            _bough_sector(yb, rad, 0.50, q * math.pi * 0.5, math.pi * 0.5, 'primary', -0.02, droop=drp)
            _bough_sector(yb + 0.38, rad * 0.84, 0.44, q * math.pi * 0.5 + 0.24, math.pi * 0.5, 'hair', 0.01, droop=drp * 0.85)

    # 9..12. Four uneven mid needle whorl quadrants (around tr2)
    mid_var = ((1.82, 0.86), (1.92, 0.76), (1.86, 0.82), (1.96, 0.72))
    for q, (yb, rad) in enumerate(mid_var):
        with db.fragment('foliage', 45.0, supported_by=[tr2]):
            _bough_sector(yb, rad, 0.42, q * math.pi * 0.5 + 0.12, math.pi * 0.5, 'hair', 0.03)
            _bough_sector(yb + 0.36, rad * 0.78, 0.38, q * math.pi * 0.5 + 0.34, math.pi * 0.5, 'primary', 0.05)

    # 13..14. Upper crown whorl + pointed alpine leader spire (around tr3)
    with db.fragment('foliage', 40.0, supported_by=[tr3]) as crown_lo:
        _bough_sector(2.64, 0.50, 0.38, 0.0, math.pi, 'hair', 0.06)
        _bough_sector(2.68, 0.46, 0.36, math.pi, math.pi, 'primary', 0.06)
    with db.fragment('foliage', 35.0, supported_by=[tr3, crown_lo]):
        p.lathe([(0.34, 2.98), (0.28, 3.18), (0.16, 3.56)], 6, 'hair',
                cap_start=True, tip_end=V(0.0, 3.95, 0.0),
                band_regions=['primary', 'hair'], band_ao=[0.06, 0.12])


MEDIEVAL_DESTRUCTIBLE_PROPS = [
    (dest_castle_curtain_wall, 'Destructible Castle Curtain Wall'),
    (dest_castle_wall_doorway, 'Destructible Castle Wall Doorway'),
    (dest_castle_wall_window, 'Destructible Castle Wall Window'),
    (dest_stone_staircase, 'Destructible Stone Staircase'),
    (dest_castle_tower_section, 'Destructible Castle Tower Section'),
    (dest_village_timber_wall, 'Destructible Village Timber Wall'),
    (dest_village_wall_door, 'Destructible Village Wall Door'),
    (dest_village_wall_window, 'Destructible Village Wall Window'),
    (dest_village_floor_bay, 'Destructible Village Floor Bay'),
    (dest_village_roof_bay, 'Destructible Village Roof Bay'),
    (dest_palisade_wall, 'Destructible Palisade Wall'),
    (dest_bridge_parapet, 'Destructible Bridge Parapet'),
    (dest_tree_oak, 'Destructible Oak Tree'),
    (dest_tree_pine, 'Destructible Pine Tree'),
]
