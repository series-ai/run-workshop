"""Shared soft-form helpers for the Space, School, and Royal Court props.

Each helper builds a faceted form with enough sections to read as round or padded.
The build-time AO bake darkens each recess and lightens each convex edge, so the
helpers model real frames, rims, and seams.
"""

from __future__ import annotations

import math
from mathutils import Matrix, Vector

import polykit as pk
from polykit import V, X, Y, Z


def aim(center, normal, spin=0.0):
    """Return a matrix that puts local +Y on `normal` at `center`."""
    quat = Vector(normal).normalized().to_track_quat('Y', 'Z')
    return Matrix.Translation(Vector(center)) @ quat.to_matrix().to_4x4() @ Matrix.Rotation(spin, 4, 'Y')


def orb_profile(rx, ry, *, stacks=5, pole=0.36, y=0.0):
    """Lathe profile of a spheroid with flat pole caps. `pole` is the cap radius as a part of `rx`."""
    lat = math.asin(pole)
    span = math.pi - 2.0 * lat
    rows = []
    for k in range(stacks + 1):
        angle = -math.pi / 2.0 + lat + span * k / stacks
        rows.append((rx * math.cos(angle), y + ry * math.sin(angle)))
    return rows


def orb(p, center, rx, ry, n, region, *, rz=None, stacks=5, pole=0.36, **options):
    """A faceted spheroid on the Y axis with `stacks` latitude bands."""
    cx, cy, cz = center
    options.setdefault('cap_start', True)
    options.setdefault('cap_end', True)
    return p.lathe(orb_profile(rx, ry, stacks=stacks, pole=pole, y=cy), n, region, center=(cx, 0.0, cz),
                   scale_z=(rz if rz is not None else rx) / rx, **options)


def pillow(p, center, size, region, *, soft=None, corner=None, right=X, up=Y, taper=1.0, **options):
    """A padded block: a double chamfer on the two end edges and cut side corners."""
    sx, sy, sz = size
    soft = min(sx, sy, sz) * 0.22 if soft is None else soft
    corner = soft if corner is None else corner
    corner = max(min(corner, (min(sx, sz) / 2.0 - soft) * 0.92), soft * 0.5)
    right_axis, up_axis, forward = pk.frame_from(Vector(right).cross(Vector(up)), Vector(up))
    middle = Vector(center)
    half = sy / 2.0
    rows = [(-half, soft), (-half + soft * 0.34, soft * 0.30), (-half + soft, 0.0),
            (half - soft, 0.0), (half - soft * 0.34, soft * 0.30), (half, soft)]
    rings = []
    for height, inset in rows:
        scale = 1.0 + (taper - 1.0) * (height + half) / sy
        rings.append(pk.rect_ring(middle + up_axis * height, right_axis, forward,
                                  sx / 2.0 * scale - inset, sz / 2.0 * scale - inset, max(corner - inset * 0.4, 0.0)))
    options.setdefault('cap_start', True)
    options.setdefault('cap_end', True)
    return p.loft(rings, region, **options)


def porthole(p, center, normal, radius, *, frame='metal', glass='eye', depth=0.06, sink=None, n=8, spin=0.0, ao=0.0,
             glass_ao=0.2):
    """A round window: a raised frame ring with the glass set back inside it. `sink` buries the frame skirt."""
    sink = depth * 0.3 if sink is None else sink
    with p.placed(aim(center, normal, spin)):
        p.lathe([(radius * 1.28, -sink), (radius * 1.22, depth), (radius * 0.98, depth),
                 (radius * 0.88, depth * 0.30), (radius * 0.46, depth * 0.44)], n, frame,
                band_regions=[frame, frame, frame, glass], band_ao=[ao, ao + 0.06, ao - 0.08, glass_ao], cap_end=True)


def crater(p, center, normal, radius, *, rim='skin', floor='secondary', height=0.09, sink=None, n=8, ao=0.0):
    """An impact crater: a raised rim that slopes in to a dark floor. `sink` buries the rim skirt."""
    sink = height * 0.12 if sink is None else sink
    with p.placed(aim(center, normal)):
        p.lathe([(radius * 1.42, -sink), (radius * 1.0, height), (radius * 0.84, height),
                 (radius * 0.62, height * 0.25)], n, rim,
                band_regions=[rim, rim, floor], band_ao=[ao, ao + 0.06, ao - 0.10], cap_end=True)


