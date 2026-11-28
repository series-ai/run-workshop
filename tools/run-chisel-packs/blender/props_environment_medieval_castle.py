"""Castle ward, chapel, climbable houses, landscape, siege camp and yard sets.

All dimensions are in metres. Y is up. Every module starts at local Y=0.

Castle pieces join the 2 m curtain walk of the river town. The walk deck
is at 2.40 above the wall base. The parapet stands on the +Z edge.
- A drum tower stands on a corner cell. Its walk doors look toward -X and
  -Z. Its yard door looks along the -X/-Z diagonal. Put the drum roof on
  the tower deck, 6.10 above the tower base.
- The curved curtain fills a 4 x 4 block. Its walk enters at x = +1 from
  -Z and leaves at z = +1 toward -X. The parapet is on the outer side.
- The breach replaces one curtain cell.
- The drawbridge spans 4 m along Z over a mill race tile. Place it at
  ground level (Y = 0). Its +Z end meets the outer face of a gatehouse
  whose centre is 4 m further along +Z. Its deck is at 0.22.

Chapel nave bays are 4 m long along Z. Their walls share the 3.60 m wall
plate of the Polygonal Choir. The front closes the -Z end of a nave bay
(place it 2 m toward -Z from the bay centre). The chapel roof sits on the
wall plate of each bay. The pews keep a 1.2 m aisle along Z.

The house stair and the lofts fit the 4 x 4 house bay of the keep
precinct. Place them at the shell base. The stair rises toward +Z against
the +X wall in 13 risers of 0.195 m. Its first tread starts at z = -0.95.
Leave the top tread toward -X at z = 1.51. A loft floor and its walls sit
on the 2.40 m wall plate. The loft walk is at 2.54 above the shell base.
The loft walls carry the same roofs as the other upper storeys.

Backdrops, bluffs and yard sets face -Z. The mill wheel turns in a mill
race tile at the local origin. The mill house stands toward -Z.
"""

from itertools import pairwise
from math import cos, pi, sin, tau

from mathutils import Matrix
import polykit as pk
from build_props import make_contract, sample_prop_clip
from polykit import V, X, Y, Z
from props_environment_medieval import _beam, _block, _family, _wedge
import props_environment_medieval_craft as craft
from props_environment_medieval_finish import _section
from props_environment_medieval_keep import _band, _courses, _glass, _leaf, _openings, _slab, _turned
from props_environment_medieval_precinct import _pointed

DECK = 2.40
WALL = 2.40


# ---- shared helpers ----------------------------------------------------------

def _radial(p, t, y=0):
    """Local +Z points along the plan direction (cos t, sin t). Local +X is the tangent."""
    return _turned(p, pi / 2 - t, 0, y, 0)


def _apothem(radius, n):
    return radius * cos(pi / n)


def _stone(p, x, z, size, turn, tilt, region='skin'):
    """A tumbled block. It rests above Y=0 for any tilt below 0.35 rad."""
    with p.placed(Matrix.Translation((x, size * .55, z)) @ Matrix.Rotation(turn, 4, 'Y') @
                  Matrix.Rotation(tilt, 4, 'X')):
        p.box((0, 0, 0), (size * 1.3, size * .7, size), region, ao=.04)


def _wheel(p, x, y, z, radius, width, region='primary', hub='metal', n=8):
    """A solid cart wheel whose axle runs along X."""
    p.prism((x - width / 2, y, z), (x + width / 2, y, z), radius, radius, n, region, up=Y)
    p.prism((x - width / 2 - .04, y, z), (x + width / 2 + .04, y, z), radius * .26, radius * .26, 6, hub, up=Y)


def _clump(p, x, y, z, radius, height, region='hair', n=5, ao=.04):
    craft.clump(p, x, y, z, radius, height, region, n=n, ao=ao)


def _bloom(p, x, y, z, radius, region):
    craft.flower_head(p, x, y + radius * .5, z, radius * 1.05, region)


def _rope(p, start, end, radius=.012, region='secondary'):
    p.prism(start, end, radius, radius, 3, region, up=Z if abs(end[1] - start[1]) > .5 * abs(end[2] - start[2]) else Y)


def _lancet(p, x, low, high, half, face, frame='hair'):
    """A pointed light on a wall face that looks toward -Z."""
    def outline(h, base, top):
        return [(x - h, base), (x + h, base), (x + h, top - h * 1.7), (x, top), (x - h, top - h * 1.7)]
    _section(p, outline(half + .08, low - .08, high + .12), face - .04, face + .02, frame)
    _section(p, outline(half, low, high), face - .07, face - .03, 'eye', ao=.12)


def _sconce(p, x, y, z, toward):
    """A wall candle on an iron bracket. `toward` is the room side (+1 or -1 along Z)."""
    _block(p, x, z + toward * .02, y - .12, y + .18, .09, .03, 'metal')
    _beam(p, (x, y, z + toward * .03), (x, y - .02, z + toward * .17), .014, 'metal')
    p.lathe([(.045, y - .04), (.05, 0 + y)], 6, 'metal', center=(x, 0, z + toward * .19), cap_start=True, cap_end=True)
    p.lathe([(.022, y), (.022, y + .12)], 5, 'skin', center=(x, 0, z + toward * .19), cap_end=True)
    p.lathe([(.02, y + .12)], 4, 'accent', center=(x, 0, z + toward * .19), tip_end=V(x, y + .21, z + toward * .19),
            ao=.24)


# ---- drum towers ------------------------------------------------------------------

DRUM_N = 10


def _drum(p):
    n = DRUM_N
    p.lathe([(2.10, 0), (1.90, 1.10), (1.90, 5.70), (2.08, 5.95), (2.08, 6.55), (1.80, 6.55), (1.80, 6.10)], n,
            'skin', cap_start=True, band_regions=['primary', 'skin', 'primary', 'skin', 'primary', 'skin'],
            band_ao=[-.08, 0, .06, .02, .10, -.06])
    p.lathe([(1.80, 6.10)], n, 'primary', cap_end=True, ao=.04)
    # String courses mark the curtain walk and upper chamber floor.
    for sy in (2.28, 4.35):
        p.lathe([(1.90, sy), (1.98, sy + .03), (1.98, sy + .14), (1.90, sy + .17)], n, 'primary', ao=.05)
    face = _apothem(1.90, n)
    # Carved stone machicolation corbels around the drum cornice + coped merlons with slits.
    for k in range(n):
        with _radial(p, k * tau / n):
            _block(p, 0, (_apothem(1.80, n) + _apothem(2.08, n)) / 2, 6.55, 6.92, .56,
                   _apothem(2.08, n) - _apothem(1.80, n), 'skin', ao=.04)
            _block(p, 0, (_apothem(1.80, n) + _apothem(2.08, n)) / 2, 6.92, 6.98, .62,
                   _apothem(2.08, n) - _apothem(1.80, n) + .05, 'primary', ao=.08)
            _block(p, 0, _apothem(2.08, n) + .01, 6.62, 6.86, .06, .03, 'eye', ao=.14)
            # Two stepped machicolation corbel brackets per drum facet.
            for sx in (-.28, .28):
                _block(p, sx, face + .05, 5.42, 5.60, .14, .14, 'primary', ao=-.04, cap_start=False)
                _block(p, sx, face + .10, 5.60, 5.80, .16, .20, 'skin', ao=.04, cap_start=False)
            _block(p, 0, face + .10, 5.72, 5.84, .26, .08, 'eye', ao=-.12)
    # Dressed crosslet arrow loops look out over the field. The low row covers the ditch.
    for k, low in ((0, 1.55), (1, 3.35), (2, 1.55), (3, 3.35), (4, 1.55), (8, 3.35), (9, 1.55)):
        with _radial(p, k * tau / n):
            _block(p, 0, face + .02, low - .07, low + .85, .32, .07, 'primary', ao=.03)
            _block(p, 0, face + .05, low, low + .78, .09, .05, 'eye', ao=.16)
            _block(p, 0, face + .05, low + .38, low + .46, .24, .05, 'eye', ao=.16)
            _block(p, 0, face + .04, low - .08, low, .36, .10, 'skin', ao=.06)
    # Walk doors toward -X and -Z, and a stone-arched iron-strapped yard door on the diagonal.
    for t in (pi, 1.5 * pi):
        with _radial(p, t):
            _block(p, 0, face + .01, DECK, DECK + 2.05, 1.12, .12, 'primary')
            _block(p, 0, face + .07, DECK, DECK + 1.92, .86, .06, 'secondary')
    with _radial(p, 1.25 * pi):
        _block(p, 0, 1.92, 0, 2.24, 1.24, .26, 'primary')
        _block(p, 0, 1.92, 2.24, 2.38, 1.38, .30, 'skin', ao=.06)
        _block(p, 0, 2.08, 0, 2.08, .92, .06, 'secondary')
        for hy in (.45, 1.20, 1.78):
            _block(p, 0, 2.12, hy, hy + .07, .92, .03, 'metal')


def _drum_roof(p):
    n = DRUM_N
    p.lathe([(1.74, 0), (1.74, .95), (2.22, 1.12), (1.52, 2.25), (.78, 3.45), (.18, 4.40)], n, 'eye', cap_start=True,
            tip_end=V(0, 4.86, 0), band_regions=['skin', 'primary', 'eye', 'eye', 'eye'],
            band_ao=[-.04, .06, -.03, .02, .06])

    def cone(y):
        return max(.16, 2.22 - (y - 1.12) * (2.04 / 3.28))
    # Stepped overlapping slate shingle courses around the conical spire.
    for row, y in enumerate((1.55, 2.15, 2.80, 3.45)):
        p.lathe([(cone(y) + .065, y), (cone(y + .14), y + .14)], n, 'metal' if row % 2 == 1 else 'eye',
                ao=.06 if row % 2 else -.03)
    # Three peaked stone & slate dormer lights around the drum cone.
    for t in (.15 * pi, .55 * pi, 1.35 * pi):
        with _radial(p, t):
            r = cone(1.70)
            _block(p, 0, r - .10, 1.24, 1.92, .52, .42, 'skin')
            _block(p, 0, r + .11, 1.36, 1.78, .28, .04, 'secondary', ao=-.10)
            _block(p, 0, r + .12, 1.30, 1.36, .36, .06, 'primary', ao=.06)
            _wedge(p, [(-.34, 1.90, r - .34), (.34, 1.90, r - .34), (.34, 2.22, r + .14), (-.34, 2.22, r + .14)], 'eye',
                   bottom=1.90)
    # Gilded orb finial, tall iron spire, and wind-swept twin-tailed heraldic pennant (polycraft).
    p.lathe([(.14, 4.78), (.17, 4.92), (.08, 5.04)], 6, 'accent', cap_start=True, cap_end=True, ao=.08)
    p.prism((0, 4.95, 0), (0, 6.05, 0), .035, .022, 5, 'metal', up=Z)
    pk.streaming_pennant(p, (0, 5.75, 0), length=2.45, height=.42, direction=(1.0, 0.0, -.22), region='eye', trim='skin')


