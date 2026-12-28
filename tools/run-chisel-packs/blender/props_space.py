"""World props (static + animated) for `run-chisel-space`:
- Soft Space chunky toy-proportioned rockets, bubble-dome bases, little moons, ringed planets,
  rovers, satellites, and starbase modules.
- Alien UFO Saucers & Mothership with animated working tractor beams and open/close hatches.
"""

from __future__ import annotations

import math
from mathutils import Matrix

from build_props import ease, lerp, make_contract, pingpong, sample_prop_clip, spike
import polycraft as pc
import polykit as pk
from polykit import V, X, Y, Z
from softkit import aim, crater, crystal, meridian_ribs, orb, pillow, porthole, puffy_slab, sector, surface_point, torus


def _block(p, x, z, y0, y1, w, d, region, **opts):
    p.box(V(x, (y0 + y1) * 0.5, z), (w, y1 - y0, d), region, **opts)


def _dish(p, center, normal, radius, *, region='accent', inner='skin', n=8):
    """A dish antenna: a bowl, a feed strut, and a glow tip. The bowl opens along `normal`."""
    with p.placed(aim(center, normal)):
        p.lathe([(radius * 0.16, 0.0), (radius * 0.66, radius * 0.16), (radius, radius * 0.44)], n, region,
                cap_start=True, two_sided=True, thickness=0.02, inner_region=inner, ao=0.10)
        p.tube([V(0, 0.0, 0), V(0, radius * 0.66, 0)], [radius * 0.07, radius * 0.05], 4, 'metal', up=Z)
        p.lathe([(radius * 0.12, radius * 0.62), (radius * 0.15, radius * 0.72), (radius * 0.08, radius * 0.82)], 6, 'eye',
                cap_start=True, cap_end=True, ao=0.24)


def _round_hatch(p, center, normal, radius, *, frame='accent', door='metal', length=0.16):
    """A round airlock door: a thick flange, a door set back inside it, a window, and a grab bar."""
    with p.placed(aim(center, normal)):
        p.lathe([(radius * 1.30, -length), (radius * 1.30, 0.0), (radius * 1.06, 0.04), (radius * 0.96, -0.05)], 8, frame,
                band_regions=[frame, frame, 'secondary'], band_ao=[0.06, 0.12, -0.12])
        p.lathe([(radius * 0.96, -0.05), (radius * 0.84, -0.01)], 8, door, cap_end=True, ao=0.04)
        p.lathe([(radius * 0.46, -0.02), (radius * 0.42, 0.03), (radius * 0.30, 0.03), (radius * 0.26, 0.0)], 8, 'metal',
                band_regions=['metal', 'metal', 'eye'], band_ao=[0.04, 0.10, 0.22], cap_end=True)
        p.box(V(0.0, 0.02, radius * 0.62), (radius * 0.86, 0.06, radius * 0.12), frame, bevel=0.012, ao=0.10)


# ==========================================================================
# STATIC SOFT SPACE & STARBASE PROPS
# ==========================================================================

def prop_space_lunar_tile(p):
    """4.0m x 4.0m moon ground tile with three sculpted craters, dust dimples, and small rocks."""
    _block(p, 0.0, 0.0, 0.0, 0.14, 4.00, 4.00, 'primary', bevel=0.03, ao=-0.08)
    p.box(V(0.0, 0.16, 0.0), (3.88, 0.04, 3.88), 'skin', bevel=0.015, corner=0.07, ao=0.02)
    # Three craters: outer slope, raised lip, inner wall, dark floor.
    for cx, cz, r in ((-1.05, -0.82, 0.56), (0.96, 0.64, 0.64), (-0.42, 1.12, 0.38)):
        p.lathe([(r * 1.20, 0.172), (r * 1.02, 0.236), (r * 0.90, 0.27), (r * 0.76, 0.262), (r * 0.56, 0.192)], 9, 'skin',
                center=(cx, 0, cz), band_regions=['primary', 'skin', 'skin', 'secondary'],
                band_ao=[-0.02, 0.08, 0.04, -0.12], cap_end=True)
    # Shallow dust dimples. Each one is almost flat, so the tile stays walkable.
    for cx, cz, r in ((0.52, -1.10, 0.20), (1.28, -0.46, 0.13), (-1.30, 0.34, 0.15), (0.30, 0.02, 0.11), (1.34, 1.42, 0.12)):
        p.lathe([(r, 0.176), (r * 0.82, 0.196), (r * 0.52, 0.184)], 7, 'skin', center=(cx, 0, cz),
                band_regions=['primary', 'secondary'], band_ao=[0.04, -0.10], cap_end=True)
    # Small faceted rocks, away from the tile edges.
    for k, (cx, cz, r) in enumerate(((1.36, -1.26, 0.13), (-0.10, -1.38, 0.09), (-1.42, 1.34, 0.11), (0.14, 1.42, 0.08))):
        pc._geodesic_polyhedron(p, (cx, 0.20, cz), r, r * 0.62, r * 0.9, 'primary', jitter=0.24, seed=3.0 + k * 2.3,
                                flat_base_y=0.172, top_region='skin', top_threshold=0.5)


def prop_space_pad_tile(p):
    """4.0m x 4.0m starbase launchpad tile: four deck plates, hazard marks, a target ring, and beacons."""
    _block(p, 0.0, 0.0, 0.0, 0.16, 4.00, 4.00, 'secondary', bevel=0.02, ao=-0.06)
    for sx in (-1, 1):
        for sz in (-1, 1):
            p.box(V(sx * 0.885, 0.18, sz * 0.885), (1.72, 0.04, 1.72), 'primary', bevel=0.012, corner=0.06, ao=0.02)
    # Hazard marks on the outer border.
    for k in range(-2, 3):
        for side in (-1, 1):
            p.plate(V(k * 0.62, 0.16, side * 1.87), Y, Z, 0.36, 0.13, 0.014, 'accent', shrink=0.86, ao=0.10)
            p.plate(V(side * 1.87, 0.16, k * 0.62), Y, X, 0.36, 0.13, 0.014, 'accent', shrink=0.86, ao=0.10)
    # Target ring, inner glow ring, and centre cross.
    p.lathe([(1.34, 0.198), (1.32, 0.226), (1.08, 0.226), (1.06, 0.198)], 12, 'accent', ao=0.10)
    p.lathe([(0.66, 0.198), (0.64, 0.220), (0.52, 0.220), (0.50, 0.198)], 12, 'eye', ao=0.22)
    p.plate(V(0.0, 0.198, 0.0), Y, Z, 0.16, 0.56, 0.018, 'skin', shrink=0.86, ao=0.08)
    p.plate(V(0.0, 0.198, 0.0), Y, X, 0.16, 0.56, 0.018, 'skin', shrink=0.86, ao=0.08)
    # Corner beacon studs.
    for sx in (-1.70, 1.70):
        for sz in (-1.70, 1.70):
            p.lathe([(0.17, 0.15), (0.17, 0.22), (0.12, 0.27), (0.08, 0.27), (0.05, 0.31)], 8, 'metal', center=(sx, 0, sz),
                    band_regions=['metal', 'metal', 'eye', 'eye'], band_ao=[0.02, 0.08, 0.22, 0.26], cap_end=True)


def _dome_airlock(p, z_start, z_door, center_y, radius):
    """A short round airlock tunnel on +Z with a flanged round door."""
    with p.placed(aim(V(0.0, center_y, z_start), Z)):
        p.lathe([(radius, 0.0), (radius, z_door - z_start - 0.16)], 8, 'skin', ao=0.04)
        ring_y = (z_door - z_start) * 0.42
        p.lathe([(radius, ring_y - 0.07), (radius + 0.05, ring_y - 0.03), (radius + 0.05, ring_y + 0.03), (radius, ring_y + 0.07)],
                8, 'metal', ao=0.08)
    _round_hatch(p, V(0.0, center_y, z_door), Z, radius * 0.94)


