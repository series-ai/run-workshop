"""Floodline District. Dimensions and snap planes use glTF metres, Y up.

Front faces point to +Z. Frontage and rear panels span X = -2 to +2.
Their foundations are 1.6 m deep. Stack them at Y = 5.6.
Rooms, corridors, roads, and upper decks fill a 4 x 4 m cell.
North is -Z. East is +X. Open cell edges meet at X or Z = +/-2.
Room shells start at floor level. Fit the ceiling at Y = 2.8.
Corridor and road surfaces meet at Y = 0.12. Corridor sides rise to 4.2.
Route supports end at Y = 2.52. Place a 0.28 m deck on each support.
The upper walking plane then meets the next storey at Y = 2.8.
Wall fittings have a flat back. Set their minimum Z against the wall.
"""

from polykit import V, X, Y, Z
from props_cyber_district import box, grille, inset, rod, spindle


ENVIRONMENT_PROPS = []


def asset(key, label):
    def register(builder):
        builder.__name__ = 'prop_cyberpunk_env_' + key
        ENVIRONMENT_PROPS.append((builder, label))
        return builder
    return register


def quad(p, center, right, up, width, height, role, ao=0.0):
    """Add one flat face. Its normal is right x up."""
    c, r, u = V(*center), V(*right) * (width / 2), V(*up) * (height / 2)
    ids = [p.vert(c - r - u), p.vert(c + r - u), p.vert(c + r + u), p.vert(c - r + u)]
    p.face(ids, role, ao=ao, toward=V(*right).cross(V(*up)))


def window_grid(p, center, right, width, y0, y1, floors, bays, lit=(), glass='hair'):
    """Face a tower with glass ribbons, mullions, and a few lit panes.

    `center` is on the face at Y = 0. The face normal is right x Y.
    `lit` lists (floor, bay) pairs to light.
    """
    c, r = V(*center), V(*right).normalized()
    n = r.cross(Y)
    storey = (y1 - y0) / floors
    for i in range(floors):
        quad(p, c + Y * (y0 + storey * (i + .5)) + n * .01, r, Y, width, storey * .55, glass)
    for j in range(1, bays):
        quad(p, c + r * (width * (j / bays - .5)) + Y * ((y0 + y1) / 2) + n * .02, r, Y, .14, y1 - y0, 'primary')
    for i, j in lit:
        if i < floors and j < bays:
            spot = c + r * (width * ((j + .5) / bays - .5)) + Y * (y0 + storey * (i + .5)) + n * .03
            quad(p, spot, r, Y, width / bays * .62, storey * .42, 'eye')


def slab(p, height, width=4, depth=4):
    box(p, (0, height / 2, 0), (width, height, depth), 'secondary')


def edge(p, side, along, level, inset_distance, length, height, depth, role):
    """Set a beam along a cell edge. Positive distance moves it into the cell."""
    offset = 2 - inset_distance
    if side in 'NS':
        box(p, (along, level, offset if side == 'S' else -offset),
            (length, height, depth), role)
    else:
        box(p, (offset if side == 'E' else -offset, level, along),
            (depth, height, length), role)


def facade(p):
    slab(p, .18, depth=1.6)
    box(p, (0, 2.89, -.51), (4, 5.42, .58), 'primary')
    for y in (2.70, 5.50):
        box(p, (0, y, -.16), (4, .20, 1.28), 'secondary')
    for x in (-1.87, 1.87):
        box(p, (x, 2.82, -.20), (.21, 5.28, .30), 'skin')


@asset('front_gallery', 'Two-Storey Gallery Front')
def gallery(p):
    facade(p)
    for y in (1.32, 4.12):
        inset(p, 0, y, -.21, 3.45, 1.85, 'hair', seal=.09)
        for x in (-.78, .78):
            box(p, (x, y, -.13), (.11, 1.74, .12), 'secondary')
        box(p, (0, y-.67, .14), (3.56, .16, .80), 'skin')
        for x in (-1.65, 0, 1.65):
            rod(p, (x, y-.66, .47), (x, y+.02, .47), .048, 'primary', 4)
        box(p, (0, y+.02, .47), (3.42, .10, .10), 'metal')


