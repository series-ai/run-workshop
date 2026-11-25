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
from polykit import V, X, Y, Z
from props_level_common import gable_roof


def block(p, x0, x1, y0, y1, z0, z1, region, ao=0):
    p.box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), region, ao=ao)


def section(p, x0, x1, profile, region, ao=0):
    """Sweep a convex (Z, Y) profile across the lot."""
    rings = [[V(x, y, z) for z, y in profile] for x in (x0, x1)]
    p.loft(rings, region, cap_start=True, cap_end=True, ao=ao)


def patch(p, points, region, direction, shade=0):
    p.face([p.vert(v) for v in points], region, toward=direction, ao=shade)


def lining(p, a, b, z0, z1, toward, region='skin', ao=0.3):
    """A pale ceiling face under a roof slope from (x, y) `a` to `b`, run from z0 to z1.

    The underside of a roof faces the dark ground light, so a bare underside reads black at eye level.
    The lining carries a lighter shade and sits 1.5 cm under the roof face.
    """
    p.face([p.vert(V(a[0], a[1], z0)), p.vert(V(b[0], b[1], z0)), p.vert(V(b[0], b[1], z1)), p.vert(V(a[0], a[1], z1))],
           region, toward=toward, ao=ao)


def wob(i, scale=1.0):
    """A repeatable value in [-scale, scale]. It gives the same values as jitter() in the front module."""
    return scale * (((i * 7919 + 104729) % 997) / 498.0 - 1.0)


CREST = ((0.0, 0.0), (0.14, 0.2), (0.46, 0.34), (0.8, 0.15), (1.0, 0.0))


def spoil_crest(p, a0, a1, lip, back, y, seed, along_z=True, rows=4):
    """An uneven earth crest on a bank top. The bank runs from a0 to a1. The lip is at `lip`, the back at `back`."""

    def at(a, b, h):
        return V(b, h, a) if along_z else V(a, h, b)

    width = back - lip
    ends = []
    rings = []
    for k, (t, h) in enumerate(CREST):
        line = []
        for r in range(rows):
            a = a0 + (a1 - a0) * r / (rows - 1)
            fixed = r in (0, rows - 1) or k in (0, len(CREST) - 1)
            dt = 0 if fixed else wob(seed + r * 7 + k, 0.06)
            dh = 0 if fixed else wob(seed + r * 3 + k * 5, 0.5)
            line.append(at(a, lip + width * (t + dt), y + h * (1 + dh)))
        rings.append(line)
    p.loft(rings, 'secondary', closed=False, toward=Y, band_regions=['secondary', 'primary', 'hair', 'primary'],
           band_ao=[-0.06, 0.02, 0.06, -0.02])
    for r, sign in ((0, -1), (rows - 1, 1)):
        ends = [ring[r] for ring in rings]
        p.face([p.vert(v) for v in ends], 'secondary', toward=(Z if along_z else X) * sign, ao=-0.06)


def facade(p, style, z=0):
    farm = style in ('byre', 'hayloft', 'byre_ruin')
    h = 3.2 if farm else 5.4
    wood = 'secondary'
    # The kerb stops 1 cm inside the party walls, so its ends stay off the floor slab ends.
    block(p, -2.99, 2.99, 0, 0.10, z - 0.15, z + 0.15, 'metal')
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
            if kind in ('break', 'stump'):
                # A ruined bay stops 1.6 cm inside the lot edge, clear of the floor slab and kerb ends.
                a, b = max(a, -2.984), min(b, 2.984)
            block(p, a, b, 0, top, z - 0.10, z + 0.10, 'skin')
        if kind in ('break', 'stump'):
            for n in range(3):
                # The broken studs start 5 mm inside the pier faces.
                a = x - 1 + n * 0.24 + 0.005
                block(p, a, a + 0.25, 0, top * (0.78 - 0.22 * n), z - 0.12, z + 0.12, wood)
            continue
        if sill:
            block(p, left, right, 0, sill, z - 0.10, z + 0.10, 'skin')
            block(p, left - 0.07, right + 0.07, sill - 0.09, sill + 0.012, z - 0.15, z + 0.15, wood)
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
            # The glazing bars stand 1.3 cm in front of the glass, so they never share its plane.
            block(p, x - 0.53, x + 0.53, 3.23, 4.66, z + 0.103, z + 0.115, 'eye')
            for a, b, c, d in ((-0.024, 0.024, 3.27, 4.66), (-0.53, 0.53, 4.16, 4.21)):
                patch(p, [V(x + u, v, z + 0.128) for u, v in ((a, c), (b, c), (b, d), (a, d))], wood, Z, 0.16)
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


