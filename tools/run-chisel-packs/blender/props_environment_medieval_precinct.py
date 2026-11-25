"""Market and priory bays. All dimensions are in metres.

Market ports are 4 m wide. Stack the gallery at 2.40 and the roof at
4.54. The corner opens east and north. The end wing opens south.
The cloister runs along X. Its garden face looks toward negative Z.
The chapel opens south. Its apse and roof share a 4 m wall plate at 3.60.
"""

from itertools import pairwise
from math import atan2, hypot

from mathutils import Matrix
from polykit import V, Y, Z
from props_environment_medieval import _beam, _block, _family, _wedge
from props_environment_medieval_finish import _section


def _along(a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]
    return Matrix.Translation(((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2)) @ Matrix.Rotation(
        -atan2(dz, dx), 4, "Y"
    )


def _market_plan(form, upper):
    # The cut corner gives the quay entrance a diagonal display front.
    if form == "crosshall":
        front = -2.4 if upper else -1.76
        return [(-2, -2), (-1.35, front), (1.35, front), (2, -2), (2, 2), (-2, 2)]
    if form == "corner":
        cut = 3.40 if upper else 2.00
        return [(-2, 2 - cut), (2 - cut, -2), (2, -2), (2, 2), (-2, 2)]
    return [(-2, -2), (2, -2), (2, 2), (-2, 2)]


def _ports(form):
    if form == "crosshall":
        return (3, 4, 5)
    return (2, 3) if form == "corner" else (0,)


def _market(p, form, upper):
    outline = _market_plan(form, upper)
    _wedge(p, [(x, 0.16 if upper else 0.045, z) for x, z in outline], "secondary" if upper else "primary")
    for i, a in enumerate(outline):
        b = outline[(i + 1) % len(outline)]
        if i in _ports(form):
            continue
        width = hypot(a[0] - b[0], a[1] - b[1])
        # The edge frame puts the room on the positive Z side of each wall.
        with p.placed(_along(a, b)):
            if upper:
                _block(p, 0, 0.09, 0.16, 2.14, width, 0.18, "skin")
                _block(p, 0, 0.09, 1.99, 2.14, width, 0.21, "secondary")
                for x in (-width * 0.41, width * 0.41):
                    _block(p, x, 0.07, 0.16, 2.02, 0.13, 0.20, "secondary")
                # A recessed leaded window: dark reveal, glass set back, a mullion and transom, shutters.
                ww = width * 0.42
                _block(p, 0, -0.012, 0.80, 1.69, ww + 0.10, 0.03, "secondary", cap_start=False)
                _block(p, 0, 0.03, 0.85, 1.64, ww, 0.04, "hair", ao=0.10)
                _block(p, 0, -0.075, 0.75, 0.85, width * 0.54, 0.16, "primary")
                _block(p, 0, -0.03, 0.85, 1.64, 0.06, 0.07, "metal")
                _block(p, 0, -0.03, 1.30, 1.36, ww, 0.07, "metal")
                for sign in (-1, 1):
                    _block(p, sign * (ww / 2 + 0.17), -0.05, 0.86, 1.66, 0.30, 0.04, "accent", ao=-0.04)
                    _block(p, sign * (ww / 2 + 0.17), -0.075, 1.20, 1.26, 0.26, 0.012, "secondary")
                for sign in (-1, 1):
                    _beam(p, (sign * 0.12, 0.21, 0.015), (sign * width * 0.39, 0.71, 0.015), 0.073)
            else:
                _block(p, 0, 0.13, 2.17, 2.40, width, 0.26, "secondary")
                for x in (-width * 0.43, width * 0.43):
                    _block(p, x, 0.13, 0, 0.35, 0.24, 0.26, "primary")
                    _block(p, x, 0.13, 0.35, 2.18, 0.17, 0.19, "secondary")
                if i == (1 if form == "crosshall" else 0 if form == "corner" else 2):
                    _block(p, 0, 0.19, 0.05, 0.87, width * 0.70, 0.38, "primary")
                    _block(p, 0, 0.20, 0.87, 0.96, width * 0.85, 0.52, "secondary")
                    for stripe in range(5):
                        xa = width * (stripe / 5 - 0.5) * 0.86
                        xb = xa + width * 0.86 / 5
                        p.loft(
                            [
                                [
                                    V(u, y, z)
                                    for y, z in ((2.24, 0.06), (1.94, -0.59), (1.79, -0.59), (2.14, 0.06))
                                ]
                                for u in (xa, xb)
                            ],
                            "skin" if stripe % 2 else "accent",
                            cap_start=True,
                            cap_end=True,
                        )
                    for x in (-width * 0.23, 0, width * 0.23):
                        p.lathe(
                            [(0.10, 0), (0.17, 0.13), (0.13, 0.29), (0.09, 0.32)],
                            7,
                            "accent",
                            center=(x, 0.96, 0.18),
                            cap_end=True,
                        )
                elif form == "end":
                    _block(p, 0, 0.13, 0, 2.18, width, 0.18, "skin")
                    _block(p, 0, 0.015, 0.86, 1.69, 1.62, 0.10, "hair")
                    _block(p, 0, -0.10, 0.83, 0.93, 1.78, 0.38, "primary")
                    for x in (-0.80, 0.80):
                        _block(p, x, -0.04, 0.96, 1.73, 0.28, 0.10, "secondary")
    if form == "corner" and not upper:
        for x, z in ((-1.48, -0.52), (-0.52, -1.48)):
            _beam(p, (x + 0.08, 1.86, z + 0.08), (x - 0.62, 2.40, z - 0.62), 0.11)


def _market_roof(p, form):
    outline = _market_plan(form, True)
    # The two valleys terminate at full ridge ports on the grid edges.
    for i, (x, z) in enumerate(outline):
        nx, nz = outline[(i + 1) % len(outline)]
        port = i in _ports(form)
        ridge = ((x + nx) / 2, 1.62 if port else 0.16, (z + nz) / 2)
        if port:
            p.prism((0, 1.62, 0), (ridge[0], 1.62, ridge[2]), 0.072, 0.072, 4, "primary")
        else:
            p.prism((x, 0.12, z), (nx, 0.12, nz), 0.07, 0.07, 4, "secondary")
        for edge in (((x, 0.16, z), ridge), (ridge, (nx, 0.16, nz))):
            _wedge(p, [*edge, (0, 1.62, 0)], "eye", bottom=0)
    if form == "crosshall":
        # A raised loading door carries the pulley above the exchange.
        _block(p, 0, -0.84, 1.04, 2.53, 1.30, 1.10, "skin")
        _block(p, 0, -1.41, 1.40, 2.49, 0.78, 0.10, "secondary")
        with p.placed(Matrix.Translation((0, 2.53, -0.84))):
            _section(p, [(-0.82, 0), (0.82, 0), (0, 0.88)], -0.77, 0.67, "eye")
        _block(p, 0, -1.57, 2.46, 2.61, 0.17, 0.99, "primary")
        p.prism((-0.11, 2.43, -1.97), (0.11, 2.43, -1.97), 0.13, 0.13, 8, "metal")
        _beam(p, (0, 2.40, -2.03), (0, 1.59, -2.03), 0.021, "secondary")
    if form == "end":
        _block(p, 0.84, 0.32, 0.68, 2.02, 0.53, 0.60, "primary")
        _block(p, 0.84, 0.32, 2.02, 2.18, 0.65, 0.72, "secondary")


def _pointed(p, width, spring, peak, top, depth):
    # Each half of the spandrel follows the broken arc to its crown.
    for side in (-1, 1):
        line = [
            (side * width / 2, spring),
            (side * width * 0.39, spring + 0.40 * (peak - spring)),
            (side * width * 0.22, spring + 0.72 * (peak - spring)),
            (0, peak),
        ]
        for a, b in pairwise(line):
            _section(p, [a, b, (b[0], top), (a[0], top)], -depth / 2, depth / 2, "skin")
            _section(
                p,
                [a, b, (b[0], b[1] + 0.13), (a[0], a[1] + 0.13)],
                -depth / 2 - 0.055,
                depth / 2 + 0.055,
                "primary",
            )


def _courses_on(p, z, toward, low, high, x0=-2.0, x1=2.0, count=5, seed=0):
    """One course of dressed blocks on a wall face at z. `toward` is +1 or -1 along Z."""
    step = (x1 - x0) / count
    for k in range(count):
        cx = x0 + step * (k + .5) + (.12 if (k + seed) % 2 else -.08) * 0
        p.plate(V(cx, (low + high) / 2, z), V(0, 0, toward), Y, step - .03, high - low - .03, .014, "skin",
                shrink=.94, ao=(.05, -.03, .02, -.05)[(k + seed) % 4])


def _cloister_wall(p, width):
    """Relief and weathering on the back wall of a cloister walk (faces at z = 1.16 and 1.38)."""
    _block(p, 0, 1.27, 1.96, 2.06, width, 0.30, "primary", ao=0.06)
    _courses_on(p, 1.16, -1, 1.20, 1.66, -width / 2, width / 2, round(width * 1.25), 1)
    _courses_on(p, 1.38, 1, 2.20, 2.70, -width / 2, width / 2, round(width * 1.25), 2)


def _pier(p, x, height, depth):
    for low, high, w, d in (
        (0, 0.24, 0.44, depth + 0.12),
        (0.24, height - 0.14, 0.32, depth),
        (height - 0.14, height, 0.44, depth + 0.12),
    ):
        _block(p, x, 0, low, high, w, d, "primary" if low == 0 else "skin")


def _cloister(p, gate):
    if gate:
        for side in (-1, 1):
            _block(p, side * 1.57, 0.49, 0, 3.68, 0.86, 1.78, "skin")
            _block(p, side * 1.57, 0.49, 0, 0.36, 0.86, 1.86, "primary")
        with p.placed(Matrix.Translation((0, 0, 0.49))):
            _pointed(p, 2.28, 1.90, 3.23, 3.68, 1.78)
        _block(p, 0, 0.49, 3.68, 3.86, 4, 1.94, "primary")
        with p.placed(Matrix.Translation((0, 3.86, 0))):
            _section(p, [(-1.98, 0), (1.98, 0), (0, 1.06)], -0.48, 1.46, "skin")
            for side in (-1, 1):
                _beam(p, (side * 2, 0, -0.49), (0, 1.06, -0.49), 0.10, "metal")
        _block(p, 0, -0.5, 4.01, 4.42, 0.29, 0.08, "accent")
    else:
        for x in (-1.84, 0, 1.84):
            _pier(p, x, 1.68, 0.36)
        for x in (-0.92, 0.92):
            with p.placed(Matrix.Translation((x, 0, 0))):
                _pointed(p, 1.54, 1.68, 2.46, 2.63, 0.36)
        _block(p, 0, 0, 2.46, 2.63, 4, 0.36, "skin")
        for x in (-1.84, 0, 1.84):
            _block(p, x, 0, 1.68, 2.53, 0.32, 0.36, "skin")
        _block(p, 0, 1.27, 0, 3.19, 4, 0.22, "skin")
        for x in (-1.75, 0, 1.75):
            _block(p, x, 1.40, 0, 2.77, 0.35, 0.38, "primary", taper=(0.70, 0.30))
        _block(p, 0, 1.39, 0.48, 0.62, 4, 0.12, "primary")
        _cloister_wall(p, 4)
        p.loft(
            [
                [V(x, y, z) for y, z in ((2.63, -0.28), (3.18, 1.38), (3.34, 1.38), (2.79, -0.28))]
                for x in (-2, 2)
            ],
            "eye",
            cap_start=True,
            cap_end=True,
        )


def _chapel(p, roof):
    polygon = [(-2, -2), (2, -2), (2, 0.75), (1.24, 2), (-1.24, 2), (-2, 0.75)]
    if roof:
        # A hollow roof: slopes, a fascia on each eave and an inner ceiling, open below.
        ridge = V(0, 2.58, -0.65)
        for i, (x, z) in enumerate(polygon):
            nx, nz = polygon[(i + 1) % len(polygon)]
            a, b = V(x, 0.17, z), V(nx, 0.17, nz)
            out = V((x + nx) / 2, 0, (z + nz) / 2 + 0.65)
            p.face([p.vert(v) for v in (a, b, ridge)], "eye", toward=out + V(0, 1.5, 0))
            p.face([p.vert(v) for v in (V(x, 0, z), V(nx, 0, nz), b, a)], "eye", ao=-0.06, toward=out)
        # A light plaster ceiling with ribs closes the choir under the roof.
        apex = V(0, 2.05, -0.65)
        for i, (x, z) in enumerate(polygon):
            nx, nz = polygon[(i + 1) % len(polygon)]
            tri = [V(x, 0.02, z), V(nx, 0.02, nz), apex]
            c = (tri[0] + tri[1] + tri[2]) / 3
            p.face([p.vert(v) for v in tri], "skin", ao=0.10 + 0.04 * (i % 2), toward=apex - c + V(0, -3, 0))
            p.prism((x * 0.97, 0.07, z * 0.97 - 0.02), apex - V(0, 0.06, 0), 0.06, 0.05, 4, "primary", up=Y)
        with p.placed(Matrix.Translation((0, 2.43, -0.65))):
            for x in (-0.30, 0.30):
                for z in (-0.30, 0.30):
                    _block(p, x, z, 0, 0.79, 0.12, 0.12, "primary")
            p.lathe([(0.56, 0.78), (0.56, 0.89), (0.065, 1.83)], 8, "metal", cap_start=True, cap_end=True)
            p.prism((0, 0.16, 0), (0, 0.53, 0), 0.23, 0.095, 8, "accent", up=Z)
        return
    for i, a in enumerate(polygon):
        b = polygon[(i + 1) % len(polygon)]
        width = hypot(b[0] - a[0], b[1] - a[1])
        with p.placed(_along(a, b)):
            if i == 0:
                for side in (-1, 1):
                    _block(p, side * 1.45, 0.13, 0, 3.60, 1.10, 0.26, "skin")
                with p.placed(Matrix.Translation((0, 0, 0.13))):
                    _pointed(p, 1.80, 1.95, 2.98, 3.60, 0.26)
            else:
                _block(p, 0, 0.12, 0, 3.60, width, 0.24, "skin")
                _block(p, 0, 0.12, 0, 0.43, width, 0.30, "primary")
                _section(
                    p,
                    [(-0.37, 1.04), (0.37, 1.04), (0.37, 2.34), (0, 2.94), (-0.37, 2.34)],
                    -0.036,
                    0.012,
                    "hair",
                )
                _block(p, 0, -0.048, 1.06, 2.79, 0.062, 0.052, "metal")
                _block(p, 0, -0.05, 2.02, 2.10, 0.73, 0.052, "metal")
                # The same light glows on the choir face, in a splayed stone reveal.
                inward = p._matrix.to_3x3() @ Z if p._matrix is not None else Z
                for z, region, h, base, top in ((0.245, "hair", 0.47, 0.94, 3.08), (0.25, "metal", 0.33, 1.06, 2.90)):
                    outline = [(-h, base), (h, base), (h, top - h * 1.6), (0, top), (-h, top - h * 1.6)]
                    p.face([p.vert(V(x, y, z)) for x, y in outline], region, ao=0.14 if region == "metal" else -0.02,
                           toward=inward)
                for x0, x1, y0, y1 in ((-0.02, 0.02, 1.06, 2.70), (-0.33, 0.33, 1.98, 2.02)):
                    p.face([p.vert(V(x, y, 0.256)) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))],
                           "secondary", toward=inward)
                _block(p, -width * 0.43, 0.02, 0, 2.64, 0.26, 0.50, "primary", taper=(0.78, 0.36))


