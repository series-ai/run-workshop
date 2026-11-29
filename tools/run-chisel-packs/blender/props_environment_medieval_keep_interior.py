"""Room finish, the two-storey keep, the hillside terrace kit and the horizon ring.

All dimensions are in metres. Y is up. Every module starts at local Y=0.

Room finish stands against a wall whose room side looks toward -Z. The back
of each piece is at local Z=0.
- A wall lining is 3.40 m long and 2.30 m tall. It fits between the side
  walls of a 4 m house bay. Put it on the floor against the inner face.
- The carved hearth is 1.90 m wide and 2.15 m tall. It fits under the
  keep vault at a wall centre.
- The window embrasure frames a glazed round-headed light on the inner
  face of a thick wall. Its sill is at local Y=0.38.

The keep interior fits the 4 x 4 bays of the keep. Place each bay at the
keep base. The vault bays carry the hall floor. Its boards are at 2.72,
on the string course of the keep walls.
- The vault springs at 1.45 from a quarter pier in each corner. Four bays
  share a 0.64 m pier at an inner corner.
- The stair bay has its back wall at local Z=+1.30. Fourteen risers of
  0.194 m climb toward +X along that wall. The first riser is at
  x = -1.85. The top step meets the hall floor at x = +1.45. The open
  well beside the stair runs from z = +0.20 to the wall.

The terrace kit steps a hillside in 2.00 m levels on a 4 m grid. Put the
first level on the meadow at 0.14.
- A terrace platform is 4 x 4 with its paving at 2.00. Stack a second
  platform on the first for the next level.
- A terrace wall stands in front of a platform edge. Its face looks
  toward -Z, its back is at Z=0 and its walk side is at +Z. The parapet
  of the gate wall opens 1.70 m at the centre.
- The terrace stair climbs toward +Z in ten risers of 0.20 m. Its top
  tread meets the platform paving at Z=0. Put it in front of a gate wall.
- The cart ramp climbs 2.00 m toward +X over 8 m against a wall face at
  Z=0. Its top meets a platform whose -X edge is at x = +4.
- A crag face retains one level like a terrace wall. Both ends of a face
  share one profile, so faces join in a row. The corner closes the -X end.

Horizon pieces are 12 m long along X. Their near foot is at Z=-6 and
looks toward the layout. Put the near foot on the layout edge. The crest
is 6 m outside the edge. Their ends share one profile, so pieces join in
a row every 12 m.
"""

from math import cos, pi, sin, sqrt

from mathutils import Matrix
from polykit import V, Y, Z
from props_environment_medieval import _beam, _block, _family, _wedge
from props_environment_medieval_finish import _section
from props_environment_medieval_keep import _turned


# ---- shared helpers ----------------------------------------------------------

def _candle(p, x, y, z, height=.16):
    """A wax candle with a flame. The flame is the emissive accent."""
    p.lathe([(.024, y), (.022, y + height)], 5, 'skin', center=(x, 0, z), cap_start=True, cap_end=True)
    p.lathe([(.022, y + height)], 4, 'accent', center=(x, 0, z), tip_end=V(x, y + height + .10, z), ao=.24)


def _quads(p, rows, region, toward_of, ao=0.0):
    """Faces between two or more rows of points. `toward_of(centroid)` gives the visible side."""
    for r in range(len(rows) - 1):
        a, b = rows[r], rows[r + 1]
        for i in range(len(a) - 1):
            quad = [a[i], a[i + 1], b[i + 1], b[i]]
            unique = []
            for point in quad:
                if all((point - other).length > 1e-5 for other in unique):
                    unique.append(point)
            if len(unique) < 3:
                continue
            centre = sum(unique, V(0, 0, 0)) / len(unique)
            p.face([p.vert(point) for point in unique], region, ao=ao, toward=toward_of(centre))


def _turn(k, point):
    """Rotate a point by k quarter turns about +Y."""
    x, y, z = point
    for _ in range(k % 4):
        x, z = z, -x
    return V(x, y, z)


# ---- room finish -------------------------------------------------------------

LINING = 3.40
LINING_H = 2.30


def _lining_frame(p, bands=((-1.70, -.06), (.06, 1.70))):
    """Oak wainscot, raised panels, posts and rails on a wall face at Z=0."""
    half = LINING / 2
    _block(p, 0, -.015, 0, .96, LINING, .03, 'primary', ao=-.06)
    for a, b in bands:
        for k in range(2):
            w = (b - a) / 2
            cx = a + w * (k + .5)
            p.plate(V(cx, .52, -.03), -Z, Y, w - .14, .62, .025, 'primary', shrink=.86, ao=.06)
    _block(p, 0, -.035, 0, .12, LINING, .07, 'secondary', ao=-.10)
    _block(p, 0, -.04, .92, 1.00, LINING + .02, .08, 'secondary', ao=.04)
    for x in (-half + .07, 0, half - .07):
        _block(p, x, -.03, 1.00, LINING_H - .10, .14, .06, 'secondary')
    _block(p, 0, -.04, LINING_H - .12, LINING_H, LINING, .08, 'secondary', ao=.06)


