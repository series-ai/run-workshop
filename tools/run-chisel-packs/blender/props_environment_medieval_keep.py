"""Keep precinct: town houses, trade rooms, goods, courts and a keep.

All dimensions are in metres. Y is up. Every module starts at local Y=0.

House bays use the 4 x 4 room grid of the river town. Place a house shell
at the walk surface (0.14). Its side walls occupy the outer 0.26 m on each
X side. Close each Z end with a 3.48 m frontage 0.15 m inside the bay edge
(local Z = -1.85 for the front, +1.85 for the back). A frontage faces the
street toward -Z. Turn a back frontage by 180 degrees.

Stack an upper storey or a roof on the 2.40 m wall plate. Upper storeys
are also 2.40 m tall. The jetty upper storey projects 0.30 m toward -Z.
Every roof covers that jetty and closes its own gables.

Trade rooms keep a clear aisle 1.2 m wide along local Z. Their work
stations stand against the side walls. Goods groups stand outside an
entrance with their working face toward -Z.

Courts are 2 x 2 ground tiles with their walk surface at 0.14.

The keep uses 4 x 4 bays. A corner closes its -X and -Z edges. The portal
and the solid wall close the -Z edge. Their walls are 0.70 m thick and
5.40 m tall with a parapet above. The keep roof covers a 12 x 8 m hall
inside the parapets. Put it on the wall top (5.40 above the keep base).
"""

from math import cos, pi, sin

from mathutils import Matrix
from polykit import V, X, Y, Z
from props_environment_medieval import _beam, _block, _family, _wedge
from props_environment_medieval_finish import _section

WALL = 2.40
HALF = 1.74


# ---- shared helpers ----------------------------------------------------------

def _slab(p, top, thickness, region, **options):
    """Extrude a convex top outline straight down."""
    top = [V(*point) for point in top]
    p.loft([[point - V(0, thickness, 0) for point in top], top], region,
           cap_start=True, cap_end=True, **options)


def _turned(p, angle, x=0, y=0, z=0):
    return p.placed(Matrix.Translation((x, y, z)) @ Matrix.Rotation(angle, 4, 'Y'))


def _tilted(p, angle, x=0, y=0, z=0):
    return p.placed(Matrix.Translation((x, y, z)) @ Matrix.Rotation(angle, 4, 'X'))


def _spans(x0, x1, cuts):
    """The parts of [x0, x1] outside the cut intervals."""
    out, cursor = [], x0
    for a, b in sorted(cuts):
        if a > cursor:
            out.append((cursor, a))
        cursor = max(cursor, b)
    if cursor < x1:
        out.append((cursor, x1))
    return out


def _band(p, x0, x1, cuts, z, low, high, depth, region, **options):
    for a, b in _spans(x0, x1, cuts):
        _block(p, (a + b) / 2, z, low, high, b - a, depth, region, **options)


def _openings(p, x0, x1, holes, top, depth, region, z=0, bottom=0):
    """A wall between x0 and x1 with rectangular holes (a, b, low, high)."""
    for a, b in _spans(x0, x1, [(a, b) for a, b, _, _ in holes]):
        _block(p, (a + b) / 2, z, bottom, top, b - a, depth, region)
    for a, b, low, high in holes:
        if low > bottom:
            _block(p, (a + b) / 2, z, bottom, low, b - a, depth, region)
        if high < top:
            _block(p, (a + b) / 2, z, high, top, b - a, depth, region)


def _glass(p, a, b, low, high, outer, inner, bars='secondary'):
    """Dark glass toward -Z at `outer` and a daylit pane with a glazing cross toward +Z at `inner`."""
    def quad(z, x0, x1, y0, y1, region, toward, ao=0.0):
        # `face` compares with stored vertices, so turn the local direction with the current frame.
        if p._matrix is not None:
            toward = p._matrix.to_3x3() @ toward
        p.face([p.vert(V(x, y, z)) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))], region, ao=ao,
               toward=toward)
    quad(outer, a, b, low, high, 'eye', -Z, .10)
    quad(inner, a, b, low, high, 'metal', Z, .34)
    mid, w = (a + b) / 2, .018
    quad(inner + .006, mid - w, mid + w, low, high, bars, Z)
    y = low + (high - low) * .62
    quad(inner + .007, a, b, y - w, y + w, bars, Z)


def _glazed(p, a, b, low, high, face):
    """Glass, a mullion and a sill in a hole whose outer face is at `face`."""
    _glass(p, a, b, low, high, face + .03, face + .07)
    _block(p, (a + b) / 2, face + .03, low, high, .05, .04, 'secondary')
    _block(p, (a + b) / 2, face - .04, low - .06, low, b - a + .14, .12, 'primary')


def _shutters(p, a, b, low, high, face, swing=1.22):
    """A glazed hole with two shutters swung out from the jambs."""
    _glazed(p, a, b, low, high, face)
    width = (b - a) / 2
    for hinge, sign in ((a, -1), (b, 1)):
        with _turned(p, sign * swing, hinge, 0, face - .02):
            _block(p, sign * width / 2, -.02, low + .02, high - .02, width, .035, 'primary', ao=.04)


def _arch_ring(p, cx, spring, radius, band, near, far, region, segments=6, top=None):
    """A round arch. With `top`, fill each spandrel up to a flat course."""
    for i in range(segments):
        a0, a1 = pi * i / segments, pi * (i + 1) / segments
        inner = [(cx + radius * cos(a), spring + radius * sin(a)) for a in (a0, a1)]
        outer = [(cx + (radius + band) * cos(a), spring + (radius + band) * sin(a)) for a in (a0, a1)]
        _section(p, [inner[0], inner[1], outer[1], outer[0]], near, far, region,
                 ao=.06 if i % 2 else -.04)
        if top is not None:
            _section(p, [outer[0], outer[1], (outer[1][0], top), (outer[0][0], top)],
                     near + .02, far - .02, 'skin')


def _arched_light(p, cx, low, spring, half, face, frame='hair'):
    """A round-headed light on a wall face that looks toward -Z."""
    def outline(r, base):
        arc = [(cx + r * cos(pi * k / 4), spring + r * sin(pi * k / 4)) for k in range(5)]
        return [(cx - r, base), (cx + r, base), *arc]
    _section(p, outline(half + .09, low - .09), face - .05, face + .02, frame)
    _section(p, outline(half, low), face - .08, face - .03, 'eye', ao=.12)


def _courses(p, a0, b0, a1, b1, count=2, lift=.03):
    """Raised tile courses between the eave a0-b0 and the ridge a1-b1."""
    for k in range(1, count + 1):
        f = k / (count + 1)
        low = [a0.lerp(a1, f), b0.lerp(b1, f)]
        high = [b0.lerp(b1, f + .07), a0.lerp(a1, f + .07)]
        _slab(p, [point + V(0, lift, 0) for point in low + high], .05, 'eye', ao=.04 * k)


def _barrel(p, x, y, z, r, h, region='primary'):
    p.lathe([(r * .86, 0), (r, h * .5), (r * .86, h)], 7, region, center=(x, y, z),
            cap_start=True, cap_end=True)
    p.lathe([(r + .012, h * .74), (r * .97 + .012, h * .80)], 7, 'metal', center=(x, y, z))


def _cask(p, x0, x1, y, z, r):
    """A cask lying along X with its head toward -X."""
    p.prism((x0, y + r, z), (x1, y + r, z), r, r, 7, 'primary', up=Y)
    p.prism((x0 - .02, y + r, z), (x0 + .02, y + r, z), r * .78, r * .78, 7, 'secondary', up=Y)


# ---- house shells ------------------------------------------------------------

def _shell(p, kind):
    for side in (-1, 1):
        x = side * 1.87
        party = kind == 'party' and side < 0
        if kind == 'stone':
            _block(p, x, 0, 0, WALL, .26, 4, 'skin')
            _block(p, x, 0, 0, .42, .32, 4.06, 'hair', ao=-.08)
            _block(p, x, 0, 1.30, 1.40, .30, 4.04, 'hair')
            for z in (-1.86, 1.86):
                for k, (low, high) in enumerate(((.42, .92), (.92, 1.30), (1.40, 1.90), (1.90, WALL))):
                    width = .34 if k % 2 else .26
                    _block(p, side * (2.0 - width / 2 + .02), z, low, high, width + .02, .30,
                           'primary', ao=.04 * k)
            with _turned(p, -side * pi / 2, side * 2.0, 0, .55):
                _arched_light(p, 0, .95, 1.62, .26, 0.0)
            _block(p, side * 2.12, -.85, 0, 1.15, .22, .44, 'hair', taper=(.4, 1))
            # An oak dado and a moulded rail line the room face.
            _block(p, side * 1.72, 0, 0, .92, .04, 3.48, 'primary', ao=-.06)
            _block(p, side * 1.71, 0, .92, 1.0, .07, 3.48, 'secondary', ao=.04)
            continue
        _block(p, x, 0, 0, .55, .30, 4.0, 'hair', ao=-.06)
        if party:
            # A blind party wall. The chimney breast and the hearth stand inside.
            _block(p, x, 0, .55, WALL, .26, 4, 'skin', ao=-.03)
            inner = -1.74
            _block(p, inner + .30, .30, 0, .16, .70, 1.30, 'hair')
            for z in (-.12, .72):
                _block(p, inner + .20, z, .16, 1.05, .40, .18, 'hair')
            _block(p, inner + .22, .30, 1.05, 1.32, .46, 1.20, 'hair', ao=.06)
            _block(p, inner + .16, .30, 1.32, WALL, .32, .80, 'hair', taper=(1, .9))
            _block(p, inner + .02, .30, .16, 1.05, .04, .66, 'eye', ao=.2)
            p.lathe([(.16, 0), (.12, .26)], 5, 'accent', center=(inner + .22, .16, .30),
                    cap_start=True, tip_end=V(inner + .22, .62, .30), ao=.2)
        else:
            with _turned(p, -side * pi / 2, x, 0, 0):
                _openings(p, -2.0, 2.0, [(-.35, .35, .95, 1.75)], WALL, .26, 'skin', bottom=.55)
                _glazed(p, -.35, .35, .95, 1.75, -.13)
                _block(p, 0, -.12, 1.33, 1.37, .70, .03, 'secondary')
        # Studs, a sill rail and a wall plate frame the plaster on the room face.
        inner = side * 1.725
        for z in ((-1.72, 0, 1.72) if party else (-1.72, -.55, .55, 1.72)):
            _block(p, inner, z, .55, WALL - .14, .05, .14, 'secondary')
        _block(p, inner, 0, WALL - .16, WALL, .07, 3.48, 'secondary', ao=.04)
        _block(p, inner, 0, .50, .62, .06, 3.48, 'secondary', ao=-.04)
        # Posts, rails and braces on the outer face.
        face = side * 2.015
        for z in ((-1.88, 0, 1.88) if party else (-1.88, -.55, .55, 1.88)):
            _block(p, face, z, .55, WALL, .05, .16, 'secondary')
        _block(p, face, 0, 2.24, WALL, .05, 4.0, 'secondary')
        _block(p, face, 0, .55, .66, .05, 4.0, 'secondary')
        if party:
            _block(p, face, 0, 1.40, 1.50, .05, 4.0, 'secondary')
        for z0, z1 in ((-1.80, -.63), (1.80, .63)):
            _beam(p, (face, .66, z0), (face, 2.20, z1), .045)
    for side in (-1, 1):
        for z in (-1.95, 1.95):
            _block(p, side * 1.87, z, 0, WALL, .30, .12, 'primary' if kind == 'stone' else 'secondary')


