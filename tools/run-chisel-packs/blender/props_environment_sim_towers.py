"""Sim towers, avenues and street dressing. Units are metres. Front is +Z.

Storeys. A ground bay stands on the 0.158 m floor datum. It rises 2.8 m to 2.958 m.
An upper storey bay is 2.958 m high: a 0.158 m floor band and a 2.8 m wall.
Put upper storey n at Y = 2.958 + 2.958 * n. Put a parapet, cornice or tower crown
on the top storey, and put a roof field at the same height inside it.
Bays join at X = +/-1 on the wall centerline. A corner fills its own 2 m square.
Its arms meet the next bay at X = 1 and Z = 1, on centerlines Z = -0.9 and
X = -0.9. Its outer faces are at X = -1 and Z = -1.
A tower plan is 6 m square: four corners and one bay on each side.
A fire escape deck is level with the floor of an upper storey (3.116 m + 2.958 m * n).
Put the drop ladder on the sidewalk at Y = 0.158. Put flight n (n = 1, 2, ...) at
Y = 3.116 + 2.958 * (n - 1), in front of the same bay. The roof ladder stands on the top deck.

Avenues. The carriageway is 5.7 m between the curb faces, with two 2.85 m lanes.
Straights are 4 m long along X and 6 m wide. Junction, tee and bend tiles are
6 m square. The asphalt is at 0.07 m. The curb tops are at 0.158 m and meet the
2 m sidewalk tiles. A layby straight has no curb at +Z. A parking or bus bay is
4 x 2 m and continues the layby at 0.07 m. The taper joins a 6 m avenue at
X = +2 to the 2 m lane road at X = -2. The subway entrance is 2 x 4 m with its
stair head at +Z. Its street rim is 1.8 m above its base: put it at Y = -1.642.
"""

from math import atan2, cos, pi, sin, sqrt

from mathutils import Matrix
from polykit import V, X, Y, Z
from props_environment_sim_streets import blob, faceted_sedan, limb, street_hornbeam, street_maple, tire, wheel_arch

P = 2.958
GROUND = 2.8


def _box(p, x0, x1, y0, y1, z0, z1, region, **options):
    x0, x1 = sorted((x0, x1))
    y0, y1 = sorted((y0, y1))
    z0, z1 = sorted((z0, z1))
    p.box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), region, **options)


def _span(p, x0, x1, y0, y1, role, depth=0.2, z=0.0, **options):
    x0, x1 = sorted((x0, x1))
    p.box(((x0 + x1) / 2, (y0 + y1) / 2, z), (x1 - x0, y1 - y0, depth), role, **options)


def _arm(p, which):
    """Place a bay that spans X = -1..0.8 as one arm of a corner."""
    if which == 'x':
        return p.placed(Matrix.Translation((0, 0, -0.9)) @ Matrix.Rotation(pi, 4, 'Y'))
    return p.placed(Matrix.Translation((-0.9, 0, 0)) @ Matrix.Rotation(-pi / 2, 4, 'Y'))


def _corner(p, bay, pier, height, role, band=None):
    """Two arms of `bay` with a corner pier. `band` is (height, region) for a string course."""
    for which in ('x', 'z'):
        with _arm(p, which):
            bay(p, -1, 0.8)
    p.box((-0.9, height / 2, -0.9), (pier, height, pier), role, cap_start=False)
    if band:
        h, region = band
        p.box((-0.9, h / 2, -0.9), (0.26, h, 0.26), region, cap_start=False)


def _prism_poly(p, points, y0, y1, region, *, top=True, ao=0.0):
    """Extrude a convex XZ outline from y0 to y1."""
    rings = [[V(x, y, z) for x, z in points] for y in (y0, y1)]
    p.loft(rings, region, cap_end=top, ao=ao)


def _quad(p, points, region, toward, ao=0.0):
    p.face([p.vert(V(*point)) for point in points], region, toward=V(*toward), ao=ao)


def _post(p, x, z, y0, y1, r0, r1, n, region, **options):
    p.prism((x, y0, z), (x, y1, z), r0, r1, n, region, up=Z, **options)


def _wheels(p, z, half_track, radius, width, region='secondary'):
    for side in (-1, 1):
        x = side * half_track
        p.prism((x - width / 2, radius, z), (x + width / 2, radius, z), radius, radius, 6, region, up=Y)
        p.prism((x + side * width / 2, radius, z), (x + side * (width / 2 + 0.02), radius, z),
                radius * 0.45, radius * 0.45, 6, 'metal', up=Y)


# ---- Brick apartment storeys ------------------------------------------------------------

def _brick_shop_window(p, x0, x1):
    for a, b in ((x0, x0 + 0.22), (x1 - 0.22, x1)):
        _span(p, a, b, 0, GROUND, 'primary', depth=0.24)
    a, b = x0 + 0.22, x1 - 0.22
    _span(p, a, b, 0, 0.5, 'skin', cap_start=False)
    _span(p, a, b, 0.5, 2.2, 'eye', depth=0.06, z=-0.02)
    _span(p, a, b, 0.5, 0.57, 'skin', depth=0.32, z=0.03)
    _span(p, a, b, 1.84, 1.9, 'metal', depth=0.1)
    _span(p, (a + b) / 2 - 0.03, (a + b) / 2 + 0.03, 0.57, 2.2, 'metal', depth=0.1)
    _span(p, x0, x1, 2.2, 2.72, 'accent', depth=0.26, z=0.02)
    _span(p, x0, x1, 2.72, GROUND, 'skin', depth=0.34, z=0.03)
    # Plaster facings on the room side of the piers and the fascia, so a shop interior shows no brick.
    for a, b in ((x0, x0 + 0.22), (x1 - 0.22, x1)):
        _span(p, a, b, 0.012, 2.2, 'skin', depth=0.012, z=-0.128, cap_start=False)
    _span(p, x0, x1, 2.2, GROUND, 'skin', depth=0.012, z=-0.142, cap_start=False)


def prop_sim_env_brick_shopfront(p):
    _brick_shop_window(p, -1, 1)


def prop_sim_env_brick_shop_door(p):
    # The 1.3 m opening has a 2.2 m head. The glazed leaf stands open inside the left jamb.
    for side in (-1, 1):
        _span(p, side * 0.78, side * 1, 0, GROUND, 'primary', depth=0.24)
        _span(p, side * 0.65, side * 0.78, 0, 2.2, 'metal', depth=0.12)
    p.box((-0.6, 1.11, -0.46), (0.05, 2.06, 0.80), 'eye')
    p.box((-0.6, 0.12, -0.46), (0.07, 0.22, 0.82), 'metal')
    _span(p, -1, 1, 2.2, 2.72, 'accent', depth=0.26, z=0.02)
    _span(p, -1, 1, 2.72, GROUND, 'skin', depth=0.34, z=0.03)
    _span(p, -0.65, 0.65, 0, 0.012, 'skin', depth=0.3, cap_start=False)


def _brick_upper(p, x0, x1, windows=None):
    if windows is None:
        windows = (-0.5, 0.5) if x1 - x0 > 1.9 else ((x0 + x1) / 2,)
    _span(p, x0, x1, 0, 0.158, 'skin', depth=0.26, cap_start=False)
    _span(p, x0, x1, 0.158, 0.95, 'primary')
    _span(p, x0, x1, 2.35, P, 'primary')
    edges = [x0] + [e for c in windows for e in (c - 0.32, c + 0.32)] + [x1]
    for a, b in zip(edges[::2], edges[1::2]):
        if b - a > 0.01:
            _span(p, a, b, 0.95, 2.35, 'primary')
    for c in windows:
        _span(p, c - 0.32, c + 0.32, 0.95, 2.35, 'eye', depth=0.06, z=-0.03)
        _span(p, c - 0.32, c + 0.32, 1.74, 1.79, 'metal', depth=0.1, z=-0.03)
        _span(p, c - 0.38, c + 0.38, 0.91, 0.97, 'skin', depth=0.3, z=0.03)
        _span(p, c - 0.38, c + 0.38, 2.35, 2.47, 'skin', depth=0.24)


def prop_sim_env_brick_upper(p):
    _brick_upper(p, -1, 1)
    p.box((-0.5, 1.02, 0.2), (0.62, 0.14, 0.18), 'secondary')
    for x in (-0.68, -0.5, -0.32):
        p.box((x, 1.17, 0.2), (0.16, 0.16, 0.14), 'hair', corner=0.04)


def prop_sim_env_brick_balcony(p):
    _span(p, -1, 1, 0, 0.158, 'skin', depth=0.26, cap_start=False)
    for side in (-1, 1):
        _span(p, side * 0.5, side * 1, 0.158, 2.45, 'primary')
    _span(p, -1, 1, 2.45, P, 'primary')
    _span(p, -0.5, 0.5, 0.158, 2.45, 'eye', depth=0.06, z=-0.03)
    _span(p, -0.03, 0.03, 0.158, 2.45, 'metal', depth=0.1, z=-0.03)
    _span(p, -0.56, 0.56, 2.45, 2.57, 'skin', depth=0.24)
    p.box((0, 0.10, 0.44), (1.56, 0.12, 0.68), 'skin')
    p.box((0, 1.07, 0.76), (1.56, 0.05, 0.05), 'metal')
    for x in (-0.76, 0.76):
        p.box((x, 1.07, 0.44), (0.05, 0.05, 0.68), 'metal')
    for x in (-0.76, -0.38, 0, 0.38, 0.76):
        p.box((x, 0.61, 0.76), (0.035, 0.88, 0.035), 'metal')
    p.box((0.52, 0.30, 0.62), (0.44, 0.28, 0.20), 'secondary')
    p.box((0.52, 0.52, 0.62), (0.40, 0.22, 0.18), 'hair', corner=0.05, taper=0.8)


def prop_sim_env_brick_rear(p):
    # A service wall with a small window, a down pipe and an air conditioning unit.
    _span(p, -1, 1, 0, 0.158, 'skin', depth=0.26, cap_start=False)
    _span(p, -1, 1, 0.158, 1.2, 'primary')
    _span(p, -1, 1, 2.2, P, 'primary')
    _span(p, -1, 0.05, 1.2, 2.2, 'primary')
    _span(p, 0.55, 1, 1.2, 2.2, 'primary')
    _span(p, 0.05, 0.55, 1.2, 2.2, 'eye', depth=0.06, z=-0.03)
    _span(p, 0.0, 0.6, 1.16, 1.22, 'skin', depth=0.28, z=0.02)
    _span(p, 0.0, 0.6, 2.2, 2.3, 'skin', depth=0.24)
    _post(p, -0.78, 0.17, 0, P, 0.045, 0.045, 6, 'metal')
    for h in (0.8, 2.1):
        p.box((-0.78, h, 0.13), (0.14, 0.06, 0.1), 'secondary')
    p.box((0.3, 0.74, 0.29), (0.62, 0.42, 0.38), 'skin')
    p.plate(V(0.3, 0.74, 0.48), Z, Y, 0.48, 0.30, 0.02, 'secondary', shrink=0.9)
    p.box((0.3, 0.50, 0.24), (0.66, 0.04, 0.32), 'metal')