@asset('front_oriel', 'Staggered Oriel Front')
def oriel(p):
    facade(p)
    for x, y in ((-.52, 1.36), (.52, 4.16)):
        box(p, (x, y-.61, .10), (2.40, .50, .94), 'secondary', taper=.85)
        box(p, (x, y+.15, .09), (2.28, 1.04, .91), 'hair', corner=.21)
        box(p, (x, y+.73, .10), (2.52, .17, 1.04), 'skin', corner=.20)
        box(p, (x-.46, y+.15, .55), (.10, 1.03, .09), 'metal')


@asset('front_sunshade', 'Sawtooth Shade Front')
def shade(p):
    facade(p)
    for y in (1.3, 4.10):
        inset(p, 0, y, -.22, 3.48, 1.67, 'hair')
        for x in (-1.28, -.47, .34, 1.15):
            rod(p, (x, y-.77, -.05), (x+.32, y+.79, .51), .16, 'skin', 4)


@asset('rear_downpipes', 'Collector Stack Rear Wall')
def pipes(p):
    facade(p)
    for x, r in ((-.79, .20), (-.22, .10)):
        rod(p, (x, .18, .52), (x, 5.6, .52), r, 'hair', 8)
        for y in (.63, 3.43):
            box(p, (x, y, .24), (r*2.3, .15, .85), 'metal')
    for y in (1.4, 4.2):
        grille(p, .98, y, -.19, 1.22, .87, 3)


@asset('rear_access', 'Inspection Ladder Rear Wall')
def ladder(p):
    facade(p)
    for x in (-1.15, -.52):
        rod(p, (x, .18, .56), (x, 5.57, .56), .06, 'metal')
    for i in range(15):
        box(p, (-.835, .36+i*.35, .56), (.64, .058, .08), 'skin')
    for y in (1.33, 4.13):
        inset(p, .62, y, -.22, 1.51, 1.70, 'secondary')


def room(p, walls):
    slab(p, .12)
    for side in walls:
        # Shorten the side panels at closed corners.
        low = -1.78 if side in 'EW' and 'N' in walls else -2
        high = 1.78 if side in 'EW' and 'S' in walls else 2
        center = (low+high)/2
        for y, h, d, role in ((1.46, 2.68, .22, 'primary'),
                               (.38, .22, .12, 'secondary'),
                               (2.44, .12, .12, 'hair')):
            edge(p, side, center, y, d/2 if d == .22 else .26,
                 high-low if d == .22 else high-low-.36, h, d, role)


@asset('room_threshold', 'Pocket Door Bay')
def threshold(p):
    room(p, '')
    for x in (-1.48, 1.48):
        box(p, (x, 1.46, -1.83), (1.04, 2.68, .34), 'primary')
        inset(p, x, 1.50, -1.66, .77, 1.95, 'hair')
    box(p, (0, 2.59, -1.83), (1.92, .42, .34), 'secondary')
    box(p, (0, 2.56, -1.64), (.68, .09, .08), 'eye')


@asset('room_corner', 'Inside Room Corner')
def corner(p):
    room(p, 'NW')


@asset('room_exam', 'Clinic Examination Alcove')
def exam(p):
    room(p, 'NEW')
    box(p, (-.73, .56, -.92), (.58, .88, .76), 'secondary', taper=.76)
    box(p, (-.73, 1.06, -.71), (.87, .20, 1.70), 'skin', corner=.14)
    inset(p, .67, 1.72, -1.76, 1.28, .78, 'hair')
    box(p, (.67, 1.72, -1.68), (.39, .07, .06), 'eye')


@asset('room_counter', 'Ticket Window Bay')
def counter(p):
    room(p, 'N')
    for x in (-1.50, 1.50):
        box(p, (x, 1.46, -.76), (.28, 2.68, .34), 'secondary')
    box(p, (0, .68, -.76), (2.74, 1.12, .33), 'primary')
    box(p, (0, 1.23, -.58), (3.23, .14, .78), 'skin')
    box(p, (0, 2.55, -.76), (2.74, .50, .33), 'hair')


@asset('ceiling_coffer', 'Recessed Light Ceiling')
def ceiling(p):
    for side in 'NSWE':
        edge(p, side, 0, .14, .15, 4 if side in 'NS' else 3.4, .28, .30, 'primary')
    box(p, (0, .23, 0), (3.4, .10, 3.4), 'secondary')
    for x in (-1.09, 1.09):
        box(p, (x, .14, 0), (.19, .10, 2.83), 'hair')
        box(p, (x, .085, 0), (.08, .05, 2.59), 'accent')


