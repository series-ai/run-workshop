"""Sim civic quarter: raised roads, parking, landmarks, storefronts and interior finish.

Units are metres. Front is +Z. The build moves each prop so that its bounding box is centred
on X and Z with its lowest point at Y = 0, so place a prop from its bounding box.

Raised roads. The avenue carriageway is 5.7 m between the curb faces. The asphalt of the lower
ramp rises from 0.07 m at -X to 1.549 m at +X over 8 m. The upper ramp continues from 1.549 m
to 3.028 m. Both ramps are solid to the ground and have retaining walls with parapets.
The viaduct deck is 4 m long along X. Its asphalt is 0.6 m above its underside: put it at
Y = 2.428 to meet the upper ramp. Its curbs are then level with an upper storey floor (3.116 m).
The viaduct pier carries the deck underside at 2.428 m.
The retaining wall and the tunnel portal hold a terrace at 3.116 m. Their outer face looks to +Z.

Parking. A lot tile is 4 x 8 m with two stalls at -Z and the aisle at +Z. A garage bay is 6 m
square. Its floor is level with the sidewalk (0.158 m). Stack bays at Y = 2.958 * n.
The garage roof is the top deck of the stack.

Landmarks. The round tower has a 6 m diameter. Its lobby is 2.8 m high and each storey is
2.958 m high. The civic hall body is 12 x 9.5 m. Its portico stands against the body front.

Storefronts are 2 m bays of the brick family. They are 2.8 m high and join at X = +/-1.
Interior linings are 2 m bays. Stand a lining against the inner face of a wall. Hang a
ceiling tile so that its plaster soffit is 2.75 m above the floor.
"""

from math import cos, pi, sin

from polykit import V, X, Y, Z
from props_environment_sim_streets import blob

P = 2.958
GROUND = 2.8
DECK_ASPHALT = 3.028
RAMP_MID = 1.549
CURB = 0.088


def _box(p, x0, x1, y0, y1, z0, z1, region, **options):
    x0, x1 = sorted((x0, x1))
    y0, y1 = sorted((y0, y1))
    z0, z1 = sorted((z0, z1))
    p.box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), region, **options)


def _sloped(p, x0, x1, z0, z1, bottom, top0, top1, region, *, caps=True, ao=0.0):
    """A block along X whose top rises from `top0` at x0 to `top1` at x1."""
    rings = [[V(x, bottom, z0), V(x, bottom, z1), V(x, top, z1), V(x, top, z0)]
             for x, top in ((x0, top0), (x1, top1))]
    p.loft(rings, region, cap_start=caps, cap_end=caps, ao=ao)


def _post(p, x, z, y0, y1, r0, r1, n, region, **options):
    p.prism((x, y0, z), (x, y1, z), r0, r1, n, region, up=Z, **options)


def _flat(p, points, y, region, ao=0.1):
    """A flat polygon facing up, for road paint."""
    p.face([p.vert(V(x, y, z)) for x, z in points], region, toward=Y, ao=ao)


def _arrow(p, x, z, length, y, region='skin', turn=0):
    """A lane arrow that points to +X. `turn` bends the head to +Z (1) or -Z (-1)."""
    w = 0.09
    x0, x1 = x - length / 2, x + length / 2 - 0.42
    _flat(p, [(x0, z - w), (x1, z - w), (x1, z + w), (x0, z + w)], y, region)
    if turn == 0:
        _flat(p, [(x1, z - 0.26), (x + length / 2, z), (x1, z + 0.26)], y, region)
    else:
        s = turn
        _flat(p, [(x1 - 0.18, z + s * w), (x1, z + s * w), (x1, z + s * 0.36), (x1 - 0.18, z + s * 0.36)], y, region)
        _flat(p, [(x1 - 0.36, z + s * 0.36), (x1 + 0.18, z + s * 0.36), (x1 - 0.09, z + s * 0.62)], y, region)


# ---- Raised roads -----------------------------------------------------------------------

def _ramp(p, a0, a1):
    # The carriageway, the curbs and the walls rise together from -X to +X.
    _sloped(p, -4, 4, -2.85, 2.85, 0, a0, a1, 'secondary', ao=-0.1)
    for side in (-1, 1):
        z0, z1 = sorted((side * 2.85, side * 3.0))
        _sloped(p, -4, 4, z0, z1, 0, a0 + CURB, a1 + CURB, 'metal', ao=-0.04)
        z0, z1 = sorted((side * 3.0, side * 3.3))
        _sloped(p, -4, 4, z0, z1, 0, a0 + CURB + 0.95, a1 + CURB + 0.95, 'skin')
        z0, z1 = sorted((side * 2.96, side * 3.36))
        _sloped(p, -4, 4, z0, z1, a0 + CURB + 0.95, a0 + CURB + 1.03, a1 + CURB + 1.03, 'metal', caps=False)
        # Counterforts break the long wall into 2 m panels.
        for x in (-3, -1, 1, 3):
            top = a0 + (a1 - a0) * (x + 4) / 8 + CURB + 0.95
            z0, z1 = sorted((side * 3.3, side * 3.38))
            _sloped(p, x - 0.14, x + 0.14, z0, z1, 0, top - 0.02, top - 0.02, 'skin', ao=0.06)
        z0, z1 = sorted((side * 3.3, side * 3.34))
        _sloped(p, -4, 4, z0, z1, 0, 0.32, 0.32, 'primary', caps=False, ao=-0.1)
    slope = (a1 - a0) / 8
    normal = V(-slope, 1, 0).normalized()
    along = V(1, slope, 0).normalized()
    for x in (-2, 2):
        y = a0 + slope * (x + 4) + 0.002
        p.plate(V(x, y, 0), normal, along, 0.12, 1.2, 0.006, 'skin', shrink=0.96, ao=0.12)
    for side in (-1, 1):
        y = (a0 + a1) / 2 + 0.002
        p.plate(V(0, y, side * 2.62), normal, along, 0.1, 8.0, 0.006, 'skin', shrink=0.99, ao=0.06)
    # One lamp column stands on each parapet.
    for side in (-1, 1):
        base = (a0 + a1) / 2 + CURB + 1.03
        _post(p, 0, side * 3.15, base, base + 3.6, 0.06, 0.045, 6, 'secondary')
        p.box((0, base + 3.62, side * 2.75), (0.16, 0.06, 0.9), 'secondary')
        p.box((0, base + 3.56, side * 2.38), (0.34, 0.08, 0.2), 'accent', ao=0.18)


def prop_sim_env_avenue_ramp_low(p):
    _ramp(p, 0.07, RAMP_MID)


