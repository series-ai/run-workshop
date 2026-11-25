"""Chamber bays use a 4 m grid. Floors meet at 0.16 m. Roofs sit at 2.4 m."""

import math
import random

from polykit import V, Z
from props_environment_monsters import drum, section, turn
from props_monsters_quarry import block, lamp, portal, rock, spike, strut
from props_environment_monsters_statuary import forge_wall


def slab(p, outline, bottom, top, region):
    rings = [[V(x, y, z) for x, z in outline] for y in (bottom, top)]
    p.loft(rings, region, cap_start=True, cap_end=True)


def forge_floor(p):
    block(p, 0, .05, 0, 4, .1, 4, 'secondary')
    for side in (-1, 1):
        for z in (-1.5, -.5, .5, 1.5):
            block(p, side*1.22, .13, z, 1.56, .06, .985, 'skin', corner=.04)
    block(p, 0, .105, 0, .88, .01, 4, 'accent')
    for n in range(14):
        block(p, 0, .145, (n+.5)*4/14-2, .9, .03, .19, 'metal')


def forge_bent(p):
    for x in (-1.82,1.82):
        block(p,x,.18,0,.36,.36,.45,'primary',corner=.06)
        block(p,x,1.29,0,.18,1.86,.23,'metal')
        strut(p,(x,1.67,0),(x*.65,2.29,0),.09,'metal')
    block(p,0,2.31,0,4,.18,.27,'metal')
    lamp(p,-1.82,.36,.16)


def forge_roof(p):
    # The raised smoke hood covers the open slot between the two slopes.
    for s in (-1, 1):
        section(p, [(2*s,0),(2*s,.26),(.49*s,1.14),(.49*s,.89)], -2, 2, 'metal')
        for z in (-1.79, 0, 1.79):
            strut(p,(s*1.92,.10,z),(s*.44,1.03,z),.095,'primary')
            block(p,s*.47,1.27,z,.10,.56,.12,'metal')
    section(p,[(-.79,1.38),(0,1.72),(.79,1.38),(.79,1.54),(0,1.89),(-.79,1.54)],
            -2,2,'skin')
    # Louvred cheeks and gable end plates close the hood so no sky slit shows from any angle.
    for s in (-1, 1):
        section(p,[(s*.44,.86),(s*.56,.86),(s*.56,1.46),(s*.44,1.46)][::s],-2,2,'metal',-.10)
    for z in (-1.97, 1.97):
        section(p,[(-.54,.84),(.54,.84),(.54,1.46),(0,1.72),(-.54,1.46)],z-.03,z+.03,'secondary',-.08)


def crypt_floor(p):
    block(p,0,.055,0,4,.11,4,'secondary')
    for x in (-1,1):
        for z in (-1,1):
            slab(p, [(x-.88,z-.68),(x-.59,z-.96),(x+.55,z-.96),(x+.88,z-.67),
                     (x+.88,z+.68),(x+.55,z+.96),(x-.58,z+.96),(x-.88,z+.66)],
                 .11,.16,'skin')
            block(p,x,.165,z,.12,.01,1.35,'metal')
            block(p,x,.165,z-.27,.76,.01,.10,'metal')


