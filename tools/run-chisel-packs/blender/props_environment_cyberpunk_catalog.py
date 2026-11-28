"""Round ten Cyberpunk catalog props: hero machines, dressing clusters, vehicles, signs, shopfronts
and street clusters. Units are metres, Y up, and each piece faces +Z.

The build moves each piece so that its bounding box is centred on X and Z and its lowest point is
at Y = 0. A placement position is the footprint centre.

Palette roles of this module (the colours are in color-direction.json, one override per prop):
- secondary: charcoal steel, frames and dark recesses.
- metal: gunmetal and bare steel.
- primary: the main paint of the piece.
- accent: safety yellow, orange pipes or a second paint.
- skin: light trim, paper, cloth or concrete.
- hair: tinted glass or a strong colour that does not glow.
- eye: the emissive neon (the light map names it).

Wall pieces (signs, ads, wall panels and shopfronts) have a flat back at their minimum Z. Put the
centre at the wall face + depth / 2, with the same turn as the wall.

Vehicles are 450 to 650 triangles. Their lowest point is the bottom of the thrusters or wheels.
"""

from math import cos, pi, radians, sin

from polykit import V, X, Y, Z
from props_cyber_district import box
from props_environment_cyberpunk import quad
from props_environment_cyberpunk_facade import plane_stroke


ENVIRONMENT_PROPS = []


def asset(key, label):
    def register(builder):
        builder.__name__ = 'prop_cyberpunk_env_cat_' + key
        ENVIRONMENT_PROPS.append((builder, label))
        return builder
    return register


# ---- Letters and glyphs ----------------------------------------------------------------------

# Strokes on a 3 x 5 grid: (x0, y0, x1, y1). Column 0..2, row 0..4, row 0 at the bottom.
GLYPHS = {
    'A': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 4, 2, 4), (0, 2, 2, 2)),
    'B': ((0, 0, 0, 4), (0, 4, 1.6, 4), (0, 2, 2, 2), (0, 0, 2, 0), (2, 0, 2, 2), (1.6, 2, 1.6, 4)),
    'C': ((0, 0, 0, 4), (0, 4, 2, 4), (0, 0, 2, 0)),
    'D': ((0, 0, 0, 4), (0, 4, 1.4, 4), (0, 0, 1.4, 0), (2, .6, 2, 3.4), (1.4, 4, 2, 3.4), (1.4, 0, 2, .6)),
    'E': ((0, 0, 0, 4), (0, 4, 2, 4), (0, 2, 1.5, 2), (0, 0, 2, 0)),
    'F': ((0, 0, 0, 4), (0, 4, 2, 4), (0, 2, 1.5, 2)),
    'G': ((0, 0, 0, 4), (0, 4, 2, 4), (0, 0, 2, 0), (2, 0, 2, 2), (1, 2, 2, 2)),
    'H': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 2, 2, 2)),
    'I': ((1, 0, 1, 4), (0, 4, 2, 4), (0, 0, 2, 0)),
    'J': ((2, 0, 2, 4), (0, 0, 2, 0), (0, 0, 0, 1.4)),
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
    'W': ((0, 4, 0, 0), (2, 4, 2, 0), (0, 0, 1, 2), (1, 2, 2, 0)),
    'X': ((0, 4, 2, 0), (0, 0, 2, 4)),
    'Y': ((0, 4, 1, 2), (2, 4, 1, 2), (1, 0, 1, 2)),
    'Z': ((0, 4, 2, 4), (2, 4, 0, 0), (0, 0, 2, 0)),
    '0': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 4, 2, 4), (0, 0, 2, 0)),
    '1': ((1, 0, 1, 4), (.2, 3.2, 1, 4)),
    '2': ((0, 4, 2, 4), (2, 2, 2, 4), (0, 2, 2, 2), (0, 0, 0, 2), (0, 0, 2, 0)),
    '3': ((0, 4, 2, 4), (2, 0, 2, 4), (.6, 2, 2, 2), (0, 0, 2, 0)),
    '4': ((0, 4, 0, 2), (0, 2, 2, 2), (2, 0, 2, 4)),
    '5': ((0, 4, 2, 4), (0, 2, 0, 4), (0, 2, 2, 2), (2, 0, 2, 2), (0, 0, 2, 0)),
    '6': ((0, 0, 0, 4), (0, 4, 2, 4), (0, 2, 2, 2), (2, 0, 2, 2), (0, 0, 2, 0)),
    '7': ((0, 4, 2, 4), (2, 4, 1, 0)),
    '8': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 4, 2, 4), (0, 2, 2, 2), (0, 0, 2, 0)),
    '9': ((0, 4, 2, 4), (0, 2, 0, 4), (2, 0, 2, 4), (0, 2, 2, 2), (0, 0, 2, 0)),
    '+': ((1, 1, 1, 3), (0, 2, 2, 2)),
    '-': ((0, 2, 2, 2),),
    '!': ((1, 1.4, 1, 4), (1, 0, 1, .5)),
    '>': ((0, 4, 2, 2), (2, 2, 0, 0)),
    '<': ((2, 4, 0, 2), (0, 2, 2, 0)),
    '/': ((0, 0, 2, 4),),
    '.': ((1, 0, 1, .5),),
}

# Invented street-script glyphs on a 2 x 2 grid.
SCRIPT = (
    ((0, 2, 2, 2), (1, 2, 1, 0), (0, 1, 2, 1)),
    ((0, 0, 0, 2), (0, 1, 2, 1), (2, 0, 2, 2)),
    ((0, 2, 2, 2), (2, 2, 0, 0), (0, 1, 1, 1)),
    ((0, 0, 2, 2), (0, 2, 2, 0)),
    ((0, 2, 2, 2), (0, 0, 2, 0), (1, 2, 1, 0)),
    ((0, 0, 0, 2), (0, 2, 2, 2), (2, 2, 2, 1), (1, 0, 2, 1)),
    ((1, 2, 0, 0), (1, 2, 2, 0), (0, 1, 2, 1)),
    ((0, 2, 0, 0), (0, 0, 2, 0), (1, 2, 1, 1), (2, 2, 2, 1)),
)


# ---- Geometry helpers --------------------------------------------------------------------------

def _cross2(o, a, b):
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def _area2(pts):
    return sum(pts[i - 1][0] * pts[i][1] - pts[i][0] * pts[i - 1][1] for i in range(len(pts))) / 2


def ear_clip(pts):
    """Triangles (index triples) of a simple 2D polygon, counter-clockwise."""
    idx = list(range(len(pts)))
    if _area2(pts) < 0:
        idx.reverse()
    tris = []
    while len(idx) > 3:
        m = len(idx)
        for k in range(m):
            i0, i1, i2 = idx[k - 1], idx[k], idx[(k + 1) % m]
            a, b, c = pts[i0], pts[i1], pts[i2]
            if _cross2(a, b, c) <= 1e-10:
                continue
            if any(_cross2(a, b, pts[j]) >= -1e-12 and _cross2(b, c, pts[j]) >= -1e-12 and
                   _cross2(c, a, pts[j]) >= -1e-12 for j in idx if j not in (i0, i1, i2)):
                continue
            tris.append((i0, i1, i2))
            idx.pop(k)
            break
        else:
            raise ValueError(f'The outline is not a simple polygon: {pts}')
    tris.append(tuple(idx))
    return tris


def extrude(p, pts, origin, right, up, d0, d1, role, cap=None, ao=0.0, back=True):
    """Extrude a 2D outline (a, b) in the plane (right, up) from depth d0 to d1 along right x up."""
    o, r, u = V(*origin), V(*right), V(*up)
    n = r.cross(u)
    front = [p.vert(o + r * a + u * b + n * d1) for a, b in pts]
    rear = [p.vert(o + r * a + u * b + n * d0) for a, b in pts]
    sign = 1 if _area2(pts) > 0 else -1
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        da, db = pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]
        p.face([rear[i], rear[j], front[j], front[i]], role, ao=ao, toward=(r * db - u * da) * sign)
    for tri in ear_clip(pts):
        p.face([front[i] for i in tri], cap or role, ao=ao, toward=n)
        if back:
            p.face([rear[i] for i in tri], cap or role, ao=ao, toward=-n)


def side_extrude(p, pts_zy, x0, x1, role, **kw):
    """Extrude an outline drawn in (z, y) along X from x0 to x1."""
    extrude(p, [(-z, y) for z, y in pts_zy], (0, 0, 0), (0, 0, -1), (0, 1, 0), x0, x1, role, **kw)


def cyl(p, a, b, r, role, n=6, r1=None, caps=True, ao=0.0):
    a, b = V(*a), V(*b)
    axis = (b - a).normalized()
    p.prism(a, b, r, r if r1 is None else r1, n, role, up=Z if abs(axis.y) > .9 else Y,
            cap_start=caps, cap_end=caps, ao=ao)


def cable(p, pts, r, role, n=3, ao=0.0):
    path = [V(*q) for q in pts]
    steps = [(b - a).normalized() for a, b in zip(path, path[1:]) if (b - a).length > 1e-6]
    up = max((Y, Z, X), key=lambda axis: min(1 - abs(d.dot(axis)) for d in steps))
    p.tube(path, [r] * len(path), n, role, up=up, ao=ao)


def sag(a, b, drop, k=6):
    """Points of a hanging cable from a to b with a sag of `drop` at the middle."""
    a, b = V(*a), V(*b)
    return [a + (b - a) * (i / k) - Y * (drop * 4 * (i / k) * (1 - i / k)) for i in range(k + 1)]


def section(z, yb, yt, wb, wt, c, cy=None):
    """An eight-point chamfered vehicle section at depth z."""
    c = max(.01, min(c, (yt - yb) / 2.1, wb * .9, wt * .9))
    pts = [(-wb + c, yb), (wb - c, yb), (wb, yb + c), (wt, yt - c), (wt - c, yt), (-wt + c, yt),
           (-wt, yt - c), (-wb, yb + c)]
    return [V(x, y, z) for x, y in pts]


def hull(p, stations, role, **kw):
    """Loft chamfered sections (z, y bottom, y top, half width bottom, half width top, chamfer)."""
    return p.loft([section(*s) for s in stations], role, cap_start=True, cap_end=True, **kw)


def thruster(p, x, y, z, r, role='metal', glow='eye', n=6):
    """A downward hover pod: a short drum with a glowing disc at its bottom (y is the disc)."""
    p.lathe([(r * .75, y), (r, y + .06), (r, y + .20), (r * .7, y + .26)], n, role, center=(x, 0, z),
            cap_start=False, cap_end=True)
    Face(p, (x, y - .002, z), X, (0, 0, 1)).disc(0, 0, r * .74, glow, n)


class Face:
    """Decals in the plane (right, up) through `origin`. They face right x up."""

    def __init__(self, p, origin, right, up):
        self.p, self.o, self.r, self.u = p, V(*origin), V(*right), V(*up)
        self.n = self.r.cross(self.u)

    def at(self, a, b, lift=0.0):
        return self.o + self.r * a + self.u * b + self.n * lift

    def rect(self, a, b, w, h, role, lift=.003, ao=0.0):
        quad(self.p, self.at(a, b, lift), self.r, self.u, w, h, role, ao)

    def bar(self, a, b, width, role, lift=.005, ao=0.0):
        plane_stroke(self.p, self.o + self.n * lift, self.r, self.u, self.n, a, b, width, role, ao)

    def poly(self, pts, role, lift=.004, ao=0.0):
        ids = [self.p.vert(self.at(a, b, lift)) for a, b in pts]
        for tri in ear_clip(pts):
            self.p.face([ids[i] for i in tri], role, ao=ao, toward=self.n)

    def disc(self, a, b, r, role, n=8, lift=.004, ao=0.0, squash=1.0):
        self.poly([(a + r * cos(2 * pi * i / n + pi / n), b + r * squash * sin(2 * pi * i / n + pi / n))
                   for i in range(n)], role, lift, ao)

    def plate(self, a, b, w, h, depth, role, corner=0.0, shrink=.86, lift=0.0, ao=0.0):
        self.p.plate(self.at(a, b, lift), self.n, self.u, w, h, depth, role, corner=corner, shrink=shrink, ao=ao)

    def word(self, text, a, b, height, role, lift=.006, weight=.2, ao=.2):
        unit = height / 4
        pitch = unit * 3.1
        left = a - (len(text) * pitch - unit) / 2
        for i, char in enumerate(text):
            ox = left + i * pitch
            for x0, y0, x1, y1 in GLYPHS.get(char, ()):
                self.bar((ox + x0 * unit, b - height / 2 + y0 * unit), (ox + x1 * unit, b - height / 2 + y1 * unit),
                         height * weight, role, lift, ao)

    def script(self, index, a, b, size, role, lift=.006, weight=.16):
        unit = size / 2
        for x0, y0, x1, y1 in SCRIPT[index % len(SCRIPT)]:
            self.bar((a - size / 2 + x0 * unit, b - size / 2 + y0 * unit), (a - size / 2 + x1 * unit, b - size / 2 + y1 * unit),
                     size * weight, role, lift)

    def stripes(self, a, b, w, h, role='accent', dark='secondary', n=None, lift=.003):
        """Hazard stripes: a band of `role` with slanted bars of `dark`."""
        self.rect(a, b, w, h, role, lift)
        n = n or max(2, int(w / (h * 1.3)))
        sw = min(h * .5, w / (2.2 * n))
        run = h * .55
        for i in range(n):
            x0 = a - w / 2 + sw * .7 + (w - run - sw * 1.4) * (i / max(1, n - 1))
            d = V(run, h, 0).normalized()
            s, e = (x0 + d.x * sw * .6, b - h / 2 + d.y * sw * .6), (x0 + run - d.x * sw * .6, b + h / 2 - d.y * sw * .6)
            self.bar(s, e, sw, dark, lift + .002)

    def screen(self, a, b, w, h, role='eye', bezel='secondary', depth=.03, lines=0, line_role='hair', lift=0.0):
        self.plate(a, b, w, h, depth, bezel, shrink=.94, lift=lift)
        self.rect(a, b, w - .05, h - .05, role, lift + depth + .002)
        for k in range(lines):
            ln = (w - .14) * (.45 + .5 * ((k * 37) % 10) / 10)
            y = b + h / 2 - .07 - k * (h - .12) / max(lines, 1)
            self.bar((a - w / 2 + .07, y), (a - w / 2 + .07 + ln, y), min(.025, h / 12), line_role, lift + depth + .006)


def front(p, z):
    return Face(p, (0, 0, z), X, Y)


def side(p, x, s=1):
    """The face of a plane at X = x that looks toward s * X. Decal (a, b) is (-s * z, y)."""
    return Face(p, (x, 0, 0), (0, 0, -s), Y)


def back(p, z):
    return Face(p, (0, 0, z), (-1, 0, 0), Y)


def top(p, y):
    return Face(p, (0, y, 0), X, (0, 0, -1))


def under(p, y):
    return Face(p, (0, y, 0), X, (0, 0, 1))


def tilted(p, origin, right, up):
    return Face(p, origin, V(*right).normalized(), V(*up).normalized())


# ============================================================================================
# 1. Interior hero machines
# ============================================================================================

@asset('arcade_cabinet', 'Zap Arcade Cabinet')
def arcade_cabinet(p):
    profile = [(-.40, 0), (.34, 0), (.34, .80), (.46, .92), (.42, 1.00), (.18, 1.08), (.12, 1.58), (.38, 1.70),
               (.38, 1.98), (-.40, 1.98)]
    for x0, x1 in ((-.40, -.33), (.33, .40)):
        side_extrude(p, profile, x0, x1, 'primary')
    box(p, (0, .99, -.37), (.66, 1.94, .05), 'secondary')
    box(p, (0, 1.95, -.01), (.66, .05, .76), 'secondary')
    # The lower front: coin door, kick plate with hazard stripes.
    box(p, (0, .44, .31), (.66, .80, .05), 'secondary')
    f = front(p, .335)
    f.plate(0, .52, .30, .38, .02, 'metal', shrink=.94)
    for a in (-.06, .06):
        f.rect(a, .60, .05, .10, 'eye', lift=.024)
        f.rect(a, .46, .07, .03, 'accent', lift=.024)
    f.stripes(0, .10, .64, .14)
    # Control deck with a stick and six buttons.
    side_extrude(p, [(.10, .86), (.44, .86), (.47, .93), (.18, 1.08), (.10, 1.06)], -.33, .33, 'metal')
    deck = tilted(p, (0, 1.005, .32), X, (0, .15, -.29))
    deck.rect(0, 0, .58, .22, 'secondary', lift=.004)
    for k, (a, b) in enumerate(((.02, .03), (.10, .05), (.18, .06), (.04, -.06), (.12, -.04), (.20, -.03))):
        deck.disc(a, b, .025, 'eye' if k % 3 == 0 else 'hair', n=6, lift=.008)
    stick = deck.at(-.16, 0, .005)
    cyl(p, stick, stick + deck.n * .10, .012, 'metal', n=4)
    p.lathe([(.001, 0), (.035, .02), (.035, .05), (.001, .07)], 6, 'hair',
            center=tuple(stick + deck.n * .08 - V(0, .035, 0)), cap_start=True, cap_end=True)
    # Tilted screen with a game on it and a lit marquee.
    scr = tilted(p, (0, 1.33, .155), X, (0, .50, -.06))
    scr.screen(0, 0, .58, .46, 'eye', depth=.025)
    for a, b, w in ((-.15, .10, .08), (.05, .14, .06), (.16, -.02, .07), (-.04, -.10, .05)):
        scr.rect(a, b, w, w * .6, 'hair', lift=.032)
    scr.poly([(-.03, -.17), (.03, -.17), (0, -.10)], 'skin', lift=.033)
    scr.bar((-.24, -.20), (.24, -.20), .015, 'skin', lift=.033)
    box(p, (0, 1.84, .30), (.66, .26, .12), 'secondary')
    m = front(p, .36)
    m.rect(0, 1.84, .62, .20, 'hair')
    m.word('ZAP', 0, 1.84, .13, 'eye', weight=.24)
    box(p, (0, 1.70, .34), (.70, .03, .10), 'eye')
    # Side art: a lightning bolt and two speed bars on each outer panel.
    for x, s in ((-.40, -1), (.40, 1)):
        sd = side(p, x, s)
        sd.poly([(-.05 * s - .06, 1.45), (-.05 * s + .10, 1.45), (-.05 * s, 1.18), (-.05 * s + .12, 1.18),
                 (-.05 * s - .14, .78), (-.05 * s - .03, 1.08), (-.05 * s - .14, 1.08)], 'eye')
        for b in (.40, .30):
            sd.bar((-.36, b), (.30, b), .04, 'accent')


