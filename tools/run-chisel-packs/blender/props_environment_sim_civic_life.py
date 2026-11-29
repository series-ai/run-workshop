"""Sim civic life: overhead wires, laundry, the emergency entrance, shop icons and room linings.

Units are metres. Front is +Z. The build moves each prop so that its bounding box is centred
on X and Z with its lowest point at Y = 0, so place a prop from its bounding box.

Overhead wires. A pole span is 8 m long along X. Its pole stands at X = -4 from the placement
point and its four wires end at X = +4, where the next pole stands. Put an end pole (a pole
without a span) at the last point. The crossarm is 7.4 m above the pole base. Both props are
symmetric about Z = 0, so the wires stay on the pole line when a span is turned by 180 degrees.

Laundry line. The wall brackets are 4 m apart at X = +/-2. The two lines are 1.35 m above the
lowest hem, so put the prop at Y = (line height - 1.35).

Emergency entrance. A 6 m ground storey of the tower family. Its wall face is at Z = 0 and the
canopy reaches Z = +2.4, so the bounding box centre is 1.05 m in front of the wall line. Put it on
the 0.158 m floor datum. Upper storeys of the office family stack above it at Y = 2.958 * n.

Shop icons stand on a 0.36 m square base plate. Put them on a canopy, a parapet or a roof.

Room linings stand on the floor inside a wall bay and leave the window open.
- The sash lining fits a sash bay. Use the rotation of the bay. Its bounding box centre is
  0.165 m from the wall centreline toward the room (+Z).
- The corner lining fits the room side of a quoin corner. Use the rotation of the corner. Its
  bounding box centre is at (+0.1, +0.1) from the corner position in the corner's own axes.
- The blank-arm corner linings have plain plaster on one arm for a kitchen or cupboard. They place
  like the corner lining.
- The office blinds fit a 2 m curtain bay or one arm of a glass return. The room is at +Z and
  the bounding box centre is 0.196 m in front of the glass centreline.
"""

from math import cos, pi, sin

from mathutils import Matrix, Vector
from polykit import V, X, Y, Z


def _box(p, x0, x1, y0, y1, z0, z1, region, **options):
    x0, x1 = sorted((x0, x1))
    y0, y1 = sorted((y0, y1))
    z0, z1 = sorted((z0, z1))
    p.box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), region, **options)


def _post(p, x, z, y0, y1, r0, r1, n, region, **options):
    p.prism((x, y0, z), (x, y1, z), r0, r1, n, region, up=Z, **options)


def _rod(p, a, b, r, n, region, **options):
    """A prism between two points along any direction."""
    a, b = Vector(a), Vector(b)
    axis = (b - a).normalized()
    up = Y if abs(axis.dot(Y)) < 0.9 else Z
    p.prism(a, b, r, r, n, region, up=up, **options)


def _sag(a, b, drop, steps=4):
    """Points of a hanging wire from `a` to `b` that sags by `drop` at the middle."""
    a, b = Vector(a), Vector(b)
    return [a.lerp(b, i / steps) - Y * (drop * 4 * (i / steps) * (1 - i / steps)) for i in range(steps + 1)]


def _wire(p, a, b, drop, r=0.016, region='secondary'):
    p.tube(_sag(a, b, drop), [r] * 5, 3, region)


def _disc(p, x, y, z, r, depth, region, n=6, axis=Z, **options):
    """A short cylinder whose faces look along `axis`."""
    c = Vector((x, y, z))
    p.prism(c - axis * (depth / 2), c + axis * (depth / 2), r, r, n, region, up=Y if axis != Y else Z, **options)


# ---- Overhead power lines -----------------------------------------------------------------

CROSSARM = 7.4
WIRE_Z = (-0.78, -0.28, 0.28, 0.78)


