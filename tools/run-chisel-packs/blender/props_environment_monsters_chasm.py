"""Cinderfall Chasm modules for run-chisel-monsters. Units are metres, Y up.

The chasm uses 4 m cells and a 1.44 m storey (the rise of the Eight Rise Stair).
The build moves each prop so that its lowest point is at Y = 0. The heights below
use that native base.

- Rift piers have a full 4 x 4 m deck. Deck tops: low 4.72, mid 6.16, high 7.60,
  crown 9.04. Set the base on the abyss bed at Y = -6 for decks at -1.28, 0.16,
  1.60 and 3.04. Adjacent piers make a continuous terrace.
- Rift walls are 4 m long and face +Z. Their lip is 6.10 m above the base, 0.06 m
  under a loose floor at 0.16 m. Their end sections are the same, so any order joins.
- Spans run along Z. Their ends stop flush with a pier edge.
  Plank and truss spans are 8 m long. The rise span climbs one storey in 8 m.
  The stair span climbs one storey in 4 m with eight 0.18 m rises.
"""

import math
import random

from mathutils import Matrix
from polykit import V, Y, Z
from props_environment_monsters import drum, section
from props_environment_monsters_finish import strata
from props_monsters_quarry import block, lamp, rock, spike, strut

STOREY = 1.44
PIER_TOPS = {'low': 4.72, 'mid': 6.16, 'high': 7.60, 'crown': 9.04}
WALL_LIP = 6.10


def axle(p, x, y, z, profile, region, sides=10):
    # A lathe turned to lie along Z, for wheels and drums.
    with p.placed(Matrix.Translation(V(x, y, z)) @ Matrix.Rotation(math.pi/2, 4, 'X')):
        drum(p, 0, 0, 0, profile, region, sides)


def ember(p, x, y, z, size, lean, seed):
    # A short cluster of hot crystals marks a low route.
    rng = random.Random(seed)
    for i in range(3):
        a = i*math.tau/3 + rng.uniform(-.4, .4)
        h = size*rng.uniform(.6, 1.0)
        spike(p, x+math.cos(a)*size*.22, y+.03, z+math.sin(a)*size*.22, size*.16, h,
              math.cos(a)*lean, math.sin(a)*lean, 'eye')


# ---- Piers and terraces ------------------------------------------------------

PIER_FORMS = {
    # Each ring gives (height share, radius, x offset, z offset). Two rings at one height make a ledge.
    'low': [(0, 1.96, 0, 0), (.20, 1.88, .06, 0), (.20, 1.62, .06, -.04), (.46, 1.74, -.08, .06),
            (.62, 1.86, -.04, .04), (.62, 1.70, 0, 0), (1, 1.82, .02, -.02)],
    'mid': [(0, 1.98, 0, 0), (.14, 1.90, -.06, .04), (.31, 1.66, .08, -.06), (.31, 1.84, .08, -.06),
            (.52, 1.70, -.06, .02), (.70, 1.58, .04, .08), (.70, 1.80, .04, .08), (1, 1.84, 0, 0)],
    'high': [(0, 1.98, 0, 0), (.12, 1.84, .05, .05), (.24, 1.60, -.08, .02), (.24, 1.78, -.08, .02),
             (.47, 1.62, .06, -.08), (.58, 1.76, .02, -.02), (.80, 1.56, -.04, .06), (.80, 1.74, -.04, .06),
             (1, 1.82, 0, 0)],
    'crown': [(0, 1.98, 0, 0), (.10, 1.86, -.04, .06), (.18, 1.64, .06, .02), (.18, 1.82, .06, .02),
              (.39, 1.60, -.06, -.06), (.55, 1.72, .04, .04), (.55, 1.86, .04, .04), (.76, 1.62, -.02, -.06),
              (1, 1.84, 0, 0)],
}

PIER_BANDS = ['secondary', 'hair', 'primary', 'skin', 'hair', 'secondary', 'skin', 'primary', 'hair']

PIER_LEDGES = {
    # Outcrops break the shaft outline at different heights: (x, height share, z, size).
    'low': [(1.40, .08, .96, .62), (-1.30, .50, -1.10, .48)],
    'mid': [(-1.40, .22, 1.06, .70), (1.34, .64, -.90, .52)],
    'high': [(1.32, .10, -1.16, .74), (-1.44, .48, .76, .56), (1.06, .74, 1.26, .40)],
    'crown': [(-1.36, .14, -1.08, .78), (1.42, .42, .90, .58), (-1.00, .68, 1.30, .44)],
}


