"""Lockside neighborhood. Units are metres. Front is +Z.

Roads run along X. Each lane is 2 m wide. The surface at the road socket
is 0.07 m, or 1.07 m on the bridge. Use each bridge as a single service lane.
Park tiles are 4 m square with 1.6 m paths. Their surface is at 0.158 m.
Place floor panels on the same datum as park tiles. Place walls on top.
A wall bay is 2 m wide and 2.8 m high. Join at X = +/-1. Place a corner
in its own 2 m square. Its arms meet the next bay at X = 1 and Z = 1,
on centerlines Z = -0.90 and X = -0.90. Roof panels span 2 m square.
The buildings occupy 6 x 4 m plots. Their front thresholds are at Z = 2.
"""

from polykit import V, X, Y, Z, faceted_foliage_cluster
from props_environment_sim_streets import blob
from props_level_common import gable_roof, tile_base


def _panel(p, width, depth, points, role):
    """Extrude a vertical XY profile along Z."""
    p.loft(
        [[V(x, y, z) for x, y in points] for z in (depth - width / 2, depth + width / 2)],
        role,
        cap_start=True,
        cap_end=True,
    )


def _slope(p, start, end, bottom, left, right, z0, z1, role):
    profile = [(start, bottom), (end, bottom), (end, right), (start, left)]
    _panel(p, z1 - z0, (z0 + z1) / 2, profile, role)


def _opening(p, span, clear, head, sill=0, depth=0.20):
    jamb = (span - clear) / 2
    for side in (-1, 1):
        p.box((side * (span - jamb) / 2, 1.40, 0), (jamb, 2.8, depth), 'skin')
    p.box((0, (2.8 + head) / 2, 0), (clear, 2.8 - head, depth), 'skin')
    if sill:
        p.box((0, sill / 2, 0), (clear, sill, depth), 'primary')


def prop_sim_env_party_wall(p):
    p.box((0, 1.4, 0), (2, 2.8, 0.18), 'skin')
    for h, height in ((0.16, 0.32), (2.65, 0.12)):
        p.box((0, h, 0), (2, height, 0.2), 'primary')


def prop_sim_env_fanlight_entry(p):
    _opening(p, 2, 1.30, 2.60)
    p.box((0, 2.22, 0), (1.30, 0.08, 0.18), 'secondary')
    for x in (-0.48, 0, 0.48):
        p.prism((x * 0.48, 2.26, 0), (x, 2.6, 0), 0.035, 0.035, 4, 'metal', up=Z)


def prop_sim_env_ribbon_window(p):
    _opening(p, 2, 1.72, 2.36, 0.76)
    p.box((0, 1.56, 0), (1.72, 1.60, 0.045), 'eye')
    for x in (-0.52, 0.52):
        p.box((x, 1.56, 0), (0.05, 1.60, 0.12), 'metal')
    p.box((0, 2.03, 0), (1.72, 0.055, 0.14), 'metal')


def prop_sim_env_serving_hatch(p):
    _opening(p, 2, 1.64, 2.12, 0.92)
    p.box((0, 0.96, 0), (1.82, 0.08, 0.52), 'secondary')
    p.box((0, 2.14, 0), (1.82, 0.08, 0.52), 'primary')


def prop_sim_env_breezeblock(p):
    _opening(p, 2, 1.76, 2.46, 0.54)
    for row in range(3):
        for x in (-0.55, 0, 0.55) if row % 2 == 0 else (-0.28, 0.28):
            p.box((x, 0.86 + 0.64 * row, 0), (0.13, 0.64, 0.14), 'primary')
    for h in (1.18, 1.82):
        p.box((0, h, 0), (1.76, 0.11, 0.16), 'primary')


def prop_sim_env_corner_return(p):
    p.box((0, 1.4, -0.9), (2, 2.8, 0.2), 'skin')
    p.box((-0.9, 1.4, 0.1), (0.2, 2.8, 1.8), 'skin')
    for h in (0.35, 1.05, 1.75, 2.45):
        p.box((-0.76, h, -0.76), (0.40, 0.15, 0.40), 'primary')


def prop_sim_env_gallery_corner(p):
    for x, z in ((-0.90, -0.90), (0.90, -0.90), (-0.90, 0.90)):
        p.box((x, 1.28, z), (0.20, 2.56, 0.20), 'primary')
    p.box((0, 2.68, -0.90), (2, 0.24, 0.20), 'secondary')
    p.box((-0.90, 2.68, 0.10), (0.20, 0.24, 1.80), 'secondary')


