"""Bellwater gate and shop fronts. Three Folds walls and paved climbs.

The gate occupies a 4 x 4 bay. Its roof starts at 4.10 m. The shop fronts
close a 3.48 m room end. The counters face -Z. Castle decks meet at 2.40 m.
The bank path and its wall rise one metre toward +Z over a two metre run.
"""

from math import cos, pi, sin

from polykit import V, Y, Z
from props_environment_medieval import _beam, _block, _family


def _section(p, outline, near, far, region, **options):
    p.loft([[V(x, y, z) for x, y in outline] for z in (near, far)],
           region, cap_start=True, cap_end=True, **options)


def _gatehouse(p):
    # Each pier supports one side of the barrel vault, enriched with ashlar relief, arrow loops,
    # carved stone machicolations, multi-order voussoirs and a raised portcullis grille.
    # All geometry stays strictly within [-2, 2] x [0, 4.10] x [-2, 2] so placement bounds never shift.
    for side in (-1, 1):
        x = side * 1.66
        _block(p, x, 0, 0, 4.1, .68, 3.64, 'skin')
        for z in (-1.75, 1.75):
            _block(p, x, z, 0, .42, .68, .50, 'primary', ao=-.08)
            _block(p, x, z, .42, 2.04, .58, .43, 'skin', taper=.87)
            _block(p, x, z, 2.04, 2.18, .67, .50, 'primary', ao=.06)
        # Raised ashlar quoins on the outer side faces (within x = +-2.00).
        for row, (lo, hi) in enumerate(((.54, 1.04), (1.16, 1.66), (2.28, 2.82))):
            for z_off in (-1.15, 0.0, 1.15):
                zz = z_off + (.22 if row % 2 else 0)
                if abs(zz) > 1.45:
                    continue
                p.plate(V(side * 1.98, (lo + hi) / 2, zz), V(side, 0, 0), Y, .76, hi - lo - .03, .018,
                        'primary' if (row + round(z_off)) % 2 == 0 else 'skin', shrink=.86,
                        back=False, ao=.06 if row % 2 else -.05)
        # Recessed portcullis guide grooves inside the passage piers.
        _block(p, side * 1.31, -1.24, 0, 2.30, .05, .09, 'secondary', ao=-.12, cap_start=False)
    # Multi-order moulded stone voussoir arch (outer arch + proud outer drip hood ring).
    for i in range(9):
        a, b = i * pi / 9, (i + 1) * pi / 9
        def stone(angle, radius):
            return radius * cos(angle), 2.10 + radius * sin(angle)
        outer = 1.58 if i != 4 else 1.72
        section = [stone(a, 1.32), stone(b, 1.32), stone(b, outer), stone(a, outer)]
        _section(p, section, -1.96, 1.96, 'skin', ao=.10 if i % 2 else -.06)
        hood = [stone(a, outer - .02), stone(b, outer - .02), stone(b, outer + .065), stone(a, outer + .065)]
        for z_near, z_far in ((-1.995, -1.87), (1.87, 1.995)):
            _section(p, hood, z_near, z_far, 'primary', ao=.08 if i == 4 else .02)
        left, right = stone(b, outer), stone(a, outer)
        _section(p, [left, right, (right[0], 3.76), (left[0], 3.76)],
                 -1.81, 1.81, 'primary', ao=-.02)
    # The impost courses continue through each pier at the spring of the arch.
    for side in (-1, 1):
        x = side * 1.66
        for y in (.41, 1.12, 2.12):
            _block(p, x, 0, y, y + .10, .68, 3.98, 'skin', ao=-.10)
    # Cross-shaped arrow loops with dressed surrounds on both outer faces of the side piers.
    for z_sign in (-1, 1):
        face = z_sign * 1.95
        for side in (-1, 1):
            px = side * 1.66
            _block(p, px, face - z_sign * .02, 2.32, 3.12, .26, .06, 'primary', ao=.04)
            _block(p, px, face + z_sign * .01, 2.40, 3.04, .07, .04, 'eye', ao=.14)
            _block(p, px, face + z_sign * .01, 2.68, 2.75, .22, .04, 'eye', ao=.14)
            _block(p, px, face, 2.26, 2.34, .32, .08, 'skin', ao=.06)
        # Carved heraldic shield escutcheon above the keystone on each face (within z = +-1.99).
        z0, z1 = sorted((z_sign * 1.88, z_sign * 1.96))
        _section(p, [(-.22, 3.28), (.22, 3.28), (.22, 3.58), (0, 3.72), (-.22, 3.58)], z0, z1, 'accent', ao=.04)
        z2, z3 = sorted((z_sign * 1.95, z_sign * 1.985))
        _section(p, [(-.10, 3.36), (.10, 3.36), (.10, 3.56), (0, 3.63), (-.10, 3.56)], z2, z3, 'metal')
    # Raised iron-shod portcullis grille tucked cleanly into the outer arch head (clear above y = 2.50 aisle).
    zp = -1.24
    for x in (-1.04, -.69, -.35, 0.0, .35, .69, 1.04):
        h_top = 2.10 + max(0.0, (1.32 ** 2 - x ** 2)) ** .5 - .04
        if h_top <= 2.66:
            continue
        p.prism((x, 2.64, zp), (x, h_top, zp), .032, .032, 4, 'metal', up=Z)
        p.prism((x, 2.50, zp), (x, 2.64, zp), .005, .034, 4, 'metal', up=Z)
    for y in (2.72, 3.04):
        half_w = max(0.0, (1.32 ** 2 - (y - 2.10) ** 2)) ** .5 - .04
        if half_w > .15:
            _block(p, 0, zp, y, y + .065, half_w * 2, .065, 'metal', ao=.04)
    # Carved stone machicolations along both outer faces under the upper timber gallery.
    _block(p, 0, 0, 3.76, 4.10, 4.0, 4.0, 'secondary')
    for z_sign in (-1, 1):
        for k in range(5):
            cx = -1.52 + k * .76
            _block(p, cx, z_sign * 1.84, 3.38, 3.52, .20, .16, 'primary', ao=-.04, cap_start=False)
            _block(p, cx, z_sign * 1.88, 3.52, 3.64, .22, .22, 'skin', ao=.02, cap_start=False)
            _block(p, cx, z_sign * 1.91, 3.64, 3.78, .24, .18, 'primary', ao=.06, cap_start=False)
            if k < 4:
                mx = cx + .38
                _block(p, mx, z_sign * 1.84, 3.68, 3.78, .36, .12, 'eye', ao=-.12)
        for x in (-1.45, -.70, 0, .70, 1.45):
            _block(p, x, z_sign * 1.94, 3.78, 4.10, .22, .12, 'primary', ao=.04)
        for x in (-1.08, -.35, .35, 1.08):
            _block(p, x, z_sign * 1.98, 3.84, 4.04, .26, .04, 'eye', ao=.10)
        _block(p, 0, z_sign * 1.96, 4.04, 4.10, 3.96, .08, 'primary', ao=.08)


