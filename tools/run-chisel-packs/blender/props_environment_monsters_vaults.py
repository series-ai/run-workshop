"""Cavern vaults, statuary, machinery, crystal and treasure modules for run-chisel-monsters.

Units are metres, Y up. The build moves each prop so that its lowest point is at Y = 0 and
centres it on X and Z. The notes below give the native frame before that move.

- Swept rift walls use the rift wall section (lip 6.10 m), so they join straight rift walls.
  The round piece turns a convex corner on a 4 m radius. The knuckle turns it on a 1.6 m
  radius about the origin, from (0, 1.6) facing +Z to (1.6, 0) facing +X. Its lip runs from (-2, 2) facing +Z
  to (2, -2) facing +X. The chamfer turns the same corner with one diagonal face. The cove
  turns a concave corner from (-2, 2) facing +X to (2, -2) facing +Z. The terrace and the
  lava fall are straight 4 m walls that face +Z with the same end sections.
- Rune walls and the rune door are 4 m long and 4.2 m high (the hall datum). They face +Z.
- Floors fill a 4 x 4 m cell. Their walking surface is at 0.16 m.
- The cavern ceiling is a 12 x 12 m lid. Its lowest stalactite tip is at Y = 0. Its edge
  underside is 1.6 m above that tip. A hanging stalactite cluster is 2.6 m high and the
  chains are 3.1 m high, so set each one with its top on the ceiling underside.
- The natural tunnel mouth faces +Z. Its opening is 2.3 m wide and 2.9 m high.
"""

import math
import random

from mathutils import Matrix
from polykit import V, X, Y, Z
from props_environment_monsters import drum, section
from props_environment_monsters_chasm import WALL_END, axle, ember
from props_environment_monsters_finish import strata
from props_monsters_quarry import block, rock, spike, strut

WALL_REGIONS = ['secondary', 'secondary', 'primary', 'skin', 'hair', 'skin', 'primary', 'skin', 'skin']


# ---- Swept rift walls -------------------------------------------------------------

TERRACE = [(-1.6, 0), (3.5, 0), (3.2, 1.70), (2.30, 1.84), (2.05, 3.50), (1.15, 3.64),
           (.90, 5.20), (0, 6.10), (-1.6, 6.10)]


def swept(p, stations, seed, inner=WALL_END, end=WALL_END):
    # Each station is (lip x, lip z, normal x, normal z). The end stations keep the plain
    # rift wall section. Interior stations use `inner` with a small random change.
    rng = random.Random(seed)
    rings = []
    last = len(stations)-1
    for i, (x, z, nx, nz) in enumerate(stations):
        length = math.hypot(nx, nz)
        nx, nz = nx/length, nz/length
        profile = end if i in (0, last) else inner
        points = []
        for j, (d, y) in enumerate(profile):
            if 0 < i < last and 0 < j < 7:
                d += rng.uniform(-.18, .26)
                if j > 1:
                    y += rng.uniform(-.16, .16)
            points.append(V(x+nx*d, y, z+nz*d))
        rings.append(points)
    strata(p, rings, WALL_REGIONS)
    return rings


def arc_stations(cx, cz, start, end, count, convex, radius=4.0):
    stations = []
    for i in range(count):
        a = math.radians(start+(end-start)*i/(count-1))
        c, s = math.cos(a), math.sin(a)
        stations.append((cx+radius*c, cz+radius*s, c if convex else -c, s if convex else -s))
    return stations


def foot_rocks(p, stations, picks, seed):
    for k, (index, reach, size) in enumerate(picks):
        x, z, nx, nz = stations[index]
        length = math.hypot(nx, nz)
        rock(p, x+nx/length*reach, 0, z+nz/length*reach, size, size*1.5, size*.8, seed+k,
             ('skin', 'primary', 'hair')[k % 3], 5)


def wall_round(p):
    stations = arc_stations(-2, -2, 90, 0, 6, True)
    swept(p, stations, 101)
    foot_rocks(p, stations, ((2, 1.4, .56), (4, 1.3, .44)), 102)


def wall_cove(p):
    stations = arc_stations(2, 2, 180, 270, 6, False)
    swept(p, stations, 111)
    foot_rocks(p, stations, ((1, 1.2, .42),), 112)
    # A hot seam lights the back of the cove.
    x, z, nx, nz = stations[3]
    p.tube([V(x+nx*.70, 4.6, z+nz*.70), V(x+nx*.98, 2.9, z+nz*.98), V(x+nx*1.14, 1.4, z+nz*1.14),
            V(x+nx*1.46, .10, z+nz*1.46)], [.08, .11, .10, .12], 5, 'eye', up=Z, cap_start=True, cap_end=True)
    ember(p, x+nx*1.9, 0, z+nz*1.9, .7, .14, 113)


def wall_knuckle(p):
    # A tight outer corner. The lip turns on a 1.6 m radius about the origin, so it closes
    # the corner square between two straight walls whose lips meet 1.6 m outside a grid line.
    stations = arc_stations(0, 0, 90, 0, 4, True, 1.6)
    back = [(-1.5, 0)] + WALL_END[1:-1] + [(-1.5, WALL_END[-1][1])]
    swept(p, stations, 151, back, back)
    foot_rocks(p, stations, ((1, 1.3, .40),), 152)


def wall_chamfer(p):
    stations = [(-2, 2, 0, 1), (-1.1, 1.1, 1, 1.4), (0, 0, 1, 1), (1.1, -1.1, 1.4, 1), (2, -2, 1, 0)]
    swept(p, stations, 121)
    foot_rocks(p, stations, ((2, 1.5, .62),), 122)
    rock(p, .9, 3.1, .9, .40, .50, .30, 123, 'primary', 5)


def wall_terrace(p):
    stations = [(-2, 0, 0, 1), (-1.25, 0, 0, 1), (0, 0, 0, 1), (1.25, 0, 0, 1), (2, 0, 0, 1)]
    swept(p, stations, 131, TERRACE)
    # Rubble rests on the two landings. A seep lights the lower landing.
    for x, y, z, size, seed in ((-.9, 1.80, 2.6, .30, 132), (.8, 3.58, 1.55, .26, 133), (1.2, 1.80, 2.7, .22, 134)):
        rock(p, x, y, z, size, size*1.2, size*.8, seed, 'primary', 5)
    p.tube([V(.10, 3.50, 1.90), V(.20, 2.70, 2.30), V(.06, 1.86, 2.55)], [.07, .09, .08], 5, 'eye',
           up=Z, cap_start=True, cap_end=True)
    drum(p, .1, 1.80, 2.62, [(.34, 0), (.30, .05)], 'eye', 6)