def _pole(p, x):
    # A tapered timber pole with a crossarm, four insulators, a pole transformer and a cable box.
    _post(p, x, 0, 0, 8.0, 0.14, 0.095, 6, 'primary', cap_start=False)
    _box(p, x - 0.07, x + 0.07, CROSSARM - 0.06, CROSSARM + 0.08, -0.9, 0.9, 'primary', ao=-0.04)
    for z in (-0.5, 0.5):
        _rod(p, (x, CROSSARM - 0.03, z * 0.7), (x, CROSSARM - 0.7, 0), 0.02, 4, 'metal', cap_start=False,
             cap_end=False)
    for z in WIRE_Z:
        _post(p, x, z, CROSSARM + 0.08, CROSSARM + 0.24, 0.045, 0.03, 5, 'skin', cap_start=False, ao=0.1)
    # The transformer hangs on the -Z face below the crossarm.
    p.lathe([(0.24, 6.15), (0.25, 6.8), (0.2, 6.9)], 7, 'metal', center=(x, 0, -0.42), cap_start=True,
            cap_end=True, ao=-0.02)
    _box(p, x - 0.05, x + 0.05, 6.3, 6.6, -0.2, -0.14, 'secondary')
    for z in (-0.52, -0.32):
        _post(p, x, z, 6.9, 7.08, 0.03, 0.02, 4, 'skin', cap_start=False)
    # A street cable box and a numbered tag at eye height.
    _box(p, x - 0.12, x + 0.12, 5.4, 5.72, 0.12, 0.26, 'secondary', ao=-0.06)
    p.plate(V(x, 1.9, 0.135), Z, Y, 0.12, 0.2, 0.01, 'skin', shrink=0.9, ao=0.12)
    p.plate(V(x, 1.9, -0.135), -Z, Y, 0.12, 0.2, 0.01, 'skin', shrink=0.9, ao=0.12)


def prop_sim_env_power_pole(p):
    # One 8 m span: the pole at X = -4 and the wires that run to the next pole at X = +4.
    _pole(p, -4)
    top = CROSSARM + 0.22
    for z in WIRE_Z:
        _wire(p, (-4, top, z), (4, top, z), 0.42 if abs(z) > 0.5 else 0.36)
    # The street cable droops lower between the cable boxes.
    _wire(p, (-4, 5.6, 0.2), (4, 5.6, 0.2), 0.3, r=0.022)
    # Clamps at the far end sit in the next pole and keep the span symmetric about the pole line.
    for z in WIRE_Z:
        _box(p, 3.9, 4.25, top - 0.03, top + 0.03, z - 0.03, z + 0.03, 'metal')


def prop_sim_env_power_pole_end(p):
    # The last pole of a line. The span arrives from -X. A timber push brace on the span side
    # stays in the pole row on the sidewalk, so nothing reaches across the curb into the lane.
    _pole(p, 0)
    _rod(p, (-0.06, 5.0, 0), (-1.3, 0.06, 0), 0.075, 5, 'primary', cap_start=False, cap_end=False)
    _box(p, -1.48, -1.1, 0, 0.06, -0.16, 0.16, 'metal', ao=-0.04)
    _box(p, -0.16, 0.04, 4.86, 5.1, -0.1, 0.1, 'metal')


# ---- Courtyard laundry ---------------------------------------------------------------------

LINE = 1.35


def _garment(p, outline, z, region, ao=0.0):
    """A gently billowing draped cloth panel hung from the line with clothespins.
    `outline` is 4 corners [(x0, y0), (x1, y0), (x1, y1), (x0, y1)] in the XY plane."""
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = outline
    # Subdivide into a 3x3 draped sheet with soft wind billow along Z so it reads as cloth, not cardboard.
    cols = (0.0, 0.5, 1.0)
    rows = (0.0, 0.5, 1.0)
    grid = []
    for rv in rows:
        row_pts = []
        for cu in cols:
            xb = x0 + (x1 - x0) * cu
            yb = y0 + (y1 - y0) * cu
            xt = x3 + (x2 - x3) * cu
            yt = y3 + (y2 - y3) * cu
            x = xb + (xt - xb) * rv
            y = yb + (yt - yb) * rv
            # Wind billow peaks near lower middle, pinched straight along the top line (rv=1).
            billow = (1.0 - rv) * (0.055 * sin(cu * pi) + 0.025 * (1.0 - rv))
            row_pts.append(V(x, y, z + billow))
        grid.append(row_pts)
    thick = V(0, 0, 0.016)
    for r in range(2):
        for c in range(2):
            a, b, d, e = grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]
            p.face([p.vert(v) for v in (a, b, d, e)], region, toward=Z, ao=ao + 0.03 * (r - 0.5))
            p.face([p.vert(v - thick) for v in (e, d, b, a)], region, toward=-Z, ao=ao - 0.04)
    # Two small wooden clothespins clipping the top corners to the line.
    if abs(x2 - x3) > 0.16:
        for cu in (0.14, 0.86):
            px = x3 + (x2 - x3) * cu
            py = y3 + (y2 - y3) * cu
            p.box((px, py + 0.015, z), (0.024, 0.06, 0.028), 'primary', ao=0.06)


