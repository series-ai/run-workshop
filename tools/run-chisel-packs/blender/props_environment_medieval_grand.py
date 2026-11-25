"""Grand hall dressing, street dressing, roof variants and hero landmarks.

All dimensions are in metres. Y is up. Every module starts at local Y=0.
The build centres each prop on its X/Z bounds. The notes below give the
footprint, so a layout can place the centre.

Hall dressing stands against a wall whose room side looks toward -Z.
- The bookcase is 1.70 wide, 2.20 tall and 0.42 deep.
- The armour stand stands free on a 0.72 x 0.56 plinth.
- The trophy board hangs on a wall. Its lowest point is the shield tip.
  Put that point about 1.50 above the floor.
- The chandelier hangs from a tie beam. It is 0.56 tall. Put its base
  0.56 below the beam soffit.
- The feast table is 3.40 x 0.92 with a bench on each long side. Its top
  is at 0.78.
- The hall runner is 1.30 x 4.60.
- The minstrels' gallery is 3.40 long and 1.24 deep. Its deck is at 2.00
  and its rail at 2.96. Its back stands on the wall.

Street dressing:
- The bunting runs 4.00 between two poles 2.40 tall.
- The clothesline runs 3.20 between two posts 2.10 tall.
- The crate and barrel stacks fill about 1.6 x 1.2.
- The flower trough is 1.60 x 0.32. Put it on a parapet or a sill.
- The oriel bay hangs on a wall. It projects 0.62 and is 1.70 wide.

Roof variants keep the joins of the roofs they vary: the 4 x 4 bay roof
of the country house and the 4 x 4 river town roof.

Landmarks:
- The waterwheel turns about an axle along Z at 2.35. Its rim is 4.30
  across. Two piers stand at z = +-0.78.
- The millrace flume is 4.00 long along X. Its water is at 4.66, over
  the top of the wheel.
- The siege tower stands on four wheels in a 3.40 x 2.80 footprint. Its
  fighting deck is at 6.80.
- The great trebuchet shoots toward +Z. Its footprint runs from z = -5.20
  to z = +2.50, so its centre is 1.35 toward -Z from the pivot.
- The tracery front is 6.40 wide and 9.30 tall. Its face looks toward -Z.
  Its back is at Z=0. Its portal is open, 1.44 wide and 3.35 high, so a
  route can pass to a door behind it. A buttress pinnacle stands at each end.
"""

from math import atan2, cos, pi, sin, sqrt, tau

from mathutils import Matrix
import polykit as pk
from build_props import make_contract, sample_prop_clip
from polykit import V, X, Y, Z
from props_environment_medieval import _beam, _block, _family, _roof, _spire, _wedge
from props_environment_medieval_castle import _drum_roof
from props_environment_medieval_country import _bay_roof
from props_environment_medieval_finish import _section
from props_environment_medieval_keep import _slab, _turned
from props_environment_medieval_keep_interior import _candle


# ---- shared helpers ------------------------------------------------------------

def _rod(p, start, end, radius, region='secondary', n=4, caps=False):
    p.prism(start, end, radius, radius, n, region, up=Z if abs(end[1] - start[1]) > 1e-6 else Y,
            cap_start=caps, cap_end=caps)


def _flag(p, x, top, _z, width, drop, region, tail=True, near=-.012, far=.012):
    """A hanging cloth in the XY plane with a swallowtail."""
    outline = [(x - width / 2, top), (x + width / 2, top), (x + width / 2, top - drop)]
    if tail:
        outline += [(x, top - drop * .78)]
    outline += [(x - width / 2, top - drop)]
    _section(p, outline, near, far, region)


def _pointed(cx, base, half, rise, n=4):
    """Points of a pointed arch from the left springing to the right springing."""
    # Each side is an arc centred on the far springing line.
    radius = (half * half + rise * rise) / (2 * half)
    left = []
    for k in range(n + 1):
        t = k / n
        a = atan2(rise, radius - half) * t
        left.append((cx + half - radius * cos(a), base + radius * sin(a)))
    right = [(2 * cx - x, y) for x, y in reversed(left[:-1])]
    return left + right


def _arch_band(p, cx, base, half, rise, band, near, far, region, n=4, ao=0.0):
    """The face and soffit of a pointed arch order."""
    outer = _pointed(cx, base, half + band, rise + band * 1.2, n)
    inner = _pointed(cx, base, half, rise, n)
    front = [V(x, y, near) for x, y in outer], [V(x, y, near) for x, y in inner]
    p.loft(list(front), region, closed=False, toward=V(0, 0, -1), ao=ao)
    p.loft([[V(x, y, near) for x, y in inner], [V(x, y, far) for x, y in inner]], region, closed=False,
           toward=V(0, -1, 0), ao=ao - .06)


def _dormer(p, x_face, x_back, z, sill, eave, ridge, half, glass='metal', wall='skin', roof='eye', frame='secondary'):
    """A gabled dormer that looks toward -X. Its body sinks into the slope behind it."""
    _block(p, (x_face + x_back) / 2, z, sill - .30, eave, x_back - x_face, half * 2 - .10, wall, cap_start=False)
    _block(p, x_face - .02, z, sill + .06, eave - .10, .04, half * 1.1, glass, ao=.12)
    _block(p, x_face - .03, z, sill + .06, eave - .10, .05, .05, frame, cap_start=False, cap_end=False)
    _block(p, x_face - .04, z, sill, sill + .06, .10, half * 1.3, frame)
    for side in (-1, 1):
        _slab(p, [(x_face - .14, eave - .02, z + side * (half + .10)), (x_face - .14, ridge, z),
                  (x_back, ridge, z), (x_back, eave - .02, z + side * (half + .10))], .07, roof)
    with p.placed(Matrix.Translation((x_face - .01, 0, z)) @ Matrix.Rotation(pi / 2, 4, 'Y')):
        _section(p, [(-half + .02, eave), (half - .02, eave), (0, ridge - .04)], -.03, .03, wall)


# ---- hall dressing ---------------------------------------------------------------

def _bookcase(p):
    w, h, d = 1.70, 2.20, .42
    _block(p, 0, -.02, 0, h - .10, w - .10, .04, 'secondary', cap_start=False)
    for side in (-1, 1):
        _block(p, side * (w / 2 - .04), -d / 2, 0, h - .10, .08, d, 'primary', cap_start=False, ao=-.02)
    _block(p, 0, -d / 2, 0, .14, w, d, 'secondary', cap_start=False, ao=-.08)
    _block(p, 0, -d / 2 - .01, h - .12, h, w + .10, d + .06, 'primary', bevel=.02, ao=.06)
    shelves = (.14, .66, 1.14, 1.62)
    for y in shelves[1:]:
        _block(p, 0, -d / 2, y - .035, y, w - .16, d - .04, 'primary', cap_start=False, ao=.04)
    # Book runs of mixed height. Each run is one block of spines.
    regions = ('accent', 'eye', 'hair', 'skin', 'accent', 'eye', 'hair')
    for row, y in enumerate(shelves):
        x = -w / 2 + .10
        k = row * 3
        while x < w / 2 - .22:
            run = .10 + .06 * ((k * 7) % 4)
            tall = .30 + .04 * ((k * 5) % 3) - (.08 if row == 0 else 0)
            region = regions[k % len(regions)]
            if (k + row) % 5 == 4:
                # A leaning book closes the run.
                with p.placed(Matrix.Translation((x + .08, y, -d / 2 + .02)) @ Matrix.Rotation(-.30, 4, 'Z')):
                    _block(p, 0, 0, 0, tall, .05, d - .14, region, cap_start=False)
                x += .16
            else:
                _block(p, x + run / 2, -d / 2 + .02, y, y + tall, run - .012, d - .14, region, cap_start=False,
                       ao=.03 * (k % 3) - .02)
                x += run
            k += 1
    # A brass jar and a candle stand on the top shelf.
    p.lathe([(.06, shelves[3]), (.09, shelves[3] + .10), (.05, shelves[3] + .20)], 6, 'metal',
            center=(w / 2 - .16, 0, -d / 2), cap_end=True)
    _candle(p, w / 2 - .16, h, -d / 2 + .04, .14)