def _drum_ruin(p):
    """A drum whose upper courses fell away. The break steps down in courses toward the field side."""
    n = DRUM_N
    # Full height stands on the curtain side (toward -X and -Z). The courses step down toward the field.
    tops = [3.10, 2.45, 1.90, 2.30, 3.20, 4.10, 5.05, 5.60, 5.30, 4.20]
    p.lathe([(2.10, 0), (1.90, 1.10)], n, 'primary', cap_start=True, ao=-.08)
    outer, inner = 1.90, 1.42
    chord = 2 * outer * sin(pi / n) + .02
    for k in range(n):
        t = (k + .5) * tau / n
        top = tops[k]
        with _radial(p, t):
            _block(p, 0, (outer + inner) / 2, 1.10, top, chord, outer - inner, 'skin', ao=.02 * (k % 3))
            # Broken courses: a short block and a loose stone on the top of each stretch.
            _block(p, -.20 + .30 * (k % 2), (outer + inner) / 2, top, top + .26, chord * .48, outer - inner - .04,
                    'primary', ao=.05)
    # The inner face of the plinth course, seen over the broken top.
    ring = [V(inner * cos(k * tau / n), 0, inner * sin(k * tau / n)) for k in range(n + 1)]
    rows = [[v + V(0, .14, 0) for v in ring], [v + V(0, 1.12, 0) for v in ring]]
    for r in range(1):
        for k in range(n):
            quad = [rows[0][k], rows[0][k + 1], rows[1][k + 1], rows[1][k]]
            c = sum(quad, V(0, 0, 0)) / 4
            p.face([p.vert(v) for v in quad], 'primary', ao=-.08, toward=V(-c.x, 0, -c.z))
    p.lathe([(1.42, .14)], n, 'primary', cap_end=True, ao=-.06)
    face = _apothem(1.90, n)
    for k, low in ((6, 2.6), (7, 1.55), (8, 3.4), (9, 1.55), (5, 2.2)):
        with _radial(p, (k + .5) * tau / n):
            _block(p, 0, face + .05, low, low + .78, .12, .06, 'eye', ao=.14)
    # Fallen ashlar lies below the low side of the break, inside and out.
    for k, (t, r, size) in enumerate(((.12, 2.55, .42), (.22, 2.80, .32), (.30, 2.45, .36), (.05, 2.95, .26),
                                      (.40, 2.70, .30), (.20, .55, .34), (.30, -.35, .28))):
        _stone(p, r * cos(t * pi), r * sin(t * pi), size, .7 * k, .22 * ((k % 3) - 1),
               'primary' if k % 2 else 'skin')
    p.lathe([(1.05, 0), (.70, .38), (.20, .62)], 6, 'primary', center=(2.05, 0, 1.25), scale_z=.7, cap_start=True,
            cap_end=True, ao=-.04)
    # Ivy creeps flat over the low field side, clear of the curtain walks.
    for k, (t, y, s) in enumerate(((.22, .9, .70), (.30, 1.5, .55), (.16, 1.6, .46), (.38, .8, .50),
                                   (.46, 1.3, .44))):
        with _radial(p, t * pi):
            p.plate(V(0, y, face + .02), Z, Y, s, s * 1.15, .025, 'hair', shrink=.86, ao=.05 * (k % 3) - .02)
    # Turf and a sapling grow on the low broken top.
    for k, (t, s) in enumerate(((.25, .30), (.10, .24))):
        with _radial(p, (k * 1 + 2.5) * tau / n):
            p.lathe([(s, tops[2 + k] + .02), (s * .8, tops[2 + k] + .14)], 5, 'hair', center=(0, 0, 1.66),
                    cap_start=True, tip_end=V(0, tops[2 + k] + .30, 1.66), ao=.04)


# ---- curtain variants ----------------------------------------------------------

def _curve(p):
    centre, radius = (-1.0, -1.0), 2.0
    angles = [pi / 2 * k / 6 for k in range(7)]

    def sweep(r0, r1, y0, y1, region, **options):
        rings = [[V(centre[0] + r * cos(a), y, centre[1] + r * sin(a)) for r, y in
                  ((r0, y0), (r1, y0), (r1, y1), (r0, y1))] for a in angles]
        p.loft(rings, region, cap_start=True, cap_end=True, **options)
    sweep(radius - .965, radius + .965, 0, 2.26, 'skin')
    sweep(radius - 1.0, radius + 1.0, 2.26, 2.40, 'primary')
    sweep(radius + .66, radius + 1.0, 2.40, 3.04, 'skin')
    sweep(radius + .86, radius + 1.08, 0, .70, 'skin', ao=-.08)
    # The straight ends meet the next curtain cells.
    _block(p, 1.0, -1.5, 0, 2.26, 1.93, 1.0, 'skin')
    _block(p, 1.0, -1.52, 2.26, 2.40, 2.0, 1.04, 'primary')
    _block(p, 1.83, -1.5, 2.40, 3.04, .34, 1.0, 'skin')
    _block(p, -1.5, 1.0, 0, 2.26, 1.0, 1.93, 'skin')
    _block(p, -1.52, 1.0, 2.26, 2.40, 1.04, 2.0, 'primary')
    _block(p, -1.5, 1.83, 2.40, 3.04, 1.0, .34, 'skin')
    for k in range(5):
        a = pi / 2 * (k + .5) / 5
        with _turned(p, pi / 2 - a, centre[0], 0, centre[1]):
            _block(p, 0, radius + .83, 3.04, 3.43, .40, .34, 'skin')
    _block(p, 1.83, -1.76, 3.04, 3.43, .34, .40, 'skin')
    _block(p, -1.76, 1.83, 3.04, 3.43, .40, .34, 'skin')
    # A buttress braces the outside of the turn.
    with _turned(p, pi / 4, centre[0], 0, centre[1]):
        _block(p, 0, radius + 1.20, 0, 2.10, .60, .44, 'skin', taper=(1, .45))


def _breach(p):
    # The intact ends keep their walk. The middle has fallen into a scree.
    for x0, x1 in ((-1.0, -.42), (.52, 1.0)):
        cx, w = (x0 + x1) / 2, x1 - x0
        _block(p, cx, 0, 0, 2.26, w, 1.93, 'skin')
        _block(p, cx, 0, 2.26, 2.40, w, 2.0, 'primary')
        _block(p, cx, .83, 2.40, 3.04, w, .34, 'skin')
    _block(p, -.76, .83, 3.04, 3.43, .40, .34, 'skin')
    _block(p, .76, .83, 3.04, 3.43, .40, .34, 'skin')
    for x0, x1, top in ((-.42, -.12, 1.72), (-.12, .20, .92), (.20, .52, 1.48)):
        _block(p, (x0 + x1) / 2, 0, 0, top, x1 - x0, 1.80, 'skin', ao=-.03)
        _block(p, (x0 + x1) / 2, 0, top, top + .07, x1 - x0, 1.70, 'primary', ao=.06)
    for side in (-1, 1):
        _wedge(p, [(-.70, .10, side * .30), (.80, .10, side * .30), (.55, .02, side * 1.45), (-.55, .02, side * 1.45)],
               'primary')
        _wedge(p, [(-.40, .85, side * .80), (.45, .70, side * .80), (.30, .25, side * 1.20), (-.30, .30, side * 1.25)],
               'skin', bottom=0)
    for k, (x, z, size) in enumerate(((-.55, -1.30, .30), (.40, -1.55, .26), (.05, -.95, .34), (-.30, 1.30, .28),
                                      (.60, 1.10, .24), (.95, -1.10, .22))):
        _stone(p, x, z, size, 1.1 * k, .2 * ((k % 3) - 1), 'skin' if k % 2 else 'primary')


def _rubble(p):
    p.lathe([(1.15, 0), (.95, .30), (.58, .60), (.18, .78)], 7, 'skin', scale_z=.75, cap_start=True, cap_end=True,
            band_ao=[-.04, .02, .08])
    for k, (x, z, size) in enumerate(((-.95, -.55, .36), (.85, -.60, .30), (.20, -.95, .34), (-.40, .70, .32),
                                      (1.10, .35, .28), (-1.25, .15, .24), (.45, .40, .26))):
        _stone(p, x, z + .0, size, .9 * k, .22 * ((k % 3) - 1), 'primary' if k % 3 == 0 else 'skin')
    # A split merlon and a charred beam lie on the heap.
    with p.placed(Matrix.Translation((.10, .78, .0)) @ Matrix.Rotation(.35, 4, 'Z')):
        p.box((0, 0, 0), (.42, .36, .34), 'skin', ao=.06)
    _beam(p, (-1.30, .10, .55), (.60, .62, -.20), .07, 'secondary')
    for x, z in ((.95, .85), (-.80, -.95)):
        _clump(p, x, 0, z, .22, .34)


def _drawbridge(p):
    # Abutment sills stand in the channel at each bank. Stringers carry the span.
    for z in (-.76, .76):
        _block(p, 0, z, 0, .14, 2.34, .30, 'skin', ao=-.06)
    for x in (-.80, .80):
        _block(p, x, 0, .06, .14, .16, 2.0, 'secondary')
    for i in range(8):
        _block(p, 0, -1.90 + (i + .5) * .475, .14, .22, 2.0, .465, 'primary', ao=.04 * (i % 3) - .02)
    for z in (-1.40, 1.40):
        _block(p, 0, z, .22, .228, 2.0, .06, 'metal')
    for side in (-1, 1):
        x = side * 1.07
        _block(p, x, 0, .14, .34, .14, 3.80, 'secondary')
        _block(p, x, -1.78, .22, .42, .18, .12, 'metal')
        # The chains lift the outer end. They run into the gate wall above the arch.
        _beam(p, (x, .38, -1.78), (side * 1.13, 3.62, 2.08), .032, 'metal')
        for f in (.22, .48, .74):
            y, z = .38 + f * (3.62 - .38), -1.78 + f * (2.08 + 1.78)
            p.lathe([(.06, y - .05), (.06, y + .05)], 4, 'metal', center=(x + side * .06 * f, 0, z))
    p.prism((-1.10, .24, 1.84), (1.10, .24, 1.84), .10, .10, 6, 'metal', up=Y)
    # The raised portcullis hangs inside the gate arch.
    spring, radius, z = 2.24, 1.32, 2.20
    for x in (-1.05, -.63, -.21, .21, .63, 1.05):
        crown = spring + (radius ** 2 - x ** 2) ** .5 - .05
        p.prism((x, 2.42, z), (x, crown, z), .035, .035, 4, 'metal', up=Z)
        p.prism((x, 2.30, z), (x, 2.42, z), .006, .035, 4, 'metal', up=Z)
    for y in (2.52, 2.95):
        half = (radius ** 2 - (y - spring) ** 2) ** .5 - .04
        _block(p, 0, z, y, y + .07, 2 * half, .07, 'metal')


# ---- chapel -----------------------------------------------------------------------