# ---- frontages ---------------------------------------------------------------

def _frame(p, posts, doors):
    face = -.115
    for x in posts:
        _block(p, x, face, .55, WALL, .14, .05, 'secondary')
    _band(p, -HALF, HALF, doors, face, .55, .67, .05, 'secondary')
    _block(p, 0, face, 2.26, 2.38, 2 * HALF, .05, 'secondary')


def _plinth(p, doors):
    _band(p, -HALF, HALF, doors, -.02, 0, .55, .26, 'hair', ao=-.06)


def _leaf(p, hinge, sign, width, height, angle, region='primary', z=.08):
    """A door leaf hinged at x = hinge. sign > 0 puts the leaf toward -X when closed."""
    with _turned(p, sign * angle, hinge, 0, z):
        _block(p, -sign * width / 2, 0, .02, height, width, .06, region)
        for y in (.40, height - .45):
            _block(p, -sign * width / 2, -.04, y, y + .10, width - .12, .03, 'secondary')


def _front(p, kind):
    if kind == 'door':
        holes = [(-1.50, -.92, .95, 1.75), (-.58, .58, 0, 2.12), (.92, 1.50, .95, 1.75)]
        _openings(p, -HALF, HALF, holes, WALL, .20, 'skin')
        _plinth(p, [(-.58, .58)])
        _frame(p, (-1.66, -.65, .65, 1.66), [(-.58, .58)])
        for a, b, low, high in (holes[0], holes[2]):
            _shutters(p, a, b, low, high, -.10)
        _block(p, -1.21, -.24, .80, .88, .74, .18, 'accent', ao=.06)
        _leaf(p, -.58, -1, 1.10, 2.06, 1.50)
        _block(p, 0, -.06, 2.12, 2.26, 1.36, .30, 'secondary')
        # A hanging trade sign on an iron bracket.
        _block(p, 1.21, -.42, 2.02, 2.07, .05, .70, 'metal')
        _beam(p, (1.21, 1.80, -.12), (1.21, 2.02, -.55), .025, 'metal')
        _block(p, 1.21, -.52, 1.50, 1.96, .05, .52, 'accent', ao=.04)
        _block(p, 1.21, -.52, 1.58, 1.88, .07, .30, 'primary')
        # A tankard silhouette stands proud of both faces of the board.
        with p.placed(Matrix.Translation((1.21, 0, 0)) @ Matrix.Rotation(pi / 2, 4, 'Y')):
            _section(p, [(.44, 1.61), (.60, 1.61), (.60, 1.83), (.44, 1.83)], -.05, .05, 'skin')
            _section(p, [(.60, 1.65), (.67, 1.67), (.67, 1.79), (.60, 1.81)], -.05, .05, 'skin')
            _section(p, [(.42, 1.83), (.62, 1.83), (.59, 1.89), (.45, 1.89)], -.055, .055, 'metal')
    elif kind == 'counter':
        holes = [(-1.56, .36, .92, 2.02), (.62, 1.52, 0, 2.10)]
        _openings(p, -HALF, HALF, holes, WALL, .20, 'skin')
        _plinth(p, [(.62, 1.52)])
        _frame(p, (-1.66, .46, 1.66), [(.62, 1.52)])
        # The lower shutter folds down as a counter on two brackets.
        _block(p, -.60, -.38, .86, .93, 1.96, .56, 'primary', ao=.06)
        for x in (-1.40, .20):
            _beam(p, (x, .50, -.13), (x, .86, -.56), .035)
        # The upper shutter is propped open as an awning.
        with _tilted(p, -1.05, -.60, 2.05, -.11):
            _block(p, 0, -.03, 0, .78, 1.96, .05, 'primary')
            for k in range(4):
                _block(p, -.735 + k * .49, .01, .04, .76, .24, .02, 'accent' if k % 2 == 0 else 'skin')
        for x in (-1.45, .25):
            _beam(p, (x, .93, -.60), (x, 2.40, -.76), .022)
        for i, x in enumerate((-1.30, -.88, -.42, .02)):
            r = .09 + .02 * (i % 2)
            p.lathe([(r * .7, 0), (r, .10), (r * .6, .22)], 6, ('accent', 'primary', 'metal', 'accent')[i],
                    center=(x, .93, -.38), cap_start=True, cap_end=True)
        _leaf(p, 1.52, 1, .88, 2.04, 1.45)
    elif kind == 'arch':
        # Ashlar with a round-headed door and two blind lights.
        door = [(-.59, .59)]
        _block(p, -1.22, 0, 0, WALL, 1.04, .26, 'skin')
        _block(p, 1.22, 0, 0, WALL, 1.04, .26, 'skin')
        _block(p, 0, 0, 2.30, WALL, 1.40, .26, 'skin')
        _arch_ring(p, 0, 1.55, .58, .14, -.16, .16, 'primary', top=2.30)
        for x in (-.66, .66):
            _block(p, x, -.02, 0, 1.55, .14, .30, 'primary')
        _band(p, -HALF, HALF, door, -.03, 0, .34, .32, 'hair', ao=-.08)
        _band(p, -HALF, HALF, [(-.74, .74)], -.03, 1.95, 2.05, .30, 'hair')
        for x in (-1.20, 1.20):
            _arched_light(p, x, .78, 1.40, .24, -.13)
        _block(p, 0, -.18, 2.05, 2.36, .40, .06, 'accent', ao=.04)
        for sign in (-1, 1):
            _leaf(p, sign * .58, sign, .56, 1.70, 1.40, region='secondary', z=.10)
    elif kind == 'wide':
        # A forge front opens across most of the bay.
        for side in (-1, 1):
            _block(p, side * 1.52, 0, 0, WALL, .44, .20, 'skin')
            _block(p, side * 1.52, -.02, 0, .55, .44, .26, 'hair')
            _block(p, side * 1.24, -.04, 0, 2.14, .20, .26, 'secondary')
            _beam(p, (side * 1.24, 1.70, -.10), (side * .90, 2.14, -.10), .06)
            # Each half gate folds outward against the street.
            with _turned(p, -side * 1.95, side * 1.14, 0, -.14):
                _block(p, -side * .52, 0, .10, 1.30, 1.0, .06, 'primary')
                _beam(p, (-side * .10, .22, -.04), (-side * .92, 1.18, -.04), .03)
        _block(p, 0, -.02, 2.14, WALL, 2 * HALF, .28, 'secondary')
        _block(p, 0, -.19, 2.17, 2.39, .90, .05, 'primary')
        for i in range(5):
            a0, a1 = (150 + 48 * i) * pi / 180, (150 + 48 * (i + 1)) * pi / 180
            _beam(p, (.09 * cos(a0), 2.29 + .09 * sin(a0), -.23),
                  (.09 * cos(a1), 2.29 + .09 * sin(a1), -.23), .016, 'metal')
    elif kind == 'back':
        holes = [(-.48, .48, 0, 2.02), (.92, 1.42, 1.10, 1.68)]
        _openings(p, -HALF, HALF, holes, WALL, .20, 'skin')
        _plinth(p, [(-.48, .48)])
        _frame(p, (-1.66, -.56, .56, 1.66), [(-.48, .48)])
        _shutters(p, .92, 1.42, 1.10, 1.68, -.10)
        _leaf(p, .48, 1, .92, 1.98, 1.50)
        _block(p, 0, -.06, 2.02, 2.20, 1.10, .28, 'secondary')
        # A lean-to log store, a water butt and a downpipe.
        for x in (-1.62, -.70):
            _block(p, x, -.86, 0, 1.50, .09, .09, 'secondary')
        with _tilted(p, .97, -1.16, 1.98, -.10):
            _block(p, 0, -.03, -.94, 0, 1.14, .05, 'primary', ao=.06)
        for row, (y, n) in enumerate(((.10, 4), (.28, 3), (.46, 4), (.64, 3))):
            for k in range(n):
                x = -1.52 + (k + .5 * (row % 2)) * .21
                p.prism((x, y, -.20), (x, y, -.78), .095, .095, 5,
                        'primary' if (k + row) % 2 else 'secondary', up=Y, ao=.05 * row)
        p.lathe([(.24, 0), (.29, .34), (.25, .72)], 7, 'primary', center=(1.20, 0, -.42),
                cap_start=True, cap_end=True)
        p.lathe([(.255, .70)], 7, 'eye', center=(1.20, 0, -.42), cap_end=True)
        _block(p, 1.66, -.15, .72, WALL, .07, .07, 'metal')


# ---- upper storeys -----------------------------------------------------------

def _upper_floor(p, kind):
    """The boarded floor of an upper storey. It is the ceiling of the room below, so tag it with the roofs."""
    jetty = kind == 'jetty'
    front = -2.25 if jetty else -1.93
    _block(p, 0, (front + 2.0) / 2, 0, .14, 4.0, 2.0 - front, 'primary')
    for x in (-1.0, 0, 1.0):
        _block(p, x, (front + 2.0) / 2, -.12, 0, .12, 2.0 - front, 'secondary')
    if jetty:
        for x in (-1.5, 0, 1.5):
            _block(p, x, -2.34, 0, .14, .16, .20, 'secondary')