@asset('ceiling_skylight', 'Open Monitor Skylight')
def skylight(p):
    for side in 'NSEW':
        edge(p, side, 0, .12, .44, 4 if side in 'NS' else 2.24, .24, .88, 'primary')
    for x in (-.91, 0, .91):
        box(p, (x, .31, 0), (.13, .22, 2.48), 'metal')


def corridor(p, openings, service):
    slab(p, .12)
    for side in 'NSEW':
        if side not in openings:
            edge(p, side, 0, 2.05, .12, 3.46, 3.86, .24, 'primary')
            if service:
                for h in (.80, 1.16, 3.21):
                    edge(p, side, 0, h, .31, 3.49, .16, .20, 'hair')
            else:
                edge(p, side, 0, 2.29, .26, 3.15, 1.14, .12, 'hair')
                edge(p, side, 0, 1.72, .31, 3.26, .13, .18, 'skin')
                edge(p, side, 0, .62, .25, 3.30, .90, .03, 'secondary')
                edge(p, side, 0, .20, .27, 3.30, .04, .05, 'eye')
                for along in (-.85, .85):
                    edge(p, side, along, 1.10, .265, .03, 1.10, .03, 'hair')
                for h in (3.33, 3.47):
                    edge(p, side, 0, h, .30, 3.30, .07, .07, 'metal')
            # Armour ribs split each wall into bays. A breaker box sits in one bay.
            for along in (-1.15, 0, 1.15):
                edge(p, side, along, 1.95, .30, .16, 3.50, .14, 'skin' if service else 'metal')
            edge(p, side, -.58, 1.45, .33, .44, .56, .14, 'accent')
            edge(p, side, -.58, 1.58, .405, .26, .06, .01, 'eye')
        edge(p, side, 0, 4.03, .15, 4 if side in 'NS' else 3.4, .34, .30, 'secondary')
    for x in (-1.83, 1.83):
        for z in (-1.83, 1.83):
            box(p, (x, 2.01, z), (.34, 3.78, .34), 'skin', taper=.85)
    if service:
        for x in (-.52, .52):
            rod(p, (x, 3.75, -2), (x, 3.75, 2), .14, 'hair', 8)
        box(p, (0, 3.79, 0), (1.56, .43, .68), 'primary', corner=.12)
    for x in (-1.18, 1.18):
        box(p, (x, 4.07, 0), (.17, .24, 3.4), 'metal')
        box(p, (x, 3.93, .23), (.09, .04, 1.17), 'accent')


def corridor_asset(key, label, openings, service=False):
    @asset(key, label)
    def build(p):
        corridor(p, openings, service)


corridor_asset('transit_hall', 'High Transit Hall', 'NS')
corridor_asset('transit_turn', 'High Transit Bend', 'SE')
corridor_asset('transit_concourse', 'High Transit Concourse', 'SEW')
corridor_asset('service_passage', 'Pipe Gallery Passage', 'NS', True)
corridor_asset('service_cross', 'Four-Way Maintenance Transfer', 'NSEW', True)
corridor_asset('service_terminus', 'Pipe Gallery End Bay', 'S', True)


