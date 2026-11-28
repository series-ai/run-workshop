"""Kettle Row block for the Floodline District. Units are metres, Y up.

Fronts face +Z. Every block module fills one 4 x 4 m cell.
Ground shops stand on the street (Y = 0). Their walls end at Y = 2.52.
Put a loft on each shop at Y = 2.52. The 0.28 m loft deck sets the
upper walking plane at Y = 2.80, the same plane as the route decks.
The loft room fills Z = -2 to +0.66. The open gallery fills
Z = +0.66 to +1.80 and joins the next gallery at X = +/-2.
Walk the gallery on Z = +1.23. Each loft door is 1 m wide.
Put a roof on a loft at Y = 5.60 and mark it hideWithRoof.
The switchback stair stands on the street. Its top landing fills the west
half from Z = +0.75 to +2 at Y = 2.80 and meets a loft gallery at X = -2.
Put the sky bridge on a support at Y = 2.52, like a route span.
Frontage panels follow the Floodline fronts: X = -2 to +2, a 1.6 m
foundation, stacked at Y = 5.6, with no part in front of Z = +0.78.
Wall signs have a flat back at Z = 0. Hanging signs hang from Y = 0.62.
"""

from polykit import V, X, Y, Z
from props_cyber_district import box, inset, rod, spindle
from props_environment_cyberpunk import guard, quad, window_grid
from props_environment_cyberpunk_holo import stroke, text


ENVIRONMENT_PROPS = []

FLOOR = .28
CEILING = FLOOR + 2.80
DOOR_HEAD = FLOOR + 2.20
FRONT_Z = .57
FRONT_DEPTH = .18


def asset(key, label):
    def register(builder):
        builder.__name__ = 'prop_cyberpunk_env_' + key
        ENVIRONMENT_PROPS.append((builder, label))
        return builder
    return register


def span_wall(p, segments, z, base, head, top, depth=FRONT_DEPTH, role='primary'):
    """Build a wall from left to right. Each segment is (kind, x0, x1, sill)."""
    box(p, (0, (head+top)/2, z), (4, top-head, depth), role)
    for kind, x0, x1, sill in segments:
        width, middle = x1-x0, (x0+x1)/2
        if kind == 'wall':
            box(p, (middle, (base+head)/2, z), (width, head-base, depth), role)
        elif kind == 'glass':
            box(p, (middle, base+sill/2, z), (width, sill, depth), role)
            box(p, (middle, (base+sill+head)/2, z-.03), (width, head-base-sill, .04), 'hair')
            box(p, (middle, base+sill+.03, z+.11), (width, .06, .10), 'skin')
        elif kind == 'hatch':
            box(p, (middle, base+sill/2, z), (width, sill, depth), role)
            box(p, (middle, base+sill+.03, z+.07), (width+.06, .06, depth+.22), 'skin')
        elif kind != 'open':
            raise ValueError(f'Unknown wall segment {kind}')


# ---- Occupied lofts ---------------------------------------------------------

def loft_shell(p, segments, ducts=True):
    box(p, (0, FLOOR/2, 0), (4, FLOOR, 4), 'secondary')
    box(p, (0, FLOOR/2, 1.99), (3.70, .05, .02), 'eye')
    box(p, (0, (FLOOR+CEILING)/2, -1.91), (4, 2.80, .18), 'primary')
    for x in (-1.91, 1.91):
        box(p, (x, (FLOOR+CEILING)/2, -.67), (.18, 2.80, 2.30), 'primary')
    span_wall(p, segments, FRONT_Z, FLOOR, DOOR_HEAD, CEILING)
    guard(p, 'S')
    # Inside, a dark dado, a lit step strip and panel seams break up the walls.
    box(p, (0, FLOOR+.45, -1.80), (3.46, .90, .04), 'secondary')
    for x in (-1.80, 1.80):
        box(p, (x, FLOOR+.45, -.67), (.04, .90, 2.20), 'secondary')
    box(p, (0, FLOOR+.03, -1.77), (3.40, .03, .03), 'eye')
    for x in (-.60, .60):
        quad(p, (x, FLOOR+1.80, -1.818), X, Y, .03, 1.60, 'hair')
    # A duct runs under the ceiling and a conduit drops down each side wall.
    if ducts:
        for side in (-1, 1):
            box(p, (side*1.74, FLOOR+2.45, -.67), (.12, .18, 2.20), 'metal')
            box(p, (side*1.785, FLOOR+1.30, -.20), (.05, 2.0, .05), 'metal')


