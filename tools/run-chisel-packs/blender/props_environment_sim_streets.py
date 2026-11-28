"""Sim streets: service lanes, elevated interchange, street life, roadworks, signs and interior sets.

Units are metres. Front is +Z. The build moves each prop so that its bounding box is centred
on X and Z with its lowest point at Y = 0, so place a prop from its bounding box.

Service lanes. A lane is 2 m wide along X, like the Lockside lane rise. The asphalt is at
0.07 m and the curb tops at Z = +/-1 meet 0.158 m paving. The straight is 4 m long and the
loading bay is 2 m long. Both are symmetric, so the placement point is the tile centre.

Elevated interchange. Every deck has the viaduct deck section: the underside is at 0 m and the
asphalt is 0.6 m above it, so put a deck at Y = 2.428 for 3.028 m asphalt.
- The tee is 6.6 x 6.72 m and centred. The through road runs along X and the branch leaves to
  +Z. Through decks meet it at X = +/-3.3 (deck centres at X = +/-5.3). A branch deck turned
  by 90 degrees meets it at Z = 3.36 (deck centre at Z = 5.36).
- The curve turns 90 degrees on a 7.36 m centreline radius. Its bounding box is 10.72 m
  square. From the placement point, the arc centre is at (-5.36, -5.36). One end faces -Z at
  Z = -5.36 with its centreline at X = +2.0. The other end faces -X at X = -5.36 with its
  centreline at Z = +2.0.
- The gore deck is 8 m along X. The two-lane deck centreline is at Z = -2.0 from the
  placement point. Its +X end is a standard deck end. A slip lane splits off at -X, where its
  centreline is at Z = +3.31 from the placement point.
- The slip ramps are one-lane ramps, 8 m long and 4.1 m wide, centred on their lane. The high
  ramp rises from 1.549 m at -X to 3.028 m at +X. The low ramp rises from 0.07 m to 1.549 m.
Roadworks, vehicles and carts stand on the asphalt (0.07 m). A blade sign hangs from its
bracket: the wall plate is at Z = -0.42 from the placement point and the board faces +/-X.
Interior sets stand on a floor. Their backs are at -Z where they have a wall side.
"""

from math import atan2, cos, pi, sin, sqrt

from mathutils import Matrix
from polykit import V, X, Y, Z

CURB = 0.088


# ---- Shared helpers ---------------------------------------------------------------------

def _box(p, x0, x1, y0, y1, z0, z1, region, **options):
    x0, x1 = sorted((x0, x1))
    y0, y1 = sorted((y0, y1))
    z0, z1 = sorted((z0, z1))
    p.box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), region, **options)


def _post(p, x, z, y0, y1, r0, r1, n, region, **options):
    p.prism((x, y0, z), (x, y1, z), r0, r1, n, region, up=Z, **options)


def _flat(p, points, y, region, ao=0.1):
    """A flat polygon facing up, for road paint."""
    p.face([p.vert(V(x, y, z)) for x, z in points], region, toward=Y, ao=ao)


def _rot_y(angle):
    return Matrix.Rotation(angle, 4, 'Y')


def _at(x, y, z, angle=0.0):
    return Matrix.Translation((x, y, z)) @ Matrix.Rotation(angle, 4, 'Y')


def _sloped(p, x0, x1, z0, z1, bottom, top0, top1, region, *, caps=True, ao=0.0):
    """A block along X whose top rises from `top0` at x0 to `top1` at x1."""
    rings = [[V(x, bottom, z0), V(x, bottom, z1), V(x, top, z1), V(x, top, z0)]
             for x, top in ((x0, top0), (x1, top1))]
    p.loft(rings, region, cap_start=caps, cap_end=caps, ao=ao)


# ---- Service lanes ----------------------------------------------------------------------

def _lane(p, length):
    h = length / 2
    _box(p, -h, h, 0, 0.07, -0.86, 0.86, 'secondary', cap_start=False, ao=-0.12)
    for side in (-1, 1):
        # A dropped gutter and a granite curb meet the paving at 0.158 m.
        _box(p, -h, h, 0, 0.074, *sorted((side * 0.86, side * 0.72)), 'metal', cap_start=False, ao=-0.16)
        _box(p, -h, h, 0, 0.158, *sorted((side * 0.86, side * 1.0)), 'skin', cap_start=False, bevel=0.012)


def prop_sim_env_lane_straight(p):
    # A 4 m one-lane service road with edge lines and a gully on each side.
    _lane(p, 4)
    for side in (-1, 1):
        p.plate(V(0, 0.07, side * 0.62), Y, X, 0.07, 3.8, 0.005, 'accent', shrink=0.97, ao=0.08)
        p.plate(V(side * 1.2, 0.075, side * 0.79), Y, X, 0.13, 0.42, 0.006, 'secondary', shrink=0.9, ao=-0.2)
        for i in range(3):
            p.box((side * 1.2 + (i - 1) * 0.12, 0.078, side * 0.79), (0.04, 0.006, 0.1), 'metal', cap_start=False)
    for x in (-1.2, 1.2):
        p.plate(V(x, 0.07, 0), Y, X, 0.09, 0.8, 0.005, 'skin', shrink=0.95, ao=0.1)
    p.lathe([(0.3, 0.07), (0.3, 0.076)], 8, 'metal', center=(0.2, 0, 0.1), cap_end=True, ao=-0.06)
    p.lathe([(0.22, 0.076), (0.22, 0.079)], 8, 'secondary', center=(0.2, 0, 0.1), cap_start=False, cap_end=True)


def prop_sim_env_lane_loading(p):
    # A 2 m lane tile with a hatched loading box and a raised table edge.
    _lane(p, 2)
    _flat(p, [(-0.9, -0.66), (0.9, -0.66), (0.9, 0.66), (-0.9, 0.66)], 0.071, 'accent', ao=0.04)
    _flat(p, [(-0.8, -0.56), (0.8, -0.56), (0.8, 0.56), (-0.8, 0.56)], 0.072, 'secondary', ao=-0.06)
    for i in range(5):
        x = -0.72 + 0.36 * i
        _flat(p, [(x - 0.06, -0.56), (x + 0.06, -0.56), (x + 0.3, 0.56), (x + 0.18, 0.56)][:4], 0.073, 'accent', ao=0.06)
    p.plate(V(0, 0.074, 0), Y, X, 0.34, 1.0, 0.004, 'skin', shrink=0.95, ao=0.12)


# ---- Elevated interchange --------------------------------------------------------------

def _deck_profiles(sign):
    """Outer section of the viaduct deck on one side, as (offset, y) points. `sign` picks the side."""
    curb_parapet = [(3.36, 0.30), (2.85, 0.55), (2.85, 0.55 + CURB), (3.0, 0.55 + CURB),
                    (3.0, 1.72), (3.36, 1.72)]
    return [(sign * o, y) for o, y in curb_parapet]


def _sweep(p, path, profile, region, *, closed=True, caps=True, toward=None, ao=0.0):
    """Loft a cross-section along a path. Each path point is (x, z, angle of the outward normal)."""
    rings = []
    for x, z, a in path:
        n = V(cos(a), 0, sin(a))
        rings.append([V(x, 0, z) + n * o + Y * y for o, y in profile])
    p.loft(rings, region, closed=closed, cap_start=caps, cap_end=caps, toward=toward, ao=ao)


R_CURVE = 7.36


def prop_sim_env_viaduct_curve(p):
    # A 90 degree deck on a 7.36 m centreline radius. The arc centre is at the origin before the build
    # re-centres the prop. Rails stand on the parapet copings.
    n = 6
    path = [(R_CURVE * cos(a), R_CURVE * sin(a), a) for a in (pi / 2 * i / n for i in range(n + 1))]

    pts = path
    _sweep(p, pts, [(-3.3, 0.25), (3.3, 0.25), (3.3, 0.55), (-3.3, 0.55)], 'skin', ao=-0.08)
    _sweep(p, pts, [(-2.85, 0.6), (2.85, 0.6)], 'secondary', closed=False, caps=False, toward=Y, ao=-0.1)
    for side in (-1, 1):
        _sweep(p, pts, _deck_profiles(side), 'skin')
        _sweep(p, pts, [(side * 2.55, 0.602), (side * 2.65, 0.602)], 'skin', closed=False, caps=False,
               toward=Y, ao=0.06)
        _sweep(p, pts, [(side * 1.95, 0), (side * 2.25, 0), (side * 2.25, 0.25), (side * 1.95, 0.25)], 'skin',
               caps=True, ao=-0.16)
        _sweep(p, pts, [(side * 3.12, 2.08), (side * 3.2, 2.08), (side * 3.2, 2.14), (side * 3.12, 2.14)],
               'metal', caps=True)
        for i in range(0, n + 1, 2):
            x, z, a = pts[i]
            c = V(x, 0, z) + V(cos(a), 0, sin(a)) * side * 3.16
            _post(p, c.x, c.z, 1.72, 2.1, 0.03, 0.03, 4, 'metal', cap_start=False, cap_end=False)
    # The centre line is dashed.
    for i in range(n):
        a0, a1 = pi / 2 * (i + 0.2) / n, pi / 2 * (i + 0.8) / n
        pts2 = [(R_CURVE * cos(a), R_CURVE * sin(a), a) for a in (a0, a1)]
        _sweep(p, pts2, [(-0.06, 0.603), (0.06, 0.603)], 'skin', closed=False, caps=False, toward=Y, ao=0.12)


def _straight_deck(p, x0, x1, *, sides=(-1, 1), z=0.0):
    _box(p, x0, x1, 0.25, 0.55, z - 3.3, z + 3.3, 'skin', ao=-0.08)
    _box(p, x0, x1, 0.55, 0.6, z - 2.85, z + 2.85, 'secondary', ao=-0.1, cap_start=False)
    for gz in (-2.1, 0, 2.1):
        _box(p, x0, x1, 0, 0.25, z + gz - 0.28, z + gz + 0.28, 'skin', cap_start=False, ao=-0.16)
    for side in sides:
        rings = [[V(x, y, z + o) for o, y in _deck_profiles(side)] for x in (x0, x1)]
        p.loft(rings, 'skin', cap_start=True, cap_end=True)
        _box(p, x0, x1, 2.08, 2.14, *sorted((z + side * 3.12, z + side * 3.2)), 'metal')
        for x in (x0 + 0.5, (x0 + x1) / 2, x1 - 0.5):
            _box(p, x - 0.03, x + 0.03, 1.72, 2.08, *sorted((z + side * 3.13, z + side * 3.19)), 'metal',
                 cap_start=False, cap_end=False)


def prop_sim_env_viaduct_tee(p):
    # The through road runs along X. The branch leaves to +Z between two corner piers.
    _box(p, -3.3, 3.3, 0.25, 0.55, -3.3, 3.36, 'skin', ao=-0.08)
    _box(p, -3.3, 3.3, 0.55, 0.6, -2.85, 3.36, 'secondary', ao=-0.1, cap_start=False)
    for gz in (-2.1, 0, 2.1):
        _box(p, -3.3, 3.3, 0, 0.25, gz - 0.28, gz + 0.28, 'skin', cap_start=False, ao=-0.16)
    for gx in (-2.1, 2.1):
        _box(p, gx - 0.28, gx + 0.28, 0, 0.25, -3.0, 3.36, 'skin', cap_start=False, ao=-0.14)
    rings = [[V(x, y, o) for o, y in _deck_profiles(-1)] for x in (-3.3, 3.3)]
    p.loft(rings, 'skin', cap_start=True, cap_end=True)
    _box(p, -3.3, 3.3, 2.08, 2.14, -3.2, -3.12, 'metal')
    for x in (-2.6, -0.9, 0.9, 2.6):
        _box(p, x - 0.03, x + 0.03, 1.72, 2.08, -3.19, -3.13, 'metal', cap_start=False, cap_end=False)
    for side in (-1, 1):
        # A corner pier closes each parapet where the branch parapets turn away.
        _box(p, side * 2.85, side * 3.3, 0.55, 0.55 + CURB, 2.85, 3.36, 'skin', ao=0.02)
        _box(p, side * 3.0, side * 3.3, 0.55, 1.9, 3.0, 3.36, 'skin', ao=0.04)
        _box(p, side * 2.94, side * 3.3, 1.9, 2.0, 2.94, 3.36, 'metal')
        _box(p, side * 3.0, side * 3.3, 0.55, 0.55 + CURB, 2.85, 3.0, 'skin')
        # Stop line and a turn arrow on each approach.
        p.plate(V(side * 2.2, 0.602, -1.42), Y, Z, 0.12, 2.6, 0.005, 'skin', shrink=0.97, ao=0.1)
        _flat(p, [(side * 1.2 - 0.09, -1.95), (side * 1.2 + 0.09, -1.95), (side * 1.2 + 0.09, -0.9),
                  (side * 1.2 - 0.09, -0.9)], 0.604, 'skin', ao=0.1)
    _flat(p, [(-0.7, 0.2), (0.7, 0.2), (0.7, 0.32), (-0.7, 0.32)], 0.603, 'skin', ao=0.12)
    _flat(p, [(-0.06, 0.62), (0.06, 0.62), (0.06, 1.7), (-0.06, 1.7)], 0.603, 'skin', ao=0.12)
    _flat(p, [(-3.3, -0.06), (-1.1, -0.06), (-1.1, 0.06), (-3.3, 0.06)], 0.603, 'skin', ao=0.12)
    _flat(p, [(1.1, -0.06), (3.3, -0.06), (3.3, 0.06), (1.1, 0.06)], 0.603, 'skin', ao=0.12)


SLIP_Z = 5.31    # slip lane centreline from the two-lane deck centreline


