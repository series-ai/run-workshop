"""Village dressing: timber-frame fronts, foliage, street props, skyline pieces and stone detail.

All dimensions are in metres. Y is up. Every module starts at local Y=0.
The build centres each prop on its X/Z bounds. A layout must add that
offset when it puts a dressing on the prop it dresses.

Dressings use the frame of the prop they dress:
- The jetty dressing fits the jettied upper storey of the keep precinct
  (`keep_upper_jetty`). Its builder frame is the storey frame moved
  0.62 m up, so put it 0.62 m below the storey. Its brackets stand
  under the jetty on the face of the storey below.
- The oriel dressing fits the oriel upper storey (`keep_upper_oriel`) in
  the storey frame.
- The front dressing fits the shuttered door frontage (`keep_front_door`)
  in the frontage frame.
- The curtain dressing fits the outer (+Z) face of a solid curtain walk
  cell (`ashlar_curtain`) in the cell frame.
- The siege dressings fit the rolling siege tower and the great trebuchet
  in their frames.

Free-standing pieces:
- Trees, shrubs, grass and the water edge stand on their base. The water
  edge sits on the water surface of a canal or river.
- The wall ivy, the wall lantern, the sconce and the shop signs hang on a
  wall face at Z=0 that looks toward -Z.
- The bartizan hangs on a wall corner. Its corbel foot is at Y=0. Its
  loops look toward -X/-Z, +X/-Z and -X/+Z, so its back is on the +X/+Z
  side.
- The quoin strips wrap a corner at the origin: one face looks toward -Z
  along +X, the other looks toward -X along +Z.
- The chimney and the weathervane stand on a ridge or a roof deck.
- The market stall, the handcart, the lamp post, the fence and the sacks
  stand on the street. Their working face looks toward -Z.
"""

from math import cos, pi, sin, tau

from mathutils import Matrix, Vector
from polykit import V, X, Y, Z
from props_environment_medieval import _block, _family, _wedge
import props_environment_medieval_craft as craft
from props_environment_medieval_castle import _bloom, _clump, _rope
from props_environment_medieval_finish import _section
from props_environment_medieval_keep import _front, _shell, _slab, _turned, _upper


# ---- shared helpers ------------------------------------------------------------

def _quad(p, points, region, toward, ao=0.0):
    toward = Vector(toward)
    if p._matrix is not None:
        toward = p._matrix.to_3x3() @ toward
    p.face([p.vert(Vector(q)) for q in points], region, ao=ao, toward=toward)


def _strip(p, a, b, face, width, region='secondary', depth=.035, ao=0.0):
    """A flat timber on a wall face at Z=`face` that looks toward -Z. `a` and `b` are (x, y) ends."""
    a, b = Vector((a[0], a[1], 0)), Vector((b[0], b[1], 0))
    d = (b - a).normalized()
    n = Vector((-d.y, d.x, 0))
    corners = [a + n * (width / 2), b + n * (width / 2), b - n * (width / 2), a - n * (width / 2)]
    front = [Vector((c.x, c.y, face - depth)) for c in corners]
    back = [Vector((c.x, c.y, face)) for c in corners]
    _quad(p, front, region, -Z, ao)
    _quad(p, [back[0], back[1], front[1], front[0]], region, n, ao)
    _quad(p, [back[3], back[2], front[2], front[3]], region, -n, ao)


def _pane(p, a, b, low, high, z, region='eye', ao=.06):
    """A flat pane at Z=`z` that looks toward -Z."""
    _quad(p, [(a, low, z), (b, low, z), (b, high, z), (a, high, z)], region, -Z, ao)


def _crown(p, x, y, z, r, h, region='hair', n=7, top='primary', ao=0.0, squash=1.0):
    """A faceted leaf mass. The lower band is darker and the sunlit top is lighter."""
    p.lathe([(r * .50, y), (r, y + h * .32), (r * .90, y + h * .66), (r * .42, y + h)], n, region,
            center=(x, 0, z), scale_z=squash, cap_start=True, cap_end=True,
            band_regions=[region, region, top], band_ao=[-.06 + ao, .02 + ao, .06 + ao])


def _lantern(p, x, y, z, size=1.0):
    """A hanging iron lantern with a lit glass body. `y` is the bottom of the lantern."""
    s = size
    _block(p, x, z, y, y + .05 * s, .18 * s, .18 * s, 'metal')
    _block(p, x, z, y + .05 * s, y + .27 * s, .13 * s, .13 * s, 'eye', ao=.1)
    for dx, dz in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        _block(p, x + dx * .075 * s, z + dz * .075 * s, y + .05 * s, y + .27 * s, .022 * s, .022 * s, 'metal',
               cap_start=False, cap_end=False)
    p.lathe([(.13 * s, y + .27 * s)], 4, 'metal', center=(x, 0, z), phase=pi / 4, cap_start=True,
            tip_end=V(x, y + .40 * s, z))
    p.lathe([(.025 * s, y + .40 * s), (.025 * s, y + .46 * s)], 4, 'metal', center=(x, 0, z), cap_end=True)


# ---- timber-frame dressings ---------------------------------------------------------

DROP = .62          # The jetty brackets reach this far below the upper storey.
JETTY_FACE = -2.25  # The plaster face of the jettied storey.