def _short_walk(p):
    for x in (-0.84, 0.84):
        _pier(p, x, 1.68, 0.36)
        _block(p, x, 0, 1.68, 2.63, 0.32, 0.36, "skin")
    _pointed(p, 1.38, 1.68, 2.46, 2.63, 0.36)
    _block(p, 0, 1.27, 0, 3.19, 2, 0.22, "skin")
    _cloister_wall(p, 2)
    p.loft(
        [
            [V(x, y, z) for y, z in ((2.63, -0.28), (3.18, 1.38), (3.34, 1.38), (2.79, -0.28))]
            for x in (-1, 1)
        ],
        "eye",
        cap_start=True,
        cap_end=True,
    )


def _walk_corner(p):
    # The two high edges meet the outer garden walls.
    for x, z, w, d in ((0.72, 0, 0.22, 1.66), (-0.11, 0.72, 1.44, 0.22)):
        _block(p, x, z, 0, 3.19, w, d, "skin")
    _block(p, -0.63, -0.63, 0, 2.67, 0.30, 0.30, "skin")
    for edge in [((-0.83, -0.83), (0.83, -0.83), 2.79, 3.34), ((-0.83, -0.83), (-0.83, 0.83), 2.79, 3.34)]:
        a, b, low, high = edge
        rings = [
            [V(x, y - rise, z) for x, y, z in ((a[0], low, a[1]), (b[0], high, b[1]), (0.83, high, 0.83))]
            for rise in (0.16, 0)
        ]
        p.loft(rings, "eye", cap_start=True, cap_end=True)