def pavement(p, openings):
    # Synty Cyber City alley street plate: raised chamfered kerbs with glowing curb accent trims,
    # recessed slotted gutter drainage grates, expansion plate lines, and a central steam-vent manhole ring.
    slab(p, .12)
    for sx, side_x in ((-1, 'W'), (1, 'E')):
        for sz, side_z in ((-1, 'N'), (1, 'S')):
            x = openings.get(side_z, 0)/2
            z = openings.get(side_x, 0)/2
            outline = [(2, 2), (x, 2), (x, z+.28), (x+.28, z), (2, z)]
            rings = [[V(sx*u, y, sz*v) for u, v in outline] for y in (.12, .20)]
            p.loft(rings, 'primary', cap_start=True, cap_end=True)
            if x and z:
                edge(p, side_z, sx*(x+2)/2, .206, .28, (2-x)*.65,
                     .012, .14, 'secondary')
                # Glowing cyber-curb marker strip inset safely on top of the kerb (zero corner overhang).
                edge(p, side_z, sx*(x+2)/2, .206, .42, (2-x)*.46,
                     .008, .05, 'eye')
    # Recessed dark metal gutter drainage grates along road shoulders (keeps y <= 0.125m).
    for sx in (-1, 1):
        gx = sx * 1.18
        box(p, (gx, .122, 0), (.34, .006, 1.32), 'secondary', ao=-.18)
        for k in range(7):
            box(p, (gx, .125, -.54 + k * .18), (.26, .006, .045), 'metal', ao=-.08)
    # Central Synty 01.png dark cast-iron street steam-vent grate with recessed slotted bars & under-glow.
    box(p, (0, .122, 0), (.84, .005, .84), 'secondary', corner=.18, ao=-.24)
    for k in range(6):
        box(p, (0, .1255, -.25 + k * .10), (.62, .006, .036), 'secondary', ao=-.12)
    for sx in (-.34, .34):
        box(p, (sx, .126, 0), (.06, .006, .64), 'metal', ao=-.06)
    for sz in (-.34, .34):
        box(p, (0, .126, sz), (.68, .006, .06), 'metal', ao=-.06)
    for k in (-1, 1):
        box(p, (0, .1235, k * .15), (.48, .003, .016), 'eye', ao=.16)
    # Subtle expansion plate seam lines across the road slab.
    for z in (-1.40, 1.40):
        box(p, (0, .1215, z), (3.10, .003, .035), 'secondary', ao=-.15)


def street_asset(key, label, **ports):
    @asset(key, label)
    def build(p):
        pavement(p, ports)


street_asset('street_to_alley', 'Street to Narrow Alley', N=3.2, S=1.8)
street_asset('alley_elbow', 'Drain Lane Elbow', S=1.8, E=1.8)
street_asset('alley_fork', 'Three-Way Drain Lane', S=1.8, E=1.8, W=1.8)
street_asset('street_side_alley', 'Street with Side Alley', N=3.2, S=3.2, E=1.8)
street_asset('street_double_alley', 'Street with Opposed Alleys', N=3.2, S=3.2, W=1.8, E=1.8)


def guard(p, side):
    for pos in (-1.53, 0, 1.53):
        edge(p, side, pos, .79, .14, .10, 1.02, .13, 'metal')
    for y, h, role in ((.64, .23, 'primary'), (1.28, .10, 'hair')):
        edge(p, side, 0, y, .14, 3.71, h, .14, role)


def route_asset(key, label, rails):
    @asset(key, label)
    def build(p):
        slab(p, .28)
        for side in rails:
            guard(p, side)


route_asset('route_span', 'Upper Route Span', 'EW')
route_asset('route_corner', 'Upper Route Elbow', 'NW')
route_asset('route_tee', 'Upper Route Branch', 'N')
route_asset('route_lookout', 'Upper Route Lookout', 'NWE')


@asset('support_fork', 'Forked Concrete Pier')
def fork(p):
    box(p, (0, .14, 0), (1.80, .28, 1.64), 'secondary', corner=.18)
    box(p, (0, .38, 0), (1.04, .20, 1.04), 'accent', corner=.14)
    box(p, (0, .84, 0), (.87, 1.0, .87), 'primary', taper=.82, corner=.12)
    for s in (-1, 1):
        quad(p, (0, .86, s * .40), (s, 0, 0), Y, .40, .60, 'hair', ao=-.1)
        quad(p, (0, 1.10, s * .41), (s, 0, 0), Y, .26, .05, 'eye', ao=.2)
    for x in (-1.34, 1.34):
        rod(p, (0, 1.13, 0), (x, 2.19, 0), .36, 'skin', 4)
        rod(p, (0, 1.22, 0), (x * .96, 2.24, 0), .10, 'metal', 4)
    box(p, (0, 2.40, 0), (3.48, .24, .91), 'secondary', corner=.06)
    for s in (-1, 1):
        quad(p, (0, 2.40, s * .456), (s, 0, 0), Y, 3.20, .06, 'eye', ao=.2)


