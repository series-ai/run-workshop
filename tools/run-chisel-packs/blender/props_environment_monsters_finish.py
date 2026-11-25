"""Rock, bone, and foundry modules for the Ember Court. Units are metres."""

import math

from polykit import V, Z
from props_monsters_quarry import block, rail, rock, strut


def strata(p, rings, regions):
    vertices = [[p.vert(point) for point in ring] for ring in rings]
    for a,b in zip(vertices, vertices[1:]):
        for i, region in enumerate(regions):
            j = (i+1) % len(regions)
            p.face((a[i],b[i],b[j],a[j]), region)
    p.face(vertices[0], 'primary', toward=rings[0][0]-rings[1][0])
    p.face(vertices[-1], 'primary', toward=rings[-1][0]-rings[-2][0])


def escarpment(p, turn, shelf):
    # Each station cuts through the cliff from its back to its exposed face.
    if turn:
        stations = [(-3, 0, 0), (-1.42, 0, 0), (-.45, -.17, -.48),
                    (.21, -.72, -1.04), (.45, -1.66, -math.pi/2), (.45, -3, -math.pi/2)]
    else:
        stations = [(x, 0, 0) for x in (-3, -1.94, -.62, .68, 1.92, 3)]
    rings = []
    for i, (x, z, angle) in enumerate(stations):
        ridge = (0, .54, -.34, .28, -.17, 0)[i]
        reach = (0, .42, .18, -.12, .31, 0)[i]
        lip = 2.35 if shelf else .97
        section = [(-1, 0), (.74, 0), (.91+reach, 1.29+ridge),
                   (.45+reach, 2.85+ridge), (.60, 4.01+ridge),
                   (lip+reach, 4.62+ridge), (lip-.23, 5.21+ridge),
                   (.22, 6.16+ridge), (-1, 5.82)]
        rings.append([V(x-math.sin(angle)*d, h, z+math.cos(angle)*d) for d,h in section])
    strata(p, rings, ['secondary','primary','skin','secondary','hair','skin','primary',
                      'skin','secondary'])


def canopy(p, split):
    # The broad end bears on the cliff. The thin tip faces the passage.
    rings = []
    for x, drop, depth in [(-3, .18, .77), (-1.64, .34, 1.24), (-.48, .05, 1.4),
                            (.64, .29, .69 if split else 1.52), (1.74, .16, 1.34), (3, .18, .77)]:
        rings.append([V(x,h,z) for z,h in [(-2, .12), (-.5, 0), (depth, drop),
                                             (depth+.41, drop+.39), (.21, 1.35), (-2, 1.24)]])
    strata(p, rings, ['hair','secondary','skin','primary','primary','hair'])


def crown(p, reach, cleft):
    # Two shoulders meet at the crown. The low end sits in the cliff ledge.
    rings = []
    for t, rise, width in [(0,.06,2.34),(.15,.32,2.02),(.28,1.57,1.62),
                           (.46,2.24,1.84),(.70,2.83,1.22),(.83,3.26,1.36),(1,3.38,1.24)]:
        lip = width * (.68 if cleft and .28 < t < .80 else 1)
        section = [(-width,.57),(-width*.72,.14),(.18,0),(lip,.32),(lip+.32,.95),
                   (width*.56,1.65),(-.46,1.81),(-width-.32,1.29)]
        if t == 1:
            section = [(-1.34,.4),(-.8,.13),(0,0),(.8,.13),(1.34,.4),
                       (1.34,1.24),(0,1.61),(-1.34,1.24)]
        rings.append([V(t*reach, rise+y, z) for z,y in section])
    strata(p, rings, ['secondary','hair','secondary','skin','primary','skin','primary','hair'])


def fossil(p, paired):
    # The spine lies along Z. Each pair of ribs has a different reach.
    stations = [(-1.28, 1.18), (-.49, 1.48), (.37, 1.63), (1.18, 1.32)] if paired else [
        (-.92, 1.16), (.02, 1.77), (.94, 1.36)]
    for i, (z, reach) in enumerate(stations):
        rock(p, 0, 0, z, .46, .55, .59, 43+i, 'primary', 5)
        for side in ((-1,1) if paired else (1,)):
            h = reach*(1 if side == 1 else .73)
            path = [V(side*x*h, y*h, z+dz) for x,y,dz in
                    [(0,.22,0),(.58,.47,.03),(.93,.98,.12),(.91,1.49,.25),(.64,1.77,.4)]]
            p.tube(path, [.25,.23,.18,.12,.067], 5, 'skin', up=Z,
                   tip_end=path[-1]+V(-side*.25,.12,.09), cap_start=True)


