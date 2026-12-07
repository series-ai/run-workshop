"""Fictional town, strand, gallery and orchard scenery. Use glTF metres."""

from itertools import pairwise
from math import cos, pi, sin

from polykit import V
from props_environment_ww2 import block, entry, lining, section
from props_environment_ww2_finish import extrusion, solid
from props_environment_ww2_front import brick_chunks, jitter


def sash(p, x, y, z, width, height):
    # The bars stop 1 cm inside the glass edges, so their ends never share the glass end planes.
    p.box((x, y, z), (width, height, 0.12), 'eye')
    p.box((x, y, z), (0.07, height - 0.02, 0.15), 'accent')
    p.box((x, y + 0.14 * height, z), (width - 0.02, 0.07, 0.15), 'accent')
    p.box((x, y - height / 2, z), (width + 0.16, 0.10, 0.22), 'skin')


def town_wall(p, broken):
    # Place the two fronts at Z = +/-1.88. Fit the roof at Y = 5.4.
    for side in (-1, 1):
        x = side * 2
        # The end faces stop 1.5 cm short of X = +/-3, inside the party wall, so they never share its outer plane.
        bay_x, bay_w = side * 1.9925, 1.985
        height = 2.14 if broken and side == 1 else 5.4
        p.box((bay_x, height / 2, 0), (bay_w, height, 0.22), 'skin')
        # The plinth and the string course stop 1.5 cm short of both wall ends, clear of the end planes.
        p.box((bay_x, 0.25, 0), (bay_w - 0.03, 0.5, 0.24), 'secondary')
        sash(p, x, 1.43, 0.10, 1.22, 0.97)
        if height > 3:
            sash(p, x, 3.96, 0.10, 1.15, 1.28)
            p.box((bay_x, 2.86, 0), (bay_w - 0.03, 0.16, 0.28), 'secondary')
    if broken:
        for i, height in enumerate((3.76, 3.29, 2.98, 2.71)):
            block(p, -1 + 0.22 * i, -0.78 + 0.22 * i, 2.46, height, -0.10, 0.10, 'secondary')
        for i, height in enumerate((2.30, 2.53, 2.77, 3.02)):
            block(p, 1.34 + 0.40 * i, 1.74 + 0.40 * i, 2.14, height, -0.10, 0.10, 'secondary')
    else:
        block(p, -1, 1, 2.46, 5.4, -0.11, 0.11, 'skin')
        sash(p, 0, 3.96, 0.10, 1.15, 1.28)
        block(p, -1.08, 1.08, 2.45, 2.68, -0.14, 0.14, 'accent')


def town_floor(p, broken):
    # A missing strip of boards leaves the ends of the joists visible. Stop 1.5 cm inside X = +/-3 so nothing
    # clips coplanarly through the outer face of an adjacent party wall.
    for i in range(10):
        x0 = max(-2.985, -3 + 0.60 * i)
        x1 = min(2.985, -3 + 0.60 * i + 0.599)
        end = (2, 2, 2, 1.86, 1.32, 0.74, -0.32, -0.88, -0.62, -0.24)[i] if broken else 2
        block(p, x0, x1, 0.10, 0.18, -2, end, 'primary', 0.055 * (i % 3))
    for i, z in enumerate((-1.85, -0.65, 0.65, 1.85)):
        block(p, -2.985, (2.985, 2.985, 1.63, -0.26)[i] if broken else 2.985, 0, 0.10, z - 0.08, z + 0.08, 'secondary')


