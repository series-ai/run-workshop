"""Original WW2 frontline, elevation, airfield, field and street scenery in glTF metres.

The build centres each prop on its X and Z bounds and puts its lowest point at Y = 0.

Trenches use the passage grid. A cell is 6 m square. The clear lane runs along Z,
is 2.4 m wide, and has its floor at Y = .24. Earth walls fill |X| > 1.2 to 1.84 m.
The dugout and the hex pillbox have separate roofs. Fit the dugout roof at Y = 2.5
over the back half of its cell. Fit the pillbox roof at Y = 2.3.

Raised ground follows the road grade: a rise climbs from Y = .24 at Z = -3 to
1.14 at Z = +3. The high field, the river valley rims and the bridge decks meet
at 1.14. The river runs along X. Bridges carry the road along Z.

Cobbled streets keep the road cross section: a 3.6 m carriageway at Y = .24 and
.36 m pavements outside |X| = 1.8. The street end changes to a dirt lane at +Z.
Rear elevations fit on the back wall plane of a 6 x 4 m building lot.
"""

from math import atan2, cos, pi, radians, sin, sqrt

from mathutils import Matrix
from polykit import V, X, Y, Z
from props_environment_ww2 import blades, block, entry, passage, section, spoil_crest
from props_environment_ww2_finish import extrusion, pear_tree


def patch(p, points, region, toward=Y, ao=0.0):
    p.face([p.vert(v) for v in points], region, toward=toward, ao=ao)


def jitter(i, scale=1.0):
    """A repeatable value in [-scale, scale]."""
    return scale * (((i * 7919 + 104729) % 997) / 498.0 - 1.0)


def bag(p, x, y, z, length=0.58, yaw=0.0, region='skin', ao=0.0):
    p.box((x, y + 0.095, z), (length, 0.19, 0.36), region, right=V(cos(yaw), 0, -sin(yaw)),
          taper=(0.86, 0.74), bevel=0.042, corner=0.055, ao=ao)


def rod(p, a, b, radius, region, n=4, ao=0.0, caps=True):
    a, b = V(*a), V(*b)
    up = X if abs((b - a).normalized().y) > 0.9 else Y
    p.prism(a, b, radius, radius, n, region, up=up, cap_start=caps, cap_end=caps, ao=ao)


# ---- Trench line ------------------------------------------------------------

