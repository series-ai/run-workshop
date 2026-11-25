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
from props_environment_monsters_statuary import chain, long_bone, rib_hoops
from props_environment_monsters_statuary import skull as statuary_skull
from props_environment_monsters_statuary import skull_relief, tomb_face


# ---- Shared parts ------------------------------------------------------------------------

def plain_pier(p, x, z, h):
    # A chamfered square pier with stepped plinth and molded capital.
    block(p, x, (h-.28)/2, z, .50, h-.28, .50, 'skin', corner=.04, cap_start=False)
    block(p, x, h-.14, z, .64, .28, .64, 'skin', ao=.05)
    block(p, x, .15, z, .62, .30, .62, 'secondary', cap_start=False)


def skull(p, x, y, z, s=1.0, face=-1):
    # A faceted shelf skull with eye and nose cavities on the side that faces `face` along Z.
    statuary_skull(p, x, y, z, s, face, detail=0)


def bone_course(p, x0, x1, y, z, depth, face=-1):
    # Stacked individual long-bone ends + dark shadow backing inside an ossuary alcove.
    block(p, (x0+x1)/2, y+.13, z-face*.04, x1-x0, .24, depth*.70, 'secondary', ao=-.22, cap_start=False)
    n = max(3, int(round((x1-x0)/.34)))
    step = (x1-x0)/n
    for i in range(n):
        cx = x0+(i+.5)*step
        for dy in (.06, .18):
            p.prism((cx-step*.42, y+dy, z+face*.02), (cx+step*.42, y+dy, z+face*.02), .042, .042, 4, 'accent', up=Z,
                    ao=.04 if dy > .1 else -.04)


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
    # Deeply recessed Gothic ossuary alcoves (~580 tris/face -> 3-face apse ~1,980 tris <= 2,500):
    # molded plinth, 3 arched bone-alcove bays with chamfered mullions, stacked 3D bone courses,
    # faceted skulls, corbelled shelves, and a 3D dentil cornice.
    block(p, 0, h/2, 1.88, 3.00, h, .24, 'secondary', ao=-.18, cap_start=False)
    block(p, 0, .14, 1.60, 3.00, .28, .24, 'skin', cap_start=False)
    block(p, 0, .32, 1.63, 3.00, .09, .18, 'secondary', cap_start=False)
    # Vertical chamfered stone mullions divide the wall into two wide arched ossuary alcoves.
    for x in (-1.38, 0.0, 1.38):
        block(p, x, h*.50, 1.62, .22, h-.48, .26, 'skin', cap_start=False)
        block(p, x, h-.32, 1.59, .28, .12, .30, 'secondary', cap_start=False)
    # Pointed Gothic arch lintels over each alcove.
    for cx in (-.69, .69):
        for s in (-1, 1):
            strut(p, (cx+s*.58, h-.68, 1.57), (cx, h-.36, 1.57), .08, 'skin')
        block(p, cx, h-.38, 1.55, .16, .16, .12, 'accent', cap_start=False)
    # Two tiered bone & skull shelves inside the recessed alcoves.
    for row, (y, count) in enumerate(zip((.50, 1.34), skulls)):
        block(p, 0, y-.05, 1.59, 2.94, .10, .28, 'skin', ao=-.02)
        for cx in (-.69, .69):
            bone_course(p, cx-.56, cx+.56, y, 1.64, .18)
        for k in range(count):
            x = -1.04+2.08*k/(count-1) if count > 1 else .34
            if abs(x) < .18:
                x = .48 if row % 2 else -.48
            yaw = math.pi+(.24 if k % 2 else -.20)
            statuary_skull(p, x, y+.24, 1.61, 1.0, yaw=yaw, detail=0)
    # 3D dentil cornice along the wall head.
    for k in range(6):
        block(p, -1.10+k*.44, h-.22, 1.53, .16, .09, .10, 'accent', cap_start=False)
    block(p, 0, h-.10, 1.58, 3.00, .20, .30, 'skin', ao=.05)


