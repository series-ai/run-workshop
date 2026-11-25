"""Original WW2 home-front and seventh-round scenery in glTF metres.

The build centres each prop on its X and Z bounds and puts its lowest point at Y = 0.

Trenches use the passage grid of the front module. A cell is 6 m square. The floor is at
Y = .24 and the wall heads are at Y = 1.68. The zig-zag cell joins a straight trench at
Z = +/-3 with a 2.4 m lane. The bend joins the south edge (Z = -3) to the east edge (X = +3).

Interior sets stand on a floor at Y = 0 with their backs on a wall at their lowest Z. They
face +Z. The chancel set uses the nave origin of the church: its floor is the nave floor.
The ruined floor has its walking surface at Y = 1.22. Place it at storey height minus 1.22.
The collapsed roof fits a town body at Y = 5.4, like the slate roof.
Horizon strips are 24 m wide and tile along X. Their low front edge faces +Z.
The 2 m lanes replace the old kit dirt road. Their surface is at Y = .123.
The destroyer has its keel at Y = 0 and its waterline at Y = 1.45. The bow faces +Z.
Vehicles and aircraft face +Z.
"""

from math import atan2, cos, pi, sin

from mathutils import Matrix
from polykit import V, X, Y, Z
from props_environment_ww2 import CREST, block, entry, section, wob
from props_environment_ww2_axis import hull_fittings
from props_environment_ww2_armour import disc, quad, track, track_grousers, wheel
from props_environment_ww2_finish import extrusion
from props_environment_ww2_front import bag, jitter, patch, rod

FLOOR = 0.24
HEAD = 1.68


# ---- Trench helpers ------------------------------------------------------------------

def crest_strip(p, lips, backs, seed, end_dirs):
    """An uneven spoil crest over a wall head. `lips` and `backs` are matched (x, z) lists along the wall."""
    count = len(lips)
    rings = []
    for k, (t, h) in enumerate(CREST):
        line = []
        for r, ((lx, lz), (bx, bz)) in enumerate(zip(lips, backs)):
            fixed = r in (0, count - 1) or k in (0, len(CREST) - 1)
            dt = 0 if fixed else wob(seed + r * 7 + k, 0.06)
            dh = 0 if fixed else wob(seed + r * 3 + k * 5, 0.5)
            line.append(V(lx + (bx - lx) * (t + dt), HEAD + h * (1 + dh), lz + (bz - lz) * (t + dt)))
        rings.append(line)
    p.loft(rings, 'secondary', closed=False, toward=Y, band_regions=['secondary', 'primary', 'hair', 'primary'],
           band_ao=[-0.06, 0.02, 0.06, -0.02])
    for r, direction in zip((0, count - 1), end_dirs):
        p.face([p.vert(ring[r]) for ring in rings], 'secondary', toward=direction, ao=-0.06)


def wall_sweep(p, stations):
    """A battered earth wall swept through (inner floor, inner head, outer) stations. Ends stay open on the grid."""
    rings = [[V(o[0], FLOOR, o[1]), V(o[0], HEAD, o[1]), V(t[0], HEAD, t[1]), V(b[0], FLOOR, b[1])]
             for b, t, o in stations]
    p.loft(rings, 'secondary', closed=False, cap_start=True, cap_end=True, ao=-0.04)


def face_at(bottom_a, bottom_b, top_a, top_b, lane):
    """A point function on a wall face. `lane` is a point in the lane, so the offset `d` moves into the lane."""
    a0, b0 = V(bottom_a[0], FLOOR, bottom_a[1]), V(bottom_b[0], FLOOR, bottom_b[1])
    a1, b1 = V(top_a[0], HEAD, top_a[1]), V(top_b[0], HEAD, top_b[1])
    along = b0 - a0
    normal = V(-along.z, 0, along.x).normalized()
    if normal.dot(V(lane[0], FLOOR, lane[1]) - (a0 + b0) / 2) < 0:
        normal = -normal

    def at(u, v, d=0.0):
        low = a0 + (b0 - a0) * u
        high = a1 + (b1 - a1) * u
        return low + (high - low) * v + normal * d

    return at, along.normalized(), normal


def revet(p, kind, at, along, normal, seed):
    """Dress one wall face with planks, wattle, corrugated sheet or sandbags."""
    if kind == 'planks':
        for j in range(4):
            v0 = 0.06 + j * 0.235
            patch(p, [at(0.02, v0, 0.03), at(0.98, v0, 0.03), at(0.98, v0 + 0.2, 0.03), at(0.02, v0 + 0.2, 0.03)],
                  'skin', normal, jitter(seed + j, 0.08))
        for u in (0.06, 0.94):
            rod(p, at(u, 0, 0.07), at(u, 1.06, 0.07), 0.05, 'secondary', n=4, caps=False)
    elif kind == 'wattle':
        for k, u in enumerate((0.1, 0.3, 0.5, 0.7, 0.9)):
            rod(p, at(u, 0, 0.05), at(u, 1.1 + 0.05 * (k % 2), 0.05), 0.03, 'skin', n=3, caps=False)
        for j, v in enumerate((0.12, 0.36, 0.6, 0.82)):
            patch(p, [at(0.04, v, 0.04), at(0.96, v + 0.02, 0.04), at(0.96, v + 0.15, 0.04), at(0.04, v + 0.13, 0.04)],
                  'secondary', normal, 0.06 + jitter(seed + j, 0.05))
    elif kind == 'sheet':
        low, high = [], []
        for k in range(11):
            u = 0.04 + 0.92 * k / 10
            d = 0.03 if k % 2 == 0 else 0.07
            low.append(at(u, 0.04, d))
            high.append(at(u, 0.92 - 0.06 * (k > 7), d))
        p.loft([low, high], 'metal', closed=False, toward=normal, ao=-0.05)
        for u in (0.03, 0.97):
            rod(p, at(u, 0, 0.09), at(u, 1.0, 0.09), 0.045, 'secondary', n=4, caps=False)
    elif kind == 'bags':
        yaw = atan2(-along.z, along.x)
        for row, (v, us) in enumerate(((0.0, (0.2, 0.5, 0.8)), (0.13, (0.35, 0.65)))):
            for k, u in enumerate(us):
                # Neighbour bags overlap at their ends, so every second bag stands 8 mm further out.
                c = at(u, 0, 0.2 + 0.008 * (k % 2))
                bag(p, c.x, FLOOR + row * 0.18, c.z, length=0.56, yaw=yaw, ao=jitter(seed + row * 3 + k, 0.06))
    else:
        raise ValueError(f'Unknown revetment "{kind}".')


def duck_run(p, a, b, step=0.3, trim=(0.0, 0.0), lift=0.0):
    """A duckboard run from (x, z) a to b: a low bed and close slats. `trim` shortens the ends at a cell edge.

    `lift` raises the slats, so the slats of two runs that overlap at a bend do not share a plane.
    """
    a, b = V(a[0], FLOOR, a[1]), V(b[0], FLOOR, b[1])
    unit = (b - a).normalized()
    a, b = a + unit * trim[0], b - unit * trim[1]
    along = b - a
    length = along.length
    across = V(-along.z, 0, along.x).normalized()
    # Keep the boards under 4 cm so the route check sees them as floor, not as a ceiling, at the joins.
    p.box((a + b) / 2 + Y * 0.01, (0.8, 0.02, length), 'secondary', right=across, cap_start=False, ao=-0.1)
    count = max(1, int(length / step))
    for i in range(count):
        c = a + along * ((i + 0.5) / count) + Y * (0.024 + lift)
        d = along.normalized() * 0.11
        w = across * 0.5
        patch(p, [c - w - d, c + w - d, c + w + d, c - w + d], 'skin', Y, 0.05 * (i % 3) - 0.04)


# ---- Trenches -------------------------------------------------------------------------

ZIG = [(-3, 0.0, 1.2), (-1.8, 0.0, 1.2), (-0.6, 0.75, 1.05), (0.6, 0.75, 1.05), (1.8, 0.0, 1.2), (3, 0.0, 1.2)]
ZIG_REVET = {-1: ('planks', 'wattle', 'sheet', 'wattle', 'planks'), 1: ('sheet', 'planks', 'bags', 'planks', 'wattle')}


def trench_zigzag(p):
    """A traverse that jogs the lane .75 m to +X between two straight trench joins."""
    block(p, -3, 3, 0, FLOOR, -3, 3, 'secondary')
    for side in (-1, 1):
        stations = []
        for i, (z, cx, half) in enumerate(ZIG):
            end = i in (0, len(ZIG) - 1)
            x = cx + side * half
            batter = 0 if end else side * (0.13 + wob(i * 5 + side, 0.04))
            stations.append(((x, z), (x + batter, z), (side * 3, z)))
        wall_sweep(p, stations)
        crest_strip(p, [s[1] for s in stations], [s[2] for s in stations], 41 + side * 9, (-Z, Z))
        for i, kind in enumerate(ZIG_REVET[side]):
            (b0, t0, _), (b1, t1, _) = stations[i], stations[i + 1]
            lane = (ZIG[i][1] + ZIG[i + 1][1]) / 2, (ZIG[i][0] + ZIG[i + 1][0]) / 2
            at, along, normal = face_at(b0, b1, t0, t1, lane)
            revet(p, kind, at, along, normal, i * 11 + side)
    for i, ((z0, x0, _), (z1, x1, _)) in enumerate(zip(ZIG, ZIG[1:])):
        duck_run(p, (x0, z0), (x1, z1), trim=(0.06 if i == 0 else 0.0, 0.06 if i == len(ZIG) - 2 else 0.0),
                 lift=0.005 * (i % 2))
    # Sandbags top both lips at the traverse.
    for i, (x, z) in enumerate(((-0.55, -0.3), (-0.55, 0.32), (2.15, 0.05))):
        bag(p, x, HEAD + 0.04, z, yaw=pi / 2, ao=jitter(i + 31, 0.06))


def arc_point(r, a):
    return (3 - r * cos(a), -3 + r * sin(a))