@asset('loft_apartment', 'Capsule Apartment Loft')
def apartment(p):
    loft_shell(p, [('wall', -2, -1.70, 0), ('glass', -1.70, .45, .80),
                   ('wall', .45, .70, 0), ('open', .70, 1.70, 0), ('wall', 1.70, 2, 0)])
    # The bed fills the west wall. The kitchen faces the door.
    box(p, (-1.12, FLOOR+.17, -.82), (1.30, .34, 2.00), 'secondary')
    box(p, (-1.12, FLOOR+.42, -.86), (1.20, .16, 1.88), 'skin')
    box(p, (-1.12, FLOOR+.53, -.38), (1.26, .12, 1.10), 'accent')
    box(p, (-1.12, FLOOR+.57, -1.55), (.86, .12, .34), 'skin')
    box(p, (-1.12, FLOOR+.95, -1.79), (1.30, .80, .06), 'hair')
    box(p, (-1.12, FLOOR+1.30, -1.75), (.90, .05, .04), 'eye')
    box(p, (1.04, FLOOR+.43, -1.50), (1.30, .86, .60), 'secondary')
    box(p, (1.04, FLOOR+.89, -1.50), (1.36, .06, .64), 'skin')
    box(p, (1.04, FLOOR+1.88, -1.63), (1.30, .50, .36), 'primary')
    box(p, (1.04, FLOOR+1.60, -1.50), (1.10, .03, .05), 'eye')
    spindle(p, .78, -1.50, [(.07, FLOOR+.92), (.09, FLOOR+1.02), (.05, FLOOR+1.14)], 'metal', 6)
    spindle(p, 1.42, -1.52, [(.12, FLOOR+.92), (.12, FLOOR+1.12)], 'accent', 6)
    # A floor lamp stands by the window. A plant fills the gap by the kitchen.
    spindle(p, -.10, -.18, [(.16, FLOOR), (.04, FLOOR+.05), (.03, FLOOR+1.30)], 'metal', 6)
    spindle(p, -.10, -.18, [(.08, FLOOR+1.30), (.20, FLOOR+1.56)], 'eye', 6)
    spindle(p, .05, -1.55, [(.16, FLOOR), (.20, FLOOR+.36)], 'primary', 6)
    spindle(p, .05, -1.55, [(.05, FLOOR+.36), (.26, FLOOR+.74), (.05, FLOOR+.90)], 'accent', 5)
    # The air conditioner hangs on the gallery side above head height.
    box(p, (-.62, CEILING-.34, FRONT_Z+.27), (.82, .44, .36), 'skin')
    rod(p, (-.62, CEILING-.34, FRONT_Z+.45), (-.62, CEILING-.34, FRONT_Z+.47), .16, 'metal', 8)


@asset('loft_noodle', 'Noodle Counter Loft')
def noodle(p):
    loft_shell(p, [('wall', -2, -1.72, 0), ('hatch', -1.72, .40, 1.02),
                   ('wall', .40, .70, 0), ('open', .70, 1.70, 0), ('wall', 1.70, 2, 0)])
    # The noodle bar set (cook line, ledge, and stools) furnishes the room.
    box(p, (0, CEILING-.03, -.67), (3.64, .06, .20), 'eye')
    # Two paper lanterns hang over the gallery hatch.
    for x in (-1.30, -.10):
        rod(p, (x, CEILING-.02, FRONT_Z+.36), (x, CEILING-.32, FRONT_Z+.36), .02, 'metal', 4)
        spindle(p, x, FRONT_Z+.36, [(.10, CEILING-.66), (.19, CEILING-.49), (.10, CEILING-.32)], 'accent', 6)
    box(p, (1.20, CEILING-.30, FRONT_Z+.12), (.86, .34, .06), 'accent')
    box(p, (1.20, CEILING-.30, FRONT_Z+.16), (.60, .14, .03), 'eye')


