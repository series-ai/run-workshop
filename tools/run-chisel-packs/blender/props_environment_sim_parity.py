"""Sim street, fleet, civic and room-lining props. Units are metres. Front is +Z.

Fleet. The hatchback liveries reuse the hatchback body (3.9 m). The panel van is 5.2 m long
and 2.1 m high. The pickup is 5.2 m long with an open bed behind the cab.

Roadworks pit. A 4 x 6 m avenue straight with an open excavation in the -Z lane. Its base is
the pit floor, 0.9 m below the road base. Put it at Y = -0.9 in place of an avenue straight.

Curb inlet. The curb face is at Z = 0, the road at +Z and the sidewalk at -Z. The base is the
asphalt surface. Put it at Y = 0.07 against an avenue curb face.

Cellar doors, news boxes, meters and the ATM stand on the sidewalk at Y = 0.158.

Hospital wing. A 4 m bay, two storeys and a parapet, 8 m deep. Bays join at X = +/-2. The
front wall face is at Z = 0, level with the hospital entrance wall.

Park fence. A 2 m bay: a low brick wall with an iron railing and a brick pier at X = -1. Bays
join at X = +/-1. The end pier closes a run at X = +1 of the last bay.

Shop icon bracket. A wall arm with a shelf. The wall is at Z = 0. The shelf top is 0.42 m
above the base and runs 0.04..1.0 m out from the wall. Stand a shop icon on it 0.55 m out.

Brick storey variants. They have the axes and joins of prop_sim_env_brick_upper. Swap them in
for street bays of a brick building.

Room linings. The room is at +Z and the lining face is at Z = 0. The rear lining lines the
room face of a brick service storey (prop_sim_env_brick_rear). Its window reveal is at
X = -0.55..-0.05 and Y = 1.042..2.042 above the floor. The corner lining lines a brick
corner storey (prop_sim_env_brick_corner_upper) in the same axes as that storey. Its faces
are at X = -0.76 and Z = -0.76, 0.04 m in front of the brick. Put a lining at the floor height,
0.158 m above the storey base.
"""

from math import cos, pi, sin

from mathutils import Matrix
from polykit import V, X, Y, Z
from props_environment_sim_civic_life import LINE, _box, _garment, _post, _rod, _shirt, _wire
from props_environment_sim_streets import _lens, car, prop_sim_env_hatchback, tire, wheel_arch
from props_environment_sim_towers import _brick_upper


# ---- Hatchback liveries ----------------------------------------------------------------------

def prop_sim_env_hatchback_cherry(p):
    # Cherry red with a black roof panel and black mirror caps.
    prop_sim_env_hatchback(p)
    p.box((0, 1.52, -0.7), (1.3, 0.03, 1.36), 'secondary', taper=(0.97, 0.97))


def prop_sim_env_hatchback_mustard(p):
    # Mustard yellow with roof rails and a black roof box.
    prop_sim_env_hatchback(p)
    for side in (-1, 1):
        _box(p, side * 0.58 - 0.025, side * 0.58 + 0.025, 1.51, 1.56, -1.3, -0.1, 'metal')
    p.box((0, 1.65, -0.72), (0.82, 0.18, 1.06), 'secondary', bevel=0.04, taper=(0.9, 0.94))


def prop_sim_env_hatchback_sky(p):
    # Sky blue with twin white stripes over the bonnet and the roof.
    prop_sim_env_hatchback(p)
    slope = V(0, -0.11, 1).normalized()
    normal = V(0, 1, 0.11).normalized()
    for x in (-0.17, 0.17):
        p.plate(V(x, 0.824, 1.3), normal, slope, 0.14, 0.7, 0.006, 'skin', shrink=0.98, ao=0.1)
        p.plate(V(x, 1.511, -0.7), Y, Z, 0.14, 1.3, 0.006, 'skin', shrink=0.98, ao=0.1)


def prop_sim_env_hatchback_pearl(p):
    # Pearl white with an orange waist stripe along both doors.
    prop_sim_env_hatchback(p)
    for side in (-1, 1):
        p.plate(V(side * 0.852, 0.5, -0.04), V(side, -0.096, 0), Z, 0.09, 1.38, 0.006, 'primary', shrink=0.98)


# ---- Panel van and pickup --------------------------------------------------------------------

