"""Floodline work rooms. Set bays on the 4 m grid and roof bases at 2.8 m.

Place door frames and equipment on the finished floor, 0.12 m above the bay
base. Set balcony bases 0.16 m below the bay base to align the walking planes.
"""

from props_cyber_district import box, inset, rod, spindle
from props_environment_cyberpunk import edge, facade, guard, room, slab


ENVIRONMENT_PROPS = []


def asset(key, label):
    def register(builder):
        builder.__name__ = 'prop_cyberpunk_env_' + key
        ENVIRONMENT_PROPS.append((builder, label))
        return builder
    return register


@asset('clinic_treatment', 'Sterile Treatment Bay')
def treatment(p):
    # Synty Cyber City Ripperdoc Cyberware Bay: ribbed dark surgical steel wall panels,
    # multi-screen holographic vitals console, glowing cryogenic bio-vial cabinet, overhead
    # articulated surgical optical arm, and stocked stainless instrument counter.
    room(p, 'NE')
    # Dark ribbed surgical wall surround with horizontal conduit rail & glowing under-strip.
    box(p, (0, 1.48, -1.70), (3.40, 1.58, .14), 'secondary', corner=.06)
    for x in (-1.58, -.02, 1.58):
        box(p, (x, 1.48, -1.61), (.10, 1.56, .08), 'metal')
    box(p, (0, .68, -1.61), (3.36, .04, .05), 'eye')
    # Chamfered multi-screen holographic vitals monitor console with glowing EKG waveform & telemetry bars.
    box(p, (-.76, 1.66, -1.62), (1.42, .86, .08), 'secondary', corner=.05)
    inset(p, -.76, 1.66, -1.58, 1.28, .72, 'hair')
    pulse = [(-1.26, 1.66), (-1.04, 1.66), (-.94, 1.88), (-.82, 1.52),
             (-.70, 1.74), (-.60, 1.66), (-.30, 1.66)]
    for (x, y), (end_x, end_y) in zip(pulse, pulse[1:]):
        rod(p, (x, y, -1.53), (end_x, end_y, -1.53), .024, 'eye', 4)
    for k, w in enumerate((.34, .48, .26)):
        box(p, (-1.05 + k * .42, 1.40, -1.54), (w, .04, .02), 'accent' if k == 1 else 'eye')
    # Illuminated medical emblem + recessed cryogenic bio-vial storage rack (replaces 3 plain cubes!).
    box(p, (1.02, 1.82, -1.61), (.82, .74, .08), 'secondary', corner=.05)
    box(p, (1.02, 1.82, -1.56), (.16, .48, .05), 'eye')
    for x in (.86, 1.18):
        box(p, (x, 1.82, -1.56), (.14, .16, .05), 'eye')
    box(p, (.88, 1.06, -1.58), (1.28, .44, .16), 'secondary', corner=.03)
    box(p, (.88, 1.06, -1.51), (1.16, .34, .04), 'hair')
    for k in range(5):
        vx = .42 + k * .23
        spindle(p, vx, -1.50, [(.045, .92), (.05, 1.16), (.035, 1.20)], 'eye' if k % 2 == 0 else 'accent', 6)
        box(p, (vx, .91, -1.50), (.11, .03, .10), 'metal')
    # Overhead articulated robotic surgical lamp & scanner boom mounted to north wall.
    box(p, (-.10, 2.38, -1.62), (.54, .18, .18), 'metal', corner=.03)
    rod(p, (-.10, 2.38, -1.56), (-.24, 2.24, -.72), .045, 'metal', 5)
    box(p, (-.24, 2.24, -.72), (.16, .14, .16), 'secondary', corner=.03)
    rod(p, (-.24, 2.24, -.72), (-.42, 1.98, -.16), .036, 'metal', 5)
    spindle(p, -.42, -.16, [(.28, 1.88), (.30, 1.94), (.12, 2.02)], 'secondary', 8)
    spindle(p, -.42, -.16, [(.22, 1.87), (.02, 1.87)], 'eye', 8)
    # Cluttered stainless surgical prep cabinet & tray counter along the east wall.
    box(p, (1.58, .58, -.74), (.44, .92, 1.68), 'secondary', corner=.03)
    for y in (.34, .60, .86):
        box(p, (1.35, y, -.74), (.03, .20, 1.48), 'primary')
        box(p, (1.33, y, -.74), (.02, .03, .42), 'metal')
    box(p, (1.54, 1.08, -.74), (.54, .07, 1.76), 'metal', corner=.02)
    box(p, (1.52, 1.13, -1.12), (.34, .03, .44), 'skin')
    for k in range(3):
        spindle(p, 1.54, -.42 + k * .18, [(.04, 1.12), (.045, 1.28), (.025, 1.32)], 'eye' if k != 1 else 'accent', 6)


