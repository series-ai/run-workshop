"""Shop, transit and freight modules for the Floodline District. Units are metres."""

from polykit import V
from props_cyber_district import box, inset, rod, spindle
from props_environment_cyberpunk import edge, guard, slab


ENVIRONMENT_PROPS = []


def asset(key, label):
    def register(builder):
        builder.__name__ = 'prop_cyberpunk_env_' + key
        ENVIRONMENT_PROPS.append((builder, label))
        return builder
    return register


@asset('corner_canteen', 'Lantern Corner Canteen')
def canteen(p):
    slab(p, .12)
    # Two serving windows meet under the folded canopy.
    box(p, (0, 1.39, -.99), (3.64, 2.54, 1.66), 'primary')
    box(p, (0, .62, .27), (3.58, 1, 2.76), 'secondary', corner=.30)
    box(p, (0, 1.16, .26), (3.79, .12, 2.99), 'skin', corner=.32)
    box(p, (0, 2.62, .04), (3.96, .27, 3.84), 'accent', corner=.41)
    box(p, (0, 2.79, -.04), (3.78, .12, 3.58), 'metal', corner=.37)
    box(p, (-.40, 3.20, -.50), (2.64, .70, 1.50), 'primary', corner=.12)
    for x in (-1.59, 1.59):
        box(p, (x, 1.85, 1.51), (.11, 1.27, .11), 'metal')
    inset(p, -.40, 1.92, -.15, 1.76, .80, 'hair')
    for x in (-.63, .63):
        spindle(p, x, .72, [(.25, 1.22), (.36, 1.37), (.34, 1.48)], 'metal')
        spindle(p, x, .72, [(.36, 1.48), (.16, 1.56)], 'skin')
    # A shallow bowl and three rising strokes mark the kitchen.
    box(p, (0, 2.69, 1.82), (1.22, .91, .21), 'secondary', corner=.09)
    box(p, (0, 2.53, 1.94), (.68, .22, .07), 'eye', taper=(1.5, 1))
    for x in (-.23, 0, .23):
        rod(p, (x-.035, 2.73, 1.94), (x+.035, 2.99, 1.94), .041, 'eye', 4)


@asset('clinic_vestibule', 'Recessed Clinic Entry')
def clinic(p):
    slab(p, .12)
    # The outer sill and inner door head frame a recessed, open passage.
    for x in (-1.51, 1.51):
        box(p, (x, 1.46, -.98), (.98, 2.68, 1.86), 'primary')
        box(p, (x, 1.46, -1.93), (.98, 2.68, .14), 'skin')
        box(p, (x*.70, 1.34, -.42), (.09, 2.44, .21), 'metal')
    box(p, (0, 2.59, -1.08), (2.04, .42, 1.82), 'secondary')
    box(p, (0, 2.35, -.44), (1.87, .06, .15), 'eye')
    # The cross faces the market below the upper landing.
    box(p, (1.92, 1.69, .06), (.12, 1.44, 1.36), 'hair')
    box(p, (1.99, 1.69, .06), (.02, 1.03, .31), 'eye')
    for z in (-.28, .40):
        box(p, (1.99, 1.69, z), (.02, .31, .37), 'eye')
    box(p, (-1.77, .63, .78), (.39, .99, 1.32), 'secondary')
    box(p, (-1.73, 1.17, .78), (.53, .09, 1.40), 'skin')


def skyline(key, label, heights):
    @asset(key, label)
    def build(p):
        # Three joined shafts share a podium. Each crown has a different setback.
        box(p, (0, 2, 0), (6, 4, 3.8), 'secondary')
        for i, h in enumerate(heights):
            x = (i-1)*2
            d = 3.6-.30*i
            box(p, (x, (h+4)/2, 0), (2, h-4, d), 'primary')
            box(p, (x-.78, h*.51, d/2), (.18, h*.98, .20), 'skin')
            for y in (5.1, 7.4, h-1.08):
                if y < h-.85:
                    box(p, (x, y, d/2), (1.62, .48, .08), 'hair')
                    box(p, (x+.37, y, d/2+.048), (.10, .48, .035), 'secondary')
            box(p, (x, h+.12, 0), (1.96, .24, d+.12), 'metal')
            box(p, (x, h+.58, -.20), (1.42, .68, d*.68), 'skin')
        tallest = heights.index(max(heights))
        x = (tallest-1)*2
        rod(p, (x, max(heights)+.92, 0), (x, max(heights)+2.33, 0), .085, 'metal')


skyline('skyline_exchange', 'Exchange Skyline Row', (9.4, 14.8, 11.5))
skyline('skyline_pumpworks', 'Pumpworks Skyline Row', (12.6, 10.3, 8.8))


