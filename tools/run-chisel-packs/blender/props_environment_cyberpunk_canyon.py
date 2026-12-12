"""Floodline street canyon: stacked walks, towers, overhead and grime kit, a vendor cart, and logo signs.

Units are metres, Y up. Fronts face +Z. The build moves each piece so that its bounding box is
centred on X and Z and its lowest point is at Y = 0. Each builder below keeps its box centred,
so a placement position is the footprint centre.

Street canyon.
- The gallery walk is 4 m along X and 3.2 m deep. Its back wall is at Z = -1.6 and its open
  front at Z = +1.6. The first walk deck is at Y = 2.80 and the second at Y = 5.60. Put units
  side by side at 4 m centres. Turn a unit by +pi/2 to face +X or by -pi/2 to face -X.
- The sky bridge is 11 m along X. Its floor top is at Y = 0.20 above the base. Put the base at
  Y = 5.40 to meet the second gallery deck.
- The sky lane gate is 8 m along X. Put it at Y = 9 or higher over a road.
- The portal gate is 9.2 m wide and 1.4 m deep. Its back is at Z = -0.70. Put the base on the
  elevated road deck (Y = 2.80) with the back on the face of the megastructure.

Overhead and grime. Wall pieces have a flat back at their minimum Z. Put the centre at the wall
face + depth / 2.
- The cable bundle spans X = -4 to +4 with its brackets 1.62 m above its base.
- The neon canopy has its back rail 0.98 m above its base.
- The holo banner hangs 0.30 to 1.10 m out from the wall.

Towers and backdrops stand on the street. The setback and angled towers fill 8 x 8 m. The backdrop
block is 8 m wide. Its front is at Z = +1 and a 5 m rear wing makes it 7 m deep.
"""

from math import cos, pi, sin

from mathutils import Matrix

from polykit import V, X, Y, Z
from props_cyber_district import box, rod, spindle
from props_environment_cyberpunk import quad, window_grid
from props_environment_cyberpunk_streets import face_strip, flat, outline_band, prism_mass
from props_environment_cyberpunk_holo import text
from props_environment_cyberpunk_structure import strip_rows


ENVIRONMENT_PROPS = []


def asset(key, label):
    def register(builder):
        builder.__name__ = 'prop_cyberpunk_env_' + key
        ENVIRONMENT_PROPS.append((builder, label))
        return builder
    return register


def front(p, x, y, z, width, height, role, ao=0.0):
    """A flat mark that faces +Z."""
    quad(p, (x, y, z), X, Y, width, height, role, ao=ao)


def side_mark(p, x, y, z, width, height, role, facing, ao=0.0):
    """A flat mark that faces +X (facing = 1) or -X (facing = -1)."""
    quad(p, (x, y, z), (0, 0, -facing), Y, width, height, role, ao=ao)


def down(p, x, y, z, width, depth, role, ao=0.0):
    """A flat mark that faces down."""
    quad(p, (x, y, z), X, Z, width, depth, role, ao=ao)


def disc(p, center, normal, radius, depth, role, sides=10, ao=0.0):
    """A thin round plate. Its flat back is at `center` and its face looks along `normal`."""
    n = V(*normal).normalized()
    helper = Y if abs(n.y) < .9 else Z
    u = helper.cross(n).normalized()
    v = n.cross(u)
    c = V(*center)
    ring0 = [c + (u * cos(2 * pi * i / sides) + v * sin(2 * pi * i / sides)) * radius for i in range(sides)]
    ring1 = [q + n * depth for q in ring0]
    p.loft([ring0, ring1], role, cap_start=True, cap_end=True, ao=ao)


def railing(p, x0, x1, y, z, height=1.0, glass='hair'):
    """A glazed guard along X with a top rail and a lit kick strip."""
    width = x1 - x0
    box(p, ((x0 + x1) / 2, y + height, z), (width, .06, .08), 'metal')
    box(p, ((x0 + x1) / 2, y + height * .52, z), (width, height * .88, .03), glass)
    box(p, ((x0 + x1) / 2, y + .04, z + .02), (width, .04, .05), 'eye', ao=.2)


def ac_unit(p, x, y, z, facing=1):
    """A wall air conditioner. Its back is on the wall at z; it faces +Z (facing=1)."""
    box(p, (x, y, z + facing * .22), (.80, .55, .44), 'metal')
    disc(p, (x - .12, y, z + facing * .44), (0, 0, facing), .19, .01, 'secondary', 8)
    if facing > 0:
        front(p, x + .26, y, z + .441, .16, .40, 'secondary')


# ---- Street canyon -------------------------------------------------------------------

