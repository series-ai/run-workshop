"""Floodline holograms, type ads, sky traffic, and the sci-fi trim kit. Units are metres, Y up.

The build moves each piece so that its bounding box is centred on X and Z and its lowest
point is at Y = 0. A placement position is the footprint centre.

Holograms. Each hologram is an open lattice of thin lit lines (hoops, spines and scanlines),
so the scene shows through it. The shader is opaque, so a closed hull would read as solid.
- The holo dragon coils 9.6 m up around a 2.4 m projector plinth. Put it in an open plaza.
- The holo tree stands on a 1.6 m planter. Its canopy is 2.2 to 4.6 m above the base.
- The holo sail mast is 5.0 m tall. The sail leans out 3.4 m to +X over a street.

Ads. Each ad board is a wall piece with a flat back at its minimum Z. Its face looks to +Z.
Put its centre at the wall face + depth / 2. The boards are 0.16 m deep.

Sky traffic. The vehicles float: the lowest point is the glow of the lift pads. Their
noses point to +Z. Put them 5 to 14 m above a street. The traffic stream is 24 m long
along X and 4 m wide. It carries two opposite lanes of small far traffic.

Trim kit. Wall pieces have a flat back at their minimum Z. Put the centre at the wall face +
depth / 2. The wall liner is 4.0 x 2.6 m and 0.14 m deep. The duct panel is 2.0 x 2.6 m and
0.42 m deep. The door and the airlock are 0.24 m deep. The grated stair rises 2.80 m in
3.0 m along -Z to a 1.0 m landing. It is 1.40 m wide.
"""

from math import atan2, cos, pi, sin

from polykit import V, X, Y, Z
from props_cyber_district import box, rod, spindle
from props_environment_cyberpunk import quad


ENVIRONMENT_PROPS = []


def asset(key, label):
    def register(builder):
        builder.__name__ = 'prop_cyberpunk_env_' + key
        ENVIRONMENT_PROPS.append((builder, label))
        return builder
    return register


# ---- Shared helpers ------------------------------------------------------------------------

# Strokes on a 3 x 5 grid: (x0, y0, x1, y1). Column 0..2, row 0..4, row 0 at the bottom.
FONT = {
    'A': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 4, 2, 4), (0, 2, 2, 2)),
    'B': ((0, 0, 0, 4), (0, 4, 1.6, 4), (0, 2, 2, 2), (0, 0, 2, 0), (2, 0, 2, 2), (1.6, 2, 1.6, 4)),
    'C': ((0, 0, 0, 4), (0, 4, 2, 4), (0, 0, 2, 0)),
    'D': ((0, 0, 0, 4), (0, 4, 1.4, 4), (0, 0, 1.4, 0), (2, .6, 2, 3.4), (1.4, 4, 2, 3.4), (1.4, 0, 2, .6)),
    'E': ((0, 0, 0, 4), (0, 4, 2, 4), (0, 2, 1.5, 2), (0, 0, 2, 0)),
    'F': ((0, 0, 0, 4), (0, 4, 2, 4), (0, 2, 1.5, 2)),
    'G': ((0, 0, 0, 4), (0, 4, 2, 4), (0, 0, 2, 0), (2, 0, 2, 2), (1, 2, 2, 2)),
    'H': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 2, 2, 2)),
    'I': ((1, 0, 1, 4), (0, 4, 2, 4), (0, 0, 2, 0)),
    'K': ((0, 0, 0, 4), (0, 2, 2, 4), (.6, 2.6, 2, 0)),
    'L': ((0, 0, 0, 4), (0, 0, 2, 0)),
    'M': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 4, 1, 2), (1, 2, 2, 4)),
    'N': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 4, 2, 0)),
    'O': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 4, 2, 4), (0, 0, 2, 0)),
    'P': ((0, 0, 0, 4), (0, 4, 2, 4), (2, 2, 2, 4), (0, 2, 2, 2)),
    'R': ((0, 0, 0, 4), (0, 4, 2, 4), (2, 2, 2, 4), (0, 2, 2, 2), (.8, 2, 2, 0)),
    'S': ((0, 4, 2, 4), (0, 2, 0, 4), (0, 2, 2, 2), (2, 0, 2, 2), (0, 0, 2, 0)),
    'T': ((0, 4, 2, 4), (1, 0, 1, 4)),
    'U': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 0, 2, 0)),
    'V': ((0, 4, 1, 0), (1, 0, 2, 4)),
    'X': ((0, 4, 2, 0), (0, 0, 2, 4)),
    'Y': ((0, 4, 1, 2), (2, 4, 1, 2), (1, 0, 1, 2)),
    'Z': ((0, 4, 2, 4), (2, 4, 0, 0), (0, 0, 2, 0)),
    '0': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 4, 2, 4), (0, 0, 2, 0)),
    '1': ((1, 0, 1, 4), (.2, 3.2, 1, 4)),
    '2': ((0, 4, 2, 4), (2, 2, 2, 4), (0, 2, 2, 2), (0, 0, 0, 2), (0, 0, 2, 0)),
    '9': ((0, 4, 2, 4), (0, 2, 0, 4), (2, 0, 2, 4), (0, 2, 2, 2), (0, 0, 2, 0)),
    '+': ((1, 1, 1, 3), (0, 2, 2, 2)),
    '-': ((0, 2, 2, 2),),
    '!': ((1, 1.4, 1, 4), (1, 0, 1, .5)),
    '>': ((0, 4, 2, 2), (2, 2, 0, 0)),
}


