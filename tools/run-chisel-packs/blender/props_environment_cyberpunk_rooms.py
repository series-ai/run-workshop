"""Room kit, street grime, and transit for the Floodline District. Units are metres, Y up.

Each piece is centred on its own footprint, so the build does not move it.

Room kit. The cells are 4 m and use the Kettle Row loft planes.
- A floor deck is 4 x 4 x 0.28 m. Put it at Y = 2.52 on a shop (walk plane 2.80),
  or at Y = -0.16 on the street (walk plane 0.12).
- A wall is 4 m long, 0.18 m thick, and 2.80 m tall. Stand it on the walk plane.
  Both faces have the same trim. Put the back wall at cell Z = -1.91 and the
  front wall at cell Z = +0.57. A door fills X = +0.70 to +1.70 and its head is
  at 2.20. Turn a wall by pi to put the door on the west side.
- A return or a partition is 2.30 m long. Turn it by -pi/2 and put it at cell
  Z = -0.67. Put returns at cell X = +/-1.91. A partition at X = 0 makes two
  2 m bays. Its opening is at the front.
- The ceiling is 4 x 2.66 m and its cables hang 0.40 m. Put it at walk plane
  + 2.28 and mark it hideWithRoof.
- Wall dressing has its back at -Z. Put its centre at the wall face + depth / 2.

Street. Poster and shutter panels have a flat back at -Z. A cable span is 6.68 m
between wall faces. Its brackets are at Y = 1.40 above its base.
The court parapet has its outer face at +Z and its bench at -Z.

Transit. The platform deck is at Y = 0.40 with a 0.20 m step on the -Z side.
Cross the bench row in the lane at platform X = +0.10 to +1.10.
The track bed is 0.06 m tall. Put the tram 0.06 m above the track base. Its floor is
then at 0.40, level with the platform. The tram doors are on its +Z side.
"""

from math import cos, pi, sin

from polykit import V, X, Y, Z
from props_cyber_district import box, rod, spindle
from props_environment_cyberpunk import guard, quad
from props_environment_cyberpunk_streets import bio_tree
from props_environment_cyberpunk_holo import stroke, text


ENVIRONMENT_PROPS = []

WALL_H = 2.80
WALL_T = .18
HEAD = 2.20


def asset(key, label):
    def register(builder):
        builder.__name__ = 'prop_cyberpunk_env_' + key
        ENVIRONMENT_PROPS.append((builder, label))
        return builder
    return register


def both_faces(p, x, y, width, height, z, role):
    """Put the same flat mark on the +Z and -Z faces of a wall."""
    quad(p, (x, y, z), X, Y, width, height, role)
    quad(p, (-x, y, -z), -X, Y, width, height, role)


def two_faces(p, x, y, width, height, z, role):
    """Put a flat mark at the same X on the +Z and -Z faces of a wall."""
    quad(p, (x, y, z), X, Y, width, height, role)
    quad(p, (x, y, -z), -X, Y, width, height, role)


def wall(p, segments, length=4.0, role='primary'):
    """Build a wall along X. Each segment is (kind, x0, x1, sill)."""
    box(p, (0, (HEAD + WALL_H) / 2, 0), (length, WALL_H - HEAD, WALL_T), role)
    box(p, (0, WALL_H - .05, 0), (length, .06, WALL_T + .04), 'hair')
    for kind, x0, x1, sill in segments:
        width, middle = x1 - x0, (x0 + x1) / 2
        if kind == 'wall':
            box(p, (middle, HEAD / 2, 0), (width, HEAD, WALL_T), role)
            box(p, (middle, .07, 0), (width, .14, WALL_T + .04), 'secondary')
            # Both faces: a darker dado, a rail, a lit base strip, and panel seams.
            two_faces(p, middle, .58, width, .88, WALL_T / 2 + .002, 'secondary')
            box(p, (middle, 1.04, 0), (width, .05, WALL_T + .04), 'metal')
            box(p, (middle, .165, 0), (width - .06, .025, WALL_T + .03), 'eye')
            # Raised frames around recessed panels, ribs at the bay joints, and an LED crown strip.
            # The frames pass through the wall, so both faces show them.
            bays = max(1, round(width / 1.30))
            bay = width / bays
            if width >= .9:
                for i in range(bays):
                    cx = x0 + bay * (i + .5)
                    for y, h in ((1.15, .06), (2.02, .06)):
                        box(p, (cx, y, 0), (bay - .22, h, WALL_T + .05), 'metal')
                    for sx in (-1, 1):
                        box(p, (cx + sx * (bay / 2 - .14), 1.585, 0), (.06, .93, WALL_T + .05), 'metal')
                for i in range(bays + 1):
                    x = min(max(x0 + bay * i, x0 + .05), x1 - .05)
                    box(p, (x, 1.10, 0), (.10, 2.0, WALL_T + .08), 'skin')
            else:
                for i in range(1, max(2, round(width))):
                    x = x0 + width * i / max(2, round(width))
                    two_faces(p, x, 1.62, .03, 1.10, WALL_T / 2 + .003, 'hair')
            box(p, (middle, 2.32, 0), (width, .035, WALL_T + .05), 'eye')
        elif kind == 'door':
            for x in (x0, x1):
                box(p, (x, HEAD / 2, 0), (.08, HEAD, WALL_T + .06), 'metal')
            box(p, (middle, HEAD + .03, 0), (width + .08, .06, WALL_T + .06), 'eye')
        elif kind == 'glass':
            box(p, (middle, sill / 2, 0), (width, sill, WALL_T), role)
            box(p, (middle, (sill + HEAD) / 2, 0), (width, HEAD - sill, .04), 'hair')
            box(p, (middle, sill + .025, 0), (width + .04, .05, WALL_T + .12), 'skin')
            panes = max(1, round(width / 1.1))
            for i in range(1, panes):
                box(p, (x0 + width * i / panes, (sill + HEAD) / 2, 0), (.05, HEAD - sill, .08), 'metal')
        else:
            raise ValueError(f'Unknown wall segment {kind}')


def conduit(p, x, length_y=2.60):
    for z in (-1, 1):
        box(p, (x, length_y / 2 + .10, z * (WALL_T / 2 + .03)), (.06, length_y, .06), 'metal')


# ---- Floors and ceiling --------------------------------------------------------

def deck(p):
    box(p, (0, .14, 0), (4, .28, 4), 'secondary')
    # Seam strips close the join to the next deck or route piece.
    # They overhang the deck edge by 0.015 m.
    for x in (-2.0, 2.0):
        quad(p, (x, .2815, 0), X, -Z, .03, 4, 'metal', ao=-.04)
    for x in (-1.0, 0, 1.0):
        quad(p, (x, .282, -.67), X, -Z, .03, 2.60, 'skin')


@asset('room_floor_gallery', 'Gallery Room Floor Deck')
def floor_gallery(p):
    deck(p)
    # The front strip is the open gallery. A tread plate marks the walk line.
    quad(p, (0, .282, 1.23), X, -Z, 3.70, .60, 'metal', ao=-.04)
    box(p, (0, .14, 1.99), (3.70, .05, .02), 'eye')
    guard(p, 'S')


@asset('room_floor', 'Street Room Floor Deck')
def floor_street(p):
    deck(p)
    quad(p, (0, .282, 1.30), X, -Z, 3.90, 1.30, 'skin', ao=-.06)
    for x in (-1.6, -.4, .8):
        quad(p, (x, .284, 1.30), X, -Z, .70, .05, 'secondary')
    box(p, (1.20, .29, .57), (1.0, .02, .30), 'metal')


@asset('room_ceiling', 'Cable Light Ceiling')
def ceiling(p):
    box(p, (0, .46, 0), (4, .12, 2.66), 'secondary')
    for x in (-1.25, 0, 1.25):
        box(p, (x, .39, 0), (.24, .02, 2.10), 'eye')
    box(p, (0, .37, -.95), (3.60, .06, .30), 'metal')
    # Loose cables sag from the tray. A bare bulb hangs on one drop.
    for z, sag, role in ((-1.02, .16, 'hair'), (-.88, .24, 'secondary'), (-.80, .10, 'primary')):
        points = [V(-1.7 + 3.4 * i / 4, .34 - sag * sin(pi * i / 4), z) for i in range(5)]
        p.tube(points, [.025] * 5, 4, role, up=Y)
    rod(p, (.62, .40, -.30), (.62, .14, -.30), .012, 'metal', 4)
    spindle(p, .62, -.30, [(.04, .14), (.07, .06), (.02, 0)], 'eye', 6)


# ---- Walls -----------------------------------------------------------------------

DOOR = ('door', .70, 1.70, 0)


@asset('room_wall_plain', 'Room Wall Panel')
def wall_plain(p):
    wall(p, [('wall', -2, 2, 0)])
    conduit(p, -1.45)
    for x in (-.40, .95):
        both_faces(p, x, 1.30, .03, 2.0, WALL_T / 2 + .002, 'secondary')
    for z in (-1, 1):
        box(p, (.30, 2.02, z * (WALL_T / 2 + .02)), (.60, .26, .04), 'metal')


@asset('room_wall_door', 'Room Door Wall')
def wall_door(p):
    wall(p, [('wall', -2, .70, 0), DOOR, ('wall', 1.70, 2, 0)])
    conduit(p, -1.30)
    # A door panel with a small lit screen sits on each face. A conduit feeds it from the ceiling.
    for z in (-1, 1):
        face = z * (WALL_T / 2 + .012)
        box(p, (.45, 1.42, face), (.20, .30, .024), 'metal')
        quad(p, (z * .45, 1.48, z * (WALL_T / 2 + .0245)), (z, 0, 0), Y, .12, .08, 'eye')
        quad(p, (z * .45, 1.34, z * (WALL_T / 2 + .0245)), (z, 0, 0), Y, .05, .05, 'accent')
        box(p, (.45, 2.18, z * (WALL_T / 2 + .015)), (.04, 1.22, .03), 'secondary')
        box(p, (1.86, 1.20, z * (WALL_T / 2 + .015)), (.10, .16, .03), 'accent')


@asset('room_wall_window', 'Room Window and Door Wall')
def wall_window(p):
    wall(p, [('wall', -2, -1.70, 0), ('glass', -1.70, .45, .80), ('wall', .45, .70, 0),
             DOOR, ('wall', 1.70, 2, 0)])
    # A curtain hangs inside. A planter box sits on the outside sill.
    box(p, (-1.50, 1.48, -.20), (.32, 1.36, .10), 'accent')
    box(p, (-.62, 2.17, -.20), (2.20, .04, .04), 'metal')
    box(p, (-.62, .90, .16), (1.20, .18, .10), 'secondary')
    for x in (-1.0, -.62, -.24):
        spindle(p, x, .16, [(.05, .99), (.09, 1.10), (.03, 1.20)], 'accent', 5)