def prop_sim_env_terrazzo_floor(p):
    tile_base(p, 2, 2, 0.148)
    for a, b in ((-1, -0.68), (-0.68, 0.68), (0.68, 1)):
        p.box(((a + b) / 2, 0.153, 0), (b - a, 0.01, 2), 'skin', ao=-0.11 if a == -0.68 else 0.02)


def prop_sim_env_inspection_floor(p):
    for x in (-0.78, 0.78):
        p.box((x, 0.079, 0), (0.44, 0.158, 2), 'skin')
    for z in (-0.86, 0.86):
        p.box((0, 0.079, z), (1.12, 0.158, 0.28), 'skin')
    p.box((0, 0.077, 0), (1.12, 0.154, 1.44), 'metal')
    for x in (-0.31, 0.31):
        p.box((x, 0.156, 0), (0.15, 0.004, 0.035), 'secondary')


def prop_sim_env_roof_field(p):
    tile_base(p, 2, 2, 0.16, 'metal')
    for x in (-0.66, 0, 0.66):
        p.box((x, 0.18, 0), (0.035, 0.04, 2), 'metal')


def prop_sim_env_roof_scupper(p):
    prop_sim_env_roof_field(p)
    for x in (-0.61, 0.61):
        p.box((x, 0.30, 0.91), (0.78, 0.28, 0.18), 'skin')


def prop_sim_env_lantern_roof(p):
    tile_base(p, 2, 2, 0.16, 'secondary')
    p.box((0, 0.37, 0), (1.15, 0.42, 1.72), 'eye')
    gable_roof(p, 0, 0.58, 0, 1.22, 1.80, 0.32, 'metal', along='z', overhang=0)
    for x in (-0.58, 0.58):
        for z in (-0.73, 0, 0.73):
            p.box((x, 0.37, z), (0.06, 0.42, 0.06), 'skin')


def _house_shell(p, clear):
    # The floor and eaves set the export pivot. The front porch is recessed.
    tile_base(p, 6, 4, 0.158)
    for x in (-2.91, 2.91):
        for z in (-1.55, 1.55):
            p.box((x, 1.558, z), (0.18, 2.8, 0.90), 'skin')
        p.box((x, 0.658, 0), (0.18, 1, 2.20), 'primary')
        p.box((x, 2.708, 0), (0.18, 0.50, 2.20), 'skin')
        p.box((x, 1.808, -0.55), (0.055, 1.30, 1.10), 'eye')
        p.box((x, 1.808, 0), (0.16, 1.30, 0.08), 'secondary')
    p.box((0, 1.558, -1.91), (5.64, 2.8, 0.18), 'primary')
    for side in (-1, 1):
        jamb = (5.64 - clear) / 2
        p.box((side * (clear + jamb) / 2, 1.558, 1.42), (jamb, 2.8, 0.18), 'skin')
    p.box((0, 2.748, 1.42), (clear, 0.42, 0.18), 'secondary')
    p.box((0, 3.048, 0), (6, 0.18, 4), 'secondary')


def prop_sim_env_weavers_house(p):
    _house_shell(p, 1.48)
    gable_roof(p, 0, 3.138, 0, 6, 3.94, 1.1, 'primary', along='z', overhang=0)
    for side in (-1, 1):
        x = side * 1.86
        p.box((x, 1.65, 1.54), (1.44, 1.34, 0.12), 'secondary')
        p.box((x, 1.65, 1.62), (1.30, 1.20, 0.08), 'eye')
        p.box((x, 1.65, 1.67), (0.09, 1.20, 0.05), 'skin')
        p.box((x, 0.94, 1.65), (1.54, 0.12, 0.42), 'primary')
    # A window seat faces the open half of the side sash.
    for z in (-0.82, 0.82):
        p.box((-2.43, 0.36, z), (0.50, 0.40, 0.12), 'secondary')
    p.box((-2.43, 0.60, 0), (0.57, 0.08, 1.82), 'primary')
    p.box((-1.60, 3.89, -0.96), (0.51, 1.44, 0.64), 'primary')
    p.box((-1.60, 4.67, -0.96), (0.62, 0.12, 0.75), 'secondary')
    for y, width in ((3.34, 1.30), (3.54, 0.91), (3.74, 0.52)):
        p.box((0, y, 1.98), (width, 0.07, 0.04), 'eye')
    for x in (-2.64, -1.08, 1.08, 2.64):
        p.box((x, 1.65, 1.55), (0.14, 1.44, 0.11), 'primary')