def prop_sim_env_brick_corner_shop(p):
    _corner(p, _brick_shop_window, 0.2, GROUND, 'primary')
    p.box((-0.9, 2.46, -0.9), (0.26, 0.52, 0.26), 'accent', cap_start=False)
    p.box((-0.9, 2.76, -0.9), (0.34, 0.08, 0.34), 'skin', cap_start=False)


def prop_sim_env_brick_corner_upper(p):
    _corner(p, _brick_upper, 0.2, P, 'primary', band=(0.158, 'skin'))
    for i in range(4):
        y = 0.40 + 0.62 * i
        long = 0.42 if i % 2 else 0.28
        p.box((-1 + long / 2, y, -1.0), (long, 0.30, 0.06), 'skin', cap_start=False)
        p.box((-1.0, y, -1 + (0.28 if i % 2 else 0.42) / 2), (0.06, 0.30, 0.28 if i % 2 else 0.42),
              'skin', cap_start=False)


def _brick_parapet(p, x0, x1):
    _span(p, x0, x1, 0, 0.16, 'skin', depth=0.34, z=0.03, cap_start=False)
    _span(p, x0, x1, 0.16, 0.74, 'primary')
    _span(p, x0, x1, 0.74, 0.84, 'skin', depth=0.28)


def prop_sim_env_brick_parapet(p):
    _brick_parapet(p, -1, 1)
    p.box((0, 0.45, 0.11), (0.9, 0.18, 0.03), 'skin')


def prop_sim_env_brick_parapet_corner(p):
    _corner(p, _brick_parapet, 0.2, 0.74, 'primary', band=(0.16, 'skin'))
    p.box((-0.9, 0.82, -0.9), (0.34, 0.16, 0.34), 'skin', cap_start=False)


# ---- Stone office storeys ---------------------------------------------------------------

def _office_upper(p, x0, x1):
    piers = (x0, x1) if x1 - x0 < 1.9 else (x0, 0, x1)
    _span(p, x0, x1, 0, 0.76, 'secondary', depth=0.14, z=-0.02, cap_start=False)
    _span(p, x0, x1, 0.76, 2.62, 'eye', depth=0.06, z=-0.04)
    _span(p, x0, x1, 0.70, 0.78, 'skin', depth=0.22)
    _span(p, x0, x1, 2.16, 2.2, 'metal', depth=0.1, z=-0.04)
    _span(p, x0, x1, 2.62, P, 'skin', depth=0.24)
    for c in piers:
        a, b = max(x0, c - 0.15), min(x1, c + 0.15)
        _span(p, a, b, 0, 2.62, 'skin', depth=0.28, cap_start=False)
    for c in sorted({(piers[0] + piers[1]) / 2, (piers[-2] + piers[-1]) / 2}):
        _span(p, c - 0.025, c + 0.025, 0.78, 2.62, 'metal', depth=0.1, z=-0.04)


def prop_sim_env_office_upper(p):
    _office_upper(p, -1, 1)


def _office_base(p, x0, x1):
    c = (x0 + x1) / 2
    half = (x1 - x0) / 2 - 0.36
    for a, b in ((x0, c - half), (c + half, x1)):
        _span(p, a, b, 0, 2.3, 'skin', depth=0.28, cap_start=False)
        for h in (0.86, 1.5):
            _span(p, a, b, h, h + 0.04, 'primary', depth=0.29)
    _span(p, c - half, c + half, 0, 0.5, 'primary', depth=0.24, cap_start=False)
    _span(p, c - half, c + half, 0.5, 2.3, 'eye', depth=0.06, z=-0.03)
    for x in (c - half / 3, c + half / 3):
        _span(p, x - 0.025, x + 0.025, 0.5, 2.3, 'metal', depth=0.1, z=-0.03)
    _span(p, x0, x1, 2.3, GROUND, 'skin', depth=0.3, z=0.02)
    _span(p, x0, x1, 2.46, 2.56, 'primary', depth=0.32, z=0.02)
    p.box((c, 2.3, 0.1), (0.24, 0.26, 0.12), 'skin', taper=(1.3, 1))


def prop_sim_env_office_base(p):
    _office_base(p, -1, 1)


def prop_sim_env_office_entry(p):
    # A 1.4 m clear entry with open glazed leaves and a canopy on two rods.
    for side in (-1, 1):
        _span(p, side * 0.7, side * 1, 0, 2.3, 'skin', depth=0.28, cap_start=False)
        p.box((side * 0.665, 1.08, -0.34), (0.05, 2.0, 0.6), 'eye')
        p.prism((side * 0.8, 2.86, 0.14), (side * 0.8, 2.4, 0.92), 0.025, 0.025, 4, 'metal')
    _span(p, -0.7, 0.7, 2.3, 2.34, 'metal', depth=0.12)
    _span(p, -1, 1, 2.3, GROUND, 'skin', depth=0.3, z=0.02)
    _span(p, -1, 1, 2.46, 2.56, 'primary', depth=0.32, z=0.02)
    p.box((0, 2.42, 0.56), (2.1, 0.09, 0.84), 'secondary')
    p.box((0, 2.48, 0.97), (2.1, 0.08, 0.04), 'accent')
    _span(p, -0.7, 0.7, 0, 0.012, 'primary', depth=0.3, cap_start=False)


def prop_sim_env_office_corner_base(p):
    _corner(p, _office_base, 0.24, GROUND, 'skin')


def prop_sim_env_office_corner_upper(p):
    _corner(p, _office_upper, 0.3, P, 'skin')


def _office_cornice(p, x0, x1):
    _span(p, x0, x1, 0, 0.62, 'skin', cap_start=False)
    _span(p, x0, x1, 0.14, 0.22, 'secondary', depth=0.22)
    _span(p, x0, x1, 0.62, 0.80, 'skin', depth=0.56, z=0.12)


def prop_sim_env_office_cornice(p):
    _office_cornice(p, -1, 1)


def prop_sim_env_office_cornice_corner(p):
    _corner(p, _office_cornice, 0.2, 0.62, 'skin')
    p.box((-0.9, 0.71, -0.9), (0.56, 0.18, 0.56), 'skin', cap_start=False)


# ---- Curtain tower ------------------------------------------------------------------------

def _tower_storey(p, x0, x1):
    _span(p, x0, x1, 0, 0.72, 'secondary', depth=0.24, cap_start=False)
    _span(p, x0, x1, 0.72, P, 'eye', depth=0.08)
    _span(p, x0, x1, 0.72, 0.78, 'metal', depth=0.14)
    for x in (x0 + 0.03, (x0 + x1) / 2, x1 - 0.03):
        _span(p, x - 0.03, x + 0.03, 0.72, P, 'metal', depth=0.22)


def prop_sim_env_tower_storey(p):
    _tower_storey(p, -1, 1)


def prop_sim_env_tower_storey_corner(p):
    _corner(p, _tower_storey, 0.34, P, 'skin')


def _tower_lobby(p, x0, x1):
    _span(p, x0, x1, 0, 0.14, 'metal', depth=0.22, cap_start=False)
    _span(p, x0, x1, 0.14, 2.5, 'eye', depth=0.06)
    _span(p, x0, x1, 2.5, GROUND, 'secondary', depth=0.26)
    for x in (x0 + 0.03, (x0 + x1) / 2, x1 - 0.03):
        _span(p, x - 0.03, x + 0.03, 0.14, 2.5, 'metal', depth=0.12)


def prop_sim_env_tower_lobby(p):
    # The 1.4 m entry is open. The canopy reaches the curb side of the sidewalk.
    for side in (-1, 1):
        _span(p, side * 0.7, side * 1, 0, 2.5, 'eye', depth=0.06)
        _span(p, side * 0.73, side * 0.67, 0, 2.5, 'metal', depth=0.14)
        _span(p, side * 1, side * 0.97, 0, 2.5, 'metal', depth=0.14)
    _span(p, -1, 1, 2.5, GROUND, 'secondary', depth=0.26)
    p.box((0, 2.58, 0.7), (2.0, 0.1, 1.2), 'metal')
    p.box((0, 2.66, 1.28), (2.0, 0.14, 0.05), 'accent')
    _span(p, -0.7, 0.7, 0, 0.012, 'metal', depth=0.3, cap_start=False)


def prop_sim_env_tower_lobby_corner(p):
    _corner(p, _tower_lobby, 0.34, GROUND, 'skin')


def prop_sim_env_tower_crown(p):
    # The crown covers the 6 m plan. A plant room and a mast stand back from the parapet.
    p.box((0, 0.1, 0), (6, 0.2, 6), 'secondary', cap_start=False)
    for x, z, w, d in ((0, -2.9, 6, 0.2), (0, 2.9, 6, 0.2), (-2.9, 0, 0.2, 5.6), (2.9, 0, 0.2, 5.6)):
        p.box((x, 0.55, z), (w, 0.7, d), 'metal', cap_start=False)
    p.box((-0.4, 1.3, -0.4), (3.6, 2.2, 3.6), 'skin', cap_start=False)
    for h in (0.85, 1.55):
        p.box((-0.4, h, -0.4), (3.64, 0.12, 3.64), 'secondary', cap_start=False)
    p.box((-0.4, 2.55, -0.4), (3.0, 0.3, 3.0), 'metal', taper=0.8)
    p.box((1.9, 0.65, 1.9), (1.2, 0.9, 1.2), 'secondary', cap_start=False)
    p.plate(V(1.9, 0.65, 2.5), Z, Y, 1.0, 0.7, 0.02, 'metal', shrink=0.9)
    _post(p, -0.4, -0.4, 2.7, 7.6, 0.14, 0.05, 6, 'metal')
    for h in (4.2, 5.8):
        p.box((-0.4, h, -0.4), (0.7, 0.05, 0.05), 'metal')
    p.lathe([(0.09, 7.6), (0.11, 7.7)], 6, 'accent', center=(-0.4, 0, -0.4), cap_end=True)


# ---- Fire escape and roof access ----------------------------------------------------

def _escape_deck(p, y):
    p.box((-0.35, y - 0.05, 0.55), (1.3, 0.1, 0.9), 'secondary')
    p.box((0.65, y - 0.05, 0.24), (0.7, 0.1, 0.28), 'secondary')
    p.box((0, y + 0.95, 0.98), (2.0, 0.05, 0.05), 'metal')
    for x in (-0.98, 0.98):
        p.box((x, y + 0.95, 0.56), (0.05, 0.05, 0.84), 'metal')
        p.box((x, y + 0.47, 0.98), (0.05, 1.0, 0.05), 'metal')
    p.box((0, y + 0.5, 0.98), (2.0, 0.04, 0.03), 'metal')
    for x in (-0.9, 0.9):
        p.prism((x, y - 0.75, 0.12), (x, y - 0.1, 0.92), 0.025, 0.025, 4, 'metal', up=X)


def prop_sim_env_fire_escape_drop(p):
    # The lowered ladder stands on the sidewalk. The deck is level with the first upper floor.
    deck = P
    _escape_deck(p, deck)
    for x in (0.45, 0.85):
        p.box((x, (deck + 0.9) / 2, 0.66), (0.05, deck + 0.9, 0.05), 'metal', cap_start=False)
    for i in range(9):
        p.box((0.65, 0.3 + 0.33 * i, 0.66), (0.4, 0.035, 0.035), 'metal')
    p.box((0.65, deck + 0.8, 0.85), (0.24, 0.3, 0.12), 'secondary')