@asset('room_wall_shop', 'Room Shopfront Wall')
def wall_shop(p):
    wall(p, [('wall', -2, -1.85, 0), ('glass', -1.85, .55, .30), ('wall', .55, .70, 0),
             DOOR, ('wall', 1.70, 2, 0)])
    # The fascia carries letters outside and a price strip inside.
    box(p, (-.05, 2.50, 0), (3.80, .44, WALL_T + .10), 'secondary')
    for x, w in ((-1.45, .36), (-1.0, .30), (-.55, .40), (-.10, .28), (.30, .34)):
        box(p, (x, 2.50, .15), (w, .26, .02), 'accent')
    box(p, (1.22, 2.50, .15), (.70, .12, .02), 'eye')
    box(p, (-.65, 2.42, -.15), (2.40, .08, .02), 'eye')


@asset('room_wall_ribbon', 'Room Ribbon Window Wall')
def wall_ribbon(p):
    wall(p, [('wall', -2, -1.70, 0), ('glass', -1.70, 1.70, .95), ('wall', 1.70, 2, 0)])
    for z in (-1, 1):
        box(p, (0, 2.24, z * .14), (3.40, .06, .10), 'metal')


@asset('room_return', 'Room Side Return')
def wall_return(p):
    wall(p, [('wall', -1.15, 1.15, 0)], length=2.30)
    conduit(p, .70)
    both_faces(p, -.30, 1.30, .03, 2.0, WALL_T / 2 + .002, 'secondary')


@asset('room_partition', 'Glazed Bay Partition')
def partition(p):
    wall(p, [('glass', -1.15, .25, .90), ('door', .25, 1.15, 0)], length=2.30, role='skin')


# ---- Counters --------------------------------------------------------------------

@asset('counter_run', 'Kitchen Counter Run')
def counter_run(p):
    box(p, (0, .05, .02), (2.0, .10, .54), 'metal')
    box(p, (0, .48, 0), (2.0, .76, .58), 'secondary')
    box(p, (0, .89, .01), (2.04, .06, .62), 'skin')
    for x in (-.67, 0, .67):
        quad(p, (x, .48, .291), X, Y, .60, .66, 'primary')
        box(p, (x, .72, .30), (.24, .03, .02), 'metal')
    # The back shelf carries jars and a lit strip.
    box(p, (0, 1.24, -.27), (2.0, .64, .04), 'hair')
    box(p, (0, 1.42, -.17), (1.90, .04, .24), 'metal')
    box(p, (0, 1.39, -.08), (1.80, .02, .02), 'eye')
    for x, role in ((-.75, 'accent'), (-.55, 'skin'), (-.30, 'accent'), (.40, 'eye'), (.70, 'skin')):
        box(p, (x, 1.52, -.17), (.12, .16, .12), role)


@asset('counter_till', 'Checkout Till Counter')
def counter_till(p):
    box(p, (0, .44, 0), (1.60, .88, .70), 'secondary')
    box(p, (0, .91, 0), (1.66, .06, .76), 'skin')
    box(p, (-.30, .95, .05), (.90, .02, .50), 'metal')
    box(p, (.50, 1.04, -.10), (.40, .20, .36), 'primary')
    box(p, (.50, 1.30, -.18), (.34, .26, .04), 'eye', up=V(0, 1, .35).normalized())
    quad(p, (0, .45, .351), X, Y, 1.40, .50, 'accent')
    rod(p, (-.72, .94, -.25), (-.72, 2.05, -.25), .025, 'metal', 4)
    box(p, (-.72, 2.10, -.25), (.24, .20, .06), 'eye')
    for x in (.10, .25):
        box(p, (x, .98, -.24), (.10, .10, .14), 'accent')


@asset('control_console', 'Control Room Console')
def console(p):
    box(p, (0, .38, .10), (2.40, .76, .50), 'secondary')
    box(p, (0, .80, .12), (2.46, .08, .62), 'skin', up=V(0, 1, .25).normalized())
    for x in (-.80, 0, .80):
        box(p, (x, .86, .24), (.56, .02, .16), 'metal')
        rod(p, (x, .80, -.08), (x, 1.05, -.08), .03, 'metal', 4)
        box(p, (x, 1.30, -.08), (.68, .44, .06), 'primary', up=V(0, 1, .20).normalized())
        box(p, (x, 1.30, -.04), (.60, .36, .02), 'eye', up=V(0, 1, .20).normalized())
    # The upper bridge holds status lamps across the desk.
    box(p, (0, 1.64, -.20), (2.40, .10, .12), 'metal')
    for x in (-1.05, -.40, .40, 1.05):
        box(p, (x, 1.72, -.20), (.16, .08, .10), 'accent')
    quad(p, (0, .40, .351), X, Y, 2.20, .14, 'eye')


# ---- Room dressing -----------------------------------------------------------------

GOODS = ('accent', 'skin', 'eye', 'hair', 'primary')


def pack_row(p, x0, x1, y, z, depth, heights, roles, facing=1, gap=.016, label='skin'):
    """Stand a row of separate packs on a shelf top at height y. Fronts face +Z * facing."""
    n = len(heights)
    w = (x1 - x0) / n
    f = facing
    for i, h in enumerate(heights):
        a, b = x0 + i * w + gap / 2, x0 + (i + 1) * w - gap / 2
        cx, role = (a + b) / 2, roles[i % len(roles)]
        quad(p, (cx, y + h / 2, z + f * depth / 2), (f, 0, 0), Y, b - a, h, role)
        quad(p, (cx, y + h, z), (f, 0, 0), (0, 0, -f), b - a, depth, role, ao=.06)
        quad(p, (a, y + h / 2, z), (0, 0, f), Y, depth, h, role, ao=-.08)
        quad(p, (b, y + h / 2, z), (0, 0, -f), Y, depth, h, role, ao=-.08)
        if i % 2 == 0:
            quad(p, (cx, y + h * .55, z + f * (depth / 2 + .002)), (f, 0, 0), Y, (b - a) * .70, h * .30, label, ao=.1)


def bottle_row(p, x0, x1, y, z, count, height, radius, roles):
    """Stand a row of square-shouldered bottles on a shelf top at height y."""
    step = (x1 - x0) / count
    for i in range(count):
        x = x0 + step * (i + .5)
        p.lathe([(radius, y), (radius, y + height * .64), (radius * .38, y + height)], 4,
                roles[i % len(roles)], center=(x, 0, z), cap_start=False, cap_end=True)


def cereal_row(p, x0, y, z, facing, items):
    """Stand a row of printed boxes on a shelf. Each item is (width, height, depth, body, band)."""
    f = facing
    x = x0
    for w, h, d, body, band in items:
        cx = x + w / 2
        zf = z + f * d / 2
        quad(p, (cx, y + h / 2, zf), (f, 0, 0), Y, w - .012, h, body)
        quad(p, (cx, y + h, z), (f, 0, 0), (0, 0, -f), w - .012, d, body, ao=.06)
        for sx in (-1, 1):
            quad(p, (cx + sx * (w / 2 - .006), y + h / 2, z), (0, 0, -f * sx), Y, d, h, body, ao=-.08)
        quad(p, (cx, y + h * .62, zf + f * .002), (f, 0, 0), Y, w * .78, h * .26, band, ao=.1)
        quad(p, (cx - f * w * .18, y + h * .30, zf + f * .002), (f, 0, 0), Y, w * .26, w * .26, 'eye', ao=.2)
        x += w


def sack_row(p, xs, y, z, facing, roles):
    for x, role in zip(xs, roles):
        p.lathe([(.12, y), (.17, y + .08), (.15, y + .26), (.05, y + .33)], 4, role, center=(x, 0, z),
                scale_z=.62, phase=0, cap_start=False, cap_end=True)
        quad(p, (x, y + .16, z + facing * .108), (facing, 0, 0), Y, .16, .10, 'accent', ao=.1)


@asset('shelf_gondola', 'Grocery Gondola Shelf')
def gondola(p):
    box(p, (0, .06, 0), (1.80, .12, .74), 'secondary')
    box(p, (0, .84, 0), (1.80, 1.44, .06), 'metal')
    box(p, (0, 1.58, 0), (1.84, .06, .30), 'eye')
    for side in (-1, 1):
        quad(p, (0, 1.58, side * .151), (side, 0, 0), Y, 1.40, .04, 'accent', ao=.2)
    for y in (.50, .90):
        box(p, (0, y - .02, 0), (1.80, .04, .70), 'metal')
    for side in (-1, 1):
        # Rice sacks on the base, drink bottles in the middle, and printed boxes on top.
        sack_row(p, (-.60, 0, .60), .12, side * .19, side, ('skin', 'primary', 'skin'))
        bottle_row(p, -.84, .84, .50, side * .17, 5, .30, .06, ('hair', 'accent', 'eye'))
        cereal_row(p, -.75, .90, side * .22, side, (
            (.22, .32, .09, 'accent', 'skin'), (.18, .26, .08, 'primary', 'eye'), (.26, .30, .10, 'hair', 'accent'),
            (.20, .22, .08, 'skin', 'primary'), (.24, .34, .09, 'accent', 'eye'), (.22, .28, .10, 'primary', 'skin'),
            (.18, .24, .08, 'hair', 'eye'),
        ))
        for y in (.48, .88):
            quad(p, (0, y - .02, side * .351), (side, 0, 0), Y, 1.70, .03, 'eye', ao=.2)
            for x in (-.60, .10, .70):
                quad(p, (x, y - .05, side * .353), (side, 0, 0), Y, .10, .05, 'skin', ao=.2)


@asset('cooler_bank', 'Glass Door Cooler Bank')
def cooler(p):
    # The carcass parts overlap without shared faces, so no faces fight.
    box(p, (0, 1.00, -.30), (1.88, 1.96, .10), 'secondary')
    for x in (-.97, .97):
        box(p, (x, 1.00, 0), (.06, 2.0, .70), 'secondary')
    box(p, (0, .11, .01), (2.04, .22, .74), 'secondary')
    box(p, (0, 1.92, .01), (2.06, .20, .74), 'metal')
    box(p, (0, 1.92, .385), (1.70, .10, .02), 'accent', ao=.2)
    for y in (.62, 1.04, 1.46):
        box(p, (0, y - .02, -.04), (1.88, .03, .50), 'metal')
        quad(p, (0, y - .02, .211), X, Y, 1.86, .03, 'eye', ao=.2)
    # Cans fill the top shelf. Bottles fill the two shelves below.
    pack_row(p, -.90, .90, 1.46, -.05, .26, (.14, .14, .16, .14, .14, .16, .14, .14, .16),
             ('accent', 'skin', 'primary'), gap=.03, label='eye')
    bottle_row(p, -.88, .88, 1.04, -.05, 7, .32, .06, ('hair', 'accent', 'skin', 'eye'))
    bottle_row(p, -.88, .88, .62, -.05, 6, .36, .075, ('primary', 'hair', 'accent'))
    bottle_row(p, -.88, .88, .22, -.05, 6, .34, .075, ('skin', 'primary'))
    for x in (-.32, .32):
        box(p, (x, 1.06, .33), (.05, 1.66, .05), 'metal')
    for x in (-.40, .24, .88):
        box(p, (x, 1.10, .37), (.03, .40, .03), 'skin')


