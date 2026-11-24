"""Countryside edge: field ground, paths, river, terraces, farm and stair tower.

All dimensions are in metres. Y is up. Every module starts at local Y=0.

Ground tiles are 2 x 2 and meet the river meadow at 0.14. Path dirt is at
0.12. Turn a ground tile in any 90 degree step to break the grid.
- The centred path runs along Z. Its dirt is 1.24 m wide at each end.
  The path bend leaves toward -Z and +X. Its centre line is a quarter
  circle of radius 1 m around the +X/-Z corner.
- The path fork runs along Z and branches toward +X.
- The edge path runs along the +X edge of its tile. Put a second edge
  path on the other side of the line, turned by 180 degrees.
- The setts fade starts with full setts at -Z and meets the centred path
  at +Z.
- The river runs along Z. Its water is at 0.07 and 1.32 m wide at each
  end. The river bend leaves toward -Z and +X like the path bend.
- The arched bridge spans 5 m along X over a river tile. Place it at the
  river tile centre. Its ends meet the ground at 0.14. The crown of the
  deck is at 1.00 and the clear width is 1.64 m.
- A terrace rises from 0.14 at -Z to 1.14 at +Z. Its wall face is at
  z = -0.30. The outer corner keeps its upper ground in the -X/+Z
  quadrant. The inner corner keeps its low ground in the +X/-Z quadrant.
  The terrace stair climbs toward +Z in five risers of 0.18 to 0.21 m.

The farmhouse and the barn face -Z. The thatch and shingle bay roofs fit
the 4 x 4 house bay of the keep precinct on its 2.40 m wall plate.
Crop plots are 2 x 2 tiles with their rows along Z.

The stair tower is a hollow drum with its door toward -Z. Twelve treads
of 0.20 m climb from the door to the open fighting deck. The treads span
radius 0.75 to 1.55. Tread k covers the angles 285 + 30k to 315 + 30k
degrees, measured from +X toward +Z. The tower floor is 0.02 above its base, so place the tower on top of
the ground tiles (at 0.14 for meadow). Tread k then has its top at
0.16 + 0.20 (k + 1). The deck is 2.42 above the base. It covers the
centre (radius 0.75) and the stair ring from 255 to 345 degrees.
"""

from math import cos, pi, sin, tau

from mathutils import Matrix
import polykit as pk
from build_props import make_contract, sample_prop_clip
from polykit import V, X, Y, Z
from props_environment_medieval import _beam, _block, _family, _wedge
import props_environment_medieval_craft as craft
from props_environment_medieval_finish import _section
from props_environment_medieval_keep import _courses, _setts, _slab, _turned

SURF = .14
DIRT = .12
WATER = .07


# ---- shared helpers ----------------------------------------------------------

def _quad(p, points, region, toward, ao=0.0):
    p.face([p.vert(V(*point)) for point in points], region, ao=ao, toward=V(*toward))


def _surface(p, columns, regions, shades=None):
    """Join columns of points (each a list along the tile) into an upward surface."""
    p.loft([[V(*point) for point in column] for column in columns], regions[0], closed=False, toward=Y,
           band_regions=regions, band_ao=shades or [0.0] * len(regions))


def _square(t):
    """The point of the 2 x 2 tile edge in the plan direction t (radians from +X toward +Z)."""
    c, s = cos(t), sin(t)
    reach = 1 / max(abs(c), abs(s))
    return c * reach, s * reach


def _tuft(p, x, z, height, region='hair', base=SURF, ao=.06):
    craft.blade_tuft(p, x, z, height * 1.15, base, seed=x * 13 + z * 7, blades=3,
                     regions=(region, 'hair'))


def _pebble(p, x, z, size, turn, region='skin', base=SURF, ao=.04):
    with p.placed(Matrix.Translation((x, base + size * .22, z)) @ Matrix.Rotation(turn, 4, 'Y')):
        p.box((0, 0, 0), (size * 1.3, size * .55, size), region, taper=.7, ao=ao, cap_start=False)


def _flower(p, x, z, region, base=SURF):
    # Two heads on short stems. The stems are two-sided slivers: one face each.
    for k, (dx, dz, h) in enumerate(((0, 0, .15), (.07, .05, .10))):
        craft.quad(p, [(x + dx - .008, base, z + dz), (x + dx + .008, base, z + dz), (x + dx * 1.2, base + h, z + dz * 1.2)],
                   'hair', (0, 0, -1))
        craft.flower_head(p, x + dx * 1.2, base + h, z + dz * 1.2, .05 - .008 * k, region)


def _hole(p, centre, radii, region='primary'):
    """A grass tile at SURF with a sunken patch at DIRT. `radii` hold eight radii at 45 degree steps."""
    cx, cz = centre
    angles = [k * pi / 4 for k in range(8)]
    outer = [_square(t) for t in angles]
    inner = [(cx + r * cos(t), cz + r * sin(t)) for r, t in zip(radii, angles)]
    p.loft([[V(x, SURF, z) for x, z in outer], [V(x, SURF, z) for x, z in inner]], 'hair', toward=Y)
    p.loft([[V(x, SURF, z) for x, z in outer], [V(x, 0, z) for x, z in outer]], 'hair', ao=-.08)
    for k in range(8):
        (ax, az), (bx, bz) = inner[k], inner[(k + 1) % 8]
        mx, mz = (ax + bx) / 2, (az + bz) / 2
        _quad(p, [(ax, SURF, az), (bx, SURF, bz), (bx, DIRT, bz), (ax, DIRT, az)], 'hair',
              (cx - mx, 0, cz - mz), ao=-.14)
    p.face([p.vert(V(x, DIRT, z)) for x, z in inner], region, toward=Y, ao=.02)


# ---- field ground ----------------------------------------------------------------

def _meadow(p, kind):
    if kind == 'worn':
        # A trodden patch with loose stones lies off centre.
        _hole(p, (.18, -.12), [.58, .66, .50, .70, .56, .62, .44, .64])
        for x, z, s, t in ((.30, -.20, .20, .4), (-.05, .18, .14, 1.2), (.55, .25, .12, 2.0)):
            _pebble(p, x, z, s, t, base=DIRT)
        for x, z, h in ((-.72, -.70, .26), (-.62, .72, .20), (.80, .80, .24), (.86, -.78, .18)):
            _tuft(p, x, z, h)
    elif kind == 'tufts':
        # Long grass, a lighter sward and a few field flowers.
        _block(p, 0, 0, 0, SURF, 2, 2, 'hair', cap_start=False)
        for x, z, w, d, ao in ((-.42, .30, .90, .70, .10), (.48, -.40, .70, .80, .06)):
            p.plate(V(x, SURF, z), Y, Z, w, d, .012, 'hair', shrink=.70, ao=ao)
        for x, z, h in ((-.70, -.55, .32), (.70, .62, .30), (.05, .80, .24), (-.82, .35, .22), (.82, -.10, .28)):
            _tuft(p, x, z, h)
        for x, z, region in ((-.30, -.20, 'accent'), (.20, .35, 'metal'), (.60, .15, 'accent')):
            _flower(p, x, z, region)
    else:
        # A field stone and its scattered pieces sit in the sward.
        _block(p, 0, 0, 0, SURF, 2, 2, 'hair', cap_start=False)
        p.plate(V(-.30, SURF, .25), Y, Z, 1.10, .90, .012, 'hair', shrink=.66, ao=-.06)
        p.lathe([(.36, SURF - .02), (.40, SURF + .14), (.24, SURF + .34)], 6, 'skin', center=(-.30, 0, .25),
                scale_z=.75, cap_end=True, ao=.04)
        for x, z, s, t in ((.42, -.30, .22, .8), (.62, .10, .14, 2.1), (.10, -.62, .16, .3), (-.75, -.48, .12, 1.6),
                           (.75, .70, .12, .9)):
            _pebble(p, x, z, s, t)
        for x, z, h in ((-.62, .60, .22), (.05, .32, .20), (.80, -.70, .26)):
            _tuft(p, x, z, h)