def town_roof(p, broken):
    # The stepped cut crosses the front pitch. The chimney stays on the rear pitch.
    for i in range(6):
        x = -3 + i
        for side in (-1, 1):
            end = (2, 2, 1.46, 0.77, 0.31, 0.55)[i] if broken and side == 1 else 2
            section(
                p,
                x,
                x + 1,
                [(0, 1.44), (side * end, 1.44 - 0.72 * end), (side * end, 1.60 - 0.72 * end), (0, 1.60)],
                'metal',
                (i % 3) * 0.04,
            )
            # A pale ceiling under the slope keeps the attic from reading black through a broken front.
            y0, y1 = 1.425, 1.425 - 0.72 * end
            p.face([p.vert(V(x + 0.005, y0, 0)), p.vert(V(x + 0.995, y0, 0)), p.vert(V(x + 0.995, y1, side * end)),
                    p.vert(V(x + 0.005, y1, side * end))], 'skin', toward=V(0, -1, 0), ao=0.28)
            if end < 2:
                section(p, x + 0.2, x + 0.32, [(0, 1.41), (1.93, 0.02), (1.93, 0.14), (0, 1.53)], 'secondary')
    for x in (-2.45, -1.98):
        block(p, x - 0.15, x + 0.15, 1.83, 2.34, -0.79, -0.48, 'accent')
    block(p, -2.72, -1.72, 0.95, 1.91, -0.96, -0.31, 'secondary')
    block(p, -2.80, -1.64, 1.84, 2.0, -1.02, -0.25, 'skin')
    for side in (-1, 1):
        section(p, -3, -2.88, [(0, 0), (side * 2, 0), (0, 1.44)], 'skin')
        if not broken:
            section(p, 2.88, 3, [(0, 0), (side * 2, 0), (0, 1.44)], 'skin')
    if not broken:
        section(p, 0.48, 1.63, [(0.48, 1.12), (1.51, 0.48), (1.51, 1.49), (0.48, 1.49)], 'skin')
        sash(p, 1.055, 1.14, 1.52, 0.87, 0.54)
        section(p, 0.36, 1.75, [(0.38, 1.49), (1.66, 1.49), (1.66, 1.60), (0.38, 1.83)], 'metal')


def party_wall(p, broken):
    for i, height in enumerate((5.4, 5.4, 3.88, 3.12, 2.36, 1.38, 0.94, 0.64) if broken else (5.4,) * 8):
        z = -1.77 + 0.4425 * i
        block(p, -0.11, 0.11, 0, height, z, z + 0.4425, 'skin')
        if broken:
            # The broken head is 5 mm narrower than its pier and 1 cm higher, so no face is shared.
            block(p, -0.12, 0.12, height - 0.17, height + 0.01, z + 0.005, z + 0.4375, 'secondary')


def fallen_bricks(p):
    solid(
        p,
        [(-1.4, -0.42), (-0.62, -0.69), (0.88, -0.42), (1.38, 0.18), (0.42, 0.64), (-1.1, 0.44)],
        0,
        0.07,
        'metal',
    )
    for i, (x, z, h) in enumerate(
        [
            (-1, -0.19, 0.18),
            (-0.57, 0, 0.36),
            (-0.33, -0.32, 0.23),
            (0.06, 0.18, 0.42),
            (0.46, -0.19, 0.31),
            (0.82, 0.04, 0.19),
            (0.42, 0.38, 0.18),
        ]
    ):
        p.box(
            (x, 0.07 + h / 2, z),
            (0.51, h, 0.29),
            'secondary' if i % 3 else 'skin',
            right=V(cos(i), 0, sin(i)),
            taper=0.84,
        )
    # Loose brickwork and a split render slab lie beyond the main fall.
    brick_chunks(p, 57, [(-1.25 + 0.42 * i, 0.04, 0.5 * jitter(i * 7, 1.0), 0.22 + 0.04 * (i % 3)) for i in range(7)])
    p.box((-0.2, 0.2, 0.45), (0.8, 0.05, 0.4), 'skin', right=V(0.9, 0.3, 0.3).normalized(), ao=0.08)


def tide_edge(p, pools):
    # Fit the wet sand at Z = -3 and open water at Z = 3. Both lips are 0.07 m high.
    rows = []
    for x, warp in [(-3, 0), (-1.87, 0.47), (-0.40, -0.46), (1.24, 0.27), (3, 0)]:
        rows.append(
            [
                V(x, y, z + w * warp)
                for z, y, w in [
                    (-3, 0.07, 0),
                    (-1.45, 0.092, 1),
                    (-1.14, 0.14, 1),
                    (-0.30, 0.18, 1),
                    (0.23, 0.105, 1),
                    (0.59, 0.079, 1),
                    (3, 0.07, 0),
                ]
            ]
        )
    for a, b in pairwise(rows):
        for i, role in enumerate(('skin', 'secondary', 'metal', 'secondary', 'accent', 'primary')):
            p.loft([[a[i], a[i + 1]], [b[i], b[i + 1]]], role, closed=False, toward=V(0, 1, 0))
    for row in (rows[0], rows[-1]):
        p.loft(
            [[point, V(point.x, 0, point.z)] for point in row], 'secondary', closed=False, toward=V(row[0].x, 0, 0)
        )
    for z in (-3, 3):
        p.loft([[V(x, 0, z), V(x, 0.07, z)] for x in (-3, 3)], 'primary', closed=False, toward=V(0, 0, z))
    p.loft([[V(x, 0, -3), V(x, 0, 3)] for x in (-3, 3)], 'primary', closed=False, toward=V(0, -1, 0))
    if pools:
        for x, z, r in [(-1.8, -0.62, 0.66), (-0.21, -0.81, 0.48), (1.41, -0.34, 0.85)]:
            p.lathe(
                [(r, 0.12), (0.82 * r, 0.25), (0.54 * r, 0.26)], 7, 'metal', center=(x, 0, z), scale_z=0.49, phase=x
            )
            p.lathe([(0.54 * r, 0.26)], 7, 'primary', center=(x, 0, z), scale_z=0.49, phase=x, cap_end=True)