@asset('shelf_wall', 'Stocked Wall Shelving')
def wall_shelf(p):
    box(p, (0, 1.05, -.18), (1.76, 2.10, .04), 'secondary')
    for x in (-.88, .88):
        box(p, (x, 1.05, 0), (.04, 2.10, .40), 'metal')
    for y in (.10, .55, 1.00, 1.45):
        box(p, (0, y, 0), (1.76, .04, .40), 'metal')
        quad(p, (0, y, .201), X, Y, 1.70, .03, 'eye', ao=.2)
    # Pill packs, tall tonic bottles, boxed kits, and small vials.
    pack_row(p, -.84, .84, .12, .01, .26, (.22, .18, .24, .18, .22, .16, .20, .18), ('accent', 'skin', 'primary'))
    bottle_row(p, -.82, .82, .57, .01, 7, .30, .06, ('hair', 'accent', 'skin'))
    pack_row(p, -.84, .84, 1.02, .01, .28, (.30, .24, .32, .26, .28, .22), ('skin', 'primary', 'accent'), label='eye')
    bottle_row(p, -.82, .82, 1.47, .01, 7, .20, .045, ('accent', 'eye', 'skin', 'hair'))
    box(p, (0, 2.00, .05), (1.40, .18, .04), 'eye')


@asset('ward_bed', 'Ward Bed and Curtain')
def ward_bed(p):
    box(p, (0, .32, 0), (.92, .10, 2.0), 'metal')
    for x in (-.40, .40):
        for z in (-.92, .92):
            box(p, (x, .16, z), (.06, .32, .06), 'metal')
    box(p, (0, .45, .05), (.88, .16, 1.90), 'skin')
    box(p, (0, .55, .32), (.92, .08, 1.30), 'accent')
    box(p, (0, .60, -.70), (.60, .12, .36), 'skin', up=V(0, 1, .4).normalized())
    box(p, (0, .70, -1.02), (.94, .76, .06), 'primary')
    for x in (-.48, .48):
        box(p, (x, .66, .30), (.03, .20, 1.0), 'metal')
    # The monitor arm and a drawn curtain on a ceiling rail close one side.
    rod(p, (.62, 0, -.95), (.62, 1.75, -.95), .03, 'metal', 4)
    box(p, (.62, 1.55, -.84), (.36, .28, .05), 'primary')
    box(p, (.62, 1.55, -.81), (.30, .22, .02), 'eye')
    box(p, (-.70, 2.25, 0), (.04, .04, 2.10), 'metal')
    # The curtain is drawn back to the head, so the bed is open to the aisle.
    for i, z in enumerate((-.92, -.80, -.68)):
        box(p, (-.70 + (.03 if i % 2 else -.02), 1.30, z), (.06, 1.84, .14), 'hair')


@asset('med_cabinet', 'Ward Medicine Station')
def med_cabinet(p):
    box(p, (0, .45, 0), (1.20, .90, .46), 'secondary')
    box(p, (0, .92, .01), (1.24, .05, .50), 'skin')
    box(p, (-.28, .94, .05), (.40, .03, .30), 'metal')
    box(p, (0, 1.62, -.10), (1.20, .90, .26), 'primary')
    for x in (-.30, .30):
        box(p, (x, 1.62, .04), (.54, .80, .02), 'hair')
        for y in (1.40, 1.68, 1.92):
            box(p, (x, y, -.02), (.44, .03, .16), 'metal')
            box(p, (x - .10, y + .07, -.02), (.10, .12, .08), 'accent')
            box(p, (x + .12, y + .06, -.02), (.08, .10, .08), 'skin')
    box(p, (0, 2.20, -.10), (.30, .10, .10), 'eye')
    box(p, (0, 2.20, -.10), (.10, .30, .10), 'eye')
    quad(p, (.30, .45, .231), X, Y, .50, .70, 'accent')


@asset('bed_platform', 'Platform Bed and Side Table')
def bed_platform(p):
    box(p, (0, .14, 0), (1.56, .28, 2.10), 'secondary')
    box(p, (0, .36, .03), (1.46, .18, 1.98), 'skin')
    # The duvet lies on the mattress. Its fold and the pillows rest on top.
    box(p, (0, .49, .32), (1.48, .08, 1.40), 'accent')
    box(p, (0, .55, -.30), (1.50, .05, .22), 'accent', ao=.08)
    for x in (-.38, .38):
        box(p, (x, .52, -.72), (.58, .12, .34), 'skin')
    box(p, (0, .75, -1.02), (1.56, .90, .06), 'primary')
    box(p, (0, 1.12, -.98), (1.40, .03, .02), 'eye')
    box(p, (-1.08, .24, -.80), (.46, .48, .40), 'primary')
    spindle(p, -1.08, -.86, [(.10, .48), (.03, .52), (.03, .80)], 'metal', 5)
    spindle(p, -1.08, -.86, [(.06, .80), (.13, .96), (.07, 1.00)], 'eye', 6)
    box(p, (-1.02, .495, -.68), (.18, .03, .12), 'hair')


@asset('bunk_capsule', 'Stacked Capsule Bunk')
def bunk(p):
    for x in (-.58, .58):
        box(p, (x, 1.10, 0), (.06, 2.20, 2.06), 'primary')
    box(p, (0, 1.10, -1.00), (1.22, 2.20, .06), 'primary')
    box(p, (0, 2.22, 0), (1.22, .06, 2.06), 'secondary')
    for y in (.30, 1.36):
        box(p, (0, y, 0), (1.10, .10, 2.0), 'secondary')
        box(p, (0, y + .11, .02), (1.04, .12, 1.92), 'skin')
        box(p, (0, y + .20, .30), (1.06, .08, 1.30), 'accent')
        box(p, (0, y + .22, -.75), (.60, .10, .30), 'skin')
        box(p, (0, y + .62, -.95), (.60, .05, .03), 'eye')
    # The ladder and a pulled curtain mark the open side.
    for x in (.40, .58):
        box(p, (x, 1.10, 1.04), (.04, 2.20, .04), 'metal')
    for y in (.50, .85, 1.20, 1.60, 1.95):
        box(p, (.49, y, 1.04), (.18, .03, .03), 'metal')
    box(p, (-.30, 1.60, 1.04), (.50, 1.0, .04), 'hair')
    box(p, (0, .14, -.02), (1.10, .28, 1.90), 'secondary')
    box(p, (0, .14, 1.0), (.70, .12, .04), 'eye')


@asset('kitchen_unit', 'Galley Kitchen Unit')
def kitchen(p):
    box(p, (-.25, .45, 0), (1.50, .90, .60), 'secondary')
    box(p, (-.25, .92, .01), (1.54, .05, .62), 'skin')
    for x in (-.75, -.25, .25):
        quad(p, (x, .45, .301), X, Y, .46, .78, 'primary')
    box(p, (-.70, .94, .05), (.46, .02, .36), 'metal')
    box(p, (.12, .955, .02), (.56, .02, .44), 'hair')
    for x, z in ((-.02, -.08), (.24, .12)):
        spindle(p, x, z, [(.09, .97), (.09, 1.06)], 'accent', 6)
    spindle(p, -.40, -.10, [(.08, .945), (.09, 1.10), (.04, 1.16)], 'metal', 6)
    # Upper cabinets, a lit hood, and a tall fridge at the east end.
    box(p, (-.25, 1.75, -.12), (1.50, .62, .36), 'primary')
    box(p, (-.25, 1.40, -.27), (1.50, .40, .06), 'hair')
    box(p, (.12, 1.40, -.12), (.56, .10, .34), 'metal')
    box(p, (.12, 1.34, -.04), (.40, .02, .10), 'eye')
    box(p, (.80, 1.0, 0), (.60, 2.0, .60), 'skin')
    box(p, (.80, 1.30, .31), (.50, .02, .02), 'metal')
    box(p, (.60, 1.0, .31), (.03, .50, .03), 'metal')
    box(p, (.80, 1.86, .31), (.22, .08, .02), 'eye')


@asset('sofa_nook', 'Sofa, Rug, and Low Table')
def sofa(p):
    box(p, (0, .01, .20), (2.20, .02, 1.50), 'hair')
    box(p, (0, .22, -.30), (1.90, .30, .70), 'accent')
    box(p, (0, .55, -.58), (1.90, .50, .18), 'accent', up=V(0, 1, -.15).normalized())
    for x in (-.98, .98):
        box(p, (x, .34, -.30), (.18, .48, .74), 'accent')
    for x in (-.45, .45):
        box(p, (x, .43, -.25), (.82, .12, .58), 'skin')
    box(p, (-.55, .62, -.40), (.30, .30, .10), 'eye', up=V(0, 1, -.3).normalized())
    box(p, (0, .34, .55), (.90, .05, .50), 'primary')
    for x in (-.38, .38):
        box(p, (x, .16, .55), (.06, .32, .42), 'metal')
    spindle(p, -.20, .50, [(.04, .37), (.04, .46)], 'eye', 6)
    box(p, (.20, .38, .60), (.30, .04, .20), 'skin')
    # An arc lamp leans over the sofa end.
    spindle(p, 1.05, .45, [(.16, 0), (.03, .05), (.03, .10)], 'metal', 6)
    p.tube([V(1.05, .10, .45), V(1.05, 1.40, .40), V(.90, 1.80, .10), V(.60, 1.75, -.10)],
           [.025] * 4, 4, 'metal', up=Z)
    spindle(p, .60, -.10, [(.04, 1.75), (.14, 1.62), (.12, 1.60)], 'eye', 6)


@asset('desk_rig', 'Home Terminal Desk')
def desk_rig(p):
    box(p, (0, .74, -.15), (1.40, .05, .64), 'skin')
    for x in (-.66, .66):
        box(p, (x, .36, -.15), (.05, .72, .60), 'metal')
    for x, yaw in ((-.32, .25), (.32, -.25)):
        right = V(cos(yaw), 0, sin(yaw))
        box(p, (x, 1.08, -.36), (.58, .36, .04), 'primary', right=right)
        box(p, (x, 1.08, -.335), (.52, .30, .02), 'eye', right=right)
    rod(p, (0, .77, -.42), (0, .90, -.42), .03, 'metal', 4)
    box(p, (0, .78, -.02), (.50, .02, .16), 'metal')
    box(p, (.55, .25, -.22), (.22, .46, .46), 'secondary')
    box(p, (.55, .25, .01), (.03, .40, .02), 'accent')
    # The gaming chair turns toward the desk.
    spindle(p, 0, .42, [(.30, 0), (.04, .06), (.04, .42)], 'metal', 5)
    box(p, (0, .46, .42), (.52, .10, .50), 'accent')
    box(p, (0, .90, .66), (.48, .80, .10), 'accent', up=V(0, 1, .18).normalized())
    box(p, (0, .92, .71), (.20, .50, .02), 'secondary', up=V(0, 1, .18).normalized())