def prop_sim_env_avenue_ramp_high(p):
    _ramp(p, RAMP_MID, DECK_ASPHALT)


def prop_sim_env_viaduct_deck(p):
    # Three girders carry the slab. The asphalt is 0.6 m above the underside.
    for z in (-2.1, 0, 2.1):
        _box(p, -2, 2, 0, 0.25, z - 0.28, z + 0.28, 'skin', cap_start=False, ao=-0.16)
    _box(p, -2, 2, 0.25, 0.55, -3.3, 3.3, 'skin', ao=-0.08)
    _box(p, -2, 2, 0.55, 0.6, -2.85, 2.85, 'secondary', ao=-0.1)
    for side in (-1, 1):
        _box(p, -2, 2, 0.55, 0.6 + CURB, *sorted((side * 2.85, side * 3.0)), 'metal', ao=-0.04)
        _box(p, -2, 2, 0.55, 1.64, *sorted((side * 3.0, side * 3.3)), 'skin')
        _box(p, -2, 2, 1.64, 1.72, *sorted((side * 2.96, side * 3.36)), 'metal', cap_start=False)
        _box(p, -2, 2, 0.3, 0.62, *sorted((side * 3.3, side * 3.36)), 'primary', cap_start=False, ao=0.04)
        for x in (-1.0, 1.0):
            _box(p, x - 0.03, x + 0.03, 1.72, 2.12, *sorted((side * 3.12, side * 3.18)), 'metal', cap_start=False)
        _box(p, -2, 2, 2.08, 2.14, *sorted((side * 3.11, side * 3.19)), 'metal')
        p.plate(V(0, 0.602, side * 2.62), Y, X, 0.1, 4.0, 0.006, 'skin', shrink=0.99, ao=0.06)
    p.plate(V(0, 0.602, 0), Y, X, 0.12, 1.2, 0.006, 'skin', shrink=0.96, ao=0.12)


def prop_sim_env_viaduct_pier(p):
    # A hammerhead pier. The cap carries the three deck girders at 2.428 m.
    _box(p, -0.9, 0.9, 0, 0.22, -1.0, 1.0, 'skin', cap_start=False, ao=-0.1)
    p.box((0, 1.06, 0), (0.8, 1.68, 1.1), 'skin', corner=0.14, cap_start=False)
    rings = []
    for x in (-0.45, 0.45):
        rings.append([V(x, 1.9, -0.55), V(x, 1.9, 0.55), V(x, 2.18, 3.0), V(x, 2.36, 3.0),
                      V(x, 2.36, -3.0), V(x, 2.18, -3.0)])
    p.loft(rings, 'skin', cap_start=True, cap_end=True, ao=0.04)
    for z in (-2.1, 0, 2.1):
        _box(p, -0.3, 0.3, 2.36, 2.428, z - 0.3, z + 0.3, 'secondary', cap_start=False)
    _box(p, -0.41, 0.41, 0.6, 0.9, -0.56, 0.56, 'accent', ao=0.06)
    _post(p, 0.3, 0.6, 0.22, 1.9, 0.05, 0.05, 6, 'metal', cap_start=False)


def prop_sim_env_retaining_wall(p):
    # A 4 m concrete wall that holds a terrace at 3.116 m, with a guard rail on the coping.
    _box(p, -2, 2, 0, 3.116, -0.4, 0, 'skin', cap_start=False)
    _box(p, -2, 2, 0, 0.36, 0, 0.08, 'primary', cap_start=False, ao=-0.1)
    for x in (-1, 1):
        _box(p, x - 0.16, x + 0.16, 0, 3.04, 0, 0.1, 'skin', cap_start=False, ao=0.06)
    for y in (1.1, 2.1):
        _box(p, -2, 2, y - 0.02, y + 0.02, 0, 0.02, 'metal', ao=-0.1)
    for x in (-1.5, 0, 1.5):
        p.plate(V(x, 0.62, 0.002), Z, Y, 0.12, 0.12, 0.02, 'secondary', shrink=0.8, ao=-0.2)
    # Recessed architectural concrete panels between the pilasters (no protruding foliage blobs).
    for u0, u1 in ((-1.92, -1.2), (-0.8, 0.8), (1.2, 1.92)):
        p.face([p.vert(V(u, y, 0.003)) for u, y in ((u0, 0.86), (u1, 0.86), (u1, 2.86), (u0, 2.86))], 'skin', toward=Z,
               ao=-0.16)
    _box(p, -2, 2, 3.04, 3.2, -0.45, 0.12, 'metal')
    for x in (-1.5, 0, 1.5):
        _box(p, x - 0.03, x + 0.03, 3.2, 4.12, -0.16, -0.1, 'metal', cap_start=False)
    for y in (3.66, 4.12):
        _box(p, -2, 2, y - 0.03, y + 0.03, -0.17, -0.09, 'metal')


def prop_sim_env_tunnel_portal(p):
    # The opening is 6.2 m wide and 2.5 m high over the 0.07 m asphalt. The bore runs 6 m to -Z.
    for side in (-1, 1):
        _box(p, side * 3.1, side * 4, 0, 3.116, -0.5, 0, 'skin', cap_start=False)
        _box(p, side * 3.1, side * 3.4, 0, 2.86, 0, 0.24, 'primary', cap_start=False)
        _box(p, side * 3.1, side * 3.3, 0, 2.5, -6, -0.5, 'skin', cap_start=False, ao=-0.18)
        _box(p, side * 3.0, side * 3.1, 0.07, 0.3, -6, 0, 'metal', cap_start=False)
        _box(p, side * 3.4, side * 4.0, 0, 0.36, 0, 0.08, 'primary', cap_start=False, ao=-0.1)
    _box(p, -3.1, 3.1, 2.5, 3.116, -0.5, 0, 'skin', cap_start=False)
    _box(p, -3.4, 3.4, 2.5, 2.86, 0, 0.24, 'primary')
    for side in (-1, 1):
        # A recessed panel on each wing wall.
        u0, u1 = sorted((side * 3.5, side * 3.92))
        p.face([p.vert(V(u, y, 0.003)) for u, y in ((u0, 0.5), (u1, 0.5), (u1, 2.9), (u0, 2.9))], 'skin', toward=Z,
               ao=-0.16)
    p.plate(V(0, 2.68, 0.24), Z, Y, 6.4, 0.24, 0.02, 'accent', shrink=0.98, ao=0.08)
    for i in range(7):
        x = -2.7 + 0.9 * i
        p.face([p.vert(V(x + dx, y, 0.262)) for dx, y in ((-0.2, 2.58), (0, 2.58), (0.24, 2.78), (0.04, 2.78))],
               'secondary', toward=Z, ao=-0.06)
    _box(p, -3.1, 3.1, 2.5, 2.7, -6, -0.5, 'secondary', cap_end=False, ao=-0.2)
    for z in (-1.6, -3.4, -5.2):
        _box(p, -1.2, 1.2, 2.44, 2.5, z - 0.12, z + 0.12, 'accent', ao=0.2)
    _box(p, -3.1, 3.1, 0, 2.5, -6.1, -6.0, 'secondary', cap_start=False, ao=-0.34)
    _box(p, -4, 4, 3.04, 3.2, -0.55, 0.28, 'metal')
    for x in (-3.5, -1.2, 1.2, 3.5):
        _box(p, x - 0.03, x + 0.03, 3.2, 4.12, -0.2, -0.14, 'metal', cap_start=False)
    for y in (3.66, 4.12):
        _box(p, -4, 4, y - 0.03, y + 0.03, -0.21, -0.13, 'metal')