@asset('canyon_gallery_walk', 'Stacked Gallery Walk')
def gallery_walk(p):
    # Synty Cyber City multi-tier noodle promenade: ribbed architectural wall paneling,
    # cluttered street-food counter with stools & lanterns, chamfered steel columns, and dense upper detailing.
    back, face = -1.6, -1.48
    # Ribbed back wall carrying ground shop, first floor rooms, and upper flats.
    box(p, (0, 4.32, back + .12), (4, 8.64, .24), 'primary')
    # Vertical structural steel pilasters and horizontal cornice ledges break up the flat wall mass.
    for x in (-1.94, -.04, 1.94):
        box(p, (x, 4.32, face + .04), (.12, 8.58, .08), 'secondary')
    for y in (2.68, 5.48, 8.54):
        box(p, (0, y, face + .06), (4.0, .14, .12), 'metal')
    # Ground shop: deeply framed illuminated window, corrugated half-shutter, steel door, and framed neon fascia.
    box(p, (-.55, 1.24, face + .04), (2.42, 1.66, .08), 'secondary')
    front(p, -.55, 1.24, face + .082, 2.26, 1.50, 'hair')
    front(p, -.55, 1.42, face + .086, 2.08, .88, 'eye', ao=.16)
    for k in range(3):
        box(p, (-.55, 1.72 + k * .11, face + .095), (2.30, .08, .04), 'metal' if k % 2 == 0 else 'secondary')
    box(p, (-.55, 1.66, face + .11), (2.34, .035, .04), 'accent')
    box(p, (1.35, 1.06, face + .04), (.98, 2.12, .08), 'secondary')
    front(p, 1.35, 1.06, face + .082, .82, 1.98, 'hair')
    box(p, (1.04, 1.02, face + .10), (.05, .26, .05), 'metal')
    box(p, (1.35, 2.20, face + .07), (.76, .09, .06), 'accent')
    # Backlit fascia sign box with chamfered trim.
    box(p, (-.18, 2.38, face + .12), (3.58, .32, .22), 'secondary', corner=.03)
    box(p, (-.18, 2.53, face + .14), (3.62, .035, .24), 'metal')
    text(p, 'OPEN', -.78, 2.38, face + .232, .20, 'accent', weight=.24)
    front(p, .76, 2.38, face + .232, .64, .14, 'eye', ao=.22)
    # Detailed street-food counter with recessed panels, foot-rail, glowing neon edge, bowls, condiments & stools.
    box(p, (-.55, .08, .55), (2.64, .16, .64), 'secondary')
    box(p, (-.55, .54, .55), (2.60, .86, .58), 'secondary', corner=.04)
    for cx in (-1.36, -.55, .26):
        box(p, (cx, .54, .85), (.72, .62, .03), 'primary')
        box(p, (cx, .54, .87), (.60, .48, .02), 'hair')
    box(p, (-.55, 1.02, .60), (2.82, .07, .82), 'metal', corner=.025)
    box(p, (-.55, .95, .96), (2.66, .035, .035), 'accent')
    rod(p, (-1.78, .18, .96), (.68, .18, .96), .02, 'metal', 5)
    # Properly scaled ramen bowls with broth & chopsticks, stacked bowls, condiment bottles, and steaming broth pot.
    for bx, role in ((-1.38, 'skin'), (-.86, 'accent'), (-.30, 'skin')):
        spindle(p, bx, .62, [(.055, 1.06), (.115, 1.125), (.12, 1.145)], role, 8)
        spindle(p, bx, .62, [(.10, 1.138), (.005, 1.14)], 'eye', 6)
        rod(p, (bx - .11, 1.16, .58), (bx + .11, 1.14, .66), .007, 'metal', 3)
    for k in range(3):
        spindle(p, .16, .54, [(.05, 1.06 + k * .045), (.105, 1.105 + k * .045)], 'skin', 6)
    for dx, role in ((.44, 'accent'), (.54, 'eye'), (.64, 'skin')):
        spindle(p, dx, .52, [(.028, 1.06), (.03, 1.18), (.014, 1.22)], role, 6)
    spindle(p, -1.66, .48, [(.14, 1.06), (.15, 1.26), (.12, 1.30)], 'metal', 8)
    rod(p, (-1.62, 1.22, .48), (-1.54, 1.48, .42), .01, 'metal', 4)
    # Three detailed bar stools with circular footrest rings and low backrests.
    for x in (-1.34, -.55, .24):
        spindle(p, x, 1.24, [(.17, 0), (.17, .03), (.035, .06), (.035, .64)], 'metal', 6)
        spindle(p, x, 1.24, [(.14, .22), (.14, .25)], 'metal', 6)
        spindle(p, x, 1.24, [(.17, .64), (.18, .72)], 'accent', 6)
        box(p, (x, .84, 1.39), (.24, .14, .035), 'secondary', corner=.015)
    # First walk deck on chamfered armored steel columns with diagonal gussets and hanging paper lanterns.
    box(p, (0, 2.70, 0), (4, .20, 3.20), 'secondary')
    box(p, (0, 2.72, 1.60), (4.0, .14, .06), 'metal')
    box(p, (0, 2.66, 1.635), (3.80, .04, .02), 'accent')
    down(p, 0, 2.599, .55, 3.60, .12, 'eye', ao=.2)
    for x in (-1.84, 1.84):
        box(p, (x, .16, 1.42), (.32, .32, .32), 'secondary', corner=.04)
        box(p, (x, .36, 1.42), (.26, .08, .26), 'accent', corner=.03)
        box(p, (x, 1.46, 1.42), (.20, 2.28, .20), 'metal', corner=.03)
        box(p, (x, 1.56, 1.525), (.05, 1.60, .02), 'accent')
        sx = 1 if x < 0 else -1
        rod(p, (x, 2.04, 1.42), (x + sx * .44, 2.58, 1.42), .035, 'metal', 4)
    # Three warm ribbed paper lanterns hanging under the first deck fascia.
    for lx in (-1.15, 0.0, 1.15):
        rod(p, (lx, 2.59, 1.22), (lx, 2.40, 1.22), .008, 'metal', 4)
        spindle(p, lx, 1.22, [(.04, 2.04), (.13, 2.14), (.13, 2.28), (.04, 2.40)], 'eye', 8)
        spindle(p, lx, 1.22, [(.05, 2.00), (.05, 2.04)], 'secondary', 6)
    railing(p, -2, 2, 2.80, 1.50)
    # First floor rooms: chamfered window hoods, mullioned panes, door, and louvered AC unit with pipe.
    for wx, ww in ((-1.05, 1.44), (.45, 1.04)):
        box(p, (wx, 4.10, face + .04), (ww + .12, 1.22, .08), 'secondary')
        front(p, wx, 4.10, face + .082, ww, 1.10, 'hair')
        box(p, (wx, 4.74, face + .18), (ww + .18, .07, .32), 'metal')
    front(p, -1.05, 4.05, face + .086, .62, .72, 'eye', ao=.16)
    box(p, (1.45, 3.85, face + .04), (.88, 2.04, .08), 'secondary')
    front(p, 1.45, 3.85, face + .082, .76, 1.94, 'hair')
    front(p, 1.45, 4.92, face + .082, .62, .07, 'accent', ao=.22)
    ac_unit(p, .42, 5.06, face)
    rod(p, (.82, 5.06, face + .18), (.82, 4.45, face + .18), .022, 'metal', 4)
    # Framed neon blade sign cantilevered on steel brackets between decks.
    for y in (3.45, 4.95):
        rod(p, (1.93, y, .65), (1.93, y, 1.10), .025, 'metal', 4)
    box(p, (1.93, 4.20, 1.10), (.14, 2.04, .74), 'secondary', corner=.03)
    for side in (-1, 1):
        for i, (y, w) in enumerate(((4.85, .48), (4.40, .32), (3.95, .48), (3.50, .38))):
            side_mark(p, 1.93 + side * .072, y, 1.10, w, .24, 'accent' if i % 2 else 'eye', side, ao=.2)
    # Second walk deck on gusseted steel brackets.
    box(p, (0, 5.50, -.68), (4, .18, 1.84), 'secondary')
    box(p, (0, 5.50, .24), (4.0, .12, .05), 'metal')
    down(p, 0, 5.409, -.40, 3.60, .10, 'accent', ao=.2)
    for x in (-1.62, 0.0, 1.62):
        rod(p, (x, 4.40, face + .04), (x, 5.41, .14), .055, 'metal', 4)
    railing(p, -2, 2, 5.59, .20, .95)
    # Upper flats: framed ribbon window, lit panes, cantilevered steel awning, AC unit, roof parapet & pipes.
    box(p, (-.20, 7.05, face + .04), (3.32, 1.12, .08), 'secondary')
    front(p, -.20, 7.05, face + .082, 3.20, 1.0, 'hair')
    for x, role in ((-1.30, 'eye'), (.40, 'skin'), (1.05, 'eye')):
        front(p, x, 7.05, face + .086, .55, .60, role, ao=.15)
    box(p, (-1.0, 7.95, face + .30), (1.28, .08, .58), 'metal')
    ac_unit(p, 1.30, 8.0, face)
    box(p, (0, 8.75, back + .20), (4.04, .22, .40), 'secondary', corner=.04)
    for x in (-1.90, -1.76):
        rod(p, (x, 0, face + .07), (x, 8.62, face + .07), .038, 'metal', 5)
        for y in (1.5, 3.8, 6.2):
            box(p, (x, y, face + .07), (.11, .07, .10), 'secondary')


@asset('canyon_sky_bridge', 'Glazed Canyon Sky Bridge')
def sky_bridge(p):
    L = 11.0
    box(p, (0, .10, 0), (L, .20, 2.40), 'secondary')
    down(p, 0, -.001, 0, L - .4, .20, 'eye', ao=.2)
    for side in (-1, 1):
        box(p, (0, .45, side * 1.17), (L, .50, .06), 'primary')
        box(p, (0, 1.45, side * 1.18), (L, 1.50, .03), 'hair')
        box(p, (0, .72, side * 1.20), (L, .04, .04), 'eye', ao=.2)
    # Portal ribs carry the roof. The middle rib holds a hanging sign.
    for x in (-5.2, -2.6, 0, 2.6, 5.2):
        for z in (-1.20, 1.20):
            box(p, (x, 1.30, z), (.14, 2.20, .14), 'metal')
    box(p, (0, 2.46, 0), (L + .20, .12, 2.70), 'primary')
    for z in (-1.33, 1.33):
        box(p, (0, 2.40, z), (L + .2, .05, .05), 'accent', ao=.2)
    for side in (-1, 1):
        box(p, (0, 3.10, side * 1.36), (2.80, .80, .08), 'secondary')
        for x, w in ((-.90, .70), (-.10, .40), (.70, .80)):
            quad(p, (side * x, 3.10, side * 1.401), (side, 0, 0), Y, w, .36, 'skin' if x < 0 else 'eye', ao=.2)
    rod(p, (-1.0, 2.52, 1.36), (-1.0, 2.70, 1.36), .03, 'metal', 4)
    rod(p, (1.0, 2.52, -1.36), (1.0, 2.70, -1.36), .03, 'metal', 4)


@asset('canyon_sky_lane', 'Sky Lane Traffic Gate')
def sky_lane(p):
    # Two lit guide rails mark a flying lane. A hoop gate with chevrons stands at its middle.
    for z in (-1.4, 1.4):
        box(p, (0, 1.60, z), (8.0, .08, .10), 'eye', ao=.2)
        for x in (-3.6, -1.2, 1.2, 3.6):
            box(p, (x, 1.60, z), (.40, .14, .16), 'metal')
    for z in (-1.75, 1.75):
        box(p, (0, 1.60, z), (.24, 3.20, .24), 'secondary')
        box(p, (0, 1.60, z * 1.03), (.08, 2.80, .04), 'accent', ao=.2)
    box(p, (0, 3.20, 0), (.24, .24, 3.74), 'secondary')
    box(p, (0, .01, 0), (.24, .02, 3.74), 'secondary')
    for side in (-1, 1):
        for i, y in enumerate((2.70, 2.25)):
            a, b = V(side * .13, y, -.6), V(side * .13, y - .30, 0)
            c = V(side * .13, y, .6)
            for s, e in ((a, b), (b, c)):
                w = V(0, 1, 0) * .06
                ids = [p.vert(s - w), p.vert(e - w), p.vert(e + w), p.vert(s + w)]
                p.face(ids, 'eye' if i == 0 else 'accent', ao=.2, toward=V(side, 0, 0))
    box(p, (0, 3.48, 0), (.20, .32, .90), 'metal')
    box(p, (0, 3.48, 0), (.22, .14, .70), 'skin', ao=.2)