def rift_pier(p, form):
    top = PIER_TOPS[form]
    seed = sum(map(ord, form))
    # The deck slab and the masonry course fill the full cell, so spans close against them.
    block(p, 0, top-.12, 0, 4, .24, 4, 'skin')
    block(p, 0, top-.66, 0, 3.84, .84, 3.84, 'secondary', corner=.20)
    rng = random.Random(seed)
    for i in range(2):
        x, z = rng.uniform(-.9, .9), rng.uniform(-.9, .9)
        block(p, x, top+.005, z, rng.uniform(.9, 1.4), .01, rng.uniform(.7, 1.2), 'primary', ao=-.04)
    # Flush joints split the deck into flags and a pale kerb trims its edge.
    for x in (-1.30, 0, 1.30):
        block(p, x, top+.004, 0, .05, .012, 3.64, 'secondary')
    for z in (-1.0, 1.0):
        block(p, 0, top+.004, z, 3.64, .012, .05, 'secondary')
    for s in (-1, 1):
        block(p, 0, top+.006, s*1.91, 4.0, .012, .18, 'accent')
        block(p, s*1.91, top+.006, 0, .18, .012, 3.64, 'accent')
    # Loose chips lie in two corners.
    for i, (x, z) in enumerate(((1.66, -1.62), (-1.70, 1.64))):
        rock(p, x, top, z, .16, .18, .12, seed+90+i, 'primary', 5)
    # The stepped shaft is one loft. Its strata change height from pier to pier.
    shaft = top - 1.0
    wobble = [rng.uniform(.90, 1.0) for _ in range(8)]
    rings = []
    for share, radius, x, z in PIER_FORMS[form]:
        rings.append([V(x+radius*w*math.cos(a), shaft*share, z+radius*w*.94*math.sin(a))
                      for a, w in ((i*math.tau/8+math.pi/8, wobble[i]) for i in range(8))])
    bands = (PIER_BANDS*2)[seed % 3:seed % 3+len(rings)-1]
    p.loft(rings, 'secondary', band_regions=bands, cap_start=True, cap_end=True)
    for i, (x, share, z, size) in enumerate(PIER_LEDGES[form]):
        rock(p, x, shaft*share, z, size, size*1.3, size*.86, seed+50+i, 'skin' if i % 2 else 'primary', 5)
    # Hot seams light the foot of the lowest piers.
    if form in ('low', 'mid'):
        ember(p, -.62, 0, 1.70, .9, .16, seed)


def parapet(p, broken):
    # Coping stones of uneven length sit on the deck edge along X.
    lengths = (.72, .96, .58, 1.02, .72) if not broken else (.72, .96, .30, .58, 1.44)
    x = -2
    for i, length in enumerate(lengths):
        if broken and i == 2:
            block(p, x+length/2, .09, 0, length-.02, .18, .30, 'secondary')
        elif broken and i == 4:
            block(p, x+length/2, .16, 0, length-.02, .32, .34, 'skin')
            rock(p, x+length*.30, .32, -.02, .26, .30, .20, 7, 'primary', 5)
        else:
            h = (.70, .58, .78, .64, .70)[i]
            block(p, x+length/2, h/2, 0, length-.02, h, .32, 'skin' if i % 2 else 'secondary', corner=.03)
            block(p, x+length/2, h+.04, 0, length-.10, .08, .38, 'accent' if i == 3 else 'metal')
        x += length


# ---- Chasm walls and backdrop --------------------------------------------------

# The end sections are the same for every wall, so walls join in any order.
WALL_END = [(-1.6, 0), (1.5, 0), (1.12, .86), (.78, 2.14), (.96, 3.02), (.42, 4.26),
            (.56, 5.18), (0, WALL_LIP), (-1.6, WALL_LIP)]

WALL_FORMS = {
    # Each interior station gives (x, dz, dy) changes for the six face points from the foot to the lip.
    'drop': [(-1.08, (0, .10, -.22, .14, -.30, .06), (0, .18, -.24, .32, .10, -.22)),
             (-.06, (0, -.18, .16, -.08, .24, -.10), (0, -.26, .30, -.18, -.20, .26)),
             (1.02, (0, .06, .26, -.22, .02, .16), (0, .30, .08, .22, -.34, .04))],
    'buttress': [(-1.20, (.0, .16, .30, .40, .06, .10), (0, .10, -.10, .20, .16, -.12)),
                 (-.10, (.0, .34, .62, .66, .52, .22), (0, -.20, -.40, -.30, .18, .30)),
                 (.96, (.0, .22, .44, .38, .20, .02), (0, .24, -.18, .10, -.10, .08))],
    'seep': [(-1.10, (0, -.20, -.30, -.40, -.10, .04), (0, .20, .10, -.20, .24, -.08)),
             (-.04, (-.10, -.56, -.66, -.62, -.30, -.12), (0, -.10, .34, -.06, -.16, .20)),
             (.92, (0, -.26, -.16, -.32, .06, .10), (0, .12, -.20, .28, .04, -.16))],
}


