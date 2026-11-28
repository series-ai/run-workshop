"""Ember Court scenery. Dimensions use metres in the Chisel Y-up frame.

Bays occupy 4 m squares. Side 0 faces +Z. Side numbers turn toward +X.
Stack roofs on the 2.40 m wall datum. Hall roofs use the 4.20 m datum.
Place loose floors under walls. Their walking surface is at 0.16 m.
Bridge decks run along Z. Their walking surface is at 1.60 m.
"""

import math

from mathutils import Matrix
from polykit import V, X, Y, Z
from props_monsters_quarry import block, lamp, rail, rock, spike, strut


def turn(side):
    return Matrix.Rotation(side * math.pi / 2, 4, 'Y')


def section(p, outline, near, far, region, ao=0):
    rings = [[V(x, y, z) for x, y in outline] for z in (near, far)]
    p.loft(rings, region, cap_start=True, cap_end=True, ao=ao)


def drum(p, x, y, z, profile, region, sides=8):
    p.lathe(profile, sides, region, center=(x, y, z), cap_start=True, cap_end=True)


def floor(p, ports):
    block(p, 0, .055, 0, 4, .11, 4, 'secondary')
    for row in range(4):
        widths = (1.22, 1.56, 1.22) if row % 2 else (.68, 1.32, 1.32, .68)
        edge = -2
        for index, width in enumerate(widths):
            block(p, edge + width / 2, .13, row - 1.5, width - .014, .06,
                  .985, 'skin', corner=.035, ao=-.03 * ((row + index) % 3))
            edge += width
    drum(p, 0, .16, 0, [(.53, 0), (.49, .016)], 'metal')
    drum(p, 0, .176, 0, [(.31, 0), (.29, .009)], 'skin')
    for side in ports:
        with p.placed(turn(side)):
            for x in (-.17, .17):
                block(p, x, .165, 1.23, .045, .01, 1.54, 'metal')


def pier(p, x, z, h):
    for y, height, size, region in ((0, .24, .62, 'secondary'),
                                     (.24, h-.62, .46, 'skin'),
                                     (h-.38, .12, .53, 'metal'),
                                     (h-.26, .26, .62, 'skin')):
        block(p, x, y+height/2, z, size, height, size, region, corner=.085 if region == 'skin' else 0)


def wall_face(p, h):
    # The panel ends meet the corner piers at x = +/-1.38.
    block(p, 0, h/2, 1.842, 2.92, h, .284, 'secondary')
    for i in range(3):
        x = (i-1)*.94
        section(p, [(x-.44,.20),(x+.44,.20),(x+.44,h-.73),
                    (x,h-.38),(x-.44,h-.73)], 1.64, 1.71, 'skin', -.04*i)
    block(p, 0, .125, 1.79, 2.91, .25, .42, 'skin')
    if h > 3:
        block(p, 0, 2.50, 1.73, 2.90, .16, .52, 'metal')
        section(p,[(-.33,3.45),(0,2.89),(.33,3.45),(0,3.81)],1.53,1.65,'accent')
    block(p, 0, h-.10, 1.80, 2.92, .20, .40, 'skin')


def walls(p, ports, h=2.40):
    for x in (-1.69, 1.69):
        for z in (-1.69, 1.69):
            pier(p, x, z, h)
    for side in range(4):
        if side not in ports:
            with p.placed(turn(side)):
                wall_face(p, h)