def stroke(p, a, b, width, z, role, ao=0.0):
    """A flat bar from point a to point b (x, y) that faces +Z at depth z."""
    a, b = V(a[0], a[1], z), V(b[0], b[1], z)
    d = (b - a)
    if d.length < 1e-6:
        d = V(0, 1e-3, 0)
    d = d.normalized()
    n = V(-d.y, d.x, 0) * (width / 2)
    a, b = a - d * (width / 2), b + d * (width / 2)
    ids = [p.vert(a - n), p.vert(b - n), p.vert(b + n), p.vert(a + n)]
    p.face(ids, role, ao=ao, toward=Z)


def text(p, word, x, y, z, height, role, ao=.2, weight=.20):
    """Write `word` in block letters. (x, y) is the centre of the line. The letters face +Z."""
    unit = height / 4
    pitch = unit * 3.1
    left = x - (len(word) * pitch - unit) / 2
    for i, char in enumerate(word):
        for x0, y0, x1, y1 in FONT.get(char, ()):
            ox = left + i * pitch
            stroke(p, (ox + x0 * unit, y - height / 2 + y0 * unit), (ox + x1 * unit, y - height / 2 + y1 * unit),
                   height * weight, z, role, ao)


def text_width(word, height):
    unit = height / 4
    return len(word) * unit * 3.1 - unit


def front(p, x, y, z, width, height, role, ao=0.0):
    quad(p, (x, y, z), X, Y, width, height, role, ao=ao)


def ring(center, radius, sides, y, phase=0.0, squash=1.0):
    return [V(center[0] + radius * cos(phase + 2 * pi * i / sides), y,
              center[1] + radius * squash * sin(phase + 2 * pi * i / sides)) for i in range(sides)]


def frame_band(p, outer, inner, depth, role, ao=0.0):
    """A thick flat frame between two closed outlines in the XY plane at Z = 0 (front at +depth)."""
    o0 = [V(q.x, q.y, 0) for q in outer]
    o1 = [V(q.x, q.y, depth) for q in outer]
    i1 = [V(q.x, q.y, depth) for q in inner]
    i0 = [V(q.x, q.y, .01) for q in inner]
    p.loft([o0, o1, i1, i0], role, ao=ao)


def octagon(cx, cy, rx, ry):
    return [V(cx + rx * cos(pi / 8 + i * pi / 4), cy + ry * sin(pi / 8 + i * pi / 4), 0) for i in range(8)]


# ---- Holograms -------------------------------------------------------------------------------

def hoop(p, center, normal, radius, sides, role, thickness=.03, squash=1.0):
    """An open ring of light: a thin closed tube around `center` in the plane normal to `normal`."""
    n = normal.normalized()
    a = (Y if abs(n.y) < .9 else X).cross(n).normalized()
    b = n.cross(a).normalized()
    pts = [center + (a * cos(2 * pi * i / sides) * squash + b * sin(2 * pi * i / sides)) * radius
           for i in range(sides)]
    p.tube(pts + [pts[0]], [thickness] * (sides + 1), 3, role, up=n)


@asset('holo_dragon', 'Holo Dragon Landmark')
def holo_dragon(p):
    # A projector plinth with a lit emitter ring and a beam that feeds the hologram.
    spindle(p, 0, 0, [(1.20, 0), (1.20, .36), (1.02, .46), (.86, .62), (.50, .70)], 'secondary', 8)
    spindle(p, 0, 0, [(1.21, .20), (1.21, .28)], 'eye', 8)
    p.prism(V(0, .70, 0), V(0, 2.40, 0), .16, .05, 4, 'hair', up=Z)
    # The body is an open lattice: hoops of light around the coil, joined by two spine lines.
    # The background shows through, so the dragon reads as a projection, not a solid model.
    path, radii = [], []
    count = 12
    for i in range(count):
        t = i / (count - 1)
        a = -.55 + t * 8.4
        r = .15 + 1.75 * min(1.0, t * 3.0) - .35 * t
        path.append(V(r * cos(a), 1.0 + t * 7.0 + .25 * sin(i * 1.7), r * sin(a)))
        radii.append(.10 + .48 * sin(pi * min(1.0, .15 + t * 1.1)) if t < .85 else .40)
    for i in (1, 3, 4, 6, 7, 9, 10, 11):
        tangent = path[min(i + 1, count - 1)] - path[i - 1]
        hoop(p, path[i], tangent, radii[i], 5, 'eye' if i % 3 else 'skin', thickness=.055)
    for offset, role in ((V(0, 1, 0), 'eye'), (V(0, -1, 0), 'accent')):
        spine = [q + offset * (r * .95) for q, r in zip(path, radii)]
        p.tube(spine, [.05] * count, 3, role, up=Z)
    # The head: an open wire muzzle, lit eyes, swept horns and whiskers.
    neck_top = path[-1] + V(.10, .95, .70)
    p.tube([path[-1], neck_top], [.04, .04], 3, 'eye', up=Z)
    hoop(p, neck_top, V(0, .3, 1), .34, 5, 'eye', thickness=.035)
    head = neck_top + V(0, .12, .55)
    hoop(p, head + V(0, 0, .45), V(0, 0, 1), .20, 4, 'eye', thickness=.03)
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.tube([neck_top + V(sx * .24, sy * .20, 0), head + V(sx * .14, sy * .14, .45)], [.03, .03], 3, 'eye',
                   up=Y)
    box(p, head + V(0, -.20, .25), (.36, .06, .62), 'accent', taper=(.6, .4), up=Z, right=X)
    for side in (-1, 1):
        rod(p, head + V(side * .16, .18, -.10), head + V(side * .55, .95, -.75), .05, 'hair', 3)
        box(p, head + V(side * .20, .12, .10), (.09, .08, .14), 'skin')
    # Two clawed forelegs reach out as single strokes of light.
    for i, reach in ((4, 1.0), (8, .8)):
        q = path[i]
        out = V(q.x, 0, q.z).normalized()
        knee = q + out * (.70 * reach) + V(0, -.30, 0)
        foot = knee + out * .30 + V(0, -.40, 0)
        p.tube([q, knee, foot], [.04, .035, .03], 3, 'eye', up=Y)


