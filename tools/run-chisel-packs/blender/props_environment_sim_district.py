"""District parts use metres. Front is +Z. Wall bays span 2 m and rise 2.8 m.

The corner joins the wall grid at (1, -0.9) and (-0.9, 1) in XZ.
The shop has a 1.3 m opening. Its front posts stand at Z = 0.66.
Roof tiles span 2 m square. The curb rises toward +Z.
"""

from math import cos, pi, sin, sqrt

from polykit import X, Z
from props_level_common import gable_roof


def prop_sim_env_cut_corner(p):
    # Two returns meet a diagonal display window.
    for h, height, role in ((0.31, 0.62, 'primary'), (1.46, 1.68, 'eye'), (2.55, 0.50, 'secondary')):
        p.box((0.5, h, -0.9), (1, height, 0.20), role)
        p.box((-0.9, h, 0.5), (0.20, height, 1), role)
        p.box((-0.45, h, -0.45), (0.9 * sqrt(2), height, 0.14), role, right=(1, 0, -1))
    for x, z in ((0, -0.9), (-0.9, 0), (0.92, -0.9), (-0.9, 0.91)):
        p.box((x, 1.46, z), (0.14, 1.68, 0.18), 'skin')
    for h in (0.62, 2.04, 2.30):
        p.box((-0.45, h, -0.45), (1.34, 0.075, 0.20), 'skin', right=(1, 0, -1))


def prop_sim_env_shop_recess(p):
    for x in (-0.825, 0.825):
        p.box((x, 1.4, -0.66), (0.35, 2.8, 0.18), 'primary')
        p.box((x, 1.42, -0.55), (0.27, 1.54, 0.05), 'eye')
        p.box((x, 1.18, 0.66), (0.13, 2.36, 0.18), 'secondary')
        p.box((x, 0.16, 0.66), (0.24, 0.32, 0.18), 'skin')
        p.box((x, 2.16, -0.54), (0.16, 0.22, 0.18), 'secondary')
        p.lathe(
            [(0.06, 2.08), (0.115, 2.15), (0.09, 2.27)],
            8,
            'skin',
            center=(x, 0, -0.44),
            cap_start=True,
            cap_end=True,
        )
    p.box((0, 2.42, 0), (2, 0.16, 1.5), 'skin')
    p.box((0, 2.65, -0.66), (2, 0.30, 0.18), 'primary')
    p.box((0, 2.45, 0.69), (1.83, 0.19, 0.12), 'accent')


def prop_sim_env_mansard_tile(p):
    p.box((0, 0.08, 0), (2, 0.16, 2), 'skin')
    p.box((0, 0.70, 0), (2, 1.08, 2), 'metal', taper=(1, 0.40))
    p.box((0, 1.29, 0), (2, 0.10, 0.84), 'secondary')
    p.box((0, 0.58, 0.67), (0.80, 0.74, 0.41), 'primary')
    p.box((0, 0.60, 0.89), (0.58, 0.52, 0.06), 'eye')
    p.box((0, 0.60, 0.93), (0.05, 0.52, 0.04), 'skin')
    gable_roof(p, 0, 0.95, 0.69, 1, 0.58, 0.31, 'secondary', along='z', overhang=0)


def prop_sim_env_office_coping(p):
    p.box((0, 0.08, 0), (2, 0.16, 2), 'metal')
    p.box((0, 0.42, 0.88), (2, 0.52, 0.18), 'secondary')
    p.box((0, 0.72, 0.88), (2, 0.08, 0.24), 'skin')
    for x in (-0.74, 0, 0.74):
        p.box((x, 0.43, 0.985), (0.06, 0.50, 0.03), 'metal')


