"""Original WW2 ruined shells, interiors, memorials, backdrops, mud ground and extra vehicles in glTF metres.

The build centres each prop on its X and Z bounds and puts its lowest point at Y = 0.

Ruined shells fill a 6 x 4 m lot like the town bodies. Party walls meet at X = +/-3.
The front plane is Z = 1.85 and faces +Z. Storeys are 2.7 m high. A shell has no
separate roof: its broken rafters stay in the same prop.
Interior sets fit inside a 6 x 4 m lot. Put them on the floor at Y = .10 of the lot.
Shop signs fit on a front plane at Z = 0 and face +Z.
Mud slabs fill a 6 m cell. Their edges stay at Y = .24, so they meet field and road tiles.
Backdrops stand beyond the play area. Their low front faces +Z.
Vehicles face +Z. The submarine has its keel at Y = 0 and its waterline at Y = 1.35.
Place it at water height minus 1.35.
"""

from math import cos, exp, hypot, pi, sin

from mathutils import Matrix
from polykit import V, X, Y, Z
from props_environment_ww2 import block, entry, road, section
from props_environment_ww2_armour import disc, quad, track, track_grousers, wheel
from props_environment_ww2_finish import extrusion
from props_environment_ww2_front import bag, brick_chunks, jitter, rod
from props_environment_ww2_townscape import smoke_plume, wreck_fire


def patch(p, points, region, toward=Y, ao=0.0):
    p.face([p.vert(v) for v in points], region, toward=toward, ao=ao)


# ---- Ruined multi-storey shells -------------------------------------------------------

def ruin_shell(p, storeys):
    """A blown-out terrace shell with thick 0.26 m masonry walls, stepped brick crests, recessed window reveals,
    crooked hanging shutters, exposed wallpapered chimney breasts, splintered joists, broken stair and shattered rafters."""
    h = 2.7 * storeys
    zf = 1.85
    wt = 0.26
    block(p, -3, 3, 0, 0.10, -2, 2, 'metal')
    # Left party wall stands nearly to the eaves with thick masonry and staggered broken brick teeth.
    for i, (z0, z1, top) in enumerate(((-2, -0.9, h), (-0.9, 0.2, h - 0.75), (0.2, 1.1, h - 1.95), (1.1, 1.95, h - 1.25))):
        block(p, -3, -3 + wt, 0.10, top, z0, z1, 'skin', 0.02 * (i % 2))
        block(p, -3.01, -3 + wt + 0.01, top - 0.14, top + 0.02, z0 + 0.005, z1 - 0.005, 'secondary', 0.08)
        for b_idx in range(3):
            bz = z0 + 0.14 + b_idx * ((z1 - z0 - 0.28) / 2.0)
            bh = 0.08 + 0.12 * ((i + b_idx) % 3) / 2.0
            block(p, -2.99, -3 + wt - 0.02, top + 0.02, top + 0.02 + bh, bz - 0.11, bz + 0.11, 'secondary',
                  jitter(i * 5 + b_idx, 0.06))
    # Right party wall has collapsed into the adjacent lot with stepped jagged masonry.
    for i, (z0, z1, top) in enumerate(((-2, -1.0, h * 0.62), (-1.0, 0.2, h * 0.36), (0.2, 1.95, 1.25))):
        block(p, 3 - wt, 3, 0.10, top, z0, z1, 'skin', -0.02 * (i % 2))
        block(p, 3 - wt - 0.01, 3.01, top - 0.12, top + 0.02, z0 + 0.005, z1 - 0.005, 'secondary', 0.08)
        for b_idx in range(2):
            bz = z0 + 0.25 + b_idx * ((z1 - z0 - 0.5))
            block(p, 3 - wt + 0.02, 2.98, top + 0.02, top + 0.14 + 0.06 * b_idx, bz - 0.12, bz + 0.12, 'secondary', 0.04)
    # Thick back wall keeps piers and spandrels with stone sills & broken brick teeth.
    for i, (x0, x1, top) in enumerate(((-3 + wt, -2.02, h - 0.28), (-0.58, 0.58, h - 1.08), (2.02, 3 - wt, h * 0.56))):
        block(p, x0, x1, 0.10, top, -2, -2 + wt, 'skin')
        block(p, x0 + 0.05, x1 - 0.05, top, top + 0.14, -1.98, -2 + wt - 0.02, 'secondary', 0.06)
    for k in range(storeys):
        y = 0.10 + 2.7 * k
        for x0, x1 in ((-2.02, -0.58), (0.58, 2.02)):
            if k == storeys - 1 and x0 > 0:
                continue
            block(p, x0, x1, y, y + 0.85, -2, -2 + wt, 'skin' if k % 2 == 0 else 'primary', 0.04 * k)
            block(p, x0 - 0.06, x1 + 0.06, y + 0.85, y + 0.94, -2.04, -2 + wt + 0.04, 'secondary', 0.08)
    # Thick front masonry piers, shop fascia, stone sills, lintels, quoins & crooked hanging shutter.
    for x0, x1, top in ((-3 + wt, -2.08, h - 0.18), (-0.48, 0.48, h - 1.55), (2.08, 3 - wt, h * 0.48)):
        block(p, x0, x1, 0.10, top, zf - 0.13, zf + 0.13, 'skin')
        block(p, x0 + 0.06, x1 - 0.06, top, top + 0.15, zf - 0.11, zf + 0.11, 'secondary', 0.06)
    # Alternating corner quoins on the standing left front pier.
    for q in range(int((h - 0.8) / 0.54)):
        qy = 0.55 + q * 0.54
        qw = 0.36 if q % 2 == 0 else 0.24
        block(p, -3.0, -3.0 + qw, qy + 0.03, qy + 0.50, zf + 0.12, zf + 0.16, 'skin', 0.06)
    block(p, -2.81, 0.9, 2.45, 2.95, zf - 0.11, zf + 0.16, 'accent', 0.04)
    block(p, -2.84, 0.92, 2.95, 3.04, zf - 0.10, zf + 0.21, 'secondary', 0.08)
    block(p, -2.08, -0.48, 0.10, 0.62, zf - 0.13, zf + 0.13, 'skin')
    for k in range(1, storeys):
        y = 2.7 * k
        block(p, -2.08, -0.48, y + 0.20, y + 1.0, zf - 0.13, zf + 0.13, 'skin')
        block(p, -2.16, -0.40, y + 0.92, y + 1.02, zf - 0.13, zf + 0.22, 'secondary', 0.08)
        if k == 1:
            block(p, 0.48, 1.62, y + 0.20, y + 0.78, zf - 0.13, zf + 0.13, 'skin')
            # Crooked broken shutter hanging off the first-floor jamb.
            p.box((-2.25, y + 1.56, zf + 0.18), (0.36, 1.08, 0.04), 'primary',
                  right=V(0.92, -0.35, 0.18).normalized(), ao=0.04)
            for sl in range(4):
                p.box((-2.25, y + 1.22 + sl * 0.22, zf + 0.205), (0.28, 0.03, 0.03), 'secondary',
                      right=V(0.92, -0.35, 0.18).normalized(), ao=-0.04)
    # Multi-storey exposed wallpaper, wainscot dado rail & recessed chimney breast fireplaces on left party wall.
    for k in range(storeys):
        y = 0.10 + 2.7 * k
        top = min(y + 2.52, h - 0.35 - 0.8 * (k == storeys - 1))
        patch(p, [V(-3 + wt + 0.004, y + 0.88, -1.72), V(-3 + wt + 0.004, y + 0.88, 0.15),
                  V(-3 + wt + 0.004, top, 0.15), V(-3 + wt + 0.004, top, -1.72)], 'primary', X, 0.04 * k)
        patch(p, [V(-3 + wt + 0.004, y + 0.06, -1.72), V(-3 + wt + 0.004, y + 0.06, 0.15),
                  V(-3 + wt + 0.004, y + 0.88, 0.15), V(-3 + wt + 0.004, y + 0.88, -1.72)], 'secondary', X, -0.05)
        block(p, -3 + wt, -3 + wt + 0.05, y + 0.85, y + 0.91, -1.72, 0.15, 'skin', 0.04)
        # Chimney breast + hearth opening + mantel shelf.
        block(p, -3 + wt, -3 + wt + 0.24, y, top, -1.32, -0.38, 'skin', -0.04)
        patch(p, [V(-3 + wt + 0.245, y + 0.08, -1.16), V(-3 + wt + 0.245, y + 0.08, -0.54),
                  V(-3 + wt + 0.245, y + 0.98, -0.64), V(-3 + wt + 0.245, y + 0.98, -1.06)], 'eye', X, -0.10)
        block(p, -3 + wt, -3 + wt + 0.32, y + 1.06, y + 1.14, -1.38, -0.32, 'secondary', 0.06)
    # Dense timber floor joists + overhanging splintered floorboards + snapped hanging joists.
    for k in range(1, storeys):
        y = 2.7 * k
        for i, x in enumerate((-2.52, -2.02, -1.52, -1.02, -0.52, -0.02, 0.48)):
            if i < 4:
                block(p, x - 0.055, x + 0.055, y - 0.12, y + 0.10, -1.74, 1.72, 'secondary', 0.03 * (i % 3))
            else:
                end = V(x + 0.22, y - 0.45 - 0.28 * (i - 4), 0.35 - 0.55 * (i - 4))
                rod(p, (x, y, -1.74), end, 0.065, 'secondary', n=4)
        for b_idx in range(6):
            bx0 = -2.74 + b_idx * 0.31
            end_z = 1.15 - 0.18 * ((b_idx * 3 + k) % 4)
            block(p, bx0, bx0 + 0.29, y + 0.10, y + 0.145, -1.74, end_z, 'secondary', jitter(b_idx + k * 7, 0.05))
    # Broken wooden stair with stringer, risers, treads and snapped balustrade posts climbing the left wall.
    run = V(0, 2.1, -2.6)
    p.box(V(-2.60, 0.10 + run.y / 2, 1.1 + run.z / 2), (0.09, 0.28, run.length), 'secondary',
          up=V(0, 2.6, 2.1).normalized(), right=X)
    p.box(V(-1.98, 0.10 + run.y / 2, 1.1 + run.z / 2), (0.08, 0.26, run.length), 'secondary',
          up=V(0, 2.6, 2.1).normalized(), right=X)
    for i in range(6):
        t = (i + 0.5) / 6.4
        ty = 0.10 + run.y * t
        tz = 1.1 + run.z * t
        block(p, -2.74, -1.96, ty - 0.045, ty, tz - 0.14, tz + 0.14, 'secondary', 0.06 - 0.02 * i)
        if i in (0, 2, 4):
            rod(p, (-1.98, ty, tz), (-1.98, ty + 0.72 - 0.12 * (i == 4), tz), 0.028, 'secondary', n=4)
    # Shattered roof rafters, purlin, lath battens and sagging slate roof slab hanging from the high wall head.
    top = h
    for i, z in enumerate((-1.78, -1.18, -0.58, 0.05)):
        rod(p, (-2.85, top, z), (-0.45 + 0.42 * i, top - 1.55 - 0.32 * i, z + 0.32), 0.07, 'secondary', n=4)
    for l_idx in range(3):
        rod(p, (-2.6 + l_idx * 0.55, top - 0.25 - l_idx * 0.36, -1.85),
            (-2.6 + l_idx * 0.55, top - 0.25 - l_idx * 0.36, -0.25), 0.028, 'secondary', n=4)
    p.box((-1.95, top - 0.52, -1.25), (1.7, 0.08, 1.35), 'metal', right=V(0.8, -0.55, 0).normalized(), ao=-0.04)
    # Rich fallen masonry mound, timber beam and scattered bricks filling the ground floor.
    brick_chunks(p, 71, [(1.4, 0.10, 0.4, 0.42), (0.6, 0.10, -1.2, 0.38), (2.4, 0.4, 0.7, 0.4),
                         (-0.4, 0.10, 0.9, 0.3), (1.9, 0.55, -0.5, 0.36), (0.9, 0.32, 0.1, 0.32),
                         (2.1, 0.25, 1.2, 0.30), (0.1, 0.10, -0.3, 0.28)])
    p.box((1.7, 0.48, -0.2), (1.7, 0.76, 2.1), 'secondary', taper=(0.35, 0.6), right=V(1, 0, 0.3).normalized(),
          ao=-0.04)
    rod(p, (0.4, 0.12, 1.2), (2.3, 0.92, -0.9), 0.075, 'secondary', n=4)


# ---- Interiors ------------------------------------------------------------------------