def _chapel_front(p):
    door = 1.50
    for side in (-1, 1):
        _block(p, side * 1.375, 0, 0, 3.60, 1.25, .30, 'skin')
    _block(p, 0, 0, 2.95, 3.60, door, .30, 'skin')
    _pointed(p, door, 1.75, 2.62, 2.95, .30)
    _band(p, -2.05, 2.05, [(-.88, .88)], -.04, 0, .40, .38, 'primary', ao=-.06)
    _section(p, [(-2.05, 3.60), (2.05, 3.60), (0, 6.40)], -.14, .14, 'skin')
    for side in (-1, 1):
        _beam(p, (side * 2.14, 3.58, 0), (side * .02, 6.48, 0), .11, 'primary')
        _block(p, side * 1.86, -.40, 0, 2.90, .34, .52, 'skin', taper=(1, .55))
        _block(p, side * 1.86, -.40, 0, .46, .40, .58, 'primary')
        _lancet(p, side * 1.22, 1.15, 2.75, .19, -.15)
        _leaf(p, side * .75, side, .74, 1.70, 1.35, region='secondary', z=.12)
    # A rose window lights the gable. Its tracery stands proud of the glass.
    with p.placed(Matrix.Translation((0, 4.45, -.14))):
        p.prism((0, 0, 0), (0, 0, -.06), .74, .74, 10, 'primary', up=Y)
        p.prism((0, 0, -.06), (0, 0, -.08), .62, .62, 10, 'eye', up=Y, ao=.12)
        for k in range(4):
            with p.placed(Matrix.Rotation(k * pi / 4, 4, 'Z')):
                p.box((0, 0, -.095), (1.22, .06, .035), 'primary')
        p.prism((0, 0, -.08), (0, 0, -.13), .15, .15, 6, 'accent', up=Y)
    # A bellcote stands on the apex.
    for x in (-.30, .30):
        _block(p, x, 0, 5.80, 6.95, .14, .26, 'skin')
    _section(p, [(-.48, 6.95), (.48, 6.95), (0, 7.38)], -.15, .15, 'primary')
    p.lathe([(.05, 6.32), (.17, 6.42), (.13, 6.72), (.03, 6.80)], 6, 'metal', cap_start=True, cap_end=True)


def _chapel_nave(p):
    holes = [(-1.30, -.74, 1.05, 2.70), (.74, 1.30, 1.05, 2.70)]
    for side in (-1, 1):
        with _turned(p, -side * pi / 2, side * 1.88, 0, 0):
            # Local -Z is outside. Local X runs along the nave.
            _openings(p, -2.0, 2.0, holes, 3.60, .24, 'skin')
            for a, b, low, high in holes:
                mid = (a + b) / 2
                _glass(p, a, b, low, high, -.02, .02)
                for edge in (a, b):
                    _section(p, [(edge, high - .40), (edge, high), (mid, high)], -.12, .12, 'skin')
                _block(p, mid, -.16, low - .08, low, b - a + .16, .10, 'primary')
            _block(p, 0, -.16, 0, .42, 4.0, .10, 'primary', ao=-.06)
            _block(p, 0, -.15, 3.42, 3.60, 4.0, .08, 'primary')
            _block(p, 0, -.30, 0, 2.90, .40, .36, 'skin', taper=(1, .5))
            for x in (-1.90, 1.90):
                _block(p, x, .17, 0, 3.60, .16, .10, 'primary')
            # A boarded dado and a moulded sill course line the nave.
            _block(p, 0, .14, 0, .96, 3.64, .04, 'secondary', ao=-.04, cap_start=False)
            _block(p, 0, .15, .96, 1.04, 3.64, .07, 'primary', ao=.06, cap_start=False)
            _sconce(p, 0, 1.90, .12, 1)


def _chapel_roof(p):
    half, rise, t, z0, z1 = 2.25, 2.60, .16, -2.02, 2.02

    def under(x):
        return rise * (1 - abs(x) / half)
    for side in (-1, 1):
        a0, b0 = V(side * half, t, z0), V(side * half, t, z1)
        a1, b1 = V(0, rise + t, z0), V(0, rise + t, z1)
        _slab(p, [a0, a1, b1, b0], t, 'eye', ao=-.02)
        _courses(p, a0, b0, a1, b1, 2)
        _wedge(p, [(side * 1.76, under(1.76), z0), (side * 2.0, under(2.0), z0), (side * 2.0, under(2.0), z1),
                   (side * 1.76, under(1.76), z1)], 'skin')
    p.prism((0, rise + t + .02, z0), (0, rise + t + .02, z1), .09, .09, 4, 'primary', up=Y)
    # Two open trusses show below the boards.
    for z in (-1.0, 1.0):
        _block(p, 0, z, 0, .20, 3.52, .18, 'secondary')
        _block(p, 0, z, .20, rise - .14, .14, .14, 'secondary')
        for side in (-1, 1):
            _beam(p, (side * .07, .95, z), (side * 1.25, under(1.25) - .10, z), .045)


def _chapel_pews(p):
    # The pews face +Z toward the choir. Their backs stand toward -Z.
    for side in (-1, 1):
        for z in (-1.30, -.25, .80):
            x = side * 1.18
            _block(p, x, z, .40, .46, .96, .38, 'primary')
            _block(p, x, z - .21, .40, .92, .96, .06, 'primary', ao=.04)
            for end in (-1, 1):
                _block(p, x + end * .50, z - .02, 0, .96, .05, .48, 'secondary')
            _block(p, x, z + .38, .10, .16, .96, .14, 'secondary')


# ---- climbable houses -------------------------------------------------------------

RISE = 2.54 / 13
TREAD = .22
FIRST = -.95
OPEN_X, OPEN_Z = .80, -.65


def _house_stair(p):
    x0, x1 = OPEN_X, 1.72
    cx, w = (x0 + x1) / 2, x1 - x0
    for i in range(12):
        z = FIRST + (i + .5) * TREAD
        _block(p, cx, z, max(0.0, i * RISE - .05), (i + 1) * RISE, w, TREAD, 'primary', ao=.03 * (i % 2))
        _block(p, cx, z - TREAD / 2 + .02, (i + 1) * RISE - .03, (i + 1) * RISE, w, .04, 'secondary', ao=.06)
    # A boarded spandrel closes the store under the stair. It has a low door.
    with _turned(p, pi / 2, OPEN_X - .02, 0, 0):
        _section(p, [(-FIRST, 0), (-(FIRST + 8 * TREAD), 0), (-(FIRST + 8 * TREAD), 8 * RISE - .08)], -.02, .02,
                 'secondary')
    _block(p, OPEN_X - .05, FIRST + 6.3 * TREAD, .04, .98, .03, .44, 'primary')
    _block(p, OPEN_X - .07, FIRST + 6.3 * TREAD + .14, .48, .54, .02, .06, 'metal')
    # Newels and a handrail guard the open side.
    rail_x = OPEN_X + .04
    bottom, top = FIRST + .10, FIRST + 9 * TREAD
    _block(p, rail_x, bottom, RISE, RISE + 1.0, .08, .08, 'secondary')
    _block(p, rail_x, top, 10 * RISE, 10 * RISE + .95, .08, .08, 'secondary')
    _beam(p, (rail_x, RISE + .92, bottom), (rail_x, 10 * RISE + .88, top), .03, 'primary')
    for k in (3, 6):
        z = FIRST + (k + .5) * TREAD
        _beam(p, (rail_x, (k + 1) * RISE, z), (rail_x, (k + 1) * RISE + .86, z), .018, 'secondary')


def _loft(p, kind):
    # Boards lie over joists. The stair well opens along +X behind z = -0.65.
    for k, (a, b) in enumerate(((-2.0, -1.06), (-1.06, -.13), (-.13, OPEN_X - .12))):
        _block(p, (a + b) / 2, .035, .08, .14, b - a, 3.93, 'primary', ao=.04 * (k % 2) - .02)
    _block(p, (OPEN_X + 2.0) / 2 - .06, (-1.93 + OPEN_Z) / 2, .08, .14, 2.12 - OPEN_X, OPEN_Z + 1.93, 'primary')
    for z in (-1.50, -.55, .40, 1.35):
        end = 2.0 if z < OPEN_Z else OPEN_X - .12
        _block(p, (end - 2.0) / 2, z, 0, .08, end + 2.0, .12, 'secondary')
    _block(p, OPEN_X - .06, (OPEN_Z + 2.0) / 2, 0, .14, .12, 2.0 - OPEN_Z, 'secondary')
    _block(p, (OPEN_X + 2.0) / 2, OPEN_Z - .06, 0, .14, 2.0 - OPEN_X, .12, 'secondary')
    # A rail guards the well. The gap at the top end lets a walker step off the stair.
    rail_x = OPEN_X - .06
    for z in (OPEN_Z, .20, .98):
        _block(p, rail_x, z, .14, 1.06, .07, .07, 'secondary')
    _block(p, rail_x, (OPEN_Z + .98) / 2, .98, 1.06, .06, .98 - OPEN_Z, 'primary')
    _block(p, rail_x, (OPEN_Z + .98) / 2, .55, .60, .04, .98 - OPEN_Z, 'primary')
    for x in (1.32, 1.84):
        _block(p, x, OPEN_Z - .06, .14, 1.06, .07, .07, 'secondary')
    _block(p, (rail_x + 1.84) / 2, OPEN_Z - .06, .98, 1.06, 1.84 - rail_x, .06, 'primary')
    _block(p, (rail_x + 1.84) / 2, OPEN_Z - .06, .55, .60, 1.84 - rail_x, .04, 'primary')
    f = .14
    if kind == 'bed':
        # A bed stands against the back wall. A chest stands at its foot.
        x = -1.15
        _block(p, x, .93, f, f + .26, 1.0, 1.82, 'secondary')
        _block(p, x, .97, f + .26, f + .40, .92, 1.70, 'skin', bevel=.03)
        _block(p, x, .62, f + .40, f + .46, .98, 1.06, 'accent', ao=.04)
        _block(p, x, .12, f + .14, f + .42, 1.0, .06, 'accent', ao=-.04)
        _block(p, x, 1.58, f + .40, f + .52, .64, .30, 'skin', bevel=.04)
        _block(p, x, 1.82, f, f + 1.0, 1.06, .08, 'secondary')
        _block(p, x, -.30, f, f + .44, .84, .44, 'primary')
        _block(p, x, -.30, f + .44, f + .50, .88, .48, 'secondary')
        _block(p, x, -.53, f + .30, f + .38, .14, .02, 'metal')
        # A rug, a stool and a table under the front window.
        _block(p, -.05, -.60, f, f + .015, 1.30, 1.70, 'eye')
        _block(p, -.05, -.60, f + .015, f + .022, 1.05, 1.45, 'accent')
        _block(p, -1.25, -1.50, f + .70, f + .76, .80, .50, 'primary')
        for dx in (-.34, .34):
            _block(p, -1.25 + dx, -1.50, f, f + .70, .06, .40, 'secondary')
        p.lathe([(.16, f), (.14, f + .44)], 6, 'primary', center=(-.62, 0, -1.30), cap_start=True, cap_end=True)
        p.lathe([(.05, f + .76), (.06, f + .80)], 6, 'metal', center=(-1.40, 0, -1.50), cap_start=True, cap_end=True)
        p.lathe([(.022, f + .80), (.022, f + .92)], 5, 'skin', center=(-1.40, 0, -1.50), cap_end=True)
        p.lathe([(.02, f + .92)], 4, 'accent', center=(-1.40, 0, -1.50), tip_end=V(-1.40, f + 1.01, -1.50), ao=.24)
        p.lathe([(.07, f + .76), (.06, f + .90)], 6, 'skin', center=(-1.05, 0, -1.42), cap_start=True, cap_end=True)
    else:
        # A writing desk under the front window and a book press on the side wall.
        _block(p, -1.05, -1.52, f + .72, f + .78, 1.10, .58, 'primary')
        for dx in (-.48, .48):
            _block(p, -1.05 + dx, -1.52, f, f + .72, .06, .50, 'secondary')
        _slab(p, [(-1.30, f + .80, -1.60), (-.90, f + .80, -1.60), (-.90, f + .84, -1.40), (-1.30, f + .84, -1.40)],
              .02, 'skin')
        p.lathe([(.05, f + .78), (.06, f + .82)], 6, 'metal', center=(-1.48, 0, -1.62), cap_start=True, cap_end=True)
        p.lathe([(.022, f + .82), (.022, f + .94)], 5, 'skin', center=(-1.48, 0, -1.62), cap_end=True)
        p.lathe([(.02, f + .94)], 4, 'accent', center=(-1.48, 0, -1.62), tip_end=V(-1.48, f + 1.03, -1.62), ao=.24)
        p.lathe([(.18, f), (.15, f + .46)], 6, 'secondary', center=(-1.0, 0, -.98), cap_start=True, cap_end=True)
        _block(p, -1.66, .55, f, f + 1.90, .38, 1.30, 'primary')
        for k, y in enumerate((.10, .55, 1.0, 1.45)):
            _block(p, -1.50, .55, f + y, f + y + .38, .06, 1.16, ('accent', 'eye', 'metal', 'secondary')[k],
                   ao=.05 * (k % 2))
        _block(p, -.05, -.45, f, f + .015, 1.40, 1.50, 'eye')
        _block(p, -.05, -.45, f + .015, f + .022, 1.14, 1.24, 'accent')
        for k, (x, z) in enumerate(((-1.20, 1.55), (-.70, 1.62))):
            p.lathe([(.20, f), (.25, f + .30), (.14, f + .58)], 5, 'skin', center=(x, 0, z), cap_start=True,
                    cap_end=True)
        _block(p, -.95, .70, f, f + .52, .70, .52, 'primary')
        _block(p, -.95, .70, f + .52, f + .58, .74, .56, 'secondary')