def _armour_stand(p):
    _block(p, 0, 0, 0, .14, .72, .56, 'secondary', bevel=.02, ao=-.06)
    _rod(p, (0, .14, .16), (0, 1.40, .16), .03, 'secondary')
    for side in (-1, 1):
        p.prism((side * .11, .14, 0), (side * .12, .92, 0), .075, .085, 6, 'metal', cap_start=False)
        _block(p, side * .11, -.05, .14, .24, .13, .28, 'metal', taper=(1, .6))
        # Pauldrons and arms hang beside the cuirass.
        p.lathe([(.05, 1.64), (.14, 1.56), (.12, 1.43)], 6, 'metal', center=(side * .30, 0, 0), cap_start=True,
                cap_end=True, ao=.06)
        p.prism((side * .32, 1.45, 0), (side * .36, 1.08, -.06), .06, .055, 5, 'metal', cap_start=False)
        _block(p, side * .36, -.07, .94, 1.08, .10, .12, 'metal', ao=.06)
    p.lathe([(.20, .88), (.25, 1.02), (.23, 1.10)], 8, 'metal', scale_z=.75, ao=-.04)
    p.lathe([(.235, 1.08), (.235, 1.13)], 8, 'secondary', scale_z=.75)
    p.lathe([(.23, 1.13), (.27, 1.32), (.28, 1.48), (.20, 1.58)], 8, 'metal', scale_z=.72, cap_end=True, ao=.04)
    # A heraldic surcoat front carries the charge.
    _section(p, [(-.17, 1.14), (.17, 1.14), (.19, 1.44), (-.19, 1.44)], -.215, -.20, 'accent')
    _section(p, [(0, 1.20), (.07, 1.29), (0, 1.38), (-.07, 1.29)], -.222, -.215, 'skin')
    p.lathe([(.10, 1.58), (.13, 1.64), (.15, 1.74), (.15, 1.86), (.11, 1.96), (.04, 2.0)], 8, 'metal',
            cap_end=True, ao=.08)
    _block(p, 0, -.13, 1.79, 1.82, .20, .04, 'eye', ao=.2)
    p.prism((0, 1.98, 0), (0, 2.14, .14), .035, .012, 4, 'accent', up=Z)
    # A halberd leans in the stand.
    _rod(p, (.44, .14, .10), (.44, 2.34, .10), .022, 'secondary', n=5)
    _section(p, [(.44, 2.00), (.64, 2.04), (.66, 2.14), (.58, 2.22), (.44, 2.20)], .09, .11, 'metal')
    p.prism((.44, 2.20, .10), (.44, 2.46, .10), .03, .002, 4, 'metal', up=Z, cap_end=False)


def _trophy(p):
    # A heater shield on crossed swords, under a stag head on a board. Back at Z=0.
    shield = [(-.30, .70), (.30, .70), (.30, .38), (.20, .16), (0, 0), (-.20, .16), (-.30, .38)]
    _section(p, shield, -.08, -.02, 'accent', ao=.04)
    _section(p, [(-.30, .70), (0, .70), (0, 0), (-.20, .16), (-.30, .38)], -.088, -.08, 'eye', ao=.04)
    _section(p, [(-.24, .46), (0, .62), (.24, .46), (.24, .38), (0, .54), (-.24, .38)], -.095, -.088, 'metal')
    for side in (-1, 1):
        a, b = V(side * -.48, -.10, -.02), V(side * .46, .96, -.02)
        p.prism(a, b, .025, .012, 4, 'metal', up=Z, cap_start=False)
        guard = a.lerp(b, .22)
        p.prism(guard + V(-.10 * side, .09, 0), guard + V(.10 * side, -.09, 0), .018, .018, 4, 'secondary', up=Z)
        p.prism(a, a.lerp(b, .17), .022, .022, 4, 'secondary', up=Z, cap_start=False, cap_end=False)
    _section(p, [(-.24, .90), (.24, .90), (.28, 1.14), (0, 1.30), (-.28, 1.14)], -.04, 0, 'primary', ao=-.04)
    p.lathe([(.07, 1.02), (.10, 1.10), (.08, 1.20), (.04, 1.22)], 5, 'hair', center=(0, 0, -.12), scale_z=1.4,
            cap_start=True, cap_end=True)
    p.prism((0, 1.06, -.20), (0, .96, -.32), .05, .03, 5, 'hair', up=Y)
    for side in (-1, 1):
        root = V(side * .07, 1.20, -.12)
        tip = V(side * .40, 1.66, -.18)
        p.prism(root, tip, .022, .012, 4, 'skin', up=Z, cap_start=False)
        for t, dx, dy in ((.35, .05, .18), (.62, .02, .20), (.85, -.08, .14)):
            q = root.lerp(tip, t)
            p.prism(q, q + V(side * dx, dy, -.03), .014, .006, 4, 'skin', up=Z, cap_start=False, cap_end=False)


def _chandelier(p):
    ring = [(.50, .06), (.58, .06), (.58, .12), (.50, .12)]
    p.lathe(ring + [ring[0]], 8, 'metal', ao=-.04)
    p.lathe([(.04, 0), (.08, .06), (.06, .16), (.03, .22)], 6, 'metal', cap_start=True, cap_end=True)
    for k in range(2):
        with p.placed(Matrix.Rotation(k * pi / 2 + pi / 8, 4, 'Y')):
            _block(p, 0, 0, .08, .11, 1.06, .035, 'metal', cap_start=False)
    for k in range(6):
        a = k * tau / 6
        x, z = .54 * cos(a), .54 * sin(a)
        p.lathe([(.045, .12), (.06, .15)], 5, 'metal', center=(x, 0, z), cap_end=True)
        _candle(p, x, .15, z, .14)
    for k in range(3):
        a = k * tau / 3 + .3
        p.prism((.54 * cos(a), .12, .54 * sin(a)), (0, .52, 0), .012, .012, 3, 'metal', up=Y,
                cap_start=False, cap_end=False)
    p.lathe([(.05, .50), (.05, .56)], 5, 'metal', cap_start=True, cap_end=True)


def _feast_table(p):
    top = .78
    _block(p, 0, 0, top - .06, top, 3.40, .92, 'primary', bevel=.015, ao=.04)
    for x in (-1.25, 1.25):
        for side in (-1, 1):
            _rod(p, (x, .06, side * .34), (x, top - .06, side * .06), .04, 'secondary')
        _block(p, x, 0, 0, .08, .12, .80, 'secondary', cap_start=False)
    _block(p, 0, 0, .30, .38, 2.50, .08, 'secondary')
    # A long runner of dyed cloth falls over both ends (leaves the tabletop clean for craft_feast_setting).
    _block(p, 0, 0, top, top + .01, 3.42, .48, 'accent', cap_start=False)
    for x in (-1.715, 1.715):
        _block(p, x, 0, top - .26, top + .01, .02, .48, 'accent', cap_start=False, cap_end=False)
    # Benches on both long sides.
    for side in (-1, 1):
        _block(p, 0, side * .72, .40, .46, 3.0, .30, 'primary')
        for x in (-1.2, 1.2):
            _block(p, x, side * .72, 0, .40, .08, .24, 'secondary', cap_start=False)


def _runner(p):
    _block(p, 0, 0, 0, .012, 1.30, 4.60, 'eye', cap_start=False)
    _block(p, 0, 0, .012, .018, 1.02, 4.30, 'accent', cap_start=False, ao=.04)
    for k in range(5):
        z = -1.70 + k * .85
        _slab(p, [(0, .022, z - .30), (.34, .022, z), (0, .022, z + .30), (-.34, .022, z)], .004,
              'skin' if k % 2 == 0 else 'eye', ao=.05)
    for z in (-2.31, 2.31):
        _block(p, 0, z, 0, .008, 1.20, .06, 'skin', cap_start=False)


