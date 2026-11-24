"""Cavern roofs, cutaway rims, local glow, traps, monumental halls, story debris and catacomb
modules for run-chisel-monsters.

Units are metres, Y up. The build moves each prop so that its lowest point is at Y = 0 and
centres it on X and Z. The notes below give the native frame before that move.

- Roof pieces share a seam datum 1.6 m above their lowest stalactite tip. Set the datum on
  the wall lip (6.1 m above a rift wall base). Neighbouring roof pieces overlap, so they need
  no exact join.
  The mound covers a 4 x 4 m cell with 0.3 m of overlap on each side.
  The rim covers a 4 x 4 m cell whose -Z edge is the wall lip. Its ragged rim hangs 1.6 m
  past the lip, over the back of the wall. Its bounds are X -2.3..2.3 and Z -3.6..2.3, with
  the cell centred on the origin.
  The rounded corner covers a 4 x 4 m cell whose -X and -Z edges are wall lips. Its rim is a
  5.6 m arc about (2, 2), which is the back of a rift cove. Its bounds are -3.6..2.3 on X and Z.
- Low rift rims use the rift wall lip line and back (Z = 0 and Z = -1.6) at 2.1 m high. They
  replace a tall wall on the camera side of a layout.
- Glow pools lie on a floor. Their top is 0.014 m above the floor. Light cards stand in the
  XY plane and face +Z.
- Trap floors fill a 4 x 4 m cell with the walking surface at 0.16 m. The spike pit floor is
  1.16 m deep, so set its base at Y = -1.0. The portcullis frame is 4 m wide and 4.2 m high
  and faces +Z. Its clear opening is 2.2 m wide and 2.6 m high.
- The colonnade bay is 4 m wide on X. Its arcade faces +Z and its balcony deck is at 4.2 m.
  Set a carved pillar at each bay end (X = +/-2). The pillar is 8.4 m high.
- The catacomb wall is 4 m long, 4.2 m high and faces +Z. The flooded floor fills a 4 x 4 m
  cell with a dry causeway along Z at 0.16 m.
"""

import math
import random

from mathutils import Matrix
from build_props import make_contract, sample_prop_clip
from polykit import V, X, Y, Z
import polykit as pk
from props_environment_monsters import archivolt, drum, section
from props_environment_monsters_chasm import axle, ember
from props_environment_monsters_finish import strata
from props_environment_monsters_vaults import arc_stations, hang
from props_monsters_quarry import block, rock, spike, strut

DATUM = 1.6


def stake(p, x, y, z, r, h, region, sides=4, dx=0.0, dz=0.0):
    """A cheap pointed spike: one band and a tip."""
    p.tube([V(x, y, z), V(x+dx*.5, y+h*.55, z+dz*.5)], [r, r*.62], sides, region, up=Z, cap_start=False,
           tip_end=V(x+dx, y+h, z+dz))


# ---- Cavern roofs --------------------------------------------------------------------

def lid(p, outline, seed, drape, stalactites, boulders, centre=None, lean=(0.0, 0.0)):
    """An irregular rock lid. `outline` gives (x, z, drop) rim points. `drop` hangs the rim below
    the datum. The underside rises toward the middle. The top rises to a crown that `lean` moves off
    the middle, so neighbouring lids do not repeat one shape."""
    rng = random.Random(seed)
    count = len(outline)
    cx = centre[0] if centre else sum(x for x, _, _ in outline)/count
    cz = centre[1] if centre else sum(z for _, z, _ in outline)/count

    def ring(scale, heights, shift=(0.0, 0.0), wobble=0.0):
        points = []
        for i, (x, z, _) in enumerate(outline):
            k = scale*(1+rng.uniform(-wobble, wobble))
            points.append(V(cx+shift[0]+(x-cx)*k, heights[i], cz+shift[1]+(z-cz)*k))
        return points

    d = DATUM
    lx, lz = lean
    rings = [
        ring(.40, [d+.80+rng.uniform(-.10, .10) for _ in outline], wobble=.18),
        ring(.76, [d+.52+rng.uniform(-.16, .20) for _ in outline], wobble=.10),
        ring(1.0, [d-drop*drape+rng.uniform(0, .10)*(drop > 0) for _, _, drop in outline]),
        ring(.95, [d+.52+rng.uniform(-.14, .34) for _ in outline], wobble=.04),
        ring(.70, [d+.96+rng.uniform(-.20, .30) for _ in outline], (lx*.4, lz*.4), .16),
        ring(.38, [d+1.20+rng.uniform(-.14, .20) for _ in outline], (lx, lz), .24),
    ]
    p.loft(rings, 'skin', band_regions=['hair', 'secondary', 'skin', 'skin', 'skin'],
           band_ao=[0, -.04, -.08, .00, .05],
           tip_start=V(cx, d+.92, cz), tip_end=V(cx+lx*1.1, d+1.32+rng.uniform(-.04, .10), cz+lz*1.1))
    # The longest stalactite sets the lowest point at Y = 0.
    for k, (sx, sz, length, r) in enumerate(stalactites):
        hang(p, sx, d+.84, sz, r, length, 6, ('secondary', 'hair', 'skin')[k % 3])
    for k, (bx, bz, size) in enumerate(boulders):
        rock(p, bx, d+(1.10 if k == 0 else .74), bz, size, size*.62, size*.82, seed+k+5, ('skin', 'hair')[k % 2], 6)


def square_outline(half, seed, side_points=5, ragged=.28, rims=(), rim_reach=0.0):
    """Points round a square of `half`, counter-clockwise from (-half, -half). A side in `rims`
    ('-x', '+x', '-z', '+z') is a hanging rim pushed out by `rim_reach`."""
    rng = random.Random(seed)
    points = []
    corners = [(-half, -half), (half, -half), (half, half), (-half, half)]
    names = ('-z', '+x', '+z', '-x')
    for side in range(4):
        (x0, z0), (x1, z1) = corners[side], corners[(side+1) % 4]
        name = names[side]
        for k in range(side_points):
            t = k/side_points
            x, z = x0+(x1-x0)*t, z0+(z1-z0)*t
            nx, nz = (0, -1) if name == '-z' else (1, 0) if name == '+x' else (0, 1) if name == '+z' else (-1, 0)
            out = rim_reach if name in rims else 0
            # A corner touching a rim side also moves out along that side.
            if k == 0:
                prev = names[(side-1) % 4]
                if prev in rims:
                    px, pz = {'-z': (0, -1), '+x': (1, 0), '+z': (0, 1), '-x': (-1, 0)}[prev]
                    x, z = x+px*rim_reach, z+pz*rim_reach
            inset = 0 if k == 0 else rng.uniform(0, ragged)
            drop = 1.0 if name in rims and k > 0 else (1.0 if name in rims or (k == 0 and names[(side-1) % 4] in rims) else 0)
            points.append((x+nx*(out-inset), z+nz*(out-inset), drop))
    return points


