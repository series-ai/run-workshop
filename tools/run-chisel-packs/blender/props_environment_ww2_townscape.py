"""Original WW2 townscape for run-chisel-ww2 in glTF metres: tall townhouses, facade trim, street damage,
debris, trees, backdrops and military signage.

The build centres each prop on its X and Z bounds and puts its lowest point at Y = 0.

Townhouse bodies fill a 6 x 4 m lot like the town bodies. Party walls meet at X = +/-3. The front wall
outer face is Z = 1.95 and faces +Z. Storeys are 2.7 m high above a 0.10 m floor slab. Fit a roof at
Y = 8.2 (three storeys) or Y = 10.9 (four storeys).
Facade trim props stand on the same lot. Their back plane is Z = 1.95. They have no faces on that plane.
Street damage props lie on a cobbled street surface (Y = .24 of the street tile). Put them at Y = .24.
Trees and backdrops stand on their own ground at Y = 0. Backdrops face +Z.
Signs face +Z.
"""

from math import atan2, cos, pi, sin, sqrt

from mathutils import Matrix
from polykit import V, X, Y, Z, faceted_foliage_cluster
from props_environment_ww2 import block, entry, wob
from props_environment_ww2_front import jitter, rod

STOREY = 2.7
SLAB = 0.10
FRONT = 1.95


def quad(p, pts, region, toward, ao=0.0):
    p.face([p.vert(v) for v in pts], region, toward=toward, ao=ao)


def proud(p, x0, x1, y0, y1, z0, z1, region, ao=0.0, sides=True, top=True, bottom=True):
    """A box that stands on a wall at Z = z0 and projects to z1. It has no face on the wall plane."""
    quad(p, [V(x0, y0, z1), V(x1, y0, z1), V(x1, y1, z1), V(x0, y1, z1)], region, Z, ao)
    if top:
        quad(p, [V(x0, y1, z0), V(x1, y1, z0), V(x1, y1, z1), V(x0, y1, z1)], region, Y, ao + 0.06)
    if bottom:
        quad(p, [V(x0, y0, z0), V(x1, y0, z0), V(x1, y0, z1), V(x0, y0, z1)], region, -Y, ao - 0.08)
    if sides:
        for x, d in ((x0, -X), (x1, X)):
            quad(p, [V(x, y0, z0), V(x, y1, z0), V(x, y1, z1), V(x, y0, z1)], region, d, ao - 0.03)


def blob(p, c, r, regions, seed, squash=0.82, n=6, ao=0.0, lean=V(0, 0, 0)):
    """An irregular faceted ball: a darker underside band and a lighter crown band."""
    rings = []
    for j, (rr, h) in enumerate(((0.78, -0.52), (1.0, 0.0), (0.7, 0.56))):
        ring = []
        for k in range(n):
            a = k * 2 * pi / n + seed * 0.9 + j * 0.45
            s = r * rr * (1 + wob(seed * 13 + j * 5 + k, 0.16))
            # Each ring point also rises or falls by up to a fifth of the radius, so the band split is ragged.
            ring.append(V(c.x + s * cos(a) + lean.x * h,
                          c.y + r * squash * h * (1 + wob(seed + k * 3, 0.12)) + r * wob(seed * 7 + j * 11 + k * 5, 0.2),
                          c.z + s * sin(a) + lean.z * h))
        rings.append(ring)
    p.loft(rings, regions[0], tip_start=V(c.x, c.y - r * squash * 0.86, c.z),
           tip_end=V(c.x + lean.x * 0.9, c.y + r * squash * 0.9, c.z + lean.z * 0.9),
           band_regions=[regions[0], regions[1]], band_ao=[ao - 0.08, ao + 0.06])


# ---- Tall townhouses ----------------------------------------------------------------------

BAYS = (-1.9, 0.0, 1.9)
PIERS = ((-3.0, -2.45), (-1.35, -0.5), (0.5, 1.35), (2.45, 3.0))


def bay_edges(i):
    return PIERS[i][1], PIERS[i + 1][0]