def _shirt(p, x, z, region, size=1.0):
    s = size
    top = LINE - 0.02
    _garment(p, [(x - 0.2 * s, top - 0.62 * s), (x + 0.2 * s, top - 0.62 * s), (x + 0.21 * s, top),
                 (x - 0.21 * s, top)], z, region)
    for side in (-1, 1):
        _garment(p, [(x + side * 0.21 * s, top), (x + side * 0.4 * s, top - 0.16 * s),
                     (x + side * 0.33 * s, top - 0.27 * s), (x + side * 0.2 * s, top - 0.16 * s)], z, region,
                 ao=-0.04)
    p.plate(V(x, top - 0.04, z), Z, Y, 0.12 * s, 0.07, 0.03, 'skin', shrink=0.8, back=True)


def prop_sim_env_laundry_line(p):
    # Two lines on wall brackets carry a sheet, shirts, towels and trousers.
    for z in (-0.16, 0.16):
        _wire(p, (-1.95, LINE, z), (1.95, LINE, z), 0.06, r=0.01, region='skin')
    for side in (-1, 1):
        x = side * 1.98
        _box(p, x - 0.02, x + 0.02, LINE - 0.15, LINE + 0.15, -0.26, 0.26, 'secondary')
        _box(p, x - side * 0.08, x, LINE - 0.02, LINE + 0.02, -0.22, 0.22, 'metal')
        for z in (-0.16, 0.16):
            _disc(p, x - side * 0.05, LINE, z, 0.04, 0.03, 'metal', n=5, axis=Z)
    sag = lambda x: 0.06 * (1 - (x / 1.95) ** 2)
    # Front line: a sheet, a shirt and two towels.
    z = 0.16
    y = LINE - sag(-0.9) - 0.01
    _garment(p, [(-1.5, 0.0), (-0.42, 0.08), (-0.4, y), (-1.5, y + 0.03)], z, 'skin', ao=0.02)
    p.plate(V(-0.95, 0.28, z), Z, Y, 1.0, 0.1, 0.02, 'accent', shrink=0.95, back=True)
    _shirt(p, 0.05, z, 'primary')
    for x, region in ((0.75, 'accent'), (1.32, 'hair')):
        top = LINE - sag(x) - 0.01
        _garment(p, [(x - 0.22, top - 0.72), (x + 0.22, top - 0.72), (x + 0.22, top), (x - 0.22, top)], z, region)
        p.plate(V(x, top - 0.6, z), Z, Y, 0.44, 0.05, 0.02, 'skin', shrink=0.95, back=True)
    # Back line: trousers, a small shirt and socks.
    z = -0.16
    x = -1.1
    top = LINE - sag(x) - 0.01
    _garment(p, [(x - 0.22, top - 0.18), (x + 0.22, top - 0.18), (x + 0.22, top), (x - 0.22, top)], z, 'secondary')
    for side in (-1, 1):
        _garment(p, [(x + side * 0.02, top - 0.18), (x + side * 0.22, top - 0.18), (x + side * 0.2, top - 0.92),
                     (x + side * 0.04, top - 0.92)], z, 'secondary', ao=-0.04)
    _shirt(p, -0.25, z, 'skin', size=0.8)
    for x, region in ((0.45, 'primary'), (0.62, 'accent'), (1.0, 'primary')):
        top = LINE - sag(x) - 0.01
        _garment(p, [(x - 0.05, top - 0.3), (x + 0.05, top - 0.3), (x + 0.05, top), (x - 0.05, top)], z, region)
    x = 1.45
    top = LINE - sag(x) - 0.01
    _garment(p, [(x - 0.3, top - 0.5), (x + 0.3, top - 0.5), (x + 0.3, top), (x - 0.3, top)], z, 'accent')


# ---- Emergency entrance --------------------------------------------------------------------

def _cross(p, c, normal, size, depth, region):
    up = Y
    p.plate(c, normal, up, size * 0.34, size, depth, region, shrink=1.0)
    p.plate(c, normal, up, size, size * 0.34, depth, region, shrink=1.0)