def _lining(p, kind):
    half = LINING / 2
    _lining_frame(p)
    if kind == 'shelf':
        # Two braces frame a plate shelf with jars, books and candles.
        for side in (-1, 1):
            _beam(p, (side * (half - .16), 1.02, -.03), (side * .55, 2.12, -.03), .04)
        _block(p, 0, -.14, 1.46, 1.52, 2.30, .26, 'primary', ao=.06)
        for x in (-.95, .95):
            _wedge(p, [(x - .03, 1.46, -.02), (x + .03, 1.46, -.02), (x + .03, 1.46, -.24), (x - .03, 1.46, -.24)],
                   'secondary', bottom=1.24)
        for k, (x, r, h, region) in enumerate(((-.82, .09, .22, 'hair'), (-.52, .07, .16, 'eye'),
                                               (.62, .10, .26, 'hair'))):
            p.lathe([(r * .7, 1.52), (r, 1.52 + h * .45), (r * .55, 1.52 + h)], 6, region,
                    center=(x, 0, -.14), cap_start=True, cap_end=True, ao=.04 * k)
        for k, x in enumerate((-.18, -.08, .02)):
            _block(p, x, -.13, 1.52, 1.76 - .04 * k, .08, .20, ('eye', 'accent', 'secondary')[k], ao=.05)
        for x in (.28, .98):
            _block(p, x, -.14, 1.52, 1.55, .10, .10, 'metal')
            _candle(p, x, 1.55, -.14)
        # A pewter plate leans against the wall above the shelf.
        p.plate(V(-.40, 1.74, -.05), -Z, Y, .30, .30, .02, 'metal', shrink=.70, ao=.10)
    elif kind == 'tapestry':
        # A woven hanging on a rod between two candle sconces.
        _block(p, 0, -.07, 1.10, 2.06, 1.66, .02, 'accent', ao=.04)
        p.plate(V(0, 1.58, -.08), -Z, Y, 1.52, .84, .015, 'eye', shrink=.97, ao=.08)
        _section(p, [(-.24, 1.80), (.24, 1.80), (.24, 1.50), (0, 1.26), (-.24, 1.50)], -.10, -.085, 'accent')
        _section(p, [(-.12, 1.70), (.12, 1.70), (.12, 1.52), (0, 1.38), (-.12, 1.52)], -.11, -.10, 'hair')
        for x in (-.60, .60):
            p.plate(V(x, 1.58, -.085), -Z, Y, .14, .14, .01, 'accent', shrink=.6)
        p.prism((-.92, 2.08, -.08), (.92, 2.08, -.08), .022, .022, 4, 'metal', up=Y)
        for x in (-.92, .92):
            _block(p, x, -.04, 2.02, 2.12, .05, .08, 'metal')
        for x in (-1.30, 1.30):
            _block(p, x, -.07, 1.42, 1.66, .09, .03, 'metal')
            _beam(p, (x, 1.52, -.08), (x, 1.50, -.24), .014, 'metal')
            p.lathe([(.045, 1.47), (.055, 1.52)], 6, 'metal', center=(x, 0, -.26), cap_start=True, cap_end=True)
            _candle(p, x, 1.52, -.26)
    elif kind == 'rack':
        # A smith's tool board: tongs, hammers and shoes on pegs over a bar shelf.
        _block(p, 0, -.05, 1.26, 2.02, 2.60, .03, 'primary', ao=.04)
        for y in (1.34, 1.94):
            _block(p, 0, -.075, y - .03, y + .03, 2.60, .03, 'secondary')
        for k, x in enumerate((-1.05, -.80)):
            _beam(p, (x, 1.86, -.09), (x + .10 * (k * 2 - 1), 1.32, -.09), .014, 'metal')
            _block(p, x + .10 * (k * 2 - 1), -.09, 1.28, 1.36, .05, .03, 'metal')
        for k, x in enumerate((-.40, -.05, .30)):
            _beam(p, (x, 1.88, -.09), (x, 1.42 + .06 * k, -.09), .018, 'primary')
            _block(p, x, -.10, 1.40 + .06 * k, 1.50 + .06 * k, .20 - .03 * k, .07, 'metal')
        for x in (.70, .95, 1.20):
            for side in (-1, 1):
                _beam(p, (x + side * .06, 1.80, -.09), (x + side * .045, 1.64, -.09), .014, 'metal')
            _block(p, x, -.09, 1.62, 1.66, .10, .03, 'metal')
            _block(p, x, -.08, 1.82, 1.86, .03, .05, 'secondary')
        _block(p, 0, -.18, 1.08, 1.14, 2.40, .30, 'primary', ao=.06)
        for x in (-1.0, 1.0):
            _wedge(p, [(x - .03, 1.08, -.02), (x + .03, 1.08, -.02), (x + .03, 1.08, -.30), (x - .03, 1.08, -.30)],
                   'secondary', bottom=.98)
        for k in range(5):
            _block(p, -.70 + k * .14, -.18, 1.14, 1.20, .10, .22, 'metal', ao=.04 * (k % 2))
        p.lathe([(.12, 1.14), (.13, 1.30)], 6, 'secondary', center=(.65, 0, -.18), cap_start=True, cap_end=True)


def _hearth(p):
    """A carved stone fireplace with Greek-key mantel frieze, heraldic hood crest, and jagged low-poly flames."""
    from polykit import fretwork_band, geometric_emblem, jagged_flame_spire
    _block(p, 0, -.40, 0, .06, 1.90, .80, 'hair', ao=-.06)
    for side in (-1, 1):
        x = side * .78
        _block(p, x, -.30, .06, .22, .40, .56, 'hair')
        _block(p, x, -.28, .22, .92, .30, .50, 'skin')
        _block(p, x, -.28, .92, 1.06, .40, .58, 'hair', taper=(1.2, 1.1))
        p.plate(V(x, .58, -.535), -Z, Y, .16, .44, .02, 'primary', shrink=.7)
    _block(p, 0, -.30, 1.06, 1.34, 1.94, .62, 'primary', ao=.04)
    _block(p, 0, -.32, 1.06, 1.12, 1.30, .60, 'hair', ao=-.04)
    # Chiseled 3D carved geometric mantel relief catching warm hearth light.
    fretwork_band(p, V(0.0, 1.21, -.615), -Z, Y, 1.62, .20, depth=.032, cells=5, region='skin', inner='hair')
    _block(p, 0, -.24, 1.34, 2.02, 1.80, .48, 'skin', taper=(.62, .70))
    _block(p, 0, -.14, 2.02, 2.15, 1.20, .32, 'hair')
    # Carved heraldic diamond-chevron escutcheon centered on the chimney hood.
    with p.placed(Matrix.Translation((0.0, 1.66, -.48)) @ Matrix.Rotation(pi, 4, 'Y')):
        geometric_emblem(p, 0.0, 0.0, 0.0, .34, region='metal', inner='secondary')
    _block(p, 0, -.03, .06, 1.06, 1.20, .06, 'eye', ao=-.04)
    for side in (-1, 1):
        _block(p, side * .55, -.30, .06, .80, .06, .44, 'eye', ao=.02)
    # Glowing ember bed + iron dogs carrying charred logs.
    _block(p, 0, -.36, .06, .13, .92, .42, 'accent', ao=.16)
    for x in (-.32, .32):
        _block(p, x, -.34, .06, .30, .04, .30, 'metal')
        _block(p, x, -.50, .06, .34, .05, .05, 'metal')
    for k, (x0, x1, y, z) in enumerate(((-.42, .40, .28, -.30), (-.38, .44, .28, -.44), (-.30, .30, .40, -.37))):
        p.prism((x0, y, z), (x1, y + .02 * k, z), .065, .065, 5, 'primary' if k % 2 else 'secondary', up=Y)
    # 7-blade spiraling angular low-poly fire spire (polycraft.jagged_flame_spire).
    jagged_flame_spire(
        p,
        .30,
        (
            (0.0, -.36, .76, .13, .05, -.02),
            (-.18, -.35, .58, .10, -.08, .03),
            (.18, -.37, .62, .11, .09, -.03),
            (-.08, -.42, .50, .09, -.04, -.06),
            (.09, -.30, .54, .09, .06, .05),
            (-.30, -.36, .38, .07, -.06, .02),
            (.29, -.38, .42, .08, .07, -.02),
        ),
        region='accent',
    )