def _rod(p, a, b, radius, region, n=4, ao=0.0):
    p.prism(V(*a), V(*b), radius, radius, n, region, up=Y, ao=ao)


def chimney(p, x, z, base, top, pots=2, width=0.5, depth=0.62, broken=False):
    """A brick stack with a stone band, a cap and clay pots. It rises from `base` inside the roof to `top`."""
    hx, hz = width / 2, depth / 2
    if broken:
        # The head is shot away: two stepped stubs and one loose pot.
        block(p, x - hx, x + hx, base, top - 0.34, z - hz, z + hz, 'secondary', -0.02)
        block(p, x - hx, x + 0.02, top - 0.34, top, z - hz, z + hz * 0.3, 'secondary', 0.04)
        p.prism(V(x + 0.12, top - 0.34, z + 0.1), V(x + 0.28, top - 0.14, z + 0.18), 0.085, 0.07, 6, 'accent',
                up=X, ao=-0.04)
        return
    block(p, x - hx, x + hx, base, top, z - hz, z + hz, 'secondary', -0.02)
    block(p, x - hx - 0.04, x + hx + 0.04, top - 0.34, top - 0.24, z - hz - 0.04, z + hz + 0.04, 'skin', 0.06)
    block(p, x - hx - 0.05, x + hx + 0.05, top, top + 0.08, z - hz - 0.05, z + hz + 0.05, 'skin', 0.1)
    for k in range(pots):
        pz = z + (k - (pots - 1) / 2) * min(0.22, depth / max(pots, 1))
        lift = 0.06 * (k % 2)
        p.prism(V(x, top + 0.08, pz), V(x, top + 0.38 + lift, pz), 0.09, 0.072, 6, 'accent', up=X, ao=0.04)


def dormer(p, x, z, sill, width=0.96, height=0.9, depth=1.2):
    """A front pitched tiled dormer with side pilasters, corbelled sill, 4-pane window, gable roof & ridge cap."""
    hx = width / 2
    block(p, x - hx, x + hx, sill - 0.3, sill + height, z - depth, z, 'skin', 0.04)
    for sx in (x - hx, x + hx - 0.09):
        block(p, sx, sx + 0.09, sill + 0.08, sill + height, z, z + 0.04, 'skin', 0.06)
    block(p, x - hx + 0.10, x + hx - 0.10, sill + 0.10, sill + height - 0.10, z, z + 0.025, 'eye', 0.10)
    block(p, x - 0.025, x + 0.025, sill + 0.10, sill + height - 0.10, z + 0.025, z + 0.05, 'secondary', 0.12)
    mid_y = sill + 0.10 + (height - 0.20) * 0.52
    block(p, x - hx + 0.10, x + hx - 0.10, mid_y - 0.02, mid_y + 0.02, z + 0.025, z + 0.048, 'secondary', 0.12)
    block(p, x - hx - 0.04, x + hx + 0.04, sill + 0.01, sill + 0.10, z, z + 0.10, 'skin', 0.12)
    gable_roof(p, x, sill + height, z - depth / 2 + 0.06, width + 0.06, depth + 0.08, 0.46, 'metal', overhang=0.08, along='z')
    _rod(p, (x, sill + height + 0.47, z - depth), (x, sill + height + 0.47, z + 0.16), 0.032, 'secondary', n=4, ao=0.08)


