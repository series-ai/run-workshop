"""Floodline facade dressing, roof clutter, lettered signs, ads and near sky traffic. Units are metres, Y up.

The build moves each piece so that its bounding box is centred on X and Z and its lowest
point is at Y = 0. A placement position is the footprint centre.

Facade pieces. Each piece has a flat back at its minimum Z and its face looks to +Z. Put the
centre at the wall face + depth / 2, with the same turn as the wall.
- The balcony stack is 4.0 m wide, 8.7 m tall and 1.15 m deep. It gives three 2.8 m storeys.
  Put its base on a storey line (2.8 or 5.6 m above the street).
- The grille bay is 4.0 m wide, 2.6 m tall and 1.05 m deep: two caged windows and an AC unit.
- The service riser is 1.2 m wide, 10.0 m tall and 0.6 m deep: pipes, AC units and a cable run.
- The vertical signs are blades that stand out from the wall. The hotel blade is 6.2 m tall with
  its cap and 1.36 m deep. The bar blade is 3.7 m tall and 1.16 m deep.
- The neon strips are 0.14 m deep. The magenta strip is a 9.0 m vertical edge with 0.8 m returns.
  The cyan band is a 4.0 m storey band. The amber strip is a 6.0 m dashed vertical.
- The awning row is 4.0 m wide and 1.45 m deep. Its wall line is 1.05 m above its lowest point
  (the lanterns). Put the lowest point 2.4 m or more above the street.

Spans and roofs.
- The cable swag spans 10.0 m along X. Its end clamps are at the top. It sags 1.6 m.
- The roof tank cluster fills a 4.0 x 4.0 m roof bay. The antenna mast is 6.6 m tall.

Ads. Each ad board is a wall piece with a flat back at its minimum Z, 0.16 m deep.

Near sky traffic. The lane runs 17.6 m along Z with three hover cars and their light trails.
Put it 4.5 to 7 m above a street, across or along a route view.

Underpass soffit. The light rig is 7.0 m wide, 6.0 m long and 0.6 m tall. Put its top against
the underside of a road deck.
"""

from math import cos, pi, sin

from polykit import V, X, Y, Z
from props_cyber_district import box, rod, spindle
from props_environment_cyberpunk import quad
from props_environment_cyberpunk_holo import FONT, ad_frame, front, stroke, text


ENVIRONMENT_PROPS = []


def asset(key, label):
    def register(builder):
        builder.__name__ = 'prop_cyberpunk_env_' + key
        ENVIRONMENT_PROPS.append((builder, label))
        return builder
    return register


# ---- Shared helpers ------------------------------------------------------------------------

def plane_stroke(p, origin, right, up, normal, a, b, width, role, ao=0.0):
    """A flat bar from 2D point a to b in the plane (origin, right, up). It faces `normal`."""
    a3 = origin + right * a[0] + up * a[1]
    b3 = origin + right * b[0] + up * b[1]
    d = b3 - a3
    d = d.normalized() if d.length > 1e-6 else up
    n = normal.cross(d).normalized() * (width / 2)
    a3, b3 = a3 - d * (width / 2), b3 + d * (width / 2)
    ids = [p.vert(a3 - n), p.vert(b3 - n), p.vert(b3 + n), p.vert(a3 + n)]
    p.face(ids, role, ao=ao, toward=normal)


def plane_text(p, word, origin, right, up, normal, height, role, ao=.2, weight=.22):
    """Block letters centred on `origin` in the plane (right, up)."""
    unit = height / 4
    pitch = unit * 3.1
    left = -(len(word) * pitch - unit) / 2
    for i, char in enumerate(word):
        ox = left + i * pitch
        for x0, y0, x1, y1 in FONT.get(char, ()):
            plane_stroke(p, origin, right, up, normal,
                         (ox + x0 * unit, -height / 2 + y0 * unit), (ox + x1 * unit, -height / 2 + y1 * unit),
                         height * weight, role, ao)


def blade_letters(p, word, x_face, z_mid, y_top, height, gap, role):
    """Stack upright letters down both faces of a blade that lies in the YZ plane at |x| = x_face."""
    for side in (-1, 1):
        normal = V(side, 0, 0)
        right = V(0, 0, -side)
        for i, char in enumerate(word):
            origin = V(side * x_face, y_top - height / 2 - i * (height + gap), z_mid)
            plane_text(p, char, origin, right, Y, normal, height, role, weight=.24)


