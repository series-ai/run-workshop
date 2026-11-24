"""Sim fleet and finish: ground fill tiles, a facade skyline row, street dressing and interior sets.
Units are metres. Front is +Z. The build centres each prop on X and Z with its lowest point at Y = 0.

Ground fill tiles. A fill tile is a plain slab, 0.1 m thick, in the paving or the asphalt colour.
It closes a gap in the ground between other tiles, so the sky never shows through the ground at eye
level. Put its top 4 mm below the top of the tiles beside it (Y = tile top - 0.104), so a shared
edge never z-fights. The paving tiles are 4, 1 and 0.5 m square; the asphalt tiles are 1 and 0.5 m.

Interior sets stand on a floor at their base. A set with a wall side has its back at -Z.
- Bistro set: a 0.66 m round table and two chairs, 1.5 m across. Seat height 0.46 m, table 0.74 m.
- Pastry case: a 1.4 m glass display case of cakes on a 0.9 m counter. Staff stand at -Z.
- Menu board: a 1.2 m framed board for a wall. Its back is at Z = -0.03 from the placement point.
- Lobby lounge: a two-seat sofa, an armchair and a low table, 2.6 x 1.9 m. Seat height 0.44 m.
- Lobby directory: a free-standing 1.0 m directory board on a plinth.
- Lobby planter: a 0.7 m square planter with a 1.9 m faceted shrub.

Shop parade. A 12 m row of four single-storey shops, 4.0 to 4.6 m high, with the footprint of the low
skyline row (prop_sim_env_skyline_low): swap it in at the same placement. Use it on the layout edges
that face the overview camera: it closes the street at eye level and the overview sees over it.
"""

from math import cos, pi, sin

from polykit import V, X, Y, Z
from props_environment_sim_civic_life import _box, _post
from props_environment_sim_streets import blob
from props_environment_sim_streetscape import _low_block


# ---- Ground fill tiles ------------------------------------------------------------------------

FILL_DEPTH = 0.1


def _fill(p, size, region, seams=0):
    h = size / 2
    _box(p, -h, h, 0, FILL_DEPTH, -h, h, region, cap_start=False, ao=-0.06)
    # Joint lines divide a large fill into 1 m slabs, like the paving beside it.
    for i in range(1, seams + 1):
        u = -h + size * i / (seams + 1)
        for a, b in (((u - 0.012, -h), (u + 0.012, h)), ((-h, u - 0.012), (h, u + 0.012))):
            p.face([p.vert(V(x, FILL_DEPTH + 0.002, z)) for x, z in ((a[0], a[1]), (a[0], b[1]), (b[0], b[1]), (b[0], a[1]))],
                   'metal', toward=Y, ao=-0.1)


def prop_sim_env_ground_tile_paving_4(p):
    _fill(p, 4.0, 'skin', seams=3)


def prop_sim_env_ground_tile_paving_1(p):
    _fill(p, 1.0, 'skin')


def prop_sim_env_ground_tile_paving_05(p):
    _fill(p, 0.5, 'skin')


def prop_sim_env_ground_tile_asphalt_1(p):
    _fill(p, 1.0, 'secondary')


def prop_sim_env_ground_tile_asphalt_05(p):
    _fill(p, 0.5, 'secondary')


# ---- Interior sets ----------------------------------------------------------------------------