EAVE = 0.22


def roof(p, style, relief=True):
    profiles = {
        'slate': [(-2, 0.12), (0, 1.65), (2, 0.12)],
        'gambrel': [(-2, 0.12), (-1.45, 1.38), (0, 1.95), (1.45, 1.38), (2, 0.12)],
        'shed': [(-2, 1.12), (2, 0.12)],
        'monitor': [(-2, 0.12), (-0.58, 0.91), (-0.58, 1.26), (0.58, 1.26), (0.58, 0.91), (2, 0.12)],
        'broken': [(-2, 0.12), (0, 1.65), (2, 0.12)],
        'steep': [(-2, 0.12), (0, 2.6), (2, 0.12)],
    }
    profile = profiles[style]
    for i, ((a, low), (b, high)) in enumerate(pairwise(profile)):
        edge = 0.55 if style == 'broken' and i == 1 else 3
        if a == b:
            block(p, -2.99, 2.99, min(low, high) - 0.12, max(low, high), a - 0.04, a + 0.04, 'secondary')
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
        # Tile courses stand proud of the slope.
        if relief and style in ('slate', 'gambrel', 'broken', 'steep') and high != low:
            normal = V(0, abs(b - a), -(high - low) * (1 if b > a else -1)).normalized()
            if normal.y < 0:
                normal = -normal
            for t in (0.36, 0.52, 0.68, 0.84):
                if style == 'broken' and i == 1 and t > 0.6:
                    continue
                # The steep lower slopes of the gambrel carry two courses. Their dormers fill the rest.
                if style == 'gambrel' and i in (0, 3) and t in (0.36, 0.68):
                    continue
                # The courses stop 4 mm inside the gable ends, so their ends never share the slate end plane.
                c = V((edge - 3) / 2, low + (high - low) * t, a + (b - a) * t) + normal * 0.012
                p.box(c, (edge + 3 - 0.008, 0.035, 0.07), 'metal', right=X, up=normal, ao=-0.1 + 0.04 * (t > 0.6))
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
    if relief:
        roof_relief(p, style, profile)
    elif style in ('slate', 'gambrel'):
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