def prop_space_dome_base(p):
    """Bubble-dome habitat: ribbed dome, porthole windows, a round airlock, air tanks, and a beacon mast."""
    n = 12
    p.lathe([(1.98, 0.0), (1.98, 0.16), (1.90, 0.22), (1.90, 0.38), (1.82, 0.46)], n, 'secondary', cap_start=True,
            band_regions=['secondary', 'secondary', 'primary', 'metal'], band_ao=[-0.10, -0.04, 0.0, 0.06])
    dome = [(1.80, 0.46), (1.78, 0.92), (1.62, 1.38), (1.32, 1.78), (0.90, 2.08), (0.44, 2.24)]
    p.lathe(dome, n, 'skin', cap_end=True, ao=0.08)
    p.lathe([(1.80, 0.50), (1.86, 0.54), (1.86, 0.64), (1.795, 0.68)], n, 'accent', ao=0.10)
    meridian_ribs(p, dome, [math.radians(15 + 60 * k) for k in range(6)], 'metal', width=0.055, lift=0.012, ao=0.06)
    # Crown ring, mast, beacon, and a small dish.
    p.lathe([(0.52, 2.18), (0.54, 2.28), (0.34, 2.36)], n, 'accent', cap_end=True, ao=0.12)
    p.tube([V(0, 2.34, 0), V(0, 2.92, 0)], [0.055, 0.036], 6, 'metal', up=Z, ao=0.08)
    orb(p, (0, 3.00, 0), 0.12, 0.11, 8, 'eye', stacks=3, ao=0.26)
    _dish(p, V(-0.20, 2.46, 0.0), V(-0.8, 0.6, 0.2), 0.22)
    # Porthole windows on the dome facets.
    for angle, size in ((30, 0.23), (150, 0.23), (210, 0.20), (270, 0.23), (330, 0.20)):
        point, normal = surface_point(dome[1], dome[2], 0.46, math.radians(angle), n)
        porthole(p, point, normal, size, sink=0.05, depth=0.07)
    _dome_airlock(p, 1.45, 2.56, 0.745, 0.66)
    # Two air tanks at the back.
    for angle in (222, 246):
        tx, tz = math.cos(math.radians(angle)) * 1.96, math.sin(math.radians(angle)) * 1.96
        p.lathe([(0.24, 0.0), (0.27, 0.10), (0.27, 0.74), (0.20, 0.92), (0.08, 0.98)], 8, 'metal', center=(tx, 0, tz),
                band_regions=['secondary', 'metal', 'metal', 'accent'], cap_start=True, cap_end=True, ao=0.04)


def prop_space_dome_greenhouse(p):
    """Bubble bio-dome: glass panels in a rib frame, with alien plants that grow out of the open crown."""
    n = 12
    p.lathe([(1.54, 0.0), (1.54, 0.14), (1.48, 0.20), (1.48, 0.38), (1.42, 0.46)], n, 'secondary', cap_start=True,
            band_regions=['secondary', 'secondary', 'primary', 'metal'], band_ao=[-0.10, -0.04, 0.0, 0.06])
    dome = [(1.40, 0.46), (1.38, 0.90), (1.22, 1.32), (0.92, 1.66), (0.58, 1.86)]
    p.lathe(dome, n, 'eye', ao=0.14)
    meridian_ribs(p, dome, [math.radians(15 + 30 * k) for k in range(12)], 'skin', width=0.05, lift=0.01, ao=0.06)
    p.lathe([(1.385, 0.86), (1.43, 0.89), (1.43, 0.95), (1.365, 0.98)], n, 'skin', ao=0.08)
    p.lathe([(0.60, 1.82), (0.66, 1.90), (0.60, 1.98), (0.50, 1.94)], n, 'accent', ao=0.12)
    # Plants at the open crown, with glow bulbs on stalks.
    pc.faceted_foliage_cluster(p, [(0.0, 2.08, 0.0, 0.46, 0.80), (0.30, 1.98, 0.14, 0.30, 0.8), (-0.26, 2.00, -0.16, 0.32, 0.8),
                                   (0.04, 2.02, -0.32, 0.26, 0.8)], region='hair', crown_region='hair', seed=4)
    for bx, bz, tx, ty, tz in ((0.10, 0.10, 0.36, 2.48, 0.24), (-0.12, 0.0, -0.40, 2.42, -0.10), (0.0, -0.14, 0.06, 2.56, -0.30)):
        p.tube([V(bx, 2.20, bz), V((bx + tx) * 0.5, (2.20 + ty) * 0.5 + 0.06, (bz + tz) * 0.5), V(tx, ty, tz)],
               [0.035, 0.028, 0.022], 4, 'hair', up=X, ao=0.04)
        orb(p, (tx, ty + 0.07, tz), 0.10, 0.10, 6, 'accent', stacks=3, ao=0.24)
    _dome_airlock(p, 1.10, 1.84, 0.585, 0.52)
    # Planter pods at the two sides of the door.
    for sx in (-1, 1):
        with p.placed(Matrix.Translation(V(sx * 0.98, 0.0, 1.30))):
            p.lathe([(0.26, 0.0), (0.32, 0.30), (0.26, 0.36)], 8, 'primary', cap_start=True, cap_end=True, ao=0.02)
            pc._geodesic_polyhedron(p, (0.0, 0.52, 0.0), 0.26, 0.24, 0.26, 'hair', jitter=0.2, seed=7.0 + sx, ao=0.04)


def prop_space_airlock_corridor(p):
    """4.0m station tunnel: flanged ends with round doors, hoop ribs, portholes, a conduit, and cradles."""
    with p.placed(Matrix.Translation(V(0, 1.22, 0)) @ Matrix.Rotation(math.radians(90), 4, 'Z')):
        p.lathe([(1.02, -2.00), (1.30, -2.00), (1.30, -1.80), (1.16, -1.74), (1.16, -0.16), (1.22, -0.10),
                 (1.22, 0.10), (1.16, 0.16), (1.16, 1.74), (1.30, 1.80), (1.30, 2.00), (1.02, 2.00)], 8, 'skin',
                band_regions=['accent', 'accent', 'metal', 'skin', 'metal', 'accent', 'metal', 'skin', 'metal', 'accent', 'accent'],
                band_ao=[0.08, 0.10, 0.04, 0.04, 0.04, 0.10, 0.04, 0.04, 0.04, 0.10, 0.08])
        for along in (-0.72, 0.72):
            p.lathe([(1.16, along - 0.08), (1.21, along - 0.04), (1.21, along + 0.04), (1.16, along + 0.08)], 8, 'metal', ao=0.08)
    for side in (-1, 1):
        # Door set back in each end flange.
        with p.placed(aim(V(side * 1.90, 1.22, 0.0), X * side)):
            p.lathe([(1.02, 0.10), (0.94, 0.0)], 8, 'secondary', cap_end=False, ao=-0.10)
            p.lathe([(0.94, 0.0), (0.80, 0.05)], 8, 'metal', cap_end=True, ao=0.04)
            p.lathe([(0.44, 0.04), (0.40, 0.09), (0.28, 0.09), (0.24, 0.06)], 8, 'accent',
                    band_regions=['accent', 'accent', 'eye'], band_ao=[0.06, 0.12, 0.22], cap_end=True)
            p.box(V(0.0, 0.08, 0.60), (0.80, 0.06, 0.11), 'accent', bevel=0.012, ao=0.10)
        for along in (-1.24, 1.24):
            porthole(p, V(along, 1.26, side * 1.07), Z * side, 0.25, depth=0.07, sink=0.03)
    # Top conduit and vent boxes.
    p.tube([V(-1.70, 2.33, 0.26), V(1.70, 2.33, 0.26)], [0.07, 0.07], 6, 'metal', up=Y, cap_start=True, cap_end=True, ao=0.06)
    for x in (-1.10, 1.10):
        pillow(p, V(x, 2.34, -0.24), (0.52, 0.14, 0.40), 'primary', soft=0.04, ao=0.04)
        p.plate(V(x, 2.41, -0.24), Y, X, 0.26, 0.34, 0.016, 'eye', shrink=0.8, ao=0.22)
    # Ground cradles with foot pads.
    for sx in (-1.20, 1.20):
        pillow(p, V(sx, 0.24, 0.0), (0.58, 0.48, 2.16), 'secondary', soft=0.07, ao=-0.06)
        for sz in (-1.0, 1.0):
            p.plate(V(sx, 0.30, sz * 1.08), Z * sz, Y, 0.34, 0.20, 0.03, 'accent', shrink=0.82, ao=0.10)


def prop_space_mini_moon(p):
    """Toy moon with raised crater rims and dark seas, which floats above a glow plinth."""
    p.lathe([(0.66, 0.0), (0.66, 0.08), (0.56, 0.18), (0.34, 0.24)], 10, 'secondary', cap_start=True, cap_end=True,
            band_regions=['secondary', 'primary', 'secondary'], band_ao=[-0.08, 0.0, -0.04])
    torus(p, V(0, 0.25, 0), Y, 0.30, 0.05, 10, 'eye', flat=0.7, ao=0.24)
    p.lathe([(0.11, 0.24), (0.05, 0.50)], 6, 'eye', cap_end=True, ao=0.20)
    centre = V(0, 1.26, 0)
    orb(p, centre, 0.80, 0.80, 12, 'skin', stacks=7, pole=0.30, ao=0.08)
    for (nx, ny, nz), r, floor in (((0.45, 0.35, 0.82), 0.24, 'secondary'), ((-0.62, -0.10, 0.76), 0.18, 'secondary'),
                                   ((0.12, 0.80, -0.50), 0.22, 'secondary'), ((0.92, -0.20, -0.10), 0.20, 'secondary'),
                                   ((-0.50, 0.60, -0.50), 0.15, 'primary'), ((-0.20, -0.62, 0.70), 0.13, 'primary'),
                                   ((-0.86, 0.30, 0.10), 0.12, 'primary'), ((0.30, -0.50, -0.80), 0.17, 'secondary')):
        normal = V(nx, ny, nz).normalized()
        crater(p, centre + normal * 0.775, normal, r, rim='skin', floor=floor, height=0.045, sink=0.10, n=8, ao=0.04)