@asset('cryo_pod', 'Cryo Stasis Tube')
def cryo_pod(p):
    p.lathe([(.62, 0), (.62, .12), (.56, .20), (.47, .22)], 8, 'secondary', cap_end=True)
    p.lathe([(.43, .22), (.43, 1.92)], 8, 'eye', cap_end=False)
    # A sleeper drawn on the front facet of the tube.
    fz = .43 * cos(pi / 8) + .002
    f = front(p, fz)
    f.disc(0, 1.62, .07, 'hair', n=6)
    f.poly([(-.12, 1.50), (.12, 1.50), (.08, 1.05), (-.08, 1.05)], 'hair')
    for s in (-1, 1):
        f.bar((s * .12, 1.48), (s * .15, 1.12), .045, 'hair')
        f.bar((s * .05, 1.05), (s * .06, .52), .06, 'hair')
    for a, b in ((-.10, 1.80), (.09, 1.74), (-.07, .40), (.10, .62)):
        f.rect(a, b, .03, .03, 'skin', lift=.006)
    for k in range(4):
        ang = pi / 4 + k * pi / 2
        cyl(p, (.47 * cos(ang), .20, .47 * sin(ang)), (.47 * cos(ang), 1.96, .47 * sin(ang)), .035, 'metal', n=4)
    p.lathe([(.48, 1.92), (.56, 2.00), (.56, 2.16), (.42, 2.26), (.20, 2.30)], 8, 'primary', cap_end=True)
    p.lathe([(.50, .24), (.50, .34)], 8, 'metal', cap_end=False)
    for b, w in ((.13, .70),):
        front(p, .60).stripes(0, b, w, .08)
    # Life support unit with a screen, gauges and orange hoses to the cap.
    box(p, (.86, .62, 0), (.36, 1.24, .46), 'primary', corner=.03)
    lf = front(p, .23)
    lf.screen(.86, .96, .26, .20, 'eye', lines=3)
    for b in (.66, .52):
        lf.disc(.80, b, .04, 'skin', n=6)
        lf.disc(.92, b, .04, 'skin', n=6)
    lf.stripes(.86, .14, .32, .10)
    box(p, (.86, 1.28, 0), (.30, .08, .36), 'metal')
    for dz, role in ((-.08, 'accent'), (.08, 'hair')):
        cable(p, [(.86, 1.28, dz), (.80, 1.70, dz), (.62, 2.05, dz), (.42, 2.20, dz)], .035, role, n=4)


@asset('server_racks', 'Twin Server Racks')
def server_racks(p):
    for x in (-.33, .33):
        box(p, (x, 1.02, 0), (.62, 2.04, .86), 'secondary', corner=.02)
        box(p, (x, .04, 0), (.64, .08, .88), 'metal')
        f = front(p, .432)
        f.rect(x, 1.06, .52, 1.84, 'hair', lift=.002)
        for k in range(7):
            b = .30 + k * .245
            f.plate(x, b, .48, .18, .02, 'metal', shrink=.95)
            for i in range(3):
                f.rect(x - .17 + i * .05, b, .03, .03, 'eye' if (i + k) % 3 else 'accent', lift=.024)
            f.bar((x + .02, b + .03), (x + .19, b + .03), .012, 'secondary', lift=.024)
            f.bar((x + .02, b - .03), (x + .19, b - .03), .012, 'secondary', lift=.024)
        cyl(p, (x + .23, .80, .46), (x + .23, 1.30, .46), .012, 'skin', n=4)
        f.rect(x, 2.00, .50, .04, 'eye', lift=.002)
        for s in (-1, 1):
            sd = side(p, x + s * .31, s)
            for k in range(5):
                sd.bar((-.30, 1.35 + k * .08), (.30, 1.35 + k * .08), .03, 'metal')
            if s * x > 0:
                sd.plate(0, .55, .46, .30, .015, 'accent', shrink=.9)
                sd.word('42' if x < 0 else '43', 0, .55, .14, 'secondary')
    # A cable tray across the tops with three cable loops.
    box(p, (0, 2.24, -.12), (1.40, .06, .30), 'metal')
    for x in (-.60, .60):
        box(p, (x, 2.13, -.12), (.04, .18, .04), 'metal')
    for k, role in enumerate(('accent', 'primary', 'skin')):
        z = -.20 + k * .08
        cable(p, [(-.70, 2.28, z), (-.40, 2.30, z), (0, 2.28, z), (.40, 2.30, z), (.70, 2.27, z)], .025, role)
        cable(p, [(-.33 + k * .10, 2.04, -.20 + k * .03), (-.30 + k * .10, 2.16, -.14), (-.28 + k * .10, 2.26, -.12)],
              .02, role)


@asset('vending_snack', 'Snax Vending Machine')
def vending_snack(p):
    # Synty Cyber City armored cyber-vending machine: chamfered shell, angled marquee visor,
    # recessed 3D stocked display bay, sculpted keypad console, and armored dispense chute.
    W, D, H = .96, .78, 1.94
    zf = D / 2
    # Stepped dark kick-plinth with angled front bumper and hazard band.
    box(p, (0, .06, -.01), (W - .02, .12, D - .04), 'secondary', corner=.03)
    # Main chamfered armored body with recessed front frame surround.
    box(p, (0, H / 2 + .04, -.04), (W, H - .08, D - .08), 'primary', corner=.06, bevel=.025)
    # Front armored surround pillars, top fascia, and bottom armored apron framing a real recessed bay.
    box(p, (-.43, 1.08, zf - .02), (.10, 1.48, .12), 'primary', corner=.02)
    box(p, (.31, 1.08, zf - .02), (.34, 1.48, .12), 'primary', corner=.02)
    box(p, (0, 1.85, zf - .01), (W, .18, .14), 'primary', corner=.03)
    box(p, (0, .24, zf - .02), (W, .32, .12), 'primary', corner=.03)
    # Deep recessed illuminated glass display bay with real 3D snacks, cans, and glowing inner LEDs.
    f = front(p, zf - .08)
    f.rect(-.12, 1.08, .64, 1.38, 'hair', lift=.002)
    for sx in (-.42, .18):
        box(p, (sx, 1.08, zf - .01), (.02, 1.36, .02), 'eye')
    box(p, (-.12, 1.75, zf - .01), (.62, .02, .02), 'eye')
    goods = ('accent', 'skin', 'eye', 'accent', 'skin')
    for k in range(5):
        b = .50 + k * .27
        box(p, (-.12, b - .06, zf - .03), (.60, .022, .12), 'metal')
        box(p, (-.12, b - .05, zf + .025), (.58, .018, .015), 'secondary')
        for i in range(4):
            gx = -.33 + i * .14
            role = goods[(i + k * 2) % 5]
            if (i + k) % 2 == 0:
                p.lathe([(.032, b - .048), (.034, b + .072), (.026, b + .082)], 6, role,
                        center=(gx, 0, zf - .02), cap_end=True)
            else:
                box(p, (gx, b + .02, zf - .02), (.085, .13, .065), role, corner=.01)
    # Outer metallic bevel frame around display window.
    for a in (-.43, .19):
        box(p, (a, 1.08, zf + .035), (.03, 1.40, .035), 'metal')
    for y in (.39, 1.77):
        box(p, (-.12, y, zf + .035), (.66, .03, .035), 'metal')
    # Sculpted keypad console column: glowing mini screen, 3D buttons, card tap, coin return.
    fo = front(p, zf + .04)
    fo.plate(.34, 1.18, .22, .66, .025, 'secondary', corner=.02, shrink=.94)
    fo.rect(.34, 1.40, .16, .10, 'eye', lift=.028)
    for r in range(4):
        for c in range(3):
            box(p, (.28 + c * .055, 1.26 - r * .065, zf + .072), (.035, .035, .02),
                'skin' if r < 3 else 'accent')
    box(p, (.34, .95, zf + .068), (.12, .08, .025), 'metal')
    fo.rect(.34, .95, .08, .04, 'eye', lift=.042)
    box(p, (.34, .82, zf + .062), (.05, .09, .025), 'metal')
    # Deep recessed armored dispense chute with hinged metal flap.
    fo.plate(-.12, .24, .60, .18, .03, 'secondary', corner=.02, shrink=.94)
    box(p, (-.12, .24, zf + .065), (.50, .10, .02), 'metal')
    box(p, (-.12, .28, zf + .078), (.46, .025, .02), 'accent')
    # Angled Synty top marquee visor hood with glowing header panel + cyber-cat / SNAX relief.
    box(p, (0, H + .10, .02), (W + .04, .24, D - .02), 'secondary', corner=.04)
    box(p, (0, H + .10, zf + .02), (W + .02, .22, .06), 'accent', corner=.03)
    hf = front(p, zf + .052)
    hf.rect(0, H + .10, W - .08, .16, 'hair', lift=0)
    hf.rect(0, H + .17, W - .10, .02, 'eye', lift=.003)
    hf.rect(0, H + .03, W - .10, .02, 'eye', lift=.003)
    hf.word('SNAX', 0, H + .10, .105, 'eye', lift=.004, weight=.26)
    # Side armored cheeks, diagonal glowing cyber stripes, and lower cooling louvres.
    for s in (-1, 1):
        box(p, (s * (W / 2 + .01), 1.06, -.02), (.03, 1.62, .62), 'secondary', corner=.04)
        sd = side(p, s * (W / 2 + .025), s)
        sd.bar((-.28, .36), (.14, 1.72), .10, 'accent')
        sd.bar((-.08, .34), (.28, 1.36), .045, 'eye')
        for k in range(5):
            box(p, (s * (W / 2 + .025), .30 + k * .065, -.14), (.02, .025, .36), 'metal')
    fo.stripes(0, .06, W - .06, .07)


@asset('vending_drink', 'Kold Drink Vending Machine')
def vending_drink(p):
    W, D, H = .92, .80, 2.0
    box(p, (0, H / 2, 0), (W, H, D), 'primary', corner=.04)
    zf = D / 2
    f = front(p, zf)
    f.plate(-.12, 1.12, .62, 1.50, .02, 'hair', shrink=.97)
    # A big drink can with a label, a straw of light and bubbles.
    can = [(-.34, .62), (.10, .62), (.14, .70), (.14, 1.52), (.10, 1.62), (-.34, 1.62), (-.38, 1.52), (-.38, .70)]
    f.poly(can, 'skin', lift=.026)
    f.poly([(-.38, .96), (.14, 1.08), (.14, 1.28), (-.38, 1.16)], 'accent', lift=.030)
    f.rect(-.12, 1.66, .38, .04, 'metal', lift=.030)
    for a, b, r in ((.06, 1.78, .04), (-.06, 1.84, .03), (.12, 1.92, .025), (-.30, 1.80, .03)):
        f.disc(a, b, r, 'eye', n=6, lift=.028)
    f.word('KOLD', -.12, 1.12, .12, 'secondary', lift=.034, weight=.26)
    # A column of lit selection buttons, a coin slot and the dispense bay.
    f.plate(.33, 1.10, .18, 1.10, .02, 'secondary', shrink=.97)
    for k in range(6):
        f.rect(.33, 1.56 - k * .14, .11, .08, 'eye' if k % 2 == 0 else 'accent', lift=.024)
    f.rect(.33, .62, .03, .08, 'metal', lift=.024)
    f.plate(0, .26, .70, .20, .02, 'secondary', shrink=.95)
    f.rect(0, .26, .60, .10, 'metal', lift=.024)
    box(p, (0, H + .02, 0), (W + .04, .04, D + .04), 'metal')
    f.rect(0, 1.95, W - .08, .06, 'eye', lift=.002)
    f.stripes(0, .06, W - .06, .08)
    for s in (-1, 1):
        sd = side(p, s * W / 2, s)
        sd.word('KOLD', 0, 1.40, .20, 'skin', weight=.22)
        sd.bar((-.36, .80), (.36, .80), .08, 'accent')


@asset('ripper_chair', 'Ripperdoc Surgery Rig')
def ripper_chair(p):
    # The chair: pedestal, reclined seat in three pads, arm rests and straps.
    p.lathe([(.36, 0), (.36, .06), (.12, .10), (.10, .44), (.16, .50)], 6, 'metal', cap_end=True)
    box(p, (0, .55, 0), (.62, .10, 1.10), 'secondary')
    box(p, (0, .66, .05), (.56, .14, .60), 'primary', bevel=.03)
    box(p, (0, .80, .62), (.50, .12, .56), 'primary', bevel=.03, right=X, up=V(0, 1, -.45))
    box(p, (0, 1.06, -.46), (.54, .14, .70), 'primary', bevel=.03, right=X, up=V(0, .55, .9))
    box(p, (0, 1.40, -.70), (.30, .12, .22), 'primary', bevel=.02, right=X, up=V(0, .55, .9))
    for s in (-1, 1):
        box(p, (s * .34, .82, -.05), (.08, .06, .52), 'metal')
        box(p, (s * .34, .72, -.05), (.04, .16, .04), 'metal')
        box(p, (s * .34, .86, .00), (.10, .04, .10), 'accent')
    box(p, (0, .75, .05), (.58, .03, .08), 'accent')
    box(p, (0, 1.06, -.40), (.56, .03, .08), 'accent', right=X, up=V(0, .55, .9))
    # Instrument tray on a stand with tools.
    cyl(p, (.80, 0, .45), (.80, .95, .45), .025, 'metal', n=4)
    p.lathe([(.18, 0), (.18, .03), (.03, .05)], 5, 'secondary', center=(.80, 0, .45), cap_end=True)
    box(p, (.64, .98, .45), (.48, .04, .34), 'metal')
    box(p, (.64, 1.01, .45), (.44, .02, .30), 'skin')
    for k, (dz, role) in enumerate(((-.08, 'metal'), (0, 'accent'), (.08, 'metal'))):
        cyl(p, (.48 + k * .03, 1.035, .45 + dz), (.66 + k * .04, 1.035, .45 + dz), .008, role, n=3)
    cyl(p, (.74, 1.04, .38), (.84, 1.04, .30), .018, 'eye', n=4)
    # Overhead surgical lamp on a column with two arms, and a vitals monitor.
    box(p, (-.80, .04, -.55), (.40, .08, .40), 'secondary')
    cyl(p, (-.80, .08, -.55), (-.80, 2.20, -.55), .05, 'metal')
    box(p, (-.80, 2.20, -.55), (.14, .12, .14), 'secondary')
    cyl(p, (-.80, 2.22, -.55), (-.20, 2.10, -.15), .035, 'metal', n=4)
    cyl(p, (-.20, 2.10, -.15), (.05, 1.95, .10), .03, 'metal', n=4)
    p.lathe([(.08, 2.02), (.34, 1.86), (.34, 1.80)], 8, 'primary', center=(.05, 0, .10), cap_start=True)
    under(p, 1.797).disc(.05, -.10, .28, 'eye', n=8, lift=0)
    cyl(p, (-.80, 1.30, -.55), (-.60, 1.40, -.30), .025, 'metal', n=4)
    box(p, (-.55, 1.45, -.25), (.40, .30, .05), 'secondary', right=V(1, 0, .6), up=Y)
    mon = tilted(p, (-.55, 1.45, -.22), (1, 0, .6), Y)
    mon.rect(0, 0, .34, .24, 'hair', lift=.006)
    mon.bar((-.15, 0), (-.05, 0), .012, 'eye', lift=.010)
    mon.bar((-.05, 0), (-.02, .08), .012, 'eye', lift=.010)
    mon.bar((-.02, .08), (.01, -.07), .012, 'eye', lift=.010)
    mon.bar((.01, -.07), (.04, 0), .012, 'eye', lift=.010)
    mon.bar((.04, 0), (.15, 0), .012, 'eye', lift=.010)
    cable(p, [(-.70, 1.38, -.42), (-.50, .80, -.30), (-.20, .62, -.20)], .02, 'accent')