def wall_lavafall(p):
    stations = [(-2, 0, 0, 1), (-1.1, 0, 0, 1), (0, 0, 0, 1), (1.1, 0, 0, 1), (2, 0, 0, 1)]
    swept(p, stations, 141)
    # A notch in the lip feeds a fall of lava into a pool at the foot.
    path = [V(0, 6.16, -.40), V(0, 6.02, .26), V(.04, 5.0, .52), V(-.04, 3.4, .86), V(.06, 1.8, 1.30),
            V(0, .40, 1.86), V(0, .06, 2.10)]
    p.tube(path, [(.46, .10), (.50, .12), (.44, .14), (.40, .16), (.42, .16), (.50, .14), (.56, .10)],
           6, 'eye', up=Z, cap_start=True, cap_end=True)
    drum(p, 0, 0, 2.20, [(1.30, 0), (1.22, .09)], 'eye', 9)
    # The glow pool spreads on the floor and the light washes the rock beside the fall.
    glow = [[V(math.cos(i*math.tau/9)*r, y, 2.20+math.sin(i*math.tau/9)*r*.88) for i in range(9)]
            for r, y in ((1.30, .02), (1.42, .015), (1.55, 0))]
    ids = [[p.vert(q) for q in row] for row in glow]
    for k, ao in ((0, -.10), (1, -.32)):
        for i in range(9):
            j = (i+1) % 9
            p.face((ids[k][i], ids[k+1][i], ids[k+1][j], ids[k][j]), 'eye', ao=ao, toward=Y)
    for s in (-1, 1):
        wash = [V(s*.50, 4.6, .62), V(s*1.05, 4.0, .70), V(s*1.20, 2.2, 1.10), V(s*.60, 1.2, 1.46)]
        mid = [V(s*.46, 3.2, .98), V(s*.52, 2.0, 1.26)]
        a = [p.vert(q) for q in wash]
        m = [p.vert(q) for q in mid]
        p.face((a[0], a[1], m[0]), 'eye', ao=-.36, toward=V(0, 0, 1))
        p.face((a[1], a[2], m[1], m[0]), 'eye', ao=-.42, toward=V(0, 0, 1))
        p.face((a[2], a[3], m[1]), 'eye', ao=-.38, toward=V(0, 0, 1))
    for x, z, size, seed in ((-1.20, 2.6, .36, 142), (1.24, 2.2, .44, 143), (.40, 3.34, .30, 144)):
        rock(p, x, 0, z, size, size*1.1, size*.8, seed, 'secondary', 5)
    for s in (-1, 1):
        rock(p, s*.74, 5.70, .30, .40, .62, .34, 145+s, 'skin', 5)


# ---- Cavern enclosure -------------------------------------------------------------

def ceiling(p):
    # A rough lid. The edges keep one height so neighbouring lids join.
    n, size = 6, 12.0
    rng = random.Random(151)
    under, top = [], []
    for i in range(n+1):
        under.append([])
        top.append([])
        for j in range(n+1):
            x, z = -size/2+i*size/n, -size/2+j*size/n
            edge = i in (0, n) or j in (0, n)
            low = 1.6 if edge else rng.uniform(1.75, 2.75)
            high = 2.7 if edge else rng.uniform(2.9, 3.5)
            under[i].append(p.vert(V(x, low, z)))
            top[i].append(p.vert(V(x, high, z)))
    for i in range(n):
        for j in range(n):
            quad = (under[i][j], under[i+1][j], under[i+1][j+1], under[i][j+1])
            p.face(quad, rng.choice(('secondary', 'secondary', 'hair', 'skin')), toward=V(0, -1, 0),
                   ao=rng.uniform(-.08, .04))
            p.face((top[i][j], top[i+1][j], top[i+1][j+1], top[i][j+1]), 'skin',
                   toward=V(0, 1, 0), ao=rng.uniform(-.05, .03))
    rim = ([(i, 0) for i in range(n)] + [(n, j) for j in range(n)] +
           [(i, n) for i in range(n, 0, -1)] + [(0, j) for j in range(n, 0, -1)])
    for (i, j), (k, m) in zip(rim, rim[1:]+rim[:1]):
        a, b = under[i][j], under[k][m]
        c, d = top[k][m], top[i][j]
        mid = p.pos[a]
        p.face((a, b, c, d), 'secondary', toward=V(mid.x, 0, mid.z))
    # Hanging cones break the underside. The longest tip sets Y = 0.
    # Each cone roots 0.12 m above the underside at its place, so it never hangs free.
    step = size/n

    def underside(x, z):
        fi, fj = (x+size/2)/step, (z+size/2)/step
        i, j = min(int(fi), n-1), min(int(fj), n-1)
        u, w = fi-i, fj-j
        a, b = p.pos[under[i][j]].y, p.pos[under[i+1][j]].y
        c, d = p.pos[under[i][j+1]].y, p.pos[under[i+1][j+1]].y
        return (a*(1-u)+b*u)*(1-w)+(c*(1-u)+d*u)*w
    for x, z, length, r in ((-2.4, -1.8, 1.92, .30), (1.6, -3.0, 1.20, .24), (2.8, 2.2, 1.60, .28),
                            (-3.4, 3.0, 1.00, .22), (.2, .6, 1.36, .26), (-.8, 4.2, .80, .20)):
        root = underside(x, z)+.02
        hang(p, x, root, z, r, length+root-1.92, 6)


def hang(p, x, root, z, r, length, sides=5, region='secondary'):
    # A cone that hangs down from `root` with its tip `length` below.
    p.tube([V(x, root+.10, z), V(x+.03, root-length*.40, z), V(x-.02, root-length*.74, z+.02)],
           [r, r*.66, r*.32], sides, region, up=Z, cap_start=True, tip_end=V(x, root-length, z+.01))


def stalactites(p):
    rock(p, 0, 2.06, 0, .82, .40, .64, 161, 'secondary', 6)
    for x, z, length, r, region in ((0, 0, 2.40, .26, 'skin'), (-.46, .18, 1.50, .20, 'secondary'),
                                    (.42, -.16, 1.80, .22, 'hair'), (.12, .40, 1.00, .16, 'skin'),
                                    (-.24, -.36, 1.24, .18, 'primary')):
        hang(p, x, 2.24, z, r, length, 6, region)


