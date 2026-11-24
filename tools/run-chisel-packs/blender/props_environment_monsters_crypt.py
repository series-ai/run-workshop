"""Crypt network, traps, chasm rigs and the canyon threshold for run-chisel-monsters.

Units are metres, Y up. The build moves each prop so that its lowest point is at Y = 0 and
centres it on X and Z. The notes below give the native frame before that move.

- Ossuary bays use the Ember Court 4 m bay (see props_environment_monsters): piers at the four
  corners, a wall face on each closed side, and the walking floor at 0.16 m on a floor piece
  below. Side 0 faces +Z and side numbers turn toward +X. The walls are 2.40 m high, so the
  Ember Court vaults sit on them at 2.40 m. The bounds are exactly 4 x 4 m.
- Hall bays are 4.20 m high and use the same piers and sides. Set a carved pillar on each inner
  grid node of a hall and an Ember Court vault on each bay at 4.20 m.
- Wall traps mount on a wall face. They face +Z, their back is at Z = 0 and they stand on the
  floor at Y = 0. The saw blade reaches 0.57 m from the wall and the dart panel 0.27 m. Set them
  0.01 m in front of a wall face (Z 1.69 m from a bay centre).
- The collapsed floor fills a 4 x 4 m cell. Its rim is at 0.16 m and the pit is 1.16 m deep,
  so set its base at Y = -1.0. Keep routes off the 2.4 m hole in the middle.
- The giant chains span 16 m along X between two anchor stones. The lowest link is 0.1 m
  below the anchor base, which is the lowest point.
- The ore crane stands on a 3 x 3 m base and reaches 4.6 m toward +X. The bucket hangs 2.0 m
  below the jib head.
- The skull portal faces +Z. It is 8 m wide and 9.6 m high, and its mouth is a passage 2.4 m
  wide, 3.0 m high and 1.6 m deep (Z -0.8 to 0.8) with the floor at 0.16 m.
- Canyon plateau tiles fill a 4 x 4 m cell. The walking surface is at 2.40 m. The canyon stair
  is 4.4 m wide and 8 m long. It falls along -Z from a 2.40 m landing (Z 3.5 to 4.0) to a
  0.16 m landing (Z -4.0 to -3.5). The canyon flags fill a 4 x 4 m cell at 0.16 m.
- Canyon cliffs are 8 m long, face +Z and stand up to 12 m high. Their front is at Z = 0.
"""

import math
import random

from mathutils import Matrix
from build_props import make_contract, sample_prop_clip
import polykit as pk
from polykit import V, X, Y, Z
from props_environment_monsters import drum, section, turn
from props_environment_monsters_chambers import FLAG_JOINTS, flag_nodes
from props_environment_monsters_vaults import hang
from props_monsters_quarry import block, rock, strut


# ---- Shared parts ------------------------------------------------------------------------

def plain_pier(p, x, z, h):
    # A square pier with a cap. It carries a corner of a bay.
    block(p, x, (h-.26)/2, z, .50, h-.26, .50, 'skin', cap_start=False)
    block(p, x, h-.13, z, .62, .26, .62, 'skin', ao=.05)
    block(p, x, .14, z, .60, .28, .60, 'secondary', cap_start=False)


def skull(p, x, y, z, s=1.0, face=-1):
    # A skull block with dark sockets on the side that faces `face` along Z.
    block(p, x, y+.09*s, z, .20*s, .18*s, .20*s, 'accent', taper=.82, cap_start=False)
    block(p, x, y+.11*s, z+face*.10*s, .13*s, .045*s, .012, 'secondary', ao=-.30, cap_start=False)


def bone_course(p, x0, x1, y, z, depth, face=-1):
    # Long bones stacked end-on: a pale course with a darker seam line.
    block(p, (x0+x1)/2, y+.13, z, x1-x0, .26, depth, 'accent', ao=.02)
    block(p, (x0+x1)/2, y+.13, z+face*depth/2, x1-x0-.06, .03, .012, 'primary', ao=-.10, cap_start=False)


def bay_walls(p, ports, h, face):
    for x in (-1.75, 1.75):
        for z in (-1.75, 1.75):
            plain_pier(p, x, z, h)
    for side in range(4):
        if side not in ports:
            with p.placed(turn(side)):
                face(p, h)


# ---- Ossuary corridors -------------------------------------------------------------------

def ossuary_face(p, h, skulls=(3, 3)):
    # A wall of bone niches. Two shelves hold courses of long bones topped by a row of skulls.
    block(p, 0, h/2, 1.85, 3.00, h, .30, 'secondary')
    block(p, 0, .14, 1.62, 3.00, .28, .16, 'skin', cap_start=False)
    block(p, 0, h-.12, 1.62, 3.00, .24, .16, 'skin', ao=.04)
    for y, count in zip((.52, 1.40), skulls):
        block(p, 0, y-.05, 1.59, 3.00, .10, .22, 'skin', ao=-.02)
        bone_course(p, -1.40, 1.40, y, 1.62, .16)
        for k in range(count):
            x = -1.0+2.0*k/(count-1) if count > 1 else .30
            skull(p, x+(.08 if k % 2 else -.06), y+.26, 1.62, 1.0)