# ---- paths -----------------------------------------------------------------------

PATH_HALF = .62
ROWS = [-1 + 2 * k / 6 for k in range(7)]


def _wobble(z, a, b, phase=0.0):
    """Zero at both tile ends (z = -1 and z = 1)."""
    u = (z + 1) / 2
    return a * sin(pi * u) * sin(pi * u * 2 + phase) + b * sin(pi * u) ** 2


def _path(p, kind):
    _block(p, 0, 0, 0, DIRT - .025, 2, 2, 'primary', ao=-.06, cap_start=False)
    if kind == 'edge':
        # The dirt runs along the +X edge. A second tile completes it.
        left = [1 - PATH_HALF - _wobble(z, .10, .06, .8) for z in ROWS]
        _surface(p, [[(-1, SURF, z) for z in ROWS], [(x, SURF, z) for x, z in zip(left, ROWS)],
                     [(x + .06, DIRT, z) for x, z in zip(left, ROWS)],
                     [(x + .24, DIRT - .022, z) for x, z in zip(left, ROWS)],
                     [(x + .42, DIRT - .022, z) for x, z in zip(left, ROWS)],
                     [(1, DIRT + .012, z) for z in ROWS]],
                 ['hair', 'hair', 'primary', 'secondary', 'primary'], [0, -.16, .02, -.12, .05])
    else:
        # Sculpted wagon wheel ruts flanking a raised gravel/grassy centre crown.
        left = [-PATH_HALF - _wobble(z, .12, .05, .3) for z in ROWS]
        right = [PATH_HALF + _wobble(z, -.10, .07, 1.9) for z in ROWS]
        wob = [_wobble(z, .035, .015, 1.1) for z in ROWS]
        cols = [
            [(-1, SURF, z) for z in ROWS],
            [(x, SURF, z) for x, z in zip(left, ROWS)],
            [(x + .08, DIRT + .004, z) for x, z in zip(left, ROWS)],
            [(-.44 + w, DIRT - .022, z) for w, z in zip(wob, ROWS)],
            [(-.20 + w, DIRT - .022, z) for w, z in zip(wob, ROWS)],
            [(0.0 + w, DIRT + .016, z) for w, z in zip(wob, ROWS)],
            [(.20 + w, DIRT - .022, z) for w, z in zip(wob, ROWS)],
            [(.44 + w, DIRT - .022, z) for w, z in zip(wob, ROWS)],
            [(x - .08, DIRT + .004, z) for x, z in zip(right, ROWS)],
            [(x, SURF, z) for x, z in zip(right, ROWS)],
            [(1, SURF, z) for z in ROWS],
        ]
        _surface(p, cols,
                 ['hair', 'hair', 'primary', 'secondary', 'primary', 'primary', 'secondary', 'primary', 'hair', 'hair'],
                 [0, -.16, .02, -.14, .06, .06, -.14, .02, -.16, 0])
        for x, z, s, t in ((-.32, -.52, .08, .6), (.32, .58, .07, 1.4), (.02, .05, .08, 2.2), (-.54, .38, .07, .9)):
            _pebble(p, x, z, s, t, base=DIRT)


def _path_bend(p):
    """The centre line is a quarter circle of radius 1 around the +X/-Z corner."""
    _block(p, 0, 0, 0, DIRT, 2, 2, 'primary', ao=-.06, cap_start=False)
    angles = [k * pi / 8 for k in range(5)]
    corner = (1, -1)

    def at(t, r, y):
        return (corner[0] - r * cos(t), y, corner[1] + r * sin(t))

    outer_edge = []
    for t in angles:
        dx, dz = -cos(t), sin(t)
        reach = min(2 / max(abs(dx), 1e-9), 2 / max(abs(dz), 1e-9))
        outer_edge.append((corner[0] + dx * reach, SURF, corner[1] + dz * reach))
    wobble = [.10 * sin(2 * t) for t in angles]
    inner = [1 - PATH_HALF - w * .6 for w in wobble]
    outer = [1 + PATH_HALF + w for w in wobble]
    _surface(p, [outer_edge, [at(t, r, SURF) for t, r in zip(angles, outer)],
                 [at(t, r - .06, DIRT) for t, r in zip(angles, outer)],
                 [at(t, r + .06, DIRT) for t, r in zip(angles, inner)],
                 [at(t, r, SURF) for t, r in zip(angles, inner)]],
             ['hair', 'hair', 'primary', 'hair'], [0, -.16, .02, -.16])
    p.face([p.vert(V(corner[0], SURF, corner[1]))] + [p.vert(V(*at(t, r, SURF))) for t, r in zip(angles, inner)],
           'hair', toward=Y)
    for t, r, s in ((.5, 1.46, .12), (1.1, .54, .10)):
        x, _, z = at(t, r, DIRT)
        _pebble(p, x, z, s, t * 3, base=DIRT)
    for x, z, h in ((-.70, .70, .30), (-.40, .82, .22), (-.82, .30, .26), (.80, -.80, .20)):
        _tuft(p, x, z, h)


def _path_fork(p):
    """The centred path along Z with a branch toward +X."""
    _block(p, 0, 0, 0, DIRT, 2, 2, 'primary', ao=-.06, cap_start=False)
    left = [-PATH_HALF - _wobble(z, .12, .05, .3) for z in ROWS]
    _surface(p, [[(-1, SURF, z) for z in ROWS], [(x, SURF, z) for x, z in zip(left, ROWS)],
                 [(x + .06, DIRT, z) for x, z in zip(left, ROWS)]], ['hair', 'hair'], [0, -.16])
    # Two rounded grass corners stand between the path and its branch.
    for sz in (-1, 1):
        corner = V(1, SURF, sz)
        arc = [V(1 - (1 - PATH_HALF) * sin(a), SURF, sz - sz * (1 - PATH_HALF) * cos(a))
               for a in (k * pi / 8 for k in range(5))]
        p.face([p.vert(corner)] + [p.vert(v) for v in arc], 'hair', toward=Y)
        for a, b in zip(arc, arc[1:]):
            mid = (a + b) / 2
            _quad(p, [(a.x, SURF, a.z), (b.x, SURF, b.z), (b.x, DIRT, b.z), (a.x, DIRT, a.z)], 'hair',
                  (mid.x - corner.x, 0, mid.z - corner.z), ao=-.16)
    for x, z, s, t in ((-.46, .55, .12, .7), (.52, .46, .10, 1.9)):
        _pebble(p, x, z, s, t, base=DIRT)
    for x, z, h in ((-.86, -.60, .26), (.88, .86, .22), (.86, -.88, .20)):
        _tuft(p, x, z, h)


