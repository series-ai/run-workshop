"""Steep town roofs with lapped tile courses, and a repaint pass for older roofs.

All dimensions are in metres. Y is up. Every module starts at local Y=0.
The build centres each prop on its X/Z bounds.

The steep roofs replace the five house bay roofs of the keep street
(`keep_roof_*`). They keep the same eave footprint, wall plates and
gable ends, so a layout swaps one for the other at the same builder
origin. The pitch is 46 to 58 degrees.

Each slope is a dark bed slab with courses of separate tiles on top.
The tiles of each course are staggered by half a tile. A tile is one
sloped quad whose lower edge stands proud of the bed. No tile has an
upright face, so a course does not read as a wall in the route framing
check. Rafter tails show under the eaves.

Palette regions of the steep roofs:
- accent: the main tile colour, primary: a second matte tile tone, ridge and pots,
- secondary: the bed, rafters and barge boards,
- hair: chimney stone, skin: gable plaster, eye: dormer glass only.

The shared shader gives the `eye` region glass gloss and `metal` specular sheen.
`repainted()` moves the sloped `eye` faces of an older roof to a matte region,
so every roof reads matte. Upright `eye` faces (glass) stay.
"""

from math import cos, pi, sin, tau

from mathutils import Matrix
from polykit import V, X, Y, Z, polygon_normal
from props_environment_medieval import _beam, _block, _family, _wedge
from props_environment_medieval_finish import _section
from props_environment_medieval_keep import _plates, _rafters, _slab, _x_gable

T = .14


# ---- tile courses ----------------------------------------------------------------

def _up(p):
    return p._matrix.to_3x3() @ Y if p._matrix is not None else Y


def tiled(p, a, b, ta, tb, courses, width=.62, seed=0, lap=.05, gap=.045, top_gap=.0, region='accent',
          alt='primary', ao=0.0):
    """Lapped tile courses on a slope. The eave runs a-b and the top edge ta-tb (ta == tb for a hip end).

    The points are on the top face of the bed. Each course overlaps the next one down by a fifth.
    """
    up = _up(p)
    lift = V(0, 1, 0)
    for k in range(courses):
        f0 = k / courses
        f1 = min(1.0 - top_gap, (k + 1.22) / courses)
        left0, right0 = a.lerp(ta, f0), b.lerp(tb, f0)
        span = (right0 - left0).length
        if span < .12:
            continue
        n = max(1, round(span / width))
        stagger = .5 if k % 2 else 0.0
        cuts = [0.0] + [min(1.0, (i + stagger) / n) for i in range(1, n + (1 if stagger else 0))] + [1.0]
        cuts = sorted(set(c for c in cuts if 0.0 <= c <= 1.0))
        half_gap = gap / max(span, 1e-6) / 2
        low_lift = lift * (lap + .006 * ((k + seed) % 2))
        high_lift = lift * .008
        for i, (u0, u1) in enumerate(zip(cuts, cuts[1:])):
            if u1 - u0 < 2.5 * half_gap:
                continue
            u0, u1 = u0 + (half_gap if u0 > 0 else 0), u1 - (half_gap if u1 < 1 else 0)
            left1, right1 = a.lerp(ta, f1), b.lerp(tb, f1)
            quad = [left0.lerp(right0, u0) + low_lift, left0.lerp(right0, u1) + low_lift,
                    left1.lerp(right1, u1) + high_lift, left1.lerp(right1, u0) + high_lift]
            pick = (i * 7 + k * 5 + seed * 3) % 9
            tone = alt if pick in (2, 6) else region
            shade = ao + (.05 if pick in (1, 4, 8) else -.03 if pick in (0, 5) else 0.0) - .015 * (k == 0)
            p.face([p.vert(v) for v in quad], tone, toward=up, ao=shade)


def bed(p, outline, region='secondary', ao=-.06):
    _slab(p, outline, T, region, ao=ao)


