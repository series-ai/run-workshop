"""Original grey-faction vehicles, a horizon cruiser, period lamps and street debris in glTF metres.

The build centres each prop on its X and Z bounds and puts its lowest point at Y = 0.
Vehicles and aircraft face +Z and stand on their wheels or tracks. The dive bomber stands on its
spatted main wheels and its tail wheel, nose up. The cruiser has its keel at Y = 0 and its waterline
at Y = 2.2; place it at water height minus 2.2 so that the sea hides the lower hull.
The street lamp and the brazier stand on the ground. The pendant lamp hangs from a ceiling at
Y = .85 above its lowest point (the bulb); place it at ceiling height minus .85.
The offshore sea is a 24 m square slab with its surface at Y = .07, level with the inlet water tiles.
The debris spread lies flat on a street or floor at Y = 0.
All faction marks are fictional: a pale square plate with a dark bar.
"""

from math import cos, pi, sin

from mathutils import Matrix
from polykit import V, X, Y, Z
from props_environment_ww2 import block, entry, section
from props_environment_ww2_armour import disc, quad, track, track_grousers, wheel
from props_environment_ww2_finish import extrusion
from props_environment_ww2_front import bag, jitter, patch, rod


def mark(p, x, y, z, size, side):
    """A fictional unit plate on a side face at X = x: a pale square with a dark bar. `side` is the outward sign."""
    s = size / 2
    patch(p, [V(x, y - s, z - s), V(x, y - s, z + s), V(x, y + s, z + s), V(x, y + s, z - s)], 'accent',
          V(side, 0, 0), 0.04)
    b = size * 0.16
    x2 = x + side * 0.011
    patch(p, [V(x2, y - b, z - s * 0.75), V(x2, y - b, z + s * 0.75), V(x2, y + b, z + s * 0.75),
              V(x2, y + b, z - s * 0.75)], 'eye', V(side, 0, 0), 0.0)


def side_mottle(p, x, side, spots):
    """Soft mottles on a vertical side face at X = x, 1.2 cm proud. `spots` are (z, y, w, h).

    Each mottle is an irregular six-sided blob, so it reads as sprayed paint, not as a window.
    """
    x = x + side * 0.012
    for k, (z, y, w, h) in enumerate(spots):
        shape = [(-0.5, -0.1), (-0.2, -0.5), (0.3, -0.42), (0.5, 0.05), (0.18, 0.5), (-0.35, 0.36)]
        pts = [V(x, y + h * (v + 0.08 * jitter(k * 7 + j)), z + w * (u + 0.08 * jitter(k * 5 + j)))
               for j, (u, v) in enumerate(shape)]
        patch(p, pts, 'hair', V(side, 0, 0), jitter(k + int(z * 10), 0.04))


# ---- Grey-faction soft-skins -----------------------------------------------------------

def grey_truck(p):
    """A hero 3-ton cargo truck: louvred bonnet, slatted radiator grille, blackout lamps & width indicator poles,
    split windscreen with wipers, side mirrors, fuel tank, exhaust muffler, wooden dropside stakes,
    5-bow rippled canvas tilt with tie-downs, dual rear wheels and spare wheel."""
    block(p, -0.48, 0.48, 0.5, 0.72, -3.1, 2.9, 'metal', -0.06)
    # Closed cab with split windscreen, wipers, roof visor, side windows & mirrors.
    block(p, -1.02, 1.02, 0.95, 2.1, 0.45, 1.75, 'primary', 0.02)
    p.box((0, 2.14, 1.1), (2.08, 0.1, 1.44), 'primary', bevel=0.02, ao=0.06)
    p.box((0, 1.70, 1.77), (1.86, 0.62, 0.05), 'eye', up=V(0, 1, -0.18).normalized(), right=X, ao=0.04)
    p.box((0, 1.70, 1.79), (0.06, 0.62, 0.06), 'primary', up=V(0, 1, -0.18).normalized(), right=X)
    for wx in (-0.42, 0.36):
        rod(p, (wx, 1.98, 1.74), (wx + 0.16, 1.66, 1.80), 0.014, 'metal', n=3)
    for side in (-1, 1):
        p.box((side * 1.03, 1.65, 1.05), (0.78, 0.5, 0.05), 'eye', right=Z, up=Y, ao=0.06)
        p.box((side * 1.04, 1.24, 0.72), (0.04, 0.04, 0.14), 'metal', ao=0.08)
        rod(p, (side * 1.04, 1.78, 1.66), (side * 1.18, 1.86, 1.66), 0.015, 'metal', n=3)
        p.box((side * 1.19, 1.88, 1.66), (0.03, 0.16, 0.11), 'metal', ao=0.08)
    # Contoured bonnet with side engine louvres and slatted radiator grille.
    section(p, -0.6, 0.6, [(1.75, 0.82), (3.15, 0.82), (3.15, 1.48), (1.75, 1.72)], 'primary', 0.03)
    block(p, -0.55, 0.55, 0.86, 1.44, 3.15, 3.21, 'metal', 0.1)
    for k in range(5):
        y = 0.92 + k * 0.11
        block(p, -0.50, 0.50, y, y + 0.04, 3.21, 3.24, 'secondary', -0.04)
    p.prism(V(-1.05, 0.56, 3.30), V(1.05, 0.56, 3.30), 0.10, 0.10, 6, 'metal', up=Y)
    p.prism(V(-0.62, 0.62, -0.25), V(-0.62, 0.62, 0.45), 0.20, 0.20, 8, 'metal', up=Y, ao=-0.04)
    p.prism(V(0.58, 0.54, -0.80), V(0.58, 0.54, 0.10), 0.10, 0.10, 6, 'metal', up=Y, ao=-0.06)
    rod(p, (0.58, 0.54, -0.80), (0.58, 0.48, -2.10), 0.035, 'metal', n=4)
    for side in (-1, 1):
        # Swept front mudguards, Notek blackout headlamps, fender width poles & louvres.
        section(p, *sorted((side * 0.6, side * 1.1)), [(1.75, 0.8), (2.0, 1.2), (3.0, 1.2), (3.3, 0.86)], 'primary')
        p.prism(V(side * 0.85, 1.32, 2.82), V(side * 0.85, 1.32, 3.12), 0.11, 0.13, 8, 'metal', up=Y)
        p.box((side * 0.85, 1.32, 3.13), (0.16, 0.16, 0.02), 'accent', ao=0.20)
        rod(p, (side * 1.08, 0.92, 3.24), (side * 1.08, 1.56, 3.24), 0.015, 'metal', n=3)
        p.box((side * 1.08, 1.58, 3.24), (0.05, 0.05, 0.05), 'accent', ao=0.14)
        for lv in range(5):
            p.box((side * 0.61, 1.22, 1.92 + lv * 0.22), (0.03, 0.26, 0.05), 'metal', ao=-0.06)
        wheel(p, side * 0.88, 0.5, 2.45, 0.5, 0.30, region='eye', n=10, hub_side=side)
        for z in (-1.55, -2.45):
            wheel(p, side * 0.86, 0.5, z, 0.5, 0.42, region='eye', n=10, hub_side=side)
        block(p, *sorted((side * 0.7, side * 1.12)), 0.95, 1.0, -3.2, -0.85, 'primary', -0.04)
        block(p, *sorted((side * 0.75, side * 1.08)), 0.68, 0.74, 0.2, 1.75, 'secondary')
        mark(p, side * 1.031, 1.45, 1.35, 0.34, side)
    # Dropside wooden cargo bed with vertical stake posts & hinges + 5-bow rippled canvas tilt.
    block(p, -1.15, 1.15, 0.95, 1.08, -3.25, 0.3, 'secondary', -0.04)
    for side in (-1, 1):
        block(p, *sorted((side * 1.08, side * 1.16)), 1.08, 1.52, -3.25, 0.3, 'secondary', 0.04)
        for k in range(6):
            sz = -3.12 + k * 0.66
            p.box((side * 1.175, 1.30, sz), (0.035, 0.44, 0.07), 'metal', ao=0.04)
    tilt = [(-1.14, 1.48), (-1.1, 2.3), (-0.78, 2.66), (0.78, 2.66), (1.1, 2.3), (1.14, 1.48)]
    rings = [[V(x * w, y - sag, z) for x, y in tilt]
             for z, w, sag in ((-3.24, 1.0, 0.0), (-2.35, 0.97, 0.06), (-1.45, 1.0, 0.01),
                               (-0.55, 0.97, 0.06), (0.28, 1.0, 0.0))]
    p.loft(rings, 'skin', cap_start=True, cap_end=True, ao=-0.02)
    for z in (-2.80, -1.90, -1.00, -0.15):
        rod(p, (-1.13, 2.32, z), (1.13, 2.32, z), 0.028, 'skin', n=4)
    wheel(p, 0.0, 1.62, 0.36, 0.42, 0.24, region='eye', n=8)
    for side in (-1, 1):
        side_mottle(p, side * 1.14, side, ((-2.6, 1.95, 0.9, 0.5), (-0.6, 1.85, 0.7, 0.45)))
        p.box((side * 0.78, 1.16, -3.32), (0.28, 0.42, 0.16), 'hair', bevel=0.02, ao=-0.04)