def prop_sim_env_panel_van(p):
    # A sculpted high-roof panel van with ribbed cargo walls, sliding door track, rear windows & alloy wheels.
    body = [(2.60, 0.38, 0.48, 0.66, 0.86, 0.85), (2.42, 0.34, 0.46, 0.74, 1.00, 0.96), (1.70, 0.34, 0.46, 0.80, 1.10, 0.98),
            (1.20, 0.34, 0.46, 0.82, 1.14, 0.98), (-2.46, 0.34, 0.46, 0.82, 1.14, 0.98), (-2.60, 0.38, 0.50, 0.80, 1.10, 0.93)]
    cabin = [(1.30, 1.14, 1.14, 0.94, 0.90), (0.72, 1.15, 2.00, 0.94, 0.86), (0.30, 1.15, 2.00, 0.94, 0.86)]
    car(p, 'accent', body, cabin, wheels=(0.88, 0.38, 0.25, 1.75, -1.75),
        pillars=((1.26, 0.74, 0.10), (0.36, 0.34, 0.10)), roof=(0.74, 0.30, 2.00), mirror_z=1.18, handles=False)
    p.box((0, 1.60, -1.15), (1.92, 0.94, 2.92), 'accent', bevel=0.04, cap_start=False)
    for rz in (0.0, -0.75, -1.50, -2.25):
        p.box((0, 2.08, rz), (1.56, 0.028, 0.06), 'metal', ao=-0.04)
    # Side stripe, vertical cargo stiffening ribs, sliding door track & handle.
    for side in (-1, 1):
        p.plate(V(side * 0.962, 1.36, -1.15), X * side, Y, 2.78, 0.18, 0.012, 'primary', shrink=0.98, ao=0.06)
        for rz in (-0.05, -0.60, -1.15, -1.70, -2.25):
            p.box((side * 0.97, 1.56, rz), (0.022, 0.82, 0.045), 'accent', ao=-0.05)
        p.box((side * 0.98, 1.78, -0.52), (0.032, 0.04, 1.24), 'metal', ao=-0.06)
        p.box((side * 0.99, 1.06, 0.04), (0.035, 0.045, 0.16), 'secondary')
        p.box((side * 0.99, 1.04, 0.56), (0.035, 0.045, 0.16), 'secondary')
    # Rear split doors with framed tinted windows, vertical taillights & step bumper.
    p.box((0, 1.56, -2.61), (0.038, 1.48, 0.02), 'secondary', ao=-0.18)
    for side in (-1, 1):
        p.box((side * 0.44, 1.72, -2.615), (0.64, 0.46, 0.025), 'secondary')
        p.plate(V(side * 0.44, 1.72, -2.63), -Z, Y, 0.56, 0.38, 0.01, 'eye', shrink=0.96, ao=0.14)
        p.box((side * 0.84, 1.48, -2.615), (0.14, 0.54, 0.025), 'secondary')
        p.box((side * 0.84, 1.52, -2.63), (0.10, 0.44, 0.014), 'hair', ao=0.14)
    p.box((0, 0.36, -2.72), (1.24, 0.08, 0.24), 'metal', bevel=0.015)


def prop_sim_env_pickup(p):
    # A sculpted crew-cab pickup with framed bed rails, roll bar, toolbox, wheel arches & alloy wheels.
    body = [(2.60, 0.42, 0.52, 0.72, 0.90, 0.85), (2.42, 0.38, 0.50, 0.78, 1.02, 0.96), (1.40, 0.38, 0.50, 0.82, 1.12, 0.97),
            (0.90, 0.38, 0.50, 0.82, 1.14, 0.97), (-0.55, 0.38, 0.50, 0.82, 1.14, 0.97)]
    cabin = [(0.95, 1.14, 1.14, 0.92, 0.86), (0.45, 1.15, 1.78, 0.92, 0.78), (-0.50, 1.15, 1.78, 0.92, 0.78)]
    car(p, 'accent', body, cabin, wheels=(0.88, 0.40, 0.26, 1.70), lower='secondary',
        pillars=((0.92, 0.45, 0.09), (-0.04, -0.06, 0.09), (-0.46, -0.48, 0.11)), roof=(0.45, -0.50, 1.78),
        mirror_z=0.86)
    # Bed floor, sculpted side panels with top rails, rear wheel arches & recessed alloy wheels.
    _box(p, -0.82, 0.82, 0.38, 0.62, -2.55, -0.55, 'secondary')
    _box(p, -0.90, 0.90, 0.62, 0.70, -2.55, -0.55, 'metal', ao=-0.08)
    for side in (-1, 1):
        _box(p, side * 0.90, side * 0.97, 0.46, 1.14, -2.55, -0.55, 'accent')
        _box(p, side * 0.89, side * 0.98, 1.14, 1.19, -2.56, -0.55, 'secondary')
        p.box((side * 0.94, 0.50, -1.02), (0.08, 0.12, 0.86), 'secondary', ao=-0.10)
        # Tubular chrome roll bar behind cab.
        p.prism((side * 0.84, 1.18, -0.66), (side * 0.78, 1.74, -0.66), 0.042, 0.042, 6, 'metal', up=Z)
        p.prism((side * 0.84, 1.18, -1.24), (side * 0.78, 1.70, -0.68), 0.036, 0.036, 6, 'metal', up=X)
        wheel_arch(p, side * 0.97, -1.80, 0.40, side, 'accent', well=True)
        tire(p, side * 0.98, -1.80, 0.40, 0.26, side, n=12)
    p.prism((-0.78, 1.74, -0.66), (0.78, 1.74, -0.66), 0.042, 0.042, 6, 'metal', up=Y)
    _box(p, -0.97, 0.97, 0.48, 1.14, -2.62, -2.55, 'accent')
    _box(p, -0.22, 0.22, 0.94, 1.00, -2.64, -2.61, 'secondary')
    for side in (-1, 1):
        p.box((side * 0.86, 0.90, -2.625), (0.18, 0.36, 0.03), 'secondary')
        p.box((side * 0.86, 0.92, -2.645), (0.13, 0.28, 0.012), 'hair', ao=0.14)
    _box(p, -1.00, 1.00, 0.36, 0.48, -2.74, -2.60, 'metal')
    _box(p, -0.88, 0.88, 0.70, 1.08, -0.92, -0.60, 'metal', ao=0.06)
    _box(p, -0.85, 0.85, 1.08, 1.12, -0.92, -0.60, 'secondary')
    p.box((0.38, 0.92, -1.90), (0.50, 0.44, 0.56), 'primary', bevel=0.02)


# ---- Roadworks pit ---------------------------------------------------------------------------

PIT = 0.9
PIT_X = 1.2
PIT_Z = (-2.1, -0.6)