def _gallery(p):
    length, depth, deck, rail = 3.40, 1.24, 2.00, 2.96
    front = -depth + .10
    for x in (-1.62, 0, 1.62):
        _block(p, x, front, 0, rail + .06, .16, .16, 'secondary', cap_start=False, ao=-.04)
        p.lathe([(.06, rail + .06), (.08, rail + .12), (.03, rail + .20)], 4, 'secondary', center=(x, 0, front),
                cap_end=True)
        for side in (-1, 1):
            if abs(x + side * .70) < 1.75:
                _rod(p, (x, 1.48, front), (x + side * .62, deck - .14, front), .045, 'secondary')
    _block(p, 0, front, deck - .18, deck, length, .20, 'secondary', ao=.04)
    for k in range(5):
        _block(p, -1.36 + k * .68, (front - .10) / 2, deck - .14, deck - .06, .10, -front + .10, 'secondary',
               cap_start=False, cap_end=False)
    _block(p, 0, -depth / 2, deck - .06, deck + .04, length, depth, 'primary', ao=.06)
    _block(p, 0, front - .11, deck - .20, deck + .10, length + .08, .05, 'primary', ao=.08)
    _block(p, 0, front, deck + .04, deck + .12, length, .08, 'secondary', cap_start=False)
    _block(p, 0, front, rail - .08, rail + .02, length + .06, .12, 'primary', bevel=.015)
    for k in range(14):
        x = -1.52 + k * (3.04 / 13)
        if min(abs(x - c) for c in (-1.62, 0, 1.62)) < .12:
            continue
        p.lathe([(.028, deck + .12), (.045, deck + .30), (.026, deck + .52), (.04, rail - .08)], 4, 'primary',
                center=(x, 0, front))
    # A heraldic banner hangs from the rail between the posts.
    _flag(p, -.81, rail - .02, 0, .62, 1.10, 'accent', near=front - .17, far=front - .15)
    _section(p, [(-.81, 2.20), (-.68, 2.40), (-.81, 2.60), (-.94, 2.40)], front - .175, front - .165, 'skin')
    _flag(p, .81, rail - .02, 0, .62, 1.10, 'eye', near=front - .17, far=front - .15)
    _section(p, [(.81, 2.20), (.94, 2.40), (.81, 2.60), (.68, 2.40)], front - .175, front - .165, 'skin')


def _wall_shelf(p):
    """A hanging wall shelf 1.00 wide with books, jars and a candle. Back at Z=0, lowest point at the brackets."""
    w = 1.00
    _block(p, 0, -.015, .10, .86, w, .03, 'secondary', cap_start=False)
    for y in (.20, .58):
        _block(p, 0, -.13, y - .03, y, w, .24, 'primary', ao=.04)
        for side in (-1, 1):
            _wedge(p, [(side * .40 - .02, y - .03, -.01), (side * .40 + .02, y - .03, -.01),
                       (side * .40 + .02, y - .03, -.20), (side * .40 - .02, y - .03, -.20)], 'secondary',
                   bottom=y - .20 if y < .3 else y - .12)
    x = -.44
    for k, (run, tall, region) in enumerate(((.12, .26, 'accent'), (.08, .22, 'eye'), (.14, .28, 'hair'),
                                             (.06, .20, 'skin'))):
        _block(p, x + run / 2, -.12, .58, .58 + tall, run - .01, .18, region, cap_start=False)
        x += run
    p.lathe([(.05, .20), (.08, .28), (.04, .36)], 6, 'metal', center=(-.30, 0, -.12), cap_end=True)
    p.lathe([(.06, .20), (.07, .32), (.03, .38)], 6, 'eye', center=(-.12, 0, -.12), cap_end=True)
    _block(p, .22, -.12, .20, .26, .30, .18, 'skin', cap_start=False)
    _block(p, .22, -.12, .26, .30, .26, .16, 'accent', cap_start=False)
    _candle(p, .36, .58, -.12, .12)


def _hanging(p):
    """A dyed wall hanging on an iron rod, 0.80 wide and 1.30 tall. Back at Z=0."""
    _rod(p, (-.48, 1.30, -.05), (.48, 1.30, -.05), .015, 'metal', caps=True)
    for x in (-.48, .48):
        p.lathe([(.03, 1.27), (.03, 1.33)], 4, 'metal', center=(x, 0, -.05), cap_start=True, cap_end=True)
    _flag(p, 0, 1.28, 0, .80, 1.28, 'accent', near=-.06, far=-.04)
    _flag(p, 0, 1.20, 0, .64, 1.02, 'eye', near=-.068, far=-.06)
    _section(p, [(0, .55), (.16, .80), (0, 1.05), (-.16, .80)], -.074, -.068, 'skin')
    _section(p, [(-.24, 1.12), (.24, 1.12), (.24, 1.15), (-.24, 1.15)], -.074, -.068, 'skin')


# ---- street dressing ------------------------------------------------------------

def _bunting(p):
    span, top = 4.00, 2.40
    for side in (-1, 1):
        x = side * span / 2
        p.prism((x, 0, 0), (x, top, 0), .045, .035, 4, 'secondary', up=Z, cap_start=False)
        p.lathe([(.05, top), (.02, top + .10)], 4, 'metal', center=(x, 0, 0), cap_end=True)
    n = 8
    points = [V(-span / 2 + span * k / n, top - .10 - .42 * sin(pi * k / n), 0) for k in range(n + 1)]
    for a, b in zip(points, points[1:]):
        p.prism(a, b, .008, .008, 3, 'secondary', up=Y, cap_start=False, cap_end=False)
    regions = ('accent', 'skin', 'eye', 'hair')
    for k in range(n):
        a, b = points[k], points[k + 1]
        for t in (.25, .75):
            c = a.lerp(b, t)
            _section(p, [(c.x - .13, c.y), (c.x + .13, c.y), (c.x, c.y - .30)], -.004, .004,
                     regions[(2 * k + int(t * 2)) % 4])


def _clothesline(p):
    span, top = 3.20, 2.10
    for side in (-1, 1):
        x = side * span / 2
        _block(p, x, 0, 0, top, .10, .10, 'secondary', cap_start=False)
        _block(p, x, 0, top - .08, top, .10, .70, 'secondary')
    for z in (-.30, .30):
        _rod(p, (-span / 2, top - .06, z), (0, top - .26, z), .008, 'secondary', n=3)
        _rod(p, (0, top - .26, z), (span / 2, top - .06, z), .008, 'secondary', n=3)

    def sag(x):
        return top - .06 - .20 * (1 - abs(x) / (span / 2))
    for x, z, w, drop, region in ((-1.05, -.30, .70, .90, 'skin'), (-.15, -.30, .58, .70, 'eye'),
                                  (.75, -.30, .62, .95, 'skin'), (-.55, .30, .44, .52, 'accent'),
                                  (.45, .30, .80, 1.05, 'hair')):
        y = sag(x)
        _block(p, x, z, y - drop, y, w, .015, region, ao=.04)
    # A shirt with its sleeves out.
    x, y = 1.15, sag(1.15)
    _section(p, [(x - .30, y), (x + .30, y), (x + .26, y - .20), (x + .16, y - .14), (x + .16, y - .58),
                 (x - .16, y - .58), (x - .16, y - .14), (x - .26, y - .20)], .29, .31, 'accent')
    _block(p, -1.30, 0, 0, .34, .52, .38, 'primary', cap_start=False)
    p.lathe([(.18, .34), (.20, .44), (.12, .50)], 6, 'skin', center=(-1.30, 0, 0), cap_end=True)


