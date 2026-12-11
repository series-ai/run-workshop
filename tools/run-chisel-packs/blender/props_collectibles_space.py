"""Small collectible pickups and held rewards for `run-chisel-space`."""

from mathutils import Matrix
from polykit import V, X, Y, Z


def _star_core(p):
    p.box((0, 0, 0), (0.11, 0.11, 0.11), 'accent', bevel=0.022, ao=0.14)
    p.box((0, 0, 0), (0.14, 0.04, 0.14), 'metal', bevel=0.008, ao=0.08)
    p.box((0, 0, 0), (0.06, 0.15, 0.06), 'eye', bevel=0.01, ao=0.24)


def held_space_star_core(p):
    p.tube([V(0, -0.04, 0), V(0, 0.09, 0)], [0.014, 0.014], 5, 'metal', up=Z, cap_start=True)
    with p.placed(Matrix.Translation(V(0.0, 0.155, 0.015))):
        _star_core(p)


def prop_pickup_space_star_core(p):
    with p.placed(Matrix.Translation(Y * 0.08)):
        _star_core(p)


def _moon_crystal(p):
    p.lathe([(0.05, -0.08), (0.07, 0.0), (0.04, 0.09)], 6, 'eye', cap_start=True, tip_end=V(0, 0.16, 0), ao=0.24)
    p.lathe([(0.065, -0.085), (0.055, -0.05)], 6, 'metal', cap_start=True, ao=0.08)


def held_space_moon_crystal(p):
    p.tube([V(-0.008, -0.038, 0), V(-0.016, 0.088, 0.016)], [0.014, 0.014], 5, 'metal', up=Z, cap_start=True)
    with p.placed(Matrix.Translation(V(-0.024, 0.165, 0.030))):
        _moon_crystal(p)


def prop_pickup_space_moon_crystal(p):
    with p.placed(Matrix.Translation(Y * 0.085)):
        _moon_crystal(p)


COLLECTIBLE_HELD = [
    (held_space_star_core, 'Star Energy Core', 'hand_l'),
    (held_space_moon_crystal, 'Lunar Crystal Shard', 'hand_r'),
]

COLLECTIBLE_PROPS = [
    (prop_pickup_space_star_core, 'Star Energy Core Pickup'),
    (prop_pickup_space_moon_crystal, 'Lunar Crystal Pickup'),
]