def prop_space_ringed_planet(p):
    """Toy planet with colour bands, two tilted rings, and a small moon on the outer ring."""
    p.lathe([(0.68, 0.0), (0.68, 0.08), (0.54, 0.18), (0.20, 0.24)], 10, 'secondary', cap_start=True, cap_end=True,
            band_ao=[-0.08, -0.02, -0.04])
    p.lathe([(0.14, 0.22), (0.10, 0.36), (0.10, 0.60), (0.18, 0.72)], 6, 'metal', ao=0.06)
    with p.placed(Matrix.Translation(V(0, 1.40, 0)) @ Matrix.Rotation(math.radians(22), 4, 'Z')):
        orb(p, (0, 0, 0), 0.78, 0.76, 12, 'primary', stacks=7, pole=0.30,
            band_regions=['secondary', 'primary', 'skin', 'primary', 'accent', 'primary', 'secondary'], ao=0.08)
        p.lathe([(0.98, -0.035), (1.22, -0.03), (1.22, 0.03), (0.98, 0.035), (0.98, -0.035)], 14, 'skin', ao=0.12)
        p.lathe([(1.30, -0.03), (1.62, -0.022), (1.62, 0.022), (1.30, 0.03), (1.30, -0.03)], 14, 'accent', ao=0.14)
        orb(p, (1.46, 0.10, 0.0), 0.13, 0.13, 7, 'eye', stacks=3, ao=0.18)
        orb(p, (-1.02, 0.05, 0.42), 0.07, 0.07, 6, 'metal', stacks=3, ao=0.10)


def prop_space_asteroid_cluster(p):
    """Faceted space rocks with dust tops and glow crystals."""
    for k, (x, z, r, squash) in enumerate(((0.0, 0.0, 0.66, 0.86), (-0.70, 0.36, 0.42, 0.80), (0.62, 0.30, 0.38, 0.78),
                                           (0.20, -0.62, 0.26, 0.74), (-0.36, -0.44, 0.20, 0.72))):
        pc._geodesic_polyhedron(p, (x, r * squash * 0.62, z), r, r * squash, r * 0.94, 'primary', jitter=0.26,
                                seed=2.0 + k * 3.1, flat_base_y=0.0, top_region='metal', under_region='secondary',
                                top_threshold=0.55, under_threshold=-0.05)
    crystal(p, V(0.04, 0.50, 0.02), V(0.26, 1.22, 0.14), 0.10, 'eye', ao=0.24)
    crystal(p, V(-0.16, 0.46, -0.10), V(-0.38, 1.02, -0.20), 0.08, 'accent', ao=0.20)
    crystal(p, V(0.18, 0.46, -0.16), V(0.36, 0.86, -0.34), 0.06, 'eye', ao=0.22)
    crystal(p, V(-0.70, 0.26, 0.30), V(-0.84, 0.66, 0.24), 0.055, 'accent', ao=0.20)


def prop_space_beacon_lamp(p):
    """Spaceport beacon: stepped base, ringed pole, and a glow orb inside a four-rib cage."""
    p.lathe([(0.36, 0.0), (0.36, 0.09), (0.28, 0.20), (0.15, 0.36), (0.10, 0.44)], 8, 'secondary', cap_start=True,
            band_regions=['secondary', 'accent', 'secondary', 'metal'], band_ao=[-0.06, 0.08, -0.02, 0.06])
    for k in range(4):
        angle = math.radians(45 + 90 * k)
        p.box(V(math.cos(angle) * 0.30, 0.11, math.sin(angle) * 0.30), (0.08, 0.06, 0.08), 'metal', bevel=0.012, ao=0.10)
    p.lathe([(0.10, 0.44), (0.085, 1.96)], 8, 'skin', ao=0.04)
    for y in (0.96, 1.52):
        p.lathe([(0.095, y - 0.06), (0.14, y - 0.02), (0.14, y + 0.02), (0.09, y + 0.06)], 8, 'accent', ao=0.10)
    p.lathe([(0.085, 1.94), (0.22, 2.08), (0.27, 2.10), (0.27, 2.16), (0.18, 2.18)], 8, 'metal', cap_end=True, ao=0.06)
    lamp = [(0.16, 2.17), (0.25, 2.28), (0.25, 2.44), (0.16, 2.56)]
    p.lathe(lamp, 8, 'eye', ao=0.26)
    meridian_ribs(p, lamp, [math.radians(22.5 + 90 * k) for k in range(4)], 'accent', width=0.028, lift=0.012, ao=0.10)
    p.lathe([(0.20, 2.55), (0.25, 2.60), (0.10, 2.70)], 8, 'accent', cap_start=True, cap_end=True, ao=0.12)
    p.tube([V(0, 2.69, 0), V(0, 2.84, 0)], [0.022, 0.014], 4, 'metal', up=Z, cap_end=True, ao=0.08)


def prop_space_cargo_pod(p):
    """Padded supply canister: skids, strap bands, a lid with handles, and a status panel."""
    for sz in (-0.26, 0.26):
        pillow(p, V(0.0, 0.07, sz), (1.18, 0.14, 0.20), 'secondary', soft=0.035, ao=-0.06)
    pillow(p, V(0.0, 0.53, 0.0), (1.10, 0.82, 0.78), 'skin', soft=0.12, corner=0.10, ao=0.06)
    for sx in (-0.30, 0.30):
        pillow(p, V(sx, 0.53, 0.0), (0.14, 0.86, 0.83), 'accent', soft=0.10, corner=0.11, ao=0.10)
    pillow(p, V(0.0, 0.97, 0.0), (0.92, 0.10, 0.62), 'metal', soft=0.03, ao=0.08)
    for sx in (-0.30, 0.30):
        p.tube([V(sx, 0.98, -0.20), V(sx, 1.09, -0.14), V(sx, 1.09, 0.14), V(sx, 0.98, 0.20)], [0.03] * 4, 4, 'secondary',
               up=X, ao=0.02)
    # Front status panel with a glow light, and a hazard plate at the back.
    p.plate(V(0.0, 0.56, 0.39), Z, Y, 0.34, 0.30, 0.03, 'secondary', shrink=0.86, ao=0.0)
    p.plate(V(0.0, 0.61, 0.42), Z, Y, 0.22, 0.10, 0.014, 'eye', shrink=0.84, ao=0.24)
    p.plate(V(0.0, 0.49, 0.42), Z, Y, 0.22, 0.06, 0.012, 'metal', shrink=0.84, ao=0.10)
    p.plate(V(0.0, 0.56, -0.39), -Z, Y, 0.34, 0.22, 0.02, 'metal', shrink=0.86, ao=0.06)
    for sx in (-1, 1):
        p.tube([V(sx * 0.55, 0.40, -0.16), V(sx * 0.62, 0.44, -0.12), V(sx * 0.62, 0.44, 0.12), V(sx * 0.55, 0.40, 0.16)],
               [0.026] * 4, 4, 'metal', up=Y, ao=0.06)