def prop_sim_env_parking_lot(p):
    # Two 2 m stalls at -Z face a 3.2 m aisle. A hedge and curb close the back of the stalls.
    _box(p, -2, 2, 0, 0.07, -4, 4, 'secondary', cap_start=False, ao=-0.1)
    _box(p, -2, 2, 0, 0.158, -4, -3.6, 'metal', cap_start=False, ao=-0.04)
    p.box((0, 0.42, -3.8), (3.9, 0.52, 0.36), 'hair', bevel=0.06, ao=0.06)
    for x in (-1.95, 0):
        p.plate(V(x, 0.072, -1.4), Y, Z, 0.1, 4.4, 0.006, 'skin', shrink=0.98, ao=0.12)
    for x in (-1, 1):
        _box(p, x - 0.55, x + 0.55, 0.07, 0.2, -3.05, -2.85, 'skin', bevel=0.02)
    p.plate(V(0, 0.072, 0.8), Y, X, 0.1, 4.0, 0.006, 'skin', shrink=0.98, ao=0.06)
    with p.placed(_rot_y(pi / 2)):
        _arrow(p, -2.4, 0, 1.8, 0.074)
    _flat(p, [(0.62, -1.8), (1.38, -1.8), (1.38, -1.04), (0.62, -1.04)], 0.074, 'accent', ao=0.06)
    _post(p, -1.85, 3.7, 0.07, 2.6, 0.04, 0.04, 6, 'metal', cap_start=False)
    p.box((-1.85, 2.4, 3.74), (0.5, 0.5, 0.05), 'accent', ao=0.1)
    p.plate(V(-1.85, 2.4, 3.77), Z, Y, 0.3, 0.32, 0.01, 'skin', shrink=0.9, ao=0.14)


def _rot_y(angle):
    from mathutils import Matrix
    return Matrix.Rotation(angle, 4, 'Y')


def _garage_floor(p):
    _box(p, -3, 3, 0, 0.158, -3, 3, 'skin', ao=-0.06)
    for side in (-1, 1):
        p.plate(V(0, 0.16, side * 0.95), Y, X, 0.08, 6.0, 0.006, 'accent', shrink=0.99, ao=0.06)
        p.plate(V(-2.92, 0.16, side * 1.9), Y, Z, 0.08, 1.9, 0.006, 'skin', shrink=0.98, ao=0.08)
    with p.placed(_rot_y(0)):
        _arrow(p, 0, 0, 1.6, 0.162)


def prop_sim_env_garage_bay(p):
    # Twin columns stand 0.2 m inside each corner, so joined bays show an expansion joint.
    _garage_floor(p)
    for x in (-2.75, 2.75):
        for z in (-2.75, 2.75):
            _box(p, x - 0.21, x + 0.21, 0.158, 0.95, z - 0.21, z + 0.21, 'accent', cap_start=False, ao=0.06)
            _box(p, x - 0.2, x + 0.2, 0.95, 2.72, z - 0.2, z + 0.2, 'skin', cap_start=False)
    for side in (-1, 1):
        z0, z1 = sorted((side * 2.8, side * 3.0))
        _box(p, -2.55, 2.55, 0.158, 1.12, z0, z1, 'primary', cap_start=False)
        _box(p, -2.55, 2.55, 0.6, 0.66, *sorted((side * 3.0, side * 3.02)), 'skin', ao=-0.06)
        _box(p, -3, 3, 2.72, P, z0 - side * 0.1, z1, 'skin', ao=0.04)
    _box(p, -0.5, 0.5, 2.6, 2.72, -0.06, 0.06, 'skin', cap_start=False)
    _box(p, -0.45, 0.45, 2.56, 2.6, -0.04, 0.04, 'eye', ao=0.3)
    p.box((-2.54, 1.6, 2.54), (0.03, 0.4, 0.3), 'accent', ao=0.12)


def prop_sim_env_garage_roof(p):
    # The top deck has parapets on the long sides and one lighting mast.
    _garage_floor(p)
    for side in (-1, 1):
        z0, z1 = sorted((side * 2.8, side * 3.0))
        _box(p, -3, 3, 0.158, 1.12, z0, z1, 'primary', cap_start=False)
        _box(p, -3, 3, 1.12, 1.18, *sorted((side * 2.76, side * 3.04)), 'skin')
    _post(p, 2.6, -2.4, 0.158, 5.0, 0.08, 0.06, 6, 'metal', cap_start=False)
    p.box((2.6, 5.05, -2.0), (0.7, 0.1, 0.9), 'metal')
    p.box((2.6, 4.98, -1.9), (0.6, 0.06, 0.7), 'accent', ao=0.2)


# ---- Round glass tower --------------------------------------------------------------------

N_ROUND = 12


def _fins(p, r, y0, y1, depth=0.16, width=0.07, region='metal', every=1, phase=0.0):
    for i in range(0, N_ROUND, every):
        a = 2 * pi * i / N_ROUND + phase
        c = V(cos(a) * (r + depth / 2 - 0.02), (y0 + y1) / 2, sin(a) * (r + depth / 2 - 0.02))
        p.box(c, (width, y1 - y0, depth), region, right=V(-sin(a), 0, cos(a)), cap_start=False, cap_end=False)


