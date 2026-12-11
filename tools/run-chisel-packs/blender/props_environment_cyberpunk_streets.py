"""Roads, landmarks, vehicles, street tech, and light decals for the Floodline District.

Units are metres, Y up. Fronts face +Z. Each piece is centred on its own footprint,
so the build does not move it in X or Z.

Roads. A carriageway is 8 m wide and has four 1.9 m lanes.
- A road section is 4 m along X and 8 m across Z. Its surface is at Y = 0.12.
  Put it at Y = -0.12, like the street tiles, so the road surface is at Y = 0.
- The underpass junction is 8 x 8 m with the same surface height.
- The elevated span is 8 x 8 m. Put it at Y = 0. Its deck top is at Y = 2.80, the
  upper walking plane. Its pier portal stands at the -Z end. Its +Z end rests on
  the next span or on the ramp top. Under the deck, the clear height is 2.40 m.
- The ramp is 8 m wide and 12 m long. Put it at Y = 0. It climbs from Y = 0 at
  Z = +6 to Y = 2.80 at Z = -6, where it meets an elevated span.
- The sky lift cab floor is at Y = 0.06. Its door is on the +Z side.
- The atrium lobby floor is at Y = 0.10. Its open front is the +Z bow.

Ground decals. Light pools, edge strips, and neon puddles are 3 to 12 mm thick.
Put them on the walking surface. They do not block a route.

Interior sets. The noodle bar set and drone rack bay have their backs at -Z.
Put the back against the inner face of a loft back wall.
"""

from math import cos, pi, sin

from mathutils import Matrix

from polykit import V, X, Y, Z
from props_cyber_district import box, rod, spindle
from props_environment_cyberpunk import quad, window_grid
from props_environment_cyberpunk_holo import crystal_canopy


ENVIRONMENT_PROPS = []

DECK = 2.80
SOFFIT = 2.40


def asset(key, label):
    def register(builder):
        builder.__name__ = 'prop_cyberpunk_env_' + key
        ENVIRONMENT_PROPS.append((builder, label))
        return builder
    return register


def flat(p, points, role, ao=0.0, up=True):
    """Add one flat convex polygon. Its normal points up (+Y) or down."""
    ids = [p.vert(V(*point)) for point in points]
    p.face(ids, role, ao=ao, toward=Y if up else -Y)


def ellipse(cx, cz, rx, rz, y, n=10, seed=0.0, wobble=.12):
    return [(cx + rx * (1 + wobble * sin(3 * i * 2 * pi / n + seed)) * cos(2 * pi * i / n), y,
             cz + rz * (1 + wobble * sin(3 * i * 2 * pi / n + seed)) * sin(2 * pi * i / n)) for i in range(n)]


def ground_line(p, x0, z0, x1, z1, width, y, role, ao=0.0):
    """A flat strip on the ground from (x0, z0) to (x1, z1)."""
    d = V(x1 - x0, 0, z1 - z0)
    side = V(-d.z, 0, d.x).normalized() * (width / 2)
    a, b = V(x0, y, z0), V(x1, y, z1)
    flat(p, [a - side, b - side, b + side, a + side], role, ao)


# ---- Roads ---------------------------------------------------------------------------

ROAD_Y = .12
MARK_Y = ROAD_Y + .006


def asphalt(p, width, depth):
    box(p, (0, ROAD_Y / 2, 0), (width, ROAD_Y, depth), 'secondary')


@asset('road_lanes', 'Four-Lane Road Section')
def road_lanes(p):
    # Synty Cyber City panelized cyber highway deck: chamfered curb segments with glowing recessed strips,
    # 3D slotted gutter drainage grates, expansion plate seams, and crisp inlaid lane markings.
    asphalt(p, 4, 8)
    for side in (-1, 1):
        # Segmented chamfered curbstone blocks with recessed glowing guide light channel.
        for cx in (-1.0, 1.0):
            box(p, (cx, ROAD_Y + .04, side * 3.90), (1.96, .08, .20), 'skin', corner=.02)
            box(p, (cx, ROAD_Y + .04, side * 3.798), (1.68, .028, .02), 'eye', ao=.22)
        ground_line(p, -2, side * 3.68, 2, side * 3.68, .055, MARK_Y, 'eye', .20)
        # Wide 3.6 m carriageway lanes (plenty of clearance for 2.1 m hover cars & curb parking):
        # crisp double center divider + subtle dashed shoulder guide near the gutter.
        ground_line(p, -2, side * .12, 2, side * .12, .08, MARK_Y, 'accent', .16)
        for x in (-1.3, .7):
            ground_line(p, x, side * 3.25, x + 1.1, side * 3.25, .07, MARK_Y, 'hair', .16)
        # Recessed 3D slotted metal drainage grate in the gutter.
        box(p, (1.15, ROAD_Y + .002, side * 3.52), (.72, .005, .28), 'secondary', ao=-.18)
        for k in range(5):
            box(p, (.87 + k * .14, ROAD_Y + .005, side * 3.52), (.04, .005, .22), 'metal')
    # Transverse recessed expansion joint seam plate.
    ground_line(p, -.02, -3.72, -.02, 3.72, .04, MARK_Y, 'metal', -.12)


@asset('plaza_tile', 'Plaza Paving Tile')
def plaza_tile(p):
    box(p, (0, ROAD_Y / 2, 0), (4, ROAD_Y, 4), 'primary')
    # Joints split the tile into four slabs. A drain grate sits in one slab.
    ground_line(p, -2, 0, 2, 0, .04, MARK_Y, 'secondary', -.05)
    ground_line(p, 0, -2, 0, 2, .04, MARK_Y, 'secondary', -.05)
    ground_line(p, .6, -1.2, 1.4, -1.2, .30, MARK_Y, 'metal', -.05)
    ground_line(p, -1.6, 1.3, -.9, 1.3, .06, MARK_Y, 'skin', .05)


@asset('underpass_junction', 'Underpass Road Junction')
def junction(p):
    asphalt(p, 8, 8)
    # Zebra crossings close each arm. Stop lines stand back from them.
    for k in range(4):
        a = k * pi / 2
        right, out = V(cos(a), 0, sin(a)), V(-sin(a), 0, cos(a))
        for i in range(7):
            t = -3.0 + i * 1.0
            c = right * t + out * 3.35
            e = out * .50
            ground_line(p, c.x - e.x, c.z - e.z, c.x + e.x, c.z + e.z, .46, MARK_Y, 'hair', .2)
        s = out * 2.62
        ground_line(p, s.x - right.x * 3.6, s.z - right.z * 3.6, s.x, s.z, .14, MARK_Y, 'hair', .2)
    # A lit box hatch marks the no-stop square in the middle.
    for sx, sz in ((1, 1), (1, -1)):
        ground_line(p, -1.7 * sx, -1.7 * sz, 1.7 * sx, 1.7 * sz, .10, MARK_Y, 'accent', .1)
    for k in range(4):
        a = k * pi / 2 + pi / 4
        c0 = V(cos(a), 0, sin(a)) * 2.40
        c1 = V(cos(a + pi / 2), 0, sin(a + pi / 2)) * 2.40
        ground_line(p, c0.x, c0.z, c1.x, c1.z, .10, MARK_Y, 'accent', .1)
    flat(p, [(x, MARK_Y + .001, z) for x, z in ((-.5, 0), (0, -.5), (.5, 0), (0, .5))], 'eye', .25)


