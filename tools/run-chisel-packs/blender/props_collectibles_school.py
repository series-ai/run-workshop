"""Small collectible pickups and held items for `run-chisel-school`."""

from mathutils import Matrix
from polykit import V, X, Y, Z


def _notebook(p):
    p.box((0, 0, 0), (0.024, 0.19, 0.14), 'primary', bevel=0.005, ao=0.06)
    p.box((0.006, 0, 0.005), (0.018, 0.175, 0.128), 'secondary', ao=0.10)
    p.box((-0.012, 0, -0.065), (0.014, 0.18, 0.016), 'accent', ao=0.12)


def held_school_notebook(p):
    # Positioned outward (+X) at hand_l like held_sim_clipboard so it clears thigh/shorts.
    with p.placed(Matrix.Translation(V(0.022, 0.042, 0.024))):
        p.box((0, 0, 0), (0.014, 0.18, 0.135), 'primary', ao=0.06)
        p.box((0.004, 0, 0.004), (0.010, 0.168, 0.122), 'secondary', ao=0.10)
        p.box((-0.006, 0, -0.060), (0.010, 0.172, 0.014), 'accent', ao=0.12)


def prop_pickup_school_notebook(p):
    with p.placed(Matrix.Translation(Y * 0.10)):
        _notebook(p)


def _milk_carton(p):
    p.box((0, -0.01, 0), (0.065, 0.11, 0.065), 'secondary', bevel=0.006, ao=0.08)
    p.box((0, 0.01, 0), (0.068, 0.038, 0.068), 'accent', ao=0.10)
    p.box((0, 0.065, 0), (0.056, 0.034, 0.056), 'secondary', taper=(0.25, 0.90), ao=0.10)


def held_school_milk_carton(p):
    # Gripped outward (-X) and forward (+Z) of right knuckles like held_tankard so it clears shorts/palm.
    p.tube([V(-0.006, -0.040, 0.0), V(-0.006, 0.040, 0.0)], [0.011, 0.011], 4, 'accent', up=Z, cap_start=True, cap_end=True)
    p.tube([V(-0.006, 0.0, 0.0), V(-0.042, 0.0, 0.065)], [0.009, 0.009], 4, 'accent', up=Y)
    with p.placed(Matrix.Translation(V(-0.044, 0.006, 0.095))):
        _milk_carton(p)


def prop_pickup_school_milk_carton(p):
    with p.placed(Matrix.Translation(Y * 0.07)):
        _milk_carton(p)


COLLECTIBLE_HELD = [
    (held_school_notebook, 'Class Notebook', 'hand_l'),
    (held_school_milk_carton, 'School Milk Carton', 'hand_r'),
]

COLLECTIBLE_PROPS = [
    (prop_pickup_school_notebook, 'Class Notebook Pickup'),
    (prop_pickup_school_milk_carton, 'School Milk Carton Pickup'),
]