@asset('loft_office', 'Night Shift Office Loft')
def office(p):
    loft_shell(p, [('wall', -2, -1.80, 0), ('glass', -1.80, .48, .88),
                   ('wall', .48, .70, 0), ('open', .70, 1.70, 0), ('wall', 1.70, 2, 0)], ducts=False)
    # Two work stations face the room from the back wall.
    for x in (-1.12, .10):
        box(p, (x, FLOOR+.73, -1.40), (1.10, .06, .70), 'skin')
        for leg in (-.50, .50):
            box(p, (x+leg, FLOOR+.35, -1.40), (.06, .70, .62), 'metal')
        box(p, (x, FLOOR+1.04, -1.62), (.80, .50, .05), 'secondary')
        box(p, (x, FLOOR+1.06, -1.59), (.70, .40, .02), 'eye')
        spindle(p, x, -.78, [(.26, FLOOR), (.05, FLOOR+.08), (.05, FLOOR+.42)], 'metal', 5)
        box(p, (x, FLOOR+.47, -.78), (.48, .08, .46), 'accent')
        box(p, (x, FLOOR+.78, -.56), (.46, .58, .07), 'accent')
    # The east wall holds the files and the planning board.
    box(p, (1.55, FLOOR+.65, -1.10), (.46, 1.30, 1.10), 'secondary')
    for y in (.32, .74, 1.12):
        box(p, (1.31, FLOOR+y, -1.10), (.03, .05, .70), 'metal')
    box(p, (1.79, FLOOR+1.78, -.35), (.05, .90, 1.30), 'hair')
    for y, z in ((1.92, -.70), (1.66, -.36), (1.86, -.05), (1.56, .12)):
        box(p, (1.76, FLOOR+y, z), (.03, .09, .14), 'eye')
    spindle(p, 1.66, -.25, [(.15, FLOOR), (.15, FLOOR+.86), (.12, FLOOR+1.14)], 'skin', 6)
    box(p, (0, CEILING-.18, -.80), (3.40, .05, .10), 'eye')


@asset('loft_workshop', 'Drone Repair Loft')
def workshop(p):
    loft_shell(p, [('wall', -2, -1.82, 0), ('open', -1.82, .50, 0),
                   ('wall', .50, .70, 0), ('glass', .70, 1.82, .96), ('wall', 1.82, 2, 0)])
    # The rolled shutter sits under the head of the wide door.
    rod(p, (-1.80, DOOR_HEAD-.13, FRONT_Z+.04), (.48, DOOR_HEAD-.13, FRONT_Z+.04), .14, 'accent', 6)
    for x in (-1.80, .48):
        box(p, (x, (FLOOR+DOOR_HEAD)/2, FRONT_Z+.10), (.06, 2.20, .06), 'metal')
    # The drone rack bay furnishes the room. Work lights hang from the ceiling.
    for x in (-.90, .90):
        rod(p, (x, CEILING, -1.10), (x, CEILING-.50, -1.10), .012, 'metal', 4)
        box(p, (x, CEILING-.56, -1.10), (.70, .08, .20), 'eye')


# ---- Street shops under the lofts --------------------------------------------

SHOP_TOP = 2.52


def drain(p):
    # The kerb drain closes the shop footprint at the street edge.
    box(p, (0, .01, 1.94), (4, .02, .12), 'metal')


def shop_shell(p, front_z):
    box(p, (0, .06, (front_z-2)/2), (4, .12, front_z+2), 'secondary')
    box(p, (0, SHOP_TOP/2, -1.91), (4, SHOP_TOP, .18), 'primary')
    for x in (-1.91, 1.91):
        box(p, (x, SHOP_TOP/2, -.67), (.18, SHOP_TOP, 2.30), 'primary')
        # Brackets carry the gallery that overhangs the street.
        rod(p, (x, 1.55, .44), (x, SHOP_TOP-.06, 1.62), .07, 'metal', 4)


@asset('shop_recessed', 'Recessed Noodle Shopfront')
def shop_recessed(p):
    front = -.55
    shop_shell(p, front)
    drain(p)
    span_wall(p, [('glass', -1.82, .25, .62), ('open', .25, 1.20, 0), ('wall', 1.20, 1.82, 0)],
              front, .12, 2.20, SHOP_TOP, depth=.14)
    # The deep reveals and a lit soffit mark the recess.
    box(p, (0, SHOP_TOP-.16, -.02), (3.64, .32, .95), 'secondary')
    box(p, (0, SHOP_TOP-.33, .20), (3.40, .03, .40), 'eye')
    box(p, (-.80, .30, .25), (1.60, .08, .40), 'skin')
    for x in (-1.40, -.20):
        box(p, (x, .14, .25), (.10, .28, .32), 'metal')
    box(p, (-.80, .88, -1.20), (1.90, .06, .50), 'skin')
    box(p, (-.80, .45, -1.20), (1.80, .82, .40), 'accent')
    for x in (-1.40, -.80, -.20):
        spindle(p, x, -.80, [(.15, .12), (.05, .18), (.05, .58), (.17, .64)], 'metal', 6)
    box(p, (.72, 2.06, -.47), (.90, .14, .03), 'eye')


