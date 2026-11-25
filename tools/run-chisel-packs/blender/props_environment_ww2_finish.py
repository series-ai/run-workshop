"""Fictional parcel halls, orchard scenery, and coastal scenery in glTF metres."""

from math import cos, pi, sin

from polykit import V, Y
from props_environment_ww2 import lining


def solid(p, outline, bottom, top, region):
    """Extrude a convex XZ outline."""
    p.loft([[V(x, y, z) for x, z in outline] for y in (bottom, top)], region, cap_start=True, cap_end=True)


def extrusion(p, profile, front, back, region):
    """Extrude a convex XY profile along Z."""
    p.loft([[V(x, y, z) for x, y in profile] for z in (front, back)], region, cap_start=True, cap_end=True)


def panel(p, a, b, bottom, top, width, role):
    direction = V(b[0] - a[0], 0, b[1] - a[1])
    center = ((a[0] + b[0]) / 2, (bottom + top) / 2, (a[1] + b[1]) / 2)
    p.box(center, (direction.length, top - bottom, width), role, right=direction.normalized())


def civic(p, part='whole'):
    """The clock hall. Fit the separate roof at Y = 3.73 on the body."""
    if part != 'roof':
        civic_body(p)
    if part != 'body':
        civic_roof(p)


def civic_body(p):
    p.box((0, 1.88, 0), (5.8, 3.76, 3.6), 'skin')
    p.box((0, 0.23, 0), (6, 0.46, 4.0), 'secondary')
    for side in (-1, 1):
        for x in (-2.03, -1.28, 1.28, 2.03):
            extrusion(
                p,
                [(x - 0.29, 1.06), (x + 0.29, 1.06), (x + 0.29, 2.63), (x, 2.97), (x - 0.29, 2.63)],
                side * 1.799,
                side * 1.83,
                'eye',
            )
        for x in (-2.77, 2.77):
            p.box((x, 1.93, side * 1.83), (0.23, 3.61, 0.14), 'accent')
    p.box((0, 1.18, 1.84), (1.36, 2.36, 0.15), 'primary')
    extrusion(p, [(-0.91, 2.35), (0.91, 2.35), (0, 3.04)], 1.8, 2.0, 'accent')


def civic_roof(p):
    extrusion(p, [(-3, 3.73), (3, 3.73), (1.93, 4.66), (-1.93, 4.66)], -1.96, 1.96, 'metal')
    p.box((0, 4.93, 0), (1.42, 1.50, 1.42), 'skin')
    for z in (-0.725, 0.725):
        p.prism((0, 5.04, z), (0, 5.04, z * 1.05), 0.50, 0.50, 12, 'accent')
        p.box((0.09, 5.06, z * 1.07), (0.23, 0.07, 0.025), 'eye')
        p.box((0, 5.19, z * 1.07), (0.07, 0.33, 0.025), 'eye')
    p.lathe(
        [(0.99, 5.62), (1.13, 5.76), (0.45, 6.37), (0.08, 6.90)],
        4,
        'metal',
        phase=pi / 4,
        cap_start=True,
        cap_end=True,
    )


def shop_front(p):
    outline = [(-3, -2), (3, -2), (3, 0.82), (1.82, 2), (-3, 2)]
    solid(p, outline, 0, 4.62, 'skin')
    solid(p, outline, 4.62, 4.85, 'accent')
    solid(p, [(x * 0.94, z * 0.92) for x, z in outline], 4.85, 5.03, 'metal')
    p.box((-1.95, 5.18, -0.85), (0.46, 0.78, 0.54), 'secondary')
    p.box((-1.95, 5.61, -0.85), (0.57, 0.16, 0.66), 'accent')
    for a, b in [((-2.9, 2), (1.79, 2)), ((1.82, 2), (3, 0.82)), ((3, 0.77), (3, -1.9))]:
        panel(p, a, b, 0.17, 2.48, 0.08, 'primary')
        panel(p, a, b, 2.45, 2.80, 0.19, 'secondary')
        panel(p, a, b, 2.80, 2.92, 0.27, 'accent')
        dx, dz = b[0] - a[0], b[1] - a[1]
        count = max(1, round((dx * dx + dz * dz) ** 0.5 / 1.45))
        for i in range(count):

            def at(t):
                return (a[0] + dx * t, a[1] + dz * t)

            left, right = at((i + 0.09) / count), at((i + 0.91) / count)
            panel(p, left, right, 0.53 if count > 1 else 0.12, 2.29, 0.12, 'eye')
            # The transom bar stops about 7 mm inside the window ends.
            panel(p, at((i + 0.095) / count), at((i + 0.905) / count), 1.97, 2.04, 0.14, 'accent')
            panel(p, at((i + 0.20) / count), at((i + 0.80) / count), 3.15, 4.30, 0.07, 'eye')
            panel(p, at((i + 0.13) / count), at((i + 0.87) / count), 3.08, 3.18, 0.13, 'accent')