def prop_space_comm_tower(p):
    """Comm relay tower: tripod with foot pads, bubble body, ringed mast, two dishes, and an emitter orb."""
    for i in range(3):
        angle = math.radians(i * 120.0 + 90.0)
        fx, fz = math.cos(angle) * 0.76, math.sin(angle) * 0.76
        p.tube([V(fx, 0.08, fz), V(fx * 0.5, 0.92, fz * 0.5), V(0, 1.42, 0)], [0.10, 0.085, 0.07], 6, 'primary', up=Y, ao=-0.02)
        p.lathe([(0.19, 0.0), (0.19, 0.06), (0.11, 0.14)], 6, 'secondary', center=(fx, 0, fz), cap_start=True, cap_end=True,
                ao=-0.06)
    orb(p, (0, 1.60, 0), 0.50, 0.40, 9, 'skin', stacks=5, pole=0.40, ao=0.06)
    p.lathe([(0.49, 1.54), (0.54, 1.57), (0.54, 1.63), (0.49, 1.66)], 9, 'accent', ao=0.10)
    for k in range(3):
        angle = math.radians(k * 120.0 + 30.0)
        direction = V(math.cos(angle), 0.42, math.sin(angle)).normalized()
        porthole(p, V(0, 1.60, 0) + V(direction.x * 0.42, 0.20, direction.z * 0.42), direction, 0.09, depth=0.035, sink=0.05, n=6)
    p.tube([V(0, 1.96, 0), V(0, 3.10, 0)], [0.085, 0.045], 6, 'metal', up=Z, ao=0.08)
    for y in (2.24, 2.60, 2.90):
        p.lathe([(0.07, y - 0.04), (0.13, y), (0.07, y + 0.04)], 6, 'accent', ao=0.10)
    p.tube([V(-0.44, 2.42, 0), V(0.44, 2.42, 0)], [0.04, 0.04], 4, 'metal', up=Y, ao=0.04)
    _dish(p, V(0.48, 2.42, 0.0), V(0.9, 0.42, 0.25), 0.40)
    _dish(p, V(-0.48, 2.42, 0.0), V(-0.9, 0.42, -0.25), 0.40)
    orb(p, (0, 3.26, 0), 0.20, 0.18, 8, 'eye', stacks=4, ao=0.26)
    torus(p, V(0, 3.26, 0), V(0.25, 1.0, 0.1), 0.31, 0.028, 8, 'accent', ao=0.14)


def prop_space_station_bay(p):
    """4.0m x 3.4m station wall bay: padded panels, round viewports on the two sides, rib pillars, and a light bar."""
    pillow(p, V(0.0, 0.21, 0.0), (4.00, 0.42, 0.76), 'secondary', soft=0.05, ao=-0.06)
    _block(p, 0.0, 0.0, 0.40, 2.96, 3.92, 0.50, 'skin', ao=0.02)
    for sx in (-0.84, 0.84):
        for side in (-1, 1):
            # Padded upper panel with a round viewport, and a lower service panel.
            p.plate(V(sx, 1.92, side * 0.25), Z * side, Y, 1.16, 1.60, 0.07, 'skin', shrink=0.88, corner=0.14, ao=0.08)
            porthole(p, V(sx, 1.98, side * 0.31), Z * side, 0.34, depth=0.07, sink=0.02, n=10)
            p.plate(V(sx, 0.74, side * 0.25), Z * side, Y, 1.16, 0.52, 0.05, 'primary', shrink=0.90, corner=0.08, ao=0.02)
            for k in (-1, 0, 1):
                p.plate(V(sx + k * 0.30, 0.74, side * 0.30), Z * side, Y, 0.20, 0.30, 0.016, 'accent' if k == 0 else 'metal',
                        shrink=0.80, ao=0.10)
    for sx in (-1.68, 0.0, 1.68):
        pillow(p, V(sx, 1.75, 0.0), (0.46, 3.02, 0.80), 'primary', soft=0.08, corner=0.06, ao=0.02)
        for side in (-1, 1):
            p.plate(V(sx, 1.80, side * 0.40), Z * side, Y, 0.12, 1.90, 0.02, 'eye', shrink=0.84, ao=0.22)
    pillow(p, V(0.0, 3.17, 0.0), (4.04, 0.46, 0.84), 'accent', soft=0.10, corner=0.08, ao=0.08)
    for side in (-1, 1):
        p.tube([V(-1.44, 2.86, side * 0.31), V(-0.24, 2.86, side * 0.31)], [0.05, 0.05], 5, 'metal', up=Y, ao=0.04)
        p.tube([V(0.24, 2.86, side * 0.31), V(1.44, 2.86, side * 0.31)], [0.05, 0.05], 5, 'metal', up=Y, ao=0.04)


def prop_space_energy_crystal(p):
    """Plasma crystal cluster: faceted crystals that grow out of a ring of lunar rocks."""
    p.lathe([(0.64, 0.0), (0.60, 0.10), (0.42, 0.18)], 9, 'secondary', cap_start=True, cap_end=True, ao=-0.06)
    for k, (x, z, r) in enumerate(((0.36, 0.20, 0.22), (-0.38, 0.14, 0.24), (0.04, -0.40, 0.22), (-0.10, 0.42, 0.17), (0.34, -0.26, 0.15))):
        pc._geodesic_polyhedron(p, (x, r * 0.52, z), r, r * 0.74, r, 'primary', jitter=0.26, seed=5.0 + k * 2.9,
                                flat_base_y=0.0, top_region='skin', under_region='secondary', top_threshold=0.55,
                                under_threshold=-0.05)
    torus(p, V(0, 0.19, 0), Y, 0.26, 0.04, 8, 'eye', flat=0.6, ao=0.22)
    for base, tip, r, region in (
        (V(0.0, 0.14, 0.0), V(0.03, 1.46, 0.03), 0.17, 'eye'),
        (V(-0.16, 0.14, 0.10), V(-0.50, 1.04, 0.28), 0.12, 'accent'),
        (V(0.18, 0.14, -0.08), V(0.52, 0.96, -0.26), 0.11, 'eye'),
        (V(0.06, 0.14, 0.18), V(0.16, 0.80, 0.50), 0.09, 'accent'),
        (V(-0.06, 0.14, -0.18), V(-0.22, 0.72, -0.48), 0.08, 'eye'),
        (V(0.30, 0.10, 0.34), V(0.40, 0.48, 0.44), 0.05, 'accent'),
    ):
        crystal(p, base, tip, r, region, ao=0.24)


# ==========================================================================
# ANIMATED PROPS: UFOs WITH TRACTOR BEAM & HATCH + SOFT SPACE VEHICLES
# ==========================================================================

def _tractor_beam(part, top_y, top_r, bottom_r, n, *, ring_region='accent'):
    """Return builders for a layered beam: three open cone bands with a ground ring, and rings with a core."""
    def radius_at(y):
        return top_r + (bottom_r - top_r) * (top_y - y) / (top_y - 0.08)

    def outer():
        span = top_y - 0.08
        for a, b in ((0.0, 0.26), (0.36, 0.60), (0.70, 0.94)):
            ya, yb = top_y - span * a, top_y - span * b
            part.lathe([(radius_at(ya), ya), (radius_at(yb), yb)], n, 'eye', two_sided=True, thickness=0.02,
                       inner_region='eye', ao=0.26, inner_ao=0.10)
        part.lathe([(bottom_r * 1.10, 0.06), (bottom_r * 1.04, 0.10), (bottom_r * 0.84, 0.10), (bottom_r * 0.78, 0.06)], n, 'eye',
                   ao=0.28)

    def inner():
        span = top_y - 0.08
        for t in (0.31, 0.65, 0.97):
            y = top_y - span * t
            torus(part, V(0, y, 0), Y, radius_at(y) + 0.03, 0.05, n, ring_region, flat=0.8, ao=0.26)
        part.lathe([(top_r * 0.28, top_y), (bottom_r * 0.16, 0.10)], 6, 'skin', ao=0.30)
    return outer, inner