def _plan(p, outline, y0, y1, region, *, ao=0.0, caps=(True, True)):
    """Extrude a convex XZ outline between two heights."""
    rings = [[V(x, y, z) for x, z in outline] for y in (y0, y1)]
    p.loft(rings, region, cap_start=caps[0], cap_end=caps[1], ao=ao)


def prop_sim_env_viaduct_gore(p):
    # An 8 m deck along X with its centreline at Z = 0 here. At -X a slip lane runs beside it behind a
    # twin barrier. Past the crash cushion the slip lane tapers into the deck, which leaves +X as a
    # standard two-lane deck.
    out0, out1 = SLIP_Z + 1.5, 2.85          # outer curb line at -X and at +X
    taper0, taper1 = -0.2, 4.0
    def edge(x):
        if x <= taper0:
            return out0
        return out0 + (out1 - out0) * (x - taper0) / (taper1 - taper0)
    _straight_deck(p, -4, 4, sides=(-1,))
    _plan(p, [(-4, 2.85), (4, 2.85), (taper1, 3.3), (taper0, SLIP_Z + 1.95), (-4, SLIP_Z + 1.95)], 0.25, 0.55, 'skin',
          ao=-0.08)
    _plan(p, [(-4, 2.85), (taper1, 2.85), (taper0, out0), (-4, out0)], 0.55, 0.6, 'secondary', ao=-0.1, caps=(False, True))
    _box(p, -4, taper0, 0, 0.25, 4.1, 6.5, 'skin', cap_start=False, ao=-0.16)
    # Outer curb and parapet: straight beside the barrier, then angled into the deck parapet.
    for (xa, xb) in ((-4, taper0), (taper0, taper1)):
        ea, eb = edge(xa), edge(xb)
        rings = [[V(x, y, e + o) for o, y in ((0, 0.55), (0, 0.55 + CURB), (0.15, 0.55 + CURB), (0.15, 1.72),
                                              (0.55, 1.72), (0.55, 0.3))] for x, e in ((xa, ea), (xb, eb))]
        p.loft(rings, 'skin', cap_start=xa == -4, cap_end=xb == taper1)
        rings = [[V(x, y, e + o) for o, y in ((0.27, 2.08), (0.35, 2.08), (0.35, 2.14), (0.27, 2.14))]
                 for x, e in ((xa, ea), (xb, eb))]
        p.loft(rings, 'metal', cap_start=True, cap_end=True)
    # The twin barrier runs from the split to the nose at X = -1.6.
    nose = -1.6
    _box(p, -4, nose, 0.55, 0.55 + CURB, 2.85, 3.81, 'skin')
    _box(p, -4, nose, 0.55, 1.72, 3.0, 3.66, 'skin', ao=0.02)
    _box(p, -4, nose, 1.72, 1.8, 2.96, 3.7, 'metal')
    p.lathe([(0.33, 0.6), (0.33, 1.3), (0.2, 1.42)], 6, 'accent', center=(nose + 0.1, 0, 3.33), cap_end=True, ao=0.1)
    for y in (0.78, 1.08):
        p.lathe([(0.335, y), (0.335, y + 0.12)], 6, 'secondary', center=(nose + 0.1, 0, 3.33), ao=-0.1)
    # Chevrons fill the gore between the lanes.
    for i in range(3):
        x = nose + 0.6 + 0.8 * i
        _flat(p, [(x, 2.9), (x + 0.16, 2.9), (x + 0.46, 3.33), (x + 0.3, 3.33)], 0.603, 'skin', ao=0.1)
        _flat(p, [(x + 0.3, 3.33), (x + 0.46, 3.33), (x + 0.16, 3.76), (x, 3.76)], 0.603, 'skin', ao=0.1)
    p.plate(V(-0.3, 0.603, 2.9), Y, X, 0.1, 2.6, 0.004, 'skin', shrink=0.97, ao=0.08)
    p.plate(V(-0.3, 0.603, 3.76), Y, X, 0.1, 2.6, 0.004, 'skin', shrink=0.97, ao=0.08)
    for x in (-2.5, 2.5):
        p.plate(V(x, 0.602, 0), Y, X, 0.12, 1.2, 0.005, 'skin', shrink=0.96, ao=0.12)
    # A gantry sign over the slip lane points down the ramp.
    gx = -3.4
    _post(p, gx, SLIP_Z + 1.84, 1.72, 5.4, 0.08, 0.07, 6, 'metal', cap_start=False)
    _box(p, gx - 0.06, gx + 0.06, 5.2, 5.32, 3.0, SLIP_Z + 1.9, 'metal')
    _box(p, gx - 0.1, gx + 0.02, 4.3, 5.2, 3.9, 6.7, 'accent', ao=0.06)
    # Drivers on the slip lane travel toward -X, so the arrow faces +X and points down to the ramp.
    p.face([p.vert(V(gx + 0.03, y, z)) for y, z in ((4.85, 4.6), (4.85, 6.0), (4.55, 5.3))], 'skin', toward=X, ao=0.14)
    p.face([p.vert(V(gx + 0.03, y, z)) for y, z in ((5.05, 5.22), (5.05, 5.38), (4.85, 5.38), (4.85, 5.22))],
           'skin', toward=X, ao=0.14)
    # The back face carries a border and a lane arrow for traffic that meets the gantry from the ramp.
    bx = gx - 0.101
    for y0, y1, z0, z1 in ((5.1, 5.16, 3.95, 6.65), (4.34, 4.4, 3.95, 6.65), (4.4, 5.1, 3.95, 4.01), (4.4, 5.1, 6.59, 6.65)):
        p.face([p.vert(V(bx, y, z)) for y, z in ((y0, z0), (y0, z1), (y1, z1), (y1, z0))], 'skin', toward=-X, ao=0.1)
    p.face([p.vert(V(bx, y, z)) for y, z in ((4.6, 4.6), (4.6, 6.0), (4.9, 5.3))], 'skin', toward=-X, ao=0.14)
    p.face([p.vert(V(bx, y, z)) for y, z in ((4.9, 5.22), (4.9, 5.38), (5.04, 5.38), (5.04, 5.22))], 'skin', toward=-X,
           ao=0.14)


def _slip_ramp(p, a0, a1):
    # A one-lane ramp along X. The carriageway is 3 m between the curbs.
    _sloped(p, -4, 4, -1.5, 1.5, 0, a0, a1, 'secondary', ao=-0.1)
    for side in (-1, 1):
        z0, z1 = sorted((side * 1.5, side * 1.65))
        _sloped(p, -4, 4, z0, z1, 0, a0 + CURB, a1 + CURB, 'metal', ao=-0.04)
        z0, z1 = sorted((side * 1.65, side * 1.95))
        _sloped(p, -4, 4, z0, z1, 0, a0 + CURB + 1.0, a1 + CURB + 1.0, 'skin')
        z0, z1 = sorted((side * 1.61, side * 2.05))
        _sloped(p, -4, 4, z0, z1, a0 + CURB + 1.0, a0 + CURB + 1.08, a1 + CURB + 1.08, 'metal', caps=False)
        for x in (-2, 2):
            top = a0 + (a1 - a0) * (x + 4) / 8 + CURB + 1.0
            z0, z1 = sorted((side * 1.95, side * 2.03))
            _sloped(p, x - 0.14, x + 0.14, z0, z1, 0, top - 0.02, top - 0.02, 'skin', ao=0.06)
        z0, z1 = sorted((side * 1.95, side * 1.99))
        _sloped(p, -4, 4, z0, z1, 0, 0.3, 0.3, 'primary', caps=False, ao=-0.1)
        # Recessed panels between the pilasters break up the long outer wall.
        zf = side * 1.954
        for u0, u1 in ((-3.86, -2.24), (-1.76, 1.76), (2.24, 3.86)):
            t0 = a0 + (a1 - a0) * (u0 + 4) / 8 + CURB + 1.0 - 0.32
            t1 = a0 + (a1 - a0) * (u1 + 4) / 8 + CURB + 1.0 - 0.32
            p.face([p.vert(V(u, y, zf)) for u, y in ((u0, 0.46), (u1, 0.46), (u1, t1), (u0, t0))], 'skin',
                   toward=Z * side, ao=-0.16)
    slope = (a1 - a0) / 8
    normal = V(-slope, 1, 0).normalized()
    along = V(1, slope, 0).normalized()
    for side in (-1, 1):
        y = (a0 + a1) / 2 + 0.002
        p.plate(V(0, y, side * 1.3), normal, along, 0.1, 8.0, 0.006, 'skin', shrink=0.99, ao=0.06)
    # One arrow on the lane points up the ramp.
    y = (a0 + a1) / 2 + 0.003
    with p.placed(Matrix.Translation((0, y, 0)) @ Matrix.Rotation(atan2(a1 - a0, 8), 4, 'Z')):
        _flat(p, [(-1.2, -0.08), (0.4, -0.08), (0.4, 0.08), (-1.2, 0.08)], 0, 'skin', ao=0.12)
        _flat(p, [(0.4, -0.26), (0.9, 0), (0.4, 0.26)], 0, 'skin', ao=0.12)


def prop_sim_env_slip_ramp_high(p):
    _slip_ramp(p, 1.549, 3.028)


def prop_sim_env_slip_ramp_low(p):
    _slip_ramp(p, 0.07, 1.549)


# ---- Street trees -----------------------------------------------------------------------

def _hash(*values):
    s = sin(sum(v * k for v, k in zip(values, (12.9898, 78.233, 37.719, 4.581))) + 0.5) * 43758.5453
    return s - int(s) if s >= 0 else s - int(s) + 1


def blob(p, c, rx, ry, rz, region, seed, *, n=6, heights=(-0.5, 0.05, 0.55), radii=(0.72, 1.0, 0.66),
         ao=0.0, jitter=0.34):
    """An irregular faceted foliage mass. Each ring point gets its own radius, so lobes differ."""
    cx, cy, cz = c
    phase = _hash(seed, 1) * 2 * pi
    rings = []
    for k, (h, f) in enumerate(zip(heights, radii)):
        ring = []
        for i in range(n):
            t = phase + 2 * pi * i / n
            j = 1 - jitter / 2 + jitter * _hash(seed, i, k)
            ring.append(V(cx + cos(t) * rx * f * j, cy + h * ry, cz + sin(t) * rz * f * j))
        rings.append(ring)
    lean = V((_hash(seed, 7) - 0.5) * rx * 0.3, 0, (_hash(seed, 8) - 0.5) * rz * 0.3)
    p.loft(rings, region, tip_start=V(cx, cy + ry * (min(heights) - 0.42), cz),
           tip_end=V(cx, cy + ry * (max(heights) + 0.45), cz) + lean, ao=ao)


def _up_for(a, b):
    d = [abs(b[i] - a[i]) for i in range(3)]
    return (X, Y, Z)[d.index(min(d))]


def limb(p, a, b, r0, r1, region='secondary', n=5):
    p.prism(a, b, r0, r1, n, region, up=_up_for(a, b), cap_start=False)


def trunk(p, height, r0, r1, region='secondary', n=6, x=0.0, z=0.0):
    p.lathe([(r0 * 1.35, 0.0), (r0, 0.22), (r1, height)], n, region, center=(x, 0, z), cap_start=False,
            cap_end=True)


def street_maple(p):
    # A broad crown of seven uneven lobes. The trunk forks at 2.1 m into three limbs and a side twig,
    # and the lobes leave gaps where the forks show.
    trunk(p, 2.15, 0.15, 0.11)
    for tip in ((-0.82, 3.05, 0.38), (0.78, 3.2, -0.32), (0.12, 3.55, 0.12)):
        limb(p, (0, 2.0, 0), tip, 0.1, 0.05)
    limb(p, (-0.42, 2.5, 0.2), (-0.38, 3.0, -0.78), 0.05, 0.03)
    limb(p, (0.4, 2.6, -0.17), (1.05, 2.95, 0.62), 0.05, 0.03)
    for i, (c, r, region, ao) in enumerate((
            ((0.05, 3.95, 0.0), (1.0, 0.72, 0.92), 'hair', 0.04),
            ((-1.02, 3.3, 0.48), (0.72, 0.56, 0.68), 'primary', -0.04),
            ((1.0, 3.42, -0.38), (0.68, 0.6, 0.72), 'hair', 0.0),
            ((0.38, 4.55, 0.5), (0.56, 0.48, 0.52), 'primary', 0.1),
            ((-0.5, 4.42, -0.6), (0.6, 0.5, 0.58), 'hair', 0.08),
            ((-0.36, 3.1, -1.02), (0.52, 0.42, 0.5), 'primary', -0.06),
            ((1.12, 3.05, 0.78), (0.44, 0.38, 0.42), 'hair', -0.02))):
        blob(p, c, *r, region, 11 + i, ao=ao)


def street_hornbeam(p):
    # Sculpted columnar urban shade tree with crisp geodesic faceted foliage puffs (Synty POLYGON City Pack bar).
    from polykit import faceted_foliage_cluster
    trunk(p, 2.35, 0.14, 0.095)
    limb(p, (0, 1.72, 0), (0.42, 2.48, 0.18), 0.06, 0.035)
    limb(p, (0, 1.88, 0), (-0.38, 2.72, -0.20), 0.06, 0.035)
    limb(p, (0, 2.15, 0), (0.16, 3.05, -0.30), 0.05, 0.030)
    faceted_foliage_cluster(
        p,
        [
            (0.0, 3.05, 0.02, 0.68, 0.94),
            (0.46, 2.72, 0.24, 0.48, 0.90),
            (-0.46, 3.35, -0.24, 0.50, 0.92),
            (0.32, 3.88, -0.22, 0.52, 0.94),
            (-0.26, 4.18, 0.28, 0.46, 0.92),
            (0.06, 4.72, 0.0, 0.48, 1.02),
            (-0.08, 5.22, -0.06, 0.32, 1.05),
        ],
        region='hair',
        crown_region='primary',
        under_region='hair',
        seed=31,
        n=6,
        jitter=0.22,
    )