def _lavabo(p):
    p.lathe(
        [
            (0.70, 0),
            (0.70, 0.15),
            (0.40, 0.22),
            (0.28, 0.71),
            (0.64, 0.82),
            (0.75, 0.98),
            (0.61, 1.0),
            (0.48, 0.86),
        ],
        8,
        "primary",
        cap_start=True,
        cap_end=True,
    )
    p.lathe([(0.52, 0.89), (0.53, 0.91)], 8, "hair", cap_end=True)
    p.prism((0, 0.91, 0), (0, 1.37, 0), 0.11, 0.08, 8, "metal", up=Z)


def _choir_stall(p):
    _block(p, 0, 0.22, 0, 1.40, 1.54, 0.14, "secondary")
    for x in (-0.70, 0.70):
        _block(p, x, 0, 0, 0.77, 0.15, 0.58, "primary")
        _block(p, x, 0, 0.77, 0.85, 0.20, 0.65, "secondary")
    _block(p, 0, -0.02, 0.41, 0.51, 1.40, 0.52, "primary")
    for x in (-0.46, 0, 0.46):
        _section(
            p,
            [(x - 0.19, 0.63), (x + 0.19, 0.63), (x + 0.19, 1.10), (x, 1.32), (x - 0.19, 1.10)],
            0.10,
            0.16,
            "primary",
        )