def column(p):
    # A stalactite and a stalagmite meet at a waist. The column is 6 m high.
    p.lathe([(1.02, 0), (.86, .40), (.62, 1.50), (.40, 2.60), (.30, 3.20), (.36, 3.80), (.58, 4.80),
             (.86, 5.60), (1.10, 6.0)], 7, 'skin', cap_start=True, cap_end=True,
            band_regions=['secondary', 'skin', 'hair', 'skin', 'primary', 'skin', 'hair', 'secondary'])
    for x, z, r, h in ((.92, .30, .22, .90), (-.80, -.50, .26, 1.24), (.20, -.96, .18, .70)):
        p.lathe([(r, 0), (r*.62, h*.5)], 5, 'secondary', center=(x, 0, z), cap_start=True, tip_end=V(x, h, z))
    for x, z, length in ((.70, .40, .9), (-.60, -.30, 1.2)):
        hang(p, x, 5.86, z, .20, length, 5, 'skin')


def chains(p):
    # Three chains hang from one iron plate. Links alternate their plane.
    block(p, 0, 3.15, 0, .90, .10, .44, 'metal')
    for cx, cz, count in ((-.30, 0, 13), (.04, .08, 9), (.32, -.06, 11)):
        y = 3.10
        for i in range(count):
            y -= .21
            if i % 2:
                block(p, cx, y+.11, cz, .035, .20, .12, 'metal')
            else:
                block(p, cx, y+.11, cz, .12, .20, .035, 'metal')
        strut(p, (cx, y+.02, cz), (cx+.10, y-.18, cz), .028, 'metal')
        strut(p, (cx+.10, y-.18, cz), (cx-.02, y-.26, cz), .028, 'metal')
    # The last hook sets Y = 0.


def web(p):
    # A web stretched across a corner. It stands in the XY plane, 2.6 m wide.
    cx, cy = 0, 1.40
    rng = random.Random(171)
    spokes = 9
    rim = []
    for i in range(spokes):
        a = i*math.tau/spokes + .2
        r = rng.uniform(1.10, 1.40)
        rim.append((math.cos(a), math.sin(a), r))
    for dx, dy, r in rim:
        strut(p, (cx, cy, 0), (cx+dx*r, cy+dy*r, 0), .016, 'accent')
    for ring in (.30, .58, .86):
        for (dx0, dy0, _), (dx1, dy1, _) in zip(rim, rim[1:]+rim[:1]):
            sag = ring*.92
            strut(p, (cx+dx0*ring, cy+dy0*ring, 0), (cx+dx1*sag, cy+dy1*sag, 0), .012, 'accent')
    p.lathe([(.04, 0), (.13, .08), (.12, .26), (.03, .36)], 6, 'accent', center=(.42, cy-.80, .04),
            cap_start=True, cap_end=True)
    strut(p, (.42, cy-.44, .04), (.40, cy-.12, 0), .008, 'accent')


# ---- Runes, doors and floors ------------------------------------------------------

def tunnel_mouth(p):
    # A natural cave mouth faces +Z. The opening is 2.3 m wide and 2.9 m high, and the
    # passage closes 2.7 m back at a dark throat.
    for s in (-1, 1):
        rock(p, s*1.95, 0, .20, .80, 3.40, 1.10, 241+s, 'skin', 7)
        rock(p, s*1.90, 0, -1.60, .76, 3.00, .90, 243+s, 'secondary', 6)
        rock(p, s*2.40, 2.60, -.20, .70, 1.60, .90, 245+s, 'primary', 6)
    rock(p, 0, 2.90, .10, 1.90, 1.30, 1.10, 247, 'skin', 7)
    rock(p, 0, 2.70, -1.60, 1.80, 1.40, 1.00, 248, 'secondary', 6)
    rock(p, .40, 3.90, -.60, 1.40, .90, 1.00, 249, 'primary', 6)
    block(p, 0, 1.60, -2.70, 2.60, 3.20, .30, 'secondary', ao=-.40)
    hang(p, -.50, 3.0, .50, .10, .34, 5, 'skin')
    hang(p, .42, 3.0, .40, .08, .26, 5, 'skin')
    ember(p, 1.10, 0, .90, .50, .12, 250)


def rune_band(p, x0, x1, y, z, seed):
    rng = random.Random(seed)
    x = x0
    while x < x1-.12:
        w = rng.choice((.10, .16, .22))
        h = rng.choice((.18, .26, .10))
        block(p, x+w/2, y+rng.uniform(-.06, .06), z, w, h, .03, 'eye')
        x += w+rng.uniform(.10, .18)


def rune_face(p, seed):
    # One carved face toward +Z: two arched niches with relief wardens, a glyph frieze in a dark
    # channel and a glowing ward disc between the niches.
    for x in (-.92, .92):
        section(p, [(x-.62, .62), (x+.62, .62), (x+.62, 2.50), (x, 3.02), (x-.62, 2.50)], .21, .25, 'hair', -.10)
        block(p, x, .58, .26, 1.34, .10, .12, 'accent')
        # A hooded warden in low relief holds a staff.
        section(p, [(x-.30, .66), (x+.30, .66), (x+.22, 1.70), (x+.28, 2.06), (x+.12, 2.40), (x, 2.56),
                    (x-.12, 2.40), (x-.28, 2.06), (x-.22, 1.70)], .25, .31, 'skin', .04)
        block(p, x, 2.22, .31, .16, .04, .03, 'eye')
    # The frieze: a dark channel with glowing glyph insets.
    block(p, 0, 3.36, .22, 3.40, .34, .06, 'hair', ao=-.12)
    rng = random.Random(seed)
    x = -1.52
    while x < 1.40:
        # Each glyph is a stroke and a cross bar set flush in the channel.
        w = rng.choice((.12, .18, .24))
        h = rng.choice((.20, .16, .24))
        y = 3.36+rng.uniform(-.03, .03)
        for x0, x1, y0, y1 in ((x+w*.35, x+w*.65, y-h/2, y+h/2), (x, x+w, y+h*rng.choice((-.3, .1, .3))-.025,
                                                                   y+h*rng.choice((-.3, .1, .3))+.025)):
            quad = [p.vert(V(x0, y0, .253)), p.vert(V(x1, y0, .253)), p.vert(V(x1, y1, .253)), p.vert(V(x0, y1, .253))]
            p.face(quad, 'eye', ao=.10, toward=Z)
        x += w+rng.uniform(.12, .20)
    for y in (3.14, 3.58):
        block(p, 0, y, .25, 3.44, .06, .07, 'accent')
    p.prism((0, 2.10, .25), (0, 2.10, .31), .34, .30, 8, 'accent', up=Y)
    p.prism((0, 2.10, .31), (0, 2.10, .34), .15, .12, 6, 'eye', up=Y)


