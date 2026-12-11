"""Anime School Day world props (static + animated) for `run-chisel-school`:
Classroom, Hallway, Lockers, Desks, Chalkboard, Vending Machines, Rooftop, and Gymnasium!
"""

from __future__ import annotations

import math
from mathutils import Matrix

from build_props import ease, make_contract, pingpong, sample_prop_clip
import polykit as pk
from polykit import V, X, Y, Z


def _block(p, x, z, y0, y1, w, d, region, **opts):
    p.box(V(x, (y0 + y1) * 0.5, z), (w, y1 - y0, d), region, **opts)


# ==========================================================================
# CLASSROOM SET
# ==========================================================================

def prop_school_classroom_floor(p):
    """4.0m x 4.0m warm honey-oak classroom parquet floor tile."""
    _block(p, 0.0, 0.0, 0.0, 0.10, 4.00, 4.00, 'secondary', ao=-0.10)
    for ix in (-1.50, -0.50, 0.50, 1.50):
        for iz in (-1.00, 1.00):
            reg = 'primary' if ((int(ix + 2) + int(iz + 2)) % 2 == 0) else 'skin'
            p.plate(V(ix, 0.10, iz), Y, Z, 0.96, 1.94, 0.018, reg, shrink=0.97, ao=0.03)


def prop_school_classroom_wall_window(p):
    """4.0m x 3.4m sunny Japanese anime classroom exterior window wall with gridded sashes & radiator."""
    # Lower plaster wainscot wall
    _block(p, 0.0, 0.0, 0.0, 0.96, 4.00, 0.32, 'skin', bevel=0.015, ao=0.02)
    _block(p, 0.0, 0.0, 0.0, 0.16, 4.02, 0.36, 'primary', ao=-0.04)
    _block(p, 0.0, 0.0, 0.94, 1.02, 4.04, 0.42, 'primary', bevel=0.012, ao=0.04)
    # Left, center & right structural piers framing twin tall sunlit classroom windows
    for sx in (-1.82, 0.0, 1.82):
        _block(p, sx, 0.0, 0.96, 3.40, 0.36, 0.34, 'skin', bevel=0.014, ao=0.03)
    _block(p, 0.0, 0.0, 3.06, 3.40, 4.00, 0.36, 'skin', bevel=0.015, ao=0.04)
    # Gridded sliding glass sashes
    for sx in (-0.91, 0.91):
        _block(p, sx, 0.0, 1.02, 3.06, 1.46, 0.08, 'eye', ao=0.14)
        _block(p, sx, 0.0, 1.02, 3.06, 0.06, 0.14, 'metal', ao=0.06)
        _block(p, sx, 0.0, 2.38, 2.46, 1.46, 0.14, 'metal', ao=0.06)
    # Interior window-sill radiator unit
    _block(p, 0.0, 0.24, 0.16, 0.78, 1.44, 0.16, 'metal', bevel=0.015, ao=0.02)


def prop_school_classroom_wall_front(p):
    """4.0m x 3.4m cream classroom front wall with wood wainscot rail and round school wall clock."""
    _block(p, 0.0, 0.0, 0.0, 0.96, 4.00, 0.32, 'primary', bevel=0.012, ao=-0.02)
    _block(p, 0.0, 0.0, 0.96, 3.40, 4.00, 0.30, 'skin', bevel=0.012, ao=0.04)
    _block(p, 0.0, 0.0, 3.24, 3.40, 4.04, 0.36, 'primary', bevel=0.012, ao=0.02)
    # Iconic round anime classroom clock above chalkboard height
    with p.placed(Matrix.Translation(V(0.0, 2.86, 0.18)) @ Matrix.Rotation(math.radians(90), 4, 'X')):
        p.lathe([(0.24, -0.03), (0.24, 0.03)], 10, 'secondary', cap_start=True, cap_end=True, ao=0.04)
        p.lathe([(0.20, 0.025), (0.20, 0.04)], 10, 'skin', cap_end=True, ao=0.14)
    p.box(V(0.0, 2.91, 0.23), (0.024, 0.12, 0.015), 'secondary')
    p.box(V(0.05, 2.86, 0.23), (0.10, 0.022, 0.015), 'accent')


