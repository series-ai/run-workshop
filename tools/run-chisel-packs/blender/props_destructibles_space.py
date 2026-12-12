"""Five bone-per-fragment destructible props for `run-chisel-space`: a saucer, station walls, a dome pod, and a pylon.

Each one compiles to one SkinnedMesh GLB (`props/dest_*.glb`) with 14..20 rigid fragment bones and a
sibling `.fragments.json` file. That file holds the fragment bounds, the support graph, and the
navmesh breach IDs. Each support edge joins two fragments that touch (gap <= 0.08 m).

The round props use `softkit.sector`: each fragment is a wedge of a turned section, so the full prop
reads as a disc, a dome, or a tower, and each fragment still is one closed chunk.
"""

from __future__ import annotations

import math
from mathutils import Matrix

from destructible_kit import DestructibleBuilder
import polykit as pk
from polykit import V, X, Y, Z
from softkit import aim, crystal, orb, pillow, porthole, sector, torus


def _block(p, x, z, y0, y1, w, d, region, **opts):
    p.box(V(x, (y0 + y1) * 0.5, z), (w, y1 - y0, d), region, **opts)


QUADRANTS = tuple(math.radians(90.0 * k) for k in range(4))
QUARTER = math.radians(90.0)


def _on_ring(radius, y, angle):
    return V(math.cos(angle) * radius, y, math.sin(angle) * radius)


# ==========================================================================
# 1. DESTRUCTIBLE ALIEN UFO SAUCER (20 fragments)
# ==========================================================================