def corner_shop(p):
    from mathutils import Matrix

    with p.placed(Matrix.Diagonal((0.975, 1, 0.965, 1))):
        shop_front(p)


def open_bindery(p):
    p.box((0, 0.05, 0), (6, 0.1, 4), 'metal')
    # The low sill gives a view through the lot from the street.
    for x, width, height in [
        (-2, 2, 3.78),
        (-0.67, 0.66, 2.83),
        (0.10, 0.88, 1.32),
        (1.22, 1.36, 0.69),
        (2.45, 1.10, 2.40),
    ]:
        # Each wall piece stops 1 cm inside the end walls and sinks 5 mm into the floor.
        left, right = max(x - width / 2, -2.99), min(x + width / 2, 2.99)
        p.box(((left + right) / 2, 0.095 + (height + 0.005) / 2, -1.88), (right - left, height + 0.005, 0.24), 'skin')
        p.box((x, height + 0.17, -1.88), (width * 0.97, 0.14, 0.25), 'secondary')
    p.box((-2.86, 2.03, 0), (0.28, 3.86, 4), 'skin')
    for x, width, height in [
        (-2.38, 1.24, 3.49),
        (-1.48, 0.57, 2.57),
        (-0.99, 0.43, 1.82),
        (2.71, 0.58, 1.32),
        (2.23, 0.38, 0.83),
    ]:
        left, right = max(x - width / 2, -2.99), min(x + width / 2, 2.99)
        p.box(((left + right) / 2, 0.095 + (height + 0.005) / 2, 1.82), (right - left, height + 0.005, 0.30), 'skin')
        for row in range(3):
            p.box(
                (x + (0.035 if row % 2 else -0.035), height + 0.16 - row * 0.15, 1.86),
                (width * (0.85 if row % 2 else 0.96), 0.14, 0.29),
                'secondary',
            )
    for z, height in [(-1.27, 3.12), (-0.40, 2.34), (0.48, 1.36), (1.36, 0.81)]:
        p.box((2.86, 0.10 + height / 2, z), (0.28, height, 0.88), 'secondary')
    # The lean-to roof stops 1 cm inside the west wall face.
    extrusion(p, [(-2.99, 3.90), (-0.91, 4.93), (-0.91, 5.08), (-2.99, 4.05)], -2, 2, 'metal')
    for z in (-1.71, -0.33, 1.46):
        p.prism((-0.96, 4.93, z), (0.93, 4.0, z), 0.12, 0.10, 4, 'hair')
    for x, z, r in [
        (1.91, 1.08, 0.34),
        (2.37, 0.48, 0.40),
        (1.66, 0.40, 0.21),
        (-1.90, 1.28, 0.25),
        (-2.22, 0.86, 0.35),
        (2.28, -0.43, 0.3),
    ]:
        p.lathe(
            [(r, 0.10), (0.84 * r, 0.10 + r * 0.73), (0.33 * r, 0.10 + r)],
            5,
            'secondary',
            center=(x, 0, z),
            scale_z=0.71,
            phase=x,
            cap_end=True,
        )


def tidal_flat(p, water):
    rows = [(-3, 0.07), (3, 0.07)] if water else [(-3, 0.16), (-1, 0.12), (1, 0.08), (3, 0.07)]
    for i, ((a, h), (b, k)) in enumerate(zip(rows, rows[1:])):
        rings = []
        for x, offset in [(-3, 0), (-1.6, -0.33), (0.42, 0.56), (1.73, 0.37), (3, 0)]:
            near = a + (offset if abs(a) < 3 else 0)
            far = b + (offset if abs(b) < 3 else 0)
            rings.append([V(x, 0, near), V(x, 0, far), V(x, k, far), V(x, h, near)])
        p.loft(
            rings,
            'primary' if water or i == 2 else ('skin' if i == 0 else 'secondary'),
            cap_start=True,
            cap_end=True,
        )
    for x, z, w in [(-1.48, 2.15, 1.65), (0.73, 1.71, 0.96), (1.66, 2.47, 0.59)]:
        top = 0.073 if water else 0.084
        solid(
            p,
            [(x - w / 2, z), (x + w * 0.12, z - 0.09), (x + w / 2, z - 0.06), (x + w * 0.23, z + 0.034)],
            top - 0.01,
            top,
            'accent',
        )