def _flower_box(p, x, width, low, face, depth=.20, blooms=5, front='primary'):
    """A planted window box on a wall face that looks toward -Z."""
    z = face - depth / 2
    _block(p, x, z, low, low + .18, width, depth, front, cap_start=False, ao=-.02)
    _quad(p, [(x - width / 2, low + .12, face - depth - .004), (x + width / 2, low + .12, face - depth - .004),
              (x + width / 2, low + .15, face - depth - .004), (x - width / 2, low + .15, face - depth - .004)],
          'secondary', -Z)
    for k in (-1, 1):
        _clump(p, x + k * width * .24, low + .16, z, width * .26, .26, 'hair', n=6, ao=.03 * k)
    for k in range(blooms):
        u = (k + .5) / blooms - .5
        region = ('accent', 'skin')[k % 2]
        _bloom(p, x + u * width * .86, low + .34 + .04 * (k % 2), z - .04 * (1 if k % 2 else -1), .06, region)


def _jetty_dress(p):
    """Close studding, braces, carved posts, brackets, window boxes and lit glass on a jetty front."""
    f = JETTY_FACE
    with p.placed(Matrix.Translation((0, DROP, 0))):
        # Close studding above the window heads, under a moulded rail.
        for k in range(13):
            x = -1.74 + k * .29
            _strip(p, (x, 1.84), (x, 2.28), f, .09)
        _strip(p, (-1.86, 1.80), (1.86, 1.80), f, .08, depth=.045, ao=.04)
        # The sill rail and short studs below it.
        _strip(p, (-1.86, .76), (1.86, .76), f, .07, depth=.04)
        for x in (-1.74, -1.52, -.50, .50, 1.52, 1.74):
            _strip(p, (x, .42), (x, .72), f, .08)
        for side in (-1, 1):
            # A chevron under the middle light and a long brace beside each window.
            _strip(p, (side * .42, .44), (0, .72), f, .07)
            _strip(p, (side * 1.82, .82), (side * 1.46, 1.72), f, .08)
            _strip(p, (side * .52, .80), (side * .52, 1.76), f, .08)
        # A lozenge fills the panel between the windows.
        lozenge = [(0, .88), (.34, 1.28), (0, 1.68), (-.34, 1.28)]
        for a, b in zip(lozenge, lozenge[1:] + lozenge[:1]):
            _strip(p, a, b, f, .07)
        # Glazing bars and warm lit glass in both windows.
        for a, b in ((-1.40, -.62), (.62, 1.40)):
            _pane(p, a + .02, b - .02, .82, 1.68, f + .024)
            _strip(p, (a, 1.34), (b, 1.34), f + .024, .035, depth=.012)
            _flower_box(p, (a + b) / 2, b - a + .06, .52, f - .02)
        # Carved corner posts with a capital, a painted boss and a dragon bracket.
        for side in (-1, 1):
            x = side * 1.99
            _block(p, x, -2.31, 0, 2.40, .16, .16, 'secondary', cap_start=False)
            _block(p, x, -2.31, 2.02, 2.20, .24, .22, 'primary', bevel=.02, ao=.06)
            p.plate(V(x, 1.20, -2.39), -Z, Y, .12, .26, .02, 'accent', shrink=.7)
            p.prism((x, -.58, -1.98), (x, .02, -2.31), .07, .05, 4, 'secondary', up=X, cap_start=False,
                    cap_end=False)
        # Moulded brackets carry the jetty joists.
        for x in (-1.0, 1.0):
            p.prism((x, -.56, -1.98), (x, -.04, -2.30), .055, .045, 4, 'secondary', up=X, cap_start=False,
                    cap_end=False)
            _block(p, x, -2.00, -.62, -.50, .12, .08, 'primary', cap_start=False)
        # A painted moulding runs along the bressumer.
        _quad(p, [(-2.05, .19, -2.394), (2.05, .19, -2.394), (2.05, .25, -2.394), (-2.05, .25, -2.394)], 'accent', -Z)


def _oriel_dress(p):
    """Close studding, braces, lit glass and window boxes on the oriel upper storey (`keep_upper_oriel`)."""
    f = -2.0
    for side in (-1, 1):
        for x in (.98, 1.70):
            _strip(p, (side * x, .30), (side * x, 2.28), f, .09)
        for x in (1.10, 1.25, 1.40, 1.55):
            _strip(p, (side * x, 1.66), (side * x, 2.26), f, .07)
        _strip(p, (side * .92, 1.62), (side * 1.86, 1.62), f, .07, depth=.04)
        _strip(p, (side * .92, .86), (side * 1.86, .86), f, .07, depth=.04)
        # A pair of braces fills the panel under each side light.
        _strip(p, (side * 1.04, .34), (side * 1.64, .82), f, .07)
        _strip(p, (side * 1.64, .34), (side * 1.04, .82), f, .07)
        _pane(p, side * 1.25 - .19, side * 1.25 + .19, 1.03, 1.57, f - .034)
        _flower_box(p, side * 1.25, .58, .78, f - .03, depth=.16, blooms=4)
    # Warm glass behind the oriel mullions.
    _pane(p, -.63, .63, .88, 1.68, -2.432)
    _quad(p, [(-.92, 1.97, -2.505), (.92, 1.97, -2.505), (.92, 2.02, -2.505), (-.92, 2.02, -2.505)], 'accent', -Z)