def rift_wall(p, form):
    rings = [[V(-2, y, z) for z, y in WALL_END]]
    for x, dzs, dys in WALL_FORMS[form]:
        points = list(WALL_END)
        for j, (dz, dy) in enumerate(zip(dzs, dys)):
            z, y = WALL_END[j+1]
            points[j+1] = (z+dz, y+dy if j else y)
        rings.append([V(x, y, z) for z, y in points])
    rings.append([V(2, y, z) for z, y in WALL_END])
    strata(p, rings, ['secondary', 'secondary', 'primary', 'skin', 'hair', 'skin',
                      'primary', 'skin', 'skin'])
    if form == 'drop':
        rock(p, -.84, 0, 1.02, .62, 1.10, .42, 11, 'skin', 6)
        # The ledge rock sits on the face where the face leans back, so the wall backs it.
        rock(p, 1.10, 2.10, .80, .44, .52, .34, 12, 'primary', 5)
    elif form == 'buttress':
        # A shelf at mid height steps the face forward.
        rock(p, -.08, 2.64, .92, 1.20, .62, .52, 21, 'secondary', 6)
        rock(p, .30, 3.20, .70, .74, .82, .44, 22, 'skin', 5)
        rock(p, -1.08, 0, 1.06, .52, 1.42, .40, 23, 'primary', 5)
    else:
        # Lava seeps from a split and pools at the foot.
        path = [V(-.16, 4.10, .08), V(-.04, 3.10, .30), V(-.20, 1.96, .40), V(.02, .70, .80),
                V(-.06, .12, 1.30)]
        p.tube(path, [.09, .12, .10, .13, .10], 5, 'eye', up=Z, cap_start=True, cap_end=True)
        drum(p, -.04, 0, 1.06, [(.54, 0), (.50, .05)], 'eye', 7)
        ember(p, .78, 0, 1.08, .74, .14, 31)


def backdrop(p, form):
    # A cave wall for the far side of a chasm. It rises 16 m from its base and its top
    # leans 2.6 m out over its foot, so eye-level views meet rock and not open sky.
    # The ends keep one section, so any two forms join. Inside, each form has its own slow
    # change of crest, ledge depth and overhang, so a row of walls does not repeat one pleat.
    rng = random.Random({'crag': 611, 'spire': 613, 'ledge': 617, 'fang': 619}[form])
    phase = {'crag': .3, 'spire': 2.1, 'ledge': 4.0, 'fang': 5.2}[form]
    xs = (-4, -2.8, -1.5, -.2, 1.2, 2.6, 4)
    rings = []
    for i, x in enumerate(xs):
        inner = 0 < i < len(xs)-1
        k = math.sin(x*.55+phase)
        w = (.42*k+rng.uniform(-.10, .10)) if inner else 0
        lean = (.55*math.sin(x*.35+phase*1.7)+rng.uniform(-.15, .15)) if inner else 0
        crest = 16.0+((.9*math.sin(x*.42+phase)+rng.uniform(-.2, .2)) if inner else 0)
        shelf = 13.6+(lean*.8 if inner else 0)
        if form == 'ledge' and inner:
            w *= .5
            shelf -= 1.6
        if form == 'fang' and inner and i in (2, 3):
            crest += 2.2
        section_points = [(-1.4, 0), (2.0, 0), (1.50+w, 1.9), (1.84+w*.4, 3.7+w), (1.10-w*.6+lean*.3, 5.6),
                          (1.56+lean*.5, 7.5+w*.8), (1.16+w, 9.4), (1.90-w*.5+lean*.4, 12.0), (4.40+lean, shelf),
                          (4.20+lean*.6, shelf+.8+w*.5), (.90, crest), (-1.4, crest-.4)]
        rings.append([V(x, y, z) for z, y in section_points])
    strata(p, rings, ['secondary', 'secondary', 'primary', 'skin', 'hair', 'skin', 'primary', 'skin',
                      'secondary', 'skin', 'skin', 'secondary'])
    # Hot seams run down the face and a glowing crack lights the overhang.
    seams = {'crag': ((-1.9, 9.6), (2.3, 6.4)), 'spire': ((1.1, 9.8), (-2.6, 5.8)), 'ledge': ((.4, 8.4),),
             'fang': ((-2.2, 10.2),)}[form]
    for x, top in seams:
        path = [V(x, top, 1.30), V(x+.22, top*.70, 1.80), V(x-.16, top*.42, 1.40), V(x+.10, top*.16, 1.84),
                V(x, .10, 2.10)]
        p.tube(path, [.09, .13, .11, .14, .12], 5, 'eye', up=Z, cap_start=True, cap_end=True)
        drum(p, x, 0, 2.40, [(.62, 0), (.56, .05)], 'eye', 7)
    if form == 'spire':
        rock(p, -2.9, 0, 1.70, .90, 2.6, .62, 41, 'primary', 6)
        ember(p, 2.6, 0, 2.20, .80, .18, 42)
    elif form == 'crag':
        rock(p, 2.7, 0, 1.70, 1.0, 2.1, .58, 43, 'skin', 6)
        rock(p, -.6, 5.4, 1.30, .74, .66, .46, 44, 'primary', 5)
    elif form == 'ledge':
        rock(p, 1.6, 0, 1.80, 1.3, 1.6, .70, 45, 'secondary', 6)
        rock(p, -2.4, 0, 1.70, .80, 3.2, .60, 46, 'skin', 6)
    else:
        rock(p, -.4, 0, 1.80, 1.2, 4.2, .70, 47, 'primary', 6)
        rock(p, 2.9, 0, 1.70, .70, 1.3, .50, 48, 'skin', 5)