def townhouse_body(p, storeys, kind='house', hole=None):
    """A terrace house with deep 0.24 m masonry reveals, 6-pane casements, recessed shop/house doorways,
    and thick double-wythe shell blast holes showing splintered joists and wallpapered interiors.

    `kind` is 'house' (recessed panelled door + fanlight in middle bay) or 'shop' (recessed shopfront).
    `hole` is (storey, bay) for a shell hole through the front wall. Floors, joists and wallpaper show through it.
    """
    h = SLAB + STOREY * storeys
    zf0, zf1 = FRONT - 0.24, FRONT
    block(p, -3, 3, 0, SLAB, -2, 2, 'secondary', -0.04)
    for x0, x1 in ((-3, -2.78), (2.78, 3)):
        block(p, x0, x1, SLAB, h, -2, zf0, 'skin', -0.02)
        side = -1 if x0 < 0 else 1
        ox = -3.0 if side < 0 else 3.0
        sx0, sx1 = (ox - 0.026, ox) if side < 0 else (ox, ox + 0.026)
        sx_gl0, sx_gl1 = (ox - 0.012, ox) if side < 0 else (ox, ox + 0.012)
        # Belt courses & shuttered side windows so corner/end-of-terrace townhouses never show blank walls.
        for k in range(1, storeys):
            by = SLAB + STOREY * k
            block(p, sx0, sx1, by - 0.06, by + 0.06, -1.96, zf0 - 0.04, 'secondary', 0.04)
            wy = by + 0.86
            for wz in (-0.82, 0.62):
                block(p, sx_gl0, sx_gl1, wy, wy + 1.24, wz - 0.40, wz + 0.40, 'eye', 0.06)
                block(p, sx0, sx1, wy - 0.07, wy, wz - 0.46, wz + 0.46, 'secondary', 0.06)
                block(p, sx0, sx1, wy + 1.24, wy + 1.33, wz - 0.46, wz + 0.46, 'secondary', 0.04)
                block(p, sx0, sx1, wy, wy + 1.24, wz - 0.022, wz + 0.022, 'primary', 0.08)
                for sh_s in (-1, 1):
                    sz0 = wz + sh_s * 0.40
                    sz1 = sz0 + sh_s * 0.16
                    block(p, sx0, sx1, wy, wy + 1.24, min(sz0, sz1), max(sz0, sz1), 'primary', -0.02)
        # Weathered brick plaster-peel patch on ground-floor side wall.
        block(p, sx_gl0, sx_gl1, SLAB + 0.90, SLAB + 1.85, -0.55, 0.45, 'accent', -0.08)
        block(p, sx_gl0, sx_gl1, SLAB + 1.08, SLAB + 1.68, -0.35, 0.28, 'secondary', -0.04)
    block(p, -2.78, 2.78, SLAB, h, -2, -1.78, 'skin', -0.02)
    # Recessed back wall windows with sills, lintels and glazing bars so rear views read with architectural depth.
    for k in range(1, storeys):
        for x in (-1.55, 0.0, 1.55):
            y = SLAB + STOREY * k + 0.88
            quad(p, [V(x - 0.44, y, -2.004), V(x + 0.44, y, -2.004), V(x + 0.44, y + 1.24, -2.004),
                     V(x - 0.44, y + 1.24, -2.004)], 'eye', -Z, 0.06)
            quad(p, [V(x - 0.025, y, -2.008), V(x + 0.025, y, -2.008), V(x + 0.025, y + 1.24, -2.008),
                     V(x - 0.025, y + 1.24, -2.008)], 'primary', -Z, 0.08)
            quad(p, [V(x - 0.44, y + 0.68, -2.008), V(x + 0.44, y + 0.68, -2.008), V(x + 0.44, y + 0.74, -2.008),
                     V(x - 0.44, y + 0.74, -2.008)], 'primary', -Z, 0.08)
            block(p, x - 0.50, x + 0.50, y - 0.08, y, -2.05, -2.0, 'secondary', 0.04)
            block(p, x - 0.52, x + 0.52, y + 1.24, y + 1.36, -2.03, -2.0, 'secondary', 0.06)
    hole_box = None
    if hole:
        k, i = hole
        a, b = bay_edges(i)
        y0 = SLAB + STOREY * k
        hole_box = (a - 0.55, b + 0.5, y0 - 0.35, y0 + 2.35)
    for x0, x1 in PIERS:
        if hole_box and x0 < hole_box[1] and x1 > hole_box[0]:
            block(p, x0, x1, SLAB, hole_box[2], zf0, zf1, 'skin')
            block(p, x0, x1, hole_box[3], h, zf0, zf1, 'skin')
            continue
        block(p, x0, x1, SLAB, h, zf0, zf1, 'skin')
    for k in range(storeys):
        y0 = SLAB + STOREY * k
        for i in range(3):
            a, b = bay_edges(i)
            if k == 0 and kind == 'shop':
                sill, head = (0.0, 2.48) if i == 1 else (0.58, 2.48)
            elif k == 0 and i == 1:
                sill, head = 0.0, 2.36
            elif k == 0:
                sill, head = 0.88, 2.32
            else:
                sill, head = 0.84, 2.26
            top = y0 + STOREY if k < storeys - 1 else h
            spans = []
            if sill > 0:
                spans.append((y0 if k else SLAB, y0 + sill))
            spans.append((y0 + head, top))
            for s0, s1 in spans:
                if hole_box and a < hole_box[1] and b > hole_box[0] and s1 > hole_box[2] and s0 < hole_box[3]:
                    if s0 < hole_box[2]:
                        block(p, a, b, s0, hole_box[2], zf0, zf1, 'skin')
                    if s1 > hole_box[3]:
                        block(p, a, b, hole_box[3], s1, zf0, zf1, 'skin')
                    continue
                block(p, a, b, s0, s1, zf0, zf1, 'skin', 0.02 * ((k + i) % 2))
            if hole and (k, i) == hole:
                continue
            gz = zf0 + 0.03
            if k == 0 and i == 1 and kind == 'house':
                # Deep recessed doorway alcove with panelled timber door, transom fanlight and stone step.
                dz = zf0 - 0.18
                for sx in (a, b - 0.06):
                    block(p, sx, sx + 0.06, SLAB, y0 + head, dz, zf0, 'skin', -0.06)
                block(p, a, b, y0 + head - 0.06, y0 + head, dz, zf0, 'skin', -0.08)
                block(p, a, b, SLAB, SLAB + 0.05, dz, zf1, 'secondary', -0.04)
                # Recessed 6-panel timber door below transom.
                transom_y = y0 + 1.94
                quad(p, [V(a + 0.04, SLAB + 0.05, dz), V(b - 0.04, SLAB + 0.05, dz),
                         V(b - 0.04, transom_y, dz), V(a + 0.04, transom_y, dz)], 'accent', Z, -0.04)
                m = (a + b) / 2
                for px0, px1 in ((a + 0.12, m - 0.05), (m + 0.05, b - 0.12)):
                    for py0, py1 in ((SLAB + 0.20, y0 + 0.82), (y0 + 0.96, y0 + 1.76)):
                        proud(p, px0, px1, py0, py1, dz, dz + 0.035, 'accent', 0.08)
                # Brass handle and knocker plate.
                proud(p, b - 0.18, b - 0.11, y0 + 0.92, y0 + 1.08, dz, dz + 0.05, 'secondary', 0.14)
                proud(p, m - 0.04, m + 0.04, y0 + 1.48, y0 + 1.58, dz, dz + 0.045, 'secondary', 0.14)
                # Glazed transom fanlight with muntins.
                block(p, a + 0.04, b - 0.04, transom_y, transom_y + 0.06, dz, dz + 0.06, 'primary', 0.06)
                quad(p, [V(a + 0.06, transom_y + 0.06, dz + 0.01), V(b - 0.06, transom_y + 0.06, dz + 0.01),
                         V(b - 0.06, y0 + head - 0.06, dz + 0.01), V(a + 0.06, y0 + head - 0.06, dz + 0.01)],
                     'eye', Z, 0.10)
                for mx in (m - 0.22, m, m + 0.22):
                    block(p, mx - 0.018, mx + 0.018, transom_y + 0.06, y0 + head - 0.06, dz + 0.01, dz + 0.04,
                          'primary', 0.10)
                continue
            if k == 0 and kind == 'shop':
                # Deep recessed shopfront doorway (center bay) or panelled stallriser display window (side bays).
                if i == 1:
                    dz = zf0 - 0.30
                    for sx in (a, b - 0.06):
                        block(p, sx, sx + 0.06, SLAB, y0 + head, dz, zf0, 'secondary', -0.06)
                    block(p, a, b, y0 + head - 0.06, y0 + head, dz, zf0, 'secondary', -0.08)
                    block(p, a, b, SLAB, SLAB + 0.05, dz, zf1, 'secondary', 0.02)
                    # Double glazed shop doors with kick panels and transom light.
                    transom_y = y0 + 2.02
                    m = (a + b) / 2
                    quad(p, [V(a + 0.05, SLAB + 0.05, dz), V(b - 0.05, SLAB + 0.05, dz),
                             V(b - 0.05, transom_y, dz), V(a + 0.05, transom_y, dz)], 'accent', Z, -0.04)
                    for lx0, lx1 in ((a + 0.11, m - 0.04), (m + 0.04, b - 0.11)):
                        proud(p, lx0, lx1, SLAB + 0.16, y0 + 0.78, dz, dz + 0.03, 'accent', 0.06)
                        quad(p, [V(lx0, y0 + 0.90, dz + 0.015), V(lx1, y0 + 0.90, dz + 0.015),
                                 V(lx1, transom_y - 0.08, dz + 0.015), V(lx0, transom_y - 0.08, dz + 0.015)],
                             'eye', Z, 0.08)
                    for hx in (m - 0.09, m + 0.05):
                        proud(p, hx, hx + 0.04, y0 + 0.96, y0 + 1.14, dz, dz + 0.05, 'secondary', 0.14)
                    block(p, a + 0.04, b - 0.04, transom_y, transom_y + 0.06, dz, dz + 0.06, 'primary', 0.08)
                    quad(p, [V(a + 0.06, transom_y + 0.06, dz + 0.01), V(b - 0.06, transom_y + 0.06, dz + 0.01),
                             V(b - 0.06, y0 + head - 0.06, dz + 0.01), V(a + 0.06, y0 + head - 0.06, dz + 0.01)],
                         'eye', Z, 0.10)
                    continue
                # Side shop display windows: raised timber stallriser panels + multi-pane display glazing.
                proud(p, a + 0.04, b - 0.04, SLAB + 0.08, y0 + sill - 0.04, zf1 - 0.01, zf1 + 0.025, 'secondary', 0.04)
                quad(p, [V(a, y0 + sill, gz), V(b, y0 + sill, gz), V(b, y0 + head, gz), V(a, y0 + head, gz)],
                     'eye', Z, 0.04)
                m = (a + b) / 2
                ty = y0 + head - 0.42
                for mx in (a + 0.03, m, b - 0.03):
                    block(p, mx - 0.03, mx + 0.03, y0 + sill, y0 + head, gz, gz + 0.04, 'primary', 0.08)
                block(p, a, b, ty - 0.03, ty + 0.03, gz, gz + 0.04, 'primary', 0.08)
                block(p, a, b, y0 + sill, y0 + sill + 0.05, gz, zf1, 'secondary', 0.06)
                continue
            # Recessed 6-pane French casement window with outer frame, meeting stile and horizontal muntins.
            quad(p, [V(a, y0 + sill, gz), V(b, y0 + sill, gz), V(b, y0 + head, gz), V(a, y0 + head, gz)], 'eye',
                 Z, 0.06 if k else 0.0)
            m = (a + b) / 2
            # Outer casement frame stiles & top/bottom rails.
            for fx in (a + 0.025, b - 0.025):
                block(p, fx - 0.025, fx + 0.025, y0 + sill, y0 + head, gz, gz + 0.045, 'primary', 0.08)
            for fy in (y0 + sill + 0.025, y0 + head - 0.025):
                block(p, a, b, fy - 0.025, fy + 0.025, gz, gz + 0.045, 'primary', 0.08)
            # Central meeting stile + two horizontal glazing bars (6 panes).
            block(p, m - 0.032, m + 0.032, y0 + sill, y0 + head, gz, gz + 0.05, 'primary', 0.10)
            for frac in (0.35, 0.68):
                t = y0 + sill + (head - sill) * frac
                block(p, a + 0.04, b - 0.04, t - 0.02, t + 0.02, gz, gz + 0.035, 'primary', 0.10)
    if hole:
        k, i = hole
        x0, x1, y0, y1 = hole_box
        # Interior rooms, floorboards, wallpaper & dado rail, chimney breast and splintered joists show through the hole.
        rx0, rx1 = max(x0 - 0.35, -2.76), min(x1 + 0.35, 2.76)
        for kk in (k, k + 1):
            if kk < storeys:
                fy = SLAB + STOREY * kk
                block(p, rx0, rx1, fy - 0.18, fy, -1.77, zf0, 'secondary', 0.04)
                # Individual exposed floorboards sticking slightly past the sheared edge.
                for b_idx in range(4):
                    bx0 = rx0 + (rx1 - rx0) * (b_idx / 4.0)
                    bx1 = bx0 + (rx1 - rx0) * 0.23
                    proj = 0.08 + 0.16 * ((b_idx * 3 + k) % 3) / 2.0
                    block(p, bx0, bx1, fy - 0.04, fy, zf0, min(FRONT + 0.02, zf0 + proj), 'primary', jitter(b_idx, 0.06))
        # Wallpapered interior back wall with wainscot dado rail and dark fireplace flue.
        quad(p, [V(rx0, y0, -1.77), V(rx1, y0, -1.77), V(rx1, y1, -1.77), V(rx0, y1, -1.77)],
             'accent', Z, -0.10)
        fy_base = SLAB + STOREY * k
        quad(p, [V(rx0, fy_base, -1.76), V(rx1, fy_base, -1.76), V(rx1, fy_base + 0.92, -1.76), V(rx0, fy_base + 0.92, -1.76)],
             'secondary', Z, -0.06)
        block(p, rx0, rx1, fy_base + 0.90, fy_base + 0.97, -1.77, -1.72, 'primary', 0.02)
        # Chimney breast + scorched hearth ghost on rear interior wall.
        cx = (rx0 + rx1) / 2
        block(p, cx - 0.55, cx + 0.55, y0, y1, -1.77, -1.52, 'skin', -0.08)
        block(p, cx - 0.32, cx + 0.32, fy_base, fy_base + 0.82, -1.52, -1.49, 'hair', -0.16)
        block(p, cx - 0.62, cx + 0.62, fy_base + 0.96, fy_base + 1.05, -1.56, -1.42, 'secondary', 0.04)
        # Five splintered joists hang and jut from the sheared floor and upper ceiling.
        for n, frac in enumerate((0.12, 0.30, 0.50, 0.70, 0.88)):
            jx = x0 + (x1 - x0) * frac
            drop = 0.22 + 0.22 * ((n * 2) % 3)
            tip_z = min(FRONT + 0.14, zf0 + 0.22 + 0.14 * (n % 2))
            rod(p, (jx, fy_base - 0.08, zf0 - 0.9), (jx + 0.10 * (1 if n % 2 else -1), fy_base - drop, tip_z),
                0.055, 'secondary', n=4)
        if k + 1 < storeys:
            uy = SLAB + STOREY * (k + 1)
            for n, frac in enumerate((0.20, 0.52, 0.82)):
                jx = x0 + (x1 - x0) * frac
                rod(p, (jx, uy - 0.10, zf0 - 0.8), (jx + 0.08, uy - 0.42 - 0.15 * n, zf0 + 0.24), 0.05, 'secondary', n=4)
        # Thick double-wythe jagged broken brickwork teeth stepping around all four edges of the blast hole.
        teeth = [
            (x0 - 0.02, y0 + 0.28, 0.44, 0.15), (x0 - 0.09, y0 + 0.72, 0.50, 0.16),
            (x0 + 0.03, y0 + 1.18, 0.46, 0.15), (x0 - 0.06, y0 + 1.66, 0.48, 0.16),
            (x0 + 0.02, y0 + 2.08, 0.42, 0.14),
            (x1 + 0.03, y0 + 0.34, 0.46, 0.16), (x1 + 0.08, y0 + 0.84, 0.48, 0.15),
            (x1 - 0.03, y0 + 1.36, 0.44, 0.16), (x1 + 0.05, y0 + 1.88, 0.46, 0.15),
            ((x0 + x1) / 2 - 0.65, y1 + 0.05, 0.50, 0.16), ((x0 + x1) / 2, y1 + 0.10, 0.56, 0.17),
            ((x0 + x1) / 2 + 0.60, y1 + 0.04, 0.48, 0.15),
            ((x0 + x1) / 2 - 0.45, y0 - 0.05, 0.52, 0.14), ((x0 + x1) / 2 + 0.40, y0 - 0.08, 0.48, 0.14),
        ]
        for n, (cx, cy, w, hh) in enumerate(teeth):
            cx = min(2.74, max(-2.74, cx))
            # Thick through-wall broken masonry chunk + outer broken plaster lip.
            block(p, cx - w / 2, cx + w / 2, cy - hh, cy + hh, zf0 - 0.02, zf1 + 0.035, 'hair', jitter(n, 0.06))
            if n % 2 == 0:
                proud(p, cx - w * 0.42, cx + w * 0.42, cy - hh * 0.7, cy + hh * 0.7, zf1 + 0.035, zf1 + 0.065,
                      'secondary', jitter(n + 7, 0.06), sides=False, bottom=False)