def prop_sim_env_fire_escape_flight(p):
    # The flight climbs from the deck below at -X to the open end of this deck at +X.
    _escape_deck(p, P)
    for z in (0.37, 0.93):
        p.prism((-0.82, 0.03, z), (0.82, P - 0.1, z), 0.03, 0.03, 4, 'metal', up=Z)
    for i in range(7):
        t = (i + 0.5) / 7
        p.box((-0.82 + 1.64 * t, (P - 0.1) * t, 0.65), (0.2, 0.035, 0.56), 'metal')
    p.prism((-0.82, 0.9, 0.96), (0.82, P + 0.85, 0.96), 0.02, 0.02, 4, 'metal', up=Z)


def prop_sim_env_roof_ladder(p):
    # The ladder rises from the top deck and turns over the parapet coping.
    top = P + 0.72
    for x in (-0.2, 0.2):
        p.box((x, top / 2, 0.24), (0.05, top, 0.05), 'metal', cap_start=False)
        p.prism((x, top, 0.24), (x, top + 0.45, 0.02), 0.025, 0.025, 4, 'metal', up=X)
        p.prism((x, top + 0.45, 0.02), (x, top + 0.2, -0.36), 0.025, 0.025, 4, 'metal', up=X)
    for i in range(11):
        p.box((0, 0.3 + 0.31 * i, 0.24), (0.4, 0.03, 0.03), 'metal')


def prop_sim_env_roof_access(p):
    # A stair head with a door at +Z and a vent pipe.
    p.box((0, 1.1, 0), (1.8, 2.2, 1.6), 'skin', cap_start=False)
    p.box((0, 2.29, 0.05), (2.0, 0.16, 1.8), 'secondary', taper=(1, 0.86))
    p.box((-0.3, 1.0, 0.8), (0.86, 2.0, 0.06), 'secondary')
    p.box((-0.3, 0.98, 0.83), (0.72, 1.92, 0.04), 'metal')
    p.box((-0.04, 1.0, 0.86), (0.06, 0.12, 0.04), 'skin')
    p.box((0.55, 1.75, 0.82), (0.4, 0.3, 0.04), 'eye')
    _post(p, 0.6, -0.4, 2.3, 3.0, 0.09, 0.09, 6, 'metal')
    p.lathe([(0.16, 3.0), (0.14, 3.1)], 6, 'secondary', center=(0.6, 0, -0.4), cap_end=True)


def prop_sim_env_roof_tank(p):
    # A timber water tank on a steel stand.
    for x in (-0.6, 0.6):
        for z in (-0.6, 0.6):
            p.box((x, 0.8, z), (0.12, 1.6, 0.12), 'metal', cap_start=False)
    p.box((0, 1.62, 0), (1.6, 0.08, 1.6), 'secondary')
    p.lathe([(0.86, 1.66), (0.86, 3.3), (0.92, 3.36)], 8, 'primary', cap_start=True)
    p.lathe([(0.92, 3.36), (0.05, 3.9)], 8, 'secondary', cap_start=True, cap_end=True)
    for h in (2.1, 2.85):
        p.lathe([(0.885, h), (0.885, h + 0.06)], 8, 'metal')
    p.box((0.3, 2.7, 0.88), (0.05, 2.2, 0.05), 'metal')


# ---- Avenue roads -------------------------------------------------------------------------

def _asphalt(p, w, d):
    p.box((0, 0.035, 0), (w, 0.07, d), 'secondary', ao=-0.12, cap_start=False)


def _curb(p, x0, x1, z0, z1, top=0.158):
    p.box(((x0 + x1) / 2, top / 2, (z0 + z1) / 2), (x1 - x0, top, z1 - z0), 'metal', ao=-0.04, cap_start=False)


def _mark(p, x, z, w, d, region='skin', ao=0.12):
    p.plate(V(x, 0.07, z), Y, Z, w, d, 0.008, region, shrink=0.96, ao=ao)


def _avenue(p, curbs=(-1, 1)):
    _asphalt(p, 4, 6)
    for side in curbs:
        _curb(p, -2, 2, side * 2.85, side * 3)
    for x in (-1, 1):
        _mark(p, x, 0, 1.2, 0.12)


def prop_sim_env_avenue_straight(p):
    _avenue(p)
    for side in (-1, 1):
        _mark(p, 0, side * 2.62, 4, 0.1, ao=0.06)


def prop_sim_env_avenue_layby(p):
    # The +Z curb is open to a parking or bus bay. The broken line marks the bay edge.
    _avenue(p, curbs=(-1,))
    _mark(p, 0, -2.62, 4, 0.1, ao=0.06)
    for x in (-1.25, 0.25, 1.75):
        _mark(p, x, 2.8, 0.5 if x > 1.5 else 1.0, 0.1, ao=0.06)


def prop_sim_env_avenue_crossing(p):
    # The curb drops to 0.09 m at the 2.6 m crossing.
    _asphalt(p, 4, 6)
    for side in (-1, 1):
        z0, z1 = sorted((side * 2.85, side * 3))
        for a, b in ((-2, -1.3), (1.3, 2)):
            _curb(p, a, b, z0, z1)
        _curb(p, -1.3, 1.3, z0, z1, top=0.09)
    for z in (-2.25, -1.35, -0.45, 0.45, 1.35, 2.25):
        _mark(p, 0, z, 2.5, 0.45, ao=0.14)
    for side in (-1, 1):
        _mark(p, side * 1.7, side * -1.425, 0.16, 2.7, ao=0.1)


def prop_sim_env_avenue_tram(p):
    _avenue(p)
    for z in (-1.925, -0.925, 0.925, 1.925):
        p.plate(V(0, 0.07, z), Y, Z, 4, 0.09, 0.006, 'metal', shrink=0.9, ao=0.06)
        p.plate(V(0, 0.07, z + (0.09 if z > 0 else -0.09)), Y, Z, 4, 0.05, 0.004, 'secondary', shrink=0.9, ao=-0.1)


def _stop_line(p, x, z, w, d):
    _mark(p, x, z, w, d, ao=0.14)


def prop_sim_env_avenue_junction(p):
    _asphalt(p, 6, 6)
    for sx in (-1, 1):
        for sz in (-1, 1):
            _curb(p, *sorted((sx * 2.85, sx * 3)), *sorted((sz * 2.85, sz * 3)))
    _stop_line(p, 2.7, -1.45, 0.3, 2.7)
    _stop_line(p, -2.7, 1.45, 0.3, 2.7)
    _stop_line(p, 1.45, 2.7, 2.7, 0.3)
    _stop_line(p, -1.45, -2.7, 2.7, 0.3)


def prop_sim_env_avenue_tee(p):
    # The through road runs along X. The branch leaves at +Z.
    _asphalt(p, 6, 6)
    _curb(p, -3, 3, -3, -2.85)
    for sx in (-1, 1):
        _curb(p, *sorted((sx * 2.85, sx * 3)), 2.85, 3)
    _stop_line(p, 1.45, 2.7, 2.7, 0.3)
    for x in (-2.2, 2.2):
        _mark(p, x, 0, 1.2, 0.12)


def prop_sim_env_avenue_bend(p):
    # The road enters at +X and leaves at +Z. The outer curb follows a 5.7 m radius.
    _asphalt(p, 6, 6)
    cx = cz = 2.85
    n = 8
    arc = [(cx - 5.7 * cos(t), cz - 5.7 * sin(t)) for t in (pi * i / (2 * n) for i in range(n + 1))]
    outer = [(cx - 5.85 * cos(t), cz - 5.85 * sin(t)) for t in (pi * i / (2 * n) for i in range(n + 1))]
    for i in range(n):
        a, b = arc[i], arc[i + 1]
        c, d = outer[i + 1], outer[i]
        _prism_poly(p, [a, b, c, d], 0.07, 0.158, 'metal', ao=-0.04)
    corner = (-3, -3)
    fan = outer
    for a, b in zip(fan, fan[1:]):
        _quad(p, [(corner[0], 0.158, corner[1]), (a[0], 0.158, a[1]), (b[0], 0.158, b[1])], 'skin', Y, ao=-0.04)
    _quad(p, [(-3, 0, -3), (-3, 0, 2.85), (-3, 0.158, 2.85), (-3, 0.158, -3)], 'skin', -X)
    _quad(p, [(-3, 0, -3), (2.85, 0, -3), (2.85, 0.158, -3), (-3, 0.158, -3)], 'skin', -Z)
    _curb(p, -3, -2.85, 2.85, 3)
    _curb(p, 2.85, 3, -3, -2.85)
    _curb(p, 2.85, 3, 2.85, 3)
    for t in (0.18, 0.5, 0.82):
        a = t * pi / 2
        x, z = cx - 2.85 * cos(a), cz - 2.85 * sin(a)
        direction = V(sin(a), 0, -cos(a))
        p.plate(V(x, 0.07, z), Y, direction, 0.12, 1.0, 0.008, 'skin', shrink=0.96, ao=0.12)


def prop_sim_env_avenue_taper(p):
    # The 6 m avenue at +X narrows to the 2 m lane road at -X.
    _asphalt(p, 4, 6)
    for side in (-1, 1):
        face = [(-2, side * 0.88), (2, side * 2.85), (2, side * 3.0), (-2, side * 1.0)]
        _prism_poly(p, face if side > 0 else face[::-1], 0.07, 0.158, 'metal', ao=-0.04)
        fill = [(-2, side * 1.0), (2, side * 3.0), (-2, side * 3.0)]
        _prism_poly(p, fill if side > 0 else fill[::-1], 0.0, 0.158, 'skin', ao=-0.04)
    for x in (-1, 1):
        _mark(p, x, 0, 1.2, 0.12)


def prop_sim_env_parking_bay(p):
    # A 4 x 2 m parallel bay. The bay faces the layby at -Z and the sidewalk at +Z.
    p.box((0, 0.035, 0), (4, 0.07, 2), 'secondary', ao=-0.1, cap_start=False)
    _curb(p, -2, 2, 0.85, 1)
    _mark(p, -1.92, -0.55, 0.1, 0.6)
    _mark(p, -1.92, 0.55, 0.1, 0.4)
    _mark(p, 0, 0.72, 4, 0.08, ao=0.06)


def prop_sim_env_bus_bay(p):
    p.box((0, 0.035, 0), (4, 0.07, 2), 'primary', ao=-0.16, cap_start=False)
    _curb(p, -2, 2, 0.85, 1, top=0.18)
    _mark(p, 0, -0.9, 4, 0.12, region='accent', ao=0.1)
    for x in (-1.2, -0.4, 0.4, 1.2):
        _mark(p, x, -0.2, 0.5, 0.12, region='accent', ao=0.1)