def street_birch(p):
    # Three pale stems lean apart from one root. Small loose lobes hang along each stem.
    stems = (((0, 0, 0), (-0.42, 4.4, 0.22)), ((0.1, 0, 0.06), (0.62, 4.0, -0.12)), ((-0.04, 0, -0.08), (0.08, 4.9, -0.5)))
    p.lathe([(0.26, 0.0), (0.16, 0.24)], 6, 'skin', cap_start=False, cap_end=True)
    for (a, b) in stems:
        p.prism(a, b, 0.085, 0.04, 5, 'skin', up=_up_for(a, b), cap_start=False)
        for t in (0.32, 0.55):
            m = V(*a).lerp(V(*b), t)
            p.prism(m, m + V(0, 0.07, 0), 0.08 - 0.03 * t, 0.075 - 0.03 * t, 5, 'secondary', up=Z,
                    cap_start=False, cap_end=False)
    limb(p, (-0.27, 2.9, 0.15), (-0.95, 3.5, 0.5), 0.035, 0.02, 'skin')
    limb(p, (0.43, 2.8, -0.08), (1.0, 3.3, 0.3), 0.035, 0.02, 'skin')
    for i, (c, r, region) in enumerate((
            ((-0.52, 4.35, 0.3), (0.62, 0.72, 0.58), 'hair'),
            ((0.68, 3.95, -0.1), (0.58, 0.66, 0.6), 'primary'),
            ((0.12, 4.9, -0.48), (0.5, 0.62, 0.5), 'hair'),
            ((-0.98, 3.4, 0.52), (0.4, 0.46, 0.4), 'primary'),
            ((1.02, 3.2, 0.32), (0.38, 0.42, 0.36), 'hair'),
            ((-0.05, 3.55, -0.05), (0.42, 0.5, 0.42), 'primary'))):
        blob(p, c, *r, region, 51 + i, n=5, ao=0.04 * (i % 3) - 0.02)


def street_locust(p):
    # A low fork carries a wide flat crown in two layers, like a shade tree over a plaza.
    trunk(p, 1.55, 0.17, 0.13)
    for tip in ((-1.25, 2.85, 0.3), (1.2, 2.95, -0.25), (0.15, 3.0, 1.05), (-0.1, 3.1, -1.0)):
        limb(p, (0, 1.45, 0), tip, 0.11, 0.05)
    for i, (c, r, region, ao) in enumerate((
            ((-1.3, 3.0, 0.35), (1.0, 0.42, 0.9), 'hair', -0.04),
            ((1.25, 3.08, -0.3), (1.02, 0.44, 0.92), 'primary', -0.02),
            ((0.18, 3.12, 1.12), (0.9, 0.4, 0.78), 'hair', -0.04),
            ((-0.12, 3.15, -1.1), (0.88, 0.4, 0.76), 'primary', -0.06),
            ((0.1, 3.62, 0.05), (1.25, 0.46, 1.15), 'hair', 0.08),
            ((-0.55, 3.95, -0.4), (0.62, 0.34, 0.58), 'primary', 0.12))):
        blob(p, c, *r, region, 71 + i, heights=(-0.55, 0.0, 0.5), radii=(0.7, 1.0, 0.72), ao=ao)


def prop_sim_env_street_tree_birch(p):
    street_birch(p)


def prop_sim_env_street_tree_locust(p):
    street_locust(p)


# ---- Cars and vans ----------------------------------------------------------------------

def tire(p, x, z, r, w, side, n=10):
    """A beveled tire with a recessed 5-spoke alloy rim. `side` is -1 or 1. The outer tire face is at `x`."""
    if n <= 8:
        # Compact carts keep a lean wheel so small props stay well below their triangle cap.
        p.prism((x - side * w, r, z), (x, r, z), r, r, n, 'secondary', up=Y, cap_start=False)
        p.prism((x, r, z), (x + side * 0.02, r, z), r * 0.68, r * 0.58, 8, 'metal', up=Y, cap_start=False, phase=0.39)
        return
    # Lean 10-sided beveled tire carcass: inner tread shoulder -> outer tread shoulder -> outer bead.
    n = 10
    x_in = x - side * w
    b = min(w * 0.16, r * 0.14)
    profile = [
        (x_in, r * 0.90),
        (x_in + side * b, r),
        (x - side * b, r),
        (x, r * 0.92),
        (x, r * 0.66),
    ]
    angs = [2 * pi * i / n for i in range(n)]
    rings = [[V(px, r + rad * sin(a), z + rad * cos(a)) for a in angs] for px, rad in profile]
    if side < 0:
        rings = [list(reversed(ring)) for ring in rings]
    p.loft(rings, 'secondary', cap_start=False, cap_end=False, ao=-0.06)
    # Recessed alloy dish: outer silver lip -> deep dark brake cavity -> 5-spoke star -> lug cap.
    lip_x = x + side * 0.012
    dish_x = x - side * 0.040
    rim_prof = [
        (x, r * 0.66),
        (lip_x, r * 0.60),
        (dish_x, r * 0.50),
    ]
    rrings = [[V(px, r + rad * sin(a), z + rad * cos(a)) for a in angs] for px, rad in rim_prof]
    if side < 0:
        rrings = [list(reversed(ring)) for ring in rrings]
    p.loft(rrings, 'metal', cap_start=False, cap_end=False, ao=0.06)
    # Dark brake backing disc inside the dish.
    back_pts = [V(dish_x, r + r * 0.50 * sin(a), z + r * 0.50 * cos(a)) for a in angs]
    p.face([p.vert(v) for v in back_pts], 'secondary', toward=X * side, ao=-0.28)
    # Five sculpted alloy spokes bridging hub to rim lip.
    spoke_x = x - side * 0.012
    for i in range(5):
        a = 2 * pi * i / 5 + 0.2
        c, s = cos(a), sin(a)
        dir_v = V(0, s, c)
        mid = V(spoke_x, r, z) + dir_v * (r * 0.34)
        p.box(mid, (0.028, r * 0.42, r * 0.13), 'metal', right=X * side, up=dir_v, cap_start=False, ao=0.10)
    # Raised center lug hub.
    p.prism((dish_x, r, z), (x + side * 0.018, r, z), r * 0.18, r * 0.14, 6, 'metal', up=Y, cap_start=False, ao=0.08)


def wheel_arch(p, x, z, r, side, paint, y=None, well=True):
    """A dark recessed wheel well and a 3D beveled fender flare lip around a wheel near `x`."""
    yc = r if y is None else y
    n = 7
    angles = [i * pi / n for i in range(n + 1)]
    r_in = r + 0.055
    r_mid = r + 0.115
    r_out = r + 0.155
    if well:
        well_pts = [(z + (r + 0.068) * cos(a), yc + (r + 0.068) * sin(a)) for a in angles]
        p.face([p.vert(V(x + side * 0.004, h, u)) for u, h in well_pts], 'secondary', toward=X * side, ao=-0.34)
    # 3D beveled fender arch: flush at body -> proud crest -> inner lip return.
    body_ring = [V(x - side * 0.004, yc + r_out * sin(a), z + r_out * cos(a)) for a in angles]
    crest_ring = [V(x + side * 0.055, yc + r_mid * sin(a), z + r_mid * cos(a)) for a in angles]
    lip_ring = [V(x + side * 0.058, yc + r_in * sin(a), z + r_in * cos(a)) for a in angles]
    inner_ring = [V(x + side * 0.005, yc + r_in * sin(a), z + r_in * cos(a)) for a in angles]
    rings = [body_ring, crest_ring, lip_ring, inner_ring]
    if side < 0:
        rings = [list(reversed(rg)) for rg in rings]
    p.loft(rings, paint, closed=False, cap_start=True, cap_end=True, ao=0.04)


def _lens(p, center, normal, w, h, region, ao=0.0):
    """A flat lamp lens quad facing `normal`. It costs two triangles."""
    across = Y.cross(normal).normalized() * (w / 2)
    up = normal.cross(across).normalized() * (h / 2)
    p.face([p.vert(center + a + b) for a, b in ((-across, -up), (across, -up), (across, up), (-across, up))], region,
           toward=normal, ao=ao)


def _lerp_table(table, z, column):
    rows = sorted(table, key=lambda r: r[0])
    if z <= rows[0][0]:
        return rows[0][column]
    for a, b in zip(rows, rows[1:]):
        if a[0] <= z <= b[0]:
            t = (z - a[0]) / (b[0] - a[0]) if b[0] != a[0] else 0
            return a[column] + (b[column] - a[column]) * t
    return rows[-1][column]


