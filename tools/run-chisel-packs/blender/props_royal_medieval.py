"""Royal Court expansion props for `run-chisel-medieval`:
throne room set, animated state carriage, royal banners, and treasure hall.

The set uses turned posts, arched outlines, draped cloth, and heraldic marks. A flat box stays
only where the real object is a flat block (a step, a shelf, a slab).
"""

from __future__ import annotations

import math
from mathutils import Matrix

from build_props import ease, make_contract, sample_prop_clip, spike
from props_siege_rigged_medieval import _spoked_wheel
import polycraft as pc
import polykit as pk
from polykit import V, X, Y, Z
from softkit import aim, crystal, decal, orb, pillow, puffy_slab, stroke, torus


def _block(p, x, z, y0, y1, w, d, region, **opts):
    p.box(V(x, (y0 + y1) * 0.5, z), (w, y1 - y0, d), region, **opts)


def _turned_post(p, x, z, y0, y1, radius, region='metal', *, n=6, knops=(0.5,), finial=True, ao=0.08):
    """A turned post: a foot, a shaft with ring knops, and a ball finial with a point."""
    span = y1 - y0
    rows = [(radius * 1.5, y0), (radius * 1.5, y0 + span * 0.03), (radius, y0 + span * 0.07)]
    for t in knops:
        y = y0 + span * t
        rows += [(radius * 0.92, y - radius * 1.2), (radius * 1.5, y), (radius * 0.92, y + radius * 1.2)]
    rows += [(radius * 0.9, y1 - radius * 1.4), (radius * 1.5, y1 - radius * 0.4), (radius * 1.2, y1)]
    p.lathe(rows, n, region, center=(x, 0, z), cap_start=True, cap_end=True, ao=ao)
    if finial:
        orb(p, (x, y1 + radius * 1.1, z), radius * 1.3, radius * 1.3, n, region, stacks=3, ao=ao + 0.04)
        spike(p, V(x, y1 + radius * 2.0, z), V(x, y1 + radius * 5.2, z), radius * 0.6, region, n=4, up=Z, ao=ao + 0.06)


def _crown(p, x, y, z, radius, *, band='metal', gem='accent', cap=None, points=8, arches=False, ao=0.14):
    """A crown: a band with gems, points with ball tips, and optional arches with an orb on top."""
    height = radius * 0.62
    p.lathe([(radius * 0.96, y), (radius * 1.04, y + height * 0.14), (radius * 1.04, y + height * 0.44), (radius, y + height * 0.56)],
            points, band, center=(x, 0, z), ao=ao)
    if cap:
        p.lathe([(radius * 0.94, y + height * 0.40), (radius * 0.78, y + height * 1.05), (radius * 0.36, y + height * 1.40)], points, cap,
                center=(x, 0, z), cap_end=True, ao=0.04)
    for k in range(points):
        angle = math.tau * (k + 0.5) / points
        ca, sa = math.cos(angle), math.sin(angle)
        tall = k % 2 == 0
        tip = V(x + ca * radius * 1.10, y + height * (1.50 if tall else 1.05), z + sa * radius * 1.10)
        spike(p, V(x + ca * radius, y + height * 0.50, z + sa * radius), tip, radius * 0.22, band, n=4, up=Y, ao=ao + 0.02)
        if tall:
            orb(p, (tip.x, tip.y, tip.z), radius * 0.11, radius * 0.11, 4, gem, stacks=2, ao=0.20)
        decal(p, V(x + ca * radius * 1.0, y + height * 0.29, z + sa * radius * 1.0), V(ca, 0, sa), Y, radius * 0.20, height * 0.22,
              gem if tall else 'eye', ao=0.18, lift=radius * 0.045)
    if arches:
        top = y + height * 2.0
        for k in range(4):
            angle = math.tau * k / 4 + math.pi / points
            ca, sa = math.cos(angle), math.sin(angle)
            p.tube([V(x + ca * radius, y + height * 0.5, z + sa * radius), V(x + ca * radius * 0.86, y + height * 1.5, z + sa * radius * 0.86),
                    V(x, top, z)], [radius * 0.09] * 3, 4, band, up=V(-sa, 0, ca), ao=ao)
        orb(p, (x, top + radius * 0.16, z), radius * 0.2, radius * 0.2, 5, band, stacks=3, ao=ao + 0.04)
        p.box(V(x, top + radius * 0.50, z), (radius * 0.09, radius * 0.40, radius * 0.09), band, ao=ao + 0.06)
        p.box(V(x, top + radius * 0.54, z), (radius * 0.30, radius * 0.09, radius * 0.09), band, ao=ao + 0.06)


def _shield(p, centre, width, height, region, *, normal=Z, depth=0.04, charge='metal', ao=0.08):
    """A heater shield on a surface that faces +Z or -Z, with a chevron and a boss."""
    side = 1.0 if normal.z >= 0 else -1.0
    w, h = width / 2, height / 2
    outline = [V(centre.x + side * dx, centre.y + dy, centre.z) for dx, dy in
               ((-w, h), (w, h), (w, -h * 0.05), (w * 0.62, -h * 0.62), (0.0, -h), (-w * 0.62, -h * 0.62), (-w, -h * 0.05))]
    p.slab(outline, depth, region, normal=normal, shrink=0.86, ao=ao)
    face = centre.z + side * depth
    apex = V(centre.x, centre.y + h * 0.10, face)
    for dx in (-1, 1):
        stroke(p, V(centre.x + dx * w * 0.62, centre.y - h * 0.42, face), apex, normal, height * 0.11, charge, ao=0.14, lift=0.004)
    with p.placed(aim(V(centre.x, centre.y + h * 0.50, face), normal)):
        p.lathe([(width * 0.13, 0.0), (width * 0.09, width * 0.06)], 6, charge, cap_end=True, ao=0.16)


def _flame(p, x, y, z, size, *, outer='eye', ao=0.28):
    """A candle or torch flame: a wide base that narrows to a bent tip."""
    p.lathe([(size * 0.34, y), (size * 0.50, y + size * 0.42), (size * 0.30, y + size * 0.95)], 5, outer, center=(x, 0, z),
            cap_start=True, tip_end=V(x + size * 0.10, y + size * 1.55, z), ao=ao)


# ==========================================================================
# THRONE & THRONE ROOM SET
# ==========================================================================

def prop_royal_throne(p):
    """Sovereign throne: a pointed-arch back with tufted velvet, scroll arms, turned posts, and a crown crest."""
    # Stepped marble plinth with gold nosing.
    _block(p, 0.0, 0.0, 0.0, 0.08, 1.18, 1.04, 'skin', bevel=0.016, ao=-0.08)
    _block(p, 0.0, -0.01, 0.08, 0.15, 1.06, 0.92, 'skin', bevel=0.014, ao=-0.04)
    decal(p, V(0.0, 0.115, 0.451), Z, Y, 1.00, 0.03, 'metal', ao=0.10, lift=0.003)
    # Seat frame with a carved gold apron and paw feet.
    _block(p, 0.0, -0.02, 0.19, 0.46, 0.94, 0.80, 'secondary', bevel=0.016, ao=-0.04)
    pc.fretwork_band(p, V(0.0, 0.33, 0.38), Z, Y, 0.74, 0.16, depth=0.03, cells=4, region='metal', inner='primary')
    for sx in (-0.42, 0.42):
        for sz in (-0.36, 0.33):
            p.lathe([(0.075, 0.15), (0.085, 0.19), (0.06, 0.22)], 6, 'metal', center=(sx, 0, sz), cap_end=True, ao=0.08)
    # Velvet cushion with gold piping and tuft marks.
    pillow(p, V(0.0, 0.53, 0.02), (0.80, 0.15, 0.70), 'accent', soft=0.05, corner=0.06, ao=0.06)
    for sx in (-0.18, 0.18):
        for sz in (-0.14, 0.18):
            decal(p, V(sx, 0.606, sz), Y, V(1, 0, 1), 0.045, 0.045, 'metal', ao=0.12, lift=0.003)
    decal(p, V(0.0, 0.53, 0.371), Z, Y, 0.66, 0.02, 'metal', ao=0.12, lift=0.003)
    # Scroll arms: a side panel, a curved arm rail, a turned front post, and a gold ball grip.
    for sx in (-1, 1):
        _block(p, sx * 0.45, -0.02, 0.46, 0.84, 0.08, 0.70, 'primary', bevel=0.012, ao=0.02)
        p.plate(V(sx * 0.49, 0.65, -0.02), X * sx, Y, 0.46, 0.20, 0.014, 'accent', shrink=0.84, ao=0.06)
        p.tube([V(sx * 0.45, 1.04, -0.34), V(sx * 0.45, 0.94, -0.06), V(sx * 0.45, 0.90, 0.24), V(sx * 0.45, 0.94, 0.40),
                V(sx * 0.45, 0.86, 0.47)], [(0.065, 0.04)] * 5, 4, 'primary', up=X, phase=math.pi / 4, squareness=0.6, ao=0.04)
        p.lathe([(0.055, 0.46), (0.045, 0.56), (0.065, 0.68), (0.04, 0.80), (0.05, 0.88)], 6, 'metal', center=(sx * 0.45, 0, 0.37),
                ao=0.08)
        orb(p, (sx * 0.45, 0.88, 0.46), 0.085, 0.085, 6, 'metal', stacks=3, ao=0.14)
    # Pointed-arch back board, velvet panel, gold arch moulding, and tuft marks.
    arch = [(-0.42, 0.46), (0.42, 0.46), (0.42, 1.60), (0.33, 1.94), (0.0, 2.24), (-0.33, 1.94), (-0.42, 1.60)]
    puffy_slab(p, [V(x, y, -0.36) for x, y in arch], 0.07, 'primary', shrink=0.94, ao=0.02)
    centre_y = 1.36
    p.slab([V(x * 0.80, centre_y + (y - centre_y) * 0.84, -0.292) for x, y in arch], 0.032, 'accent', normal=Z, shrink=0.90, ao=0.06)
    p.tube([V(x * 0.86, centre_y + (y - centre_y) * 0.90, -0.275) for x, y in (arch[1:] + arch[:1])], [0.026] * 7, 4, 'metal',
           up=Z, ao=0.12)
    for row, y in enumerate((0.92, 1.18, 1.44, 1.70)):
        for k in range(2 if row % 2 else 3):
            x = (k - 0.5) * 0.26 if row % 2 else (k - 1) * 0.26
            decal(p, V(x, y, -0.258), Z, V(1, 1, 0), 0.04, 0.04, 'metal', ao=0.12, lift=0.003)
    # Turned back posts, and a crown crest with rays at the top of the arch.
    for sx in (-1, 1):
        _turned_post(p, sx * 0.50, -0.36, 0.15, 2.04, 0.05, knops=(0.30, 0.62))
    for k in range(5):
        angle = math.radians(30 + 30 * k)
        spike(p, V(math.cos(angle) * 0.16, 2.18 + math.sin(angle) * 0.10, -0.40),
              V(math.cos(angle) * 0.44, 2.18 + math.sin(angle) * 0.36, -0.40), 0.05, 'metal', n=4, up=Z, flat=0.4, ao=0.12)
    _crown(p, 0.0, 2.16, -0.30, 0.13, cap='accent', points=6)