def _embrasure(p):
    """The inner face of a round-headed window: a splayed reveal, glass, glazing bars and a seat."""
    def arch(cx, half, low, spring, n=5):
        return [(cx - half, low), (cx + half, low)] + [
            (cx + half * cos(pi * k / (n - 1)), spring + half * sin(pi * k / (n - 1))) for k in range(n)]
    _section(p, arch(0, .56, .30, 1.30), -.12, 0, 'hair', ao=-.04)
    _section(p, arch(0, .44, .38, 1.30), -.13, -.12, 'primary', ao=.04)
    _section(p, arch(0, .34, .44, 1.30), -.14, -.13, 'metal', ao=.14)
    for x in (-.17, 0, .17):
        _block(p, x, -.145, .44, 1.30 + .34 * sqrt(max(0, 1 - (x / .34) ** 2)) - .02, .03, .02, 'eye')
    for y in (.80, 1.20):
        _block(p, 0, -.145, y, y + .03, .68, .02, 'eye')
    _block(p, 0, -.30, 0, .38, 1.24, .44, 'hair', ao=-.06)
    _block(p, 0, -.32, .38, .44, 1.30, .48, 'primary', ao=.06)


# ---- keep interior -----------------------------------------------------------

H = 2.0          # half of the bay
SPRING = 1.45    # the vault springs here
CROWN = 2.50     # underside of the web at the bay centre
DECK0, DECK1 = 2.60, 2.72
RIB_DROP, RIB_HALF = .14, .13
U = [H * (k / 3 - 1) for k in range(7)]


def _arch_y(u):
    """The four-centred vault section across one 4 m span."""
    t = min(1.0, abs(u) / H)
    return SPRING + (CROWN - SPRING) * sqrt(max(0.0, 1 - t * t))


def _edge_rib(p, k):
    """Half of a transverse arch along the -Z edge, turned by k quarter turns. The next bay adds its half."""
    low = [_turn(k, V(u, _arch_y(u) - RIB_DROP, -H)) for u in U]
    inner_low = [_turn(k, V(u, _arch_y(u) - RIB_DROP, -H + RIB_HALF)) for u in U]
    inner_web = [_turn(k, V(u, _arch_y(u), -H + RIB_HALF)) for u in U]
    down = V(0, -1, 0)
    _quads(p, [low, inner_low], 'hair', lambda c: down)
    into = _turn(k, V(0, 0, 1))
    _quads(p, [inner_low, inner_web], 'hair', lambda c: into, ao=-.04)


def _web(p, k):
    """One groin cell: a barrel strip from the -Z edge to the diagonals, turned by k quarter turns."""
    edge = [_turn(k, V(u, _arch_y(u), -H)) for u in U]
    groin = [_turn(k, V(u, _arch_y(u), -abs(u))) for u in U]
    axis = _turn(k, V(0, 0, 1))

    def inward(c):
        # The cell curves around a line along the barrel at the spring height.
        along = axis * c.dot(axis)
        return V(along.x, SPRING - .6, along.z) - c

    _quads(p, [edge, groin], 'skin', inward, ao=.30)


def _vault_ribs(p, edges=(0, 1, 2, 3)):
    for k in edges:
        _edge_rib(p, k)
    for sign in (-1, 1):
        # Each diagonal rib springs cleanly from the corner pier capital (y = SPRING) to the central boss.
        path = [V(-1.90, SPRING - .02, -sign * 1.90)]
        path += [V(u, _arch_y(u) - .06, sign * u) for u in (-1.50, -1.00, -.50, 0.0, .50, 1.00, 1.50)]
        path.append(V(1.90, SPRING - .02, sign * 1.90))
        p.tube(path, [.072] * len(path), 4, 'hair', up=Y, phase=pi / 4, cap_start=True, cap_end=True)
    p.lathe([(.16, CROWN - .16), (.14, CROWN - .04)], 6, 'primary', cap_start=True, cap_end=True)


def _pier(p, x, z):
    """A quarter pier in the corner (x, z). Four bays build one square pier."""
    sx, sz = (1 if x > 0 else -1), (1 if z > 0 else -1)
    cx, cz = x - sx * .16, z - sz * .16
    _block(p, cx, cz, 0, .22, .32, .32, 'hair', ao=-.06)
    _block(p, cx, cz, .22, SPRING - .14, .32, .32, 'skin', ao=-.04)
    _block(p, x - sx * .20, z - sz * .20, SPRING - .14, SPRING, .40, .40, 'hair', ao=.06)