def ossuary_bay(p, ports, skulls):
    bay_walls(p, ports, 2.40, lambda q, h: ossuary_face(q, h, skulls))


# ---- Tomb hall ---------------------------------------------------------------------------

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
    # Plundered Gothic sarcophagus (~1,150 tris): molded feet, recessed pointed side arcades,
    # iron ring handles, detailed skeleton inside, carved sword lid slid aside, and candle cluster.
    block(p, 0, .07, 0, 1.40, .14, 2.54, 'secondary', bevel=.02, cap_start=False)
    for x in (-.54, .54):
        for z in (-1.06, 1.06):
            block(p, x, .18, z, .24, .10, .24, 'secondary', taper=.82, cap_start=False)
    block(p, 0, .58, 0, 1.14, .82, 2.26, 'skin', taper=(1.04, 1.02), cap_start=False)
    block(p, 0, 1.00, 0, 1.22, .08, 2.34, 'accent', bevel=.015, cap_start=False)
    for s in (-1, 1):
        for z in (-.68, 0.0, .68):
            p.plate(V(s*.572, .58, z), V(s, 0, 0), Y, .52, .44, .025, 'primary', shrink=.82)
            p.plate(V(s*.596, .58, z), V(s, 0, 0), Y, .18, .20, .022, 'accent', shrink=.68)
        block(p, s*.59, .58, -.34, .06, .66, .08, 'secondary', cap_start=False)
        block(p, s*.59, .58, .34, .06, .66, .08, 'secondary', cap_start=False)
        p.tube([V(s*.62, .76, -.09), V(s*.65, .64, -.06), V(s*.65, .64, .06), V(s*.62, .76, .09)],
               [.02, .02, .02, .02], 4, 'metal', up=X, cap_start=True, cap_end=True)
    # Dark interior & detailed skeletal remains.
    block(p, 0, 1.015, .20, .92, .02, 1.80, 'secondary', ao=-.32, cap_start=False)
    statuary_skull(p, 0, 1.02, -.56, 1.05, yaw=math.pi+.18, detail=1)
    strut(p, (0, 1.04, -.42), (0, 1.04, .32), .024, 'accent')
    for k in range(5):
        z = -.34+k*.11
        long_bone(p, (-.22, 1.05, z), (.22, 1.05, z), .016, knobs=False)
    block(p, 0, 1.05, .34, .28, .08, .16, 'accent', taper=.85, cap_start=False)
    for s in (-1, 1):
        long_bone(p, (s*.12, 1.05, .38), (s*.16, 1.05, .98), .026)
        long_bone(p, (s*.22, 1.05, -.36), (s*.30, 1.05, .18), .020)
    # Slid-aside gabled lid with carved relief sword.
    with p.placed(Matrix.Translation(V(.70, .54, .30)) @ Matrix.Rotation(-.50, 4, 'Z') @ Matrix.Rotation(.18, 4, 'Y')):
        section(p, [(-.64, -.06), (.64, -.06), (.64, .03), (.30, .14), (-.30, .14), (-.64, .03)], -1.16, 1.16, 'skin')
        block(p, 0, .15, .12, .12, .04, 1.60, 'metal', taper=(.5, 1.0), cap_start=False)
        block(p, 0, .16, -.54, .54, .05, .08, 'metal', cap_start=False)
        block(p, 0, .16, -.74, .08, .04, .32, 'accent', cap_start=False)
    # Clustered dripped candles at the foot.
    for x, z, h in ((-.42, 1.38, .26), (-.30, 1.44, .18), (.28, 1.38, .22), (.40, 1.34, .14)):
        drum(p, x, .14, z, [(.045, 0), (.042, h)], 'accent', 6)
        p.tube([V(x, .14+h, z), V(x, .19+h, z)], [.03, .022], 4, 'eye', up=Z, tip_end=V(x, .27+h, z))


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
    # Hero stone-and-iron soul brazier (~1,350 tris, 2.40 m module): stepped octagonal plinth with
    # relief plaques & dripped candle clusters, fluted pedestal, 4 curved iron scroll brackets,
    # chained riveted cauldron with corner skull bosses, and spiraling emerald soul-flame tongues.
    block(p, 0, .10, 0, 1.18, .20, 1.18, 'secondary', corner=.16, cap_start=False)
    block(p, 0, .28, 0, .94, .18, .94, 'skin', corner=.12, cap_start=False)
    block(p, 0, .42, 0, .78, .10, .78, 'secondary', corner=.10, cap_start=False)
    for side in range(4):
        with p.placed(turn(side)):
            p.plate(V(0, .28, .472), Z, Y, .44, .12, .025, 'primary', shrink=.82)
            # Corner dripped candles on the stepped plinth.
            for dx, h in ((.36, .16), (.43, .10)):
                drum(p, dx, .20, .42, [(.032, 0), (.028, h)], 'accent', 5)
                p.prism((dx, .20+h, .42), (dx, .20+h+.05, .42), .018, .008, 4, 'eye', up=Z,
                        tip_end=V(dx, .20+h+.09, .42))
    # Fluted column pedestal with iron collar rings.
    p.lathe([(.26, .46), (.20, .64), (.19, .98), (.29, 1.10)], 10, 'skin',
            band_regions=['secondary', 'skin', 'primary'])
    for y, r in ((.62, .22), (.98, .22)):
        p.lathe([(r, y), (r, y+.06)], 10, 'metal')
    # Four ornate S-curve wrought-iron scroll brackets cradling the fire bowl + hanging chains.
    for i in range(4):
        a = i*math.tau/4+math.pi/4
        c, s = math.cos(a), math.sin(a)
        p.tube([V(c*.22, .56, s*.22), V(c*.44, .76, s*.44), V(c*.38, 1.02, s*.38), V(c*.62, 1.24, s*.62)],
               [.034, .030, .028, .032], 5, 'metal', up=Z, cap_start=True, cap_end=True)
        # Outward-facing iron skull boss on the rim.
        statuary_skull(p, c*.64, 1.26, s*.64, .65, yaw=math.atan2(c, s), detail=0)
        # Hanging chain swag looping from this corner to the next corner around the cauldron belly.
        a2 = (i+1)*math.tau/4+math.pi/4
        c2, s2 = math.cos(a2), math.sin(a2)
        mid_a = a+math.pi/4
        p1 = V(c*.62, 1.32, s*.62)
        pm = V(math.cos(mid_a)*.56, 1.06, math.sin(mid_a)*.56)
        p2 = V(c2*.62, 1.32, s2*.62)
        chain(p, p1, pm, 4, .036, 'metal')
        chain(p, pm, p2, 4, .036, 'metal')
    # Wide riveted iron fire cauldron with closed rim & glowing coal bed.
    p.lathe([(.26, 1.10), (.58, 1.22), (.72, 1.36), (.70, 1.46), (.58, 1.48)], 8, 'metal',
            cap_end=True, band_regions=['metal', 'primary', 'accent', 'metal'])
    p.lathe([(.56, 1.46), (.50, 1.50)], 8, 'eye', cap_end=True)
    # Multi-tier jagged spiraling faceted emerald soul-flame spire (crisp angular low-poly tongues!).
    flame_blades = (
        (0.0, 0.0, 1.85, .36, .06, .04),
        (.22, .14, 1.42, .24, .14, -.06),
        (-.24, -.12, 1.48, .25, -.14, .08),
        (.10, -.26, 1.24, .21, -.06, -.12),
        (-.18, .22, 1.18, .20, .08, .12),
        (.32, -.12, .96, .17, .16, -.08),
        (-.30, .14, .92, .16, -.16, .10),
        (.04, .30, .86, .16, .04, .16),
        (-.08, -.32, .82, .15, -.08, -.14),
        (.24, .26, .72, .13, .14, .12),
        (-.26, -.24, .70, .13, -.14, -.12),
    )
    for k, (dx, dz, h, r, lx, lz) in enumerate(flame_blades):
        p.tube(
            [
                V(dx, 1.46, dz),
                V(dx + lx * .35, 1.46 + h * .34, dz + lz * .35),
                V(dx + lx * .80, 1.46 + h * .70, dz + lz * .80),
            ],
            [r, r * .76, r * .34],
            4,
            'eye',
            up=Z,
            phase=k * .55,
            tip_end=V(dx + lx * 1.15, 1.46 + h, dz + lz * 1.15),
        )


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
    # Colossal carved skull portal (~2,600 tris, 10.0 m hero): faceted sculpted cranium with
    # parietal crest & temporal hollows, deeply sunken eye sockets with ember-eye cores,
    # bifurcated nasal cavity, carved jawbone/teeth/fangs, cracked stonework, and ribbed horns
    # with iron binding collars. Keeps exact 2.40 x 3.00 m clear mouth passage (Z -0.80..0.80).
    depth = (-.80, .80)
    door = 1.20
    # Sculpted multi-ring cranium dome: projects forward in stepped organic brow/forehead facets.
    crown_base = [(-3.65, 3.60)]
    for i in range(1, 12):
        a = math.pi*(1-i/12)
        r_x = 3.85+(0.16 if i in (3, 9) else (-0.12 if i in (2, 10) else 0.0))
        r_y = 4.05+(0.18 if i == 6 else 0.0)
        crown_base.append((math.cos(a)*r_x, 5.42+math.sin(a)*r_y))
    crown_base.append((3.65, 3.60))
    section(p, crown_base, *depth, 'skin')
    # Layered stepped forehead & parietal dome plates breaking up the flat front slab.
    forehead = [(-3.10, 5.95)]
    for i in range(1, 10):
        a = math.pi*(1-i/10)
        forehead.append((math.cos(a)*3.18, 6.20+math.sin(a)*2.85))
    forehead.append((3.10, 5.95))
    section(p, forehead, .80, 1.02, 'skin', .04)
    # Sculpted parietal sagittal ridge & lateral brow-plate courses.
    section(p, [(-.52, 6.90), (.52, 6.90), (.36, 9.30), (0, 9.52), (-.36, 9.30)], .80, 1.18, 'primary', .08)
    for s in (-1, 1):
        # Temporal hollows inset on each side of the cranium.
        section(p, [(s*2.65, 5.40), (s*3.58, 5.60), (s*3.45, 7.20), (s*2.45, 7.00)][::s],
                .72, .86, 'secondary', -.22)
        # Cheeks framing the 2.4 x 3.0 m clear mouth passage.
        cheek = [(s*door, 0), (s*3.30, 0), (s*3.72, 1.85), (s*3.78, 3.72), (s*door, 3.72)]
        section(p, cheek[::s], *depth, 'skin')
        # Stepped ashlar stonework courses along outer temple-wall flanks.
        for y in (.35, 1.15, 2.05, 2.95, 3.85):
            block(p, s*3.48, y, .0, .56, .66, 1.72, 'primary' if int(y) % 2 else 'secondary',
                  bevel=.025, cap_start=False)
    block(p, 0, 3.36, 0, 2*door+.04, .72, 1.62, 'skin', cap_start=True)

    # Deeply sunken multi-stepped eye sockets with dark orbit rings & faceted glowing ember cores.
    for s in (-1, 1):
        section(p, [(s*.52, 4.96), (s*2.52, 4.96), (s*2.72, 6.18), (s*1.82, 6.52), (s*.64, 6.18)][::s],
                .80, .98, 'primary', -.14)
        section(p, [(s*.66, 5.10), (s*2.38, 5.10), (s*2.54, 6.06), (s*1.80, 6.34), (s*.74, 6.06)][::s],
                .80, .90, 'secondary', -.38)
        with p.placed(Matrix.Translation(V(s*1.55, 5.68, .90)) @ Matrix.Rotation(-math.pi/2, 4, 'X')):
            p.lathe([(.44, 0), (.36, .10), (.22, .24)], 8, 'eye', cap_end=True,
                    band_regions=['eye', 'eye'], band_ao=[.05, .18])
        # Sculpted orbital brow-spurs framing the eyes.
        block(p, s*2.55, 5.62, 1.00, .28, .92, .22, 'skin', cap_start=False)
        block(p, s*.58, 5.62, .98, .22, .86, .20, 'skin', cap_start=False)

    # Recessed nasal cavity (dark interior behind the sculpted nasal bridge from skull_relief).
    section(p, [(-.52, 4.02), (.52, 4.02), (.26, 4.66), (0, 4.98), (-.26, 4.66)], .80, .90, 'secondary', -.42)
    skull_relief(p)

    # Sculpted faceted upper jaw teeth lining the passage lintel (tips safely >= 2.66 m!).
    for i in range(6):
        x = -1.00+i*.40
        h_tip = 2.66 if i in (0, 5) else (2.72 if i in (1, 4) else 2.70)
        block(p, x, 3.06, .74, .28, .16, .22, 'skin', cap_start=False)
        p.tube([V(x, 3.00, .72), V(x, 2.86, .74)], [.15, .11], 5, 'accent', up=Z, tip_end=V(x, h_tip, .77))

    # Massive curved outer fangs with beveled root sockets + iron-collared ribbed giant horns.
    for s in (-1, 1):
        block(p, s*2.08, 3.74, .88, .54, .34, .32, 'primary', corner=.05, cap_start=False)
        p.tube([V(s*2.08, 3.68, .86), V(s*2.14, 3.16, .92), V(s*2.18, 2.68, .96)],
               [.24, .18, .11], 6, 'accent', up=Z, tip_end=V(s*2.10, 2.26, .94))
        # Ribbed 8-station curved giant horns with iron binding bands.
        horn_path = [
            V(s*3.45, 6.18, 0.0), V(s*4.18, 6.72, .16), V(s*4.68, 7.56, .22),
            V(s*4.82, 8.48, .16), V(s*4.62, 9.26, .02), V(s*4.24, 9.74, -.12),
        ]
        p.tube(horn_path, [.62, .52, .42, .30, .19, .10], 8, 'accent', up=Z,
               tip_end=V(s*3.84, 10.02, -.24),
               band_regions=['metal', 'accent', 'primary', 'accent', 'primary'])
        # Iron collar rings at the horn root and mid-span.
        for pt, r_ring in ((horn_path[1], .56), (horn_path[2], .46)):
            p.lathe([(r_ring, -.09), (r_ring+.04, 0), (r_ring, .09)], 8, 'metal', center=tuple(pt))

    # Deep weathered fissure cracks & sculpted cranium suture reliefs across the forehead & crown.
    for cx, cy, w_cr, rot in ((-.82, 8.05, 1.85, -.34), (1.18, 7.45, 1.35, .42), (-.22, 6.55, .95, .18)):
        block(p, cx, cy, 1.03, w_cr, .12, .12, 'secondary', ao=-.32,
              right=V(math.cos(rot), math.sin(rot), 0), up=V(-math.sin(rot), math.cos(rot), 0), cap_start=False)
    for s in (-1, 1):
        # Stepped brow-boss studs & flanking carved temple corner buttresses at the cranium shoulders.
        for bx, by in ((s*1.05, 7.12), (s*1.95, 7.22), (s*2.65, 6.96)):
            p.plate(V(bx, by, 1.24), Z, Y, .28, .22, .055, 'accent', shrink=.68)
        block(p, s*3.12, 7.62, .72, .56, 1.12, .62, 'primary', bevel=.04, cap_start=False)
        block(p, s*2.42, 8.64, .78, .68, .44, .52, 'secondary', bevel=.03, cap_start=False)
    # Central crown keystone boss crowning the parietal crest.
    p.plate(V(0, 8.42, 1.18), Z, Y, .52, .64, .08, 'accent', shrink=.72)

    # Stepped carved threshold sill + flanking rubble/skull cairns outside the passage.
    block(p, 0, .08, 0, 2*door+.10, .16, 1.66, 'secondary', cap_start=False)
    for x in (-.82, 0, .82):
        block(p, x, .155, .74, .62, .02, .18, 'accent', cap_start=False)
    for s, seed in ((-1, 1481), (1, 1482)):
        rock(p, s*3.40, 0, .96, .52, .44, .46, seed, 'secondary', 6)
        statuary_skull(p, s*3.20, .38, 1.04, 1.15, yaw=-s*.35, detail=0)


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
    # Stepped faceted canyon mesas (~1,650 tris, 8 m wide, up to 12.6 m high, front near Z = 0):
    # staggered sedimentary sandstone buttes, overhanging caprock strata shelves, eroded spires,
    # terraced cliffside ledges/walkways, and talus scree boulders.
    rng = random.Random(seed)
    x = -4.0
    col_idx = 0
    while x < 3.6:
        w = min(rng.uniform(1.1, 1.85), 4.0-x)
        # Dramatic stepped mesa silhouette: alternate towering buttes, mid terraces, and eroded spires.
        tier = (col_idx + seed) % 3
        h = rng.uniform(9.8, 12.6) if tier == 0 else (rng.uniform(6.8, 9.4) if tier == 1 else rng.uniform(8.2, 11.4))
        cx, cz = x+w/2, -rng.uniform(.75, 1.18)+rng.uniform(-.25, .25)
        sides = 7
        radii = [rng.uniform(.78, 1.05) for _ in range(sides)]
        phase = rng.uniform(0, math.pi/3)
        tilt = (rng.uniform(-.45, .45), rng.uniform(-.35, .35))

        def ring(y, scale, shift=0.0, slope=False):
            pts = []
            for i in range(sides):
                a = phase+i*math.tau/sides
                px, pz = math.cos(a)*w*.58*radii[i]*scale, math.sin(a)*1.08*radii[i]*scale
                py = y+(tilt[0]*px+tilt[1]*pz if slope else 0)
                pts.append(V(cx+px, py, cz+pz+shift))
            return pts
        s1 = h*rng.uniform(.28, .38)
        s2 = h*rng.uniform(.58, .72)
        region = rng.choice(('skin', 'skin', 'primary'))
        # 6-ring stepped sedimentary stratification with undercut shelves and overhanging caprock.
        p.loft([
            ring(0, 1.12),
            ring(s1, 1.02, -.04),
            ring(s1+.26, .92, -.12),
            ring(s2, .96, -.08),
            ring(s2+.24, .82, -.18),
            ring(h-.55, .86, -.12),
            ring(h, .76, -.16, True),
        ], region, band_regions=[region, 'secondary', 'primary', 'secondary', region, 'accent'],
               band_ao=[-.08, -.14, -.02, -.14, .02, .08], cap_end=True)
        # Eroded spire pinnacle on select tall columns.
        if tier == 2:
            p.tube([V(cx, h-.3, cz-.15), V(cx+rng.uniform(-.15, .15), h+1.1, cz-.12)],
                   [.38, .22], 5, 'skin', up=Z, tip_end=V(cx+rng.uniform(-.2, .2), h+2.1, cz-.10))
        x += w*.84
        col_idx += 1

    # Stepped horizontal caprock ledges deeply rooted into the cliff columns with corbelled undersides.
    for k, (lx, ly, lw, ld) in enumerate((
        (-2.2+rng.uniform(-.25, .25), rng.uniform(2.6, 4.0), rng.uniform(1.6, 2.3), 1.40),
        (.2+rng.uniform(-.3, .3), rng.uniform(4.8, 6.4), rng.uniform(1.8, 2.5), 1.35),
        (2.1+rng.uniform(-.25, .25), rng.uniform(3.2, 4.8), rng.uniform(1.5, 2.1), 1.30),
        (-1.0+rng.uniform(-.25, .25), rng.uniform(7.2, 8.6), rng.uniform(1.6, 2.2), 1.25),
    )):
        # Grounded corbel rock base welding the shelf into the main mesa mass.
        block(p, lx, ly-.34, -.64, lw*.86, .42, ld*.92, 'primary', taper=(.72, .68), ao=-.12, cap_start=False)
        block(p, lx, ly, -.54, lw, .44, ld, 'secondary' if k % 2 else 'primary',
              taper=(1.0, .78), bevel=.05, ao=-.06)
        block(p, lx+rng.uniform(-.15, .15), ly+.34, -.62, lw*.82, .28, ld*.78, 'skin',
              bevel=.04, ao=.04, cap_start=False)

    # Terraced cliffside timber-and-stone walkway / lookout ledge on cliff_b (breaks boxy rock walls!).
    if seed % 2 == 1:
        wy = 4.60 if seed == 1709 else 5.20
        for px in (-1.65, -.55, .55, 1.65):
            strut(p, (px, wy-1.35, -.35), (px, wy-.08, .32), .075, 'primary')
        for k in range(8):
            block(p, -1.75+k*.50, wy, .08, .46, .12, .92, 'primary' if k % 2 else 'secondary',
                  ao=-.03*(k % 2), cap_start=False)
        for px in (-1.80, 0.0, 1.80):
            block(p, px, wy+.48, .48, .12, .86, .12, 'primary', cap_start=False)
        strut(p, (-1.80, wy+.82, .48), (1.80, wy+.82, .48), .045, 'primary')
        strut(p, (-1.80, wy+.44, .48), (1.80, wy+.44, .48), .032, 'primary')
        block(p, -.95, wy+.28, .02, .46, .44, .44, 'secondary', corner=.03, cap_start=False)

    # Angular talus scree boulders & eroded foot ribs (kept compact Z <= +0.52 so routes stay clear).
    for k in range(5):
        bx = -3.2+k*1.6+rng.uniform(-.25, .25)
        rock(p, bx, 0, rng.uniform(.06, .34), rng.uniform(.42, .74), rng.uniform(.55, 1.15),
             rng.uniform(.32, .52), seed+20+k, ('primary', 'skin', 'secondary')[k % 3], 6)