def _reredos(p):
    # A painted panel and two candle shelves stand behind the reader.
    _block(p, 0, 0, 0, 0.32, 1.80, 0.46, "primary")
    _section(
        p, [(-0.84, 0.32), (0.84, 0.32), (0.84, 2.02), (0, 2.67), (-0.84, 2.02)], -0.12, 0.12, "secondary"
    )
    _section(p, [(-0.69, 0.49), (0.69, 0.49), (0.69, 1.92), (0, 2.47), (-0.69, 1.92)], -0.15, -0.12, "hair")
    p.prism((0, 1.71, -0.15), (0, 1.71, -0.19), 0.33, 0.33, 8, "accent")
    for x in (-0.60, 0.60):
        _block(p, x, -0.16, 0.75, 0.86, 0.40, 0.38, "primary")
        p.lathe([(0.095, 0), (0.063, 0.06), (0.055, 0.27)], 8, "skin", center=(x, 0.86, -0.24), cap_end=True)
        p.prism((x, 1.13, -0.24), (x, 1.24, -0.24), 0.035, 0.004, 5, "accent", up=Z)


def _garth_tile(p):
    # Four stone fields surround a flush lozenge at the centre of the tile.
    _block(p, 0, 0, 0, 0.12, 2, 2, "primary")
    diamond = [(0, -0.52), (0.52, 0), (0, 0.52), (-0.52, 0)]
    _wedge(p, [(x, 0.14, z) for x, z in diamond], "hair", bottom=0.12)
    corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    for i, (x, z) in enumerate(corners):
        a, b = diamond[i - 1], diamond[i]
        nx, nz = corners[(i + 1) % 4]
        _wedge(p, [(u, 0.14, v) for u, v in [(x, z), a, b]], "skin", bottom=0.12)
        _wedge(p, [(u, 0.14, v) for u, v in [(x, z), b, (nx, nz)]], "skin", bottom=0.12)