def car(p, paint, body, cabin, *, wheels, pillars, lower=None, trim='metal', roof=None, lights=True,
        mirror_z=None, tail='hair', handles=True):
    """A sculpted low-poly vehicle with beveled rockers, character creases, framed glass, alloy wheels,
    wraparound multi-tone light clusters, louvered grille, bumpers and side mirrors."""
    # 10-point cross-section per station gives a tucked rocker skirt, crisp side character line,
    # beveled shoulder crease, and crowned hood/deck surface.
    rings = []
    for z, b, s, m, t, w in body:
        shoulder = m + (t - m) * 0.68
        rings.append([
            V(-w * 0.84, b, z),
            V(w * 0.84, b, z),
            V(w * 0.94, s, z),
            V(w * 1.00, m, z),
            V(w * 0.99, shoulder, z),
            V(w * 0.88, t, z),
            V(-w * 0.88, t, z),
            V(-w * 0.99, shoulder, z),
            V(-w * 1.00, m, z),
            V(-w * 0.94, s, z),
        ])
    p.loft(rings, paint, cap_start=True, cap_end=True)
    front, rear = body[0], body[-1]
    mid = [row for row in body if row[0] < front[0] - 0.2 and row[0] > rear[0] + 0.2]
    w_side = max(row[5] for row in body)
    sill = min(row[2] for row in mid)
    belt = min(row[3] for row in mid)
    top_mid = max(row[4] for row in mid)
    track, radius, width, *axles = wheels
    z_rock_f = max(axles) - radius - 0.14 if len(axles) >= 2 else mid[0][0] - 0.05
    z_rock_r = min(axles) + radius + 0.14 if len(axles) >= 2 else mid[-1][0] + 0.05
    for side in (-1, 1):
        x = side * (w_side + 0.002)
        # Sculpted rocker skirt & lower door trim between the wheel arches.
        if z_rock_f > z_rock_r + 0.2:
            skirt_reg = lower if lower else 'secondary'
            p.box((side * (w_side * 0.95), sill - 0.03, (z_rock_f + z_rock_r) / 2),
                  (0.08, 0.10, z_rock_f - z_rock_r), skirt_reg, ao=-0.10)
            # Subtle horizontal body-side rubbing strip instead of harsh vertical black stripe.
            strip_reg = lower if lower else paint
            p.box((side * (w_side + 0.012), sill + (belt - sill) * 0.55, (z_rock_f + z_rock_r) / 2),
                  (0.024, 0.055, z_rock_f - z_rock_r - 0.08), strip_reg, ao=-0.06 if not lower else -0.02)
        for az in axles:
            wheel_arch(p, x, az, radius, side, paint)
            tire(p, side * max(track, w_side + 0.016), az, radius, width, side, n=12)
    # Recessed glass house, beveled roof cap, and sculpted pillars.
    crings = [[V(-wb, yb, z), V(wb, yb, z), V(wt, yt, z), V(-wt, yt, z)] for z, yb, yt, wb, wt in cabin]
    p.loft(crings, 'eye', ao=0.10, cap_start=cabin[0][2] - cabin[0][1] > 0.02,
           cap_end=cabin[-1][2] - cabin[-1][1] > 0.02)
    if roof:
        z0, z1, y = roof
        wt = min(r[4] for r in cabin)
        # Beveled crown roof panel with subtle drip rails.
        p.box((0, y + 0.032, (z0 + z1) / 2), (wt * 2 + 0.08, 0.065, z0 - z1 + 0.04), paint,
              bevel=0.025, taper=(0.92, 0.95), ao=0.06)
        for side in (-1, 1):
            p.box((side * (wt - 0.04), y + 0.065, (z0 + z1) / 2), (0.035, 0.018, (z0 - z1) * 0.86),
                  'secondary', ao=-0.08)
    for side in (-1, 1):
        # Window beltline molding along the glass base.
        zc0, zc1 = cabin[0][0], cabin[-1][0]
        p.box((side * (cabin[1][3] + 0.014), cabin[1][1] + 0.015, (zc0 + zc1) / 2),
              (0.028, 0.035, abs(zc0 - zc1) * 0.92), 'secondary', ao=-0.12)
        for zb, zt, pw in pillars:
            yb = _lerp_table(cabin, zb, 1)
            yt = _lerp_table(cabin, zt, 2)
            xb = _lerp_table(cabin, zb, 3) + 0.018
            xt = _lerp_table(cabin, zt, 4) + 0.018
            # 3D angled pillar prism instead of flat paper quad.
            p0 = V(side * xb, yb, zb)
            p1 = V(side * xt, yt, zt)
            p.prism(p0, p1, pw * 0.52, pw * 0.46, 4, paint, up=Z, ao=0.02)
        if handles:
            zs = (z_rock_f + z_rock_r) / 2 if z_rock_f > z_rock_r + 0.2 else (mid[0][0] + mid[-1][0]) / 2
            for hz in (zs + 0.16, zs - 0.48):
                if z_rock_r < hz < z_rock_f:
                    p.box((side * (w_side + 0.018), top_mid - 0.12, hz), (0.035, 0.042, 0.15), trim, ao=0.08)
        if mirror_z is not None:
            yb = _lerp_table(cabin, mirror_z, 1)
            xb = _lerp_table(cabin, mirror_z, 3)
            # Angled stalk + beveled mirror cap + reflective back.
            p.prism((side * (xb - 0.01), yb + 0.03, mirror_z), (side * (xb + 0.12), yb + 0.09, mirror_z - 0.01),
                    0.022, 0.018, 4, 'secondary', up=Y)
            p.box((side * (xb + 0.16), yb + 0.10, mirror_z), (0.14, 0.095, 0.075), paint, bevel=0.015, taper=(0.82, 0.94))
            p.box((side * (xb + 0.17), yb + 0.10, mirror_z - 0.036), (0.10, 0.07, 0.012), 'metal', ao=0.14)
    if lights:
        zf, bf, sf, mf, tf, wf = front
        zr, br, sr, mr, tr, wr = rear
        lamp_y = (mf + tf) / 2
        lamp_h = max(0.11, (tf - mf) * 0.80)
        for side in (-1, 1):
            # Sculpted wraparound front headlight clusters: housing + bright white beam + corner indicator.
            wrap = V(side * 0.36, 0.04, 1).normalized()
            hx = side * wf * 0.64
            p.plate(V(hx, lamp_y, zf - 0.01), wrap, Y, wf * 0.56, lamp_h, 0.022, 'secondary', shrink=0.95)
            _lens(p, V(hx - side * 0.03, lamp_y + 0.004, zf - 0.008) + wrap * 0.024, wrap, wf * 0.34, lamp_h * 0.62, 'skin', 0.22)
            _lens(p, V(hx + side * wf * 0.18, lamp_y, zf - 0.024) + wrap * 0.024, wrap, wf * 0.14, lamp_h * 0.54, 'primary', 0.14)
            # Lower fog lamp recess in front bumper.
            p.box((side * wf * 0.66, bf + 0.08, zf + 0.08), (wf * 0.24, 0.065, 0.04), 'secondary', ao=-0.16)
            p.box((side * wf * 0.66, bf + 0.08, zf + 0.098), (wf * 0.16, 0.042, 0.012), 'skin', ao=0.18)
            # Sculpted multi-tone rear taillight clusters: housing + red brake + pale reverse bar.
            back = V(side * 0.30, 0, -1).normalized()
            ry = (mr + tr) / 2
            rh = max(0.10, (tr - mr) * 0.72)
            p.plate(V(side * wr * 0.64, ry, zr + 0.01), back, Y, wr * 0.54, rh, 0.022, 'secondary', shrink=0.95)
            _lens(p, V(side * wr * 0.64, ry + rh * 0.12, zr + 0.01) + back * 0.024, back, wr * 0.44, rh * 0.44, tail, 0.14)
            _lens(p, V(side * wr * 0.56, ry - rh * 0.20, zr + 0.01) + back * 0.024, back, wr * 0.28, rh * 0.20, 'skin', 0.16)
        # Recessed front grille with perimeter frame and 3 horizontal slats.
        p.plate(V(0, lamp_y - 0.012, zf - 0.004), Z, Y, wf * 0.72, lamp_h * 0.96, 0.018, 'secondary', shrink=0.90, ao=-0.18)
        for dy in (-lamp_h * 0.24, 0.0, lamp_h * 0.24):
            p.box((0, lamp_y - 0.012 + dy, zf + 0.015), (wf * 0.62, 0.018, 0.016), trim, ao=0.08)
        # Sculpted front bumper with lower air dam, chin spoiler, and license plate.
        p.box((0, bf + 0.075, zf + 0.035), (wf * 2.06, 0.17, 0.16), paint, bevel=0.025, taper=(0.96, 0.92))
        p.box((0, bf - 0.015, zf + 0.05), (wf * 1.92, 0.045, 0.12), 'secondary', ao=-0.18)
        p.box((0, bf + 0.045, zf + 0.105), (wf * 0.90, 0.065, 0.03), 'secondary', ao=-0.22)
        p.box((0, bf + 0.115, zf + 0.115), (0.34, 0.075, 0.014), 'skin', ao=0.14)
        # Sculpted rear bumper with lower diffuser, exhaust pipe, and license plate recess.
        p.box((0, br + 0.075, zr - 0.035), (wr * 2.06, 0.17, 0.16), paint, bevel=0.025, taper=(0.96, 0.92))
        p.box((0, br - 0.01, zr - 0.04), (wr * 1.84, 0.05, 0.10), 'secondary', ao=-0.18)
        p.prism((wr * 0.52, br - 0.015, zr - 0.02), (wr * 0.52, br - 0.015, zr - 0.13), 0.032, 0.032, 6, 'metal', up=Y)
        p.box((0, br + 0.21, zr - 0.018), (0.38, 0.10, 0.018), 'secondary', ao=-0.12)
        p.box((0, br + 0.21, zr - 0.028), (0.32, 0.075, 0.010), 'skin', ao=0.14)


SEDAN_BODY = [(2.04, 0.30, 0.40, 0.54, 0.68, 0.75), (1.84, 0.24, 0.36, 0.60, 0.80, 0.86), (1.05, 0.24, 0.35, 0.64, 0.88, 0.89),
              (0.52, 0.24, 0.35, 0.65, 0.93, 0.89), (-0.98, 0.24, 0.35, 0.65, 0.94, 0.89), (-1.62, 0.24, 0.35, 0.64, 0.91, 0.87),
              (-1.94, 0.28, 0.39, 0.62, 0.84, 0.83), (-2.04, 0.32, 0.44, 0.58, 0.72, 0.75)]
SEDAN_CABIN = [(0.58, 0.91, 0.91, 0.81, 0.75), (0.04, 0.92, 1.44, 0.81, 0.65), (-0.74, 0.93, 1.45, 0.81, 0.65),
               (-1.38, 0.91, 0.95, 0.79, 0.72)]


def faceted_sedan(p, paint, lower=None, trim='metal'):
    """A sculpted four-door saloon, 4.08 m long, with beveled shoulders, pillars, mirrors and alloy wheels."""
    car(p, paint, SEDAN_BODY, SEDAN_CABIN, wheels=(0.84, 0.33, 0.23, 1.30, -1.30),
        pillars=((0.52, 0.04, 0.085), (-0.34, -0.38, 0.09), (-1.30, -0.74, 0.11)), lower=lower, trim=trim,
        roof=(0.06, -0.76, 1.44), mirror_z=0.46)


def prop_sim_env_hatchback(p):
    body = [(1.86, 0.29, 0.40, 0.54, 0.68, 0.73), (1.66, 0.24, 0.35, 0.60, 0.80, 0.84), (0.95, 0.24, 0.34, 0.64, 0.87, 0.87),
            (0.46, 0.24, 0.34, 0.64, 0.91, 0.87), (-1.22, 0.24, 0.34, 0.65, 0.93, 0.87), (-1.72, 0.27, 0.38, 0.64, 0.92, 0.83),
            (-1.86, 0.32, 0.43, 0.60, 0.86, 0.76)]
    cabin = [(0.52, 0.90, 0.90, 0.80, 0.74), (-0.02, 0.91, 1.45, 0.80, 0.66), (-1.34, 0.92, 1.44, 0.80, 0.65),
             (-1.80, 0.88, 0.98, 0.76, 0.70)]
    car(p, 'accent', body, cabin, wheels=(0.82, 0.31, 0.21, 1.12, -1.20),
        pillars=((0.46, -0.02, 0.085), (-0.48, -0.54, 0.085), (-1.48, -1.32, 0.13)), roof=(0.0, -1.36, 1.45),
        mirror_z=0.42)
    # Tapered hatch roof spoiler + rear wiper.
    p.box((0, 1.46, -1.44), (1.22, 0.055, 0.18), 'secondary', bevel=0.015, taper=(0.94, 0.82))
    p.box((0.08, 1.02, -1.78), (0.34, 0.022, 0.022), 'secondary')


def prop_sim_env_suv(p):
    body = [(2.26, 0.40, 0.50, 0.68, 0.86, 0.82), (2.06, 0.36, 0.48, 0.74, 1.00, 0.92), (1.20, 0.36, 0.48, 0.78, 1.08, 0.95),
            (0.66, 0.36, 0.48, 0.78, 1.11, 0.95), (-1.58, 0.36, 0.48, 0.78, 1.13, 0.95), (-2.12, 0.38, 0.50, 0.76, 1.10, 0.91),
            (-2.26, 0.44, 0.56, 0.74, 1.04, 0.84)]
    cabin = [(0.70, 1.09, 1.09, 0.87, 0.81), (0.14, 1.10, 1.74, 0.87, 0.74), (-1.86, 1.11, 1.75, 0.87, 0.74),
             (-2.18, 1.08, 1.62, 0.83, 0.73)]
    car(p, 'accent', body, cabin, wheels=(0.89, 0.39, 0.27, 1.42, -1.42),
        pillars=((0.64, 0.14, 0.10), (-0.56, -0.62, 0.10), (-1.46, -1.50, 0.09), (-2.10, -1.86, 0.14)),
        lower='secondary', roof=(0.14, -1.88, 1.75), mirror_z=0.60)
    # Raised roof rails with crossbars + front skid bullbar.
    for side in (-1, 1):
        p.box((side * 0.64, 1.86, -0.88), (0.05, 0.055, 1.92), 'metal')
        for rz in (-0.05, -1.72):
            p.box((side * 0.64, 1.81, rz), (0.05, 0.08, 0.08), 'secondary')
    for rz in (-0.35, -1.40):
        p.box((0, 1.86, rz), (1.28, 0.032, 0.055), 'secondary')
    p.box((0, 0.44, 2.34), (1.16, 0.14, 0.10), 'metal', bevel=0.02)


def prop_sim_env_muscle_car(p):
    body = [(2.32, 0.26, 0.36, 0.48, 0.62, 0.78), (2.14, 0.22, 0.33, 0.56, 0.74, 0.90), (0.64, 0.22, 0.33, 0.60, 0.81, 0.93),
            (0.20, 0.22, 0.33, 0.60, 0.83, 0.93), (-1.48, 0.22, 0.33, 0.62, 0.86, 0.95), (-2.12, 0.25, 0.36, 0.62, 0.87, 0.92),
            (-2.32, 0.30, 0.42, 0.60, 0.82, 0.83)]
    cabin = [(0.26, 0.82, 0.82, 0.82, 0.76), (-0.28, 0.83, 1.24, 0.82, 0.64), (-0.96, 0.84, 1.24, 0.82, 0.64),
             (-1.88, 0.86, 0.88, 0.84, 0.77)]
    car(p, 'primary', body, cabin, wheels=(0.87, 0.34, 0.27, 1.42, -1.42),
        pillars=((0.20, -0.28, 0.085), (-1.32, -0.96, 0.20)), roof=(-0.26, -0.98, 1.24), mirror_z=0.14, tail='hair')
    # Sculpted hood power bulge scoop, twin racing stripes, and ducktail spoiler.
    p.box((0, 0.83, 1.15), (0.62, 0.10, 0.74), 'secondary', bevel=0.02, taper=(0.82, 0.96))
    for x in (-0.2, 0.2):
        p.plate(V(x, 0.79, 1.38), V(0, 1, 0.053), V(0, -0.053, 1), 0.14, 1.48, 0.006, 'skin', shrink=0.98, ao=0.10)
        p.plate(V(x, 1.31, -0.62), Y, Z, 0.14, 0.64, 0.006, 'skin', shrink=0.95, ao=0.10)
    p.box((0, 0.91, -2.18), (1.72, 0.085, 0.20), 'primary', bevel=0.015, taper=(0.98, 0.86))


