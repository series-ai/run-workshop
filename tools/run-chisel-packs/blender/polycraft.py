"""Reusable Synty-grade pure-code-gen sculpting primitives for RUN Chisel packs.

Promoted from our Monsters Ash King's Colonnade and Medieval Harrowgate visual-parity proofs so
every pack (Medieval, WW2, Sim, Cyberpunk, Monsters, and new themes) builds chiseled faceted
silhouettes, 3D geometric reliefs, overlapping scale/shingle courses, organic cut-gem foliage,
stratified rocky crags, sagging catenary cables/pennants, and angular low-poly flames instead
of stacked boxes or flat pancake discs.
"""

import math
from mathutils import Vector

Y = Vector((0.0, 1.0, 0.0))
Z = Vector((0.0, 0.0, 1.0))


def V(x, y, z):
    return Vector((x, y, z))


def _rnd(k):
    v = math.sin(k * 12.9898 + 78.233) * 43758.5453
    return v - math.floor(v)


def _jit(k, amount):
    return (_rnd(k) * 2.0 - 1.0) * amount


def _toward(p, direction):
    direction = Vector(direction)
    return p._matrix.to_3x3() @ direction if p._matrix is not None else direction


def fretwork_band(p, center, normal, up, width, height, depth=.035, cells=3, region='accent', inner='secondary'):
    """3D carved geometric Greek-key / stepped-frame relief strip facing `normal`.

    Use on armor pauldrons, architectural entablatures, temple friezes, and cornice bands so
    build-time BVH crevice AO + dihedral edge-wear curvature catch crisp light/shadow relief.
    """
    n = Vector(normal).normalized()
    u = Vector(up).normalized()
    r = u.cross(n).normalized()
    u = n.cross(r).normalized()
    c = Vector(center)
    p.plate(c, n, u, width, height, depth * .35, inner, shrink=.98)
    for sy in (-1, 1):
        p.plate(c + u * (sy * height * .42) + n * (depth * .35), n, u, width, height * .16, depth * .65, region, shrink=.96)
    cw = width / max(1, cells)
    for k in range(cells):
        x0 = -width * .5 + (k + .5) * cw
        cc = c + r * x0 + n * (depth * .35)
        p.plate(cc - r * (cw * .26), n, u, cw * .18, height * .64, depth * .65, region, shrink=.94)
        p.plate(cc + u * (height * .18), n, u, cw * .56, height * .18, depth * .65, region, shrink=.94)
        p.plate(cc + r * (cw * .22) - u * (height * .10), n, u, cw * .22, height * .44, depth * .65, region, shrink=.94)


def scale_mail_patch(p, origin, right, down, normal, cols, rows, sw, sh, depth=.026, region='metal', alt='skin'):
    """Overlapping beveled shingle/scale-mail plates arranged in staggered courses.

    Tilts each plate slightly downward so overhead light catches the top bevel while build-time
    BVH AO darkens the shadow tuck underneath every row.
    """
    r = Vector(right).normalized()
    d = Vector(down).normalized()
    n = Vector(normal).normalized()
    o = Vector(origin)
    for row in range(rows):
        off = (sw * .45) if (row % 2 == 1) else 0.0
        for col in range(cols):
            px = (col - (cols - 1) * .5) * sw + off * (1 if col < cols - 1 else -1)
            py = row * sh * .84
            sn = (n - d * .16).normalized()
            c = o + r * px + d * py + n * (depth * .45)
            p.plate(c, sn, -d, sw * .86, sh * .92, depth, region if (row + col) % 2 == 0 else alt, shrink=.76)


def faceted_arch_shell(p, cx, cz, stations, *, mirror_x=1, region='skin', band_regions=None, band_ao=None,
                       cap_start=False, cap_end=True):
    """Multi-ring chamfered polygonal lofted shell (for arched pauldrons, domes, helms & hoods).

    `stations` is a sequence of `(y, rx, rz, ox)` tuples. Automatically flips ring winding when
    `mirror_x < 0` so left/right mirrored shells always emit outward-facing normals.
    """
    s = 1 if mirror_x >= 0 else -1
    rings = []
    for y, rx, rz, ox in stations:
        ring = [
            V(cx + ox + s * rx, y, cz - rz * .62),
            V(cx + ox + s * rx * 1.06, y, cz),
            V(cx + ox + s * rx, y, cz + rz * .62),
            V(cx + ox - s * rx * .45, y, cz + rz * .88),
            V(cx + ox - s * rx * .85, y, cz),
            V(cx + ox - s * rx * .45, y, cz - rz * .88),
        ]
        rings.append(ring[::-1] if s < 0 else ring)
    p.loft(rings, region, cap_start=cap_start, cap_end=cap_end, band_regions=band_regions, band_ao=band_ao)