def prop_sim_env_escape_balcony(p):
    # The rear rail is open at the window. The ladder ends at the deck.
    for x in (-0.76, -0.28):
        p.box((x, 1.46, 0.54), (0.06, 2.92, 0.08), 'metal')
    for i in range(10):
        p.box((-0.52, 0.22 + i * 0.29, 0.54), (0.46, 0.045, 0.06), 'skin')
    p.box((0, 2.91, -0.05), (2, 0.096, 1.02), 'secondary')
    for x in (-0.94, -0.12, 0.94):
        p.box((x, 3.43, -0.02 if x < -0.5 else 0.44), (0.07, 0.95, 0.07), 'metal')
    for h in (3.44, 3.90):
        p.box((0.42, h, 0.44), (1.12, 0.06, 0.07), 'metal')
        for x in (-0.94, 0.94):
            p.box((x, h, -0.05), (0.07, 0.06, 1.02), 'metal')
    for x in (-0.75, 0.75):
        p.prism((x, 2.18, -0.52), (x, 2.86, 0.43), 0.06, 0.06, 4, 'metal', up=X)


def prop_sim_env_civic_arcade(p):
    # The inner arch starts at 1.8 m. Each stone has radial joints.
    for side in (-1, 1):
        x = side * 0.88
        p.box((x, 0.12, 0), (0.24, 0.24, 0.48), 'secondary')
        p.box((x, 0.96, 0), (0.21, 1.44, 0.38), 'primary')
        p.box((x, 1.74, 0), (0.24, 0.12, 0.48), 'skin')
    for i in range(9):
        a, b = i * pi / 9, (i + 1) * pi / 9
        radius = 1 if i == 4 else 0.98
        profile = [(r * cos(t), 1.8 + r * sin(t)) for r, t in ((0.76, a), (radius, a), (radius, b), (0.76, b))]
        depth = 0.25 if i == 4 else 0.22
        p.loft(
            [[(x, y, z) for x, y in profile] for z in (-depth, depth)],
            'skin' if i % 3 else 'primary',
            cap_start=True,
            cap_end=True,
        )
    p.box((0, 2.76, 0), (2, 0.08, 0.46), 'skin')


def prop_sim_env_clock_pavilion(p):
    p.box((0, 0.10, 0), (2, 0.20, 2), 'skin')
    p.box((0, 0.98, 0), (1.60, 1.56, 1.50), 'primary')
    for z in (-0.76, 0.76):
        side = 1 if z > 0 else -1
        p.prism((0, 1.04, z), (0, 1.04, z + side * 0.08), 0.62, 0.62, 16, 'secondary')
        p.prism((0, 1.04, z + side * 0.08), (0, 1.04, z + side * 0.11), 0.52, 0.52, 16, 'skin')
        for x, y in ((0, 0.41), (0.25, -0.10)):
            p.prism((0, 1.04, z + side * 0.14), (x, 1.04 + y, z + side * 0.14), 0.041, 0.031, 4, 'secondary', up=Z)
    p.box((0, 1.82, 0), (1.86, 0.12, 1.78), 'skin')
    p.box((0, 2.31, 0), (1.84, 0.86, 1.76), 'metal', taper=0.32)
    p.lathe([(0.20, 2.74), (0.15, 2.89), (0.03, 3.24)], 8, 'accent', cap_end=True)


def prop_sim_env_commuter_gate(p):
    # Four portal posts carry a barrel roof over the passenger aisle.
    for x in (-1.3, 1.3):
        for z in (-1.27, 1.27):
            p.box((x, 0.26, z), (0.38, 0.52, 0.38), 'skin')
            p.box((x, 1.50, z), (0.18, 1.96, 0.20), 'metal')
        p.box((x, 2.54, 0), (0.24, 0.12, 2.9), 'secondary')
        p.box((x, 0.94, 0), (0.10, 0.08, 2.6), 'metal')
    for i in range(8):
        a, b = i * pi / 8, (i + 1) * pi / 8
        profile = [
            (w * cos(t), 2.56 + h * sin(t))
            for w, h, t in ((1.48, 0.76, a), (1.48, 0.76, b), (1.40, 0.67, b), (1.40, 0.67, a))
        ]
        p.loft(
            [[(x, y, z) for x, y in profile] for z in (-1.5, 1.5)],
            'eye' if i in (2, 3, 4, 5) else 'primary',
            cap_start=True,
            cap_end=True,
        )
    for z in (-1.38, 1.38):
        p.box((0, 2.67, z), (2.60, 0.26, 0.14), 'primary')
        for x in (-0.24, 0.24):
            p.box((x, 2.69, z), (0.32, 0.09, 0.16), 'skin')