def _cab(p, paint, length, half, roof, *, nose=0.52, z0=0.0, bottom=0.40):
    """A sculpted forward-control truck cab with beveled brow, raked windscreen, chrome grille,
    wraparound headlights, twin-stalk mirrors and recessed alloy wheels."""
    zb = z0 - length
    body = [(z0, bottom + 0.12, bottom + 0.22, 1.00, 1.14, half * 0.90),
            (z0 - 0.16, bottom, bottom + 0.16, 1.08, 1.26, half),
            (z0 - nose, bottom, bottom + 0.16, 1.10, 1.32, half),
            (zb, bottom, bottom + 0.16, 1.10, 1.32, half)]
    cabin = [(z0 - nose + 0.04, 1.30, 1.30, half - 0.06, half - 0.10),
             (z0 - nose - 0.44, 1.30, roof, half - 0.06, half - 0.12),
             (zb + 0.02, 1.30, roof, half - 0.06, half - 0.12)]
    car(p, paint, body, cabin, wheels=(half - 0.08, 0.42, 0.28, z0 - 0.66),
        pillars=((z0 - nose - 0.02, z0 - nose - 0.42, 0.10), (zb + 0.08, zb + 0.08, 0.10)),
        lights=False, mirror_z=None, handles=False)
    p.box((0, roof + 0.04, (z0 - nose - 0.42 + zb) / 2), ((half - 0.08) * 2 + 0.04, 0.08, length - nose - 0.36),
          paint, bevel=0.025, taper=(0.94, 0.96))
    # Visor brow + amber clearance markers above windscreen.
    p.box((0, roof + 0.02, z0 - nose - 0.32), ((half - 0.12) * 2, 0.06, 0.22), 'secondary', ao=-0.08)
    for mx in (-half * 0.62, 0, half * 0.62):
        p.box((mx, roof + 0.095, z0 - nose - 0.42), (0.09, 0.045, 0.06), 'accent', ao=0.18)
    for side in (-1, 1):
        # Twin-stalk commercial side mirrors + cab door grab handle + boarding step.
        mz = z0 - nose - 0.08
        for my in (1.42, 1.72):
            p.prism((side * (half - 0.04), my, mz), (side * (half + 0.14), my, mz + 0.04), 0.016, 0.016, 4, 'metal', up=Y)
        p.box((side * (half + 0.15), 1.58, mz + 0.05), (0.075, 0.36, 0.11), 'secondary', bevel=0.015)
        p.box((side * (half + 0.02), 1.06, zb + 0.28), (0.035, 0.12, 0.04), 'metal')
        p.box((side * (half - 0.04), bottom + 0.05, zb + 0.42), (0.14, 0.04, 0.42), 'metal', ao=-0.08)
        # Wraparound headlight + amber corner indicator.
        p.box((side * half * 0.66, 0.96, z0 + 0.005), (0.38, 0.18, 0.04), 'secondary')
        p.box((side * half * 0.60, 0.96, z0 + 0.025), (0.24, 0.13, 0.016), 'skin', ao=0.20)
        p.box((side * half * 0.82, 0.96, z0 + 0.020), (0.10, 0.13, 0.022), 'accent', ao=0.14)
    # Recessed slatted chrome grille & heavy commercial front bumper.
    p.box((0, 0.86, z0 + 0.004), (half * 1.18, 0.38, 0.04), 'secondary', ao=-0.16)
    for gy in (0.74, 0.86, 0.98):
        p.box((0, gy, z0 + 0.028), (half * 1.06, 0.032, 0.02), 'metal', ao=0.10)
    p.box((0, bottom + 0.09, z0 + 0.06), (half * 2.08, 0.18, 0.16), 'metal', bevel=0.02, taper=(0.97, 0.92))
    p.box((0, bottom + 0.09, z0 + 0.145), (0.36, 0.09, 0.015), 'skin', ao=0.12)


def prop_sim_env_box_truck(p):
    # A 6.4 m box truck with sculpted cab, aero roof fairing, ribbed aluminum cargo walls,
    # corner extrusions, under-ride bars, slatted roll-up rear door and recessed alloy wheels.
    _cab(p, 'skin', 1.8, 1.08, 2.28, z0=3.2)
    # Aero wind fairing bridging cab roof to cargo box.
    fair = [[V(-0.92, 2.34, 1.56), V(0.92, 2.34, 1.56), V(0.96, 2.40, 0.88), V(-0.96, 2.40, 0.88)],
            [V(-0.92, 2.38, 1.46), V(0.92, 2.38, 1.46), V(1.06, 3.32, 0.88), V(-1.06, 3.32, 0.88)]]
    p.loft(fair, 'skin', cap_start=True, cap_end=True, ao=0.04)
    # Chassis frame rails & fuel tank.
    p.box((0, 0.46, -0.6), (1.72, 0.16, 5.2), 'secondary', cap_start=False)
    p.prism((-0.92, 0.46, 0.55), (-0.92, 0.46, -0.35), 0.19, 0.19, 8, 'metal', up=Y)
    # Main ribbed cargo box.
    p.box((0, 1.98, -1.32), (2.34, 2.84, 4.36), 'primary', bevel=0.03)
    p.box((0, 0.50, -1.32), (2.28, 0.14, 4.34), 'secondary')
    # Aluminum perimeter frame rails along top and bottom edges of cargo box.
    for sy in (0.58, 3.38):
        p.box((0, sy, -1.32), (2.40, 0.09, 4.40), 'metal', ao=0.04)
    for side in (-1, 1):
        # Vertical stiffening ribs along the aluminum cargo walls.
        for rz in (0.62, -0.02, -0.66, -1.30, -1.94, -2.58, -3.22):
            p.box((side * 1.18, 1.98, rz), (0.036, 2.72, 0.065), 'primary', ao=-0.05)
        # Side livery stripe & rounded company badge.
        p.plate(V(side * 1.198, 2.24, -1.32), X * side, Y, 3.70, 0.74, 0.012, 'accent', shrink=0.98, ao=0.06)
        p.plate(V(side * 1.210, 2.24, -0.40), X * side, Y, 0.78, 0.78, 0.012, 'skin', corner=0.18, shrink=0.96, ao=0.10)
        # Side amber marker lights & tubular under-ride guard rail.
        for mz in (0.72, -3.32):
            p.box((side * 1.20, 3.38, mz), (0.04, 0.055, 0.10), 'accent', ao=0.16)
        p.box((side * 1.02, 0.36, -0.85), (0.06, 0.18, 1.70), 'metal', ao=-0.04)
        # Rear fender mudguard + recessed dual rear alloy wheels.
        wheel_arch(p, side * 1.06, -2.55, 0.42, side, 'secondary', well=False)
        tire(p, side * 1.08, -2.55, 0.42, 0.40, side, n=12)
    # Recessed rear roll-up door with horizontal slats, handle bar & taillight bar.
    p.box((0, 2.00, -3.49), (2.14, 2.60, 0.05), 'skin', ao=-0.04)
    for i in range(6):
        p.box((0, 0.95 + 0.40 * i, -3.52), (2.06, 0.032, 0.018), 'metal', ao=-0.08)
    p.box((0, 1.08, -3.54), (0.50, 0.045, 0.045), 'secondary')
    for side in (-1, 1):
        p.box((side * 0.90, 0.66, -3.53), (0.34, 0.12, 0.04), 'secondary')
        p.box((side * 0.94, 0.66, -3.55), (0.18, 0.085, 0.012), 'hair', ao=0.14)
        p.box((side * 0.78, 0.66, -3.55), (0.09, 0.085, 0.012), 'accent', ao=0.14)
    p.box((0, 0.44, -3.56), (2.18, 0.14, 0.16), 'metal', bevel=0.02)


def prop_sim_env_utility_truck(p):
    # A crew utility truck with sculpted cab, framed tool locker compartments, tubular ladder rack
    # carrying an aluminum extension ladder, rear step bumper, amber lightbar and alloy wheels.
    _cab(p, 'skin', 2.2, 1.0, 2.12, z0=2.75, bottom=0.36)
    p.box((0, 0.44, -0.4), (1.62, 0.14, 4.6), 'secondary', cap_start=False)
    p.box((0, 0.66, -1.7), (2.02, 0.12, 2.94), 'metal')
    for side in (-1, 1):
        # Tool locker side boxes with 3 framed doors & chrome latch handles per side.
        p.box((side * 0.80, 1.06, -1.7), (0.42, 0.72, 2.92), 'accent', bevel=0.02)
        p.box((side * 0.80, 1.43, -1.7), (0.44, 0.045, 2.94), 'metal', ao=0.06)
        for z in (-0.72, -1.70, -2.68):
            p.plate(V(side * 1.01, 1.06, z), X * side, Y, 0.84, 0.56, 0.016, 'secondary', shrink=0.96, ao=-0.08)
            p.plate(V(side * 1.026, 1.06, z), X * side, Y, 0.76, 0.48, 0.012, 'accent', shrink=0.96, ao=0.08)
            p.box((side * 1.045, 1.18, z), (0.025, 0.04, 0.12), 'metal', ao=0.12)
        # Tubular ladder rack uprights & rails.
        p.box((side * 0.78, 2.02, -1.52), (0.065, 0.065, 3.24), 'metal')
        for z in (-0.18, -1.52, -2.92):
            p.box((side * 0.78, 1.72, z), (0.06, 0.60, 0.06), 'metal', cap_start=False)
        # Rear wheel arch flare & recessed alloy wheel.
        wheel_arch(p, side * 0.98, -2.05, 0.40, side, 'accent', well=False)
        tire(p, side * 0.99, -2.05, 0.40, 0.26, side, n=12)
    for z in (-0.28, -1.52, -2.82):
        p.box((0, 2.06, z), (1.60, 0.045, 0.06), 'metal')
    # Aluminum extension ladder carried on the overhead rack.
    for lx in (-0.28, 0.28):
        p.box((lx, 2.13, -1.35), (0.05, 0.08, 3.50), 'skin', ao=0.08)
    for i in range(9):
        p.box((0, 2.13, -2.90 + 0.38 * i), (0.54, 0.032, 0.032), 'metal')
    # Rear headache screen behind cab, tailgate, taillights & step bumper.
    p.box((0, 1.72, -0.18), (1.56, 0.56, 0.04), 'secondary', ao=-0.10)
    p.box((0, 0.92, -3.14), (2.02, 0.48, 0.08), 'hair', bevel=0.015)
    for side in (-1, 1):
        p.box((side * 0.84, 0.92, -3.19), (0.18, 0.24, 0.03), 'secondary')
        p.box((side * 0.84, 0.96, -3.21), (0.14, 0.14, 0.012), 'hair', ao=0.14)
    p.box((0, 0.48, -3.22), (1.96, 0.14, 0.14), 'secondary', bevel=0.015)
    # Amber rooftop lightbar on the cab.
    p.box((0, 2.24, 0.90), (0.94, 0.06, 0.22), 'metal', cap_start=False)
    p.box((0, 2.31, 0.90), (0.86, 0.09, 0.18), 'accent', bevel=0.02, ao=0.22)


# ---- Street food ------------------------------------------------------------------------

def _umbrella(p, x, z, y, r, regions=('primary', 'skin'), n=8):
    hub = p.vert(V(x, y + 0.36, z))
    rim = [p.vert(V(x + r * cos(2 * pi * i / n), y, z + r * sin(2 * pi * i / n))) for i in range(n)]
    for i in range(n):
        p.face((rim[i], rim[(i + 1) % n], hub), regions[i % len(regions)], toward=Y, ao=0.06)
        p.face((rim[(i + 1) % n], rim[i], p.vert(V(x, y + 0.34, z))), 'secondary', toward=-Y, ao=-0.2)
    for i in range(0, n, 2):
        a0, a1 = 2 * pi * i / n, 2 * pi * (i + 1) / n
        pts = [V(x + r * cos(a), y - h, z + r * sin(a)) for a, h in ((a0, 0), (a1, 0), (a1, 0.1), (a0, 0.1))]
        p.face([p.vert(q) for q in pts], regions[0], toward=V(cos((a0 + a1) / 2), 0, sin((a0 + a1) / 2)))


def prop_sim_env_hotdog_cart(p):
    # A steel cart on two wheels with a striped parasol and a hot dog sign. The vendor stands at -Z.
    _box(p, -0.8, 0.8, 0.42, 1.0, -0.36, 0.36, 'metal', bevel=0.02)
    _box(p, -0.82, 0.82, 0.98, 1.02, -0.4, 0.4, 'skin')
    p.plate(V(0, 0.71, 0.36), Z, Y, 1.4, 0.4, 0.012, 'primary', shrink=0.96, ao=0.06)
    # The sign shows a sausage in a bun.
    c = V(0, 0.72, 0.385)
    p.plate(c - V(0, 0.04, 0), Z, Y, 0.62, 0.16, 0.03, 'accent', corner=0.07, shrink=0.9, ao=0.1)
    p.plate(c + V(0, 0.03, 0.02), Z, Y, 0.72, 0.09, 0.03, 'hair', corner=0.04, shrink=0.9, ao=0.06)
    _box(p, -0.66, -0.3, 1.02, 1.12, -0.3, 0.3, 'metal', bevel=0.01)
    for x, r in ((0.2, 'primary'), (0.34, 'accent')):
        p.lathe([(0.045, 1.02), (0.04, 1.2), (0.015, 1.24)], 6, r, center=(x, 0, 0.12), cap_end=True)
    _box(p, 0.05, 0.62, 1.02, 1.05, -0.32, -0.04, 'secondary')
    for side in (-1, 1):
        tire(p, side * 0.86, 0.0, 0.3, 0.07, side, n=8)
    _post(p, 0.7, -0.3, 0.0, 0.42, 0.03, 0.03, 4, 'metal', cap_start=False)
    _box(p, -0.95, -0.8, 0.88, 0.92, -0.32, 0.32, 'metal')
    _post(p, 0, 0, 1.02, 2.1, 0.025, 0.025, 4, 'metal', cap_start=False)
    _umbrella(p, 0, 0, 2.1, 1.0)


def prop_sim_env_coffee_cart(p):
    # A tricycle coffee cart with a box counter and an awning. The barista stands at -Z.
    _box(p, -0.6, 0.6, 0.5, 1.02, -0.4, 0.4, 'primary', bevel=0.02)
    _box(p, -0.64, 0.64, 1.0, 1.05, -0.44, 0.44, 'skin')
    p.plate(V(0, 0.76, 0.4), Z, Y, 1.0, 0.4, 0.012, 'skin', shrink=0.95, ao=0.04)
    p.lathe([(0.1, 0.62), (0.13, 0.86), (0.08, 0.9)], 6, 'secondary', center=(0, 0, 0.42), scale_z=0.25,
            cap_start=True, cap_end=True)
    p.box((-0.32, 1.25, -0.12), (0.34, 0.4, 0.3), 'metal', bevel=0.02)
    p.box((-0.32, 1.18, 0.05), (0.12, 0.05, 0.08), 'secondary')
    for x in (0.12, 0.24, 0.36):
        p.lathe([(0.035, 1.05), (0.045, 1.16)], 5, 'skin', center=(x, 0, 0.1), cap_end=True)
    for side in (-1, 1):
        tire(p, side * 0.68, -0.15, 0.28, 0.06, side, n=8)
    tire(p, 0.03, 0.82, 0.24, 0.06, 1, n=8)
    p.prism((0, 0.24, 0.82), (0, 0.6, 0.42), 0.025, 0.025, 4, 'metal')
    for x in (-0.58, 0.58):
        _post(p, x, -0.38, 1.05, 2.05, 0.02, 0.02, 4, 'metal', cap_start=False)
    p.box((0, 2.08, 0.0), (1.4, 0.06, 1.1), 'accent', up=V(0, 1, 0.25), taper=(1, 1))
    for i in range(5):
        p.box((-0.56 + 0.28 * i, 1.96, 0.52), (0.14, 0.16, 0.02), 'skin' if i % 2 else 'accent', ao=0.06)