def juliet_balcony(p, a, b, y_sill, depth=0.29):
    """A French wrought-iron Juliet balcony (garde-corps) on stone corbels with vertical balusters and scroll bars."""
    z0, z1 = FRONT, FRONT + depth
    # Stone balcony ledge + twin sculpted corbel brackets below it.
    proud(p, a - 0.14, b + 0.14, y_sill - 0.11, y_sill, z0, z1, 'skin', 0.05)
    for cx in (a - 0.04, b + 0.04):
        proud(p, cx - 0.06, cx + 0.06, y_sill - 0.28, y_sill - 0.11, z0, z0 + depth * 0.72, 'skin', -0.02)
    # Wrought-iron bottom rail, top handrail, mid frieze bar, side return rails and 7 vertical balusters.
    ry0, ry1 = y_sill + 0.08, y_sill + 0.86
    rz = z1 - 0.03
    block(p, a - 0.10, b + 0.10, ry0, ry0 + 0.032, rz - 0.02, rz + 0.02, 'metal', -0.04)
    block(p, a - 0.11, b + 0.11, ry1 - 0.036, ry1, rz - 0.025, rz + 0.025, 'metal', 0.06)
    block(p, a - 0.10, b + 0.10, ry1 - 0.16, ry1 - 0.132, rz - 0.018, rz + 0.018, 'metal', 0.02)
    for sx in (a - 0.10, b + 0.10):
        block(p, sx - 0.018, sx + 0.018, ry0, ry1, rz - 0.018, rz + 0.018, 'metal', 0.0)
        block(p, sx - 0.016, sx + 0.016, ry1 - 0.036, ry1, z0, rz, 'metal', 0.04)
        block(p, sx - 0.016, sx + 0.016, ry0, ry0 + 0.032, z0, rz, 'metal', -0.04)
    n_bars = 7
    for idx in range(1, n_bars):
        bx = (a - 0.10) + ((b + 0.10) - (a - 0.10)) * idx / n_bars
        block(p, bx - 0.013, bx + 0.013, ry0 + 0.03, ry1 - 0.03, rz - 0.013, rz + 0.013, 'metal', -0.02)
    # Central iron medallion accent diamond between frieze and bottom rail.
    mx = (a + b) / 2
    my = (ry0 + ry1 - 0.16) / 2
    p.box(V(mx, my, rz), (0.16, 0.16, 0.024), 'metal', right=V(0.707, 0.707, 0), up=V(-0.707, 0.707, 0), ao=0.06)


def slatted_shutter(p, x0, x1, y_bot, y_top, side, region):
    """A crisp 3D slatted wooden shutter leaf with frame, mid-rail, 5 angled louvre slats and iron hinges."""
    z0, z1 = FRONT, FRONT + 0.052
    h = y_top - y_bot
    stile_w = 0.055
    # Outer shutter frame box (no back face against wall).
    proud(p, x0, x1, y_bot, y_top, z0, z1, region, 0.03)
    # Dark recessed inner panel so angled slats cast strong contrast.
    ix0, ix1 = x0 + stile_w, x1 - stile_w
    iy0, iy1 = y_bot + 0.075, y_top - 0.075
    quad(p, [V(ix0, iy0, z1 + 0.004), V(ix1, iy0, z1 + 0.004),
             V(ix1, iy1, z1 + 0.004), V(ix0, iy1, z1 + 0.004)], region, Z, -0.18)
    # Middle cross rail.
    mid_y = y_bot + h * 0.50
    proud(p, ix0, ix1, mid_y - 0.038, mid_y + 0.038, z1, z1 + 0.018, region, 0.05, sides=False)
    # Five 3D angled wooden louvre slats (angled outward-downward face + dark underside lip, 4 tris each).
    for span_lo, span_hi, count in ((iy0 + 0.03, mid_y - 0.05, 3), (mid_y + 0.05, iy1 - 0.03, 2)):
        for s_idx in range(count):
            sy = span_lo + (span_hi - span_lo) * (s_idx + 0.5) / count
            zt, zb = z1 + 0.006, z1 + 0.032
            quad(p, [V(ix0, sy - 0.032, zb), V(ix1, sy - 0.032, zb),
                     V(ix1, sy + 0.032, zt), V(ix0, sy + 0.032, zt)], region, V(0, 0.5, 0.86), 0.09)
            quad(p, [V(ix0, sy - 0.032, zt), V(ix1, sy - 0.032, zt),
                     V(ix1, sy - 0.032, zb), V(ix0, sy - 0.032, zb)], region, -Y, -0.12)
    # Twin forged iron strap hinges on the window-jamb side.
    hx0 = x0 if side > 0 else x1 - 0.18
    hx1 = x0 + 0.18 if side > 0 else x1
    for hy in (y_bot + h * 0.22, y_top - h * 0.22):
        quad(p, [V(hx0, hy - 0.022, z1 + 0.010), V(hx1, hy - 0.022, z1 + 0.010),
                 V(hx1, hy + 0.022, z1 + 0.010), V(hx0, hy + 0.022, z1 + 0.010)], 'metal', Z, -0.04)


def window_dress(p, a, b, y0, sill, head, shutters, regions, open_side=0, balcony_depth=0.0):
    """A corbelled stone sill, hooded lintel with keystone, real slatted shutters, and optional Juliet balcony."""
    trim, shut = regions
    if balcony_depth > 0.0:
        juliet_balcony(p, a, b, y0 + sill, depth=balcony_depth)
    else:
        proud(p, a - 0.12, b + 0.12, y0 + sill - 0.11, y0 + sill, FRONT, FRONT + 0.16, trim, 0.05)
        for cx in (a - 0.02, b + 0.02):
            proud(p, cx - 0.05, cx + 0.05, y0 + sill - 0.21, y0 + sill - 0.11, FRONT, FRONT + 0.10, trim, -0.03)
    # Hooded lintel with stepped cap moulding and sculpted keystone.
    proud(p, a - 0.14, b + 0.14, y0 + head, y0 + head + 0.18, FRONT, FRONT + 0.08, trim, 0.06, bottom=True)
    proud(p, a - 0.18, b + 0.18, y0 + head + 0.18, y0 + head + 0.24, FRONT, FRONT + 0.13, trim, 0.10, bottom=True)
    m = (a + b) / 2
    proud(p, m - 0.095, m + 0.095, y0 + head - 0.05, y0 + head + 0.27, FRONT + 0.08, FRONT + 0.13, trim, 0.12)
    if shutters:
        w = 0.39
        for side, x in ((-1, a), (1, b)):
            if side == open_side:
                continue
            x0, x1 = sorted((x, x + side * w))
            slatted_shutter(p, x0, x1, y0 + sill, y0 + head, side, shut)


def townhouse_trim(p, storeys, kind='house', skip=()):
    """Quoins, moulded plinth, stringcourses, dentil cornice, corbelled window trim, slatted shutters,
    Juliet wrought-iron balconies, and a detailed shopfront or classical doorcase."""
    h = SLAB + STOREY * storeys
    # Stepped ashlar plinth with bevelled top cap.
    proud(p, -3.0, 3.0, 0.0, 0.56, FRONT, FRONT + 0.07, 'secondary', -0.05, sides=True)
    proud(p, -3.0, 3.0, 0.56, 0.65, FRONT, FRONT + 0.09, 'secondary', 0.04, sides=True)
    # Moulded stringcourses between storeys.
    for k in range(1, storeys):
        y = SLAB + STOREY * k
        proud(p, -3.0, 3.0, y - 0.12, y - 0.02, FRONT, FRONT + 0.08, 'skin', 0.02)
        proud(p, -3.02, 3.02, y - 0.02, y + 0.08, FRONT, FRONT + 0.13, 'skin', 0.08)
    # Multi-stepped frieze, dentil course and overhanging crown cornice (max Z = FRONT + 0.28 <= 0.30).
    proud(p, -3.02, 3.02, h - 0.40, h - 0.24, FRONT, FRONT + 0.09, 'skin', 0.01)
    for d_idx in range(16):
        dx = -2.80 + d_idx * (5.60 / 15.0)
        proud(p, dx - 0.08, dx + 0.08, h - 0.36, h - 0.22, FRONT + 0.09, FRONT + 0.16, 'skin', -0.04)
    proud(p, -3.06, 3.06, h - 0.22, h, FRONT, FRONT + 0.28, 'skin', 0.09)
    # Alternating long-and-short stone quoins with recessed mortar shadow joints up both corners.
    y = 0.65
    n = 0
    while y < h - 0.55:
        hgt = 0.54
        w = 0.44 if n % 2 == 0 else 0.28
        for side in (-1, 1):
            inner = side * (3.0 - w)
            x0, x1 = sorted((inner, side * 3.0))
            proud(p, x0, x1, y + 0.03, y + hgt - 0.03, FRONT, FRONT + 0.06, 'skin', 0.04 + 0.03 * (n % 2))
        y += hgt
        n += 1
    balcony_d = 0.42 if kind == 'shop' else 0.29
    for k in range(1, storeys):
        y0 = SLAB + STOREY * k
        for i in range(3):
            if (k, i) in skip:
                continue
            a, b = bay_edges(i)
            open_side = (-1, 0, 1)[(k + i) % 3] if k == storeys - 1 else 0
            # Wrought-iron Juliet balconies on 1st floor (k==1) all bays, and center bay of 2nd floor on 4-storey houses.
            has_balcony = (k == 1) or (storeys >= 4 and k == 2 and i == 1)
            window_dress(p, a, b, y0, 0.84, 2.26, True, ('skin', 'primary'), open_side,
                         balcony_depth=balcony_d if has_balcony else 0.0)
    if kind == 'shop':
        # Detailed shopfront fascia with cornice hood, console end brackets, fluted pilasters and striped awning.
        proud(p, -2.98, 2.98, 2.58, 2.98, FRONT, FRONT + 0.16, 'accent', 0.02)
        proud(p, -3.02, 3.02, 2.98, 3.08, FRONT, FRONT + 0.26, 'accent', 0.08)
        proud(p, -2.2, 2.2, 2.66, 2.92, FRONT + 0.16, FRONT + 0.19, 'eye', 0.12, sides=False, bottom=False, top=False)
        for sx in (-2.88, 2.88):
            proud(p, sx - 0.10, sx + 0.10, 2.54, 3.04, FRONT + 0.10, FRONT + 0.28, 'skin', 0.08)
        for x in (-2.72, -0.92, 0.92, 2.72):
            proud(p, x - 0.14, x + 0.14, 0.0, 2.58, FRONT, FRONT + 0.11, 'accent', -0.04, top=False)
            proud(p, x - 0.17, x + 0.17, 0.0, 0.36, FRONT, FRONT + 0.15, 'secondary', -0.05)
            proud(p, x - 0.17, x + 0.17, 2.42, 2.58, FRONT, FRONT + 0.15, 'skin', 0.06)
        # Striped canvas awning with iron support arms and scalloped valance.
        for i in range(6):
            x0 = -2.94 + i * 0.98
            region = 'hair' if i % 2 == 0 else 'skin'
            pts = [V(x0, 2.58, FRONT + 0.06), V(x0 + 0.98, 2.58, FRONT + 0.06), V(x0 + 0.98, 2.08, FRONT + 1.10),
                   V(x0, 2.08, FRONT + 1.10)]
            quad(p, pts, region, V(0, 1, 0.5), 0.05)
            quad(p, list(reversed(pts)), region, V(0, -1, -0.5), -0.10)
            quad(p, [V(x0, 2.08, FRONT + 1.10), V(x0 + 0.98, 2.08, FRONT + 1.10), V(x0 + 0.98, 1.88, FRONT + 1.10),
                     V(x0, 1.88, FRONT + 1.10)], region, Z, 0.02)
            quad(p, [V(x0 + 0.98, 2.08, FRONT + 1.10), V(x0, 2.08, FRONT + 1.10), V(x0, 1.88, FRONT + 1.10),
                     V(x0 + 0.98, 1.88, FRONT + 1.10)], region, -Z, -0.10)
        for ax in (-2.88, 0.0, 2.88):
            rod(p, (ax, 1.78, FRONT + 0.08), (ax, 2.06, FRONT + 1.06), 0.022, 'metal', n=4)
    else:
        for i in (0, 2):
            a, b = bay_edges(i)
            window_dress(p, a, b, SLAB, 0.88, 2.32, True, ('skin', 'primary'))
        a, b = bay_edges(1)
        # Classical stone doorcase: moulded pilasters with plinths & capitals, corbelled pediment hood, and threshold steps.
        for x in (a - 0.18, b):
            proud(p, x, x + 0.18, SLAB, 2.48, FRONT, FRONT + 0.12, 'skin', 0.04, top=False)
            proud(p, x - 0.02, x + 0.20, 2.34, 2.48, FRONT, FRONT + 0.16, 'skin', 0.08)
        proud(p, a - 0.28, b + 0.28, 2.48, 2.66, FRONT, FRONT + 0.24, 'skin', 0.08)
        proud(p, a - 0.32, b + 0.32, 2.66, 2.75, FRONT, FRONT + 0.29, 'skin', 0.12)
        proud(p, a - 0.12, b + 0.12, SLAB, SLAB + 0.16, FRONT, FRONT + 0.30, 'secondary', 0.02)