def ossuary_bay(p, ports, skulls):
    bay_walls(p, ports, 2.40, lambda q, h: ossuary_face(q, h, skulls))


# ---- Tomb hall ---------------------------------------------------------------------------

def tomb_face(p, h):
    # A carved tomb wall: a stepped plinth, a knot panel between two pilasters, a burial niche
    # with a sealed slab and a frieze band below the cornice.
    block(p, 0, h/2, 1.85, 3.00, h, .30, 'secondary')
    block(p, 0, .20, 1.60, 3.00, .40, .22, 'skin', cap_start=False)
    block(p, 0, .48, 1.66, 3.00, .16, .14, 'skin', ao=.03, cap_start=False)
    for x in (-1.18, 1.18):
        block(p, x, 2.0, 1.64, .36, 3.0, .18, 'skin', taper=(.9, 1.0), cap_start=False)
    # The burial niche with a sealed slab and a small lamp.
    section(p, [(-.70, .56), (.70, .56), (.70, 1.70), (0, 2.08), (-.70, 1.70)], 1.66, 1.70, 'primary', -.20)
    block(p, 0, 1.12, 1.62, 1.10, .96, .08, 'skin', ao=-.04, cap_start=False)
    block(p, 0, 1.12, 1.575, .70, .10, .02, 'accent', cap_start=False)
    # A knot panel: a raised lozenge with a crossed band.
    block(p, 0, 2.86, 1.64, 1.60, .90, .16, 'skin', ao=.02, cap_start=False)
    block(p, 0, 2.86, 1.555, .52, .52, .03, 'accent', right=V(1, 1, 0).normalized(), up=V(-1, 1, 0).normalized())
    block(p, 0, 2.86, 1.54, .22, .22, .03, 'metal', right=V(1, 1, 0).normalized(), up=V(-1, 1, 0).normalized())
    block(p, 0, 3.52, 1.64, 3.00, .14, .18, 'metal', ao=.04, cap_start=False)
    block(p, 0, h-.16, 1.62, 3.00, .32, .22, 'skin', ao=.06)


def tomb_bay(p, ports):
    bay_walls(p, ports, 4.20, tomb_face)


def hall_pillar(p):
    # A chamfered pillar 4.20 m high: a stepped plinth, an octagonal shaft with carved bands and
    # four rune panels, and a stepped capital.
    block(p, 0, .16, 0, 1.00, .32, 1.00, 'secondary', corner=.08, cap_start=False)
    block(p, 0, .42, 0, .84, .20, .84, 'skin', corner=.08)
    p.lathe([(.33, .52), (.31, 1.20), (.30, 3.40), (.32, 3.62)], 8, 'skin', band_regions=['skin', 'skin', 'skin'],
            band_ao=[-.03, .0, .04], phase=math.pi/8)
    for y in (1.20, 3.40):
        p.lathe([(.30, y-.07), (.35, y-.03), (.35, y+.03), (.30, y+.07)], 8, 'metal', phase=math.pi/8)
    for side in range(4):
        with p.placed(turn(side)):
            block(p, 0, 2.30, .30, .26, .90, .04, 'primary', ao=-.06, cap_start=False)
            block(p, 0, 2.30, .325, .10, .50, .02, 'accent', cap_start=False)
    block(p, 0, 3.74, 0, .82, .24, .82, 'skin', corner=.08, cap_start=False)
    block(p, 0, 4.03, 0, 1.00, .34, 1.00, 'secondary', corner=.08)


def open_sarcophagus(p):
    # A sarcophagus with its lid slid aside. A skeleton lies inside with its skull at -Z.
    block(p, 0, .07, 0, 1.36, .14, 2.50, 'secondary', cap_start=False)
    block(p, 0, .56, 0, 1.12, .84, 2.24, 'skin', taper=(1.04, 1.02), cap_start=False)
    block(p, 0, .99, 0, 1.18, .06, 2.30, 'accent', cap_start=False)
    for s in (-1, 1):
        for z in (-.56, .56):
            block(p, s*.565, .56, z, .02, .40, .80, 'primary', ao=-.10, cap_start=False)
            block(p, s*.585, .56, z, .02, .14, .14, 'accent', cap_start=False)
    # The dark inside and the remains.
    block(p, 0, 1.005, .25, .90, .01, 1.70, 'secondary', ao=-.30, cap_start=False)
    skull(p, 0, 1.01, -.55, 1.0, -1)
    for k in range(4):
        strut(p, (-.20, 1.03, -.30+k*.12), (.20, 1.03, -.30+k*.12), .02, 'accent')
    strut(p, (0, 1.03, -.40), (0, 1.03, .30), .025, 'accent')
    for s in (-1, 1):
        strut(p, (s*.10, 1.03, .35), (s*.14, 1.03, .95), .03, 'accent')
    # The lid rests across one corner, half on the chest and half on the floor.
    with p.placed(Matrix.Translation(V(.70, .54, .30)) @ Matrix.Rotation(-.50, 4, 'Z') @ Matrix.Rotation(.18, 4, 'Y')):
        section(p, [(-.62, -.06), (.62, -.06), (.62, .02), (.28, .12), (-.28, .12), (-.62, .02)], -1.15, 1.15, 'skin')
        block(p, 0, .13, 0, .54, .03, 2.0, 'metal', cap_start=False)
    # Candles at the foot.
    for x, h in ((-.36, .22), (.32, .16)):
        drum(p, x, .14, 1.36, [(.05, 0), (.05, h)], 'accent', 5)
        p.tube([V(x, .14+h, 1.36), V(x, .19+h, 1.36)], [.035, .03], 4, 'eye', up=Z, tip_end=V(x, .27+h, 1.36))