def prop_royal_throne_dais(p):
    """4.0m x 3.2m stepped marble throne dais: a carpet with gold borders, stair rods, turned posts, and velvet ropes."""
    _block(p, 0.0, 0.0, 0.0, 0.16, 4.00, 3.20, 'primary', bevel=0.018, ao=-0.06)
    _block(p, 0.0, -0.18, 0.16, 0.32, 3.56, 2.84, 'skin', bevel=0.016, ao=-0.02)
    _block(p, 0.0, -0.36, 0.32, 0.48, 3.12, 2.48, 'skin', bevel=0.016, ao=0.04)
    # Gold nosing on each step front, and an inlay border on the top.
    for y, z in ((0.14, 1.601), (0.30, 1.241), (0.46, 0.881)):
        decal(p, V(0.0, y, z), Z, Y, 3.0 if y > 0.2 else 3.8, 0.022, 'metal', ao=0.10, lift=0.003)
    for sx in (-1.30, 1.30):
        decal(p, V(sx, 0.481, -0.36), Y, Z, 0.05, 2.10, 'metal', ao=0.08, lift=0.003)
    decal(p, V(0.0, 0.481, -1.44), Y, X, 0.05, 2.65, 'metal', ao=0.08, lift=0.003)
    # Carpet down the three steps, with gold border lines and a fringe at the foot.
    for y0, z, depth in ((0.48, -0.36, 2.46), (0.32, 1.06, 0.38), (0.16, 1.42, 0.38)):
        _block(p, 0.0, z, y0, y0 + 0.03, 1.56, depth, 'accent', ao=0.06 - (0.48 - y0) * 0.1)
        for sx in (-0.68, 0.68):
            decal(p, V(sx, y0 + 0.031, z), Y, Z, 0.06, depth - 0.02, 'metal', ao=0.12, lift=0.002)
    for k in range(9):
        p.box(V(-0.72 + k * 0.18, 0.168, 1.64), (0.04, 0.012, 0.07), 'metal', ao=0.12)
    for sy, sz in ((0.36, 0.875), (0.20, 1.235)):
        p.tube([V(-0.84, sy, sz), V(0.84, sy, sz)], [0.02, 0.02], 5, 'metal', up=Y, ao=0.12)
        for sx in (-0.86, 0.86):
            orb(p, (sx, sy, sz), 0.035, 0.035, 5, 'metal', stacks=2, ao=0.14)
    # Four turned corner posts, with a velvet rope on each side.
    for sx in (-1.42, 1.42):
        for sz in (-1.42, 0.72):
            _turned_post(p, sx, sz, 0.48, 1.18, 0.05, knops=(0.5,), finial=False)
            orb(p, (sx, 1.24, sz), 0.075, 0.075, 6, 'metal', stacks=3, ao=0.14)
        pc.catenary_strand(p, V(sx, 1.12, -1.42), V(sx, 1.12, 0.72), 0.26, radius=0.03, segments=6, region='accent')


def _column(p, x, z, y0, y1, radius, *, n=8, shaft='metal', base='skin'):
    """A round column: a block base, a ringed shaft, and a flared capital."""
    _block(p, x, z, y0, y0 + 0.22, radius * 3.6, radius * 3.6, base, bevel=0.02, ao=-0.06)
    p.lathe([(radius * 1.5, y0 + 0.22), (radius * 1.5, y0 + 0.28), (radius * 1.05, y0 + 0.36), (radius * 0.86, y1 - 0.34),
             (radius * 1.2, y1 - 0.26), (radius * 0.92, y1 - 0.20), (radius * 1.6, y1 - 0.04), (radius * 1.6, y1)], n, shaft,
            center=(x, 0, z), cap_end=True, ao=0.06)


def prop_royal_throne_canopy(p):
    """3.8m throne canopy: four ringed columns, a gold cornice with a pointed valance, a tent roof, and pleated drapes."""
    for sx in (-1.28, 1.28):
        for sz in (-1.04, 1.04):
            _column(p, sx, sz, 0.0, 3.08, 0.085)
    _block(p, 0.0, 0.0, 3.06, 3.24, 2.86, 2.38, 'metal', bevel=0.025, ao=0.08)
    # Pointed valance below the cornice on the front and the two sides.
    for k in range(7):
        x = -1.08 + k * 0.36
        for z, normal in ((1.15, Z), (-1.15, -Z)):
            p.slab([V(x - 0.17, 3.07, z), V(x + 0.17, 3.07, z), V(x, 2.76, z)], 0.02, 'accent', normal=normal, shrink=0.86, back=True,
                   ao=0.04)
            orb(p, (x, 2.73, z), 0.035, 0.035, 4, 'metal', stacks=2, ao=0.14)
    for k in range(5):
        z = -0.80 + k * 0.40
        for x, normal in ((1.39, X), (-1.39, -X)):
            p.slab([V(x, 3.07, z - 0.19), V(x, 3.07, z + 0.19), V(x, 2.76, z)], 0.02, 'accent', normal=normal, shrink=0.86, back=True,
                   ao=0.04)
    # Tent roof: three sections that curve in to a crown finial.
    p.loft([pk.rect_ring(V(0.0, 3.24, 0.0), X, Z, 1.32, 1.08, 0.10), pk.rect_ring(V(0.0, 3.40, 0.0), X, Z, 1.06, 0.86, 0.14),
            pk.rect_ring(V(0.0, 3.62, 0.0), X, Z, 0.52, 0.42, 0.10), pk.rect_ring(V(0.0, 3.74, 0.0), X, Z, 0.22, 0.20, 0.05)], 'accent',
           cap_end=True, band_ao=[0.02, 0.06, 0.10], ao=0.06)
    for sx, sz in ((1.19, 0.97), (-1.19, 0.97), (-1.19, -0.97), (1.19, -0.97)):
        p.tube([V(sx, 3.25, sz), V(sx * 0.80, 3.41, sz * 0.80), V(sx * 0.36, 3.63, sz * 0.36), V(sx * 0.14, 3.75, sz * 0.14)],
               [0.03] * 4, 4, 'metal', up=Y, ao=0.12)
    _crown(p, 0.0, 3.74, 0.0, 0.17, cap=None, points=6, arches=True)
    # Pleated back curtain with a gold hem, and tied drapes at the two front columns.
    pleats = 12
    rows = []
    for y, spread in ((3.06, 1.0), (1.70, 0.985), (0.24, 1.0)):
        rows.append([V((-1.17 + 2.34 * k / pleats) * spread, y, -0.98 + (0.055 if k % 2 else -0.02)) for k in range(pleats + 1)])
    p.loft(rows, 'accent', closed=False, toward=Z, two_sided=True, thickness=0.01, inner_ao=-0.14, band_ao=[0.0, -0.04])
    _block(p, 0.0, -0.93, 0.24, 0.40, 2.36, 0.03, 'metal', ao=0.10)
    for sx in (-1, 1):
        p.loft([pk.rect_ring(V(sx * 1.16, 3.04, 0.96), X, Z, 0.17, 0.09, 0.03), pk.rect_ring(V(sx * 1.21, 1.72, 0.96), X, Z, 0.085, 0.07, 0.02),
                pk.rect_ring(V(sx * 1.15, 0.26, 0.96), X, Z, 0.19, 0.10, 0.03)], 'accent', cap_start=True, cap_end=True, ao=0.02)
        torus(p, V(sx * 1.21, 1.72, 0.96), Y, 0.10, 0.03, 6, 'metal', ao=0.12)
        orb(p, (sx * 1.08, 1.58, 1.04), 0.045, 0.06, 5, 'metal', stacks=2, ao=0.14)