@asset('shop_projecting', 'Projecting Kiosk Shopfront')
def shop_projecting(p):
    front = .48
    shop_shell(p, front)
    drain(p)
    span_wall(p, [('wall', -1.82, -1.60, 0), ('open', -1.60, .35, 0), ('wall', .35, .70, 0),
                  ('open', .70, 1.55, 0), ('wall', 1.55, 1.82, 0)], front, .12, 2.20, SHOP_TOP, depth=.14)
    # Chamfered cyber kiosk booth stepping out under the gallery with framed awning, glowing fascia & goods.
    kx, kz = -.62, 1.02
    box(p, (kx, .52, kz), (1.98, .80, .92), 'secondary', corner=.04)
    for dx in (-.62, 0.0, .62):
        box(p, (kx + dx, .52, kz + .47), (.54, .58, .03), 'primary')
    box(p, (kx, .96, kz + .06), (2.08, .08, 1.06), 'metal', corner=.025)
    box(p, (kx, .90, kz + .56), (1.94, .03, .03), 'eye')
    for x in (kx - .94, kx + .94):
        box(p, (x, 1.50, kz + .40), (.09, 1.02, .09), 'metal', corner=.02)
    box(p, (kx, 1.50, kz + .44), (1.80, .90, .03), 'hair')
    box(p, (kx, 2.08, kz + .05), (2.16, .18, 1.08), 'secondary', corner=.03)
    box(p, (kx, 2.08, kz + .59), (2.04, .10, .04), 'accent')
    box(p, (kx, 1.98, kz + .59), (1.84, .035, .03), 'eye')
    # Countertop drink canisters, cyber bowls, cash terminal, and hanging lantern.
    for x, role in ((kx - .56, 'eye'), (kx - .22, 'accent'), (kx + .10, 'skin')):
        spindle(p, x, kz + .14, [(.08, 1.00), (.095, 1.22), (.07, 1.26)], role, 8)
    box(p, (kx + .62, 1.13, kz + .10), (.32, .30, .26), 'secondary', corner=.02)
    box(p, (kx + .62, 1.18, kz + .235), (.22, .14, .015), 'eye')
    rod(p, (kx - .30, 1.98, kz + .36), (kx - .30, 1.80, kz + .36), .01, 'metal', 4)
    spindle(p, kx - .30, kz + .36, [(.04, 1.58), (.11, 1.66), (.11, 1.74), (.04, 1.80)], 'eye', 8)
    box(p, (1.12, 1.30, -1.60), (.92, 1.62, .42), 'secondary', corner=.03)
    box(p, (1.12, 1.45, -1.38), (.74, .92, .03), 'eye')


@asset('shop_shutter', 'Half-Shutter Parts Shopfront')
def shop_shutter(p):
    front = .30
    shop_shell(p, front)
    drain(p)
    span_wall(p, [('wall', -1.82, -1.55, 0), ('open', -1.55, 1.05, 0), ('wall', 1.05, 1.82, 0)],
              front, .12, 2.20, SHOP_TOP, depth=.16)
    # Corrugated armored roller shutter with side guide rails, glowing under-bar & rich parts counter clutter.
    for sx in (-1.53, 1.03):
        box(p, (sx, 1.84, front + .09), (.07, .74, .09), 'secondary')
    for i in range(5):
        box(p, (-.25, 2.14 - i * .13, front + .09), (2.56, .11, .05), 'metal' if i % 2 else 'secondary')
    box(p, (-.25, 1.52, front + .12), (2.62, .06, .09), 'accent')
    box(p, (-.25, 1.47, front + .12), (2.40, .028, .03), 'eye')
    # Framed counter with glowing edge trim & varied cyber hardware (canisters, battery crates, terminal).
    box(p, (-.25, .52, -.10), (2.44, .80, .48), 'secondary', corner=.03)
    for dx in (-.78, 0.0, .78):
        box(p, (-.25 + dx, .52, .15), (.68, .58, .03), 'primary')
    box(p, (-.25, .95, -.08), (2.52, .07, .58), 'metal', corner=.02)
    box(p, (-.25, .89, .21), (2.36, .028, .025), 'eye')
    box(p, (-1.08, 1.10, -.08), (.34, .22, .26), 'secondary', corner=.02)
    box(p, (-1.08, 1.10, .055), (.22, .08, .015), 'eye')
    for dx, role in ((-.66, 'accent'), (-.48, 'skin')):
        spindle(p, dx, -.06, [(.07, .98), (.075, 1.24), (.05, 1.28)], role, 8)
    box(p, (.22, 1.09, -.08), (.38, .20, .28), 'accent', corner=.02)
    box(p, (.64, 1.13, -.08), (.28, .28, .24), 'secondary', corner=.02)
    box(p, (.64, 1.16, .045), (.18, .12, .015), 'eye')
    for y in (.60, 1.20, 1.80):
        box(p, (-.25, y, -1.62), (3.40, .06, .40), 'metal')
        for x in (-1.20, -.20, .80):
            box(p, (x, y + .14, -1.62), (.36, .22, .30), 'primary', corner=.02)
    box(p, (1.44, 1.70, front + .10), (.46, .46, .06), 'secondary', corner=.02)
    box(p, (1.44, 1.70, front + .135), (.34, .34, .015), 'eye')