@asset('road_overpass', 'Elevated Road Span')
def overpass(p):
    # The deck spans 8 m with >= 2.36 m clear driving headroom under every beam (clears animated hover cars in Boost!).
    box(p, (0, (SOFFIT + DECK) / 2, 0), (8, DECK - SOFFIT, 8), 'secondary')
    box(p, (0, SOFFIT + .02, 0), (6.6, .08, 7.4), 'primary')
    for x in (-3.55, 3.55):
        box(p, (x, SOFFIT / 2, -3.55), (.56, SOFFIT, .56), 'primary', corner=.10)
        box(p, (x, .10, -3.55), (.80, .20, .80), 'secondary', corner=.12)
        box(p, (x, .34, -3.55), (.64, .18, .64), 'accent', corner=.11)
        for s in (-1, 1):
            quad(p, (x, 1.20, -3.55 + s * .281), (s, 0, 0), Y, .30, 1.10, 'hair', ao=-.1)
            quad(p, (x, 1.62, -3.55 + s * .284), (s, 0, 0), Y, .18, .05, 'eye', ao=.2)
        box(p, (x, SOFFIT - .16, -3.55), (.70, .16, .70), 'secondary', corner=.12)
    # Recessed portal header beam & cross girders tucked into deck soffit (underside >= 2.36 m across the carriageway)
    box(p, (0, SOFFIT + .08, -3.55), (8, .24, .66), 'primary')
    for z in (-1.6, .6, 2.8):
        box(p, (0, SOFFIT + .02, z), (6.4, .08, .20), 'secondary')
    box(p, (2.95, SOFFIT - .01, .2), (.36, .06, 7.2), 'metal')
    # Soffit lights wash the road below.
    for x in (-1.9, 1.9):
        quad(p, (x, SOFFIT - .021, .2), X, Z, .24, 6.4, 'eye', ao=.25)
    # Parapets with lit rails line both edges of the deck.
    for side in (-1, 1):
        box(p, (side * 3.85, DECK + .45, 0), (.30, .90, 8), 'primary')
        box(p, (side * 3.85, DECK + .93, 0), (.36, .06, 8), 'metal')
        quad(p, (side * 3.699, DECK + .62, 0), (0, 0, side), Y, 8, .06, 'eye', ao=.2)
        quad(p, (side * 4.001, DECK - .20, 0), (0, 0, -side), Y, 8, .10, 'accent', ao=.15)
        for z in (-3.0, 1.0):
            ground_line(p, side * 1.9, z, side * 1.9, z + 1.6, .10, DECK + .006, 'hair', .2)
        ground_line(p, side * .10, -4, side * .10, 4, .08, DECK + .006, 'accent', .1)


@asset('road_ramp', 'Vehicle Ramp to Upper Deck')
def ramp(p):
    top, half = DECK, 6.0
    # The solid wedge climbs cleanly from the lower road deck surface (y = -0.12) at Z = +6 to the upper deck at Z = -6.
    rings = [[V(x, -.12, half), V(x, -.12, -half), V(x, top, -half)] for x in (-3.70, 3.70)]
    p.loft(rings, 'secondary', cap_start=True, cap_end=True)
    slope = V(0, top + .12, -2 * half).normalized()
    normal = slope.cross(X)
    if normal.y < 0:
        normal = -normal

    def on_ramp(x, t, lift=.006):
        return V(x, -.12 + (top + .12) * t, half - 2 * half * t) + normal * lift

    # Parapet walls follow the slope. Their lit rails mark the edges.
    for side in (-1, 1):
        x0, x1 = side * 3.70, side * 4.0
        prof = [(half, 0), (-half, top), (-half, top + .90), (half, .90)]
        p.loft([[V(x, y, z) for z, y in prof] for x in (min(x0, x1), max(x0, x1))], 'primary',
               cap_start=True, cap_end=True)
        a, b = on_ramp(side * 3.69, 0, .55), on_ramp(side * 3.69, 1, .55)
        n = V(-side, 0, 0)
        u = (b - a).normalized()
        w = n.cross(u).normalized() * .03
        ids = [p.vert(a - w), p.vert(b - w), p.vert(b + w), p.vert(a + w)]
        p.face(ids, 'eye', ao=.2, toward=n)
        # Pier ribs show on the outside of the wedge.
        for z in (-3.5, 0, 3.5):
            t = (half - z) / (2 * half)
            quad(p, (side * 4.001, top * t / 2, z), (0, 0, -side), Y, .30, top * t, 'metal', ao=-.04)
    # Lane dashes, a median, and lit chevrons run up the slope.
    for x in (-1.9, 1.9):
        for t0 in (.08, .38, .68):
            a, b = on_ramp(x, t0), on_ramp(x, t0 + .14)
            w = X * .05
            p.face([p.vert(a - w), p.vert(a + w), p.vert(b + w), p.vert(b - w)], 'hair', ao=.2, toward=normal)
    for x in (-.10, .10):
        a, b = on_ramp(x, 0), on_ramp(x, 1)
        w = X * .04
        p.face([p.vert(a - w), p.vert(a + w), p.vert(b + w), p.vert(b - w)], 'accent', ao=.1, toward=normal)
    # Subtle expansion joints cross the deck without creating harsh black horizontal slashes.
    for t in (.22, .50, .78):
        a, b = on_ramp(-3.70, t, .005), on_ramp(3.70, t, .005)
        d = slope * .026
        p.face([p.vert(a - d), p.vert(b - d), p.vert(b + d), p.vert(a + d)], 'secondary', ao=.06, toward=normal)
    for side in (-1, 1):
        for z0, z1 in ((-5.6, -3.8), (-3.2, -.3), (.3, 3.2)):
            t0, t1 = (half - z0) / (2 * half), (half - z1) / (2 * half)
            ids = [p.vert(V(side * 4.002, .25, z0)), p.vert(V(side * 4.002, .25, z1)),
                   p.vert(V(side * 4.002, max(.30, top * t1 - .25), z1)), p.vert(V(side * 4.002, top * t0 - .25, z0))]
            p.face(ids, 'hair', ao=-.1, toward=V(side, 0, 0))
        # Hazard chevrons on the inner parapet face at the foot of the ramp.
        for k in range(4):
            z = half - .4 - k * .55
            ids = [p.vert(V(side * 3.699, .20, z)), p.vert(V(side * 3.699, .20, z - .25)),
                   p.vert(V(side * 3.699, .80, z - .55)), p.vert(V(side * 3.699, .80, z - .30))]
            p.face(ids, 'accent', ao=.1, toward=V(-side, 0, 0))
    for t in (.25, .55, .85):
        for x in (-2.85, 2.85):
            tip, l, r = on_ramp(x, t + .05, .008), on_ramp(x - .45, t, .008), on_ramp(x + .45, t, .008)
            p.face([p.vert(l), p.vert(r), p.vert(tip)], 'eye', ao=.25, toward=normal)


# ---- Landmarks and non-orthogonal blocks ------------------------------------------

def prism_mass(p, outline, y0, y1, role, ao=0.0):
    """Extrude a convex outline of (x, z) points between two heights."""
    rings = [[V(x, y, z) for x, z in outline] for y in (y0, y1)]
    p.loft(rings, role, cap_start=y0 > 0, cap_end=True, ao=ao)


def outline_band(p, outline, y, height, grow, role, ao=0.0):
    c = V(sum(x for x, _ in outline) / len(outline), 0, sum(z for _, z in outline) / len(outline))
    pts = [V(x, 0, z) for x, z in outline]
    grown = [(c + (q - c) * 1.0 + (q - c).normalized() * grow) for q in pts]
    rings = [[V(q.x, h, q.z) for q in grown] for h in (y, y + height)]
    p.loft(rings, role, cap_start=True, cap_end=True, ao=ao)


def face_strip(p, a, b, y0, y1, out, role, ao=0.0):
    """A flat quad on a wall segment from point a to point b (x, z), pushed out by `out`."""
    a, b = V(a[0], 0, a[1]), V(b[0], 0, b[1])
    d = (b - a).normalized()
    n = V(d.z, 0, -d.x)
    a2, b2 = a + n * out, b + n * out
    ids = [p.vert(V(a2.x, y0, a2.z)), p.vert(V(b2.x, y0, b2.z)), p.vert(V(b2.x, y1, b2.z)), p.vert(V(a2.x, y1, a2.z))]
    p.face(ids, role, ao=ao, toward=n)


def corner_block(p, outline, glazed, storeys=3, storey=2.80):
    """A corner block. `glazed` lists the outline edges that face the street."""
    top = storeys * storey
    prism_mass(p, outline, 0, top, 'primary')
    for k in range(1, storeys):
        outline_band(p, outline, k * storey - .08, .16, .06, 'secondary')
    outline_band(p, outline, top, .30, .08, 'secondary')
    for i in glazed:
        a, b = outline[i], outline[(i + 1) % len(outline)]
        length = (V(b[0], 0, b[1]) - V(a[0], 0, a[1])).length
        inset_t = min(.18, .3 / max(length, .3))
        a2 = (a[0] + (b[0] - a[0]) * inset_t, a[1] + (b[1] - a[1]) * inset_t)
        b2 = (b[0] - (b[0] - a[0]) * inset_t, b[1] - (b[1] - a[1]) * inset_t)
        face_strip(p, a2, b2, .30, 2.30, .01, 'hair')
        face_strip(p, a2, b2, 2.36, 2.46, .02, 'eye', .2)
        for k in range(1, storeys):
            face_strip(p, a2, b2, k * storey + .55, k * storey + 1.95, .01, 'hair')
            face_strip(p, (a2[0] * .6 + b2[0] * .4, a2[1] * .6 + b2[1] * .4),
                       (a2[0] * .4 + b2[0] * .6, a2[1] * .4 + b2[1] * .6),
                       k * storey + .80, k * storey + 1.70, .02, 'skin' if k % 2 else 'eye', .15)