def _crate(p, x, z, y, size, turn, region='primary'):
    with _turned(p, turn, x, y, z):
        _block(p, 0, 0, 0, size, size, size, region, bevel=.02, ao=.02)
        for side in (-1, 1):
            with p.placed(Matrix.Translation((0, size / 2, -size / 2 - .012)) @ Matrix.Rotation(side * .78, 4, 'Z')):
                _block(p, 0, 0, -.025, .025, size * 1.30, .022, 'secondary', cap_start=False, cap_end=False)


def _sack(p, x, z, y, h, region='skin'):
    p.lathe([(.18, y), (.24, y + h * .40), (.17, y + h * .85), (.06, y + h)], 6, region, center=(x, 0, z),
            cap_start=True, cap_end=True, ao=.04)


def _crates(p):
    _crate(p, -.42, -.05, 0, .62, .10)
    _crate(p, .30, .10, 0, .56, -.20, 'secondary')
    _crate(p, -.36, -.02, .62, .50, .45)
    _sack(p, .78, -.30, 0, .58)
    _sack(p, .40, -.52, 0, .46, 'hair')
    _block(p, .20, -.40, 0, .12, .60, .40, 'secondary', cap_start=False)


def _barrel(p, x, z, y, r, h, lying=False):
    if lying:
        frame = Matrix.Translation((x, y + r, z)) @ Matrix.Rotation(pi / 2, 4, 'X') @ Matrix.Translation((0, -h / 2, 0))
    else:
        frame = Matrix.Translation((x, y, z))
    with p.placed(frame):
        p.lathe([(r * .86, 0), (r, h * .30), (r, h * .70), (r * .86, h)], 8, 'primary', cap_start=True,
                cap_end=True, ao=.02)
        for t in (.14, .86):
            hoop = r * (.89 if t < .5 else .89) + .012
            p.lathe([(hoop, h * t - .03), (hoop, h * t + .03)], 8, 'metal')


def _barrels(p):
    _barrel(p, -.40, 0, 0, .30, .86)
    _barrel(p, .26, -.12, 0, .28, .80)
    _barrel(p, 0, .42, 0, .26, .74, lying=True)
    _block(p, .58, .36, 0, .10, .40, .40, 'secondary', cap_start=False)
    p.lathe([(.15, .10), (.17, .22), (.15, .34)], 6, 'primary', center=(.58, 0, .36), cap_start=True, cap_end=True)


def _trough(p):
    _block(p, 0, 0, 0, .24, 1.60, .32, 'primary', bevel=.012, ao=-.02)
    _block(p, 0, 0, .24, .26, 1.50, .24, 'secondary', cap_start=False)
    for k in range(5):
        x = -.62 + k * .31
        p.lathe([(.10, .22), (.16, .32), (.11, .44)], 5, 'hair', center=(x, 0, .02 * (k % 2)), cap_end=True,
                ao=.04 * (k % 2))
        region = ('accent', 'eye', 'skin')[k % 3]
        for dx, dz in ((-.06, -.06), (.07, .04)):
            p.lathe([(.04, .42), (.05, .46)], 4, region, center=(x + dx, 0, dz), cap_end=True)
    for side in (-1, 1):
        _block(p, side * .58, .17, -.20, .10, .06, .10, 'secondary', cap_start=False)


def _oriel(p):
    """A timber oriel on carved brackets. Its back is at Z=0. It projects toward -Z."""
    plan = [(-.85, 0), (-.60, -.58), (.60, -.58), (.85, 0)]
    low, high = .55, 1.95
    # A tapered corbel carries the bay.
    p.loft([[V(x * .55, 0, z * .30) for x, z in plan], [V(x, low, z) for x, z in plan]], 'primary', closed=False,
           toward=V(0, -.4, -1), ao=-.06)
    _wedge(p, [(x, low, z) for x, z in plan], 'primary', bottom=low - .06)
    p.loft([[V(x, low, z) for x, z in plan], [V(x, low + .38, z) for x, z in plan]], 'skin', closed=False,
           toward=V(0, 0, -1))
    p.loft([[V(x, high - .10, z) for x, z in plan], [V(x, high, z) for x, z in plan]], 'secondary', closed=False,
           toward=V(0, 0, -1))
    for (x0, z0), (x1, z1) in zip(plan, plan[1:]):
        for t0, t1 in ((0, .08), (.92, 1)):
            a = V(x0 + (x1 - x0) * t0, 0, z0 + (z1 - z0) * t0)
            b = V(x0 + (x1 - x0) * t1, 0, z0 + (z1 - z0) * t1)
            p.loft([[a + V(0, low + .38, 0), b + V(0, low + .38, 0)], [a + V(0, high - .10, 0), b + V(0, high - .10, 0)]],
                   'secondary', closed=False, toward=V(0, 0, -1))
        a = V(x0 + (x1 - x0) * .08, 0, z0 + (z1 - z0) * .08)
        b = V(x0 + (x1 - x0) * .92, 0, z0 + (z1 - z0) * .92)
        p.loft([[a + V(0, low + .38, 0), b + V(0, low + .38, 0)], [a + V(0, high - .10, 0), b + V(0, high - .10, 0)]],
               'eye', closed=False, toward=V(0, 0, -1), ao=.10)
        mid = a.lerp(b, .5)
        _block(p, mid.x, mid.z - .01, low + .38, high - .10, .04, .04, 'secondary', cap_start=False, cap_end=False)
    # A hipped cap under a lead finial.
    eaves = [V(x * 1.08, high, z * 1.12 - .02) for x, z in plan]
    p.loft([eaves, [V(0, high + .62, -.05)] * 4], 'hair', closed=False, toward=V(0, 1, -1), ao=.04)
    p.prism((0, high + .55, -.05), (0, high + .85, -.05), .03, .01, 4, 'metal', up=Z, cap_start=False)
    for side in (-1, 1):
        _rod(p, (side * .50, .10, -.04), (side * .55, low - .04, -.50), .04, 'secondary')


# ---- roof variants ----------------------------------------------------------------

def _bay_variant(p, kind):
    """The country bay roof in other coverings.

    Slate, tile and shingle use a hipped cover with four lapped courses
    and no dormer. A lap has only its sloped top face, so no upright face
    stands at eye level beside a terrace walk. Slate adds ridge finials
    and tile a spirelet.
    """
    if kind == 'thatch_aged':
        _bay_roof(p, 'thatch')
        return
    rise, t = 1.75, .14
    e = [V(-2.30, t, -2.30), V(2.30, t, -2.30), V(2.30, t, 2.30), V(-2.30, t, 2.30)]
    r = [V(-.70, rise, 0), V(.70, rise, 0)]
    for k, outline in enumerate(([e[0], e[1], r[1], r[0]], [e[2], e[3], r[0], r[1]], [e[3], e[0], r[0]],
                                 [e[1], e[2], r[1]])):
        _slab(p, outline, t, 'eye', ao=-.02 + .03 * (k % 2))
        # A darker band of eaves courses runs along the foot of each slope.
        a, b = outline[0], outline[1]
        top_a, top_b = (outline[2], outline[2]) if len(outline) == 3 else (outline[3], outline[2])
        lift = V(0, .012, 0)
        p.face([p.vert(v + lift) for v in (a, b, b.lerp(top_b, .18), a.lerp(top_a, .18))], 'hair',
               toward=V(0, 1, 0), ao=-.04)
        # Each course is a lap whose lower edge stands proud of the slope. Only the top face is drawn,
        # so no upright face stands at eye level beside a terrace walk.
        for k, f in enumerate((.18, .36, .54, .72)):
            g = f + .18
            shade = (a.lerp(top_a, f - .035), b.lerp(top_b, f - .035), b.lerp(top_b, f), a.lerp(top_a, f))
            p.face([p.vert(v + V(0, .008, 0)) for v in shade], 'hair', toward=V(0, 1, 0), ao=-.06)
            lap = (a.lerp(top_a, f) + V(0, .045, 0), b.lerp(top_b, f) + V(0, .045, 0),
                   b.lerp(top_b, g) + V(0, .006, 0), a.lerp(top_a, g) + V(0, .006, 0))
            p.face([p.vert(v) for v in lap], 'eye', toward=V(0, 1, 0), ao=.05 - .03 * (k % 2))
    p.prism((-.74, rise + .02, 0), (.74, rise + .02, 0), .09, .09, 4, 'primary', up=Y)
    for z in (-.35, .35):
        _block(p, 0, z, 0, .14, 4.70, .14, 'secondary')
    # The stack rises through the ridge, clear of the slopes beside a walk.
    _block(p, -.45, 0, 1.40, 2.30, .50, .46, 'skin', ao=-.02, cap_start=False)
    _block(p, -.45, 0, 2.30, 2.42, .60, .56, 'skin', ao=.08)
    if kind == 'slate':
        for x in (-.74, .74):
            p.lathe([(.06, 1.80), (.09, 1.92), (.02, 2.18)], 4, 'metal', center=(x, 0, 0), cap_start=True,
                    cap_end=True)
    elif kind == 'tile':
        # A small timber spirelet rides the ridge.
        _block(p, .40, 0, 1.70, 2.12, .40, .40, 'primary', cap_start=False)
        p.lathe([(.32, 2.12)], 4, 'eye', center=(.40, 0, 0), phase=pi / 4, cap_start=True,
                tip_end=V(.40, 2.95, 0))
        p.prism((.40, 2.90, 0), (.40, 3.20, 0), .02, .02, 4, 'metal', up=Z)