def roof_relief(p, style, profile):
    """Eaves, gutters, a ridge roll, chimney stacks with pots and dormers for the separate roof props.

    The eaves kick out 0.22 m past both wall lines, so the roof bounds stay centred on the lot.
    """
    (a0, y0), (a1, y1) = profile[0], profile[1]
    (b0, z0), (b1, z1) = profile[-1], profile[-2]
    eaves = []
    if y0 < y1:
        eaves.append((a0, y0, -1))
    if z0 < z1:
        eaves.append((b0, z0, 1))
    for a, y, side in eaves:
        tip_z, tip_y = a + side * EAVE, y - 0.16
        edge = 0.55 if style == 'broken' and side > 0 else 3
        section(p, -3, edge, [(a, y - 0.12), (a, y), (tip_z, tip_y), (tip_z, tip_y - 0.1)], 'metal', -0.06)
        # A moulded cornice sits under the eaves on the wall head. The gutter hangs at the tip.
        section(p, -2.99, edge - 0.01, [(a - side * 0.06, -0.26), (a - side * 0.06, 0.0), (a + side * 0.1, 0.0),
                                        (a + side * 0.02, -0.26)], 'skin', 0.08)
        _rod(p, (-2.98, tip_y - 0.1, tip_z - side * 0.02), (edge - 0.02, tip_y - 0.1, tip_z - side * 0.02), 0.045, 'secondary',
            n=4, ao=-0.06)
    ridge = max(profile, key=lambda q: q[1])
    if style in ('slate', 'steep', 'broken'):
        _rod(p, (-2.99, ridge[1] + 0.02, ridge[0]), (0.54 if style == 'broken' else 2.99, ridge[1] + 0.02, ridge[0]), 0.07,
            'secondary', n=4, ao=0.06)
    ridge_y = ridge[1]
    if style in ('slate', 'gambrel', 'steep'):
        chimney(p, -2.6, -0.05, ridge_y - 0.7, ridge_y + 0.85, pots=3)
        chimney(p, 2.58, 0.1, ridge_y - 0.7, ridge_y + 0.62, pots=2, depth=0.5)
    if style == 'broken':
        chimney(p, -2.6, -0.05, ridge_y - 0.7, ridge_y + 0.7, broken=True)
    if style == 'gambrel':
        for x in (-1.3, 1.3):
            dormer(p, x, 1.62, 0.62, width=0.9, height=0.82, depth=0.9)
    if style == 'steep':
        for x in (-1.35, 1.35):
            dormer(p, x, 1.0, 1.42, width=0.96, height=0.86, depth=1.0)
    if style == 'shed':
        # A stove pipe with a coolie hat and three purlin ends at the high wall.
        p.prism(V(1.6, 0.5, -0.6), V(1.6, 1.95, -0.6), 0.1, 0.1, 6, 'secondary', up=X, ao=-0.04)
        p.prism(V(1.6, 1.98, -0.6), V(1.6, 2.2, -0.6), 0.24, 0.02, 6, 'metal', up=X, ao=0.08)
        for x in (-2.2, 0.0, 2.2):
            block(p, x - 0.07, x + 0.07, 0.9, 1.06, -2.12, -1.96, 'secondary', 0.06)
    if style == 'monitor':
        for x in (-1.6, 1.6):
            p.prism(V(x, 1.2, 0), V(x, 1.62, 0), 0.16, 0.16, 6, 'metal', up=X, ao=-0.02)
            p.prism(V(x, 1.62, 0), V(x, 1.86, 0), 0.3, 0.04, 6, 'metal', up=X, ao=0.08)


def building(p, front, cover, farm=False):
    height = 3.2 if farm else 5.4
    ruined = front in ('town_ruin', 'byre_ruin')
    block(p, -3, 3, 0, 0.10, -2, 2, 'metal')
    for side in (-1, 1):
        x = -3 if side < 0 else 2.82
        end = 0.4 if ruined and side > 0 else (1.26 if front == 'shop' else 1.75)
        block(p, x, x + 0.18, 0.10, 0.64, -2, end, 'secondary')
        block(p, x, x + 0.18, 0.64, height, -2, end, 'skin')
        # Articulate exposed side walls with belt courses, shuttered side windows & weathered brick patches.
        ox = -3.0 if side < 0 else 3.0
        n_out = -X if side < 0 else X
        sx0, sx1 = (ox - 0.03, ox) if side < 0 else (ox, ox + 0.03)
        sx_gl0, sx_gl1 = (ox - 0.014, ox) if side < 0 else (ox, ox + 0.014)
        if not farm and end > 0.8:
            # Stone string-course belt at floor line + corner quoin pilasters.
            block(p, sx0, sx1, 2.74, 2.88, -1.98, end - 0.02, 'secondary', 0.04)
            for qz0, qz1 in ((-1.98, -1.78), (end - 0.22, end - 0.02)):
                for qy in (0.76, 1.56, 2.36, 3.24, 4.04, 4.84):
                    block(p, sx0, sx1, qy, qy + 0.34, qz0, qz1, 'skin', 0.08)
            # Two shuttered upper-storey side casement windows + one ground-floor window.
            win_specs = [(-0.85, 3.30, 4.54), (0.65, 3.30, 4.54), (-0.85, 1.05, 2.22)]
            for wz, wy0, wy1 in win_specs:
                if wz + 0.65 > end:
                    continue
                block(p, sx_gl0, sx_gl1, wy0, wy1, wz - 0.44, wz + 0.44, 'eye', 0.06)
                block(p, sx0, sx1, wy0 - 0.07, wy0, wz - 0.50, wz + 0.50, 'secondary', 0.06)
                block(p, sx0, sx1, wy1, wy1 + 0.09, wz - 0.50, wz + 0.50, 'secondary', 0.04)
                block(p, sx0, sx1, wy0, wy1, wz - 0.025, wz + 0.025, 'primary', 0.08)
                block(p, sx0, sx1, (wy0 + wy1) * 0.52 - 0.025, (wy0 + wy1) * 0.52 + 0.025, wz - 0.44, wz + 0.44, 'primary', 0.08)
                for sh_s in (-1, 1):
                    sz0 = wz + sh_s * 0.44
                    sz1 = sz0 + sh_s * 0.18
                    block(p, sx0, sx1, wy0, wy1, min(sz0, sz1), max(sz0, sz1), 'primary', -0.02)
            # Exposed weathered brick plaster-peel patches & vertical downspout.
            block(p, sx_gl0, sx_gl1, 1.30, 2.15, 0.25, 1.05, 'accent', -0.08)
            block(p, sx_gl0, sx_gl1, 1.48, 1.98, 0.40, 0.92, 'secondary', -0.04)
            p.prism(V(ox + side * 0.022, 0.12, -1.68), V(ox + side * 0.022, height - 0.10, -1.68), 0.026, 0.026, 4, 'metal', up=X)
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
            roof(p, cover, relief=False)
    elif front and not ruined:
        # The shop front is recessed with side returns from Z = .965. Keep the wear clear of them.
        side_wear(p, height, front, 0.92 if front == 'shop' else 1.75)