def rune_wall(p):
    # Both faces are carved, so the wall can close a room from either side.
    block(p, 0, .20, 0, 4.0, .40, .70, 'secondary')
    block(p, 0, 2.15, 0, 3.84, 3.70, .44, 'skin')
    block(p, 0, 4.10, 0, 4.0, .20, .66, 'secondary')
    block(p, 0, 3.86, 0, 3.92, .12, .56, 'accent')
    for s in (-1, 1):
        block(p, s*1.80, 2.15, 0, .40, 3.70, .58, 'secondary', corner=.06)
    rune_face(p, 181)
    with p.placed(Matrix.Rotation(math.pi, 4, 'Y')):
        rune_face(p, 182)


def rune_door(p):
    # The opening is 2.0 m wide and 3.0 m high. Both leaves stand open toward -Z.
    for s in (-1, 1):
        block(p, s*1.50, 2.10, 0, 1.0, 4.20, .70, 'skin')
        block(p, s*1.06, 1.55, .06, .14, 3.10, .66, 'accent')
        rune_band(p, s*1.50-.34, s*1.50+.34, 3.40, .37, 191+s)
        block(p, s*1.50, .16, .08, 1.06, .32, .86, 'secondary')
    section(p, [(-1.0, 3.0), (1.0, 3.0), (1.0, 3.66), (0, 3.86), (-1.0, 3.66)], -.30, .33, 'skin')
    block(p, 0, 4.06, 0, 4.0, .28, .78, 'secondary')
    p.prism((0, 3.46, .33), (0, 3.46, .38), .30, .26, 8, 'accent', up=Y)
    p.prism((0, 3.46, .38), (0, 3.46, .40), .12, .10, 6, 'eye', up=Y)
    for s in (-1, 1):
        a = math.radians(78)
        hx, hz = s*.98, -.30
        w = .96
        ex, ez = hx-s*w*math.cos(a), hz-w*math.sin(a)
        right = V(ex-hx, 0, ez-hz).normalized()
        block(p, (hx+ex)/2, 1.50, (hz+ez)/2, w, 3.0, .14, 'secondary', right=right, up=Y)
        for y in (.70, 2.30):
            block(p, (hx+ex)/2, y, (hz+ez)/2, w+.02, .12, .17, 'metal', right=right, up=Y)


def rune_floor(p):
    block(p, 0, .055, 0, 4, .11, 4, 'secondary')
    for row in range(4):
        widths = (1.22, 1.56, 1.22) if row % 2 else (.68, 1.32, 1.32, .68)
        edge = -2
        for index, width in enumerate(widths):
            block(p, edge+width/2, .13, row-1.5, width-.014, .06, .985, 'skin', corner=.03,
                  ao=-.03*((row+index) % 3))
            edge += width
    # A ring of glowing glyphs is set flush in the paving.
    for i in range(12):
        a = i*math.tau/12
        x, z = math.cos(a)*1.30, math.sin(a)*1.30
        block(p, x, .163, z, .26 if i % 3 else .14, .008, .07, 'eye',
              right=V(-math.sin(a), 0, math.cos(a)), up=Y)
    # A sunk iron seal with a dark cross replaces a bright pad at the centre.
    p.lathe([(.46, .155), (.44, .163)], 8, 'metal', cap_end=True)
    p.lathe([(.30, .163), (.29, .166)], 8, 'secondary', cap_end=True)
    for a in (.35, .35+math.pi/2):
        block(p, 0, .167, 0, .52, .006, .06, 'metal', right=V(math.cos(a), 0, math.sin(a)), up=Y, cap_start=False)


def rubble_floor(p):
    block(p, 0, .055, 0, 4, .11, 4, 'secondary')
    for x, z, w, d, tilt in ((-1.0, -1.0, 1.9, 1.9, 0), (1.0, -1.0, 1.9, 1.9, 0), (-1.0, 1.0, 1.9, 1.9, 0),
                             (1.0, .55, 1.9, 1.0, 0), (1.45, 1.55, .9, .78, .10)):
        block(p, x, .135+tilt*.2, z, w-.02, .05, d-.02, 'skin' if tilt == 0 else 'primary', corner=.04,
              right=V(1, tilt, 0).normalized() if tilt else X)
    for x, z, size, seed in ((1.70, 1.74, .20, 201), (-1.78, 1.70, .16, 202), (1.76, -1.80, .14, 203)):
        rock(p, x, .16, z, size, size, size*.8, seed, 'primary', 5)


def rubble(p):
    for x, z, w, h, seed, region in ((0, 0, .70, .66, 211, 'skin'), (-.70, .30, .44, .40, 212, 'primary'),
                                     (.66, -.24, .50, .44, 213, 'secondary'), (.30, .62, .30, .26, 214, 'skin'),
                                     (-.36, -.56, .32, .30, 215, 'hair')):
        rock(p, x, 0, z, w, h, w*.8, seed, region, 5)
    # A broken column drum lies in the heap.
    axle(p, -.20, .20, .80, [(.26, 0), (.26, .62)], 'accent', 8)


# ---- Statuary --------------------------------------------------------------------