def _setts_fade(p):
    """Full setts at -Z break up into the dirt of the centred path at +Z."""
    _block(p, 0, 0, 0, DIRT, 2, 2, 'primary', ao=-.06, cap_start=False)
    _setts(p, -1, 1, -1, -.30, 5, 2)
    for k, (x, z, t) in enumerate(((-.62, -.10, .3), (-.10, -.18, 1.1), (.40, -.05, .7), (.05, .25, 2.2),
                                   (.70, -.20, 1.6), (-.35, .45, .5))):
        with p.placed(Matrix.Translation((x, DIRT + .008, z)) @ Matrix.Rotation(t, 4, 'Y')):
            p.box((0, 0, 0), (.30, .04, .24), 'skin', bevel=.006, ao=.04 * (k % 3 - 1))
    rows = [-.30 + 1.30 * k / 3 for k in range(4)]

    def verge(z):
        u = (z + .30) / 1.30
        return .96 - (.96 - PATH_HALF) * u ** .7 + .06 * sin(pi * u)
    for side in (-1, 1):
        cols = [[(side * 1, SURF, z) for z in rows], [(side * verge(z), SURF, z) for z in rows],
                [(side * (verge(z) - .06), DIRT, z) for z in rows]]
        if side > 0:
            cols = cols[::-1]
        _surface(p, cols, ['hair', 'hair'], [0, -.16] if side < 0 else [-.16, 0])
    for x, z, h in ((-.86, .70, .26), (.88, .55, .22)):
        _tuft(p, x, z, h)


# ---- river -----------------------------------------------------------------------

# Cross-section offsets from the centre line: grass edge, bank top, waterline, bed.
BANK = (.86, .70, .46)


def _river_section(_width, wobble):
    top, mid, toe = (b + wobble for b in BANK)
    return [(-1.0, SURF), (-top, SURF), (-mid, .10), (-toe, .03), (toe, .03), (mid, .10), (top, SURF), (1.0, SURF)]


def _river(p, kind):
    _block(p, 0, 0, 0, .02, 2, 2, 'secondary', ao=-.10, cap_start=False)
    if kind == 'straight':
        rows = [-1, -.5, 0, .5, 1]
        left = [_wobble(z, .08, .05, .4) for z in rows]
        right = [_wobble(z, -.06, .07, 1.7) for z in rows]
        columns = [[(x * (1 if c < 4 else 1), y, z) for z, wl, wr in zip(rows, left, right)
                    for x, y in [_river_section(0, wl if c < 4 else wr)[c]]] for c in range(8)]
        _surface(p, columns, ['hair', 'primary', 'secondary', 'secondary', 'secondary', 'primary', 'hair'],
                 [0, -.04, -.10, -.14, -.10, -.04, 0])
        _surface(p, [[(-BANK[1] - w + .03, WATER, z) for z, w in zip(rows, left)],
                     [(BANK[1] + w - .03, WATER, z) for z, w in zip(rows, right)]], ['eye'])
        ripples = ((-.12, -.45, .40), (.18, .30, .34), (-.05, .78, .22))
        stones = ((-.80, -.30, .16, .4), (.78, .55, .14, 1.3), (-.72, .62, .12, 2.2), (.74, -.70, .10, .9))
        reeds = ((-.84, -.80), (.82, .10), (.86, -.20))
    else:
        corner = (1, -1)
        angles = [k * pi / 8 for k in range(5)]

        def at(t, r, y):
            return (corner[0] - r * cos(t), y, corner[1] + r * sin(t))
        outer_edge = []
        for t in angles:
            dx, dz = -cos(t), sin(t)
            reach = min(2 / max(abs(dx), 1e-9), 2 / max(abs(dz), 1e-9))
            outer_edge.append((corner[0] + dx * reach, SURF, corner[1] + dz * reach))
        # Water cuts the outer bank of the bend. The inner bank is a low gravel bar.
        bulge = [.12 * sin(2 * t) for t in angles]
        columns = [outer_edge] + [[at(t, 1 + BANK[k] + b, y) for t, b in zip(angles, bulge)]
                                  for k, y in ((0, SURF), (1, .10), (2, .03))]
        columns += [[at(t, 1 - BANK[k], y) for t in angles] for k, y in ((2, .03), (1, .10), (0, SURF))]
        _surface(p, columns, ['hair', 'primary', 'secondary', 'secondary', 'skin', 'skin'],
                 [0, -.04, -.10, -.14, .04, .08])
        p.face([p.vert(V(corner[0], SURF, corner[1]))] + [p.vert(V(*at(t, 1 - BANK[0], SURF))) for t in angles],
               'hair', toward=Y)
        _surface(p, [[at(t, 1 + BANK[1] + b - .03, WATER) for t, b in zip(angles, bulge)],
                     [at(t, 1 - BANK[1] + .03, WATER) for t in angles]], ['eye'])
        ripples = ((.12, -.52, .36), (.38, -.22, .30), (.64, -.07, .24))
        stones = [(*at(t, r, .10)[::2], s, t * 2) for t, r, s in ((.6, 2.0, .16), (1.0, 1.95, .12), (.35, .30, .12),
                                                                  (1.25, .32, .10))]
        reeds = [at(t, 1.82, 0)[::2] for t in (.30, .75, 1.30)]
    for x, z, s in ripples:
        _block(p, x, z, WATER, WATER + .004, s, .035, 'metal', ao=.10)
        _block(p, x + .10, z + .07, WATER, WATER + .004, s * .6, .03, 'metal', ao=.10)
    for x, z, s, t in stones:
        _pebble(p, x, z, s, t, base=.10)
    for x, z in reeds:
        for dx, dz, h in ((0, 0, .62), (.08, .05, .50), (-.06, .07, .44)):
            p.prism((x + dx, SURF - .02, z + dz), (x + dx * 1.4, SURF + h, z + dz * 1.4), .022, .010, 3, 'hair',
                    up=Z, cap_start=False)


# ---- arched bridge ----------------------------------------------------------------

BRIDGE_HALF = 2.5
DECK_X = (-2.5, -1.85, -1.25, -.75, -.38, 0)


def _deck(x):
    x = abs(x)
    if x >= 1.0:
        return SURF + (BRIDGE_HALF - x) * .46
    return SURF + 1.5 * .46 + (1 - x * x) * .17