@asset('noodle_stall', 'Night Noodle Stall')
def noodle_stall(p):
    W, D = 2.60, .86
    # Layered timber & steel recessed counter with framed under-counter panels, kick plinth, and glowing neon trim.
    box(p, (0, .07, 0), (W + .04, .14, D + .04), 'secondary')
    box(p, (0, .54, -.04), (W, .88, D - .08), 'primary')
    box(p, (0, 1.02, .08), (W + .10, .07, D + .22), 'metal', corner=.03)
    # Recessed lower serving alcove & under-counter LED strip.
    box(p, (0, .96, D / 2 + .08), (W - .06, .03, .03), 'eye')
    for x in (-W / 2 + .04, W / 2 - .04):
        box(p, (x, .54, .04), (.09, .90, D + .04), 'secondary')
    f = front(p, D / 2 - .04)
    for i in range(4):
        cx = -.94 + i * .625
        f.plate(cx, .54, .54, .68, .03, 'secondary', shrink=.95)
        f.plate(cx, .54, .46, .58, .045, 'hair', shrink=.94)
        f.rect(cx, .80, .38, .03, 'accent', lift=.05)
    # Inner recessed prep shelf behind counter with bowls, spice jars, and bottles.
    box(p, (0, .48, -.28), (W - .24, .04, .34), 'metal')
    for k in range(5):
        p.lathe([(.04, .50), (.05, .64), (.02, .68)], 6, 'accent' if k % 2 else 'skin',
                center=(-.80 + k * .38, 0, -.26), cap_end=True)
    # Twin steaming broth vats with ladles, noodle strainer rack, stacked bowls, and condiment tray.
    for x in (-.78, -.26):
        p.lathe([(.20, 1.06), (.22, 1.38), (.19, 1.44), (.14, 1.46)], 8, 'metal', center=(x, 0, -.08), cap_end=True)
        p.lathe([(.23, 1.28), (.23, 1.32)], 8, 'secondary', center=(x, 0, -.08))
        cyl(p, (x + .06, 1.32, -.08), (x + .14, 1.66, -.16), .012, 'metal', n=4)
        # Rising sculpted steam wisps from each broth vat.
        for dy, r, dx in ((1.62, .11, -.02), (1.84, .14, .04), (2.06, .10, -.03)):
            p.lathe([(.02, dy - r), (r, dy), (.02, dy + r * .9)], 5, 'skin', center=(x + dx, 0, -.08), cap_end=True)
    # Stacked ceramic ramen bowls with soup & chopsticks + condiment caddy.
    for k in range(3):
        p.lathe([(.06, 1.06 + k * .065), (.13, 1.12 + k * .065)], 8, 'skin', center=(.36, 0, .06),
                cap_start=True, cap_end=True)
    for bx in (.68, 1.02):
        p.lathe([(.06, 1.06), (.13, 1.14)], 8, 'skin', center=(bx, 0, .28), cap_start=True, cap_end=True)
        p.lathe([(.11, 1.135), (.11, 1.14)], 8, 'accent', center=(bx, 0, .28), cap_end=True)
        cyl(p, (bx - .02, 1.14, .30), (bx + .14, 1.24, .18), .007, 'metal', n=3)
    box(p, (.86, 1.10, -.12), (.36, .08, .22), 'secondary')
    for k, (dx, role) in enumerate(((-.10, 'accent'), (0, 'skin'), (.10, 'hair'))):
        p.lathe([(.035, 1.14), (.035, 1.26), (.015, 1.30)], 6, role, center=(.86 + dx, 0, -.12), cap_end=True)
    # Corner posts with diagonal awning struts & corrugated steel canopy roof.
    for x in (-1.22, 1.22):
        box(p, (x, 1.34, -.36), (.09, 2.68, .09), 'secondary')
        box(p, (x, 1.20, .38), (.07, 2.40, .07), 'secondary')
        cyl(p, (x, 1.92, -.34), (x, 2.44, .46), .026, 'metal', n=4)
    box(p, (0, 2.48, .02), (W + .46, .06, 1.34), 'metal', right=X, up=V(0, 1, .18))
    for k in range(9):
        rx = -1.40 + k * .35
        box(p, (rx, 2.52, .02), (.05, .04, 1.34), 'secondary', right=X, up=V(0, 1, .18))
    box(p, (0, 2.35, .68), (W + .46, .14, .05), 'accent')
    # Hanging stainless exhaust hood with slatted grease filters and ribbed rooftop exhaust vent duct.
    box(p, (-.48, 2.18, -.08), (1.30, .28, .66), 'metal', taper=(.72, .72))
    box(p, (-.48, 2.03, -.08), (1.16, .025, .06), 'eye')
    for k in range(4):
        box(p, (-.96 + k * .32, 2.05, -.12), (.24, .02, .42), 'secondary')
    box(p, (-.48, 2.66, -.18), (.34, .66, .34), 'metal', corner=.03)
    for y in (2.52, 2.74):
        box(p, (-.48, y, -.18), (.38, .05, .38), 'secondary')
    # Backlit glowing menu lightbox + side neon blade sign.
    box(p, (.22, 1.88, -.38), (1.76, .54, .08), 'secondary')
    mb = front(p, -.335)
    mb.rect(.22, 1.88, 1.66, .46, 'eye', lift=.002)
    for i in range(5):
        mb.script(i * 3, -.46 + i * .30, 1.94, .15, 'secondary')
        mb.rect(-.46 + i * .30, 1.73, .16, .045, 'accent', lift=.006)
    # Swaying split noren curtains along front eaves.
    nf = front(p, .42)
    for i in range(7):
        a = -1.02 + i * .34
        nf.rect(a, 2.06, .28, .42, 'hair', lift=0)
        nf.script(i, a, 2.10, .13, 'skin', lift=.003)
    # Four glowing hanging paper lanterns with top/bottom caps, suspension cords, and tassels.
    for x in (-1.12, -.38, .38, 1.12):
        cyl(p, (x, 2.20, .62), (x, 2.34, .62), .012, 'metal', n=4)
        p.lathe([(.05, 1.80), (.15, 1.90), (.16, 2.06), (.05, 2.18)], 8, 'eye', center=(x, 0, .62),
                cap_start=True, cap_end=True)
        for y in (1.79, 2.18):
            p.lathe([(.07, y), (.07, y + .03)], 8, 'secondary', center=(x, 0, .62), cap_end=True)
        cyl(p, (x, 1.66, .62), (x, 1.79, .62), .014, 'accent', n=4)
    # Four detailed bar stools with cushioned seats, footrest rings, and low curved backrests.
    for x in (-.96, -.32, .32, .96):
        p.lathe([(.18, .66), (.19, .73)], 8, 'accent', center=(x, 0, .86), cap_start=True, cap_end=True)
        p.lathe([(.19, 0), (.19, .03), (.05, .06)], 8, 'secondary', center=(x, 0, .86), cap_end=True)
        cyl(p, (x, .04, .86), (x, .66, .86), .032, 'metal', n=6)
        p.lathe([(.16, .22), (.16, .25)], 8, 'metal', center=(x, 0, .86))
        box(p, (x, .86, 1.03), (.28, .18, .04), 'primary', corner=.02)
        for dx in (-.09, .09):
            cyl(p, (x + dx, .69, .99), (x + dx, .82, 1.02), .012, 'metal', n=4)


@asset('cyber_desk', 'Netrunner Multi-Screen Desk')
def cyber_desk(p):
    # An L desk with a lit front edge, three screens, a tower and a gaming chair.
    box(p, (0, .74, 0), (2.00, .05, .80), 'secondary')
    box(p, (0, .70, .40), (2.00, .03, .02), 'eye')
    box(p, (.80, .74, .70), (.40, .05, .60), 'secondary')
    for x, z in ((-.96, -.36), (-.96, .36), (.96, -.36), (.96, .96)):
        box(p, (x, .36, z), (.05, .72, .05), 'metal')
    box(p, (0, .40, -.38), (1.80, .40, .03), 'metal')
    for k, (x, yaw) in enumerate(((-.62, -28), (0, 0), (.62, 28))):
        r = V(cos(radians(yaw)), 0, sin(radians(yaw)))
        c = V(x, 1.12, -.18 + abs(yaw) / 200)
        box(p, tuple(c), (.60, .36, .04), 'secondary', right=r, up=Y)
        sc = Face(p, c + r.cross(Y) * .021, r, Y)
        sc.rect(0, 0, .56, .32, 'eye' if k != 1 else 'hair', lift=0)
        for i in range(4):
            sc.bar((-.24, .11 - i * .07), (-.24 + .14 + (i * 7 % 5) * .06, .11 - i * .07), .018,
                   'hair' if k != 1 else 'eye', lift=.004)
        cyl(p, tuple(c - Y * .18 - r.cross(Y) * -.06), tuple(c - Y * .38 - r.cross(Y) * -.06), .02, 'metal', n=4)
        p.lathe([(.10, .765), (.10, .78)], 5, 'metal', center=(c.x, 0, c.z + .06), cap_end=True)
    box(p, (0, .775, .12), (.56, .02, .18), 'metal')
    for i in range(3):
        box(p, (0, .79, .07 + i * .05), (.50, .01, .02), 'skin')
    box(p, (.40, .78, .14), (.08, .02, .12), 'metal')
    p.lathe([(.04, .765), (.04, .89)], 6, 'accent', center=(-.48, 0, .16), cap_end=True)
    # Tower under the desk with a lit side window.
    box(p, (-.70, .26, -.10), (.24, .52, .50), 'secondary')
    side(p, -.58, 1).rect(.0, .28, .36, .34, 'eye')
    front(p, .152).disc(-.70, .38, .06, 'hair', n=6)
    cable(p, [(-.62, 1.0, -.30), (-.62, .78, -.36), (-.55, .30, -.36), (-.40, .03, -.20), (.10, .03, -.10)], .02, 'accent')
    cable(p, [(0, .94, -.30), (.10, .76, -.36), (.20, .30, -.36), (.30, .03, -.10), (.70, .03, .10)], .02, 'hair')
    # The chair: five-star base, seat, tall back, armrests.
    c = V(.10, 0, .75)
    for k in range(5):
        ang = k * 2 * pi / 5
        cyl(p, (c.x, .08, c.z), (c.x + .30 * cos(ang), .05, c.z + .30 * sin(ang)), .025, 'metal', n=4)
        cyl(p, (c.x + .30 * cos(ang), .05, c.z + .30 * sin(ang)), (c.x + .30 * cos(ang), 0, c.z + .30 * sin(ang)),
            .03, 'secondary', n=4)
    cyl(p, (c.x, .08, c.z), (c.x, .44, c.z), .03, 'metal', n=5)
    box(p, (c.x, .48, c.z), (.52, .10, .50), 'primary', bevel=.02)
    box(p, (c.x, .92, c.z + .30), (.50, .80, .10), 'primary', bevel=.02, right=X, up=V(0, 1, .14))
    box(p, (c.x, .88, c.z + .25), (.30, .60, .02), 'accent', right=X, up=V(0, 1, .14))
    for s in (-1, 1):
        box(p, (c.x + s * .28, .66, c.z), (.06, .04, .34), 'secondary')
        box(p, (c.x + s * .28, .58, c.z + .08), (.03, .16, .03), 'metal')


@asset('grocery_cooler', 'Backlit Grocery Cooler')
def grocery_cooler(p):
    W, D, H = 2.40, .76, 2.10
    # An open shell: back, sides, a header and a base, so the lit back wall shows.
    box(p, (0, H / 2, -D / 2 + .03), (W, H, .06), 'secondary')
    for s in (-1, 1):
        box(p, (s * (W / 2 - .04), H / 2, 0), (.08, H, D), 'secondary')
    box(p, (0, H - .09, 0), (W, .18, D), 'secondary')
    box(p, (0, .12, 0), (W, .24, D), 'secondary')
    front(p, -D / 2 + .062).rect(0, 1.08, W - .16, 1.66, 'eye', lift=0)
    goods = ('primary', 'accent', 'hair', 'skin', 'metal', 'primary', 'hair')
    f = front(p, -.14)
    for k in range(4):
        b = .38 + k * .40
        box(p, (0, b - .02, -.06), (W - .16, .025, .60), 'metal')
        for i in range(14):
            a = -1.02 + i * .157
            role = goods[(i + k * 3) % 7]
            if (i + k) % 3 == 0:
                f.poly([(a - .04, b), (a + .04, b), (a + .04, b + .16), (a + .015, b + .22), (a + .015, b + .27),
                        (a - .015, b + .27), (a - .015, b + .22), (a - .04, b + .16)], role, lift=0)
            else:
                f.rect(a, b + .10, .12, .20 - (i % 2) * .05, role, lift=0)
    for i in range(10):
        front(p, .02).rect(-.95 + i * .21, .38 + (i % 4) * .40 + .07, .12, .14, ('accent', 'skin', 'primary')[i % 3], lift=0)
    # Three glass doors: mullions, handles and a lit header with the words.
    zf = D / 2
    for a in (-1.16, -.40, .40, 1.16):
        box(p, (a, 1.08, zf - .02), (.06, 1.70, .05), 'metal')
    box(p, (0, 1.94, zf - .02), (W - .1, .05, .05), 'metal')
    box(p, (0, .24, zf - .02), (W - .1, .05, .05), 'metal')
    for a in (-.48, .32, 1.08):
        cyl(p, (a, .80, zf + .03), (a, 1.40, zf + .03), .015, 'skin', n=4)
    hf = front(p, zf)
    hf.rect(0, 2.02, W - .10, .12, 'hair', lift=.002)
    hf.word('COLD', -.60, 2.02, .08, 'eye', weight=.26)
    hf.word('24', .70, 2.02, .08, 'eye', weight=.26)
    for i in range(10):
        hf.bar((-1.0 + i * .22, .08), (-.92 + i * .22, .16), .03, 'metal')


@asset('med_scanner', 'Full-Body Med Scanner')
def med_scanner(p):
    # A ring gantry on a pedestal over a sliding bed, and a side console.
    n, ro, ri, d, cy = 12, 1.02, .78, .44, 1.20
    rings = []
    for r, z in ((ro, -d / 2), (ro, d / 2), (ri, d / 2), (ri, -d / 2)):
        rings.append([V(r * cos(2 * pi * i / n + pi / n), cy + r * sin(2 * pi * i / n + pi / n), z) for i in range(n)])
    p.loft(rings + [rings[0]], 'primary', band_regions=['primary', 'skin', 'eye', 'skin'])
    fr = front(p, d / 2 + .002)
    fr.stripes(0, .38, .90, .10)
    for k in range(3):
        a = -.30 + k * .30
        fr.rect(a, cy + .88, .10, .04, 'accent', lift=.0)
    box(p, (0, .20, 0), (1.40, .40, .60), 'secondary', corner=.04)
    box(p, (0, .42, .30), (1.20, .04, .02), 'eye')
    # Bed: pedestal, carriage, cushion and a head bolster.
    box(p, (0, .35, 1.00), (.50, .70, 1.10), 'secondary', corner=.03)
    box(p, (0, .74, .55), (.66, .08, 2.20), 'metal')
    box(p, (0, .82, .65), (.58, .08, 1.80), 'skin', bevel=.02)
    box(p, (0, .89, -.10), (.36, .06, .24), 'skin', bevel=.02)
    for s in (-1, 1):
        box(p, (s * .34, .72, .55), (.02, .04, 2.10), 'accent')
    # Console with a tilted screen.
    box(p, (1.10, .50, .90), (.40, 1.00, .40), 'primary', corner=.03)
    box(p, (1.10, 1.10, .92), (.42, .26, .30), 'secondary', right=X, up=V(0, 1, .7))
    con = tilted(p, (1.10, 1.12, 1.03), X, (0, 1, -.7))
    con.rect(0, 0, .36, .20, 'eye', lift=.012)
    for i in range(3):
        con.bar((-.15, .06 - i * .05), (.05 + i * .03, .06 - i * .05), .012, 'secondary', lift=.016)


@asset('robot_arm', 'Robotic Assembly Arm Station')
def robot_arm(p):
    # Base plate with a hazard ring, turret, two arm links, a wrist and a claw.
    p.lathe([(.80, 0), (.80, .06), (.72, .10)], 8, 'secondary', cap_end=True)
    t = top(p, .101)
    for k in range(8):
        ang = 2 * pi * k / 8
        a0, a1 = (.50 * cos(ang), .50 * sin(ang)), (.66 * cos(ang + .30), .66 * sin(ang + .30))
        t.bar(a0, a1, .07, 'accent', lift=0)
    p.lathe([(.36, .10), (.36, .30), (.28, .38), (.24, .38)], 8, 'primary', cap_end=True)
    p.lathe([(.22, .38), (.22, .56)], 6, 'metal', cap_end=True)
    shoulder, elbow, wrist = V(0, .66, 0), V(0, 1.55, .42), V(0, 1.42, 1.10)
    cyl(p, (-.20, .66, 0), (.20, .66, 0), .16, 'secondary', n=8)
    for s in (-1, 1):
        cyl(p, (s * .24, .66, 0), (s * .26, .66, 0), .10, 'accent', n=6)
    u1 = (elbow - shoulder).normalized()
    box(p, tuple((shoulder + elbow) / 2), (.26, (elbow - shoulder).length, .22), 'primary', bevel=.03, right=X, up=u1)
    cyl(p, (-.17, 1.55, .42), (.17, 1.55, .42), .12, 'secondary', n=8)
    u2 = (wrist - elbow).normalized()
    box(p, tuple((elbow + wrist) / 2), (.20, (wrist - elbow).length, .18), 'primary', bevel=.03, right=X, up=u2)
    for s in (-1, 1):
        cyl(p, (s * .16, .78, .06), (s * .16, 1.30, .32), .03, 'metal', n=4)
        cyl(p, (s * .16, 1.30, .32), (s * .16, 1.48, .40), .045, 'skin', n=4)
    side(p, .131, 1).stripes(-.27, 1.12, .40, .08)
    side(p, -.131, -1).stripes(.27, 1.12, .40, .08)
    cyl(p, (0, 1.44, 1.06), (0, 1.26, 1.18), .09, 'secondary', n=6)
    cyl(p, (0, 1.26, 1.18), (0, 1.18, 1.22), .11, 'metal', n=6)
    for k in range(3):
        ang = k * 2 * pi / 3
        o = V(.08 * cos(ang), 1.18, 1.22 + .08 * sin(ang))
        cyl(p, tuple(o), tuple(o + V(.05 * cos(ang), -.14, .05 * sin(ang))), .025, 'metal', n=4)
        cyl(p, tuple(o + V(.05 * cos(ang), -.14, .05 * sin(ang))), tuple(o + V(0, -.24, 0)), .02, 'accent', n=4)
    p.lathe([(.001, 1.16), (.05, 1.17), (.001, 1.18)], 4, 'eye', center=(0, 0, 1.22))
    cable(p, [(.20, .60, -.10), (.18, 1.0, .05), (.15, 1.50, .30), (.12, 1.50, .70), (.08, 1.40, 1.05)], .025, 'hair')
    # The control pedestal with a screen and a red stop button.
    box(p, (-.95, .55, .55), (.36, 1.10, .30), 'secondary', corner=.03)
    box(p, (-.95, 1.12, .58), (.40, .06, .34), 'metal', right=X, up=V(0, 1, .4))
    cf = tilted(p, (-.95, 1.155, .60), X, (0, .4, -1))
    cf.rect(-.05, 0, .22, .16, 'eye', lift=.006)
    cf.disc(.13, .04, .035, 'accent', n=6, lift=.008)
    front(p, .702).stripes(-.95, .12, .32, .10)


# ============================================================================================
# 2. Interior dressing clusters
# ============================================================================================

def floor_face(p, x, z, angle, y=.003):
    """A floor decal frame at (x, z) turned by `angle` degrees about Y. It faces up."""
    a = radians(angle)
    return Face(p, (x, y, z), (cos(a), 0, sin(a)), (sin(a), 0, -cos(a)))


