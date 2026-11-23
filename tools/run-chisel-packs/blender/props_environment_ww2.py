"""Original WW2 period scenery. Dimensions and join planes use glTF metres.

Buildings fill a 6 x 4 m lot. Party walls meet at X = +/-3. The front
faces +Z. Fit a separate roof at Y = 5.4 (town) or 3.2 (farm). Fit a
facade at Z = 1.85. Use Z = 1.885 for the hay door and Z = 1.605
for the recessed shop with its awning.
Each roof and facade also has its own origin on the ground.

Landscape tiles fill a 6 m square. Roads run along Z and meet at +/-3.
The road bed is 3.6 m wide. Its low surface is at Y = .24. Raise the
next tile by .9 m after a grade. Side exits meet the same cross section.
Rail centres are X = +/- .75. Place a platform beside a track on the
same grid. Connect the road to either X edge of the level crossing.
The coast runs along X. Match section types (cliff, dune, beach) at
X = +/-3. The low sand edge faces +Z. The cart cut joins beach flats on X.
Its road bed meets a low road at Z = -3. Passages meet on the 6 m grid.
Their centre opening is 2.4 m wide. Their floors meet at Y = .24.
"""

from itertools import pairwise
from math import cos, pi, sin

from mathutils import Matrix
from polykit import V, Y, Z


def block(p, x0, x1, y0, y1, z0, z1, region, ao=0):
    p.box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), region, ao=ao)


def section(p, x0, x1, profile, region, ao=0):
    """Sweep a convex (Z, Y) profile across the lot."""
    rings = [[V(x, y, z) for z, y in profile] for x in (x0, x1)]
    p.loft(rings, region, cap_start=True, cap_end=True, ao=ao)


def patch(p, points, region, direction, shade=0):
    p.face([p.vert(v) for v in points], region, toward=direction, ao=shade)


def facade(p, style, z=0):
    farm = style in ('byre', 'hayloft', 'byre_ruin')
    h = 3.2 if farm else 5.4
    wood = 'secondary'
    block(p, -3, 3, 0, 0.10, z - 0.15, z + 0.15, 'metal')
    # Each bay has a solid pier and an open or glazed centre.
    bays = {
        'flats': [('window', 1.0), ('door', 1.12), ('window', 1.0)],
        'shop': [('display', 1.62), ('door', 1.18), ('display', 1.62)],
        'arcade': [('arch', 1.64)] * 3,
        'byre': [('stall', 0.92), ('door', 1.65), ('stall', 0.92)],
        'hayloft': [('door', 1.65), ('door', 1.65), ('stall', 1.12)],
        'byre_ruin': [('stall', 0.92), ('break', 1.8), ('stump', 1.5)],
        'town_ruin': [('window', 1.0), ('break', 1.8), ('stump', 1.5)],
    }
    for i, (kind, opening) in enumerate(bays[style]):
        x = 2 * i - 2
        left, right = x - opening / 2, x + opening / 2
        top = {'break': h * 0.58, 'stump': h * 0.28}.get(kind, h)
        sill = {'display': 0.46, 'window': 0.85, 'stall': 1.35}.get(kind, 0)
        head = 2.22
        for a, b in ((x - 1, left), (right, x + 1)):
            block(p, a, b, 0, top, z - 0.10, z + 0.10, 'skin')
        if kind in ('break', 'stump'):
            for n in range(3):
                a = x - 1 + n * 0.24
                block(p, a, a + 0.25, 0, top * (0.78 - 0.22 * n), z - 0.12, z + 0.12, wood)
            continue
        if sill:
            block(p, left, right, 0, sill, z - 0.10, z + 0.10, 'skin')
            block(p, left - 0.07, right + 0.07, sill - 0.09, sill, z - 0.15, z + 0.15, wood)
        block(p, left, right, head, top, z - 0.10, z + 0.10, 'skin')
        if kind == 'arch':
            for side in (-1, 1):
                a = x + side * opening / 2
                rings = [
                    [V(a, head, k), V(a - side * 0.30, head, k), V(a, head - 0.36, k)]
                    for k in (z - 0.14, z + 0.14)
                ]
                p.loft(rings, 'secondary', cap_start=True, cap_end=True)
        if kind in ('window', 'display', 'stall'):
            block(p, left, right, sill, head, z - 0.06, z - 0.03, 'eye')
            block(p, x - 0.04, x + 0.04, sill, head, z - 0.02, z + 0.05, wood)
            block(p, left, right, head - 0.39, head - 0.32, z - 0.02, z + 0.05, wood)
        if not farm:
            block(p, x - 0.53, x + 0.53, 3.23, 4.66, z + 0.10, z + 0.13, 'eye')
            for a, b, c, d in ((-0.024, 0.024, 3.27, 4.66), (-0.53, 0.53, 4.16, 4.21)):
                patch(p, [V(x + u, v, z + 0.132) for u, v in ((a, c), (b, c), (b, d), (a, d))], wood, Z, 0.16)
            for a in (x - 0.73, x + 0.53):
                block(p, a, a + 0.20, 3.20, 4.69, z + 0.10, z + 0.15, 'primary')
            block(p, x - 0.58, x + 0.58, 3.17, 3.27, z + 0.10, z + 0.15, wood)
        else:
            block(p, x - 0.94, x - 0.81, 0, h, z + 0.10, z + 0.15, wood)
    if style in ('flats', 'shop', 'arcade'):
        block(p, -3, 3, 2.73, 2.88, z + 0.10, z + 0.15, wood)
    if style == 'byre':
        block(p, -0.79, 0.79, 0.10, 1.16, z - 0.04, z + 0.04, 'primary')
        for y in (0.22, 0.97):
            block(p, -0.79, 0.79, y, y + 0.10, z + 0.04, z + 0.09, wood)
    if style == 'shop':
        section(
            p,
            -2.91,
            2.91,
            [(z + 0.10, 2.51), (z + 0.64, 2.34), (z + 0.64, 2.46), (z + 0.10, 2.66)],
            'primary',
        )
    if style == 'hayloft':
        block(p, -0.62, 0.62, 2.33, 3.14, z + 0.10, z + 0.14, wood)
        block(p, -0.67, 0.67, 2.29, 2.38, z + 0.10, z + 0.22, 'metal')


