"""Craft round: organic foliage, terrain, wall relief and dense room clutter for run-chisel-medieval.

All dimensions are in metres. Y is up. Every module starts at local Y=0.
The build centres each prop on its X/Z bounds.

The first part holds shared helpers. Other Medieval modules import them, so
this module imports only polykit, mathutils and the river-town base helpers
at module level. The keep relief imports `_turned` from the keep module
inside its builder.
- `lobe` is an irregular faceted leaf mass. Its lower band is in shade, its
  middle band is the leaf colour and its top band is the sunlit colour.
- `trunk` is a bent trunk with root flares. `limb` is a tapered branch.
- `ivy_spray` is a set of winding stems with angled leaf kites on a wall
  face at Z=`face` that looks toward -Z.
- `blade_tuft`, `flower_head` and `sheaf` are ground plants.

Free-standing pieces stand on their base and face -Z. Wall clutter hangs on
a wall face at Z=0 that looks toward -Z.
- The feast settings stand on a table top. The market goods start 0.30 m
  below a stall board (their cloth hangs over its front).
- The hall trophies start 1.19 m above the floor.
- The keep reliefs start 0.72 m above the keep base, in the frame of the keep
  wall or keep corner they dress. Add the build's centring offset.
- The ceiling joists hang under an upper floor: put their top on its base.
"""

from math import cos, floor, pi, sin, tau

from mathutils import Matrix, Vector
from polykit import (
    V, X, Y, Z,
    catenary_strand,
    faceted_foliage_cluster,
    geometric_emblem,
    gothic_lancet_window,
    shingled_roof_slope,
    stratified_rock_cluster,
    streaming_pennant,
)
from props_environment_medieval import _block, _family


# ---- deterministic jitter -------------------------------------------------------------

def rnd(k):
    """A repeatable value in [0, 1) for the integer or float seed `k`."""
    v = sin(k * 12.9898 + 78.233) * 43758.5453
    return v - floor(v)


def jit(k, amount):
    """A repeatable value in [-amount, amount]."""
    return (rnd(k) * 2 - 1) * amount


def stick(p, a, b, r0, r1, n, region, cap_start=False, cap_end=False, **options):
    """A tapered prism from `a` to `b` that picks a safe up vector."""
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    up = Z if abs(d.y) > .7 else Y
    p.prism(a, b, r0, r1, n, region, up=up, cap_start=cap_start, cap_end=cap_end, **options)


def quad(p, points, region, toward, ao=0.0):
    toward = Vector(toward)
    if p._matrix is not None:
        toward = p._matrix.to_3x3() @ toward
    p.face([p.vert(Vector(q)) for q in points], region, ao=ao, toward=toward)


# ---- foliage --------------------------------------------------------------------------

LOBE_ROWS = ((-.60, .56), (-.14, .98), (.30, .92), (.68, .50))


def lobe(p, c, r, seed, n=6, squash=.80, regions=('primary', 'hair', 'skin'), ao=0.0, jitter=.20, rows=LOBE_ROWS,
         stretch=(1.0, 1.0), base=None):
    """An irregular faceted leaf mass around `c` with radius `r`.

    Alternate rings turn half a facet, so the quads fold into triangles like a cut gem of leaves.
    """
    cx, cy, cz = c
    sx, sz = stretch
    rings = []
    for j, (fy, fr) in enumerate(rows):
        ring = []
        for i in range(n):
            a = (i + .5 * (j % 2)) * tau / n + seed * .7
            k = seed * 37.0 + j * 7.3 + i * 1.9
            rr = r * fr * (1 + jit(k, jitter))
            yy = cy + r * squash * (fy + jit(k + 101, .10))
            ring.append(V(cx + rr * cos(a) * sx, yy, cz + rr * sin(a) * sz))
        rings.append(ring)
    bands = len(rows) - 1
    regs = list(regions) + [regions[-1]] * max(0, bands - len(regions))
    if base is not None:
        # A flat foot: the lowest ring sits on `base` and closes with a flat cap.
        rings[0] = [V(q.x, base, q.z) for q in rings[0]]
    p.loft(rings, regs[0], band_regions=regs[:bands],
           band_ao=[ao - .06 + .05 * j for j in range(bands)], cap_start=base is not None,
           tip_start=None if base is not None else V(cx + jit(seed + 3, r * .15), cy - r * squash * .74, cz),
           tip_end=V(cx + jit(seed + 5, r * .22), cy + r * squash * (.92 + jit(seed + 9, .08)), cz + jit(seed + 7, r * .2)))


SMALL_ROWS = ((-.45, .70), (.05, 1.0), (.50, .62))


def clump(p, x, y, z, radius, height, region='hair', n=5, ao=.04, seed=None, top='skin'):
    """A small irregular leaf clump whose base is at `y`. It replaces the round lathe clump."""
    seed = (x * 7.1 + z * 3.3 + y) if seed is None else seed
    lobe(p, (x, y + height * .45, z), radius, seed, n=n, squash=height / radius * .55,
         regions=('primary', region, top), ao=ao, jitter=.24, rows=SMALL_ROWS)


def flower_head(p, x, y, z, r, region, centre=None, tilt=(0.0, 0.0), points=5):
    """A flat star flower that looks up. `tilt` leans it toward (dx, dz)."""
    ring = []
    for i in range(points * 2):
        a = i * pi / points + x * 3.1
        rr = r if i % 2 == 0 else r * .45
        ring.append(V(x + rr * cos(a), y + tilt[0] * rr * cos(a) + tilt[1] * rr * sin(a), z + rr * sin(a)))
    p.loft([ring], region, tip_end=V(x, y + r * .30, z), ao=.06)
    if centre:
        p.lathe([(r * .30, y + r * .26)], 4, centre, center=(x, 0, z), tip_end=V(x, y + r * .42, z))


def blade_tuft(p, x, z, height, base=0.0, seed=0, blades=5, regions=('hair', 'primary', 'skin'), width=.030):
    """A tuft of narrow leaning blades. Each blade is a three-sided spike."""
    for b in range(blades):
        a = seed * 1.7 + b * tau / blades + jit(seed * 11 + b, .5)
        lean = height * (.22 + .30 * rnd(seed * 5 + b))
        h = height * (.65 + .35 * rnd(seed * 3 + b))
        foot = (x + .018 * cos(a), base + width * .6, z + .018 * sin(a))
        tip = (x + lean * cos(a), base + h, z + lean * sin(a))
        stick(p, foot, tip, width, .002, 3, regions[b % len(regions)], ao=.03 * (b % 3) - .03)


def sheaf(p, x, z, base, height, seed, ears='accent', stalk='hair', n=5, spread=.13):
    """A standing bundle of grain. Ragged ear tips crown a narrow stalk base."""
    lean = (jit(seed, .06), jit(seed + 1, .06))
    low = [V(x + .045 * cos(i * tau / n), base, z + .045 * sin(i * tau / n)) for i in range(n)]
    mid = [V(x + lean[0] * .6 + spread * .80 * cos(i * tau / n + .3), base + height * .62,
             z + lean[1] * .6 + spread * .80 * sin(i * tau / n + .3)) for i in range(n)]
    top = [V(x + lean[0] + spread * (1 + jit(seed * 9 + i, .25)) * cos(i * tau / n + .6),
             base + height * (.86 + jit(seed * 13 + i, .12)),
             z + lean[1] + spread * (1 + jit(seed * 9 + i, .25)) * sin(i * tau / n + .6)) for i in range(n)]
    p.loft([low, mid, top], stalk, band_regions=[stalk, ears], band_ao=[-.08, .04],
           tip_end=V(x + lean[0] * 1.2, base + height * (1.04 + jit(seed + 4, .05)), z + lean[1] * 1.2))


def trunk(p, path, radii, n=6, region='secondary', roots=4, seed=0, root_reach=2.1):
    """A bent trunk along `path` with root flares at its foot."""
    # A short upright foot keeps the first ring level on the ground.
    path = [path[0], (path[0][0], min(radii[0] * .8, path[1][1] * .4), path[0][2])] + list(path[1:])
    radii = [radii[0], radii[0] * .97] + list(radii[1:])
    pts = [Vector(q) for q in path]
    p.tube(pts, radii, n, region, up=Z, cap_start=False, cap_end=True,
           band_ao=[-.08 + .04 * k for k in range(len(pts) - 1)])
    x0, _, z0 = path[0]
    r0 = radii[0]
    for k in range(roots):
        a = seed + k * tau / roots + jit(seed * 3 + k, .4)
        stick(p, (x0 + r0 * .3 * cos(a), r0 * 1.3, z0 + r0 * .3 * sin(a)),
              (x0 + r0 * root_reach * cos(a), r0 * .12, z0 + r0 * root_reach * sin(a)), r0 * .42, r0 * .10, 4, region,
              ao=-.06)


def limb(p, a, b, r0, r1, region='secondary'):
    stick(p, a, b, r0, r1, 5, region)


def leaf_kite(p, x, y, face, size, angle, tilt, region, ao=0.0):
    """One leaf on a wall face at Z=`face`. It points along `angle` and lifts off the wall by `tilt`."""
    d = V(cos(angle), sin(angle), 0)
    n = V(-d.y, d.x, 0)
    lift = sin(tilt) * size
    base = V(x, y, face - .015)
    tip = base + d * size * cos(tilt) - Z * lift
    mid = base + d * size * .45 - Z * lift * .55
    quad(p, [base, mid + n * size * .34, tip, mid - n * size * .34], region, -Z, ao)


def ivy_spray(p, stems, seed, face=0.0, density=1.0, size=.20, regions=('hair', 'hair', 'primary', 'skin'),
              node=.34, petals=5):
    """Winding stems with overlapping rosettes of angled leaves. Each stem is a list of (x, y) points.

    A rosette sits every `node` metres along a stem. Its leaves radiate from the node, so the outline
    is a ragged spray, not a grid.
    """
    k = 0
    for s, path in enumerate(stems):
        for a, b in zip(path, path[1:]):
            stick(p, (a[0], a[1], face - .025), (b[0], b[1], face - .025), .022, .016, 3, 'secondary')
        for a, b in zip(path, path[1:]):
            length = ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** .5
            count = max(1, round(length / node * density))
            for j in range(count):
                t = (j + .5) / count
                cx, cy = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
                turn = rnd(seed * 31 + k) * tau
                n = petals - (1 if rnd(seed * 17 + k) < .3 else 0)
                for m in range(n):
                    k += 1
                    q = seed * 97 + k * 3.1
                    ang = turn + m * tau / n + jit(q, .35)
                    sz = size * (.75 + .55 * rnd(q + 2))
                    lx = cx + .04 * cos(ang)
                    ly = max(cy + .04 * sin(ang), sz * 1.05)
                    leaf_kite(p, lx, ly, face - .004 * (m % 3), sz, ang, .30 + .40 * rnd(q + 4),
                              regions[int(rnd(q + 5) * len(regions))], ao=jit(q + 6, .06))


# ---- wall infill -------------------------------------------------------------------------

def infill_x(p, x, z0, z1, y0, y1, out, plaster='hair', frame='secondary', glass='eye', inset=.06,
             window=(.36, .78), sill='primary', shutters=None):
    """A framed infill panel in the YZ plane at wall centre `x`, with a recessed window.

    `out` (+1/-1) is the outer side along X. Both faces are drawn `inset` metres inside the post faces, so the
    posts stand proud. `window` is (half width, half height) of the opening, or None for a blind panel.
    """
    zc, yc = (z0 + z1) / 2, (y0 + y1) / 2
    for face in (out, -out):
        fx = x + face * (.13 - inset)
        n = V(face, 0, 0)
        if window is None:
            quad(p, [(fx, y0, z0), (fx, y0, z1), (fx, y1, z1), (fx, y1, z0)], plaster, n)
            continue
        hw, hh = window
        wz0, wz1, wy0, wy1 = zc - hw, zc + hw, yc - hh + .05, yc + hh + .05
        for a, b, c, d in (((z0, y0), (z1, y0), (z1, wy0), (z0, wy0)), ((z0, wy1), (z1, wy1), (z1, y1), (z0, y1)),
                           ((z0, wy0), (wz0, wy0), (wz0, wy1), (z0, wy1)), ((wz1, wy0), (z1, wy0), (z1, wy1), (wz1, wy1))):
            quad(p, [(fx, a[1], a[0]), (fx, b[1], b[0]), (fx, c[1], c[0]), (fx, d[1], d[0])], plaster, n)
        # Reveal, set-back glass, a mullion and a transom.
        gx = x + face * .01
        quad(p, [(gx, wy0, wz0), (gx, wy0, wz1), (gx, wy1, wz1), (gx, wy1, wz0)], glass, n, ao=.08)
        for (za, ya), (zb, yb), nn in (((wz0, wy0), (wz1, wy0), V(0, 1, 0)), ((wz1, wy1), (wz0, wy1), V(0, -1, 0)),
                                       ((wz0, wy1), (wz0, wy0), V(0, 0, 1)), ((wz1, wy0), (wz1, wy1), V(0, 0, -1))):
            if face != out:
                continue
            quad(p, [(fx, ya, za), (fx, yb, zb), (gx, yb, zb), (gx, ya, za)], frame, nn, ao=-.06)
        if face == out:
            _block(p, x + face * .07, zc, wy0 - .06, wy0, .10, hw * 2 + .14, sill, cap_start=False)
            _block(p, x + face * .04, zc, wy0, wy1, .04, .05, frame, cap_start=False, cap_end=False)
            _block(p, x + face * .04, zc, yc + .12, yc + .17, .04, hw * 2, frame, cap_start=False, cap_end=False)
            if shutters:
                for k in (-1, 1):
                    _block(p, x + face * .09, zc + k * (hw + .17), wy0 + .02, wy1 - .02, .03, .30, shutters,
                           cap_start=False, cap_end=False)


