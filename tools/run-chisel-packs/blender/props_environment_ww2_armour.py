"""Original WW2 armour, ordnance, aircraft and small craft in glTF metres.

The build centres each prop on its X and Z bounds and puts its lowest point at Y = 0.
Every vehicle and gun faces +Z. Guns rest on their wheels, trails and spades.
The aircraft stand on their main wheels and tail wheel. The nose is up.
The patrol boat has its keel at Y = 0 and its waterline at Y = .62. Place it at
water height minus .62 so that the sea hides the lower hull.
"""

from math import cos, pi, radians, sin

from mathutils import Matrix
from polykit import V, X, Y, Z
from props_environment_ww2 import block, entry, section
from props_environment_ww2_front import rod


def wheel(p, x, y, z, r, w, region='eye', hub='metal', n=8, hub_side=0):
    """A wheel on an axle along X. `hub_side` (+1 or -1) adds a hub on that face."""
    with p.placed(Matrix.Translation(V(x, y, z)) @ Matrix.Rotation(pi / 2, 4, 'Z')):
        p.lathe([(r, -w / 2), (r, w / 2)], n, region, cap_start=True, cap_end=True)
    if hub_side:
        face = x + hub_side * w / 2
        p.prism(V(face, y, z), V(face + hub_side * 0.05, y, z), r * 0.42, r * 0.32, 5, hub, up=Y, cap_start=False)


def disc(p, x, y, z, r, side, region='metal', n=6, depth=0.06):
    """A road wheel face on the outside of a track. `side` is the outward X sign."""
    p.prism(V(x, y, z), V(x + side * depth, y, z), r, r * 0.9, n, region, up=Y, cap_start=False)


def track(p, x0, x1, profile, region='metal'):
    section(p, x0, x1, profile, region, -0.06)


def quad(p, points, region, away, ao=0.0):
    p.face([p.vert(v) for v in points], region, away_from=away, ao=ao)


# ---- Tanks and half-tracks ------------------------------------------------------