def bunk_room(p):
    """Two double bunks, two folding cots, a footlocker and a stove. The door lane at X = 0 stays clear."""
    for x in (-2.2, 2.2):
        for dx in (-0.4, 0.4):
            for z in (-1.75, 0.1):
                rod(p, (x + dx, 0, z), (x + dx, 1.75, z), 0.03, 'metal', n=4)
        for y in (0.38, 1.3):
            block(p, x - 0.42, x + 0.42, y, y + 0.06, -1.78, 0.13, 'metal')
            block(p, x - 0.38, x + 0.38, y + 0.06, y + 0.2, -1.74, 0.09, 'skin', 0.04)
            block(p, x - 0.39, x + 0.39, y + 0.15, y + 0.22, -0.9, 0.1, 'primary', -0.04)
            block(p, x - 0.26, x + 0.26, y + 0.2, y + 0.3, -1.72, -1.4, 'skin', 0.12)
    for x in (-0.9, 0.9):
        block(p, x - 0.36, x + 0.36, 0.38, 0.44, -1.8, 0.1, 'primary', 0.02)
        for z in (-1.6, -0.1):
            rod(p, (x - 0.34, 0, z - 0.12), (x + 0.34, 0.38, z + 0.12), 0.02, 'secondary', n=3, caps=False)
            rod(p, (x + 0.34, 0, z - 0.12), (x - 0.34, 0.38, z + 0.12), 0.02, 'secondary', n=3, caps=False)
        block(p, x - 0.3, x + 0.3, 0.44, 0.5, -1.7, -1.4, 'skin', 0.1)
    block(p, -2.5, -1.9, 0, 0.42, 0.45, 0.85, 'secondary', 0.04)
    block(p, -2.52, -1.88, 0.42, 0.46, 0.43, 0.87, 'metal')
    p.lathe([(0.26, 0), (0.28, 0.62), (0.18, 0.74)], 6, 'metal', center=(2.3, 0, 1.2), cap_end=True)
    rod(p, (2.3, 0.74, 1.2), (2.3, 2.6, 1.2), 0.06, 'metal', n=4)
    block(p, 1.7, 2.75, 1.5, 1.55, -1.82, -1.55, 'secondary')
    for i, x in enumerate((1.85, 2.15, 2.45)):
        block(p, x - 0.1, x + 0.1, 1.55, 1.75 + 0.05 * i, -1.8, -1.6, ('primary', 'accent', 'skin')[i])


def parlour_set(p):
    """An upright piano, a wardrobe and a laid dining table. The door lane at X = 0 stays clear."""
    # The piano stands on the left wall. Its keys face +X.
    block(p, -2.8, -2.2, 0.08, 1.3, -1.6, -0.2, 'secondary', -0.02)
    block(p, -2.2, -1.95, 0.72, 0.8, -1.55, -0.25, 'secondary')
    block(p, -2.2, -1.97, 0.8, 0.84, -1.5, -0.3, 'skin', 0.12)
    for z in (-1.38, -1.18, -0.98, -0.78, -0.58, -0.38):
        block(p, -2.2, -2.05, 0.84, 0.87, z - 0.04, z + 0.04, 'eye')
    block(p, -2.84, -2.16, 1.3, 1.36, -1.64, -0.16, 'secondary', 0.06)
    block(p, -2.21, -2.17, 0.95, 1.2, -1.1, -0.7, 'skin', 0.1)
    for z in (-1.5, -0.3):
        block(p, -2.2, -2.1, 0, 0.72, z - 0.04, z + 0.04, 'secondary', -0.06)
    block(p, -1.8, -1.45, 0, 0.5, -1.1, -0.75, 'secondary', 0.02)
    p.lathe([(0.07, 1.36), (0.11, 1.62)], 5, 'accent', center=(-2.5, 0, -0.5), cap_start=True, cap_end=True)
    # The wardrobe has one door ajar.
    block(p, 1.6, 2.7, 0.08, 2.1, -1.82, -1.25, 'secondary', -0.04)
    block(p, 1.55, 2.75, 2.1, 2.22, -1.86, -1.2, 'secondary', 0.08)
    block(p, 2.17, 2.68, 0.22, 2.0, -1.25, -1.21, 'primary', 0.04)
    p.box((1.86, 1.11, -1.0), (0.04, 1.78, 0.5), 'primary', right=Z, up=Y, ao=-0.04)
    for x in (1.65, 2.65):
        block(p, x - 0.04, x + 0.04, 0, 0.08, -1.8, -1.28, 'secondary')
    # The dining table is laid for four.
    block(p, -1.2, 0.6, 0.72, 0.78, 0.3, 1.3, 'secondary', 0.04)
    block(p, -1.24, 0.64, 0.66, 0.79, 0.26, 1.34, 'skin', 0.1)
    for x in (-1.1, 0.5):
        for z in (0.4, 1.2):
            block(p, x - 0.04, x + 0.04, 0, 0.66, z - 0.04, z + 0.04, 'secondary')
    for x, z in ((-0.75, 0.48), (0.15, 0.48), (-0.75, 1.12), (0.15, 1.12)):
        block(p, x - 0.13, x + 0.13, 0.79, 0.81, z - 0.11, z + 0.11, 'accent', 0.14)
    p.lathe([(0.06, 0.79), (0.04, 1.0), (0.09, 1.08)], 5, 'eye', center=(-0.3, 0, 0.8), cap_start=True)
    for x, z, s in ((-0.75, 0.0, 1), (0.15, 0.0, 1), (-0.75, 1.6, -1), (0.15, 1.6, -1)):
        block(p, x - 0.22, x + 0.22, 0.42, 0.47, z - 0.2, z + 0.2, 'secondary', 0.04)
        block(p, x - 0.22, x + 0.22, 0, 0.42, z - 0.16, z + 0.16, 'secondary', -0.08)
        block(p, x - 0.22, x + 0.22, 0.47, 1.0, z - s * 0.2 - 0.03, z - s * 0.2 + 0.03, 'secondary', 0.02)


# ---- Street dressing -----------------------------------------------------------------------

def shop_signs(p):
    """A fascia, a hanging bracket sign and two enamel adverts. Fit on a front plane at Z = 0."""
    block(p, -2.7, 2.7, 2.48, 2.92, 0, 0.08, 'accent', 0.04)
    block(p, -2.78, 2.78, 2.92, 2.98, -0.02, 0.12, 'secondary', 0.06)
    letters = (-2.2, -1.75, -1.3, -0.85, -0.4, 0.05, 0.5, 0.95, 1.4)
    for i, x in enumerate(letters):
        w = 0.15 if i % 3 else 0.2
        patch(p, [V(x, 2.58, 0.082), V(x + w, 2.58, 0.082), V(x + w, 2.82, 0.082), V(x, 2.82, 0.082)], 'eye', Z, 0.04)
    # The bracket sign hangs clear of a 2.1 m door head.
    rod(p, (2.3, 3.55, 0.02), (2.3, 3.55, 0.95), 0.03, 'metal', n=4)
    rod(p, (2.3, 3.2, 0.02), (2.3, 3.55, 0.6), 0.02, 'metal', n=3)
    p.box((2.3, 3.12, 0.72), (0.04, 0.62, 0.62), 'skin', ao=0.04)
    for side in (-1, 1):
        x = 2.3 + side * 0.022
        patch(p, [V(x, 2.92, 0.52), V(x, 2.92, 0.92), V(x, 3.32, 0.92), V(x, 3.32, 0.52)], 'accent', V(side, 0, 0), 0.02)
    for x, y, w, h, region in ((-2.5, 1.0, 0.55, 0.8, 'primary'), (-1.75, 1.25, 0.4, 0.5, 'accent')):
        block(p, x - w / 2, x + w / 2, y, y + h, 0, 0.03, region, 0.08)
        patch(p, [V(x - w * 0.35, y + h * 0.55, 0.032), V(x + w * 0.35, y + h * 0.55, 0.032),
                  V(x + w * 0.35, y + h * 0.8, 0.032), V(x - w * 0.35, y + h * 0.8, 0.032)], 'skin', Z, 0.04)


def parachute(p):
    """A spent canopy dragged over the ground with its cords and pack. The pack lies at -Z."""
    n = 8
    rings = []
    for j, (r, lift) in enumerate(((0.1, 0.9), (1.2, 0.85), (2.1, 0.5), (2.7, 0.05))):
        ring = []
        for k in range(n):
            a = k * 2 * pi / n
            fold = 1 + 0.14 * cos(2 * a) + jitter(j * 9 + k, 0.08)
            x, z = r * fold * cos(a), r * fold * sin(a) * 0.7 + 1.2
            # The wind lifts the far half. The near half lies flat.
            y = max(0.04, lift * (0.6 + 0.4 * sin(a)) + (0.25 if j and k in (1, 2) else 0))
            ring.append(V(x, y, z))
        rings.append(ring)
    p.loft(rings, 'skin', two_sided=True, thickness=0.006, cap_start=True,
           band_regions=['skin', 'accent', 'skin'], inner_ao=-0.12)
    for k in (0, 2, 4, 6):
        edge = rings[-1][k]
        rod(p, (edge.x, edge.y + 0.02, edge.z), (0.1 * cos(k), 0.08, -1.8), 0.012, 'secondary', n=3, caps=False)
    p.box((0, 0.13, -1.85), (0.42, 0.26, 0.34), 'primary', bevel=0.02, ao=-0.04)
    for x in (-0.12, 0.12):
        p.box((x, 0.27, -1.85), (0.05, 0.02, 0.36), 'secondary')


def war_memorial(p):
    """A stepped stone memorial cross with a bronze plaque, wreaths and chain posts."""
    for k, (w, y0, y1) in enumerate(((3.2, 0, 0.18), (2.5, 0.18, 0.36), (1.8, 0.36, 0.54))):
        block(p, -w / 2, w / 2, y0, y1, -w / 2, w / 2, 'skin', 0.04 * k - 0.04)
    block(p, -0.6, 0.6, 0.54, 1.9, -0.6, 0.6, 'skin', 0.02)
    block(p, -0.68, 0.68, 1.9, 2.04, -0.68, 0.68, 'skin', 0.08)
    p.box((0, 3.25, 0), (0.42, 2.42, 0.42), 'skin', taper=0.8, ao=0.04)
    block(p, -0.62, 0.62, 3.6, 3.9, -0.12, 0.12, 'skin', 0.06)
    block(p, -0.42, 0.42, 0.85, 1.65, 0.6, 0.63, 'accent', 0.04)
    for y in (1.05, 1.22, 1.39):
        patch(p, [V(-0.3, y, 0.632), V(0.3, y, 0.632), V(0.3, y + 0.07, 0.632), V(-0.3, y + 0.07, 0.632)], 'eye', Z)
    # Wreaths rest against the plinth.
    for x, z, ry in ((-0.35, 1.0, 0.1), (0.4, 0.95, -0.15), (0.95, -0.2, 1.5)):
        with p.placed(Matrix.Translation(V(x, 0.82, z)) @ Matrix.Rotation(ry, 4, 'Y') @
                      Matrix.Rotation(pi / 2 - 0.3, 4, 'X')):
            p.lathe([(0.26, -0.04), (0.3, 0), (0.26, 0.04)], 8, 'hair', cap_start=False, cap_end=False)
            p.box((0.0, 0.0, 0.27), (0.1, 0.06, 0.08), 'accent', ao=0.1)
    # Chain posts mark the lawn round the memorial.
    corners = [(-2.1, -2.1), (2.1, -2.1), (2.1, 2.1), (-2.1, 2.1)]
    for x, z in corners:
        p.box((x, 0.36, z), (0.16, 0.72, 0.16), 'skin', taper=0.7, ao=0.04)
    for (ax, az), (bx, bz) in zip(corners, corners[1:] + corners[:1]):
        rod(p, (ax, 0.58, az), ((ax + bx) / 2, 0.44, (az + bz) / 2), 0.015, 'metal', n=3, caps=False)
        rod(p, ((ax + bx) / 2, 0.44, (az + bz) / 2), (bx, 0.58, bz), 0.015, 'metal', n=3, caps=False)


def battle_debris(p):
    """Fine street debris: brick chunks, spent cases, a helmet, a broken rifle, papers and a door plank."""
    brick_chunks(p, 91, [(-1.2, 0, -0.4, 0.24), (-0.8, 0, 0.5, 0.2), (0.9, 0, -0.6, 0.26), (1.3, 0, 0.35, 0.18),
                         (-0.2, 0, -0.8, 0.16), (0.3, 0, 0.75, 0.22)])
    for i, (x, z) in enumerate(((0.1, -0.1), (0.25, 0.05), (0.05, 0.2), (-0.35, -0.25))):
        a = i * 1.9
        p.prism(V(x, 0.03, z), V(x + 0.14 * cos(a), 0.03, z + 0.14 * sin(a)), 0.03, 0.028, 5, 'accent', ao=0.1)
    p.lathe([(0.17, 0.0), (0.16, 0.06), (0.1, 0.12)], 6, 'primary', center=(-0.6, 0, -0.05), cap_start=True,
            tip_end=V(-0.6, 0.15, -0.05))
    p.box((0.55, 0.04, 0.15), (0.9, 0.05, 0.07), 'secondary', right=V(0.9, 0, 0.45).normalized())
    p.box((0.05, 0.04, -0.07), (0.45, 0.04, 0.05), 'metal', right=V(0.95, 0.1, 0.3).normalized())
    for i, (x, z) in enumerate(((-1.0, 0.15), (0.75, -0.25), (1.6, -0.1))):
        a = i * 1.1
        c, s = cos(a), sin(a)
        pts = [V(x + u * c - v * s, 0.012 + 0.004 * i, z + u * s + v * c) for u, v in
               ((-0.14, -0.1), (0.14, -0.1), (0.14, 0.1), (-0.14, 0.1))]
        patch(p, pts, 'skin', Y, 0.12)
    p.box((-0.3, 0.05, 0.6), (1.4, 0.05, 0.22), 'secondary', right=V(1, 0.06, -0.35).normalized(), ao=-0.04)
    p.box((1.6, 0.08, 0.7), (0.3, 0.16, 0.18), 'primary', ao=-0.04)


# ---- Ground -------------------------------------------------------------------------------