def tails(p, eave_a, eave_b, inward, count, drop=.07, out=.14, back=.42):
    """Rafter tails under an eave from eave_a to eave_b. `inward` points from the eave to the ridge."""
    inward = inward.normalized()
    for k in range(count):
        q = eave_a.lerp(eave_b, (k + .5) / count) - V(0, drop, 0)
        start = q + inward * back
        end = q - inward * out
        p.prism(start, end - V(0, .03, 0), .045, .04, 4, 'secondary', up=Y, cap_start=False)


def ridge_roll(p, a, b, r=.085):
    p.prism(a, b, r, r, 4, 'primary', up=Y)


def chimney(p, x, z, base, top, w=.56, d=.48, pots=2):
    _block(p, x, z, base, top, w, d, 'hair', ao=-.02, cap_start=False)
    _block(p, x, z, top, top + .12, w + .12, d + .12, 'hair', ao=.08)
    _block(p, x, z, top - .34, top - .26, w + .06, d + .06, 'hair', ao=.04, cap_start=False)
    offsets = (-w / 4, w / 4) if pots == 2 else (0,)
    for dx in offsets:
        p.prism((x + dx, top + .12, z), (x + dx, top + .42, z), .085, .065, 5, 'primary', up=Z, cap_start=False)


def dormer(p, x, z_face, sill, half, depth, wall='skin', roof='accent'):
    """A gabled dormer looking toward -Z. Its body runs `depth` back into the slope."""
    eave = sill + .66
    peak = eave + .46
    zb = z_face + depth
    _block(p, x, (z_face + zb) / 2, sill - .40, eave, half * 2, depth, wall, cap_start=False)
    _block(p, x, z_face - .02, sill + .06, eave - .10, half * 1.15, .04, 'eye', ao=.12)
    _block(p, x, z_face - .03, sill + .06, eave - .10, .05, .05, 'secondary', cap_start=False, cap_end=False)
    _block(p, x, z_face - .05, sill, sill + .06, half * 1.4, .10, 'primary')
    _section(p, [(x - half, eave), (x + half, eave), (x, peak - .04)], z_face - .03, z_face + .03, wall)
    for side in (-1, 1):
        _slab(p, [(x + side * (half + .12), eave - .04, z_face - .14), (x, peak, z_face - .14),
                  (x, peak, zb), (x + side * (half + .12), eave - .04, zb)], .07, roof, ao=.04)
    _beam(p, (x - half - .06, eave - .02, z_face - .15), (x, peak + .03, z_face - .15), .035)
    _beam(p, (x + half + .06, eave - .02, z_face - .15), (x, peak + .03, z_face - .15), .035)


# ---- slope pairs ------------------------------------------------------------------

def _z_pair(p, hw, rise, z0, z1, seed=0, tail_z=(-1.4, 0.0, 1.4)):
    """Two tiled slopes with the ridge along Z at x = 0. The eave undersides are at y = 0."""
    for side in (-1, 1):
        a0, b0 = V(side * hw, T, z0), V(side * hw, T, z1)
        a1, b1 = V(0, rise + T, z0), V(0, rise + T, z1)
        bed(p, [a0, a1, b1, b0])
        if side < 0:
            tiled(p, b0, a0, b1, a1, 6, seed=seed)
        else:
            tiled(p, a0, b0, a1, b1, 6, seed=seed + 1)
        if tail_z:
            for z in tail_z:
                q = V(side * hw, 0, z)
                p.prism(q + V(-side * .40, .40 * rise / hw - .07, 0), q + V(side * .14, -.14 * rise / hw - .09, 0),
                        .045, .04, 4, 'secondary', up=Z, cap_start=False)
    ridge_roll(p, (0, rise + T + .03, z0 - .03), (0, rise + T + .03, z1 + .03))