def hanging_cage(p):
    # An iron gibbet cage on a chain. The chain top is 3.0 m above the cage floor, which is the
    # lowest point. Remains slump against the bars.
    for k in range(7):
        y = 2.30+k*.10
        if k % 2:
            block(p, 0, y, 0, .03, .12, .08, 'metal', cap_start=False)
        else:
            block(p, 0, y, 0, .08, .12, .03, 'metal', cap_start=False)
    block(p, 0, 3.0, 0, .30, .06, .30, 'metal')
    p.lathe([(.05, 2.04), (.42, 1.82), (.44, 1.76)], 8, 'metal', tip_start=V(0, 2.10, 0))
    p.lathe([(.44, 0), (.44, .08)], 8, 'metal', cap_start=True, cap_end=True)
    p.lathe([(.44, .96), (.44, 1.02)], 8, 'metal')
    for i in range(8):
        a = (i+.5)*math.tau/8
        x, z = math.cos(a)*.43, math.sin(a)*.43
        strut(p, (x, .06, z), (x, 1.78, z), .016, 'metal')
    skull(p, .12, .78, .14, .9, 1)
    strut(p, (.10, .08, .10), (.14, .78, .16), .03, 'accent')
    for k in range(3):
        strut(p, (-.05, .42+k*.10, .10), (.27, .42+k*.10, .12), .014, 'accent')
    strut(p, (-.20, .08, -.10), (.28, .10, -.25), .03, 'accent')
    strut(p, (.14, .62, .16), (.36, .30, .30), .022, 'accent')


def soul_brazier(p):
    # A stone brazier with a green soul fire: a stepped base, a fluted column and a wide bowl.
    block(p, 0, .12, 0, 1.10, .24, 1.10, 'secondary', corner=.10, cap_start=False)
    block(p, 0, .32, 0, .86, .16, .86, 'skin', corner=.08)
    p.lathe([(.22, .40), (.18, .70), (.18, 1.00), (.26, 1.10)], 8, 'skin', band_regions=['skin', 'primary', 'skin'])
    p.lathe([(.26, 1.10), (.58, 1.24), (.66, 1.40), (.60, 1.44)], 10, 'metal', band_regions=['metal', 'accent', 'metal'])
    p.lathe([(.56, 1.40), (.56, 1.42)], 10, 'secondary', cap_end=True)
    for k, (dx, dz, h, r) in enumerate(((0, 0, .95, .30), (.22, .10, .62, .20), (-.20, -.14, .70, .22),
                                        (.05, -.26, .52, .16))):
        p.lathe([(r, 1.40), (r*.7, 1.40+h*.45)], 6, 'eye', center=(dx, 0, dz), phase=k*.4,
                tip_end=V(dx+.04, 1.40+h, dz-.02))


def wall_torch(p):
    # An iron wall torch: a back plate, a bracket arm and a flaming head 1.9 m up. It faces +Z.
    block(p, 0, 1.70, .03, .22, .40, .06, 'metal', cap_start=False)
    strut(p, (0, 1.62, .05), (0, 1.86, .30), .025, 'metal')
    p.lathe([(.05, 1.80), (.09, 1.92), (.10, 1.96)], 6, 'primary', center=(0, 0, .30), cap_start=True)
    p.lathe([(.09, 1.96), (.05, 2.10)], 6, 'eye', center=(0, 0, .30), tip_end=V(.02, 2.24, .31))


# ---- Traps -------------------------------------------------------------------------------

def saw_wall(p):
    contract = make_contract(['frame', 'blade'], {'frame': None, 'blade': 'frame'},
                             {'frame': [0, 0, 0], 'blade': [0, 1.05, .05]})
    with p.skinned(pk.rigid(frame=1.0)):
        # A stone plate with a tall slot, iron guides and two warning skulls.
        block(p, 0, 1.0, .06, 1.90, 2.0, .12, 'skin', cap_start=False)
        block(p, 0, 1.05, .125, .10, 1.50, .02, 'secondary', ao=-.30, cap_start=False)
        for s in (-1, 1):
            block(p, s*.86, 1.0, .10, .18, 2.0, .08, 'metal', cap_start=False)
            block(p, s*.14, 1.05, .14, .06, 1.56, .04, 'metal', cap_start=False)
            skull(p, s*.55, 1.62, .14, .9, 1)
        block(p, 0, 1.94, .11, 1.90, .12, .10, 'metal', cap_start=False)
    with p.skinned(pk.rigid(blade=1.0)):
        # The blade stands across the passage and runs up and down the slot.
        teeth = 12
        rim = []
        for i in range(teeth*2):
            a = i*math.pi/teeth
            r = .52 if i % 2 == 0 else .42
            rim.append((1.05+math.sin(a)*r, .05+math.cos(a)*r))
        p.loft([[V(-.025, y, z) for y, z in rim], [V(.025, y, z) for y, z in rim]], 'metal', cap_start=True, cap_end=True)
        p.prism((-.05, 1.05, .05), (.05, 1.05, .05), .13, .13, 8, 'accent', up=Y)
    return contract


