"""Carved statuary, skeletons, bones and machine parts for run-chisel-monsters.

Units are metres, Y up. The build moves each prop so that its lowest point is at Y = 0 and centres
it on X and Z. The notes below give the native frame before that move.

This module holds the shared sculpt parts that the older Monsters modules call:

- `skull` is a faceted cranium with a brow, eye and nose cavities and a toothed jaw. Detail 0 is
  the cheap shelf skull (about 30 triangles); detail 1 is the full skull (about 70 triangles).
- `long_bone` is a long bone with knobbed ends.
- `warden` is an armoured figure with stepped pauldrons, a crested and horned helm, a braided beard
  and a sword or a hammer. Its feet are at Y = 0 and its helm is 3.3 m high at scale 1.
- `spoked_wheel` is an open gear wheel: a toothed rim, spokes and a hub.

The props in this module use the `prop_monsters_env_` IDs. Their frames are in each builder.
"""

import math
import random

from mathutils import Matrix, Vector
import polykit as pk
from polykit import V, X, Y, Z
from props_environment_monsters import drum, section
from props_monsters_quarry import block, rock, strut


# ---- Small helpers -----------------------------------------------------------------------

def _toward(p, direction):
    """A direction in the space of the stored vertices (the current placement applied)."""
    direction = Vector(direction)
    return p._matrix.to_3x3() @ direction if p._matrix is not None else direction


def quad(p, points, region, ao=0.0, toward=Z):
    ids = [p.vert(V(*point)) for point in points]
    p.face(ids, region, ao=ao, toward=_toward(p, toward))


def tri(p, points, region, ao=0.0, toward=Z):
    quad(p, points, region, ao, toward)


def yawed(x, y, z, yaw, s=1.0, pitch=0.0, roll=0.0):
    return (Matrix.Translation(V(x, y, z)) @ Matrix.Rotation(yaw, 4, 'Y') @ Matrix.Rotation(pitch, 4, 'X')
            @ Matrix.Rotation(roll, 4, 'Z') @ Matrix.Scale(s, 4))


def long_bone(p, a, b, r=.028, region='accent', knobs=True):
    """A long bone with knobbed ends: four rings, square section, 28 triangles. Without knobs it is
    a tapered square shaft of 12 triangles, for limbs whose joints touch the next bone."""
    a, b = V(*a), V(*b)
    axis = b-a
    up = Z if abs(axis.normalized().z) < .9 else Y
    if knobs:
        p.tube([a, a+axis*.12, a+axis*.88, b], [r*1.75, r, r, r*1.75], 4, region, up=up, phase=math.pi/4,
               cap_start=True, cap_end=True)
    else:
        p.tube([a, b], [r*1.3, r], 4, region, up=up, phase=math.pi/4, cap_start=True, cap_end=True)


def chain(p, a, b, links, width=.05, region='metal'):
    """A taut chain of open links between two points. Each link is an open square tube (8 triangles)."""
    a, b = V(*a), V(*b)
    axis = b-a
    step = axis/links
    for k in range(links):
        c0 = a+step*k
        c1 = c0+step*1.08
        phase = math.pi/4 if k % 2 else 0.0
        up = Z if abs(axis.normalized().z) < .9 else Y
        p.tube([c0, c1], [(width*.55, width*.18), (width*.55, width*.18)], 4, region, up=up, phase=phase)


# ---- Skulls ------------------------------------------------------------------------------

def _cranium_ring(y, hx, front, back, n):
    if n == 8:
        pts = [(hx*.70, front), (hx, front*.35), (hx, -back*.45), (hx*.55, -back), (-hx*.55, -back),
               (-hx, -back*.45), (-hx, front*.35), (-hx*.70, front)]
    else:
        pts = [(hx*.66, front), (hx, 0), (hx*.60, -back), (-hx*.60, -back), (-hx, 0), (-hx*.66, front)]
    return [V(x, y, z) for x, z in pts]


def cranium(p, detail=1):
    """A skull facing +Z with its jaw on Y = 0. About 0.19 m wide and 0.24 m high.

    Detail 0 is the shelf skull: a six-sided dome on the shelf with the cavities and the teeth line
    on its front, about 25 triangles. Detail 1 adds a brow ridge and a separate jaw, about 70."""
    if not detail:
        rings = [_cranium_ring(0, .088, .090, .095, 6), _cranium_ring(.140, .098, .090, .110, 6)]
        p.loft(rings, 'accent', tip_end=V(0, .215, -.02), ao=.04)
        fz = .094
        for s in (-1, 1):
            pts = [(s*.012, .090), (s*.056, .086), (s*.062, .128), (s*.016, .121)]
            quad(p, [(x, y, fz) for x, y in (pts if s > 0 else pts[::-1])], 'secondary', -.40)
        quad(p, [(-.050, .030, fz), (.050, .030, fz), (.050, .046, fz), (-.050, .046, fz)], 'secondary', -.30)
        return
    rings = [_cranium_ring(.075, .085, .085, .09, 8), _cranium_ring(.150, .098, .095, .115, 8),
             _cranium_ring(.212, .076, .06, .09, 8)]
    p.loft(rings, 'accent', cap_start=True, tip_end=V(0, .245, -.025), band_ao=[.02, .08],
           band_regions=['accent', 'accent'])

    def zf(y):
        return .085+(y-.075)/.075*.010+.004

    # Slanted eye cavities, a nose cavity and the brow ridge.
    for s in (-1, 1):
        pts = [(s*.012, .104), (s*.056, .100), (s*.062, .140), (s*.016, .133)]
        quad(p, [(x, y, zf(y)) for x, y in (pts if s > 0 else pts[::-1])], 'secondary', -.40)
    tri(p, [(-.014, .080, zf(.08)), (.014, .080, zf(.08)), (0, .100, zf(.10))], 'secondary', -.40)
    block(p, 0, .153, .093, .160, .024, .028, 'accent', ao=.10, cap_start=False)
    # The upper jaw and the mandible. A dark line marks the teeth.
    block(p, 0, .040, .040, .110, .080, .090, 'accent', taper=(.94, 1.0), cap_end=False)
    quad(p, [(-.050, .036, .0855), (.050, .036, .0855), (.050, .046, .0855), (-.050, .046, .0855)], 'secondary', -.30)