@asset('holo_tree', 'Holo Blossom Tree')
def holo_tree(p):
    # A planter with a lit projector rim.
    spindle(p, 0, 0, [(.80, 0), (.80, .50), (.70, .58), (.62, .58)], 'secondary', 8)
    spindle(p, 0, 0, [(.81, .38), (.81, .44)], 'eye', 8)
    # A forked trunk of light.
    trunk = [V(0, .58, 0), V(.08, 1.40, .02), V(-.05, 2.20, -.04)]
    p.tube(trunk, [.07, .06, .05], 3, 'accent', up=Z)
    for end in (V(.95, 3.10, .30), V(-.85, 3.00, -.35), V(.10, 3.50, -.70), V(-.20, 3.30, .80)):
        p.tube([trunk[-1], (trunk[-1] + end) * .5 + V(0, .15, 0), end], [.045, .035, .025], 3, 'accent', up=Z)
    # The canopy is a scanline globe: stacked rings of light with gaps, crossed by three meridians.
    cy, rx = 3.35, 1.35
    for k, (dy, role) in enumerate(((-.85, 'hair'), (-.45, 'eye'), (0, 'eye'), (.45, 'hair'), (.82, 'eye'))):
        r = rx * (1 - (dy / 1.05) ** 2) ** .5
        hoop(p, V(0, cy + dy, 0), Y, r, 8, role, thickness=.05)
    for k in range(3):
        a = k * pi / 3
        hoop(p, V(0, cy, 0), V(cos(a), 0, sin(a)), 1.05, 8, 'eye' if k else 'hair', thickness=.045, squash=rx / 1.05)
    # Falling petals of light.
    for (x, y, z) in ((1.30, 1.70, .40), (-1.10, 1.30, -.50), (.40, .95, 1.05), (-.60, 2.05, .90)):
        box(p, (x, y, z), (.12, .12, .02), 'eye', right=V(cos(x * 3), 0, sin(x * 3)))


@asset('holo_sail', 'Angled Holo Sail')
def holo_sail(p):
    box(p, (0, .08, 0), (.70, .16, .70), 'secondary', corner=.12)
    p.prism(V(0, .16, 0), V(0, 5.10, 0), .11, .08, 6, 'metal', up=Z)
    box(p, (0, 5.15, 0), (.26, .14, .26), 'secondary')
    # Two sails lean out over the street. Each is an outline of light filled with scanlines,
    # so the street and the sky show between the lines.
    sails = (
        ([V(.10, 4.90, 0), V(3.40, 3.60, .90), V(2.60, 3.30, -1.40)], 'eye', 6),
        ([V(.10, 4.10, .20), V(2.10, 2.90, 1.40), V(1.60, 2.60, -.30)], 'accent', 4),
    )
    for outline, role, lines in sails:
        a, b, c = outline
        for q0, q1 in ((a, b), (b, c), (c, a)):
            p.prism(q0, q1, .035, .035, 3, role, up=Y)
        for k in range(1, lines):
            t = k / lines
            p.prism(a.lerp(b, t), a.lerp(c, t), .022, .022, 3, role, up=Y)
        for q in outline[1:]:
            rod(p, V(0, 5.05, 0), q, .012, 'metal', 3)
    p.prism(V(.10, 1.80, 0), V(.10, 2.60, 0), .14, .14, 6, 'hair', up=Z)


# ---- Ad boards ------------------------------------------------------------------------------

def ad_frame(p, width, height, y, role='secondary'):
    """A lightbox with a flat back at Z = 0 and its face at Z = 0.12."""
    box(p, (0, y, .06), (width, height, .12), role)
    box(p, (0, y + height / 2 + .02, .08), (width + .08, .04, .16), 'metal')
    box(p, (0, y - height / 2 - .02, .08), (width + .08, .04, .16), 'metal')


@asset('ad_soda', 'Fizz Soda Ad Board')
def ad_soda(p):
    W, H, Y0 = 3.2, 2.0, 1.0
    ad_frame(p, W, H, Y0)
    front(p, 0, Y0, .121, W - .12, H - .12, 'hair')
    # A tall can with a tilted label, bubbles, and a big wordmark.
    p.plate(V(-.95, Y0 - .05, .122), Z, Y, .62, 1.40, .02, 'primary', corner=.12, shrink=.96)
    p.plate(V(-.95, Y0 - .05, .142), Z, V(.25, 1, 0).normalized(), .70, .34, .01, 'skin', shrink=.96)
    front(p, -.95, Y0 + .60, .143, .42, .06, 'metal')
    for (x, y, r) in ((-.45, 1.55, .07), (-.30, 1.30, .05), (-.52, 1.20, .04), (-.25, 1.70, .05)):
        p.plate(V(x, y, .124), Z, Y, r * 2, r * 2, .01, 'eye', corner=r * .9, shrink=.9)
    text(p, 'FIZZ', .55, Y0 + .38, .125, .62, 'eye')
    text(p, 'ZERO', .55, Y0 - .32, .125, .30, 'skin', weight=.22)
    front(p, .55, Y0 - .68, .124, 1.50, .12, 'accent')