def _town_variant(p, kind):
    """River town roofs in other coverings, with a dormer, a spirelet or a finial."""
    ports = {'ridge_tile': 'ns', 'ridge_slate': 'ns', 'hip_tile': 'n', 'pavilion_copper': '',
             'pavilion_shingle': ''}[kind]
    _roof(p, ports)

    def slope(x):
        return .12 + 1.20 * (x + 2) / 2
    if kind in ('ridge_tile', 'hip_tile'):
        _dormer(p, -1.55, -.55, 0 if kind == 'ridge_tile' else -.60, slope(-1.55), .98, 1.26, .42)
    if kind == 'ridge_slate':
        for z in (-1.98, 1.98):
            p.lathe([(.07, 1.30), (.09, 1.42), (.02, 1.66)], 4, 'metal', center=(0, 0, z), cap_start=True,
                    cap_end=True)
    if kind == 'pavilion_copper':
        _block(p, 0, 0, 1.05, 1.80, .62, .62, 'skin', cap_start=False)
        for x in (-.32, .32):
            _block(p, x, 0, 1.38, 1.66, .02, .22, 'metal', cap_start=False, cap_end=False)
        p.lathe([(.48, 1.80)], 4, 'eye', phase=pi / 4, cap_start=True, tip_end=V(0, 2.95, 0))
        p.prism((0, 2.90, 0), (0, 3.25, 0), .025, .025, 4, 'metal', up=Z)
        _section(p, [(0, 3.20), (.30, 3.14), (0, 3.06)], -.01, .01, 'accent')
    if kind == 'pavilion_shingle':
        p.lathe([(.08, 1.30), (.10, 1.38), (.03, 1.52)], 6, 'metal', cap_start=True, cap_end=True)


def _spire_variant(p, kind):
    _spire(p, 'lantern' if kind == 'lantern_copper' else 'bell')


# ---- landmarks ------------------------------------------------------------------

AXLE = 2.35
WHEEL_R = 2.15


def prop_medieval_env_grand_waterwheel(part):
    contract = make_contract(['base', 'wheel'], {'base': None, 'wheel': 'base'},
                             {'base': [0, 0, 0], 'wheel': [0, AXLE, 0]})
    p = part
    with part.skinned(pk.rigid(base=1.0)):
        # Two battered piers carry the axle bearings over the wheel pit.
        for side in (-1, 1):
            z = side * .78
            _block(p, 0, z, 0, AXLE - .10, .64, .40, 'skin', taper=(.72, 1), ao=-.04)
            _block(p, 0, z, AXLE - .10, AXLE + .12, .44, .46, 'primary', ao=.06)
            _block(p, 0, z, 0, .30, .80, .50, 'skin', cap_start=False, ao=-.08)
        p.prism((0, AXLE, -1.02), (0, AXLE, 1.02), .10, .10, 6, 'metal', up=Y)
        # A stone lip keeps the tail race in the pit.
        for side in (-1, 1):
            _block(p, side * 2.30, 0, 0, .34, .30, 1.36, 'skin', cap_start=False, ao=-.06)
    with part.skinned(pk.rigid(wheel=1.0)):
        with part.placed(Matrix.Translation((0, AXLE, 0)) @ Matrix.Rotation(pi / 2, 4, 'X')):
            # Inside this frame local Y runs along the axle (world Z).
            r0, r1 = WHEEL_R - .16, WHEEL_R
            for y0, y1 in ((-.42, -.34), (.34, .42)):
                rim = [(r0, y0), (r1, y0), (r1, y1), (r0, y1)]
                p.lathe(rim + [rim[0]], 12, 'primary', band_regions=['primary', 'secondary', 'primary', 'secondary'])
            for k in range(12):
                with p.placed(Matrix.Rotation(k * tau / 12 + pi / 12, 4, 'Y')):
                    p.box((WHEEL_R - .14, 0, 0), (.30, .70, .05), 'primary', ao=.03 * (k % 2),
                          cap_start=False, cap_end=False)
                    p.box((WHEEL_R - .26, 0, .07), (.05, .70, .16), 'secondary', cap_start=False, cap_end=False)
            for y in (-.38, .38):
                for k in range(3):
                    with p.placed(Matrix.Rotation(k * pi / 3, 4, 'Y')):
                        p.box((0, y, 0), (2 * r0, .07, .09), 'secondary')
            p.lathe([(.22, -.46), (.22, .46)], 8, 'secondary', cap_start=True, cap_end=True)
            for y in (-.46, .46):
                p.lathe([(.25, y - .03), (.25, y + .03)], 8, 'metal')
    return contract


def _waterwheel_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 7.2, 24, lambda u, _t: {
            'wheel': {'rot': (0.0, 0.0, -u * tau)},
        }),
    ]


def _millrace(p):
    """A raised timber flume that brings the head race over the wheel."""
    water = AXLE + WHEEL_R + .16
    floor = water - .12
    _block(p, 0, 0, floor - .10, floor, 4.0, .72, 'primary', ao=-.04)
    for side in (-1, 1):
        _block(p, 0, side * .34, floor - .10, water + .14, 4.0, .08, 'primary', ao=.02)
    _block(p, 0, 0, water - .04, water, 3.98, .60, 'eye', cap_start=False)
    for x in (-1.98, -.66, .66, 1.98):
        for side in (-1, 1):
            _block(p, x, side * .40, floor - .12, water + .18, .08, .06, 'secondary', cap_start=False)
    # Two trestles stand under the flume.
    for x in (-1.30, 1.30):
        for side in (-1, 1):
            _rod(p, (x, 0, side * .62), (x, floor - .10, side * .26), .07, 'secondary', caps=True)
        _block(p, x, 0, floor - .26, floor - .10, .16, .96, 'secondary')
        _rod(p, (x, .50, -.56), (x, floor - .40, .34), .045, 'secondary')
        _block(p, x, 0, 0, .14, .30, 1.40, 'skin', cap_start=False, ao=-.06)
    # A sluice board stands in the head of the flume.
    _block(p, -1.85, 0, water - .02, water + .44, .06, .64, 'secondary')
    _block(p, -1.85, 0, water + .44, water + .52, .10, .90, 'primary')
    # Water spills from the open end onto the buckets.
    _section(p, [(2.0, water), (2.14, water - .02), (2.20, water - .40), (2.02, water - .30)], -.26, .26, 'eye')