def shore_skiff(p):
    # Each ring crosses the keel and returns along the inner planks.
    rings = []
    for z, beam, sheer, bottom in [
        (-2.24, 0.06, 1.02, 0.49),
        (-1.52, 0.68, 0.83, 0.19),
        (-0.51, 0.82, 0.74, 0.12),
        (0.82, 0.75, 0.76, 0.14),
        (1.84, 0.48, 0.89, 0.28),
    ]:
        profile = [
            (-beam, sheer),
            (-0.80 * beam, bottom + 0.21),
            (-0.29 * beam, bottom),
            (0.29 * beam, bottom),
            (0.80 * beam, bottom + 0.21),
            (beam, sheer),
            (0.90 * beam, sheer),
            (0.68 * beam, bottom + 0.25),
            (0.27 * beam, bottom + 0.10),
            (-0.27 * beam, bottom + 0.10),
            (-0.68 * beam, bottom + 0.25),
            (-0.90 * beam, sheer),
        ]
        rings.append([V(x, y, z) for x, y in profile])
    p.loft(rings, 'primary', cap_start=True, cap_end=True)
    for a, b in pairwise(rings):
        for idx in (0, 5):
            p.prism(a[idx], b[idx], 0.056, 0.056, 5, 'accent')
    for z, width in [(-1.06, 1.29), (0.39, 1.46), (1.38, 1.10)]:
        p.box((0, 0.61, z), (width, 0.09, 0.26), 'skin')
    for z in (-1.04, 0.87):
        p.box((0, 0.10, z), (1.60, 0.20, 0.24), 'secondary')
    extrusion(p, [(-0.45, 0.31), (0.45, 0.31), (0.48, 0.89), (-0.48, 0.89)], 1.80, 1.84, 'primary')


def net_rack(p):
    for x in (-1.43, 1.43):
        p.box((x, 1.02, 0), (0.16, 2.04, 0.20), 'secondary')
    p.box((0, 1.80, 0), (3.1, 0.17, 0.19), 'skin')
    for i in range(9):
        x = -1.25 + i * 0.31
        h = 0.35 + 0.31 * abs(x)
        p.prism((x, 1.74, 0), (x + 0.12, h, 0.19), 0.037, 0.033, 4, 'hair')
    for y in (0.82, 1.13, 1.46):
        for x in (-1.25, 0):
            p.prism(
                (x, y + 0.17 * abs(x), 0.12), (x + 1.25, y + 0.17 * abs(x + 1.25), 0.12), 0.032, 0.032, 4, 'hair'
            )
    for x in (-0.98, -0.34, 0.3, 0.94):
        p.prism((x, 1.61, 0.14), (x, 1.78, 0.14), 0.12, 0.08, 6, 'accent', up=V(0, 0, 1))


def gallery_wear(p, x, rise):
    """Damp grime at the foot and chipped paint on both faces of a gallery parapet."""

    def y_at(z, v):
        return 0.24 + rise * (z + 3) / 6 + v

    for face in (-1, 1):
        fx = x + face * 0.074
        out = V(face, 0, 0)
        p.face([p.vert(V(fx, y_at(z, v), z)) for z, v in ((-2.95, 0.0), (2.95, 0.0), (2.95, 0.22), (-2.95, 0.3))],
               'secondary', toward=out, ao=-0.12)
        for k, (z, v, w, h) in enumerate(((-2.1, 0.55, 0.5, 0.22), (0.3, 0.42, 0.34, 0.3), (1.9, 0.62, 0.62, 0.16))):
            z += 0.4 * face
            p.face([p.vert(V(fx, y_at(zz, vv), zz)) for zz, vv in
                    ((z, v), (z + w, v + 0.04), (z + w * 0.8, v + h), (z + 0.1, v + h - 0.03))],
                   'skin', toward=out, ao=-0.04 * k)