def roof_mound(p, seed, drip):
    rng = random.Random(seed+1)
    outline = square_outline(2.3, seed, 5, .40)
    stal = [(-.70, .50, DATUM+.84, .30), (.80, -.60, 1.30, .24), (.20, .95, .90, .20)]
    if drip:
        stal += [(-.30, -.80, 1.70, .26), (.95, .55, 1.10, .22), (-1.0, -.20, .80, .18)]
    lean = (rng.uniform(-.7, .7), rng.uniform(-.7, .7))
    boulders = [(lean[0]*.5+rng.uniform(-.3, .3), lean[1]*.5+rng.uniform(-.3, .3), .80),
                (-lean[0]*.9, -lean[1]*.9, .50)]
    lid(p, outline, seed, 0, stal, boulders, centre=(0, 0), lean=lean)
    if drip:
        # A glowing seep crack crosses the underside.
        p.tube([V(-1.2, DATUM+.56, -.40), V(-.20, DATUM+.74, .10), V(.90, DATUM+.62, .60)], [.05, .07, .05], 4,
               'eye', up=Y, cap_start=True, cap_end=True)


def roof_rim(p):
    outline = square_outline(2.0, 401, 5, .32, rims=('-z',), rim_reach=1.6)
    # Widen the two seam sides to overlap the neighbours, and keep the bounds exact.
    widened = []
    for x, z, drop in outline:
        x = x*1.15 if abs(abs(x)-2.0) < 1e-6 else x
        z = 2.3 if abs(z-2.0) < 1e-6 else z
        widened.append((x, z, drop))
    lid(p, widened, 401, .95, [(-.40, .40, DATUM+.84, .30), (.10, -1.0, 1.50, .24),
                                (-1.30, .60, .90, .20), (1.30, .90, 1.10, .22)],
        [(.6, .9, .66)], centre=(0, -.65))
    # Broken lip blocks hang from the rim face.
    for x, size, seed in ((-1.4, .44, 402), (.2, .52, 403), (1.5, .40, 404)):
        rock(p, x, DATUM-1.05, -3.30, size, .70, size*.6, seed, 'secondary', 5)


def roof_corner(p):
    rim = []
    for i in range(8):
        a = math.radians(180+90*i/7)
        reach = 5.6 if i in (0, 7) else 5.6-random.Random(410+i).uniform(0, .30)
        rim.append((2+reach*math.cos(a), 2+reach*math.sin(a), 1.0))
    outline = rim + [(2.3, -3.6, 0), (2.3, .0, 0), (2.3, 2.3, 0), (.0, 2.3, 0), (-3.6, 2.3, 0)]
    lid(p, outline, 411, .95, [(-1.2, -1.2, DATUM+.84, .32),
                                (.40, .60, 1.00, .22), (-.8, 1.4, .80, .20)],
        [(.9, .9, .70)], centre=(.2, .2))
    for a, size, seed in ((200, .46, 412), (225, .54, 413), (250, .44, 414)):
        r = math.radians(a)
        rock(p, 2+5.30*math.cos(r), DATUM-1.05, 2+5.30*math.sin(r), size, .70, size*.6, seed, 'secondary', 5)


# ---- Cutaway rims ----------------------------------------------------------------------

LOW_END = [(-1.6, 0), (1.5, 0), (1.06, .70), (.66, 1.30), (.44, 1.80), (0, 2.10), (-1.6, 2.10)]
LOW_REGIONS = ['secondary', 'secondary', 'primary', 'skin', 'hair', 'skin', 'skin']


def low_sweep(p, stations, seed):
    rng = random.Random(seed)
    rings = []
    last = len(stations)-1
    for i, (x, z, nx, nz) in enumerate(stations):
        length = math.hypot(nx, nz)
        nx, nz = nx/length, nz/length
        points = []
        for j, (d, y) in enumerate(LOW_END):
            if 0 < i < last and 0 < j < 6:
                d += rng.uniform(-.14, .22)
                if j > 1:
                    y += rng.uniform(-.24, .30)
            points.append(V(x+nx*d, y, z+nz*d))
        rings.append(points)
    strata(p, rings, LOW_REGIONS)
    return rings


def rim_low(p):
    stations = [(-2, 0, 0, 1), (-1.2, 0, 0, 1), (-.4, 0, 0, 1), (.4, 0, 0, 1), (1.2, 0, 0, 1), (2, 0, 0, 1)]
    low_sweep(p, stations, 421)
    # Broken stumps break the crest so the cut reads as rock and not a kerb.
    for x, z, h, seed in ((-1.2, -.50, .62, 422), (.5, -.70, .86, 423), (1.4, -.30, .44, 424)):
        rock(p, x, 1.72, z, .42, h, .36, seed, 'skin', 5)
    for x, z, size, seed in ((-.5, 1.10, .36, 425), (1.1, 1.16, .28, 426)):
        rock(p, x, 0, z, size, size*.9, size*.8, seed, 'primary', 5)


def rim_low_cove(p):
    stations = arc_stations(2, 2, 180, 270, 6, False)
    low_sweep(p, stations, 431)
    for i, h, seed in ((1, 1.10, 432), (3, .80, 433), (4, 1.30, 434)):
        x, z, nx, nz = stations[i]
        rock(p, x-nx*.5, 1.72, z-nz*.5, .42, h*.66, .36, seed, 'skin', 5)


# ---- Local glow ------------------------------------------------------------------------

GLOW_STEPS = (('eye', .12), ('eye', .02), ('accent', .04), ('accent', -.06), ('primary', -.02), ('primary', -.10),
              ('skin', -.08))