def tomb_vault(p, blind):
    # Deeply molded Gothic bone-rib barrel vault (~1,150 tris, 4 m module): five-sided stone barrel,
    # transverse molded arches, crossing diagonal vault ribs, carved keystone bosses, and corbels.
    profile = [(-2, 0), (-1.72, .63), (-.95, 1.29), (0, 1.66), (.95, 1.29), (1.72, .63), (2, 0)]
    for i in range(len(profile)-1):
        a, b = profile[i:i+2]
        for z, depth, offset, region in [(0, 4, 0, 'secondary'), (-1.80, .32, -.12, 'skin'),
                                         (0, .34, -.12, 'skin'), (1.80, .32, -.12, 'skin')]:
            top = .39 if offset == 0 else .32
            rings = [[V(x, y+offset+.12, end) for x, y in (a, b)] +
                     [V(x, y+top, end) for x, y in (b, a)] for end in (z-depth/2, z+depth/2)]
            p.loft(rings, region, cap_start=True, cap_end=True, ao=-.04*(i % 2) if offset == 0 else .04)
    # Ridge rib + crossing diagonal bone/stone ribs + carved keystone bosses.
    block(p, 0, 1.66, 0, .20, .18, 3.96, 'skin', cap_start=False)
    for z0, z1 in ((-1.80, 0.0), (0.0, 1.80)):
        zm = (z0+z1)*.5
        for sx in (-1, 1):
            for ze in (z0, z1):
                pts = [V(sx*1.90, .06, ze), V(sx*1.32, .72, ze+(zm-ze)*.36),
                       V(sx*.66, 1.28, ze+(zm-ze)*.70), V(0, 1.60, zm)]
                p.tube(pts, [.08, .075, .07, .07], 5, 'skin', up=Z, cap_start=True, cap_end=True)
        block(p, 0, 1.62, zm, .46, .22, .46, 'metal', corner=.10)
    for sx in (-1, 1):
        for z in (-1.80, 0, 1.80):
            block(p, sx*1.90, .06, z, .24, .20, .30, 'primary', taper=(.75, .75), cap_start=False)
    if blind:
        rings = [[V(x, h, z) for x, h in profile] for z in (1.79, 2)]
        p.loft(rings, 'primary', cap_start=True, cap_end=True)
        block(p, 0, .88, 1.75, .28, 1.32, .16, 'metal', corner=.035)
        block(p, 0, 1.04, 1.75, .86, .18, .12, 'metal', corner=.025)
        p.plate(V(0, 1.04, 1.685), V(0, 0, -1), V(0, 1, 0), .24, .24, .035, 'accent', shrink=.65)


def crypt_front(p):
    # Recessed lancets mark the side crypts from the bridge.
    for x in (-.76,.76):
        outline = [(x-.62,0),(x+.62,0),(x+.62,1.25),(x,1.98),(x-.62,1.25)]
        rings = [[V(px,h,z) for px,h in outline] for z in (-.18,.04)]
        p.loft(rings, 'secondary', cap_start=True, cap_end=True)
        for sign in (-1,1):
            foot = x+sign*.63
            block(p,foot,.69,.12,.17,1.38,.31,'skin')
            strut(p,(foot,1.32,.13),(x,2.04,.13),.13,'skin')
        block(p,x,.62,.10,.14,.74,.12,'metal')
        block(p,x,.97,.15,.29,.22,.14,'accent',corner=.09)
    block(p,0,.10,.13,3.12,.20,.58,'skin')


def talus(p):
    rings = []
    for x,reach,h in [(-3,1.77,.14),(-1.45,2.04,.25),(.17,1.66,.48),
                      (1.74,2.16,.31),(3,1.77,.14)]:
        rings.append([V(x,y,z) for z,y in [(-1.85,0),(reach,0),(reach,h),
                         (.91,.61+h),(-.56,1.56),(-1.85,1.67)]])
    strata(p,rings,['secondary','hair','primary','skin','primary','secondary'])