def _x_pair(p, x0, x1, rise, z0, z1, seed=0, tail_x=None, ridge=True):
    """Two tiled slopes with the ridge along X midway between z0 and z1."""
    mid = (z0 + z1) / 2
    for zs in (z0, z1):
        a0, b0 = V(x0, T, zs), V(x1, T, zs)
        a1, b1 = V(x0, rise + T, mid), V(x1, rise + T, mid)
        bed(p, [a0, b0, b1, a1])
        if zs < mid:
            tiled(p, a0, b0, a1, b1, 6, seed=seed)
        else:
            tiled(p, b0, a0, b1, a1, 6, seed=seed + 1)
        sign = -1 if zs < mid else 1
        for x in tail_x or ():
            q = V(x, 0, zs)
            run = abs(mid - zs)
            p.prism(q + V(0, .40 * rise / run - .07, -sign * .40), q + V(0, -.14 * rise / run - .09, sign * .14),
                    .045, .04, 4, 'secondary', up=X_AXIS, cap_start=False)
    if ridge:
        ridge_roll(p, (x0 - .03, rise + T + .03, mid), (x1 + .03, rise + T + .03, mid))


X_AXIS = V(1, 0, 0)


def _barge(p, hw, rise, z):
    for side in (-1, 1):
        _beam(p, (side * (hw + .02), T * .4, z), (0, rise + T * 1.5, z), .055, 'secondary')


# ---- the five steep house roofs -------------------------------------------------------