def prop_sim_env_round_tower_lobby(p):
    p.lathe([(3.06, 0), (3.06, 0.158)], N_ROUND, 'metal', cap_end=True)
    p.lathe([(2.7, 0.158), (2.7, 2.52)], N_ROUND, 'eye')
    _fins(p, 2.7, 0.158, 2.52, depth=0.22, width=0.09, phase=pi / N_ROUND)
    p.lathe([(3.0, 2.52), (3.08, 2.6), (3.08, GROUND)], N_ROUND, 'secondary', cap_start=True, cap_end=True)
    # The revolving door drum stands on the facade at +Z under a radial curved canopy collar.
    p.lathe([(0.82, 0.158), (0.82, 2.2)], 8, 'eye', center=(0, 0, 2.72), ao=0.08)
    p.lathe([(0.9, 2.2), (0.9, 2.36)], 8, 'metal', center=(0, 0, 2.72), cap_end=True)
    for a in (0, pi / 2):
        p.box((0, 1.18, 2.72), (1.56, 2.0, 0.05), 'metal', right=V(cos(a), 0, sin(a)), cap_start=False)
    # Curved radial canopy skirt wrapping seamlessly around the cylindrical glass drum.
    p.lathe([(3.08, 2.58), (3.44, 2.60), (3.44, 2.74), (3.08, 2.74)], N_ROUND, 'metal', cap_start=True, cap_end=True)
    p.lathe([(3.45, 2.70), (3.45, 2.82)], N_ROUND, 'accent', ao=0.12)
    # Tapered trapezoidal portico awning projecting cleanly from the radial collar.
    canopy_pts = [(-1.90, 2.52), (1.90, 2.52), (1.56, 4.38), (-1.56, 4.38)]
    p.loft([[V(x, y, z) for x, z in canopy_pts] for y in (2.60, 2.74)], 'metal', cap_start=True, cap_end=True)
    p.loft([[V(x * 0.88, y, z) for x, z in ((-1.75, 2.82), (1.75, 2.82), (1.42, 4.24), (-1.42, 4.24))]
            for y in (2.74, 2.80)], 'eye', cap_start=False, cap_end=True, ao=0.14)
    _box(p, -1.58, 1.58, 2.72, 2.88, 4.34, 4.42, 'accent', ao=0.14)
    for x in (-1.48, 1.48):
        _post(p, x, 4.28, 0.158, 2.60, 0.055, 0.05, 8, 'metal', cap_start=False)
        p.lathe([(0.11, 0.158), (0.09, 0.34)], 8, 'secondary', center=(x, 0, 4.28), cap_end=True)
    for i, a in enumerate((pi * 0.25, pi * 0.75)):
        p.box((cos(a) * 3.3, 0.45, sin(a) * 3.3), (1.6, 0.6, 0.5), 'hair', bevel=0.06,
              right=V(-sin(a), 0, cos(a)), ao=0.04)


def prop_sim_env_round_tower_storey(p):
    # Rotate alternate storeys by 15 degrees to twist the fins up the tower.
    p.lathe([(3.0, 0), (3.0, 0.62)], N_ROUND, 'secondary')
    p.lathe([(3.04, 0.62), (3.04, 0.7)], N_ROUND, 'metal')
    p.lathe([(2.86, 0.7), (2.86, P)], N_ROUND, 'eye')
    _fins(p, 2.86, 0.7, P, depth=0.2)
    _fins(p, 2.86, 1.72, 1.78, depth=0.1, width=1.4, region='metal', every=2, phase=pi / N_ROUND)


def prop_sim_env_round_tower_crown(p):
    p.lathe([(3.0, 0), (3.0, 0.9), (2.86, 0.9), (2.86, 0.3)], N_ROUND, 'metal', cap_end=False)
    p.lathe([(2.86, 0.3)], N_ROUND, 'secondary', cap_end=True)
    p.lathe([(2.1, 0.3), (2.1, 2.6)], N_ROUND, 'eye', ao=0.1)
    _fins(p, 2.1, 0.3, 2.6, depth=0.14, width=0.06, every=2)
    p.lathe([(2.2, 2.6), (2.2, 2.78), (1.6, 3.2), (0.5, 6.4)], N_ROUND, 'skin', cap_start=True, tip_end=V(0, 6.9, 0))
    p.lathe([(1.66, 3.1), (1.66, 3.2)], N_ROUND, 'accent', ao=0.2)
    _post(p, 0, 0, 6.6, 10.4, 0.07, 0.03, 4, 'metal')
    p.lathe([(0.12, 9.6), (0.12, 9.75)], 6, 'accent', cap_start=True, cap_end=True, ao=0.2)


# ---- Neo-classical civic hall -------------------------------------------------------------

def prop_sim_env_civic_portico(p):
    # Six columns on a stylobate at 1.158 m. Six steps face +Z. The pediment carries a clock.
    for i in range(6):
        z = 2.5 - i / 3
        top = 1.158 * (i + 1) / 6
        _box(p, -6.2 + i * 0.04, 6.2 - i * 0.04, 0, top, -2.5, z, 'skin', cap_start=False, ao=-0.04 + 0.016 * i)
    for x in (-5, -3, -1, 1, 3, 5):
        _box(p, x - 0.42, x + 0.42, 1.158, 1.4, -0.42, 0.42, 'skin', cap_start=False)
        p.prism((x, 1.4, 0), (x, 5.62, 0), 0.34, 0.29, 8, 'skin', up=Z, cap_start=False, cap_end=False)
        p.lathe([(0.29, 5.62), (0.42, 5.82)], 8, 'skin', center=(x, 0, 0))
        _box(p, x - 0.46, x + 0.46, 5.82, 6.0, -0.46, 0.46, 'skin', cap_start=False)
    _box(p, -6.2, 6.2, 6.0, 6.5, -2.5, 0.5, 'skin')
    _box(p, -6.2, 6.2, 6.5, 6.86, -2.5, 0.56, 'primary', ao=0.04)
    _box(p, -6.36, 6.36, 6.86, 7.0, -2.5, 0.66, 'skin')
    rings = [[V(-6.36, 7.0, z), V(6.36, 7.0, z), V(0, 8.7, z)] for z in (-2.5, 0.66)]
    p.loft(rings, 'metal', cap_start=False, cap_end=False, ao=0.06)
    p.face([p.vert(V(x, y, 0.5)) for x, y in ((-5.9, 7.08), (5.9, 7.08), (0, 8.52))], 'primary', toward=Z, ao=-0.04)
    for side in (-1, 1):
        p.face([p.vert(V(side * x, y, z)) for x, y, z in
                ((6.36, 7.0, 0.66), (6.36, 7.0, 0.5), (0, 8.7, 0.5), (0, 8.7, 0.66))], 'skin', toward=V(side, 0.6, 0))
        p.face([p.vert(V(side * x, y, 0.66)) for x, y in ((6.36, 7.0), (5.9, 7.08), (0, 8.52), (0, 8.7))],
               'skin', toward=Z)
    p.plate(V(0, 7.62, 0.52), Z, Y, 0.92, 0.92, 0.05, 'accent', corner=0.27, shrink=0.9, ao=0.1)
    p.plate(V(0, 7.62, 0.58), Z, Y, 0.62, 0.62, 0.02, 'skin', corner=0.18, shrink=0.9, ao=0.16)
    p.box((0.08, 7.68, 0.6), (0.04, 0.24, 0.02), 'secondary')
    p.box((0.0, 7.62, 0.6), (0.2, 0.04, 0.02), 'secondary')
    for side in (-1, 1):
        _box(p, side * 6.2, side * 6.6, 0, 1.5, -2.5, 2.5, 'skin', cap_start=False)
        p.lathe([(0.22, 1.5), (0.26, 1.8), (0.16, 2.2)], 6, 'metal', center=(side * 6.4, 0, 2.1),
                cap_start=True, tip_end=V(side * 6.4, 2.5, 2.1))