def trench_bend(p):
    """A curved trench. The lane centre is a 3 m arc round the south-east corner."""
    block(p, -3, 3, 0, FLOOR, -3, 3, 'secondary')
    angles = [k * pi / 16 for k in range(9)]
    # The inner wall is a quarter round with a battered face.
    inner_b = [arc_point(1.8, a) for a in angles]
    inner_t = [arc_point(1.8 - (0 if k in (0, 8) else 0.12 + wob(k, 0.03)), a) for k, a in enumerate(angles)]
    corner = (3, -3)
    p.loft([[V(corner[0], FLOOR, corner[1])] + [V(x, FLOOR, z) for x, z in inner_b],
            [V(corner[0], HEAD, corner[1])] + [V(x, HEAD, z) for x, z in inner_t]],
           'secondary', cap_end=True, ao=-0.04)
    crest_strip(p, inner_t, [arc_point(0.3, a) for a in angles], 77, (-Z, X))
    # The outer wall runs out to the cell edges.
    outer = []
    for k, a in enumerate(angles):
        reach = 6 / max(cos(a), sin(a))
        batter = 0 if k in (0, 8) else 0.13 + wob(k + 20, 0.04)
        outer.append((arc_point(4.2, a), arc_point(4.2 + batter, a), arc_point(reach, a)))
    wall_sweep(p, outer)
    crest_strip(p, [s[1] for s in outer], [s[2] for s in outer], 91, (-Z, X))
    kinds = ('planks', 'planks', 'sheet', 'wattle')
    for i in range(4):
        (b0, t0, _), (b1, t1, _) = outer[2 * i], outer[2 * i + 2]
        at, along, normal = face_at(b0, b1, t0, t1, arc_point(3, angles[2 * i + 1]))
        revet(p, kinds[i], at, along, normal, 50 + i)
    for i in range(2):
        b0, b1 = inner_b[4 * i], inner_b[4 * i + 4]
        t0, t1 = inner_t[4 * i], inner_t[4 * i + 4]
        at, along, normal = face_at(b0, b1, t0, t1, arc_point(3, angles[4 * i + 2]))
        revet(p, ('wattle', 'bags')[i], at, along, normal, 60 + i)
    for i in range(4):
        duck_run(p, arc_point(3, angles[2 * i]), arc_point(3, angles[2 * i + 2]),
                 trim=(0.25 if i == 0 else 0.0, 0.25 if i == 3 else 0.0), lift=0.005 * (i % 2))
    for i, a in enumerate((0.45, 1.1)):
        x, z = arc_point(4.55, a)
        bag(p, x, HEAD + 0.04, z, yaw=pi / 2 - a, ao=jitter(i + 40, 0.06))


# ---- Destroyer -------------------------------------------------------------------------

WATERLINE = 1.45
HULL = [(-18.0, 1.85, 2.9, 0.7, 0.9), (-14.0, 2.3, 2.9, 0.45, 0.2), (-4.0, 2.5, 2.9, 0.35, 0.0),
        (7.0, 2.4, 3.1, 0.3, 0.0), (13.5, 1.65, 3.5, 0.18, 0.2), (17.2, 0.45, 3.9, 0.05, 1.1)]


def destroyer(p):
    """A fictional escort destroyer: raked bow, two raked funnels, four gun houses and a tripod mast."""
    rings = []
    for z, half, deck, keel, ky in HULL:
        rings.append([V(-half, deck, z), V(-half * 0.94, WATERLINE, z), V(-keel, ky, z),
                      V(keel, ky, z), V(half * 0.94, WATERLINE, z), V(half, deck, z)])
    p.loft(rings, 'primary', closed=False, cap_start=True, tip_end=V(0, 4.15, 18.0),
           band_regions=['primary'] * 5, band_ao=[-0.04, 0.0, 0.02, 0.0, 0.04])
    for a, b in zip(rings, rings[1:]):
        patch(p, [a[0], a[-1], b[-1], b[0]], 'secondary', Y, -0.02)
    patch(p, [rings[-1][0], rings[-1][-1], V(0, 4.15, 18.0)], 'secondary', Y)
    # Dazzle panels break the hull side. A hull number sits under the bow.
    for side in (-1, 1):
        for z0, z1, y0, y1 in ((-15.0, -10.5, 1.6, 2.8), (-6.0, -1.0, 1.55, 2.4), (3.0, 7.5, 1.9, 3.0)):
            def hull_x(z, y):
                for (za, ha, da, *_), (zb, hb, db, *_) in zip(HULL, HULL[1:]):
                    if za <= z <= zb:
                        t = (z - za) / (zb - za)
                        half = ha + (hb - ha) * t
                        return side * (half * (0.94 + 0.06 * (y - WATERLINE) / ((da + (db - da) * t) - WATERLINE)) + 0.02)
                raise ValueError(z)
            pts = [V(hull_x(z, y), y, z) for z, y in ((z0, y0), (z1, y0 + 0.3), (z1, y1), (z0 + 1.2, y1))]
            patch(p, pts, 'hair', V(side, 0, 0), -0.04)
        quad(p, [V(side * 1.72, 2.25, 11.6), V(side * 1.62, 2.25, 13.0), V(side * 1.62, 2.95, 13.0),
                 V(side * 1.72, 2.95, 11.6)], 'accent', V(0, 2.6, 12.3), 0.06)
    # Forecastle gun houses, the bridge and the director.
    for z, y in ((12.2, 3.25), (8.8, 3.75)):
        if y > 3.5:
            block(p, -0.9, 0.9, 3.1, y, z - 0.9, z + 0.9, 'skin')
        p.box((0, y + 0.45, z), (1.6, 0.9, 2.0), 'skin', taper=(0.85, 0.8), ao=0.04)
        for x in (-0.22, 0.22):
            p.prism(V(x, y + 0.5, z + 0.9), V(x, y + 0.48, z + 3.1), 0.09, 0.07, 4, 'metal', cap_start=False)
    block(p, -1.6, 1.6, 3.1, 5.4, 4.0, 7.2, 'skin', 0.02)
    block(p, -1.62, 1.62, 4.75, 5.15, 6.3, 7.22, 'eye', 0.06)
    block(p, -1.75, 1.75, 5.4, 5.6, 3.8, 7.4, 'secondary', 0.04)
    p.box((0, 6.05, 5.2), (1.4, 0.9, 1.4), 'skin', taper=0.85, ao=0.06)
    # The tripod mast stands on the bridge roof. Its two legs stand on the deck (Y = 3.0 at Z = 2.5).
    rod(p, (0, 5.55, 4.1), (0, 12.6, 3.7), 0.12, 'skin', n=5)
    for x in (-1.2, 1.2):
        rod(p, (x, 2.95, 2.5), (0, 10.45, 3.83), 0.08, 'skin', n=4)
    rod(p, (-1.9, 10.2, 3.84), (1.9, 10.2, 3.84), 0.05, 'metal', n=3)
    # The funnels rake aft and end in dark caps.
    for z, h in ((0.6, 7.6), (-4.4, 7.2)):
        p.prism(V(0, 2.9, z), V(0, h, z - 0.55), 0.85, 0.72, 7, 'skin', cap_start=False, ao=0.03)
        p.prism(V(0, h, z - 0.55), V(0, h + 0.45, z - 0.62), 0.74, 0.74, 7, 'eye', cap_start=False, ao=0.04)
        block(p, -1.0, 1.0, 2.9, 3.6, z - 1.1, z + 1.0, 'skin', 0.02)
    # Torpedo tubes, ship's boats, the after gun houses and a depth charge rack.
    p.box((0, 3.25, -8.4), (0.8, 0.5, 0.8), 'metal', ao=0.04)
    for x in (-0.18, 0.18):
        p.prism(V(x, 3.45, -10.2), V(x, 3.45, -6.6), 0.12, 0.12, 4, 'metal', cap_start=False)
    for side in (-1, 1):
        p.box((side * 1.6, 3.65, -1.8), (0.9, 0.45, 3.4), 'accent', taper=(0.7, 0.85), ao=0.06)
        rod(p, (side * 1.95, 2.9, -3.2), (side * 1.95, 4.3, -3.2), 0.04, 'metal', n=3, caps=False)
    for z, y in ((-11.6, 3.7), (-14.6, 3.25)):
        if y > 3.5:
            block(p, -0.85, 0.85, 2.9, y, z - 0.85, z + 0.85, 'skin')
        p.box((0, y + 0.45, z), (1.6, 0.9, 2.0), 'skin', taper=(0.85, 0.8), ao=0.04)
        for x in (-0.22, 0.22):
            p.prism(V(x, y + 0.5, z - 0.9), V(x, y + 0.48, z - 3.0), 0.09, 0.07, 4, 'metal', cap_start=False)
    block(p, -1.2, 1.2, 2.9, 3.35, -17.7, -16.9, 'metal', -0.04)
    hull_fittings(p, HULL, WATERLINE, (-10.0, -6.0, 2.0, 6.0), 0.55, (-13.5, -4.0, 7.0), size=0.26)
    # Spray rises at the stem.
    for side in (-1, 1):
        p.box((side * 0.85, WATERLINE + 0.2, 16.2), (0.12, 0.42, 2.2), 'accent', right=V(side, 0, 0.35), taper=0.4,
              ao=0.18)


# ---- Opposing armour and aircraft -------------------------------------------------------

def mottle(p, points, region, toward, ao=0.0):
    patch(p, [V(*pt) for pt in points], region, toward, ao)