# ---- Roof and links -----------------------------------------------------------

@asset('roof_plant', 'Block Roof Plant Deck')
def roof_plant(p):
    box(p, (0, .10, 0), (4, .20, 4), 'secondary')
    for side in (-1, 1):
        box(p, (0, .38, side*1.92), (4, .36, .16), 'primary')
    # Two condensers, a tank on legs, and a vent stack fill the back half.
    # The front half stays clear for a roof sign.
    for x in (-1.20, -.30):
        box(p, (x, .55, -1.10), (.78, .70, .66), 'skin')
        spindle(p, x, -1.10, [(.27, .90), (.27, .94)], 'metal', 8)
    for x in (.60, 1.50):
        for z in (-1.30, -.40):
            box(p, (x, .55, z), (.08, .70, .08), 'metal')
    spindle(p, 1.05, -.85, [(.62, .90), (.66, 1.10), (.66, 1.90), (.40, 2.12)], 'primary', 8)
    spindle(p, 1.05, -.85, [(.67, 1.40), (.67, 1.50)], 'accent', 8)
    rod(p, (-1.60, .20, -.20), (-1.60, 1.70, -.20), .10, 'metal', 6)
    box(p, (-1.60, 1.74, -.20), (.32, .08, .32), 'secondary')
    box(p, (-.75, .26, -1.70), (1.40, .08, .22), 'eye')


@asset('stair_switchback', 'Switchback Stair Tower')
def switchback(p):
    # Seven rises of 0.175 m reach the half landing on the east side.
    for i in range(7):
        z0 = .75-.25*(i+1)
        box(p, (1.05, .175*(i+1)/2, z0+.125), (1.80, .175*(i+1), .25), 'primary')
    box(p, (0, 1.30, -1.50), (3.90, .20, 1.00), 'secondary')
    for x in (-1.80, 1.80):
        box(p, (x, .60, -1.80), (.20, 1.20, .20), 'metal')
    # Seven more rises reach the top landing on the west side.
    for i in range(7):
        z0 = -1.0+.25*i
        top = 1.40+.175*(i+1)
        box(p, (-1.05, top-.10, z0+.125), (1.80, .20, .25), 'primary')
    box(p, (-1.05, 2.66, 1.375), (1.90, .28, 1.25), 'secondary')
    box(p, (-1.05, 2.66, 1.99), (1.70, .05, .02), 'eye')
    # A rail guards the open east edge of the top landing.
    rod(p, (-.12, 3.70, .80), (-.12, 3.70, 1.95), .04, 'accent', 4)
    for z in (.85, 1.90):
        box(p, (-.12, 3.25, z), (.06, .90, .06), 'metal')
    for x in (-1.85, -.25):
        box(p, (x, 1.26, 1.90), (.20, 2.52, .20), 'metal')
    rod(p, (-1.05, .10, -.95), (-1.05, 1.30, -.95), .09, 'metal', 4)
    # Low walls and handrails close the outer sides. The spine splits the flights.
    box(p, (0, 1.40, -.15), (.20, 2.80, 1.70), 'skin')
    box(p, (0, 3.02, -.15), (.24, .08, 1.70), 'eye')
    for x, y0, y1, z0, z1 in ((1.97, .10, 1.40, .75, -1.0), (-1.97, 1.40, 2.80, -1.0, .75)):
        rod(p, (x, y0+.90, z0), (x, y1+.90, z1), .05, 'accent', 4)
        rod(p, (x, y0+.40, z0), (x, y1+.40, z1), .07, 'primary', 4)
        for t in (0, .5, 1):
            y, z = y0+(y1-y0)*t, z0+(z1-z0)*t
            box(p, (x, y+.45, z), (.06, .90, .06), 'metal')
    box(p, (0, 2.32, -1.97), (3.90, 1.84, .06), 'hair')
    box(p, (0, 2.30, -1.94), (3.70, .05, .03), 'eye')