def prop_school_chalkboard(p):
    """3.2m wide classic green Japanese classroom chalkboard with wooden tray, chalk, eraser & tack strip."""
    # Wooden outer frame + sage-green slate writing surface
    _block(p, 0.0, 0.0, 0.96, 2.28, 3.28, 0.10, 'primary', bevel=0.016, ao=0.02)
    _block(p, 0.0, 0.03, 1.04, 2.20, 3.12, 0.07, 'secondary', ao=-0.02)
    # Projecting wooden chalk rail tray + chalk sticks & felt chalkboard eraser
    _block(p, 0.0, 0.12, 0.92, 1.00, 3.28, 0.18, 'primary', bevel=0.012, ao=0.06)
    p.box(V(-0.46, 1.03, 0.14), (0.16, 0.06, 0.07), 'accent', bevel=0.008, ao=0.08)
    for cx in (-0.12, 0.02, 0.14):
        p.box(V(cx, 1.015, 0.14), (0.09, 0.022, 0.022), 'skin', ao=0.14)
    # Wall mounting posts down to floor for standalone placement
    for sx in (-1.42, 1.42):
        _block(p, sx, -0.02, 0.0, 0.96, 0.12, 0.12, 'primary', bevel=0.01)
    # Top cork bulletin strip with pinned class schedule notes
    _block(p, 0.0, 0.02, 2.28, 2.54, 3.20, 0.06, 'accent', bevel=0.008, ao=0.06)
    for nx in (-0.95, 0.0, 0.95):
        p.box(V(nx, 2.41, 0.06), (0.34, 0.18, 0.014), 'skin', ao=0.12)


def prop_school_student_desk(p):
    """Authentic Japanese high-school tubular-steel student desk & chair set with under-desk book cubby & bag hook."""
    # Desk: centered around z = 0.16, height 0.72m
    dz = 0.16
    for sx in (-0.31, 0.31):
        p.tube([V(sx, 0.02, dz - 0.19), V(sx, 0.02, dz + 0.19)], [0.020, 0.020], 6, 'metal', up=Y, cap_start=True, cap_end=True)
        for sz in (dz - 0.17, dz + 0.17):
            p.tube([V(sx, 0.02, sz), V(sx, 0.70, sz)], [0.018, 0.018], 6, 'metal', up=Z)
    # Metal under-desk book cubby box + side hook + birch wood desk top
    _block(p, 0.0, dz, 0.56, 0.68, 0.60, 0.36, 'secondary', bevel=0.01, ao=-0.04)
    _block(p, 0.0, dz, 0.68, 0.725, 0.68, 0.46, 'primary', bevel=0.012, ao=0.06)
    p.box(V(0.355, 0.62, dz), (0.04, 0.05, 0.03), 'metal', ao=0.08)
    # Open notebook & pencil resting on desk
    p.box(V(-0.08, 0.735, dz + 0.02), (0.22, 0.018, 0.16), 'skin', ao=0.12)
    p.box(V(0.14, 0.735, dz), (0.022, 0.016, 0.16), 'accent', ao=0.12)
    # Matching student chair tucked slightly behind desk at z = -0.34
    cz = -0.34
    for sx in (-0.18, 0.18):
        for sz in (cz - 0.17, cz + 0.17):
            p.tube([V(sx, 0.0, sz), V(sx, 0.43, sz)], [0.016, 0.016], 5, 'metal', up=Z, cap_start=True)
        p.tube([V(sx, 0.43, cz - 0.17), V(sx, 0.78, cz - 0.21)], [0.016, 0.015], 5, 'metal', up=Z, cap_end=True)
    _block(p, 0.0, cz, 0.42, 0.455, 0.40, 0.38, 'primary', bevel=0.01, ao=0.04)
    _block(p, 0.0, cz - 0.20, 0.62, 0.79, 0.40, 0.04, 'primary', bevel=0.01, ao=0.06)


def prop_school_student_desk_solo(p):
    """Standalone Japanese tubular-steel student desk with under-desk cubby."""
    for sx in (-0.31, 0.31):
        p.tube([V(sx, 0.02, -0.19), V(sx, 0.02, 0.19)], [0.020, 0.020], 6, 'metal', up=Y, cap_start=True, cap_end=True)
        for sz in (-0.17, 0.17):
            p.tube([V(sx, 0.02, sz), V(sx, 0.70, sz)], [0.018, 0.018], 6, 'metal', up=Z)
    _block(p, 0.0, 0.0, 0.56, 0.68, 0.60, 0.36, 'secondary', bevel=0.01, ao=-0.04)
    _block(p, 0.0, 0.0, 0.68, 0.725, 0.68, 0.46, 'primary', bevel=0.012, ao=0.06)
    p.box(V(0.355, 0.62, 0.0), (0.04, 0.05, 0.03), 'metal', ao=0.08)


def prop_school_student_chair(p):
    """Standalone tubular-steel & birch wooden student chair."""
    for sx in (-0.18, 0.18):
        for sz in (-0.17, 0.17):
            p.tube([V(sx, 0.0, sz), V(sx, 0.43, sz)], [0.016, 0.016], 5, 'metal', up=Z, cap_start=True)
        p.tube([V(sx, 0.43, -0.17), V(sx, 0.78, -0.21)], [0.016, 0.015], 5, 'metal', up=Z, cap_end=True)
    _block(p, 0.0, 0.0, 0.42, 0.455, 0.40, 0.38, 'primary', bevel=0.01, ao=0.04)
    _block(p, 0.0, -0.20, 0.62, 0.79, 0.40, 0.04, 'primary', bevel=0.01, ao=0.06)