def _upper(p, kind):
    """The walls of an upper storey. They stand on `_upper_floor` at the same origin."""
    jetty = kind == 'jetty'
    front = -2.25 if jetty else -1.93
    if jetty:
        _block(p, 0, -2.31, .14, .30, 4.10, .16, 'secondary')
    walls = (((0, front + .07), 4.0, 0), ((0, 1.93), 4.0, pi),
             ((-1.93, (front + 1.86) / 2), 1.86 - front, pi / 2),
             ((1.93, (front + 1.86) / 2), 1.86 - front, -pi / 2))
    for (cx, cz), length, angle in walls:
        with _turned(p, angle, cx, 0, cz):
            if angle == 0 and jetty:
                holes = [(-1.40, -.62, .80, 1.70), (.62, 1.40, .80, 1.70)]
            elif angle == 0:
                holes = []
            elif angle == pi:
                holes = [(-.40, .40, .85, 1.65)]
            else:
                holes = [(-.30, .30, .95, 1.65)]
            _openings(p, -length / 2, length / 2, holes, WALL, .14, 'skin', bottom=.14)
            for a, b, low, high in holes:
                if angle == 0:
                    _shutters(p, a, b, low, high, -.07)
                else:
                    _glazed(p, a, b, low, high, -.07)
            _block(p, 0, -.095, 2.28, WALL, length, .05, 'secondary')
            if angle in (0, pi):
                for x in (-length / 2 + .07, length / 2 - .07):
                    _block(p, x, -.095, .14, WALL, .14, .05, 'secondary')
            if angle == 0 and jetty:
                _block(p, 0, -.095, .30, .42, length, .05, 'secondary')
                for x in (-1.0, 1.0):
                    _beam(p, (x - .30, .44, -.095), (x + .30, .76, -.095), .035)
    if kind == 'oriel':
        # A glazed bay on a carved bracket.
        _block(p, 0, -2.0, .18, .62, .70, .14, 'secondary', taper=(1.6, 2.6))
        _block(p, 0, -2.18, .62, .72, 1.70, .52, 'primary')
        _block(p, 0, -2.18, .72, 1.88, 1.56, .44, 'skin')
        _block(p, 0, -2.41, .86, 1.70, 1.30, .04, 'eye', ao=.1)
        for x in (-.44, 0, .44):
            _block(p, x, -2.42, .86, 1.70, .06, .04, 'secondary')
        for side in (-1, 1):
            _block(p, side * .79, -2.18, .86, 1.70, .04, .30, 'eye', ao=.1)
        _block(p, 0, -2.18, 1.88, 1.96, 1.80, .58, 'secondary')
        _wedge(p, [(-.92, 1.96, -2.48), (.92, 1.96, -2.48), (.92, 2.22, -1.93), (-.92, 2.22, -1.93)],
               'eye', bottom=1.96)
        for x in (-1.25, 1.25):
            _block(p, x, -2.0, 1.0, 1.60, .44, .06, 'eye', ao=.1)
            _block(p, x, -2.03, .94, 1.0, .56, .10, 'primary')


# ---- roofs -------------------------------------------------------------------

T = .14


def _gable_pair(p, half_w, rise, z0, z1, count=2):
    """Two slopes with the ridge along Z at x = 0. The eave undersides are at y = 0."""
    for side in (-1, 1):
        a0, b0 = V(side * half_w, T, z0), V(side * half_w, T, z1)
        a1, b1 = V(0, rise + T, z0), V(0, rise + T, z1)
        _slab(p, [a0, a1, b1, b0], T, 'eye', ao=-.02)
        _courses(p, a0, b0, a1, b1, count)
    p.prism((0, rise + T + .02, z0 - .02), (0, rise + T + .02, z1 + .02), .09, .09, 4, 'primary', up=Y)


def _x_ridge(p, x0, x1, rise, z0, z1, count=2):
    """Two slopes with the ridge along X midway between z0 and z1."""
    mid = (z0 + z1) / 2
    for zs in (z0, z1):
        a0, b0 = V(x0, T, zs), V(x1, T, zs)
        a1, b1 = V(x0, rise + T, mid), V(x1, rise + T, mid)
        _slab(p, [a0, b0, b1, a1], T, 'eye', ao=-.02)
        _courses(p, a0, b0, a1, b1, count)
    p.prism((x0 - .02, rise + T + .02, mid), (x1 + .02, rise + T + .02, mid), .085, .085, 4, 'primary', up=Y)


def _x_gable(p, x, rise, z0, z1, barge=True):
    """A plaster gable under an X ridge. It follows the roof underside."""
    mid, half = (z0 + z1) / 2, (z1 - z0) / 2
    with _turned(p, pi / 2, x, 0, mid):
        _section(p, [(-half, 0), (half, 0), (0, rise)], -.07, .07, 'skin')
    if barge:
        for zs in (z0, z1):
            _beam(p, (x, T * .5, zs), (x, rise + T * 1.4, mid), .05, 'secondary')


def _barge(p, half_w, rise, z):
    for side in (-1, 1):
        _beam(p, (side * (half_w + .02), T * .5, z), (0, rise + T * 1.4, z), .055, 'secondary')


def _plates(p, heights):
    # Close the gap between the wall top and the roof underside on each side.
    front, back, sides = heights
    if sides:
        for x in (-1.87, 1.87):
            _block(p, x, -.16, 0, sides, .26, 4.18, 'secondary')
    if front:
        _block(p, 0, -2.25, 0, front, 4.0, .14, 'secondary')
    if back:
        _block(p, 0, 1.93, 0, back, 4.0, .14, 'secondary')


def _rafters(p, half_w, rise, z0, z1, along='z', count=4, x0=None, x1=None, wall=1.80):
    """Exposed couples and a collar under two slopes. They start on the wall plates at +-`wall`.

    With `along='z'` the ridge runs along Z over eaves at +-half_w. With `along='x'` it runs along X
    from x0 to x1 over eaves at z0 and z1."""
    if along == 'z':
        def under(d):
            return rise * (1 - d / half_w)
        for k in range(count):
            c = z0 + (z1 - z0) * (k + .5) / count
            for side in (-1, 1):
                p.prism((side * wall, under(wall) - .05, c), (side * .05, rise - .06, c), .045, .045, 4,
                        'secondary', up=Z)
            _block(p, 0, c, rise * .55 - .12, rise * .55 - .02, 2 * half_w * .45 - .10, .08, 'primary')
        p.prism((0, rise - .06, z0 + .05), (0, rise - .06, z1 - .05), .06, .06, 4, 'primary', up=Y)
        return
    mid = (z0 + z1) / 2

    def under(z):
        return rise * ((z - z0) / (mid - z0) if z < mid else (z1 - z) / (z1 - mid))
    for k in range(count):
        c = x0 + (x1 - x0) * (k + .5) / count
        for zs in (-wall, wall):
            p.prism((c, under(zs) - .05, zs), (c, rise - .06, mid + (.05 if zs > mid else -.05)), .045, .045, 4,
                    'secondary', up=X)
        _block(p, c, mid, rise * .55 - .12, rise * .55 - .02, .08, (z1 - z0) * .45 - .10, 'primary')
    p.prism((x0 + .05, rise - .06, mid), (x1 - .05, rise - .06, mid), .06, .06, 4, 'primary', up=Y)


def _chimney(p, x, z, base, top, w=.56, d=.48):
    _block(p, x, z, base, top, w, d, 'hair', ao=-.02)
    _block(p, x, z, top, top + .12, w + .10, d + .10, 'hair', ao=.08)
    for dx in ((-w / 4, w / 4) if w > .5 else (0,)):
        p.prism((x + dx, top + .12, z), (x + dx, top + .40, z), .085, .07, 6, 'accent', up=Z)