def _siege_tower(p):
    from props_environment_medieval_castle import _spoked_wheel
    base, deck = .52, 6.80
    low, high = 1.30, 1.00
    # Heavy iron-bolted timber chassis on four 8-spoked iron-rimmed wheels.
    for side in (-1, 1):
        _block(p, 0, side * 1.05, .34, .58, 3.04, .28, 'secondary', cap_start=False)
        _block(p, side * 1.10, 0, .30, .56, .26, 2.74, 'secondary', cap_start=False)
        p.prism((-1.58, .46, side * 1.05), (1.58, .46, side * 1.05), .07, .07, 6, 'metal', up=Y)
        for z in (-1.05, 1.05):
            _spoked_wheel(p, side * 1.54, .46, z, .46, .16, spokes=8, n=10, bands=True)
            _block(p, side * 1.10, z, .34, .60, .30, .32, 'metal', cap_start=False)
    # Multi-plank horizontal staggered siding tiers tapering to the fighting deck.
    tiers = ((base, 2.60, low, low - .10, 'primary'),
             (2.60, 4.70, low - .10, low - .20, 'skin'),
             (4.70, deck, low - .20, high, 'primary'))
    for y0, y1, r0, r1, reg in tiers:
        for k in range(4):
            f0, f1 = k / 4, (k + 1) / 4
            ya, yb = y0 + (y1 - y0) * f0, y0 + (y1 - y0) * f1
            ra = r0 + (r1 - r0) * f0 + (.032 if k % 2 else 0)
            rb = r0 + (r1 - r0) * f1 + (.032 if k % 2 else 0)
            ring_a = [V(x * ra, ya, z * ra) for x, z in ((1, -1), (1, 1), (-1, 1), (-1, -1))]
            ring_b = [V(x * rb, yb, z * rb) for x, z in ((1, -1), (1, 1), (-1, 1), (-1, -1))]
            p.loft([ring_a, ring_b], reg, ao=.05 if k % 2 else -.05)
    # Heavy projecting storey ledgers and iron corner reinforcement plates at every tier.
    for y, r in ((2.60, low - .08), (4.70, low - .18), (deck - .06, high + .04)):
        _block(p, 0, 0, y - .14, y + .02, 2 * r + .16, 2 * r + .16, 'secondary', cap_start=False, cap_end=False, ao=.04)
        for sx in (-1, 1):
            for sz in (-1, 1):
                _block(p, sx * (r + .06), sz * (r + .06), y - .16, y + .04, .22, .22, 'metal', cap_start=False)
    # Heavy chamfered corner posts and mid-tier diagonal X-bracing framing all four faces.
    for sx in (-1, 1):
        for sz in (-1, 1):
            _rod(p, (sx * (low + .06), .30, sz * (low + .06)), (sx * (high + .08), deck + .92, sz * (high + .08)),
                 .095, 'secondary')
    for face in range(4):
        with _turned(p, face * pi / 2):
            # Diagonal timber braces on middle and upper storeys.
            for y0, y1, r0, r1 in ((2.64, 4.62, low - .07, low - .17), (4.74, deck - .12, low - .17, high + .02)):
                for side in (-1, 1):
                    _rod(p, (side * (r0 - .14), y0, -r0 - .03), (-side * (r1 - .14), y1, -r1 - .03), .042, 'secondary')
            # Framed arrow loops with dark embrasures and iron crossbars on the upper faces.
            for y, r in ((3.45, low - .14), (5.50, low - .24)):
                _block(p, 0, -r - .03, y - .04, y + .62, .24, .06, 'secondary', ao=-.02)
                p.face([p.vert(V(x, yy, -r - .062)) for x, yy in
                        ((-.065, y), (.065, y), (.065, y + .56), (-.065, y + .56))],
                       'eye', toward=V(0, 0, -1), ao=.14)
                _block(p, 0, -r - .065, y + .26, y + .30, .14, .02, 'metal')
    # Fighting deck with overhanging corbel struts and staggered plank hoarding parapet.
    _block(p, 0, 0, deck - .06, deck + .08, 2 * high + .36, 2 * high + .36, 'primary', cap_start=False)
    for face in range(4):
        with _turned(p, face * pi / 2):
            for x in (-.72, 0.0, .72):
                _rod(p, (x, deck - .62, -high + .02), (x, deck - .04, -high - .16), .045, 'secondary')
            for x in (-.64, .64):
                _block(p, x, -high - .10, deck + .08, deck + .92, .50, .11, 'primary', cap_start=False, ao=.03)
                _block(p, x, -high - .12, deck + .88, deck + .95, .54, .14, 'secondary', ao=.06)
            _block(p, 0, -high - .10, deck + .08, deck + .44, .80, .11, 'secondary', cap_start=False, cap_end=False)
    # Hinged planked boarding drawbridge with iron hinges, horizontal cleats, iron-ring chains & upper winch drum.
    with p.placed(Matrix.Translation((0, 4.95, -low - .04)) @ Matrix.Rotation(-.22, 4, 'X')):
        for k, x in enumerate((-.42, -.14, .14, .42)):
            _block(p, x, -.06, 0, 2.16 + .05 * (k % 2), .26, .09, 'primary' if k % 2 else 'hair',
                   cap_start=False, ao=.04 * (k % 2) - .02)
        for y in (.36, 1.06, 1.76):
            _block(p, 0, -.12, y, y + .09, 1.20, .045, 'secondary', cap_start=False)
            for bx in (-.46, 0.0, .46):
                _block(p, bx, -.15, y + .02, y + .07, .06, .025, 'metal')
        for x in (-.46, .46):
            _block(p, x, -.06, -.04, .26, .11, .16, 'metal', cap_start=False)
    # Upper bridge winch drum and iron draw chains with shackle links.
    p.prism((-.72, deck + .72, -high - .08), (.72, deck + .72, -high - .08), .07, .07, 6, 'secondary', up=Y)
    for x in (-.56, .56):
        a = V(x, deck + .72, -high - .12)
        b = V(x, 6.95, -low - .54)
        _rod(p, a, b, .018, 'metal', n=4)
        for f in (.25, .55, .82):
            q = a.lerp(b, f)
            p.box(q, (.045, .045, .045), 'metal')
    p.prism((.95, deck + .86, .95), (.95, deck + 2.14, .95), .032, .026, 4, 'secondary', up=Z, cap_start=False)
    _flag(p, 1.25, deck + 2.10, .95, .64, .44, 'accent', near=.94, far=.96)