def prop_sim_env_hospital_entry(p):
    # A 6 m ground storey: sliding entrance doors under a deep canopy with a lit cross sign,
    # windows on both sides and a blade sign for the emergency department.
    H = 2.8
    for x0, x1 in ((-3, -0.95), (0.95, 3)):
        _box(p, x0, x1, 0, 0.42, -0.3, 0.02, 'secondary', cap_start=False, ao=-0.06)
    for x0, x1 in ((-3, -2.7), (-1.25, -0.95), (0.95, 1.25), (2.7, 3)):
        _box(p, x0, x1, 0.0 if abs(x0) < 2 else 0.42, H, -0.3, 0.04, 'skin', cap_start=False)
    for x0, x1 in ((-2.7, -1.25), (1.25, 2.7)):
        _box(p, x0, x1, 0.42, 0.9, -0.3, 0.0, 'skin', cap_start=False)
        _box(p, x0, x1, 2.3, H, -0.3, 0.0, 'skin', cap_start=False)
        _box(p, x0 - 0.04, x1 + 0.04, 0.86, 0.92, -0.3, 0.07, 'metal')
        _box(p, x0, x1, 0.92, 2.3, -0.16, -0.1, 'eye')
        for u in (0.36, 0.64):
            xm = x0 + (x1 - x0) * u
            _box(p, xm - 0.03, xm + 0.03, 0.92, 2.3, -0.12, -0.06, 'metal')
    # A blue band runs above the windows.
    _box(p, -3.02, 3.02, 2.42, 2.62, 0.0, 0.05, 'accent', ao=0.06)
    # The door bay: a glazed screen with sliding leaves and a lit transom.
    _box(p, -0.95, 0.95, 0.0, 0.02, -0.3, 0.3, 'metal', cap_start=False)
    _box(p, -0.95, 0.95, 2.32, 2.42, -0.3, 0.0, 'secondary')
    _box(p, -0.95, 0.95, 0.02, 2.32, -0.2, -0.14, 'eye')
    for x in (-0.95, -0.02, 0.02, 0.95):
        _box(p, x - 0.04, x + 0.04, 0.02, 2.32, -0.2, -0.08, 'metal')
    for x in (-0.5, 0.5):
        _box(p, x - 0.2, x + 0.2, 1.08, 1.13, -0.08, -0.06, 'metal')
    # The canopy shelters an ambulance bay. Two round columns carry its front edge.
    _box(p, -2.3, 2.3, 2.62, 2.8, 0.04, 2.4, 'skin', ao=0.02)
    _box(p, -2.34, 2.34, 2.56, 2.86, 2.28, 2.42, 'primary', ao=0.04)
    _box(p, -2.0, 2.0, 2.6, 2.62, 0.3, 2.1, 'metal', cap_end=False, ao=0.12)
    for x in (-2.05, 2.05):
        _post(p, x, 2.15, 0.0, 2.62, 0.1, 0.09, 6, 'metal', cap_start=False)
        p.lathe([(0.18, 0.0), (0.12, 0.22)], 6, 'secondary', center=(x, 0, 2.15), cap_end=True)
    # The lit sign on the canopy edge: a cross on a white light box, on both faces.
    _box(p, -1.0, 1.0, 2.86, 3.36, 2.24, 2.42, 'skin', ao=0.2)
    for face, z in ((Z, 2.42), (-Z, 2.24)):
        _cross(p, V(-0.62, 3.11, z), face, 0.38, 0.02, 'primary')
        for x0, x1 in ((-0.3, 0.84),):
            p.plate(V((x0 + x1) / 2, 3.17, z), face, Y, x1 - x0, 0.1, 0.012, 'secondary', shrink=1.0)
            p.plate(V((x0 + x1) / 2 - 0.15, 3.02, z), face, Y, x1 - x0 - 0.3, 0.07, 0.012, 'secondary', shrink=1.0)
    # The blade sign on the right pier faces the street both ways.
    _box(p, 2.8, 2.9, 2.9, 3.0, -0.1, 0.85, 'metal')
    _box(p, 2.78, 2.92, 3.0, 3.9, 0.06, 0.82, 'skin', ao=0.18)
    for side in (-1, 1):
        _cross(p, V(2.85 + side * 0.07, 3.45, 0.44), X * side, 0.5, 0.02, 'primary')
    # Bollards and a kerb line keep the ambulance bay clear.
    for x in (-2.75, 2.6):
        _post(p, x, 1.2, 0.0, 0.85, 0.08, 0.07, 6, 'accent', cap_start=False)
        _post(p, x, 1.2, 0.85, 0.9, 0.07, 0.04, 6, 'skin', cap_start=False)