def _front_dress(p):
    """Close studding, a window box, a pentice, lit glass and a door lantern on a door frontage."""
    f = -.10
    for side in (-1, 1):
        for x in (.86, 1.56):
            _strip(p, (side * x, .67), (side * x, .95), f, .08)
        for x in (.80, 1.01, 1.22, 1.43):
            _strip(p, (side * x, 1.80), (side * x, 2.26), f, .08)
        _strip(p, (side * .72, 1.80), (side * 1.59, 1.80), f, .07, depth=.04)
        a, b = sorted((side * .92, side * 1.50))
        _pane(p, a + .02, b - .02, .97, 1.73, f + .022)
        _strip(p, (a, 1.38), (b, 1.38), f + .022, .035, depth=.012)
        # A painted pentice board sheds rain over each window.
        _slab(p, [(a - .08, 1.86, f - .34), (b + .08, 1.86, f - .34), (b + .08, 2.02, f), (a - .08, 2.02, f)], .04,
              'accent')
    # A planted box under the right window. The left one plants the painted sill box.
    _flower_box(p, 1.21, .72, .74, f - .02)
    for k, x in enumerate((-1.44, -1.21, -.98)):
        _bloom(p, x, .88, -.24, .07, ('accent', 'skin')[k % 2])
    _clump(p, -1.21, .87, -.24, .22, .20, 'hair', n=6)
    # An iron lantern on a scrolled bracket beside the door.
    _block(p, -.75, f - .01, 1.86, 2.06, .08, .02, 'metal')
    p.prism((-.75, 1.98, f - .02), (-.75, 2.10, f - .34), .016, .016, 4, 'metal', up=X)
    _rope(p, (-.75, 2.08, f - .32), (-.75, 1.98, f - .32), .008, 'metal')
    _lantern(p, -.75, 1.72, f - .32, .9)


# ---- foliage --------------------------------------------------------------------------

def _oak(p):
    craft.oak(p)


def _birch(p):
    craft.birch(p)


def _fruit(p):
    craft.fruit_tree(p)


def _poplar(p):
    craft.poplar(p)


def _bloom_bush(p):
    craft.bloom_bush(p)


def _ivy_tall(p):
    """Ivy that climbs a curtain wall and spills over its parapet. The wall face is Z=0, toward -Z."""
    craft.ivy_curtain(p)


def _tall_grass(p):
    craft.tall_grass(p)


def _lily_reeds(p):
    """Lily pads, white flowers and bulrushes for still water. Y=0 is the water surface."""
    for k, (x, z, r) in enumerate(((-.70, -.20, .20), (-.35, .30, .16), (.05, -.35, .22), (.40, .20, .18),
                                   (.80, -.10, .15), (-.15, .05, .13))):
        p.lathe([(r, .012)], 6, 'hair', center=(x, 0, z), phase=.3 * k, cap_end=True, ao=.03 * (k % 2))
    for x, z in ((-.35, .30), (.05, -.35), (.80, -.10)):
        p.lathe([(.035, .02), (.075, .08)], 5, 'skin', center=(x, 0, z), cap_start=True, tip_end=V(x, .12, z))
    for k, (x, z, h) in enumerate(((.95, .40, 1.30), (1.10, .15, 1.10), (.75, .55, 1.15), (1.20, .50, .95),
                                   (-1.05, .45, 1.20))):
        p.prism((x, 0, z), (x + .04, h, z), .018, .012, 3, 'hair', up=Z, cap_start=False, cap_end=False)
        p.prism((x + .03, h - .30, z), (x + .04, h - .08, z), .035, .035, 5, 'secondary', up=Z)
        p.prism((x, .10, z), (x - .22, h * .55, z + .06), .035, .004, 3, 'primary', up=Y, cap_start=False,
                cap_end=False)


# ---- street dressing ---------------------------------------------------------------------

