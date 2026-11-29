"""14 BattleBit 80.lv-style bone-per-fragment destructible medieval structures.

Every module uses 12..20 rigid-weighted fragment bones (`frag_00`..`frag_19` under `root`)
in ONE single-draw-call SkinnedMesh GLB + sibling `.fragments.json` with exact AABBs,
material types (`stone | wood | timber | foliage`), HP, structural support DAG edges,
and navmesh region IDs for breachable doorways, windows, staircases, and floors.

Proportions match existing RUN Chisel medieval castle & village modules:
  - 2.0 m / 4.0 m footprint grid
  - 2.40 m curtain walk deck & village wall plate
  - 0.90..1.05 m clear doorway width, ~2.05 m doorway clearance
"""

from __future__ import annotations

import math
from mathutils import Matrix

from destructible_kit import DestructibleBuilder
import polykit as pk
from polykit import V, X, Y, Z


def _block(p, x, z, y0, y1, w, d, region, **opts):
    p.box(V(x, (y0 + y1) * 0.5, z), (w, y1 - y0, d), region, **opts)


def _ashlar_face(p, x, y, z_face, sign_z, w, h, region='skin', ao=0.04):
    """Slightly raised beveled ashlar stone course relief on a masonry face."""
    p.plate(V(x, y, z_face), Z * sign_z, Y, w, h, 0.022, region, shrink=0.88, ao=ao)


# ==========================================================================
# 1. CASTLE FORTIFICATION DESTRUCTIBLES (5 modules)
# ==========================================================================

def dest_castle_curtain_wall(db: DestructibleBuilder):
    """4.0 m x 3.28 m ashlar curtain wall with plinth, walkway ledge, and 4 merlons (16 fragments)."""
    p = db.part
    xs = (-1.50, -0.50, 0.50, 1.50)

    # Row 0: 4 ground-anchored battered stone plinth blocks (y = 0.0..0.84)
    base_ids = []
    for i, x in enumerate(xs):
        with db.fragment('stone', 280.0, supported_by=()) as bid:
            _block(p, x, 0.0, 0.0, 0.42, 0.98, 0.92, 'primary', bevel=0.02, ao=-0.08)
            _block(p, x, 0.0, 0.42, 0.84, 0.98, 0.82, 'skin', bevel=0.015, ao=-0.03)
            _ashlar_face(p, x, 0.62, 0.41, 1, 0.78, 0.30, 'skin', ao=0.03 * (i % 2))
            base_ids.append(bid)

    # Row 1: 4 mid-height dressed ashlar wall segments (y = 0.84..1.72)
    mid_ids = []
    for i, x in enumerate(xs):
        sups = [base_ids[i]] + ([base_ids[i - 1]] if i > 0 else [])
        with db.fragment('stone', 220.0, supported_by=sups, navmesh_region=f'curtain_breach_{i}') as bid:
            _block(p, x, 0.0, 0.84, 1.72, 0.98, 0.78, 'skin', bevel=0.015, ao=0.0)
            for sz in (-1, 1):
                _ashlar_face(p, x, 1.08, sz * 0.39, sz, 0.76, 0.32, 'skin' if (i + sz) % 2 else 'primary', ao=0.04)
                _ashlar_face(p, x, 1.48, sz * 0.39, sz, 0.70, 0.30, 'skin', ao=0.03)
            mid_ids.append(bid)

    # Row 2: 4 upper wall + projecting corbel cornice & parapet breastwork (y = 1.72..2.74)
    upper_ids = []
    for i, x in enumerate(xs):
        with db.fragment('stone', 180.0, supported_by=[mid_ids[i]]) as bid:
            _block(p, x, 0.0, 1.72, 2.26, 0.98, 0.78, 'skin', bevel=0.015, ao=0.02)
            _block(p, x, 0.03, 2.26, 2.40, 1.00, 0.90, 'primary', bevel=0.015, ao=0.06)
            # Outer parapet breastwork on +Z edge
            _block(p, x, 0.24, 2.40, 2.74, 0.98, 0.38, 'skin', bevel=0.012, ao=0.03)
            # Corbel stones under outer cornice
            for dx in (-0.28, 0.28):
                _block(p, x + dx, 0.44, 2.08, 2.26, 0.16, 0.14, 'primary', ao=-0.04)
            upper_ids.append(bid)

    # Row 3: 4 crenellated merlons with coping caps (y = 2.74..3.28)
    for i, x in enumerate(xs):
        with db.fragment('stone', 120.0, supported_by=[upper_ids[i]]) as _bid:
            _block(p, x, 0.24, 2.74, 3.20, 0.62, 0.36, 'skin', bevel=0.015, ao=0.04)
            _block(p, x, 0.24, 3.20, 3.28, 0.68, 0.42, 'primary', bevel=0.01, ao=0.09)
            # Narrow arrow-slit recess on front face
            _block(p, x, 0.425, 2.82, 3.12, 0.07, 0.03, 'eye', ao=-0.08)