def _saw_clips(contract):
    return [sample_prop_clip(contract, 'Idle', 1.2, 24, lambda u, _t: {
        'blade': {'rot': (-u*math.tau*2, 0.0, 0.0), 'pos': (0.0, .30*math.sin(u*math.tau), 0.0)},
    })]


def dart_wall(p):
    # A carved mask panel with rows of dart holes. Spent darts stick out of the joints.
    block(p, 0, 1.10, .05, 2.20, 2.20, .10, 'skin', cap_start=False)
    block(p, 0, .10, .07, 2.30, .20, .14, 'secondary', cap_start=False)
    block(p, 0, 2.14, .07, 2.30, .16, .14, 'secondary')
    # The mask: brow, eye slits and a fanged mouth.
    block(p, 0, 1.70, .11, .90, .40, .04, 'primary', taper=(.8, 1.0), cap_start=False)
    for s in (-1, 1):
        block(p, s*.20, 1.72, .135, .20, .06, .01, 'secondary', ao=-.30, cap_start=False)
    block(p, 0, 1.42, .11, .50, .14, .04, 'primary', cap_start=False)
    for i in range(4):
        p.tube([V(-.18+i*.12, 1.36, .13), V(-.18+i*.12, 1.30, .13)], [.025, .02], 3, 'accent', up=Z,
               tip_end=V(-.18+i*.12, 1.24, .13))
    for row, y in enumerate((.60, .86, 1.12)):
        for col in range(5):
            x = -.80+col*.40+(.20 if row % 2 else 0)
            if abs(x) > .95:
                continue
            block(p, x, y, .105, .06, .06, .01, 'secondary', ao=-.30, cap_start=False)
    for x, y in ((-.62, .74), (.48, 1.00), (.10, .48)):
        strut(p, (x, y, .10), (x+.02, y+.01, .24), .01, 'metal')
        block(p, x+.02, y+.01, .25, .05, .02, .04, 'accent', cap_start=False)


def collapse_floor(p):
    # A floor that has fallen into a pit. Flags ring the hole at 1.16 m; the pit floor is at 0.
    rng = random.Random(1307)
    nodes = flag_nodes(1307, jitter=.22)
    n = len(FLAG_JOINTS)-1
    top = 1.16
    inner = [nodes[1][1], nodes[3][1], nodes[3][3], nodes[1][3]]
    outer = [(-2.01, -2.01), (2.01, -2.01), (2.01, 2.01), (-2.01, 2.01)]
    # The bed: four sides, a bottom, and a top ring round the hole.
    block(p, 0, .52, 0, 4.02, 1.04, 4.02, 'secondary', cap_end=False)
    ring_out = [p.vert(V(x, 1.04, z)) for x, z in outer]
    ring_in = [p.vert(V(x, 1.04, z)) for x, z in inner]
    for k in range(4):
        p.face((ring_out[k], ring_out[(k+1) % 4], ring_in[(k+1) % 4], ring_in[k]), 'secondary', toward=Y)
    for i in range(n):
        for j in range(n):
            if 0 < i < n-1 and 0 < j < n-1:
                continue
            outline = [nodes[i][j], nodes[i+1][j], nodes[i+1][j+1], nodes[i][j+1]]
            cx = sum(q[0] for q in outline)/4
            cz = sum(q[1] for q in outline)/4
            low = [V(cx+(x-cx)*.95, 1.04, cz+(z-cz)*.95) for x, z in outline]
            high = [V(cx+(x-cx)*.93, top-rng.uniform(0, .012), cz+(z-cz)*.93) for x, z in outline]
            p.loft([low, high], rng.choice(('skin', 'skin', 'primary')), cap_end=True, ao=rng.uniform(-.05, .03))
    # The hole: dark walls down to the pit floor.
    tops = [p.vert(V(x, 1.10, z)) for x, z in inner]
    lows = [p.vert(V(x*.94, .04, z*.94)) for x, z in inner]
    for k in range(4):
        (ax, az), (bx, bz) = inner[k], inner[(k+1) % 4]
        p.face((tops[k], tops[(k+1) % 4], lows[(k+1) % 4], lows[k]), 'secondary', ao=-.25,
               toward=V(-(ax+bx), 0, -(az+bz)))
    block(p, 0, .02, 0, 2.6, .04, 2.6, 'secondary', ao=-.30, cap_start=False)
    # Broken flags lean into the pit and rubble lies on its floor.
    for x, z, rx, rz, h in ((-.50, -.30, .50, .35, .55), (.55, .40, -.45, .30, .40), (.10, -.65, .20, -.60, .30)):
        with p.placed(Matrix.Translation(V(x, h, z)) @ Matrix.Rotation(rx, 4, 'Z') @ Matrix.Rotation(rz, 4, 'X')):
            block(p, 0, 0, 0, .80, .08, .70, 'skin', ao=-.06)
    for x, z, size, seed in ((-.70, .60, .26, 1311), (.70, -.50, .22, 1312), (.10, .20, .18, 1313)):
        rock(p, x, .04, z, size, size*.8, size*.8, seed, 'secondary', 5)
    for x, z in ((.35, -.15), (-.25, .45)):
        skull(p, x, .04, z, .9, 1)