@asset('ad_sneaker', 'Hover Sneaker Ad Board')
def ad_sneaker(p):
    W, H, Y0 = 3.2, 2.0, 1.0
    ad_frame(p, W, H, Y0)
    front(p, 0, Y0, .121, W - .12, H - .12, 'hair')
    front(p, .70, Y0 + .10, .122, 1.60, 1.60, 'primary')
    # A sneaker side view: sole, upper, toe cap, laces and a speed swoosh.
    sole = [(-.20, .55), (1.45, .55), (1.55, .66), (-.20, .70)]
    p.slab([V(x, y, .124) for x, y in sole], .02, 'skin', normal=Z, shrink=.96, back=True)
    upper = [(-.15, .70), (1.45, .70), (1.30, 1.00), (.75, 1.10), (.35, 1.55), (-.10, 1.50)]
    p.slab([V(x, y, .124) for x, y in upper], .02, 'accent', normal=Z, shrink=.97, back=True)
    for k in range(3):
        stroke(p, (.40 + k * .14, 1.10 - k * .08), (.55 + k * .14, 1.22 - k * .08), .03, .147, 'skin')
    stroke(p, (.05, .85), (1.10, .80), .05, .147, 'eye')
    for k, y in enumerate((.75, .95, 1.15)):
        stroke(p, (-.95 + k * .1, y), (-.35, y), .03, .123, 'eye')
    text(p, 'JUMP', -.95, Y0 + .55, .124, .40, 'eye')
    text(p, '+9', -.95, Y0 - .55, .124, .36, 'skin')


@asset('ad_noodle_glyphs', 'Noodle Glyph Banner')
def ad_noodle(p):
    W, H, Y0 = 1.2, 3.6, 1.8
    ad_frame(p, W, H, Y0)
    front(p, 0, Y0, .121, W - .10, H - .10, 'hair')
    # A bowl icon on top, then a column of invented glyphs, then a price tag.
    p.slab([V(x, y + 2.80, .123) for x, y in ((-.38, .12), (.38, .12), (.24, -.20), (-.24, -.20))], .02, 'accent',
           normal=Z, shrink=.94, back=True)
    for x in (-.12, .02, .16):
        stroke(p, (x, 3.00), (x + .06, 3.30), .03, .125, 'skin')
    glyphs = (((0, 0, 2, 0), (1, 0, 1, 2), (0, 2, 2, 2)), ((0, 0, 0, 2), (0, 1, 2, 1), (2, 0, 2, 2)),
              ((0, 2, 2, 2), (2, 2, 0, 0), (0, 1, 1, 1)), ((0, 0, 2, 2), (0, 2, 2, 0)))
    for i, glyph in enumerate(glyphs):
        cy = 2.30 - i * .52
        for x0, y0, x1, y1 in glyph:
            stroke(p, (-.20 + x0 * .2, cy - .20 + y0 * .2), (-.20 + x1 * .2, cy - .20 + y1 * .2), .06, .123,
                   'eye' if i % 2 == 0 else 'skin')
    front(p, 0, .42, .123, .86, .28, 'accent')
    text(p, '20', 0, .42, .126, .18, 'hair', weight=.24)


@asset('ad_wayfinding', 'Wayfinding Hazard Panel')
def ad_wayfinding(p):
    W, H, Y0 = 2.4, 1.1, .55
    ad_frame(p, W, H, Y0)
    front(p, 0, Y0, .121, W - .10, H - .10, 'hair')
    # A hazard triangle, a turn arrow, and a caution band of chevrons.
    tri = [V(-.85, Y0 - .30, .123), V(-.45, Y0 - .30, .123), V(-.65, Y0 + .32, .123)]
    p.slab(tri, .02, 'accent', normal=Z, shrink=.8, back=True)
    stroke(p, (-.65, Y0 - .08), (-.65, Y0 + .12), .05, .146, 'hair')
    stroke(p, (-.65, Y0 - .22), (-.65, Y0 - .19), .05, .146, 'hair')
    stroke(p, (-.05, Y0 - .25), (-.05, Y0 + .15), .10, .123, 'eye')
    stroke(p, (-.05, Y0 + .15), (.35, Y0 + .15), .10, .123, 'eye')
    stroke(p, (.25, Y0 + .27), (.40, Y0 + .15), .07, .123, 'eye')
    stroke(p, (.25, Y0 + .03), (.40, Y0 + .15), .07, .123, 'eye')
    text(p, 'EXIT', .80, Y0 + .05, .123, .26, 'skin')
    for k in range(6):
        x = -1.05 + k * .42
        stroke(p, (x, Y0 - .44), (x + .18, Y0 - .38), .07, .123, 'accent')