def _deck(p, x0, x1, z0, z1, boards=True):
    _block(p, (x0 + x1) / 2, (z0 + z1) / 2, DECK0, DECK1 - .02, x1 - x0, z1 - z0, 'secondary')
    if boards:
        n = 4
        step = (z1 - z0) / n
        for i in range(n):
            _block(p, (x0 + x1) / 2, z0 + step * (i + .5), DECK1 - .02, DECK1, x1 - x0, step - .03, 'primary',
                   ao=.04 * (i % 2))


def _keep_vault(p):
    for k in range(4):
        _web(p, k)
    _vault_ribs(p)
    for x in (-H, H):
        for z in (-H, H):
            _pier(p, x, z)
    _deck(p, -H, H, -H, H)


def _tympanum(p, k):
    """Close the -Z edge above its arch up to the deck, seen from inside the bay."""
    arch = [_turn(k, V(u, _arch_y(u), -H)) for u in U]
    top = [_turn(k, V(u, DECK0, -H)) for u in U]
    into = _turn(k, V(0, 0, 1))
    _quads(p, [arch, top], 'skin', lambda c: into, ao=-.02)


def _keep_stair(p):
    """A stone stair along the back wall, a boarded ceiling and a railed well."""
    well, back = .20, 1.30
    # Edge index k turns the -Z edge: 0 = -Z, 1 = -X, 3 = +X.
    for k in (0, 1, 3):
        _edge_rib(p, k)
        _tympanum(p, k)
    for x in (-H, H):
        _pier(p, x, -H)
    # A ceiling of joists and boards over the open part of the bay.
    _block(p, 0, (-H + well) / 2, DECK0 - .10, DECK0, 2 * H, H + well, 'secondary', cap_end=False)
    for x in (-1.30, -.45, .45, 1.30):
        _block(p, x, (-H + well) / 2, DECK0 - .26, DECK0 - .10, .16, H + well - .02, 'primary', ao=.04)
    _block(p, 0, well - .08, DECK0 - .30, DECK0 - .10, 2 * H, .16, 'secondary')
    _deck(p, -H, H, -H, well)
    _deck(p, 1.45, H, well, back, boards=False)
    # Thirteen solid flights and the hall floor make fourteen risers.
    rise, going, first = DECK1 / 14, .254, -1.85
    for k in range(13):
        x0 = first + k * going
        _block(p, (x0 + 1.45) / 2, (well + .05 + back) / 2, k * rise, (k + 1) * rise, 1.45 - x0, back - well - .05,
               'skin' if k % 2 else 'primary', cap_start=False, ao=.03 * (k % 3))
    # A stone cheek follows the open side of the flight.
    cheek = [(first, 0), (first, .26), (1.45, DECK1 + .14), (1.45, DECK1 - .30)]
    p.loft([[V(x, y, z) for x, y in cheek] for z in (well + .03, well + .09)], 'hair', cap_start=True, cap_end=True)
    # Rails at the stair side and around the well on the hall floor.
    for x in (first + .05, -.20, 1.40):
        y = max(0, (x - first) / (1.45 - first)) * DECK1
        _block(p, x, well + .06, y + .26, y + 1.00, .07, .07, 'secondary')
    _beam(p, (first + .05, .96, well + .06), (1.40, DECK1 + .96, well + .06), .03, 'primary')
    for x in (-1.95, -1.00, -.05, .90):
        _block(p, x, well - .04, DECK1, DECK1 + .96, .07, .07, 'secondary')
    _block(p, -.50, well - .04, DECK1 + .90, DECK1 + .98, 2.95, .08, 'primary')
    _block(p, -1.95, (well + back) / 2, DECK1 + .90, DECK1 + .98, .08, back - well, 'primary')
    _block(p, -1.95, back - .05, DECK1, DECK1 + .96, .07, .07, 'secondary')


# ---- hillside terrace kit ------------------------------------------------------

LEVEL = 2.00


def _platform(p, kind):
    _block(p, 0, 0, 0, LEVEL - .06, 4.0, 4.0, 'primary', ao=-.08)
    if kind == 'paved':
        _block(p, 0, 0, LEVEL - .06, LEVEL - .03, 4.0, 4.0, 'secondary', ao=-.10)
        for i in range(4):
            for j in range(4):
                w = .96 - .04 * ((i + j) % 2)
                _block(p, -1.5 + i, -1.5 + j, LEVEL - .03, LEVEL, w, .96, 'skin', ao=.05 * ((i * 3 + j) % 3 - 1))
    else:
        _block(p, 0, 0, LEVEL - .06, LEVEL, 4.0, 4.0, 'hair', ao=-.02)
        for k, (x, z) in enumerate(((-1.2, -.9), (.6, 1.1), (1.3, -1.4), (-.7, 1.3))):
            p.lathe([(.12, LEVEL), (.16, LEVEL + .08)], 4, 'hair', center=(x, 0, z), cap_start=True,
                    tip_end=V(x, LEVEL + .22, z), ao=.08 * (k % 2))
        _block(p, 0, .70, LEVEL - .01, LEVEL + .005, 1.30, 2.60, 'secondary', ao=-.04)


def _rubble_face(p, x0, x1, z, low, high, seed=0):
    """Proud stones and through-courses on a wall face at z that looks toward -Z."""
    for k in range(int((x1 - x0) / .62)):
        x = x0 + .32 + k * .62 + .10 * sin(seed + k * 2.3)
        y = low + (high - low) * (.22 + .56 * ((k * 7 + seed) % 5) / 4)
        _block(p, x, z - .02, y, y + .22, .40 + .08 * sin(k + seed), .05, 'skin', ao=.04 * (k % 3))