def side_wear(p, height, front, end):
    """Spalled render, quoins, a soot streak and a faded painted sign on both end walls.

    Each layer has its own offset from the wall, at least 1 cm, so overlapping layers never share a plane.
    """
    seed = len(front) * 13
    grime, sign, spall, soot, bands = 0.010, 0.016, 0.022, 0.028, 0.034
    for side in (-1, 1):
        toward = V(side, 0, 0)

        def face(z0, z1, y0, y1, region, shade=0.0, skew=0.0, lift=spall):
            lo, hi = -1.96, end - 0.04
            x = side * (3.0 + lift)
            pts = [(y0, z0), (y0, z1), (y1, z1 + skew), (y1, z0 + skew)]
            patch(p, [V(x, y, min(hi, max(lo, z))) for y, z in pts], region, toward, shade)

        for k, (z, y, w, h) in enumerate(((-1.2, 1.1, 0.9, 0.6), (0.5, 2.9, 0.7, 0.45), (-0.4, 4.3, 1.1, 0.5))):
            if y + h > height - 0.1:
                continue
            z += wob(seed + side + k, 0.3)
            face(z - w / 2, z + w / 2, y, y + h, 'secondary', -0.08, wob(seed + k, 0.15))
        # Quoins are thin stones proud of the render, with their own returns.
        for k in range(4):
            y = 0.7 + k * 1.15
            if y + 0.42 > height - 0.1:
                continue
            w = 0.34 if k % 2 else 0.22
            x0, x1 = sorted((side * 2.99, side * 3.04))
            block(p, x0, x1, y, y + 0.42, end - 0.06 - w, end - 0.06, 'primary', 0.06)
        face(-1.98, -1.62, 1.4, height - 0.1, 'secondary', -0.14, 0.12, soot)
        # The painted sign has faded to three bands.
        face(-1.4, 0.9, height - 1.75, height - 0.55, 'accent', -0.1, lift=sign)
        for y in (height - 1.45, height - 1.05):
            face(-1.15, 0.6, y, y + 0.16, 'secondary', 0.04, lift=bands)
        # Damp grime rises from the plinth.
        face(-1.98, end - 0.07, 0.64, 1.0, 'secondary', -0.16, 0.0, grime)
    # The back wall has a grime band, a soot run under the eaves and exposed brick.
    back = -2.012
    for x0, x1, y0, y1, region, shade in ((-2.98, 2.98, 0.64, 1.02, 'secondary', -0.16),
                                         (-0.6, 0.9, height - 0.9, height - 0.05, 'secondary', -0.22),
                                         (-2.3, -1.4, 1.6, 2.3, 'secondary', -0.06),
                                         (1.5, 2.2, 2.7, 3.15, 'secondary', -0.04)):
        patch(p, [V(x0, y0, back), V(x1, y0, back), V(x1, y1, back), V(x0, y1, back)], region, -Z, shade)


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
        # Band 3 is damp shingle. It uses the matte secondary region: the glossy metal region read as asphalt.
        for i, role in enumerate(('hair', 'primary', 'skin', 'secondary', 'skin', 'skin')):
            pts = [a[i], a[i + 1], b[i + 1], b[i]]
            for tri in (pts[:3], [pts[0], pts[2], pts[3]]):
                patch(p, tri, role, Y, (0.05 * j - 0.08) if i == 4 else 0)
    # Broad facets mark loose shingle below the bluff and drift on the sand.
    for x, z, w, h in ((-0.91, 0.84, 0.81, 0.37), (-0.32, 0.78, 0.55, 0.27), (1.74, 1.42, 0.46, 0.19)):
        scale = 0.63 if middle == 'beach' else 1
        p.box(
            (x, 0.25 + h * scale / 2, z),
            (w * scale, h * scale, w * 0.73 * scale),
            'secondary',
            corner=0.07,
            taper=0.63,
            right=V(0.94, 0, 0.34),
            ao=0.12,
        )
    rim = rows[0] + [r[-1] for r in rows[1:]] + rows[-1][-2::-1] + [r[0] for r in rows[-2:0:-1]]
    for a, b in zip(rim, rim[1:] + rim[:1]):
        patch(p, [a, b, V(b.x, 0, b.z), V(a.x, 0, a.z)], 'secondary', V((a.x + b.x) / 2, 0, (a.z + b.z) / 2))
    patch(p, [V(x, 0, z) for x, z in ((-3, -3), (3, -3), (3, 3), (-3, 3))], 'secondary', -Y)