def grey_scout_car(p):
    """A light open scout car: slab body panels, a folded hood, a bonnet spare wheel and a fold-flat screen."""
    hull = [(-1.95, 0.55), (-1.95, 1.05), (1.25, 1.05), (1.9, 0.82), (1.9, 0.55)]
    section(p, -0.74, 0.74, [(z, y) for z, y in hull], 'primary', 0.02)
    for side in (-1, 1):
        quad(p, [V(side * 0.74, 0.62, -1.95), V(side * 0.74, 0.62, 1.9), V(side * 0.8, 1.02, 1.25),
                 V(side * 0.8, 1.06, -1.95)], 'primary', V(0, 0.8, 0), 0.04 * side)
        for z in (1.25, -1.2):
            wheel(p, side * 0.72, 0.36, z, 0.36, 0.22, region='eye', n=8, hub_side=side)
            p.box((side * 0.75, 0.78, z), (0.3, 0.05, 0.86), 'primary', ao=0.04)
        mark(p, side * 0.805, 0.84, -0.45, 0.26, side)
        p.box((side * 0.42, 0.9, 1.92), (0.13, 0.13, 0.08), 'accent', ao=0.18)
    block(p, -0.68, 0.68, 1.04, 1.06, -1.45, 0.65, 'eye', -0.2)
    for z in (0.15, -0.85):
        p.box((0, 1.18, z), (1.2, 0.22, 0.48), 'secondary', ao=0.06)
        p.box((0, 1.42, z - 0.24), (1.2, 0.42, 0.1), 'secondary', ao=-0.04)
    p.box((0, 1.32, 0.78), (1.4, 0.48, 0.04), 'eye', up=V(0, 1, -0.35).normalized(), right=X, ao=0.06)
    p.box((0, 1.56, 0.7), (1.44, 0.05, 0.08), 'metal')
    p.prism(V(-0.72, 1.18, -1.75), V(0.72, 1.18, -1.75), 0.16, 0.13, 5, 'skin', up=Y, ao=-0.04)
    with p.placed(Matrix.Translation(V(0, 1.02, 1.55)) @ Matrix.Rotation(-0.25, 4, 'X')):
        p.lathe([(0.32, 0.0), (0.32, 0.2)], 8, 'eye', cap_start=True, cap_end=True)
        p.lathe([(0.14, 0.2), (0.1, 0.24)], 5, 'metal', cap_end=True)
    p.prism(V(0.35, 0.62, -2.0), V(0.35, 0.62, -2.18), 0.05, 0.05, 4, 'metal', up=Y)
    rod(p, (-0.62, 1.05, -1.6), (-0.62, 2.35, -1.62), 0.012, 'metal', n=3)


# ---- Grey-faction armour ----------------------------------------------------------------