def heavy_tank(p):
    """A long-gunned heavy tank with a sloped glacis and five road wheels a side."""
    profile = [(-3.25, 0.5), (-2.85, 0.0), (2.8, 0.0), (3.3, 0.58), (3.0, 1.02), (-3.0, 1.02)]
    for side in (-1, 1):
        x0, x1 = sorted((side * 1.08, side * 1.76))
        track(p, x0, x1, profile)
        for i in range(5):
            disc(p, side * 1.76, 0.48, -2.2 + i * 1.1, 0.4, side, 'secondary')
        disc(p, side * 1.76, 0.6, 2.85, 0.3, side, 'primary', n=8)
        # Track guards run the full length over each side.
        block(p, *sorted((side * 1.04, side * 1.82)), 1.02, 1.08, -3.2, 3.15, 'primary', 0.04)
    section(p, -1.08, 1.08, [(-3.0, 0.32), (2.85, 0.32), (3.25, 1.02), (-3.2, 1.02)], 'primary', -0.04)
    section(p, -1.62, 1.62, [(-3.2, 1.08), (3.2, 1.08), (2.0, 1.86), (-2.95, 1.86), (-3.2, 1.46)], 'primary')
    # Spare track links and a hull gun on the glacis.
    for x in (-0.95, 0.95):
        p.box((x, 1.42, 2.62), (0.6, 0.05, 0.9), 'metal', up=V(0, 1, 0.65).normalized(), right=X, ao=-0.04)
    p.prism(V(0.62, 1.5, 2.55), V(0.62, 1.44, 3.0), 0.09, 0.04, 5, 'metal')
    for x in (-0.45, 0.45):
        p.prism(V(x, 1.5, -3.1), V(x, 1.5, -3.42), 0.11, 0.11, 6, 'metal', up=Y)
    block(p, -1.4, 1.4, 1.86, 1.9, -2.8, -1.7, 'metal', 0.06)
    # The turret is shifted back. Its front narrows to the mantlet.
    outline = [(-1.22, -1.75), (1.22, -1.75), (1.38, 0.1), (0.92, 1.35), (-0.92, 1.35), (-1.38, 0.1)]
    rings = [[V(x, 1.86, z - 0.35) for x, z in outline],
             [V(x * 0.88, 2.78, z * 0.9 - 0.35) for x, z in outline]]
    p.loft(rings, 'primary', cap_start=True, cap_end=True, ao=0.04)
    p.box((0, 2.28, 1.12), (1.08, 0.66, 0.34), 'primary', bevel=0.05, ao=0.06)
    p.prism(V(0, 2.28, 1.28), V(0, 2.28, 3.1), 0.17, 0.12, 6, 'primary')
    p.prism(V(0, 2.28, 3.1), V(0, 2.28, 5.85), 0.1, 0.09, 6, 'primary', cap_start=False)
    p.box((0, 2.28, 5.95), (0.3, 0.26, 0.38), 'metal', ao=0.06)
    p.prism(V(-0.55, 2.78, -1.05), V(-0.55, 3.1, -1.05), 0.36, 0.32, 8, 'primary', ao=0.05, up=X)
    p.box((-0.55, 3.13, -1.05), (0.5, 0.06, 0.5), 'metal')
    p.box((0.52, 2.84, -1.0), (0.62, 0.1, 0.62), 'metal', ao=0.06)
    # A stowage bin hangs on the turret rear.
    p.box((0, 2.3, -2.3), (1.9, 0.6, 0.5), 'secondary', bevel=0.03, ao=-0.04)
    # Camouflage mottles break the turret, deck and hull sides. A tarpaulin is rolled on the engine deck.
    for pts in (((-1.0, 2.785, -0.1), (-0.1, 2.785, 0.4), (0.1, 2.785, 0.0), (-0.7, 2.785, -0.5)),
                ((0.2, 2.785, -1.5), (0.9, 2.785, -1.1), (0.8, 2.785, -0.6), (0.1, 2.785, -0.9)),
                ((-1.3, 1.865, -0.9), (-0.5, 1.865, -0.6), (-0.4, 1.865, 0.0), (-1.2, 1.865, -0.2))):
        quad(p, [V(*pt) for pt in pts], 'skin', V(0, 0, 0), 0.04)
    for side in (-1, 1):
        x = side * 1.625
        quad(p, [V(x, 1.2, 0.2), V(x, 1.15, 1.4), V(x, 1.7, 1.2), V(x, 1.75, 0.4)], 'skin', V(0, 1.4, 0.8), 0.03)
        quad(p, [V(x, 1.2, -2.9), V(x, 1.25, -2.0), V(x, 1.7, -2.2), V(x, 1.72, -2.8)], 'skin', V(0, 1.4, -2.5), 0.03)
    p.prism(V(-1.1, 2.0, -2.75), V(1.1, 2.0, -2.75), 0.15, 0.15, 5, 'secondary', up=Y, ao=0.06)
    for x in (-1.3, 1.3):
        p.box((x, 1.18, 3.05), (0.18, 0.16, 0.14), 'accent', ao=0.12)
    rod(p, (1.35, 1.12, -2.4), (1.35, 1.12, 1.6), 0.04, 'secondary')
    # A small unit sign is painted on each hull side.
    for side in (-1, 1):
        x = side * 1.625
        quad(p, [V(x, 1.32, -1.55), V(x, 1.32, -0.95), V(x, 1.66, -0.95), V(x, 1.66, -1.55)], 'accent', V(0, 1.4, -1.25),
             0.04)