def _dial(p, x, y, z, radius):
    p.prism((x, y, z), (x, y, z + 0.08), radius, radius, 12, 'skin')
    for dx, dy in ((0, 0.72), (0.51, 0.25)):
        p.prism(
            (x, y, z + 0.10),
            (x + dx * radius, y + dy * radius, z + 0.10),
            0.037,
            0.027,
            4,
            'secondary',
            up=Z,
        )


def prop_sim_env_tide_hall(p):
    _house_shell(p, 2.80)
    for x in (-2.60, -1.6, 1.6, 2.60):
        p.box((x, 1.54, 1.81), (0.18, 2.76, 0.24), 'primary')
    p.box((0, 3.70, 0.90), (1.46, 1.14, 1.68), 'accent')
    _dial(p, 0, 3.72, 1.75, 0.48)
    gable_roof(p, 0, 4.27, 0.9, 1.68, 1.90, 0.52, 'metal', along='z', overhang=0)
    for x in (-1.92, 1.92):
        p.box((x, 1.75, 1.54), (0.40, 1.24, 0.08), 'eye')
        for i in range(4):
            p.box((x - 0.045, 1.34 + i * 0.25, 1.595), (0.21, 0.04, 0.04), 'skin')
    p.box((0, 1.73, -1.76), (1.82, 1.22, 0.09), 'metal')
    for x, h in ((-0.60, 0.33), (-0.29, 0.56), (0.02, 0.80), (0.33, 0.64), (0.64, 0.42)):
        p.box((x, 1.23 + h / 2, -1.69), (0.19, h, 0.05), 'eye')
    p.box((-1.88, 0.60, -0.65), (1.60, 0.88, 0.60), 'primary')


def prop_sim_env_boatwright_shop(p):
    _house_shell(p, 3.32)
    for x in (-2.32, 2.32):
        p.box((x, 1.51, 1.55), (0.9, 1.75, 0.12), 'eye')
    # The bow and stern turn up at the ends of the shop sign.
    p.box((0, 2.705, 1.60), (1.46, 0.21, 0.12), 'primary')
    for side in (-1, 1):
        _panel(
            p,
            0.12,
            1.60,
            [(side * 0.73, 2.60), (side * 1.14, 2.92), (side * 0.73, 2.81)],
            'primary',
        )
    for x in (-0.70, 0.70):
        p.box((x, 2.95, 1.60), (0.06, 0.27, 0.08), 'metal')
    for x in (-1.92, 0, 1.92):
        _panel(p, 1.22, 0.77, [(x - 0.80, 3.138), (x + 0.8, 3.138), (x + 0.8, 3.84)], 'metal')
        p.box((x + 0.805, 3.47, 0.77), (0.04, 0.62, 1.08), 'eye')
    p.box((1.95, 0.63, -0.75), (1.58, 0.94, 1.03), 'primary')
    p.box((1.95, 1.14, -0.75), (1.70, 0.08, 1.1), 'secondary')


def _path(p, exits):
    # Tile faces share edges. Each path end is 1.6 m wide.
    edges = (-2, -0.8, 0.8, 2)
    for i in range(3):
        for j in range(3):
            x0, x1 = edges[i : i + 2]
            z0, z1 = edges[j : j + 2]
            paved = (i - 1, j - 1) in exits or (i, j) == (1, 1)
            height = 0.158 if paved else 0.113
            p.box(
                ((x0 + x1) / 2, height / 2, (z0 + z1) / 2),
                (x1 - x0, height, z1 - z0),
                'skin' if paved else 'eye',
                ao=-0.06,
            )


def prop_sim_env_walk_path(p):
    _path(p, ((0, -1), (0, 1)))


def prop_sim_env_bend_path(p):
    _path(p, ((0, -1), (1, 0)))


def prop_sim_env_fork_path(p):
    _path(p, ((0, -1), (-1, 0), (1, 0)))


def prop_sim_env_cross_path(p):
    _path(p, ((0, -1), (0, 1), (-1, 0), (1, 0)))