def glow_pool(p, seed, radius, stretch=1.0, n=11, bands=GLOW_STEPS):
    """A stepped glow pool. Each ring is a terrace a few millimetres below the one inside it, so the
    pool reads as a shallow rimstone basin. The value falls from a small hot core to the floor colour.
    The core is 0.036 m above the floor and the outer riser meets the floor at Y = 0."""
    rng = random.Random(seed)
    shape = [rng.uniform(.82, 1.0) for _ in range(n)]
    count = len(bands)
    top = .036
    heights = [top*(1-k/count) for k in range(count)]+[0.0]
    rims = []
    for k in range(count):
        f = ((k+1)/count)**1.3
        rims.append([(math.cos(i*math.tau/n)*radius*f*shape[i]*stretch*(1+rng.uniform(-.05, .05)),
                      math.sin(i*math.tau/n)*radius*f*shape[i]*(1+rng.uniform(-.05, .05))) for i in range(n)])

    def verts(k, y):
        return [p.vert(V(x, y, z)) for x, z in rims[k]]

    centre = p.vert(V(0, top, 0))
    first = verts(0, top)
    for i in range(n):
        p.face((centre, first[i], first[(i+1) % n]), bands[0][0], ao=bands[0][1], toward=Y)
    for k in range(count):
        region, ao = bands[k]
        if k:
            a, b = verts(k-1, heights[k]), verts(k, heights[k])
            for i in range(n):
                p.face((a[i], b[i], b[(i+1) % n], a[(i+1) % n]), region, ao=ao, toward=Y)
        # The riser at the outer edge of this terrace steps down to the next one.
        hi, lo = verts(k, heights[k]), verts(k, heights[k+1])
        for i in range(n):
            p.face((hi[i], lo[i], lo[(i+1) % n], hi[(i+1) % n]), region, ao=ao-.10, away_from=V(0, heights[k], 0))


def light_card(p, seed, width, height):
    """A light card for a rock face. It stands in the XY plane, faces +Z and is 0.06 m deep.
    Bands fade from a hot core to the rock colour."""
    rng = random.Random(seed)
    n = 10
    shape = [rng.uniform(.80, 1.0) for _ in range(n)]
    steps = (.18, .40, .66, 1.0)
    rings = []
    for k, s in enumerate(steps):
        rings.append([V(math.cos(i*math.tau/n)*width/2*s*shape[i], height/2+math.sin(i*math.tau/n)*height/2*s*shape[i],
                        .06-.012*k) for i in range(n)])
    regions = (('eye', .04), ('accent', .02), ('primary', -.04))
    for k in range(len(steps)-1):
        a = [p.vert(q) for q in rings[k]]
        b = [p.vert(q) for q in rings[k+1]]
        for i in range(n):
            p.face((a[i], b[i], b[(i+1) % n], a[(i+1) % n]), regions[k][0], ao=regions[k][1], toward=Z)
    centre = p.vert(V(0, height/2, .06))
    first = [p.vert(q) for q in rings[0]]
    for i in range(n):
        p.face((centre, first[i], first[(i+1) % n]), 'eye', ao=.20, toward=Z)
    # A thin back keeps the card closed.
    back = [p.vert(V(q.x, q.y, 0)) for q in rings[-1]]
    last = [p.vert(q) for q in rings[-1]]
    for i in range(n):
        p.face((last[i], back[i], back[(i+1) % n], last[(i+1) % n]), 'skin', ao=-.10,
               away_from=V(0, height/2, .03))
    p.face(back, 'skin', toward=-Z)


# ---- Traps and mechanisms --------------------------------------------------------------

def flag_ring(p, hole_x, hole_z, top, region='skin'):
    """Paving round a rectangular hole. The cell is 4 x 4 m and the paving top is at `top`."""
    for x0, x1, z0, z1 in ((-2, 2, -2, -hole_z), (-2, 2, hole_z, 2), (-2, -hole_x, -hole_z, hole_z),
                           (hole_x, 2, -hole_z, hole_z)):
        block(p, (x0+x1)/2, top-.07, (z0+z1)/2, x1-x0-.02, .14, z1-z0-.02, region, corner=.03)


def spike_pit(p):
    # The pit floor is the native base. The paving top is 1.16 m above it.
    top = 1.16
    block(p, 0, (top-.14)/2, 0, 4, top-.14, 4, 'secondary')
    flag_ring(p, 1.10, 1.10, top)
    # The pit is a dark shaft with a lip of iron at the rim.
    block(p, 0, .03, 0, 2.18, .06, 2.18, 'secondary', ao=-.30)
    for s in (-1, 1):
        block(p, s*1.11, top-.05, 0, .06, .10, 2.30, 'metal')
        block(p, 0, top-.05, s*1.11, 2.30, .10, .06, 'metal')
    rng = random.Random(441)
    for i in range(4):
        for j in range(4):
            x, z = -.78+i*.52+rng.uniform(-.06, .06), -.78+j*.52+rng.uniform(-.06, .06)
            stake(p, x, .04, z, .07, rng.uniform(.82, 1.02), 'metal', dx=rng.uniform(-.04, .04), dz=rng.uniform(-.04, .04))
    # A victim's shield and bones lie on the spikes.
    p.prism((.30, .86, -.20), (.30, .90, -.20), .32, .30, 7, 'primary', up=Z)
    for x, z, a in ((-.40, .30, .5), (-.20, .50, 2.0)):
        block(p, x, .96, z, .42, .05, .05, 'accent', right=V(math.cos(a), 0, math.sin(a)), up=Y)


def floor_grate(p):
    top = .16
    flag_ring(p, .92, .92, top)
    block(p, 0, .02, 0, 1.86, .04, 1.86, 'eye', ao=.10)
    # The grate rests in a frame. Its bars sit flush with the paving.
    for s in (-1, 1):
        block(p, s*.90, top-.04, 0, .08, .08, 1.88, 'metal')
        block(p, 0, top-.04, s*.90, 1.88, .08, .08, 'metal')
    for i in range(7):
        x = -.69+i*.23
        block(p, x, top-.03, 0, .07, .06, 1.74, 'metal', ao=-.04)
    for z in (-.46, .46):
        block(p, 0, top-.05, z, 1.74, .05, .06, 'metal')
    # Steam glow rises from the pit through the bars.
    for x, z in ((-.30, .20), (.40, -.30)):
        spike(p, x, .04, z, .10, .08, 0, 0, 'eye')