def prop_school_teacher_podium(p):
    """Classroom teacher lectern podium with textbook stack and chalk box."""
    _block(p, 0.0, 0.0, 0.0, 0.10, 0.96, 0.64, 'secondary', bevel=0.012, ao=-0.06)
    _block(p, 0.0, 0.0, 0.10, 1.02, 0.88, 0.56, 'primary', bevel=0.016, ao=0.02)
    _block(p, 0.0, 0.04, 1.02, 1.10, 0.98, 0.66, 'primary', bevel=0.015, ao=0.06)
    p.box(V(-0.22, 1.13, 0.02), (0.24, 0.06, 0.18), 'accent', bevel=0.008, ao=0.10)
    p.box(V(0.24, 1.12, -0.02), (0.14, 0.04, 0.10), 'skin', ao=0.12)


def prop_school_bookshelf(p):
    """Low wooden back-of-classroom student cubby & binder storage cabinet."""
    _block(p, 0.0, 0.0, 0.0, 1.04, 1.76, 0.44, 'primary', bevel=0.016, ao=0.02)
    _block(p, 0.0, 0.04, 0.12, 0.94, 1.62, 0.38, 'secondary', ao=-0.12)
    _block(p, 0.0, 0.02, 0.50, 0.56, 1.66, 0.40, 'primary', ao=0.04)
    for bx, reg in ((-0.56, 'accent'), (-0.34, 'eye'), (-0.10, 'skin'), (0.24, 'accent'), (0.50, 'eye')):
        p.box(V(bx, 0.72, 0.04), (0.14, 0.28, 0.24), reg, bevel=0.008, ao=0.08)


# ==========================================================================
# HALLWAY, LOCKERS & VENDING MACHINES
# ==========================================================================

def prop_school_hallway_floor(p):
    """4.0m x 4.0m polished checkered terrazzo school corridor floor tile."""
    _block(p, 0.0, 0.0, 0.0, 0.10, 4.00, 4.00, 'secondary', ao=-0.08)
    for ix in (-1.50, -0.50, 0.50, 1.50):
        for iz in (-1.50, -0.50, 0.50, 1.50):
            reg = 'skin' if ((int(ix + 2) + int(iz + 2)) % 2 == 0) else 'primary'
            p.plate(V(ix, 0.10, iz), Y, Z, 0.96, 0.96, 0.016, reg, shrink=0.97, ao=0.03)


def prop_school_hallway_wall_door(p):
    """4.0m x 3.4m interior hallway wall with upper transom glass and classroom sliding doorway."""
    # Left & right wall piers leaving 1.36m clear sliding doorway opening
    _block(p, -1.34, 0.0, 0.0, 3.40, 1.32, 0.28, 'skin', bevel=0.012, ao=0.02)
    _block(p, 1.34, 0.0, 0.0, 3.40, 1.32, 0.28, 'skin', bevel=0.012, ao=0.02)
    _block(p, 0.0, 0.0, 2.22, 3.40, 1.44, 0.28, 'skin', bevel=0.012, ao=0.03)
    # Wood wainscot & upper transom windows
    for sx in (-1.34, 1.34):
        _block(p, sx, 0.0, 0.0, 0.96, 1.34, 0.30, 'primary', ao=-0.02)
        _block(p, sx, 0.0, 2.38, 2.98, 1.04, 0.14, 'eye', ao=0.14)
    # Overhead class sign plaque ("2-A")
    _block(p, 0.0, 0.16, 2.28, 2.54, 0.54, 0.06, 'accent', bevel=0.008, ao=0.12)
    # Door track lintel
    _block(p, 0.0, 0.0, 2.16, 2.24, 1.62, 0.32, 'primary', ao=0.04)


def prop_school_hallway_sliding_door(part):
    """Animated wooden-and-glass Japanese sliding classroom door (`Closed`, `Open`)."""
    contract = make_contract(
        ['root', 'door'],
        {'root': None, 'door': 'root'},
        {'root': [0.0, 0.0, 0.0], 'door': [0.0, 0.0, 0.0]},
    )
    with part.skinned(pk.rigid(root=1.0)):
        _block(part, 0.0, 0.0, 0.0, 0.04, 2.40, 0.16, 'metal', ao=-0.04)
        _block(part, 0.0, 0.0, 2.16, 2.24, 2.40, 0.18, 'primary', ao=0.04)
    with part.skinned(pk.rigid(door=1.0)):
        _block(part, 0.0, 0.0, 0.04, 0.94, 1.18, 0.08, 'primary', bevel=0.01, ao=0.02)
        for sx in (-0.54, 0.54):
            _block(part, sx, 0.0, 0.94, 2.14, 0.10, 0.08, 'primary', bevel=0.008)
        _block(part, 0.0, 0.0, 2.04, 2.14, 1.18, 0.08, 'primary', bevel=0.008)
        _block(part, 0.0, 0.0, 0.94, 2.04, 0.98, 0.04, 'eye', ao=0.14)
        _block(part, -0.42, 0.05, 0.92, 1.16, 0.04, 0.04, 'metal', ao=0.10)
    return contract