def prop_sim_env_overlook_path(p):
    _path(p, ((0, -1),))
    for x in (-0.72, 0.72):
        p.box((x, 0.61, 0.85), (0.12, 0.904, 0.12), 'secondary')
    for h in (0.68, 1.04):
        p.box((0, h, 0.85), (1.6, 0.07, 0.10), 'primary')


def prop_sim_env_espalier_edge(p):
    # Timber footbridge trellis with climbing stems, geodesic faceted foliage puffs, and bright blossoms.
    for x in (-0.92, 0.92):
        p.box((x, 0.78, 0), (0.16, 1.56, 0.18), 'primary', bevel=0.014)
        p.box((x, 1.59, 0), (0.20, 0.06, 0.22), 'skin', ao=0.06)
    for h in (0.44, 0.94, 1.45):
        p.box((0, h, 0), (1.72, 0.07, 0.09), 'secondary')
    for x in (-0.48, 0.0, 0.48):
        p.prism((x * 0.25, 0.14, 0.07), (x, 1.24, 0.09), 0.045, 0.026, 5, 'secondary')
    faceted_foliage_cluster(
        p,
        [
            (-0.56, 1.18, 0.09, 0.26, 0.86),
            (-0.22, 1.38, 0.10, 0.25, 0.84),
            (0.16, 1.26, 0.09, 0.27, 0.86),
            (0.54, 1.34, 0.09, 0.24, 0.84),
            (-0.42, 0.86, 0.08, 0.19, 0.82),
            (0.40, 0.90, 0.08, 0.19, 0.82),
        ],
        region='hair',
        crown_region='hair',
        under_region='hair',
        seed=63,
        n=6,
        jitter=0.18,
    )
    for i, (bx, by, bz) in enumerate(((-0.52, 1.30, 0.22), (0.04, 1.44, 0.22), (0.48, 1.24, 0.21), (-0.18, 1.02, 0.19))):
        blob(p, (bx, by, bz), 0.09, 0.08, 0.09, 'accent', 260 + i, n=5, heights=(-0.4, 0.4), radii=(0.95, 0.8), ao=0.14)


def prop_sim_env_park_pergola(p):
    for x in (-0.92, 0.92):
        for z in (-0.84, 0.84):
            p.box((x, 1.14, z), (0.16, 2.28, 0.16), 'primary')
        p.box((x, 2.34, 0), (0.16, 0.12, 2), 'secondary')
    for z in (-0.88, -0.44, 0, 0.44, 0.88):
        p.box((0, 2.47, z), (2, 0.14, 0.10), 'primary')


def prop_sim_env_rain_bed(p):
    # Raised stone curb planter bed with lush faceted shrubs and blossom clusters (replaces V-blades).
    tile_base(p, 2.0, 1.0, 0.16, 'secondary', ao=-0.12)
    for z in (-0.44, 0.44):
        p.box((0, 0.22, z), (2.0, 0.44, 0.13), 'skin', bevel=0.015)
    for x in (-0.94, 0.94):
        p.box((x, 0.22, 0), (0.13, 0.44, 0.76), 'skin', bevel=0.015)
    p.box((0, 0.44, 0), (2.06, 0.05, 1.06), 'skin', ao=0.06)
    p.box((0, 0.36, 0), (1.76, 0.06, 0.76), 'secondary', ao=-0.16)
    for i, (x, z, r) in enumerate(((-0.62, 0.04, 0.32), (-0.02, -0.05, 0.38), (0.60, 0.03, 0.30))):
        blob(p, (x, 0.44 + r * 0.65, z), r, r * 0.85, r * 0.82, 'hair', 240 + i, ao=0.02)
    for i, (x, z) in enumerate(((-0.34, 0.22), (0.30, 0.20), (-0.78, -0.16), (0.76, -0.14), (0.04, 0.24))):
        blob(p, (x, 0.56, z), 0.13, 0.10, 0.13, 'primary' if i % 2 else 'accent', 250 + i,
             n=5, heights=(-0.4, 0.4), radii=(1.0, 0.8), ao=0.14)


def prop_sim_env_lane_rise(p):
    _slope(p, -4, 4, 0, 0.07, 1.07, -0.88, 0.88, 'secondary')
    for z in (-0.94, 0.94):
        _slope(p, -4, 4, 0, 0.09, 1.09, z - 0.06, z + 0.06, 'metal')