@asset('corner_chamfer', 'Chamfered Corner Block')
def corner_chamfer(p):
    outline = [(-2, -2), (2, -2), (2, .35), (.35, 2), (-2, 2)]
    corner_block(p, outline, glazed=(1, 2, 3))
    # The cut corner holds the entry canopy and a vertical sign.
    d = V(-1, 0, 1).normalized()
    n = V(1, 0, 1).normalized()
    mid = V(1.175, 0, 1.175)
    box(p, mid + n * .45 + Y * 2.62, (2.20, .10, .90), 'secondary', right=d)
    box(p, mid + n * .86 + Y * 2.55, (2.20, .06, .06), 'eye', right=d)
    box(p, mid + n * .30 + Y * 5.40, (.16, 3.60, .70), 'secondary', right=d)
    for side in (-1, 1):
        box(p, mid + n * .30 + d * (side * .09) + Y * 5.40, (.03, 3.40, .56), 'accent', right=d)


@asset('corner_round', 'Curved Corner Block')
def corner_round(p):
    arc = [(2 * cos(a), 2 * sin(a)) for a in (pi * i / 10 for i in range(6))]
    outline = [(-2, -2), (2, -2)] + arc + [(-2, 2)]
    corner_block(p, outline, glazed=(2, 3, 4, 5, 6))
    # A lit crown ring follows the curve. A drum sign sits on the roof.
    for i in range(5):
        a0, a1 = pi * i / 10, pi * (i + 1) / 10
        face_strip(p, (2 * cos(a0), 2 * sin(a0)), (2 * cos(a1), 2 * sin(a1)), 8.05, 8.18, .10, 'eye', .2)
    spindle(p, .9, .9, [(.70, 8.70), (.70, 9.90), (.74, 10.0)], 'secondary', 8)
    spindle(p, .9, .9, [(.72, 9.00), (.72, 9.60)], 'accent', 8)
    rod(p, (.9, 10.0, .9), (.9, 10.9, .9), .03, 'metal', 4)


@asset('cantilever_mega', 'Cantilevered Megastructure')
def cantilever_mega(p):
    # A tall core carries a hammerhead block that cantilevers 6 m each side.
    # A road tunnel 6.2 m wide and 2.6 m tall runs into the foot of the core.
    T, TH, TD = 3.1, 2.6, 6.6
    box(p, (0, 12.3, 0), (10, 19.4, 8), 'primary')
    for side in (-1, 1):
        box(p, (side * (T + 5) / 2, TH / 2, 0), (5 - T, TH, 8), 'primary')
    box(p, (0, TH / 2, 4 - TD - .10), (2 * T, TH, .20), 'hair')
    box(p, (0, .005, 4 - TD / 2), (2 * T, .01, TD), 'secondary')
    # Inside: ribbed walls, ceiling light bars that recede, lane marks, and a lit turn sign.
    for k in range(4):
        z = 3.4 - k * 1.7
        for side in (-1, 1):
            box(p, (side * (T - .08), TH / 2, z), (.16, TH, .22), 'secondary')
        quad(p, (0, TH - .01, z - .55), X, Z, 2 * T - .8, .14, 'eye', ao=.25)
    for x in (-1.0, 1.0):
        for k in range(3):
            z = 3.2 - k * 2.1
            quad(p, (x, .012, z), X, -Z, .10, 1.0, 'hair' if x < 0 else 'accent', ao=.15)
    # The tunnel end turns: a dark end wall with lit chevrons and a lane signal reads as a bend.
    quad(p, (0, TH / 2, 4 - TD + .003), X, Y, 2 * T - .2, TH - .1, 'secondary', ao=-.15)
    for k in range(4):
        x = -1.9 + k * .7
        ids = [p.vert(V(x, 1.05, 4 - TD + .006)), p.vert(V(x + .22, 1.05, 4 - TD + .006)),
               p.vert(V(x + .52, 1.40, 4 - TD + .006)), p.vert(V(x + .30, 1.40, 4 - TD + .006))]
        p.face(ids, 'eye', ao=.25, toward=Z)
        ids = [p.vert(V(x + .30, 1.40, 4 - TD + .006)), p.vert(V(x + .52, 1.40, 4 - TD + .006)),
               p.vert(V(x + .22, 1.75, 4 - TD + .006)), p.vert(V(x, 1.75, 4 - TD + .006))]
        p.face(ids, 'eye', ao=.25, toward=Z)
    quad(p, (2.3, 2.15, 4 - TD + .006), X, Y, .70, .22, 'accent', ao=.2)
    # A chamfered portal frame with hazard chevrons rings the mouth.
    box(p, (0, TH + .22, 4.10), (2 * T + .80, .44, .20), 'secondary')
    for side in (-1, 1):
        box(p, (side * (T + .20), TH / 2, 4.10), (.40, TH, .20), 'secondary')
        for k in range(3):
            quad(p, (side * (T + .20), .40 + k * .70, 4.201), X, Y, .30, .22, 'skin' if k % 2 else 'accent', ao=.1)
    quad(p, (0, TH + .22, 4.201), X, Y, 2 * T, .12, 'eye', ao=.2)
    box(p, (0, 14.4, .2), (22, 4.4, 6.4), 'secondary')
    box(p, (0, 12.05, .2), (21.6, .30, 6.0), 'primary')
    for side in (-1, 1):
        for z in (-2.4, 2.8):
            rod(p, (side * 5, 6.4, z), (side * 10.4, 12.2, z), .26, 'metal', 4)
        quad(p, (side * 8.2, 11.899, .2), X, -Z if side > 0 else -Z, 5.0, .30, 'eye', ao=.25)
    window_grid(p, (0, 0, 3.401), X, 21.6, 12.5, 16.3, 2, 8, lit=((0, 1), (1, 3), (0, 5), (1, 6), (0, 7)))
    window_grid(p, (0, 0, 4.001), X, 9.4, 7.6, 11.6, 2, 4, lit=((0, 0), (1, 2)))
    window_grid(p, (0, 0, 4.001), X, 9.4, 16.8, 21.6, 2, 4, lit=((0, 3), (1, 1)))
    # The elevated road enters a lit portal at deck height.
    quad(p, (0, 4.50, 4.002), X, Y, 7.4, 3.40, 'hair', ao=-.15)
    for x in (-3.80, 3.80):
        box(p, (x, 4.50, 4.08), (.20, 3.60, .16), 'eye', ao=.2)
    box(p, (0, 6.30, 4.08), (7.80, .20, .16), 'eye', ao=.2)
    box(p, (0, 6.95, 4.15), (5.0, .90, .30), 'secondary')
    quad(p, (0, 6.95, 4.302), X, Y, 4.6, .56, 'accent', ao=.2)
    # Lit shop bays flank the tunnel mouth.
    for x in (-4.25, 4.25):
        quad(p, (x, 1.10, 4.002), X, Y, 1.10, 1.50, 'hair', ao=-.1)
        quad(p, (x, 1.98, 4.004), X, Y, 1.00, .16, 'skin' if x < 0 else 'eye', ao=.2)
    box(p, (0, 22.4, 0), (6, .8, 4), 'secondary')
    rod(p, (2.2, 22.8, 0), (2.2, 26.0, 0), .08, 'metal', 4)
    box(p, (2.2, 26.0, 0), (.24, .24, .24), 'accent')