@asset('support_portal', 'Clearance Portal Pier')
def portal(p):
    # Synty Cyber City 01.png industrial overhead steel girder portal: chamfered armored pier plinths,
    # fluted H-beam side stanchions with pipe conduits & junction boxes, and an OPEN Warren steel truss
    # header with recessed neon edge strips so alley depth & skyscrapers read cleanly through the span.
    for x in (-1.64, 1.64):
        sx = 1 if x < 0 else -1
        # Stepped chamfered armored plinth with glowing accent collar.
        box(p, (x, .14, 0), (.70, .28, 1.20), 'secondary', corner=.08)
        box(p, (x, .32, 0), (.56, .10, .96), 'metal', corner=.06)
        for s in (-1, 1):
            quad(p, (x, .24, s * .602), (s, 0, 0), Y, .48, .05, 'eye', ao=.2)
        # Fluted H-beam industrial steel pier column (web + front/back flanges).
        box(p, (x, 1.28, 0), (.24, 1.84, .68), 'primary', corner=.04)
        for s in (-1, 1):
            box(p, (x, 1.28, s * .34), (.44, 1.84, .11), 'secondary', corner=.03)
            quad(p, (x, 1.32, s * .397), (s, 0, 0), Y, .24, 1.22, 'hair', ao=-.12)
            quad(p, (x, 1.78, s * .400), (s, 0, 0), Y, .18, .055, 'eye', ao=.22)
            quad(p, (x, .86, s * .400), (s, 0, 0), Y, .18, .045, 'accent', ao=.20)
        # Horizontal bolted collar ribs + inner electrical conduit pipe & junction box.
        for y in (.68, 1.34, 1.98):
            box(p, (x, y, 0), (.48, .07, .82), 'metal', corner=.02)
        rod(p, (x + sx * .18, .36, .18), (x + sx * .18, 2.22, .18), .028, 'metal', 5)
        rod(p, (x + sx * .18, .36, -.18), (x + sx * .18, 2.22, -.18), .022, 'secondary', 5)
        box(p, (x + sx * .20, 1.28, 0), (.10, .34, .24), 'secondary', corner=.02)
        quad(p, (x + sx * .252, 1.36, 0), (0, 0, -sx), Y, .14, .05, 'eye', ao=.22)
        # Bolted twin diagonal steel gusset struts inside the pier-to-truss corners.
        for sz in (-.26, .26):
            rod(p, (x + sx * .12, 1.72, sz), (x + sx * .58, 2.20, sz), .042, 'metal', 4)
    # OPEN Warren steel girder truss header (y = 2.18 .. 2.52) — preserves exact 2.52 m support height!
    box(p, (0, 2.47, 0), (3.94, .10, .96), 'secondary', corner=.04)
    box(p, (0, 2.21, 0), (3.62, .08, .88), 'metal', corner=.03)
    for s in (-1, 1):
        # Top & bottom steel truss chords with recessed glowing edge channels.
        quad(p, (0, 2.47, s * .482), (s, 0, 0), Y, 3.68, .045, 'eye', ao=.22)
        quad(p, (0, 2.21, s * .442), (s, 0, 0), Y, 3.40, .035, 'accent', ao=.20)
        # Open diagonal Warren cross-bracing struts across the front and rear truss faces.
        nodes = (-1.40, -1.00, -.60, -.20, .20, .60, 1.00, 1.40)
        for i in range(len(nodes) - 1):
            y0 = 2.22 if i % 2 == 0 else 2.46
            y1 = 2.46 if i % 2 == 0 else 2.22
            rod(p, (nodes[i], y0, s * .38), (nodes[i + 1], y1, s * .38), .028, 'metal', 4)
    # Transverse girder ribs and in-truss utility conduits (keeps >= 2.17m clear headroom under portal).
    for x in (-1.40, -.70, 0.0, .70, 1.40):
        box(p, (x, 2.34, 0), (.08, .26, .84), 'secondary')
    for sz in (-.14, .14):
        rod(p, (-1.64, 2.34, sz), (1.64, 2.34, sz), .024, 'hair', 5)


@asset('support_lattice', 'Cross-Braced Trestle')
def trestle(p):
    for x in (-1.38, 1.38):
        for z in (-1, 1):
            box(p, (x, 1.26, z), (.24, 2.52, .24), 'primary')
    for z in (-1, 1):
        for x in (-1.38, 1.38):
            rod(p, (x, .24, z), (-x, 2.29, z), .096, 'skin', 4)
        box(p, (0, 2.40, z), (3.48, .24, .51), 'secondary')