def prop_royal_carpet_runner(p):
    """2.0m x 4.0m royal carpet runner: a gold border, a row of gold diamonds, and a fringe at each end."""
    _block(p, 0.0, 0.0, 0.0, 0.028, 1.88, 3.86, 'accent', bevel=0.006, ao=0.04)
    for sx in (-0.80, 0.80):
        decal(p, V(sx, 0.028, 0.0), Y, Z, 0.10, 3.76, 'metal', ao=0.10, lift=0.004)
        decal(p, V(sx * 0.86, 0.028, 0.0), Y, Z, 0.022, 3.56, 'metal', ao=0.08, lift=0.004)
    for sz in (-1.82, 1.82):
        decal(p, V(0.0, 0.028, sz), Y, Z, 1.70, 0.10, 'metal', ao=0.10, lift=0.004)
    for k in range(5):
        z = -1.36 + k * 0.68
        decal(p, V(0.0, 0.028, z), Y, V(1, 0, 1), 0.30, 0.30, 'metal', ao=0.12, lift=0.004)
        decal(p, V(0.0, 0.028, z), Y, V(1, 0, 1), 0.17, 0.17, 'accent', ao=0.02, lift=0.008)
    for end in (-1, 1):
        for k in range(12):
            p.box(V(-0.825 + k * 0.15, 0.012, end * 1.965), (0.05, 0.016, 0.07), 'metal', ao=0.12)


def prop_royal_throne_pillar(p):
    """3.8m fluted throne-hall column: a moulded base, a gold leaf capital, a shield, and two torches."""
    _block(p, 0.0, 0.0, 0.0, 0.30, 0.86, 0.86, 'skin', bevel=0.03, ao=-0.08)
    p.lathe([(0.40, 0.30), (0.40, 0.38), (0.33, 0.46), (0.36, 0.52), (0.28, 0.62)], 8, 'primary', ao=-0.02)
    shaft = [(0.27, 0.62), (0.25, 1.90), (0.24, 3.20)]
    p.lathe(shaft, 8, 'skin', band_ao=[0.0, 0.04])
    for k in range(8):
        angle = math.radians(45 * k)
        radius = 0.25 * math.cos(math.pi / 8)
        for y0, y1 in ((0.78, 3.08),):
            decal(p, V(math.cos(angle) * radius, (y0 + y1) / 2, math.sin(angle) * radius), V(math.cos(angle), 0, math.sin(angle)), Y,
                  0.07, y1 - y0, 'primary', ao=-0.08, lift=0.004)
    # Gold capital: a ring, eight leaf points, and a square slab.
    p.lathe([(0.25, 3.20), (0.30, 3.26), (0.27, 3.32), (0.40, 3.52), (0.40, 3.58)], 8, 'metal', cap_end=True, ao=0.10)
    for k in range(8):
        angle = math.radians(45 * k + 22.5)
        ca, sa = math.cos(angle), math.sin(angle)
        spike(p, V(ca * 0.28, 3.30, sa * 0.28), V(ca * 0.46, 3.54, sa * 0.46), 0.07, 'metal', n=4, up=Y, flat=0.5, ao=0.14)
    _block(p, 0.0, 0.0, 3.58, 3.80, 0.94, 0.94, 'skin', bevel=0.03, ao=0.04)
    # Shield on +Z, and one torch on +Z and one on -Z.
    _shield(p, V(0.0, 1.98, 0.235), 0.36, 0.46, 'accent', depth=0.045)
    for side in (-1, 1):
        zc = side * 0.42
        p.tube([V(0.0, 2.46, side * 0.22), V(0.0, 2.48, side * 0.36), V(0.0, 2.56, zc)], [0.03, 0.03, 0.035], 4, 'metal', up=X, ao=0.04)
        p.lathe([(0.04, 2.54), (0.085, 2.66), (0.095, 2.72), (0.07, 2.72)], 6, 'metal', center=(0, 0, zc), cap_end=True, ao=0.08)
        _flame(p, 0.0, 2.72, zc, 0.19)


def prop_royal_throne_wall(p):
    """4.0m x 3.8m throne-room wall: a pointed stained-glass window with tracery, blind arches, and a dentil cornice."""
    _block(p, 0.0, 0.0, 0.0, 0.46, 4.00, 0.56, 'primary', bevel=0.02, ao=-0.08)
    for sx in (-1.38, 1.38):
        _block(p, sx, 0.0, 0.46, 3.46, 1.24, 0.46, 'skin', bevel=0.018, ao=0.0)
        for side in (-1, 1):
            # Blind pointed arch panel with a gold line on each pier face.
            p.slab([V(sx - 0.36, 0.86, side * 0.23), V(sx + 0.36, 0.86, side * 0.23), V(sx + 0.36, 2.40, side * 0.23),
                    V(sx, 2.96, side * 0.23), V(sx - 0.36, 2.40, side * 0.23)], 0.03, 'primary', normal=Z * side, shrink=0.90, ao=-0.02)
            stroke(p, V(sx - 0.20, 1.04, side * 0.26), V(sx - 0.20, 2.32, side * 0.26), Z * side, 0.03, 'metal', ao=0.08, lift=0.004)
            stroke(p, V(sx + 0.20, 1.04, side * 0.26), V(sx + 0.20, 2.32, side * 0.26), Z * side, 0.03, 'metal', ao=0.08, lift=0.004)
    _block(p, 0.0, 0.0, 0.46, 1.04, 1.56, 0.46, 'skin', bevel=0.015, ao=-0.02)
    _block(p, 0.0, 0.03, 1.00, 1.08, 1.64, 0.56, 'primary', bevel=0.012, ao=0.04)
    _block(p, 0.0, 0.0, 3.08, 3.46, 1.56, 0.48, 'skin', bevel=0.018, ao=0.04)
    # Window: glass, stone spandrels that make the opening pointed, and gold tracery bars.
    _block(p, 0.0, 0.0, 1.04, 3.08, 1.50, 0.08, 'eye', ao=0.12)
    for sx in (-1, 1):
        p.loft([[V(sx * 0.76, 2.36, z), V(sx * 0.76, 3.08, z), V(sx * 0.06, 3.08, z)] for z in (-0.10, 0.10)], 'skin', cap_start=True,
               cap_end=True, ao=0.06)
        p.tube([V(sx * 0.74, 2.34, 0.0), V(sx * 0.02, 3.08, 0.0)], [(0.05, 0.14)] * 2, 4, 'metal', up=Z, phase=math.pi / 4,
               squareness=0.6, ao=0.06)
        p.tube([V(sx * 0.37, 1.08, 0.0), V(sx * 0.37, 2.72, 0.0)], [(0.03, 0.09)] * 2, 4, 'metal', up=Z, phase=math.pi / 4,
               squareness=0.6, ao=0.06)
    _block(p, 0.0, 0.0, 1.08, 3.00, 0.08, 0.22, 'metal', ao=0.06)
    _block(p, 0.0, 0.0, 1.98, 2.06, 1.48, 0.20, 'metal', ao=0.06)
    # Coloured panes: marks on the two faces of the glass.
    for side in (-1, 1):
        for x, y, region in ((-0.56, 1.52, 'accent'), (-0.19, 1.52, 'metal'), (0.19, 1.52, 'accent'), (0.56, 1.52, 'metal'),
                             (-0.56, 2.30, 'metal'), (-0.19, 2.42, 'accent'), (0.19, 2.42, 'metal'), (0.56, 2.30, 'accent')):
            decal(p, V(x, y, side * 0.04), Z * side, V(1, 1, 0), 0.20, 0.20, region, ao=0.14, lift=0.004)
    # Gold frieze with dentil blocks, and the top course.
    _block(p, 0.0, 0.0, 3.46, 3.64, 4.04, 0.58, 'metal', bevel=0.02, ao=0.08)
    for k in range(13):
        for side in (-1, 1):
            p.box(V(-1.80 + k * 0.30, 3.41, side * 0.25), (0.16, 0.09, 0.08), 'skin', ao=0.02)
    _block(p, 0.0, 0.0, 3.64, 3.82, 4.04, 0.62, 'skin', bevel=0.02, ao=0.04)