def _steep(p, kind):
    if kind == 'jetty_gable':
        # The gable faces -Z. Its upper triangle projects over a second jetty. Pitch 50 degrees.
        rise, hw = 2.65, 2.22

        def under(y):
            return hw * (1 - y / rise)
        _z_pair(p, hw, rise, -2.62, 2.18, seed=1)
        _rafters(p, hw, rise, -1.90, 1.90, count=2)
        _plates(p, (0, 0, .22))
        _section(p, [(-2.0, 0), (2.0, 0), (2.0, .25), (-2.0, .25)], -2.40, -1.86, 'secondary')
        low = 1.05
        _section(p, [(-under(.25), .25), (under(.25), .25), (under(low), low), (-under(low), low)],
                 -2.32, -2.18, 'skin')
        _section(p, [(-1.05, low), (1.05, low), (1.05, low + .14), (-1.05, low + .14)], -2.52, -2.18, 'secondary')
        _section(p, [(-under(low + .14), low + .14), (under(low + .14), low + .14), (0, rise)], -2.48, -2.36, 'skin')
        _block(p, 0, -2.51, low + .14, rise - .10, .12, .05, 'secondary')
        for side in (-1, 1):
            _beam(p, (side * .06, low + .55, -2.51), (side * .62, low + .17, -2.51), .03)
            _beam(p, (side * 1.10, .27, -2.33), (side * .62, low - .02, -2.33), .035)
        # A two-light window in the upper gable.
        _block(p, 0, -2.52, low + .62, low + 1.12, .56, .04, 'eye', ao=.1)
        _block(p, 0, -2.55, low + .56, low + .62, .70, .08, 'primary')
        _block(p, 0, -2.35, .42, .84, .72, .04, 'eye', ao=.1)
        _block(p, 0, -2.38, .36, .42, .86, .08, 'primary')
        _barge(p, hw, rise, -2.62)
        _section(p, [(-hw, 0), (hw, 0), (0, rise)], 1.86, 2.0, 'skin')
        chimney(p, 1.0, 1.10, .80, rise + .45)
    elif kind == 'dormer':
        # The ridge runs along X. A gabled dormer lights the front slope. Pitch 49 degrees.
        rise, z0, z1 = 2.75, -2.55, 2.20
        mid = (z0 + z1) / 2
        _x_pair(p, -2.08, 2.08, rise, z0, z1, seed=2, tail_x=(-1.45, 1.10))
        _rafters(p, 0, rise, z0, z1, along='x', count=2, x0=-1.90, x1=1.90)
        for x in (-1.93, 1.93):
            _x_gable(p, x, rise, z0, z1)
        _plates(p, (.26, .22, 0))

        def slope(z):
            return T + rise * (z - z0) / (mid - z0)
        dz = -1.85
        dormer(p, -.45, dz, slope(dz) + .06, .40, 1.30)
        chimney(p, 1.55, mid, .60, rise + .62, w=.60, d=.60)
    elif kind == 'hip':
        # Front and back slopes at 46 degrees, hipped ends at 58 degrees.
        rise = 2.45
        e = [V(-2.20, T, -2.55), V(2.20, T, -2.55), V(2.20, T, 2.20), V(-2.20, T, 2.20)]
        mid = -.175
        r = [V(-.70, rise + T, mid), V(.70, rise + T, mid)]
        for outline in ([e[0], e[1], r[1], r[0]], [e[2], e[3], r[0], r[1]], [e[3], e[0], r[0]], [e[1], e[2], r[1]]):
            bed(p, outline)
        tiled(p, e[0], e[1], r[0], r[1], 6, seed=3)
        tiled(p, e[2], e[3], r[1], r[0], 6, seed=4)
        tiled(p, e[3], e[0], r[0], r[0], 5, seed=5)
        tiled(p, e[1], e[2], r[1], r[1], 5, seed=6)
        ridge_roll(p, (-.72, rise + T + .03, mid), (.72, rise + T + .03, mid))
        for corner, top in zip(e, (r[0], r[1], r[1], r[0])):
            _beam(p, corner + V(0, .03, 0), top + V(0, .06, 0), .05, 'primary')
        tails(p, V(-1.6, 0, -2.55), V(1.6, 0, -2.55), V(0, 0, 1), 3)
        _plates(p, (.26, .22, .26))
        chimney(p, -.70, mid, 1.0, rise + .55, w=.46, d=.46)
        chimney(p, 1.15, 1.10, .55, rise + .10, w=.46, d=.40, pots=1)

        def slope(z):
            return T + rise * (z + 2.55) / (mid + 2.55)
        dormer(p, .35, -1.95, slope(-1.95) + .06, .36, 1.20)
    elif kind == 'stepped':
        # Crow-stepped stone gables close both ends of a Z ridge. Pitch 50 degrees.
        rise, hw = 2.55, 2.12
        _z_pair(p, hw, rise, -2.0, 2.0, seed=7, tail_z=(0.0,))
        _plates(p, (0, 0, .22))
        for z in (-2.10, 2.10):
            _section(p, [(-2.06, 0), (2.06, 0), (0, rise + .06)], z - .16, z + .16, 'skin')
            for k in range(3):
                x = 1.78 - k * .56
                y = T + rise * (1 - (x - .28) / hw) + .22
                for side in (-1, 1):
                    _block(p, side * x, z, y - .80, y, .56, .34, 'skin', ao=.03 * k, cap_start=False)
                    _block(p, side * x, z, y, y + .07, .62, .40, 'hair', cap_start=False)
            _block(p, 0, z, rise - .40, rise + .70, .44, .34, 'skin', cap_start=False)
            _block(p, 0, z, rise + .70, rise + .80, .54, .44, 'hair')
        p.prism((0, rise + .80, -2.10), (0, rise + 1.10, -2.10), .07, .02, 5, 'primary', up=Z)
        chimney(p, 0, 2.10, rise + .80, rise + .92, w=.44, d=.34, pots=1)
        _block(p, 0, -2.28, .55, 1.15, .30, .04, 'eye', ao=.1)
        _block(p, 0, -2.30, .49, .55, .40, .08, 'primary')
        _block(p, 0, -2.28, 1.55, 1.95, .24, .04, 'eye', ao=.1)
    elif kind == 'step_ridge':
        # A tall wing meets a lower wing. Its gable shows above the low ridge.
        z0, z1 = -2.55, 2.20
        mid = (z0 + z1) / 2
        _x_pair(p, -2.08, .26, 2.70, z0, z1, seed=8, tail_x=(-1.2,))
        _x_pair(p, .14, 2.08, 1.95, z0, z1, seed=9, tail_x=(1.1,))
        _rafters(p, 0, 2.70, z0, z1, along='x', count=2, x0=-1.90, x1=.10)
        _x_gable(p, -2.01, 2.70, z0, z1)
        _x_gable(p, .19, 2.70, z0, z1)
        _x_gable(p, 2.01, 1.95, z0, z1)
        _block(p, .28, mid, 2.10, 2.50, .04, .34, 'eye', ao=.1)
        _block(p, .30, mid, 2.04, 2.10, .08, .44, 'primary')
        _plates(p, (.28, .24, 0))
        chimney(p, .40, 1.05, .70, 3.10, w=.48, d=.48)