def _deck(p):
    p.box((0, 0.94, 0), (4, 0.26, 2), 'secondary')
    for z in (-0.94, 0.94):
        p.box((0, 1.08, z), (4, 0.02, 0.12), 'metal')


def prop_sim_env_pier_span(p):
    _deck(p)
    p.box((0, 0.35, 0), (0.68, 0.7, 1.20), 'skin', taper=(0.83, 1))
    p.box((0, 0.755, 0), (1.02, 0.11, 1.84), 'metal')


def prop_sim_env_lattice_span(p):
    _deck(p)
    for z in (-0.94, 0.94):
        for x in (-1.92, 1.92):
            p.box((x, 0.405, z), (0.16, 0.81, 0.12), 'skin')
        p.box((0, 1.83, z), (4, 0.10, 0.12), 'metal')
        for i in range(4):
            a = -1.94 + 0.97 * i
            for x0, x1, h0, h1 in ((a, a + 0.485, 1.09, 1.83), (a + 0.485, a + 0.97, 1.83, 1.09)):
                p.prism((x0, h0, z), (x1, h1, z), 0.055, 0.055, 4, 'metal', up=Z)


def prop_sim_env_abutment(p):
    _deck(p)
    p.box((0, 0.405, 0), (4, 0.81, 2), 'skin')
    for z in (-0.96, 0.96):
        for x in (-1.6, 0, 1.6):
            p.box((x, 0.42, z), (0.30, 0.84, 0.08), 'primary')


def prop_sim_env_curb_cut(p):
    _slope(p, -1, 1, 0, 0.09, 0.158, -1, 1, 'skin')
    for x in (-0.75, -0.58, -0.41):
        h = 0.09 + (1 + x) * 0.034
        p.box((x, h, 0), (0.045, 0.009, 1.48), 'metal', up=V(-0.034, 1, 0))


def prop_sim_env_pavement_link(p):
    # The candidate service paving is at 0.128 m. The park is at 0.158 m.
    _slope(p, -1, 1, 0, 0.128, 0.158, -1, 1, 'skin')


def prop_sim_env_trench_drain(p):
    tile_base(p, 2, 2, 0.118)
    for z in (-0.6, 0.6):
        p.box((0, 0.123, z), (2, 0.01, 0.8), 'skin')
    for x in range(12):
        p.box(((x - 5.5) / 6, 0.123, 0), (0.11, 0.01, 0.40), 'metal')


def prop_sim_env_alley_arch(p):
    for x in (-0.89, 0.89):
        p.box((x, 1.24, 0), (0.22, 2.48, 0.46), 'primary')
    p.box((0, 2.895, 0), (2, 0.25, 0.46), 'skin')
    for side in (-1, 1):
        _panel(
            p,
            0.46,
            0,
            [(side, 2.48), (side * 0.78, 2.48), (side * 0.50, 2.77), (side, 2.77)],
            'skin',
        )


def prop_sim_env_pipe_rack(p):
    for x in (-0.80, 0.80):
        p.box((x, 0.74, 0), (0.12, 1.48, 0.34), 'secondary')
    for h, r in ((0.49, 0.12), (1.12, 0.085)):
        p.prism((-1, h, 0.15), (1, h, 0.15), r, r, 8, 'metal')
        for x in (-0.8, 0.8):
            p.prism((x - 0.045, h, 0.15), (x + 0.045, h, 0.15), r + 0.03, r + 0.03, 8, 'primary')


def prop_sim_env_sorting_cage(p):
    tile_base(p, 1.72, 0.90, 0.12, 'secondary')
    for x in (-0.80, 0.80):
        for z in (-0.39, 0.39):
            p.box((x, 0.67, z), (0.12, 1.34, 0.12), 'metal')
        for z in (-0.2, 0, 0.2):
            p.box((x, 0.63, z), (0.04, 1.1, 0.04), 'metal')
    for h in (0.46, 0.86, 1.28):
        p.box((0, h, -0.39), (1.6, 0.07, 0.06), 'metal')
        for x in (-0.80, 0.80):
            p.box((x, h, 0), (0.07, 0.07, 0.78), 'metal')
    p.box((0, 0.31, 0.39), (1.60, 0.42, 0.07), 'primary')