def prop_royal_candelabra(p):
    """Standing royal candelabra: three paw feet, a turned stem, four S-curve arms with drip pans, and five flames."""
    for k in range(3):
        angle = math.radians(120 * k + 30)
        ca, sa = math.cos(angle), math.sin(angle)
        p.tube([V(ca * 0.08, 0.22, sa * 0.08), V(ca * 0.24, 0.14, sa * 0.24), V(ca * 0.34, 0.03, sa * 0.34)], [0.04, 0.035, 0.045], 4,
               'metal', up=Y, cap_end=True, ao=0.06)
    p.lathe([(0.13, 0.16), (0.15, 0.22), (0.06, 0.32), (0.04, 0.60), (0.085, 0.70), (0.04, 0.80), (0.035, 1.22), (0.075, 1.30),
             (0.035, 1.38), (0.04, 1.56), (0.11, 1.64), (0.09, 1.67)], 8, 'metal', cap_start=True, cap_end=True, ao=0.08)
    p.lathe([(0.032, 1.67), (0.030, 1.94)], 6, 'skin', cap_end=True, ao=0.10)
    _flame(p, 0.0, 1.94, 0.0, 0.10)
    for angle_deg in (0, 90, 180, 270):
        angle = math.radians(angle_deg)
        dx, dz = math.cos(angle), math.sin(angle)
        p.tube([V(dx * 0.03, 1.46, dz * 0.03), V(dx * 0.14, 1.40, dz * 0.14), V(dx * 0.26, 1.48, dz * 0.26), V(dx * 0.30, 1.62, dz * 0.30),
                V(dx * 0.30, 1.70, dz * 0.30)], [0.022, 0.020, 0.018, 0.017, 0.017], 4, 'metal', up=V(-dz, 0, dx), ao=0.08)
        cx, cz = dx * 0.30, dz * 0.30
        p.lathe([(0.03, 1.69), (0.07, 1.72), (0.06, 1.745)], 6, 'metal', center=(cx, 0, cz), cap_end=True, ao=0.10)
        p.lathe([(0.026, 1.745), (0.024, 1.91)], 6, 'skin', center=(cx, 0, cz), cap_end=True, ao=0.08)
        _flame(p, cx, 1.91, cz, 0.085)


# ==========================================================================
# RIGGED / ANIMATED ROYAL CARRIAGE
# ==========================================================================

# Side outline of the coach body in (z, y): rear wall, curved belly, front wall.
_COACH_PROFILE = ((-1.12, 2.14), (-1.12, 1.36), (-1.02, 1.00), (-0.82, 0.77), (-0.52, 0.65), (-0.17, 0.61), (0.18, 0.65),
                  (0.48, 0.77), (0.68, 1.00), (0.78, 1.36), (0.78, 2.14))


def _coach_lantern(part, x, y, z):
    part.lathe([(0.05, y - 0.16), (0.085, y - 0.12), (0.085, y - 0.10)], 6, 'metal', center=(x, 0, z), cap_start=True, ao=0.08)
    part.lathe([(0.07, y - 0.10), (0.08, y + 0.08)], 6, 'eye', center=(x, 0, z), ao=0.24)
    part.lathe([(0.10, y + 0.08), (0.06, y + 0.15), (0.02, y + 0.17)], 6, 'metal', center=(x, 0, z), cap_end=True, ao=0.10)


def prop_royal_carriage(part):
    """Royal state coach: a curved body with gold mouldings, glass windows, a domed roof with a crown, lanterns, and C-springs."""
    contract = make_contract(
        ['root', 'chassis', 'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr', 'door_l', 'door_r'],
        {
            'root': None,
            'chassis': 'root',
            'wheel_fl': 'root',
            'wheel_fr': 'root',
            'wheel_rl': 'root',
            'wheel_rr': 'root',
            'door_l': 'chassis',
            'door_r': 'chassis',
        },
        {
            'root': [0.0, 0.0, 0.0],
            'chassis': [0.0, 0.72, 0.0],
            'wheel_fl': [0.84, 0.44, 1.18],
            'wheel_fr': [-0.84, 0.44, 1.18],
            'wheel_rl': [0.84, 0.56, -0.96],
            'wheel_rr': [-0.84, 0.56, -0.96],
            'door_l': [0.74, 0.96, 0.34],
            'door_r': [-0.74, 0.96, 0.34],
        },
    )

    with part.skinned(pk.rigid(chassis=1.0)):
        # Undercarriage: perch beam, axles, draft shafts, and four C-springs.
        part.tube([V(0, 0.56, -0.96), V(0, 0.50, 0.10), V(0, 0.46, 1.18)], [0.06, 0.055, 0.05], 4, 'secondary', up=Y, ao=-0.04)
        part.prism((-0.90, 0.44, 1.18), (0.90, 0.44, 1.18), 0.042, 0.042, 6, 'secondary', up=Y)
        part.prism((-0.90, 0.56, -0.96), (0.90, 0.56, -0.96), 0.048, 0.048, 6, 'secondary', up=Y)
        for sx in (-0.56, 0.56):
            part.tube([V(sx, 0.50, 1.24), V(sx * 0.94, 0.62, 1.70), V(sx * 0.90, 0.74, 2.30)], [0.045, 0.04, 0.034], 5, 'secondary',
                      up=Y, cap_end=True)
            for z0, lean in ((-1.02, -1), (1.04, 1)):
                part.tube([V(sx, 0.52, z0), V(sx, 0.64, z0 + lean * 0.22), V(sx, 0.94, z0 + lean * 0.24),
                           V(sx, 1.06, z0 + lean * 0.02)], [(0.03, 0.05)] * 4, 4, 'metal', up=X, phase=math.pi / 4, squareness=0.6,
                          ao=0.10)
        # Body shell: rear wall, curved belly, and front wall in one sheet, with a dark inside.
        rings = [[V(x, y, z) for z, y in _COACH_PROFILE] for x in (-0.74, 0.74)]
        part.loft(rings, 'primary', closed=False, toward=-X, two_sided=True, thickness=0.03, inner_region='secondary', inner_ao=-0.16,
                  ao=0.02)
        # Lower side panels, and gold mouldings that follow the curved outline.
        for sx in (-1, 1):
            rear = [V(sx * 0.74, y, z) for z, y in ((-1.12, 1.36), (-1.02, 1.00), (-0.82, 0.77), (-0.52, 0.65), (-0.38, 0.63), (-0.38, 1.36))]
            front = [V(sx * 0.74, y, z) for z, y in ((0.36, 0.72), (0.48, 0.77), (0.68, 1.00), (0.78, 1.36), (0.36, 1.36))]
            puffy_slab(part, rear, 0.04, 'primary', normal=X, shrink=0.94, ao=0.02)
            puffy_slab(part, front, 0.04, 'primary', normal=X, shrink=0.94, ao=0.02)
            part.tube([V(sx * 0.78, y, z) for z, y in _COACH_PROFILE[1:-1]], [0.03] * 9, 4, 'metal', up=X, ao=0.12)
            part.tube([V(sx * 0.785, 1.37, -1.14), V(sx * 0.785, 1.37, 0.80)], [(0.03, 0.04)] * 2, 4, 'metal', up=X,
                      phase=math.pi / 4, ao=0.12)
            # Upper side windows at the rear and the front of the door, with gold posts.
            for z0, z1 in ((-1.06, -0.44), (0.42, 0.72)):
                _block(part, sx * 0.74, (z0 + z1) / 2, 1.40, 2.10, 0.03, z1 - z0, 'secondary', ao=-0.10)
                decal(part, V(sx * 0.755, 2.00, (z0 + z1) / 2), X * sx, Y, z1 - z0 - 0.06, 0.18, 'accent', ao=0.04, lift=0.004)
            for z in (-1.09, -0.40, 0.38, 0.75):
                _block(part, sx * 0.74, z, 1.38, 2.14, 0.09, 0.07, 'metal', ao=0.08)
        # Windows in the front wall and the rear wall.
        for z, normal in ((0.795, Z), (-1.135, -Z)):
            part.plate(V(0.0, 1.76, z), normal, Y, 0.92, 0.50, 0.02, 'metal', shrink=0.92, ao=0.08)
            part.plate(V(0.0, 1.76, z + normal.z * 0.02), normal, Y, 0.78, 0.38, 0.012, 'secondary', shrink=0.92, ao=-0.10)
            decal(part, V(0.0, 1.89, z + normal.z * 0.032), normal, Y, 0.70, 0.10, 'accent', ao=0.04, lift=0.004)
        # Inside: a floor and a velvet bench.
        _block(part, 0.0, -0.17, 0.80, 0.86, 1.40, 1.40, 'secondary', ao=-0.10)
        _block(part, 0.0, -0.78, 0.86, 1.18, 1.30, 0.44, 'accent', bevel=0.04, ao=-0.02)
        # Gold cornice, domed roof with gold ribs, corner plumes, and the crown on a cushion.
        _block(part, 0.0, -0.17, 2.12, 2.24, 1.64, 2.04, 'metal', bevel=0.03, ao=0.08)
        part.loft([pk.rect_ring(V(0.0, 2.24, -0.17), X, Z, 0.76, 0.96, 0.10), pk.rect_ring(V(0.0, 2.38, -0.17), X, Z, 0.68, 0.86, 0.16),
                   pk.rect_ring(V(0.0, 2.50, -0.17), X, Z, 0.46, 0.60, 0.14), pk.rect_ring(V(0.0, 2.55, -0.17), X, Z, 0.20, 0.26, 0.06)],
                  'accent', cap_end=True, band_ao=[0.02, 0.06, 0.10], ao=0.06)
        for sx, sz in ((0.68, 0.71), (-0.68, 0.71), (-0.68, -1.05), (0.68, -1.05)):
            part.lathe([(0.05, 2.24), (0.075, 2.32), (0.03, 2.40)], 5, 'metal', center=(sx, 0, sz), tip_end=V(sx, 2.52, sz), ao=0.12)
        _block(part, 0.0, -0.17, 2.55, 2.63, 0.36, 0.36, 'metal', bevel=0.02, ao=0.08)
        _crown(part, 0.0, 2.62, -0.17, 0.15, cap='accent', points=6)
        # Lanterns on brackets at the front corners.
        for sx in (-0.82, 0.82):
            part.tube([V(sx * 0.92, 1.70, 0.74), V(sx, 1.74, 0.74)], [0.02, 0.02], 4, 'metal', up=Y, ao=0.06)
            _coach_lantern(part, sx, 1.92, 0.74)
        # Coachman seat: a bracket, a cloth with a gold hem, a cushion, and a footboard.
        part.tube([V(0, 0.86, 0.92), V(0, 1.10, 1.14), V(0, 1.16, 1.30)], [(0.50, 0.05)] * 3, 4, 'primary', up=Y, phase=math.pi / 4,
                  squareness=0.6, ao=0.0)
        _block(part, 0.0, 1.20, 1.14, 1.30, 1.12, 0.50, 'accent', bevel=0.03, ao=0.06)
        decal(part, V(0.0, 1.17, 1.451), Z, Y, 1.06, 0.04, 'metal', ao=0.12, lift=0.003)
        pillow(part, V(0.0, 1.36, 1.20), (0.92, 0.12, 0.40), 'accent', soft=0.04, ao=0.08)
        part.loft([pk.rect_ring(V(0.0, 0.84, 1.50), X, Z, 0.46, 0.03), pk.rect_ring(V(0.0, 1.06, 1.72), X, Z, 0.46, 0.03)], 'secondary',
                  cap_start=True, cap_end=True, ao=-0.04)
        # Footman board with two grab rails at the rear.
        _block(part, 0.0, -1.34, 0.90, 0.96, 1.10, 0.36, 'secondary', bevel=0.012, ao=-0.04)
        for sx in (-0.44, 0.44):
            part.tube([V(sx, 0.96, -1.46), V(sx, 1.50, -1.40), V(sx, 1.60, -1.18)], [0.022] * 3, 4, 'metal', up=X, ao=0.08)

    # Coach doors with hinges at z = 0.34: a crimson lower panel with a crest, and a glass window in a gold frame.
    for bone, sx in (('door_l', 1), ('door_r', -1)):
        with part.skinned(pk.rigid(**{bone: 1.0})):
            _block(part, sx * 0.755, -0.01, 0.70, 1.36, 0.07, 0.70, 'accent', bevel=0.012, ao=0.04)
            _block(part, sx * 0.755, -0.01, 1.40, 2.10, 0.03, 0.64, 'secondary', ao=-0.10)
            decal(part, V(sx * 0.77, 2.00, -0.01), X * sx, Y, 0.56, 0.18, 'accent', ao=0.04, lift=0.004)
            for z in (-0.33, 0.31):
                _block(part, sx * 0.755, z, 1.36, 2.12, 0.07, 0.06, 'metal', ao=0.08)
            for y in (1.38, 2.10):
                _block(part, sx * 0.755, -0.01, y - 0.03, y + 0.03, 0.07, 0.70, 'metal', ao=0.08)
            crest = V(sx * 0.792, 1.06, -0.01)
            part.slab([V(crest.x, crest.y + dy, crest.z + dz) for dz, dy in ((-0.13, 0.15), (0.13, 0.15), (0.13, 0.0), (0.08, -0.12),
                                                                              (0.0, -0.18), (-0.08, -0.12), (-0.13, 0.0))], 0.024,
                      'metal', normal=X * sx, shrink=0.84, ao=0.12)
            decal(part, V(sx * 0.817, 1.07, -0.01), X * sx, V(0, 1, 1), 0.09, 0.09, 'accent', ao=0.10, lift=0.003)
            part.box(V(sx * 0.80, 1.30, -0.27), (0.03, 0.04, 0.10), 'metal', ao=0.12)

    # Four spoked wheels on the root.
    for bone, wx, wy, wz, rad in (
        ('wheel_fl', 0.84, 0.44, 1.18, 0.44),
        ('wheel_fr', -0.84, 0.44, 1.18, 0.44),
        ('wheel_rl', 0.84, 0.56, -0.96, 0.56),
        ('wheel_rr', -0.84, 0.56, -0.96, 0.56),
    ):
        with part.skinned(pk.rigid(**{bone: 1.0})):
            _spoked_wheel(part, wx, wy, wz, rad, 0.11, spokes=10, n=10)
    return contract