def _build_portal_gate(p, open_throat=False, marquee='FLOODLINE'):
    # Synty Cyber City megastructure checkpoint gantry: stepped chamfered armored pylons,
    # diagonal steel buttresses, hooded signal stacks, ribbed overhead truss crest, and nested neon throat.
    H = 5.40
    for side in (-1, 1):
        x = side * 4.20
        box(p, (x, .24, 0), (1.02, .48, 1.56), 'secondary', corner=.08)
        box(p, (x, H / 2, 0), (.84, H, 1.40), 'primary', corner=.06)
        box(p, (x + side * .30, H * .42, .08), (.42, H * .82, 1.22), 'secondary', corner=.05)
        # Horizontal armored flange ribs and vertical conduit pipes on outer pylon faces.
        for y in (1.35, 2.55, 3.75, 4.65):
            box(p, (x, y, 0), (.92, .12, 1.48), 'metal', corner=.03)
        for dz in (-.32, .32):
            rod(p, (x + side * .48, .40, dz), (x + side * .48, H - .40, dz), .045, 'metal', 5)
        # Diagonal inner buttress strut bracing the gantry header.
        rod(p, (x - side * .34, 3.55, .42), (x - side * 1.18, 4.55, .42), .065, 'metal', 4)
        box(p, (x - side * .43, 2.20, .40), (.045, 3.60, .10), 'eye', ao=.2)
        box(p, (x - side * .43, 2.20, -.30), (.045, 3.60, .10), 'eye', ao=.2)
        # Hazard bands wrapping pylon foot.
        for k in range(3):
            front(p, x, .26 + k * .28, .705, .82, .13, 'skin' if k % 2 else 'accent', ao=.12)
        # Hooded stacked lane signal housings facing approach.
        for k, role in enumerate(('accent', 'eye', 'accent')):
            sy = 4.02 - k * .36
            box(p, (x - side * .10, sy, .78), (.34, .30, .16), 'secondary', corner=.03)
            box(p, (x - side * .10, sy + .14, .88), (.36, .04, .14), 'metal')
            front(p, x - side * .10, sy, .862, .20, .16, role, ao=.25)
    # Chamfered armored header gantry with recessed marquee and upper rib crest.
    box(p, (0, H - .46, .04), (9.24, .92, 1.32), 'primary', corner=.06)
    box(p, (0, H - .94, .04), (8.90, .08, 1.24), 'metal')
    for x in (-3.6, -2.4, -1.2, 0.0, 1.2, 2.4, 3.6):
        box(p, (x, H - .46, .66), (.10, .86, .12), 'secondary')
    box(p, (0, H - .46, .71), (7.28, .58, .05), 'hair')
    if marquee:
        text(p, marquee, 0, H - .46, .740, .30, 'eye', weight=.22)
    for x in (-3.18, 3.18):
        box(p, (x, H - .46, .725), (.46, .30, .05), 'secondary')
        front(p, x, H - .46, .752, .38, .22, 'accent', ao=.25)
    box(p, (0, H - .02, .70), (9.24, .06, .06), 'eye', ao=.2)
    # Slim industrial truss crest along the top lip of the gantry (keeps height <= 5.41m!).
    for x in (-3.4, -1.7, 0.0, 1.7, 3.4):
        box(p, (x, H - .04, -.20), (.24, .08, .92), 'metal')
    # Dual gimbal surveillance cameras and armored floodlights under header.
    for x in (-3.15, 3.15):
        box(p, (x, H - 1.06, .52), (.22, .20, .42), 'metal', corner=.03)
        box(p, (x, H - 1.06, .74), (.16, .14, .04), 'secondary')
        front(p, x, H - 1.06, .762, .10, .10, 'eye', ao=.25)
    for x in (-1.6, 0.0, 1.6):
        box(p, (x, H - 1.02, .56), (.56, .10, .20), 'secondary')
        down(p, x, H - 1.072, .56, .46, .12, 'eye', ao=.25)
    # Ribbed tunnel walls and nested lit frames stepping back into the megastructure throat.
    for side in (-1, 1):
        side_mark(p, side * 3.79, 2.45, -.10, 1.20, 4.10, 'hair', -side)
    for z in (-.50, .10):
        box(p, (0, H - .96, z), (7.60, .14, .16), 'metal')
        down(p, 0, H - 1.031, z + .25, 7.0, .06, 'eye', ao=.2)
    for k in range(3):
        z, hw, top = .28 - k * .33, 3.62 - k * .46, 4.40 - k * .36
        for side in (-1, 1):
            box(p, (side * (hw - .12), top / 2, z), (.24, top, .14), 'primary', corner=.03)
            box(p, (side * (hw - .25), top / 2, z + .075), (.035, top - .3, .025), 'eye', ao=.2)
        box(p, (0, top - .12, z), (2 * hw, .24, .14), 'primary', corner=.03)
        box(p, (0, top - .25, z + .075), (2 * hw - .5, .035, .025), 'eye', ao=.2)
    if not open_throat:
        front(p, 0, 1.70, -.68, 4.40, 3.40, 'secondary', ao=-.15)
        front(p, 0, 2.70, -.675, 2.6, .22, 'eye', ao=.25)
        for x in (-.9, .9):
            front(p, x, .55, -.675, .30, .14, 'skin', ao=.25)
    # Raised boom barriers on armored control pedestals.
    for side in (-1, 1):
        start = V(side * 3.35, 1.10, .55)
        end = start + V(-side * .80, 2.60, 0)
        rod(p, start, end, .05, 'skin', 5)
        box(p, (side * 3.35, .55, .55), (.34, 1.10, .34), 'secondary', corner=.04)
        front(p, side * 3.35, .86, .722, .18, .12, 'accent', ao=.2)


@asset('canyon_portal_gate', 'Megastructure Portal Gate')
def portal_gate(p):
    _build_portal_gate(p, open_throat=False, marquee='FLOODLINE')


@asset('canyon_portal_gate_open', 'Open Expressway Tunnel Portal')
def portal_gate_open(p):
    _build_portal_gate(p, open_throat=True, marquee=None)


@asset('harbor_water_strip', 'Neon Harbor Water Strip')
def harbor_water_strip(p):
    # Low-poly dark cyberpunk harbor water tile (12 x 18 m, 0.105 m high) with organic staggered
    # wave facets and broken non-repeating neon city-reflection glints across the bay.
    box(p, (0, .042, 0), (12.0, .084, 18.0), 'secondary')
    # Staggered, overlapping low-poly water swell patches in varying dark marine tones (no rigid bars).
    for cx, cz, w, d, dy, role in (
        (-2.8, -6.4, 5.8, 3.4, .088, 'primary'),
        (3.1, -5.2, 5.2, 4.1, .090, 'hair'),
        (-3.6, -1.6, 4.6, 4.2, .091, 'hair'),
        (1.6, -0.4, 6.4, 3.8, .089, 'primary'),
        (-1.4, 3.6, 7.0, 3.5, .090, 'primary'),
        (3.4, 5.4, 4.8, 4.2, .091, 'hair'),
        (-3.5, 7.2, 4.6, 2.8, .088, 'metal'),
    ):
        box(p, (cx, dy, cz), (w, .014, d), role)
    # Broken, varied water-shimmer glints (short scattered ripples catching harbor signage & skyline).
    for cx, cz, w, d, role in (
        (-4.1, -7.1, 1.35, .14, 'eye'),
        (-1.8, -6.2, 0.90, .12, 'eye'),
        (2.6, -5.6, 1.65, .13, 'accent'),
        (4.3, -4.4, 0.75, .11, 'eye'),
        (-2.9, -2.5, 1.80, .15, 'eye'),
        (0.6, -1.7, 1.10, .12, 'accent'),
        (3.5, -0.3, 1.45, .14, 'skin'),
        (-4.2, 1.4, 1.25, .13, 'eye'),
        (-0.8, 2.8, 2.10, .14, 'eye'),
        (2.8, 3.7, 0.95, .12, 'accent'),
        (-2.4, 5.6, 1.55, .14, 'skin'),
        (1.4, 6.9, 1.85, .13, 'eye'),
        (4.2, 7.6, 0.85, .11, 'accent'),
    ):
        box(p, (cx, .101, cz), (w, .008, d), role, ao=.16)


@asset('canyon_cable_bundle', 'Sagging Cable Bundle')
def cable_bundle(p):
    half, top = 4.0, 1.62
    for x in (-half, half):
        box(p, (x * .995, top, 0), (.04, .26, .70), 'metal')
    cables = ((-.26, top + .04, .70, 'hair'), (-.10, top - .02, .92, 'secondary'), (.08, top + .05, .55, 'primary'),
              (.24, top - .04, .80, 'hair'))
    for z, y, sag, role in cables:
        points = [V(-half + 2 * half * i / 6, y - sag * sin(pi * i / 6), z) for i in range(7)]
        p.tube(points, [.024] * 7, 4, role, up=Z)
    # A junction box rides the bundle. Lit tags and a lantern hang from it.
    sag_y = top - .02 - .92
    box(p, (-1.30, sag_y + .30, -.05), (.30, .22, .40), 'metal')
    for x, role in ((-2.6, 'accent'), (1.4, 'eye'), (2.8, 'accent')):
        y = top - .02 - .92 * sin(pi * (x + half) / (2 * half))
        rod(p, (x, y, -.10), (x, y - .22, -.10), .008, 'metal', 4)
        spindle(p, x, -.10, [(.04, y - .22), (.12, y - .34), (.11, y - .50), (.04, y - .58)], role, 6)
    y = sag_y
    rod(p, (0, y, -.10), (0, y - .30, -.10), .008, 'metal', 4)
    box(p, (0, y - .40 - .14, -.10), (.60, .28, .04), 'secondary')
    front(p, 0, y - .54, -.079, .46, .12, 'eye', ao=.2)
    quad(p, (0, y - .54, -.121), -X, Y, .46, .12, 'accent', ao=.2)