def abyss(p, pool):
    # A 4 x 8 m floor for the chasm bottom. The seam crosses both short edges at x = -0.4.
    block(p, 0, .03, 0, 4, .06, 8, 'secondary')
    seam = [(-.4, -4), (.42, -2.7), (-.30, -1.2), (.56, .2), (-.12, 1.8), (.40, 3.0), (-.4, 4)]
    rings = [[V(x+o, y, z) for o, y in ((-.08, .06), (-.08, .09), (.08, .09), (.08, .06))]
             for x, z in seam]
    p.loft(rings, 'eye', cap_start=True, cap_end=True)
    stones = [(-1.30, -2.6, .52, .40, 'skin'), (1.24, -1.0, .70, .58, 'primary'),
              (-1.10, 2.4, .62, .34, 'hair'), (1.36, 2.9, .40, .30, 'skin')]
    for i, (x, z, w, h, region) in enumerate(stones):
        rock(p, x, .06, z, w, h, w*.7, 61+i+(9 if pool else 0), region, 5)
    if pool:
        drum(p, .70, .06, -.6, [(1.06, 0), (.98, .035)], 'eye', 9)
        for x, z, r in ((.40, -.9, .30), (1.04, -.2, .22)):
            drum(p, x, .06, z, [(r, 0), (r*.8, .07)], 'secondary', 6)
    else:
        ember(p, -1.50, .06, -.4, .72, .16, 71)


# ---- Spans ------------------------------------------------------------------------

def rib(p, x, z0, z1, y0, y1, rise, radius, region='secondary', sides=6):
    # A segmental arch from one pier face to the next, under the deck.
    path = []
    for i in range(9):
        t = i/8
        path.append(V(x, y0+(y1-y0)*t+rise*math.sin(math.pi*t), z0+(z1-z0)*t))
    p.tube(path, [radius]*9, sides, region, up=V(1, 0, 0), cap_start=True, cap_end=True)
    return path


def plank_span(p):
    # Deck at Y = 0. Chains hang under the deck between the end posts.
    for x in (-.94, .94):
        block(p, x, -.24, 0, .22, .20, 8, 'secondary')
    widths = (.74, .60, .68, .52, .76, .62, .70, .58, .72, .64, .78, .66)
    z = -4
    for i, width in enumerate(widths):
        length = (2.40, 2.28, 2.46, 2.34)[i % 4]
        shift = (.03, -.05, .02, -.02)[i % 4]
        block(p, shift, -.07, z+width/2, length, .14, width, 'primary' if i % 3 else 'skin',
              ao=(-.06, 0, .04)[i % 3])
        z += width
    for s in (-1, 1):
        x = s*1.10
        sag = rib(p, x, -4, 4, -.30, -.30, -1.10, .055, 'metal', 4)
        for t in (2, 5):
            strut(p, (x, sag[t].y, sag[t].z), (x, -.24, sag[t].z), .035, 'metal')
        for z0 in (-3.86, 3.86):
            block(p, x, .46, z0, .20, 1.06, .20, 'primary', corner=.03)
            block(p, x, 1.04, z0, .26, .10, .26, 'metal')
        block(p, x, .40, .30, .14, .94, .14, 'primary')
        p.tube([V(x, .92, -3.86), V(x, .76, -1.6), V(x, .82, .30), V(x, .70, 2.2), V(x, .92, 3.86)],
               [.04]*5, 4, 'metal', up=Z)