def roof(p, style):
    profiles = {
        'slate': [(-2, 0.12), (0, 1.65), (2, 0.12)],
        'gambrel': [(-2, 0.12), (-1.45, 1.38), (0, 1.95), (1.45, 1.38), (2, 0.12)],
        'shed': [(-2, 1.12), (2, 0.12)],
        'monitor': [(-2, 0.12), (-0.58, 0.91), (-0.58, 1.26), (0.58, 1.26), (0.58, 0.91), (2, 0.12)],
        'broken': [(-2, 0.12), (0, 1.65), (2, 0.12)],
    }
    for i, ((a, low), (b, high)) in enumerate(pairwise(profiles[style])):
        edge = 0.55 if style == 'broken' and i == 1 else 3
        if a == b:
            block(p, -3, 3, min(low, high) - 0.12, max(low, high), a - 0.04, a + 0.04, 'secondary')
            continue
        section(p, -3, edge, [(a, low - 0.12), (b, high - 0.12), (b, high), (a, low)], 'metal', 0.05 * i)
        # A wide lower course breaks the slate field along the eaves.
        t = 0.78 if high < low else 0.22
        cut_z, cut_y = a + (b - a) * t, low + (high - low) * t
        eave_z, eave_y = (b, high) if high < low else (a, low)
        if high != low:
            patch(
                p,
                [
                    V(x, y + 0.006, z)
                    for x, z, y in (
                        (-3, eave_z, eave_y),
                        (edge, eave_z, eave_y),
                        (edge, cut_z, cut_y),
                        (-3, cut_z, cut_y),
                    )
                ],
                'metal',
                Y,
                -0.18,
            )
        # Fill the end gables behind the slate.
        if max(low, high) > 0.12:
            for x in (-2.98, 2.86):
                if x > edge:
                    continue
                poly = [(a, 0), (b, 0)]
                if high > 0.12:
                    poly.append((b, high - 0.12))
                if low > 0.12:
                    poly.append((a, low - 0.12))
                section(p, x, x + 0.12, poly, 'skin')
    if style in ('slate', 'gambrel'):
        block(p, -2.42, -1.93, 1.0, 2.16, -0.32, 0.18, 'secondary')
        block(p, -2.47, -1.88, 2.16, 2.30, -0.37, 0.23, 'accent')
    if style == 'slate':
        # The dormer has a lead apron and a square front light.
        section(p, 0.54, 1.56, [(0.43, 1.12), (1.43, 0.51), (1.43, 1.58), (0.43, 1.58)], 'skin')
        block(p, 0.64, 1.46, 1.0, 1.49, 1.43, 1.46, 'eye')
        section(p, 0.43, 1.67, [(0.32, 1.58), (1.52, 1.58), (1.52, 1.68), (0.32, 1.85)], 'metal')
    if style == 'monitor':
        for x in (-2.6, -1.2, 0.2, 1.6):
            block(p, x, x + 0.97, 0.94, 1.17, 0.62, 0.63, 'eye')
    if style == 'broken':
        block(p, 0.48, 2.93, 0.14, 0.27, 1.59, 1.72, 'secondary')
        for x in (1.05, 1.84, 2.71):
            section(p, x, x + 0.11, [(0, 1.52), (1.72, 0.20), (1.72, 0.33), (0, 1.65)], 'secondary')


