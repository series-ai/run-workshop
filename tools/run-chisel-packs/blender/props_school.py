"""Anime School Day world props (static + animated) for `run-chisel-school`:
classroom, hallway, lockers, desks, chalkboard, vending machine, rooftop, gymnasium, and sakura tree.

Each prop models its detail with real depth where the eye can read it (frames, recesses, rails, trays)
and with flat marks (`softkit.decal`) where the detail is only a label, a slot, or a chalk line.
"""

from __future__ import annotations

import math
from mathutils import Matrix

from build_props import ease, make_contract, pingpong, sample_prop_clip
import polycraft as pc
import polykit as pk
from polykit import V, X, Y, Z
from softkit import aim, decal, orb, pillow, puffy_slab, stroke, torus


def _block(p, x, z, y0, y1, w, d, region, **opts):
    p.box(V(x, (y0 + y1) * 0.5, z), (w, y1 - y0, d), region, **opts)


def _framed_glass(p, x, y0, y1, width, depth, *, glass=None, columns=2, rows=2, frame='metal', bar=0.05):
    """A window: one glass pane, a frame around it, and muntin bars. The window is visible from +Z and -Z.

    `glass` is the pane depth. In a solid wall it must be more than the wall depth, or the wall hides the pane.
    """
    _block(p, x, 0.0, y0, y1, width, depth * 0.5 if glass is None else glass, 'eye', ao=0.14)
    for edge in (-1, 1):
        _block(p, x + edge * (width - bar) / 2, 0.0, y0, y1, bar, depth, frame, ao=0.06)
    for y in (y0 + bar / 2, y1 - bar / 2):
        _block(p, x, 0.0, y - bar / 2, y + bar / 2, width, depth, frame, ao=0.06)
    for k in range(1, columns):
        _block(p, x - width / 2 + width * k / columns, 0.0, y0, y1, bar * 0.7, depth * 0.8, frame, ao=0.06)
    for k in range(1, rows):
        y = y0 + (y1 - y0) * k / rows
        _block(p, x, 0.0, y - bar * 0.35, y + bar * 0.35, width, depth * 0.8, frame, ao=0.06)


# ==========================================================================
# CLASSROOM SET
# ==========================================================================

def prop_school_classroom_floor(p):
    """4.0m x 4.0m classroom parquet tile: eight rows of staggered planks in three wood tones."""
    _block(p, 0.0, 0.0, 0.0, 0.10, 4.00, 4.00, 'secondary', ao=-0.10)
    tones = ('primary', 'skin', 'accent')
    for row in range(8):
        z = -1.75 + row * 0.50
        cuts = (-2.0, -0.70, 0.90, 2.0) if row % 2 == 0 else (-2.0, -1.30, 0.30, 2.0)
        for k in range(3):
            x0, x1 = cuts[k], cuts[k + 1]
            p.plate(V((x0 + x1) / 2, 0.10, z), Y, Z, x1 - x0 - 0.02, 0.48, 0.018, tones[(row + k * 2) % 3], shrink=0.985, ao=0.03)


def prop_school_classroom_wall_window(p):
    """4.0m x 3.4m classroom window wall: framed sash windows, tied curtains, a sill, and a fin radiator."""
    _block(p, 0.0, 0.0, 0.0, 0.96, 4.00, 0.32, 'skin', bevel=0.015, ao=0.02)
    _block(p, 0.0, 0.0, 0.0, 0.16, 4.02, 0.36, 'primary', ao=-0.04)
    _block(p, 0.0, 0.03, 0.94, 1.02, 4.04, 0.48, 'primary', bevel=0.012, ao=0.04)
    for sx in (-1.82, 0.0, 1.82):
        _block(p, sx, 0.0, 0.96, 3.40, 0.36, 0.34, 'skin', bevel=0.014, ao=0.03)
    _block(p, 0.0, 0.0, 3.06, 3.40, 4.00, 0.36, 'skin', bevel=0.015, ao=0.04)
    _block(p, 0.0, 0.0, 3.28, 3.40, 4.04, 0.40, 'primary', bevel=0.012, ao=0.02)
    for sx in (-0.91, 0.91):
        _framed_glass(p, sx, 1.02, 3.06, 1.46, 0.12, columns=2, rows=3)
        # Curtains on the room side (+Z), tied at the two edges of each window.
        for edge in (-1, 1):
            for k in range(3):
                cx = sx + edge * (0.64 - k * 0.075)
                p.tube([V(cx, 3.00, 0.15), V(cx, 1.78, 0.15 + 0.012 * k), V(cx + edge * 0.03 * k, 1.12, 0.15)],
                       [0.05, 0.036, 0.055], 4, 'hair', up=Z, phase=math.pi / 4, cap_end=True, ao=0.06 - 0.04 * (k % 2))
            _block(p, sx + edge * 0.565, 0.16, 1.74, 1.82, 0.26, 0.11, 'accent', bevel=0.01, ao=0.08)
        _block(p, sx, 0.15, 3.00, 3.05, 1.46, 0.04, 'metal', ao=0.06)
    # Fin radiator below the sill.
    _block(p, 0.0, 0.25, 0.20, 0.80, 1.44, 0.14, 'metal', bevel=0.015, ao=0.02)
    for k in range(9):
        decal(p, V(-0.60 + k * 0.15, 0.50, 0.32), Z, Y, 0.05, 0.46, 'secondary', ao=-0.06)
    for sx in (-0.64, 0.64):
        _block(p, sx, 0.25, 0.0, 0.20, 0.06, 0.10, 'metal', ao=0.0)


def prop_school_classroom_wall_front(p):
    """4.0m x 3.4m classroom front wall: panelled wainscot, a rail, a wall clock with hands, and a speaker box."""
    _block(p, 0.0, 0.0, 0.0, 0.96, 4.00, 0.32, 'primary', bevel=0.012, ao=-0.02)
    _block(p, 0.0, 0.0, 0.96, 3.40, 4.00, 0.30, 'skin', bevel=0.012, ao=0.04)
    _block(p, 0.0, 0.0, 0.92, 1.00, 4.04, 0.38, 'primary', bevel=0.012, ao=0.06)
    _block(p, 0.0, 0.0, 3.24, 3.40, 4.04, 0.36, 'primary', bevel=0.012, ao=0.02)
    for side in (-1, 1):
        for k in range(4):
            p.plate(V(-1.50 + k * 1.0, 0.50, side * 0.16), Z * side, Y, 0.86, 0.66, 0.022, 'primary', shrink=0.86, ao=0.05)
    # Round wall clock above chalkboard height, on the room side.
    with p.placed(aim(V(0.0, 2.86, 0.15), Z)):
        p.lathe([(0.27, 0.0), (0.27, 0.05), (0.23, 0.065), (0.215, 0.045)], 12, 'secondary', ao=0.04)
        p.lathe([(0.215, 0.045), (0.10, 0.045)], 12, 'skin', cap_end=True, ao=0.14)
        for k in range(12):
            angle = math.radians(30 * k)
            decal(p, V(math.cos(angle) * 0.18, 0.045, math.sin(angle) * 0.18), Y, V(math.cos(angle), 0, math.sin(angle)),
                  0.014 if k % 3 else 0.026, 0.04, 'secondary', lift=0.004)
        p.box(V(0.0, 0.055, -0.055), (0.022, 0.012, 0.13), 'secondary')
        p.box(V(0.045, 0.058, 0.03), (0.11, 0.012, 0.016), 'accent', right=V(0.82, 0, 0.57), up=Y)
        p.lathe([(0.022, 0.045), (0.016, 0.07)], 6, 'metal', cap_end=True, ao=0.10)
    # Speaker box at the top right, with a grille.
    _block(p, 1.36, 0.19, 2.72, 3.04, 0.46, 0.10, 'primary', bevel=0.014, ao=0.04)
    decal(p, V(1.36, 2.88, 0.24), Z, Y, 0.34, 0.22, 'secondary', ao=-0.06)
    for k in range(4):
        decal(p, V(1.36, 2.80 + k * 0.05, 0.24), Z, Y, 0.30, 0.016, 'metal', lift=0.012)