def wall_boards(p, a, b, lane, kind='planks', seed=0, y0=0.24, y1=1.68, posts=True, top=None):
    """Revet a vertical earth face from (x, z) `a` to `b`. `lane` is an (x, z) point in front of the face.

    Boards stand 2 to 4 cm proud of the face and tuck 1 cm into the earth at their edges, so no board
    shares the plane of the wall. Kinds: `planks` (horizontal timber), `wattle` (round woven withies) and
    `sheet` (corrugated iron). `top(u)` gives the wall head along a sloped face (planks only).
    """
    a3, b3 = V(a[0], 0, a[1]), V(b[0], 0, b[1])
    along = (b3 - a3).normalized()
    normal = V(-along.z, 0, along.x)
    if normal.dot(V(lane[0], 0, lane[1]) - (a3 + b3) / 2) < 0:
        normal = -normal

    def at(u, y, off):
        return a3 + (b3 - a3) * u + Y * y + normal * off

    height = y1 - y0
    if kind == 'planks':
        count = max(3, round(height / 0.29))
        step = height / count
        for j in range(count):
            lo, hi = y0 + j * step + 0.004, y0 + (j + 1) * step - 0.004
            u0 = 0.0
            if top is not None:
                # A sloped face rises toward u = 1. The board starts where the wall head clears it.
                if top(1.0) < hi:
                    continue
                u0 = 0.0 if top(0.0) >= hi else (hi - top(0.0)) / (top(1.0) - top(0.0))
            lean = 0.008 * jitter(seed + j)
            profile = [(-0.01, lo), (0.028 + lean, lo + 0.016), (0.034 + lean, hi - 0.022), (-0.01, hi)]
            rings = [[at(u0, y, off), at(1.0, y, off)] for off, y in profile]
            shade = 0.07 * jitter(seed * 3 + j, 1)
            p.loft(rings, 'skin' if (seed + j) % 4 else 'secondary', closed=False, toward=normal,
                   band_ao=[shade - 0.08, shade + 0.04, shade - 0.12])
    elif kind == 'wattle':
        count = max(3, round(height / 0.18))
        step = height / count
        profile = []
        for j in range(count):
            lo, hi = y0 + j * step, y0 + (j + 1) * step
            profile += [(-0.01, lo + 0.01), (0.04 + 0.01 * jitter(seed + j), (lo + hi) / 2), (-0.01, hi - 0.01)]
        rings = [[at(0.0, y, off), at(1.0, y, off)] for off, y in profile]
        bands = len(rings) - 1
        ao = [(0.05 if k % 3 == 0 else -0.06) + 0.04 * jitter(seed + k, 1) for k in range(bands)]
        region = ['primary' if (k // 3) % 2 else 'skin' for k in range(bands)]
        p.loft(rings, region[0], closed=False, toward=normal, band_regions=region, band_ao=ao)
    elif kind == 'sheet':
        length = (b3 - a3).length
        count = max(4, int(length / 0.14))
        low = [at(k / count, y0 + 0.05, 0.03 if k % 2 == 0 else 0.065) for k in range(count + 1)]
        high = [at(k / count, y1 - 0.12 - 0.08 * (k > count * 0.7), 0.03 if k % 2 == 0 else 0.065)
                for k in range(count + 1)]
        p.loft([low, high], 'metal', closed=False, toward=normal, ao=-0.04)
    else:
        raise ValueError(f'Unknown wall board kind "{kind}".')
    if posts:
        length = (b3 - a3).length
        count = max(2, round(length / 1.3) + 1)
        for k in range(count):
            u = 0.04 + 0.92 * k / (count - 1)
            head = y1 if top is None else min(y1, top(u))
            rod(p, at(u, y0 - 0.02, 0.075), at(u, head + 0.08, 0.075), 0.055, 'secondary', n=4, caps=False,
                ao=jitter(seed + k, 0.05))


def bag_crest(p, a, b, lane, y, seed=0, courses=2):
    """Courses of sandbags laid against the top of a face from (x, z) `a` to `b`, in a header and stretcher bond."""
    a3, b3 = V(a[0], 0, a[1]), V(b[0], 0, b[1])
    along = b3 - a3
    length = along.length
    along.normalize()
    normal = V(-along.z, 0, along.x)
    if normal.dot(V(lane[0], 0, lane[1]) - (a3 + b3) / 2) < 0:
        normal = -normal
    yaw = atan2(-along.z, along.x)
    for row in range(courses):
        count = int(length / 0.6)
        shift = 0.3 * (row % 2)
        for k in range(count - (row % 2)):
            c = a3 + along * (shift + 0.3 + k * 0.6) + normal * (0.15 - 0.06 * row)
            bag(p, c.x, y + row * 0.17, c.z, length=0.56, yaw=yaw, ao=jitter(seed + row * 17 + k, 0.07))


def lip_bags(p, x, z0, z1, y=1.84, step=0.62):
    """A sandbag course along a trench lip that runs along Z."""
    count = int((z1 - z0) / step)
    for i in range(count):
        z = z0 + step * (i + 0.5)
        bag(p, x, y(z) if callable(y) else y, z, length=0.58, yaw=pi / 2, ao=jitter(i + int(x * 7), 0.06))


def trench_walls(p, z0=-3, z1=3, height=1.68):
    block(p, -3, 3, 0, 0.24, -3, 3, 'secondary')
    for a, b in ((-3, -1.2), (1.2, 3)):
        block(p, a, b, 0.24, height, z0, z1, 'secondary')
        # Uneven spoil rounds the wall head behind the lip.
        inner, outer = (b, a) if a < 0 else (a, b)
        spoil_crest(p, z0, z1, inner, outer, height, int(inner * 10) + 5)


def duckboards(p, z0, z1):
    for x in (-0.42, 0.42):
        block(p, x - 0.05, x + 0.05, 0.24, 0.30, z0, z1, 'secondary', -0.1)
    count = int((z1 - z0) / 0.5)
    for i in range(count):
        z = z0 + 0.06 + i * 0.5
        patch(p, [V(-0.58, 0.302, z), V(0.58, 0.302, z), V(0.58, 0.302, z + 0.36), V(-0.58, 0.302, z + 0.36)],
              'skin', ao=0.05 * (i % 3))


# ---- Revetment overlays ------------------------------------------------------
# Each lining fits its trench cell with the same position and yaw. The build drops the lowest point
# (a post foot at Y = .22 in cell space) to Y = 0, so place a lining .22 m above its cell.

def trench_lining(p):
    """A 6 m straight cell: planks under a sandbag crest on the west face, wattle then sheet on the east face."""
    wall_boards(p, (-1.2, -3), (-1.2, 3), (0, 0), 'planks', seed=3, y1=1.3)
    bag_crest(p, (-1.2, -3), (-1.2, 3), (0, 0), 1.3, seed=5)
    wall_boards(p, (1.2, -3), (1.2, -0.6), (0, 0), 'wattle', seed=7)
    wall_boards(p, (1.2, -0.6), (1.2, 3), (0, 0), 'sheet', seed=9)


def passage_lining(p):
    """The eight corner faces of a passage cell (|X| or |Z| = 1.2, out to the cell edges)."""
    kinds = ('planks', 'wattle', 'planks', 'sheet', 'planks', 'sheet', 'wattle', 'planks')
    k = 0
    for sx in (-1, 1):
        for sz in (-1, 1):
            wall_boards(p, (sx * 1.2, sz * 1.2), (sx * 1.2, sz * 3), (0, sz * 2.1), kinds[k], seed=11 + k)
            wall_boards(p, (sx * 1.2, sz * 1.2), (sx * 3, sz * 1.2), (sx * 2.1, 0), kinds[k + 1], seed=17 + k)
            k += 2


def dugout_lining(p):
    """The trench faces in front of the dugout door (Z = 0 to 3)."""
    wall_boards(p, (-1.2, 0), (-1.2, 3), (0, 1.5), 'planks', seed=21)
    wall_boards(p, (1.2, 0), (1.2, 3), (0, 1.5), 'sheet', seed=23)


def pit_lining(p):
    """The gun pit cell: lane faces, the shoulders at Z = .4, the pit sides and the parapet."""
    wall_boards(p, (-1.2, 0.4), (-1.2, 3), (0, 1.5), 'planks', seed=31)
    wall_boards(p, (1.2, 0.4), (1.2, 3), (0, 1.5), 'wattle', seed=33)
    for sx in (-1, 1):
        wall_boards(p, (sx * 1.2, 0.4), (sx * 2.3, 0.4), (sx * 1.75, -1), 'planks', seed=35 + sx, posts=False)
    wall_boards(p, (-2.3, -3), (-2.3, 0.4), (0, -1), 'sheet', seed=37)
    wall_boards(p, (2.3, -3), (2.3, 0.4), (0, -1), 'planks', seed=39)
    wall_boards(p, (-2.3, -2.35), (2.3, -2.35), (0, 0), 'planks', seed=41, y1=1.12)


def mouth_lining(p):
    """Planks on the sloped faces of the trench mouth. The wall head climbs from Y = .26 at Z = -3 to 1.68."""
    head = lambda u: 0.26 + 1.42 * u
    wall_boards(p, (-1.2, -3), (-1.2, 3), (0, 0), 'planks', seed=43, top=head)
    wall_boards(p, (1.2, -3), (1.2, 3), (0, 0), 'planks', seed=47, top=head)


def trench_firestep(p):
    trench_walls(p)
    # The fire step and the parapet face -X.
    block(p, -1.2, -0.74, 0.24, 0.60, -2.7, 2.7, 'secondary', -0.06)
    block(p, -0.80, -0.72, 0.48, 0.64, -2.7, 2.7, 'skin', 0.06)
    for z in (-1.85, 0, 1.85):
        block(p, 1.13, 1.2, 0.34, 1.60, z - 0.84, z + 0.84, 'metal', 0.06)
        block(p, -1.2, -1.13, 0.68, 1.60, z - 0.84, z + 0.84, 'metal', 0.06)
    for z in (-2.78, -0.93, 0.93, 2.78):
        block(p, 1.07, 1.19, 0.24, 1.78, z - 0.06, z + 0.06, 'secondary')
        block(p, -1.19, -1.07, 0.24, 1.78, z - 0.06, z + 0.06, 'secondary')
    for i in range(9):
        bag(p, -1.62, 1.84, -2.64 + i * 0.66, ao=jitter(i, 0.05))
    lip_bags(p, 1.5, -2.9, 2.9, y=1.84)
    for i in (0, 1, 3, 4, 6, 7):
        bag(p, -1.58, 2.02, -2.31 + i * 0.66, length=0.56, ao=0.06)
    duckboards(p, -3, 3)


def trench_cross(p):
    passage(p, 'NSEW', 'cross')
    rod(p, (1.02, 0.24, 1.02), (1.02, 2.08, 1.02), 0.045, 'secondary')
    for y, yaw, length in ((1.86, 0, 0.62), (1.62, pi / 2, 0.54)):
        d = V(cos(yaw), 0, -sin(yaw))
        p.box(V(1.02, y, 1.02) - d * 0.30, (length, 0.16, 0.04), 'skin', right=d, ao=0.08)


def trench_mouth(p):
    # The full wall joins a passage at +Z. The banks run down to the field at -Z.
    block(p, -3, 3, 0, 0.24, -3, 3, 'secondary')
    for a, b in ((-3, -1.2), (1.2, 3)):
        section(p, a, b, [(-3, 0), (3, 0), (3, 1.68), (-3, 0.26)], 'secondary')
        section(p, a, b, [(-3, 0.26), (3, 1.68), (3, 1.84), (-3, 0.40)], 'primary', 0.08)
    for z in (1.4, 2.78):
        h = 0.26 + 1.42 * (z + 3) / 6
        block(p, 1.07, 1.19, 0.24, h, z - 0.06, z + 0.06, 'secondary')
        block(p, -1.19, -1.07, 0.24, h, z - 0.06, z + 0.06, 'secondary')
    for i, (x, z, yaw) in enumerate(((-1.6, -2.2, 0.4), (-2.1, -1.7, 1.2), (1.8, -2.5, -0.3), (2.3, -2.0, 0.9))):
        bag(p, x, 0.24 + 0.24 * (z + 3) / 6 + 0.02, z, yaw=yaw, ao=jitter(i, 0.06))
    for x in (-1.5, 1.5):
        lip_bags(p, x, 0.0, 3.0, y=lambda z: 0.40 + 1.44 * (z + 3) / 6 - 0.02)
    duckboards(p, -1.0, 3)


def trench_dugout(p):
    # The lane joins a passage at +Z. The room fills the back half of the cell.
    block(p, -3, 3, 0, 0.24, -3, 3, 'secondary')
    for a, b in ((-3, -1.2), (1.2, 3)):
        block(p, a, b, 0.24, 1.68, 0, 3, 'secondary')
        block(p, a, b, 1.68, 1.84, 0, 3, 'primary', 0.08)
    for a, b in ((-3, -1.8), (1.8, 3)):
        block(p, a, b, 0.24, 2.5, -3, 0, 'secondary', -0.04)
    block(p, -1.8, 1.8, 0.24, 2.5, -3, -2.8, 'secondary', -0.04)
    # The timber front has a 1.2 m door with 1.96 m of clear height.
    for a, b in ((-1.8, -0.6), (0.6, 1.8)):
        block(p, a, b, 0.24, 2.5, -0.12, 0, 'secondary', 0.06)
    block(p, -0.6, 0.6, 2.2, 2.5, -0.16, 0.02, 'secondary', 0.1)
    for x in (-0.66, 0.66):
        block(p, x - 0.07, x + 0.07, 0.24, 2.5, -0.16, 0.04, 'skin', 0.04)
    patch(p, [V(-1.8, 0.25, -2.8), V(1.8, 0.25, -2.8), V(1.8, 0.25, -0.12), V(-1.8, 0.25, -0.12)], 'skin', ao=-0.06)
    # A bunk, a map table, a field telephone and a lamp.
    block(p, -1.8, -1.02, 0.24, 0.62, -2.78, -0.9, 'secondary')
    block(p, -1.76, -1.06, 0.62, 0.76, -2.74, -0.94, 'primary', 0.1)
    block(p, -1.8, -1.02, 1.42, 1.52, -2.78, -0.9, 'secondary')
    block(p, 0.98, 1.78, 0.24, 0.80, -2.6, -1.3, 'secondary')
    block(p, 1.02, 1.74, 0.80, 0.84, -2.56, -1.34, 'accent', 0.12)
    block(p, 1.2, 1.5, 0.84, 1.02, -2.2, -1.9, 'primary')
    block(p, -0.9, 0.9, 1.0, 1.8, -2.8, -2.76, 'skin', 0.1)
    block(p, 0.46, 0.74, 1.9, 2.08, -1.6, -1.32, 'accent', 0.25)
    for z in (0.9, 2.78):
        block(p, 1.07, 1.19, 0.24, 1.78, z - 0.06, z + 0.06, 'secondary')
        block(p, -1.19, -1.07, 0.24, 1.78, z - 0.06, z + 0.06, 'secondary')
    for x in (-1.5, 1.5):
        lip_bags(p, x, 0.0, 3.0)
    # Frames hold up the roof. A shelf, rifles and a marked map fill the back wall.
    for x in (-1.72, 1.72):
        for z in (-2.1, -0.9):
            block(p, x - 0.08, x + 0.08, 0.24, 2.5, z - 0.08, z + 0.08, 'skin', 0.04)
    for z in (-2.1, -0.9):
        block(p, -1.8, 1.8, 2.34, 2.5, z - 0.09, z + 0.09, 'skin', 0.06)
    block(p, -0.9, 0.9, 1.92, 1.98, -2.8, -2.52, 'secondary', 0.06)
    for i, x in enumerate((-0.75, -0.45, -0.1, 0.3, 0.62)):
        block(p, x - 0.1, x + 0.1, 1.98, 2.16 + 0.04 * (i % 2), -2.74, -2.56, ('accent', 'metal', 'primary')[i % 3], 0.1)
    for x in (-1.34, -1.16):
        rod(p, (x, 0.26, -2.62), (x + 0.06, 1.32, -2.76), 0.032, 'secondary', n=3, caps=False)
    for x, y, w in ((-0.5, 1.5, 0.3), (0.35, 1.25, 0.22)):
        block(p, x - w / 2, x + w / 2, y - 0.05, y + 0.05, -2.76, -2.74, 'accent', 0.1)
    for i, (x, z, h) in enumerate(((-0.5, -2.45, 0.42), (0.1, -2.35, 0.3), (-0.4, -1.95, 0.28))):
        block(p, x - 0.24, x + 0.24, 0.25, 0.25 + h, z - 0.18, z + 0.18, 'primary', jitter(i, 0.08))
    duckboards(p, 0.1, 3)


def dugout_roof(p):
    # Fit at Y = 2.5 over the room. The logs span X.
    for i in range(8):
        z = -1.32 + i * 0.377
        rod(p, (-2.4, 0.14, z), (2.4, 0.14, z), 0.15, 'secondary', n=6, ao=jitter(i, 0.05))
    p.box((0, 0.42, 0), (4.6, 0.30, 3.0), 'hair', taper=(0.86, 0.80), ao=0.04)
    for i in range(7):
        bag(p, -1.95 + i * 0.65, 0.26, 1.5, ao=jitter(i + 3, 0.05))
    for i in range(4):
        bag(p, -2.25, 0.26, -1.1 + i * 0.66, yaw=pi / 2, ao=jitter(i + 9, 0.05))
        bag(p, 2.25, 0.26, -1.1 + i * 0.66, yaw=pi / 2, ao=jitter(i + 13, 0.05))
    rod(p, (0.9, 0.5, -0.6), (0.9, 1.1, -0.6), 0.07, 'metal', n=6)


def trench_mg_post(p):
    # The lane joins a passage at +Z and ends at a gun pit that faces -Z.
    block(p, -3, 3, 0, 0.24, -3, 3, 'secondary')
    for a, b in ((-3, -1.2), (1.2, 3)):
        block(p, a, b, 0.24, 1.68, 0.4, 3, 'secondary')
        lip, back = (b, a) if a < 0 else (a, b)
        spoil_crest(p, 0.4, 3, lip, back, 1.68, int(lip * 10) + 21)
    for a, b in ((-3, -2.3), (2.3, 3)):
        block(p, a, b, 0.24, 1.68, -3, 0.4, 'secondary')
        lip, back = (b, a) if a < 0 else (a, b)
        spoil_crest(p, -3, 0.4, lip, back, 1.68, int(lip * 10) + 33)
    block(p, -2.3, 2.3, 0.24, 1.12, -3, -2.35, 'secondary')
    block(p, -2.3, 2.3, 1.12, 1.2, -3, -2.35, 'primary', 0.08)
    for i in range(8):
        t = -1.1 + i * (2.2 / 7)
        x, z = 2.05 * sin(t), -0.55 - 2.05 * cos(t)
        bag(p, x, 1.2 if abs(z) > 2.3 else 0.24, z, yaw=-t, ao=jitter(i, 0.06))
    for i in range(5):
        t = -0.72 + i * 0.36
        bag(p, 2.0 * sin(t), 1.38, -0.55 - 2.0 * cos(t), length=0.54, yaw=-t, ao=0.05)
    for x in (-1.5, 1.5):
        lip_bags(p, x, 0.5, 3.0)
    # Heavy tripod MG emplacement: splayed tripod, gun shield, receiver, cooling shroud, spade grips & brass ammo belt.
    for a in (0, 2.1, 4.2):
        rod(p, (0, 1.08, -1.9), (0.46 * sin(a), 0.24, -1.6 - 0.46 * cos(a)), 0.036, 'metal', n=4)
    p.box((0, 1.08, -1.92), (0.14, 0.10, 0.16), 'metal', ao=-0.04)
    p.box((0, 1.22, -1.98), (0.18, 0.20, 0.86), 'metal', bevel=0.02, ao=0.06)
    p.box((0, 1.33, -1.96), (0.14, 0.05, 0.52), 'secondary', ao=0.08)
    # Perforated barrel jacket + extended barrel + conical flash hider
    p.prism(V(0, 1.24, -2.38), V(0, 1.24, -2.96), 0.068, 0.062, 6, 'metal', ao=0.04)
    rod(p, (0, 1.24, -2.94), (0, 1.24, -3.22), 0.032, 'metal', n=5)
    p.prism(V(0, 1.24, -3.16), V(0, 1.24, -3.28), 0.034, 0.055, 6, 'metal', ao=0.08)
    # Sloped armoured gun shield flanking the barrel
    for side in (-1, 1):
        p.box((side * 0.22, 1.28, -2.34), (0.28, 0.36, 0.035), 'primary',
              right=V(1, 0, side * 0.18).normalized(), up=V(0, 0.96, 0.24).normalized(), ao=0.04)
    # Dual rear spade grips
    for side in (-1, 1):
        rod(p, (side * 0.075, 1.15, -1.52), (side * 0.075, 1.31, -1.52), 0.022, 'secondary', n=4)
    # Draped brass-striped ammo belt from feed tray down to side ammo crate
    for k in range(5):
        t = k / 4.0
        p.box((0.12 + t * 0.26, 1.22 - t * 0.62, -1.92 + t * 0.22), (0.11, 0.04, 0.08),
              'accent' if k % 2 == 0 else 'metal', ao=0.1)
    p.box((0.40, 0.42, -1.62), (0.36, 0.30, 0.24), 'primary', bevel=0.015, ao=0.05)
    p.box((0.40, 0.59, -1.62), (0.34, 0.05, 0.22), 'secondary', ao=0.08)
    p.box((-0.42, 0.38, -1.68), (0.34, 0.26, 0.24), 'primary', bevel=0.015, ao=-0.04)
    p.box((-0.44, 0.64, -1.68), (0.30, 0.22, 0.20), 'secondary', bevel=0.015, ao=0.04)
    duckboards(p, -1.3, 3)


# ---- Craters, scorch and rubble -------------------------------------------

def brick_chunks(p, seed, spots, regions=('secondary', 'secondary', 'skin'), ao=0.0):
    """Broken brickwork and render. Each spot is (x, y, z, size). The chunk sits on y."""
    for i, (x, y, z, s) in enumerate(spots):
        k = seed + i
        yaw = k * 2.39
        tilt = V(jitter(k * 3, 0.4), 1, jitter(k * 5, 0.4)).normalized()
        p.box((x, y + s * 0.18, z), (s, s * 0.42, s * 0.58), regions[k % len(regions)],
              right=V(cos(yaw), 0, sin(yaw)), up=tilt, ao=ao + jitter(k, 0.07))


def mound_height(profile, r):
    """The height of a lathe profile [(radius, y) ...] at radius r."""
    for (r0, y0), (r1, y1) in zip(profile, profile[1:]):
        if r1 <= r <= r0:
            return y0 + (y1 - y0) * (r0 - r) / (r0 - r1)
    return profile[-1][1] if r < profile[-1][0] else 0.0


def spread(seed, count, rx, rz, profile, size=0.3):
    """Chunk spots over an elliptical mound."""
    spots = []
    for i in range(count):
        a = (seed + i) * 2.4
        t = ((i * 7 + seed) % 11) / 11.0
        r = 0.15 + 0.85 * t ** 0.7
        y = mound_height(profile, r * profile[0][0])
        spots.append((r * rx * cos(a), max(0.0, y - 0.06), r * rz * sin(a), size * (0.8 + 0.5 * ((i * 5) % 7) / 7)))
    return spots

def crater_rings(radii, heights, irregular=0.0, n=8):
    rings = []
    for j, (r, h) in enumerate(zip(radii, heights)):
        ring = []
        for k in range(n):
            a = k * 2 * pi / n
            s = 1 + jitter(j * 11 + k, irregular) if 0 < j < len(radii) - 1 else 1
            ring.append(V(r * s * cos(a), h, r * s * sin(a)))
        rings.append(ring)
    return rings


def bowl(p, rings, roles, shades=None):
    n = len(rings[0])
    for j, role in enumerate(roles):
        for k in range(n):
            a, b = rings[j], rings[j + 1]
            ao = shades[j] if shades else 0
            patch(p, [a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]], role, ao=ao + jitter(j * 5 + k, 0.03))
    patch(p, rings[-1], 'metal', ao=-0.1)


def crater_field(p):
    rings = crater_rings((2.75, 2.15, 1.55, 0.95, 0.45), (0.24, 0.50, 0.30, 0.12, 0.04), 0.08)
    bowl(p, rings, ('hair', 'skin', 'secondary', 'metal'), (0, 0.06, -0.04, -0.08))
    square = [V(3 * (1 if cos(a) > 0.1 else -1 if cos(a) < -0.1 else 0), 0.24,
                3 * (1 if sin(a) > 0.1 else -1 if sin(a) < -0.1 else 0)) for a in [k * pi / 4 for k in range(8)]]
    for k in range(8):
        patch(p, [rings[0][k], square[k], square[(k + 1) % 8], rings[0][(k + 1) % 8]], 'hair')
    for side in range(4):
        a = side * pi / 2
        d = V(cos(a), 0, sin(a))
        t = V(-d.z, 0, d.x)
        c = d * 3 + Y * 0.24
        patch(p, [c - t * 3, c + t * 3, c + t * 3 - Y * 0.24, c - t * 3 - Y * 0.24], 'secondary', d)
    patch(p, [V(-3, 0, -3), V(3, 0, -3), V(3, 0, 3), V(-3, 0, 3)], 'secondary', -Y)
    for i, (x, z, s) in enumerate(((2.3, 0.6, 0.34), (-1.9, 1.7, 0.26), (0.4, -2.4, 0.3), (-2.5, -1.0, 0.22))):
        p.box((x, 0.30 + s * 0.3, z), (s, s * 0.7, s * 0.8), 'skin', right=V(cos(i), 0, sin(i)), taper=0.7, ao=0.05)
    rod(p, (-0.9, 0.04, 0.5), (-0.2, 0.42, 1.4), 0.07, 'secondary', n=5)


def crater_small(p):
    rings = crater_rings((1.55, 1.15, 0.78, 0.34), (0.0, 0.22, 0.10, 0.02), 0.1, n=9)
    bowl(p, rings, ('skin', 'secondary', 'metal'), (0.04, -0.04, -0.1))
    for i, (x, z) in enumerate(((1.6, 0.4), (-1.3, 1.1), (0.2, -1.7))):
        p.box((x, 0.08, z), (0.26, 0.16, 0.22), 'skin', right=V(cos(i * 2), 0, sin(i * 2)), taper=0.7)


def scorch_mark(p):
    outline = []
    for k in range(11):
        a = k * 2 * pi / 11
        r = 1.5 * (1 + jitter(k * 3, 0.32))
        outline.append(V(r * cos(a), 0.02, r * 0.8 * sin(a)))
    centre = V(0, 0.025, 0)
    for k in range(11):
        a, b = outline[k], outline[(k + 1) % 11]
        patch(p, [centre, a, b], 'eye', ao=0.05 + jitter(k, 0.05))
        patch(p, [a, b, V(b.x * 1.04, 0, b.z * 1.04), V(a.x * 1.04, 0, a.z * 1.04)], 'metal',
              V(a.x + b.x, 0.5, a.z + b.z))
    for i, (x, z, w) in enumerate(((0.5, 0.3, 0.42), (-0.7, -0.2, 0.3), (0.1, -0.7, 0.24), (-0.2, 0.75, 0.2))):
        p.box((x, 0.06, z), (w, 0.08, w * 0.3), 'secondary' if i % 2 else 'metal',
              right=V(cos(i * 1.7), 0, sin(i * 1.7)), ao=0.05)


def rubble_heap(p):
    """A heap of broken brickwork, render slabs and charred joists."""
    profile = [(1.55, 0.0), (1.2, 0.3), (0.72, 0.52), (0.26, 0.66)]
    rings = []
    for j, (r, h) in enumerate(profile):
        rings.append([V(r * (1 + jitter(j * 7 + k, 0.2)) * cos(k * pi / 3.5), h + jitter(j * 5 + k, 0.05 * j),
                        r * 0.72 * (1 + jitter(j * 3 + k, 0.2)) * sin(k * pi / 3.5)) for k in range(7)])
    p.loft(rings, 'primary', cap_end=True, band_regions=['secondary', 'primary', 'metal'], ao=-0.04)
    brick_chunks(p, 3, spread(3, 14, 1.4, 1.0, profile, 0.32))
    for i, (x, z, w, yaw, roll) in enumerate(((0.5, -0.3, 0.9, 0.4, 0.3), (-0.7, 0.4, 0.7, 2.1, -0.25))):
        p.box((x, 0.5 - 0.1 * i, z), (w, 0.06, w * 0.6), 'skin', right=V(cos(yaw), roll, sin(yaw)).normalized(),
              ao=0.06)
    rod(p, (-1.7, 0.05, 0.5), (0.6, 1.05, -0.25), 0.09, 'eye', n=4)
    rod(p, (1.6, 0.05, -0.6), (0.2, 0.7, 0.3), 0.07, 'eye', n=4)
    rod(p, (0.9, 0.05, 0.75), (-0.2, 0.62, -0.5), 0.06, 'secondary', n=4)


# ---- Wire and beach obstacles -----------------------------------------------

def wire_entanglement(p):
    for i, x in enumerate((-2.4, -1.2, 0, 1.2, 2.4)):
        rod(p, (x, 0, 0), (x, 1.22, 0), 0.035, 'metal', ao=0.04)
        for z in (-1.05, 1.05):
            rod(p, (x, 0, z), (x, 0.30, z), 0.03, 'secondary', n=3)
            rod(p, (x, 1.18, 0), (x, 0.28, z), 0.012, 'metal', n=3, caps=False)
    for y, z in ((1.18, 0), (0.74, -0.5), (0.74, 0.5), (0.36, -0.86), (0.36, 0.86)):
        rod(p, (-2.4, y, z), (2.4, y, z), 0.012, 'metal', n=3, caps=False)
    for i in range(8):
        x = -2.4 + i * 0.6
        for z in (-0.25, 0.25):
            rod(p, (x, 0.12, z), (x + 0.6, 0.86, -z), 0.011, 'metal', n=3, caps=False)
    for i in range(6):
        p.box((-2.1 + i * 0.84, 0.97, 0.03), (0.07, 0.07, 0.07), 'accent', ao=0.1)


def beach_stakes(p):
    for i, (x, z, h, lean) in enumerate(((-2.1, -0.4, 1.72, 0.2), (0.1, 0.5, 1.95, -0.1), (2.2, -0.2, 1.6, 0.15))):
        top = V(x + lean, h, z + 1.05)
        rod(p, (x, 0, z - 1.0), top, 0.11, 'secondary', n=5, ao=jitter(i, 0.06))
        rod(p, (x - 0.06, 0, z + 1.0), V(x + lean * 0.7, h * 0.78, z + 0.72), 0.08, 'secondary', n=5)
        rod(p, (x - 0.32, 0.55, z + 0.15), (x + 0.32, 0.55, z + 0.15), 0.05, 'secondary', n=4)
        p.prism(top + V(0, 0.03, 0), top + V(0, 0.15, 0), 0.17, 0.15, 6, 'metal', up=X, ao=0.04)
        p.box(top + V(0, 0.17, 0), (0.08, 0.05, 0.08), 'accent', ao=0.1)


def beach_gate(p):
    # A welded steel gate on rollers. The face looks to +Z.
    for x in (-1.45, -0.48, 0.48, 1.45):
        rod(p, (x, 0.2, 0.9), (x, 2.55, 0.9), 0.06, 'metal')
    for y in (0.3, 1.38, 2.5):
        rod(p, (-1.5, y, 0.9), (1.5, y, 0.9), 0.055, 'metal')
    for a, b in (((-1.45, 0.3), (-0.48, 1.38)), ((0.48, 0.3), (-0.48, 1.38)), ((0.48, 1.38), (1.45, 2.5)),
                 ((-1.45, 2.5), (-0.48, 1.38))):
        rod(p, (a[0], a[1], 0.92), (b[0], b[1], 0.92), 0.04, 'secondary')
    for x in (-1.45, 1.45):
        rod(p, (x, 2.5, 0.9), (x, 0.22, -1.15), 0.055, 'metal')
        rod(p, (x, 0.22, 0.9), (x, 0.22, -1.15), 0.05, 'metal')
        rod(p, (x, 1.38, 0.9), (x * 0.3, 0.22, -1.0), 0.04, 'secondary')
        for z in (0.9, -1.15):
            with p.placed(Matrix.Translation(V(x, 0.2, z)) @ Matrix.Rotation(pi / 2, 4, 'Z')):
                p.lathe([(0.2, -0.08), (0.2, 0.08)], 6, 'eye', cap_start=True, cap_end=True)
    p.prism(V(0, 2.58, 0.92), V(0, 2.72, 0.92), 0.15, 0.13, 6, 'metal', up=X)


# ---- Pillboxes ---------------------------------------------------------------

HEX_R = 2.3
HEX_T = 0.36


def hex_panel(p, theta, pieces, region='skin'):
    """Build one wall of the hexagon. `pieces` holds (u0, u1, y0, y1) along the wall."""
    a_mid = HEX_R * cos(pi / 6) - HEX_T / 2
    n = V(sin(theta), 0, cos(theta))
    t = V(cos(theta), 0, -sin(theta))
    for u0, u1, y0, y1 in pieces:
        c = n * a_mid + t * ((u0 + u1) / 2) + Y * ((y0 + y1) / 2)
        p.box(c, (u1 - u0, y1 - y0, HEX_T), region, right=t, ao=0.03 * cos(theta))


def pillbox_hex(p):
    p.lathe([(HEX_R + 0.12, 0), (HEX_R + 0.12, 0.12)], 6, 'secondary', phase=0, cap_start=True, cap_end=True)
    half, top = HEX_R / 2, 2.3
    slit = [(-half, half, 0.12, 1.10), (-half, -0.45, 1.10, 1.40), (0.45, half, 1.10, 1.40), (-half, half, 1.40, top)]
    for theta in (0, pi / 3, -pi / 3):
        hex_panel(p, theta, slit)
    for theta in (2 * pi / 3, -2 * pi / 3):
        hex_panel(p, theta, [(-half, half, 0.12, top)])
    hex_panel(p, pi, [(-half, -0.5, 0.12, top), (0.5, half, 0.12, top), (-0.5, 0.5, 2.1, top)])
    # The embrasures show a dark reveal inside each slit.
    for theta in (0, pi / 3, -pi / 3):
        n = V(sin(theta), 0, cos(theta))
        t = V(cos(theta), 0, -sin(theta))
        # The reveal top sits 1.5 cm under the sill, so the two never share a plane.
        p.box(n * (HEX_R * cos(pi / 6) - HEX_T - 0.01) + Y * 1.045, (1.0, 0.08, 0.3), 'secondary', right=t)
    # The machine gun sits on a low tripod behind the main slit.
    for a in (0, 2.2, 4.1):
        rod(p, (0, 0.98, 1.2), (0.42 * sin(a), 0.12, 1.2 - 0.42 * cos(a)), 0.025, 'metal', n=3)
    p.box((0, 1.06, 1.1), (0.18, 0.2, 0.52), 'metal', bevel=0.02, ao=0.05)
    p.prism(V(0, 1.08, 1.36), V(0, 1.08, 1.98), 0.075, 0.075, 6, 'primary')
    p.prism(V(0, 1.08, 1.98), V(0, 1.08, 2.14), 0.03, 0.045, 6, 'metal')
    p.box((0, 1.0, 0.82), (0.24, 0.07, 0.07), 'metal')
    p.box((-0.24, 1.02, 1.1), (0.2, 0.16, 0.26), 'primary', ao=0.04)
    p.box((-0.12, 1.08, 1.12), (0.1, 0.03, 0.18), 'accent', ao=0.1)
    for i, (x, z) in enumerate(((0.2, 0.9), (0.32, 1.05), (0.12, 1.3))):
        p.box((x, 0.14, z), (0.05, 0.04, 0.12), 'accent', right=V(cos(i * 2), 0, sin(i * 2)), ao=0.12)
    # A lamp hangs from the roof. A range card and a shelf of boxes line the rear walls.
    rod(p, (-1.15, 2.3, 0.35), (-1.15, 2.02, 0.35), 0.015, 'metal', n=3)
    p.box((-1.15, 1.94, 0.35), (0.16, 0.16, 0.16), 'accent', ao=0.25)
    for theta, items in ((2 * pi / 3, 'card'), (-2 * pi / 3, 'shelf')):
        n = V(sin(theta), 0, cos(theta))
        t = V(cos(theta), 0, -sin(theta))
        face = n * (HEX_R * cos(pi / 6) - HEX_T - 0.01)
        if items == 'card':
            p.box(face + Y * 1.45, (0.9, 0.6, 0.03), 'hair', right=t, ao=0.06)
            p.box(face + Y * 1.5 - n * 0.02 + t * 0.2, (0.24, 0.16, 0.02), 'accent', right=t, ao=0.1)
        else:
            p.box(face + Y * 1.5 - n * 0.14, (1.1, 0.05, 0.28), 'secondary', right=t)
            for k in (-0.35, 0.0, 0.35):
                p.box(face + Y * 1.64 - n * 0.14 + t * k, (0.26, 0.24, 0.22), 'primary', right=t, ao=jitter(int(k * 9), 0.08))
    p.box((-0.9, 0.3, 0.6), (0.4, 0.3, 0.3), 'primary', right=V(0.87, 0, -0.5))
    p.box((0.95, 0.3, 0.55), (0.4, 0.3, 0.3), 'primary', right=V(0.87, 0, 0.5), ao=0.06)
    p.box((1.195, 0.34, -0.69), (1.2, 0.44, 0.36), 'secondary', right=V(-0.5, 0, -0.866))
    pillbox_wear(p)


def pillbox_wear(p):
    """Architectural concrete detailing: grounded base plinth band, concrete drip hoods over the three embrasures
    and three corner pilasters. No coplanar surface patches."""
    apothem = HEX_R * cos(pi / 6)
    p.lathe([(HEX_R + 0.05, 0.12), (HEX_R + 0.05, 0.32)], 6, 'secondary', phase=0, cap_start=False, cap_end=True,
            ao=-0.06)
    for k in range(6):
        theta = k * pi / 3
        n = V(sin(theta), 0, cos(theta))
        t = V(cos(theta), 0, -sin(theta))
        # Concrete brow hood over each of the three firing slits (faces 0, 1, 5).
        if k in (0, 1, 5):
            p.box(n * (apothem + 0.06) + Y * 1.47, (1.16, 0.14, 0.14), 'secondary', right=t, ao=0.04)
        # Corner concrete pilaster at every alternate vertex.
        if k % 2 == 0:
            ca = theta + pi / 6
            cn = V(sin(ca), 0, cos(ca))
            ct = V(cos(ca), 0, -sin(ca))
            p.box(cn * (HEX_R + 0.01) + Y * 1.25, (0.14, 2.06, 0.14), 'secondary', right=ct, ao=-0.02)


def pillbox_roof(p):
    r = HEX_R + 0.24
    p.lathe([(r, 0), (r, 0.26), (r - 0.18, 0.36)], 6, 'skin', phase=0, cap_start=True, cap_end=True, ao=0.05)
    p.lathe([(r - 0.42, 0.36), (r - 0.7, 0.58)], 6, 'hair', phase=pi / 6, cap_end=True, ao=0.05)
    rod(p, (0.7, 0.5, -0.6), (0.7, 0.95, -0.6), 0.08, 'metal', n=6)
    p.box((0.7, 0.98, -0.6), (0.24, 0.1, 0.24), 'metal')


def pillbox_cliff(p):
    # The casemate front faces +Z. Set it 1.5 m into a chalk bluff cell.
    block(p, -1.9, 1.9, 0, 1.0, -1.1, 1.1, 'skin', -0.04)
    block(p, -1.9, 1.9, 1.42, 3.0, -1.1, 1.1, 'skin', 0.02)
    for a, b in ((-1.9, -0.75), (0.75, 1.9)):
        block(p, a, b, 1.0, 1.42, -1.1, 1.1, 'skin')
    block(p, -0.75, 0.75, 1.0, 1.42, -1.1, 0.5, 'eye')
    block(p, -2.05, 2.05, 2.86, 3.08, -1.25, 1.3, 'skin', 0.08)
    block(p, -1.9, 1.9, 3.08, 3.2, -1.1, 0.7, 'hair', 0.04)
    for side in (-1, 1):
        d = V(side * 0.82, 0, 0.57)
        p.box(V(side * 2.25, 1.2, 1.0), (1.0, 2.4, 0.42), 'skin', right=d, taper=(1.0, 0.8), ao=-0.03)
    rod(p, (0, 1.2, 0.4), (0, 1.2, 1.75), 0.07, 'metal', n=6)
    p.box((0, 1.2, 0.5), (0.5, 0.34, 0.3), 'metal')
    for x in (-1.4, 0.95, 1.55):
        block(p, x, x + 0.16, 1.5, 2.85, 1.1, 1.12, 'secondary', 0.04)


# ---- Landing craft -------------------------------------------------------------

def landing_craft(p):
    """A hero Higgins-style LCVP landing craft: exterior rubbing strakes, interior vertical steel hull ribs,
    timber duckboards, heavily ribbed bow ramp with twin ramp hoist chains/cables through bow gantry sheaves
    to stern winch drums, armored coxswain wheelhouse with steering wheel, twin ring-mounted AA gun tubs,
    louvered stern engine house, twin exhausts, tow bollards, life ring and deck stowage."""
    # Hull floor fits between side walls, preserving exact bounds [-1.68, 1.68] x [-5.2, 6.2].
    block(p, -1.45, 1.45, 0.04, 0.35, -5.2, 4.0, 'metal', -0.06)
    p.box((0, 0.02, -0.6), (2.8, 0.04, 8.8), 'metal')
    for side in (-1, 1):
        # Armored steel side bulwarks, gunwale capping rail, twin exterior rubbing strakes & mooring bollards.
        block(p, *sorted((side * 1.45, side * 1.60)), 0.04, 1.90, -5.2, 4.0, 'primary')
        block(p, *sorted((side * 1.40, side * 1.66)), 1.90, 1.99, -5.2, 4.0, 'metal', 0.08)
        block(p, *sorted((side * 1.60, side * 1.68)), 0.52, 0.68, -5.0, 3.8, 'secondary', 0.02)
        block(p, *sorted((side * 1.60, side * 1.67)), 1.46, 1.56, -5.0, 3.8, 'secondary', 0.04)
        # Exterior hull side armor seams & interior vertical structural framing ribs (8 per side).
        for k in range(8):
            rz = -3.1 + k * 0.96
            block(p, *sorted((side * 1.36, side * 1.45)), 0.47, 1.88, rz - 0.045, rz + 0.045, 'metal', -0.04)
            if k % 2 == 0:
                block(p, *sorted((side * 1.60, side * 1.63)), 0.70, 1.88, rz - 0.03, rz + 0.03, 'primary', 0.04)
        # Bow cheek post & ramp hoist gantry pulley sheave housing.
        p.box(V(side * 1.52, 0.97, 4.12), (0.26, 1.86, 0.24), 'primary', taper=(1.0, 0.6))
        p.box(V(side * 1.50, 2.08, 3.92), (0.20, 0.24, 0.30), 'metal', ao=0.06)
        p.prism(V(side * 1.42, 2.10, 3.92), V(side * 1.58, 2.10, 3.92), 0.11, 0.11, 8, 'secondary', up=Y, ao=0.08)
        # Mooring cleats/bollards along gunwale.
        for bz in (-4.4, 2.9):
            p.prism(V(side * 1.52, 1.99, bz), V(side * 1.52, 2.16, bz), 0.06, 0.055, 6, 'metal', up=X)
            p.box((side * 1.52, 2.12, bz), (0.08, 0.05, 0.24), 'metal', ao=0.06)
    # Armored stern house, raised engine casing with louvers, twin exhaust stacks & coxswain armored wheelhouse.
    block(p, -1.45, 1.45, 0.35, 2.15, -5.19, -3.5, 'primary', 0.04)
    block(p, -0.78, 0.78, 0.47, 1.38, -3.50, -2.05, 'primary', 0.02)
    for lv in range(4):
        block(p, -0.62, 0.62, 1.38, 1.42, -3.28 + lv * 0.28, -3.14 + lv * 0.28, 'metal', -0.06)
    # Coxswain armored bridge conning shield (starboard stern) with vision slit & spoked helm wheel.
    block(p, 0.28, 1.36, 2.15, 2.86, -4.42, -3.56, 'primary', 0.06)
    block(p, 0.42, 1.22, 2.58, 2.70, -3.56, -3.50, 'eye', -0.08)
    block(p, 0.22, 1.40, 2.84, 2.92, -4.46, -3.48, 'metal', 0.08)
    rod(p, (0.82, 2.15, -3.96), (0.82, 2.46, -3.96), 0.04, 'metal', n=5)
    p.prism(V(0.82, 2.48, -3.94), V(0.82, 2.48, -4.02), 0.22, 0.22, 8, 'secondary', up=Y, ao=0.06)
    # Stern twin exhaust pipes with rain caps + stern ramp winch drum assembly.
    for x in (-1.08, 1.08):
        rod(p, (x, 2.15, -4.92), (x, 2.94, -4.92), 0.08, 'metal', n=8)
        p.box((x, 2.98, -4.92), (0.20, 0.04, 0.20), 'metal', ao=0.08)
    p.prism(V(-0.92, 2.34, -4.65), V(0.18, 2.34, -4.65), 0.16, 0.16, 8, 'metal', up=Y, ao=-0.02)
    # Port & starboard armored AA gun tubs with ring mounts & .30 cal machine guns.
    for sx, gz in ((-0.92, -3.96), (1.12, -2.55)):
        p.prism(V(sx, 2.00, gz), V(sx, 2.52, gz), 0.36, 0.36, 8, 'metal', up=X, ao=0.04)
        rod(p, (sx, 2.30, gz), (sx, 2.74, gz), 0.032, 'metal', n=5)
        p.box((sx, 2.76, gz + 0.14), (0.12, 0.14, 0.56), 'metal', ao=0.06)
        rod(p, (sx, 2.78, gz + 0.42), (sx, 2.80, gz + 1.02), 0.024, 'metal', n=5)
        p.box((sx, 2.76, gz + 0.36), (0.44, 0.32, 0.04), 'primary', ao=0.05)
    # Life ring hung on stern bulkhead.
    with p.placed(Matrix.Translation(V(-1.05, 1.48, -5.22)) @ Matrix.Rotation(pi / 2, 4, 'X')):
        p.lathe([(0.24, -0.05), (0.30, 0.0), (0.24, 0.05)], 8, 'accent', cap_start=False, cap_end=False, ao=0.10)
    # Well deck timber floor + longitudinal non-skid duckboard slats.
    block(p, -1.45, 1.45, 0.35, 0.47, -3.5, 4.0, 'skin', -0.04)
    for k in range(5):
        dx = -1.04 + k * 0.52
        block(p, dx - 0.16, dx + 0.16, 0.47, 0.50, -1.95, 3.85, 'secondary', jitter(k, 0.04))
    # Ribbed armored bow ramp lowered to the sand with non-skid tread cleats, side flange rails & twin hoist chains!
    hinge, tip = V(0, 0.47, 4.0), V(0, 0.12, 6.2)
    run = (tip - hinge).normalized()
    up = V(0, run.z, -run.y)
    ramp_len = (tip - hinge).length
    middle = (hinge + tip) / 2 - up * 0.06
    p.box(middle, (2.92, 0.12, ramp_len), 'primary', up=up, right=X, ao=0.04)
    for side in (-1, 1):
        p.box(middle + X * (side * 1.42) + up * 0.06, (0.10, 0.18, ramp_len), 'metal', up=up, right=X, ao=0.06)
        # Twin taut steel hoist cables/chains from lowered ramp lugs up to bow gantry pulleys and back to stern winch!
        ramp_lug = hinge + run * (ramp_len * 0.82) + X * (side * 1.42) + up * 0.12
        sheave = V(side * 1.50, 2.12, 3.92)
        stern_pt = V(side * 1.48, 2.08, -3.52)
        rod(p, ramp_lug, sheave, 0.024, 'metal', n=4)
        rod(p, sheave, stern_pt, 0.022, 'metal', n=4)
        # Distinct chain-link bead segments along the diagonal ramp hoist span.
        for c_idx in range(7):
            t = (c_idx + 0.5) / 7.0
            cp = ramp_lug.lerp(sheave, t)
            p.box(cp, (0.065, 0.065, 0.065), 'metal', ao=0.08 if c_idx % 2 else -0.06)
    for i in range(6):
        p.box(hinge + run * (0.26 + i * 0.34) + up * 0.02, (2.68, 0.045, 0.065), 'metal', up=up, right=X, ao=0.04)
    # Cargo crates & strapped jerrycans inside the troop well deck.
    for i, (x, z) in enumerate(((-0.76, -1.60), (0.72, -1.45), (-0.72, -0.78), (0.82, -0.58))):
        p.box((x, 0.77, z), (0.72, 0.56, 0.56), 'secondary', bevel=0.02, ao=jitter(i, 0.06))
    for jx in (-0.98, -0.68):
        p.box((jx, 0.72, 0.05), (0.26, 0.42, 0.16), 'accent', bevel=0.02, ao=0.04)


# ---- Raised fields, river and bridges ------------------------------------------

def tufts(p, points, region='primary'):
    for n, (x, y, z, w) in enumerate(points):
        blades(p, x, y, z, w, n, region)


def field_high(p, grass=True):
    block(p, -3, 3, 0, 1.06, -3, 3, 'secondary', -0.04)
    block(p, -3, 3, 1.06, 1.14, -3, 3, 'hair')
    if grass:
        tufts(p, ((-1.2, 1.14, 0.9, 0.6), (1.4, 1.14, -1.3, 0.48), (0.2, 1.14, 2.1, 0.4)))


def field_rise(p, grass=True):
    section(p, -3, 3, [(-3, 0), (3, 0), (3, 1.06), (-3, 0.16)], 'secondary', -0.04)
    section(p, -3, 3, [(-3, 0.16), (3, 1.06), (3, 1.14), (-3, 0.24)], 'hair')
    if grass:
        tufts(p, ((-1.6, 0.24 + 0.9 * 2.0 / 6, -1.0, 0.5), (1.2, 0.24 + 0.9 * 4.5 / 6, 1.5, 0.42)))


def ground_quad(p, corners):
    """Fill a square with two top triangles and solid sides. `corners` gives heights at (-,-) (+,-) (+,+) (-,+)."""
    pts = [V(x, h, z) for (x, z), h in zip(((-3, -3), (3, -3), (3, 3), (-3, 3)), corners)]
    for tri in ((0, 1, 2), (0, 2, 3)):
        patch(p, [pts[i] for i in tri], 'hair')
    for i in range(4):
        a, b = pts[i], pts[(i + 1) % 4]
        out = V((a.x + b.x) / 2, 0, (a.z + b.z) / 2)
        patch(p, [a, b, V(b.x, 0, b.z), V(a.x, 0, a.z)], 'secondary', out)
    patch(p, [V(x, 0, z) for x, z in ((-3, -3), (3, -3), (3, 3), (-3, 3))], 'secondary', -Y)


def field_rise_corner(p, grass=True):
    # The high corner is at +X +Z. Both raised edges match a rise.
    ground_quad(p, (0.24, 0.24, 1.14, 0.24))
    if grass:
        tufts(p, ((1.3, 0.24 + 0.9 * 3.6 / 6, 1.8, 0.4),))


def field_rise_inner(p):
    # Only the -X -Z corner is low. The +X and +Z edges meet high fields.
    ground_quad(p, (0.24, 1.14, 1.14, 1.14))


VALLEY = [(-3, 1.14), (-2.35, 1.06), (-1.7, 0.58), (-1.25, 0.18), (-1.08, 0.10), (1.08, 0.10), (1.25, 0.18),
          (1.7, 0.58), (2.35, 1.06), (3, 1.14)]


def river_valley(p, with_rocks=True):
    rows = []
    for x, warp in ((-3, 0), (-1.2, 0.28), (1.3, -0.24), (3, 0)):
        rows.append([V(x, h, z + (warp if abs(z) < 2.5 else 0)) for z, h in VALLEY])
    roles = ('hair', 'skin', 'skin', 'secondary', 'primary', 'secondary', 'skin', 'skin', 'hair')
    for j in range(len(rows) - 1):
        a, b = rows[j], rows[j + 1]
        for i, role in enumerate(roles):
            patch(p, [a[i], a[i + 1], b[i + 1], b[i]], role, ao=(0.04 if i in (1, 7) else 0) + 0.02 * j)
    for row, sign in ((rows[0], -1), (rows[-1], 1)):
        for a, b in zip(row, row[1:]):
            patch(p, [a, b, V(b.x, 0, b.z), V(a.x, 0, a.z)], 'secondary', V(sign, 0, 0))
    for z in (-3, 3):
        patch(p, [V(-3, 1.14, z), V(3, 1.14, z), V(3, 0, z), V(-3, 0, z)], 'secondary', V(0, 0, z))
    patch(p, [V(-3, 0, -3), V(3, 0, -3), V(3, 0, 3), V(-3, 0, 3)], 'secondary', -Y)
    if with_rocks:
        for i, (x, z, s) in enumerate(((-2.0, 0.7, 0.42), (0.4, -0.75, 0.34), (2.2, 0.45, 0.3))):
            p.box((x, 0.06 + s * 0.25, z), (s, s * 0.5, s * 0.8), 'metal', right=V(cos(i), 0, sin(i)), taper=0.66)
        for x, z in ((-2.6, -1.3), (-2.3, -1.45), (1.9, 1.35), (2.25, 1.5)):
            p.prism(V(x, 0.14, z), V(x + 0.05, 0.75, z), 0.08, 0.02, 3, 'hair', up=X)


def deck_y(z):
    return 1.14 + 0.15 * (1 + cos(pi * z / 3))


def arch_y(z):
    return 0.10 + 0.88 * sqrt(max(0.0, 1 - (z / 1.75) ** 2))


def bridge_body(p, zs, ragged=None):
    rings = []
    for z in zs:
        under = 0.0 if abs(z) > 1.75 + 1e-6 else arch_y(z)
        top = deck_y(z)
        if ragged is not None and abs(z - ragged[0]) < 1e-6:
            top -= ragged[1]
        rings.append([V(-2.1, under, z), V(2.1, under, z), V(2.1, top, z), V(-2.1, top, z)])
    p.loft(rings, 'secondary', cap_start=True, cap_end=True)
    # Two dark stone courses run along each spandrel wall, 6 mm proud of the face.
    for side in (-1, 1):
        x = side * 2.106
        for a, b in zip(rings, rings[1:]):
            for y in (0.62, 1.0):
                if min(a[2].y, b[2].y) < y + 0.1 or max(arch_y(a[0].z) if abs(a[0].z) < 1.75 else 0,
                                                      arch_y(b[0].z) if abs(b[0].z) < 1.75 else 0) > y - 0.05:
                    continue
                patch(p, [V(x, y, a[0].z), V(x, y, b[0].z), V(x, y + 0.07, b[0].z), V(x, y + 0.07, a[0].z)], 'primary',
                      V(side, 0, 0), -0.1)
    for a, b in zip(rings, rings[1:]):
        patch(p, [V(-1.8, a[3].y + 0.006, a[3].z), V(1.8, a[2].y + 0.006, a[2].z),
                  V(1.8, b[2].y + 0.006, b[2].z), V(-1.8, b[3].y + 0.006, b[3].z)], 'skin',
              ao=0.04 * abs(a[3].z) / 3)


def parapet(p, side, zs, gaps=()):
    """A rubble parapet with a coping. At a gap the wall steps down and the coping follows the broken top."""
    x0, x1 = (1.8, 2.12) if side > 0 else (-2.12, -1.8)
    tops = []
    for z in zs:
        drop = max((d for gz, d in gaps if abs(z - gz) < 1e-6), default=0.0)
        tops.append(max(0.12, 0.66 - drop))
    for region, lo_of, hi_of, flare in (('secondary', lambda t: 0.0, lambda t: t, 0.0),
                                        ('skin', lambda t: t, lambda t: t + 0.12, 0.03)):
        rings = []
        for z, t in zip(zs, tops):
            base = deck_y(z)
            lo, hi = base + lo_of(t), base + hi_of(t)
            rings.append([V(x0 - flare, lo, z), V(x0 - flare, hi, z), V(x1 + flare, hi, z), V(x1 + flare, lo, z)])
        p.loft(rings, region, closed=False, cap_start=True, cap_end=True, ao=0.04 if region == 'skin' else 0)


def voussoirs(p, zs):
    for side in (-1, 1):
        x = side * 2.115
        for a, b in zip(zs, zs[1:]):
            ya, yb = arch_y(a), arch_y(b)
            na, nb = V(0, ya - 0.10, a).normalized(), V(0, yb - 0.10, b).normalized()
            patch(p, [V(x, ya, a), V(x, yb, b), V(x, yb + 0.3 * nb.y, b + 0.3 * nb.z),
                      V(x, ya + 0.3 * na.y, a + 0.3 * na.z)], 'skin', V(side, 0, 0), 0.06)


ARCH_ZS = (-1.75, -1.5, -1.1, -0.6, 0.0, 0.6, 1.1, 1.5, 1.75)


def bridge_arch(p):
    bridge_body(p, (-3, -2.4, -1.7501, *ARCH_ZS, 1.7501, 2.4, 3))
    for side in (-1, 1):
        parapet(p, side, (-3, -2.0, -1.0, 0, 1.0, 2.0, 3))
    voussoirs(p, ARCH_ZS)
    for side in (-1, 1):
        for z in (-2.05, 2.05):
            p.box((side * 2.22, 0.62, z), (0.24, 1.24, 0.5), 'secondary', taper=(1.0, 0.7), ao=-0.05)


def bridge_arch_broken(p):
    # The crown has fallen into the stream. Both spans stop short of the gap.
    bridge_body(p, (-3, -2.4, -1.7501, -1.75, -1.5, -1.1, -0.6), ragged=(-0.6, 0.34))
    bridge_body(p, (0.75, 1.1, 1.5, 1.75, 1.7501, 2.4, 3), ragged=(0.75, 0.22))
    parapet(p, -1, (-3, -2.0, -1.0, -0.62), gaps=((-0.62, 0.5),))
    parapet(p, 1, (-3, -2.0, -1.4), gaps=((-1.4, 0.4),))
    parapet(p, -1, (1.2, 2.0, 3), gaps=((1.2, 0.45),))
    parapet(p, 1, (0.78, 2.0, 3), gaps=((0.78, 0.3),))
    voussoirs(p, (-1.75, -1.5, -1.1, -0.6))
    voussoirs(p, (0.75, 1.1, 1.5, 1.75))
    for i, (x, z, w, h) in enumerate(((-0.9, -0.15, 1.3, 0.42), (0.7, 0.2, 1.0, 0.36), (0.1, 0.4, 0.7, 0.3),
                                     (1.4, -0.3, 0.6, 0.28), (-1.5, 0.35, 0.55, 0.25))):
        p.box((x, h / 2, z), (w, h, w * 0.7), 'secondary', right=V(cos(i * 1.1), 0, sin(i * 1.1)), taper=0.8,
              ao=jitter(i, 0.06))
    p.box((0.2, 0.62, 0.0), (2.6, 0.18, 1.3), 'skin', right=V(0.96, 0.27, 0), ao=-0.04)
    # Fractured voussoirs and core rubble hang from both broken faces.
    for z0, sign in ((-0.6, 1), (0.75, -1)):
        for k, (x, drop, w) in enumerate(((-1.55, 0.25, 0.7), (-0.75, 0.55, 0.8), (0.2, 0.3, 0.9), (1.25, 0.6, 0.8))):
            top = deck_y(z0) - drop
            p.box((x, top - 0.22, z0 + sign * 0.14), (w, 0.44, 0.32), 'secondary' if k % 2 else 'skin',
                  right=V(1, 0.08 * (k - 1.5), 0).normalized(), taper=(0.85, 0.7), ao=jitter(k + 4, 0.08))
    for i, (x, z, s) in enumerate(((-1.8, -0.5, 0.42), (-0.3, 0.75, 0.5), (1.7, 0.5, 0.45), (0.9, -0.75, 0.36),
                                   (-1.1, 0.95, 0.3), (1.95, -0.9, 0.32))):
        p.box((x, s * 0.3, z), (s * 1.3, s * 0.6, s), 'skin' if i % 2 else 'metal',
              right=V(cos(i * 2.3), 0, sin(i * 2.3)), taper=0.75, ao=jitter(i + 9, 0.07))


# ---- Airfield ------------------------------------------------------------------

def runway(p, threshold):
    block(p, -3, 3, 0, 0.24, -3, 3, 'hair')
    block(p, -2.4, 2.4, 0.24, 0.26, -3, 3, 'metal', -0.04)
    for i in range(8):
        z = -2.95 + i * 0.75
        patch(p, [V(-2.4, 0.262, z), V(2.4, 0.262, z), V(2.4, 0.262, z + 0.05), V(-2.4, 0.262, z + 0.05)],
              'secondary', ao=-0.06)
        for j, x in enumerate((-1.6, 0, 1.6)):
            dz = 0.32 if (i + j) % 2 else 0.18
            patch(p, [V(x - 0.5, 0.262, z + dz), V(x + 0.5, 0.262, z + dz), V(x + 0.5, 0.262, z + dz + 0.1),
                      V(x - 0.5, 0.262, z + dz + 0.1)], 'eye', ao=0.1)
    if threshold:
        for i in range(6):
            x = -2.0 + i * 0.8
            patch(p, [V(x - 0.2, 0.264, -1.2), V(x + 0.2, 0.264, -1.2), V(x + 0.2, 0.264, 1.8),
                      V(x - 0.2, 0.264, 1.8)], 'accent', ao=0.1)
    else:
        patch(p, [V(-0.12, 0.264, -1.4), V(0.12, 0.264, -1.4), V(0.12, 0.264, 1.4), V(-0.12, 0.264, 1.4)],
              'accent', ao=0.1)
    for side in (-1, 1):
        p.box((side * 2.75, 0.36, 0), (0.18, 0.24, 0.5), 'accent', taper=0.7)


def control_tower(p, part='whole'):
    """The watch office. Fit the separate roof at Y = 5.6, offset by (-.3, -.55) in X and Z from the body."""
    if part != 'roof':
        control_tower_body(p)
    if part == 'body':
        return
    block(p, -2.75, 2.75, 5.6, 5.76, -2.2, 2.2, 'metal')
    for a, b, c, d in ((-2.75, 2.75, 2.0, 2.2), (-2.75, 2.75, -2.2, -2.0), (-2.75, -2.6, -2.0, 2.0),
                       (2.6, 2.75, -2.0, 2.0)):
        block(p, a, b, 5.76, 6.1, c, d, 'skin', 0.06)
    rod(p, (-1.9, 6.1, -1.4), (-1.9, 8.2, -1.4), 0.05, 'metal')
    rod(p, (-2.5, 7.7, -1.4), (-1.3, 7.7, -1.4), 0.03, 'metal')
    block(p, -1.6, 1.6, 5.86, 6.08, 2.2, 2.24, 'accent', 0.1)


def control_tower_body(p):
    block(p, -2.6, 2.6, 0, 3.0, -2.0, 2.0, 'skin')
    block(p, -2.6, 2.6, 3.0, 5.6, -2.0, 2.0, 'skin', 0.04)
    block(p, -2.7, 2.7, 2.9, 3.1, -2.1, 2.1, 'secondary')
    # The watch room has glazing on three sides.
    block(p, -2.4, 2.4, 3.7, 5.2, 2.0, 2.06, 'eye')
    for x in (-1.2, 0, 1.2):
        block(p, x - 0.06, x + 0.06, 3.7, 5.2, 2.0, 2.1, 'secondary')
    for side in (-1, 1):
        block(p, *sorted((side * 2.6, side * 2.66)), 3.7, 5.2, -1.4, 1.4, 'eye')
        block(p, side * 0.7 - 0.5, side * 0.7 + 0.5, 1.0, 2.1, 2.0, 2.06, 'eye')
    block(p, -2.9, 2.9, 2.95, 3.12, 2.1, 3.2, 'metal', 0.04)
    block(p, -2.9, 2.9, 4.0, 4.06, 3.12, 3.2, 'secondary')
    for x in (-2.85, -1.4, 0, 1.4, 2.85):
        block(p, x - 0.04, x + 0.04, 3.12, 4.06, 3.12, 3.2, 'secondary')
    block(p, -0.5, 0.5, 0, 2.15, 2.0, 2.08, 'primary')
    block(p, -0.62, 0.62, 2.15, 2.3, 2.0, 2.14, 'secondary')
    # An outside stair climbs the east wall to the balcony.
    rise = V(0, 3.0, 4.2)
    p.box(V(3.05, 1.5, 0.75), (0.9, 0.16, rise.length), 'secondary', up=V(0, 4.2, -3.0).normalized(), right=X)
    for i in range(7):
        z = -1.35 + i * 0.6
        y = 3.0 * (z + 1.35) / 4.2
        block(p, 2.6, 3.5, y + 0.06, y + 0.16, z, z + 0.3, 'skin', 0.05)


def fuel_bowser(p):
    from props_level_common import wheel_pair

    block(p, -0.88, 0.88, 0.44, 0.72, -3.1, 2.9, 'metal')
    block(p, -1.08, 1.08, 0.72, 2.32, 1.55, 2.55, 'primary', 0.04)
    block(p, -0.96, 0.96, 1.55, 2.2, 2.55, 2.58, 'eye')
    block(p, -0.86, 0.86, 0.72, 1.55, 2.55, 3.4, 'primary')
    block(p, -1.0, 1.0, 0.5, 0.66, 3.4, 3.52, 'metal')
    block(p, -1.12, 1.12, 2.32, 2.4, 1.5, 2.6, 'primary', 0.06)
    for side in (-1, 1):
        block(p, *sorted((side * 1.08, side * 1.11)), 0.95, 2.0, 1.75, 2.35, 'eye')
        p.box((side * 0.62, 1.22, 3.44), (0.2, 0.2, 0.08), 'accent', ao=0.12)
        block(p, *sorted((side * 0.9, side * 1.12)), 0.82, 0.9, -3.0, 1.4, 'metal')
    p.tube([V(0, 1.56, -3.05), V(0, 1.56, 1.35)], [(1.06, 0.82), (1.06, 0.82)], 8, 'primary',
           squareness=0.8, cap_start=True, cap_end=True, ao=0.03)
    block(p, -0.32, 0.32, 2.36, 2.44, -2.8, 1.1, 'secondary')
    p.prism(V(0, 2.38, -0.8), V(0, 2.56, -0.8), 0.28, 0.26, 6, 'metal', up=X)
    block(p, -1.0, 1.0, 1.0, 1.08, 1.39, 1.45, 'accent', 0.1)
    with p.placed(Matrix.Translation(V(0, 1.05, -3.2)) @ Matrix.Rotation(pi / 2, 4, 'Z')):
        p.lathe([(0.3, -0.45), (0.3, 0.45)], 6, 'metal', cap_start=True, cap_end=True)
    for z in (-2.2, -1.1, 2.0):
        wheel_pair(p, z, 0.9, 0.44, 0.28, 'eye', 'metal')


def aircraft(p, wrecked=False):
    """A hero parked or crashed single-seat WW2 fighter monoplane (Spitfire/Mustang style): 10-sided fuselage,
    chin/belly radiator scoops, 6 exhaust stubs per side, 3-blade prop + tapered spinner, multi-frame canopy
    with armor headrest, wing cannons & nav lights, oleo landing gear with wheel well doors, and radio aerial."""
    tilt = Matrix.Identity(4) if wrecked else Matrix.Rotation(radians(-10), 4, 'X')
    lift = -0.78 if wrecked else 0.0
    rings = [(4.0, 0.42, 0.45, 1.9), (3.0, 0.55, 0.62, 1.9), (1.6, 0.58, 0.68, 1.92), (0.2, 0.55, 0.66, 1.92),
             (-1.6, 0.45, 0.55, 1.95), (-3.6, 0.30, 0.40, 2.0), (-5.6, 0.16, 0.24, 2.05), (-6.3, 0.06, 0.10, 2.08)]

    def ring_at(z, rx, ry, cy):
        return [V(rx * cos(a), cy + lift + ry * sin(a), z) for a in [pi / 10 + k * pi / 5 for k in range(10)]]

    with p.placed(tilt):
        front = rings if not wrecked else rings[:5]
        regions = ['primary', 'primary', 'primary', 'primary', 'skin', 'primary', 'primary'][:len(front) - 1]
        p.loft([ring_at(*r) for r in front], 'primary', band_regions=regions, cap_start=True, cap_end=True)
        # Tapered nose spinner, 3-blade propeller with yellow tips, carburettor chin scoop & belly radiator.
        nose = V(0, 1.9 + lift, 4.0)
        p.prism(nose, nose + V(0, 0, 0.62), 0.32, 0.03, 8, 'accent', ao=0.08)
        hub = nose + V(0, 0, 0.22)
        for k in range(3):
            a = k * 2 * pi / 3 + (0.5 if wrecked else 0)
            d = V(cos(a), sin(a), 0)
            bend = V(0, 0, -0.35) if wrecked and k else V(0, 0, 0)
            p.box(hub + d * 0.72 + bend * 0.5, (0.20, 1.32, 0.05), 'metal', up=(d + bend).normalized(),
                  right=V(-d.y, d.x, 0), ao=0.06)
            if not wrecked:
                p.box(hub + d * 1.34, (0.19, 0.15, 0.055), 'accent', up=d, right=V(-d.y, d.x, 0), ao=0.16)
        p.box(V(0, 1.38 + lift, 3.15), (0.32, 0.24, 0.95), 'primary', taper=(0.8, 0.8), ao=-0.04)
        p.box(V(0, 1.38 + lift, 3.64), (0.26, 0.18, 0.05), 'eye', ao=-0.12)
        # Multi-frame glazed cockpit canopy with windscreen hoops, armored headrest & dorsal radio mast.
        p.box(V(0, 2.58 + lift, 0.55), (0.64, 0.50, 1.62), 'eye', taper=(0.56, 0.72), bevel=0.04, ao=0.12)
        for cz in (-0.05, 0.55, 1.12):
            p.box(V(0, 2.60 + lift, cz), (0.68, 0.50, 0.055), 'primary', taper=(0.56, 0.72))
        p.box(V(0, 2.46 + lift, 0.12), (0.34, 0.34, 0.08), 'metal', ao=0.04)
        rod(p, (0, 2.58 + lift, -0.75), (0, 3.35 + lift, -0.92), 0.024, 'metal', n=4)
        # Under-belly radiator scoop with radiator matrix face.
        p.box(V(0, 1.24 + lift, 0.85), (0.56, 0.32, 1.25), 'primary', taper=(0.86, 0.9), ao=-0.04)
        p.box(V(0, 1.24 + lift, 1.48), (0.46, 0.22, 0.04), 'metal', ao=-0.10)
        for side in (-1, 1):
            # Six individual exhaust stacks along each engine cowling cheek.
            for k in range(6):
                p.prism(V(side * 0.52, 2.02 + lift, 3.65 - k * 0.20),
                        V(side * 0.64, 2.00 + lift, 3.57 - k * 0.20), 0.032, 0.026, 4, 'metal', up=Y)
            span = 2.6 if wrecked and side > 0 else 4.6
            p.box(V(side * (0.4 + span / 2), 1.42 + lift + 0.2 * span / 4.6, 0.55), (2.2, span, 0.28), 'primary',
                  up=V(side, 0.09, 0).normalized(), right=Z, taper=(0.52, 0.45), ao=0.03 * side)
            # Wing leading-edge cannon barrels, wingtip nav light & wing roundel patch.
            if not (wrecked and side > 0):
                for cx in (1.75, 2.35):
                    p.prism(V(side * cx, 1.50 + lift, 1.55), V(side * cx, 1.50 + lift, 2.22), 0.032, 0.024, 5, 'metal')
                p.box(V(side * 4.98, 1.62 + lift, 0.62), (0.14, 0.09, 0.14), 'accent', ao=0.20)
                p.prism(V(side * 3.10, 1.66 + lift, 0.50), V(side * 3.10, 1.69 + lift, 0.50), 0.52, 0.52, 10, 'accent',
                        up=X, cap_start=False, ao=0.08)
                p.prism(V(side * 3.10, 1.69 + lift, 0.50), V(side * 3.10, 1.71 + lift, 0.50), 0.26, 0.26, 8, 'skin',
                        up=X, cap_start=False, ao=0.10)
            if not wrecked:
                # Detailed oleo main landing gear strut, torque scissor link, outer gear door & treaded wheel.
                rod(p, (side * 1.40, 0.36, 0.0), (side * 1.32, 1.36, 0.30), 0.06, 'metal', n=6)
                rod(p, (side * 1.40, 0.72, 0.12), (side * 0.96, 1.34, 0.22), 0.032, 'metal', n=4)
                p.box(V(side * 1.54, 0.86, 0.18), (0.04, 0.84, 0.34), 'secondary', up=V(-side * 0.08, 1, 0).normalized(), ao=0.04)
                with p.placed(Matrix.Translation(V(side * 1.48, 0.36, 0.0)) @ Matrix.Rotation(pi / 2, 4, 'Z')):
                    p.lathe([(0.36, -0.11), (0.36, 0.11)], 10, 'eye', cap_start=True, cap_end=True)
                    p.lathe([(0.19, 0.11 * side), (0.16, 0.13 * side)], 6, 'metal', cap_end=True, ao=0.08)
        if not wrecked:
            for side in (-1, 1):
                p.box(V(side * 0.95, 2.08, -5.6), (1.0, 1.7, 0.1), 'primary', up=V(side, 0, 0), right=Z,
                      taper=(0.55, 0.6))
            p.box(V(0, 2.65, -5.75), (1.2, 1.15, 0.1), 'primary', up=Y, right=Z, taper=(0.55, 0.6))
            p.box(V(0, 2.95, -5.78), (0.7, 0.32, 0.12), 'skin', right=Z, ao=0.05)
            rod(p, (0, 3.33, -0.92), (0, 3.16, -5.62), 0.012, 'metal', n=3, caps=False)
            rod(p, (0, 1.7, -6.0), (0, 1.29, -6.05), 0.04, 'metal', n=5)
            with p.placed(Matrix.Translation(V(0, 1.30, -6.08)) @ Matrix.Rotation(pi / 2, 4, 'Z')):
                p.lathe([(0.16, -0.05), (0.16, 0.05)], 8, 'eye', cap_start=True, cap_end=True)
    if wrecked:
        with p.placed(Matrix.Translation(V(1.6, 0, -1.8)) @ Matrix.Rotation(0.55, 4, 'Y') @
                      Matrix.Rotation(0.12, 4, 'Z')):
            tail = [ring_at(*r) for r in rings[5:]]
            start = ring_at(-2.6, 0.38, 0.48, 1.97)
            p.loft([start, *tail], 'primary', band_regions=['skin', 'primary', 'primary'], cap_start=True,
                   cap_end=True)
            p.box(V(0, 2.65 + lift, -5.75), (1.2, 1.15, 0.1), 'primary', up=Y, right=Z, taper=(0.55, 0.6))
            p.box(V(0.95, 2.08 + lift, -5.6), (1.0, 1.7, 0.1), 'primary', up=X, right=Z, taper=(0.55, 0.6))
        p.box(V(4.9, 0.12, -1.2), (1.4, 1.9, 0.18), 'primary', up=V(0.9, 0.1, -0.4).normalized(), right=Z,
              taper=(0.55, 0.5))


# ---- Fields, trees and hedges ---------------------------------------------------

def pine(p, x, z, height, radius, phase=0.0):
    p.prism(V(x, 0, z), V(x, height * 0.42, z), 0.2 * radius, 0.12 * radius, 6, 'secondary', up=X, cap_end=False)
    tiers = ((0.30, 0.58, 1.0), (0.46, 0.74, 0.8), (0.62, 0.88, 0.6), (0.76, 1.0, 0.4))
    for i, (a, b, s) in enumerate(tiers):
        y0, y1 = height * a, height * b
        p.lathe([(radius * s * 0.3, y0), (radius * s, y0 + 0.14)], 6, 'hair', center=(x, 0, z), phase=phase + i * 0.5,
                cap_start=True, tip_end=V(x, y1, z), ao=0.03 * i - 0.04)


def pine_tree(p):
    pine(p, 0, 0, 7.4, 1.5)


def pine_cluster(p):
    pine(p, -1.1, 0.6, 6.6, 1.35)
    pine(p, 1.0, -0.4, 8.2, 1.55, 0.3)
    pine(p, 0.4, 1.7, 4.4, 1.05, 0.6)


def hedge(p, x0, x1, seed=0):
    p.box(((x0 + x1) / 2, 0.42, 0), (x1 - x0, 0.84, 1.0), 'hair', taper=(1.0, 0.8), ao=-0.06)
    count = max(2, round((x1 - x0) / 1.1))
    for i in range(count):
        x = x0 + (i + 0.5) * (x1 - x0) / count + jitter(seed + i, 0.15)
        h = 1.35 + jitter(seed + i * 3, 0.32)
        r = 0.62 + jitter(seed + i * 5, 0.1)
        p.lathe([(r * 0.8, 0.5), (r, h * 0.62), (r * 0.42, h)], 6, 'hair' if i % 3 else 'primary',
                center=(x, 0, jitter(seed + i * 7, 0.12)), scale_z=0.8, phase=i * 0.7, cap_end=True,
                ao=jitter(seed + i, 0.05))


def hedgerow(p):
    hedge(p, -3, 3)
    p.prism(V(1.1, 0, 0.1), V(1.0, 2.2, 0.0), 0.16, 0.1, 5, 'secondary', up=X)
    p.lathe([(0.7, 2.0), (1.15, 2.6), (0.85, 3.25), (0.25, 3.5)], 7, 'primary', center=(1.0, 0, 0.0), phase=0.3,
            cap_start=True, cap_end=True, ao=0.04)


def hedgerow_gap(p):
    hedge(p, -3, -1.6, 20)
    hedge(p, 1.6, 3, 40)
    for x in (-1.55, 1.55):
        block(p, x - 0.09, x + 0.09, 0, 1.3, -0.09, 0.09, 'secondary')
    # The field gate stands open.
    d = V(cos(1.2), 0, sin(1.2))
    hinge = V(1.45, 0, 0.1)
    for y in (0.3, 0.6, 0.9, 1.15):
        p.box(hinge + d * 1.4 + Y * y, (2.8, 0.08, 0.05), 'skin', right=d, ao=0.04)
    for t in (0.05, 1.4, 2.75):
        p.box(hinge + d * t + Y * 0.72, (0.08, 0.95, 0.06), 'skin', right=d)


def crop_field(p, ripe):
    block(p, -3, 3, 0, 0.24, -3, 3, 'secondary', -0.04)
    rows = 7 if ripe else 9
    for i in range(rows):
        z = -3 + (i + 0.5) * 6 / rows
        if ripe:
            h = 0.5 + jitter(i, 0.06)
            p.box((0, 0.24 + h / 2, z), (5.8, h, 0.62), 'accent', taper=(1.0, 0.5), ao=jitter(i * 3, 0.06))
        else:
            p.box((0, 0.24 + 0.06, z), (5.9, 0.12, 0.46), 'skin', taper=(1.0, 0.3), ao=jitter(i * 3, 0.05))
    if ripe:
        for x, z in ((-2.0, 2.6), (-0.6, 2.7), (0.9, 2.55)):
            p.prism(V(x, 0.24, z), V(x, 0.95, z), 0.22, 0.05, 5, 'accent', up=X, ao=0.1)
    else:
        for x in (-1.9, 0.4, 2.1):
            p.box((x, 0.38, 2.75), (0.5, 0.1, 0.3), 'hair', ao=0.05)


def haystack(p):
    for x, z, s in ((-0.9, 0.3, 1.0), (1.3, -0.4, 0.78), (0.6, 1.5, 0.52)):
        p.lathe([(1.3 * s, 0), (1.45 * s, 1.3 * s), (1.15 * s, 2.0 * s), (0.45 * s, 2.55 * s)], 8, 'accent',
                center=(x, 0, z), phase=x, cap_start=True, tip_end=V(x, 2.85 * s, z), ao=0.04 * s)
    block(p, -2.3, -1.7, 0, 0.12, 1.2, 1.6, 'secondary')
    for i in range(2):
        rod(p, (-2.25 + i * 0.5, 0, 1.4), (-1.75 + i * 0.5 - 0.3, 2.1, 0.9), 0.035, 'secondary', n=4)


def pear_tree_lean(p):
    with p.placed(Matrix.Rotation(0.16, 4, 'Z') @ Matrix.Diagonal((0.86, 0.8, 0.92, 1))):
        pear_tree(p)


def pear_tree_young(p):
    with p.placed(Matrix.Rotation(1.9, 4, 'Y') @ Matrix.Diagonal((0.6, 0.66, 0.6, 1))):
        pear_tree(p)
    rod(p, (0.25, 0, 0.1), (0.2, 1.6, 0.05), 0.035, 'skin', n=4)


# ---- Streets -------------------------------------------------------------------------

def setts(p, inside, y=0.24, depth=0.5, width=0.6):
    rows = int(6 / depth)
    for r in range(rows):
        z0 = -3 + r * depth
        offset = (width / 2) if r % 2 else 0
        x = -3 - offset
        k = 0
        while x < 3 - 1e-6:
            a, b = max(x, -3), min(x + width, 3)
            cx, cz = (a + b) / 2, z0 + depth / 2
            if inside(cx, cz):
                # Setts use the matte secondary region. The glossy metal region read as wet plastic.
                patch(p, [V(a, y, z0), V(b, y, z0), V(b, y, z0 + depth), V(a, y, z0 + depth)], 'secondary',
                      ao=jitter(r * 31 + k, 0.12))
            x += width
            k += 1


def pavement(p, x0, x1, z0, z1):
    block(p, x0, x1, 0.24, 0.36, z0, z1, 'primary', 0.04)


def kerb(p, x0, x1, z0, z1):
    block(p, x0, x1, 0.24, 0.37, z0, z1, 'accent')


def street(p, kind):
    block(p, -3, 3, 0, 0.236, -3, 3, 'accent', -0.1)
    if kind == 'lane':
        setts(p, lambda x, z: abs(x) < 1.8)
        for side in (-1, 1):
            pavement(p, *sorted((side * 1.98, side * 3)), -3, 3)
            kerb(p, *sorted((side * 1.8, side * 1.98)), -3, 3)
            p.box((side * 1.62, 0.25, 0.6), (0.3, 0.02, 0.5), 'eye', ao=0.1)
        for z in (-2.0, 0, 2.0):
            for side in (-1, 1):
                patch(p, [V(side * 1.98, 0.362, z), V(side * 3, 0.362, z), V(side * 3, 0.362, z + 0.04),
                          V(side * 1.98, 0.362, z + 0.04)], 'eye', ao=0.2)
    elif kind == 'cross':
        setts(p, lambda x, z: abs(x) < 1.8 or abs(z) < 1.8)
        for sx in (-1, 1):
            for sz in (-1, 1):
                pavement(p, *sorted((sx * 1.98, sx * 3)), *sorted((sz * 1.98, sz * 3)))
                kerb(p, *sorted((sx * 1.8, sx * 1.98)), *sorted((sz * 1.8, sz * 3)))
                kerb(p, *sorted((sx * 1.98, sx * 3)), *sorted((sz * 1.8, sz * 1.98)))
    elif kind == 'tee':
        setts(p, lambda x, z: abs(x) < 1.8 or (x > 0 and abs(z) < 1.8))
        pavement(p, -3, -1.98, -3, 3)
        kerb(p, -1.98, -1.8, -3, 3)
        for sz in (-1, 1):
            pavement(p, 1.98, 3, *sorted((sz * 1.98, sz * 3)))
            kerb(p, 1.8, 1.98, *sorted((sz * 1.8, sz * 3)))
            kerb(p, 1.98, 3, *sorted((sz * 1.8, sz * 1.98)))
    elif kind == 'end':
        # Setts give way to a dirt lane at +Z. The pavements ramp down to the verge.
        setts(p, lambda x, z: abs(x) < 1.8 and z < 1.0)
        patch(p, [V(-1.8, 0.24, 1.0), V(1.8, 0.24, 1.0), V(1.8, 0.24, 3), V(-1.8, 0.24, 3)], 'skin')
        for x in (-1.04, 0.76):
            patch(p, [V(x, 0.243, 1.6), V(x + 0.28, 0.243, 1.6), V(x + 0.28, 0.243, 3), V(x, 0.243, 3)], 'skin', ao=-0.2)
        for side in (-1, 1):
            a, b = sorted((side * 1.98, side * 3))
            pavement(p, a, b, -3, 0.6)
            kerb(p, *sorted((side * 1.8, side * 1.98)), -3, 0.6)
            section(p, a - (0.18 if side > 0 else 0), b + (0 if side > 0 else 0.18),
                    [(0.6, 0.24), (1.6, 0.24), (0.6, 0.37)], 'primary')
            patch(p, [V(a, 0.24, 1.6), V(b, 0.24, 1.6), V(b, 0.24, 3), V(a, 0.24, 3)], 'hair')
            patch(p, [V(-1.98 if side < 0 else 1.8, 0.24, 1.6), V(-1.8 if side < 0 else 1.98, 0.24, 1.6),
                      V(-1.8 if side < 0 else 1.98, 0.24, 3), V(-1.98 if side < 0 else 1.8, 0.24, 3)], 'hair')


def road_ruts(p, both):
    for x in (-0.9, 0.9):
        block(p, x - 0.14, x + 0.14, 0, 0.006, -3, 3, 'secondary')
    if both:
        for z in (-0.9, 0.9):
            block(p, -3, 3, 0, 0.004, z - 0.14, z + 0.14, 'secondary')


# ---- Rear elevations and rooms --------------------------------------------------------

def sash_window(p, x, y0, y1, w, z=0.0):
    # The bars stop 6 mm short of the pane edges, so their ends never share a plane with the pane sides.
    block(p, x - w / 2, x + w / 2, y0, y1, z - 0.05, z, 'eye')
    block(p, x - 0.04, x + 0.04, y0 + 0.006, y1 - 0.006, z - 0.07, z, 'secondary')
    block(p, x - w / 2 + 0.006, x + w / 2 - 0.006, (y0 + y1) / 2 - 0.035, (y0 + y1) / 2 + 0.035, z - 0.07, z,
          'secondary')
    block(p, x - w / 2 - 0.08, x + w / 2 + 0.08, y0 - 0.1, y0, z - 0.14, z, 'metal', 0.06)


def rear_town(p):
    # The wall plane is Z = 0. The details face -Z. Fit on the back of a 5.4 m house.
    block(p, -3, 3, 0.1, 0.62, -0.06, 0, 'secondary')
    block(p, -3, 3, 2.74, 2.88, -0.08, 0, 'secondary')
    block(p, -3, 3, 5.26, 5.4, -0.18, 0, 'metal', 0.06)
    for x in (-1.9, 0, 1.9):
        sash_window(p, x, 3.35, 4.65, 0.92)
    sash_window(p, 0.15, 1.15, 2.2, 0.9)
    block(p, 1.25, 2.25, 0.1, 2.24, -0.06, 0, 'secondary')
    block(p, 1.35, 2.15, 0.1, 2.14, -0.09, -0.04, 'primary', 0.04)
    block(p, 1.2, 2.3, 0.1, 0.22, -0.4, 0, 'metal')
    rod(p, (2.8, 0.1, -0.12), (2.8, 5.3, -0.12), 0.05, 'metal')
    # A lean-to scullery has its own small window and flue.
    block(p, -2.9, -0.5, 0.1, 2.45, -1.6, 0, 'skin', -0.04)
    block(p, -2.91, -0.49, 0.1, 0.5, -1.62, 0, 'secondary')
    p.box((-1.7, 2.62, -0.86), (2.7, 0.1, 1.95), 'metal', up=V(0, 1, -0.34).normalized(), ao=0.04)
    sash_window(p, -1.7, 1.1, 1.85, 0.8, -1.6)
    rod(p, (-0.85, 2.4, -0.4), (-0.85, 3.2, -0.4), 0.09, 'secondary', n=6)
    p.lathe([(0.3, 0.1), (0.32, 0.55), (0.3, 1.0)], 6, 'secondary', center=(2.62, 0, -0.5), cap_start=True,
            cap_end=True)


def rear_farm(p):
    block(p, -3, 3, 0.1, 0.5, -0.06, 0, 'secondary')
    block(p, -3, 3, 3.08, 3.2, -0.16, 0, 'metal', 0.06)
    for x in (-1.9, 1.9):
        sash_window(p, x, 1.4, 2.15, 0.7)
    block(p, -0.6, 0.6, 0.1, 2.1, -0.06, 0, 'secondary')
    block(p, -0.52, 0.52, 0.1, 1.1, -0.1, -0.04, 'primary')
    block(p, -0.52, 0.52, 1.14, 2.02, -0.1, -0.04, 'primary', 0.06)
    for x in (-1.1, 1.1):
        block(p, x - 0.06, x + 0.06, 2.4, 2.9, -0.04, 0, 'eye')
    # An open cart shed leans on the wall.
    for x in (1.0, 2.9):
        block(p, x - 0.08, x + 0.08, 0.1, 2.2, -1.88, -1.72, 'secondary')
    p.box((1.95, 2.42, -0.95), (2.2, 0.1, 2.1), 'metal', up=V(0, 1, -0.3).normalized(), ao=0.04)
    p.box((-2.0, 0.36, -0.55), (1.6, 0.4, 0.5), 'secondary', taper=(1.0, 0.85))
    p.box((-2.0, 0.58, -0.55), (1.5, 0.04, 0.4), 'eye', ao=0.1)
    p.lathe([(0.6, 0.1), (0.5, 0.42), (0.2, 0.62)], 6, 'secondary', center=(0.0, 0, -1.4), scale_z=0.8,
            cap_start=True, cap_end=True, ao=-0.05)


def room_furnish(p):
    # Fit on the floor of a 6 x 4 m shell. Leave the door lane at X = 0 clear.
    block(p, -2.7, -1.0, 0, 0.02, -1.6, 0.4, 'accent', 0.08)
    block(p, -2.4, -1.3, 0.72, 0.78, -1.3, -0.2, 'secondary', 0.06)
    for x in (-2.32, -1.38):
        for z in (-1.22, -0.28):
            block(p, x - 0.03, x + 0.03, 0, 0.72, z - 0.03, z + 0.03, 'secondary')
    for x, z, yaw in ((-1.05, -0.75, pi / 2), (-2.65, -0.75, -pi / 2)):
        d = V(cos(yaw), 0, -sin(yaw))
        p.box(V(x, 0.22, z), (0.42, 0.44, 0.42), 'secondary', right=d)
        p.box(V(x, 0.7, z) + V(-d.z, 0, d.x) * 0, (0.42, 0.52, 0.06), 'secondary', right=d)
    # The clock and dresser set (homefront module) stands on the back wall.
    block(p, 1.3, 2.4, 0, 0.42, -1.9, 0.0, 'secondary')
    block(p, 1.36, 2.34, 0.42, 0.56, -1.86, -0.06, 'skin', 0.08)
    block(p, 1.4, 2.3, 0.56, 0.66, -1.84, -1.5, 'skin', 0.14)
    block(p, 1.95, 2.75, 0, 0.82, 0.6, 1.25, 'metal')
    rod(p, (2.35, 0.82, 0.92), (2.35, 3.2, 0.92), 0.07, 'metal', n=6)
    # Panelling, paper and a fireplace dress the back and side walls.
    block(p, -2.8, 2.8, 0, 0.92, -1.84, -1.81, 'secondary', -0.06)
    block(p, -2.8, 2.8, 0.92, 2.9, -1.83, -1.815, 'skin', 0.04)
    block(p, -2.8, 2.8, 0.92, 0.97, -1.84, -1.79, 'secondary', 0.06)
    block(p, -2.82, -2.79, 0, 0.92, -1.8, 0.35, 'secondary', -0.06)
    block(p, -2.815, -2.8, 0.92, 2.9, -1.8, 0.35, 'skin', 0.04)
    block(p, -2.82, -2.48, 0, 1.12, 0.4, 1.2, 'skin', -0.04)
    block(p, -2.5, -2.47, 0.12, 0.72, 0.6, 1.0, 'eye', 0.06)
    block(p, -2.84, -2.38, 1.12, 1.2, 0.34, 1.24, 'secondary', 0.06)
    block(p, -2.82, -2.6, 1.2, 3.0, 0.5, 1.12, 'skin', 0.02)
    block(p, -2.6, -2.58, 1.45, 2.1, 0.6, 1.02, 'eye', 0.18)
    block(p, -2.55, -2.42, 1.2, 1.42, 0.72, 0.88, 'accent', 0.12)
    block(p, -2.4, -2.1, 0.1, 0.42, 0.7, 0.9, 'metal', 0.05)
    # An armchair faces the hearth.
    block(p, -1.85, -1.2, 0, 0.42, 0.45, 1.15, 'primary', 0.04)
    block(p, -1.3, -1.12, 0.42, 1.05, 0.45, 1.15, 'primary', -0.04)
    for z in (0.45, 1.09):
        block(p, -1.85, -1.2, 0.42, 0.62, z - 0.02, z + 0.06, 'primary', 0.08)
    # A cloth and lamp sit on the table. The clock and dresser set fills the back wall.
    block(p, -2.46, -1.24, 0.78, 0.8, -1.36, -0.14, 'skin', 0.12)
    p.lathe([(0.08, 0.8), (0.06, 1.0), (0.16, 1.05), (0.1, 1.2)], 5, 'accent', center=(-1.85, 0, -0.75),
            cap_start=True, cap_end=True, ao=0.15)


# ---- Surf line -------------------------------------------------------------------

SURF_ROWS = [(-3, 0.07, 0), (-1.45, 0.092, 1), (-1.14, 0.14, 1), (-0.30, 0.18, 1), (0.23, 0.105, 1), (0.59, 0.079, 1),
             (3, 0.07, 0)]


def surf_edge(p, sign):
    """Fit wet sand at Z = -3 and open water at Z = 3. Alternate the two signs for one smooth swell."""
    rows = []
    for x in (-3, -2, -1, 0, 1, 2, 3):
        warp = sign * 0.55 * sin(pi * (x + 3) / 6)
        rows.append([V(x, y, z + w * warp) for z, y, w in SURF_ROWS])
    for a, b in zip(rows, rows[1:]):
        for i, role in enumerate(('skin', 'secondary', 'metal', 'secondary', 'accent', 'primary')):
            patch(p, [a[i], a[i + 1], b[i + 1], b[i]], role)
    for row, sign_x in ((rows[0], -1), (rows[-1], 1)):
        for a, b in zip(row, row[1:]):
            patch(p, [a, b, V(b.x, 0, b.z), V(a.x, 0, a.z)], 'secondary', V(sign_x, 0, 0))
    for z in (-3, 3):
        patch(p, [V(-3, 0, z), V(3, 0, z), V(3, 0.07, z), V(-3, 0.07, z)], 'primary', V(0, 0, z))
    patch(p, [V(-3, 0, -3), V(3, 0, -3), V(3, 0, 3), V(-3, 0, 3)], 'primary', -Y)


# ---- Catalogue -------------------------------------------------------------------

ENVIRONMENT_PROPS = [
    entry('trench_firestep', 'Fire Step Trench', trench_firestep),
    entry('trench_lining', 'Trench Revetment Lining', trench_lining),
    entry('passage_lining', 'Passage Corner Revetment', passage_lining),
    entry('dugout_lining', 'Dugout Approach Revetment', dugout_lining),
    entry('pit_lining', 'Gun Pit Revetment', pit_lining),
    entry('mouth_lining', 'Trench Mouth Revetment', mouth_lining),
    entry('trench_cross', 'Trench Crossroads', trench_cross),
    entry('trench_mouth', 'Trench Mouth', trench_mouth),
    entry('trench_dugout', 'Timbered Dugout', trench_dugout),
    entry('dugout_roof', 'Dugout Log Roof', dugout_roof),
    entry('trench_mg_post', 'Trench Gun Pit', trench_mg_post),
    entry('crater_field', 'Shell Crater Field', crater_field),
    entry('crater_small', 'Shell Scrape', crater_small),
    entry('scorch_mark', 'Soot Scorch', scorch_mark),
    entry('rubble_heap', 'Masonry Rubble Heap', rubble_heap),
    entry('wire_entanglement', 'Wire Entanglement', wire_entanglement),
    entry('beach_stakes', 'Beach Ramp Stakes', beach_stakes),
    entry('beach_gate', 'Steel Beach Gate', beach_gate),
    entry('pillbox_hex', 'Hexagonal Pillbox', pillbox_hex),
    entry('pillbox_roof', 'Pillbox Roof Slab', pillbox_roof),
    entry('pillbox_cliff', 'Cliff Casemate', pillbox_cliff),
    entry('landing_craft', 'Bow Ramp Landing Craft', landing_craft),
    entry('field_high', 'Raised Field', field_high),
    entry('field_rise', 'Field Rise', field_rise),
    entry('field_rise_corner', 'Field Rise Outer Corner', field_rise_corner),
    entry('field_rise_inner', 'Field Rise Inner Corner', field_rise_inner),
    # Plain variants carry no grass clumps. Use them under buildings, so no blade pokes through a wall or floor.
    entry('field_high_plain', 'Raised Field Under Building', field_high, False),
    entry('field_rise_plain', 'Field Rise Under Building', field_rise, False),
    entry('field_rise_corner_plain', 'Field Rise Corner Under Building', field_rise_corner, False),
    entry('river_valley', 'Stream Valley', river_valley),
    entry('bridge_arch', 'Stone Arch Bridge', bridge_arch),
    entry('bridge_arch_broken', 'Blown Stone Arch Bridge', bridge_arch_broken),
    entry('runway_strip', 'Steel Plank Runway', runway, False),
    entry('runway_threshold', 'Runway Threshold', runway, True),
    entry('control_tower', 'Airfield Watch Office', control_tower),
    entry('control_tower_body', 'Airfield Watch Office Body', control_tower, 'body'),
    entry('control_tower_roof', 'Watch Office Roof and Mast', control_tower, 'roof'),
    entry('fuel_bowser', 'Airfield Fuel Bowser', fuel_bowser),
    entry('fighter_plane', 'Parked Fighter Monoplane', aircraft, False),
    entry('fighter_wreck', 'Crashed Fighter Wreck', aircraft, True),
    entry('pine_tree', 'Tall Pine', pine_tree),
    entry('pine_cluster', 'Pine Stand', pine_cluster),
    entry('hedgerow', 'Field Hedgerow', hedgerow),
    entry('hedgerow_gap', 'Hedgerow Field Gate', hedgerow_gap),
    entry('crop_wheat', 'Ripe Wheat Rows', crop_field, True),
    entry('crop_furrow', 'Ploughed Furrows', crop_field, False),
    entry('haystack', 'Hay Ricks', haystack),
    entry('pear_tree_lean', 'Leaning Pear Tree', pear_tree_lean),
    entry('pear_tree_young', 'Staked Young Pear', pear_tree_young),
    entry('street_cobble', 'Cobbled Street', street, 'lane'),
    entry('street_cobble_cross', 'Cobbled Crossroads', street, 'cross'),
    entry('street_cobble_tee', 'Cobbled Side Street', street, 'tee'),
    entry('street_cobble_end', 'Cobbles to Dirt Lane', street, 'end'),
    entry('road_ruts', 'Cart Rut Overlay', road_ruts, False),
    entry('road_ruts_cross', 'Crossing Rut Overlay', road_ruts, True),
    entry('rear_town', 'Terrace Back Wall', rear_town),
    entry('rear_farm', 'Barn Back Wall', rear_farm),
    entry('room_furnish', 'Parlour Furniture', room_furnish),
    entry('strand_surf', 'Rolling Surf Line', surf_edge, 1),
    entry('strand_surf_ebb', 'Ebbing Surf Line', surf_edge, -1),
]