@asset('floor_rug_clutter', 'Lounge Rug and Floor Clutter')
def floor_rug_clutter(p):
    box(p, (0, .01, 0), (2.40, .02, 1.60), 'primary')
    t = top(p, .02)
    for a0, b0, a1, b1 in ((-1.05, .65, 1.05, .65), (-1.05, -.65, 1.05, -.65), (-1.05, -.65, -1.05, .65),
                           (1.05, -.65, 1.05, .65)):
        t.bar((a0, b0), (a1, b1), .06, 'hair', lift=.001)
    t.poly([(-.55, 0), (0, .38), (.55, 0), (0, -.38)], 'accent', lift=.001)
    t.poly([(-.28, 0), (0, .19), (.28, 0), (0, -.19)], 'hair', lift=.002)
    for k in range(5):
        a = -.85 + k * .10
        t.bar((a, -.45), (a + .05, -.35), .03, 'skin', lift=.001)
        t.bar((-a, .45), (-a - .05, .35), .03, 'skin', lift=.001)
    for s in (-1, 1):
        for k in range(7):
            b = -.66 + k * .22
            t.bar((s * 1.20, b), (s * 1.28, b), .03, 'skin', lift=-.019)
    # Two floor cushions, a crate table with a noodle cup, a can and a game pad.
    box(p, (-.72, .09, .20), (.56, .14, .56), 'skin', bevel=.04)
    box(p, (.80, .09, -.30), (.52, .14, .52), 'hair', bevel=.04, right=V(cos(.3), 0, sin(.3)))
    box(p, (.05, .19, -.05), (.66, .34, .44), 'secondary')
    front(p, .171).rect(.05, .19, .58, .06, 'metal')
    top(p, .36).rect(.05, .05, .60, .38, 'metal', lift=0)
    p.lathe([(.05, .36), (.065, .48), (.068, .49)], 6, 'accent', center=(-.12, 0, -.10), cap_start=True, cap_end=True)
    cyl(p, (.18, .36, -.12), (.18, .48, -.12), .033, 'eye', n=6)
    box(p, (.20, .375, .07), (.16, .03, .09), 'secondary', right=V(cos(.5), 0, sin(.5)))
    # Loose sheets, a sleeping cable and a speaker cube.
    for x, z, ang, role in ((-.30, .55, 20, 'skin'), (-.10, .62, -15, 'skin'), (.55, .45, 40, 'skin'),
                            (1.30, .40, -30, 'skin'), (-1.35, -.50, 10, 'skin')):
        floor_face(p, x, z, ang, y=.024 if abs(x) < 1.2 else .004).rect(0, 0, .21, .29, role, lift=0)
    cable(p, [(-1.25, .02, -.70), (-.80, .03, -.60), (-.40, .03, -.70), (0, .03, -.55), (.10, .20, -.27)], .015, 'secondary')
    box(p, (-1.0, .17, -.45), (.30, .30, .30), 'secondary', corner=.03)
    front(p, -.299).disc(-1.0, .17, .10, 'eye', n=8)
    front(p, -.299).disc(-1.0, .17, .05, 'secondary', n=6, lift=.008)


@asset('cable_run', 'Floor Cable Run and Ramp')
def cable_run(p):
    # Four cables wander along X, pass under a hazard ramp and end in a junction box.
    for k, role in enumerate(('accent', 'secondary', 'hair', 'primary')):
        z0 = -.12 + k * .08
        pts = [(-2.0, .03, z0 + .02 * k), (-1.4, .03, z0 + .10 * sin(k)), (-.8, .03, z0 - .06), (-.4, .03, z0),
               (.4, .03, z0), (.9, .03, z0 + .08 * cos(k)), (1.40, .03, z0 + .05), (1.70, .10, -.04 + k * .03)]
        cable(p, pts, .026, role)
    extrude(p, [(-.38, 0), (.38, 0), (.16, .10), (-.16, .10)], (0, 0, 0), X, Y, -.42, .42, 'secondary')
    t = top(p, .101)
    t.stripes(0, 0, .30, .82, n=4)
    for x in (-1.2, -.7, .9):
        box(p, (x, .03, -.02), (.04, .07, .40), 'metal')
    box(p, (1.86, .22, -.02), (.32, .44, .40), 'metal', corner=.03)
    fb = front(p, .18)
    fb.rect(1.86, .30, .22, .16, 'secondary')
    fb.rect(1.80, .14, .04, .04, 'eye', lift=.006)
    fb.rect(1.90, .14, .04, .04, 'accent', lift=.006)
    top(p, .441).stripes(1.86, .02, .28, .10)
    box(p, (-2.0, .02, -.0), (.10, .04, .46), 'secondary')


@asset('paper_clutter', 'Boxes and Paper Clutter')
def paper_clutter(p):
    # Two opened cardboard boxes with flaps, a pizza box stack and paper balls.
    for x, z, w, h, d, ang in ((-.55, -.10, .55, .40, .45, 10), (.10, -.30, .45, .32, .38, -20)):
        r = V(cos(radians(ang)), 0, sin(radians(ang)))
        fwd = r.cross(Y) * -1
        c = V(x, h / 2, z)
        box(p, tuple(c), (w, h, d), 'primary', right=r)
        for sgn in (-1, 1):
            e = c + fwd * (sgn * d / 2) + Y * h / 2
            box(p, tuple(e + fwd * (sgn * .08) + Y * .05), (w - .02, .01, .18), 'primary', right=r,
                up=(Y + fwd * (sgn * 1.4)).normalized())
        Face(p, tuple(c + fwd * (d / 2 + .002)), r, Y).rect(0, .04, w * .5, .05, 'accent', lift=0)
        Face(p, tuple(c + Y * (h / 2 - .02)), r, fwd * -1).rect(0, 0, w - .04, d - .04, 'secondary', lift=0)
    for k in range(3):
        box(p, (.65, .025 + k * .05, .25), (.44, .045, .44), 'skin', right=V(cos(.2 * k), 0, sin(.2 * k)))
    top(p, .151).disc(.65, -.25, .12, 'accent', n=6, lift=0)
    top(p, .151).word('PIZ', .65, -.25, .06, 'secondary', lift=.002)
    for x, z in ((-.20, .35), (.30, .52), (-.75, .40), (.95, -.25)):
        p.lathe([(.001, 0), (.07, .02), (.08, .07), (.04, .12), (.001, .13)], 4, 'skin', center=(x, 0, z),
                cap_start=True, cap_end=True, phase=x * 3)
    for x, z in ((.40, .10), (-.95, -.30)):
        p.lathe([(.04, 0), (.05, .14)], 5, 'hair', center=(x, 0, z), cap_start=True, cap_end=True)
    cyl(p, (-.35, .035, .70), (-.18, .035, .62), .033, 'eye', n=6)
    for x, z, ang in ((-.05, .70, 25), (.55, .70, -10), (-.95, .20, 60), (1.0, .30, -40), (.20, .30, 5)):
        floor_face(p, x, z, ang).rect(0, 0, .21, .29, 'skin', lift=0)
    # A cracked monitor face-down and its cable.
    box(p, (-.95, .12, .55), (.50, .20, .14), 'secondary', right=V(1, 0, 0), up=V(0, .4, 1))
    cable(p, [(-.70, .05, .55), (-.50, .02, .75), (-.20, .02, .90)], .012, 'secondary')


@asset('wall_conduit', 'Wall Conduit and Breaker Panel')
def wall_conduit(p):
    # A wall piece: conduits along the top, a breaker box, a poster, a screen and a vent.
    for y, z, r, role in ((2.40, .07, .05, 'accent'), (2.26, .07, .04, 'primary'), (2.14, .06, .03, 'metal')):
        cyl(p, (-1.20, y, z), (1.20, y, z), r, role, n=6)
    for x in (-1.0, -.1, .8):
        box(p, (x, 2.27, .05), (.06, .36, .12), 'secondary')
    cyl(p, (.62, 2.40, .07), (.62, 1.62, .07), .05, 'accent', n=6)
    box(p, (.62, 2.40, .07), (.13, .13, .13), 'accent')
    box(p, (.62, 1.20, .10), (.60, .84, .20), 'secondary', corner=.02)
    f = front(p, .20)
    f.plate(.62, 1.20, .52, .74, .015, 'metal', shrink=.96)
    f.stripes(.62, 1.48, .44, .10, lift=.018)
    for k in range(3):
        f.rect(.48 + k * .14, 1.30, .06, .05, 'eye' if k < 2 else 'hair', lift=.018)
    f.rect(.62, .98, .40, .03, 'secondary', lift=.018)
    for k in range(1, 4):
        f.rect(.42 + k * .1, 1.05, .05, .16, 'skin', lift=.018)
    f.rect(.86, 1.10, .03, .16, 'accent', lift=.018)
    box(p, (-.10, 1.95, .06), (.24, .22, .12), 'secondary')
    front(p, .12).rect(-.10, 1.95, .06, .06, 'eye')
    # The poster and a small status screen.
    pf = front(p, .004)
    pf.rect(-.70, 1.35, .62, .86, 'skin', lift=0)
    pf.rect(-.70, 1.48, .52, .48, 'hair', lift=.002)
    pf.poly([(-.88, 1.26), (-.52, 1.26), (-.60, 1.48), (-.70, 1.66), (-.80, 1.48)], 'primary', lift=.004)
    pf.disc(-.70, 1.58, .06, 'skin', n=6, lift=.006)
    pf.word('WORK', -.70, 1.06, .09, 'secondary', lift=.004)
    pf.bar((-.95, .97), (-.45, .97), .02, 'accent', lift=.004)
    pf.poly([(-.40, 1.78), (-.40, 1.60), (-.52, 1.78)], 'metal', lift=.006)
    sf = front(p, 0)
    sf.screen(-.10, 1.40, .34, .24, 'eye', depth=.05, lines=3, line_role='secondary')
    # A louvred vent and a cable that drops from the conduit to a floor box.
    sf.plate(-.40, .40, .62, .40, .03, 'secondary', shrink=.95)
    for k in range(5):
        sf.bar((-.66, .27 + k * .065), (-.14, .27 + k * .065), .03, 'metal', lift=.034)
    cable(p, [(.20, 2.14, .06), (.24, 1.70, .14), (.20, 1.10, .16), (.10, .30, .10), (.10, .05, .12)], .02, 'secondary')
    box(p, (.10, .08, .12), (.20, .16, .16), 'metal')


@asset('wall_screens', 'Wall Screen and Shelf Cluster')
def wall_screens(p):
    f = front(p, 0)
    # A large map screen on a bracket with two tilted side screens.
    f.screen(0, 1.70, 1.50, .84, 'eye', depth=.06)
    g = front(p, .068)
    for a0, b0, a1, b1 in ((-.60, 1.40, -.20, 1.80), (-.20, 1.80, .30, 1.60), (.30, 1.60, .60, 1.95),
                           (-.40, 1.95, .10, 1.45), (.10, 1.45, .55, 1.40)):
        g.bar((a0, b0), (a1, b1), .025, 'hair')
    for a, b in ((-.20, 1.80), (.30, 1.60), (.10, 1.45)):
        g.disc(a, b, .04, 'accent', n=6, lift=.008)
    g.rect(-.50, 2.00, .36, .06, 'secondary')
    for s in (-1, 1):
        box(p, (s * 1.02, 1.70, .10), (.20, .04, .04), 'metal')
        c = V(s * 1.22, 1.70, .22)
        r = V(cos(radians(s * 25)), 0, sin(radians(s * 25)))
        box(p, tuple(c), (.42, .30, .04), 'secondary', right=r)
        Face(p, c + r.cross(Y) * .021, r, Y).rect(0, 0, .38, .26, 'hair', lift=0)
        sc = Face(p, c + r.cross(Y) * .021, r, Y)
        for i in range(3):
            sc.bar((-.15, .07 - i * .07), (.05 + i * .03, .07 - i * .07), .02, 'eye', lift=.004)
    # A shelf with boxes, a lamp strip under it and two posters.
    box(p, (0, .95, .18), (2.20, .04, .36), 'metal')
    for x in (-.95, .95):
        box(p, (x, .86, .12), (.04, .16, .24), 'secondary')
    under(p, .929).rect(0, -.30, 2.0, .04, 'eye', lift=0)
    for x, w, h, role in ((-.80, .30, .24, 'primary'), (-.48, .22, .30, 'accent'), (.35, .40, .20, 'skin'),
                          (.75, .18, .34, 'hair')):
        box(p, (x, .97 + h / 2, .18), (w, h, .26), role)
    pf = front(p, .003)
    pf.rect(-.70, .45, .50, .66, 'accent', lift=0)
    pf.word('NO', -.70, .58, .14, 'secondary', lift=.002)
    pf.word('SLEEP', -.70, .32, .08, 'secondary', lift=.002)
    pf.poly([(.42, .12), (.90, .12), (.90, .64), (.70, .78), (.55, .60), (.42, .70)], 'skin', lift=0)
    pf.disc(.66, .40, .14, 'primary', n=6, lift=.002)
    pf.bar((.48, .20), (.84, .20), .03, 'hair', lift=.002)
    cable(p, [(0, 1.28, .03), (.10, 1.10, .05), (.05, .60, .04), (.10, .02, .06)], .018, 'secondary')


@asset('led_crown', 'Ceiling LED Crown Run')
def led_crown(p):
    # A 4 m cornice for the top of a wall: a lit under-lip, a cable tray and hangers.
    side_extrude(p, [(0, 0), (.06, 0), (.06, .06), (.24, .14), (.26, .22), (0, .22)], -2.0, 2.0, 'secondary')
    tilted(p, (0, .10, .15), X, (0, .08, -.18)).rect(0, 0, 3.96, .10, 'eye', lift=.002)
    under(p, -.001).rect(0, .03, 3.96, .05, 'metal', lift=0)
    for k in range(5):
        x = -1.6 + k * .8
        front(p, .061).rect(x, .03, .05, .05, 'accent')
        tilted(p, (x, .10, .15), X, (0, .08, -.18)).rect(0, 0, .04, .12, 'metal', lift=.004)
    # Tray on top with three cables that loop out at one end.
    box(p, (0, .25, .12), (4.0, .04, .22), 'metal')
    for x in (-1.9, 1.9):
        box(p, (x, .29, .12), (.04, .08, .22), 'metal')
    for k, role in enumerate(('accent', 'hair', 'primary')):
        z = .05 + k * .06
        cable(p, [(-2.0, .30, z), (-1.0, .29, z), (0, .30, z), (1.2, .29, z), (1.6, .29, z + .05)], .02, role)
        cable(p, sag((1.6, .29, z + .05), (2.0, .10 + k * .04, .30 + k * .02), .25, 4), .018, role)
    p.lathe([(.001, -.10), (.07, -.06), (.08, 0)], 6, 'secondary', center=(-1.2, 0, .14), cap_end=True)
    p.lathe([(.001, -.09), (.05, -.06)], 6, 'eye', center=(-1.2, 0, .14))


@asset('tool_wall', 'Pegboard Tool Wall and Bench')
def tool_wall(p):
    box(p, (0, 1.55, .02), (1.80, 1.10, .04), 'metal')
    f = front(p, .04)
    for r in range(4):
        for c in range(9):
            if (r + c) % 2 == 0:
                f.rect(-.80 + c * .20, 1.10 + r * .30, .025, .025, 'secondary')
    # Wrenches, a hammer, a hand saw, screwdrivers and a coil of cable.
    for k in range(3):
        a = -.75 + k * .12
        f.bar((a, 1.30), (a, 1.80 - k * .08), .035, 'accent')
        f.poly([(a - .05, 1.80 - k * .08), (a + .05, 1.80 - k * .08), (a + .05, 1.90 - k * .08), (a + .015, 1.86 - k * .08),
                (a - .015, 1.86 - k * .08), (a - .05, 1.90 - k * .08)], 'accent', lift=.006)
    f.bar((-.30, 1.30), (-.30, 1.80), .04, 'primary')
    f.rect(-.30, 1.82, .18, .07, 'secondary', lift=.008)
    f.poly([(-.05, 1.30), (.35, 1.40), (.35, 1.78), (-.05, 1.70)], 'skin', lift=.005)
    f.rect(.38, 1.58, .10, .26, 'primary', lift=.007)
    for k in range(4):
        a = .55 + k * .08
        f.bar((a, 1.70), (a, 1.86), .04, ('primary', 'accent', 'hair', 'primary')[k])
        f.bar((a, 1.40), (a, 1.70), .012, 'skin')
    cyl(p, (.30, 1.20, .07), (.50, 1.20, .07), .08, 'hair', n=8)
    # The bench with a drawer pedestal, a vise and a task lamp.
    box(p, (0, .90, .36), (1.80, .06, .70), 'primary')
    for x in (-.85, .85):
        box(p, (x, .44, .62), (.06, .88, .06), 'secondary')
    box(p, (.55, .44, .36), (.60, .80, .64), 'secondary', corner=.02)
    df = front(p, .681)
    for k in range(3):
        df.plate(.55, .20 + k * .25, .54, .20, .015, 'metal', shrink=.95)
        df.rect(.55, .23 + k * .25, .16, .03, 'accent', lift=.018)
    box(p, (-.55, .98, .58), (.20, .10, .16), 'hair')
    box(p, (-.55, 1.05, .66), (.26, .06, .08), 'hair')
    cyl(p, (-.55, 1.02, .76), (-.55, 1.02, .86), .015, 'metal', n=4)
    box(p, (0, .96, .50), (.30, .04, .20), 'accent')
    cyl(p, (.85, .93, .10), (.85, 1.35, .30), .02, 'metal', n=4)
    cyl(p, (.85, 1.35, .30), (.70, 1.30, .55), .02, 'metal', n=4)
    p.lathe([(.04, 1.34), (.12, 1.22), (.12, 1.20)], 6, 'secondary', center=(.70, 0, .55), cap_start=True)
    under(p, 1.199).disc(.70, -.55, .10, 'eye', n=6, lift=0)
    top(p, .931).stripes(0, -.69, 1.76, .06, n=10)


@asset('crate_stack', 'Hard Case Crate Stack')
def crate_stack(p):
    # Pallet: runners and slats.
    for z in (-.42, 0, .42):
        box(p, (-.15, .05, z), (1.30, .10, .10), 'skin')
    for k in range(5):
        box(p, (-.15 - .52 + k * .26, .125, 0), (.18, .05, 1.0), 'skin')
    # A large armoured case with ribs, latches, stripes and a stencil.
    box(p, (-.15, .55, 0), (1.20, .80, .86), 'primary', bevel=.04)
    for x in (-.55, .25):
        box(p, (x, .55, 0), (.07, .82, .90), 'secondary')
    f = front(p, .432)
    f.stripes(-.15, .26, 1.0, .10, lift=.004)
    f.word('07', .08, .62, .20, 'skin', weight=.22)
    for x in (-.40, .05):
        f.rect(x, .86, .08, .10, 'accent', lift=.025)
    f.rect(-.35, .64, .25, .12, 'secondary', lift=.004)
    side(p, .45, 1).word('CARGO', 0, .60, .14, 'skin', weight=.2)
    # A smaller case turned on top, a third case beside and a barrel.
    r = V(cos(.25), 0, sin(.25))
    box(p, (-.20, 1.17, -.05), (.80, .44, .56), 'accent', bevel=.03, right=r)
    for k in (-1, 1):
        box(p, tuple(V(-.20, 1.17, -.05) + r * (k * .24)), (.05, .46, .58), 'secondary', right=r)
    rf = Face(p, V(-.20, 1.17, -.05) + r.cross(Y) * -.283, r, Y)
    rf.rect(0, .05, .30, .10, 'secondary', lift=0)
    rf.rect(0, .05, .06, .05, 'eye', lift=.003)
    box(p, (.80, .30, .25), (.60, .60, .50), 'hair', bevel=.03)
    front(p, .501).stripes(.80, .52, .52, .08, lift=0)
    front(p, .501).rect(.80, .25, .30, .14, 'skin', lift=0)
    p.lathe([(.26, 0), (.28, .04), (.28, .86), (.26, .90)], 8, 'secondary', center=(.85, 0, -.40), cap_end=True)
    for y in (.25, .62):
        p.lathe([(.285, y), (.285, y + .08)], 8, 'accent', center=(.85, 0, -.40))
    top(p, .901).disc(.85, .40, .07, 'metal', n=6, lift=0)