def prop_space_ufo_saucer(part):
    """Alien saucer: lipped disc hull, glass canopy, rim lights, two half-disc bay doors, and a layered tractor beam."""
    contract = make_contract(
        ['root', 'hull', 'rim_lights', 'hatch_l', 'hatch_r', 'beam_outer', 'beam_inner'],
        {
            'root': None,
            'hull': 'root',
            'rim_lights': 'hull',
            'hatch_l': 'hull',
            'hatch_r': 'hull',
            'beam_outer': 'hull',
            'beam_inner': 'hull',
        },
        {
            'root': [0.0, 0.0, 0.0],
            'hull': [0.0, 2.35, 0.0],
            'rim_lights': [0.0, 2.35, 0.0],
            'hatch_l': [0.58, 1.98, 0.0],
            'hatch_r': [-0.58, 1.98, 0.0],
            'beam_outer': [0.0, 1.96, 0.0],
            'beam_inner': [0.0, 1.96, 0.0],
        },
    )
    n = 12
    # Landing marker ring on the ground. It keeps the GLB on y = 0.
    with part.skinned(pk.rigid(root=1.0)):
        part.lathe([(0.80, 0.0), (0.78, 0.05), (0.62, 0.05), (0.60, 0.0)], 10, 'secondary', ao=-0.06)
        for k in range(4):
            angle = math.radians(45 + 90 * k)
            part.box(V(math.cos(angle) * 0.70, 0.06, math.sin(angle) * 0.70), (0.10, 0.04, 0.10), 'accent', bevel=0.01, ao=0.22)

    with part.skinned(pk.rigid(hull=1.0)):
        hull = [(0.70, 1.98), (1.10, 2.03), (1.66, 2.17), (1.96, 2.30), (2.04, 2.36), (1.96, 2.42), (1.58, 2.60),
                (1.04, 2.73), (0.96, 2.80)]
        part.lathe(hull, n, 'primary', cap_start=True, cap_end=True,
                   band_regions=['secondary', 'primary', 'primary', 'metal', 'metal', 'skin', 'skin', 'accent'],
                   band_ao=[-0.04, 0.02, 0.04, 0.08, 0.10, 0.08, 0.06, 0.14])
        # Raised deck panels on the upper hull.
        for k in range(6):
            angle = math.radians(60 * k + 30)
            point, normal = surface_point(hull[5], hull[6], 0.5, angle, n)
            part.plate(point, normal, V(-math.sin(angle), 0.0, math.cos(angle)), 0.30, 0.34, 0.035, 'primary', shrink=0.80,
                       ao=0.04)
        # Glow studs on the underside.
        for k in range(6):
            angle = math.radians(60 * k)
            point, normal = surface_point(hull[1], hull[2], 0.55, angle, n)
            with part.placed(aim(point, normal)):
                part.lathe([(0.13, -0.03), (0.11, 0.04), (0.05, 0.07)], 6, 'eye', cap_end=True, ao=0.26)
        # Glass canopy with a frame, and an antenna.
        canopy = [(0.92, 2.78), (0.90, 3.02), (0.76, 3.24), (0.52, 3.40), (0.24, 3.48)]
        part.lathe(canopy, n, 'eye', cap_end=True, ao=0.22)
        meridian_ribs(part, canopy, [math.radians(15 + 90 * k) for k in range(4)], 'metal', width=0.035, lift=0.008, ao=0.08)
        part.tube([V(0, 3.46, 0), V(0, 3.72, 0)], [0.03, 0.02], 4, 'metal', up=Z, ao=0.08)
        orb(part, (0, 3.78, 0), 0.075, 0.075, 6, 'accent', stacks=3, ao=0.26)
        # Bay collar and the beam emitter lens inside the bay.
        part.lathe([(0.62, 1.985), (0.66, 1.92), (0.78, 1.92), (0.84, 2.0)], n, 'accent', ao=0.14)
        part.lathe([(0.46, 1.978), (0.40, 1.958), (0.18, 1.952)], 10, 'eye', cap_end=True, ao=0.28)

    # Rim beacon pods. They turn around the hull.
    with part.skinned(pk.rigid(rim_lights=1.0)):
        for k in range(8):
            angle = k * math.tau / 8
            radial = V(math.cos(angle), 0.0, math.sin(angle))
            with part.placed(aim(radial * 1.96 + V(0, 2.36, 0), radial)):
                part.lathe([(0.13, 0.0), (0.11, 0.08), (0.05, 0.12)], 6, 'accent', cap_end=True, ao=0.24)

    # Two half-disc bay doors. Each hinge is on the outer arc at x = +/- 0.58.
    for bone, start in (('hatch_l', -90.0), ('hatch_r', 90.0)):
        with part.skinned(pk.rigid(**{bone: 1.0})):
            a0, a1 = math.radians(start), math.radians(start + 180.0)
            sector(part, a0, a1, [(0.015, 1.905), (0.58, 1.905), (0.60, 1.93), (0.58, 1.95), (0.015, 1.95)], 'metal', steps=4, ao=0.04)
            sector(part, a0, a1, [(0.34, 1.893), (0.48, 1.893), (0.50, 1.906), (0.32, 1.906)], 'accent', steps=4, ao=0.16)
            sector(part, a0, a1, [(0.05, 1.895), (0.20, 1.895), (0.22, 1.906), (0.04, 1.906)], 'secondary', steps=4, ao=-0.04)

    beam_outer, beam_inner = _tractor_beam(part, 1.96, 0.40, 1.12, 10)
    with part.skinned(pk.rigid(beam_outer=1.0)):
        beam_outer()
    with part.skinned(pk.rigid(beam_inner=1.0)):
        beam_inner()
    return contract


_UFO_DOOR_OPEN = 1.90


def _ufo_saucer_clips(contract):
    hidden = {'scale': (0.02, 0.02, 0.02)}
    return [
        sample_prop_clip(contract, 'Idle', 2.0, 20, lambda u, _t: {
            'hull': {'pos': (0.0, 0.14 * math.sin(u * math.tau), 0.0),
                     'rot': (0.03 * math.sin(u * math.tau), 0.0, 0.03 * math.cos(u * math.tau))},
            'rim_lights': {'rot': (0.0, u * math.tau, 0.0)},
            'hatch_l': {'rot': (0.0, 0.0, 0.0)},
            'hatch_r': {'rot': (0.0, 0.0, 0.0)},
            'beam_outer': hidden,
            'beam_inner': hidden,
        }),
        sample_prop_clip(contract, 'Opening', 1.2, 20, lambda u, _t: {
            'hull': {'pos': (0.0, 0.08 * math.sin(u * math.tau), 0.0)},
            'rim_lights': {'rot': (0.0, u * math.tau, 0.0)},
            'hatch_l': {'rot': (0.0, 0.0, _UFO_DOOR_OPEN * ease(u))},
            'hatch_r': {'rot': (0.0, 0.0, -_UFO_DOOR_OPEN * ease(u))},
            'beam_outer': hidden,
            'beam_inner': hidden,
        }),
        sample_prop_clip(contract, 'Open', 1.6, 16, lambda u, _t: {
            'hull': {'pos': (0.0, 0.10 * math.sin(u * math.tau), 0.0)},
            'rim_lights': {'rot': (0.0, u * math.tau, 0.0)},
            'hatch_l': {'rot': (0.0, 0.0, _UFO_DOOR_OPEN)},
            'hatch_r': {'rot': (0.0, 0.0, -_UFO_DOOR_OPEN)},
            'beam_outer': hidden,
            'beam_inner': hidden,
        }),
        sample_prop_clip(contract, 'Close', 1.2, 20, lambda u, _t: {
            'rim_lights': {'rot': (0.0, u * math.tau, 0.0)},
            'hatch_l': {'rot': (0.0, 0.0, _UFO_DOOR_OPEN * (1.0 - ease(u)))},
            'hatch_r': {'rot': (0.0, 0.0, -_UFO_DOOR_OPEN * (1.0 - ease(u)))},
            'beam_outer': hidden,
            'beam_inner': hidden,
        }),
        sample_prop_clip(contract, 'Beam', 2.0, 24, lambda u, _t: {
            'hull': {'pos': (0.0, 0.10 * math.sin(u * math.tau), 0.0)},
            'rim_lights': {'rot': (0.0, u * math.tau * 2.0, 0.0)},
            'hatch_l': {'rot': (0.0, 0.0, _UFO_DOOR_OPEN)},
            'hatch_r': {'rot': (0.0, 0.0, -_UFO_DOOR_OPEN)},
            'beam_outer': {'rot': (0.0, u * math.tau, 0.0),
                           'scale': (0.94 + 0.08 * math.sin(u * math.tau * 2.0), 1.0, 0.94 + 0.08 * math.sin(u * math.tau * 2.0))},
            'beam_inner': {'rot': (0.0, -u * math.tau * 2.0, 0.0),
                           'pos': (0.0, 0.10 * math.sin(u * math.tau * 2.0), 0.0),
                           'scale': (1.0, 1.0, 1.0)},
        }),
    ]