@asset('ad_cinema', 'Holo Cinema Marquee')
def ad_cinema(p):
    W, H, Y0 = 4.4, 1.5, .75
    ad_frame(p, W, H, Y0)
    front(p, 0, Y0, .121, W - .12, H - .12, 'hair')
    # A marquee of bulbs around a title and a portrait of the star.
    for k in range(11):
        for y in (Y0 + .63, Y0 - .63):
            box(p, (-2.0 + k * .40, y, .14), (.08, .08, .04), 'eye')
    p.plate(V(-1.55, Y0, .122), Z, Y, .90, 1.0, .02, 'primary', shrink=.96)
    p.lathe([(.001, Y0 - .05), (.20, Y0 + .02), (.18, Y0 + .26), (.001, Y0 + .34)], 6, 'skin',
            center=(-1.55, 0, .14), scale_z=.08, cap_start=True, cap_end=True)
    p.slab([V(-1.85, Y0 - .45, .126), V(-1.25, Y0 - .45, .126), V(-1.40, Y0 - .10, .126), V(-1.70, Y0 - .10, .126)],
           .02, 'accent', normal=Z, shrink=.9, back=True)
    text(p, 'NEON', .45, Y0 + .18, .124, .50, 'eye')
    text(p, 'RUN 2', .45, Y0 - .34, .124, .24, 'skin', weight=.24)


# ---- Sky traffic ---------------------------------------------------------------------------

def lift_pads(p, half_x, zs, radius=.20):
    for x in (-half_x, half_x):
        for z in zs:
            spindle(p, x, z, [(radius * .6, 0), (radius, .10), (radius * .9, .16)], 'eye', 6)