def grey_tank(p):
    """A hero grey medium tank (Panzer IV style): 6 road wheels + 3 return rollers + toothed sprocket + track links,
    spaced Schuerzen side skirts on brackets, glacis spare tracks & bow MG, sculpted turret with mantlet,
    slotted muzzle brake, vision-block cupola, smoke dischargers, rear stowage bin, jerrycans and exhausts."""
    profile = [(-3.15, 0.42), (-2.9, 0.0), (2.65, 0.0), (3.1, 0.52), (2.9, 0.92), (-3.0, 0.92)]
    for side in (-1, 1):
        x0, x1 = sorted((side * 1.1, side * 1.6))
        track(p, x0, x1, profile)
        track_grousers(p, side * 1.35, 0.50, -2.80, 2.75, 0.92, count=15)
        for i in range(6):
            disc(p, side * 1.6, 0.36, -2.25 + i * 0.88, 0.31, side, 'secondary', n=8, depth=0.07)
        disc(p, side * 1.6, 0.56, 2.68, 0.28, side, 'metal', n=8, depth=0.08)
        disc(p, side * 1.6, 0.54, -2.82, 0.26, side, 'metal', n=8, depth=0.07)
        for rz in (-1.65, -0.35, 0.95):
            disc(p, side * 1.6, 0.78, rz, 0.10, side, 'metal', n=6, depth=0.05)
        # Side skirt mounting rail + segmented Schuerzen plates (one missing for battle wear).
        rod(p, (side * 1.62, 1.24, -2.75), (side * 1.62, 1.24, 2.45), 0.024, 'metal', n=4)
        for z0, z1 in (((-2.7, -0.85), (-0.75, 0.9)) if side > 0 else ((-2.7, -0.85), (0.95, 2.4))):
            p.box((side * 1.66, 0.98, (z0 + z1) / 2), (0.04, 0.58, z1 - z0), 'primary', ao=0.03 * side)
    section(p, -1.1, 1.1, [(-2.95, 0.3), (2.6, 0.3), (3.05, 0.92), (-3.0, 0.92)], 'primary', -0.05)
    section(p, -1.62, 1.62, [(-3.0, 0.92), (3.0, 0.92), (2.25, 1.72), (-2.95, 1.72)], 'primary')
    # Driver visor hood, bow MG ball mount, Notek headlamp & engine deck cooling louvres.
    block(p, 0.25, 0.95, 1.50, 1.68, 2.42, 2.52, 'metal', 0.06)
    block(p, 0.36, 0.84, 1.56, 1.61, 2.51, 2.55, 'eye', -0.08)
    p.prism(V(-0.6, 1.40, 2.52), V(-0.6, 1.40, 2.70), 0.12, 0.10, 6, 'metal')
    p.prism(V(-0.6, 1.40, 2.68), V(-0.6, 1.38, 3.06), 0.038, 0.028, 5, 'metal', cap_start=False)
    p.prism(V(-1.28, 1.06, 2.78), V(-1.28, 1.06, 2.98), 0.09, 0.08, 6, 'accent', up=Y, ao=0.18)
    for lv in range(4):
        block(p, -1.15, 1.15, 1.72, 1.76, -2.75 + lv * 0.22, -2.63 + lv * 0.22, 'metal', -0.06)
    # Faceted turret with contoured mantlet, long 75mm gun, slotted double-baffle muzzle brake & vision-block cupola.
    outline = [(-1.05, -1.35), (1.05, -1.35), (1.22, 0.25), (0.78, 1.25), (-0.78, 1.25), (-1.22, 0.25)]
    p.loft([[V(x, 1.72, z - 0.3) for x, z in outline], [V(x * 0.9, 2.5, z * 0.92 - 0.3) for x, z in outline]],
           'primary', cap_end=True, ao=0.04)
    p.box((0, 2.08, 1.04), (0.98, 0.58, 0.34), 'primary', bevel=0.06, ao=0.06)
    p.prism(V(0, 2.10, 1.16), V(0, 2.10, 2.35), 0.13, 0.105, 8, 'primary', cap_start=False)
    p.prism(V(0, 2.10, 2.35), V(0, 2.10, 4.60), 0.085, 0.075, 8, 'primary', cap_start=False)
    p.prism(V(0, 2.10, 4.56), V(0, 2.10, 4.92), 0.15, 0.15, 8, 'metal', ao=0.08)
    for sx in (-1, 1):
        p.box((sx * 0.145, 2.10, 4.74), (0.04, 0.12, 0.16), 'eye', ao=-0.12)
    p.prism(V(-0.5, 2.48, -1.0), V(-0.5, 2.82, -1.0), 0.34, 0.31, 8, 'primary', up=X, cap_start=False, ao=0.05)
    for k in range(6):
        a = k * 2 * pi / 6
        p.box((-0.5 + 0.32 * cos(a), 2.68, -1.0 + 0.32 * sin(a)), (0.05, 0.07, 0.09), 'eye',
              right=V(-sin(a), 0, cos(a)), ao=-0.08)
    p.box((-0.5, 2.85, -1.0), (0.46, 0.06, 0.46), 'metal', bevel=0.01)
    p.box((0.5, 2.53, -0.7), (0.50, 0.07, 0.60), 'metal', bevel=0.015, ao=0.06)
    # Smoke dischargers, Rommelkiste stowage bin, packs, jerrycans, spare track & rear horizontal exhaust muffler.
    for side in (-1, 1):
        for k in range(3):
            p.prism(V(side * 1.02, 2.14 + 0.04 * k, 0.35 + 0.15 * k),
                    V(side * 1.15, 2.26 + 0.04 * k, 0.45 + 0.15 * k), 0.032, 0.032, 5, 'metal', up=Y)
    p.box((0, 2.12, -1.95), (1.72, 0.56, 0.44), 'secondary', bevel=0.03, ao=-0.04)
    for side, z in ((-1, -0.7), (1, -0.2)):
        p.box((side * 1.2, 2.0, z), (0.18, 0.42, 0.5), 'secondary', taper=(0.9, 0.85), ao=jitter(int(z * 9), 0.06))
    for i, x in enumerate((-1.2, -0.85, -0.5)):
        p.box((x, 1.97, -2.75), (0.3, 0.46, 0.16), 'hair', bevel=0.02, ao=jitter(i + 7, 0.05))
    for x in (-0.85, 0.85):
        p.box((x, 1.42, 2.65), (0.62, 0.05, 0.7), 'metal', up=V(0, 1, 0.94).normalized(), right=X, ao=-0.04)
        for k in (-0.18, 0.1):
            p.box(V(x, 1.42, 2.65) + V(0, 0.65, -0.69) * k, (0.64, 0.07, 0.05), 'metal', up=V(0, 1, 0.94).normalized(),
                  right=X, ao=0.06)
    p.prism(V(-1.0, 1.85, -2.5), V(1.0, 1.85, -2.5), 0.16, 0.16, 6, 'skin', up=Y, ao=0.06)
    rod(p, (1.64, 1.25, -2.6), (1.64, 1.25, 1.9), 0.035, 'metal', n=4)
    p.prism(V(-0.92, 1.28, -3.14), V(0.92, 1.28, -3.14), 0.13, 0.13, 8, 'metal', up=Y, ao=-0.04)
    for x in (-0.55, 0.55):
        p.prism(V(x, 1.30, -3.0), V(x, 1.30, -3.32), 0.07, 0.07, 6, 'metal', up=Y, cap_start=False)
    for side in (-1, 1):
        x = side * 1.625
        mottle(p, [(x, 1.0, -2.4), (x, 1.05, -1.5), (x, 1.62, -1.3), (x, 1.6, -2.2)], 'skin', V(side, 0, 0), 0.03)
        mottle(p, [(x, 1.08, 0.2), (x, 1.0, 1.2), (x, 1.55, 1.3), (x, 1.65, 0.4)], 'hair', V(side, 0, 0))
        tx = side * 1.155
        mottle(p, [(tx, 1.85, -1.2), (tx, 1.85, -0.4), (tx * 0.96, 2.3, -0.5), (tx * 0.96, 2.32, -1.15)], 'hair',
               V(side, 0, 0), 0.03)
        mottle(p, [(tx * 1.02, 1.82, 0.1), (tx * 1.02, 1.9, 0.5), (tx * 0.98, 2.3, 0.35), (tx * 0.98, 2.25, 0.0)],
               'skin', V(side, 0, 0.3))
        quad(p, [V(tx * 0.99, 2.0, -0.95), V(tx * 0.99, 2.0, -0.55), V(tx * 0.98, 2.28, -0.55),
                 V(tx * 0.98, 2.28, -0.95)], 'accent', V(0, 2.1, -0.75), 0.06)
    for pts, region in ((((-1.3, 1.725, -2.6), (-0.4, 1.725, -2.2), (-0.2, 1.725, -1.6), (-1.1, 1.725, -1.8)), 'skin'),
                        (((0.3, 1.725, -2.7), (1.3, 1.725, -2.5), (1.4, 1.725, -1.9), (0.5, 1.725, -2.0)), 'hair'),
                        (((-0.6, 2.505, -0.9), (0.2, 2.505, -1.2), (0.5, 2.505, -0.5), (-0.3, 2.505, -0.3)), 'skin')):
        mottle(p, pts, region, Y, 0.04)


def grey_fighter(p):
    """A hero Bf-109-style single-seat fighter: 10-sided fuselage, chin oil cooler, 6 exhaust stubs per side,
    3-blade prop + spinner, 4-frame angled greenhouse canopy, squared wings with cannon gondolas & radiator baths,
    splayed main landing gear with gear doors & treaded wheels, braced tailplane and dorsal radio mast."""

    def ring_at(z, rx, ry, cy):
        return [V(rx * cos(a), cy + ry * sin(a), z) for a in [pi / 10 + k * pi / 5 for k in range(10)]]

    sections = [(4.25, 0.36, 0.42, 1.8), (3.55, 0.5, 0.58, 1.82), (2.2, 0.52, 0.66, 1.88), (0.2, 0.5, 0.66, 1.95),
                (-1.8, 0.36, 0.48, 2.04), (-3.7, 0.14, 0.24, 2.2), (-4.4, 0.05, 0.1, 2.3)]
    with p.placed(Matrix.Rotation(-0.11, 4, 'X')):
        p.loft([ring_at(*s) for s in sections], 'primary', cap_end=True,
               band_regions=['accent', 'primary', 'primary', 'primary', 'primary', 'primary'],
               band_ao=[0.06, 0.02, 0.0, 0.0, -0.02, -0.04])
        # Chin oil cooler scoop + tapered spinner + 3-blade prop with spinner cannon aperture.
        p.box((0, 1.36, 3.40), (0.36, 0.28, 0.92), 'primary', taper=(0.8, 0.85), ao=-0.04)
        p.box((0, 1.36, 3.88), (0.28, 0.20, 0.04), 'eye', ao=-0.12)
        p.prism(V(0, 1.8, 4.25), V(0, 1.8, 4.88), 0.36, 0.06, 8, 'metal', cap_start=False)
        for k in range(3):
            a = k * 2 * pi / 3 + 0.3
            d = V(cos(a), sin(a), 0)
            p.box(V(0, 1.8, 4.60) + d * 0.78, (0.15, 1.42, 0.045), 'metal', up=d, right=V(-d.y, d.x, 0), ao=0.04)
        # Angled framed greenhouse canopy with headrest armor & dorsal radio mast + aerial wire.
        p.box((0, 2.66, 0.30), (0.64, 0.40, 1.56), 'eye', taper=(0.70, 0.80), bevel=0.04, ao=0.10)
        for z in (-0.38, 0.10, 0.62, 0.96):
            p.box((0, 2.68, z), (0.68, 0.41, 0.05), 'primary', taper=(0.70, 0.80))
        p.box((0, 2.54, -0.04), (0.34, 0.30, 0.06), 'metal', ao=0.04)
        rod(p, (0, 2.60, -0.58), (0, 3.36, -0.74), 0.024, 'metal', n=4)
        rod(p, (0, 3.34, -0.74), (0, 3.44, -4.08), 0.012, 'metal', n=3, caps=False)
        for side in (-1, 1):
            r0, r1 = side * 0.45, side * 4.75
            le0, te0, le1, te1, y0, y1 = 1.55, -0.75, 0.85, -0.25, 1.45, 1.72
            top = [V(r0, y0 + 0.12, le0), V(r1, y1 + 0.06, le1), V(r1, y1 + 0.06, te1), V(r0, y0 + 0.1, te0)]
            bottom = [V(r0, y0 - 0.06, le0), V(r1, y1 - 0.02, le1), V(r1, y1 - 0.02, te1), V(r0, y0 - 0.04, te0)]
            patch(p, top, 'primary', Y, 0.02)
            patch(p, bottom, 'secondary', -Y, 0.04)
            patch(p, [top[0], top[1], bottom[1], bottom[0]], 'primary', Z, 0.06)
            patch(p, [top[3], top[2], bottom[2], bottom[3]], 'primary', -Z, -0.04)
            patch(p, [top[1], top[2], bottom[2], bottom[1]], 'accent', V(side, 0, 0), 0.04)
            for pts, region in (([(side * 2.2, 0.7), (side * 3.1, 0.55), (side * 3.0, -0.1), (side * 2.1, 0.0)], 'skin'),):
                mottle(p, [(x, y0 + 0.12 + (y1 - y0) * (abs(x) - 0.45) / 4.3 + 0.012, z) for x, z in pts], region, Y,
                       0.03)
            # Underwing radiator fairings + underwing 20mm cannon gondolas.
            p.box((side * 1.60, 1.32, 0.20), (0.34, 0.18, 0.92), 'secondary', ao=-0.06)
            p.box((side * 2.55, 1.38, 0.55), (0.20, 0.16, 0.90), 'primary', ao=-0.04)
            p.prism(V(side * 2.55, 1.38, 1.00), V(side * 2.55, 1.38, 1.72), 0.032, 0.024, 5, 'metal')
            # Braced horizontal tailplane.
            tp = [V(side * 0.12, 2.32, -3.55), V(side * 1.75, 2.38, -3.75), V(side * 1.75, 2.38, -4.3),
                  V(side * 0.12, 2.32, -4.4)]
            patch(p, [v + Y * 0.04 for v in tp], 'primary', Y)
            patch(p, tp, 'secondary', -Y)
            patch(p, [tp[1] + Y * 0.04, tp[2] + Y * 0.04, tp[2], tp[1]], 'primary', V(side, 0, 0))
            rod(p, (side * 0.18, 1.98, -3.85), (side * 1.15, 2.34, -3.95), 0.026, 'metal', n=4)
            # Splayed Bf-109 main landing gear struts, gear doors & treaded wheels.
            x = side * 1.25
            rod(p, (side * 0.86, 1.44, 1.20), (x, 0.42, 1.20), 0.055, 'metal', n=5)
            p.box((side * 1.12, 0.96, 1.20), (0.04, 0.86, 0.28), 'secondary', up=V(side * 0.34, 1, 0).normalized(), ao=0.04)
            wheel(p, x, 0.42, 1.20, 0.42, 0.17, 'eye', n=10, hub_side=side)
            # Six individual nose exhaust stubs per side.
            for k in range(6):
                p.prism(V(side * 0.48, 2.02, 3.45 - k * 0.18), V(side * 0.60, 2.00, 3.38 - k * 0.18),
                        0.028, 0.024, 4, 'metal', up=Y)
            mottle(p, [(side * 0.53, 1.75, 1.6), (side * 0.53, 1.7, 0.6), (side * 0.5, 2.25, 0.5),
                       (side * 0.5, 2.3, 1.4)], 'skin', V(side, 0, 0), 0.03)
        extrusion(p, [(0, 2.3), (0, 2.45), (0, 3.45)], -3.6, -3.62, 'primary')
        p.loft([[V(-0.05, 2.3, -3.5), V(-0.05, 2.3, -4.45), V(-0.05, 3.45, -4.4), V(-0.05, 3.5, -3.95)],
                [V(0.05, 2.3, -3.5), V(0.05, 2.3, -4.45), V(0.05, 3.45, -4.4), V(0.05, 3.5, -3.95)]],
               'primary', cap_start=True, cap_end=True)
        p.prism(V(0, 2.1, -2.3), V(0, 2.13, -2.0), 0.33, 0.36, 10, 'accent', cap_start=False, cap_end=False)
        p.box((0, 2.0, -4.15), (0.06, 0.28, 0.12), 'secondary')
    wheel(p, 0, 0.16, -4.35, 0.16, 0.08, 'eye', n=8)