def sill(p, wing):
    width = 3.25 if wing else 2.22
    block(p,0,.06,0,width,.12,1.12,'secondary')
    for i in range(3):
        block(p,(i-1)*width/3,.14,0,width/3-.012,.04,1.12,'skin',corner=.018)


def casting(p, basin):
    length = 2.4 if basin else 3.2
    width = 1.24 if basin else .64
    block(p,0,.20,0,width,.40,length,'secondary',corner=.06)
    for x in (-width/2+.07,width/2-.07):
        block(p,x,.45,0,.14,.26,length,'skin')
    block(p,0,.424,0,width-.26,.05,length,'accent')
    block(p,-width*.08,.453,0,width*.24,.012,length*.96,'eye')
    if basin:
        block(p,0,.48,length/2-.07,width,.23,.14,'metal')
        for z in (-.69,.12,.86):
            block(p,0,.58,z,width+.12,.10,.075,'metal')


def hoist(p):
    for x in (-1.46,1.46):
        block(p,x,.16,0,.50,.32,.78,'skin',corner=.08)
        block(p,x,1.86,0,.23,3.2,.28,'metal')
        strut(p,(x,2.61,0),(x*.48,3.47,0),.105,'metal')
    block(p,0,3.52,0,3.36,.23,.32,'metal')
    for x in (-.37,.37):
        block(p,x,3.29,0,.13,.39,.40,'metal')
    p.prism((-.46,3.15,0),(.46,3.15,0),.23,.23,10,'primary',up=Z)
    for x in (-.22,.22):
        strut(p,(x,3.12,.14),(x,2.12,.14),.034,'metal')
    p.tube([V(-.22,2.15,.14),V(-.21,1.94,.14),V(.01,1.82,.14),V(.21,1.95,.14),
            V(.22,2.15,.14)], [.07]*5, 6,'metal',up=Z,cap_start=True,cap_end=True)


def haul_rail(p, stop):
    rail(p,-1.6,1.6)
    if stop:
        for x in (-.38,.38):
            strut(p,(x,.16,.42),(x,.61,1.19),.10,'metal')
        block(p,0,.63,1.24,1.16,.22,.22,'primary')


ENVIRONMENT_PROPS = []


def register(name, label, build, *args):
    def builder(part):
        build(part, *args)
    builder.__name__ = 'prop_monsters_env_' + name
    ENVIRONMENT_PROPS.append((builder, label))


register('basalt_scarp', 'Basalt Scarp', escarpment, False, False)
register('scarp_overhang', 'Undercut Scarp', escarpment, False, True)
register('scarp_turn', 'Bent Basalt Scarp', escarpment, True, False)
register('shelf_turn', 'Bent Ledge Scarp', escarpment, True, True)
register('stone_canopy', 'Cantilevered Stone Shelf', canopy, False)
register('split_canopy', 'Split Stone Shelf', canopy, True)
register('whale_cage', 'Buried Leviathan Cage', fossil, True)
register('fan_ribs', 'Exposed Rib Fan', fossil, False)
register('tomb_barrel', 'Processional Rib Vault', tomb_vault, False)
register('tomb_recess', 'Blind Rib Vault', tomb_vault, True)
register('stair_sill', 'Split Stair Sill', sill, False)
register('wharf_sill', 'Wide Wharf Sill', sill, True)
register('pouring_run', 'Foundry Pouring Channel', casting, False)
register('ingot_bed', 'Iron Casting Bed', casting, True)
register('ladle_hoist', 'Ladle Drum Hoist', hoist)
register('foundry_rail', 'Foundry Haul Rail', haul_rail, False)
register('foundry_stop', 'Braced Haul Stop', haul_rail, True)
register('rift_crown', 'Rift Arch Shoulder', crown, 11.4, False)
register('cleft_crown', 'Cleft Arch Shoulder', crown, 12.8, True)
register('talus_foot', 'Broken Scarp Foot', talus)
register('crypt_lancets', 'Paired Crypt Lancets', crypt_front)