def _terrace_wall(p, kind):
    gate = kind == 'gate'
    # A battered face, a plinth and a coping. The parapet guards the walk at +Z.
    p.loft([[V(-2, 0, -.55), V(2, 0, -.55), V(2, 0, 0), V(-2, 0, 0)],
            [V(-2, LEVEL, -.30), V(2, LEVEL, -.30), V(2, LEVEL, 0), V(-2, LEVEL, 0)]],
           'primary', cap_end=False, ao=-.02)
    _block(p, 0, -.38, 0, .32, 4.0, .40, 'hair', ao=-.10)
    _rubble_face(p, -2.0, 2.0, -.46 + .06, .40, .95, 1)
    _rubble_face(p, -2.0, 2.0, -.36, 1.10, 1.70, 3)
    for x in (-1.25, 1.25):
        p.loft([[V(x - .22, 0, -.90), V(x + .22, 0, -.90), V(x + .22, 0, -.40), V(x - .22, 0, -.40)],
                [V(x - .18, 1.70, -.40), V(x + .18, 1.70, -.40), V(x + .18, 1.70, -.30), V(x - .18, 1.70, -.30)]],
               'skin', cap_start=False, cap_end=True, ao=.04)
    if gate:
        # The coping stops at the gate. A flush threshold meets the top tread of the stair.
        for a, b in ((-2.0, -.85), (.85, 2.0)):
            _block(p, (a + b) / 2, -.10, LEVEL, LEVEL + .10, b - a, .48, 'skin', ao=.06)
        _block(p, 0, -.08, LEVEL - .04, LEVEL + .005, 1.70, .44, 'primary', ao=-.04)
    else:
        _block(p, 0, -.10, LEVEL, LEVEL + .10, 4.0, .48, 'skin', ao=.06)
    _block(p, 0, -.38, .62, .70, .16, .26, 'metal')
    spans = [(-2.0, -.85), (.85, 2.0)] if gate else [(-2.0, 2.0)]
    for a, b in spans:
        _block(p, (a + b) / 2, -.17, LEVEL + .10, LEVEL + .66, b - a, .30, 'primary', ao=-.02)
        _block(p, (a + b) / 2, -.17, LEVEL + .66, LEVEL + .74, b - a + (0 if gate else .04), .36, 'skin', ao=.08)
    if gate:
        for x in (-.92, .92):
            _block(p, x, -.17, LEVEL + .10, LEVEL + .96, .18, .38, 'skin')
            p.lathe([(.11, LEVEL + .96), (.09, LEVEL + 1.06)], 6, 'skin', center=(x, 0, -.17), cap_start=True,
                    tip_end=V(x, LEVEL + 1.16, -.17))
    else:
        # Moss and a creeper soften the foot of a plain wall.
        for k, x in enumerate((-1.70, -.20, .90)):
            p.plate(V(x, .34 + .02 * k, -.58), -Z, Y, .50, .20, .04, 'hair', shrink=.6, ao=.04 * k)


def _terrace_corner(p):
    """Walls on the -Z and -X edges of a platform whose corner is at the origin. The platform is at +X/+Z."""
    for k in (0, 1):
        with _turned(p, k * pi / 2, 0 if k else 2.0, 0, 2.0 if k else 0):
            outer = -2.55 if k == 0 else -2.0
            top_outer = -2.30 if k == 0 else -2.0
            p.loft([[V(outer, 0, -.55), V(2, 0, -.55), V(2, 0, 0), V(-2, 0, 0)],
                    [V(top_outer, LEVEL, -.30), V(2, LEVEL, -.30), V(2, LEVEL, 0), V(-2, LEVEL, 0)]],
                   'primary', cap_end=False, ao=-.02)
            _block(p, (outer - .05 + 2) / 2, -.38, 0, .32, 2 - outer + .05, .40, 'hair', ao=-.10)
            _rubble_face(p, -1.6, 2.0, -.44, .45, 1.65, 2 + 3 * k)
            a = -2.34 if k == 0 else -2.0
            _block(p, (a + 2) / 2, -.10, LEVEL, LEVEL + .10, 2 - a, .48, 'skin', ao=.06)
            a = -2.32 if k == 0 else -2.02
            _block(p, (a + 2) / 2, -.17, LEVEL + .10, LEVEL + .66, 2 - a, .30, 'primary', ao=-.02)
            _block(p, (a + 2) / 2, -.17, LEVEL + .66, LEVEL + .74, 2 - a + .04, .36, 'skin', ao=.08)
    # A raking buttress braces the corner.
    with _turned(p, pi / 4, -.48, 0, -.48):
        _block(p, 0, 0, 0, 1.70, .50, .70, 'skin', taper=(.8, .45), ao=.04)


def _terrace_stair(p):
    rise, going = .20, .30
    for k in range(10):
        z0 = -3.0 + k * going
        _block(p, 0, (z0 + 0) / 2, k * rise, (k + 1) * rise, 1.70, -z0, 'skin' if k % 2 else 'primary',
               cap_start=False, ao=.03 * (k % 3))
    for side in (-1, 1):
        x = side * 1.0
        cheek = [(-3.2, 0), (-3.2, .62), (0, LEVEL + .62), (0, 0)]
        p.loft([[V(x - .15, y, z) for z, y in cheek], [V(x + .15, y, z) for z, y in cheek]], 'primary',
               cap_start=True, cap_end=True, ao=-.02)
        p.loft([[V(x - .18, y + .62, z) for z, y in ((-3.24, 0), (.02, LEVEL))],
                [V(x - .18, y + .70, z) for z, y in ((-3.24, 0), (.02, LEVEL))],
                [V(x + .18, y + .70, z) for z, y in ((-3.24, 0), (.02, LEVEL))],
                [V(x + .18, y + .62, z) for z, y in ((-3.24, 0), (.02, LEVEL))]],
               'skin', closed=False, ao=.06)
        _block(p, x, -3.18, 0, .82, .34, .34, 'skin', ao=.04)
        p.lathe([(.12, .82), (.10, .90)], 6, 'skin', center=(x, 0, -3.18), cap_start=True,
                tip_end=V(x, .98, -3.18))