# ---- Roadworks ----------------------------------------------------------------------------

def _cone(p, x, z, h=0.72, region='accent'):
    p.box((x, 0.02, z), (0.36, 0.04, 0.36), 'secondary', cap_start=False)
    p.lathe([(0.15, 0.04), (0.035, h)], 6, region, center=(x, 0, z), cap_end=True)
    p.lathe([(0.15 - 0.115 * 0.45, 0.04 + (h - 0.04) * 0.45), (0.15 - 0.115 * 0.62, 0.04 + (h - 0.04) * 0.62)], 6,
            'skin', center=(x, 0, z), ao=0.12)


def prop_sim_env_roadworks_trench(p):
    # A 3.6 x 1.2 m excavation in the carriageway. Timber shoring holds the walls and a new pipe
    # lies at the bottom. A spoil heap and a mesh fence stand around it.
    _box(p, -1.9, 1.9, 0, 0.012, -0.72, 0.72, 'primary', cap_start=False, ao=-0.06)
    _flat(p, [(-1.8, -0.6), (1.8, -0.6), (1.8, 0.6), (-1.8, 0.6)], 0.013, 'secondary', ao=-0.42)
    for z in (-0.6, 0.6):
        _box(p, -1.84, 1.84, 0.0, 0.1, z - 0.04, z + 0.04, 'primary', ao=0.04)
    for x in (-1.2, 0, 1.2):
        _box(p, x - 0.05, x + 0.05, 0.1, 0.16, -0.66, 0.66, 'primary', ao=0.08)
    p.prism((-1.7, 0.1, 0.1), (1.7, 0.1, 0.1), 0.1, 0.1, 6, 'skin', up=Y, ao=-0.04)
    p.lathe([(0.55, 0.0), (0.38, 0.3), (0.12, 0.46)], 6, 'primary', center=(1.2, 0, -1.25), scale_z=0.7,
            cap_start=False, cap_end=True, ao=-0.02)
    p.lathe([(0.4, 0.0), (0.22, 0.22)], 5, 'primary', center=(0.45, 0, -1.2), scale_z=0.8, cap_start=False,
            cap_end=True, ao=0.04)
    # The shovel leans on the heap.
    p.prism((1.0, 0.2, -0.95), (1.3, 1.05, -1.0), 0.02, 0.02, 4, 'metal', up=Z)
    p.box((0.95, 0.16, -0.94), (0.2, 0.26, 0.03), 'metal', up=V(0.33, 1, 0))
    # Mesh fence panels on feet along the open sides.
    # Open barrier rails on feet keep the pit in view.
    for z in (-0.95, 0.95):
        for y, region in ((0.98, 'accent'), (0.52, 'skin')):
            _box(p, -2.0, 2.0, y - 0.05, y + 0.05, z - 0.02, z + 0.02, region, cap_start=False, cap_end=False)
        for x in (-2.0, 0.72, 2.0):
            _box(p, x - 0.12, x + 0.12, 0, 0.08, z - 0.1, z + 0.1, 'accent')
    for x in (-2.0, 2.0):
        _box(p, x - 0.02, x + 0.02, 0.93, 1.03, -0.95, 0.95, 'accent', cap_start=False, cap_end=False)
    for x in (-2.0, 0.72, 2.0):
        for z in (-0.95, 0.95):
            _post(p, x, z, 0.06, 1.06, 0.02, 0.02, 4, 'metal', cap_start=False)
    _cone(p, 2.35, 0.0)


def prop_sim_env_road_plates(p):
    # Two tread plates bridge a closed trench. Ramped edges let wheels run over them.
    for x0, x1 in ((-1.5, 0.02), (0.02, 1.5)):
        rings = [[V(x, 0, -0.95), V(x, 0, 0.95), V(x, 0.03, 0.85), V(x, 0.03, -0.85)] for x in (x0, x1)]
        p.loft(rings, 'metal', cap_start=True, cap_end=True, ao=-0.04)
        for i in range(4):
            for j in range(3):
                x = x0 + 0.2 + i * (x1 - x0 - 0.4) / 3
                p.box((x, 0.032, -0.56 + 0.56 * j), (0.16, 0.006, 0.05), 'metal', up=V(0, 1, 0), right=V(1, 0, 1),
                      cap_start=False, ao=0.1)
    for x in (-1.6, 1.6):
        _box(p, x - 0.12, x + 0.12, 0, 0.012, -0.9, 0.9, 'primary', cap_start=False, ao=-0.1)
    for z in (-1.25, 1.25):
        _cone(p, 0, z)


def prop_sim_env_cone_line(p):
    # Six cones taper a lane closure along X, with a lamp on the lead cone.
    for i in range(6):
        _cone(p, -2.5 + i, -0.5 + 0.2 * i)
    p.box((-2.5, 0.76, -0.5), (0.12, 0.1, 0.06), 'hair', ao=0.2)


def prop_sim_env_work_barrier(p):
    # A 2 m chevron board on two A-frame feet and a roadworks sign on a tripod.
    for x in (-0.9, 0.9):
        for dz in (-0.28, 0.28):
            p.prism((x, 0, dz), (x, 1.0, 0), 0.025, 0.025, 4, 'metal', up=X)
        _box(p, x - 0.04, x + 0.04, 0.0, 0.04, -0.32, 0.32, 'secondary')
    _box(p, -1.0, 1.0, 0.68, 0.98, -0.02, 0.02, 'skin')
    for i in range(5):
        x = -0.95 + 0.4 * i
        p.face([p.vert(V(xx, y, 0.022)) for xx, y in ((x, 0.7), (x + 0.16, 0.7), (x + 0.32, 0.96), (x + 0.16, 0.96))],
               'primary', toward=Z, ao=0.06)
        p.face([p.vert(V(xx, y, -0.022)) for xx, y in ((x, 0.7), (x + 0.16, 0.7), (x + 0.32, 0.96), (x + 0.16, 0.96))],
               'primary', toward=-Z, ao=0.06)
    _box(p, -1.0, 1.0, 0.32, 0.4, -0.02, 0.02, 'primary')
    p.lathe([(0.07, 1.0), (0.07, 1.08)], 6, 'hair', center=(0.9, 0, 0), cap_end=True, ao=0.24)
    # The sign shows a worker with a shovel.
    sx, sz = 1.9, 0.0
    for a in (0, 2 * pi / 3, 4 * pi / 3):
        p.prism((sx + 0.32 * cos(a), 0, sz + 0.32 * sin(a)), (sx, 1.0, sz), 0.02, 0.02, 4, 'metal', up=Y)
    tri = [(sx - 0.42, 1.0), (sx + 0.42, 1.0), (sx, 1.72)]
    p.slab([V(x, y, sz + 0.02) for x, y in tri], 0.03, 'primary', normal=Z, shrink=1, back=True)
    p.slab([V(x * 0.8 + sx * 0.2, 1.04 + (y - 1.0) * 0.8, sz + 0.05) for x, y in tri], 0.006, 'skin', normal=Z,
           shrink=1)
    for pts, region in ((((sx - 0.08, 1.12), (sx + 0.0, 1.12), (sx + 0.02, 1.36), (sx - 0.1, 1.34)), 'secondary'),
                        (((sx + 0.12, 1.1), (sx + 0.24, 1.1), (sx + 0.24, 1.16), (sx + 0.12, 1.16)), 'secondary'),
                        (((sx + 0.04, 1.3), (sx + 0.2, 1.14), (sx + 0.22, 1.16), (sx + 0.06, 1.33)), 'secondary')):
        p.face([p.vert(V(x, y, sz + 0.06)) for x, y in pts], region, toward=Z)
    p.lathe([(0.05, 1.37), (0.05, 1.45)], 5, 'secondary', center=(sx - 0.04, 0, sz + 0.07), scale_z=0.1, cap_end=True)


# ---- Blade signs ---------------------------------------------------------------------------

def _blade(p, *, width=0.62, height=0.62):
    """A board in the YZ plane hung from a wall bracket. The wall is at Z = 0, the board faces +/-X."""
    z0, z1 = 0.2, 0.2 + width
    _box(p, -0.06, 0.06, height - 0.08, height + 0.24, 0, 0.03, 'metal')
    _box(p, -0.025, 0.025, height + 0.1, height + 0.15, 0.03, z1 + 0.02, 'metal')
    p.prism((0, height - 0.02, 0.03), (0, height + 0.11, z0 + 0.25), 0.015, 0.015, 4, 'metal', up=X)
    for z in (z0 + 0.06, z1 - 0.06):
        _box(p, -0.008, 0.008, height, height + 0.1, z - 0.008, z + 0.008, 'metal', cap_start=False, cap_end=False)
    _box(p, -0.035, 0.035, 0, height, z0, z1, 'primary', corner=0.012)
    for side in (-1, 1):
        p.plate(V(side * 0.035, height / 2, (z0 + z1) / 2), X * side, Y, width - 0.08, height - 0.08, 0.006, 'secondary',
                shrink=1, ao=-0.06)
    return V(0, height / 2, (z0 + z1) / 2)


def _glyph(p, c, shapes, depth=0.012):
    """Raised convex shapes on both faces. Each shape is (points as (u, v), region, extra depth)."""
    for side in (-1, 1):
        for pts, region, extra in shapes:
            outline = [V(side * 0.042, c.y + v, c.z - side * u) for u, v in pts]
            p.slab(outline, depth + extra, region, normal=X * side, shrink=0.94, ao=0.08)


def _ngon(cx, cy, r, n=6, phase=0.0, sy=1.0):
    return [(cx + r * cos(phase + 2 * pi * i / n), cy + sy * r * sin(phase + 2 * pi * i / n)) for i in range(n)]


def _bar(a, b, w):
    (x0, y0), (x1, y1) = a, b
    dx, dy = x1 - x0, y1 - y0
    length = sqrt(dx * dx + dy * dy)
    nx, ny = -dy / length * w / 2, dx / length * w / 2
    return [(x0 + nx, y0 + ny), (x0 - nx, y0 - ny), (x1 - nx, y1 - ny), (x1 + nx, y1 + ny)]


def _ring(cx, cy, r, w, n=6):
    """A ring as n bars, which keeps each shape convex."""
    pts = _ngon(cx, cy, r, n)
    return [(_bar(pts[i], pts[(i + 1) % n], w), 'skin', 0) for i in range(n)]


def prop_sim_env_blade_cup(p):
    c = _blade(p)
    _glyph(p, c, [([(-0.13, -0.11), (0.09, -0.11), (0.12, 0.1), (-0.16, 0.1)], 'skin', 0),
                  ([(-0.21, -0.16), (0.17, -0.16), (0.13, -0.12), (-0.17, -0.12)], 'skin', 0),
                  (_bar((-0.06, 0.14), (-0.02, 0.22), 0.035), 'accent', 0),
                  (_bar((0.03, 0.14), (0.07, 0.22), 0.035), 'accent', 0)]
           + _ring(0.15, 0.0, 0.065, 0.03))


def prop_sim_env_blade_scissors(p):
    c = _blade(p)
    _glyph(p, c, [(_bar((-0.08, -0.06), (0.12, 0.21), 0.045), 'skin', 0),
                  (_bar((0.08, -0.06), (-0.12, 0.21), 0.045), 'skin', 0.004),
                  (_ngon(0, 0.06, 0.025, 6), 'accent', 0.008)]
           + _ring(-0.12, -0.13, 0.065, 0.03) + _ring(0.12, -0.13, 0.065, 0.03))


def prop_sim_env_blade_cross(p):
    c = _blade(p)
    _glyph(p, c, [([(-0.06, -0.2), (0.06, -0.2), (0.06, 0.2), (-0.06, 0.2)], 'accent', 0),
                  ([(-0.2, -0.06), (0.2, -0.06), (0.2, 0.06), (-0.2, 0.06)], 'accent', 0),
                  (_ngon(0, 0, 0.24, 8, pi / 8), 'skin', -0.006)])


def prop_sim_env_blade_book(p):
    c = _blade(p)
    _glyph(p, c, [([(-0.22, -0.12), (-0.01, -0.16), (-0.01, 0.12), (-0.22, 0.16)], 'skin', 0),
                  ([(0.01, -0.16), (0.22, -0.12), (0.22, 0.16), (0.01, 0.12)], 'skin', 0),
                  ([(-0.02, -0.18), (0.02, -0.18), (0.02, 0.12), (-0.02, 0.12)], 'accent', 0.004)]
           + [(_bar((-0.18, v + 0.02), (-0.05, v), 0.018), 'accent', 0.003) for v in (0.06, -0.02, -0.1)]
           + [(_bar((0.05, v), (0.18, v + 0.02), 0.018), 'accent', 0.003) for v in (0.06, -0.02, -0.1)])


def prop_sim_env_blade_key(p):
    c = _blade(p)
    _glyph(p, c, _ring(-0.12, 0.05, 0.085, 0.04)
           + [([(-0.04, 0.025), (0.2, 0.025), (0.2, 0.075), (-0.04, 0.075)], 'skin', 0),
              ([(0.1, -0.06), (0.14, -0.06), (0.14, 0.03), (0.1, 0.03)], 'skin', 0),
              ([(0.16, -0.03), (0.2, -0.03), (0.2, 0.03), (0.16, 0.03)], 'skin', 0)])