def ac_unit(p, x, y, z, role='metal', fan='secondary'):
    """A wall AC unit: body centre (x, y, z), 0.80 x 0.56 x 0.50, with a fan face and fins."""
    box(p, (x, y, z), (.80, .56, .50), role, corner=.03)
    p.plate(V(x - .14, y, z + .251), Z, Y, .40, .40, .015, fan, corner=.18, shrink=.9)
    for k in (-1, 0, 1):
        front(p, x + .27, y + k * .14, z + .252, .16, .05, 'secondary')


# ---- Facade dressing -----------------------------------------------------------------------

@asset('facade_balcony_stack', 'Stacked Tenement Balconies')
def balcony_stack(p):
    W, S = 4.0, 2.8
    for k in range(3):
        y0 = k * S + .30
        # The slab with a lit soffit edge, a railing with balusters and an infill panel.
        box(p, (0, y0 + .06, .58), (W, .12, 1.10), 'secondary')
        box(p, (0, y0 + 1.05, 1.08), (W, .06, .06), 'metal')
        quad(p, (0, y0 + .58, 1.07), X, Y, W - .1, .86, 'hair')
        for x in (-1.96, -.66, .66, 1.96):
            box(p, (x, y0 + .58, 1.08), (.05, .92, .05), 'metal')
        for x in (-1.97, 1.97):
            box(p, (x, y0 + 1.05, .58), (.05, .06, 1.0), 'metal')
        # A lit window and a door behind the balcony.
        quad(p, (-.85, y0 + 1.25, .02), X, Y, 1.30, 1.25, 'hair')
        quad(p, (-.85, y0 + 1.20, .03), X, Y, 1.10, .95, 'eye' if k != 1 else 'skin')
        quad(p, (.75, y0 + 1.10, .02), X, Y, .90, 2.00, 'primary')
        quad(p, (.75, y0 + 2.08, .03), X, Y, .90, .06, 'accent')
        if k == 0:
            ac_unit(p, 1.45, y0 + .45, .45)
            for x in (-1.5, 1.5):
                rod(p, V(x, y0 - .30, .04), V(x, y0, .95), .035, 'metal', 4)
        elif k == 1:
            box(p, (-1.40, y0 + .32, .85), (.90, .30, .30), 'accent')
            for x in (-1.65, -1.40, -1.15):
                spindle(p, x, .85, [(.10, y0 + .47), (.16, y0 + .70), (.04, y0 + .86)], 'skin', 5)
            ac_unit(p, 1.40, y0 + .45, .45)
        else:
            rod(p, V(-1.9, y0 + 1.75, .95), V(1.9, y0 + 1.75, .95), .012, 'metal', 3)
            for x, role in ((-1.2, 'accent'), (-.55, 'skin'), (.25, 'primary'), (.95, 'accent')):
                box(p, (x, y0 + 1.48, .95), (.42, .52, .02), role)
    # The roof canopy of the top balcony, and a downpipe beside the stack.
    box(p, (0, 3 * S + .32, .62), (W, .10, 1.24), 'secondary', taper=(1.0, .92))
    p.prism(V(-2.0, 0, .10), V(-2.0, 3 * S + .40, .10), .07, .07, 5, 'metal', up=Z)


@asset('facade_grille_bay', 'Caged Window Bay')
def grille_bay(p):
    W = 4.0
    box(p, (0, .06, .26), (W, .12, .52), 'secondary')
    box(p, (0, 2.54, .20), (W, .12, .40), 'secondary')
    for x, lit in ((-1.0, True), (1.0, False)):
        quad(p, (x, 1.30, .02), X, Y, 1.50, 1.70, 'hair')
        quad(p, (x, 1.24, .03), X, Y, 1.30, 1.40, 'eye' if lit else 'primary')
        # A cage of bars in front of the window.
        for k in range(5):
            front(p, x - .64 + k * .32, 1.30, .40, .04, 1.80, 'metal')
        for y in (.44, 2.16):
            box(p, (x, y, .22), (1.56, .06, .40), 'metal')
        front(p, x, 1.30, .401, 1.36, .04, 'metal')
    ac_unit(p, 1.0, .52, .78)
    box(p, (-1.0, .32, .62), (1.20, .26, .26), 'accent')
    for x in (-1.30, -1.0, -.70):
        spindle(p, x, .62, [(.10, .45), (.15, .66), (.04, .80)], 'skin', 5)
    p.prism(V(1.88, 0, .08), V(1.88, 2.60, .08), .05, .05, 5, 'metal', up=Z)


