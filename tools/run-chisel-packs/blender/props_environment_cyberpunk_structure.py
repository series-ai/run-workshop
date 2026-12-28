"""Floodline structure kit: wall greebles, backdrop towers and blocks, rails, gantries, and a tunnel bore.

Units are metres, Y up. The build moves each piece so that its bounding box is centred on X and Z
and its lowest point is at Y = 0. A placement position is the centre of the bounding box. The slab
tower and the gantry are not symmetric, so their box centre is not the centre of the main mass.

Wall greebles. Each panel has a flat back at its minimum Z and its face looks to +Z. Put its centre
at the wall face + depth / 2. The panels are 4.0 m wide. The tall panels are 3.4 m high and 0.30 m
(pipes) or 0.25 m (ribs) deep. The low panel is 1.5 m high and 0.28 m deep, so it fits under a
window or a mezzanine.

Backdrops. Backdrop towers and blocks are closed volumes with detail on all four faces, so a
camera can see them from any side. Use them to close a route sightline past the layout edge.
Keep them inside the route fog (about 24 m from the eye on a large layout), and keep tall pieces
off the side that faces the overview camera.
- Stepped tower: 10.4 x 10.4 m podium, 33 m to the crown, 36.5 m to the mast top.
- Slab tower: 13 x 8.5 m with its cantilever block, 30.4 m tall.
- Ring tower: an octagon 9.6 m across, 34 m to the beacon, with ring balconies.
- Low block: 13 x 9 m with its fire escape, 9 m to the parapet, shops on both long faces.
- Mid block: 10.3 x 9.4 m with its balconies, 16 m to the parapet.
- Shop row: 12 x 5 m, one storey (4.2 m to the parapet), shops on both long faces. Use it on the
  side of a layout that faces the overview camera.

Elevated rail. The rail beam is 16 m along X. Its top is at Y = 9.0. Its pylons stand at X = +/-5.

Traffic gantry. It spans 8.6 m along X and is 6.4 m tall. The posts stand at X = +/-3.9, on the
kerbs of an 8 m road. The lane signals face +Z.

Jersey barrier. It is 4.0 m along X, 0.85 m tall and 0.60 m wide. Put it on a road edge or median.

Tunnel bore. It is open at +Z. It is 8.2 m wide, 5.2 m tall, and 10 m deep. Put the open end
against the back of a portal frame, so that the portal throat shows a lit tunnel, not a flat wall.
"""

from math import cos, pi, sin

from polykit import V, X, Y, Z
from props_cyber_district import box, inset, rod, spindle
from props_environment_cyberpunk import quad
from props_environment_cyberpunk_holo import stroke


ENVIRONMENT_PROPS = []


def asset(key, label):
    def register(builder):
        builder.__name__ = 'prop_cyberpunk_env_' + key
        ENVIRONMENT_PROPS.append((builder, label))
        return builder
    return register


# ---- Shared helpers -------------------------------------------------------------------------
# Other Cyberpunk modules use these helpers to dress structure in place.

def mark(p, center, normal, width, height, role, ao=0.0):
    """A flat vertical mark that looks along `normal`."""
    n = V(*normal).normalized()
    right = Y.cross(n).normalized()
    quad(p, center, right, Y, width, height, role, ao=ao)


def hazard_band(p, x0, x1, y0, y1, z, role='accent', back='secondary', pitch=.36, ao=.1):
    """Slanted hazard stripes on a dark band. The band looks to +Z at depth z."""
    quad(p, ((x0 + x1) / 2, (y0 + y1) / 2, z), X, Y, x1 - x0, y1 - y0, back, ao=ao)
    h = y1 - y0
    w = pitch / 2
    x = x0
    while x + w + h <= x1 + 1e-6:
        ids = [p.vert(V(x, y0, z + .004)), p.vert(V(x + w, y0, z + .004)),
               p.vert(V(x + w + h, y1, z + .004)), p.vert(V(x + h, y1, z + .004))]
        p.face(ids, role, ao=ao, toward=Z)
        x += pitch


def louvre(p, cx, cy, z, width, height, slats, frame='primary', blade='metal', depth=.10):
    """A framed vent with slanted blades. Its back is at z and it looks to +Z."""
    box(p, (cx, cy, z + depth / 2), (width, height, depth), frame)
    quad(p, (cx, cy, z + depth + .002), X, Y, width - .10, height - .10, 'hair', ao=-.2)
    pitch = (height - .14) / slats
    for i in range(slats):
        y = cy - height / 2 + .07 + pitch * (i + .5)
        a = V(cx - width / 2 + .06, y - pitch * .38, z + depth + .004)
        b = V(cx + width / 2 - .06, y - pitch * .38, z + depth + .004)
        c = V(cx + width / 2 - .06, y + pitch * .30, z + depth + .05)
        d = V(cx - width / 2 + .06, y + pitch * .30, z + depth + .05)
        p.face([p.vert(a), p.vert(b), p.vert(c), p.vert(d)], blade, ao=.05, toward=V(0, -.6, 1))


def pipe(p, a, b, radius, role, sides=6):
    a, b = V(*a), V(*b)
    axis = (b - a).normalized()
    p.prism(a, b, radius, radius, sides, role, up=Z if abs(axis.y) > .9 else Y)


