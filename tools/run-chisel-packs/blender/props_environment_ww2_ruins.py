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
from props_environment_ww2_armour import disc, quad, track, wheel
from props_environment_ww2_finish import extrusion
from props_environment_ww2_front import brick_chunks, jitter, rod


def patch(p, points, region, toward=Y, ao=0.0):
    p.face([p.vert(v) for v in points], region, toward=toward, ao=ao)


# ---- Ruined multi-storey shells -------------------------------------------------------

def ruin_shell(p, storeys):
    """A blown-out terrace shell with exposed joists, a broken stair and shattered rafters."""
    h = 2.7 * storeys
    zf = 1.85
    block(p, -3, 3, 0, 0.10, -2, 2, 'metal')
    # The left party wall stands almost to the eaves. Its broken head steps down.
    for z0, z1, top in ((-2, -0.9, h), (-0.9, 0.2, h - 0.8), (0.2, 1.1, h - 2.0), (1.1, 1.95, h - 1.3)):
        block(p, -3, -2.82, 0.10, top, z0, z1, 'skin')
        block(p, -3.01, -2.81, top - 0.12, top, z0, z1, 'secondary', 0.1)
    # The right party wall has fallen into the next lot.
    for z0, z1, top in ((-2, -1.0, h * 0.62), (-1.0, 0.2, h * 0.36), (0.2, 1.95, 1.2)):
        block(p, 2.82, 3, 0.10, top, z0, z1, 'skin')
    # The back wall keeps its piers. The window bays are blown open.
    for x0, x1, top in ((-2.82, -2.05, h - 0.3), (-0.55, 0.55, h - 1.1), (2.05, 2.82, h * 0.55)):
        block(p, x0, x1, 0.10, top, -2, -1.82, 'skin')
    for k in range(storeys):
        y = 0.10 + 2.7 * k
        for x0, x1 in ((-2.05, -0.55), (0.55, 2.05)):
            if k == storeys - 1 and x0 > 0:
                continue
            block(p, x0, x1, y, y + 0.85, -2, -1.82, 'skin' if k % 2 == 0 else 'primary', 0.04 * k)
    # The front keeps a shop fascia and broken piers above it.
    for x0, x1, top in ((-2.82, -2.1, h - 0.2), (-0.45, 0.45, h - 1.6), (2.1, 2.82, h * 0.48)):
        block(p, x0, x1, 0.10, top, zf - 0.1, zf + 0.1, 'skin')
    block(p, -2.82, 0.9, 2.45, 2.95, zf - 0.1, zf + 0.12, 'accent', 0.04)
    block(p, -2.1, -0.45, 0.10, 0.6, zf - 0.1, zf + 0.1, 'skin')
    for k in range(1, storeys):
        y = 2.7 * k
        block(p, -2.1, -0.45, y + 0.2, y + 1.0, zf - 0.1, zf + 0.1, 'skin')
        if k == 1:
            block(p, 0.45, 1.6, y + 0.2, y + 0.75, zf - 0.1, zf + 0.1, 'skin')
    # Wallpaper and the ghost of a fireplace mark each floor on the party wall.
    for k in range(storeys):
        y = 0.10 + 2.7 * k
        top = min(y + 2.5, h - 0.4 - 0.8 * (k == storeys - 1))
        patch(p, [V(-2.818, y + 0.3, -1.8), V(-2.818, y + 0.3, 0.1), V(-2.818, top, 0.1), V(-2.818, top, -1.8)],
              'primary', X, 0.04 * k)
        patch(p, [V(-2.817, y + 0.1, -1.2), V(-2.817, y + 0.1, -0.5), V(-2.817, y + 1.1, -0.65),
                  V(-2.817, y + 1.1, -1.05)], 'eye', X, 0.1)
    # Joists span from the back wall. The right ends have snapped and hang down.
    for k in range(1, storeys):
        y = 2.7 * k
        for i, x in enumerate((-2.55, -1.85, -1.15, -0.45, 0.25)):
            if i < 3:
                block(p, x - 0.05, x + 0.05, y - 0.1, y + 0.1, -1.82, 1.75, 'secondary', 0.04 * i)
            else:
                end = V(x + 0.25, y - 0.55 - 0.25 * (i - 3), 0.2 - 0.6 * (i - 3))
                rod(p, (x, y, -1.82), end, 0.07, 'secondary', n=4)
        block(p, -2.82, -1.0, y + 0.1, y + 0.14, -1.82, 0.9, 'secondary', -0.04)
    # A broken stair climbs the party wall and stops short of the first floor.
    run = V(0, 2.1, -2.6)
    p.box(V(-2.62, 0.10 + run.y / 2, 1.1 + run.z / 2) + V(0, 0, 0), (0.08, 0.26, run.length), 'secondary',
          up=V(0, 2.6, 2.1).normalized(), right=X)
    for i in range(4):
        t = (i + 0.5) / 5.4
        block(p, -2.8, -2.05, 0.10 + run.y * t - 0.04, 0.10 + run.y * t, 1.1 + run.z * t - 0.14,
              1.1 + run.z * t + 0.14, 'secondary', 0.06 - 0.03 * i)
    # Rafters and a slab of roof hang from the high wall head.
    top = h
    for i, z in enumerate((-1.7, -0.6)):
        rod(p, (-2.85, top, z), (-0.6 + 0.5 * i, top - 1.6 - 0.5 * i, z + 0.4), 0.07, 'secondary', n=4)
    p.box((-2.0, top - 0.55, -1.3), (1.6, 0.08, 1.2), 'metal', right=V(0.8, -0.55, 0).normalized(), ao=-0.04)
    # Fallen masonry fills the ground floor.
    brick_chunks(p, 71, [(1.4, 0.10, 0.4, 0.42), (0.6, 0.10, -1.2, 0.38), (2.4, 0.4, 0.7, 0.4), (-0.4, 0.10, 0.9, 0.3)])
    p.box((1.7, 0.45, -0.2), (1.6, 0.7, 2.0), 'secondary', taper=(0.35, 0.6), right=V(1, 0, 0.3).normalized(),
          ao=-0.04)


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
    """A low casemate tank destroyer with a long gun in a sloped front plate."""
    profile = [(-2.9, 0.42), (-2.55, 0.0), (2.5, 0.0), (2.95, 0.5), (2.65, 0.86), (-2.7, 0.86)]
    for side in (-1, 1):
        x0, x1 = sorted((side * 0.95, side * 1.5))
        track(p, x0, x1, profile)
        for i in range(4):
            disc(p, side * 1.5, 0.42, -1.85 + i * 1.2, 0.38, side, 'secondary')
        block(p, *sorted((side * 0.9, side * 1.56)), 0.86, 0.92, -2.85, 2.85, 'primary', 0.04)
        # Skirt plates hang over the upper run.
        p.box((side * 1.6, 0.92, -0.2), (0.04, 0.42, 4.2), 'primary', ao=-0.02 * side)
    section(p, -0.95, 0.95, [(-2.7, 0.3), (2.6, 0.3), (2.95, 0.86), (-2.8, 0.86)], 'primary', -0.04)
    # The casemate slopes on all sides. The gun leaves through the front plate.
    outline = [(-1.5, -2.7), (1.5, -2.7), (1.5, 1.2), (1.1, 2.9), (-1.1, 2.9), (-1.5, 1.2)]
    rings = [[V(x, 0.92, z) for x, z in outline], [V(x * 0.78, 1.86, z * 0.86 - 0.35) for x, z in outline]]
    p.loft(rings, 'primary', cap_start=True, cap_end=True, ao=0.03)
    p.box((0.18, 1.45, 2.18), (0.72, 0.62, 0.42), 'primary', bevel=0.04, up=V(0, 1, -0.45).normalized(), ao=0.06)
    p.prism(V(0.18, 1.45, 2.4), V(0.18, 1.45, 5.6), 0.1, 0.085, 6, 'primary')
    p.box((0.18, 1.45, 5.7), (0.26, 0.22, 0.34), 'metal', ao=0.06)
    p.prism(V(-0.55, 1.86, -1.0), V(-0.55, 2.1, -1.0), 0.28, 0.24, 6, 'primary', up=X, ao=0.05)
    p.box((0.45, 1.88, -1.2), (0.5, 0.06, 0.6), 'metal')
    rod(p, (0.6, 1.88, -1.6), (0.6, 2.3, -1.6), 0.03, 'metal')
    # Stowage, spare links and a towing cable.
    p.box((0, 1.12, -3.0), (1.6, 0.4, 0.3), 'secondary', bevel=0.02, ao=-0.04)
    for x in (-0.6, 0.6):
        p.box((x, 1.32, 2.86), (0.5, 0.05, 0.42), 'metal', up=V(0, 1, 0.6).normalized(), ao=-0.04)
    rod(p, (1.25, 1.05, -2.3), (1.25, 1.05, 1.0), 0.035, 'secondary')
    # Unit signs and a number sit on both casemate sides.
    for side in (-1, 1):
        x = side * 1.42
        quad(p, [V(x, 1.08, -1.6), V(x, 1.08, -1.0), V(x, 1.4, -1.0), V(x, 1.4, -1.6)], 'accent', V(0, 1.3, -1.3),
             0.04)
        quad(p, [V(x, 1.1, 0.2), V(x, 1.1, 0.8), V(x, 1.22, 0.8), V(x, 1.22, 0.2)], 'skin', V(0, 1.2, 0.5), 0.06)
    for x in (-1.1, 1.1):
        p.box((x, 1.0, 2.95), (0.2, 0.16, 0.12), 'accent', ao=0.12)
    # Field stowage: jerrycans, packs and a rolled tarpaulin on the engine deck.
    for x in (-1.25, -0.9):
        p.box((x, 1.12, -2.35), (0.3, 0.42, 0.16), 'hair', bevel=0.02, ao=-0.04)
    for x, z in ((-0.7, -2.2), (0.75, -1.95)):
        p.box((x, 2.0, z), (0.42, 0.28, 0.34), 'secondary', taper=(0.9, 0.85), ao=0.08)
    p.prism(V(-0.9, 1.98, -2.45), V(0.9, 1.98, -2.45), 0.13, 0.13, 5, 'skin', up=Y, ao=-0.06)
    # Dark mottles break the casemate sides and roof.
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
    """A two-seat dive bomber on fixed spatted gear with dive brakes under the wings. The nose faces +Z."""

    def ring_at(z, rx, ry, cy):
        return [V(rx * cos(a), cy + ry * sin(a), z) for a in [pi / 8 + k * pi / 4 for k in range(8)]]

    with p.placed(Matrix.Rotation(-0.13, 4, 'X')):
        p.loft([ring_at(*r) for r in BOMBER_RINGS], 'primary',
               band_regions=['metal', 'primary', 'primary', 'primary', 'primary'], cap_start=True, cap_end=True)
        p.prism(V(0, 2.05, 3.7), V(0, 2.05, 4.05), 0.5, 0.2, 8, 'metal', cap_start=False)
        for k in range(3):
            a = k * 2 * pi / 3 + 0.5
            d = V(cos(a), sin(a), 0)
            p.box(V(0, 2.05, 4.1) + d * 0.85, (0.16, 1.5, 0.04), 'metal', up=d, right=V(-d.y, d.x, 0))
        # A long glazed canopy covers both seats.
        p.box((0, 2.82, 0.4), (0.82, 0.42, 2.6), 'eye', taper=(0.78, 0.9), bevel=0.05, ao=0.1)
        for z in (-0.4, 0.4, 1.2):
            p.box((0, 2.84, z), (0.86, 0.44, 0.05), 'primary', taper=(0.78, 0.9))
        for side in (-1, 1):
            # The wings taper to rounded tips with a small dihedral.
            p.box((side * 3.4, 1.55, 0.6), (5.6, 0.18, 1.9), 'primary', right=V(side, 0.09, 0).normalized(), up=Y,
                  taper=(0.92, 0.95), ao=0.03 * side)
            p.box((side * 6.25, 1.83, 0.45), (0.3, 0.14, 1.2), 'primary', right=V(side, 0.09, 0).normalized())
            p.box((side * 3.4, 1.38, 0.02), (2.6, 0.04, 0.32), 'metal', right=V(side, 0.09, 0).normalized(), ao=-0.06)
            quad(p, [V(side * 4.4, 1.648, 0.2), V(side * 5.2, 1.648, 0.25), V(side * 5.2, 1.648, 0.9),
                     V(side * 4.4, 1.648, 0.95)], 'accent', V(side * 4.8, 0.5, 0.6), 0.04)
            # The fixed leg ends in a spat over the wheel.
            x = side * 1.55
            p.box((x, 1.05, 1.25), (0.16, 0.95, 0.42), 'primary', up=V(0, 1, -0.12).normalized())
            p.box((x, 0.42, 1.2), (0.3, 0.72, 0.9), 'primary', bevel=0.06, taper=(0.6, 0.85), ao=0.04)
            wheel(p, x, 0.38, 1.2, 0.38, 0.14, 'eye', n=6)
            p.box((side * 1.5, 3.05, -4.25), (2.6, 0.1, 0.9), 'primary', right=V(side, 0, 0), taper=(0.6, 0.6))
        p.box((0, 3.45, -4.45), (0.1, 1.6, 1.3), 'primary', taper=(0.6, 0.5), ao=0.04)
        quad(p, [V(0.055, 3.0, -4.7), V(0.055, 3.0, -4.2), V(0.055, 3.4, -4.2), V(0.055, 3.4, -4.7)], 'accent',
             V(-1, 3.2, -4.45), 0.04)
        # A bomb hangs on a swing crutch under the belly.
        p.prism(V(0, 1.32, -0.6), V(0, 1.32, 1.1), 0.17, 0.17, 6, 'secondary', cap_start=False)
        p.prism(V(0, 1.32, 1.1), V(0, 1.32, 1.4), 0.17, 0.02, 6, 'secondary', cap_start=False)
        p.prism(V(0, 1.32, -0.6), V(0, 1.32, -0.95), 0.17, 0.12, 6, 'secondary')
        p.box((0, 1.56, 0.25), (0.08, 0.3, 0.9), 'metal')
        rod(p, (0, 2.3, -4.3), (0, 0.9, -4.4), 0.04, 'metal')
        wheel(p, 0, 0.89, -4.4, 0.16, 0.08, 'eye', n=6)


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
    for z, y in ((0.1, 0.98), (-1.15, 1.04)):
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
]