def infill_z(p, z, x0, x1, y0, y1, out, **options):
    """`infill_x` turned a quarter so the panel lies in the XY plane at wall centre `z`."""
    with p.placed(Matrix.Rotation(-pi / 2, 4, 'Y')):
        # The turn maps local (x, y, z) to (-z, y, x), so the X span goes in negated.
        infill_x(p, z, -x1, -x0, y0, y1, out, **options)


# ---- trees ---------------------------------------------------------------------------

LEAF = ('primary', 'hair', 'skin')


def oak(p):
    """A hero village oak: gnarled buttress-rooted trunk, forked primary/secondary boughs and lush layered faceted canopy."""
    trunk(p, [(0, 0, 0), (.12, .75, .05), (-.06, 1.50, .10), (.04, 2.10, .02), (.09, 2.55, -.04)],
          [.38, .30, .25, .21, .17], n=7, seed=1, roots=6, root_reach=2.3)
    # Gnarled secondary root elbows and mossy base grass tufts around the root flare.
    for k in range(4):
        a = k * tau / 4 + .45
        stick(p, (.26 * cos(a), .26, .26 * sin(a)), (.74 * cos(a), .05, .74 * sin(a)), .095, .03, 5, 'secondary', ao=-.06)
        blade_tuft(p, .58 * cos(a + .35), .58 * sin(a + .35), .32, 0.0, seed=70 + k, blades=4,
                   regions=('hair', 'primary', 'skin'), width=.028)
    # Forked primary boughs and upper secondary branches visible beneath the foliage skirt.
    boughs = (
        ((-1.25, 3.25, .38), .15, (-1.85, 3.75, .55)),
        ((1.30, 3.35, -.32), .15, (1.88, 3.82, -.45)),
        ((.20, 3.80, .98), .12, (.35, 4.30, 1.25)),
        ((-.32, 3.20, -1.05), .12, (-.55, 3.70, -1.35)),
        ((.65, 4.25, -.15), .11, (.95, 4.65, -.25)),
        ((-.75, 4.10, -.05), .11, (-1.10, 4.55, .15)),
    )
    for mid, r, tip in boughs:
        limb(p, (.04, 2.05, .02), mid, r, r * .62)
        limb(p, mid, tip, r * .58, r * .28)
    # Synty-style airy three-tiered flattened cushion pads (squash 0.56..0.64) revealing gnarled limbs underneath.
    lobes = (
        # Lower spreading bough cushions
        (-1.62, 3.22, .45, .96, .58), (1.68, 3.36, -.35, .98, .56),
        (.26, 3.55, 1.10, .86, .58), (-.52, 3.28, -1.12, .84, .60),
        (-1.12, 3.32, -.72, .78, .58), (1.16, 3.24, .74, .80, .58),
        # Mid-crown sculpted pads
        (-.08, 3.92, .08, 1.04, .60), (-1.15, 4.10, .28, .86, .62),
        (1.08, 4.18, -.22, .88, .60), (.42, 4.24, .64, .80, .62),
        (-.48, 4.08, -.78, .78, .60), (-1.88, 3.66, -.12, .64, .60),
        (1.92, 3.78, .28, .66, .60),
        # Sunlit upper crown tuft
        (.06, 4.78, -.06, .84, .64), (.62, 4.62, -.42, .64, .62),
    )
    faceted_foliage_cluster(p, lobes, region='hair', crown_region='skin', under_region='primary', seed=11, n=7, jitter=.20)


def birch(p):
    """A slender pale birch with a leaning, forked trunk and airy cut-gem foliage crown."""
    p.tube([V(0, 0, 0), V(0, .5, 0), V(.12, 1.8, .03), V(.02, 3.4, .08), V(.16, 4.9, .02)], [.16, .155, .13, .10, .06], 5, 'skin',
           up=Z, cap_start=False, cap_end=True, band_ao=[-.04, -.02, 0, .04])
    for k, y in enumerate((.55, 1.30, 2.10, 2.95)):
        t = y / 5.0
        p.lathe([(.16 - .09 * t + .012, y), (.16 - .09 * t + .012, y + .09 + .04 * (k % 2))], 5, 'secondary',
                center=(.12 * t, 0, .05 * t))
    for (x, y, z) in ((-.85, 3.90, .25), (.90, 4.30, -.25), (.15, 4.95, .55)):
        limb(p, (.08, 2.70, .05), (x, y, z), .06, .03, 'skin')
    lobes = (
        (.05, 3.55, 0, 1.02, .95), (-.85, 4.00, .25, .82, .94), (.90, 4.35, -.25, .84, .94),
        (.15, 5.15, .50, .76, .98), (-.30, 4.80, -.55, .68, .96),
    )
    faceted_foliage_cluster(p, lobes, region='hair', crown_region='accent', under_region='primary', seed=41, n=6, jitter=.22)


def fruit_tree(p):
    """A low orchard tree. Fruit sits on the lobe faces, never in the air."""
    trunk(p, [(0, 0, 0), (.08, .55, .02), (-.04, 1.10, .06)], [.24, .18, .15], n=6, seed=3, root_reach=1.8)
    for (x, y, z) in ((-.80, 1.85, .25), (.80, 1.95, -.15), (0, 2.20, .70), (.10, 2.35, -.60)):
        limb(p, (0, 1.0, 0), (x, y, z), .10, .06)
    lobes = ((0, 2.00, 0, 1.15, .85), (-.95, 1.85, .30, .86, .85), (.95, 1.90, -.25, .88, .85),
             (.15, 2.70, .30, .82, .88), (-.30, 2.05, -.80, .78, .85))
    faceted_foliage_cluster(p, lobes, region='hair', crown_region='skin', under_region='primary', seed=61, n=6, jitter=.20)
    # Fruit is pressed into the lobe faces: each sits 0.06 m inside the lobe radius.
    for k in range(12):
        x, y, z, r, _ = lobes[k % len(lobes)]
        a = rnd(k * 5.3) * tau
        el = -.15 + .45 * rnd(k * 2.9)
        rr = r * .86
        fx, fy, fz = x + rr * cos(a) * cos(el), y + r * .80 * sin(el) * .9, z + rr * sin(a) * cos(el)
        p.lathe([(.07, fy)], 4, 'accent', center=(fx, 0, fz), tip_start=V(fx, fy - .07, fz), tip_end=V(fx, fy + .07, fz))


def poplar(p):
    """A tall sculpted broadleaf poplar with organic staggered cut-gem foliage clusters."""
    trunk(p, [(0, 0, 0), (.04, 1.35, .02), (-.02, 3.1, -.02)], [.22, .15, .09], n=5, seed=5, roots=4)
    clusters = (
        (-0.34, 2.15, 0.22, 0.94, 1.36),
        (0.38, 2.55, -0.18, 0.92, 1.38),
        (0.05, 2.95, 0.36, 0.98, 1.42),
        (-0.32, 3.45, -0.28, 0.94, 1.44),
        (0.30, 3.90, 0.24, 0.88, 1.46),
        (-0.18, 4.45, 0.14, 0.84, 1.48),
        (0.20, 4.95, -0.16, 0.76, 1.50),
        (-0.08, 5.55, 0.08, 0.66, 1.52),
        (0.04, 6.20, -0.04, 0.50, 1.56),
    )
    faceted_foliage_cluster(p, clusters, region='hair', crown_region='hair', under_region='primary', seed=83, n=7, jitter=.26)


def bloom_bush(p):
    """A flowering shrub: sculpted leaf clusters with five-petal blossoms nestled on top."""
    lobes = ((0, .46, 0, .60, .86), (-.58, .32, .25, .46, .88), (.55, .34, -.18, .48, .88),
             (.12, .74, .25, .42, .88), (-.25, .62, -.32, .42, .88))
    faceted_foliage_cluster(p, lobes, region='hair', crown_region='hair', under_region='primary', seed=101, n=6, jitter=.22)
    for k, (x, z) in enumerate(((-.15, .05), (.20, -.05), (0, .18))):
        stick(p, (x, .035, z), (x * 2.2, .40, z * 2.0), .04, .025, 4, 'secondary', cap_start=True)
    for k in range(16):
        x, y, z, r, _ = lobes[k % len(lobes)]
        a = rnd(k * 3.7 + 1) * tau
        el = .25 + .55 * rnd(k * 1.3 + 2)
        fx, fz = x + r * .82 * cos(a) * cos(el), z + r * .82 * sin(a) * cos(el)
        fy = y + r * .70 * sin(el)
        flower_head(p, fx, fy, fz, .075, ('accent', 'metal', 'accent', 'eye')[k % 4], tilt=(.3 * cos(a), .3 * sin(a)))


def ivy_curtain(p):
    """Ivy that climbs a curtain wall and spills over its parapet. The wall face is Z=0, toward -Z."""
    stems = (((-.60, 0), (-.95, .80), (-.70, 1.60), (-1.00, 2.40), (-.75, 3.20), (-.95, 3.75)),
             ((-.55, .70), (-.20, 1.40), (-.35, 2.20), (.05, 2.90)),
             ((.30, 0), (.60, .90), (.35, 1.70), (.75, 2.50), (.50, 3.30), (.70, 3.85)),
             ((.55, 1.20), (1.00, 1.70), (.90, 2.30)), ((-.95, 2.40), (-.45, 3.00)))
    ivy_spray(p, stems, 3, face=0.0, density=1.0, size=.27)


def ivy_low(p):
    """A smaller ivy spray for a wall foot. The wall face is Z=0, toward -Z."""
    _block(p, 0, -.06, 0, .07, 1.10, .12, 'primary', ao=-.06)
    stems = (((-.30, .04), (-.55, .90), (-.25, 1.70), (-.50, 2.45)), ((.25, .04), (.50, 1.05), (.15, 2.05)),
             ((-.40, .60), (.05, 1.30), (.35, 1.60)))
    ivy_spray(p, stems, 7, face=0.0, density=1.0, size=.24)


def tall_grass(p):
    """Clumps of tall seeding grass for verges and banks."""
    for k, (x, z, h) in enumerate(((-.42, .10, .78), (-.10, -.22, .92), (.30, .05, .70), (.05, .36, .64),
                                   (-.48, -.38, .58), (.52, -.32, .82), (.40, .44, .60))):
        blade_tuft(p, x, z, h, 0.0, seed=k + 1, blades=5, regions=('hair', 'primary', 'hair', 'skin'), width=.032)
        if k % 2 == 0:
            p.lathe([(.020, h * .90)], 4, 'skin', center=(x, 0, z), cap_start=True, tip_end=V(x, h * 1.12, z))


def willow(p, kind):
    """A pollard, sapling, snag or coppice stool. Sculpted foliage crowns sit on bent branches."""
    height, arms = {'pollard': (1.48, 4), 'sapling': (.86, 3), 'snag': (1.74, 3), 'stool': (.32, 5)}[kind]
    trunk(p, [(0, 0, 0), (.04 * height, height * .5, .02 * height), (0, height, 0)], [.30, .19, .24], n=6, seed=9, roots=4,
          root_reach=1.7)
    crown = []
    for i in range(arms):
        a = 2 * pi * i / arms + .28
        tip = (.68 * cos(a), height + .48 + .18 * (i % 2), .68 * sin(a))
        limb(p, (0, height * .85, 0), tip, .12, .06, 'primary')
        if kind == 'snag':
            limb(p, tip, (.81 * cos(a), tip[1] + .36, .83 * sin(a)), .06, .02, 'primary')
        else:
            r = .48 if kind in ('sapling', 'stool') else .84
            crown.append((tip[0], tip[1] + r * .28, tip[2], r, .88))
    if crown:
        crown.append((0.0, height + (0.95 if kind == 'pollard' else 0.72), 0.0, .62 if kind == 'pollard' else .44, .90))
        faceted_foliage_cluster(p, crown, region='hair', crown_region='skin', under_region='primary', seed=121 + int(height * 10), n=6, jitter=.22)


def hedge(p):
    """A bound yard hedge: posts and rails half buried in unified faceted foliage lobes."""
    for z in (-.34, .34):
        for x in (-.90, .90):
            _block(p, x, z, 0, .69, .10, .09, 'primary')
        for h in (.19, .43):
            _block(p, 0, z, h, h + .07, 2, .055, 'secondary')
    lobes = [(-.72, .56, -.03, .42, 1.02), (-.30, .60, .04, .44, 1.02), (.10, .55, -.02, .42, 1.02),
             (.50, .59, .03, .44, 1.02), (.82, .54, -.02, .40, 1.02)]
    faceted_foliage_cluster(p, lobes, region='hair', crown_region='hair', under_region='primary', seed=141, n=6, jitter=.20)


# ---- ground ----------------------------------------------------------------------------

def terrain_tile(p, heights, base=.14, bump=.035, seed=0, side='secondary', bottom=0.0, regions=None):
    """A 2 x 2 ground tile with corner heights. Edges stay straight so tiles join. The inside rolls a little.

    Each of the nine top facets folds along its own diagonal and takes its own shade.
    """
    h00, h10, h11, h01 = heights  # corners (-1,-1), (1,-1), (1,1), (-1,1)
    n = 3

    def corner_h(u, v):
        return (h00 * (1 - u) * (1 - v) + h10 * u * (1 - v) + h11 * u * v + h01 * (1 - u) * v)

    grid = {}
    for i in range(n + 1):
        for j in range(n + 1):
            u, v = i / n, j / n
            y = base + corner_h(u, v)
            if 0 < i < n and 0 < j < n:
                y += jit(seed * 17 + i * 5 + j * 3, bump)
                dx, dz = jit(seed * 7 + i + j * 9, .12), jit(seed * 9 + i * 4 + j, .12)
            else:
                dx = dz = 0.0
            grid[i, j] = V(-1 + 2 * u + dx, y, -1 + 2 * v + dz)
    regs = regions or ('hair',) * 9
    for i in range(n):
        for j in range(n):
            a, b, c, d = grid[i, j], grid[i + 1, j], grid[i + 1, j + 1], grid[i, j + 1]
            k = i * n + j
            shade = (.018, -.016, .010, -.020, .022, -.010, .012, -.022, .0)[(k + seed) % 9]
            region = regs[k % len(regs)]
            if (i + j) % 2:
                p.face([p.vert(a), p.vert(b), p.vert(c)], region, ao=shade, toward=Y)
                p.face([p.vert(a), p.vert(c), p.vert(d)], region, ao=shade + .03, toward=Y)
            else:
                p.face([p.vert(a), p.vert(b), p.vert(d)], region, ao=shade, toward=Y)
                p.face([p.vert(b), p.vert(c), p.vert(d)], region, ao=shade + .03, toward=Y)
    # Skirts: earth sides down to the bed, for raised edges and the layout rim.
    edges = (([grid[i, 0] for i in range(n + 1)], -Z), ([grid[n, j] for j in range(n + 1)], X),
             ([grid[i, n] for i in range(n + 1)][::-1], Z), ([grid[0, j] for j in range(n + 1)][::-1], -X))
    for row, out in edges:
        if max(q.y for q in row) - bottom < .02:
            continue
        # The edges are straight, so one trapezoid closes each side.
        a, b = row[0], row[-1]
        quad(p, [a, b, V(b.x, bottom, b.z), V(a.x, bottom, a.z)], side, out, ao=-.10)