def prop_sim_env_subway_entrance(p):
    # The stair falls 1.7 m along -Z to a gate line. Past the gates an escalator falls another 1.1 m
    # under the street. The rim is the street level. The lowest point is 1.1 m below the stair base.
    rim, landing = 1.8, 0.1
    for x in (-0.9, 0.9):
        p.box((x, 1.375, 0), (0.2, 2.75, 4), 'skin', cap_start=False)
        p.box((x, 2.78, 0), (0.26, 0.06, 4.04), 'metal')
        inner = -0.795 if x < 0 else 0.795
        face = X if x < 0 else -X
        # Flat tile panels: no edge faces, so no lit strip shows along the top of the wall.
        for y0, y1, off, region, ao in ((0.2, 1.8, 0.004, 'skin', 0.08), (1.05, 1.19, 0.008, 'accent', 0.1)):
            u = inner + face.x * off
            p.face([p.vert(V(u, y, z)) for y, z in ((y0, 0.6), (y0, -1.8), (y1, -1.8), (y1, 0.6))], region, toward=face, ao=ao)
        p.prism((inner + face.x * 0.06, 2.75, 1.95), (inner + face.x * 0.06, 0.95, -0.62), 0.025, 0.025, 4,
                'metal', up=X)
    for x0, x1 in ((-0.8, -0.6), (0.6, 0.8)):
        p.box(((x0 + x1) / 2, 1.375, -1.9), (x1 - x0, 2.75, 0.2), 'skin', cap_start=False)
    p.box((0, 2.2, -1.9), (1.2, 1.1, 0.2), 'skin')
    p.box((0, 2.78, -1.9), (1.6, 0.06, 0.26), 'metal')
    p.box((0, landing / 2, -1.25), (1.6, landing, 1.1), 'metal', cap_start=False)
    rise = (rim - landing) / 9
    for i in range(9):
        top = rim - rise * i
        p.box((0, top / 2, 1.85 - 0.3 * i), (1.6, top, 0.3), 'secondary' if i % 2 else 'metal', cap_start=False)
    # A roundel over the opening and three ticket gates on the landing.
    p.plate(V(0, 2.12, -1.79), Z, Y, 0.62, 0.62, 0.03, 'accent', corner=0.18, shrink=1.0, ao=0.12)
    p.plate(V(0, 2.12, -1.76), Z, Y, 0.78, 0.16, 0.02, 'secondary', shrink=1.0)
    for x in (-0.62, 0, 0.62):
        p.box((x, 0.58, -1.25), (0.16, 0.96, 0.56), 'metal', cap_start=False)
        p.box((x, 1.07, -1.25), (0.18, 0.04, 0.58), 'secondary')
        p.box((x, 1.0, -1.02), (0.12, 0.08, 0.02), 'accent', ao=0.2)
    for x in (-0.31, 0.31):
        p.box((x, 0.72, -1.3), (0.44, 0.5, 0.02), 'eye', ao=0.1)
    # The escalator falls past the opening into a lit concourse wall.
    for x in (-0.62, 0.62):
        # The escalator side walls reach the opening jambs at X = +/-0.8, so no slit opens beside them.
        a, b = sorted((x - 0.1 * (1 if x > 0 else -1), x + 0.2 * (1 if x > 0 else -1)))
        p.loft([[V(a, y0, z), V(b, y0, z), V(b, y1, z), V(a, y1, z)]
                for z, y0, y1 in ((-1.9, -1.1, 1.64), (-3.1, -1.1, 0.7))], 'skin', ao=-0.12)
    p.loft([[V(-0.72, y, z), V(0.72, y, z), V(0.72, y + 0.1, z), V(-0.72, y + 0.1, z)]
            for z, y in ((-2.0, 1.64), (-3.1, 0.7))], 'secondary', ao=-0.06)
    p.loft([[V(-0.5, y - 0.12, z), V(0.5, y - 0.12, z), V(0.5, y, z), V(-0.5, y, z)]
            for z, y in ((-1.85, landing), (-3.0, -1.0))], 'metal', cap_end=True, ao=0.04)
    p.loft([[V(-0.06, y - 0.1, z), V(0.06, y - 0.1, z), V(0.06, y + 0.8, z), V(-0.06, y + 0.8, z)]
            for z, y in ((-1.85, landing), (-3.0, -1.0))], 'secondary', cap_start=True, ao=0.04)
    p.box((0, -0.25, -3.12), (1.44, 1.9, 0.04), 'skin', ao=0.16)
    p.box((0, 0.5, -3.08), (0.8, 0.1, 0.03), 'accent', ao=0.2)
    p.loft([[V(-0.3, y - 0.03, z), V(0.3, y - 0.03, z), V(0.3, y, z), V(-0.3, y, z)]
            for z, y in ((-2.1, 1.6), (-3.0, 0.78))], 'accent', ao=0.25)
    for x in (-0.9, 0.9):
        _post(p, x, 1.9, 2.81, 4.2, 0.05, 0.05, 6, 'metal')
        p.lathe([(0.05, 4.2), (0.16, 4.3), (0.16, 4.46), (0.05, 4.56)], 6, 'accent', center=(x, 0, 1.9),
                cap_end=True)
    p.box((0, 3.9, 1.9), (1.7, 0.36, 0.08), 'secondary')
    p.plate(V(0, 3.9, 1.94), Z, Y, 0.9, 0.24, 0.02, 'accent', shrink=0.9)


# ---- Service and emergency vehicles ------------------------------------------------------

def _wheel(p, x, z, radius, width, side):
    """A tire with a hub. `side` is -1 or 1. The outer face is at `x`."""
    inner = x - side * width
    p.prism((inner, radius, z), (x, radius, z), radius, radius, 8, 'secondary', up=Y)
    p.prism((x, radius, z), (x + side * 0.015, radius, z), radius * 0.55, radius * 0.5, 6, 'metal', up=Y,
            cap_start=False)


def _arch(p, x, z, radius, y, side, region='secondary'):
    """A dark wheel-arch flare on a body side."""
    points = [(z + radius * cos(a), y + radius * sin(a)) for a in (0, pi / 4, pi / 2, 3 * pi / 4, pi)]
    p.face([p.vert(V(x, h, u)) for u, h in points], region, toward=X * side, ao=-0.3)


def prop_sim_env_police_car(p):
    faceted_sedan(p, 'skin', 'secondary')
    # Sleek roof lightbar on twin stanchions.
    for sx in (-0.42, 0.42):
        p.box((sx, 1.50, -0.32), (0.08, 0.06, 0.16), 'metal')
    p.box((0, 1.55, -0.32), (1.06, 0.05, 0.24), 'secondary', bevel=0.01)
    for side, region in ((-1, 'primary'), (1, 'accent')):
        p.box((side * 0.32, 1.61, -0.32), (0.40, 0.085, 0.20), region, bevel=0.02, ao=0.18)
    p.box((0, 1.61, -0.32), (0.20, 0.085, 0.20), 'skin', ao=0.16)
    # Heavy push bumper with vertical uprights + side patrol stripe.
    p.box((0, 0.44, 2.16), (1.10, 0.08, 0.09), 'secondary')
    p.box((0, 0.62, 2.15), (0.98, 0.07, 0.08), 'secondary')
    for sx in (-0.42, 0.42):
        p.box((sx, 0.50, 2.14), (0.08, 0.38, 0.12), 'secondary', bevel=0.015)
    for side in (-1, 1):
        p.box((side * 0.90, 0.64, -0.25), (0.016, 0.07, 2.48), 'accent', ao=0.06)


def _decal(p, center, normal, w, h, region, ao=0.0, up=Y):
    """A flat painted quad just off a surface. It costs two triangles."""
    across = up.cross(normal).normalized() * (w / 2)
    lift = up * (h / 2)
    c = center + normal * 0.003
    p.face([p.vert(c + du + dv) for du, dv in ((-across, -lift), (across, -lift), (across, lift), (-across, lift))],
           region, toward=normal, ao=ao)


def prop_sim_env_ambulance(p):
    # A sculpted modular box ambulance on a beveled van cab: tapered hood, chrome grille, angled
    # headlight clusters, mirrors, framed compartment doors, roof lightbar + corner strobes, and alloy wheels.
    p.box((0, 0.36, -0.20), (1.82, 0.12, 4.42), 'secondary')
    p.box((0, 1.62, -0.95), (2.06, 1.96, 3.12), 'skin', corner=0.10, bevel=0.06, cap_start=False)
    # Roof perimeter trim rail and low AC pod on the patient box.
    p.box((0, 2.61, -0.95), (1.92, 0.05, 2.98), 'metal', ao=0.04)
    p.box((0, 2.70, -1.25), (0.96, 0.14, 1.10), 'skin', bevel=0.03, taper=(0.90, 0.92))
    for side in (-1, 1):
        face = X * side
        x = side * 1.03
        # Emergency livery stripe, upper accent line, cross emblem & framed side window.
        p.box((side * 1.038, 1.28, -0.95), (0.016, 0.22, 2.96), 'primary', ao=0.04)
        p.box((side * 1.038, 2.22, -0.95), (0.016, 0.08, 2.96), 'primary', ao=0.04)
        p.box((side * 1.044, 1.82, -0.35), (0.02, 0.50, 0.16), 'primary', ao=0.06)
        p.box((side * 1.044, 1.82, -0.35), (0.02, 0.16, 0.50), 'primary', ao=0.06)
        # Framed tinted side patient window.
        p.box((side * 1.035, 1.86, -1.92), (0.03, 0.46, 0.72), 'secondary', ao=-0.06)
        p.plate(V(side * 1.052, 1.86, -1.92), face, Y, 0.62, 0.36, 0.01, 'eye', shrink=0.96, ao=0.14)
        # Lower equipment compartment doors with chrome latches & rub rail.
        p.box((side * 1.04, 0.66, -0.78), (0.025, 0.10, 1.66), 'secondary', ao=-0.08)
        for cz in (-0.30, -1.10):
            p.plate(V(side * 1.035, 0.96, cz), face, Y, 0.68, 0.42, 0.012, 'skin', shrink=0.96, ao=-0.05)
            p.box((side * 1.05, 1.06, cz), (0.024, 0.04, 0.10), 'metal', ao=0.10)
        # Corner roof strobe beacons (front & rear).
        for z, region in ((0.52, 'accent'), (-2.40, 'primary')):
            p.box((side * 0.94, 2.66, z), (0.20, 0.11, 0.16), region, bevel=0.018, ao=0.20, cap_start=False)
        for z in (1.65, -1.75):
            body_x = 1.03 if z < 0 else 0.99
            wheel_arch(p, side * body_x, z, 0.38, side, 'skin', well=True)
            tire(p, side * (body_x + 0.016), z, 0.38, 0.26, side, n=12)
    # Curb-side entry door frame & handle.
    p.box((1.04, 1.48, -0.02), (0.02, 1.72, 0.03), 'secondary', ao=-0.16)
    p.box((1.04, 1.48, -0.96), (0.02, 1.72, 0.03), 'secondary', ao=-0.16)
    p.box((1.055, 1.42, -0.84), (0.035, 0.045, 0.16), 'metal', ao=0.10)
    # Sculpted van cab: beveled nose, tapered hood, raked windscreen, A/B pillars & mirrors.
    stations = [
        (2.52, 0.42, 0.56, 0.72, 0.88),
        (2.34, 0.34, 0.50, 1.12, 0.97),
        (1.44, 0.34, 0.48, 1.26, 0.99),
        (0.60, 0.34, 0.48, 1.26, 0.99),
    ]
    rings = [[V(-w * 0.88, b, z), V(w * 0.88, b, z), V(w * 0.98, s, z), V(w, (s + t) * 0.58, z),
              V(w * 0.92, t, z), V(-w * 0.92, t, z), V(-w, (s + t) * 0.58, z), V(-w * 0.98, s, z)]
             for z, b, s, t, w in stations]
    p.loft(rings, 'skin', cap_start=True)
    cab = [(1.46, 1.25, 1.25, 0.96, 0.96), (0.96, 1.25, 2.12, 0.96, 0.90), (0.60, 1.25, 2.16, 0.96, 0.90)]
    rings = [[V(-wb, yb, z), V(wb, yb, z), V(wt, yt, z), V(-wt, yt, z)] for z, yb, yt, wb, wt in cab]
    p.loft(rings, 'eye', ao=0.12)
    p.box((0, 2.20, 0.80), (1.88, 0.09, 0.52), 'skin', bevel=0.025)
    for side in (-1, 1):
        # 3D A-pillar & B-pillar + side mirror on stalks + door handle.
        p.prism((side * 0.96, 1.26, 1.44), (side * 0.90, 2.12, 0.96), 0.055, 0.05, 4, 'skin', up=Z)
        p.box((side * 0.95, 1.69, 0.72), (0.06, 0.86, 0.22), 'skin')
        p.box((side * 1.01, 1.06, 0.82), (0.035, 0.045, 0.14), 'metal')
        for my in (1.42, 1.62):
            p.prism((side * 0.96, my, 1.32), (side * 1.12, my, 1.36), 0.016, 0.016, 4, 'secondary', up=Y)
        p.box((side * 1.14, 1.52, 1.36), (0.08, 0.26, 0.09), 'secondary', bevel=0.015)
        # Angled wraparound headlights + amber turn signals.
        lamp = V(side * 0.28, 0.14, 1).normalized()
        p.plate(V(side * 0.62, 0.92, 2.47), lamp, Y, 0.46, 0.22, 0.022, 'secondary', shrink=0.96)
        _decal(p, V(side * 0.58, 0.92, 2.48) + lamp * 0.02, lamp, 0.28, 0.15, 'skin', ao=0.20)
        _decal(p, V(side * 0.78, 0.92, 2.44) + lamp * 0.02, lamp, 0.10, 0.15, 'primary', ao=0.14)
    # Multi-lens roof lightbar over windscreen.
    p.box((0, 2.30, 0.86), (1.42, 0.08, 0.26), 'metal', cap_start=False)
    for x, region in ((-0.52, 'primary'), (-0.18, 'skin'), (0.18, 'primary'), (0.52, 'accent')):
        p.box((x, 2.39, 0.86), (0.30, 0.095, 0.22), region, bevel=0.02, ao=0.20, cap_start=False)
    # Recessed chrome slatted grille, front bumper & license plate.
    grille = V(0, 0.18, 1).normalized()
    p.plate(V(0, 0.76, 2.49), grille, Y, 0.74, 0.30, 0.024, 'secondary', shrink=0.92, ao=-0.16)
    for y in (0.68, 0.76, 0.84):
        p.box((0, y, 2.52), (0.64, 0.024, 0.02), 'metal', ao=0.12)
    p.box((0, 0.46, 2.55), (1.94, 0.18, 0.16), 'secondary', bevel=0.025, corner=0.05)
    p.box((0, 0.50, 2.64), (0.42, 0.10, 0.016), 'skin', ao=0.14)
    # Rear split doors with framed tinted windows, taillights & step bumper.
    back = -Z
    p.box((0, 1.60, -2.51), (1.84, 1.80, 0.03), 'skin')
    p.box((0, 1.60, -2.53), (0.04, 1.76, 0.02), 'secondary', ao=-0.18)
    for x in (-0.46, 0.46):
        p.box((x, 2.00, -2.53), (0.54, 0.50, 0.025), 'secondary')
        p.plate(V(x, 2.00, -2.545), back, Y, 0.46, 0.42, 0.01, 'eye', shrink=0.96, ao=0.14)
        p.box((x * 1.94, 1.06, -2.53), (0.14, 0.34, 0.025), 'secondary')
        p.box((x * 1.94, 1.08, -2.545), (0.10, 0.24, 0.014), 'primary', ao=0.16)
    p.box((0, 1.24, -2.53), (1.50, 0.12, 0.016), 'primary', ao=0.04)
    p.box((0, 0.48, -2.58), (1.98, 0.16, 0.18), 'metal', bevel=0.02, taper=(0.97, 0.92))