@asset('station_roundel', 'Floodline Station Train Sign')
def station(p):
    # Two posts carry the station marker above the queue.
    box(p, (0, .12, 0), (1.94, .24, .78), 'primary', corner=.11)
    for x in (-.78, .78):
        box(p, (x, 1.24, 0), (.15, 2, .18), 'metal')
    box(p, (0, 3.28, 0), (2.34, 2.17, .34), 'accent', corner=.15)
    for side in (-1, 1):
        z = side*.19
        box(p, (0, 3.43, z), (1.36, 1.27, .10), 'eye', corner=.12)
        box(p, (0, 3.63, z+side*.065), (1.08, .52, .05), 'secondary', corner=.07)
        for x in (-.41, .41):
            box(p, (x, 3.12, z+side*.065), (.18, .14, .05), 'secondary')
            rod(p, (x, 2.84, z), (x*1.63, 2.49, z), .075, 'eye', 4)


@asset('gallery_service_lid', 'Inspection Gallery Ceiling')
def gallery(p):
    # Set the low lamp face at 3.16 m. Join the main duct at both X planes.
    box(p, (0, .96, 0), (4, .12, 4), 'primary')
    # The raised lock seams and removable hatch identify each roof bay.
    for z in (-1.70, 1.70):
        box(p, (0, 1.055, z), (4, .07, .13), 'metal')
    box(p, (-.46, 1.08, -.32), (2.18, .12, 1.78), 'secondary', corner=.15)
    for x in (-1.08, -.75, -.42, -.09, .24):
        box(p, (x, 1.16, -.32), (.17, .07, 1.27), 'skin')
    box(p, (0, .49, -.59), (4, .38, .62), 'skin')
    box(p, (0, .49, .27), (.45, .33, 1.25), 'skin')
    for x in (-1.5, 1.5):
        box(p, (x, .60, -.59), (.14, .68, .74), 'metal')
    box(p, (0, .34, .96), (1.44, .30, .45), 'secondary', corner=.07)
    box(p, (0, .12, .96), (1.18, .24, .26), 'eye')
    for x in (-.42, .42):
        box(p, (x, .15, .96), (.055, .30, .29), 'metal')


@asset('route_inspection', 'Inspection Walkway Span')
def walkway(p):
    slab(p, .28)
    for side in 'EW':
        guard(p, side)
        edge(p, side, 0, .92, .14, 3.06, .29, .08, 'skin')
        edge(p, side, 0, .16, .035, 3.76, .12, .07, 'metal')
    for x in (-1.35, 1.35):
        box(p, (x, .288, 0), (.10, .016, 3.75), 'accent')
    for z in (-1.38, 0, 1.38):
        box(p, (0, .285, z), (2.44, .01, .043), 'hair')


@asset('receiving_stencil', 'Receiving Bay Floor Marks')
def stencil(p):
    for x in (-1.68, 1.68):
        for z in (-1.60, 1.60):
            box(p, (x, .004, z*.84), (.12, .008, .66), 'skin')
            box(p, (x*.78, .004, z), (.62, .008, .12), 'skin')
    for z in (-.30, .22):
        for side in (-1, 1):
            points = [(0, z-.36), (side*.56, z+.04), (side*.56, z+.22), (0, z-.18)]
            p.face([p.vert(V(x, .009, d)) for x, d in points], 'accent', toward=V(0, 1, 0))


@asset('dispatch_shutter', 'Lit Freight Dispatch Door')
def shutter(p):
    box(p, (0, 1.57, 0), (3.88, 3.14, .35), 'secondary')
    for y in (.39, .84, 1.29, 1.74, 2.19):
        box(p, (0, y, .17), (3.12, .39, .16), 'skin')
        box(p, (0, y-.15, .25), (2.93, .06, .06), 'metal')
    for x in (-1.76, 1.76):
        box(p, (x, 1.44, .16), (.33, 2.88, .40), 'primary')
        box(p, (x, 1.62, .38), (.11, 1.92, .06), 'accent')
    box(p, (0, 2.79, .20), (3.43, .52, .55), 'hair')
    for x, w in ((-.85, .40), (0, .87), (.85, .40)):
        box(p, (x, 2.77, .49), (w, .16, .05), 'eye')


@asset('gallery_liner', 'Gallery Access Panel')
def liner(p):
    box(p, (0, .81, 0), (3.50, 1.62, .12), 'primary')
    inset(p, -.48, .86, .061, 2.14, 1.18, 'skin', seal=.09)
    for y in (.54, .76, .98, 1.20):
        box(p, (.94, y, .10), (.57, .08, .10), 'metal')
    box(p, (-1.22, .84, .15), (.09, .34, .10), 'hair')
    box(p, (1.39, 1.19, .10), (.12, .21, .08), 'accent')