@asset('clinic_couch', 'Articulated Treatment Couch')
def couch(p):
    # Synty Cyber City articulated ripperdoc surgery rig: hydraulic scissor base, glowing chassis edge,
    # contoured dark cyber-upholstery pads, chrome side armrests, and swing-out micro-vitals arm.
    box(p, (0, .06, 0), (.84, .12, 1.52), 'secondary', corner=.10)
    box(p, (0, .14, 0), (.68, .05, 1.32), 'metal', corner=.06)
    for side in (-1, 1):
        rod(p, (side * .25, .14, .44), (side * .25, .68, -.40), .085, 'metal', 6)
        rod(p, (side * .25, .14, -.44), (side * .25, .68, .40), .085, 'primary', 6)
        rod(p, (side * .25, .16, 0), (side * .25, .68, 0), .055, 'secondary', 6)
    # Chassis deck with glowing cyan perimeter strip.
    box(p, (0, .71, 0), (.86, .12, 1.66), 'secondary', corner=.09)
    box(p, (0, .72, 0), (.89, .035, 1.60), 'eye', corner=.08)
    # Contoured surgical mattress cushions & restraint strap.
    box(p, (0, .84, .34), (.78, .12, .84), 'primary', corner=.08)
    box(p, (0, .91, .34), (.80, .03, .12), 'accent')
    rod(p, (-.42, .88, -.08), (.42, .88, -.08), .075, 'metal', 8)
    for y, z, w, d in ((.93, -.26, .76, .42), (1.08, -.58, .70, .34),
                       (1.24, -.78, .46, .22)):
        box(p, (0, y, z), (w, .16, d), 'primary', corner=.06)
    box(p, (0, 1.15, -.64), (.72, .03, .10), 'accent')
    # Articulated chrome side armrests & swing-out vitals monitor pad.
    for side in (-1, 1):
        rod(p, (side * .43, .74, -.12), (side * .48, .92, -.12), .03, 'metal', 4)
        box(p, (side * .48, .94, .06), (.10, .05, .64), 'secondary', corner=.02)
    rod(p, (-.44, .74, -.52), (-.66, 1.24, -.34), .024, 'metal', 4)
    box(p, (-.66, 1.32, -.28), (.34, .24, .04), 'secondary', corner=.02)
    box(p, (-.66, 1.32, -.255), (.28, .18, .01), 'eye')


@asset('clinic_infusion', 'Twin Infusion Stand')
def infusion(p):
    spindle(p, 0, 0, [(.33, 0), (.33, .07), (.11, .15)], 'secondary')
    rod(p, (0, .12, 0), (0, 1.93, 0), .045, 'metal')
    box(p, (0, 1.93, 0), (.69, .07, .07), 'metal')
    for x in (-.26, .26):
        box(p, (x, 1.69, 0), (.22, .42, .13), 'skin', corner=.045)
        box(p, (x, 1.61, .069), (.17, .14, .025), 'accent')
        rod(p, (x, 1.48, 0), (x*.48, .88, .02), .021, 'metal')