def prop_sim_env_roadworks_pit(p):
    # An open excavation in the -Z lane of an avenue straight. Water and gas mains and a duct cross
    # the pit. Timber shoring holds the long walls and a ladder leads down. Barriers ring the hole.
    road = PIT + 0.07
    z0, z1 = PIT_Z
    for a, b, c, d in ((-2, 2, z1, 2.85), (-2, 2, -2.85, z0), (-2, -PIT_X, z0, z1), (PIT_X, 2, z0, z1)):
        _box(p, a, b, PIT, road, c, d, 'secondary', ao=-0.12, cap_start=False)
    for side in (-1, 1):
        _box(p, -2, 2, PIT, PIT + 0.158, side * 2.85, side * 3, 'metal', ao=-0.04, cap_start=False)
        p.plate(V(0, road, side * 2.62), Y, X, 0.1, 4, 0.008, 'skin', shrink=0.96, ao=0.06)
    for x in (-1, 1):
        p.plate(V(x, road, 0), Y, Z, 1.2, 0.12, 0.008, 'skin', shrink=0.96, ao=0.12)
    # Pit walls and floor. The asphalt edge shows as a dark band above the soil.
    _box(p, -PIT_X, PIT_X, 0, 0.04, z0, z1, 'primary', ao=-0.3, cap_start=False)
    for a, b, c, d in ((-PIT_X - 0.1, PIT_X + 0.1, z1, z1 + 0.1), (-PIT_X - 0.1, PIT_X + 0.1, z0 - 0.1, z0),
                       (-PIT_X - 0.1, -PIT_X, z0, z1), (PIT_X, PIT_X + 0.1, z0, z1)):
        _box(p, a, b, 0, PIT - 0.12, c, d, 'primary', ao=-0.16, cap_start=False, cap_end=False)
        _box(p, a, b, PIT - 0.12, PIT, c, d, 'secondary', ao=-0.24, cap_start=False, cap_end=False)
    for z, face in ((z0 + 0.02, 1), (z1 - 0.02, -1)):
        for x in (-0.8, 0.0, 0.8):
            _box(p, x - 0.12, x + 0.12, 0.04, PIT - 0.02, z - 0.02 * face, z + 0.02 * face, 'eye', ao=0.02)
    for x in (-0.4, 0.4):
        _box(p, x - 0.05, x + 0.05, 0.62, 0.72, z0 + 0.04, z1 - 0.04, 'eye', ao=0.08)
    # Services cross the pit through the end walls.
    p.prism((-PIT_X, 0.28, -1.55), (PIT_X, 0.28, -1.55), 0.14, 0.14, 8, 'hair', up=Y)
    p.prism((0.28, 0.28, -1.55), (0.42, 0.28, -1.55), 0.17, 0.17, 8, 'metal', up=Y)
    p.prism((-PIT_X, 0.46, -1.05), (PIT_X, 0.46, -1.05), 0.07, 0.07, 6, 'accent', up=Y)
    p.prism((-0.7, 0.2, z0), (-0.7, 0.2, z1), 0.05, 0.05, 5, 'skin', up=Y)
    _box(p, -0.3, 0.1, 0.04, 0.2, -1.95, -1.75, 'secondary', ao=-0.1)
    # A ladder leans on the +X wall.
    for z in (-0.95, -0.65):
        _rod(p, (0.86, 0.04, z), (1.18, PIT + 0.45, z), 0.025, 4, 'metal')
    for i in range(5):
        t = (i + 0.5) / 5
        _rod(p, (0.86 + 0.32 * t, 0.04 + (PIT + 0.41) * t, -0.95), (0.86 + 0.32 * t, 0.04 + (PIT + 0.41) * t, -0.65),
             0.015, 4, 'metal', cap_start=False, cap_end=False)
    # Barriers on the road ring the hole.
    bx, bz0, bz1 = PIT_X + 0.25, z0 - 0.25, z1 + 0.25
    for a, b, c, d in ((-bx, bx, bz1, bz1), (-bx, bx, bz0, bz0), (-bx, -bx, bz0, bz1), (bx, bx, bz0, bz1)):
        for y, region in ((road + 0.95, 'accent'), (road + 0.55, 'skin')):
            _box(p, a - 0.02, b + 0.02, y - 0.05, y + 0.05, c - 0.02, d + 0.02, region, cap_start=False, cap_end=False)
    for x, z in ((-bx, bz0), (bx, bz0), (-bx, bz1), (bx, bz1), (0, bz1)):
        _post(p, x, z, road, road + 1.04, 0.025, 0.025, 4, 'metal', cap_start=False)
        _box(p, x - 0.12, x + 0.12, road, road + 0.06, z - 0.12, z + 0.12, 'accent')
    p.lathe([(0.07, road + 1.04), (0.07, road + 1.12)], 6, 'hair', center=(0, 0, bz1), cap_end=True, ao=0.24)


# ---- Curb inlet, cellar doors, kiosk, meters and news boxes ----------------------------------

def prop_sim_env_curb_inlet(p):
    # A storm drain: a cast frame with a dark throat in the curb face, a lid on the curb top and a
    # grate in the gutter.
    _box(p, -0.65, 0.65, 0, 0.088, -0.03, 0.012, 'metal', ao=-0.04, cap_start=False)
    _box(p, -0.56, 0.56, 0.012, 0.07, 0.012, 0.016, 'secondary', ao=-0.45, cap_start=False)
    for x in (-0.19, 0.19):
        _box(p, x - 0.025, x + 0.025, 0.012, 0.07, 0.012, 0.022, 'metal', cap_start=False)
    _box(p, -0.62, 0.62, 0.088, 0.1, -0.58, -0.03, 'metal', ao=0.02, cap_start=False)
    for x in (-0.36, 0.0, 0.36):
        p.plate(V(x, 0.1, -0.3), Y, Z, 0.26, 0.44, 0.006, 'metal', shrink=0.86, ao=-0.08)
    _box(p, -0.5, 0.5, 0, 0.01, 0.02, 0.48, 'metal', ao=-0.04, cap_start=False)
    _box(p, -0.44, 0.44, 0.0, 0.011, 0.07, 0.43, 'secondary', ao=-0.45, cap_start=False)
    for i in range(6):
        x = -0.36 + 0.144 * i
        _box(p, x - 0.02, x + 0.02, 0.0, 0.016, 0.07, 0.43, 'metal', cap_start=False)


