"""Chamber bays use a 4 m grid. Floors meet at 0.16 m. Roofs sit at 2.4 m."""

import math

from polykit import V, Z
from props_environment_monsters import drum, section, turn
from props_monsters_quarry import block, lamp, portal, spike, strut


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


def forge_wall(p):
    # Three protected fire mouths share one stack.
    block(p, 0, 1.2, 1.86, 4, 2.4, .28, 'primary')
    for x in (-1.28, 0, 1.28):
        section(p, [(x-.63,0),(x+.63,0),(x+.59,1.39),(x+.31,1.74),
                    (x-.31,1.74),(x-.59,1.39)], 1.35, 1.76, 'skin')
        section(p, [(x-.41,.36),(x+.41,.36),(x+.41,1.06),(x,1.37),
                    (x-.41,1.06)], 1.32, 1.37, 'accent')
        for dx in (-.24, 0, .24):
            block(p, x+dx, .82, 1.30, .07, 1.04, .09, 'metal')
        block(p, x, 1.98, 1.58, .46, .84, .44, 'metal', corner=.09)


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
            block(p,s*.47,1.21,z,.10,.44,.12,'metal')
    section(p,[(-.79,1.38),(0,1.72),(.79,1.38),(.79,1.54),(0,1.89),(-.79,1.54)],
            -2,2,'skin')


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
    block(p,0,1.2,1.92,4,2.4,.16,'secondary')
    for x in (-1.32,0,1.32):
        section(p, [(x-.53,.25),(x+.53,.25),(x+.48,1.45),(x,2.14),(x-.48,1.45)],
                1.79,1.87,'hair')
        for s in (-1,1):
            block(p,x+s*.55,.82,1.7,.13,1.64,.26,'skin')
            strut(p,(x+s*.55,1.59,1.69),(x,2.26,1.69),.1,'skin')
        block(p,x,.38,1.64,1.12,.22,.56,'primary')
        # Each bust has a turned socle, sloped shoulders and a hooded head.
        p.lathe([(.15,0),(.10,.12),(.30,.42),(.33,.62),(.13,.74)],6,'primary',
                center=(x,.49,1.66),scale_z=.56,cap_start=True,cap_end=True)
        p.lathe([(.07,0),(.14,.08),(.15,.24),(.11,.34),(.03,.40)],6,'skin',
                center=(x,1.21,1.67),scale_z=.92,cap_start=True,cap_end=True)
        drum(p,x-.36,.49,1.56,[(.06,0),(.05,.14)],'eye',5)


def crypt_roof(p):
    profile=[(-2,0),(-1.60,.54),(-.92,1.09),(0,1.71),(.92,1.09),(1.6,.54),(2,0)]
    for (x,y),(u,v) in zip(profile,profile[1:]):
        section(p,[(x,y+.12),(u,v+.12),(u,v+.43),(x,y+.43)],-2,2,'primary')
        for z in (-1.84,0,1.84):
            section(p,[(x,y),(u,v),(u,v+.21),(x,y+.21)],z-.115,z+.115,'skin')
    for z in (-.92,.92):
        block(p,0,1.72,z,.50,.30,.53,'metal',corner=.11)


def cave_floor(p):
    block(p,0,.055,0,4,.11,4,'secondary')
    # Five fracture planes meet at an off-centre mineral seam.
    rim=[(-2,-2),(.56,-2),(2,-2),(2,.9),(2,2),(-.78,2),(-2,2),(-2,-.42)]
    for i,a in enumerate(rim):
        b=rim[(i+1)%len(rim)]
        points=[a,b,(-.28,.36)]
        cx=sum(x for x,z in points)/3
        cz=sum(z for x,z in points)/3
        slab(p,[(cx+(x-cx)*.98,cz+(z-cz)*.98) for x,z in points],
             .11,.152+.004*(i%3),'skin' if i%3 else 'primary')


def cave_bank(p, start, end):
    rings=[]
    for t,reach,rise in [(0,.34,0),(.30,.48,.15),(.62,.29,-.12),(1,.34,0)]:
        x=start+(end-start)*t
        rings.append([V(x,y,z) for z,y in [(2,0),(1.55,0),(1.57-reach,.32),
                    (1.71-reach,1.19+rise),(1.81,1.54+rise),(1.74-reach,2.08+rise),
                    (1.58,2.40),(2,2.4)]])
    p.loft(rings,'primary',cap_start=True,cap_end=True)
    section(p,[(start+.14,.30),(end-.15,.41),(end-.39,.57),
               (start+.66,.51)],1.23,1.55,'skin')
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
    block(p,0,1.43,0,4,.34,4,'skin',corner=.12)
    for x in (-1.6,1.6):
        for z in (-1.6,1.6):
            block(p,x,.63,z,.52,1.26,.52,'primary',taper=.82)
    for side in closed:
        with p.placed(turn(side)):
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