@asset('skybridge', 'Ribbed Sky Bridge')
def skybridge(p):
    # Synty Cyber City skybridge with recessed illuminated soffit channels & steel underside ribs
    # (all underside detail stays y >= 0.0 so street clearance below remains 2.52m!).
    box(p, (0, .16, 0), (4, .24, 4), 'secondary')
    # Flush illuminated ceiling strip channels & transverse steel soffit ribs on the underside.
    for z in (-1.40, 0.0, 1.40):
        box(p, (0, .03, z), (3.88, .06, .16), 'metal')
    for x in (-1.05, 1.05):
        box(p, (x, .025, 0), (.18, .05, 3.64), 'primary')
        box(p, (x, .012, 0), (.10, .024, 3.40), 'eye', ao=.24)
    for x in (-1, 1):
        box(p, (x*1.93, .62, 0), (.14, .68, 4), 'primary')
        box(p, (x*1.93, 1.62, 0), (.04, 1.32, 3.70), 'hair')
        box(p, (x*1.86, .32, 0), (.02, .04, 3.80), 'eye')
        box(p, (x*1.99, .14, 0), (.02, .05, 3.70), 'accent')
    # Three open ribs carry a light spine over the walkway.
    for z in (-1.70, 0, 1.70):
        for x in (-1.93, 1.93):
            box(p, (x, 1.42, z), (.16, 2.28, .16), 'metal')
        box(p, (0, 2.62, z), (4.02, .20, .20), 'primary')
    box(p, (0, 2.62, 0), (.40, .14, 3.60), 'skin')
    box(p, (0, 2.53, 0), (.24, .02, 3.40), 'eye')
    for z in (-1.0, 1.0):
        box(p, (1.86, 1.95, z), (.06, .40, .80), 'accent')


# ---- Signs --------------------------------------------------------------------

@asset('sign_blade', 'Vertical Blade Sign')
def blade(p):
    box(p, (0, 1.50, .03), (.36, 3.00, .06), 'metal')
    for y in (.30, 2.70):
        box(p, (0, y, .20), (.08, .10, .34), 'metal')
    box(p, (0, 1.50, .70), (.18, 3.00, .70), 'secondary')
    box(p, (0, 1.50, 1.07), (.22, 3.00, .05), 'accent')
    box(p, (0, 3.02, .70), (.24, .05, .76), 'accent')
    # Four stacked glyphs read from both sides.
    for side in (-1, 1):
        x = side*.095
        for y, shape in ((2.55, 'bar'), (1.95, 'cross'), (1.35, 'step'), (.75, 'ring')):
            if shape == 'bar':
                box(p, (x, y, .70), (.02, .34, .46), 'eye')
            elif shape == 'cross':
                box(p, (x, y, .70), (.02, .10, .46), 'eye')
                box(p, (x, y, .70), (.02, .40, .10), 'eye')
            elif shape == 'step':
                box(p, (x, y+.10, .60), (.02, .12, .28), 'eye')
                box(p, (x, y-.10, .80), (.02, .12, .28), 'eye')
            else:
                box(p, (x, y, .70), (.02, .36, .36), 'eye')
                box(p, (x+side*.006, y, .70), (.02, .18, .18), 'secondary')


@asset('sign_hanging', 'Hanging Lightbox Sign')
def hanging(p):
    box(p, (0, .60, 0), (1.30, .04, .10), 'metal')
    for x in (-.50, .50):
        rod(p, (x, .58, 0), (x, .30, 0), .015, 'metal', 4)
    box(p, (0, .17, 0), (1.26, .34, .16), 'secondary')
    for z in (-.085, .085):
        box(p, (0, .17, z), (1.10, .24, .01), 'accent')
        box(p, (-.30, .17, z*1.12), (.36, .12, .01), 'eye')
        for x in (.12, .30, .48):
            box(p, (x, .17, z*1.12), (.10, .16, .01), 'eye')


@asset('sign_roof_frame', 'Rooftop Letter Frame')
def roof_frame(p):
    for x in (-1.60, 1.60):
        box(p, (x, .04, -.30), (.40, .08, 1.00), 'secondary')
        box(p, (x, .90, 0), (.12, 1.80, .12), 'metal')
        rod(p, (x, .08, -.70), (x, 1.80, -.04), .04, 'metal', 4)
    box(p, (0, 1.70, -.08), (3.80, 1.80, .14), 'secondary')
    box(p, (0, .82, .02), (3.80, .06, .30), 'metal')
    # Five raised letter blocks light the face. A catwalk lamp row tops them.
    for x, w, h in ((-1.42, .52, 1.20), (-.72, .44, .90), (-.06, .56, 1.30), (.62, .40, 1.00), (1.30, .52, 1.20)):
        box(p, (x, 1.70, .02), (w, h, .08), 'eye')
        box(p, (x, 1.70, .07), (w*.45, h*.40, .02), 'accent')
    for x in (-1.40, 0, 1.40):
        box(p, (x, 2.66, .14), (.30, .08, .26), 'metal')
        rod(p, (x, 2.62, -.08), (x, 2.70, .14), .02, 'metal', 4)


