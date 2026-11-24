"""Modular river town. All dimensions are in metres. Y is up.

Centre 2 x 2 ground tiles on a 2 m grid. Street and yard surfaces are at
0.14. Canal water is at 0.058. The 1.36 m channel runs along X. Grade
tiles rise from 0.14 at -Z to 1.14 at +Z. Rotate in 90 degree steps.

Centre 4 x 4 room shells on four ground tiles. Place the shell at the
walk surface. Add floor tiles beneath it. The walls occupy the outer
0.26 m on each X side. Both Z ends are open. Place a 3.48 m closure
between the walls, 0.15 m inside either end. The wall plate is at 2.40.
Stack the 4 x 4 roofs there. Their open ridge ports rise 1.32 m at the
centre of a 4 m edge. The roof name gives its ports in local X/Z axes.

Place castle walks on 2 m centres. Their decks are at 2.40 above the
base. The 2 x 4 stair rises toward +Z. Put its high end against a deck
edge without a parapet. Start all modules at local Y=0.
"""

from math import cos, pi, sin

from mathutils import Matrix
from polykit import V, Z


def _block(p, x, z, bottom, top, width, depth, region, **options):
    p.box((x, (bottom + top) / 2, z), (width, top - bottom, depth),
          region, **options)


def _tile(p, x, z, bottom, top, width, depth, region, bevel, chamfer=False, **options):
    """A paving unit with a bevel on its top edge only. Its sides stand on a bed, so it has no bottom face.

    A `chamfer` unit is low enough that one sloped side reads as the bevel, so it has no upright band.
    """
    def ring(y, inset):
        return [V(x + sx * (width / 2 - inset), y, z + sz * (depth / 2 - inset))
                for sx, sz in ((1, -1), (1, 1), (-1, 1), (-1, -1))]
    rings = [ring(bottom, 0), ring(top, bevel)] if chamfer else [ring(bottom, 0), ring(top - bevel, 0), ring(top, bevel)]
    p.loft(rings, region, cap_end=True, **options)


def _beam(p, start, end, radius, region='secondary'):
    p.prism(start, end, radius, radius, 4, region, up=Z)


def _wedge(p, footprint, region, bottom=0):
    """Close a convex footprint under a sloped top."""
    p.loft([[V(x, bottom, z) for x, y, z in footprint],
            [V(x, y, z) for x, y, z in footprint]], region,
           cap_start=True, cap_end=True)


def _grade(p, shape):
    # Corner heights. Edges stay straight so tiles join; the inside rolls a little.
    from props_environment_medieval_craft import terrain_tile
    heights = {
        'meadow': (0, 0, 0, 0), 'bank': (0, 0, 1, 1),
        'spur': (0, 0, 1, 0), 'hollow': (0, 1, 1, 1),
        'crest': (1, 1, 1, 1),
    }[shape]
    seed = {'meadow': 1, 'bank': 2, 'spur': 3, 'hollow': 4, 'crest': 5}[shape]
    terrain_tile(p, heights, seed=seed,
                 regions=('hair', 'hair', 'primary', 'hair', 'skin', 'hair', 'primary', 'hair', 'hair'))


def _paving(p, ports):
    # A 1 m band of setts meets the same band in the next tile.
    _block(p, 0, 0, 0, .115, 2, 2, 'primary', cap_start=False)
    for i in range(4):
        for j in range(4):
            x, z = (i - 1.5) / 2, (j - 1.5) / 2
            paved = (i in (1, 2) and j in (1, 2) or
                     i in (1, 2) and ('n' if z > 0 else 's') in ports or
                     j in (1, 2) and ('e' if x > 0 else 'w') in ports)
            _tile(p, x, z, .115, .14, .5, .5, 'skin' if paved else 'primary', .009, chamfer=True,
                  ao=.04 * ((i + 2 * j) % 3 - 1))


def _channel(p, ports, bridge=False):
    _block(p, 0, 0, 0, .058, 2, 2, 'eye')
    spans = ((-.84, .32), (0, 1.36), (.84, .32))
    for i, (x, w) in enumerate(spans):
        for j, (z, d) in enumerate(spans):
            if i == 1 and j == 1:
                continue
            if i == 1 and ('n' if z > 0 else 's') in ports:
                continue
            if j == 1 and ('e' if x > 0 else 'w') in ports:
                continue
            _block(p, x, z, .058, .14, w, d, 'skin', bevel=.009)
    if bridge:
        for i in range(8):
            _block(p, 0, (i - 3.5) * .18, .14, .22, 1.46, .178, 'primary')
        for x in (-.68, .68):
            for z in (-.64, .64):
                _block(p, x, z, .22, 1, .1, .1, 'secondary')
            _block(p, x, 0, .90, .98, .09, 1.40, 'primary')