def guardian(p):
    # A horned warden rests both hands on a sword. The figure faces +Z and is 4.3 m high.
    block(p, 0, .26, 0, 1.90, .52, 1.90, 'secondary', corner=.10)
    block(p, 0, .66, 0, 1.56, .28, 1.56, 'skin', corner=.08)
    block(p, 0, .84, .74, 1.20, .08, .06, 'accent')
    base = .80
    for s in (-1, 1):
        block(p, s*.24, base+.10, .10, .26, .20, .44, 'skin')
        p.tube([V(s*.24, base+.18, .02), V(s*.25, base+.80, 0), V(s*.23, base+1.30, -.02)],
               [.15, .17, .19], 6, 'skin', up=Z, cap_start=True, cap_end=True)
    # The tasset and the cloak hang from the belt.
    p.lathe([(.48, base+1.06), (.42, base+1.42), (.38, base+1.62)], 8, 'primary', cap_start=True, cap_end=True,
            scale_z=.74)
    section(p, [(-.50, base+.30), (.50, base+.30), (.56, base+2.40), (-.56, base+2.40)], -.40, -.30, 'secondary')
    # The chest widens to the shoulders.
    p.loft([pk_rect(base+1.58, .40, .26), pk_rect(base+2.10, .52, .30), pk_rect(base+2.52, .60, .30)],
           'skin', cap_start=True, cap_end=True, band_regions=['skin', 'accent'])
    for s in (-1, 1):
        p.lathe([(.30, 0), (.32, .16), (.20, .30)], 6, 'accent', center=(s*.62, base+2.36, 0), cap_start=True,
                cap_end=True)
        p.tube([V(s*.64, base+2.36, .02), V(s*.58, base+1.86, .26), V(s*.18, base+1.62, .44)],
               [.14, .13, .11], 5, 'skin', up=X, cap_start=True, cap_end=True)
    # The helm has a dark visor slot and two swept horns.
    p.lathe([(.18, base+2.50), (.27, base+2.66), (.26, base+2.96), (.16, base+3.12)], 7, 'skin',
            cap_start=True, cap_end=True)
    block(p, 0, base+2.86, .23, .28, .05, .06, 'eye')
    for s in (-1, 1):
        p.tube([V(s*.22, base+2.94, 0), V(s*.46, base+3.14, -.04), V(s*.56, base+3.46, -.10)],
               [.08, .06, .035], 5, 'accent', up=Z, cap_start=True, tip_end=V(s*.50, base+3.70, -.14))
    # The sword stands point down in front of the figure.
    block(p, 0, base+1.66, .48, .12, .14, .12, 'metal')
    block(p, 0, base+1.50, .48, .74, .08, .12, 'metal')
    block(p, 0, base+.66, .48, .18, 1.62, .045, 'metal', taper=(1.0, 1.0))
    p.lathe([(.07, 0), (.06, .10)], 6, 'accent', center=(0, base+1.73, .48), cap_start=True, cap_end=True)


def pk_rect(y, hx, hz):
    return [V(-hx, y, -hz), V(hx, y, -hz), V(hx, y, hz), V(-hx, y, hz)]


# ---- Machinery -------------------------------------------------------------------

def gear(p, x, y, z, radius, teeth, depth, region='metal'):
    axle(p, x, y, z-depth/2, [(radius*.20, 0), (radius*.92, 0), (radius*.92, depth), (radius*.20, depth)],
         region, min(10, teeth))
    for i in range(teeth):
        a = i*math.tau/teeth
        block(p, x+math.cos(a)*radius, y+math.sin(a)*radius, z, .16, .14, depth*.9, region,
              right=V(math.cos(a), math.sin(a), 0), up=V(-math.sin(a), math.cos(a), 0))
    axle(p, x, y, z-depth/2-.06, [(radius*.24, 0), (radius*.24, depth+.12)], 'primary', 6)


def gear_train(p):
    # A great wheel drives a pinion. Both turn in the XY plane on a timber frame.
    block(p, 0, .14, 0, 3.6, .28, 1.10, 'secondary', corner=.06)
    for x in (-1.60, 1.60):
        for z in (-.40, .40):
            block(p, x, 1.84, z, .20, 3.40, .20, 'primary')
    block(p, 0, 3.58, 0, 3.6, .22, 1.0, 'primary')
    for z in (-.40, .40):
        strut(p, (-1.60, .40, z), (-.50, 1.70, z), .07, 'primary')
    gear(p, -.42, 1.80, 0, 1.10, 12, .20)
    gear(p, 1.00, 2.42, 0, .52, 8, .22)
    for a in (0, math.pi/2):
        block(p, -.42, 1.80, .02, 1.92, .12, .10, 'primary', right=V(math.cos(a), math.sin(a), 0),
              up=V(-math.sin(a), math.cos(a), 0))
    strut(p, (1.00, 2.42, -.40), (1.00, 2.42, .40), .05, 'metal')
    strut(p, (-.42, 1.80, -.40), (-.42, 1.80, .40), .07, 'metal')
    block(p, 1.0, 1.20, 0, .40, .50, .40, 'skin', corner=.06)


def crane(p):
    # A timber jib crane. The jib reaches 3.4 m toward +X and the hook hangs 1.5 m up.
    for a in (0, math.pi/2):
        block(p, 0, .12, 0, 2.6, .24, .30, 'primary', right=V(math.cos(a), 0, math.sin(a)), up=Y)
    block(p, -.90, .44, 0, .70, .44, .70, 'skin', corner=.08)
    block(p, 0, 2.40, 0, .30, 4.60, .30, 'primary')
    for x, z in ((1.0, 0), (-1.0, 0), (0, 1.0), (0, -1.0)):
        strut(p, (x, .24, z), (0, 1.40, 0), .06, 'primary')
    strut(p, (-.40, 4.30, 0), (3.40, 3.90, 0), .11, 'primary')
    strut(p, (0, 2.60, 0), (2.10, 4.06, 0), .08, 'primary')
    strut(p, (0, 4.70, 0), (3.30, 4.00, 0), .025, 'metal')
    block(p, -.66, 4.10, 0, .48, .48, .46, 'secondary', corner=.06)
    axle(p, 3.30, 3.82, -.10, [(.05, 0), (.20, .02), (.20, .18), (.05, .20)], 'metal', 8)
    strut(p, (3.46, 3.80, 0), (3.46, 1.70, 0), .018, 'accent')
    block(p, 3.46, 1.62, 0, .18, .16, .14, 'metal')
    strut(p, (3.46, 1.54, 0), (3.52, 1.36, 0), .03, 'metal')
    strut(p, (3.52, 1.36, 0), (3.40, 1.30, 0), .03, 'metal')
    # A crank drum at the mast foot hauls the rope.
    axle(p, .36, 1.00, -.30, [(.16, 0), (.16, .60)], 'primary', 7)
    axle(p, .36, 1.00, -.36, [(.06, 0), (.36, .02), (.36, .06), (.06, .08)], 'metal', 8)
    strut(p, (.36, 1.16, 0), (.04, 4.50, 0), .018, 'accent')