# ---- small turned wares ----------------------------------------------------------------

def vessel(p, x, z, y, kind, s=1.0, region='primary', n=6, rim=None):
    """A turned vessel standing at height `y`. Kinds: jug, bowl, amphora, jar, goblet, plate, cup."""
    profiles = {
        'jug': [(.07, 0), (.11, .06), (.10, .17), (.05, .24), (.065, .29)],
        'bowl': [(.05, 0), (.12, .05), (.15, .09)],
        'amphora': [(.03, 0), (.10, .12), (.13, .30), (.06, .46), (.05, .54), (.08, .57)],
        'jar': [(.12, 0), (.20, .14), (.21, .38), (.14, .52), (.15, .58)],
        'goblet': [(.04, 0), (.012, .02), (.012, .09), (.045, .14), (.05, .19)],
        'plate': [(.10, 0), (.13, .02)],
        'cup': [(.04, 0), (.05, .09)],
    }[kind]
    prof = [(r * s, y + h * s) for r, h in profiles]
    regions = [region] * (len(prof) - 1)
    if rim and len(regions) > 1:
        regions[-1] = rim
    p.lathe(prof, n, region, center=(x, 0, z), cap_start=kind in ('plate', 'bowl', 'cup'), cap_end=kind in ('plate',),
            band_regions=regions, band_ao=[-.04 + .03 * k for k in range(len(regions))])
    if kind in ('jug', 'amphora', 'jar', 'goblet', 'cup', 'bowl'):
        # A dark mouth reads the vessel as hollow.
        r_top = prof[-1][0] * .82
        p.lathe([(r_top, prof[-1][1] - .01 * s)], n, 'secondary', center=(x, 0, z), cap_end=True, ao=-.10)
    if kind == 'jug':
        stick(p, (x + .10 * s, y + .20 * s, z), (x + .14 * s, y + .12 * s, z), .012 * s, .012 * s, 3, region)


def candle(p, x, y, z, h=.16, r=.022, holder=True):
    if holder:
        p.lathe([(.05, y), (.035, y + .02), (.012, y + .05), (.04, y + .07)], 5, 'metal', center=(x, 0, z),
                cap_start=True, cap_end=True)
        y += .07
    p.lathe([(r, y), (r, y + h)], 5, 'skin', center=(x, 0, z), cap_end=True)
    p.lathe([(r * .8, y + h + .005)], 4, 'eye', center=(x, 0, z), tip_start=V(x, y + h, z),
            tip_end=V(x, y + h + .085, z), ao=.2)


def loaf(p, x, y, z, length, turn, region='primary'):
    with p.placed(Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, 'Y')):
        lobe(p, (0, length * .22, 0), length * .5, x * 9 + z * 5, n=5, squash=.55, regions=(region, region, 'skin'),
             rows=SMALL_ROWS, stretch=(1.0, .55), jitter=.08)


def log(p, a, b, r, region='primary', end='skin'):
    stick(p, a, b, r, r * .95, 6, region, cap_start=True, cap_end=True)


# ---- hall and kitchen clutter --------------------------------------------------------

def feast_setting(p):
    """Place settings for a long table. Y=0 is the table top. It spans 3.0 x 0.9 along X."""
    for k, x in enumerate((-1.15, -.42, .42, 1.15)):
        for side in ((-1, 1) if k in (1, 2) else (1,)):
            vessel(p, x, side * .30, 0, 'plate', 1.0, 'metal', n=5)
        vessel(p, x + .18, -.36 if k % 2 else .36, 0, 'goblet', 1.0, 'metal', n=4)
    # A roast fowl on a pewter charger.
    vessel(p, 0, 0, 0, 'plate', 1.9, 'metal', n=6)
    lobe(p, (0, .11, 0), .15, 7, n=6, squash=.75, regions=('primary', 'primary', 'skin'), rows=SMALL_ROWS,
         stretch=(1.25, .9))
    for side in (-1, 1):
        stick(p, (side * .10, .08, .05), (side * .22, .12, .12), .035, .02, 4, 'primary', cap_end=True)
    # Bread, pie, cheese and a fruit bowl.
    loaf(p, -.78, .0, .05, .30, .4)
    loaf(p, -.62, .0, -.12, .24, -.3)
    p.lathe([(.16, 0), (.18, .05), (.15, .07)], 7, 'primary', center=(.78, 0, .04), cap_start=True, cap_end=True,
            band_regions=['primary', 'skin'])
    vessel(p, -1.55, 0, 0, 'bowl', 1.1, 'secondary', n=6)
    for k in range(3):
        p.lathe([(.035, .08 + .02 * k)], 5, 'accent', center=(-1.55 + .04 * (k - 1), 0, .03 * (k - 1)),
                tip_start=V(-1.55 + .04 * (k - 1), .045 + .02 * k, .03 * (k - 1)),
                tip_end=V(-1.55 + .04 * (k - 1), .115 + .02 * k, .03 * (k - 1)))
    vessel(p, 1.52, .05, 0, 'jug', 1.1, 'secondary', n=6)
    for x in (-.30, .30):
        candle(p, x, 0, 0, h=.18)


def potter_shelf(p):
    """A potter's wall rack: three shelves of jugs, bowls, jars and amphorae. The wall is at Z=0, toward -Z."""
    for x in (-.95, .95):
        _block(p, x, -.20, 0, 2.00, .08, .36, 'secondary')
    for y in (.08, .76, 1.40, 1.96):
        _block(p, 0, -.20, y, y + .05, 2.0, .38, 'secondary', ao=.08)
    wares = (
        (.13, (('jar', -.62, .95), ('amphora', -.10, 1.0), ('jar', .40, .85), ('bowl', .78, 1.3))),
        (.81, (('jug', -.70, 1.1), ('jug', -.45, .95), ('bowl', -.08, 1.2), ('plate', .25, 1.4), ('cup', .52, 1.2),
               ('jug', .76, 1.0))),
        (1.45, (('bowl', -.70, 1.0), ('bowl', -.70, .80), ('amphora', -.20, .80), ('jug', .25, .90),
                ('cup', .50, 1.1), ('cup', .72, 1.0))),
    )
    for y, row in wares:
        stack = {}
        for k, (kind, x, s) in enumerate(row):
            base = y + stack.get(x, 0)
            region = ('primary', 'skin', 'accent', 'hair')[k % 4] if kind != 'plate' else 'skin'
            vessel(p, x, -.20 + jit(k + y, .04), base, kind, s, region, n=5, rim='skin' if region != 'skin' else None)
            if kind == 'bowl':
                stack[x] = stack.get(x, 0) + .07 * s


def potter_kiln(p):
    """A beehive kiln with a glowing mouth, a stoking pile, a kick wheel and drying pots. The mouth faces -Z."""
    p.lathe([(1.05, 0), (1.08, .45), (.96, 1.15), (.62, 1.70), (.28, 1.98)], 8, 'skin', cap_start=True,
            band_regions=['skin', 'skin', 'primary', 'primary'], band_ao=[-.06, 0, .04, .02])
    p.lathe([(.20, 1.98), (.18, 2.40)], 6, 'primary', cap_end=True)
    p.lathe([(.13, 2.38)], 6, 'secondary', cap_end=True, ao=-.1)
    # The stoke hole: a dark arch with live coals.
    p.box((0, .42, -1.02), (.62, .74, .14), 'secondary', ao=-.10)
    p.box((0, .28, -1.08), (.44, .40, .04), 'eye', ao=.1)
    p.box((0, .82, -1.10), (.74, .10, .20), 'primary', bevel=.02)
    for k in range(4):
        log(p, (-.95 + .02 * k, .07 + .12 * (k % 2), -1.30 - .14 * k), (-.30 + .03 * k, .07 + .12 * (k % 2), -1.40 - .1 * k),
            .06, 'secondary')
    # A kick wheel and a stool.
    wx, wz = 1.30, -.95
    p.lathe([(.32, .08), (.32, .14)], 8, 'primary', center=(wx, 0, wz), cap_start=True, cap_end=True)
    stick(p, (wx, .14, wz), (wx, .70, wz), .04, .04, 4, 'secondary')
    p.lathe([(.20, .70), (.20, .75)], 8, 'primary', center=(wx, 0, wz), cap_start=True, cap_end=True)
    vessel(p, wx, wz, .75, 'jar', .5, 'accent', n=6)
    _block(p, wx + .45, wz, 0, .42, .30, .30, 'secondary')
    # A board of pots drying.
    _block(p, -1.45, .55, .30, .36, .80, .42, 'primary')
    for k, (dx, kind) in enumerate(((-.25, 'jar'), (0, 'jug'), (.25, 'bowl'))):
        vessel(p, -1.45 + dx, .55, .36, kind, .65, 'accent' if k % 2 else 'skin', n=6)
    for k in (-1, 1):
        _block(p, -1.45 + k * .33, .55, 0, .30, .07, .34, 'secondary')


def amphora_rack(p):
    """A timber rack of leaning amphorae and three big storage jars."""
    for x in (-.90, .90):
        for z in (-.25, .25):
            _block(p, x, z, 0, .95, .07, .07, 'secondary')
    for y, z in ((.30, -.25), (.30, .25), (.75, -.25), (.75, .25)):
        _block(p, 0, z, y, y + .06, 1.90, .07, 'primary')
    for k, x in enumerate((-.60, -.20, .20, .60)):
        with p.placed(Matrix.Translation((x, .06, -.05)) @ Matrix.Rotation(-.35, 4, 'X')):
            vessel(p, 0, 0, 0, 'amphora', 1.45, ('primary', 'accent', 'primary', 'skin')[k], n=6, rim='skin')
    for k, (x, z, s) in enumerate(((-.55, .80, 1.25), (.10, .85, 1.1), (.65, .78, 1.2))):
        vessel(p, x, z, 0, 'jar', s, ('primary', 'skin', 'accent')[k], n=7, rim='skin')


def smithy_anvil(p):
    """An anvil on a root-flared stump, a quench tub, hammers, tongs and horseshoes."""
    trunk(p, [(0, 0, 0), (0, .55, 0)], [.30, .28], n=7, seed=13, roots=4, root_reach=1.6)
    p.lathe([(.28, .55)], 7, 'skin', center=(0, 0, 0), cap_end=True)
    # The anvil: waist, face and a tapered horn.
    p.box((0, .63, 0), (.24, .16, .16), 'metal', taper=(.7, .8))
    p.box((0, .78, 0), (.46, .14, .20), 'metal', bevel=.015)
    stick(p, (.23, .80, 0), (.50, .82, 0), .07, .01, 5, 'metal', cap_start=True)
    p.box((-.27, .80, 0), (.10, .10, .18), 'metal')
    # Hammer and a hot bar on the face.
    stick(p, (-.05, .86, .04), (-.30, .87, .20), .016, .016, 4, 'primary', cap_end=True)
    p.box((-.02, .88, .02), (.12, .05, .05), 'metal', right=V(.78, 0, -.62))
    p.box((.08, .87, -.04), (.26, .022, .03), 'eye', ao=.1)
    # Quench tub with iron hoops and dark water.
    qx, qz = .95, .10
    p.lathe([(.32, 0), (.36, .55)], 8, 'primary', center=(qx, 0, qz), cap_start=True, band_ao=[-.04])
    for y in (.10, .42):
        p.lathe([(.345 + .03 * y, y), (.35 + .03 * y, y + .05)], 8, 'metal', center=(qx, 0, qz))
    p.lathe([(.32, .50)], 8, 'secondary', center=(qx, 0, qz), cap_end=True, ao=-.1)
    stick(p, (qx - .10, .48, qz), (qx - .25, 1.00, qz - .05), .012, .012, 3, 'metal')
    stick(p, (qx - .08, .48, qz + .03), (qx - .24, 1.00, qz - .01), .012, .012, 3, 'metal')
    # Sledge hammer and horseshoes on the ground.
    stick(p, (-.70, .03, -.30), (-.10, .03, -.55), .022, .022, 4, 'primary', cap_end=True)
    p.box((-.75, .06, -.28), (.10, .12, .20), 'metal', right=V(.93, 0, -.37))
    for k, (x, z) in enumerate(((-.50, .40), (-.30, .48))):
        p.lathe([(.07, .0), (.07, .02)], 6, 'metal', center=(x, 0, z), cap_end=True)


