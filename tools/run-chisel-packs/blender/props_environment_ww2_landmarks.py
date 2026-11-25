"""Original WW2 landmarks, airfield paving, tall cliffs, sunken lanes and ruin dressing in glTF metres.

The build centres each prop on its X and Z bounds and puts its lowest point at Y = 0.
Buildings face +Z. Their floors are at Y = .10. Each removable roof has its own
origin. Fit it at the eaves height that the builder header gives.

Church: the nave fills X = +/-3.2 and Z = +/-6. Fit the roof at Y = 5.0. The
tower stands beside the front gable. The pews fit inside the nave walls.
School: the hall fills X = +/-6 and Z = +/-3. Fit the hip roof at Y = 4.2.
Tall townhouse: a 6 x 4 m lot with three storeys. Fit the mansard roof at Y = 8.2.
The front plane is Z = 1.85, as on the two-storey lots.

Airfield cells are 6 m square. Paving is at Y = .26 over turf at .24. Two runway
cells side by side (the second turned half a turn) make a 12 m runway.
The tall cliff rises from Y = 2.85 at Z = -3 to a 6.2 m crest and falls to the
beach at Y = .16 at Z = +3. Its X edges meet the next tall cliff cell. The end
cell meets the low chalk bluff at +X. The sunken lane keeps the road section at
Y = .24 between banks 2.2 m high.
"""

from math import cos, pi, sin

from mathutils import Matrix
from polykit import V, X, Y, Z
from props_environment_ww2 import block, entry, lining, section
from props_environment_ww2_finish import extrusion
from props_environment_ww2_front import brick_chunks, jitter, rod, sash_window, spread
from props_level_common import gable_roof


def patch(p, points, region, toward=Y, ao=0.0):
    p.face([p.vert(v) for v in points], region, toward=toward, ao=ao)


def flat(p, x0, x1, z0, z1, y, region, ao=0.0):
    patch(p, [V(x0, y, z0), V(x1, y, z0), V(x1, y, z1), V(x0, y, z1)], region, ao=ao)


def lancet_xy(x, y0, y1, half):
    return [(x - half, y0), (x + half, y0), (x + half, y1), (x, y1 + half * 1.3), (x - half, y1)]


def lancet_zy(z, y0, y1, half):
    return [(z - half, y0), (z + half, y0), (z + half, y1), (z, y1 + half * 1.3), (z - half, y1)]


# ---- Church ------------------------------------------------------------------------

def church_nave(p):
    w, length, h = 3.2, 6.0, 5.0
    block(p, -w, w, 0, 0.10, -length, length, 'secondary', -0.04)
    for side in (-1, 1):
        block(p, *sorted((side * w, side * (w - 0.3))), 0.10, h, -length, length, 'skin')
        block(p, *sorted((side * w, side * (w + 0.08))), 0, 0.6, -length, length, 'primary', -0.04)
        x0, x1 = sorted((side * (w - 0.32), side * (w + 0.02)))
        for z in (-3.6, 0.0, 3.6):
            section(p, x0, x1, lancet_zy(z, 1.5, 3.7, 0.42), 'eye', 0.1)
            block(p, *sorted((side * w, side * (w + 0.12))), 1.38, 1.5, z - 0.52, z + 0.52, 'primary', 0.06)
        for z in (-5.75, -1.8, 1.8, 5.75):
            prof = [(side * w, 0), (side * (w + 0.62), 0), (side * (w + 0.62), 1.3), (side * (w + 0.22), 3.6),
                    (side * w, 3.6)]
            extrusion(p, prof, z - 0.24, z + 0.24, 'primary')
    # The east wall has a triple window under its gable.
    block(p, -w + 0.3, w - 0.3, 0.10, h, -length, -length + 0.3, 'skin')
    extrusion(p, [(-w, h), (w, h), (0, h + 2.9)], -length, -length + 0.3, 'skin')
    for x, top in ((-0.9, 3.6), (0, 4.1), (0.9, 3.6)):
        extrusion(p, lancet_xy(x, 1.6, top, 0.3), -length - 0.02, -length + 0.32, 'eye')
    # The west front has a pointed door, a hood and a round window.
    front = length - 0.3
    for a, b in ((-w + 0.3, -0.75), (0.75, w - 0.3)):
        block(p, a, b, 0.10, h, front, length, 'skin')
    block(p, -0.75, 0.75, 3.0, h, front, length, 'skin')
    extrusion(p, [(-0.75, 2.4), (0, 3.0), (-0.75, 3.0)], front, length, 'skin')
    extrusion(p, [(0.75, 2.4), (0.75, 3.0), (0, 3.0)], front, length, 'skin')
    extrusion(p, [(-w, h), (w, h), (0, h + 2.9)], front, length, 'skin')
    for x in (-0.92, 0.92):
        block(p, x - 0.17, x + 0.17, 0.10, 3.0, length, length + 0.1, 'primary', 0.05)
    gable_roof(p, 0, 3.1, length + 0.3, 2.2, 0.55, 0.6, 'metal', overhang=0.06, along='z')
    p.prism(V(0, 6.25, length + 0.03), V(0, 6.25, front - 0.02), 0.72, 0.72, 8, 'eye', up=Y, ao=0.1)
    p.prism(V(0, 6.25, length + 0.06), V(0, 6.25, length), 0.9, 0.9, 8, 'primary', up=Y, cap_start=False)
    for x in (-0.82, 0.82):
        block(p, x - 0.07, x + 0.07, 0.10, 2.4, front - 0.9, front, 'secondary', -0.04)
    block(p, -0.08, 0.08, h + 2.85, h + 3.65, length - 0.2, length - 0.05, 'primary')
    block(p, -0.3, 0.3, h + 3.3, h + 3.44, length - 0.2, length - 0.05, 'primary')


def church_roof(p):
    # Fit at Y = 5.0 on the nave. The slates overhang both walls.
    for side in (-1, 1):
        prof = [(side * 3.58, -0.3), (0, 3.0), (0, 3.2), (side * 3.58, -0.12)]
        extrusion(p, prof, -6.3, 6.3, 'metal')
        p.face([p.vert(V(side * 3.58, -0.11, z)) for z in (-6.3, 6.3)] +
               [p.vert(V(side * 2.75, 0.67, z)) for z in (6.3, -6.3)], 'metal', toward=V(side, 1, 0), ao=-0.18)
    block(p, -0.16, 0.16, 3.05, 3.32, -6.32, 6.32, 'secondary')
    # A small bell turret stands over the chancel arch.
    block(p, -0.42, 0.42, 2.6, 3.9, -4.6, -3.8, 'skin')
    block(p, -0.3, 0.3, 3.3, 3.75, -4.62, -3.78, 'eye')
    p.lathe([(0.62, 3.9)], 4, 'metal', center=(0, 0, -4.2), phase=pi / 4, cap_start=True, tip_end=V(0, 4.9, -4.2))