def mud_surface(p, height, region_at, n=8, half=3.0, skirt=True):
    """A height field over a square cell. The edges keep the height of `height` at the border."""
    step = 2 * half / n
    grid = [[V(-half + i * step, height(-half + i * step, -half + j * step), -half + j * step) for i in range(n + 1)]
            for j in range(n + 1)]
    for j in range(n):
        for i in range(n):
            a, b, c, d = grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]
            mid = (a + b + c + d) / 4
            region, shade = region_at(mid, i, j)
            patch(p, [a, b, c], region, Y, shade)
            patch(p, [a, c, d], region, Y, shade + 0.02)
    if skirt:
        for (x0, z0), (x1, z1), out in (((-half, -half), (half, -half), -Z), ((half, -half), (half, half), X),
                                        ((half, half), (-half, half), Z), ((-half, half), (-half, -half), -X)):
            patch(p, [V(x0, 0, z0), V(x1, 0, z1), V(x1, height(x1, z1), z1), V(x0, height(x0, z0), z0)],
                  'secondary', out)
        patch(p, [V(-half, 0, -half), V(half, 0, -half), V(half, 0, half), V(-half, 0, half)], 'secondary', -Y)
    return grid


def crater_dip(x, z, cx, cz, r, depth):
    d = hypot(x - cx, z - cz) / r
    if d < 1:
        return -depth * (1 - d * d)
    return 0.16 * depth * exp(-((d - 1.15) / 0.3) ** 2)


def mud_slab(p, kind):
    """Churned mud for no man's land. `kind` is 'churned', 'cratered' or 'edge'."""
    craters = {'churned': ((0.9, -1.0, 0.9, 0.25),), 'cratered': ((-0.8, -0.6, 1.6, 0.6), (1.7, 1.6, 0.9, 0.35)),
               'edge': ((0.6, 0.9, 0.8, 0.22),)}[kind]

    def height(x, z):
        if abs(x) >= 2.999 or abs(z) >= 2.999:
            return 0.24
        y = 0.24 + jitter(int((x + 3) * 7) * 31 + int((z + 3) * 7), 0.05)
        for cx, cz, r, depth in craters:
            y += crater_dip(x, z, cx, cz, r, depth)
        return max(0.03, y)

    def region_at(mid, i, j):
        k = i * 9 + j
        if kind == 'edge' and mid.x < -0.6 + jitter(j, 0.5):
            return ('hair', jitter(k, 0.04))
        if mid.y < 0.08:
            return ('eye', 0.08)
        if mid.y > 0.27:
            return ('skin', jitter(k, 0.05))
        return ('secondary' if (i + j) % 3 else 'primary', jitter(k, 0.06))

    mud_surface(p, height, region_at)
    for i, (x, z, r) in enumerate(((-2.2, 1.9, 0.3), (2.3, -2.1, 0.25))):
        p.box((x, 0.26, z), (r, r * 0.4, r * 0.7), 'skin', right=V(cos(i * 2.1), 0, sin(i * 2.1)), taper=0.6)
    if kind == 'churned':
        rod(p, (-1.6, 0.2, 0.9), (-1.5, 1.1, 0.95), 0.05, 'secondary', n=4)
        rod(p, (-1.5, 0.9, 0.95), (0.3, 0.75, 1.5), 0.012, 'metal', n=3, caps=False)
        rod(p, (0.3, 0.2, 1.5), (0.35, 0.85, 1.5), 0.05, 'secondary', n=4)
    if kind == 'cratered':
        rod(p, (0.4, 0.1, 0.6), (1.6, 0.35, -0.1), 0.07, 'eye', n=4)
        p.lathe([(0.17, 0.2), (0.16, 0.26), (0.1, 0.32)], 6, 'primary', center=(-2.0, 0, -2.0), cap_start=True,
                tip_end=V(-2.0, 0.35, -2.0))


def ridge_backdrop(p):
    """A long wooded ridge for the far edge of a board. It is 30 m wide and faces +Z."""
    xs = [-15 + 2.5 * i for i in range(13)]
    profile = ((3.0, 0.0), (1.2, 0.4), (-1.0, 0.75), (-3.0, 1.0), (-4.5, 0.85))
    rings = []
    for k, (z, f) in enumerate(profile):
        line = []
        for i, x in enumerate(xs):
            crest = 5.2 + 1.6 * sin(x * 0.31 + 0.7) + 0.9 * sin(x * 0.83) + jitter(i * 7 + k, 0.35)
            fall = 1 - (abs(x) / 15) ** 4
            line.append(V(x, max(0.0, f * crest * fall), z))
        rings.append(line)
    p.loft(rings, 'hair', closed=False, toward=V(0, 1, 0.6), band_regions=['hair', 'primary', 'hair', 'primary'],
           band_ao=[0.04, 0.0, -0.04, -0.08])
    for x, z, s in ((-9.5, 0.2, 1.0), (-8.2, -0.6, 1.2), (-2.5, -0.9, 1.1), (-1.3, -1.6, 1.3), (5.2, -0.3, 1.0),
                    (6.4, -1.1, 1.25), (10.5, 0.5, 0.9)):
        f = next(fa + (fb - fa) * (z - za) / (zb - za) for (za, fa), (zb, fb) in zip(profile, profile[1:]) if zb <= z <= za)
        crest = 5.2 + 1.6 * sin(x * 0.31 + 0.7) + 0.9 * sin(x * 0.83)
        y = f * crest * (1 - (abs(x) / 15) ** 4)
        p.lathe([(1.3 * s, y - 0.4)], 5, 'secondary', center=(x, 0, z), cap_start=True, tip_end=V(x, y + 3.0 * s, z),
                ao=jitter(int(x * 3), 0.06))
    # Hedge lines cross the lower slope.
    for x0, x1, z in ((-13, -4, 1.9), (2, 12, 1.6)):
        p.box(((x0 + x1) / 2, 0.55, z), (x1 - x0, 0.7, 0.5), 'primary', taper=(0.9, 0.6), ao=-0.04)


def hill_backdrop(p):
    """A round down hill with field hedges, a copse and a barn. It faces +Z."""
    p.lathe([(7.0, 0.0), (5.6, 1.4), (3.6, 3.4), (1.6, 4.6)], 9, 'hair', scale_z=0.7, cap_start=False,
            tip_end=V(0, 4.9, 0), band_regions=['hair', 'primary', 'hair'], band_ao=[0.04, 0.0, -0.02])
    for r, y in ((5.9, 1.15), (3.9, 3.1)):
        for k in range(3):
            a = 0.9 + k * 0.55
            p.box((r * cos(a), y, r * 0.7 * sin(a)), (2.3, 0.45, 0.4), 'primary', right=V(-sin(a), 0, cos(a) * 0.7),
                  taper=(0.9, 0.6))
    for i, (x, z) in enumerate(((-2.6, -1.0), (-1.6, -1.8), (-3.4, -0.2))):
        p.lathe([(1.0, 2.6)], 5, 'secondary', center=(x, 0, z), cap_start=True, tip_end=V(x, 5.4 + 0.3 * i, z))
    block(p, 2.6, 4.2, 1.6, 2.6, 2.2, 3.0, 'skin', 0.04)
    extrusion(p, [(2.5, 2.6), (4.3, 2.6), (3.4, 3.2)], 2.15, 3.05, 'metal')


# ---- Vehicles -------------------------------------------------------------------------------

def tank_destroyer(p):
    """A hero low casemate tank destroyer (Jagdpanther/Jagdpanzer style): 6 road wheels + return rollers +
    toothed sprocket + articulated track links, side skirts, sculpted sloped casemate, heavy mantlet & baffled
    muzzle brake, vision cupola, engine deck louvres, twin exhausts, spare tracks and stowage."""
    profile = [(-2.9, 0.42), (-2.55, 0.0), (2.5, 0.0), (2.95, 0.5), (2.65, 0.86), (-2.7, 0.86)]
    for side in (-1, 1):
        x0, x1 = sorted((side * 0.95, side * 1.5))
        track(p, x0, x1, profile)
        track_grousers(p, side * 1.225, 0.54, -2.55, 2.55, 0.86, count=14)
        for i in range(6):
            disc(p, side * 1.5, 0.36, -2.05 + i * 0.82, 0.32, side, 'secondary' if i % 2 else 'primary', n=8,
                 depth=0.05 + 0.04 * (i % 2))
        disc(p, side * 1.5, 0.52, 2.60, 0.27, side, 'metal', n=8, depth=0.08)
        disc(p, side * 1.5, 0.50, -2.62, 0.25, side, 'metal', n=8, depth=0.07)
        block(p, *sorted((side * 0.9, side * 1.56)), 0.86, 0.92, -2.85, 2.85, 'primary', 0.04)
        p.box((side * 1.6, 0.92, -0.2), (0.04, 0.42, 4.2), 'primary', ao=-0.02 * side)
    section(p, -0.95, 0.95, [(-2.7, 0.3), (2.6, 0.3), (2.95, 0.86), (-2.8, 0.86)], 'primary', -0.04)
    outline = [(-1.5, -2.7), (1.5, -2.7), (1.5, 1.2), (1.1, 2.9), (-1.1, 2.9), (-1.5, 1.2)]
    rings = [[V(x, 0.92, z) for x, z in outline], [V(x * 0.78, 1.86, z * 0.86 - 0.35) for x, z in outline]]
    p.loft(rings, 'primary', cap_start=True, cap_end=True, ao=0.03)
    # Contoured cast mantlet, stepped long barrel & baffled muzzle brake.
    p.box((0.18, 1.45, 2.18), (0.78, 0.64, 0.46), 'primary', bevel=0.06, up=V(0, 1, -0.45).normalized(), ao=0.06)
    p.prism(V(0.18, 1.45, 2.40), V(0.18, 1.45, 3.60), 0.13, 0.11, 8, 'primary', cap_start=False)
    p.prism(V(0.18, 1.45, 3.60), V(0.18, 1.45, 5.60), 0.095, 0.085, 8, 'primary', cap_start=False)
    p.prism(V(0.18, 1.45, 5.56), V(0.18, 1.45, 5.92), 0.16, 0.16, 8, 'metal', ao=0.06)
    for sx in (-1, 1):
        p.box((0.18 + sx * 0.15, 1.45, 5.74), (0.04, 0.12, 0.16), 'eye', ao=-0.12)
    # Commander cupola, loader hatch, periscope, engine deck louvres & twin exhaust stacks.
    p.prism(V(-0.55, 1.86, -1.0), V(-0.55, 2.16, -1.0), 0.30, 0.27, 8, 'primary', up=X, ao=0.05)
    p.box((-0.55, 2.18, -1.0), (0.42, 0.05, 0.42), 'metal', ao=0.08)
    p.box((0.45, 1.88, -1.2), (0.5, 0.07, 0.6), 'metal', bevel=0.015)
    rod(p, (0.6, 1.88, -1.6), (0.6, 2.35, -1.6), 0.03, 'metal')
    for lv in range(4):
        block(p, -0.95, 0.95, 1.86, 1.90, -2.55 + lv * 0.20, -2.45 + lv * 0.20, 'metal', -0.06)
    for ex in (-0.52, 0.52):
        p.prism(V(ex, 0.95, -2.85), V(ex, 1.56, -2.92), 0.09, 0.085, 6, 'metal', up=X, ao=-0.04)
    p.box((0, 1.12, -3.0), (1.6, 0.4, 0.3), 'secondary', bevel=0.03, ao=-0.04)
    for x in (-0.6, 0.6):
        p.box((x, 1.32, 2.86), (0.5, 0.06, 0.44), 'metal', up=V(0, 1, 0.6).normalized(), ao=-0.04)
    rod(p, (1.25, 1.05, -2.3), (1.25, 1.05, 1.0), 0.035, 'secondary')
    for side in (-1, 1):
        x = side * 1.42
        quad(p, [V(x, 1.08, -1.6), V(x, 1.08, -1.0), V(x, 1.4, -1.0), V(x, 1.4, -1.6)], 'accent', V(0, 1.3, -1.3),
             0.04)
        quad(p, [V(x, 1.1, 0.2), V(x, 1.1, 0.8), V(x, 1.22, 0.8), V(x, 1.22, 0.2)], 'skin', V(0, 1.2, 0.5), 0.06)
    for x in (-1.1, 1.1):
        p.prism(V(x, 1.02, 2.88), V(x, 1.02, 3.04), 0.09, 0.08, 6, 'accent', up=Y, ao=0.14)
    for x in (-1.25, -0.9):
        p.box((x, 1.12, -2.35), (0.3, 0.42, 0.16), 'hair', bevel=0.02, ao=-0.04)
    for x, z in ((-0.7, -2.2), (0.75, -1.95)):
        p.box((x, 2.0, z), (0.42, 0.28, 0.34), 'secondary', taper=(0.9, 0.85), ao=0.08)
    p.prism(V(-0.9, 1.98, -2.45), V(0.9, 1.98, -2.45), 0.13, 0.13, 6, 'skin', up=Y, ao=-0.06)
    for side in (-1, 1):
        for z0, z1, y0, y1 in ((-2.2, -1.7, 1.0, 1.5), (0.9, 1.6, 0.95, 1.4)):
            def at(z, y):
                t = (y - 0.92) / 0.94
                return V(side * (1.5 - 0.33 * t + 0.012), y, z * (1 - 0.14 * t) - 0.35 * t)
            quad(p, [at(z0, y0), at(z1, y0 + 0.08), at(z1 - 0.1, y1), at(z0 + 0.15, y1 - 0.05)], 'secondary',
                 V(0, 1.4, 0), -0.02)
    for pts in (((-0.9, 1.875, -0.4), (-0.2, 1.875, -0.1), (-0.3, 1.875, 0.5), (-1.0, 1.875, 0.3)),
                ((0.3, 1.875, 0.8), (0.95, 1.875, 0.6), (1.0, 1.875, 1.3), (0.4, 1.875, 1.4))):
        quad(p, [V(*pt) for pt in pts], 'secondary', V(0, 0, 0), -0.02)


