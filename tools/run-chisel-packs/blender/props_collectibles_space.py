"""Small collectible pickups and held rewards for `run-chisel-space`."""

import math
from mathutils import Matrix
from polykit import V, X, Y, Z
from softkit import crystal, orb


def _star_core(p, sides=8):
    """A bright core in a metal ring, with a point above, a point below, and four star points on the rim."""
    orb(p, (0, 0, 0), 0.046, 0.046, 6, 'eye', stacks=3, ao=0.24)
    p.lathe([(0.048, -0.011), (0.074, 0.0), (0.048, 0.011)], sides, 'metal', cap_start=True, cap_end=True, ao=0.08)
    for side in (-1, 1):
        p.prism((0, side * 0.036, 0), (0, side * 0.078, 0), 0.020, 0.003, 4, 'accent', up=Z, cap_start=False, ao=0.14)
    for index in range(4):
        angle = math.tau * (index + 0.5) / 4
        out = V(math.cos(angle), 0, math.sin(angle))
        p.prism(out * 0.058, out * 0.098, 0.014, 0.002, 4, 'accent', up=Y, cap_start=False, ao=0.14)


def held_space_star_core(p):
    # The held copy uses a six-sided ring. The largest held item of each hand counts in the avatar budget.
    p.tube([V(0, -0.04, 0), V(0, 0.09, 0)], [0.014, 0.014], 5, 'metal', up=Z, cap_start=True)
    with p.placed(Matrix.Translation(V(0.0, 0.158, 0.015))):
        _star_core(p, sides=6)


def prop_pickup_space_star_core(p):
    with p.placed(Matrix.Translation(Y * 0.083)):
        _star_core(p)


def _moon_crystal(p):
    """One tall shard and two small shards in a faceted metal socket."""
    crystal(p, (0, -0.070, 0), (0, 0.160, 0), 0.040, 'eye', n=6, shaft=0.56, flare=1.42, ao=0.24)
    crystal(p, (0.022, -0.068, 0.010), (0.068, 0.050, 0.026), 0.020, 'eye', n=4, shaft=0.6, flare=1.3, ao=0.16)
    crystal(p, (-0.020, -0.068, -0.014), (-0.058, 0.022, -0.034), 0.017, 'eye', n=4, shaft=0.6, flare=1.3, ao=0.30)
    p.lathe([(0.050, -0.085), (0.068, -0.070), (0.058, -0.046)], 6, 'metal', cap_start=True, cap_end=True, ao=0.08)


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