# ---- Street damage and debris ---------------------------------------------------------

def street_crater(p):
    """A shell hole in the setts: a ring of heaved setts and torn earth around a dark scorched pit."""
    n = 10
    rim_out = [V(1.4 * (1 + wob(k * 7, 0.12)) * cos(k * 2 * pi / n), 0.0,
                 1.2 * (1 + wob(k * 11, 0.12)) * sin(k * 2 * pi / n)) for k in range(n)]
    crest = [V(v.x * 0.72, 0.34 + wob(k * 5, 0.06), v.z * 0.72) for k, v in enumerate(rim_out)]
    lip = [V(v.x * 0.5, 0.2, v.z * 0.5) for v in rim_out]
    pit = [V(v.x * 0.26, 0.02, v.z * 0.26) for v in rim_out]
    p.loft([rim_out, crest, lip, pit], 'secondary', band_regions=['primary', 'hair', 'metal'],
           band_ao=[-0.02, -0.08, -0.16], tip_end=V(0.05, 0.01, 0.0))
    # Heaved setts lean on the crest. Loose setts lie around the hole.
    for k in range(14):
        a = k * 2 * pi / 14 + wob(k, 0.2)
        r = 0.98 + wob(k * 3, 0.1)
        c = V(r * cos(a), 0.3 + wob(k * 9, 0.05), r * 0.85 * sin(a))
        tilt = V(cos(a) * 0.9, 1.0, sin(a) * 0.9).normalized()
        p.box(c, (0.36, 0.12, 0.26), 'primary' if k % 3 else 'skin', right=V(-sin(a), 0, cos(a)), up=tilt,
              ao=jitter(k, 0.08))
    for k in range(9):
        a = k * 2.3 + 0.4
        r = 1.6 + 0.4 * ((k * 3) % 4) / 4
        p.box(V(r * cos(a), 0.05, r * 0.8 * sin(a)), (0.3, 0.1, 0.22), 'primary',
              right=V(cos(a * 2), 0, sin(a * 2)), ao=jitter(k + 20, 0.08))


def debris_scatter(p, seed):
    """Loose battle litter over a 4 x 3 m patch: bricks, planks, roof slates, glass, paper and a bent rail."""
    rnd = lambda i, s=1.0: wob(seed * 31 + i, s)  # noqa: E731
    for i in range(16):
        x, z = rnd(i * 3, 1.9), rnd(i * 5 + 1, 1.4)
        yaw = rnd(i * 7, pi)
        p.box(V(x, 0.05, z), (0.24, 0.1, 0.12), 'primary' if i % 4 else 'skin',
              right=V(cos(yaw), rnd(i * 13, 0.25), sin(yaw)).normalized(), ao=rnd(i * 11, 0.08))
    for i in range(5):
        x, z = rnd(i * 17 + 2, 1.6), rnd(i * 19 + 3, 1.2)
        yaw = rnd(i * 23, pi)
        d = V(cos(yaw), 0, sin(yaw))
        lift = 0.12 + 0.18 * (i % 2)
        a = V(x, 0.03, z) - d * 0.8
        b = V(x, lift, z) + d * 0.8
        p.box((a + b) / 2, (1.6, 0.04, 0.16), 'secondary', right=(b - a).normalized(), ao=rnd(i * 29, 0.06))
    for i in range(7):
        x, z = rnd(i * 31 + 5, 1.8), rnd(i * 37 + 7, 1.3)
        yaw = rnd(i * 41, pi)
        c = V(x, 0.012, z)
        u, v = V(cos(yaw), 0, sin(yaw)), V(-sin(yaw), 0, cos(yaw))
        region = 'eye' if i % 3 == 0 else ('accent' if i % 3 == 1 else 'hair')
        s = 0.26 if region != 'hair' else 0.22
        quad(p, [c - u * s - v * s * 0.7, c + u * s - v * s * 0.7 + V(0, 0.02, 0), c + u * s + v * s * 0.7,
                 c - u * s + v * s * 0.7], region, Y, 0.12 if region == 'accent' else 0.0)
    for i in range(6):
        x, z = rnd(i * 43 + 9, 1.7), rnd(i * 47 + 11, 1.3)
        a = rnd(i * 53, pi)
        tip = V(x + 0.18 * cos(a), 0.02, z + 0.18 * sin(a))
        quad(p, [V(x, 0.01, z), tip, V(x + 0.1 * cos(a + 1.6), 0.01, z + 0.1 * sin(a + 1.6))], 'eye', Y, 0.3)
    rod(p, (rnd(61, 1.4), 0.04, rnd(63, 1.0)), (rnd(65, 1.4) + 0.9, 0.3, rnd(67, 1.0) + 0.3), 0.025, 'metal', n=3)
    rod(p, (rnd(65, 1.4) + 0.9, 0.3, rnd(67, 1.0) + 0.3), (rnd(65, 1.4) + 1.5, 0.05, rnd(67, 1.0) - 0.1), 0.025,
        'metal', n=3)


def rubble_drift(p):
    """A tall drift of fallen masonry banked against a wall at Z = -1.4. It spills 2.6 m across the pavement."""
    rows = []
    prof = ((0.0, 0.0), (0.5, 0.18), (1.2, 0.55), (1.9, 1.05), (2.4, 1.55), (2.75, 1.8))
    xs = [-2.6, -1.7, -0.8, 0.1, 1.0, 1.9, 2.6]
    for j, x in enumerate(xs):
        ends = j in (0, len(xs) - 1)
        row = []
        for i, (d, hgt) in enumerate(prof):
            scale = 0.35 if ends else 1.0
            row.append(V(x + wob(j * 7 + i, 0.15) * (i > 0), hgt * scale * (1 + wob(j * 3 + i * 5, 0.22)),
                         1.4 - d + wob(j * 11 + i, 0.12) * (0 < i < 5)))
        rows.append(row)
    p.loft([list(r) for r in zip(*rows)], 'secondary', closed=False, toward=V(0, 1, 1), band_regions=['primary', 'secondary', 'skin',
                                                                             'secondary', 'primary'],
           band_ao=[-0.06, 0.0, 0.04, -0.02, 0.02])
    for j, row in ((0, rows[0]), (len(rows) - 1, rows[-1])):
        quad(p, [*row, V(row[-1].x, 0, row[-1].z)], 'secondary', X * (1 if j else -1), -0.06)
    def slope_y(x, d):
        # Interpolate the drift profile height along d in [0, 2.75] and taper at the X ends.
        h_val = prof[-1][1]
        for (d0, h0), (d1, h1) in zip(prof, prof[1:]):
            if d <= d1:
                t = max(0.0, min(1.0, (d - d0) / (d1 - d0)))
                h_val = h0 + (h1 - h0) * t
                break
        if abs(x) > 1.7:
            t_end = min(1.0, (abs(x) - 1.7) / 0.9)
            h_val *= 1.0 - 0.65 * t_end
        return h_val

    # Chunks of wall, beams and bricks lie firmly seated on the slope.
    for i in range(14):
        x = -2.0 + 4.0 * ((i * 5) % 14) / 13
        d = 0.35 + 2.05 * ((i * 3) % 7) / 6
        hgt = slope_y(x, d)
        s = 0.22 + 0.18 * ((i * 7) % 5) / 4
        yaw = i * 2.1
        p.box(V(x, max(s * 0.24, hgt + s * 0.05), 1.4 - d), (s * 1.4, s * 0.5, s),
              'skin' if i % 3 == 0 else 'primary',
              right=V(cos(yaw), wob(i, 0.2), sin(yaw)).normalized(),
              up=V(wob(i * 3, 0.25), 1, wob(i * 5, 0.25)).normalized(),
              ao=jitter(i, 0.08))
    for i, ((xa, za), (xb, zb)) in enumerate((((-1.5, 1.0), (-0.4, -0.8)), ((0.5, 0.9), (1.6, -0.9)),
                                              ((1.4, 1.3), (0.1, 0.35)))):
        a = V(xa, max(0.07, slope_y(xa, 1.4 - za) + 0.03), za)
        b = V(xb, max(0.07, slope_y(xb, 1.4 - zb) + 0.03), zb)
        p.box((a + b) / 2, ((b - a).length, 0.14, 0.18), 'hair', right=(b - a).normalized(), ao=-0.04 + 0.04 * i)
    rod(p, (-0.6, slope_y(-0.6, 0.7) + 0.04, 0.7), (-1.1, slope_y(-1.1, 1.7) + 0.18, -0.3), 0.025, 'metal', n=3)
    rod(p, (-1.1, slope_y(-1.1, 1.7) + 0.18, -0.3), (-0.7, slope_y(-0.7, 2.3) + 0.05, -0.9), 0.025, 'metal', n=3)