def prop_sim_env_cellar_doors(p):
    # Steel cellar doors flush with the sidewalk: a frame, two tread-plate leaves, hinges and a hasp.
    _box(p, -0.75, 0.75, 0, 0.03, -0.65, 0.65, 'secondary', ao=-0.1, cap_start=False)
    for side in (-1, 1):
        x0, x1 = sorted((side * 0.015, side * 0.69))
        _box(p, x0, x1, 0.03, 0.045, -0.59, 0.59, 'metal', cap_start=False)
        for i in range(2):
            for j in range(3):
                x = side * (0.2 + 0.26 * i)
                z = -0.36 + 0.36 * j
                p.box((x, 0.047, z), (0.08, 0.006, 0.026), 'metal', right=V(1, 0, side), cap_start=False, ao=0.12)
        for z in (-0.42, 0.42):
            p.prism((side * 0.66, 0.05, z - 0.08), (side * 0.66, 0.05, z + 0.08), 0.022, 0.022, 6, 'secondary', up=Y)
    _box(p, -0.05, 0.05, 0.045, 0.07, -0.04, 0.04, 'secondary')
    p.lathe([(0.03, 0.07), (0.03, 0.1)], 5, 'accent', cap_end=True, ao=0.06)


def prop_sim_env_atm_kiosk(p):
    # A free-standing cash machine. A lit bank sign crowns it and the screen sits in a hooded recess.
    _box(p, -0.5, 0.5, 0, 0.1, -0.4, 0.4, 'secondary', cap_start=False)
    _box(p, -0.46, 0.46, 0.1, 1.9, -0.36, 0.36, 'accent', ao=0.02)
    for side in (-1, 1):
        _box(p, side * 0.46, side * 0.5, 0.2, 1.8, -0.3, 0.3, 'skin')
    _box(p, -0.48, 0.48, 1.9, 2.34, -0.38, 0.38, 'skin', ao=0.04)
    for z, face in ((0.381, Z), (-0.381, -Z)):
        p.plate(V(0, 2.12, z), face, Y, 0.86, 0.36, 0.01, 'eye', shrink=0.96, ao=0.2)
        p.plate(V(-0.24, 2.12, z * 1.03), face, Y, 0.22, 0.22, 0.012, 'primary', corner=0.06, shrink=0.9)
        for i, w in enumerate((0.3, 0.22)):
            p.plate(V(0.12, 2.18 - 0.11 * i, z * 1.03), face, Y, w, 0.06, 0.008, 'secondary', shrink=1)
    # The hooded fascia: screen, keypad, card slot, cash slot and a shelf.
    _box(p, -0.4, 0.4, 0.9, 1.72, 0.36, 0.42, 'secondary', ao=-0.04)
    _box(p, -0.42, 0.42, 1.72, 1.78, 0.32, 0.56, 'skin', ao=0.04)
    for side in (-1, 1):
        _box(p, side * 0.4, side * 0.43, 1.12, 1.78, 0.36, 0.54, 'skin')
    p.plate(V(-0.06, 1.48, 0.42), Z, Y, 0.46, 0.34, 0.01, 'eye', shrink=0.96, ao=0.1)
    p.box((0.0, 1.17, 0.5), (0.7, 0.05, 0.24), 'metal')
    p.plate(V(-0.1, 1.2, 0.56), V(0, 1, 0.3), V(0, -0.3, 1), 0.22, 0.16, 0.012, 'metal', shrink=0.9, ao=0.06)
    _box(p, 0.22, 0.32, 1.44, 1.47, 0.42, 0.44, 'secondary')
    _box(p, -0.22, 0.22, 1.0, 1.04, 0.42, 0.44, 'secondary', ao=-0.2)


def _meter_head(p, x, region):
    _box(p, x - 0.13, x + 0.13, 1.18, 1.52, -0.1, 0.1, region, ao=0.02)
    p.lathe([(0.12, 1.52), (0.1, 1.62), (0.04, 1.66)], 6, region, center=(x, 0, 0), scale_z=0.8, cap_end=True)
    for face in (1, -1):
        p.plate(V(x, 1.43, face * 0.1), Z * face, Y, 0.18, 0.14, 0.012, 'eye', shrink=0.86, ao=0.12)
        p.plate(V(x, 1.27, face * 0.1), Z * face, Y, 0.16, 0.06, 0.008, 'skin', shrink=0.9, ao=0.08)
    _box(p, x - 0.01, x + 0.01, 1.32, 1.36, 0.1, 0.11, 'secondary', ao=-0.2)


def prop_sim_env_meter_pair(p):
    # A twin parking meter: two heads on a yoke over one post, readable from the curb and the walk.
    # It is drawn at 62 % width and 80 % height, so it stands 1.33 m high: chest height on the 1.80 m adult.
    with p.placed(Matrix.Diagonal((0.62, 0.8, 0.62, 1.0))):
        _meter_pair(p)


def _meter_pair(p):
    p.lathe([(0.16, 0), (0.14, 0.08), (0.05, 0.12)], 6, 'metal', cap_start=False, cap_end=True)
    _post(p, 0, 0, 0.08, 1.06, 0.045, 0.04, 6, 'metal', cap_start=False)
    _box(p, -0.22, 0.22, 1.06, 1.18, -0.06, 0.06, 'metal', ao=-0.04)
    _meter_head(p, -0.15, 'accent')
    _meter_head(p, 0.15, 'accent')
    p.plate(V(0, 0.82, 0.042), Z, Y, 0.08, 0.2, 0.01, 'skin', shrink=0.9, ao=0.1)