def _stall(p):
    """A hero trestle market stall with mortised timber framing, scalloped awning, lantern and overflowing wares."""
    # Corner posts with chamfered feet, top rails and angled timber knee braces.
    for x in (-1.10, 1.10):
        for z in (-.55, .55):
            top = 2.30 if z < 0 else 2.55
            _block(p, x, z, 0, top, .11, .11, 'secondary', cap_start=False)
            _block(p, x, z, 0, .14, .15, .15, 'primary', cap_start=False, ao=-.06)
        # Side roof rafters and knee braces.
        p.prism((x, 2.28, -.78), (x, 2.66, .68), .05, .05, 4, 'secondary', up=Y)
        for sx_in in (-1 if x > 0 else 1,):
            p.prism((x, 1.82, -.55), (x + sx_in * .42, 2.26, -.55), .036, .036, 4, 'secondary', up=Z)
        p.prism((x, 1.86, -.55), (x, 2.34, -.10), .036, .036, 4, 'secondary', up=X)
    # Front/rear purlins and intermediate canopy rafters.
    _block(p, 0, -.55, 2.22, 2.32, 2.32, .09, 'secondary')
    _block(p, 0, .55, 2.46, 2.56, 2.32, .09, 'secondary')
    for rx in (-.55, 0.0, .55):
        p.prism((rx, 2.30, -.76), (rx, 2.66, .68), .038, .038, 4, 'primary', up=Y)
    # Planked counter, lower display shelf and battened front apron with draped cloth skirt.
    _block(p, 0, -.18, .78, .86, 2.34, .92, 'primary', bevel=.012, ao=.04)
    _block(p, 0, -.18, .16, .22, 2.22, .80, 'primary', cap_start=False, ao=-.04)
    _block(p, 0, -.18, .22, .78, 2.18, .78, 'secondary', cap_start=False, ao=-.08)
    for k in range(7):
        bx = -.96 + k * .32
        _block(p, bx, -.60, .18, .78, .06, .04, 'primary', ao=.02 * (k % 2))
    _quad(p, [(-1.14, .32, -.645), (1.14, .32, -.645), (1.14, .78, -.645), (-1.14, .78, -.645)], 'accent', -Z, ao=-.02)
    _quad(p, [(-1.14, .32, -.652), (1.14, .32, -.652), (1.14, .38, -.652), (-1.14, .38, -.652)], 'metal', -Z, ao=.06)
    # 8-stripe pitched cloth awning with scalloped fringed front valance and side flaps.
    for k in range(8):
        x0, x1 = -1.32 + k * .33, -1.32 + (k + 1) * .33
        region = 'accent' if k % 2 == 0 else 'skin'
        _slab(p, [(x0, 2.36, -.82), (x1, 2.36, -.82), (x1, 2.70, .72), (x0, 2.70, .72)], .055, region, ao=.03 if k % 2 else -.02)
        _quad(p, [(x0, 2.28, -.824), (x1, 2.28, -.824), ((x0 + x1) / 2, 2.04, -.824)], region, -Z)
        _quad(p, [(x0, 2.28, -.824), ((x0 + x1) / 2, 2.04, -.824), (x1, 2.28, -.824)], region, Z)
    # Rich stacked wares: 4 overflowing woven baskets, tilted produce crate, stoneware jugs & amphora, cloth bolts & scales.
    craft.basket(p, -.82, -.28, .86, .18, [('accent', .045)] * 6, 1, region='primary')
    craft.basket(p, -.36, -.34, .86, .19, [('hair', .065)] * 5, 7, region='primary')
    craft.basket(p, .10, -.28, .86, .17, [('skin', .055)] * 5, 13, region='primary')
    craft.basket(p, -.58, .08, .86, .15, [('accent', .042)] * 4, 19, region='secondary')
    # Stacked bread loaves & cheese wheel on a wooden cutting board.
    _block(p, .14, .06, .86, .89, .46, .30, 'secondary')
    craft.loaf(p, .02, .89, .08, .26, .25, 'primary')
    p.lathe([(.11, .89), (.11, .98)], 8, 'skin', center=(.26, 0, .06), cap_end=True, ao=.06)
    # Raised ware crate with stoneware jugs and cups.
    _block(p, .78, -.20, .86, 1.10, .46, .38, 'primary', bevel=.012, ao=.04)
    for dx, reg, sc in ((-.13, 'skin', .78), (.0, 'accent', .88), (.13, 'skin', .68)):
        craft.vessel(p, .78 + dx, -.20 + .03 * (dx == 0), 1.10, 'jug', sc, reg, n=6)
    # Rolled bolts of dyed cloth stacked on the rear counter.
    for j, (y_b, reg) in enumerate(((.93, 'accent'), (1.05, 'skin'))):
        p.prism((.56, y_b, .14), (.98, y_b, .14), .062, .062, 6, reg, up=Y)
    # Merchant balance scales standing on the counter front-right.
    p.lathe([(.07, .86), (.02, .90), (.02, 1.24)], 5, 'metal', center=(.45, 0, -.36), cap_start=True, cap_end=True)
    p.prism((.29, 1.22, -.36), (.61, 1.22, -.36), .012, .012, 4, 'metal', up=Y)
    for dx in (-.15, .15):
        _rope(p, (.45 + dx, 1.22, -.36), (.45 + dx, 1.02, -.36), .006, 'metal')
        p.lathe([(.055, 1.00), (.065, 1.02)], 6, 'metal', center=(.45 + dx, 0, -.36), cap_start=True, cap_end=True)
    # Hanging garlic/onion braids on the left post and a brass lantern on the right post.
    for k in range(4):
        y = 2.06 - k * .14
        p.lathe([(.052, y)], 5, 'skin', center=(-1.04 + .02 * (k % 2), 0, -.48),
                tip_start=V(-1.04, y - .06, -.48), tip_end=V(-1.04, y + .06, -.48))
    _rope(p, (-1.04, 2.30, -.48), (-1.04, 1.56, -.48), .009, 'secondary')
    # Hanging herb bunch & brass market lantern under the right eave.
    _rope(p, (1.02, 2.26, -.54), (1.02, 2.08, -.54), .008, 'metal')
    _lantern(p, 1.02, 1.66, -.54, .88)
    # A coopered grain cask tucked under the rear shelf.
    p.lathe([(.22, 0), (.26, .30), (.22, .62)], 8, 'primary', center=(-.62, 0, .26), cap_start=True, cap_end=True)
    for hy in (.14, .48):
        p.lathe([(.255, hy), (.255, hy + .04)], 8, 'metal', center=(-.62, 0, .26))


def _handcart(p):
    """A two wheeled handcart loaded with sacks. The handles point toward -Z."""
    _block(p, 0, .15, .50, .58, .92, 1.30, 'primary', ao=.04)
    for side in (-1, 1):
        _block(p, side * .44, .15, .58, .86, .05, 1.30, 'primary', cap_start=False, ao=-.02)
        _block(p, side * .44, .15, .60, .66, .07, 1.32, 'secondary', cap_start=False, cap_end=False)
        p.prism((side * .30, .54, -.50), (side * .30, .80, -1.35), .035, .03, 4, 'secondary', up=Y)
        # Each wheel is a rim, a hub and four spokes.
        def hoop(radius, x):
            return [V(side * x, .42 + radius * cos(k * tau / 8), .30 + radius * sin(k * tau / 8)) for k in range(8)]
        rim = [hoop(.35, .53), hoop(.42, .53), hoop(.42, .59), hoop(.35, .59)]
        p.loft(rim + [rim[0]], 'secondary', band_regions=['secondary', 'primary', 'secondary', 'primary'])
        for k in range(2):
            a = k * pi / 2 + pi / 4
            d = V(0, cos(a), sin(a)) * .34
            p.prism(V(side * .56, .42, .30) - d, V(side * .56, .42, .30) + d, .022, .022, 4, 'primary', up=X,
                    cap_start=False, cap_end=False)
        p.prism((side * .50, .42, .30), (side * .64, .42, .30), .06, .06, 6, 'metal', up=Y)
    p.prism((-.62, .42, .30), (.62, .42, .30), .03, .03, 4, 'metal', up=Y, cap_start=False, cap_end=False)
    _block(p, 0, -.70, .44, .58, .06, .06, 'secondary')
    for k, (x, z, h, region) in enumerate(((-.20, .30, .55, 'skin'), (.20, .05, .50, 'skin'), (-.05, .62, .46, 'hair'),
                                           (.22, .58, .40, 'skin'))):
        p.lathe([(.16, .58), (.22, .58 + h * .40), (.14, .58 + h * .85), (.05, .58 + h)], 6, region,
                center=(x, 0, z), cap_end=True, ao=.04 * (k % 2))


