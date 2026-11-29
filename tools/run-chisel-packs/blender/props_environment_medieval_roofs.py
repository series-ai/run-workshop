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


def tiled(p, a, b, ta, tb, courses, width=.38, seed=0, lap=.055, gap=.032, top_gap=.0, region='accent',
          alt='primary', ao=0.0):
    """Dense lapped tile/shingle courses on a slope. The eave runs a-b and the top edge ta-tb (ta == tb for a hip end).

    The points are on the top face of the bed. Each course overlaps the next one down and introduces subtle
    per-tile pitch and shade variation while keeping every face strictly sloped (never upright).
    """
    up = _up(p)
    lift = V(0, 1, 0)
    for k in range(courses):
        f0 = k / courses
        f1 = min(1.0 - top_gap, (k + 1.24) / courses)
        left0, right0 = a.lerp(ta, f0), b.lerp(tb, f0)
        span = (right0 - left0).length
        if span < .10:
            continue
        n = max(1, round(span / width))
        stagger = .5 if k % 2 else 0.0
        cuts = [0.0] + [min(1.0, (i + stagger) / n) for i in range(1, n + (1 if stagger else 0))] + [1.0]
        cuts = sorted(set(c for c in cuts if 0.0 <= c <= 1.0))
        half_gap = gap / max(span, 1e-6) / 2
        for i, (u0, u1) in enumerate(zip(cuts, cuts[1:])):
            if u1 - u0 < 2.2 * half_gap:
                continue
            u0, u1 = u0 + (half_gap if u0 > 0 else 0), u1 - (half_gap if u1 < 1 else 0)
            left1, right1 = a.lerp(ta, f1), b.lerp(tb, f1)
            pick = (i * 7 + k * 5 + seed * 3) % 11
            jitter_low = .012 * ((pick % 3) - 1)
            low_lift = lift * (lap + .008 * ((k + seed) % 2) + jitter_low)
            high_lift = lift * (.008 + .004 * (pick % 2))
            quad = [left0.lerp(right0, u0) + low_lift, left0.lerp(right0, u1) + low_lift,
                    left1.lerp(right1, u1) + high_lift, left1.lerp(right1, u0) + high_lift]
            tone = alt if pick in (2, 6, 9) else region
            shade = ao + (.06 if pick in (1, 4, 8) else -.045 if pick in (0, 5, 10) else 0.0) - .025 * (k == 0)
            p.face([p.vert(v) for v in quad], tone, toward=up, ao=shade)


def bed(p, outline, region='secondary', ao=-.06):
    _slab(p, outline, T, region, ao=ao)


def tails(p, eave_a, eave_b, inward, count, drop=.06, out=.12, back=.46):
    """Carved rafter tails with notched ends under an eave from eave_a to eave_b."""
    inward = inward.normalized()
    edge_dir = (eave_b - eave_a).normalized()
    p.prism(eave_a + inward * .06 - V(0, drop, 0), eave_b + inward * .06 - V(0, drop, 0),
            .036, .036, 4, 'secondary', up=Y, ao=-.06)
    for k in range(count):
        q = eave_a.lerp(eave_b, (k + .5) / count) - V(0, drop, 0)
        start = q + inward * back
        mid = q - inward * (out * .45) - V(0, .01, 0)
        end = q - inward * out - V(0, .025, 0)
        p.prism(start, mid, .046, .042, 4, 'secondary', up=Y, cap_start=False, ao=-.02)
        p.prism(mid, end, .038, .026, 4, 'primary', up=Y, cap_start=False, ao=.04)
        if k % 2 == 0:
            p.prism(q + inward * .22 - V(0, .04, 0), q + inward * .05 - V(0, .005, 0),
                    .026, .020, 4, 'secondary', up=edge_dir, cap_start=False)