def _reading_desk(p):
    for x in (-0.48, 0.48):
        _block(p, x, 0, 0, 0.14, 0.30, 0.75, "secondary")
        _block(p, x, 0, 0.14, 1.05, 0.17, 0.28, "primary")
    _block(p, 0, 0, 0.33, 0.45, 1.12, 0.17, "secondary")
    with p.placed(Matrix.Translation((0, 1.06, 0)) @ Matrix.Rotation(-0.25, 4, "X")):
        _block(p, 0, 0, 0, 0.12, 1.5, 0.90, "primary")
        for side in (-1, 1):
            _section(
                p,
                [(0, 0.14), (side * 0.51, 0.14), (side * 0.51, 0.21), (side * 0.13, 0.26), (0, 0.21)],
                -0.31,
                0.31,
                "skin",
            )
        _block(p, 0.23, -0.07, 0.245, 0.258, 0.055, 0.45, "accent")


def _terrace_wall(p):
    _block(p, 0, 0, 0, 0.94, 0.48, 2, "skin")
    _block(p, 0, 0, 0.94, 1.06, 0.58, 2, "primary")


def _bank_cheek(p, down):
    for index, z in enumerate((-0.75, -0.25, 0.25, 0.75)):
        h = 0.94 + (3 - index if down else index) / 3
        _block(p, 0, z, 0, h, 0.48, 0.50, "skin")
        _block(p, 0, z, h, h + 0.12, 0.58, 0.50, "primary")
    if down:
        # A stone chute discharges runoff at the low end.
        for z in (0.57, 0.91):
            _block(p, 0.38, z, 0.52, 0.78, 0.58, 0.12, "primary")
        _block(p, 0.38, 0.74, 0.48, 0.56, 0.58, 0.34, "hair")
    z = -0.77 if down else 0.77
    _block(p, 0, z, 0, 2.03, 0.68, 0.46, "skin", taper=0.83)