def smithy_bellows(p):
    """Great bellows on a frame, a coal heap, and a tool board on the wall behind (wall at Z=+0.6)."""
    # Frame and bellows: two boards with a leather body between them.
    for x in (-.55, .35):
        _block(p, x, 0, 0, .70, .08, .50, 'secondary')
    _block(p, -.10, 0, .66, .72, 1.00, .54, 'primary')
    board = [V(-.60, .74, -.25), V(.30, .74, -.12), V(.30, .74, .12), V(-.60, .74, .25)]
    top = [V(q.x, q.y + .24 + (.10 if q.x < 0 else -.04), q.z) for q in board]
    p.loft([board, [V(q.x, q.y + .14, q.z * 1.25) for q in board], top], 'skin', cap_end=True,
           band_regions=['accent', 'accent'], band_ao=[-.08, .02])
    _block(p, -.15, 0, top[0].y + .02, top[0].y + .05, 1.0, .52, 'primary')
    stick(p, (.30, .80, 0), (.70, .78, 0), .04, .02, 5, 'metal', cap_end=True)
    stick(p, (-.60, 1.08, 0), (-.95, 1.35, 0), .025, .025, 4, 'secondary', cap_end=True)
    # Coal heap and a shovel.
    lobe(p, (1.05, .12, -.05), .38, 17, n=7, squash=.45, regions=('secondary', 'secondary', 'metal'), rows=SMALL_ROWS)
    stick(p, (.80, .02, -.45), (1.35, .75, .20), .02, .02, 4, 'primary', cap_end=True)
    p.box((.80, .05, -.47), (.18, .02, .22), 'metal', right=V(.71, 0, .71))
    # The tool board on the wall.
    wz = .58
    _block(p, .30, wz, .95, 1.85, 1.50, .04, 'primary')
    for k, x in enumerate((-.30, -.05, .20, .45, .70, .90)):
        stick(p, (x, 1.70, wz - .03), (x + .03 * (k % 2), 1.10 + .08 * (k % 3), wz - .04), .016, .016, 3,
              'primary' if k % 2 else 'metal', cap_end=True)
        if k % 2 == 0:
            p.box((x + .03 * (k % 2), 1.12 + .08 * (k % 3), wz - .05), (.11, .06, .05), 'metal')
    for x in (-.40, .95):
        p.lathe([(.08, 1.50), (.08, 1.52)], 6, 'metal', center=(x, 0, wz - .02), cap_end=True)


def altar(p):
    """A stone altar dressed in a fringed cloth with candelabra, a reliquary and a kneeler. It faces -Z."""
    p.box((0, .02, 0), (2.20, .04, 1.20), 'skin', ao=-.04)
    p.box((0, .10, -.05), (1.90, .16, 1.00), 'skin', bevel=.02)
    p.box((0, .58, .10), (1.70, .80, .66), 'skin', bevel=.02, ao=-.02)
    p.box((0, 1.01, .10), (1.86, .06, .76), 'skin', bevel=.015)
    # The cloth hangs over the front with a gold band.
    p.box((0, 1.045, .10), (1.88, .02, .80), 'metal')
    p.box((0, .78, -.31), (1.60, .52, .02), 'accent', ao=.02)
    p.box((0, .55, -.322), (1.60, .06, .01), 'metal')
    p.box((0, .78, -.325), (.24, .40, .01), 'metal')
    p.box((0, .78, -.327), (.06, .30, .006), 'accent')
    # Reliquary with a gabled lid and a standing cross.
    p.box((0, 1.15, .18), (.40, .20, .24), 'metal', bevel=.012)
    p.loft([[V(x, 1.25, z) for x, z in ((-.21, .05), (.21, .05), (.21, .31), (-.21, .31))],
            [V(x, 1.36, .18) for x in (-.21, .21, .21, -.21)]], 'metal', cap_end=False)
    stick(p, (0, 1.05, .40), (0, 1.75, .40), .025, .025, 4, 'metal', cap_end=True)
    stick(p, (-.17, 1.55, .40), (.17, 1.55, .40), .022, .022, 4, 'metal', cap_start=True, cap_end=True)
    # Candelabra of three lights at each end.
    for side in (-1, 1):
        x = side * .66
        p.lathe([(.09, 1.05), (.05, 1.08), (.02, 1.15), (.02, 1.40)], 6, 'metal', center=(x, 0, .18), cap_start=True)
        stick(p, (x - .16, 1.40, .18), (x + .16, 1.40, .18), .015, .015, 3, 'metal')
        for dx in (-.16, 0, .16):
            candle(p, x + dx, 1.40 + (.06 if dx == 0 else 0), .18, h=.14, r=.02, holder=False)
    # A kneeler in front.
    p.box((0, .12, -.82), (1.40, .24, .26), 'primary', bevel=.02)
    p.box((0, .26, -.82), (1.30, .05, .22), 'accent')


def candle_stand(p):
    """A tall iron floor candelabrum with a drip pan and three candles."""
    for k in range(3):
        a = k * tau / 3
        stick(p, (0, .30, 0), (.26 * cos(a), .0, .26 * sin(a)), .02, .02, 3, 'metal', cap_end=True)
    p.lathe([(.035, .25), (.025, .40), (.025, 1.30), (.05, 1.36)], 5, 'metal', cap_start=True)
    p.lathe([(.16, 1.36), (.18, 1.40)], 7, 'metal', cap_start=True, cap_end=True)
    for k, (dx, dz, h) in enumerate(((0, 0, .22), (.09, .05, .16), (-.08, .06, .13))):
        candle(p, dx, 1.40, dz, h=h, r=.024, holder=False)


def ceiling_joists(p):
    """A plastered ceiling with joists for a 4 x 4 bay. Its top is at Y=0.18; the plaster looks down."""
    for x in (-1.6, -.8, 0, .8, 1.6):
        _block(p, x, 0, .02, .18, .12, 3.96, 'primary', ao=-.04)
    for z in (-1.92, 1.92):
        _block(p, 0, z, 0, .20, 4.0, .16, 'secondary')
    for k in range(4):
        x0 = -2 + k * 1.0
        quad(p, [(x0, .175, -1.85), (x0 + 1.0, .175, -1.85), (x0 + 1.0, .175, 1.85), (x0, .175, 1.85)], 'skin', -Y,
             ao=.08 - .03 * (k % 2))


def hall_dado(p):
    """Stone dado, chair rail, timber pilasters and a wall plate with brackets for a 4 m wall face at Z=0 toward -Z."""
    w = 4.0
    # Two courses of dressed stone blocks below the rail.
    for row, (low, high) in enumerate(((0, .45), (.45, .90))):
        count = 5
        step = w / count
        for k in range(count + (row % 2)):
            x0 = -w / 2 + step * (k - .5 * (row % 2))
            a, b = max(x0, -w / 2), min(x0 + step, w / 2)
            if b - a < .1:
                continue
            p.plate(V((a + b) / 2, (low + high) / 2, -.01), -Z, Y, b - a - .025, high - low - .025, .035, 'skin',
                    shrink=.90, back=False, ao=(.05, -.04, .02, -.06, .03)[(k + row) % 5])
    _block(p, 0, -.07, .90, 1.00, w, .10, 'primary', bevel=.012)
    # Pilasters with a base block and a capital.
    for x in (-1.90, 0, 1.90):
        _block(p, x, -.055, 1.00, 2.24, .16, .07, 'primary', ao=-.02)
        _block(p, x, -.08, 2.12, 2.24, .24, .12, 'secondary')
    # Wall plate with curved brackets.
    _block(p, 0, -.09, 2.24, 2.40, w, .16, 'secondary', ao=.04)
    for x in (-1.90, 0, 1.90):
        p.loft([[V(x - .04, 2.24, -.02), V(x + .04, 2.24, -.02), V(x + .04, 2.24, -.32), V(x - .04, 2.24, -.32)],
                [V(x - .04, 1.94, -.02), V(x + .04, 1.94, -.02), V(x + .04, 2.10, -.12), V(x - .04, 2.10, -.12)]],
               'secondary', cap_end=True)


def hall_trophies(p):
    """A wall group: a stag head, a round shield on crossed spears, a framed portrait and two sconces.

    The wall is at Z=0, toward -Z. The group is 3 m wide. Its local Y=0 is 1.19 m above the floor.
    """
    with p.placed(Matrix.Translation((0, -1.19, 0))):
        _trophies(p)


def _trophies(p):
    # Stag head on a shield board.
    p.plate(V(-1.05, 1.95, -.01), -Z, Y, .36, .46, .04, 'primary', shrink=.8)
    lobe(p, (-1.05, 1.92, -.15), .13, 3, n=6, squash=1.3, regions=('secondary', 'primary', 'primary'),
         rows=SMALL_ROWS, stretch=(.8, 1.0))
    stick(p, (-1.05, 1.85, -.20), (-1.05, 1.76, -.32), .06, .035, 5, 'primary', cap_end=True)
    for side in (-1, 1):
        stick(p, (-1.05 + side * .06, 2.02, -.15), (-1.05 + side * .30, 2.36, -.12), .018, .01, 3, 'skin')
        stick(p, (-1.05 + side * .20, 2.20, -.135), (-1.05 + side * .14, 2.38, -.12), .012, .006, 3, 'skin')
        stick(p, (-1.05 + side * .26, 2.30, -.125), (-1.05 + side * .38, 2.44, -.11), .012, .006, 3, 'skin')
    # Crossed spears behind a round shield with a boss.
    for side in (-1, 1):
        stick(p, (side * .55, 1.20, -.05), (-side * .55, 2.30, -.05), .018, .018, 4, 'primary', cap_start=True)
        stick(p, (-side * .55, 2.30, -.05), (-side * .66, 2.41, -.05), .04, .002, 4, 'metal')
    with p.placed(Matrix.Translation((0, 1.75, -.06)) @ Matrix.Rotation(-pi / 2, 4, 'X')):
        p.lathe([(.36, -.01), (.36, .03), (.30, .05)], 10, 'metal', cap_end=True, band_regions=['metal', 'accent'])
        p.lathe([(.08, .05)], 6, 'metal', tip_end=V(0, .12, 0))
        p.box((0, .055, 0), (.56, .01, .08), 'skin')
    # Portrait in a gilt frame.
    p.plate(V(1.05, 1.85, -.01), -Z, Y, .62, .78, .05, 'metal', shrink=.85)
    p.plate(V(1.05, 1.85, -.055), -Z, Y, .48, .62, .01, 'hair', shrink=.95)
    lobe(p, (1.05, 1.88, -.07), .11, 5, n=5, squash=1.2, regions=('skin', 'skin', 'skin'), rows=SMALL_ROWS,
         stretch=(1.0, .2))
    p.plate(V(1.05, 1.64, -.065), -Z, Y, .30, .22, .01, 'accent', shrink=.7)
    # Sconces.
    for x in (-1.45, 1.45):
        p.plate(V(x, 1.55, -.01), -Z, Y, .08, .26, .02, 'metal', shrink=.8)
        stick(p, (x, 1.52, -.02), (x, 1.58, -.18), .014, .014, 3, 'metal')
        candle(p, x, 1.56, -.20, h=.14, r=.02)


def scribe_desk(p):
    """A slant-top writing desk with books, scrolls, an inkwell, a candle, a stool and a chest. It faces -Z."""
    for x in (-.55, .55):
        for z in (-.20, .20):
            _block(p, x, z, 0, .74, .07, .07, 'secondary')
    _block(p, 0, 0, .20, .25, 1.10, .40, 'secondary')
    with p.placed(Matrix.Translation((0, .86, 0)) @ Matrix.Rotation(-.30, 4, 'X')):
        p.box((0, 0, 0), (1.24, .05, .56), 'primary', bevel=.01)
        p.box((-.15, .035, .02), (.46, .015, .34), 'skin')
        p.box((-.15, .045, .02), (.02, .01, .32), 'secondary')
    _block(p, 0, .27, .95, 1.00, 1.24, .12, 'primary')
    vessel(p, .45, .27, 1.0, 'cup', .7, 'secondary', n=5)
    stick(p, (.45, 1.04, .27), (.40, 1.24, .22), .006, .002, 3, 'skin')
    candle(p, -.48, 1.0, .27, h=.14)
    # Books stacked on the shelf below and a scroll basket.
    for k, (h, region) in enumerate(((.07, 'accent'), (.06, 'hair'), (.08, 'primary'))):
        p.box((-.30 + .02 * k, .25 + .07 * k + h / 2, 0), (.34, h, .26), region, right=V(cos(.2 * k), 0, sin(.2 * k)))
    p.lathe([(.14, .25), (.16, .42)], 6, 'primary', center=(.30, 0, 0), cap_start=True)
    for k in range(4):
        a = k * tau / 4 + .4
        stick(p, (.30 + .05 * cos(a), .27, .05 * sin(a)), (.30 + .09 * cos(a), .58, .09 * sin(a)), .03, .03, 5, 'skin',
              cap_end=True)
    # Stool and an iron-bound chest.
    p.lathe([(.18, .44), (.18, .48)], 6, 'primary', center=(0, 0, -.55), cap_start=True, cap_end=True)
    for k in range(3):
        a = k * tau / 3
        stick(p, (.08 * cos(a), .45, -.55 + .08 * sin(a)), (.16 * cos(a), 0, -.55 + .16 * sin(a)), .02, .02, 3,
              'secondary')
    p.box((1.05, .22, .05), (.70, .44, .44), 'primary', bevel=.02)
    for x in (.80, 1.30):
        p.box((x, .23, .05), (.05, .46, .46), 'metal')
    p.box((1.05, .30, -.18), (.10, .12, .02), 'metal')


# ---- camp and siege ------------------------------------------------------------------