@asset('sky_coupe', 'Sky Lane Hover Coupe')
def sky_coupe(p):
    lift_pads(p, .62, (-1.30, 1.25), .22)
    # A long wedge hull with a raked nose and a teardrop canopy.
    box(p, (0, .40, -.10), (1.86, .40, 3.80), 'primary', taper=(.90, .92), bevel=.06, corner=.22)
    box(p, (0, .36, 2.00), (1.50, .28, .60), 'primary', taper=(.70, .50), up=V(0, .2, 1).normalized(), corner=.10)
    box(p, (0, .20, -.10), (1.30, .10, 3.40), 'secondary')
    canopy = [[V(sx * w, y, z + sz * d) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
              for y, w, z, d in ((.60, .66, .10, 1.10), (1.02, .44, -.10, .65))]
    p.loft(canopy, 'hair', cap_end=True)
    # Side fins and twin rear thrusters.
    for side in (-1, 1):
        p.slab([V(side * .93, .45, -1.90), V(side * 1.35, .62, -2.10), V(side * .93, .55, -.70)], .03, 'accent',
               normal=V(0, 1, 0), shrink=.8, back=True)
        p.prism(V(side * .55, .45, -1.60), V(side * .55, .45, -2.25), .20, .24, 6, 'metal', up=Y)
        quad(p, (side * .55, .45, -2.251), -X, Y, .30, .30, 'skin')
        box(p, (side * .94, .42, .30), (.03, .06, 2.60), 'eye')
    box(p, (0, .52, -2.02), (1.40, .08, .05), 'skin')
    box(p, (0, .42, 2.25), (1.10, .05, .05), 'eye')


@asset('sky_van', 'Sky Courier Van')
def sky_van(p):
    lift_pads(p, .78, (-1.50, 1.30), .26)
    box(p, (0, .26, 0), (1.90, .18, 4.40), 'secondary')
    box(p, (0, 1.18, -.35), (2.0, 1.70, 3.70), 'primary', corner=.12, bevel=.04)
    box(p, (0, .92, 1.80), (1.96, 1.16, .84), 'primary', taper=(1.0, .62), corner=.12)
    box(p, (0, 1.46, 1.58), (1.78, .52, .06), 'hair', up=V(0, 1, .75).normalized())
    for side in (-1, 1):
        quad(p, (side * 1.001, 1.38, 1.25), (0, 0, -side), Y, .56, .40, 'hair')
        # The side carries a parcel logo and a lit band.
        quad(p, (side * 1.002, 1.20, -.55), (0, 0, -side), Y, 2.40, 1.06, 'accent')
        quad(p, (side * 1.003, 1.20, -.95), (0, 0, -side), Y, .70, .70, 'skin')
        quad(p, (side * 1.004, 1.20, -.95), (0, 0, -side), Y, .70, .10, 'accent')
        quad(p, (side * 1.003, 1.36, -.05), (0, 0, -side), Y, 1.10, .14, 'eye')
        quad(p, (side * 1.003, 1.08, -.15), (0, 0, -side), Y, .90, .10, 'eye')
        box(p, (side * 1.04, .40, -.35), (.08, .14, 3.60), 'metal')
    # A roof beacon and rack, rear doors and tail lights.
    box(p, (0, 2.10, .60), (.80, .12, .30), 'metal')
    box(p, (0, 2.22, .60), (.60, .14, .22), 'eye')
    for x in (-.70, .70):
        box(p, (x, 2.08, -.60), (.06, .06, 2.40), 'metal')
    quad(p, (0, 1.15, -2.201), -X, Y, 1.80, 1.50, 'secondary')
    quad(p, (0, 1.15, -2.202), -X, Y, .03, 1.40, 'metal')
    for x in (-.88, .88):
        quad(p, (x, 1.20, -2.203), -X, Y, .10, .70, 'skin')
    box(p, (0, .70, 2.23), (1.40, .07, .04), 'eye')


@asset('sky_food_truck', 'Flying Food Truck')
def sky_food_truck(p):
    lift_pads(p, .85, (-1.70, 1.50), .28)
    box(p, (0, .30, -.20), (2.20, .22, 4.80), 'secondary')
    # The cab is at +Z. The kitchen box opens a serving hatch on +X under an awning.
    box(p, (0, 1.25, 1.75), (2.10, 1.70, 1.10), 'primary', taper=(1.0, .72), corner=.14)
    box(p, (0, 1.58, 2.22), (1.84, .60, .06), 'hair', up=V(0, 1, .6).normalized())
    box(p, (-.55, 1.45, -.70), (1.10, 2.10, 3.80), 'primary', corner=.06)
    box(p, (1.00, .85, -.70), (.20, .90, 3.80), 'primary')
    box(p, (1.00, 2.35, -.70), (.20, .30, 3.80), 'primary')
    box(p, (.45, 2.55, -.70), (2.20, .10, 3.90), 'skin')
    for z in (-2.50, 1.10):
        box(p, (1.00, 1.70, z), (.20, 1.0, .20), 'primary')
    quad(p, (.002, 1.75, -.70), (0, 0, -1), Y, 3.40, .90, 'hair')
    for z in (-1.60, .10):
        quad(p, (.004, 2.0, z), (0, 0, -1), Y, .80, .30, 'eye')
    box(p, (1.20, 1.32, -.70), (.36, .05, 3.40), 'skin')
    p.loft([[V(1.10, 2.48, -2.55), V(1.10, 2.48, 1.15)], [V(1.85, 2.66, -2.55), V(1.85, 2.66, 1.15)]],
           'accent', closed=False, two_sided=True, thickness=.01)
    for k in range(4):
        z = -2.20 + k * .95
        p.prism(V(1.85, 2.60, z), V(1.85, 2.44, z), .05, .03, 4, 'eye', up=Z)
    # Pots and a menu glow inside the hatch.
    for z in (-1.60, -.90, -.20):
        spindle(p, .55, z, [(.16, 1.38), (.17, 1.62)], 'metal', 6)
    # A roof sign with a bowl icon and a wordmark faces both sides.
    box(p, (0, 3.10, -.70), (.18, .90, 2.80), 'secondary')
    for side in (-1, 1):
        quad(p, (side * .091, 3.10, -.70), (0, 0, -side), Y, 2.60, .74, 'hair')
        quad(p, (side * .092, 3.10, -1.65), (0, 0, -side), Y, .50, .40, 'accent')
    for side in (-1, 1):
        for i, char in enumerate('EAT'):
            for x0, y0, x1, y1 in FONT[char]:
                # Mirror the word on the +X face so it reads left to right from both sides.
                za = -1.05 + i * .62 + x0 * .13
                zb = -1.05 + i * .62 + x1 * .13
                if side > 0:
                    za, zb = -.60 - za, -.60 - zb
                a = V(side * .094, 2.84 + y0 * .13, za)
                b = V(side * .094, 2.84 + y1 * .13, zb)
                d = (b - a)
                d = d.normalized() if d.length > 1e-6 else V(0, 1, 0)
                n = V(0, d.z, -d.y) * .05
                a2, b2 = a - d * .05, b + d * .05
                ids = [p.vert(a2 - n), p.vert(b2 - n), p.vert(b2 + n), p.vert(a2 + n)]
                p.face(ids, 'eye', toward=V(side, 0, 0))
    box(p, (0, .75, 2.33), (1.50, .07, .04), 'eye')
    box(p, (0, 1.10, -2.62), (1.80, .10, .04), 'skin')


@asset('sky_traffic_stream', 'Distant Sky Traffic Stream')
def sky_traffic(p):
    # Two lanes run along X. Cars in the +Z lane show red tails, the -Z lane shows white heads.
    cars = ((-10.5, .9, 1, .0), (-5.0, .9, 1, .25), (1.5, .9, 1, .10), (7.5, .9, 1, .35),
            (-8.0, -.9, -1, .40), (-1.5, -.9, -1, .05), (4.5, -.9, -1, .30), (10.0, -.9, -1, .15))
    for x, z, heading, lift in cars:
        y = .40 + lift
        box(p, (x, y, z), (1.80, .28, .70), 'primary', corner=.10)
        box(p, (x - heading * .15, y + .24, z), (.80, .22, .56), 'hair')
        # A light trail streams behind each car: warm tails in one lane, pale heads in the other.
        box(p, (x - heading * 2.10, y, z), (2.40, .05, .05), 'eye' if heading > 0 else 'skin')
        box(p, (x + heading * .91, y, z), (.04, .08, .50), 'skin' if heading > 0 else 'eye')
    # Lane beacons float at both ends.
    for x in (-12.0, 12.0):
        box(p, (x, .60, 0), (.16, 1.20, .16), 'metal')
        box(p, (x, 1.25, 0), (.30, .14, .30), 'accent')


# ---- Trim kit ---------------------------------------------------------------------------------

@asset('trim_wall_liner', 'Panelled Wall Liner')
def wall_liner(p):
    W, H = 4.0, 2.60
    box(p, (0, H / 2, .02), (W, H, .04), 'secondary')
    # Raised bevelled panels in three bays, split by seams, under a trim strip.
    for x in (-1.34, 0, 1.34):
        p.plate(V(x, 1.02, .04), Z, Y, 1.24, 1.70, .03, 'primary', corner=.08, shrink=.95)
        p.plate(V(x, 2.20, .04), Z, Y, 1.24, .42, .02, 'primary', corner=.04, shrink=.95)
    for x in (-.67, .67):
        front(p, x, H / 2, .041, .04, H - .10, 'hair')
    box(p, (0, 1.95, .06), (W, .06, .04), 'metal')
    # A conduit with brackets, a junction box, a vent grille, and a lit base strip.
    for y in (2.48, 2.38):
        p.prism(V(-W / 2, y, .10), V(W / 2, y, .10), .035, .035, 5, 'metal', up=Y, cap_start=False, cap_end=False)
    for x in (-1.6, 0, 1.6):
        box(p, (x, 2.43, .08), (.08, .20, .08), 'secondary')
    box(p, (1.34, 1.38, .09), (.36, .44, .10), 'accent')
    front(p, 1.34, 1.46, .141, .12, .06, 'eye')
    p.prism(V(1.34, 1.60, .09), V(1.34, 2.38, .09), .025, .025, 4, 'metal', up=Z)
    for k in range(5):
        box(p, (-1.34, .62 + k * .10, .065), (.80, .04, .03), 'hair')
    box(p, (0, .05, .06), (W, .10, .04), 'metal')
    front(p, 0, .05, .081, W - .10, .03, 'eye')


@asset('trim_duct_panel', 'Exposed Duct Wall Panel')
def duct_panel(p):
    W, H = 2.0, 2.60
    box(p, (0, H / 2, .02), (W, H, .04), 'secondary')
    p.plate(V(0, .70, .04), Z, Y, 1.90, 1.20, .02, 'primary', corner=.06, shrink=.96)
    # A square duct with flanges runs across the top. A round pipe drops down one side.
    box(p, (0, 2.05, .24), (W, .48, .40), 'metal', corner=.03)
    for x in (-.70, .70):
        box(p, (x, 2.05, .24), (.07, .56, .46), 'secondary')
    p.plate(V(0, 2.05, .44), Z, Y, .40, .30, .01, 'hair', shrink=.9)
    p.prism(V(.78, .10, .16), V(.78, 1.81, .16), .10, .10, 6, 'accent', up=Z)
    for y in (.50, 1.30):
        p.prism(V(.78, y, .16), V(.78, y + .06, .16), .12, .12, 6, 'metal', up=Z)
    # A fan grille, a breaker box with a lit status bar, and hazard marks.
    p.plate(V(-.45, 1.05, .05), Z, Y, .56, .56, .04, 'metal', corner=.26, shrink=.9)
    for k in (-1, 0, 1):
        stroke(p, (-.45 - .20, 1.05 + k * .12), (-.45 + .20, 1.05 + k * .12), .04, .095, 'hair')
    box(p, (.20, .95, .10), (.32, .50, .12), 'primary')
    front(p, .20, 1.12, .161, .20, .05, 'eye')
    for k in range(4):
        stroke(p, (-.90 + k * .22, .18), (-.78 + k * .22, .32), .06, .062, 'accent')


@asset('trim_door_bevel', 'Bevelled Slide Door')
def door_bevel(p):
    W, H, D = 1.70, 2.50, .24
    outer = [V(x, y, 0) for x, y in ((-W / 2, 0), (W / 2, 0), (W / 2, H - .30), (W / 2 - .30, H),
                                      (-W / 2 + .30, H), (-W / 2, H - .30))]
    inner = [V(x, y, 0) for x, y in ((-.55, .04), (.55, .04), (.55, 1.95), (.35, 2.15), (-.35, 2.15), (-.55, 1.95))]
    frame_band(p, outer, inner, D, 'metal')
    # Two leaves meet on a lit seam. Each has a chamfered window.
    for side in (-1, 1):
        x = side * .28
        box(p, (x, 1.07, .08), (.54, 2.06, .06), 'primary')
        p.plate(V(x, 1.60, .11), Z, Y, .28, .40, .01, 'hair', corner=.08, shrink=.95)
        front(p, x, .40, .111, .44, .10, 'accent')
    front(p, 0, 1.07, .112, .03, 2.0, 'eye')
    box(p, (0, H - .10, D + .02), (.90, .08, .05), 'eye')
    box(p, (.72, 1.20, D + .04), (.14, .26, .06), 'secondary')
    front(p, .72, 1.25, D + .071, .09, .10, 'eye')
    for k in range(4):
        stroke(p, (-.80 + k * .45, .02), (-.62 + k * .45, .12), .05, D + .001, 'accent')


@asset('trim_airlock', 'Octagonal Airlock Door')
def airlock(p):
    R, CY, D = 1.30, 1.38, .24
    outer = octagon(0, CY, R, R)
    inner = octagon(0, CY, R * .74, R * .74)
    frame_band(p, outer, inner, D, 'metal')
    # A base plinth carries the frame. Two leaves meet on a lit seam.
    box(p, (0, .05, .16), (2.10, .10, .32), 'secondary')
    for side in (-1, 1):
        half = [q for q in inner if q.x * side >= -1e-6]
        half = sorted(half, key=lambda q: atan2(q.y - CY, q.x * side))
        pts = [V(0, CY - R * .74 * sin(3 * pi / 8), .06), *(V(q.x, q.y, .06) for q in half),
               V(0, CY + R * .74 * sin(3 * pi / 8), .06)]
        pts = [V(q.x * .985 + side * .01, q.y, q.z) for q in pts]
        if side < 0:
            pts = list(reversed(pts))
        p.slab(pts, .05, 'primary', normal=Z, shrink=.94, back=True)
    front(p, 0, CY, .12, .04, R * 1.40, 'eye')
    # Hazard chevrons on the frame, a beacon, and a hand wheel.
    for k in range(8):
        a = pi / 8 + k * pi / 4 + pi / 8
        c = V(R * .87 * cos(a), CY + R * .87 * sin(a), D + .002)
        t = V(-sin(a), cos(a), 0)
        stroke(p, (c.x - t.x * .10, c.y - t.y * .10), (c.x + t.x * .10, c.y + t.y * .10), .10, D + .002,
               'accent' if k % 2 else 'skin')
    box(p, (0, CY + R + .10, .14), (.36, .16, .16), 'secondary')
    box(p, (0, CY + R + .10, .23), (.26, .10, .03), 'eye')
    p.prism(V(-.40, CY - .10, .11), V(-.40, CY - .10, .18), .18, .18, 8, 'metal', up=Y)
    p.prism(V(-.40, CY - .10, .18), V(-.40, CY - .10, .20), .06, .06, 6, 'accent', up=Y)


@asset('trim_grate_stair', 'Grated Stair with Lit Treads')
def grate_stair(p):
    W, RISE, STEPS = 1.40, 2.80, 10
    run = 3.0 / STEPS
    # The flight rises along -Z from Z = +1.5 to a landing at Z = -1.5 .. -2.5.
    for i in range(STEPS):
        top = (i + 1) * RISE / STEPS
        z = 1.5 - (i + .5) * run
        box(p, (0, top - .03, z), (W - .12, .06, run + .02), 'metal')
        box(p, (0, top - .015, z + run / 2 - .03), (W - .16, .03, .04), 'eye')
    box(p, (0, RISE - .06, -2.0), (W, .12, 1.0), 'metal')
    box(p, (0, RISE - .01, -1.52), (W - .16, .02, .04), 'eye')
    for side in (-1, 1):
        x = side * W / 2
        p.prism(V(x, .00, 1.55), V(x, RISE - .02, -1.52), .07, .07, 4, 'secondary', up=X)
        # Posts and a rail at 0.95 m above the treads.
        for t in (0.0, .5, 1.0):
            base = V(x, t * RISE, 1.5 - t * 3.0)
            rod(p, base, base + Y * .95, .025, 'metal', 4)
        p.prism(V(x, .95, 1.5), V(x, RISE + .95, -1.5), .03, .03, 4, 'accent', up=X)
        rod(p, V(x, RISE + .95, -1.5), V(x, RISE + .95, -2.5), .03, 'accent', 4)
        rod(p, V(x, RISE, -2.5), V(x, RISE + .95, -2.5), .025, 'metal', 4)
    # The landing posts stand on the ground.
    for x in (-W / 2 + .05, W / 2 - .05):
        box(p, (x, (RISE - .12) / 2, -2.45), (.10, RISE - .12, .10), 'secondary')


@asset('tram_cabin_trim', 'Tram Cabin Trim')
def tram_cabin_trim(p):
    # Interior dressing for the Floodline tram car. Put it at the tram position, 0.345 m higher,
    # with the same turn. The pieces are symmetric so the build keeps them on the tram frame.
    for side in (-1, 1):
        z = side * 1.135
        # Ad cards run above the windows. Each card has a lit title and a picture block.
        for i, x in enumerate((-2.80, -.90, .90, 2.80)):
            role = ('accent', 'skin', 'accent', 'skin')[i if side > 0 else 3 - i]
            quad(p, (x, 2.385, z), (side, 0, 0), Y, 1.30, .26, 'secondary')
            quad(p, (x - .30, 2.385, z - side * .002), (side, 0, 0), Y, .54, .18, role)
            quad(p, (x + .30, 2.40, z - side * .002), (side, 0, 0), Y, .50, .06, 'eye')
        # Panel seams, a kick strip, and window reflections. The +Z side keeps its two door
        # openings (X = -2.40 to -1.20 and +1.20 to +2.40) clear.
        bays = ((-4.0, -2.40), (-1.20, 1.20), (2.40, 4.0)) if side > 0 else ((-4.0, 4.0),)
        for x0, x1 in bays:
            x0, x1 = max(x0, -3.90), min(x1, 3.90)
            quad(p, ((x0 + x1) / 2, .40, z), (side, 0, 0), Y, x1 - x0, .05, 'eye')
        for x in (-3.55, -1.80, 0, 1.80, 3.55):
            if side < 0 or not any(a - .1 < x < b + .1 for a, b in ((-2.40, -1.20), (1.20, 2.40))):
                quad(p, (x, .72, z), (side, 0, 0), Y, .03, .70, 'hair')
                quad(p, (x * .9, 1.70, z - side * .004), (side, 0, 0), V(.45, 1, 0).normalized(), .07, .90, 'metal')
    # Each end wall carries a route map screen and a lit door frame.
    for end in (-1, 1):
        x = end * 3.79
        quad(p, (x, 2.10, 0), (0, 0, end), Y, 1.30, .36, 'secondary')
        for k in range(5):
            quad(p, (x - end * .002, 2.10, -.50 + k * .25), (0, 0, end), Y, .08, .08, 'eye' if k != 2 else 'accent')
        quad(p, (x - end * .002, 2.10, 0), (0, 0, end), Y, 1.10, .02, 'skin')
        for z in (-.55, .55):
            quad(p, (x, 1.20, z), (0, 0, end), Y, .04, 1.60, 'eye')
    # Two lit aisle strips mark the floor.
    for z in (-.40, .40):
        quad(p, (0, .345, z), X, -Z, 7.40, .04, 'eye')