def _roof(p, kind):
    if kind == 'jetty_gable':
        # The gable faces -Z. Its upper triangle projects over a second jetty.
        rise, hw = 2.10, 2.22

        def under(y):
            return hw * (1 - y / rise)
        _gable_pair(p, hw, rise, -2.62, 2.18)
        _rafters(p, hw, rise, -1.90, 1.90, count=3)
        _plates(p, (0, 0, .22))
        _section(p, [(-2.0, 0), (2.0, 0), (2.0, .25), (-2.0, .25)], -2.40, -1.86, 'secondary')
        low = .95
        _section(p, [(-under(.25), .25), (under(.25), .25), (under(low), low), (-under(low), low)],
                 -2.32, -2.18, 'skin')
        _section(p, [(-1.15, low), (1.15, low), (1.15, low + .14), (-1.15, low + .14)], -2.52, -2.18,
                 'secondary')
        _section(p, [(-under(low + .14), low + .14), (under(low + .14), low + .14), (0, rise)],
                 -2.48, -2.36, 'skin')
        _block(p, 0, -2.51, low + .14, rise - .10, .12, .05, 'secondary')
        for side in (-1, 1):
            _beam(p, (side * .06, low + .45, -2.51), (side * .72, low + .17, -2.51), .03)
            _beam(p, (side * 1.10, .27, -2.33), (side * .62, low - .02, -2.33), .035)
        _block(p, 0, -2.35, .40, .80, .72, .04, 'eye', ao=.1)
        _block(p, 0, -2.38, .34, .40, .86, .08, 'primary')
        _barge(p, hw, rise, -2.62)
        _section(p, [(-hw, 0), (hw, 0), (0, rise)], 1.86, 2.0, 'skin')
        _block(p, 0, 2.03, .42, .70, .30, .05, 'secondary')
        _chimney(p, 1.0, 1.10, .80, rise + .55)
    elif kind == 'dormer':
        # The ridge runs along X. A gabled dormer lights the front slope.
        rise, z0, z1 = 1.95, -2.55, 2.20
        mid = (z0 + z1) / 2
        _x_ridge(p, -2.08, 2.08, rise, z0, z1, count=3)
        _rafters(p, 0, rise, z0, z1, along='x', count=3, x0=-1.90, x1=1.90)
        for x in (-1.93, 1.93):
            _x_gable(p, x, rise, z0, z1)
        _plates(p, (.26, .22, 0))

        def slope(z):
            return T + rise * (z - z0) / (mid - z0)
        dz, dx, top = -1.55, -.45, 1.42
        _block(p, dx, (dz + .05) / 2, slope(dz) - .10, top, 1.10, .05 - dz, 'skin')
        _block(p, dx, dz - .02, slope(dz) + .10, top - .12, .56, .04, 'eye', ao=.1)
        _block(p, dx, dz - .05, slope(dz) + .04, slope(dz) + .10, .72, .10, 'primary')
        _block(p, dx, dz - .05, slope(dz) + .10, top - .12, .06, .04, 'secondary')
        for side in (-1, 1):
            _slab(p, [(dx + side * .68, top - .02, dz - .22), (dx, top + .52, dz - .22),
                      (dx, top + .52, .05), (dx + side * .68, top - .02, .05)], .10, 'eye', ao=.06)
        _section(p, [(dx - .56, top - .06), (dx + .56, top - .06), (dx, top + .42)], dz - .14, dz, 'skin')
        _chimney(p, 1.62, mid, .60, rise + .70, w=.60, d=.60)
    elif kind == 'hip':
        rise = 1.80
        e = [V(-2.20, T, -2.55), V(2.20, T, -2.55), V(2.20, T, 2.20), V(-2.20, T, 2.20)]
        mid = -.175
        r = [V(-.70, rise + T, mid), V(.70, rise + T, mid)]
        for outline in ([e[0], e[1], r[1], r[0]], [e[2], e[3], r[0], r[1]], [e[3], e[0], r[0]], [e[1], e[2], r[1]]):
            _slab(p, outline, T, 'eye', ao=-.02)
        _courses(p, e[0], e[1], r[0], r[1])
        _courses(p, e[3], e[2], r[0], r[1])
        p.prism((-.72, rise + T + .02, mid), (.72, rise + T + .02, mid), .08, .08, 4, 'primary', up=Y)
        for corner, ridge in zip(e, (r[0], r[1], r[1], r[0])):
            _beam(p, corner + V(0, -T * .4, 0), ridge + V(0, T * .3, 0), .045, 'primary')
        _plates(p, (.26, .22, .26))
        _chimney(p, -.70, mid, 1.0, rise + .55, w=.46, d=.46)
        _chimney(p, 1.15, 1.10, .55, rise + .25, w=.46, d=.40)
        # A small louvre on the back slope.
        _block(p, -.9, .95, .95, 1.36, .50, .30, 'secondary')
        _wedge(p, [(-1.2, 1.36, .80), (-.6, 1.36, .80), (-.6, 1.52, 1.10), (-1.2, 1.52, 1.10)], 'eye',
               bottom=1.36)
    elif kind == 'stepped':
        # Crow-stepped stone gables close both ends of a Z ridge.
        rise, hw = 2.0, 2.12
        _gable_pair(p, hw, rise, -2.0, 2.0)
        _rafters(p, hw, rise, -1.90, 1.90, count=2)
        _plates(p, (0, 0, .22))
        for z in (-2.10, 2.10):
            _section(p, [(-2.06, 0), (2.06, 0), (0, rise + .06)], z - .16, z + .16, 'skin')
            for k in range(3):
                x = 1.80 - k * .54
                y = T + rise * (1 - (x - .27) / hw) + .25
                for side in (-1, 1):
                    _block(p, side * x, z, 0, y, .54, .34, 'skin', ao=.03 * k)
                    _block(p, side * x, z, y, y + .07, .60, .40, 'hair')
            _block(p, 0, z, 0, rise + .70, .44, .34, 'skin')
            _block(p, 0, z, rise + .70, rise + .80, .54, .44, 'hair')
        p.prism((0, rise + .80, -2.10), (0, rise + 1.10, -2.10), .07, .02, 5, 'metal', up=Z)
        _chimney(p, 0, 2.10, rise + .80, rise + .92, w=.44, d=.34)
        _block(p, 0, -2.28, .55, 1.15, .30, .04, 'eye', ao=.1)
        _block(p, 0, -2.30, .49, .55, .40, .08, 'primary')
    elif kind == 'step_ridge':
        # A tall wing meets a lower wing. Its gable shows above the low ridge.
        z0, z1 = -2.55, 2.20
        mid = (z0 + z1) / 2
        _x_ridge(p, -2.08, .26, 2.10, z0, z1)
        _x_ridge(p, .14, 2.08, 1.45, z0, z1)
        _rafters(p, 0, 2.10, z0, z1, along='x', count=2, x0=-1.90, x1=.10)
        _x_gable(p, -2.01, 2.10, z0, z1)
        _x_gable(p, .19, 2.10, z0, z1)
        _x_gable(p, 2.01, 1.45, z0, z1)
        _block(p, .28, mid, 1.66, 1.98, .04, .34, 'eye', ao=.1)
        _block(p, .30, mid, 1.60, 1.66, .08, .44, 'primary')
        _plates(p, (.28, .24, 0))
        _chimney(p, .40, 1.05, .70, 2.55, w=.48, d=.48)


# ---- trade rooms -------------------------------------------------------------