def building(p, front, cover, farm=False):
    height = 3.2 if farm else 5.4
    ruined = front in ('town_ruin', 'byre_ruin')
    block(p, -3, 3, 0, 0.10, -2, 2, 'metal')
    for side in (-1, 1):
        x = -3 if side < 0 else 2.82
        end = 0.4 if ruined and side > 0 else (1.26 if front == 'shop' else 1.75)
        block(p, x, x + 0.18, 0.10, 0.64, -2, end, 'secondary')
        block(p, x, x + 0.18, 0.64, height, -2, end, 'skin')
        if end < 1:
            section(p, x, x + 0.18, [(end, 0.10), (1.72, 0.10), (1.72, 0.8), (end, 2.8)], 'skin')
    block(p, -2.82, 2.82, 0.10, height, -2, -1.84, 'skin')
    if front:
        facade(p, front, 1.85 if front != 'shop' else 1.36)
    if ruined:
        block(p, 2.66, 2.82, 0.10, height + 0.14, 1.56, 1.73, 'secondary')
        # Broken courses stand proud of the wall heads.
        for x0, x1, rise in ((-2.82, -1.9, 0.5), (-1.9, -1.1, 0.22), (-0.2, 0.9, 0.36)):
            block(p, x0, x1, height, height + rise, -2, -1.84, 'secondary', 0.08)
        for z0, z1, rise in ((-2, -0.9, 0.44), (-0.9, 0.2, 0.18)):
            block(p, -3, -2.82, height, height + rise, z0, z1, 'secondary', 0.08)
        for x, z, w, h in (
            (1.5, 1, 0.76, 0.41),
            (2.05, 0.92, 0.55, 0.24),
            (0.4, 0.66, 0.48, 0.21),
            (2.45, 0.28, 0.83, 0.45),
            (1.9, 0.16, 0.51, 0.26),
        ):
            p.box(
                (x, 0.10 + h / 2, z),
                (w, h, w * 0.68),
                'secondary',
                taper=(0.67, 0.81),
                right=V(0.87, 0, 0.49),
                ao=0.12,
            )
    if cover:
        with p.placed(Matrix.Translation(V(0, height, 0))):
            roof(p, cover)


# Cross sections run from turf to the wet sand. The exposed chalk band
# follows both the toe and the lip as the height changes.
COAST = {
    'cliff': [
        (-3, 2.85),
        (-1.38, 2.82),
        (-1.25, 2.65),
        (-0.95, 1.28),
        (-0.52, 0.48),
        (0.65, 0.29),
        (3, 0.16),
    ],
    'dune': [(-3, 1.12), (-1.75, 1.30), (-1.26, 1.22), (-0.66, 0.89), (0.06, 0.51), (1.0, 0.27), (3, 0.16)],
    'beach': [(-3, 0.46), (-1.8, 0.42), (-1.4, 0.40), (-0.7, 0.35), (0, 0.32), (1, 0.24), (3, 0.16)],
}