def cliff_corner(p):
    # The east edge fits the chalk cliff. The north edge turns through 90 degrees.
    profile = [
        (-3, 2.85),
        (-1.38, 2.82),
        (-1.25, 2.65),
        (-0.95, 1.28),
        (-0.52, 0.48),
        (0.65, 0.29),
        (3, 0.16),
    ]
    for i, ((z, h), (s, k)) in enumerate(zip(profile, profile[1:])):
        rings = []
        for t in (0, pi / 8, pi / 4, 3 * pi / 8, pi / 2):

            def point(r, y):
                return V(3 - (r + 3) * sin(t), y, -3 + (r + 3) * cos(t))

            rings.append((point(z, h), point(s, k)))
        role = ('hair', 'primary', 'skin', 'metal', 'skin', 'skin')[i]
        for a, b in zip(rings, rings[1:]):
            pts = [a[0], a[1], b[1]] if i == 0 else [a[0], a[1], b[1], b[0]]
            p.face([p.vert(v) for v in pts], role, toward=Y)
    # Fill the corners outside the curved toe with low sand.
    arc = [V(3 - 6 * sin(t * pi / 8), 0.16, -3 + 6 * cos(t * pi / 8)) for t in range(5)]
    for a, b in zip(arc, arc[1:]):
        p.face([p.vert(v) for v in [a, b, V(-3, 0.16, 3)]], 'skin', toward=Y)
    for x in (-3, 3):
        edge = [(z, h if x == 3 else 0.16) for z, h in profile]
        p.loft([[V(x, h, z), V(x, 0, z)] for z, h in edge], 'secondary', closed=False, toward=V(x, 0, 0))
    for z in (-3, 3):
        edge = [(-u, h if z == -3 else 0.16) for u, h in profile]
        p.loft([[V(x, h, z), V(x, 0, z)] for x, h in edge], 'secondary', closed=False, toward=V(0, 0, z))


def headland(p):
    for x, z, length, height in [(-2.4, 0, 3.9, 3.7), (1.33, 0.28, 3.42, 2.85), (4.5, 0.77, 2.35, 1.65)]:
        for low, high, a, b, role in [
            (0, 0.28, 1, 0.96, 'metal'),
            (0.28, 0.86, 0.96, 0.72, 'skin'),
            (0.86, 1, 0.72, 0.53, 'hair'),
        ]:
            p.lathe(
                [(length * a, height * low), (length * b, height * high)],
                7,
                role,
                center=(x, 0, z),
                scale_z=0.55,
                phase=0.31,
                cap_start=low == 0,
                cap_end=high == 1,
            )


def arcade(p, canvas, part='whole'):
    """End planes lie at Z = +/-3. The clear space between posts exceeds 2.8 m.

    Fit the separate canvas roof at Y = 2.18 on the frame.
    """
    width = 2.03 if canvas else 1.67
    if part != 'roof':
        for z in (-2.75, 0, 2.75):
            for side in (-1, 1):
                x = side * (width - 0.13)
                p.box((x, 1.21, z), (0.15, 2.42, 0.17), 'secondary')
                p.prism((x, 1.71, z), (x - side * 0.47, 2.42, z), 0.075, 0.075, 4, 'secondary')
        if canvas:
            for side in (-1, 1):
                for z in (-2.18, 2.18):
                    # The canvas runs through the post centre line, so its faces stay inside the posts.
                    p.box((side * (width - 0.13), 1.37, z), (0.05, 1.90, 1.38), 'skin')
        else:
            for z in (-2.75, 0, 2.75):
                # The tie beams stop 1 cm inside the roof edge, so their ends stay off the roof end plane.
                p.box((0, 2.45, z), (2 * width - 0.02, 0.18, 0.17), 'secondary')
    if part == 'body':
        return
    heights = [(-width, 2.36), (-width * 0.48, 2.69), (0, 3.17), (width * 0.48, 2.69), (width, 2.36)]
    for i, ((x, h), (u, k)) in enumerate(zip(heights, heights[1:])):
        extrusion(p, [(x, h), (u, k), (u, k + 0.11), (x, h + 0.11)], -3, 3, 'skin' if canvas else 'metal')
        lining(p, (x, h - 0.015), (u, k - 0.015), -2.99, 2.99, V(0, -1, 0), 'skin', 0.3)
    for x in (-width, width):
        p.box((x, 2.30, 0), (0.10, 0.24, 5.98), 'primary')
    if canvas:
        for z in (-2.85, 2.85):
            p.box((0, 2.42, z), (width * 2 - 0.02, 0.24, 0.11), 'accent')