@asset('comms_cabinets', 'Low Comms Cabinet Row')
def comms_cabinets(p):
    for k, x in enumerate((-.66, 0, .66)):
        box(p, (x, .56, 0), (.62, 1.12, .62), 'secondary', corner=.02)
        box(p, (x, .03, 0), (.64, .06, .64), 'metal')
        f = front(p, .31)
        f.rect(x, .08, .58, .06, 'accent')
        if k == 0:
            f.plate(x, .78, .46, .46, .02, 'metal', shrink=.95)
            f.disc(x, .78, .19, 'hair', n=8, lift=.022)
            for i in range(4):
                ang = i * pi / 2 + .4
                f.bar((x, .78), (x + .17 * cos(ang), .78 + .17 * sin(ang)), .05, 'metal', lift=.026)
            for i in range(5):
                f.bar((x - .22, .30 + i * .06), (x + .22, .30 + i * .06), .025, 'metal')
        elif k == 1:
            for r in range(4):
                f.rect(x, .96 - r * .16, .52, .10, 'hair')
                for c in range(6):
                    f.rect(x - .20 + c * .08, .96 - r * .16, .03, .03, 'eye' if (r + c) % 3 else 'accent', lift=.006)
            for c, role in enumerate(('accent', 'primary', 'skin', 'eye')):
                a = x - .18 + c * .12
                cable(p, sag((a, .96 - (c % 4) * .16, .33), (a + .05, .20, .35), -.05, 3), .012, role)
        else:
            f.screen(x, .86, .34, .16, 'eye', depth=.02, lines=1, line_role='secondary')
            for i in range(4):
                f.rect(x - .18 + i * .12, .58, .08, .14, 'primary' if i < 3 else 'hair')
            f.word('UPS', x, .34, .09, 'skin')
    box(p, (0, 1.17, -.05), (.40, .08, .26), 'metal')
    for s in (-1, 1):
        cyl(p, (s * .16, 1.21, -.15), (s * .20, 1.45, -.15), .012, 'secondary', n=3)
    front(p, .081).rect(0, 1.17, .30, .03, 'eye')


# ============================================================================================
# 3. Vehicles
# ============================================================================================

def slope_face(p, z0, y0, z1, y1, x=0.0):
    """A decal frame on a slope that rises from (z1, y1) to (z0, y0) in the YZ plane. It faces up and forward."""
    a, b = V(x, y0, z0), V(x, y1, z1)
    up = (a - b).normalized()
    return Face(p, (a + b) / 2, X, up)


def armour_side(p, s, yb, yt, wb, wt, c):
    """The decal frame of a sloped hull side between the chamfers (s = 1 for +X)."""
    lo, hi = V(s * wb, yb + c, 0), V(s * wt, yt - c, 0)
    up = (hi - lo).normalized()
    return Face(p, (lo + hi) / 2, (0, 0, -s), up)


def hover_pads(p, xs, zs, y, r, pylon_top):
    for x in xs:
        for z in zs:
            thruster(p, x, y, z, r)
            box(p, (x, (y + .26 + pylon_top) / 2, z), (r * .9, pylon_top - y - .26 + .02, r * 1.2), 'secondary')


@asset('med_van', 'Medic Hover Van')
def med_van(p):
    yb, W = .40, 1.0
    hull(p, [(-2.50, yb + .06, 2.22, W - .05, W - .05, .14), (-2.40, yb, 2.32, W, W, .16), (1.00, yb, 2.32, W, W, .16),
             (1.85, yb, 1.42, W, W, .16), (2.32, yb, 1.22, W, W - .02, .16), (2.52, yb + .10, 1.05, W - .06, W - .10, .12)],
         'primary')
    # Windscreen, side glass, door seams, a red stripe, crosses and the word on both sides.
    ws = slope_face(p, 1.0, 2.32, 1.85, 1.42)
    ws.rect(0, 0, 1.72, 1.02, 'hair', lift=.006)
    ws.rect(0, .45, 1.80, .06, 'secondary', lift=.010)
    for s in (-1, 1):
        sd = side(p, s * W, s)
        sd.poly([(-s * 1.00, 1.48), (-s * 1.70, 1.48), (-s * 1.70, 2.12), (-s * 1.02, 2.12)], 'hair', lift=.004)
        sd.rect(0, 1.06, 4.70, .16, 'accent')
        sd.bar((-s * .85, .62), (-s * .85, 2.16), .02, 'secondary')
        sd.bar((s * 1.20, .62), (s * 1.20, 2.16), .02, 'secondary')
        sd.rect(s * .30, 1.62, .46, .14, 'accent', lift=.006)
        sd.rect(s * .30, 1.62, .14, .46, 'accent', lift=.006)
        sd.word('MEDIC', s * .30, .78, .14, 'secondary', weight=.22)
        sd.rect(s * 2.35, 1.45, .10, .50, 'accent', lift=.004)
    # Roof: a light bar, an AC pod and an antenna.
    box(p, (0, 2.38, .70), (1.50, .12, .26), 'secondary', corner=.04)
    lb = front(p, .832)
    for k in range(5):
        lb.rect(-.60 + k * .30, 2.38, .24, .08, 'eye' if k % 2 == 0 else 'accent', lift=.0)
    box(p, (0, 2.42, -1.20), (.90, .18, .90), 'metal', bevel=.03)
    top(p, 2.511).disc(0, 1.20, .28, 'secondary', n=8, lift=0)
    cyl(p, (.70, 2.32, -2.0), (.70, 2.80, -2.0), .012, 'metal', n=3)
    # Nose: lamps, grille and a bumper. Rear: doors, chevrons and tail lamps.
    nf = front(p, 2.52)
    for s in (-1, 1):
        nf.rect(s * .62, .80, .42, .14, 'eye')
        nf.rect(s * .62, .62, .30, .06, 'accent')
    for k in range(4):
        nf.rect(0, .60 + k * .08, .60, .03, 'secondary')
    box(p, (0, .50, 2.56), (1.90, .14, .14), 'metal', corner=.03)
    bk = back(p, -2.50)
    bk.bar((0, .62), (0, 2.10), .03, 'secondary')
    bk.stripes(0, .80, 1.70, .22, role='accent', dark='primary', n=6)
    for s in (-1, 1):
        bk.rect(s * .82, 1.50, .14, .40, 'accent')
        bk.rect(s * .20, 1.50, .06, .20, 'metal')
        box(p, (s * 1.06, 1.92, 1.40), (.12, .20, .06), 'secondary')
    # Underside: chassis plate, ribs and four hover pods.
    u = under(p, yb - .002)
    u.rect(0, 0, 1.60, 4.40, 'metal', lift=0)
    for k in range(3):
        u.rect(0, -1.2 + k * 1.2, 1.70, .10, 'secondary')
    hover_pads(p, (-.68, .68), (-1.55, 1.50), .04, .26, yb)


@asset('police_van', 'Armoured Patrol Van')
def police_van(p):
    yb, wb, wt, c = .42, 1.05, .86, .14
    hull(p, [(-2.55, yb + .04, 2.20, wb - .04, wt - .04, c), (-2.45, yb, 2.30, wb, wt, c), (.90, yb, 2.30, wb, wt, c),
             (1.70, yb, 1.62, wb, wt + .04, c), (2.40, yb, 1.30, wb, wt + .06, c),
             (2.62, yb + .12, 1.10, wb - .08, wt, .10)], 'primary')
    ws = slope_face(p, .90, 2.30, 1.70, 1.62)
    ws.rect(0, 0, 1.40, .90, 'hair', lift=.006)
    for k in range(4):
        ws.bar((-.60 + k * .40, -.42), (-.60 + k * .40, .42), .05, 'secondary', lift=.012)
    for s in (-1, 1):
        sd = armour_side(p, s, yb, 2.30, wb, wt, c)
        sd.rect(-s * 1.30, .50, .90, .34, 'hair')
        for k in range(2):
            sd.bar((-s * (1.20 + k * .20), .34), (-s * (1.20 + k * .20), .66), .04, 'secondary')
        sd.rect(s * .40, .50, 1.40, .34, 'hair')
        for k in range(3):
            sd.bar((s * (.10 + k * .30), .34), (s * (.10 + k * .30), .66), .04, 'secondary')
        sd.rect(0, -.10, 4.80, .26, 'skin')
        sd.word('POLICE', 0, -.10, .18, 'primary', weight=.24)
        sd.rect(0, -.55, 4.70, .06, 'accent')
        sd.bar((-s * .80, -.80), (-s * .80, .80), .02, 'secondary')
    # Push bumper with a lamp bar, a long light bar and a roof spotlight.
    for s in (-1, 1):
        cyl(p, (s * .78, .55, 2.55), (s * .78, .55, 2.95), .05, 'metal', n=4, caps=False)
        cyl(p, (s * .78, .45, 2.95), (s * .78, 1.20, 2.95), .06, 'metal', n=4)
    for y in (.60, 1.00):
        cyl(p, (-.90, y, 2.98), (.90, y, 2.98), .05, 'metal', n=4)
    for k in range(3):
        cyl(p, (-.30 + k * .30, .60, 2.98), (-.30 + k * .30, 1.00, 2.98), .03, 'secondary', n=4, caps=False)
    nf = front(p, 2.62)
    for s in (-1, 1):
        nf.rect(s * .60, .82, .34, .12, 'skin')
    box(p, (0, 2.38, .40), (1.50, .14, .28), 'secondary', corner=.04)
    lb = front(p, .542)
    for k in range(6):
        lb.rect(-.62 + k * .25, 2.38, .20, .09, 'eye' if k < 3 else 'accent', lift=0)
    cyl(p, (.55, 2.30, -1.60), (.55, 2.50, -1.60), .04, 'metal', n=4)
    cyl(p, (.55, 2.56, -1.70), (.55, 2.56, -1.40), .10, 'secondary', n=5)
    front(p, -1.395).disc(.55, 2.56, .08, 'skin', n=6, lift=0)
    box(p, (-.30, 2.36, -1.20), (.70, .10, .80), 'metal')
    cyl(p, (-.70, 2.30, -2.30), (-.70, 3.0, -2.30), .012, 'metal', n=3, caps=False)
    bk = back(p, -2.55)
    bk.bar((0, .60), (0, 2.10), .03, 'secondary')
    for s in (-1, 1):
        bk.rect(s * .72, 1.70, .14, .30, 'accent')
        bk.rect(s * .35, 1.50, .40, .30, 'hair')
    bk.stripes(0, .70, 1.70, .16, n=4)
    u = under(p, yb - .002)
    u.rect(0, 0, 1.70, 4.60, 'metal', lift=0)
    hover_pads(p, (-.70, .70), (-1.60, 1.55), .04, .27, yb)


@asset('hover_coupe', 'Wedge Hover Coupe')
def hover_coupe(p):
    # Upgraded hero spinner coupe: sculpted multi-station hull, armored fender pods, engine louvres,
    # interior dash/canopy mullions, vectored thruster nacelles, rear diffuser fins, and twin afterburners.
    hull(p, [(-2.22, .40, .98, .80, .72, .11), (-2.06, .30, 1.04, .96, .82, .15), (-1.20, .28, 1.06, .98, .84, .16),
             (-.55, .28, 1.05, .98, .86, .16), (.80, .28, .84, .98, .88, .16), (1.88, .30, .62, .90, .80, .13),
             (2.26, .38, .50, .68, .58, .08)], 'primary')
    # Layered front splitter & recessed chin intake ducts.
    box(p, (0, .26, 2.12), (1.74, .06, .40), 'metal', corner=.05)
    for s in (-1, 1):
        box(p, (s * .56, .38, 2.08), (.46, .14, .26), 'secondary', corner=.03)
        for k in range(3):
            box(p, (s * .56, .34 + k * .04, 2.21), (.38, .018, .03), 'metal')
    # Multi-station faceted canopy with dark structural A/B/C pillars and roof scoop.
    p.loft([section(-1.42, .98, 1.01, .78, .74, .02), section(-.90, .98, 1.42, .80, .62, .14),
            section(.12, .94, 1.40, .82, .62, .14), section(.98, .80, .85, .84, .78, .02)], 'hair',
           cap_start=True, cap_end=True)
    box(p, (0, 1.42, -.45), (.38, .09, .54), 'secondary', corner=.03)
    front(p, -.18).rect(0, 1.42, .30, .05, 'hair')
    for s in (-1, 1):
        cyl(p, (s * .70, 1.38, -.88), (s * .68, 1.02, -1.40), .035, 'primary', n=5)
        cyl(p, (s * .70, 1.38, -.35), (s * .74, .98, -.38), .030, 'secondary', n=5)
        cyl(p, (s * .70, 1.38, .08), (s * .76, .86, .94), .035, 'primary', n=5)
        # Side mirrors, armored wheel-arch thruster shrouds, side air scoops & glowing sill trim.
        box(p, (s * .96, .92, .48), (.16, .08, .14), 'secondary', corner=.02)
        box(p, (s * 1.00, .46, 1.24), (.18, .28, .82), 'secondary', corner=.06)
        box(p, (s * 1.00, .50, -1.32), (.20, .32, .88), 'secondary', corner=.06)
        box(p, (s * .98, .56, -.22), (.16, .22, 1.10), 'metal', corner=.04)
        for k in range(3):
            box(p, (s * 1.07, .50 + k * .055, -.42), (.025, .02, .44), 'hair')
        sd = side(p, s * .98, s)
        sd.bar((-s * -1.90, .64), (-s * 1.90, .54), .07, 'accent')
        sd.poly([(-s * .20, .40), (s * .70, .40), (s * .95, .74), (s * .10, .74)], 'secondary')
        sd.bar((-s * -.85, .48), (-s * -.60, .72), .035, 'eye', lift=.008)
        box(p, (s * 1.01, .34, 0), (.04, .05, 2.85), 'eye')
    # Slatted rear engine deck louvres & recessed hood vents.
    for k in range(5):
        box(p, (0, 1.08 - k * .025, -1.05 - k * .18), (1.12 - k * .04, .04, .11), 'metal', right=X, up=V(0, 1, .35))
    for k in range(4):
        box(p, (0, .82 - k * .045, 1.02 + k * .20), (.78 - k * .06, .025, .08), 'secondary')
    # Rear wing on dual struts with vertical endplates, tail lamps, diffuser strakes, and twin afterburners.
    for s in (-1, 1):
        box(p, (s * .54, 1.12, -1.96), (.07, .24, .18), 'secondary')
        box(p, (s * .94, 1.24, -2.02), (.05, .22, .42), 'accent', corner=.02)
    box(p, (0, 1.25, -2.02), (1.88, .055, .38), 'primary', right=X, up=V(0, 1, -.14))
    box(p, (0, 1.22, -2.21), (1.88, .10, .035), 'accent')
    bk = back(p, -2.22)
    bk.rect(0, .78, 1.40, .09, 'skin')
    for x in (-.32, -.11, .11, .32):
        box(p, (x, .32, -2.14), (.04, .18, .28), 'metal')
    for s in (-1, 1):
        cyl(p, (s * .44, .54, -2.08), (s * .44, .54, -2.36), .14, 'metal', n=8)
        cyl(p, (s * .44, .54, -2.26), (s * .44, .54, -2.38), .10, 'secondary', n=8)
        back(p, -2.382).disc(s * -.44, .54, .095, 'eye', n=8, lift=0)
        for k in range(4):
            ang = k * pi / 2 + pi / 4
            box(p, (s * .44 + .14 * cos(ang), .54 + .14 * sin(ang), -2.22), (.035, .035, .24), 'secondary')
    nf = front(p, 2.26)
    nf.rect(0, .44, 1.08, .055, 'eye')
    for s in (-1, 1):
        nf.rect(s * .46, .42, .22, .055, 'skin', lift=.006)
    sl = slope_face(p, .80, .84, 1.88, .62)
    sl.rect(0, 0, .74, .62, 'secondary', lift=.004)
    sl.bar((-.32, -.22), (.32, -.22), .035, 'accent', lift=.008)
    u = under(p, .278)
    u.rect(0, 0, 1.56, 3.70, 'metal', lift=0)
    u.rect(0, -1.62, 1.08, .22, 'eye', lift=.002)
    hover_pads(p, (-.64, .64), (-1.36, 1.30), .04, .24, .30)


@asset('hover_truck', 'Hover Cargo Truck')
def hover_truck(p):
    # The cab.
    hull(p, [(1.40, .52, 2.50, 1.05, 1.0, .14), (2.20, .52, 2.50, 1.05, 1.0, .16), (2.80, .52, 1.70, 1.05, 1.02, .16),
             (3.10, .60, 1.40, 1.0, .96, .12)], 'primary')
    ws = slope_face(p, 2.20, 2.50, 2.80, 1.70)
    ws.rect(0, 0, 1.80, .82, 'hair', lift=.006)
    for s in (-1, 1):
        sd = side(p, s * 1.05, s)
        sd.poly([(-s * 1.55, 1.75), (-s * 2.15, 1.75), (-s * 2.15, 2.35), (-s * 1.60, 2.35)], 'hair')
        sd.bar((-s * 1.48, .70), (-s * 1.48, 2.40), .02, 'secondary')
        sd.rect(-s * 2.20, .72, 1.40, .08, 'accent')
        box(p, (s * 1.16, 1.90, 2.40), (.08, .28, .06), 'secondary')
        cyl(p, (s * .90, 1.90, 1.48), (s * .90, 3.00, 1.48), .06, 'metal', n=5)
    box(p, (0, 2.62, 1.80), (1.90, .24, .80), 'primary', right=X, up=V(0, 1, -.35))
    nf = front(p, 3.10)
    for s in (-1, 1):
        nf.rect(s * .62, .95, .40, .14, 'eye')
    for k in range(5):
        nf.rect(0, .80 + k * .10, .70, .04, 'secondary')
    box(p, (0, .62, 3.16), (2.00, .16, .14), 'metal', corner=.03)
    # The cargo box with ribs, a logo, chevrons and rear doors.
    box(p, (0, 1.70, -.85), (2.20, 2.30, 4.40), 'skin', corner=.05)
    for k in range(4):
        box(p, (0, 1.70, -2.75 + k * 1.30), (2.26, 2.32, .06), 'metal')
    for s in (-1, 1):
        sd = side(p, s * 1.10, s)
        sd.word('RAPID', s * .45, 2.05, .40, 'accent', weight=.22, lift=.04)
        sd.word('>>', -s * 1.30, 2.05, .40, 'eye', weight=.22, lift=.04)
        sd.rect(0, 1.0, 4.20, .10, 'accent', lift=.035)
    bk = back(p, -3.05)
    bk.bar((0, .70), (0, 2.80), .04, 'secondary')
    for s in (-1, 1):
        bk.bar((s * .30, 1.30), (s * .30, 2.0), .04, 'metal')
        bk.rect(s * .95, .78, .14, .24, 'accent')
    bk.stripes(0, .66, 2.0, .16, n=8)
    box(p, (0, .50, -.30), (1.40, .16, 6.40), 'secondary')
    hover_pads(p, (-.75, .75), (-2.30, 2.30), .04, .30, .42)