# ---- Sculptural shop icons ------------------------------------------------------------------

def _mount(p, height=0.36):
    _box(p, -0.18, 0.18, 0.0, 0.05, -0.18, 0.18, 'secondary')
    _post(p, 0, 0, 0.05, height, 0.05, 0.04, 6, 'metal', cap_start=False)


def _extrude(p, outline, z0, z1, region, *, ao=0.0):
    rings = [[V(x, y, z) for x, y in outline] for z in (z0, z1)]
    p.loft(rings, region, cap_start=True, cap_end=True, ao=ao)


def prop_sim_env_icon_pizza(p):
    # A giant slice, tip down, with a rolled crust and pepperoni on both faces.
    _mount(p)
    tip, top, half = 0.32, 1.38, 0.5
    _extrude(p, [(0, tip), (half, top), (-half, top)], -0.06, 0.06, 'skin')
    p.prism((-half - 0.04, top + 0.02, 0), (half + 0.04, top + 0.02, 0), 0.09, 0.09, 6, 'primary', up=Y)
    for face in (1, -1):
        for x, y, r in ((-0.18, 1.12, 0.08), (0.14, 1.02, 0.07), (0.0, 0.72, 0.06), (0.24, 1.24, 0.06)):
            _disc(p, x, y, face * 0.066, r, 0.012, 'accent', n=6, cap_start=face < 0, cap_end=face > 0)
        p.plate(V(-0.22, 1.27, face * 0.062), Z * face, Y, 0.08, 0.05, 0.01, 'hair', shrink=0.8)
    # A cheese drip hangs from one edge.
    _extrude(p, [(0.22, 0.86), (0.3, 0.98), (0.22, 0.78)], -0.04, 0.04, 'skin', ao=0.06)


def prop_sim_env_icon_noodles(p):
    # A takeaway noodle box with folded flaps, chopsticks and noodles over the rim.
    _mount(p)
    p.box((0, 0.73, 0), (0.6, 0.74, 0.5), 'skin', taper=(1.3, 1.3), ao=0.02)
    for side in (-1, 1):
        p.box((0, 1.14, side * 0.3), (0.74, 0.1, 0.12), 'skin', right=X, up=V(0, 1, side * 0.6), ao=0.06)
        p.plate(V(0, 0.76, side * 0.29), V(0, -0.2, side), Y, 0.3, 0.3, 0.012, 'accent', shrink=0.9, ao=0.08)
        p.plate(V(0, 0.76, side * 0.302), V(0, -0.2, side), Y, 0.14, 0.14, 0.01, 'primary', shrink=0.85)
    p.box((0, 1.1, 0), (0.7, 0.06, 0.58), 'secondary', ao=-0.2)
    for i in range(4):
        x = -0.24 + 0.16 * i
        pts = [V(x, 1.1, -0.12), V(x + 0.05, 1.3, -0.04), V(x - 0.03, 1.22, 0.06), V(x + 0.02, 1.38, 0.14)]
        p.tube(pts, [0.03] * 4, 4, 'primary')
    for x, lean in ((0.12, 0.2), (0.22, 0.26)):
        _rod(p, (x, 0.98, 0.04), (x + lean, 1.7, -0.1), 0.02, 4, 'secondary')


def prop_sim_env_icon_burger(p):
    # A stacked burger: buns, patty, cheese, lettuce and tomato.
    _mount(p, 0.3)
    n = 10
    p.lathe([(0.36, 0.3), (0.44, 0.36), (0.45, 0.46)], n, 'primary', cap_start=True, cap_end=True)
    p.lathe([(0.48, 0.46), (0.5, 0.52), (0.48, 0.6)], n, 'secondary', cap_start=True, cap_end=True, ao=-0.06)
    p.box((0, 0.62, 0), (0.88, 0.04, 0.88), 'skin', right=V(1, 0, 1), ao=0.08)
    p.lathe([(0.5, 0.64), (0.54, 0.67), (0.5, 0.7)], n, 'hair', cap_start=True, cap_end=True, squareness=0.7)
    p.lathe([(0.42, 0.7), (0.42, 0.74)], n, 'accent', cap_end=True)
    p.lathe([(0.46, 0.74), (0.47, 0.8), (0.4, 0.92), (0.24, 0.99), (0.0, 1.02)], n, 'primary', cap_start=True,
            ao=0.06)
    for a in range(7):
        t = a * 2 * pi / 7
        r = 0.22 + 0.1 * (a % 2)
        y = 0.99 - 0.6 * (r - 0.2)
        p.box((r * cos(t), y, r * sin(t)), (0.07, 0.03, 0.035), 'skin', right=V(cos(t), 0, sin(t)), ao=0.1)