BOMBER_RINGS = [(3.7, 0.5, 0.5, 2.05), (2.6, 0.62, 0.66, 2.1), (0.8, 0.6, 0.72, 2.2), (-1.2, 0.46, 0.62, 2.3),
                (-3.4, 0.24, 0.32, 2.45), (-4.6, 0.08, 0.12, 2.6)]


def dive_bomber(p):
    """A hero two-seat radial-engine dive bomber (Dauntless/Val style): 10-sided fuselage, radial cowling with
    exhaust collector stubs, 3-blade prop, 5-frame greenhouse canopy with rear twin MG, perforated dive brakes,
    spatted landing gear, belly bomb on trapeze, underwing bombs and radio mast."""

    def ring_at(z, rx, ry, cy):
        return [V(rx * cos(a), cy + ry * sin(a), z) for a in [pi / 10 + k * pi / 5 for k in range(10)]]

    with p.placed(Matrix.Rotation(-0.13, 4, 'X')):
        p.loft([ring_at(*r) for r in BOMBER_RINGS], 'primary',
               band_regions=['metal', 'primary', 'primary', 'primary', 'primary'], cap_start=True, cap_end=True)
        p.prism(V(0, 2.05, 3.68), V(0, 2.05, 4.12), 0.50, 0.20, 10, 'metal', cap_start=False)
        p.prism(V(0, 2.05, 3.70), V(0, 2.05, 3.74), 0.42, 0.42, 8, 'eye', up=Y, ao=-0.12)
        for k in range(3):
            a = k * 2 * pi / 3 + 0.5
            d = V(cos(a), sin(a), 0)
            p.box(V(0, 2.05, 4.14) + d * 0.85, (0.17, 1.52, 0.045), 'metal', up=d, right=V(-d.y, d.x, 0), ao=0.04)
            p.box(V(0, 2.05, 4.14) + d * 1.56, (0.16, 0.15, 0.05), 'accent', up=d, right=V(-d.y, d.x, 0), ao=0.16)
        # Framed multi-pane greenhouse canopy + rear gunner MG + dorsal radio mast & wire.
        p.box((0, 2.82, 0.4), (0.82, 0.44, 2.64), 'eye', taper=(0.78, 0.9), bevel=0.05, ao=0.10)
        for z in (-0.80, -0.20, 0.40, 1.00, 1.55):
            p.box((0, 2.84, z), (0.86, 0.46, 0.05), 'primary', taper=(0.78, 0.9))
        for sx in (-0.06, 0.06):
            p.prism(V(sx, 2.94, -0.82), V(sx, 3.16, -1.62), 0.024, 0.02, 5, 'metal')
        rod(p, (0, 3.04, 1.62), (0, 3.74, 1.48), 0.024, 'metal', n=4)
        rod(p, (0, 3.72, 1.48), (0, 4.02, -4.35), 0.012, 'metal', n=3, caps=False)
        for side in (-1, 1):
            # Side exhaust collector pipes on nose cowling.
            p.prism(V(side * 0.54, 1.90, 3.25), V(side * 0.62, 1.85, 2.45), 0.045, 0.04, 5, 'metal')
            p.box((side * 3.4, 1.55, 0.6), (5.6, 0.18, 1.9), 'primary', right=V(side, 0.09, 0).normalized(), up=Y,
                  taper=(0.92, 0.95), ao=0.03 * side)
            p.box((side * 6.25, 1.83, 0.45), (0.3, 0.14, 1.2), 'primary', right=V(side, 0.09, 0).normalized())
            p.box((side * 6.38, 1.86, 0.68), (0.12, 0.08, 0.12), 'accent', ao=0.20)
            # Underwing dive brakes + struts + underwing bombs.
            p.box((side * 3.4, 1.38, 0.02), (2.6, 0.045, 0.34), 'metal', right=V(side, 0.09, 0).normalized(), ao=-0.06)
            for s_x in (2.5, 4.2):
                rod(p, (side * s_x, 1.46 + 0.07 * s_x, 0.02), (side * s_x, 1.30 + 0.07 * s_x, 0.02), 0.022, 'metal', n=4)
                p.prism(V(side * s_x, 1.18 + 0.07 * s_x, 1.15), V(side * s_x, 1.18 + 0.07 * s_x, 0.42),
                        0.09, 0.06, 6, 'secondary', ao=-0.04)
            quad(p, [V(side * 4.4, 1.648, 0.2), V(side * 5.2, 1.648, 0.25), V(side * 5.2, 1.648, 0.9),
                     V(side * 4.4, 1.648, 0.95)], 'accent', V(side * 4.8, 0.5, 0.6), 0.04)
            x = side * 1.55
            p.box((x, 1.05, 1.25), (0.18, 0.95, 0.44), 'primary', bevel=0.03, up=V(0, 1, -0.12).normalized())
            p.box((x, 0.42, 1.20), (0.32, 0.72, 0.96), 'primary', bevel=0.06, taper=(0.6, 0.85), ao=0.04)
            wheel(p, x, 0.38, 1.20, 0.38, 0.15, 'eye', n=8)
            p.box((side * 1.5, 3.05, -4.25), (2.6, 0.1, 0.9), 'primary', right=V(side, 0, 0), taper=(0.6, 0.6))
        p.box((0, 3.45, -4.45), (0.12, 1.6, 1.3), 'primary', taper=(0.6, 0.5), ao=0.04)
        quad(p, [V(0.065, 3.0, -4.7), V(0.065, 3.0, -4.2), V(0.065, 3.4, -4.2), V(0.065, 3.4, -4.7)], 'accent',
             V(-1, 3.2, -4.45), 0.04)
        p.prism(V(0, 1.32, -0.6), V(0, 1.32, 1.1), 0.18, 0.18, 8, 'secondary', cap_start=False)
        p.prism(V(0, 1.32, 1.1), V(0, 1.32, 1.45), 0.18, 0.02, 8, 'secondary', cap_start=False)
        p.prism(V(0, 1.32, -0.6), V(0, 1.32, -0.95), 0.18, 0.12, 8, 'secondary')
        for sx in (-0.18, 0.18):
            rod(p, (sx, 1.66, 0.65), (sx, 1.32, 0.25), 0.026, 'metal', n=4)
        rod(p, (0, 2.3, -4.3), (0, 0.9, -4.4), 0.04, 'metal', n=5)
        wheel(p, 0, 0.89, -4.4, 0.16, 0.08, 'eye', n=8)


SUB_STATIONS = [(-17.0, 0.55, 1.0), (-12.0, 0.95, 1.2), (-4.0, 1.5, 1.35), (4.0, 1.5, 1.35), (11.0, 1.05, 1.3),
                (16.0, 0.35, 1.5)]


def submarine(p):
    """A surfaced coastal submarine with a deck gun and a stepped conning tower. The bow faces +Z.

    It is 26 m long. The waterline is at Y = 1.35. Place it at water height minus 1.35.
    """
    def ring_at(z, r, cy):
        return [V(r * cos(a), cy + r * 0.9 * sin(a), z) for a in [pi / 8 + k * pi / 4 for k in range(8)]]

    with p.placed(Matrix.Diagonal((1.0, 1.0, 0.7, 1.0))):
        p.loft([ring_at(*s) for s in SUB_STATIONS], 'primary',
               band_regions=['metal', 'primary', 'primary', 'primary', 'metal'],
               tip_start=V(0, 1.0, -18.5), tip_end=V(0, 1.7, 18.4))
        with p.placed(Matrix.Translation(V(0, 0.33, 0))):
            submarine_topside(p)


def submarine_topside(p):
    # The casing deck runs fore and aft. The saddle tanks swell the sides.
    p.box((0, 2.42, 0), (1.4, 0.16, 26.0), 'secondary', taper=(1, 1), ao=-0.04)
    for side in (-1, 1):
        p.tube([V(side * 1.35, 1.0, -7.0), V(side * 1.45, 1.0, -2.0), V(side * 1.45, 1.0, 3.0), V(side * 1.3, 1.0, 7.0)],
               [0.12, 0.6, 0.6, 0.12], 6, 'primary', cap_start=True, cap_end=True)
        p.box((side * 2.3, 1.15, 13.8), (1.6, 0.08, 0.7), 'metal', right=V(side, 0, 0))
        p.box((side * 2.0, 0.9, -14.6), (1.3, 0.08, 0.7), 'metal', right=V(side, 0, 0))
        p.box((side * 1.62, 0.98, 4.0), (0.04, 0.12, 22.0), 'eye', ao=0.05)
    # The conning tower carries the bridge, the periscopes and a wireless mast.
    outline = [(-0.9, -3.6), (0.9, -3.6), (1.15, -1.0), (1.0, 2.0), (0.4, 3.4), (-0.4, 3.4), (-1.0, 2.0),
               (-1.15, -1.0)]
    p.loft([[V(x, 2.5, z) for x, z in outline], [V(x * 0.92, 4.6, z * 0.9) for x, z in outline]], 'primary',
           cap_end=True, ao=0.03)
    block(p, -0.95, 0.95, 4.6, 4.75, -3.1, 2.8, 'metal', 0.04)
    for x, h in ((0.0, 7.6), (0.0, 6.6)):
        z = -0.6 if h > 7 else 0.6
        rod(p, (x, 4.75, z), (x, h, z), 0.09, 'metal', n=5)
    rod(p, (0, 4.75, -2.6), (0, 6.2, -3.8), 0.04, 'metal')
    quad(p, [V(1.03, 3.2, -1.6), V(1.06, 3.2, 0.4), V(1.04, 3.9, 0.4), V(1.01, 3.9, -1.6)], 'accent', V(0, 3.6, -0.6),
         0.04)
    quad(p, [V(-1.03, 3.2, -1.6), V(-1.06, 3.2, 0.4), V(-1.04, 3.9, 0.4), V(-1.01, 3.9, -1.6)], 'accent',
         V(0, 3.6, -0.6), 0.04)
    # The deck gun stands forward of the tower.
    p.prism(V(0, 2.5, 6.2), V(0, 2.95, 6.2), 0.3, 0.26, 6, 'metal', up=X)
    p.box((0, 3.15, 6.25), (0.42, 0.4, 0.9), 'primary', bevel=0.03)
    p.prism(V(0, 3.2, 6.7), V(0, 3.2, 9.2), 0.07, 0.06, 6, 'metal', cap_start=False)
    p.box((0, 3.25, 6.0), (0.95, 0.55, 0.05), 'primary', ao=0.04)
    # The net cutter and the jumping wire run to the bow and the stern.
    p.box((0, 2.55, 15.2), (0.08, 0.7, 1.6), 'metal', taper=(1, 0.3))
    rod(p, (0, 3.0, 15.0), (0, 7.2, -0.6), 0.015, 'metal', n=3, caps=False)
    rod(p, (0, 7.2, -0.6), (0, 2.8, -15.0), 0.015, 'metal', n=3, caps=False)
    p.box((0, 1.0, -17.3), (0.08, 1.2, 1.4), 'metal')


def car_wheel(p, x, z, r=0.36, w=0.18, side=1):
    wheel(p, x, r, z, r, w, 'eye', n=8, hub_side=side)


def saloon_car(p):
    """A four-door family saloon with flowing wings, running boards and a spare wheel. The nose faces +Z."""
    block(p, -0.82, 0.82, 0.42, 0.95, -1.9, 1.15, 'primary', 0.02)
    p.box((0, 1.33, -0.35), (1.56, 0.76, 2.25), 'primary', taper=(0.88, 0.9), bevel=0.06, ao=0.04)
    p.box((0, 0.86, 1.65), (1.02, 0.5, 1.15), 'primary', taper=(0.9, 0.96), bevel=0.04, ao=0.04)
    block(p, -0.42, 0.42, 0.52, 1.08, 2.2, 2.26, 'metal', 0.06)
    for x in (-0.24, -0.08, 0.08, 0.24):
        block(p, x - 0.02, x + 0.02, 0.56, 1.04, 2.26, 2.28, 'eye')
    p.box((0, 0.98, -2.05), (1.2, 0.62, 0.5), 'primary', taper=(0.8, 0.9), bevel=0.05)
    # The glasshouse has four side lights and a split screen.
    for side in (-1, 1):
        for z0, z1 in ((-1.25, -0.4), (-0.3, 0.5)):
            quad(p, [V(side * 0.752, 1.22, z0), V(side * 0.752, 1.22, z1), V(side * 0.706, 1.6, z1 - 0.08),
                     V(side * 0.706, 1.6, z0 + 0.08)], 'eye', V(0, 1.4, z0), 0.06)
        # Flowing wings arch over each wheel. Running boards join them.
        for z in (-1.35, 1.45):
            p.box((side * 0.82, 0.72, z), (0.36, 0.22, 1.05), 'primary', taper=(0.8, 0.55), bevel=0.05,
                  up=V(0, 1, -0.2 if z > 0 else 0.2).normalized(), ao=-0.02)
            car_wheel(p, side * 0.8, z, side=side)
        p.box((side * 0.86, 0.4, 0.05), (0.28, 0.05, 1.8), 'secondary', ao=-0.06)
        p.prism(V(side * 0.55, 1.05, 2.2), V(side * 0.55, 1.05, 2.42), 0.13, 0.12, 6, 'skin', ao=0.12)
    p.box((0, 1.75, -0.4), (1.38, 0.06, 1.95), 'primary', ao=0.06)
    quad(p, [V(-0.62, 1.25, 0.738), V(0.62, 1.25, 0.738), V(0.56, 1.62, 0.684), V(-0.56, 1.62, 0.684)], 'eye',
         V(0, 1.3, 0.2), 0.06)
    for z in (-2.36, 2.34):
        p.box((0, 0.46, z), (1.7, 0.08, 0.08), 'metal', ao=0.06)
    with p.placed(Matrix.Translation(V(0, 0.95, -2.42)) @ Matrix.Rotation(pi / 2, 4, 'X')):
        p.lathe([(0.32, -0.08), (0.32, 0.08)], 8, 'eye', cap_start=True, cap_end=True)