def _floor(p, kind):
    if kind == 'boards':
        for i in range(8):
            _tile(p, (i - 3.5) / 4, 0, 0, .14, .25, 2, 'primary', .006, ao=.04 * (i % 3))
    else:
        # Coursed flags of mixed length. Joints run through each course, not across the tile.
        _block(p, 0, 0, 0, .115, 2, 2, 'primary', ao=-.10, cap_start=False)
        courses = ((-1, -.38, (-1, -.30, .45, 1)), (-.38, .30, (-1, .10, 1)),
                   (.30, 1, (-1, -.55, .20, 1)))
        for j, (z0, z1, joints) in enumerate(courses):
            for i, (a, b) in enumerate(zip(joints, joints[1:])):
                _tile(p, (a + b) / 2, (z0 + z1) / 2, .11, .14, b - a - .025, z1 - z0 - .025,
                      'secondary' if (i + j) % 4 == 3 else 'skin', .012, chamfer=True,
                      ao=(.06, -.04, .02, -.07)[(i + 2 * j) % 4])


def _room(p, use):
    for side in (-1, 1):
        x = 1.87 * side
        stone = use in ('chapter', 'archive')
        frame = 'skin' if stone else 'secondary'
        _block(p, x, 0, 0, .90, .22, 4, 'skin', ao=-.06)
        _block(p, x, 0, 2.19, 2.40, .26, 4, frame)
        post_z = 1.80 if stone else 1.87
        for z in (-post_z, 0, post_z):
            _block(p, x, z, .9, 2.19, .26, .26 if not stone else .40, frame)
        for z in (-.94, .94):
            _block(p, x, z, .89, .99, .26, 1.60, frame)
            if use != 'draper':
                _block(p, x, z, .99, 2.19, .12, .08, frame)
        if not stone:
            for z in (-1.40, 1.40):
                _beam(p, (side * 1.95, .10, z - .38),
                      (side * 1.95, .82, z + .38), .048, 'primary')
        if use == 'cottage':
            for z in (-.95, .95):
                _beam(p, (x, 1.03, z - .74), (x, 2.16, z), .064)
        if use == 'chapter':
            for z in (-1.54, 1.54):
                _beam(p, (x, 1.68, z), (side * 1.34, 2.33, z), .11, 'skin')
        # Infill the upper bays: lime plaster between the timbers, or dressed stone in the stone halls,
        # each with a recessed leaded light.
        from props_environment_medieval_craft import infill_x
        for z0, z1 in ((-post_z + .13, -.94 - .04), (.94 + .04, post_z - .13)):
            if stone:
                infill_x(p, x, z0, z1, .99, 2.19, side, plaster='skin', frame='primary', window=(.20, .42),
                         sill='primary')
            else:
                infill_x(p, x, z0, z1, .99, 2.19, side, plaster='hair', frame='secondary', window=(.26, .34),
                         sill='primary', shutters='accent' if use != 'draper' else None)
        # The inner bays either side of the centre post close with blind panels.
        for z0, z1 in ((-.90, -.13), (.13, .90)):
            infill_x(p, x, z0, z1, .99, 2.19, side, plaster='skin' if stone else 'hair', window=None)
    # Keep a clear centre aisle. Fit each work station against a long wall.
    if use == 'draper':
        _block(p, 1.43, 0, 0, .85, .52, 2.80, 'secondary')
        _block(p, 1.40, 0, .85, .94, .70, 3.04, 'primary')
        for i, cloth in enumerate(('skin', 'accent', 'eye')):
            z = (i - 1) * .68
            _block(p, 1.30, z, .94, .98, .52, .48, cloth)
            _block(p, 1.05, z, .52, .98, .04, .48, cloth)
    if use == 'archive':
        for z in (-1.4, 0, 1.4):
            _block(p, -1.56, z, 0, 1.61, .36, .10, 'primary')
        for h in (.24, .84, 1.48):
            _block(p, -1.56, 0, h, h + .08, .41, 2.9, 'secondary')
        for i in range(9):
            _block(p, -1.54, (i - 4) * .25, .92, 1.18 + .08 * (i % 3),
                   .26, .18, ('primary', 'eye', 'skin')[i % 3])
    if use == 'chapter':
        for s in (-1, 1):
            for z in (-1.2, 1.2):
                _block(p, s * 1.48, z, 0, .42, .38, .22, 'skin')
            _block(p, s * 1.48, 0, .42, .50, .52, 2.85, 'primary')
    if use == 'bakehouse':
        _block(p, -1.22, .38, 0, .73, 1.02, 1.46, 'skin')
        for z in (-.21, .97):
            _block(p, -1.22, z, .73, 1.15, 1.02, .28, 'skin')
        _block(p, -1.62, .38, .73, 1.15, .20, 1.0, 'secondary')
        _block(p, -1.22, .38, 1.15, 1.60, 1.02, 1.46, 'skin', taper=.60)
        _block(p, -1.22, .38, 1.60, 2.4, .40, .40, 'skin')