def torus(p, center, normal, radius, tube, n, region, *, flat=1.0, **options):
    """A closed ring with a diamond section around `normal`."""
    profile = [(radius - tube, 0.0), (radius, -tube * flat), (radius + tube, 0.0), (radius, tube * flat),
               (radius - tube, 0.0)]
    with p.placed(aim(center, normal)):
        return p.lathe(profile, n, region, **options)


def sector(p, start, end, section, region, *, steps=2, center=(0.0, 0.0), **options):
    """Sweep a closed (radius, y) section around the Y axis from angle `start` to `end` (radians)."""
    cx, cz = center
    rings = []
    for k in range(steps + 1):
        angle = start + (end - start) * k / steps
        ca, sa = math.cos(angle), math.sin(angle)
        rings.append([V(cx + radius * ca, height, cz + radius * sa) for radius, height in section])
    options.setdefault('cap_start', True)
    options.setdefault('cap_end', True)
    return p.loft(rings, region, **options)


def meridian_ribs(p, profile, angles, region, *, width=0.05, lift=0.02, center=(0.0, 0.0), **options):
    """Square ribs that follow a lathe profile at the given angles (radians from +X toward +Z)."""
    cx, cz = center
    for angle in angles:
        ca, sa = math.cos(angle), math.sin(angle)
        path = [V(cx + (radius + lift) * ca, height, cz + (radius + lift) * sa) for radius, height in profile]
        p.tube(path, [width] * len(path), 4, region, up=V(-sa, 0.0, ca), phase=math.pi / 4, **options)


def surface_point(row_a, row_b, t, angle, n):
    """Return (point, normal) on a lathe facet between two profile rows at `angle` (a facet centre)."""
    (r0, y0), (r1, y1) = row_a, row_b
    inner = math.cos(math.pi / n)
    radius = (r0 + (r1 - r0) * t) * inner
    height = y0 + (y1 - y0) * t
    ca, sa = math.cos(angle), math.sin(angle)
    slope = Vector((y1 - y0, (r0 - r1) * inner)).normalized()
    return V(radius * ca, height, radius * sa), V(slope.x * ca, slope.y, slope.x * sa)


def puffy_slab(p, outline, half, region, *, normal=Z, shrink=0.8, edge=0.45, **options):
    """A plump plate: the full outline in the middle and a smaller face on each side."""
    outline = [Vector(point) for point in outline]
    middle = pk.centroid(outline)
    direction = Vector(normal).normalized()
    small = [middle + (point - middle) * shrink for point in outline]
    rings = [[point - direction * half for point in small], [point - direction * half * edge for point in outline],
             [point + direction * half * edge for point in outline], [point + direction * half for point in small]]
    return p.loft(rings, region, cap_start=True, cap_end=True, **options)


def crystal(p, base, tip, radius, region, *, n=5, shaft=0.66, flare=1.18, **options):
    """A faceted crystal: a shaft that gets wider, then a point."""
    base, tip = Vector(base), Vector(tip)
    axis = (tip - base).normalized()
    hint = Z if abs(axis.z) < 0.8 else X
    right, upward, _ = pk.frame_from(axis, hint)
    shoulder = base + (tip - base) * shaft
    rings = [pk.ring(base, right, upward, radius, radius, n), pk.ring(shoulder, right, upward, radius * flare, radius * flare, n)]
    return p.loft(rings, region, tip_end=tip, **options)


def decal(p, center, normal, up, width, height, region, *, ao=0.0, lift=0.008):
    """A flat mark (two triangles) just above a surface. Use it for labels, slots, and chalk lines."""
    right, upward, direction = pk.frame_from(Vector(normal), Vector(up))
    middle = Vector(center) + direction * lift
    ids = [p.vert(middle + right * (sx * width / 2.0) + upward * (sy * height / 2.0))
           for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    toward = p._matrix.to_3x3() @ direction if p._matrix is not None else direction
    p.face(ids, region, ao=ao, toward=toward)


def stroke(p, start, end, normal, width, region, *, ao=0.0, lift=0.008):
    """A flat line mark from `start` to `end` on a surface with the given `normal`."""
    start, end = Vector(start), Vector(end)
    along = end - start
    side = Vector(normal).cross(along).normalized()
    decal(p, (start + end) / 2.0, normal, side, along.length, width, region, ao=ao, lift=lift)