def grey_half_track(p):
    """A hero SdKfz-251 armoured half-track: faceted hexagonal hull, true interleaved road wheels, toothed sprocket,
    articulated track links, front axle & width poles, nose radiator louvres, side stowage lockers,
    shielded front MG, rear AA pintle MG, double doors and stowage."""
    for side in (-1, 1):
        x0, x1 = sorted((side * 0.62, side * 1.04))
        track(p, x0, x1, [(-3.0, 0.3), (-2.7, 0.0), (0.55, 0.0), (0.92, 0.36), (0.62, 0.68), (-2.75, 0.68)])
        track_grousers(p, side * 0.83, 0.42, -2.65, 0.55, 0.68, count=12)
        # Six true interleaved overlapping road wheels + toothed front drive sprocket + rear idler.
        for k, z in enumerate((-2.35, -1.80, -1.25, -0.70, -0.15, 0.35)):
            disc(p, side * 1.04, 0.34 + 0.02 * (k % 2), z, 0.30, side, 'secondary' if k % 2 else 'primary', n=8,
                 depth=0.045 + 0.045 * (k % 2))
        disc(p, side * 1.04, 0.42, 0.68, 0.24, side, 'metal', n=8, depth=0.07)
        disc(p, side * 1.04, 0.40, -2.76, 0.22, side, 'metal', n=8, depth=0.06)
        wheel(p, side * 0.86, 0.44, 2.30, 0.44, 0.28, region='eye', n=10, hub_side=side)
        section(p, *sorted((side * 0.66, side * 1.12)), [(1.85, 0.78), (2.05, 1.04), (2.75, 1.04), (2.98, 0.80)],
                'primary')
        # Front width-indicator pole, Notek lamp & armored side stowage bin.
        rod(p, (side * 1.06, 0.90, 2.94), (side * 1.06, 1.48, 2.94), 0.015, 'metal', n=3)
        p.box((side * 1.06, 1.50, 2.94), (0.045, 0.045, 0.045), 'accent', ao=0.14)
        p.box((side * 1.08, 0.96, -0.85), (0.18, 0.30, 1.95), 'secondary', bevel=0.02, ao=-0.02)
        p.prism(V(side * 0.70, 0.84, 1.30), V(side * 0.70, 0.84, 2.05), 0.06, 0.06, 6, 'metal', up=Y, ao=-0.06)
    rod(p, (-0.82, 0.44, 2.30), (0.82, 0.44, 2.30), 0.05, 'metal', n=5)
    # Faceted hexagonal armored hull.
    lower, upper, deck = 1.08, 0.94, 1.0
    rings = []
    for z, y_top, front in ((-3.05, 1.78, False), (1.2, 1.78, False), (2.3, 1.42, True), (3.1, 1.18, True)):
        half = 0.72 if front else lower
        top = 0.6 if front else upper
        rings.append([V(-top, y_top, z), V(-half, deck, z), V(-half * 0.92, 0.62, z), V(half * 0.92, 0.62, z),
                      V(half, deck, z), V(top, y_top, z)])
    p.loft(rings, 'primary', closed=True, cap_start=True, cap_end=True, ao=0.02)
    # Slatted armored nose radiator louvres & front tow hooks.
    for k in range(4):
        ly = 0.74 + k * 0.09
        p.box((0, ly, 3.11), (0.92, 0.04, 0.05), 'metal', ao=-0.04)
    # Open troop bay with interior benches, radio set, ammo crates, front shielded MG & rear pintle AA MG.
    block(p, -0.88, 0.88, 1.60, 1.79, -2.9, 0.95, 'eye', -0.25)
    for side in (-1, 1):
        p.box((side * 0.72, 1.70, -1.0), (0.14, 0.30, 3.4), 'secondary', ao=0.04)
        p.box((side * 0.56, 1.66, -1.0), (0.28, 0.10, 3.2), 'secondary', ao=0.06)
        mark(p, side * 1.06, 1.25, -1.6, 0.32, side)
        side_mottle(p, side * 1.02, side, ((-2.4, 1.35, 0.8, 0.5), (0.2, 1.3, 0.9, 0.45)))
        p.prism(V(side * 0.50, 1.48, 2.98), V(side * 0.50, 1.48, 3.14), 0.08, 0.08, 6, 'accent', up=Y, ao=0.18)
        # Side visor slit hoods on upper angled hull plates.
        for vz in (-2.0, -0.8, 0.4):
            p.box((side * 1.00, 1.56, vz), (0.06, 0.07, 0.24), 'metal', ao=0.04)
    # Angled armored MG gun shield + MG-42 barrel, ammo drum & stock.
    p.box((0, 2.06, 1.06), (0.76, 0.52, 0.05), 'metal', up=V(0, 1, -0.22).normalized(), right=X, ao=0.04)
    for side in (-1, 1):
        p.box((side * 0.44, 2.02, 0.96), (0.22, 0.46, 0.04), 'metal', right=V(side * 0.7, 0, -0.7).normalized(), ao=0.02)
    p.box((0, 1.98, 0.90), (0.12, 0.14, 0.52), 'metal', ao=0.06)
    p.prism(V(0, 1.99, 1.12), V(0, 1.99, 1.95), 0.036, 0.026, 6, 'metal', cap_start=False)
    p.prism(V(-0.12, 1.98, 0.96), V(-0.12, 1.98, 1.12), 0.09, 0.09, 6, 'primary', up=Y, ao=0.04)
    # Rear AA pintle MG + whip radio aerial.
    rod(p, (0, 1.68, -2.55), (0, 2.18, -2.55), 0.032, 'metal', n=5)
    p.prism(V(0, 2.20, -2.42), V(0, 2.38, -3.15), 0.032, 0.024, 5, 'metal')
    rod(p, (-0.82, 1.78, -2.20), (-0.82, 3.05, -2.25), 0.014, 'metal', n=3)
    for x in (-0.35, 0.35):
        p.box((x, 1.68, 1.58), (0.36, 0.06, 0.05), 'eye', up=V(0, 1, 0.9).normalized(), right=X)
    # Rear double doors, rolled tarpaulin and strapped jerrycans.
    p.box((0, 1.24, -3.07), (0.94, 0.88, 0.04), 'secondary', ao=-0.04)
    p.box((0, 1.24, -3.10), (0.04, 0.86, 0.03), 'metal', ao=-0.08)
    p.prism(V(-0.82, 1.86, -2.75), V(0.82, 1.86, -2.75), 0.13, 0.13, 6, 'skin', up=Y, ao=-0.04)
    for x in (-0.68, -0.32):
        p.box((x, 1.22, -3.16), (0.28, 0.44, 0.15), 'hair', bevel=0.02, ao=-0.04)