# ---- steep 4x4 bay roofs (country & terrace houses) -----------------------------------

def _steep_bay(p, kind):
    """A steep 48-degree tiled hip roof for a 4 x 4 bay, with lapped courses, rafter tails and stack."""
    rise = 2.45
    e = [V(-2.30, T, -2.30), V(2.30, T, -2.30), V(2.30, T, 2.30), V(-2.30, T, 2.30)]
    r = [V(-.72, rise + T, 0), V(.72, rise + T, 0)]
    for outline in ([e[0], e[1], r[1], r[0]], [e[2], e[3], r[0], r[1]], [e[3], e[0], r[0]], [e[1], e[2], r[1]]):
        bed(p, outline)
    tiled(p, e[0], e[1], r[0], r[1], 5, width=.72, seed=11)
    tiled(p, e[2], e[3], r[1], r[0], 5, width=.72, seed=12)
    tiled(p, e[3], e[0], r[0], r[0], 4, width=.72, seed=13)
    tiled(p, e[1], e[2], r[1], r[1], 4, width=.72, seed=14)
    ridge_roll(p, (-.76, rise + T + .03, 0), (.76, rise + T + .03, 0))
    for corner, top in zip(e, (r[0], r[1], r[1], r[0])):
        _beam(p, corner + V(0, .03, 0), top + V(0, .06, 0), .045, 'secondary')
    tails(p, V(-1.7, 0, -2.30), V(1.7, 0, -2.30), V(0, 0, 1), 3)
    tails(p, V(-1.7, 0, 2.30), V(1.7, 0, 2.30), V(0, 0, -1), 3)
    for z in (-.35, .35):
        _block(p, 0, z, 0, .14, 4.66, .14, 'secondary', cap_start=False)
    chimney(p, -.48, 0, 1.45, rise + .62, w=.50, d=.46, pots=2 if kind != 'shingle' else 1)
    if kind == 'slate':
        for x in (-.76, .76):
            p.lathe([(.06, rise + T + .04), (.09, rise + T + .18), (.02, rise + T + .46)], 4, 'primary',
                    center=(x, 0, 0), cap_start=True, cap_end=True)
    elif kind == 'tile':
        p.lathe([(.07, rise + T + .04), (.09, rise + T + .18), (.02, rise + T + .48)], 4, 'primary',
                center=(.76, 0, 0), cap_start=True, cap_end=True)


# ---- hanging guild signs (additional emblems) ------------------------------------------