# ---- Wrecks and ruins -------------------------------------------------------------------

def car_wreck(p):
    """A burnt-out saloon on its rims, with a caved roof and a door on the ground."""
    patch(p, [V(-1.6, 0.005, -3.0), V(1.5, 0.005, -2.8), V(1.7, 0.005, 2.9), V(-1.4, 0.005, 3.1)], 'secondary', Y,
          -0.1)
    with p.placed(Matrix.Translation(V(0, 0.04, 0)) @ Matrix.Rotation(0.07, 4, 'Z')):
        p.box((0, 0.55, 0), (1.76, 0.5, 4.5), 'primary', bevel=0.05, ao=-0.02)
        p.box((0, 0.85, 1.55), (1.4, 0.22, 1.3), 'primary', taper=(0.92, 0.94), up=V(0, 1, 0.06).normalized(),
              right=V(1, 0.08, 0).normalized(), ao=0.04)
        p.box((0, 0.9, -1.75), (1.5, 0.22, 0.9), 'primary', taper=0.9, ao=0.02)
        p.box((0, 1.12, -2.0), (1.4, 0.06, 0.8), 'primary', up=V(0, 0.4, -1).normalized(), ao=-0.04)
        # Charred pillars and a roof that has fallen into the cabin.
        for x in (-0.76, 0.76):
            for z, lean in ((0.82, -0.22), (-1.2, 0.18)):
                rod(p, (x, 0.8, z), (x * 0.92, 1.48, z + lean), 0.045, 'secondary', n=4, caps=False)
        p.box((-0.28, 1.36, -0.15), (0.92, 0.06, 1.9), 'primary', up=V(0.35, 1, 0).normalized(), ao=-0.06)
        p.box((0.42, 1.2, -0.25), (0.7, 0.06, 1.7), 'skin', up=V(-0.5, 1, 0.05).normalized(), ao=-0.02)
        block(p, -0.7, 0.7, 0.8, 0.98, -1.3, 0.75, 'eye', -0.1)
        block(p, -0.68, 0.68, 0.8, 1.42, 0.78, 0.86, 'secondary', -0.06)
        for side in (-1, 1):
            # Old paint survives in patches on the doors and wings.
            x = side * 0.885
            quad(p, [V(x, 0.42, -0.9), V(x, 0.42, 0.3), V(x, 0.74, 0.2), V(x, 0.7, -0.7)], 'accent', V(0, 0.55, 0), 0.04)
            quad(p, [V(x, 0.45, 1.3), V(x, 0.45, 1.95), V(x, 0.72, 1.85), V(x, 0.72, 1.4)], 'skin', V(0, 0.55, 1.6))
            p.box((side * 0.72, 0.62, 1.65), (0.36, 0.34, 1.1), 'primary', taper=(0.8, 1.0), ao=0.02)
            for z in (-1.45, 1.4):
                if side > 0 and z < 0:
                    continue
                wheel(p, side * 0.78, 0.28, z, 0.28, 0.14, 'metal', n=6)
        p.box((0.78, 0.2, -1.45), (0.36, 0.4, 0.4), 'skin', taper=0.85, ao=-0.04)
        block(p, -0.55, 0.55, 0.42, 0.62, 2.25, 2.4, 'metal', 0.04)
        p.box((0, 0.68, 2.26), (0.9, 0.2, 0.05), 'eye', ao=0.04)
    p.box((-1.75, 0.04, 0.6), (1.1, 0.06, 0.75), 'primary', right=V(0.95, 0, 0.3), ao=-0.04)
    quad(p, [V(-2.2, 0.075, 0.25), V(-1.4, 0.075, 0.5), V(-1.45, 0.075, 0.82), V(-2.1, 0.075, 0.62)], 'accent', V(-1.8, -1, 0.5))
    p.lathe([(0.3, 0.0), (0.3, 0.12), (0.17, 0.12), (0.17, 0.0)], 6, 'eye', center=(1.7, 0, -2.3), ao=-0.04)
    for i, (x, z) in enumerate(((1.4, 2.4), (-1.3, -2.4), (1.6, 0.9))):
        p.box((x, 0.06, z), (0.36, 0.12, 0.22), 'hair', taper=0.5, right=V(cos(i), 0, sin(i)), ao=0.04)


def roof_collapsed(p):
    """A slate roof whose front slope has fallen in on the right. Fit at Y = 5.4 on a town body."""
    # The intact back slope and the left part of the front slope.
    section(p, -3, 1.1, [(-2, 0.0), (0, 1.53), (0, 1.65), (-2, 0.12)], 'metal', 0.02)
    section(p, -3, -0.55, [(2, 0.0), (0, 1.53), (0, 1.65), (2, 0.12)], 'metal', 0.06)
    for t in (0.36, 0.6, 0.84):
        for zs in (-1, 1):
            x1 = 1.1 if zs < 0 else -0.55
            normal = V(0, 2, zs * 1.53).normalized()
            p.box(V((x1 - 3) / 2, 0.12 + 1.53 * t + 0.012, zs * 2 * (1 - t)), (x1 + 3, 0.035, 0.07), 'metal',
                  up=normal, ao=-0.08)
    # Bare rafters over the hole. Some hang into the room.
    for x in (1.55, 2.3):
        rod(p, (x, 0.1, -2.0), (x, 1.58, 0.0), 0.06, 'secondary', n=4)
    for x, end in ((-0.2, (0.35, 0.1, 1.3)), (0.7, (0.95, 0.1, 0.9)), (1.6, (1.8, 0.55, 1.6))):
        rod(p, (x, 1.58, 0.0), end, 0.06, 'secondary', n=4)
    for z in (-1.3, -0.6):
        rod(p, (1.1, 0.12 + 1.53 * (2 + z) / 2 + 0.06, z), (2.95, 0.12 + 1.53 * (2 + z) / 2 + 0.06, z), 0.035, 'skin',
            n=3)
    # The ridge beam is broken. A slab of slates sags cleanly down onto the broken rafters inside the roofline.
    # The beam end stops 1 cm inside the slope end.
    rod(p, (-2.99, 1.66, 0.0), (0.9, 1.66, 0.0), 0.09, 'secondary', n=4)
    rod(p, (0.9, 1.66, 0.0), (1.8, 1.05, 0.25), 0.09, 'secondary', n=4)
    p.box((0.55, 0.54, 1.15), (1.35, 0.08, 1.25), 'metal', up=V(0.22, 1, -0.48).normalized(), ao=-0.12)
    p.box((1.95, 0.22, 1.25), (0.95, 0.07, 0.78), 'metal', up=V(-0.25, 1, -0.25).normalized(), ao=-0.06)
    # Gable ends: one full, one broken down to a stepped edge.
    section(p, -2.98, -2.86, [(-2, 0), (2, 0), (0, 1.53)], 'skin')
    section(p, 2.86, 2.98, [(-2, 0), (2, 0), (2, 0.12), (0.4, 1.12), (-0.3, 1.32), (-2, 0.12)], 'skin')
    block(p, -2.42, -1.93, 1.0, 2.16, -0.32, 0.18, 'secondary')
    block(p, -2.47, -1.88, 2.16, 2.30, -0.37, 0.23, 'accent')
    for x, z in ((2.2, 1.95), (1.6, 2.0)):
        p.box((x, 0.08, z), (0.3, 0.05, 0.2), 'metal', right=V(0.8, 0, 0.6), ao=-0.1)