# A roof sector tapers from one bay edge to the square crown.
# Equal corner heights close the hips between adjacent sectors.
def roof(p, ports):
    xs = (-2, -1.46, -.82, 0, .82, 1.46, 2)
    rises = (0, .62, 1.01, 1.23, 1.01, .62, 0)
    # Corner shoes fill the gap from the pier cap to the curved soffit.
    for side in range(4):
        with p.placed(turn(side)):
            rings = []
            for z in (1.38, 2):
                heights = []
                for x in (1.38, 2):
                    if ports == (0,2):
                        edge = x if side % 2 == 0 else z
                        height = min(.64, (2-edge)*1.14)
                    else:
                        face = side if z >= x else (side+1)%4
                        height = (2-max(x,z))*.65
                        if face in ports:
                            height += abs(x-z)*1.0
                    heights.append(height+.025)
                rings.append([V(1.38,0,z),V(2,0,z),
                              V(2,heights[1],z),V(1.38,heights[0],z)])
            p.loft(rings,'skin',cap_start=True,cap_end=True)
    if ports == (0,2):
        for i in range(6):
            panel = [(xs[j], rises[j]+shell) for j,shell in
                     ((i,0),(i+1,0),(i+1,.19),(i,.19))]
            section(p, panel, -2, 2, 'skin', -.045*(i%2))
            for zrib in (-1.86, 0.0, 1.86):
                rib = [(x, y+.01 if k >= 2 else max(0, y-.11)) for k,(x,y) in enumerate(panel)]
                section(p, rib, zrib-.11, zrib+.11, 'secondary')
        # Crossing diagonal stone groin ribs + carved boss at vault crown.
        for sx in (-1, 1):
            for sz in (-1, 1):
                p.tube([V(sx*1.90, .06, sz*1.90), V(sx*1.12, .74, sz*1.08), V(0, 1.20, 0)],
                       [.075, .070, .065], 5, 'secondary', up=Z, cap_start=True, cap_end=True)
        block(p, 0, 1.24, 0, .38, .22, .38, 'metal', corner=.08)
        return
    for side in range(4):
        with p.placed(turn(side)):
            for i in range(6):
                rings = []
                for scale, blend in ((1, 0), (.065, 1)):
                    points = []
                    for j, shell in ((i,0),(i+1,0),(i+1,1),(i,1)):
                        y = rises[j] if side in ports else 0
                        points.append(V(xs[j]*scale, y*(1-blend)+1.23*blend+.19*shell, 2*scale))
                    rings.append(points)
                p.loft(rings, 'skin', cap_start=True, cap_end=True, ao=-.045*(i%2))
            # Molded diagonal hip rib + transverse arch rib on open ports.
            p.tube([V(1.94, .06, 1.94), V(1.06, .70, 1.06), V(.12, 1.22, .12)],
                   [.082, .078, .072], 5, 'secondary', up=Z, cap_start=True, cap_end=True)
            if side in ports:
                for i in range(6):
                    rib = [(xs[j], rises[j]+s) for j, s in ((i, -.08), (i+1, -.08), (i+1, .16), (i, .16))]
                    section(p, rib, 1.78, 1.98, 'secondary')
    block(p, 0, 1.28, 0, .42, .24, .42, 'metal', corner=.09)
    p.plate(V(0, 1.155, 0), V(0, -1, 0), Z, .24, .24, .035, 'accent', shrink=.65)


def piled_wall(p, inside):
    for side in (0, 1):
        with p.placed(turn(side)):
            if inside:
                wall_face(p, 2.4)
            else:
                block(p, 0, 1.2, 1.80, 3.60, 2.4, .36, 'skin')
                for i in range(3):
                    block(p, i-1, 1.26, 1.96, .16, 2.16, .08, 'secondary')
                block(p, 0, 2.28, 1.82, 3.60, .24, .36, 'secondary')
    for x,z in ((1.69,1.69),(-1.69,1.69),(1.69,-1.69)):
        pier(p,x,z,2.4)