def _guild_sign(p, emblem):
    """A painted hanging sign on a scrolled iron arm. Wall face is Z=0, toward -Z."""
    _block(p, 0, -.01, .48, .86, .10, .02, 'metal')
    p.prism((0, .78, -.02), (0, .78, -.88), .022, .022, 4, 'metal', up=Y)
    p.prism((0, .52, -.02), (0, .76, -.42), .015, .015, 4, 'metal', up=X)
    p.lathe([(.035, .78)], 4, 'metal', center=(0, 0, -.90), cap_start=True, tip_end=V(0, .86, -.92))
    for z in (-.24, -.74):
        p.prism((0, .77, z), (0, .62, z), .008, .008, 3, 'metal', up=Z)
    board = [(-.16, .62), (-.80, .62), (-.80, .14), (-.48, 0), (-.16, .14)]
    with p.placed(Matrix.Rotation(pi / 2, 4, 'Y')):
        _section(p, [(-z, y) for z, y in board][::-1], -.03, .03, 'primary', ao=.02)
        field = [(-.21, .56), (-.75, .56), (-.75, .17), (-.48, .06), (-.21, .17)]
        _section(p, [(-z, y) for z, y in field][::-1], -.034, .034, 'accent')
        if emblem == 'anvil':
            # Blacksmith anvil silhouette: base, waist, heavy face and horn.
            _section(p, [(.34, .21), (.60, .21), (.56, .27), (.38, .27)], -.044, .044, 'skin')
            _section(p, [(.41, .27), (.53, .27), (.54, .36), (.40, .36)], -.044, .044, 'skin')
            _section(p, [(.30, .36), (.62, .36), (.68, .44), (.30, .44)], -.044, .044, 'skin')
            # Hammer above the anvil face.
            _section(p, [(.36, .47), (.56, .49), (.56, .51), (.36, .49)], -.044, .044, 'primary')
            _section(p, [(.52, .45), (.59, .45), (.59, .54), (.52, .54)], -.046, .046, 'metal')
        elif emblem == 'chalice':
            # Vintner goblet silhouette: broad foot, slender stem, flared cup.
            _section(p, [(.38, .20), (.58, .20), (.54, .25), (.42, .25)], -.044, .044, 'skin')
            _section(p, [(.46, .25), (.50, .25), (.50, .35), (.46, .35)], -.044, .044, 'skin')
            _section(p, [(.42, .35), (.54, .35), (.60, .50), (.36, .50)], -.044, .044, 'skin')
            _section(p, [(.38, .47), (.58, .47), (.58, .50), (.38, .50)], -.046, .046, 'metal')
        elif emblem == 'boot':
            # Cobbler riding boot silhouette: leg shaft, heel and upturned toe.
            _section(p, [(.34, .21), (.44, .21), (.44, .51), (.34, .51)], -.044, .044, 'skin')
            _section(p, [(.34, .21), (.66, .21), (.64, .29), (.44, .31), (.34, .29)], -.044, .044, 'skin')
            _section(p, [(.33, .46), (.45, .46), (.45, .51), (.33, .51)], -.046, .046, 'primary')
        else:
            # Locksmith/guild warded key silhouette: bow ring, long shank and wards.
            ring = [(.35 + .08 * cos(k * tau / 8), .37 + .08 * sin(k * tau / 8)) for k in range(8)]
            _section(p, ring, -.044, .044, 'skin')
            hole = [(.35 + .035 * cos(k * tau / 6), .37 + .035 * sin(k * tau / 6)) for k in range(6)]
            _section(p, hole, -.046, .046, 'accent')
            _section(p, [(.42, .35), (.68, .35), (.68, .39), (.42, .39)], -.044, .044, 'skin')
            _section(p, [(.56, .25), (.60, .25), (.60, .35), (.56, .35)], -.044, .044, 'skin')
            _section(p, [(.63, .23), (.68, .23), (.68, .35), (.63, .35)], -.044, .044, 'skin')


# ---- repaint of older roofs --------------------------------------------------------------

def repainted(builder, target, also=None):
    """Run `builder`, then move its sloped `eye` faces to `target`. `also` maps other regions to new ones."""
    def build(part, fn=builder):
        start = len(part.faces)
        result = fn(part)
        for index in range(start, len(part.faces)):
            ids, region, ao, group, tag = part.faces[index]
            if region == 'eye':
                normal = polygon_normal([part.pos[i] for i in ids])
                if abs(normal.y) > .2:
                    part.faces[index] = (ids, target, ao, group, tag)
            elif also and region in also:
                part.faces[index] = (ids, also[region], ao, group, tag)
        return result
    build.__name__ = builder.__name__
    return build