def _trade(p, kind):
    if kind == 'smithy':
        # The forge stands against -X. The anvil and quench tub stand against +X.
        # A stone hearth with an ash pit carries a sunken fire bed between two cheeks.
        _block(p, -1.30, 0, 0, .74, .88, 1.44, 'hair', ao=-.04)
        _block(p, -.855, 0, .10, .46, .02, .62, 'eye', ao=.22)
        _block(p, -1.27, 0, .74, .84, .94, 1.54, 'hair', ao=.08)
        for z in (-.46, .46):
            _block(p, -1.30, z, .84, .98, .74, .14, 'hair', ao=.04)
        _block(p, -1.62, 0, .84, 1.10, .14, .78, 'hair')
        _block(p, -1.24, 0, .84, .90, .58, .78, 'secondary', ao=-.10)
        p.lathe([(.22, .88), (.12, 1.0)], 6, 'accent', center=(-1.24, 0, 0), cap_start=True,
                tip_end=V(-1.24, 1.12, 0), ao=.24)
        # The hood flares over the fire on two iron stays and feeds the flue.
        _block(p, -1.33, 0, 1.52, 1.64, .92, 1.60, 'secondary')
        _block(p, -1.36, 0, 1.64, 2.12, .86, 1.46, 'hair', taper=(.46, .38))
        _block(p, -1.55, 0, 2.12, WALL, .40, .55, 'hair')
        for z in (-.72, .72):
            _beam(p, (-.84, .86, z), (-.82, 1.53, z), .025, 'metal')
        # Leather bellows on a stand feed the tuyere at the back of the fire.
        _block(p, -1.40, 1.04, 0, .52, .50, .36, 'secondary')
        _block(p, -1.38, 1.04, .52, .58, .60, .44, 'primary')
        p.loft([[V(-1.66, y, z) for y, z in ((.58, .84), (.58, 1.24), (.84, 1.24), (.84, .84))],
                [V(-1.10, y, z) for y, z in ((.58, .96), (.58, 1.12), (.66, 1.12), (.66, .96))]],
               'secondary', cap_start=True, cap_end=True, ao=-.06)
        _slab(p, [(-1.68, .86, .82), (-1.10, .68, .94), (-1.10, .68, 1.14), (-1.68, .86, 1.26)], .04, 'primary')
        p.prism((-1.10, .62, 1.04), (-1.36, .90, .42), .035, .03, 5, 'metal', up=Y)
        _beam(p, (-1.60, .88, 1.04), (-1.02, 1.62, 1.04), .03, 'primary')
        p.lathe([(.20, 0), (.18, .46)], 6, 'secondary', center=(.98, 0, -.40), cap_start=True, cap_end=True)
        _block(p, .98, -.40, .46, .58, .18, .34, 'metal', taper=1.4)
        _block(p, .98, -.40, .58, .70, .22, .52, 'metal')
        p.prism((.98, .64, -.66), (.98, .64, -.90), .055, .01, 4, 'metal', up=Y)
        _beam(p, (.92, .74, -.30), (1.12, .72, -.10), .025, 'primary')
        p.lathe([(.30, 0), (.33, .48)], 8, 'primary', center=(1.22, 0, .70), cap_start=True, cap_end=True)
        p.lathe([(.29, .44)], 8, 'eye', center=(1.22, 0, .70), cap_end=True)
        _block(p, 1.70, 1.05, 1.45, 1.53, .06, 1.10, 'secondary')
        for k, z in enumerate((.62, .86, 1.10, 1.34)):
            _block(p, 1.66, z, .95 + .06 * (k % 2), 1.48, .03, .04, 'metal')
            _block(p, 1.66, z, .92 + .06 * (k % 2), .99 + .06 * (k % 2), .05, .10, 'metal')
    elif kind == 'tavern':
        # The bar runs along +X. A table and stools stand across the aisle.
        _block(p, .98, -.20, 0, 1.0, .34, 2.30, 'primary')
        _block(p, .96, -.20, 1.0, 1.07, .48, 2.40, 'secondary')
        _block(p, .82, -.20, .06, .94, .04, 2.20, 'secondary')
        for k, z in enumerate((-1.10, -.55, .05, .60)):
            p.lathe([(.04, 0), (.045, .14)], 5, 'metal' if k % 2 else 'primary', center=(.98, 1.07, z),
                    cap_start=True, cap_end=True)
        for z in (-1.0, -.10, .80):
            _block(p, 1.58, z, 0, .26, .30, .62, 'secondary')
            _cask(p, 1.40, 1.86, .26, z, .26)
        _block(p, 1.62, 0, 1.22, 1.28, .26, 1.80, 'secondary')
        for z in (-.6, 0, .6):
            p.lathe([(.06, 0), (.07, .18)], 5, 'accent', center=(1.62, 1.28, z), cap_start=True, cap_end=True)
        _block(p, -1.25, -.40, .70, .78, .78, 1.30, 'primary')
        for z in (-.92, .12):
            _block(p, -1.25, z, 0, .70, .60, .10, 'secondary')
        for x, z in ((-.78, -.70), (-.78, -.10), (-1.25, .55)):
            p.lathe([(.16, 0), (.12, .42), (.17, .46)], 6, 'secondary', center=(x, 0, z),
                    cap_start=True, cap_end=True)
        p.lathe([(.05, 0), (.055, .15)], 5, 'metal', center=(-1.20, .78, -.50), cap_start=True, cap_end=True)
        _barrel(p, -1.40, 0, 1.30, .28, .72)
    elif kind == 'bakery':
        # A domed oven stands against -X. The bread racks stand against +X.
        _block(p, -1.25, .10, 0, .70, 1.00, 1.50, 'hair', ao=-.04)
        p.lathe([(.66, .70), (.62, .98), (.46, 1.26), (.20, 1.44)], 8, 'skin',
                center=(-1.25, 0, .10), cap_start=True, tip_end=V(-1.25, 1.50, .10))
        _block(p, -.76, .10, .80, 1.12, .12, .52, 'eye', ao=.22)
        _block(p, -.74, .10, .74, .80, .20, .64, 'hair')
        _block(p, -1.55, .55, 1.20, WALL, .34, .34, 'hair')
        _beam(p, (-.80, .05, -.55), (-.98, 1.75, -.66), .025, 'primary')
        _slab(p, [(-.70, .06, -.58), (-.90, .06, -.58), (-.90, .06, -.30), (-.70, .06, -.30)], .03, 'primary')
        for x in (1.30, 1.70):
            for z in (-1.20, .40):
                _block(p, x, z, 0, 1.82, .05, .05, 'secondary')
        for k, y in enumerate((.42, .92, 1.42)):
            _block(p, 1.50, -.40, y, y + .04, .46, 1.66, 'primary')
            for z in (-.95, -.40, .15):
                p.lathe([(.11, 0), (.14, .06), (.07, .13)], 6, 'accent', center=(1.50, y + .04, z),
                        scale_z=.75, cap_start=True, cap_end=True)
        _block(p, -1.20, -1.15, .45, .80, .70, .50, 'primary', taper=(1.1, 1.15))
        for x in (-1.45, -.95):
            _block(p, x, -1.15, 0, .45, .07, .40, 'secondary')
        for x, z in ((1.30, .95), (1.30, 1.40)):
            p.lathe([(.18, 0), (.21, .26), (.12, .52)], 5, 'skin', center=(x, 0, z), cap_start=True, cap_end=True)
    elif kind == 'weaver':
        # An upright loom stands against -X. A spinning wheel stands against +X.
        for z in (-.85, .85):
            _block(p, -1.30, z, 0, 1.80, .08, .08, 'secondary')
            _block(p, -.95, z, 0, 1.10, .08, .08, 'secondary')
            _block(p, -1.12, z, .10, .18, .44, .06, 'secondary')
        for x, y, r in ((-1.30, 1.70, .05), (-.95, 1.0, .05), (-1.18, .40, .045)):
            p.prism((x, y, -.92), (x, y, .92), r, r, 5, 'primary', up=Y)
        for k in range(7):
            z = -.66 + k * .22
            _beam(p, (-1.28, 1.68, z), (-1.0, 1.02, z), .008, 'skin')
        _slab(p, [(-1.0, .98, -.78), (-1.16, .45, -.78), (-1.16, .45, .78), (-1.0, .98, .78)], .02, 'accent')
        _block(p, -.72, 0, .44, .50, .26, 1.10, 'primary')
        for z in (-.45, .45):
            _block(p, -.72, z, 0, .44, .22, .06, 'secondary')
        p.prism((1.28, .80, -.30), (1.34, .80, -.30), .40, .40, 10, 'primary', up=Y)
        p.prism((1.24, .80, -.30), (1.40, .80, -.30), .06, .06, 6, 'secondary', up=Y)
        _block(p, 1.32, -.10, .34, .42, .14, .90, 'secondary')
        for z in (-.50, .30):
            _beam(p, (1.32, .03, z), (1.32, .40, z * .9), .03)
        _beam(p, (1.32, .40, -.10), (1.32, .82, -.30), .025)
        _block(p, 1.32, .35, .42, .70, .08, .10, 'secondary')
        p.lathe([(.26, 0), (.30, .26)], 7, 'primary', center=(1.25, 0, 1.05), cap_start=True, cap_end=True)
        for k, (dx, dz) in enumerate(((-.08, -.06), (.09, .04), (-.02, .12))):
            p.lathe([(.06, -.07), (.10, 0), (.06, .07)], 5, ('accent', 'skin', 'metal')[k],
                    center=(1.25 + dx, .30, 1.05 + dz), cap_start=True, cap_end=True)
        for k, z in enumerate((1.36, 1.60)):
            p.prism((1.60, .012, z), (1.64, 1.0, z + .04), .10, .10, 6, ('accent', 'metal')[k], up=Z)
    elif kind == 'hall':
        # The high table stands on a dais between two banners. It faces -Z.
        _block(p, 0, .55, 0, .18, 3.40, 1.50, 'primary', ao=-.04)
        _block(p, 0, .35, .92, 1.0, 2.60, .80, 'primary')
        for x in (-1.0, 1.0):
            _block(p, x, .35, .18, .92, .12, .62, 'secondary')
        _block(p, 0, .35, .98, 1.02, 2.20, .62, 'accent', ao=.06)
        _block(p, 0, 1.02, .18, .66, .66, .56, 'secondary')
        _block(p, 0, 1.24, .66, 2.10, .66, .12, 'secondary')
        _block(p, 0, 1.24, 2.10, 2.22, .78, .14, 'metal')
        for x in (-.90, .90):
            _block(p, x, 1.0, .18, .64, .48, .44, 'secondary')
            _block(p, x, 1.18, .64, 1.40, .48, .08, 'secondary')
        for x in (-.55, .55):
            p.lathe([(.07, 0), (.05, .12), (.08, .16)], 6, 'metal', center=(x, 1.0, .38), cap_start=True, cap_end=True)
        p.lathe([(.16, 0), (.18, .06), (.10, .10)], 7, 'skin', center=(0, 1.0, .25), cap_start=True, cap_end=True)
        for x in (-1.55, 1.55):
            _block(p, x, 1.10, 0, 2.70, .07, .07, 'secondary')
            _block(p, x, 1.10, 2.62, 2.68, .70, .05, 'metal')
            _section(p, [(x - .32, 1.38), (x, 1.18), (x + .32, 1.38), (x + .32, 2.62), (x - .32, 2.62)],
                     1.04, 1.08, 'accent')
            _block(p, x, 1.03, 1.85, 2.15, .30, .02, 'metal')
            p.lathe([(.06, 2.70)], 5, 'metal', center=(x, 0, 1.10), cap_start=True, tip_end=V(x, 2.86, 1.10))
    elif kind == 'hearth':
        # A great fireplace whose back is the wall face at z = 0.
        for x in (-.95, .95):
            _block(p, x, -.30, 0, 1.40, .34, .60, 'hair')
        _block(p, 0, -.32, 1.40, 1.70, 2.40, .70, 'hair', ao=.06)
        _block(p, 0, -.20, 1.70, 3.20, 1.90, .40, 'hair', taper=(.55, .6))
        _block(p, 0, -.48, 1.54, 1.62, 2.44, .10, 'primary')
        _block(p, 0, -.06, .06, 1.30, 1.56, .12, 'eye', ao=.22)
        _block(p, 0, -.30, 0, .06, 1.80, .80, 'hair', ao=-.08)
        for x in (-.45, .45):
            _block(p, x, -.45, .06, .38, .06, .40, 'metal')
        for k in range(3):
            p.prism((-.50, .14 + k * .02, -.20 - k * .14), (.50, .14 + k * .02, -.28 - k * .10), .07, .07, 5,
                    'primary', up=Y)
        p.lathe([(.36, .10), (.28, .40)], 5, 'accent', center=(0, 0, -.36), cap_start=True,
                tip_end=V(.02, .95, -.36), ao=.24)
        _block(p, 0, -.62, 1.96, 2.40, .52, .06, 'accent')
        _block(p, 0, -.66, 2.05, 2.30, .26, .04, 'metal')


# ---- goods by the entrances --------------------------------------------------