def pavilion(p):
    """A striped round pavilion with a scalloped valance, guy ropes, pegs and a pennant. The door faces -Z."""
    n = 12
    r, wall, peak = 1.55, 1.55, 3.05
    for i in range(n):
        a0, a1 = i * tau / n, (i + 1) * tau / n
        region = 'accent' if i % 2 else 'skin'
        lo0, lo1 = V(r * cos(a0), 0, r * sin(a0)), V(r * cos(a1), 0, r * sin(a1))
        hi0, hi1 = V(r * cos(a0), wall, r * sin(a0)), V(r * cos(a1), wall, r * sin(a1))
        door = abs(((a0 + a1) / 2) - 3 * pi / 2) < .3
        if not door:
            quad(p, [lo0, lo1, hi1, hi0], region, V(cos((a0 + a1) / 2), 0, sin((a0 + a1) / 2)), ao=-.04)
        top = V(0, peak, 0)
        p.face([p.vert(hi0), p.vert(hi1), p.vert(top)], region, ao=.04, away_from=V(0, wall, 0))
        # A scalloped valance point under the eave.
        mid = (a0 + a1) / 2
        rr = r + .06
        p.face([p.vert(V(rr * cos(a0), wall + .02, rr * sin(a0))), p.vert(V(rr * cos(a1), wall + .02, rr * sin(a1))),
                p.vert(V(rr * cos(mid), wall - .26, rr * sin(mid)))], 'metal' if i % 2 else 'accent',
               toward=V(cos(mid), 0, sin(mid)))
    # The door flaps are tied back.
    for side in (-1, 1):
        a = 3 * pi / 2 + side * .26
        p.face([p.vert(V(r * cos(a), 0, r * sin(a))), p.vert(V(r * cos(a), wall, r * sin(a))),
                p.vert(V(r * 1.05 * cos(a + side * .25), .35, r * 1.05 * sin(a + side * .25)))], 'skin',
               toward=V(0, 0, -1))
    p.lathe([(.06, .0), (.05, peak + .45)], 5, 'secondary', cap_end=True)
    p.face([p.vert(V(0, peak + .42, 0)), p.vert(V(0, peak + .22, 0)), p.vert(V(.55, peak + .30, .02))], 'accent',
           toward=Z)
    p.face([p.vert(V(0, peak + .42, 0)), p.vert(V(.55, peak + .30, -.02)), p.vert(V(0, peak + .22, 0))], 'accent',
           toward=-Z)
    for i in range(6):
        a = i * tau / 6 + .3
        top = V((r + .02) * cos(a), wall - .02, (r + .02) * sin(a))
        peg = V((r + 1.05) * cos(a), .05, (r + 1.05) * sin(a))
        stick(p, top, peg, .010, .010, 3, 'skin')
        stick(p, peg - V(0, .05, 0), peg + V(0, .14, 0), .025, .02, 4, 'secondary', cap_end=True)


def stake_barricade(p):
    """Crossed sharpened stakes on a log rail (a cheval-de-frise). 2.4 m long along X."""
    log(p, (-1.2, .42, 0), (1.2, .42, 0), .09, 'primary')
    for k, x in enumerate((-1.0, -.5, 0, .5, 1.0)):
        for side in (-1, 1):
            a = V(x + .02 * side, .42, 0)
            tip = V(x + jit(k * 2 + side, .08), .42 + .78, side * .78)
            foot = V(x, .0 + .03, -side * .58)
            stick(p, foot, a, .045, .045, 5, 'primary', cap_start=True)
            stick(p, a, tip, .045, .005, 5, 'primary')
        stick(p, (x - .03, .40, -.05), (x + .03, .46, .05), .05, .05, 4, 'secondary')


def mantlet(p):
    """A wheeled plank shield with iron straps, a prop pole and a slot. It faces -Z."""
    for k in range(7):
        x = -.84 + k * .28
        h = 1.80 + .06 * ((k * 5) % 3)
        _block(p, x, -.02 * (k % 2), .18, h, .26, .07, 'primary', ao=jit(k, .05))
        p.loft([[V(x - .13, h, -.035), V(x + .13, h, -.035), V(x + .13, h, .035), V(x - .13, h, .035)]], 'primary',
               tip_end=V(x, h + .14, 0))
    for y in (.45, 1.45):
        _block(p, 0, -.06, y, y + .08, 2.0, .02, 'metal')
        for x in (-.70, 0, .70):
            p.box((x, y + .04, -.075), (.04, .04, .02), 'metal')
    _block(p, 0, -.07, 1.12, 1.22, .46, .02, 'secondary')
    for side in (-1, 1):
        x = side * .72
        p.prism((x, .24, .10), (x, .24, .22), .24, .24, 8, 'primary', up=Y)
        p.prism((x, .24, .08), (x, .24, .24), .06, .06, 6, 'metal', up=Y)
    stick(p, (0, 1.30, .05), (0, .02, 1.10), .04, .04, 4, 'secondary', cap_end=True)


# ---- ground dressing ------------------------------------------------------------------

def rock(p, x, z, r, seed, squash=.62, moss=True, n=6):
    """A craggy boulder sunk a little into the ground."""
    lobe(p, (x, r * squash * .45, z), r, seed, n=n, squash=squash, jitter=.30, base=0.0,
         regions=('primary', 'skin', 'hair' if moss else 'skin'), rows=((-.55, .80), (-.05, 1.0), (.40, .78), (.66, .40)))


def rock_cluster(p):
    """Stratified mossy boulders with fern tufts between them (powered by polycraft)."""
    boulders = (
        (0.0, 0.0, 0.0, .66, .74, True),
        (.72, 0.0, .30, .44, .66, True),
        (-.56, 0.0, .38, .36, .62, True),
        (.32, 0.0, -.54, .28, .58, False),
    )
    stratified_rock_cluster(p, boulders, region='skin', shade_region='primary', moss_region='hair', seed=201, n=6)
    for k, (x, z) in enumerate(((.35, .62), (-.85, -.15), (.95, -.25))):
        blade_tuft(p, x, z, .45, 0, seed=k + 21, blades=5, regions=('hair', 'primary'), width=.04)


def crag(p):
    """A tall stepped crag with stratified rocky ledges and scrub, 4 m wide. Open face looks toward -Z."""
    boulders = (
        (-1.10, 0.0, .20, 1.30, .95, False), (.90, 0.0, .40, 1.40, 1.10, False),
        (0.0, 1.30, .70, 1.15, .90, False), (-.95, 1.80, .90, .85, .90, True),
        (1.10, 2.10, .95, .80, .80, True), (.05, 2.70, 1.10, .70, .70, True),
        (1.50, .30, -.60, .55, .70, True), (-1.55, .20, -.70, .50, .70, True),
    )
    stratified_rock_cluster(p, boulders, region='skin', shade_region='primary', moss_region='hair', seed=301, n=6)
    for k, (x, y, z) in enumerate(((-.90, 2.15, .82), (.95, 2.35, .85), (0.05, 2.95, 1.05), (1.35, .55, -.40))):
        clump(p, x, y, z, .36, .38, 'hair', n=5, seed=331 + k)


def castle_banner(p):
    """Tall wall-mounted heraldic swallowtail banner with wrought-iron bracket and carved emblem.

    Mounts flush on a wall at Z=0 facing -Z (`Y=0` is the tail tip, bracket hangs at `Y=3.05`).
    """
    # Iron bracket bar, wall plates & spear-tip finials.
    _block(p, 0, -.12, 2.92, 3.00, 1.18, .06, 'metal', ao=.04)
    for sx in (-1, 1):
        _block(p, sx * .56, -.06, 2.90, 3.02, .08, .18, 'metal')
        p.lathe([(.05, 2.96)], 5, 'accent', center=(sx * .64, 0, -.12),
                tip_start=V(sx * .59, 2.96, -.12), tip_end=V(sx * .74, 2.96, -.12))
    # Subtle pleated vertical banner cloth with cream border and swallowtail notch.
    zs = (-.13, -.15, -.12, -.15, -.13)
    ys = (2.94, 2.25, 1.50, .75, .28)
    for k in range(len(ys) - 1):
        y0, y1, z0, z1 = ys[k], ys[k + 1], zs[k], zs[k + 1]
        _block(p, 0, (z0 + z1) * .5, y1, y0, .92, .035, 'eye', ao=.04 if k % 2 == 0 else -.04)
        for sx in (-1, 1):
            _block(p, sx * .43, (z0 + z1) * .5 - .015, y1, y0, .09, .025, 'skin', ao=.06)
    # Swallowtail twin points at bottom (`y = 0.28 -> 0.0`).
    for sx in (-1, 1):
        p.face([p.vert(V(sx * .46, .28, -.14)), p.vert(V(0.0, .28, -.14)), p.vert(V(sx * .26, 0.0, -.16))], 'eye', ao=-.02, toward=-Z)
        p.face([p.vert(V(0.0, .28, -.12)), p.vert(V(sx * .46, .28, -.12)), p.vert(V(sx * .26, 0.0, -.14))], 'eye', ao=-.06, toward=Z)
    # Raised geometric heraldic diamond-chevron emblem facing -Z.
    with p.placed(Matrix.Translation((0.0, 1.90, -.16)) @ Matrix.Rotation(pi, 4, 'Y')):
        geometric_emblem(p, 0.0, 0.0, 0.0, .48, region='skin', inner='accent')


def bunting_arch(p):
    """Pair of heraldic timber poles spanning 5.4 m with sagging festive pennant bunting overhead."""
    span = 2.70
    for sx in (-1, 1):
        x = sx * span
        _block(p, x, 0, 0, .42, .44, .44, 'primary', bevel=.03, ao=-.06)
        _block(p, x, 0, .42, 3.85, .16, .16, 'secondary', cap_start=False)
        _block(p, x, 0, 3.85, 3.96, .24, .24, 'metal', ao=.06)
        p.lathe([(.07, 3.96)], 6, 'accent', center=(x, 0, 0), cap_start=True, tip_end=V(x, 4.30, 0))
        # Short timber cross-arm & hanging mini-pennant on outer side of each pole.
        p.prism((x, 3.40, 0), (x + sx * .52, 3.40, 0), .035, .028, 4, 'secondary', up=Y)
        p.face([p.vert(V(x + sx * .10, 3.38, -.01)), p.vert(V(x + sx * .48, 3.38, -.01)), p.vert(V(x + sx * .29, 2.55, -.04))], 'accent', ao=.04, toward=-Z)
        p.face([p.vert(V(x + sx * .48, 3.38, .01)), p.vert(V(x + sx * .10, 3.38, .01)), p.vert(V(x + sx * .29, 2.55, -.02))], 'accent', ao=-.04, toward=Z)
    catenary_strand(
        p, (-span, 3.72, 0.0), (span, 3.72, 0.0), sag=.56, radius=.020, segments=10, region='primary',
        pennants={'count': 11, 'width': .32, 'drop': .42, 'regions': ('accent', 'skin', 'eye')},
    )
    catenary_strand(
        p, (-span, 3.42, .12), (span, 3.42, -.12), sag=.40, radius=.014, segments=8, region='secondary',
    )