def prop_sim_env_garbage_truck(p):
    # Sculpted refuse compactor truck with beveled cab, mirrors, chrome grille, ribbed hopper,
    # rear hydraulic loader chute, amber beacon and 6 recessed alloy wheels.
    half = 3.3
    p.box((0, 0.34, 0), (1.92, 0.16, 6.56), 'secondary')
    # Beveled forward-control cab.
    p.box((0, 1.06, half - 0.85), (2.14, 1.36, 1.72), 'skin', bevel=0.06)
    cab = [
        [V(-1.02, 1.72, half - 0.06), V(1.02, 1.72, half - 0.06), V(1.02, 1.72, half - 1.66), V(-1.02, 1.72, half - 1.66)],
        [V(-0.96, 2.34, half - 0.32), V(0.96, 2.34, half - 0.32), V(0.96, 2.34, half - 1.64), V(-0.96, 2.34, half - 1.64)],
    ]
    p.loft(cab, 'eye', ao=0.12)
    p.box((0, 2.38, half - 0.98), (2.02, 0.09, 1.36), 'skin', bevel=0.025)
    p.box((0, 2.48, half - 0.95), (0.78, 0.10, 0.22), 'accent', bevel=0.02, ao=0.20)
    # Chrome grille, headlights & front bumper.
    p.box((0, 0.94, half + 0.02), (1.16, 0.42, 0.04), 'secondary', ao=-0.14)
    for gy in (0.82, 0.94, 1.06):
        p.box((0, gy, half + 0.042), (1.04, 0.03, 0.02), 'metal', ao=0.10)
    for side in (-1, 1):
        p.box((side * 0.78, 0.92, half + 0.02), (0.34, 0.18, 0.04), 'secondary')
        p.box((side * 0.78, 0.92, half + 0.042), (0.26, 0.13, 0.015), 'skin', ao=0.20)
        p.box((side * 1.18, 1.92, half - 0.22), (0.08, 0.34, 0.10), 'secondary', bevel=0.015)
        p.prism((side * 1.02, 1.92, half - 0.26), (side * 1.15, 1.92, half - 0.22), 0.018, 0.018, 4, 'metal', up=Y)
    p.box((0, 0.50, half + 0.06), (2.18, 0.20, 0.16), 'metal', bevel=0.02)
    # Ribbed compactor body + rear loader hopper.
    p.box((0, 1.88, -0.46), (2.22, 2.32, 3.64), 'primary', corner=0.12, bevel=0.04)
    for z in (-1.75, -0.90, -0.05, 0.80):
        p.box((0, 1.92, z), (2.30, 2.26, 0.10), 'primary', ao=-0.06)
        p.box((0, 3.04, z), (2.26, 0.08, 0.12), 'metal')
    p.box((0, 1.78, -2.74), (2.12, 2.12, 1.32), 'primary', bevel=0.04, taper=(0.95, 0.72))
    p.box((0, 0.95, -3.36), (1.92, 1.12, 0.16), 'secondary', ao=-0.12)
    for side in (-1, 1):
        p.box((side * 1.08, 1.42, -3.08), (0.10, 1.80, 0.10), 'metal')
        p.box((side * 1.13, 1.88, -0.46), (0.025, 0.18, 3.30), 'skin', ao=0.08)
        p.box((side * 0.92, 0.66, -3.40), (0.24, 0.14, 0.04), 'accent', ao=0.14)
        for axle in (-2.05, -0.95, 2.15):
            wheel_arch(p, side * 1.04, axle, 0.46, side, 'secondary', well=False)
            tire(p, side * 1.06, axle, 0.46, 0.30, side, n=12)


def prop_sim_env_fire_engine(p):
    # A full sculpted fire pumper: beveled crew cab with split raked windscreen, chrome grille & heavy
    # bumper, twin-stalk mirrors, red/blue lightbar, 3 rolled aluminum equipment shutters per side,
    # pump control bay, overhead extension ladder rack, rear hose deck & 6 recessed alloy wheels.
    half = 3.6
    p.box((0, 0.36, 0), (2.06, 0.16, 7.20), 'secondary')
    # Sculpted crew cab with beveled nose and raked split windshield.
    p.box((0, 1.18, half - 0.96), (2.32, 1.50, 1.94), 'primary', bevel=0.06)
    cab = [
        [V(-1.12, 1.90, half - 0.04), V(1.12, 1.90, half - 0.04), V(1.12, 1.90, half - 1.88), V(-1.12, 1.90, half - 1.88)],
        [V(-1.06, 2.54, half - 0.28), V(1.06, 2.54, half - 0.28), V(1.06, 2.54, half - 1.86), V(-1.06, 2.54, half - 1.86)],
    ]
    p.loft(cab, 'eye', ao=0.12)
    # Center windshield divider + A/B pillars + beveled cab roof.
    p.prism((0, 1.90, half - 0.03), (0, 2.54, half - 0.27), 0.045, 0.045, 4, 'primary', up=X)
    for side in (-1, 1):
        p.prism((side * 1.11, 1.90, half - 0.05), (side * 1.05, 2.54, half - 0.28), 0.06, 0.055, 4, 'primary', up=Z)
        p.box((side * 1.10, 2.22, half - 1.06), (0.07, 0.64, 0.14), 'primary')
        # Twin-stalk mirrors & cab door handles.
        for my in (2.05, 2.34):
            p.prism((side * 1.10, my, half - 0.26), (side * 1.26, my, half - 0.20), 0.018, 0.018, 4, 'metal', up=Y)
        p.box((side * 1.28, 2.20, half - 0.19), (0.08, 0.38, 0.10), 'metal', bevel=0.015)
        p.box((side * 1.18, 1.46, half - 0.88), (0.04, 0.05, 0.16), 'metal')
    p.box((0, 2.59, half - 1.06), (2.22, 0.10, 1.62), 'primary', bevel=0.03)
    # Roof emergency lightbar (red / white / blue).
    p.box((0, 2.68, half - 0.54), (1.76, 0.07, 0.28), 'metal')
    for lx, reg in ((-0.62, 'primary'), (-0.22, 'skin'), (0.22, 'skin'), (0.62, 'accent')):
        p.box((lx, 2.76, half - 0.54), (0.36, 0.11, 0.24), reg, bevel=0.02, ao=0.22)
    # Chrome slatted front grille, quad headlights, heavy front bumper & tow hooks.
    p.box((0, 1.20, half + 0.02), (1.36, 0.58, 0.05), 'metal', bevel=0.015, ao=0.06)
    for gy in (1.02, 1.14, 1.26, 1.38):
        p.box((0, gy, half + 0.05), (1.22, 0.04, 0.02), 'secondary', ao=-0.16)
    for side in (-1, 1):
        p.box((side * 0.88, 1.06, half + 0.02), (0.38, 0.22, 0.04), 'metal')
        p.box((side * 0.88, 1.06, half + 0.045), (0.28, 0.14, 0.016), 'skin', ao=0.22)
        p.box((side * 0.88, 1.32, half + 0.04), (0.22, 0.10, 0.02), 'accent', ao=0.18)
        p.box((side * 0.56, 0.56, half + 0.22), (0.10, 0.08, 0.12), 'secondary')
    p.box((0, 0.58, half + 0.12), (2.40, 0.24, 0.24), 'metal', bevel=0.025, ao=0.08)
    # Main apparatus body with pump bay, 3 slatted roll-up equipment shutters & reflective stripe.
    p.box((0, 1.54, -0.96), (2.40, 1.64, 5.28), 'primary', bevel=0.03)
    p.box((0, 2.38, -0.96), (2.34, 0.12, 5.20), 'metal', ao=0.04)
    for side in (-1, 1):
        # White reflective livery stripe along cab & body.
        p.box((side * 1.18, 0.84, half - 0.96), (0.02, 0.14, 1.88), 'skin', ao=0.10)
        p.box((side * 1.21, 0.84, -0.96), (0.02, 0.14, 5.24), 'skin', ao=0.10)
        # Central pump panel bay with control dials.
        p.box((side * 1.21, 1.62, 1.10), (0.04, 1.18, 0.84), 'secondary', ao=-0.10)
        for py in (1.36, 1.76):
            for pz in (0.88, 1.10, 1.32):
                p.prism((side * 1.23, py, pz), (side * 1.26, py, pz), 0.065, 0.065, 6, 'metal', up=Y, cap_start=False)
        # Three rolled aluminum equipment shutters with horizontal slats & pull bars.
        for sz, sw in ((-0.20, 1.30), (-1.62, 1.30), (-2.96, 1.06)):
            p.box((side * 1.21, 1.62, sz), (0.035, 1.18, sw), 'metal', ao=-0.04)
            for k in range(5):
                p.box((side * 1.232, 1.18 + 0.21 * k, sz), (0.014, 0.024, sw - 0.08), 'secondary', ao=-0.12)
            p.box((side * 1.24, 1.12, sz), (0.03, 0.035, sw * 0.65), 'secondary')
        # Recessed alloy wheels & fender arches.
        for axle in (-2.30, -1.18, 2.40):
            body_x = 1.20 if axle < 0 else 1.16
            wheel_arch(p, side * body_x, axle, 0.48, side, 'primary', well=False)
            tire(p, side * (body_x + 0.016), axle, 0.48, 0.32, side, n=12)
    # Overhead ladder turret + full multi-rung aluminum extension ladder.
    p.box((0, 2.54, 1.35), (0.72, 0.24, 0.72), 'secondary', bevel=0.02)
    for x in (-0.42, 0.42):
        p.box((x, 2.72, -1.15), (0.085, 0.14, 5.70), 'skin', ao=0.10)
    for i in range(11):
        p.box((0, 2.72, -3.70 + 0.51 * i), (0.82, 0.05, 0.05), 'metal')
    # Rear hose compartment, grab rails, taillights & step bumper.
    p.box((0, 1.60, -3.60), (1.82, 1.24, 0.05), 'metal', ao=-0.04)
    for side in (-1, 1):
        p.box((side * 1.02, 1.60, -3.66), (0.05, 1.20, 0.05), 'metal')
        p.box((side * 0.96, 0.88, -3.62), (0.28, 0.16, 0.04), 'secondary')
        p.box((side * 0.96, 0.88, -3.645), (0.22, 0.11, 0.014), 'accent', ao=0.16)
    p.box((0, 0.50, -3.68), (2.34, 0.16, 0.24), 'metal', bevel=0.02)