@asset('deck_trench', 'Cable Trench Deck')
def trench(p):
    for x in (-1.26, 1.26):
        box(p, (x, .14, 0), (1.48, .28, 4), 'primary')
    for i in range(10):
        box(p, (0, .22, -1.8+i*.4), (1.04, .12, .23), 'skin')
    for x in (-.24, .24):
        rod(p, (x, .09, -2), (x, .09, 2), .08, 'hair')


@asset('deck_hatch', 'Open Ladder Well Deck')
def hatch(p):
    for side in 'NSEW':
        edge(p, side, 0, .14, .57, 4 if side in 'NS' else 1.72, .28, 1.14, 'primary')
    for x in (-.94, .94):
        for z in (-.68, .68):
            rod(p, (x, .28, z), (x, 1.15, z), .065, 'metal')
        rod(p, (x, 1.15, -.68), (x, 1.15, .68), .065, 'hair')


@asset('deck_lift', 'Freight Lift Table')
def lift(p):
    slab(p, .18)
    for x in (-1.18, 1.18):
        for z in (-1.20, 1.20):
            rod(p, (x, .20, z), (x, .89, -z), .11, 'metal', 4)
    box(p, (0, .97, 0), (3.53, .24, 3.34), 'primary', corner=.26)
    for x in (-1.31, 1.31):
        box(p, (x, 1.10, 0), (.14, .02, 2.94), 'hair')


@asset('tower_split', 'Split Crown Signal Tower')
def split(p):
    box(p, (0, 3.0, 0), (5.4, 6.0, 4), 'secondary', corner=.48)
    window_grid(p, (0, 0, 2.0), X, 4.2, .8, 5.6, 4, 6, lit=((0, 1), (1, 4), (2, 2), (3, 5)))
    window_grid(p, (2.70, 0, 0), -Z, 3.0, .8, 5.6, 4, 4, lit=((1, 1), (3, 2)))
    window_grid(p, (0, 0, -2.0), -X, 4.2, .8, 5.6, 4, 6, lit=((0, 4), (1, 1), (2, 3), (3, 0)))
    window_grid(p, (-2.70, 0, 0), Z, 3.0, .8, 5.6, 4, 4, lit=((0, 2), (2, 1)))
    for x, h in ((-1.30, 4.0), (1.18, 3.0)):
        box(p, (x, 6.0+h/2, 0), (2.06, h, 3.28), 'primary', taper=.79)
    box(p, (-.16, 6.0+4.0+.37, 0), (1.14, .74, 1.62), 'hair')
    rod(p, (-.16, 10.74, 0), (-.16, 12.2, 0), .05, 'metal', 4)
    box(p, (-.16, 12.2, 0), (.16, .16, .16), 'accent')
    box(p, (1.18, 9.10, 0), (.90, .20, .90), 'metal')


@asset('tower_terrace', 'Cascade Terrace Block')
def terrace(p):
    tiers = ((0, 0, 7, 3.8), (-.68, 3.8, 5.2, 2.8), (-1.36, 6.6, 3.44, 2.6))
    for k, (x, bottom, w, h) in enumerate(tiers):
        box(p, (x, bottom+h/2, 0), (w, h, w*.72), 'primary', corner=.42)
        box(p, (x, bottom+h-.24, 0), (w+.15, .30, w*.72+.15), 'secondary', corner=.42)
        top = bottom+h-.40
        window_grid(p, (x, 0, w*.36), X, w-1.0, bottom+.45, top, max(1, round((top-bottom-.45)/1.2)),
                    max(2, round(w/.9)), lit=((0, k+1), (1, 2*k), (2, 3)))
    for x, z in ((1.9, .9), (2.4, -.8)):
        box(p, (x, 3.95+.25, z), (.70, .50, .60), 'metal')
    rod(p, (-1.36, 9.2, 0), (-1.36, 10.6, 0), .05, 'metal', 4)