@asset('screen_wall', 'Control Screen Wall')
def screen_wall(p):
    box(p, (0, 1.10, 0), (2.80, 1.70, .10), 'secondary')
    box(p, (0, .14, .02), (2.80, .28, .14), 'metal')
    for row, y in enumerate((.70, 1.26)):
        for i, x in enumerate((-.92, 0, .92)):
            quad(p, (x, y, .051), X, Y, .84, .50, 'hair' if (i + row) % 2 else 'eye')
            for k in range(2):
                quad(p, (x - .18 + .28 * k, y - .10 + .14 * k, .053), X, Y, .28, .06, 'accent')
    # A map pane with route marks fills the top band.
    quad(p, (0, 1.78, .051), X, Y, 2.60, .24, 'hair')
    for x in (-.95, -.25, .45, 1.05):
        quad(p, (x, 1.78, .053), X, Y, .16, .10, 'eye')


@asset('server_rack', 'Twin Server Racks')
def server_rack(p):
    for x in (-.31, .31):
        box(p, (x, 1.05, 0), (.58, 2.10, .80), 'secondary')
        quad(p, (x, 1.05, .401), X, Y, .50, 1.96, 'hair')
        for i in range(6):
            y = .30 + i * .30
            quad(p, (x - .10, y, .403), X, Y, .24, .03, 'eye' if (i + int(x > 0)) % 3 else 'accent')
            quad(p, (x + .16, y, .403), X, Y, .04, .04, 'accent')
    for x in (-.45, -.20, .20):
        p.tube([V(x, 2.10, -.20), V(x, 2.34, -.22), V(x + .05, 2.48, -.34)], [.03] * 3, 4, 'hair', up=Z)


@asset('plant_cluster', 'Potted Plant Cluster')
def plants(p):
    for x, z, r, h in ((-.32, .02, .20, .42), (.18, -.08, .16, .34), (.38, .16, .12, .26)):
        spindle(p, x, z, [(r * .8, 0), (r, h), (r * 1.08, h + .03)], 'primary', 6)
        spindle(p, x, z, [(r * .96, h + .01), (r * .96, h + .02)], 'secondary', 6)
    for x, z, leaves, size in ((-.32, .02, 5, .70), (.18, -.08, 4, .50), (.38, .16, 3, .32)):
        for i in range(leaves):
            a = 2 * pi * i / leaves + x
            tip = V(x + cos(a) * size * .45, .40 + size, z + sin(a) * size * .45)
            p.tube([V(x, .40, z), V(x + cos(a) * size * .18, .40 + size * .7, z + sin(a) * size * .18), tip],
                   [.05, .07, .01], 4, 'accent', up=Y)


@asset('neon_wall_sign', 'Neon Bowl Wall Sign')
def neon_sign(p):
    box(p, (0, .50, -.02), (1.40, 1.0, .04), 'secondary')
    for x in (-.66, .66):
        box(p, (x, .50, .01), (.04, .96, .04), 'metal')
    # A tilted bowl, two chopsticks, and a lit underline.
    arc = [(-.40, .52), (-.30, .34), (-.10, .24), (.10, .24), (.30, .34), (.40, .52)]
    for (x0, y0), (x1, y1) in zip(arc, arc[1:]):
        rod(p, (x0, y0, .04), (x1, y1, .04), .025, 'eye', 4)
    rod(p, (-.42, .52, .04), (.42, .52, .04), .025, 'eye', 4)
    rod(p, (.06, .58, .04), (.40, .88, .04), .02, 'accent', 4)
    rod(p, (.16, .56, .04), (.52, .82, .04), .02, 'accent', 4)
    for x in (-.20, -.04, .12):
        rod(p, (x, .58, .04), (x + .04, .78, .04), .018, 'hair', 4)
    rod(p, (-.50, .12, .04), (.50, .12, .04), .02, 'accent', 4)


# ---- Street grime --------------------------------------------------------------------

@asset('poster_wall', 'Layered Poster Wall')
def posters(p):
    sheets = ((-.62, 1.55, .70, .96, 'skin'), (.12, 1.70, .62, .82, 'accent'), (.70, 1.30, .56, .74, 'eye'),
              (-.40, .62, .84, .58, 'hair'), (.42, .55, .66, .62, 'primary'), (-.02, 1.08, .40, .52, 'skin'))
    for i, (x, y, w, h, role) in enumerate(sheets):
        quad(p, (x, y, .004 * i), X, Y, w, h, role, ao=.04 * (i % 2))
        quad(p, (x, y + h * .30, .004 * i + .002), X, Y, w * .70, h * .12, 'secondary' if role != 'secondary' else 'eye')
    # A curled corner, a peeled strip, and two sprayed tags sit on top.
    p.slab([V(.98, 1.62, .03), V(.98, 1.38, .03), V(.80, 1.62, .03)], .02, 'skin', normal=Z, back=True)
    p.slab([V(-.97, .40, .03), V(-.80, .40, .03), V(-.97, .62, .03)], .02, 'hair', normal=Z, back=True)
    # A flat sprayed tag and an underline sit on top, so no stroke stands off the wall.
    text(p, 'ZX', -.50, 1.06, .040, .30, 'eye', weight=.22)
    stroke(p, (.30, .30), (.92, .36), .05, .041, 'accent')


@asset('graffiti_shutter', 'Tagged Roller Shutter')
def shutter(p):
    box(p, (0, 1.15, 0), (3.40, 2.30, .06), 'secondary')
    box(p, (0, 2.46, .04), (3.60, .32, .30), 'metal')
    for x in (-1.75, 1.75):
        box(p, (x, 1.15, .02), (.10, 2.30, .12), 'metal')
    for i in range(9):
        quad(p, (0, .14 + i * .25, .031), X, Y, 3.40, .03, 'metal')
    # A thick tag with a drop shadow, spray drips, a sprayed arrow, and sticker plates cover the slats.
    text(p, 'HEX9', -.30, 1.20, .040, .74, 'hair', weight=.30)
    text(p, 'HEX9', -.34, 1.24, .052, .74, 'eye', weight=.24)
    for x, y0, y1 in ((-1.05, .62, .30), (-.52, .70, .44), (.20, .66, .22), (.62, .72, .50)):
        stroke(p, (x, y0), (x, y1), .03, .050, 'eye')
    stroke(p, (.95, 1.95), (1.50, 1.55), .08, .050, 'accent')
    stroke(p, (1.50, 1.55), (1.30, 1.50), .08, .051, 'accent')
    stroke(p, (1.50, 1.55), (1.42, 1.75), .08, .051, 'accent')
    for x, y, w, h, role in ((1.20, .70, .30, .22, 'skin'), (1.45, .95, .18, .26, 'accent'), (-1.35, 1.95, .26, .18, 'skin')):
        quad(p, (x, y, .045), X, Y, w, h, role, ao=.1)
    box(p, (0, .10, .07), (.12, .14, .06), 'accent')


@asset('trash_pile', 'Bagged Trash Heap')
def trash(p):
    bags = ((-.70, .10, .28, 'hair'), (-.30, .28, .32, 'secondary'), (.05, -.05, .26, 'hair'),
            (-.55, -.32, .24, 'primary'), (.40, .30, .22, 'secondary'))
    for x, z, r, role in bags:
        spindle(p, x, z, [(.06, 0), (r * .95, r * .35), (r, r * 1.05), (r * .50, r * 1.70), (.05, r * 1.95)], role, 5)
    box(p, (.30, .17, -.25), (.50, .34, .40), 'skin', right=V(cos(.3), 0, sin(.3)))
    box(p, (.36, .48, -.22), (.36, .28, .32), 'skin', right=V(cos(-.4), 0, sin(-.4)))
    # A wheeled bin stands at the end with its lid propped open.
    box(p, (.86, .46, .02), (.64, .92, .62), 'primary', taper=(1.06, 1.06))
    box(p, (.86, .99, -.06), (.68, .06, .66), 'accent', up=V(0, 1, .45).normalized())
    for x, z, a in ((-.05, .52, 0), (.52, .48, 1.2), (-.92, -.40, .6)):
        rod(p, (x, .04, z), (x + .14 * cos(a), .04, z + .14 * sin(a)), .035, 'metal', 5)


@asset('junk_pile', 'Scrap Junk Heap')
def junk(p):
    for x, z, y in ((-.62, .20, 0), (-.62, .20, .22), (.10, .38, 0)):
        spindle(p, x, z, [(.20, y), (.33, y + .02), (.33, y + .20), (.20, y + .22)], 'secondary', 8)
        spindle(p, x, z, [(.14, y + .03), (.14, y + .19)], 'metal', 6)
    box(p, (.55, .42, -.30), (.80, .56, .08), 'secondary', up=V(0, 1, -.35).normalized())
    box(p, (.55, .42, -.25), (.70, .46, .02), 'hair', up=V(0, 1, -.35).normalized())
    rod(p, (.30, .30, -.21), (.75, .58, -.20), .012, 'eye', 4)
    for x0, z0, x1, z1, y in ((-.95, -.45, .40, -.10, .06), (-.80, -.30, .20, .30, .14), (-.40, -.55, .95, -.62, .05)):
        rod(p, (x0, y, z0), (x1, y + .04, z1), .05, 'metal', 6)
    box(p, (-.20, .55, -.40), (.90, .06, 1.0), 'primary', up=V(.55, 1, 0).normalized())
    box(p, (.85, .22, .32), (.44, .44, .44), 'skin')
    box(p, (.85, .45, .32), (.30, .02, .30), 'accent')


@asset('tarp_canopy', 'Patched Tarp Canopy')
def tarp(p):
    poles = ((-1.90, -1.40, 2.80), (1.90, -1.40, 2.80), (-1.90, 1.40, 2.45), (1.90, 1.40, 2.45))
    for x, z, h in poles:
        rod(p, (x, 0, z), (x, h + .05, z), .045, 'metal', 5)
        spindle(p, x, z, [(.16, 0), (.16, .08)], 'secondary', 6)
    rows = []
    for j in range(3):
        t = j / 2
        z = -1.40 + 2.80 * t
        edge_y = 2.85 + (2.50 - 2.85) * t
        sag = .18 if j == 1 else 0
        rows.append([V(-1.95 + 3.90 * i / 4, edge_y - sag - .16 * sin(pi * i / 4), z) for i in range(5)])
    p.loft(rows, 'primary', closed=False, two_sided=True, thickness=.006)
    # A patch and a bulb string hang under the front edge.
    p.loft([[V(.30, 2.62, .10), V(1.05, 2.58, .10)], [V(.30, 2.52, .75), V(1.05, 2.48, .75)]],
           'accent', closed=False, two_sided=True, thickness=.006)
    for i in range(5):
        x = -1.6 + .8 * i
        box(p, (x, 2.30 - .06 * sin(pi * i / 4), 1.38), (.08, .10, .08), 'eye')
    rod(p, (-1.90, 2.36, 1.38), (1.90, 2.36, 1.38), .01, 'metal', 4)