def prop_sim_env_icon_guitar(p):
    # An electric-acoustic guitar standing on its tail pin, tilted toward the street.
    _mount(p, 0.24)
    with p.placed(Matrix.Translation((0, 0.24, 0)) @ Matrix.Rotation(-0.18, 4, 'Z')):
        _disc(p, 0, 0.36, 0, 0.36, 0.16, 'primary', n=10)
        _disc(p, 0, 0.82, 0, 0.27, 0.16, 'primary', n=10)
        _box(p, -0.22, 0.22, 0.48, 0.74, -0.08, 0.08, 'primary')
        for face in (1, -1):
            _disc(p, 0, 0.66, face * 0.082, 0.1, 0.006, 'secondary', n=8)
            p.plate(V(0, 0.36, face * 0.082), Z * face, Y, 0.24, 0.05, 0.012, 'secondary', shrink=1)
            p.plate(V(0.12, 0.84, face * 0.082), Z * face, Y, 0.12, 0.18, 0.008, 'accent', shrink=0.9)
        _box(p, -0.05, 0.05, 1.0, 1.82, -0.035, 0.035, 'secondary')
        p.box((0, 1.94, 0), (0.15, 0.26, 0.06), 'secondary', taper=(1.3, 1.0))
        for side in (-1, 1):
            for y in (1.88, 2.0):
                _rod(p, (side * 0.08, y, 0), (side * 0.13, y, 0), 0.018, 4, 'metal', cap_start=False)
        for x in (-0.02, 0.02):
            _box(p, x - 0.004, x + 0.004, 0.36, 1.86, 0.035, 0.045, 'metal', cap_start=False, cap_end=False)


def prop_sim_env_icon_ice_cream(p):
    # A waffle cone with two scoops, a drip and a cherry.
    _mount(p, 0.3)
    p.prism((0, 0.3, 0), (0, 1.0, 0), 0.03, 0.27, 8, 'primary', up=Z, cap_start=False)
    for y in (0.55, 0.78):
        r = 0.03 + 0.24 * (y - 0.3) / 0.7
        p.lathe([(r + 0.006, y - 0.015), (r + 0.006, y + 0.015)], 8, 'secondary', ao=-0.06)
    p.lathe([(0.31, 0.98), (0.3, 1.04)], 8, 'skin', cap_start=True)
    p.lathe([(0.3, 1.04), (0.33, 1.14), (0.3, 1.3), (0.2, 1.4), (0.0, 1.44)], 8, 'skin', ao=0.04)
    p.lathe([(0.26, 1.34), (0.28, 1.44), (0.24, 1.58), (0.14, 1.66), (0.0, 1.69)], 8, 'accent', cap_start=True,
            ao=0.04)
    for t in (0.4, 2.3, 4.2):
        p.box((0.3 * cos(t), 1.0, 0.3 * sin(t)), (0.08, 0.14, 0.07), 'skin', right=V(cos(t), 0, sin(t)),
              taper=(0.6, 0.6))
    p.lathe([(0.06, 1.66), (0.08, 1.72), (0.06, 1.8), (0.0, 1.82)], 6, 'hair', cap_start=True)
    _rod(p, (0, 1.8, 0), (0.06, 1.93, 0), 0.008, 3, 'secondary', cap_start=False)


# ---- Room linings ---------------------------------------------------------------------------

DAYLIGHT = 'eye'