@asset('tower_reservoir', 'Roof Reservoir Block')
def reservoir(p):
    box(p, (0, 3.6, 0), (4.88, 7.2, 4.88), 'secondary', corner=.58)
    # Window ribbons on all four faces and a recessed plant floor under the tank.
    for c, r, lit in (((0, 0, 2.44), X, ((0, 1), (1, 3), (2, 0), (3, 2))), ((2.44, 0, 0), -Z, ((0, 2), (2, 1), (3, 3))),
                      ((0, 0, -2.44), -X, ((1, 0), (2, 2), (3, 1))), ((-2.44, 0, 0), Z, ((0, 3), (1, 1), (3, 0)))):
        window_grid(p, c, r, 3.6, .8, 6.0, 4, 4, lit=lit)
    box(p, (0, 6.75, 0), (4.92, .35, 4.92), 'hair', corner=.58)
    spindle(p, 0, 0, [(1.45, 7.2), (2.72, 8.35), (2.72, 10.42),
                        (2.21, 10.75), (1.38, 10.98)], 'hair', 10)
    spindle(p, 0, 0, [(2.77, 9.84), (2.77, 10.09)], 'primary', 10)


def signboard(p):
    box(p, (0, .10, 0), (.98, .20, .76), 'secondary', corner=.09)
    box(p, (0, 1.32, 0), (.23, 2.32, .25), 'metal')
    box(p, (0, 2.92, 0), (1.74, 1.44, .24), 'secondary', corner=.09)


@asset('sign_first_aid', 'First Aid Cross')
def aid(p):
    signboard(p)
    for z in (-.14, .14):
        box(p, (0, 2.92, z), (.24, .99, .04), 'eye')
        for x in (-.31, .31):
            box(p, (x, 2.92, z), (.38, .24, .04), 'eye')


@asset('sign_transfer', 'Transfer Arrow')
def arrow(p):
    signboard(p)
    for z in (-.16, .16):
        box(p, (0, 2.92, z), (1.10, .19, .08), 'eye')
        for dy in (-.38, .38):
            rod(p, (.55, 2.92, z), (.11, 2.92+dy, z), .13, 'eye', 4)


@asset('sign_water', 'Water Point Beacon')
def water(p):
    spindle(p, 0, 0, [(.42, 0), (.32, .18), (.13, .22), (.13, 2.24)], 'primary')
    spindle(p, 0, 0, [(.18, 2.2), (.54, 2.52), (.57, 2.85), (.05, 3.76)], 'accent')
    spindle(p, 0, 0, [(.47, 2.44), (.55, 2.53)], 'metal')


@asset('lamp_lean', 'Cantilever Street Light')
def light(p):
    spindle(p, 0, 0, [(.40, 0), (.32, .23), (.21, .34)], 'secondary')
    rod(p, (0, .28, 0), (0, 3.1, -.28), .14, 'skin')
    rod(p, (0, 3.1, -.28), (0, 3.67, .92), .12, 'metal')
    box(p, (0, 3.61, 1.08), (.69, .24, .98), 'primary', corner=.11)
    box(p, (0, 3.46, 1.08), (.48, .09, .78), 'eye', corner=.09)


@asset('lamp_cage', 'Caged Passage Light')
def cage(p):
    spindle(p, 0, 0, [(.32, 0), (.32, .18), (.17, .33), (.16, 1.16)], 'primary')
    spindle(p, 0, 0, [(.16, 1.16), (.26, 1.29), (.20, 1.80)], 'accent')
    for x in (-.25, .25):
        rod(p, (x*.62, 1.13, 0), (x, 1.79, 0), .044, 'metal')
    spindle(p, 0, 0, [(.33, 1.77), (.33, 1.87), (.12, 2.02)], 'secondary')


@asset('vent_cowl', 'Mushroom Exhaust Cowl')
def cowl(p):
    box(p, (0, .08, 0), (1.46, .16, 1.46), 'secondary', corner=.12)
    spindle(p, 0, 0, [(.51, .16), (.51, .97), (.36, 1.07), (.36, 1.31)], 'skin')
    spindle(p, 0, 0, [(.79, 1.21), (.83, 1.36), (.43, 1.63)], 'primary')


@asset('vent_intake', 'Banked Air Intake')
def intake(p):
    box(p, (0, .70, 0), (1.75, 1.4, .54), 'primary', corner=.08)
    grille(p, 0, .74, .28, 1.47, 1.06, 5)
    box(p, (0, 1.43, .09), (1.90, .13, .72), 'skin')