def _arcade(p, through):
    # Portals in the side walls connect perpendicular room bays.
    for side in (-1, 1):
        x = side * 1.87
        _block(p, x, 0, 2.16, 2.4, .26, 4, 'secondary')
        for z in (-1.77, 1.77):
            _block(p, x, z, 0, 2.16, .26, .46, 'skin')
            _beam(p, (x, 1.60, z), (x, 2.23, z * .62), .11)
        if not through and side == -1:
            _block(p, x, 0, 0, 1.05, .22, 3.08, 'skin')
            for z in (-.7, .7):
                _block(p, x, z, 1.05, 2.16, .12, .12, 'secondary')


def _gable(p, vent):
    # Mount the infill at the wall plate inside an open ridge end.
    for side in (-1, 1):
        section = [(side * 2, 0), (side * .18, 1.092), (side * .18, 0)]
        p.loft([[V(x, y, z) for x, y in section] for z in (-.09, .09)],
               'skin', cap_start=True, cap_end=True)
    _block(p, 0, 0, 0, .46 if vent else 1.09, .36, .18, 'primary')
    if vent:
        for y in (.57, .77, .97):
            _block(p, 0, 0, y, y + .06, .36, .18, 'secondary')


def _closure(p, kind):
    gap = {'door': 1.32, 'cart': 2.40, 'light': 1.76,
           'blind': 0, 'breach': 1.48}[kind]
    for s in (-1, 1):
        width = (3.48 - gap) / 2
        x = s * (1.74 - width / 2)
        h = 1.26 + .32 * s if kind == 'breach' else 2.40
        _block(p, x, 0, 0, h, width, .20, 'skin')
        _block(p, s * (1.74 - .07), 0, 0, h, .14, .26, 'secondary')
        _beam(p, (x - width * .35, .16, .105), (x + width * .35, h - .15, .105),
              .05, 'primary')
    if kind != 'breach':
        _block(p, 0, 0, 2.12, 2.4, max(.18, gap), .26, 'secondary')
    if kind == 'light':
        _block(p, 0, 0, 0, 1.04, gap, .20, 'skin')
        for x in (-.44, 0, .44):
            _block(p, x, 0, 1.04, 2.12, .07, .12, 'primary')
    # A stone plinth course and a mid rail run across both wall leaves on each face.
    for s in (-1, 1):
        width = (3.48 - gap) / 2
        x = s * (1.74 - width / 2)
        h = 1.26 + .32 * s if kind == 'breach' else 2.40
        for face in (-1, 1):
            _block(p, x, face * .115, 0, .42, width, .03, 'primary', ao=-.04)
            if h > 1.3:
                _block(p, x, face * .115, 1.20, 1.28, width, .03, 'secondary')
                for u in (-.30, .30):
                    if width > .5:
                        _block(p, x + u * width, face * .115, 1.28, h - .05, .08, .03, 'secondary',
                               cap_start=False)


def _walk(p, edges, damaged=False):
    # An open undercroft carries the deck on four piers.
    for x in (-.81, .81):
        for z in (-.81, .81):
            _block(p, x, z, 0, .22, .38, .38, 'primary', ao=-.12)
            _block(p, x, z, .22, 1.76, .32, .32, 'skin')
            _block(p, x, z, 1.76, 2.05, .38, .38, 'primary', ao=.14)
            # Set the corbels inside the footprint and keep the edges flush.
            _block(p, x * .88, z * .88, 1.85, 2.05, .54, .54,
                   'skin', taper=1.06, ao=.09)
    # A segmental arch springs between the piers on each side of the bay.
    for k in range(4):
        with p.placed(Matrix.Rotation(k * pi / 2, 4, 'Y')):
            pts = [(-.65 + 1.30 * t, 1.80 + .22 * sin(pi * t)) for t in (0, 1 / 3, 2 / 3, 1)]
            for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
                p.loft([[V(x0, y0, z), V(x1, y1, z), V(x1, 2.05, z), V(x0, 2.05, z)] for z in (-.96, -.66)],
                       'skin', cap_start=True, cap_end=True, ao=.06)
    _block(p, 0, 0, 2.05, 2.31, 2, 2, 'skin', ao=-.10)
    _block(p, 0, 0, 2.31, 2.40, 2, 2, 'skin', ao=.12)
    # A weathered drip course marks the deck edge.
    _block(p, 0, 0, 2.20, 2.27, 2.04, 2.04, 'primary', ao=-.04, cap_start=False, cap_end=False)
    for edge in edges:
        for i in range(3):
            u = (i - 1) * 2 / 3
            x, z = (u, .86) if edge == 'n' else (-.86, u)
            if edge == 'w' and 'n' in edges and i == 2:
                z -= .14
            w, d = (2 / 3, .28) if edge == 'n' else (.28, 2 / 3)
            if edge == 'w' and 'n' in edges and i == 2:
                d -= .28
            h = 2.62 if damaged and i > 0 else 2.94
            _block(p, x, z, 2.4, h, w, d, 'skin')
            if i != 1 and h > 2.8:
                _block(p, x, z, h, 3.28, min(w, .37), min(d, .37), 'skin')