def hoist(p):
    # Two trestles carry a drum. A mine cart hangs on four chains above a pit plate.
    block(p, 0, .08, 0, 3.4, .16, 2.0, 'secondary')
    for x in (-1.46, 1.46):
        for z in (-.80, .80):
            strut(p, (x, .16, z), (x*.94, 3.70, 0), .09, 'primary')
        block(p, x*.94, 3.10, 0, .14, .14, 1.16, 'primary')
    block(p, 0, 3.82, 0, 3.10, .24, .30, 'primary')
    axle(p, 0, 3.40, -.40, [(.22, 0), (.30, .04), (.30, .76), (.22, .80)], 'secondary', 8)
    axle(p, 0, 3.40, .42, [(.06, 0), (.62, .02), (.62, .08), (.06, .10)], 'metal', 10)
    for i in range(3):
        a = i*math.tau/3
        strut(p, (0, 3.40, .48), (math.cos(a)*.58, 3.40+math.sin(a)*.58, .48), .03, 'metal')
    strut(p, (.58, 3.40, .52), (.58, 3.40, .78), .03, 'metal')
    # The cart body, its wheels and the four chains.
    block(p, 0, 1.70, 0, 1.0, .64, 1.30, 'primary', taper=(1.12, 1.08))
    block(p, 0, 2.04, 0, 1.14, .06, 1.42, 'metal')
    block(p, 0, 1.44, 0, 1.06, .06, 1.34, 'metal')
    block(p, 0, 1.96, 0, .96, .12, 1.24, 'accent', ao=.06)
    for z in (-.42, .42):
        axle(p, 0, 1.30, z, [(.15, -.60), (.15, .60)], 'metal', 6)
    for x in (-.44, .44):
        for z in (-.58, .58):
            strut(p, (x, 2.06, z), (x*.30, 3.30, z*.40), .018, 'metal')
    for x in (-.62, .62):
        block(p, x, .20, 0, .14, .08, 1.60, 'metal')


def duct(p):
    # A raised lava duct runs along Z. Its ends are flush at Z = -2 and 2.
    for z in (-1.40, 1.40):
        block(p, 0, .60, z, .90, 1.20, .60, 'skin', taper=.86, corner=.06)
        block(p, 0, .10, z, 1.06, .20, .76, 'secondary')
    block(p, 0, 1.30, 0, 1.30, .20, 4.0, 'secondary')
    for s in (-1, 1):
        block(p, s*.55, 1.56, 0, .20, .32, 4.0, 'skin')
    block(p, 0, 1.52, 0, .92, .06, 4.0, 'eye')
    for z in (-1.98, 0, 1.98):
        block(p, 0, 1.50, z, 1.36, .40, .12 if abs(z) > 1 else .16, 'metal')
    for z in (-.70, .70):
        spike(p, 0, 1.55, z, .10, .26, .04, .02, 'eye')


# ---- Crystal cavern --------------------------------------------------------------

def crystal(p, x, z, r, h, lean, turn, base=0.0, sides=6):
    # A faceted crystal: a hexagonal shaft and a pointed termination. The lower facets glow from
    # inside. The other facets alternate between violet and pale lilac.
    dx, dz = math.cos(turn)*lean, math.sin(turn)*lean
    axis = V(dx, h, dz).normalized()
    side = axis.cross(Y if abs(axis.y) < .99 else X).normalized() if abs(axis.y) < .99 else X
    if side.length < .5:
        side = X
    side = (side - axis*side.dot(axis)).normalized()
    other = axis.cross(side)
    phase = turn*.7
    def ring(c, rad):
        return [p.vert(c + (side*math.cos(phase+i*math.tau/sides) + other*math.sin(phase+i*math.tau/sides))*rad)
                for i in range(sides)]
    foot = V(x, base, z)
    glow = foot + V(dx, h, dz)*.22
    shoulder = foot + V(dx, h, dz)*.72
    a = ring(foot, r)
    b = ring(glow, r*1.04)
    c = ring(shoulder, r*.94)
    tip = p.vert(foot + V(dx, h, dz))
    centre = foot + V(dx, h, dz)*.5
    for i in range(sides):
        j = (i+1) % sides
        p.face((a[i], a[j], b[j], b[i]), 'eye', ao=.06, away_from=centre)
        p.face((b[i], b[j], c[j], c[i]), 'hair' if i % 2 else 'accent', ao=-.04 if i % 3 else .04, away_from=centre)
        p.face((c[i], c[j], tip), 'accent' if i % 2 else 'eye', ao=.10 if i % 2 else -.02, away_from=centre)
    p.face(a, 'hair', away_from=centre)


def crystal_pool(p, radius, seed):
    # A glowing ring on the rock round the cluster foot.
    rng = random.Random(seed)
    n = 9
    shape = [rng.uniform(.84, 1.0) for _ in range(n)]
    rings = []
    for k, (s, y) in enumerate(((.55, .03), (.80, .02), (1.0, 0))):
        rings.append([p.vert(V(math.cos(i*math.tau/n)*radius*s*shape[i], y, math.sin(i*math.tau/n)*radius*s*shape[i]))
                      for i in range(n)])
    for k, (region, ao) in enumerate((('eye', -.02), ('hair', -.06))):
        for i in range(n):
            j = (i+1) % n
            p.face((rings[k][i], rings[k+1][i], rings[k+1][j], rings[k][j]), region, ao=ao, toward=Y)


def crystals(p, form):
    rng = random.Random({'large': 221, 'small': 222, 'spire': 223}[form])
    if form == 'spire':
        crystal_pool(p, 1.30, 227)
        rock(p, 0, 0, 0, .86, .36, .70, 224, 'secondary', 6)
        crystal(p, 0, 0, .34, 3.60, .18, .4)
        crystal(p, .10, .06, .20, 2.30, -.30, 1.4)
        parts = ((.52, .22, .16, 1.40), (-.40, -.30, .14, 1.10), (-.20, .46, .12, .80), (.36, -.40, .10, .62),
                 (-.56, .10, .09, .50))
    elif form == 'large':
        crystal_pool(p, 1.70, 228)
        rock(p, 0, 0, 0, 1.10, .40, .90, 225, 'secondary', 6)
        crystal(p, 0, 0, .30, 2.50, .14, 1.2)
        crystal(p, -.14, .10, .20, 1.86, -.40, 2.6)
        parts = ((.56, .20, .20, 1.70), (-.50, .30, .19, 1.30), (.30, -.50, .16, 1.04),
                 (-.30, -.46, .16, .86), (.80, -.20, .12, .66), (-.84, -.12, .12, .52), (.04, .70, .13, .92),
                 (.62, .56, .09, .44), (-.62, .62, .08, .36))
    else:
        crystal_pool(p, .80, 229)
        rock(p, 0, 0, 0, .56, .24, .46, 226, 'secondary', 5)
        crystal(p, 0, 0, .16, 1.20, .10, 2.2)
        parts = ((.30, .12, .11, .76), (-.28, .14, .10, .54), (.06, -.30, .09, .42), (-.12, .32, .07, .30))
    for x, z, r, h in parts:
        turn = math.atan2(z, x)
        crystal(p, x, z, r, h, h*rng.uniform(.22, .36), turn+rng.uniform(-.3, .3))