def _lamp_post(p):
    """A timber lamp post on a stone foot. The lantern hangs toward -Z."""
    _block(p, 0, 0, 0, .30, .44, .44, 'skin', bevel=.03, ao=-.06)
    _block(p, 0, 0, .30, 2.80, .14, .14, 'secondary', cap_start=False)
    _block(p, 0, 0, 2.80, 2.90, .20, .20, 'primary')
    p.prism((0, 2.62, 0), (0, 2.62, -.62), .035, .035, 4, 'metal', up=Y)
    p.prism((0, 2.20, -.06), (0, 2.60, -.48), .02, .02, 4, 'metal', up=X)
    _rope(p, (0, 2.62, -.56), (0, 2.44, -.56), .008, 'metal')
    _lantern(p, 0, 2.06, -.56, 1.15)


def _wall_lantern(p):
    """An iron lantern on a scrolled wall bracket. The wall face is Z=0, toward -Z."""
    _block(p, 0, -.01, .30, .62, .14, .02, 'metal')
    p.prism((0, .52, -.02), (0, .62, -.42), .018, .018, 4, 'metal', up=X)
    p.prism((0, .34, -.02), (0, .58, -.30), .014, .014, 4, 'metal', up=X)
    _rope(p, (0, .60, -.40), (0, .48, -.40), .008, 'metal')
    _lantern(p, 0, 0, -.40, 1.0)


def _sconce(p):
    """A wall sconce with two candles for lofts. The wall face is Z=0, toward -Z."""
    _section(p, [(-.10, 0), (.10, 0), (.12, .30), (0, .38), (-.12, .30)], -.02, 0, 'metal')
    p.prism((0, .10, -.02), (0, .10, -.18), .02, .02, 4, 'metal', up=Y)
    p.lathe([(.04, .08), (.13, .12), (.13, .14)], 6, 'metal', center=(0, 0, -.20), cap_start=True, cap_end=True)
    for x in (-.06, .06):
        h = .22 if x < 0 else .17
        p.lathe([(.022, .14), (.022, .14 + h)], 5, 'skin', center=(x, 0, -.20), cap_end=True)
        p.lathe([(.016, .15 + h)], 4, 'eye', center=(x, 0, -.20), cap_start=True, tip_end=V(x, .23 + h, -.20))


def _picket_fence(p):
    """A 2 m woven wattle hurdle between split stakes. It replaces the painted pickets. Its face looks toward -Z."""
    craft.wattle_fence(p)


def _sacks(p):
    """Grain sacks, a basket of apples and a small crate by a door."""
    for k, (x, z, h, region) in enumerate(((-.45, .10, .62, 'skin'), (-.05, .20, .56, 'skin'), (-.28, -.25, .50, 'skin'),
                                           (.12, -.18, .44, 'primary'))):
        p.lathe([(.18, 0), (.25, h * .40), (.17, h * .84), (.06, h)], 6, region, center=(x, 0, z), cap_start=True,
                cap_end=True, ao=.04 * (k % 2))
        _rope(p, (x - .08, h * .86, z), (x + .08, h * .86, z), .012, 'secondary')
    p.lathe([(.18, 0), (.25, .28)], 7, 'primary', center=(.52, 0, -.10), cap_start=True)
    for dx, dz, dy in ((-.08, -.06, 0), (.08, -.04, .01), (0, .08, .02), (0, -.02, .09), (-.10, .06, .05)):
        x, z, y = .52 + dx, -.10 + dz, .24 + dy
        p.lathe([(.065, y)], 4, 'accent', center=(x, 0, z), tip_start=V(x, y - .06, z), tip_end=V(x, y + .07, z))
    _block(p, .45, .40, 0, .36, .42, .42, 'primary', bevel=.015, ao=.02)
    _block(p, .45, .40, .30, .33, .44, .44, 'secondary', cap_start=False, cap_end=False)