def prop_sim_env_civic_hall(p):
    # The body joins the portico at its front (+Z). Tall windows sit between pilasters.
    W, D, H = 6.0, 9.5, 6.0
    _box(p, -W, W, 0, H, -D, 0, 'skin', cap_start=False)
    _box(p, -W - 0.06, W + 0.06, 0, 1.158, -D - 0.06, 0.06, 'primary', cap_start=False, ao=-0.04)
    _box(p, -W - 0.12, W + 0.12, H, H + 0.86, -D - 0.12, 0.12, 'skin', ao=0.04)
    _box(p, -W - 0.04, W + 0.04, H + 0.5, H + 0.66, -D - 0.13, 0.13, 'primary', cap_start=False, cap_end=False)
    _box(p, -W + 0.1, W - 0.1, H + 0.86, H + 1.5, -D + 0.1, -0.1, 'skin', cap_start=False)
    _box(p, -W + 0.04, W - 0.04, H + 1.5, H + 1.6, -D + 0.04, -0.04, 'metal')

    def window(center, face, w=1.1, h=2.6):
        right = Y.cross(face)
        p.plate(center, face, Y, w + 0.24, h + 0.24, 0.04, 'primary', shrink=1.0)
        p.plate(center + face * 0.04, face, Y, w, h, 0.02, 'eye', shrink=1.0)
        top = center + Y * (h / 2 + 0.12) + face * 0.04
        p.face([p.vert(top + right * dx + Y * dy) for dx, dy in ((-0.7, 0), (0.7, 0), (0, 0.42))],
               'skin', toward=face, ao=0.08)

    for z in (-1.9, -4.75, -7.6):
        for side in (-1, 1):
            window(V(side * (W + 0.0), 3.3, z), X * side)
    for x in (-3.6, 0, 3.6):
        window(V(x, 3.3, -D), -Z)
    for x in (-4.6, -2.4, 2.4, 4.6):
        window(V(x, 3.3, 0.0), Z, w=0.9)
    for side in (-1, 1):
        for z in (-0.6, -3.3, -6.2, -8.9):
            _box(p, side * W, side * (W + 0.14), 1.158, H, z - 0.2, z + 0.2, 'skin', cap_start=False, ao=0.06)
    p.plate(V(0, 2.56, 0.0), Z, Y, 2.0, 2.8, 0.06, 'primary', shrink=1.0)
    p.plate(V(0, 2.36, 0.06), Z, Y, 1.6, 2.4, 0.03, 'secondary', shrink=1.0, ao=-0.06)
    for x in (-0.4, 0.4):
        for y in (1.75, 2.75):
            p.plate(V(x, y, 0.09), Z, Y, 0.56, 0.72, 0.02, 'metal', shrink=0.86, ao=0.04)
    p.plate(V(0, 3.82, 0.06), Z, Y, 1.5, 0.34, 0.02, 'eye', shrink=0.96)
    for x in (-0.32, 0.32):
        p.box((x, 2.4, 0.11), (0.05, 0.3, 0.04), 'accent')


def prop_sim_env_civic_dome(p):
    # A drum with round windows, a copper dome and a lantern with a finial.
    p.lathe([(3.4, 0), (3.4, 0.4)], N_ROUND, 'skin', cap_start=False, cap_end=True)
    p.lathe([(2.6, 0.4), (2.6, 2.3)], N_ROUND, 'skin')
    p.lathe([(2.74, 2.3), (2.74, 2.52)], N_ROUND, 'primary', cap_start=True)
    for i in range(0, N_ROUND, 2):
        a = 2 * pi * (i + 0.5) / N_ROUND
        face = V(cos(a), 0, sin(a))
        p.plate(face * 2.5 + Y * 1.35, face, Y, 0.62, 1.0, 0.12, 'eye', corner=0.18, shrink=1.0, ao=0.1)
    p.lathe([(2.62, 2.52), (2.4, 3.5), (1.7, 4.4), (0.6, 4.95)], N_ROUND, 'metal')
    p.lathe([(0.6, 4.95), (0.5, 4.95), (0.5, 5.7), (0.62, 5.7)], 8, 'skin', cap_end=True)
    p.lathe([(0.62, 5.7), (0.3, 6.1)], 8, 'metal', tip_end=V(0, 6.5, 0))
    _post(p, 0, 0, 6.4, 7.0, 0.04, 0.03, 4, 'accent')
    p.lathe([(0.1, 6.95), (0.14, 7.05), (0.1, 7.15)], 6, 'accent', cap_start=True, tip_end=V(0, 7.25, 0))


# ---- Storefronts with three-dimensional signs ---------------------------------------------

def _front_frame(p, fascia='accent'):
    for x in (-1, 0.78):
        _box(p, x, x + 0.22, 0, GROUND, -0.12, 0.12, 'primary')
    _box(p, -1, 1, 2.2, 2.72, -0.1, 0.14, fascia)
    _box(p, -1, 1, 2.72, GROUND, -0.13, 0.17, 'skin')
    _box(p, -0.78, 0.78, 2.18, 2.22, -0.08, 0.16, 'skin')


def _door(p, x0, x1, leaf='secondary'):
    _box(p, x0, x1, 0, 2.18, -0.1, -0.06, leaf, cap_start=False)
    _box(p, x0 + 0.1, x1 - 0.1, 0.95, 2.0, -0.07, -0.04, 'eye')
    _box(p, x1 - 0.14, x1 - 0.1, 1.0, 1.2, -0.06, 0.0, 'metal')
    _box(p, x0 - 0.04, x1 + 0.04, 0, 0.02, -0.1, 0.14, 'skin', cap_start=False)