def skull(p, x, y, z, s=1.0, face=-1, detail=1, yaw=None, pitch=0.0):
    """A skull at (x, y, z) facing +Z when `face` is 1 and -Z when it is -1 (or turned by `yaw`)."""
    if yaw is None:
        yaw = 0.0 if face > 0 else math.pi
    with p.placed(yawed(x, y, z, yaw, s, pitch)):
        cranium(p, detail)


# ---- Bones and remains -------------------------------------------------------------------

def rib_hoops(p, x, y, z, rx, rz, count, gap, region='accent', yaw=0.0):
    """A rib cage: open hoops one above the other. The gaps between them show what is behind."""
    with p.placed(yawed(x, y, z, yaw)):
        for k in range(count):
            r = 1-.10*abs(k-count*.45)
            y0 = k*gap
            p.lathe([(rx*r, y0), (rx*r*1.05, y0+gap*.55)], 6, region, scale_z=rz/rx, phase=0.0)


def bone_heap(p, seed, radius, skulls, femurs, rocks):
    """Crossed long bones and skulls nested in broken stone. No base disc."""
    rng = random.Random(seed)
    for k in range(rocks):
        a = k*math.tau/rocks+rng.uniform(-.3, .3)
        d = rng.uniform(.25, .60)*radius
        rock(p, math.cos(a)*d, 0, math.sin(a)*d, rng.uniform(.14, .24), rng.uniform(.10, .18), rng.uniform(.12, .20),
             seed+k, ('secondary', 'primary')[k % 2], 5)
    for k in range(femurs):
        a = rng.uniform(0, math.tau)
        d = rng.uniform(.05, .85)*radius
        cx, cz = math.cos(a)*d, math.sin(a)*d
        yaw = rng.uniform(0, math.pi)
        half = rng.uniform(.18, .24)
        lift = rng.uniform(.03, .16) if d < radius*.5 else rng.uniform(.0, .05)
        dx, dz = math.cos(yaw)*half, math.sin(yaw)*half
        long_bone(p, (cx-dx, .03+lift, cz-dz), (cx+dx, .03+lift*.3, cz+dz), rng.uniform(.022, .028))
    for k, (sx, sy, sz, yaw, pitch) in enumerate(skulls):
        skull(p, sx, sy, sz, 1.0, yaw=yaw, pitch=pitch, detail=1)


def bone_pile(p):
    # A heap of crossed long bones, a broken rib cage and three skulls in fallen stone. 1.6 m across.
    bone_heap(p, 2101, .80, ((-.10, .14, .06, .3, -.15), (.30, .02, -.24, -.8, .10), (-.48, 0, -.30, 2.4, 0)), 8, 3)
    rib_hoops(p, .30, .02, .30, .14, .10, 3, .07, yaw=.6)
    long_bone(p, (.62, .03, .10), (.70, .03, .52), .022)


def skull_heap(p):
    # A stepped heap of skulls on broken stone, as stacked in an ossuary corner. 1.4 m across.
    rng = random.Random(2111)
    rock(p, 0, 0, 0, .50, .16, .44, 2112, 'secondary', 6)
    spots = []
    for y, count, ring_r in ((.04, 5, .42), (.16, 3, .22)):
        for k in range(count):
            a = k*math.tau/count+y*7
            spots.append((math.cos(a)*ring_r, y, math.sin(a)*ring_r, a-math.pi/2+rng.uniform(-.5, .5), rng.uniform(-.2, .2)))
    spots.append((0, .30, 0, .2, -.12))
    for x, y, z, yaw, pitch in spots:
        skull(p, x, y, z, rng.uniform(.95, 1.05), yaw=yaw if math.hypot(x, z) > .1 else .2, pitch=pitch,
              detail=1 if y > .1 else 0)
    for k in range(4):
        a = k*math.tau/4+.4
        long_bone(p, (math.cos(a)*.45, .03, math.sin(a)*.45), (math.cos(a+.5)*.70, .03, math.sin(a+.5)*.70), .024)


def story_bone_pile(p):
    # A skull and bone pile across a 1.6 x 1.3 m patch: long bones, a rib cage and three skulls.
    bone_heap(p, 461, .78, ((0, .12, .04, 0, -.10), (.44, 0, -.30, 1.0, .05), (-.46, 0, .26, -.6, .05)), 7, 3)
    rib_hoops(p, -.30, .02, -.26, .13, .09, 3, .07, yaw=-.4)


# ---- The hanging skeleton ----------------------------------------------------------------