@asset('helipad_tower', 'Rooftop Helipad Tower')
def helipad_tower(p):
    outline = [(-3, -3), (3, -3), (3, 1.6), (1.6, 3), (-3, 3)]
    prism_mass(p, outline, 0, 16, 'primary')
    for y in (5.6, 11.2):
        outline_band(p, outline, y - .1, .2, .08, 'secondary')
    window_grid(p, (-.70, 0, 3.001), X, 4.40, .6, 15.4, 5, 3, lit=((0, 1), (2, 0), (3, 2), (4, 1)))
    window_grid(p, (3.001, 0, -.70), -Z, 4.40, .6, 15.4, 5, 3, lit=((1, 1), (2, 2), (4, 0)))
    # The pad overhangs the roof on a ring of struts.
    pad = [(3.6 * cos(a), 3.6 * sin(a)) for a in (2 * pi * i / 8 + pi / 8 for i in range(8))]
    prism_mass(p, pad, 16.6, 16.9, 'secondary')
    for x, z in ((-2.4, -2.4), (2.4, -2.4), (2.4, 1.4), (-2.4, 2.4)):
        rod(p, (x * .7, 15.0, z * .7), (x, 16.62, z), .10, 'metal', 4)
    box(p, (0, 16.3, 0), (4.0, .6, 4.0), 'secondary')
    # The H mark, a lit edge ring, and a beacon mast.
    for x in (-.55, .55):
        quad(p, (x, 16.905, 0), X, -Z, .24, 1.80, 'skin', ao=.2)
    quad(p, (0, 16.905, 0), X, -Z, .90, .24, 'skin', ao=.2)
    for i in range(8):
        a0, a1 = 2 * pi * i / 8 + pi / 8, 2 * pi * (i + 1) / 8 + pi / 8
        face_strip(p, (3.6 * cos(a0), 3.6 * sin(a0)), (3.6 * cos(a1), 3.6 * sin(a1)), 16.62, 16.84, .01, 'eye', .2)
    rod(p, (-2.2, 16.9, -2.2), (-2.2, 18.6, -2.2), .04, 'metal', 4)
    box(p, (-2.2, 18.65, -2.2), (.18, .18, .18), 'accent')


@asset('sky_lift', 'Glass Sky Lift Tower')
def sky_lift(p):
    h = 8.6
    for x in (-1.15, 1.15):
        for z in (-1.15, 1.15):
            box(p, (x, h / 2, z), (.16, h, .16), 'metal')
    for y in (.07, DECK, 2 * DECK):
        for side in (-1, 1):
            box(p, (0, y, side * 1.15), (2.46, .14, .16), 'primary')
            box(p, (side * 1.15, y, 0), (.16, .14, 2.14), 'primary')
    # Tinted panes close the back and both sides. Each storey has a lit band.
    for lo in (.20, DECK + .14, 2 * DECK + .14):
        hi = lo + 2.50
        for side in (-1, 1):
            box(p, (side * 1.15, (lo + hi) / 2, -.05), (.03, hi - lo, 2.0), 'hair', cap_start=False, cap_end=False)
        box(p, (0, (lo + hi) / 2, -1.15), (2.14, hi - lo, .03), 'hair', cap_start=False, cap_end=False)
    for y in (DECK - .10, 2 * DECK - .10):
        box(p, (0, y, 1.20), (2.30, .06, .06), 'eye', ao=.2)
    # The cab waits at the street with its doors open.
    box(p, (0, .03, -.05), (2.0, .06, 1.90), 'secondary')
    for x in (-.97, .97):
        box(p, (x, 1.20, -.05), (.06, 2.30, 1.90), 'skin')
    box(p, (0, 1.20, -.97), (2.0, 2.30, .06), 'skin')
    box(p, (0, 2.38, -.05), (2.06, .12, 1.96), 'secondary')
    quad(p, (0, 2.319, -.05), X, Z, 1.40, 1.20, 'eye', ao=.25)
    box(p, (0, 1.00, -.92), (1.70, .05, .06), 'metal')
    for x in (-.70, .70):
        box(p, (x, 1.20, .88), (.50, 2.24, .05), 'skin')
    # The motor room and a lit glyph crown the shaft.
    box(p, (0, h + .45, 0), (2.60, .90, 2.60), 'secondary')
    quad(p, (0, h + .45, 1.301), X, Y, 1.60, .40, 'accent', ao=.2)
    # The call panel stands beside the east post, clear of the door.
    box(p, (1.15, .70, 1.30), (.16, 1.0, .12), 'secondary')
    quad(p, (1.15, .95, 1.361), X, Y, .10, .14, 'eye', ao=.25)


@asset('atrium_lobby', 'Atrium Glass Lobby')
def atrium(p):
    H = 6.0
    box(p, (0, .05, 0), (8, .10, 6), 'secondary')
    flat(p, ellipse(0, .4, 1.3, 1.0, .106, 10, wobble=0), 'eye', .2)
    flat(p, ellipse(0, .4, 1.0, .75, .108, 10, wobble=0), 'hair')
    box(p, (0, H / 2, -2.91), (8, H, .18), 'secondary')
    for x in (-3.91, 3.91):
        box(p, (x, H / 2, 0), (.18, H, 6), 'secondary')
        quad(p, (x * 1.0024, 3.9, -.4), (0, 0, 1) if x > 0 else (0, 0, -1), Y, 4.4, .5, 'hair')
    box(p, (0, H + .15, 0), (8.2, .30, 6.2), 'primary')
    box(p, (0, H + .32, -.40), (4.0, .10, 2.60), 'hair')
    # The bowed front: mullions, a lit transom, and a clear lower storey.
    bow = [(-4 + 8 * i / 6, 2.10 + .80 * sin(pi * i / 6)) for i in range(7)]
    for x, z in bow:
        box(p, (x, H / 2, z), (.14, H, .14), 'metal')
    # Each strip runs right to left, so its face looks out of the bow.
    for (x0, z0), (x1, z1) in zip(bow, bow[1:]):
        face_strip(p, (x1, z1), (x0, z0), 3.00, 3.22, .08, 'eye', .2)
        face_strip(p, (x1, z1), (x0, z0), 3.30, 5.70, 0, 'hair')
        face_strip(p, (x1, z1), (x0, z0), 5.70, H, .04, 'primary')
    # The mezzanine runs along the back wall at the upper floor.
    box(p, (0, 3.0, -2.30), (7.60, .20, 1.10), 'primary')
    box(p, (0, 3.55, -1.78), (7.60, .06, .06), 'metal')
    quad(p, (0, 3.30, -1.749), X, Y, 7.60, .40, 'skin')
    # A lit logo wall, two columns, and the reception desk.
    quad(p, (0, 4.60, -2.819), X, Y, 3.0, 1.40, 'accent', ao=.2)
    quad(p, (0, 4.60, -2.815), X, Y, 1.6, .50, 'eye', ao=.25)
    # Two columns carry the mezzanine edge.
    for x in (-3.1, 3.1):
        spindle(p, x, -1.75, [(.28, .10), (.22, .40), (.22, 2.90)], 'skin', 6)
    box(p, (0, .55, -1.20), (2.80, .90, .60), 'secondary', corner=.20)
    box(p, (0, 1.03, -1.20), (2.90, .06, .66), 'skin', corner=.22)
    quad(p, (0, .70, -.899), X, Y, 2.30, .10, 'eye', ao=.2)
    # Side wall panels carry lit seams inside the hall.
    for x in (-3.81, 3.81):
        for z in (-1.6, .4):
            quad(p, (x, 3.0, z), (0, 0, -1) if x < 0 else (0, 0, 1), Y, .06, 5.6, 'eye', ao=.2)


# ---- Vehicles -------------------------------------------------------------------------

def pads(p, half_x, zs, radius=.20):
    for x in (-half_x, half_x):
        for z in zs:
            spindle(p, x, z, [(radius * .7, 0), (radius, .08)], 'eye', 6)