@asset('canyon_holo_banner', 'Swallowtail Holo Banner')
def holo_banner(p):
    # Two brackets hold a blade banner out from the wall. Its glyphs read on both faces.
    for y in (.55, 2.95):
        rod(p, (0, y + .55, 0), (0, y + .55, 1.10), .03, 'metal', 4)
    rod(p, (0, 3.60, .10), (0, 3.60, 1.05), .05, 'secondary', 4)
    outline = [V(0, 3.50, .30), V(0, 3.50, 1.10), V(0, .60, 1.10), V(0, 0, .90), V(0, .60, .70), V(0, 0, .50),
               V(0, .60, .30)]
    # The swallowtail is concave, so build it from convex pieces.
    for poly in ((outline[0], outline[1], outline[2], outline[6]), (outline[2], outline[3], outline[4]),
                 (outline[4], outline[5], outline[6]), (outline[2], outline[4], outline[6])):
        for side in (-1, 1):
            ids = [p.vert(q + X * (side * .03)) for q in (poly if side > 0 else poly[::-1])]
            p.face(ids, 'hair', toward=V(side, 0, 0))
    box(p, (0, 2.05, .30), (.06, 2.90, .03), 'eye', ao=.2)
    box(p, (0, 2.05, 1.10), (.06, 2.90, .03), 'eye', ao=.2)
    box(p, (0, 3.50, .70), (.06, .04, .80), 'eye', ao=.2)
    for side in (-1, 1):
        x = side * .035
        disc(p, (x, 3.0, .70), (side, 0, 0), .26, .005, 'accent', 8, ao=.2)
        disc(p, (x + side * .005, 3.0, .70), (side, 0, 0), .12, .005, 'skin', 6, ao=.2)
        for i, (y, w, dz) in enumerate(((2.45, .50, 0), (2.10, .30, -.08), (1.80, .50, 0), (1.45, .22, .10),
                                        (1.15, .44, 0))):
            side_mark(p, x, y, .70 + dz, w, .14 if i % 2 == 0 else .20, 'eye' if i % 2 == 0 else 'accent', side,
                      ao=.2)


@asset('canyon_neon_canopy', 'Holo Strip Canopy')
def neon_canopy(p):
    W, rail = 4.0, .98
    box(p, (0, rail, .05), (W, .14, .10), 'metal')
    # Arms tilt the canopy down and out from the wall.
    tip_y, tip_z = rail - .42, 1.40
    for x in (-1.90, 0, 1.90):
        rod(p, (x, rail, .10), (x, tip_y, tip_z), .03, 'metal', 4)
        rod(p, (x, rail + .55, .02), (x, tip_y + .04, tip_z - .10), .015, 'metal', 4)
    box(p, (0, tip_y, tip_z), (W, .06, .08), 'eye', ao=.2)
    # Striped panels alternate two lit colours.
    n = 6
    for i in range(n):
        x0, x1 = -W / 2 + W * i / n + .02, -W / 2 + W * (i + 1) / n - .02
        role = 'accent' if i % 2 else 'hair'
        p.loft([[V(x0, rail + .02, .12), V(x1, rail + .02, .12)], [V(x0, tip_y + .03, tip_z), V(x1, tip_y + .03, tip_z)]],
               role, closed=False, two_sided=True, thickness=.006)
    # A fringe of light bars hangs from the front edge.
    for i in range(7):
        x = -1.80 + .60 * i
        box(p, (x, tip_y - .30, tip_z), (.05, .52, .05), 'skin' if i % 2 else 'eye', ao=.2)


@asset('canyon_steam_vent', 'Street Steam Vent')
def steam_vent(p):
    box(p, (0, .04, 0), (1.10, .08, .80), 'secondary')
    for x in (-.36, -.18, 0, .18, .36):
        box(p, (x, .085, 0), (.08, .01, .70), 'metal')
    # A short stack with a cowl stands at one end.
    spindle(p, .70, -.10, [(.16, 0), (.16, .90), (.24, .96), (.24, 1.06), (.10, 1.12)], 'metal', 6)
    spindle(p, .70, -.10, [(.17, .40), (.17, .48)], 'accent', 6)
    # A drain valve on the stack. It also keeps the footprint of the round-9 vent.
    box(p, (.99, .60, -.10), (.18, .10, .10), 'accent')
    # Tapered wisps rise from the grate and the stack. Each wisp is a thin twisted ribbon of
    # light (eye) with a paler core (skin), so it reads as lit steam, not as solid balls.
    wisps = (((-.30, .05), 1.55, .20, 0.0), ((.05, -.05), 1.90, .24, 1.6), ((.32, .10), 1.35, .17, 3.1),
             ((.70, -.10), .90, .13, 4.4))
    for (x0, z0), height, width, phase in wisps:
        base = 1.12 if x0 > .6 else .09
        pts, half = [], []
        for i in range(6):
            t = i / 5
            a = phase + t * 2.4
            pts.append(V(x0 + .10 * sin(a) + .10 * t, base + t * height, z0 + .08 * cos(a)))
            half.append(width * (.35 + .65 * sin(pi * min(1.0, .2 + t * .9))) * (1 - .55 * t))
        for k, role in ((0, 'eye'), (1, 'skin')):
            turn = phase + k * pi / 2
            u = V(cos(turn), 0, sin(turn))
            scale = 1.0 if k == 0 else .55
            left = [q - u * (h * scale) for q, h in zip(pts, half)]
            right = [q + u * (h * scale) for q, h in zip(pts, half)]
            p.loft([left, right], role, closed=False, two_sided=True, thickness=.006, ao=.15 if k else .05)


@asset('canyon_wall_conduit', 'Pipe and Conduit Wall Run')
def wall_conduit(p):
    # Brackets hold two long pipes. Conduits drop to boxes, a meter, and a fan unit.
    for x in (-1.80, -.60, .60, 1.80):
        box(p, (x, 2.55, .12), (.08, .40, .24), 'secondary')
    p.tube([V(-2.0, 2.68, .16), V(2.0, 2.68, .16)], [.09, .09], 6, 'metal', cap_start=True, cap_end=True)
    p.tube([V(-2.0, 2.42, .12), V(1.20, 2.42, .12), V(1.50, 2.12, .12), V(1.50, .20, .12)], [.06] * 4, 5, 'primary',
           up=Z, cap_start=True, cap_end=True)
    box(p, (1.50, .20, .12), (.22, .14, .22), 'metal')
    for x in (-1.40, -1.30):
        rod(p, (x, 2.42, .05), (x, .90, .05), .025, 'metal', 4)
    box(p, (-1.35, .80, .09), (.46, .56, .18), 'secondary')
    front(p, -1.35, .88, .181, .30, .14, 'eye', ao=.2)
    front(p, -1.35, .66, .181, .12, .12, 'accent', ao=.2)
    box(p, (-.30, 1.55, .08), (.40, .50, .16), 'metal')
    front(p, -.30, 1.62, .161, .22, .10, 'accent', ao=.2)
    rod(p, (-.30, 1.80, .06), (-.30, 2.42, .06), .02, 'metal', 4)
    box(p, (.55, .95, .20), (.90, .70, .40), 'metal')
    disc(p, (.40, .95, .40), (0, 0, 1), .26, .01, 'secondary', 8)
    for x in (.84, .92):
        front(p, x, .95, .401, .04, .54, 'secondary')
    p.tube([V(-.80, 2.42, .14), V(-.62, 1.90, .26), V(-.20, 1.80, .26), V(0, 2.10, .14)], [.02] * 4, 4, 'hair',
           up=Z)
    for x in (-1.90, 1.90):
        rod(p, (x, 0, .04), (x, 3.10, .04), .03, 'secondary', 4)


@asset('canyon_ac_cluster', 'Wall Air Conditioner Cluster')
def ac_cluster(p):
    # Synty Cyber City wall HVAC bank: dark steel mounting brackets, chamfered louvered condenser housings,
    # fan guard rings with cross-bars, copper/steel refrigerant conduits, and glowing status LEDs.
    box(p, (0, 1.30, .02), (1.92, .07, .05), 'secondary')
    box(p, (0, .40, .02), (1.92, .07, .05), 'secondary')
    for x in (-.88, .88):
        box(p, (x, .90, .02), (.07, 1.82, .05), 'secondary')
    for x, y in ((-.46, .72), (.48, .72), (0, 1.56)):
        # L-brackets cradling each condenser unit.
        for dx in (-.32, .32):
            box(p, (x + dx, y - .30, .24), (.05, .05, .44), 'secondary')
            rod(p, (x + dx, y - .46, .04), (x + dx, y - .30, .40), .02, 'metal', 4)
        box(p, (x, y, .26), (.82, .56, .44), 'primary', corner=.03)
        box(p, (x, y + .285, .26), (.86, .035, .48), 'secondary', corner=.02)
        # Recessed fan shroud with octagonal guard ring & cross-blades.
        disc(p, (x - .13, y, .482), (0, 0, 1), .20, .012, 'secondary', 8)
        disc(p, (x - .13, y, .494), (0, 0, 1), .14, .01, 'hair', 8)
        box(p, (x - .13, y, .502), (.36, .022, .014), 'metal')
        box(p, (x - .13, y, .502), (.022, .36, .014), 'metal')
        # Louvered side exhaust vents + glowing status indicator LED.
        for k in range(5):
            box(p, (x + .26, y - .15 + k * .075, .488), (.18, .024, .022), 'secondary')
        front(p, x + .26, y + .22, .486, .09, .04, 'eye', ao=.25)
    # Bundled drip & refrigerant conduit pipes descending to the wall base.
    for x in (-.72, -.62, .70):
        rod(p, (x, 1.54 if x < -.65 else .52, .12), (x, 0, .12), .02, 'metal', 4)