def _watch_roof(p):
    # Regal steep blue-slate hipped barbican roof with stone dormer lights, bell-lantern & streaming pennant.
    from polykit import streaming_pennant
    for y, w, d, rise, scale in ((0, 4.38, 4.38, .22, .96),
                                 (.22, 4.28, 4.28, 1.25, .48)):
        _block(p, 0, 0, y, y + rise, w, d, 'eye', taper=scale)
    # Stone louver gallery & Gothic lancet openings
    _block(p, 0, 0, 1.47, 1.62, 2.18, 2.18, 'primary', ao=.04)
    _block(p, 0, 0, 1.62, 2.52, 1.94, 1.94, 'skin')
    for sx in (-1, 1):
        for sz in (-1, 1):
            _block(p, sx * .90, sz * .90, 1.62, 2.52, .22, .22, 'primary', ao=.04)
    for sz in (-1, 1):
        for ox in (-.36, .36):
            _block(p, ox, sz * .99, 1.78, 2.34, .26, .06, 'secondary', ao=-.12)
    _block(p, 0, 0, 2.52, 2.68, 2.34, 2.34, 'primary', ao=.06)
    _block(p, 0, 0, 2.68, 4.45, 2.34, 2.34, 'eye', taper=.07)
    p.prism((0, 4.35, 0), (0, 5.25, 0), .05, .015, 6, 'metal', up=Z)
    streaming_pennant(p, (0, 5.00, 0), length=1.85, height=.34, direction=(1.0, 0.0, -.2), region='eye', trim='skin')