ROAD_SEED = {'lane': 0, 'grade': 7, 'tee': 13, 'cross': 19, 'layby': 23, 'verge': 29}


def road(p, style, wear=0):
    """A dirt cart road. `wear` 0 is a used lane, 1 a muddy lane and 2 a shell-pocked lane."""
    seed = ROAD_SEED[style] + 37 * wear
    junction = style in ('tee', 'cross')

    def lift(z):
        return 0.9 * (z + 3) / 6 if style == 'grade' else 0

    def bay(z):
        return 0.78 * (1 - abs(z) / 3) if style == 'layby' else 0

    def at(x, z, dy=0.004):
        return V(x, 0.24 + lift(z) + dy, z)

    # Bands carry the wheel ruts through the grade and the passing bay. The inner rows wander.
    rows = []
    for n, z in enumerate((-3, -1.8, 0, 1.8, 3)):
        xs = [-3, -1.8, -1.04, -0.76, 0.76, 1.04, 1.8 + bay(z), 3]
        if abs(z) < 3:
            for k, s in ((1, 0.16), (2, 0.08), (3, 0.06), (4, 0.06), (5, 0.08), (6, 0.16)):
                xs[k] += wob(seed + n * 11 + k * 5, s)
        rows.append([V(x, 0.24 + lift(z), z) for x in xs])
    for j, (ra, rb) in enumerate(pairwise(rows)):
        for i, role in enumerate(('hair', 'skin', 'secondary', 'skin', 'secondary', 'skin', 'hair')):
            if 0 < j < 3 and ((i == 6 and junction) or (i == 0 and style == 'cross')):
                role = 'skin'
            # Flatten the rut tint at the junction.
            if 0 < j < 3 and junction and i in (2, 4):
                role = 'skin'
            shade = wob(seed + j * 7 + i * 3, 0.06) if role != 'hair' else 0
            patch(p, [ra[i], rb[i], rb[i + 1], ra[i + 1]], role, Y, shade)
        for index, outward in ((0, V(-1, 0, 0)), (-1, V(1, 0, 0))):
            c, d = ra[index], rb[index]
            patch(p, [c, d, V(d.x, 0, d.z), V(c.x, 0, c.z)], 'secondary', outward)
        for r, sign in ((ra, -1), (rb, 1)):
            if abs(r[0].z) == 3:
                for c, d in pairwise(r):
                    patch(p, [c, d, V(d.x, 0, d.z), V(c.x, 0, c.z)], 'secondary', V(0, 0, sign))
    patch(p, [V(x, 0, z) for x, z in ((-3, -3), (3, -3), (3, 3), (-3, 3))], 'secondary', -Y)
    # Subtle gravel/earth crown variation between the wheel ruts (no jarring green blocks).
    if not junction:
        for k, (z0, z1) in enumerate(((-2.6, -1.4), (-0.6, 0.7), (1.4, 2.5))):
            if wear == 2 and k == 1:
                continue
            w = 0.14 + wob(seed + k, 0.04)
            x = wob(seed + 3 * k, 0.08)
            patch(p, [at(x - w, z0 + 0.15), at(x + w * 0.5, z0), at(x + w, z1 - 0.2), at(x - w * 0.6, z1)], 'skin',
                  Y, -0.08)
    # Shallow muddy puddles sit softly inside the ruts.
    puddles = {0: ((-0.9, -1.5, 0.42), (0.9, 1.3, 0.46)),
               1: ((-0.9, -2.0, 0.50), (0.9, -0.4, 0.50), (-0.88, 1.5, 0.46)),
               2: ((-0.9, -2.2, 0.44), (0.9, 2.4, 0.40))}[wear]
    for k, (x, z, length) in enumerate(puddles):
        w = 0.11 + 0.02 * wear
        pts = [at(x + w * cos(a) * (1 + wob(seed + k * 6 + m, 0.2)), z + length / 2 * sin(a), 0.005)
               for m, a in enumerate(i * pi / 3 for i in range(6))]
        patch(p, pts, 'secondary', Y, -0.10)
    # Shell holes break the shelled lane. Spoil rims stand round dark water.
    if wear == 2:
        for k, (x, z, r) in enumerate(((0.3, -0.6, 0.62), (-1.6, 1.1, 0.48))):
            y = 0.24 + lift(z)
            p.lathe([(r * 1.5, y), (r * 1.18, y + 0.1), (r, y + 0.02)], 7, 'skin', center=(x, 0, z),
                    phase=k, ao=0.06)
            p.lathe([(r, y + 0.02)], 7, 'eye', center=(x, 0, z), phase=k, cap_end=True, ao=0.04)
    # Tufts soften the verges. Junction exits stay clear.
    for k in range(4 + 2 * wear):
        side = -1 if k % 2 == 0 else 1
        z = -2.5 + (k // 2) * (5.0 / max(1, (3 + 2 * wear) // 2)) + wob(seed + k, 0.25)
        if junction and abs(z) < 1.9 and (style == 'cross' or side > 0):
            z = 2.45 if z > 0 else -2.45
        x = side * (1.84 + (bay(z) if side > 0 else 0) + wob(seed + 5 * k, 0.06))
        p.box(at(x, z, 0.05), (0.5 + wob(seed + k * 3, 0.12), 0.16, 0.3), 'hair',
              right=V(cos(k * 1.3), 0, sin(k * 1.3) * 0.3).normalized(), taper=0.5, ao=wob(seed + k, 0.06))
    if style == 'verge':
        for z in (-2, 0, 2):
            p.box((2.47, 0.54, z), (0.32, 0.60, 0.32), 'skin', taper=0.70)
            block(p, 2.36, 2.58, 0.72, 0.79, z - 0.12, z + 0.12, 'metal')


def blades(p, x, y, z, w, seed=0, region='primary', cap=None):
    """A clump of six narrow grass blades that fan out from one root. The clump is `w` metres across."""
    for k in range(6):
        a = k * 2 * pi / 6 + seed * 0.7
        lean = V(cos(a) * 0.5, 1, sin(a) * 0.5).normalized()
        height = w * (0.7 + 0.3 * ((k + seed) % 3))
        if cap:
            height = min(height, cap)
        root = V(x + cos(a) * w * 0.12, y - 0.01, z + sin(a) * w * 0.12)
        side = V(-sin(a), 0, cos(a)) * w * 0.09
        tip = root + lean * height
        p.face([p.vert(root - side), p.vert(root + side), p.vert(tip)], region if k % 2 else 'hair',
               toward=V(cos(a), 0.3, sin(a)), ao=0.03 * (k % 3) - 0.02)
        p.face([p.vert(root + side), p.vert(root - side), p.vert(tip)], region, toward=V(-cos(a), 0.3, -sin(a)), ao=-0.06)


def meadow(p, grass=True):
    block(p, -3, 3, 0, 0.24, -3, 3, 'hair')
    if not grass:
        return
    for n, (x, z, width) in enumerate(((-0.9, 1, 0.68), (-0.52, 1.33, 0.51), (1.13, -1.1, 0.42), (1.9, 1.8, 0.4),
                                       (-2.1, -1.6, 0.46))):
        # Walk-on pasture: the blades stay under the 0.3 m knee probe of the route check.
        blades(p, x, 0.24, z, width, n, cap=0.27)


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
        # The weigh plate stands 5 mm above the sleeper tops.
        block(p, -1.46, 1.46, 0.17, 0.275, -1.96, 1.96, 'eye')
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
            p.box((x, 1.76, z), (1.80, 0.16, 1.80), 'primary', ao=0.08, taper=(0.86 if x * z > 0 else 0.8, 0.84))
    for side, x, z in [('W', -2.1, 0), ('E', 2.1, 0), ('S', 0, -2.1), ('N', 0, 2.1)]:
        if side in ports:
            continue
        w, d = (1.8, 2.40) if x else (2.40, 1.8)
        p.box((x, 1, z), (w, 1.52, d), 'secondary')
        inner = 1 if x + z > 0 else -1
        if x:
            spoil_crest(p, -1.2, 1.2, inner * 1.2, inner * 3, 1.76, int(x * 10) + len(ports), rows=3)
        else:
            spoil_crest(p, -1.2, 1.2, inner * 1.2, inner * 3, 1.76, int(z * 10) + 3 * len(ports), along_z=False, rows=3)
        # Boards line the exposed face. Stakes cross the board joints.
        # The boards stop 1 cm inside the wall ends. The stakes sit 5 mm deeper than the boards.
        inner = 1 if x + z > 0 else -1
        for level in range(3):
            y = 0.49 + level * 0.44
            if x:
                p.box((inner * 1.18, y, z), (0.06, 0.41, d - 0.02), 'secondary', ao=0.10 * (level + 1))
            else:
                p.box((x, y, inner * 1.18), (w - 0.02, 0.41, 0.06), 'secondary', ao=0.10 * (level + 1))
        for offset in (-0.94, 0.94):
            centre = (inner * 1.155, 1, offset) if x else (offset, 1, inner * 1.155)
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
        # The crates sink 5 mm into the floor. The first crate stands clear of the stake face.
        for x, z, h in ((-0.605, -1.25, 0.62), (-0.72, -0.44, 0.80), (0.64, -1.65, 0.52)):
            p.box((x, 0.235 + h / 2, z), (0.78, h, 0.74), 'skin')


def entry(key, label, draw, *args):
    def builder(part):
        draw(part, *args)

    builder.__name__ = 'prop_ww2_env_' + key
    return builder, label


ENVIRONMENT_PROPS = [
    entry('coast_cart_cut', 'Beach Cart Cut', shore_lane),
    entry('field_margin', 'Pasture Infill', meadow),
    entry('field_margin_plain', 'Pasture Infill Under Building', meadow, False),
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
    ('steep', 'Steep Dormer'),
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