def ridge_roll(p, a, b, r=.09, crest=True):
    """Segmented overlapping half-round ridge tiles with sculpted clay crest ornaments."""
    va, vb = V(*a), V(*b)
    p.prism(va, vb, r * .88, r * .88, 5, 'primary', up=Y, ao=-.04)
    length = (vb - va).length
    segs = max(3, round(length / .42))
    for k in range(segs):
        t0, t1 = k / segs, (k + 1.06) / segs
        p0 = va.lerp(vb, t0)
        p1 = va.lerp(vb, min(1.0, t1))
        p.prism(p0 + V(0, .012, 0), p1 + V(0, .022, 0), r * 1.02, r * .94, 5,
                'accent' if k % 2 else 'primary', up=Y, ao=.04 if k % 2 else -.02)
        if crest and k % 2 == 0 and 0 < k < segs - 1:
            pm = p0.lerp(p1, .5) + V(0, r * .95, 0)
            p.lathe([(.042, pm.y), (.052, pm.y + .065), (.014, pm.y + .145)], 4, 'primary',
                    center=(pm.x, 0, pm.z), cap_start=False, cap_end=True, ao=.08)


def hip_tiles(p, corner, top, count=6, region='primary'):
    """Segmented overlapping hip-ridge tiles running from eave corner to hip apex."""
    vc, vt = V(*corner), V(*top)
    p.prism(vc + V(0, .025, 0), vt + V(0, .05, 0), .05, .048, 4, 'secondary', up=Y)
    for k in range(count):
        t0, t1 = k / count, min(1.0, (k + 1.08) / count)
        p0 = vc.lerp(vt, t0) + V(0, .045, 0)
        p1 = vc.lerp(vt, t1) + V(0, .062, 0)
        p.prism(p0, p1, .062, .054, 4, region if k % 2 == 0 else 'accent', up=Y, ao=.04 if k % 2 else -.02)


def chimney(p, x, z, base, top, w=.56, d=.48, pots=2):
    """Corbelled masonry chimney stack with flashing plinth, stone bands, stepped crown and flared clay pots."""
    # Stepped flashing collar where the stack pierces the roof.
    _block(p, x, z, base, base + .24, w + .10, d + .10, 'hair', ao=-.08, cap_start=False)
    _block(p, x, z, base + .24, top - .26, w, d, 'hair', ao=-.02, cap_start=False)
    # Alternating dressed stone corner bands along the shaft.
    shaft_h = max(.30, (top - .34) - (base + .24))
    bands = max(2, round(shaft_h / .45))
    for k in range(bands):
        by = base + .30 + (k + .5) * (shaft_h / bands)
        if by + .12 < top - .28:
            _block(p, x, z, by, by + .10, w + .04, d + .04, 'skin' if k % 2 else 'hair',
                   ao=.05 if k % 2 else -.04, cap_start=False, cap_end=False)
    # Triple-stepped corbelled oversailing crown.
    _block(p, x, z, top - .32, top - .22, w + .06, d + .06, 'hair', ao=.02, cap_start=False)
    _block(p, x, z, top - .22, top - .10, w + .12, d + .12, 'skin', ao=.05, cap_start=False)
    _block(p, x, z, top - .10, top + .04, w + .18, d + .18, 'hair', ao=.09)
    _block(p, x, z, top + .04, top + .10, w + .08, d + .08, 'primary', ao=.04, cap_start=False)
    offsets = (-w / 4, w / 4) if pots == 2 else (0,)
    for dx in offsets:
        cx = x + dx
        # Flared octagonal terracotta clay chimney pot with collared lip and dark flue mouth.
        p.lathe([(.095, top + .10), (.085, top + .20), (.068, top + .36), (.084, top + .40), (.072, top + .46)],
                7, 'accent', center=(cx, 0, z), cap_start=False, cap_end=True,
                band_regions=['primary', 'accent', 'primary', 'accent'], band_ao=[-.04, .04, .08, .02])
        p.lathe([(.055, top + .458)], 7, 'secondary', center=(cx, 0, z), cap_end=True, ao=-.14)