def _window_finish(p, x0, x1, y0, y1, glass, mullions, curtains, rod):
    """Interior frame, pale glazing, a sill board and curtains for one opening. Room at +Z.

    `glass` is the Z of the inner glass face. The lining face is at Z = 0.2. `curtains` gives the
    centre X of each curtain and `rod` the X range of the curtain rod.
    """
    _box(p, x0, x1, y0, y1, glass, glass + 0.004, DAYLIGHT, ao=0.18)
    for a, b in ((x0 - 0.02, x0 + 0.03), (x1 - 0.03, x1 + 0.02)):
        _box(p, a, b, y0, y1, glass, 0.2, 'skin', ao=-0.06)
    _box(p, x0, x1, y1 - 0.04, y1 + 0.02, glass, 0.2, 'skin', ao=-0.08)
    for x in mullions:
        _box(p, x - 0.025, x + 0.025, y0, y1, glass + 0.004, glass + 0.05, 'metal')
    ym = y0 + (y1 - y0) * 0.6
    _box(p, x0, x1, ym - 0.025, ym + 0.025, glass + 0.004, glass + 0.05, 'metal')
    _box(p, x0 - 0.06, x1 + 0.06, y0 - 0.06, y0, glass, 0.3, 'primary', ao=0.06)
    _rod(p, (rod[0], y1 + 0.12, 0.27), (rod[1], y1 + 0.12, 0.27), 0.015, 4, 'metal')
    for x in curtains:
        p.box((x, (y0 - 0.3 + y1 + 0.1) / 2, 0.255), (0.26, y1 - y0 + 0.4, 0.07), 'accent', corner=0.025, ao=-0.02)


def _lining_panels(p, x0, x1, ox0, ox1, oy0, oy1, height=2.8):
    """Plaster around one opening between x0 and x1, with skirting and a cornice."""
    for a, b in ((x0, ox0), (ox1, x1)):
        if b - a > 0.01:
            _box(p, a, b, 0.0, height, 0.16, 0.2, 'skin', cap_start=False)
    _box(p, ox0, ox1, 0.0, oy0, 0.16, 0.2, 'skin', cap_start=False)
    _box(p, ox0, ox1, oy1, height, 0.16, 0.2, 'skin', cap_start=False)
    _box(p, x0, x1, 0.0, 0.12, 0.2, 0.225, 'secondary', cap_start=False)
    _box(p, x0, x1, height - 0.12, height, 0.2, 0.25, 'skin', ao=0.06)


def _radiator(p, x, width=0.9):
    _box(p, x - width / 2, x + width / 2, 0.16, 0.62, 0.21, 0.29, 'metal', ao=0.02)
    for i in range(4):
        xi = x - width / 2 + width * (i + 0.5) / 4
        p.plate(V(xi, 0.39, 0.29), Z, Y, width / 4 - 0.04, 0.4, 0.006, 'metal', shrink=0.9, ao=-0.06)


def prop_sim_env_sash_lining(p):
    # Lines the room face of a sash bay: plaster, a window frame with pale glazing, curtains and a radiator.
    _lining_panels(p, -1.0, 1.0, -0.7, 0.7, 0.82, 2.3)
    _window_finish(p, -0.68, 0.68, 0.82, 2.3, 0.031, (-0.35, 0.35), (-0.84, 0.84), (-0.98, 0.98))
    _radiator(p, 0.0)


def _corner_lining(p, blank=()):
    """Line both room faces of a quoin corner. An arm named in `blank` gets plain plaster instead of a window."""
    def arm(s, plain):
        # In arm axes the wall is at Z = 0 and the room is at +Z. `s` mirrors the arm along X.
        if plain:
            # The plaster fills the window reveal, so the bounding box matches the windowed arm.
            _box(p, -0.9, 0.9, 0.0, 2.8, 0.101, 0.2, 'skin', cap_start=False)
            _box(p, -0.9, 0.9, 0.0, 0.12, 0.2, 0.225, 'secondary', cap_start=False)
            _box(p, -0.9, 0.9, 2.68, 2.8, 0.2, 0.25, 'skin', ao=0.06)
            _box(p, -0.9, 0.9, 0.9, 0.94, 0.2, 0.215, 'primary', cap_start=False)
            return
        ox0, ox1 = sorted((s * -0.25, s * 0.81))
        _lining_panels(p, -0.9, 0.9, ox0, ox1, 0.885, 2.235)
        _window_finish(p, ox0, ox1, 0.885, 2.235, 0.101, (s * 0.28,), (s * -0.41, s * 0.7),
                       sorted((s * -0.6, s * 0.88)))
        _radiator(p, s * 0.28, 0.8)
    # Arm X runs along X at Z = -0.9. Arm Z runs along Z at X = -0.9.
    with p.placed(Matrix.Translation((0.1, 0, -0.9))):
        arm(1, 'x' in blank)
    with p.placed(Matrix.Translation((-0.9, 0, 0.1)) @ Matrix.Rotation(pi / 2, 4, 'Y')):
        arm(-1, 'z' in blank)