def shackle_wall(p):
    # A skeleton hangs by its wrists from two taut chains that run up to one iron ring on the wall.
    # The back is at Z = 0, the ring is 2.20 m high and the feet just touch the floor.
    block(p, 0, 2.20, .015, .26, .22, .03, 'metal', corner=.05, cap_start=False)
    ring = []
    for k in range(7):
        a = k*math.tau/6
        c = V(math.cos(a)*.085, 2.12+math.sin(a)*.085, .07)
        ring.append(pk.ring(c, V(math.cos(a), math.sin(a), 0), Z, .020, .020, 4, phase=math.pi/4))
    p.loft(ring, 'metal', ao=.06)
    strut(p, (0, 2.20, .03), (0, 2.20, .07), .03, 'metal')
    wrists = [(s*.24, 1.86, .16) for s in (-1, 1)]
    for w in wrists:
        chain(p, (w[0]*.25, 2.04, .08), (w[0], w[1]+.06, w[2]), 4, .055)
        p.lathe([(.045, -.03), (.045, .03)], 6, 'metal', center=w, ao=-.04)
    # The skull hangs forward and to one side.
    skull(p, .03, 1.38, .24, 1.0, yaw=.25, pitch=.55, detail=1)
    strut(p, (0, 1.40, .17), (0, .80, .20), .022, 'accent')
    rib_hoops(p, 0, 1.00, .19, .14, .10, 4, .075)
    block(p, 0, .80, .20, .24, .10, .12, 'accent', taper=(.8, 1.0))
    quad(p, [(-.05, .78, .262), (.05, .78, .262), (.05, .82, .262), (-.05, .82, .262)], 'secondary', -.30)
    for s in (-1, 1):
        sh = V(s*.15, 1.30, .19)
        el = V(s*.22, 1.58, .17)
        wr = V(*wrists[(s+1)//2])
        long_bone(p, sh, el, .020, knobs=False)
        long_bone(p, el, wr, .017, knobs=False)
        block(p, wr.x+s*.01, wr.y+.07, wr.z, .05, .10, .03, 'accent', cap_start=False)
        hip, knee, ankle = V(s*.08, .76, .21), V(s*.11, .40, .30), V(s*.09, .06, .24)
        long_bone(p, hip, knee, .024, knobs=False)
        long_bone(p, knee, ankle, .020, knobs=False)
        block(p, ankle.x, .025, ankle.z+.06, .07, .05, .16, 'accent', cap_start=False)
    # Bones that fell from the chains lie on the floor below.
    for a, b in (((-.82, .025, .30), (-.42, .03, .58)), ((.40, .025, .80), (.86, .03, .62)),
                 ((-.20, .025, .92), (.18, .03, .98))):
        long_bone(p, a, b, .022)
    skull(p, -.56, 0, .82, .9, yaw=.9, detail=0)


# ---- The armoured warden -----------------------------------------------------------------

def _torso_ring(y, hx, hz):
    return [V(hx, y, -hz), V(hx, y, hz*.45), V(hx*.42, y, hz), V(-hx*.42, y, hz), V(-hx, y, hz*.45), V(-hx, y, -hz)]


def warden(p, weapon='sword', crown=False, robe=False):
    """An armoured figure that faces +Z with its feet on Y = 0. The helm top is 3.3 m high."""
    if robe:
        p.lathe([(.56, 0), (.54, .40), (.46, 1.10), (.48, 1.44)], 6, 'primary', scale_z=.80, phase=0.0,
                band_regions=['secondary', 'primary', 'primary'], cap_start=True)
        for s in (-1, 1):
            block(p, s*.22, .07, .38, .24, .14, .26, 'metal', cap_start=False)
    else:
        for s in (-1, 1):
            block(p, s*.25, .09, .10, .30, .18, .46, 'metal', taper=(1.0, .8), cap_start=False)
            p.prism((s*.25, .16, 0), (s*.26, .80, 0), .17, .20, 6, 'skin', up=Z, cap_start=False, cap_end=False)
        p.lathe([(.46, .70), (.60, 1.05), (.55, 1.44)], 6, 'primary', scale_z=.80, phase=0.0,
                band_regions=['metal', 'primary'])
        for s in (-1, 1):
            p.plate(V(s*.22, .98, .45), V(0, -.25, 1), Y, .34, .44, .035, 'metal', shrink=.82)
    p.lathe([(.56, 1.40), (.56, 1.56)], 6, 'accent', scale_z=.78, phase=0.0)
    block(p, 0, 1.48, .44, .18, .16, .05, 'accent', cap_start=False)
    # The torso has a raised keel down the breastplate and a carved emblem.
    p.loft([_torso_ring(1.54, .48, .30), _torso_ring(2.00, .60, .35), _torso_ring(2.40, .68, .34),
            _torso_ring(2.60, .38, .26)], 'skin', cap_end=True, band_regions=['skin', 'skin', 'primary'])
    for y, w in ((1.66, .62), (1.80, .68)):
        p.plate(V(0, y, .32), V(0, -.1, 1), Y, w*1.12, .10, .025, 'metal', shrink=.86)
    p.plate(V(0, 2.12, .36), V(0, .12, 1), Y, .34, .34, .035, 'accent', shrink=.70)
    p.plate(V(0, 2.12, .395), V(0, .12, 1), V(1, 1, 0), .14, .14, .02, 'primary', shrink=.6)
    # Stepped pauldrons over the arms.
    for s in (-1, 1):
        c = V(s*.66, 2.40, 0)
        p.lathe([(.34, -.02), (.36, .12), (.19, .27)], 6, 'metal', center=c, scale_z=.92, cap_start=True,
                cap_end=True, band_regions=['accent', 'metal'])
        p.lathe([(.40, -.18), (.40, -.04)], 6, 'metal', center=c, scale_z=.94, ao=-.04)
        p.tube([V(s*.70, 2.34, .02), V(s*.70, 1.92, .18)], [.16, .16], 5, 'skin', up=Z)
        p.tube([V(s*.70, 1.95, .19), V(s*.22, 1.80, .50)], [.14, .18], 6, 'metal', up=Z, cap_start=True)
    block(p, 0, 1.80, .55, .48, .22, .24, 'metal', cap_start=False)
    quad(p, [(-.24, 1.76, .672), (.24, 1.76, .672), (.24, 1.775, .672), (-.24, 1.775, .672)], 'secondary', -.30)
    # The gorget and the helm with a T visor.
    p.lathe([(.30, 2.56), (.24, 2.70)], 6, 'metal', phase=0.0)
    p.lathe([(.22, 2.64), (.30, 2.82), (.29, 3.08)], 6, 'skin', phase=0.0, scale_z=.98, tip_end=V(0, 3.30, -.02),
            band_regions=['metal', 'skin'])
    p.lathe([(.315, 2.95), (.315, 3.02)], 6, 'accent', phase=0.0, scale_z=.98)
    fz = .27
    quad(p, [(-.13, 2.88, fz), (.13, 2.88, fz), (.13, 2.93, fz), (-.13, 2.93, fz)], 'secondary', -.45)
    quad(p, [(-.035, 2.72, fz), (.035, 2.72, fz), (.035, 2.88, fz), (-.035, 2.88, fz)], 'secondary', -.45)
    if crown:
        p.lathe([(.32, 3.04), (.34, 3.20)], 6, 'accent', phase=0.0)
        for k in range(5):
            a = math.pi/2+k*math.tau/5
            x, z = math.cos(a)*.30, math.sin(a)*.30
            p.tube([V(x, 3.18, z), V(x*1.08, 3.36, z*1.08)], [.07, .045], 4, 'accent', up=Z,
                   tip_end=V(x*1.15, 3.52, z*1.15))
    else:
        with p.placed(Matrix.Rotation(math.pi/2, 4, 'Y')):
            section(p, [(-.30, 3.02), (.26, 3.04), (.30, 3.18), (0, 3.46), (-.32, 3.30)], -.025, .025, 'accent')
        for s in (-1, 1):
            p.tube([V(s*.26, 2.98, 0), V(s*.46, 3.10, -.02), V(s*.58, 3.36, -.06)], [.07, .055, .035], 4, 'accent',
                   up=Z, tip_end=V(s*.54, 3.58, -.10))
    # The braided beard falls over the gorget.
    p.tube([V(0, 2.78, .26), V(0, 2.44, .42), V(0, 2.20, .47)], [(.20, .07), (.16, .07), (.07, .05)], 4,
           'primary', up=Z, cap_start=True, tip_end=V(0, 2.06, .48), band_regions=['primary', 'accent'])
    if weapon == 'sword':
        bl = [[V(-.10, y, .64), V(0, y, .67), V(.10, y, .64), V(0, y, .61)] for y in (1.58, .26)]
        p.loft(bl, 'metal', cap_start=True, tip_end=V(0, .02, .64))
        for s in (-1, 1):
            quad(p, [(-.016, .40, .64+s*.031), (.016, .40, .64+s*.031), (.016, 1.50, .64+s*.031),
                     (-.016, 1.50, .64+s*.031)], 'secondary', -.25, toward=V(0, 0, s))
        block(p, 0, 1.62, .64, .76, .08, .12, 'metal', taper=(1.0, .8))
        p.prism((0, 1.64, .64), (0, 1.72, .64), .035, .035, 4, 'primary', up=Z, cap_start=False, cap_end=False)
        drum(p, 0, 1.90, .62, [(.05, 0), (.08, .05), (.04, .11)], 'accent', 5)
    else:
        strut(p, (0, .14, .68), (0, 1.94, .62), .05, 'primary')
        block(p, 0, .30, .68, .74, .44, .44, 'metal', corner=.06)
        block(p, 0, .30, .68, .78, .08, .48, 'accent')
        drum(p, 0, 1.94, .62, [(.05, 0), (.08, .06), (.04, .12)], 'accent', 5)


def plinth(p, w, d, h, panel=True):
    """A stepped plinth with a recessed front panel and a cornice. The top is at Y = h."""
    block(p, 0, h*.30, 0, w, h*.60, d, 'secondary', corner=.08, cap_start=False)
    block(p, 0, h*.72, 0, w*.90, h*.24, d*.90, 'skin', cap_start=False)
    block(p, 0, h*.92, 0, w*.96, h*.16, d*.96, 'secondary', bevel=.03, cap_start=False)
    if panel:
        p.plate(V(0, h*.30, d/2+.002), Z, Y, w*.70, h*.36, .02, 'primary', shrink=.86)
        block(p, 0, h*.30, d/2+.02, w*.40, h*.05, .02, 'accent', cap_start=False)


def guardian_statue(p, s=1.0):
    # A stone warden on a stepped plinth with a great sword planted point down. 4.7 m high at s = 1.
    with p.placed(Matrix.Scale(s, 4)):
        plinth(p, 1.80, 1.80, .80)
        with p.placed(Matrix.Translation(V(0, .80, -.10)) @ Matrix.Scale(1.14, 4)):
            warden(p, 'sword')


def colossus(p):
    # A crowned ash king stands on a stepped plinth with a great hammer, head down. 9.2 m high.
    plinth(p, 3.40, 2.80, 1.08)
    with p.placed(Matrix.Translation(V(0, 1.08, -.10)) @ Matrix.Scale(2.15, 4)):
        warden(p, 'hammer', crown=True, robe=True)


def vault_guardian(p):
    # A horned warden rests both hands on a sword. The figure faces +Z and is 4.3 m high.
    plinth(p, 1.90, 1.90, .80, panel=False)
    with p.placed(Matrix.Translation(V(0, .80, -.08)) @ Matrix.Scale(1.0, 4)):
        warden(p, 'sword')


# ---- Cloth -------------------------------------------------------------------------------

def cloth(p, width, top, bottom, seed, region='primary', two_sided=True, z=0.0, folds=6, rows=4, tear=.30):
    """A hanging cloth that faces +Z: vertical folds across it and a torn hem of uneven points.
    The top edge is at Y = top and the longest hem point reaches Y = bottom."""
    rng = random.Random(seed)
    xs = [-width/2+width*i/folds for i in range(folds+1)]
    hem_y = bottom+tear
    ring_rows = []
    for r in range(rows):
        t = r/(rows-1)
        y = top+(hem_y-top)*t
        sway = .03*math.sin(t*2.6+seed)
        ring_rows.append([V(x*(1-.04*t), y, z+sway+(.045 if i % 2 else -.045)*(.4+.6*t)) for i, x in enumerate(xs)])
    p.loft(ring_rows, region, closed=False, toward=Z, two_sided=two_sided, thickness=.006, inner_ao=-.12,
           band_ao=[.02*(r % 2) for r in range(rows-1)])
    last = ring_rows[-1]
    for i in range(folds):
        a, b = last[i], last[i+1]
        drop = tear*(.3+.7*rng.random()) if i % 2 == 0 else tear*rng.uniform(.0, .45)
        tip = V((a.x+b.x)/2+rng.uniform(-.04, .04), hem_y-drop, (a.z+b.z)/2)
        ids = [p.vert(a), p.vert(b), p.vert(tip)]
        p.face(ids, region, ao=-.03, toward=_toward(p, Z))
        if two_sided:
            back = [p.vert(v-V(0, 0, .006)) for v in (a, b, tip)]
            p.face(back, region, ao=-.15, toward=_toward(p, -Z))
    return ring_rows


def emblem(p, x, y, z, size, region='accent', inner='secondary'):
    """A stitched horned-skull emblem on cloth: a shield outline, a dark mask and two horns."""
    pts = [(-.5, .45), (.5, .45), (.5, -.05), (0, -.55), (-.5, -.05)]
    ids = [p.vert(V(x+px*size, y+py*size, z)) for px, py in pts]
    p.face(ids, region, toward=_toward(p, Z))
    for sgn in (-1, 1):
        tri(p, [(x+sgn*.18*size, y+.05*size, z+.004), (x+sgn*.06*size, y+.05*size, z+.004),
                (x+sgn*.12*size, y-.10*size, z+.004)][::sgn], inner, -.30)
        tri(p, [(x+sgn*.30*size, y+.30*size, z+.004), (x+sgn*.42*size, y+.38*size, z+.004),
                (x+sgn*.48*size, y+.78*size, z+.004)][::sgn], region, .05)


def hall_banner(p):
    # A war banner hangs from an iron rod with finials. It faces +Z, 1.1 m wide and 3.2 m long.
    strut(p, (-.70, 3.30, 0), (.70, 3.30, 0), .035, 'metal')
    for s in (-1, 1):
        p.lathe([(.05, 0), (.07, .05), (.02, .14)], 5, 'metal', center=(s*.74, 3.26, 0), cap_start=True)
    cloth(p, 1.10, 3.26, .02, 31, 'primary', two_sided=True, z=.02, tear=.42)
    for x in (-.44, .44):
        quad(p, [(x-.025, .80, .07), (x+.025, .80, .07), (x+.025, 3.20, .07), (x-.025, 3.20, .07)], 'accent')
    emblem(p, 0, 2.30, .075, .62)
    block(p, 0, 3.10, .07, 1.04, .08, .03, 'accent', cap_start=False)


def war_banner(p):
    # A standing war banner on a cross-staff and a stepped stone foot. The cloth faces +Z.
    drum(p, 0, 0, 0, [(.36, 0), (.34, .10), (.26, .12), (.24, .22), (.12, .26)], 'secondary', 6)
    strut(p, (0, .20, 0), (0, 3.10, 0), .045, 'primary')
    p.tube([V(0, 3.10, 0), V(0, 3.20, 0)], [.06, .04], 5, 'metal', up=Z, cap_start=True, tip_end=V(0, 3.44, 0))
    strut(p, (-.62, 2.90, .04), (.62, 2.90, .04), .03, 'primary')
    cloth(p, 1.14, 2.88, .62, 41, 'primary', two_sided=True, z=.08, folds=6, tear=.38)
    emblem(p, 0, 2.16, .135, .50)
    for s in (-1, 1):
        strut(p, (s*.60, 2.90, .04), (s*.62, 2.40, .06), .01, 'accent')


def tapestry(p, emblem_region='accent'):
    # A torn tapestry on an iron rod. The back is at Z = 0. The lowest hem point is the lowest
    # point; the rod is 2.2 m above it.
    strut(p, (-.85, 2.20, .06), (.85, 2.20, .06), .025, 'metal')
    for s in (-1, 1):
        p.lathe([(.035, 2.17), (.05, 2.20), (.035, 2.23)], 5, 'metal', center=(s*.90, 0, .06))
    cloth(p, 1.56, 2.18, 0, 2261, 'primary', two_sided=False, z=.06, folds=6, tear=.70)
    quad(p, [(-.72, 1.96, .112), (.72, 1.96, .112), (.72, 2.02, .112), (-.72, 2.02, .112)], 'metal')
    emblem(p, 0, 1.42, .114, .56, emblem_region)


# ---- Carved masonry ----------------------------------------------------------------------

def voussoirs(p, r_in, r_out, spring, count, depth, region='skin', key_region='primary', key_out=.10):
    """A ring of wedge stones over an opening of radius `r_in` that springs at Y = `spring`."""
    for i in range(count):
        a0, a1 = math.pi*i/count, math.pi*(i+1)/count
        key = i == count//2
        ro = r_out+(.14 if key else 0)
        outline = [(math.cos(a0)*r_in, spring+math.sin(a0)*r_in), (math.cos(a1)*r_in, spring+math.sin(a1)*r_in),
                   (math.cos(a1)*ro, spring+math.sin(a1)*ro), (math.cos(a0)*ro, spring+math.sin(a0)*ro)]
        d = depth/2+(key_out if key else 0)
        section(p, outline, -d, d, key_region if key else region, -.05*(i % 2))


def carved_archway(p):
    # A carved stone portal along Z. The clear opening is 1.20 m wide and 2.60 m high at the crown.
    # Each pier has a plinth, a panelled shaft and a moulded capital. Wedge stones and a carved
    # keystone ring the arch. The outer width is 2.40 m.
    for s in (-1, 1):
        x = s*.90
        block(p, x, .15, 0, .64, .30, .92, 'secondary', corner=.05, cap_start=False)
        block(p, x, 1.10, 0, .56, 1.60, .80, 'skin', cap_start=False)
        for face in (-1, 1):
            p.plate(V(x, 1.10, face*.402), V(0, 0, face), Y, .34, 1.20, .025, 'primary', shrink=.84)
        block(p, x, 1.99, 0, .66, .18, .90, 'secondary', bevel=.03)
    voussoirs(p, .60, 1.08, 2.0, 7, .80)
    for s in (-1, 1):
        section(p, [(s*.60, 2.08), (s*1.20, 2.08), (s*1.20, 3.08), (s*1.00, 3.08),
                    (s*.98, 2.60), (s*.60, 2.08)][::s], -.36, .36, 'primary', -.06)
    block(p, 0, 3.16, 0, 2.48, .18, .92, 'secondary', bevel=.03)
    p.plate(V(0, 2.88, .52), Z, Y, .26, .30, .04, 'accent', shrink=.6)
    p.plate(V(0, 2.88, -.52), -Z, Y, .26, .30, .04, 'accent', shrink=.6)


def shrine_altar(p):
    # A horned shrine: three chamfered steps, a panelled altar with an offering basin of embers,
    # and a carved lintel on two horned posts behind it. 2.2 m wide and 2.0 m deep.
    for k, (w, d) in enumerate(((2.22, 2.02), (1.90, 1.70), (1.56, 1.36))):
        block(p, 0, .10+k*.18, .06*k, w, .18, d, 'secondary' if k % 2 == 0 else 'skin', corner=.05,
              cap_start=k == 0)
    block(p, 0, .84, .26, 1.04, .62, .72, 'skin', corner=.04, cap_start=False)
    for x in (-.28, .28):
        p.plate(V(x, .84, .621), Z, Y, .36, .40, .025, 'primary', shrink=.80)
    block(p, 0, 1.18, .26, 1.16, .08, .82, 'secondary', bevel=.02)
    p.lathe([(.30, 1.22), (.36, 1.32), (.30, 1.36), (.24, 1.30)], 7, 'metal', center=(0, 0, .26), cap_start=True,
            cap_end=True, band_regions=['metal', 'accent', 'metal'])
    p.lathe([(.26, 1.31), (.16, 1.34)], 7, 'eye', center=(0, 0, .26), cap_end=True)
    for s in (-1, 1):
        block(p, s*.78, 1.40, -.58, .38, 2.00, .42, 'skin', taper=(.86, .86), cap_start=False)
        block(p, s*.78, .52, -.58, .46, .16, .50, 'secondary', cap_start=False)
        p.tube([V(s*.78, 2.40, -.58), V(s*1.02, 2.62, -.56), V(s*1.08, 2.96, -.50)], [.12, .09, .05], 5,
               'accent', up=Z, tip_end=V(s*.98, 3.20, -.46))
    block(p, 0, 2.48, -.58, 2.02, .32, .52, 'secondary', corner=.04)
    p.plate(V(0, 2.48, -.315), Z, Y, 1.30, .18, .02, 'primary', shrink=.86)
    for k in range(5):
        block(p, -.48+k*.24, 2.48, -.29, .10, .10, .02, 'accent', right=V(1, 1, 0).normalized(),
              up=V(-1, 1, 0).normalized(), cap_start=False)


def tomb_face(p, h):
    # A carved tomb wall: a stepped plinth, two fluted pilasters with capitals, a burial niche with
    # a carved seal slab, a recessed panel with a fret band, and a cornice. The face is at Z = 1.55.
    block(p, 0, h/2, 1.85, 3.00, h, .30, 'secondary', cap_start=False)
    block(p, 0, .20, 1.60, 3.00, .40, .22, 'skin', cap_start=False)
    block(p, 0, .46, 1.65, 3.00, .12, .14, 'secondary', cap_start=False)
    for x in (-1.18, 1.18):
        block(p, x, 1.95, 1.64, .40, 2.90, .18, 'skin', cap_start=False)
        quad(p, [(x-.05, .70, 1.549), (x+.05, .70, 1.549), (x+.05, 3.20, 1.549), (x-.05, 3.20, 1.549)], 'primary', -.15,
             toward=-Z)
        block(p, x, 3.46, 1.62, .50, .14, .24, 'secondary', cap_start=False)
    # The burial niche: a stepped pointed frame, a dark recess and a seal slab with a carved cross.
    section(p, [(-.78, .52), (.78, .52), (.78, 1.70), (0, 2.18), (-.78, 1.70)], 1.62, 1.68, 'secondary', .02)
    section(p, [(-.64, .56), (.64, .56), (.64, 1.66), (0, 2.04), (-.64, 1.66)], 1.58, 1.64, 'primary', -.28)
    block(p, 0, 1.08, 1.56, 1.00, .92, .08, 'skin', ao=-.04, cap_start=False)
    fz = 1.519
    quad(p, [(-.05, .80, fz), (.05, .80, fz), (.05, 1.46, fz), (-.05, 1.46, fz)], 'secondary', -.25, toward=-Z)
    quad(p, [(-.23, 1.19, fz-.001), (.23, 1.19, fz-.001), (.23, 1.29, fz-.001), (-.23, 1.29, fz-.001)], 'secondary', -.25,
         toward=-Z)
    # The upper panel is recessed, with a fret band.
    block(p, 0, 2.86, 1.64, 1.70, .86, .18, 'skin', cap_start=False)
    quad(p, [(-.70, 2.55, 1.548), (.70, 2.55, 1.548), (.70, 3.17, 1.548), (-.70, 3.17, 1.548)], 'primary', -.22, toward=-Z)
    # A meander fret: alternating runs and risers inlaid on the recessed panel.
    fz = 1.519
    for k in range(6):
        x = -.55+k*.22
        y = 2.86+(.08 if k % 2 else -.08)
        quad(p, [(x-.09, y-.03, fz), (x+.09, y-.03, fz), (x+.09, y+.03, fz), (x-.09, y+.03, fz)], 'accent', toward=-Z)
        quad(p, [(x+.06, 2.75, fz), (x+.11, 2.75, fz), (x+.11, 2.97, fz), (x+.06, 2.97, fz)], 'accent', toward=-Z)
    block(p, 0, h-.18, 1.62, 3.00, .30, .24, 'skin', ao=.06)


def bridge_deck(p, length, half=1.42, top=1.60, balusters=True):
    """Flagstones, coping curbs and a balustrade with turned balusters on a bridge deck along Z."""
    rows = int(round(length/(1.34 if balusters else 2.0)))
    for r in range(rows):
        z = -length/2+(r+.5)*length/rows
        for k, (x, w) in enumerate(((-.62, .98), (.44, 1.18)) if r % 2 else ((-.44, 1.18), (.62, .98))):
            block(p, x, top+.004, z, w-.03, .02, length/rows-.03, 'skin', ao=-.03*((r+k) % 3), cap_start=False)
    for s in (-1, 1):
        if balusters:
            block(p, s*(half-.11), top+.08, 0, .26, .16, length, 'secondary', cap_start=False)
        block(p, s*(half-.11), top+.95, 0, .22, .10, length, 'secondary')
        if not balusters:
            block(p, s*(half-.11), top+.45, 0, .22, .90, length, 'skin', cap_start=False)
            for i in range(int(length/2)):
                p.plate(V(s*(half-.21), top+.52, -length/2+1+2*i), V(-s, 0, 0), Y, 1.60, .44, .02, 'primary', shrink=.88)
            continue
        posts = int(round(length/2))+1
        for i in range(posts):
            z = -length/2+.14+i*(length-.28)/(posts-1)
            block(p, s*(half-.11), top+.56, z, .24, .78, .24, 'skin', cap_start=False)
        for i in range(int(round(length/.40))):
            z = -length/2+.40*(i+.5)
            if min(abs(z-(-length/2+.14+j*(length-.28)/(posts-1))) for j in range(posts)) < .22:
                continue
            p.lathe([(.065, top+.16), (.04, top+.90)], 4, 'primary', center=(s*(half-.11), 0, z), phase=0.0)


# ---- Forge and lava ----------------------------------------------------------------------

def spoked_wheel(p, x, y, z, r, teeth, depth, spokes, sides=None, region='metal'):
    """An open gear wheel that turns in the XY plane: a toothed rim, flat spokes and a hub."""
    n = sides or teeth
    with p.placed(Matrix.Translation(V(x, y, z)) @ Matrix.Rotation(math.pi/2, 4, 'X')):
        prof = [(r*.80, -depth/2), (r*.92, -depth/2), (r*.92, depth/2), (r*.80, depth/2), (r*.80, -depth/2)]
        p.lathe(prof, n, region, phase=0.0, band_regions=[region, region, region, 'primary'],
                band_ao=[.04, .0, .04, -.12])
        p.lathe([(r*.20, -depth/2-.05), (r*.24, -depth/2), (r*.24, depth/2), (r*.20, depth/2+.05)], 6, 'primary',
                cap_start=True, cap_end=True)
    for i in range(teeth):
        a = (i+.5)*math.tau/teeth
        block(p, x+math.cos(a)*(r*.97), y+math.sin(a)*(r*.97), z, r*.20, r*.14, depth*.92, region,
              taper=(.7, 1.0), right=V(-math.sin(a), math.cos(a), 0), up=V(math.cos(a), math.sin(a), 0), cap_start=False)
    for i in range(spokes):
        a = i*math.tau/spokes
        c = r*.52
        block(p, x+math.cos(a)*c, y+math.sin(a)*c, z, r*.12, r*.58, depth*.55, region, cap_start=False, cap_end=False,
              right=V(-math.sin(a), math.cos(a), 0), up=V(math.cos(a), math.sin(a), 0))


def gear_train(p):
    # A great spoked wheel drives a pinion on a braced timber frame. Both turn in the XY plane.
    block(p, 0, .14, 0, 3.6, .28, 1.10, 'secondary')
    for x in (-1.60, 1.60):
        for zz in (-.40, .40):
            block(p, x, 1.84, zz, .20, 3.40, .20, 'primary', cap_start=False, cap_end=False)
    block(p, 0, 3.58, 0, 3.6, .22, 1.0, 'primary')
    for zz in (-.40, .40):
        strut(p, (-1.60, .40, zz), (-.50, 1.70, zz), .07, 'primary')
    spoked_wheel(p, -.42, 1.80, 0, 1.18, 12, .22, 6)
    spoked_wheel(p, 1.00, 2.48, 0, .52, 8, .24, 4)
    strut(p, (1.00, 2.48, -.40), (1.00, 2.48, .40), .05, 'metal')
    strut(p, (-.42, 1.80, -.40), (-.42, 1.80, .40), .07, 'metal')
    block(p, 1.0, 1.20, 0, .40, .50, .40, 'skin', cap_start=False)


def forge_wall(p):
    # Three arched fireboxes share one wall. Each has a stone frame with a keystone, a dark throat,
    # a bed of glowing coals, an iron grate and a hood. The wall face is at Z = 1.35.
    block(p, 0, 1.2, 1.86, 4, 2.4, .28, 'primary', cap_start=False)
    for x in (-1.28, 0, 1.28):
        section(p, [(x-.63, 0), (x+.63, 0), (x+.59, 1.39), (x+.31, 1.74), (x-.31, 1.74), (x-.59, 1.39)],
                1.38, 1.76, 'skin')
        section(p, [(x-.44, .12), (x+.44, .12), (x+.44, 1.06), (x, 1.40), (x-.44, 1.06)], 1.34, 1.40, 'secondary', -.32)
        section(p, [(x-.30, .14), (x+.30, .14), (x+.30, .82), (x, 1.06), (x-.30, .82)], 1.33, 1.34, 'eye', -.18)
        p.plate(V(x, 1.42, 1.37), -Z, Y, .18, .22, .05, 'accent', shrink=.7)
        for dx, h in ((-.18, .12), (.02, .18), (.20, .10)):
            p.prism((x+dx, .12, 1.33), (x+dx*1.1, .12+h, 1.32), .07, .03, 5, 'eye', up=Z, cap_start=False, ao=.2)
        for dx in (-.24, 0, .24):
            block(p, x+dx, .70, 1.30, .05, 1.0, .05, 'metal', cap_start=False, cap_end=False)
        block(p, x, .62, 1.30, .86, .05, .06, 'metal', cap_start=False)
        block(p, x, 2.06, 1.58, .62, .66, .50, 'metal', taper=(.62, .70), cap_start=False)
        block(p, x, 1.78, 1.40, .80, .10, .12, 'metal', cap_start=False)


def rift_bed(p):
    # A 4 x 4 m chasm floor tile. A molten channel crosses it: basalt banks slope to a crusted
    # orange margin and a bright core, with dark crust islands floating on it.
    block(p, 0, .005, 0, 4, .01, 4, 'secondary')
    points = [(-2, 0), (-1.32, .11), (-.78, -.36), (.18, -.17), (.82, .27), (1.49, -.12), (2, 0)]
    section_pts = [(-.66, .05), (-.44, .022), (-.30, .016), (-.12, .019), (.12, .019), (.30, .016), (.44, .022), (.66, .05)]
    rings = [[V(x, y, z+dz) for dz, y in section_pts] for x, z in points]
    with p.placed(Matrix.Identity(4)):
        p.loft([[r[i] for r in rings] for i in range(len(section_pts))][::-1], 'eye', closed=False, toward=Y,
               band_regions=['secondary', 'eye', 'eye', 'eye', 'eye', 'eye', 'secondary'],
               band_ao=[-.06, -.42, -.18, .14, -.18, -.42, -.06])
    rng = random.Random(4471)
    for k in range(5):
        i = rng.randrange(1, len(points)-1)
        x, z = points[i]
        x += rng.uniform(-.25, .25)
        rock(p, x, .010, z+rng.uniform(-.18, .18), rng.uniform(.08, .16), .03, rng.uniform(.06, .12), 4480+k,
             'secondary', 5)
    for i, (x, z, w, h) in enumerate(((-.74, .84, .65, .32), (.67, -.97, .79, .44), (.98, 1.03, .38, .28))):
        rock(p, x, .01, z, w, h, w*.65, 47+i, 'skin', 5)


# ---- Registration ------------------------------------------------------------------------

ENVIRONMENT_PROPS = []


def register(name, label, build, *args):
    def builder(part):
        build(part, *args)
    builder.__name__ = 'prop_monsters_env_' + name
    ENVIRONMENT_PROPS.append((builder, label))