def prop_space_mothership_ufo(part):
    """Hero mothership: stepped hull, ribbed command dome, a ring of engine pods, one large bay door, and a beam."""
    contract = make_contract(
        ['root', 'hull', 'outer_ring', 'hatch', 'beam'],
        {'root': None, 'hull': 'root', 'outer_ring': 'hull', 'hatch': 'hull', 'beam': 'hull'},
        {
            'root': [0.0, 0.0, 0.0],
            'hull': [0.0, 2.80, 0.0],
            'outer_ring': [0.0, 2.80, 0.0],
            'hatch': [0.0, 2.34, -0.78],
            'beam': [0.0, 2.32, 0.0],
        },
    )
    n = 16
    with part.skinned(pk.rigid(root=1.0)):
        part.lathe([(1.00, 0.0), (0.98, 0.06), (0.78, 0.06), (0.76, 0.0)], 12, 'secondary', ao=-0.06)
        for k in range(6):
            angle = math.radians(60 * k)
            part.box(V(math.cos(angle) * 0.88, 0.07, math.sin(angle) * 0.88), (0.12, 0.05, 0.12), 'accent', bevel=0.012, ao=0.22)
    with part.skinned(pk.rigid(hull=1.0)):
        hull = [(1.12, 2.34), (1.50, 2.38), (2.24, 2.58), (2.62, 2.74), (2.72, 2.82), (2.62, 2.90), (2.26, 3.08),
                (1.72, 3.22), (1.66, 3.32), (1.40, 3.40)]
        part.lathe(hull, n, 'primary', cap_start=True, cap_end=True,
                   band_regions=['secondary', 'primary', 'primary', 'metal', 'metal', 'primary', 'primary', 'accent', 'metal'],
                   band_ao=[-0.04, 0.02, 0.04, 0.08, 0.10, 0.06, 0.04, 0.14, 0.08])
        # Viewports on the upper hull and glow studs on the underside.
        for k in range(8):
            angle = math.radians(45 * k)
            point, normal = surface_point(hull[5], hull[6], 0.5, angle, n)
            porthole(part, point, normal, 0.15, depth=0.04, sink=0.04, n=6, frame='metal', glass='eye')
            point, normal = surface_point(hull[1], hull[2], 0.55, angle + math.radians(22.5), n)
            with part.placed(aim(point, normal)):
                part.lathe([(0.17, -0.03), (0.14, 0.05), (0.06, 0.09)], 6, 'accent', cap_end=True, ao=0.26)
        # Command dome with ribs, and a crown spire with rings.
        dome = [(1.30, 3.38), (1.26, 3.70), (1.04, 3.98), (0.70, 4.16), (0.32, 4.26)]
        part.lathe(dome, n, 'eye', cap_end=True, ao=0.22)
        meridian_ribs(part, dome, [math.radians(11.25 + 60 * k) for k in range(6)], 'metal', width=0.045, lift=0.01, ao=0.08)
        part.lathe([(0.34, 4.22), (0.36, 4.30), (0.16, 4.38), (0.12, 4.60)], 8, 'metal', tip_end=V(0, 4.82, 0),
                   band_regions=['metal', 'metal', 'accent'], ao=0.14)
        torus(part, V(0, 4.50, 0), Y, 0.24, 0.035, 8, 'accent', ao=0.22)
        # Bay collar and the beam emitter lens inside the bay.
        part.lathe([(1.14, 2.345), (1.18, 2.26), (1.34, 2.26), (1.42, 2.36)], n, 'accent', ao=0.14)
        part.lathe([(0.72, 2.338), (0.62, 2.31), (0.28, 2.30)], 12, 'eye', cap_end=True, ao=0.28)
    with part.skinned(pk.rigid(outer_ring=1.0)):
        # A thin ring that carries six engine pods.
        torus(part, V(0, 2.82, 0), Y, 2.84, 0.07, 18, 'metal', flat=0.9, ao=0.06)
        for k in range(6):
            angle = k * math.tau / 6
            with part.placed(Matrix.Translation(V(math.cos(angle) * 2.86, 2.82, math.sin(angle) * 2.86)) @ Matrix.Rotation(-angle, 4, 'Y')):
                pillow(part, V(0, 0, 0), (0.50, 0.30, 0.60), 'metal', soft=0.08, ao=0.08)
                part.plate(V(0.25, 0, 0), X, Y, 0.36, 0.14, 0.03, 'accent', shrink=0.80, ao=0.24)
                part.lathe([(0.10, 0.15), (0.07, 0.24)], 6, 'primary', cap_end=True, ao=0.04)
    with part.skinned(pk.rigid(hatch=1.0)):
        part.box(V(0.0, 2.30, 0.0), (1.56, 0.08, 1.56), 'metal', bevel=0.02, corner=0.36, ao=0.06)
        part.plate(V(0.0, 2.26, 0.0), -Y, Z, 1.06, 1.06, 0.022, 'primary', shrink=0.86, corner=0.24, ao=0.02)
        for dz in (-0.26, 0.0, 0.26):
            part.plate(V(0.0, 2.238, dz), -Y, Z, 0.70, 0.10, 0.014, 'accent', shrink=0.84, ao=0.18)
    beam_outer, beam_inner = _tractor_beam(part, 2.32, 0.60, 1.42, 12)
    with part.skinned(pk.rigid(beam=1.0)):
        beam_outer()
        beam_inner()
    return contract


_MOTHERSHIP_DOOR_OPEN = 1.95


def _mothership_clips(contract):
    hidden = {'scale': (0.02, 0.02, 0.02)}
    return [
        sample_prop_clip(contract, 'Idle', 2.4, 20, lambda u, _t: {
            'hull': {'pos': (0.0, 0.16 * math.sin(u * math.tau), 0.0)},
            'outer_ring': {'rot': (0.0, u * math.tau, 0.0)},
            'hatch': {'rot': (0.0, 0.0, 0.0)},
            'beam': hidden,
        }),
        sample_prop_clip(contract, 'Opening', 1.4, 20, lambda u, _t: {
            'outer_ring': {'rot': (0.0, u * math.tau, 0.0)},
            'hatch': {'rot': (_MOTHERSHIP_DOOR_OPEN * ease(u), 0.0, 0.0)},
            'beam': hidden,
        }),
        sample_prop_clip(contract, 'Open', 2.0, 16, lambda u, _t: {
            'hull': {'pos': (0.0, 0.12 * math.sin(u * math.tau), 0.0)},
            'outer_ring': {'rot': (0.0, u * math.tau, 0.0)},
            'hatch': {'rot': (_MOTHERSHIP_DOOR_OPEN, 0.0, 0.0)},
            'beam': hidden,
        }),
        sample_prop_clip(contract, 'Close', 1.4, 20, lambda u, _t: {
            'outer_ring': {'rot': (0.0, u * math.tau, 0.0)},
            'hatch': {'rot': (_MOTHERSHIP_DOOR_OPEN * (1.0 - ease(u)), 0.0, 0.0)},
            'beam': hidden,
        }),
        sample_prop_clip(contract, 'Beam', 2.2, 24, lambda u, _t: {
            'hull': {'pos': (0.0, 0.12 * math.sin(u * math.tau), 0.0)},
            'outer_ring': {'rot': (0.0, u * math.tau * 2.0, 0.0)},
            'hatch': {'rot': (_MOTHERSHIP_DOOR_OPEN, 0.0, 0.0)},
            'beam': {'rot': (0.0, -u * math.tau, 0.0),
                     'scale': (0.94 + 0.08 * math.sin(u * math.tau * 2.0), 1.0, 0.94 + 0.08 * math.sin(u * math.tau * 2.0))},
        }),
    ]


def prop_space_soft_rocket(part):
    """Toy rocket: plump fuselage in sections, three framed portholes, padded fins with foot pods, and a flame."""
    contract = make_contract(
        ['root', 'rocket', 'flame'],
        {'root': None, 'rocket': 'root', 'flame': 'rocket'},
        {'root': [0.0, 0.0, 0.0], 'rocket': [0.0, 0.0, 0.0], 'flame': [0.0, 0.52, 0.0]},
    )
    n = 12
    with part.skinned(pk.rigid(root=1.0)):
        part.lathe([(1.14, 0.0), (1.14, 0.07), (1.04, 0.13), (0.50, 0.13)], n, 'secondary', cap_start=True, cap_end=True,
                   band_ao=[-0.08, -0.02, -0.04])
        part.lathe([(1.00, 0.128), (0.99, 0.15), (0.85, 0.15), (0.84, 0.128)], n, 'accent', ao=0.10)
    with part.skinned(pk.rigid(rocket=1.0)):
        body = [(0.44, 0.58), (0.70, 0.82), (0.88, 1.20), (0.96, 1.70), (0.94, 2.20), (0.82, 2.66), (0.62, 3.04),
                (0.40, 3.34), (0.20, 3.54)]
        part.lathe(body, n, 'skin', cap_start=True, cap_end=True,
                   band_regions=['metal', 'skin', 'skin', 'skin', 'skin', 'accent', 'accent', 'accent'], ao=0.08)
        # Section seams and the nose ball.
        part.lathe([(0.875, 1.13), (0.93, 1.16), (0.935, 1.24), (0.895, 1.27)], n, 'accent', ao=0.10)
        part.lathe([(0.83, 2.60), (0.875, 2.63), (0.865, 2.70), (0.805, 2.73)], n, 'metal', ao=0.10)
        orb(part, (0, 3.62, 0), 0.15, 0.14, 8, 'metal', stacks=3, ao=0.12)
        part.tube([V(0, 3.74, 0), V(0, 3.92, 0)], [0.025, 0.012], 4, 'accent', up=Z, cap_end=True, ao=0.16)
        # Portholes: one large on +Z and two small between the other fins.
        for angle, size in ((90, 0.26), (210, 0.18), (330, 0.18)):
            point, normal = surface_point(body[3], body[4], 0.5, math.radians(angle), n)
            porthole(part, point, normal, size, depth=0.08, sink=0.10, n=8)
        # Three padded fins with foot pods. No fin is below the large porthole.
        for k in range(3):
            with part.placed(Matrix.Rotation(math.radians(k * 120.0 + 90.0), 4, 'Y')):
                puffy_slab(part, [V(0.58, 1.56, 0.0), V(0.98, 1.30, 0.0), V(1.22, 0.80, 0.0), V(1.22, 0.30, 0.0),
                                  V(0.98, 0.30, 0.0), V(0.78, 0.66, 0.0), V(0.58, 0.74, 0.0)], 0.11, 'accent', shrink=0.86, ao=0.08)
                part.lathe([(0.11, 0.10), (0.17, 0.20), (0.17, 0.46), (0.09, 0.60)], 8, 'metal', center=(1.12, 0, 0),
                           cap_start=True, cap_end=True, band_regions=['secondary', 'metal', 'metal'], ao=0.06)
        # Engine bell and three small thrusters.
        part.lathe([(0.30, 0.60), (0.26, 0.50), (0.40, 0.32)], 10, 'metal', two_sided=True, thickness=0.02,
                   inner_region='secondary', ao=0.04)
        for k in range(3):
            angle = math.radians(k * 120.0 + 30.0)
            part.lathe([(0.07, 0.72), (0.10, 0.56)], 6, 'secondary', center=(math.cos(angle) * 0.50, 0, math.sin(angle) * 0.50),
                       cap_end=True, ao=0.0)
    with part.skinned(pk.rigid(flame=1.0)):
        part.lathe([(0.22, 0.46), (0.32, 0.30), (0.20, 0.14)], 8, 'eye', cap_start=True, tip_end=V(0, 0.02, 0), ao=0.28)
        for k in range(4):
            angle = math.radians(k * 90.0 + 45.0)
            spike(part, V(math.cos(angle) * 0.20, 0.38, math.sin(angle) * 0.20), V(math.cos(angle) * 0.40, 0.08, math.sin(angle) * 0.40),
                  0.08, 'accent', n=4, up=Y, ao=0.26)
    return contract