def dormer(p, x, z_face, sill, half, depth, wall='skin', roof='accent'):
    """A sculpted gabled timber dormer looking toward -Z with leaded casements, tiled slopes and finial."""
    eave = sill + .68
    peak = eave + .48
    zb = z_face + depth
    # Dormer cheeks and front wall.
    _block(p, x, (z_face + zb) / 2, sill - .42, eave, half * 2, depth, wall, cap_start=False)
    # Timber corner posts, sill beam, header and carved sill brackets.
    for side in (-1, 1):
        _block(p, x + side * (half - .03), z_face - .01, sill - .04, eave + .02, .07, .07, 'secondary', cap_start=False)
        p.prism((x + side * (half * .62), sill - .14, z_face + .02),
                (x + side * (half * .62), sill, z_face - .08), .028, .024, 4, 'secondary', up=X, cap_start=False)
    _block(p, x, z_face - .05, sill - .01, sill + .06, half * 2 + .14, .12, 'primary', ao=.04)
    _block(p, x, z_face - .02, eave - .07, eave + .01, half * 2 + .06, .08, 'secondary', ao=.04)
    # Recessed leaded casement window (upright `eye` glass only, never sloped).
    w_half = half * .62
    _block(p, x, z_face - .01, sill + .06, eave - .07, w_half * 2, .035, 'eye', ao=.12)
    # Central mullion, horizontal transom and diamond leaded bars.
    _block(p, x, z_face - .032, sill + .06, eave - .07, .045, .035, 'secondary', cap_start=False, cap_end=False)
    mid_y = (sill + .06 + eave - .07) / 2 + .04
    _block(p, x, z_face - .032, mid_y - .02, mid_y + .02, w_half * 2, .035, 'secondary', cap_start=False, cap_end=False)
    for side in (-1, 1):
        cx = x + side * (w_half * .5)
        _beam(p, (cx - w_half * .38, sill + .08, z_face - .03), (cx + w_half * .38, eave - .09, z_face - .03), .012, 'secondary')
        _beam(p, (cx + w_half * .38, sill + .08, z_face - .03), (cx - w_half * .38, eave - .09, z_face - .03), .012, 'secondary')
    # Timber-framed plaster gable triangle.
    _section(p, [(x - half, eave), (x + half, eave), (x, peak - .04)], z_face - .03, z_face + .03, wall)
    _block(p, x, z_face - .035, eave, peak - .06, .05, .03, 'secondary', cap_start=False)
    # Dormer bed slopes + mini matte lapped tile courses.
    for side in (-1, 1):
        a0 = V(x + side * (half + .13), eave - .04, z_face - .15)
        b0 = V(x + side * (half + .13), eave - .04, zb)
        a1 = V(x, peak, z_face - .15)
        b1 = V(x, peak, zb)
        _slab(p, [a0, a1, b1, b0], .065, 'secondary', ao=-.04)
        if side < 0:
            tiled(p, b0, a0, b1, a1, 4, width=.26, seed=31, lap=.028, gap=.02, region=roof, alt='primary')
        else:
            tiled(p, a0, b0, a1, b1, 4, width=.26, seed=32, lap=.028, gap=.02, region=roof, alt='primary')
    # Dormer ridge roll, carved bargeboards and peak finial spike.
    p.prism((x, peak + .025, z_face - .17), (x, peak + .025, zb), .045, .045, 4, 'primary', up=Y)
    for side in (-1, 1):
        _beam(p, (x + side * (half + .12), eave - .05, z_face - .16), (x, peak + .03, z_face - .16), .042, 'secondary')
        _beam(p, (x + side * (half + .08), eave - .09, z_face - .15), (x + side * (half * .42), eave + .22, z_face - .15), .02, 'primary')
    p.lathe([(.035, peak + .02), (.045, peak + .10), (.012, peak + .26)], 4, 'primary',
            center=(x, 0, z_face - .16), cap_start=True, cap_end=True, ao=.08)


# ---- slope pairs ------------------------------------------------------------------