def tourer_car(p):
    """An open two-door tourer with its hood folded, a fold-flat screen and a luggage grid. The nose faces +Z."""
    block(p, -0.8, 0.8, 0.4, 0.98, -1.85, 0.9, 'accent', 0.02)
    p.box((0, 0.84, 1.55), (0.96, 0.46, 1.4), 'primary', taper=(0.86, 0.95), bevel=0.04, ao=0.04)
    block(p, -0.4, 0.4, 0.5, 1.02, 2.25, 2.3, 'metal', 0.06)
    for x in (-0.2, 0.0, 0.2):
        block(p, x - 0.03, x + 0.03, 0.54, 0.98, 2.3, 2.32, 'eye')
    # Two bench seats sit in the open body. The rear seat sits higher.
    # The front seat stands 1.5 cm above the body floor, so the two tops do not share a plane.
    for z, y in ((0.1, 0.995), (-1.15, 1.04)):
        block(p, -0.68, 0.68, 0.7, y, z - 0.38, z + 0.32, 'secondary', 0.04)
        block(p, -0.68, 0.68, y, y + 0.48, z - 0.4, z - 0.26, 'secondary', 0.06)
    p.box((0, 1.24, 0.86), (1.3, 0.48, 0.04), 'eye', up=V(0, 1, -0.2).normalized(), ao=0.1)
    p.box((0, 1.24, 0.88), (1.34, 0.52, 0.03), 'metal', up=V(0, 1, -0.2).normalized(), ao=0.04)
    p.prism(V(-0.78, 1.15, -1.75), V(0.78, 1.15, -1.75), 0.2, 0.2, 6, 'skin', up=Y, ao=-0.04)
    for side in (-1, 1):
        for z in (-1.35, 1.45):
            p.box((side * 0.8, 0.72, z), (0.34, 0.22, 1.0), 'primary', taper=(0.8, 0.55), bevel=0.05,
                  up=V(0, 1, -0.2 if z > 0 else 0.2).normalized())
            car_wheel(p, side * 0.78, z, r=0.37, w=0.16, side=side)
        p.box((side * 0.84, 0.4, 0.05), (0.26, 0.05, 1.8), 'secondary', ao=-0.06)
        p.prism(V(side * 0.52, 1.05, 2.25), V(side * 0.52, 1.05, 2.45), 0.14, 0.13, 6, 'skin', ao=0.12)
    block(p, -0.6, 0.6, 0.42, 0.48, -2.3, -1.9, 'metal')
    p.box((0, 0.68, -2.1), (0.9, 0.42, 0.36), 'secondary', bevel=0.03, ao=-0.04)
    for z in (-2.36, 2.38):
        p.box((0, 0.46, z), (1.66, 0.08, 0.08), 'metal', ao=0.06)


# ---- Round nine: broken walls, facade damage, rubble, fire, smoke, wrecks and dressing ----------------
#
# Wall pieces stand on Y = 0 and face +Z. Their back plane is Z = -0.15 and their front plane Z = 0.15.
# Wall scars are overlays. Their base plane is Z = 0. Put it on a wall face and turn it to face out.
# Fire and smoke stand on Y = 0. Put a fire on the deck of a wreck. Smoke drifts toward +X.

def brick_face(p, x0, x1, y0, y1, z, seed, rows=None, skip=0.3, toward=1):
    """Bevelled bricks in stretcher bond on the plane Z = z. Some bricks are missing."""
    course = 0.078
    rows = rows or max(1, int((y1 - y0) / course))
    for r in range(rows):
        y = y0 + course * (r + 0.5)
        if y > y1:
            break
        offset = 0.12 * (r % 2)
        x = x0 + offset
        k = 0
        while x + 0.2 < x1:
            k += 1
            if jitter(seed + r * 13 + k * 7, 0.5) + 0.5 > skip:
                p.plate(V(x + 0.11, y, z), V(0, 0, toward), Y, 0.215, 0.066, 0.022, 'secondary', shrink=0.82,
                        ao=jitter(seed + r * 5 + k, 0.08))
            x += 0.24


def jagged(cx, cy, rx, ry, n, seed, rough=0.28):
    """An irregular closed outline around (cx, cy) in the XY plane."""
    pts = []
    for k in range(n):
        a = k * 2 * pi / n + jitter(seed + k * 3, 0.18)
        s = 1 + jitter(seed + k * 11, rough)
        pts.append((cx + rx * s * cos(a), cy + ry * s * sin(a)))
    return pts


def chipped_rim(p, outline_in, outline_out, z, lip, region='skin', ao=0.06, toward=1):
    """A broken render edge: a sloped band from the wall to a raised lip and a short drop inside it."""
    n = len(outline_in)
    inner_top = [V(x, y, z + toward * lip) for x, y in outline_in]
    inner_low = [V(x * 0.97 + 0.03 * sum(q[0] for q in outline_in) / n,
                   y * 0.97 + 0.03 * sum(q[1] for q in outline_in) / n, z + toward * 0.006) for x, y in outline_in]
    outer = [V(x, y, z + toward * 0.003) for x, y in outline_out]
    for k in range(n):
        j = (k + 1) % n
        patch(p, [outer[k], outer[j], inner_top[j], inner_top[k]], region, V(0, 0, toward), ao + jitter(k, 0.04))
        patch(p, [inner_top[k], inner_top[j], inner_low[j], inner_low[k]], 'secondary', V(0, 0, toward),
              -0.06 + jitter(k + 5, 0.03))


def wall_stump(p):
    """A 4 m brick wall run shot down to stepped stubs, with a blown window and render on the front."""
    cols = [(-2.0, -1.35, 2.55), (-1.35, -0.75, 2.2), (-0.75, -0.05, 0.86), (0.75, 1.3, 1.85), (1.3, 2.0, 1.25)]
    for i, (x0, x1, top) in enumerate(cols):
        block(p, x0, x1, 0, top, -0.15, 0.15, 'secondary', jitter(i, 0.05))
        # Broken bricks step down from each head.
        block(p, x0 + 0.08, x0 + 0.34, top, top + 0.16, -0.12, 0.1, 'secondary', 0.08)
    # The window lost its head. Its sill and one jamb remain.
    block(p, -0.05, 0.75, 0, 0.82, -0.15, 0.15, 'secondary', -0.02)
    block(p, -0.1, 0.8, 0.82, 0.9, -0.17, 0.2, 'skin', 0.1)
    block(p, 0.65, 0.75, 0.9, 1.75, -0.08, 0.06, 'primary', 0.04)
    rod(p, (0.02, 0.9, 0.0), (0.4, 1.55, 0.05), 0.03, 'primary', n=4)
    # Render clings to the lower front in plates with bevelled broken edges.
    for k, (x0, x1, y0, y1) in enumerate(((-2.0, -1.38, 0.3, 2.0), (-1.32, -0.78, 0.3, 1.5), (0.78, 1.95, 0.3, 1.0))):
        outline = [V(x0, y0, 0.15), V(x1, y0, 0.15), V(x1, y1 - 0.25 * (k % 2), 0.15),
                   V((x0 + x1) / 2 + 0.1, y1 + 0.12, 0.15), V(x0, y1 - 0.2, 0.15)]
        p.slab(outline, 0.03, 'skin', normal=Z, shrink=0.94, ao=0.04 + jitter(k, 0.04))
    block(p, -2.0, 2.0, 0, 0.3, 0.15, 0.2, 'metal', -0.06)
    brick_face(p, -1.98, -1.4, 2.0, 2.5, 0.15, 3, skip=0.4)
    brick_face(p, -1.3, -0.8, 1.52, 2.1, 0.15, 9, skip=0.45)
    brick_face(p, 0.8, 1.28, 1.05, 1.8, 0.15, 17, skip=0.45)
    brick_chunks(p, 41, [(-0.4, 0, 0.5, 0.3), (0.3, 0, 0.6, 0.26), (1.5, 0, 0.45, 0.32), (-1.6, 0, 0.42, 0.24),
                         (0.9, 0, -0.45, 0.3)])


def facade_collapsed(p):
    """A two storey front whose right bay has fallen. Fit at Z = 1.85 on a 6 x 4 m lot like the other fronts.

    Features thick 0.24 m masonry, recessed casements with slatted shutters, dentil cornice, stepped broken
    brickwork, splintered floor joists, hanging wallpaper and rubble spill forward to Z = +1.4.
    """
    z = 0.0
    block(p, -2.99, 2.99, 0, 0.10, z - 0.15, z + 0.15, 'metal')
    # The left bay stands to the eaves with two deep recessed casement openings, sills, lintels & slatted shutters.
    for x0, x1 in ((-3, -2.5), (-1.5, -1.0)):
        block(p, x0, x1, 0, 5.4, z - 0.12, z + 0.12, 'skin')
    for y0, y1 in ((0, 0.85), (2.22, 3.23), (4.66, 5.4)):
        block(p, -2.5, -1.5, y0, y1, z - 0.12, z + 0.12, 'skin')
    for sill, head in ((0.85, 2.22), (3.23, 4.66)):
        block(p, -2.58, -1.42, sill - 0.09, sill + 0.015, z - 0.11, z + 0.20, 'secondary', 0.06)
        block(p, -2.60, -1.40, head, head + 0.16, z + 0.10, z + 0.18, 'secondary', 0.08)
        block(p, -2.08, -1.92, head - 0.04, head + 0.20, z + 0.16, z + 0.21, 'secondary', 0.12)
        # Recessed casement frame & broken glass panes on ground floor.
        block(p, -2.50, -2.44, sill, head, z - 0.08, z - 0.02, 'primary', 0.06)
        block(p, -1.56, -1.50, sill, head, z - 0.08, z - 0.02, 'primary', 0.06)
        block(p, -2.03, -1.97, sill, head, z - 0.08, z - 0.02, 'primary', 0.08)
        block(p, -2.48, -1.52, (sill + head) / 2 - 0.025, (sill + head) / 2 + 0.025, z - 0.08, z - 0.02, 'primary', 0.08)
    # Intact slatted shutter on the ground floor left & torn slatted shutter hanging from one hinge above.
    block(p, -2.92, -2.52, 0.85, 2.22, z + 0.12, z + 0.17, 'primary', 0.04)
    for sl in range(5):
        p.box((-2.72, 1.04 + sl * 0.24, z + 0.178), (0.30, 0.028, 0.036), 'primary',
              up=V(0, 0.86, 0.51).normalized(), ao=0.08)
    p.box((-2.72, 3.78, z + 0.19), (0.42, 1.15, 0.045), 'primary', right=V(0.82, -0.32, 0.48).normalized(), ao=0.02)
    for sl in range(4):
        p.box((-2.72, 3.42 + sl * 0.22, z + 0.22), (0.32, 0.028, 0.034), 'secondary',
              right=V(0.82, -0.32, 0.48).normalized(), ao=0.06)
    # Moulded cornice with dentil blocks on surviving left bay.
    block(p, -3.04, -0.96, 5.18, 5.41, z - 0.09, z + 0.24, 'skin', 0.08)
    for d_idx in range(6):
        dx = -2.86 + d_idx * 0.34
        block(p, dx - 0.06, dx + 0.06, 5.06, 5.18, z + 0.12, z + 0.19, 'skin', -0.04)
    # Middle bay breaks at the first floor with a shell hole and thick stepped brick courses.
    block(p, -1.0, 0.95, 0, 0.9, z - 0.12, z + 0.12, 'skin')
    block(p, -1.0, -0.55, 0.9, 3.6, z - 0.12, z + 0.12, 'skin')
    block(p, 0.45, 0.95, 0.9, 1.6, z - 0.12, z + 0.12, 'skin')
    block(p, -0.55, 0.45, 1.85, 2.6, z - 0.12, z + 0.12, 'skin')
    block(p, -0.55, 0.2, 2.6, 3.05, z - 0.12, z + 0.12, 'skin')
    for i, (x0, x1, top) in enumerate(((-1.0, -0.6, 4.3), (-0.55, -0.1, 3.4), (-0.1, 0.2, 3.3))):
        block(p, x0, x1, 3.05 if i else 3.6, top, z - 0.12, z + 0.12, 'secondary', 0.04 * i)
    brick_face(p, -0.5, 0.42, 0.95, 1.8, z + 0.12, 21, skip=0.25)
    # Right bay is a ragged stump whose bricks slope forward into the street.
    for i, (x0, x1, top) in enumerate(((0.95, 1.7, 1.6), (1.7, 2.4, 0.95), (2.4, 3.0, 1.35))):
        block(p, x0, x1, 0, top, z - 0.12, z + 0.12, 'secondary', jitter(i + 4, 0.05))
        block(p, x0 + 0.08, x0 + 0.34, top, top + 0.14, z - 0.10, z + 0.10, 'secondary', 0.08)
    rows = [[V(x, 0, z + 1.4), V(x, h * 0.5, z + 0.8), V(x, h, z + 0.12), V(x, 0, z - 0.12)]
            for x, h in ((0.7, 0.0), (1.4, 0.92), (2.2, 1.18), (2.98, 0.62))]
    for j in range(3):
        a, b = rows[j], rows[j + 1]
        for k, role in enumerate(('primary', 'secondary')):
            patch(p, [a[k], b[k], b[k + 1], a[k + 1]], role, V(0, 1, 0.5), 0.02 * j + jitter(j + k, 0.04))
    p.face([p.vert(v) for v in rows[-1][:3]], 'secondary', toward=X, ao=-0.06)
    brick_chunks(p, 23, [(1.3, 0.3, 0.75, 0.3), (2.0, 0.5, 0.5, 0.36), (2.6, 0.25, 0.9, 0.28), (1.0, 0.05, 1.2, 0.24),
                         (1.8, 0.1, 1.25, 0.26), (1.5, 0.7, 0.3, 0.28), (2.4, 0.4, 0.65, 0.24)])
    # Exposed first floor behind the break: floorboards, splintered joists and interior wallpapered panel.
    for b_idx in range(6):
        bx0 = -0.6 + b_idx * 0.58
        block(p, bx0, bx0 + 0.55, 2.62, 2.72, z - 1.9, z - 0.12 - 0.12 * (b_idx % 2), 'primary', 0.02 * (b_idx % 3))
    for x in (-0.4, 0.2, 0.8, 1.4):
        rod(p, (x, 2.58, z - 1.85), (x, 2.58, z - 0.04), 0.06, 'secondary', n=4)
    rod(p, (2.0, 2.58, z - 1.85), (2.35, 1.48, z + 0.32), 0.06, 'secondary', n=4)
    rod(p, (2.5, 2.58, z - 1.85), (2.75, 1.15, z + 0.18), 0.055, 'secondary', n=4)
    p.box((1.6, 2.2, z - 0.4), (1.1, 0.04, 1.2), 'primary', up=V(0.2, 1, 0.9).normalized(), ao=-0.04)
    patch(p, [V(-1.0, 2.75, z - 0.125), V(-0.55, 2.75, z - 0.125), V(-0.55, 3.5, z - 0.125), V(-1.0, 4.1, z - 0.125)],
          'accent', -Z, 0.04)
    # Moulded stringcourse survives on the left.
    block(p, -3, -0.6, 2.73, 2.88, z + 0.12, z + 0.22, 'secondary', 0.06)