def _terrace_ramp(p):
    """A cart ramp along +X against a wall face at Z=0, with a parapet on the open side."""
    def y_at(x):
        return LEVEL * min(1.0, max(0.0, (x + 4.0) / 7.0))
    xs = [-4.0, -2.25, -.5, 1.25, 3.0, 4.0]
    road = [[V(x, y_at(x), z) for x in xs] for z in (-2.6, -.02)]
    _quads(p, road, 'secondary', lambda c: V(0, 1, 0), ao=-.04)
    for k, x in enumerate(xs[1:-1]):
        p.prism((x, y_at(x) + .015, -2.55), (x, y_at(x) + .015, -.10), .03, .03, 4, 'skin', up=Y)
    # The side wall closes the fill under the road. Its parapet follows the slope.
    for z0, z1, top in ((-3.0, -2.6, .70), (-2.6, -.02, 0)):
        rows = [[V(x, 0, z0) for x in xs], [V(x, y_at(x) + top, z0) for x in xs]]
        if top:
            _quads(p, rows, 'primary', lambda c: V(0, 0, -1), ao=-.02)
            cap = [[V(x, y_at(x) + top, z) for x in xs] for z in (z0, z1)]
            _quads(p, cap, 'skin', lambda c: V(0, 1, 0), ao=.06)
            inner = [[V(x, y_at(x), z1) for x in xs], [V(x, y_at(x) + top, z1) for x in xs]]
            _quads(p, inner, 'primary', lambda c: V(0, 0, 1), ao=-.06)
    _rubble_face(p, -3.0, 3.6, -3.0, .30, .90, 5)
    # Inset end caps slightly inside the proud corner piers so their X faces never z-fight.
    end = [V(-3.98, 0, -2.98), V(-3.98, .70, -2.98), V(-3.98, .70, -2.62), V(-3.98, 0, -2.62)]
    p.face([p.vert(v) for v in end], 'primary', toward=V(-1, 0, 0))
    high = [V(3.98, 0, -2.98), V(3.98, LEVEL + .70, -2.98), V(3.98, LEVEL + .70, -.02), V(3.98, 0, -.02)]
    p.face([p.vert(v) for v in high], 'primary', toward=V(1, 0, 0))
    for x in (-3.80, 3.80):
        _block(p, x, -2.80, 0, y_at(x) + .92, .44, .48, 'skin', ao=.04)


def _crag_rows(top, seed, depth=.9):
    """Rows of a rock face from the foot to the top. Both end columns share one profile."""
    xs = [-2.0, -1.45, -.85, -.30, .30, .85, 1.45, 2.0]
    ys = [0, top * .22, top * .48, top * .74, top]
    rows = []
    for j, y in enumerate(ys):
        row = []
        for i, x in enumerate(xs):
            end = i in (0, len(xs) - 1)
            bulge = -depth * (1 - .35 * j / (len(ys) - 1))
            jag = 0 if end else .22 * sin(seed + i * 2.1 + j * 1.3) + .12 * cos(seed * .7 + i * 3.7 - j)
            lift = 0 if j in (0, len(ys) - 1) or end else .10 * sin(seed + i * 1.7 + j * 2.9)
            row.append(V(x, y + lift, bulge + jag - (.12 if end else 0)))
        rows.append(row)
    return rows


def _crag(p, kind):
    top = LEVEL * 2 if kind == 'tall' else LEVEL
    rows = _crag_rows(top, 2.0 if kind == 'tall' else .7)
    out = V(0, 0, -1)
    bands = len(rows) - 1
    for r in range(bands):
        region = 'skin' if r % 2 == 0 else 'primary'
        _quads(p, rows[r:r + 2], region, lambda c: out + V(0, -.15, 0), ao=-.06 + .05 * (r % 3))
    # A turf lip folds over the top of the face.
    lip = [rows[-1], [V(v.x, top + .06, v.z + .10) for v in rows[-1]], [V(v.x, top, .02) for v in rows[-1]]]
    _quads(p, lip, 'hair', lambda c: V(0, 1, -.4), ao=.02)
    for k, (x, z, s) in enumerate(((-1.2, -1.05, .34), (.7, -1.10, .28), (1.6, -1.0, .22))):
        p.lathe([(s, 0), (s * .8, s * .7), (s * .3, s * 1.1)], 5, 'primary' if k % 2 else 'skin',
                center=(x, 0, z), cap_start=True, cap_end=True, ao=.04 * k)
    if kind == 'tall':
        # A ledge with a tuft breaks the high face.
        _block(p, -.60, -.98, LEVEL - .10, LEVEL + .06, 1.30, .34, 'skin', taper=(1, .8), ao=.06)
        p.lathe([(.18, LEVEL + .06), (.22, LEVEL + .16)], 5, 'hair', center=(-.80, 0, -.98), cap_start=True,
                tip_end=V(-.80, LEVEL + .40, -.98))