def prop_sim_env_locker_bank(p):
    p.box((0, 0.84, 0), (1.62, 1.68, 0.54), 'secondary')
    for col in (-0.52, 0, 0.52):
        for y in (0.46, 1.23):
            p.box((col, y, 0.285), (0.49, 0.74, 0.05), 'metal')
            p.box((col + 0.14, y + 0.18, 0.32), (0.075, 0.13, 0.04), 'secondary')
    p.box((0, 1.73, 0), (1.7, 0.10, 0.64), 'primary')


def prop_sim_env_tide_staff(p):
    p.box((0, 0.12, 0), (0.58, 0.24, 0.52), 'skin', taper=0.78)
    p.box((0, 1.37, 0), (0.24, 2.26, 0.16), 'primary')
    for i in range(7):
        p.box((-0.04, 0.54 + 0.27 * i, 0.09), (0.15, 0.055, 0.04), 'skin')
    _dial(p, 0, 2.57, 0, 0.29)


def prop_sim_env_cycle_stand(p):
    for z in (-0.55, 0.55):
        p.tube(
            [
                V(-0.43, 0, z),
                V(-0.43, 0.63, z),
                V(-0.29, 0.79, z),
                V(0.29, 0.79, z),
                V(0.43, 0.63, z),
                V(0.43, 0, z),
            ],
            [0.054] * 6,
            6,
            'metal',
            up=Z,
        )


def prop_sim_env_book_exchange(p):
    p.box((0, 0.58, 0), (0.19, 1.16, 0.20), 'primary')
    for x in (-0.43, 0.43):
        p.box((x, 1.49, 0), (0.08, 0.66, 0.46), 'primary')
    p.box((0, 1.49, -0.21), (0.80, 0.66, 0.04), 'secondary')
    for y in (1.18, 1.46):
        p.box((0, y, 0), (0.84, 0.05, 0.45), 'primary')
    for x, h in ((-0.31, 0.26), (-0.19, 0.21), (0.06, 0.29), (0.17, 0.25)):
        p.box((x, 1.49 + h / 2, -0.01), (0.09, h, 0.3), 'accent' if x > 0 else 'skin')
    gable_roof(p, 0, 1.82, 0, 0.98, 0.56, 0.21, 'metal', along='z', overhang=0)


def prop_sim_env_ferry_board(p):
    for x in (-0.64, 0.64):
        p.box((x, 0.98, 0), (0.11, 1.96, 0.16), 'primary')
    p.box((0, 1.50, 0), (1.38, 0.82, 0.13), 'secondary')
    p.box((-0.18, 1.51, 0.08), (0.88, 0.64, 0.05), 'skin')
    for i in range(3):
        p.box((-0.24 + 0.12 * i, 1.36 + 0.15 * i, 0.116), (0.48, 0.045, 0.03), 'eye')
    p.box((0.47, 1.5, 0.10), (0.15, 0.62, 0.08), 'metal')


def prop_sim_env_water_tower(p):
    for x in (-0.96, 0.96):
        for z in (-0.96, 0.96):
            p.box((x, 2.52, z), (0.27, 5.04, 0.27), 'secondary')
        for z0, z1 in ((-0.96, 0.96), (0.96, -0.96)):
            p.prism((x, 1, z0), (x, 4.65, z1), 0.09, 0.09, 4, 'metal', up=X)
    p.lathe(
        [(1.12, 4.90), (1.55, 5.32), (1.55, 7.04), (1.68, 7.12), (0.34, 7.84)],
        10,
        'primary',
        cap_start=True,
        cap_end=True,
    )
    for h in (5.49, 6.68):
        p.lathe([(1.57, h), (1.57, h + 0.08)], 10, 'metal')