def grey_assault_gun(p):
    """A hero StuG-style turretless assault gun: 6 road wheels + 3 return rollers + toothed sprocket + track links,
    segmented Schuerzen side skirts on rails, cast Saukopf mantlet, slotted muzzle brake, commander cupola,
    loader shield + MG, engine deck louvres, twin exhausts and spare wheels."""
    profile = [(-2.85, 0.5), (-2.5, 0.0), (2.4, 0.0), (2.9, 0.55), (2.6, 0.92), (-2.6, 0.92)]
    for side in (-1, 1):
        x0, x1 = sorted((side * 0.9, side * 1.48))
        track(p, x0, x1, profile)
        track_grousers(p, side * 1.19, 0.58, -2.45, 2.45, 0.92, count=14)
        for k in range(6):
            disc(p, side * 1.48, 0.36, -1.95 + k * 0.78, 0.30, side, 'secondary', n=8, depth=0.07)
        disc(p, side * 1.48, 0.58, 2.55, 0.27, side, 'primary', n=8, depth=0.08)
        disc(p, side * 1.48, 0.56, -2.56, 0.25, side, 'metal', n=8, depth=0.07)
        for rz in (-1.45, -0.15, 1.15):
            disc(p, side * 1.48, 0.78, rz, 0.10, side, 'metal', n=6, depth=0.05)
        block(p, *sorted((side * 0.88, side * 1.56)), 0.92, 0.99, -2.82, 2.78, 'primary', 0.04)
        rod(p, (side * 1.56, 1.08, -2.65), (side * 1.56, 1.08, 2.55), 0.025, 'metal', n=4)
        for k in range(4):
            z0 = -2.6 + k * 1.3
            p.box((side * 1.60, 0.86, z0 + 0.6), (1.24, 0.44, 0.035), 'primary', right=Z, up=Y,
                  ao=jitter(k + side, 0.05) - 0.02)
        side_mottle(p, side * 1.62, side, ((-1.4, 0.86, 0.8, 0.28), (1.2, 0.84, 0.6, 0.26)))
    section(p, -0.9, 0.9, [(-2.7, 0.3), (2.5, 0.3), (2.9, 0.92), (-2.7, 0.92)], 'primary', -0.04)
    # Sloped casemate superstructure + lower glacis + spare front track links.
    rings = [[V(x, 0.92, z) for x, z in ((-1.42, -2.6), (1.42, -2.6), (1.42, 1.3), (-1.42, 1.3))],
             [V(x, 1.74, z) for x, z in ((-1.1, -0.8), (1.1, -0.8), (1.1, 0.9), (-1.1, 0.9))]]
    p.loft(rings, 'primary', cap_end=True, ao=0.03)
    section(p, -1.42, 1.42, [(1.3, 0.92), (2.2, 0.92), (1.3, 1.25)], 'primary', 0.02)
    for sx in (-0.75, 0.75):
        p.box((sx, 1.10, 1.88), (0.58, 0.06, 0.36), 'metal', up=V(0, 1, 0.4).normalized(), ao=-0.04)
    # Cast Saukopf mantlet, recoil jacket, tapered 75mm barrel & slotted double-baffle muzzle brake.
    p.box((0.12, 1.35, 1.14), (0.72, 0.58, 0.48), 'primary', bevel=0.08, ao=0.06)
    p.prism(V(0.12, 1.35, 1.34), V(0.12, 1.35, 3.05), 0.095, 0.082, 8, 'primary', cap_start=False)
    p.prism(V(0.12, 1.35, 3.04), V(0.12, 1.35, 3.38), 0.145, 0.145, 8, 'metal', ao=0.06)
    for sx in (-1, 1):
        p.box((0.12 + sx * 0.14, 1.35, 3.22), (0.04, 0.12, 0.16), 'eye', ao=-0.12)
    for side in (-1, 1):
        mark(p, side * 1.25, 1.3, -0.9, 0.3, side)
    # Commander's cupola with vision slits, periscope, loader's hinged gun shield & roof MG.
    p.prism(V(-0.52, 1.74, -0.26), V(-0.52, 1.98, -0.26), 0.28, 0.26, 8, 'primary', up=X, ao=0.05)
    p.box((-0.52, 2.00, -0.26), (0.40, 0.05, 0.40), 'metal', ao=0.08)
    p.prism(V(-0.75, 1.78, 0.55), V(-0.75, 1.98, 0.55), 0.09, 0.09, 6, 'metal', up=X)
    p.box((0.46, 1.96, 0.18), (0.54, 0.42, 0.04), 'primary', up=V(0, 1, -0.18).normalized(), ao=0.05)
    p.prism(V(0.46, 2.04, 0.20), V(0.46, 2.04, 0.92), 0.03, 0.024, 5, 'metal')
    # Engine deck cooling louvres, rear stowage rack with jerrycans, spare road wheels, tow cable & twin exhausts.
    for lv in range(4):
        block(p, -1.04, 1.04, 0.92, 0.96, -2.50 + lv * 0.24, -2.38 + lv * 0.24, 'metal', -0.08)
    p.box((0, 1.20, -1.52), (1.76, 0.36, 0.42), 'secondary', bevel=0.03, ao=-0.02)
    for jx in (-0.65, -0.32):
        p.box((jx, 1.26, -2.02), (0.26, 0.38, 0.15), 'hair', bevel=0.02, ao=-0.04)
    for x in (-0.9, 0.9):
        disc(p, x, 1.12, -2.62, 0.28, 1 if x > 0 else -1, 'secondary', n=8, depth=0.06)
    rod(p, (-1.15, 0.98, 2.38), (1.15, 0.98, 2.38), 0.035, 'metal', n=4)
    for x in (-0.42, 0.42):
        p.prism(V(x, 0.78, -2.62), V(x, 0.78, -2.98), 0.11, 0.11, 8, 'metal', up=Y)


# ---- Dive bomber ------------------------------------------------------------------------