def _bridge(p):
    spring, radius = .02, .75
    xs = list(DECK_X) + [-x for x in reversed(DECK_X[:-1])]

    def soffit(x):
        return spring + (radius * radius - x * x) ** .5 if abs(x) < radius else 0.0

    # The spandrels close the arch under the deck. Each slice is convex.
    for k, (a, b) in enumerate(zip(xs, xs[1:])):
        _section(p, [(a, soffit(a)), (b, soffit(b)), (b, _deck(b)), (a, _deck(a))], -1.0, 1.0, 'skin',
                 ao=.03 * (k % 3 - 1))
    # The arch ring stands proud of both faces.
    for k in range(5):
        a0, a1 = pi * k / 5, pi * (k + 1) / 5
        inner = [(radius * cos(t), spring + radius * sin(t)) for t in (a0, a1)]
        outer = [((radius + .20) * cos(t), spring + (radius + .20) * sin(t)) for t in (a0, a1)]
        for z0, z1 in ((-1.10, -.98), (.98, 1.10)):
            _section(p, [inner[0], inner[1], outer[1], outer[0]], z0, z1, 'primary', ao=.06 if k % 2 else -.04)
    # Parapets follow the deck and end on square piers.
    for z0, z1 in ((-1.0, -.82), (.82, 1.0)):
        for k, (a, b) in enumerate(zip(xs[::2], xs[2::2])):
            _section(p, [(a, _deck(a) - .05), (b, _deck(b) - .05), (b, _deck(b) + .55), (a, _deck(a) + .55)],
                     z0, z1, 'skin' if k % 2 else 'primary', ao=.04 * (k % 2))
        for x in (-2.36, 2.36):
            _block(p, x, (z0 + z1) / 2, 0, .92, .30, .28, 'primary', taper=.86, ao=.04)
    # Cutwaters part the stream on both sides of the arch.
    for x in (-.88, .88):
        for z, sign in ((-1.0, -1), (1.0, 1)):
            p.loft([[V(x - .16, y, z), V(x + .16, y, z), V(x, y, z + sign * .30)] for y in (0, .58)], 'primary',
                   cap_end=True, ao=-.04)
    # Moss holds the springing stones.
    for x, z in ((-.95, -1.0), (.97, 1.0)):
        p.plate(V(x, .30, z), V(0, 0, z), Y, .30, .22, .03, 'hair', shrink=.7)


# ---- terraces ---------------------------------------------------------------------

TOP = 1.14
FACE = -.30


def _wall_face(p, x0, x1, z, sign, bottom=SURF, top=TOP - .06):
    """Stone courses on a retaining face that looks toward `sign` along Z (or X when turned)."""
    rows = 3
    h = (top - bottom) / rows
    for r in range(rows):
        y = bottom + (r + .5) * h
        start = x0 - (.25 if r % 2 else 0)
        cursor, k = start, 0
        while cursor < x1 - .05:
            w = (.55, .42, .62, .48)[(k + r) % 4]
            a, b = max(cursor, x0), min(cursor + w, x1)
            if b - a > .12:
                p.plate(V((a + b) / 2, y, z), V(0, 0, sign), Y, b - a - .05, h - .05, .035,
                        'primary' if (k + r) % 3 == 0 else 'skin', shrink=.86, ao=.05 * ((k + r) % 3 - 1))
            cursor += w
            k += 1


def _coping(p, x0, x1, z):
    n = max(1, round((x1 - x0) / .5))
    step = (x1 - x0) / n
    for k in range(n):
        _block(p, x0 + (k + .5) * step, z, TOP - .07, TOP + .02, step - .03, .22, 'primary', bevel=.01,
               ao=.04 * (k % 2))


def _terrace(p, kind):
    if kind == 'straight':
        _block(p, 0, -.65, 0, SURF, 2, .70, 'hair', cap_start=False)
        _block(p, 0, .35, 0, TOP - .04, 2, 1.30, 'skin', cap_start=False)
        _block(p, 0, .40, TOP - .04, TOP, 2, 1.20, 'hair')
        _wall_face(p, -1, 1, FACE, -1)
        _coping(p, -1, 1, FACE + .08)
        for x, z, h in ((-.70, -.80, .26), (.40, -.75, .22), (-.20, .70, .28)):
            _tuft(p, x, z, h, base=SURF if z < 0 else TOP)
    elif kind == 'outer':
        # The upper ground keeps the -X/+Z quadrant. Its faces look toward -Z and +X.
        edge = -FACE
        _block(p, 0, -.65, 0, SURF, 2, .70, 'hair', cap_start=False)
        _block(p, (edge + 1) / 2, .35, 0, SURF, 1 - edge, 1.30, 'hair', cap_start=False)
        _block(p, (edge - 1) / 2, .35, 0, TOP - .04, 1 + edge, 1.30, 'skin', cap_start=False)
        _block(p, (edge - .1 - 1) / 2, .40, TOP - .04, TOP, 1 + edge - .1, 1.20, 'hair')
        _wall_face(p, -1, edge, FACE, -1)
        with _turned(p, -pi / 2, edge, 0, .35):
            _wall_face(p, -.65, .65, 0, -1)
        _coping(p, -1, edge, FACE + .08)
        with _turned(p, -pi / 2, edge - .08, 0, .35):
            _coping(p, -.41, .65, 0)
        for x, z, h in ((.70, .60, .26), (.60, -.80, .22), (-.50, .60, .24)):
            _tuft(p, x, z, h, base=TOP if x < 0 and z > 0 else SURF)
    elif kind == 'inner':
        # The low ground keeps the +X/-Z quadrant. Its faces look toward -Z and +X.
        edge = -FACE
        _block(p, (edge + 1) / 2, -.65, 0, SURF, 1 - edge, .70, 'hair', cap_start=False)
        _block(p, 0, .35, 0, TOP - .04, 2, 1.30, 'skin', cap_start=False)
        _block(p, (edge - 1) / 2, -.65, 0, TOP - .04, 1 + edge, .70, 'skin', cap_start=False)
        _block(p, 0, .40, TOP - .04, TOP, 2, 1.20, 'hair')
        _block(p, (edge - .1 - 1) / 2, -.60, TOP - .04, TOP, 1 + edge - .1, .80, 'hair')
        _wall_face(p, edge, 1, FACE, -1)
        with _turned(p, -pi / 2, edge, 0, -.65):
            _wall_face(p, -.35, .35, 0, -1)
        _coping(p, edge - .08, 1, FACE + .08)
        with _turned(p, -pi / 2, edge - .08, 0, -.65):
            _coping(p, -.35, .30, 0)
        for x, z, h in ((-.60, -.60, .26), (.70, .60, .22), (.70, -.70, .24)):
            _tuft(p, x, z, h, base=SURF if x > 0 and z < 0 else TOP)
    else:
        # Five risers climb a cut through the terrace between two cheeks.
        half = .62
        _block(p, 0, -.65, 0, SURF, 2, .70, 'hair', cap_start=False)
        for side in (-1, 1):
            cx = side * (1 + half) / 2
            _block(p, cx, .35, 0, TOP - .04, 1 - half, 1.30, 'skin', cap_start=False)
            _block(p, cx, .40, TOP - .04, TOP, 1 - half, 1.20, 'hair')
            _wall_face(p, *sorted((side * half, side * 1.0)), FACE, -1)
            _coping(p, *sorted((side * half, side * 1.0)), FACE + .08)
        # The first riser is 0.18 m so that it also rises less than 0.21 m from path dirt.
        for k in range(5):
            z0 = -.95 + .30 * k
            top = SURF + .18 + .205 * k
            _block(p, 0, z0 + .15, 0, top, 2 * half, .30, 'skin' if k % 2 else 'primary',
                   ao=.03 * k)
        _block(p, 0, (.55 + 1) / 2, 0, TOP, 2 * half, .45, 'skin', cap_start=False)
        for side in (-1, 1):
            x = side * (half + .07)
            _wedge(p, [(x - .07, SURF + .30, -.95), (x + .07, SURF + .30, -.95), (x + .07, TOP + .10, FACE),
                       (x - .07, TOP + .10, FACE)], 'primary')