def floor_ruined(p):
    """An upper floor with a shell hole, joists, hanging boards and broken ceiling plaster.

    The walking surface is at Y = 1.22. The hanging boards reach the base.
    """
    top = 1.22
    joist_y = top - 0.24
    # Intact boards on the left, along the back and in the front right corner.
    for x0, x1, z0, z1 in ((-3, -0.6, -2, 2), (-0.6, 3, -2, -0.7), (2.1, 3, -0.7, 2)):
        block(p, x0, x1, top - 0.05, top, z0, z1, 'secondary', 0.02)
        block(p, x0, x1, joist_y - 0.02, joist_y, z0, z1, 'skin', -0.04)
    for k, z in enumerate((-1.55, -0.8, 0.0, 0.8, 1.55)):
        patch(p, [V(-2.95, top + 0.002, z), V(-0.65, top + 0.002, z), V(-0.65, top + 0.002, z + 0.05),
                  V(-2.95, top + 0.002, z + 0.05)], 'primary', Y, -0.1)
    # Joists span the hole. Two are broken.
    for k, x in enumerate((-0.2, 0.4, 1.0, 1.6)):
        if k in (1, 3):
            z_end = 0.3 if k == 1 else -0.1
            p.box((x, joist_y + 0.11, (-0.7 + z_end) / 2), (0.08, 0.2, z_end + 0.7), 'primary', ao=-0.04)
            rod(p, (x, joist_y + 0.11, 2.0), (x + 0.1, joist_y - 0.45, 1.05), 0.05, 'primary', n=4)
        else:
            p.box((x, joist_y + 0.11, 0.65), (0.08, 0.2, 2.7), 'primary', ao=-0.04)
    # Board ends stick out into the hole. Two hang down to the room below.
    for k, (z, length) in enumerate(((-0.55, 0.7), (-0.35, 0.45), (-0.15, 0.9))):
        p.box((-0.6 + length / 2, top - 0.025, z), (length, 0.05, 0.16), 'secondary', ao=jitter(k + 3, 0.06))
    for k, (x, z, lean) in enumerate(((0.15, 1.7, 0.35), (1.3, 1.85, -0.25))):
        rod(p, (x, top - 0.03, z), (x + lean, 0.07, z - 0.5), 0.07, 'secondary', n=4, caps=True)
    # Plaster and lath hang from the broken ceiling edge.
    patch(p, [V(-0.6, joist_y - 0.02, -0.7), V(0.6, joist_y - 0.35, -0.55), V(0.9, joist_y - 0.3, -0.75),
              V(-0.55, joist_y - 0.02, -0.75)], 'skin', -Y, -0.06)
    for i, (x, z, s) in enumerate(((-1.5, 0.6, 0.5), (-2.2, -1.2, 0.35), (2.5, 0.6, 0.4), (0.6, -1.4, 0.45))):
        p.box((x, top + s * 0.18, z), (s, s * 0.36, s * 0.8), 'skin', taper=0.55, right=V(cos(i * 2), 0, sin(i * 2)),
              ao=jitter(i, 0.08))


def barn_ruined(p):
    """A burnt timber barn on a stone plinth, with fallen sheets and scorched hay. It fills a 6 x 4 farm lot."""
    block(p, -3, 3, 0, 0.1, -2, 2, 'skin', -0.04)
    # The end plinths stop at the back and front plinths, so no two plinths share an end face.
    for x0, x1, z0, z1, h in ((-3, 3, -2, -1.8, 0.62), (-3, -2.8, -1.8, 1.8, 0.62), (2.8, 3, -1.8, 0.6, 0.45),
                              (-3, -1.0, 1.8, 2, 0.5), (1.6, 3, 1.8, 2, 0.3)):
        block(p, x0, x1, 0.1, h, z0, z1, 'primary', jitter(int(h * 40), 0.05))
    # Charred posts stand at uneven heights. A wall plate survives on the back.
    for i, (x, z, h) in enumerate(((-2.9, -1.9, 3.2), (-0.95, -1.9, 3.1), (0.95, -1.9, 2.3), (2.9, -1.9, 1.7),
                                   (-2.9, 1.9, 2.9), (-0.95, 1.9, 1.4), (2.9, 1.9, 1.1), (-2.9, 0.0, 3.0))):
        rod(p, (x, 0.1, z), (x + jitter(i, 0.04), h, z), 0.08, 'secondary', n=4, caps=True)
    block(p, -3, 0.2, 3.0, 3.16, -2.0, -1.8, 'secondary', 0.04)
    rod(p, (0.2, 3.08, -1.9), (1.4, 2.25, -1.75), 0.07, 'secondary', n=4)
    # Weatherboards remain on the back and the west end.
    for x0, x1, top in ((-2.85, -1.0, 2.95), (-0.9, 0.85, 2.1), (1.0, 2.2, 1.25)):
        block(p, x0, x1, 0.62, top, -1.97, -1.86, 'secondary', 0.06)
        for y in range(3):
            yy = 0.9 + y * 0.6
            if yy < top - 0.1:
                patch(p, [V(x0, yy, -1.855), V(x1, yy, -1.855), V(x1, yy + 0.035, -1.855), V(x0, yy + 0.035, -1.855)],
                      'eye', Z, 0.04)
    for z0, z1, top in ((-1.8, -0.2, 2.9), (-0.1, 1.1, 1.9)):
        block(p, -2.97, -2.86, 0.62, top, z0, z1, 'secondary', 0.04)
    # Two rafter pairs still stand over the west bay.
    for z in (-1.9, 0.0):
        rod(p, (-2.9, 3.05, z), (-1.9, 4.0, z * 0.5), 0.06, 'secondary', n=4)
        rod(p, (-0.95, 3.05, z), (-1.9, 4.0, z * 0.5), 0.06, 'secondary', n=4)
    # Corrugated sheets lean on the plinth and lie on the floor.
    for base, top_pt, w in (((0.6, 0.1, 1.55), (0.9, 1.6, 0.9), 1.1), ((1.8, 0.1, -1.2), (2.3, 0.3, 0.6), 1.0)):
        b, t = V(*base), V(*top_pt)
        across = (t - b).cross(Y).normalized() * (w / 2)
        if across.length < 1e-6:
            across = X * (w / 2)
        low = [b - across + across * (2 * k / 8) + (t - b).cross(across).normalized() * (0.04 * (k % 2)) for k in range(9)]
        high = [pt + (t - b) for pt in low]
        p.loft([low, high], 'metal', closed=False, toward=V(0, 1, 0.2), ao=-0.04)
    # Scorched hay and a fallen beam.
    p.lathe([(1.1, 0.1), (0.9, 0.55), (0.45, 0.85)], 6, 'accent', center=(-1.6, 0, -0.6), scale_z=0.7, cap_end=True,
            ao=-0.06)
    p.box((-1.4, 0.55, -0.4), (1.3, 0.05, 0.9), 'secondary', up=V(0.1, 1, 0.3).normalized(), ao=-0.1)
    rod(p, (-0.4, 0.12, 0.9), (2.2, 0.75, -0.1), 0.1, 'secondary', n=4)
    for i, (x, z) in enumerate(((1.0, 1.2), (2.4, -0.2), (-0.3, -1.4))):
        p.box((x, 0.18, z), (0.42, 0.16, 0.3), 'hair', taper=0.5, right=V(cos(i * 1.7), 0, sin(i * 1.7)), ao=0.04)


# ---- Interior sets ---------------------------------------------------------------------

def hexagon(p, center, radius, region, toward, ao=0.0, up=Y):
    side = up.cross(toward).normalized()
    pts = [center + (side * cos(a) + up * sin(a)) * radius for a in [k * pi / 3 + pi / 6 for k in range(6)]]
    patch(p, pts, region, toward, ao)


def legs(p, x0, x1, z0, z1, top, region, r=0.025):
    for x in (x0, x1):
        for z in (z0, z1):
            rod(p, (x, 0, z), (x, top, z), r, region, n=3, caps=False)


def hall_set(p):
    """A long-case clock, a plate dresser, a wall mirror and a gramophone on a console table."""
    # The long-case clock.
    block(p, -1.51, -0.99, 0, 0.3, 0, 0.32, 'primary', -0.04)
    block(p, -1.45, -1.05, 0.3, 1.35, 0.02, 0.28, 'primary')
    block(p, -1.5, -1.0, 1.35, 1.86, 0, 0.32, 'primary', 0.04)
    extrusion(p, [(-1.53, 1.86), (-0.97, 1.86), (-1.25, 2.06)], 0.0, 0.34, 'primary')
    hexagon(p, V(-1.25, 1.6, 0.323), 0.17, 'accent', Z, 0.1)
    for a, length in ((1.3, 0.12), (0.3, 0.09)):
        d = V(cos(a), sin(a), 0)
        patch(p, [V(-1.25, 1.6, 0.325) - d.cross(Z) * 0.008, V(-1.25, 1.6, 0.325) + d.cross(Z) * 0.008,
                  V(-1.25, 1.6, 0.325) + d * length + d.cross(Z) * 0.008, V(-1.25, 1.6, 0.325) + d * length - d.cross(Z) * 0.008],
              'eye', Z)
    patch(p, [V(-1.36, 0.55, 0.285), V(-1.14, 0.55, 0.285), V(-1.14, 1.15, 0.285), V(-1.36, 1.15, 0.285)], 'eye', Z, 0.08)
    p.lathe([(0.07, 0.62)], 6, 'skin', center=(-1.25, 0, 0.29), scale_z=0.15, cap_end=True, ao=0.1)
    # The dresser carries plates on its rack.
    block(p, -0.5, 0.8, 0, 0.86, 0, 0.48, 'secondary', -0.02)
    for x0, x1 in ((-0.44, 0.12), (0.18, 0.74)):
        patch(p, [V(x0, 0.08, 0.484), V(x1, 0.08, 0.484), V(x1, 0.62, 0.484), V(x0, 0.62, 0.484)], 'primary', Z, 0.04)
    block(p, -0.53, 0.83, 0.86, 0.9, 0, 0.52, 'secondary', 0.06)
    block(p, -0.5, 0.8, 0.9, 2.0, 0, 0.04, 'primary', -0.06)
    for x in (-0.5, 0.76):
        block(p, x - 0.005, x + 0.045, 0.9, 2.01, 0.003, 0.26, 'secondary')
    for y in (1.2, 1.55, 1.9):
        block(p, -0.46, 0.76, y - 0.015, y + 0.015, 0.04, 0.26, 'secondary', 0.04)
    block(p, -0.56, 0.86, 2.0, 2.08, 0, 0.3, 'secondary', 0.06)
    tilt = V(0, 0.97, -0.25).normalized()
    for k, x in enumerate((-0.3, 0.0, 0.3, 0.6)):
        for y in (1.2, 1.55):
            if (k + int(y * 10)) % 3 == 0:
                continue
            hexagon(p, V(x, y + 0.13, 0.08), 0.12, 'accent', V(0, 0.25, 0.97).normalized(), jitter(k, 0.05), up=tilt)
    for x in (-0.35, -0.1, 0.45):
        p.lathe([(0.05, 1.915), (0.06, 2.0), (0.04, 2.05)], 5, 'accent', center=(x, 0, 0.15), cap_end=True)
    # A narrow console table with a gramophone and a mirror above it.
    block(p, 0.92, 1.5, 0.72, 0.76, 0, 0.4, 'primary', 0.06)
    for x in (0.95, 1.43):
        block(p, x, x + 0.04, 0, 0.72, 0.04, 0.36, 'primary')
    block(p, 0.97, 1.45, 1.15, 2.0, 0, 0.04, 'primary', 0.04)
    patch(p, [V(1.02, 1.21, 0.044), V(1.4, 1.21, 0.044), V(1.4, 1.94, 0.044), V(1.02, 1.94, 0.044)], 'metal', Z, 0.2)
    block(p, 0.98, 1.28, 0.76, 0.9, 0.06, 0.36, 'primary', -0.02)
    p.prism(V(1.13, 0.9, 0.21), V(1.13, 0.915, 0.21), 0.13, 0.13, 8, 'eye', up=X, cap_start=False)
    rod(p, (1.25, 0.93, 0.08), (1.17, 0.93, 0.22), 0.01, 'metal', n=3, caps=False)
    with p.placed(Matrix.Translation(V(1.24, 0.92, 0.12)) @ Matrix.Rotation(0.6, 4, 'Z') @ Matrix.Rotation(0.6, 4, 'X')):
        p.lathe([(0.025, 0.0), (0.05, 0.2), (0.11, 0.34), (0.21, 0.41)], 8, 'skin', ao=0.06)
    # A rug lies in front.
    patch(p, [V(-0.9, 0.004, 0.7), V(0.9, 0.004, 0.7), V(0.9, 0.004, 1.6), V(-0.9, 0.004, 1.6)], 'hair', Y, -0.02)
    patch(p, [V(-0.78, 0.006, 0.8), V(0.78, 0.006, 0.8), V(0.78, 0.006, 1.5), V(-0.78, 0.006, 1.5)], 'accent', Y, -0.2)