def grey_dive_bomber(p):
    """A hero Stuka-style gull-wing dive bomber: 10-sided fuselage with chin radiator & exhaust stub rows,
    3-blade prop + spinner, 5-frame greenhouse canopy with rear gunner MG, inverted gull wings with
    perforated dive brakes, wing cannons, sculpted wheel spats with tires, belly bomb on swing trapeze,
    4 underwing bomblets, braced tailplane and dorsal radio mast."""
    tilt = 0.12
    with p.placed(Matrix.Translation(V(0, 0, 0)) @ Matrix.Rotation(-tilt, 4, 'X')):
        stations = [(4.2, 0.36, 0.42, 2.1), (3.6, 0.60, 0.66, 2.15), (2.0, 0.62, 0.74, 2.25), (0.0, 0.56, 0.70, 2.35),
                    (-2.2, 0.38, 0.50, 2.45), (-4.2, 0.14, 0.20, 2.60)]
        rings = []
        for z, half, h, cy in stations:
            rings.append([V(half * cos(a), cy + h * sin(a), z) for a in [k * 2 * pi / 10 for k in range(10)]])
        p.loft(rings, 'primary', closed=True, cap_start=True, cap_end=True,
               band_regions=['primary'] * 5, band_ao=[0.04, 0.02, 0.0, -0.02, -0.04])
        # Deep chin oil-cooler radiator bath under nose + individual exhaust stubs on both nose cheeks.
        p.box((0, 1.50, 3.45), (0.56, 0.44, 1.15), 'primary', taper=(0.82, 0.85), ao=-0.04)
        p.box((0, 1.50, 4.04), (0.44, 0.32, 0.05), 'metal', ao=-0.12)
        for side in (-1, 1):
            for k in range(6):
                p.prism(V(side * 0.56, 2.16, 3.65 - k * 0.22), V(side * 0.70, 2.14, 3.56 - k * 0.22),
                        0.032, 0.028, 4, 'metal', up=Y)
        # Tapered nose spinner & 3-blade twisted propeller with yellow warning tips.
        p.prism(V(0, 2.1, 4.2), V(0, 2.1, 4.80), 0.32, 0.04, 8, 'accent', cap_start=False, ao=0.08)
        for k in range(3):
            a = k * 2 * pi / 3 + 0.3
            d = V(cos(a), sin(a), 0)
            p.box(V(0, 2.1, 4.52) + d * 0.85, (0.19, 1.52, 0.045), 'metal', right=d.cross(Z), up=d, ao=0.04)
            p.box(V(0, 2.1, 4.52) + d * 1.55, (0.18, 0.16, 0.05), 'accent', right=d.cross(Z), up=d, ao=0.16)
        # Long multi-frame greenhouse canopy (5 hoops + longitudinal frames) & dorsal radio mast.
        p.box((0, 2.98, 0.15), (0.64, 0.46, 2.70), 'eye', taper=(0.72, 0.86), ao=0.10)
        for z in (-1.05, -0.45, 0.15, 0.75, 1.32):
            p.box((0, 3.01, z), (0.68, 0.46, 0.055), 'primary', taper=0.72)
        for side in (-1, 1):
            rod(p, (side * 0.25, 3.18, -1.10), (side * 0.25, 3.18, 1.35), 0.022, 'primary', n=4)
        rod(p, (0, 3.18, 1.42), (0, 3.92, 1.28), 0.025, 'metal', n=4)
        rod(p, (0, 3.90, 1.28), (0, 4.02, -3.95), 0.012, 'metal', n=3, caps=False)
        # Inverted gull wings with airfoil thickness, perforated dive brakes, wing cannons, bomblets & spatted gear.
        for side in (-1, 1):
            root, knee, tip = V(side * 0.6, 1.85, 0.8), V(side * 2.3, 1.5, 0.6), V(side * 6.4, 2.25, 0.1)
            chord = ((1.5, -0.6), (1.4, -0.5), (0.7, -0.15))
            for (a, ca), (b, cb) in (((root, chord[0]), (knee, chord[1])), ((knee, chord[1]), (tip, chord[2]))):
                top = [a + V(0, 0.09, ca[0]), b + V(0, 0.07, cb[0]), b + V(0, 0.07, cb[1]), a + V(0, 0.09, ca[1])]
                bot = [v - V(0, 0.16, 0) for v in top]
                quad(p, top, 'primary', a + V(0, -1, 0), 0.04)
                quad(p, bot, 'secondary', a + V(0, 1, 0), -0.04)
                quad(p, [top[0], top[1], bot[1], bot[0]], 'primary', a + V(0, 0, -2), 0.02)
                quad(p, [top[3], top[2], bot[2], bot[3]], 'primary', a + V(0, 0, 2), -0.02)
            quad(p, [tip + V(0, 0.07, 0.7), tip + V(0, 0.07, -0.15), tip + V(0, -0.09, -0.15),
                     tip + V(0, -0.09, 0.7)], 'accent', tip - V(side, 0, 0), 0.06)
            # Perforated slatted underwing dive brakes on twin struts + wing MG barrel + 2 underwing bombs.
            p.box(knee + V(side * 1.6, -0.22, 0.85), (1.65, 0.06, 0.16), 'metal', ao=-0.04)
            for s_off in (1.05, 2.15):
                rod(p, knee + V(side * s_off, -0.04, 0.82), knee + V(side * s_off, -0.22, 0.85), 0.025, 'metal', n=4)
            p.prism(knee + V(side * 0.9, 0.06, 1.65), knee + V(side * 0.9, 0.06, 2.35), 0.032, 0.024, 5, 'metal')
            for b_off in (1.15, 2.05):
                bp = knee + V(side * b_off, -0.18 + 0.14 * b_off, 0.55)
                p.prism(bp + V(0, 0, 0.35), bp + V(0, 0, -0.38), 0.09, 0.06, 6, 'secondary', ao=-0.04)
            # Sculpted spatted main landing leg, aerodynamic wheel fairing & exposed lower rubber tire.
            leg_top = knee + V(0, -0.08, 0.45)
            p.box(leg_top + V(0, -0.62, 0.0), (0.24, 1.20, 0.54), 'primary', bevel=0.04, taper=(0.8, 0.95), ao=0.02)
            p.box(leg_top + V(0, -1.20, 0.0), (0.34, 0.52, 1.06), 'primary', bevel=0.06, taper=(0.7, 0.8), ao=-0.02)
            wheel(p, leg_top.x, leg_top.y - 1.38, leg_top.z, 0.30, 0.16, 'eye', n=8)
        # Braced horizontal tailplane with struts + vertical fin & rudder.
        for side in (-1, 1):
            a = V(side * 0.15, 2.62, -3.7)
            quad(p, [a + V(0, 0.04, 0.5), a + V(side * 1.9, 0.04, 0.0), a + V(side * 1.9, 0.04, -0.45),
                     a + V(0, 0.04, -0.6)], 'primary', a - V(0, 1, 0), 0.04)
            quad(p, [a + V(0, -0.04, 0.5), a + V(side * 1.9, -0.04, 0.0), a + V(side * 1.9, -0.04, -0.45),
                     a + V(0, -0.04, -0.6)], 'secondary', a + V(0, 1, 0), -0.04)
            rod(p, (side * 0.20, 2.22, -3.75), (side * 1.25, 2.60, -3.90), 0.028, 'metal', n=4)
        fin = [V(0, 2.7, -2.9), V(0, 4.05, -3.9), V(0, 4.05, -4.35), V(0, 2.7, -4.4)]
        for side in (-1, 1):
            quad(p, [v + V(side * 0.055, 0, 0) for v in fin], 'primary', V(-side, 3.2, -3.6), 0.02 * side)
        quad(p, [V(-0.055, 3.55, -3.95), V(0.055, 3.55, -3.95), V(0.055, 3.55, -4.3), V(-0.055, 3.55, -4.3)],
             'accent', V(0, 0, -4.1), 0.1)
        # Heavy 500kg belly bomb on swing-out release trapeze + rear gunner twin-barrel MG.
        p.prism(V(0, 1.20, 1.35), V(0, 1.20, -0.55), 0.22, 0.14, 8, 'metal', ao=-0.04)
        p.prism(V(0, 1.20, 1.35), V(0, 1.20, 1.65), 0.22, 0.04, 8, 'metal', cap_start=False)
        p.box((0, 1.20, -0.58), (0.38, 0.38, 0.24), 'secondary', ao=-0.02)
        for sx in (-0.22, 0.22):
            rod(p, (sx, 1.62, 0.85), (sx, 1.24, 0.42), 0.028, 'metal', n=4)
        for sx in (-0.06, 0.06):
            p.prism(V(sx, 3.08, -1.18), V(sx, 3.30, -1.96), 0.026, 0.022, 5, 'metal')
    rod(p, (0, 0.55, -3.65), (0, 2.0, -3.85), 0.05, 'metal', n=5)
    wheel(p, 0, 0.16, -3.6, 0.16, 0.08, region='eye', n=8)