# ---- farm buildings -----------------------------------------------------------------

def _shutter_window(p, x, y, z, w, h, toward):
    """A window with shutters on a wall face that looks toward `toward` (-1 or +1 along Z)."""
    _block(p, x, z, y, y + h, w, .06, 'eye', ao=.12)
    _block(p, x, z + toward * .02, y - .08, y, w + .16, .10, 'primary')
    for side in (-1, 1):
        _block(p, x + side * (w / 2 + .14), z + toward * .02, y, y + h, .24, .04, 'primary', ao=.04)


def _farmhouse(p):
    # A limewashed long house on a fieldstone plinth under a deep hipped thatch.
    w, d, wall = 6.0, 3.6, 2.30
    _block(p, 0, 0, 0, .60, w + .12, d + .12, 'hair', bevel=.02, ao=-.06)
    _block(p, 0, 0, .60, wall, w, d, 'skin')
    for sx in (-1, 1):
        for sz in (-1, 1):
            for k, (low, high) in enumerate(((.60, 1.10), (1.10, 1.55), (1.55, 2.00))):
                lx, lz = (.50, .30) if k % 2 == 0 else (.30, .50)
                _block(p, sx * (w / 2 - lx / 2 + .03), sz * (d / 2 - lz / 2 + .03), low, high - .04, lx, lz, 'hair',
                       ao=.04 * k)
    _block(p, 0, 0, wall - .14, wall, w + .08, d + .08, 'primary')
    # The door has a plank hood. Shuttered lights flank it.
    _block(p, -.55, -d / 2 - .02, .60, 2.00, 1.10, .10, 'primary')
    _block(p, -.55, -d / 2 - .04, .60, 1.94, .86, .06, 'secondary')
    for y in (.95, 1.55):
        _block(p, -.55, -d / 2 - .08, y, y + .08, .80, .03, 'primary')
    _block(p, -.55, -d / 2 - .30, 2.04, 2.12, 1.40, .60, 'primary')
    for x in (-1.0, -.10):
        _beam(p, (x, 1.80, -d / 2 - .02), (x, 2.04, -d / 2 - .52), .03)
    _block(p, -.55, -d / 2 - .25, .44, .60, 1.20, .50, 'hair')
    for x in (-2.15, 1.30):
        _shutter_window(p, x, 1.15, -d / 2 - .01, .62, .62, -1)
    _shutter_window(p, .40, 1.15, d / 2 + .01, .62, .62, 1)
    # The deep thatch hips over all four walls and rolls at the ridge.
    _block(p, 0, 0, wall - .10, wall + .18, w + .90, d + .90, 'accent', ao=-.12)
    _block(p, 0, 0, wall + .18, wall + 2.20, w + .80, d + .80, 'accent', taper=(.52, .14), ao=.04)
    p.prism((-1.70, wall + 2.24, 0), (1.70, wall + 2.24, 0), .20, .20, 6, 'accent', up=Y, ao=.12)
    for x in (-1.0, 0, 1.0):
        p.prism((x, wall + 2.24, -.24), (x, wall + 2.24, .24), .03, .03, 4, 'secondary', up=Y)
    # The stack rises through the thatch at the +X end.
    _block(p, 2.15, .30, 1.40, wall + 2.75, .62, .62, 'hair', ao=-.02)
    _block(p, 2.15, .30, wall + 2.75, wall + 2.88, .74, .74, 'hair', ao=.08)
    p.prism((2.15, wall + 2.88, .30), (2.15, wall + 3.10, .30), .10, .08, 6, 'secondary', up=Z)
    # A bench and a water butt stand by the door.
    _block(p, 1.30, -d / 2 - .30, .40, .46, 1.10, .32, 'primary')
    for x in (.85, 1.75):
        _block(p, x, -d / 2 - .30, 0, .40, .10, .28, 'secondary')
    p.lathe([(.26, 0), (.30, .40), (.27, .78)], 7, 'primary', center=(-2.80, 0, -d / 2 - .32), cap_end=True,
            ao=-.04)


def _barn(p):
    # A boarded barn on a stone footing. Big doors face -Z. The hay loft opens at +X.
    w, d, wall, rise = 7.0, 4.4, 2.70, 2.10
    _block(p, 0, 0, 0, .45, w + .10, d + .10, 'hair', ao=-.06)
    _block(p, 0, 0, .45, wall, w, d, 'skin')
    for k in range(9):
        x = -w / 2 + .35 + k * (w - .70) / 8
        if abs(x) < 1.35:
            continue
        for z in (-d / 2 - .02, d / 2 + .02):
            _block(p, x, z, .45, wall - .10, .10, .05, 'primary', ao=.04)
    _block(p, 0, 0, wall - .14, wall, w + .10, d + .10, 'secondary')
    # Double doors stand half open on the yard.
    _block(p, 0, -d / 2 - .02, .45, 2.65, 2.60, .08, 'eye', ao=.16)
    for sign in (-1, 1):
        with _turned(p, -sign * .55, sign * 1.30, 0, -d / 2 - .06):
            _block(p, -sign * .62, 0, .48, 2.50, 1.24, .08, 'primary')
            _beam(p, (-sign * 1.18, .62, -.06), (-sign * .08, 2.34, -.06), .045, 'secondary')
            for y in (.70, 2.20):
                _block(p, -sign * .62, -.06, y, y + .10, 1.18, .04, 'secondary')
    # Gables close the roof at both ends.
    for x in (-w / 2, w / 2):
        with _turned(p, pi / 2, x, 0, 0):
            _section(p, [(-d / 2 - .05, wall), (d / 2 + .05, wall), (0, wall + rise)], -.06, .06, 'skin')
    with _turned(p, pi / 2, w / 2 + .04, 0, 0):
        _section(p, [(-.50, wall + .10), (.50, wall + .10), (.50, wall + 1.05), (-.50, wall + 1.05)], -.05, .05,
                 'eye', ao=.14)
        _section(p, [(-.42, wall + .10), (.42, wall + .10), (.30, wall + .52), (-.30, wall + .52)], -.12, .10,
                 'accent', ao=.06)
    # Shingles lap in courses down both slopes.
    hw = d / 2 + .40
    for side in (-1, 1):
        a0, b0 = V(-w / 2 - .30, wall - .24, side * hw), V(w / 2 + .30, wall - .24, side * hw)
        a1, b1 = V(-w / 2 - .30, wall + rise, 0), V(w / 2 + .30, wall + rise, 0)
        _slab(p, [a0, b0, b1, a1], .14, 'eye', ao=-.02)
        _courses(p, a0, b0, a1, b1, count=3)
    p.prism((-w / 2 - .32, wall + rise + .04, 0), (w / 2 + .32, wall + rise + .04, 0), .10, .10, 4, 'primary', up=Y)
    # A water trough and a bale wait by the door.
    _block(p, 2.40, -d / 2 - .45, 0, .48, 1.30, .46, 'primary')
    _block(p, 2.40, -d / 2 - .45, .40, .49, 1.10, .30, 'metal', ao=.14)
    _block(p, -2.30, -d / 2 - .55, 0, .48, .90, .56, 'accent', bevel=.03, ao=.04)