def church_tower(p):
    # A square tower with set-backs, a belfry and a short spire.
    rings = []
    for y, half in ((0, 2.2), (6.0, 2.2), (6.0, 2.05), (10.5, 2.05), (10.5, 1.95), (14.0, 1.95)):
        rings.append([V(sx * half, y, sz * half) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    p.loft(rings, 'skin', band_regions=['skin', 'primary', 'skin', 'primary', 'skin'], cap_start=True, cap_end=True)
    for sx in (-1, 1):
        for sz in (-1, 1):
            p.box((sx * 2.18, 3.4, sz * 2.18), (0.82, 6.8, 0.82), 'primary', taper=0.72, ao=-0.03)
    for k in range(4):
        a = k * pi / 2
        n, t = V(sin(a), 0, cos(a)), V(cos(a), 0, -sin(a))
        with p.placed(Matrix.Translation(n * 1.95) @ Matrix.Rotation(a, 4, 'Y')):
            extrusion(p, lancet_xy(0, 11.1, 12.9, 0.5), -0.04, 0.05, 'eye')
            # The louvres stop 1 cm inside the lancet sides.
            for y in (11.6, 12.2):
                block(p, -0.49, 0.49, y, y + 0.1, 0.04, 0.12, 'secondary', 0.06)
            if k % 2 == 0:
                extrusion(p, lancet_xy(0, 7.2, 8.4, 0.14), 0.1, 0.16, 'eye')
        p.box(n * 1.9 + Y * 14.35, (3.9, 0.7, 0.24), 'skin', right=t, ao=0.05)
    p.prism(V(0, 8.9, 2.22), V(0, 8.9, 2.3), 0.72, 0.72, 8, 'accent', up=Y, cap_start=False, ao=0.1)
    p.box((0.18, 9.05, 2.31), (0.36, 0.06, 0.02), 'eye')
    p.box((0, 9.12, 2.31), (0.05, 0.46, 0.02), 'eye')
    extrusion(p, lancet_xy(0, 0, 2.4, 0.62), 2.2, 2.26, 'secondary')
    # Shell damage has broken one belfry corner.
    p.box((-1.95, 12.9, 1.2), (0.06, 1.1, 0.9), 'eye', right=Z, up=V(0.0, 1, 0.3).normalized(), ao=0.08)
    for sx in (-1, 1):
        for sz in (-1, 1):
            p.lathe([(0.24, 14.7), (0.24, 15.1)], 4, 'primary', center=(sx * 1.92, 0, sz * 1.92), phase=pi / 4,
                    tip_end=V(sx * 1.92, 16.0, sz * 1.92))
    p.lathe([(1.6, 14.0)], 4, 'metal', phase=pi / 4, cap_start=True, tip_end=V(0, 20.6, 0))
    rod(p, (0, 20.4, 0), (0, 21.6, 0), 0.04, 'accent')


def church_pews(p):
    # The aisle at X = +/-.6 stays clear from the door to the chancel step.
    for z in (3.9, 2.6, 1.3, 0.0, -1.3):
        for a, b in ((-2.75, -0.75), (0.75, 2.75)):
            block(p, a, b, 0, 0.46, z - 0.2, z + 0.2, 'secondary', 0.04)
            block(p, a, b, 0.46, 0.98, z + 0.2, z + 0.28, 'secondary', -0.04)
    block(p, -2.9, 2.9, 0, 0.18, -5.7, -3.4, 'primary', 0.05)
    block(p, -2.6, -0.65, 0.18, 1.0, -3.55, -3.45, 'secondary')
    block(p, 0.65, 2.6, 0.18, 1.0, -3.55, -3.45, 'secondary')
    block(p, -1.0, 1.0, 0.18, 1.1, -5.6, -4.95, 'skin')
    block(p, -1.04, 1.04, 1.1, 1.14, -5.64, -4.91, 'accent', 0.08)
    block(p, -0.94, 0.94, 0.5, 1.1, -4.93, -4.9, 'accent', -0.04)
    for x in (-0.55, 0.55):
        p.prism(V(x, 1.14, -5.3), V(x, 1.56, -5.3), 0.04, 0.03, 4, 'accent', up=X)
    block(p, 1.7, 2.1, 0.18, 1.2, -3.2, -2.8, 'secondary')
    p.box((1.9, 1.3, -2.95), (0.6, 0.06, 0.5), 'secondary', up=V(0, 1, 0.5).normalized())
    block(p, -0.55, 0.55, 0, 0.02, -3.4, 5.6, 'accent', -0.06)
    p.lathe([(0.25, 0), (0.18, 0.5), (0.42, 0.62), (0.42, 0.95)], 6, 'skin', center=(-2.2, 0, 5.1), cap_end=True)


# ---- School -------------------------------------------------------------------------

def school_hall(p):
    h = 4.2
    block(p, -6, 6, 0, 0.10, -3, 3, 'secondary', -0.04)
    for side in (-1, 1):
        block(p, *sorted((side * 6, side * 5.75)), 0.10, h, -3, 3, 'skin')
        # The side plinths stop at the wall line. The front and back plinths cover the corners.
        block(p, *sorted((side * 6, side * 6.06)), 0, 0.55, -3, 3, 'primary', -0.04)
        block(p, *sorted((side * 5.73, side * 6.03)), 1.0, 3.3, -0.6, 0.6, 'eye', 0.1)
    block(p, -5.75, 5.75, 0.10, h, -3, -2.75, 'skin')
    block(p, -6.06, 6.06, 0, 0.55, -3.06, -3.0, 'primary', -0.04)
    for x in (-4.5, -2.25, 0, 2.25, 4.5):
        block(p, x - 0.6, x + 0.6, 1.0, 3.3, -3.03, -2.73, 'eye', 0.1)
        block(p, x - 0.68, x + 0.68, 0.9, 1.0, -3.12, -3.0, 'primary', 0.05)
    for a, b in ((-5.75, -0.7), (0.7, 5.75)):
        block(p, a, b, 0.10, h, 2.75, 3, 'skin')
        block(p, a - (0.31 if a < 0 else 0), b + (0.31 if b > 0 else 0), 0, 0.55, 3, 3.06, 'primary', -0.04)
    block(p, -0.7, 0.7, 2.4, h, 2.75, 3, 'skin')
    for x in (-4.3, -2.4, 2.4, 4.3):
        block(p, x - 0.6, x + 0.6, 1.0, 3.3, 2.73, 3.03, 'eye', 0.1)
        block(p, x - 0.68, x + 0.68, 0.9, 1.0, 3.0, 3.12, 'primary', 0.05)
        block(p, x - 0.68, x + 0.68, 3.3, 3.48, 3.0, 3.08, 'primary', 0.08)
    # The cornice rises 1 cm above the wall tops into the roof skirt.
    block(p, -6.06, 6.06, h - 0.2, h + 0.01, 2.98, 3.1, 'primary', 0.06)
    # The entrance porch carries the school board. Its step starts 1 cm inside the plinth.
    block(p, -1.1, 1.1, 0, 0.10, 3.01, 4.3, 'primary')
    for x in (-1.0, 1.0):
        block(p, x - 0.14, x + 0.14, 0.10, 2.75, 3.95, 4.25, 'skin')
    gable_roof(p, 0, 2.75, 3.65, 2.3, 1.2, 0.75, 'metal', overhang=0.1, along='z')
    block(p, -0.95, 0.95, 2.36, 2.72, 4.24, 4.3, 'accent', 0.06)
    for x in (-0.6, -0.2, 0.2, 0.6):
        block(p, x - 0.12, x + 0.12, 2.47, 2.61, 4.3, 4.32, 'eye')


def school_roof(p):
    # Fit at Y = 4.2 on the hall.
    p.box((0, 1.25, 0), (12.7, 2.5, 6.7), 'metal', taper=(0.62, 0.03), ao=0.04)
    p.box((0, 0.06, 0), (12.74, 0.12, 6.74), 'secondary', cap_start=False, ao=-0.06)
    block(p, -0.35, 0.35, 1.9, 3.1, -0.35, 0.35, 'skin')
    block(p, -0.22, 0.22, 2.55, 2.95, -0.36, 0.36, 'eye')
    p.lathe([(0.5, 3.1)], 4, 'metal', phase=pi / 4, cap_start=True, tip_end=V(0, 3.6, 0))
    p.lathe([(0.1, 2.6), (0.17, 2.9)], 5, 'accent', cap_start=True, cap_end=True)
    for x in (-4.6, 4.6):
        block(p, x - 0.3, x + 0.3, 1.1, 2.6, -1.2, -0.7, 'secondary')
        block(p, x - 0.36, x + 0.36, 2.6, 2.72, -1.26, -0.64, 'metal')


def school_desks(p):
    # Pupils face the blackboard at -Z. The aisle at X = +/-.75 stays clear.
    for z in (1.9, 0.6, -0.7):
        for x in (-4.5, -2.6, 2.6, 4.5):
            p.box((x, 0.68, z), (1.2, 0.06, 0.52), 'secondary', up=V(0, 1, 0.18).normalized())
            block(p, x - 0.56, x + 0.56, 0, 0.64, z - 0.2, z + 0.2, 'primary', -0.04)
            block(p, x - 0.55, x + 0.55, 0, 0.42, z + 0.42, z + 0.66, 'secondary', 0.04)
    block(p, -1.4, 0.2, 0, 0.76, -2.0, -1.4, 'secondary', 0.05)
    block(p, -1.0, -0.6, 0, 0.9, -2.55, -2.15, 'primary')
    block(p, -2.0, 2.0, 1.0, 2.2, -2.72, -2.66, 'eye', 0.04)
    block(p, -2.08, 2.08, 0.92, 1.0, -2.72, -2.58, 'secondary')
    block(p, 3.0, 4.6, 1.4, 2.3, -2.72, -2.69, 'accent', 0.06)
    p.lathe([(0.32, 0), (0.34, 0.7), (0.24, 0.9)], 6, 'metal', center=(-5.0, 0, -2.0), cap_end=True)
    rod(p, (-5.0, 0.9, -2.0), (-5.0, 3.9, -2.0), 0.07, 'metal', n=5)


# ---- Tall townhouse -------------------------------------------------------------

def _window(p, x, y0, y1, z, shutters, region='primary'):
    """A deeply framed casement window with glazing bars, corbelled sill, hooded lintel with keystone,
    and real slatted wooden shutters."""
    # Glazing & 6-pane mullion/transom grid recessed inside surround.
    block(p, x - 0.50, x + 0.50, y0, y1, z - 0.12, z + 0.09, 'eye', 0.10)
    block(p, x - 0.03, x + 0.03, y0, y1, z + 0.08, z + 0.13, 'skin', 0.08)
    for frac in (0.34, 0.68):
        ty = y0 + (y1 - y0) * frac
        block(p, x - 0.48, x + 0.48, ty - 0.022, ty + 0.022, z + 0.08, z + 0.125, 'skin', 0.08)
    # Stone sill with twin underside corbel brackets.
    block(p, x - 0.60, x + 0.60, y0 - 0.10, y0, z + 0.10, z + 0.23, 'secondary', 0.06)
    for cx in (x - 0.46, x + 0.46):
        block(p, cx - 0.055, cx + 0.055, y0 - 0.20, y0 - 0.10, z + 0.10, z + 0.18, 'secondary', -0.02)
    # Moulded stone lintel + keystone.
    block(p, x - 0.60, x + 0.60, y1, y1 + 0.16, z + 0.10, z + 0.19, 'secondary', 0.06)
    block(p, x - 0.10, x + 0.10, y1 - 0.04, y1 + 0.21, z + 0.15, z + 0.22, 'secondary', 0.12)
    if shutters:
        h = y1 - y0
        for s in (-1, 1):
            x0, x1 = sorted((x + s * 0.52, x + s * 0.96))
            # Outer stiles + top/mid/bottom rails + 5 angled wooden louvre slats + iron strap hinges.
            block(p, x0, x0 + 0.055, y0, y1, z + 0.10, z + 0.155, region, 0.04 * s)
            block(p, x1 - 0.055, x1, y0, y1, z + 0.10, z + 0.155, region, 0.04 * s)
            block(p, x0 + 0.055, x1 - 0.055, y0, y0 + 0.08, z + 0.10, z + 0.155, region, 0.02)
            block(p, x0 + 0.055, x1 - 0.055, y0 + h * 0.48, y0 + h * 0.54, z + 0.10, z + 0.155, region, 0.04)
            block(p, x0 + 0.055, x1 - 0.055, y1 - 0.08, y1, z + 0.10, z + 0.155, region, 0.05)
            block(p, x0 + 0.055, x1 - 0.055, y0 + 0.08, y1 - 0.08, z + 0.10, z + 0.118, region, -0.14)
            for sl in range(5):
                sy = y0 + 0.16 + sl * ((h - 0.32) / 4.0)
                p.box(((x0 + x1) / 2, sy, z + 0.142), (x1 - x0 - 0.11, 0.024, 0.042), region,
                      up=V(0, 0.86, 0.51).normalized(), right=X, ao=0.06)
            hx0 = x0 if s > 0 else x1 - 0.16
            hx1 = x0 + 0.16 if s > 0 else x1
            for hy in (y0 + h * 0.22, y1 - h * 0.22):
                block(p, hx0, hx1, hy - 0.02, hy + 0.02, z + 0.155, z + 0.168, 'metal', -0.04)


def townhouse(p, broken):
    h, z = 8.2, 1.85
    block(p, -3, 3, 0, 0.10, -2, 2, 'metal')
    for side in (-1, 1):
        x0, x1 = sorted((side * 3, side * 2.80))
        block(p, x0, x1, 0.10, 0.64, -2, 1.95, 'secondary')
        if broken and side > 0:
            for i, top in enumerate((8.2, 6.9, 5.2, 4.1, 3.2)):
                z0 = -2 + i * 0.79
                block(p, x0, x1, 0.64, top, z0, z0 + 0.79, 'skin' if i % 2 else 'primary')
                block(p, x0 - 0.01, x1 + 0.01, top - 0.12, top + 0.02, z0 + 0.02, z0 + 0.77, 'secondary', 0.08)
        else:
            block(p, x0, x1, 0.64, h, -2, 1.95, 'skin')
    block(p, -2.80, 2.80, 0.10, h, -2, -1.80, 'skin')
    for x in (-1.4, 1.4):
        for y0 in (3.7, 6.3):
            block(p, x - 0.46, x + 0.46, y0, y0 + 1.25, -2.04, -1.8, 'eye', 0.1)
            block(p, x - 0.52, x + 0.52, y0 - 0.08, y0, -2.08, -2.0, 'secondary', 0.05)
    # Alternating masonry quoins up both front corners.
    for q in range(13):
        qy = 0.66 + q * 0.55
        qw = 0.38 if q % 2 == 0 else 0.24
        for side in (-1, 1):
            if broken and side > 0 and qy > 5.0:
                continue
            qx0, qx1 = sorted((side * 3.0, side * (3.0 - qw)))
            block(p, qx0, qx1, qy + 0.03, qy + 0.51, z + 0.10, z + 0.15, 'primary', 0.04)
    # The ground floor has a shopfront with recessed glazing, stallrisers, fascia brackets & recessed door.
    for a, b in ((-2.80, -0.55), (0.55, 2.80)):
        block(p, a, b, 0.10, 3.1, z - 0.12, z + 0.12, 'skin')
    block(p, -0.55, 0.55, 2.35, 3.1, z - 0.12, z + 0.12, 'skin')
    # Recessed doorway panel + fanlight.
    block(p, -0.50, 0.50, 0.10, 1.92, z - 0.14, z - 0.06, 'secondary', -0.04)
    block(p, -0.46, 0.46, 1.96, 2.32, z - 0.12, z - 0.04, 'eye', 0.10)
    for sx0, sx1 in ((-2.42, -0.94), (0.98, 2.42)):
        block(p, sx0, sx1, 0.62, 2.24, z - 0.12, z + 0.10, 'eye', 0.12)
        sm = (sx0 + sx1) / 2
        block(p, sm - 0.03, sm + 0.03, 0.62, 2.24, z + 0.09, z + 0.14, 'secondary', 0.06)
        block(p, sx0, sx1, 1.80, 1.85, z + 0.09, z + 0.14, 'secondary', 0.06)
        block(p, sx0 - 0.04, sx1 + 0.04, 0.14, 0.60, z + 0.10, z + 0.16, 'secondary', -0.02)
    block(p, -2.92, 2.92, 2.45, 2.95, z + 0.10, z + 0.18, 'accent', 0.05)
    for sx in (-2.82, 2.82):
        block(p, sx - 0.09, sx + 0.09, 2.42, 3.04, z + 0.12, z + 0.25, 'primary', 0.06)
    for x in (() if broken else (-1.9, -1.3, -0.7)):
        block(p, x - 0.18, x + 0.18, 2.58, 2.82, z + 0.18, z + 0.20, 'eye')
    block(p, -2.94, 2.94, 3.1, 3.26, z - 0.10, z + 0.24, 'primary', 0.06)
    if broken:
        block(p, -2.80, 0.3, 3.26, h - 0.01, z - 0.12, z + 0.12, 'skin')
        for i, (x0, x1, top) in enumerate(((0.3, 1.0, 7.5), (1.0, 1.75, 6.4), (1.75, 2.80, 5.6))):
            block(p, x0, x1, 3.26, top, z - 0.12, z + 0.12, 'skin')
            block(p, x0 - 0.01, x1 + 0.01, top - 0.14, top + 0.01, z - 0.13, z + 0.13, 'secondary', 0.10)
            block(p, x0 + 0.10, x0 + 0.38, top + 0.01, top + 0.16, z - 0.10, z + 0.10, 'secondary', 0.06)
        # Exposed interior wallpaper & floorboard deck + splintered joists sticking out of blast zone.
        block(p, 0.2, 2.76, 5.88, 6.02, -1.78, 0.85, 'secondary', 0.02)
        for i, x in enumerate((0.55, 1.05, 1.55, 2.05, 2.55)):
            rod(p, (x, 5.95, -1.74), (x + 0.08 * (i % 2), 5.95 - 0.18 * (i % 3), 1.35 - 0.32 * i), 0.068, 'secondary', n=4)
        p.face([p.vert(V(0.3, 3.3, -1.78)), p.vert(V(2.76, 3.3, -1.78)), p.vert(V(2.76, 7.2, -1.78)),
                p.vert(V(0.3, 7.2, -1.78))], 'accent', toward=Z, ao=-0.08)
    else:
        block(p, -2.80, 2.80, 3.26, h, z - 0.12, z + 0.12, 'skin')
    block(p, -3.05, 3.05, 5.9, 6.02, z + 0.10, z + 0.18, 'primary', 0.05)
    if not broken:
        block(p, -3.06, 3.06, h - 0.20, h, z - 0.10, z + 0.30, 'primary', 0.08)
        for d_idx in range(14):
            dx = -2.78 + d_idx * (5.56 / 13.0)
            block(p, dx - 0.07, dx + 0.07, h - 0.34, h - 0.20, z + 0.12, z + 0.20, 'primary', -0.04)
    else:
        block(p, -3.06, 0.31, h - 0.20, h, z - 0.09, z + 0.30, 'primary', 0.08)
        for d_idx in range(8):
            dx = -2.78 + d_idx * 0.42
            block(p, dx - 0.07, dx + 0.07, h - 0.34, h - 0.20, z + 0.12, z + 0.20, 'primary', -0.04)
    for x in (-1.35, 1.35):
        _window(p, x, 3.7, 5.4, z, True)
        if not (broken and x > 0):
            _window(p, x, 6.3, 7.6, z, True)
    # Full wrought-iron first-floor balcony across both bays: stone slab, corbels, rails & vertical balusters.
    block(p, -2.24, 2.24, 3.48, 3.60, z + 0.10, z + 0.75, 'primary', 0.05)
    for cx in (-2.05, -0.70, 0.70, 2.05):
        block(p, cx - 0.08, cx + 0.08, 3.28, 3.48, z + 0.10, z + 0.56, 'primary', -0.03)
    for y in ((3.68, 4.45) if broken else (3.68, 4.30, 4.45)):
        block(p, -2.22, 2.22, y, y + 0.04, z + 0.68, z + 0.73, 'metal', 0.04)
    for side in (-1, 1):
        block(p, side * 2.20 - 0.02, side * 2.20 + 0.02, 4.45, 4.49, z + 0.10, z + 0.73, 'metal', 0.04)
        block(p, side * 2.20 - 0.02, side * 2.20 + 0.02, 3.68, 3.72, z + 0.10, z + 0.73, 'metal', -0.02)
    n_bal = 12 if broken else 17
    for b_idx in range(n_bal):
        bx = -2.18 + b_idx * (4.36 / (n_bal - 1))
        if broken and 0.6 < bx < 1.5:
            continue
        block(p, bx - 0.015, bx + 0.015, 3.60, 4.48, z + 0.69, z + 0.72, 'metal', -0.02)
    block(p, -2.80, 2.80, 3.1, 3.22, -1.80, -0.2, 'secondary', 0.06)


def townhouse_roof(p):
    """A French mansard roof with two pitched tiled dormers (recessed 4-pane sashes, cheek walls, bargeboards),
    raised slate courses, ridge roll and twin corbelled party-wall chimney stacks. Fit at Y = 8.2."""
    section(p, -3.05, 3.05, [(-2.08, 0), (2.08, 0), (1.55, 1.7), (0, 2.25), (-1.55, 1.7)], 'metal')
    # Raised slate/tile step courses along both lower mansard slopes and upper pitches.
    for side in (-1, 1):
        for t in (0.28, 0.56, 0.82):
            cz = side * (2.08 - 0.53 * t)
            cy = 1.7 * t
            p.box((0, cy, cz + side * 0.02), (6.08, 0.035, 0.055), 'metal', ao=-0.10)
    # Ridge roll and front/back eaves gutters.
    rod(p, (-3.06, 2.28, 0.0), (3.06, 2.28, 0.0), 0.065, 'secondary', n=5, ao=0.06)
    for side in (-1, 1):
        rod(p, (-3.05, 0.02, side * 2.11), (3.05, 0.02, side * 2.11), 0.04, 'secondary', n=4, ao=-0.06)
    p.face([p.vert(V(x, 0.02, 2.1)) for x in (-3.05, 3.05)] + [p.vert(V(x, 0.62, 1.92)) for x in (3.05, -3.05)],
           'metal', toward=V(0, 0.3, 1), ao=-0.16)
    # Two detailed pitched dormers with pilasters, corbelled sills, recessed 4-pane windows, bargeboards & finials.
    for x in (-1.35, 1.35):
        block(p, x - 0.52, x + 0.52, 0.38, 1.48, 1.02, 1.96, 'skin', 0.03)
        for sx in (x - 0.52, x + 0.42):
            block(p, sx, sx + 0.10, 0.44, 1.48, 1.96, 2.02, 'skin', 0.06)
        block(p, x - 0.56, x + 0.56, 0.48, 0.58, 1.94, 2.08, 'secondary', 0.08)
        block(p, x - 0.38, x + 0.38, 0.58, 1.36, 1.96, 1.99, 'eye', 0.10)
        block(p, x - 0.025, x + 0.025, 0.58, 1.36, 1.99, 2.02, 'secondary', 0.10)
        block(p, x - 0.38, x + 0.38, 0.96, 1.01, 1.99, 2.02, 'secondary', 0.10)
        gable_roof(p, x, 1.48, 1.52, 1.08, 1.08, 0.52, 'metal', overhang=0.09, along='z')
        rod(p, (x, 2.02, 1.02), (x, 2.02, 2.12), 0.035, 'secondary', n=4, ao=0.08)
        p.prism(V(x, 2.02, 2.06), V(x, 2.26, 2.06), 0.032, 0.012, 4, 'accent', up=X, ao=0.10)
    # Twin corbelled party-wall chimney stacks with terracotta chimney pots.
    for x in (-2.84, 2.84):
        block(p, x - 0.22, x + 0.22, 1.35, 3.08, -0.52, 0.52, 'secondary', 0.04)
        block(p, x - 0.25, x + 0.25, 2.88, 2.98, -0.56, 0.56, 'skin', 0.05)
        block(p, x - 0.28, x + 0.28, 3.08, 3.22, -0.58, 0.58, 'skin', 0.09)
        for zz in (-0.30, 0.0, 0.30):
            p.prism(V(x, 3.22, zz), V(x, 3.50, zz), 0.095, 0.075, 6, 'accent', up=X, ao=0.06)


# ---- Field hospital, camouflage net and flak bunker -----------------------------------

def medical_tent(p, part='whole'):
    """A ward tent with one side rolled up. Cots line both walls. Fit the separate canvas roof at Y = 1.42."""
    if part != 'roof':
        block(p, -2.37, 2.37, 0, 0.04, -3.1, 3.1, 'secondary', -0.04)
        block(p, -2.26, -2.2, 0.04, 1.46, -3.0, 3.0, 'skin', -0.04)
        # The east wall is laced down under the rolled flap, so the ward is closed on both sides.
        block(p, 2.2, 2.26, 0.04, 1.26, -3.0, 3.0, 'skin', -0.04)
        p.prism(V(2.3, 1.36, -3.0), V(2.3, 1.36, 3.0), 0.12, 0.12, 6, 'skin', up=Y, ao=0.05)
        for z in (-2.7, 0.0, 2.7):
            rod(p, (2.32, 0.04, z), (2.32, 1.42, z), 0.04, 'secondary')
        rod(p, (0, 0.04, 0), (0, 3.0, 0), 0.05, 'secondary')
        extrusion(p, [(-2.2, 0.04), (2.2, 0.04), (2.2, 1.42), (0, 2.98), (-2.2, 1.42)], -3.04, -3.0, 'skin')
        extrusion(p, [(-2.2, 1.42), (2.2, 1.42), (0, 2.98)], 3.0, 3.04, 'skin')
        # The door flaps close the front down to a 1.3 m doorway.
        for side in (-1, 1):
            p.box((side * 1.43, 0.73, 3.02), (1.54, 1.38, 0.04), 'skin', ao=-0.08)
        # Folding field cots: a canvas bed on crossed legs, with a folded blanket at the foot.
        for x in (-1.45, 1.35):
            for z in (-2.0, 0.0, 2.0):
                block(p, x - 0.34, x + 0.34, 0.42, 0.47, z - 0.95, z + 0.95, 'secondary', 0.04)
                for zz in (z - 0.8, z + 0.8):
                    rod(p, (x - 0.3, 0.04, zz), (x + 0.3, 0.42, zz), 0.022, 'metal', n=3, caps=False)
                    rod(p, (x + 0.3, 0.04, zz), (x - 0.3, 0.42, zz), 0.022, 'metal', n=3, caps=False)
                block(p, x - 0.32, x + 0.32, 0.47, 0.57, z + 0.35, z + 0.85, 'primary', 0.06)
        block(p, -0.5, 0.5, 0.04, 0.9, -2.9, -2.4, 'skin', 0.04)
        block(p, -0.2, 0.2, 0.62, 0.78, -2.39, -2.37, 'hair')
        p.box((0, 2.45, 0.2), (0.16, 0.24, 0.16), 'accent', ao=0.2)
    if part == 'body':
        return
    for side in (-1, 1):
        prof = [(side * 2.32, 1.42), (0, 3.0), (0, 3.06), (side * 2.32, 1.48)]
        extrusion(p, prof, -3.08, 3.08, 'skin')
        lining(p, (side * 2.3, 1.405), (0, 2.985), -3.06, 3.06, V(0, -1, 0), 'skin', 0.3)
        # A cross panel lies on each pitch.
        mid = V(side * 1.15, 2.25 + 0.04, 0)
        slope = V(side * 2.32, -1.58, 0).normalized()
        n = V(-slope.y * side, abs(slope.x), 0) if side > 0 else V(slope.y, -slope.x, 0)
        n = n if n.y > 0 else -n
        p.box(mid, (1.3, 0.02, 1.3), 'accent', up=n, right=slope, ao=0.1)
        p.box(mid + n * 0.015, (0.9, 0.02, 0.28), 'hair', up=n, right=slope)
        p.box(mid + n * 0.015, (0.28, 0.02, 0.9), 'hair', up=n, right=slope)


NET_X = (-3.2, -1.6, 0.0, 1.6, 3.2)
NET_Z = (-2.8, -1.4, 0.0, 1.4, 2.8)


def camo_net(p):
    """Scrim netting on poles. Guns and light vehicles fit under its 2.3 m clear height."""
    def height(i, j):
        corner = i in (0, 4) and j in (0, 4)
        edge = i in (0, 4) or j in (0, 4)
        base = 2.55 if corner else (2.45 if edge else 2.95 - 0.18 * (abs(i - 2) + abs(j - 2)))
        return base + jitter(i * 5 + j, 0.08)

    rings = [[V(x, height(i, j), z + jitter(i + 7 * j, 0.1 if 0 < i < 4 else 0)) for i, x in enumerate(NET_X)]
             for j, z in enumerate(NET_Z)]
    p.loft(rings, 'hair', closed=False, two_sided=True, thickness=0.02,
           band_regions=['hair', 'primary', 'hair', 'primary'], inner_ao=-0.12)
    for i in (0, 4):
        top = [ring[i] for ring in rings]
        low = [V(v.x * 1.04, 1.05 + jitter(k * 3 + i, 0.2), v.z) for k, v in enumerate(top)]
        p.loft([top, low], 'primary', closed=False, two_sided=True, thickness=0.02, inner_ao=-0.12)
    for x, z in ((-2.95, -2.55), (2.95, -2.55), (-2.95, 2.55), (2.95, 2.55)):
        rod(p, (x, 0, z), (x, 2.5, z), 0.05, 'secondary')
    # Ridge posts at the two ends keep the central vehicle bay clear of any center pole.
    for z in (-2.55, 2.55):
        rod(p, (0, 0, z), (0, 2.86, z), 0.05, 'secondary')
    rod(p, (0, 2.86, -2.55), (0, 2.86, 2.55), 0.045, 'secondary', n=4)
    for k in range(9):
        i, j = 1 + k % 3, 1 + k // 3
        v = rings[j][i]
        p.box(v + V(jitter(k, 0.4), 0.05, jitter(k + 4, 0.4)), (0.6, 0.12, 0.42), 'skin' if k % 3 == 0 else 'hair',
              right=V(cos(k), 0, sin(k)), taper=0.5, ao=jitter(k, 0.06))


def _bunker_ring(y, inset, hx=4.0, hz=3.2, c=0.8):
    a, b, k = hx - inset, hz - inset, c
    return [V(x, y, z) for x, z in ((-a + k, -b), (a - k, -b), (a, -b + k), (a, b - k), (a - k, b), (-a + k, b),
                                    (-a, b - k), (-a, -b + k))]


def flak_bunker(p):
    """A battered concrete flak bunker. Set its back against a cliff. The gun deck is at Y = 6.08."""
    top = 6.08
    p.loft([_bunker_ring(0, 0), _bunker_ring(top, 0.25)], 'skin', cap_start=True, cap_end=True, ao=-0.02)
    p.loft([_bunker_ring(top, 0.25), _bunker_ring(top + 1.1, 0.3), _bunker_ring(top + 1.1, 0.75),
            _bunker_ring(top + 0.02, 0.75)], 'skin', band_regions=['skin', 'secondary', 'skin'], ao=0.04)
    for y, inset in ((2.0, 0.08), (4.1, 0.17)):
        p.loft([_bunker_ring(y, inset - 0.04), _bunker_ring(y + 0.14, inset - 0.04)], 'secondary', ao=-0.04)
    # Embrasures face the sea. Hoods shade each one.
    for x, y, w in ((-1.6, 3.2, 1.6), (1.6, 3.2, 1.6), (0, 5.0, 2.2)):
        zf = 3.2 - 0.25 * y / top
        block(p, x - w / 2, x + w / 2, y, y + 0.36, zf - 0.1, zf + 0.04, 'eye', 0.1)
        block(p, x - w / 2 - 0.12, x + w / 2 + 0.12, y + 0.36, y + 0.5, zf - 0.05, zf + 0.28, 'skin', 0.06)
    for side in (-1, 1):
        xf = side * (4.0 - 0.25 * 3.6 / top)
        block(p, *sorted((xf - side * 0.1, xf + side * 0.04)), 3.4, 3.76, -0.9, 0.9, 'eye', 0.1)
    block(p, -0.6, 0.6, 0, 2.2, 3.12, 3.24, 'metal', 0.05)
    block(p, -0.74, 0.74, 2.2, 2.4, 3.08, 3.3, 'skin')
    # A steel stair climbs the east wall to the gun deck.
    run = V(0, top, -5.0)
    stair = run.normalized()
    p.box(V(4.5, top / 2 + 0.06, 0.4), (0.9, 0.12, run.length), 'metal', up=V(0, 5.0, top).normalized(), right=X)
    for i in range(10):
        t = (i + 0.5) / 10
        y = top * t
        p.box((4.5, y + 0.04, 2.9 - 5.0 * t), (0.86, 0.06, 0.28), 'metal', ao=0.06)
    rod(p, (4.95, 1.0, 2.9), (4.95, top + 1.0, -2.1), 0.03, 'metal')
    block(p, 3.75, 5.0, top - 0.1, top + 0.02, -2.8, -1.9, 'metal')
    for x in (-2.4, 2.4):
        block(p, x - 0.45, x + 0.45, top, top + 0.62, -1.9, -1.3, 'primary', 0.04)
    p.prism(V(-2.3, top, 1.5), V(-2.3, top + 0.9, 1.5), 0.12, 0.1, 5, 'metal', up=X)
    p.box((-2.3, top + 1.02, 1.5), (1.2, 0.16, 0.16), 'metal', ao=0.06)
    for x, z in ((-2.6, 2.6), (2.9, 2.5)):
        p.box((x, 1.3, z * 1.02), (1.5, 1.6, 0.06), 'hair', right=X, up=V(0, 1, 0.04).normalized(), ao=0.05)


# ---- Airfield paving ----------------------------------------------------------------

def airstrip(p, kind):
    if kind == 'apron':
        block(p, -3, 3, 0, 0.26, -3, 3, 'skin', -0.02)
        for c in (-1.5, 0, 1.5):
            flat(p, c - 0.03, c + 0.03, -3, 3, 0.262, 'secondary', -0.08)
            flat(p, -3, 3, c - 0.03, c + 0.03, 0.2645, 'secondary', -0.08)
        for x, z, s in ((-1.0, 0.8, 0.9), (1.9, -1.6, 0.6)):
            flat(p, x - s / 2, x + s / 2, z - s * 0.35, z + s * 0.35, 0.267, 'eye', 0.06)
        for x, z in ((-2.25, -2.25), (2.25, 2.25), (2.25, -2.25), (-2.25, 2.25)):
            p.box((x, 0.29, z), (0.12, 0.06, 0.12), 'metal')
        return
    block(p, -3, 3, 0, 0.24, -3, 3, 'hair')
    if kind == 'taxiway':
        block(p, -1.8, 1.8, 0.24, 0.26, -3, 3, 'metal', -0.04)
        flat(p, -0.07, 0.07, -3, 3, 0.2645, 'accent', 0.08)
        for z in (-1.5, 1.5):
            flat(p, -1.8, 1.8, z - 0.03, z + 0.03, 0.262, 'secondary', -0.06)
            for x in (-2.35, 2.35):
                p.box((x, 0.36, z), (0.14, 0.24, 0.14), 'eye', taper=0.6)
        return
    block(p, -3, 3, 0.24, 0.26, -3, 3, 'metal', -0.04)
    for z in (-2.25, -0.75, 0.75, 2.25):
        flat(p, -3, 3, z - 0.025, z + 0.025, 0.262, 'secondary', -0.06)
    flat(p, 2.3, 2.55, -3, 3, 0.2645, 'accent', 0.08)
    for z in (-2.0, 2.0):
        p.box((2.85, 0.34, z), (0.16, 0.16, 0.16), 'accent', taper=0.6, ao=0.1)
    if kind == 'runway_end':
        for i in range(4):
            x = -2.6 + i * 1.15
            flat(p, x, x + 0.6, 0.6, 2.7, 0.267, 'accent', 0.08)
    else:
        flat(p, -3, -2.85, -1.4, 1.4, 0.267, 'accent', 0.08)
    for i, (x, z, l) in enumerate(((-0.8, -0.4, 2.6), (0.9, 0.9, 1.8), (-1.6, 1.8, 1.4))):
        flat(p, x - 0.12, x + 0.12, z - l / 2, z + l / 2, 0.2695, 'eye', 0.04 + 0.04 * i)


# ---- Tall chalk cliffs -----------------------------------------------------------------

CLIFF_TALL = [(-3, 2.85), (-1.9, 4.45), (-0.8, 6.24), (-0.48, 6.06), (-0.12, 3.7), (0.32, 1.6), (0.9, 0.56),
              (1.6, 0.3), (3, 0.16)]
CLIFF_LOW = [(-3, 2.85), (-2.2, 2.84), (-1.38, 2.82), (-1.25, 2.65), (-0.95, 1.28), (-0.52, 0.48), (0.0, 0.38),
             (0.65, 0.29), (3, 0.16)]
CLIFF_ROLES = ('hair', 'hair', 'skin', 'skin', 'metal', 'skin', 'skin', 'skin')


def cliff_tall(p, kind):
    xs = (-3, -1.5, 0, 1.5, 3)
    rows = []
    for c, x in enumerate(xs):
        if kind == 'end':
            t = c / 4
            # Ease from the tall profile at -X to the low bluff at +X.
            t = t * t * (3 - 2 * t)
            prof = [(za + (zb - za) * t, ya + (yb - ya) * t) for (za, ya), (zb, yb) in zip(CLIFF_TALL, CLIFF_LOW)]
        else:
            prof = CLIFF_TALL
        seed = 0 if kind == 'tall' else 40
        inner = 0 < c < 4
        rows.append([V(x, y + (jitter(seed + c * 9 + i, 0.22) if inner and 2 < i < 6 else 0),
                       z + (jitter(seed + c * 5 + i * 3, 0.28) if inner and 0 < i < 8 else 0))
                     for i, (z, y) in enumerate(prof)])
    for j, (a, b) in enumerate(zip(rows, rows[1:])):
        for i, role in enumerate(CLIFF_ROLES):
            quadp = [a[i], a[i + 1], b[i + 1], b[i]]
            for tri in (quadp[:3], [quadp[0], quadp[2], quadp[3]]):
                patch(p, tri, role, Y, (0.05 * j - 0.08) if role == 'skin' and i in (3, 5) else 0)
    rim = rows[0] + [r[-1] for r in rows[1:]] + rows[-1][-2::-1] + [r[0] for r in rows[-2:0:-1]]
    for a, b in zip(rim, rim[1:] + rim[:1]):
        patch(p, [a, b, V(b.x, 0, b.z), V(a.x, 0, a.z)], 'secondary', V((a.x + b.x) / 2, 0, (a.z + b.z) / 2))
    patch(p, [V(x, 0, z) for x, z in ((-3, -3), (3, -3), (3, 3), (-3, 3))], 'secondary', -Y)
    # Fallen blocks lie at the toe. Flint seams cross the face.
    blocks = ((-2.2, 1.2, 0.7), (-1.4, 1.75, 0.45), (0.6, 1.4, 0.8), (1.9, 1.9, 0.5), (2.5, 1.1, 0.4))
    for i, (x, z, s) in enumerate(blocks if kind != 'end' else blocks[:2]):
        p.box((x, 0.2 + s * 0.3, z), (s, s * 0.7, s * 0.8), 'skin', right=V(cos(i * 1.7), 0, sin(i * 1.7)),
              taper=0.72, ao=jitter(i + 3, 0.07))
    if kind != 'end':
        for x0, x1, y in ((-2.6, -0.4, 4.6), (0.8, 2.7, 3.2)):
            p.box(((x0 + x1) / 2, y, -0.2 + 0.24 * (6.24 - y) / 5), (x1 - x0, 0.12, 0.5), 'metal',
                  up=V(0, 1, 0.25).normalized(), ao=-0.06)
    if kind == 'cave':
        p.face([p.vert(V(x, y, z)) for x, y, z in ((-0.9, 0.62, 0.72), (0.7, 0.62, 0.76), (0.3, 2.1, 0.2),
                                                 (-0.4, 2.3, 0.15))], 'eye', toward=Z, ao=0.05)


# ---- Sunken lane --------------------------------------------------------------------------

BANK = [(1.8, 0.24), (2.0, 0.9), (2.3, 1.75), (2.62, 2.2), (3.0, 2.22)]


def sunken_lane(p, rising):
    zs = (-3, -1, 1, 3)

    def bank_row(side, z, i):
        t = (z + 3) / 6 if rising else 1.0
        row = []
        for k, (x, y) in enumerate(BANK):
            wob = jitter(int(z * 3) + 11 * k + (5 if side > 0 else 0), 0.12) if 0 < k < 4 and abs(z) < 3 else 0
            row.append(V(side * (x + wob), 0.24 + (y - 0.24) * t, z))
        return row

    for side in (-1, 1):
        rows = [bank_row(side, z, i) for i, z in enumerate(zs)]
        for j, (a, b) in enumerate(zip(rows, rows[1:])):
            for k, role in enumerate(('primary', 'secondary', 'primary', 'hair')):
                patch(p, [a[k], a[k + 1], b[k + 1], b[k]], role, ao=0.04 * j - 0.04)
        for row, sz in ((rows[0], -1), (rows[-1], 1)):
            pts = row + [V(side * 3, 0, row[0].z), V(side * 1.8, 0, row[0].z)]
            p.face([p.vert(v) for v in pts], 'secondary', toward=V(0, 0, sz))
        top = 0.24 + (2.22 - 0.24) * (1 if not rising else 1)
        outer = [r[-1] for r in rows]
        for a, b in zip(outer, outer[1:]):
            patch(p, [a, b, V(b.x, 0, b.z), V(a.x, 0, a.z)], 'secondary', V(side, 0, 0))
        # Hedge growth crowns each bank.
        for z in (-1.5, 1.5):
            t = (z + 3) / 6 if rising else 1.0
            y = 0.24 + (2.2 - 0.24) * t
            if t > 0.3:
                p.box((side * 2.68, y + 0.32 * t, z), (0.7, 0.8 * t, 2.9), 'hair', taper=(0.6, 0.9),
                      ao=jitter(int(z) + side, 0.06))
        for k, z in enumerate((-2.1, 0.4, 2.2)):
            t = (z + 3) / 6 if rising else 1.0
            if t > 0.4:
                p.box((side * 2.05, 0.9 * t, z), (0.3, 0.26, 0.4), 'metal', right=V(cos(k), 0, sin(k)), taper=0.7)
    edges = (-1.8, -1.04, -0.76, 0.76, 1.04, 1.8)
    for a, b, role in zip(edges, edges[1:], ('skin', 'secondary', 'skin', 'secondary', 'skin')):
        block(p, a, b, 0, 0.24, -3, 3, role)


# ---- Ruin dressing ---------------------------------------------------------------------------

def rubble_dense(p):
    """A deep collapse of brick, plaster and charred beams. It fills a 3.8 x 3 m footprint."""
    profile = [(1.9, 0.0), (1.5, 0.42), (0.95, 0.82), (0.4, 1.08)]
    rings = []
    for j, (r, h) in enumerate(profile):
        rings.append([V(r * (1 + jitter(j * 7 + k, 0.22)) * cos(k * pi / 4), h + jitter(j + k * 3, 0.08 * j),
                        r * 0.76 * (1 + jitter(j * 3 + k, 0.22)) * sin(k * pi / 4)) for k in range(8)])
    p.loft(rings, 'primary', cap_end=True, band_regions=['secondary', 'primary', 'metal'], ao=-0.04)
    brick_chunks(p, 11, spread(11, 14, 1.75, 1.3, profile, 0.36))
    for i in range(13):
        a = i * 2.4
        r = 0.4 + (i % 5) * 0.3
        x, z = r * cos(a), r * 0.76 * sin(a)
        y = max(0.0, 1.25 - 0.75 * r)
        s = 0.28 + 0.06 * (i % 4)
        p.box((x, y + s * 0.3, z), (s * 1.6, s * 0.6, s), ('secondary', 'skin', 'secondary', 'metal')[i % 4],
              right=V(cos(a * 1.3), 0.25 * jitter(i, 1), sin(a * 1.3)), taper=0.85, ao=jitter(i, 0.08))
    rod(p, (-2.1, 0.05, 0.4), (0.4, 1.5, -0.2), 0.1, 'eye', n=4)
    rod(p, (1.9, 0.05, -0.9), (0.0, 1.2, 0.5), 0.08, 'eye', n=4)
    rod(p, (0.6, 0.1, 1.4), (-0.6, 1.05, -0.7), 0.07, 'secondary', n=4)
    p.box((0.9, 0.82, 0.3), (1.1, 0.07, 0.9), 'skin', right=V(0.9, 0.35, 0.2), ao=0.06)
    p.box((-0.9, 0.7, -0.5), (0.9, 0.07, 0.7), 'skin', right=V(0.85, -0.3, 0.3), ao=-0.04)
    block(p, -0.5, 0.3, 0.3, 1.25, 0.9, 0.98, 'eye')
    block(p, -0.56, 0.36, 1.25, 1.33, 0.86, 1.02, 'secondary')


def rubble_spill(p):
    """A long low spill of masonry along a wall foot. The wall side is -Z."""
    xs = (-2.8, -1.4, 0, 1.4, 2.8)
    rows = []
    for c, x in enumerate(xs):
        edge = c in (0, 4)
        h = 0.18 if edge else 0.55 + jitter(c, 0.18)
        rows.append([V(x, 0, -0.75), V(x, h, -0.7), V(x, h * 0.7, -0.1 + jitter(c + 3, 0.15)), V(x, 0, 0.8)])
    for j, (a, b) in enumerate(zip(rows, rows[1:])):
        for k, role in enumerate(('skin', 'primary', 'secondary')):
            patch(p, [a[k], a[k + 1], b[k + 1], b[k]], role, ao=0.03 * j)
    for row, sx in ((rows[0], -1), (rows[-1], 1)):
        p.face([p.vert(v) for v in row], 'secondary', toward=V(sx, 0, 0))
    patch(p, [V(-2.8, 0, -0.75), V(2.8, 0, -0.75), V(2.8, 0, 0.8), V(-2.8, 0, 0.8)], 'secondary', -Y)
    for i in range(9):
        x = -2.4 + i * 0.6
        s = 0.22 + 0.05 * (i % 3)
        p.box((x, 0.32 + 0.1 * (i % 2), 0.15 + jitter(i, 0.4)), (s * 1.5, s * 0.6, s),
              ('secondary', 'skin', 'metal')[i % 3], right=V(cos(i * 2.1), 0, sin(i * 2.1)), taper=0.8)
    rod(p, (-1.8, 0.1, 0.6), (0.6, 0.7, -0.5), 0.07, 'eye', n=4)
    brick_chunks(p, 41, [(-2.3 + 0.52 * i, 0.12 + 0.3 * (1 - abs(-2.3 + 0.52 * i) / 2.8), -0.3 + jitter(i * 3, 0.45),
                          0.28 + 0.06 * (i % 3)) for i in range(10)])
    p.box((0.9, 0.42, -0.2), (1.3, 0.07, 0.6), 'skin', right=V(0.95, 0.25, 0.2).normalized(), ao=0.06)


def ruin_corner(p):
    """A shattered two-storey corner with brick cores and joist stubs. The inner faces look at +X and +Z."""
    for i, (x0, x1, top) in enumerate(((0, 0.6, 4.6), (0.6, 1.2, 4.0), (1.2, 1.55, 3.1), (2.45, 2.9, 2.4),
                                       (2.9, 3.4, 1.3))):
        block(p, x0, x1, 0, top, 0, 0.3, 'skin')
        block(p, x0, x1, top - 0.14, top + 0.02, -0.01, 0.31, 'secondary', 0.1)
    block(p, 1.55, 2.45, 0, 0.9, 0, 0.3, 'skin')
    block(p, 1.55, 2.45, 2.2, 2.6, 0, 0.3, 'skin')
    block(p, 1.55, 2.45, 0.9, 2.2, 0.08, 0.14, 'eye')
    for i, (z0, z1, top) in enumerate(((0.3, 0.9, 4.3), (0.9, 1.5, 3.4), (1.5, 2.1, 2.5), (2.1, 2.8, 1.5))):
        block(p, 0, 0.3, 0, top, z0, z1, 'skin')
        block(p, -0.01, 0.31, top - 0.14, top + 0.02, z0, z1, 'secondary', 0.1)
    block(p, 0.3, 3.4, 0, 0.5, 0.3, 0.33, 'secondary', -0.04)
    for k, z in enumerate((0.7, 1.4)):
        rod(p, (0.3, 2.7, z), (1.5 - 0.4 * k, 2.6 - 0.2 * k, z + 0.1), 0.08, 'secondary', n=4)
    rod(p, (0.9, 2.7, 0.3), (1.0, 2.75, 1.6), 0.08, 'secondary', n=4)
    rod(p, (0.5, 0.1, 2.4), (0.4, 2.1, 0.5), 0.09, 'eye', n=4)
    for i, (x, z) in enumerate(((1.0, 1.0), (1.8, 0.7), (0.7, 2.0))):
        p.box((x, 0.15, z), (0.6, 0.3, 0.45), 'secondary' if i % 2 else 'skin', right=V(cos(i), 0, sin(i)),
              taper=0.7)


# ---- End wall elevations -------------------------------------------------------------------------

def gable(p, farm):
    """Windows and fittings for a 4 m end wall. The wall plane is Z = 0. The details face -Z."""
    h = 3.2 if farm else 5.4
    block(p, -2, 2, 0.1, 0.6, -0.06, 0, 'secondary')
    if farm:
        sash_window(p, 0.7, 1.3, 2.05, 0.7)
        for x in (-1.0, -0.6):
            block(p, x - 0.06, x + 0.06, 2.3, 2.9, -0.04, 0, 'eye')
        block(p, -1.8, -0.2, 0.1, 0.55, -0.5, -0.06, 'secondary', 0.04)
        rod(p, (1.85, 0.1, -0.1), (1.85, h, -0.1), 0.04, 'metal')
        return
    block(p, -2, 2, 2.74, 2.88, -0.08, 0, 'secondary')
    sash_window(p, 0.1, 1.15, 2.2, 0.8)
    sash_window(p, -0.75, 3.35, 4.6, 0.8)
    block(p, -1.95, -1.3, 0.1, h, -0.16, 0, 'secondary', 0.04)
    # A faded painted sign advertises the corner shop.
    block(p, 0.35, 1.75, 3.2, 4.7, -0.02, 0, 'accent', 0.05)
    for y, w in ((4.35, 1.1), (4.0, 0.8), (3.6, 1.0)):
        block(p, 1.05 - w / 2, 1.05 + w / 2, y - 0.09, y + 0.09, -0.03, -0.02, 'eye')
    rod(p, (1.88, 0.1, -0.1), (1.88, h - 0.1, -0.1), 0.05, 'metal')


# ---- Catalogue ---------------------------------------------------------------------------------

ENVIRONMENT_PROPS = [
    entry('church_nave', 'Flint Church Nave', church_nave),
    entry('church_roof', 'Church Nave Roof', church_roof),
    entry('church_tower', 'Church Bell Tower', church_tower),
    entry('church_pews', 'Church Pews and Altar', church_pews),
    entry('school_hall', 'Village School Hall', school_hall),
    entry('school_roof', 'School Hip Roof', school_roof),
    entry('school_desks', 'Schoolroom Desks', school_desks),
    entry('townhouse_tall', 'Three Storey Townhouse', townhouse, False),
    entry('townhouse_tall_broken', 'Shelled Three Storey Townhouse', townhouse, True),
    entry('townhouse_roof', 'Mansard Dormer Roof', townhouse_roof),
    entry('medical_tent', 'Field Hospital Ward Tent', medical_tent),
    entry('medical_tent_body', 'Field Hospital Ward Tent Interior', medical_tent, 'body'),
    entry('medical_tent_roof', 'Field Hospital Ward Tent Canvas', medical_tent, 'roof'),
    entry('camo_net', 'Camouflage Scrim Net', camo_net),
    entry('flak_bunker', 'Cliffside Flak Bunker', flak_bunker),
    entry('airstrip_runway', 'Wide Runway Half', airstrip, 'runway'),
    entry('airstrip_runway_end', 'Wide Runway Threshold', airstrip, 'runway_end'),
    entry('airstrip_taxiway', 'Airfield Taxiway', airstrip, 'taxiway'),
    entry('airstrip_apron', 'Concrete Dispersal Apron', airstrip, 'apron'),
    entry('cliff_tall', 'Tall Chalk Cliff', cliff_tall, 'tall'),
    entry('cliff_tall_cave', 'Tall Chalk Cliff with Cave', cliff_tall, 'cave'),
    entry('cliff_tall_end', 'Tall Cliff to Low Bluff', cliff_tall, 'end'),
    entry('sunken_lane', 'Sunken Hedge Lane', sunken_lane, False),
    entry('sunken_lane_end', 'Sunken Lane Entry', sunken_lane, True),
    entry('rubble_dense', 'Collapsed Masonry Mound', rubble_dense),
    entry('rubble_spill', 'Wall Foot Rubble Spill', rubble_spill),
    entry('ruin_corner', 'Shattered Wall Corner', ruin_corner),
    entry('gable_town', 'Terrace End Wall Windows', gable, False),
    entry('gable_farm', 'Barn End Wall Fittings', gable, True),
]