def wall_scar_shell(p):
    """A shell strike: a soot ring, a raised render lip, brick reveals and a dark hole through the wall."""
    out = jagged(0, 0.9, 0.95, 0.8, 10, 5, 0.18)
    rim = jagged(0, 0.9, 0.62, 0.55, 10, 9, 0.2)
    hole = jagged(0, 0.88, 0.34, 0.3, 8, 13, 0.25)
    soot = jagged(0.05, 0.95, 1.12, 0.94, 10, 17, 0.1)
    for k in range(10):
        j = (k + 1) % 10
        patch(p, [V(soot[k][0], soot[k][1], 0.002), V(soot[j][0], soot[j][1], 0.002), V(out[j][0], out[j][1], 0.002),
                  V(out[k][0], out[k][1], 0.002)], 'metal', Z, 0.06 + jitter(k, 0.06))
    chipped_rim(p, rim, out, 0.0, 0.045)
    # Bricks line the reveal between the render lip and the hole.
    patch(p, [V(x, y, 0.004) for x, y in rim], 'primary', Z, -0.1)
    for r_ in range(13):
        y = 0.42 + r_ * 0.075
        half = 0.56 * max(0.0, 1 - ((y - 0.9) / 0.5) ** 2) ** 0.5
        hole_half = 0.3 * max(0.0, 1 - ((y - 0.88) / 0.3) ** 2) ** 0.5
        x = -half + 0.12 * (r_ % 2)
        k = 0
        while x + 0.2 < half:
            k += 1
            inside = abs(x + 0.1) < hole_half + 0.05
            if not inside and (r_ * 7 + k * 3) % 6:
                p.plate(V(x + 0.1, y, 0.006), Z, Y, 0.2, 0.064, 0.022, 'secondary', shrink=0.84,
                        ao=jitter(r_ * 9 + k, 0.09))
            x += 0.23
    patch(p, [V(x, y, 0.012) for x, y in hole], 'eye', Z, -0.12)
    for k in range(8):
        j = (k + 1) % 8
        a, b = hole[k], hole[j]
        patch(p, [V(a[0], a[1], 0.012), V(b[0], b[1], 0.012), V(b[0] * 1.25, 0.9 + (b[1] - 0.9) * 1.25, 0.006),
                  V(a[0] * 1.25, 0.9 + (a[1] - 0.9) * 1.25, 0.006)], 'primary', Z, -0.08)


def wall_scar_spall(p):
    """Render blown off a 1.6 x 1.1 m patch. Brick courses and dark mortar show behind a broken lip."""
    out = jagged(0, 0.6, 0.95, 0.66, 11, 23, 0.14)
    rim = jagged(0, 0.6, 0.78, 0.52, 11, 29, 0.16)
    chipped_rim(p, rim, out, 0.0, 0.035)
    patch(p, [V(x, y, 0.004) for x, y in rim], 'primary', Z, -0.08)
    for r in range(12):
        y = 0.2 + r * 0.075
        half = 0.62 * (1 - abs(y - 0.6) / 0.75) ** 0.5
        x = -half + 0.12 * (r % 2)
        k = 0
        while x + 0.215 < half:
            k += 1
            if (r * 7 + k * 3) % 5:
                p.plate(V(x + 0.11, y, 0.004), Z, Y, 0.215, 0.064, 0.02, 'secondary', shrink=0.84,
                        ao=jitter(r * 9 + k, 0.09))
            x += 0.24


def wall_scar_courses(p):
    """A storey-wide band of missing brick courses and chipped render along a floor line, 3 m long."""
    out = [(-1.5, 0.0), (-0.8, -0.08), (0.2, 0.02), (1.1, -0.06), (1.5, 0.05), (1.45, 0.55), (0.6, 0.62),
           (-0.3, 0.5), (-1.1, 0.6), (-1.52, 0.45)]
    rim = [(x * 0.94, 0.27 + (y - 0.27) * 0.6) for x, y in out]
    chipped_rim(p, rim, out, 0.0, 0.03)
    patch(p, [V(x, y, 0.004) for x, y in rim], 'primary', Z, -0.1)
    for r in range(3):
        y = 0.16 + r * 0.075
        x = -1.3 + 0.12 * (r % 2)
        k = 0
        while x + 0.215 < 1.32:
            k += 1
            if (r * 5 + k * 3) % 4:
                p.plate(V(x + 0.11, y, 0.004), Z, Y, 0.215, 0.064, 0.02, 'secondary', shrink=0.84,
                        ao=jitter(r * 7 + k, 0.09))
            x += 0.24


def rubble_pile_brick(p):
    """A 3.2 x 2.6 m pile of brick, render slabs, a door and charred joists against a wall at -Z."""
    profile = [(1.6, 0.0), (1.25, 0.38), (0.8, 0.78), (0.3, 1.05)]
    rings = []
    for j, (r, h) in enumerate(profile):
        rings.append([V(r * (1 + jitter(j * 7 + k, 0.18)) * cos(k * pi / 4),
                        h + jitter(j + k * 3, 0.06 * j),
                        r * 0.8 * (1 + jitter(j * 3 + k, 0.18)) * sin(k * pi / 4) - 0.2 * (j / 3)) for k in range(8)])
    p.loft(rings, 'primary', cap_end=True, band_regions=['primary', 'skin', 'primary'], ao=-0.04)
    for i in range(34):
        a = i * 2.39996
        t = ((i * 7) % 11) / 11.0
        r = 0.2 + 0.8 * t ** 0.8
        x, zz = 1.5 * r * cos(a), 1.2 * r * sin(a) - 0.1
        y = max(0.0, 1.02 * (1 - r ** 1.6)) + 0.02
        yaw = a * 1.7
        tilt = V(jitter(i * 3, 0.5), 1, jitter(i * 5, 0.5)).normalized()
        p.box((x, y + 0.04, zz), (0.24, 0.08, 0.12), ('secondary', 'secondary', 'skin', 'secondary')[i % 4],
              right=V(cos(yaw), 0, sin(yaw)), up=tilt, ao=jitter(i, 0.09))
    for i, (x, zz, w, yaw, roll) in enumerate(((0.5, -0.4, 0.9, 0.4, 0.4), (-0.6, 0.3, 0.8, 2.0, -0.3))):
        p.box((x, 0.62 - 0.12 * i, zz), (w, 0.05, w * 0.7), 'skin', right=V(cos(yaw), roll, sin(yaw)).normalized(),
              ao=0.06)
    rod(p, (-1.8, 0.04, 0.4), (0.3, 1.25, -0.3), 0.09, 'eye', n=4)
    rod(p, (1.7, 0.04, -0.7), (0.0, 0.95, 0.4), 0.08, 'eye', n=4)
    rod(p, (0.4, 0.06, 1.2), (-0.8, 0.9, -0.6), 0.06, 'metal', n=4)
    # A panelled door lies on the slope.
    p.box((-0.9, 0.55, 0.55), (0.8, 0.05, 1.7), 'accent', right=V(0.9, 0.35, 0.2).normalized(),
          up=V(-0.3, 1, -0.45).normalized(), ao=0.02)


def rubble_street(p):
    """A 6 x 2.4 m strip of loose bricks, slates, laths, glass and a shutter along a street edge. +Z faces the road."""
    rows = []
    for c in range(6):
        x = -3 + c * 1.2
        h = 0.0 if c in (0, 5) else 0.18 + jitter(c + 2, 0.08)
        rows.append([V(x, 0, -1.2), V(x, h, -0.9), V(x, h * 0.5, -0.1 + jitter(c, 0.2)), V(x, 0, 0.6)])
    for j in range(5):
        a, b = rows[j], rows[j + 1]
        for k, role in enumerate(('primary', 'skin', 'primary')):
            patch(p, [a[k], b[k], b[k + 1], a[k + 1]], role, Y, -0.04 + jitter(j * 3 + k, 0.04))
    for i in range(36):
        a = i * 2.39996
        x = -2.7 + (i * 0.19) % 5.4
        zz = -1.0 + ((i * 7) % 17) / 17 * 2.1
        y = 0.12 if -0.9 < zz < -0.2 and 0 < (x + 3) % 1.2 else 0.02
        tilt = V(jitter(i * 3, 0.35), 1, jitter(i * 5, 0.35)).normalized()
        p.box((x, y + 0.04, zz), (0.23, 0.075, 0.11), 'secondary' if i % 4 else 'skin',
              right=V(cos(a), 0, sin(a)), up=tilt, ao=jitter(i, 0.09))
    for k, (x, zz, yaw, length) in enumerate(((-1.6, 0.2, 0.3, 1.7), (0.9, -0.3, 2.4, 1.3), (2.2, 0.4, 1.0, 1.0),
                                              (-0.4, -0.8, 2.8, 1.5))):
        d = V(cos(yaw), 0.08 * (k % 2), -sin(yaw)).normalized()
        p.box((x, 0.06 + 0.05 * (k % 2), zz), (length, 0.045, 0.11), 'eye' if k == 3 else 'primary', right=d,
              ao=jitter(k + 9, 0.08))
    for k, (x, zz, yaw) in enumerate(((-2.3, -0.4, 0.3), (-0.9, 0.5, 1.0), (0.4, 0.1, 2.2), (1.6, -0.7, 0.7),
                                      (2.6, -0.1, 1.9), (-0.2, -0.5, 0.1))):
        p.box((x, 0.035, zz), (0.3, 0.02, 0.2), 'metal', right=V(cos(yaw), 0.12, -sin(yaw)).normalized(),
              ao=jitter(k + 4, 0.1))
    p.box((1.2, 0.08, 0.35), (0.48, 0.05, 1.0), 'hair', right=V(cos(0.6), 0.1, -sin(0.6)).normalized(), ao=0.04)


def sandbag_curve(p):
    """A three course sandbag breastwork on a 1.9 m arc. The open side is -Z."""
    for course in range(3):
        n = 9 - course
        y = course * 0.17
        for k in range(n):
            t = (k + 0.5 * (course % 2) + 0.25) / 9.5
            a = pi * (0.15 + 0.7 * t)
            r = 1.9 - course * 0.05
            x, zz = -r * cos(a), r * sin(a) - 1.2
            # Each bag sits 4 mm above or below its neighbours, so no two bag tops share a plane.
            bag(p, x, y + 0.004 * (k % 3), zz, 0.6, yaw=a - pi / 2, region='skin' if (k + course) % 3 else 'primary',
                ao=0.02 * course + jitter(k + course * 9, 0.05))


def flame(p, base, height, radius, lean, seed, region='accent', ao=0.1):
    """A faceted flame tongue: a five sided column that twists and narrows to a point."""
    b = V(*base)
    pts = [b, b + V(lean * 0.12 + jitter(seed, 0.05), height * 0.28, jitter(seed + 3, 0.05)),
           b + V(lean * 0.45 + jitter(seed + 5, 0.08), height * 0.62, jitter(seed + 9, 0.08)),
           b + V(lean, height, jitter(seed + 7, 0.1))]
    rings = [ringy(pts[0], radius * 0.85, 5, seed), ringy(pts[1], radius * 1.08, 5, seed + 1),
             ringy(pts[2], radius * 0.55, 5, seed + 2)]
    p.loft(rings, region, cap_start=True, tip_end=pts[3], band_regions=[region] * 3,
           band_ao=[ao - 0.08, ao, ao + 0.1])


def ringy(c, r, n, seed):
    return [V(c.x + r * (1 + jitter(seed + k, 0.15)) * cos(k * 2 * pi / n + seed),
              c.y, c.z + r * (1 + jitter(seed + k * 5, 0.15)) * sin(k * 2 * pi / n + seed)) for k in range(n)]