def _shop_sign(p, emblem):
    """A painted sign on a scrolled iron arm. The wall face is Z=0, toward -Z. The board hangs along Z."""
    _block(p, 0, -.01, .48, .84, .10, .02, 'metal')
    p.prism((0, .78, -.02), (0, .78, -.86), .022, .022, 4, 'metal', up=Y)
    p.prism((0, .52, -.02), (0, .76, -.40), .015, .015, 4, 'metal', up=X)
    p.lathe([(.035, .78)], 4, 'metal', center=(0, 0, -.88), cap_start=True, tip_end=V(0, .86, -.90))
    for z in (-.24, -.72):
        _rope(p, (0, .77, z), (0, .62, z), .008, 'metal')
    board = [(-.18, .62), (-.78, .62), (-.78, .14), (-.48, 0), (-.18, .14)]
    with p.placed(Matrix.Rotation(pi / 2, 4, 'Y')):
        # Inside this frame local X runs along world -Z.
        _section(p, [(-z, y) for z, y in board][::-1], -.03, .03, 'primary', ao=.02)
        field = [(-.23, .56), (-.73, .56), (-.73, .17), (-.48, .07), (-.23, .17)]
        _section(p, [(-z, y) for z, y in field][::-1], -.034, .034, 'accent')
        if emblem == 'ale':
            _section(p, [(.38, .22), (.58, .22), (.58, .46), (.38, .46)], -.04, .04, 'skin')
            _section(p, [(.58, .26), (.66, .28), (.66, .40), (.58, .42)], -.04, .04, 'skin')
            _section(p, [(.36, .46), (.60, .46), (.56, .52), (.40, .52)], -.042, .042, 'metal')
        elif emblem == 'loaf':
            loaf = [(.48 + .17 * cos(a), .34 + .10 * sin(a)) for a in [k * tau / 10 for k in range(10)]]
            _section(p, loaf, -.04, .04, 'skin')
            for dx in (-.07, 0, .07):
                _section(p, [(.47 + dx, .40), (.49 + dx, .40), (.51 + dx, .30), (.49 + dx, .30)], -.044, .044,
                         'primary')
        else:
            # Shears for the tailor.
            for s in (-1, 1):
                _section(p, [(.40, .26 + s * .02), (.62, .40 - s * .04), (.62, .44 - s * .04), (.40, .30 + s * .02)],
                         -.04, .04, 'metal')
                ring = [(.36 + .05 * cos(a), .28 + s * .06 + .05 * sin(a)) for a in [k * tau / 6 for k in range(6)]]
                _section(p, ring, -.042, .042, 'skin')


# ---- skyline pieces -----------------------------------------------------------------------

def _bartizan(p):
    """A corbelled corner turret under a conical cap, a finial and a pennant."""
    n = 8
    p.lathe([(.18, 0), (.46, .55), (.74, 1.15)], n, 'skin', cap_start=True, band_regions=['primary', 'skin'],
            band_ao=[-.08, -.02])
    p.lathe([(.74, 1.15), (.80, 1.15), (.80, 1.27), (.72, 1.27), (.72, 2.95)], n, 'skin',
            band_regions=['primary', 'primary', 'primary', 'skin'], band_ao=[.04, .06, .02, 0])
    p.lathe([(.80, 2.95), (.86, 3.05)], n, 'primary', ao=.06)
    p.lathe([(.98, 3.05), (.96, 3.20)], n, 'eye', cap_start=True, ao=-.04)
    p.lathe([(.96, 3.20), (.52, 4.35)], n, 'eye', tip_end=V(0, 5.30, 0), band_regions=['eye'], ao=.02)
    p.lathe([(.55, 4.30), (.58, 4.38)], n, 'metal', ao=.04)
    for t in (-pi / 4, -3 * pi / 4, pi / 4):
        with _turned(p, t + pi / 2):
            _block(p, 0, -.735, 1.70, 2.35, .10, .04, 'eye', ao=.14)
            _block(p, 0, -.745, 1.98, 2.06, .26, .04, 'eye', ao=.14)
    p.prism((0, 5.20, 0), (0, 5.90, 0), .025, .02, 4, 'metal', up=Z)
    p.lathe([(.06, 5.40)], 4, 'metal', tip_start=V(0, 5.34, 0), tip_end=V(0, 5.48, 0))
    _section(p, [(.02, 5.88), (.62, 5.80), (.48, 5.72), (.60, 5.62), (.02, 5.60)], -.01, .01, 'accent')


def _chimney(p):
    """A brick stack with a capping course and two clay pots."""
    _block(p, 0, 0, 0, 1.40, .62, .46, 'skin', cap_start=False, ao=-.04)
    for y in (.35, .80):
        _block(p, 0, 0, y, y + .05, .64, .48, 'primary', cap_start=False, cap_end=False, ao=-.06)
    _block(p, 0, 0, 1.40, 1.52, .74, .58, 'primary', ao=.06)
    for x in (-.15, .15):
        p.lathe([(.10, 1.52), (.08, 1.76), (.10, 1.84)], 6, 'accent', center=(x, 0, 0), cap_end=True)
        p.lathe([(.07, 1.84)], 6, 'secondary', center=(x, 0, 0), cap_end=True)


def _weathervane(p):
    """A ridge finial with compass arms, a ball and a cockerel over an arrow."""
    p.lathe([(.14, 0), (.10, .14), (.05, .24)], 6, 'metal', cap_start=True)
    p.prism((0, .20, 0), (0, 1.55, 0), .02, .016, 4, 'metal', up=Z)
    p.lathe([(.06, .78)], 6, 'accent', tip_start=V(0, .72, 0), tip_end=V(0, .84, 0))
    for a in (0, pi / 2):
        d = V(cos(a), 0, sin(a)) * .34
        p.prism(V(0, .95, 0) - d, V(0, .95, 0) + d, .012, .012, 4, 'metal', up=Y, cap_start=False, cap_end=False)
    _section(p, [(-.50, 1.18), (.30, 1.18), (.30, 1.14), (.46, 1.20), (.30, 1.26), (.30, 1.22), (-.50, 1.22)],
             -.012, .012, 'metal')
    _section(p, [(-.42, 1.14), (-.54, 1.20), (-.42, 1.26), (-.36, 1.20)], -.014, .014, 'metal')
    _section(p, [(-.16, 1.26), (.16, 1.26), (.22, 1.40), (.14, 1.52), (.18, 1.62), (.08, 1.60), (.04, 1.46),
                 (-.18, 1.46), (-.26, 1.58)], -.014, .014, 'accent')