def _crag_corner(p):
    """Crag faces on the -Z and -X edges of a level whose corner is at x = -2, z = 0.

    The -Z run ends at x = +2 and the -X run ends at z = +4 with the profile of a crag face."""
    ys = [0, LEVEL * .22, LEVEL * .48, LEVEL * .74, LEVEL]
    rows = []
    for j, y in enumerate(ys):
        d = .9 * (1 - .35 * j / 4) + .12
        plan = [(x, -d) for x in (2.0, 1.2, .4, -.4, -1.2, -2.0)]
        plan += [(-2.0 - d * sin(a), -d * cos(a)) for a in (pi / 6, pi / 3)]
        plan += [(-2.0 - d, z) for z in (0, .8, 1.6, 2.4, 3.2, 4.0)]
        row = []
        for i, (x, z) in enumerate(plan):
            end = i in (0, len(plan) - 1)
            jag = 0 if end else .20 * sin(1.6 + i * 2.1 + j * 1.3) + .10 * cos(1.1 + i * 3.7 - j)
            lift = 0 if j in (0, len(ys) - 1) or end else .10 * sin(1.6 + i * 1.7 + j * 2.9)
            if z < 0 and x > -2.0:
                row.append(V(x, y + lift, z - jag))
            elif x < -2.0 and z >= 0:
                row.append(V(x - jag, y + lift, z))
            else:
                radial = V(x + 2.0, 0, z).normalized()
                row.append(V(x, y + lift, z) + radial * jag)
        rows.append(row)

    def outward(c):
        if c.z < 0 and c.x > -2.0:
            return V(0, -.15, -1)
        if c.x < -2.0 and c.z > 0:
            return V(-1, -.15, 0)
        return V(c.x + 2.0, 0, c.z)

    for r in range(len(rows) - 1):
        _quads(p, rows[r:r + 2], 'skin' if r % 2 == 0 else 'primary', outward, ao=-.06 + .05 * (r % 3))
    rim = rows[-1]
    edge = [V(-1.98 if v.x <= -2.0 else v.x, LEVEL, .02 if v.z <= 0 else v.z) for v in rim]
    lip = [rim, [v + (e - v) * .25 + V(0, .06, 0) for v, e in zip(rim, edge)], edge]
    _quads(p, lip, 'hair', lambda c: V(0, 1, 0), ao=.02)
    for k, (x, z, s) in enumerate(((.8, -1.12, .30), (-2.9, -.9, .36), (-3.15, 2.2, .26))):
        p.lathe([(s, 0), (s * .8, s * .7), (s * .3, s * 1.1)], 5, 'primary' if k % 2 else 'skin',
                center=(x, 0, z), cap_start=True, cap_end=True, ao=.04 * k)


def _outcrop(p):
    """A free-standing crag with a turf crown and fallen stones."""
    def ring_at(r, y, k):
        return [V(r * cos(a * 2 * pi / 7 + .3) * (1 + .12 * sin(3 * a + k)), y,
                  r * sin(a * 2 * pi / 7 + .3) * .8 * (1 + .12 * cos(2 * a + k))) for a in range(7)]
    rings = [ring_at(1.30, 0, 0), ring_at(1.12, .90, 1), ring_at(.92, 1.80, 2), ring_at(.66, 2.55, 3),
             ring_at(.40, 2.95, 4)]
    p.loft(rings, 'skin', cap_start=True, cap_end=True, band_regions=['primary', 'skin', 'primary', 'skin'],
           band_ao=[-.08, -.02, .02, .06])
    p.lathe([(.46, 2.88), (.52, 3.02)], 6, 'hair', cap_start=True, tip_end=V(.05, 3.30, 0))
    for k, (x, z, s) in enumerate(((1.35, -.55, .32), (-1.25, .35, .26), (.30, -1.15, .22))):
        p.lathe([(s, 0), (s * .8, s * .7), (s * .3, s * 1.1)], 5, 'primary', center=(x, 0, z), cap_start=True,
                cap_end=True, ao=.04 * k)


# ---- horizon ring --------------------------------------------------------------

HX = [-6.0 + 1.5 * i for i in range(9)]
HZ = [-6.0, -3.6, -1.6, 0.0, 2.0, 4.0]


def _crest(x, seed, height):
    """Crest height along a 12 m strip. The ends share one height so strips join in a row."""
    t = (x + 6.0) / 12.0
    return height * (1 + .22 * sin(pi * 2 * t + seed) * sin(pi * t) + .12 * sin(pi * 5 * t + seed * 2) * sin(pi * t))


def _ridge_rows(height, seed, shape=(0, .46, .80, 1.0, .55, 0)):
    # The end profile is convex, and the wobble along Z is zero at both ends.
    return [[V(x, _crest(x, seed, height) * s,
               z + .25 * sin(x * .9 + seed) * sin(pi * (x + 6.0) / 12.0) * (0 < s < 1))
             for x in HX] for z, s in zip(HZ, shape)]


def _horizon_ground(p, height, seed, regions=('primary', 'hair', 'hair', 'primary', 'primary')):
    rows = _ridge_rows(height, seed)
    for r in range(len(rows) - 1):
        _quads(p, rows[r:r + 2], regions[r], lambda c: V(0, 1, 0), ao=-.06 + .03 * r)
    # Close each end with the shared profile.
    for i, sign in ((0, -1), (len(HX) - 1, 1)):
        outline = [rows[r][i] for r in range(len(rows))]
        p.face([p.vert(v) for v in outline], 'primary', toward=V(sign, 0, 0))
    return rows