def _news_box(p, x, region):
    for dx in (-0.2, 0.2):
        for dz in (-0.16, 0.16):
            _box(p, x + dx - 0.02, x + dx + 0.02, 0, 0.32, dz - 0.02, dz + 0.02, 'metal', cap_start=False)
    _box(p, x - 0.25, x + 0.25, 0.32, 1.02, -0.22, 0.22, region, ao=0.02)
    p.box((x, 1.06, 0), (0.5, 0.08, 0.44), region, taper=(0.9, 0.8))
    _box(p, x - 0.2, x + 0.2, 0.56, 0.96, 0.22, 0.228, 'eye', ao=0.16)
    _box(p, x - 0.16, x + 0.16, 0.6, 0.9, 0.228, 0.236, 'skin', ao=0.1)
    _box(p, x - 0.22, x + 0.22, 0.52, 0.56, 0.22, 0.25, 'metal')
    _box(p, x + 0.12, x + 0.22, 0.38, 0.5, 0.22, 0.26, 'metal', ao=0.04)
    _box(p, x - 0.22, x + 0.0, 0.4, 0.46, 0.22, 0.24, 'skin', ao=0.1)


def prop_sim_env_news_boxes(p):
    # Three coin-operated news boxes on legs, each with a paper behind its window.
    for i, region in enumerate(('primary', 'accent', 'hair')):
        _news_box(p, -0.56 + 0.56 * i, region)
    _box(p, -0.86, 0.86, 0.3, 0.34, -0.2, -0.16, 'metal')


# ---- Civic: hospital wing, park fence, laundry and the icon bracket --------------------------

def prop_sim_env_hospital_wing(p):
    # A 4 m ward bay: a plinth, a window band per storey, the blue band of the entrance and a parapet.
    H, top = 2.8, 6.1
    _box(p, -2, 2, 0, top, -8, -0.3, 'skin', ao=0.02)
    _box(p, -2, 2, 0, 0.42, -0.3, 0.03, 'secondary', ao=-0.06, cap_start=False)
    for y0, y1 in ((0.42, 0.9), (2.3, 3.5), (5.2, top)):
        _box(p, -2, 2, y0, y1, -0.3, 0.0, 'skin', cap_start=False)
    for x0, x1 in ((-2, -1.85), (-0.08, 0.08), (1.85, 2)):
        _box(p, x0, x1, 0.42, top, -0.3, 0.02, 'skin', cap_start=False)
    for (x0, x1) in ((-1.85, -0.08), (0.08, 1.85)):
        for y0, y1 in ((0.92, 2.3), (3.5, 5.2)):
            _box(p, x0, x1, y0, y1, -0.16, -0.1, 'eye', ao=0.1)
            for u in (1 / 3, 2 / 3):
                xm = x0 + (x1 - x0) * u
                _box(p, xm - 0.03, xm + 0.03, y0, y1, -0.12, -0.06, 'metal')
            _box(p, x0 - 0.02, x1 + 0.02, y0 - 0.06, y0, -0.3, 0.07, 'metal')
            _box(p, x0, x1, y1 - 0.16, y1 - 0.1, -0.12, -0.04, 'metal')
    _box(p, -2.01, 2.01, 2.42, 2.62, 0.0, 0.05, 'accent', ao=0.06)
    _box(p, -2.01, 2.01, 5.4, 5.56, 0.0, 0.05, 'primary', ao=0.06)
    _box(p, -2, 2, top, top + 0.5, -0.32, 0.02, 'skin', ao=0.04)
    _box(p, -2.02, 2.02, top + 0.5, top + 0.58, -0.36, 0.06, 'metal')
    _box(p, -2, 2, top, top + 0.5, -7.98, -7.7, 'skin')
    _box(p, -2, 2, top, top + 0.02, -7.7, -0.32, 'secondary', ao=-0.06, cap_start=False)
    # Roof plant: an air handler and a vent.
    _box(p, -1.4, 0.4, top + 0.02, top + 0.92, -5.2, -3.6, 'metal', ao=0.02)
    for x in (-1.0, -0.2):
        p.lathe([(0.26, top + 0.92), (0.26, top + 0.98)], 8, 'secondary', center=(x, 0, -4.4), cap_end=True,
                ao=-0.2)
    _post(p, 1.2, -2.2, top + 0.02, top + 0.7, 0.12, 0.12, 6, 'metal')
    p.lathe([(0.2, top + 0.7), (0.06, top + 0.86)], 6, 'metal', center=(1.2, 0, -2.2), cap_start=True, cap_end=True)


def _iron_bay(p, x0, x1):
    """An iron railing on a brick wall between x0 and x1. The wall top is at 0.6 m."""
    _box(p, x0, x1, 0, 0.52, -0.14, 0.14, 'primary', cap_start=False)
    _box(p, x0, x1, 0.52, 0.6, -0.17, 0.17, 'skin', ao=0.04)
    for y in (0.66, 1.42):
        _box(p, x0, x1, y - 0.02, y + 0.02, -0.02, 0.02, 'secondary')
    n = int(round((x1 - x0) / 0.14))
    for i in range(n):
        x = x0 + (i + 0.5) * (x1 - x0) / n
        _box(p, x - 0.012, x + 0.012, 0.6, 1.5, -0.012, 0.012, 'secondary', cap_start=False, cap_end=False)
        p.box((x, 1.53, 0), (0.05, 0.08, 0.05), 'secondary', taper=0.1, cap_start=False)