@asset('facade_service_riser', 'Facade Service Riser')
def service_riser(p):
    H = 10.0
    p.prism(V(-.38, 0, .18), V(-.38, H, .18), .12, .12, 6, 'metal', up=Z)
    p.prism(V(-.05, 0, .14), V(-.05, H, .14), .07, .07, 5, 'secondary', up=Z)
    for y in (1.2, 3.7, 6.2, 8.7):
        box(p, (-.22, y, .14), (.62, .08, .30), 'secondary')
    # Three AC units on brackets, a junction box with a lit status bar, and a cable run.
    for y, x in ((2.3, .22), (5.0, .18), (7.6, .22)):
        ac_unit(p, x, y, .32)
        box(p, (x, y - .34, .32), (.84, .06, .52), 'metal')
    box(p, (.30, 3.6, .14), (.40, .52, .22), 'primary')
    front(p, .30, 3.74, .251, .26, .06, 'eye')
    box(p, (.30, 8.8, .14), (.40, .52, .22), 'primary')
    front(p, .30, 8.94, .251, .26, .06, 'eye')
    for k, x in enumerate((.42, .50, .58)):
        path = [V(x + .03 * sin(i * 1.3 + k), i * H / 5, .05 + .02 * k) for i in range(6)]
        p.tube(path, [.025] * 6, 3, 'hair', up=Z)
    p.plate(V(-.22, 4.6, .32), Z, Y, .42, .30, .02, 'accent', shrink=.9)


@asset('facade_sign_hotel', 'Vertical Hotel Blade Sign')
def sign_hotel(p):
    T, Z0, Z1, Y0, Y1 = .22, .30, 1.30, .25, 5.40
    zc, depth = (Z0 + Z1) / 2, Z1 - Z0
    box(p, (0, (Y0 + Y1) / 2, zc), (T, Y1 - Y0, depth), 'hair')
    # A lit edge frame on the blade, two wall brackets and a glyph cap.
    box(p, (0, Y1 + .04, zc), (T + .04, .08, depth + .04), 'skin')
    box(p, (0, Y0 - .04, zc), (T + .04, .08, depth + .04), 'skin')
    box(p, (0, (Y0 + Y1) / 2, Z1 + .03), (T + .04, Y1 - Y0 + .16, .06), 'skin')
    for y in (Y0 + .35, Y1 - .35):
        box(p, (0, y, Z0 / 2), (.10, .10, Z0), 'metal')
    blade_letters(p, 'HOTEL', T / 2 + .003, zc, Y1 - .25, .62, .30, 'eye')
    box(p, (0, Y1 + .38, zc), (T, .55, .55), 'accent', corner=.12)
    box(p, (0, 0, zc), (.08, .25, .08), 'metal')


@asset('facade_sign_bar', 'Vertical Bar Blade Sign')
def sign_bar(p):
    T, Z0, Z1, Y0, Y1 = .20, .25, 1.10, .20, 3.90
    zc, depth = (Z0 + Z1) / 2, Z1 - Z0
    box(p, (0, (Y0 + Y1) / 2, zc), (T, Y1 - Y0, depth), 'hair')
    box(p, (0, (Y0 + Y1) / 2, Z1 + .03), (T + .04, Y1 - Y0, .06), 'skin')
    box(p, (0, (Y0 + Y1) / 2, Z0 + .03), (T + .04, Y1 - Y0, .06), 'skin')
    for y in (Y0 + .30, Y1 - .30):
        box(p, (0, y, Z0 / 2), (.08, .08, Z0), 'metal')
    # A cocktail glass icon above the word BAR and a 24 tag.
    for side in (-1, 1):
        normal, right = V(side, 0, 0), V(0, 0, -side)
        o = V(side * (T / 2 + .003), Y1 - .55, zc)
        for a, b in (((-.28, .22), (.28, .22)), ((-.28, .22), (0, -.12)), ((.28, .22), (0, -.12)),
                     ((0, -.12), (0, -.36)), ((-.16, -.38), (.16, -.38)), ((.10, .22), (.24, .38))):
            plane_stroke(p, o, right, Y, normal, a, b, .05, 'eye')
        plane_stroke(p, o, right, Y, normal, (-.04, .10), (.04, .10), .09, 'accent')
    blade_letters(p, 'BAR', T / 2 + .003, zc, Y1 - 1.20, .50, .22, 'eye')
    for side in (-1, 1):
        plane_text(p, '20', V(side * (T / 2 + .003), Y0 + .30, zc), V(0, 0, -side), Y, V(side, 0, 0), .26, 'accent')