def _window(p, x0, x1, sill=0.5):
    _box(p, x0, x1, 0, sill, -0.08, 0.1, 'skin', cap_start=False)
    _box(p, x0, x1, sill, 2.18, -0.06, -0.02, 'eye')
    _box(p, x0 - 0.01, x1 + 0.01, sill, sill + 0.06, -0.1, 0.14, 'skin')


def _bracket(p, x, y, reach=0.72):
    _box(p, x - 0.03, x + 0.03, y - 0.03, y + 0.03, 0.12, reach, 'metal')
    p.prism((x, y - 0.32, 0.14), (x, y - 0.02, reach * 0.7), 0.02, 0.02, 4, 'metal', up=X)


def _bar_pts(u0, v0, u1, v1, w=0.018):
    from props_environment_sim_streets import _bar
    return _bar((u0, v0), (u1, v1), w)


def prop_sim_env_storefront_pharmacy(p):
    _front_frame(p)
    _door(p, -0.78, 0.06)
    _window(p, 0.06, 0.78)
    for y in (0.95, 1.38, 1.8):
        _box(p, 0.1, 0.74, y, y + 0.03, -0.42, -0.08, 'skin')
        for i, x in enumerate((0.2, 0.36, 0.52, 0.66)):
            p.box((x, y + 0.1, -0.22), (0.08, 0.16, 0.08), ('hair', 'skin', 'primary', 'skin')[(i + int(y * 10)) % 4])
    # A green cross on a bracket faces both ways along the street.
    _bracket(p, 0.88, 2.55)
    _box(p, 0.85, 0.91, 2.0, 2.52, 0.24, 0.72, 'skin')
    _box(p, 0.83, 0.93, 2.13, 2.39, 0.4, 0.56, 'hair', ao=0.08)
    _box(p, 0.83, 0.93, 2.21, 2.31, 0.3, 0.66, 'hair', ao=0.08)
    for x in (-0.6, -0.2, 0.2, 0.6):
        p.box((x, 2.46, 0.15), (0.24, 0.16, 0.02), 'skin', ao=0.14)


def prop_sim_env_storefront_barber(p):
    _front_frame(p)
    _door(p, 0.0, 0.78)
    _window(p, -0.78, 0.0)
    # A reclined chair and a mirror read through the glass.
    _box(p, -0.62, -0.22, 0.5, 0.62, -0.6, -0.2, 'secondary')
    _box(p, -0.62, -0.22, 0.62, 1.05, -0.62, -0.54, 'secondary')
    _box(p, -0.48, -0.36, 0.0, 0.5, -0.46, -0.34, 'metal', cap_start=False)
    _box(p, -0.7, -0.14, 1.2, 1.9, -0.9, -0.86, 'eye', ao=0.2)
    # The striped pole stands proud of the left pier.
    x, z = -0.89, 0.3
    _box(p, x - 0.04, x + 0.04, 1.3, 1.36, 0.1, z, 'metal')
    _box(p, x - 0.04, x + 0.04, 2.24, 2.3, 0.1, z, 'metal')
    for i in range(6):
        y0 = 1.36 + i * 0.147
        _post(p, x, z, y0, y0 + 0.147, 0.075, 0.075, 6, ('primary', 'skin', 'accent')[i % 3],
              cap_start=i == 0, cap_end=False, ao=0.06)
    p.lathe([(0.075, 2.24), (0.09, 2.3), (0.06, 2.38)], 6, 'skin', center=(x, 0, z), cap_start=True,
            tip_end=V(x, 2.42, z), ao=0.1)
    p.lathe([(0.06, 1.24), (0.09, 1.3), (0.075, 1.36)], 6, 'skin', center=(x, 0, z), tip_start=V(x, 1.2, z))
    for x in (-0.5, 0.0, 0.5):
        p.box((x, 2.46, 0.15), (0.3, 0.14, 0.02), 'skin', ao=0.14)


def prop_sim_env_storefront_diner(p):
    _front_frame(p)
    _window(p, -0.78, 0.78, sill=0.62)
    _box(p, -0.02, 0.02, 0.62, 2.18, -0.05, 0.0, 'metal')
    # A booth: two high-back benches and a table.
    for x, back in ((-0.62, -0.68), (0.62, 0.68)):
        _box(p, x - 0.15, x + 0.15, 0.0, 0.46, -0.9, -0.3, 'primary', cap_start=False)
        _box(p, back - 0.06, back + 0.06, 0.46, 1.12, -0.9, -0.3, 'primary', cap_start=False)
    _box(p, -0.4, 0.4, 0.72, 0.78, -0.88, -0.32, 'skin')
    _box(p, -0.05, 0.05, 0.0, 0.72, -0.65, -0.55, 'metal', cap_start=False)
    # A cup and saucer hang from the bracket.
    _bracket(p, 0.88, 2.62, reach=0.86)
    c = (0.88, 0, 0.56)
    p.lathe([(0.2, 2.04), (0.22, 2.06)], 8, 'skin', center=c, cap_start=True, cap_end=True)
    p.lathe([(0.12, 2.06), (0.17, 2.34), (0.17, 2.38)], 8, 'skin', center=c, cap_start=True, cap_end=False)
    p.lathe([(0.15, 2.36)], 8, 'secondary', center=c, cap_end=True, ao=-0.1)
    p.box((0.88, 2.22, 0.76), (0.04, 0.16, 0.06), 'skin')
    for i in range(5):
        p.box((-0.72 + 0.36 * i, 2.62, 0.15), (0.08, 0.08, 0.03), 'skin', ao=0.2)