def _sliding_door_clips(contract):
    return [
        sample_prop_clip(contract, 'Closed', 0.8, 12, lambda u, _t: {'door': {'pos': (0.0, 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Opening', 1.2, 20, lambda u, _t: {'door': {'pos': (1.08 * ease(u), 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Open', 1.2, 12, lambda u, _t: {'door': {'pos': (1.08, 0.0, 0.0)}}),
    ]


def prop_school_locker_bank(p):
    """3-wide tall steel high-school locker bank with louvered vents, name plates, & handles."""
    _block(p, 0.0, 0.0, 0.0, 0.12, 1.56, 0.52, 'secondary', bevel=0.01, ao=-0.08)
    _block(p, 0.0, 0.0, 0.12, 1.96, 1.54, 0.48, 'primary', bevel=0.015, ao=0.02)
    for sx in (-0.48, 0.0, 0.48):
        p.plate(V(sx, 1.04, 0.245), Z, Y, 0.44, 1.74, 0.022, 'skin', shrink=0.94, ao=0.04)
        # Louvered air vents top & bottom + name tag + metal pull handle
        p.plate(V(sx, 1.72, 0.27), Z, Y, 0.28, 0.14, 0.012, 'secondary', shrink=0.88, ao=-0.08)
        p.plate(V(sx, 1.52, 0.27), Z, Y, 0.18, 0.06, 0.010, 'accent', shrink=0.88, ao=0.12)
        p.box(V(sx + 0.15, 1.06, 0.275), (0.036, 0.14, 0.036), 'metal', ao=0.10)


def prop_school_locker_animated(part):
    """Single interactive steel student locker with opening hinged door & interior textbook (`Closed`, `Open`)."""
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
        _block(part, 0.0, 0.0, 1.38, 1.43, 0.44, 0.42, 'metal', ao=0.02)
        # Textbooks inside locker revealed when door opens!
        part.box(V(-0.04, 1.54, 0.0), (0.14, 0.22, 0.18), 'accent', bevel=0.008, ao=0.12)
    with part.skinned(pk.rigid(door=1.0)):
        _block(part, 0.0, 0.24, 0.14, 1.90, 0.48, 0.04, 'skin', bevel=0.008, ao=0.04)
        part.plate(V(0.0, 1.66, 0.265), Z, Y, 0.28, 0.14, 0.012, 'secondary', ao=-0.06)
        part.box(V(0.16, 1.04, 0.275), (0.04, 0.14, 0.04), 'metal', ao=0.10)
    return contract


def _locker_clips(contract):
    return [
        sample_prop_clip(contract, 'Closed', 0.8, 12, lambda u, _t: {'door': {'rot': (0.0, 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Opening', 1.1, 20, lambda u, _t: {'door': {'rot': (0.0, -1.65 * ease(u), 0.0)}}),
        sample_prop_clip(contract, 'Open', 1.2, 12, lambda u, _t: {'door': {'rot': (0.0, -1.65, 0.0)}}),
    ]


def prop_school_shoe_cubby(p):
    """Classic Japanese school entrance shoe lockers (Getabako) with indoor shoes and a love-letter envelope."""
    _block(p, 0.0, 0.0, 0.0, 0.12, 1.88, 0.46, 'secondary', ao=-0.08)
    _block(p, 0.0, 0.0, 0.12, 1.48, 1.84, 0.42, 'primary', bevel=0.014, ao=0.02)
    _block(p, 0.0, 0.05, 0.18, 1.40, 1.72, 0.36, 'secondary', ao=-0.14)
    for sy in (0.48, 0.80, 1.12):
        _block(p, 0.0, 0.02, sy, sy + 0.04, 1.74, 0.38, 'primary', ao=0.04)
    for sx in (-0.44, 0.0, 0.44):
        _block(p, sx, 0.02, 0.18, 1.40, 0.04, 0.38, 'primary', ao=0.02)
    # Indoor uwabaki slippers & iconic pink anime envelope sticking out of a cubby!
    for sx, sy in ((-0.64, 0.22), (0.22, 0.56), (0.64, 0.88)):
        p.box(V(sx, sy, 0.06), (0.14, 0.08, 0.22), 'skin', bevel=0.01, ao=0.10)
    p.box(V(-0.22, 0.86, 0.16), (0.14, 0.02, 0.18), 'accent', ao=0.16)


def prop_school_vending_machine(part):
    """Animated Japanese school hallway drinks vending machine (`Idle`, `Dispense`)."""
    contract = make_contract(
        ['root', 'flap', 'can'],
        {'root': None, 'flap': 'root', 'can': 'root'},
        {'root': [0.0, 0.0, 0.0], 'flap': [0.0, 0.46, 0.38], 'can': [0.0, 0.34, 0.30]},
    )
    with part.skinned(pk.rigid(root=1.0)):
        _block(part, 0.0, 0.0, 0.0, 1.94, 1.06, 0.76, 'primary', bevel=0.024, ao=0.04)
        # Lit front beverage showcase window with 2 rows of colorful soda cans
        _block(part, 0.0, 0.37, 0.94, 1.78, 0.88, 0.08, 'eye', bevel=0.012, ao=0.22)
        for row_y in (1.16, 1.48):
            for cx in (-0.28, -0.10, 0.08, 0.26):
                part.lathe([(0.042, row_y), (0.042, row_y + 0.14)], 6, 'accent' if cx < 0 else 'skin',
                           center=(cx, 0, 0.36), cap_start=True, cap_end=True, ao=0.14)
        # Coin slot & glowing selection button strip
        _block(part, 0.28, 0.38, 0.62, 0.86, 0.22, 0.06, 'metal', bevel=0.01, ao=0.08)
        _block(part, -0.14, 0.38, 0.74, 0.84, 0.54, 0.04, 'accent', ao=0.14)
        # Recessed pickup bin slot
        _block(part, 0.0, 0.32, 0.22, 0.50, 0.72, 0.18, 'secondary', ao=-0.20)
    with part.skinned(pk.rigid(flap=1.0)):
        _block(part, 0.0, 0.39, 0.24, 0.46, 0.68, 0.04, 'metal', bevel=0.008, ao=0.06)
    with part.skinned(pk.rigid(can=1.0)):
        with part.placed(Matrix.Translation(V(0.0, 0.30, 0.30)) @ Matrix.Rotation(math.radians(90), 4, 'Z')):
            part.lathe([(0.042, -0.07), (0.042, 0.07)], 6, 'accent', cap_start=True, cap_end=True, ao=0.14)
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
    """Hallway wooden corkboard covered in pinned club recruitment posters & notices."""
    for sx in (-0.84, 0.84):
        _block(p, sx, 0.0, 0.0, 1.92, 0.09, 0.10, 'primary', bevel=0.01)
    _block(p, 0.0, 0.02, 0.94, 1.94, 1.76, 0.10, 'primary', bevel=0.014, ao=0.02)
    _block(p, 0.0, 0.05, 1.02, 1.86, 1.60, 0.06, 'secondary', ao=-0.04)
    for px, py, w, h, reg in ((-0.46, 1.54, 0.36, 0.44, 'skin'), (0.0, 1.44, 0.40, 0.50, 'accent'),
                              (0.48, 1.56, 0.34, 0.42, 'eye'), (-0.42, 1.16, 0.30, 0.24, 'skin'),
                              (0.46, 1.18, 0.32, 0.26, 'skin')):
        p.box(V(px, py, 0.09), (w, h, 0.016), reg, ao=0.12)


def prop_school_water_fountain(p):
    """Tiled school hallway drinking fountain & hand-wash trough with twin brass taps."""
    _block(p, 0.0, 0.0, 0.0, 0.72, 1.48, 0.54, 'skin', bevel=0.018, ao=0.04)
    _block(p, 0.0, 0.02, 0.72, 0.84, 1.52, 0.58, 'metal', bevel=0.016, ao=0.08)
    _block(p, 0.0, 0.04, 0.74, 0.86, 1.32, 0.40, 'secondary', ao=-0.16)
    _block(p, 0.0, -0.22, 0.84, 1.28, 1.50, 0.10, 'skin', bevel=0.014, ao=0.04)
    for sx in (-0.36, 0.36):
        p.tube([V(sx, 0.96, -0.18), V(sx, 0.96, -0.02), V(sx, 0.88, -0.02)], [0.024, 0.022, 0.018], 5, 'metal', up=X)


# ==========================================================================
# ROOFTOP SET
# ==========================================================================

def prop_school_rooftop_floor(p):
    """4.0m x 4.0m sun-baked concrete high-school rooftop slab with expansion seams & drain grate."""
    _block(p, 0.0, 0.0, 0.0, 0.12, 4.00, 4.00, 'secondary', ao=-0.08)
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            p.plate(V(sx, 0.12, sz), Y, Z, 1.92, 1.92, 0.02, 'skin', shrink=0.98, ao=0.03)
    p.plate(V(0.0, 0.14, 0.0), Y, Z, 0.44, 0.44, 0.012, 'metal', ao=-0.06)


def prop_school_rooftop_fence(p):
    """4.0m x 2.4m iconic high-school rooftop chain-link safety fence over concrete parapet curb."""
    _block(p, 0.0, 0.0, 0.0, 0.42, 4.00, 0.34, 'skin', bevel=0.02, ao=0.02)
    for sx in (-1.92, -0.64, 0.64, 1.92):
        p.tube([V(sx, 0.40, 0.0), V(sx, 2.38, 0.0)], [0.036, 0.032], 6, 'metal', up=Z, cap_end=True, ao=0.06)
    for sy in (0.48, 1.42, 2.34):
        p.tube([V(-1.96, sy, 0.0), V(1.96, sy, 0.0)], [0.026, 0.026], 5, 'metal', up=Y, cap_start=True, cap_end=True, ao=0.06)
    # Crisscross low-poly wire mesh diagonals so fence silhouette reads crisply without heavy tris
    for bx in (-1.28, 0.0, 1.28):
        p.tube([V(bx - 0.56, 0.48, 0.0), V(bx + 0.56, 2.32, 0.0)], [0.014, 0.014], 4, 'metal', up=Z)
        p.tube([V(bx + 0.56, 0.48, 0.0), V(bx - 0.56, 2.32, 0.0)], [0.014, 0.014], 4, 'metal', up=Z)


def prop_school_rooftop_access(p):
    """Concrete rooftop stairwell bulkhead penthouse with heavy steel exit door & roof vent."""
    _block(p, 0.0, 0.0, 0.0, 2.84, 2.86, 3.24, 'skin', bevel=0.03, ao=0.02)
    _block(p, 0.0, 0.0, 2.84, 3.04, 3.04, 3.42, 'secondary', bevel=0.02, ao=0.04)
    # Heavy steel rooftop access door on +Z face with small wire glass window
    _block(p, 0.0, 1.62, 0.04, 2.18, 1.12, 0.14, 'metal', bevel=0.015, ao=0.06)
    p.plate(V(0.0, 1.62, 1.70), Z, Y, 0.44, 0.54, 0.02, 'eye', shrink=0.84, ao=0.18)
    p.box(V(0.38, 1.06, 1.72), (0.14, 0.05, 0.08), 'accent', ao=0.10)
    # Rooftop exhaust duct unit on top
    _block(p, 0.68, -0.54, 3.04, 3.64, 0.72, 0.72, 'metal', bevel=0.02, ao=0.08)


def prop_school_rooftop_bench(p):
    """Slatted rooftop lunch bench with a bento box and soda can."""
    for sx in (-0.64, 0.64):
        _block(p, sx, 0.0, 0.0, 0.44, 0.08, 0.46, 'metal', bevel=0.01)
    for sz in (-0.14, 0.0, 0.14):
        _block(p, 0.0, sz, 0.44, 0.49, 1.68, 0.12, 'primary', bevel=0.008, ao=0.05)
    p.box(V(-0.32, 0.54, 0.0), (0.20, 0.09, 0.16), 'accent', bevel=0.012, ao=0.12)
    p.lathe([(0.035, 0.49), (0.035, 0.61)], 6, 'eye', center=(-0.10, 0, 0.04), cap_end=True, ao=0.16)


def prop_school_water_tower(p):
    """Elevated Japanese high-school rooftop water tank on steel legs with ladder."""
    for sx in (-0.64, 0.64):
        for sz in (-0.64, 0.64):
            p.tube([V(sx, 0.0, sz), V(sx * 0.85, 1.24, sz * 0.85)], [0.06, 0.05], 5, 'metal', up=Z, cap_start=True)
    _block(p, 0.0, 0.0, 1.22, 1.34, 1.68, 1.68, 'secondary', bevel=0.02)
    p.lathe([(0.82, 1.34), (0.86, 1.48), (0.86, 2.74), (0.80, 2.86)], 10, 'skin',
            cap_start=True, cap_end=True, band_regions=['metal', 'skin', 'accent'], ao=0.06)
    # Access ladder up +Z face
    for lx in (-0.18, 0.18):
        p.tube([V(lx, 0.0, 0.88), V(lx, 2.86, 0.88)], [0.022, 0.022], 4, 'metal', up=Z, cap_start=True, cap_end=True)
    for k in range(8):
        p.box(V(0.0, 0.30 + k * 0.34, 0.88), (0.38, 0.026, 0.026), 'metal')


# ==========================================================================
# GYMNASIUM SET
# ==========================================================================

def prop_school_gym_floor(p):
    """4.0m x 4.0m varnished maple gymnasium court floor tile with painted court line."""
    _block(p, 0.0, 0.0, 0.0, 0.10, 4.00, 4.00, 'secondary', ao=-0.08)
    _block(p, 0.0, 0.0, 0.10, 0.13, 3.94, 3.94, 'primary', bevel=0.01, ao=0.04)
    p.plate(V(0.0, 0.13, 0.0), Y, Z, 3.92, 0.14, 0.008, 'accent', ao=0.14)


def prop_school_gym_wall(p):
    """4.0m x 3.8m gymnasium wall with padded wood lower wainscot and upper clerestory windows."""
    _block(p, 0.0, 0.0, 0.0, 1.84, 4.00, 0.36, 'primary', bevel=0.018, ao=0.02)
    _block(p, 0.0, 0.0, 1.84, 3.80, 4.00, 0.34, 'skin', bevel=0.018, ao=0.04)
    for sx in (-1.20, 0.0, 1.20):
        _block(p, sx, 0.0, 2.54, 3.42, 0.96, 0.14, 'eye', ao=0.14)
    for sx in (-1.86, 1.86):
        _block(p, sx, 0.18, 0.0, 3.80, 0.28, 0.24, 'secondary', bevel=0.015)


def prop_school_basketball_hoop(p):
    """Gymnasium freestanding padded basketball stanchion, backboard, orange rim & faceted net."""
    _block(p, 0.0, -0.62, 0.0, 0.72, 1.04, 1.18, 'primary', bevel=0.03, ao=0.02)
    p.tube([V(0, 0.68, -0.54), V(0, 2.94, -0.44), V(0, 3.16, 0.12)], [0.11, 0.095, 0.085], 6, 'metal', up=X)
    # Acrylic backboard with crisp orange target square
    _block(p, 0.0, 0.22, 2.66, 3.68, 1.72, 0.08, 'skin', bevel=0.014, ao=0.10)
    p.plate(V(0.0, 3.04, 0.27), Z, Y, 0.56, 0.44, 0.015, 'accent', shrink=0.88, ao=0.12)
    # Orange hoop rim + faceted white net basket
    p.lathe([(0.24, 2.86), (0.27, 2.88), (0.27, 2.92), (0.24, 2.94)], 10, 'accent',
            center=(0.0, 0.0, 0.54), ao=0.14)
    p.lathe([(0.24, 2.88), (0.16, 2.46)], 8, 'skin', center=(0.0, 0.0, 0.54),
            two_sided=True, thickness=0.012, ao=0.10)


def prop_school_vaulting_box(p):
    """Classic 5-tier trapezoidal wooden Japanese PE vaulting box (Tobibako) with padded canvas top."""
    widths = [(1.12, 0.92), (1.02, 0.82), (0.92, 0.72), (0.82, 0.62), (0.72, 0.52)]
    for k, (w, d) in enumerate(widths):
        y0, y1 = k * 0.20, (k + 1) * 0.20
        reg = 'primary' if k % 2 == 0 else 'secondary'
        _block(p, 0.0, 0.0, y0, y1, w, d, reg, bevel=0.012, taper=0.92, ao=0.04 if k % 2 == 0 else -0.02)
    _block(p, 0.0, 0.0, 1.00, 1.18, 0.68, 0.48, 'skin', bevel=0.04, ao=0.10)
    # Springboard takeoff ramp placed cleanly in front
    _block(p, 0.0, 0.92, 0.0, 0.14, 0.64, 0.72, 'accent', bevel=0.012, taper=0.90, ao=0.08)


def prop_school_gym_mat(p):
    """Folded thick canvas PE gymnastics landing mat stack."""
    _block(p, 0.0, 0.0, 0.0, 0.14, 2.04, 1.18, 'skin', bevel=0.024, ao=0.04)
    _block(p, 0.0, 0.0, 0.14, 0.26, 2.00, 1.14, 'accent', bevel=0.024, ao=0.06)
    for sx in (-1.02, 1.02):
        p.box(V(sx, 0.12, 0.0), (0.06, 0.06, 0.28), 'secondary', ao=-0.04)


def prop_school_ball_cage(p):
    """Wheeled steel gymnasium ball cart filled with basketballs and volleyballs."""
    for sx in (-0.42, 0.42):
        for sz in (-0.34, 0.34):
            p.lathe([(0.06, 0.0), (0.06, 0.12)], 6, 'secondary', center=(sx, 0, sz), cap_start=True, cap_end=True)
            p.tube([V(sx, 0.10, sz), V(sx, 0.94, sz)], [0.024, 0.024], 5, 'metal', up=Z)
    _block(p, 0.0, 0.0, 0.14, 0.22, 0.94, 0.78, 'metal', bevel=0.01)
    for sy in (0.56, 0.92):
        for sz in (-0.35, 0.35):
            _block(p, 0.0, sz, sy, sy + 0.04, 0.92, 0.04, 'metal')
        for sx in (-0.43, 0.43):
            _block(p, sx, 0.0, sy, sy + 0.04, 0.04, 0.74, 'metal')
    # Stacked basketballs & volleyballs inside cart
    for bx, by, bz, reg in ((-0.20, 0.38, -0.14, 'accent'), (0.18, 0.38, -0.14, 'accent'),
                            (-0.18, 0.38, 0.16, 'skin'), (0.20, 0.38, 0.16, 'accent'),
                            (0.0, 0.66, 0.0, 'accent'), (-0.22, 0.66, 0.06, 'skin'), (0.22, 0.66, -0.06, 'skin')):
        p.lathe([(0.06, by - 0.13), (0.13, by), (0.06, by + 0.13)], 8, reg,
                center=(bx, 0, bz), cap_start=True, cap_end=True, ao=0.10)


def prop_school_bleacher_bench(p):
    """3-tier stepped wooden gymnasium spectator bleachers."""
    for tier in range(3):
        z = -0.64 + tier * 0.64
        h = 0.42 + tier * 0.38
        _block(p, 0.0, z, 0.0, h - 0.06, 2.40, 0.56, 'secondary', bevel=0.015, ao=-0.04)
        _block(p, 0.0, z, h - 0.06, h, 2.46, 0.62, 'primary', bevel=0.012, ao=0.06)


def prop_school_scoreboard(part):
    """Animated rolling gym scoreboard stand with flipping score card (`Idle`, `Score`)."""
    contract = make_contract(
        ['root', 'flip_card'],
        {'root': None, 'flip_card': 'root'},
        {'root': [0.0, 0.0, 0.0], 'flip_card': [0.22, 1.48, 0.12]},
    )
    with part.skinned(pk.rigid(root=1.0)):
        _block(part, 0.0, 0.0, 0.0, 0.12, 1.18, 0.62, 'metal', bevel=0.015)
        for sx in (-0.48, 0.48):
            _block(part, sx, 0.0, 0.12, 1.12, 0.08, 0.08, 'metal')
        _block(part, 0.0, 0.0, 1.06, 1.66, 1.24, 0.20, 'primary', bevel=0.02, ao=0.02)
        _block(part, -0.26, 0.11, 1.16, 1.54, 0.40, 0.04, 'eye', ao=0.20)
        _block(part, 0.26, 0.11, 1.16, 1.54, 0.40, 0.04, 'secondary', ao=-0.06)
    with part.skinned(pk.rigid(flip_card=1.0)):
        _block(part, 0.26, 0.13, 1.18, 1.50, 0.34, 0.03, 'accent', bevel=0.006, ao=0.16)
    return contract


def _scoreboard_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 1.2, 12, lambda u, _t: {'flip_card': {'rot': (0.0, 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Score', 1.2, 20, lambda u, _t: {
            'flip_card': {'rot': (-math.pi * ease(min(1.0, u * 1.4)), 0.0, 0.0)},
        }),
    ]


def prop_school_sakura_tree(p):
    """Iconic faceted anime schoolyard cherry-blossom (sakura) tree with pastel pink canopy."""
    p.lathe([(0.32, 0.0), (0.20, 0.34), (0.15, 1.28), (0.12, 1.92)], 6, 'primary', cap_start=True,
            band_regions=['secondary', 'primary', 'primary'], band_ao=[-0.08, 0.0, -0.02])
    p.tube([V(0, 1.48, 0), V(-0.62, 2.08, 0.20)], [0.09, 0.05], 5, 'primary', up=Z, cap_end=True)
    p.tube([V(0, 1.58, 0), V(0.58, 2.16, -0.18)], [0.085, 0.05], 5, 'primary', up=Z, cap_end=True)
    for cx, cy, cz, rx, ry, rz, reg, ao in (
        (0.0, 2.66, 0.0, 0.96, 0.68, 0.92, 'hair', 0.10),
        (-0.68, 2.34, 0.24, 0.62, 0.46, 0.60, 'accent', 0.12),
        (0.64, 2.40, -0.22, 0.58, 0.44, 0.58, 'hair', 0.08),
    ):
        p.lathe([(rx * 0.50, cy - ry), (rx, cy - ry * 0.18), (rx * 0.90, cy + ry * 0.28), (rx * 0.42, cy + ry * 0.80)],
                8, reg, center=(cx, 0, cz), cap_start=True, tip_end=V(cx, cy + ry, cz), ao=ao)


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