@asset('maintenance_bench', 'Impeller Repair Bay')
def repair(p):
    room(p, 'NW')
    box(p, (0, 1.62, -1.61), (3.35, 1.43, .17), 'hair')
    # The bench stands on the floor (0.12) in front of the tool board: a top at 0.92 m
    # on six legs, a low shelf, and a drawer cabinet under the left end.
    floor, top, z0, z1 = .12, 1.04, -1.50, -.80
    zc, depth = (z0 + z1) / 2, z1 - z0
    box(p, (0, top - .05, zc), (3.20, .10, depth), 'skin', bevel=.015)
    box(p, (0, top - .12, z1 - .02), (3.20, .06, .04), 'accent')
    for x in (-1.54, 0, 1.54):
        for z in (z0 + .05, z1 - .05):
            box(p, (x, (floor + top - .10) / 2, z), (.07, top - .10 - floor, .07), 'metal')
    box(p, (.55, floor + .22, zc), (2.0, .04, depth - .08), 'metal')
    box(p, (-1.05, (floor + top - .10) / 2 + .03, zc), (.86, top - .16 - floor, depth - .06), 'secondary')
    for y in (.38, .62, .82):
        box(p, (-1.05, y, z1 - .01), (.70, .03, .03), 'metal')
    for x, h in ((-1.06, .65), (-.70, .47), (-.34, .34)):
        rod(p, (x, 2.13-h, -1.49), (x, 2.13, -1.49), .055, 'metal')
        box(p, (x, 2.14, -1.48), (.20, .14, .09), 'skin')
    # The impeller housing rests in two cradles on the bench top.
    for z in (-1.36, -1.02):
        box(p, (.70, top + .07, z), (.50, .14, .10), 'secondary')
    rod(p, (.70, top + .30, -1.42), (.70, top + .30, -.98), .29, 'accent', 8)
    rod(p, (.70, top + .30, -.98), (.70, top + .30, -.90), .13, 'hair', 8)


@asset('maintenance_compressor', 'Belt Drive Air Receiver')
def compressor(p):
    for x in (-.54, .54):
        box(p, (x, .12, 0), (.22, .24, .77), 'secondary')
    rod(p, (-.82, .51, 0), (.82, .51, 0), .37, 'accent', 10)
    for x in (-.52, .52):
        rod(p, (x-.05, .51, 0), (x+.05, .51, 0), .391, 'metal', 10)
    box(p, (0, .90, 0), (1.24, .13, .42), 'hair')
    spindle(p, -.31, 0, [(.19, .95), (.21, 1.25), (.16, 1.32)], 'skin')
    rod(p, (.35, 1.13, -.12), (.35, 1.13, .16), .23, 'metal', 8)


@asset('dispatch_control', 'Signal Dispatch Bay')
def dispatch(p):
    room(p, 'NE')
    for x in (-1.08, 1.08):
        box(p, (x, .62, -1.28), (.43, 1, .72), 'secondary', taper=.8)
    box(p, (0, 1.18, -1.32), (3.3, .19, .87), 'skin', corner=.17)
    inset(p, 0, 1.91, -1.75, 3.32, 1.05, 'hair', seal=.10)
    for x, y, length in ((-.92, 1.83, .99), (.1, 2.03, 1.12), (.95, 1.83, .64)):
        box(p, (x, y, -1.67), (length, .064, .037), 'eye')
        box(p, (x, y, -1.64), (.14, .14, .04), 'accent')
    for x in (-1.07, -.75, .75, 1.07):
        box(p, (x, 1.30, -1.19), (.19, .06, .21), 'accent')


@asset('dispatch_sorter', 'Pneumatic Dispatch Sorter')
def sorter(p):
    box(p, (0, .12, 0), (1.47, .24, .66), 'secondary')
    box(p, (0, .48, 0), (1.39, .53, .60), 'primary', corner=.09)
    for x in (-.43, 0, .43):
        spindle(p, x, 0, [(.18, .74), (.20, .85), (.16, 1.52)], 'metal')
        spindle(p, x, 0, [(.17, 1.15), (.17, 1.40)], 'accent')
    box(p, (0, 1.57, 0), (1.40, .12, .49), 'skin', corner=.08)


def frame(p, posts, header):
    # Fit under the ceiling at 2.68 m above the finished floor.
    for x in (-1.56, 1.56):
        box(p, (x, 1.22, 0), (.88, 2.44, .28), posts)
        for side in (-1, 1):
            box(p, (x*.77, 1.49, side*.15), (.10, 1.48, .055), 'accent')
    box(p, (0, 2.56, 0), (4, .24, .38), header)
    box(p, (0, 2.415, 0), (1.75, .05, .24), 'eye')


@asset('clinic_seal', 'Clean Room Seal')
def seal(p):
    frame(p, 'skin', 'primary')
    for x in (-1.34, 1.34):
        box(p, (x, 1.44, .19), (.32, .42, .08), 'hair', corner=.04)
        box(p, (x, 1.48, .24), (.18, .14, .03), 'eye')


@asset('maintenance_gate', 'Workshop Impact Gate')
def gate(p):
    frame(p, 'metal', 'accent')
    for x in (-1.57, 1.57):
        for y in (.34, .62, .90):
            box(p, (x, y, 0), (.86, .14, .42), 'hair')