def _z_pair(p, hw, rise, z0, z1, seed=0, tail_z=None, courses=10):
    """Two densely tiled slopes with the ridge along Z at x = 0. The eave undersides are at y = 0."""
    if tail_z is None:
        n_tails = max(4, round((z1 - z0) / .68))
        tail_z = [z0 + .35 + k * (z1 - z0 - .70) / max(1, n_tails - 1) for k in range(n_tails)]
    for side in (-1, 1):
        a0, b0 = V(side * hw, T, z0), V(side * hw, T, z1)
        a1, b1 = V(0, rise + T, z0), V(0, rise + T, z1)
        bed(p, [a0, a1, b1, b0])
        if side < 0:
            tiled(p, b0, a0, b1, a1, courses, width=.38, seed=seed)
        else:
            tiled(p, a0, b0, a1, b1, courses, width=.38, seed=seed + 1)
        # Continuous eave soffit board and carved notched rafter tails.
        p.prism((side * (hw - .08), -.04, z0 + .08), (side * (hw - .08), -.04, z1 - .08), .04, .04, 4, 'secondary', up=Y)
        for idx, z in enumerate(tail_z):
            q = V(side * hw, 0, z)
            p.prism(q + V(-side * .44, .44 * rise / hw - .06, 0), q + V(side * .04, -.04 * rise / hw - .07, 0),
                    .048, .044, 4, 'secondary', up=Z, cap_start=False)
            p.prism(q + V(side * .04, -.04 * rise / hw - .07, 0), q + V(side * .13, -.13 * rise / hw - .09, 0),
                    .040, .026, 4, 'primary', up=Z, cap_start=False, ao=.04)
            if idx % 2 == 0:
                p.prism(q + V(-side * .20, -.12, 0), q + V(-side * .02, -.02, 0), .024, .020, 4, 'secondary', up=Z)
    ridge_roll(p, (0, rise + T + .03, z0 - .02), (0, rise + T + .03, z1 + .02))


def _x_pair(p, x0, x1, rise, z0, z1, seed=0, tail_x=None, ridge=True, courses=10):
    """Two densely tiled slopes with the ridge along X midway between z0 and z1."""
    mid = (z0 + z1) / 2
    if tail_x is None:
        n_tails = max(3, round((x1 - x0) / .68))
        tail_x = [x0 + .32 + k * (x1 - x0 - .64) / max(1, n_tails - 1) for k in range(n_tails)]
    for zs in (z0, z1):
        a0, b0 = V(x0, T, zs), V(x1, T, zs)
        a1, b1 = V(x0, rise + T, mid), V(x1, rise + T, mid)
        bed(p, [a0, b0, b1, a1])
        if zs < mid:
            tiled(p, a0, b0, a1, b1, courses, width=.38, seed=seed)
        else:
            tiled(p, b0, a0, b1, a1, courses, width=.38, seed=seed + 1)
        sign = -1 if zs < mid else 1
        run = abs(mid - zs)
        p.prism((x0 + .08, -.04, zs - sign * .08), (x1 - .08, -.04, zs - sign * .08), .04, .04, 4, 'secondary', up=Y)
        for idx, x in enumerate(tail_x):
            q = V(x, 0, zs)
            p.prism(q + V(0, .44 * rise / run - .06, -sign * .44), q + V(0, -.04 * rise / run - .07, sign * .04),
                    .048, .044, 4, 'secondary', up=X_AXIS, cap_start=False)
            p.prism(q + V(0, -.04 * rise / run - .07, sign * .04), q + V(0, -.13 * rise / run - .09, sign * .13),
                    .040, .026, 4, 'primary', up=X_AXIS, cap_start=False, ao=.04)
            if idx % 2 == 0:
                p.prism(q + V(0, -.12, -sign * .20), q + V(0, -.02, -sign * .02), .024, .020, 4, 'secondary', up=X_AXIS)
    if ridge:
        ridge_roll(p, (x0 - .02, rise + T + .03, mid), (x1 + .02, rise + T + .03, mid))


X_AXIS = V(1, 0, 0)