def keep_citadel(p):
    """Soaring tiered Gothic Great Keep centerpiece (Synty POLYGON Fantasy Kingdom hero skyline).

    Faces -Z; spans ~12 m wide x 15 m tall (`hero` budget tier <= 4,500 tris). Combines battered
    limestone buttresses, Gothic lancet windows, steep shingled slate gables, octagonal corner
    bell-turret spire, carved stone cross finial, and streaming twin-tail heraldic banners.
    """
    # Main Gothic chapel-keep hall body (x in [-3.4, 3.4], z in [-2.6, 2.6], y in [0, 8.8])
    _block(p, 0, 0, 0, 1.4, 7.2, 5.6, 'primary', ao=-.08)
    _block(p, 0, 0, 1.4, 8.6, 6.8, 5.2, 'skin')
    for sy in (4.6, 8.4):
        _block(p, 0, 0, sy, sy + .26, 7.1, 5.5, 'primary', ao=.06)
    # Battered limestone corner & facade buttresses
    for bx in (-3.3, -1.5, 1.5, 3.3):
        _block(p, bx, -2.72, 0, 3.6, .62, .56, 'primary', taper=(.92, .82), ao=-.04)
        _block(p, bx, -2.66, 3.6, 8.6, .52, .38, 'skin', ao=.04)
        _block(p, bx, -2.66, 8.6, 9.05, .60, .44, 'primary', ao=.08)
    # Steep front limestone gable wall (`y = 8.6 -> 12.6`) + coping + stone cross finial
    p.loft([
        [V(-3.4, 8.6, -2.65), V(3.4, 8.6, -2.65), V(0.0, 12.8, -2.65)],
        [V(-3.4, 8.6, -2.15), V(3.4, 8.6, -2.15), V(0.0, 12.8, -2.15)],
    ], 'skin', cap_start=True, cap_end=True)
    # Carved stone cross finial crowning the gable peak (1:1 silhouette accent with Synty medieval_02)
    _block(p, 0, -2.42, 12.7, 14.35, .28, .24, 'primary', ao=.06)
    _block(p, 0, -2.42, 13.55, 13.85, 1.05, .24, 'primary', ao=.06)
    # Steep royal slate-blue pitched keep roof (`z = -2.7 -> +2.7`) with staggered shingle courses
    for sx in (-1, 1):
        n_r = V(sx * 4.2, 3.6, 0.0).normalized()
        p.loft([
            [V(0, 12.8, -2.75), V(sx * 3.7, 8.5, -2.75), V(sx * 3.7, 8.2, -2.75), V(0, 12.5, -2.75)],
            [V(0, 12.8, 2.75), V(sx * 3.7, 8.5, 2.75), V(sx * 3.7, 8.2, 2.75), V(0, 12.5, 2.75)],
        ], 'eye', cap_start=True, cap_end=True)
        shingled_roof_slope(
            p, V(0, 12.82, 0), V(0, 0, 5.2), V(sx * 3.65, -4.3, 0), n_r,
            cols=6, rows=5, region='eye', alt_region='metal', depth=.04, seed=21 + sx,
        )
    # Gothic lancet windows across main facade + upper gable rose window + flanking upper lancet arcades
    for wx in (-2.4, 0.0, 2.4):
        gothic_lancet_window(p, V(wx, 6.2, -2.62), -Z, Y, .78, 2.05, frame='primary', glass='secondary', sill='skin')
    # Carved octagonal Gothic rose window crowning the upper gable
    with p.placed(Matrix.Translation((0.0, 10.35, -2.65)) @ Matrix.Rotation(pi / 2, 4, 'X')):
        p.lathe([(.78, -.06), (.78, .08)], 8, 'primary', cap_start=True, cap_end=True, ao=.04)
        p.lathe([(.58, -.08), (.58, .09)], 8, 'secondary', cap_start=True, cap_end=True, ao=-.12)
        for k in range(4):
            a = k * pi / 4
            p.prism((-.55 * cos(a), .09, -.55 * sin(a)), (.55 * cos(a), .09, .55 * sin(a)), .035, .035, 4, 'primary', up=Y)
    # Peaked roof dormers on both sides of the steep keep roof
    for sx in (-1, 1):
        for dz in (-1.15, 1.15):
            _block(p, sx * 2.15, dz, 9.6, 10.75, 1.05, .82, 'skin')
            _block(p, sx * 2.70, dz, 9.8, 10.55, .08, .44, 'secondary', ao=-.12)
            _block(p, sx * 2.25, dz, 10.75, 11.35, 1.25, .96, 'eye', taper=(.9, .15))
    # Central octagonal ridge bell-turret rising above the roof (`y = 11.2 -> 16.5`) with stone machicolations
    p.lathe([(1.15, 11.0), (1.15, 13.3), (1.36, 13.55)], 8, 'skin', cap_start=True, band_regions=['skin', 'primary'])
    for k in range(8):
        a = k * tau / 8
        _block(p, 1.18 * cos(a), 1.18 * sin(a), 12.15, 12.95, .24, .24, 'secondary', ao=-.12)
    p.lathe([(1.46, 13.55), (.16, 16.35)], 8, 'eye', cap_start=True, tip_end=V(0, 16.75, 0))
    p.prism((0, 16.65, 0), (0, 17.65, 0), .04, .02, 4, 'metal', up=Z)
    streaming_pennant(p, (0, 17.38, 0), length=2.6, height=.44, direction=(1.0, 0.0, -.15), region='eye', trim='skin')
    # Left crenelated square watchtower wing (`x = -5.2`, `y = 0 -> 11.8`) with machicolation corbels
    _block(p, -5.2, -.4, 0, 1.4, 3.5, 3.5, 'primary', ao=-.08)
    _block(p, -5.2, -.4, 1.4, 10.6, 3.2, 3.2, 'skin')
    _block(p, -5.2, -.4, 10.35, 11.1, 3.66, 3.66, 'primary', ao=.04)
    for mx in (-6.7, -5.7, -4.7, -3.7):
        _block(p, mx, -2.06, 11.1, 11.78, .52, .38, 'skin', ao=.06)
        _block(p, mx, -2.06, 11.78, 11.86, .58, .42, 'primary', ao=.08)
        _block(p, mx, -2.10, 9.95, 10.35, .26, .28, 'primary', ao=-.04)
        _block(p, mx, 1.22, 11.1, 11.78, .52, .38, 'skin', ao=.06)
    for wx in (-5.85, -4.55):
        gothic_lancet_window(p, V(wx, 8.2, -2.02), -Z, Y, .52, 1.45, frame='primary', glass='secondary', sill='skin')
    gothic_lancet_window(p, V(-5.2, 5.2, -2.02), -Z, Y, .78, 1.75, frame='primary', glass='secondary', sill='skin')
    # Right cylindrical turret spire wing (`x = +5.3`, `y = 0 -> 14.2`)
    p.lathe([(1.65, 0), (1.50, 1.4), (1.50, 9.6), (1.72, 9.9), (1.72, 10.45)], 10, 'skin',
            center=(5.3, 0, -.3), cap_start=True, band_regions=['primary', 'skin', 'primary', 'skin'])
    p.lathe([(1.86, 10.45), (.18, 13.75)], 10, 'eye', center=(5.3, 0, -.3), cap_start=True, tip_end=V(5.3, 14.15, -.3))
    p.prism((5.3, 14.05, -.3), (5.3, 15.10, -.3), .035, .02, 4, 'metal', up=Z)
    streaming_pennant(p, (5.3, 14.85, -.3), length=2.2, height=.38, direction=(1.0, 0.0, -.15), region='eye', trim='skin')
    # Tall heraldic slate-blue & cream swallowtail banners hung on both keep wings
    for bx, by, bz in ((0.0, 2.2, -2.64), (-5.2, 5.8, -2.04), (5.3, 5.2, -1.90)):
        with p.placed(Matrix.Translation((bx, by, bz))):
            _block(p, 0, -.08, 2.90, 2.98, 1.15, .06, 'metal')
            _block(p, 0, -.10, .35, 2.92, .90, .035, 'eye', ao=.04)
            for sx in (-1, 1):
                _block(p, sx * .42, -.11, .35, 2.92, .09, .025, 'skin', ao=.06)
            with p.placed(Matrix.Translation((0.0, 1.85, -.13)) @ Matrix.Rotation(pi, 4, 'Y')):
                geometric_emblem(p, 0.0, 0.0, 0.0, .44, region='skin', inner='accent')


def castle_crag(p):
    """Dramatic angular geodesic rocky cliff formation (6.5 m tall) for castle foundations & skylines."""
    boulders = (
        (-2.2, 0.0, .4, 2.4, 1.15, False),
        (1.8, 0.0, .6, 2.6, 1.25, False),
        (0.0, 0.0, -.5, 2.2, 1.05, False),
        (-1.1, 2.0, .8, 2.0, 1.35, False),
        (1.4, 2.4, .9, 1.9, 1.45, False),
        (0.1, 3.6, 1.1, 1.65, 1.45, True),
        (-2.6, 0.0, -.3, 1.50, 1.15, True),
        (2.8, 0.0, -.2, 1.60, 1.10, True),
    )
    stratified_rock_cluster(p, boulders, region='skin', shade_region='primary', moss_region='hair', seed=411)


def cobbled_causeway(p):
    """2 x 2 m weathered medieval flagstone causeway with irregular mossy shoulder stones (no ruler grid)."""
    _block(p, 0, 0, 0, .125, 2.0, 2.0, 'secondary', ao=-.08, cap_start=False)
    # Soft uneven turf shoulders at outer edges (matching meadow height 0.14 m)
    for sx in (-1, 1):
        _block(p, sx * .88, 0, .115, .142, .26, 2.0, 'hair', cap_start=False)
        # Staggered weathered stone curb kerbs with natural gaps & mossy tufts
        for j in range(4):
            cz = -.74 + j * .50 + jit(j * 3 + sx * 5, .04)
            cx = sx * (.68 + jit(j * 7 + sx, .03))
            _block(p, cx, cz, .10, .168 + jit(j + sx * 3, .016), .17, .42, 'primary', bevel=.014,
                   ao=.05 * ((j + int(sx > 0)) % 3 - 1), cap_start=False)
        blade_tuft(p, sx * .78, .35 * sx, .24, .13, seed=19 + sx * 7, blades=3, regions=('hair', 'primary'), width=.024)
    # Irregular weathered limestone flagstones with cohesive warm sandstone tones & soft mortar seams
    rows = ((-.96, -.50, (-.58, -.16, .24, .58)),
            (-.46, .02, (-.56, -.30, .14, .58)),
            (.06, .50, (-.58, -.02, .34, .56)),
            (.54, .98, (-.56, -.24, .18, .58)))
    for r_i, (z0, z1, xs) in enumerate(rows):
        for c_i, (x0, x1) in enumerate(zip(xs, xs[1:])):
            cx = (x0 + x1) * .5 + jit(r_i * 13 + c_i * 5, .02)
            cz = (z0 + z1) * .5 + jit(r_i * 9 + c_i * 7, .018)
            reg = 'primary' if (r_i * 2 + c_i) % 3 == 0 else 'skin'
            _block(p, cx, cz, .115, .148 + jit(r_i * 7 + c_i, .010), (x1 - x0) - .048, (z1 - z0) - .048,
                   reg, bevel=.014, ao=(.04, -.04, .02, -.05)[(r_i + c_i) % 4], cap_start=False)


def gable_dress(p):
    """Close-studded half-timber gable wall dressing with elevated shuttered window, flowerbox, hoist & ivy.

    Mounts flush on a 4 m wide cottage side wall at Z=0 facing -Z (`Y=0..4.5` covers wall + gable peak).
    """
    # Vertical studs, horizontal bressumer beams, and herringbone diagonal timber braces on the upper gable
    for y in (1.15, 2.02, 3.12):
        span = 3.72 if y < 2.6 else 2.28
        _block(p, 0, -.035, y - .06, y + .06, span, .07, 'secondary', ao=-.02)
    for x in (-1.75, -.94, .94, 1.75):
        _block(p, x, -.035, .10, 2.04, .11, .07, 'secondary')
    for x in (-1.45, 1.45):
        _block(p, x, -.035, 2.04, 3.12, .10, .07, 'secondary')
    # Diagonal half-timber knee & gable braces framing the elevated window
    for sx in (-1, 1):
        stick(p, (sx * 1.65, 2.04, -.04), (sx * .88, 3.10, -.04), .055, .055, 4, 'secondary')
        stick(p, (sx * .86, 3.12, -.04), (0.0, 4.12, -.04), .052, .052, 4, 'secondary')
        stick(p, (sx * 1.68, 1.18, -.04), (sx * .98, 2.00, -.04), .048, .048, 4, 'secondary')
    # Elevated leaded casement window (`y = 2.08..2.98`, cleanly above foreground stone parapets)
    _block(p, 0, -.04, 2.08, 2.98, .96, .08, 'secondary', ao=-.04)
    _block(p, 0, -.06, 2.16, 2.90, .80, .05, 'eye', ao=.14)
    _block(p, 0, -.08, 2.16, 2.90, .045, .04, 'secondary')
    _block(p, 0, -.08, 2.51, 2.55, .80, .04, 'secondary')
    for sx in (-1, 1):
        _block(p, sx * .62, -.07, 2.14, 2.92, .34, .05, 'accent', ao=.04)
        _block(p, sx * .62, -.095, 2.34, 2.39, .30, .02, 'metal')
        _block(p, sx * .62, -.095, 2.70, 2.75, .30, .02, 'metal')
    # Molded sill + overflowing wooden flowerbox with leafy tufts & red/cream blossoms
    _block(p, 0, -.15, 1.90, 2.10, 1.14, .24, 'primary', bevel=.014, ao=.02)
    for k, fx in enumerate((-.38, -.13, .13, .38)):
        clump(p, fx, 2.08, -.17, .17, .19, 'hair', n=5, seed=71 + k)
        flower_head(p, fx, 2.26 + .03 * (k % 2), -.22, .075, 'accent' if k % 2 == 0 else 'skin')
    # Projecting timber gable hoist beam + iron pulley wheel + hanging lantern under the gable peak
    _block(p, 0, -.18, 3.68, 3.82, .14, .36, 'secondary', ao=.04)
    stick(p, (0, 3.22, -.04), (0, 3.70, -.28), .04, .04, 4, 'secondary')
    p.prism((-.05, 3.60, -.30), (.05, 3.60, -.30), .10, .10, 6, 'metal', up=Y)
    stick(p, (0, 3.52, -.30), (0, 3.24, -.30), .012, .012, 3, 'metal')
    _block(p, 0, -.30, 3.06, 3.24, .15, .15, 'eye', ao=.18)
    _block(p, 0, -.30, 3.24, 3.30, .20, .20, 'metal', taper=.35)
    # Creeping corner ivy climbing up both timber posts onto the bressumer
    stems = (
        ((-1.62, 0.0), (-1.45, .85), (-1.58, 1.75), (-1.18, 2.28)),
        ((-1.48, 1.10), (-1.05, 1.45), (-.82, 1.92)),
        ((1.58, 0.0), (1.42, .90), (1.52, 1.68)),
    )
    ivy_spray(p, stems, 19, face=-.05, density=1.0, size=.22)


def flowerbed(p):
    """2.3 m raised dressed-stone cottage garden planter with lush shrubs, blossoms & stepping stones.

    Faces -Z; stepping stones fan out in front (`z < 0`) to soften straight causeway edges.
    """
    # Low weathered limestone kerb surround filled with dark loam
    _block(p, 0, .18, 0, .26, 2.18, .74, 'secondary', ao=-.08, cap_start=False)
    for k in range(5):
        cx = -.88 + k * .44
        _block(p, cx, -.20, 0, .32 + jit(k * 7, .018), .41, .16, 'skin' if k % 2 == 0 else 'primary',
               bevel=.014, ao=.04 if k % 2 else -.04, cap_start=False)
        _block(p, cx, .56, 0, .32 + jit(k * 9 + 3, .016), .41, .16, 'primary' if k % 2 == 0 else 'skin',
               bevel=.014, ao=-.03, cap_start=False)
    for sx in (-1, 1):
        _block(p, sx * 1.10, .18, 0, .33, .16, .88, 'primary', bevel=.014, cap_start=False)
    # Sculpted angular geodesic foliage clusters tucked into the planter (matches Synty faceted bushes)
    faceted_foliage_cluster(
        p,
        (
            (-.64, .34, .16, .38, .72),
            (-.16, .40, .20, .44, .76),
            (.32, .38, .18, .42, .74),
            (.70, .32, .15, .34, .70),
        ),
        region='hair',
        seed=81,
        jitter=.22,
    )
    # Vibrant multi-colored cottage blossom clusters perched across the faceted foliage
    blooms = (
        (-.74, .66, .04, .095, 'accent'), (-.50, .64, -.02, .085, 'metal'), (-.60, .74, .22, .085, 'skin'),
        (-.18, .78, .06, .10, 'accent'), (.06, .82, .02, .095, 'metal'), (.24, .76, .18, .09, 'eye'),
        (.00, .80, .30, .085, 'skin'), (.52, .68, .02, .095, 'accent'), (.74, .62, -.04, .085, 'metal'),
        (.64, .70, .20, .085, 'eye'), (-.34, .64, -.06, .08, 'skin'), (.36, .62, -.06, .08, 'accent'),
    )
    for fx, fy, fz, fr, freg in blooms:
        flower_head(p, fx, fy, fz, fr, freg)
    # Soft blade tufts along the kerb & three irregular stepping stones fanning onto the lawn
    for k, (gx, gz) in enumerate(((-.92, -.34), (.18, -.32), (.94, -.35))):
        blade_tuft(p, gx, gz, .28, 0.0, seed=91 + k, blades=4, regions=('hair', 'primary'), width=.025)
    for k, (sx, sz, sw, sd) in enumerate(((-.58, -.58, .52, .38), (.16, -.74, .58, .42), (.78, -.56, .46, .36))):
        _block(p, sx, sz, 0, .055 + jit(k * 5, .008), sw, sd, 'skin' if k % 2 == 0 else 'primary',
               bevel=.014, ao=.03 if k % 2 else -.03, cap_start=False)