@asset('trim_cable', 'Cable Tray Splice')
def splice(p):
    box(p, (0, .12, 0), (2, .24, .21), 'primary')
    for x in (-.74, .74):
        box(p, (x, .18, .04), (.15, .36, .32), 'skin')
    for y in (.11, .23):
        rod(p, (-1, y, .14), (1, y, .14), .046, 'hair')


@asset('trim_manifold', 'Branch Valve Manifold')
def manifold(p):
    box(p, (0, .54, 0), (1.84, 1.08, .18), 'secondary')
    rod(p, (-.98, .28, .25), (.98, .28, .25), .14, 'skin', 8)
    for x in (-.59, .38):
        rod(p, (x, .28, .25), (x, .94, .25), .10, 'hair')
        rod(p, (x, .71, .24), (x, .71, .58), .10, 'metal')
        rod(p, (x, .71, .53), (x, .71, .60), .22, 'accent', 8)


@asset('route_stair', 'Upper Route Stair Flight')
def stair(p):
    # Synty Cyber City 04.png illuminated cyber steps: 16 rises of 0.175 m with flush glowing blue/cyan
    # under-tread LED strips (strictly within [-1.21..1.21] x [-2..2] so snap origin never shifts!).
    for i in range(16):
        top = .175 * (i + 1)
        zc = 1.875 - i * .25
        box(p, (0, top - .0875, zc), (2.32, .175, .25), 'primary')
        # Flush glowing cyan riser LED strip (quad at zc + .1251 for i > 0, zc + .1249 for i == 0).
        rz = zc + (.1249 if i == 0 else .1256)
        quad(p, (0, top - .028, rz), X, Y, 2.12, .026, 'eye', ao=.24)
        if i % 2 == 0:
            quad(p, (0, top + .001, zc - .09), X, -Z, 2.04, .045, 'metal', ao=.06)
    # Closed armored stringer plates with glowing side kick strips.
    for s in (-1, 1):
        x = s * 1.17
        ids = [p.vert(V(x, 0, 2.0)), p.vert(V(x, 2.45, -2.0)), p.vert(V(x, 2.98, -2.0)), p.vert(V(x, .35, 2.0))]
        p.face(ids, 'secondary', toward=V(s, 0, 0))
        a, b = V(x + s * .003, .30, 1.90), V(x + s * .003, 2.82, -1.90)
        u = (b - a).normalized()
        w = V(s, 0, 0).cross(u).normalized() * .030
        p.face([p.vert(a - w), p.vert(b - w), p.vert(b + w), p.vert(a + w)], 'eye', ao=.22, toward=V(s, 0, 0))
    for x in (-1.10, 1.10):
        rod(p, (x, .10, 1.89), (x, 2.70, -1.88), .11, 'secondary', 4)
        for i in (0, 5, 10, 15):
            z = 1.875 - i * .25
            y = .175 * (i + 1)
            box(p, (x, y + .46, z), (.09, .92, .09), 'metal')
        # Upper top handrail + mid industrial safety rail.
        rod(p, (x, 1.095, 1.875), (x, 3.72, -1.875), .055, 'hair', 6)
        rod(p, (x, .68, 1.875), (x, 3.30, -1.875), .028, 'metal', 4)


@asset('room_server', 'Cold Storage Rack Bay')
def cold_store(p):
    room(p, 'NE')
    for x in (-.99, .45):
        box(p, (x, 1.21, -1.27), (1.18, 2.18, .88), 'secondary', corner=.09)
        for y in (.67, 1.22, 1.77):
            box(p, (x, y, -.82), (1.02, .43, .16), 'hair')
            box(p, (x-.30, y, -.73), (.22, .06, .04), 'accent')


@asset('trim_expansion', 'U-Bend Expansion Pipe')
def expansion(p):
    points = [(-1, .13, 0), (-.53, .13, 0), (-.43, .71, 0),
              (.43, .71, 0), (.53, .13, 0), (1, .13, 0)]
    p.tube([V(*point) for point in points], [.13]*6, 8, 'hair', up=Z, cap_start=True, cap_end=True)
    for x in (-.76, .76):
        box(p, (x, .16, -.04), (.13, .32, .38), 'metal')