def _chair(p, x, z, yaw, seat='primary', frame='secondary'):
    """A bistro chair whose back is toward -Z before it turns by `yaw` about its own centre."""
    c, s_ = cos(yaw), sin(yaw)

    def at(u, w):
        return x + u * c + w * s_, z - u * s_ + w * c
    for u, w in ((-0.17, -0.17), (0.17, -0.17), (-0.17, 0.17), (0.17, 0.17)):
        a, b = at(u, w)
        _post(p, a, b, 0, 0.45, 0.018, 0.018, 4, frame, cap_start=False, cap_end=False)
    a, b = at(0, 0)
    p.box((a, 0.46, b), (0.42, 0.04, 0.42), seat, right=V(c, 0, -s_), cap_start=True)
    a, b = at(0, -0.19)
    p.box((a, 0.72, b), (0.4, 0.26, 0.03), seat, right=V(c, 0, -s_), up=V(-s_ * 0.12, 1, -c * 0.12), ao=0.04)
    for u in (-0.17, 0.17):
        a, b = at(u, -0.19)
        _post(p, a, b, 0.45, 0.62, 0.016, 0.016, 4, frame, cap_start=False, cap_end=False)


def prop_sim_env_bistro_set(p):
    p.lathe([(0.24, 0.0), (0.05, 0.04), (0.04, 0.7), (0.33, 0.72), (0.33, 0.75)], 8, 'secondary', cap_start=False,
            cap_end=True, ao=0.02)
    p.lathe([(0.32, 0.751), (0.0, 0.752)], 8, 'skin', cap_start=False, ao=0.1)
    # A cup and a small vase stand on the table.
    _post(p, 0.1, 0.06, 0.75, 0.83, 0.035, 0.04, 6, 'metal', cap_start=False)
    _post(p, -0.08, -0.06, 0.75, 0.9, 0.025, 0.035, 5, 'accent', cap_start=False)
    blob(p, (-0.08, 0.95, -0.06), 0.06, 0.05, 0.06, 'hair', 210, n=5, heights=(-0.4, 0.4), radii=(1.0, 0.8))
    _chair(p, -0.58, 0.0, pi / 2)
    _chair(p, 0.58, 0.0, -pi / 2)


def prop_sim_env_pastry_case(p):
    # Counter body with panels, a stone top, a sloped glass case of cakes and a till at the end.
    _box(p, -0.7, 0.7, 0, 0.9, -0.32, 0.32, 'primary', cap_start=False)
    for x in (-0.46, 0.0, 0.46):
        p.face([p.vert(V(x + u, y, 0.322)) for u, y in ((-0.2, 0.14), (0.2, 0.14), (0.2, 0.76), (-0.2, 0.76))], 'secondary',
               toward=Z, ao=-0.06)
    _box(p, -0.74, 0.74, 0.9, 0.94, -0.36, 0.36, 'skin', ao=0.08)
    rings = [[V(x, 0.94, -0.28), V(x, 0.94, 0.3), V(x, 1.28, 0.12), V(x, 1.34, -0.28)] for x in (-0.66, 0.4)]
    p.loft(rings, 'eye', cap_start=True, cap_end=True, ao=0.2)
    _box(p, -0.64, 0.38, 1.12, 1.14, -0.26, 0.16, 'metal', ao=0.06)
    cakes = ((-0.5, 0.06, 'accent'), (-0.24, 0.06, 'skin'), (0.02, 0.06, 'hair'), (0.26, 0.06, 'accent'))
    for x, z, region in cakes:
        p.lathe([(0.0, 0.94), (0.09, 0.94), (0.09, 1.02), (0.07, 1.05), (0.0, 1.06)], 6, region, center=(x, 0, z),
                cap_start=False)
    for x, region in ((-0.4, 'skin'), (-0.1, 'accent'), (0.2, 'skin')):
        p.lathe([(0.0, 1.14), (0.06, 1.14), (0.06, 1.2), (0.0, 1.22)], 5, region, center=(x, 0, -0.08), cap_start=False)
    _box(p, 0.5, 0.7, 0.94, 1.02, -0.14, 0.14, 'secondary')
    p.box((0.6, 1.12, -0.06), (0.18, 0.14, 0.03), 'eye', up=V(0, 1, -0.3), ao=0.1)