def study_set(p):
    """A desk with a typewriter and a telephone, a chair, a wireless set and a wall map."""
    block(p, -1.22, 0.22, 0.73, 0.78, 0, 0.72, 'secondary', 0.06)
    block(p, -1.2, -0.78, 0, 0.73, 0.02, 0.7, 'secondary', -0.02)
    for y in (0.22, 0.47):
        patch(p, [V(-1.16, y, 0.704), V(-0.82, y, 0.704), V(-0.82, y + 0.2, 0.704), V(-1.16, y + 0.2, 0.704)], 'primary',
              Z, 0.04)
    block(p, 0.14, 0.2, 0, 0.73, 0.04, 0.68, 'secondary', -0.04)
    # The typewriter, its paper and a desk lamp.
    block(p, -0.66, -0.24, 0.78, 0.88, 0.3, 0.6, 'eye', 0.02)
    p.box((-0.45, 0.86, 0.6), (0.4, 0.03, 0.16), 'metal', up=V(0, 1, 0.5).normalized(), ao=0.06)
    p.prism(V(-0.66, 0.92, 0.36), V(-0.24, 0.92, 0.36), 0.04, 0.04, 5, 'eye', up=Y)
    patch(p, [V(-0.56, 0.93, 0.33), V(-0.34, 0.93, 0.33), V(-0.34, 1.18, 0.3), V(-0.56, 1.18, 0.3)], 'accent', Z, 0.1)
    block(p, -1.12, -0.96, 0.78, 0.8, 0.12, 0.28, 'metal')
    rod(p, (-1.04, 0.8, 0.2), (-0.96, 1.2, 0.3), 0.012, 'metal', n=3, caps=False)
    p.lathe([(0.03, 1.22), (0.12, 1.1)], 6, 'hair', center=(-0.92, 0, 0.36), cap_start=True, ao=0.04)
    block(p, -0.05, 0.12, 0.78, 0.86, 0.15, 0.35, 'eye', 0.04)
    p.box((0.03, 0.9, 0.25), (0.06, 0.05, 0.22), 'eye', ao=0.06)
    # The chair is pulled out.
    block(p, -0.68, -0.24, 0.44, 0.49, 0.82, 1.26, 'secondary', 0.04)
    block(p, -0.67, -0.25, 0.49, 0.92, 1.22, 1.26, 'secondary', -0.02)
    legs(p, -0.64, -0.28, 0.86, 1.22, 0.44, 'secondary')
    # The wireless set sits on a cabinet. A shelf of files hangs above it.
    block(p, 0.55, 1.2, 0, 0.78, 0, 0.44, 'primary', -0.04)
    block(p, 0.62, 1.14, 0.78, 1.12, 0.04, 0.36, 'primary', 0.06)
    patch(p, [V(0.66, 0.84, 0.364), V(0.86, 0.84, 0.364), V(0.86, 1.06, 0.364), V(0.66, 1.06, 0.364)], 'eye', Z, 0.06)
    hexagon(p, V(1.0, 0.98, 0.362), 0.07, 'accent', Z, 0.12)
    block(p, 0.5, 1.3, 1.5, 1.53, 0, 0.26, 'secondary', 0.06)
    for i, x in enumerate((0.58, 0.7, 0.82, 0.98)):
        block(p, x, x + 0.1, 1.53, 1.8 + 0.03 * (i % 2), 0.02, 0.24, ('skin', 'accent', 'skin', 'hair')[i], 0.04)
    # The wall map has land, water and pinned marks.
    patch(p, [V(-1.15, 1.2, 0.01), V(0.25, 1.2, 0.01), V(0.25, 2.05, 0.01), V(-1.15, 2.05, 0.01)], 'accent', Z, 0.04)
    patch(p, [V(-1.08, 1.27, 0.012), V(-0.35, 1.27, 0.012), V(-0.2, 1.8, 0.012), V(-1.0, 1.98, 0.012)], 'hair', Z, 0.04)
    patch(p, [V(-0.1, 1.4, 0.012), V(0.18, 1.3, 0.012), V(0.18, 1.7, 0.012), V(-0.05, 1.62, 0.012)], 'hair', Z, -0.02)
    for x, y in ((-0.7, 1.6), (-0.45, 1.45), (0.05, 1.5)):
        patch(p, [V(x, y, 0.014), V(x + 0.05, y, 0.014), V(x + 0.05, y + 0.05, 0.014), V(x, y + 0.05, 0.014)], 'skin', Z,
              0.1)


def signals_set(p):
    """A crate table with a field radio, a telephone and a lamp, a map board on an easel and a unit banner."""
    block(p, -0.6, 0.6, 0, 0.72, 0.15, 0.75, 'secondary', 0.02)
    for y in (0.24, 0.48):
        patch(p, [V(-0.6, y, 0.754), V(0.6, y, 0.754), V(0.6, y + 0.02, 0.754), V(-0.6, y + 0.02, 0.754)], 'eye', Z, 0.1)
    block(p, -0.5, -0.04, 0.72, 1.04, 0.28, 0.6, 'hair', 0.02)
    patch(p, [V(-0.46, 0.76, 0.604), V(-0.08, 0.76, 0.604), V(-0.08, 1.0, 0.604), V(-0.46, 1.0, 0.604)], 'eye', Z, 0.06)
    # The dials stand 4 mm proud of the dial plate.
    for x in (-0.38, -0.26, -0.14):
        hexagon(p, V(x, 0.9, 0.608), 0.03, 'metal', Z, 0.1)
    rod(p, (-0.1, 1.04, 0.32), (-0.02, 2.05, 0.3), 0.008, 'metal', n=3, caps=False)
    block(p, 0.12, 0.34, 0.72, 0.86, 0.36, 0.6, 'primary', 0.04)
    p.box((0.23, 0.9, 0.48), (0.24, 0.05, 0.06), 'eye', ao=0.06)
    p.lathe([(0.07, 0.72), (0.07, 0.76), (0.06, 0.78), (0.06, 0.94), (0.03, 1.0)], 6, 'accent', center=(0.46, 0, 0.3),
            cap_start=True, cap_end=True, ao=0.2)
    # The map board leans back on its easel.
    for a, b in (((0.05, 0, 0.12), (0.2, 1.75, 0.02)), ((0.75, 0, 0.12), (0.6, 1.75, 0.02)), ((0.4, 0, -0.35), (0.4, 1.7, 0.0))):
        rod(p, a, b, 0.02, 'secondary', n=3, caps=False)
    up = V(0, 1, 0.06).normalized()
    p.box((0.4, 1.32, 0.1), (0.9, 0.7, 0.03), 'skin', up=up, ao=0.04)
    # Each pin sits 3 mm in front of the last, so overlapping pins never share a plane.
    for i, (x, y, w, h, region) in enumerate(((0.15, 1.1, 0.3, 0.2, 'hair'), (0.48, 1.4, 0.28, 0.08, 'accent'),
                                              (0.32, 1.52, 0.06, 0.1, 'accent'), (0.62, 1.15, 0.12, 0.3, 'eye'))):
        c = V(x + w / 2, y + h / 2, 0.118 + 0.003 * i)
        patch(p, [c + V(-w / 2, -h / 2, 0), c + V(w / 2, -h / 2, 0), c + V(w / 2, h / 2, 0), c + V(-w / 2, h / 2, 0)],
              region, Z, 0.06)
    # The banner hangs from a staff.
    rod(p, (-0.82, 0, 0.1), (-0.82, 2.25, 0.1), 0.025, 'secondary', n=4)
    p.box((-1.12, 1.72, 0.1), (0.56, 0.86, 0.012), 'accent', ao=-0.04)
    p.box((-1.12, 1.78, 0.1), (0.3, 0.3, 0.02), 'skin', ao=0.06)
    p.box((-1.12, 2.17, 0.1), (0.66, 0.03, 0.03), 'metal')
    for i, (x, z) in enumerate(((-0.4, 1.05), (-0.05, 1.1))):
        block(p, x - 0.2, x + 0.2, 0, 0.26 + 0.04 * i, z - 0.14, z + 0.14, 'hair', jitter(i, 0.06))


def dugout_dress(p):
    """Dressing for the timbered dugout, in the dugout's own coordinates (floor at Y = .24, room behind Z = 0).

    Place it with the dugout's position and rotation. It adds a wireless and a gramophone on the map table,
    a chair, a stove and a unit banner on the back wall.
    """
    block(p, 1.08, 1.5, 0.84, 1.12, -2.55, -2.27, 'hair', 0.02)
    # The wireless panel stands 4 mm proud of the case.
    quad(p, [V(1.076, 0.88, -2.5), V(1.076, 0.88, -2.32), V(1.076, 1.08, -2.32), V(1.076, 1.08, -2.5)], 'eye', V(1.3, 1.0, -2.4),
         0.06)
    rod(p, (1.45, 1.12, -2.5), (1.5, 2.2, -2.55), 0.008, 'metal', n=3, caps=False)
    block(p, 1.12, 1.42, 0.84, 0.96, -1.78, -1.48, 'primary', -0.02)
    p.prism(V(1.27, 0.96, -1.63), V(1.27, 0.975, -1.63), 0.12, 0.12, 8, 'eye', up=X, cap_start=False)
    with p.placed(Matrix.Translation(V(1.36, 0.98, -1.74)) @ Matrix.Rotation(1.0, 4, 'Z') @ Matrix.Rotation(-0.3, 4, 'X')):
        p.lathe([(0.025, 0.0), (0.05, 0.2), (0.11, 0.33), (0.2, 0.4)], 8, 'skin', ao=0.06)
    # A chair is pushed back from the table.
    block(p, 0.42, 0.84, 0.66, 0.7, -2.15, -1.75, 'secondary', 0.04)
    block(p, 0.42, 0.46, 0.7, 1.12, -2.15, -1.75, 'secondary', -0.02)
    for x in (0.45, 0.81):
        for z in (-2.12, -1.78):
            rod(p, (x, 0.24, z), (x, 0.66, z), 0.02, 'secondary', n=3, caps=False)
    # A cast-iron stove warms the back-left corner, well clear of the doorway camera. Its flue runs through the roof.
    p.lathe([(0.17, 0.24), (0.19, 0.3), (0.19, 0.7), (0.14, 0.76)], 6, 'eye', center=(-0.78, 0, -2.35), cap_end=True,
            ao=-0.04)
    quad(p, [V(-0.88, 0.36, -2.17), V(-0.68, 0.36, -2.17), V(-0.68, 0.52, -2.17), V(-0.88, 0.52, -2.17)], 'accent',
         V(-0.78, 0.45, -2.35), 0.3)
    rod(p, (-0.78, 0.76, -2.35), (-0.78, 2.45, -2.35), 0.05, 'eye', n=4, caps=False)
    p.lathe([(0.07, 0.76), (0.08, 0.86), (0.04, 0.9)], 5, 'metal', center=(-0.70, 0, -2.30), cap_end=True)
    # A unit banner hangs on the back wall.
    p.box((1.3, 1.62, -2.77), (0.56, 0.78, 0.012), 'accent', ao=-0.04)
    p.box((1.3, 1.66, -2.762), (0.26, 0.26, 0.012), 'skin', ao=0.08)
    p.box((1.3, 2.03, -2.77), (0.68, 0.03, 0.03), 'metal')