def _loft_walls(p):
    walls = (((0, -1.93), 4.0, 0, [(-1.30, -.70, .80, 1.60), (.20, .80, .80, 1.60)]),
             ((0, 1.93), 4.0, pi, [(-.80, -.20, .85, 1.60)]),
             ((-1.93, -.035), 3.79, pi / 2, [(-.30, .30, .90, 1.60)]),
             ((1.93, -.035), 3.79, -pi / 2, [(-.30, .30, .90, 1.60)]))
    for (cx, cz), length, angle, holes in walls:
        with _turned(p, angle, cx, 0, cz):
            # Local -Z is the outer face.
            _openings(p, -length / 2, length / 2, holes, WALL, .14, 'skin')
            for a, b, low, high in holes:
                _glass(p, a, b, low, high, -.02, .02)
                _block(p, (a + b) / 2, -.09, low - .06, low, b - a + .16, .08, 'primary')
                _block(p, (a + b) / 2, -.09, high, high + .08, b - a + .16, .06, 'secondary')
            _block(p, 0, -.095, 2.28, WALL, length, .05, 'secondary')
            if angle in (0, pi):
                # A plank skirting runs below the sills inside.
                _block(p, 0, .09, 0, .72, length - .30, .04, 'secondary', ao=-.04, cap_start=False)
                for x in (-length / 2 + .07, length / 2 - .07):
                    _block(p, x, -.095, .14, WALL, .14, .05, 'secondary')
            else:
                _beam(p, (-1.60, .30, -.095), (-.60, 2.20, -.095), .035)
                _beam(p, (1.60, .30, -.095), (.60, 2.20, -.095), .035)


# ---- interior dressing --------------------------------------------------------------

def _rug(p):
    _block(p, 0, 0, 0, .014, 2.20, 1.40, 'eye')
    _block(p, 0, 0, .014, .020, 1.90, 1.10, 'accent')
    _slab(p, [(0, .022, -.42), (.72, .022, 0), (0, .022, .42), (-.72, .022, 0)], .004, 'skin', ao=.06)
    _slab(p, [(0, .026, -.20), (.34, .026, 0), (0, .026, .20), (-.34, .026, 0)], .004, 'eye', ao=.04)
    for x in (-.80, .80):
        for z in (-.42, .42):
            _block(p, x, z, .014, .022, .14, .14, 'skin')
    for x in (-1.13, 1.13):
        _block(p, x, 0, 0, .010, .08, 1.30, 'skin', ao=.08)


def _dresser(p):
    # The back stands against a wall at z = 0. The front looks toward -Z.
    _block(p, 0, -.24, 0, .82, 1.30, .46, 'primary')
    _block(p, 0, -.24, .82, .88, 1.38, .52, 'secondary')
    for x in (-.32, .32):
        _block(p, x, -.48, .10, .74, .58, .03, 'secondary')
        _block(p, x - .20 * (1 if x > 0 else -1), -.51, .40, .46, .05, .03, 'metal')
    for x in (-.62, .62):
        _block(p, x, -.12, .88, 1.95, .06, .22, 'primary')
    for y in (1.28, 1.66):
        _block(p, 0, -.12, y, y + .04, 1.30, .22, 'primary')
    _block(p, 0, -.12, 1.95, 2.02, 1.42, .28, 'secondary')
    for k, x in enumerate((-.40, -.05, .30)):
        p.prism((x, 1.46, -.04), (x, 1.46, -.08), .14, .14, 8, 'metal' if k % 2 else 'skin', up=Y)
    for x, region in ((-.38, 'accent'), (.05, 'skin'), (.38, 'eye')):
        p.lathe([(.07, 1.70), (.10, 1.80), (.05, 1.92)], 6, region, center=(x, 0, -.12), cap_start=True,
                cap_end=True)
    for k, x in enumerate((-.52, -.44, -.36, -.28)):
        _block(p, x, -.20, .88, 1.10 + .03 * (k % 2), .07, .20, ('accent', 'eye', 'metal', 'primary')[k])
    p.lathe([(.16, .88), (.20, .96)], 7, 'skin', center=(.30, 0, -.26), cap_start=True, cap_end=True)
    _sconce(p, .72, 1.45, -.02, -1)


def _weapon_rack(p):
    # A freestanding rack. The weapons lean back toward +Z.
    _block(p, 0, 0, 0, .12, 1.60, .32, 'secondary')
    for x in (-.74, .74):
        _block(p, x, 0, .12, 1.58, .10, .10, 'primary')
    _block(p, 0, .02, 1.40, 1.50, 1.60, .08, 'primary')
    _block(p, 0, -.06, .48, .56, 1.60, .10, 'primary')
    for k, x in enumerate((-.50, -.22, .06)):
        tip = V(x + .02, 2.05 + .08 * (k % 2), .16)
        p.prism((x, .12, -.02), tip, .022, .022, 4, 'primary', up=Z)
        p.prism(tip, tip + V(0, .24, .02), .045, .004, 4, 'metal', up=Z)
    for x in (.34, .56):
        _block(p, x, .04, .14, 1.18, .07, .016, 'metal')
        _block(p, x, .04, 1.18, 1.22, .24, .04, 'secondary')
        _block(p, x, .04, 1.22, 1.42, .04, .04, 'primary')
    with p.placed(Matrix.Translation((-.32, .44, -.26)) @ Matrix.Rotation(-.22, 4, 'X')):
        p.prism((0, 0, 0), (0, 0, -.05), .36, .36, 8, 'accent', up=Y)
        p.prism((0, 0, -.05), (0, 0, -.10), .10, .10, 6, 'metal', up=Y)
    p.lathe([(.12, 1.58), (.13, 1.70), (.06, 1.80)], 6, 'metal', center=(.74, 0, 0), cap_start=True, cap_end=True)


# ---- landscape --------------------------------------------------------------------

def _rock_rings(outline, profile, wobble=.05):
    rings = []
    for j, (scale, y) in enumerate(profile):
        dx, dz = .10 * sin(j * 1.7), .10 * cos(j * 2.3)
        rings.append([V(x * scale * (1 + wobble * sin(3 * k + j)) + dx, y,
                        z * scale * (1 + wobble * cos(2 * k + j)) + dz) for k, (x, z) in enumerate(outline)])
    return rings


def _ellipse(rx, rz, n=10, phase=.3):
    return [(rx * cos(phase + k * tau / n), rz * sin(phase + k * tau / n)) for k in range(n)]


def _bluff(p, kind):
    if kind == 'high':
        outline = _ellipse(2.25, 1.55)
        profile = [(1.0, 0), (.97, 1.30), (.90, 1.38), (.88, 2.70), (.80, 2.78), (.74, 4.10), (.62, 4.90), (.50, 5.10)]
        regions = ['skin', 'hair', 'skin', 'hair', 'skin', 'skin', 'hair']
    else:
        outline = _ellipse(2.30, 1.45, phase=.1)
        profile = [(1.0, 0), (.95, 1.10), (.86, 1.18), (.80, 2.20), (.68, 2.52), (.56, 2.66)]
        regions = ['skin', 'hair', 'skin', 'skin', 'hair']
    p.loft(_rock_rings(outline, profile), 'skin', cap_start=True, cap_end=True, band_regions=regions,
           band_ao=[-.08 + .04 * (k % 3) for k in range(len(regions))])
    top = profile[-1][1]
    for k, (x, z, size) in enumerate(((-1.6, -1.55, .55), (1.3, -1.60, .45), (2.1, -.9, .38), (-.4, -1.75, .32))):
        p.lathe([(size, 0), (size * .8, size * .7), (size * .3, size * 1.1)], 5, 'skin', center=(x, 0, z),
                cap_start=True, cap_end=True, ao=.04 * (k % 2))
    _clump(p, -.70, top - .12, .10, .55, .80, 'hair')
    _clump(p, .55, top - .14, -.25, .40, .55, 'primary')
    _clump(p, 1.65, 1.25, -.40, .32, .48, 'hair')


def _hill(p):
    outline = _ellipse(4.0, 2.9, n=10)
    profile = [(1.0, 0), (.88, .90), (.66, 2.0), (.38, 2.85), (.12, 3.25)]
    p.loft(_rock_rings(outline, profile, .04), 'hair', cap_start=True, cap_end=True,
           band_regions=['primary', 'hair', 'hair', 'hair'], band_ao=[-.06, -.02, .02, .06])
    for k, (x, z, size, turn) in enumerate(((-1.4, -2.05, .70, .3), (-.6, -2.25, .48, 1.2), (1.9, -1.55, .55, .8))):
        with p.placed(Matrix.Translation((x, size * .45, z)) @ Matrix.Rotation(turn, 4, 'Y')):
            p.box((0, 0, 0), (size * 1.6, size * .9, size * 1.1), 'skin', taper=.6, ao=.04 * k)
    for x, z, h, y in ((-2.5, .3, 2.3, .75), (2.3, .9, 2.0, .80), (.4, .6, 1.7, 2.45)):
        p.prism((x, y - .2, z), (x, y + h * .30, z), .10, .07, 5, 'secondary', up=Z)
        p.lathe([(.85 * h / 2.3, y + h * .25)], 6, 'primary', center=(x, 0, z), cap_start=True,
                tip_end=V(x, y + h * .75, z))
        p.lathe([(.62 * h / 2.3, y + h * .55)], 6, 'primary', center=(x, 0, z), cap_start=True,
                tip_end=V(x, y + h, z), ao=.06)