def truss_span(p):
    # Deck at Y = 0 with flush rails. Two Warren trusses carry it.
    block(p, 0, -.08, 0, 2.6, .16, 8, 'metal')
    for x in (-.38, .38):
        block(p, x, .012, 0, .08, .024, 8, 'secondary')
    for x, w in ((-.8, .5), (.8, .5)):
        block(p, x, .006, 0, w, .012, 8, 'primary', ao=-.05)
    for s in (-1, 1):
        x = s*1.18
        block(p, x, -.24, 0, .20, .16, 8, 'metal')
        block(p, x, -1.40, 0, .22, .18, 6.4, 'metal')
        nodes = [(-4+i, -.30 if i % 2 == 0 else -1.40) for i in range(9)]
        for (z0, y0), (z1, y1) in zip(nodes, nodes[1:]):
            strut(p, (x, y0, max(-3.2, min(3.2, z0)) if y0 < -1 else z0),
                  (x, y1, max(-3.2, min(3.2, z1)) if y1 < -1 else z1), .07, 'metal')
        for z0 in (-3.9, 3.9):
            block(p, x, .52, z0, .12, 1.04, .12, 'secondary')
        block(p, x, .52, -.6, .10, 1.04, .10, 'secondary')
        strut(p, (x, 1.0, -3.9), (x, 1.0, 3.9), .04, 'metal')
        strut(p, (x, .55, -3.9), (x, .55, 3.9), .03, 'metal')
    for z0 in (-3.2, 3.2):
        block(p, 0, -1.40, z0, 2.36, .14, .16, 'metal')
    lamp(p, 1.18, 1.04, -.6)


def rise_span(p):
    # The deck climbs one storey from Y = 0 at Z = -4 to Y = 1.44 at Z = 4.
    def top(z):
        return STOREY*(z+4)/8
    rings = [[V(x, top(z)+dy, z) for x, dy in ((-1.42, -.40), (1.42, -.40), (1.42, 0), (-1.42, 0))]
             for z in (-4, 4)]
    p.loft(rings, 'skin', cap_start=True, cap_end=True)
    for s in (-1, 1):
        rings = [[V(s*1.30+dx, top(z)+dy, z) for dx, dy in ((-.13, -.04), (.13, -.04), (.13, .54), (-.13, .54))]
                 for z in (-3.96, 3.96)]
        p.loft(rings, 'secondary', cap_start=True, cap_end=True)
        for z0, length, region in ((-3.2, .9, 'metal'), (-.6, 1.3, 'skin'), (2.4, .7, 'accent')):
            if s > 0:
                z0 = -z0 - length*.4
            rings = [[V(s*1.30+dx, top(z)+dy, z) for dx, dy in ((-.17, .50), (.17, .50), (.17, .62), (-.17, .62))]
                     for z in (z0, z0+length)]
            p.loft(rings, region, cap_start=True, cap_end=True)
        arch = rib(p, s*.96, -4.30, 4.30, -2.70, -2.70+STOREY, 2.26, .26, 'skin')
        for t in ((2, 6) if s < 0 else (3, 7)):
            point = arch[t]
            strut(p, (point.x, point.y, point.z), (point.x, top(point.z)-.36, point.z), .09, 'secondary')


def stair_span(p):
    # Eight 0.18 m rises climb from Y = 0 at Z = -2 to Y = 1.44 at Z = 2.
    for i in range(8):
        y = .18*(i+1)
        block(p, 0, y-.20, -1.75+i*.5, 2.60, .40, .50, 'skin' if i % 2 else 'primary', ao=-.03*(i % 3))
    rings = [[V(x, y+STOREY*(z+2)/4, z) for x, y in ((-1.30, -.86), (1.30, -.86), (1.30, -.20), (-1.30, -.20))]
             for z in (-2, 2)]
    p.loft(rings, 'secondary', cap_start=True, cap_end=True)
    for s in (-1, 1):
        rings = [[V(s*1.42+dx, y+STOREY*(z+2)/4, z) for dx, y in ((-.12, -.90), (.12, -.90), (.12, .50), (-.12, .50))]
                 for z in (-2, 2)]
        p.loft(rings, 'skin', cap_start=True, cap_end=True)
        rib(p, s*1.0, -2.30, 2.30, -2.20, -2.20+STOREY, 1.36, .17)
    lamp(p, -1.42, .50+STOREY*.85, 1.4)