def crypt_wall(p):
    # Deeply recessed Gothic votive bay (~1,480 tris, 4 m module): solid carved stone backing with
    # coursed ashlar string-courses, 3 molded pointed-arch alcoves with colonnettes & keystones,
    # 3D dentil cornice, ornate funerary amphorae/canopic jar, and flickering votive candle clusters.
    block(p, 0, 1.2, 1.92, 4, 2.4, .16, 'primary', ao=-.04)
    block(p, 0, .14, 1.72, 4, .28, .44, 'secondary', cap_start=False)
    for y in (.92, 1.48):
        block(p, 0, y, 1.84, 4, .09, .10, 'skin', ao=-.02, cap_start=False)
    for x in (-1.32, 0, 1.32):
        # Recessed Gothic pointed alcove backplate & stepped outer hood molding.
        section(p, [(x-.54, .26), (x+.54, .26), (x+.50, 1.46), (x, 2.16), (x-.50, 1.46)],
                1.79, 1.88, 'skin', -.10)
        for s in (-1, 1):
            block(p, x+s*.56, .84, 1.68, .15, 1.56, .30, 'skin', corner=.02, cap_start=False)
            block(p, x+s*.56, 1.64, 1.65, .20, .10, .34, 'secondary', cap_start=False)
            strut(p, (x+s*.56, 1.62, 1.66), (x, 2.26, 1.66), .11, 'skin')
            strut(p, (x+s*.50, 1.54, 1.73), (x, 2.12, 1.73), .06, 'secondary')
        block(p, x, 2.22, 1.62, .18, .20, .14, 'accent', cap_start=False)
        # Beveled votive offering shelf with corbel support brackets.
        block(p, x, .38, 1.62, 1.16, .20, .60, 'primary', bevel=.02)
        for s in (-1, 1):
            block(p, x+s*.42, .20, 1.50, .14, .18, .22, 'secondary', taper=(.7, .7), cap_start=False)
        if x:
            amphora(p, x, .48, 1.66)
        else:
            canopic_jar(p, x, .48, 1.66)
        # Pair of flickering votive candles beside each urn.
        for dx, dz, h in ((-.38, 1.52, .16), (-.28, 1.48, .11), (.36, 1.52, .13)):
            drum(p, x+dx, .48, dz, [(.04, 0), (.036, h)], 'accent', 5)
            p.prism((x+dx, .48+h, dz), (x+dx, .48+h+.05, dz), .024, .010, 4, 'eye', up=Z,
                    tip_end=V(x+dx, .48+h+.10, dz))
    # 3D dentil cornice along the bay top.
    for k in range(8):
        block(p, -1.75+k*.50, 2.28, 1.54, .22, .10, .12, 'accent', cap_start=False)
    block(p, 0, 2.36, 1.66, 4.0, .12, .38, 'skin', ao=.05)


def amphora(p, x, y, z):
    # A slim funerary amphora, 0.86 m high: a ring foot, a tall body with a painted band, a long
    # neck, a rolled lip and two loop handles from shoulder to neck. The foot stands on the shelf.
    p.lathe([(.08,0),(.05,.07),(.15,.20),(.19,.36),(.16,.52),(.07,.66),(.055,.80),(.085,.86)],6,'accent',
            center=(x,y,z),cap_end=True,band_regions=['metal','accent','primary','accent','accent','accent','metal'])
    for s in (-1,1):
        p.tube([V(x+s*.13,y+.56,z),V(x+s*.19,y+.70,z),V(x+s*.05,y+.78,z)],[.018,.018,.018],3,'accent',up=Z)


def canopic_jar(p, x, y, z):
    # A canopic jar, 0.80 m high: a straight shouldered body with an inscribed band and a lid
    # carved as a jackal head with a long snout and two upright ears. The niche opens to -Z, so the
    # head faces -Z.
    p.lathe([(.12,0),(.16,.10),(.17,.36),(.13,.48),(.12,.53)],6,'accent',center=(x,y,z),cap_end=True,
            band_regions=['metal','primary','accent','metal'])
    p.lathe([(.10,.53),(.11,.60),(.08,.68)],6,'primary',center=(x,y,z),cap_end=True)
    block(p,x,y+.61,z-.11,.07,.06,.14,'primary',taper=.7,cap_start=False)
    for s in (-1,1):
        p.tube([V(x+s*.045,y+.66,z-.01),V(x+s*.055,y+.72,z)],[.03,.02],3,'primary',up=Z,
               tip_end=V(x+s*.06,y+.80,z+.01))