def gallery(p, style):
    turn = style == 'turn'
    rise = 0.9 if style == 'rise' else 0
    section(p, -3, 3, [(-3, 0), (3, 0), (3, 0.24 + rise), (-3, 0.24)], 'primary')
    for side in (-1, 1):
        x = side * 1.67
        for z in (-2.84, 0, 2.84):
            if turn and side == 1 and z == 0:
                continue
            y = 0.24 + rise * (z + 3) / 6
            # The posts sink 5 mm into the floor, below the parapet foot.
            block(p, x - 0.10, x + 0.10, y - 0.005, y + 2.58, z - 0.11, z + 0.11, 'secondary')
            # Tuck knee braces cleanly under the cross-tie beam so they never poke above the roof soffit.
            p.prism((x - side * 0.08, y + 2.04, z), (x - side * 0.44, y + 2.48, z), 0.045, 0.045, 4, 'skin')
        if side == -1 or not turn:
            section(p, x - 0.07, x + 0.07, [(-3, 0.24), (3, 0.24 + rise), (3, 1.14 + rise), (-3, 1.14)], 'primary')
            gallery_wear(p, x, rise)
    for z in (-2.84, 0, 2.84):
        if turn and z == 0:
            continue
        y = 0.24 + rise * (z + 3) / 6
        block(p, -1.58, 1.58, y + 2.44, y + 2.55, z - 0.055, z + 0.055, 'secondary')
    section(p, -1.88, 1.88, [(-3, 2.82), (3, 2.82 + rise), (3, 3.02 + rise), (-3, 3.02)], 'metal')
    # A pale boarded ceiling 1.5 cm under the soffit, so the covered walk is not black from inside.
    p.face([p.vert(V(x, 2.805 + rise * (z + 3) / 6, z)) for x, z in ((-1.86, -2.99), (1.86, -2.99), (1.86, 2.99), (-1.86, 2.99))],
           'skin', toward=V(0, -1, 0), ao=0.3)
    for x in (-1.78, 1.78):
        section(p, x - 0.07, x + 0.07, [(-3, 2.61), (3, 2.61 + rise), (3, 2.84 + rise), (-3, 2.84)], 'skin')
    if turn:
        block(p, 1.88, 3, 2.82, 3.02, -1.88, 1.88, 'metal')
        for z in (-1.65, 1.65):
            block(p, 2.76, 2.96, 0.24, 2.82, z - 0.1, z + 0.1, 'secondary')
        block(p, -1.67, 1.67, 0.24, 2.82, 2.78, 2.96, 'primary')
        p.box((0, 1.62, 2.73), (1.84, 1.07, 0.12), 'secondary')
        for x in (-0.42, 0.42):
            p.box((x, 1.62, 2.65), (0.72, 0.86, 0.05), 'skin')
            for y in (1.43, 1.58, 1.81):
                p.box((x, y, 2.61), (0.51, 0.045, 0.04), 'metal')
    if style == 'entry':
        # The fanlight foot starts 5 mm above the roof soffit.
        extrusion(p, [(-1.92, 2.825), (1.92, 2.825), (1.52, 3.22), (0, 3.63), (-1.52, 3.22)], 2.70, 2.96, 'primary')
        sash(p, 0, 3.05, 2.97, 1.58, 0.26)
        for x in (-1.66, 1.66):
            p.box((x, 1.72, 2.96), (0.34, 0.52, 0.07), 'accent')