def prop_sim_env_blade_shoe(p):
    c = _blade(p)
    _glyph(p, c, [([(-0.04, -0.1), (0.2, -0.1), (0.2, -0.03), (-0.04, 0.05)], 'skin', 0),
                  ([(-0.18, -0.1), (-0.04, -0.1), (-0.04, 0.16), (-0.18, 0.16)], 'skin', 0),
                  ([(-0.19, -0.15), (0.21, -0.15), (0.21, -0.1), (-0.19, -0.1)], 'accent', 0),
                  (_bar((-0.03, 0.02), (0.06, -0.02), 0.02), 'accent', 0.004),
                  (_bar((-0.03, 0.09), (-0.12, 0.09), 0.02), 'accent', 0.004)])


def prop_sim_env_blade_film(p):
    c = _blade(p)
    _glyph(p, c, [([(-0.17, -0.18), (0.17, -0.18), (0.17, 0.05), (-0.17, 0.05)], 'skin', 0),
                  ([(-0.17, 0.08), (0.17, 0.15), (0.17, 0.21), (-0.17, 0.14)], 'skin', 0),
                  ([(-0.12, 0.09), (-0.05, 0.105), (-0.09, 0.155), (-0.15, 0.142)], 'accent', 0.004),
                  ([(0.02, 0.12), (0.09, 0.135), (0.05, 0.185), (-0.01, 0.172)], 'accent', 0.004),
                  ([(-0.13, -0.02), (0.13, -0.02), (0.13, 0.0), (-0.13, 0.0)], 'accent', 0.004),
                  ([(-0.13, -0.1), (0.05, -0.1), (0.05, -0.08), (-0.13, -0.08)], 'accent', 0.004)])


# ---- Rooftop signs -------------------------------------------------------------------------

def _letter(p, x, strokes, y0=1.0, h=1.3, w=0.8, t=0.18, z=0.0):
    """Block letters from strokes in a 0..1 box. Each stroke is (u0, v0, u1, v1)."""
    for u0, v0, u1, v1 in strokes:
        _box(p, x + u0 * w, x + u1 * w, y0 + v0 * h, y0 + v1 * h, z - 0.08, z + 0.08, 'accent', ao=0.12)


LETTERS = {
    'H': ((0, 0, 0.24, 1), (0.76, 0, 1, 1), (0.24, 0.42, 0.76, 0.58)),
    'O': ((0, 0, 0.24, 1), (0.76, 0, 1, 1), (0.24, 0, 0.76, 0.17), (0.24, 0.83, 0.76, 1)),
    'T': ((0.38, 0, 0.62, 0.83), (0, 0.83, 1, 1)),
    'E': ((0, 0, 0.24, 1), (0.24, 0, 1, 0.17), (0.24, 0.42, 0.8, 0.58), (0.24, 0.83, 1, 1)),
    'L': ((0, 0, 0.24, 1), (0.24, 0, 1, 0.17)),
}


def prop_sim_env_rooftop_letters(p):
    # A steel frame on the roof carries a sign board with 1.3 m block letters on both faces, so the
    # word reads correctly from the street (+Z) and from behind (-Z).
    word = 'HOTEL'
    span = len(word) * 1.0
    x0 = -span / 2 + 0.1
    for x in (-span / 2 + 0.3, 0, span / 2 - 0.3):
        p.prism((x, 0, -0.7), (x, 2.4, -0.15), 0.04, 0.04, 4, 'metal', up=X)
        _post(p, x, -0.15, 0, 2.4, 0.05, 0.05, 4, 'metal', cap_start=False)
        _box(p, x - 0.12, x + 0.12, 0, 0.06, -0.8, 0.0, 'secondary')
    _box(p, -span / 2, span / 2, 0.92, 2.42, -0.11, -0.05, 'secondary', ao=-0.04)
    for face in (1, -1):
        z = -0.08 + face * 0.11
        for i, ch in enumerate(word):
            # From behind, the first letter is at the other end and each letter is mirrored.
            x = x0 + i * 1.0 if face > 0 else -(x0 + i * 1.0) - 0.8
            strokes = LETTERS[ch] if face > 0 else tuple((1 - u1, v0, 1 - u0, v1) for u0, v0, u1, v1 in LETTERS[ch])
            for u0, v0, u1, v1 in strokes:
                _box(p, x + u0 * 0.8, x + u1 * 0.8, 1.0 + v0 * 1.3, 1.0 + v1 * 1.3, z - 0.06, z + 0.06, 'accent',
                     ao=0.12)
    for i in range(6):
        x = -span / 2 + 0.2 + i * (span - 0.4) / 5
        p.box((x, 0.9, 0.1), (0.08, 0.06, 0.16), 'skin', ao=0.2)


def prop_sim_env_rooftop_disc(p):
    # A round logo on a lattice mast with a lit band below, facing +Z.
    for x in (-0.5, 0.5):
        for z in (-0.4, 0.4):
            p.prism((x, 0, z), (x * 0.4, 3.2, z * 0.4), 0.04, 0.03, 4, 'metal', up=X)
    for y in (1.0, 2.0):
        s = 1 - y / 3.2 * 0.6
        _box(p, -0.5 * s, 0.5 * s, y - 0.03, y + 0.03, -0.4 * s - 0.02, -0.4 * s + 0.02, 'metal')
        _box(p, -0.5 * s, 0.5 * s, y - 0.03, y + 0.03, 0.4 * s - 0.02, 0.4 * s + 0.02, 'metal')
    _box(p, -1.4, 1.4, 2.4, 3.0, -0.12, 0.12, 'secondary')
    _box(p, -1.3, 1.3, 2.5, 2.9, 0.12, 0.14, 'skin', ao=0.2)
    p.prism((0, 4.4, -0.1), (0, 4.4, 0.1), 1.25, 1.25, 12, 'primary', up=Y)
    p.prism((0, 4.4, 0.1), (0, 4.4, 0.14), 1.0, 1.0, 12, 'skin', up=Y, cap_start=False)
    for pts in ([(-0.5, 4.0), (0.0, 4.75), (0.5, 4.0)], [(-0.15, 4.0), (0.2, 4.45), (0.55, 4.0)]):
        p.face([p.vert(V(x, y, 0.145)) for x, y in pts], 'accent', toward=Z, ao=0.1)
    # The back carries the same logo, mirrored so it reads from behind, inside a steel rim with
    # bracing struts and two flood lamps on the lit band.
    p.prism((0, 4.4, -0.1), (0, 4.4, -0.14), 1.0, 1.0, 12, 'skin', up=Y, cap_start=False, ao=0.06)
    for pts in ([(0.5, 4.0), (0.0, 4.75), (-0.5, 4.0)], [(0.15, 4.0), (-0.2, 4.45), (-0.55, 4.0)]):
        p.face([p.vert(V(x, y, -0.145)) for x, y in pts], 'accent', toward=-Z, ao=0.1)
    for a in range(0, 12, 3):
        t = 2 * pi * (a + 0.5) / 12
        p.box((1.12 * cos(t), 4.4 + 1.12 * sin(t), -0.12), (0.2, 0.08, 0.08), 'metal', right=V(cos(t), sin(t), 0),
              up=V(-sin(t), cos(t), 0))
    for x in (-0.7, 0.7):
        p.prism((x * 0.4, 3.0, -0.16), (x, 3.7, -0.16), 0.03, 0.03, 4, 'metal', up=Z)
    for x in (-0.9, 0.9):
        p.prism((x, 3.0, 0.14), (x * 0.8, 3.18, 0.4), 0.02, 0.02, 4, 'metal', up=X)
        p.box((x * 0.8, 3.2, 0.42), (0.18, 0.1, 0.12), 'secondary', up=V(0, 0.6, -1), taper=(1.0, 0.7))
    for x in (-0.6, 0.0, 0.6):
        p.plate(V(x, 2.7, 0.145), Z, Y, 0.44, 0.14, 0.01, 'accent', shrink=0.9)


# ---- Interior sets ------------------------------------------------------------------------

def _chair(p, x, z, angle, seat='accent', frame='secondary'):
    with p.placed(_at(x, 0, z, angle)):
        _box(p, -0.23, 0.23, 0.42, 0.5, -0.22, 0.22, seat, bevel=0.02)
        _box(p, -0.22, 0.22, 0.56, 0.92, -0.25, -0.18, seat, ao=0.04)
        _post(p, 0, 0, 0.06, 0.42, 0.03, 0.03, 4, frame, cap_start=False)
        for a in (0, 2 * pi / 3, 4 * pi / 3):
            p.prism((0, 0.06, 0), (0.24 * cos(a), 0.02, 0.24 * sin(a)), 0.025, 0.02, 4, frame, up=Y, cap_start=False)


def _monitor(p, x, y, z, angle=0.0):
    with p.placed(_at(x, y, z, angle)):
        _box(p, -0.08, 0.08, 0, 0.02, -0.07, 0.07, 'secondary')
        _box(p, -0.02, 0.02, 0.02, 0.2, -0.03, 0.0, 'secondary', cap_start=False)
        _box(p, -0.28, 0.28, 0.16, 0.5, 0.0, 0.03, 'secondary')
        p.plate(V(0, 0.33, 0.03), Z, Y, 0.5, 0.29, 0.006, 'eye', shrink=1, ao=0.2)


def prop_sim_env_office_cubicles(p):
    # Two workstations face each other across a 1.2 m partition. Each desk has a screen, a chair
    # and a drawer pedestal. The pod fills a 2 x 3 m bay.
    for side in (-1, 1):
        zd = side * 0.42
        _box(p, -0.95, 0.95, 0.72, 0.76, zd - 0.36, zd + 0.36, 'primary', ao=0.06)
        for x in (-0.9, 0.9):
            _box(p, x - 0.03, x + 0.03, 0, 0.72, zd - 0.32, zd + 0.32, 'metal', cap_start=False)
        _box(p, 0.42, 0.82, 0, 0.66, zd - 0.3, zd + 0.3, 'metal', cap_start=False)
        for y in (0.22, 0.46):
            p.plate(V(0.62, y, zd + side * 0.3), Z * side, Y, 0.34, 0.18, 0.006, 'secondary', shrink=0.9)
        _monitor(p, -0.25, 0.76, side * 0.16, 0 if side > 0 else pi)
        _box(p, -0.65, -0.35, 0.76, 0.78, zd - 0.1, zd + 0.06, 'secondary')
        _chair(p, -0.2, side * 1.2, 0 if side < 0 else pi)
        p.box((0.6, 0.86, side * 0.3), (0.08, 0.2, 0.08), 'skin', ao=0.1)
    _box(p, -1.0, 1.0, 0, 1.3, -0.03, 0.03, 'accent', ao=-0.04)
    _box(p, -1.0, 1.0, 1.3, 1.34, -0.04, 0.04, 'metal')
    for x in (-1.0, 1.0):
        _box(p, x - 0.03, x + 0.03, 0, 1.34, -0.04, 0.04, 'metal')
    for side in (-1, 1):
        _box(p, -1.0, -0.97, 0, 1.3, *sorted((side * 0.04, side * 0.84)), 'accent', ao=-0.06)


def prop_sim_env_conference_table(p):
    # A 3 x 1.2 m table with six chairs and a speaker phone.
    p.box((0, 0.73, 0), (3.0, 0.05, 1.2), 'primary', corner=0.3, ao=0.06)
    for x in (-1.0, 1.0):
        _box(p, x - 0.2, x + 0.2, 0, 0.71, -0.06, 0.06, 'metal', cap_start=False)
        _box(p, x - 0.3, x + 0.3, 0, 0.03, -0.35, 0.35, 'metal', cap_start=False)
    for x in (-1.0, 0.0, 1.0):
        for side in (-1, 1):
            _chair(p, x + 0.1 * side, side * 0.92, 0 if side < 0 else pi)
    p.lathe([(0.14, 0.755), (0.1, 0.8)], 3, 'secondary', cap_end=True, phase=0.0)
    for x, z in ((-0.9, 0.3), (0.8, -0.25)):
        p.box((x, 0.762, z), (0.32, 0.012, 0.24), 'skin', right=V(1, 0, 0.3), ao=0.1)


def prop_sim_env_reception_desk(p):
    # A two-level desk 2.4 m wide. Visitors stand at +Z and staff sit behind it.
    _box(p, -1.2, 1.2, 0, 1.05, 0.0, 0.32, 'skin', ao=0.02)
    _box(p, -1.25, 1.25, 1.05, 1.1, -0.06, 0.4, 'primary', ao=0.06)
    _box(p, -1.2, 1.2, 0.08, 0.2, 0.32, 0.34, 'accent', ao=0.1)
    for x in (-0.8, 0, 0.8):
        p.plate(V(x, 0.6, 0.32), Z, Y, 0.7, 0.6, 0.01, 'skin', shrink=0.92, ao=-0.04)
    p.plate(V(0, 0.6, 0.335), Z, Y, 0.5, 0.34, 0.012, 'accent', corner=0.12, shrink=0.94, ao=0.12)
    _box(p, -1.2, 1.2, 0.72, 0.76, -0.62, 0.0, 'skin')
    for side in (-1, 1):
        _box(p, side * 1.2 - 0.04, side * 1.2 + 0.04, 0, 1.05, -0.62, 0.0, 'skin')
    _monitor(p, -0.4, 0.76, -0.3, pi)
    _chair(p, -0.4, -0.95, 0)
    p.lathe([(0.12, 1.1), (0.15, 1.32), (0.12, 1.34)], 6, 'primary', center=(0.85, 0, 0.12), cap_end=True)
    blob(p, (0.85, 1.6, 0.12), 0.26, 0.3, 0.26, 'hair', 91, n=5)
    p.box((0.4, 1.12, 0.12), (0.2, 0.04, 0.14), 'secondary')