def pressure_plate(p):
    block(p, 0, .03, 0, 1.24, .06, 1.24, 'secondary')
    block(p, 0, .07, 0, 1.06, .04, 1.06, 'skin', corner=.06)
    # A carved eye glyph marks the plate.
    p.prism((0, .085, 0), (0, .092, 0), .34, .30, 8, 'accent', up=Z)
    p.prism((0, .090, 0), (0, .098, 0), .12, .10, 6, 'eye', up=Z)
    for a in range(4):
        r = a*math.pi/2+math.pi/4
        block(p, math.cos(r)*.44, .088, math.sin(r)*.44, .14, .016, .05, 'eye', right=V(math.cos(r), 0, math.sin(r)), up=Y)


def lever(p):
    # A stone socle with an iron quadrant. The lever is thrown toward +Z.
    block(p, 0, .30, 0, .70, .60, .56, 'secondary', corner=.06)
    block(p, 0, .66, 0, .60, .12, .48, 'skin', corner=.04)
    axle(p, 0, .84, -.24, [(.30, 0), (.30, .06)], 'metal', 8)
    axle(p, 0, .84, .18, [(.30, 0), (.30, .06)], 'metal', 8)
    axle(p, 0, .84, -.20, [(.05, 0), (.05, .40)], 'metal', 6)
    strut(p, (0, .84, 0), (0, 1.52, .44), .045, 'metal')
    p.lathe([(.07, 0), (.08, .16), (.05, .22)], 6, 'primary', center=(0, 1.52, .44), cap_start=True, cap_end=True)
    # Chains run from the quadrant into the floor.
    strut(p, (-.26, .84, 0), (-.30, .08, -.50), .02, 'metal')
    block(p, .28, .78, .30, .08, .14, .03, 'eye')


def portcullis(p):
    # Rune piers carry a lintel. The grate hangs raised in the slot.
    for s in (-1, 1):
        block(p, s*1.45, 2.10, 0, 1.10, 4.20, .80, 'skin')
        block(p, s*1.45, .18, .04, 1.18, .36, .88, 'secondary')
        block(p, s*1.03, 1.40, 0, .26, 2.80, .90, 'secondary')
        for y in (.90, 1.70, 2.50):
            block(p, s*1.45, y, .41, .80, .06, .04, 'accent')
        p.prism((s*1.45, 3.40, .40), (s*1.45, 3.40, .44), .22, .20, 6, 'eye', up=Y)
    block(p, 0, 3.40, 0, 2.00, 1.60, .70, 'skin')
    block(p, 0, 4.10, 0, 4.0, .20, .86, 'secondary')
    block(p, 0, 2.60, .37, 2.06, .06, .06, 'accent')
    # The grate: five bars with points and two ledgers.
    for i in range(5):
        x = -.84+i*.42
        block(p, x, 3.24, .41, .07, 1.30, .07, 'metal')
        p.tube([V(x, 2.60, .41), V(x, 2.54, .41)], [.035, .030], 4, 'metal', up=Z, cap_start=True, tip_end=V(x, 2.42, .41))
    for y in (2.74, 3.40):
        block(p, 0, y, .41, 1.98, .08, .06, 'metal')
    # The windlass chain shows on the lintel face.
    for s in (-1, 1):
        strut(p, (s*.72, 3.90, .20), (s*.72, 3.42, .14), .02, 'metal')


def barricade(p):
    # A cheval-de-frise. Sharpened stakes cross a timber spine, 2.6 m long on X.
    p.prism((-1.30, .52, 0), (1.30, .52, 0), .13, .13, 6, 'primary', up=Y)
    for i, x in enumerate((-1.0, -.35, .35, 1.0)):
        a = .62 if i % 2 else -.62
        for b in (a, a+math.pi/2*(1 if a < 0 else -1)):
            dy, dz = math.cos(b), math.sin(b)
            p.tube([V(x, .52-dy*.66, -dz*.66), V(x, .52+dy*.66, dz*.66)], [.06, .055], 5, 'primary', up=X,
                   cap_start=True, tip_end=V(x, .52+dy*.98, dz*.98))
    # Iron bands and a torn banner.
    for x in (-.68, .68):
        p.prism((x-.04, .52, 0), (x+.04, .52, 0), .15, .15, 6, 'metal', up=Y)
    block(p, .10, .95, .05, .60, .44, .02, 'eye', right=V(1, 0, .2).normalized(), up=Y)


def blade(p):
    contract = make_contract(['frame', 'blade'], {'frame': None, 'blade': 'frame'},
                             {'frame': [0, 0, 0], 'blade': [0, 3.30, 0]})
    with p.skinned(pk.rigid(frame=1.0)):
        for s in (-1, 1):
            block(p, s*1.30, .18, 0, .62, .36, .86, 'secondary', corner=.06)
            block(p, s*1.30, 1.86, 0, .32, 3.20, .32, 'skin', corner=.04)
        block(p, 0, 3.52, 0, 2.94, .32, .40, 'skin')
        block(p, 0, 3.30, 0, .30, .12, .36, 'metal')
        p.prism((-.20, 3.30, 0), (.20, 3.30, 0), .07, .07, 6, 'metal', up=Y)
    with p.skinned(pk.rigid(blade=1.0)):
        strut(p, (0, 3.28, 0), (0, 1.10, 0), .05, 'metal')
        # A crescent blade swings across the path along Z... on X.
        pts = []
        for i in range(7):
            a = math.radians(-60+i*20)
            pts.append((math.sin(a)*.92, 1.30-math.cos(a)*.58+.30))
        inner = [(x*.62, y+.20) for x, y in pts]
        outline = pts + inner[::-1]
        section(p, [(x, y) for x, y in outline], -.03, .03, 'metal')
        block(p, 0, 1.18, 0, .26, .26, .14, 'primary')
    return contract


def _blade_clips(contract):
    return [sample_prop_clip(contract, 'Idle', 2.2, 16, lambda u, _t: {
        'blade': {'rot': (0.0, 0.0, 0.85*math.sin(u*math.tau))},
    })]


# ---- Monumental hall -------------------------------------------------------------------