@asset('cable_span', 'Overhead Cable Span')
def cable_span(p):
    half = 3.30
    for x in (-half, half):
        box(p, (x, 1.42, 0), (.04, .30, .80), 'metal')
        rod(p, (x, 1.42, -.30), (x * .97, 1.42, -.30), .03, 'metal', 4)
    cables = ((-.30, 1.48, .42, 'hair'), (-.10, 1.40, .55, 'secondary'), (.10, 1.50, .30, 'primary'),
              (.30, 1.36, .48, 'hair'))
    for z, y, sag, role in cables:
        points = [V(-half + 2 * half * i / 6, y - sag * sin(pi * i / 6), z) for i in range(7)]
        p.tube(points, [.022] * 7, 4, role, up=Z)
    # Lanterns and a small sign hang from the low cable.
    for x, role in ((-1.65, 'accent'), (0, 'eye'), (1.65, 'accent')):
        y = 1.40 - .55 * sin(pi * (x + half) / (2 * half))
        rod(p, (x, y, -.10), (x, y - .26, -.10), .008, 'metal', 4)
        spindle(p, x, -.10, [(.05, y - .26), (.14, y - .40), (.13, y - .58), (.05, y - .70)], role, 6)
    box(p, (.85, .20, -.10), (.50, .40, .04), 'accent')
    box(p, (.85, .20, -.07), (.36, .10, .02), 'eye')
    rod(p, (.85, .40, -.10), (.85, .86, -.10), .008, 'metal', 4)


@asset('holo_landmark', 'Koi Hologram Landmark')
def holo(p):
    # Upgraded octagonal holographic pool plinth with projector fins and 5 concentric ripple rings.
    spindle(p, 0, 0, [(1.30, 0), (1.30, .36), (1.12, .50), (1.04, .88), (1.16, 1.02)], 'secondary', 8)
    spindle(p, 0, 0, [(1.32, .22), (1.32, .32)], 'eye', 8)
    spindle(p, 0, 0, [(1.18, .92), (1.18, .99)], 'accent', 8)
    spindle(p, 0, 0, [(.62, 1.02), (.36, 1.14), (.08, 1.20)], 'metal', 8)
    for k in range(6):
        ang = k * pi / 3
        p.prism(V(.98 * cos(ang), 1.00, .98 * sin(ang)), V(.40 * cos(ang), 1.38, .40 * sin(ang)), .035, .016, 4, 'eye', up=Y)
    for r, y, role in ((.65, 1.16, 'eye'), (1.05, 1.26, 'accent'), (1.45, 1.38, 'eye'),
                       (1.82, 1.54, 'skin'), (1.28, 2.15, 'eye')):
        n = 16
        inner = [V(r * .88 * cos(2 * pi * i / n), y, r * .88 * sin(2 * pi * i / n)) for i in range(n)]
        outer = [V(r * cos(2 * pi * i / n), y, r * sin(2 * pi * i / n)) for i in range(n)]
        p.loft([inner, outer], role, two_sided=True, thickness=.014, ao=.2)

    # Two rising holographic water-spiral ribbons framing the koi.
    for phase, role in ((0.0, 'eye'), (pi, 'accent')):
        r_pts = [V((1.65 - .30 * (i / 18)) * cos(phase + i * .36), 1.50 + i * .34,
                   (1.65 - .30 * (i / 18)) * sin(phase + i * .36)) for i in range(19)]
        p.tube(r_pts, [.045 - .022 * (i / 18) for i in range(19)], 4, role, up=Y, cap_start=True, cap_end=True)

    # Detailed twin koi/dragon spirits chasing in a rising double-helix spiral: 16 segments, 8-sided sculpted bodies,
    # sweeping luminous horns & whiskers, gill ridges, eyes, pleated dorsal/pectoral/pelvic fins, and forked ribbon tails.
    profile = (.12, .26, .38, .46, .48, .46, .42, .37, .31, .25, .20, .15, .11, .08, .06)
    for start, y0, body_role, band_role in ((0.0, 2.95, 'skin', 'accent'), (pi, 4.55, 'accent', 'skin')):
        n_seg = len(profile)
        path, radii = [], []
        for i in range(n_seg):
            a = start + i * .20
            rad_orbit = 1.46 - .06 * sin(i * .45)
            path.append(V(rad_orbit * cos(a), y0 + i * .21 + .16 * sin(i * .65), rad_orbit * sin(a)))
            w = profile[i]
            radii.append((w * .74, w * 1.06))
        bands = [band_role if i in (2, 3, 7, 8, 11) else ('eye' if i in (5, 13) else body_role) for i in range(n_seg - 1)]
        p.tube(path, radii, 8, body_role, up=Y, band_regions=bands,
               tip_start=path[0] - (path[1] - path[0]).normalized() * .42, cap_end=True)

        head = path[0]
        fwd = (path[0] - path[1]).normalized()
        side = Y.cross(fwd).normalized()
        up_h = fwd.cross(side).normalized()
        # Eyes, gill plates, sweeping Synty 03.png dragon horns, and elongated flowing glowing whiskers.
        for s in (-1, 1):
            box(p, head + fwd * .04 + side * (s * .17) + up_h * .09, (.09, .09, .09), 'eye')
            box(p, path[2] + side * (s * .30), (.05, .34, .22), 'eye', right=side, up=up_h)
            horn = [
                head - fwd * .04 + side * (s * .14) + up_h * .16,
                head - fwd * .26 + side * (s * .26) + up_h * .46,
                head - fwd * .58 + side * (s * .34) + up_h * .84,
            ]
            p.tube(horn, [.036, .022, .009], 5, 'eye', up=up_h, cap_end=True)
            barb = [
                head + fwd * .30 + side * (s * .12) - up_h * .05,
                head + fwd * .48 + side * (s * .46) - up_h * .14,
                head + fwd * .28 + side * (s * .84) - up_h * .30,
                head - fwd * .06 + side * (s * 1.06) - up_h * .44,
            ]
            p.tube(barb, [.026, .020, .014, .007], 4, 'eye', up=up_h, cap_end=True)

            # Flared multi-strip pectoral fin.
            p_root = path[4] + side * (s * .34) - up_h * .12
            p_back = path[6] + side * (s * .30) - up_h * .14
            p_mid1 = p_root + side * (s * .44) - fwd * .12 - up_h * .16
            p_mid2 = p_back + side * (s * .52) - fwd * .28 - up_h * .20
            p_tip1 = p_root + side * (s * .78) - fwd * .32 - up_h * .26
            p_tip2 = p_back + side * (s * .74) - fwd * .58 - up_h * .30
            p.loft([[p_root, p_back], [p_mid1, p_mid2], [p_tip1, p_tip2]], 'eye',
                   band_regions=['eye', band_role], closed=False, two_sided=True, thickness=.012)
            # Smaller pelvic fin.
            v_root = path[8] + side * (s * .22) - up_h * .22
            v_tip = v_root + side * (s * .32) - fwd * .36 - up_h * .24
            p.loft([[v_root, path[9] + side * (s * .18) - up_h * .20],
                    [v_tip, v_tip - fwd * .18 + side * (s * .06)]], 'eye',
                   closed=False, two_sided=True, thickness=.01)

        # Flowing pleated dorsal fin along segments 4..10.
        d_base = [path[k] + Y * (profile[k] * .95) for k in range(4, 11)]
        d_mid = [path[k] + Y * (profile[k] * 1.45 + .22 * sin((k - 4) * .55)) - fwd * .12 for k in range(4, 11)]
        d_top = [path[k] + Y * (profile[k] * 1.85 + .42 * sin((k - 4) * .52)) - fwd * .28 for k in range(4, 11)]
        p.loft([d_base, d_mid, d_top], 'eye', band_regions=[band_role, 'eye'], closed=False, two_sided=True, thickness=.012)

        # Dramatic sweeping forked ribbon tail fan (upper and lower lobes).
        tail = path[-1]
        back = (path[-1] - path[-2]).normalized()
        t_side = Y.cross(back).normalized()
        for lobe in (1, -1):
            r0 = [tail - Y * .03, tail + Y * (lobe * .06)]
            r1 = [tail + back * .55 + Y * (lobe * .18) + t_side * (lobe * .10),
                  tail + back * .52 + Y * (lobe * .52) + t_side * (lobe * .14)]
            r2 = [tail + back * 1.18 + Y * (lobe * .34) - t_side * (lobe * .06),
                  tail + back * 1.28 + Y * (lobe * .92) - t_side * (lobe * .10)]
            r3 = [tail + back * 1.65 + Y * (lobe * .52) + t_side * (lobe * .08),
                  tail + back * 1.72 + Y * (lobe * 1.05) + t_side * (lobe * .06)]
            p.loft([r0, r1, r2, r3], 'eye', band_regions=[band_role, 'eye', 'skin'],
                   closed=False, two_sided=True, thickness=.012)

    # Rising holographic bubbles and tiny light orbs spiraling up the center.
    bubbles = ((.34, 2.2, .22, .12), (-.28, 2.9, -.18, .09), (.18, 3.6, -.32, .14),
               (-.14, 4.3, .28, .10), (.38, 5.0, -.12, .13), (-.30, 5.7, -.26, .09),
               (.12, 6.4, .24, .15), (-.20, 7.0, -.10, .11), (.04, 7.5, .06, .16))
    for k, (x, y, z, r) in enumerate(bubbles):
        spindle(p, x, z, [(.01, y - r), (r, y), (.01, y + r)], 'eye' if k % 2 == 0 else 'accent', 6)