def archivolt(p, width, spring, rise, depth=.52, trim='skin', segments=9):
    # The opening has straight jambs to the spring line.
    r = width/2
    for s in (-1,1):
        block(p, s*(r+.18), spring/2, 0, .36, spring, depth, 'skin')
        block(p, s*(r+.18), spring-.11, 0, .36, .22, depth+.10, 'metal')
    for i in range(segments):
        outline = []
        for index, outer in ((i,0),(i+1,0),(i+1,1),(i,1)):
            a = index*math.pi/segments
            outline.append(((r+.36*outer)*math.cos(a),
                            spring+(rise+.37*outer)*math.sin(a)))
        d = depth/2 + (.05 if i == segments//2 else 0)
        section(p, outline, -d, d, trim if i != segments//2 else 'metal', -.04*(i%2))


def hall_gallery(p):
    for z in (-1.55,1.55):
        with p.placed(Matrix.Translation(V(0,0,z))):
            archivolt(p, 2.80, 2.0, .72)
    block(p,0,3.15,0,4,.30,4,'skin')
    for x in (-1.85,1.85):
        for z in (-1.85,0,1.85):
            block(p,x,3.77,z,.24,.94,.24,'secondary',corner=.04)
        block(p,x,4.17,0,.22,.18,4,'metal')


def stair(p, ramp):
    if ramp:
        section_points = [[V(x,y,z) for y,z in ((0,-2),(.16,-2),(1.60,2),(0,2))]
                          for x in (-1.35,1.35)]
        p.loft(section_points,'skin',cap_start=True,cap_end=True)
    else:
        for i in range(8):
            h = .16+(i+1)*.18
            block(p,0,h/2,-1.75+i*.5,2.7,h,.5,'skin',ao=-.035*(i%2))
    for x in (-1.45,1.45):
        for i in range(4):
            h = .55+i*.36
            block(p,x,h/2,-1.5+i,.20,h,1,'secondary')
        strut(p,(x,.52,-1.98),(x,1.95,1.98),.080,'metal')


def bridge(p, bays, abutment=False):
    # The deck carries flagstones, coping curbs and a balustrade (props_environment_monsters_statuary).
    from props_environment_monsters_statuary import bridge_deck
    length = 4*bays
    block(p,0,1.44,0,2.84,.32,length,'secondary')
    for s in (-1,1):
        x = s*1.31
        for bay in range(bays):
            z = -length/2+bay*4+2
            with p.placed(Matrix.Translation(V(x,0,z)) @ turn(1)):
                archivolt(p,3.28,.34,.66,.25,segments=5)
    bridge_deck(p, length, balusters=bays == 1)
    if abutment:
        block(p,0,.64,1.60,2.84,1.28,.80,'secondary')
        for x in (-1.30,1.30):
            lamp(p,x,2.18,1.86)


def shoreline(p, heights):
    # The basin floor fixes the pivot and the four tile edges.
    block(p, 0, .024, 0, 4, .048, 4, 'secondary')
    for i in range(4):
        rings = []
        for j in (i,i+1):
            edge, h = heights[j]
            rings.append([V(-2+j,y,z) for y,z in
                          ((0,-2),(h,-2),(h,edge-.18),(h*.68,edge+.10),(0,edge))])
        p.loft(rings,'skin',cap_start=True,cap_end=True,ao=-.04*(i%2))
    for i in (1,3):
        edge, h = heights[i]
        rock(p,i-2,0,edge+.20,.38,h*.44,.32,31+i,'secondary',5)


def rift_bed(p):
    # A molten channel across a chasm floor tile (props_environment_monsters_statuary).
    from props_environment_monsters_statuary import rift_bed as molten_bed
    molten_bed(p)


def cave(p, form):
    # Keep the front of a recess open for dressing.
    for i,(x,z,w,h) in enumerate(((-1.46,.04,.57,2.9),(-.88,-.68,.77,3.20),
                                   (.13,-.89,.96,3.45),(1.18,-.54,.82,2.85))):
        if form == 'fissure' and i in (1,2):
            continue
        rock(p,x,0,z,w,h,.67,91+i,'skin')
    if form != 'fissure':
        rock(p,-1.19,.44,-.13,.90,.72,.71,72,'secondary',6)
        rock(p,1.07,1.30,-.49,.87,.39,.76,27,'skin',5)
    if form == 'fissure':
        for i in range(3):
            spike(p,-.54+i*.44,0,-.74,.22,.81+i*.36,.16,.08,'metal')
    elif form == 'shelf':
        # Grounded rock buttress and ledge integrated into the cave wall, never a floating slab.
        rock(p,-.16,1.42,-.54,1.52,.62,1.02,56,'skin')
        rock(p,-.22,0,-.54,1.18,1.62,.92,58,'secondary',6)
    elif form == 'spring':
        drum(p,0,0,.18,[(1.22,0),(1.31,.14),(1.15,.29)],'skin')
        drum(p,0,.29,.18,[(.98,0),(.96,.015)],'hair')
    else:
        for i in range(4):
            spike(p,-1.18+i*.62,0,.14,.18,.55+i%2*.46,.09,-.14,'skin')


def mine_gate(p):
    archivolt(p,2.70,2.18,.68)
    for s in (-1,1):
        block(p,s*1.60,1.40,-.41,.26,2.80,.36,'primary')
        strut(p,(s*1.60,1.91,-.41),(s*.91,2.83,-.41),.12)
    block(p,0,2.90,-.41,3.52,.25,.38,'primary')
    rail(p,-1,1)


def forge_flue(p):
    drum(p,0,0,0,[(.87,0),(.99,.24),(.85,1.23),(.53,1.60),
                    (.44,2.69),(.57,2.78),(.57,2.95)],'skin')
    block(p,0,.73,.78,.88,.64,.18,'secondary',corner=.07)
    for x in (-.26,0,.26):
        block(p,x,.70,.88,.085,.44,.05,'eye')
    for y,r in ((1.34,.81),(2.31,.52)):
        drum(p,0,y,0,[(r,0),(r,.13)],'metal')


def reliquary(p):
    drum(p,0,0,0,[(1.05,0),(1.05,.16),(.70,.32),(.47,.91),(.76,1.03)],'skin')
    for s in (-1,1):
        spike(p,s*.60,.99,0,.22,1.44,-s*.26,.03,'accent')
    drum(p,0,1.03,0,[(.13,0),(.34,.44),(.10,.79)],'metal',5)


def tomb_gate(p):
    archivolt(p,2.44,2.25,.57,trim='secondary')
    for s in (-1,1):
        for i in range(3):
            block(p,s*1.43,.47+i*.51,.32,.25,.26,.14,'accent',corner=.08)
    section(p,[(-.36,3.01),(0,2.73),(.36,3.01),(0,3.40)],.29,.41,'accent')


def sarcophagus(p):
    # Ornate Gothic tomb sarcophagus (~1,200 tris, 2.56 m module): beveled plinth, lion-paw feet,
    # corner colonnettes, recessed Gothic arcade side panels, iron ring handles, and a gabled lid
    # bearing a deeply sculpted knight effigy.
    block(p,0,.07,0,1.42,.14,2.58,'secondary',bevel=.02)
    for x in (-.54,.54):
        for z in (-1.06,1.06):
            block(p,x,.20,z,.28,.14,.28,'secondary',taper=.8)
            p.lathe([(.075,.28),(.06,.58),(.08,.88)],6,'secondary',center=(x,0,z),cap_end=True)
    block(p,0,.27,0,1.22,.08,2.30,'metal')
    block(p,0,.58,0,1.12,.58,2.20,'skin',taper=(1.05,1.03))
    block(p,0,.42,0,1.18,.06,2.26,'accent')
    block(p,0,.89,0,1.24,.08,2.32,'accent',bevel=.015)
    # Recessed Gothic panels with carved heraldic ward medallions & iron ring handles.
    for s in (-1,1):
        for z in (-.66, 0.0, .66):
            p.plate(V(s*.562,.64,z),V(s,0,0),Y,.50,.34,.028,'primary',shrink=.82)
            p.plate(V(s*.592,.64,z),V(s,0,0),Y,.18,.18,.03,'accent',shrink=.62)
        p.plate(V(0,.64,s*1.105),V(0,0,s),Y,.66,.32,.028,'primary',shrink=.84)
        p.plate(V(0,.64,s*1.132),V(0,0,s),Y,.22,.22,.028,'accent',shrink=.65)
        for z in (-.33, .33):
            p.tube([V(s*.62,.80,z-.08),V(s*.65,.68,z-.05),V(s*.65,.68,z+.05),V(s*.62,.80,z+.08)],
                   [.02,.02,.02,.02],4,'metal',up=X,cap_start=True,cap_end=True)
    # The gabled lid overhangs the chest and carries a sculpted knight effigy.
    section(p,[(-.68,.92),(.68,.92),(.68,1.01),(.32,1.13),(-.32,1.13),(-.68,1.01)],-1.22,1.22,'skin')
    from props_environment_monsters_statuary import effigy
    effigy(p, 1.13, -1.02, .98)


def gong(p):
    for x in (-.94,.94):
        block(p,x,.14,0,.58,.28,.83,'skin',corner=.09)
        strut(p,(x,.25,0),(x*.79,2.54,0),.16)
    block(p,0,2.55,0,1.98,.22,.26,'primary',corner=.04)
    for x in (-.39,.39):
        strut(p,(x,2.50,0),(x,2.01,0),.042,'metal')
    with p.placed(Matrix.Translation(V(0,1.43,0)) @ Matrix.Rotation(math.pi/2,4,'X')):
        drum(p,0,0,0,[(.76,-.08),(.83,0),(.70,.09),(.25,.11),(.17,.19)],'metal',12)


def fungus(p):
    for x,z,h,r in ((-.49,.08,1.60,.67),(.51,-.21,.96,.52),(.10,.49,.48,.33)):
        drum(p,x,0,z,[(.16,0),(.12,h*.63),(.18,h)],'accent',6)
        drum(p,x,h-.11,z,[(r*.38,0),(r,.08),(r*.78,.21),(r*.28,.35)],'hair',7)


def slag_ladle(p):
    for x in (-.84,.84):
        block(p,x,.62,0,.28,1.24,.64,'skin',corner=.055)
    strut(p,(-1.15,1.15,0),(1.15,1.15,0),.10,'metal')
    drum(p,0,.32,0,[(.29,0),(.66,.54),(.75,1.02),(.64,1.05),(.52,.78)],'metal')
    drum(p,0,1.10,0,[(.50,0),(.50,.01)],'eye')
    strut(p,(.98,1.15,0),(.98,1.71,.42),.059,'primary')


def ossuary(p):
    block(p,0,.98,0,2.38,1.96,.30,'secondary')
    for x in (-1.08,0,1.08):
        block(p,x,1, .16,.15,2,.38,'skin')
    for y in (.12,.97,1.89):
        block(p,0,y,.19,2.38,.18,.48,'skin')
    block(p,0,2.04,.16,2.20,.12,.40,'accent')
    for x in (-.55,.54):
        for y in (.22,1.08):
            # A funerary urn: a foot ring, a swelling belly with carved bands, a neck, a lid with
            # a knob, and two loop handles.
            p.lathe([(.10,0),(.24,.18),(.26,.30),(.16,.44),(.12,.50),(.16,.54)],6,'accent',
                    center=(x,y,.26),cap_start=True,cap_end=True,
                    band_regions=['accent','metal','accent','primary','accent'])
            p.lathe([(.15,0),(.06,.07)],6,'primary',center=(x,y+.54,.26),tip_end=V(x,y+.69,.26))
            for s in (-1,1):
                p.tube([V(x+s*.15,y+.46,.26),V(x+s*.27,y+.44,.26),V(x+s*.25,y+.30,.26)],[.022,.022,.022],3,
                       'accent',up=Z,cap_start=True,cap_end=True)
    # Skulls fill the outer cells.
    for x,y in ((-.92,1.22),(.90,.36)):
        drum(p,x,y,.30,[(.08,0),(.12,.08),(.08,.18)],'accent',5)
        block(p,x,y+.09,.41,.10,.04,.02,'secondary',ao=-.20)


def seam_beacon(p):
    drum(p,0,0,0,[(.74,0),(.76,.19),(.43,.42),(.29,2.26),(.49,2.40)],'secondary',6)
    drum(p,0,2.40,0,[(.23,0),(.35,.35),(.14,.79)],'eye',6)
    for s in (-1,1):
        spike(p,s*.37,2.30,0,.13,.99,-s*.14,.04,'metal')


def eclipse_clock(p):
    # The open dial frames the suspended plumb weight.
    drum(p,0,0,0,[(1.21,0),(1.21,.18),(.97,.27),(.84,.49)],'skin')
    for s in (-1,1):
        section(p,[(s*.92,.49),(s*.62,.49),(s*.78,1.66),(s*1.13,1.88)],
                -.32,.32,'secondary')
    for i in range(12):
        outline = []
        for j,r in ((i,1.01),(i+1,1.01),(i+1,1.26),(i,1.26)):
            a = j*math.tau/12
            outline.append((r*math.cos(a),2.02+r*math.sin(a)))
        section(p,outline,-.18,.18,'accent' if i%3 == 1 else 'metal',-.035*(i%2))
    strut(p,(0,3.09,0),(0,2.08,0),.038,'metal')
    drum(p,0,1.47,0,[(.04,0),(.22,.38),(.12,.61)],'eye',6)


def hall_link(p):
    # The lower face accepts the end of a corridor vault at its spring line.
    for s in (-1,1):
        pier(p,s*1.69,0,4.2)
    for i in range(6):
        xs = (-1.46,-1,-.50,0,.50,1,1.46)
        ys = (3.02,3.32,3.51,3.63,3.51,3.32,3.02)
        section(p,[(xs[i],ys[i]),(xs[i+1],ys[i+1]),(xs[i+1],4.20),(xs[i],4.20)],
                -.23,.23,'skin',-.05*(i%2))


def landing(p):
    block(p,0,.68,0,4,1.36,4,'secondary')
    block(p,0,1.48,0,4,.24,4,'skin')
    for x in (-1.75,1.75):
        for z in (-1.74,1.74):
            block(p,x,1.89,z,.36,.58,.38,'skin',corner=.05)
        block(p,x,2.09,0,.18,.13,3.60,'metal')


# Public builder names also serve as file IDs in build_static_prop.
ENVIRONMENT_PROPS = []


def register(name, label, build, *args):
    def builder(part):
        build(part, *args)
    builder.__name__ = 'prop_monsters_env_' + name
    globals()[builder.__name__] = builder
    ENVIRONMENT_PROPS.append((builder, label))


for layout, ports in (('straight',(0,2)), ('elbow',(0,1)), ('fork',(0,1,3)),
                      ('cross',(0,1,2,3)), ('apse',(0,))):
    for layer, build in (('floor',floor),('walls',walls),('vault',roof)):
        register(f'{layout}_{layer}', f'Ember Court {layout.title()} {layer.title()}', build, ports)

register('inside_return', 'Recessed Court Return', piled_wall, True)
register('outside_return', 'Buttressed Court Return', piled_wall, False)
register('hall_nave', 'High Hall Nave', walls, (0,2), 4.2)
register('hall_transept', 'High Hall Transept', walls, (0,1,3), 4.2)
register('hall_chancel', 'High Hall Chancel', walls, (0,), 4.2)
register('hall_gallery', 'Upper Gallery Crossing', hall_gallery)
register('hall_screen', 'High Hall Screen Arch', archivolt, 3.28, 3.08, .82)
register('hall_link', 'Vault to Nave Screen', hall_link)
register('high_landing', 'Causeway Stair Landing', landing)
register('stair_flight', 'Eight Rise Stair', stair, False)
register('cart_incline', 'Cart Incline', stair, True)
register('bridge_span', 'Single Arch Causeway', bridge, 1)
register('bridge_viaduct', 'Double Arch Causeway', bridge, 2)
register('bridge_abutment', 'Shore Lamp Abutment', bridge, 1, True)

for name, profile in (
    ('bank', ((0,1.6),(.16,1.5),(-.12,1.68),(.21,1.52),(0,1.6))),
    ('inlet', ((0,1.6),(-.64,1.28),(-1.22,.77),(-.81,1.13),(0,1.6))),
    ('headland', ((0,1.6),(.97,1.60),(1.63,1.60),(1.13,1.60),(0,1.6))),
    ('descent', ((0,1.6),(.11,1.21),(.34,.78),(.13,.39),(0,.16))),
    ('shoal', ((0,.16),(.44,.25),(.65,.23),(.22,.17),(0,.16))),
):
    register('chasm_'+name, 'Rift '+name.title(), shoreline, profile)

for form in ('recess','fissure','shelf','spring'):
    register('cavern_'+form, 'Basalt '+form.title(), cave, form)

for name,label,build in (
    ('mine_forge_gate','Haulage Transfer Arch',mine_gate),
    ('rift_bed','Split Ember Rift Bed',rift_bed),
    ('forge_flue','Three Vent Furnace',forge_flue),
    ('slag_ladle','Slag Tipping Ladle',slag_ladle),
    ('reliquary','Antler Reliquary',reliquary),
    ('tomb_gate','Ivory Seal Threshold',tomb_gate),
    ('sarcophagus','Bound Stone Sarcophagus',sarcophagus),
    ('ossuary','Four Urn Columbarium',ossuary),
    ('eclipse_clock','Eclipse Plumb Clock',eclipse_clock),
    ('gong','Shift Change Gong',gong),
    ('fungus','Tiered Grotto Caps',fungus),
    ('beacon','Caged Ember Beacon',seam_beacon),
):
    register(name,label,build)