def prop_sim_env_tactile_apron(p):
    profile = [(-1, 0), (1, 0), (1, 0.158), (0.25, 0.158), (-0.82, 0.07), (-1, 0.07)]
    p.loft([[(x, h, z) for z, h in profile] for x in (-1, 1)], 'skin', cap_start=True, cap_end=True)
    for x in (-0.75, -0.45, -0.15, 0.15, 0.45, 0.75):
        p.box((x, 0.161, 0.53), (0.12, 0.006, 0.35), 'accent')


def prop_sim_env_park_seatwall(p):
    p.box((0, 0.22, 0), (2, 0.44, 0.90), 'primary')
    for z in (-0.38, 0.38):
        p.box((0, 0.47, z), (2, 0.06, 0.14), 'skin')
    for x in (-0.66, -0.23, 0.21, 0.68):
        p.lathe(
            [(0.17, 0.44), (0.32, 0.65), (0.20, 0.87 + 0.10 * cos(x * 7))],
            7,
            'hair',
            center=(x, 0, -0.06),
            cap_end=True,
        )
    for z in (0.20, 0.35):
        p.box((0, 0.52, z), (2, 0.045, 0.13), 'accent')


def prop_sim_env_condenser(p):
    p.box((0, 0.09, 0), (1.48, 0.18, 0.92), 'secondary')
    p.box((0, 0.57, 0), (1.38, 0.78, 0.84), 'skin')
    for x in (-0.35, 0.35):
        p.prism((x, 0.58, 0.41), (x, 0.58, 0.45), 0.30, 0.30, 12, 'secondary')
        for i in range(5):
            a = i * 2 * pi / 5
            p.box(
                (x + 0.12 * cos(a), 0.58 + 0.12 * sin(a), 0.46),
                (0.24, 0.09, 0.025),
                'metal',
                right=(cos(a), sin(a), 0),
                up=(-sin(a), cos(a), 0),
            )
        p.prism((x, 0.58, 0.46), (x, 0.58, 0.49), 0.073, 0.073, 8, 'skin')


def prop_sim_env_alley_header(p):
    for x in (-0.64, 0.64):
        p.prism((x, 0, 0), (x, 2.02, 0), 0.12, 0.12, 8, 'metal', up=Z)
        for h in (0.23, 1.25):
            p.prism((x, h, 0), (x, h + 0.10, 0), 0.16, 0.16, 8, 'secondary', up=Z)
    p.prism((-0.74, 1.98, 0), (0.74, 1.98, 0), 0.14, 0.14, 8, 'metal')
    p.prism((0.64, 1.1, 0), (0.64, 1.1, 0.24), 0.05, 0.05, 8, 'secondary')
    for i in range(8):
        a, b = i * pi / 4, (i + 1) * pi / 4
        p.prism(
            (0.64 + 0.21 * cos(a), 1.1 + 0.21 * sin(a), 0.25),
            (0.64 + 0.21 * cos(b), 1.1 + 0.21 * sin(b), 0.25),
            0.036,
            0.036,
            5,
            'accent',
            up=Z,
        )
    p.box((0.64, 1.1, 0.25), (0.4, 0.05, 0.055), 'accent')


def prop_sim_env_market_marquee(p):
    # Brackets support a glazed canopy. The brass lamps hang below its eaves.
    for x in (-0.86, 0.86):
        p.prism((x, 0.04, -0.50), (x, 0.52, 0.40), 0.04, 0.04, 4, 'metal', up=X)
        p.box((x, 0.27, -0.52), (0.13, 0.54, 0.08), 'secondary')
    for i in range(5):
        x = -0.8 + 0.4 * i
        p.loft(
            [
                [(xx, y, z) for y, z in ((0.48, 0.55), (0.64, -0.56), (0.71, -0.56), (0.55, 0.55))]
                for xx in (x - 0.20, x + 0.20)
            ],
            'skin' if i % 2 == 0 else 'eye',
            cap_start=True,
            cap_end=True,
        )
    p.box((0, 0.48, 0.51), (2, 0.12, 0.08), 'accent')
    for x in (-0.67, 0.67):
        p.box((x, 0.40, 0.39), (0.08, 0.18, 0.08), 'metal')
        p.lathe(
            [(0.07, 0.13), (0.14, 0.20), (0.11, 0.31), (0.055, 0.34)],
            8,
            'skin',
            center=(x, 0, 0.39),
            cap_start=True,
            cap_end=True,
        )