def pillar(p):
    # A carved pillar 8.4 m high. Bands of reliefs and a glowing ward ring at mid height.
    block(p, 0, .24, 0, 1.30, .48, 1.30, 'secondary', corner=.10)
    block(p, 0, .62, 0, 1.10, .28, 1.10, 'skin', corner=.12)
    p.lathe([(.46, .76), (.42, 3.80), (.44, 4.0), (.40, 4.30), (.36, 7.30)], 8, 'skin', cap_start=True,
            band_regions=['skin', 'accent', 'primary', 'skin'])
    for y, r in ((1.30, .48), (3.96, .50), (6.20, .44)):
        p.lathe([(r, y), (r, y+.16)], 8, 'metal' if y > 5 else 'accent', cap_start=True, cap_end=True)
    # Four carved faces look out from the shaft.
    for i in range(4):
        a = i*math.pi/2
        c, s = math.cos(a), math.sin(a)
        right = V(-s, 0, c)
        block(p, c*.42, 2.50, s*.42, .40, .70, .12, 'accent', right=right, up=Y)
        block(p, c*.48, 2.58, s*.48, .26, .06, .06, 'eye', right=right, up=Y)
        block(p, c*.47, 2.30, s*.47, .14, .20, .05, 'primary', right=right, up=Y)
        spike(p, c*.40, 5.10, s*.40, .10, .60, c*.20, s*.20, 'accent')
    # The capital flares under a square abacus.
    p.lathe([(.36, 7.30), (.70, 7.86), (.74, 7.98)], 8, 'secondary', cap_end=True)
    block(p, 0, 8.19, 0, 1.56, .42, 1.56, 'skin', corner=.08)


def colonnade(p):
    # An arcade bay with a balcony above. The bay is 4 m wide and 2.6 m deep.
    with p.placed(Matrix.Translation(V(0, 0, .90))):
        archivolt(p, 2.40, 2.60, .80, .44, trim='skin', segments=7)
    # The spandrel and the deck rest on the arch.
    section(p, [(-1.56, 2.60), (-1.20, 3.40), (1.20, 3.40), (1.56, 2.60), (2.0, 2.60), (2.0, 3.94), (-2.0, 3.94),
                (-2.0, 2.60)], .70, 1.10, 'secondary')
    block(p, 0, 4.07, 0, 4.0, .26, 2.60, 'skin')
    block(p, 0, 3.86, 1.24, 4.0, .18, .24, 'accent')
    # The back wall closes the aisle. Its face has a blind lancet.
    block(p, 0, 2.0, -1.12, 4.0, 4.0, .36, 'skin')
    section(p, [(-.60, .40), (.60, .40), (.60, 2.30), (0, 2.90), (-.60, 2.30)], -.94, -.90, 'hair')
    # A ribbed aisle vault and a balustrade on the deck.
    block(p, 0, 3.60, 0, .24, .30, 2.0, 'secondary')
    for x in (-1.60, -.80, 0, .80, 1.60):
        p.lathe([(.08, 0), (.11, .30), (.06, .56), (.09, .70)], 5, 'accent', center=(x, 4.20, 1.12), cap_start=True,
                cap_end=True)
    block(p, 0, 5.0, 1.12, 4.0, .12, .22, 'skin')
    # A torch bracket on the back wall.
    block(p, 1.30, 2.90, -.88, .12, .40, .12, 'metal')
    spike(p, 1.30, 3.08, -.82, .10, .34, 0, 0, 'eye')


def colossus(p):
    # A crowned ash king stands on a stepped plinth with a great hammer, head down.
    # The figure faces +Z and the crown is 9.2 m high. Bevelled plates armour the chest, the
    # shoulders and the hips. Thin raised strips carve filigree on the plates.
    block(p, 0, .30, 0, 3.40, .60, 2.80, 'secondary')
    block(p, 0, .84, 0, 2.90, .48, 2.40, 'skin', taper=(.94, .92))
    block(p, 0, .88, 1.15, 2.30, .14, .04, 'accent')
    base = 1.08
    # Robed legs, the hem and the sabatons.
    p.lathe([(1.10, base), (1.00, base+.60), (.86, base+2.60), (.80, base+3.20)], 6, 'primary', cap_start=True,
            scale_z=.70, band_regions=['secondary', 'primary', 'primary'])
    for s in (-1, 1):
        block(p, s*.40, base+.12, .66, .42, .24, .56, 'metal', bevel=.04)
    # Hip plates hang over the robe.
    for s in (-1, 1):
        block(p, s*.48, base+2.86, .42, .62, .80, .10, 'metal', taper=(1.25, 1.0),
              right=V(1, 0, -s*.35).normalized(), up=V(0, 1, .25).normalized())
    # The belt, the chest and the shoulders.
    p.lathe([(.86, base+3.20), (.92, base+3.40), (1.04, base+4.60), (1.28, base+5.20), (.60, base+5.50)], 7, 'skin',
            scale_z=.62, cap_end=True, band_regions=['accent', 'skin', 'skin', 'metal'])
    # A bevelled breastplate with a filigree chevron and a ward gem.
    block(p, 0, base+4.46, .50, 1.36, 1.24, .20, 'metal', bevel=.05, taper=(1.16, 1.0), up=V(0, 1, -.16).normalized())
    for s in (-1, 1):
        block(p, s*.26, base+4.42, .62, .06, .62, .04, 'accent', right=V(1, s*.62, 0).normalized(),
              up=V(-s*.62, 1, 0).normalized())
    block(p, 0, base+4.98, .58, 1.10, .06, .05, 'accent')
    p.prism((0, base+4.16, .62), (0, base+4.16, .68), .12, .10, 6, 'eye', up=Y)
    for s in (-1, 1):
        p.lathe([(.48, 0), (.56, .24), (.34, .50)], 6, 'metal', center=(s*1.18, base+5.02, 0), cap_start=True,
                cap_end=True, band_regions=['accent', 'metal'])
        # Arms come down to the hammer haft.
        p.tube([V(s*1.24, base+5.00, 0), V(s*1.16, base+4.10, .40), V(s*.34, base+3.50, .92)],
               [.30, .27, .22], 4, 'skin', up=Z, cap_start=True, cap_end=True)
        block(p, s*.22, base+3.46, .96, .30, .34, .30, 'metal')
    # The bearded head bows under a spiked crown.
    p.lathe([(.30, base+5.40), (.42, base+5.70), (.40, base+6.20), (.28, base+6.44)], 6, 'skin', cap_start=True,
            cap_end=True)
    p.tube([V(0, base+5.88, .30), V(0, base+5.40, .46), V(0, base+4.90, .40)], [(.30, .12), (.26, .14), (.10, .08)],
           4, 'accent', up=Z, cap_start=True, cap_end=True)
    block(p, 0, base+6.02, .38, .44, .06, .06, 'eye')
    p.lathe([(.44, base+6.30), (.46, base+6.56)], 8, 'metal', cap_start=True, cap_end=True)
    for i in range(5):
        a = i*math.tau/5+math.pi/2
        stake(p, math.cos(a)*.40, base+6.50, math.sin(a)*.40, .08, .46, 'metal', dx=math.cos(a)*.12, dz=math.sin(a)*.12)
    # The hammer stands head down in front of the figure.
    strut(p, (0, base+.30, 1.06), (0, base+3.90, .98), .08, 'primary')
    block(p, 0, base+.40, 1.08, 1.10, .62, .62, 'metal', bevel=.06)
    block(p, 0, base+.40, 1.08, 1.16, .10, .66, 'accent')