def prop_sim_env_exchange_tower(p):
    # A sculpted 3-storey modular glazed corner exchange building (4 x 3.4 m footprint):
    # stone plinth, recessed ground-floor storefront windows with canopy on BOTH +Z and -X faces
    # (the -X face greets the Lantern Steps bridge!), recessed upper window bays with stone pilasters,
    # projecting sills, steel mullions, bracketed cornice, and a detailed mechanical penthouse.
    W, D, H = 4.0, 3.4, 7.6
    # Core recessed masonry shell.
    p.box((0, H / 2, 0), (W - 0.16, H, D - 0.16), 'skin', cap_start=False)
    # Ground-floor rusticated stone plinth + belt string courses between storeys.
    p.box((0, 0.28, 0), (W + 0.08, 0.56, D + 0.08), 'primary', cap_start=False, ao=-0.04)
    for sy in (2.82, 5.18):
        p.box((0, sy, 0), (W + 0.14, 0.18, D + 0.14), 'skin', ao=0.06)
        p.box((0, sy - 0.10, 0), (W + 0.08, 0.08, D + 0.08), 'primary', ao=-0.04)
    # Corner stone piers with quoin blocks on all 4 corners.
    for sx in (-1, 1):
        for sz in (-1, 1):
            p.box((sx * (W / 2 - 0.22), H / 2, sz * (D / 2 - 0.22)), (0.48, H, 0.48), 'skin', cap_start=False)
            for i in range(6):
                qy = 0.90 + 1.05 * i
                p.box((sx * (W / 2 - 0.18), qy, sz * (D / 2 - 0.18)), (0.54, 0.34, 0.54), 'skin', ao=0.04)
    # Four articulated facades with recessed glazed bays, mullions, projecting sills & lintels.
    faces = (
        (Z, D / 2, W, X),
        (-Z, D / 2, W, -X),
        (X, W / 2, D, -Z),
        (-X, W / 2, D, Z),
    )
    for normal, half_d, span, across in faces:
        # Center pilaster dividing each facade into two crisp architectural bays.
        p.box(normal * (half_d - 0.04) + V(0, H / 2, 0), (0.34, H, 0.24), 'skin', right=across, cap_start=False)
        bay_w = (span - 1.24) / 2
        for side in (-1, 1):
            bx = across * (side * (0.17 + bay_w / 2))
            # Ground-floor recessed storefront bay (0.56..2.52) with transom & canopy.
            c_g = normal * (half_d - 0.12) + bx + V(0, 1.54, 0)
            p.box(c_g, (bay_w - 0.06, 1.96, 0.08), 'eye', right=across, ao=-0.04)
            p.box(normal * (half_d - 0.06) + bx + V(0, 2.08, 0), (bay_w, 0.08, 0.12), 'metal', right=across)
            p.box(normal * (half_d - 0.06) + bx + V(0, 1.54, 0), (0.06, 1.96, 0.12), 'metal', right=across)
            p.box(normal * (half_d + 0.04) + bx + V(0, 0.58, 0), (bay_w + 0.08, 0.10, 0.18), 'skin', right=across, ao=0.06)
            # Two upper storeys of recessed windows with projecting sills, lintels & cross mullions.
            for wy in (3.92, 6.26):
                p.box(normal * (half_d - 0.10) + bx + V(0, wy, 0), (bay_w - 0.10, 1.46, 0.08), 'eye', right=across, ao=-0.02)
                p.box(normal * (half_d - 0.04) + bx + V(0, wy, 0), (0.06, 1.46, 0.10), 'metal', right=across)
                p.box(normal * (half_d - 0.04) + bx + V(0, wy + 0.18, 0), (bay_w - 0.10, 0.06, 0.10), 'metal', right=across)
                p.box(normal * (half_d + 0.06) + bx + V(0, wy - 0.78, 0), (bay_w + 0.08, 0.10, 0.22), 'skin', right=across, ao=0.08)
                p.box(normal * (half_d + 0.04) + bx + V(0, wy + 0.78, 0), (bay_w + 0.06, 0.14, 0.18), 'primary', right=across, ao=0.04)
        # Striped entrance marquee canopy on BOTH -X (bridge view) and +Z (street view) facades.
        if normal.x < -0.5 or normal.z > 0.5:
            canopy_w = span - 0.70
            p.box(normal * (half_d + 0.42) + V(0, 2.66, 0), (canopy_w, 0.16, 0.88), 'primary', right=across, ao=0.04)
            p.box(normal * (half_d + 0.84) + V(0, 2.72, 0), (canopy_w + 0.08, 0.12, 0.08), 'skin', right=across, ao=0.10)
            for rx in (-canopy_w * 0.36, canopy_w * 0.36):
                p.prism(normal * half_d + across * rx + V(0, 3.16, 0),
                        normal * (half_d + 0.76) + across * rx + V(0, 2.72, 0), 0.025, 0.025, 4, 'metal', up=Y)
    # Bracketed projecting cornice, parapet coping & mechanical penthouse with skylight.
    p.box((0, H + 0.16, 0), (W + 0.44, 0.28, D + 0.44), 'skin', bevel=0.03, ao=0.08)
    p.box((0, H + 0.54, 0), (W + 0.06, 0.48, D + 0.06), 'primary', cap_start=False)
    p.box((0, H + 0.82, 0), (W + 0.14, 0.10, D + 0.14), 'skin', ao=0.10)
    p.box((-0.35, H + 1.38, -0.20), (2.40, 1.12, 2.00), 'primary', cap_start=False)
    p.box((-0.35, H + 1.98, -0.20), (2.52, 0.12, 2.12), 'metal', ao=0.06)
    p.box((0.95, H + 1.12, 0.55), (0.86, 0.62, 0.86), 'metal', cap_start=False)