def _treeline(p):
    trees = ((-3.4, .25, 'pine', 6.2), (-1.9, -.35, 'oak', 4.8), (-.3, .35, 'pine', 7.0), (1.4, -.25, 'oak', 5.3),
             (3.1, .30, 'pine', 5.6), (2.3, .90, 'pine', 4.6))
    for k, (x, z, kind, h) in enumerate(trees):
        p.prism((x, 0, z), (x, h * .36, z), .17, .11, 5, 'secondary', up=Z)
        if kind == 'pine':
            for f, r, region in ((.20, 1.25, 'hair'), (.45, .95, 'primary'), (.68, .62, 'hair')):
                p.lathe([(r * h / 6.2, h * f)], 7, region, center=(x, 0, z), cap_start=True,
                        tip_end=V(x, h * (f + .40), z), ao=.03 * (k % 3))
        else:
            p.lathe([(.55, h * .36), (1.35, h * .55), (1.20, h * .82), (.45, h)], 7, 'hair', center=(x, 0, z),
                    cap_start=True, cap_end=True, band_ao=[-.04, .02, .08])
            p.lathe([(.40, h * .52), (.85, h * .66), (.30, h * .82)], 6, 'primary', center=(x + .75, 0, z - .30),
                    cap_start=True, cap_end=True)


def _town(p):
    houses = ((-3.25, .30, 1.55, 2.30, 1.30, 'eye'), (-1.70, -.15, 1.50, 3.10, 1.40, 'accent'),
              (.55, .35, 2.00, 2.50, 1.20, 'eye'), (2.35, -.10, 1.55, 3.30, 1.45, 'accent'),
              (3.70, .30, 1.10, 2.10, 1.00, 'eye'))
    for k, (x, z, w, h, roof, region) in enumerate(houses):
        _block(p, x, z, 0, h, w, 2.0, 'skin', ao=-.04 * (k % 2))
        _section(p, [(x - w / 2 - .12, h), (x + w / 2 + .12, h), (x, h + roof)], z - 1.06, z + 1.06, region)
        _block(p, x, z - 1.01, h * .52, h * .52 + .42, .32, .03, 'secondary', ao=.10)
        _block(p, x + w * .28, z + .40, h + roof * .4, h + roof + .30, .26, .26, 'primary')
    # A church tower and its spire rise behind the roofs.
    _block(p, -.55, .95, 0, 6.10, 1.40, 1.40, 'skin', ao=.04)
    _block(p, -.55, .95, 6.10, 6.30, 1.56, 1.56, 'primary')
    p.lathe([(1.0, 6.30)], 4, 'eye', center=(-.55, 0, .95), phase=pi / 4, cap_start=True,
            tip_end=V(-.55, 9.20, .95))
    _block(p, -.55, .24, 4.60, 5.30, .30, .03, 'secondary', ao=.12)


def _ivy(p):
    # Stems climb the wall face at z = 0. Leaf sprays stand off the wall toward -Z.
    craft.ivy_low(p)


def _flowerbed(p):
    for z in (-.42, .42):
        _block(p, 0, z, 0, .30, 2.0, .08, 'secondary')
    for x in (-.96, .96):
        _block(p, x, 0, 0, .30, .08, .76, 'secondary')
    _block(p, 0, 0, 0, .26, 1.84, .76, 'primary', ao=-.08)
    for k, x in enumerate((-.70, -.42, -.12, .18, .46, .74)):
        z = .14 * (1 if k % 2 else -1)
        _clump(p, x, .24, z, .17, .40, 'hair', ao=.03 * (k % 3))
        for j in range(2):
            region = ('accent', 'skin', 'eye')[(k + j) % 3]
            _bloom(p, x + (.08 if j else -.07), .50 + .06 * j, z + (.06 if j else -.05), .06, region)


def _planter(p):
    p.lathe([(.30, 0), (.37, .44)], 8, 'primary', cap_start=True, band_ao=[-.02])
    p.lathe([(.36, .40)], 8, 'secondary', cap_end=True)
    p.lathe([(.32, .08), (.336, .14)], 8, 'metal')
    p.lathe([(.36, .32), (.37, .38)], 8, 'metal')
    _clump(p, 0, .38, 0, .30, .52, 'hair')
    for k, (x, z) in enumerate(((-.16, -.12), (.14, -.16), (.0, .18), (.20, .10))):
        _bloom(p, x, .70 + .05 * (k % 2), z, .07, ('accent', 'skin', 'eye', 'accent')[k])


def _market_cross(p):
    p.lathe([(1.40, 0), (1.40, .24), (1.06, .24), (1.06, .48), (.72, .48), (.72, .72), (.36, .72), (.36, .98)], 8,
            'skin', cap_start=True, band_regions=['skin', 'primary', 'skin', 'primary', 'skin', 'primary', 'skin'],
            band_ao=[-.06, .04, -.03, .06, 0, .08, .02])
    p.lathe([(.36, .98)], 8, 'primary', cap_end=True)
    p.lathe([(.20, .98), (.15, 3.40), (.25, 3.52), (.25, 3.64), (.14, 3.76)], 8, 'skin', cap_end=True,
            band_regions=['skin', 'primary', 'primary', 'primary'])
    _block(p, 0, 0, 3.76, 4.70, .16, .16, 'skin')
    _block(p, 0, 0, 4.24, 4.40, .84, .16, 'skin')
    _block(p, 0, -.09, 4.18, 4.46, .22, .03, 'accent')
    for x, z in ((-.70, -.95), (.80, -.75)):
        _clump(p, x, .48 if x < 0 else .24, z * .9, .16, .26, 'hair')


def _statue(p):
    _block(p, 0, 0, 0, .24, 1.36, 1.36, 'primary', ao=-.06)
    _block(p, 0, 0, .24, 1.34, 1.04, 1.04, 'skin')
    _block(p, 0, 0, 1.34, 1.50, 1.22, 1.22, 'primary', ao=.06)
    _block(p, 0, -.52, .66, .98, .58, .03, 'accent')
    # A knight stands on the plinth. He rests on his sword and holds his shield.
    b = 1.50
    _block(p, 0, 0, b, b + .08, .70, .56, 'metal', ao=-.04)
    for x in (-.11, .11):
        p.prism((x, b + .08, 0), (x * .9, b + .80, 0), .085, .10, 5, 'metal', up=Z)
    p.lathe([(.34, b + .52), (.26, b + 1.14), (.21, b + 1.42)], 6, 'metal', scale_z=.7, cap_start=True, cap_end=True,
            ao=.04)
    _block(p, 0, 0, b + 1.38, b + 1.54, .68, .30, 'metal', bevel=.04)
    p.lathe([(.10, b + 1.54), (.15, b + 1.66), (.13, b + 1.84), (.05, b + 1.92)], 6, 'metal', cap_start=True,
            cap_end=True, ao=.06)
    _block(p, 0, -.14, b + 1.70, b + 1.74, .22, .02, 'eye')
    p.prism((.33, b + 1.46, 0), (.30, b + .98, -.20), .07, .06, 5, 'metal', up=Z)
    p.prism((-.33, b + 1.46, 0), (-.36, b + 1.02, -.12), .07, .06, 5, 'metal', up=Z)
    # The sword stands point down in front of the knight.
    _block(p, .26, -.32, b + .10, b + .96, .06, .02, 'metal', ao=.10)
    _block(p, .26, -.32, b + .96, b + 1.00, .30, .05, 'metal')
    _block(p, .26, -.32, b + 1.00, b + 1.14, .04, .04, 'metal')
    _section(p, [(-.62, b + 1.30), (-.16, b + 1.30), (-.18, b + .82), (-.39, b + .50), (-.60, b + .82)], -.30, -.24,
             'accent')
    _section(p, [(-.44, b + 1.20), (-.34, b + 1.20), (-.34, b + .74), (-.44, b + .74)], -.32, -.30, 'skin')


# ---- encampment -----------------------------------------------------------------

def _tent(p):
    # The ridge runs along Z. The door looks toward -Z.
    w, l, h = 1.30, 1.55, 2.05
    for side in (-1, 1):
        _slab(p, [(side * w, .40, -l), (side * w * .68, .40 + (h - .40) * .32, -l),
                  (side * w * .68, .40 + (h - .40) * .32, l), (side * w, .40, l)], .04, 'accent')
        _slab(p, [(side * w * .68, .40 + (h - .40) * .32, -l), (0, h, -l), (0, h, l),
                  (side * w * .68, .40 + (h - .40) * .32, l)], .04, 'skin')
        _block(p, side * (w + .02), 0, 0, .42, .04, 2 * l, 'skin', ao=-.10)
        _section(p, [(side * w, 0), (side * .46, 0), (0, 1.52), (0, h - .02)], -l - .02, -l + .02, 'skin')
        p.prism((side * .44, .02, -l - .06), (side * .04, 1.52, -l - .06), .07, .05, 5, 'skin', up=Z)
        _rope(p, (side * .02, h + .10, -l - .05), (side * .40, .03, -l - .95))
        _rope(p, (side * .02, h + .10, l + .05), (side * .40, .03, l + .95))
        _block(p, side * .40, -l - .95, 0, .14, .05, .05, 'primary')
        _block(p, side * .40, l + .95, 0, .14, .05, .05, 'primary')
    _section(p, [(-w, 0), (w, 0), (w, .42), (0, h - .02), (-w, .42)], l - .02, l + .02, 'skin')
    for z in (-l - .05, l + .05):
        p.prism((0, 0, z), (0, h + .16, z), .04, .035, 5, 'primary', up=Z)
    p.prism((0, h + .02, -l - .05), (0, h + .02, l + .05), .035, .035, 4, 'primary', up=Y)
    _section(p, [(0, h + .14), (.46, h + .04), (0, h - .06)], -l - .07, -l - .05, 'eye')
    _block(p, -.40, -.30, 0, .10, .55, 1.70, 'primary', ao=-.08)
    p.prism((-.40, .10, -1.10), (-.40, .10, -.90), .10, .10, 6, 'secondary', up=Y)