def banner(p):
    # A war banner hangs from an iron rod. It faces +Z, 1.1 m wide and 3.2 m long.
    strut(p, (-.70, 3.30, 0), (.70, 3.30, 0), .035, 'metal')
    for s in (-1, 1):
        p.lathe([(.05, 0), (.07, .05), (.02, .14)], 5, 'metal', center=(s*.74, 3.26, 0), cap_start=True)
    cloth = []
    for y, w, dz in ((3.24, .55, 0), (2.40, .55, .04), (1.40, .52, -.02), (.40, .50, .03)):
        cloth.append((y, w, dz))
    rings = []
    for y, w, dz in cloth:
        rings.append([V(-w, y, dz-.02), V(w, y, dz-.02), V(w, y, dz+.02), V(-w, y, dz+.02)])
    p.loft(rings, 'primary', cap_start=True, band_regions=['primary', 'primary', 'primary'])
    # A swallowtail and an emblem.
    for s in (-1, 1):
        p.tube([V(s*.25, .40, .02), V(s*.25, .20, .02)], [(.25, .02), (.18, .02)], 4, 'primary', up=Z,
               cap_start=True, tip_end=V(s*.30, 0, .02))
    block(p, 0, 2.10, .05, .56, .56, .02, 'accent', right=V(1, 1, 0).normalized(), up=V(-1, 1, 0).normalized())
    block(p, 0, 2.10, .065, .22, .22, .02, 'eye', right=V(1, 1, 0).normalized(), up=V(-1, 1, 0).normalized())
    block(p, 0, 3.08, .05, 1.10, .08, .03, 'accent')
    block(p, 0, .62, .05, 1.02, .06, .03, 'accent')


def chandelier(p):
    # An iron wheel chandelier. Its chains meet a ring 3.0 m above the lowest point.
    with p.placed(Matrix.Translation(V(0, .70, 0))):
        drum(p, 0, 0, 0, [(1.0, 0), (1.06, .08), (.94, .14), (.90, .06)], 'metal', 10)
    for i in range(6):
        a = i*math.tau/6
        x, z = math.cos(a)*1.02, math.sin(a)*1.02
        drum(p, x, .84, z, [(.045, 0), (.045, .22)], 'accent', 5)
        stake(p, x, 1.06, z, .045, .16, 'eye')
    for i in range(3):
        a = i*math.tau/3
        strut(p, (math.cos(a)*.98, .86, math.sin(a)*.98), (0, 2.90, 0), .018, 'metal')
    drum(p, 0, 2.84, 0, [(.12, 0), (.12, .16)], 'metal', 6)
    # A drip finial hangs under the hub and sets the lowest point.
    strut(p, (0, .70, 0), (0, 2.84, 0), .025, 'metal')
    p.lathe([(.16, .40), (.20, .56), (.10, .70)], 6, 'metal', cap_end=True, tip_start=V(0, 0, 0))


# ---- Story debris ----------------------------------------------------------------------

def smashed_crate(p):
    # One crate stands with a staved side. A second has burst open on the floor.
    block(p, -.30, .36, -.10, .72, .72, .72, 'primary', corner=.02)
    for y in (.08, .64):
        block(p, -.30, y, -.10, .76, .08, .76, 'secondary')
    for x in (-.64, .04):
        block(p, x, .36, .26, .08, .72, .08, 'secondary')
    block(p, -.30, .40, .27, .40, .30, .04, 'secondary', ao=-.30)
    # The broken crate: two boards still standing, the rest splayed.
    block(p, .62, .06, .40, .70, .12, .64, 'primary')
    for x, z, a, length in ((.46, .80, .4, .80), (.95, .10, 1.7, .70), (.20, -.62, 2.6, .76), (1.00, .70, -.6, .64)):
        block(p, x, .03, z, length, .04, .14, 'primary', right=V(math.cos(a), 0, math.sin(a)), up=Y)
    block(p, .31, .34, .40, .06, .56, .60, 'primary')
    block(p, .62, .34, .70, .64, .56, .06, 'primary', right=V(1, 0, .12).normalized(), up=V(0, 1, .2).normalized())
    for x, z in ((.66, .38), (.78, .24), (.55, .22)):
        drum(p, x, .12, z, [(.10, 0), (.08, .10)], 'accent', 5)


def broken_barrel(p):
    # A standing barrel and one split on its side with spilled grain.
    p.lathe([(.32, 0), (.38, .40), (.32, .80)], 8, 'primary', cap_start=True, cap_end=True, center=(-.40, 0, -.10),
            band_regions=['primary', 'primary'])
    for y in (.14, .66):
        p.lathe([(.36, y), (.37, y+.06)], 8, 'metal', center=(-.40, 0, -.10), cap_start=True, cap_end=True)
    with p.placed(Matrix.Translation(V(.42, .33, .20)) @ Matrix.Rotation(math.pi/2, 4, 'Z') @
                  Matrix.Rotation(.5, 4, 'X')):
        p.lathe([(.32, -.40), (.38, 0), (.32, .40)], 8, 'primary', cap_start=True,
                band_regions=['primary', 'primary'], omitted_cells=((0, 2), (0, 3), (1, 2), (1, 3)))
        p.lathe([(.36, .14), (.37, .20)], 8, 'metal', cap_start=False, cap_end=False)
    p.lathe([(.60, 0), (.40, .07), (.08, .12)], 7, 'accent', center=(.80, 0, .70), cap_end=True, scale_z=.70)
    for x, z, a in ((-.10, .60, .3), (.10, .80, 1.4)):
        block(p, x, .025, z, .60, .05, .10, 'primary', right=V(math.cos(a), 0, math.sin(a)), up=Y)