def neon_bar(p, a, b, role='eye'):
    """A square neon tube from a to b, 0.07 m thick, with a dark backing rail."""
    a, b = V(*a), V(*b)
    p.prism(a, b, .05, .05, 4, role, up=Z if abs((b - a).normalized().y) < .9 else X, phase=pi / 4)


@asset('facade_neon_magenta', 'Magenta Neon Edge Strip')
def neon_magenta(p):
    H = 9.0
    box(p, (0, H / 2, .03), (.16, H + .1, .06), 'secondary')
    neon_bar(p, (0, 0, .10), (0, H, .10))
    neon_bar(p, (0, H, .10), (-.8, H, .10))
    neon_bar(p, (0, 0, .10), (-.8, 0, .10))
    for y in (2.8, 5.6):
        neon_bar(p, (0, y, .10), (-.45, y, .10))
    for y in (1.0, 4.2, 7.4):
        box(p, (0, y, .07), (.22, .10, .14), 'metal')


@asset('facade_neon_cyan', 'Cyan Neon Storey Band')
def neon_cyan(p):
    W = 4.0
    box(p, (0, .20, .03), (W + .1, .40, .06), 'secondary')
    neon_bar(p, (-W / 2, .32, .10), (W / 2, .32, .10))
    for k in range(7):
        x = -W / 2 + .30 + k * .57
        neon_bar(p, (x, .08, .10), (x + .30, .08, .10), 'accent')
    for x in (-W / 2, W / 2):
        neon_bar(p, (x, .32, .10), (x, .0, .10))


@asset('facade_neon_amber', 'Amber Dashed Neon Strip')
def neon_amber(p):
    H = 6.0
    box(p, (0, H / 2, .03), (.14, H, .06), 'secondary')
    for k in range(8):
        y0 = .10 + k * .74
        neon_bar(p, (0, y0, .10), (0, y0 + .48, .10))
    for y in (0.0, H):
        box(p, (0, y + (.04 if y == 0 else -.04), .07), (.30, .08, .14), 'metal')


@asset('facade_awning_row', 'Striped Shop Awning')
def awning_row(p):
    W, D, TOP, LOW = 4.0, 1.40, 1.05 + .55, .55 + .55
    # Wall plate, two arms, striped canted fabric and a valance with a lit underside.
    box(p, (0, TOP + .06, .04), (W, .12, .08), 'metal')
    for x in (-1.8, 1.8):
        rod(p, V(x, TOP, .06), V(x, LOW, D), .03, 'metal', 4)
    n = 6
    for k in range(n):
        x0 = -W / 2 + k * W / n
        x1 = x0 + W / n
        p.loft([[V(x0, TOP, .08), V(x1, TOP, .08)], [V(x0, LOW, D), V(x1, LOW, D)]],
               'primary' if k % 2 == 0 else 'skin', closed=False, two_sided=True, thickness=.006)
    box(p, (0, LOW - .11, D + .01), (W, .22, .04), 'accent')
    box(p, (0, LOW - .24, D - .02), (W - .1, .04, .05), 'eye')
    # Two hanging lanterns and a shop name on the valance.
    for x in (-1.2, 1.2):
        rod(p, V(x, LOW - .24, D - .1), V(x, LOW - .40, D - .1), .01, 'metal', 3)
        spindle(p, x, D - .1, [(.05, 0), (.16, .12), (.15, .30), (.05, .40)], 'eye', 6)
    text(p, 'NOODLE', 0, LOW - .11, D + .032, .14, 'skin', weight=.24)
    box(p, (0, TOP + .45, .06), (1.8, .50, .08), 'hair')
    text(p, 'TEA', 0, TOP + .45, .101, .30, 'eye', weight=.24)