def _pavilion(p):
    n, r = 10, 1.95
    # The wall panels alternate two cloths. The panel toward -Z is the door.
    for k in range(1, n):
        t = 1.5 * pi + k * tau / n
        with _radial(p, t):
            _block(p, 0, _apothem(r, n), 0, 1.75, 2 * r * sin(pi / n) + .02, .05, 'skin' if k % 2 else 'accent',
                   ao=.03 * (k % 3))
    for side in (-1, 1):
        t = 1.5 * pi + side * tau / n * .55
        p.prism((r * cos(t), .02, r * sin(t) - .05), (r * cos(t) * .96, 1.70, r * sin(t) - .02), .08, .06, 5,
                'accent', up=Z)
    p.lathe([(2.18, 1.68), (2.20, 1.80), (.12, 3.30)], n, 'accent', phase=pi / n + 1.5 * pi, two_sided=True,
            thickness=.03, inner_region='skin', band_regions=['skin', 'accent'])
    for k in range(n):
        t = 1.5 * pi + k * tau / n
        with _radial(p, t):
            _block(p, 0, 2.10, 1.42, 1.70, .70, .03, 'accent' if k % 2 else 'eye', ao=.06)
    p.prism((0, 0, 0), (0, 3.55, 0), .06, .05, 6, 'primary', up=Z)
    p.lathe([(.10, 3.30), (.06, 3.62)], 6, 'metal', cap_start=True, tip_end=V(0, 3.75, 0))
    _section(p, [(0, 3.52), (.72, 3.36), (0, 3.22)], -.012, .012, 'eye')
    _block(p, -.70, .50, 0, .52, .80, .50, 'primary')
    _block(p, -.70, .50, .52, .58, .84, .54, 'secondary')
    _rope(p, (1.0, 1.70, -1.60), (2.3, .03, -2.50))
    _rope(p, (-1.0, 1.70, -1.60), (-2.3, .03, -2.50))


# ---- siege engines ----------------------------------------------------------------