def strip_rows(p, center, normal, width, y0, y1, rows, lit, glass='hair', lamp='eye', mullions=0, frame='skin'):
    """Window ribbons on a vertical face. `lit` is a list of (row, u0, u1) spans in 0..1 of the width.

    `center` is the face centre at Y = 0. The face looks along `normal`.
    """
    n = V(*normal).normalized()
    right = Y.cross(n).normalized()
    c = V(*center)
    storey = (y1 - y0) / rows
    for i in range(rows):
        y = y0 + storey * (i + .5)
        quad(p, c + Y * y + n * .02, right, Y, width, storey * .46, glass, ao=-.1)
    for i, u0, u1 in lit:
        if i >= rows:
            continue
        y = y0 + storey * (i + .5)
        mid = (u0 + u1) / 2 - .5
        quad(p, c + right * (width * mid) + Y * y + n * .035, right, Y, width * (u1 - u0), storey * .34, lamp, ao=.2)
    for k in range(1, mullions):
        quad(p, c + right * (width * (k / mullions - .5)) + Y * ((y0 + y1) / 2) + n * .045, right, Y,
             .16, y1 - y0, frame, ao=.05)


def chamfer_column(p, x, z, y0, y1, w, d, role, cut=.08, base='secondary', band='accent'):
    """A column with cut corners, a stepped plinth with a hazard collar, and a capital."""
    box(p, (x, y0 + .16, z), (w + .16, .32, d + .16), base, corner=cut + .04)
    box(p, (x, (y0 + .32 + y1 - .22) / 2, z), (w, y1 - y0 - .54, d), role, corner=cut)
    box(p, (x, y0 + .44, z), (w + .04, .16, d + .04), band, corner=cut)
    box(p, (x, y1 - .11, z), (w + .14, .22, d + .14), base, corner=cut + .03)


# ---- Wall greebles --------------------------------------------------------------------------

def greeble_back(p, width, height):
    box(p, (0, height / 2, .03), (width, height, .06), 'secondary')
    for x in (-width / 2 + .10, width / 2 - .10):
        box(p, (x, height / 2, .12), (.20, height, .18), 'primary', corner=.05)
    box(p, (0, height - .08, .10), (width, .16, .14), 'primary')
    box(p, (0, height - .20, .175), (width - .30, .05, .02), 'eye', ao=.2)


@asset('struct_wall_greeble_pipes', 'Pipe and Breaker Wall Greeble')
def wall_greeble_pipes(p):
    W, H = 4.0, 3.4
    greeble_back(p, W, H)
    # Two recessed armour panels with cut corners.
    inset(p, -.95, 2.20, .06, 1.50, 1.60, 'primary', rim='metal')
    louvre(p, .95, 2.20, .06, 1.40, 1.40, 6)
    # A pipe pair runs along the wall on brackets. A riser drops from the crown into it.
    for y, r, role in ((.80, .075, 'metal'), (1.04, .055, 'skin')):
        pipe(p, (-W / 2 + .2, y, .22), (W / 2 - .2, y, .22), r, role, 6)
    for x in (-1.40, 0, 1.40):
        box(p, (x, .92, .16), (.10, .44, .16), 'secondary')
    pipe(p, (-.12, 1.04, .22), (-.12, H - .16, .22), .05, 'metal', 6)
    # A breaker box with a lit status lamp and a stencil plate.
    box(p, (-1.25, 1.55, .15), (.46, .62, .18), 'primary', corner=.04)
    quad(p, (-1.25, 1.62, .242), X, Y, .30, .08, 'eye', ao=.2)
    quad(p, (-1.25, 1.44, .242), X, Y, .30, .22, 'skin', ao=.05)
    box(p, (.55, 1.50, .13), (.26, .34, .14), 'metal')
    quad(p, (.55, 1.55, .201), X, Y, .10, .06, 'accent', ao=.2)
    hazard_band(p, -W / 2 + .2, W / 2 - .2, .10, .34, .065)


@asset('struct_wall_greeble_ribs', 'Ribbed Armour Wall Greeble')
def wall_greeble_ribs(p):
    W, H = 4.0, 3.4
    greeble_back(p, W, H)
    # Armour ribs with cut faces divide the wall into bays.
    for x in (-1.0, 0, 1.0):
        box(p, (x, H / 2 - .1, .11), (.16, H - .40, .14), 'primary', corner=.04)
        box(p, (x, .40, .15), (.24, .40, .20), 'metal', corner=.05)
    # Recessed panels, an exhaust bank, a junction box with cables, and a lit sign plate.
    for x, y in ((-1.5, 2.25), (.5, 2.25)):
        inset(p, x, y, .06, .78, 1.30, 'secondary', rim='skin', seal=.05)
    louvre(p, -.5, 2.25, .06, .78, 1.30, 5, frame='secondary')
    box(p, (1.5, 2.40, .14), (.70, .80, .16), 'primary', corner=.04)
    quad(p, (1.5, 2.55, .221), X, Y, .46, .16, 'eye', ao=.2)
    quad(p, (1.5, 2.25, .221), X, Y, .46, .26, 'accent', ao=.1)
    for x in (1.32, 1.50, 1.68):
        p.tube([V(x, 2.00, .14), V(x + .02, 1.40, .18), V(x - .06, .80, .16), V(x - .10, .58, .10)],
               [.025] * 4, 4, 'hair', up=Z)
    box(p, (-1.0, 1.25, .10), (1.6, .10, .12), 'skin')
    box(p, (1.0, 1.25, .10), (1.6, .10, .12), 'skin')
    hazard_band(p, -W / 2 + .2, W / 2 - .2, .62, .80, .065, pitch=.30)