def half_track(p):
    """An armoured half-track with an open troop compartment and a pulpit gun."""
    for side in (-1, 1):
        x0, x1 = sorted((side * 0.66, side * 1.08))
        track(p, x0, x1, [(-3.05, 0.34), (-2.7, 0.0), (0.35, 0.0), (0.72, 0.36), (0.42, 0.72), (-2.75, 0.72)])
        for z in (-2.3, -1.35, -0.4):
            disc(p, side * 1.08, 0.36, z, 0.3, side, 'secondary')
        wheel(p, side * 0.88, 0.46, 2.15, 0.46, 0.3, hub_side=side)
        # The front mudguard and the long side box.
        p.box((side * 0.88, 1.0, 2.15), (0.38, 0.06, 1.18), 'primary', up=V(0, 1, -0.12).normalized())
        block(p, *sorted((side * 1.04, side * 1.14)), 0.82, 1.92, -3.1, 1.1, 'primary', 0.03 * side)
    block(p, -0.66, 0.66, 0.34, 0.72, -3.0, 2.9, 'metal')
    block(p, -1.04, 1.04, 0.72, 0.84, -3.1, 1.1, 'secondary', -0.06)
    block(p, -1.04, 1.04, 0.84, 1.92, -3.1, -3.0, 'primary')
    p.box((0.38, 1.3, -3.07), (0.6, 0.9, 0.04), 'metal', ao=-0.06)
    # The armoured bonnet slopes down to the radiator louvres.
    section(p, -0.74, 0.74, [(1.1, 0.72), (3.05, 0.72), (3.05, 1.2), (1.1, 1.52)], 'primary', 0.03)
    block(p, -0.62, 0.62, 0.82, 1.15, 3.04, 3.09, 'metal', 0.08)
    p.prism(V(-0.95, 0.62, 3.3), V(0.95, 0.62, 3.3), 0.16, 0.16, 6, 'metal', up=Y)
    # The driver's plate has two vision slits. The bench seats face inward.
    p.box((0, 1.75, 1.0), (2.08, 0.46, 0.06), 'primary', up=V(0, 1, -0.32).normalized(), right=X)
    for x in (-0.48, 0.48):
        p.box((x, 1.75, 1.03), (0.42, 0.06, 0.07), 'eye', up=V(0, 1, -0.32).normalized(), right=X)
    for side in (-1, 1):
        block(p, *sorted((side * 0.62, side * 1.0)), 0.84, 1.24, -2.8, 0.2, 'secondary', 0.06)
    block(p, -0.85, -0.15, 0.84, 1.3, 0.25, 0.75, 'secondary')
    block(p, 0.15, 0.85, 0.84, 1.3, 0.25, 0.75, 'secondary')
    # A pulpit ring carries the heavy machine gun over the cab.
    rod(p, (0, 0.84, 0.0), (0, 2.1, 0.0), 0.05, 'metal', n=5)
    p.box((0, 2.2, 0.25), (0.18, 0.2, 1.0), 'metal', ao=0.05)
    rod(p, (0, 2.22, 0.75), (0, 2.22, 1.55), 0.025, 'metal')
    p.box((0, 1.98, 0.7), (0.62, 0.4, 0.04), 'primary', ao=0.04)
    p.box((0.62, 1.55, -1.4), (0.36, 0.3, 0.5), 'skin', ao=0.04)
    p.box((-0.7, 1.05, -2.4), (0.5, 0.42, 0.4), 'accent', ao=-0.04)
    p.box((1.15, 1.4, -0.4), (0.03, 0.3, 0.5), 'skin', ao=0.1)
    # Jerrycans ride on the rear plate. A bedroll lies on the side box. Mottles break the bonnet.
    for x in (-0.3, 0.02):
        p.box((x, 1.07, -2.85), (0.3, 0.46, 0.16), 'skin', bevel=0.02, ao=-0.06)
    p.prism(V(-0.95, 2.05, -2.6), V(-0.95, 2.05, -1.2), 0.13, 0.13, 5, 'accent', up=Y, ao=0.04)
    for pts in (((-0.6, 1.36, 1.4), (0.1, 1.31, 1.6), (0.0, 1.22, 2.2), (-0.65, 1.27, 1.9)),
                ((0.2, 1.2, 2.4), (0.72, 1.16, 2.5), (0.72, 1.1, 2.9), (0.3, 1.1, 2.9))):
        quad(p, [V(x, y + 0.012, z) for x, y, z in pts], 'skin', V(0, 0, 2.0), 0.04)
    # Unit and vehicle numbers mark both side boxes.
    for side in (-1, 1):
        x = side * 1.145
        quad(p, [V(x, 1.45, -2.6), V(x, 1.45, -2.0), V(x, 1.75, -2.0), V(x, 1.75, -2.6)], 'accent', V(0, 1.6, -2.3))
        quad(p, [V(x, 1.5, -1.7), V(x, 1.5, -1.1), V(x, 1.62, -1.1), V(x, 1.62, -1.7)], 'skin', V(0, 1.56, -1.4))


# ---- Guns ----------------------------------------------------------------------