@asset('dispatch_port', 'Signal Room Portal')
def port(p):
    frame(p, 'hair', 'skin')
    for x in (-1.58, 1.58):
        box(p, (x, 1.85, -.17), (.58, .58, .13), 'primary', corner=.09)
        for y in (1.76, 1.95):
            box(p, (x, y, -.25), (.34, .065, .05), 'eye')


def roof_plate(p):
    box(p, (0, .20, 0), (4, .16, 4), 'secondary')
    for side in 'NS':
        edge(p, side, 0, .06, .09, 4, .12, .18, 'primary')
    for x in (-.99, .99):
        box(p, (x, .075, 0), (.32, .09, 2.17), 'metal')
        box(p, (x, .025, 0), (.23, .05, 1.89), 'eye')


@asset('roof_lantern', 'Lantern Roof Walk')
def lantern_roof(p):
    roof_plate(p)
    guard(p, 'N')
    # Keep a clear east-west path on the south half.
    for x in (-1.04, .98):
        box(p, (x, .63, -.99), (1.62, .70, 1.08), 'hair', taper=(.83, .54))
        box(p, (x, 1.02, -.99), (1.44, .12, .66), 'skin')
        box(p, (x, .60, -.44), (1.20, .16, .08), 'eye')


@asset('roof_scoop', 'Exhaust Scoop Roof Walk')
def scoop_roof(p):
    roof_plate(p)
    guard(p, 'W')
    # The exhaust stack leaves the east side open at both ends.
    box(p, (-1.06, .52, -.38), (1.48, .48, 2.35), 'secondary', corner=.14)
    for z, h in ((-1.12, 1.12), (-.43, .89), (.26, .66)):
        box(p, (-1.06, .76+h/2, z), (1.27, h, .57), 'metal', taper=(.89, .72))
        box(p, (-1.06, .79+h, z), (1.19, .08, .46), 'hair')


@asset('dispatch_ceiling', 'Signal Cable Ceiling')
def ceiling(p):
    box(p, (0, .215, 0), (4, .13, 4), 'primary')
    for x in (-1.34, 1.34):
        edge(p, 'E' if x > 0 else 'W', 0, .09, .66, 4, .18, .49, 'metal')
    box(p, (0, .075, 0), (1.84, .15, .46), 'eye')


@asset('balcony_crossing', 'Recovery Balcony Crossing')
def balcony(p):
    slab(p, .28)
    # Corner bollards protect the four open ports.
    for x in (-1.72, 1.72):
        for z in (-1.72, 1.72):
            box(p, (x, .66, z), (.27, .76, .27), 'primary', corner=.045)
            box(p, (x, 1.02, z), (.32, .13, .32), 'accent', corner=.06)


@asset('front_bow', 'Bow Window Lodging Front')
def lodging(p):
    facade(p)
    for y in (1.36, 4.16):
        box(p, (0, y-.62, .04), (3.27, .34, 1.28), 'secondary', corner=.29)
        box(p, (0, y+.03, .03), (3.08, 1.02, 1.19), 'hair', corner=.31)
        for x in (-1, 0, 1):
            box(p, (x, y+.03, .63), (.09, 1.03, .08), 'skin')
        for x in (-1.34, .49):
            box(p, (x, y+.37, .63), (.42, .17, .04), 'eye')
        box(p, (0, y+.64, .04), (3.34, .20, 1.34), 'metal', corner=.29)


@asset('tower_condenser', 'Split Condenser Tower')
def tower(p):
    box(p, (0, 2.8, 0), (4, 5.6, 4), 'secondary')
    for x, h in ((-.96, 8.40), (.96, 5.60)):
        box(p, (x, 5.6+h/2, 0), (1.83, h, 3.52), 'primary', corner=.18)
        for y in (6.6, 8.4, 10.2):
            box(p, (x, y, 0), (1.90, .32, 3.59), 'hair', corner=.17)
        for z in (-1.77, 1.77):
            for y in (6.1, 7.9, 9.7):
                box(p, (x, y, z), (1.22, .43, .09), 'skin')
                box(p, (x+.27, y, z), (.12, .45, .13), 'secondary')
        spindle(p, x, -.38, [(.74, 5.60+h), (.69, 5.98+h), (.47, 6.47+h)], 'metal')