@asset('struct_wall_greeble_low', 'Low Service Wall Greeble')
def wall_greeble_low(p):
    W, H = 4.0, 1.50
    box(p, (0, H / 2, .03), (W, H, .06), 'secondary')
    box(p, (0, H - .06, .09), (W, .12, .12), 'primary')
    box(p, (0, H - .14, .155), (W - .2, .04, .02), 'eye', ao=.2)
    for y, r, role in ((.30, .08, 'metal'), (.52, .06, 'skin'), (.70, .045, 'hair')):
        pipe(p, (-W / 2 + .05, y, .20), (W / 2 - .05, y, .20), r, role, 6)
    for x in (-1.5, -.2, 1.1):
        box(p, (x, .48, .15), (.10, .64, .18), 'primary')
    louvre(p, .45, 1.04, .06, .80, .52, 3)
    box(p, (-1.0, 1.04, .12), (.40, .44, .12), 'primary', corner=.03)
    quad(p, (-1.0, 1.10, .181), X, Y, .24, .06, 'accent', ao=.2)
    hazard_band(p, 1.40, 1.92, .80, 1.30, .065, pitch=.22)


# ---- Backdrop towers ------------------------------------------------------------------------

FACES = ((Z, 1), (X, 1), (Z, -1), (X, -1))


def all_sides(p, w, d, y0, y1, rows, seed, mullions=4, lamp='eye'):
    """Window ribbons on the four faces of a w x d box. Lit spans change per face and row."""
    for k, (axis, s) in enumerate(FACES):
        n = axis * s
        half = d / 2 if axis is Z else w / 2
        width = w if axis is Z else d
        lit = []
        for i in range(rows):
            h = (seed * 7 + k * 5 + i * 3) % 9
            if h < 6:
                u0 = (h % 3) * .28 + .06
                lit.append((i, u0, u0 + .18 + .08 * (h % 2)))
        strip_rows(p, n * half, n, width - .40, y0, y1, rows, lit, lamp=lamp, mullions=mullions)


@asset('struct_tower_stepped', 'Stepped Backdrop Tower')
def tower_stepped(p):
    # True 43 m cyber megastructure: podium, triple-stepped shafts, sky-deck overhangs, dual-color neon blades & twin spires.
    box(p, (0, 3.2, 0), (11.0, 6.4, 11.0), 'secondary', corner=.65)
    box(p, (0, 6.6, 0), (11.6, .45, 11.6), 'primary', corner=.75)
    for axis, s in FACES:
        n = axis * s
        mark(p, n * 5.51 + Y * 2.4, n, 9.2, 2.8, 'hair', ao=-.1)
        mark(p, n * 5.52 + Y * 4.1, n, 8.8, .32, 'eye', ao=.2)
        mark(p, n * 5.52 + Y * 1.1, n, 2.6, 1.8, 'accent', ao=.1)
    box(p, (0, 11.4, 0), (9.0, 9.2, 9.0), 'primary', corner=.55)
    all_sides(p, 9.0, 9.0, 7.0, 15.8, 6, 1, mullions=4)
    box(p, (0, 16.5, 0), (8.4, 1.2, 8.4), 'secondary', corner=.45)
    for axis, s in FACES:
        n = axis * s
        mark(p, n * 4.21 + Y * 16.5, n, 7.4, .75, 'metal', ao=-.05)
        mark(p, n * 4.22 + Y * 16.5, n, 6.2, .18, 'accent', ao=.2)
    box(p, (0, 22.6, 0), (8.8, 11.0, 8.8), 'primary', corner=.55)
    all_sides(p, 8.8, 8.8, 17.4, 27.8, 7, 2, mullions=4)
    box(p, (0, 28.4, 0), (9.4, .55, 9.4), 'skin', corner=.6)
    for axis, s in FACES:
        n = axis * s
        mark(p, n * 4.71 + Y * 28.4, n, 8.2, .22, 'eye', ao=.2)
    box(p, (0, 33.4, 0), (6.4, 9.6, 6.4), 'primary', corner=.45)
    all_sides(p, 6.4, 6.4, 29.0, 37.8, 6, 3, mullions=3)
    box(p, (0, 38.6, 0), (6.8, .9, 6.8), 'secondary', corner=.5)
    box(p, (1.2, 39.8, -.9), (2.8, 1.5, 2.4), 'metal')
    # Twin rooftop comms spires rising to 43.2 m.
    rod(p, (-1.4, 39.0, 1.0), (-1.4, 43.2, 1.0), .09, 'metal', 4)
    box(p, (-1.4, 43.2, 1.0), (.36, .36, .36), 'eye')
    rod(p, (1.4, 39.0, 1.2), (1.4, 41.8, 1.2), .07, 'metal', 4)
    box(p, (1.4, 41.8, 1.2), (.28, .28, .28), 'accent')
    # Two opposite corner vertical neon blades + high-rise billboard.
    for sx, sz, role in ((1, 1, 'eye'), (-1, -1, 'accent')):
        box(p, (sx * 4.65, 19.0, sz * 4.65), (.34, 18.0, .34), 'secondary')
        box(p, (sx * 4.84, 19.0, sz * 4.84), (.10, 17.2, .10), role, ao=.2)
    for axis, s in ((Z, 1), (X, 1)):
        n = axis * s
        box(p, n * 4.65 + Y * 23.0, (4.2 if axis is Z else .30, 6.2, .30 if axis is Z else 4.2), 'secondary')
        mark(p, n * 4.82 + Y * 23.0, n, 3.7, 5.6, 'hair', ao=-.1)
        for k in range(4):
            mark(p, n * 4.84 + Y * (21.0 + k * 1.3), n, 3.1 - k * .35, .48, 'accent' if k % 2 else 'eye', ao=.2)


