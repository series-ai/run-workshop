"""5 BattleBit 80.lv-style bone-per-fragment destructible Space Saucers & Space Station parts (`run-chisel-space`).

Each compiles to ONE single-draw-call SkinnedMesh GLB (`props/dest_*.glb`) with 14..16 rigid fragment
bones + sibling `.fragments.json` with exact AABBs, physically contacting support DAG edges (<= 0.08m),
and navmesh breach IDs so players can blow up UFO saucers and space station modules into chunks!
"""

from __future__ import annotations

import math
from mathutils import Matrix

from destructible_kit import DestructibleBuilder
import polykit as pk
from polykit import V, X, Y, Z


def _block(p, x, z, y0, y1, w, d, region, **opts):
    p.box(V(x, (y0 + y1) * 0.5, z), (w, y1 - y0, d), region, **opts)


# ==========================================================================
# 1. DESTRUCTIBLE ALIEN UFO SAUCER (16 fragments)
# ==========================================================================

def dest_space_ufo_saucer(db: DestructibleBuilder):
    """Breakable landed Alien UFO Saucer broken into 16 hull, dome, landing-strut & reactor chunks."""
    p = db.part

    # 4 ground-anchored landing strut pads (y = 0.0..0.72)
    struts = []
    for i, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        with db.fragment('metal', 180.0, supported_by=()) as bid:
            _block(p, sx * 0.92, sz * 0.92, 0.0, 0.16, 0.54, 0.54, 'secondary', bevel=0.02, ao=-0.06)
            p.tube([V(sx * 0.92, 0.14, sz * 0.92), V(sx * 0.72, 0.74, sz * 0.72)], [0.11, 0.09], 5, 'metal', up=Y)
            struts.append(bid)

    # 4 lower saucer hull quadrants resting directly on landing struts (y = 0.68..1.16)
    lowers = []
    for i, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        with db.fragment('metal', 160.0, supported_by=[struts[i]]) as bid:
            _block(p, sx * 0.76, sz * 0.76, 0.68, 1.16, 1.48, 1.48, 'primary', bevel=0.04, taper=1.08, ao=0.02)
            _block(p, sx * 1.42, sz * 1.42, 0.96, 1.18, 0.42, 0.42, 'accent', bevel=0.02, ao=0.16)
            lowers.append(bid)

    # 4 upper saucer rim quadrants (y = 1.14..1.58)
    uppers = []
    for i, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        with db.fragment('metal', 140.0, supported_by=[lowers[i]]) as bid:
            _block(p, sx * 0.72, sz * 0.72, 1.14, 1.56, 1.42, 1.42, 'skin', bevel=0.05, taper=0.82, ao=0.06)
            uppers.append(bid)

    # Central glowing reactor core resting on all 4 lower quadrants
    with db.fragment('metal', 220.0, supported_by=lowers) as core_id:
        _block(p, 0.0, 0.0, 0.74, 1.62, 0.92, 0.92, 'accent', bevel=0.03, ao=0.18)

    # 2 breakable canopy glass dome halves resting on upper hull + core
    with db.fragment('glass', 90.0, supported_by=[uppers[0], uppers[1], core_id]) as dome_f:
        _block(p, 0.0, 0.36, 1.54, 2.24, 1.38, 0.70, 'eye', bevel=0.06, taper=0.72, ao=0.22)
    with db.fragment('glass', 90.0, supported_by=[uppers[2], uppers[3], core_id]) as dome_b:
        _block(p, 0.0, -0.36, 1.54, 2.24, 1.38, 0.70, 'eye', bevel=0.06, taper=0.72, ao=0.22)

    # Top alien comm spire cap supported by both canopy halves
    with db.fragment('metal', 80.0, supported_by=[dome_f, dome_b]):
        _block(p, 0.0, 0.0, 2.22, 2.48, 0.56, 0.56, 'metal', bevel=0.03, taper=0.75, ao=0.12)
        p.tube([V(0, 2.46, 0), V(0, 2.92, 0)], [0.05, 0.025], 5, 'accent', up=Z, cap_end=True, ao=0.18)