def strand_porch(p):
    for x in (-1.53, 1.53):
        p.box((x, 0.22, 0), (0.32, 0.44, 1.22), 'metal')
        for z in (-0.50, 0.50):
            p.box((x, 1.49, z), (0.16, 2.10, 0.16), 'primary')
            p.prism((x, 1.94, z), (0.70 * x, 2.55, z), 0.09, 0.09, 4, 'primary')
    for z in (-0.52, 0.52):
        extrusion(p, [(-1.78, 2.48), (1.78, 2.48), (0, 3.59)], z - 0.08, z + 0.08, 'skin')
    for x in (-1.86, 1.86):
        extrusion(p, [(x, 2.48), (0, 3.63), (0, 3.77), (x, 2.62)], -0.67, 0.67, 'primary')
    p.prism((0, 2.91, 0.61), (0, 2.91, 0.65), 0.27, 0.27, 12, 'accent')
    for x in (-0.69, 0.69):
        p.box((x, 2.83, 0.615), (0.40, 0.11, 0.04), 'primary')


def gravel_yard(p):
    p.box((0, 0.12, 0), (6, 0.24, 6), 'skin')
    for x, z, w in [(-2.1, 2.51, 0.87), (-1.43, 2.31, 0.36), (2.15, -2.69, 0.59)]:
        solid(
            p,
            [(x - w / 2, z), (x + w * 0.32, z - 0.14), (x + w / 2, z + 0.04), (x, z + 0.11)],
            0.239,
            0.244,
            'secondary',
        )


def fruit_barn(p, piece='all'):
    arch = [
        (-3, 0),
        (-3, 2.38),
        (-2.45, 3.55),
        (-1.51, 4.40),
        (0, 4.71),
        (1.51, 4.40),
        (2.45, 3.55),
        (3, 2.38),
        (3, 0),
    ]
    for i, ((x, h), (u, k)) in enumerate(zip(arch, arch[1:])):
        if piece == ('roof' if i in (0, 7) else 'body'):
            continue
        extrusion(
            p,
            [(x, h), (u, k), (u * 0.94, k * 0.97), (x * 0.94, h * 0.97)],
            -3,
            3,
            'primary' if i in (0, 7) else 'metal',
        )
        if i not in (0, 7) and piece != 'body':
            inward = V(-(k - h), u - x, 0)
            lining(p, (x * 0.93, h * 0.96), (u * 0.93, k * 0.96), -2.99, 2.99, -inward if inward.y > 0 else inward,
                   'skin', 0.3)
    if piece == 'roof':
        return
    # The back gable stops 1 cm inside the side walls and 5 mm inside their ends.
    extrusion(p, [(max(-2.99, min(2.99, x)), h) for x, h in arch], -2.995, -2.84, 'primary')
    for x in (-2.13, 2.13):
        p.box((x, 1.19, 2.9), (1.60, 2.38, 0.17), 'secondary')
        for dx in (-0.47, 0, 0.47):
            p.box((x + dx, 1.18, 2.99), (0.08, 2.32, 0.02), 'accent')
    extrusion(p, [(-2.44, 2.58), (2.44, 2.58), (1.42, 4.12), (-1.42, 4.12)], 2.82, 2.96, 'primary')
    for x in (-0.92, 0, 0.92):
        p.box((x, 3.39, 2.98), (0.68, 0.62, 0.04), 'eye')