def _goods(p, kind):
    if kind == 'iron':
        for x in (-.55, -.15):
            _block(p, x, 0, 0, .62, .07, .40, 'secondary')
        p.prism((-.40, .74, 0), (-.30, .74, 0), .30, .30, 9, 'hair', up=Y)
        p.prism((-.62, .74, 0), (-.08, .74, 0), .03, .03, 5, 'metal', up=Y)
        _block(p, -.35, 0, .30, .40, .48, .40, 'primary')
        _beam(p, (-.60, .78, 0), (-.80, .70, .14), .02, 'metal')
        for k in range(4):
            p.prism((.20, .06 + k * .05, -.18 + k * .02), (.78, .06 + k * .05, -.10 + k * .02), .03, .03, 4,
                    'metal', up=Y)
        _block(p, .48, -.14, 0, .06, .70, .20, 'secondary')
        p.lathe([(.14, 0), (.16, .28)], 6, 'primary', center=(.52, 0, .24), cap_start=True, cap_end=True)
        p.lathe([(.15, .26)], 6, 'eye', center=(.52, 0, .24), cap_end=True)
        _block(p, .10, .38, 0, .90, .50, .05, 'primary')
        for k in range(3):
            x = -.06 + k * .16
            for a in range(3):
                a0, a1 = pi * (a / 3) + pi, pi * ((a + 1) / 3) + pi
                _beam(p, (x + .05 * cos(a0), .74 + .05 * sin(a0), .35),
                      (x + .05 * cos(a1), .74 + .05 * sin(a1), .35), .012, 'metal')
    elif kind == 'casks':
        _barrel(p, -.42, 0, .05, .26, .72)
        _barrel(p, .10, 0, .10, .26, .72)
        _barrel(p, -.16, .72, .08, .24, .62)
        for z in (-.30, .20):
            _block(p, .62, z, 0, .08, .50, .10, 'secondary')
        p.prism((.62, .31, -.38), (.62, .31, .26), .23, .23, 7, 'primary', up=Y)
        p.prism((.62, .31, -.40), (.62, .31, -.36), .18, .18, 7, 'secondary', up=Y)
        _block(p, .42, -.66, 0, .40, .44, .40, 'primary', ao=.04)
        _block(p, .42, -.66, .40, .44, .48, .44, 'secondary')
        p.lathe([(.05, 0), (.055, .14)], 5, 'metal', center=(.30, .44, -.68), cap_start=True, cap_end=True)
    elif kind == 'bread':
        _block(p, 0, 0, .70, .76, 1.30, .66, 'primary')
        for x in (-.55, .55):
            for z in (-.24, .24):
                _beam(p, (x, .03, z), (x * .9, .70, z * .7), .03, 'secondary')
        for k, x in enumerate((-.38, .30)):
            p.lathe([(.18, 0), (.24, .14)], 7, 'secondary', center=(x, .76, 0), cap_start=True, cap_end=True)
            for j in range(3):
                a = j * 2.1 + k
                p.lathe([(.07, 0), (.09, .04), (.04, .09)], 5, 'accent',
                        center=(x + .09 * cos(a), .86, .09 * sin(a)), cap_start=True, cap_end=True)
        for x, z in ((.55, .50), (.18, .56)):
            p.lathe([(.20, 0), (.23, .30), (.12, .58)], 5, 'skin', center=(x, 0, z), cap_start=True, cap_end=True)
        _block(p, -.50, .52, 0, .30, .40, .30, 'primary')
    elif kind == 'cloth':
        _block(p, 0, 0, .74, .80, 1.30, .60, 'primary')
        for x in (-.48, .48):
            for dx in (-.16, .16):
                _beam(p, (x + dx, .03, 0), (x, .74, 0), .03, 'secondary')
        # Folded lengths of cloth in short stacks, each fold a little proud of the one below.
        for k, (x, regions) in enumerate(((-.40, ('accent', 'metal', 'accent')), (-.06, ('eye', 'skin')),
                                          (.24, ('metal', 'eye', 'accent')))):
            for j, region in enumerate(regions):
                p.box((x + .01 * (j % 2), .83 + .065 * j, .02 * (j - 1)), (.30 - .02 * j, .06, .46), region,
                      bevel=.018, ao=.04 * j - .02)
        _slab(p, [(.40, .80, -.30), (.58, .80, -.30), (.62, .30, -.32), (.38, .30, -.32)], .02, 'accent')
        p.lathe([(.18, 0), (.22, .24)], 7, 'secondary', center=(.30, 0, .52), cap_start=True, cap_end=True)
        for k, (dx, dz) in enumerate(((-.06, -.04), (.07, .05))):
            p.lathe([(.06, -.06), (.09, 0), (.06, .06)], 5, ('metal', 'eye')[k],
                    center=(.30 + dx, .28, .52 + dz), cap_start=True, cap_end=True)
    elif kind == 'cart':
        _block(p, 0, -.05, .48, .58, .92, 1.30, 'primary')
        for side in (-1, 1):
            _block(p, side * .44, -.05, .58, .82, .05, 1.30, 'primary')
            p.prism((side * .56, .34, .12), (side * .50, .34, .12), .34, .34, 9, 'secondary', up=Y)
            p.prism((side * .58, .34, .12), (side * .48, .34, .12), .07, .07, 6, 'metal', up=Y)
            _beam(p, (side * .38, .52, -.68), (side * .34, .64, -1.20), .03, 'secondary')
        p.prism((-.56, .34, .12), (.56, .34, .12), .03, .03, 4, 'metal', up=Y)
        _block(p, 0, .58, 0, .48, .06, .06, 'secondary')
        for x, z in ((-.18, -.30), (.18, -.25), (0, .25)):
            p.lathe([(.18, 0), (.21, .22), (.10, .40)], 5, 'skin', center=(x, .58, z), cap_start=True, cap_end=True)
        p.lathe([(.12, 0), (.15, .20)], 6, 'accent', center=(.20, .58, .40), cap_start=True, cap_end=True)
    elif kind == 'wood':
        for row, (y, n) in enumerate(((.0, 5), (.20, 4), (.40, 3))):
            for k in range(n):
                x = -.62 + (k + row * .5) * .25
                p.prism((x, y + .11, -.32), (x, y + .11, .30), .11, .11, 5,
                        'primary' if (k + row) % 2 else 'secondary', up=Y, ao=.04 * row)
        for x in (-.80, .58):
            _block(p, x, -.01, 0, .74, .07, .07, 'secondary')
        p.lathe([(.24, 0), (.22, .42)], 7, 'primary', center=(.86, 0, .18), cap_start=True, cap_end=True)
        p.lathe([(.21, .42)], 7, 'skin', center=(.86, 0, .18), cap_end=True)
        _beam(p, (.80, .42, .14), (1.02, .76, .30), .022, 'primary')
        _block(p, .82, .14, .40, .50, .08, .06, 'metal')
        for k in range(3):
            p.prism((.70 + k * .08, .05, -.30 + k * .03), (.88 + k * .06, .05, -.10 + k * .05), .045, .045, 4,
                    'skin', up=Y)
    elif kind == 'produce':
        for k, (x, z, region) in enumerate(((-.42, -.05, 'hair'), (.12, -.05, 'accent'), (-.16, .02, 'eye'))):
            y = .36 if k == 2 else 0
            _block(p, x, z, y, y + .36, .50, .40, 'primary', ao=.04)
            _block(p, x, z, y + .30, y + .38, .44, .34, region, ao=.10)
            for j in range(3):
                p.lathe([(.06, -.05), (.09, 0), (.05, .06)], 5, region,
                        center=(x - .14 + j * .14, y + .42, z + .04 * (j % 2)), cap_start=True, cap_end=True)
        p.lathe([(.16, 0), (.22, .26)], 7, 'secondary', center=(.62, 0, .12), cap_start=True, cap_end=True)
        for j in range(3):
            a = j * 2.1
            p.lathe([(.07, -.05), (.10, 0), (.06, .07)], 5, 'hair',
                    center=(.62 + .09 * cos(a), .30, .12 + .09 * sin(a)), cap_start=True, cap_end=True)


# ---- courts ------------------------------------------------------------------

def _setts(p, x0, x1, z0, z1, cols, rows, top=.14):
    w, d = (x1 - x0) / cols, (z1 - z0) / rows
    for j in range(rows):
        x = x0 - (.5 * w if j % 2 else 0)
        while x < x1 - 1e-6:
            a, b = max(x, x0), min(x + w, x1)
            if b - a > .05:
                _block(p, (a + b) / 2, z0 + (j + .5) * d, top - .025, top, b - a - .035, d - .035, 'skin',
                       cap_start=False, ao=.05 * ((j + round(x * 7)) % 3 - 1))
            x += w


def _court(p, kind):
    _block(p, 0, 0, 0, .115, 2, 2, 'primary', cap_start=False)
    if kind == 'gutter':
        # A shallow stone channel drains along Z to a grate.
        _setts(p, -1, -.18, -1, 1, 2, 4)
        _setts(p, .18, 1, -1, 1, 2, 4)
        for x in (-.16, .16):
            _block(p, x, 0, .115, .135, .05, 2, 'secondary', cap_start=False)
        _block(p, 0, 0, .10, .118, .30, 2, 'secondary', ao=-.08, cap_start=False)
        _block(p, 0, .30, .118, .124, .28, .36, 'metal', cap_start=False)
        for z in (.18, .26, .34, .42):
            _block(p, 0, z, .124, .128, .26, .03, 'eye', cap_start=False)
    elif kind == 'flags':
        # Large flags with grass in the open joints.
        flags = [(-1, -.28, -1, -.22), (-.28, .46, -1, -.40), (.46, 1, -1, .10), (-.28, .46, -.40, .30),
                 (-1, -.28, -.22, .52), (-1, -.40, .52, 1), (-.40, .30, .30, 1), (.30, 1, .10, .62),
                 (.30, 1, .62, 1)]
        _block(p, 0, 0, .115, .12, 2, 2, 'hair', ao=-.06, cap_start=False)
        for k, (a, b, c, d) in enumerate(flags):
            _block(p, (a + b) / 2, (c + d) / 2, .115, .14, b - a - .05, d - c - .05, 'skin',
                   cap_start=False, ao=.05 * (k % 3 - 1))
    elif kind == 'worn':
        # Lost setts leave a trodden patch and a puddle.
        _setts(p, -1, 1, -1, -.10, 4, 2)
        _setts(p, -1, -.10, -.10, 1, 2, 2)
        _setts(p, .65, 1, -.10, 1, 1, 2)
        _block(p, .275, .45, .115, .125, .75, 1.10, 'primary', ao=.08, cap_start=False)
        _wedge(p, [(.05, .126, .25), (.42, .126, .10), (.56, .126, .55), (.20, .126, .78)], 'eye', bottom=.12)
        for x, z in ((-.05, .05), (.60, -.02)):
            p.lathe([(.05, .115), (.08, .16)], 4, 'hair', center=(x, 0, z), cap_start=False, tip_end=V(x, .22, z))
    elif kind == 'kerb':
        # Setts toward -Z meet a grass verge behind a kerb.
        _setts(p, -1, 1, -1, -.10, 4, 2)
        _block(p, 0, -.02, .115, .15, 2, .16, 'skin', ao=.06, cap_start=False)
        for x in (-.66, 0, .66):
            _block(p, x, -.02, .149, .151, .02, .16, 'primary', cap_start=False)
        _block(p, 0, .53, .115, .135, 2, .94, 'primary', ao=.06, cap_start=False)
        _block(p, 0, .80, .135, .14, 2, .40, 'hair', cap_start=False)
        for x in (-.70, .10, .78):
            p.lathe([(.06, .13), (.10, .18)], 4, 'hair', center=(x, 0, .78), cap_start=False, tip_end=V(x, .27, .78))
        p.lathe([(.11, .115), (.10, .62), (.12, .70)], 6, 'skin', center=(.86, 0, .04),
                cap_start=False, cap_end=True)


# ---- keep --------------------------------------------------------------------

THICK = .70
KEEP_H = 5.40


def _keep_face(p, x0, x1, holes=(), trim=False):
    """One straight outer wall along -Z between x0 and x1 with carved machicolations and coped merlons."""
    z = -2 + THICK / 2
    wall_end = x1 - THICK if trim else x1
    top_end = x1 - .40 if trim else x1
    cuts = [(a - .02, b + .02) for a, b, _, _ in holes]
    _openings(p, x0, wall_end, list(holes), KEEP_H, THICK, 'skin', z=z)
    _band(p, x0, wall_end, cuts, z - .10, 0, .70, THICK + .20, 'hair', taper=(1, .8), ao=-.08)
    high_cuts = [(a, b) for a, b, low, high in holes if high > 2.6]
    # The string course at the hall floor runs through the wall and stands proud of both faces.
    _band(p, x0, wall_end, high_cuts, z, 2.60, 2.72, THICK + .10, 'hair')
    _block(p, (x0 + wall_end) / 2, z - .06, KEEP_H - .16, KEEP_H, wall_end - x0, THICK + .16, 'hair', ao=.06)
    # Two shallow courses break the ashlar outside. They stop short of the hall face.
    for low in (1.62, 4.02):
        _band(p, x0, wall_end, [(a - .04, b + .04) for a, b, lo, hi in holes if lo < low + .06 < hi], z - .05,
              low, low + .06, THICK, 'hair', ao=.04)
    # Oak wainscot lines the hall below the string course.
    _band(p, x0, wall_end, [(a, b) for a, b, lo, hi in holes if lo < 1.2], z + THICK / 2 + .02, 0, 1.18, .04,
          'secondary', ao=-.04, cap_start=False)
    # Carved stone machicolations: stepped triple-tier corbels supporting a projected parapet lip.
    mach_n = max(4, round((top_end - x0) / .64))
    mach_step = (top_end - x0) / mach_n
    for k in range(mach_n):
        cx = x0 + (k + .5) * mach_step
        _block(p, cx, -2.06, KEEP_H - .54, KEEP_H - .38, .18, .14, 'primary', ao=-.04, cap_start=False)
        _block(p, cx, -2.10, KEEP_H - .38, KEEP_H - .22, .20, .20, 'skin', ao=.02, cap_start=False)
        _block(p, cx, -2.13, KEEP_H - .22, KEEP_H - .04, .22, .26, 'hair', ao=.06, cap_start=False)
        if k < mach_n - 1:
            mx = cx + mach_step / 2
            _block(p, mx, -2.12, KEEP_H - .18, KEEP_H - .06, mach_step * .48, .10, 'eye', ao=-.12)
    # Slightly projecting machicolated parapet breastwork & coped merlons with cross-slits.
    _block(p, (x0 + top_end) / 2, -1.90, KEEP_H, KEEP_H + .45, top_end - x0, .54, 'skin')
    _block(p, (x0 + top_end) / 2, -1.90, KEEP_H + .43, KEEP_H + .50, top_end - x0, .58, 'hair', ao=.05)
    n = max(2, round((top_end - x0) / .9))
    step = (top_end - x0) / n
    for k in range(n):
        mx = x0 + (k + .5) * step
        mw = step * .58
        _block(p, mx, -1.90, KEEP_H + .45, KEEP_H + .90, mw, .44, 'skin', ao=.04)
        _block(p, mx, -1.90, KEEP_H + .90, KEEP_H + .98, mw + .06, .50, 'hair', bevel=.012, ao=.08)
        _block(p, mx, -2.125, KEEP_H + .54, KEEP_H + .84, .06, .03, 'eye', ao=.14)