def grass_tuft(p, x, y, z, w, region='hair', seed=0):
    """A clump of five narrow blades that fan out from one root."""
    for k in range(5):
        a = k * 2 * pi / 5 + seed
        lean = V(cos(a) * 0.45, 1, sin(a) * 0.45).normalized()
        hgt = w * (0.75 + 0.35 * ((k + seed) % 3) / 2)
        base = V(x + cos(a) * w * 0.12, y, z + sin(a) * w * 0.12)
        side = V(-sin(a), 0, cos(a)) * w * 0.1
        quad(p, [base - side, base + side, base + lean * hgt], region, V(cos(a), 0.3, sin(a)), 0.02 * k - 0.04)
        quad(p, [base + side, base - side, base + lean * hgt], region, V(-cos(a), 0.3, -sin(a)), -0.06)


# ---- Trees ----------------------------------------------------------------------------

def broadleaf(p, lobes, trunk_top, trunk_r, regions, seed, fork=True):
    """A forked trunk with an asymmetric Synty-grade displaced geodesic crown."""
    base = V(0, 0, 0)
    top = V(*trunk_top)
    p.prism(base - V(0, 0.15, 0), top, trunk_r, trunk_r * 0.62, 6, 'secondary', up=X, cap_start=True, cap_end=False)
    for i, (x, y, z, r) in enumerate(lobes):
        c = V(x, y, z)
        if fork and i < 4:
            rod(p, top - V(0, 0.2, 0), c - V(0, r * 0.4, 0), trunk_r * 0.42, 'secondary', n=4)
    p.lathe([(trunk_r * 1.9, 0.0), (trunk_r * 1.05, 0.28)], 6, 'secondary', ao=-0.06, cap_end=False)
    geo_lobes = [(x, y, z, r * 1.06, 0.84) for (x, y, z, r) in lobes]
    under_reg, crown_reg = regions[0]
    mid_reg = regions[1][1] if len(regions) > 1 else crown_reg
    faceted_foliage_cluster(p, geo_lobes, region=mid_reg, crown_region=crown_reg, under_region=under_reg,
                            jitter=0.18, seed=seed)


def tree_oak(p):
    broadleaf(p, [(-1.3, 4.2, 0.3, 1.5), (1.4, 4.6, -0.4, 1.7), (0.1, 5.9, -0.1, 1.8), (0.6, 4.1, 1.3, 1.25),
                  (-0.8, 5.6, -1.2, 1.3), (1.9, 6.1, 0.6, 1.1)],
              (0.15, 2.7, -0.05), 0.3, [('hair', 'primary'), ('hair', 'primary'), ('primary', 'skin')], 3)


def tree_autumn(p):
    broadleaf(p, [(-1.0, 3.6, 0.0, 1.35), (1.1, 3.9, 0.3, 1.4), (0.2, 5.0, -0.3, 1.55), (-0.3, 3.5, -1.1, 1.0),
                  (1.4, 5.0, -0.8, 0.95)],
              (-0.1, 2.3, 0.1), 0.24, [('hair', 'accent'), ('accent', 'skin'), ('hair', 'primary')], 11)


def tree_poplar(p):
    p.prism(V(0, -0.15, 0), V(0.05, 3.0, 0.0), 0.2, 0.12, 6, 'secondary', up=X, cap_start=True, cap_end=False)
    for i, (y, r, dx) in enumerate(((2.6, 0.95, 0.0), (3.9, 1.05, 0.15), (5.2, 0.95, -0.1), (6.4, 0.8, 0.12),
                                    (7.5, 0.6, 0.0), (8.4, 0.38, 0.05))):
        blob(p, V(dx, y, wob(i * 7, 0.12)), r, ('hair', 'primary'), 30 + i, squash=1.15, n=6, ao=0.02 * i - 0.05)


def tree_dead(p):
    """A shell-blasted tree: a split trunk with bare broken limbs."""
    p.prism(V(0, -0.15, 0), V(0.2, 3.6, 0.1), 0.32, 0.16, 6, 'secondary', up=X, cap_start=True, cap_end=False)
    p.prism(V(0.2, 3.6, 0.1), V(0.45, 4.3, 0.3), 0.16, 0.04, 4, 'hair', up=X, cap_start=False)
    for i, (a, b) in enumerate((((0.1, 2.2, 0), (-1.4, 3.6, 0.4)), ((0.15, 2.9, 0.05), (1.3, 4.1, -0.3)),
                                ((-1.4, 3.6, 0.4), (-1.9, 4.4, 0.2)), ((1.3, 4.1, -0.3), (1.6, 4.8, -0.8)),
                                ((0.12, 3.2, 0.08), (0.2, 4.0, -1.2)))):
        rod(p, a, b, 0.09 - 0.012 * i, 'secondary', n=4)
    p.lathe([(0.62, 0.0), (0.34, 0.28)], 6, 'secondary', ao=-0.06, cap_end=False)


# ---- Backdrops ------------------------------------------------------------------------

def treeline_backdrop(p):
    """A 24 m belt of woodland on a dense hedged bank, three rows deep. The low front faces +Z."""
    quad(p, [V(-12, 0, 2), V(12, 0, 2), V(12, 1.35, 0.6), V(-12, 1.35, 0.6)], 'secondary', V(0, 0.6, 1), -0.04)
    # A dense dark-olive underbrush screen closes the eye-level gap beneath the canopies so no void peeks through.
    quad(p, [V(-12, 1.35, 0.6), V(12, 1.35, 0.6), V(12, 2.55, 0.0), V(-12, 2.55, 0.0)], 'hair', V(0, 0.4, 1), -0.08)
    quad(p, [V(-12, 2.55, 0.0), V(12, 2.55, 0.0), V(12, 1.8, -6), V(-12, 1.8, -6)], 'hair', Y, -0.1)
    k = 0
    for row, (z, base, size) in enumerate(((-4.6, 6.2, 2.6), (-2.4, 4.6, 2.2), (-0.2, 3.0, 1.75))):
        count = (5, 6, 7)[row]
        for i in range(count):
            x = -11.4 + 22.8 * (i + 0.5 * (row % 2)) / count + wob(k * 5, 0.4)
            r = size * (1 + wob(k * 7, 0.18))
            y = base + wob(k * 3, 0.7) + (1.0 if (i + row) % 4 == 0 else 0)
            regions = (('hair', 'primary'), ('primary', 'skin'), ('hair', 'accent'))[(k + row) % 3 if row else 0]
            blob(p, V(x, y, z + wob(k, 0.4)), r * 1.25, regions, k + 5, squash=0.9, n=5, ao=-0.06 + 0.04 * row)
            k += 1
    for i in range(7):
        x = -10.2 + 20.4 * i / 6 + wob(i * 9, 0.4)
        rod(p, (x, 0.6, 0.15), (x + 0.08, 3.1, -0.3), 0.16, 'secondary', n=3)


def town_backdrop(p):
    """A 24 m row of tall gabled town houses, a ruined gable and a church spire seen across the roofs. It faces +Z."""
    x = -12.0
    i = 0
    widths = (3.4, 2.8, 3.8, 3.0, 3.2, 2.6, 3.6, 1.6)
    while i < len(widths):
        w = widths[i]
        h = 7.6 + 2.8 * ((i * 5) % 4) / 3
        ruin = i == 4
        region = ('skin', 'primary', 'accent', 'skin')[i % 4]
        top = h * 0.72 if ruin else h
        block(p, x + 0.02, x + w - 0.02, 0, top, -2.0, 0.0, region, 0.02 * (i % 3))
        if ruin:
            quad(p, [V(x + 0.02, top, 0.005), V(x + w * 0.4, h * 0.95, 0.005), V(x + w * 0.62, top + 0.6, 0.005)],
                 region, Z, 0.0)
            block(p, x + 0.3, x + w - 0.3, top - 2.3, top - 0.2, -2.0, -1.98, 'hair', -0.08)
        else:
            # A steep slate gable or a hipped roof with a chimney stack.
            if i % 2 == 0:
                p.loft([[V(x - 0.1, top, z), V(x + w + 0.1, top, z), V(x + w / 2, top + w * 0.7, z)] for z in (0.15, -2.15)],
                       'metal' if i % 3 else 'secondary', cap_start=True, cap_end=True)
            else:
                p.loft([[V(x - 0.1, top, 0.15), V(x + w + 0.1, top, 0.15), V(x + w + 0.1, top, -2.15),
                         V(x - 0.1, top, -2.15)],
                        [V(x + 0.5, top + 1.3, -0.6), V(x + w - 0.5, top + 1.3, -0.6), V(x + w - 0.5, top + 1.3, -1.4),
                         V(x + 0.5, top + 1.3, -1.4)]], 'metal', cap_end=True)
            block(p, x + w - 0.8, x + w - 0.35, top + 0.4, top + 2.0, -1.2, -0.8, 'secondary', 0.04)
        rows = int((top - 1.0) / 2.4)
        cols = max(1, int((w - 0.4) / 1.0))
        for r in range(rows):
            for c in range(cols):
                wx = x + (c + 0.5) * w / cols
                wy = 1.2 + r * 2.4
                quad(p, [V(wx - 0.24, wy, 0.006), V(wx + 0.24, wy, 0.006), V(wx + 0.24, wy + 1.1, 0.006),
                         V(wx - 0.24, wy + 1.1, 0.006)], 'eye', Z, 0.04)
        x += w
        i += 1
    p.lathe([(0.9, 9.5)], 4, 'metal', center=(4.5, 0, -6.0), phase=pi / 4, cap_start=True, tip_end=V(4.5, 15.5, -6.0))
    block(p, 3.6, 5.4, 0, 9.6, -6.9, -5.1, 'skin', 0.02)


# ---- Military signage, banners and posters ------------------------------------------------

