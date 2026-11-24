"""Cavern domes, closure curtains, dungeon furnishings and the Lanternroot grotto set for
run-chisel-monsters.

Units are metres, Y up. The build moves each prop so that its lowest point is at Y = 0 and
centres it on X and Z. The notes below give the native frame before that move.

- Cavern domes close a large open cavern. The span covers an 8 x 8 m area and the ridge a
  4 x 8 m area (long on Z). Each has 0.45 m of overlap on each side. The lowest point is the
  rim, so set the position Y to the rim height. The underside rises 2.6 m to the middle and
  no stalactite hangs below the rim. Set the rim above the tallest piece under it.
- A closure curtain is a hanging rock face 8.6 m wide and 8 m high. It faces +Z and is about
  1.5 m deep. Its lowest point is the bottom edge, which rises up to 0.35 m between its points. Hang it from a roof down behind a wall
  top or a low rim so the cavern has no open edge at eye level. The short curtain is 4.6 m wide
  and 5 m high. Tag both with hideWithRoof and keep their bottom more than 0.5 m above the
  nearest walking floor.
- The roof ridge is a 4 x 8 m cavern roof lid on the cavern roof datum (see the halls module).
- Furnishings stand on a floor at Y = 0. Beds, chests, racks and stands face +Z.
- Grotto walls are 4 m long, 4.2 m high and face +Z. Their back is at Z = -0.9. The cove
  turns a concave corner on a 4 m radius about (2, 2): it joins a wall that faces +Z at
  Z = -2 and a wall that faces +X at X = -2. The arch has a clear opening 2.4 m wide and
  3.0 m high along Z. The alcove wall has a niche 1.6 m wide.
- Grotto floors fill a 4 x 4 m cell. The dry walking surface is at 0.16 m. Water lies at
  0.06 m. The shore floor is dry for Z < 0 and water for Z > 0. The bridge runs along Z over
  one water cell. Its ends meet the floors at 0.16 m and its deck rises to 0.50 m.
"""

import math
import random

from mathutils import Matrix
from polykit import V, X, Y, Z
from props_environment_monsters import drum, section
from props_environment_monsters_chasm import axle
from props_environment_monsters_halls import stake
from props_environment_monsters_vaults import coin, gem, hang
from props_monsters_quarry import block, rock, spike, strut


# ---- Cavern domes ------------------------------------------------------------------------

def _rect_outline(hx, hz, seed, per_side, ragged):
    """Points round a rectangle, counter-clockwise from (-hx, -hz). Mid points move in by up to
    `ragged` so the rim reads as rock."""
    rng = random.Random(seed)
    corners = [(-hx, -hz), (hx, -hz), (hx, hz), (-hx, hz)]
    normals = [(0, -1), (1, 0), (0, 1), (-1, 0)]
    points = []
    for side in range(4):
        (x0, z0), (x1, z1) = corners[side], corners[(side+1) % 4]
        nx, nz = normals[side]
        for k in range(per_side):
            t = k/per_side
            inset = 0 if k == 0 else rng.uniform(0, ragged)
            points.append((x0+(x1-x0)*t-nx*inset, z0+(z1-z0)*t-nz*inset))
    return points


def dome(p, hx, hz, seed, stalactites, boulders, seep=False, crown=1.0, lean_range=.8):
    """A rock dome. The rim is the lowest point (Y = 0). The underside rises to the middle."""
    rng = random.Random(seed)
    outline = _rect_outline(hx, hz, seed, 6 if max(hx, hz) > 3 else 4, .55)
    lean = (rng.uniform(-lean_range, lean_range), rng.uniform(-lean_range, lean_range))

    def ring(scale, y0, y1, shift=(0.0, 0.0), wobble=0.0):
        out = []
        for i, (x, z) in enumerate(outline):
            k = scale*(1+rng.uniform(-wobble, wobble))
            out.append(V(shift[0]+x*k, rng.uniform(y0, y1), shift[1]+z*k))
        return out

    rim = ring(1.0, 0.0, .24)
    rim[0] = V(rim[0].x, 0.0, rim[0].z)
    rings = [
        ring(.36, 2.30, 2.70, wobble=.16),
        ring(.70, 1.50, 1.90, wobble=.08),
        rim,
        ring(.94, 1.00, 1.40, wobble=.04),
        ring(.66, 1.2+1.0*crown, 1.2+1.5*crown, (lean[0]*.4, lean[1]*.4), .12),
        ring(.32, 1.2+1.8*crown, 1.2+2.2*crown, lean, .20),
    ]
    p.loft(rings, 'skin', band_regions=['hair', 'secondary', 'primary', 'skin', 'skin'],
           band_ao=[-.02, -.06, -.04, .00, .06],
           tip_start=V(0, 2.75, 0), tip_end=V(lean[0]*1.1, 1.2+2.35*crown, lean[1]*1.1))
    # Stalactites hang from the underside. No tip reaches below the rim.
    for k, (sx, sz, length, r) in enumerate(stalactites):
        fx, fz = abs(sx)/hx, abs(sz)/hz
        # The root sits inside the shell, so the cone never hangs free of the underside.
        root = 2.5-1.6*max(fx, fz)**1.4
        hang(p, sx, root+.20, sz, r, min(length, root-.30)+.20, 6, ('secondary', 'hair', 'skin')[k % 3])
    for k, (bx, bz, size) in enumerate(boulders):
        # The boulder base sinks into the crown.
        rock(p, bx+lean[0]*.5, 1.2+1.4*crown-.30, bz+lean[1]*.5, size, size*.70+.30, size*.85, seed+k+7, ('skin', 'hair')[k % 2], 6)
    if seep:
        p.tube([V(-hx*.55, 1.70, -hz*.20), V(-hx*.10, 2.20, hz*.05), V(hx*.40, 1.90, hz*.30)],
               [.06, .08, .06], 4, 'eye', up=Y, cap_start=True, cap_end=True)


def dome_span(p):
    dome(p, 4.45, 4.45, 711,
         [(-1.2, .8, 1.8, .34), (1.5, -1.3, 1.3, .28), (.4, 1.9, 1.0, .22), (-2.3, -1.6, .9, .24),
          (2.4, 1.6, .8, .20)],
         [(.4, .2, 1.3), (-1.4, -.9, .8)])


def dome_crown(p):
    dome(p, 4.45, 4.45, 723,
         [(.3, -.4, 2.0, .38), (-1.9, 1.3, 1.1, .26), (1.8, .9, 1.2, .26), (-.9, -2.4, .8, .20)],
         [(-.6, .5, 1.1), (1.3, -1.1, .9)], seep=True)


def dome_slump(p):
    # A low, strongly leaning crown with a spill of crags on top.
    dome(p, 4.45, 4.45, 761,
         [(-.9, -.6, 1.6, .30), (1.7, 1.2, 1.1, .24), (-2.0, 1.9, .8, .20), (1.2, -2.1, 1.0, .22)],
         [(1.6, 1.0, 1.0), (2.2, -.4, .7), (-.4, 1.8, .6)], crown=.65, lean_range=1.8)