# ---- Street furniture -----------------------------------------------------------------------

def prop_sim_env_dumpster(p):
    # A steel skip with a sloped front, stiffening ribs, lift pockets, two split lids and castors.
    body = [(0.16, 0.9, 0.52), (1.16, 0.96, 0.62)]
    rings = [[V(-w, y, -d), V(w, y, -d), V(w, y, d + (0.06 if y > 1 else 0)), V(-w, y, d + (0.06 if y > 1 else 0))]
             for y, w, d in body]
    p.loft(rings, 'accent', cap_end=False, cap_start=True, ao=0.02)
    _box(p, -0.98, 0.98, 1.1, 1.2, -0.66, 0.72, 'accent', cap_start=False, ao=0.08)
    for x in (-0.6, 0.0, 0.6):
        p.face([p.vert(V(x + dx, y, z)) for dx, y, z in ((-0.05, 0.2, 0.535), (0.05, 0.2, 0.535), (0.05, 1.1, 0.635),
                                                          (-0.05, 1.1, 0.635))], 'secondary', toward=V(0, -0.1, 1),
               ao=-0.1)
    p.box((-0.48, 1.25, 0.04), (0.94, 0.06, 1.42), 'secondary', right=X, up=V(0, 1, 0.08))
    p.box((0.48, 1.25, 0.04), (0.94, 0.06, 1.42), 'secondary', right=X, up=V(0, 1, 0.08))
    for side in (-1, 1):
        _box(p, side * 0.92, side * 1.06, 0.58, 0.82, -0.36, 0.36, 'metal', ao=-0.04)
        _box(p, side * 0.9, side * 0.98, 1.16, 1.24, -0.6, -0.5, 'metal')
    for x in (-0.72, 0.72):
        for z in (-0.4, 0.4):
            _post(p, x, z, 0.1, 0.16, 0.05, 0.05, 4, 'metal', cap_start=False)
            p.prism((x - 0.03, 0.06, z), (x + 0.03, 0.06, z), 0.06, 0.06, 6, 'secondary', up=Y)
    p.plate(V(0, 0.74, 0.58), V(0, -0.1, 1).normalized(), Y, 0.9, 0.24, 0.01, 'skin', shrink=0.95, ao=0.06)


def prop_sim_env_wheelie_bins(p):
    # Three wheelie bins. Each has a tapered body with a moulded rim, a hinged lid that overhangs at
    # the front, a handle bar at the back (-Z) and two wheels on an axle.
    for x, region in ((-0.66, 'hair'), (0, 'accent'), (0.66, 'secondary')):
        p.box((x, 0.52, 0), (0.56, 0.86, 0.66), region, taper=(1.08, 1.1), cap_start=False)
        p.box((x, 0.95, 0.0), (0.62, 0.06, 0.74), region, cap_start=False, ao=0.06)
        p.box((x, 1.0, 0.04), (0.6, 0.05, 0.74), region, taper=(0.96, 0.94), ao=0.1)
        p.face([p.vert(V(x + u, y, 0.363)) for u, y in ((-0.2, 0.62), (0.2, 0.62), (0.2, 0.8), (-0.2, 0.8))], 'skin',
               toward=V(0, -0.05, 1), ao=0.04)
        _box(p, x - 0.24, x + 0.24, 0.9, 0.95, -0.4, -0.36, 'metal')
        for side in (-1, 1):
            p.prism((x + side * 0.2, 0.1, -0.28), (x + side * 0.27, 0.1, -0.28), 0.1, 0.1, 6, 'metal', up=Y,
                    cap_start=False)


def prop_sim_env_road_barrier(p):
    # A 2 m water barrier in two colored halves.
    profile = [(-0.3, 0), (0.3, 0), (0.12, 0.3), (0.1, 0.8), (-0.1, 0.8), (-0.12, 0.3)]
    for x0, x1, region in ((-1, 0, 'primary'), (0, 1, 'skin')):
        p.loft([[V(x, h, z) for z, h in profile] for x in (x0, x1)], region, cap_start=True, cap_end=True)
    for x in (-0.6, 0.6):
        p.box((x, 0.82, 0), (0.16, 0.04, 0.1), 'secondary')


def prop_sim_env_billboard(p):
    # Two steel legs carry a 6 m sign face toward +Z and a service catwalk.
    for x in (-1.6, 1.6):
        _post(p, x, -0.1, 0, 4.6, 0.16, 0.12, 6, 'metal')
    p.box((0, 4.55, 0.1), (5.0, 0.1, 0.7), 'metal')
    p.box((0, 4.92, 0.42), (5.0, 0.05, 0.05), 'metal')
    p.box((0, 6.0, -0.1), (6.2, 2.9, 0.22), 'secondary')
    p.plate(V(0, 6.0, 0.01), Z, Y, 6.0, 2.7, 0.02, 'skin', shrink=0.99)
    # The poster: a sun disc behind a soda bottle, a diagonal band and a block headline.
    def poster(points, region, z=0.025, ao=0.06):
        p.face([p.vert(V(x, y, z)) for x, y in points], region, toward=Z, ao=ao)

    poster([(-3.0, 4.65), (-0.2, 4.65), (0.9, 7.35), (-1.9, 7.35)], 'primary', z=0.032, ao=0.0)
    p.prism((-1.75, 6.1, 0.03), (-1.75, 6.1, 0.06), 1.0, 1.0, 12, 'accent', up=Y, cap_start=False, ao=0.1)
    p.prism((-1.75, 6.1, 0.06), (-1.75, 6.1, 0.07), 0.62, 0.62, 12, 'skin', up=Y, cap_start=False, ao=0.18)
    for pts in ([(-2.05, 4.75), (-1.45, 4.75), (-1.45, 5.95), (-2.05, 5.95)],
                [(-2.05, 5.95), (-1.45, 5.95), (-1.62, 6.35), (-1.88, 6.35)],
                [(-1.86, 6.35), (-1.64, 6.35), (-1.64, 6.9), (-1.86, 6.9)]):
        poster(pts, 'hair', z=0.085, ao=0.04)
    poster([(-1.9, 6.9), (-1.6, 6.9), (-1.6, 7.02), (-1.9, 7.02)], 'secondary', z=0.09)
    poster([(-2.05, 5.2), (-1.45, 5.2), (-1.45, 5.6), (-2.05, 5.6)], 'skin', z=0.09, ao=0.12)
    for x0, x1, y in ((0.2, 2.7, 6.75), (0.2, 2.1, 6.2), (0.2, 2.5, 5.65)):
        p.plate(V((x0 + x1) / 2, y, 0.035), Z, Y, x1 - x0, 0.36, 0.02, 'secondary', shrink=0.96)
        for i in range(int((x1 - x0) / 0.42)):
            x = x0 + 0.18 + i * 0.42
            poster([(x + 0.09, y - 0.18), (x + 0.13, y - 0.18), (x + 0.13, y + 0.18), (x + 0.09, y + 0.18)],
                   'skin', z=0.056, ao=0.1)
    p.prism((2.35, 5.05, 0.03), (2.35, 5.05, 0.06), 0.42, 0.38, 8, 'primary', up=Y, cap_start=False, ao=0.12)
    poster([(2.2, 4.95), (2.5, 4.95), (2.5, 5.15), (2.2, 5.15)], 'skin', z=0.065, ao=0.16)
    p.plate(V(0.9, 5.05, 0.035), Z, Y, 1.4, 0.2, 0.02, 'accent', shrink=0.96)
    for x in (-2, 0, 2):
        p.prism((x, 4.65, 0.4), (x, 4.95, 0.9), 0.03, 0.03, 4, 'metal', up=X)
        p.box((x, 4.98, 0.95), (0.3, 0.08, 0.14), 'secondary')