def prop_sim_env_storefront_books(p):
    _front_frame(p)
    _door(p, -0.78, 0.0)
    _window(p, 0.0, 0.78)
    regions = ('primary', 'accent', 'hair', 'skin', 'secondary', 'primary', 'hair')
    for row, y in enumerate((0.56, 1.06, 1.56)):
        _box(p, 0.04, 0.74, y, y + 0.03, -0.44, -0.1, 'secondary')
        for i in range(5):
            h = 0.3 + 0.06 * ((i + row) % 3)
            x = 0.12 + 0.13 * i
            p.box((x, y + 0.03 + h / 2, -0.26), (0.08, h, 0.22), regions[(i + row * 2) % len(regions)])
    # An open book hangs from the bracket.
    _bracket(p, -0.9, 2.62, reach=0.8)
    # The board faces along the street and shows an open book on both faces.
    from mathutils import Matrix
    from props_environment_sim_streets import _glyph
    _box(p, -0.935, -0.865, 1.98, 2.58, 0.2, 0.8, 'accent', corner=0.012)
    with p.placed(Matrix.Translation((-0.9, 0, 0))):
        _glyph(p, V(0, 2.28, 0.5), [([(-0.22, -0.12), (-0.01, -0.16), (-0.01, 0.12), (-0.22, 0.16)], 'skin', 0),
                                    ([(0.01, -0.16), (0.22, -0.12), (0.22, 0.16), (0.01, 0.12)], 'skin', 0)]
               + [(_bar_pts(-0.18, v + 0.02, -0.05, v), 'accent', 0.003) for v in (0.06, -0.02, -0.1)]
               + [(_bar_pts(0.05, v, 0.18, v + 0.02), 'accent', 0.003) for v in (0.06, -0.02, -0.1)])
    for z in (0.3, 0.7):
        _box(p, -0.908, -0.892, 2.58, 2.62, z - 0.008, z + 0.008, 'metal', cap_start=False, cap_end=False)
    for x in (-0.4, 0.1, 0.5):
        p.box((x, 2.46, 0.15), (0.28, 0.14, 0.02), 'skin', ao=0.14)


# ---- Interior finish and dressing -----------------------------------------------------------

def prop_sim_env_interior_wall(p):
    # A lining with skirting, panelled dado, rails and a wall lamp. The room is at +Z.
    _box(p, -1, 1, 0, 2.8, -0.04, 0, 'skin', cap_start=False)
    _box(p, -1, 1, 0, 0.14, 0, 0.03, 'secondary', cap_start=False)
    _box(p, -1, 1, 0.14, 0.92, 0, 0.012, 'primary', cap_start=False)
    for x in (-0.5, 0.5):
        p.plate(V(x, 0.53, 0.012), Z, Y, 0.84, 0.6, 0.012, 'primary', shrink=0.9, ao=0.06)
    _box(p, -1, 1, 0.92, 0.98, 0, 0.035, 'metal')
    _box(p, -1, 1, 2.66, 2.8, -0.0, 0.07, 'skin', ao=0.06)
    _box(p, -1, 1, 2.6, 2.64, 0, 0.025, 'metal')
    p.plate(V(-0.3, 1.72, 0.0), Z, Y, 0.7, 0.52, 0.03, 'secondary', shrink=1.0)
    p.plate(V(-0.3, 1.72, 0.03), Z, Y, 0.58, 0.4, 0.01, 'hair', shrink=0.9, ao=0.08)
    p.box((0.62, 1.86, 0.06), (0.06, 0.16, 0.12), 'metal')
    p.lathe([(0.06, 1.88), (0.12, 2.06)], 6, 'accent', center=(0.62, 0, 0.14), cap_start=True, cap_end=True, ao=0.22)


def prop_sim_env_interior_ceiling(p):
    # A 2 m plaster ceiling tile with a pendant lamp. The coffer soffit is 0.25 m above the lamp.
    # A 0.06 m half beam runs round each edge, so tiles side by side read as one coffered ceiling
    # with 0.12 m beams, and a room edge gets a plain cornice.
    _box(p, -1, 1, 0.25, 0.3, -1, 1, 'skin', ao=0.14)
    for a, b, c, d in ((-1, 1, -1, -0.94), (-1, 1, 0.94, 1), (-1, -0.94, -0.94, 0.94), (0.94, 1, -0.94, 0.94)):
        _box(p, a, b, 0.2, 0.25, c, d, 'skin', cap_end=False, ao=0.04)
    p.lathe([(0.14, 0.248), (0.1, 0.236)], 8, 'metal', cap_start=False, cap_end=True, ao=0.1)
    _post(p, 0, 0, 0.12, 0.24, 0.008, 0.008, 4, 'secondary', cap_start=False, cap_end=False)
    p.lathe([(0.05, 0.12), (0.26, 0.0), (0.27, 0.02)], 8, 'accent', cap_start=False, cap_end=False, ao=0.2)
    p.lathe([(0.05, 0.12), (0.05, 0.14)], 8, 'accent', cap_end=True)
    p.lathe([(0.24, 0.005)], 8, 'skin', cap_end=False, cap_start=True, ao=0.3)


def prop_sim_env_wall_shelving(p):
    # A 2 m shelving wall stocked with goods. It stands against a wall at -Z.
    for x in (-0.98, 0, 0.98):
        _box(p, x - 0.03, x + 0.03, 0, 2.2, -0.42, 0, 'secondary', cap_start=False)
    _box(p, -1, 1, 0, 2.2, -0.44, -0.42, 'primary', cap_start=False, ao=-0.08)
    # Each shelf row holds a different kind of stock, so the wall reads as goods and not as blocks:
    # crates, bottles, jars with lids and tall cartons. Goods stay clear of the uprights.
    for row, y in enumerate((0.12, 0.6, 1.08, 1.56)):
        _box(p, -1, 1, y - 0.03, y, -0.42, 0, 'secondary')
        for bay in (-1, 1):
            for i in range(3):
                x = bay * (0.2 + 0.29 * i)
                if row == 0:
                    # A slatted crate of produce.
                    _box(p, x - 0.12, x + 0.12, y, y + 0.2, -0.34, -0.06, 'primary', cap_start=False, ao=-0.02)
                    p.face([p.vert(V(x + dx, y + 0.22, z)) for dx, z in ((-0.1, -0.32), (0.1, -0.32), (0.1, -0.08), (-0.1, -0.08))],
                           ('hair', 'accent', 'skin')[i], toward=Y, ao=0.1)
                    p.face([p.vert(V(x + dx, y + dy, -0.059)) for dx, dy in ((-0.11, 0.08), (0.11, 0.08), (0.11, 0.11),
                                                                               (-0.11, 0.11))], 'secondary', toward=Z, ao=-0.1)
                elif row == 1:
                    # A bottle with a neck.
                    _post(p, x, -0.18, y, y + 0.26, 0.055, 0.055, 5, ('hair', 'eye', 'accent')[i], cap_start=False)
                    _post(p, x, -0.18, y + 0.26, y + 0.38, 0.04, 0.016, 4, 'skin', cap_start=False)
                elif row == 2:
                    # A jar with a lid and a label.
                    _post(p, x, -0.2, y, y + 0.2, 0.08, 0.08, 5, ('accent', 'primary', 'hair')[i], cap_start=False)
                    _post(p, x, -0.2, y + 0.2, y + 0.24, 0.085, 0.07, 5, 'metal', cap_start=False)
                else:
                    # Two tall cartons, one leaning.
                    _box(p, x - 0.11, x - 0.005, y, y + 0.3, -0.3, -0.1, ('skin', 'accent', 'primary')[i], cap_start=False,
                         ao=0.04)
                    p.box((x + 0.06, y + 0.13, -0.2), (0.1, 0.26, 0.18), ('primary', 'skin', 'accent')[i], cap_start=False,
                          up=V(0.18, 1, 0), ao=0.02)
    _box(p, -1, 1, 2.2, 2.46, -0.44, 0.02, 'accent', ao=0.1)
    for x in (-0.5, 0.0, 0.5):
        p.box((x, 2.33, 0.03), (0.3, 0.12, 0.02), 'skin', ao=0.14)