@asset('maintenance_reel', 'Repair Hose Cart')
def reel(p):
    for x in (-.38, .38):
        rod(p, (x-.05, .17, 0), (x+.05, .17, 0), .17, 'hair', 8)
        rod(p, (x, .17, 0), (x, .83, -.25), .045, 'metal')
        rod(p, (x-.04, .49, 0), (x+.04, .49, 0), .31, 'accent', 10)
    rod(p, (-.37, .49, 0), (.37, .49, 0), .24, 'hair', 10)
    rod(p, (-.38, .83, -.25), (.38, .83, -.25), .05, 'skin')


@asset('dispatch_chair', 'Signal Operator Chair')
def chair(p):
    spindle(p, 0, 0, [(.33, 0), (.34, .07), (.10, .15), (.07, .43)], 'metal')
    box(p, (0, .48, 0), (.59, .13, .55), 'primary', corner=.07)
    box(p, (0, .71, .22), (.16, .48, .09), 'metal')
    box(p, (0, .86, .24), (.56, .35, .14), 'accent', corner=.06)


@asset('balcony_bent', 'High Balcony Transfer Frame')
def bent(p):
    # The two columns leave the ground route open along the centre line.
    for x in (-1.76, 1.76):
        box(p, (x, 4.00, 0), (.32, 8, .44), 'primary')
        rod(p, (x, 6.82, 0), (x*.45, 8.09, 0), .13, 'metal', 4)
        box(p, (x, .15, 0), (.48, .30, .62), 'secondary')
    box(p, (0, 8.20, 0), (4, .40, .50), 'secondary')


@asset('clinic_landing', 'Sheltered Recovery Landing')
def recovery(p):
    # The 0.40 m deck aligns the floor with a room on a 0.28 m deck.
    slab(p, .40)
    for side in 'SW':
        guard(p, side)
    for x in (-1.56, .63):
        box(p, (x, 1.63, 1.51), (.12, 2.46, .17), 'metal')
        box(p, (x, .62, 1.23), (.28, .44, .45), 'secondary')
    box(p, (-.47, .88, 1.23), (2.56, .13, .57), 'skin', corner=.07)
    box(p, (-.47, 1.16, 1.48), (2.44, .43, .11), 'primary')
    box(p, (-.47, 2.89, 1.26), (2.85, .14, 1.43), 'primary', corner=.15)
    box(p, (-.47, 2.79, 1.05), (1.59, .08, .18), 'eye')


@asset('front_tea_window', 'Street Tea Window')
def tea_window(p):
    facade(p)
    inset(p, 0, 1.59, -.20, 3.38, 1.44, 'hair')
    box(p, (0, 1.06, .12), (3.52, .16, 1.02), 'skin', corner=.11)
    box(p, (0, 2.45, .10), (3.88, .18, 1.28), 'accent', corner=.13)
    box(p, (0, 2.32, .47), (2.80, .08, .16), 'eye')
    for x in (-1.08, -.52):
        spindle(p, x, .06, [(.15, 1.14), (.22, 1.22), (.22, 1.52), (.13, 1.60)], 'metal')
    for x in (-.94, .94):
        inset(p, x, 4.23, -.20, 1.62, 1.42, 'hair')
        box(p, (x, 3.44, .09), (1.68, .16, .88), 'primary', corner=.10)
    for x in (.65, 1.17):
        box(p, (x, 1.68, -.10), (.39, .57, .08), 'skin')


@asset('arcade_crossing', 'Four-Way Arcade Crossing')
def arcade(p):
    slab(p, .12)
    # Keep both centre lines open. Pair the shelters at opposite corners.
    for sign in (-1, 1):
        x, z = sign*1.62, sign*1.55
        box(p, (x, 1.46, z), (.34, 2.68, .42), 'primary')
        box(p, (x, .47, z), (.52, .70, .55), 'metal', corner=.09)
        box(p, (x*.82, 2.89, z*.78), (1.32, .18, 1.53), 'secondary', corner=.12)
        box(p, (x*.79, 2.76, z*.76), (.69, .08, .33), 'eye')
        box(p, (x, 1.62, z), (.37, .19, .45), 'accent')


@asset('front_footway', 'Shopfront Drain Walk')
def footway(p):
    slab(p, .12, depth=1)
    for x in (-1.55, 1.55):
        box(p, (x, .123, .35), (.64, .006, .15), 'metal')
        for dx in (-.20, 0, .20):
            box(p, (x+dx, .128, .35), (.10, .006, .09), 'hair')