def _couples(p, foot_x, foot_y, head_x, head_y):
    """Two tie beams on the wall plates, each with a pair of rafters and a king post."""
    for z in (-.35, .35):
        _block(p, 0, z, 0, .14, 2 * foot_x + .10, .14, 'secondary')
        for side in (-1, 1):
            p.prism((side * foot_x, foot_y, z), (side * head_x, head_y, z), .045, .045, 4, 'secondary', up=Z)
        _block(p, 0, z, .14, head_y, .10, .10, 'secondary')
    _block(p, 0, 0, head_y - .10, head_y, 2 * head_x, .80, 'primary')


def _bay_roof(p, kind):
    """A hipped roof for the 4 x 4 house bay. It sits on the 2.40 m wall plate."""
    if kind == 'thatch':
        # A hollow thatch: the room below sees its underside, the couples and the tie beams.
        _block(p, 0, 0, 0, .20, 4.70, 4.70, 'accent', ao=-.12, cap_start=False, cap_end=False, two_sided=True,
               thickness=.30, inner_region='secondary')
        _block(p, 0, 0, .20, 2.12, 4.60, 4.60, 'accent', taper=(.36, .10), ao=.04, cap_start=False, two_sided=True,
               thickness=.12, inner_region='primary', inner_ao=-.10)
        _couples(p, 1.78, .14, .74, 1.86)
        p.prism((-.85, 2.14, 0), (.85, 2.14, 0), .17, .17, 6, 'accent', up=Y, ao=.12)
        for x in (-.55, .55):
            p.prism((x, 2.14, -.20), (x, 2.14, .20), .03, .03, 4, 'secondary', up=Y)
        # An eyebrow dormer lifts the thatch over a small front light.
        p.lathe([(.55, 0), (.55, .16)], 6, 'accent', center=(.55, .86, -1.55), scale_z=.6, phase=0,
                cap_start=True, tip_end=V(.55, 1.30, -1.70), ao=.08)
        _block(p, .55, -1.72, .78, 1.05, .50, .05, 'eye', ao=.14)
        _block(p, .55, -1.70, .74, .78, .60, .08, 'primary')
    else:
        rise, t = 1.75, .14
        e = [V(-2.30, t, -2.30), V(2.30, t, -2.30), V(2.30, t, 2.30), V(-2.30, t, 2.30)]
        r = [V(-.70, rise, 0), V(.70, rise, 0)]
        for outline in ([e[0], e[1], r[1], r[0]], [e[2], e[3], r[0], r[1]], [e[3], e[0], r[0]], [e[1], e[2], r[1]]):
            _slab(p, outline, t, 'eye', ao=-.02)
        _courses(p, e[0], e[1], r[0], r[1], count=3)
        _courses(p, e[2], e[3], r[1], r[0], count=3)
        p.prism((-.72, rise + .02, 0), (.72, rise + .02, 0), .08, .08, 4, 'primary', up=Y)
        _couples(p, 1.78, .40, .70, 1.28)
        # A gabled dormer lights the front slope.
        dz, top = -1.45, 1.05

        def slope(z):
            return t + (rise - t) * (z + 2.30) / 2.30
        _block(p, 0, (dz - .70) / 2, slope(dz) - .25, top, 1.0, -.70 - dz, 'skin')
        _block(p, 0, dz - .02, slope(dz) + .05, top - .12, .50, .04, 'eye', ao=.12)
        _block(p, 0, dz - .04, slope(dz) - .02, slope(dz) + .05, .66, .08, 'primary')
        for side in (-1, 1):
            _slab(p, [(side * .64, top - .04, dz - .18), (0, top + .40, dz - .18), (0, top + .40, -.70),
                      (side * .64, top - .04, -.70)], .07, 'eye')
        with _turned(p, 0, 0, 0, dz - .02):
            _section(p, [(-.50, top), (.50, top), (0, top + .37)], -.03, .03, 'skin')
    # A short stack keeps both roofs warm.
    _block(p, -1.10, .70, .50 if kind == 'thatch' else .60, 2.30, .50, .46, 'hair', ao=-.02)
    _block(p, -1.10, .70, 2.30, 2.42, .60, .56, 'hair', ao=.08)


# ---- fields ------------------------------------------------------------------------

def _crops(p, kind):
    _block(p, 0, 0, 0, .10, 2, 2, 'secondary', ao=-.08, cap_start=False)
    for k in range(4):
        x = -.75 + k * .50
        _block(p, x, 0, .10, SURF, .38, 1.96, 'primary', bevel=.012, ao=.03 * (k % 2))
    if kind == 'wheat':
        # Each ridge carries staggered bundles of stalks with ragged ears at different heights.
        for k in range(4):
            x = -.75 + k * .50
            for j in range(5):
                z = -.78 + j * .39 + (.10 if k % 2 else -.04)
                h = .62 + craft.jit(k * 5 + j, .10)
                craft.sheaf(p, x + craft.jit(k * 7 + j, .07), z, SURF - .02, h, k * 5 + j + 1, spread=.15)
    else:
        for k in range(4):
            x = -.75 + k * .50
            for j in range(4):
                z = -.72 + j * .48 + .06 * (k % 2)
                region = 'hair' if (k + j) % 3 else 'accent'
                p.lathe([(.10, SURF), (.18, SURF + .10)], 5, region, center=(x, 0, z), phase=k + j,
                        cap_start=False, tip_end=V(x, SURF + .26, z), ao=.04 * ((k + j) % 2))


def _haystack(p):
    p.lathe([(.95, 0), (1.10, .55), (.98, 1.45), (.55, 2.20)], 8, 'accent', cap_start=False,
            tip_end=V(0, 2.62, 0), band_ao=[-.08, .04, .10], ao=.04)
    for y, r in ((.95, 1.08), (1.75, .78)):
        p.lathe([(r + .015, y), (r + .015, y + .06)], 8, 'secondary', ao=-.04)
    p.prism((0, 2.40, 0), (.04, 3.10, .02), .045, .035, 4, 'secondary', up=Z)
    for x, z, t in ((1.05, .40, .4), (-.80, .85, 1.2), (.20, -1.15, 2.0)):
        with p.placed(Matrix.Translation((x, .05, z)) @ Matrix.Rotation(t, 4, 'Y')):
            p.box((0, 0, 0), (.50, .10, .30), 'accent', taper=.6, ao=.08)