def prop_sim_env_display_counter(p):
    # A 1.8 m serving counter with a glass case of cakes and a till. Staff stand at -Z.
    _box(p, -0.9, 0.9, 0, 0.86, -0.3, 0.3, 'primary', cap_start=False)
    _box(p, -0.9, 0.9, 0, 0.1, 0.3, 0.33, 'secondary', cap_start=False)
    for x in (-0.6, 0, 0.6):
        p.plate(V(x, 0.5, 0.3), Z, Y, 0.5, 0.5, 0.012, 'primary', shrink=0.88, ao=0.06)
    _box(p, -0.92, 0.92, 0.86, 0.9, -0.32, 0.34, 'skin')
    _box(p, -0.86, 0.3, 0.9, 1.3, -0.24, 0.26, 'eye', ao=0.18)
    for i, x in enumerate((-0.68, -0.4, -0.12, 0.14)):
        p.lathe([(0.1, 0.92), (0.1, 1.02), (0.06, 1.06)], 6, ('accent', 'skin', 'primary', 'accent')[i],
                center=(x, 0, 0.0), cap_end=True, ao=0.08)
    _box(p, 0.48, 0.8, 0.9, 1.04, -0.2, 0.12, 'secondary')
    p.box((0.64, 1.18, -0.06), (0.26, 0.2, 0.04), 'metal', up=V(0, 1, 0.4))


# ---- Street details -----------------------------------------------------------------------

def prop_sim_env_avenue_arrows(p):
    # An avenue straight with lane arrows for the approach to a junction at +X.
    p.box((0, 0.035, 0), (4, 0.07, 6), 'secondary', ao=-0.12, cap_start=False)
    for side in (-1, 1):
        _box(p, -2, 2, 0, 0.158, *sorted((side * 2.85, side * 3)), 'metal', cap_start=False, ao=-0.04)
        p.plate(V(0, 0.07, side * 2.62), Y, X, 0.1, 4, 0.008, 'skin', shrink=0.96, ao=0.06)
    p.plate(V(0, 0.07, 0), Y, X, 0.12, 4, 0.008, 'skin', shrink=0.96, ao=0.12)
    _arrow(p, 0.1, 1.42, 2.2, 0.078)
    _arrow(p, 0.1, -0.78, 2.2, 0.078)
    _arrow(p, 0.1, -2.02, 2.2, 0.078, turn=-1)


def prop_sim_env_catenary_pole(p):
    # A tram pole on the -Z sidewalk, 3.35 m from the avenue centre. Two wires run 4 m over the tracks.
    _box(p, -0.25, 0.25, 0, 0.16, -0.25, 0.25, 'metal', cap_start=False)
    _post(p, 0, 0, 0.16, 6.4, 0.11, 0.08, 6, 'secondary', cap_start=False)
    p.lathe([(0.09, 6.4), (0.12, 6.5), (0.04, 6.62)], 6, 'secondary', cap_end=True)
    p.prism((0, 6.1, 0.05), (0, 6.1, 5.3), 0.045, 0.035, 4, 'secondary', up=Y)
    p.prism((0, 5.1, 0.08), (0, 6.06, 2.4), 0.03, 0.03, 4, 'secondary', up=Y)
    for z in (1.925, 4.775):
        p.box((0, 5.95, z), (0.06, 0.24, 0.06), 'metal')
        p.box((0, 5.8, z), (4.0, 0.03, 0.03), 'metal', cap_start=False, cap_end=False)
        p.box((0, 6.08, z), (4.0, 0.02, 0.02), 'metal', cap_start=False, cap_end=False)
        for x in (-1.2, 1.2):
            p.box((x, 5.94, z), (0.02, 0.28, 0.02), 'metal', cap_start=False, cap_end=False)
    p.box((0, 3.2, 0.13), (0.3, 0.5, 0.05), 'accent', ao=0.1)


ENVIRONMENT_PROPS = [
    (prop_sim_env_avenue_ramp_low, 'Avenue Ramp Lower'),
    (prop_sim_env_avenue_ramp_high, 'Avenue Ramp Upper'),
    (prop_sim_env_viaduct_deck, 'Viaduct Deck'),
    (prop_sim_env_viaduct_pier, 'Viaduct Pier'),
    (prop_sim_env_retaining_wall, 'Terrace Retaining Wall'),
    (prop_sim_env_tunnel_portal, 'Tunnel Portal'),
    (prop_sim_env_parking_lot, 'Parking Lot Stalls'),
    (prop_sim_env_garage_bay, 'Parking Garage Bay'),
    (prop_sim_env_garage_roof, 'Parking Garage Roof Deck'),
    (prop_sim_env_round_tower_lobby, 'Round Tower Lobby'),
    (prop_sim_env_round_tower_storey, 'Round Tower Storey'),
    (prop_sim_env_round_tower_crown, 'Round Tower Crown'),
    (prop_sim_env_civic_portico, 'Civic Hall Portico'),
    (prop_sim_env_civic_hall, 'Civic Hall Body'),
    (prop_sim_env_civic_dome, 'Civic Hall Dome'),
    (prop_sim_env_storefront_pharmacy, 'Pharmacy Storefront'),
    (prop_sim_env_storefront_barber, 'Barber Storefront'),
    (prop_sim_env_storefront_diner, 'Diner Storefront'),
    (prop_sim_env_storefront_books, 'Bookshop Storefront'),
    (prop_sim_env_interior_wall, 'Interior Wall Lining'),
    (prop_sim_env_interior_ceiling, 'Interior Ceiling Tile'),
    (prop_sim_env_wall_shelving, 'Stocked Wall Shelving'),
    (prop_sim_env_display_counter, 'Display Serving Counter'),
    (prop_sim_env_avenue_arrows, 'Avenue Lane Arrows'),
    (prop_sim_env_catenary_pole, 'Tram Catenary Pole'),
]