# ---- Chasm rigs --------------------------------------------------------------------------

def chain_run(p, x0, x1, z, attach, sag, links=17):
    # Alternate link plates along a catenary between two eyes.
    span = x1-x0
    for k in range(links):
        t0, t1 = k/links, (k+1)/links

        def at(t):
            return V(x0+span*t, attach-sag*4*t*(1-t), z)
        a, b = at(t0), at(t1)
        mid = (a+b)/2
        axis = (b-a).normalized()
        side = Z if k % 2 else axis.cross(Z).normalized()
        block(p, mid.x, mid.y, mid.z, .20 if k % 2 else .08, (b-a).length+.10, .08 if k % 2 else .20, 'metal',
              right=side.cross(axis).normalized() if k % 2 else Z, up=axis, cap_start=False, cap_end=False)


def giant_chains(p):
    # Two great chains hang across a chasm from carved anchor stones.
    for s in (-1, 1):
        block(p, s*8.0, .55, 0, 1.30, 1.10, 2.60, 'skin', taper=(.85, .9), bevel=.06, cap_start=False)
        block(p, s*8.0, 1.22, 0, .90, .24, 2.20, 'secondary', cap_start=False)
        for z in (-.70, .70):
            p.tube([V(s*7.40, 1.20, z), V(s*7.20, 1.36, z), V(s*7.00, 1.20, z)], [.06, .06, .06], 4, 'metal', up=Z)
    chain_run(p, -7.10, 7.10, -.70, 1.20, 1.20, 21)
    chain_run(p, -7.10, 7.10, .70, 1.20, .85, 21)


def ore_crane(p):
    # A timber ore crane: a braced mast on a stone base, a jib with a sheave, a rope, and an iron
    # ore bucket full of glowing ore.
    block(p, 0, .30, 0, 3.0, .60, 3.0, 'skin', corner=.20, cap_start=False)
    block(p, 0, .66, 0, 2.2, .12, 2.2, 'primary', cap_start=False)
    for x, z in ((-.80, -.80), (.80, -.80), (-.80, .80), (.80, .80)):
        strut(p, (x, .70, z), (x*.30, 4.40, z*.30), .10, 'primary')
    for y in (1.80, 3.10):
        k = 1-(y-.70)/3.7*.70
        for a, b in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
            strut(p, (a[0]*.80*k, y, a[1]*.80*k), (b[0]*.80*k, y, b[1]*.80*k), .06, 'primary')
    block(p, 0, 4.50, 0, .70, .24, .70, 'metal', cap_start=False)
    strut(p, (-1.30, 4.80, 0), (4.60, 5.10, 0), .12, 'primary')
    strut(p, (0, 4.50, 0), (3.40, 5.02, 0), .07, 'primary')
    strut(p, (0, 6.10, 0), (4.40, 5.15, 0), .03, 'metal')
    strut(p, (0, 6.10, 0), (-1.20, 4.85, 0), .03, 'metal')
    strut(p, (0, 4.50, 0), (0, 6.15, 0), .09, 'primary')
    block(p, -1.20, 4.70, 0, .60, .50, .60, 'skin', cap_start=False)
    with p.placed(Matrix.Translation(V(4.50, 5.0, 0)) @ Matrix.Rotation(math.pi/2, 4, 'X')):
        drum(p, 0, -.10, 0, [(.24, 0), (.24, .20)], 'metal', 8)
    strut(p, (4.62, 4.90, 0), (4.62, 3.10, 0), .02, 'accent')
    # The bucket.
    p.lathe([(.36, 2.10), (.50, 2.70), (.52, 2.80)], 8, 'metal', cap_start=True, band_regions=['primary', 'metal'],
            center=(4.62, 0, 0))
    strut(p, (4.10, 2.80, 0), (4.62, 3.12, 0), .025, 'metal')
    strut(p, (5.14, 2.80, 0), (4.62, 3.12, 0), .025, 'metal')
    for dx, dz, size, seed in ((-.18, -.10, .20, 1401), (.14, .12, .22, 1402), (.08, -.18, .16, 1403)):
        rock(p, 4.62+dx, 2.62, dz, size, .26, size, seed, 'eye', 5)
    # A winch drum at the mast foot.
    with p.placed(Matrix.Translation(V(-.40, 1.10, -1.20)) @ Matrix.Rotation(math.pi/2, 4, 'X')):
        drum(p, 0, -.30, 0, [(.22, 0), (.22, .60)], 'primary', 8)
    strut(p, (-.40, 1.30, -1.20), (0, 4.50, 0), .02, 'accent')