@asset('sign_roundel', 'Steam Bowl Roundel')
def roundel(p):
    box(p, (0, .66, .02), (.30, 1.32, .04), 'metal')
    rod(p, (0, .66, .04), (0, .66, .16), .62, 'secondary', 10)
    rod(p, (0, .66, .16), (0, .66, .19), .54, 'accent', 10)
    rod(p, (0, .66, .19), (0, .66, .21), .44, 'secondary', 10)
    # The bowl and three steam strokes face the street.
    spindle_like = [(-.26, .52), (-.18, .40), (0, .36), (.18, .40), (.26, .52)]
    for (x0, y0), (x1, y1) in zip(spindle_like, spindle_like[1:]):
        rod(p, (x0, y0, .22), (x1, y1, .22), .035, 'eye', 4)
    box(p, (0, .53, .22), (.62, .04, .03), 'eye')
    for x in (-.13, 0, .13):
        rod(p, (x-.03, .64, .22), (x+.03, .90, .22), .025, 'eye', 4)


# ---- Frontage depth variants ---------------------------------------------------

def foundation(p):
    box(p, (0, .09, 0), (4, .18, 1.6), 'secondary')
    for y in (2.70, 5.50):
        box(p, (0, y, -.16), (4, .20, 1.28), 'secondary')


@asset('front_loggia', 'Deep Loggia Front')
def loggia(p):
    foundation(p)
    # The glass sits 0.6 m behind the piers on both storeys.
    box(p, (0, 2.89, -.71), (4, 5.42, .18), 'primary')
    for x in (-1.80, 1.80):
        box(p, (x, 2.89, -.25), (.40, 5.42, 1.10), 'skin')
    box(p, (0, 1.30, -.60), (3.10, 1.90, .04), 'hair')
    box(p, (.85, 1.06, -.57), (.95, 1.76, .03), 'secondary')
    box(p, (-.55, 2.38, -.56), (1.70, .05, .03), 'eye')
    box(p, (0, 4.05, -.60), (3.10, 1.80, .04), 'hair')
    for x in (-.55, .55):
        box(p, (x, 4.05, -.56), (.06, 1.80, .05), 'metal')
    box(p, (0, 3.30, .22), (3.20, .80, .12), 'secondary')
    box(p, (0, 3.73, .22), (3.24, .06, .18), 'accent')
    box(p, (0, 5.28, -.40), (3.10, .04, .30), 'eye')
    box(p, (1.05, 3.30, -.10), (.64, .40, .50), 'skin')
    rod(p, (1.05, 3.30, .15), (1.05, 3.30, .17), .14, 'metal', 8)
    for x in (-1.20, -.60):
        spindle(p, x, -.15, [(.12, 2.80), (.16, 3.10)], 'primary', 6)
        spindle(p, x, -.15, [(.04, 3.10), (.22, 3.40), (.04, 3.62)], 'accent', 5)


@asset('front_cantilever', 'Cantilever Ribbon Front')
def cantilever(p):
    foundation(p)
    box(p, (0, 2.89, -.65), (4, 5.42, .30), 'primary')
    # The ground storey stays back. The upper storey steps out over the walk.
    box(p, (-.50, 1.35, -.48), (2.60, 1.70, .04), 'hair')
    box(p, (-.50, 2.30, -.42), (2.60, .14, .16), 'accent')
    box(p, (1.30, 1.10, -.48), (.80, 1.90, .04), 'secondary')
    box(p, (1.30, 2.12, -.45), (.60, .06, .04), 'eye')
    box(p, (0, 4.15, .10), (3.80, 2.40, 1.30), 'primary')
    box(p, (0, 4.20, .76), (3.60, .80, .04), 'hair')
    for x in (-1.20, 0, 1.20):
        box(p, (x, 4.20, .77), (.06, .80, .04), 'metal')
    box(p, (0, 2.93, .30), (3.40, .04, .70), 'eye')
    for x in (-1.60, 1.60):
        rod(p, (x, 2.10, -.48), (x, 2.95, .62), .06, 'metal', 4)
    box(p, (-1.40, 3.45, .76), (.70, .26, .04), 'accent')


# ---- Layered skyline -------------------------------------------------------------