def sign_board(p, c, w, h, yaw, region, stripe=None, point=0.0):
    d = V(cos(yaw), 0, -sin(yaw))
    n = V(sin(yaw), 0, cos(yaw))
    pts = [c - d * w / 2 - Y * h / 2, c + d * (w / 2 - point) - Y * h / 2, c + d * w / 2,
           c + d * (w / 2 - point) + Y * h / 2, c - d * w / 2 + Y * h / 2]
    if not point:
        pts = [pts[0], pts[1], pts[3], pts[4]]
    p.slab(pts, 0.04, region, normal=n, shrink=1.0, back=True)
    if stripe:
        s = [c - d * w * 0.36 - Y * h * 0.12 + n * 0.022, c + d * w * 0.3 - Y * h * 0.12 + n * 0.022,
             c + d * w * 0.3 + Y * h * 0.12 + n * 0.022, c - d * w * 0.36 + Y * h * 0.12 + n * 0.022]
        quad(p, s, stripe, n, 0.08)


def signpost_cluster(p):
    """A military direction post with five pointed unit boards, a sandbagged foot and a lamp bracket."""
    rod(p, (0, 0, 0), (0, 3.2, 0), 0.07, 'secondary', n=4)
    boards = ((2.9, 0.3, 'skin', 'eye'), (2.55, -0.5, 'accent', 'eye'), (2.2, 2.5, 'primary', 'skin'),
              (1.85, 3.4, 'skin', 'accent'), (1.5, 1.2, 'hair', 'skin'))
    for i, (y, yaw, region, stripe) in enumerate(boards):
        d = V(cos(yaw), 0, -sin(yaw))
        sign_board(p, V(0, y, 0) + d * 0.62, 1.1, 0.24, yaw, region, stripe, point=0.18)
    for k in range(6):
        a = k * pi / 3
        p.box(V(0.38 * cos(a), 0.1 + 0.18 * (k % 2), 0.38 * sin(a)), (0.5, 0.18, 0.3), 'skin',
              right=V(-sin(a), 0, cos(a)), taper=(0.9, 0.8), ao=jitter(k, 0.06))
    p.box(V(0, 0.48, 0), (0.62, 0.18, 0.62), 'skin', taper=(0.9, 0.8), ao=0.06)


def poster_wall(p):
    """A hoarding of pasted war posters and a painted notice, 3 m wide. It faces +Z. Its back is on Z = 0."""
    block(p, -1.5, 1.5, 0.3, 2.5, 0.0, 0.06, 'secondary', -0.04)
    for x in (-1.45, 1.45):
        block(p, x - 0.07, x + 0.07, 0.0, 2.6, 0.06, 0.16, 'secondary', 0.04)
    posters = ((-1.15, 0.55, 0.62, 0.95, 'accent', 'eye'), (-0.4, 0.45, 0.7, 1.15, 'skin', 'accent'),
               (0.38, 0.6, 0.6, 0.85, 'primary', 'skin'), (1.05, 0.5, 0.55, 0.9, 'hair', 'eye'),
               (-0.85, 1.65, 0.8, 0.7, 'skin', 'hair'), (0.55, 1.55, 1.2, 0.8, 'accent', 'skin'))
    for i, (x, y, w, h, region, mark) in enumerate(posters):
        z = 0.062 + 0.004 * (i % 3)
        quad(p, [V(x - w / 2, y, z), V(x + w / 2, y, z), V(x + w / 2, y + h, z), V(x - w / 2, y + h, z)], region, Z,
             jitter(i, 0.05))
        quad(p, [V(x - w * 0.3, y + h * 0.55, z + 0.003), V(x + w * 0.3, y + h * 0.55, z + 0.003),
                 V(x + w * 0.3, y + h * 0.85, z + 0.003), V(x - w * 0.3, y + h * 0.85, z + 0.003)], mark, Z, 0.08)
        if i == 1:
            # A torn corner curls off the board.
            quad(p, [V(x + w / 2, y, z), V(x + w / 2 - 0.25, y, z + 0.12), V(x + w / 2, y + 0.3, z + 0.04)],
                 region, V(-0.3, 0.2, 1), -0.08)
    proud(p, -1.6, 1.6, 2.5, 2.62, 0.0, 0.22, 'secondary', 0.06)


def banner_pair(p):
    """Two long cloth banners on iron brackets, hung from a wall at Z = 0. Each is 0.9 m wide and 4 m long."""
    for x in (-1.1, 1.1):
        rod(p, (x - 0.5, 5.2, 0.0), (x - 0.5, 5.2, 0.45), 0.025, 'metal', n=3)
        rod(p, (x + 0.5, 5.2, 0.0), (x + 0.5, 5.2, 0.45), 0.025, 'metal', n=3)
        rod(p, (x - 0.55, 5.18, 0.42), (x + 0.55, 5.18, 0.42), 0.03, 'metal', n=4)
        rows = []
        for t in (0.0, 0.33, 0.66, 1.0):
            y = 5.15 - 4.0 * t
            sway = 0.06 * sin(t * pi * 1.5 + x)
            rows.append([V(x - 0.45 + sway, y, 0.4 + 0.05 * t), V(x + 0.45 + sway, y, 0.4 + 0.05 * t)])
        tip = V(x + 0.06 * sin(1.5 * pi + x), 0.9, 0.46)
        cols = list(zip(*rows))
        strip = [rows[i][j] for i in range(4) for j in range(2)]
        for i in range(3):
            a, b, c, d = rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0]
            quad(p, [a, b, c, d], 'accent', Z, 0.02 * i)
            quad(p, [d, c, b, a], 'accent', -Z, -0.1)
        quad(p, [rows[3][0], rows[3][1], tip], 'accent', Z, 0.04)
        quad(p, [tip, rows[3][1], rows[3][0]], 'accent', -Z, -0.1)
        # An original emblem: a pale disc with a dark bar and a border stripe.
        c = V(x, 3.6, 0.43)
        disc = [c + V(0.3 * cos(k * pi / 4), 0.3 * sin(k * pi / 4), 0.01) for k in range(8)]
        p.face([p.vert(v) for v in disc], 'skin', toward=Z, ao=0.1)
        quad(p, [c + V(-0.16, -0.05, 0.015), c + V(0.16, -0.05, 0.015), c + V(0.16, 0.05, 0.015),
                 c + V(-0.16, 0.05, 0.015)], 'eye', Z, 0.0)
        for s in (-1, 1):
            quad(p, [V(x + s * 0.36, 1.25, 0.425), V(x + s * 0.3, 1.25, 0.425), V(x + s * 0.3, 5.1, 0.425),
                     V(x + s * 0.36, 5.1, 0.425)], 'skin', Z, 0.06)
        del cols, strip


def checkpoint_post(p):
    """A sandbagged checkpoint: a striped barrier arm, a sentry board, a warning sign and a lantern."""
    for k in range(9):
        a = pi * k / 8
        r = 1.1
        for course in range(2):
            p.box(V(r * cos(a) - 1.6, 0.1 + 0.19 * course, r * sin(a) - 0.3), (0.52, 0.18, 0.32), 'skin',
                  right=V(-sin(a), 0, cos(a)), taper=(0.9, 0.78), ao=jitter(k + course * 9, 0.06) + 0.03 * course)
    block(p, 0.0, 0.3, 0.0, 1.05, -0.15, 0.15, 'primary', 0.02)
    for i in range(5):
        x0 = 0.3 + i * 0.8
        block(p, x0, x0 + 0.8, 0.9, 1.0, -0.05, 0.05, 'skin' if i % 2 else 'accent', 0.04)
    block(p, 4.2, 4.3, 0.0, 0.95, -0.05, 0.05, 'secondary')
    rod(p, (-0.6, 0, 0.6), (-0.6, 1.9, 0.6), 0.04, 'secondary')
    sign_board(p, V(-0.6, 1.7, 0.64), 0.9, 0.5, 0.0, 'skin', 'accent')
    sign_board(p, V(-0.6, 1.25, 0.64), 0.7, 0.24, 0.0, 'eye', 'skin')
    p.box(V(0.15, 1.2, 0.0), (0.16, 0.22, 0.16), 'eye', ao=0.2)


def sandbag_revetment(p):
    """A 4 m blast wall of sandbags in a stretcher bond, five courses high, with a timber cap and a firing slit."""
    for course in range(5):
        y = 0.19 * course
        inset = 0.05 * course
        count = 7 - (course % 2)
        for k in range(count):
            x = -2.0 + 0.3 * (course % 2) + 0.3 + k * 0.58
            if course == 3 and 2 <= k <= 3:
                continue
            p.box(V(x, y + 0.09, inset * 0.5), (0.56, 0.18, 0.34), 'skin', taper=(0.9, 0.78),
                  right=V(1, 0, wob(course * 7 + k, 0.08)).normalized(), ao=jitter(course * 9 + k, 0.06) + 0.02 * course)
        if course == 0:
            for k in range(count):
                x = -2.0 + 0.3 + k * 0.58
                p.box(V(x, 0.09, -0.36), (0.56, 0.18, 0.34), 'skin', taper=(0.9, 0.78), ao=-0.04)
    block(p, -2.0, 2.0, 0.95, 1.03, -0.25, 0.25, 'secondary', 0.04)