def cruiser(p, length, width, cabin_h, rear_box=0.0):
    """A low hover hull with a cabin. The nose points to +Z."""
    pads(p, width * .32, (-length * .32, length * .32))
    box(p, (0, .14, 0), (width * .80, .12, length * .86), 'secondary')
    box(p, (0, .36, 0), (width, .44, length), 'primary', taper=(.94, .96), bevel=.05, corner=.16)
    # A side livery band and a lit sill line.
    for side in (-1, 1):
        quad(p, (side * width * .487, .40, 0), (0, 0, -side), Y, length * .80, .12, 'skin', ao=.15)
        box(p, (side * width * .51, .20, 0), (.05, .05, length * .70), 'eye', ao=.2)
    if rear_box:
        box(p, (0, .58 + rear_box / 2, -length * .14), (width * .92, rear_box, length * .56), 'primary', corner=.10)
        for side in (-1, 1):
            quad(p, (side * width * .461, .58 + rear_box * .55, -length * .14), (0, 0, -side), Y,
                 length * .40, rear_box * .30, 'skin', ao=.15)
        cabin_z, cabin_d = length * .26, length * .26
    else:
        cabin_z, cabin_d = -length * .06, length * .48
    rings = []
    for y, s, dz in ((.58, 1.0, 0), (.58 + cabin_h, .70, -.12)):
        w, d = width * .80 * s, cabin_d * s
        rings.append([V(sx * w / 2, y, cabin_z + dz + sz * d / 2) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    p.loft(rings, 'hair', cap_end=True)
    box(p, (0, .44, length / 2 - .01), (width * .70, .07, .04), 'skin', ao=.25)
    box(p, (0, .46, -length / 2 + .01), (width * .84, .08, .04), 'accent', ao=.2)
    return .58 + cabin_h


def light_bar(p, y, z, width):
    box(p, (0, y + .03, z), (width, .06, .30), 'metal')
    box(p, (-width / 4, y + .12, z), (width / 2 - .02, .12, .26), 'accent', ao=.25)
    box(p, (width / 4, y + .12, z), (width / 2 - .02, .12, .26), 'eye', ao=.25)


@asset('police_cruiser', 'Patrol Hover Cruiser')
def police(p):
    L, W = 4.46, 1.94
    # Four armored hover thruster pods with intake louvers, wheel-arch shrouds, and glowing bottom rings.
    for x in (-.82, .82):
        for z in (-1.42, 1.42):
            box(p, (x, .20, z), (.36, .24, .88), 'metal', corner=.07)
            box(p, (x, .36, z), (.40, .14, .94), 'secondary', corner=.06)
            quad(p, (x, .079, z), X, Z, .26, .74, 'eye', ao=.25)
            quad(p, (x, .22, z + .441), X, Y, .22, .10, 'eye', ao=.25)
            for k in range(3):
                box(p, (x + (.19 if x > 0 else -.19), .22, z - .20 + k * .20), (.02, .12, .05), 'secondary')
    box(p, (0, .36, 0), (1.64, .14, 4.18), 'secondary')
    box(p, (0, .58, 0), (W, .38, L), 'primary', taper=(.94, .96), bevel=.05, corner=.18)
    box(p, (0, .81, 1.48), (1.70, .11, 1.36), 'primary', up=V(0, 1, .18).normalized(), corner=.08)
    for k in range(4):
        box(p, (0, .86 - k * .025, 1.15 + k * .18), (.86, .025, .06), 'secondary')
    # Multi-tier armored glass cabin with white roof, dark pillars, and interior console silhouette.
    rings = []
    for y, w, d, z in ((.76, 1.66, 2.16, -.25), (1.02, 1.48, 1.74, -.32), (1.26, 1.28, 1.34, -.40)):
        rings.append([V(sx * w / 2, y, z + sz * d / 2) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    p.loft(rings, 'hair')
    box(p, (0, 1.29, -.40), (1.32, .06, 1.38), 'skin', corner=.04)
    for sx in (-1, 1):
        rod(p, (sx * .82, .78, .80), (sx * .64, 1.26, .26), .038, 'secondary', 5)
        rod(p, (sx * .82, .78, -.25), (sx * .65, 1.26, -.40), .038, 'secondary', 5)
        rod(p, (sx * .82, .78, -1.30), (sx * .64, 1.26, -1.06), .038, 'secondary', 5)
        box(p, (sx * .98, .90, .62), (.14, .09, .14), 'secondary', corner=.02)
    # Armored multi-lens rooftop lightbar housing with red/blue segments + side alley lamps.
    box(p, (0, 1.35, -.30), (1.24, .07, .38), 'metal', corner=.03)
    for x, role in ((-.46, 'accent'), (-.19, 'accent'), (.19, 'eye'), (.46, 'eye')):
        box(p, (x, 1.45, -.30), (.24, .13, .30), role, ao=.25, corner=.02)
    box(p, (0, 1.43, -.30), (.10, .10, .24), 'skin', ao=.25)
    # Livery: white door panels, red/blue stripes, door seams, crest, and armored side skirts.
    for side in (-1, 1):
        x = side * (W * .47 + .001)
        n = (0, 0, -side)
        quad(p, (x, .62, -.20), n, Y, 2.14, .28, 'skin', ao=.1)
        quad(p, (x * 1.001, .45, 0), n, Y, 3.86, .055, 'accent', ao=.2)
        quad(p, (x * 1.001, .40, 0), n, Y, 3.86, .035, 'eye', ao=.2)
        for z in (.85, -.25, -1.25):
            quad(p, (x * 1.002, .60, z), n, Y, .025, .36, 'secondary')
        quad(p, (x * 1.002, .62, .30), n, Y, .28, .22, 'secondary')
        quad(p, (x * 1.003, .62, .30), n, Y, .16, .12, 'accent', ao=.2)
        box(p, (side * 1.01, .36, 0), (.06, .06, 3.50), 'eye', ao=.2)
    # Heavy tubular push-bar with siren pods, slatted front grille, headlights, and rear exhaust thrusters.
    for x in (-.58, .58):
        box(p, (x, .56, 2.30), (.09, .44, .12), 'metal', corner=.02)
        quad(p, (x * 1.24, .65, 2.215), X, Y, .34, .09, 'skin', ao=.25)
        quad(p, (x * 1.24, .60, -2.225), -X, Y, .38, .11, 'accent', ao=.25)
        p.prism(V(x * .72, .42, -2.14), V(x * .72, .42, -2.36), .14, .16, 8, 'metal', up=Y)
        quad(p, (x * .72, .42, -2.362), -X, Y, .20, .20, 'eye', ao=.25)
    for y in (.46, .68):
        box(p, (0, y, 2.31), (1.28, .07, .09), 'metal')
    for k in range(3):
        box(p, (0, .48 + k * .065, 2.22), (.82, .025, .04), 'secondary')
    quad(p, (0, .61, -2.225), -X, Y, .54, .10, 'eye', ao=.2)
    # Rear louvered engine deck & spoiler bar.
    for k in range(4):
        box(p, (0, .82 - k * .02, -1.32 - k * .18), (1.16, .035, .09), 'metal', up=V(0, 1, .3).normalized())
    box(p, (0, .84, -2.06), (1.66, .06, .22), 'secondary')
    # Spotlight turret and twin comms antennas.
    spindle(p, .74, .72, [(.07, .96), (.07, 1.06)], 'metal', 6)
    box(p, (.74, 1.08, .74), (.12, .12, .18), 'skin', ao=.2, corner=.02)
    for x in (-.42, .42):
        rod(p, (x, 1.32, -.96), (x, 1.88, -1.08), .012, 'metal', 4)


@asset('medic_cruiser', 'Medic Hover Cruiser')
def medic(p):
    cruiser(p, 4.80, 2.0, .44, rear_box=1.30)
    light_bar(p, .58 + 1.30, -.40, 1.40)
    for side in (-1, 1):
        x = side * 1.0
        quad(p, (x * .924, 1.30, -.70), (0, 0, -side), Y, .50, .14, 'accent', ao=.2)
        quad(p, (x * .925, 1.30, -.70), (0, 0, -side), Y, .14, .50, 'accent', ao=.2)
    quad(p, (0, 1.30, -2.399), -X, Y, 1.40, .90, 'skin', ao=.1)


@asset('cargo_hauler', 'Heavy Cargo Hauler')
def hauler(p):
    pads(p, .95, (-3.6, -1.8, 3.3), .26)
    box(p, (0, .30, 0), (2.30, .34, 9.6), 'secondary')
    # The cab-over front with a wrapped windscreen and a lit grille.
    box(p, (0, 1.55, 3.85), (2.50, 2.20, 1.90), 'primary', corner=.18)
    box(p, (0, 2.12, 4.79), (2.20, .80, .06), 'hair', up=V(0, 1, .25).normalized())
    box(p, (0, 1.02, 4.81), (1.80, .50, .04), 'metal')
    for y in (.92, 1.10):
        box(p, (0, y, 4.84), (1.60, .04, .02), 'eye', ao=.2)
    for x in (-1.0, 1.0):
        box(p, (x, .82, 4.82), (.30, .14, .04), 'skin', ao=.25)
    light_bar(p, 2.65, 3.90, 1.80)
    for side in (-1, 1):
        quad(p, (side * 1.251, 2.0, 4.2), (0, 0, -side), Y, .90, .70, 'hair')
    # The container: ribbed walls, a logo panel, and lit corner lamps.
    box(p, (0, 2.10, -1.05), (2.56, 2.90, 7.30), 'skin')
    for z in (-4.3, -3.0, -1.7, -.4, .9, 2.2):
        for side in (-1, 1):
            box(p, (side * 1.30, 2.10, z), (.06, 2.84, .14), 'secondary')
    for side in (-1, 1):
        quad(p, (side * 1.335, 2.30, -1.05), (0, 0, -side), Y, 3.0, 1.20, 'accent', ao=.15)
        quad(p, (side * 1.336, 2.30, -1.05), (0, 0, -side), Y, 1.6, .30, 'eye', ao=.2)
    quad(p, (0, 2.10, -4.701), -X, Y, 2.30, 2.70, 'secondary')
    for x in (-1.10, 1.10):
        box(p, (x, 3.50, -4.68), (.18, .14, .06), 'accent', ao=.25)


@asset('hover_bike', 'Neon Hover Bike')
def hover_bike(p):
    # Two hover rings sit under the frame. Struts join them to the body.
    for z in (-.80, .80):
        spindle(p, 0, z, [(.20, .16), (.27, .24), (.22, .32)], 'secondary', 8)
        spindle(p, 0, z, [(.16, .10), (.21, .16)], 'eye', 8)
        for x in (-.10, .10):
            rod(p, (x, .30, z), (x * .8, .50, z * .85), .025, 'metal', 4)
    p.tube([V(0, .40, -1.05), V(0, .52, -.40), V(0, .58, .30), V(0, .62, .95)],
           [(.16, .10), (.22, .16), (.22, .16), (.12, .10)], 6, 'primary', cap_start=True, cap_end=True)
    box(p, (0, .70, -.30), (.30, .10, .62), 'secondary')
    box(p, (0, .86, .62), (.40, .30, .40), 'primary', taper=(.7, .7), up=V(0, 1, -.6).normalized())
    box(p, (0, 1.02, .52), (.30, .16, .04), 'hair', up=V(0, 1, -.9).normalized())
    rod(p, (0, .80, .55), (0, 1.02, .42), .03, 'metal', 4)
    box(p, (0, 1.03, .42), (.70, .04, .05), 'metal')
    for side in (-1, 1):
        quad(p, (side * .221, .54, .0), (0, 0, -side), Y, .90, .05, 'accent', ao=.2)
    box(p, (0, .52, -1.06), (.26, .08, .04), 'accent', ao=.2)
    box(p, (0, .64, .99), (.14, .06, .04), 'skin', ao=.25)


# ---- Street tech ------------------------------------------------------------------------

@asset('vending_bank', 'Vending Machine Bank')
def vending_bank(p):
    for i, (x, header) in enumerate(((-1.04, 'accent'), (0, 'eye'), (1.04, 'skin'))):
        box(p, (x, 1.0, 0), (1.0, 2.0, .80), 'secondary')
        box(p, (x, 1.90, .03), (1.02, .26, .84), header, ao=.2)
        # The window shows three lit rows of drinks.
        quad(p, (x - .12, 1.12, .401), X, Y, .64, 1.0, 'hair')
        for r, y in enumerate((.78, 1.10, 1.42)):
            quad(p, (x - .12, y - .13, .403), X, Y, .60, .03, 'eye', ao=.2)
            for k in range(4):
                quad(p, (x - .34 + k * .15, y, .404), X, Y, .08, .20, ('accent', 'skin', 'primary', 'accent')[(k + r + i) % 4], ao=.1)
        quad(p, (x + .33, 1.18, .401), X, Y, .16, .40, 'metal')
        quad(p, (x + .33, 1.48, .402), X, Y, .14, .10, 'eye', ao=.2)
        box(p, (x - .10, .30, .40), (.66, .20, .06), 'metal')
    box(p, (0, .04, .10), (3.20, .08, 1.0), 'primary')


@asset('holo_menu', 'Holographic Menu Board')
def holo_menu(p):
    spindle(p, 0, 0, [(.30, 0), (.30, .10), (.12, .16), (.08, 1.10)], 'secondary', 6)
    spindle(p, 0, 0, [(.20, 1.10), (.20, 1.18)], 'eye', 6)
    for i, (y, tilt, w) in enumerate(((1.55, .10, 1.10), (2.05, .02, 1.30), (2.50, -.08, 1.00))):
        up = V(0, 1, tilt).normalized()
        c = V(0, y, .02 * i)
        p.plate(c, Z, up, w + .06, .42, .01, 'hair', shrink=.97, back=True)
        for k, (dx, ww) in enumerate(((-.20, w * .50), (.0, w * .64), (-.10, w * .40))):
            p.plate(c + up * (.12 - k * .12) + X * dx + Z * .012, Z, up, ww, .05, .004, 'eye' if k != 1 else 'accent',
                    shrink=1.0)
        p.plate(c + X * (w * .38) + Z * .012, Z, up, .14, .14, .004, 'skin', shrink=1.0)
    rod(p, (0, 1.18, 0), (0, 2.75, 0), .015, 'eye', 4)


@asset('clinic_scanner', 'Clinic Diagnostic Scanner')
def clinic_scanner(p):
    # A sliding bed passes through a closed scan ring. Two feet join the ring to its plinth.
    box(p, (0, .30, .10), (.70, .60, 1.80), 'secondary', corner=.10)
    box(p, (0, .66, .18), (.62, .10, 1.60), 'skin')
    box(p, (0, .74, .82), (.46, .08, .26), 'skin')
    cy, cz = 1.08, -.40
    box(p, (0, .10, cz), (2.10, .20, .70), 'secondary')
    for x in (-.50, .50):
        box(p, (x, .36, cz), (.28, .32, .38), 'primary', corner=.04)
    with p.placed(Matrix.Translation(V(0, cy, cz)) @ Matrix.Rotation(pi / 2, 4, 'X')):
        p.lathe([(.62, -.18), (.80, -.18), (.83, 0), (.80, .18), (.62, .18), (.62, -.18)], 12, 'primary')
    ring = [V(.71 * cos(2 * pi * i / 12), cy + .71 * sin(2 * pi * i / 12), cz + .19) for i in range(13)]
    p.tube(ring, [.035] * 13, 3, 'eye', up=Z, ao=.25)
    box(p, (0, cy + .72, cz + .18), (.36, .12, .04), 'accent', ao=.2)
    # The control pedestal with a framed angled terminal on a stand neck (zero desk clipping) and a monitor arm.
    box(p, (1.02, .48, .52), (.38, .96, .38), 'primary', corner=.04)
    box(p, (1.02, .98, .52), (.42, .04, .42), 'metal')
    box(p, (1.02, 1.05, .44), (.08, .10, .08), 'metal')
    box(p, (1.02, 1.20, .44), (.36, .24, .05), 'secondary', right=V(.86, 0, -.51).normalized())
    box(p, (1.035, 1.20, .465), (.30, .18, .02), 'eye', right=V(.86, 0, -.51).normalized(), ao=.2)
    rod(p, (-1.0, 0, -.60), (-1.0, 1.90, -.60), .04, 'metal', 4)
    rod(p, (-1.0, 1.90, -.60), (-.55, 1.80, -.35), .03, 'metal', 4)
    box(p, (-.50, 1.70, -.30), (.56, .36, .05), 'primary', right=V(1, 0, -1).normalized())
    box(p, (-.48, 1.70, -.28), (.48, .28, .02), 'eye', right=V(1, 0, -1).normalized(), ao=.2)
    spindle(p, -1.0, -.60, [(.26, 0), (.26, .06)], 'secondary', 6)


@asset('street_clutter', 'Street Clutter Scatter')
def clutter(p):
    # Bottles, cups, a can, flyers, and a flattened box lie at a kerb.
    for x, z, h, role in ((-.55, -.25, .30, 'hair'), (-.42, -.32, .24, 'accent'), (.38, .30, .28, 'hair')):
        spindle(p, x, z, [(.05, 0), (.05, h * .65), (.02, h * .82), (.02, h)], role, 5)
    p.tube([V(.10, .035, -.30), V(.36, .035, -.18)], [.035, .035], 5, 'eye', cap_start=True, cap_end=True)
    for x, z in ((-.10, .35), (.55, -.20)):
        spindle(p, x, z, [(.035, 0), (.05, .12), (.052, .13)], 'skin', 5)
    p.tube([V(-.80, .04, .10), V(-.66, .04, .20)], [.04, .04], 5, 'metal', cap_start=True, cap_end=True)
    for x, z, a, role in ((-.20, -.05, .3, 'skin'), (.15, .10, -.5, 'accent'), (-.65, .40, 1.1, 'skin'),
                          (.70, .35, .8, 'eye')):
        r, f = V(cos(a), 0, sin(a)) * .11, V(-sin(a), 0, cos(a)) * .15
        c = V(x, .004 + .001 * (role == 'eye'), z)
        flat(p, [c - r - f, c + r - f, c + r + f, c - r + f], role, .1)
    box(p, (.20, .02, -.55), (.62, .04, .44), 'primary', right=V(cos(.25), 0, sin(.25)))
    spindle(p, -.30, .55, [(.06, 0), (.12, .07), (.07, .13), (.02, .15)], 'skin', 5)
    spindle(p, .70, -.55, [(.05, 0), (.09, .06), (.04, .10)], 'hair', 5)


# ---- Ground light decals -----------------------------------------------------------------

def light_pool(p, rx, rz):
    """Wet-floor reflections of a sign: tapered streaks that run out from the -Z edge.

    The streaks are long in Z, so the light reads as a directional bounce from the sign above the
    -Z edge, not as a round spot. The value steps up a little toward the core (hair, accent, skin).
    """
    # Subtle dark wet-asphalt sheen pad + low kerb drain grate; soft radial StageHalos provide the neon reflection.
    box(p, (0, .004, -rz * .72), (min(rx * 1.1, 1.35), .008, .22), 'metal', ao=-.18)
    for k in range(5):
        gx = (-0.42 + k * 0.21) * min(rx, 1.2)
        box(p, (gx, .009, -rz * .72), (.04, .006, .16), 'secondary', ao=-.24)


@asset('glow_pool_magenta', 'Magenta Neon Light Pool')
def glow_magenta(p):
    light_pool(p, 1.70, 1.20)


@asset('glow_pool_cyan', 'Cyan Neon Light Pool')
def glow_cyan(p):
    light_pool(p, 1.60, 1.30)


@asset('glow_pool_amber', 'Amber Lamp Light Pool')
def glow_amber(p):
    light_pool(p, 1.40, 1.40)


@asset('edge_strip', 'Lit Kerb Edge Strip')
def edge_strip(p):
    box(p, (0, .02, 0), (4.0, .04, .16), 'metal')
    for i in range(4):
        x = -1.5 + i
        box(p, (x, .045, 0), (.92, .02, .08), 'eye' if i % 2 == 0 else 'accent', ao=.25)


@asset('puddle_neon', 'Neon-Lit Wet Puddles')
def puddle_neon(p):
    # Low-profile recessed dark storm drain + damp dark-asphalt patches (avoids bright blue/cyan sticker triangles).
    box(p, (0, .005, 0), (0.86, .010, 0.44), 'secondary', ao=-.22)
    for k in range(6):
        gx = -0.32 + k * 0.128
        box(p, (gx, .011, 0), (0.045, .008, 0.34), 'metal', ao=-.16)
    for cx, cz, rx, rz, seed in ((-.75, -.28, .48, .32, 0), (.68, .30, .54, .34, 1)):
        flat(p, ellipse(cx, cz, rx, rz, .002, 10, seed=seed * 1.7, wobble=.22), 'secondary', ao=-.20)


# ---- Planting ------------------------------------------------------------------------------

def bio_tree(p, x, z, base_y, height):
    """Synty 03.png gnarled cyber cherry-blossom holo-tree: branching dark metallic trunk,
    root buttresses, layered multi-size faceted holographic blossom clouds, and hanging petal wisps."""
    s = height / 3.0
    trunk = [V(x, base_y, z), V(x + .14 * s, base_y + .72 * s, z - .05 * s),
             V(x - .08 * s, base_y + 1.48 * s, z + .08 * s), V(x + .06 * s, base_y + 2.22 * s, z - .04 * s),
             V(x + .02 * s, base_y + 2.68 * s, z)]
    p.tube(trunk, [.16 * s, .12 * s, .095 * s, .068 * s, .042 * s], 6, 'metal', up=Z, cap_end=True)
    # Flared metallic root buttresses gripping the planter soil.
    for k in range(4):
        ang = k * pi / 2 + .35
        r0 = V(x + .34 * s * cos(ang), base_y, z + .34 * s * sin(ang))
        rm = V(x + .18 * s * cos(ang), base_y + .28 * s, z + .18 * s * sin(ang))
        p.tube([r0, rm, trunk[1]], [.055 * s, .042 * s, .035 * s], 4, 'metal', up=Z)
    # Six graceful sweeping primary branches + secondary forks.
    boughs = (
        (trunk[2], V(x + .44 * s, base_y + 1.88 * s, z + .20 * s), V(x + .86 * s, base_y + 2.34 * s, z + .36 * s)),
        (trunk[2], V(x - .42 * s, base_y + 1.80 * s, z - .18 * s), V(x - .84 * s, base_y + 2.26 * s, z - .34 * s)),
        (trunk[3], V(x + .18 * s, base_y + 2.48 * s, z - .38 * s), V(x + .30 * s, base_y + 2.86 * s, z - .72 * s)),
        (trunk[3], V(x - .20 * s, base_y + 2.42 * s, z + .40 * s), V(x - .34 * s, base_y + 2.76 * s, z + .74 * s)),
        (trunk[3], V(x + .42 * s, base_y + 2.60 * s, z - .16 * s), V(x + .72 * s, base_y + 2.94 * s, z - .26 * s)),
        (trunk[4], V(x - .36 * s, base_y + 2.76 * s, z + .14 * s), V(x - .62 * s, base_y + 3.06 * s, z + .26 * s)),
    )
    for b0, bm, b1 in boughs:
        p.tube([b0, bm, b1], [.058 * s, .038 * s, .022 * s], 5, 'metal', up=Z, cap_end=True)
    # Delicate multi-tiered Synty 03.png holographic cherry-blossom sprays (finer varied clusters, zero chunky boulders).
    clusters = [
        ((x + .04 * s, base_y + 2.98 * s, z), .24 * s, 4),
        ((boughs[0][2].x, boughs[0][2].y + .10 * s, boughs[0][2].z), .22 * s, 4),
        ((boughs[0][1].x + .12 * s, boughs[0][1].y + .22 * s, boughs[0][1].z), .17 * s, 3),
        ((boughs[1][2].x, boughs[1][2].y + .10 * s, boughs[1][2].z), .22 * s, 4),
        ((boughs[1][1].x - .12 * s, boughs[1][1].y + .22 * s, boughs[1][1].z), .17 * s, 3),
        ((boughs[2][2].x, boughs[2][2].y + .09 * s, boughs[2][2].z), .20 * s, 3),
        ((boughs[3][2].x, boughs[3][2].y + .09 * s, boughs[3][2].z), .20 * s, 3),
        ((boughs[4][2].x, boughs[4][2].y + .10 * s, boughs[4][2].z), .21 * s, 3),
        ((boughs[5][2].x, boughs[5][2].y + .10 * s, boughs[5][2].z), .19 * s, 3),
    ]
    crystal_canopy(p, clusters, glow='accent', shade='eye')
    # Delicate hanging holographic lantern drops + drifting blossom shards.
    for dx, dz, dy in ((.58, .26, 2.02), (-.58, -.24, 1.94), (.22, -.52, 2.42)):
        rod(p, (x + dx * s, base_y + (dy + .26) * s, z + dz * s),
            (x + dx * s, base_y + dy * s + .06 * s, z + dz * s), .008, 'metal', 3)
        spindle(p, x + dx * s, z + dz * s,
                [(.02 * s, base_y + (dy - .10) * s), (.06 * s, base_y + dy * s), (.02 * s, base_y + (dy + .08) * s)],
                'eye', 6)


@asset('bio_planter', 'Bio-Lit Tree Planter')
def bio_planter(p):
    spindle(p, 0, 0, [(.95, 0), (.95, .52), (.86, .60), (.80, .60)], 'primary', 8)
    spindle(p, 0, 0, [(.96, .44), (.96, .50)], 'eye', 8)
    flat(p, [(.80 * cos(2 * pi * i / 8 + pi / 8), .56, .80 * sin(2 * pi * i / 8 + pi / 8)) for i in range(8)], 'secondary')
    bio_tree(p, 0, 0, .56, 3.0)


# ---- Interior sets --------------------------------------------------------------------------

def stool(p, x, z, h=.72):
    spindle(p, x, z, [(.20, 0), (.20, .03), (.04, .06), (.04, h - .06)], 'metal', 6)
    spindle(p, x, z, [(.18, h - .07), (.19, h + .04)], 'accent', 6)


def bowl_set(p, x, y, z, role='skin'):
    spindle(p, x, z, [(.05, y), (.12, y + .08)], role, 6)
    flat(p, [(x + .10 * cos(2 * pi * i / 6 + pi / 6), y + .065, z + .10 * sin(2 * pi * i / 6 + pi / 6)) for i in range(6)],
         'accent')
    rod(p, (x - .02, y + .07, z + .02), (x + .14, y + .14, z - .12), .007, 'metal', 3)


@asset('noodle_bar_set', 'Noodle Bar Cook Line and Stools')
def noodle_bar(p):
    # Upgraded recessed cook line with under-counter cabinet doors, broth vats, ladles, exhaust hood,
    # glowing hanging lanterns, condiment caddies, and 4 ringed bar stools with backrests.
    box(p, (0, .45, -.68), (2.44, .90, .58), 'secondary')
    box(p, (0, .92, -.66), (2.50, .06, .64), 'skin', corner=.02)
    for x in (-.82, -.28, .28, .82):
        box(p, (x, .45, -.38), (.50, .70, .03), 'primary')
        box(p, (x + .16, .52, -.355), (.04, .14, .03), 'metal')
    for x in (-.82, -.26):
        spindle(p, x, -.68, [(.18, .95), (.20, 1.24), (.19, 1.29)], 'metal', 8)
        spindle(p, x, -.68, [(.19, 1.26), (.11, 1.32)], 'primary', 8)
        rod(p, (x + .06, 1.22, -.68), (x + .14, 1.54, -.74), .012, 'metal', 4)
        for dy, r, dx in ((1.46, .12, .03), (1.72, .15, -.04), (1.94, .10, .02)):
            spindle(p, x + dx, -.68, [(.03, dy - r), (r, dy), (.03, dy + r * .9)], 'hair', 5)
    # Griddle plate, spice shelf, and slatted stainless exhaust hood with ribbed chimney duct.
    box(p, (.58, 1.00, -.70), (.74, .10, .46), 'metal')
    box(p, (.58, 1.06, -.70), (.60, .02, .34), 'eye', ao=.2)
    box(p, (-.18, 2.24, -.66), (2.06, .32, .62), 'metal', taper=(.78, .78))
    quad(p, (-.18, 2.075, -.66), X, Z, 1.76, .10, 'eye', ao=.25)
    for k in range(4):
        box(p, (-.78 + k * .40, 2.09, -.66), (.30, .02, .42), 'secondary')
    box(p, (-.18, 2.58, -.84), (.34, .44, .34), 'metal')
    for y in (2.46, 2.68):
        box(p, (-.18, y, -.84), (.38, .04, .38), 'secondary')
    # Backlit triptych menu boards with frame moldings.
    for i, x in enumerate((-.82, 0, .82)):
        box(p, (x, 1.62, -.96), (.76, .46, .04), 'secondary')
        quad(p, (x, 1.62, -.938), X, Y, .70, .40, 'primary')
        for k in range(3):
            quad(p, (x - .08, 1.72 - k * .10, -.935), X, Y, .46, .045, 'eye' if (i + k) % 2 else 'accent', ao=.2)
    # Overhead lantern beam with 3 glowing paper lanterns & noren valence.
    for x in (-1.18, 1.18):
        box(p, (x, 1.32, .32), (.07, 2.64, .07), 'secondary')
    box(p, (0, 2.60, .32), (2.48, .08, .10), 'secondary')
    for x in (-.78, 0, .78):
        rod(p, (x, 2.56, .38), (x, 2.38, .38), .01, 'metal', 4)
        spindle(p, x, .38, [(.05, 2.04), (.14, 2.14), (.14, 2.28), (.05, 2.38)], 'eye', 8)
        spindle(p, x, .38, [(.06, 2.01), (.06, 2.04)], 'secondary', 6)
    # Recessed serving ledge with framed panels, glowing under-bar neon, bowls, and condiment caddies.
    box(p, (0, .50, .32), (2.44, 1.0, .24), 'primary')
    for x in (-.82, 0, .82):
        box(p, (x, .48, .445), (.68, .66, .03), 'secondary')
    box(p, (0, 1.03, .30), (2.50, .06, .44), 'skin', corner=.02)
    quad(p, (0, .85, .445), X, Y, 2.34, .055, 'eye', ao=.2)
    for x in (-.88, -.30, .30, .88):
        bowl_set(p, x, 1.06, .32)
    for x, role in ((-.58, 'accent'), (.02, 'primary'), (.58, 'accent')):
        spindle(p, x, .24, [(.035, 1.06), (.035, 1.17), (.016, 1.22)], role, 6)
    # Four detailed bar stools with footrest rings and low backrests.
    for x in (-.90, -.30, .30, .90):
        stool(p, x, .82)
        spindle(p, x, .82, [(.16, .22), (.16, .25)], 'metal', 8)
        box(p, (x, .88, .99), (.28, .18, .04), 'primary', corner=.02)
        for dx in (-.09, .09):
            rod(p, (x + dx, .72, .95), (x + dx, .84, .98), .012, 'metal', 4)


@asset('drone_rack_bay', 'Drone Rack and Tool Bay')
def drone_bay(p):
    # The bench runs along the back wall under a tool board and a drone rack.
    box(p, (0, .86, -.12), (3.20, .08, .70), 'skin')
    for x in (-1.50, 1.50):
        box(p, (x, .41, -.12), (.10, .82, .60), 'secondary')
    box(p, (-.95, .45, -.12), (.80, .70, .58), 'secondary')
    for y in (.28, .52, .74):
        quad(p, (-.95, y, .171), X, Y, .70, .03, 'metal')
    box(p, (0, 1.65, -.445), (3.10, 1.10, .04), 'hair')
    # Tools hang on the board: a wrench, a driver, pliers, and a saw.
    for x, y, h, role in ((-1.30, 1.70, .40, 'metal'), (-1.12, 1.66, .30, 'accent'), (-.95, 1.74, .44, 'metal')):
        quad(p, (x, y, -.423), X, Y, .05, h, role, ao=.1)
    quad(p, (-.68, 1.60, -.423), X, Y, .30, .12, 'metal', ao=.05)
    rod(p, (-.85, 1.60, -.42), (-.82, 1.60, -.42), .03, 'accent', 4)
    # A drone sits on the bench with its cover off.
    d = V(.15, 1.00, -.10)
    box(p, d, (.44, .14, .44), 'accent')
    box(p, d + V(.30, -.04, .10), (.26, .04, .20), 'primary')
    box(p, d + V(0, .10, 0), (.20, .06, .20), 'eye', ao=.2)
    for dx, dz in ((-.34, -.34), (.34, -.34), (-.34, .34), (.34, .34)):
        rod(p, d, d + V(dx, .04, dz), .022, 'metal', 4)
        spindle(p, d.x + dx, d.z + dz, [(.15, d.y + .04), (.15, d.y + .06)], 'secondary', 6)
    # Three drones hang on the wall rack above the bench.
    box(p, (.65, 2.35, -.38), (1.70, .06, .14), 'metal')
    for x in (.12, .65, 1.18):
        rod(p, (x, 2.32, -.38), (x, 2.12, -.30), .012, 'metal', 3)
        box(p, (x, 2.04, -.28), (.30, .12, .30), 'accent')
        box(p, (x, 2.04, -.12), (.10, .04, .02), 'eye', ao=.2)
        for dx in (-.20, .20):
            spindle(p, x + dx, -.28, [(.10, 2.08), (.10, 2.10)], 'secondary', 5)
    # A tool chest on castors and a battery cart.
    box(p, (1.10, .45, .55), (.60, .80, .44), 'primary')
    for y in (.24, .44, .64):
        quad(p, (1.10, y, .771), X, Y, .52, .03, 'metal')
    box(p, (1.10, .87, .55), (.64, .04, .48), 'eye', ao=.15)
    box(p, (-.30, .30, .58), (.60, .44, .40), 'secondary')
    for x in (-.45, -.30, -.15):
        box(p, (x, .58, .58), (.12, .14, .30), 'primary')
        box(p, (x, .66, .58), (.06, .02, .06), 'eye', ao=.25)