# ---- Horizon cruiser --------------------------------------------------------------------

CRUISER_WATERLINE = 2.2
CRUISER_HULL = [(-30.0, 3.4, 5.2, 0.8, 1.4), (-24.0, 4.2, 5.0, 0.6, 0.4), (-8.0, 4.6, 5.0, 0.5, 0.0),
                (10.0, 4.5, 5.4, 0.5, 0.0), (22.0, 3.4, 6.0, 0.3, 0.3), (28.6, 0.8, 6.8, 0.06, 1.6)]


def hull_fittings(p, hull, waterline, ports, drop, rail_z, size=0.34, region='eye'):
    """Portholes below the deck edge and a guard rail along it on both sides of a lofted hull."""
    def side_at(z, t):
        for (za, ha, da, *_), (zb, hb, db, *_) in zip(hull, hull[1:]):
            if za <= z <= zb:
                f = (z - za) / (zb - za)
                half, deck = ha + (hb - ha) * f, da + (db - da) * f
                y = deck - t
                x = half - (half * 0.05) * (t / max(deck - waterline, 0.1))
                return x, y, deck, half
        raise ValueError(z)

    for side in (-1, 1):
        for z in ports:
            x, y, _, _ = side_at(z, drop)
            p.plate(V(side * (x + 0.005), y, z), V(side, 0, 0), Y, size, size, size * 0.12, region, shrink=0.7, ao=-0.06)
        pts = []
        for z in rail_z:
            _, _, deck, half = side_at(z, 0.0)
            pts.append(V(side * (half - 0.08), deck + 0.55 * (size / 0.34) ** 0.5, z))
        for a, b in zip(pts, pts[1:]):
            p.prism(a, b, 0.035, 0.035, 3, 'metal', up=Y, cap_start=False, cap_end=False)


def cruiser(p):
    """A heavy cruiser silhouette for the horizon: two forward and one after twin turrets, a tower bridge,
    two raked funnels, a tripod mast and an aircraft catapult."""
    rings = [[V(-half, deck, z), V(-half * 0.96, CRUISER_WATERLINE + 0.65, z), V(-keel, ky, z), V(keel, ky, z),
              V(half * 0.96, CRUISER_WATERLINE + 0.65, z), V(half, deck, z)] for z, half, deck, keel, ky in CRUISER_HULL]
    p.loft(rings, 'primary', closed=False, cap_start=True, tip_end=V(0, 7.2, 29.6),
           band_regions=['primary', 'secondary', 'secondary', 'secondary', 'primary'],
           band_ao=[-0.04, -0.1, 0.0, -0.1, 0.04])
    for a, b in zip(rings, rings[1:]):
        patch(p, [a[0], a[-1], b[-1], b[0]], 'skin', Y, 0.02)
    patch(p, [rings[-1][0], rings[-1][-1], V(0, 7.2, 29.6)], 'skin', Y)

    def deck_y(z):
        for (za, _, da, *_), (zb, _, db, *_) in zip(CRUISER_HULL, CRUISER_HULL[1:]):
            if za <= z <= zb:
                return da + (db - da) * (z - za) / (zb - za)
        raise ValueError(z)

    # Twin gun houses: two forward (the second superfiring) and one aft.
    for z, lift, aft in ((17.0, 0.0, False), (12.2, 1.2, False), (-20.5, 0.0, True)):
        y = deck_y(z) + lift
        if lift:
            block(p, -1.6, 1.6, deck_y(z) - 0.1, y, z - 1.6, z + 1.6, 'primary', 0.02)
        p.box((0, y + 0.8, z), (3.2, 1.6, 3.8), 'primary', taper=(0.86, 0.8), ao=0.05)
        sign = -1 if aft else 1
        for x in (-0.55, 0.55):
            p.prism(V(x, y + 0.9, z + sign * 1.8), V(x, y + 0.95, z + sign * 6.4), 0.18, 0.13, 4, 'metal',
                    cap_start=False)
    # The tower bridge steps up in three blocks under a director.
    base = deck_y(6.0)
    block(p, -3.0, 3.0, base - 0.1, base + 3.0, 3.0, 9.0, 'primary', 0.02)
    block(p, -2.2, 2.2, base + 3.0, base + 5.6, 4.6, 8.6, 'primary', 0.04)
    block(p, -2.25, 2.25, base + 4.7, base + 5.2, 7.5, 8.65, 'eye', 0.06)
    block(p, -1.4, 1.4, base + 5.6, base + 7.6, 5.4, 8.0, 'primary', 0.05)
    p.box((0, base + 8.3, 6.6), (2.0, 1.4, 2.2), 'primary', taper=0.8, ao=0.06)
    rod(p, (0, base + 7.6, 5.0), (0, base + 17.0, 4.6), 0.2, 'primary', n=5)
    for x in (-1.6, 1.6):
        rod(p, (x, base + 3.0, 4.0), (0, base + 13.5, 4.75), 0.13, 'primary', n=4)
    rod(p, (-3.2, base + 13.0, 4.7), (3.2, base + 13.0, 4.7), 0.08, 'metal', n=3)
    # Two raked funnels with dark caps over a deckhouse.
    block(p, -2.6, 2.6, deck_y(-4.0) - 0.1, deck_y(-4.0) + 2.0, -12.0, 3.0, 'primary', 0.02)
    for z, h in ((0.2, 10.4), (-6.2, 9.8)):
        y0 = deck_y(z) + 2.0
        p.prism(V(0, y0, z), V(0, y0 + h - 2.0, z - 1.1), 1.35, 1.15, 7, 'primary', cap_start=False, ao=0.03)
        p.prism(V(0, y0 + h - 2.0, z - 1.1), V(0, y0 + h - 1.3, z - 1.25), 1.17, 1.17, 7, 'eye', cap_start=False,
                ao=0.04)
    # A catapult between the funnels and a mainmast aft.
    p.box((0, deck_y(-9.5) + 2.35, -9.5), (8.0, 0.35, 0.6), 'metal', right=V(1, 0, 0.3).normalized(), ao=0.04)
    rod(p, (0, deck_y(-14.0) + 2.0, -14.0), (0, deck_y(-14.0) + 12.0, -14.5), 0.16, 'primary', n=4)
    block(p, -1.8, 1.8, deck_y(-15.5) - 0.1, deck_y(-15.5) + 1.6, -17.0, -13.0, 'primary', 0.02)
    for side in (-1, 1):
        for z in (-1.0, 1.4):
            p.box((side * 3.4, deck_y(z) + 2.6, z), (1.0, 0.8, 1.4), 'primary', taper=0.85, ao=0.05)
        # A pale boot-top line runs along the waterline.
        pts = []
        for z, half, *_ in CRUISER_HULL[1:-1]:
            pts.append(V(side * (half * 0.95 + 0.04), CRUISER_WATERLINE + 0.35, z))
        for a, b in zip(pts, pts[1:]):
            patch(p, [a, b, b + V(0, 0.3, 0), a + V(0, 0.3, 0)], 'accent', V(side, 0, 0), 0.02)
    hull_fittings(p, CRUISER_HULL, CRUISER_WATERLINE, (-16.0, -10.0, -4.0, 2.0, 8.0, 14.0), 1.0,
                  (-23.0, -8.0, 10.0, 21.0), size=0.42)