def weapon_rack(p):
    # A timber rack with two spears, an axe and a sword. One slot is empty.
    for x in (-.80, .80):
        block(p, x, .80, 0, .12, 1.60, .12, 'primary')
        block(p, x, .06, 0, .30, .12, .54, 'secondary')
    for y, z in ((.40, .10), (1.36, -.04)):
        block(p, 0, y, z, 1.72, .10, .12, 'primary')
    for i, x in enumerate((-.50, -.15, .20, .55)):
        block(p, x, 1.40, .06, .05, .08, .10, 'metal')
    for x, lean in ((-.50, .04), (-.15, -.02)):
        strut(p, (x, .46, .14), (x+lean, 2.10, .00), .025, 'primary')
        p.tube([V(x+lean, 2.08, 0), V(x+lean, 2.20, 0)], [.05, .04], 4, 'metal', up=Z, cap_start=True,
               tip_end=V(x+lean*1.1, 2.40, 0))
    strut(p, (.55, .46, .14), (.56, 1.86, .02), .03, 'primary')
    block(p, .66, 1.72, .02, .26, .30, .03, 'metal', taper=(1.5, 1.0))
    block(p, .20, 1.06, .12, .06, 1.10, .02, 'metal', taper=(.4, 1.0))
    block(p, .20, 1.66, .12, .26, .05, .06, 'metal')
    block(p, .20, 1.80, .12, .05, .22, .05, 'primary')
    # A round shield leans on the foot.
    with p.placed(Matrix.Translation(V(-.40, .36, .32)) @ Matrix.Rotation(-1.30, 4, 'X')):
        drum(p, 0, 0, 0, [(.34, 0), (.36, .04), (.12, .07)], 'primary', 8)


def bone_pile(p):
    rng = random.Random(461)
    p.lathe([(.80, 0), (.62, .16), (.30, .30), (.06, .34)], 8, 'accent', cap_start=True, cap_end=True, scale_z=.80,
            band_regions=['secondary', 'accent', 'accent'])
    for i in range(9):
        a = rng.uniform(0, math.tau)
        r = rng.uniform(.10, .70)
        x, z = math.cos(a)*r, math.sin(a)*r
        y = .30-r*.32
        b = rng.uniform(0, math.tau)
        length = rng.uniform(.40, .70)
        dx, dz = math.cos(b)*length/2, math.sin(b)*length/2
        strut(p, (x-dx, y, z-dz), (x+dx, y+.05, z+dz), .035, 'accent')
        drum(p, x+dx, y, z+dz, [(.06, -.03), (.06, .06)], 'accent', 4)
    # Skulls with dark sockets sit on the heap.
    for x, z, y, turn in ((0, .05, .30, 0), (.42, -.30, .14, 1.0), (-.46, .30, .12, -.6)):
        p.lathe([(.08, 0), (.13, .05), (.14, .14), (.09, .22)], 6, 'accent', center=(x, y, z), cap_start=True,
                cap_end=True)
        c, s = math.cos(turn), math.sin(turn)
        for side in (-1, 1):
            block(p, x+s*.13+c*side*.05, y+.12, z+c*.13-s*side*.05, .05, .05, .02, 'secondary', ao=-.20,
                  right=V(c, 0, -s), up=Y)
    for x, z in ((.70, .40), (-.60, -.50)):
        strut(p, (x-.18, .03, z), (x+.18, .03, z+.08), .03, 'accent')


def debris(p):
    # Floor scatter for a 2.4 m patch: broken flags, splinters, a dropped helm and stones.
    rng = random.Random(471)
    for i in range(6):
        x, z = rng.uniform(-1.0, 1.0), rng.uniform(-1.0, 1.0)
        a = rng.uniform(0, math.pi)
        block(p, x, .02, z, rng.uniform(.24, .44), .04, rng.uniform(.18, .30), ('skin', 'primary', 'secondary')[i % 3],
              right=V(math.cos(a), 0, math.sin(a)), up=Y)
    for i in range(4):
        x, z = rng.uniform(-1.0, 1.0), rng.uniform(-1.0, 1.0)
        rock(p, x, 0, z, .14+.04*i, .12+.03*i, .12, 472+i, 'skin', 5)
    for x, z, a in ((-.70, .60, .7), (.50, -.80, 2.2), (.90, .30, 1.2)):
        block(p, x, .02, z, .56, .03, .06, 'primary', right=V(math.cos(a), 0, math.sin(a)), up=Y)
    p.lathe([(.15, 0), (.17, .10), (.13, .22), (.04, .26)], 7, 'metal', center=(.20, 0, .40), cap_start=True,
            cap_end=True)
    block(p, .20, .14, .55, .06, .10, .03, 'secondary', ao=-.20)


# ---- Catacomb ----------------------------------------------------------------------

def catacomb_wall(p):
    # Burial niches in three tiers. Glowing shelf fungi grow from the seams.
    block(p, 0, 2.10, -.10, 4.0, 4.20, .50, 'skin')
    block(p, 0, .18, .10, 4.0, .36, .40, 'secondary')
    block(p, 0, 4.06, .06, 4.0, .28, .40, 'secondary')
    for row, y in enumerate((.70, 1.70, 2.70)):
        for col in range(3):
            x = -1.30+col*1.30
            section(p, [(x-.50, y), (x+.50, y), (x+.50, y+.56), (x, y+.74), (x-.50, y+.56)], .10, .16, 'secondary', -.30)
            if (row+col) % 2 == 0:
                # A skull rests in the niche.
                p.lathe([(.08, 0), (.12, .09), (.07, .19)], 5, 'accent', center=(x-.12, y, .18),
                        cap_start=True, cap_end=True)
                strut(p, (x+.02, y+.03, .22), (x+.40, y+.03, .14), .03, 'accent')
            else:
                block(p, x, y+.10, .19, .82, .18, .12, 'primary', corner=.03)
        block(p, 0, y-.06, .19, 4.0, .10, .12, 'skin')
    for x, y, r in ((-1.70, 1.40, .30), (1.74, 2.50, .26), (.62, 3.60, .28)):
        p.lathe([(r*.2, 0), (r, .05), (r*.3, .12)], 5, 'hair', center=(x, y, .20), scale_z=.6,
                cap_start=True, cap_end=True)
        p.lathe([(r*.5, .03), (r*.5, .06)], 5, 'eye', center=(x, y, .26), scale_z=.5, cap_start=True, cap_end=True)