# ---- stone and siege dressings --------------------------------------------------------------

def _curtain_dress(p):
    """A stepped buttress and a cross loop under a hood mould on a curtain's outer face (+Z)."""
    face = .965
    # The buttress steps back twice and ends in sloped weatherings.
    _block(p, -.58, face + .26, 0, 1.15, .56, .52, 'skin', cap_start=False, ao=-.04)
    _wedge(p, [(-.86, 1.15, face + .52), (-.30, 1.15, face + .52), (-.30, 1.40, face + .16),
               (-.86, 1.40, face + .16)], 'primary', bottom=1.15)
    _block(p, -.58, face + .14, 1.15, 2.05, .48, .28, 'skin', cap_start=False, ao=.02)
    _wedge(p, [(-.82, 2.05, face + .28), (-.34, 2.05, face + .28), (-.34, 2.26, face), (-.82, 2.26, face)],
           'primary', bottom=2.05)
    # A cross loop with a dark slit and a dressed surround.
    with p.placed(Matrix.Translation((.38, 0, face + .015)) @ Matrix.Rotation(pi, 4, 'Y')):
        _section(p, [(-.16, .62), (.16, .62), (.16, 1.52), (-.16, 1.52)], -.04, 0, 'primary', ao=.04)
        _pane(p, -.04, .04, .70, 1.44, -.045, 'eye', .16)
        _pane(p, -.13, .13, 1.02, 1.10, -.046, 'eye', .16)
        _section(p, [(-.26, 1.52), (.26, 1.52), (.20, 1.62), (-.20, 1.62)], -.08, 0, 'primary', ao=.06)


def _quoins(p, height):
    """Long and short dressed quoins that wrap a corner at the origin."""
    rows = round(height / .40)
    step = height / rows
    for k in range(rows):
        low, high = k * step + (.02 if k else 0), (k + 1) * step - .02
        long_a = k % 2 == 0
        a, b = (.46, .24) if long_a else (.24, .46)
        _block(p, a / 2 - .04, -.02, low, high, a + .04, .04, 'primary', cap_start=k > 0, ao=.04 * (k % 3) - .03)
        _block(p, -.02, b / 2, low, high, .04, b, 'primary', cap_start=k > 0, ao=.04 * (k % 3) - .03)


def _siege_dress(p):
    """Iron corner bands, boarding ladder, hanging shields, rope lashings and spare planks for the siege tower."""
    base, deck, low, high = .52, 6.80, 1.30, 1.00

    def half(y):
        for (y0, r0), (y1, r1) in zip(((base, low), (2.60, low - .10), (4.70, low - .20), (deck, high)),
                                      ((2.60, low - .10), (4.70, low - .20), (deck, high), (deck + 1, high))):
            if y <= y1:
                return r0 + (r1 - r0) * (y - y0) / (y1 - y0)
        return high

    for face in range(4):
        with _turned(p, face * pi / 2):
            # Chamfered lower X-bracing on all four faces.
            for side in (-1, 1):
                x = side * .72
                p.prism((x, base + .08, -low - .04), (-x * .15, 2.48, -low + .08), .055, .055, 4, 'secondary', up=Z,
                        cap_start=False, cap_end=False)
            # Iron corner straps and bolts bind each tier.
            for y in (1.20, 3.25, 5.35):
                r = half(y) + .05
                _quad(p, [(-r, y, -r), (r, y, -r), (r, y + .09, -r), (-r, y + .09, -r)], 'metal', -Z)
            # Round shields hang on the hoarding parapet.
            if face in (1, 3):
                for x in (-.55, .55):
                    p.prism((x, deck + .48, -high - .16), (x, deck + .48, -high - .22), .26, .26, 6, 'accent', up=Y)
                    p.prism((x, deck + .48, -high - .22), (x, deck + .48, -high - .26), .07, .07, 5, 'metal', up=Y)
    # Exterior wooden boarding ladder climbs the rear (+Z) face.
    for sx in (-.34, .34):
        p.prism((sx, .54, low + .26), (sx, deck + .10, high + .22), .035, .035, 4, 'primary', up=X)
    for k in range(11):
        f = (k + .5) / 11
        y = .65 + f * (deck - .65)
        z = (low + .26) + f * (high - low - .04)
        p.prism((-.34, y, z), (.34, y, z), .022, .022, 4, 'secondary', up=Y, cap_start=False, cap_end=False)
    # Rope lashings bind the corner posts at each storey.
    for sx in (-1, 1):
        for sz in (-1, 1):
            for y in (2.62, 4.72):
                r = 1.36 + (1.08 - 1.36) * (y - .30) / 7.40
                p.lathe([(.13, y - .06), (.13, y + .06)], 5, 'skin', center=(sx * r, 0, sz * r))
    # Iron-shod bumper, rope coil and spare planks on the chassis.
    _block(p, 0, -1.55, .52, .68, 2.30, .14, 'secondary')
    for x in (-.80, 0, .80):
        p.prism((x, .60, -1.62), (x, .60, -1.86), .05, .006, 4, 'metal', up=Y)
    p.lathe([(.22, .54), (.26, .62), (.22, .70)], 6, 'skin', center=(1.10, 0, -1.35), cap_end=True)
    for k in range(3):
        _block(p, -.95, -1.35, .54 + k * .06, .60 + k * .06, .26, 1.00 - .10 * k, 'primary', ao=.04 * k)


