"""Small collectible pickups and held items for `run-chisel-school`."""

from mathutils import Matrix
import polykit as pk
from polykit import V, X, Y, Z
from softkit import decal


def _notebook(p, thick=0.024, height=0.19, width=0.14, rings=6):
    """A ring-bound notebook. It is thin on X and tall on Y. The rings are on the -Z edge.

    All parts stay inside the box (thick, height, width).
    """
    body = thick - 0.004
    cover = 0.003
    tall = height - 0.004
    wide = width - 0.006
    zc = 0.003
    for sx in (-1, 1):
        p.box((sx * (body - cover) / 2, 0, zc), (cover, tall, wide), 'primary', ao=0.04)
    p.box((0, 0, zc + 0.002), (body - 2 * cover, tall - 0.010, wide - 0.008), 'secondary', ao=0.08)
    span = tall - 0.036
    for index in range(rings):
        y = -span / 2 + span * index / (rings - 1)
        p.box((0, y, -width / 2 + 0.006), (thick, 0.007, 0.012), 'metal', ao=0.10)
    # Elastic closure band near the open edge.
    p.box((0, 0, width / 2 - 0.022), (thick - 0.001, height, 0.009), 'accent', ao=0.10)
    # Name label with two written lines on the front cover, and a small label on the back cover.
    face = body / 2
    label_z = zc - 0.006
    label_w = width * 0.46
    decal(p, (face, height * 0.17, label_z), X, Y, label_w, 0.046, 'secondary', ao=0.12, lift=0.0010)
    for dy in (0.008, -0.008):
        decal(p, (face, height * 0.17 + dy, label_z), X, Y, label_w * 0.74, 0.0045, 'accent', ao=0.06, lift=0.0016)
    decal(p, (-face, -height * 0.26, label_z), -X, Y, label_w * 0.6, 0.020, 'secondary', ao=0.06, lift=0.0010)


def held_school_notebook(p):
    # Positioned outward (+X) at hand_l like held_sim_clipboard so it clears thigh/shorts.
    with p.placed(Matrix.Translation(V(0.022, 0.042, 0.024))):
        _notebook(p, thick=0.014, height=0.18, width=0.135, rings=5)


def prop_pickup_school_notebook(p):
    with p.placed(Matrix.Translation(Y * 0.10)):
        _notebook(p)


def _milk_carton(p):
    """A gable-top carton. All parts stay inside x, z = +-0.034 and y = -0.065..0.082, except the straw."""
    p.box((0, -0.010, 0), (0.064, 0.110, 0.064), 'secondary', ao=0.06)
    # Gable roof with a sealed top fin. The ridge is along X.
    p.loft([pk.rect_ring(V(0, 0.045, 0), X, Z, 0.032, 0.032), pk.rect_ring(V(0, 0.070, 0), X, Z, 0.032, 0.003)],
           'secondary', cap_end=True, ao=0.11)
    p.box((0, 0.076, 0), (0.064, 0.012, 0.006), 'secondary', ao=0.02)
    # Label band and brand marks.
    p.box((0, -0.040, 0), (0.067, 0.030, 0.067), 'accent', cap_start=False, cap_end=False, ao=0.10)
    for side in (-1, 1):
        decal(p, (0, 0.008, side * 0.032), Z * side, X + Y, 0.026, 0.026, 'primary', ao=0.10, lift=0.0010)
        decal(p, (0, -0.040, side * 0.0335), Z * side, Y, 0.036, 0.007, 'secondary', ao=0.12, lift=0.0010)
        decal(p, (side * 0.032, 0.022, 0), X * side, Y, 0.044, 0.007, 'primary', ao=0.10, lift=0.0010)
        decal(p, (side * 0.032, 0.008, 0), X * side, Y, 0.030, 0.007, 'accent', ao=0.10, lift=0.0010)
    # Drinking straw through the roof.
    p.tube([V(0.012, 0.054, 0.012), V(0.017, 0.100, 0.021)], [0.0035, 0.0035], 4, 'accent', up=X, cap_end=True, ao=0.14)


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