def lattice_mast(p):
    """A 9 m braced radio mast on a concrete plinth with guy wires and a cross yard."""
    block(p, -0.7, 0.7, 0, 0.3, -0.7, 0.7, 'skin', 0.02)
    legs = [V(0.45 * sx, 0.3, 0.45 * sz) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    tops = [V(0.12 * sx, 9.0, 0.12 * sz) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    for a, b in zip(legs, tops):
        rod(p, a, b, 0.04, 'metal', n=3)
    for t0, t1 in ((0.0, 0.25), (0.25, 0.5), (0.5, 0.75)):
        for i in range(4):
            a = legs[i].lerp(tops[i], t0)
            b = legs[(i + 1) % 4].lerp(tops[(i + 1) % 4], t1)
            rod(p, a, b, 0.018, 'metal', n=3, caps=False)
    rod(p, (0, 9.0, 0), (0, 10.4, 0), 0.03, 'metal', n=3)
    rod(p, (-0.9, 8.4, 0), (0.9, 8.4, 0), 0.03, 'metal', n=3)
    p.box(V(0, 10.45, 0), (0.12, 0.1, 0.12), 'accent', ao=0.2)
    for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        rod(p, (0.1 * sx, 7.5, 0.1 * sz), (3.4 * sx, 0.05, 3.4 * sz), 0.012, 'secondary', n=3, caps=False)
        block(p, 3.4 * sx - 0.15, 3.4 * sx + 0.15, 0, 0.12, 3.4 * sz - 0.15, 3.4 * sz + 0.15, 'skin')


# ---- Rebuilt fire and smoke (used by the existing smoke_column and fire_wreck IDs) ------------

def smoke_plume(p):
    """A 10 m plume of soot: a broad rolling base, a billowing column that widens and a pale head drifting +X."""
    # Broad, tightly overlapping puffs with gentle colour steps read as continuous rolling smoke, not stacked rocks.
    puffs = [
        (0.0, 0.95, 0.0, 1.55), (1.1, 0.85, 0.55, 1.25), (-0.95, 0.9, -0.5, 1.25),
        (0.45, 2.15, -0.35, 1.5), (-0.35, 2.65, 0.55, 1.4), (0.95, 3.4, 0.15, 1.55),
        (1.6, 4.4, -0.5, 1.65), (0.7, 4.9, 0.65, 1.55), (2.25, 5.55, 0.25, 1.7),
        (3.0, 6.5, -0.45, 1.85), (3.8, 7.15, 0.55, 1.8), (2.4, 7.55, -0.15, 1.7),
        (4.85, 8.15, -0.2, 2.0), (5.95, 8.65, -0.7, 1.8), (4.0, 8.9, 0.55, 1.8), (6.95, 8.95, 0.45, 1.55),
    ]
    for i, (x, y, z, r) in enumerate(puffs):
        t = y / 9.2
        # Soot is matte: gentle progression from charcoal base to pale ash head without alternating dark stripes.
        if t < 0.28:
            regions = ('hair', 'secondary')
        elif t < 0.58:
            regions = ('secondary', 'skin')
        else:
            regions = ('skin', 'primary')
        blob(p, V(x, y, z), r * 1.15, regions, i * 5 + 2, squash=0.95, n=6, ao=0.02 + 0.08 * t,
             lean=V(0.35 * t, 0, 0))


def flame_tongue(p, base, height, radius, lean, seed, regions, ao=0.1):
    """A curved flame tongue: it swells above its root, bends and twists to a point."""
    b = V(*base)
    lx, lz = lean
    pts = [b, b + V(lx * 0.08 + wob(seed, 0.05), height * 0.25, lz * 0.08),
           b + V(lx * 0.35 - wob(seed + 5, 0.08), height * 0.55, lz * 0.35 + wob(seed + 9, 0.06)),
           b + V(lx * 0.7, height * 0.8, lz * 0.7)]
    tip = b + V(lx + wob(seed + 7, 0.08), height, lz)
    rings = [ringy(pts[0], radius * 0.7, 5, seed), ringy(pts[1], radius * 1.1, 5, seed + 1),
             ringy(pts[2], radius * 0.72, 5, seed + 2), ringy(pts[3], radius * 0.36, 5, seed + 3)]
    p.loft(rings, regions[0], tip_end=tip, band_regions=[regions[0], regions[1], regions[1]],
           band_ao=[ao - 0.06, ao, ao + 0.08])


def ringy(c, r, n, seed):
    return [V(c.x + r * (1 + wob(seed * 3 + k, 0.18)) * cos(k * 2 * pi / n + seed),
              c.y, c.z + r * (1 + wob(seed * 5 + k, 0.18)) * sin(k * 2 * pi / n + seed)) for k in range(n)]


def wreck_fire(p):
    """Sharp angular licking flames rising from charred timbers with dark curling smoke puffs above."""
    p.lathe([(1.12, 0.0), (0.92, 0.05), (0.52, 0.1)], 8, 'hair', ao=-0.08, cap_end=True, scale_z=0.85)
    for i in range(4):
        a = i * pi / 2 + 0.4
        d = V(cos(a), 0, sin(a))
        c = d * 0.36 + V(0, 0.16, 0)
        p.box(c, (1.28, 0.13, 0.15), 'hair', right=(d + V(0, 0.24, 0)).normalized(), ao=-0.04 + 0.02 * i)
    for i in range(9):
        a = i * 2.35
        r = 0.32 + 0.52 * ((i * 4) % 9) / 8
        p.prism(V(r * cos(a), 0.06, r * 0.85 * sin(a)), V(r * cos(a), 0.22, r * 0.85 * sin(a)), 0.08, 0.02, 3,
                'accent' if i % 2 else 'eye', up=X, ao=0.14)
    # Sleek, jagged multi-blade flames instead of a single wide orange cone.
    outer = ((0.0, 0.0, 1.55, 0.28, (0.28, 0.06)), (-0.42, 0.22, 1.15, 0.22, (0.32, -0.14)),
             (0.42, -0.18, 1.28, 0.24, (-0.06, 0.20)), (0.14, 0.42, 0.92, 0.19, (0.14, -0.22)),
             (-0.28, -0.36, 1.05, 0.20, (0.24, 0.22)), (0.56, 0.28, 0.72, 0.16, (-0.18, -0.12)),
             (-0.56, -0.06, 0.78, 0.17, (0.34, 0.04)))
    for i, (x, z, h, r, lean) in enumerate(outer):
        flame_tongue(p, (x, 0.08, z), h, r, lean, i * 7 + 1, ('skin', 'accent'), 0.12 - 0.02 * i)
    for i, (x, z, h, r) in enumerate(((0.04, 0.04, 0.95, 0.18), (-0.18, -0.10, 0.68, 0.14), (0.24, 0.16, 0.62, 0.14))):
        flame_tongue(p, (x, 0.10, z), h, r, (0.14, 0.04), i * 5 + 40, ('accent', 'eye'), 0.22)
    # Dark soot puffs curling above the flame tips.
    for i, (x, y, z, r) in enumerate(((0.18, 1.75, 0.06, 0.42), (0.48, 2.25, -0.08, 0.54), (0.85, 2.85, 0.12, 0.64))):
        blob(p, V(x, y, z), r, ('hair', 'metal'), 90 + i * 7, squash=0.86, n=6, ao=-0.04 + 0.04 * i)


# ---- Vehicles -----------------------------------------------------------------------------

def tyre(p, x, y, z, r, w, side):
    """A sculpted off-road tyre with a recessed rim dish and bolted hub. Its axle runs along X; `side` is outer."""
    p.prism(V(x - side * w / 2, y, z), V(x + side * w / 2, y, z), r, r, 10, 'hair', up=Y, ao=-0.04)
    p.prism(V(x + side * w / 2, y, z), V(x + side * (w / 2 + 0.018), y, z), r * 0.62, r * 0.52, 8, 'primary', up=Y,
            cap_start=False, ao=0.04)
    p.prism(V(x + side * (w / 2 + 0.016), y, z), V(x + side * (w / 2 + 0.042), y, z), r * 0.28, r * 0.22, 6, 'metal',
            up=Y, cap_start=False, ao=0.08)
    for k in range(5):
        a = k * 2 * pi / 5
        p.box(V(x + side * (w / 2 + 0.022), y + r * 0.42 * sin(a), z + r * 0.42 * cos(a)),
              (0.018, 0.032, 0.032), 'metal', ao=0.06)


def utility_car(p):
    """An open four by four utility car: slatted grille, brush-guarded headlamps, dual-pane screen with wipers,
    bucket seats, steering wheel, pioneer tools, folded top bows, spare wheel and jerrycan. It faces +Z."""
    r = 0.36
    for x in (-0.68, 0.68):
        for z in (-1.05, 1.1):
            tyre(p, x, r, z, r, 0.24, 1 if x > 0 else -1)
    # Chassis rails, axles & bumpers.
    for x in (-0.42, 0.42):
        block(p, x - 0.05, x + 0.05, 0.36, 0.50, -1.55, 1.62, 'metal', -0.08)
    for z in (-1.05, 1.1):
        rod(p, (-0.64, r, z), (0.64, r, z), 0.045, 'metal', n=5)
    p.box((0, 0.52, 1.70), (1.56, 0.11, 0.10), 'metal', ao=0.04)
    for x in (-0.54, 0.54):
        p.box((x, 0.52, 1.76), (0.06, 0.09, 0.08), 'metal', ao=0.08)
        p.box((x, 0.52, -1.66), (0.28, 0.10, 0.08), 'metal', ao=0.02)
    # The tub (hollowed passenger cockpit + side doorways), scuttle and contoured bonnet.
    p.box((0, 0.58, -0.55), (1.36, 0.16, 2.1), 'primary', ao=-0.06)
    for side in (-1, 1):
        p.box((side * 0.64, 0.84, -1.06), (0.10, 0.42, 1.08), 'primary', ao=0.02)
        p.box((side * 0.64, 0.72, 0.02), (0.10, 0.18, 1.08), 'primary', ao=-0.02)
    p.box((0, 0.84, -1.55), (1.38, 0.46, 0.10), 'primary', ao=0.0)
    p.box((0, 0.84, 0.48), (1.36, 0.44, 0.16), 'primary', ao=0.02)
    p.loft([[V(-0.58, 0.60, z), V(0.58, 0.60, z), V(0.56, 1.03 - 0.06 * (z > 1), z), V(-0.56, 1.03 - 0.06 * (z > 1), z)]
            for z in (0.48, 1.62)], 'primary', cap_start=False, cap_end=True, ao=0.04)
    # 7-slot radiator grille, brush-guarded headlamps and blackout marker light.
    for k in range(7):
        gx = -0.33 + k * 0.11
        p.box((gx, 0.79, 1.63), (0.055, 0.25, 0.025), 'eye', ao=-0.08)
    for x in (-0.45, 0.45):
        p.prism(V(x, 0.86, 1.59), V(x, 0.86, 1.70), 0.095, 0.095, 8, 'accent', up=Y, cap_start=False, ao=0.20)
        p.box((x, 0.96, 1.67), (0.20, 0.022, 0.08), 'metal', ao=0.04)
    p.prism(V(-0.70, 0.90, 1.38), V(-0.70, 0.90, 1.50), 0.055, 0.05, 6, 'metal', up=Y, ao=0.06)
    # Flat stepped wings over wheels, fender grab handles and running boards.
    for side in (-1, 1):
        p.box((side * 0.72, 0.82, 1.12), (0.30, 0.055, 0.96), 'secondary', ao=0.04)
        p.box((side * 0.72, 0.72, 1.58), (0.28, 0.18, 0.05), 'secondary', up=V(0, 0.7, 0.7).normalized(), ao=0.02)
        p.box((side * 0.72, 0.82, -1.05), (0.30, 0.055, 0.92), 'secondary', ao=0.04)
        p.box((side * 0.72, 0.50, 0.03), (0.28, 0.04, 1.22), 'secondary', ao=-0.04)
        rod(p, (side * 0.72, 0.98, -1.38), (side * 0.72, 0.98, -0.78), 0.018, 'metal', n=4)
    # Pioneer shovel & axe strapped on the left hull side.
    rod(p, (-0.72, 0.76, -0.52), (-0.72, 0.88, 0.34), 0.022, 'secondary', n=4)
    p.box((-0.73, 0.75, -0.62), (0.04, 0.18, 0.24), 'metal', ao=0.04)
    # Framed split windscreen with wipers and hood latches.
    for x in (-0.63, 0.0, 0.63):
        rod(p, (x, 1.0, 0.45), (x, 1.62, 0.36), 0.028 if x else 0.02, 'secondary', n=4)
    for y, z in ((1.02, 0.45), (1.62, 0.36)):
        rod(p, (-0.64, y, z), (0.64, y, z), 0.028, 'secondary', n=4)
    quad(p, [V(-0.60, 1.04, 0.44), V(0.60, 1.04, 0.44), V(0.60, 1.58, 0.37), V(-0.60, 1.58, 0.37)], 'eye', V(0, 0.15, 1),
         0.10)
    quad(p, [V(0.60, 1.04, 0.44), V(-0.60, 1.04, 0.44), V(-0.60, 1.58, 0.37), V(0.60, 1.58, 0.37)], 'eye', V(0, -0.15, -1),
         0.0)
    for wx in (-0.30, 0.28):
        rod(p, (wx, 1.54, 0.39), (wx + 0.14, 1.24, 0.43), 0.012, 'metal', n=3)
    # Bucket seats, rear bench, spoked steering wheel, gear stick and dashboard gauges.
    for x in (-0.33, 0.33):
        p.box((x, 0.90, -0.05), (0.46, 0.12, 0.46), 'skin', bevel=0.02, ao=0.04)
        p.box((x, 1.22, -0.28), (0.46, 0.50, 0.09), 'skin', bevel=0.02, ao=0.02)
    p.box((0, 0.94, -1.22), (1.14, 0.12, 0.48), 'skin', bevel=0.02, ao=0.04)
    p.box((0, 1.22, -1.44), (1.14, 0.44, 0.08), 'skin', ao=0.02)
    rod(p, (-0.33, 0.88, 0.40), (-0.33, 1.22, 0.15), 0.022, 'metal', n=4)
    p.prism(V(-0.33, 1.21, 0.16), V(-0.33, 1.25, 0.12), 0.18, 0.18, 10, 'hair', up=Y, ao=0.04)
    rod(p, (-0.06, 0.66, 0.16), (-0.04, 1.02, 0.06), 0.015, 'metal', n=3)
    # Folded canvas top bows on rear corners, spare wheel and strapped jerrycan on the tail.
    for side in (-1, 1):
        rod(p, (side * 0.68, 0.92, -1.52), (side * 0.68, 1.06, -0.96), 0.02, 'metal', n=4)
    rod(p, (-0.68, 1.06, -1.52), (0.68, 1.06, -1.52), 0.02, 'metal', n=4)
    p.prism(V(0.32, 0.88, -1.62), V(0.32, 0.88, -1.84), 0.35, 0.35, 10, 'hair', up=Y, ao=0.0)
    p.prism(V(0.32, 0.88, -1.84), V(0.32, 0.88, -1.86), 0.18, 0.15, 6, 'primary', up=Y, cap_start=False, ao=0.06)
    p.box((-0.36, 0.86, -1.72), (0.30, 0.44, 0.17), 'secondary', bevel=0.02, ao=0.02)
    p.box((-0.36, 0.86, -1.72), (0.33, 0.06, 0.19), 'metal', ao=0.04)
    # Pale recognition star disc on the bonnet.
    disc = [V(0.22 * cos(k * pi / 4), 1.03, 1.05 + 0.22 * sin(k * pi / 4)) for k in range(8)]
    p.face([p.vert(v) for v in disc], 'accent', toward=Y, ao=0.1)


def motorcycle_combo(p):
    """A despatch motorcycle with a sidecar on its right. It faces +Z."""
    for z in (-0.7, 0.72):
        tyre(p, 0.0, 0.32, z, 0.32, 0.12, -1)
    tyre(p, 0.95, 0.28, 0.05, 0.28, 0.12, 1)
    p.box((0, 0.62, 0.0), (0.24, 0.3, 0.9), 'primary', bevel=0.03, ao=0.02)
    p.box((0, 0.85, -0.25), (0.26, 0.1, 0.5), 'hair', ao=0.04)
    p.box((0, 0.72, 0.34), (0.3, 0.22, 0.38), 'primary', ao=0.06)
    rod(p, (0, 0.6, 0.6), (0, 0.32, 0.74), 0.03, 'metal', n=3)
    rod(p, (0, 0.85, 0.55), (0, 1.05, 0.6), 0.025, 'metal', n=3)
    rod(p, (-0.32, 1.05, 0.6), (0.32, 1.05, 0.6), 0.02, 'metal', n=3)
    p.prism(V(0, 0.95, 0.6), V(0, 0.95, 0.7), 0.07, 0.07, 6, 'accent', up=Y, cap_start=False, ao=0.2)
    rod(p, (0.12, 0.35, -0.2), (0.14, 0.36, -0.9), 0.04, 'metal', n=4)
    # The sidecar tub: a boat-shaped shell with a cushion and a spare.
    rings = []
    for z, w, h in ((-0.7, 0.22, 0.55), (-0.3, 0.32, 0.72), (0.25, 0.3, 0.72), (0.7, 0.12, 0.6)):
        rings.append([V(0.95 - w, 0.42, z), V(0.95 + w, 0.42, z), V(0.95 + w, 0.42 + h * 0.6, z),
                      V(0.95 - w, 0.42 + h * 0.6, z)])
    p.loft(rings, 'secondary', cap_start=True, tip_end=V(0.95, 0.66, 0.95), ao=0.02)
    p.box((0.95, 0.86, -0.15), (0.44, 0.06, 0.6), 'skin', ao=0.04)
    rod(p, (0.1, 0.42, -0.4), (0.8, 0.42, -0.4), 0.025, 'metal', n=3)
    rod(p, (0.1, 0.42, 0.4), (0.8, 0.42, 0.4), 0.025, 'metal', n=3)


def room_wreckage(p):
    """Shell damage on a room floor, 1.8 x 1.2 m: fallen plaster and lath, an overturned chair, a dropped frame
    and loose papers. Put it on the floor of a furnished room."""
    for i in range(9):
        x, z = wob(i * 13 + 3, 0.8), wob(i * 17 + 5, 0.5)
        yaw = wob(i * 7, pi)
        p.box(V(x, 0.03, z), (0.26 + 0.1 * (i % 3), 0.06, 0.18), 'skin' if i % 3 else 'primary',
              right=V(cos(yaw), wob(i, 0.2), sin(yaw)).normalized(), ao=wob(i * 3, 0.08))
    # A lath panel from the ceiling lies on its edge against the chair.
    p.box(V(-0.35, 0.22, -0.1), (0.9, 0.04, 0.55), 'secondary', right=V(1, 0, 0.2).normalized(),
          up=V(0.0, 0.55, 1.0).normalized(), ao=-0.04)
    # The overturned chair: seat on its side, legs toward +X.
    p.box(V(0.45, 0.22, 0.2), (0.42, 0.42, 0.05), 'secondary', ao=0.02)
    p.box(V(0.45, 0.02, 0.0), (0.42, 0.05, 0.42), 'secondary', ao=-0.02)
    for dz in (-0.17, 0.17):
        rod(p, (0.47, 0.06, 0.2 + dz), (0.9, 0.06, 0.2 + dz), 0.02, 'secondary', n=3)
    # A dropped picture frame and loose papers.
    quad(p, [V(-0.7, 0.012, 0.35), V(-0.3, 0.012, 0.3), V(-0.28, 0.012, 0.6), V(-0.68, 0.012, 0.64)], 'accent', Y, 0.04)
    quad(p, [V(-0.62, 0.016, 0.4), V(-0.36, 0.016, 0.37), V(-0.35, 0.016, 0.56), V(-0.6, 0.016, 0.58)], 'eye', Y, 0.12)
    for i in range(4):
        x, z = 0.1 + wob(i * 29, 0.5), wob(i * 31, 0.45)
        a = wob(i * 37, pi)
        quad(p, [V(x, 0.008, z), V(x + 0.2 * cos(a), 0.008, z + 0.2 * sin(a)),
                 V(x + 0.2 * cos(a) - 0.14 * sin(a), 0.008, z + 0.2 * sin(a) + 0.14 * cos(a)),
                 V(x - 0.14 * sin(a), 0.008, z + 0.14 * cos(a))], 'hair', Y, 0.2)


# ---- Registry -------------------------------------------------------------------------

ENVIRONMENT_PROPS = [
    entry('townhouse_three', 'Three Storey Terrace House Body', townhouse_body, 3, 'house'),
    entry('townhouse_three_shop', 'Three Storey Shop House Body', townhouse_body, 3, 'shop'),
    entry('townhouse_four', 'Four Storey Terrace House Body', townhouse_body, 4, 'house'),
    entry('townhouse_four_shelled', 'Shell Holed Four Storey House Body', townhouse_body, 4, 'house', (2, 2)),
    entry('townhouse_three_shelled', 'Shell Holed Three Storey Shop Body', townhouse_body, 3, 'shop', (1, 0)),
    entry('trim_three', 'Three Storey Stone Trim and Shutters', townhouse_trim, 3, 'house'),
    entry('trim_three_shop', 'Three Storey Shopfront and Shutters', townhouse_trim, 3, 'shop'),
    entry('trim_four', 'Four Storey Stone Trim and Shutters', townhouse_trim, 4, 'house'),
    entry('trim_four_shelled', 'Shell Holed Four Storey Trim', townhouse_trim, 4, 'house', ((2, 2),)),
    entry('trim_three_shop_shelled', 'Shell Holed Shopfront Trim', townhouse_trim, 3, 'shop', ((1, 0),)),
    entry('street_crater', 'Shell Hole in Cobbles', street_crater),
    entry('debris_litter', 'Battle Litter Patch', debris_scatter, 1),
    entry('debris_litter_b', 'Battle Litter Patch B', debris_scatter, 2),
    entry('rubble_drift', 'Fallen Masonry Drift', rubble_drift),
    entry('tree_oak', 'Spreading Field Oak', tree_oak),
    entry('tree_autumn', 'Autumn Beech', tree_autumn),
    entry('tree_poplar', 'Lombardy Poplar', tree_poplar),
    entry('tree_dead', 'Shell Blasted Tree', tree_dead),
    entry('treeline_backdrop', 'Woodland Belt Backdrop', treeline_backdrop),
    entry('town_backdrop', 'Town Roofline Backdrop', town_backdrop),
    entry('signpost_cluster', 'Military Direction Post', signpost_cluster),
    entry('poster_wall', 'War Poster Hoarding', poster_wall),
    entry('banner_pair', 'Hanging Wall Banners', banner_pair),
    entry('checkpoint_post', 'Sandbagged Barrier Checkpoint', checkpoint_post),
    entry('sandbag_revetment', 'Sandbag Blast Wall', sandbag_revetment),
    entry('lattice_mast', 'Braced Radio Mast', lattice_mast),
    entry('utility_car', 'Open Four by Four Utility Car', utility_car),
    entry('motorcycle_combo', 'Despatch Motorcycle and Sidecar', motorcycle_combo),
    entry('room_wreckage', 'Shelled Room Floor Wreckage', room_wreckage),
]