def dome_spur(p):
    # A tall crown that rises into a broken rock spur.
    dome(p, 4.45, 4.45, 773,
         [(.8, .9, 1.7, .32), (-1.6, -1.0, 1.2, .26), (2.2, -1.8, .8, .20), (-2.3, 2.0, .9, .22)],
         [(-.3, .2, 1.1), (.9, -.8, .6)], crown=1.45, lean_range=.6)
    spike(p, -.2, 4.2, .1, .55, 1.6, .3, -.2, 'skin')


def dome_ridge(p):
    dome(p, 2.45, 4.45, 737,
         [(-.4, 1.4, 1.4, .28), (.6, -1.6, 1.1, .24), (-.8, -.3, .9, .20)],
         [(.2, -.6, .9)])


# ---- Cavern vaults -----------------------------------------------------------------------
#
# A vault is a 12 x 12 m piece of one continuous cavern roof. Its grid runs from -6.2 to 6.2, so
# neighbours on a 12 m grid overlap by 0.4 m. A joined side keeps one underside height (VAULT_JOIN_UNDER)
# and one top height (VAULT_JOIN_TOP) over its full length, so the roof reads as one mass across the
# seams. Inside, two or three broad off-centre swells lift the top and the underside. An outer side
# drops to a broken rim: the underside comes down to the datum and a ragged lip hangs up to
# VAULT_SKIRT below it. The lip reaches up to VAULT_LIP out from the grid edge, so it overhangs the
# top of a closure curtain hung behind the wall line.
#
# Native frame: the datum (the lowest underside of the open roof) is at Y = VAULT_SKIRT and the
# lowest lip point at Y = 0, so set the position Y to the datum height minus VAULT_SKIRT. A corner
# piece has outer sides -X and -Z, and an edge piece has outer side -Z. The build centres each piece on
# its bounds, so the centre moves VAULT_LIP / 2 (0.8 m) toward each outer side: add that to the
# position.

VAULT_HALF = 6.2
VAULT_SKIRT = 1.6
VAULT_JOIN_UNDER = 1.2
VAULT_JOIN_TOP = 3.2
VAULT_LIP = 1.6


def vault(p, seed, outer):
    rng = random.Random(seed)
    n = 6
    half = VAULT_HALF
    step = 2*half/n
    D = VAULT_SKIRT
    open_nx, open_nz = 'nx' in outer, 'nz' in outer

    def on_joined(i, j):
        return (i == 0 and not open_nx) or i == n or (j == 0 and not open_nz) or j == n

    def on_outer(i, j):
        return (i == 0 and open_nx) or (j == 0 and open_nz)

    def weight(x, z):
        reach = [half-x, half-z]
        if not open_nx:
            reach.append(x+half)
        if not open_nz:
            reach.append(z+half)
        return max(0.0, min(1.0, min(reach)/3.0))

    # One large swell and two smaller ones, all off the centre.
    angle = rng.uniform(0, math.tau)
    swells = [(math.cos(angle)*rng.uniform(1.6, 3.2), math.sin(angle)*rng.uniform(1.6, 3.2),
               rng.uniform(1.6, 2.6), rng.uniform(2.4, 3.4))]
    swells += [(rng.uniform(-4, 4), rng.uniform(-4, 4), rng.uniform(-.5, 1.3), rng.uniform(1.6, 2.6))
               for _ in range(2)]
    hollows = [(swells[0][0]+rng.uniform(-1, 1), swells[0][1]+rng.uniform(-1, 1), rng.uniform(.9, 1.7),
                rng.uniform(2.2, 3.2)),
               (rng.uniform(-4, 4), rng.uniform(-4, 4), rng.uniform(-.8, .3), rng.uniform(1.6, 2.4))]

    def field(bumps, x, z):
        return sum(a*math.exp(-((x-bx)**2+(z-bz)**2)/s**2) for bx, bz, a, s in bumps)

    pos, top, under = {}, {}, {}
    for i in range(n+1):
        for j in range(n+1):
            x, z = -half+i*step, -half+j*step
            if 0 < i < n and 0 < j < n:
                x += rng.uniform(-.45, .45)
                z += rng.uniform(-.45, .45)
            if on_joined(i, j):
                t, u = VAULT_JOIN_TOP, VAULT_JOIN_UNDER
            elif on_outer(i, j):
                t, u = rng.uniform(1.3, 3.0), rng.uniform(0.0, .40)
            else:
                w = weight(x, z)
                t = VAULT_JOIN_TOP+w*(field(swells, x, z)+rng.uniform(-.35, .35))
                u = VAULT_JOIN_UNDER+w*(field(hollows, x, z)+rng.uniform(-.25, .25))
                u = max(.30, min(u, t-.85))
            pos[i, j] = (x, z)
            top[i, j] = D+t
            under[i, j] = D+u

    top_id = {k: p.vert(V(x, top[k], z)) for k, (x, z) in pos.items()}
    under_id = {k: p.vert(V(x, under[k], z)) for k, (x, z) in pos.items()}
    up, down = V(0, 1, 0), V(0, -1, 0)
    for i in range(n):
        for j in range(n):
            quad = [(i, j), (i+1, j), (i+1, j+1), (i, j+1)]
            if rng.random() < .5:
                tris = [(quad[0], quad[1], quad[2]), (quad[0], quad[2], quad[3])]
            else:
                tris = [(quad[0], quad[1], quad[3]), (quad[1], quad[2], quad[3])]
            for tri in tris:
                height = sum(top[k] for k in tri)/3-D
                pick = rng.random()
                region = 'hair' if pick < .06 and height < VAULT_JOIN_TOP else 'primary' if pick < .18 else 'skin'
                p.face([top_id[k] for k in tri], region, toward=up, ao=(height-VAULT_JOIN_TOP)*.03+rng.uniform(-.03, .03))
                p.face([under_id[k] for k in tri], rng.choice(('secondary', 'secondary', 'hair', 'skin')),
                       toward=down, ao=rng.uniform(-.08, .03))

    # The broken rim and its hanging lip run along the outer sides.
    path = []
    if open_nz:
        path += [((i, 0), (0.0, -1.0)) for i in range(n, -1, -1)]
    if open_nx:
        start = 1 if open_nz else 0
        if open_nz:
            path[-1] = ((0, 0), (-.7071, -.7071))
        path += [((0, j), (-1.0, 0.0)) for j in range(start, n+1)]
    rims = []
    for k, (key, (dx, dz)) in enumerate(path):
        x, z = pos[key]
        end = k in (0, len(path)-1)
        reach = VAULT_LIP if end else rng.uniform(.75, 1.0)*VAULT_LIP
        bottom = 0.0 if end else D-VAULT_SKIRT*rng.uniform(.45, 1.0)
        mid = D+(top[key]-D)*rng.uniform(.45, .70)
        rims.append((
            under_id[key],
            p.vert(V(x+dx*reach*.85, bottom, z+dz*reach*.85)),
            p.vert(V(x+dx*reach, mid, z+dz*reach)),
            top_id[key],
            (dx, dz)))
    for a, b in zip(rims, rims[1:]):
        dx, dz = (a[4][0]+b[4][0])/2, (a[4][1]+b[4][1])/2
        outward = V(dx, 0, dz)
        bands = ((0, 1, -outward, 'secondary'), (1, 2, outward, 'secondary'), (2, 3, outward+V(0, .6, 0), 'skin'))
        for lo, hi, facing, region in bands:
            p.face((a[lo], b[lo], b[hi]), region, toward=facing, ao=rng.uniform(-.08, .02))
            p.face((a[lo], b[hi], a[hi]), region, toward=facing, ao=rng.uniform(-.08, .02))

    # Dripstones hang from the underside. Each roots inside the shell, and no tip reaches the datum.
    inner = [(i, j) for i in range(1, n) for j in range(1, n)]
    rng.shuffle(inner)
    for k, key in enumerate(inner[:7]):
        x, z = pos[key]
        room = under[key]-D-.15
        if room < .5:
            continue
        hang(p, x, under[key]+.15, z, rng.uniform(.18, .32), min(rng.uniform(.6, 1.7), room)+.15, 5,
             ('secondary', 'hair', 'skin')[k % 3])
    # Two crags break the top.
    for k, key in enumerate(inner[7:9]):
        x, z = pos[key]
        size = rng.uniform(.6, 1.1)
        rock(p, x, top[key]-.35, z, size, size*.9+.35, size*.8, seed+40+k, ('skin', 'hair')[k], 6)