@asset('cargo_forklift', 'Cargo Forklift Loader')
def cargo_forklift(p):
    # Body, counterweight with stripes, seat and a steering wheel.
    hull(p, [(-1.10, .30, 1.10, .58, .52, .10), (-.90, .22, 1.14, .62, .56, .12), (.55, .22, .95, .62, .56, .12),
             (.75, .30, .82, .58, .54, .08)], 'primary')
    box(p, (0, .70, -1.12), (1.10, .70, .30), 'secondary', bevel=.04)
    back(p, -1.271).stripes(0, .70, 1.0, .40, role='primary', n=6)
    box(p, (0, 1.22, -.40), (.50, .12, .46), 'hair')
    box(p, (0, 1.50, -.62), (.50, .52, .10), 'hair', right=X, up=V(0, 1, -.2))
    cyl(p, (0, .95, .40), (0, 1.40, .18), .03, 'metal', n=4)
    cyl(p, (0, 1.42, .23), (0, 1.47, .13), .16, 'hair', n=6)
    # Overhead guard: four posts and a slatted roof with a beacon.
    for x in (-.52, .52):
        for z in (-.85, .40):
            cyl(p, (x, 1.05, z), (x * .96, 2.20, z * .98), .035, 'secondary', n=4)
    box(p, (0, 2.22, -.22), (1.14, .06, 1.40), 'secondary')
    for k in range(2):
        box(p, (0, 2.27, -.60 + k * .70), (1.06, .04, .12), 'metal')
    p.lathe([(.08, 2.25), (.07, 2.36), (.02, 2.42)], 6, 'eye', center=(.40, 0, -.70), cap_end=True)
    # Wheels with hubs.
    for x in (-.66, .66):
        for z, r in ((.42, .30), (-.78, .24)):
            cyl(p, (x - .12, r, z), (x + .12, r, z), r, 'hair', n=8)
            side(p, x + (.121 if x > 0 else -.121), 1 if x > 0 else -1).disc(-(z if x > 0 else -z), r, r * .5, 'metal', n=6)
    # Mast, carriage, forks, and a pallet with a crate.
    for x in (-.40, .40):
        box(p, (x, 1.30, .88), (.10, 2.60, .12), 'metal')
    for y in (.30, 2.50):
        box(p, (0, y, .88), (.90, .08, .10), 'secondary')
    box(p, (0, .70, .98), (.86, .50, .06), 'secondary')
    for x in (-.25, .25):
        box(p, (x, .48, 1.00), (.12, .40, .06), 'metal')
        box(p, (x, .29, 1.55), (.12, .04, 1.10), 'metal')
    for z in (1.15, 1.95):
        box(p, (0, .38, z), (1.0, .14, .10), 'skin')
    box(p, (0, .47, 1.55), (1.0, .04, 1.0), 'skin')
    box(p, (0, .82, 1.55), (.86, .66, .80), 'accent', bevel=.03)
    front(p, 1.951).stripes(0, .58, .80, .10, role='primary')
    front(p, 1.951).word('HEAVY', 0, .88, .10, 'secondary', weight=.22)


@asset('patrol_drone', 'Searchlight Patrol Drone')
def patrol_drone(p):
    H = 1.70
    # A body with a sensor dome, four arms with ducted rotors, skids and a searchlight cone.
    hull(p, [(-.42, H - .06, H + .14, .16, .20, .05), (-.30, H - .10, H + .20, .26, .24, .08),
             (.25, H - .10, H + .20, .26, .24, .08), (.44, H - .02, H + .12, .14, .16, .04)], 'primary')
    p.lathe([(.14, H + .19), (.11, H + .27), (.001, H + .30)], 6, 'metal', center=(0, 0, .05), cap_start=True)
    front(p, .443).rect(0, H + .05, .20, .06, 'hair')
    for sx in (-1, 1):
        for sz in (-1, 1):
            c = V(sx * .62, H + .06, sz * .52)
            cyl(p, (sx * .18, H + .05, sz * .14), tuple(c), .035, 'secondary', n=4)
            n_ = 8
            ro, ri, d = .30, .26, .08
            rings = [[V(c.x + r * cos(2 * pi * i / n_), c.y + y, c.z + r * sin(2 * pi * i / n_)) for i in range(n_)]
                     for r, y in ((ro, -d / 2), (ro, d / 2), (ri, d / 2), (ri, -d / 2))]
            p.loft(rings, 'primary', band_regions=['primary', 'accent', 'secondary'])
            cyl(p, tuple(c + V(0, -.02, 0)), tuple(c + V(0, .04, 0)), .04, 'metal', n=4)
            for ang in (.3, .3 + pi):
                d_ = V(cos(ang + sx), 0, sin(ang + sx))
                box(p, tuple(c + V(0, .03, 0) + d_ * .12), (.22, .01, .05), 'skin', right=d_)
            Face(p, c + V(0, -.041, 0), X, (0, 0, 1)).disc(0, 0, .03, 'hair', n=4, lift=0)
    for sx in (-1, 1):
        cyl(p, (sx * .14, H - .10, 0), (sx * .22, H - .30, 0), .02, 'secondary', n=3)
        cyl(p, (sx * .22, H - .30, -.30), (sx * .22, H - .30, .30), .025, 'metal', n=4)
    cyl(p, (0, H - .10, .28), (0, H - .24, .32), .05, 'metal', n=4)
    lamp = V(0, H - .30, .36)
    cyl(p, tuple(lamp + V(0, .08, -.04)), tuple(lamp - V(0, .06, -.03)), .10, 'secondary', n=6)
    p.loft([[V(lamp.x + .085 * cos(2 * pi * i / 6), lamp.y - .07, lamp.z + .03 + .085 * sin(2 * pi * i / 6)) for i in range(6)],
            [V(.55 * cos(2 * pi * i / 6), 0, .85 + .55 * sin(2 * pi * i / 6)) for i in range(6)]], 'eye', cap_start=True)
    side(p, .261, 1).stripes(0, H + .05, .40, .08)
    side(p, -.261, -1).stripes(0, H + .05, .40, .08)


# ============================================================================================
# 4. Signs and billboards (wall pieces: flat back at Z = 0)
# ============================================================================================

def chamfer_rect(w, h, c):
    return [(-w / 2 + c, -h / 2), (w / 2 - c, -h / 2), (w / 2, -h / 2 + c), (w / 2, h / 2 - c), (w / 2 - c, h / 2),
            (-w / 2 + c, h / 2), (-w / 2, h / 2 - c), (-w / 2, -h / 2 + c)]


def lightbox(p, cx, cy, w, h, depth, face_role='hair', frame='secondary', c=.06, z0=0.0, angle=0.0):
    """A chamfered framed lightbox. Return the Face of its front, centred on (cx, cy)."""
    t = radians(angle)
    r, u = V(cos(t), sin(t), 0), V(-sin(t), cos(t), 0)
    extrude(p, chamfer_rect(w, h, c), (cx, cy, 0), r, u, z0, z0 + depth, frame, back=False)
    f = Face(p, V(cx, cy, z0 + depth), r, u)
    f.poly(chamfer_rect(w - .08, h - .08, c * .7), face_role, lift=.003)
    return f


def ad_board(p, w, h, y, face_role):
    """A billboard: a deep frame with rails, two lamp arms, and a face. Return the face frame."""
    box(p, (0, y, .08), (w, h, .16), 'secondary')
    for sy in (-1, 1):
        box(p, (0, y + sy * (h / 2 + .03), .10), (w + .10, .06, .20), 'metal')
    f = front(p, .16)
    f.rect(0, y, w - .10, h - .10, face_role, lift=.002)
    for x in (-w / 3, w / 3):
        cyl(p, (x, y + h / 2 + .06, .12), (x, y + h / 2 + .28, .50), .02, 'metal', n=3)
        box(p, (x, y + h / 2 + .28, .52), (.30, .08, .14), 'secondary', right=X, up=V(0, 1, .5))
    return f


@asset('sign_glyph_stack', 'Stacked Glyph Neon Boards')
def sign_glyph_stack(p):
    box(p, (0, 1.70, .05), (.12, 3.40, .10), 'metal')
    for y in (.40, 3.0):
        box(p, (0, y, .14), (.20, .14, .20), 'secondary')
    boards = ((-.30, 2.75, .90, .80, 'eye', 3), (.35, 1.80, .80, 1.00, 'accent', 2), (-.20, .80, 1.10, .60, 'eye', 4))
    for k, (cx, cy, w, h, role, n) in enumerate(boards):
        f = lightbox(p, cx, cy, w, h, .14, 'hair', z0=.10, c=.08)
        f.rect(0, -h / 2 + .10, w - .20, .03, 'primary', lift=.006)
        for i in range(n):
            if n == 2:
                f.script(k * 3 + i, 0, h / 4 - i * h / 2.2 + .05, .30, role, weight=.18)
            else:
                f.script(k * 3 + i, -w / 2 + .18 + i * (w - .36) / max(1, n - 1), .04, min(.24, h * .38), role, weight=.18)
        f.bar((-w / 2 + .06, h / 2 - .06), (w / 2 - .06, h / 2 - .06), .025, 'eye' if role != 'eye' else 'accent', lift=.006)
    cyl(p, (0, 3.40, .10), (0, 3.62, .10), .03, 'metal', n=4)
    p.lathe([(.08, 3.60), (.10, 3.66), (.02, 3.72)], 6, 'eye', center=(0, 0, .10), cap_start=True, cap_end=True)


@asset('sign_ramen_tilt', 'Tilted Ramen Lightbox')
def sign_ramen_tilt(p):
    # A wall plate with two struts, and a chamfered lightbox hung at a slight angle.
    box(p, (0, 1.10, .02), (.80, .30, .04), 'metal')
    for x in (-.25, .25):
        cyl(p, (x, 1.10, .04), (x * 1.4, 1.20, .28), .03, 'metal', n=4)
    f = lightbox(p, 0, .95, 1.80, 1.00, .18, 'hair', z0=.28, c=.12, angle=-6)
    # Bowl, noodles, chopsticks and steam, and the word below.
    f.poly([(-.78, .25), (-.22, .25), (-.30, .05), (-.42, -.02), (-.58, -.02), (-.70, .05)], 'primary')
    f.bar((-.80, .26), (-.20, .26), .04, 'accent', lift=.008)
    for k in range(3):
        f.bar((-.66 + k * .12, .28), (-.62 + k * .12, .38), .02, 'skin', lift=.008)
    f.bar((-.40, .30), (-.20, .44), .025, 'accent', lift=.009)
    f.bar((-.36, .30), (-.18, .40), .025, 'accent', lift=.009)
    for k in range(3):
        a = -.62 + k * .12
        f.bar((a, .45), (a + .04, .52), .02, 'eye', lift=.008)
        f.bar((a + .04, .52), (a, .59), .02, 'eye', lift=.008)
    f.word('RAMEN', .36, .20, .26, 'eye', weight=.22)
    f.rect(.30, -.10, .80, .04, 'accent', lift=.006)
    for i in range(4):
        f.script(i + 2, .02 + i * .18, -.28, .12, 'skin', weight=.18)
    f.bar((-.82, -.40), (.82, -.40), .03, 'eye', lift=.006)


@asset('sign_exit_panels', 'Exit and Lift Light Panels')
def sign_exit_panels(p):
    box(p, (0, 1.20, .02), (.10, 1.60, .04), 'metal')
    up_ = lightbox(p, 0, 1.70, 1.50, .52, .12, 'hair', z0=.04, c=.05)
    up_.word('EXIT', -.14, 0, .26, 'eye', weight=.22)
    for k in range(3):
        a = .30 + k * .14
        up_.bar((a, .12), (a + .08, 0), .04, 'eye', lift=.008)
        up_.bar((a + .08, 0), (a, -.12), .04, 'eye', lift=.008)
    # A running figure on the left edge.
    up_.disc(-.64, .14, .035, 'skin', n=5)
    up_.bar((-.64, .10), (-.62, -.02), .03, 'skin')
    up_.bar((-.62, -.02), (-.68, -.14), .025, 'skin')
    up_.bar((-.62, -.02), (-.56, -.12), .025, 'skin')
    up_.bar((-.64, .07), (-.70, 0), .02, 'skin')
    up_.bar((-.64, .07), (-.58, .02), .02, 'skin')
    lo = lightbox(p, 0, .95, 1.30, .46, .12, 'hair', z0=.04, c=.05)
    for k in range(2):
        a = -.48 + k * .14
        lo.bar((a + .08, .10), (a, 0), .035, 'accent', lift=.008)
        lo.bar((a, 0), (a + .08, -.10), .035, 'accent', lift=.008)
    lo.word('LIFT 3', .20, 0, .17, 'skin', weight=.22)
    under(p, .719).rect(0, -.10, 1.20, .03, 'eye', lift=0)
    front(p, .16).stripes(0, .62, 1.20, .08, lift=0)
    box(p, (0, .62, .09), (1.24, .10, .14), 'secondary')


@asset('sign_hazard_panel', 'Hazard Warning Panel')
def sign_hazard_panel(p):
    # A triangle warning sign over a danger plate, with a beacon on top.
    tri = [(-.62, 0), (.62, 0), (0, 1.06)]
    extrude(p, tri, (0, 1.30, 0), X, Y, 0, .06, 'secondary', back=False)
    f = Face(p, (0, 1.30, .06), X, Y)
    f.poly([(-.52, .06), (.52, .06), (0, .95)], 'accent', lift=.003)
    f.poly([(-.36, .14), (.36, .14), (0, .76)], 'secondary', lift=.005)
    f.poly([(-.29, .18), (.29, .18), (0, .66)], 'accent', lift=.007)
    f.bar((0, .30), (0, .52), .06, 'secondary', lift=.010)
    f.rect(0, .23, .06, .05, 'secondary', lift=.010)
    plate = lightbox(p, 0, .88, 1.30, .62, .08, 'accent', c=.04)
    plate.word('DANGER', 0, .08, .20, 'secondary', weight=.24)
    plate.stripes(0, -.19, 1.16, .12, n=8)
    box(p, (0, 2.44, .04), (.20, .10, .08), 'metal')
    p.lathe([(.08, 2.49), (.09, 2.56), (.06, 2.66), (.001, 2.68)], 6, 'eye', center=(0, 0, .06), cap_start=True)
    box(p, (0, .52, .04), (.08, .14, .08), 'metal')


@asset('ad_neko_mascot', 'Neko Net Mascot Ad')
def ad_neko_mascot(p):
    W, H, Y0 = 3.2, 2.0, 1.0
    f = ad_board(p, W, H, Y0, 'hair')
    f.disc(-.80, Y0, .78, 'primary', n=8, lift=.004)
    # The mascot: a cat head with ears, a visor, a mouth and headphones.
    f.poly([(-1.25, Y0 - .35), (-.35, Y0 - .35), (-.28, Y0 + .10), (-.42, Y0 + .40), (-1.18, Y0 + .40),
            (-1.32, Y0 + .10)], 'skin', lift=.008)
    for s in (-1, 1):
        f.poly([(-.80 + s * .40, Y0 + .38), (-.80 + s * .18, Y0 + .38), (-.80 + s * .36, Y0 + .70)], 'skin', lift=.008)
        f.poly([(-.80 + s * .35, Y0 + .40), (-.80 + s * .23, Y0 + .40), (-.80 + s * .33, Y0 + .58)], 'primary', lift=.010)
        f.disc(-.80 + s * .50, Y0 + .02, .13, 'accent', n=6, lift=.010)
        for k in (-1, 1):
            f.bar((-.80 + s * .22, Y0 - .16 + k * .03), (-.80 + s * .45, Y0 - .14 + k * .07), .015, 'secondary', lift=.012)
    f.bar((-.80 - .50, Y0 + .02), (-.80 - .42, Y0 + .40), .04, 'accent', lift=.009)
    f.bar((-.80 + .50, Y0 + .02), (-.80 + .42, Y0 + .40), .04, 'accent', lift=.009)
    f.rect(-.80, Y0 + .12, .74, .16, 'eye', lift=.012)
    f.rect(-.80, Y0 + .12, .70, .04, 'secondary', lift=.016)
    f.bar((-.90, Y0 - .20), (-.80, Y0 - .14), .025, 'secondary', lift=.012)
    f.bar((-.80, Y0 - .14), (-.70, Y0 - .20), .025, 'secondary', lift=.012)
    f.poly([(-.85, Y0 - .06), (-.75, Y0 - .06), (-.80, Y0 - .11)], 'primary', lift=.012)
    f.word('NEKO', .62, Y0 + .38, .46, 'eye', weight=.22)
    f.word('NET', .62, Y0 - .22, .30, 'skin', weight=.22)
    f.rect(.62, Y0 - .62, 1.40, .14, 'accent', lift=.004)
    f.word('ONLINE', .62, Y0 - .62, .08, 'secondary', lift=.008)
    for k in range(6):
        f.disc(-1.50 + k * .55 * (k % 2) + .1 * k, Y0 + .80 - (k % 3) * .06, .025, 'eye', n=4)