def _stair(p, sidewall):
    for i in range(12):
        h = .2 * (i + 1)
        z = -2 + (i + .5) / 3
        _block(p, 0, z, 0, h, 2, 1 / 3, 'skin', ao=.035 * (i % 2), cap_start=False)
        # A worn nosing and a darker joint mark each tread.
        _block(p, 0, z - 1 / 6 + .03, h - .03, h + .006, 1.96, .06, 'primary', ao=-.04 + .03 * (i % 3), cap_start=False)
        if sidewall:
            _block(p, -.88, z, h, h + .54, .24, 1 / 3, 'skin', cap_start=False)
            _block(p, -.88, z, h + .54, h + .60, .30, 1 / 3, 'primary', ao=.06, cap_start=False)


def _roof(p, ports, damage=False):
    # Each triangular panel has an underside. Open ends follow the same pitch.
    perimeter = [(-2, -2, ''), (0, -2, 's'), (2, -2, ''), (2, 0, 'e'),
                 (2, 2, ''), (0, 2, 'n'), (-2, 2, ''), (-2, 0, 'w')]
    peak = V(0, 1.32, 0)
    for i, (x, z, port) in enumerate(perimeter):
        nx, nz, nxt = perimeter[(i + 1) % 8]
        a = V(x, 1.32 if port and port in ports else .12, z)
        b = V(nx, 1.32 if nxt and nxt in ports else .12, nz)
        for course in range(3):
            if damage and i in (1, 2) and course == 1:
                continue
            lo, hi = course / 3, (course + 1) / 3
            face = [a.lerp(peak, lo), b.lerp(peak, lo)]
            face += [peak] if course == 2 else [b.lerp(peak, hi), a.lerp(peak, hi)]
            # Lift the lower edge of each lap. Each port has the same section.
            face[0] = face[0] + V(0, .035 if course else 0, 0)
            face[1] = face[1] + V(0, .035 if course else 0, 0)
            p.loft([[v - V(0, .12, 0) for v in face], face], 'eye',
                   cap_start=True, cap_end=True, ao=.055 * course)
    for x, z, port in perimeter:
        if port and port in ports:
            p.prism((0, 1.32, 0), (x, 1.32, z), .075, .075, 4, 'metal')


def _spire(p, kind):
    if kind == 'flue':
        _block(p, 0, 0, 0, .24, .94, .76, 'skin', taper=.84)
        for x, h in ((-.20, 1.18), (.20, 1.54)):
            _block(p, x, 0, .24, h, .36, .44, 'skin')
            _block(p, x, 0, h, h + .13, .42, .50, 'secondary')
        return
    n = 8 if kind == 'lantern' else 4
    p.lathe([(.88, 0), (.73, .18), (.73, .39)], n, 'skin', cap_start=True, cap_end=True)
    for i in range(n):
        a = (i + .5) * 2 * pi / n
        _block(p, .65 * cos(a), .65 * sin(a), .39, 1.41, .14, .14, 'secondary')
    if kind == 'bell':
        p.lathe([(.40, .62), (.25, .74), (.19, 1.08), (.09, 1.16)],
                8, 'metal', cap_start=True, cap_end=True)
        _block(p, 0, 0, 1.16, 1.41, .10, .10, 'secondary')
    p.lathe([(.84, 1.41), (.89, 1.53), (.39, 1.95), (.075, 2.61)],
            n, 'eye', cap_start=True, cap_end=True)


def _willow(p, kind):
    from props_environment_medieval_craft import willow
    willow(p, kind)