def prop_school_chalkboard(p):
    """3.2m green chalkboard: frame rails, chalk writing, a tray with chalk sticks and erasers, magnets, and a cork strip."""
    _block(p, 0.0, 0.0, 1.00, 2.24, 3.20, 0.06, 'primary', ao=-0.02)
    p.plate(V(0.0, 1.62, 0.03), Z, Y, 3.10, 1.16, 0.014, 'secondary', shrink=0.99, ao=-0.02)
    for y, height in ((2.26, 0.09), (1.00, 0.08)):
        p.box(V(0.0, y, 0.02), (3.30, height, 0.12), 'primary', bevel=0.014, ao=0.04)
    for sx in (-1.61, 1.61):
        p.box(V(sx, 1.63, 0.02), (0.09, 1.20, 0.12), 'primary', bevel=0.014, ao=0.04)
    # Chalk writing: a date line, text lines, a triangle, a circle, and the day-duty column.
    face = 0.044
    stroke(p, V(-1.46, 2.08, face), V(-0.96, 2.08, face), Z, 0.04, 'skin', ao=0.12)
    stroke(p, V(-1.46, 2.01, face), V(-1.06, 2.01, face), Z, 0.018, 'accent', ao=0.12)
    for y, x0, x1 in ((1.84, -1.44, -0.40), (1.70, -1.44, -0.10), (1.56, -1.44, -0.62), (1.42, -1.30, -0.26), (1.28, -1.30, -0.74)):
        stroke(p, V(x0, y, face), V(x1, y, face), Z, 0.032, 'skin', ao=0.10)
    triangle = (V(0.10, 1.26, face), V(0.72, 1.26, face), V(0.50, 1.80, face))
    for k in range(3):
        stroke(p, triangle[k], triangle[(k + 1) % 3], Z, 0.026, 'skin', ao=0.12)
    stroke(p, V(0.50, 1.80, face), V(0.50, 1.26, face), Z, 0.018, 'hair', ao=0.12)
    with p.placed(aim(V(-0.06, 1.98, face), Z)):
        p.lathe([(0.17, 0.004), (0.14, 0.004)], 10, 'accent', toward=Y, ao=0.12)
    stroke(p, V(1.14, 1.10, face), V(1.14, 2.16, face), Z, 0.022, 'skin', ao=0.10)
    for y in (1.96, 1.76, 1.56):
        decal(p, V(1.34, y, face), Z, Y, 0.09, 0.13, 'accent', ao=0.12)
    decal(p, V(1.34, 1.30, face), Z, Y, 0.09, 0.20, 'skin', ao=0.12)
    # Magnets at the top right.
    for k, region in enumerate(('accent', 'hair', 'eye', 'skin')):
        with p.placed(aim(V(0.44 + k * 0.14, 2.10, face), Z)):
            p.lathe([(0.036, 0.0), (0.030, 0.022)], 6, region, cap_end=True, ao=0.14)
    # Chalk tray with a front lip, chalk sticks, two erasers, and a dust cloth.
    p.box(V(0.0, 0.955, 0.13), (3.30, 0.05, 0.20), 'primary', bevel=0.012, ao=0.06)
    p.box(V(0.0, 0.99, 0.222), (3.30, 0.035, 0.018), 'primary', ao=0.08)
    for k, (cx, region, yaw) in enumerate(((-0.30, 'skin', 8), (-0.18, 'skin', -14), (-0.04, 'accent', 22), (0.10, 'hair', -6),
                                           (0.22, 'eye', 12), (0.86, 'skin', 3))):
        yaw = math.radians(yaw)
        p.box(V(cx, 0.992, 0.13 + 0.02 * (k % 2)), (0.095, 0.024, 0.024), region, right=V(math.cos(yaw), 0, math.sin(yaw)), up=Y,
              ao=0.14)
    for cx in (-0.78, 1.18):
        p.box(V(cx, 0.997, 0.13), (0.19, 0.034, 0.085), 'metal', ao=0.02)
        p.box(V(cx, 1.03, 0.13), (0.20, 0.034, 0.09), 'primary', bevel=0.008, ao=0.08)
        decal(p, V(cx, 1.047, 0.13), Y, Z, 0.05, 0.09, 'secondary', ao=-0.04)
    p.box(V(-1.34, 0.88, 0.236), (0.20, 0.22, 0.014), 'eye', ao=0.06)
    # Posts to the floor for standalone placement.
    for sx in (-1.42, 1.42):
        _block(p, sx, -0.02, 0.06, 1.00, 0.10, 0.10, 'primary', bevel=0.01)
        _block(p, sx, 0.0, 0.0, 0.06, 0.18, 0.30, 'primary', bevel=0.012, ao=-0.02)
    # Cork strip with pinned notes.
    _block(p, 0.0, 0.0, 2.31, 2.56, 3.20, 0.05, 'accent', bevel=0.008, ao=0.04)
    for nx, width, region, tilt in ((-1.20, 0.30, 'skin', 3), (-0.62, 0.40, 'eye', -4), (0.05, 0.34, 'skin', 2), (0.66, 0.28, 'hair', 5),
                                    (1.20, 0.36, 'skin', -3)):
        tilt = math.radians(tilt)
        up = V(math.sin(tilt), math.cos(tilt), 0.0)
        decal(p, V(nx, 2.43, 0.025), Z, up, width, 0.18, region, ao=0.12)
        decal(p, V(nx, 2.50, 0.025), Z, up, 0.03, 0.03, 'primary', lift=0.014)


def _desk(p, dz, *, loaded):
    """A tube-frame student desk with a rounded top, an open book cubby, and a bag hook."""
    for sx in (-0.31, 0.31):
        p.tube([V(sx, 0.02, dz - 0.21), V(sx, 0.02, dz + 0.21)], [0.020, 0.020], 5, 'metal', up=Y, cap_start=True, cap_end=True)
        for sz in (dz - 0.17, dz + 0.17):
            p.tube([V(sx, 0.02, sz), V(sx, 0.70, sz)], [0.018, 0.018], 5, 'metal', up=Z)
    p.tube([V(-0.31, 0.16, dz + 0.17), V(0.31, 0.16, dz + 0.17)], [0.015, 0.015], 4, 'metal', up=Y)
    # Cubby: a steel sleeve that is open at the student side (-Z).
    rings = [pk.rect_ring(V(0.0, 0.62, z), X, Y, 0.30, 0.06) for z in (dz - 0.19, dz + 0.17)]
    p.loft(rings, 'secondary', cap_end=True, two_sided=True, thickness=0.008, inner_region='secondary', inner_ao=-0.22, ao=-0.04)
    pillow(p, V(0.0, 0.703, dz), (0.68, 0.046, 0.46), 'primary', soft=0.014, corner=0.03, ao=0.06)
    p.tube([V(0.335, 0.64, dz), V(0.375, 0.62, dz), V(0.375, 0.58, dz)], [0.012] * 3, 4, 'metal', up=Z)
    if loaded:
        # Books in the cubby, an open notebook, a pencil, and a school bag on the hook.
        for k, (bx, region) in enumerate(((-0.14, 'accent'), (0.02, 'eye'), (0.15, 'skin'))):
            p.box(V(bx, 0.595 + 0.01 * k, dz - 0.14), (0.13, 0.035 + 0.01 * k, 0.12), region, ao=0.08)
        for side in (-1, 1):
            p.box(V(-0.08 + side * 0.058, 0.732, dz + 0.02), (0.112, 0.012, 0.16), 'skin', right=V(1, side * 0.10, 0), up=Y, ao=0.12)
        for k in range(3):
            decal(p, V(-0.135, 0.739, dz - 0.03 + k * 0.045), Y, Z, 0.08, 0.008, 'secondary')
        p.box(V(0.16, 0.734, dz), (0.016, 0.016, 0.17), 'accent', right=V(0.96, 0, 0.26), up=Y, ao=0.12)
        pillow(p, V(0.40, 0.44, dz), (0.09, 0.24, 0.32), 'secondary', soft=0.03, ao=0.0)
        p.plate(V(0.445, 0.47, dz), X, Y, 0.26, 0.13, 0.012, 'secondary', shrink=0.88, ao=0.06)
        decal(p, V(0.458, 0.47, dz), X, Y, 0.05, 0.05, 'metal', lift=0.004)
        p.tube([V(0.375, 0.55, dz - 0.09), V(0.375, 0.63, dz), V(0.375, 0.55, dz + 0.09)], [0.011] * 3, 4, 'accent', up=X)


def _chair(p, cz):
    """A tube-frame student chair with a rounded seat and a curved back board."""
    for sx in (-0.18, 0.18):
        for sz in (cz - 0.17, cz + 0.17):
            p.tube([V(sx, 0.0, sz), V(sx, 0.43, sz)], [0.016, 0.016], 5, 'metal', up=Z, cap_start=True)
        p.tube([V(sx, 0.43, cz - 0.17), V(sx, 0.80, cz - 0.215)], [0.016, 0.015], 5, 'metal', up=Z, cap_end=True)
        p.tube([V(sx, 0.14, cz - 0.17), V(sx, 0.14, cz + 0.17)], [0.012, 0.012], 4, 'metal', up=Y)
    p.tube([V(-0.18, 0.20, cz + 0.17), V(0.18, 0.20, cz + 0.17)], [0.012, 0.012], 4, 'metal', up=Y)
    pillow(p, V(0.0, 0.44, cz), (0.40, 0.04, 0.38), 'primary', soft=0.012, corner=0.05, ao=0.04)
    # Back board: three sections that curve around the sitter.
    back = [V(-0.20, 0.70, cz - 0.19), V(-0.08, 0.70, cz - 0.225), V(0.08, 0.70, cz - 0.225), V(0.20, 0.70, cz - 0.19)]
    p.tube(back, [(0.016, 0.09)] * 4, 4, 'primary', up=Y, phase=math.pi / 4, squareness=0.5, cap_start=True, cap_end=True, ao=0.06)


def prop_school_student_desk(p):
    """Student desk and chair set: books in the cubby, an open notebook, a pencil, and a school bag on the hook."""
    _desk(p, 0.16, loaded=True)
    _chair(p, -0.34)


def prop_school_student_desk_solo(p):
    """Standalone tube-frame student desk with an open cubby and a bag hook."""
    _desk(p, 0.0, loaded=False)


def prop_school_student_chair(p):
    """Standalone tube-frame student chair with a curved back board."""
    _chair(p, 0.0)


def prop_school_teacher_podium(p):
    """Teacher lectern: panelled body, a sloped reading top, a book stack, an attendance binder, and an apple."""
    _block(p, 0.0, 0.0, 0.0, 0.10, 0.96, 0.64, 'secondary', bevel=0.012, ao=-0.06)
    _block(p, 0.0, 0.0, 0.10, 1.02, 0.88, 0.56, 'primary', bevel=0.016, ao=0.02)
    p.plate(V(0.0, 0.56, 0.28), Z, Y, 0.66, 0.70, 0.022, 'primary', shrink=0.86, ao=0.06)
    p.plate(V(0.0, 0.62, 0.302), Z, V(1, 1, 0), 0.15, 0.15, 0.012, 'skin', shrink=0.78, ao=0.10)
    # Sloped reading top: high at the class side (+Z), low at the teacher side.
    p.loft([pk.rect_ring(V(0.0, 1.02, 0.02), X, Z, 0.49, 0.33), [V(0.49, 1.07, -0.31), V(0.49, 1.16, 0.35), V(-0.49, 1.16, 0.35),
                                                                      V(-0.49, 1.07, -0.31)]], 'primary', cap_start=True, cap_end=True, ao=0.06)
    slope = V(0.0, 0.99, -0.135).normalized()
    along = V(0.0, 0.135, 0.99)
    for k, (region, width) in enumerate((('accent', 0.26), ('eye', 0.24), ('skin', 0.22))):
        p.box(V(-0.22, 1.105, 0.0) + slope * (0.02 + k * 0.035), (width, 0.034, 0.18), region, right=X, up=slope, ao=0.10)
    p.box(V(0.20, 1.11, -0.06) + slope * 0.012, (0.24, 0.02, 0.30), 'secondary', right=X, up=slope, ao=0.02)
    decal(p, V(0.20, 1.11, -0.06) + slope * 0.022, slope, along, 0.16, 0.20, 'skin', lift=0.004)
    orb(p, (0.33, 1.20, 0.24), 0.05, 0.045, 6, 'accent', stacks=3, ao=0.12)