@asset('canyon_bollards', 'Lit Bollard Row')
def bollards(p):
    for x in (-1.2, 0, 1.2):
        spindle(p, x, 0, [(.14, 0), (.12, .10), (.11, .78), (.13, .84), (.06, .92)], 'secondary', 6)
        spindle(p, x, 0, [(.121, .58), (.121, .68)], 'eye', 6)
    for x in (-.6, .6):
        p.tube([V(x - .58, .66, 0), V(x, .46, 0), V(x + .58, .66, 0)], [.012] * 3, 3, 'metal', up=Z)


@asset('canyon_litter_drift', 'Kerb Litter Drift')
def litter(p):
    # Two bin bags, a broken crate, flattened cardboard, cans, cups, and wet flyers.
    for x, z, r, h in ((-.62, .05, .30, .50), (-.25, -.15, .26, .40)):
        spindle(p, x, z, [(r * .60, 0), (r, h * .30), (r * .90, h * .70), (r * .30, h * .92), (.04, h)], 'hair', 6)
        spindle(p, x, z, [(.05, h), (.02, h + .08)], 'secondary', 4)
    box(p, (.30, .16, -.10), (.50, .32, .40), 'skin', right=V(cos(.3), 0, sin(.3)))
    box(p, (.30, .33, -.10), (.46, .02, .36), 'primary', right=V(cos(.3), 0, sin(.3)))
    box(p, (.55, .015, .32), (.70, .03, .46), 'primary', right=V(cos(-.4), 0, sin(-.4)))
    for x, z, role in ((.05, .35, 'accent'), (.85, -.05, 'eye'), (-.95, -.25, 'accent')):
        p.tube([V(x, .035, z), V(x + .10, .035, z + .06)], [.035, .035], 5, role, cap_start=True, cap_end=True)
    for x, z in ((-.05, -.40), (.95, .30)):
        spindle(p, x, z, [(.035, 0), (.05, .12), (.052, .13)], 'skin', 5)
    for x, z, a, role in ((-.40, .40, .4, 'skin'), (.15, .10, -.6, 'accent'), (.70, -.45, 1.0, 'eye')):
        r, f = V(cos(a), 0, sin(a)) * .12, V(-sin(a), 0, cos(a)) * .16
        c = V(x, .004, z)
        flat(p, [c - r - f, c + r - f, c + r + f, c - r + f], role, .1)


# ---- Vendor cart and logo signs -------------------------------------------------------

@asset('canyon_noodle_cart', 'Hover Noodle Cart')
def noodle_cart(p):
    # Two hover pods lift the cart. The counter faces +Z.
    for x in (-.85, .85):
        spindle(p, x, 0, [(.22, 0), (.30, .08), (.26, .18)], 'eye', 6)
        spindle(p, x, 0, [(.30, .18), (.30, .26)], 'metal', 6)
    box(p, (0, .32, 0), (2.50, .12, 1.10), 'secondary')
    box(p, (0, .72, -.08), (2.40, .70, .90), 'primary')
    for x in (-.80, 0, .80):
        front(p, x, .72, .371, .66, .52, 'hair')
    front(p, 0, .44, .372, 2.20, .06, 'eye', ao=.2)
    # A wide wooden counter overhangs the front for customers.
    box(p, (0, 1.10, .12), (2.60, .06, 1.10), 'skin')
    box(p, (0, .97, .62), (2.60, .20, .06), 'skin')
    # A pot, a lidded steamer, and bowls on the counter.
    spindle(p, -.70, -.15, [(.22, 1.13), (.26, 1.49)], 'metal', 6)
    spindle(p, .10, -.15, [(.20, 1.13), (.20, 1.43), (.06, 1.51)], 'skin', 6)
    for x in (.60, .85):
        spindle(p, x, .40, [(.05, 1.13), (.11, 1.21), (.12, 1.23)], 'accent', 6)
    for (x, y, z, r) in ((-.70, 1.72, -.15, .14), (-.62, 1.97, -.12, .11)):
        spindle(p, x, z, [(r * .5, y - r * .5), (r, y), (r * .4, y + r * .5)], 'skin', 5)
    # Four posts carry a striped awning that slopes to the front.
    for x in (-1.20, 1.20):
        for z, h in ((-.50, 2.70), (.60, 2.40)):
            rod(p, (x, 1.13, z), (x, h, z), .025, 'metal', 4)
    n = 6
    for i in range(n):
        x0, x1 = -1.40 + 2.80 * i / n, -1.40 + 2.80 * (i + 1) / n
        p.loft([[V(x0, 2.72, -.62), V(x1, 2.72, -.62)], [V(x0, 2.36, .86), V(x1, 2.36, .86)]],
               'accent' if i % 2 else 'eye', closed=False, two_sided=True, thickness=.006)
    # Short noren cloths hang from the awning edge.
    for x in (-.94, 0, .94):
        p.loft([[V(x - .42, 2.36, .86), V(x + .42, 2.36, .86)], [V(x - .42, 2.0, .86), V(x + .42, 2.0, .86)]],
               'primary', closed=False, two_sided=True, thickness=.005)
    # A menu board stands on the roof with a bowl glyph and three lit lines.
    box(p, (0, 3.12, -.55), (1.80, .76, .08), 'secondary')
    disc(p, (-.55, 3.12, -.50), (0, 0, 1), .26, .01, 'eye', 8, ao=.2)
    front(p, -.55, 3.06, -.489, .40, .10, 'secondary')
    for x in (-.62, -.48):
        rod(p, (x, 3.18, -.48), (x + .20, 3.42, -.48), .012, 'secondary', 3)
    for y, w in ((3.30, .80), (3.12, .60), (2.94, .70)):
        front(p, .40, y, -.509, w, .08, 'skin', ao=.2)
    for x in (-.80, .80):
        rod(p, (x, 2.72, -.55), (x, 2.80, -.55), .03, 'metal', 4)
    # Two paper lanterns hang at the front corners.
    for x in (-1.30, 1.30):
        rod(p, (x, 2.40, .84), (x, 2.20, .84), .008, 'metal', 3)
        spindle(p, x, .84, [(.05, 2.20), (.15, 2.0), (.05, 1.80)], 'eye', 6)
    # Two stools wait at the counter.
    for x in (-.60, .60):
        rod(p, (x, 0, 1.10), (x, .70, 1.10), .035, 'metal', 4)
        spindle(p, x, 1.10, [(.18, .70), (.18, .76)], 'skin', 6)


@asset('canyon_logo_eye', 'Watching Eye Roof Sign')
def logo_eye(p):
    # A truss frame lifts a round sign. The eye logo reads at street distance.
    for x in (-1.2, 1.2):
        for z in (-.50, .30):
            box(p, (x, 1.0, z), (.10, 2.0, .10), 'metal')
        rod(p, (x, .05, -.50), (x, 1.95, .30), .03, 'metal', 4)
    box(p, (0, 2.0, -.10), (2.80, .10, .90), 'metal')
    disc(p, (0, 3.70, -.10), (0, 0, 1), 1.70, .16, 'secondary', 14)
    disc(p, (0, 3.70, .06), (0, 0, 1), 1.56, .01, 'hair', 14)
    # The eye: an almond lid, a ring iris, a pupil, and three lashes.
    lid = [V(-1.15, 3.70, .072), V(-.55, 4.18, .072), V(.55, 4.18, .072), V(1.15, 3.70, .072), V(.55, 3.22, .072),
           V(-.55, 3.22, .072)]
    p.face([p.vert(q) for q in lid], 'skin', ao=.2, toward=Z)
    disc(p, (0, 3.70, .072), (0, 0, 1), .44, .01, 'accent', 10, ao=.2)
    disc(p, (0, 3.70, .082), (0, 0, 1), .20, .01, 'hair', 8)
    disc(p, (.12, 3.82, .092), (0, 0, 1), .06, .005, 'skin', 6, ao=.25)
    for a in (.75, 1.57, 2.39):
        s = V(cos(a) * .62, 3.70 + sin(a) * .62, .074)
        e = V(cos(a) * .95, 3.70 + sin(a) * .95, .074)
        rod(p, s, e, .04, 'eye', 4)
    # A lit rim ring frames the disc.
    ring = [V(1.64 * cos(2 * pi * i / 14), 3.70 + 1.64 * sin(2 * pi * i / 14), .08) for i in range(15)]
    p.tube(ring, [.035] * 15, 3, 'eye', up=Z, ao=.2)