def obelisk(p):
    # A carved sandstone obelisk on a stepped bevelled plinth (~750 tris): corner bronze clamps,
    # recessed rune glyph panels, skull relief medallion, and a metal-banded pyramidion point.
    block(p, 0, .20, 0, 1.76, .40, 1.76, 'secondary', bevel=.05, cap_start=False)
    block(p, 0, .58, 0, 1.36, .36, 1.36, 'skin', bevel=.04)
    block(p, 0, .84, 0, 1.12, .16, 1.12, 'secondary', bevel=.03, cap_start=False)
    block(p, 0, 3.74, 0, .86, 5.66, .86, 'skin', taper=.62, cap_start=False, cap_end=False)
    p.prism((0, 6.56, 0), (0, 6.62, 0), .38, .38, 4, 'accent', up=Z, phase=math.pi/4, cap_start=False,
            tip_end=V(0, 7.36, 0))
    for y, w in ((1.48, .82), (3.10, .72), (4.72, .62), (6.48, .54)):
        block(p, 0, y, 0, w+.08, .14, w+.08, 'metal', cap_start=False)
    for side in range(4):
        with p.placed(turn(side)):
            p.plate(V(0, .58, .682), Z, Y, .80, .22, .025, 'primary', shrink=.82)
            for k, y in enumerate((2.05, 2.55, 3.65, 4.15, 5.25, 5.75)):
                z_face = .39-.024*k
                w = .28-.018*k
                block(p, 0, y, z_face, w, .36, .035, 'accent' if k % 2 == 0 else 'primary', cap_start=False)
            statuary_skull(p, 0, 1.05, .46, .9, yaw=0.0, detail=0)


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