def prop_school_bookshelf(p):
    """Low classroom cabinet: eight open cubbies with books, binders, and a box, and a plant and a globe on top."""
    _block(p, 0.0, 0.0, 0.0, 0.10, 1.76, 0.44, 'primary', ao=-0.04)
    _block(p, 0.0, -0.19, 0.10, 1.00, 1.76, 0.06, 'secondary', ao=-0.12)
    for sx in (-0.86, -0.29, 0.29, 0.86):
        _block(p, sx, 0.0, 0.10, 1.00, 0.04, 0.44, 'primary', ao=0.02)
    for y in (0.53, 1.00):
        _block(p, 0.0, 0.0, y, y + 0.04, 1.76, 0.44, 'primary', ao=0.04)
    for row, y in enumerate((0.10, 0.57)):
        for col in range(3):
            x0 = -0.84 + col * 0.575
            for k, (region, height, width) in enumerate((('accent', 0.30, 0.07), ('eye', 0.26, 0.06), ('skin', 0.32, 0.08),
                                                         ('hair', 0.24, 0.06))[(row + col) % 2:][:3]):
                p.box(V(x0 + 0.08 + k * 0.095, y + height / 2, 0.04), (width, height, 0.26), region, ao=0.08)
            if (row + col) % 2 == 0:
                p.box(V(x0 + 0.42, y + 0.11, 0.06), (0.20, 0.22, 0.26), 'primary', ao=0.0)
    # A potted plant and a desk globe on the top.
    p.lathe([(0.07, 1.04), (0.10, 1.18)], 6, 'accent', center=(-0.56, 0, 0.0), cap_start=True, cap_end=True, ao=0.06)
    pc._geodesic_polyhedron(p, (-0.56, 1.32, 0.0), 0.16, 0.16, 0.15, 'hair', jitter=0.2, seed=3.0, ao=0.04)
    p.lathe([(0.10, 1.04), (0.03, 1.07), (0.02, 1.14)], 6, 'secondary', center=(0.50, 0, 0.0), cap_start=True, ao=0.0)
    orb(p, (0.50, 1.26, 0.0), 0.13, 0.13, 8, 'eye', stacks=4, ao=0.12)


# ==========================================================================
# HALLWAY, LOCKERS & VENDING MACHINES
# ==========================================================================

def prop_school_hallway_floor(p):
    """4.0m x 4.0m school corridor tile: checker terrazzo with small diamond inlays at the joints."""
    _block(p, 0.0, 0.0, 0.0, 0.10, 4.00, 4.00, 'secondary', ao=-0.08)
    for ix in (-1.50, -0.50, 0.50, 1.50):
        for iz in (-1.50, -0.50, 0.50, 1.50):
            region = 'skin' if ((int(ix + 2) + int(iz + 2)) % 2 == 0) else 'primary'
            p.plate(V(ix, 0.10, iz), Y, Z, 0.96, 0.96, 0.016, region, shrink=0.97, ao=0.03)
    for ix in (-1.0, 0.0, 1.0):
        for iz in (-1.0, 0.0, 1.0):
            decal(p, V(ix, 0.116, iz), Y, V(1, 0, 1), 0.16, 0.16, 'accent', ao=0.06, lift=0.006)


def prop_school_hallway_wall_door(p):
    """4.0m x 3.4m hallway wall with a doorway: wainscot panels, framed transom windows, a class sign, and an alarm."""
    _block(p, -1.34, 0.0, 0.0, 3.40, 1.32, 0.28, 'skin', bevel=0.012, ao=0.02)
    _block(p, 1.34, 0.0, 0.0, 3.40, 1.32, 0.28, 'skin', bevel=0.012, ao=0.02)
    _block(p, 0.0, 0.0, 2.22, 3.40, 1.44, 0.28, 'skin', bevel=0.012, ao=0.03)
    for sx in (-1.34, 1.34):
        _block(p, sx, 0.0, 0.0, 0.96, 1.34, 0.30, 'primary', ao=-0.02)
        _block(p, sx, 0.0, 0.94, 1.00, 1.36, 0.34, 'primary', bevel=0.01, ao=0.06)
        for side in (-1, 1):
            p.plate(V(sx, 0.50, side * 0.15), Z * side, Y, 1.06, 0.66, 0.02, 'primary', shrink=0.88, ao=0.05)
        _framed_glass(p, sx, 2.36, 3.00, 1.06, 0.34, glass=0.30, columns=2, rows=1, frame='primary')
    # Door frame trim and track lintel.
    for sx in (-0.70, 0.70):
        _block(p, sx, 0.0, 0.0, 2.16, 0.08, 0.34, 'primary', ao=0.04)
    _block(p, 0.0, 0.0, 2.16, 2.26, 1.62, 0.36, 'primary', bevel=0.01, ao=0.04)
    # Class signs that project from the two faces of the wall, and a fire alarm lamp on the hallway side.
    for side in (-1, 1):
        _block(p, 0.52 * side, side * 0.26, 2.44, 2.66, 0.04, 0.24, 'skin', bevel=0.006, ao=0.10)
        for face in (-1, 1):
            decal(p, V(0.52 * side + face * 0.02, 2.55, side * 0.27), X * face, Y, 0.16, 0.10, 'accent', ao=0.12)
    with p.placed(aim(V(-1.30, 2.02, 0.14), Z)):
        p.lathe([(0.10, 0.0), (0.10, 0.04), (0.06, 0.10)], 8, 'accent', cap_end=True, ao=0.14)
    _block(p, -1.30, 0.16, 1.62, 1.84, 0.20, 0.05, 'accent', bevel=0.01, ao=0.08)
    decal(p, V(-1.30, 1.73, 0.185), Z, Y, 0.10, 0.10, 'skin', ao=0.10)


def prop_school_hallway_sliding_door(part):
    """Animated sliding classroom door: panelled lower half, a glass grid, a recessed handle, a floor track, and a rail."""
    contract = make_contract(
        ['root', 'door'],
        {'root': None, 'door': 'root'},
        {'root': [0.0, 0.0, 0.0], 'door': [0.0, 0.0, 0.0]},
    )
    with part.skinned(pk.rigid(root=1.0)):
        _block(part, 0.0, 0.0, 0.0, 0.04, 2.40, 0.16, 'metal', ao=-0.04)
        _block(part, 0.0, 0.0, 0.035, 0.05, 2.36, 0.03, 'secondary', ao=-0.10)
        _block(part, 0.0, 0.0, 2.16, 2.24, 2.40, 0.18, 'primary', bevel=0.01, ao=0.04)
    with part.skinned(pk.rigid(door=1.0)):
        _block(part, 0.0, 0.0, 0.05, 0.96, 1.18, 0.08, 'primary', bevel=0.01, ao=0.02)
        _block(part, 0.0, 0.0, 0.05, 0.17, 1.19, 0.09, 'metal', ao=0.04)
        for sx in (-0.54, 0.54):
            _block(part, sx, 0.0, 0.96, 2.14, 0.10, 0.08, 'primary', bevel=0.008)
        _block(part, 0.0, 0.0, 2.04, 2.14, 1.18, 0.08, 'primary', bevel=0.008)
        _block(part, 0.0, 0.0, 0.96, 2.04, 0.98, 0.03, 'eye', ao=0.14)
        _block(part, 0.0, 0.0, 0.96, 2.04, 0.04, 0.06, 'primary', ao=0.04)
        for y in (1.32, 1.68):
            _block(part, 0.0, 0.0, y - 0.02, y + 0.02, 0.98, 0.06, 'primary', ao=0.04)
        for side in (-1, 1):
            for sx in (-0.27, 0.27):
                part.plate(V(sx, 0.56, side * 0.04), Z * side, Y, 0.44, 0.62, 0.016, 'primary', shrink=0.84, ao=0.06)
            decal(part, V(-0.50 * side, 1.06, side * 0.04), Z * side, Y, 0.05, 0.22, 'secondary', ao=-0.10)
            decal(part, V(-0.50 * side, 1.06, side * 0.04), Z * side, Y, 0.026, 0.16, 'metal', lift=0.012)
    return contract