def _soft_rocket_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 1.6, 16, lambda u, _t: {
            'flame': {'scale': (0.72, 0.45 + 0.14 * math.sin(u * math.tau * 2.0), 0.72)},
        }),
        sample_prop_clip(contract, 'Launch', 2.0, 24, lambda u, _t: {
            'rocket': {'pos': (0.0, 1.65 * ease(u), 0.0),
                       'rot': (0.02 * math.sin(u * math.tau * 6.0), 0.0, 0.02 * math.cos(u * math.tau * 6.0))},
            'flame': {'scale': (1.15 + 0.20 * math.sin(u * math.tau * 6.0), 1.35 + 0.35 * pingpong(u), 1.15)},
        }),
    ]


_ROVER_WHEELS = (
    ('wheel_fl', 0.76, 0.78), ('wheel_fr', -0.76, 0.78),
    ('wheel_ml', 0.76, 0.0), ('wheel_mr', -0.76, 0.0),
    ('wheel_rl', 0.76, -0.78), ('wheel_rr', -0.76, -0.78),
)


def prop_space_rover(part):
    """Six-wheel toy rover: padded body, bubble cab, headlight eyes, a camera mast, a turning dish, and lug tyres."""
    contract = make_contract(
        ['root', 'chassis', 'dish', 'wheel_fl', 'wheel_fr', 'wheel_ml', 'wheel_mr', 'wheel_rl', 'wheel_rr'],
        {
            'root': None, 'chassis': 'root', 'dish': 'chassis',
            'wheel_fl': 'root', 'wheel_fr': 'root',
            'wheel_ml': 'root', 'wheel_mr': 'root',
            'wheel_rl': 'root', 'wheel_rr': 'root',
        },
        {
            'root': [0.0, 0.0, 0.0],
            'chassis': [0.0, 0.56, 0.0],
            'dish': [0.0, 1.38, -0.44],
            'wheel_fl': [0.76, 0.28, 0.78],
            'wheel_fr': [-0.76, 0.28, 0.78],
            'wheel_ml': [0.76, 0.28, 0.0],
            'wheel_mr': [-0.76, 0.28, 0.0],
            'wheel_rl': [0.76, 0.28, -0.78],
            'wheel_rr': [-0.76, 0.28, -0.78],
        },
    )
    with part.skinned(pk.rigid(chassis=1.0)):
        pillow(part, V(0.0, 0.58, 0.0), (1.20, 0.44, 2.04), 'skin', soft=0.11, corner=0.14, ao=0.06)
        pillow(part, V(0.0, 0.60, 0.0), (1.24, 0.13, 2.08), 'accent', soft=0.035, corner=0.16, ao=0.10)
        # Mudguards above the front and rear wheels.
        for sx in (-1, 1):
            for wz in (0.78, -0.78):
                pillow(part, V(sx * 0.74, 0.65, wz), (0.30, 0.08, 0.62), 'primary', soft=0.03, corner=0.07, ao=0.02)
        # Bubble cab on a collar.
        with part.placed(Matrix.Translation(V(0.0, 0.78, 0.38))):
            part.lathe([(0.57, -0.02), (0.60, 0.05), (0.53, 0.09)], 10, 'metal', scale_z=1.08, ao=0.06)
            cab = [(0.52, 0.08), (0.52, 0.26), (0.42, 0.48), (0.22, 0.60)]
            part.lathe(cab, 10, 'eye', scale_z=1.08, cap_end=True, ao=0.20)
        # Headlight eyes, bumper bar, and grille.
        for sx in (-0.36, 0.36):
            porthole(part, V(sx, 0.62, 1.01), Z, 0.12, depth=0.05, sink=0.04, n=8)
        part.tube([V(-0.52, 0.42, 1.05), V(0.52, 0.42, 1.05)], [0.05, 0.05], 5, 'metal', up=Y, cap_start=True, cap_end=True, ao=0.04)
        part.plate(V(0.0, 0.60, 1.03), Z, Y, 0.30, 0.10, 0.02, 'secondary', shrink=0.84, ao=-0.04)
        # Rear cargo rack with two canisters.
        pillow(part, V(0.0, 0.98, -0.60), (0.96, 0.40, 0.70), 'primary', soft=0.08, ao=0.04)
        for sx in (-0.26, 0.26):
            part.lathe([(0.15, 1.16), (0.15, 1.34), (0.09, 1.40)], 8, 'accent', center=(sx, 0, -0.76), cap_end=True, ao=0.10)
        # Camera mast with one lens.
        part.tube([V(0.40, 0.78, -0.16), V(0.40, 1.50, -0.16)], [0.04, 0.03], 5, 'metal', up=Z, ao=0.06)
        pillow(part, V(0.40, 1.56, -0.14), (0.30, 0.18, 0.22), 'skin', soft=0.05, ao=0.08)
        porthole(part, V(0.40, 1.56, -0.03), Z, 0.07, depth=0.03, sink=0.02, n=6)
    with part.skinned(pk.rigid(dish=1.0)):
        part.tube([V(0, 1.16, -0.44), V(0, 1.50, -0.44)], [0.05, 0.04], 6, 'metal', up=Z, ao=0.06)
        _dish(part, V(0, 1.52, -0.42), V(0.0, 0.52, 0.86), 0.38)
    for bone, wx, wz in _ROVER_WHEELS:
        with part.skinned(pk.rigid(**{bone: 1.0})):
            with part.placed(Matrix.Translation(V(wx, 0.28, wz)) @ Matrix.Rotation(math.radians(90), 4, 'Z')):
                part.lathe([(0.19, -0.15), (0.28, -0.11), (0.28, 0.11), (0.19, 0.15)], 10, 'secondary', cap_start=True,
                           cap_end=True, ao=-0.04)
                part.lathe([(0.09, -0.19), (0.15, -0.16), (0.15, 0.16), (0.09, 0.19)], 6, 'accent', cap_start=True, cap_end=True,
                           ao=0.12)
                for k in range(4):
                    angle = math.radians(90 * k + 18)
                    part.box(V(math.cos(angle) * 0.275, 0.0, math.sin(angle) * 0.275), (0.05, 0.27, 0.07), 'primary',
                             right=V(math.cos(angle), 0.0, math.sin(angle)), up=Y, ao=0.0)
    return contract