def _spoked_wheel(p, x, y, z, radius, width, spokes=8, n=10, bands=True):
    """A heavy iron-rimmed spoked siege wheel with timber felloes, iron tire, hub flange and bolts, axle along X."""
    def hoop(r, xx):
        return [V(xx, y + r * cos(k * tau / n), z + r * sin(k * tau / n)) for k in range(n)]
    r_tire = radius
    r_wood = radius * .93
    r_in = radius * .72
    # Wooden felloe ring + outer iron tire hoop.
    rim = [hoop(r_in, x - width / 2), hoop(r_wood, x - width / 2),
           hoop(r_tire, x - width * .46), hoop(r_tire, x + width * .46),
           hoop(r_wood, x + width / 2), hoop(r_in, x + width / 2)]
    p.loft(rim + [rim[0]], 'primary',
           band_regions=['primary', 'metal', 'metal', 'metal', 'primary', 'secondary'],
           band_ao=[0, .04, .06, .04, 0, -.06])
    # Heavy tapered spokes radiating from hub to felloe.
    pairs = max(2, spokes // 2)
    for k in range(pairs):
        a = k * pi / pairs + pi / spokes
        d = V(0, cos(a), sin(a)) * (r_in + .015)
        p.prism(V(x, y, z) - d, V(x, y, z) + d, .026, .026, 4, 'secondary', up=X, cap_start=False, cap_end=False)
        if bands:
            # Iron felloe-joint strap plate at each spoke end.
            for sign in (-1, 1):
                q = V(x, y, z) + d * sign * .96
                p.box(q, (width + .014, .045, .045), 'metal')
    # Stepped wooden hub nave, iron hub rings and axle linchpin.
    p.prism((x - width * .55, y, z), (x + width * .55, y, z), radius * .28, radius * .28, 6, 'secondary', up=Y)
    p.prism((x - width * .68, y, z), (x + width * .68, y, z), radius * .19, radius * .19, 6, 'metal', up=Y)


def _trebuchet(p):
    # Heavy braced timber A-frame with iron gusset straps, planked counterweight hopper and spoked windlass.
    for x in (-.72, .72):
        _block(p, x, .55, 0, .24, .24, 6.40, 'secondary', cap_start=False)
        _block(p, x, 0, .24, 3.62, .20, .20, 'primary', cap_start=False)
        for z in (-1.55, 1.55):
            _beam(p, (x, .24, z), (x, 3.45, 0), .085, 'primary')
            _block(p, x, z, .22, .40, .28, .28, 'metal', cap_start=False)
        for z in (-2.25, 2.25):
            _beam(p, (x, .24, z), (x, 1.65, z * .45), .06, 'secondary')
            _block(p, x, z, .22, .36, .28, .26, 'metal', cap_start=False)
        # Mid-height tie ledger and iron reinforcement straps on the upright.
        p.prism((x, 1.45, -1.05), (x, 1.45, 1.05), .055, .055, 4, 'secondary', up=Y)
        for sy in (1.20, 2.35, 3.25):
            _block(p, x, 0, sy, sy + .09, .24, .24, 'metal', cap_start=False, cap_end=False)
        _block(p, x, 0, 3.45, 3.68, .26, .38, 'metal')
    for z in (-2.30, -.95, 0, 1.15, 2.30, 3.50):
        _block(p, 0, z, .18, .36, 1.68, .20, 'primary', cap_start=False)
    # Planked central deck and launch channel rails.
    for k in range(5):
        _block(p, 0, .20 + k * .26, .24, .28, 1.24, .22, 'primary', cap_start=False, ao=.03 * (k % 2))
    for x in (-.30, .30):
        _block(p, x, 2.80, .24, .46, .08, 2.60, 'secondary', cap_start=False)
    p.prism((-.88, 3.56, 0), (.88, 3.56, 0), .10, .10, 6, 'metal', up=Y)
    short, long_end = V(0, 4.48, -1.08), V(0, .64, 3.48)
    p.prism(short, long_end, .14, .068, 5, 'primary', up=Y)
    for t in (.14, .30, .48, .68):
        q = short.lerp(long_end, t)
        p.prism(q, q + (long_end - short).normalized() * .11, .165 - .05 * t, .165 - .05 * t, 5, 'metal', up=Y,
                cap_start=False, cap_end=False)
    # Tapered planked counterweight hopper with iron corner angles, hangers and stone ballast.
    for side in (-1, 1):
        _beam(p, (side * .20, 4.46, -1.08), (side * .42, 4.02, -1.08), .036, 'metal')
        p.prism((side * .38, 4.02, -1.35), (side * .38, 4.02, -.81), .03, .03, 4, 'metal', up=Y)
    for k in range(4):
        y0, y1 = 3.12 + k * .23, 3.33 + k * .23
        w = 1.12 - .05 * k + (.03 if k % 2 else 0)
        d = .98 - .04 * k
        _block(p, 0, -1.08, y0, y1, w, d, 'primary' if k % 2 else 'secondary',
               cap_start=k == 0, cap_end=k == 3, ao=.04 * (k % 3) - .03)
    for y in (3.22, 3.56, 3.88):
        _block(p, 0, -1.08, y, y + .055, 1.16, 1.02, 'metal', cap_start=False, cap_end=False)
    for sx in (-1, 1):
        for sz in (-1, 1):
            _block(p, sx * .52, -1.08 + sz * .46, 3.12, 4.02, .08, .08, 'metal')
    for dx, dz, s in ((-.24, -.16, .20), (.22, .14, .19), (.04, -.20, .17), (-.18, .20, .16), (.16, -.02, .22)):
        p.lathe([(s, 4.00), (s * .78, 4.00 + s * .8)], 5, 'skin', center=(dx, 0, -1.08 + dz),
                tip_end=V(dx, 4.00 + s * 1.4, -1.08 + dz), ao=.04)
    # Sling ropes, leather pouch, and twin 6-spoked windlass wheels with haul rope.
    _rope(p, long_end, (-.11, .44, 4.10), .016, 'skin')
    _rope(p, long_end, (.11, .44, 4.10), .016, 'skin')
    _rope(p, (0, .64, 2.72), long_end, .018, 'skin')
    _block(p, 0, 4.18, .38, .46, .32, .28, 'secondary')
    p.lathe([(.13, .46), (.17, .58), (.09, .70)], 6, 'skin', center=(0, 0, 4.18), cap_start=True, cap_end=True, ao=.06)
    p.prism((-.92, .64, 2.72), (.92, .64, 2.72), .10, .10, 6, 'primary', up=Y)
    for x in (-.86, .86):
        _spoked_wheel(p, x, .64, 2.72, .38, .08, spokes=6, n=8, bands=False)


def _ballista(p):
    # Heavy wheeled Roman/medieval torsion ballista with 8-spoked wheels, iron-bound torsion skeins,
    # grooved bolt stock, winch ratchet and spare quarrel quiver. Looks toward -Z.
    # Framed timber carriage chassis with cross bolsters and iron corner plates.
    for x in (-.38, .38):
        _block(p, x, 0, .40, .56, .16, 1.80, 'secondary', bevel=.012)
        for z in (-.84, 0.0, .84):
            _block(p, x, z, .40, .57, .18, .10, 'metal', cap_start=False)
    for z in (-.78, -.20, .38, .80):
        _block(p, 0, z, .42, .54, .88, .14, 'primary', cap_start=False)
    _block(p, 0, 0, .44, .52, .64, 1.56, 'primary', ao=-.04)
    for z in (-.62, .62):
        p.prism((-.62, .30, z), (.62, .30, z), .048, .048, 6, 'metal', up=Y)
        for x in (-.54, .54):
            _spoked_wheel(p, x, .30, z, .30, .10, spokes=8, n=10, bands=True)
    # Braced elevation pedestal with iron trunnion pivot and diagonal struts.
    _block(p, 0, .10, .54, 1.04, .32, .32, 'primary', cap_start=False)
    for side in (-1, 1):
        _beam(p, (side * .34, .54, .10), (side * .14, 1.00, .10), .035, 'secondary')
        _beam(p, (0, .54, .10 + side * .56), (0, .98, .10 + side * .12), .035, 'secondary')
    _block(p, 0, .10, .96, 1.06, .38, .36, 'metal')
    # Grooved bolt trough (stock) with twin guide rails and iron reinforcement bands.
    _block(p, 0, -.20, 1.04, 1.18, .26, 2.30, 'primary', bevel=.01)
    for side in (-1, 1):
        _block(p, side * .10, -.20, 1.18, 1.24, .06, 2.24, 'secondary', ao=.04)
    for zb in (-.82, -.20, .42):
        _block(p, 0, zb, 1.03, 1.22, .28, .07, 'metal', cap_start=False)
    # Iron-bound torsion frame with twin vertical coiled rope skeins!
    _block(p, 0, -1.18, .92, 1.02, .86, .30, 'secondary')
    _block(p, 0, -1.18, 1.32, 1.40, .86, .30, 'secondary')
    for x in (-.40, -.18, .18, .40):
        _block(p, x, -1.18, .94, 1.38, .06, .28, 'secondary', cap_start=False)
        _block(p, x, -1.18, 1.12, 1.20, .08, .32, 'metal', cap_start=False)
    for side in (-1, 1):
        sx = side * .29
        # Vertical twisted torsion rope bundle + bronze/iron cap washers.
        p.lathe([(.072, 1.02), (.078, 1.10), (.070, 1.17), (.078, 1.24), (.072, 1.32)],
                7, 'skin', center=(sx, 0, -1.18), band_ao=[-.04, .06, -.04, .06])
        p.lathe([(.085, 1.38), (.085, 1.44)], 6, 'metal', center=(sx, 0, -1.18), cap_end=True)
        # Curved composite bow arms with iron tip ferrules and taut bowstring.
        mid_arm = V(side * .66, 1.15, -1.04)
        tip_arm = V(side * .98, 1.16, -.74)
        p.prism((sx, 1.15, -1.18), mid_arm, .058, .048, 5, 'primary', up=Y)
        p.prism(mid_arm, tip_arm, .048, .034, 5, 'primary', up=Y)
        p.prism(tip_arm - (tip_arm - mid_arm).normalized() * .07, tip_arm, .042, .038, 5, 'metal', up=Y)
        _rope(p, (tip_arm.x, 1.17, tip_arm.z), (0, 1.22, .62), .014, 'skin')
    # Trigger claw, loaded iron-headed heavy quarrel bolt with fletching, and cranked ratchet winch.
    _block(p, 0, .62, 1.18, 1.28, .12, .12, 'metal')
    p.prism((0, 1.27, .60), (0, 1.27, -1.38), .030, .026, 5, 'primary', up=Y)
    p.prism((0, 1.27, -1.38), (0, 1.27, -1.62), .062, .005, 4, 'metal', up=Y)
    for side in (-1, 1):
        _section(p, [(0, 1.27), (side * .11, 1.27), (side * .02, 1.34)], .38, .56, 'accent')
    # Ratchet windlass drum, gear disc and twin iron hand-cranks.
    p.prism((-.34, 1.12, .82), (.34, 1.12, .82), .075, .075, 8, 'primary', up=Y)
    p.prism((-.24, 1.12, .82), (-.18, 1.12, .82), .11, .11, 8, 'metal', up=Y)
    _rope(p, (0, 1.14, .82), (0, 1.22, .62), .012, 'skin')
    for side in (-1, 1):
        _beam(p, (side * .35, 1.12, .82), (side * .35, 1.36, .96), .022, 'metal')
        _beam(p, (side * .35, 1.36, .96), (side * .48, 1.36, .96), .022, 'primary')
    # Spare bolt quiver mounted on the carriage side.
    _block(p, .34, .45, .54, .92, .16, .22, 'secondary', ao=-.04)
    for dx in (-.035, .035):
        p.prism((.34 + dx, .86, .45), (.34 + dx, 1.16, .45), .014, .014, 4, 'primary', up=Z)
        p.prism((.34 + dx, 1.16, .45), (.34 + dx, 1.25, .45), .026, .004, 4, 'metal', up=Z)


def _ram(p):
    # Covered medieval battering ram shed with heavy 8-spoked wheels, bolted timber knee braces,
    # dense staggered planked roof, sculpted horned iron ram's-head prow and braided sling ropes.
    for x in (-.96, .96):
        _block(p, x, 0, .38, .56, .20, 3.74, 'secondary', cap_start=False)
        # Vertical corner & mid posts with iron base brackets and upper knee braces.
        for z in (-1.68, 0, 1.68):
            _block(p, x, z, .56, 1.84, .17, .17, 'primary', cap_start=False, cap_end=False)
            _block(p, x, z, .54, .68, .22, .22, 'metal', cap_start=False)
            _block(p, x, z, 1.68, 1.82, .22, .22, 'metal', cap_start=False)
        # Chamfered diagonal timber X-bracing along both sides.
        for z0, z1 in ((-1.64, -.10), (-.10, -1.64), (1.64, .10), (.10, 1.64)):
            _beam(p, (x, .60, z0), (x, 1.78, z1), .048, 'secondary')
        # Lower protective planked side skirts.
        for k in range(2):
            _block(p, x, 0, .62 + k * .26, .84 + k * .26, .22, 3.54, 'primary' if k else 'hair',
                   cap_start=False, ao=.03 * k - .03)
        _block(p, x, 0, 1.78, 1.94, .22, 3.78, 'primary', cap_start=False)
        for z in (-1.20, 1.20):
            _spoked_wheel(p, x * 1.10, .36, z, .36, .12, spokes=8, n=10, bands=True)
    # Cross tie beams, iron axles and overhead suspension beam under the ridge.
    for z in (-1.68, 0.0, 1.68):
        _block(p, 0, z, .38, .54, 1.92, .16, 'secondary', cap_start=False)
        _block(p, 0, z, 1.80, 1.94, 1.96, .16, 'secondary')
        for side in (-1, 1):
            _beam(p, (side * .92, 1.86, z), (0, 2.72, z), .055, 'secondary')
    for z in (-1.20, 1.20):
        p.prism((-1.16, .36, z), (1.16, .36, z), .055, .055, 6, 'metal', up=Y, cap_start=False, cap_end=False)
    p.prism((0, 2.70, -1.78), (0, 2.70, 1.78), .085, .085, 5, 'secondary', up=Y)
    # Dense overlapping staggered timber roof planks (7 courses per slope) with iron tie straps.
    half, rise = 1.24, .92
    for side in (-1, 1):
        for k in range(7):
            f0, f1 = k / 7, (k + 1.12) / 7
            x0, y0 = side * half * (1 - f0), 1.84 + rise * f0 + .035
            x1, y1 = side * half * (1 - f1), 1.84 + rise * f1
            ext = .06 if k % 2 else -.03
            z0, z1 = -1.96 - ext, 1.96 + (ext if k % 3 else -.04)
            _slab(p, [(x0, y0 + .055, z0), (x1, y1 + .055, z0), (x1, y1 + .055, z1), (x0, y0 + .055, z1)],
                  .048, 'hair' if k % 2 else 'primary', ao=.04 * (k % 3) - .04)
        # Iron reinforcement straps over the pitched roof planks.
        for z_strap in (-1.35, 0.0, 1.35):
            _beam(p, (side * (half - .04), 1.90, z_strap), (0, 1.86 + rise + .07, z_strap), .028, 'metal')
    p.prism((0, 1.86 + rise + .08, -2.02), (0, 1.86 + rise + .08, 2.02), .085, .085, 5, 'secondary', up=Y)
    # Heavy iron-banded battering ram log with sculpted horned iron ram's-head prow.
    p.prism((0, 1.12, 1.85), (0, 1.12, -2.14), .18, .17, 7, 'primary', up=Y)
    # Riveted iron collar sleeve & heavy faceted ram's-head snout.
    p.prism((0, 1.12, -1.96), (0, 1.12, -2.26), .22, .23, 7, 'metal', up=Y)
    p.prism((0, 1.12, -2.26), (0, 1.12, -2.62), .22, .11, 7, 'metal', up=Y, cap_start=False)
    # Sweeping curling iron ram horns framing the prow.
    for side in (-1, 1):
        h0 = V(side * .14, 1.24, -2.28)
        h1 = V(side * .28, 1.36, -2.14)
        h2 = V(side * .30, 1.20, -1.98)
        h3 = V(side * .22, 1.08, -2.06)
        p.prism(h0, h1, .045, .038, 5, 'metal', up=Y)
        p.prism(h1, h2, .038, .030, 5, 'metal', up=Y)
        p.prism(h2, h3, .030, .016, 5, 'metal', up=Y)
    for z in (-1.40, -.75, -.10, .55, 1.20):
        p.prism((0, 1.12, z - .05), (0, 1.12, z + .05), .198, .198, 7, 'metal', up=Y, cap_start=False, cap_end=False)
    # Twin V-slung suspension ropes & iron hanging rings from the ridge beam.
    for z in (-1.35, -.10, 1.10):
        for side in (-1, 1):
            _rope(p, (side * .18, 2.66, z), (side * .08, 1.30, z), .022, 'skin')
        p.lathe([(.06, 1.28), (.06, 1.36)], 6, 'metal', center=(0, 0, z))


def _well_house(p):
    n = 8
    p.lathe([(.95, 0), (.95, .78), (.72, .78), (.72, .60)], n, 'skin', cap_start=True,
            band_regions=['skin', 'primary', 'skin'], band_ao=[-.04, .06, -.10])
    p.lathe([(.72, .60)], n, 'eye', cap_end=True, ao=.16)
    for x in (-.62, .62):
        for z in (-.62, .62):
            _block(p, x, z, .78, 2.26, .12, .12, 'primary')
    for x in (-.62, .62):
        _block(p, x, 0, 2.20, 2.32, .14, 1.40, 'primary')
        _block(p, x * .95, 0, 1.30, 1.50, .10, .14, 'primary')
    for z in (-.62, .62):
        _block(p, 0, z, 2.20, 2.32, 1.38, .14, 'primary')
    p.prism((-.70, 1.40, 0), (.70, 1.40, 0), .08, .08, 6, 'secondary', up=Y)
    _beam(p, (.72, 1.40, 0), (.72, 1.14, -.18), .02, 'metal')
    _beam(p, (.72, 1.14, -.18), (.86, 1.14, -.18), .02, 'metal')
    _rope(p, (0, 1.34, 0), (0, 1.0, 0), .014, 'skin')
    p.lathe([(.11, .82), (.13, 1.0)], 6, 'primary', center=(0, 0, 0), cap_start=True, cap_end=True)
    p.lathe([(1.63, 2.26), (1.70, 2.36)], 4, 'accent', cap_start=True, tip_end=V(0, 3.40, 0),
            band_regions=['accent'])
    for y in (2.62, 2.92):
        r = 1.70 * (3.40 - y) / (3.40 - 2.36)
        p.lathe([(r + .04, y), (r * .90, y + .10)], 4, 'accent', ao=.06)
    p.prism((0, 3.30, 0), (0, 3.75, 0), .035, .02, 5, 'metal', up=Z)


# ---- training yard -------------------------------------------------------------------

def _pell(p):
    for turn in (0, pi / 2):
        with _turned(p, turn):
            _block(p, 0, 0, 0, .12, .92, .16, 'secondary')
    _block(p, 0, 0, .12, 1.86, .14, .14, 'primary')
    p.lathe([(.20, .92), (.26, 1.22), (.22, 1.56)], 6, 'skin', cap_start=True, cap_end=True, ao=.04)
    p.lathe([(.10, 1.60), (.16, 1.72), (.10, 1.86)], 6, 'skin', cap_start=True, cap_end=True)
    for y in (1.0, 1.50):
        p.lathe([(.215, y), (.215, y + .04)], 6, 'secondary')
    _block(p, 0, 0, 1.40, 1.48, .96, .08, 'primary')
    _block(p, 0, -.24, 1.14, 1.42, .06, .02, 'accent')
    _block(p, 0, -.24, 1.24, 1.30, .24, .02, 'accent')
    _section(p, [(-.70, 1.48), (-.30, 1.48), (-.32, 1.10), (-.50, .86), (-.68, 1.10)], -.14, -.08, 'eye')
    _block(p, .48, -.04, 1.20, 1.40, .06, .06, 'metal')


def _archery_butt(p):
    for side in (-1, 1):
        _beam(p, (side * .55, .04, .10), (side * .46, 1.42, -.06), .04, 'primary')
        _beam(p, (side * .52, .04, .55), (side * .46, 1.30, .02), .035, 'secondary')
    _block(p, 0, .08, .55, .62, 1.10, .10, 'primary')
    p.prism((0, 1.05, -.06), (0, 1.05, -.30), .56, .56, 10, 'skin', up=Y)
    for r, region, z in ((.44, 'accent', -.32), (.30, 'skin', -.34), (.16, 'eye', -.36)):
        p.prism((0, 1.05, -.30), (0, 1.05, z), r, r, 10, region, up=Y)
    for k, (x, y) in enumerate(((.10, 1.12), (-.18, .96), (.24, .84))):
        tail = V(x + .06 * (k - 1), y + .05, -.85)
        p.prism((x, y, -.32), tail, .012, .012, 3, 'primary', up=Y)
        _section(p, [(tail.x, tail.y), (tail.x, tail.y + .07), (tail.x + .03, tail.y)], tail.z, tail.z + .10,
                 'accent' if k % 2 else 'skin')
    _block(p, .80, .30, 0, .62, .30, .24, 'primary')
    for k, x in enumerate((.74, .80, .86)):
        p.prism((x, .62, .30), (x + .02, .92, .32), .010, .010, 3, 'primary', up=Y)


# ---- mill ----------------------------------------------------------------------------

MILL_AXLE = 1.10


def prop_medieval_env_mill(part):
    contract = make_contract(
        ['base', 'wheel'],
        {'base': None, 'wheel': 'base'},
        {'base': [0, 0, 0], 'wheel': [0, MILL_AXLE, 0]},
    )
    p = part
    with part.skinned(pk.rigid(base=1.0)):
        # The mill house stands beside the race toward -Z, dressed with stone plinth, timber framing & shutters.
        _block(p, 0, -2.0, 0, 0.48, 3.08, 2.08, 'primary', ao=-.08)
        _block(p, 0, -2.0, 0.48, 1.60, 3.0, 2.0, 'skin', ao=-.04)
        _block(p, 0, -2.0, 1.60, 2.80, 3.06, 2.06, 'skin', ao=.02)
        _block(p, 0, -2.0, 1.54, 1.68, 3.14, 2.14, 'secondary')
        _block(p, 0, -2.0, 2.74, 2.84, 3.12, 2.12, 'secondary', ao=-.04)
        # Half-timber framing on both long elevations (+Z wheel face and -Z approach face).
        for zf in (-.97, -3.03):
            for x in (-1.46, -0.48, 0.48, 1.46):
                _block(p, x, zf, 0.48, 2.80, .12, .06, 'secondary')
            _beam(p, (-1.42, 1.70, zf), (-.52, 2.72, zf), .04)
            _beam(p, (1.42, 1.70, zf), (.52, 2.72, zf), .04)
        # Side wall timber posts & gable framing.
        for xf in (-1.53, 1.53):
            for z in (-2.96, -2.0, -1.04):
                _block(p, xf, z, 0.48, 2.80, .06, .12, 'secondary')
            _block(p, xf, -2.0, 1.54, 1.68, .08, 2.10, 'secondary')
        # Approach-face (-Z) timber plank door, stone lintel, and shuttered upper & lower casements.
        _block(p, .42, -3.02, 0.04, 1.44, .82, .08, 'primary')
        _block(p, .42, -3.05, 1.44, 1.56, .98, .10, 'secondary', ao=.04)
        for wx, wy0, wy1 in ((-.95, 1.88, 2.48), (.95, 1.88, 2.48), (-.95, 0.78, 1.32)):
            _block(p, wx, -3.03, wy0, wy1, .56, .06, 'eye', ao=.10)
            _block(p, wx, -3.05, wy0 - .06, wy0, .68, .09, 'secondary', ao=.04)
            _block(p, wx, -3.05, wy1, wy1 + .06, .66, .08, 'secondary', ao=.04)
            _block(p, wx, -3.055, wy0, wy1, .04, .04, 'secondary')
            _block(p, wx, -3.055, (wy0 + wy1) / 2 - .02, (wy0 + wy1) / 2 + .02, .56, .04, 'secondary')
            for sx in (-1, 1):
                _block(p, wx + sx * .35, -3.05, wy0, wy1, .16, .05, 'accent', ao=-.02)
        _block(p, 0, -.96, .86, 1.34, .52, .06, 'secondary')
        rise = 1.25
        for side in (-1, 1):
            _slab(p, [(-1.74, 2.80 + .14, side * 1.28 - 2.0), (1.74, 2.80 + .14, side * 1.28 - 2.0),
                      (1.74, 2.80 + rise + .14, -2.0), (-1.74, 2.80 + rise + .14, -2.0)], .14, 'eye')
            # Staggered beveled slate roof shingles (polycraft) catching crisp daylight bevel highlights.
            n_roof = V(0.0, 1.28, side * rise).normalized()
            pk.shingled_roof_slope(
                p,
                V(0.0, 2.80 + rise + .15, -2.0),
                V(3.40, 0.0, 0.0),
                V(0.0, -rise, side * 1.26),
                n_roof,
                cols=7,
                rows=4,
                region='eye',
                alt_region='metal',
                depth=.034,
                seed=11 + side,
            )
            # Exposed timber eaves brackets beneath the roof overhang.
            for bx in (-1.38, -.46, .46, 1.38):
                _beam(p, (bx, 2.48, side * 1.02 - 2.0), (bx, 2.82, side * 1.24 - 2.0), .035)
        # Cute pitched front dormer window on the approach roof slope (-Z).
        _block(p, -.05, -2.76, 3.12, 3.74, .76, .58, 'skin', ao=.04)
        _block(p, -.05, -3.06, 3.22, 3.66, .46, .05, 'eye', ao=.12)
        _block(p, -.05, -3.08, 3.22, 3.66, .04, .04, 'secondary')
        _block(p, -.05, -3.08, 3.42, 3.46, .46, .04, 'secondary')
        for sx in (-1, 1):
            _slab(p, [(-.05 + sx * .50, 3.68, -3.14), (-.05 + sx * .50, 3.68, -2.42),
                      (-.05, 4.10, -2.42), (-.05, 4.10, -3.14)], .07, 'eye')
        for x in (-1.52, 1.52):
            with _turned(p, pi / 2, x, 0, -2.0):
                _section(p, [(-1.04, 2.80), (1.04, 2.80), (0, 2.80 + rise)], -.06, .06, 'skin')
        p.prism((-1.78, 2.80 + rise + .16, -2.0), (1.78, 2.80 + rise + .16, -2.0), .08, .08, 4, 'primary', up=Y)
        _block(p, 1.05, -2.40, 2.90, 4.40, .42, .42, 'primary')
        _block(p, 1.05, -2.40, 4.38, 4.50, .50, .50, 'skin', ao=.04)
        _block(p, 0, -.88, MILL_AXLE - .20, MILL_AXLE + .20, .40, .18, 'primary')
    with part.skinned(pk.rigid(wheel=1.0)):
        with part.placed(Matrix.Translation((0, MILL_AXLE, 0)) @ Matrix.Rotation(pi / 2, 4, 'X')):
            # Inside this frame local Y runs along the axle (world Z).
            for y0, y1 in ((-.22, -.15), (.15, .22)):
                rim = [(.90, y0), (1.02, y0), (1.02, y1), (.90, y1)]
                p.lathe(rim + [rim[0]], 10, 'primary', band_regions=['primary', 'secondary', 'primary', 'secondary'])
            for k in range(10):
                with p.placed(Matrix.Rotation(k * tau / 10, 4, 'Y')):
                    p.box((.94, 0, 0), (.24, .46, .04), 'primary', ao=.03 * (k % 2))
            for y in (-.185, .185):
                for k in range(3):
                    with p.placed(Matrix.Rotation(k * pi / 3, 4, 'Y')):
                        p.box((0, y, 0), (1.84, .05, .07), 'secondary')
            p.lathe([(.15, -.26), (.15, .26)], 6, 'secondary', cap_start=True, cap_end=True)
            p.prism((0, -.26, 0), (0, -.90, 0), .07, .07, 6, 'metal', up=Z)
    return contract


def _mill_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 4.8, 24, lambda u, _t: {
            'wheel': {'rot': (0.0, 0.0, -u * tau)},
        }),
    ]