def _trails(p, spread, length, y_axle, spade_region='metal'):
    for side in (-1, 1):
        a = V(side * 0.22, y_axle - 0.06, -0.3)
        b = V(side * spread, 0.12, -length)
        d = (b - a)
        mid = (a + b) / 2
        p.box(mid, (0.16, 0.2, d.length), 'primary', up=Y, right=V(d.z, 0, -d.x).normalized(), ao=0.02 * side)
        p.box(b + V(0, 0.06, -0.1), (0.42, 0.3, 0.08), spade_region, right=V(d.z, 0, -d.x).normalized(), ao=-0.04)


def field_gun(p):
    """A split-trail field howitzer with a shield and a short recoil cradle."""
    for side in (-1, 1):
        wheel(p, side * 0.92, 0.62, 0, 0.62, 0.16, 'secondary', n=10, hub_side=side)
    rod(p, (-0.9, 0.62, 0), (0.9, 0.62, 0), 0.05, 'metal')
    _trails(p, 1.35, 3.5, 0.62)
    # The shield bends back at each edge and has a sight notch.
    p.box((0, 1.12, 0.32), (1.34, 1.12, 0.05), 'primary', up=V(0, 1, -0.12).normalized(), ao=0.04)
    for side in (-1, 1):
        p.box((side * 0.86, 1.04, 0.24), (0.42, 0.98, 0.05), 'primary', right=V(side * 0.92, 0, -0.39), ao=0.06)
    p.box((0, 0.42, 0.34), (1.0, 0.24, 0.04), 'primary', up=V(0, 1, 0.5).normalized())
    elevate = Matrix.Translation(V(0, 0.98, 0.0)) @ Matrix.Rotation(radians(-9), 4, 'X')
    with p.placed(elevate):
        p.box((0, 0, -0.1), (0.36, 0.3, 1.3), 'primary', bevel=0.03)
        p.prism(V(0, -0.2, -0.6), V(0, -0.2, 1.25), 0.11, 0.11, 6, 'metal')
        p.prism(V(0, 0.06, 0.4), V(0, 0.06, 2.75), 0.11, 0.09, 6, 'primary')
        p.box((0, 0.06, 2.8), (0.24, 0.22, 0.12), 'metal')
        p.box((0, 0.02, -0.85), (0.3, 0.3, 0.32), 'metal', ao=0.05)
    p.prism(V(-0.3, 1.05, -0.3), V(-0.42, 1.05, -0.3), 0.12, 0.12, 6, 'metal', up=Y)
    p.box((0.3, 1.32, -0.15), (0.06, 0.18, 0.12), 'accent', ao=0.1)


def at_gun(p):
    """A low anti-tank gun with a spaced double shield and a long barrel."""
    for side in (-1, 1):
        wheel(p, side * 0.8, 0.42, 0, 0.42, 0.14, 'secondary', n=8, hub_side=side)
    rod(p, (-0.78, 0.42, 0), (0.78, 0.42, 0), 0.04, 'metal')
    _trails(p, 1.2, 3.0, 0.42)
    for z, shade in ((0.32, 0.04), (0.42, -0.02)):
        p.box((0, 0.7, z), (1.6, 0.66, 0.035), 'primary', up=V(0, 1, -0.22).normalized(), ao=shade)
        # The top edge drops away from the barrel slot on both sides.
        for side in (-1, 1):
            p.box((side * 0.48, 1.1, z - 0.06), (0.64, 0.2, 0.035), 'primary', right=V(1, -side * 0.35, 0).normalized(),
                  up=V(side * 0.33, 1, -0.22).normalized(), ao=shade)
    p.box((0, 0.66, -0.1), (0.28, 0.24, 1.1), 'primary', bevel=0.03)
    p.prism(V(0, 0.72, -0.62), V(0, 0.72, 0.6), 0.075, 0.075, 6, 'metal')
    p.prism(V(0, 0.72, 0.6), V(0, 0.72, 3.15), 0.06, 0.05, 6, 'primary', cap_start=False)
    p.box((0, 0.72, 3.25), (0.18, 0.16, 0.24), 'metal')
    p.box((0, 0.72, -0.78), (0.24, 0.24, 0.28), 'metal', ao=0.05)
    p.box((-0.26, 0.98, 0.05), (0.05, 0.14, 0.16), 'accent', ao=0.1)