def _sliding_door_clips(contract):
    return [
        sample_prop_clip(contract, 'Closed', 0.8, 12, lambda u, _t: {'door': {'pos': (0.0, 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Opening', 1.2, 20, lambda u, _t: {'door': {'pos': (1.08 * ease(u), 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Open', 1.2, 12, lambda u, _t: {'door': {'pos': (1.08, 0.0, 0.0)}}),
    ]


def _locker_door_marks(p, x, z, *, y_top=1.90):
    """Vent slats, a name tag, and a number plate on one locker door face at depth `z`."""
    for y in (y_top - 0.14, y_top - 0.20, y_top - 0.26, 0.30, 0.36, 0.42):
        decal(p, V(x, y, z), Z, Y, 0.28, 0.03, 'secondary', ao=-0.10)
    decal(p, V(x, y_top - 0.40, z), Z, Y, 0.20, 0.07, 'skin', ao=0.12)
    decal(p, V(x, y_top - 0.40, z), Z, Y, 0.14, 0.03, 'accent', lift=0.012)


def prop_school_locker_bank(p):
    """Three steel student lockers: inset doors, vent slats, name tags, handles with one padlock, and items on top."""
    _block(p, 0.0, 0.0, 0.0, 0.12, 1.56, 0.50, 'secondary', bevel=0.01, ao=-0.08)
    _block(p, 0.0, 0.0, 0.12, 1.96, 1.54, 0.48, 'primary', bevel=0.015, ao=0.02)
    for k, sx in enumerate((-0.50, 0.0, 0.50)):
        p.plate(V(sx, 1.04, 0.24), Z, Y, 0.47, 1.76, 0.024, 'skin', shrink=0.95, corner=0.03, ao=0.04)
        _locker_door_marks(p, sx, 0.264)
        p.box(V(sx + 0.16, 1.06, 0.275), (0.04, 0.16, 0.03), 'metal', bevel=0.008, ao=0.10)
        decal(p, V(sx + 0.16, 0.94, 0.264), Z, Y, 0.04, 0.04, 'secondary')
        if k == 1:
            p.box(V(sx + 0.16, 0.93, 0.285), (0.06, 0.07, 0.03), 'accent', bevel=0.008, ao=0.12)
    # A box, a ball, and two books on the top.
    p.box(V(-0.44, 2.07, -0.02), (0.44, 0.22, 0.34), 'accent', ao=0.02)
    decal(p, V(-0.44, 2.181, -0.02), Y, X, 0.06, 0.44, 'skin', lift=0.004)
    orb(p, (0.14, 2.085, 0.02), 0.125, 0.125, 8, 'accent', stacks=4, ao=0.10)
    for k, region in enumerate(('eye', 'hair')):
        p.box(V(0.52, 1.98 + k * 0.045, 0.0), (0.30 - k * 0.04, 0.04, 0.22), region, right=V(1, 0, 0.12 * k), up=Y, ao=0.08)


def prop_school_locker_animated(part):
    """Interactive student locker: a door on a hinge, and a shelf, books, a jacket, and indoor shoes inside."""
    contract = make_contract(
        ['root', 'door'],
        {'root': None, 'door': 'root'},
        {'root': [0.0, 0.0, 0.0], 'door': [-0.24, 1.02, 0.24]},
    )
    with part.skinned(pk.rigid(root=1.0)):
        _block(part, 0.0, 0.0, 0.0, 0.12, 0.54, 0.52, 'secondary', ao=-0.08)
        _block(part, 0.0, -0.22, 0.12, 1.96, 0.52, 0.06, 'primary', ao=-0.04)
        for sx in (-0.24, 0.24):
            _block(part, sx, 0.0, 0.12, 1.96, 0.05, 0.48, 'primary', ao=0.0)
        _block(part, 0.0, 0.0, 1.90, 1.96, 0.54, 0.50, 'primary', ao=0.04)
        decal(part, V(0.0, 1.02, -0.19), Z, Y, 0.43, 1.76, 'secondary', ao=-0.16, lift=0.002)
        _block(part, 0.0, 0.0, 1.38, 1.42, 0.44, 0.42, 'metal', ao=0.02)
        # Inside: books on the shelf, a jacket on a hook, and indoor shoes at the bottom.
        for k, (region, height) in enumerate((('accent', 0.24), ('eye', 0.20), ('skin', 0.26))):
            part.box(V(-0.12 + k * 0.085, 1.42 + height / 2, 0.0), (0.07, height, 0.20), region, ao=0.10)
        part.tube([V(0.0, 1.34, -0.10), V(0.0, 1.30, -0.04)], [0.012, 0.012], 4, 'metal', up=X)
        puffy_slab(part, [V(-0.15, 1.30, -0.02), V(0.15, 1.30, -0.02), V(0.19, 1.14, -0.02), V(0.13, 0.62, -0.02),
                          V(-0.13, 0.62, -0.02), V(-0.19, 1.14, -0.02)], 0.05, 'secondary', shrink=0.82, ao=0.02)
        decal(part, V(0.0, 1.16, 0.032), Z, Y, 0.03, 0.26, 'accent', lift=0.004)
        for sx in (-0.08, 0.08):
            pillow(part, V(sx, 0.17, 0.02), (0.11, 0.09, 0.26), 'skin', soft=0.03, ao=0.10)
            decal(part, V(sx, 0.20, 0.151), Z, Y, 0.09, 0.03, 'accent', lift=0.004)
    with part.skinned(pk.rigid(door=1.0)):
        _block(part, 0.0, 0.24, 0.14, 1.90, 0.48, 0.04, 'skin', bevel=0.008, ao=0.04)
        _locker_door_marks(part, 0.0, 0.26, y_top=1.86)
        part.box(V(0.16, 1.04, 0.275), (0.04, 0.16, 0.03), 'metal', bevel=0.008, ao=0.10)
        # Inside of the door: a mirror and a photo.
        decal(part, V(0.0, 1.50, 0.22), -Z, Y, 0.24, 0.30, 'eye', ao=0.16)
        decal(part, V(0.04, 1.12, 0.22), -Z, V(0.1, 1, 0), 0.14, 0.12, 'hair', ao=0.12)
    return contract


def _locker_clips(contract):
    return [
        sample_prop_clip(contract, 'Closed', 0.8, 12, lambda u, _t: {'door': {'rot': (0.0, 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Opening', 1.1, 20, lambda u, _t: {'door': {'rot': (0.0, -1.65 * ease(u), 0.0)}}),
        sample_prop_clip(contract, 'Open', 1.2, 12, lambda u, _t: {'door': {'rot': (0.0, -1.65, 0.0)}}),
    ]


def prop_school_shoe_cubby(p):
    """Entrance shoe lockers: sixteen open cubbies, indoor shoe pairs, a pink letter with a seal, and a plant."""
    _block(p, 0.0, 0.0, 0.0, 0.12, 1.88, 0.46, 'secondary', ao=-0.08)
    _block(p, 0.0, -0.18, 0.12, 1.48, 1.84, 0.06, 'secondary', ao=-0.14)
    for sx in (-0.90, -0.45, 0.0, 0.45, 0.90):
        _block(p, sx, 0.0, 0.12, 1.48, 0.04, 0.42, 'primary', ao=0.02)
    for y in (0.12, 0.45, 0.78, 1.11, 1.44):
        _block(p, 0.0, 0.0, y, y + 0.04, 1.84, 0.42, 'primary', ao=0.04)
    # Indoor shoe pairs with coloured toe caps.
    for col, row in ((0, 0), (2, 0), (3, 1), (1, 2), (0, 3), (3, 3), (2, 2)):
        cx, y = -0.675 + col * 0.45, 0.16 + row * 0.33
        for dx in (-0.075, 0.075):
            p.box(V(cx + dx, y + 0.04, 0.04), (0.11, 0.08, 0.26), 'skin', bevel=0.022, ao=0.10)
            decal(p, V(cx + dx, y + 0.06, 0.171), Z, Y, 0.07, 0.03, 'accent' if (col + row) % 2 else 'eye', lift=0.004)
    # The letter with a seal, in the cubby at the middle.
    p.box(V(-0.225, 0.835, 0.14), (0.22, 0.014, 0.16), 'hair', right=V(0.94, 0, 0.34), up=Y, ao=0.16)
    decal(p, V(-0.225, 0.842, 0.14), Y, V(0.34, 0, -0.94), 0.045, 0.045, 'accent', lift=0.004)
    p.lathe([(0.08, 1.48), (0.11, 1.62)], 6, 'accent', center=(0.62, 0, 0.0), cap_start=True, cap_end=True, ao=0.06)
    pc._geodesic_polyhedron(p, (0.62, 1.74, 0.0), 0.16, 0.14, 0.15, 'hair', jitter=0.2, seed=6.0, ao=0.04)


_DRINK_COLOURS = ('accent', 'skin', 'hair', 'eye', 'secondary')


def prop_school_vending_machine(part):
    """Animated drinks vending machine: a backlit recessed display with three drink shelves, buttons, a coin panel, and a chute."""
    contract = make_contract(
        ['root', 'flap', 'can'],
        {'root': None, 'flap': 'root', 'can': 'root'},
        {'root': [0.0, 0.0, 0.0], 'flap': [0.0, 0.46, 0.38], 'can': [0.0, 0.34, 0.30]},
    )
    with part.skinned(pk.rigid(root=1.0)):
        pillow(part, V(0.0, 0.97, -0.04), (1.06, 1.94, 0.68), 'primary', soft=0.035, corner=0.03, ao=0.04)
        # Front frame around the display recess: sign band, stiles, coin panel, and label band.
        part.box(V(0.0, 1.83, 0.34), (1.06, 0.20, 0.08), 'skin', bevel=0.012, ao=0.10)
        decal(part, V(-0.16, 1.83, 0.38), Z, Y, 0.56, 0.10, 'accent', ao=0.14)
        decal(part, V(0.32, 1.83, 0.38), Z, Y, 0.20, 0.10, 'primary', ao=0.06)
        part.box(V(-0.50, 1.32, 0.34), (0.06, 0.82, 0.08), 'primary', ao=0.04)
        part.box(V(0.40, 1.32, 0.34), (0.26, 0.82, 0.08), 'metal', ao=0.06)
        part.box(V(0.0, 0.825, 0.34), (1.06, 0.17, 0.08), 'primary', ao=0.04)
        decal(part, V(-0.13, 0.825, 0.38), Z, Y, 0.62, 0.09, 'skin', ao=0.12)
        for k in range(4):
            decal(part, V(-0.34 + k * 0.14, 0.825, 0.38), Z, Y, 0.09, 0.05, 'accent' if k % 2 else 'eye', lift=0.014)
        # Backlit display recess with three shelves of drinks and one button below each drink.
        decal(part, V(-0.125, 1.32, 0.30), Z, Y, 0.70, 0.82, 'eye', ao=0.26, lift=0.003)
        for row in range(3):
            shelf = 0.93 + row * 0.265
            part.box(V(-0.125, shelf, 0.335), (0.70, 0.03, 0.07), 'skin', ao=0.10)
            for k in range(5):
                x = -0.385 + k * 0.13
                colour = _DRINK_COLOURS[(k + row * 2) % 5]
                if row == 2:
                    part.lathe([(0.034, shelf + 0.015), (0.034, shelf + 0.12), (0.016, shelf + 0.17), (0.016, shelf + 0.20)], 5, colour,
                               center=(x, 0, 0.335), band_regions=[colour, colour, 'metal'], cap_end=True, ao=0.14)
                else:
                    part.lathe([(0.036, shelf + 0.015), (0.036, shelf + 0.15), (0.026, shelf + 0.165)], 5, colour,
                               center=(x, 0, 0.335), band_regions=[colour, 'metal'], cap_end=True, ao=0.14)
                decal(part, V(x, shelf, 0.37), Z, Y, 0.06, 0.018, 'accent' if (k + row) % 3 else 'eye', lift=0.004)
        # Coin panel: status display, coin slot, bill slot, keypad, and return lever.
        decal(part, V(0.40, 1.62, 0.38), Z, Y, 0.18, 0.08, 'eye', ao=0.24)
        part.plate(V(0.40, 1.44, 0.38), Z, Y, 0.12, 0.14, 0.014, 'skin', shrink=0.84, ao=0.10)
        decal(part, V(0.40, 1.44, 0.394), Z, Y, 0.016, 0.07, 'secondary', lift=0.004)
        decal(part, V(0.40, 1.27, 0.38), Z, Y, 0.16, 0.05, 'secondary', ao=-0.06)
        decal(part, V(0.40, 1.27, 0.38), Z, Y, 0.11, 0.016, 'eye', lift=0.014)
        for k in range(6):
            decal(part, V(0.355 + (k % 3) * 0.045, 1.16 - (k // 3) * 0.05, 0.38), Z, Y, 0.03, 0.03, 'skin')
        part.box(V(0.40, 1.00, 0.39), (0.07, 0.05, 0.04), 'accent', bevel=0.008, ao=0.12)
        # Lower panel: an advert, vent slits, and the pickup chute sleeve with a dark inside.
        part.box(V(0.0, 0.42, 0.335), (1.06, 0.64, 0.07), 'primary', ao=0.02)
        decal(part, V(0.0, 0.635, 0.37), Z, Y, 0.74, 0.10, 'skin', ao=0.12)
        decal(part, V(-0.20, 0.635, 0.37), Z, Y, 0.22, 0.05, 'accent', lift=0.014)
        for k in range(5):
            decal(part, V(-0.24 + k * 0.12, 0.15, 0.37), Z, Y, 0.08, 0.03, 'secondary', ao=-0.08)
        rings = [pk.rect_ring(V(0.0, 0.35, z), X, Y, 0.37, 0.13) for z in (0.36, 0.45)]
        part.loft(rings, 'metal', two_sided=True, thickness=0.008, inner_region='secondary', inner_ao=-0.22, ao=0.06)
        decal(part, V(0.0, 0.35, 0.37), Z, Y, 0.72, 0.24, 'secondary', ao=-0.20, lift=0.003)
    with part.skinned(pk.rigid(flap=1.0)):
        _block(part, 0.0, 0.445, 0.25, 0.46, 0.70, 0.016, 'metal', ao=0.08)
        decal(part, V(0.0, 0.36, 0.453), Z, Y, 0.30, 0.04, 'skin', lift=0.004)
    with part.skinned(pk.rigid(can=1.0)):
        with part.placed(Matrix.Translation(V(0.0, 0.27, 0.40)) @ Matrix.Rotation(math.radians(90), 4, 'Z')):
            part.lathe([(0.026, -0.075), (0.038, -0.06), (0.038, 0.06), (0.026, 0.075)], 6, 'accent',
                       band_regions=['metal', 'accent', 'metal'], cap_start=True, cap_end=True, ao=0.14)
    return contract


def _vending_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 1.2, 12, lambda u, _t: {
            'flap': {'rot': (0.0, 0.0, 0.0)},
            'can': {'pos': (0.0, 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Dispense', 1.4, 20, lambda u, _t: {
            'flap': {'rot': (-0.65 * pingpong(u), 0.0, 0.0)},
            'can': {'pos': (0.0, -0.04 * ease(u), 0.18 * ease(u))},
        }),
    ]


def prop_school_notice_board(p):
    """Hallway cork board: a wood frame, club posters with title bars and text lines, a tab flyer, and pins."""
    for sx in (-0.84, 0.84):
        _block(p, sx, 0.0, 0.06, 0.98, 0.09, 0.10, 'primary', bevel=0.01)
        _block(p, sx, 0.0, 0.0, 0.06, 0.16, 0.34, 'primary', bevel=0.012, ao=-0.02)
    _block(p, 0.0, 0.0, 0.98, 1.90, 1.70, 0.06, 'secondary', ao=-0.04)
    for y, height in ((1.92, 0.09), (0.97, 0.08)):
        p.box(V(0.0, y, 0.02), (1.86, height, 0.12), 'primary', bevel=0.014, ao=0.04)
    for sx in (-0.885, 0.885):
        p.box(V(sx, 1.445, 0.02), (0.09, 0.90, 0.12), 'primary', bevel=0.014, ao=0.04)
    face = 0.03
    for px, py, w, h, region, title, tilt in ((-0.56, 1.56, 0.34, 0.46, 'skin', 'accent', 3), (-0.12, 1.46, 0.40, 0.56, 'accent', 'skin', -2),
                                               (0.36, 1.60, 0.36, 0.40, 'eye', 'skin', 4), (0.66, 1.20, 0.30, 0.26, 'hair', 'accent', -5),
                                               (-0.60, 1.14, 0.28, 0.22, 'skin', 'eye', -3)):
        tilt = math.radians(tilt)
        up, right = V(math.sin(tilt), math.cos(tilt), 0.0), V(math.cos(tilt), -math.sin(tilt), 0.0)
        centre = V(px, py, face)
        decal(p, centre, Z, up, w, h, region, ao=0.12)
        decal(p, centre + up * (h * 0.32), Z, up, w * 0.74, h * 0.16, title, lift=0.014)
        for k in range(2):
            decal(p, centre - up * (h * 0.08 + k * h * 0.16), Z, up, w * 0.66, h * 0.05, 'secondary', lift=0.014)
        with p.placed(aim(centre + up * (h * 0.46) + V(0, 0, 0.012), Z)):
            p.lathe([(0.022, 0.0), (0.016, 0.02)], 5, 'primary', cap_end=True, ao=0.14)
    # A flyer with tear-off tabs.
    decal(p, V(0.26, 1.16, face), Z, Y, 0.26, 0.20, 'skin', ao=0.12)
    for k in range(5):
        decal(p, V(0.16 + k * 0.05, 1.03, face), Z, Y, 0.036, 0.07, 'skin', ao=0.08)


def prop_school_water_fountain(p):
    """Hallway wash trough: a tiled front, a steel basin, three taps with cross handles, and a soap net."""
    _block(p, 0.0, 0.0, 0.0, 0.72, 1.48, 0.54, 'skin', bevel=0.018, ao=0.04)
    for k in range(6):
        for row in range(2):
            p.plate(V(-0.60 + k * 0.24, 0.20 + row * 0.30, 0.27), Z, Y, 0.22, 0.27, 0.012, 'eye' if (k + row) % 3 == 0 else 'skin',
                    shrink=0.92, ao=0.06)
    # Basin: a rim, and a sleeve with a dark inside floor.
    p.box(V(0.0, 0.78, 0.02), (1.52, 0.12, 0.58), 'metal', bevel=0.016, ao=0.08)
    decal(p, V(0.0, 0.84, 0.05), Y, Z, 1.34, 0.38, 'secondary', ao=-0.14, lift=0.004)
    _block(p, 0.0, -0.22, 0.84, 1.30, 1.50, 0.10, 'skin', bevel=0.014, ao=0.04)
    decal(p, V(0.0, 1.10, -0.17), Z, Y, 1.30, 0.22, 'eye', ao=0.16)
    for sx in (-0.44, 0.0, 0.44):
        p.tube([V(sx, 0.98, -0.18), V(sx, 0.98, -0.03), V(sx, 0.90, -0.03)], [0.024, 0.022, 0.018], 5, 'metal', up=X)
        p.box(V(sx, 1.02, -0.12), (0.10, 0.02, 0.024), 'metal', ao=0.10)
        p.box(V(sx, 1.02, -0.12), (0.024, 0.02, 0.10), 'metal', ao=0.10)
    # A soap bar in a net that hangs from the left tap.
    p.tube([V(-0.44, 0.96, -0.03), V(-0.40, 0.90, 0.02)], [0.006, 0.006], 3, 'secondary', up=X)
    orb(p, (-0.39, 0.86, 0.03), 0.045, 0.055, 6, 'accent', stacks=3, ao=0.12)


# ==========================================================================
# ROOFTOP SET
# ==========================================================================

def prop_school_rooftop_floor(p):
    """4.0m x 4.0m rooftop slab: four concrete panels with seams, a slotted drain, and a painted edge line."""
    _block(p, 0.0, 0.0, 0.0, 0.12, 4.00, 4.00, 'secondary', ao=-0.08)
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            p.plate(V(sx, 0.12, sz), Y, Z, 1.92, 1.92, 0.02, 'skin' if sx * sz > 0 else 'primary', shrink=0.98, ao=0.03)
    p.plate(V(0.0, 0.14, 0.0), Y, Z, 0.46, 0.46, 0.012, 'metal', shrink=0.90, ao=0.02)
    for k in range(5):
        decal(p, V(-0.14 + k * 0.07, 0.152, 0.0), Y, Z, 0.028, 0.30, 'secondary', ao=-0.12, lift=0.003)
    for sx, sz, yaw in ((-1.2, 0.7, 20), (0.9, -1.3, -35), (1.3, 1.1, 60)):
        yaw = math.radians(yaw)
        decal(p, V(sx, 0.14, sz), Y, V(math.cos(yaw), 0, math.sin(yaw)), 0.016, 0.52, 'secondary', ao=-0.06, lift=0.003)


def prop_school_rooftop_fence(p):
    """4.0m x 2.4m rooftop safety fence: a kerb with a cap, posts with bent tops, rails, and a diamond wire mesh."""
    _block(p, 0.0, 0.0, 0.0, 0.38, 4.00, 0.34, 'skin', bevel=0.02, ao=0.02)
    _block(p, 0.0, 0.0, 0.36, 0.43, 4.00, 0.40, 'primary', bevel=0.014, ao=0.06)
    for sx in (-1.92, -0.64, 0.64, 1.92):
        p.tube([V(sx, 0.40, 0.0), V(sx, 2.16, 0.0), V(sx, 2.38, -0.14)], [0.036, 0.034, 0.030], 6, 'metal', up=Z, cap_end=True,
               ao=0.06)
        _block(p, sx, 0.0, 0.42, 0.48, 0.12, 0.12, 'metal', ao=0.02)
    for sy in (0.50, 2.16):
        p.tube([V(-1.96, sy, 0.0), V(1.96, sy, 0.0)], [0.026, 0.026], 5, 'metal', up=Y, cap_start=True, cap_end=True, ao=0.06)
    p.tube([V(-1.96, 2.38, -0.14), V(1.96, 2.38, -0.14)], [0.022, 0.022], 4, 'metal', up=Y, cap_start=True, cap_end=True, ao=0.06)
    # Diamond mesh: wires at +45 and -45 degrees, cut at the rails.
    low, high, left, right = 0.50, 2.16, -1.92, 1.92
    step = 0.32
    span = high - low
    count = int((right - left + span) / step) + 1
    for k in range(count):
        for slope in (1, -1):
            x0 = left - span + k * step if slope > 0 else left + k * step
            xa, ya = x0, low if slope > 0 else high
            xb, yb = x0 + span, high if slope > 0 else low
            if xa < left:
                ya += (left - xa) * slope
                xa = left
            if xb > right:
                yb -= (xb - right) * slope
                xb = right
            if xb - xa < 0.05:
                continue
            p.tube([V(xa, ya, 0.0), V(xb, yb, 0.0)], [0.011, 0.011], 3, 'metal', up=Z, ao=0.02)


def prop_school_rooftop_access(p):
    """Rooftop stairwell house: a roof slab, a steel door with a frame and a window, a lamp, a duct unit, a ladder, and a pipe."""
    _block(p, 0.0, 0.0, 0.0, 2.84, 2.86, 3.24, 'skin', bevel=0.03, ao=0.02)
    _block(p, 0.0, 0.0, 0.0, 0.30, 2.90, 3.28, 'secondary', ao=-0.06)
    _block(p, 0.0, 0.0, 2.84, 3.04, 3.10, 3.48, 'secondary', bevel=0.03, ao=0.04)
    # Steel door on +Z, with a frame, a window, a handle, and a lamp above.
    for sx in (-0.64, 0.64):
        _block(p, sx, 1.65, 0.0, 2.28, 0.12, 0.12, 'secondary', ao=0.0)
    _block(p, 0.0, 1.65, 2.24, 2.36, 1.40, 0.12, 'secondary', ao=0.0)
    _block(p, 0.0, 1.64, 0.04, 2.24, 1.16, 0.08, 'metal', bevel=0.015, ao=0.06)
    p.plate(V(0.0, 1.66, 1.68), Z, Y, 0.44, 0.50, 0.02, 'eye', shrink=0.84, ao=0.18)
    for y in (0.36, 0.88):
        p.plate(V(0.0, y + 0.10, 1.68), Z, Y, 0.90, 0.40, 0.018, 'metal', shrink=0.90, ao=0.02)
    p.box(V(0.42, 1.10, 1.71), (0.14, 0.05, 0.07), 'accent', bevel=0.01, ao=0.10)
    decal(p, V(0.0, 2.06, 1.68), Z, Y, 0.50, 0.12, 'hair', ao=0.12)
    with p.placed(aim(V(0.0, 2.58, 1.62), Z)):
        p.lathe([(0.13, 0.0), (0.13, 0.05), (0.09, 0.14)], 8, 'eye', band_regions=['metal', 'eye'], cap_end=True, ao=0.22)
    # Side window on +X, a ladder on -X, and a down pipe.
    p.plate(V(1.43, 1.70, 0.0), X, Y, 1.00, 0.70, 0.03, 'secondary', shrink=0.92, ao=0.0)
    p.plate(V(1.46, 1.70, 0.0), X, Y, 0.86, 0.56, 0.02, 'eye', shrink=0.90, ao=0.16)
    for lz in (-0.22, 0.22):
        p.tube([V(-1.50, 0.0, lz), V(-1.50, 3.20, lz)], [0.026, 0.026], 4, 'metal', up=X, cap_start=True, cap_end=True)
    for k in range(9):
        p.box(V(-1.50, 0.34 + k * 0.34, 0.0), (0.03, 0.03, 0.46), 'metal')
    p.tube([V(1.30, 2.86, -1.50), V(1.30, 2.86, -1.68), V(1.30, 0.0, -1.68)], [0.05, 0.05, 0.05], 5, 'metal', up=X, cap_end=True,
           ao=0.02)
    # Duct unit with a fan grille, and a vent pipe, on the roof.
    _block(p, 0.68, -0.54, 3.04, 3.64, 0.80, 0.80, 'metal', bevel=0.03, ao=0.08)
    with p.placed(aim(V(0.68, 3.64, -0.54), Y)):
        p.lathe([(0.30, 0.0), (0.30, 0.04), (0.24, 0.05), (0.22, 0.01)], 10, 'secondary', cap_end=True, ao=-0.08)
        for k in range(3):
            part_angle = math.radians(60 * k)
            p.box(V(0, 0.03, 0), (0.50, 0.02, 0.05), 'metal', right=V(math.cos(part_angle), 0, math.sin(part_angle)), up=Y)
    p.tube([V(-0.80, 3.04, 0.70), V(-0.80, 3.46, 0.70), V(-0.80, 3.56, 0.84)], [0.09, 0.09, 0.08], 6, 'metal', up=X, cap_end=True,
           ao=0.04)


def prop_school_rooftop_bench(p):
    """Rooftop lunch bench: slat seat and back, steel end frames, a wrapped lunch box, chopsticks, and a drink can."""
    for sx in (-0.70, 0.70):
        p.tube([V(sx, 0.0, 0.20), V(sx, 0.43, 0.18), V(sx, 0.43, -0.20), V(sx, 0.86, -0.27)], [0.028] * 4, 4, 'metal', up=X,
               cap_start=True, cap_end=True, ao=0.02)
        p.tube([V(sx, 0.0, -0.22), V(sx, 0.43, -0.20)], [0.028, 0.028], 4, 'metal', up=X, cap_start=True)
    for sz in (-0.15, 0.0, 0.15):
        pillow(p, V(0.0, 0.465, sz), (1.68, 0.05, 0.13), 'primary', soft=0.014, ao=0.05)
    for y, z in ((0.66, -0.245), (0.80, -0.268)):
        pillow(p, V(0.0, y, z), (1.68, 0.11, 0.04), 'primary', soft=0.012, ao=0.05)
    # Lunch box in a tied cloth, chopsticks, and a can.
    pillow(p, V(-0.34, 0.54, 0.0), (0.22, 0.10, 0.17), 'hair', soft=0.03, ao=0.10)
    for sx in (-1, 1):
        p.box(V(-0.34 + sx * 0.03, 0.61, 0.0), (0.07, 0.05, 0.03), 'hair', right=V(1, sx * 0.6, 0), up=Y, ao=0.14)
    for dz in (-0.01, 0.012):
        p.box(V(-0.06, 0.497, 0.03 + dz), (0.20, 0.008, 0.008), 'secondary', right=V(0.9, 0, 0.44), up=Y)
    p.lathe([(0.026, 0.49), (0.036, 0.505), (0.036, 0.60), (0.026, 0.615)], 6, 'eye', center=(0.22, 0, 0.03),
            band_regions=['metal', 'eye', 'metal'], cap_end=True, ao=0.16)


def prop_school_water_tower(p):
    """Rooftop water tank: braced steel legs, a deck, a banded tank with a cone roof and a hatch, a caged ladder, and a pipe."""
    for sx in (-0.64, 0.64):
        for sz in (-0.64, 0.64):
            p.tube([V(sx, 0.0, sz), V(sx * 0.85, 1.24, sz * 0.85)], [0.06, 0.05], 5, 'metal', up=Z, cap_start=True)
            _block(p, sx, sz, 0.0, 0.05, 0.22, 0.22, 'secondary', ao=-0.04)
    for a, b in (((-0.64, -0.64), (0.64, -0.64)), ((0.64, -0.64), (0.64, 0.64)), ((0.64, 0.64), (-0.64, 0.64)), ((-0.64, 0.64), (-0.64, -0.64))):
        p.tube([V(a[0] * 0.97, 0.22, a[1] * 0.97), V(b[0] * 0.87, 1.10, b[1] * 0.87)], [0.022, 0.022], 4, 'metal', up=Y, ao=0.0)
        p.tube([V(b[0] * 0.97, 0.22, b[1] * 0.97), V(a[0] * 0.87, 1.10, a[1] * 0.87)], [0.022, 0.022], 4, 'metal', up=Y, ao=0.0)
    _block(p, 0.0, 0.0, 1.22, 1.34, 1.74, 1.74, 'secondary', bevel=0.02)
    tank = [(0.82, 1.34), (0.86, 1.46), (0.86, 2.62), (0.82, 2.72)]
    p.lathe(tank, 12, 'skin', cap_start=True, band_regions=['metal', 'skin', 'metal'], ao=0.06)
    for y in (1.78, 2.20):
        p.lathe([(0.862, y - 0.05), (0.89, y - 0.02), (0.89, y + 0.02), (0.862, y + 0.05)], 12, 'accent', ao=0.08)
    p.lathe([(0.84, 2.70), (0.88, 2.74), (0.30, 3.00), (0.24, 3.00)], 12, 'accent', cap_end=True,
            band_regions=['metal', 'accent', 'accent'], ao=0.08)
    p.lathe([(0.20, 3.00), (0.20, 3.06), (0.12, 3.10)], 8, 'metal', cap_end=True, ao=0.10)
    # Level gauge on +X, outlet pipe on -X.
    _block(p, 0.875, 0.0, 1.56, 2.50, 0.03, 0.08, 'metal', ao=0.04)
    decal(p, V(0.89, 1.90, 0.0), X, Y, 0.04, 0.62, 'eye', ao=0.20, lift=0.004)
    p.tube([V(-0.84, 1.50, 0.0), V(-1.00, 1.50, 0.0), V(-1.00, 0.0, 0.0)], [0.05, 0.05, 0.05], 5, 'metal', up=Z, cap_end=True, ao=0.02)
    # Ladder on +Z with two cage hoops.
    for lx in (-0.18, 0.18):
        p.tube([V(lx, 0.0, 0.92), V(lx, 2.90, 0.92)], [0.022, 0.022], 4, 'metal', up=Z, cap_start=True, cap_end=True)
    for k in range(8):
        p.box(V(0.0, 0.30 + k * 0.34, 0.92), (0.38, 0.026, 0.026), 'metal')
    for y in (1.70, 2.50):
        p.tube([V(-0.18, y, 0.92), V(-0.26, y, 1.12), V(0.0, y, 1.24), V(0.26, y, 1.12), V(0.18, y, 0.92)], [0.014] * 5, 3, 'metal',
               up=Y)


# ==========================================================================
# GYMNASIUM SET
# ==========================================================================

def prop_school_gym_floor(p):
    """4.0m x 4.0m gym court tile: eight maple board strips in two tones, and one painted court line."""
    _block(p, 0.0, 0.0, 0.0, 0.10, 4.00, 4.00, 'secondary', ao=-0.08)
    for k in range(8):
        p.plate(V(-1.725 + k * 0.4925, 0.10, 0.0), Y, Z, 0.485, 3.94, 0.03, 'primary' if k % 2 == 0 else 'skin', shrink=0.99, ao=0.04)
    decal(p, V(0.0, 0.13, 0.0), Y, Z, 3.92, 0.14, 'accent', ao=0.14, lift=0.006)


def prop_school_gym_wall(p):
    """4.0m x 3.8m gym wall: red crash pads, wall bars, framed high windows, pilasters, and a top beam."""
    _block(p, 0.0, 0.0, 0.0, 1.84, 4.00, 0.36, 'primary', bevel=0.018, ao=0.02)
    _block(p, 0.0, 0.0, 1.84, 3.80, 4.00, 0.34, 'skin', bevel=0.018, ao=0.04)
    _block(p, 0.0, 0.0, 1.80, 1.90, 4.02, 0.42, 'primary', bevel=0.014, ao=0.06)
    _block(p, 0.0, 0.0, 3.62, 3.80, 4.02, 0.40, 'primary', bevel=0.014, ao=0.04)
    for sx in (-1.20, 0.0, 1.20):
        _framed_glass(p, sx, 2.50, 3.44, 0.98, 0.40, glass=0.36, columns=2, rows=2)
    for sx in (-1.86, 1.86):
        _block(p, sx, 0.18, 0.0, 3.80, 0.28, 0.24, 'secondary', bevel=0.015)
    # Crash pads at the left and the middle, wall bars at the right. All are on the court side (+Z).
    for sx in (-1.18, -0.02):
        pillow(p, V(sx, 0.92, 0.22), (1.08, 1.60, 0.12), 'accent', soft=0.045, corner=0.04, right=X, up=Y, ao=0.06)
        decal(p, V(sx, 0.92, 0.281), Z, Y, 1.00, 0.03, 'secondary', ao=-0.06, lift=0.003)
    for sx in (0.66, 1.62):
        _block(p, sx, 0.24, 0.0, 1.80, 0.07, 0.12, 'primary', ao=0.04)
    for k in range(8):
        p.tube([V(0.66, 0.20 + k * 0.21, 0.27), V(1.62, 0.20 + k * 0.21, 0.27)], [0.022, 0.022], 5, 'skin', up=Y, ao=0.08)


def prop_school_basketball_hoop(p):
    """Gym basketball stand: a padded base with wheels, a braced mast, a framed backboard, a rim on a bracket, and a net."""
    pillow(p, V(0.0, 0.40, -0.62), (1.04, 0.64, 1.18), 'primary', soft=0.08, corner=0.06, ao=0.02)
    p.plate(V(0.0, 0.42, -0.03), Z, Y, 0.80, 0.44, 0.03, 'accent', shrink=0.88, corner=0.06, ao=0.08)
    for sx in (-0.44, 0.44):
        for sz in (-1.08, -0.16):
            with p.placed(Matrix.Translation(V(sx, 0.07, sz)) @ Matrix.Rotation(math.radians(90), 4, 'Z')):
                p.lathe([(0.07, -0.04), (0.07, 0.04)], 8, 'secondary', cap_start=True, cap_end=True, ao=-0.06)
    p.tube([V(0, 0.68, -0.54), V(0, 2.94, -0.44), V(0, 3.16, 0.12)], [0.11, 0.095, 0.085], 6, 'metal', up=X)
    p.tube([V(0, 0.70, -1.02), V(0, 2.30, -0.48)], [0.05, 0.05], 5, 'metal', up=X, ao=0.02)
    for sx in (-0.5, 0.5):
        p.tube([V(0, 2.94, -0.44), V(sx, 3.40, 0.17)], [0.035, 0.03], 4, 'metal', up=X, ao=0.02)
    # Backboard with a frame and a target square outline.
    _block(p, 0.0, 0.22, 2.66, 3.68, 1.72, 0.06, 'skin', ao=0.10)
    for y in (2.68, 3.66):
        _block(p, 0.0, 0.22, y - 0.03, y + 0.03, 1.78, 0.10, 'primary', ao=0.04)
    for sx in (-0.86, 0.86):
        _block(p, sx, 0.22, 2.66, 3.68, 0.06, 0.10, 'primary', ao=0.04)
    face = 0.25
    for a, b in ((V(-0.30, 2.84, face), V(0.30, 2.84, face)), (V(0.30, 2.84, face), V(0.30, 3.30, face)),
                 (V(0.30, 3.30, face), V(-0.30, 3.30, face)), (V(-0.30, 3.30, face), V(-0.30, 2.84, face))):
        stroke(p, a, b, Z, 0.05, 'accent', ao=0.12)
    # Rim on a bracket, and a net with open cells.
    p.box(V(0.0, 2.90, 0.31), (0.16, 0.12, 0.12), 'accent', bevel=0.012, ao=0.08)
    torus(p, V(0.0, 2.92, 0.60), Y, 0.25, 0.022, 12, 'accent', ao=0.14)
    net = [(0.24, 2.91), (0.21, 2.76), (0.17, 2.60), (0.15, 2.46)]
    p.lathe(net, 12, 'skin', center=(0.0, 0.0, 0.60), two_sided=True, thickness=0.008, ao=0.10,
            omitted_cells=[(row, col) for row in range(3) for col in range(12) if (row + col) % 2])


def prop_school_vaulting_box(p):
    """Five-tier vaulting box: grip slots and tier numbers, a padded top, and a springboard with a sloped deck."""
    widths = [(1.12, 0.92), (1.02, 0.82), (0.92, 0.72), (0.82, 0.62), (0.72, 0.52)]
    for k, (w, d) in enumerate(widths):
        y0, y1 = k * 0.20, (k + 1) * 0.20
        region = 'primary' if k % 2 == 0 else 'secondary'
        _block(p, 0.0, 0.0, y0, y1, w, d, region, bevel=0.012, taper=0.92, ao=0.04 if k % 2 == 0 else -0.02)
        for side in (-1, 1):
            face = side * (d * 0.96 / 2 + 0.002)
            decal(p, V(0.0, y0 + 0.10, face), Z * side, Y, 0.22, 0.05, 'secondary' if k % 2 == 0 else 'primary', ao=-0.10)
            decal(p, V(w * 0.34, y0 + 0.10, face), Z * side, Y, 0.06, 0.08, 'skin', ao=0.10)
    pillow(p, V(0.0, 1.09, 0.0), (0.70, 0.18, 0.50), 'skin', soft=0.05, corner=0.05, ao=0.10)
    for sx in (-0.20, 0.20):
        decal(p, V(sx, 1.181, 0.0), Y, Z, 0.012, 0.40, 'primary', lift=0.003)
    # Springboard at the front: a base frame and a deck that slopes up to the box.
    _block(p, 0.0, 1.02, 0.0, 0.05, 0.60, 0.80, 'secondary', ao=-0.04)
    p.loft([[V(0.32, 0.05, 1.42), V(0.32, 0.05, 0.64), V(-0.32, 0.05, 0.64), V(-0.32, 0.05, 1.42)],
            [V(0.32, 0.09, 1.42), V(0.32, 0.20, 0.64), V(-0.32, 0.20, 0.64), V(-0.32, 0.09, 1.42)]], 'accent', cap_start=True,
           cap_end=True, ao=0.08)
    for sz in (0.86, 1.08, 1.30):
        decal(p, V(0.0, 0.20 - (sz - 0.64) * 0.141 + 0.004, sz), V(0, 0.99, 0.14), X, 0.03, 0.56, 'skin', lift=0.004)


def prop_school_gym_mat(p):
    """Stack of three folded landing mats with seam lines, corner straps, and carry handles."""
    for k, (region, shift) in enumerate((('skin', 0.0), ('accent', 0.03), ('eye', -0.02))):
        pillow(p, V(shift, 0.065 + k * 0.125, shift * 0.6), (2.02 - k * 0.03, 0.125, 1.16 - k * 0.02), region, soft=0.035, corner=0.04,
               ao=0.05)
        for side in (-1, 1):
            decal(p, V(shift, 0.065 + k * 0.125, side * (0.58 - k * 0.01) + shift * 0.6), Z * side, Y, 1.80, 0.012, 'secondary',
                  ao=-0.06, lift=0.003)
    for sx in (-0.5, 0.5):
        decal(p, V(sx - 0.02, 0.377, -0.012), Y, Z, 0.012, 1.02, 'secondary', lift=0.003)
        p.tube([V(sx, 0.20, 0.59), V(sx, 0.26, 0.63), V(sx + 0.22, 0.26, 0.63), V(sx + 0.22, 0.20, 0.59)], [0.014] * 4, 4, 'secondary',
               up=Y)


def prop_school_ball_cage(p):
    """Gym ball cart: caster wheels, a tray, a wire cage with a push handle, and striped balls."""
    for sx in (-0.42, 0.42):
        for sz in (-0.34, 0.34):
            with p.placed(Matrix.Translation(V(sx, 0.06, sz)) @ Matrix.Rotation(math.radians(90), 4, 'Z')):
                p.lathe([(0.06, -0.025), (0.06, 0.025)], 7, 'secondary', cap_start=True, cap_end=True, ao=-0.04)
            p.tube([V(sx, 0.10, sz), V(sx, 0.96, sz)], [0.022, 0.022], 4, 'metal', up=Z)
    _block(p, 0.0, 0.0, 0.14, 0.20, 0.94, 0.78, 'metal', bevel=0.01)
    for sy in (0.56, 0.94):
        for sz in (-0.34, 0.34):
            p.tube([V(-0.42, sy, sz), V(0.42, sy, sz)], [0.018, 0.018], 4, 'metal', up=Y)
        for sx in (-0.42, 0.42):
            p.tube([V(sx, sy, -0.34), V(sx, sy, 0.34)], [0.018, 0.018], 4, 'metal', up=Y)
    for k in (-1, 0, 1):
        for sz in (-0.34, 0.34):
            p.tube([V(k * 0.21, 0.20, sz), V(k * 0.21, 0.94, sz)], [0.010, 0.010], 3, 'metal', up=Z)
    p.tube([V(0.42, 0.94, -0.34), V(0.56, 1.04, -0.34), V(0.56, 1.04, 0.34), V(0.42, 0.94, 0.34)], [0.02] * 4, 4, 'accent', up=Y)
    # Basketballs and volleyballs. Each ball has one stripe band.
    for bx, by, bz, region, stripe in ((-0.20, 0.34, -0.15, 'accent', 'secondary'), (0.19, 0.34, -0.15, 'skin', 'eye'),
                                       (-0.19, 0.34, 0.16, 'skin', 'eye'), (0.20, 0.34, 0.16, 'accent', 'secondary'),
                                       (0.0, 0.57, 0.0, 'accent', 'secondary'), (-0.23, 0.80, 0.08, 'skin', 'eye'),
                                       (0.22, 0.80, -0.08, 'accent', 'secondary')):
        orb(p, (bx, by, bz), 0.135, 0.135, 7, region, stacks=3, pole=0.5, band_regions=[region, stripe, region], ao=0.10)


def prop_school_bleacher_bench(p):
    """Three-tier gym bleachers: seat boards with front edges, dark risers, steel end frames, and a back rail."""
    for tier in range(3):
        z = -0.64 + tier * 0.64
        h = 0.42 + tier * 0.38
        _block(p, 0.0, z, 0.0, h - 0.06, 2.36, 0.56, 'secondary', ao=-0.04)
        pillow(p, V(0.0, h - 0.03, z + 0.01), (2.46, 0.07, 0.60), 'primary', soft=0.016, ao=0.06)
        decal(p, V(0.0, h - 0.20, z + 0.281), Z, Y, 2.30, 0.05, 'accent', ao=0.08)
        for k in range(5):
            decal(p, V(-0.96 + k * 0.48, h + 0.006, z + 0.20), Y, Z, 0.12, 0.08, 'skin', ao=0.10, lift=0.003)
    for sx in (-1.21, 1.21):
        p.tube([V(sx, 0.0, -0.93), V(sx, 1.58, -0.93)], [0.03, 0.03], 4, 'metal', up=X, cap_start=True, cap_end=True)
        p.tube([V(sx, 1.50, -0.93), V(sx, 0.40, 0.92), V(sx, 0.0, 0.92)], [0.026] * 3, 4, 'metal', up=X, cap_end=True)
    for y in (1.34, 1.58):
        p.tube([V(-1.21, y, -0.93), V(1.21, y, -0.93)], [0.026, 0.026], 4, 'metal', up=Y)


_SEGMENTS = {
    '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc',
    '8': 'abcdefg', '9': 'abfgcd',
}


def _digit(p, centre, width, height, digit, region, *, normal=Z, lift=0.006):
    """A seven-segment digit made of flat marks."""
    bar = width * 0.20
    w, h = width / 2 - bar / 2, height / 2 - bar / 2
    spots = {'a': (0, h, 1), 'g': (0, 0, 1), 'd': (0, -h, 1), 'f': (-w, h / 2, 0), 'b': (w, h / 2, 0), 'e': (-w, -h / 2, 0),
             'c': (w, -h / 2, 0)}
    side = 1.0 if normal.z > 0 else -1.0
    for name in _SEGMENTS[digit]:
        dx, dy, flat = spots[name]
        size = (width, bar) if flat else (bar, height / 2 + bar / 2)
        decal(p, V(centre.x + dx * side, centre.y + dy, centre.z), normal, Y, size[0], size[1], region, ao=0.16, lift=lift)


def prop_school_scoreboard(part):
    """Animated gym flip scoreboard: a rolling A-frame stand, two digit windows with team bars, ring hinges, and a flip card."""
    contract = make_contract(
        ['root', 'flip_card'],
        {'root': None, 'flip_card': 'root'},
        {'root': [0.0, 0.0, 0.0], 'flip_card': [0.22, 1.48, 0.12]},
    )
    with part.skinned(pk.rigid(root=1.0)):
        for sx in (-0.50, 0.50):
            part.tube([V(sx, 0.10, -0.28), V(sx, 1.10, 0.0), V(sx, 0.10, 0.28)], [0.035] * 3, 4, 'metal', up=X, ao=0.02)
            for sz in (-0.28, 0.28):
                with part.placed(Matrix.Translation(V(sx, 0.055, sz)) @ Matrix.Rotation(math.radians(90), 4, 'Z')):
                    part.lathe([(0.055, -0.025), (0.055, 0.025)], 7, 'secondary', cap_start=True, cap_end=True, ao=-0.06)
        part.tube([V(-0.50, 0.34, 0.0), V(0.50, 0.34, 0.0)], [0.03, 0.03], 4, 'metal', up=Y, ao=0.0)
        pillow(part, V(0.0, 1.36, 0.0), (1.24, 0.60, 0.20), 'primary', soft=0.03, corner=0.03, right=X, up=Y, ao=0.02)
        # Team bars above the two digit windows.
        decal(part, V(-0.27, 1.60, 0.10), Z, Y, 0.40, 0.05, 'eye', ao=0.20)
        decal(part, V(0.27, 1.60, 0.10), Z, Y, 0.40, 0.05, 'accent', ao=0.20)
        for sx in (-0.27, 0.27):
            decal(part, V(sx, 1.33, 0.10), Z, Y, 0.42, 0.42, 'secondary', ao=-0.10, lift=0.004)
        _digit(part, V(-0.27, 1.33, 0.10), 0.20, 0.30, '2', 'skin', lift=0.012)
        _digit(part, V(0.27, 1.33, 0.10), 0.20, 0.30, '0', 'skin', lift=0.012)
        decal(part, V(0.0, 1.38, 0.10), Z, Y, 0.035, 0.035, 'skin')
        decal(part, V(0.0, 1.27, 0.10), Z, Y, 0.035, 0.035, 'skin')
        # Ring hinges at the top of each window.
        for sx in (-0.39, -0.15, 0.15, 0.39):
            torus(part, V(sx, 1.52, 0.115), X, 0.03, 0.008, 6, 'metal', ao=0.10)
    with part.skinned(pk.rigid(flip_card=1.0)):
        _block(part, 0.27, 0.125, 1.14, 1.50, 0.36, 0.014, 'skin', ao=0.12)
        _digit(part, V(0.27, 1.32, 0.132), 0.20, 0.28, '1', 'accent', lift=0.003)
        _digit(part, V(0.27, 1.32, 0.118), 0.20, 0.28, '3', 'accent', normal=-Z, lift=0.003)
    return contract


def _scoreboard_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 1.2, 12, lambda u, _t: {'flip_card': {'rot': (0.0, 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Score', 1.2, 20, lambda u, _t: {
            'flip_card': {'rot': (-math.pi * ease(min(1.0, u * 1.4)), 0.0, 0.0)},
        }),
    ]


def prop_school_sakura_tree(p):
    """Schoolyard cherry tree: a bent trunk with roots, five branches, layered blossom clusters, and petals on the ground."""
    trunk = [V(0.0, 0.0, 0.0), V(0.04, 0.42, 0.02), V(-0.06, 1.02, 0.0), V(0.05, 1.56, -0.04), V(0.0, 2.02, 0.02)]
    p.tube(trunk, [0.34, 0.21, 0.17, 0.14, 0.10], 7, 'primary', up=Z, cap_start=True,
           band_regions=['secondary', 'primary', 'primary', 'primary'], band_ao=[-0.08, 0.0, -0.02, 0.0])
    for k in range(4):
        angle = math.radians(40 + 90 * k)
        p.tube([V(math.cos(angle) * 0.16, 0.20, math.sin(angle) * 0.16), V(math.cos(angle) * 0.52, 0.0, math.sin(angle) * 0.52)],
               [0.10, 0.05], 4, 'secondary', up=Y, cap_end=True, ao=-0.06)
    for start, mid, end, radius in (
        (V(-0.04, 1.30, 0.0), V(-0.50, 1.80, 0.16), V(-0.92, 2.30, 0.30), 0.085),
        (V(0.04, 1.44, -0.02), V(0.50, 1.94, -0.14), V(0.88, 2.42, -0.30), 0.08),
        (V(0.0, 1.70, 0.0), V(0.16, 2.14, 0.46), V(0.28, 2.56, 0.84), 0.07),
        (V(0.0, 1.76, 0.0), V(-0.18, 2.20, -0.44), V(-0.26, 2.60, -0.80), 0.07),
        (V(0.0, 1.98, 0.0), V(0.02, 2.50, 0.02), V(0.0, 2.94, 0.0), 0.075),
    ):
        p.tube([start, mid, end], [radius, radius * 0.72, radius * 0.4], 5, 'primary', up=X, cap_end=True, ao=-0.02)
    # Blossom canopy: dark clusters low and inside, mid pink clusters around, pale clusters on top.
    pc.faceted_foliage_cluster(p, [(0.0, 2.46, 0.0, 0.80, 0.72), (-0.78, 2.30, 0.16, 0.54, 0.74), (0.76, 2.36, -0.18, 0.54, 0.74),
                                   (0.20, 2.38, 0.76, 0.50, 0.74), (-0.20, 2.40, -0.74, 0.50, 0.74)], region='eye', seed=11)
    pc.faceted_foliage_cluster(p, [(-1.14, 2.62, 0.36, 0.54, 0.80), (1.10, 2.72, -0.38, 0.54, 0.80), (0.38, 2.84, 1.06, 0.50, 0.80),
                                   (-0.34, 2.88, -1.02, 0.50, 0.80), (-0.56, 2.96, 0.58, 0.58, 0.80), (0.62, 3.04, 0.44, 0.56, 0.80),
                                   (0.44, 3.00, -0.62, 0.56, 0.80), (-0.68, 3.02, -0.42, 0.54, 0.80), (-1.02, 2.50, -0.44, 0.40, 0.80),
                                   (1.00, 2.52, 0.50, 0.40, 0.80)], region='hair', seed=23)
    pc.faceted_foliage_cluster(p, [(0.0, 3.44, 0.0, 0.64, 0.70), (-0.70, 3.28, 0.12, 0.40, 0.72), (0.68, 3.34, -0.10, 0.40, 0.72),
                                   (0.12, 3.30, 0.68, 0.38, 0.72), (-0.10, 3.34, -0.66, 0.38, 0.72), (-1.24, 2.92, 0.30, 0.26, 0.72),
                                   (1.22, 3.00, -0.30, 0.26, 0.72)], region='accent', seed=37)
    # Petals on the ground, and a few in the air.
    for k in range(14):
        angle = k * 2.399
        radius = 0.50 + 0.085 * k
        yaw = k * 1.7
        decal(p, V(math.cos(angle) * radius, 0.0, math.sin(angle) * radius), Y, V(math.cos(yaw), 0, math.sin(yaw)), 0.11, 0.07,
              'hair' if k % 3 else 'accent', ao=0.10, lift=0.006)
    for k, (x, y, z) in enumerate(((0.96, 1.56, 0.50), (-1.06, 1.24, -0.30), (0.50, 0.84, -0.92), (-0.60, 1.86, 0.96), (1.20, 2.02, -0.76))):
        tilt = V(math.cos(k * 1.3), 0.7, math.sin(k * 1.3)).normalized()
        puffy_slab(p, [V(x - 0.06, y, z), V(x, y - 0.04, z + 0.02), V(x + 0.06, y, z), V(x, y + 0.04, z - 0.02)], 0.008,
                   'accent' if k % 2 else 'hair', normal=tilt, shrink=0.7, ao=0.12)


SCHOOL_STATIC_PROPS = [
    (prop_school_classroom_floor, 'Classroom Wood Floor Tile'),
    (prop_school_classroom_wall_window, 'Classroom Window Wall'),
    (prop_school_classroom_wall_front, 'Classroom Front Wall'),
    (prop_school_chalkboard, 'Classroom Chalkboard'),
    (prop_school_student_desk, 'Student Desk & Chair Set'),
    (prop_school_student_desk_solo, 'Student Desk'),
    (prop_school_student_chair, 'Student Chair'),
    (prop_school_teacher_podium, 'Teacher Podium Desk'),
    (prop_school_bookshelf, 'Classroom Storage Cabinet'),
    (prop_school_hallway_floor, 'School Hallway Tile'),
    (prop_school_hallway_wall_door, 'Hallway Classroom Door Wall'),
    (prop_school_locker_bank, 'Student Locker Bank'),
    (prop_school_shoe_cubby, 'Entrance Shoe Lockers'),
    (prop_school_notice_board, 'Club Bulletin Board'),
    (prop_school_water_fountain, 'Hallway Drinking Fountain'),
    (prop_school_rooftop_floor, 'Rooftop Concrete Slab'),
    (prop_school_rooftop_fence, 'Rooftop Chain-Link Fence'),
    (prop_school_rooftop_access, 'Rooftop Stairwell Penthouse'),
    (prop_school_rooftop_bench, 'Rooftop Lunch Bench'),
    (prop_school_water_tower, 'Rooftop Water Tank'),
    (prop_school_gym_floor, 'Gymnasium Court Floor'),
    (prop_school_gym_wall, 'Gymnasium Clerestory Wall'),
    (prop_school_basketball_hoop, 'Gym Basketball Hoop'),
    (prop_school_vaulting_box, 'Gym Vaulting Box'),
    (prop_school_gym_mat, 'Gym Landing Mat'),
    (prop_school_ball_cage, 'Rolling Gym Ball Cage'),
    (prop_school_bleacher_bench, 'Gym Spectator Bleachers'),
    (prop_school_sakura_tree, 'Cherry Blossom Sakura Tree'),
]

SCHOOL_ANIMATED_PROPS = [
    (prop_school_hallway_sliding_door, _sliding_door_clips, 'Sliding Classroom Door'),
    (prop_school_locker_animated, _locker_clips, 'Interactive Student Locker'),
    (prop_school_vending_machine, _vending_clips, 'School Drinks Vending Machine'),
    (prop_school_scoreboard, _scoreboard_clips, 'Gym Flip Scoreboard'),
]