def _reedbed(p):
    for i in range(9):
        x = (i % 3 - 1) * .30 + .06 * sin(i)
        z = (i // 3 - 1) * .24
        h = .68 + .14 * (i % 4)
        tip = V(x + .12 * cos(i), h, z + .11 * sin(i))
        p.prism((x, 0, z), tip, .026, .017, 5, 'hair')
        p.prism(tip, tip + V(.02, .19, 0), .045, .038, 6, 'secondary')
        for side in (-1, 1):
            p.prism((x, .06, z), (x + side * .26, h * .61, z + .08),
                    .053, .008, 3, 'hair')


def _hedge(p):
    from props_environment_medieval_craft import hedge
    hedge(p)


def _family(builder, variants):
    for slug, label, *args in variants:
        # The pack exporter uses the callable name for both GLB and catalog IDs.
        def build(part, fn=builder, params=tuple(args)):
            fn(part, *params)
        build.__name__ = 'prop_medieval_env_' + slug
        yield build, label


ENVIRONMENT_PROPS = (
    *_family(_grade, [(k, label, k) for k, label in (
        ('meadow', 'River Meadow'), ('bank', 'Grassy Bank Ramp'),
        ('spur', 'Convex Bank Corner'), ('hollow', 'Concave Bank Corner'),
        ('crest', 'Raised Meadow Terrace'))]),
    *_family(_paving, [(k, label, ports) for k, label, ports in (
        ('lane', 'Setted Lane', 'ns'), ('bend', 'Lane Bend', 'ne'),
        ('fork', 'Three Way Lane', 'new'), ('cross', 'Four Way Lane', 'news'),
        ('yard', 'Yard Entrance', 's'))]),
    *_family(_channel, (
        ('race', 'Mill Race', 'ew'), ('elbow', 'Canal Elbow', 'ne'),
        ('basin', 'Canal Basin End', 'w'), ('confluence', 'Canal Confluence', 'new'),
        ('footbridge', 'Canal Board Crossing', 'ew', True))),
    *_family(_floor, (('boards', 'Board Floor', 'boards'), ('flags', 'Hall Flags', 'flags'))),
    *_family(_room, [(k, label, k) for k, label in (
        ('cottage', 'River Cottage Bay'), ('draper', 'Draper Shop Bay'),
        ('archive', 'Town Archive Bay'), ('chapter', 'Chapter Hall Bay'),
        ('bakehouse', 'Bakehouse Bay'))]),
    *_family(_arcade, (('arcade_turn', 'Three Door Loggia', False),
                       ('arcade_cross', 'Four Door Exchange', True))),
    *_family(_gable, (('gable', 'Plaster Gable Infill', False),
                      ('gable_vent', 'Louvred Gable Infill', True))),
    *_family(_closure, [(k + '_wall', label, k) for k, label in (
        ('door', 'Framed Door Wall'), ('cart', 'Cart Passage Wall'),
        ('light', 'Mullioned Light Wall'), ('blind', 'Braced End Wall'),
        ('breach', 'Breached End Wall'))]),
    *_family(_walk, (
        ('deck', 'Undercroft Landing', ''), ('curtain', 'Curtain Walk', 'n'),
        ('return', 'Curtain Walk Return', 'nw'), ('scar', 'Broken Curtain Walk', 'n', True))),
    *_family(_stair, (('stair', 'Court Stair', False), ('stair_cheek', 'Walled Court Stair', True))),
    *_family(_roof, (
        ('ridge', 'Through Ridge +Z/-Z', 'ns'), ('hip_end', 'Hipped End +Z', 'n'),
        ('roof_turn', 'Valley Corner +Z/+X', 'ne'), ('roof_tee', 'Cross Wing +Z/+X/-X', 'new'),
        ('roof_cross', 'Four Wing Valley', 'news'), ('pavilion', 'Pavilion Hip', ''),
        ('roof_hole', 'Storm Damaged Ridge +Z/-Z', 'ns', True))),
    *_family(_spire, (('flue', 'Paired Flue Pots', 'flue'), ('bell', 'Court Bell Turret', 'bell'),
                      ('lantern', 'Octagonal Roof Lantern', 'lantern'))),
    *_family(_reedbed, (('reedbed', 'Canal Bulrushes'),)),
    *_family(_hedge, (('hedge', 'Bound Yard Hedge'),)),
    *_family(_willow, ((k, label, k) for k, label in (
        ('pollard', 'Pollard Willow'), ('sapling', 'Young Bank Willow'),
        ('snag', 'Dead Willow Snag'), ('stool', 'Willow Coppice Stool')))),
)