def prop_sim_env_kiln_stack(p):
    p.box((0, 0.62, 0), (2.20, 1.24, 2.2), 'skin', taper=0.89)
    p.lathe(
        [
            (0.92, 1.24),
            (0.78, 2.2),
            (0.51, 7.63),
            (0.62, 7.69),
            (0.62, 7.92),
            (0.40, 7.92),
            (0.40, 7.44),
        ],
        8,
        'primary',
        cap_end=True,
    )
    for y, r in ((2.2, 0.80), (4.89, 0.67), (7.31, 0.55)):
        p.lathe([(r, y), (r, y + 0.12)], 8, 'secondary')


ENVIRONMENT_PROPS = (
    (prop_sim_env_party_wall, 'Party Wall'),
    (prop_sim_env_fanlight_entry, 'Fanlight Entry'),
    (prop_sim_env_ribbon_window, 'Ribbon Window'),
    (prop_sim_env_serving_hatch, 'Serving Hatch'),
    (prop_sim_env_breezeblock, 'Breezeblock'),
    (prop_sim_env_corner_return, 'Corner Return'),
    (prop_sim_env_gallery_corner, 'Gallery Corner'),
    (prop_sim_env_terrazzo_floor, 'Terrazzo Floor'),
    (prop_sim_env_inspection_floor, 'Inspection Floor'),
    (prop_sim_env_roof_field, 'Roof Field'),
    (prop_sim_env_roof_scupper, 'Roof Scupper'),
    (prop_sim_env_lantern_roof, 'Lantern Roof'),
    (prop_sim_env_weavers_house, 'Weavers House'),
    (prop_sim_env_tide_hall, 'Tide Hall'),
    (prop_sim_env_boatwright_shop, 'Boatwright Shop'),
    (prop_sim_env_walk_path, 'Walk Path'),
    (prop_sim_env_bend_path, 'Bend Path'),
    (prop_sim_env_fork_path, 'Fork Path'),
    (prop_sim_env_cross_path, 'Cross Path'),
    (prop_sim_env_overlook_path, 'Overlook Path'),
    (prop_sim_env_espalier_edge, 'Espalier Edge'),
    (prop_sim_env_park_pergola, 'Park Pergola'),
    (prop_sim_env_rain_bed, 'Rain Bed'),
    (prop_sim_env_lane_rise, 'Lane Rise'),
    (prop_sim_env_pier_span, 'Pier Span'),
    (prop_sim_env_lattice_span, 'Lattice Span'),
    (prop_sim_env_abutment, 'Abutment'),
    (prop_sim_env_curb_cut, 'Curb Cut'),
    (prop_sim_env_pavement_link, 'Pavement Link'),
    (prop_sim_env_trench_drain, 'Trench Drain'),
    (prop_sim_env_alley_arch, 'Alley Arch'),
    (prop_sim_env_pipe_rack, 'Pipe Rack'),
    (prop_sim_env_sorting_cage, 'Sorting Cage'),
    (prop_sim_env_locker_bank, 'Locker Bank'),
    (prop_sim_env_tide_staff, 'Tide Staff'),
    (prop_sim_env_cycle_stand, 'Cycle Stand'),
    (prop_sim_env_book_exchange, 'Book Exchange'),
    (prop_sim_env_ferry_board, 'Ferry Board'),
    (prop_sim_env_water_tower, 'Water Tower'),
    (prop_sim_env_exchange_tower, 'Exchange Tower'),
    (prop_sim_env_kiln_stack, 'Kiln Stack'),
)