def _field_gate(p):
    for x in (-1.0, 1.0):
        _block(p, x, 0, 0, 1.25, .18, .18, 'secondary', bevel=.01)
        _block(p, x, 0, 1.25, 1.32, .22, .22, 'primary')
    # The five-bar gate stands open toward +Z.
    with _turned(p, -1.25, -.90, 0, 0):
        for y in (.30, .52, .74, .96, 1.18):
            _block(p, .88, 0, y, y + .07, 1.76, .05, 'primary', ao=.03)
        for x in (0.02, 1.72):
            _block(p, x, 0, .22, 1.28, .10, .07, 'secondary')
        _beam(p, (.10, .30, .03), (1.64, 1.22, .03), .03)


def _drystone(p):
    # Two faces of coursed field stone with a row of on-edge copes.
    _block(p, 0, 0, 0, .95, 2.0, .52, 'skin', taper=(1, .70), ao=-.04)
    for side in (-1, 1):
        for r, (y, h) in enumerate(((.20, .26), (.50, .24))):
            cursor, k = -1.0 + (.20 if r % 2 else 0), 0
            while cursor < .95:
                w = (.42, .36, .50, .30)[(k + r + (side > 0)) % 4]
                a, b = max(cursor, -1.0), min(cursor + w, 1.0)
                if b - a > .12:
                    depth = .26 - (y / .95) * .08
                    p.plate(V((a + b) / 2, y, side * depth), V(0, 0, side), Y, b - a - .04, h - .04,
                            .03, 'primary' if (k + r) % 3 == 0 else 'skin', shrink=.80, ao=.05 * ((k + r) % 3 - 1))
                cursor += w
                k += 1
    for k in range(7):
        x = -.86 + k * .287
        with p.placed(Matrix.Translation((x, 1.05, 0)) @ Matrix.Rotation(.14 * ((k % 3) - 1), 4, 'Z')):
            p.box((0, 0, 0), (.16, .22, .34), 'primary' if k % 2 else 'skin', ao=.06)
    p.plate(V(.55, .955, 0), Y, Z, .40, .30, .03, 'hair', shrink=.7)


# ---- stair tower ---------------------------------------------------------------------

STAIR_N = 10
STAIR_OUT = 2.0
STAIR_IN = 1.55
NEWEL = .75
FLOOR = .02
TOWER_DECK = FLOOR + 2.40
TREAD_RISE = .20
TREAD_TURN = pi / 6
TREAD_START = 285 * pi / 180
DOOR_CELL = 7  # The cell between 252 and 288 degrees looks toward -Z.
LINTEL = 2.20
PARAPET = 3.36


def _ring(r, y, n=STAIR_N):
    return [V(r * cos(k * tau / n), y, r * sin(k * tau / n)) for k in range(n)]


def _cell(k, n=STAIR_N):
    return k * tau / n, (k + 1) * tau / n


def _sector(p, r0, r1, a0, a1, bottom, top, region, ao=0.0):
    """A ring sector between two radii and two plan angles."""
    mid = (a0 + a1) / 2
    points = [(r0, a0), (r1, a0), (r1, mid), (r1, a1), (r0, a1)]
    rings = [[V(r * cos(a), y, r * sin(a)) for r, a in points] for y in (bottom, top)]
    p.loft(rings, region, cap_start=True, cap_end=True, ao=ao)


def _inner_wall(p, r, levels, skip):
    """The inner face of the drum. Each quad looks toward the axis."""
    for row, (y0, y1) in enumerate(zip(levels, levels[1:])):
        for k in range(STAIR_N):
            if (row, k) in skip:
                continue
            a0, a1 = _cell(k)
            mid = (a0 + a1) / 2
            _quad(p, [(r * cos(a0), y0, r * sin(a0)), (r * cos(a1), y0, r * sin(a1)),
                      (r * cos(a1), y1, r * sin(a1)), (r * cos(a0), y1, r * sin(a0))], 'skin',
                  (-cos(mid), 0, -sin(mid)), ao=-.08 if row == 0 else .02)


def _stair_tower(p):
    n = STAIR_N
    # Outer face: a battered plinth, the wall, a corbelled machicolation band and the parapet.
    outer = [(2.15, 0), (STAIR_OUT, .70), (STAIR_OUT, LINTEL), (STAIR_OUT, 2.62), (2.22, 2.90), (2.22, PARAPET)]
    p.loft([_ring(r, y) for r, y in outer], 'skin',
           band_regions=['primary', 'skin', 'skin', 'primary', 'skin'], band_ao=[-.08, 0, .02, -.10, .04],
           omitted_cells=((0, DOOR_CELL), (1, DOOR_CELL)))
    _inner_wall(p, STAIR_IN, [FLOOR, LINTEL, PARAPET], {(0, DOOR_CELL)})
    p.loft([_ring(2.22, PARAPET), _ring(STAIR_IN, PARAPET)], 'skin', toward=Y, ao=.06)
    p.face([p.vert(v) for v in _ring(STAIR_IN, FLOOR)], 'primary', toward=Y, ao=-.04)
    # The door passage cuts the wall below the lintel.
    a0, a1 = _cell(DOOR_CELL)
    for a, sign in ((a0, 1), (a1, -1)):
        _quad(p, [(2.15 * cos(a), 0, 2.15 * sin(a)), (STAIR_IN * cos(a), 0, STAIR_IN * sin(a)),
                  (STAIR_IN * cos(a), LINTEL, STAIR_IN * sin(a)), (STAIR_OUT * cos(a), LINTEL, STAIR_OUT * sin(a))],
              'primary', (-sin(a) * sign, 0, cos(a) * sign))
    _quad(p, [(STAIR_OUT * cos(a0), LINTEL, STAIR_OUT * sin(a0)), (STAIR_OUT * cos(a1), LINTEL, STAIR_OUT * sin(a1)),
              (STAIR_IN * cos(a1), LINTEL, STAIR_IN * sin(a1)), (STAIR_IN * cos(a0), LINTEL, STAIR_IN * sin(a0))],
          'primary', (0, -1, 0))
    _quad(p, [(STAIR_IN * cos(a0), FLOOR, STAIR_IN * sin(a0)), (STAIR_IN * cos(a1), FLOOR, STAIR_IN * sin(a1)),
              (2.15 * cos(a1), FLOOR, 2.15 * sin(a1)), (2.15 * cos(a0), FLOOR, 2.15 * sin(a0))], 'primary', (0, 1, 0))
    # Twelve treads spring from the wall around an open well.
    for k in range(12):
        a = TREAD_START + k * TREAD_TURN
        top = FLOOR + TREAD_RISE * (k + 1)
        _sector(p, NEWEL, STAIR_IN + .02, a, a + TREAD_TURN, top - .16, top, 'skin' if k % 2 else 'primary',
                ao=.03 * (k % 3))
    # The deck covers the centre on a pier, and the landing beside the top tread.
    p.lathe([(.26, 0), (.22, TOWER_DECK - .14)], 6, 'primary', ao=-.04)
    p.lathe([(NEWEL, TOWER_DECK - .14), (NEWEL, TOWER_DECK)], n, 'skin', phase=0, cap_start=True, cap_end=True,
            ao=.04)
    _sector(p, NEWEL, STAIR_IN + .02, TREAD_START, TREAD_START + 2 * TREAD_TURN, TOWER_DECK - .14, TOWER_DECK, 'skin',
            ao=.04)
    # Merlons stand on the parapet between wide embrasures.
    for k in range(0, n, 2):
        a = (k + .5) * tau / n
        with _turned(p, pi / 2 - a, 0, 0, 0):
            _block(p, 0, (STAIR_IN + 2.22) / 2 - .02, PARAPET, PARAPET + .50, .78, 2.22 - STAIR_IN - .06, 'skin',
                   ao=.06, cap_end=False)
            # A weathered coping and a loop dress each merlon.
            _block(p, 0, (STAIR_IN + 2.22) / 2 - .02, PARAPET + .50, PARAPET + .70, .88, 2.22 - STAIR_IN + .06,
                   'primary', ao=.08, cap_start=False, taper=(.92, .22))
            _block(p, 0, 2.22 * cos(pi / n) - .02, PARAPET + .10, PARAPET + .42, .08, .05, 'eye', ao=.14)
    # Three loops light the stair.
    face = STAIR_OUT * cos(pi / n)
    for k, y in ((0, 1.10), (2, 1.70), (4, 1.30)):
        with _turned(p, pi / 2 - (k + .5) * tau / n, 0, 0, 0):
            _block(p, 0, face + .01, y, y + .70, .12, .05, 'eye', ao=.14)
    # A wall lamp burns beside the door.
    inner = STAIR_IN * cos(pi / n)
    with _turned(p, pi / 2 - 6.5 * tau / n, 0, 0, 0):
        _block(p, 0, inner - .03, 1.55, 1.85, .10, .05, 'metal')
        p.lathe([(.035, 1.80)], 4, 'accent', center=(0, 0, inner - .12), tip_end=V(0, 1.98, inner - .12), ao=.26)