def _rampart(p, kind):
    # The stair landing opens toward -Z. The corner opens to +X and -Z.
    _block(p, 0, 0, 0, 2.26, 1.93, 1.93, 'skin', cap_start=False, cap_end=False)
    _block(p, 0, 0, 2.26, 2.40, 2, 2, 'primary', cap_start=False)
    if kind != 'landing':
        _block(p, 0, .83, 2.4, 3.04, 2, .34, 'skin', cap_start=False)
        for x in (-.76, 0, .76):
            _block(p, x, .83, 3.04, 3.43, .40, .34, 'skin', cap_start=False)
    if kind != 'curtain':
        _block(p, -.83, -.17, 2.4, 3.04, .34, 1.66, 'skin', cap_start=False)
        for z in (-.77, .12):
            _block(p, -.83, z, 3.04, 3.43, .34, .40, 'skin', cap_start=False)
    for x in (-.68, .68):
        _block(p, x, -.91, 0, 1.86, .40, .18, 'primary', taper=.62, cap_start=False)
    _ashlar(p, kind)


def _ashlar(p, kind):
    # A battered plinth, string courses and raised ashlar break both faces.
    _block(p, 0, 0, 0, .44, 2, 2.06, 'primary', taper=(1, .97), ao=-.08, cap_start=False)
    for side in (-1, 1):
        face = side * .965
        _block(p, 0, face + side * .02, 1.50, 1.60, 2, .06, 'primary', ao=.06)
        # Full courses of dressed blocks with staggered joints. Each block stands slightly proud.
        for row, (low, high) in enumerate(((.44, .97), (.97, 1.50), (1.60, 2.10))):
            offset = .33 if (row + (side > 0)) % 2 else 0
            joints = [-1.0] + [x for x in (-.67 + offset, 0 + offset, .67 + offset) if -.9 < x < .9] + [1.0]
            for k, (a, b) in enumerate(zip(joints, joints[1:])):
                # Deep chamfered faces and a second stone tone make the joints read at street distance.
                p.plate(V((a + b) / 2, (low + high) / 2, face), V(0, 0, side), Y, b - a - .03, high - low - .03,
                        .04, 'primary' if (k + 2 * row + (side > 0)) % 4 == 1 else 'skin', shrink=.84,
                        back=False, ao=(.09, -.06, .04, -.10)[(k + row) % 4])
    if kind != 'landing':
        # Corbels carry the parapet over the field. A loop watches the ditch.
        for x in (-.66, 0, .66):
            _block(p, x, .98, 2.04, 2.40, .22, .10, 'primary', ao=.05, cap_end=False)
        _block(p, .34, .985, .70, 1.30, .10, .04, 'eye', ao=.14)


def _shop(p, draper):
    # A central 1.36 m door separates the two recessed display bays.
    for side in (-1, 1):
        x = side * 1.21
        _block(p, x, 0, 0, .88, 1.06, .25, 'skin')
        _block(p, x, .108, .88, 2.07, 1.06, .035, 'eye')
        for jamb in (-.47, .47):
            _block(p, x + jamb, -.016, .88, 2.07, .12, .24, 'secondary')
        _block(p, x, -.23, .84, .95, 1.06, .59, 'primary')
        _beam(p, (x, .46, -.10), (x, .86, -.46), .06)
        if draper:
            # A short roll feeds a length of dyed cloth over each sill.
            color = 'accent' if side < 0 else 'metal'
            p.prism((x - .36, 1.54, -.17), (x + .36, 1.54, -.17),
                    .07, .07, 7, color)
            _section(p, [(x - .33, 1.54), (x + .33, 1.54),
                         (x + .33, 1.04), (x, .98), (x - .33, 1.07)],
                     -.25, -.22, color)
            # Fold the hanging edge over the counter and leave a pointed hem.
            hem = [(-.32,.68),(-.18,.62),(0,.54),(.17,.63),(.32,.68)]
            cloth = [[V(x+dx, .97, -.25) for dx, _ in hem],
                     [V(x+dx, .97, -.52-.04*(i%2)) for i,(dx,_) in enumerate(hem)],
                     [V(x+dx, y, -.52-.04*(i%2)) for i,(dx,y) in enumerate(hem)]]
            p.loft(cloth, color, closed=False, two_sided=True)
        else:
            # Inclined bread peel and loaves on the serving shelf.
            if side < 0:
                # The peel leans in the window jamb, clear of the counter and the loaves.
                _beam(p, (x - .38, 1.27, -.07), (x - .31, 1.97, -.07), .030)
                _section(p, [(x-.46,.97),(x-.33,.97),(x-.31,1.25),(x-.44,1.29)],
                         -.10, -.05, 'primary')
            for dx in ((-.02, .27) if side < 0 else (-.24, .22)):
                p.lathe([(.11, 0), (.21, .05), (.18, .12), (.09, .16)],
                        7, 'accent', center=(x + dx, .95, -.30),
                        scale_z=.68, cap_start=True, cap_end=True)
                _beam(p, (x+dx-.066, 1.097, -.34), (x+dx+.008, 1.112, -.265),
                      .015, 'skin')
    _block(p, 0, 0, 2.07, 2.40, 3.48, .29, 'secondary')
    if draper:
        for i in range(5):
            x = -1.74 + i * .696
            p.loft([[V(u, y, z) for y, z in ((2.32,-.12),(2.07,-.66),
                    (1.96,-.66),(2.24,-.12))] for u in (x, x+.696)],
                   'accent' if i % 2 == 0 else 'skin', cap_start=True, cap_end=True)