def prop_sim_env_traffic_light(p):
    # The mast arm reaches 3.4 m over the lane at +Z. Each signal head is a crisp 360-degree
    # signal-yellow housing with hooded visors over three lit lenses, plus a pedestrian walk box.
    p.box((0, 0.06, 0), (0.42, 0.12, 0.42), 'metal', cap_start=False)
    _post(p, 0, 0, 0.12, 5.42, 0.095, 0.072, 8, 'secondary')
    p.prism((0, 5.20, 0), (0, 5.30, 3.42), 0.062, 0.042, 6, 'secondary', up=Y)
    # Bracing gusset & mast clamp.
    p.prism((0, 4.78, 0.04), (0, 5.23, 0.72), 0.03, 0.03, 4, 'secondary', up=X)
    for z, y in ((3.30, 4.70), (1.90, 4.75), (0.14, 2.75)):
        # Signal-yellow 360-degree housing body + beveled yellow visor surround (no black back slab).
        p.box((0.08, y, z), (0.28, 0.98, 0.36), 'skin', bevel=0.028, ao=0.04)
        p.box((-0.07, y, z), (0.04, 0.84, 0.24), 'skin', ao=-0.04)
        # Mounting bracket collar to mast arm / post.
        p.box((0.0, y + 0.52, z), (0.08, 0.12, 0.08), 'metal')
        for i, region in enumerate(('primary', 'accent', 'hair')):
            ly = y + 0.29 - 0.29 * i
            # Recessed dark lens socket + glowing colored lens.
            p.prism((0.215, ly, z), (0.228, ly, z), 0.115, 0.115, 8, 'secondary', up=Y, cap_start=False, ao=-0.16)
            p.prism((0.225, ly, z), (0.240, ly, z), 0.095, 0.088, 8, region, up=Y, cap_start=False, ao=0.22)
            # Yellow-exterior / shaded-interior hood visor curving over each lens.
            p.box((0.29, ly + 0.115, z), (0.16, 0.028, 0.24), 'skin', ao=0.02)
            for side in (-1, 1):
                cheek = [V(0.22, ly + 0.12, z + side * 0.12), V(0.36, ly + 0.10, z + side * 0.12),
                         V(0.25, ly - 0.03, z + side * 0.12)]
                p.face([p.vert(v) for v in cheek], 'skin', toward=V(0, 0, side), ao=-0.04)
    # Pedestrian WALK / DON'T WALK signal box mounted at eye height + push-button plate.
    p.box((0.18, 2.02, 0.10), (0.24, 0.36, 0.30), 'skin', bevel=0.02, ao=0.02)
    p.box((0.305, 2.02, 0.10), (0.02, 0.28, 0.22), 'secondary', ao=-0.12)
    p.box((0.32, 2.08, 0.10), (0.012, 0.09, 0.14), 'primary', ao=0.18)
    p.box((0.32, 1.95, 0.10), (0.012, 0.09, 0.10), 'hair', ao=0.18)
    p.box((0.0, 1.12, 0.12), (0.16, 0.22, 0.10), 'metal')
    p.box((0.0, 1.09, 0.175), (0.08, 0.08, 0.02), 'skin', ao=0.12)


def prop_sim_env_bollards(p):
    for x in (-0.75, 0, 0.75):
        _post(p, x, 0, 0, 0.9, 0.11, 0.1, 6, 'secondary', cap_start=False)
        p.lathe([(0.1, 0.9), (0.06, 0.98)], 6, 'secondary', center=(x, 0, 0), cap_end=True)
        p.lathe([(0.112, 0.68), (0.112, 0.76)], 6, 'skin', center=(x, 0, 0))


def prop_sim_env_pillar_hydrant(p):
    p.lathe([(0.2, 0), (0.17, 0.1), (0.15, 0.2), (0.14, 0.72), (0.18, 0.78), (0.15, 0.86), (0.04, 0.98)],
            8, 'primary', cap_start=False, cap_end=True)
    for side in (-1, 1):
        p.prism((side * 0.14, 0.55, 0), (side * 0.26, 0.55, 0), 0.06, 0.06, 6, 'metal', up=Y)
    p.prism((0, 0.5, 0.14), (0, 0.5, 0.24), 0.08, 0.08, 6, 'metal')
    p.lathe([(0.05, 0.98), (0.05, 1.04)], 6, 'metal', cap_end=True)


# ---- Trees and planters ---------------------------------------------------------------------

def prop_sim_env_street_tree_round(p):
    # A street maple: seven uneven lobes over a trunk that forks into visible limbs.
    street_maple(p)


def prop_sim_env_street_tree_column(p):
    # A columnar hornbeam: one jagged flame-shaped mass with side lobes and a forked base.
    street_hornbeam(p)


def prop_sim_env_tree_planter(p):
    # A raised square planter with a timber seat rim and a flowering tree.
    p.box((0, 0.24, 0), (1.5, 0.48, 1.5), 'skin', cap_start=False)
    for x, z, w, d in ((0, 0.68, 1.6, 0.22), (0, -0.68, 1.6, 0.22), (0.68, 0, 0.22, 1.14), (-0.68, 0, 0.22, 1.14)):
        p.box((x, 0.51, z), (w, 0.06, d), 'primary')
    p.box((0, 0.46, 0), (1.14, 0.04, 1.14), 'secondary')
    _post(p, 0, 0, 0.48, 1.85, 0.09, 0.07, 6, 'secondary')
    for tip in ((-0.55, 2.35, 0.28), (0.55, 2.4, -0.22), (0.05, 2.75, -0.1)):
        limb(p, (0, 1.75, 0), tip, 0.05, 0.03)
    for i, (c, r, ao) in enumerate((((0.02, 2.75, 0.02), (0.74, 0.5, 0.7), 0.08), ((-0.62, 2.35, 0.32), (0.46, 0.36, 0.44), -0.02),
                                    ((0.6, 2.42, -0.28), (0.48, 0.38, 0.44), 0.0), ((0.16, 3.12, 0.24), (0.38, 0.3, 0.36), 0.14),
                                    ((-0.2, 2.5, -0.55), (0.36, 0.3, 0.34), -0.04))):
        blob(p, c, *r, 'accent', 81 + i, ao=ao)


def prop_sim_env_planter_long(p):
    # A 2 m trough with a coping, three faceted shrubs and flower clusters that spill over the rim.
    p.box((0, 0.25, 0), (2.0, 0.5, 0.62), 'skin', cap_start=False, taper=(0.96, 0.92))
    p.box((0, 0.53, 0), (2.06, 0.06, 0.7), 'metal', cap_start=False)
    p.box((0, 0.5, 0), (1.86, 0.04, 0.5), 'secondary', cap_start=False)
    for i, (x, h, r) in enumerate(((-0.6, 0.94, 0.34), (0.02, 1.08, 0.4), (0.62, 0.9, 0.32))):
        blob(p, (x, h - r * 0.6, 0.0), r, r * 0.85, r * 0.8, 'hair', 140 + i, ao=0.02)
    for i, (x, z) in enumerate(((-0.32, 0.22), (0.3, 0.24), (-0.86, -0.12), (0.88, 0.1), (0.0, -0.24))):
        blob(p, (x, 0.64, z), 0.13, 0.1, 0.12, 'primary', 150 + i, n=5, heights=(-0.4, 0.4), radii=(1.0, 0.8),
             ao=0.12)


def prop_sim_env_planter_round(p):
    # A fluted round planter with a faceted shrub and a ring of flower clusters.
    p.lathe([(0.42, 0), (0.58, 0.5), (0.62, 0.56), (0.5, 0.56)], 8, 'skin', cap_start=False, cap_end=True)
    blob(p, (0.0, 0.86, 0.0), 0.42, 0.34, 0.42, 'hair', 160, n=7, ao=0.04)
    for i in range(5):
        a = 2 * pi * i / 5 + 0.3
        blob(p, (0.44 * cos(a), 0.66, 0.44 * sin(a)), 0.13, 0.1, 0.13, 'primary' if i % 2 else 'accent', 170 + i,
             n=5, heights=(-0.4, 0.4), radii=(1.0, 0.8), ao=0.12)


# ---- Paving -------------------------------------------------------------------------------

def _paving_base(p, top=0.148):
    p.box((0, top / 2, 0), (2, top, 2), 'skin', ao=-0.14, cap_start=False)


def _slab(p, x0, x1, z0, z1, ao=0.0, region='skin', gap=0.012):
    # One top face 10 mm above the base. The darker base shows in the joints. The 10 mm slab
    # sides are too small to see, so a slab costs 2 triangles.
    a, b, c, d = x0 + gap / 2, x1 - gap / 2, z0 + gap / 2, z1 - gap / 2
    p.face([p.vert(V(a, 0.158, c)), p.vert(V(b, 0.158, c)), p.vert(V(b, 0.158, d)), p.vert(V(a, 0.158, d))],
           region, toward=Y, ao=ao)


def prop_sim_env_paving_slabs(p):
    # Staggered 1 x 0.5 m slabs with a slight shade change from slab to slab.
    _paving_base(p)
    shade = (0.02, -0.04, 0.05, -0.01, 0.03, -0.05, 0.01, 0.04, -0.03, 0.0)
    k = 0
    for row in range(4):
        z0, z1 = -1 + 0.5 * row, -0.5 + 0.5 * row
        edges = (-1, 0, 1) if row % 2 == 0 else (-1, -0.5, 0.5, 1)
        for a, b in zip(edges, edges[1:]):
            _slab(p, a, b, z0, z1, ao=shade[k % len(shade)])
            k += 1


def prop_sim_env_paving_ashlar(p):
    _paving_base(p)
    for (x0, x1, z0, z1), ao in (((-1, 0.2, -1, -0.2), 0.03), ((0.2, 1, -1, -0.4), -0.04),
                                 ((0.2, 1, -0.4, 0.4), 0.05), ((-1, -0.3, -0.2, 0.6), -0.02),
                                 ((-0.3, 0.2, -0.2, 1), 0.01), ((-1, -0.3, 0.6, 1), 0.04),
                                 ((0.2, 1, 0.4, 1), -0.05)):
        _slab(p, x0, x1, z0, z1, ao=ao)


def prop_sim_env_paving_brick_band(p):
    # Slabs with a brick band at the +Z curb edge.
    _paving_base(p)
    for i, (a, b) in enumerate(((-1, 0), (0, 1))):
        for j, (c, d) in enumerate(((-1, -0.3), (-0.3, 0.5))):
            _slab(p, a, b, c, d, ao=0.04 if (i + j) % 2 else -0.02)
    for i in range(8):
        x0 = -1 + 0.25 * i
        _slab(p, x0, x0 + 0.25, 0.5, 0.75, region='primary', ao=0.03 if i % 2 else -0.03)
    for i in range(7):
        x0 = -0.875 + 0.25 * i
        _slab(p, x0, x0 + 0.25, 0.75, 1.0, region='primary', ao=-0.01 if i % 2 else 0.04)
    _slab(p, -1, -0.875, 0.75, 1.0, region='primary')
    _slab(p, 0.875, 1, 0.75, 1.0, region='primary')


def prop_sim_env_paving_manhole(p):
    _paving_base(p)
    for (x0, x1, z0, z1), ao in (((-1, 0, -1, -0.5), 0.02), ((0, 1, -1, -0.5), -0.03),
                                 ((-1, -0.45, -0.5, 0.5), 0.04), ((0.45, 1, -0.5, 0.5), -0.01),
                                 ((-0.45, 0.45, -0.5, -0.45), 0.0), ((-0.45, 0.45, 0.45, 0.5), 0.0),
                                 ((-1, 0, 0.5, 1), -0.04), ((0, 1, 0.5, 1), 0.03)):
        _slab(p, x0, x1, z0, z1, ao=ao)
    _post(p, 0, 0, 0.148, 0.16, 0.4, 0.4, 10, 'metal', cap_start=False)
    _post(p, 0, 0, 0.16, 0.163, 0.3, 0.3, 10, 'secondary', cap_start=False)