@asset('struct_tower_slab', 'Cantilever Slab Backdrop Tower')
def tower_slab(p):
    # True 39 m brutalist cyber slab megablock with dual cantilevers, illuminated bands, and stacked billboards.
    box(p, (-1.0, 17.0, 0), (11.0, 34.0, 8.6), 'primary', corner=.40)
    all_sides(p, 11.0, 8.6, 2.2, 32.0, 14, 4, mullions=5)
    # Full-height external service core with louvres on -X.
    box(p, (-7.0, 18.2, 0), (1.2, 36.4, 4.0), 'secondary', corner=.22)
    for y in (7, 16, 25, 33):
        mark(p, (-7.61, y, 0), -X, 3.2, 1.8, 'metal', ao=-.05)
    # Two stepped cantilever sky-decks on +X with glowing undersides.
    for cy, cw, ch in ((16.5, 2.6, 5.8), (27.5, 2.2, 5.0)):
        box(p, (5.6, cy, 0), (cw, ch, 6.4), 'secondary', corner=.32)
        quad(p, (5.6, cy - ch / 2 - .01, 0), X, Z, cw - .2, 6.0, 'eye' if cy < 20 else 'accent', ao=.2)
        strip_rows(p, (5.6 + cw / 2 + .01, 0, 0), X, 5.8, cy - ch / 2 + .6, cy + ch / 2 - .5, 3,
                   ((0, .1, .5), (2, .4, .9)), mullions=3)
    # Recessed plant floors with neon bands break the 34 m shaft.
    for y, role in ((10.5, 'accent'), (21.5, 'eye'), (30.5, 'accent')):
        box(p, (-1.0, y, 0), (11.4, 1.0, 9.0), 'secondary', corner=.42)
        for axis, s in FACES:
            n = axis * s
            half = 4.51 if axis is Z else 5.71
            mark(p, V(-1.0, 0, 0) + n * half + Y * y, n, 4.6, .34, role if s > 0 else 'eye', ao=.2)
    box(p, (-1.0, 34.4, 0), (11.5, .9, 9.0), 'skin', corner=.42)
    box(p, (-2.8, 35.8, 1.0), (3.4, 2.0, 3.2), 'metal')
    box(p, (1.8, 35.5, -1.6), (2.4, 1.4, 2.4), 'metal')
    rod(p, (-2.8, 36.8, 1.0), (-2.8, 39.2, 1.0), .09, 'metal', 4)
    box(p, (-2.8, 39.2, 1.0), (.34, .34, .34), 'accent')
    # Tall dual-sided magenta & cyan billboards on +Z and -Z faces.
    for sz in (1, -1):
        box(p, (1.8 * sz, 24.0, sz * 4.45), (3.8, 6.4, .32), 'secondary')
        mark(p, (1.8 * sz, 24.0, sz * 4.62), Z * sz, 3.4, 5.8, 'hair', ao=-.1)
        for k in range(5):
            mark(p, (1.8 * sz, 21.8 + k * 1.10, sz * 4.64), Z * sz, 2.9 - k * .32, .46,
                 'eye' if k % 2 else 'accent', ao=.2)