def coast(p, start, middle, end):
    rows = []
    for x, key, warp in [(-3, start, 0), (-1.15, middle, 0.27), (1.22, middle, -0.21), (3, end, 0)]:
        rows.append([V(x, h, z + warp * sin(i * pi / 6)) for i, (z, h) in enumerate(COAST[key])])
    for j, (a, b) in enumerate(pairwise(rows)):
        for i, role in enumerate(('hair', 'primary', 'skin', 'metal', 'skin', 'skin')):
            if middle == 'beach' and i == 3:
                role = 'secondary'
            pts = [a[i], a[i + 1], b[i + 1], b[i]]
            for tri in (pts[:3], [pts[0], pts[2], pts[3]]):
                patch(p, tri, role, Y, (0.05 * j - 0.08) if i == 4 else 0)
    # Broad facets mark loose shingle below the bluff and drift on the sand.
    for x, z, w, h in ((-0.91, 0.84, 0.81, 0.37), (-0.32, 0.78, 0.55, 0.27), (1.74, 1.42, 0.46, 0.19)):
        scale = 0.63 if middle == 'beach' else 1
        p.box(
            (x, 0.25 + h * scale / 2, z),
            (w * scale, h * scale, w * 0.73 * scale),
            'secondary' if middle == 'beach' else 'metal',
            corner=0.07,
            taper=0.63,
            right=V(0.94, 0, 0.34),
            ao=0.12,
        )
    rim = rows[0] + [r[-1] for r in rows[1:]] + rows[-1][-2::-1] + [r[0] for r in rows[-2:0:-1]]
    for a, b in zip(rim, rim[1:] + rim[:1]):
        patch(p, [a, b, V(b.x, 0, b.z), V(a.x, 0, a.z)], 'secondary', V((a.x + b.x) / 2, 0, (a.z + b.z) / 2))
    patch(p, [V(x, 0, z) for x, z in ((-3, -3), (3, -3), (3, 3), (-3, 3))], 'secondary', -Y)


def road(p, style):
    # Bands carry the wheel ruts through the grade and the passing bay.
    for j, (a, b) in enumerate(zip((-3, -1.8, 0, 1.8), (-1.8, 0, 1.8, 3))):

        def row(z):
            y = 0.24 + (0.9 * (z + 3) / 6 if style == 'grade' else 0)
            extra = 0.78 * (1 - abs(z) / 3) if style == 'layby' else 0
            return [
                V(x, y + dy, z)
                for x, dy in (
                    (-3, 0),
                    (-1.8, 0),
                    (-1.04, 0),
                    (-0.76, 0),
                    (0.76, 0),
                    (1.04, 0),
                    (1.8 + extra, 0),
                    (3, 0),
                )
            ]

        ra, rb = row(a), row(b)
        for i, role in enumerate(('hair', 'skin', 'secondary', 'skin', 'secondary', 'skin', 'hair')):
            if 0 < j < 3 and ((i == 6 and style in ('tee', 'cross')) or (i == 0 and style == 'cross')):
                role = 'skin'
            # Flatten the rut tint at the junction.
            if 0 < j < 3 and style in ('tee', 'cross') and i in (2, 4):
                role = 'skin'
            patch(p, [ra[i], rb[i], rb[i + 1], ra[i + 1]], role, Y)
        for index, outward in ((0, V(-1, 0, 0)), (-1, V(1, 0, 0))):
            c, d = ra[index], rb[index]
            patch(p, [c, d, V(d.x, 0, d.z), V(c.x, 0, c.z)], 'secondary', outward)
        for r, sign in ((ra, -1), (rb, 1)):
            if abs(r[0].z) == 3:
                for c, d in pairwise(r):
                    patch(p, [c, d, V(d.x, 0, d.z), V(c.x, 0, c.z)], 'secondary', V(0, 0, sign))
    patch(p, [V(x, 0, z) for x, z in ((-3, -3), (3, -3), (3, 3), (-3, 3))], 'secondary', -Y)
    if style == 'verge':
        for z in (-2, 0, 2):
            p.box((2.47, 0.54, z), (0.32, 0.60, 0.32), 'skin', taper=0.70)
            block(p, 2.36, 2.58, 0.72, 0.79, z - 0.12, z + 0.12, 'metal')