def _trebuchet(p):
    from props_environment_medieval_castle import _spoked_wheel
    pivot = V(0, 4.30, 0)
    # Heavy timber A-frame with iron gusset plates, bolted straps, diagonal knee braces and planked deck.
    for side in (-1, 1):
        x = side * .95
        _block(p, x, -.20, 0, .28, .28, 5.04, 'secondary', ao=-.04, cap_start=False)
        for z in (-1.60, 1.60):
            _rod(p, (x, .24, z), (x, pivot.y - .06, 0), .105, 'primary')
            _block(p, x, z, .24, .44, .32, .32, 'metal', cap_start=False)
        _rod(p, (x, .24, 0), (x, pivot.y - .10, 0), .095, 'primary')
        _rod(p, (x, .26, -2.40), (x, 2.25, -.80), .068, 'primary')
        _rod(p, (x, .26, 2.30), (x, 2.25, .80), .068, 'primary')
        _rod(p, (x, 1.55, -1.10), (x, 1.55, 1.10), .06, 'secondary')
        _rod(p, (x, 2.85, -.62), (x, 2.85, .62), .05, 'secondary')
        # Iron reinforcement bands along uprights and pivot bearing housing.
        for sy in (1.10, 2.25, 3.35):
            _block(p, x, 0, sy, sy + .10, .26, .26, 'metal', cap_start=False, cap_end=False)
        _block(p, x, 0, pivot.y - .20, pivot.y + .16, .34, .46, 'metal')
    for z in (-2.40, -1.20, -.40, .60, 1.60):
        _block(p, 0, z, .04, .26, 2.18, .24, 'secondary', cap_start=False)
    # Planked walkway deck between the frame soles.
    for k in range(6):
        _block(p, 0, -.25 + k * .32, .26, .31, 1.68, .26, 'primary', cap_start=False, ao=.03 * (k % 2))
    p.prism((-1.20, pivot.y, 0), (1.20, pivot.y, 0), .11, .11, 8, 'metal', up=Y)
    # Cocked throwing arm with forged iron bands, collar straps and release prong.
    long_end, short_end = V(0, .90, -5.0), V(0, 5.42, 1.25)
    p.prism(short_end, long_end, .175, .082, 5, 'primary', up=X)
    for t in (.12, .24, .38, .54, .72):
        q = short_end.lerp(long_end, t)
        p.prism(q, q + (long_end - short_end).normalized() * .11, .215 - .105 * t, .215 - .105 * t, 5,
                'metal', up=X, cap_start=False, cap_end=False)
    p.prism(long_end, long_end + V(0, -.06, -.16), .028, .012, 4, 'metal', up=Y)
    for side in (-1, 1):
        _rod(p, (side * .22, short_end.y, short_end.z), (side * .50, 4.30, 1.45), .042, 'metal')
        _block(p, side * .22, short_end.z, short_end.y - .12, short_end.y + .12, .12, .22, 'metal')
    # Staggered-plank trapezoidal counterweight hopper with iron corner angles, straps and stone heap.
    for k in range(4):
        y0, y1 = 3.20 + k * .27, 3.45 + k * .27
        w = 1.38 - .09 * k + (.04 if k % 2 else 0)
        d = 1.16 - .07 * k
        _block(p, 0, 1.45, y0, y1, w, d, 'primary' if k % 2 else 'secondary',
               cap_start=k == 0, cap_end=k == 3, ao=.04 * (k % 3) - .04)
    for y in (3.32, 3.68, 4.04):
        _block(p, 0, 1.45, y, y + .06, 1.42, 1.20, 'metal', cap_start=False, cap_end=False)
    for sx in (-1, 1):
        for sz in (-1, 1):
            _block(p, sx * .64, 1.45 + sz * .54, 3.20, 4.28, .10, .10, 'metal')
    for x, z, r in ((-.34, 1.30, .23), (.32, 1.58, .21), (.02, 1.44, .25), (-.12, 1.64, .19),
                    (.24, 1.24, .18), (-.36, 1.56, .17), (.36, 1.34, .16)):
        p.lathe([(r * .85, 4.24), (r, 4.40)], 5, 'skin', center=(x, 0, z), tip_end=V(x, 4.58, z), ao=.04)
    # Multi-strand sling, leather pouch and iron-cleated planked launch trough.
    pouch = V(0, .40, -3.70)
    for side in (-1, 1):
        _rod(p, long_end, pouch + V(side * .15, .10, 0), .016, 'secondary', n=4)
        _rod(p, long_end + V(0, .04, .10), pouch + V(side * .12, .05, -.05), .012, 'skin', n=3)
    p.lathe([(.14, .30), (.22, .42)], 6, 'skin', center=(pouch.x, 0, pouch.z), cap_start=True,
            tip_end=V(pouch.x, .58, pouch.z), ao=.04)
    _block(p, 0, -3.70, 0, .08, .78, 3.00, 'primary', cap_start=False)
    for x in (-.38, .38):
        _block(p, x, -3.70, 0, .32, .11, 3.00, 'secondary', cap_start=False)
    for zt in (-4.80, -3.70, -2.60):
        _block(p, 0, zt, .06, .12, .90, .10, 'metal', cap_start=False)
    # Twin 8-spoked windlass wheels with iron ratchet gear, pawl and haul rope.
    p.prism((-.98, .92, 2.10), (.98, .92, 2.10), .10, .10, 6, 'primary', up=Y)
    p.prism((-.45, .92, 2.10), (-.36, .92, 2.10), .18, .18, 8, 'metal', up=Y)
    _rod(p, (0, .94, 2.10), (0, .96, -4.85), .020, 'skin', n=4)
    for x in (-.80, .80):
        _spoked_wheel(p, x, .92, 2.10, .48, .09, spokes=8, n=10, bands=True)
        _block(p, x, 2.10, 0, .92, .15, .15, 'secondary', cap_start=False)
        _block(p, x, 2.10, .84, .98, .19, .19, 'metal', cap_start=False)



def _tracery_front(p):
    """A gothic church front with a rose window over a three-order portal. Back at Z=0."""
    w, eave, peak, t = 6.40, 6.10, 9.30, .60
    door, spring, head = .72, 2.20, 3.60
    # The wall stands round an open portal: two piers, a head course and the gable.
    for side in (-1, 1):
        _section(p, [(side * door, 0), (side * w / 2, 0), (side * w / 2, eave), (side * door, eave)][::side], -t, 0,
                 'skin', ao=-.02)
        _block(p, side * (w / 2 + door) / 2, -t - .06, 0, .40, w / 2 - door - .26, .14, 'primary', cap_start=False,
               ao=-.08)
    _section(p, [(-door, head), (door, head), (door, eave), (-door, eave)], -t, 0, 'skin', ao=-.02)
    _section(p, [(-w / 2, eave), (w / 2, eave), (0, peak)], -t, 0, 'skin', ao=-.02)
    arch = _pointed(0, spring, door, 1.15, 4)
    for z, toward in ((-t, V(0, 0, -1)), (0, V(0, 0, 1))):
        for a, b in zip(arch, arch[1:]):
            corner = (-door, head) if a[0] < 0 or b[0] < 0 else (door, head)
            p.face([p.vert(V(x, y, z)) for x, y in (corner, a, b)], 'skin', toward=toward)
    p.loft([[V(x, y, -t) for x, y in arch], [V(x, y, 0) for x, y in arch]], 'primary', closed=False,
           toward=V(0, -1, 0), ao=-.06)
    _block(p, 0, -t - .05, 3.92, 4.06, w, .12, 'primary', ao=.06)
    # Raking copings with crockets climb to a gilded cross.
    for side in (-1, 1):
        a, b = V(side * (w / 2 + .06), eave - .04, -t / 2), V(0, peak + .06, -t / 2)
        p.prism(a, b, .16, .16, 4, 'primary', up=Z, cap_start=False, cap_end=False)
        for k in range(1, 4):
            q = a.lerp(b, k / 4) + V(0, .14, 0)
            p.prism(q, q + V(-side * .10, .26, -.06), .07, .01, 4, 'primary', up=Z, cap_start=False, cap_end=False)
    _block(p, 0, -t / 2, peak, peak + .30, .26, .26, 'primary', cap_start=False)
    _block(p, 0, -t / 2, peak + .30, peak + 1.10, .08, .08, 'metal', cap_start=False)
    _block(p, 0, -t / 2, peak + .78, peak + .86, .44, .08, 'metal')
    # The portal: three pointed orders on shafts, oak doors and a tympanum.
    for k, (half, band) in enumerate(((.72, .14), (.86, .14), (1.00, .14))):
        near = -t - .06 - k * .10
        _arch_band(p, 0, 2.20, half, 1.15 + k * .08, band, near, near + .14, 'primary' if k % 2 else 'skin',
                   ao=.04 * k)
        for side in (-1, 1):
            x = side * (half + band / 2)
            p.prism((x, .40, near + .07), (x, 2.20, near + .07), .07, .07, 4, 'primary' if k % 2 == 0 else 'skin',
                    up=Z, cap_start=False, cap_end=False)
    _section(p, [(-.18, 3.70), (.18, 3.70), (.18, 3.80), (-.18, 3.80)], -t - .05, -t - .03, 'accent')
    # The rose: blue glass, a moulded ring, six spokes and a ruby centre.
    cy, rose = 5.85, 1.22
    p.prism((0, cy, -t + .02), (0, cy, -t - .02), rose, rose, 12, 'eye', up=Y, ao=.12, cap_end=False)
    outer = [V(rose * cos(k * tau / 12) * 1.12, cy + rose * sin(k * tau / 12) * 1.12, -t - .10) for k in range(12)]
    inner = [V(rose * cos(k * tau / 12) * .96, cy + rose * sin(k * tau / 12) * .96, -t - .10) for k in range(12)]
    p.loft([outer, inner], 'primary', toward=V(0, 0, -1), ao=.04)
    p.loft([[v + V(0, 0, .10) for v in outer], outer], 'primary', toward=V(0, 0, -1), ao=-.04)
    for k in range(3):
        with p.placed(Matrix.Translation((0, cy, -t - .06)) @ Matrix.Rotation(k * pi / 3 + pi / 6, 4, 'Z')):
            _block(p, 0, 0, -.05, .05, rose * 1.94, .08, 'skin', cap_start=False, cap_end=False)
    p.prism((0, cy, -t - .03), (0, cy, -t - .12), .34, .34, 8, 'accent', up=Y, cap_start=False)
    p.prism((0, cy, -t - .10), (0, cy, -t - .14), .14, .14, 6, 'metal', up=Y, cap_start=False)
    # Two lancets flank the portal under hood moulds.
    for side in (-1, 1):
        x = side * 2.05
        _section(p, [(x - .30, 1.30)] + [(x + px, py) for px, py in _pointed(0, 3.20, .30, .62, 2)] +
                 [(x + .30, 1.30)], -t - .02, -t + .02, 'eye', ao=.12)
        _block(p, x, -t - .03, 1.30, 3.60, .05, .04, 'secondary', cap_start=False, cap_end=False)
        _arch_band(p, x, 3.20, .30, .62, .10, -t - .08, -t, 'primary', n=2)
        _block(p, x, -t - .08, 1.20, 1.30, .76, .14, 'primary', cap_start=False)