def puff(p, x, y, zz, r, region, seed, squash=0.8, ao=0.0):
    """A soft faceted smoke puff: a squashed six sided ball with a darker underside and a lighter crown."""
    profile = [(r * 0.8, -r * squash * 0.5), (r, r * squash * 0.1), (r * 0.66, r * squash * 0.62)]
    rings = [ring_at(V(x, y + h, zz), rr, 6, seed + j) for j, (rr, h) in enumerate(profile)]
    p.loft(rings, region, tip_start=V(x, y - r * squash, zz), tip_end=V(x + 0.05 * r, y + r * squash, zz),
           band_regions=[region] * 2, band_ao=[ao - 0.06, ao + 0.08])


def ring_at(c, r, n, seed):
    return [V(c.x + r * (1 + jitter(seed * 3 + k, 0.1)) * cos(k * 2 * pi / n + seed * 0.7), c.y,
              c.z + r * (1 + jitter(seed * 7 + k, 0.1)) * sin(k * 2 * pi / n + seed * 0.7)) for k in range(n)]


def smoulder_rubble(p):
    """A low burnt heap with glowing embers and a thin curl of smoke. It fills a 2.2 x 1.8 m footprint."""
    profile = [(1.1, 0.0), (0.8, 0.3), (0.35, 0.48)]
    rings = [[V(r * (1 + jitter(j * 7 + k, 0.2)) * cos(k * pi / 3.5), h,
                r * 0.8 * (1 + jitter(j * 3 + k, 0.2)) * sin(k * pi / 3.5)) for k in range(7)]
             for j, (r, h) in enumerate(profile)]
    p.loft(rings, 'hair', cap_end=True, band_regions=['hair', 'metal'], ao=-0.04)
    for i in range(9):
        a = i * 2.4
        r = 0.25 + 0.6 * ((i * 5) % 7) / 7
        x, zz = r * cos(a), r * 0.75 * sin(a)
        y = max(0.0, 0.46 * (1 - (r / 1.1) ** 1.5))
        p.box((x, y + 0.04, zz), (0.2, 0.08, 0.12), 'accent' if i % 3 == 0 else 'secondary',
              right=V(cos(a * 1.3), 0.2, sin(a * 1.3)).normalized(), ao=jitter(i, 0.08))
    rod(p, (-1.0, 0.04, 0.2), (0.4, 0.55, -0.1), 0.07, 'eye', n=4)
    rod(p, (0.9, 0.04, -0.4), (-0.1, 0.45, 0.3), 0.06, 'eye', n=4)
    flame(p, (0.1, 0.4, 0.0), 0.45, 0.12, 0.05, 71, 'accent', 0.1)
    for i, (x, y, r) in enumerate(((0.15, 0.85, 0.3), (0.35, 1.25, 0.38), (0.65, 1.7, 0.46), (1.0, 2.2, 0.52))):
        puff(p, x, y, jitter(i, 0.1), r, 'skin', i + 11, squash=1.0, ao=0.04 * i)


def burnt_truck(p):
    """A burnt-out lorry on its rims. The cab is open, the canopy hoops are bare and the bonnet is up. It faces +Z."""
    # Chassis rails, a buckled bed and the cab shell.
    for x in (-0.5, 0.5):
        block(p, x - 0.08, x + 0.08, 0.42, 0.6, -2.9, 2.6, 'metal', -0.04)
    with p.placed(Matrix.Rotation(0.04, 4, 'Z')):
        block(p, -1.1, 1.1, 0.6, 0.68, -2.95, 0.55, 'secondary', -0.02)
        for x in (-1.1, 1.1):
            block(p, *sorted((x, x * 0.96)), 0.68, 1.12, -2.95, 0.55, 'secondary', 0.02)
        block(p, -1.1, 1.1, 0.68, 1.12, -2.98, -2.9, 'secondary', 0.04)
        for k, zz in enumerate((-2.7, -1.75, -0.8, 0.3)):
            pts = [V(-1.06, 1.12, zz), V(-1.0, 2.0 - 0.1 * (k == 2), zz), V(0, 2.3 - 0.35 * (k == 2), zz),
                   V(1.0, 2.0, zz), V(1.06, 1.12, zz)]
            for a, b in zip(pts, pts[1:]):
                rod(p, a, b, 0.035, 'metal', n=3, caps=False)
    p.box((0, 1.15, 1.35), (1.86, 1.1, 1.3), 'primary', bevel=0.05, ao=-0.02)
    block(p, -0.95, 0.95, 1.7, 1.78, 0.68, 1.95, 'primary', 0.04)
    for x in (-0.93, 0.93):
        block(p, *sorted((x, x * 0.9)), 0.7, 1.75, 0.72, 0.8, 'primary', 0.02)
    p.box((0, 1.38, 2.0), (1.7, 0.6, 0.05), 'eye', ao=-0.1)
    # The bonnet is open over a blackened engine.
    p.box((0, 0.88, 2.55), (1.2, 0.5, 1.0), 'eye', ao=-0.12)
    p.box((0.62, 1.4, 2.5), (0.05, 0.75, 0.95), 'primary', right=V(0.4, 1, 0).normalized(), up=V(-1, 0.4, 0).normalized(),
          ao=0.02)
    block(p, -0.66, 0.66, 0.5, 1.15, 3.05, 3.12, 'metal', 0.04)
    for x in (-1.0, 1.0):
        p.box((x, 0.95, 2.6), (0.42, 0.06, 1.1), 'primary', up=V(x * 0.25, 1, 0).normalized(), ao=0.04)
    # Rims without tyres. One rear rim has dropped off its hub.
    for zz in (-2.1, -1.1, 2.45):
        for side in (-1, 1):
            if side > 0 and zz == -1.1:
                continue
            wheel(p, side * 0.98, 0.36, zz, 0.36, 0.2, 'metal', n=7, hub_side=side)
    p.lathe([(0.36, 0.0), (0.36, 0.18), (0.18, 0.18)], 7, 'metal', center=(1.65, 0, -0.6), cap_end=True)
    # Scorch on the road and a spilt jerrycan.
    patch(p, [V(-1.8, 0.005, -3.4), V(1.6, 0.005, -3.1), V(1.9, 0.005, 3.0), V(-1.5, 0.005, 3.3)], 'hair', Y, -0.1)
    p.box((-1.45, 0.17, 1.0), (0.18, 0.34, 0.46), 'accent', right=V(0.2, 0, 1).normalized(), up=V(0.4, 1, 0).normalized(),
          bevel=0.02)


def tank_wreck(p):
    """A hero knocked-out tank: detailed dished road wheels, sprockets, articulated track links with broken left
    track strewn forward, blown turret tilted onto the rear deck with open hatch, mantlet & barrel, engine deck
    louvres, torn mudguard and blast scorch. It faces +Z."""
    for side in (-1, 1):
        x0, x1 = sorted((side * 1.0, side * 1.45))
        section(p, x0, x1, [(-2.3, 0.42), (-2.0, 0.0), (1.9, 0.0), (2.35, 0.48), (2.0, 0.86), (-2.15, 0.86)], 'metal',
                -0.06)
        track_grousers(p, side * 1.225, 0.44, -2.05, 1.90, 0.86, count=12)
        for i in range(5):
            disc(p, side * 1.45, 0.40, -1.6 + i * 0.8, 0.34, side, 'secondary', n=8, depth=0.07)
        disc(p, side * 1.45, 0.54, 2.08, 0.26, side, 'metal', n=8, depth=0.07)
        disc(p, side * 1.45, 0.52, -2.10, 0.24, side, 'metal', n=8, depth=0.06)
        block(p, *sorted((side * 0.98, side * 1.5)), 0.86, 0.91, -2.25, 2.2, 'primary', 0.02)
    section(p, -1.0, 1.0, [(-2.2, 0.32), (2.1, 0.32), (2.4, 0.9), (-2.2, 0.9)], 'primary', -0.04)
    section(p, -1.3, 1.3, [(-2.25, 0.9), (2.3, 0.9), (1.5, 1.5), (-2.0, 1.5), (-2.25, 1.2)], 'primary', 0.02)
    for lv in range(4):
        block(p, -0.95, 0.95, 1.50, 1.54, -2.05 + lv * 0.24, -1.93 + lv * 0.24, 'metal', -0.08)
    for ex in (-0.48, 0.48):
        p.prism(V(ex, 1.18, -2.25), V(ex, 1.18, -2.55), 0.09, 0.09, 6, 'metal', up=Y)
    # Empty scorched turret ring + blasted-off turret resting tilted on the engine deck with open cupola hatch.
    p.lathe([(0.78, 1.50), (0.78, 1.56), (0.58, 1.56)], 10, 'eye', cap_end=True, ao=-0.12)
    with p.placed(Matrix.Translation(V(-0.4, 1.95, -1.4)) @ Matrix.Rotation(0.35, 4, 'Z') @ Matrix.Rotation(2.4, 4, 'Y')):
        p.box((0, 0, 0), (1.44, 0.72, 1.66), 'primary', taper=0.82, bevel=0.07, ao=0.02)
        p.box((0, 0.02, 0.86), (0.68, 0.44, 0.24), 'metal', bevel=0.03, ao=0.04)
        p.prism(V(0, 0.0, 0.88), V(0, 0.0, 2.68), 0.10, 0.08, 8, 'primary', cap_start=False)
        p.prism(V(0, 0.0, 2.64), V(0, 0.0, 2.92), 0.14, 0.14, 8, 'metal', ao=0.06)
        p.prism(V(-0.36, 0.36, -0.30), V(-0.36, 0.62, -0.30), 0.26, 0.24, 8, 'primary', up=X, ao=0.04)
        p.box((-0.14, 0.72, -0.30), (0.05, 0.36, 0.36), 'metal', up=V(0.5, 1, 0).normalized(), ao=0.06)
        p.box((0, 0.06, -0.94), (1.16, 0.36, 0.32), 'secondary', bevel=0.02, ao=-0.04)
    # Broken left track links with grouser teeth strewn out over the road.
    for i in range(8):
        p.box((-1.25, 0.03, 2.52 + i * 0.30), (0.46, 0.06, 0.24), 'metal', right=V(1, 0, 0.04 * i).normalized(),
              ao=jitter(i, 0.06))
        p.box((-1.25, 0.075, 2.52 + i * 0.30), (0.44, 0.03, 0.07), 'secondary', right=V(1, 0, 0.04 * i).normalized(),
              ao=0.04)
    patch(p, [V(-2.2, 0.005, -2.9), V(2.0, 0.005, -2.6), V(2.3, 0.005, 2.6), V(-1.9, 0.005, 2.8)], 'hair', Y, -0.1)
    p.box((1.15, 1.02, 1.7), (0.5, 0.05, 0.6), 'metal', right=V(1, 0.6, 0.1).normalized(), ao=0.04)
    for side in (-1, 1):
        x = side * 1.305
        patch(p, [V(x, 1.0, -1.6), V(x, 1.02, -0.4), V(x, 1.35, -0.6), V(x, 1.4, -1.4)], 'hair', V(side, 0, 0), -0.04)


def ops_room(p):
    """A signals and map room for a 6 x 4 m lot. Floor at Y = 0. The door lane at X = 0 stays clear.

    A map table stands left, a radio desk and a shelf unit line the back wall, a wall map hangs right.
    """
    # The map table with a spread map, weights and a hanging lamp cord.
    block(p, -2.6, -1.0, 0.78, 0.84, -0.6, 0.6, 'secondary', 0.04)
    for x in (-2.5, -1.1):
        for zz in (-0.5, 0.5):
            block(p, x - 0.04, x + 0.04, 0, 0.78, zz - 0.04, zz + 0.04, 'secondary', -0.06)
    block(p, -2.5, -1.1, 0.84, 0.846, -0.5, 0.48, 'skin', 0.12)
    for x, zz, region in ((-2.1, -0.2, 'hair'), (-1.6, 0.15, 'primary'), (-1.9, 0.3, 'accent')):
        patch(p, [V(x - 0.18, 0.848, zz - 0.12), V(x + 0.18, 0.848, zz - 0.12), V(x + 0.16, 0.848, zz + 0.12),
                  V(x - 0.2, 0.848, zz + 0.1)], region, Y, 0.06)
    for x, zz in ((-2.4, -0.4), (-1.2, 0.38)):
        block(p, x - 0.04, x + 0.04, 0.846, 0.9, zz - 0.04, zz + 0.04, 'metal')
    for x, zz in ((-1.8, 0.95),):
        block(p, x - 0.2, x + 0.2, 0.44, 0.48, zz - 0.2, zz + 0.2, 'secondary', 0.02)
        for dx in (-0.16, 0.16):
            block(p, x + dx - 0.025, x + dx + 0.025, 0, 0.44, zz - 0.17, zz - 0.12, 'secondary', -0.06)
            block(p, x + dx - 0.025, x + dx + 0.025, 0, 0.9, zz + 0.12, zz + 0.17, 'secondary', -0.06)
        block(p, x - 0.2, x + 0.2, 0.62, 0.86, zz + 0.13, zz + 0.17, 'secondary', 0.04)
    # The radio desk with a set, a field telephone and a headset.
    block(p, 0.7, 2.1, 0.74, 0.8, -1.95, -1.35, 'secondary', 0.04)
    for x in (0.75, 2.05):
        block(p, x - 0.04, x + 0.04, 0, 0.74, -1.9, -1.4, 'secondary', -0.06)
    block(p, 0.85, 1.65, 0.8, 1.28, -1.92, -1.58, 'hair', -0.02)
    block(p, 0.9, 1.6, 0.86, 1.22, -1.58, -1.56, 'metal', 0.04)
    for i, (x, y) in enumerate(((1.0, 1.1), (1.2, 1.1), (1.05, 0.95))):
        p.prism(V(x, y, -1.56), V(x, y, -1.52), 0.035, 0.03, 5, 'skin' if i < 3 else 'accent', up=Y, ao=0.1)
    block(p, 1.25, 1.55, 1.0, 1.08, -1.56, -1.555, 'eye', 0.2)
    rod(p, (1.6, 1.28, -1.8), (1.75, 2.1, -1.85), 0.012, 'metal', n=3)
    block(p, 1.75, 2.0, 0.8, 0.92, -1.7, -1.5, 'primary', 0.04)
    p.prism(V(1.76, 0.95, -1.6), V(1.99, 0.95, -1.6), 0.035, 0.035, 5, 'metal', up=Y)
    # Shelves with files, boxes and tins on the back wall.
    block(p, 2.25, 2.95, 0, 2.1, -1.98, -1.62, 'secondary', -0.04)
    for y in (0.45, 0.95, 1.45):
        block(p, 2.28, 2.92, y, y + 0.04, -1.95, -1.62, 'secondary', 0.06)
        for k in range(3):
            x = 2.35 + k * 0.19
            h = 0.22 + 0.08 * ((k + int(y * 10)) % 3)
            block(p, x, x + 0.12, y + 0.04, y + 0.04 + h, -1.9, -1.66,
                  ('primary', 'skin', 'accent', 'hair')[(k + int(y * 3)) % 4], jitter(k + int(y * 7), 0.08))
    # A wall map and a plotting board on the right wall.
    block(p, 2.9, 2.94, 1.2, 2.2, -0.6, 0.9, 'secondary', 0.04)
    block(p, 2.886, 2.9, 1.25, 2.15, -0.55, 0.85, 'skin', 0.12)
    for zz, y, region in ((-0.2, 1.5, 'hair'), (0.4, 1.8, 'primary'), (0.1, 1.95, 'accent')):
        patch(p, [V(2.884, y - 0.16, zz - 0.2), V(2.884, y - 0.16, zz + 0.2), V(2.884, y + 0.14, zz + 0.18),
                  V(2.884, y + 0.12, zz - 0.18)], region, -X, 0.06)
    # A filing cabinet and a stack of ammunition boxes by the door.
    block(p, -2.95, -2.45, 0, 1.3, -1.95, -1.4, 'metal', 0.02)
    for y in (0.3, 0.72, 1.12):
        block(p, -2.85, -2.55, y, y + 0.05, -1.4, -1.38, 'skin', 0.1)
    for k, (x, y) in enumerate(((-1.6, 0.0), (-1.2, 0.0), (-1.4, 0.3))):
        block(p, x - 0.19, x + 0.19, y, y + 0.3, -1.95, -1.55, 'primary', jitter(k, 0.06))