def prop_sim_env_menu_board(p):
    _box(p, -0.62, 0.62, 1.1, 2.0, -0.03, 0.02, 'primary', ao=0.02)
    p.face([p.vert(V(x, y, 0.022)) for x, y in ((-0.56, 1.16), (0.56, 1.16), (0.56, 1.94), (-0.56, 1.94))], 'secondary',
           toward=Z, ao=-0.04)
    for i, (w, y) in enumerate(((0.8, 1.84), (0.6, 1.7), (0.7, 1.6), (0.5, 1.5), (0.74, 1.38), (0.56, 1.28))):
        region = 'accent' if i == 0 else 'skin'
        p.face([p.vert(V(x, yy, 0.026)) for x, yy in ((-0.5, y), (-0.5 + w, y), (-0.5 + w, y + 0.035), (-0.5, y + 0.035))],
               region, toward=Z, ao=0.12)
    p.lathe([(0.0, 1.32), (0.07, 1.32), (0.07, 1.42), (0.0, 1.44)], 5, 'accent', center=(0.38, 0, 0.06), cap_start=False)


def prop_sim_env_lobby_lounge(p):
    # A two-seat sofa at -Z, an armchair at +X turned toward it and a low table between them.
    def seat(x, z, width, yaw):
        c, s_ = cos(yaw), sin(yaw)
        right = V(c, 0, -s_)
        back = V(-s_, 0, -c)
        base = V(x, 0, z)
        p.box(base + V(0, 0.2, 0), (width, 0.4, 0.8), 'primary', right=right, cap_start=False, bevel=0.03)
        p.box(base + back * 0.3 + V(0, 0.62, 0), (width, 0.48, 0.2), 'primary', right=right, ao=0.02, bevel=0.03)
        for side in (-1, 1):
            p.box(base + right * (side * (width / 2 - 0.08)) + V(0, 0.52, 0), (0.16, 0.24, 0.8), 'primary', right=right,
                  ao=0.04)
        n = 2 if width > 1.2 else 1
        for i in range(n):
            u = (i - (n - 1) / 2) * (width - 0.3) / n
            p.box(base + right * u + back * -0.04 + V(0, 0.44, 0), ((width - 0.36) / n - 0.03, 0.08, 0.62), 'accent',
                  right=right, ao=0.08)
    seat(-0.2, -0.55, 1.7, 0.0)
    seat(0.95, 0.35, 0.9, -pi / 2)
    _box(p, -0.62, 0.22, 0.34, 0.38, 0.05, 0.65, 'skin', ao=0.06)
    for x, z in ((-0.56, 0.1), (0.16, 0.1), (-0.56, 0.6), (0.16, 0.6)):
        _post(p, x, z, 0, 0.34, 0.02, 0.02, 4, 'metal', cap_start=False, cap_end=False)
    p.box((-0.32, 0.4, 0.3), (0.3, 0.03, 0.22), 'hair', ao=0.1)
    _post(p, 0.0, 0.42, 0.38, 0.5, 0.05, 0.06, 6, 'secondary', cap_start=False)
    blob(p, (0.0, 0.56, 0.42), 0.1, 0.08, 0.1, 'hair', 220, n=5, heights=(-0.4, 0.4), radii=(1.0, 0.8))


def prop_sim_env_lobby_directory(p):
    _box(p, -0.55, 0.55, 0, 0.16, -0.18, 0.18, 'secondary', ao=-0.04)
    _box(p, -0.5, 0.5, 0.16, 1.9, -0.06, 0.06, 'metal', ao=0.02)
    p.face([p.vert(V(x, y, 0.062)) for x, y in ((-0.44, 0.5), (0.44, 0.5), (0.44, 1.8), (-0.44, 1.8))], 'secondary',
           toward=Z, ao=-0.04)
    p.face([p.vert(V(x, y, 0.066)) for x, y in ((-0.4, 1.6), (0.4, 1.6), (0.4, 1.74), (-0.4, 1.74))], 'accent', toward=Z,
           ao=0.1)
    for i in range(7):
        y = 0.6 + 0.13 * i
        w = 0.5 + 0.2 * ((i * 3) % 3) / 2
        p.face([p.vert(V(x, yy, 0.066)) for x, yy in ((-0.38, y), (-0.38 + w, y), (-0.38 + w, y + 0.05), (-0.38, y + 0.05))],
               'skin', toward=Z, ao=0.12)