@asset('billboard_wide', 'Roof Scaffold Billboard')
def billboard_wide(p):
    for x in (-2.20, 2.20):
        for z in (-.40, .40):
            box(p, (x, .80, z), (.12, 1.60, .12), 'metal')
        rod(p, (x, .10, -.40), (x, 1.55, .40), .035, 'metal', 4)
    box(p, (0, 1.60, .55), (6.0, .06, .60), 'metal')
    box(p, (0, 3.20, 0), (6.20, 3.20, .30), 'secondary')
    quad(p, (0, 3.20, .151), X, Y, 5.90, 2.90, 'hair')
    # The ad shows a steaming bowl, a lit tagline, and a price block.
    p.plate(V(-1.40, 3.20, .152), Z, Y, 2.40, 2.40, .02, 'primary', corner=1.0, shrink=.96)
    arc = [(-2.40, 3.30), (-2.15, 2.70), (-1.40, 2.42), (-.65, 2.70), (-.40, 3.30)]
    p.tube([V(x, y, .19) for x, y in arc], [.06] * 5, 4, 'eye', up=Z)
    rod(p, (-2.50, 3.30, .19), (-.30, 3.30, .19), .06, 'eye', 4)
    for x in (-1.80, -1.40, -1.00):
        p.tube([V(x, 3.45, .19), V(x + .14, 3.75, .19), V(x - .06, 4.10, .19)], [.04] * 3, 4, 'skin', up=Z)
    for y, w in ((3.95, 2.20), (3.45, 1.70), (2.95, 2.00)):
        quad(p, (1.45, y, .154), X, Y, w, .26, 'accent')
    quad(p, (2.10, 2.30, .156), X, Y, .90, .50, 'eye')
    for x in (-2.0, 0, 2.0):
        box(p, (x, 1.70, .80), (.20, .12, .14), 'eye', up=V(0, 1, -.6).normalized())


@asset('billboard_tower', 'Vertical Glyph Billboard')
def billboard_tower(p):
    for y in (.60, 3.50, 6.40):
        box(p, (0, y, -.18), (.90, .14, .16), 'metal')
    box(p, (0, 3.50, .05), (1.40, 7.0, .30), 'secondary')
    quad(p, (0, 3.50, .201), X, Y, 1.24, 6.80, 'hair')
    box(p, (0, 7.06, .05), (1.50, .12, .36), 'accent')
    for x in (-.72, .72):
        box(p, (x, 3.50, .18), (.04, 6.90, .04), 'eye')
    # Six stacked glyphs alternate in two colours.
    for i in range(6):
        y = .75 + i * 1.10
        role = 'eye' if i % 2 else 'accent'
        quad(p, (0, y + .30, .203), X, Y, .80, .12, role)
        quad(p, (-.18 + .36 * (i % 2), y, .203), X, Y, .12, .70, role)
        quad(p, (0, y - .22, .203), X, Y, .56 if i % 3 else .80, .12, role)


@asset('puddle_set', 'Rain Puddle Set')
def puddles(p):
    # Subtle dark damp-asphalt puddles with recessed drain grating (replaces harsh blue sticker slabs).
    for cx, cz, rx, rz, seed in ((-.80, -.36, .52, .34, 0), (.56, .28, .62, .36, 1), (-.18, .62, .34, .24, 2)):
        outline = []
        for i in range(8):
            a = 2 * pi * i / 8
            wobble = 1 + .15 * sin(3 * a + seed * 1.7)
            outline.append(V(cx + rx * wobble * cos(a), 0, cz - rz * wobble * sin(a)))
        p.slab(outline, .004, 'secondary', normal=Y, shrink=.97, ao=-.22)


@asset('market_stall', 'Produce Market Stall')
def stall(p):
    box(p, (0, .40, .20), (2.0, .80, .80), 'secondary')
    box(p, (0, .82, .22), (2.06, .04, .86), 'skin')
    for i, x in enumerate((-.62, 0, .62)):
        box(p, (x, .94, .30), (.56, .20, .50), 'primary', up=V(0, 1, .25).normalized())
        for k in range(3):
            spindle(p, x - .16 + .16 * k, .32 - .08 * k,
                    [(.04, 1.0), (.09, 1.05), (.04, 1.12)], GOODS[(i + k) % 3], 5)
    for x in (-.95, .95):
        rod(p, (x, 0, -.55), (x, 2.35, -.55), .035, 'metal', 4)
    box(p, (0, 2.30, .02), (2.30, .05, 1.30), 'accent', up=V(0, 1, .30).normalized())
    box(p, (0, 2.00, -.50), (1.20, .26, .04), 'eye')
    rod(p, (.50, 2.15, .30), (.50, 1.55, .30), .008, 'metal', 4)
    spindle(p, .50, .30, [(.03, 1.36), (.12, 1.42), (.10, 1.55)], 'metal', 6)
    spindle(p, -.50, .40, [(.05, 1.80), (.10, 1.92), (.03, 2.08)], 'eye', 6)


@asset('bench_planter', 'Planter with Twin Benches')
def bench_planter(p):
    # Synty Cyber City chamfered planter plinth with glowing accent reveal, slatted benches,
    # holographic emitter ring, and sculpted cyber cherry-blossom tree.
    box(p, (0, .06, 0), (2.46, .12, .72), 'secondary', corner=.05)
    box(p, (0, .32, 0), (2.38, .44, .64), 'primary', corner=.06)
    box(p, (0, .57, 0), (2.46, .06, .72), 'skin', corner=.04)
    quad(p, (0, .602, 0), X, -Z, 2.22, .50, 'secondary')
    # Glowing emitter ring cradling the trunk base.
    spindle(p, 0, 0, [(.38, .59), (.38, .64)], 'eye', 8)
    bio_tree(p, 0, 0, .60, 2.38)
    # Sleek chamfered dark tech end-cap bollards with crisp cyan LED trim (no bulky pink rock blobs).
    for x in (-.94, .94):
        box(p, (x, .68, 0), (.24, .18, .48), 'secondary', corner=.04)
        box(p, (x, .78, 0), (.20, .025, .42), 'eye')
    # Twin cantilevered slatted cyber benches with angled steel brackets & under-bench LED strip.
    for side in (-1, 1):
        for k in range(3):
            box(p, (0, .44, side * (.44 + k * .11)), (2.22, .05, .085), 'skin', corner=.015)
        for x in (-.92, 0.0, .92):
            box(p, (x, .21, side * .55), (.08, .42, .28), 'metal', corner=.02)
            rod(p, (x, .24, side * .32), (x, .40, side * .64), .024, 'secondary', 4)
        box(p, (0, .38, side * .71), (2.06, .03, .02), 'eye')


@asset('court_parapet', 'Court Edge Parapet Bench')
def parapet(p):
    box(p, (0, .45, .20), (4.0, .90, .30), 'primary')
    box(p, (0, .93, .20), (4.06, .06, .40), 'skin')
    for x in (-1.50, -.50, .50, 1.50):
        spindle(p, x, .20, [(.10, .96), (.18, 1.10), (.06, 1.24)], 'accent', 5)
    # A tag runs along the outer face. The bench faces the court.
    tag = [(-1.70, .30), (-1.40, .70), (-1.10, .35), (-.80, .72), (-.50, .38)]
    p.tube([V(x, y, .36) for x, y in tag], [.03] * len(tag), 4, 'eye', up=Z)
    box(p, (-.30, .45, -.20), (3.20, .08, .40), 'secondary')
    for x in (-1.60, -.30, 1.0):
        box(p, (x, .21, -.20), (.08, .42, .36), 'metal')
    quad(p, (-.30, .38, -.401), -X, Y, 3.0, .03, 'eye')
    box(p, (1.62, .55, -.10), (.56, 1.10, .20), 'secondary')
    box(p, (1.62, .82, -.205), (.40, .30, .02), 'eye')


# ---- Vehicles ------------------------------------------------------------------------

def hover_pads(p, half_x, half_z, radius=.20):
    for x in (-half_x, half_x):
        for z in (-half_z, half_z):
            spindle(p, x, z, [(radius * .7, 0), (radius, .08)], 'eye', 6)