@asset('facade_cable_swag', 'Sagging Street Cable Swag')
def cable_swag(p):
    L = 10.0
    top = 1.60
    for k, (z, sag, role) in enumerate(((-.30, 1.10, 'hair'), (-.10, 1.45, 'secondary'), (.12, .80, 'hair'),
                                        (.32, 1.25, 'secondary'))):
        path = [V(-L / 2 + i * L / 6, top - k * .04 - sag * sin(pi * i / 6), z) for i in range(7)]
        p.tube(path, [.025] * 7, 3, role, up=Z)
    for x in (-L / 2, L / 2):
        box(p, (x, top - .05, .01), (.20, .30, .80), 'metal')
    # Lanterns and pennants hang from the lowest cable.
    for x in (-2.8, 0.0, 2.8):
        y = top - .04 - 1.45 * sin(pi * (x + L / 2) / L)
        rod(p, V(x, y, -.10), V(x, y - .25, -.10), .01, 'metal', 3)
        spindle(p, x, -.10, [(.06, y - .60), (.18, y - .48), (.17, y - .32), (.06, y - .25)], 'eye', 6)
    for i, x in enumerate((-3.9, -1.4, 1.4, 3.9)):
        y = top - .08 - .80 * sin(pi * (x + L / 2) / L)
        p.slab([V(x - .22, y, .12), V(x + .22, y, .12), V(x, y - .42, .12)], .02,
               'accent' if i % 2 else 'skin', normal=Z, shrink=.9, back=True)


# ---- Roof clutter --------------------------------------------------------------------------

@asset('roof_tank_cluster', 'Rooftop Tank and Vent Cluster')
def roof_tank_cluster(p):
    # A water tank on legs, an AC condenser, two vent cowls, a dish and a conduit run.
    for x, z in ((-1.55, -1.55), (-.45, -1.55), (-1.55, -.45), (-.45, -.45)):
        box(p, (x, .55, z), (.10, 1.10, .10), 'metal')
    box(p, (-1.0, 1.12, -1.0), (1.30, .06, 1.30), 'secondary')
    spindle(p, -1.0, -1.0, [(.62, 1.15), (.66, 1.25), (.66, 2.35), (.50, 2.55), (.08, 2.65)], 'primary', 8)
    spindle(p, -1.0, -1.0, [(.67, 1.75), (.67, 1.85)], 'accent', 8)
    box(p, (1.0, .45, -1.1), (1.40, .90, .90), 'skin', corner=.04)
    p.plate(V(1.0, .901, -1.1), Y, Z, .70, .70, .02, 'metal', corner=.30, shrink=.9)
    for x, z in ((.9, .9), (1.5, .3)):
        box(p, (x, .30, z), (.40, .60, .40), 'metal')
        box(p, (x, .66, z), (.56, .12, .56), 'secondary')
    rod(p, V(-1.2, 0, 1.2), V(-1.2, .90, 1.2), .04, 'metal', 4)
    p.lathe([(.06, 0), (.42, .16), (.48, .22)], 6, 'skin', center=(-1.2, .90, 1.2), cap_start=True)
    box(p, (0, .08, .4), (3.6, .16, .16), 'secondary')
    box(p, (0, .18, .4), (.30, .08, .30), 'eye')


@asset('roof_antenna_mast', 'Rooftop Antenna Mast')
def roof_antenna_mast(p):
    H = 6.2
    box(p, (0, .08, 0), (1.4, .16, 1.4), 'secondary')
    legs = [V(.45 * cos(a), 0, .45 * sin(a)) for a in (pi / 2, pi / 2 + 2 * pi / 3, pi / 2 + 4 * pi / 3)]
    tops = [V(.10 * cos(a), H, .10 * sin(a)) for a in (pi / 2, pi / 2 + 2 * pi / 3, pi / 2 + 4 * pi / 3)]
    for a, b in zip(legs, tops):
        rod(p, a + V(0, .16, 0), b, .035, 'metal', 4)
    for t in (.25, .5, .75):
        ring_pts = [a.lerp(b, t) for a, b in zip(legs, tops)]
        for i in range(3):
            rod(p, ring_pts[i], ring_pts[(i + 1) % 3], .02, 'metal', 3)
    for y, side, r in ((3.2, 1, .45), (4.4, -1, .35)):
        c = V(side * .35, y, 0)
        p.lathe([(.05, 0), (r * .9, .14), (r, .19)], 6, 'skin', center=(c.x, c.y, c.z), cap_start=True)
        rod(p, c - V(side * .30, 0, 0), c, .025, 'metal', 3)
    box(p, (0, H + .12, 0), (.18, .24, .18), 'eye')
    box(p, (0, H * .55, 0), (.14, .14, .14), 'eye')
    rod(p, V(0, H + .24, 0), V(0, H + .40, 0), .015, 'metal', 3)