def prop_sim_env_lobby_planter(p):
    p.box((0, 0.3, 0), (0.7, 0.6, 0.7), 'secondary', cap_start=False, taper=(0.92, 0.92), bevel=0.02)
    p.box((0, 0.6, 0), (0.62, 0.03, 0.62), 'skin')
    _post(p, 0, 0, 0.6, 1.1, 0.035, 0.03, 5, 'primary', cap_start=False)
    for i, (x, y, z, r) in enumerate(((0.0, 1.5, 0.0, 0.34), (0.16, 1.2, 0.1, 0.26), (-0.14, 1.28, -0.1, 0.24),
                                      (0.02, 1.78, 0.04, 0.22))):
        blob(p, (x, y, z), r, r * 1.1, r, 'hair', 230 + i, ao=0.04 * i)


# ---- Shop parade --------------------------------------------------------------------------------

def _parade(p, bodies):
    spans = ((-6, -3.1), (-3.1, -0.3), (-0.3, 2.9), (2.9, 6))
    heights = (4.2, 4.6, 4.0, 4.4)
    fronts = (0.5, 0.2, 0.6, 0.35)
    for (x0, x1), h, z1, body in zip(spans, heights, fronts, bodies):
        _low_block(p, x0, x1, z1, h, body, 'skin', rows=0)
    _box(p, -6.06, 6.06, 0, 0.155, -0.2, 1.0, 'skin', ao=-0.14, cap_start=False)
    # Roof plant: a condenser, a vent box and a skylight on the flat roofs.
    _box(p, -5.2, -4.3, 4.42, 4.9, -2.8, -2.0, 'metal', cap_start=False, ao=0.04)
    _box(p, -1.8, -1.0, 4.82, 5.1, -2.4, -1.6, 'secondary', cap_start=False)
    _box(p, 0.6, 2.0, 4.22, 4.42, -2.9, -1.7, 'eye', cap_start=False, taper=(0.8, 0.8), ao=0.1)
    _box(p, 3.6, 4.6, 4.62, 5.0, -2.6, -1.8, 'metal', cap_start=False, ao=0.04)


def prop_sim_env_parade_low(p):
    _parade(p, ('primary', 'hair', 'metal', 'accent'))


def prop_sim_env_parade_low_b(p):
    _parade(p, ('metal', 'accent', 'primary', 'hair'))


ENVIRONMENT_PROPS = [
    (prop_sim_env_ground_tile_paving_4, 'Ground Fill Paving 4 m'),
    (prop_sim_env_ground_tile_paving_1, 'Ground Fill Paving 1 m'),
    (prop_sim_env_ground_tile_paving_05, 'Ground Fill Paving 0.5 m'),
    (prop_sim_env_ground_tile_asphalt_1, 'Ground Fill Asphalt 1 m'),
    (prop_sim_env_ground_tile_asphalt_05, 'Ground Fill Asphalt 0.5 m'),
    (prop_sim_env_bistro_set, 'Bistro Table and Chairs'),
    (prop_sim_env_pastry_case, 'Pastry Display Case'),
    (prop_sim_env_menu_board, 'Cafe Menu Board'),
    (prop_sim_env_lobby_lounge, 'Lobby Lounge Seating'),
    (prop_sim_env_lobby_directory, 'Lobby Directory Board'),
    (prop_sim_env_lobby_planter, 'Lobby Planter'),
    (prop_sim_env_parade_low, 'Low Shop Parade'),
    (prop_sim_env_parade_low_b, 'Low Shop Parade B'),
]