def crystal_floor(p):
    from props_environment_monsters_chambers import fractured_floor
    nodes = fractured_floor(p, 617, regions=('skin', 'skin', 'primary', 'skin', 'secondary'))
    # Glowing veins fill two joint lines. Shards grow at two corners.
    for path in ([nodes[i][2] for i in range(1, 4)], [nodes[1][j] for j in range(0, 3)]):
        for (x0, z0), (x1, z1) in zip(path, path[1:]):
            dx, dz = x1-x0, z1-z0
            n = math.hypot(dx, dz)
            block(p, (x0+x1)/2, .13, (z0+z1)/2, n, .03, .07, 'eye', right=V(dx/n, 0, dz/n), up=Y)
    for x, z, h, t in ((1.56, -1.56, .42, -.8), (1.44, -1.70, .26, -1.2), (-1.60, 1.56, .36, 2.4)):
        crystal(p, x, z, .08, h, .06, t, .12)


# ---- Treasure room ---------------------------------------------------------------

def heap(p, radius, height, seed, sides=10):
    # An irregular heap of coins. Uneven rings and stepped bands read as loose metal, not a dome.
    rng = random.Random(seed)
    shape = [rng.uniform(.84, 1.06) for _ in range(sides)]
    rings = []
    for k, (s, y) in enumerate(((1.0, 0), (.86, .24), (.62, .56), (.34, .84))):
        rings.append([V(math.cos(i*math.tau/sides)*radius*s*shape[i]*(1+rng.uniform(-.06, .06)),
                        height*y+rng.uniform(-.03, .05)*k,
                        math.sin(i*math.tau/sides)*radius*s*shape[(i+2) % sides]*.82) for i in range(sides)])
    p.loft(rings, 'accent', band_regions=['metal', 'accent', 'accent'], band_ao=[-.02, .04, .10], cap_start=True,
           tip_end=V(.06, height, .02))
    return rings


def coin(p, x, y, z, tilt, turn, r=.11):
    up = V(math.sin(tilt)*math.cos(turn), math.cos(tilt), math.sin(tilt)*math.sin(turn))
    right = up.cross(Z if abs(up.z) < .9 else X).normalized()
    p.prism((x, y, z), (x+up.x*.025, y+up.y*.025, z+up.z*.025), r, r, 6, 'accent', up=right)


def coin_stack(p, x, y, z, count, r=.13):
    profile = []
    for k in range(count):
        rr = r*(1.0 if k % 2 else .93)
        profile += [(rr, y+k*.05), (rr, y+k*.05+.045)]
    p.lathe(profile[:2*count], 6, 'accent', center=(x, 0, z), cap_start=True, cap_end=True,
            band_regions=['accent' if k % 2 == 0 else 'metal' for k in range(2*count-1)])


def gem(p, x, y, z, r, region):
    p.lathe([(r, 0)], 4, region, center=(x, y, z), tip_start=V(x, y-r*.9, z), tip_end=V(x, y+r*1.2, z))


def goblet(p, x, y, z, lean=0.0):
    with p.placed(Matrix.Translation(V(x, y, z)) @ Matrix.Rotation(lean, 4, 'Z')):
        p.lathe([(.10, 0), (.03, .04), (.03, .16), (.12, .24), (.11, .34)], 6, 'metal', cap_start=True,
                band_regions=['metal', 'metal', 'accent', 'accent'])
        gem(p, .03, .27, .11, .035, 'eye')


def ingot(p, x, y, z, turn, region='accent'):
    block(p, x, y+.04, z, .26, .08, .12, region, taper=(.80, .70), right=V(math.cos(turn), 0, math.sin(turn)), up=Y)


def stack(p, x, z, y, height, r=.13):
    # One coin stack: a short prism, a darker rim band and a top coin.
    p.prism((x, y, z), (x, y+height, z), r, r*.96, 6, 'accent', up=Z, cap_start=False)
    p.prism((x+.01, y+height, z), (x+.01, y+height+.03, z), r*.94, r*.94, 6, 'metal', up=Z, cap_start=False)


def hoard(p, big):
    """Layered loot instead of one dome: low coin beds, stacks, ingots, a chest, a crown and gems."""
    rng = random.Random(901 if big else 903)
    s = 1.0 if big else .55
    # Two low coin beds with broken edges.
    for cx, cz, rx, rz, h, n in ((0, 0, 1.45, 1.05, .30, 9), (-.35, -.20, .80, .60, .58, 7)):
        if not big and h > .4:
            continue
        rings = []
        shape = [rng.uniform(.72, 1.06) for _ in range(n)]
        for t, y in ((1.0, 0), (.80, h*.55), (.42, h)):
            rings.append([V(cx*s+math.cos(i*math.tau/n)*rx*s*t*shape[i], y*s+(rng.uniform(-.05, .06) if y else 0),
                            cz*s+math.sin(i*math.tau/n)*rz*s*t*shape[(i+3) % n]) for i in range(n)])
        p.loft(rings, 'accent', band_regions=['metal', 'accent'], band_ao=[-.04, .06], cap_start=True, cap_end=True)
    # Coin stacks of uneven height round the beds.
    stacks = (((1.30, .40, .0, .46), (-1.30, .62, .0, .38), (.55, -.92, .0, .52),
               (-.70, .70, .14, .40), (.20, .30, .26, .34)) if big else
              ((.62, .30, 0, .30), (-.55, .25, 0, .20), (.10, -.30, .12, .22)))
    for x, z, y, h in stacks:
        stack(p, x*s if big else x, z*s if big else z, y, h)
    # Ingots stacked in a crossed pyramid.
    ix, iz = (.95, -.40) if big else (-.20, .45)
    for k, (dx, dz, dy, turn) in enumerate(((-.07, 0, 0, 0), (.07, 0, 0, 0), (0, -.08, .08, math.pi/2),
                                             (0, .08, .08, math.pi/2), (0, 0, .16, .2))):
        if not big and k > 2:
            break
        ingot(p, ix+dx, dy, iz+dz, turn, 'metal' if k % 2 else 'accent')
    if big:
        # A spilled chest leans into the heap with its lid open.
        with p.placed(Matrix.Translation(V(-1.05, .02, -.55)) @ Matrix.Rotation(.45, 4, 'Y') @
                      Matrix.Rotation(-.18, 4, 'X')):
            block(p, 0, .24, 0, .80, .44, .50, 'primary')
            block(p, 0, .24, 0, .84, .08, .54, 'metal')
            block(p, 0, .58, -.32, .80, .40, .10, 'primary', right=X, up=V(0, .5, -.87))
            p.lathe([(.34, .40), (.18, .52)], 6, 'accent', cap_end=True, scale_z=.6)
        # A crown tops the heap: a band and five points.
        cx, cy, cz = -.30, .62, -.18
        p.prism((cx, cy, cz), (cx, cy+.12, cz), .18, .20, 7, 'accent', up=Z, cap_start=False)
        for i in range(5):
            a = i*math.tau/5
            x, z = cx+math.cos(a)*.19, cz+math.sin(a)*.19
            p.tube([V(x, cy+.10, z), V(x, cy+.16, z)], [.045, .03], 3, 'accent', up=Z, cap_start=False,
                   tip_end=V(x+math.cos(a)*.02, cy+.27, z+math.sin(a)*.02))
        gem(p, cx, cy+.10, cz+.20, .05, 'eye')
        # Goblets and a standing shield break the outline.
        for x, z, y, lean in ((1.55, -.10, 0, 0),):
            with p.placed(Matrix.Translation(V(x, y, z)) @ Matrix.Rotation(lean, 4, 'Z')):
                p.lathe([(.10, 0), (.03, .05), (.03, .17), (.11, .25), (.10, .34)], 5, 'metal', cap_start=True,
                        band_regions=['metal', 'metal', 'accent', 'accent'])
        with p.placed(Matrix.Translation(V(.15, .38, -.95)) @ Matrix.Rotation(-1.15, 4, 'X')):
            drum(p, 0, 0, 0, [(.36, 0), (.38, .04), (.12, .07)], 'skin', 7)
        # A sword stands in the heap.
        block(p, .70, .80, .05, .07, 1.00, .025, 'metal', taper=(.5, 1.0))
        block(p, .70, 1.30, .05, .34, .05, .07, 'accent')
        block(p, .70, 1.44, .05, .05, .22, .05, 'primary')
        gems = ((.30, .34, .55, 'eye'), (-.60, .30, .35, 'hair'), (.95, .12, .80, 'skin'), (-.10, .62, .10, 'hair'))
    else:
        p.lathe([(.10, 0), (.03, .05), (.03, .15), (.10, .22), (.09, .30)], 5, 'metal', center=(-.62, 0, -.30),
                cap_start=True, band_regions=['metal', 'metal', 'accent', 'accent'])
        gems = ((.05, .30, .10, 'eye'), (.40, .10, -.30, 'hair'))
    for x, y, z, region in gems:
        # The gem sinks into the coins.
        gem(p, x, y-.04, z, .07, region)
    for k in range(3 if big else 2):
        a = k*1.9+.4
        r = (1.55 if big else .85)+rng.uniform(0, .2)
        coin(p, math.cos(a)*r, 0, math.sin(a)*r*.8, .08, a, .09)