def prop_sim_env_concourse_seats(p):
    # Two back-to-back rows of four linked seats on a steel beam.
    _box(p, -1.7, 1.7, 0.3, 0.36, -0.06, 0.06, 'metal')
    for x in (-1.5, 1.5):
        _box(p, x - 0.04, x + 0.04, 0, 0.3, -0.25, 0.25, 'metal', cap_start=False)
        _box(p, x - 0.08, x + 0.08, 0, 0.02, -0.35, 0.35, 'metal', cap_start=False)
    for side in (-1, 1):
        for i in range(4):
            x = -1.2 + 0.8 * i
            with p.placed(_at(x, 0, side * 0.32, 0 if side > 0 else pi)):
                _box(p, -0.27, 0.27, 0.4, 0.47, -0.22, 0.24, 'accent', bevel=0.015)
                p.box((0, 0.66, -0.24), (0.52, 0.42, 0.05), 'accent', up=V(0, 1, -0.18), ao=0.06)
                _box(p, -0.03, 0.03, 0.36, 0.4, -0.25, 0.1, 'metal')
            if i < 3:
                _box(p, x + 0.37, x + 0.43, 0.36, 0.64, side * 0.08, side * 0.52, 'metal')


def prop_sim_env_concourse_kiosk(p):
    # A 2.2 x 1.4 m newspaper and coffee kiosk. Customers stand at +Z.
    _box(p, -1.1, 1.1, 0, 1.0, -0.7, 0.4, 'primary', ao=0.02)
    _box(p, -1.15, 1.15, 1.0, 1.05, -0.74, 0.56, 'skin')
    for x in (-0.55, 0.55):
        p.plate(V(x, 0.55, 0.4), Z, Y, 0.95, 0.8, 0.01, 'primary', shrink=0.94, ao=0.06)
    for x in (-1.08, 1.08):
        _box(p, x - 0.04, x + 0.04, 1.05, 2.35, -0.66, -0.58, 'metal', cap_start=False)
        _box(p, x - 0.04, x + 0.04, 1.05, 2.35, 0.32, 0.4, 'metal', cap_start=False)
    _box(p, -1.2, 1.2, 2.35, 2.5, -0.8, 0.62, 'accent', ao=0.06)
    _box(p, -1.1, 1.1, 2.5, 2.8, 0.38, 0.46, 'secondary')
    for i, x in enumerate((-0.75, -0.25, 0.25, 0.75)):
        p.plate(V(x, 2.65, 0.46), Z, Y, 0.38, 0.2, 0.008, ('skin', 'hair', 'skin', 'accent')[i], shrink=0.92, ao=0.14)
    # Papers on the counter and a coffee machine at the back.
    for i, x in enumerate((-0.9, -0.62, -0.34)):
        p.box((x, 1.07, 0.3), (0.24, 0.03, 0.34), ('skin', 'hair', 'skin')[i], right=V(1, 0, 0.1))
    p.box((0.6, 1.3, -0.45), (0.5, 0.5, 0.4), 'metal', bevel=0.02)
    p.box((0.6, 1.16, -0.2), (0.2, 0.05, 0.1), 'secondary')
    for x in (0.1, 0.24):
        p.lathe([(0.04, 1.05), (0.05, 1.16)], 5, 'skin', center=(x, 0, 0.2), cap_end=True)
    _box(p, -1.1, 1.1, 1.6, 1.64, -0.74, -0.42, 'secondary')
    for i in range(5):
        p.box((-0.9 + 0.38 * i, 1.75, -0.6), (0.18, 0.22, 0.14), ('accent', 'skin', 'hair', 'primary', 'skin')[i])


def prop_sim_env_living_room(p):
    # A 3 x 3 m living room set: sofa, armchair, rug, low table, media unit and a floor lamp.
    # The sofa backs onto -Z. The media unit stands against the +Z wall.
    _box(p, -1.4, 1.4, 0, 0.012, -1.1, 0.9, 'primary', cap_start=False, ao=0.04)
    p.plate(V(0, 0.012, -0.1), Y, Z, 1.9, 1.3, 0.006, 'skin', shrink=0.96, ao=0.08)
    # Sofa.
    _box(p, -1.0, 1.0, 0.0, 0.42, -1.4, -0.6, 'accent', bevel=0.03)
    _box(p, -1.0, 1.0, 0.42, 0.86, -1.4, -1.2, 'accent', bevel=0.03, ao=0.04)
    for x in (-1.0, 1.0):
        _box(p, x - 0.12, x + 0.12, 0.0, 0.62, -1.4, -0.6, 'accent', bevel=0.03, ao=0.02)
    for x in (-0.44, 0.44):
        p.box((x, 0.47, -0.88), (0.82, 0.1, 0.54), 'accent', bevel=0.03, ao=0.1)
    p.box((0.6, 0.62, -1.08), (0.34, 0.3, 0.12), 'hair', corner=0.05, up=V(0, 1, 0.3))
    # Armchair.
    with p.placed(_at(-1.45, 0, 0.1, pi / 2)):
        _box(p, -0.42, 0.42, 0, 0.42, -0.42, 0.38, 'skin', bevel=0.03)
        _box(p, -0.42, 0.42, 0.42, 0.86, -0.42, -0.24, 'skin', bevel=0.03, ao=0.04)
        for x in (-0.42, 0.42):
            _box(p, x - 0.08, x + 0.08, 0, 0.6, -0.42, 0.38, 'skin', bevel=0.02)
    # Low table with a book and a mug.
    _box(p, -0.5, 0.5, 0.36, 0.4, -0.35, 0.15, 'primary', ao=0.08)
    for x in (-0.44, 0.44):
        _box(p, x - 0.03, x + 0.03, 0, 0.36, -0.3, 0.1, 'secondary', cap_start=False)
    p.box((-0.15, 0.42, -0.1), (0.24, 0.04, 0.18), 'hair')
    p.lathe([(0.04, 0.4), (0.04, 0.49)], 5, 'skin', center=(0.22, 0, -0.05), cap_end=True)
    # Media unit and screen.
    _box(p, -0.9, 0.9, 0, 0.48, 1.1, 1.5, 'primary', ao=0.02)
    for x in (-0.45, 0.45):
        p.plate(V(x, 0.24, 1.1), -Z, Y, 0.84, 0.4, 0.008, 'primary', shrink=0.92, ao=0.06)
    _box(p, -0.62, 0.62, 0.58, 1.3, 1.36, 1.42, 'secondary')
    p.plate(V(0, 0.94, 1.36), -Z, Y, 1.18, 0.66, 0.005, 'eye', shrink=1, ao=0.2)
    _box(p, -0.08, 0.08, 0.48, 0.58, 1.36, 1.44, 'secondary')
    # Floor lamp and a plant.
    _post(p, 1.2, -1.2, 0.02, 1.55, 0.02, 0.02, 4, 'metal', cap_start=False)
    p.lathe([(0.16, 0.0), (0.16, 0.03)], 6, 'metal', center=(1.2, 0, -1.2), cap_end=True)
    p.lathe([(0.12, 1.75), (0.2, 1.5)], 6, 'skin', center=(1.2, 0, -1.2), cap_start=True, cap_end=True, ao=0.24)
    # The plant stands beside the armchair, so the set leaves a doorway clear at its +X, +Z corner.
    p.lathe([(0.13, 0.0), (0.16, 0.34)], 6, 'secondary', center=(-1.45, 0, 1.2), cap_end=True)
    blob(p, (-1.45, 0.72, 1.2), 0.32, 0.42, 0.32, 'hair', 93, n=5)


def prop_sim_env_kitchen_run(p):
    # A 3 m galley run against a wall at -Z: base units, sink, hob and hood, wall units and a fridge.
    _box(p, -1.5, 0.8, 0, 0.1, -0.6, -0.04, 'secondary', cap_start=False)
    _box(p, -1.5, 0.8, 0.1, 0.86, -0.6, -0.02, 'skin', ao=0.02)
    _box(p, -1.52, 0.82, 0.86, 0.9, -0.62, 0.02, 'primary', ao=0.08)
    for i in range(4):
        x = -1.22 + 0.58 * i
        p.plate(V(x, 0.48, -0.02), Z, Y, 0.54, 0.7, 0.01, 'skin', shrink=0.94, ao=-0.02)
        p.box((x + 0.18, 0.74, 0.0), (0.12, 0.02, 0.02), 'metal')
    # Sink with a tap.
    _box(p, -1.1, -0.6, 0.86, 0.905, -0.5, -0.12, 'metal')
    _box(p, -1.04, -0.66, 0.88, 0.907, -0.44, -0.18, 'secondary', ao=-0.2)
    p.prism((-0.85, 0.9, -0.52), (-0.85, 1.12, -0.52), 0.015, 0.015, 4, 'metal', up=Z)
    p.prism((-0.85, 1.12, -0.52), (-0.85, 1.1, -0.36), 0.015, 0.012, 4, 'metal', up=Y)
    # Hob and hood.
    _box(p, 0.0, 0.6, 0.9, 0.91, -0.52, -0.1, 'secondary')
    for x, z in ((0.15, -0.2), (0.45, -0.2), (0.15, -0.42), (0.45, -0.42)):
        p.lathe([(0.08, 0.91), (0.08, 0.915)], 6, 'metal', center=(x, 0, z), cap_end=True)
    _box(p, -0.02, 0.62, 1.6, 1.72, -0.6, -0.12, 'metal', taper=(1, 0.6))
    _box(p, 0.16, 0.44, 1.72, 2.3, -0.6, -0.36, 'metal')
    # Wall units and a fridge.
    for x0, x1 in ((-1.5, -0.04), (0.64, 0.8)):
        _box(p, x0, x1, 1.45, 2.2, -0.6, -0.26, 'skin', ao=0.04)
    for x in (-1.14, -0.4):
        p.plate(V(x, 1.82, -0.26), Z, Y, 0.68, 0.7, 0.008, 'skin', shrink=0.94, ao=-0.02)
    _box(p, -1.5, -0.04, 1.36, 1.4, -0.6, -0.26, 'accent', ao=0.2)
    _box(p, 0.84, 1.5, 0, 1.9, -0.66, 0.02, 'metal', bevel=0.02)
    _box(p, 0.86, 1.48, 1.18, 1.2, 0.02, 0.03, 'secondary')
    for y0, y1 in ((0.2, 1.1), (1.3, 1.78)):
        p.box((0.92, (y0 + y1) / 2, 0.05), (0.03, y1 - y0, 0.04), 'secondary')
    p.box((-0.3, 0.98, -0.4), (0.18, 0.16, 0.18), 'hair', corner=0.04)
    p.lathe([(0.08, 0.9), (0.08, 1.06)], 6, 'primary', center=(0.3, 0, -0.32), cap_end=True)


ENVIRONMENT_PROPS = [
    (prop_sim_env_lane_straight, 'Service Lane Straight'),
    (prop_sim_env_lane_loading, 'Service Lane Loading Bay'),
    (prop_sim_env_viaduct_curve, 'Viaduct Curve'),
    (prop_sim_env_viaduct_tee, 'Viaduct Tee Junction'),
    (prop_sim_env_viaduct_gore, 'Viaduct Slip Lane Gore'),
    (prop_sim_env_slip_ramp_high, 'Slip Ramp Upper'),
    (prop_sim_env_slip_ramp_low, 'Slip Ramp Lower'),
    (prop_sim_env_street_tree_birch, 'Birch Street Tree'),
    (prop_sim_env_street_tree_locust, 'Shade Locust Tree'),
    (prop_sim_env_hatchback, 'Hatchback'),
    (prop_sim_env_suv, 'Sport Utility Vehicle'),
    (prop_sim_env_muscle_car, 'Muscle Car'),
    (prop_sim_env_box_truck, 'Box Truck'),
    (prop_sim_env_utility_truck, 'Utility Crew Truck'),
    (prop_sim_env_hotdog_cart, 'Hot Dog Cart'),
    (prop_sim_env_coffee_cart, 'Coffee Tricycle'),
    (prop_sim_env_roadworks_trench, 'Roadworks Trench'),
    (prop_sim_env_road_plates, 'Road Plates'),
    (prop_sim_env_cone_line, 'Traffic Cone Taper'),
    (prop_sim_env_work_barrier, 'Chevron Work Barrier'),
    (prop_sim_env_blade_cup, 'Cafe Blade Sign'),
    (prop_sim_env_blade_scissors, 'Salon Blade Sign'),
    (prop_sim_env_blade_cross, 'Pharmacy Blade Sign'),
    (prop_sim_env_blade_book, 'Bookshop Blade Sign'),
    (prop_sim_env_blade_key, 'Locksmith Blade Sign'),
    (prop_sim_env_blade_shoe, 'Shoe Shop Blade Sign'),
    (prop_sim_env_blade_film, 'Cinema Blade Sign'),
    (prop_sim_env_rooftop_letters, 'Rooftop Letter Sign'),
    (prop_sim_env_rooftop_disc, 'Rooftop Logo Sign'),
    (prop_sim_env_office_cubicles, 'Office Cubicle Pod'),
    (prop_sim_env_conference_table, 'Conference Table'),
    (prop_sim_env_reception_desk, 'Reception Desk'),
    (prop_sim_env_concourse_seats, 'Concourse Seating'),
    (prop_sim_env_concourse_kiosk, 'Concourse Kiosk'),
    (prop_sim_env_living_room, 'Living Room Set'),
    (prop_sim_env_kitchen_run, 'Kitchen Run'),
]