def knight_statue(p):
    """Carved weathered-limestone guardian knight statue on a stepped octagonal pedestal.

    Directly echoes Synty POLYGON Fantasy Kingdom's iconic flanking approach statues (`Y=0..2.95`, faces -Z).
    """
    # Stepped octagonal weathered stone pedestal with cornice moulding & mossy base
    p.lathe([(.66, 0), (.62, .16), (.52, .24), (.44, .28), (.43, .76), (.56, .84), (.54, .94)],
            8, 'skin', cap_start=True, cap_end=True,
            band_regions=['primary', 'skin', 'primary', 'skin', 'primary', 'skin'],
            band_ao=[-.08, 0, -.04, .02, .05, .04])
    # Carved heraldic shield relief mounted on the front face of the pedestal
    with p.placed(Matrix.Translation((0.0, .52, -.45)) @ Matrix.Rotation(pi, 4, 'Y')):
        geometric_emblem(p, 0.0, 0.0, 0.0, .26, region='eye', inner='accent')
    for k, (gx, gz) in enumerate(((-.56, -.36), (.52, -.34), (.48, .44))):
        blade_tuft(p, gx, gz, .26, 0.0, seed=103 + k, blades=4, regions=('hair', 'primary'), width=.024)
    # Heroic carved limestone knight figure standing on the plinth (`y = 0.94..2.72`)
    for sx in (-1, 1):
        # Armored sabatons, greaves & angular knee poleyns
        _block(p, sx * .15, -.04, .94, 1.06, .16, .26, 'primary', bevel=.012, ao=-.04)
        _block(p, sx * .14, .01, 1.06, 1.48, .15, .16, 'skin', taper=(.95, 1.05))
        _block(p, sx * .14, -.07, 1.38, 1.50, .14, .09, 'primary', bevel=.015)
        _block(p, sx * .13, .01, 1.48, 1.72, .16, .17, 'skin')
    # Layered armored tassets & belted waist
    _block(p, 0, .01, 1.64, 1.82, .44, .24, 'primary', taper=(1.08, .92), ao=-.04)
    _block(p, 0, .01, 1.80, 1.88, .42, .25, 'secondary')
    # Broad faceted Gothic breastplate + bold shoulder pauldrons with chiseled shadow relief
    _block(p, 0, .00, 1.88, 2.34, .52, .28, 'skin', taper=(.84, 1.08), bevel=.02, ao=.03)
    _block(p, 0, -.145, 1.94, 2.30, .22, .08, 'primary', taper=(.72, 1.04), ao=.08)
    _block(p, 0, -.155, 2.08, 2.14, .44, .05, 'secondary', ao=-.10)
    for sx in (-1, 1):
        _block(p, sx * .34, .00, 2.16, 2.38, .23, .27, 'primary', taper=(1.06, .80), bevel=.02, ao=.06)
        _block(p, sx * .34, -.04, 2.12, 2.17, .20, .20, 'secondary', ao=-.12)
        # Armored upper arms & gauntleted forearms converging onto the halberd/greatsword hilt
        stick(p, (sx * .34, 2.20, .00), (sx * .26, 1.92, -.12), .075, .062, 5, 'skin', cap_end=True)
        stick(p, (sx * .26, 1.92, -.12), (sx * .06, 1.84, -.26), .062, .052, 5, 'primary', cap_end=True)
    # Sweeping carved stone cloak draped down the knight's back
    p.loft([
        [V(-.28, 2.32, .14), V(.28, 2.32, .14), V(.24, 2.32, .20), V(-.24, 2.32, .20)],
        [V(-.36, 1.65, .20), V(.36, 1.65, .20), V(.32, 1.65, .26), V(-.32, 1.65, .26)],
        [V(-.42, .96, .26), V(.42, .96, .26), V(.38, .96, .32), V(-.38, .96, .32)],
    ], 'primary', cap_start=True, cap_end=True, ao=-.05)
    # Crested tapered Gothic knightly helm with recessed dark visor slit & grounded heraldic heater shield
    _block(p, 0, .00, 2.34, 2.42, .17, .17, 'secondary')
    _block(p, 0, -.01, 2.40, 2.66, .25, .27, 'skin', taper=(.94, .82), bevel=.02, ao=.06)
    _block(p, 0, -.01, 2.66, 2.78, .20, .22, 'primary', taper=(.95, .28), ao=.08)
    _block(p, 0, -.145, 2.51, 2.56, .21, .04, 'secondary', ao=-.14)
    _block(p, 0, -.145, 2.44, 2.65, .04, .05, 'primary', ao=.06)
    _block(p, 0, .02, 2.74, 2.92, .06, .32, 'accent', taper=(1.0, .55), ao=.08)
    # Carved heraldic heater shield resting upright beside the knight's left greave
    p.loft([
        [V(-.38, 1.56, -.12), V(-.12, 1.56, -.22), V(-.12, 1.56, -.16), V(-.38, 1.56, -.06)],
        [V(-.36, 1.18, -.12), V(-.14, 1.18, -.22), V(-.14, 1.18, -.16), V(-.36, 1.18, -.06)],
    ], 'eye', cap_start=True, tip_end=V(-.25, .94, -.16), ao=.04)
    # Grounded ceremonial halberd / greatsword planted squarely in front of the knight (`y = 0.94..3.12`)
    stick(p, (0, .94, -.27), (0, 2.86, -.27), .028, .024, 5, 'secondary', cap_start=True, cap_end=True)
    _block(p, 0, -.27, 1.76, 1.84, .34, .06, 'accent', bevel=.01, ao=.08)
    p.loft([
        [V(-.06, 2.62, -.29), V(.06, 2.62, -.29), V(.06, 2.62, -.25), V(-.06, 2.62, -.25)],
        [V(-.08, 2.86, -.29), V(.08, 2.86, -.29), V(.08, 2.86, -.25), V(-.08, 2.86, -.25)],
    ], 'metal', cap_start=True, tip_end=V(0, 3.16, -.27), ao=.10)
    # Halberd crescent axe-blade on the side
    p.loft([
        [V(.03, 2.66, -.29), V(.24, 2.58, -.28), V(.24, 2.58, -.26), V(.03, 2.66, -.25)],
        [V(.03, 2.84, -.29), V(.26, 2.90, -.28), V(.26, 2.90, -.26), V(.03, 2.84, -.25)],
    ], 'metal', cap_start=True, cap_end=True, ao=.08)


def low_stone_wall(p):
    """3.6 m weathered medieval dressed-stone parapet dwarf wall with end piers, beveled coping & moss."""
    # Main coursed stone wall body (x in [-1.8, 1.8], y in [0, 0.92])
    _block(p, 0, 0, 0, .24, 3.60, .44, 'primary', ao=-.08, cap_start=False)
    _block(p, 0, 0, .24, .82, 3.52, .36, 'skin', cap_start=False)
    # Individual beveled coping stones with natural height jitter
    for k in range(6):
        cx = -1.45 + k * .58
        _block(p, cx, 0, .82, .94 + jit(k * 5, .012), .55, .44, 'primary', bevel=.016,
               ao=.05 if k % 2 else -.04, cap_start=False)
    # Flanking dressed stone end piers with pyramidal caps
    for sx in (-1, 1):
        px = sx * 1.78
        _block(p, px, 0, 0, 1.06, .48, .52, 'skin', bevel=.015, ao=-.02, cap_start=False)
        _block(p, px, 0, 1.06, 1.18, .56, .60, 'primary', bevel=.018, ao=.06)
        _block(p, px, 0, 1.18, 1.32, .44, .48, 'skin', taper=.32, ao=.08)
    # Subtle stepped central buttress & mossy tufts grounding the base
    _block(p, 0, -.22, 0, .62, .38, .18, 'primary', taper=(.9, .65), ao=-.04, cap_start=False)
    for k, (gx, gz) in enumerate(((-1.2, -.24), (.85, -.24), (-.35, .24))):
        blade_tuft(p, gx, gz, .32, 0.0, seed=55 + k, blades=4, regions=('hair', 'primary'), width=.028)


def spire_turret(p):
    """Slender 14.5 m tall cylindrical Gothic lookout turret with overhanging gallery & slate spire.

    Directly echoes Synty POLYGON Fantasy Kingdom's iconic slender right-horizon spire tower.
    """
    n = 10
    p.lathe([(1.48, 0), (1.30, 1.4), (1.18, 6.2), (1.42, 6.55), (1.42, 7.65),
             (1.12, 7.75), (1.12, 9.6), (1.36, 9.95), (1.36, 10.65)],
            n, 'skin', cap_start=True,
            band_regions=['primary', 'skin', 'primary', 'skin', 'primary', 'skin', 'primary', 'skin'],
            band_ao=[-.08, 0, .05, .02, -.05, .02, .06, .04])
    # Machicolation corbel ring + Gothic arched lookouts around upper gallery
    for k in range(n):
        a = k * tau / n
        _block(p, 1.24 * cos(a), 1.24 * sin(a), 9.45, 9.85, .22, .22, 'primary', ao=-.04)
        if k % 2 == 0:
            _block(p, 1.14 * cos(a), 1.14 * sin(a), 8.2, 9.15, .26, .26, 'secondary', ao=-.12)
            _block(p, 1.22 * cos(a), 1.22 * sin(a), 4.0, 5.1, .24, .24, 'secondary', ao=-.12)
    # Steep royal slate-blue conical spire + gilded finial + wind-swept streaming pennant
    p.lathe([(1.52, 10.65), (.88, 12.15), (.15, 13.85)], n, 'eye', cap_start=True,
            tip_end=V(0, 14.35, 0), band_regions=['eye', 'metal'])
    p.prism((0, 14.25, 0), (0, 15.25, 0), .035, .018, 4, 'metal', up=Z)
    streaming_pennant(p, (0, 14.95, 0), length=2.1, height=.36, direction=(1.0, 0.0, -.15), region='eye', trim='skin')


def turf_berm(p):
    """5.2 m low sculpted mossy turf bank dotted with embedded fieldstones & wildflowers.

    Breaks flat ground planes gently along outer lawn flanks without encroaching on walkable routes.
    """
    mounds = (
        (-1.45, 0.0, .10, 1.42, .36, True),
        (.05, 0.0, -.06, 1.72, .40, True),
        (1.52, 0.0, .14, 1.38, .34, True),
    )
    stratified_rock_cluster(p, mounds, region='hair', shade_region='primary', moss_region='skin', seed=511, n=6)
    # Three weathered embedded limestone fieldstones & wildflowers tucked along the sunlit crest
    for k, (sx, sy, sz, sw, sh, sd) in enumerate(((-.85, .36, -.22, .46, .20, .34), (.78, .34, -.28, .42, .18, .32), (.12, .48, .18, .38, .16, .30))):
        _block(p, sx, sz, sy - .12, sy + sh, sw, sd, 'metal' if k % 2 == 0 else 'secondary', bevel=.025, ao=.04 if k % 2 else -.03)
    for k, (fx, fy, fz, reg) in enumerate(((-1.12, .48, -.08, 'accent'), (-.28, .62, -.12, 'metal'), (.46, .56, .08, 'accent'), (1.24, .44, -.10, 'eye'))):
        flower_head(p, fx, fy, fz, .085, reg)
    for k, (gx, gz) in enumerate(((-1.75, -.52), (-.30, -.76), (1.15, -.62))):
        blade_tuft(p, gx, gz, .30, .12, seed=181 + k, blades=4, regions=('hair', 'primary'), width=.026)


def chimney_smoke(p):
    """Graceful curling plume of low-poly faceted hearth smoke rising from a cottage chimney (`Y=0..2.6`)."""
    faceted_foliage_cluster(
        p,
        (
            (0.00, .24, .00, .22, .88),
            (-.14, .64, .04, .30, .86),
            (-.34, 1.12, .08, .38, .82),
            (-.62, 1.66, .12, .44, .76),
            (-.96, 2.24, .16, .34, .70),
        ),
        region='skin',
        under_region='primary',
        seed=151,
        jitter=.20,
    )


def wattle_fence(p):
    """A woven hazel hurdle between split stakes, 2 m long along X."""
    for k, x in enumerate((-.96, -.48, 0, .48, .96)):
        stick(p, (x, 0, 0), (x + jit(k, .02), 1.02 + jit(k + 9, .05), 0), .035, .028, 5, 'secondary', cap_end=True)
    for row in range(5):
        y = .18 + row * .17
        pts = []
        for k in range(9):
            x = -1.0 + k * .25
            z = .045 * (1 if (k + row) % 2 else -1)
            pts.append(V(x, y + jit(row * 11 + k, .015), z))
        p.tube(pts, [.035] * len(pts), 4, 'primary' if row % 2 else 'skin', up=Y, cap_start=True, cap_end=True,
               band_ao=[jit(row * 3 + k, .05) for k in range(len(pts) - 1)])