def _royal_carriage_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 1.6, 12, lambda u, _t: {
            'chassis': {'pos': (0.0, 0.012 * math.sin(u * math.tau), 0.0)},
        }),
        sample_prop_clip(contract, 'Drive', 1.4, 20, lambda u, _t: {
            'chassis': {'pos': (0.0, 0.025 * math.sin(u * math.tau * 2.0), 0.0),
                        'rot': (0.015 * math.sin(u * math.tau), 0.0, 0.012 * math.cos(u * math.tau))},
            'wheel_fl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_fr': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rl': {'rot': (u * math.tau * 0.78, 0.0, 0.0)},
            'wheel_rr': {'rot': (u * math.tau * 0.78, 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Opening', 1.2, 20, lambda u, _t: {
            'door_l': {'rot': (0.0, 1.45 * ease(u), 0.0)},
            'door_r': {'rot': (0.0, -1.45 * ease(u), 0.0)},
        }),
        sample_prop_clip(contract, 'Open', 1.2, 12, lambda u, _t: {
            'door_l': {'rot': (0.0, 1.45, 0.0)},
            'door_r': {'rot': (0.0, -1.45, 0.0)},
        }),
    ]


# ==========================================================================
# ROYAL BANNERS
# ==========================================================================

def _cloth(p, top_y, rows, half_width, z, *, columns=4, region='accent', hem='metal', ripple=0.03, tail=None):
    """A hanging cloth with ripples: `rows` is a list of (y, phase). `tail` adds a swallowtail row (edge y, centre y)."""
    def row(y, phase, sag=0.0):
        return [V(-half_width + 2 * half_width * k / columns, y + (sag if 0 < k < columns else 0.0),
                  z + ripple * math.sin(phase + k * 1.9)) for k in range(columns + 1)]

    rings = [row(top_y, 0.0)] + [row(y, phase) for y, phase in rows]
    bands = [region] * (len(rings) - 1)
    if tail:
        edge_y, centre_y = tail
        last = []
        for k in range(columns + 1):
            t = abs(k / columns - 0.5) * 2.0
            last.append(V(-half_width + 2 * half_width * k / columns, centre_y + (edge_y - centre_y) * t, z + ripple * math.sin(2.0 + k * 1.9)))
        rings.append(last)
        bands.append(hem)
    p.loft(rings, region, closed=False, toward=Z, band_regions=bands, two_sided=True, thickness=0.008, inner_ao=-0.16)
    return rings


def prop_royal_banner_tall(p):
    """3.6m royal standard: a stepped base, a pole with a crown finial, a crossbar with cords, and a swallowtail cloth with a shield."""
    p.lathe([(0.30, 0.0), (0.30, 0.07), (0.22, 0.14), (0.12, 0.22), (0.06, 0.26)], 8, 'skin', cap_start=True, cap_end=True,
            band_ao=[-0.08, -0.04, -0.02, 0.0])
    p.tube([V(0, 0.24, 0), V(0, 3.24, 0)], [0.036, 0.030], 6, 'metal', up=Z, ao=0.06)
    p.lathe([(0.03, 3.20), (0.07, 3.26), (0.03, 3.32)], 6, 'metal', ao=0.12)
    _crown(p, 0.0, 3.30, 0.0, 0.085, points=6, cap='accent')
    p.tube([V(-0.60, 3.04, 0.03), V(0.60, 3.04, 0.03)], [0.03, 0.03], 5, 'metal', up=Y, ao=0.10)
    for sx in (-1, 1):
        orb(p, (sx * 0.62, 3.04, 0.03), 0.05, 0.05, 5, 'metal', stacks=2, ao=0.14)
        p.tube([V(sx * 0.56, 3.04, 0.03), V(0.0, 3.22, 0.01)], [0.012, 0.012], 3, 'skin', up=Z, ao=0.04)
        p.tube([V(sx * 0.58, 3.02, 0.03), V(sx * 0.60, 2.74, 0.04)], [0.014, 0.014], 3, 'metal', up=Z, ao=0.08)
        spike(p, V(sx * 0.60, 2.62, 0.04), V(sx * 0.60, 2.76, 0.04), 0.035, 'metal', n=4, up=Z, cap=True, ao=0.10)
    _cloth(p, 3.00, [(2.86, 0.4), (2.30, 1.3), (1.74, 2.4), (1.30, 3.2)], 0.50, 0.07, tail=(0.90, 1.20))
    decal(p, V(0.0, 2.92, 0.075), Z, Y, 0.96, 0.07, 'metal', ao=0.12, lift=0.03)
    for sx in (-0.44, 0.44):
        decal(p, V(sx, 2.08, 0.075), Z, Y, 0.05, 1.50, 'metal', ao=0.10, lift=0.034)
    _shield(p, V(0.0, 2.22, 0.108), 0.42, 0.52, 'metal', depth=0.02, charge='accent')
    decal(p, V(0.0, 1.62, 0.075), Z, V(1, 1, 0), 0.16, 0.16, 'metal', ao=0.12, lift=0.034)


def prop_royal_wall_tapestry(p):
    """Royal court tapestry: a rod with rings, a rippled cloth with a gold border, a blue field with a shield, and a pointed hem."""
    p.tube([V(-0.98, 2.62, 0.0), V(0.98, 2.62, 0.0)], [0.03, 0.03], 5, 'metal', up=Y, ao=0.08)
    for sx in (-1, 1):
        orb(p, (sx * 1.0, 2.62, 0.0), 0.06, 0.06, 6, 'metal', stacks=3, ao=0.14)
    for k in range(5):
        torus(p, V(-0.72 + k * 0.36, 2.60, 0.0), X, 0.05, 0.012, 5, 'metal', ao=0.10)
    _cloth(p, 2.56, [(2.40, 0.5), (1.80, 1.4), (1.20, 2.5), (0.78, 3.3)], 0.82, 0.04, ripple=0.022)
    # Pointed hem: five cloth points with gold tips.
    for k in range(5):
        x = -0.656 + k * 0.328
        p.slab([V(x - 0.164, 0.79, 0.045), V(x + 0.164, 0.79, 0.045), V(x, 0.48, 0.045)], 0.012, 'accent' if k % 2 == 0 else 'primary',
               normal=Z, shrink=0.88, back=True, ao=0.04)
        orb(p, (x, 0.45, 0.05), 0.035, 0.045, 4, 'metal', stacks=2, ao=0.14)
    face = 0.04
    for y in (2.46, 0.88):
        decal(p, V(0.0, y, face), Z, Y, 1.56, 0.07, 'metal', ao=0.12, lift=0.03)
    for sx in (-0.75, 0.75):
        decal(p, V(sx, 1.67, face), Z, Y, 0.07, 1.64, 'metal', ao=0.12, lift=0.03)
    decal(p, V(0.0, 1.67, face), Z, Y, 1.16, 1.24, 'primary', ao=0.04, lift=0.03)
    _shield(p, V(0.0, 1.72, face + 0.036), 0.52, 0.64, 'metal', depth=0.022, charge='accent')
    for sx in (-0.44, 0.44):
        for y in (2.12, 1.22):
            decal(p, V(sx, y, face), Z, V(1, 1, 0), 0.12, 0.12, 'metal', ao=0.12, lift=0.036)


def prop_royal_pennant_pair(p):
    """Crossed royal pennants on a stone plinth: spear tips, wind-blown forked flags, and a shield on the front."""
    p.lathe([(0.36, 0.0), (0.36, 0.08), (0.30, 0.14), (0.28, 0.30), (0.20, 0.36)], 8, 'skin', cap_start=True, cap_end=True,
            band_ao=[-0.08, -0.04, -0.02, 0.0])
    _shield(p, V(0.0, 0.215, 0.268), 0.20, 0.22, 'accent', depth=0.03)
    for sx in (-1, 1):
        with p.placed(Matrix.Translation(V(sx * 0.06, 0.32, 0.0)) @ Matrix.Rotation(math.radians(sx * -18), 4, 'Z')):
            p.tube([V(0, 0.0, 0), V(0, 2.28, 0)], [0.026, 0.020], 6, 'metal', up=Z, ao=0.06)
            p.lathe([(0.02, 2.24), (0.05, 2.28), (0.02, 2.32)], 5, 'metal', ao=0.10)
            spike(p, V(0, 2.30, 0), V(0, 2.56, 0), 0.04, 'metal', n=4, up=Z, flat=0.45, ao=0.14)
            pc.streaming_pennant(p, V(0.0, 1.98, 0.0), length=0.98, height=0.50, direction=(sx, 0.0, 0.0), region='accent',
                                 trim='metal')


# ==========================================================================
# TREASURE HALL SET
# ==========================================================================

def prop_treasure_vault_arch(p):
    """4.0m x 3.6m treasury vault arch: stone piers with gold imposts, a round arch of voussoirs, a gold keystone, and torches."""
    for sx in (-1.42, 1.42):
        _block(p, sx, 0.0, 0.0, 0.44, 1.16, 0.86, 'primary', bevel=0.02, ao=-0.08)
        _block(p, sx, 0.0, 0.44, 2.06, 1.08, 0.78, 'skin', bevel=0.018, ao=0.0)
        _block(p, sx, 0.0, 2.04, 2.20, 1.18, 0.86, 'metal', bevel=0.016, ao=0.08)
        for side in (-1, 1):
            for y in (0.98, 1.52):
                decal(p, V(sx, y, side * 0.391), Z * side, Y, 1.02, 0.024, 'primary', ao=-0.08, lift=0.003)
            # Torch on each pier face.
            zc = side * 0.56
            p.tube([V(sx, 1.50, side * 0.38), V(sx, 1.54, zc)], [0.03, 0.03], 4, 'metal', up=X, ao=0.04)
            p.lathe([(0.035, 1.50), (0.075, 1.62), (0.085, 1.68), (0.06, 1.68)], 6, 'metal', center=(sx, 0, zc), cap_end=True, ao=0.08)
            _flame(p, sx, 1.68, zc, 0.17)
    # Round arch: voussoir blocks in two stone tones around the opening.
    centre_y, inner, outer, steps = 2.20, 0.88, 1.16, 9
    rings = []
    for k in range(steps + 1):
        angle = math.pi * k / steps
        ca, sa = math.cos(angle), math.sin(angle)
        rings.append([V(ca * inner, centre_y + sa * inner, -0.40), V(ca * outer, centre_y + sa * outer, -0.40),
                      V(ca * outer, centre_y + sa * outer, 0.40), V(ca * inner, centre_y + sa * inner, 0.40)])
    p.loft(rings, 'skin', cap_start=True, cap_end=True, band_regions=['skin' if k % 2 == 0 else 'primary' for k in range(steps)],
           band_ao=[0.02 if k % 2 == 0 else -0.02 for k in range(steps)])
    # Spandrel walls above the arch, in vertical strips that follow the curve.
    top = 3.34
    for sx in (-1, 1):
        stations = [(2.0, centre_y), (outer, centre_y)]
        for k in (1, 2, 3):
            angle = math.pi * k / 8
            stations.append((math.cos(angle) * outer, centre_y + math.sin(angle) * outer))
        stations.append((0.10, top - 0.02))
        p.loft([[V(sx * x, y, -0.36), V(sx * x, top, -0.36), V(sx * x, top, 0.36), V(sx * x, y, 0.36)] for x, y in stations], 'skin',
               cap_start=True, cap_end=True, ao=0.02)
    _block(p, 0.0, 0.0, 3.32, 3.60, 4.08, 0.90, 'primary', bevel=0.022, ao=0.06)
    # Gold keystone with a red gem, on the two faces.
    for side in (-1, 1):
        p.slab([V(-0.20, 3.34, side * 0.40), V(0.20, 3.34, side * 0.40), V(0.13, 2.98, side * 0.40), V(-0.13, 2.98, side * 0.40)], 0.07,
               'metal', normal=Z * side, shrink=0.86, ao=0.12)
        with p.placed(aim(V(0.0, 3.18, side * 0.47), Z * side)):
            p.lathe([(0.075, 0.0), (0.05, 0.035)], 6, 'accent', cap_end=True, ao=0.16)


def prop_treasure_vault_door(part):
    """Animated treasury vault gate: an iron leaf with riveted bands, a gold lock boss with a spoked wheel, bolts, and hinges."""
    contract = make_contract(
        ['root', 'door', 'wheel'],
        {'root': None, 'door': 'root', 'wheel': 'door'},
        {'root': [0.0, 0.0, 0.0], 'door': [-0.82, 1.18, 0.0], 'wheel': [0.22, 1.18, 0.18]},
    )
    with part.skinned(pk.rigid(root=1.0)):
        for sx in (-0.94, 0.94):
            _block(part, sx, 0.0, 0.0, 0.20, 0.30, 0.40, 'skin', bevel=0.016, ao=-0.06)
            _block(part, sx, 0.0, 0.20, 2.34, 0.24, 0.34, 'skin', bevel=0.016, ao=-0.02)
        _block(part, 0.0, 0.0, 2.34, 2.58, 2.12, 0.36, 'metal', bevel=0.02, ao=0.06)
        for side in (-1, 1):
            part.plate(V(0.0, 2.46, side * 0.18), Z * side, Y, 0.44, 0.16, 0.03, 'accent', shrink=0.80, corner=0.04, ao=0.12)
        for hy in (0.46, 1.90):
            part.lathe([(0.06, hy - 0.14), (0.06, hy + 0.14)], 6, 'secondary', center=(-0.83, 0, 0.11), cap_start=True, cap_end=True,
                       ao=0.0)
    with part.skinned(pk.rigid(door=1.0)):
        _block(part, 0.0, 0.0, 0.02, 2.32, 1.62, 0.18, 'secondary', bevel=0.014, ao=-0.04)
        for hy in (0.36, 1.98):
            _block(part, 0.0, 0.0, hy - 0.07, hy + 0.07, 1.64, 0.22, 'metal', ao=0.08)
            for k in range(6):
                for side in (-1, 1):
                    part.box(V(-0.70 + k * 0.28, hy, side * 0.115), (0.06, 0.06, 0.03), 'accent', bevel=0.01, ao=0.14)
        for side in (-1, 1):
            # Raised panel field between the bands on each face.
            part.plate(V(0.0, 1.17, side * 0.09), Z * side, Y, 1.36, 1.30, 0.03, 'metal', shrink=0.92, corner=0.10, ao=0.02)
        # Gold lock boss on the front, and three bolts at the lock edge.
        with part.placed(aim(V(0.22, 1.18, 0.12), Z)):
            part.lathe([(0.40, 0.0), (0.38, 0.04), (0.30, 0.06), (0.26, 0.04)], 10, 'accent', cap_end=True, ao=0.10)
        for hy in (0.70, 1.18, 1.66):
            with part.placed(Matrix.Translation(V(0.74, hy, 0.0)) @ Matrix.Rotation(math.radians(90), 4, 'Z')):
                part.lathe([(0.045, -0.12), (0.045, 0.10)], 6, 'metal', cap_start=True, cap_end=True, ao=0.10)
    with part.skinned(pk.rigid(wheel=1.0)):
        with part.placed(aim(V(0.22, 1.18, 0.17), Z)):
            torus(part, V(0, 0.05, 0), Y, 0.25, 0.03, 10, 'metal', ao=0.12)
            part.lathe([(0.07, 0.0), (0.07, 0.07), (0.04, 0.10)], 6, 'metal', cap_end=True, ao=0.12)
            for k in range(3):
                angle = math.radians(60 * k)
                dx, dz = math.cos(angle) * 0.31, math.sin(angle) * 0.31
                part.prism(V(-dx, 0.05, -dz), V(dx, 0.05, dz), 0.022, 0.022, 4, 'metal', up=Y, ao=0.12)
                for sign in (-1, 1):
                    orb(part, (sign * dx, 0.05, sign * dz), 0.04, 0.04, 4, 'accent', stacks=2, ao=0.14)
    return contract


def _vault_door_clips(contract):
    return [
        sample_prop_clip(contract, 'Closed', 0.8, 12, lambda u, _t: {
            'door': {'rot': (0.0, 0.0, 0.0)},
            'wheel': {'rot': (0.0, 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Opening', 1.6, 20, lambda u, _t: {
            'wheel': {'rot': (0.0, 0.0, math.tau * ease(min(1.0, u * 2.2)))},
            'door': {'rot': (0.0, -1.55 * ease(max(0.0, (u - 0.35) / 0.65)), 0.0)},
        }),
        sample_prop_clip(contract, 'Open', 1.2, 12, lambda u, _t: {
            'wheel': {'rot': (0.0, 0.0, 0.0)},
            'door': {'rot': (0.0, -1.55, 0.0)},
        }),
    ]


def _coin(p, centre, normal, radius=0.07, region='metal', ao=0.16):
    with p.placed(aim(centre, normal)):
        p.lathe([(radius, 0.0), (radius, radius * 0.22)], 6, region, cap_end=True, ao=ao)


def _gem(p, x, y, z, size, region, ao=0.22):
    p.loft([pk.ring(V(x, y, z), X, Z, size, size, 5)], region, tip_start=V(x, y - size * 0.9, z), tip_end=V(x, y + size * 1.3, z), ao=ao)


def prop_treasure_gold_mound(p):
    """Gold hoard: a heap in faceted lumps, loose coins, gems, a goblet, a small crown, and a sword hilt."""
    p.lathe([(0.96, 0.0), (0.90, 0.07), (0.62, 0.16)], 9, 'accent', cap_start=True, cap_end=True, ao=0.06)
    for k, (x, z, r, squash) in enumerate(((0.0, 0.0, 0.62, 0.86), (-0.46, 0.28, 0.42, 0.72), (0.48, 0.20, 0.40, 0.70),
                                           (0.08, -0.46, 0.44, 0.74), (-0.36, -0.30, 0.30, 0.66))):
        pc._geodesic_polyhedron(p, (x, r * squash * 0.56, z), r, r * squash, r * 0.96, 'accent', jitter=0.20, seed=4.0 + k * 2.7,
                                flat_base_y=0.0, top_region='metal', top_threshold=0.62, ao=0.08)
    # Loose coins on the slopes and at the foot.
    for k in range(13):
        angle = k * 2.399
        radius = 0.26 + 0.052 * k
        height = max(0.03, 0.56 - radius * 0.62)
        tilt = V(math.cos(angle) * 0.5, 1.0, math.sin(angle) * 0.5)
        _coin(p, V(math.cos(angle) * radius, height, math.sin(angle) * radius), tilt, radius=0.065 + 0.01 * (k % 3),
              region='metal' if k % 2 else 'accent')
    for gx, gy, gz, region in ((-0.28, 0.50, 0.26, 'primary'), (0.34, 0.42, 0.20, 'eye'), (0.02, 0.66, -0.16, 'primary'),
                               (0.60, 0.14, -0.30, 'eye'), (-0.66, 0.12, -0.10, 'primary')):
        _gem(p, gx, gy, gz, 0.07, region)
    # A goblet, a small crown, and a sword hilt that stand out of the heap.
    p.lathe([(0.07, 0.36), (0.03, 0.42), (0.03, 0.50), (0.09, 0.56), (0.10, 0.66)], 6, 'metal', center=(-0.46, 0, 0.34),
            two_sided=True, thickness=0.008, inner_region='accent', ao=0.14)
    with p.placed(Matrix.Translation(V(0.36, 0.44, -0.10)) @ Matrix.Rotation(math.radians(24), 4, 'Z')):
        _crown(p, 0.0, 0.0, 0.0, 0.12, points=6, cap='primary')
    with p.placed(Matrix.Translation(V(-0.06, 0.60, 0.10)) @ Matrix.Rotation(math.radians(-18), 4, 'Z')):
        p.box(V(0.0, 0.10, 0.0), (0.06, 0.20, 0.016), 'skin', ao=0.10)
        p.box(V(0.0, 0.22, 0.0), (0.26, 0.04, 0.04), 'metal', bevel=0.01, ao=0.14)
        p.lathe([(0.022, 0.24), (0.022, 0.38)], 5, 'primary', ao=0.04)
        orb(p, (0.0, 0.41, 0.0), 0.04, 0.04, 5, 'metal', stacks=2, ao=0.16)


def prop_treasure_pedestal_crown(p):
    """Crown display: a fluted marble pedestal, a gold collar, a tasselled cushion, and an arched crown with gems."""
    _block(p, 0.0, 0.0, 0.0, 0.14, 0.72, 0.72, 'skin', bevel=0.02, ao=-0.06)
    p.lathe([(0.32, 0.14), (0.32, 0.20), (0.25, 0.28), (0.21, 0.34), (0.20, 0.86), (0.25, 0.92), (0.31, 0.96)], 8, 'skin',
            band_ao=[-0.04, -0.02, 0.0, 0.02, 0.02, 0.04])
    for k in range(8):
        angle = math.radians(45 * k)
        radius = 0.205 * math.cos(math.pi / 8)
        decal(p, V(math.cos(angle) * radius, 0.60, math.sin(angle) * radius), V(math.cos(angle), 0, math.sin(angle)), Y, 0.06, 0.44,
              'skin', ao=-0.24, lift=0.004)
    _block(p, 0.0, 0.0, 0.96, 1.08, 0.68, 0.68, 'metal', bevel=0.02, ao=0.08)
    pillow(p, V(0.0, 1.15, 0.0), (0.50, 0.15, 0.50), 'accent', soft=0.05, corner=0.07, ao=0.06)
    for sx in (-1, 1):
        for sz in (-1, 1):
            orb(p, (sx * 0.25, 1.13, sz * 0.25), 0.035, 0.035, 4, 'metal', stacks=2, ao=0.14)
            spike(p, V(sx * 0.26, 1.12, sz * 0.26), V(sx * 0.29, 1.00, sz * 0.29), 0.03, 'metal', n=4, up=Y, cap=True, ao=0.10)
    _crown(p, 0.0, 1.22, 0.0, 0.16, points=8, cap='accent', arches=True)


def prop_treasure_chest_royal(part):
    """Royal coffer with gold bands, a lock plate, ring handles, and ball feet. It holds coins, ingots, gems, and a goblet."""
    contract = make_contract(
        ['base', 'lid'],
        {'base': None, 'lid': 'base'},
        {'base': [0, 0, 0], 'lid': [0, 0.44, -0.28]},
    )
    with part.skinned(pk.rigid(base=1.0)):
        for sx in (-0.42, 0.42):
            for sz in (-0.22, 0.22):
                orb(part, (sx, 0.046, sz), 0.055, 0.045, 5, 'metal', stacks=2, ao=0.08)
        _block(part, 0.0, 0.0, 0.06, 0.44, 0.98, 0.56, 'primary', bevel=0.02, ao=-0.02)
        for sx in (-0.42, 0.0, 0.42):
            _block(part, sx, 0.0, 0.06, 0.45, 0.08, 0.59, 'metal', ao=0.10)
        for side in (-1, 1):
            for sx in (-0.21, 0.21):
                part.plate(V(sx, 0.25, side * 0.28), Z * side, Y, 0.26, 0.24, 0.012, 'primary', shrink=0.82, ao=0.04)
        part.plate(V(0.0, 0.33, 0.295), Z, Y, 0.18, 0.20, 0.03, 'metal', shrink=0.82, corner=0.04, ao=0.12)
        decal(part, V(0.0, 0.31, 0.326), Z, Y, 0.03, 0.07, 'secondary', lift=0.003)
        for sx in (-1, 1):
            torus(part, V(sx * 0.505, 0.24, 0.0), X, 0.07, 0.014, 6, 'metal', ao=0.10)
        # Contents: a heap of coins, three ingots, gems, pearls, and a goblet.
        pc._geodesic_polyhedron(part, (0.0, 0.40, 0.0), 0.44, 0.12, 0.24, 'accent', jitter=0.16, seed=9.0, ao=0.12)
        for k, (cx, cz) in enumerate(((-0.30, 0.10), (-0.12, -0.12), (0.10, 0.14), (0.28, -0.06), (0.36, 0.14), (-0.34, -0.12))):
            _coin(part, V(cx, 0.47 + 0.01 * (k % 2), cz), V(0.3 * math.cos(k * 2.0), 1.0, 0.3 * math.sin(k * 2.0)), radius=0.055)
        for gx, gz, yaw in ((-0.20, 0.02, 20), (0.20, 0.04, -24)):
            part.box(V(gx, 0.50, gz), (0.18, 0.07, 0.09), 'metal', bevel=0.01, taper=0.84,
                     right=V(math.cos(math.radians(yaw)), 0, math.sin(math.radians(yaw))), up=Y, ao=0.18)
        _gem(part, 0.02, 0.54, 0.10, 0.055, 'eye')
        _gem(part, -0.02, 0.52, -0.12, 0.045, 'primary')
        for k in range(5):
            orb(part, (0.14 + k * 0.045, 0.49, -0.16 + 0.012 * k * k), 0.022, 0.022, 4, 'skin', stacks=2, ao=0.18)
        part.lathe([(0.04, 0.46), (0.02, 0.52), (0.06, 0.60), (0.065, 0.66)], 6, 'metal', center=(-0.36, 0, 0.02), two_sided=True,
                   thickness=0.006, inner_region='accent', ao=0.14)
    with part.skinned(pk.rigid(lid=1.0)):
        profile = [V(-0.50, 0.44, -0.28), V(-0.50, 0.57, -0.25), V(-0.50, 0.68, -0.14), V(-0.50, 0.72, 0.0), V(-0.50, 0.68, 0.14),
                   V(-0.50, 0.57, 0.25), V(-0.50, 0.44, 0.28)]
        part.loft([profile, [V(0.50, q.y, q.z) for q in profile]], 'primary', cap_start=True, cap_end=True, ao=0.04)
        for sx in (-0.42, 0.0, 0.42):
            s_ring = [V(sx - 0.04, q.y + 0.015, q.z * 1.05) for q in profile]
            e_ring = [V(sx + 0.04, q.y + 0.015, q.z * 1.05) for q in profile]
            part.loft([s_ring, e_ring], 'metal', cap_start=True, cap_end=True, ao=0.10)
        decal(part, V(0.0, 0.44, 0.0), -Y, Z, 0.90, 0.48, 'accent', ao=0.02, lift=0.003)
        part.box(V(0.0, 0.47, 0.29), (0.14, 0.10, 0.03), 'metal', bevel=0.01, ao=0.12)
    return contract


def _royal_chest_clips(contract):
    return [
        sample_prop_clip(contract, 'Closed', 0.8, 12, lambda u, _t: {'lid': {'rot': (0.0, 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Opening', 1.1, 20, lambda u, _t: {'lid': {'rot': (-1.45 * ease(u), 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Open', 1.2, 12, lambda u, _t: {'lid': {'rot': (-1.42, 0.0, 0.0)}}),
    ]


def prop_treasure_ingot_rack(p):
    """Treasury bullion rack: iron posts with cross braces, oak shelves, and stacks of stamped gold ingots."""
    for sx in (-0.72, 0.72):
        for sz in (-0.32, 0.32):
            _block(p, sx, sz, 0.0, 1.48, 0.10, 0.10, 'secondary', bevel=0.01)
        p.tube([V(sx, 0.24, -0.32), V(sx, 1.04, 0.32)], [0.022, 0.022], 4, 'metal', up=X, ao=0.04)
        p.tube([V(sx, 0.24, 0.32), V(sx, 1.04, -0.32)], [0.022, 0.022], 4, 'metal', up=X, ao=0.04)
    for row, sy in enumerate((0.14, 0.62, 1.10)):
        _block(p, 0.0, 0.0, sy, sy + 0.08, 1.56, 0.74, 'primary', bevel=0.012, ao=-0.02)
        columns = (-0.46, -0.15, 0.15, 0.46)
        for bx in columns:
            for bz in (-0.16, 0.16):
                p.box(V(bx, sy + 0.14, bz), (0.26, 0.11, 0.15), 'accent', taper=0.80, ao=0.14)
            decal(p, V(bx, sy + 0.135, 0.229), V(0, 0.2, 1), Y, 0.10, 0.045, 'metal', ao=0.18, lift=0.004)
        # A second layer on two shelves.
        if row != 1:
            for bx in (-0.305, 0.0, 0.305):
                p.box(V(bx, sy + 0.25, 0.0), (0.26, 0.11, 0.15), 'accent', taper=0.80, right=V(0, 0, 1), up=Y, ao=0.16)
    _block(p, 0.0, 0.0, 1.48, 1.56, 1.60, 0.78, 'metal', bevel=0.012, ao=0.06)


def prop_treasure_trophy_stand(p):
    """Royal reliquary stand: a stepped base, a post with a crossbar and a small banner, a shield over crossed swords, and two goblets."""
    _block(p, 0.0, 0.0, 0.0, 0.12, 1.28, 0.72, 'skin', bevel=0.02, ao=-0.06)
    _block(p, 0.0, 0.0, 0.12, 0.22, 1.12, 0.58, 'skin', bevel=0.016, ao=-0.02)
    _turned_post(p, 0.0, -0.12, 0.22, 1.62, 0.045, knops=(0.24,))
    p.tube([V(-0.50, 1.48, -0.12), V(0.50, 1.48, -0.12)], [0.03, 0.03], 5, 'metal', up=Y, ao=0.08)
    for sx in (-1, 1):
        orb(p, (sx * 0.52, 1.48, -0.12), 0.05, 0.05, 5, 'metal', stacks=2, ao=0.14)
    # Crossed swords behind the shield.
    for sx in (-1, 1):
        with p.placed(Matrix.Translation(V(0.0, 1.06, -0.07)) @ Matrix.Rotation(math.radians(sx * 38), 4, 'Z')):
            p.box(V(0.0, 0.10, 0.0), (0.05, 0.86, 0.014), 'skin', ao=0.10)
            p.box(V(0.0, -0.34, 0.0), (0.22, 0.04, 0.03), 'metal', bevel=0.008, ao=0.14)
            p.box(V(0.0, -0.44, 0.0), (0.035, 0.16, 0.03), 'primary', ao=0.02)
    _shield(p, V(0.0, 1.10, -0.05), 0.46, 0.58, 'eye', depth=0.05)
    # Goblets on side pedestals.
    for sx in (-0.44, 0.44):
        p.lathe([(0.15, 0.22), (0.15, 0.28), (0.10, 0.34), (0.09, 0.66), (0.14, 0.72), (0.14, 0.76)], 6, 'primary', center=(sx, 0, 0.10),
                cap_end=True, ao=0.02)
        p.lathe([(0.07, 0.76), (0.03, 0.80), (0.03, 0.90), (0.09, 0.96), (0.10, 1.08)], 6, 'accent', center=(sx, 0, 0.10),
                two_sided=True, thickness=0.008, inner_region='metal', ao=0.14)


ROYAL_MEDIEVAL_STATIC = [
    (prop_royal_throne, 'Royal Golden Throne'),
    (prop_royal_throne_dais, 'Throne Room Dais'),
    (prop_royal_throne_canopy, 'Royal Throne Canopy'),
    (prop_royal_carpet_runner, 'Royal Carpet Runner'),
    (prop_royal_throne_pillar, 'Throne Hall Column'),
    (prop_royal_throne_wall, 'Throne Hall Arch Wall'),
    (prop_royal_candelabra, 'Standing Royal Candelabra'),
    (prop_royal_banner_tall, 'Tall Royal Standard Banner'),
    (prop_royal_wall_tapestry, 'Royal Court Wall Tapestry'),
    (prop_royal_pennant_pair, 'Crossed Royal Pennants'),
    (prop_treasure_vault_arch, 'Treasure Hall Vault Arch'),
    (prop_treasure_gold_mound, 'Hoard of Gold Coins'),
    (prop_treasure_pedestal_crown, 'Crown Display Pedestal'),
    (prop_treasure_ingot_rack, 'Gold Bullion Rack'),
    (prop_treasure_trophy_stand, 'Royal Reliquary Stand'),
]

ROYAL_MEDIEVAL_ANIMATED = [
    (prop_royal_carriage, _royal_carriage_clips, 'Royal State Carriage'),
    (prop_treasure_vault_door, _vault_door_clips, 'Treasure Vault Gate'),
    (prop_treasure_chest_royal, _royal_chest_clips, 'Gilded Royal Treasure Chest'),
]