ENVIRONMENT_PROPS = (
    *_family(
        _market,
        [
            ("factor_corner", "Factor’s Diagonal Stall", "corner", False),
            ("factor_jetty", "Corner Jetty Gallery", "corner", True),
            ("factor_exchange", "Three Wing Exchange", "crosshall", False),
            ("factor_oriel", "Exchange Oriel", "crosshall", True),
            ("factor_store", "Potter’s Warehouse Wing", "end", False),
            ("factor_chamber", "Warehouse Upper Chamber", "end", True),
        ],
    ),
    *_family(
        _market_roof,
        [
            ("factor_valley", "Turning Valley Roof", "corner"),
            ("factor_saddle", "Three Ridge Saddle", "crosshall"),
            ("factor_hip", "Warehouse Hip and Chimney", "end"),
        ],
    ),
    *_family(
        _cloister,
        [
            ("priory_portal", "Pointed Procession Gate", True),
            ("priory_walk", "Twin Arch Cloister Walk", False),
        ],
    ),
    *_family(
        _chapel,
        [
            ("priory_apse", "Polygonal Choir and Lancets", False),
            ("priory_spire", "Choir Roof and Bell Turret", True),
        ],
    ),
    *_family(_short_walk, [("priory_bay", "Single Cloister Bay")]),
    *_family(_walk_corner, [("priory_elbow", "Cloister Hip Return")]),
    *_family(_lavabo, [("priory_lavabo", "Courtyard Washing Basin")]),
    *_family(_choir_stall, [("priory_stall", "Carved Choir Stall")]),
    *_family(_reredos, [("priory_reredos", "Painted Choir Screen and Candles")]),
    *_family(_garth_tile, [("priory_pavement", "Cloister Court Inlay")]),
    *_family(_reading_desk, [("priory_lectern", "Choir Lectern and Open Psalter")]),
    *_family(_terrace_wall, [("stair_cheek_level", "Level Terrace Abutment")]),
    *_family(
        _bank_cheek,
        [
            ("stair_cheek_up", "Ascending Stepped Revetment", False),
            ("stair_cheek_down", "Descending Stepped Revetment", True),
        ],
    ),
)