def dest_space_ufo_saucer(db: DestructibleBuilder):
    """Landed alien saucer: a 16-sided disc hull in wedge fragments, a glass dome in two halves, and four struts."""
    p = db.part
    wedge = math.radians(45.0)

    # 4 landing struts at the diagonals. These are the ground anchors.
    struts = []
    for k in range(4):
        angle = math.radians(45.0 + 90.0 * k)
        with db.fragment('metal', 180.0, supported_by=()) as bid:
            foot = _on_ring(1.36, 0.0, angle)
            p.lathe([(0.26, 0.0), (0.26, 0.07), (0.15, 0.15)], 8, 'secondary', center=(foot.x, 0, foot.z), cap_start=True,
                    cap_end=True, ao=-0.06)
            p.tube([_on_ring(1.36, 0.12, angle), _on_ring(1.02, 0.78, angle)], [0.10, 0.08], 6, 'metal', up=Y, ao=0.04)
            p.lathe([(0.12, 0.34), (0.15, 0.40), (0.12, 0.46)], 6, 'accent', center=(_on_ring(1.23, 0, angle).x, 0, _on_ring(1.23, 0, angle).z),
                    ao=0.16)
            struts.append(bid)

    # 8 lower hull wedges (45 degrees each). The diagonal wedges sit on the struts.
    lower_section = [(0.50, 0.70), (1.10, 0.74), (1.70, 1.04), (1.70, 1.16), (0.50, 1.16)]
    rim_section = [(1.68, 1.02), (1.80, 1.07), (1.80, 1.15), (1.68, 1.17)]
    lowers = [0] * 8
    for i in (1, 3, 5, 7, 0, 2, 4, 6):
        centre = i * wedge
        supports = [struts[(i - 1) // 2]] if i % 2 else [lowers[(i - 1) % 8], lowers[(i + 1) % 8]]
        with db.fragment('metal', 160.0, supported_by=supports) as bid:
            sector(p, centre - wedge / 2, centre + wedge / 2, lower_section, 'primary', ao=0.02)
            sector(p, centre - wedge / 2, centre + wedge / 2, rim_section, 'metal', ao=0.08)
            with p.placed(aim(_on_ring(1.79, 1.11, centre), _on_ring(1.0, 0.0, centre))):
                p.lathe([(0.10, -0.02), (0.085, 0.06), (0.04, 0.09)], 6, 'accent', cap_end=True, ao=0.24)
            lowers[i] = bid

    # 4 upper deck quadrants. Each one sits on the three lower wedges below it.
    upper_section = [(0.50, 1.15), (1.70, 1.15), (1.66, 1.26), (1.10, 1.50), (0.62, 1.58), (0.50, 1.58)]
    collar_section = [(0.60, 1.54), (0.74, 1.52), (0.74, 1.62), (0.64, 1.66)]
    uppers = []
    for k, start in enumerate(QUADRANTS):
        with db.fragment('metal', 140.0, supported_by=[lowers[2 * k], lowers[2 * k + 1], lowers[(2 * k + 2) % 8]]) as bid:
            sector(p, start, start + QUARTER, upper_section, 'skin', steps=4, ao=0.06)
            sector(p, start, start + QUARTER, collar_section, 'accent', steps=4, ao=0.14)
            # One viewport and one deck panel on the sloped deck.
            slope = V(0.371, 0.928, 0.0)
            for facet, kind in ((1, 'port'), (2, 'panel')):
                angle = start + math.radians(11.25 + 22.5 * facet)
                point = _on_ring(1.38 * math.cos(math.radians(11.25)), 1.375, angle)
                normal = V(slope.x * math.cos(angle), slope.y, slope.x * math.sin(angle))
                if kind == 'port':
                    porthole(p, point, normal, 0.14, depth=0.04, sink=0.03, n=6)
                else:
                    p.plate(point, normal, V(-math.sin(angle), 0.0, math.cos(angle)), 0.30, 0.34, 0.035, 'primary', shrink=0.8,
                            ao=0.04)
            uppers.append(bid)

    # Reactor core in the middle of the hull. It sits in the ring of diagonal wedges.
    with db.fragment('metal', 220.0, supported_by=[lowers[1], lowers[3], lowers[5], lowers[7]]) as core_id:
        p.lathe([(0.24, 0.56), (0.36, 0.60), (0.50, 0.70), (0.50, 1.60)], 16, 'accent', phase=0.0, cap_start=True, cap_end=True,
                band_regions=['eye', 'accent', 'accent'], band_ao=[0.26, 0.16, 0.12])

    # 2 glass canopy halves on the upper deck and the core.
    dome_section = [(0.02, 1.56), (0.66, 1.56), (0.64, 1.84), (0.48, 2.08), (0.20, 2.22), (0.02, 2.22)]
    with db.fragment('glass', 90.0, supported_by=[uppers[0], uppers[1], core_id]) as dome_f:
        sector(p, 0.0, math.pi, dome_section, 'eye', steps=6, ao=0.22)
    with db.fragment('glass', 90.0, supported_by=[uppers[2], uppers[3], core_id]) as dome_b:
        sector(p, math.pi, math.tau, dome_section, 'eye', steps=6, ao=0.22)

    # Comm spire cap on the two canopy halves.
    with db.fragment('metal', 80.0, supported_by=[dome_f, dome_b]):
        p.lathe([(0.25, 2.17), (0.27, 2.25), (0.14, 2.34)], 8, 'metal', cap_start=True, cap_end=True, ao=0.12)
        p.tube([V(0, 2.32, 0), V(0, 2.80, 0)], [0.045, 0.025], 5, 'metal', up=Z, ao=0.10)
        orb(p, (0, 2.86, 0), 0.08, 0.08, 6, 'accent', stacks=3, ao=0.24)


# ==========================================================================
# 2. DESTRUCTIBLE SPACE STATION BULKHEAD WALL (16 fragments)
# ==========================================================================

def dest_space_station_wall(db: DestructibleBuilder):
    """4.0m x 3.2m station bulkhead: padded armour panels, two framed viewports, a pipe run, and a light cornice."""
    p = db.part
    xs = (-1.50, -0.50, 0.50, 1.50)

    base_ids = []
    for i, x in enumerate(xs):
        with db.fragment('metal', 240.0, supported_by=(), navmesh_region=f'station_wall_low_{i}') as bid:
            pillow(p, V(x, 0.40, 0.0), (0.98, 0.80, 0.74), 'secondary', soft=0.05, corner=0.04, ao=-0.06)
            for side in (-1, 1):
                p.plate(V(x, 0.42, side * 0.37), Z * side, Y, 0.80, 0.48, 0.03, 'primary', shrink=0.88, corner=0.06, ao=0.02)
                p.plate(V(x, 0.42, side * 0.40), Z * side, Y, 0.44, 0.10, 0.012, 'accent', shrink=0.84, ao=0.12)
            base_ids.append(bid)

    mid_ids = []
    for i, x in enumerate(xs):
        mat = 'glass' if i in (1, 2) else 'metal'
        with db.fragment(mat, 140.0 if mat == 'glass' else 200.0, supported_by=[base_ids[i]],
                         navmesh_region=f'station_wall_mid_{i}') as bid:
            if mat == 'glass':
                _block(p, x, 0.0, 0.90, 1.80, 0.86, 0.36, 'eye', bevel=0.03, ao=0.20)
                _block(p, x, 0.0, 0.78, 0.92, 0.98, 0.62, 'metal', bevel=0.02, ao=0.06)
                _block(p, x, 0.0, 1.78, 1.92, 0.98, 0.62, 'metal', bevel=0.02, ao=0.06)
                for edge in (-0.455, 0.455):
                    _block(p, x + edge, 0.0, 0.90, 1.80, 0.07, 0.56, 'metal', ao=0.04)
            else:
                pillow(p, V(x, 1.35, 0.0), (0.98, 1.14, 0.64), 'skin', soft=0.06, corner=0.04, ao=0.04)
                for side in (-1, 1):
                    p.plate(V(x, 1.35, side * 0.32), Z * side, Y, 0.72, 0.84, 0.035, 'accent', shrink=0.88, corner=0.10, ao=0.08)
                    p.plate(V(x, 1.50, side * 0.355), Z * side, Y, 0.30, 0.12, 0.012, 'eye', shrink=0.84, ao=0.22)
            mid_ids.append(bid)

    upper_ids = []
    for i, x in enumerate(xs):
        with db.fragment('metal', 180.0, supported_by=[mid_ids[i]]) as bid:
            pillow(p, V(x, 2.28, 0.0), (0.98, 0.76, 0.66), 'skin', soft=0.05, corner=0.04, ao=0.04)
            for side in (-1, 1):
                p.tube([V(x - 0.49, 2.30, side * 0.36), V(x + 0.49, 2.30, side * 0.36)], [0.055, 0.055], 5, 'metal', up=Y,
                       cap_start=True, cap_end=True, ao=0.04)
            upper_ids.append(bid)

    for i, x in enumerate(xs):
        with db.fragment('metal', 130.0, supported_by=[upper_ids[i]]):
            pillow(p, V(x, 2.92, 0.0), (0.98, 0.56, 0.78), 'primary', soft=0.07, corner=0.05, ao=0.06)
            for side in (-1, 1):
                p.plate(V(x, 2.92, side * 0.39), Z * side, Y, 0.70, 0.20, 0.02, 'accent', shrink=0.86, ao=0.14)


# ==========================================================================
# 3. DESTRUCTIBLE SPACE STATION AIRLOCK (16 fragments)
# ==========================================================================

def dest_space_station_airlock(db: DestructibleBuilder):
    """4.0m x 3.2m station airlock: padded frame, two blast door leaves with round windows, and a light lintel."""
    p = db.part

    def pier(x, y0, y1, width, depth, region, ao):
        pillow(p, V(x, (y0 + y1) / 2, 0.0), (width, y1 - y0, depth), region, soft=0.05, corner=0.04, ao=ao)

    with db.fragment('metal', 260.0, supported_by=()) as out_l:
        pier(-1.56, 0.0, 1.04, 0.88, 0.82, 'secondary', -0.06)
    with db.fragment('metal', 240.0, supported_by=()) as jmb_l:
        pier(-0.86, 0.0, 1.04, 0.56, 0.78, 'primary', 0.0)
    with db.fragment('metal', 240.0, supported_by=()) as jmb_r:
        pier(0.86, 0.0, 1.04, 0.56, 0.78, 'primary', 0.0)
    with db.fragment('metal', 260.0, supported_by=()) as out_r:
        pier(1.56, 0.0, 1.04, 0.88, 0.82, 'secondary', -0.06)

    def mid(x, width, region, panel):
        pier(x, 1.02, 2.16, width, 0.75, region, 0.04)
        for side in (-1, 1):
            p.plate(V(x, 1.59, side * 0.375), Z * side, Y, width * 0.62, 0.76, 0.03, panel, shrink=0.86, corner=0.06, ao=0.10)

    with db.fragment('metal', 210.0, supported_by=[out_l]) as mid_ol:
        mid(-1.56, 0.88, 'skin', 'accent')
    with db.fragment('metal', 210.0, supported_by=[jmb_l]) as mid_jl:
        mid(-0.86, 0.56, 'metal', 'eye')
    with db.fragment('metal', 210.0, supported_by=[jmb_r]) as mid_jr:
        mid(0.86, 0.56, 'metal', 'eye')
    with db.fragment('metal', 210.0, supported_by=[out_r]) as mid_or:
        mid(1.56, 0.88, 'skin', 'accent')

    def leaf(x):
        _block(p, x, 0.0, 0.04, 2.12, 0.56, 0.22, 'accent', bevel=0.016, ao=0.08)
        for side in (-1, 1):
            porthole(p, V(x, 1.44, side * 0.11), Z * side, 0.15, depth=0.04, sink=0.0, n=8)
            p.plate(V(x, 0.62, side * 0.11), Z * side, Y, 0.40, 0.56, 0.02, 'secondary', shrink=0.86, corner=0.06, ao=-0.02)
            p.plate(V(x, 0.62, side * 0.13), Z * side, Y, 0.26, 0.10, 0.012, 'skin', shrink=0.84, ao=0.10)

    # Two blast door leaves. Each one has a pivot on the outer jamb and its own navmesh ID.
    with db.fragment('metal', 130.0, supported_by=[jmb_l, mid_jl],
                     navmesh_region='airlock_leaf_left', pivot=(-0.56, 1.08, 0.0)):
        leaf(-0.29)
    with db.fragment('metal', 130.0, supported_by=[jmb_r, mid_jr],
                     navmesh_region='airlock_leaf_right', pivot=(0.56, 1.08, 0.0)):
        leaf(0.29)

    with db.fragment('metal', 180.0, supported_by=[mid_ol, mid_jl]) as up_l:
        pier(-1.32, 2.14, 2.74, 1.36, 0.78, 'skin', 0.04)
    with db.fragment('metal', 200.0, supported_by=[mid_jl, mid_jr]) as up_c:
        pier(0.0, 2.14, 2.74, 1.32, 0.82, 'primary', 0.06)
        for side in (-1, 1):
            p.plate(V(0.0, 2.44, side * 0.41), Z * side, Y, 0.88, 0.28, 0.03, 'eye', shrink=0.88, corner=0.06, ao=0.22)
    with db.fragment('metal', 180.0, supported_by=[mid_jr, mid_or]) as up_r:
        pier(1.32, 2.14, 2.74, 1.36, 0.78, 'skin', 0.04)

    for x, sup in ((-1.32, up_l), (0.0, up_c), (1.32, up_r)):
        with db.fragment('metal', 130.0, supported_by=[sup]):
            pillow(p, V(x, 2.96, 0.0), (1.28, 0.48, 0.84), 'secondary', soft=0.08, corner=0.05, ao=0.04)
            for side in (-1, 1):
                p.plate(V(x, 2.96, side * 0.42), Z * side, Y, 0.80, 0.12, 0.014, 'accent', shrink=0.86, ao=0.14)


# ==========================================================================
# 4. DESTRUCTIBLE BUBBLE-DOME POD (16 fragments)
# ==========================================================================

def dest_space_dome_pod(db: DestructibleBuilder):
    """Round bubble-dome pod: foundation, wall, and glass dome quadrants, a round airlock with a hatch, and a beacon."""
    p = db.part

    foundations = []
    for start in QUADRANTS:
        with db.fragment('metal', 220.0, supported_by=()) as bid:
            sector(p, start, start + QUARTER, [(0.02, 0.0), (1.50, 0.0), (1.50, 0.34), (1.42, 0.44), (0.02, 0.44)], 'secondary',
                   steps=3, ao=-0.06)
            foundations.append(bid)

    walls = []
    for i, start in enumerate(QUADRANTS):
        with db.fragment('metal', 170.0, supported_by=[foundations[i]]) as bid:
            sector(p, start, start + QUARTER, [(0.02, 0.42), (1.40, 0.42), (1.40, 1.10), (1.34, 1.18), (0.02, 1.18)], 'skin',
                   steps=3, ao=0.06)
            sector(p, start, start + QUARTER, [(1.39, 0.50), (1.45, 0.54), (1.45, 0.64), (1.39, 0.68)], 'accent', steps=3, ao=0.10)
            middle = start + QUARTER / 2
            if i in (2, 3):
                porthole(p, _on_ring(1.40 * math.cos(math.radians(15)), 0.90, middle), _on_ring(1.0, 0.0, middle), 0.16,
                         depth=0.05, sink=0.02, n=8)
            walls.append(bid)

    domes = []
    dome_profile = [(1.32, 1.16), (1.24, 1.50), (0.96, 1.78), (0.54, 1.94)]
    for i, start in enumerate(QUADRANTS):
        with db.fragment('glass', 95.0, supported_by=[walls[i]]) as bid:
            sector(p, start, start + QUARTER, [(0.02, 1.16)] + dome_profile + [(0.02, 1.94)], 'eye', steps=3, ao=0.20)
            middle = start + QUARTER / 2
            p.tube([_on_ring(r + 0.01, y, middle) for r, y in dome_profile], [0.045] * 4, 4, 'skin',
                   up=V(-math.sin(middle), 0.0, math.cos(middle)), phase=math.pi / 4, ao=0.06)
            domes.append(bid)

    # Round airlock tunnel and hatch on +Z, on the two front foundations.
    with db.fragment('metal', 140.0, supported_by=[foundations[0], foundations[1]]) as vest:
        with p.placed(aim(V(0.0, 0.61, 1.24), Z)):
            p.lathe([(0.60, 0.0), (0.60, 0.42), (0.66, 0.46), (0.66, 0.56), (0.52, 0.56)], 8, 'primary', cap_end=True,
                    band_regions=['primary', 'metal', 'metal', 'secondary'], band_ao=[0.04, 0.08, 0.08, -0.08])
    with db.fragment('metal', 100.0, supported_by=[vest], navmesh_region='dome_airlock_hatch', pivot=(-0.44, 0.58, 1.84)):
        with p.placed(aim(V(0.0, 0.61, 1.80), Z)):
            p.lathe([(0.50, 0.0), (0.50, 0.07), (0.40, 0.10)], 8, 'accent', cap_start=True, cap_end=True, ao=0.10)
            p.lathe([(0.22, 0.09), (0.20, 0.13), (0.13, 0.13), (0.11, 0.11)], 8, 'metal',
                    band_regions=['metal', 'metal', 'eye'], band_ao=[0.04, 0.10, 0.22], cap_end=True)
            p.box(V(0.0, 0.12, 0.31), (0.44, 0.05, 0.07), 'metal', bevel=0.01, ao=0.08)

    # Crown cap and beacon on the four dome quadrants.
    with db.fragment('metal', 120.0, supported_by=domes) as cap:
        p.lathe([(0.56, 1.92), (0.58, 2.02), (0.40, 2.14), (0.20, 2.20)], 12, 'accent', cap_start=True, cap_end=True, ao=0.10)
    with db.fragment('metal', 80.0, supported_by=[cap]):
        p.tube([V(0, 2.18, 0), V(0, 2.84, 0)], [0.06, 0.035], 6, 'metal', up=Z, ao=0.06)
        orb(p, (0, 2.92, 0), 0.12, 0.11, 8, 'eye', stacks=3, ao=0.26)


# ==========================================================================
# 5. DESTRUCTIBLE ALIEN PLASMA PYLON (14 fragments)
# ==========================================================================

def dest_space_turret_pylon(db: DestructibleBuilder):
    """Round plasma pylon: foot quadrants with anchor fins, shaft and collar quadrants, and a crystal in two halves."""
    p = db.part

    # 4 foot quadrants. Each one has one anchor fin.
    bases = []
    for start in QUADRANTS:
        with db.fragment('metal', 200.0, supported_by=()) as bid:
            sector(p, start, start + QUARTER, [(0.02, 0.0), (0.70, 0.0), (0.66, 0.12), (0.48, 0.30), (0.40, 0.64), (0.02, 0.64)],
                   'secondary', ao=-0.06)
            middle = start + QUARTER / 2
            sector(p, middle - 0.16, middle + 0.16, [(0.40, 0.0), (0.92, 0.0), (0.92, 0.10), (0.46, 0.76), (0.40, 0.76)], 'primary',
                   steps=1, ao=0.02)
            bases.append(bid)

    # 4 lower shaft quadrants with one conduit each.
    lowers = []
    for i, start in enumerate(QUADRANTS):
        with db.fragment('metal', 165.0, supported_by=[bases[i]]) as bid:
            sector(p, start, start + QUARTER, [(0.02, 0.62), (0.38, 0.62), (0.34, 1.54), (0.02, 1.54)], 'primary', ao=0.02)
            middle = start + QUARTER / 2
            p.tube([_on_ring(0.385, 0.80, middle), _on_ring(0.35, 1.50, middle)], [0.035, 0.035], 4, 'metal', up=Y, ao=0.06)
            lowers.append(bid)

    # 4 upper collar quadrants with one energy ring segment each.
    uppers = []
    for i, start in enumerate(QUADRANTS):
        with db.fragment('metal', 145.0, supported_by=[lowers[i]]) as bid:
            sector(p, start, start + QUARTER, [(0.02, 1.52), (0.36, 1.52), (0.43, 1.70), (0.43, 2.16), (0.30, 2.34), (0.02, 2.34)],
                   'metal', ao=0.08)
            sector(p, start, start + QUARTER, [(0.42, 1.84), (0.53, 1.88), (0.53, 2.00), (0.42, 2.04)], 'accent', ao=0.18)
            uppers.append(bid)

    # 2 plasma crystal halves at the top.
    crystal_section = [(0.02, 2.32), (0.25, 2.32), (0.34, 2.64), (0.20, 3.02), (0.02, 3.20)]
    with db.fragment('glass', 90.0, supported_by=[uppers[0], uppers[1]]):
        sector(p, 0.0, math.pi, crystal_section, 'eye', steps=3, ao=0.26)
    with db.fragment('glass', 90.0, supported_by=[uppers[2], uppers[3]]):
        sector(p, math.pi, math.tau, crystal_section, 'eye', steps=3, ao=0.26)


SPACE_DESTRUCTIBLE_PROPS = [
    (dest_space_ufo_saucer, 'Destructible Alien Saucer'),
    (dest_space_station_wall, 'Destructible Station Bulkhead'),
    (dest_space_station_airlock, 'Destructible Station Airlock'),
    (dest_space_dome_pod, 'Destructible Bubble-Dome Pod'),
    (dest_space_turret_pylon, 'Destructible Alien Plasma Pylon'),
]