def crypt_roof(p):
    # Pointed Gothic rib & bone-vault ceiling (~1,280 tris, 4 m module): molded transverse arches,
    # crossing diagonal stone/bone vault ribs, carved keystone boss medallions, corbel springers,
    # ridge spine rib, and sealed gable end walls.
    profile = [(-2, 0), (-1.60, .54), (-.92, 1.09), (0, 1.71), (.92, 1.09), (1.60, .54), (2, 0)]
    for i, ((x, y), (u, v)) in enumerate(zip(profile, profile[1:])):
        section(p, [(x, y+.12), (u, v+.12), (u, v+.44), (x, y+.44)], -2, 2, 'primary', -.04*(i % 2))
        for z in (-1.84, 0, 1.84):
            section(p, [(x, y-.02), (u, v-.02), (u, v+.22), (x, y+.22)], z-.13, z+.13, 'skin')
            section(p, [(x, y-.06), (u, v-.06), (u, v+.04), (x, y+.04)], z-.055, z+.055, 'accent')
    # Longitudinal ridge spine rib along the vault crown + crossing diagonal ribs in both half-bays.
    block(p, 0, 1.72, 0, .20, .18, 3.96, 'skin', cap_start=False)
    for z0, z1 in ((-1.84, 0.0), (0.0, 1.84)):
        zm = (z0+z1)*.5
        for sx in (-1, 1):
            # Segmented curved diagonal vault ribs meeting at the carved crown boss.
            pts = [V(sx*1.92, .06, z0), V(sx*1.36, .62, z0+(zm-z0)*.34),
                   V(sx*.70, 1.20, z0+(zm-z0)*.68), V(0, 1.66, zm)]
            p.tube(pts, [.085, .080, .075, .075], 5, 'accent', up=Z, cap_start=True, cap_end=True)
            pts2 = [V(sx*1.92, .06, z1), V(sx*1.36, .62, z1+(zm-z1)*.34),
                    V(sx*.70, 1.20, z1+(zm-z1)*.68), V(0, 1.66, zm)]
            p.tube(pts2, [.085, .080, .075, .075], 5, 'accent', up=Z, cap_start=True, cap_end=True)
        # Sculpted keystone medallion boss at rib crossing.
        block(p, 0, 1.69, zm, .54, .26, .54, 'metal', corner=.12)
        p.plate(V(0, 1.555, zm), V(0, -1, 0), Z, .32, .32, .04, 'accent', shrink=.68)
    # Stone corbel springers along both eaves.
    for sx in (-1, 1):
        for z in (-1.84, 0, 1.84):
            block(p, sx*1.92, .08, z, .28, .22, .32, 'secondary', taper=(.75, .75), cap_start=False)
    # Gable walls close both ends above the wall head, so no void shows past the ribs.
    gable = [(x, y+.12) for x, y in profile]
    for z in (-1.99, 1.99):
        section(p, gable, z-.01, z+.01, 'secondary', -.08)


# Fractured flag floors. The joints on each edge sit at FLAG_JOINTS, the same on all four edges,
# so tiles join in any rotation. Inner joints move off the grid, so no point gathers many joints.
FLAG_JOINTS = (-2.0, -.95, 0.0, .95, 2.0)


def flag_nodes(seed, jitter=.30):
    rng = random.Random(seed)
    n = len(FLAG_JOINTS)
    nodes = []
    for i, x in enumerate(FLAG_JOINTS):
        row = []
        for j, z in enumerate(FLAG_JOINTS):
            inner_x = 0 < i < n-1
            inner_z = 0 < j < n-1
            dx = rng.uniform(-jitter, jitter) if inner_x and inner_z else 0.0
            dz = rng.uniform(-jitter, jitter) if inner_x and inner_z else 0.0
            # An edge joint keeps its place along the edge so neighbours meet it.
            row.append((x+dx, z+dz))
        nodes.append(row)
    return nodes


def fractured_floor(p, seed, regions=('skin', 'skin', 'primary', 'skin', 'hair'), top=.152, nodes=None):
    """A 4 x 4 m floor of irregular flags on a 0.11 m bed. The walking surface is at `top`."""
    rng = random.Random(seed+1)
    # The bed overlaps its neighbours by 0.01 m, so a ray on a tile edge always meets a bed.
    block(p, 0, .055, 0, 4.02, .11, 4.02, 'secondary')
    nodes = nodes or flag_nodes(seed)
    n = len(FLAG_JOINTS)-1
    for i in range(n):
        for j in range(n):
            a, b, c, d = nodes[i][j], nodes[i+1][j], nodes[i+1][j+1], nodes[i][j+1]
            cut = rng.random()
            if cut < .30:
                pieces = [(a, b, c), (a, c, d)]
            elif cut < .55:
                pieces = [(a, b, d), (b, c, d)]
            else:
                pieces = [(a, b, c, d)]
            for outline in pieces:
                cx = sum(q[0] for q in outline)/len(outline)
                cz = sum(q[1] for q in outline)/len(outline)
                shrink = rng.uniform(.93, .965)
                height = top-rng.uniform(0, .012)
                tilt = (rng.uniform(-.006, .006), rng.uniform(-.006, .006))
                ring_low = [V(cx+(x-cx)*shrink, .11, cz+(z-cz)*shrink) for x, z in outline]
                ring_top = [V(cx+(x-cx)*shrink*.97, height+tilt[0]*(x-cx)+tilt[1]*(z-cz), cz+(z-cz)*shrink*.97)
                            for x, z in outline]
                p.loft([ring_low, ring_top], rng.choice(regions), cap_end=True, ao=rng.uniform(-.06, .04))
    return nodes