def _tracery_buttress(p):
    """A stepped buttress under a crocketed pinnacle. Its back is at Z=0."""
    _block(p, 0, -.55, 0, 3.80, .62, 1.10, 'skin', ao=-.02)
    _wedge(p, [(-.31, 3.80, -1.10), (.31, 3.80, -1.10), (.31, 4.20, -.40), (-.31, 4.20, -.40)], 'primary', bottom=3.80)
    _block(p, 0, -.40, 3.80, 6.70, .52, .80, 'skin', ao=.02)
    _wedge(p, [(-.26, 6.70, -.80), (.26, 6.70, -.80), (.26, 7.00, -.20), (-.26, 7.00, -.20)], 'primary', bottom=6.70)
    for y in (1.40, 5.20):
        _block(p, 0, -.55 if y < 3.8 else -.40, y, y + .10, .66, 1.14 if y < 3.8 else .84, 'primary', ao=.06)
    # A gabled niche with a saint stands on the lower stage.
    _block(p, 0, -1.12, 1.70, 3.10, .40, .04, 'eye', ao=.16)
    p.lathe([(.10, 1.72), (.13, 2.30), (.10, 2.70), (.08, 2.92)], 5, 'primary', center=(0, 0, -1.18),
            cap_start=True, cap_end=True)
    _section(p, [(-.26, 3.10), (.26, 3.10), (0, 3.45)], -1.16, -1.10, 'primary')
    # The pinnacle: a shaft, four gablets, a spire with crockets and a finial.
    _block(p, 0, -.40, 7.00, 7.80, .40, .40, 'skin', cap_start=False)
    for face in range(4):
        with _turned(p, face * pi / 2, 0, 0, -.40):
            _section(p, [(-.22, 7.70), (.22, 7.70), (0, 8.10)], -.22, -.18, 'primary')
    p.lathe([(.28, 7.80)], 4, 'skin', center=(0, 0, -.40), phase=pi / 4, cap_start=True, tip_end=V(0, 9.60, -.40),
            ao=.04)
    for k in range(3):
        y = 8.15 + k * .45
        r = .24 * (9.60 - y) / 1.80
        for face in range(4):
            a = face * pi / 2
            q = V(r * cos(a), y, -.40 + r * sin(a))
            p.prism(q, q + V(.12 * cos(a), .16, .12 * sin(a)), .045, .005, 3, 'primary', up=Y, cap_start=False,
                    cap_end=False)
    p.lathe([(.06, 9.55), (.09, 9.65), (.02, 9.85)], 4, 'metal', center=(0, 0, -.40), cap_end=True)


ENVIRONMENT_PROPS = (
    *_family(_bookcase, [('grand_bookcase', 'Hall Bookcase')]),
    *_family(_armour_stand, [('grand_armour', 'Suit of Armour on a Stand')]),
    *_family(_trophy, [('grand_trophy', 'Shield, Swords and Stag Trophy')]),
    *_family(_chandelier, [('grand_chandelier', 'Iron Ring Chandelier')]),
    *_family(_feast_table, [('grand_feast_table', 'Banquet Feast Table')]),
    *_family(_runner, [('grand_runner', 'Long Hall Runner')]),
    *_family(_gallery, [('grand_gallery', 'Minstrels Gallery')]),
    *_family(_wall_shelf, [('grand_wall_shelf', 'Hanging Wall Shelf')]),
    *_family(_hanging, [('grand_hanging', 'Dyed Wall Hanging')]),
    *_family(_bunting, [('grand_bunting', 'Festival Bunting')]),
    *_family(_clothesline, [('grand_clothesline', 'Washing Line')]),
    *_family(_crates, [('grand_crates', 'Crate and Sack Stack')]),
    *_family(_barrels, [('grand_barrels', 'Barrel Stack')]),
    *_family(_trough, [('grand_trough', 'Flower Trough')]),
    *_family(_oriel, [('grand_oriel', 'Timber Oriel Bay')]),
    *_family(_bay_variant, [(f'grand_bay_roof_{k}', label, k) for k, label in (
        ('slate', 'Blue Slate Bay Roof'), ('tile', 'Terracotta Bay Roof with Spirelet'),
        ('shingle', 'Brown Shingle Bay Roof'), ('thatch_aged', 'Weathered Thatch Bay Roof'))]),
    *_family(_town_variant, [(f'grand_roof_{k}', label, k) for k, label in (
        ('ridge_tile', 'Terracotta Ridge with Dormer'), ('ridge_slate', 'Blue Slate Ridge with Finials'),
        ('hip_tile', 'Terracotta Hipped End with Dormer'), ('pavilion_copper', 'Copper Pavilion with Spirelet'),
        ('pavilion_shingle', 'Shingle Pavilion with Finial'))]),
    *_family(_spire_variant, [(f'grand_{k}', label, k) for k, label in (
        ('lantern_copper', 'Copper Lantern Spire'), ('bell_copper', 'Copper Bell Turret'))]),
    *_family(_drum_roof, [('grand_drum_roof_copper', 'Copper Drum Tower Roof')]),
    *_family(_millrace, [('grand_millrace', 'Raised Mill Flume')]),
    *_family(_siege_tower, [('grand_siege_tower', 'Rolling Siege Tower')]),
    *_family(_trebuchet, [('grand_trebuchet', 'Great Trebuchet')]),
    *_family(_tracery_front, [('grand_tracery_front', 'Gothic Tracery Church Front')]),
    *_family(_tracery_buttress, [('grand_tracery_buttress', 'Buttress with Pinnacle')]),
)

ANIMATED_PROPS = (
    (prop_medieval_env_grand_waterwheel, _waterwheel_clips, 'Overshot Waterwheel'),
)