@asset('ad_orbit_phone', 'Orbit Phone Ad')
def ad_orbit_phone(p):
    W, H, Y0 = 3.2, 2.0, 1.0
    f = ad_board(p, W, H, Y0, 'hair')
    f.poly([(-1.55, Y0 - .95), (-.20, Y0 - .95), (-.80, Y0 + .95), (-1.55, Y0 + .95)], 'primary', lift=.004)
    # Two phones tilted, each with a bezel, a lit screen and a camera dot.
    for k, (cx, ang, scale) in enumerate(((-1.05, 12, 1.0), (-.55, -8, .86))):
        t = radians(ang)
        ph = Face(p, f.at(cx, Y0 - .02, .006 + k * .004), (cos(t), sin(t), 0), (-sin(t), cos(t), 0))
        ph.poly(chamfer_rect(.62 * scale, 1.36 * scale, .08), 'secondary', lift=0)
        ph.poly(chamfer_rect(.52 * scale, 1.20 * scale, .05), 'accent' if k == 0 else 'eye', lift=.002)
        ph.rect(0, -.20 * scale, .52 * scale, .40 * scale, 'primary', lift=.004)
        ph.disc(0, .54 * scale, .02, 'metal', n=4, lift=.004)
        for i in range(3):
            ph.bar((-.18 * scale, .30 * scale - i * .10), (.10 * scale, .30 * scale - i * .10), .03, 'skin', lift=.006)
    f.word('ORBIT 9', .72, Y0 + .42, .30, 'eye', weight=.22)
    f.rect(.58, Y0 + .08, 1.80, .04, 'skin', lift=.004)
    for i in range(2):
        f.bar((-.20, Y0 - .16 - i * .14), (1.30 - i * .30, Y0 - .16 - i * .14), .05, 'skin', lift=.004)
    f.plate(.85, Y0 - .66, .80, .26, .02, 'accent', corner=.06)
    f.word('NOW', .85, Y0 - .66, .14, 'secondary', lift=.024)


@asset('ad_cracked_credit', 'Cracked Credit Billboard')
def ad_cracked_credit(p):
    W, H, Y0 = 3.2, 2.0, 1.0
    f = ad_board(p, W, H, Y0, 'accent')
    # A rocket swoosh, the slogan, then cracks, a lost corner panel, grime streaks and a hanging sheet.
    f.poly([(-1.50, Y0 - .80), (-.40, Y0 - .40), (.30, Y0 + .10), (.90, Y0 + .62), (.70, Y0 + .20), (.10, Y0 - .30),
            (-.80, Y0 - .80)], 'skin', lift=.004)
    f.poly([(.82, Y0 + .70), (1.10, Y0 + .80), (.98, Y0 + .52)], 'skin', lift=.004)
    f.word('CREDIT+', -.55, Y0 + .55, .34, 'secondary', weight=.22)
    f.word('SELL NOW', .55, Y0 - .65, .16, 'primary', weight=.22)
    crack = [(-.20, Y0 + .10), (-.05, Y0 + .26), (-.12, Y0 + .44), (.05, Y0 + .70)]
    for a, b in zip(crack, crack[1:]):
        f.bar(a, b, .018, 'secondary', lift=.010)
    for a, b in (((-.05, Y0 + .26), (.20, Y0 + .30)), ((-.20, Y0 + .10), (-.42, Y0 - .02)),
                 ((-.20, Y0 + .10), (-.10, Y0 - .18)), ((.20, Y0 + .30), (.34, Y0 + .20))):
        f.bar(a, b, .014, 'secondary', lift=.010)
    f.poly([(.95, Y0 + .95), (1.55, Y0 + .95), (1.55, Y0 + .20), (1.30, Y0 + .36), (1.12, Y0 + .62)], 'hair', lift=.006)
    for k in range(3):
        f.bar((1.20 + k * .12, Y0 + .40 + k * .10), (1.20 + k * .12, Y0 + .92), .025, 'metal', lift=.008)
    for a in (-1.30, -.70, .40, .95):
        f.bar((a, Y0 - .95), (a + .02, Y0 - .55 - abs(a) * .1), .05, 'hair', lift=.008)
    f.disc(-1.25, Y0 + .70, .10, 'eye', n=6, lift=.006)
    sheet = Face(p, (1.30, Y0 - 1.25, .18), V(1, 0, .15).normalized(), V(.12, 1, .25).normalized())
    sheet.poly([(-.25, .26), (.20, .26), (.24, -.10), (.08, -.24), (.0, -.12), (-.14, -.26), (-.22, -.04)], 'accent', lift=0)
    back_sheet = Face(p, sheet.o, sheet.r * -1, sheet.u)
    back_sheet.poly([(.25, .26), (-.20, .26), (-.24, -.10), (-.08, -.24), (0, -.12), (.14, -.26), (.22, -.04)], 'hair',
                    lift=.002)


@asset('sign_pharmacy_cross', 'Projecting Pharmacy Cross')
def sign_pharmacy_cross(p):
    # A blade sign that stands out from the wall along +Z, lit on both faces.
    box(p, (0, 1.20, .03), (.30, 1.10, .06), 'metal')
    for y in (.85, 1.55):
        box(p, (0, y, .20), (.06, .06, .30), 'metal')
    def cross(c, arm, half):
        zc, yc = c
        return [(zc - arm, yc - half), (zc - half, yc - half), (zc - half, yc - arm), (zc + half, yc - arm),
                (zc + half, yc - half), (zc + arm, yc - half), (zc + arm, yc + half), (zc + half, yc + half),
                (zc + half, yc + arm), (zc - half, yc + arm), (zc - half, yc + half), (zc - arm, yc + half)]
    side_extrude(p, cross((.80, 1.40), .48, .18), -.05, .05, 'secondary')
    side_extrude(p, cross((.80, 1.40), .42, .13), -.08, .08, 'eye')
    # The 24H box under the cross with letters on both faces.
    box(p, (0, .72, .72), (.14, .34, .80), 'primary', corner=.02)
    for s in (-1, 1):
        sd = side(p, s * .07, s)
        sd.word('24H', -s * .72, .72, .18, 'accent', weight=.24)
        sd.rect(-s * .72, .58, .70, .03, 'accent')
    box(p, (0, .40, .40), (.04, .30, .04), 'metal')


@asset('sign_pawn_hanger', 'Pawn Shop Hanging Sign')
def sign_pawn_hanger(p):
    # A wall bracket with a scroll, a hanging double-sided board and three gold balls.
    box(p, (0, 1.85, .03), (.16, .50, .06), 'metal')
    box(p, (0, 2.05, .65), (.06, .06, 1.30), 'metal')
    cyl(p, (0, 1.65, .06), (0, 2.02, .70), .025, 'metal', n=4)
    for z in (.30, 1.0):
        cyl(p, (0, 2.02, z), (0, 1.66, z), .012, 'metal', n=3)
    box(p, (0, 1.30, .65), (.10, .74, 1.0), 'primary', corner=.03)
    for s in (-1, 1):
        sd = side(p, s * .05, s)
        sd.rect(-s * .65, 1.30, .90, .64, 'hair', lift=.003)
        sd.word('PAWN', -s * .65, 1.38, .22, 'eye', weight=.24)
        sd.rect(-s * .65, 1.16, .70, .04, 'accent', lift=.006)
        sd.word('GOLD', -s * .65, 1.07, .10, 'skin', weight=.22)
        for a in (-.40, .40):
            sd.rect(-s * .65 + a, 1.30, .025, .58, 'accent', lift=.006)
    for k, z in enumerate((1.12, 1.22, 1.32)):
        y = 1.86 - (k % 2) * .16
        cyl(p, (0, 2.02, z), (0, y + .10, z), .008, 'metal', n=3)
        p.lathe([(.001, y - .10), (.07, y - .07), (.10, y), (.07, y + .07), (.001, y + .10)], 6, 'accent',
                center=(0, 0, z))


# ============================================================================================
# 5. Storefront bays (wall pieces: 4.0 m wide, 3.4 m tall, flat back at Z = 0)
# ============================================================================================

SW, SH, SD = 4.0, 3.4, .90


def shop_shell(p, pilaster='primary', fascia='primary', glass='hair', recess=.32):
    """Common bay: back panel, pilasters, fascia beam, sill and soffit light. Return the glazing Z."""
    box(p, (0, SH / 2, .05), (SW, SH, .10), 'secondary')
    for s in (-1, 1):
        box(p, (s * (SW / 2 - .20), SH / 2, SD / 2), (.40, SH, SD), pilaster, bevel=.02)
        box(p, (s * (SW / 2 - .20), .12, SD / 2 + .03), (.46, .24, SD + .06), 'metal')
    box(p, (0, SH - .38, SD / 2 + .02), (SW - .80, .76, SD + .04), fascia)
    box(p, (0, SH - .78, SD / 2 + .06), (SW - .80, .04, SD - .06), 'metal')
    under(p, SH - .801).rect(0, SD - .10, SW - .90, .05, 'eye', lift=0)
    front(p, recess).rect(0, (SH - .76) / 2 + .02, SW - .80, SH - .80, glass, lift=0)
    return recess


@asset('front_pharmacy', 'Pharmacy Shopfront')
def front_pharmacy(p):
    zg = shop_shell(p, pilaster='primary', fascia='skin')
    g = front(p, zg)
    # Two shop windows with shelves of goods, a sliding door, and a half-closed shutter.
    for a in (-1.15, .95):
        for k in range(3):
            y = .70 + k * .55
            box(p, (a, y, zg + .06), (1.00, .03, .12), 'metal')
            for i in range(5):
                g.rect(a - .38 + i * .19, y + .10, .12, .17 - (i % 2) * .05, ('accent', 'skin', 'primary')[(i + k) % 3], lift=.004)
    box(p, (.95, 2.25, zg + .12), (1.20, .20, .24), 'metal')
    for k in range(5):
        g.bar((.37, 2.12 - k * .08), (1.53, 2.12 - k * .08), .05, 'metal', lift=.25)
    g.rect(.95, 1.70, 1.16, .02, 'secondary', lift=.25)
    for a in (-.55, -.05, .45):
        box(p, (a, 1.32, zg + .03), (.06, 2.64, .06), 'metal')
    g.rect(-.30, 1.30, .02, 2.40, 'secondary', lift=.065)
    g.rect(-.42, 1.15, .03, .30, 'skin', lift=.065)
    g.rect(-.18, 1.15, .03, .30, 'skin', lift=.065)
    f = front(p, SD + .04)
    f.word('PHARMA', .30, SH - .38, .36, 'accent', weight=.24)
    f.plate(-1.20, SH - .38, .56, .56, .03, 'secondary', corner=.06)
    ff = front(p, SD + .07)
    ff.rect(-1.20, SH - .38, .40, .12, 'eye')
    ff.rect(-1.20, SH - .38, .12, .40, 'eye')
    f.rect(0, SH - .70, SW - .90, .04, 'accent')
    for s in (-1, 1):
        front(p, SD + .002).rect(s * 1.80, 1.80, .26, .40, 'skin')
        front(p, SD + .004).rect(s * 1.80, 1.80, .08, .26, 'accent')
        front(p, SD + .004).rect(s * 1.80, 1.80, .26, .08, 'accent')


@asset('front_pawn', 'Pawn Shop Front')
def front_pawn(p):
    zg = shop_shell(p, pilaster='primary', fascia='secondary')
    g = front(p, zg)
    # Brick courses on the pilasters.
    for s in (-1, 1):
        pf = front(p, SD + .001)
        for k in range(9):
            pf.bar((s * 1.62, .40 + k * .30), (s * 1.98, .40 + k * .30), .025, 'skin')
            pf.bar((s * (1.80 + .09 * (k % 2 * 2 - 1)), .40 + k * .30), (s * (1.80 + .09 * (k % 2 * 2 - 1)), .70 + k * .30),
                   .02, 'skin')
    # A barred display window with a guitar and a watch, and a door behind a shutter.
    g.rect(-.65, 1.35, 1.80, 1.70, 'secondary', lift=.002)
    g.poly([(-1.25, .70), (-1.05, .70), (-1.00, .90), (-1.08, 1.05), (-1.12, 1.55), (-1.18, 1.55), (-1.22, 1.05),
            (-1.30, .90)], 'accent', lift=.006)
    g.bar((-1.15, 1.55), (-1.15, 1.95), .03, 'secondary', lift=.008)
    g.disc(-.45, 1.20, .14, 'metal', n=8, lift=.006)
    g.disc(-.45, 1.20, .09, 'skin', n=8, lift=.008)
    g.rect(-.05, .95, .40, .30, 'hair', lift=.006)
    g.rect(-.05, .95, .30, .03, 'eye', lift=.008)
    for k in range(7):
        a = -1.48 + k * .27
        cyl(p, (a, .50, zg + .14), (a, 2.20, zg + .14), .018, 'metal', n=4)
    for y in (.50, 2.20):
        box(p, (-.65, y, zg + .14), (1.84, .04, .04), 'metal')
    box(p, (1.05, 2.48, zg + .12), (1.20, .22, .26), 'metal')
    for k in range(13):
        g.bar((.47, .25 + k * .17), (1.63, .25 + k * .17), .12, 'metal', lift=.20)
    for a, b, c, d in ((.60, .90, .95, 1.40), (.95, 1.40, 1.20, .85), (1.20, .85, 1.45, 1.30), (.70, .60, 1.40, .55)):
        g.bar((a, b), (c, d), .06, 'eye', lift=.215)
    f = front(p, SD + .04)
    f.word('PAWN', -.55, SH - .38, .44, 'eye', weight=.24)
    f.plate(.95, SH - .38, 1.10, .46, .03, 'accent', corner=.05)
    front(p, SD + .072).word('CASH', .95, SH - .38, .22, 'secondary', weight=.24)
    box(p, (1.55, SH - .90, SD + .12), (.16, .12, .24), 'metal')
    cyl(p, (1.55, SH - .96, SD + .24), (1.55, SH - 1.02, SD + .38), .06, 'skin', n=5)


@asset('front_ramen', 'Ramen Bar Front')
def front_ramen(p):
    zg = shop_shell(p, pilaster='primary', fascia='primary', glass='secondary')
    g = front(p, zg)
    # A serving hatch with a counter and bowls, and a door with a split cloth curtain.
    g.rect(-.70, 1.55, 1.70, .90, 'eye', lift=.004)
    for k in range(4):
        g.script(k + 1, -1.30 + k * .40, 1.80, .20, 'secondary', lift=.008)
    box(p, (-.70, 1.02, zg + .22), (1.90, .08, .46), 'skin')
    box(p, (-.70, .52, zg + .10), (1.80, .96, .16), 'primary')
    front(p, zg + .181).stripes(-.70, .22, 1.70, .10, n=8)
    for k in range(3):
        a = -1.25 + k * .55
        p.lathe([(.06, 1.06), (.13, 1.14)], 6, 'secondary', center=(a, 0, zg + .30), cap_start=True, cap_end=True)
        cyl(p, (a + .02, 1.14, zg + .26), (a + .14, 1.26, zg + .22), .006, 'skin', n=3)
    for x in (.55, 1.55):
        box(p, (x, 1.30, zg + .03), (.06, 2.60, .06), 'metal')
    for i in range(4):
        a = .68 + i * .24
        box(p, (a, 2.20, zg + .34), (.22, .60, .01), 'hair')
        front(p, zg + .346).script(i + 4, a, 2.30, .12, 'skin', lift=0)
    box(p, (1.05, 2.52, zg + .34), (1.10, .04, .04), 'metal')
    f = front(p, SD + .04)
    f.rect(0, SH - .38, SW - .90, .58, 'secondary')
    for k in range(5):
        f.script(k * 2 + 1, -1.10 + k * .45, SH - .34, .34, 'eye', lift=.010, weight=.18)
    f.word('OPEN', 1.25, SH - .66, .10, 'accent', lift=.010)
    for s in (-1, 1):
        cyl(p, (s * 1.80, 2.36, SD + .02), (s * 1.80, 2.36, SD + .24), .015, 'metal', n=3)
        p.lathe([(.04, 1.80), (.18, 1.92), (.17, 2.16), (.04, 2.26)], 6, 'eye', center=(s * 1.80, 0, SD + .28),
                cap_start=True, cap_end=True)
        cyl(p, (s * 1.80, 2.26, SD + .28), (s * 1.80, 2.36, SD + .24), .01, 'metal', n=3)


@asset('front_clinic', 'Cyberware Clinic Front')
def front_clinic(p):
    zg = shop_shell(p, pilaster='primary', fascia='secondary', recess=.24)
    # Angled glazing panels, a neon door frame and a robot arm pictogram.
    for k, (a, w) in enumerate(((-1.30, .70), (-.62, .62))):
        t = radians(-14 if k == 0 else 14)
        r = V(cos(t), 0, sin(t))
        c = V(a, 1.35, zg + .22)
        box(p, tuple(c), (w, 2.50, .04), 'skin', right=r)
        Face(p, c + r.cross(Y) * .021, r, Y).rect(0, .10, w - .10, 2.10, 'hair', lift=0)
        Face(p, c + r.cross(Y) * .021, r, Y).rect(0, -.95, w - .10, .06, 'eye', lift=.002)
    g = front(p, zg)
    g.rect(.85, 1.25, 1.10, 2.30, 'secondary', lift=.002)
    for a0, b0, a1, b1 in ((.28, .12, .28, 2.42), (1.42, .12, 1.42, 2.42), (.28, 2.42, 1.42, 2.42)):
        g.bar((a0, b0), (a1, b1), .05, 'eye', lift=.010)
    g.rect(.85, 1.20, .02, 2.10, 'metal', lift=.006)
    f = front(p, SD + .04)
    f.word('CYBER', -.15, SH - .26, .24, 'eye', weight=.24)
    f.word('CLINIC', -.15, SH - .54, .14, 'skin', weight=.22)
    f.plate(1.20, SH - .38, .52, .52, .02, 'skin', corner=.06)
    ff = front(p, SD + .062)
    ff.bar((1.02, SH - .58), (1.10, SH - .36), .05, 'secondary')
    ff.bar((1.10, SH - .36), (1.30, SH - .24), .05, 'secondary')
    ff.bar((1.30, SH - .24), (1.38, SH - .32), .03, 'secondary')
    ff.bar((1.30, SH - .24), (1.40, SH - .20), .03, 'secondary')
    ff.disc(1.10, SH - .36, .04, 'eye', n=6, lift=.004)
    for s in (-1, 1):
        sf = front(p, SD + .002)
        sf.stripes(s * 1.80, .40, .34, .16, n=2)
        sf.screen(s * 1.80, 1.50, .28, .40, 'eye', depth=.02, lines=3, line_role='secondary')
    box(p, (.85, .04, zg + .70), (1.30, .08, .80), 'metal')