def _horizon(p, kind):
    if kind == 'downs':
        rows = _horizon_ground(p, 4.2, .4)
        # Hedged field strips and a lone tree read at a distance.
        for k, x in enumerate((-4.2, -1.0, 2.6)):
            y = rows[2][2 + k * 2].y
            _beam(p, (x - 1.2, y * .92, -1.75), (x + 1.4, y * .98, -1.55), .16, 'primary')
        x, y = 1.5, rows[3][5].y
        p.prism((x, y - .2, 0), (x, y + 1.1, 0), .18, .12, 5, 'secondary', up=Z)
        p.lathe([(.9, y + .9), (1.1, y + 1.6), (.5, y + 2.4)], 6, 'hair', center=(x, 0, 0), cap_start=True,
                cap_end=True)
    elif kind == 'forest':
        rows = _horizon_ground(p, 3.0, 1.9)
        for k in range(14):
            x = -5.4 + k * .83 + .18 * sin(k * 2.7)
            z = -1.2 + .9 * sin(k * 1.9) + (k % 3) * .6
            y = _crest(x, 1.9, 3.0) * (.92 if z < 0 else .97) - .3
            h = 3.6 + 1.4 * ((k * 5) % 4) / 3
            region = 'hair' if k % 3 else 'primary'
            p.lathe([(.95 + .2 * (k % 2), y + h * .25)], 6, region, center=(x, 0, z), cap_start=True,
                    tip_end=V(x, y + h, z), ao=.04 * (k % 3))
            p.lathe([(.55, y + h * .02), (.75, y + h * .26)], 6, region, center=(x, 0, z), cap_start=True,
                    cap_end=True, ao=-.04)
    elif kind == 'village':
        rows = _horizon_ground(p, 2.4, 3.1)
        from props_environment_medieval_craft import gable_house
        # Tall gabled houses of mixed height and roof colour, two turned end-on, with chimneys.
        houses = ((-4.9, 1.5, 2.2, 1.4, 'primary'), (-3.6, 1.2, 2.9, 1.6, 'accent'), (-2.2, 1.6, 2.1, 1.2, 'secondary'),
                  (1.7, 1.4, 2.6, 1.5, 'accent'), (3.0, 1.3, 3.1, 1.5, 'primary'), (4.4, 1.6, 2.2, 1.2, 'secondary'))
        for k, (x, w, h, pitch, roof) in enumerate(houses):
            y = _crest(x, 3.1, 2.4) - .40
            with p.placed(Matrix.Translation((0, y, 0))):
                gable_house(p, x, -.6 + .5 * (k % 2), w, 1.5, h, pitch, 'skin', roof, k,
                            chimney=k % 2 == 0, turn=pi / 2 if k in (2, 4) else 0)
        # A church tower with a broach spire and a keep with two turrets on the crest.
        x, y = -.55, _crest(-.55, 3.1, 2.4) - .4
        _block(p, x, .4, y, y + 5.2, 1.3, 1.3, 'skin', ao=.04)
        _block(p, x, .4, y + 5.2, y + 5.4, 1.46, 1.46, 'primary')
        p.lathe([(.95, y + 5.4)], 8, 'secondary', center=(x, 0, .4), phase=pi / 8, cap_start=True,
                tip_end=V(x, y + 8.4, .4))
        _block(p, x, -.27, y + 3.9, y + 4.5, .28, .03, 'secondary', ao=.12)
        x, y = 3.4, _crest(3.4, 3.1, 2.4) - .4
        _block(p, x, 1.6, y, y + 5.6, 2.6, 1.8, 'skin', ao=-.02)
        for dx in (-1.25, 1.25):
            p.lathe([(.45, y), (.45, y + 6.6)], 6, 'skin', center=(x + dx, 0, 1.0))
            p.lathe([(.55, y + 6.6)], 6, 'accent', center=(x + dx, 0, 1.0), cap_start=True, tip_end=V(x + dx, y + 8.0, 1.0))
        for k in range(4):
            _block(p, x - .9 + k * .6, .74, y + 5.6, y + 5.9, .32, .26, 'skin')
    elif kind == 'peaks':
        rows = _ridge_rows(9.5, 4.4, shape=(0, .42, .76, 1.0, .58, 0))
        regions = ('hair', 'hair', 'skin', 'primary', 'primary')
        for r in range(len(rows) - 1):
            _quads(p, rows[r:r + 2], regions[r], lambda c: V(0, 1, 0), ao=-.08 + .04 * r)
        for i, sign in ((0, -1), (len(HX) - 1, 1)):
            p.face([p.vert(rows[r][i]) for r in range(len(rows))], 'primary', toward=V(sign, 0, 0))
        # Two rock spurs break the long ridge. Each foot sinks below the
        # slope on both sides of the crest, so no gap shows from below.
        for x, h in ((-2.6, 2.4), (2.9, 1.8)):
            crest = min(_crest(x + dx, 4.4, 9.5) for dx in (-1.4, 0, 1.4))
            foot, y = crest * .70, crest - .15
            p.lathe([(1.45, foot), (1.15, y), (.70, y + h * .6)], 5, 'skin', center=(x, 0, 0), cap_start=True,
                    tip_end=V(x + .2, y + h, -.1), ao=.06)


ENVIRONMENT_PROPS = (
    *_family(_lining, [(f'int_lining_{k}', label, k) for k, label in (
        ('shelf', 'Panelled Wall with Shelf and Candles'), ('tapestry', 'Panelled Wall with Tapestry'),
        ('rack', 'Panelled Wall with Smith Tool Rack'))]),
    *_family(_hearth, [('int_hearth', 'Carved Stone Hearth with Fire')]),
    *_family(_embrasure, [('int_embrasure', 'Glazed Window Embrasure')]),
    *_family(_keep_vault, [('keep_int_vault', 'Keep Vault Bay and Hall Floor')]),
    *_family(_keep_stair, [('keep_int_stair', 'Keep Stair Bay and Railed Well')]),
    *_family(_platform, [(f'terrace_{k}', label, k) for k, label in (
        ('paved', 'Paved Terrace Platform'), ('garden', 'Garden Terrace Platform'))]),
    *_family(_terrace_wall, [(f'terrace_wall{s}', label, k) for s, label, k in (
        ('', 'Battered Terrace Wall', 'plain'), ('_gate', 'Terrace Wall with Stair Gate', 'gate'))]),
    *_family(_terrace_corner, [('terrace_corner', 'Terrace Wall Outer Corner')]),
    *_family(_terrace_stair, [('terrace_stair', 'Terrace Stair Flight')]),
    *_family(_terrace_ramp, [('terrace_ramp', 'Terrace Cart Ramp')]),
    *_family(_crag, [(f'crag_{k}', label, k) for k, label in (
        ('face', 'Craggy Cliff Face'), ('tall', 'Tall Craggy Cliff Face'))]),
    *_family(_crag_corner, [('crag_corner', 'Craggy Cliff Corner')]),
    *_family(_outcrop, [('crag_outcrop', 'Rock Outcrop')]),
    *_family(_horizon, [(f'horizon_{k}', label, k) for k, label in (
        ('downs', 'Rolling Downs Horizon'), ('forest', 'Forest Ridge Horizon'),
        ('village', 'Distant Village Horizon'), ('peaks', 'Mountain Ridge Horizon'))]),
)
