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
    for x, z, length, r in ((-2.4, -1.8, 1.92, .30), (1.6, -3.0, 1.20, .24), (2.8, 2.2, 1.60, .28),
                            (-3.4, 3.0, 1.00, .22), (.2, .6, 1.36, .26), (-.8, 4.2, .80, .20)):
        hang(p, x, 1.92, z, r, length, 6)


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


def rune_wall(p):
    block(p, 0, .20, 0, 4.0, .40, .70, 'secondary')
    block(p, 0, 2.15, 0, 3.84, 3.70, .50, 'skin')
    block(p, 0, 4.10, 0, 4.0, .20, .66, 'secondary')
    for s in (-1, 1):
        block(p, s*1.80, 2.15, .04, .40, 3.70, .58, 'secondary', corner=.06)
    # Two carved courses frame the glowing script.
    for y in (1.62, 2.66):
        block(p, 0, y, .27, 3.20, .10, .06, 'accent')
    section(p, [(-1.48, 1.76), (1.48, 1.76), (1.48, 2.52), (-1.48, 2.52)], .25, .27, 'secondary')
    rune_band(p, -1.40, 1.40, 2.14, .29, 181)
    # A carved ward disc above the script.
    p.prism((0, 3.32, .25), (0, 3.32, .31), .40, .36, 8, 'accent', up=Y)
    p.prism((0, 3.32, .31), (0, 3.32, .33), .16, .14, 6, 'eye', up=Y)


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
    drum(p, 0, .16, 0, [(.40, 0), (.38, .006)], 'accent', 8)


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
    axle(p, -.20, .30, .80, [(.26, 0), (.26, .62)], 'accent', 8)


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

def crystal(p, x, z, r, h, lean, turn, base=0.0):
    dx, dz = math.cos(turn)*lean, math.sin(turn)*lean
    p.tube([V(x, base, z), V(x+dx*.55, base+h*.58, z+dz*.55), V(x+dx*.78, base+h*.80, z+dz*.78)],
           [r, r*1.04, r*.92], 6, 'eye', up=Z, cap_start=True, tip_end=V(x+dx, base+h, z+dz),
           band_regions=['hair', 'eye'])


def crystals(p, form):
    rng = random.Random({'large': 221, 'small': 222, 'spire': 223}[form])
    if form == 'spire':
        rock(p, 0, 0, 0, .86, .36, .70, 224, 'secondary', 6)
        crystal(p, 0, 0, .34, 3.60, .18, .4)
        parts = ((.52, .22, .16, 1.40), (-.40, -.30, .14, 1.10), (-.20, .46, .12, .80))
    elif form == 'large':
        rock(p, 0, 0, 0, 1.10, .40, .90, 225, 'secondary', 6)
        crystal(p, 0, 0, .28, 2.50, .14, 1.2)
        parts = ((.56, .20, .20, 1.70), (-.50, .30, .19, 1.50), (.30, -.50, .16, 1.20),
                 (-.30, -.46, .16, 1.10), (.80, -.20, .12, .80), (-.84, -.12, .12, .70), (.04, .70, .13, .90))
    else:
        rock(p, 0, 0, 0, .56, .24, .46, 226, 'secondary', 5)
        crystal(p, 0, 0, .16, 1.20, .10, 2.2)
        parts = ((.30, .12, .11, .76), (-.28, .14, .10, .64), (.06, -.30, .09, .54))
    for x, z, r, h in parts:
        turn = math.atan2(z, x)
        crystal(p, x, z, r, h, h*rng.uniform(.18, .30), turn+rng.uniform(-.3, .3))


def crystal_floor(p):
    block(p, 0, .055, 0, 4, .11, 4, 'secondary')
    rim = [(-2, -2), (.4, -2), (2, -2), (2, .6), (2, 2), (-.9, 2), (-2, 2), (-2, -.3)]
    for i, a in enumerate(rim):
        b = rim[(i+1) % len(rim)]
        pts = [a, b, (.20, -.30)]
        cx = sum(q[0] for q in pts)/3
        cz = sum(q[1] for q in pts)/3
        outline = [V(cx+(x-cx)*.97, 0, cz+(z-cz)*.97) for x, z in pts]
        rings = [[V(q.x, y, q.z) for q in outline] for y in (.11, .152+.004*(i % 3))]
        p.loft(rings, 'skin' if i % 3 else 'primary', cap_start=True, cap_end=True)
    # Glowing veins fill two of the cracks. Shards grow at two corners.
    for (x0, z0), (x1, z1) in (((.20, -.30), (1.93, .57)), ((.20, -.30), (-1.95, -.30))):
        dx, dz = x1-x0, z1-z0
        n = math.hypot(dx, dz)
        block(p, (x0+x1)/2, .14, (z0+z1)/2, n, .03, .07, 'eye', right=V(dx/n, 0, dz/n), up=Y)
    for x, z, h, t in ((1.56, -1.56, .42, -.8), (1.44, -1.70, .26, -1.2), (-1.60, 1.56, .36, 2.4)):
        crystal(p, x, z, .08, h, .06, t, .12)


# ---- Treasure room ---------------------------------------------------------------

def hoard(p, big):
    if big:
        p.lathe([(1.60, 0), (1.44, .26), (1.00, .62), (.50, .90), (.10, 1.02)], 9, 'accent', cap_start=True,
                cap_end=True, scale_z=.80)
        coins = ((.90, .40, 3), (-1.04, -.10, 2), (.30, -.90, 3), (-.40, .86, 1))
        for x, z, count in coins:
            for k in range(count):
                drum(p, x+k*.02, .20+k*.06, z, [(.20, 0), (.20, .05)], 'accent', 6)
        # A cup, a crown and a ruby sit on the heap.
        p.lathe([(.06, 0), (.12, .02), (.04, .08), (.05, .22), (.16, .38)], 6, 'metal', center=(.36, .66, .24),
                cap_start=True)
        p.lathe([(.22, 0), (.24, .16)], 8, 'metal', center=(-.30, .78, -.14), cap_start=True, cap_end=True)
        for i in range(5):
            a = i*math.tau/5
            spike(p, -.30+math.cos(a)*.21, .92, -.14+math.sin(a)*.21, .05, .14, 0, 0, 'metal')
        p.lathe([(.10, 0), (.16, .10), (.02, .26)], 6, 'eye', center=(.10, .96, .10), cap_start=True)
        block(p, .80, .90, -.20, .08, 1.20, .03, 'metal', right=V(.94, -.34, 0).normalized(), up=V(.34, .94, 0))
        block(p, .60, 1.40, -.20, .40, .06, .08, 'metal')
    else:
        p.lathe([(.70, 0), (.58, .16), (.30, .36), (.06, .42)], 7, 'accent', cap_start=True, cap_end=True,
                scale_z=.86)
        for k in range(3):
            drum(p, .58+k*.02, .03+k*.06, .20, [(.16, 0), (.16, .05)], 'accent', 7)
        p.lathe([(.08, 0), (.12, .08), (.02, .20)], 6, 'eye', center=(-.10, .34, .06), cap_start=True)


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