def meadow(p):
    block(p, -3, 3, 0, 0.24, -3, 3, 'hair')
    for x, z, width in ((-0.9, 1, 0.68), (-0.52, 1.33, 0.51), (1.13, -1.1, 0.42)):
        p.box((x, 0.32, z), (width, 0.16, width * 0.62), 'primary', corner=0.06, taper=0.62)


def shore_lane(p):
    # Side profiles fit the beach flat. The road drops to the sand at +Z.
    for x in (-1, 1):
        for i, ((a, h), (b, k)) in enumerate(pairwise(COAST['beach'])):
            road_a = 0.24 - 0.08 * (a + 3) / 6
            road_b = 0.24 - 0.08 * (b + 3) / 6
            pts = [V(3 * x, h, a), V(3 * x, k, b), V(1.8 * x, road_b, b), V(1.8 * x, road_a, a)]
            patch(p, pts, 'hair' if i < 2 else 'skin', Y)
            patch(p, [pts[0], pts[1], V(3 * x, 0, b), V(3 * x, 0, a)], 'secondary', V(x, 0, 0))
        patch(p, [V(3 * x, 0, -3), V(3 * x, 0, 3), V(1.8 * x, 0, 3), V(1.8 * x, 0, -3)], 'secondary', -Y)
        for z, edge, h in ((-3, 0.46, 0.24), (3, 0.16, 0.16)):
            patch(
                p,
                [V(3 * x, edge, z), V(1.8 * x, h, z), V(1.8 * x, 0, z), V(3 * x, 0, z)],
                'secondary',
                V(0, 0, z),
            )
    edges = (-1.8, -1.04, -0.76, 0.76, 1.04, 1.8)
    for a, b, role in zip(edges, edges[1:], ('skin', 'secondary', 'skin', 'secondary', 'skin')):
        section(p, a, b, [(-3, 0), (3, 0), (3, 0.16), (-3, 0.24)], role)


def road_bend(p):
    # The arc meets the south and east edges at their centres.
    p.box((0, 0.12, 0), (6, 0.24, 6), 'hair', cap_end=False)
    radii = (1.2, 1.96, 2.24, 3.76, 4.04, 4.8)
    rows = []
    for n in range(9):
        angle = n * pi / 16
        c, s = cos(angle), sin(angle)
        extent = 6 / max(c, s)
        rows.append([V(3 - r * c, 0.24, -3 + r * s) for r in (*radii, extent)])
    for a, b in pairwise(rows):
        patch(p, [V(3, 0.24, -3), a[0], b[0]], 'hair', Y)
        for i, role in enumerate(('skin', 'secondary', 'skin', 'secondary', 'skin', 'hair')):
            patch(p, [a[i], a[i + 1], b[i + 1], b[i]], role, Y)