def _trebuchet_dress(p):
    """Iron straps, rope lashings, a plank deck and a hoist rope for the great trebuchet."""
    pivot = 4.30
    # Plank decking between the sole beams under the windlass.
    for k in range(6):
        z = .95 + k * .18
        _block(p, 0, z, .26, .30, 1.70, .16, 'primary', cap_start=False, ao=.03 * (k % 3) - .02)
    for side in (-1, 1):
        x = side * .95
        # Iron straps on the uprights and at the axle block.
        for y in (1.40, 2.60, 3.60):
            p.lathe([(.105, y), (.105, y + .09)], 4, 'metal', center=(x, 0, 0))
        _block(p, x, 0, pivot - .20, pivot - .12, .34, .44, 'metal', cap_start=False, cap_end=False)
        # Rope lashings where the short braces meet the raking legs.
        for z in (-.80, .80):
            p.lathe([(.13, 2.14), (.13, 2.26)], 5, 'skin', center=(x, 0, z))
        for z in (-2.40, 2.30):
            _block(p, x, z, .26, .38, .30, .30, 'metal', cap_start=False, cap_end=False)
    # A hoist rope runs from the windlass to the cocked arm.
    _rope(p, (0, .95, 2.10), (0, 1.05, -4.90), .02, 'skin')
    _rope(p, (-.20, .95, 2.10), (-.20, 1.40, -3.80), .015, 'skin')
    # Shot and a rope coil by the trough.
    p.lathe([(.24, .26), (.30, .34), (.24, .42)], 7, 'skin', center=(-1.55, 0, -2.80), cap_start=True, cap_end=True)
    for x, z in ((-1.50, -1.20), (-1.70, -1.45), (-1.35, -1.50)):
        p.lathe([(.14, 0), (.20, .14), (.12, .30)], 5, 'secondary', center=(x, 0, z), cap_start=True, cap_end=True)


# ---- registration ------------------------------------------------------------------------

TONES = ('ochre', 'rose', 'lime')

ENVIRONMENT_PROPS = (
    *_family(_jetty_dress, [('village_jetty_dress', 'Close Studded Jetty Dressing')]),
    *_family(_front_dress, [('village_front_dress', 'Studded Shopfront Dressing')]),
    *_family(_oriel_dress, [('village_oriel_dress', 'Close Studded Oriel Storey Dressing')]),
    *_family(_upper, [(f'village_upper_jetty_{t}', f'Jettied Upper Storey ({t.title()} Plaster)', 'jetty')
                      for t in TONES]),
    *_family(_shell, [(f'village_shell_timber_{t}', f'Shuttered Timber House Bay ({t.title()} Plaster)', 'timber')
                      for t in TONES]),
    *_family(_shell, [(f'village_shell_party_{t}', f'Party Wall House Bay ({t.title()} Plaster)', 'party')
                      for t in TONES]),
    *_family(_front, [(f'village_front_{k}_{t}', f'{label} ({t.title()} Plaster)', k) for t in TONES
                      for k, label in (('door', 'Shuttered Door Frontage'), ('back', 'Yard Back Wall'),
                                       ('counter', 'Shop Counter Frontage'))]),
    *_family(_oak, [('village_oak', 'Broad Village Oak')]),
    *_family(_birch, [('village_birch', 'Silver Birch')]),
    *_family(_fruit, [('village_fruit', 'Orchard Apple Tree')]),
    *_family(_poplar, [('village_poplar', 'Lombardy Poplar')]),
    *_family(_bloom_bush, [('village_bloom_bush', 'Flowering Shrub')]),
    *_family(_ivy_tall, [('village_ivy_tall', 'Curtain Wall Ivy')]),
    *_family(_tall_grass, [('village_tall_grass', 'Tall Seeding Grass')]),
    *_family(_lily_reeds, [('village_lily_reeds', 'Lilies and Bulrushes')]),
    *_family(_stall, [('village_stall', 'Striped Market Stall')]),
    *_family(_handcart, [('village_handcart', 'Sack Laden Handcart')]),
    *_family(_lamp_post, [('village_lamp_post', 'Street Lamp Post')]),
    *_family(_wall_lantern, [('village_wall_lantern', 'Wall Bracket Lantern')]),
    *_family(_sconce, [('village_sconce', 'Two Candle Wall Sconce')]),
    *_family(_picket_fence, [('village_picket_fence', 'Woven Wattle Fence')]),
    *_family(_sacks, [('village_sacks', 'Grain Sacks and Apples')]),
    *_family(_shop_sign, [(f'village_sign_{k}', label, k) for k, label in (
        ('ale', 'Alehouse Tankard Sign'), ('loaf', 'Baker Loaf Sign'), ('shears', 'Tailor Shears Sign'))]),
    *_family(_bartizan, [(f'village_bartizan_{k}', label) for k, label in (
        ('slate', 'Slate Capped Bartizan'), ('tile', 'Tile Capped Bartizan'))]),
    *_family(_chimney, [('village_chimney', 'Brick Chimney Stack')]),
    *_family(_weathervane, [('village_weathervane', 'Cockerel Weathervane')]),
    *_family(_curtain_dress, [('village_curtain_dress', 'Curtain Buttress and Cross Loop')]),
    *_family(_quoins, [('village_quoins', 'Storey Quoin Strip', 2.40), ('village_quoins_tall', 'Tower Quoin Strip', 5.40)]),
    *_family(_siege_dress, [('village_siege_dress', 'Siege Tower Planking and Straps')]),
    *_family(_trebuchet_dress, [('village_trebuchet_dress', 'Trebuchet Straps and Lashings')]),
)