@asset('skyline_far', 'Far Arcology Silhouette')
def far_ridge(p):
    # Six slab towers share one ridge. Dim glass ribbons and a few lit panes keep it quiet.
    towers = ((-7.5, 3.0, 6.4, 3.2), (-4.6, 2.6, 8.8, 3.6), (-1.8, 3.2, 7.5, 4.0),
              (1.4, 2.4, 9.9, 3.0), (4.0, 3.0, 8.0, 3.8), (6.8, 2.6, 6.0, 3.0))
    for k, (x, w, h, d) in enumerate(towers):
        box(p, (x, h/2, 0), (w, h, d), 'primary', cap_start=False)
        box(p, (x, h+.15, 0), (w+.10, .30, d+.10), 'secondary')
        floors = max(3, int((h-1.4)/1.4))
        window_grid(p, (x, 0, d/2), X, w-.5, 1.0, h-.5, floors, 3,
                    lit=((k % floors, k % 3), ((k*3+2) % floors, (k+1) % 3)))
    for x, h in ((-4.6, 8.8), (1.4, 9.9)):
        rod(p, (x, h+.30, 0), (x, h+1.4, 0), .06, 'metal', 4)
        box(p, (x, h+1.4, 0), (.14, .14, .14), 'accent')
    for x, h in ((-7.5, 6.4), (-1.8, 7.5), (4.0, 8.0)):
        box(p, (x+.5, h+.55, -.4), (1.0, .50, .9), 'metal')


@asset('skyline_billboard_block', 'Billboard Megablock')
def billboard_block(p):
    box(p, (0, 2.5, 0), (8, 5, 5), 'primary', cap_start=False)
    box(p, (-.8, 6.3, -.4), (6, 2.6, 4.2), 'primary')
    box(p, (-1.6, 8.7, -.8), (4, 2.2, 3.4), 'secondary')
    for x, y, w, d, z in ((0, 5.1, 8.2, 5.2, 0), (-.8, 7.7, 6.2, 4.4, -.4)):
        box(p, (x, y, z), (w, .24, d), 'skin')
    window_grid(p, (-.5, 0, 2.5), X, 5.6, .7, 4.7, 3, 6, lit=((0, 1), (1, 4), (2, 0), (2, 3)))
    window_grid(p, (4.0, 0, -.2), -Z, 4.0, .7, 4.7, 3, 4, lit=((0, 2), (2, 1)))
    window_grid(p, (-.8, 0, 1.7), X, 5.2, 5.4, 7.4, 2, 5, lit=((0, 3), (1, 1)))
    window_grid(p, (2.2, 0, -.4), -Z, 3.4, 5.4, 7.4, 2, 3, lit=((1, 2),))
    # A tall blade and a roof screen light the front of the block.
    box(p, (3.10, 3.6, 2.90), (.40, 5.0, .80), 'secondary')
    box(p, (3.10, 3.6, 3.31), (.30, 4.6, .04), 'eye')
    for y, char in ((4.8, 'B'), (4.15, 'A'), (3.5, 'R')):
        text(p, char, 3.10, y, 3.335, .40, 'accent', weight=.24)
    box(p, (-.8, 8.7, 1.55), (5.20, 2.0, .20), 'secondary')
    box(p, (-.8, 8.7, 1.66), (4.80, 1.70, .04), 'accent')
    text(p, 'VOLT', -.20, 8.85, 1.69, .90, 'eye', weight=.22)
    for a, b in (((-2.95, 9.35), (-2.55, 8.75)), ((-2.55, 8.75), (-2.85, 8.75)), ((-2.85, 8.75), (-2.45, 8.05))):
        stroke(p, a, b, .12, 1.69, 'eye')
    spindle(p, -2.6, -1.6, [(.55, 9.8), (.55, 10.7), (.30, 10.9)], 'metal', 8)
    rod(p, (-.6, 9.8, -1.6), (-.6, 11.4, -1.6), .05, 'metal', 4)
    box(p, (-.6, 11.4, -1.6), (.14, .14, .14), 'accent')
    for x in (2.0, 3.0):
        box(p, (x, 5.45, -1.4), (.70, .45, .70), 'metal')


@asset('skyline_viaduct', 'Elevated Transit Viaduct')
def viaduct(p):
    # Two piers carry a 16 m deck. A three-car train waits on the line.
    for x in (-5.2, 5.2):
        box(p, (x, 3.4, 0), (1.10, 6.8, 1.10), 'primary', cap_start=False, taper=(1.0, .85))
        box(p, (x, 7.05, 0), (1.80, .50, 2.40), 'secondary')
    box(p, (0, 7.55, 0), (16, .50, 2.20), 'primary')
    for z in (-1.04, 1.04):
        box(p, (0, 7.95, z), (16, .30, .12), 'secondary')
        box(p, (0, 7.42, z*1.07), (15.8, .06, .02), 'eye')
    for i, x in enumerate((-4.4, -.1, 4.2)):
        box(p, (x, 8.75, 0), (4.10, 1.30, 1.70), 'skin')
        box(p, (x, 8.95, .86), (3.40, .40, .03), 'eye' if i != 1 else 'accent')
        box(p, (x, 8.95, -.86), (3.40, .40, .03), 'eye' if i != 1 else 'accent')
        box(p, (x, 9.46, 0), (3.60, .12, 1.20), 'metal')