def _rover_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 2.0, 16, lambda u, _t: {
            'dish': {'rot': (0.0, u * math.tau, 0.0)},
        }),
        sample_prop_clip(contract, 'Drive', 1.4, 20, lambda u, _t: {
            'chassis': {'pos': (0.0, 0.025 * math.sin(u * math.tau * 2.0), 0.0)},
            'dish': {'rot': (0.0, u * math.tau, 0.0)},
            'wheel_fl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_fr': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_ml': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_mr': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rr': {'rot': (u * math.tau, 0.0, 0.0)},
        }),
    ]


def prop_space_satellite(part):
    """Toy satellite on a display pylon: drum body with a sensor eye, cell-grid solar wings, a dish, and whiskers."""
    contract = make_contract(
        ['root', 'body', 'wing_l', 'wing_r', 'dish'],
        {'root': None, 'body': 'root', 'wing_l': 'body', 'wing_r': 'body', 'dish': 'body'},
        {
            'root': [0.0, 0.0, 0.0],
            'body': [0.0, 1.56, 0.0],
            'wing_l': [0.42, 1.56, 0.0],
            'wing_r': [-0.42, 1.56, 0.0],
            'dish': [0.0, 1.98, 0.0],
        },
    )
    with part.skinned(pk.rigid(root=1.0)):
        part.lathe([(0.46, 0.0), (0.46, 0.07), (0.36, 0.16), (0.10, 0.26), (0.07, 1.16)], 8, 'secondary',
                   cap_start=True, band_regions=['secondary', 'accent', 'secondary', 'metal'], band_ao=[-0.06, 0.08, -0.04, 0.04])
    with part.skinned(pk.rigid(body=1.0)):
        part.lathe([(0.16, 1.12), (0.24, 1.20), (0.36, 1.24), (0.43, 1.34), (0.43, 1.78), (0.36, 1.88), (0.20, 1.92)], 8, 'skin',
                   cap_start=True, cap_end=True, band_regions=['metal', 'metal', 'accent', 'skin', 'accent', 'metal'], ao=0.08)
        porthole(part, V(0.0, 1.56, 0.40), Z, 0.15, depth=0.05, sink=0.02, n=8)
        porthole(part, V(0.0, 1.56, -0.40), -Z, 0.09, depth=0.04, sink=0.02, n=6, glass='accent')
        for sx in (-1, 1):
            part.tube([V(sx * 0.16, 1.86, -0.14), V(sx * 0.42, 2.28, -0.30)], [0.018, 0.012], 4, 'metal', up=Z, ao=0.06)
            orb(part, (sx * 0.42, 2.30, -0.30), 0.045, 0.045, 5, 'accent', stacks=2, ao=0.24)
    for bone, sx in (('wing_l', 1), ('wing_r', -1)):
        with part.skinned(pk.rigid(**{bone: 1.0})):
            part.tube([V(sx * 0.40, 1.56, 0.0), V(sx * 0.52, 1.56, 0.0)], [0.05, 0.05], 5, 'metal', up=Y, ao=0.04)
            pillow(part, V(sx * 1.08, 1.56, 0.0), (1.16, 0.52, 0.06), 'primary', soft=0.018, corner=0.05, ao=0.04)
            for k in (-1, 0, 1):
                for side in (-1, 1):
                    part.plate(V(sx * (1.08 + k * 0.36), 1.56, side * 0.03), Z * side, Y, 0.31, 0.40, 0.014, 'eye', shrink=0.88,
                               ao=0.16)
    with part.skinned(pk.rigid(dish=1.0)):
        _dish(part, V(0.0, 1.92, 0.0), V(0.0, 1.0, 0.18), 0.40, inner='metal')
    return contract


def _satellite_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 2.4, 20, lambda u, _t: {
            'body': {'pos': (0.0, 0.08 * math.sin(u * math.tau), 0.0), 'rot': (0.0, 0.14 * math.sin(u * math.tau), 0.0)},
            'dish': {'rot': (0.18 * math.sin(u * math.tau), u * math.tau, 0.0)},
        }),
        sample_prop_clip(contract, 'Deploy', 1.4, 20, lambda u, _t: {
            'wing_l': {'rot': (0.0, 1.35 * (1.0 - ease(u)), 0.0)},
            'wing_r': {'rot': (0.0, -1.35 * (1.0 - ease(u)), 0.0)},
        }),
    ]


def prop_space_planet_orrery(part):
    """Orrery: a banded ringed planet that turns, and a cratered moon on an orbit arm with a counterweight."""
    contract = make_contract(
        ['root', 'planet', 'moon_arm'],
        {'root': None, 'planet': 'root', 'moon_arm': 'root'},
        {'root': [0.0, 0.0, 0.0], 'planet': [0.0, 1.42, 0.0], 'moon_arm': [0.0, 1.42, 0.0]},
    )
    with part.skinned(pk.rigid(root=1.0)):
        part.lathe([(0.56, 0.0), (0.56, 0.08), (0.44, 0.20), (0.14, 0.32), (0.10, 0.90)], 8, 'secondary',
                   cap_start=True, cap_end=True, band_regions=['secondary', 'accent', 'secondary', 'metal'],
                   band_ao=[-0.06, 0.08, -0.04, 0.04])
    with part.skinned(pk.rigid(planet=1.0)):
        part.tube([V(0, 0.90, 0), V(0, 1.00, 0)], [0.05, 0.05], 6, 'metal', up=Z, ao=0.04)
        with part.placed(Matrix.Translation(V(0, 1.44, 0)) @ Matrix.Rotation(math.radians(18), 4, 'Z')):
            orb(part, (0, 0, 0), 0.56, 0.54, 10, 'primary', stacks=6, pole=0.30,
                band_regions=['secondary', 'primary', 'skin', 'primary', 'accent', 'secondary'], ao=0.08)
            part.lathe([(0.72, -0.03), (1.06, -0.02), (1.06, 0.02), (0.72, 0.03), (0.72, -0.03)], 14, 'accent', ao=0.14)
    with part.skinned(pk.rigid(moon_arm=1.0)):
        part.lathe([(0.16, 0.90), (0.22, 0.94), (0.16, 0.98)], 8, 'metal', ao=0.08)
        part.tube([V(-0.56, 0.94, 0.0), V(1.28, 0.94, 0.0), V(1.28, 1.36, 0.0)], [0.03, 0.03, 0.025], 4, 'metal', up=Z, ao=0.04)
        orb(part, (-0.60, 0.94, 0.0), 0.10, 0.10, 6, 'accent', stacks=3, ao=0.14)
        moon = V(1.28, 1.58, 0.0)
        orb(part, moon, 0.25, 0.25, 8, 'skin', stacks=4, ao=0.10)
        for normal in (V(0.5, 0.4, 0.76), V(-0.6, 0.2, -0.7), V(0.7, -0.3, -0.5)):
            normal = normal.normalized()
            crater(part, moon + normal * 0.236, normal, 0.075, rim='skin', floor='secondary', height=0.02, sink=0.04, n=6)
    return contract


def _orrery_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 3.0, 20, lambda u, _t: {
            'planet': {'rot': (0.0, u * math.tau, 0.0)},
            'moon_arm': {'rot': (0.0, -u * math.tau, 0.0)},
        }),
    ]


SPACE_STATIC_PROPS = [
    (prop_space_lunar_tile, 'Cratered Moon Ground Tile'),
    (prop_space_pad_tile, 'Starbase Launchpad Tile'),
    (prop_space_dome_base, 'Bubble-Dome Habitat Base'),
    (prop_space_dome_greenhouse, 'Bubble Bio-Dome'),
    (prop_space_airlock_corridor, 'Station Airlock Corridor'),
    (prop_space_mini_moon, 'Chunky Cratered Moon'),
    (prop_space_ringed_planet, 'Ringed Toy Planet'),
    (prop_space_asteroid_cluster, 'Floating Asteroid Cluster'),
    (prop_space_beacon_lamp, 'Starbase Beacon Lamp'),
    (prop_space_cargo_pod, 'Rounded Space Cargo Pod'),
    (prop_space_comm_tower, 'Bubble Comm Relay Tower'),
    (prop_space_station_bay, 'Space Station Module Bay'),
    (prop_space_energy_crystal, 'Alien Plasma Crystal Cluster'),
]

SPACE_ANIMATED_PROPS = [
    (prop_space_ufo_saucer, _ufo_saucer_clips, 'Alien UFO Saucer'),
    (prop_space_mothership_ufo, _mothership_clips, 'Alien Mothership Saucer'),
    (prop_space_soft_rocket, _soft_rocket_clips, 'Chunky Toy Rocket'),
    (prop_space_rover, _rover_clips, 'Chunky Lunar Rover'),
    (prop_space_satellite, _satellite_clips, 'Toy Orbit Satellite'),
    (prop_space_planet_orrery, _orrery_clips, 'Spinning Planet Orrery'),
]