def cave_floor(p):
    fractured_floor(p, 431)


def cave_bank(p, start, end):
    rings=[]
    for t,reach,rise in [(0,.34,0),(.30,.48,.15),(.62,.29,-.12),(1,.34,0)]:
        x=start+(end-start)*t
        rings.append([V(x,y,z) for z,y in [(2,0),(1.55,0),(1.57-reach,.32),
                    (1.71-reach,1.19+rise),(1.81,1.54+rise),(1.74-reach,2.08+rise),
                    (1.58,2.40),(2,2.4)]])
    p.loft(rings,'primary',cap_start=True,cap_end=True)
    # Grounded rock foot boulder at Y = 0 so no wedge floats above the crystal seam.
    rock(p, (start+end)*.5, 0, 1.50, (end-start)*.36, .46, .34, 907, 'skin', 6)
    spike(p,start+.32,.15,1.25,.22,.82,.16,-.10,'accent')
    spike(p,start+.56,.08,1.24,.12,.4,.10,.03,'eye')


def cave_return(p, sides):
    for i,side in enumerate(sides):
        with p.placed(turn(side)):
            cave_bank(p,-2,1.56 if i+1<len(sides) else 2)


ARCH_EDGE = (-2, -1.12, 0, 1.12, 2)
ARCH_RISE = (0, .39, .58, .39, 0)


def cave_roof(p, ports):
    # Every open edge has the same arch. A closed edge bears on the wall.
    for side in range(4):
        with p.placed(turn(side)):
            for i,(a,b) in enumerate(zip(ARCH_EDGE, ARCH_EDGE[1:])):
                heights=ARCH_RISE if side in ports else (0,.06,.09,.06,0)
                edge=[V(a,heights[i],2),V(b,heights[i+1],2),
                      V(b,heights[i+1]+.47,2),V(a,heights[i]+.47,2)]
                inner=[V(v.x*.22,.81+dy,.44) for v,dy in zip(edge,(0,0,.55,.55))]
                p.loft([edge,inner],'skin' if i==1 else 'primary',cap_start=True,cap_end=True)
    block(p,0,1.085,0,.88,.55,.88,'primary')


def bridge_landing(p, closed):
    block(p,0,1.43,0,4,.34,4,'secondary',corner=.12)
    # Flagstone paving and coping curbs break up the 4 x 4 m landing deck.
    for ix, x in enumerate((-1.28, 0.0, 1.28)):
        for iz, z in enumerate((-1.28, 0.0, 1.28)):
            block(p, x, 1.602, z, 1.18, .024, 1.18, 'skin' if (ix+iz) % 2 == 0 else 'primary',
                  ao=-.02*((ix+iz) % 3), cap_start=False)
    for x in (-1.6,1.6):
        for z in (-1.6,1.6):
            block(p,x,.63,z,.52,1.26,.52,'primary',taper=.82)
    for side in closed:
        with p.placed(turn(side)):
            block(p, 0, 1.64, 1.84, 3.84, .08, .32, 'skin', cap_start=False)
            for x in (-1.60,0,1.60):
                block(p,x,1.94,1.84,.23,.68,.26,'primary',corner=.03)
            block(p,0,2.26,1.84,3.68,.16,.21,'metal')
            strut(p,(-1.61,1.70,1.84),(0,2.20,1.84),.07,'metal')
            lamp(p,0,2.34,1.84)


def mine_lid(p):
    # The roof is only the inclined arch. Its timber set is a separate wall piece.
    # The arch starts 2.40 m above the set base, so place the roof 2.40 m higher than the set.
    for i,(x,u) in enumerate(zip(ARCH_EDGE, ARCH_EDGE[1:])):
        a=2.4+ARCH_RISE[i]
        b=2.4+ARCH_RISE[i+1]
        rings=[[V(px,y+h,z) for px,y in [(x,a),(u,b),(u,b+.47),(x,a+.47)]]
               for z,h in [(-2,0),(2,1)]]
        p.loft(rings,'skin',cap_start=True,cap_end=True)