def chest(p, open_):
    block(p, 0, .32, 0, 1.10, .56, .70, 'primary', corner=.03)
    for x in (-.40, 0, .40):
        block(p, x, .32, 0, .08, .58, .72, 'metal')
    block(p, 0, .07, 0, 1.16, .10, .76, 'secondary')
    block(p, 0, .52, .36, .16, .18, .04, 'metal')
    if open_:
        # The lid tips back on its hinges. Gold heaps over the rim.
        right = V(1, 0, 0)
        up = V(0, .34, -.94)
        block(p, 0, .84, -.44, 1.10, .62, .16, 'primary', right=right, up=up.normalized(), corner=.02)
        p.lathe([(.50, 0), (.40, .10), (.20, .18)], 7, 'accent', center=(0, .58, 0), cap_end=True, scale_z=.62)
        p.lathe([(.06, 0), (.10, .07), (.02, .16)], 6, 'eye', center=(.18, .72, .06), cap_start=True)
        drum(p, .70, 0, .30, [(.14, 0), (.14, .08)], 'accent', 6)
    else:
        section(p, [(-.55, .60), (.55, .60), (.55, .72), (.40, .86), (-.40, .86), (-.55, .72)], -.35, .35,
                'primary')
        for x in (-.40, .40):
            section(p, [(x-.04, .60), (x+.04, .60), (x+.04, .74), (x+.04, .88), (x-.04, .88), (x-.04, .74)],
                    -.36, .36, 'metal')


ENVIRONMENT_PROPS = []


def register(name, label, build, *args):
    def builder(part):
        build(part, *args)
    builder.__name__ = 'prop_monsters_env_' + name
    ENVIRONMENT_PROPS.append((builder, label))


register('rift_wall_round', 'Rift Wall Round Corner', wall_round)
register('rift_wall_chamfer', 'Rift Wall Chamfered Corner', wall_chamfer)
register('rift_wall_cove', 'Rift Wall Cove Corner', wall_cove)
register('rift_wall_knuckle', 'Rift Wall Knuckle Corner', wall_knuckle)
register('rift_wall_terrace', 'Terraced Rift Landing', wall_terrace)
register('rift_wall_lavafall', 'Rift Wall Lava Fall', wall_lavafall)
register('cavern_ceiling', 'Cavern Ceiling Lid', ceiling)
register('cavern_tunnel_mouth', 'Natural Tunnel Mouth', tunnel_mouth)
register('cavern_stalactites', 'Hanging Stalactite Cluster', stalactites)
register('cavern_column', 'Dripstone Column', column)
register('vault_chains', 'Hanging Vault Chains', chains)
register('vault_web', 'Corner Spider Web', web)
register('vault_rune_wall', 'Rune Carved Wall', rune_wall)
register('vault_rune_door', 'Rune Seal Door', rune_door)
register('vault_rune_floor', 'Rune Circle Floor', rune_floor)
register('vault_rubble_floor', 'Broken Flagstone Floor', rubble_floor)
register('vault_rubble', 'Rubble Heap', rubble)
register('vault_guardian', 'Horned Warden Statue', guardian)
register('machine_gear_train', 'Great Gear Train', gear_train)
register('machine_jib_crane', 'Timber Jib Crane', crane)
register('machine_cart_hoist', 'Mine Cart Hoist', hoist)
register('machine_lava_duct', 'Raised Lava Duct', duct)
register('crystal_cluster_large', 'Great Crystal Cluster', crystals, 'large')
register('crystal_cluster_small', 'Small Crystal Cluster', crystals, 'small')
register('crystal_spire', 'Crystal Spire', crystals, 'spire')
register('crystal_floor', 'Crystal Vein Floor', crystal_floor)
register('treasure_hoard', 'Gold Hoard', hoard, True)
register('treasure_pile', 'Gold Pile', hoard, False)
register('treasure_chest_open', 'Open Treasure Chest', chest, True)
register('treasure_chest', 'Banded Treasure Chest', chest, False)