ENVIRONMENT_PROPS = (
    *_family(_drum, [('castle_drum', 'Drum Tower')]),
    *_family(_drum_roof, [('castle_drum_roof', 'Drum Tower Cone Roof')]),
    *_family(_drum_ruin, [('castle_drum_ruin', 'Ruined Drum Tower')]),
    *_family(_curve, [('castle_curve', 'Curved Curtain Walk')]),
    *_family(_breach, [('castle_breach', 'Breached Curtain Walk')]),
    *_family(_rubble, [('castle_rubble', 'Fallen Masonry Heap')]),
    *_family(_drawbridge, [('castle_drawbridge', 'Drawbridge and Portcullis')]),
    *_family(_chapel_front, [('chapel_front', 'Chapel Rose Window Front')]),
    *_family(_chapel_nave, [('chapel_nave', 'Chapel Lancet Nave Bay')]),
    *_family(_chapel_roof, [('chapel_roof', 'Chapel Trussed Roof Bay')]),
    *_family(_chapel_pews, [('chapel_pews', 'Chapel Pews')]),
    *_family(_house_stair, [('house_stair', 'House Stair and Store')]),
    *_family(_loft, [('house_loft_bed', 'Loft Floor and Bedchamber', 'bed'),
                     ('house_loft_study', 'Loft Floor and Study', 'study')]),
    *_family(_loft_walls, [('house_loft_walls', 'Loft Walls')]),
    *_family(_rug, [('rug', 'Patterned Floor Rug')]),
    *_family(_dresser, [('dresser', 'Dresser and Wall Candle')]),
    *_family(_weapon_rack, [('weapon_rack', 'Weapon Rack')]),
    *_family(_bluff, [('bluff_high', 'High Rock Bluff', 'high'), ('bluff_low', 'Low Rock Bluff', 'low')]),
    *_family(_hill, [('hill', 'Wooded Hill Backdrop')]),
    *_family(_treeline, [('treeline', 'Treeline Backdrop')]),
    *_family(_town, [('town_backdrop', 'Outer Town Backdrop')]),
    *_family(_ivy, [('ivy', 'Wall Ivy')]),
    *_family(_flowerbed, [('flowerbed', 'Raised Flowerbed')]),
    *_family(_planter, [('planter', 'Half Cask Planter')]),
    *_family(_market_cross, [('market_cross', 'Market Cross')]),
    *_family(_statue, [('statue', 'Knight Statue')]),
    *_family(_tent, [('tent', 'Ridge Tent')]),
    *_family(_pavilion, [('camp_pavilion', 'Striped Pavilion')]),
    *_family(_trebuchet, [('trebuchet', 'Counterweight Trebuchet')]),
    *_family(_ballista, [('ballista', 'Wheeled Ballista')]),
    *_family(_ram, [('ram', 'Covered Battering Ram')]),
    *_family(_well_house, [('well_house', 'Roofed Well House')]),
    *_family(_pell, [('pell', 'Training Pell')]),
    *_family(_archery_butt, [('archery_butt', 'Archery Butt')]),
)

ANIMATED_PROPS = (
    (prop_medieval_env_mill, _mill_clips, 'Undershot Water Mill'),
)