def kitchen_set(p):
    """A range stove with a flue and kettle, a stone sink, shelves of tins and a laid table."""
    block(p, -1.3, -0.4, 0, 0.84, 0, 0.6, 'eye', -0.02)
    for x0, x1 in ((-1.24, -0.88), (-0.82, -0.46)):
        patch(p, [V(x0, 0.12, 0.604), V(x1, 0.12, 0.604), V(x1, 0.52, 0.604), V(x0, 0.52, 0.604)], 'metal', Z, 0.04)
    block(p, -1.34, -0.36, 0.84, 0.88, 0, 0.64, 'metal', 0.06)
    block(p, -1.3, -0.4, 0.88, 1.15, 0, 0.08, 'eye')
    rod(p, (-0.85, 1.15, 0.05), (-0.85, 2.7, 0.05), 0.07, 'eye', n=5, caps=False)
    block(p, -1.45, -0.25, 1.48, 1.52, 0, 0.22, 'secondary', 0.06)
    p.lathe([(0.11, 0.88), (0.12, 1.0), (0.07, 1.06), (0.03, 1.1)], 6, 'metal', center=(-1.05, 0, 0.35), cap_end=True, ao=0.04)
    p.prism(V(-0.65, 0.92, 0.32), V(-0.4, 0.92, 0.44), 0.02, 0.02, 3, 'eye')
    for i, x in enumerate((-1.3, -1.05, -0.6)):
        p.lathe([(0.05, 1.52), (0.05, 1.64)], 5, ('accent', 'skin', 'metal')[i], center=(x, 0, 0.1), cap_end=True)
    # The sink stands on a brick plinth under a shelf of tins.
    block(p, -0.2, 0.6, 0, 0.62, 0.04, 0.48, 'primary', -0.04)
    block(p, -0.25, 0.65, 0.62, 0.84, 0, 0.52, 'skin', 0.04)
    block(p, -0.17, 0.57, 0.8, 0.846, 0.07, 0.45, 'eye', -0.2)
    rod(p, (0.2, 0.84, 0.04), (0.2, 1.05, 0.04), 0.015, 'metal', n=3, caps=False)
    p.box((0.2, 1.03, 0.12), (0.03, 0.03, 0.18), 'metal')
    block(p, -0.3, 0.7, 1.4, 1.43, 0, 0.24, 'secondary', 0.06)
    for i, x in enumerate((-0.2, -0.05, 0.1, 0.3, 0.5)):
        h = 0.14 + 0.04 * (i % 2)
        block(p, x - 0.05, x + 0.05, 1.43, 1.43 + h, 0.04, 0.16, ('hair', 'accent', 'hair', 'skin', 'metal')[i], 0.04)
    # A table laid with a check cloth and a bowl.
    block(p, 0.75, 1.65, 0.72, 0.76, 0.6, 1.3, 'secondary', 0.04)
    patch(p, [V(0.85, 0.762, 0.7), V(1.55, 0.762, 0.7), V(1.55, 0.762, 1.2), V(0.85, 0.762, 1.2)], 'accent', Y, -0.02)
    legs(p, 0.8, 1.6, 0.65, 1.25, 0.72, 'secondary')
    p.lathe([(0.04, 0.762), (0.12, 0.84)], 6, 'skin', center=(1.2, 0, 0.95), cap_start=True)
    # A clothes horse dries towels by the stove.
    for x in (0.95, 1.55):
        rod(p, (x, 0, 0.12), (x, 1.3, 0.12), 0.02, 'secondary', n=3, caps=False)
    for i, (y, region) in enumerate(((1.25, 'skin'), (0.85, 'hair'))):
        rod(p, (0.95, y, 0.12), (1.55, y, 0.12), 0.015, 'secondary', n=3, caps=False)
        # The lower cloth hangs 8 mm in front, where the two cloths overlap.
        p.box((1.25, y - 0.24, 0.13 + 0.008 * i), (0.5 - 0.01 * i, 0.48, 0.012), region, ao=-0.04)


def church_chancel(p):
    """Stained glass for the east lancets, a dossal, choir stalls, banners and standing candles.

    Place it at the nave origin, on the nave floor. The glass fills the triple east window.
    """
    for k, (x, top) in enumerate(((-0.9, 3.5), (0, 4.0), (0.9, 3.5))):
        half, z = 0.27, -5.66
        bands = [1.52, 1.52 + (top - 1.52) * 0.33, 1.52 + (top - 1.52) * 0.66, top]
        for b, (y0, y1) in enumerate(zip(bands, bands[1:])):
            region = ('accent', 'eye', 'skin', 'accent', 'eye')[(b + k) % 5]
            patch(p, [V(x - half, y0, z), V(x + half, y0, z), V(x + half, y1, z), V(x - half, y1, z)], region, Z, 0.08)
            patch(p, [V(x - 0.02, y0, z + 0.005), V(x + 0.02, y0, z + 0.005), V(x + 0.02, y1, z + 0.005),
                      V(x - 0.02, y1, z + 0.005)], 'primary', Z, -0.1)
        patch(p, [V(x - half, top, z), V(x + half, top, z), V(x, top + half * 1.25, z)], 'hair', Z, 0.1)
    # A dossal hangs behind the altar. A cross and candles stand on it.
    p.box((0, 0.75, -5.66), (2.4, 1.42, 0.03), 'accent', ao=-0.06)
    block(p, -1.22, 1.22, 1.46, 1.52, -5.69, -5.6, 'skin', 0.06)
    block(p, -0.03, 0.03, 1.04, 1.5, -5.4, -5.34, 'skin', 0.12)
    block(p, -0.14, 0.14, 1.32, 1.37, -5.4, -5.34, 'skin', 0.12)
    for x in (-1.6, 1.6):
        rod(p, (x, 0.08, -5.0), (x, 1.35, -5.0), 0.03, 'metal', n=4)
        p.lathe([(0.12, 0.08), (0.04, 0.16)], 6, 'metal', center=(x, 0, -5.0), cap_start=True)
        p.lathe([(0.03, 1.35), (0.03, 1.6)], 5, 'secondary', center=(x, 0, -5.0), cap_end=True, ao=0.2)
    # Choir stalls face across the chancel.
    for side in (-1, 1):
        x0, x1 = sorted((side * 2.2, side * 2.8))
        block(p, x0, x1, 0.18, 0.62, -5.4, -3.8, 'primary', 0.02)
        bx0, bx1 = sorted((side * 2.8, side * 2.88))
        block(p, bx0, bx1, 0.18, 1.3, -5.4, -3.8, 'primary', -0.04)
        fx0, fx1 = sorted((side * 1.7, side * 1.78))
        block(p, fx0, fx1, 0.18, 1.02, -5.3, -3.9, 'primary', 0.04)
        # Banners hang on staves by the chancel arch.
        x = side * 2.6
        rod(p, (x, 0.18, -3.3), (x, 3.2, -3.3), 0.03, 'secondary', n=4)
        p.box((x - side * 0.02, 2.45, -3.3 + 0.35), (0.02, 1.2, 0.62), ('hair', 'eye')[side > 0], ao=-0.04)
        p.box((x - side * 0.03, 2.5, -3.3 + 0.35), (0.02, 0.34, 0.3), 'skin', ao=0.1)
        # Memorial tablets on the side walls.
        quad(p, [V(side * 2.89, 1.6, -1.0), V(side * 2.89, 1.6, -0.3), V(side * 2.89, 2.1, -0.3), V(side * 2.89, 2.1, -1.0)],
             'secondary', V(0, 1.8, -0.65), 0.06)
    # A hymn board. The board moves 5 mm back, so the number cards stand 6 mm proud and the prop depth stays the same.
    block(p, 2.4, 2.88, 1.5, 2.3, 0.895, 0.955, 'primary', 0.02)
    for y in (1.65, 1.85, 2.05):
        patch(p, [V(2.45, y, 0.961), V(2.83, y, 0.961), V(2.83, y + 0.12, 0.961), V(2.45, y + 0.12, 0.961)], 'secondary', Z,
              0.1)


def laundry_line(p):
    """Washing on a sagging line between two T-posts, with a prop and a basket."""
    for x in (-2.1, 2.1):
        rod(p, (x, 0, 0), (x, 2.05, 0), 0.05, 'secondary', n=4)
        rod(p, (x, 1.95, -0.35), (x, 1.95, 0.35), 0.035, 'secondary', n=3)
    for z in (-0.3, 0.3):
        rod(p, (-2.1, 1.93, z), (0, 1.78, z), 0.008, 'metal', n=3, caps=False)
        rod(p, (0, 1.78, z), (2.1, 1.93, z), 0.008, 'metal', n=3, caps=False)
    rod(p, (0.2, 0, 0.8), (0.1, 1.82, 0.3), 0.03, 'secondary', n=3)
    items = [(-1.45, -0.3, 0.95, 1.05, 'skin'), (-0.5, -0.3, 0.5, 0.62, 'hair'), (0.6, -0.3, 0.75, 0.6, 'accent'),
             (-1.2, 0.3, 0.42, 0.75, 'primary'), (-0.65, 0.3, 0.42, 0.75, 'primary'), (0.9, 0.3, 1.1, 0.9, 'skin'),
             (1.75, 0.3, 0.3, 0.42, 'hair')]
    for i, (x, z, w, h, region) in enumerate(items):
        sag = 1.78 + 0.15 * abs(x) / 2.1
        p.box((x, sag - h / 2, z), (w, h, 0.012), region, right=V(1, 0, 0.12 * jitter(i, 1)).normalized(),
              up=V(0, 1, 0.08 * jitter(i + 5, 1)).normalized(), ao=jitter(i + 2, 0.06))
    p.box((1.3, 0.16, 1.0), (0.6, 0.32, 0.42), 'secondary', taper=(1.15, 1.15), ao=-0.04)
    p.box((1.3, 0.34, 1.0), (0.56, 0.06, 0.38), 'skin', ao=0.06)