@asset('front_arcade', 'Arcade Hall Front')
def front_arcade(p):
    zg = shop_shell(p, pilaster='primary', fascia='secondary', glass='hair')
    g = front(p, zg)
    # Two windows with cabinet outlines behind the glass, and an open lit doorway.
    for a in (-1.15, 1.15):
        g.rect(a, 1.40, 1.00, 1.70, 'primary', lift=.003)
        for k in (-1, 1):
            x = a + k * .24
            g.poly([(x - .16, .60), (x + .16, .60), (x + .16, 1.30), (x + .20, 1.50), (x + .14, 1.90), (x - .16, 1.90)],
                   'secondary', lift=.006)
            g.rect(x - .02, 1.62, .22, .18, 'eye', lift=.008)
            g.rect(x - .02, 1.98, .26, .06, 'accent', lift=.008)
    g.rect(0, 1.25, .90, 2.30, 'eye', lift=.002)
    g.rect(0, 1.10, .70, 2.00, 'secondary', lift=.004)
    for k in range(3):
        g.poly([(-.12, .40 + k * .40), (.12, .40 + k * .40), (0, .56 + k * .40)], 'eye', lift=.006)
    box(p, (0, .02, zg + .40), (.90, .04, .80), 'eye')
    # Marquee with bulbs and chevrons down the pilasters.
    f = front(p, SD + .04)
    f.rect(0, SH - .38, SW - .90, .60, 'hair')
    f.word('ARCADE', 0, SH - .38, .36, 'eye', weight=.24, lift=.010)
    for k in range(11):
        a = -1.50 + k * .30
        f.disc(a, SH - .12, .035, 'accent', n=4, lift=.008)
        f.disc(a, SH - .64, .035, 'accent', n=4, lift=.008)
    for s in (-1, 1):
        pf = front(p, SD + .002)
        for k in range(5):
            y = .70 + k * .40
            pf.bar((s * 1.70, y), (s * 1.80, y + .12), .05, 'eye')
            pf.bar((s * 1.80, y + .12), (s * 1.90, y), .05, 'eye')
        pf.disc(s * 1.80, .42, .10, 'accent', n=8)
        pf.word('1', s * 1.80, .42, .10, 'secondary', lift=.010)


# ============================================================================================
# 6. Street clusters
# ============================================================================================

def bin_can(p, x, z, role, h=.78, r=.26):
    p.lathe([(r * .9, 0), (r, h - .06), (r * 1.06, h)], 6, role, center=(x, 0, z), cap_start=False, cap_end=True)
    p.lathe([(r * 1.08, h), (r * .7, h + .08)], 6, 'secondary', center=(x, 0, z), cap_end=True)


def trash_bag(p, x, z, s=1.0, role='secondary'):
    p.lathe([(.001, 0), (.22 * s, .06 * s), (.24 * s, .22 * s), (.14 * s, .38 * s), (.04 * s, .42 * s)], 5, role,
            center=(x, 0, z), cap_end=True, phase=x * 2)
    p.prism(V(x, .42 * s, z), V(x + .03, .52 * s, z), .03 * s, .001, 3, role, cap_start=False, cap_end=False, up=Z)


@asset('street_vend_corner', 'Vending Corner with Trash')
def street_vend_corner(p):
    # A compact vending unit, two bins, bags, crates and litter.
    box(p, (0, .92, -.20), (.86, 1.84, .70), 'primary', corner=.03)
    f = front(p, .15)
    f.rect(-.10, 1.12, .54, 1.04, 'eye')
    for k in range(4):
        box(p, (-.10, .70 + k * .26, .13), (.52, .02, .04), 'metal')
        for i in range(4):
            f.rect(-.30 + i * .13, .80 + k * .26, .08, .12, ('accent', 'skin', 'secondary', 'primary')[(i + k) % 4], lift=.006)
    f.plate(.30, 1.20, .14, .50, .02, 'secondary', shrink=.95)
    for k in range(3):
        f.rect(.30, 1.36 - k * .12, .07, .07, 'accent', lift=.024)
    f.rect(-.10, .34, .54, .14, 'secondary')
    f.stripes(0, .06, .80, .08, n=4)
    box(p, (0, 1.86, -.20), (.90, .06, .74), 'metal')
    bin_can(p, .80, .10, 'hair')
    bin_can(p, 1.32, -.05, 'metal', h=.70, r=.24)
    trash_bag(p, .95, .60)
    trash_bag(p, 1.40, .50, .85, 'hair')
    trash_bag(p, -.70, .35, .9)
    box(p, (-.85, .22, -.35), (.50, .44, .44), 'skin')
    box(p, (-.80, .62, -.38), (.42, .36, .40), 'skin', right=V(cos(.3), 0, sin(.3)))
    for y in (.15, .30):
        front(p, -.129).rect(-.85, y, .46, .03, 'secondary')
    cyl(p, (.30, .035, .55), (.45, .035, .62), .033, 'accent', n=6)
    cyl(p, (-.20, .035, .70), (-.32, .035, .58), .033, 'eye', n=6)
    for x, z, a in ((.20, .50, 20), (-.40, .75, -30), (1.10, .95, 50)):
        floor_face(p, x, z, a).rect(0, 0, .24, .30, 'skin', lift=0)


@asset('lantern_spans', 'Lantern Cable Spans')
def lantern_spans(p):
    # Two wall clamps, three sagging cables, paper lanterns and pennant flags. The lowest lantern is Y = 0.
    top_y = 2.40
    for x in (-3.0, 3.0):
        box(p, (x, top_y, 0), (.16, .30, 1.60), 'metal')
    for k, z in enumerate((-.60, 0, .60)):
        pts = sag((-3.0, top_y, z), (3.0, top_y - .05 * k, z), .70 + .15 * k, 6)
        cable(p, pts, .015, 'secondary')
        for i in range(1, 6):
            q = pts[i]
            if (i + k) % 2 == 0:
                drop = .30
                cyl(p, tuple(q), tuple(q - Y * drop), .006, 'secondary', n=3, caps=False)
                c = q - Y * drop
                p.lathe([(.04, c.y), (.16, c.y - .10), (.16, c.y - .30), (.04, c.y - .40)], 6,
                        'eye' if (i + k) % 4 else 'primary', center=(c.x, 0, c.z), cap_start=True, cap_end=True)
                p.lathe([(.05, c.y - .40), (.05, c.y - .45)], 4, 'secondary', center=(c.x, 0, c.z), cap_end=True)
            else:
                nxt = pts[i + 1]
                mid = (q + nxt) / 2
                tip = mid - Y * .28
                for normal in (Z, -Z):
                    a, b = q, nxt
                    ids = [p.vert(a), p.vert(b), p.vert(tip)]
                    p.face(ids, 'accent' if i % 2 else 'skin', toward=normal)


@asset('cloth_canopies', 'Tattered Cloth Canopies')
def cloth_canopies(p):
    # Three poles and two stretched cloth sheets with torn holes and ragged edges, tied down with ropes.
    poles = ((-2.0, 2.60, -1.0), (0.2, 3.0, .2), (2.2, 2.50, -.8))
    for x, h, z in poles:
        cyl(p, (x, 0, z), (x, h, z), .045, 'metal', n=5)
        p.lathe([(.14, 0), (.14, .06), (.06, .10)], 5, 'secondary', center=(x, 0, z), cap_end=True)
    sheets = ((-2.0, 2.55, -1.0, .2, 2.95, .2, 1.6, 'accent', {(1, 2)}),
              (.2, 2.90, .2, 2.2, 2.45, -.8, 1.5, 'primary', {(2, 1), (0, 3)}))
    for x0, y0, z0, x1, y1, z1, depth, role, holes in sheets:
        a, b = V(x0, y0, z0), V(x1, y1, z1)
        along = b - a
        across = V(-along.z, 0, along.x).normalized() * depth
        rows = []
        for r in range(4):
            t = r / 3
            row = []
            for c in range(5):
                u = c / 4
                q = a + along * u + across * t
                q.y -= .40 * (4 * u * (1 - u)) * (.5 + t) + (.10 * sin(c * 2.3 + r) if r == 3 else 0)
                if r == 3:
                    q += across.normalized() * (.10 * sin(c * 3.1))
                row.append(q)
            rows.append(row)
        p.loft(rows, role, closed=False, two_sided=True, thickness=.006, omitted_cells=holes, inner_ao=-.12)
        for c in (0, 4):
            q = rows[3][c]
            g = V(q.x + across.normalized().x * .5, 0, q.z + across.normalized().z * .5)
            cyl(p, tuple(q), tuple(g), .008, 'skin', n=3, caps=False)
            box(p, tuple(g + V(0, .03, 0)), (.08, .06, .08), 'secondary')
    for x, h, z in poles:
        box(p, (x, h - .04, z), (.10, .08, .10), 'hair')


@asset('bollards_grates', 'Bollards and Floor Grates')
def bollards_grates(p):
    # A curb strip, four bollards with lit rings, two floor grates and a manhole.
    box(p, (0, .08, -.70), (3.60, .16, .30), 'skin')
    top(p, .161).stripes(0, .70, 3.50, .10, n=14)
    for k in range(4):
        x = -1.35 + k * .90
        p.lathe([(.14, 0), (.14, .70), (.11, .80), (.04, .84)], 6, 'primary', center=(x, 0, -.30),
                cap_end=True, band_regions=['primary', 'secondary', 'secondary'])
        p.lathe([(.145, .50), (.145, .58)], 6, 'eye', center=(x, 0, -.30))
        p.lathe([(.145, .30), (.145, .38)], 6, 'accent', center=(x, 0, -.30))
    for x in (-.90, .60):
        box(p, (x, .02, .45), (.90, .04, .60), 'metal')
        t = top(p, .041)
        for i in range(7):
            t.bar((x - .38 + i * .127, -.68), (x - .38 + i * .127, -.22), .05, 'secondary', lift=0)
    p.lathe([(.36, 0), (.36, .03), (.32, .04)], 8, 'metal', center=(1.60, 0, .40), cap_end=True)
    t = top(p, .041)
    for k in range(3):
        t.bar((1.36 + k * .0, -.40 + (k - 1) * .12), (1.84, -.40 + (k - 1) * .12), .04, 'secondary', lift=0)
    t.disc(1.60, -.40, .08, 'hair', n=6, lift=.002)


@asset('food_seating', 'Street Food Seating')
def food_seating(p):
    # A cable-spool table with bowls, stools, a slatted bench and a lit parasol.
    p.lathe([(.50, 0), (.50, .05), (.16, .05), (.16, .70), (.55, .70), (.55, .76)], 8, 'skin', cap_end=True)
    top(p, .761).disc(0, 0, .44, 'primary', n=8, lift=0)
    for x, z in ((.20, .10), (-.18, -.12)):
        p.lathe([(.05, .76), (.11, .84)], 6, 'hair', center=(x, 0, z), cap_start=True, cap_end=True)
    cyl(p, (-.05, .76, .22), (-.05, .90, .22), .03, 'eye', n=5)
    cyl(p, (0, .76, 0), (0, 2.35, 0), .03, 'metal', n=4)
    p.lathe([(.04, 2.50), (1.20, 2.10), (1.20, 2.06)], 8, 'accent', cap_start=True, cap_end=False,
            band_regions=['accent', 'eye'])
    for k in range(4):
        ang = k * pi / 2 + .5
        x, z = .85 * cos(ang), .85 * sin(ang)
        cyl(p, (x, .44, z), (x, .48, z), .17, 'primary', n=6)
        for j in range(3):
            a = ang + j * 2 * pi / 3
            cyl(p, (x + .12 * cos(a), 0, z + .12 * sin(a)), (x + .08 * cos(a), .44, z + .08 * sin(a)), .015, 'metal', n=3,
                caps=False)
    # The bench: slats on two legs, with a back.
    bz = -1.30
    for k in range(3):
        box(p, (0, .44, bz + k * .13), (1.60, .04, .10), 'skin')
    for x in (-.70, .70):
        box(p, (x, .22, bz + .13), (.06, .44, .40), 'secondary')
        box(p, (x, .66, bz - .06), (.06, .44, .04), 'secondary')
    for k in range(2):
        box(p, (0, .62 + k * .16, bz - .07), (1.60, .10, .03), 'skin')
    cyl(p, (.60, .48, bz + .10), (.60, .60, bz + .10), .033, 'accent', n=5)


@asset('roof_hvac', 'Rooftop HVAC Cluster')
def roof_hvac(p):
    # A big HVAC unit with louvres and a top fan, a dish, two mushroom vents, a duct and pipes.
    box(p, (-.60, .55, 0), (1.80, 1.10, 1.10), 'primary', bevel=.03)
    for s in (-1, 1):
        sd = side(p, -.60 + s * .90, s)
        for k in range(6):
            sd.bar((-.45, .25 + k * .13), (.45, .25 + k * .13), .05, 'secondary')
    f = front(p, .55)
    f.plate(-1.0, .55, .60, .70, .02, 'metal')
    f.stripes(-.60, .08, 1.70, .10, n=8)
    f.rect(-.20, .80, .30, .14, 'skin')
    p.lathe([(.40, 1.10), (.40, 1.18)], 8, 'metal', center=(-.60, 0, 0), cap_end=False)
    t = top(p, 1.101)
    t.disc(-.60, 0, .38, 'secondary', n=8, lift=0)
    for k in range(4):
        ang = k * pi / 2 + .4
        t.bar((-.60, 0), (-.60 + .32 * cos(ang), .32 * sin(ang)), .10, 'metal', lift=.004)
    t.disc(-.60, 0, .06, 'skin', n=5, lift=.008)
    # Dish on a stand.
    cyl(p, (1.10, 0, -.20), (1.10, 1.0, -.20), .05, 'metal', n=4)
    box(p, (1.10, .04, -.20), (.40, .08, .40), 'secondary')
    dish_c = V(1.10, 1.25, -.10)
    p.loft([[dish_c + V(.06 * cos(2 * pi * i / 8), .06 * sin(2 * pi * i / 8), -.02) for i in range(8)],
            [dish_c + V(.40 * cos(2 * pi * i / 8), .40 * sin(2 * pi * i / 8) + .10, .18) for i in range(8)]], 'skin',
           two_sided=True, thickness=.01, cap_start=True)
    cyl(p, tuple(dish_c), tuple(dish_c + V(0, .08, .40)), .012, 'metal', n=3)
    cyl(p, (1.10, 1.0, -.20), tuple(dish_c), .04, 'metal', n=4)
    # Two mushroom vents.
    for x, z in ((.55, .60), (1.20, .55)):
        p.lathe([(.08, 0), (.08, .50), (.22, .52), (.22, .58), (.04, .66)], 6, 'metal', center=(x, 0, z), cap_end=True)
    # A duct elbow from the unit into the roof, and two pipes.
    cable(p, [(-1.60, .70, 0), (-1.85, .70, 0), (-1.95, .55, 0), (-1.95, 0, 0)], .16, 'metal', n=4)
    for z, role, r in ((-.80, 'accent', .06), (-.95, 'hair', .05)):
        cyl(p, (-1.60, .12, z), (1.60, .12, z), r, role, n=6)
        for x in (-1.2, 0, 1.2):
            box(p, (x, .05, z), (.10, .10, .16), 'secondary')
    p.lathe([(.02, 0), (.02, 1.70)], 3, 'metal', center=(.30, 0, -.45), cap_end=False)
    p.lathe([(.04, 1.70), (.04, 1.78)], 5, 'eye', center=(.30, 0, -.45), cap_end=True)


@asset('junk_pile', 'Scrap Junk Pile')
def junk_pile(p):
    # A low scrap mound with tyres, bent panels, a barrel, pipes, a broken screen and a car door.
    rings = []
    for k, (r, y) in enumerate(((1.30, 0), (1.10, .18), (.75, .42), (.35, .62))):
        rings.append([V(r * (1 + .12 * sin(i * 2.7 + k)) * cos(2 * pi * i / 7), y,
                        r * .8 * (1 + .12 * cos(i * 1.9 + k)) * sin(2 * pi * i / 7)) for i in range(7)])
    p.loft(rings, 'primary', cap_end=True, band_regions=['primary', 'skin', 'primary'])
    for x, y, z, tilt in ((-.55, .40, .35, .5), (.62, .30, -.30, -.4), (.10, .66, .05, .2)):
        r_ = V(cos(tilt), sin(tilt) * .4, 0).normalized()
        p.prism(V(x, y, z) - r_ * .08, V(x, y, z) + r_ * .08, .26, .26, 8, 'secondary', up=Z, cap_start=True, cap_end=True)
    for x, z, ang, tilt, role in ((-.20, -.40, .4, .6, 'hair'), (.45, .45, -.6, .9, 'metal'), (-.85, -.10, 1.3, .5, 'accent')):
        r_ = V(cos(ang), 0, sin(ang))
        box(p, (x, .45, z), (.90, .04, .55), role, right=r_, up=V(-sin(ang) * tilt, 1, cos(ang) * tilt).normalized())
    cyl(p, (.70, .26, .40), (1.10, .26, .80), .24, 'hair', n=8)
    for y in (.26,):
        cyl(p, (.84, y, .54), (.88, y, .58), .25, 'accent', n=8, caps=False)
    for k in range(3):
        cyl(p, (-1.20 + k * .10, .10 + k * .10, -.60 + k * .05), (.10 + k * .20, .40 + k * .05, -.70 + k * .12), .04,
            'metal' if k % 2 else 'accent', n=5)
    box(p, (-.30, .78, .10), (.50, .36, .30), 'secondary', right=V(cos(.4), 0, sin(.4)), up=V(.2, 1, .3).normalized())
    sc = Face(p, V(-.30, .78, .10) + V(cos(.4), 0, sin(.4)).cross(V(.2, 1, .3).normalized()) * .152,
              V(cos(.4), 0, sin(.4)), V(.2, 1, .3).normalized())
    sc.rect(0, 0, .42, .28, 'eye', lift=0)
    sc.bar((-.15, .10), (.05, -.04), .015, 'secondary', lift=.004)
    sc.bar((.05, -.04), (.18, .06), .012, 'secondary', lift=.004)
    door = [(-.45, 0), (.45, 0), (.45, .45), (.20, .75), (-.45, .75)]
    extrude(p, door, (.0, .55, -.62), V(cos(-.3), .15, sin(-.3)).normalized(), V(0, .6, .8).normalized(), 0, .06, 'skin')
    for x, z in ((-1.25, .55), (1.35, -.15), (.95, .95)):
        trash_bag(p, x, z, .8)