# ==========================================================================
# 2. DESTRUCTIBLE SPACE STATION BULKHEAD WALL (16 fragments)
# ==========================================================================

def dest_space_station_wall(db: DestructibleBuilder):
    """4.0m x 3.2m breakable armored space-station bulkhead wall with reinforced viewports (16 fragments)."""
    p = db.part
    xs = (-1.50, -0.50, 0.50, 1.50)

    base_ids = []
    for i, x in enumerate(xs):
        with db.fragment('metal', 240.0, supported_by=(), navmesh_region=f'station_wall_low_{i}') as bid:
            _block(p, x, 0.0, 0.0, 0.80, 0.98, 0.74, 'secondary', bevel=0.02, ao=-0.06)
            _block(p, x, 0.36, 0.14, 0.68, 0.84, 0.08, 'primary', bevel=0.01, ao=0.02)
            base_ids.append(bid)

    mid_ids = []
    for i, x in enumerate(xs):
        mat = 'glass' if i in (1, 2) else 'metal'
        with db.fragment(mat, 140.0 if mat == 'glass' else 200.0, supported_by=[base_ids[i]],
                         navmesh_region=f'station_wall_mid_{i}') as bid:
            if mat == 'glass':
                _block(p, x, 0.0, 0.78, 1.92, 0.98, 0.42, 'eye', bevel=0.02, ao=0.20)
                _block(p, x, 0.0, 0.78, 0.92, 0.98, 0.62, 'metal', ao=0.06)
                _block(p, x, 0.0, 1.78, 1.92, 0.98, 0.62, 'metal', ao=0.06)
            else:
                _block(p, x, 0.0, 0.78, 1.92, 0.98, 0.64, 'skin', bevel=0.02, ao=0.04)
                _block(p, x, 0.32, 0.94, 1.76, 0.72, 0.08, 'accent', bevel=0.01, ao=0.08)
            mid_ids.append(bid)

    upper_ids = []
    for i, x in enumerate(xs):
        with db.fragment('metal', 180.0, supported_by=[mid_ids[i]]) as bid:
            _block(p, x, 0.0, 1.90, 2.66, 0.98, 0.66, 'skin', bevel=0.02, ao=0.04)
            upper_ids.append(bid)

    for i, x in enumerate(xs):
        with db.fragment('metal', 130.0, supported_by=[upper_ids[i]]):
            _block(p, x, 0.0, 2.64, 3.20, 0.98, 0.78, 'primary', bevel=0.025, ao=0.06)
            _block(p, x, 0.36, 2.80, 3.04, 0.72, 0.10, 'accent', ao=0.14)


# ==========================================================================
# 3. DESTRUCTIBLE SPACE STATION AIRLOCK (16 fragments)
# ==========================================================================