def rail(p, style):
    crossing = style == 'crossing'
    block(p, -3, 3, 0, 0.16, -3, 3, 'primary')
    block(p, -1.57, 1.57, 0.16, 0.21, -3, 3, 'metal')
    for i in range(8):
        z = -2.65 + i * 0.75
        block(p, -1.19, 1.19, 0.21, 0.27, z - 0.12, z + 0.12, 'secondary')
    for x in (-0.75, 0.75):
        block(p, x - 0.045, x + 0.045, 0.27, 0.35, -3, 3, 'metal', 0.22)
    if crossing:
        for a, b in ((-2.1, -0.82), (-0.68, 0.68), (0.82, 2.1)):
            for course in range(6):
                z = -1.8 + course * 0.6
                block(p, a, b, 0.16, 0.34, z, z + 0.592, 'secondary', 0.06 * (course % 3))
        for side in (-1, 1):
            for z in (-2.4, 2.4):
                p.box((side * 2.55, 0.20, z), (0.9, 0.08, 1.2), 'hair')
            rings = [
                [V(side * x, y, z) for x, y in ((2.1, 0.34), (3, 0.24), (3, 0.16), (2.1, 0.16))]
                for z in (-1.8, 1.8)
            ]
            # The ramp meets the low cart road at the lot edge.
            p.loft(rings, 'skin', cap_start=True, cap_end=True)
    elif style == 'goods':
        block(p, 1.40, 2.94, 0.16, 0.87, -3, 3, 'secondary')
        block(p, 1.34, 3, 0.87, 0.98, -3, 3, 'skin')
        for z in (-2.1, 0, 2.1):
            block(p, 1.32, 1.40, 0.28, 0.87, z - 0.12, z + 0.12, 'eye')
    elif style == 'stop':
        for x in (-0.75, 0.75):
            section(
                p, x - 0.10, x + 0.10, [(-0.92, 0.31), (0.53, 0.31), (0.53, 1.06), (0.27, 1.06)], 'secondary'
            )
        block(p, -1.18, 1.18, 0.91, 1.19, 0.21, 0.60, 'accent')
    elif style == 'weigh':
        block(p, -1.46, 1.46, 0.17, 0.27, -1.96, 1.96, 'eye')
        block(p, -0.65, 0.65, 0.27, 0.31, -1.87, 1.87, 'metal')
        block(p, 1.80, 2.86, 0.16, 1.61, -0.72, 0.72, 'skin')
        section(p, 1.68, 2.98, [(-0.84, 1.61), (0.84, 1.61), (0.84, 1.72), (-0.84, 1.98)], 'metal')
        block(p, 1.78, 1.81, 0.91, 1.44, -0.48, 0.48, 'eye')


def platform(p, style):
    block(p, -3, 3, 0, 0.24, -3, 3, 'secondary')
    if style == 'ramp':
        section(p, -3, 3, [(-3, 0.24), (3, 0.24), (3, 0.98)], 'skin')
        return
    block(p, -3, 3, 0.24, 0.86, -3, 3, 'secondary')
    block(p, -3, 3, 0.86, 0.98, -3, 3, 'skin')
    if style == 'canopy':
        for z in (-2.14, 2.14):
            for x in (-1.7, 1.7):
                block(p, x - 0.08, x + 0.08, 0.98, 3.41, z - 0.08, z + 0.08, 'secondary')
            block(p, -2.58, 2.58, 3.27, 3.44, z - 0.12, z + 0.12, 'secondary')
        section(p, -2.65, 2.65, [(-3, 3.44), (3, 3.44), (3, 3.58), (0, 4.15), (-3, 3.58)], 'metal')
    elif style == 'steps':
        # The steps form a raised loading dais on the platform.
        for i in range(4):
            block(p, -2.34, 2.34, 0.98, 1.16 + 0.18 * i, -1.5 + 0.4 * i, -1.1 + 0.4 * i, 'metal')
        block(p, -2.34, 2.34, 0.98, 1.70, 0.1, 2.40, 'secondary')