def flak_gun(p):
    """A heavy anti-aircraft gun on a cruciform platform. The barrel points up at 50 degrees."""
    for yaw in (0, pi / 2):
        d = V(cos(yaw), 0, sin(yaw))
        p.box((0, 0.2, 0), (4.6, 0.32, 0.46), 'primary', right=d, ao=-0.04)
        for s in (-1, 1):
            p.box(d * s * 2.35 + Y * 0.06, (0.5, 0.12, 0.5), 'metal', right=d)
            rod(p, d * s * 2.35 + Y * 0.12, d * s * 2.35 + Y * 0.62, 0.05, 'metal')
            p.prism(d * s * 2.35 + Y * 0.62, d * s * 2.35 + Y * 0.7, 0.12, 0.12, 6, 'metal', up=X)
    p.prism(V(0, 0.36, 0), V(0, 1.12, 0), 0.5, 0.36, 8, 'primary', ao=0.03, up=X)
    block(p, -0.85, 0.85, 1.12, 1.34, -0.9, 0.9, 'primary', 0.04)
    for side in (-1, 1):
        block(p, *sorted((side * 0.36, side * 0.5)), 1.34, 2.08, -0.7, 0.55, 'primary', 0.06 * side)
        p.box((side * 0.82, 1.62, -0.55), (0.36, 0.06, 0.36), 'secondary')
        p.prism(V(side * 0.6, 1.72, 0.1), V(side * 0.66, 1.72, 0.1), 0.18, 0.18, 6, 'metal', up=Y)
    elevate = Matrix.Translation(V(0, 1.86, 0)) @ Matrix.Rotation(radians(-50), 4, 'X')
    with p.placed(elevate):
        p.box((0, 0, 0.1), (0.56, 0.5, 2.1), 'primary', bevel=0.04)
        p.prism(V(0, 0.02, 1.1), V(0, 0.02, 4.95), 0.1, 0.085, 6, 'primary', cap_start=False)
        p.box((0, 0.02, 5.05), (0.22, 0.22, 0.32), 'metal')
        p.box((0, 0.36, -0.1), (0.3, 0.22, 1.3), 'metal', ao=0.04)
        p.box((0, 0.0, -1.15), (0.44, 0.44, 0.5), 'metal', ao=0.06)
    # A tall shield guards the layer. It leaves the barrel slot open.
    for side in (-1, 1):
        p.box((side * 0.72, 1.98, 0.92), (0.92, 1.3, 0.05), 'primary', right=V(1, 0, -side * 0.2).normalized(),
              ao=0.05 * side)
    p.box((0, 1.5, 0.95), (0.52, 0.36, 0.05), 'primary')
    p.box((-0.72, 2.3, 0.96), (0.4, 0.12, 0.04), 'accent', ao=0.06)
    for side in (-1, 1):
        for k in range(3):
            p.box((side * (1.0 + 0.16 * k), 1.13, 1.3 + 0.12 * k), (0.12, 0.05, 0.06), 'skin', ao=0.1)


# ---- Aircraft ------------------------------------------------------------------

TRANSPORT_RINGS = [(5.6, 0.24, 0.3, 2.0), (4.9, 0.78, 0.86, 2.02), (3.6, 1.04, 1.12, 2.06), (0.6, 1.06, 1.16, 2.06),
                   (-2.4, 0.86, 1.0, 2.18), (-4.5, 0.48, 0.6, 2.38), (-5.7, 0.12, 0.18, 2.62)]