def pantry_shelves(p):
    """A 2.6 m wall of shelves, crates, sacks, coats on pegs and a broom. Its back is Z = 0 and it faces +Z."""
    block(p, -1.3, 1.3, 0, 2.0, 0, 0.04, 'secondary', -0.06)
    for x in (-1.28, 0.0, 1.28):
        block(p, x - 0.03, x + 0.03, 0, 2.0, 0.04, 0.42, 'secondary', -0.02)
    for y in (0.5, 1.0, 1.5, 1.96):
        block(p, -1.3, 1.3, y, y + 0.04, 0.04, 0.42, 'secondary', 0.06)
    for k in range(16):
        shelf = (0.04, 0.54, 1.04, 1.54)[k % 4]
        x = -1.15 + (k // 4) * 0.62 + jitter(k, 0.08)
        if abs(x) < 0.12:
            x += 0.2
        h = 0.14 + 0.1 * ((k * 3) % 4)
        region = ('accent', 'skin', 'primary', 'hair', 'metal')[k % 5]
        if k % 3 == 0:
            p.lathe([(0.07, shelf), (0.07, shelf + h), (0.05, shelf + h + 0.04)], 6, region, center=(x, 0, 0.22),
                    cap_end=True, ao=jitter(k, 0.08))
        else:
            block(p, x - 0.13, x + 0.13, shelf, shelf + h, 0.1, 0.38, region, jitter(k, 0.08))
    for k, (x, region) in enumerate(((-0.9, 'skin'), (0.6, 'primary'))):
        p.lathe([(0.24, 0), (0.26, 0.4), (0.12, 0.58)], 6, region, center=(x, 0, 0.75), cap_end=True, ao=-0.02 + 0.04 * k)
    block(p, 0.85, 1.35, 0, 0.42, 0.55, 1.0, 'secondary', 0.04)
    rod(p, (-1.55, 0.0, 0.25), (-1.45, 1.4, 0.08), 0.02, 'secondary', n=3)
    p.box((-1.56, 0.12, 0.27), (0.3, 0.22, 0.08), 'hair', ao=-0.04)
    p.box((1.55, 1.25, 0.12), (0.4, 0.95, 0.14), 'primary', taper=(1.2, 1.0), ao=-0.04)
    rod(p, (1.55, 1.75, 0.0), (1.55, 1.75, 0.2), 0.02, 'metal', n=3)


def beach_log_ramp(p):
    """A sloped log ramp on two props with a mine lashed to its top. The ramp faces the sea at +Z."""
    rod(p, (0, 0, 1.8), (0, 2.1, -1.2), 0.15, 'secondary', n=6)
    rod(p, (0.0, 0, -1.4), (0, 1.75, -0.8), 0.12, 'secondary', n=6)
    rod(p, (-0.55, 0, -0.6), (0, 1.2, -0.2), 0.1, 'secondary', n=5)
    rod(p, (0.55, 0, -0.6), (0, 1.2, -0.2), 0.1, 'secondary', n=5)
    p.lathe([(0.16, 0.0), (0.18, 0.08), (0.06, 0.13)], 7, 'metal', center=(0, 2.06, -1.16), cap_start=True,
            cap_end=True)
    rod(p, (-0.14, 2.0, -1.0), (0.14, 2.0, -1.3), 0.015, 'skin', n=3)
    for k, (x, zz) in enumerate(((0.3, 1.4), (-0.4, 0.6), (0.6, -1.2))):
        p.box((x, 0.03, zz), (0.4, 0.06, 0.25), 'hair', right=V(cos(k), 0, sin(k)), taper=0.7, ao=0.04)


def sea_stack(p):
    """A chalk sea stack 6 m tall with fallen blocks and a green cap. It stands in the shallows."""
    profile = [(1.7, 0.0), (1.55, 1.4), (1.25, 3.2), (1.05, 4.8), (1.1, 5.6), (0.55, 6.05)]
    rings = []
    for j, (r, h) in enumerate(profile):
        rings.append([V(r * (1 + jitter(j * 7 + k, 0.2)) * cos(k * 2 * pi / 7), h + jitter(j * 3 + k, 0.12 * (0 < j < 5)),
                        r * 0.85 * (1 + jitter(j * 5 + k, 0.2)) * sin(k * 2 * pi / 7)) for k in range(7)])
    p.loft(rings, 'skin', cap_end=True, band_regions=['metal', 'skin', 'skin', 'primary', 'hair'],
           band_ao=[-0.08, 0.0, 0.06, 0.04, 0.08])
    for k in range(4):
        y = 1.2 + k * 1.1
        a = k * 1.9
        r = profile[1][0] - 0.1 * k
        p.box((r * cos(a), y, r * 0.85 * sin(a)), (0.7, 0.08, 0.5), 'metal', right=V(-sin(a), 0, cos(a)), ao=-0.06)
    for i, (x, zz, s) in enumerate(((2.2, 0.8, 0.9), (-1.9, 1.4, 0.7), (1.0, -2.1, 0.6), (2.6, -0.9, 0.5),
                                    (-2.4, -0.6, 0.55))):
        p.box((x, s * 0.35, zz), (s, s * 0.7, s * 0.8), 'skin' if i % 2 else 'metal', right=V(cos(i * 1.3), 0.2, sin(i * 1.3)).normalized(),
              taper=0.72, bevel=0.04, ao=jitter(i, 0.06))


def cliff_scree(p):
    """Fallen chalk blocks and flints that spread 6 m along a cliff foot. The cliff side is -Z."""
    profile_rows = []
    for c in range(5):
        x = -3 + c * 1.5
        h = 0.05 if c in (0, 4) else 0.55 + jitter(c, 0.2)
        profile_rows.append([V(x, 0, -1.2), V(x, h + 0.4, -1.0), V(x, h * 0.6, 0.0), V(x, 0, 1.0)])
    for j in range(4):
        a, b = profile_rows[j], profile_rows[j + 1]
        for k, role in enumerate(('skin', 'primary', 'metal')):
            patch(p, [a[k], b[k], b[k + 1], a[k + 1]], role, V(0, 1, 0.4), jitter(j * 3 + k, 0.05))
    for i in range(12):
        x = -2.7 + (i * 0.47) % 5.4
        zz = -0.6 + ((i * 5) % 9) / 9 * 1.6
        s = 0.25 + 0.35 * ((i * 7) % 5) / 5
        p.box((x, s * 0.3 + max(0.0, 0.35 - zz * 0.3), zz), (s * 1.2, s * 0.6, s), 'skin' if i % 3 else 'metal',
              right=V(cos(i * 2.1), 0.2 * jitter(i), sin(i * 2.1)).normalized(), taper=0.75, bevel=0.03,
              ao=jitter(i * 3, 0.07))


def armoured_running_gear(p):
    """Five road wheels, a sprocket, an idler, return rollers and a track tread a side for the medium tank.

    It shares the tank origin: tracks centre at X = +/-1.03, Z = -2.09 .. 2.09.
    """
    for side in (-1, 1):
        x = side * 1.31
        for i in range(5):
            disc(p, x, 0.34, -1.52 + i * 0.76, 0.3, side, 'secondary', n=7, depth=0.07)
        disc(p, x, 0.62, 1.86, 0.27, side, 'metal', n=8, depth=0.06)
        disc(p, x, 0.58, -1.9, 0.23, side, 'metal', n=7, depth=0.06)
        for zz in (-0.8, 0.4):
            disc(p, x, 0.86, zz, 0.08, side, 'metal', n=5, depth=0.04)
        # Tread plates stand proud of the track top.
        for k in range(12):
            zz = -1.85 + k * 0.33
            block(p, *sorted((side * 0.78, side * 1.28)), 0.94, 0.965, zz - 0.07, zz + 0.07, 'metal', -0.04)


# ---- Catalogue --------------------------------------------------------------------------------

ENVIRONMENT_PROPS = [
    entry('ruin_shell_two', 'Blown Two Storey Shell', ruin_shell, 2),
    entry('ruin_shell_three', 'Blown Three Storey Shell', ruin_shell, 3),
    entry('bunk_room', 'Billet Bunks and Cots', bunk_room),
    entry('parlour_set', 'Piano, Wardrobe and Laid Table', parlour_set),
    entry('shop_signs', 'Period Shop Signs', shop_signs),
    entry('parachute', 'Spent Parachute', parachute),
    entry('war_memorial', 'Village War Memorial', war_memorial),
    entry('battle_debris', 'Street Battle Debris', battle_debris),
    entry('mud_churned', 'Churned Mud Slab', mud_slab, 'churned'),
    entry('mud_cratered', 'Shell Cratered Mud Slab', mud_slab, 'cratered'),
    entry('mud_edge', 'Mud to Pasture Edge', mud_slab, 'edge'),
    entry('road_lane_mud', 'Muddy Cart Road', road, 'lane', 1),
    entry('road_lane_shelled', 'Shell Pocked Cart Road', road, 'lane', 2),
    entry('road_tee_mud', 'Muddy Side Lane Junction', road, 'tee', 1),
    entry('ridge_backdrop', 'Wooded Ridge Backdrop', ridge_backdrop),
    entry('hill_backdrop', 'Down Hill Backdrop', hill_backdrop),
    entry('tank_destroyer', 'Casemate Tank Destroyer', tank_destroyer),
    entry('dive_bomber', 'Spatted Dive Bomber', dive_bomber),
    entry('submarine', 'Coastal Submarine', submarine),
    entry('saloon_car', 'Family Saloon Car', saloon_car),
    entry('tourer_car', 'Open Tourer Car', tourer_car),
    entry('wall_stump', 'Shot Down Brick Wall Run', wall_stump),
    entry('facade_collapsed', 'Half Fallen Terrace Front', facade_collapsed),
    entry('wall_scar_shell', 'Shell Hole Wall Scar', wall_scar_shell),
    entry('wall_scar_spall', 'Spalled Render Brick Patch', wall_scar_spall),
    entry('wall_scar_courses', 'Missing Brick Courses Band', wall_scar_courses),
    entry('rubble_pile_brick', 'Brick Rubble Mound', rubble_pile_brick),
    entry('rubble_street', 'Street Edge Rubble Strip', rubble_street),
    entry('sandbag_curve', 'Curved Sandbag Breastwork', sandbag_curve),
    entry('fire_wreck', 'Burning Wreck Fire', wreck_fire),
    entry('smoke_column', 'Rising Smoke Column', smoke_plume),
    entry('smoulder_rubble', 'Smouldering Rubble Heap', smoulder_rubble),
    entry('burnt_truck', 'Burnt-Out Lorry', burnt_truck),
    entry('tank_wreck', 'Knocked-Out Medium Tank', tank_wreck),
    entry('ops_room', 'Signals and Map Room Set', ops_room),
    entry('pantry_shelves', 'Pantry Shelves and Pegs', pantry_shelves),
    entry('beach_log_ramp', 'Mined Log Ramp Obstacle', beach_log_ramp),
    entry('sea_stack', 'Chalk Sea Stack', sea_stack),
    entry('cliff_scree', 'Fallen Chalk Scree', cliff_scree),
]