def prop_sim_env_corner_lining(p):
    # Lines both room faces of a quoin corner. Each arm keeps its window open.
    _corner_lining(p)


def prop_sim_env_corner_lining_blank_x(p):
    # The arm along X is plain plaster for a kitchen or a cupboard. The arm along Z keeps its window.
    _corner_lining(p, blank=('x',))


def prop_sim_env_corner_lining_blank_z(p):
    # The arm along Z is plain plaster for a kitchen or a cupboard. The arm along X keeps its window.
    _corner_lining(p, blank=('z',))


def prop_sim_env_office_blinds(p):
    # Lines a 2 m curtain bay inside an office: pale glazing, half-drawn blinds and a low sill unit.
    g = 0.032
    _box(p, -0.9, 0.9, 0.32, 2.42, g, g + 0.004, DAYLIGHT, ao=0.18)
    _box(p, -0.9, 0.9, 1.62, 2.38, g + 0.08, g + 0.1, 'skin', ao=0.04)
    for i in range(6):
        y = 1.66 + 0.12 * i
        _box(p, -0.9, 0.9, y, y + 0.015, g + 0.1, g + 0.13, 'skin', ao=-0.06)
    _box(p, -0.9, 0.9, 2.38, 2.44, g + 0.05, g + 0.14, 'metal')
    for x in (-0.6, 0.6):
        _box(p, x - 0.004, x + 0.004, 1.0, 1.62, g + 0.11, g + 0.12, 'metal', cap_start=False, cap_end=False)
    # A low storage unit with books and a plant runs under the glass.
    _box(p, -0.9, 0.9, 0.0, 0.6, 0.11, 0.34, 'primary', ao=0.02, cap_start=False)
    _box(p, -0.92, 0.92, 0.6, 0.64, 0.09, 0.36, 'skin', ao=0.06)
    for x in (-0.45, 0.45):
        p.plate(V(x, 0.3, 0.34), Z, Y, 0.84, 0.5, 0.008, 'primary', shrink=0.94, ao=-0.04)
    for i, region in enumerate(('accent', 'secondary', 'hair', 'accent', 'skin')):
        x = -0.75 + 0.07 * i
        _box(p, x, x + 0.06, 0.64, 0.9 - 0.03 * (i % 2), 0.15, 0.31, region, cap_start=False)
    p.lathe([(0.09, 0.64), (0.11, 0.84)], 6, 'secondary', center=(0.6, 0, 0.23), cap_end=True)
    for dx, dz, h in ((0.0, 0.0, 1.2), (0.07, 0.04, 1.06), (-0.06, 0.03, 1.1)):
        p.box((0.6 + dx, (0.84 + h) / 2, 0.23 + dz), (0.07, h - 0.84, 0.02), 'hair', right=V(1, 0, 0.4 + dx * 3),
              taper=(2.2, 1.0))


ENVIRONMENT_PROPS = [
    (prop_sim_env_power_pole, 'Power Pole Span'),
    (prop_sim_env_power_pole_end, 'Power Pole End'),
    (prop_sim_env_laundry_line, 'Courtyard Laundry Line'),
    (prop_sim_env_hospital_entry, 'Hospital Emergency Entrance'),
    (prop_sim_env_icon_pizza, 'Pizza Slice Shop Icon'),
    (prop_sim_env_icon_noodles, 'Noodle Box Shop Icon'),
    (prop_sim_env_icon_burger, 'Burger Shop Icon'),
    (prop_sim_env_icon_guitar, 'Guitar Shop Icon'),
    (prop_sim_env_icon_ice_cream, 'Ice Cream Shop Icon'),
    (prop_sim_env_sash_lining, 'Sash Window Lining'),
    (prop_sim_env_corner_lining, 'Corner Window Lining'),
    (prop_sim_env_corner_lining_blank_x, 'Corner Lining Blank X Arm'),
    (prop_sim_env_corner_lining_blank_z, 'Corner Lining Blank Z Arm'),
    (prop_sim_env_office_blinds, 'Office Window Blinds'),
]