def pear_tree(p):
    p.prism((-0.19, 0, 0.02), (0.11, 2.04, -0.04), 0.27, 0.16, 7, 'secondary')
    for x, h, z, r in [(-0.85, 2.75, 0.20, 1.07), (0.87, 3.01, -0.26, 1.28), (-0.22, 3.86, -0.13, 1.09)]:
        p.prism((0, 1.49, 0), (x, h, z), 0.14, 0.085, 6, 'secondary')
        p.lathe(
            [(0.24 * r, -0.8 * r), (r, -0.22 * r), (0.91 * r, 0.45 * r), (0.33 * r, 0.93 * r)],
            7,
            'hair' if h < 3 else 'primary',
            center=(x, h, z),
            phase=h,
            cap_start=True,
            cap_end=True,
        )


def orchard_boundary(p):
    for x in (-1.40, 1.40):
        p.box((x, 0.58, 0), (0.18, 1.16, 0.21), 'secondary', taper=0.88)
    for y in (0.39, 0.86):
        p.box((0, y, 0), (3, 0.12, 0.11), 'accent')
    for x, h in [(-0.90, 0.74), (-0.31, 0.95), (0.38, 0.65)]:
        p.lathe(
            [(0.33, 0), (0.56, h * 0.47), (0.38, h)],
            6,
            'hair',
            center=(x, 0, -0.19),
            phase=h,
            scale_z=0.72,
            cap_start=True,
            cap_end=True,
        )


def harvest_stack(p):
    for x, y, z in [(-0.48, 0, 0.12), (0.47, 0, 0.12), (-0.23, 0.49, 0)]:
        p.box((x, y + 0.24, z), (0.93, 0.48, 0.72), 'secondary')
        for dx in (-0.40, 0.40):
            p.box((x + dx, y + 0.25, z), (0.10, 0.50, 0.76), 'accent')
        for i in range(3):
            p.box((x, y + 0.12 + i * 0.13, z + 0.362), (0.69, 0.035, 0.01), 'hair')
        for dx, dz in [(-0.23, -0.12), (0.03, 0.12), (0.24, -0.08)]:
            p.lathe(
                [(0.12, y + 0.48), (0.18, y + 0.57), (0.08, y + 0.69)],
                6,
                'primary',
                center=(x + dx, 0, z + dz),
                cap_end=True,
            )


def entry(key, label, draw, *args):
    def builder(part):
        draw(part, *args)

    builder.__name__ = 'prop_ww2_env_' + key
    return builder, label


ENVIRONMENT_PROPS = [
    entry('strand_porch', 'Sun Gable Waiting Porch', strand_porch),
    entry('gravel_yard', 'Gravel Parcel Yard', gravel_yard),
    entry('clock_hall', 'Alderwick Clock Hall', civic),
    entry('clock_hall_body', 'Alderwick Clock Hall Body', civic, 'body'),
    entry('clock_hall_roof', 'Clock Hall Hip Roof and Turret', civic, 'roof'),
    entry('corner_grocer', 'Five Sided Corner Grocer', corner_shop),
    entry('open_bindery', 'Open Brick Bindery', open_bindery),
    entry('wet_sand', 'Tidal Wash', tidal_flat, False),
    entry('inlet_water', 'Inlet Water', tidal_flat, True),
    entry('chalk_return', 'Chalk Cliff Return', cliff_corner),
    entry('far_headland', 'Three Sisters Headland', headland),
    entry('parcel_gallery', 'Parcel Walkway Bay', arcade, False),
    entry('canvas_hall', 'Canvas Sorting Shelter', arcade, True),
    entry('canvas_hall_frame', 'Canvas Sorting Shelter Frame', arcade, True, 'body'),
    entry('canvas_hall_roof', 'Canvas Sorting Shelter Roof', arcade, True, 'roof'),
    entry('fruit_barn', 'Ribbed Orchard Barn', fruit_barn),
    entry('fruit_barn_body', 'Ribbed Orchard Barn Walls', fruit_barn, 'body'),
    entry('fruit_barn_roof', 'Ribbed Orchard Barn Vault', fruit_barn, 'roof'),
    entry('pear_tree', 'Orchard Pear Tree', pear_tree),
    entry('orchard_rail', 'Orchard Brush Fence', orchard_boundary),
    entry('fruit_cases', 'Filled Pear Cases', harvest_stack),
]