def _barge(p, hw, rise, z):
    """Carved gable bargeboards with scalloped under-trim, collar beam and peak finial pendant."""
    for side in (-1, 1):
        a = V(side * (hw + .02), T * .4, z)
        b = V(0, rise + T * 1.5, z)
        _beam(p, a, b, .06, 'secondary')
        _beam(p, a - V(0, .07, 0), b - V(0, .08, 0), .028, 'primary')
        # Carved scalloped notches along the underside of the bargeboard.
        for k in range(1, 5):
            q = a.lerp(b, k / 5) - V(0, .095, 0)
            p.lathe([(.035, q.y), (.014, q.y - .07)], 4, 'primary', center=(q.x, 0, q.z), cap_start=True, cap_end=True)
    # Finial spire and drop pendant at the gable apex.
    p.lathe([(.05, rise + T * 1.45), (.065, rise + T * 1.65), (.016, rise + T * 1.5 + .42)], 4, 'primary',
            center=(0, 0, z), cap_start=True, cap_end=True, ao=.08)
    p.lathe([(.045, rise + T * 1.15), (.02, rise + T * .75)], 4, 'secondary',
            center=(0, 0, z), cap_start=True, cap_end=True)


# ---- the five steep house roofs -------------------------------------------------------

def _steep(p, kind):
    if kind == 'jetty_gable':
        # The gable faces -Z. Its upper triangle projects over a second jetty. Pitch 50 degrees.
        rise, hw = 2.65, 2.22

        def under(y):
            return hw * (1 - y / rise)
        _z_pair(p, hw, rise, -2.62, 2.18, seed=1, courses=10)
        _rafters(p, hw, rise, -1.90, 1.90, count=3)
        _plates(p, (0, 0, .22))
        _section(p, [(-2.0, 0), (2.0, 0), (2.0, .25), (-2.0, .25)], -2.40, -1.86, 'secondary')
        # Carved jetty corbels supporting the overhanging gable bressumer.
        for x in (-1.55, -.65, .65, 1.55):
            p.prism((x, -.04, -2.02), (x, .22, -2.42), .045, .035, 4, 'secondary', up=X_AXIS, cap_start=False)
        low = 1.05
        _section(p, [(-under(.25), .25), (under(.25), .25), (under(low), low), (-under(low), low)],
                 -2.32, -2.18, 'skin')
        _section(p, [(-1.05, low), (1.05, low), (1.05, low + .14), (-1.05, low + .14)], -2.52, -2.18, 'secondary')
        for x in (-.82, 0.0, .82):
            p.prism((x, low - .16, -2.24), (x, low + .04, -2.52), .036, .030, 4, 'secondary', up=X_AXIS, cap_start=False)
        _section(p, [(-under(low + .14), low + .14), (under(low + .14), low + .14), (0, rise)], -2.48, -2.36, 'skin')
        # Rich timber studding, collar beam and diagonal braces on both gable tiers.
        _block(p, 0, -2.51, low + .14, rise - .10, .12, .05, 'secondary')
        _block(p, 0, -2.51, low + 1.12, low + 1.22, 1.10, .05, 'secondary')
        for side in (-1, 1):
            _beam(p, (side * .06, low + .55, -2.51), (side * .68, low + .17, -2.51), .035)
            _beam(p, (side * .06, low + 1.24, -2.51), (side * .42, low + 1.56, -2.51), .028)
            _beam(p, (side * 1.12, .27, -2.33), (side * .62, low - .02, -2.33), .04)
            _beam(p, (side * 1.48, .27, -2.33), (side * 1.10, .74, -2.33), .032)
            _block(p, side * .42, -2.33, .25, low, .07, .04, 'secondary')
        # Leaded two-light casement windows in upper and lower gable tiers.
        _block(p, 0, -2.52, low + .62, low + 1.12, .56, .04, 'eye', ao=.12)
        _block(p, 0, -2.54, low + .62, low + 1.12, .045, .035, 'secondary')
        _block(p, 0, -2.54, low + .87, low + .91, .56, .035, 'secondary')
        _block(p, 0, -2.55, low + .56, low + .62, .70, .09, 'primary')
        _block(p, 0, -2.35, .42, .86, .74, .04, 'eye', ao=.12)
        for mx in (-.20, 0.0, .20):
            _block(p, mx, -2.37, .42, .86, .038, .035, 'secondary')
        _block(p, 0, -2.37, .64, .68, .74, .035, 'secondary')
        _block(p, 0, -2.38, .36, .42, .88, .09, 'primary')
        _barge(p, hw, rise, -2.62)
        _section(p, [(-hw, 0), (hw, 0), (0, rise)], 1.86, 2.0, 'skin')
        _barge(p, hw, rise, 2.18)
        chimney(p, 1.0, 1.10, .80, rise + .45)
    elif kind == 'dormer':
        # The ridge runs along X. A gabled dormer lights the front slope. Pitch 49 degrees.
        rise, z0, z1 = 2.75, -2.55, 2.20
        mid = (z0 + z1) / 2
        _x_pair(p, -2.08, 2.08, rise, z0, z1, seed=2, courses=10)
        _rafters(p, 0, rise, z0, z1, along='x', count=3, x0=-1.90, x1=1.90)
        for x in (-1.93, 1.93):
            _x_gable(p, x, rise, z0, z1)
            # Decorative gable collar beam and king post on each end gable.
            sign = -1 if x < 0 else 1
            _block(p, x + sign * .07, mid, .14, rise - .08, .04, .11, 'secondary')
            _block(p, x + sign * .07, mid, rise * .48, rise * .48 + .10, .04, 2.40, 'secondary')
        _plates(p, (.26, .22, 0))

        def slope(z):
            return T + rise * (z - z0) / (mid - z0)
        dz = -1.85
        dormer(p, -.52, dz, slope(dz) + .06, .42, 1.32)
        chimney(p, 1.48, mid, .60, rise + .62, w=.60, d=.60)
    elif kind == 'hip':
        # Front and back slopes at 46 degrees, hipped ends at 58 degrees.
        rise = 2.45
        e = [V(-2.20, T, -2.55), V(2.20, T, -2.55), V(2.20, T, 2.20), V(-2.20, T, 2.20)]
        mid = -.175
        r = [V(-.70, rise + T, mid), V(.70, rise + T, mid)]
        for outline in ([e[0], e[1], r[1], r[0]], [e[2], e[3], r[0], r[1]], [e[3], e[0], r[0]], [e[1], e[2], r[1]]):
            bed(p, outline)
        tiled(p, e[0], e[1], r[0], r[1], 10, width=.38, seed=3)
        tiled(p, e[2], e[3], r[1], r[0], 10, width=.38, seed=4)
        tiled(p, e[3], e[0], r[0], r[0], 8, width=.38, seed=5)
        tiled(p, e[1], e[2], r[1], r[1], 8, width=.38, seed=6)
        ridge_roll(p, (-.72, rise + T + .03, mid), (.72, rise + T + .03, mid))
        for corner, top in zip(e, (r[0], r[1], r[1], r[0])):
            hip_tiles(p, corner, top, count=6, region='primary')
        for x in (-.72, .72):
            p.lathe([(.05, rise + T + .06), (.07, rise + T + .18), (.018, rise + T + .42)], 4, 'primary',
                    center=(x, 0, mid), cap_start=True, cap_end=True, ao=.08)
        tails(p, V(-1.85, 0, -2.55), V(1.85, 0, -2.55), V(0, 0, 1), 7)
        tails(p, V(-1.85, 0, 2.20), V(1.85, 0, 2.20), V(0, 0, -1), 7, out=.03)
        tails(p, V(-2.20, 0, -1.95), V(-2.20, 0, 1.65), V(1, 0, 0), 5, out=.03)
        tails(p, V(2.20, 0, -1.95), V(2.20, 0, 1.65), V(-1, 0, 0), 5, out=.03)
        _plates(p, (.26, .22, .26))
        chimney(p, -.70, mid, 1.0, rise + .55, w=.46, d=.46)
        chimney(p, 1.15, 1.10, .55, rise + .10, w=.46, d=.40, pots=1)

        def slope(z):
            return T + rise * (z + 2.55) / (mid + 2.55)
        dormer(p, .35, -1.95, slope(-1.95) + .06, .38, 1.22)
    elif kind == 'stepped':
        # Crow-stepped stone gables close both ends of a Z ridge. Pitch 50 degrees.
        rise, hw = 2.55, 2.12
        _z_pair(p, hw, rise, -2.0, 2.0, seed=7, courses=10)
        _plates(p, (0, 0, .22))
        for z in (-2.10, 2.10):
            _section(p, [(-2.06, 0), (2.06, 0), (0, rise + .06)], z - .16, z + .16, 'skin')
            # Dressed corner kneelers at the eave feet of each crow-stepped gable.
            for side in (-1, 1):
                _block(p, side * 2.10, z, 0, .36, .32, .42, 'hair', ao=-.04)
            for k in range(4):
                x = 1.84 - k * .44
                y = T + rise * (1 - (x - .22) / hw) + .22
                for side in (-1, 1):
                    _block(p, side * x, z, y - .76, y, .46, .34, 'skin', ao=.03 * k, cap_start=False)
                    _block(p, side * x, z, y, y + .08, .52, .42, 'hair', bevel=.012, cap_start=False, ao=.06)
            _block(p, 0, z, rise - .40, rise + .72, .46, .34, 'skin', cap_start=False)
            _block(p, 0, z, rise + .72, rise + .82, .56, .44, 'hair', bevel=.014, ao=.08)
            # Recessed string course across the stone gable face.
            sign = -1 if z < 0 else 1
            _block(p, 0, z + sign * .17, 1.25, 1.34, 2.60, .05, 'hair', ao=.04)
        # Sculpted stone finial obelisk on the front crow-step peak.
        p.lathe([(.10, rise + .82), (.07, rise + .96), (.09, rise + 1.04), (.02, rise + 1.32)], 4, 'primary',
                center=(0, 0, -2.10), cap_start=True, cap_end=True, ao=.08)
        chimney(p, 0, 2.10, rise + .82, rise + .96, w=.46, d=.36, pots=1)
        # Stone-framed leaded attic lancet and oculus on the front gable.
        _block(p, 0, -2.27, .50, 1.20, .44, .06, 'hair', ao=.04)
        _block(p, 0, -2.29, .56, 1.14, .30, .04, 'eye', ao=.12)
        _block(p, 0, -2.305, .56, 1.14, .04, .03, 'secondary')
        _block(p, 0, -2.305, .83, .87, .30, .03, 'secondary')
        _block(p, 0, -2.31, .48, .56, .52, .10, 'primary')
        _block(p, 0, -2.27, 1.52, 2.00, .36, .06, 'hair', ao=.04)
        _block(p, 0, -2.29, 1.57, 1.95, .24, .04, 'eye', ao=.12)
        _block(p, 0, -2.305, 1.57, 1.95, .035, .03, 'secondary')
    elif kind == 'step_ridge':
        # A tall wing meets a lower wing. Its gable shows above the low ridge.
        z0, z1 = -2.55, 2.20
        mid = (z0 + z1) / 2
        _x_pair(p, -2.08, .26, 2.70, z0, z1, seed=8, courses=10)
        _x_pair(p, .14, 2.08, 1.95, z0, z1, seed=9, courses=8)
        _rafters(p, 0, 2.70, z0, z1, along='x', count=2, x0=-1.90, x1=.10)
        _x_gable(p, -2.01, 2.70, z0, z1)
        _x_gable(p, .19, 2.70, z0, z1)
        _x_gable(p, 2.01, 1.95, z0, z1)
        for x, top_h in ((-2.01, 2.70), (2.01, 1.95)):
            sign = -1 if x < 0 else 1
            _block(p, x + sign * .07, mid, .14, top_h - .08, .04, .11, 'secondary')
            _block(p, x + sign * .07, mid, top_h * .46, top_h * .46 + .10, .04, 2.30, 'secondary')
        # Leaded gable light with stone sill and timber hood on the stepped upper gable.
        _block(p, .28, mid, 2.08, 2.52, .04, .38, 'eye', ao=.12)
        _block(p, .295, mid, 2.08, 2.52, .03, .04, 'secondary')
        _block(p, .295, mid, 2.28, 2.32, .03, .38, 'secondary')
        _block(p, .30, mid, 2.02, 2.08, .09, .48, 'primary')
        _block(p, .30, mid, 2.52, 2.58, .09, .46, 'secondary')
        _plates(p, (.28, .24, 0))
        chimney(p, .42, 1.05, .70, 3.12, w=.48, d=.48)