@asset('canyon_logo_bolt', 'Charge Bolt Hex Sign')
def logo_bolt(p):
    # A hexagon sign hangs from two wall arms. A bolt and a can glyph fill it.
    for x in (-.60, .60):
        box(p, (x, 2.62, .30), (.08, .08, .60), 'metal')
    hexagon = [V(1.10 * cos(pi / 6 + i * pi / 3), 1.40 + 1.10 * sin(pi / 6 + i * pi / 3), .40) for i in range(6)]
    p.loft([hexagon, [q + Z * .14 for q in hexagon]], 'secondary', cap_start=True, cap_end=True)
    inner = [V(.98 * cos(pi / 6 + i * pi / 3), 1.40 + .98 * sin(pi / 6 + i * pi / 3), .541) for i in range(6)]
    p.face([p.vert(q) for q in inner], 'hair', toward=Z)
    ring = [V(1.04 * cos(pi / 6 + i * pi / 3), 1.40 + 1.04 * sin(pi / 6 + i * pi / 3), .55) for i in range(7)]
    p.tube(ring, [.03] * 7, 3, 'eye', up=Z, ao=.2)
    # The bolt is two slanted bars that meet at a step.
    z = .546
    for poly in (((-.18, 2.10), (.22, 2.10), (.02, 1.45), (-.38, 1.45)),
                 ((-.10, 1.52), (.36, 1.52), (.02, .72), (-.06, 1.20))):
        p.face([p.vert(V(-.30 + x, y, z)) for x, y in poly], 'skin', ao=.25, toward=Z)
    # A drink can stands beside the bolt.
    front(p, .55, 1.40, z, .36, .70, 'accent', ao=.2)
    front(p, .55, 1.78, z + .001, .30, .06, 'metal')
    front(p, .55, 1.40, z + .001, .36, .10, 'eye', ao=.2)
    for x in (-.60, .60):
        rod(p, (x, 2.40, .47), (x, 2.62, .47), .02, 'metal', 3)
        box(p, (x, 2.30, .47), (.10, .20, .10), 'metal')


@asset('canyon_logo_cup', 'Giant Cup Roof Sign')
def logo_cup(p):
    # A rooftop frame holds a giant tea cup with a lid, a straw, and a lit band.
    for x in (-.80, .80):
        rod(p, (x, 0, -.40), (x, 1.10, -.40), .05, 'metal', 4)
        rod(p, (x, 0, .40), (x, 1.10, .40), .05, 'metal', 4)
    box(p, (0, 1.12, 0), (1.90, .10, 1.0), 'metal')
    p.lathe([(.55, 1.17), (.74, 2.80), (.78, 2.86)], 10, 'skin', cap_start=True, cap_end=True)
    p.lathe([(.66, 2.00), (.69, 2.34)], 10, 'accent', ao=.2)
    p.lathe([(.82, 2.86), (.82, 2.96), (.55, 3.06), (.20, 3.10)], 10, 'primary', cap_end=True)
    rod(p, (.10, 3.0, 0), (.36, 3.90, .10), .06, 'eye', 6)
    box(p, (0, 2.17, .70), (.50, .16, .02), 'eye', up=Y, ao=.25)
    for y in (1.40, 1.62):
        spindle(p, 0, 0, [(.60 + (y - 1.17) * .11, y), (.61 + (y - 1.17) * .11, y + .05)], 'eye', 10)


# ---- Towers and backdrops ------------------------------------------------------------

@asset('canyon_tower_setback', 'Setback Spire Tower')
def tower_setback(p):
    # A podium with shops, a stepped shaft, a chamfered crown block, and a mast.
    box(p, (0, 3.0, 0), (8, 6.0, 8), 'primary')
    for face_x, facing in ((0, 1),):
        front(p, -1.6, 1.40, 4.001, 4.0, 1.90, 'hair')
        front(p, -1.6, 1.55, 4.002, 3.4, 1.10, 'eye', ao=.15)
        front(p, 2.4, 1.20, 4.001, 1.6, 2.30, 'secondary')
    side_mark(p, 4.001, 1.40, -1.0, 4.4, 1.90, 'hair', 1)
    side_mark(p, 4.002, 1.50, -1.0, 3.8, 1.0, 'skin', 1, ao=.15)
    outline_band(p, [(-4, -4), (4, -4), (4, 4), (-4, 4)], 2.60, .40, .10, 'secondary')
    outline_band(p, [(-4, -4), (4, -4), (4, 4), (-4, 4)], 6.0, .30, .05, 'secondary')
    window_grid(p, (0, 0, 4.001), X, 7.6, 3.0, 5.8, 1, 4, lit=((0, 1), (0, 3)))
    # The shaft steps back to a cantilevered bay on its east side.
    box(p, (-.5, 11.0, -.5), (7.0, 10.0, 7.0), 'primary')
    window_grid(p, (-.5, 0, 3.001), X, 6.6, 6.6, 15.6, 4, 4, lit=((0, 1), (1, 3), (2, 0), (3, 2)))
    window_grid(p, (3.001, 0, -.5), -Z, 6.6, 6.6, 15.6, 4, 3, lit=((1, 1), (3, 0)))
    strip_rows(p, (-.5, 0, -4.0), -Z, 6.4, 6.6, 15.6, 5, ((0, .1, .4), (1, .5, .8), (3, .2, .5), (4, .6, .9)), mullions=4)
    strip_rows(p, (-4.0, 0, -.5), -X, 6.4, 6.6, 15.6, 5, ((1, .2, .5), (2, .6, .9), (4, .1, .3)), mullions=4)
    for c, n in (((0, 0, -4.0), -Z), ((-4.0, 0, 0), -X)):
        quad(p, V(*c) + Y * 2.4 + n * .01, Y.cross(n), Y, 6.8, 2.4, 'hair', ao=-.1)
        quad(p, V(*c) + Y * 2.4 + n * .02, Y.cross(n), Y, 5.0, .9, 'skin', ao=.15)
    box(p, (3.5, 12.4, 1.0), (1.0, 3.6, 3.0), 'secondary')
    quad(p, (4.001, 12.4, 1.0), (0, 0, -1), Y, 2.60, 2.80, 'hair')
    quad(p, (4.002, 13.0, 1.0), (0, 0, -1), Y, 2.0, .30, 'eye', ao=.2)
    for y in (10.6, 14.2):
        rod(p, (3.0, y - 1.2, -.2), (4.0, y, -.2), .08, 'metal', 4)
    # A chamfered crown with lit edge bands.
    crown = [(-3.0, -3.5), (2.0, -3.5), (3.0, -2.5), (3.0, 1.5), (2.0, 2.5), (-3.0, 2.5)]
    prism_mass(p, crown, 16.0, 22.0, 'secondary')
    for y in (17.9, 19.9):
        outline_band(p, crown, y, .12, .04, 'eye', .2)
    face_strip(p, (2.0, 2.5), (3.0, 1.5), 16.4, 21.6, .02, 'hair')
    face_strip(p, (-3.0, 2.5), (2.0, 2.5), 18.2, 19.6, .02, 'hair')
    # Roof plant, a vertical sign, and an antenna mast.
    box(p, (-1.0, 22.5, -1.0), (2.4, 1.0, 2.0), 'metal')
    box(p, (-3.30, 18.0, 0), (.20, 5.0, 1.10), 'secondary')
    for k, y in enumerate((16.6, 17.6, 18.6, 19.6)):
        quad(p, (-3.401, y, 0), (0, 0, 1), Y, .70, .60, 'accent' if k % 2 else 'eye', ao=.2)
    rod(p, (1.5, 22.0, -2.0), (1.5, 26.5, -2.0), .06, 'metal', 4)
    box(p, (1.5, 26.6, -2.0), (.20, .20, .20), 'accent', ao=.2)


@asset('canyon_tower_angled', 'Sawtooth Bay Tower')
def tower_angled(p):
    outline = [(-4, -4), (4, -4), (4, 1.6), (1.6, 4), (-4, 4)]
    prism_mass(p, outline, 0, 18.0, 'primary')
    for y in (5.6, 11.2, 16.8):
        outline_band(p, outline, y - .10, .20, .08, 'secondary')
    # Ground shops on both street faces and the cut corner entry.
    front(p, -1.6, 1.40, 4.001, 4.2, 1.90, 'hair')
    front(p, -1.6, 1.30, 4.002, 3.6, .70, 'eye', ao=.15)
    side_mark(p, 4.001, 1.40, -1.4, 4.4, 1.90, 'hair', 1)
    side_mark(p, 4.002, 1.60, -1.4, 3.6, .80, 'skin', 1, ao=.15)
    face_strip(p, (4, 1.6), (1.6, 4), .20, 2.60, .02, 'accent', .1)
    # Sawtooth bay windows step out of the +Z face on each storey.
    for k in range(4):
        y0 = 3.0 + k * 3.0
        for x0 in (-3.8, -2.2, -.6):
            tri = [V(x0, y0, 4.0), V(x0 + 1.5, y0, 4.0), V(x0, y0, 4.70)]
            rings = [tri, [q + Y * 2.2 for q in tri]]
            p.loft(rings, 'hair', cap_start=True, cap_end=True)
            box(p, (x0 + .30, y0 + 2.26, 4.24), (.70, .12, .60), 'secondary')
            if (k + int(x0)) % 2:
                quad(p, (x0 + .02, y0 + 1.1, 4.35), (0, 0, -1), Y, .60, 1.40, 'eye', ao=.15)
    # The east face has lit window ribbons and stacked balconies.
    window_grid(p, (4.001, 0, -1.2), -Z, 5.2, 3.0, 15.6, 4, 3, lit=((0, 2), (2, 0), (3, 1)))
    for k in range(3):
        y = 4.4 + k * 3.4
        box(p, (4.45, y, -1.2), (.90, .14, 2.20), 'secondary')
        box(p, (4.86, y + .50, -1.2), (.06, .90, 2.20), 'hair')
    # A hammerhead crown cantilevers past both sides.
    box(p, (0, 20.0, -.4), (10.0, 4.0, 6.0), 'secondary')
    front(p, 0, 20.0, 2.601, 9.2, .90, 'hair')
    for x, role in ((-3.2, 'eye'), (-1.0, 'accent'), (2.2, 'eye')):
        front(p, x, 20.0, 2.602, 1.2, .56, role, ao=.2)
    for side in (-1, 1):
        rod(p, (side * 3.6, 15.4, 0), (side * 4.9, 18.0, 0), .12, 'metal', 4)
        quad(p, (side * 5.001, 20.0, -.4), (0, 0, -side), Y, 5.2, .20, 'eye', ao=.2)
    box(p, (0, 22.3, -.4), (3.0, .6, 2.0), 'metal')
    rod(p, (-1.0, 22.6, -.4), (-1.0, 25.2, -.4), .05, 'metal', 4)