def _brick_pier(p, x):
    _box(p, x - 0.2, x + 0.2, 0, 1.6, -0.2, 0.2, 'primary', cap_start=False)
    for y in (0.5, 1.1):
        _box(p, x - 0.21, x + 0.21, y - 0.03, y, -0.21, 0.21, 'primary', ao=-0.1)
    _box(p, x - 0.25, x + 0.25, 1.6, 1.7, -0.25, 0.25, 'skin', ao=0.04)
    p.box((x, 1.78, 0), (0.24, 0.16, 0.24), 'skin', taper=0.4, ao=0.08)


def prop_sim_env_park_fence(p):
    # A 2 m park boundary: a low brick wall with an iron railing and a brick pier at X = -1.
    _brick_pier(p, -0.8)
    _iron_bay(p, -0.6, 1.0)


def prop_sim_env_park_fence_end(p):
    # The pier that closes a run of park fence bays. Its centre is 0.2 m inside the last bay end.
    _brick_pier(p, 0)


def prop_sim_env_laundry_line_wide(p):
    # A second courtyard line: two lines between wall brackets carry bed sheets, jeans, a dress and towels.
    for z in (-0.16, 0.16):
        _wire(p, (-1.95, LINE, z), (1.95, LINE, z), 0.08, r=0.01, region='skin')
    for side in (-1, 1):
        x = side * 1.98
        _box(p, x - 0.02, x + 0.02, LINE - 0.15, LINE + 0.15, -0.26, 0.26, 'secondary')
        _box(p, x - side * 0.08, x, LINE - 0.02, LINE + 0.02, -0.22, 0.22, 'metal')
    sag = lambda x: 0.08 * (1 - (x / 1.95) ** 2)
    z = 0.16
    for x0, x1, region, drop in ((-1.7, -0.6, 'primary', 0.95), (0.55, 1.65, 'skin', 1.05)):
        top0, top1 = LINE - sag(x0) - 0.01, LINE - sag(x1) - 0.01
        _garment(p, [(x0, top0 - drop), (x1, top1 - drop + 0.04), (x1, top1), (x0, top0)], z, region, ao=0.02)
        p.plate(V((x0 + x1) / 2, (top0 + top1) / 2 - drop + 0.16, z), Z, Y, x1 - x0 - 0.1, 0.08, 0.02, 'accent',
                shrink=0.95, back=True)
    # A dress: a bodice and a flared skirt.
    x = -0.05
    top = LINE - sag(x) - 0.01
    _garment(p, [(x - 0.16, top - 0.4), (x + 0.16, top - 0.4), (x + 0.18, top), (x - 0.18, top)], z, 'hair')
    _garment(p, [(x - 0.34, top - 1.0), (x + 0.34, top - 1.0), (x + 0.16, top - 0.4), (x - 0.16, top - 0.4)], z,
             'hair', ao=-0.04)
    z = -0.16
    x = -1.2
    top = LINE - sag(x) - 0.01
    for side in (-1, 1):
        _garment(p, [(x + side * 0.02, top - 0.16), (x + side * 0.2, top - 0.16), (x + side * 0.19, top - 0.95),
                     (x + side * 0.05, top - 0.95)], z, 'accent', ao=-0.04)
    _garment(p, [(x - 0.2, top - 0.16), (x + 0.2, top - 0.16), (x + 0.2, top), (x - 0.2, top)], z, 'accent')
    _shirt(p, -0.45, z, 'primary', size=0.9)
    for x, region, w, h in ((0.35, 'skin', 0.5, 0.7), (0.95, 'hair', 0.44, 0.6), (1.5, 'primary', 0.36, 0.52)):
        top = LINE - sag(x) - 0.01
        _garment(p, [(x - w / 2, top - h), (x + w / 2, top - h), (x + w / 2, top), (x - w / 2, top)], z, region)


def prop_sim_env_icon_bracket(p):
    # A wall arm with a slatted shelf that carries a shop icon at storey height.
    _box(p, -0.16, 0.16, 0.0, 0.6, 0.0, 0.04, 'metal')
    _box(p, -0.22, 0.22, 0.34, 0.42, 0.04, 1.0, 'secondary', ao=-0.04)
    for x in (-0.14, 0.14):
        _rod(p, (x, 0.04, 0.03), (x, 0.36, 0.9), 0.022, 4, 'metal')
        _rod(p, (x, 0.58, 0.03), (x, 0.42, 0.7), 0.016, 4, 'metal')
    _box(p, -0.24, 0.24, 0.32, 0.34, 0.06, 1.02, 'metal', ao=0.08)


# ---- Room linings and office dressing --------------------------------------------------------

def _plaster(p, x0, x1, y0, y1):
    if x1 - x0 > 0.005 and y1 - y0 > 0.005:
        _box(p, x0, x1, y0, y1, -0.04, 0.0, 'skin', cap_start=False)


def _lined_bay(p, x0, x1, ox0, ox1, oy0, oy1, reveal):
    """Plaster from x0 to x1 around one window opening, with a skirting, a dado rail and a cornice."""
    height = 2.8
    _plaster(p, x0, ox0, 0, height)
    _plaster(p, ox1, x1, 0, height)
    _plaster(p, ox0, ox1, 0, oy0)
    _plaster(p, ox0, ox1, oy1, height)
    for a, b in ((ox0 - 0.05, ox0), (ox1, ox1 + 0.05)):
        _box(p, a, b, oy0, oy1, -reveal, 0.03, 'skin', ao=-0.06)
    _box(p, ox0 - 0.05, ox1 + 0.05, oy1, oy1 + 0.05, -reveal, 0.03, 'skin', ao=-0.06)
    _box(p, ox0, ox1, oy0 - 0.02, oy0, -reveal, 0.0, 'skin', ao=-0.04)
    _box(p, ox0 - 0.08, ox1 + 0.08, oy0 - 0.05, oy0, 0.0, 0.1, 'primary', ao=0.06)
    _box(p, x0, x1, 0.0, 0.12, 0.0, 0.025, 'secondary', cap_start=False)
    for a, b in ((x0, ox0 - 0.08), (ox1 + 0.08, x1)):
        if b - a > 0.02:
            _box(p, a, b, 0.9, 0.95, 0.0, 0.03, 'metal')
    _box(p, x0, x1, height - 0.12, height, 0.0, 0.06, 'skin', ao=0.06)