def jagged_flame_spire(p, base_y, blades, *, region='eye'):
    """Multi-blade spiraling angular low-poly flame spire (replaces smooth cone flames).

    `blades` is a sequence of `(dx, dz, height, radius, lean_x, lean_z)` tuples.
    """
    for k, (dx, dz, h, r, lx, lz) in enumerate(blades):
        p.tube(
            [
                V(dx, base_y, dz),
                V(dx + lx * .35, base_y + h * .34, dz + lz * .35),
                V(dx + lx * .80, base_y + h * .70, dz + lz * .80),
            ],
            [r, r * .76, r * .34],
            4,
            region,
            up=Z,
            phase=k * .55,
            tip_end=V(dx + lx * 1.15, base_y + h, dz + lz * 1.15),
        )


def geometric_emblem(p, x, y, z, size, region='accent', inner='secondary'):
    """Chiseled geometric concentric diamond-and-chevron heraldic relief facing +Z."""
    tw = _toward(p, Z)
    for pts, reg, ao, dz in (
        ([(0, .62), (.46, 0), (0, -.62), (-.46, 0)], region, 0.0, 0.0),
        ([(0, .44), (.32, 0), (0, -.44), (-.32, 0)], inner, -.22, .005),
        ([(0, .24), (.18, 0), (0, -.24), (-.18, 0)], region, .06, .010),
    ):
        ids = [p.vert(V(x + px * size, y + py * size, z + dz)) for px, py in pts]
        p.face(ids, reg, ao=ao, toward=tw)
    for sy in (-1, 1):
        pts = [
            V(x - .28 * size, y + sy * .68 * size, z + .004),
            V(x + .28 * size, y + sy * .68 * size, z + .004),
            V(x + .22 * size, y + sy * .78 * size, z + .004),
            V(x - .22 * size, y + sy * .78 * size, z + .004),
        ]
        p.face([p.vert(pt) for pt in pts], region, ao=.04, toward=tw)


def faceted_foliage_cluster(p, lobes, *, region='hair', crown_region=None, under_region=None,
                            seed=1, n=7, jitter=0.22):
    """Asymmetric multi-lobe cut-gem polyhedral foliage canopy with whole-tree vertical AO.

    `lobes` is a sequence of `(x, y, z, radius)` or `(x, y, z, radius, squash)` tuples.
    Unlike per-lobe striped bands (which read as stacked horizontal "pancakes"), this shades
    across the unified canopy height so faceted leaf clusters read like sculpted Synty crowns.
    """
    if not lobes:
        return
    parsed = [(t[0], t[1], t[2], t[3], t[4] if len(t) > 4 else 0.88) for t in lobes]
    y_min = min(y - r * sq for _, y, _, r, sq in parsed)
    y_max = max(y + r * sq for _, y, _, r, sq in parsed)
    span = max(0.25, y_max - y_min)
    rows = ((-0.62, 0.56), (-0.16, 0.98), (0.30, 0.90), (0.68, 0.48))
    for k, (cx, cy, cz, r, sq) in enumerate(parsed):
        t_h = max(0.0, min(1.0, (cy - y_min) / span))
        s = seed + k * 3.7
        rings = []
        for j, (fy, fr) in enumerate(rows):
            ring = []
            for i in range(n):
                a = (i + 0.5 * (j % 2)) * math.tau / n + s * 0.7
                kk = s * 37.0 + j * 7.3 + i * 1.9
                rr = r * fr * (1.0 + _jit(kk, jitter))
                yy = cy + r * sq * (fy + _jit(kk + 101.0, 0.11))
                ring.append(V(cx + rr * math.cos(a), yy, cz + rr * math.sin(a)))
            rings.append(ring)
        low_reg = under_region if (under_region and t_h < 0.28) else region
        top_reg = crown_region if (crown_region and t_h > 0.72) else region
        base_ao = -0.11 + 0.17 * t_h
        p.loft(
            rings,
            region,
            band_regions=[low_reg, region, top_reg],
            band_ao=[base_ao - 0.05, base_ao, base_ao + 0.05],
            tip_start=V(cx + _jit(s + 3.0, r * 0.14), cy - r * sq * 0.78, cz + _jit(s + 4.0, r * 0.14)),
            tip_end=V(cx + _jit(s + 5.0, r * 0.18), cy + r * sq * (0.90 + _jit(s + 9.0, 0.08)), cz + _jit(s + 7.0, r * 0.18)),
        )