# ---- Skull portal ------------------------------------------------------------------------

def skull_portal(p):
    depth = (-.80, .80)
    door, lintel = 1.20, 3.00
    # The cranium: a rounded crown above the jaw line.
    crown = [(-3.6, 3.60)]
    for i in range(1, 10):
        a = math.pi*(1-i/10)
        crown.append((math.cos(a)*3.8, 5.40+math.sin(a)*4.0))
    crown.append((3.6, 3.60))
    section(p, crown, *depth, 'skin')
    # The cheeks frame the mouth. The passage keeps 2.4 x 3.0 m clear.
    for s in (-1, 1):
        cheek = [(s*door, 0), (s*3.20, 0), (s*3.60, 1.80), (s*3.70, 3.70), (s*door, 3.70)]
        section(p, cheek[::s], *depth, 'skin')
    block(p, 0, 3.35, 0, 2*door+.02, .70, 1.60, 'skin', cap_start=True)
    # Brow ridge, eye sockets with ember eyes, and the nose.
    block(p, 0, 6.60, .90, 5.60, .60, .40, 'primary', taper=(.9, 1.0))
    for s in (-1, 1):
        section(p, [(s*.60, 5.10), (s*2.40, 5.10), (s*2.60, 6.10), (s*1.80, 6.40), (s*.70, 6.10)][::s],
                .80, .86, 'secondary', -.30)
        with p.placed(Matrix.Translation(V(s*1.55, 5.70, .86)) @ Matrix.Rotation(-math.pi/2, 4, 'X')):
            p.lathe([(.36, 0), (.22, .16)], 7, 'eye', cap_end=True)
    section(p, [(-.45, 4.10), (.45, 4.10), (0, 4.90)], .80, .86, 'secondary', -.30)
    # Upper teeth line the passage head. Their tips stay above 2.6 m.
    for i in range(6):
        x = -1.00+i*.40
        p.tube([V(x, 3.00, .70), V(x, 2.84, .72)], [.14, .10], 4, 'accent', up=Z, tip_end=V(x, 2.66, .74))
    # Fangs at the outer corners and a cracked plate across the crown.
    for s in (-1, 1):
        p.tube([V(s*2.10, 3.70, .82), V(s*2.15, 3.20, .86)], [.22, .14], 4, 'accent', up=Z, tip_end=V(s*2.20, 2.40, .90))
        p.tube([V(s*3.50, 6.20, 0), V(s*4.50, 7.40, .20), V(s*4.70, 8.90, .10), V(s*4.30, 9.60, -.10)],
               [.55, .42, .26, .12], 6, 'accent', up=Z, tip_end=V(s*3.90, 10.0, -.20),
               band_regions=['accent', 'primary', 'accent'])
    block(p, -.90, 8.30, .30, 2.20, .14, 1.20, 'secondary', ao=-.20, right=V(1, -.3, 0).normalized(), up=Z,
          cap_start=False)
    # Stepped threshold slabs in the mouth.
    block(p, 0, .08, 0, 2*door, .16, 1.62, 'secondary', cap_start=False)


# ---- Canyon threshold --------------------------------------------------------------------

def canyon_plateau(p):
    # A 4 x 4 m block of canyon rock. Its flags are at 2.40 m.
    rng = random.Random(1501)
    rings = []
    for y, wob in ((0, 0), (.80, .05), (1.60, .05), (2.29, 0)):
        rings.append([V(x+rng.uniform(-wob, wob)*(abs(x) == 2.01), y, z+rng.uniform(-wob, wob)*(abs(z) == 2.01))
                      for x, z in ((-2.01, -2.01), (2.01, -2.01), (2.01, 2.01), (-2.01, 2.01))])
    p.loft(rings, 'skin', band_regions=['primary', 'skin', 'skin'], band_ao=[-.08, -.02, .03], cap_end=True)
    nodes = flag_nodes(1503)
    n = len(FLAG_JOINTS)-1
    for i in range(n):
        for j in range(n):
            outline = [nodes[i][j], nodes[i+1][j], nodes[i+1][j+1], nodes[i][j+1]]
            cx = sum(q[0] for q in outline)/4
            cz = sum(q[1] for q in outline)/4
            low = [V(cx+(x-cx)*.96, 2.29, cz+(z-cz)*.96) for x, z in outline]
            high = [V(cx+(x-cx)*.93, 2.40-rng.uniform(0, .015), cz+(z-cz)*.93) for x, z in outline]
            p.loft([low, high], rng.choice(('skin', 'skin', 'skin', 'primary', 'hair')), cap_end=True, ao=rng.uniform(-.05, .04))


def canyon_flags(p):
    from props_environment_monsters_chambers import fractured_floor
    fractured_floor(p, 1511, regions=('skin', 'skin', 'skin', 'primary', 'hair'))