def _wall(p, corner, rise, orchard):
    # The straight wall follows Z. The corner turns east at its far end.
    width = .34 if orchard else .50
    height = .54 if orchard else .94
    x = -1 + width / 2 if corner else 0
    end = 1 - width if corner else 1
    for lo, hi, w, region in ((0, height, width-.06, 'skin'),
                              (height, height+.12, width, 'primary')):
        p.loft([[V(x+dx, y+rise*(z+1)/2, z) for dx, y in
                 ((-w/2,lo),(w/2,lo),(w/2,hi),(-w/2,hi))]
                for z in (-1,end)], region, cap_start=True, cap_end=True)
        if corner:
            p.loft([[V(dx, y+rise*(z+1)/2, z) for dx, y in
                     ((-1,lo),(1,lo),(1,hi),(-1,hi))]
                    for z in (end,1)], region, cap_start=True, cap_end=True)
    for z in (-.78, .60):
        y = rise*(z+1)/2
        _block(p, x, z, y+.02, y+height+.15, width+.04, .17, 'skin')


def _orchard_entry(p):
    # Two short fence wings leave a 1.40 m opening between the stone posts.
    for side in (-1, 1):
        x = side * .85
        _block(p, x, 0, 0, .92, .28, .32, 'skin')
        _block(p, x, 0, .92, 1.04, .30, .36, 'primary', taper=.79)
        for h in (.28, .57):
            _block(p, side*1.48, 0, h, h+.09, 1.04, .10, 'secondary')
        for u in (1.22, 1.55, 1.89):
            _block(p, side*u, .065, .10, .71, .11, .075, 'primary')
            _block(p, side*u, .065, .71, .82, .11, .075, 'primary', taper=.18)


def _climb(p):
    # Inlaid paving shares the native bank plane, including both grid edges.
    for x0, x1, region in ((-1,-.52,'hair'),(-.52,.52,'skin'),(.52,1,'hair')):
        p.loft([[V(x, y, z) for x, y in ((x0,0),(x1,0),(x1,h),(x0,h))]
                for z,h in ((-1,.14),(1,1.14))], region, cap_start=True, cap_end=True)


ENVIRONMENT_PROPS = (
    *_family(_gatehouse, [('gatehouse', 'Vaulted Toll Gate')]),
    *_family(_watch_roof, [('watch_roof', 'Gatehouse Watch Lantern Roof')]),
    *_family(_rampart, [('ashlar_curtain', 'Solid Curtain Walk', 'curtain'),
                        ('ashlar_corner', 'Corner Battlement', 'corner'),
                        ('stair_landing', 'Rampart Stair Landing', 'landing')]),
    *_family(_shop, [('bread_front', 'Bakehouse Serving Windows', False),
                     ('cloth_front', 'Draper Display and Awning', True)]),
    *_family(_wall, [('retaining_return', 'Terrace Wall Return', True, 0, False),
                     ('retaining_climb', 'Uphill Terrace Wall', False, 1, False),
                     ('retaining_climb_return', 'Uphill Terrace Return', True, 1, False),
                     ('orchard_wall', 'Low Orchard Wall', False, 0, True),
                     ('orchard_corner', 'Orchard Wall Corner', True, 0, True)]),
    *_family(_orchard_entry, [('orchard_entry', 'Orchard Paling Entrance')]),
    *_family(_climb, [('paved_climb', 'Paved Bank Ascent')]),
)