def hangar(p, piece='all'):
    # The two sliding leaves frame the open centre. The vault lifts off above the side walls.
    body, vault = piece in ('all', 'body'), piece in ('all', 'roof')
    arch = [
        (-5, 0),
        (-5, 2.88),
        (-4.6, 3.72),
        (-3.1, 4.62),
        (-1.48, 5.11),
        (1.48, 5.11),
        (3.1, 4.62),
        (4.6, 3.72),
        (5, 2.88),
        (5, 0),
    ]
    for i, ((x, y), (u, h)) in enumerate(pairwise(arch)):
        if (body if i in (0, 8) else vault):
            profile = [(x, y), (u, h), (u * 0.96, h * 0.965), (x * 0.96, y * 0.965)]
            extrusion(p, profile, -4.8, 4.8, 'primary' if i in (0, 8) else 'metal')
            if i not in (0, 8):
                inward = V(-(h - y), u - x, 0)
                lining(p, (x * 0.955, y * 0.955), (u * 0.955, h * 0.955), -4.79, 4.79, -inward if inward.y > 0 else inward,
                       'skin', 0.32)
            for z in (-2.40, 2.40):
                extrusion(p, [(a * 1.012, b * 1.012) for a, b in profile], z, z + 0.12, 'secondary')
    if not body:
        return
    # A concrete floor slab keeps the field grass out of the hangar.
    block(p, -4.79, 4.79, 0.0, 0.03, -4.61, 4.79, 'skin', -0.06)
    extrusion(p, arch, -4.8, -4.62, 'primary')
    for x in (-3.27, 3.27):
        p.box((x, 1.48, 4.69), (3.34, 2.96, 0.21), 'primary')
        for dx in (-0.98, 0, 0.98):
            p.box((x + dx, 2.35, 4.81), (0.85, 0.66, 0.04), 'eye')
        p.prism((x - 1.5, 0.26, 4.81), (x + 1.50, 1.87, 4.81), 0.073, 0.073, 4, 'skin')
    extrusion(
        p, [(-4.91, 3.02), (4.91, 3.02), (3, 4.51), (1.4, 4.96), (-1.4, 4.96), (-3, 4.51)], 4.54, 4.77, 'skin'
    )
    for x in (-2.4, -1.2, 0, 1.2, 2.4):
        p.box((x, 3.70, 4.79), (1.06, 0.72, 0.06), 'eye')


def wind_cone(p):
    p.lathe([(0.39, 0), (0.31, 0.26), (0.17, 0.43)], 8, 'metal', cap_start=True, cap_end=True)
    p.prism((0, 0.35, 0), (0, 4.31, 0), 0.09, 0.06, 8, 'skin', up=V(1, 0, 0))
    p.prism((0, 4.21, 0), (0.24, 4.59, 0), 0.06, 0.05, 6, 'metal')
    rings = []
    for x, h, radius in [
        (0.20, 4.57, 0.37),
        (0.71, 4.55, 0.33),
        (1.18, 4.43, 0.26),
        (1.62, 4.22, 0.20),
        (2.04, 4.06, 0.13),
    ]:
        rings.append([V(x, h + radius * cos(i * pi / 4), radius * sin(i * pi / 4)) for i in range(8)])
    for i, (a, b) in enumerate(pairwise(rings)):
        p.loft([a, b], 'accent' if i % 2 == 0 else 'skin', two_sided=True)


def rest_bay(p, piece='all'):
    if piece == 'roof':
        for side in (-1, 1):
            extrusion(p, [(0, 3.11), (side * 2.75, 2.39), (side * 2.75, 2.53), (0, 3.25)], -2, 2, 'primary')
            lining(p, (0, 3.095), (side * 2.75, 2.375), -1.99, 1.99, V(0, -1, 0), 'skin', 0.3)
        # Seal the rear gable triangle so no sky shows above the back canvas wall.
        extrusion(p, [(-2.54, 2.38), (2.54, 2.38), (0, 3.12)], -1.87, -1.78, 'skin')
        return
    for x in (-2.5, 2.5):
        for z in (-1.81, 1.81):
            block(p, x - 0.08, x + 0.08, 0, 2.46, z - 0.08, z + 0.08, 'secondary')
        # Continuous laced canvas side wall (no open vertical gaps to outside sky/ground).
        block(p, x - 0.035, x + 0.035, 0.02, 2.42, -1.82, 1.82, 'skin', -0.04)
        for z in (-0.6, 0.6):
            block(p, x - 0.05, x + 0.05, 0.02, 2.40, z - 0.03, z + 0.03, 'secondary', -0.06)
    if piece == 'all':
        for side in (-1, 1):
            extrusion(p, [(0, 3.11), (side * 2.75, 2.39), (side * 2.75, 2.53), (0, 3.25)], -2, 2, 'primary')
        extrusion(p, [(-2.54, 2.38), (2.54, 2.38), (0, 3.12)], -1.87, -1.78, 'skin')
    block(p, -2.61, 2.61, 2.27, 2.46, 1.77, 1.94, 'secondary')
    # Legged canvas field cots instead of chunky solid blocks.
    for x in (-1.72, 1.72):
        p.box((x, 0.56, -0.24), (0.82, 0.11, 2.16), 'accent', corner=0.04)
        p.box((x, 0.66, -1.00), (0.64, 0.11, 0.44), 'skin', taper=0.83)
        for dx in (-0.34, 0.34):
            for z in (-1.14, 0.66):
                block(p, x + dx - 0.035, x + dx + 0.035, 0.0, 0.52, z - 0.035, z + 0.035, 'secondary')
        p.box((x, 0.635, 0.37), (0.80, 0.06, 0.52), 'primary')
    # Continuous back canvas wall.
    block(p, -2.54, 2.54, 0.02, 2.42, -1.86, -1.78, 'skin', -0.02)
    p.box((0, 1.19, -1.61), (0.96, 0.57, 0.32), 'primary')
    p.box((0, 1.18, -1.44), (0.82, 0.42, 0.04), 'accent')
    for x in (-0.25, 0, 0.25):
        p.lathe([(0.11, 1.48), (0.11, 1.66), (0.079, 1.73)], 8, 'skin', center=(x, 0, -1.59), cap_end=True)
    p.box((0, 2.43, 1.96), (1.30, 0.42, 0.08), 'skin')
    p.box((0, 2.43, 2.01), (0.78, 0.13, 0.04), 'primary')