def canyon_stair(p):
    # Fourteen 0.16 m risers on 0.5 m treads between two landings, with carved cheek walls.
    block(p, 0, 1.20, 3.75, 4.0, 2.40, .50, 'skin', cap_start=False)
    for k in range(14):
        top = 2.40-.16*(k+1)
        z1 = 3.50-.50*k
        block(p, 0, top/2, z1-.25, 4.0, top, .50, 'skin' if k % 3 else 'accent', ao=-.02*(k % 2), cap_start=False)
    block(p, 0, .08, -3.75, 4.0, .16, .50, 'skin', cap_start=False)
    for s in (-1, 1):
        cheek = [(-4.0, 0), (4.0, 0), (4.0, 2.90), (3.40, 2.90), (-3.40, .66), (-4.0, .66)]
        with p.placed(Matrix.Rotation(-math.pi/2, 4, 'Y')):
            section(p, cheek, s*2.0-.20, s*2.0+.20, 'primary')
        for z, h in ((-3.70, .66), (3.70, 2.90)):
            block(p, s*2.0, h+.20, z, .52, .40, .52, 'secondary', corner=.06)
            p.prism((s*2.0, h+.40, z), (s*2.0, h+.95, z), .16, .08, 4, 'accent', up=Z, tip_end=V(s*2.0, h+1.10, z))


def canyon_cliff(p, seed):
    # Stacked columns of canyon rock with ledges, 8 m long and up to 12 m high. The front is at Z = 0.
    # Each column is an irregular six-sided prism with a sloped, broken top and a set-back upper drum.
    rng = random.Random(seed)
    x = -4.0
    while x < 3.6:
        w = min(rng.uniform(1.0, 1.7), 4.0-x)
        h = rng.uniform(6.5, 12.0)
        cx, cz = x+w/2, -rng.uniform(.7, 1.1)+rng.uniform(-.3, .3)
        radii = [rng.uniform(.80, 1.0) for _ in range(6)]
        phase = rng.uniform(0, math.pi/3)
        tilt = (rng.uniform(-.5, .5), rng.uniform(-.4, .4))

        def ring(y, scale, shift=0.0, slope=False):
            pts = []
            for i in range(6):
                a = phase+i*math.tau/6
                px, pz = math.cos(a)*w*.55*radii[i]*scale, math.sin(a)*1.05*radii[i]*scale
                py = y+(tilt[0]*px+tilt[1]*pz if slope else 0)
                pts.append(V(cx+px, py, cz+pz+shift))
            return pts
        split = h*rng.uniform(.45, .65)
        region = rng.choice(('skin', 'skin', 'primary'))
        p.loft([ring(0, 1.08), ring(split, 1.0), ring(split+.25, .90, -.10), ring(h, .78, -.15, True)], region,
               band_regions=[region, 'secondary', region], band_ao=[-.06, -.10, .03], cap_end=True)
        x += w*.86
    for k in range(3):
        y = rng.uniform(2.0, 7.0)
        x0 = rng.uniform(-3.4, 2.4)
        block(p, x0+.5, y, -.10, rng.uniform(1.2, 2.2), .45, 1.30, 'secondary', taper=(1.0, .7), ao=-.04)
    for k in range(3):
        rock(p, rng.uniform(-3.2, 3.2), 0, rng.uniform(.10, .40), rng.uniform(.40, .70), rng.uniform(.5, .9),
             rng.uniform(.35, .55), seed+k, 'primary', 6)


def obelisk(p):
    # A carved obelisk on a stepped base. Rune bands and a capped point.
    block(p, 0, .20, 0, 1.70, .40, 1.70, 'secondary', bevel=.04, cap_start=False)
    block(p, 0, .58, 0, 1.30, .36, 1.30, 'skin', bevel=.04)
    block(p, 0, 3.66, 0, .84, 5.80, .84, 'skin', taper=.62, cap_start=False, cap_end=False)
    p.prism((0, 6.56, 0), (0, 6.60, 0), .37, .37, 4, 'accent', up=Z, phase=math.pi/4, cap_start=False,
            tip_end=V(0, 7.30, 0))
    for y, w in ((1.50, .80), (4.40, .64)):
        block(p, 0, y, 0, w+.06, .14, w+.06, 'metal', cap_start=False)
    for side in range(4):
        with p.placed(turn(side)):
            for k, y in enumerate((2.10, 2.70, 3.30)):
                w = .26-.02*k
                block(p, 0, y, .37-.02*k, w, .40, .03, 'accent' if k != 1 else 'primary', cap_start=False)


def broken_column(p):
    # A fluted temple column snapped above the second drum, with its fallen drums.
    block(p, 0, .18, 0, 1.40, .36, 1.40, 'secondary', bevel=.04, cap_start=False)
    block(p, 0, .48, 0, 1.10, .24, 1.10, 'skin', corner=.12)
    p.lathe([(.46, .60), (.42, 1.70), (.41, 2.80)], 12, 'skin', band_regions=['skin', 'skin'], band_ao=[-.02, .02])
    p.lathe([(.44, 1.70), (.44, 1.76)], 12, 'accent')
    rng = random.Random(1601)
    break_ring = [V(math.cos(i*math.tau/12)*.41, 2.80+rng.uniform(-.25, .35), math.sin(i*math.tau/12)*.41)
                  for i in range(12)]
    low = [V(math.cos(i*math.tau/12)*.41, 2.80-.30, math.sin(i*math.tau/12)*.41) for i in range(12)]
    p.loft([low, break_ring], 'skin', tip_end=V(.10, 2.86, -.05))
    for x, z, a, length in ((1.30, .40, .30, .95), (2.30, -.30, -.50, .80)):
        with p.placed(Matrix.Translation(V(x, .41, z)) @ Matrix.Rotation(a, 4, 'Y') @ Matrix.Rotation(math.pi/2, 4, 'Z')):
            p.lathe([(.41, -length/2), (.41, length/2)], 10, 'skin', cap_start=True, cap_end=True)
    rock(p, -1.00, 0, .70, .30, .26, .26, 1602, 'secondary', 5)