# ---- Period lights ----------------------------------------------------------------------

def street_lamp(p):
    """A cast-iron gas street lamp with a four-pane lantern head and a ladder bar."""
    p.prism(V(0, 0, 0), V(0, 0.45, 0), 0.17, 0.12, 8, 'metal', cap_start=True, up=X, ao=-0.04)
    p.prism(V(0, 0.45, 0), V(0, 0.6, 0), 0.12, 0.08, 8, 'metal', cap_start=False, up=X)
    p.prism(V(0, 0.6, 0), V(0, 3.2, 0), 0.065, 0.05, 6, 'metal', cap_start=False, up=X)
    p.box((0, 2.95, 0), (0.62, 0.05, 0.05), 'metal')
    p.prism(V(0, 3.2, 0), V(0, 3.3, 0), 0.08, 0.13, 6, 'metal', cap_start=False, up=X)
    # The lantern tapers out to the canopy. The panes glow.
    rings = [[V(x, 3.3, z) for x, z in ((-0.13, -0.13), (0.13, -0.13), (0.13, 0.13), (-0.13, 0.13))],
             [V(x, 3.78, z) for x, z in ((-0.2, -0.2), (0.2, -0.2), (0.2, 0.2), (-0.2, 0.2))]]
    p.loft(rings, 'accent', cap_start=True, ao=0.2)
    for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        rod(p, (x * 0.135, 3.3, z * 0.135), (x * 0.205, 3.78, z * 0.205), 0.016, 'metal', n=3, caps=False)
    p.lathe([(0.3, 3.78), (0.06, 4.0)], 4, 'metal', phase=pi / 4, cap_start=True, cap_end=True, ao=0.04)
    p.prism(V(0, 4.0, 0), V(0, 4.12, 0), 0.04, 0.02, 4, 'metal', cap_start=False, up=X)


def pendant_lamp(p):
    """A ceiling lamp: a short drop rod, an enamel shade and a glowing bulb. The rod top is 0.85 m above the bulb."""
    rod(p, (0, 0.42, 0), (0, 0.85, 0), 0.012, 'metal', n=3)
    p.box((0, 0.83, 0), (0.16, 0.04, 0.16), 'metal')
    p.lathe([(0.04, 0.5), (0.16, 0.42), (0.3, 0.3)], 8, 'skin', cap_start=True, ao=0.05)
    p.lathe([(0.3, 0.3), (0.29, 0.28)], 8, 'metal', ao=-0.04)
    p.lathe([(0.07, 0.3), (0.08, 0.14), (0.0, 0.0)], 6, 'accent', ao=0.25)


def brazier(p):
    """A pierced oil-drum brazier on three bricks, with a fire and a kettle hook."""
    for k in range(3):
        a = k * 2 * pi / 3
        p.box((0.24 * cos(a), 0.06, 0.24 * sin(a)), (0.22, 0.12, 0.11), 'skin', right=V(cos(a + pi / 2), 0, sin(a + pi / 2)),
              ao=jitter(k, 0.06))
    p.lathe([(0.29, 0.12), (0.3, 0.95)], 8, 'metal', cap_start=True, ao=-0.06)
    p.lathe([(0.3, 0.95), (0.27, 0.92)], 8, 'secondary', ao=-0.1)
    # Glowing holes punched round the drum.
    for k in range(8):
        a = (k + 0.5) * 2 * pi / 8
        n = V(cos(a), 0, sin(a))
        c = n * 0.303 + Y * (0.35 + 0.22 * (k % 2))
        t = V(-sin(a), 0, cos(a))
        patch(p, [c - t * 0.05 - Y * 0.04, c + t * 0.05 - Y * 0.04, c + t * 0.04 + Y * 0.05, c - t * 0.04 + Y * 0.05],
              'accent', n, 0.2)
    # The fire: coals and three flame tongues.
    p.lathe([(0.26, 0.9), (0.15, 1.02), (0.0, 1.05)], 6, 'secondary', ao=-0.1)
    for k, (x, z, h) in enumerate(((0.0, 0.0, 0.55), (0.12, 0.08, 0.38), (-0.1, -0.09, 0.42))):
        p.lathe([(0.11, 0.95), (0.05, 0.95 + h * 0.6)], 4, 'accent', center=(x, 0, z), phase=k,
                tip_end=V(x * 0.6, 0.95 + h, z * 0.6), ao=0.25)
    rod(p, (-0.32, 0.9, 0), (-0.32, 1.35, 0), 0.015, 'metal', n=3)