def prop_sim_env_rear_lining(p):
    # Lines the room face of a brick service storey: plaster, a window reveal, a sill, a radiator and a print.
    _lined_bay(p, -1.0, 1.0, -0.55, -0.05, 1.042, 2.042, 0.08)
    _box(p, -0.72, 0.12, 0.2, 0.62, 0.01, 0.09, 'metal', ao=0.02)
    for i in range(4):
        x = -0.62 + 0.21 * i
        p.plate(V(x, 0.41, 0.09), Z, Y, 0.16, 0.36, 0.006, 'metal', shrink=0.9, ao=-0.06)
    p.plate(V(0.52, 1.6, 0.0), Z, Y, 0.56, 0.7, 0.03, 'secondary', shrink=1.0)
    p.plate(V(0.52, 1.6, 0.03), Z, Y, 0.44, 0.58, 0.01, 'hair', shrink=0.9, ao=0.08)


def prop_sim_env_brick_corner_lining(p):
    # Lines both room faces of a brick corner storey. Each arm has a window reveal and a radiator.
    # The brick faces are at X = -0.8 and Z = -0.8. The plaster stands 0.04 m proud of them, so arm X
    # lies along X at Z = -0.76 and arm Z lies along Z at X = -0.76. The windows of the corner storey
    # are at X = -0.22..0.42 and Z = -0.42..0.22.
    arms = ((Matrix.Translation((0.1, 0, -0.76)), (-0.32, 0.32)),
            (Matrix.Translation((-0.76, 0, 0.1)) @ Matrix.Rotation(pi / 2, 4, 'Y'), (-0.12, 0.52)))
    for matrix, (ox0, ox1) in arms:
        with p.placed(matrix):
            _lined_bay(p, -0.9, 0.9, ox0, ox1, 0.792, 2.192, 0.08)
            _box(p, ox0 + 0.02, ox1 - 0.02, 0.2, 0.6, 0.01, 0.09, 'metal', ao=0.02)


def prop_sim_env_office_chair(p):
    # A swivel task chair on a five-star base, turned to the desk at -Z.
    for i in range(5):
        a = 2 * pi * i / 5 + pi / 10
        _rod(p, (0, 0.1, 0), (0.3 * cos(a), 0.06, 0.3 * sin(a)), 0.022, 4, 'secondary')
        p.lathe([(0.03, 0.0), (0.03, 0.05)], 5, 'secondary', center=(0.3 * cos(a), 0, 0.3 * sin(a)), cap_start=True,
                cap_end=True)
    _post(p, 0, 0, 0.1, 0.42, 0.03, 0.025, 6, 'metal', cap_start=False)
    p.box((0, 0.46, 0), (0.48, 0.08, 0.46), 'primary', bevel=0.02)
    _box(p, -0.03, 0.03, 0.42, 0.7, 0.2, 0.24, 'metal')
    p.box((0, 0.86, 0.25), (0.44, 0.44, 0.07), 'primary', bevel=0.02, up=V(0, 1, 0.12))
    for side in (-1, 1):
        _box(p, side * 0.25, side * 0.28, 0.42, 0.66, -0.05, -0.01, 'metal')
        _box(p, side * 0.22, side * 0.3, 0.66, 0.69, -0.16, 0.12, 'secondary')


def prop_sim_env_office_cooler(p):
    # A water cooler and a potted fig. The cooler faces +Z.
    _box(p, -0.18, 0.18, 0, 0.98, -0.16, 0.16, 'skin', ao=0.02)
    _box(p, -0.12, 0.12, 0.58, 0.72, 0.16, 0.18, 'secondary', ao=-0.2)
    for x, region in ((-0.05, 'accent'), (0.05, 'primary')):
        _box(p, x - 0.025, x + 0.025, 0.7, 0.74, 0.16, 0.2, region)
    p.lathe([(0.14, 0.98), (0.16, 1.02), (0.16, 1.3), (0.12, 1.38), (0.05, 1.42)], 8, 'eye', cap_end=True, ao=0.12)
    p.lathe([(0.17, 0), (0.2, 0.42)], 6, 'secondary', center=(0.48, 0, 0), cap_start=True, cap_end=True)
    _post(p, 0.48, 0, 0.42, 1.0, 0.025, 0.02, 4, 'primary', cap_start=False)
    for dx, y, dz, r in ((0.0, 1.22, 0.0, 0.26), (0.12, 1.02, 0.1, 0.2), (-0.1, 1.06, -0.08, 0.2),
                         (0.02, 1.44, -0.04, 0.17)):
        p.lathe([(0.0, y - r * 0.6), (r, y), (0.0, y + r * 0.7)], 6, 'hair', center=(0.48 + dx, 0, dz), ao=0.02)