def transport_plane(p):
    """A twin-engine transport with a low wing, a cabin door and a tail wheel. The nose faces +Z."""

    def ring_at(z, rx, ry, cy):
        return [V(rx * cos(a), cy + ry * sin(a), z) for a in [pi / 8 + k * pi / 4 for k in range(8)]]

    with p.placed(Matrix.Rotation(radians(-8), 4, 'X')):
        p.loft([ring_at(*r) for r in TRANSPORT_RINGS], 'primary',
               band_regions=['metal', 'primary', 'primary', 'primary', 'primary', 'accent'], cap_start=True, cap_end=True)
        p.box((0, 2.86, 4.0), (1.26, 0.36, 1.0), 'eye', taper=(0.7, 0.6), ao=0.12)
        for side in (-1, 1):
            p.box((side * 1.06, 2.42, -0.9), (0.04, 0.26, 3.6), 'eye', ao=0.1)
            # Each wing tapers to a rounded tip with a small dihedral.
            p.box((side * 3.95, 1.42 + 0.22, 0.75), (2.7, 6.9, 0.26), 'primary', up=V(side, 0.07, 0).normalized(),
                  right=Z, taper=(0.56, 0.5), ao=0.03 * side)
            p.box((side * 7.42, 1.92, 0.55), (1.5, 0.1, 0.22), 'accent', right=Z, ao=0.04)
            # The engine nacelle overhangs the leading edge.
            x = side * 2.85
            p.tube([V(x, 1.62, 3.0), V(x, 1.62, 2.2), V(x, 1.56, 0.2), V(x, 1.5, -0.9)],
                   [0.5, 0.6, 0.56, 0.18], 6, 'primary', cap_start=True, cap_end=True)
            p.prism(V(x, 1.62, 3.0), V(x, 1.62, 3.42), 0.24, 0.04, 6, 'metal', cap_start=False)
            for k in range(3):
                a = k * 2 * pi / 3 + 0.4 * side
                d = V(cos(a), sin(a), 0)
                p.box(V(x, 1.62, 3.12) + d * 0.92, (0.2, 1.5, 0.05), 'metal', up=d, right=V(-d.y, d.x, 0))
            # The main wheel retracts into the nacelle.
            rod(p, (x, 1.2, 0.95), (x, 0.55, 1.0), 0.07, 'metal')
            wheel(p, x, 0.55, 1.0, 0.55, 0.28, 'eye', n=8)
        p.box((0, 3.6, -5.15), (0.12, 2.1, 1.9), 'primary', taper=(0.8, 0.5), ao=0.04)
        p.box((0, 4.02, -5.3), (0.14, 0.4, 1.0), 'accent', ao=0.06)
        for side in (-1, 1):
            p.box((side * 1.5, 2.6, -5.0), (1.2, 2.6, 0.12), 'primary', up=V(side, 0.02, 0), right=Z, taper=(0.6, 0.6))
        rod(p, (0, 2.05, -5.25), (0, 1.12, -5.32), 0.05, 'metal')
        wheel(p, 0, 1.11, -5.32, 0.22, 0.12, 'eye', n=6)
        p.box((-1.04, 2.0, -2.2), (0.04, 1.5, 0.82), 'secondary', ao=-0.05)
        p.box((1.06, 2.5, 3.0), (0.03, 0.22, 0.22), 'skin', ao=0.1)
        # Squadron codes sit on the fin.
        for side in (-1, 1):
            x = side * 0.065
            quad(p, [V(x, 3.1, -5.5), V(x, 3.1, -4.9), V(x, 3.5, -4.9), V(x, 3.5, -5.5)], 'skin', V(0, 3.3, -5.2), 0.06)


# ---- Small craft ------------------------------------------------------------------

BOAT_STATIONS = [(-6.6, 1.55, 1.7), (-3.0, 1.7, 1.66), (1.0, 1.62, 1.74), (4.0, 1.1, 1.92), (6.0, 0.36, 2.15)]


