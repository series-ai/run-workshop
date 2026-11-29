"""Separate coplanar faces in Sim props. Units are metres.

A builder often lays a detail face on the same plane as the face below it, for example a
sign plate on a truck panel or a band on a wall. The depth buffer cannot sort two faces on
one plane, so the colors flicker (z-fighting). This pass finds each pair of faces that face
the same way, lie within SEPARATION of one plane, and overlap. Faces of one region still
flicker there, because the baked shade follows the height of each face. It moves the earlier
face back behind the later face, so the detail that the builder added last stays in front. The moved face gets its own copies of its vertices, so the
neighbouring faces keep their shape. A face never moves out past its old plane, so the
prop bounds and the export pivot do not change.

Faces that point down at the base of the prop rest on the ground. Nobody sees them, so
the pass leaves them as they are.
"""

import functools

import numpy as np

from mathutils import Vector

from polykit import polygon_normal

# 3 mm keeps two faces apart in the route camera (near plane 0.04 m) out past 30 m.
SEPARATION = 0.003
MIN_OVERLAP = 1e-4
_SAME_FACING = 0.9995


def _clip(subject, a, b):
    """Keep the part of `subject` on the left of the edge a -> b (2D points)."""
    def side(p):
        return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])

    out = []
    for index, current in enumerate(subject):
        previous = subject[index - 1]
        sc, sp = side(current), side(previous)
        if sc >= 0:
            if sp < 0:
                t = sp / (sp - sc)
                out.append((previous[0] + (current[0] - previous[0]) * t, previous[1] + (current[1] - previous[1]) * t))
            out.append(current)
        elif sp >= 0:
            t = sp / (sp - sc)
            out.append((previous[0] + (current[0] - previous[0]) * t, previous[1] + (current[1] - previous[1]) * t))
    return out


def _area(poly):
    total = 0.0
    for index, (x1, y1) in enumerate(poly):
        x0, y0 = poly[index - 1]
        total += x0 * y1 - x1 * y0
    return total / 2


def _overlap(first, second):
    """The area that two convex 2D polygons share."""
    clipper = first if _area(first) > 0 else first[::-1]
    poly = list(second) if _area(second) > 0 else list(second[::-1])
    for index in range(len(clipper)):
        poly = _clip(poly, clipper[index - 1], clipper[index])
        if len(poly) < 3:
            return 0.0
    return abs(_area(poly))


def _planes(part):
    planes = []
    base = min(point.y for point in part.pos) if part.pos else 0.0
    for ids, *_ in part.faces:
        points = [part.pos[index] for index in ids]
        normal = polygon_normal(points)
        if normal.length < 1e-9:
            planes.append(None)
            continue
        normal = normal.normalized()
        if normal.y < -0.9 and max(point.y for point in points) < base + 0.005:
            planes.append(None)
            continue
        planes.append((normal, normal.dot(points[0])))
    return planes


def _basis(normal):
    helper = Vector((0.0, 1.0, 0.0)) if abs(normal.y) < 0.9 else Vector((1.0, 0.0, 0.0))
    u = normal.cross(helper).normalized()
    return u, normal.cross(u)


def _push_back(part, face_index, normal, depth):
    """Move one face `depth` metres against its normal, on its own vertex copies."""
    ids, region, ao, group, tag = part.faces[face_index]
    copies = []
    for index in ids:
        part.pos.append(part.pos[index] - normal * depth)
        part.ref.append(part.ref[index])
        part.vskin.append(part.vskin[index])
        copies.append(len(part.pos) - 1)
    part.faces[face_index] = (tuple(copies), region, ao, group, tag)


def separate_coplanar(part, separation=SEPARATION, window=0.05):
    """Return the number of faces that the pass moved.

    Faces are settled from the last one back to the first. A face moves behind every later
    face that overlaps it and lies within `separation` of its plane, after that later face
    has itself moved. So a stack of three or more faces on one plane steps back in order.
    """
    planes = _planes(part)
    live = [index for index, plane in enumerate(planes) if plane is not None]
    later = {}
    if live:
        normals = np.array([tuple(planes[index][0]) for index in live])
        offsets = np.array([planes[index][1] for index in live])
        near = (normals @ normals.T > _SAME_FACING) & (np.abs(offsets[:, None] - offsets[None, :]) < window)
        for a, b in zip(*np.nonzero(np.triu(near, 1))):
            early, late = sorted((live[a], live[b]))
            u, v = _basis(planes[late][0])
            flat_early = [(p.dot(u), p.dot(v)) for p in (part.pos[i] for i in part.faces[early][0])]
            flat_late = [(p.dot(u), p.dot(v)) for p in (part.pos[i] for i in part.faces[late][0])]
            if _overlap(flat_late, flat_early) >= MIN_OVERLAP:
                later.setdefault(early, []).append(late)
    target = {index: plane[1] for index, plane in enumerate(planes) if plane is not None}
    for early in sorted(later, reverse=True):
        changed = True
        while changed:
            changed = False
            for late in later[early]:
                if abs(target[early] - target[late]) < separation - 1e-9:
                    target[early] = target[late] - separation
                    changed = True
    moved = 0
    for index in sorted(later):
        depth = planes[index][1] - target[index]
        if depth > 1e-9:
            _push_back(part, index, planes[index][0], depth)
            moved += 1
    return moved


def separated(builder):
    """Wrap a Sim prop builder so its coplanar faces are pulled apart after it runs."""
    @functools.wraps(builder)
    def build(part):
        result = builder(part)
        separate_coplanar(part)
        return result
    return build