def prop_sim_env_poster_cases(p):
    # Two lit poster cases for a blank side wall. The wall is at Z = 0. Lamp hoods light each poster.
    for x, art in ((-0.55, ('primary', 'skin', 'hair')), (0.55, ('hair', 'accent', 'skin'))):
        _box(p, x - 0.42, x + 0.42, 0.0, 1.3, 0.0, 0.06, 'metal', ao=-0.04)
        p.plate(V(x, 0.65, 0.06), Z, Y, 0.74, 1.18, 0.01, art[0], shrink=1.0, ao=0.12)
        p.plate(V(x, 0.82, 0.07), Z, Y, 0.46, 0.46, 0.008, art[1], corner=0.12, shrink=0.96, ao=0.1)
        p.plate(V(x, 0.3, 0.07), Z, Y, 0.56, 0.12, 0.008, art[2], shrink=1.0, ao=0.08)
        p.plate(V(x, 0.14, 0.07), Z, Y, 0.4, 0.05, 0.006, 'skin', shrink=1.0, ao=0.1)
        _rod(p, (x, 1.36, 0.02), (x, 1.44, 0.22), 0.015, 4, 'metal')
        p.box((x, 1.42, 0.26), (0.36, 0.06, 0.1), 'secondary', taper=(1.0, 0.6))
        _box(p, x - 0.16, x + 0.16, 1.385, 1.39, 0.22, 0.3, 'eye', ao=0.3, cap_end=False)


# ---- Brick storey variants with street dressing --------------------------------------------

def _awning(p, c, stripes=('accent', 'skin')):
    """A striped canvas awning over the window at X = c of a brick storey. The wall face is at Z = 0.1."""
    top, low, out = 2.52, 2.16, 0.74
    run = V(0, low - top, out - 0.1)
    length = run.length
    run = run.normalized()
    normal = V(0, out - 0.1, top - low).normalized()
    for i in range(4):
        x = c - 0.3 + 0.2 * i
        p.plate(V(x, (top + low) / 2, (0.1 + out) / 2), normal, run, 0.2, length, 0.02, stripes[i % 2],
                shrink=1.0, back=True, ao=0.04)
    _box(p, c - 0.4, c + 0.4, low - 0.12, low, out - 0.01, out + 0.01, stripes[0], ao=-0.02)
    for side in (-1, 1):
        x = c + side * 0.4
        for face in (1, -1):
            p.face([p.vert(V(x, top, 0.1)), p.vert(V(x, low, out)), p.vert(V(x, low - 0.12, out)),
                    p.vert(V(x, low - 0.12, 0.1))], stripes[0], toward=V(face, 0, 0), ao=-0.06)


def _window_ac(p, c):
    """A window air conditioner in the lower sash at X = c, on two brackets."""
    p.box((c, 1.2, 0.28), (0.5, 0.34, 0.4), 'skin', ao=0.02)
    p.plate(V(c, 1.2, 0.48), Z, Y, 0.42, 0.26, 0.008, 'metal', shrink=0.92, ao=-0.06)
    for x in (c - 0.18, c + 0.18):
        _rod(p, (x, 0.98, 0.1), (x, 1.03, 0.42), 0.015, 4, 'metal')


def prop_sim_env_brick_upper_awning(p):
    # A brick apartment storey with a striped awning over each window and a window box.
    _brick_upper(p, -1, 1)
    for c in (-0.5, 0.5):
        _awning(p, c)
    p.box((0.5, 1.02, 0.2), (0.62, 0.14, 0.18), 'secondary')
    for x in (0.32, 0.5, 0.68):
        p.box((x, 1.17, 0.2), (0.16, 0.16, 0.14), 'hair', corner=0.04)


def prop_sim_env_brick_upper_ac(p):
    # A brick apartment storey with a window air conditioner and an awning over the other window.
    _brick_upper(p, -1, 1)
    _window_ac(p, -0.5)
    _awning(p, 0.5)


ENVIRONMENT_PROPS = [
    (prop_sim_env_hatchback_cherry, 'Cherry Hatchback'),
    (prop_sim_env_hatchback_mustard, 'Mustard Hatchback with Roof Box'),
    (prop_sim_env_hatchback_sky, 'Sky Blue Striped Hatchback'),
    (prop_sim_env_hatchback_pearl, 'Pearl Hatchback'),
    (prop_sim_env_panel_van, 'High Roof Panel Van'),
    (prop_sim_env_pickup, 'Crew Cab Pickup'),
    (prop_sim_env_roadworks_pit, 'Roadworks Excavation'),
    (prop_sim_env_curb_inlet, 'Storm Drain Curb Inlet'),
    (prop_sim_env_cellar_doors, 'Sidewalk Cellar Doors'),
    (prop_sim_env_atm_kiosk, 'Cash Machine Kiosk'),
    (prop_sim_env_meter_pair, 'Twin Parking Meter'),
    (prop_sim_env_news_boxes, 'Newspaper Box Row'),
    (prop_sim_env_hospital_wing, 'Hospital Ward Wing Bay'),
    (prop_sim_env_park_fence, 'Park Railing on Brick Wall'),
    (prop_sim_env_park_fence_end, 'Park Railing End Pier'),
    (prop_sim_env_laundry_line_wide, 'Courtyard Laundry Line with Sheets'),
    (prop_sim_env_icon_bracket, 'Shop Icon Wall Bracket'),
    (prop_sim_env_rear_lining, 'Service Window Lining'),
    (prop_sim_env_brick_corner_lining, 'Brick Corner Lining'),
    (prop_sim_env_office_chair, 'Office Task Chair'),
    (prop_sim_env_office_cooler, 'Water Cooler and Fig'),
    (prop_sim_env_poster_cases, 'Lit Poster Cases'),
    (prop_sim_env_brick_upper_awning, 'Brick Storey with Awnings'),
    (prop_sim_env_brick_upper_ac, 'Brick Storey with Window AC'),
]