# Each older roof and the matte region that takes its sloped `eye` faces (never `metal` or `eye`).
REPAINT = {
    'prop_keep_bay_roof': ('hair', None),
    'prop_medieval_env_ridge': ('accent', None), 'prop_medieval_env_hip_end': ('accent', None),
    'prop_medieval_env_roof_turn': ('accent', None), 'prop_medieval_env_roof_tee': ('accent', None),
    'prop_medieval_env_roof_cross': ('accent', None), 'prop_medieval_env_pavilion': ('accent', None),
    'prop_medieval_env_roof_hole': ('accent', None),
    'prop_medieval_env_bell': ('hair', None), 'prop_medieval_env_lantern': ('hair', None),
    'prop_medieval_env_watch_roof': ('hair', None),
    'prop_medieval_env_factor_valley': ('hair', None), 'prop_medieval_env_factor_saddle': ('hair', None),
    'prop_medieval_env_factor_hip': ('hair', None),
    'prop_medieval_env_priory_walk': ('hair', None), 'prop_medieval_env_priory_spire': ('hair', None),
    'prop_medieval_env_priory_bay': ('hair', None), 'prop_medieval_env_priory_elbow': ('hair', None),
    'prop_medieval_env_keep_roof_jetty_gable': ('accent', {'accent': 'primary'}),
    'prop_medieval_env_keep_roof_dormer': ('accent', {'accent': 'primary'}),
    'prop_medieval_env_keep_roof_hip': ('accent', {'accent': 'primary'}),
    'prop_medieval_env_keep_roof_step_ridge': ('accent', {'accent': 'primary'}),
    'prop_medieval_env_keep_roof_stepped': ('accent', {'accent': 'primary'}),
    'prop_medieval_env_keep_roof': ('hair', None),
    'prop_medieval_env_castle_drum_roof': ('hair', None), 'prop_medieval_env_grand_drum_roof_copper': ('hair', None),
    'prop_medieval_env_chapel_roof': ('hair', None),
    'prop_medieval_env_town_backdrop': ('hair', None),
    'prop_medieval_env_country_barn': ('hair', {'hair': 'secondary'}),
    'prop_medieval_env_country_roof_shingle': ('accent', None),
    'prop_medieval_env_grand_bay_roof_slate': ('accent', None), 'prop_medieval_env_grand_bay_roof_tile': ('accent', None),
    'prop_medieval_env_grand_bay_roof_shingle': ('accent', None),
    'prop_medieval_env_grand_roof_ridge_tile': ('hair', None), 'prop_medieval_env_grand_roof_ridge_slate': ('hair', None),
    'prop_medieval_env_grand_roof_hip_tile': ('hair', None), 'prop_medieval_env_grand_roof_pavilion_copper': ('hair', None),
    'prop_medieval_env_grand_roof_pavilion_shingle': ('hair', None),
    'prop_medieval_env_grand_lantern_copper': ('hair', None), 'prop_medieval_env_grand_bell_copper': ('hair', None),
    'prop_medieval_env_village_bartizan_slate': ('hair', None), 'prop_medieval_env_village_bartizan_tile': ('hair', None),
    'prop_medieval_env_mill': ('hair', None),
    'prop_medieval_env_country_windmill': ('hair', {'hair': 'primary'}),
}


def repaint_all(entries, animated=False):
    """Wrap the builders named in REPAINT. Entries are (builder, label) or (builder, clips, label)."""
    out = []
    for entry in entries:
        name = entry[0].__name__
        if name in REPAINT:
            target, also = REPAINT[name]
            entry = (repainted(entry[0], target, also), *entry[1:])
        out.append(entry)
    return out


ENVIRONMENT_PROPS = (
    *_family(_steep, [(f'roofs_steep_{k}', label, k) for k, label in (
        ('jetty_gable', 'Steep Jettied Gable Roof'), ('dormer', 'Steep Dormer Eaves Roof'),
        ('hip', 'Steep Hipped Roof with Dormer'), ('stepped', 'Steep Crow-Stepped Gable Roof'),
        ('step_ridge', 'Steep Stepped Ridge Roof'))]),
    *_family(_steep_bay, [(f'roofs_steep_bay_{k}', label, k) for k, label in (
        ('tile', 'Steep Terracotta Bay Roof'), ('slate', 'Steep Slate Bay Roof'),
        ('shingle', 'Steep Shingle Bay Roof'))]),
    *_family(_guild_sign, [(f'roofs_sign_{k}', label, k) for k, label in (
        ('anvil', 'Blacksmith Anvil Sign'), ('chalice', 'Vintner Chalice Sign'),
        ('boot', 'Cobbler Boot Sign'), ('key', 'Guild Key Sign'))]),
)