def quay_edge(p):
    """A dressed stone quay coping 2 m long along X with a chamfered nosing, a timber pile pair, a bollard
    and a mooring ring. The water side looks toward -Z. Y=0 is the canal bed; the walk is at 0.14."""
    # Battered face courses down to the water, then the coping.
    for row, (low, high, inset) in enumerate(((0, .06, .10), (.06, .11, .06))):
        for k in range(4):
            x = -1 + (k + .5 * (row % 2)) * .5
            a, b = max(x - .25, -1), min(x + .25, 1)
            if b - a < .1:
                continue
            p.box(((a + b) / 2, (low + high) / 2, -.30 + inset), (b - a - .02, high - low, .40), 'skin',
                  ao=jit(row * 5 + k, .05))
    for k in range(4):
        x = -.75 + k * .5
        p.box((x, .125, -.22), (.48, .05, .46), 'skin', bevel=.015, ao=jit(k + 40, .04))
    # Timber piles stand in the water off the face.
    for x in (-.70, .55):
        stick(p, (x, 0, -.62), (x, .42, -.62), .07, .065, 6, 'primary', cap_end=True)
        p.lathe([(.075, .30), (.075, .34)], 6, 'metal', center=(x, 0, -.62))
    stick(p, (-.70, .36, -.62), (.55, .36, -.62), .04, .04, 4, 'primary', cap_start=True, cap_end=True)
    # Iron bollard and a mooring ring.
    p.lathe([(.11, .15), (.08, .22), (.07, .36), (.11, .40), (.06, .44)], 7, 'metal', center=(.10, 0, -.20),
            cap_end=True)
    with p.placed(Matrix.Translation((-.25, .07, -.46)) @ Matrix.Rotation(pi / 2, 4, 'X')):
        p.lathe([(.07, -.01), (.07, .01)], 6, 'metal', cap_start=False, cap_end=False)


# ---- street wares ------------------------------------------------------------------

def basket(p, x, z, y, r, fill, seed, region='primary'):
    """A woven basket heaped with `fill` (a list of (region, size))."""
    p.lathe([(r * .75, y), (r, y + r * .80)], 7, region, center=(x, 0, z), cap_start=True,
            band_regions=[region], band_ao=[-.02])
    p.lathe([(r * 1.02, y + r * .72), (r * 1.02, y + r * .86)], 7, 'secondary', center=(x, 0, z))
    for k, (reg, s) in enumerate(fill):
        a = rnd(seed + k) * tau
        d = r * .45 * (k % 3) / 2
        fx, fz = x + d * cos(a), z + d * sin(a)
        fy = y + r * .78 + s * .5 + (.03 if k > 2 else 0)
        p.lathe([(s, fy)], 5, reg, center=(fx, 0, fz), tip_start=V(fx, fy - s, fz), tip_end=V(fx, fy + s, fz))


def market_goods(p):
    """A spread of wares for a stall board: baskets of apples, cabbages and bread, a crate of jugs and a draped
    bolt of cloth. It spans 1.8 m along X. Local Y=0 is the cloth hem, 0.30 m below the board top."""
    with p.placed(Matrix.Translation((0, .30, 0))):
        _goods(p)


def _goods(p):
    basket(p, -.62, .02, 0, .17, [('accent', .045)] * 7, 1)
    basket(p, -.20, -.05, 0, .19, [('hair', .07)] * 4, 7)
    basket(p, .22, .04, 0, .16, [('skin', .06)] * 4, 13)
    p.box((.66, .09, 0), (.34, .18, .30), 'primary', bevel=.01)
    for x in (.56, .66, .76):
        vessel(p, x, -.05 + .05 * (x > .6), .18, 'cup', .9, 'skin', n=5)
    # A bolt of cloth draped over the board front.
    p.loft([[V(-.95, 0, .22), V(-.95, .06, .10), V(-.95, .02, -.12), V(-.95, -.30, -.20)],
            [V(-.70, 0, .22), V(-.70, .06, .10), V(-.70, .02, -.12), V(-.70, -.26, -.18)]], 'eye', closed=False,
           two_sided=True, thickness=.006, inner_ao=-.2, toward=Y)
    p.prism((-.96, .08, .18), (-.69, .08, .18), .07, .07, 6, 'eye', up=Y)


# ---- distant town ---------------------------------------------------------------------

def gable_house(p, x, z, w, d, h, pitch, wall, roof, seed, chimney=True, turn=0.0):
    with p.placed(Matrix.Translation((x, 0, z)) @ Matrix.Rotation(turn, 4, 'Y')):
        _block(p, 0, 0, 0, h, w, d, wall, ao=jit(seed, .04))
        rise = w / 2 * pitch
        p.loft([[V(-w / 2 - .12, h, zz), V(0, h + rise, zz), V(w / 2 + .12, h, zz)] for zz in (-d / 2 - .12, d / 2 + .12)],
               roof, closed=False, toward=Y, cap_start=False)
        for zz, out in ((-d / 2, -Z), (d / 2, Z)):
            quad(p, [V(-w / 2, h, zz), V(w / 2, h, zz), V(0, h + rise * .96, zz)], wall, out)
        _block(p, 0, -d / 2 - .01, h * .45, h * .45 + .40, .30, .02, 'secondary', ao=.1)
        if chimney:
            _block(p, w * .25, d * .2, h + rise * .4, h + rise + .35, .28, .28, 'skin')


def distant_town(p):
    """A 12 m skyline strip of tall gabled houses, a church tower with a spire and a castle keep.

    The near foot is on Z=-5 (the layout edge); the strip looks toward -Z.
    """
    houses = ((-5.2, -2.6, 1.5, 2.0, 2.6, 1.3, 'hair'), (-3.7, -2.9, 1.3, 2.2, 3.3, 1.5, 'accent'),
              (-2.3, -2.4, 1.6, 2.0, 2.4, 1.2, 'secondary'), (.6, -2.7, 1.4, 2.0, 3.0, 1.4, 'accent'),
              (2.0, -2.5, 1.5, 2.2, 2.7, 1.3, 'hair'), (3.5, -2.8, 1.3, 2.0, 3.4, 1.5, 'secondary'),
              (4.9, -2.4, 1.6, 2.0, 2.5, 1.2, 'accent'), (-4.4, -.4, 1.6, 2.0, 3.9, 1.3, 'secondary'),
              (2.8, -.2, 1.7, 2.0, 4.1, 1.3, 'accent'))
    for k, (x, z, w, d, h, pitch, roof) in enumerate(houses):
        gable_house(p, x, z, w, d, h, pitch, 'skin' if k % 3 else 'primary', roof, k, chimney=k % 2 == 0,
                    turn=pi / 2 if k in (2, 6) else 0)
    # Church tower with a broach spire.
    _block(p, -.85, -1.2, 0, 6.2, 1.5, 1.5, 'skin', ao=.02)
    _block(p, -.85, -1.2, 6.2, 6.45, 1.70, 1.70, 'primary')
    p.lathe([(1.05, 6.45)], 8, 'secondary', center=(-.85, 0, -1.2), phase=pi / 8, cap_start=True, tip_end=V(-.85, 10.3, -1.2))
    _block(p, -.85, -1.96, 4.6, 5.3, .32, .02, 'secondary', ao=.12)
    # A keep with corner turrets on the ridge behind.
    _block(p, 3.2, 2.6, 0, 7.4, 3.0, 2.6, 'skin', ao=-.02)
    for x in (1.75, 4.65):
        p.lathe([(.55, 0), (.55, 8.4)], 7, 'skin', center=(x, 0, 1.4))
        p.lathe([(.66, 8.4)], 7, 'hair', center=(x, 0, 1.4), cap_start=True, tip_end=V(x, 10.0, 1.4))
    for k in range(5):
        _block(p, 1.9 + k * .65, 1.32, 7.4, 7.75, .36, .30, 'skin')


def corner_post(p):
    """A storey-high corner post on a stone plinth with a bracket head. It closes a wall corner. 0.3 x 0.3 m."""
    _block(p, 0, 0, 0, .30, .34, .34, 'skin', bevel=.02)
    _block(p, 0, 0, .30, 2.40, .24, .24, 'secondary', ao=-.02)
    _block(p, 0, 0, 2.12, 2.40, .32, .32, 'primary', bevel=.015)
    for k in range(3):
        _block(p, 0, 0, .70 + .55 * k, .76 + .55 * k, .26, .26, 'primary')


# ---- keep ashlar ----------------------------------------------------------------------------

KEEP_ROWS = ((.72, 1.17), (1.17, 1.61), (1.69, 2.14), (2.14, 2.59), (2.73, 3.18), (3.18, 3.62), (3.62, 4.01),
             (4.09, 4.62), (4.62, 5.23))


def keep_ashlar(p, holes, x0=-2.0, x1=2.0, face=-2.0, seed=0, n=5, skip=()):
    """Proud dressed blocks on a keep outer face at Z=`face` (toward -Z), clear of the openings in `holes`.

    `holes` holds (x0, x1, y0, y1). The rows skip the string courses of the keep face.
    """
    for row, (low, high) in enumerate(KEEP_ROWS):
        if row in skip:
            continue
        step = (x1 - x0) / n
        shift = .5 * step if (row + seed) % 2 else 0
        joints = sorted({x0, x1, *[x0 + shift + k * step for k in range(n + 1) if x0 < x0 + shift + k * step < x1]})
        for k, (a, b) in enumerate(zip(joints, joints[1:])):
            if b - a < .18:
                continue
            if any(a < hx1 + .04 and b > hx0 - .04 and low < hy1 + .04 and high > hy0 - .04 for hx0, hx1, hy0, hy1 in holes):
                continue
            region = 'primary' if (k + 2 * row + seed) % 5 == 2 else 'skin'
            p.plate(V((a + b) / 2, (low + high) / 2, face), -Z, Y, b - a - .03, high - low - .03, .04, region,
                    shrink=.84, ao=(.08, -.05, .03, -.09, .05)[(k + row + seed) % 5])


# The keep reliefs start on the plinth: local Y=0 is 0.72 m above the keep base.
KEEP_LIFT = .72


def keep_face_wall(p):
    with p.placed(Matrix.Translation((0, -KEEP_LIFT, 0))):
        keep_ashlar(p, [(-1.10, -.90, 1.0, 2.1), (.90, 1.10, 1.0, 2.1)])


def keep_face_corner(p):
    from props_environment_medieval_keep import _turned
    with p.placed(Matrix.Translation((0, -KEEP_LIFT, 0))):
        keep_ashlar(p, [(.60, .80, 1.1, 2.2), (-.70, -.10, 3.3, 4.5)], x0=-1.30, n=4, skip=(6,))
        with _turned(p, pi / 2):
            keep_ashlar(p, [(-.40, -.20, 1.1, 2.2), (.40, 1.00, 3.3, 4.5)], x0=-2.0, x1=1.60, seed=1, n=4, skip=(6,))


ENVIRONMENT_PROPS = (
    *_family(keep_face_wall, [('craft_keep_face_wall', 'Keep Wall Ashlar Relief')]),
    *_family(keep_face_corner, [('craft_keep_face_corner', 'Keep Corner Ashlar Relief')]),
    *_family(corner_post, [('craft_corner_post', 'Timber Corner Post')]),
    *_family(feast_setting, [('craft_feast_setting', 'Feast Place Settings')]),
    *_family(potter_shelf, [('craft_potter_shelf', 'Potter Ware Rack')]),
    *_family(potter_kiln, [('craft_potter_kiln', 'Beehive Kiln and Kick Wheel')]),
    *_family(amphora_rack, [('craft_amphora_rack', 'Amphora Rack and Storage Jars')]),
    *_family(smithy_anvil, [('craft_smithy_anvil', 'Smithy Anvil and Quench Tub')]),
    *_family(smithy_bellows, [('craft_smithy_bellows', 'Smithy Bellows, Coal and Tool Board')]),
    *_family(altar, [('craft_altar', 'Dressed Chapel Altar')]),
    *_family(candle_stand, [('craft_candle_stand', 'Iron Floor Candelabrum')]),
    *_family(ceiling_joists, [('craft_ceiling_joists', 'Joisted Plaster Ceiling')]),
    *_family(hall_dado, [('craft_hall_dado', 'Stone Dado and Pilaster Wall Dressing')]),
    *_family(hall_trophies, [('craft_hall_trophies', 'Hall Trophy Wall')]),
    *_family(scribe_desk, [('craft_scribe_desk', 'Scribe Desk and Chest')]),
    *_family(pavilion, [('craft_pavilion', 'Striped Camp Pavilion')]),
    *_family(stake_barricade, [('craft_stake_barricade', 'Stake Barricade')]),
    *_family(mantlet, [('craft_mantlet', 'Wheeled Mantlet')]),
    *_family(rock_cluster, [('craft_rock_cluster', 'Mossy Boulder Cluster')]),
    *_family(crag, [('craft_crag', 'Stepped Scrub Crag')]),
    *_family(wattle_fence, [('craft_wattle_fence', 'Woven Wattle Hurdle')]),
    *_family(quay_edge, [('craft_quay_edge', 'Dressed Quay Coping with Piles')]),
    *_family(market_goods, [('craft_market_goods', 'Market Basket Spread')]),
    *_family(distant_town, [('craft_distant_town', 'Distant Gabled Town')]),
    *_family(castle_banner, [('craft_castle_banner', 'Heraldic Castle Wall Banner')]),
    *_family(bunting_arch, [('craft_bunting_arch', 'Festival Pennant Bunting Arch')]),
    *_family(keep_citadel, [('craft_keep_citadel', 'Gothic Great Keep Citadel')]),
    *_family(castle_crag, [('craft_castle_crag', 'Jagged Castle Cliff Crag')]),
    *_family(cobbled_causeway, [('craft_cobbled_causeway', 'Cobbled Castle Causeway')]),
    *_family(low_stone_wall, [('craft_low_stone_wall', 'Weathered Stone Approach Parapet')]),
    *_family(spire_turret, [('craft_spire_turret', 'Slender Gothic Lookout Spire Turret')]),
    *_family(gable_dress, [('craft_gable_dress', 'Half-Timber Gable Wall Dressing')]),
    *_family(flowerbed, [('craft_flowerbed', 'Stone Cottage Flowerbed Planter')]),
    *_family(knight_statue, [('craft_knight_statue', 'Carved Limestone Guardian Knight Statue')]),
    *_family(chimney_smoke, [('craft_chimney_smoke', 'Curling Cottage Chimney Smoke Plume')]),
    *_family(turf_berm, [('craft_turf_berm', 'Sculpted Mossy Turf Bank')]),
)
