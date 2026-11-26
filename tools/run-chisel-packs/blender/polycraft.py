"""Reusable Synty-grade pure-code-gen sculpting primitives for RUN Chisel packs.

Promoted from our Monsters Ash King's Colonnade visual-parity proof so every pack (Medieval, WW2,
Sim, Cyberpunk, Monsters, and new themes) builds chiseled faceted silhouettes, 3D geometric
reliefs, overlapping scale/tile courses, and angular low-poly flames instead of stacked boxes.
"""

import math
from mathutils import Vector

Y = Vector((0.0, 1.0, 0.0))
Z = Vector((0.0, 0.0, 1.0))


def V(x, y, z):
    return Vector((x, y, z))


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