def _shop_sign(p):
    p.box((0, 0.36, 0), (1.44, 0.72, 0.12), 'primary', corner=0.035)
    for x in (-0.51, 0.51):
        p.box((x, 0.83, 0), (0.055, 0.22, 0.06), 'metal')


def prop_sim_env_bakers_sign(p):
    _shop_sign(p)
    for side in (-1, 1):
        p.box((0, 0.36, side * 0.067), (0.90, 0.36, 0.06), 'accent', corner=0.028)
        for x in (-0.28, 0, 0.28):
            p.box((x, 0.38, side * 0.10), (0.06, 0.24, 0.02), 'skin', right=(0.94, -0.34, 0), up=(0.34, 0.94, 0))


def prop_sim_env_blossom_sign(p):
    _shop_sign(p)
    for side in (-1, 1):
        for i in range(5):
            a = 2 * pi * i / 5
            x, y = 0.17 * cos(a), 0.36 + 0.17 * sin(a)
            p.prism((x, y, side * 0.06), (x, y, side * 0.10), 0.13, 0.13, 7, 'accent')
        p.prism((0, 0.36, side * 0.10), (0, 0.36, side * 0.12), 0.105, 0.105, 8, 'skin')


def prop_sim_env_orchard_sign(p):
    _shop_sign(p)
    for side in (-1, 1):
        for x in (-0.12, 0.12):
            p.prism((x, 0.34, side * 0.06), (x, 0.34, side * 0.10), 0.20, 0.20, 8, 'accent')
        p.box((0.08, 0.57, side * 0.09), (0.25, 0.08, 0.05), 'hair', right=(0.9, 0.44, 0), up=(-0.44, 0.9, 0))


def prop_sim_env_preserve_sign(p):
    _shop_sign(p)
    for side in (-1, 1):
        p.box((0, 0.32, side * 0.07), (0.39, 0.36, 0.06), 'accent', taper=0.86)
        p.box((0, 0.54, side * 0.07), (0.40, 0.08, 0.07), 'metal')
        p.box((0, 0.32, side * 0.11), (0.30, 0.15, 0.03), 'skin')


ENVIRONMENT_PROPS = [
    (prop_sim_env_cut_corner, 'Chamfered Shop Window'),
    (prop_sim_env_shop_recess, 'Recessed Shop Porch'),
    (prop_sim_env_mansard_tile, 'Mansard Dormer'),
    (prop_sim_env_office_coping, 'Office Parapet'),
    (prop_sim_env_escape_balcony, 'Fire Escape Balcony'),
    (prop_sim_env_civic_arcade, 'Civic Arcade Bay'),
    (prop_sim_env_clock_pavilion, 'Station Clock Roof'),
    (prop_sim_env_commuter_gate, 'Vaulted Commuter Entrance'),
    (prop_sim_env_tactile_apron, 'Tactile Lane Apron'),
    (prop_sim_env_park_seatwall, 'Garden Seat Wall'),
    (prop_sim_env_condenser, 'Twin Fan Condenser'),
    (prop_sim_env_alley_header, 'Alley Valve Manifold'),
    (prop_sim_env_market_marquee, 'Glazed Market Canopy'),
    (prop_sim_env_orchard_sign, 'Orchard Sign'),
    (prop_sim_env_preserve_sign, 'Jam Jar Sign'),
    (prop_sim_env_bakers_sign, 'Baker Sign'),
    (prop_sim_env_blossom_sign, 'Flower Shop Sign'),
]