# ---- steep 4x4 bay roofs (country & terrace houses) -----------------------------------

def _steep_bay(p, kind):
    """A steep 48-degree tiled hip roof for a 4 x 4 bay, with dense lapped courses, hip tiles, carved rafter tails and corbelled stack."""
    rise = 2.45
    e = [V(-2.30, T, -2.30), V(2.30, T, -2.30), V(2.30, T, 2.30), V(-2.30, T, 2.30)]
    r = [V(-.72, rise + T, 0), V(.72, rise + T, 0)]
    for outline in ([e[0], e[1], r[1], r[0]], [e[2], e[3], r[0], r[1]], [e[3], e[0], r[0]], [e[1], e[2], r[1]]):
        bed(p, outline)
    w_tile = .34 if kind == 'shingle' else .38
    courses_main = 10 if kind == 'shingle' else 9
    courses_end = 8 if kind == 'shingle' else 7
    tiled(p, e[0], e[1], r[0], r[1], courses_main, width=w_tile, seed=11)
    tiled(p, e[2], e[3], r[1], r[0], courses_main, width=w_tile, seed=12)
    tiled(p, e[3], e[0], r[0], r[0], courses_end, width=w_tile, seed=13)
    tiled(p, e[1], e[2], r[1], r[1], courses_end, width=w_tile, seed=14)
    ridge_roll(p, (-.76, rise + T + .03, 0), (.76, rise + T + .03, 0), crest=kind != 'shingle')
    for corner, top in zip(e, (r[0], r[1], r[1], r[0])):
        hip_tiles(p, corner, top, count=6, region='primary' if kind == 'tile' else 'secondary')
    tails(p, V(-1.90, 0, -2.30), V(1.90, 0, -2.30), V(0, 0, 1), 7)
    tails(p, V(-1.90, 0, 2.30), V(1.90, 0, 2.30), V(0, 0, -1), 7)
    tails(p, V(-2.30, 0, -1.80), V(-2.30, 0, 1.80), V(1, 0, 0), 5, out=.03)
    tails(p, V(2.30, 0, -1.80), V(2.30, 0, 1.80), V(-1, 0, 0), 5, out=.03)
    for z in (-.35, .35):
        _block(p, 0, z, 0, .14, 4.66, .14, 'secondary', cap_start=False)
    chimney(p, -.48, 0, 1.45, rise + .62, w=.50, d=.46, pots=2 if kind != 'shingle' else 1)
    if kind == 'slate':
        for x in (-.76, .76):
            p.lathe([(.065, rise + T + .04), (.095, rise + T + .18), (.055, rise + T + .30), (.018, rise + T + .52)],
                    6, 'primary', center=(x, 0, 0), cap_start=True, cap_end=True, ao=.08)
    elif kind == 'tile':
        for x in (-.76, .76):
            p.lathe([(.07, rise + T + .04), (.10, rise + T + .16), (.045, rise + T + .30), (.018, rise + T + .54)],
                    6, 'primary', center=(x, 0, 0), cap_start=True, cap_end=True, ao=.08)
    else:
        for x in (-.76, .76):
            p.lathe([(.055, rise + T + .04), (.075, rise + T + .16), (.02, rise + T + .38)],
                    5, 'secondary', center=(x, 0, 0), cap_start=True, cap_end=True, ao=.06)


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