def _hall_sconce(p, x, y, face):
    """An iron cresset with a burning flame on the hall face, which looks toward +Z."""
    _block(p, x, face + .02, y - .10, y + .16, .10, .04, 'metal')
    _beam(p, (x, y, face + .03), (x, y - .02, face + .20), .016, 'metal')
    p.lathe([(.05, y - .05), (.09, y + .04)], 5, 'metal', center=(x, 0, face + .22), cap_start=True, cap_end=True)
    p.lathe([(.06, y + .04)], 4, 'accent', center=(x, 0, face + .22), tip_end=V(x, y + .26, face + .22), ao=.26)


def _slit(p, x, low, high, face=-2.0):
    """A dressed stone crosslet arrow loop with splayed sill and hood lintel."""
    mid = (low + high) / 2 + .06
    _block(p, x, face + .01, low - .08, high + .08, .36, .08, 'primary', ao=.02)
    _block(p, x, face - .015, low, high, .09, .05, 'eye', ao=.16)
    _block(p, x, face - .015, mid - .04, mid + .04, .26, .05, 'eye', ao=.16)
    _block(p, x, face - .03, low - .08, low, .42, .10, 'hair', ao=.06)
    _block(p, x, face - .03, high, high + .08, .42, .10, 'hair', ao=.06)


def _gothic_light(p, cx, low, spring, half, face, frame='hair'):
    """A Gothic pointed window with carved stone tracery, mullion, transom, trefoil cusp and hood mould."""
    peak = spring + half * 1.45
    def outline(r, base, apex):
        return [(cx - r, base), (cx + r, base), (cx + r, spring),
                (cx + r * .68, spring + (apex - spring) * .58), (cx, apex),
                (cx - r * .68, spring + (apex - spring) * .58), (cx - r, spring)]
    # Molded stone surround and proud drip hood mould.
    _section(p, outline(half + .12, low - .08, peak + .14), face - .06, face + .02, frame, ao=.04)
    _section(p, outline(half + .05, low - .02, peak + .06), face - .085, face - .04, 'primary', ao=.06)
    # Recessed leaded dark glass sitting proud of the surround backing, behind the stone tracery.
    _section(p, outline(half - .01, low, peak - .02), face - .10, face - .075, 'eye', ao=.14)
    # Stone central mullion, transom bar, pointed tracery Y-ribs and oculus ring in the head.
    _block(p, cx, face - .105, low, spring + half * .55, .048, .045, frame, cap_start=False)
    transom_y = low + (spring - low) * .55
    _block(p, cx, face - .105, transom_y - .022, transom_y + .022, half * 2, .045, frame)
    for side in (-1, 1):
        _beam(p, (cx, spring + half * .35, face - .105), (cx + side * half * .68, spring + half * .82, face - .105), .024, frame)
        _beam(p, (cx + side * half * .42, low, face - .102), (cx + side * half * .42, spring, face - .102), .014, 'secondary')
    # Trefoil tracery quatrefoil ring at the Gothic arch head.
    oc_y = spring + half * .72
    p.prism((cx, oc_y, face - .085), (cx, oc_y, face - .118), half * .34, half * .34, 6, frame, up=Y)
    p.prism((cx, oc_y, face - .116), (cx, oc_y, face - .122), half * .20, half * .20, 6, 'eye', up=Y, ao=.16)
    # Molded projecting window sill.
    _block(p, cx, face - .09, low - .10, low - .01, (half + .18) * 2, .16, 'primary', bevel=.012, ao=.06)