def flooded_floor(p):
    # Still water fills the cell. A raised causeway of flags runs along Z.
    block(p, 0, .03, 0, 4, .06, 4, 'secondary')
    block(p, 0, .085, 0, 3.98, .01, 3.98, 'hair', ao=.10)
    for row in range(4):
        widths = (.52, .56, .52) if row % 2 else (.80, .80)
        edge = -.80
        for width in widths:
            block(p, edge+width/2, .12, row-1.5, width-.02, .08, .97, 'skin', corner=.03, ao=-.03*(row % 2))
            edge += width
    for s in (-1, 1):
        block(p, s*.86, .10, 0, .10, .12, 4.0, 'primary')
    # Stepping stones and drowned bones break the water.
    for x, z, size, seed in ((-1.50, -1.10, .30, 481), (1.40, .80, .36, 482), (-1.30, 1.40, .24, 483)):
        rock(p, x, .02, z, size, .16, size*.8, seed, 'skin', 5)
    strut(p, (1.20, .09, -1.20), (1.70, .10, -.90), .03, 'accent')
    for x, z in ((-1.4, .20), (1.5, -.30)):
        drum(p, x, .088, z, [(.20, 0), (.18, .004)], 'eye', 6)


def fungus_glow(p):
    # A cluster of glowing shelf fungi and tall caps. The glow pool lights the floor.
    glow_pool(p, 491, 1.10, n=8, bands=(('eye', .10), ('accent', .02), ('primary', -.04), ('skin', -.08)))
    for x, z, h, r, lean in ((0, 0, 1.70, .52, .10), (.48, .30, 1.06, .36, -.08), (-.42, .26, .78, .30, .06),
                             (.20, -.46, .56, .24, 0)):
        p.tube([V(x, 0, z), V(x+lean*.5, h*.5, z), V(x+lean, h*.92, z)], [r*.30, r*.22, r*.18], 6, 'accent',
               up=Z, cap_start=True, cap_end=True)
        p.lathe([(r*.20, h*.90), (r, h*.86), (r*.90, h*.96), (r*.36, h*1.06)], 7, 'hair', center=(x+lean, 0, z),
                cap_start=True, tip_end=V(x+lean, h*1.10, z))
        p.lathe([(r*.86, h*.86), (r*.70, h*.84)], 7, 'eye', center=(x+lean, 0, z), cap_end=True)
    for x, z in ((-.70, -.30), (.70, -.10)):
        spike(p, x, 0, z, .06, .26, 0, 0, 'eye')


# ---- Registration --------------------------------------------------------------------

ENVIRONMENT_PROPS = []
ANIMATED_PROPS = []


def register(name, label, build, *args):
    def builder(part):
        build(part, *args)
    builder.__name__ = 'prop_monsters_env_' + name
    ENVIRONMENT_PROPS.append((builder, label))


register('cavern_roof_mound', 'Cavern Roof Mound', roof_mound, 391, False)
register('cavern_roof_knoll', 'Cavern Roof Knoll', roof_mound, 385, False)
register('cavern_roof_drip', 'Cavern Roof Dripstone', roof_mound, 397, True)
register('cavern_roof_rim', 'Cavern Roof Rim', roof_rim)
register('cavern_roof_corner', 'Cavern Roof Rounded Corner', roof_corner)
register('rift_rim_low', 'Low Rift Rim', rim_low)
register('rift_rim_low_cove', 'Low Rift Rim Cove', rim_low_cove)
register('glow_pool_ember', 'Ember Glow Pool', glow_pool, 501, 1.50)
register('glow_pool_crystal', 'Crystal Glow Pool', glow_pool, 502, 1.40)
register('glow_card_ember', 'Ember Light Card', light_card, 503, 2.60, 3.40)
register('glow_card_crystal', 'Crystal Light Card', light_card, 504, 2.20, 2.80)
register('trap_spike_pit', 'Spike Pit Floor', spike_pit)
register('trap_floor_grate', 'Ember Floor Grate', floor_grate)
register('trap_pressure_plate', 'Glyph Pressure Plate', pressure_plate)
register('trap_lever', 'Iron Trap Lever', lever)
register('trap_portcullis', 'Rune Portcullis Gate', portcullis)
register('trap_barricade', 'Spiked Timber Barricade', barricade)
register('hall_pillar_carved', 'Carved Hall Pillar', pillar)
register('hall_colonnade_bay', 'Colonnade Balcony Bay', colonnade)
register('hall_colossus', 'Ash King Colossus', colossus)
register('hall_banner', 'Hanging War Banner', banner)
register('hall_chandelier', 'Iron Wheel Chandelier', chandelier)
register('story_crate_smashed', 'Smashed Supply Crates', smashed_crate)
register('story_barrel_broken', 'Split Grain Barrels', broken_barrel)
register('story_weapon_rack', 'Raided Weapon Rack', weapon_rack)
register('story_bone_pile', 'Skull and Bone Pile', bone_pile)
register('story_debris', 'Battle Debris Scatter', debris)
register('catacomb_niche_wall', 'Catacomb Niche Wall', catacomb_wall)
register('catacomb_flooded_floor', 'Flooded Catacomb Floor', flooded_floor)
register('catacomb_fungus_glow', 'Glowing Catacomb Fungi', fungus_glow)


def prop_monsters_env_trap_swing_blade(part):
    return blade(part)


ANIMATED_PROPS.append((prop_monsters_env_trap_swing_blade, _blade_clips, 'Swinging Blade Trap'))