def vault_corner_a(p):
    vault(p, 1201, {'nx', 'nz'})


def vault_corner_b(p):
    vault(p, 1213, {'nx', 'nz'})


def vault_edge_a(p):
    vault(p, 1227, {'nz'})


def vault_edge_b(p):
    vault(p, 1231, {'nz'})


def vault_inner(p):
    vault(p, 1249, set())


# ---- Closure curtains --------------------------------------------------------------------

def curtain(p, seed, width, height, columns, rows, drips):
    """A hanging rock face. Rings run round the horizontal section at each height. The front faces
    +Z. The back bulges out by up to 0.8 m between the ends, and the top edge is uneven, so the
    back reads as rock from the roof view. The bottom edge is ragged and is the lowest point."""
    rng = random.Random(seed)
    half = width/2
    front_x = [-half+width*i/(columns-1) for i in range(columns)]
    bottoms = [rng.uniform(0, .35) for _ in front_x]
    bottoms[columns//2] = 0.0
    crest = [0.0]+[rng.uniform(-.5, .2) for _ in front_x[1:-1]]+[0.0]
    back_shape = [rng.uniform(.4, 1.0) for _ in front_x]
    rings = []
    for r in range(rows):
        t = r/(rows-1)
        front, back = [], []
        for i, x in enumerate(front_x):
            base = bottoms[i]*(1-t)
            y = base+(height-base)*t+(rng.uniform(-.25, .25) if 0 < r < rows-1 else 0)+crest[i]*t*t
            bulge = .35*math.sin(t*math.pi)+rng.uniform(-.25, .30)
            inner = 0 < i < columns-1
            edge = 1 if inner else .4
            dx = rng.uniform(-.12, .12)*edge*inner
            front.append(V(x+dx, y, bulge*edge))
            swell = (.55*math.sin(t*math.pi)*back_shape[i]+rng.uniform(-.10, .25))*inner
            back.append(V(x+dx*.5, y if 0 < r < rows-1 else bottoms[i]*(1-t)*.5+(height+crest[i])*t,
                          -1.20-swell))
        rings.append(front+back[::-1])
    # One rock colour with a darker foot; the shade ramp, not colour bands, carries the height.
    regions = ['secondary']+['skin']*(rows-2)
    p.loft(rings, 'skin', band_regions=regions, band_ao=[-.08, -.04, -.02, .0, .02, .03, .04, .05][:rows-1],
           cap_start=True, cap_end=True)
    for k, (x, length, r) in enumerate(drips):
        i = min(range(columns), key=lambda j: abs(front_x[j]-x))
        # A drip stops above the bottom of the rock, so the rock edge is the lowest point.
        root = bottoms[i]+.60
        hang(p, x, root, .05, r, min(length, root-.04), 5, ('secondary', 'hair')[k % 2])


def curtain_tall(p):
    curtain(p, 741, 8.6, 8.0, 11, 7, [(-2.6, 1.0, .26), (-.4, 1.5, .30), (2.2, 1.1, .24), (3.4, .7, .20)])


def curtain_short(p):
    curtain(p, 743, 4.6, 5.0, 7, 5, [(-1.0, .9, .22), (.9, 1.2, .26)])


# ---- Roof ridge ----------------------------------------------------------------------------

def roof_ridge(p):
    # A 4 x 8 m roof lid on the cavern roof datum. It breaks the 4 m rhythm of the mounds.
    from props_environment_monsters_halls import lid, DATUM
    rng = random.Random(751)
    outline = []
    for x, z in _rect_outline(2.3, 4.3, 751, 5, .45):
        outline.append((x, z, 0))
    stal = [(-.6, -1.2, DATUM+.84, .30), (.7, 1.6, 1.40, .26), (-.3, 2.8, .90, .20), (.8, -2.9, 1.10, .22)]
    lid(p, outline, 751, 0, stal, [(.3, -1.4, .90), (-.4, 1.8, .70)], centre=(0, 0),
        lean=(rng.uniform(-.4, .4), rng.uniform(-1.2, 1.2)))


# ---- Furnishings ---------------------------------------------------------------------------

def bunk(p):
    # A two-tier timber bunk 2.1 m long on Z. The berths are at 0.42 m and 1.38 m.
    for x in (-.50, .50):
        for z in (-1.0, 1.0):
            block(p, x, .90, z, .10, 1.80, .10, 'primary')
    for y in (.36, 1.32):
        for x in (-.50, .50):
            block(p, x, y, 0, .08, .12, 2.10, 'primary')
        block(p, 0, y+.02, 0, .92, .05, 1.96, 'secondary')
        # A straw mattress, a rolled pillow and a fur blanket.
        block(p, 0, y+.10, 0, .86, .12, 1.90, 'accent', bevel=.03)
        block(p, 0, y+.20, -.78, .62, .10, .26, 'accent', bevel=.03, ao=.06)
        block(p, .02, y+.18, .30, .90, .06, 1.10, 'hair', ao=-.02)
    block(p, 0, 1.78, -1.0, 1.10, .14, .10, 'primary')
    block(p, 0, 1.78, 1.0, 1.10, .14, .10, 'primary')
    # A ladder on the open side and a boot pair on the floor.
    for z in (.62, .98):
        block(p, .58, .95, z, .05, 1.70, .05, 'primary')
    for y in (.30, .70, 1.10, 1.50):
        block(p, .58, y, .80, .05, .04, .40, 'primary')
    for z in (-.30, -.08):
        block(p, .72, .10, z, .14, .20, .26, 'secondary')
    block(p, -.20, .52, -1.04, .40, .30, .03, 'metal')


def cot(p):
    # A single fur-draped cot with a footlocker, 2.0 m long on Z.
    for x in (-.44, .44):
        for z in (-.92, .92):
            block(p, x, .22, z, .10, .44, .10, 'primary')
        block(p, x, .40, 0, .08, .10, 1.94, 'primary')
    block(p, 0, .48, 0, .86, .10, 1.86, 'accent', bevel=.03)
    block(p, 0, .58, -.74, .58, .10, .28, 'accent', bevel=.03, ao=.06)
    # A fur blanket drapes over both rails.
    block(p, 0, .56, .15, .96, .06, 1.30, 'hair')
    for s in (-1, 1):
        block(p, s*.49, .42, .15, .03, .26, 1.30, 'hair', ao=-.04)
    block(p, 0, .58, -.98, .96, .32, .10, 'primary')
    block(p, 0, .20, 1.30, .80, .40, .46, 'primary', corner=.02)
    block(p, 0, .42, 1.30, .84, .06, .50, 'metal')
    block(p, 0, .30, 1.54, .14, .12, .03, 'metal')


def ornate_chest(p):
    # A barrel-lidded chest with iron corners, a gem lock and lion feet.
    for x in (-.52, .52):
        for z in (-.30, .30):
            drum(p, x, 0, z, [(.07, 0), (.09, .06), (.06, .10)], 'metal', 5)
    block(p, 0, .38, 0, 1.12, .56, .70, 'primary', corner=.02)
    block(p, 0, .13, 0, 1.18, .08, .76, 'secondary')
    block(p, 0, .64, 0, 1.18, .06, .76, 'metal')
    arch = [(.57, .66), (.50, .78), (.30, .88), (0, .91), (-.30, .88), (-.50, .78), (-.57, .66)]
    section(p, arch, -.35, .35, 'primary')
    for x in (-.40, 0, .40):
        top = .80+.10*(1-abs(x)/.4)
        section(p, [(x-.05, .66), (x+.05, .66), (x+.05, top), (x-.05, top)], -.37, .37, 'metal')
    for x in (-.56, .56):
        for z in (-.35, .35):
            block(p, x, .38, z, .06, .58, .06, 'metal')
    block(p, 0, .56, .37, .22, .24, .04, 'accent')
    gem(p, 0, .58, .40, .05, 'eye')
    for x in (-.30, .30):
        block(p, x, .40, .37, .26, .20, .02, 'accent')


def cannon(p):
    # A dwarf bronze cannon on a two-wheeled carriage. The muzzle points +Z.
    for s in (-1, 1):
        with p.placed(Matrix.Rotation(-math.pi/2, 4, 'Y')):
            section(p, [(-.95, .30), (.60, .30), (.70, .52), (.20, .74), (-.40, .80), (-.95, .52)],
                    s*.30-.06, s*.30+.06, 'primary')
    block(p, 0, .34, -.30, .54, .08, .50, 'primary')
    block(p, 0, .12, -1.00, .40, .24, .30, 'primary')
    for s in (-1, 1):
        with p.placed(Matrix.Translation(V(s*.40, .44, .25)) @ Matrix.Rotation(math.pi/2, 4, 'Z')):
            p.lathe([(.44, -.06), (.44, .06)], 10, 'primary', cap_start=True, cap_end=True,
                    band_regions=['secondary'])
            p.lathe([(.12, -.08), (.12, .08)], 6, 'metal', cap_start=True, cap_end=True)
    strut(p, (-.48, .44, .25), (.48, .44, .25), .05, 'metal')
    # The barrel: breech knob, reinforce rings, a rune band and a flared muzzle.
    barrel = [V(0, .80, -.70), V(0, .82, -.55), V(0, .84, -.20), V(0, .86, .30), V(0, .88, .78), V(0, .89, .92)]
    p.tube(barrel, [.08, .26, .24, .20, .17, .22], 8, 'accent', up=Y, cap_start=True, cap_end=True,
           band_regions=['metal', 'accent', 'accent', 'accent', 'metal'])
    for z, r in ((-.40, .27), (.10, .245), (.62, .20)):
        axle(p, 0, .84+(z+.7)*.06, z, [(r, 0), (r, .07)], 'metal', 8)
    drum(p, 0, .70, -.80, [(.06, 0), (.09, .10)], 'metal', 5)
    block(p, 0, .89, .93, .26, .26, .02, 'secondary', ao=-.30)
    # Three shot and a powder keg beside the trail.
    for x, z, y in ((.55, -.70, .11), (.75, -.62, .11), (.65, -.68, .29)):
        p.lathe([(.06, -.10), (.11, -.05), (.11, .05), (.06, .10)], 5, 'metal', center=(x, y, z),
                tip_start=V(x, y-.11, z), tip_end=V(x, y+.11, z))
    p.lathe([(.16, 0), (.19, .18), (.16, .36)], 7, 'primary', center=(-.62, 0, -.70), cap_start=True, cap_end=True,
            band_regions=['primary', 'primary'])


def horn_stand(p):
    # A great war horn on a timber trestle. The bell faces +Z, the mouthpiece -Z.
    for s in (-1, 1):
        strut(p, (s*.45, 0, -.40), (s*.20, 1.30, -.10), .05, 'primary')
        strut(p, (s*.45, 0, .30), (s*.20, 1.30, -.10), .05, 'primary')
        block(p, s*.45, .04, -.05, .14, .08, .90, 'primary')
    block(p, 0, 1.32, -.10, .60, .10, .14, 'primary')
    path = [V(0, 1.10, -1.00), V(0, 1.36, -.70), V(0, 1.50, -.20), V(0, 1.52, .30), V(0, 1.42, .78), V(0, 1.30, 1.10)]
    radii = [.04, .07, .11, .16, .23, .34]
    p.tube(path, radii, 8, 'accent', up=Y, cap_start=True, cap_end=False,
           band_regions=['accent', 'metal', 'accent', 'accent', 'metal'])
    # The bell lip and its dark throat.
    p.tube([V(0, 1.30, 1.10), V(0, 1.27, 1.20)], [.34, .37], 8, 'metal', up=Y, cap_start=False, cap_end=False)
    p.prism((0, 1.29, 1.05), (0, 1.29, 1.08), .30, .30, 8, 'secondary', ao=-.30, up=Y)
    for z, r in ((-.70, .09), (.30, .18)):
        p.tube([V(0, 1.43 if z > 0 else 1.36, z-.03), V(0, 1.43 if z > 0 else 1.36, z+.03)], [r, r], 8, 'metal', up=Y,
               cap_start=True, cap_end=True)
    # A strap and a short pennant on a staff behind.
    strut(p, (.55, 0, -.45), (.55, 2.30, -.45), .03, 'primary')
    block(p, .80, 2.05, -.45, .50, .36, .03, 'primary', taper=(.4, 1.0))


def anvil(p):
    # An anvil on an oak stump with a hammer, tongs and a quench tub.
    p.lathe([(.36, 0), (.33, .40), (.30, .56)], 7, 'primary', cap_start=True, cap_end=True,
            band_regions=['primary', 'secondary'])
    block(p, 0, .62, 0, .34, .12, .26, 'metal', taper=.8)
    block(p, 0, .74, 0, .18, .14, .14, 'metal')
    section(p, [(-.30, .80), (.28, .80), (.30, .92), (-.36, .92)], -.10, .10, 'metal')
    p.tube([V(.28, .86, 0), V(.42, .86, 0)], [(.06, .06), (.03, .04)], 5, 'metal', up=Y, cap_start=True,
           tip_end=V(.58, .88, 0))
    block(p, -.33, .92, 0, .06, .02, .18, 'secondary')
    strut(p, (-.10, .94, .08), (.20, .94, .22), .02, 'primary')
    block(p, -.12, .96, .06, .08, .06, .14, 'metal')
    strut(p, (.06, .94, -.06), (.36, .93, -.16), .012, 'metal')
    strut(p, (.06, .94, -.04), (.36, .95, -.10), .012, 'metal')
    # A tub of dark water and a glowing billet.
    p.lathe([(.26, 0), (.28, .40)], 8, 'primary', center=(.72, 0, .20), cap_start=True,
            band_regions=['primary'])
    drum(p, .72, .34, .20, [(.25, 0), (.25, .02)], 'secondary')
    block(p, .02, .90, .02, .24, .04, .06, 'eye')


def forge_table(p):
    # A smith's bench, 1.9 m long on X, with a vise, tools, ingots and a hot coal pan.
    for x in (-.85, .85):
        for z in (-.30, .30):
            block(p, x, .42, z, .10, .84, .10, 'primary')
    block(p, 0, .88, 0, 1.94, .08, .78, 'primary')
    block(p, 0, .24, 0, 1.70, .05, .62, 'primary')
    block(p, 0, .42, -.33, 1.70, .08, .04, 'primary')
    # A vise on the right end.
    block(p, .74, .98, .32, .14, .14, .20, 'metal')
    block(p, .74, 1.10, .30, .20, .10, .08, 'metal')
    strut(p, (.60, 1.00, .44), (.88, 1.00, .44), .015, 'metal')
    # Tools hang on the back rail.
    block(p, 0, 1.42, -.36, 1.80, .08, .06, 'primary')
    for x in (-.80, .80):
        block(p, x, 1.16, -.36, .06, .56, .06, 'primary')
    for x, h in ((-.50, .38), (-.25, .30), (.05, .42), (.35, .34)):
        strut(p, (x, 1.38, -.32), (x, 1.38-h, -.32), .014, 'metal')
        block(p, x, 1.38-h, -.31, .10, .07, .04, 'metal')
    # Ingots, a coal pan and a pair of tongs on the top.
    for x, z in ((-.62, .10), (-.42, .10), (-.52, -.10)):
        block(p, x, .96, z, .16, .06, .26, 'accent', taper=.8)
    block(p, -.52, 1.02, 0, .16, .06, .26, 'accent', taper=.8)
    drum(p, .25, .92, .05, [(.24, 0), (.26, .08), (.22, .10)], 'metal', 7)
    drum(p, .25, .98, .05, [(.20, 0), (.12, .06)], 'eye', 7)
    strut(p, (-.10, .94, .25), (.20, .95, .30), .012, 'metal')
    # A bucket of rods below.
    p.lathe([(.16, .29), (.18, .60)], 7, 'primary', center=(.40, 0, 0), cap_start=True)
    for dx in (-.05, .04):
        strut(p, (.40+dx, .30, 0), (.42+dx*2, .86, .06), .012, 'metal')


def barrel_rack(p):
    # Five barrels lie on a timber cradle, three below and two above. The rack is 1.9 m wide.
    for x in (-.86, .86):
        for z in (-.42, .42):
            block(p, x, .62, z, .10, 1.24, .10, 'primary')
        block(p, x, .10, 0, .12, .10, 1.00, 'primary')
    for y in (.12, .74):
        for z in (-.36, .36):
            block(p, 0, y, z, 1.84, .08, .08, 'primary')
    for row, (y, xs) in enumerate(((.42, (-.54, 0, .54)), (1.02, (-.27, .27)))):
        for k, x in enumerate(xs):
            with p.placed(Matrix.Translation(V(x, y, -.48))):
                axle(p, 0, 0, 0, [(.22, 0), (.27, .48), (.22, .96)], 'primary', 7)
            # The head faces +Z with a dark bung and a hoop.
            axle(p, x, y, .30, [(.272, 0), (.272, .06)], 'metal', 7)
            if (row+k) % 2 == 0:
                block(p, x, y-.05, .49, .07, .07, .02, 'secondary', ao=-.20)
    block(p, .54, .70, .49, .05, .05, .10, 'metal')


def fallen_warrior(p):
    # The remains of an armoured warrior lie along Z, the helm at -Z. About 2.6 m long and 0.9 m wide.
    block(p, 0, .07, -.10, .60, .14, .54, 'metal', bevel=.03)
    for k in range(4):
        strut(p, (-.24, .04, -.30+k*.10), (.24, .10, -.28+k*.10), .016, 'accent')
    block(p, 0, .07, .32, .44, .12, .26, 'metal', taper=.85)
    drum(p, -.04, 0, -.70, [(.16, 0), (.18, .10), (.15, .22), (.06, .27)], 'metal', 7)
    block(p, -.04, .12, -.53, .14, .05, .03, 'secondary', ao=-.30)
    stake(p, -.12, .20, -.70, .03, .18, 'accent', dx=-.10, dz=-.02)
    stake(p, .04, .20, -.70, .03, .18, 'accent', dx=.10, dz=-.02)
    for s in (-1, 1):
        strut(p, (s*.34, .05, -.18), (s*.44, .04, .30), .03, 'accent')
        block(p, s*.36, .05, -.22, .14, .10, .14, 'metal')
        strut(p, (s*.12, .05, .44), (s*.16, .05, 1.05), .035, 'accent')
        block(p, s*.17, .07, 1.10, .14, .14, .24, 'metal')
    # A split shield above the helm, a broken sword at the side and the torn cloak under the body.
    # Nothing reaches more than 0.45 m from the body line, so the remains fit beside a walking line.
    with p.placed(Matrix.Translation(V(0, .05, -1.20)) @ Matrix.Rotation(.20, 4, 'X')):
        drum(p, 0, 0, 0, [(.34, 0), (.36, .04), (.10, .07)], 'primary', 8)
    block(p, 0, .10, -1.20, .62, .04, .06, 'metal')
    block(p, -.40, .015, .40, .06, .03, .70, 'metal', taper=(.4, 1.0))
    block(p, -.40, .03, .02, .06, .05, .24, 'metal')
    block(p, 0, .01, .70, .70, .02, .70, 'primary', right=V(1, 0, -.15).normalized(), up=Y)


def war_banner(p):
    # A standing war banner on a cross-staff and a stone foot. The cloth faces +Z.
    drum(p, 0, 0, 0, [(.34, 0), (.30, .16), (.16, .22)], 'secondary', 6)
    strut(p, (0, .20, 0), (0, 3.10, 0), .045, 'primary')
    p.tube([V(0, 3.10, 0), V(0, 3.20, 0)], [.06, .04], 5, 'metal', up=Z, cap_start=True, tip_end=V(0, 3.44, 0))
    strut(p, (-.62, 2.90, .04), (.62, 2.90, .04), .03, 'primary')
    rings = []
    for y, w, dz in ((2.88, .58, 0), (2.10, .56, .05), (1.30, .52, -.03)):
        rings.append([V(-w, y, dz+.04), V(w, y, dz+.04), V(w, y, dz+.08), V(-w, y, dz+.08)])
    p.loft(rings, 'primary', cap_start=True, band_regions=['primary', 'primary'])
    for s in (-1, 1):
        p.tube([V(s*.26, 1.30, .03), V(s*.26, 1.10, .03)], [(.26, .02), (.18, .02)], 4, 'primary', up=Z,
               cap_start=True, tip_end=V(s*.32, .86, .03))
    block(p, 0, 2.20, .13, .44, .44, .02, 'accent', right=V(1, 1, 0).normalized(), up=V(-1, 1, 0).normalized())
    block(p, 0, 2.20, .145, .16, .16, .02, 'metal', right=V(1, 1, 0).normalized(), up=V(-1, 1, 0).normalized())
    block(p, 0, 2.74, .12, 1.14, .06, .03, 'accent')
    for s in (-1, 1):
        strut(p, (s*.60, 2.90, .04), (s*.62, 2.40, .06), .01, 'accent')


# ---- Grotto set --------------------------------------------------------------------------

GROTTO_H = 4.2


def rock_face(p, seed, length, height, depth, columns, rows, curve=None, regions=None):
    """A closed rock wall. Rings run round the horizontal section at each height. The front faces
    +Z along X from -length/2 to length/2. `curve(t)` returns (x, z, nx, nz) to bend the wall.

    Returns `surface(u, y)`: the front point (x, y, z) and the outward normal (nx, nz) at the wall
    parameter u (0 to 1 along the wall) and height y. Seat attachments on this point."""
    rng = random.Random(seed)
    rings = []
    fronts = []
    for r in range(rows):
        t = r/(rows-1)
        y = height*t+(rng.uniform(-.18, .18) if 0 < r < rows-1 else 0)
        front, back, params = [], [], []
        for i in range(columns):
            u = i/(columns-1)
            if 0 < i < columns-1:
                u += rng.uniform(-.35, .35)/(columns-1)
            if curve:
                x, z, nx, nz = curve(u)
            else:
                x, z, nx, nz = -length/2+length*u, 0.0, 0.0, 1.0
            out = (.30*math.sin(t*math.pi*1.3)+rng.uniform(-.28, .38))*(0 < i < columns-1)
            # The top leans back so the crest reads as a rock lip.
            out -= .35*t*t
            front.append(V(x+nx*out, y, z+nz*out))
            params.append(u)
            back.append(V(x-nx*depth, y if r < rows-1 else y-.10, z-nz*depth))
        rings.append(front+back[::-1])
        fronts.append((y, params, front))
    regions = regions or ['secondary', 'primary', 'skin', 'primary', 'skin', 'skin'][:rows-1]
    p.loft(rings, 'skin', band_regions=regions, band_ao=[-.06, .0, -.02, .02, .03, .05][:rows-1],
           cap_start=True, cap_end=True)

    def along(row, u):
        _, params, front = row
        for i in range(len(params)-1):
            if params[i] <= u <= params[i+1] or i == len(params)-2:
                k = (u-params[i])/max(params[i+1]-params[i], 1e-6)
                k = min(max(k, 0.0), 1.0)
                return front[i].lerp(front[i+1], k)

    def surface(u, y):
        for r in range(len(fronts)-1):
            if fronts[r][0] <= y <= fronts[r+1][0] or r == len(fronts)-2:
                k = (y-fronts[r][0])/max(fronts[r+1][0]-fronts[r][0], 1e-6)
                k = min(max(k, 0.0), 1.0)
                point = along(fronts[r], u).lerp(along(fronts[r+1], u), k)
                if curve:
                    _, _, nx, nz = curve(u)
                else:
                    nx, nz = 0.0, 1.0
                return V(point.x, y, point.z), (nx, nz)
    return surface


def shelf_fungus(p, x, y, z, r, nx=0.0, nz=1.0):
    """A bracket fungus. (x, y, z) is a point on the surface that carries it and (nx, nz) the
    outward normal. The back of the cap sinks into the surface."""
    cx, cz = x+nx*(r*.35-.06), z+nz*(r*.35-.06)
    p.lathe([(r*.2, 0), (r, .05), (r*.3, .12)], 5, 'hair', center=(cx, y, cz), scale_z=.6,
            cap_start=True, cap_end=True)
    p.lathe([(r*.45, .02), (r*.45, .05)], 5, 'eye', center=(cx+nx*r*.1, y-.02, cz+nz*r*.1), scale_z=.5,
            cap_start=True, cap_end=True)


def seat_fungus(p, surface, u, y, r):
    point, (nx, nz) = surface(u, y)
    shelf_fungus(p, point.x, y, point.z, r, nx, nz)


def seat_boulder(p, surface, u, y, size, seed, region, sides=6):
    # A boulder juts from the face. Its centre sits behind the surface so the back is buried.
    point, (nx, nz) = surface(u, y+size*.45)
    d = size*.8
    rock(p, point.x-nx*d*.35, y, point.z-nz*d*.35, size, size*.9, d, seed, region, sides)


def grotto_wall(p):
    length = 4.3
    surface = rock_face(p, 801, length, GROTTO_H, .90, 7, 6)

    def u(x):
        return (x+length/2)/length
    for x, y, r in ((-1.2, 1.50, .40), (1.0, 2.60, .46), (.1, .90, .32)):
        seat_fungus(p, surface, u(x), y, r)
    for x, size, seed in ((-1.5, .42, 802), (1.4, .36, 803)):
        rock(p, x, 0, .45, size, size*.8, size*.7, seed, 'secondary', 5)
    # Two jutting boulders break the face.
    for x, y, size, seed in ((-.6, 2.0, .62, 804), (1.3, 3.1, .52, 805)):
        seat_boulder(p, surface, u(x), y, size, seed, 'primary')


def grotto_cove(p):
    # A concave quarter turn on a 4 m radius about (2, 2), from the -Z wall to the -X wall.
    def curve(u):
        a = math.radians(270-90*u)
        return 2+4*math.cos(a), 2+4*math.sin(a), -math.cos(a), -math.sin(a)
    surface = rock_face(p, 811, 0, GROTTO_H, .90, 8, 6, curve=curve)
    for u, y, r in ((.30, 1.70, .42), (.70, 2.80, .38)):
        seat_fungus(p, surface, u, y, r)


def grotto_arch(p):
    # A natural rock arch over a 2.4 m opening along Z. Two rough piers carry a thick lintel.
    for s in (-1, 1):
        rock_face_pier = [(s*1.20, 0), (s*2.15, 0), (s*2.10, 2.8), (s*1.55, GROTTO_H), (s*1.20, 3.0)]
        section(p, [(x, y) for x, y in rock_face_pier][::(1 if s > 0 else -1)], -.60, .60, 'skin')
        rock(p, s*1.62, 0, .62, .52, .90, .36, 821+s, 'secondary', 5)
        rock(p, s*1.62, 0, -.62, .48, .70, .36, 823+s, 'secondary', 5)
    path = []
    for i in range(7):
        a = math.pi*i/6
        path.append(V(-math.cos(a)*1.38, 3.0+math.sin(a)*.55, 0))
    p.tube(path, [(.30, .66), (.36, .70), (.42, .74), (.44, .76), (.42, .74), (.36, .70), (.30, .66)], 6, 'skin',
           up=Z, cap_start=True, cap_end=True, band_regions=['skin', 'hair', 'skin', 'skin', 'hair', 'skin'])
    block(p, 0, 3.95, 0, 3.0, .50, 1.20, 'skin', taper=(.85, .9))
    for x, length in ((-.5, .55), (.4, .80), (.05, .40)):
        hang(p, x, 3.30, .10, .10, length, 5, 'secondary')
    # The pier faces are at Z = 0.60.
    shelf_fungus(p, -1.70, 2.40, .60, .22)
    shelf_fungus(p, 1.66, 1.30, .60, .26)


def grotto_alcove(p):
    # A wall with a deep niche 1.6 m wide. A drowned skeleton sits on the niche bench.
    for s in (-1, 1):
        section(p, [(s*.80, 0), (s*2.15, 0), (s*2.15, GROTTO_H), (s*.80, GROTTO_H)][::s], -.90, .10, 'skin')
        rock(p, s*1.50, 0, .20, .52, .80, .30, 831+s, 'secondary', 5)
    section(p, [(-.80, 2.30), (.80, 2.30), (.80, GROTTO_H), (-.80, GROTTO_H)], -.90, .0, 'skin')
    section(p, [(-.80, 2.0), (-.40, 2.30), (-.80, 2.30)], -.90, -.05, 'skin')
    section(p, [(.80, 2.0), (.80, 2.30), (.40, 2.30)], -.90, -.05, 'skin')
    block(p, 0, 0.05, -.45, 1.60, .10, .90, 'secondary')
    # The back panel runs down to the floor, so no gap opens behind the bench.
    block(p, 0, 1.65, -.85, 1.60, 3.10, .10, 'secondary', ao=-.10)
    block(p, 0, .26, -.62, 1.40, .32, .46, 'primary')
    # The bones on the bench.
    drum(p, -.20, .42, -.66, [(.08, 0), (.12, .08), (.10, .18), (.04, .22)], 'accent', 6)
    strut(p, (-.20, .62, -.66), (-.22, .98, -.74), .05, 'accent')
    for k in range(3):
        # The ribs cross the spine.
        z = -.68-.02*k
        strut(p, (-.36, .70+k*.10, z), (-.06, .70+k*.10, z), .015, 'accent')
    p.lathe([(.07, 0), (.10, .06), (.09, .14), (.04, .18)], 6, 'accent', center=(-.22, .98, -.72),
            cap_start=True, cap_end=True)
    strut(p, (-.30, .46, -.50), (-.25, .10, -.20), .025, 'accent')
    strut(p, (-.10, .46, -.50), (.05, .10, -.22), .025, 'accent')
    # A glowing candle cluster of fungus on the bench end.
    for x, h in ((.38, .40), (.52, .26), (.28, .22)):
        p.lathe([(.03, 0), (.03, h*.8)], 4, 'accent', center=(x, .42, -.60), cap_start=True)
        p.lathe([(.04, h*.8), (.10, h*.82)], 6, 'eye', center=(x, .42, -.60), tip_end=V(x, .42+h, -.60))
    # The alcove front is at Z = 0.10.
    shelf_fungus(p, -1.40, 1.80, .10, .24)


def grotto_floor(p, kind):
    # A 4 x 4 m grotto floor cell. Dry stone is at 0.16 m and water at 0.06 m.
    rng = random.Random(841 if kind == 'pool' else 843)
    block(p, 0, .02, 0, 4.0, .04, 4.0, 'secondary')
    if kind == 'pool':
        block(p, 0, .055, 0, 3.98, .01, 3.98, 'hair', ao=.08)
        for x, z, size, seed in ((-1.2, -1.1, .34, 844), (1.3, .9, .28, 845), (-.9, 1.4, .22, 846),
                                 (1.1, -1.3, .20, 847)):
            rock(p, x, .02, z, size, .14, size*.8, seed, 'skin', 5)
        for x, z, r in ((.2, -.3, .26), (-.5, .5, .20), (.8, .2, .16)):
            drum(p, x, .062, z, [(r, 0), (r*.9, .008)], 'accent', 7)
            drum(p, x+r*.3, .070, z, [(.04, 0), (.03, .03)], 'eye', 4)
        return
    # The shore: flags on the -Z half and water with a broken edge on the +Z half.
    block(p, 0, .055, 1.0, 3.98, .01, 1.98, 'hair', ao=.08)
    edge = -.0
    for i in range(5):
        x0 = -2+i*.8
        dz = rng.uniform(-.25, .25)
        block(p, x0+.40, .10, -1.0+dz/2, .78, .12, 2.0+dz-.02, 'skin', corner=.03, ao=-.02*(i % 2))
    for x, z, size, seed in ((-1.4, .40, .30, 848), (.6, .30, .36, 849), (1.5, 1.4, .24, 850)):
        rock(p, x, .02, z, size, .16, size*.8, seed, 'secondary', 5)


def grotto_bridge(p):
    # A humped stone bridge along Z over one water cell. Its ends meet floors at 0.16 m.
    block(p, 0, .02, 0, 4.0, .04, 4.0, 'secondary')
    block(p, 0, .055, 0, 3.98, .01, 3.98, 'hair', ao=.08)
    top = [(-2.0, .16), (-1.3, .32), (-.65, .44), (0, .50), (.65, .44), (1.3, .32), (2.0, .16)]
    under = [(1.40, .06), (.80, .30), (0, .36), (-.80, .30), (-1.40, .06)]
    # The sections lie in the plane across the bridge axis: local X runs along world -Z and local Z
    # along world X.
    with p.placed(Matrix.Rotation(math.pi/2, 4, 'Y')):
        section(p, (top+under)[::-1], -.90, .90, 'skin')
        for s in (-1, 1):
            # A parapet follows the deck. It leaves 1.56 m clear between the inner faces.
            rail = [(a, y) for a, y in top] + [(a, y+.46) for a, y in top[::-1]]
            section(p, rail, s*.86-.08, s*.86+.08, 'secondary')
    for s in (-1, 1):
        for z in (-1.9, 1.9):
            block(p, s*.86, .45, z, .26, .62, .26, 'secondary')
            p.lathe([(.05, 0), (.14, .06), (.04, .14)], 5, 'hair', center=(s*.86, .76, z), cap_start=True,
                    tip_end=V(s*.86, .94, z))
            drum(p, s*.86, .80, z, [(.10, 0), (.10, .03)], 'eye', 5)
    for x, z, size, seed in ((-1.6, -.9, .28, 861), (1.5, 1.1, .32, 862)):
        rock(p, x, .02, z, size, .16, size*.8, seed, 'skin', 5)


def grotto_basin(p):
    # A round spring basin with a giant glowing cap that grows from its middle.
    drum(p, 0, 0, 0, [(1.70, 0), (1.70, .30), (1.50, .42)], 'secondary', 10)
    drum(p, 0, .42, 0, [(1.40, 0), (1.40, .01)], 'hair', 10)
    p.tube([V(0, .40, 0), V(.10, 1.40, .05), V(-.05, 2.50, 0), V(.08, 3.30, .02)], [.34, .26, .22, .18], 7, 'accent',
           up=Z, cap_start=True, cap_end=True)
    p.lathe([(.20, 3.28), (1.40, 3.12), (1.30, 3.36), (.60, 3.80)], 9, 'hair', center=(.08, 0, .02),
            cap_start=True, tip_end=V(.08, 3.95, .02), band_regions=['hair', 'primary', 'hair'])
    p.lathe([(1.30, 3.12), (1.00, 3.02)], 9, 'eye', center=(.08, 0, .02), cap_end=True)
    # Smaller caps at the rim and glowing water lilies.
    for a, h, r in ((.6, 1.10, .40), (2.4, .80, .32), (4.2, 1.30, .46)):
        x, z = math.cos(a)*1.48, math.sin(a)*1.48
        p.prism((x, .40, z), (x, h, z), r*.22, r*.16, 5, 'accent', up=Z, cap_start=False)
        p.lathe([(r*.2, h-.02), (r, h-.06), (r*.4, h+.10)], 6, 'hair', center=(x, 0, z), cap_start=True,
                tip_end=V(x, h+.16, z))
        p.lathe([(r*.9, h-.06), (r*.6, h-.10)], 6, 'eye', center=(x, 0, z), cap_end=True)
    for a, r in ((1.4, .22), (3.2, .18), (5.3, .20)):
        x, z = math.cos(a)*.85, math.sin(a)*.85
        drum(p, x, .425, z, [(r, 0), (r*.9, .01)], 'eye', 6)


def grotto_mushroom(p):
    # A free-standing giant cap, 3.6 m high, with a gill glow and shelf brackets on the stem.
    p.tube([V(0, 0, 0), V(.12, 1.20, 0), V(-.06, 2.40, .05), V(.10, 3.20, 0)], [.42, .28, .24, .20], 7, 'accent',
           up=Z, cap_start=True, cap_end=True)
    p.lathe([(.22, 3.18), (1.60, 2.96), (1.50, 3.26), (.70, 3.72)], 9, 'hair', center=(.10, 0, 0),
            cap_start=True, tip_end=V(.10, 3.92, 0), band_regions=['hair', 'primary', 'hair'])
    p.lathe([(1.50, 2.96), (1.10, 2.86)], 9, 'eye', center=(.10, 0, 0), cap_end=True)
    for y, a, r in ((1.0, .4, .26), (1.8, 2.6, .22), (1.4, 4.4, .20)):
        # The stem radius is about 0.27 m at these heights.
        shelf_fungus(p, math.cos(a)*.27, y, math.sin(a)*.27, r, math.cos(a), math.sin(a))
    for x, z, size, seed in ((.5, .3, .34, 871), (-.4, -.4, .30, 872)):
        rock(p, x, 0, z, size, size*.6, size*.8, seed, 'secondary', 5)


# ---- Registration ------------------------------------------------------------------------

ENVIRONMENT_PROPS = []


def register(name, label, build, *args):
    def builder(part):
        build(part, *args)
    builder.__name__ = 'prop_monsters_env_' + name
    ENVIRONMENT_PROPS.append((builder, label))


register('cavern_dome_span', 'Cavern Dome Span', dome_span)
register('cavern_dome_crown', 'Cavern Dome Seep Crown', dome_crown)
register('cavern_dome_slump', 'Cavern Dome Slumped Crown', dome_slump)
register('cavern_dome_spur', 'Cavern Dome Rock Spur', dome_spur)
register('cavern_dome_ridge', 'Cavern Dome Ridge', dome_ridge)
register('cavern_vault_corner_a', 'Cavern Vault Corner', vault_corner_a)
register('cavern_vault_corner_b', 'Cavern Vault Slumped Corner', vault_corner_b)
register('cavern_vault_edge_a', 'Cavern Vault Edge', vault_edge_a)
register('cavern_vault_edge_b', 'Cavern Vault Broken Edge', vault_edge_b)
register('cavern_vault_inner', 'Cavern Vault Swell', vault_inner)
register('cavern_curtain_tall', 'Hanging Rock Curtain', curtain_tall)
register('cavern_curtain_short', 'Short Rock Curtain', curtain_short)
register('cavern_roof_ridge', 'Cavern Roof Ridge', roof_ridge)
register('quarters_bunk', 'Timber Bunk Bed', bunk)
register('quarters_cot', 'Fur Draped Cot', cot)
register('treasure_chest_ornate', 'Ornate Barrel Lid Chest', ornate_chest)
register('armoury_cannon', 'Dwarf Bronze Cannon', cannon)
register('armoury_war_horn', 'War Horn Stand', horn_stand)
register('armoury_war_banner', 'Standing War Banner', war_banner)
register('forge_anvil', 'Smithing Anvil Stump', anvil)
register('forge_table', 'Smith Work Table', forge_table)
register('stores_barrel_rack', 'Stacked Barrel Rack', barrel_rack)
register('story_fallen_warrior', 'Fallen Warrior Remains', fallen_warrior)
register('grotto_wall', 'Grotto Rock Wall', grotto_wall)
register('grotto_cove', 'Grotto Cove Corner', grotto_cove)
register('grotto_arch', 'Grotto Rock Arch', grotto_arch)
register('grotto_alcove', 'Grotto Bone Alcove', grotto_alcove)
register('grotto_pool_floor', 'Grotto Pool Floor', grotto_floor, 'pool')
register('grotto_shore_floor', 'Grotto Shore Floor', grotto_floor, 'shore')
register('grotto_bridge', 'Grotto Humped Bridge', grotto_bridge)
register('grotto_basin', 'Grotto Spring Basin', grotto_basin)
register('grotto_mushroom', 'Giant Grotto Cap', grotto_mushroom)