def _keep(p, kind):
    if kind == 'corner':
        _keep_face(p, -2, 2)
        _slit(p, .70, 1.20, 2.10)
        _gothic_light(p, -.40, 3.30, 4.18, .28, -2.0)
        with _turned(p, pi / 2):
            _keep_face(p, -2, 2, trim=True)
            _slit(p, -.30, 1.20, 2.10)
            _gothic_light(p, .70, 3.30, 4.18, .28, -2.0)
        # Long and short chamfered quoins bond the outer corner.
        for k in range(7):
            low = .74 + k * .62
            long_x = k % 2 == 0
            sx, sz = (.66, .40) if long_x else (.40, .66)
            _block(p, -2.0 + sx / 2 - .03, -2.0 + sz / 2 - .03, low, low + .56, sx, sz, 'primary', bevel=.015, ao=.03 * (k % 2))
        # A richly corbelled bartizan rises from the outer corner with stepped corbel rings,
        # machicolated cornice, crosslet loops and lapped matte slate cone.
        c = -1.80
        p.lathe([(.18, 3.72), (.36, 3.96), (.56, 4.24), (.76, 4.56), (.80, 4.64), (.76, 4.72),
                 (.76, 6.56), (.84, 6.68), (.86, 6.92)], 8, 'skin',
                center=(c, 0, c), cap_start=True, cap_end=True,
                band_regions=['hair', 'primary', 'skin', 'hair', 'primary', 'skin', 'hair', 'primary'],
                band_ao=[-.08, -.04, 0, .04, .02, 0, .06, .08])
        # Machicolation brackets around the bartizan crown.
        for k in range(8):
            a = k * pi / 4 + pi / 8
            bx, bz = c + .79 * cos(a), c + .79 * sin(a)
            _block(p, bx, bz, 6.50, 6.72, .12, .12, 'primary', ao=.04)
        # Lapped matte slate cone (`hair` region, strictly non-glossy) with 5 stepped shingle rings.
        p.lathe([(.90, 6.92), (.74, 7.26), (.56, 7.62), (.38, 7.96), (.18, 8.26)], 8, 'hair',
                center=(c, 0, c), cap_start=True, tip_end=V(c, 8.46, c),
                band_regions=['hair', 'primary', 'hair', 'primary', 'hair'],
                band_ao=[-.04, .04, -.02, .05, .08])
        for y_ring, r_ring in ((7.26, .76), (7.62, .58), (7.96, .40)):
            p.lathe([(r_ring + .02, y_ring - .03), (r_ring, y_ring + .04)], 8, 'primary', center=(c, 0, c), ao=.04)
        p.prism((c, 8.34, c), (c, 8.80, c), .032, .024, 4, 'metal', up=Z)
        p.lathe([(.07, 8.52)], 5, 'metal', center=(c, 0, c), tip_start=V(c, 8.44, c), tip_end=V(c, 8.60, c))
        _section(p, [(c + .02, 8.78), (c + .52, 8.70), (c + .38, 8.62), (c + .50, 8.54), (c + .02, 8.52)],
                 c - .015, c + .015, 'accent')
        # Cross-shaped arrow loops on the bartizan outer faces.
        for dx, dz, wx, wz in ((0, -.76, .10, .05), (-.76, 0, .05, .10), (-.54, -.54, .08, .08)):
            _block(p, c + dx, c + dz, 5.45, 6.18, wx, wz, 'eye', ao=.14)
            _block(p, c + dx, c + dz, 5.76, 5.84, max(wx, .24) if wz < wx else wx, max(wz, .24) if wx < wz else wz, 'eye', ao=.14)
    elif kind == 'portal':
        _keep_face(p, -2, 2, [(-.82, .82, 0, 3.10)])
        # Multi-order moulded arch ring with proud hood mould and carved keystone.
        _arch_ring(p, 0, 1.94, .82, .22, -2.18, -1.30, 'primary', segments=8, top=3.10)
        _arch_ring(p, 0, 1.94, 1.04, .10, -2.24, -2.02, 'hair', segments=8)
        _block(p, 0, -2.20, 2.94, 3.24, .26, .18, 'skin', bevel=.015, ao=.08)
        for x in (-.94, .94):
            _block(p, x, -1.70, 0, 1.94, .24, .82, 'primary')
            _block(p, x, -1.72, 1.84, 1.98, .32, .88, 'hair', ao=.06)
        # Recessed raised iron portcullis grille inside the portal arch head (clear above y = 2.25).
        zp = -1.96
        for x in (-.64, -.32, 0.0, .32, .64):
            crown = 1.94 + max(0.0, (.82 ** 2 - x ** 2)) ** .5 - .04
            if crown > 2.38:
                p.prism((x, 2.36, zp), (x, crown, zp), .024, .024, 4, 'metal', up=Z)
                p.prism((x, 2.24, zp), (x, 2.36, zp), .004, .026, 4, 'metal', up=Z)
        _block(p, 0, zp, 2.44, 2.50, 1.24, .05, 'metal')
        # A projecting crenellated porch carries the sculpted arms of the keep.
        for x in (-1.30, 1.30):
            _block(p, x, -2.25, 0, 3.40, .44, .50, 'skin', taper=(1, .7))
            _block(p, x, -2.26, 0, .52, .50, .54, 'hair', ao=-.08)
            for row_y in (1.05, 1.85, 2.65):
                _block(p, x, -2.25, row_y, row_y + .09, .46, .48, 'primary', ao=.04)
        _block(p, 0, -2.25, 3.40, 3.62, 3.04, .54, 'hair', bevel=.015, ao=.06)
        for mx in (-1.20, -.40, .40, 1.20):
            _block(p, mx, -2.44, 3.62, 3.84, .36, .16, 'skin', ao=.05)
        # Sculpted heraldic coat-of-arms shield over the portal.
        _section(p, [(-.42, 3.66), (.42, 3.66), (.42, 4.44), (0, 4.68), (-.42, 4.44)], -2.11, -2.0, 'hair', ao=.04)
        _section(p, [(-.36, 3.70), (.36, 3.70), (.36, 4.40), (0, 4.62), (-.36, 4.40)], -2.14, -2.08, 'accent')
        _section(p, [(-.20, 3.90), (.20, 3.90), (.20, 4.30), (0, 4.42), (-.20, 4.30)], -2.17, -2.13, 'metal')
        for sign in (-1, 1):
            _leaf(p, sign * .80, sign, .80, 1.92, 1.30, region='secondary', z=-1.30)
            # Iron strap hinges on the open oak portal leaves.
            with _turned(p, sign * 1.30, sign * .80, 0, -1.30):
                for hy in (.45, 1.48):
                    _block(p, -sign * .36, -.045, hy, hy + .07, .68, .025, 'metal')
        for x in (-1.12, 1.12):
            _gothic_light(p, x, 3.95, 4.56, .22, -2.0)
        # Raised ashlar relief plates on the portal spandrels and upper wall.
        for row, (lo, hi) in enumerate(((3.66, 4.18), (4.22, 4.74))):
            for bx in (-1.70, 1.70):
                p.plate(V(bx, (lo + hi) / 2, -2.005), -Z, Y, .52, hi - lo - .04, .03,
                        'primary' if row % 2 else 'skin', shrink=.86, back=False, ao=.05 if row else -.04)
    elif kind == 'wall':
        _keep_face(p, -2, 2)
        # The keep stair climbs along the hall face, so the cressets stand on the hall floor above.
        for x in (-1.0, 1.0):
            _slit(p, x, 1.10, 2.0)
            _hall_sconce(p, x, 4.30, -2 + THICK)
        for x in (-.72, .72):
            _gothic_light(p, x, 3.24, 4.18, .26, -2.0)
        # A richly corbelled garderobe/latrine turret with lapped matte slate hood and stepped buttresses.
        _block(p, 0, -2.28, 4.05, 4.95, .82, .56, 'skin')
        _block(p, 0, -2.57, 4.35, 4.72, .10, .04, 'eye', ao=.14)
        _block(p, 0, -2.28, 4.02, 4.10, .88, .60, 'hair', ao=.04)
        for x in (-.32, 0.0, .32):
            _block(p, x, -2.14, 3.56, 3.74, .14, .26, 'primary', ao=-.04)
            _block(p, x, -2.22, 3.74, 3.92, .15, .40, 'skin', ao=.02)
            _block(p, x, -2.28, 3.92, 4.06, .16, .52, 'hair', ao=.06)
        _wedge(p, [(-.46, 4.95, -2.60), (.46, 4.95, -2.60), (.46, 5.24, -2.0), (-.46, 5.24, -2.0)], 'hair',
               bottom=4.95)
        for k in range(3):
            f = (k + .5) / 3
            y_c = 4.97 + .27 * f
            z_c = -2.60 + .60 * f
            _block(p, 0, z_c, y_c, y_c + .035, .94, .16, 'primary' if k % 2 else 'hair', ao=.04)
        for x in (-1.75, 1.75):
            _block(p, x, -2.20, 0, 2.60, .44, .44, 'skin', taper=(1, .35))
            _block(p, x, -2.24, 0, .62, .50, .52, 'hair', ao=-.08)
            _block(p, x, -2.18, 1.56, 1.66, .48, .44, 'primary', ao=.06)
    elif kind == 'roof':
        # A 12 x 8 matte-slate hip roof between the parapets with dense lapped courses, sculpted dormer
        # louvres, ridge crests, finial weathervane and carved tie-beam trusses inside the hall.
        from props_environment_medieval_roofs import hip_tiles, ridge_roll, tiled
        rise, t = 2.70, .16
        e = [V(-5.40, t, -3.40), V(5.40, t, -3.40), V(5.40, t, 3.40), V(-5.40, t, 3.40)]
        r = [V(-2.0, rise + t, 0), V(2.0, rise + t, 0)]
        for outline in ([e[0], e[1], r[1], r[0]], [e[2], e[3], r[0], r[1]], [e[3], e[0], r[0]], [e[1], e[2], r[1]]):
            _slab(p, outline, t, 'hair', ao=-.04)
            # A lime-plastered ceiling lines the underside of each slope above the trusses.
            p.face([p.vert(v - V(0, t + .012, 0)) for v in outline], 'skin', ao=.10, toward=V(0, -1, 0))
        tiled(p, e[0], e[1], r[0], r[1], 8, width=.72, seed=41, region='hair', alt='primary')
        tiled(p, e[2], e[3], r[1], r[0], 8, width=.72, seed=42, region='hair', alt='primary')
        tiled(p, e[3], e[0], r[0], r[0], 7, width=.72, seed=43, region='hair', alt='primary')
        tiled(p, e[1], e[2], r[1], r[1], 7, width=.72, seed=44, region='hair', alt='primary')
        ridge_roll(p, (-2.02, rise + t + .03, 0), (2.02, rise + t + .03, 0), r=.10)
        for corner, top in zip(e, (r[0], r[1], r[1], r[0])):
            hip_tiles(p, corner, top, count=7, region='primary')
        for x in (-2.02, 2.02):
            p.lathe([(.07, rise + t + .04), (.10, rise + t + .18), (.02, rise + t + .56)], 6, 'metal',
                    center=(x, 0, 0), cap_start=True, cap_end=True, ao=.08)
        # Three carved tie-beam trusses with knee braces and purlins span the hall below (minY = 0).
        for x in (-3.0, 0, 3.0):
            _block(p, x, 0, 0, .26, .24, 6.80, 'secondary')
            _block(p, x, 0, .26, min(rise, rise * (1 - (abs(x) - 2.0) / 3.4)) - .30, .20, .20, 'secondary')
            for side in (-1, 1):
                _beam(p, (x, .30, side * 2.6), (x, 1.38, side * .10), .055, 'secondary')
                _beam(p, (x, .24, side * 2.15), (x, .96, side * 1.45), .048, 'primary')
        for side in (-1, 1):
            _block(p, 0, side * 1.65, 1.26, 1.40, 7.60, .14, 'secondary')
        # Two sculpted gabled roof louvres with mullions and matte tiled hoods.
        for x in (-1.15, 1.15):
            _block(p, x, -.95, 1.56, 2.52, .68, .56, 'secondary')
            _block(p, x, -1.24, 1.96, 2.42, .44, .04, 'eye', ao=.14)
            _block(p, x, -1.26, 1.96, 2.42, .04, .03, 'primary')
            _block(p, x, -1.26, 2.18, 2.22, .44, .03, 'primary')
            _section(p, [(x - .42, 2.50), (x + .42, 2.50), (x, 2.86)], -1.32, -.60, 'hair', ao=.04)
            p.prism((x, 2.88, -1.34), (x, 2.88, -.60), .045, .045, 4, 'primary', up=Y)
        p.prism((0, rise + t, 0), (0, rise + 1.42, 0), .045, .035, 5, 'metal', up=Z)
        _section(p, [(0, rise + .80), (.68, rise + .95), (.56, rise + 1.08), (.64, rise + 1.18), (0, rise + 1.32)],
                 -.02, .02, 'accent')


ENVIRONMENT_PROPS = (
    *_family(_shell, [(f'keep_shell_{k}', label, k) for k, label in (
        ('timber', 'Shuttered Timber House Bay'), ('stone', 'Quoined Stone House Bay'),
        ('party', 'Party Wall House Bay with Hearth'))]),
    *_family(_front, [(f'keep_front_{k}', label, k) for k, label in (
        ('door', 'Shuttered Door Frontage'), ('counter', 'Shop Counter Frontage'),
        ('arch', 'Round Arched Stone Frontage'), ('wide', 'Forge Gate Frontage'),
        ('back', 'Yard Back Wall and Log Store'))]),
    *_family(_upper, [(f'keep_upper_{k}', label, k) for k, label in (
        ('jetty', 'Jettied Upper Storey'), ('oriel', 'Oriel Upper Storey'))]),
    *_family(_upper_floor, [(f'keep_upper_floor_{k}', label, k) for k, label in (
        ('jetty', 'Jettied Upper Floor'), ('oriel', 'Upper Storey Floor'))]),
    *_family(_roof, [(f'keep_roof_{k}', label, k) for k, label in (
        ('jetty_gable', 'Jettied Gable Roof'), ('dormer', 'Dormer Eaves Roof'),
        ('hip', 'Twin Stack Hipped Roof'), ('stepped', 'Crow-Stepped Gable Roof'),
        ('step_ridge', 'Stepped Ridge Roof'))]),
    *_family(_trade, [(f'keep_{k}', label, k) for k, label in (
        ('smithy', 'Smithy Forge and Anvil'), ('tavern', 'Tavern Bar and Casks'),
        ('bakery', 'Bakery Oven and Bread Racks'), ('weaver', 'Weaver Loom and Wheel'),
        ('hall', 'Keep High Table and Banners'), ('hearth', 'Keep Great Fireplace'))]),
    *_family(_goods, [(f'keep_goods_{k}', label, k) for k, label in (
        ('iron', 'Grindstone and Iron Stock'), ('casks', 'Stacked Ale Casks'),
        ('bread', 'Bread Trestle and Flour Sacks'), ('cloth', 'Cloth Bolt Trestle'),
        ('cart', 'Sack Handcart'), ('wood', 'Firewood Stack and Block'),
        ('produce', 'Produce Crates and Basket'))]),
    *_family(_court, [(f'keep_court_{k}', label, k) for k, label in (
        ('gutter', 'Court Setts with Drain'), ('flags', 'Grass Jointed Flags'),
        ('worn', 'Worn Setts and Puddle'), ('kerb', 'Kerbed Verge'))]),
    *_family(_keep, [(f'keep_{k}', label, k) for k, label in (
        ('corner', 'Keep Corner and Bartizan'), ('portal', 'Keep Portal and Arms'),
        ('wall', 'Keep Wall and Garderobe'), ('roof', 'Keep Hall Roof'))]),
)