def passage(p, ports, furnishing):
    block(p, -3, 3, 0, 0.24, -3, 3, 'secondary')
    for x in (-2.1, 2.1):
        for z in (-2.1, 2.1):
            p.box((x, 0.96, z), (1.80, 1.44, 1.80), 'secondary')
            p.box((x, 1.76, z), (1.80, 0.16, 1.80), 'primary', ao=0.08)
    for side, x, z in [('W', -2.1, 0), ('E', 2.1, 0), ('S', 0, -2.1), ('N', 0, 2.1)]:
        if side in ports:
            continue
        w, d = (1.8, 2.40) if x else (2.40, 1.8)
        p.box((x, 1, z), (w, 1.52, d), 'secondary')
        p.box((x, 1.80, z), (w, 0.08, d), 'primary')
        # Boards line the exposed face. Stakes cross the board joints.
        inner = 1 if x + z > 0 else -1
        for level in range(3):
            y = 0.49 + level * 0.44
            if x:
                p.box((inner * 1.18, y, z), (0.06, 0.41, d), 'secondary', ao=0.10 * (level + 1))
            else:
                p.box((x, y, inner * 1.18), (w, 0.41, 0.06), 'secondary', ao=0.10 * (level + 1))
        for offset in (-0.94, 0.94):
            centre = (inner * 1.15, 1, offset) if x else (offset, 1, inner * 1.15)
            p.box(centre, (0.12, 1.52, 0.12), 'metal')
    for i, z in enumerate((-2.65, -1.94, -1.23, -0.52, 0.19, 0.90, 1.61, 2.32)):
        patch(p, [V(-1.17, 0.252, z - 0.28), V(1.17, 0.252, z - 0.28), V(1.17, 0.252, z + 0.28),
                  V(-1.17, 0.252, z + 0.28)], 'skin', Y, -0.10 + 0.05 * (i % 3))
    # Sandbags line the lip of each closed wall.
    for side, x, z in [('W', -2.1, 0), ('E', 2.1, 0), ('S', 0, -2.1), ('N', 0, 2.1)]:
        if side in ports:
            continue
        for k, offset in enumerate((-0.6, 0.6)):
            if x:
                centre, right = (x * 0.71, 1.93, offset), V(0, 0, 1)
            else:
                centre, right = (offset, 1.93, z * 0.71), V(1, 0, 0)
            p.box(centre, (0.62, 0.18, 0.36), 'skin', right=right, taper=(0.9, 0.78), ao=0.04 * k)
    if furnishing in ('covered', 'bench', 'store'):
        for z in (-2.7, 0, 2.7):
            for x in (-1.32, 1.32):
                p.box((x, 1.45, z), (0.18, 2.42, 0.18), 'secondary')
            p.box((0, 2.66, z), (3.35, 0.22, 0.22), 'secondary')
        section(p, -1.83, 1.83, [(-3, 2.77), (3, 2.77), (3, 2.93), (-3, 3.12)], 'metal')
    if furnishing == 'bench':
        block(p, 0.53, 1.17, 0.62, 0.71, -1.83, 1.83, 'skin')
        for z in (-1.45, 1.45):
            block(p, 0.61, 1.07, 0.24, 0.62, z - 0.10, z + 0.10, 'secondary')
    if furnishing == 'store':
        for x, z, h in ((-0.61, -1.25, 0.62), (-0.72, -0.44, 0.80), (0.64, -1.65, 0.52)):
            p.box((x, 0.24 + h / 2, z), (0.78, h, 0.74), 'skin')
            p.box((x - 0.20, 0.25 + h, z), (0.11, 0.025, 0.74), 'metal')


def entry(key, label, draw, *args):
    def builder(part):
        draw(part, *args)

    builder.__name__ = 'prop_ww2_env_' + key
    return builder, label