def patrol_boat(p):
    """A motor gun launch with a wheelhouse, a bow gun and depth charges aft. The bow faces +Z."""
    stations = []
    for z, half, deck in BOAT_STATIONS:
        keel = 0.0 if z < 4.5 else 0.5
        stations.append((z, [V(0, keel, z), V(half * 0.86, 0.5 + keel * 0.4, z), V(half, deck, z),
                             V(-half, deck, z), V(-half * 0.86, 0.5 + keel * 0.4, z)]))
    stem = V(0, 2.25, 7.1)
    roles = ['metal', 'primary', 'skin', 'primary', 'metal']
    for (za, a), (zb, b) in zip(stations, stations[1:]):
        axis = V(0, 0.9, (za + zb) / 2)
        for k, role in enumerate(roles):
            quad(p, [a[k], a[(k + 1) % 5], b[(k + 1) % 5], b[k]], role, axis, ao=0.04 if role == 'skin' else 0)
    last = stations[-1][1]
    for k, role in enumerate(roles):
        p.face([p.vert(last[k]), p.vert(last[(k + 1) % 5]), p.vert(stem)], role, away_from=V(0, 1.0, 5.6))
    p.face([p.vert(v) for v in stations[0][1]], 'primary', toward=-Z)
    # A boot top stripe marks the waterline.
    for side in (-1, 1):
        p.box((side * 1.5, 0.66, -1.5), (0.04, 0.1, 9.6), 'eye', right=V(1, 0, side * 0.02).normalized(), ao=0.05)
    # The wheelhouse has a raked front and a flying bridge.
    section(p, -1.0, 1.0, [(-2.1, 1.66), (0.9, 1.68), (0.5, 3.0), (-2.1, 3.0)], 'primary', 0.05)
    p.box((0, 2.66, 0.66), (1.86, 0.42, 0.05), 'eye', up=V(0, 1, 0.31).normalized(), right=X, ao=0.12)
    for side in (-1, 1):
        block(p, *sorted((side * 1.0, side * 1.03)), 2.36, 2.76, -1.7, 0.2, 'eye')
    block(p, -1.1, 1.1, 3.0, 3.1, -2.2, 0.6, 'metal', 0.05)
    block(p, -1.08, 1.08, 3.1, 3.62, -0.55, -0.48, 'primary')
    rod(p, (0, 3.1, -1.4), (0, 6.2, -1.6), 0.06, 'secondary', n=5)
    rod(p, (-0.7, 5.4, -1.55), (0.7, 5.4, -1.55), 0.03, 'secondary')
    p.box((0, 6.25, -1.6), (0.36, 0.05, 0.06), 'accent', ao=0.12)
    # The bow gun stands on a ring mount behind a curved shield.
    p.prism(V(0, 2.0, 3.3), V(0, 2.3, 3.3), 0.48, 0.44, 8, 'metal', up=X)
    p.box((0, 2.68, 3.32), (0.42, 0.4, 0.8), 'primary', bevel=0.03)
    p.prism(V(0, 2.72, 3.6), V(0, 2.82, 5.1), 0.06, 0.05, 6, 'metal', cap_start=False)
    p.box((0, 2.78, 3.62), (1.06, 0.6, 0.05), 'primary', up=V(0, 1, -0.15).normalized(), ao=0.05)
    # Twin guns and depth charge rails stand on the after deck.
    rod(p, (0, 1.7, -4.2), (0, 2.5, -4.2), 0.06, 'metal')
    for x in (-0.14, 0.14):
        rod(p, (x, 2.55, -4.4), (x, 2.75, -3.2), 0.035, 'metal')
    for side in (-1, 1):
        block(p, *sorted((side * 0.9, side * 1.3)), 1.72, 1.8, -6.5, -4.6, 'metal')
        for k in range(3):
            z = -6.2 + k * 0.6
            p.prism(V(side * 0.88, 1.98, z), V(side * 1.32, 1.98, z), 0.2, 0.2, 6, 'primary', up=Y, ao=-0.02 * k)
        p.prism(V(side * 1.64, 2.0, 1.6), V(side * 1.72, 2.0, 1.6), 0.24, 0.24, 6, 'accent', up=Y, cap_start=False)
        rod(p, (side * 1.6, 1.7, -3.6), (side * 1.55, 2.3, -3.6), 0.03, 'metal')
    rod(p, (-1.55, 2.3, -3.6), (1.55, 2.3, -3.6), 0.025, 'metal')
    p.box((0, 1.78, -2.9), (1.0, 0.2, 0.8), 'secondary', ao=-0.04)


# ---- Catalogue -------------------------------------------------------------------

ENVIRONMENT_PROPS = [
    entry('heavy_tank', 'Long Gun Heavy Tank', heavy_tank),
    entry('half_track', 'Armoured Half-Track', half_track),
    entry('field_gun', 'Split Trail Field Howitzer', field_gun),
    entry('at_gun', 'Shielded Anti-Tank Gun', at_gun),
    entry('flak_gun', 'Cruciform Flak Gun', flak_gun),
    entry('transport_plane', 'Twin Engine Transport', transport_plane),
    entry('patrol_boat', 'Motor Gun Launch', patrol_boat),
]