def dest_castle_wall_doorway(db: DestructibleBuilder):
    """4.0 m x 3.28 m fortified stone gate doorway with breakable iron-banded oak doors (16 fragments)."""
    p = db.part

    # 2 ground-anchored outer pier bases & 2 inner jamb bases (y = 0..0.95)
    outer_l = None
    jamb_l = None
    jamb_r = None
    outer_r = None

    with db.fragment('stone', 300.0, supported_by=()) as outer_l:
        _block(p, -1.56, 0.0, 0.0, 0.42, 0.88, 0.94, 'primary', bevel=0.02, ao=-0.08)
        _block(p, -1.56, 0.0, 0.42, 0.98, 0.88, 0.84, 'skin', bevel=0.015, ao=-0.02)
    with db.fragment('stone', 260.0, supported_by=()) as jamb_l:
        _block(p, -0.84, 0.0, 0.0, 0.98, 0.56, 0.88, 'primary', bevel=0.018, ao=-0.04)
    with db.fragment('stone', 260.0, supported_by=()) as jamb_r:
        _block(p, 0.84, 0.0, 0.0, 0.98, 0.56, 0.88, 'primary', bevel=0.018, ao=-0.04)
    with db.fragment('stone', 300.0, supported_by=()) as outer_r:
        _block(p, 1.56, 0.0, 0.0, 0.42, 0.88, 0.94, 'primary', bevel=0.02, ao=-0.08)
        _block(p, 1.56, 0.0, 0.42, 0.98, 0.88, 0.84, 'skin', bevel=0.015, ao=-0.02)

    # 4 mid-height piers (y = 0.98..2.06) leaving 1.12 m clear doorway opening
    with db.fragment('stone', 220.0, supported_by=[outer_l]) as mid_ol:
        _block(p, -1.56, 0.0, 0.98, 2.06, 0.88, 0.80, 'skin', bevel=0.015)
        _ashlar_face(p, -1.56, 1.48, 0.40, 1, 0.68, 0.34, 'skin', ao=0.04)
    with db.fragment('stone', 220.0, supported_by=[jamb_l]) as mid_jl:
        _block(p, -0.84, 0.0, 0.98, 2.06, 0.56, 0.84, 'primary', bevel=0.015, ao=0.02)
    with db.fragment('stone', 220.0, supported_by=[jamb_r]) as mid_jr:
        _block(p, 0.84, 0.0, 0.98, 2.06, 0.56, 0.84, 'primary', bevel=0.015, ao=0.02)
    with db.fragment('stone', 220.0, supported_by=[outer_r]) as mid_or:
        _block(p, 1.56, 0.0, 0.98, 2.06, 0.88, 0.80, 'skin', bevel=0.015)
        _ashlar_face(p, 1.56, 1.48, 0.40, 1, 0.68, 0.34, 'skin', ao=0.04)

    # 2 breakable heavy iron-strapped oak gate doors (wood, navmesh breach)
    with db.fragment('wood', 110.0, supported_by=[jamb_l, mid_jl], navmesh_region='doorway_passage') as _door_l:
        _block(p, -0.28, 0.02, 0.02, 2.02, 0.54, 0.11, 'secondary', bevel=0.01, ao=-0.04)
        for hy in (0.42, 1.06, 1.66):
            _block(p, -0.28, 0.02, hy, hy + 0.08, 0.52, 0.14, 'metal', ao=0.06)
    with db.fragment('wood', 110.0, supported_by=[jamb_r, mid_jr], navmesh_region='doorway_passage') as _door_r:
        _block(p, 0.28, 0.02, 0.02, 2.02, 0.54, 0.11, 'secondary', bevel=0.01, ao=-0.02)
        for hy in (0.42, 1.06, 1.66):
            _block(p, 0.28, 0.02, hy, hy + 0.08, 0.52, 0.14, 'metal', ao=0.06)

    # 3 arch lintel & upper cornice sections (y = 2.06..2.74)
    with db.fragment('stone', 190.0, supported_by=[mid_ol, mid_jl]) as up_l:
        _block(p, -1.32, 0.0, 2.06, 2.38, 1.36, 0.86, 'skin', bevel=0.015)
        _block(p, -1.32, 0.24, 2.38, 2.74, 1.36, 0.38, 'skin', bevel=0.012)
    with db.fragment('stone', 210.0, supported_by=[mid_jl, mid_jr]) as up_c:
        _block(p, 0.0, 0.0, 2.06, 2.40, 1.28, 0.90, 'primary', bevel=0.018, ao=0.05)
        # Keystone & iron portcullis teeth peeking under arch
        _block(p, 0.0, 0.45, 2.04, 2.36, 0.28, 0.08, 'skin', bevel=0.01, ao=0.08)
        for tx in (-0.36, -0.12, 0.12, 0.36):
            p.prism((tx, 2.06, 0.14), (tx, 1.90, 0.14), 0.025, 0.005, 4, 'metal', up=Z)
        _block(p, 0.0, 0.24, 2.40, 2.74, 1.28, 0.38, 'skin', bevel=0.012)
    with db.fragment('stone', 190.0, supported_by=[mid_jr, mid_or]) as up_r:
        _block(p, 1.32, 0.0, 2.06, 2.38, 1.36, 0.86, 'skin', bevel=0.015)
        _block(p, 1.32, 0.24, 2.38, 2.74, 1.36, 0.38, 'skin', bevel=0.012)

    # 3 crenellated merlons (y = 2.74..3.28)
    for x, sup in ((-1.36, up_l), (0.0, up_c), (1.36, up_r)):
        with db.fragment('stone', 120.0, supported_by=[sup]):
            _block(p, x, 0.24, 2.74, 3.20, 0.72, 0.36, 'skin', bevel=0.015, ao=0.04)
            _block(p, x, 0.24, 3.20, 3.28, 0.78, 0.42, 'primary', bevel=0.01, ao=0.09)


def dest_castle_wall_window(db: DestructibleBuilder):
    """4.0 m x 3.28 m crenellated castle wall with splayed gothic window & breakable shutters (16 fragments)."""
    p = db.part

    # 4 ground-anchored base plinth sections (y = 0..0.96)
    with db.fragment('stone', 280.0, supported_by=()) as b0:
        _block(p, -1.48, 0.0, 0.0, 0.44, 1.04, 0.92, 'primary', bevel=0.02, ao=-0.08)
        _block(p, -1.48, 0.0, 0.44, 0.96, 1.04, 0.82, 'skin', bevel=0.015)
    with db.fragment('stone', 240.0, supported_by=()) as b1:
        _block(p, -0.48, 0.0, 0.0, 0.96, 0.96, 0.86, 'skin', bevel=0.015, ao=-0.04)
        _block(p, -0.48, 0.04, 0.90, 1.02, 0.96, 0.94, 'primary', bevel=0.012, ao=0.06)
    with db.fragment('stone', 240.0, supported_by=()) as b2:
        _block(p, 0.48, 0.0, 0.0, 0.96, 0.96, 0.86, 'skin', bevel=0.015, ao=-0.04)
        _block(p, 0.48, 0.04, 0.90, 1.02, 0.96, 0.94, 'primary', bevel=0.012, ao=0.06)
    with db.fragment('stone', 280.0, supported_by=()) as b3:
        _block(p, 1.48, 0.0, 0.0, 0.44, 1.04, 0.92, 'primary', bevel=0.02, ao=-0.08)
        _block(p, 1.48, 0.0, 0.44, 0.96, 1.04, 0.82, 'skin', bevel=0.015)

    # 2 flanking mid piers (x = +/-1.42) + 2 inner window jamb piers
    with db.fragment('stone', 220.0, supported_by=[b0]) as m_l:
        _block(p, -1.48, 0.0, 0.96, 1.98, 1.04, 0.80, 'skin', bevel=0.015)
        _ashlar_face(p, -1.48, 1.46, 0.40, 1, 0.78, 0.36, 'skin', ao=0.04)
    with db.fragment('stone', 200.0, supported_by=[b1]) as j_l:
        _block(p, -0.74, 0.0, 1.02, 1.98, 0.44, 0.82, 'primary', bevel=0.015, ao=0.02)
    with db.fragment('stone', 200.0, supported_by=[b2]) as j_r:
        _block(p, 0.74, 0.0, 1.02, 1.98, 0.44, 0.82, 'primary', bevel=0.015, ao=0.02)
    with db.fragment('stone', 220.0, supported_by=[b3]) as m_r:
        _block(p, 1.48, 0.0, 0.96, 1.98, 1.04, 0.80, 'skin', bevel=0.015)
        _ashlar_face(p, 1.48, 1.46, 0.40, 1, 0.78, 0.36, 'skin', ao=0.04)

    # 2 breakable window shutters + iron grille (wood, vaultable breach)
    with db.fragment('wood', 70.0, supported_by=[b1, j_l], navmesh_region='window_vault') as _win_l:
        _block(p, -0.26, 0.08, 1.04, 1.94, 0.48, 0.08, 'secondary', bevel=0.008)
        _block(p, -0.26, 0.0, 1.04, 1.94, 0.04, 0.14, 'metal')
        _block(p, -0.26, 0.12, 1.28, 1.34, 0.46, 0.03, 'metal')
    with db.fragment('wood', 70.0, supported_by=[b2, j_r], navmesh_region='window_vault') as _win_r:
        _block(p, 0.26, 0.08, 1.04, 1.94, 0.48, 0.08, 'secondary', bevel=0.008)
        _block(p, 0.26, 0.0, 1.04, 1.94, 0.04, 0.14, 'metal')
        _block(p, 0.26, 0.12, 1.64, 1.70, 0.46, 0.03, 'metal')

    # 3 upper lintel & parapet breastwork blocks (y = 1.98..2.74)
    with db.fragment('stone', 190.0, supported_by=[m_l, j_l]) as u_l:
        _block(p, -1.34, 0.0, 1.98, 2.38, 1.32, 0.84, 'skin', bevel=0.015)
        _block(p, -1.34, 0.24, 2.38, 2.74, 1.32, 0.38, 'skin', bevel=0.012)
    with db.fragment('stone', 190.0, supported_by=[j_l, j_r]) as u_c:
        _block(p, 0.0, 0.0, 1.98, 2.38, 1.34, 0.88, 'primary', bevel=0.018, ao=0.05)
        _block(p, 0.0, 0.24, 2.38, 2.74, 1.34, 0.38, 'skin', bevel=0.012)
    with db.fragment('stone', 190.0, supported_by=[j_r, m_r]) as u_r:
        _block(p, 1.34, 0.0, 1.98, 2.38, 1.32, 0.84, 'skin', bevel=0.015)
        _block(p, 1.34, 0.24, 2.38, 2.74, 1.32, 0.38, 'skin', bevel=0.012)

    # 3 top merlons
    for x, sup in ((-1.36, u_l), (0.0, u_c), (1.36, u_r)):
        with db.fragment('stone', 120.0, supported_by=[sup]):
            _block(p, x, 0.24, 2.74, 3.20, 0.70, 0.36, 'skin', bevel=0.015, ao=0.04)
            _block(p, x, 0.24, 3.20, 3.28, 0.76, 0.42, 'primary', bevel=0.01, ao=0.09)