ENVIRONMENT_PROPS = [
    entry('coast_cart_cut', 'Beach Cart Cut', shore_lane),
    entry('field_margin', 'Pasture Infill', meadow),
    entry('road_bend', 'Cart Road Bend', road_bend),
    entry('town_flats', 'Shuttered Terrace House', building, 'flats', 'gambrel'),
    entry('town_shop', 'Market Street Shop', building, 'shop', 'slate'),
    entry('town_arcade', 'Arcaded Guild House', building, 'arcade', 'slate'),
    entry('town_ruin', 'Broken Party Wall House', building, 'town_ruin', 'broken'),
    entry('farm_byre', 'Dairy Byre', building, 'byre', 'shed', True),
    entry('farm_hayloft', 'Monitor Roof Hay Barn', building, 'hayloft', 'monitor', True),
    entry('farm_ruin', 'Open Rafter Farm Ruin', building, 'byre_ruin', 'broken', True),
    entry('town_shell', 'Open Terrace Shell', building, None, None),
    entry('farm_shell', 'Open Farm Shell', building, None, None, True),
]
# Roofless bodies take a separate roof prop at Y = 5.4 (town) or 3.2 (farm) so the roof can lift off.
ENVIRONMENT_PROPS += [
    entry('town_flats_open', 'Shuttered Terrace House Body', building, 'flats', None),
    entry('town_flats_brick', 'Brick Terrace House Body', building, 'flats', None),
    entry('town_shop_open', 'Market Street Shop Body', building, 'shop', None),
    entry('town_shop_plaster', 'Limewash Corner Shop Body', building, 'shop', None),
    entry('town_arcade_open', 'Arcaded Guild House Body', building, 'arcade', None),
    entry('town_ruin_open', 'Broken Party Wall House Body', building, 'town_ruin', None),
    entry('farm_byre_open', 'Dairy Byre Body', building, 'byre', None, True),
    entry('farm_hayloft_open', 'Hay Barn Body', building, 'hayloft', None, True),
    entry('farm_ruin_open', 'Open Rafter Farm Ruin Body', building, 'byre_ruin', None, True),
]
for style, label in [
    ('slate', 'Slate Ridge'),
    ('gambrel', 'Double Pitch'),
    ('shed', 'Single Pitch'),
    ('monitor', 'Raised Lantern'),
    ('broken', 'Exposed Rafter'),
]:
    ENVIRONMENT_PROPS.append(entry('roof_' + style, label + ' Roof', roof, style))
for style, label in [
    ('flats', 'Paired Shutter'),
    ('shop', 'Draper Shop'),
    ('arcade', 'Three Arch'),
    ('byre', 'Stable Vent'),
    ('hayloft', 'Hay Door'),
    ('town_ruin', 'Broken Town'),
    ('byre_ruin', 'Broken Farm'),
]:
    ENVIRONMENT_PROPS.append(entry('facade_' + style, label + ' Front', facade, style))
for key, label, a, b, c in [
    ('chalk', 'Chalk Bluff', 'cliff', 'cliff', 'cliff'),
    ('notch', 'Recess in Bluff', 'cliff', 'dune', 'cliff'),
    ('descent', 'Bluff to Dune', 'cliff', 'dune', 'dune'),
    ('dune', 'Grass Dune', 'dune', 'dune', 'dune'),
    ('spit', 'Low Sand Spit', 'dune', 'beach', 'beach'),
    ('beach', 'Beach Flat', 'beach', 'beach', 'beach'),
    ('outcrop', 'Isolated Chalk Outcrop', 'beach', 'cliff', 'beach'),
]:
    ENVIRONMENT_PROPS.append(entry('coast_' + key, label, coast, a, b, c))
for style, label in [
    ('lane', 'Straight Cart Road'),
    ('grade', 'Road Rise'),
    ('tee', 'Side Lane Junction'),
    ('cross', 'Four Lane Junction'),
    ('layby', 'Passing Bay'),
    ('verge', 'Stone Marker Verge'),
]:
    ENVIRONMENT_PROPS.append(entry('road_' + style, label, road, style))
for style, label in [
    ('plain', 'Sleeper Track'),
    ('crossing', 'Boarded Road Crossing'),
    ('goods', 'Goods Siding'),
    ('weigh', 'Weigh House Track'),
    ('stop', 'Timber Buffer Stop'),
]:
    ENVIRONMENT_PROPS.append(entry('rail_' + style, label, rail, style))
for style, label in [
    ('apron', 'Loading Apron'),
    ('ramp', 'Cart Ramp'),
    ('canopy', 'Covered Platform'),
    ('steps', 'Stepped Loading Dais'),
]:
    ENVIRONMENT_PROPS.append(entry('platform_' + style, label, platform, style))
for key, label, ports in [
    ('straight', 'Earth Passage', 'NS'),
    ('elbow', 'Passage Bend', 'NE'),
    ('fork', 'Passage Junction', 'NSE'),
    ('covered', 'Covered Gallery', 'NS'),
    ('bench', 'Waiting Shelter', 'N'),
    ('store', 'Store Alcove', 'N'),
]:
    ENVIRONMENT_PROPS.append(entry('passage_' + key, label, passage, ports, key))