@asset('struct_tower_ring', 'Ring Balcony Backdrop Tower')
def tower_ring(p):
    # True 41 m octagonal cyber spire with glowing ring balconies, fins, and sky beacon.
    spindle(p, 0, 0, [(5.4, 0), (5.4, 4.4), (4.8, 5.0)], 'secondary', 8)
    spindle(p, 0, 0, [(4.8, 5.0), (4.8, 33.0)], 'primary', 8)
    spindle(p, 0, 0, [(5.42, 1.3), (5.42, 3.3)], 'hair', 8)
    for axis, s in FACES:
        n = axis * s
        mark(p, n * 5.44 + Y * 3.8, n, 4.0, .28, 'eye', ao=.2)
    for k, y in enumerate((9.0, 14.0, 19.0, 24.0, 29.0)):
        spindle(p, 0, 0, [(4.85, y - 1.8), (4.85, y - .45)], 'hair', 8)
        spindle(p, 0, 0, [(5.7, y - .28), (5.7, y), (4.8, y + .08)], 'skin', 8)
        spindle(p, 0, 0, [(5.73, y - .20), (5.73, y - .07)], 'eye' if k % 2 else 'accent', 8)
    spindle(p, 0, 0, [(5.0, 33.0), (5.0, 33.8), (3.4, 36.2), (1.4, 37.0)], 'secondary', 8)
    spindle(p, 0, 0, [(3.5, 36.1), (3.5, 36.4)], 'accent', 8)
    rod(p, (0, 36.8, 0), (0, 41.2, 0), .12, 'metal', 6)
    box(p, (0, 41.2, 0), (.42, .42, .42), 'eye')
    # Four full-height vertical steel buttress ribs + glowing strip accents around the octagon.
    for k in range(4):
        a = pi / 8 + k * pi / 2
        x, z = 4.95 * cos(a), 4.95 * sin(a)
        box(p, (x, 19.0, z), (.34, 28.0, .34), 'metal')
        box(p, (5.14 * cos(a), 19.0, 5.14 * sin(a)), (.10, 26.0, .10), 'eye' if k % 2 else 'accent', ao=.2)
    for y in (6.8, 11.8, 16.8, 21.8, 26.8, 31.2):
        for k in range(4):
            a = k * pi / 2 + pi / 4
            n = V(cos(a), 0, sin(a))
            mark(p, n * 4.82 + Y * y, n, 2.6, .95, 'eye' if (k + int(y)) % 2 else 'accent', ao=.2)


# ---- Backdrop blocks ------------------------------------------------------------------------

def shop_band(p, z, width, n, roles):
    """Ground floor architectural shop bays with vertical mullions, half-shutters, and crisp neon fascia."""
    count = len(roles)
    bay = width / count
    for i, role in enumerate(roles):
        x = -width / 2 + bay * (i + .5)
        # Dark recessed shop window cavity framed by steel mullions and a transom bar.
        quad(p, (x, 1.35, z + n * .005), X * n, Y, bay - .44, 2.04, 'hair', ao=-.14)
        for mx in (-.32, .32):
            box(p, (x + mx * (bay - .5), 1.35, z + n * .04), (.08, 2.04, .08), 'secondary')
        box(p, (x, 1.88, z + n * .05), (bay - .44, .10, .09), 'metal')
        # Warm interior shop glow strip (slim, not a giant blank neon rectangle!).
        quad(p, (x, 1.38, z + n * .012), X * n, Y, bay - 1.35, .42, role, ao=.08)
        box(p, (x, .58, z + n * .06), (bay - .44, .56, .12), 'secondary')
        # Framed cantilevered shop fascia box with crisp neon sign bar.
        box(p, (x, 2.70, z + n * .25), (bay - .18, .42, .50), 'secondary', corner=.04)
        quad(p, (x, 2.70, z + n * .504), X * n, Y, bay - .76, .18, 'eye' if i % 2 else 'accent', ao=.2)