def prop_sim_env_paving_tree_pit(p):
    # A 1.2 m pit with a cast grille at the center for a street tree.
    _paving_base(p)
    for x0, x1, z0, z1 in ((-1, 1, -1, -0.6), (-1, 1, 0.6, 1), (-1, -0.6, -0.6, 0.6), (0.6, 1, -0.6, 0.6)):
        _slab(p, x0, x1, z0, z1, ao=0.02)
    p.box((0, 0.15, 0), (1.18, 0.006, 1.18), 'secondary', ao=-0.1, cap_start=False)
    for r in (0.58, 0.36):
        for z in (-r, r):
            p.box((0, 0.155, z), (2 * r + 0.04, 0.014, 0.05), 'metal', cap_start=False)
        for x in (-r, r):
            p.box((x, 0.155, 0), (0.05, 0.014, 2 * r - 0.04), 'metal', cap_start=False)


def prop_sim_env_paving_grate(p):
    _paving_base(p)
    for i, (a, b) in enumerate(((-1, -0.2), (-0.2, 0.6), (0.6, 1))):
        _slab(p, a, b, -1, 0.4, ao=(0.03, -0.03, 0.01)[i])
    p.box((0, 0.153, 0.7), (1.98, 0.01, 0.56), 'secondary', cap_start=False)
    for i in range(9):
        p.box((-0.8 + 0.2 * i, 0.157, 0.7), (0.08, 0.006, 0.44), 'metal', cap_start=False)


# ---- Skyline backdrops --------------------------------------------------------------------

def _skyline_block(p, x0, x1, z0, z1, height, role, windows, top, exposed=0.0):
    """One distant block. `windows` is 'columns', 'bands' or 'grid'. `top` sets the roof shape.
    Windows face +Z. Rows above `exposed` also face +X, where no neighbour hides the side."""
    w, d = x1 - x0, z1 - z0
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    p.box((cx, height / 2, cz), (w, height, d), role, cap_start=False)

    def curtain(axis, u0, u1, plane, normal, floor, band, mull, mull_w, y0=0.6):
        """A glass curtain wall: one glass pane, floor spandrels in the body colour and steel mullions."""
        def q(a0, a1, b0, b1, off, region, ao=0.0):
            pts = [(a0, b0), (a1, b0), (a1, b1), (a0, b1)]
            if axis == 'x':
                verts = [V(a, b, plane + off) for a, b in pts]
            else:
                verts = [V(plane + off, b, a) for a, b in pts]
            p.face([p.vert(v) for v in verts], region, toward=normal, ao=ao)
        q(u0 + 0.12, u1 - 0.12, y0, height - 0.35, 0.02, 'eye', ao=0.06)
        y = y0 + floor
        while y < height - 0.6:
            q(u0 + 0.1, u1 - 0.1, y - band / 2, y + band / 2, 0.04, role, ao=0.02)
            y += floor
        if mull:
            n = max(1, int(round((u1 - u0) / mull)) - 1)
            for i in range(1, n + 1):
                u = u0 + (u1 - u0) * i / (n + 1)
                q(u - mull_w / 2, u + mull_w / 2, y0, height - 0.35, 0.035, 'metal', ao=0.04)

    style = {'grid': (3.0, 0.42, 1.3, 0.08), 'columns': (3.0, 0.5, 1.0, 0.18), 'bands': (2.4, 1.0, 2.4, 0.06)}[windows]
    curtain('x', x0, x1, z1, Z, *style)
    if exposed < height - 1.0:
        y_side = max(exposed, 0.6)
        curtain('z', z0, z1, x1, X, *style, y0=y_side)
    if top == 'setback':
        p.box((cx - w * 0.1, height + 0.9, cz - d * 0.15), (w * 0.6, 1.8, d * 0.6), role, cap_start=False)
        p.box((cx - w * 0.1, height + 1.86, cz - d * 0.15), (w * 0.64, 0.12, d * 0.64), 'metal', cap_start=False)
    elif top == 'crown':
        p.box((cx, height + 0.25, cz), (w + 0.1, 0.5, d + 0.1), 'accent', cap_start=False, ao=0.1)
        p.box((cx, height + 1.3, cz), (w * 0.55, 1.6, d * 0.55), role, taper=0.7, cap_start=False)
        _post(p, cx, cz, height + 2.1, height + 4.6, 0.12, 0.03, 4, 'metal')
    elif top == 'slope':
        rings = [[V(x, height, z0), V(x, height, z1), V(x, height + w * 0.0 + 1.6, z1), V(x, height + 0.3, z0)]
                 for x in (x0, x1)]
        p.loft(rings, 'metal', cap_start=True, cap_end=True, ao=0.06)
    elif top == 'spire':
        p.box((cx, height + 1.5, cz), (w * 0.7, 3.0, d * 0.7), role, taper=0.45, cap_start=False)
        _post(p, cx, cz, height + 3.0, height + 7.0, 0.14, 0.03, 4, 'metal')
    else:
        p.box((cx + w * 0.2, height + 0.6, cz - d * 0.2), (w * 0.3, 1.2, d * 0.3), 'metal', cap_start=False)
        p.box((cx, height + 0.2, cz), (w + 0.06, 0.4, d + 0.06), 'skin', cap_start=False)


def prop_sim_env_skyline_near(p):
    # A 12 m row of distant blocks for the edge of a layout. The blocks step back by up to 3 m.
    _skyline_block(p, -6, -3.4, -1.0, 1.0, 9.4, 'primary', 'grid', 'setback')
    _skyline_block(p, -3.4, -0.4, -1.5, 0.6, 13.2, 'skin', 'columns', 'crown', exposed=7.8)
    _skyline_block(p, -0.4, 2.6, -0.6, 1.5, 7.8, 'secondary', 'bands', 'slope')
    _skyline_block(p, 2.6, 6, -1.2, 0.9, 11.2, 'metal', 'columns', 'flat')


def prop_sim_env_skyline_far(p):
    # A 16 m row of tall blocks. Place it behind the near row.
    _skyline_block(p, -8, -4.6, -1.5, 0.5, 16.0, 'skin', 'columns', 'setback', exposed=22.0)
    _skyline_block(p, -4.6, -1.4, -0.8, 1.5, 22.0, 'primary', 'bands', 'spire', exposed=13.0)
    _skyline_block(p, -1.4, 2.8, -1.2, 1.0, 13.0, 'secondary', 'grid', 'flat', exposed=18.5)
    _skyline_block(p, 2.8, 8, -1.5, 0.8, 18.5, 'metal', 'columns', 'slope')


ENVIRONMENT_PROPS = [
    (prop_sim_env_brick_shopfront, 'Brick Shopfront Bay'),
    (prop_sim_env_brick_shop_door, 'Brick Shop Entry'),
    (prop_sim_env_brick_upper, 'Brick Apartment Storey'),
    (prop_sim_env_brick_balcony, 'Brick Balcony Storey'),
    (prop_sim_env_brick_rear, 'Brick Service Storey'),
    (prop_sim_env_brick_corner_shop, 'Brick Corner Shopfront'),
    (prop_sim_env_brick_corner_upper, 'Brick Corner Storey'),
    (prop_sim_env_brick_parapet, 'Brick Parapet'),
    (prop_sim_env_brick_parapet_corner, 'Brick Parapet Corner'),
    (prop_sim_env_office_base, 'Stone Office Base'),
    (prop_sim_env_office_entry, 'Stone Office Entry'),
    (prop_sim_env_office_upper, 'Stone Office Storey'),
    (prop_sim_env_office_corner_base, 'Stone Office Corner Base'),
    (prop_sim_env_office_corner_upper, 'Stone Office Corner Storey'),
    (prop_sim_env_office_cornice, 'Stone Office Cornice'),
    (prop_sim_env_office_cornice_corner, 'Stone Office Cornice Corner'),
    (prop_sim_env_tower_lobby, 'Tower Lobby Entry'),
    (prop_sim_env_tower_lobby_corner, 'Tower Lobby Corner'),
    (prop_sim_env_tower_storey, 'Tower Curtain Storey'),
    (prop_sim_env_tower_storey_corner, 'Tower Curtain Corner'),
    (prop_sim_env_tower_crown, 'Tower Crown'),
    (prop_sim_env_fire_escape_drop, 'Fire Escape Drop Ladder'),
    (prop_sim_env_fire_escape_flight, 'Fire Escape Flight'),
    (prop_sim_env_roof_ladder, 'Roof Access Ladder'),
    (prop_sim_env_roof_access, 'Roof Stair Head'),
    (prop_sim_env_roof_tank, 'Rooftop Water Tank'),
    (prop_sim_env_avenue_straight, 'Avenue Straight'),
    (prop_sim_env_avenue_layby, 'Avenue Layby'),
    (prop_sim_env_avenue_crossing, 'Avenue Zebra Crossing'),
    (prop_sim_env_avenue_tram, 'Avenue Tram Track'),
    (prop_sim_env_avenue_junction, 'Avenue Junction'),
    (prop_sim_env_avenue_tee, 'Avenue Tee'),
    (prop_sim_env_avenue_bend, 'Avenue Bend'),
    (prop_sim_env_avenue_taper, 'Avenue Lane Taper'),
    (prop_sim_env_parking_bay, 'Parallel Parking Bay'),
    (prop_sim_env_bus_bay, 'Bus Bay'),
    (prop_sim_env_subway_entrance, 'Subway Stair Entrance'),
    (prop_sim_env_police_car, 'Police Patrol Car'),
    (prop_sim_env_ambulance, 'Ambulance'),
    (prop_sim_env_fire_engine, 'Fire Engine'),
    (prop_sim_env_garbage_truck, 'Refuse Truck'),
    (prop_sim_env_dumpster, 'Lidded Dumpster'),
    (prop_sim_env_wheelie_bins, 'Wheelie Bin Row'),
    (prop_sim_env_road_barrier, 'Water Road Barrier'),
    (prop_sim_env_billboard, 'Street Billboard'),
    (prop_sim_env_traffic_light, 'Mast Arm Traffic Light'),
    (prop_sim_env_bollards, 'Bollard Row'),
    (prop_sim_env_pillar_hydrant, 'Pillar Hydrant'),
    (prop_sim_env_street_tree_round, 'Round Street Tree'),
    (prop_sim_env_street_tree_column, 'Columnar Street Tree'),
    (prop_sim_env_tree_planter, 'Blossom Tree Planter'),
    (prop_sim_env_planter_long, 'Long Shrub Planter'),
    (prop_sim_env_planter_round, 'Round Flower Planter'),
    (prop_sim_env_paving_slabs, 'Staggered Paving'),
    (prop_sim_env_paving_ashlar, 'Ashlar Paving'),
    (prop_sim_env_paving_brick_band, 'Brick Band Paving'),
    (prop_sim_env_paving_manhole, 'Manhole Paving'),
    (prop_sim_env_paving_tree_pit, 'Tree Pit Paving'),
    (prop_sim_env_paving_grate, 'Drain Grate Paving'),
    (prop_sim_env_skyline_near, 'Near Skyline Row'),
    (prop_sim_env_skyline_far, 'Far Skyline Row'),
]