# ---- windmill -----------------------------------------------------------------------

HUB = (0, 7.0, -1.62)


def prop_medieval_env_country_windmill(part):
    contract = make_contract(['tower', 'sails'], {'tower': None, 'sails': 'tower'},
                             {'tower': [0, 0, 0], 'sails': list(HUB)})
    p = part
    with part.skinned(pk.rigid(tower=1.0)):
        # A tapered stone tower with a string course and a turning cap.
        p.lathe([(1.95, 0), (1.80, .55), (1.42, 6.50)], 8, 'skin', cap_start=False,
                band_regions=['primary', 'skin'], band_ao=[-.08, 0])
        p.lathe([(1.66, 3.20), (1.72, 3.30), (1.66, 3.40)], 8, 'primary', ao=.04)
        p.lathe([(1.58, 6.40), (1.58, 6.82), (1.30, 7.40)], 8, 'eye', cap_start=True, tip_end=V(0, 8.30, 0),
                band_ao=[-.06, .02], ao=.06)
        _block(p, 0, -1.30, 6.60, 7.30, .70, .60, 'eye')
        p.prism((0, 7.0, -1.10), (0, 7.0, -1.58), .14, .12, 6, 'secondary', up=Y)
        # The door, a light above it and a tail pole behind the cap.
        with _turned(p, pi, 0, 0, 0):
            _block(p, 0, 1.82, 0, 1.95, 1.00, .12, 'primary')
            _block(p, 0, 1.86, 0, 1.86, .80, .06, 'secondary')
            _block(p, 0, 1.62, 3.70, 4.40, .34, .30, 'eye', ao=.14)
            _block(p, 0, 1.64, 3.62, 3.70, .48, .30, 'primary')
        _beam(p, (0, 6.70, 1.40), (0, 1.40, 1.92), .07)
        _block(p, 0, 1.80, 1.20, 1.50, .30, .20, 'secondary')
        for x, z, t in ((1.70, .80, .3), (-1.60, 1.10, 1.4), (1.20, -1.55, 2.2)):
            with p.placed(Matrix.Translation((x, .12, z)) @ Matrix.Rotation(t, 4, 'Y')):
                p.box((0, 0, 0), (.40, .24, .30), 'hair', taper=.7, ao=.04)
    with part.skinned(pk.rigid(sails=1.0)):
        hx, hy, hz = HUB
        p.prism((hx, hy, hz + .10), (hx, hy, hz - .16), .22, .22, 8, 'secondary', up=Y)
        for k in range(4):
            angle = pi / 4 + k * pi / 2
            with p.placed(Matrix.Translation((hx, hy, hz - .06)) @ Matrix.Rotation(angle, 4, 'Z')):
                # Local +Y runs out along the sail stock.
                p.box((0, 2.05, 0), (.14, 4.10, .10), 'primary', ao=-.02)
                p.box((.36, 2.45, .02), (.62, 3.00, .03), 'accent', ao=.06)
                for y in (1.00, 3.95):
                    p.box((.36, y, -.03), (.72, .06, .05), 'primary')
                p.box((.68, 2.45, -.02), (.05, 3.00, .05), 'primary')
    return contract


def _windmill_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 6.0, 24, lambda u, _t: {
            'sails': {'rot': (0.0, 0.0, u * tau)},
        }),
    ]


ENVIRONMENT_PROPS = (
    *_family(_meadow, [(f'country_meadow_{k}', label, k) for k, label in (
        ('worn', 'Trodden Meadow Patch'), ('tufts', 'Long Grass Meadow'), ('stones', 'Stony Meadow'))]),
    *_family(_path, [('country_path', 'Rutted Field Path', 'centre'), ('country_path_edge', 'Field Path Half', 'edge')]),
    *_family(_path_bend, [('country_path_bend', 'Field Path Bend')]),
    *_family(_path_fork, [('country_path_fork', 'Field Path Fork')]),
    *_family(_setts_fade, [('country_setts_fade', 'Setts to Dirt Fade')]),
    *_family(_river, [('country_river', 'Meadow River', 'straight'), ('country_river_bend', 'Meadow River Bend', 'bend')]),
    *_family(_bridge, [('country_bridge', 'Arched Stone Bridge')]),
    *_family(_terrace, [(f'country_terrace{s}', label, k) for s, label, k in (
        ('', 'Dry Stone Terrace', 'straight'), ('_outer', 'Terrace Outer Corner', 'outer'),
        ('_inner', 'Terrace Inner Corner', 'inner'), ('_stair', 'Terrace Stair Cut', 'stair'))]),
    *_family(_farmhouse, [('country_farmhouse', 'Thatched Farmhouse')]),
    *_family(_barn, [('country_barn', 'Boarded Barn and Hay Loft')]),
    *_family(_bay_roof, [('country_roof_thatch', 'Thatched Bay Roof with Eyebrow', 'thatch'),
                         ('country_roof_shingle', 'Shingled Bay Roof with Dormer', 'shingle')]),
    *_family(_crops, [('country_crops_wheat', 'Wheat Plot', 'wheat'), ('country_crops_veg', 'Cabbage Plot', 'veg')]),
    *_family(_haystack, [('country_haystack', 'Field Haystack')]),
    *_family(_field_gate, [('country_gate', 'Open Field Gate')]),
    *_family(_drystone, [('country_drystone', 'Dry Stone Field Wall')]),
    *_family(_stair_tower, [('castle_stair_tower', 'Spiral Stair Tower')]),
)

ANIMATED_PROPS = (
    (prop_medieval_env_country_windmill, _windmill_clips, 'Stone Tower Windmill'),
)