# ---- Forge machines ---------------------------------------------------------------

def bellows_furnace(p):
    # The furnace faces +Z. A rocker beam works two bellows on its -X side.
    block(p, .30, .18, -.20, 3.40, .36, 3.20, 'secondary', corner=.12)
    block(p, .45, 1.26, -.35, 2.56, 1.80, 2.50, 'skin', corner=.16, taper=.92)
    section(p, [(-.24, .40), (1.14, .40), (1.14, 1.42), (.45, 1.96), (-.24, 1.42)], .80, 1.00, 'metal')
    section(p, [(-.06, .52), (.96, .52), (.96, 1.34), (.45, 1.74), (-.06, 1.34)], .98, 1.04, 'eye')
    for x in (.16, .45, .74):
        block(p, x, 1.04, 1.08, .07, .96, .06, 'metal')
    block(p, .45, 2.40, -.35, 2.30, .48, 2.22, 'secondary', taper=.70)
    drum(p, .45, 2.64, -.35, [(.86, 0), (.70, .80), (.62, 2.30), (.58, 4.20), (.70, 4.36), (.70, 4.60)],
         'primary', 7)
    for y, r in ((3.90, .64), (5.70, .60)):
        drum(p, .45, y, -.35, [(r+.04, 0), (r+.04, .16)], 'metal', 7)
    drum(p, .45, 7.24, -.35, [(.46, 0), (.20, .44)], 'eye', 7)
    # Each bellows is a hinged wedge of two boards and a leather fold.
    for z0, open_ in ((-.86, .78), (.30, .46)):
        rings = []
        for x, scale in ((-.78, .20), (-1.30, .74), (-1.96, 1.0)):
            h = open_*scale
            rings.append([V(x, .86-.04*scale, z0+dz) for dz in (-.50*scale-.06, .50*scale+.06)] +
                         [V(x, .86+h, z0+dz) for dz in (.50*scale+.06, -.50*scale-.06)])
        p.loft(rings, 'primary', band_regions=['secondary', 'primary'], cap_start=True, cap_end=True)
        strut(p, (-.80, .90, z0), (-.04, 1.00, z0*.6-.30), .07, 'metal')
        block(p, -1.40, .54, z0, .22, .64, .22, 'secondary')
    # The rocker beam pivots on a trestle behind the bellows.
    for z0 in (-1.70, -1.30):
        strut(p, (-1.60, .36, z0), (-1.46, 2.10, -1.50), .07, 'primary')
    strut(p, (-1.46, 2.14, -1.90), (-1.46, 2.14, .90), .09, 'primary')
    for z0, lift in ((-.86, .80), (.30, .48)):
        strut(p, (-1.46, 2.10, z0), (-1.70, .92+lift, z0), .035, 'metal')
    block(p, -1.46, 1.92, 1.02, .42, .40, .34, 'skin', corner=.06)
    lamp(p, 1.62, .36, .92)


def trip_hammer(p):
    # A cam drum lifts the helve. The hammer head drops on the anvil at +X.
    block(p, 0, .12, 0, 3.70, .24, 1.50, 'secondary', corner=.08)
    block(p, 1.20, .48, 0, .86, .48, .80, 'skin', corner=.10)
    block(p, 1.20, .83, 0, .66, .22, .44, 'metal', corner=.05)
    block(p, 1.24, .97, .04, .36, .06, .14, 'eye')
    for z in (-.46, .46):
        block(p, -.40, .86, z, .22, 1.24, .22, 'primary', corner=.03)
    strut(p, (-.40, 1.34, -.56), (-.40, 1.34, .56), .07, 'metal')
    strut(p, (-1.66, 1.12, 0), (1.20, 1.72, 0), .10, 'primary')
    block(p, 1.20, 1.62, 0, .52, .58, .48, 'metal', corner=.08)
    block(p, 1.20, 1.98, 0, .30, .14, .30, 'secondary')
    # The cam drum and its wheel sit at -X.
    for z in (-.58, .58):
        block(p, -1.40, .66, z, .24, .84, .24, 'primary', corner=.03)
    axle(p, -1.40, 1.06, -.80, [(.10, 0), (.10, 1.60)], 'metal', 6)
    axle(p, -1.40, 1.06, -.30, [(.34, 0), (.34, .60)], 'primary', 8)
    for i in range(3):
        a = i*math.tau/3 + .4
        block(p, -1.40+math.cos(a)*.40, 1.06+math.sin(a)*.40, 0, .18, .18, .58, 'metal',
              right=V(math.cos(a), math.sin(a), 0), up=V(-math.sin(a), math.cos(a), 0))
    axle(p, -1.40, 1.06, -.84, [(.24, 0), (.86, .02), (.86, .16), (.24, .18)], 'primary', 10)
    for i in range(5):
        a = i*math.tau/5
        block(p, -1.40+math.cos(a)*.90, 1.06+math.sin(a)*.90, -.76, .14, .30, .20, 'metal',
              right=V(math.cos(a), math.sin(a), 0), up=V(-math.sin(a), math.cos(a), 0))