@asset('canyon_backdrop_block', 'Fire Escape Backdrop Block')
def backdrop_block(p):
    H = 12.0
    box(p, (0, H / 2, 0), (8, H, 2), 'primary')
    box(p, (0, H + .15, 0), (8.2, .30, 2.2), 'secondary')
    # Shops at the street, then four storeys of windows.
    for x, role in ((-2.4, 'eye'), (2.0, 'skin')):
        front(p, x, 1.30, 1.001, 2.8, 1.70, 'hair')
        front(p, x, 1.35, 1.002, 2.2, .90, role, ao=.15)
        box(p, (x, 2.45, 1.10), (3.0, .32, .20), 'secondary')
        front(p, x, 2.45, 1.201, 2.0, .16, 'accent' if x < 0 else 'eye', ao=.2)
    window_grid(p, (0, 0, 1.001), X, 7.6, 3.2, 11.6, 4, 5, lit=((0, 1), (1, 3), (2, 0), (3, 2), (3, 4)))
    # A zigzag fire escape and two air conditioners.
    for k in range(3):
        y = 4.2 + k * 2.4
        box(p, (2.4, y, 1.40), (2.0, .08, .80), 'metal')
        box(p, (2.4, y + .50, 1.78), (2.0, .04, .04), 'metal')
        sx = 1 if k % 2 else -1
        rod(p, (2.4 - sx * .8, y + .05, 1.30), (2.4 + sx * .8, y + 2.35, 1.30), .04, 'metal', 4)
    for x in (2.4 - .98, 2.4 + .98):
        rod(p, (x, 3.6, 1.78), (x, 9.4, 1.78), .025, 'metal', 4)
    ac_unit(p, -2.6, 5.8, 1.0)
    ac_unit(p, -1.2, 8.4, 1.0)
    box(p, (-3.95, 7.0, 1.30), (.10, 4.0, .60), 'secondary')
    for k, y in enumerate((5.6, 6.6, 7.6, 8.6)):
        side_mark(p, -3.899, y, 1.30, .40, .60, 'accent' if k % 2 else 'eye', 1, ao=.2)
    box(p, (1.6, H + .80, -.2), (2.0, 1.0, 1.2), 'metal')
    # A deep rear wing makes the block a volume, not a stage flat. It steps down 1.2 m and carries
    # windows, a service band, and a lit sign on its rear and side faces.
    box(p, (0, 5.4, -3.5), (7.6, 10.8, 5.0), 'primary', corner=.2)
    box(p, (0, 10.95, -3.5), (7.8, .30, 5.2), 'secondary')
    strip_rows(p, (0, 0, -6.0), -Z, 7.0, 3.2, 10.2, 4, ((0, .1, .4), (1, .5, .8), (2, .2, .5), (3, .6, .9)), mullions=4)
    for sx in (-1, 1):
        strip_rows(p, (sx * 3.8, 0, -3.5), X * sx, 4.4, 3.2, 10.2, 4, ((1, .2, .6), (3, .3, .7)), mullions=2)
        quad(p, (sx * 3.801, 1.40, -3.5), (0, 0, -sx), Y, 4.2, 1.6, 'secondary')
    quad(p, (0, 1.40, -6.001), -X, Y, 7.0, 1.60, 'secondary')
    for x, role in ((-2.2, 'eye'), (1.8, 'skin')):
        quad(p, (x, 1.40, -6.002), -X, Y, 2.4, .90, role, ao=.15)
    box(p, (3.75, 7.0, -4.0), (.10, 4.0, .30), 'secondary')
    for k, y in enumerate((5.6, 6.6, 7.6, 8.6)):
        side_mark(p, 3.801, y, -4.0, .22, .60, 'eye' if k % 2 else 'accent', 1, ao=.2)
    box(p, (-1.6, 11.6, -3.8), (1.6, 1.0, 1.4), 'metal')


@asset('canyon_storefront_angled', 'Angled Bay Storefront')
def storefront_angled(p):
    # A two-storey front with a canted display bay and a folded canopy. Its back is at Z = -0.75.
    box(p, (0, 2.80, -.55), (4, 5.60, .40), 'primary')
    bay = [(-1.70, -.35), (1.20, -.35), (.80, .45), (-1.30, .45)]
    prism_mass(p, bay, 0, .45, 'secondary')
    rings = [[V(x, y, z) for x, z in bay] for y in (.45, 2.25)]
    p.loft(rings, 'hair', cap_end=False)
    # Two lit shelves and a row of goods show through the display glass.
    for y in (.95, 1.55):
        face_strip(p, (.80, .45), (-1.30, .45), y, y + .05, .01, 'eye', .2)
    for i, x in enumerate((-1.0, -.62, -.24, .14, .52)):
        front(p, x, 1.18, .461, .24, .30, ('skin', 'accent', 'skin', 'metal', 'accent')[i], ao=.1)
        front(p, x + .1, 1.72, .461, .18, .20, ('accent', 'metal', 'skin', 'accent', 'skin')[i], ao=.1)
    prism_mass(p, [(-1.80, -.35), (1.30, -.35), (.90, .55), (-1.40, .55)], 2.25, 2.45, 'secondary')
    face_strip(p, (.90, .55), (-1.40, .55), 2.28, 2.42, .01, 'accent', .2)
    front(p, 1.60, 1.10, -.349, .70, 2.20, 'secondary')
    front(p, 1.60, 2.30, -.348, .60, .06, 'eye', ao=.2)
    # A folded canopy angles out over the door.
    p.loft([[V(1.10, 2.70, -.35), V(2.0, 2.70, -.35)], [V(1.10, 2.40, .70), V(2.0, 2.40, .70)]], 'accent',
           closed=False, two_sided=True, thickness=.01)
    # The upper storey has a canted oriel and a vertical sign.
    oriel = [(-1.40, -.35), (.60, -.35), (.30, .30), (-1.10, .30)]
    prism_mass(p, oriel, 3.10, 5.0, 'secondary')
    face_strip(p, (.30, .30), (-1.10, .30), 3.40, 4.70, .01, 'hair')
    face_strip(p, (.60, -.35), (.30, .30), 3.40, 4.70, .01, 'hair')
    face_strip(p, (-1.10, .30), (-1.40, -.35), 3.40, 4.70, .01, 'hair')
    front(p, -.40, 4.05, .311, .70, .70, 'skin', ao=.15)
    box(p, (1.55, 4.20, -.05), (.12, 2.0, .60), 'secondary')
    for k, y in enumerate((4.80, 4.20, 3.60)):
        for s in (-1, 1):
            side_mark(p, 1.55 + s * .061, y, -.05, .40, .40, 'eye' if k % 2 else 'accent', s, ao=.2)
    box(p, (0, 5.70, -.55), (4.04, .20, .44), 'secondary')


# ---- Atrium furniture ------------------------------------------------------------------

@asset('canyon_lobby_escalator', 'Lobby Escalator')
def lobby_escalator(p):
    rise, run, w = 3.0, 4.0, 1.10
    z0, z1 = run / 2, -run / 2
    # Landing plates at each end and a sloped truss between them.
    box(p, (0, .04, z0 + .25), (w + .30, .08, .50), 'metal')
    box(p, (0, rise - .06, z1 - .30), (w + .30, .12, .60), 'metal')
    truss = [[V(x, 0, z0), V(x, rise - .45, z1), V(x, rise, z1), V(x, .45, z0)] for x in (-w / 2 - .15, w / 2 + .15)]
    p.loft(truss, 'secondary', cap_start=True, cap_end=True)
    slope = V(0, rise, z1 - z0).normalized()
    normal = slope.cross(X)
    if normal.y < 0:
        normal = -normal
    # The truss sides carry recessed panels between ribs, and a lit strip along the slope.
    for s in (-1, 1):
        x = s * (w / 2 + .151)
        n = V(s, 0, 0)

        def side(t, h):
            return V(x, (rise - .45) * t + h, z0 + (z1 - z0) * t)

        for t0 in (.06, .38, .70):
            t1 = t0 + .26
            p.face([p.vert(side(t0, .08)), p.vert(side(t1, .08)), p.vert(side(t1, .32)), p.vert(side(t0, .32))],
                   'hair', ao=-.1, toward=n)
        for t in (0.0, .32, .64, .96):
            p.face([p.vert(side(t, 0) + n * .002), p.vert(side(t + .03, 0) + n * .002),
                    p.vert(side(t + .03, .45) + n * .002), p.vert(side(t, .45) + n * .002)], 'metal', toward=n)
        p.face([p.vert(side(0, .37) + n * .003), p.vert(side(1, .37) + n * .003), p.vert(side(1, .41) + n * .003),
                p.vert(side(0, .41) + n * .003)], 'eye', ao=.2, toward=n)

    def on(t, x, lift=0.0):
        return V(x, .45 + (rise - .45) * t, z0 + (z1 - z0) * t) + normal * lift

    # Tread stripes run up the slope.
    for i in range(8):
        t0, t1 = .04 + i * .12, .04 + i * .12 + .05
        a, b, c, d = on(t0, -w / 2, .005), on(t0, w / 2, .005), on(t1, w / 2, .005), on(t1, -w / 2, .005)
        p.face([p.vert(a), p.vert(b), p.vert(c), p.vert(d)], 'skin', ao=.1, toward=normal)
    # Glass balustrades with lit handrails.
    for side in (-1, 1):
        x = side * (w / 2 + .10)
        pane = [on(0, x, .10), on(1, x, .10), on(1, x, 1.0), on(0, x, 1.0)]
        for s in (-1, 1):
            p.face([p.vert(q + X * (s * .015)) for q in pane], 'hair', toward=X * s)
        p.tube([on(-.08, x, .85), on(0, x, 1.02), on(1, x, 1.02), on(1.08, x, .85)], [.04] * 4, 4, 'eye', ao=.2)