def mine_lid_set(p):
    # Posts, cap beams, and braces stand on the gallery floor and carry the arch.
    for z,rise in [(-1.86,.035),(1.86,.965)]:
        for x in (-1.76,1.76):
            block(p,x,1.2+rise-.035,z,.22,2.4,.24,'primary')
    for z,h in [(-1.86,.035),(1.86,.965)]:
        block(p,0,2.32+h,z,3.78,.24,.26,'metal')
        for side in (-1,1):
            strut(p,(side*1.77,2.38+h,z),(side*.62,2.88+h,z),.11,'primary')


def mine_way(p, rise, falls=False):
    # Both thresholds carry a continuous timber footway beside the water.
    levels=[(-2,rise),(2,0)] if falls else [(-2,0),(2,rise)]
    rings=[[V(x,y,z) for x,y in [(-2,0),(2,0),(2,.09+h),(-2,.09+h)]]
           for z,h in levels]
    p.loft(rings,'secondary',cap_start=True,cap_end=True)
    for a,b,region in [(-2,-.95,'accent'),(-.92,-.80,'metal'),(-.79,1.52,'primary'),
                       (1.53,2,'skin')]:
        rings=[[V(x,y+h,z) for x,y in [(a,.08),(b,.08),(b,.15),(a,.15)]]
               for z,h in levels]
        p.loft(rings,region,cap_start=True,cap_end=True)
    for i in range(10):
        z=(i+.5)*.4-2
        height=levels[0][1]+(z+2)*(levels[1][1]-levels[0][1])/4
        block(p,.36,.15+height,z,2.30,.02,.085,'skin')
    if not rise:
        portal(p,0,3.31,2.29)
        block(p,1.46,1.17,0,.39,.13,.38,'metal')
        lamp(p,1.44,1.235,0)
        # Six paddles turn on an axle above the water channel.
        axle=V(-1.44,.77,-.48)
        p.prism(axle-V(.48,0,0),axle+V(.49,0,0),.12,.12,8,'metal',up=Z)
        for i in range(6):
            angle=i*math.tau/6
            radial=V(0,math.cos(angle),math.sin(angle))
            tip=axle+radial*.57
            strut(p,axle,tip,.074,'metal')
            p.box(tip,(.63,.12,.25),'primary',right=V(1,0,0),up=radial)
        for x in (-1.90,-.98):
            block(p,x,.43,-.48,.14,.75,.21,'metal')


ENVIRONMENT_PROPS = []


def register(name, label, build, *args):
    def builder(part):
        build(part, *args)
    builder.__name__ = 'prop_monsters_env_' + name
    ENVIRONMENT_PROPS.append((builder,label))


register('kiln_grating','Furnace Drain Grating',forge_floor)
register('kiln_firewall','Three Mouth Furnace Wall',forge_wall)
register('kiln_monitor','Raised Furnace Smoke Hood',forge_roof)
register('crypt_ledger','Inlaid Ledger Stones',crypt_floor)
register('crypt_votives','Votive Niches',crypt_wall)
register('crypt_pointed_vault','Pointed Crypt Vault',crypt_roof)
register('cleft_pavement','Fractured Cave Bed',cave_floor)
register('cleft_return','Cave Wall Return',cave_return,(0,1))
register('cleft_pocket','Recessed Cave End',cave_return,(3,0,1))
register('cleft_liner','Crystal Seam Wall',cave_return,(0,))
register('cleft_soffit','Cave Passage Roof',cave_roof,(0,2))
register('cleft_roof_turn','Cave Elbow Roof',cave_roof,(0,1))
register('cleft_roof_fork','Cave Junction Roof',cave_roof,(0,1,3))
register('bridge_quarter','Corner Bridge Landing',bridge_landing,(0,1))
register('bridge_tee','Three Way Bridge Landing',bridge_landing,(0,))
register('sump_grade','Drainage Gallery Incline',mine_way,1.00)
register('sump_frame','Timbered Drainage Gallery',mine_way,0)
register('kiln_bent','Open Furnace Roof Support',forge_bent)
register('sump_raking_lid','Inclined Gallery Roof',mine_lid)
register('sump_raking_set','Inclined Gallery Timber Set',mine_lid_set)
register('sump_fall','Reverse Drainage Gallery Incline',mine_way,1.00,True)