# ---- Ads -------------------------------------------------------------------------------------

@asset('ad_robot', 'Robot Butler Ad Board')
def ad_robot(p):
    W, H, Y0 = 3.2, 2.0, 1.0
    ad_frame(p, W, H, Y0)
    front(p, 0, Y0, .121, W - .12, H - .12, 'hair')
    # A robot head with lit eyes, an antenna and a grille mouth, beside the word BOT.
    p.plate(V(-.85, Y0 - .05, .122), Z, Y, 1.05, .95, .03, 'primary', corner=.20, shrink=.95)
    for x in (-1.10, -.60):
        p.plate(V(x, Y0 + .08, .152), Z, Y, .26, .20, .01, 'eye', corner=.08, shrink=.9)
    for k in range(4):
        front(p, -1.06 + k * .14, Y0 - .30, .153, .07, .16, 'secondary')
    stroke(p, (-.85, Y0 + .43), (-.85, Y0 + .70), .04, .123, 'metal')
    p.plate(V(-.85, Y0 + .74, .123), Z, Y, .12, .12, .01, 'accent', corner=.05, shrink=.9)
    for x in (-1.42, -.28):
        front(p, x, Y0 - .05, .124, .10, .34, 'metal')
    text(p, 'BOT', .65, Y0 + .30, .125, .62, 'eye')
    text(p, 'MK-2', .65, Y0 - .40, .125, .28, 'skin')
    front(p, .65, Y0 - .72, .124, 1.50, .08, 'accent')


@asset('ad_cocktail', 'Cocktail Bar Ad Board')
def ad_cocktail(p):
    W, H, Y0 = 2.4, 2.4, 1.2
    ad_frame(p, W, H, Y0)
    front(p, 0, Y0, .121, W - .12, H - .12, 'hair')
    # A tilted martini glass with an olive, rays of light and the words BAR and OPEN.
    cx, cy = -.10, Y0 + .30
    p.slab([V(cx - .55, cy + .35, .122), V(cx + .55, cy + .35, .122), V(cx, cy - .25, .122)], .02, 'accent',
           normal=Z, shrink=.92, back=True)
    stroke(p, (cx, cy - .25), (cx, cy - .70), .06, .124, 'skin')
    stroke(p, (cx - .25, cy - .72), (cx + .25, cy - .72), .06, .124, 'skin')
    p.plate(V(cx + .18, cy + .18, .146), Z, Y, .14, .14, .01, 'primary', corner=.06, shrink=.9)
    stroke(p, (cx + .18, cy + .18), (cx + .42, cy + .55), .025, .147, 'metal')
    for k in range(5):
        a = pi * (.15 + k * .175)
        stroke(p, (cx + .75 * cos(a), cy + .15 + .75 * sin(a)), (cx + .95 * cos(a), cy + .15 + .95 * sin(a)),
               .04, .123, 'eye')
    text(p, 'BAR', 0, Y0 - .62, .125, .40, 'eye')
    text(p, 'OPEN', 0, Y0 - .98, .125, .18, 'skin')