def dest_stone_staircase(db: DestructibleBuilder):
    """2.0 m x 2.40 m x 4.0 m BattleBit signature breachable stone rampart staircase (16 fragments).

    Destroying lower piers or lower stair flights cascades upper flights and flanking parapets.
    """
    p = db.part

    # 4 ground-anchored under-stair masonry foundation piers along Z (-1.5, -0.5, 0.5, 1.5)
    pier_ids = []
    pier_specs = (
        (-1.50, 0.0, 0.40),
        (-0.50, 0.0, 0.96),
        (0.50, 0.0, 1.56),
        (1.50, 0.0, 2.16),
    )
    for i, (pz, y0, y1) in enumerate(pier_specs):
        with db.fragment('stone', 260.0, supported_by=()) as pid:
            if i == 0:
                _block(p, 0.0, pz, y0, y1, 1.98, 0.98, 'primary', bevel=0.015, ao=-0.06)
            else:
                # Flanking arched under-stair piers
                for sx in (-0.72, 0.72):
                    _block(p, sx, pz, y0, y1, 0.54, 0.96, 'primary', bevel=0.015, ao=-0.06)
                _block(p, 0.0, pz, max(0.24, y1 - 0.38), y1, 0.94, 0.96, 'skin', ao=-0.04)
            pier_ids.append(pid)

    # 4 climbable stepped stair flights (3 treads per fragment, rising 0.60 m each to 2.40 m deck)
    flight_ids = []
    for f_idx in range(4):
        sups = [pier_ids[f_idx]] + ([flight_ids[f_idx - 1]] if f_idx > 0 else [])
        with db.fragment('stone', 180.0, supported_by=sups, navmesh_region=f'stair_flight_{f_idx}') as fid:
            for s in range(3):
                step_i = f_idx * 3 + s
                top_y = (step_i + 1) * 0.20
                bot_y = max(0.0, top_y - 0.34)
                sz = -2.0 + (step_i + 0.5) / 3.0
                _block(p, 0.0, sz, bot_y, top_y, 1.54, 0.34, 'skin', bevel=0.008, ao=0.03 * (s % 2))
                _block(p, 0.0, sz - 0.14, top_y - 0.035, top_y + 0.008, 1.50, 0.06, 'primary', ao=0.04)
            flight_ids.append(fid)

    # 4 left + 4 right stepped cheek parapet blocks (each supported by its flight & pier)
    for side_sign in (-1, 1):
        cx = side_sign * 0.88
        for f_idx in range(4):
            y_base = f_idx * 0.60 + 0.20
            y_top = (f_idx + 1) * 0.60 + 0.64
            cz = -1.50 + f_idx * 1.00
            with db.fragment('stone', 130.0, supported_by=[pier_ids[f_idx], flight_ids[f_idx]]):
                _block(p, cx, cz, y_base, y_top, 0.24, 0.96, 'skin', bevel=0.012, ao=0.02)
                _block(p, cx, cz, y_top, y_top + 0.08, 0.28, 0.98, 'primary', bevel=0.01, ao=0.08)