def hover_coupe(p, length, width, cabin_height, cabin_shift):
    """Synty Cyber City sleek faceted spinner hull on shrouded thruster pods. Nose points to +Z."""
    # Four shrouded vectored hover-thruster pods with glowing cyan lift cores.
    for sx in (-1, 1):
        for sz in (-1, 1):
            px, pz = sx * width * .40, sz * length * .31
            spindle(p, px, pz, [(.14, 0), (.21, .06), (.22, .14)], 'metal', 8)
            spindle(p, px, pz, [(.13, 0), (.16, .04)], 'eye', 8)
            box(p, (px, .24, pz), (.34, .20, .68), 'secondary', corner=.06)
    # Multi-station tapered cyber-spinner hull (replaces flat rectangular box!).
    hl, hw = length / 2, width / 2
    stations = (
        (-hl, .24, .60, hw * .78, hw * .68),
        (-hl * .78, .18, .66, hw * .98, hw * .86),
        (-hl * .22, .18, .66, hw, hw * .88),
        (hl * .36, .18, .58, hw * .98, hw * .84),
        (hl * .78, .20, .46, hw * .90, hw * .74),
        (hl, .24, .38, hw * .70, hw * .56),
    )
    hull_rings = []
    for z, y0, y1, wb, wt in stations:
        ym = y0 + (y1 - y0) * .54
        hull_rings.append([
            V(-wb * .88, y0, z), V(wb * .88, y0, z), V(wb, ym, z),
            V(wt, y1, z), V(-wt, y1, z), V(-wb, ym, z),
        ])
    p.loft(hull_rings, 'primary', cap_start=True, cap_end=True)
    # Lower armored chassis tray & raked front chin splitter.
    box(p, (0, .16, 0), (width * .78, .09, length * .86), 'secondary')
    box(p, (0, .20, hl - .04), (width * .84, .055, .32), 'metal', corner=.04)
    # Recessed hood vents.
    for k in range(3):
        box(p, (0, .54 - k * .025, hl * .44 + k * .16), (width * .48 - k * .05, .025, .06), 'secondary')
    # Raked multi-station canopy with dark structural pillars.
    rings = []
    for y, scale, z in ((.58, 1.0, cabin_shift), (.58 + cabin_height * .55, .82, cabin_shift - .08),
                        (.58 + cabin_height, .64, cabin_shift - .16)):
        w, d = width * .76 * scale, length * .46 * scale
        rings.append([V(sx * w / 2, y, z + sz * d / 2) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    p.loft(rings, 'hair', cap_end=True)
    for sx in (-1, 1):
        rod(p, (sx * width * .36, .60, cabin_shift + length * .22),
            (sx * width * .24, .58 + cabin_height, cabin_shift + length * .08), .024, 'secondary', 4)
        rod(p, (sx * width * .36, .60, cabin_shift - length * .22),
            (sx * width * .24, .58 + cabin_height, cabin_shift - length * .18), .024, 'secondary', 4)
        box(p, (sx * (hw + .01), .32, -length * .04), (.07, .11, length * .66), 'secondary', corner=.03)
        box(p, (sx * (hw + .045), .32, -length * .04), (.02, .035, length * .58), 'eye')
        # Twin rear thruster exhaust cones.
        p.prism(V(sx * .42, .34, -hl + .06), V(sx * .42, .34, -hl - .14), .13, .15, 8, 'metal', up=Y)
        quad(p, (sx * .42, .34, -hl - .142), -X, Y, .18, .18, 'eye')
    # Rear louvered engine deck, front headlamp blade, and wrap-around tail light bar.
    for k in range(4):
        box(p, (0, .64 - k * .018, cabin_shift - length * .24 - k * .15), (width * .56, .03, .08), 'metal',
            up=V(0, 1, .3).normalized())
    box(p, (0, .38, hl + .01), (width * .68, .055, .04), 'eye')
    box(p, (0, .48, -hl - .01), (width * .80, .075, .045), 'accent')


@asset('hover_sedan', 'Low Hover Sedan')
def sedan(p):
    hover_coupe(p, 4.20, 1.80, .46, -.20)
    box(p, (0, .58, -1.85), (1.40, .06, .30), 'secondary', up=V(0, 1, -.3).normalized())


@asset('hover_taxi', 'Hover Cab with Roof Light')
def taxi(p):
    # Synty Cyber City sleek faceted spinner cab: sculpted multi-station wedge hull, flared shrouded
    # thruster wheel-pods, louvered hood & rear engine deck, raked canopy with pillars, and glowing TAXI beacon.
    L, W = 3.86, 1.84
    # Four shrouded vectored hover-thruster wheel pods with glowing cyan core rings.
    for x in (-.78, .78):
        for z in (-1.24, 1.24):
            spindle(p, x, z, [(.15, 0), (.23, .07), (.24, .16)], 'metal', 8)
            spindle(p, x, z, [(.14, 0), (.18, .05)], 'eye', 8)
            box(p, (x, .26, z), (.40, .24, .72), 'secondary', corner=.07)
            for k in range(3):
                box(p, (x + (.21 if x > 0 else -.21), .26, z - .16 + k * .16), (.02, .12, .05), 'metal')
    # Sculpted tapered multi-station hull (replaces flat boxy rectangle!).
    hull_stations = (
        (-1.93, .26, .66, .72, .64),
        (-1.60, .20, .72, .88, .78),
        (-.60, .20, .72, .92, .82),
        (.65, .20, .64, .92, .80),
        (1.55, .22, .52, .84, .70),
        (1.94, .26, .42, .66, .54),
    )
    hull_rings = []
    for z, y0, y1, wb, wt in hull_stations:
        ym = y0 + (y1 - y0) * .52
        hull_rings.append([
            V(-wb * .88, y0, z), V(wb * .88, y0, z), V(wb, ym, z),
            V(wt, y1, z), V(-wt, y1, z), V(-wb, ym, z),
        ])
    p.loft(hull_rings, 'primary', cap_start=True, cap_end=True)
    # Recessed lower armored undertray & raked front chin splitter.
    box(p, (0, .18, 0), (W * .78, .10, L * .86), 'secondary')
    box(p, (0, .22, 1.92), (W * .84, .06, .34), 'metal', corner=.05)
    # Sleek flush twin hood louvers + recessed glowing cyber nose-vent strip (replaces chunky center hood block).
    for sx in (-1, 1):
        for k in range(3):
            box(p, (sx * .38, .585 - k * .022, 1.02 + k * .16), (.34, .016, .055), 'secondary',
                up=V(0, 1, .16).normalized())
    box(p, (0, .575, 1.24), (.12, .018, .66), 'metal', up=V(0, 1, .16).normalized())
    box(p, (0, .545, 1.62), (.42, .022, .05), 'eye', up=V(0, 1, .16).normalized())
    # Raked wrap-around faceted canopy with structural A/B/C pillars.
    rings = []
    for y, scale, z in ((.66, 1.0, -.12), (.96, .82, -.18), (1.20, .64, -.24)):
        w, d = W * .78 * scale, L * .46 * scale
        rings.append([V(sx * w / 2, y, z + sz * d / 2) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    p.loft(rings, 'hair', cap_end=True)
    for sx in (-1, 1):
        rod(p, (sx * .68, .66, .74), (sx * .46, 1.18, .32), .028, 'secondary', 4)
        rod(p, (sx * .68, .66, -.12), (sx * .47, 1.18, -.22), .026, 'secondary', 4)
        rod(p, (sx * .68, .66, -.96), (sx * .46, 1.18, -.78), .028, 'secondary', 4)
        # Side armor skirts, glowing sill strip, aerodynamic side mirrors, and checkered taxi band.
        box(p, (sx * .92, .34, -.02), (.08, .12, 2.75), 'secondary', corner=.03)
        box(p, (sx * .96, .34, -.02), (.025, .04, 2.40), 'eye')
        box(p, (sx * .94, .74, .60), (.14, .07, .12), 'secondary', corner=.02)
        quad(p, (sx * .922, .48, 0), (0, 0, -sx), Y, 2.60, .09, 'accent')
        for k in range(9):
            quad(p, (sx * .926, .48, -1.04 + k * .26), (0, 0, -sx), Y, .12, .07, 'secondary' if k % 2 else 'eye')
    # Roof TAXI beacon housing, cyber antenna rack, and twin radio masts.
    box(p, (0, 1.24, -.22), (.82, .09, .44), 'metal', corner=.04)
    box(p, (0, 1.36, -.22), (.68, .17, .32), 'eye', corner=.04)
    box(p, (0, 1.36, -.055), (.44, .09, .02), 'accent')
    box(p, (0, 1.36, -.385), (.44, .09, .02), 'accent')
    for x in (-.28, .28):
        rod(p, (x, 1.21, -.66), (x, 1.54, -.74), .012, 'metal', 4)
    # Recessed slatted nose intake grille, sleek wrap-around LED headlights, rear louvers & twin afterburners.
    for k in range(3):
        box(p, (0, .32 + k * .045, 1.94), (.74, .02, .04), 'secondary')
    box(p, (0, .42, 1.95), (1.16, .065, .045), 'eye')
    for sx in (-1, 1):
        box(p, (sx * .56, .52, -1.94), (.46, .085, .05), 'accent')
        p.prism(V(sx * .44, .36, -1.86), V(sx * .44, .36, -2.08), .14, .16, 8, 'metal', up=Y)
        quad(p, (sx * .44, .36, -2.082), -X, Y, .20, .20, 'eye')
    for k in range(4):
        box(p, (0, .70 - k * .022, -1.10 - k * .17), (1.06, .035, .09), 'metal', up=V(0, 1, .3).normalized())
    box(p, (0, .72, -1.78), (1.56, .055, .24), 'secondary', up=V(0, 1, -.25).normalized())


@asset('hover_van', 'Boxy Hover Courier Van')
def van(p):
    hover_pads(p, .70, 1.50, .24)
    box(p, (0, .18, 0), (1.80, .20, 4.40), 'secondary')
    box(p, (0, 1.12, -.30), (2.0, 1.70, 3.80), 'primary', corner=.10)
    box(p, (0, .86, 1.85), (1.96, 1.18, .80), 'primary', taper=(1.0, .70), corner=.10)
    box(p, (0, 1.42, 1.62), (1.80, .56, .06), 'hair', up=V(0, 1, .7).normalized())
    for side in (-1, 1):
        quad(p, (side * 1.001, 1.38, 1.30), (0, 0, -side), Y, .60, .40, 'hair')
        quad(p, (side * 1.001, 1.10, -.60), (0, 0, -side), Y, 1.80, .70, 'accent')
        quad(p, (side * 1.002, 1.10, -.60), (0, 0, -side), Y, .90, .14, 'eye')
        quad(p, (side * 1.001, .98, .45), (0, 0, -side), Y, .03, 1.30, 'secondary')
    for x in (-.70, .70):
        box(p, (x, 2.02, -.30), (.06, .06, 3.40), 'metal')
    for z in (-1.40, -.30, .80):
        box(p, (0, 2.06, z), (1.50, .04, .06), 'metal')
    box(p, (0, .80, 2.26), (1.50, .08, .04), 'eye')
    box(p, (0, 1.40, -2.21), (1.60, .10, .04), 'accent')
    quad(p, (0, 1.10, -2.201), -X, Y, 1.70, 1.30, 'secondary')


@asset('food_truck', 'Hover Noodle Truck')
def food_truck(p):
    for z in (-1.50, 1.40):
        spindle(p, 0, z, [(.70, 0), (.80, .14)], 'metal', 8)
        spindle(p, 0, z, [(.81, .06), (.81, .10)], 'eye', 8)
    box(p, (0, .30, 0), (2.30, .30, 5.0), 'secondary')
    # The cab sits at +Z. The serving hatch opens on the +X side.
    box(p, (0, 1.30, 2.0), (2.24, 1.70, 1.0), 'primary', taper=(1.0, .76), corner=.12)
    box(p, (0, 1.62, 2.43), (1.90, .66, .06), 'hair', up=V(0, 1, .55).normalized())
    box(p, (-1.10, 1.55, -.50), (.10, 2.20, 3.80), 'primary')
    box(p, (1.10, .85, -.50), (.10, .80, 3.80), 'primary')
    box(p, (1.10, 2.45, -.50), (.10, .40, 3.80), 'primary')
    for z in (-2.30, 1.30):
        box(p, (1.10, 1.65, z), (.10, .80, .20), 'primary')
    box(p, (0, 1.55, -2.35), (2.30, 2.20, .10), 'primary')
    box(p, (0, 2.70, -.50), (2.36, .10, 3.90), 'skin')
    box(p, (1.25, 1.27, -.50), (.36, .05, 3.40), 'skin')
    box(p, (1.85, 2.78, -.50), (.06, .10, 3.60), 'accent')
    p.loft([[V(1.15, 2.64, -2.30), V(1.15, 2.64, 1.30)], [V(1.85, 2.80, -2.30), V(1.85, 2.80, 1.30)]],
           'accent', closed=False, two_sided=True, thickness=.01)
    # Inside: a back panel, a griddle, steam pots, and two menu screens.
    box(p, (-.95, 1.75, -.50), (.04, 1.0, 3.40), 'hair')
    box(p, (-.60, .95, -1.0), (.70, .60, 2.0), 'metal')
    for z in (-1.60, -.90):
        spindle(p, -.60, z, [(.20, 1.25), (.20, 1.55)], 'skin', 6)
    for z in (-1.30, .30):
        box(p, (-.90, 2.05, z), (.06, .40, .90), 'eye')
    box(p, (0, 3.05, -.50), (.20, .60, 2.40), 'secondary')
    for side in (-1, 1):
        quad(p, (side * .101, 3.05, -.50), (0, 0, -side), Y, 2.20, .46, 'eye')
        quad(p, (side * .102, 3.05, -1.10), (0, 0, -side), Y, .50, .30, 'accent')
    box(p, (0, .70, 2.51), (1.70, .08, .04), 'eye')


@asset('delivery_drone', 'Parcel Delivery Drone')
def drone(p):
    box(p, (0, .64, 0), (.50, .18, .56), 'secondary', corner=.08)
    box(p, (0, .54, .20), (.20, .04, .10), 'eye')
    for sx in (-1, 1):
        for sz in (-1, 1):
            tip = (sx * .46, .70, sz * .46)
            rod(p, (sx * .16, .66, sz * .16), tip, .025, 'metal', 4)
            spindle(p, tip[0], tip[2], [(.05, .66), (.05, .74)], 'metal', 5)
            spindle(p, tip[0], tip[2], [(.24, .75), (.24, .77)], 'hair', 6)
    for x in (-.12, .12):
        rod(p, (x, .55, 0), (x, .44, 0), .012, 'metal', 4)
    box(p, (0, .22, 0), (.38, .44, .38), 'accent')
    box(p, (0, .30, .195), (.20, .06, .02), 'skin')


# ---- Transit ---------------------------------------------------------------------------

@asset('transit_platform', 'Tram Stop Platform')
def platform(p):
    box(p, (0, .20, .15), (8.0, .40, 2.70), 'secondary')
    box(p, (0, .10, -1.35), (8.0, .20, .30), 'secondary')
    quad(p, (0, .402, 1.36), X, -Z, 8.0, .18, 'accent')
    quad(p, (0, .402, 1.12), X, -Z, 8.0, .08, 'eye')
    quad(p, (0, .202, -1.36), X, -Z, 8.0, .06, 'accent')
    for x in (-3.0, 0, 3.0):
        box(p, (x, 1.75, -.80), (.14, 2.70, .14), 'metal')
        rod(p, (x, 2.90, -.80), (x, 3.05, .60), .05, 'metal', 4)
    box(p, (0, 3.17, .10), (8.20, .14, 2.60), 'primary')
    box(p, (0, 3.10, 1.38), (8.0, .04, .06), 'eye')
    for x in (-2.0, 2.0):
        quad(p, (x, 3.099, .10), X, Z, 1.6, .30, 'eye')
    # Benches, a name board, and two ticket readers line the back.
    # The gap between the benches is the walk lane, at X = +0.10 to +1.10.
    for x in (-1.60, 1.90):
        box(p, (x, .84, -.90), (1.60, .08, .42), 'accent')
        box(p, (x, .62, -.90), (1.40, .36, .30), 'metal')
    box(p, (0, 2.68, -.80), (2.20, .40, .08), 'secondary')
    box(p, (0, 2.68, -.75), (1.90, .24, .02), 'eye')
    for x in (-3.60, 3.60):
        box(p, (x, .95, -.95), (.30, 1.10, .30), 'primary')
        box(p, (x, 1.35, -.79), (.20, .14, .02), 'eye')
        box(p, (x, .90, .10), (.06, 1.0, 2.20), 'metal')


@asset('tram_track', 'Embedded Tram Track')
def track(p):
    box(p, (0, .03, 0), (4.0, .06, 2.80), 'secondary')
    for z in (-.72, .72):
        box(p, (0, .07, z), (4.0, .02, .08), 'metal')
    for i in range(8):
        quad(p, (-1.75 + .50 * i, .061, 0), X, -Z, .22, 1.90, 'hair')
    for z in (-1.36, 1.36):
        quad(p, (0, .062, z), X, -Z, 4.0, .06, 'skin')


@asset('tram_car', 'Floodline Tram Car')
def tram(p):
    # Detailed bogie trucks with wheelsets, axle boxes, sideframes, and magnetic track brakes.
    for x in (-2.60, 2.60):
        box(p, (x, .11, 0), (1.92, .12, 1.84), 'secondary', corner=.04)
        for dx in (-.58, .58):
            p.prism(V(x + dx, .14, -.86), V(x + dx, .14, .86), .05, .05, 6, 'metal', up=Y)
            for sz in (-1, 1):
                p.prism(V(x + dx, .14, sz * .72), V(x + dx, .14, sz * .86), .14, .14, 8, 'metal', up=Y)
                box(p, (x + dx, .14, sz * .96), (.26, .18, .12), 'primary', corner=.03)
        for sz in (-1, 1):
            box(p, (x, .16, sz * .98), (1.76, .08, .08), 'metal')
            box(p, (x, .04, sz * .78), (.76, .06, .10), 'accent')
    # Chassis deck with side armor skirts and underframe equipment pods.
    box(p, (0, .25, 0), (8.40, .22, 2.52), 'secondary', corner=.08)
    for x in (-.80, .80):
        box(p, (x, .12, -.88), (1.20, .16, .46), 'metal', corner=.03)
        box(p, (x, .12, .88), (1.20, .16, .46), 'metal', corner=.03)
    # The -Z side is closed. The +Z side has two wide door openings [-2.4..-1.2] and [1.2..2.4].
    for role, y, h in (('primary', .72, .76), ('primary', 2.46, .36)):
        box(p, (0, y, -1.20), (8.0, h, .12), role)
    # Corrugated armor ribs along lower flanks.
    for y in (.46, .64, .82):
        box(p, (0, y, -1.27), (7.80, .035, .03), 'metal')
        for x0, x1 in ((-3.90, -2.44), (-1.16, 1.16), (2.44, 3.90)):
            box(p, ((x0 + x1) / 2, y, 1.27), (x1 - x0, .035, .03), 'metal')
    # Open glazing window band with chamfered mullions and transom dividers.
    for x in (-3.0, -1.80, -.60, .60, 1.80, 3.0):
        box(p, (x, 1.69, -1.20), (.14, 1.18, .14), 'primary', corner=.03)
        box(p, (x, 1.69, -1.27), (.04, 1.12, .03), 'metal')
    box(p, (0, 2.02, -1.20), (7.90, .04, .12), 'metal')
    box(p, (0, 2.46, 1.20), (8.0, .36, .12), 'primary')
    for x0, x1 in ((-4.0, -2.40), (-1.20, 1.20), (2.40, 4.0)):
        box(p, ((x0 + x1) / 2, .72, 1.20), (x1 - x0, .76, .12), 'primary')
        box(p, ((x0 + x1) / 2, 1.09, 1.20), (x1 - x0, .06, .18), 'metal')
        box(p, ((x0 + x1) / 2, 2.02, 1.20), (x1 - x0, .04, .12), 'metal')
    for x in (-3.20, 0.0, 3.20):
        box(p, (x, 1.69, 1.20), (.12, 1.18, .14), 'primary', corner=.03)
    # Door pockets, headers, threshold hazard plates, and illuminated route headers.
    for x in (-1.80, 1.80):
        box(p, (x, 2.25, 1.23), (1.30, .07, .16), 'eye')
        quad(p, (x, 2.12, 1.135), (-1, 0, 0), Y, .92, .14, 'eye', ao=.25)
        box(p, (x, .365, 1.22), (1.18, .03, .16), 'accent')
        for sx in (-1, 1):
            box(p, (x + sx * .61, 1.32, 1.21), (.06, 1.88, .16), 'secondary')
    # Aerodynamic sculpted nose & tail cabs with destination displays, headlights, bumpers & couplers.
    for sx in (-1, 1):
        box(p, (sx * 4.0, 1.49, 0), (.44, 2.30, 2.52), 'primary', corner=.30)
        box(p, (sx * 4.18, .44, 0), (.18, .26, 2.34), 'secondary', corner=.08)
        box(p, (sx * 4.28, .26, 0), (.16, .12, .52), 'metal', corner=.03)
        quad(p, (sx * 4.222, 1.75, 0), (0, 0, -sx), Y, 1.74, .92, 'hair')
        # Destination LED header sign above cab windshield.
        box(p, (sx * 4.20, 2.40, 0), (.10, .24, 1.32), 'secondary')
        quad(p, (sx * 4.252, 2.40, 0), (0, 0, -sx), Y, 1.14, .14, 'eye', ao=.25)
        # Twin recessed headlight / taillight pods + center lightbar.
        for sz in (-.74, .74):
            box(p, (sx * 4.22, .78, sz), (.08, .18, .32), 'secondary')
            quad(p, (sx * 4.262, .78, sz), (0, 0, -sx), Y, .24, .12, 'eye' if sx > 0 else 'accent', ao=.25)
        quad(p, (sx * 4.224, .78, 0), (0, 0, -sx), Y, .90, .07, 'eye' if sx > 0 else 'accent')
    # Roof shell, twin louvered HVAC pods with fan rings, and central scissor pantograph.
    box(p, (0, 2.74, 0), (8.40, .20, 2.52), 'skin', corner=.14)
    for x in (-2.10, 2.10):
        box(p, (x, 2.96, 0), (1.76, .24, 1.48), 'metal', corner=.06)
        for dx in (-.44, .44):
            spindle(p, x + dx, 0, [(.32, 3.08), (.32, 3.13)], 'secondary', 8)
            spindle(p, x + dx, 0, [(.24, 3.09), (.24, 3.12)], 'hair', 8)
        for sz in (-1, 1):
            for k in range(4):
                box(p, (x - .54 + k * .36, 2.96, sz * .75), (.26, .12, .03), 'secondary')
    # Central roof pantograph collector assembly.
    box(p, (0, 2.88, 0), (1.05, .08, .92), 'secondary')
    for sz in (-.32, .32):
        rod(p, (-.36, 2.92, sz), (.36, 3.18, sz), .026, 'metal', 4)
        rod(p, (.36, 3.18, sz), (-.18, 3.42, sz), .024, 'metal', 4)
    box(p, (-.18, 3.44, 0), (.18, .05, 1.38), 'accent')
    for z in (-1.27, 1.27):
        box(p, (0, 2.60, z), (8.0, .05, .04), 'eye')
    quad(p, (0, 2.639, 0), X, Z, 7.20, .30, 'eye')
    # Window sills & head rails on closed side.
    box(p, (0, 1.09, -1.20), (8.0, .06, .18), 'metal')
    box(p, (0, 2.29, -1.20), (8.0, .06, .18), 'metal')
    # Contoured interior seats with cushions, armrests, and steel leg frames.
    for x, z, w in ((-2.80, -1, 1.50), (-.90, -1, 1.50), (.90, -1, 1.50), (2.80, -1, 1.50), (0, 1, 2.0)):
        box(p, (x, .43, z * .86), (w - .10, .30, .06), 'metal')
        box(p, (x, .62, z * .90), (w, .09, .44), 'accent', corner=.02)
        box(p, (x, .96, z * 1.07), (w, .48, .08), 'accent', up=V(0, 1, z * .22).normalized(), corner=.02)
        for sx in (-1, 1):
            box(p, (x + sx * (w / 2 - .04), .76, z * .90), (.05, .20, .42), 'metal')
    # Door stanchion poles, ceiling grab rails, and hanging hand-straps.
    for x in (-2.40, -1.20, 1.20, 2.40):
        p.prism(V(x, .34, .70), V(x, 2.31, .70), .028, .028, 6, 'metal', up=Z, cap_start=False, cap_end=False)
    for z in (-.55, .55):
        box(p, (0, 2.30, z), (7.40, .04, .04), 'metal')
        for hx in (-3.0, -2.0, -1.0, 0.0, 1.0, 2.0, 3.0):
            rod(p, (hx, 2.28, z), (hx, 2.06, z), .012, 'secondary', 3)
            box(p, (hx, 2.02, z), (.09, .09, .025), 'accent')