@asset('ad_koi', 'Koi Pond Ad Board')
def ad_koi(p):
    W, H, Y0 = 3.6, 1.6, .8
    ad_frame(p, W, H, Y0)
    front(p, 0, Y0, .121, W - .12, H - .12, 'hair')
    # A koi with a forked tail and fins swims over three wave lines.
    body = [V(-1.55 + .9 * (1 + cos(a)) * .5 * 1.6, Y0 + .05 + .26 * sin(a), .122) for a in
            [i * 2 * pi / 10 for i in range(10)]]
    p.slab(body, .03, 'accent', normal=Z, shrink=.94, back=True)
    p.slab([V(-1.58, Y0 + .05, .122), V(-1.95, Y0 + .38, .122), V(-1.85, Y0 + .05, .122),
            V(-1.95, Y0 - .28, .122)], .02, 'accent', normal=Z, shrink=.9, back=True)
    for (x, y) in ((-.95, Y0 + .10), (-.62, Y0 - .02)):
        p.plate(V(x, y, .153), Z, Y, .18, .12, .01, 'skin', corner=.05, shrink=.9)
    p.slab([V(-.95, Y0 + .28, .123), V(-.70, Y0 + .48, .123), V(-.60, Y0 + .26, .123)], .02, 'skin',
           normal=Z, shrink=.9, back=True)
    p.plate(V(-.32, Y0 + .10, .153), Z, Y, .06, .06, .01, 'secondary', shrink=.9)
    for k in range(3):
        y = Y0 - .45 + k * .10
        for j in range(3):
            x0 = -1.85 + j * .55
            stroke(p, (x0, y), (x0 + .25, y + .06), .03, .123, 'eye')
            stroke(p, (x0 + .25, y + .06), (x0 + .50, y), .03, .123, 'eye')
    text(p, 'KOI', .95, Y0 + .20, .125, .62, 'eye')
    text(p, 'TEA HALL', .95, Y0 - .42, .125, .18, 'skin', weight=.24)


# ---- Near sky traffic ------------------------------------------------------------------------

@asset('sky_traffic_near', 'Near Sky Traffic Lane')
def sky_traffic_near(p):
    # Three hover cars run along Z at two heights. Each car trails a light streak behind it.
    cars = ((-5.2, .00, 'primary'), (.4, .70, 'accent'), (5.6, .25, 'secondary'))
    for z, lift, role in cars:
        y = .30 + lift
        box(p, (0, y, z), (1.50, .34, 2.90), role, taper=(.9, .9), corner=.18)
        box(p, (0, y + .30, z - .15), (.96, .28, 1.30), 'hair', taper=(.75, .8))
        quad(p, (0, y, z - 1.451), -X, Y, 1.20, .10, 'skin')
        quad(p, (0, y + .02, z + 1.451), X, Y, 1.10, .07, 'eye')
        for x in (-.55, .55):
            box(p, (x, y - .22, z), (.30, .08, 2.20), 'eye')
        box(p, (0, y, z - 2.90), (.08, .05, 2.80), 'skin')
    for z in (-7.9, 7.9):
        box(p, (0, .02, z), (.30, .04, .30), 'metal')


# ---- Underpass soffit ------------------------------------------------------------------------

@asset('underpass_soffit_lights', 'Underpass Soffit Light Rig')
def underpass_soffit_lights(p):
    # Hangs under a road deck. The top is flat at its highest point. Three lit strips run along Z
    # over the lanes, crossed by cable trays, with a lane sign over the centre.
    W, L, TOP = 7.0, 6.0, .60
    for x in (-2.4, 0.0, 2.4):
        box(p, (x, TOP - .07, 0), (.34, .06, L), 'secondary')
        box(p, (x, TOP - .12, 0), (.14, .05, L - .2), 'eye')
    for z in (-2.7, -.9, .9, 2.7):
        box(p, (0, TOP - .03, z), (W, .06, .18), 'metal')
    p.prism(V(-3.3, TOP - .10, -L / 2), V(-3.3, TOP - .10, L / 2), .07, .07, 5, 'accent', up=Y)
    for z in (-2.0, 1.2):
        box(p, (3.2, TOP - .14, z), (.40, .22, .50), 'metal')
        front(p, 3.2, TOP - .14, z + .251, .26, .06, 'eye')
    # A lane sign over the middle lane faces the approach (+Z).
    rod(p, V(-.5, TOP, 2.5), V(-.5, .40, 2.5), .02, 'metal', 3)
    rod(p, V(.5, TOP, 2.5), V(.5, .40, 2.5), .02, 'metal', 3)
    box(p, (0, .20, 2.5), (1.60, .40, .10), 'hair')
    text(p, 'EXIT', -.25, .20, 2.551, .22, 'skin', weight=.24)
    stroke(p, (.40, .20), (.70, .20), .06, 2.551, 'eye')
    stroke(p, (.58, .30), (.70, .20), .05, 2.551, 'eye')
    stroke(p, (.58, .10), (.70, .20), .05, 2.551, 'eye')