def dest_space_station_airlock(db: DestructibleBuilder):
    """4.0m x 3.2m breakable space-station airlock frame with twin blast door leaves (16 fragments)."""
    p = db.part

    with db.fragment('metal', 260.0, supported_by=()) as out_l:
        _block(p, -1.56, 0.0, 0.0, 1.04, 0.88, 0.82, 'secondary', bevel=0.02, ao=-0.06)
    with db.fragment('metal', 240.0, supported_by=()) as jmb_l:
        _block(p, -0.86, 0.0, 0.0, 1.04, 0.56, 0.78, 'primary', bevel=0.02, ao=0.0)
    with db.fragment('metal', 240.0, supported_by=()) as jmb_r:
        _block(p, 0.86, 0.0, 0.0, 1.04, 0.56, 0.78, 'primary', bevel=0.02, ao=0.0)
    with db.fragment('metal', 260.0, supported_by=()) as out_r:
        _block(p, 1.56, 0.0, 0.0, 1.04, 0.88, 0.82, 'secondary', bevel=0.02, ao=-0.06)

    with db.fragment('metal', 210.0, supported_by=[out_l]) as mid_ol:
        _block(p, -1.56, 0.0, 1.02, 2.16, 0.88, 0.74, 'skin', bevel=0.02, ao=0.04)
    with db.fragment('metal', 210.0, supported_by=[jmb_l]) as mid_jl:
        _block(p, -0.86, 0.0, 1.02, 2.16, 0.56, 0.76, 'metal', bevel=0.02, ao=0.06)
    with db.fragment('metal', 210.0, supported_by=[jmb_r]) as mid_jr:
        _block(p, 0.86, 0.0, 1.02, 2.16, 0.56, 0.76, 'metal', bevel=0.02, ao=0.06)
    with db.fragment('metal', 210.0, supported_by=[out_r]) as mid_or:
        _block(p, 1.56, 0.0, 1.02, 2.16, 0.88, 0.74, 'skin', bevel=0.02, ao=0.04)

    # Twin breakable blast door leaves with outer-jamb pivots & distinct navmesh IDs
    with db.fragment('metal', 130.0, supported_by=[jmb_l, mid_jl],
                     navmesh_region='airlock_leaf_left', pivot=(-0.56, 1.08, 0.0)):
        _block(p, -0.29, 0.0, 0.04, 2.12, 0.56, 0.22, 'accent', bevel=0.016, ao=0.08)
        _block(p, -0.29, 0.11, 1.18, 1.66, 0.34, 0.06, 'eye', ao=0.22)
    with db.fragment('metal', 130.0, supported_by=[jmb_r, mid_jr],
                     navmesh_region='airlock_leaf_right', pivot=(0.56, 1.08, 0.0)):
        _block(p, 0.29, 0.0, 0.04, 2.12, 0.56, 0.22, 'accent', bevel=0.016, ao=0.08)
        _block(p, 0.29, 0.11, 1.18, 1.66, 0.34, 0.06, 'eye', ao=0.22)

    with db.fragment('metal', 180.0, supported_by=[mid_ol, mid_jl]) as up_l:
        _block(p, -1.32, 0.0, 2.14, 2.74, 1.36, 0.78, 'skin', bevel=0.02)
    with db.fragment('metal', 200.0, supported_by=[mid_jl, mid_jr]) as up_c:
        _block(p, 0.0, 0.0, 2.14, 2.74, 1.32, 0.82, 'primary', bevel=0.02, ao=0.06)
        _block(p, 0.0, 0.41, 2.28, 2.58, 0.84, 0.08, 'eye', ao=0.22)
    with db.fragment('metal', 180.0, supported_by=[mid_jr, mid_or]) as up_r:
        _block(p, 1.32, 0.0, 2.14, 2.74, 1.36, 0.78, 'skin', bevel=0.02)

    for x, sup in ((-1.32, up_l), (0.0, up_c), (1.32, up_r)):
        with db.fragment('metal', 130.0, supported_by=[sup]):
            _block(p, x, 0.0, 2.72, 3.20, 1.28, 0.84, 'secondary', bevel=0.02, ao=0.04)


# ==========================================================================
# 4. DESTRUCTIBLE BUBBLE-DOME POD (16 fragments)
# ==========================================================================