# ---- Offshore sea --------------------------------------------------------------------------

def sea_offshore(p):
    """A 24 m square of open sea for the horizon, with pale slicks 1 cm above the surface."""
    p.box((0, 0.035, 0), (24, 0.07, 24), 'primary', ao=-0.04)
    for k, (x, z, w, d) in enumerate(((-7.0, -6.0, 5.0, 0.5), (4.0, -2.0, 7.0, 0.6), (-2.0, 5.0, 6.0, 0.45),
                                      (8.0, 8.0, 4.0, 0.4), (-9.0, 9.0, 3.5, 0.35))):
        a = 0.2 * jitter(k * 3)
        u, v = V(cos(a), 0, sin(a)), V(-sin(a), 0, cos(a))
        c = V(x, 0.08, z)
        patch(p, [c - u * w / 2 - v * d / 2, c + u * w / 2 - v * d * 0.2, c + u * w / 2 + v * d * 0.3,
                  c - u * w / 2 + v * d / 2], 'accent', Y, 0.04)


# ---- Street debris ----------------------------------------------------------------------

def street_debris(p):
    """A 4 x 3 m spread of loose bricks, broken laths, roof slates, a fallen shutter and a smashed chair."""
    bricks = [(-1.6, -1.1, 0.3), (-1.3, -0.8, 1.1), (-1.0, -1.2, 2.2), (-0.7, -0.6, 0.6), (-0.2, -1.0, 2.8),
              (0.3, -0.5, 1.4), (0.8, -1.2, 0.2), (1.2, -0.7, 2.0), (1.6, -1.0, 0.9), (-1.5, 0.3, 1.7),
              (-0.9, 0.5, 0.4), (-0.4, 0.1, 2.5), (0.5, 0.6, 1.0), (1.0, 0.2, 2.9), (1.5, 0.7, 0.5),
              (-1.1, 1.1, 2.1), (0.1, 1.2, 0.7), (0.9, 1.1, 1.8), (1.8, 0.0, 2.4), (-1.9, -0.2, 0.1)]
    for k, (x, z, yaw) in enumerate(bricks):
        tilt = 0.25 * jitter(k * 3)
        p.box((x, 0.045, z), (0.23, 0.08, 0.11), 'secondary' if k % 3 else 'skin', right=V(cos(yaw), tilt, -sin(yaw)),
              ao=jitter(k, 0.08))
    # Two half-bricks lie on a low heap of broken mortar.
    p.lathe([(0.55, 0.0), (0.3, 0.14), (0.0, 0.18)], 6, 'skin', center=(-0.5, 0, -0.2), scale_z=0.7, ao=-0.04)
    p.lathe([(0.4, 0.0), (0.2, 0.1), (0.0, 0.12)], 5, 'skin', center=(1.1, 0, 0.6), scale_z=0.8, ao=0.02)
    for k, (x, z, yaw, length) in enumerate(((-0.3, 0.6, 0.4, 1.6), (0.6, -0.1, 2.1, 1.2), (-1.4, -0.4, 1.2, 0.9))):
        d = V(cos(yaw), 0.06 * (k % 2), -sin(yaw))
        p.box((x, 0.05 + 0.04 * (k % 2), z), (length, 0.04, 0.1), 'primary', right=d, ao=jitter(k + 9, 0.08))
    for k, (x, z, yaw) in enumerate(((0.2, -1.2, 0.3), (-0.8, 1.1, 1.0), (1.4, -0.2, 2.2), (-1.7, 0.9, 0.7))):
        p.box((x, 0.03, z), (0.3, 0.02, 0.2), 'metal', right=V(cos(yaw), 0.1, -sin(yaw)), ao=jitter(k + 4, 0.1))
    # A fallen shutter and a chair on its back.
    # The shutter top stands 6 mm above the brick tops under it.
    p.box((0.9, 0.066, -0.6), (0.5, 0.05, 1.1), 'hair', right=V(cos(0.5), 0.08, -sin(0.5)), ao=0.04)
    for k in range(3):
        p.box((0.9, 0.09, -0.9 + k * 0.3), (0.46, 0.02, 0.06), 'secondary', right=V(cos(0.5), 0.08, -sin(0.5)))
    p.box((-1.5, 0.05, 1.3), (0.42, 0.05, 0.42), 'primary', ao=0.04)
    for x in (-1.65, -1.35):
        rod(p, (x, 0.05, 1.12), (x + 0.05, 0.42, 1.0), 0.02, 'primary', n=3, caps=False)
    p.box((-1.5, 0.28, 1.58), (0.42, 0.46, 0.05), 'primary', up=V(0, 0.3, 1).normalized(), ao=-0.04)


ENVIRONMENT_PROPS = [
    entry('grey_truck', 'Grey Cargo Truck', grey_truck),
    entry('grey_scout_car', 'Grey Open Scout Car', grey_scout_car),
    entry('grey_half_track', 'Grey Armoured Half-Track', grey_half_track),
    entry('grey_assault_gun', 'Grey Casemate Assault Gun', grey_assault_gun),
    entry('grey_dive_bomber', 'Gull-Wing Dive Bomber', grey_dive_bomber),
    entry('cruiser', 'Heavy Cruiser Horizon Silhouette', cruiser),
    entry('street_lamp', 'Gas Street Lamp', street_lamp),
    entry('pendant_lamp', 'Enamel Pendant Lamp', pendant_lamp),
    entry('brazier', 'Oil Drum Brazier', brazier),
    entry('street_debris', 'Loose Brick and Lath Debris', street_debris),
    entry('sea_offshore', 'Offshore Sea Slab', sea_offshore),
]