def dest_castle_tower_section(db: DestructibleBuilder):
    """3.2 m x 3.2 m x 4.2 m fortified octagonal corner turret wall section (18 fragments)."""
    p = db.part
    r_out = 1.52
    r_in = 1.06
    r_mid = (r_out + r_in) * 0.5
    thick = r_out - r_in

    # 6 angular sectors around a 270-degree corner turret (open toward inner walkway -X/-Z)
    angles_base = [math.radians(-45 + k * 67.5) for k in range(4)]
    base_ids = []
    for k, ang in enumerate(angles_base):
        with db.fragment('stone', 320.0, supported_by=()) as bid:
            with p.placed(Matrix.Rotation(ang, 4, 'Y')):
                _block(p, 0.0, r_mid + 0.05, 0.0, 0.80, 1.56, thick + 0.12, 'primary', bevel=0.02, ao=-0.08)
                _block(p, 0.0, r_mid, 0.80, 1.30, 1.48, thick, 'skin', bevel=0.015, ao=-0.02)
            base_ids.append(bid)

    # 6 mid-tower chamber wall segments with arrow slits (y = 1.30..2.95)
    mid_angles = [math.radians(-60 + k * 48.0) for k in range(6)]
    mid_ids = []
    for k, ang in enumerate(mid_angles):
        sup_b = base_ids[min(3, k * 4 // 6)]
        with db.fragment('stone', 240.0, supported_by=[sup_b]) as mid:
            with p.placed(Matrix.Rotation(ang, 4, 'Y')):
                _block(p, 0.0, r_mid, 1.30, 2.95, 1.18, thick, 'skin', bevel=0.015, ao=0.02 * (k % 2))
                if k % 2 == 0:
                    _block(p, 0.0, r_out + 0.01, 1.72, 2.48, 0.10, 0.04, 'eye', ao=-0.10)
                    _block(p, 0.0, r_out + 0.01, 2.08, 2.16, 0.24, 0.04, 'eye', ao=-0.10)
                _block(p, 0.0, r_mid, 2.84, 2.96, 1.24, thick + 0.08, 'primary', ao=0.06)
            mid_ids.append(mid)

    # 4 corbelled machicolation parapet segments (y = 2.95..3.64)
    parapet_ids = []
    for k, ang in enumerate(angles_base):
        m0 = mid_ids[min(5, k + k // 2)]
        m1 = mid_ids[min(5, m0 - base_ids[-1] - 1 + 1)] if k < 3 else mid_ids[-1]
        sups = sorted({m0, m1})
        with db.fragment('stone', 180.0, supported_by=sups) as pid:
            with p.placed(Matrix.Rotation(ang, 4, 'Y')):
                _block(p, 0.0, r_mid + 0.06, 2.95, 3.22, 1.54, thick + 0.16, 'primary', bevel=0.015, ao=0.04)
                _block(p, 0.0, r_out - 0.10, 3.22, 3.64, 1.52, 0.34, 'skin', bevel=0.012, ao=0.03)
                for sx in (-0.42, 0.42):
                    _block(p, sx, r_out + 0.06, 2.78, 2.98, 0.18, 0.16, 'primary', ao=-0.04)
            parapet_ids.append(pid)

    # 4 crown merlons with copings (y = 3.64..4.20)
    for k, ang in enumerate(angles_base):
        with db.fragment('stone', 120.0, supported_by=[parapet_ids[k]]):
            with p.placed(Matrix.Rotation(ang, 4, 'Y')):
                _block(p, 0.0, r_out - 0.10, 3.64, 4.12, 0.82, 0.34, 'skin', bevel=0.015, ao=0.05)
                _block(p, 0.0, r_out - 0.10, 4.12, 4.20, 0.88, 0.40, 'primary', bevel=0.01, ao=0.10)


# ==========================================================================
# 2. VILLAGE HALF-TIMBERED BUILDING DESTRUCTIBLES (5 modules)
# ==========================================================================

def dest_village_timber_wall(db: DestructibleBuilder):
    """4.0 m x 2.40 m half-timbered wattle-and-daub wall on stone plinth (15 fragments)."""
    p = db.part

    # 3 ground-anchored stone plinth sections (y = 0..0.48)
    plinths = []
    for x, w in ((-1.33, 1.32), (0.0, 1.32), (1.33, 1.32)):
        with db.fragment('stone', 220.0, supported_by=()) as bid:
            _block(p, x, 0.0, 0.0, 0.48, w, 0.36, 'primary', bevel=0.015, ao=-0.06)
            plinths.append(bid)

    # 4 vertical heavy oak timber posts (y = 0.48..2.22)
    post_xs = (-1.88, -0.64, 0.64, 1.88)
    posts = []
    for i, px in enumerate(post_xs):
        sup = plinths[0] if i == 0 else (plinths[2] if i == 3 else plinths[1])
        with db.fragment('timber', 150.0, supported_by=[sup]) as pid:
            _block(p, px, 0.0, 0.48, 2.22, 0.20, 0.34, 'secondary', bevel=0.01, ao=-0.02)
            posts.append(pid)

    # 3 lower plaster/wattle infill panels + horizontal mid rail (y = 0.48..1.34)
    low_panels = []
    for i, (cx, w) in enumerate(((-1.26, 1.04), (0.0, 1.08), (1.26, 1.04))):
        with db.fragment('wood', 85.0, supported_by=[plinths[i], posts[i], posts[i + 1]],
                         navmesh_region=f'village_wall_breach_{i}') as lid:
            _block(p, cx, 0.0, 0.48, 1.28, w, 0.24, 'skin', ao=0.02)
            _block(p, cx, 0.0, 1.24, 1.36, w + 0.04, 0.30, 'secondary', bevel=0.008)
            low_panels.append(lid)

    # 3 upper plaster + diagonal timber brace bays (y = 1.36..2.22)
    up_panels = []
    for i, (cx, w) in enumerate(((-1.26, 1.04), (0.0, 1.08), (1.26, 1.04))):
        with db.fragment('wood', 80.0, supported_by=[low_panels[i], posts[i], posts[i + 1]]) as uid:
            _block(p, cx, 0.0, 1.36, 2.22, w, 0.24, 'skin', ao=0.04)
            # Diagonal half-timber X/chevron brace on both faces
            for sz in (-0.13, 0.13):
                p.prism((cx - w * 0.42, 1.40, sz), (cx + w * 0.42, 2.16, sz), 0.042, 0.042, 4, 'secondary', up=Z)
                if i == 1:
                    p.prism((cx + w * 0.42, 1.40, sz), (cx - w * 0.42, 2.16, sz), 0.042, 0.042, 4, 'secondary', up=Z)
            up_panels.append(uid)

    # 2 top oak wall-plate header beams (y = 2.22..2.40)
    with db.fragment('timber', 140.0, supported_by=[posts[0], posts[1], posts[2]]):
        _block(p, -1.0, 0.0, 2.22, 2.40, 2.00, 0.36, 'secondary', bevel=0.012, ao=0.04)
    with db.fragment('timber', 140.0, supported_by=[posts[1], posts[2], posts[3]]):
        _block(p, 1.0, 0.0, 2.22, 2.40, 2.00, 0.36, 'secondary', bevel=0.012, ao=0.04)


def dest_village_wall_door(db: DestructibleBuilder):
    """4.0 m x 2.40 m half-timbered cottage doorway with breakable upper/lower Dutch door (15 fragments)."""
    p = db.part

    # 2 flanking stone plinths (clear 1.04 m center doorway)
    with db.fragment('stone', 220.0, supported_by=()) as pl_l:
        _block(p, -1.26, 0.0, 0.0, 0.46, 1.46, 0.36, 'primary', bevel=0.015, ao=-0.06)
    with db.fragment('stone', 220.0, supported_by=()) as pl_r:
        _block(p, 1.26, 0.0, 0.0, 0.46, 1.46, 0.36, 'primary', bevel=0.015, ao=-0.06)

    # 4 vertical timber posts (outer + doorway jambs)
    with db.fragment('timber', 150.0, supported_by=[pl_l]) as p_ol:
        _block(p, -1.88, 0.0, 0.46, 2.22, 0.20, 0.34, 'secondary', bevel=0.01)
    with db.fragment('timber', 160.0, supported_by=[pl_l]) as p_jl:
        _block(p, -0.60, 0.0, 0.0, 2.22, 0.18, 0.34, 'secondary', bevel=0.01)
    with db.fragment('timber', 160.0, supported_by=[pl_r]) as p_jr:
        _block(p, 0.60, 0.0, 0.0, 2.22, 0.18, 0.34, 'secondary', bevel=0.01)
    with db.fragment('timber', 150.0, supported_by=[pl_r]) as p_or:
        _block(p, 1.88, 0.0, 0.46, 2.22, 0.20, 0.34, 'secondary', bevel=0.01)

    # 4 flanking plaster/timber infill bays (left lower/upper, right lower/upper)
    with db.fragment('wood', 85.0, supported_by=[pl_l, p_ol, p_jl]) as lw_l:
        _block(p, -1.24, 0.0, 0.46, 1.28, 1.10, 0.24, 'skin', ao=0.02)
        _block(p, -1.24, 0.0, 1.24, 1.36, 1.12, 0.30, 'secondary')
    with db.fragment('wood', 85.0, supported_by=[pl_r, p_jr, p_or]) as lw_r:
        _block(p, 1.24, 0.0, 0.46, 1.28, 1.10, 0.24, 'skin', ao=0.02)
        _block(p, 1.24, 0.0, 1.24, 1.36, 1.12, 0.30, 'secondary')
    with db.fragment('wood', 80.0, supported_by=[lw_l, p_ol, p_jl]):
        _block(p, -1.24, 0.0, 1.36, 2.22, 1.10, 0.24, 'skin', ao=0.04)
        for sz in (-0.13, 0.13):
            p.prism((-1.72, 1.40, sz), (-0.76, 2.16, sz), 0.04, 0.04, 4, 'secondary', up=Z)
    with db.fragment('wood', 80.0, supported_by=[lw_r, p_jr, p_or]):
        _block(p, 1.24, 0.0, 1.36, 2.22, 1.10, 0.24, 'skin', ao=0.04)
        for sz in (-0.13, 0.13):
            p.prism((1.72, 1.40, sz), (0.76, 2.16, sz), 0.04, 0.04, 4, 'secondary', up=Z)

    # 2 breakable planked Dutch door leaves (lower + upper, navmesh breach)
    with db.fragment('wood', 75.0, supported_by=[p_jl, p_jr], navmesh_region='village_door') as d_bot:
        _block(p, 0.0, 0.0, 0.02, 1.04, 1.02, 0.09, 'primary', bevel=0.008, ao=-0.02)
        _block(p, 0.0, 0.0, 0.34, 0.42, 0.98, 0.12, 'metal')
    with db.fragment('wood', 75.0, supported_by=[d_bot, p_jl, p_jr], navmesh_region='village_door'):
        _block(p, 0.0, 0.0, 1.06, 2.08, 1.02, 0.09, 'primary', bevel=0.008, ao=0.03)
        _block(p, 0.0, 0.0, 1.66, 1.74, 0.98, 0.12, 'metal')
        _block(p, 0.34, 0.06, 1.18, 1.30, 0.06, 0.06, 'metal', ao=0.08)

    # 3 top lintel & wall plate sections (y = 2.08..2.40)
    with db.fragment('timber', 140.0, supported_by=[p_ol, p_jl]):
        _block(p, -1.26, 0.0, 2.22, 2.40, 1.48, 0.36, 'secondary', bevel=0.012)
    with db.fragment('timber', 150.0, supported_by=[p_jl, p_jr]):
        _block(p, 0.0, 0.0, 2.08, 2.40, 1.24, 0.36, 'secondary', bevel=0.012, ao=0.04)
        # Small pentice rain hood over door
        _block(p, 0.0, 0.24, 2.16, 2.24, 1.28, 0.26, 'accent', bevel=0.01, ao=0.06)
    with db.fragment('timber', 140.0, supported_by=[p_jr, p_or]):
        _block(p, 1.26, 0.0, 2.22, 2.40, 1.48, 0.36, 'secondary', bevel=0.012)


def dest_village_wall_window(db: DestructibleBuilder):
    """4.0 m x 2.40 m half-timbered wall with breakable leaded window & twin shutters (15 fragments)."""
    p = db.part

    # 3 stone plinths
    plinths = []
    for x, w in ((-1.33, 1.32), (0.0, 1.32), (1.33, 1.32)):
        with db.fragment('stone', 220.0, supported_by=()) as bid:
            _block(p, x, 0.0, 0.0, 0.46, w, 0.36, 'primary', bevel=0.015, ao=-0.06)
            plinths.append(bid)

    # 4 vertical timber posts
    posts = []
    for i, px in enumerate((-1.88, -0.64, 0.64, 1.88)):
        sup = plinths[0] if i == 0 else (plinths[2] if i == 3 else plinths[1])
        with db.fragment('timber', 150.0, supported_by=[sup]) as pid:
            _block(p, px, 0.0, 0.46, 2.22, 0.20, 0.34, 'secondary', bevel=0.01)
            posts.append(pid)

    # 3 lower infill panels (center carries the window sill & planter box)
    with db.fragment('wood', 85.0, supported_by=[plinths[0], posts[0], posts[1]]) as lw_l:
        _block(p, -1.26, 0.0, 0.46, 1.32, 1.06, 0.24, 'skin', ao=0.02)
    with db.fragment('wood', 90.0, supported_by=[plinths[1], posts[1], posts[2]]) as lw_c:
        _block(p, 0.0, 0.0, 0.46, 0.98, 1.08, 0.26, 'skin', ao=0.02)
        _block(p, 0.0, 0.04, 0.96, 1.06, 1.18, 0.36, 'primary', bevel=0.01, ao=0.06)
    with db.fragment('wood', 85.0, supported_by=[plinths[2], posts[2], posts[3]]) as lw_r:
        _block(p, 1.26, 0.0, 0.46, 1.32, 1.06, 0.24, 'skin', ao=0.02)

    # 2 flanking upper braced panels
    with db.fragment('wood', 80.0, supported_by=[lw_l, posts[0], posts[1]]):
        _block(p, -1.26, 0.0, 1.32, 2.22, 1.06, 0.24, 'skin', ao=0.04)
        for sz in (-0.13, 0.13):
            p.prism((-1.72, 1.36, sz), (-0.80, 2.16, sz), 0.04, 0.04, 4, 'secondary', up=Z)
    with db.fragment('wood', 80.0, supported_by=[lw_r, posts[2], posts[3]]):
        _block(p, 1.26, 0.0, 1.32, 2.22, 1.06, 0.24, 'skin', ao=0.04)
        for sz in (-0.13, 0.13):
            p.prism((1.72, 1.36, sz), (0.80, 2.16, sz), 0.04, 0.04, 4, 'secondary', up=Z)

    # 2 breakable window panes + open painted wooden shutters (vaultable opening)
    with db.fragment('wood', 45.0, supported_by=[lw_c, posts[1]], navmesh_region='village_window'):
        _block(p, -0.26, 0.0, 1.06, 1.96, 0.50, 0.06, 'eye', ao=0.14)
        _block(p, -0.26, 0.0, 1.50, 1.54, 0.50, 0.09, 'secondary')
        _block(p, -0.66, 0.18, 1.08, 1.94, 0.34, 0.05, 'accent', bevel=0.008, ao=0.04)
    with db.fragment('wood', 45.0, supported_by=[lw_c, posts[2]], navmesh_region='village_window'):
        _block(p, 0.26, 0.0, 1.06, 1.96, 0.50, 0.06, 'eye', ao=0.14)
        _block(p, 0.26, 0.0, 1.50, 1.54, 0.50, 0.09, 'secondary')
        _block(p, 0.66, 0.18, 1.08, 1.94, 0.34, 0.05, 'accent', bevel=0.008, ao=0.04)

    # 1 top wall plate spanning full width (y = 1.98..2.40)
    with db.fragment('timber', 150.0, supported_by=[posts[0], posts[1], posts[2], posts[3]]):
        _block(p, 0.0, 0.0, 1.98, 2.22, 1.12, 0.28, 'skin', ao=0.02)
        _block(p, 0.0, 0.0, 2.22, 2.40, 4.00, 0.36, 'secondary', bevel=0.012, ao=0.04)


def dest_village_floor_bay(db: DestructibleBuilder):
    """4.0 m x 0.24 m x 4.0 m breachable timber-joisted upper floor deck (16 fragments)."""
    p = db.part

    # 4 perimeter structural oak bearer beams (ground/wall-plate anchored)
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

    # 12 breachable planked floor panels in a 3x4 grid (x in 3 cols, z in 4 rows)
    b_south, b_north, b_west, b_east = bearers
    col_xs = (-1.14, 0.0, 1.14)
    row_zs = (-1.29, -0.43, 0.43, 1.29)
    panel_grid: dict[tuple[int, int], int] = {}

    # First pass: perimeter-adjacent panels supported by bearers, center panels supported by neighbors
    order = [
        (0, 0), (1, 0), (2, 0),
        (0, 3), (1, 3), (2, 3),
        (0, 1), (2, 1), (0, 2), (2, 2),
        (1, 1), (1, 2),
    ]
    for ci, ri in order:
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
            # Inner center panels span across joists from left/right/south/north neighbors
            for nci, nri in ((ci - 1, ri), (ci + 1, ri), (ci, ri - 1), (ci, ri + 1)):
                if (nci, nri) in panel_grid:
                    sups.append(panel_grid[(nci, nri)])
        cx, cz = col_xs[ci], row_zs[ri]
        with db.fragment('wood', 85.0, supported_by=sups, navmesh_region=f'floor_bay_{ci}_{ri}') as pid:
            # Under-joist + 3 chamfered floor planks per panel
            _block(p, cx, cz, 0.02, 0.14, 1.12, 0.12, 'secondary', ao=-0.10)
            for k in range(3):
                pz = cz + (k - 1) * 0.28
                _block(p, cx, pz, 0.14, 0.24, 1.12, 0.26, 'primary', bevel=0.008, ao=0.03 * ((k + ci) % 3) - 0.02)
            panel_grid[(ci, ri)] = pid


def dest_village_roof_bay(db: DestructibleBuilder):
    """4.0 m x 1.50 m x 4.0 m pitched medieval shingled gable roof bay (16 fragments)."""
    p = db.part

    # 2 eaves wall-plate purlins + 2 gable A-frame timber trusses (4 anchored structural bones)
    with db.fragment('timber', 180.0, supported_by=()) as eave_l:
        _block(p, -1.90, 0.0, 0.0, 0.18, 0.20, 4.00, 'secondary', bevel=0.01, ao=-0.06)
    with db.fragment('timber', 180.0, supported_by=()) as eave_r:
        _block(p, 1.90, 0.0, 0.0, 0.18, 0.20, 4.00, 'secondary', bevel=0.01, ao=-0.06)
    with db.fragment('timber', 190.0, supported_by=[eave_l, eave_r]) as truss_s:
        _block(p, 0.0, -1.86, 0.0, 0.18, 3.80, 0.18, 'secondary')
        p.prism((-1.88, 0.14, -1.86), (0.0, 1.44, -1.86), 0.08, 0.08, 4, 'secondary', up=Z)
        p.prism((1.88, 0.14, -1.86), (0.0, 1.44, -1.86), 0.08, 0.08, 4, 'secondary', up=Z)
        _block(p, 0.0, -1.86, 0.18, 1.38, 0.16, 0.14, 'secondary')
    with db.fragment('timber', 190.0, supported_by=[eave_l, eave_r]) as truss_n:
        _block(p, 0.0, 1.86, 0.0, 0.18, 3.80, 0.18, 'secondary')
        p.prism((-1.88, 0.14, 1.86), (0.0, 1.44, 1.86), 0.08, 0.08, 4, 'secondary', up=Z)
        p.prism((1.88, 0.14, 1.86), (0.0, 1.44, 1.86), 0.08, 0.08, 4, 'secondary', up=Z)
        _block(p, 0.0, 1.86, 0.18, 1.38, 0.16, 0.14, 'secondary')

    # 12 shingled roof slope panels: 2 slopes (left -X, right +X) x 3 Z-bays x 2 tiers (lower eave, upper ridge)
    slope_angle = math.atan2(1.30, 1.98)
    slope_len = math.hypot(1.98, 1.30)
    z_bays = (-1.33, 0.0, 1.33)
    for side in (-1, 1):
        eave_sup = eave_l if side < 0 else eave_r
        for zi, cz in enumerate(z_bays):
            truss_sups = [truss_s] if zi == 0 else ([truss_n] if zi == 2 else [truss_s, truss_n])
            # Lower slope course
            with db.fragment('wood', 75.0, supported_by=[eave_sup, *truss_sups]) as low_s:
                cx = side * 1.50
                cy = 0.48
                rot = Matrix.Rotation(-side * slope_angle, 4, 'Z')
                with p.placed(Matrix.Translation(V(cx, cy, cz)) @ rot):
                    p.box(V(0, 0, 0), (slope_len * 0.52, 0.10, 1.32), 'primary', bevel=0.01, ao=-0.02)
                    for r in (-0.28, 0.22):
                        p.box(V(r, 0.06, 0), (0.46, 0.04, 1.30), 'accent', bevel=0.008, ao=0.04)
            # Upper ridge slope course
            with db.fragment('wood', 70.0, supported_by=[low_s, *truss_sups]):
                cx = side * 0.52
                cy = 1.12
                rot = Matrix.Rotation(-side * slope_angle, 4, 'Z')
                with p.placed(Matrix.Translation(V(cx, cy, cz)) @ rot):
                    p.box(V(0, 0, 0), (slope_len * 0.52, 0.10, 1.32), 'primary', bevel=0.01, ao=0.03)
                    for r in (-0.24, 0.24):
                        p.box(V(r, 0.06, 0), (0.46, 0.04, 1.30), 'accent', bevel=0.008, ao=0.08)
                # Ridge cap segment
                _block(p, side * 0.06, cz, 1.40, 1.52, 0.16, 1.32, 'secondary', bevel=0.01, ao=0.08)


# ==========================================================================
# 3. FIELD FORTIFICATION & BRIDGE DESTRUCTIBLES (2 modules)
# ==========================================================================

def dest_palisade_wall(db: DestructibleBuilder):
    """4.0 m x 2.40 m sharpened log palisade wall with earth berm & rear firing step (16 fragments)."""
    p = db.part
    xs = (-1.50, -0.50, 0.50, 1.50)

    # 4 ground-anchored earth-and-log sill berms (y = 0..0.46)
    berms = []
    for x in xs:
        with db.fragment('wood', 180.0, supported_by=()) as bid:
            _block(p, x, 0.0, 0.0, 0.38, 0.98, 0.54, 'secondary', bevel=0.025, taper=0.88, ao=-0.10)
            berms.append(bid)

    # 8 sharpened upright palisade timber stakes (2 pairs per bay, y = 0.24..2.40)
    stakes = []
    for i, bx in enumerate(xs):
        for j, dx in enumerate((-0.24, 0.24)):
            sx = bx + dx
            h_var = 2.38 if (i + j) % 2 == 0 else 2.26
            with db.fragment('timber', 110.0, supported_by=[berms[i]], navmesh_region=f'palisade_gap_{i}') as sid:
                for lx in (-0.11, 0.11):
                    p.lathe(
                        [(0.115, 0.22), (0.110, h_var - 0.34), (0.095, h_var - 0.28)],
                        6, 'primary', center=(sx + lx, 0, 0.04),
                        cap_start=True, tip_end=V(sx + lx, h_var, 0.04),
                        band_ao=[-0.04, 0.02],
                    )
                # Horizontal front iron-pegged ledger tie
                _block(p, sx, 0.16, 1.48, 1.62, 0.48, 0.08, 'secondary', ao=-0.02)
                _block(p, sx, 0.19, 1.52, 1.58, 0.08, 0.04, 'metal', ao=0.06)
                stakes.append(sid)

    # 4 rear timber firing-step banquettes (y = 0.0..0.82 on -Z defender side)
    for i, bx in enumerate(xs):
        with db.fragment('wood', 95.0, supported_by=[berms[i], stakes[i * 2], stakes[i * 2 + 1]]):
            _block(p, bx, -0.34, 0.68, 0.80, 0.96, 0.44, 'primary', bevel=0.01, ao=0.03)
            for dx in (-0.38, 0.38):
                _block(p, bx + dx, -0.44, 0.0, 0.68, 0.12, 0.12, 'secondary', ao=-0.06)


def dest_bridge_parapet(db: DestructibleBuilder):
    """4.0 m x 1.25 m dressed stone bridge parapet with curb piers & weathered coping (14 fragments)."""
    p = db.part

    # 3 ground-anchored bridge curb/buttress pier bases (x = -1.72, 0.0, 1.72)
    pier_xs = (-1.72, 0.0, 1.72)
    piers = []
    for px in pier_xs:
        with db.fragment('stone', 260.0, supported_by=()) as pid:
            _block(p, px, 0.0, 0.0, 0.66, 0.56, 0.52, 'primary', bevel=0.02, ao=-0.06)
            piers.append(pid)

    # 4 lower stone parapet wall panels between piers (y = 0..0.64)
    low_xs = (-1.14, -0.58, 0.58, 1.14)
    lows = []
    for i, lx in enumerate(low_xs):
        with db.fragment('stone', 190.0, supported_by=()) as lid:
            _block(p, lx, 0.0, 0.0, 0.22, 0.56, 0.48, 'primary', bevel=0.015, ao=-0.08)
            _block(p, lx, 0.0, 0.22, 0.64, 0.56, 0.40, 'skin', bevel=0.012, ao=-0.02)
            lows.append(lid)

    # 4 upper parapet wall & coping stone blocks (y = 0.64..1.10)
    for i, lx in enumerate(low_xs):
        p_near = piers[0] if i == 0 else (piers[2] if i == 3 else piers[1])
        with db.fragment('stone', 140.0, supported_by=[lows[i], p_near]):
            _block(p, lx, 0.0, 0.64, 1.00, 0.56, 0.38, 'skin', bevel=0.012, ao=0.03)
            _block(p, lx, 0.0, 1.00, 1.10, 0.58, 0.44, 'primary', bevel=0.012, ao=0.08)

    # 3 upper pier shafts & pyramidal stone cap finials (y = 0.66..1.26)
    for i, px in enumerate(pier_xs):
        with db.fragment('stone', 160.0, supported_by=[piers[i]]):
            _block(p, px, 0.0, 0.66, 1.12, 0.52, 0.48, 'skin', bevel=0.015, ao=0.03)
            _block(p, px, 0.0, 1.12, 1.26, 0.58, 0.54, 'primary', bevel=0.02, taper=0.72, ao=0.10)


# ==========================================================================
# 4. DESTRUCTIBLE TREES (2 modules: Oak & Pine)
# ==========================================================================

def dest_tree_oak(db: DestructibleBuilder):
    """~3.6 m faceted Chisel oak tree with stump, split trunk, boughs & 8 breakable crown clusters (14 fragments)."""
    p = db.part

    # 1. Ground-anchored gnarled root stump (y = 0..0.72)
    with db.fragment('timber', 240.0, supported_by=()) as stump:
        p.lathe([(0.34, 0.0), (0.24, 0.26), (0.19, 0.72)], 7, 'secondary', cap_start=True, cap_end=True,
                band_ao=[-0.10, -0.04])
        for k in range(4):
            a = k * math.tau / 4 + 0.35
            p.prism((0.14 * math.cos(a), 0.34, 0.14 * math.sin(a)),
                    (0.46 * math.cos(a), 0.02, 0.46 * math.sin(a)), 0.075, 0.025, 4, 'secondary', ao=-0.08)

    # 2. Lower trunk (y = 0.70..1.42)
    with db.fragment('timber', 170.0, supported_by=[stump]) as trunk_lo:
        p.lathe([(0.19, 0.70), (0.16, 1.42)], 7, 'primary', cap_start=True, cap_end=True, ao=-0.02)

    # 3. Upper trunk fork (y = 1.40..2.02)
    with db.fragment('timber', 140.0, supported_by=[trunk_lo]) as trunk_hi:
        p.lathe([(0.16, 1.40), (0.14, 1.78), (0.11, 2.02)], 6, 'primary', cap_start=True, cap_end=True, ao=0.02)

    # 4..6. Three main oak boughs radiating out from upper trunk
    boughs = []
    for bx, by, bz in ((-0.68, 2.24, 0.30), (0.66, 2.30, 0.24), (0.04, 2.28, -0.68)):
        with db.fragment('timber', 95.0, supported_by=[trunk_hi]) as bid:
            p.tube([V(0, 1.66, 0), V(bx * 0.55, (1.66 + by) * 0.5, bz * 0.55), V(bx, by, bz)],
                   [0.095, 0.068, 0.042], 5, 'primary', up=Y, cap_start=True, cap_end=True, ao=-0.02)
            boughs.append(bid)

    # 7..10. Four lower canopy foliage clusters (geodesic icosahedral faceted clusters)
    low_crowns = []
    lower_specs = (
        (-0.82, 2.48, 0.34, 0.62, boughs[0], 11),
        (0.80, 2.52, 0.28, 0.60, boughs[1], 23),
        (0.06, 2.50, -0.80, 0.62, boughs[2], 37),
        (-0.08, 2.46, 0.76, 0.56, trunk_hi, 51),
    )
    for cx, cy, cz, r, sup, seed in lower_specs:
        with db.fragment('foliage', 55.0, supported_by=[sup]) as cid:
            pk.faceted_foliage_cluster(p, [(cx, cy, cz, r, 0.78)], region='hair', seed=seed)
            low_crowns.append(cid)

    # 11..14. Four upper sunlit crown clusters
    upper_specs = (
        (-0.44, 3.04, 0.16, 0.60, [low_crowns[0], trunk_hi], 67),
        (0.46, 3.06, 0.12, 0.58, [low_crowns[1], trunk_hi], 79),
        (0.02, 3.08, -0.38, 0.56, [low_crowns[2], trunk_hi], 89),
        (0.0, 3.32, 0.04, 0.54, [low_crowns[0], low_crowns[1], low_crowns[2]], 101),
    )
    for cx, cy, cz, r, sups, seed in upper_specs:
        with db.fragment('foliage', 45.0, supported_by=sups):
            pk.faceted_foliage_cluster(p, [(cx, cy, cz, r, 0.80)], region='hair', seed=seed)


def dest_tree_pine(db: DestructibleBuilder):
    """~3.85 m faceted alpine pine tree with breakable trunk sections & needle whorls (14 fragments)."""
    p = db.part

    # 1. Ground-anchored flared pine root stump (y = 0..0.72)
    with db.fragment('timber', 220.0, supported_by=()) as stump:
        p.lathe([(0.24, 0.0), (0.16, 0.30), (0.13, 0.72)], 7, 'secondary', cap_start=True, cap_end=True, ao=-0.08)
        for k in range(5):
            a = k * math.tau / 5 + 0.2
            p.prism((0.10 * math.cos(a), 0.30, 0.10 * math.sin(a)),
                    (0.40 * math.cos(a), 0.02, 0.40 * math.sin(a)), 0.055, 0.018, 4, 'secondary', ao=-0.06)

    # 2..4. Three stacked trunk sections
    with db.fragment('timber', 150.0, supported_by=[stump]) as tr1:
        p.lathe([(0.13, 0.70), (0.105, 1.58)], 7, 'secondary', cap_start=True, cap_end=True, ao=-0.02)
    with db.fragment('timber', 120.0, supported_by=[tr1]) as tr2:
        p.lathe([(0.105, 1.56), (0.075, 2.48)], 6, 'secondary', cap_start=True, cap_end=True, ao=0.0)
    with db.fragment('timber', 90.0, supported_by=[tr2]) as tr3:
        p.lathe([(0.075, 2.46), (0.04, 3.22)], 6, 'secondary', cap_start=True, cap_end=True, ao=0.04)

    def _bough_sector(y_base, radius, height, a_start, a_span, reg, ao_val):
        """Author a crisp 3-frond drooping pine bough sector."""
        for k in range(3):
            ang = a_start + (k + 0.5) * a_span / 3.0
            radial = V(math.cos(ang), 0.0, math.sin(ang))
            across = V(-math.sin(ang), 0.0, math.cos(ang))
            root = V(0.0, y_base + 0.05 * (k % 2), 0.0)
            mid = root + radial * (radius * 0.52)
            tip = root + radial * radius - Y * (0.14 + 0.04 * (k % 2))
            wing = across * (radius * 0.34)
            p.loft(
                [[root - radial * 0.04, mid + wing, tip, mid - wing]],
                reg if k != 1 else 'hair',
                tip_start=mid - Y * 0.10,
                tip_end=root + radial * (radius * 0.24) + Y * height,
                ao=ao_val + 0.02 * k,
            )

    # 5..8. Four lower needle whorl quadrants (around tr1, y = 0.88..1.55)
    for q in range(4):
        with db.fragment('foliage', 50.0, supported_by=[tr1]):
            _bough_sector(0.86, 1.08, 0.54, q * math.pi * 0.5, math.pi * 0.5, 'primary', -0.02)
            _bough_sector(1.26, 0.94, 0.48, q * math.pi * 0.5 + 0.22, math.pi * 0.5, 'hair', 0.01)

    # 9..12. Four mid needle whorl quadrants (around tr2, y = 1.66..2.44)
    for q in range(4):
        with db.fragment('foliage', 45.0, supported_by=[tr2]):
            _bough_sector(1.68, 0.80, 0.44, q * math.pi * 0.5 + 0.10, math.pi * 0.5, 'hair', 0.03)
            _bough_sector(2.08, 0.64, 0.40, q * math.pi * 0.5 + 0.32, math.pi * 0.5, 'primary', 0.05)

    # 13..14. Upper crown whorl + pointed alpine leader spire (around tr3, y = 2.48..3.85)
    with db.fragment('foliage', 40.0, supported_by=[tr3]) as crown_lo:
        _bough_sector(2.50, 0.48, 0.38, 0.0, math.pi, 'hair', 0.06)
        _bough_sector(2.50, 0.48, 0.38, math.pi, math.pi, 'primary', 0.06)
    with db.fragment('foliage', 35.0, supported_by=[tr3, crown_lo]):
        p.lathe([(0.34, 2.86), (0.28, 3.06), (0.16, 3.44)], 6, 'hair',
                cap_start=True, tip_end=V(0.0, 3.84, 0.0),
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