# ---- Lift and lights ----------------------------------------------------------------

def sheave(p, x, y, z, radius, sides=6):
    # A spoked pulley wheel that turns about X.
    with p.placed(Matrix.Translation(V(x, y, z)) @ Matrix.Rotation(-math.pi/2, 4, 'Z')):
        drum(p, 0, -.07, 0, [(radius, 0), (radius*.86, .035), (radius*.86, .105), (radius, .14)], 'metal', sides)
    for a in (0, math.pi/2):
        block(p, x, y, z, .05, radius*1.7, .06, 'metal', right=V(1, 0, 0), up=V(0, math.cos(a), math.sin(a)))


def lift_headframe(p):
    # The cage rests at the bottom. Two sheaves turn at the crown and the winding drum
    # stands on the -Z sill, so the ropes run from the drum over the sheaves to the cage.
    height = 8.40
    for x in (-1.40, 1.40):
        for z in (-1.30, 1.30):
            strut(p, (x, 0, z), (x*.52, height-.70, z*.52), .10, 'primary')
            block(p, x, .14, z, .40, .28, .40, 'skin')
    for y, inset in ((2.70, .84), (5.30, .66)):
        for s in (-1, 1):
            block(p, 0, y, s*1.30*inset, 2.80*inset, .16, .16, 'primary')
    # Knee braces stiffen the crown and the girts.
    for x in (-1, 1):
        strut(p, (x*.70, height-1.30, 1.10*.56), (x*.30, height-.70, .70), .04, 'primary')
        strut(p, (x*.70, height-1.30, -1.10*.56), (x*.30, height-.70, -.70), .04, 'primary')
    # The crown deck carries two sheaves in bearing blocks.
    block(p, 0, height-.62, 0, 1.70, .20, 1.70, 'primary')
    for x in (-.40, .40):
        block(p, x, height-.40, 0, .18, .26, 1.50, 'metal')
    sheave(p, 0, height-.06, -.36, .44)
    sheave(p, 0, height-.06, .36, .44)
    strut(p, (0, height-.06, -.62), (0, height-.06, .62), .05, 'metal')
    # The open cage has a floor, four posts and a hood.
    block(p, 0, .08, 0, 1.40, .16, 1.40, 'secondary')
    for x in (-.64, .64):
        for z in (-.64, .64):
            block(p, x, 1.18, z, .08, 2.04, .08, 'metal')
    block(p, 0, 2.24, 0, 1.46, .12, 1.46, 'metal')
    # A mesh gate closes the cage front.
    for x in (-.22, .22):
        strut(p, (x, .18, .66), (x, 2.18, .66), .016, 'metal')
    strut(p, (-.64, 1.20, .66), (.64, 1.20, .66), .016, 'metal')
    # Hoist rope, counterweight rope and the back stay rope to the drum.
    strut(p, (0, 2.30, .36), (0, height-.50, .36), .03, 'metal')
    strut(p, (0, height+.30, -.36), (0, 4.10, -.36), .03, 'metal')
    block(p, 0, 3.80, -.36, .40, .60, .30, 'secondary')
    strut(p, (0, height+.32, .20), (0, 1.38, -2.30), .025, 'accent')
    # The winding drum and its brake post sit on the back sill.
    block(p, 0, .12, -2.20, 2.40, .24, .70, 'secondary')
    for x in (-.86, .86):
        block(p, x, .70, -2.20, .20, .94, .40, 'primary')
    with p.placed(Matrix.Translation(V(-.76, 1.10, -2.20)) @ Matrix.Rotation(-math.pi/2, 4, 'Z')):
        drum(p, 0, 0, 0, [(.40, 0), (.30, .08), (.30, 1.44), (.40, 1.52)], 'primary', 8)
    strut(p, (1.00, 1.10, -2.20), (1.30, 1.70, -2.20), .04, 'metal')