def dest_space_dome_pod(db: DestructibleBuilder):
    """Breakable Bubble-Dome lunar base pod with 16 foundation, wall, glass dome & roof chunks."""
    p = db.part

    foundations = []
    for sx, sz in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
        with db.fragment('metal', 220.0, supported_by=()) as bid:
            _block(p, sx * 0.74, sz * 0.74, 0.0, 0.44, 1.44, 1.44, 'secondary', bevel=0.03, ao=-0.06)
            foundations.append(bid)

    walls = []
    for i, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        with db.fragment('metal', 170.0, supported_by=[foundations[i]]) as bid:
            _block(p, sx * 0.70, sz * 0.70, 0.42, 1.18, 1.38, 1.38, 'skin', bevel=0.05, ao=0.06)
            walls.append(bid)

    domes = []
    for i, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        with db.fragment('glass', 95.0, supported_by=[walls[i]]) as bid:
            _block(p, sx * 0.56, sz * 0.56, 1.16, 1.94, 1.12, 1.12, 'eye', bevel=0.06, taper=0.72, ao=0.20)
            domes.append(bid)

    # Front airlock vestibule + hatch (supported by front foundations/walls)
    with db.fragment('metal', 140.0, supported_by=[foundations[0], foundations[1]]) as vest:
        _block(p, 0.0, 1.62, 0.0, 1.14, 1.16, 0.44, 'primary', bevel=0.04, ao=0.04)
    with db.fragment('metal', 100.0, supported_by=[vest], navmesh_region='dome_airlock_hatch', pivot=(-0.44, 0.58, 1.84)):
        _block(p, 0.0, 1.84, 0.14, 1.04, 0.82, 0.12, 'accent', bevel=0.02, ao=0.10)

    # Crown cap + comms beacon on top of all 4 dome quadrants
    with db.fragment('metal', 120.0, supported_by=domes) as cap:
        _block(p, 0.0, 0.0, 1.92, 2.24, 1.16, 1.16, 'accent', bevel=0.04, taper=0.78, ao=0.10)
    with db.fragment('metal', 80.0, supported_by=[cap]):
        p.tube([V(0, 2.22, 0), V(0, 2.86, 0)], [0.06, 0.035], 6, 'metal', up=Z, cap_end=True)
        p.box(V(0, 2.94, 0), (0.20, 0.20, 0.20), 'eye', bevel=0.04, ao=0.26)


# ==========================================================================
# 5. DESTRUCTIBLE ALIEN PLASMA PYLON (14 fragments)
# ==========================================================================

def dest_space_turret_pylon(db: DestructibleBuilder):
    """Breakable Alien Plasma Pylon tower with base anchor fins, energy rings & crystal spire (14 fragments)."""
    p = db.part

    # 4 ground-anchored base fins
    bases = []
    for sx, sz in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
        with db.fragment('metal', 200.0, supported_by=()) as bid:
            _block(p, sx * 0.36, sz * 0.36, 0.0, 0.64, 0.68, 0.68, 'secondary', bevel=0.03, taper=0.82, ao=-0.06)
            bases.append(bid)

    # 4 lower armored shaft quarters
    lowers = []
    for i, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        with db.fragment('metal', 165.0, supported_by=[bases[i]]) as bid:
            _block(p, sx * 0.26, sz * 0.26, 0.62, 1.54, 0.50, 0.50, 'primary', bevel=0.02, ao=0.02)
            lowers.append(bid)

    # 4 upper conduit collar quarters
    uppers = []
    for i, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        with db.fragment('metal', 145.0, supported_by=[lowers[i]]) as bid:
            _block(p, sx * 0.26, sz * 0.26, 1.52, 2.34, 0.52, 0.52, 'metal', bevel=0.02, ao=0.08)
            _block(p, sx * 0.44, sz * 0.44, 1.78, 2.08, 0.18, 0.18, 'accent', bevel=0.02, ao=0.18)
            uppers.append(bid)

    # 2 glowing plasma crystal emitter halves at apex
    with db.fragment('glass', 90.0, supported_by=[uppers[0], uppers[1]]):
        _block(p, 0.0, 0.20, 2.32, 3.16, 0.64, 0.36, 'eye', bevel=0.04, taper=0.45, ao=0.26)
    with db.fragment('glass', 90.0, supported_by=[uppers[2], uppers[3]]):
        _block(p, 0.0, -0.20, 2.32, 3.16, 0.64, 0.36, 'eye', bevel=0.04, taper=0.45, ao=0.26)


SPACE_DESTRUCTIBLE_PROPS = [
    (dest_space_ufo_saucer, 'Destructible Alien Saucer'),
    (dest_space_station_wall, 'Destructible Station Bulkhead'),
    (dest_space_station_airlock, 'Destructible Station Airlock'),
    (dest_space_dome_pod, 'Destructible Bubble-Dome Pod'),
    (dest_space_turret_pylon, 'Destructible Alien Plasma Pylon'),
]