# ---- Horizon strips --------------------------------------------------------------------

def downs_crest(x):
    """A crest height that repeats every 24 m, so strips tile without a seam."""
    w = 2 * pi / 24
    return 4.2 + 1.1 * sin(w * x + 0.4) + 0.5 * sin(2 * w * x + 1.3) + 0.3 * sin(3 * w * x + 2.2)


DOWNS = ((3.0, 0.0), (1.6, 0.3), (-0.4, 0.72), (-2.4, 1.0), (-3.0, 0.92))


def horizon_downs(p):
    """Rolling downs with hedged fields, copses and a farmstead. They face +Z."""
    xs = [-12 + 2 * i for i in range(13)]
    rings = [[V(x, f * downs_crest(x), z) for x in xs] for z, f in DOWNS]
    p.loft(rings, 'hair', closed=False, toward=V(0, 1, 0.5), band_regions=['hair', 'primary', 'skin', 'hair'],
           band_ao=[0.04, 0.0, 0.02, -0.06])

    def ground(x, z, lift=0.05):
        for (za, fa), (zb, fb) in zip(DOWNS, DOWNS[1:]):
            if zb <= z <= za:
                f = fa + (fb - fa) * (z - za) / (zb - za)
                return V(x, f * downs_crest(x) + lift, z)
        raise ValueError(z)

    # Hedgerows follow the ridge. Each span bends at every 2 m loft column, so its foot stays on the ground.
    for z in (0.6, -1.5):
        for x0, x1 in ((-11.5, -3.0), (-1.0, 6.5), (8.0, 11.5)):
            stops = [x0] + [x for x in xs if x0 < x < x1] + [x1]
            foot = [ground(x, z, -0.12) for x in stops]
            crest = [ground(x, z, 0.45) + V(0, 0, 0.1) for x in stops]
            p.loft([foot, crest], 'secondary', closed=False, toward=V(0, 0.3, 1), ao=-0.04)
    for i, (x, z, s) in enumerate(((-9.5, -1.2, 1.0), (-8.6, -1.9, 1.2), (-7.6, -1.4, 0.9), (2.5, -2.0, 1.1),
                                   (3.4, -1.6, 1.3), (4.4, -2.2, 1.0), (9.8, 0.9, 0.8), (-3.6, 1.5, 0.7))):
        g = ground(x, z, -0.2)
        p.lathe([(0.9 * s, g.y)], 5, 'secondary', center=(x, 0, z), cap_start=True, tip_end=V(x, g.y + 2.4 * s, z),
                ao=jitter(i, 0.06))
    g = ground(6.5, 0.0, -0.1)
    block(p, 5.7, 7.3, g.y, g.y + 1.1, -0.4, 0.4, 'accent', 0.04)
    extrusion(p, [(5.6, g.y + 1.1), (7.4, g.y + 1.1), (6.5, g.y + 1.8)], -0.5, 0.5, 'metal')


def horizon_town(p):
    """A distant town edge: roofs, chimneys, a spire and trees. It faces +Z."""
    patch(p, [V(-12, 0.02, 0.6), V(12, 0.02, 0.6), V(12, 0.02, 2.4), V(-12, 0.02, 2.4)], 'hair', Y, -0.04)
    heights = (5.2, 6.8, 5.8, 7.6, 6.2, 5.0, 7.0, 6.0)
    for i, h in enumerate(heights):
        x0 = -11.6 + i * 2.95
        x1 = x0 + 2.7 + 0.2 * (i % 2)
        z0 = -1.2 + 0.35 * (i % 3)
        p.box(((x0 + x1) / 2, h / 2, z0 + 0.9), (x1 - x0, h, 1.8), ('skin', 'primary', 'secondary')[i % 3],
              cap_start=False, ao=jitter(i, 0.05))
        if i % 2:
            extrusion(p, [(x0 - 0.1, h), (x1 + 0.1, h), ((x0 + x1) / 2, h + 1.5)], z0 - 0.1, z0 + 1.9, 'metal')
        else:
            p.box(((x0 + x1) / 2, h + 0.6, z0 + 0.9), (x1 - x0 + 0.2, 1.2, 1.9), 'metal', taper=(1.0, 0.1), cap_start=False)
        for k in range(2):
            wx = x0 + 0.5 + k * 1.2
            patch(p, [V(wx, h - 1.8, z0 + 1.805), V(wx + 0.5, h - 1.8, z0 + 1.805), V(wx + 0.5, h - 1.1, z0 + 1.805),
                      V(wx, h - 1.1, z0 + 1.805)], 'eye', Z, 0.04)
        p.box((x1 - 0.5, h + 1.2, z0 + 0.6), (0.4, 1.0, 0.4), 'secondary', cap_start=False)
    block(p, 3.6, 5.0, 0, 9.0, -2.2, -0.8, 'skin', -0.02)
    p.lathe([(1.0, 9.0)], 4, 'metal', center=(4.3, 0, -1.5), phase=pi / 4, cap_start=True, tip_end=V(4.3, 13.0, -1.5))
    for i, (x, z, s) in enumerate(((-11.0, 1.2, 1.0), (-5.2, 1.4, 1.2), (0.6, 1.0, 0.9), (7.8, 1.3, 1.1), (11.2, 1.1, 0.9))):
        rod(p, (x, 0, z), (x, 1.6 * s, z), 0.15, 'secondary', n=4)
        p.lathe([(1.4 * s, 1.3 * s), (1.1 * s, 2.9 * s)], 6, 'hair', center=(x, 0, z), cap_start=True,
                tip_end=V(x, 3.8 * s, z), ao=jitter(i, 0.06))


def horizon_hedge(p):
    """A low hedge bank with standard oaks for the near board edges. It faces +Z."""
    p.box((0, 0.2, 0), (24, 0.4, 1.6), 'hair', taper=(1.0, 0.55), ao=-0.02)
    for k, x in enumerate((-8, 0, 8)):
        p.box((x, 0.75, 0.0), (7.9, 0.9, 0.9), 'primary', taper=(0.98, 0.62), right=V(1, 0, 0.02 * jitter(k, 1)),
              ao=jitter(k, 0.06))
    for i, (x, s) in enumerate(((-9.5, 1.0), (-2.6, 1.25), (4.2, 0.9), (10.4, 1.1))):
        rod(p, (x, 0.3, 0.1), (x, 2.0 * s, 0.1), 0.18 * s, 'secondary', n=5)
        p.lathe([(0.8 * s, 1.7 * s), (1.6 * s, 2.4 * s), (1.3 * s, 3.4 * s)], 6, 'hair', center=(x, 0, 0.1),
                cap_start=True, tip_end=V(x, 3.9 * s, 0.1), ao=jitter(i + 4, 0.06))


# ---- 2 m lanes ----------------------------------------------------------------------------

def lane_short(p, tee=False):
    """A 2 m dirt lane tile with wandering ruts. The tee opens to +X."""
    h = 0.123
    # The lane bed stops at the verges, so its ends share no face with them.
    block(p, -0.68, 1 if tee else 0.68, 0, h, -1, 1, 'skin', -0.04)
    p.box((-0.84, 0.072, 0), (0.32, 0.144, 2.0), 'hair')
    if tee:
        for z in (-0.84, 0.84):
            p.box((0.84, 0.072, z), (0.32, 0.144, 0.32), 'hair')
    else:
        p.box((0.84, 0.072, 0), (0.32, 0.144, 2.0), 'hair')
    y = h + 0.003
    for k, x in enumerate((-0.36, 0.36)):
        mid = x + wob(k + (7 if tee else 0), 0.05)
        patch(p, [V(x - 0.1, y, -1), V(x + 0.1, y, -1), V(mid + 0.1, y, 0), V(mid - 0.1, y, 0)], 'secondary', Y, -0.06)
        if tee and x > 0:
            patch(p, [V(mid - 0.1, y, 0), V(mid + 0.1, y, 0), V(1.0, y, 0.26), V(1.0, y, 0.46)], 'secondary', Y, -0.06)
            patch(p, [V(mid - 0.1, y, 0), V(1.0, y, -0.46), V(1.0, y, -0.26), V(mid + 0.1, y, 0)], 'secondary', Y, -0.06)
        patch(p, [V(mid - 0.1, y, 0), V(mid + 0.1, y, 0), V(x + 0.1, y, 1), V(x - 0.1, y, 1)], 'secondary', Y, -0.08)
    for z0, z1 in ((-0.8, -0.35), (0.25, 0.7)):
        if tee and z0 > 0:
            continue
        patch(p, [V(-0.08, y, z0), V(0.06, y, z0 + 0.05), V(0.09, y, z1), V(-0.05, y, z1 - 0.04)], 'hair', Y, -0.04)
    hexagon(p, V(0.36, y + 0.002, 0.55), 0.14, 'eye', Y, 0.06, up=Z)


# ---- Registration -------------------------------------------------------------------------

ENVIRONMENT_PROPS = [
    entry('trench_zigzag', 'Zig-Zag Traverse Trench', trench_zigzag),
    entry('trench_bend', 'Curved Trench Bend', trench_bend),
    entry('destroyer', 'Escort Destroyer', destroyer),
    entry('grey_tank', 'Grey Mottled Medium Tank', grey_tank),
    entry('grey_fighter', 'Grey Inline Fighter', grey_fighter),
    entry('car_wreck', 'Burnt-Out Saloon Wreck', car_wreck),
    entry('roof_collapsed', 'Fallen-In Slate Roof', roof_collapsed),
    entry('floor_ruined', 'Shell-Holed Upper Floor', floor_ruined),
    entry('barn_ruined', 'Burnt Timber Barn', barn_ruined),
    entry('hall_set', 'Clock, Dresser and Gramophone', hall_set),
    entry('study_set', 'Typewriter Desk and Wireless', study_set),
    entry('signals_set', 'Field Signals Table and Map Board', signals_set),
    entry('kitchen_set', 'Range Stove and Scullery', kitchen_set),
    entry('dugout_dress', 'Dugout Wireless, Stove and Banner', dugout_dress),
    entry('church_chancel', 'Chancel Glass, Stalls and Banners', church_chancel),
    entry('laundry_line', 'Washing Line', laundry_line),
    entry('horizon_downs', 'Downland Horizon Strip', horizon_downs),
    entry('horizon_town', 'Distant Town Horizon Strip', horizon_town),
    entry('horizon_hedge', 'Hedge Bank Horizon Strip', horizon_hedge),
    entry('lane_short', 'Short Rutted Lane', lane_short),
    entry('lane_short_tee', 'Short Rutted Lane Junction', lane_short, True),
]