@asset('canyon_lobby_kiosk', 'Lobby Info Kiosk')
def lobby_kiosk(p):
    spindle(p, 0, 0, [(.45, 0), (.45, .08), (.18, .14), (.14, .90)], 'secondary', 8)
    box(p, (0, 1.02, .05), (.70, .10, .50), 'primary', up=V(0, 1, .5).normalized())
    box(p, (0, 1.08, .08), (.58, .02, .38), 'eye', up=V(0, 1, .5).normalized(), ao=.2)
    # A tall ad screen stands behind the touch desk.
    box(p, (0, 1.60, -.30), (.90, 2.10, .12), 'primary')
    front(p, 0, 1.70, -.239, .76, 1.70, 'hair')
    disc(p, (0, 2.05, -.238), (0, 0, 1), .26, .005, 'accent', 8, ao=.2)
    for y, w in ((1.55, .56), (1.38, .40), (1.21, .50)):
        front(p, 0, y, -.236, w, .08, 'eye', ao=.2)
    box(p, (0, 2.70, -.30), (.96, .06, .16), 'eye', ao=.2)
    # A small holo emitter on top.
    spindle(p, 0, -.30, [(.10, 2.73), (.06, 2.80)], 'metal', 6)
    spindle(p, 0, -.30, [(.02, 2.80), (.18, 3.20), (.02, 3.40)], 'eye', 6)


@asset('canyon_lobby_seating', 'Ring Bench Planter')
def lobby_seating(p):
    n = 10
    spindle(p, 0, 0, [(1.30, 0), (1.30, .42), (1.10, .46)], 'secondary', n)
    spindle(p, 0, 0, [(1.31, .08), (1.31, .12)], 'eye', n)
    spindle(p, 0, 0, [(1.40, .42), (1.40, .48), (.86, .48)], 'skin', n)
    spindle(p, 0, 0, [(.80, .48), (.80, .80), (.72, .80)], 'primary', n)
    # A slim tree with two lit canopy tiers.
    p.tube([V(0, .78, 0), V(.10, 1.80, .05), V(-.06, 2.70, 0)], [.10, .07, .05], 5, 'metal', up=Z)
    for y, r in ((2.10, .80), (2.70, .60)):
        spindle(p, 0, 0, [(.10, y - .10), (r, y + .05), (r * .7, y + .20), (.06, y + .28)], 'accent', 7)


@asset('canyon_lobby_screens', 'Hanging Screen Cluster')
def lobby_screens(p):
    # Four screens hang from a ring on two rods. Each screen shows a lit layout on both faces.
    top = 1.35
    spindle(p, 0, 0, [(.90, top - .12), (.90, top - .04)], 'metal', 8)
    for x in (-.50, .50):
        rod(p, (x, top - .08, 0), (x, top + .10, 0), .02, 'metal', 3)
    for k in range(4):
        a = k * pi / 2 + pi / 4
        c = V(.70 * cos(a), top - 1.0, .70 * sin(a))
        n = V(cos(a), 0, sin(a))
        r = Y.cross(n).normalized()
        box(p, c, (1.10, .70, .06), 'primary', right=r)
        for s in (-1, 1):
            nn = n * s
            rr = r * s
            quad(p, c + nn * .031, rr, Y, .96, .56, 'hair')
            quad(p, c + nn * .032 + Y * .12 - rr * .15, rr, Y, .50, .12, 'eye' if k % 2 else 'accent', ao=.2)
            quad(p, c + nn * .032 - Y * .10 + rr * .22, rr, Y, .30, .22, 'skin', ao=.15)
        rod(p, c + Y * .35, V(c.x * .9, top - .10, c.z * .9), .008, 'metal', 3)


# ---- Interior wall dressing ----------------------------------------------------------

@asset('canyon_clinic_wall', 'Clinic Headwall Unit')
def clinic_wall(p):
    # A wall rail carries gas outlets, a monitor, gloves, and a sharps bin. A basin sits at one end.
    box(p, (0, 1.10, .02), (2.0, 2.20, .04), 'skin')
    box(p, (0, 1.35, .08), (1.90, .22, .12), 'primary')
    for x, role in ((-.70, 'eye'), (-.52, 'accent'), (-.34, 'eye')):
        box(p, (x, 1.35, .15), (.10, .12, .04), role, ao=.2)
    box(p, (.05, 1.95, .10), (.62, .40, .10), 'secondary')
    front(p, .05, 1.95, .151, .52, .30, 'eye', ao=.2)
    for i, y in enumerate((1.94, 1.88, 2.02)):
        front(p, -.05 + i * .10, y, .152, .08, .03, 'accent', ao=.2)
    for i, x in enumerate((.58, .78, .98)):
        box(p, (x - .12, 1.78, .08), (.16, .24, .08), 'primary')
        front(p, x - .12, 1.82, .121, .12, .06, ('accent', 'eye', 'skin')[i])
    box(p, (-.72, .98, .10), (.24, .30, .14), 'accent')
    box(p, (-.72, 1.15, .10), (.20, .04, .10), 'secondary')
    box(p, (.62, .78, .20), (.60, .14, .36), 'primary')
    box(p, (.62, .80, .22), (.48, .04, .26), 'secondary')
    rod(p, (.62, .85, .06), (.62, 1.0, .06), .015, 'metal', 3)
    rod(p, (.62, 1.0, .06), (.62, 1.0, .18), .012, 'metal', 3)
    box(p, (.62, .36, .10), (.20, .70, .16), 'metal')
    front(p, -.25, .90, .041, .40, .56, 'hair')
    for y in (1.04, .92, .80):
        front(p, -.25, y, .042, .30, .04, 'skin')
    box(p, (0, .14, .04), (2.0, .14, .08), 'secondary')


@asset('canyon_workshop_wall', 'Workshop Pegboard Wall')
def workshop_wall(p):
    # A pegboard of tools above a parts shelf, a fuse box, and a hose reel.
    box(p, (0, 1.40, .02), (2.40, 1.40, .04), 'skin')
    for x in (-.95, -.75, -.55):
        box(p, (x, 1.40, .07), (.05, .52, .04), 'metal')
        box(p, (x, 1.70, .07), (.14, .08, .04), 'metal')
    for x, h in ((-.20, .46), (.0, .36), (.18, .52)):
        box(p, (x, 1.40, .06), (.06, h, .03), 'accent')
        box(p, (x, 1.40 + h / 2 + .04, .06), (.12, .08, .03), 'metal')
    p.tube([V(.55 + .22 * cos(2 * pi * i / 8), 1.45 + .22 * sin(2 * pi * i / 8), .08) for i in range(9)], [.03] * 9,
           4, 'primary', up=Z)
    box(p, (.90, 1.10, .06), (.30, .30, .02), 'eye', ao=.2)
    # A parts shelf with bins.
    box(p, (0, .62, .18), (2.40, .05, .36), 'metal')
    for x in (-1.16, 1.16):
        box(p, (x, .31, .18), (.05, .62, .36), 'metal')
    for i, x in enumerate((-.90, -.54, -.18, .18, .54, .90)):
        box(p, (x, .74, .20), (.30, .18, .30), ('accent', 'primary', 'secondary')[i % 3])
        front(p, x, .74, .351, .14, .06, 'skin')
    box(p, (-.40, .20, .18), (.80, .40, .30), 'secondary')
    # A fuse box with a lit lamp and a poster.
    box(p, (1.45, 1.50, .10), (.40, .60, .16), 'secondary')
    front(p, 1.45, 1.68, .181, .08, .08, 'eye', ao=.25)
    front(p, -1.55, 1.50, .041, .50, .70, 'accent', ao=.1)
    front(p, -1.55, 1.62, .042, .36, .16, 'skin')
    rod(p, (1.45, 1.80, .06), (1.45, 2.60, .06), .03, 'metal', 4)