def grading_scale(p):
    # The high dial stays visible above the sorting tray.
    for x in (-1.03, 1.03):
        for z in (-0.42, 0.42):
            p.box((x, 0.45, z), (0.15, 0.9, 0.15), 'secondary')
    p.box((0, 0.91, 0), (2.34, 0.16, 1.10), 'skin')
    # The rails stop 1 cm inside the tray ends.
    for x in (-1.1, 1.1):
        p.box((x, 1.10, 0), (0.12, 0.31, 1.08), 'secondary')
    block(p, -1.11, 1.11, 0.99, 1.19, -0.55, -0.43, 'secondary')
    p.box((0.56, 1.51, -0.31), (0.19, 1.04, 0.16), 'metal')
    for z, r, role in [(-0.29, 0.49, 'metal'), (-0.18, 0.41, 'skin')]:
        p.prism((0.56, 2.05, z), (0.56, 2.05, z + 0.12), r, r, 12, role)
    p.prism((0.56, 2.05, -0.044), (0.32, 2.25, -0.044), 0.035, 0.019, 4, 'eye')
    for x, z in [(-0.83, 0), (-0.58, -0.19), (-0.46, 0.12), (-0.21, -0.10)]:
        p.lathe([(0.09, 0.99), (0.18, 1.14), (0.075, 1.30)], 7, 'accent', center=(x, 0, z), cap_end=True)


ENVIRONMENT_PROPS = [
    entry('strand_reef', 'Shallow Tide Pools', tide_edge, True),
    entry('strand_shingle', 'Shingle Wash', tide_edge, False),
    entry('shore_skiff', 'Beached Clinker Skiff', shore_skiff),
    entry('float_rack', 'Cork Float Drying Rack', net_rack),
    entry('gallery_turn', 'Covered Corner Gallery', gallery, 'turn'),
    entry('gallery_grade', 'Rising Parcel Gallery', gallery, 'rise'),
    entry('gallery_entry', 'Fanlight Gallery Entrance', gallery, 'entry'),
    entry('airfield_hangar', 'Ribbed Air Mail Hangar', hangar),
    entry('wind_cone', 'Striped Air Mail Wind Cone', wind_cone),
    entry('rest_bay', 'Canvas Recovery Room', rest_bay),
    entry('fruit_scale', 'Orchard Grading Scale', grading_scale),
    entry('brick_spill', 'Fallen Brick and Plaster', fallen_bricks),
    entry('hangar_body', 'Air Mail Hangar Walls', hangar, 'body'),
    entry('hangar_roof', 'Air Mail Hangar Vault', hangar, 'roof'),
    entry('rest_bay_body', 'Canvas Recovery Room Frame', rest_bay, 'body'),
    entry('rest_bay_roof', 'Canvas Recovery Room Roof', rest_bay, 'roof'),
]
for key, label, draw in [
    ('opening', 'Sash Door Front', town_wall),
    ('deck', 'Board Floor', town_floor),
    ('tile_roof', 'Twin Pot Roof', town_roof),
    ('party', 'Limewash Party Wall', party_wall),
]:
    for damaged in (False, True):
        ENVIRONMENT_PROPS.append(
            entry(key + ('_broken' if damaged else ''), ('Broken ' if damaged else '') + label, draw, damaged)
        )