def dead_tree(p):
    # A gnarled dead tree, 5 m high, with three crooked limbs and splayed roots.
    p.tube([V(0, 0, 0), V(.10, 1.20, .05), V(-.05, 2.40, .10), V(.20, 3.30, 0)], [.34, .24, .19, .13], 6,
           'primary', up=Z, cap_start=True, tip_end=V(.35, 3.80, -.05))
    for (x, y, z), (dx, dy, dz), r in (((.05, 2.0, .05), (1.40, 1.20, .40), .10), ((-.02, 2.6, .10), (-1.20, 1.50, -.30), .09),
                                       ((.15, 3.1, .02), (.40, 1.60, .90), .07), ((.0, 1.40, .0), (-.80, .70, .70), .08)):
        p.tube([V(x, y, z), V(x+dx*.55, y+dy*.50, z+dz*.55)], [r, r*.6], 4, 'primary', up=Z,
               tip_end=V(x+dx, y+dy, z+dz))
    for a in (.3, 2.3, 4.2):
        p.tube([V(0, .30, 0), V(math.cos(a)*.60, .10, math.sin(a)*.60)], [.16, .09], 4, 'primary', up=Y,
               tip_end=V(math.cos(a)*1.10, 0, math.sin(a)*1.10))


# ---- Registration ------------------------------------------------------------------------

ENVIRONMENT_PROPS = []
ANIMATED_PROPS = []


def register(name, label, build, *args):
    def builder(part):
        build(part, *args)
    builder.__name__ = 'prop_monsters_env_' + name
    ENVIRONMENT_PROPS.append((builder, label))


register('crypt_ossuary_straight', 'Ossuary Corridor Walls', ossuary_bay, (0, 2), (3, 3))
register('crypt_ossuary_elbow', 'Ossuary Corridor Turn', ossuary_bay, (0, 1), (3, 3))
register('crypt_ossuary_fork', 'Ossuary Corridor Junction', ossuary_bay, (0, 1, 3), (3, 3))
register('crypt_ossuary_apse', 'Ossuary Corridor End', ossuary_bay, (0,), (2, 1))
register('crypt_ossuary_cross', 'Ossuary Crossing Piers', ossuary_bay, (0, 1, 2, 3), (2, 2))
register('crypt_tomb_side', 'Tomb Hall Side Wall', tomb_bay, (0, 1, 3))
register('crypt_tomb_corner', 'Tomb Hall Corner Walls', tomb_bay, (0, 1))
register('crypt_tomb_end', 'Tomb Hall End Walls', tomb_bay, (0,))
register('crypt_tomb_passage', 'Tomb Hall Passage Walls', tomb_bay, (0, 2))
register('crypt_tomb_open', 'Tomb Hall Pier Set', tomb_bay, (0, 1, 2, 3))
register('crypt_hall_pillar', 'Carved Crypt Pillar', hall_pillar)
register('crypt_sarcophagus_open', 'Plundered Sarcophagus', open_sarcophagus)
register('crypt_hanging_cage', 'Hanging Gibbet Cage', hanging_cage)
register('crypt_soul_brazier', 'Soul Fire Brazier', soul_brazier)
register('crypt_wall_torch', 'Iron Wall Torch', wall_torch)
register('trap_dart_wall', 'Dart Mask Wall', dart_wall)
register('trap_collapse_floor', 'Collapsed Floor Pit', collapse_floor)
register('chasm_giant_chains', 'Giant Chasm Chains', giant_chains)
register('chasm_ore_crane', 'Ore Bucket Crane', ore_crane)
register('skull_portal', 'Colossal Skull Portal', skull_portal)
register('canyon_plateau', 'Canyon Plateau Block', canyon_plateau)
register('canyon_flags', 'Canyon Flagstones', canyon_flags)
register('canyon_stair', 'Canyon Descent Stair', canyon_stair)
register('canyon_cliff_a', 'Canyon Column Cliff', canyon_cliff, 1701)
register('canyon_cliff_b', 'Canyon Column Cliff Broken', canyon_cliff, 1709)
register('canyon_obelisk', 'Canyon Rune Obelisk', obelisk)
register('canyon_column_broken', 'Broken Temple Column', broken_column)
register('canyon_dead_tree', 'Canyon Dead Tree', dead_tree)


def prop_monsters_env_trap_saw_wall(part):
    return saw_wall(part)


ANIMATED_PROPS.append((prop_monsters_env_trap_saw_wall, _saw_clips, 'Saw Blade Wall Trap'))