def stratified_rock_cluster(p, boulders, *, region='skin', shade_region='primary', moss_region='hair',
                            seed=1, n=6):
    """Angular stratified boulders and rocky crags with fractured facets and optional mossy caps.

    `boulders` is a sequence of `(x, y, z, radius, squash, mossy)` tuples (with `y=0` grounded).
    """
    rows = ((-0.52, 0.86), (-0.04, 1.02), (0.42, 0.78), (0.72, 0.42))
    for k, b in enumerate(boulders):
        cx, by, cz, r = b[0], b[1], b[2], b[3]
        sq = b[4] if len(b) > 4 else 0.72
        mossy = b[5] if len(b) > 5 else True
        s = seed + k * 4.3
        cy = by + r * sq * 0.46
        rings = []
        for j, (fy, fr) in enumerate(rows):
            ring = []
            for i in range(n):
                a = (i + 0.45 * (j % 2)) * math.tau / n + s * 0.65
                kk = s * 41.0 + j * 9.7 + i * 2.3
                rr = r * fr * (1.0 + _jit(kk, 0.30))
                yy = cy + r * sq * (fy + _jit(kk + 53.0, 0.10))
                if j == 0 and by <= 0.01:
                    yy = by
                ring.append(V(cx + rr * math.cos(a), yy, cz + rr * math.sin(a)))
            rings.append(ring)
        top_reg = moss_region if mossy else region
        p.loft(
            rings,
            shade_region,
            band_regions=[shade_region, region, top_reg],
            band_ao=[-0.10, 0.01, 0.07],
            cap_start=by <= 0.01,
            tip_start=None if by <= 0.01 else V(cx, by - r * sq * 0.15, cz),
            tip_end=V(cx + _jit(s + 2.0, r * 0.22), cy + r * sq * 0.88, cz + _jit(s + 6.0, r * 0.22)),
        )


def catenary_strand(p, start, end, sag, radius=0.018, segments=8, region='secondary', pennants=None):
    """True parabolic sag-curve rope, cable, chain, or festive pennant bunting between `start` and `end`.

    Pass `pennants={'count': 7, 'width': 0.24, 'drop': 0.34, 'regions': ('accent', 'skin')}` to hang
    double-sided triangular festival pennants along the arc.
    """
    a, b = Vector(start), Vector(end)
    span_vec = b - a
    pts = []
    for k in range(segments + 1):
        t = k / max(1, segments)
        drop = 4.0 * sag * t * (1.0 - t)
        pts.append(a.lerp(b, t) - V(0.0, drop, 0.0))
    p.tube(pts, [radius] * len(pts), 4, region, up=Y, cap_start=True, cap_end=True)
    if not pennants:
        return
    count = int(pennants.get('count', 7))
    w = float(pennants.get('width', 0.24))
    drop_h = float(pennants.get('drop', 0.34))
    regs = tuple(pennants.get('regions', ('accent', 'skin')))
    horiz = V(span_vec.x, 0.0, span_vec.z)
    if horiz.length < 1e-4:
        return
    tang = horiz.normalized()
    normal = tang.cross(Y).normalized()
    for i in range(count):
        t = (i + 0.5) / count
        t0 = max(0.02, t - (w * 0.5) / max(0.5, span_vec.length))
        t1 = min(0.98, t + (w * 0.5) / max(0.5, span_vec.length))
        p0 = a.lerp(b, t0) - V(0.0, 4.0 * sag * t0 * (1.0 - t0), 0.0)
        p1 = a.lerp(b, t1) - V(0.0, 4.0 * sag * t1 * (1.0 - t1), 0.0)
        mid = a.lerp(b, t) - V(0.0, 4.0 * sag * t * (1.0 - t) + drop_h, 0.0)
        flutter = normal * (0.04 * (1 if i % 2 == 0 else -1))
        tip = mid + flutter
        reg = regs[i % len(regs)]
        p.face([p.vert(p0), p.vert(p1), p.vert(tip)], reg, ao=0.04, toward=_toward(p, normal))
        p.face([p.vert(p1), p.vert(p0), p.vert(tip)], reg, ao=-0.04, toward=_toward(p, -normal))


def shingled_roof_slope(p, origin, across, down, normal, cols, rows, *,
                        region='eye', alt_region='secondary', depth=0.032, seed=1):
    """Staggered beveled roof shingle / clay tile courses across a pitched roof plane.

    `origin` is the top-center of the slope; `across` spans its full width, `down` spans eave drop.
    """
    o = Vector(origin)
    ac = Vector(across)
    dn = Vector(down)
    n = Vector(normal).normalized()
    w_tot = ac.length
    h_tot = dn.length
    if w_tot < 1e-4 or h_tot < 1e-4:
        return
    r_dir = ac.normalized()
    d_dir = dn.normalized()
    cw = w_tot / max(1, cols)
    ch = h_tot / max(1, rows)
    for row in range(rows):
        off = 0.5 if (row % 2 == 1) else 0.0
        for col in range(cols):
            u = ((col + 0.5 + off * 0.42) / cols) - 0.5
            if abs(u) > 0.49:
                u = max(-0.46, min(0.46, u))
            v = (row + 0.5) / rows
            kk = seed * 31.0 + row * 11.0 + col * 3.7
            lift = depth * (0.45 + 0.25 * _rnd(kk))
            c = o + r_dir * (u * w_tot) + d_dir * (v * h_tot) + n * lift
            sn = (n - d_dir * 0.14).normalized()
            reg = alt_region if ((row + col * 3 + seed) % 5 == 0) else region
            p.plate(c, sn, -d_dir, cw * 0.90, ch * 0.96, depth, reg, shrink=0.80, ao=_jit(kk + 7.0, 0.06))