def block_shell(p, w, h, d, rows, seed, roof_units=2):
    box(p, (0, h / 2, 0), (w, h, d), 'primary', corner=.25)
    box(p, (0, 3.2, 0), (w + .2, .35, d + .2), 'secondary', corner=.3)
    box(p, (0, h + .20, 0), (w + .3, .40, d + .3), 'skin', corner=.3)
    for axis, s in FACES:
        n = axis * s
        half = d / 2 if axis is Z else w / 2
        width = w if axis is Z else d
        lit = [(i, .08 + ((seed + i + s) % 3) * .26, .30 + ((seed + i + s) % 3) * .26) for i in range(rows)
               if (seed + i * 2 + s) % 4]
        strip_rows(p, n * half, n, width - .6, 3.7, h - .6, rows, lit, mullions=int(width // 2.4))
    for i in range(roof_units):
        x = -w / 2 + 2.0 + i * (w - 4.0) / max(1, roof_units - 1)
        box(p, (x, h + 1.0, -d / 4), (1.6, 1.2, 1.4), 'metal')
        quad(p, (x, h + 1.0, -d / 4 + .701), X, Y, .8, .8, 'secondary', ao=-.05)


@asset('struct_block_low', 'Low Shop Backdrop Block')
def block_low(p):
    W, H, D = 12.0, 9.0, 8.0
    block_shell(p, W, H, D, 3, 1)
    shop_band(p, D / 2, W, 1, ('skin', 'accent', 'eye'))
    shop_band(p, -D / 2, W, -1, ('accent', 'skin'))
    # A zigzag fire escape on the +X face and a water tank on the roof.
    for k in range(2):
        y = 4.6 + k * 2.6
        box(p, (W / 2 + .45, y, 0), (.90, .08, 3.0), 'metal')
        rod(p, (W / 2 + .45, y + .05, -1.2 if k % 2 else 1.2), (W / 2 + .45, y + 2.55, 1.2 if k % 2 else -1.2),
            .04, 'metal', 4)
    spindle(p, 3.0, 1.0, [(1.1, H + .4), (1.1, H + 2.6), (.4, H + 3.2)], 'secondary', 8)


@asset('struct_block_mid', 'Mid Rise Backdrop Block')
def block_mid(p):
    W, H, D = 10.0, 16.0, 8.0
    block_shell(p, W, H, D, 6, 2, roof_units=3)
    shop_band(p, D / 2, W, 1, ('eye', 'skin', 'accent'))
    shop_band(p, -D / 2, W, -1, ('skin', 'eye', 'accent'))
    # Balcony slabs and a lit vertical sign break the long faces.
    for y in (6.5, 10.0, 13.5):
        box(p, (-2.0, y, D / 2 + .45), (3.0, .14, .90), 'skin')
        box(p, (-2.0, y + .55, D / 2 + .88), (3.0, .05, .05), 'metal')
    box(p, (W / 2 - .4, 9.0, D / 2 + .35), (.30, 7.0, .70), 'secondary')
    for k in range(5):
        y = 6.2 + k * 1.3
        mark(p, (W / 2 - .4, y, D / 2 + .705), Z, .20, .90, 'eye' if k % 2 else 'accent', ao=.2)


# ---- Rails, gantries, barriers --------------------------------------------------------------

@asset('struct_elevated_rail', 'Elevated Monorail Span')
def elevated_rail(p):
    L, TOP = 16.0, 9.0
    for x in (-5.0, 5.0):
        chamfer_column(p, x, 0, 0, TOP - 1.6, 1.1, 1.1, 'primary', cut=.18)
        box(p, (x, TOP - 1.3, 0), (1.5, .60, 3.2), 'secondary', corner=.15, taper=(1.0, 1.25))
        for s in (-1, 1):
            mark(p, (x + s * .551, 3.0, 0), X * s, .60, 2.4, 'hair', ao=-.1)
    box(p, (0, TOP - .55, 0), (L, 1.10, 2.4), 'primary', corner=.25)
    box(p, (0, TOP - .05, 0), (L, .10, 1.2), 'metal')
    box(p, (0, TOP + .18, 0), (L, .36, .40), 'skin')
    for s in (-1, 1):
        box(p, (0, TOP - .55, s * 1.22), (L, .14, .06), 'eye', ao=.2)
        for k in range(8):
            x = -L / 2 + 1.0 + k * 2.0
            mark(p, (x, TOP - .55, s * 1.205), Z * s, .12, 1.0, 'secondary', ao=-.05)
    quad(p, (0, TOP - 1.101, 0), X, Z, L - .4, .30, 'accent', ao=.2)


@asset('struct_traffic_gantry', 'Overhead Traffic Gantry')
def traffic_gantry(p):
    # Synty Cyber City armored industrial highway gantry: fluted dark steel side stanchions,
    # slim vertical neon telemetry channels (replaces chunky neon waist cuff), and Warren box truss.
    SPAN, TOP = 8.6, 6.4
    for x in (-3.9, 3.9):
        sx = 1 if x < 0 else -1
        box(p, (x, .16, 0), (.86, .32, .86), 'secondary', corner=.10)
        box(p, (x, .36, 0), (.62, .10, .62), 'metal', corner=.06)
        box(p, (x, (TOP - .3) / 2, 0), (.36, TOP - .3, .36), 'primary', corner=.05)
        # Ribbed steel flange collars + vertical cable conduit + slim glowing telemetry strip.
        for y in (1.10, 2.30, 3.60, 4.90):
            box(p, (x, y, 0), (.44, .09, .44), 'metal', corner=.03)
        pipe(p, (x - sx * .22, .38, .10), (x - sx * .22, TOP - .60, .10), .028, 'metal', 5)
        for sz in (-1, 1):
            box(p, (x, 1.70, sz * .188), (.06, 1.15, .02), 'eye', ao=.2)
        box(p, (x, .68, 0), (.40, .14, .40), 'secondary', corner=.04)
        for sz in (-1, 1):
            box(p, (x, .68, sz * .206), (.28, .04, .016), 'accent', ao=.2)
        # Diagonal corner gusset strut bracing gantry truss.
        pipe(p, (x + sx * .18, TOP - 1.75, 0), (x + sx * .88, TOP - 1.05, 0), .045, 'metal', 4)
    # Box truss: top/bottom chords, vertical posts, and Warren diagonals.
    for y in (TOP - .15, TOP - 1.05):
        for z in (-.30, .30):
            pipe(p, (-SPAN / 2, y, z), (SPAN / 2, y, z), .07, 'metal', 4)
    for k in range(8):
        x = -3.6 + k * .9
        pipe(p, (x, TOP - 1.05, .30), (x + .9 if k < 7 else x, TOP - .15, .30), .035, 'skin', 3)
        pipe(p, (x, TOP - 1.05, -.30), (x + .9 if k < 7 else x, TOP - .15, -.30), .030, 'metal', 3)
    # Hooded lane signal housings hang under the truss and look to +Z.
    for x, role, arrow in ((-2.3, 'eye', 1), (0, 'accent', 0), (2.3, 'eye', -1)):
        box(p, (x, TOP - 1.60, .30), (1.32, .92, .18), 'secondary', corner=.05)
        box(p, (x, TOP - 1.14, .44), (1.36, .06, .20), 'metal')
        quad(p, (x, TOP - 1.60, .392), X, Y, 1.10, .70, 'hair', ao=-.1)
        if arrow:
            ids = [p.vert(V(x - .25, TOP - 1.70, .398)), p.vert(V(x + .25, TOP - 1.70, .398)),
                   p.vert(V(x, TOP - 1.30, .398))]
            p.face(ids, role, ao=.25, toward=Z)
            quad(p, (x, TOP - 1.82, .398), X, Y, .12, .26, role, ao=.25)
        else:
            stroke(p, (x - .24, TOP - 1.84), (x + .24, TOP - 1.36), .10, .398, role, ao=.25)
            stroke(p, (x - .24, TOP - 1.36), (x + .24, TOP - 1.84), .10, .399, role, ao=.25)
    for x in (-3.5, 3.5):
        box(p, (x, TOP - .60, .55), (.40, .22, .30), 'metal', corner=.03)
        quad(p, (x, TOP - .60, .702), X, Y, .28, .12, 'eye', ao=.25)


@asset('struct_jersey_barrier', 'Hazard Jersey Barrier')
def jersey_barrier(p):
    L = 4.0
    rings = [[V(-L / 2, y, z) for y, z in ((0, -.30), (0, .30), (.22, .30), (.40, .14), (.85, .10), (.85, -.10),
                                               (.40, -.14), (.22, -.30))]]
    rings.append([V(L / 2, q.y, q.z) for q in rings[0]])
    p.loft(rings, 'primary', cap_start=True, cap_end=True)
    for s in (-1, 1):
        for k in range(5):
            x = -1.6 + k * .8
            ids = [p.vert(V(x, .44, s * .142)), p.vert(V(x + .22, .44, s * .142)),
                   p.vert(V(x + .52, .80, s * .105)), p.vert(V(x + .30, .80, s * .105))]
            p.face(ids, 'accent', ao=.1, toward=V(0, .1, s))
        box(p, (0, .26, s * .305), (L - .4, .05, .02), 'eye', ao=.2)
    for x in (-1.0, 1.0):
        box(p, (x, .05, 0), (.30, .10, .70), 'secondary')
    box(p, (0, .87, 0), (L - .2, .04, .16), 'metal')
    mark(p, (-L / 2 - .001, .45, 0), -X, .2, .5, 'skin')
    mark(p, (L / 2 + .001, .45, 0), X, .2, .5, 'hair')


# ---- Tunnel bore ----------------------------------------------------------------------------

@asset('struct_tunnel_bore', 'Lit Tunnel Bore')
def tunnel_bore(p):
    # Deep 20 m symmetric receding expressway tunnel bore with exact [-4.12, +4.12] x [-10.0, +10.0]
    # bounds so auto-centering preserves 0.000 m lane-line and seam alignment with road_lanes.
    W, H, D = 8.2, 5.2, 20.0
    front_z = D / 2          # +10.00 (meets last road_lanes edge with 0.000 m gap & 0.000 m overlap)
    mouth_z = D / 2 - 1.5    # +8.50  (tunnel shell starts cleanly behind portal back)
    back_z = -D / 2 + 0.02   # -9.98  (outer rear shell sits at exactly -10.00 for symmetric Z bounds!)
    # Full 8.0 m road threshold deck under portal throat (x in [-4.0, +4.0], z in [mouth_z, front_z]).
    ids_apron = [p.vert(V(-4.0, 0.0, front_z)), p.vert(V(4.0, 0.0, front_z)),
                 p.vert(V(4.0, 0.0, mouth_z)), p.vert(V(-4.0, 0.0, mouth_z))]
    p.face(ids_apron, 'secondary', ao=-.02, toward=Y)
    # Continuous double-yellow center divider & cyan edge guide lines from front_z all the way to back_z.
    for side in (-1, 1):
        # Double yellow center lines matching road_lanes (exact centers x = ±0.120, width 0.080)
        cx = side * .12
        p.face([p.vert(V(cx - .04, .012, front_z)), p.vert(V(cx + .04, .012, front_z)),
                p.vert(V(cx + .04, .012, back_z)), p.vert(V(cx - .04, .012, back_z))],
               'accent', ao=.14, toward=Y)
        # Cyan curb guide line matching road_lanes (exact centers x = ±3.680, width 0.060)
        gx = side * 3.68
        p.face([p.vert(V(gx - .03, .012, front_z)), p.vert(V(gx + .03, .012, front_z)),
                p.vert(V(gx + .03, .012, back_z)), p.vert(V(gx - .03, .012, back_z))],
               'eye', ao=.16, toward=Y)
        # Dashed inner lane guide stripes fading deeper into the tunnel (exact centers x = ±3.250)
        for k in range(7):
            zs = front_z - 1.0 - k * 2.6
            ze = max(back_z + .2, zs - 1.3)
            lx = side * 3.25
            fade = max(-.28, .12 - k * .06)
            p.face([p.vert(V(lx - .035, .012, zs)), p.vert(V(lx + .035, .012, zs)),
                    p.vert(V(lx + .035, .012, ze)), p.vert(V(lx - .035, .012, ze))],
                   'hair', ao=fade, toward=Y)
    # Six strictly symmetric receding octagonal tunnel segments with progressive depth darkening & taper.
    steps = 6
    bore_len = mouth_z - back_z
    def ring_pts(t):
        # Strictly X-symmetric perspective taper so bounds stay centered at X = 0.000!
        scale = 1.0 - 0.14 * (t ** 1.6)
        hw = (W / 2) * scale
        hh = H * (1.0 - 0.10 * (t ** 1.6))
        return [
            (-hw, 0.0),
            (hw, 0.0),
            (hw, hh * .62),
            (hw * .68, hh),
            (-hw * .68, hh),
            (-hw, hh * .62),
        ]
    for k in range(steps):
        t0, t1 = k / steps, (k + 1) / steps
        z0, z1 = mouth_z - bore_len * t0, mouth_z - bore_len * t1
        s0, s1 = ring_pts(t0), ring_pts(t1)
        depth_ao = -.06 - .055 * k
        for i in range(6):
            a0, b0 = s0[i], s0[(i + 1) % 6]
            a1, b1 = s1[i], s1[(i + 1) % 6]
            mid_x = (a0[0] + b0[0]) / 2
            mid_y = (a0[1] + b0[1]) / 2
            inward = V(-mid_x, H / 2 - mid_y, 0)
            role = 'secondary' if i == 0 else ('hair' if k >= 4 else ('primary' if k % 2 else 'secondary'))
            ids = [p.vert(V(a0[0], a0[1], z0)), p.vert(V(b0[0], b0[1], z0)),
                   p.vert(V(b1[0], b1[1], z1)), p.vert(V(a1[0], a1[1], z1))]
            p.face(ids, role, ao=depth_ao, toward=inward)
        # Progressive dimming rib strips on first 4 rings (none on the dark vanishing tail).
        if k < 4:
            rib_ao = .22 - .10 * k
            zr = (z0 + z1) * .5
            sr = ring_pts((t0 + t1) * .5)
            # Overhead light bar
            p.face([p.vert(V(sr[4][0] + .3, sr[4][1] - .03, zr + .16)),
                    p.vert(V(sr[3][0] - .3, sr[3][1] - .03, zr + .16)),
                    p.vert(V(sr[3][0] - .3, sr[3][1] - .03, zr - .16)),
                    p.vert(V(sr[4][0] + .3, sr[4][1] - .03, zr - .16))],
                   'eye', ao=rib_ao, toward=-Y)
            # Vertical side ribs
            for side_idx, dir_x in ((0, 1), (1, -1)):
                wx = sr[side_idx][0] + dir_x * .02
                wy = sr[2][1] * .52
                quad(p, (wx, wy, zr), (0, 0, -dir_x), Y, .24, sr[2][1] * .84, 'eye', ao=rib_ao)
    # Dark unlit vanishing end-cap (no bright wall or bright boxes!) so the bore disappears into night.
    s_end = ring_pts(1.0)
    end_ids = [p.vert(V(pt[0], pt[1], back_z + .02)) for pt in s_end]
    p.face(end_ids, 'hair', ao=-.38, toward=Z)
    # Outer shell faces close the tunnel mass symmetrically (X = ±4.12, Z_back = -10.00).
    shell_len = mouth_z - back_z
    shell_mid = (mouth_z + back_z) * .5
    for side in (-1, 1):
        mark(p, (side * (W / 2 + .02), H / 2, shell_mid), X * side, shell_len, H, 'secondary')
    quad(p, (0, H + .02, shell_mid), X, -Z, W, shell_len, 'secondary')
    mark(p, (0, H / 2, -D / 2), -Z, W, H, 'secondary')


@asset('struct_shop_row', 'One-Storey Shop Row')
def shop_row(p):
    # A 12 x 5 m row of shops, 4.2 m to the parapet. Shops face +Z and -Z, so it can close either
    # side of a street at eye level and still leave the overview open.
    W, H, D = 12.0, 4.2, 5.0
    box(p, (0, H / 2, 0), (W, H, D), 'primary', corner=.2)
    box(p, (0, H + .18, 0), (W + .2, .36, D + .2), 'skin', corner=.25)
    for n in (1, -1):
        shop_band(p, n * D / 2, W, n, ('skin', 'accent', 'eye', 'accent') if n > 0 else ('accent', 'skin', 'eye'))
        quad(p, (0, 3.55, n * (D / 2 + .005)), X * n, Y, W - .6, .5, 'hair', ao=-.1)
    for s in (-1, 1):
        mark(p, (s * (W / 2 + .005), 1.6, 0), X * s, D - .6, 2.4, 'secondary')
        mark(p, (s * (W / 2 + .01), 3.2, 0), X * s, D - 1.2, .22, 'eye', ao=.2)
    for x in (-3.8, 0.4, 4.0):
        box(p, (x, H + .95, -.6), (1.5, 1.1, 1.3), 'metal')
        quad(p, (x, H + .95, .051), X, Y, .8, .7, 'secondary', ao=-.05)
    rod(p, (5.2, H + .36, 1.2), (5.2, H + 3.4, 1.2), .05, 'metal', 4)
    box(p, (5.2, H + 3.4, 1.2), (.18, .18, .18), 'eye')
    box(p, (-5.4, H + 1.6, 1.6), (.2, 2.2, 1.0), 'secondary')
    for k in range(3):
        mark(p, (-5.29, H + .9 + k * .7, 1.6), X, .7, .5, 'eye' if k % 2 else 'accent', ao=.2)