def floor_glow(p, inner, outer, seed):
    # Light from the fire stains the floor round the foot. Bands fade from orange to dark.
    rng = random.Random(seed)
    n = 9
    shape = [rng.uniform(.86, 1.0) for _ in range(n)]
    rings = [[p.vert(V(math.cos(i*math.tau/n)*r*shape[i], y, math.sin(i*math.tau/n)*r*shape[i])) for i in range(n)]
             for r, y in ((inner, .012), (inner+(outer-inner)*.45, .008), (outer, 0))]
    for k, ao in ((0, -.14), (1, -.36)):
        for i in range(n):
            j = (i+1) % n
            p.face((rings[k][i], rings[k+1][i], rings[k+1][j], rings[k][j]), 'eye', ao=ao, toward=Y)


def brazier(p, tall):
    # The fire lights the floor through the light map, so the prop carries no floor decal.
    if tall:
        for i in range(3):
            a = i*math.tau/3
            strut(p, (math.cos(a)*.52, 0, math.sin(a)*.52), (math.cos(a)*.16, 1.50, math.sin(a)*.16), .04, 'metal')
            block(p, math.cos(a)*.52, .03, math.sin(a)*.52, .14, .06, .14, 'metal', cap_start=False)
        drum(p, 0, 1.44, 0, [(.14, 0), (.46, .20), (.50, .30), (.42, .30)], 'metal', 8)
        base = 1.70
    else:
        # A carved stone basin: an octagonal foot, a waisted stem and a bowl with a rolled rim.
        block(p, 0, .07, 0, .96, .14, .96, 'secondary', corner=.14, cap_start=False)
        p.lathe([(.36, .14), (.26, .26), (.24, .34), (.44, .52), (.56, .60), (.56, .66), (.46, .68)], 8, 'skin',
                band_regions=['skin', 'secondary', 'skin', 'skin', 'primary', 'primary'], band_ao=[0, -.04, .02, .04, .06, .08])
        base = .64
    drum(p, 0, base-.04, 0, [(.46 if not tall else .40, 0), (.30, .08)], 'eye', 8)
    for i, (dx, dz, h) in enumerate(((0, 0, .62), (.18, .10, .40), (-.16, .12, .34), (.04, -.18, .46))):
        spike(p, dx, base, dz, .14 if i == 0 else .09, h, dx*.4, dz*.4, 'accent' if i == 1 else 'eye')


ENVIRONMENT_PROPS = []


def register(name, label, build, *args):
    def builder(part):
        build(part, *args)
    builder.__name__ = 'prop_monsters_env_' + name
    ENVIRONMENT_PROPS.append((builder, label))


for form, label in (('low', 'Low'), ('mid', 'Rim'), ('high', 'Bridge'), ('crown', 'Crown')):
    register(f'rift_pier_{form}', f'Rift Pier {label} Landing', rift_pier, form)
register('rift_parapet', 'Rift Parapet', parapet, False)
register('rift_parapet_breach', 'Breached Rift Parapet', parapet, True)
register('rift_wall_drop', 'Rift Wall Drop', rift_wall, 'drop')
register('rift_wall_buttress', 'Rift Wall Buttress', rift_wall, 'buttress')
register('rift_wall_seep', 'Rift Wall Lava Seep', rift_wall, 'seep')
register('rift_backdrop_crag', 'Rift Cavern Overhang', backdrop, 'crag')
register('rift_backdrop_spire', 'Rift Cavern Seam Wall', backdrop, 'spire')
register('rift_backdrop_ledge', 'Rift Cavern Stepped Wall', backdrop, 'ledge')
register('rift_backdrop_fang', 'Rift Cavern Fang Wall', backdrop, 'fang')
register('abyss_bed', 'Abyss Ember Bed', abyss, False)
register('abyss_pool', 'Abyss Melt Pool', abyss, True)
register('rift_plank_span', 'Chain Plank Span', plank_span)
register('rift_truss_span', 'Ore Truss Span', truss_span)
register('rift_rise_span', 'Rising Arch Span', rise_span)
register('rift_stair_span', 'Flying Stair Span', stair_span)
register('forge_bellows_furnace', 'Bellows Blast Furnace', bellows_furnace)
register('forge_trip_hammer', 'Cam Trip Hammer', trip_hammer)
register('rift_lift_headframe', 'Cage Lift Headframe', lift_headframe)
register('rift_brazier_tall', 'Tripod Ember Brazier', brazier, True)
register('rift_brazier_low', 'Stone Ember Basin', brazier, False)
