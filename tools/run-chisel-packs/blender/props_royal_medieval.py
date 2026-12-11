"""Royal Court expansion props for `run-chisel-medieval`:
Throne & Throne Room set, rigged/animated Royal Carriage, Royal Banners, and Treasure Hall.
"""

from __future__ import annotations

import math
from mathutils import Matrix

from build_props import ease, make_contract, sample_prop_clip, spike
from props_siege_rigged_medieval import _spoked_wheel
import polykit as pk
from polykit import V, X, Y, Z


def _block(p, x, z, y0, y1, w, d, region, **opts):
    p.box(V(x, (y0 + y1) * 0.5, z), (w, y1 - y0, d), region, **opts)


# ==========================================================================
# THRONE & THRONE ROOM SET
# ==========================================================================

def prop_royal_throne(p):
    """High-backed sovereign throne with velvet cushion, carved armrests, and gilded crown finial."""
    # Stepped carved stone & gilded base plinth
    _block(p, 0.0, 0.0, 0.0, 0.14, 1.18, 1.04, 'skin', bevel=0.02, ao=-0.08)
    _block(p, 0.0, -0.02, 0.14, 0.46, 0.96, 0.84, 'secondary', bevel=0.018, ao=-0.04)
    # Plush crimson seat cushion & gold trim band
    _block(p, 0.0, 0.02, 0.46, 0.58, 0.84, 0.72, 'accent', bevel=0.028, ao=0.06)
    _block(p, 0.0, 0.36, 0.40, 0.46, 0.88, 0.08, 'metal', ao=0.08)
    # Sculpted side armrests with gilded lion-head end finials
    for sx in (-1, 1):
        _block(p, sx * 0.44, -0.02, 0.46, 0.90, 0.14, 0.78, 'primary', bevel=0.014, ao=0.02)
        _block(p, sx * 0.44, 0.02, 0.88, 0.96, 0.18, 0.82, 'metal', bevel=0.012, ao=0.08)
        p.box(V(sx * 0.44, 0.92, 0.44), (0.16, 0.16, 0.14), 'metal', bevel=0.02, taper=0.84, ao=0.12)
    # Tall gothic backrest + plush tufted velvet back panel
    _block(p, 0.0, -0.36, 0.46, 2.02, 0.96, 0.14, 'primary', bevel=0.018, ao=0.02)
    _block(p, 0.0, -0.28, 0.58, 1.88, 0.74, 0.08, 'accent', bevel=0.02, ao=0.06)
    for sx in (-1, 1):
        _block(p, sx * 0.46, -0.35, 0.46, 2.22, 0.14, 0.18, 'metal', bevel=0.014, ao=0.06)
        spike(p, V(sx * 0.46, 2.22, -0.35), V(sx * 0.46, 2.46, -0.35), 0.075, 'metal', n=4, up=Z, ao=0.14)
    # Central arched gilded crest & royal crown finial
    _block(p, 0.0, -0.35, 2.02, 2.24, 0.68, 0.16, 'metal', bevel=0.02, taper=0.82, ao=0.10)
    for cx, ch in ((-0.16, 2.40), (0.0, 2.52), (0.16, 2.40)):
        spike(p, V(cx, 2.22, -0.35), V(cx, ch, -0.35), 0.055, 'metal', n=4, up=Z, ao=0.14)
    p.plate(V(0.0, 2.12, -0.26), Z, Y, 0.22, 0.22, 0.03, 'accent', shrink=0.65, ao=0.12)


def prop_royal_throne_dais(p):
    """4.0m x 3.2m stepped marble royal throne dais with crimson stair carpet and brass stanchions."""
    # Three-tier stepped limestone/marble platform
    _block(p, 0.0, 0.0, 0.0, 0.16, 4.00, 3.20, 'skin', bevel=0.018, ao=-0.06)
    _block(p, 0.0, -0.18, 0.16, 0.32, 3.56, 2.84, 'skin', bevel=0.016, ao=-0.02)
    _block(p, 0.0, -0.36, 0.32, 0.48, 3.12, 2.48, 'skin', bevel=0.016, ao=0.04)
    # Crimson royal carpet cascading down the three front steps
    _block(p, 0.0, -0.36, 0.48, 0.51, 1.56, 2.46, 'accent', ao=0.06)
    _block(p, 0.0, 1.06, 0.32, 0.35, 1.56, 0.38, 'accent', ao=0.04)
    _block(p, 0.0, 1.42, 0.16, 0.19, 1.56, 0.38, 'accent', ao=0.02)
    # Gold stair runner rods
    for sy, sz in ((0.35, 0.88), (0.19, 1.24)):
        p.box(V(0.0, sy, sz), (1.64, 0.028, 0.028), 'metal', ao=0.12)
    # Four gilded corner balustrade posts
    for sx in (-1.42, 1.42):
        for sz in (-1.42, 0.72):
            p.lathe([(0.09, 0.48), (0.06, 0.58), (0.055, 1.16), (0.085, 1.24)], 6, 'metal',
                    center=(sx, 0, sz), cap_end=True, ao=0.10)


def prop_royal_throne_canopy(p):
    """3.6m tall gilded four-poster throne baldachin canopy with draped crimson curtains and crown crest."""
    # Four tall gilded columns on stone pedestals
    for sx in (-1.28, 1.28):
        for sz in (-1.04, 1.04):
            _block(p, sx, sz, 0.0, 0.24, 0.32, 0.32, 'skin', bevel=0.02, ao=-0.06)
            p.lathe([(0.09, 0.24), (0.075, 2.94), (0.11, 3.08)], 8, 'metal',
                    center=(sx, 0, sz), cap_end=True, ao=0.06)
    # Gilded cornice entablature + stepped velvet domed baldachin roof
    _block(p, 0.0, 0.0, 3.06, 3.24, 2.86, 2.38, 'metal', bevel=0.025, ao=0.08)
    _block(p, 0.0, 0.0, 3.24, 3.46, 2.52, 2.04, 'accent', bevel=0.03, taper=0.82, ao=0.06)
    p.lathe([(0.24, 3.46), (0.30, 3.60), (0.16, 3.74)], 8, 'metal', tip_end=V(0, 3.88, 0), ao=0.14)
    # Draped rear royal backdrop curtain & tied front side swags
    _block(p, 0.0, -0.96, 0.24, 3.06, 2.34, 0.08, 'accent', ao=-0.02)
    _block(p, 0.0, -0.90, 0.28, 0.46, 2.34, 0.04, 'metal', ao=0.10)
    for sx in (-1, 1):
        p.loft([
            pk.rect_ring(V(sx * 1.18, 3.04, 0.96), X, Z, 0.14, 0.08),
            pk.rect_ring(V(sx * 1.22, 1.68, 0.96), X, Z, 0.09, 0.07),
            pk.rect_ring(V(sx * 1.16, 0.24, 0.96), X, Z, 0.16, 0.09),
        ], 'accent', cap_start=True, cap_end=True, ao=0.02)
        p.box(V(sx * 1.22, 1.68, 0.96), (0.22, 0.07, 0.18), 'metal', ao=0.12)


def prop_royal_carpet_runner(p):
    """2.0m x 4.0m plush royal velvet carpet runner with gold border stripes and end tassels."""
    _block(p, 0.0, 0.0, 0.0, 0.028, 1.88, 4.00, 'accent', bevel=0.006, ao=0.04)
    for sx in (-0.82, 0.82):
        _block(p, sx, 0.0, 0.014, 0.034, 0.12, 3.98, 'metal', ao=0.10)
    for sz in (-1.94, 1.94):
        _block(p, 0.0, sz, 0.012, 0.032, 1.84, 0.10, 'metal', ao=0.10)


def prop_royal_throne_pillar(p):
    """3.8m tall fluted throne-hall stone column with gilded capital, heraldic crest, and twin torches."""
    _block(p, 0.0, 0.0, 0.0, 0.34, 0.86, 0.86, 'skin', bevel=0.03, ao=-0.08)
    _block(p, 0.0, 0.0, 0.34, 0.48, 0.72, 0.72, 'primary', bevel=0.02, ao=-0.04)
    p.lathe([(0.30, 0.48), (0.26, 0.62), (0.25, 3.24), (0.32, 3.42)], 8, 'skin',
            band_ao=[-0.04, 0.0, 0.04])
    _block(p, 0.0, 0.0, 3.42, 3.64, 0.82, 0.82, 'metal', bevel=0.025, taper=1.12, ao=0.10)
    _block(p, 0.0, 0.0, 3.64, 3.80, 0.94, 0.94, 'skin', bevel=0.02, ao=0.04)
    # Heraldic shield plaque + glowing wall torch sconce on +Z face
    p.plate(V(0.0, 2.04, 0.27), Z, Y, 0.34, 0.44, 0.04, 'accent', shrink=0.72, ao=0.08)
    p.box(V(0.0, 2.04, 0.31), (0.12, 0.28, 0.02), 'metal', ao=0.12)
    p.box(V(0.0, 2.52, 0.34), (0.08, 0.08, 0.22), 'metal', ao=0.04)
    p.lathe([(0.05, 2.56), (0.08, 2.70)], 6, 'metal', center=(0, 0, 0.42), cap_end=True)
    p.lathe([(0.06, 2.70), (0.08, 2.84)], 5, 'eye', center=(0, 0, 0.42), tip_end=V(0, 3.00, 0.42), ao=0.26)


def prop_royal_throne_wall(p):
    """4.0m x 3.8m vaulted throne-room stone wall with tall gothic stained-glass lancet window."""
    _block(p, 0.0, 0.0, 0.0, 0.46, 4.00, 0.56, 'primary', bevel=0.02, ao=-0.08)
    # Left & right stone piers framing the tall recessed lancet window
    for sx in (-1.38, 1.38):
        _block(p, sx, 0.0, 0.46, 3.46, 1.24, 0.46, 'skin', bevel=0.018, ao=0.0)
    _block(p, 0.0, 0.0, 0.46, 1.04, 1.56, 0.46, 'skin', bevel=0.015, ao=-0.02)
    _block(p, 0.0, 0.0, 3.08, 3.46, 1.56, 0.48, 'skin', bevel=0.018, ao=0.04)
    # Tall gothic window mullion & glowing stained glass
    _block(p, 0.0, 0.0, 1.04, 3.08, 1.48, 0.14, 'eye', ao=0.12)
    _block(p, 0.0, 0.0, 1.04, 3.08, 0.10, 0.24, 'metal', ao=0.06)
    _block(p, 0.0, 0.0, 2.04, 2.14, 1.48, 0.24, 'metal', ao=0.06)
    # Gilded cornice frieze along top
    _block(p, 0.0, 0.0, 3.46, 3.64, 4.04, 0.58, 'metal', bevel=0.02, ao=0.08)
    _block(p, 0.0, 0.0, 3.64, 3.82, 4.04, 0.62, 'skin', bevel=0.02, ao=0.04)


def prop_royal_candelabra(p):
    """Tall standing gilded royal floor candelabra with five glowing wax candles."""
    p.lathe([(0.32, 0.0), (0.28, 0.08), (0.14, 0.20), (0.06, 0.34), (0.045, 1.56), (0.10, 1.66)],
            8, 'metal', cap_start=True, cap_end=True, ao=0.08)
    # Central candle + 4 curved gilded branch arms
    p.lathe([(0.032, 1.66), (0.030, 1.94)], 6, 'skin', cap_end=True, ao=0.10)
    p.lathe([(0.026, 1.94), (0.032, 2.00)], 5, 'eye', tip_end=V(0, 2.10, 0), ao=0.28)
    for ang_deg in (0, 90, 180, 270):
        ang = math.radians(ang_deg)
        dx, dz = math.cos(ang), math.sin(ang)
        p.tube([V(0, 1.54, 0), V(dx * 0.20, 1.62, dz * 0.20), V(dx * 0.28, 1.72, dz * 0.28)],
               [0.020, 0.018, 0.016], 4, 'metal', up=Y, ao=0.08)
        cx, cz = dx * 0.28, dz * 0.28
        p.lathe([(0.055, 1.70), (0.045, 1.74)], 6, 'metal', center=(cx, 0, cz), cap_end=True)
        p.lathe([(0.026, 1.74), (0.024, 1.90)], 6, 'skin', center=(cx, 0, cz), cap_end=True, ao=0.08)
        p.lathe([(0.020, 1.90), (0.024, 1.95)], 4, 'eye', center=(cx, 0, cz), tip_end=V(cx, 2.04, cz), ao=0.28)


# ==========================================================================
# RIGGED / ANIMATED ROYAL CARRIAGE
# ==========================================================================

def prop_royal_carriage(part):
    """Gilded royal state carriage with rolling spoked wheels, crowned roof, and opening coach doors."""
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
        # Undercarriage frame, curved axles & front draft shafts
        for sx in (-0.54, 0.54):
            _block(part, sx, 0.08, 0.52, 0.64, 0.12, 2.52, 'secondary', bevel=0.01)
            part.tube([V(sx * 0.72, 0.58, 1.34), V(sx * 0.66, 0.72, 2.28)], [0.045, 0.036], 5, 'secondary', up=Y, cap_end=True)
        part.prism((-0.90, 0.44, 1.18), (0.90, 0.44, 1.18), 0.042, 0.042, 6, 'metal', up=Y)
        part.prism((-0.90, 0.56, -0.96), (0.90, 0.56, -0.96), 0.048, 0.048, 6, 'metal', up=Y)
        # Coachman front box & footrest
        _block(part, 0.0, 1.24, 0.64, 1.28, 1.18, 0.64, 'primary', bevel=0.02, ao=0.0)
        _block(part, 0.0, 1.22, 1.28, 1.42, 1.12, 0.46, 'accent', bevel=0.02, ao=0.06)
        # Main gilded royal coach cabin (open side doorway bays for articulated door_l / door_r)
        _block(part, 0.0, -0.18, 0.68, 0.84, 1.54, 1.88, 'metal', bevel=0.02, ao=0.04)
        # Front & rear cabin bulkheads
        _block(part, 0.0, 0.70, 0.84, 2.14, 1.52, 0.16, 'primary', bevel=0.018, ao=0.02)
        _block(part, 0.0, -1.04, 0.84, 2.14, 1.52, 0.16, 'primary', bevel=0.018, ao=0.02)
        # Four cabin corner pillars & interior velvet bench
        for sx in (-0.68, 0.68):
            for sz in (-0.96, 0.62):
                _block(part, sx, sz, 0.84, 2.16, 0.14, 0.14, 'metal', bevel=0.01, ao=0.08)
            # Side body panels flanking the central doorway
            _block(part, sx, -0.66, 0.84, 1.52, 0.12, 0.52, 'primary', bevel=0.012)
            _block(part, sx, 0.48, 0.84, 1.52, 0.12, 0.24, 'primary', bevel=0.012)
        _block(part, 0.0, -0.74, 0.84, 1.12, 1.28, 0.44, 'accent', bevel=0.015, ao=-0.04)
        # Curved gilded royal dome roof + golden sovereign crown ornament
        _block(part, 0.0, -0.18, 2.14, 2.28, 1.66, 2.02, 'metal', bevel=0.025, ao=0.08)
        _block(part, 0.0, -0.18, 2.28, 2.52, 1.44, 1.76, 'accent', bevel=0.03, taper=0.80, ao=0.06)
        part.lathe([(0.20, 2.52), (0.24, 2.66), (0.12, 2.78)], 8, 'metal', center=(0, 0, -0.18),
                   tip_end=V(0, 2.90, -0.18), ao=0.14)
        # Twin glowing coach lanterns mounted at front cabin corners
        for sx in (-0.82, 0.82):
            part.box(V(sx, 1.92, 0.72), (0.14, 0.22, 0.14), 'eye', bevel=0.015, ao=0.22)
            part.box(V(sx, 2.06, 0.72), (0.16, 0.05, 0.16), 'metal', ao=0.08)

    # Articulated coach doors hinged at z = 0.34
    with part.skinned(pk.rigid(door_l=1.0)):
        _block(part, 0.72, -0.02, 0.86, 1.54, 0.09, 0.68, 'accent', bevel=0.012, ao=0.04)
        _block(part, 0.72, -0.02, 1.54, 2.10, 0.07, 0.68, 'metal', bevel=0.008, ao=0.08)
        part.plate(V(0.77, 1.20, -0.02), X, Y, 0.24, 0.28, 0.025, 'metal', shrink=0.72, ao=0.12)
    with part.skinned(pk.rigid(door_r=1.0)):
        _block(part, -0.72, -0.02, 0.86, 1.54, 0.09, 0.68, 'accent', bevel=0.012, ao=0.04)
        _block(part, -0.72, -0.02, 1.54, 2.10, 0.07, 0.68, 'metal', bevel=0.008, ao=0.08)
        part.plate(V(-0.77, 1.20, -0.02), -X, Y, 0.24, 0.28, 0.025, 'metal', shrink=0.72, ao=0.12)

    # Four iron-and-gold spoked wheels parented directly to root
    for bone, wx, wy, wz, rad in (
        ('wheel_fl', 0.84, 0.44, 1.18, 0.44),
        ('wheel_fr', -0.84, 0.44, 1.18, 0.44),
        ('wheel_rl', 0.84, 0.56, -0.96, 0.56),
        ('wheel_rr', -0.84, 0.56, -0.96, 0.56),
    ):
        with part.skinned(pk.rigid(**{bone: 1.0})):
            _spoked_wheel(part, wx, wy, wz, rad, 0.11, spokes=6, n=8)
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

def prop_royal_banner_tall(p):
    """3.6m tall gilded royal standard banner with crown finial and swallowtail velvet cloth."""
    _block(p, 0.0, 0.0, 0.0, 0.20, 0.56, 0.56, 'skin', bevel=0.03, taper=0.80, ao=-0.08)
    p.tube([V(0, 0.18, 0), V(0, 3.24, 0)], [0.036, 0.030], 6, 'metal', up=Z, ao=0.06)
    p.lathe([(0.05, 3.24), (0.09, 3.34), (0.04, 3.44)], 6, 'metal', tip_end=V(0, 3.60, 0), ao=0.14)
    p.box(V(0, 3.04, 0.03), (1.16, 0.055, 0.055), 'metal', bevel=0.01, ao=0.10)
    rows = [(3.00, 0.0), (2.42, 0.022), (1.84, -0.018), (1.32, 0.014)]
    rings = [[V(-0.50, y, 0.065 + w), V(0.0, y, 0.065 - w * 0.6), V(0.50, y, 0.065 + w)] for y, w in rows]
    rings.append([V(-0.50, 0.92, 0.072), V(0.0, 1.18, 0.056), V(0.50, 0.92, 0.072)])
    p.loft(rings, 'accent', closed=False, toward=Z, band_regions=['accent', 'accent', 'accent', 'metal'],
           two_sided=True, thickness=0.008, inner_ao=-0.16)
    # Gilded royal crown emblem centered on the banner
    p.plate(V(0.0, 2.28, 0.074), Z, Y, 0.34, 0.36, 0.015, 'metal', shrink=0.62, ao=0.12)
    for sx in (-0.55, 0.55):
        p.prism(V(sx, 3.02, 0.03), V(sx, 2.74, 0.03), 0.026, 0.005, 4, 'metal', up=Z, ao=0.10)


def prop_royal_wall_tapestry(p):
    """Wide gilded royal court tapestry hung on a wall-mounted rod with heraldic shield & gold trim."""
    p.box(V(0, 2.62, 0.0), (1.88, 0.06, 0.06), 'metal', bevel=0.01, ao=0.08)
    for sx in (-0.98, 0.98):
        p.lathe([(0.05, 0.0), (0.07, 0.06), (0.02, 0.12)], 6, 'metal', center=(sx, 2.62, 0), ao=0.12)
    rows = [(2.58, 0.0), (1.96, 0.018), (1.34, -0.014), (0.72, 0.012)]
    rings = [[V(-0.82, y, 0.04 + w), V(0.0, y, 0.04 - w * 0.5), V(0.82, y, 0.04 + w)] for y, w in rows]
    rings.append([V(-0.82, 0.42, 0.045), V(0.0, 0.56, 0.036), V(0.82, 0.42, 0.045)])
    p.loft(rings, 'accent', closed=False, toward=Z, band_regions=['accent', 'accent', 'accent', 'metal'],
           two_sided=True, thickness=0.008, inner_ao=-0.16)
    p.plate(V(0.0, 1.72, 0.056), Z, Y, 0.52, 0.62, 0.016, 'primary', shrink=0.72, ao=0.08)
    p.plate(V(0.0, 1.78, 0.074), Z, Y, 0.28, 0.24, 0.014, 'metal', shrink=0.65, ao=0.14)


def prop_royal_pennant_pair(p):
    """Freestanding crossed tournament royal pennants mounted on an octagonal stone plinth."""
    p.lathe([(0.34, 0.0), (0.30, 0.26), (0.24, 0.34)], 8, 'skin', cap_start=True, cap_end=True, ao=-0.06)
    for sx in (-1, 1):
        with p.placed(Matrix.Translation(V(sx * 0.06, 0.32, 0.0)) @ Matrix.Rotation(math.radians(sx * -18), 4, 'Z')):
            p.tube([V(0, 0.0, 0), V(0, 2.28, 0)], [0.024, 0.020], 6, 'metal', up=Z, ao=0.06)
            spike(p, V(0, 2.28, 0), V(0, 2.48, 0), 0.032, 'metal', n=4, up=Z, ao=0.12)
            # Triangular forked royal pennant flag
            dir_x = sx
            p.slab([
                V(0.0, 2.20, 0.0),
                V(dir_x * 0.86, 2.02, 0.02),
                V(dir_x * 0.52, 1.88, -0.01),
                V(dir_x * 0.86, 1.74, 0.02),
                V(0.0, 1.68, 0.0),
            ], 0.016, 'accent', normal=Z, back=True, ao=0.08)


# ==========================================================================
# TREASURE HALL SET
# ==========================================================================

def prop_treasure_vault_arch(p):
    """4.0m x 3.6m fortified treasury vault stone arch with gilded keystone and iron lintel."""
    for sx in (-1.42, 1.42):
        _block(p, sx, 0.0, 0.0, 0.44, 1.16, 0.86, 'primary', bevel=0.02, ao=-0.08)
        _block(p, sx, 0.0, 0.44, 2.48, 1.08, 0.78, 'skin', bevel=0.018, ao=0.0)
        _block(p, sx, 0.0, 2.48, 2.70, 1.18, 0.86, 'metal', bevel=0.016, ao=0.08)
    _block(p, 0.0, 0.0, 2.48, 3.32, 4.00, 0.82, 'skin', bevel=0.022, ao=0.02)
    _block(p, 0.0, 0.0, 3.32, 3.60, 4.08, 0.90, 'primary', bevel=0.022, ao=0.06)
    # Gilded treasury crest keystone
    _block(p, 0.0, 0.43, 2.46, 3.04, 0.56, 0.14, 'metal', bevel=0.02, taper=0.84, ao=0.12)
    p.plate(V(0.0, 2.78, 0.50), Z, Y, 0.28, 0.28, 0.03, 'accent', shrink=0.62, ao=0.14)


def prop_treasure_vault_door(part):
    """Animated heavy iron-and-gold treasury vault gate with spinning lock wheel and swinging leaf."""
    contract = make_contract(
        ['root', 'door', 'wheel'],
        {'root': None, 'door': 'root', 'wheel': 'door'},
        {'root': [0.0, 0.0, 0.0], 'door': [-0.82, 1.18, 0.0], 'wheel': [0.22, 1.18, 0.18]},
    )
    with part.skinned(pk.rigid(root=1.0)):
        for sx in (-0.94, 0.94):
            _block(part, sx, 0.0, 0.0, 2.46, 0.24, 0.34, 'skin', bevel=0.016, ao=-0.04)
        _block(part, 0.0, 0.0, 2.34, 2.58, 2.12, 0.36, 'metal', bevel=0.016, ao=0.06)
    with part.skinned(pk.rigid(door=1.0)):
        _block(part, 0.0, 0.0, 0.02, 2.32, 1.62, 0.18, 'secondary', bevel=0.014, ao=-0.04)
        for hy in (0.36, 1.18, 1.98):
            _block(part, 0.0, 0.0, hy - 0.06, hy + 0.06, 1.64, 0.22, 'metal', ao=0.08)
        _block(part, 0.0, 0.10, 0.86, 1.50, 0.92, 0.06, 'accent', bevel=0.012, ao=0.10)
    with part.skinned(pk.rigid(wheel=1.0)):
        part.lathe([(0.22, -0.02), (0.24, 0.02), (0.18, 0.04)], 8, 'metal', center=(0.22, 1.18, 0.20),
                   cap_start=True, cap_end=True, ao=0.12)
        for ang_deg in (0, 60, 120):
            ang = math.radians(ang_deg)
            dx, dy = math.cos(ang) * 0.26, math.sin(ang) * 0.26
            part.prism(V(0.22 - dx, 1.18 - dy, 0.20), V(0.22 + dx, 1.18 + dy, 0.20), 0.026, 0.026, 4, 'accent', up=Z, ao=0.12)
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


def prop_treasure_gold_mound(p):
    """Gleaming mountain of faceted gold coins, spilled chalices, and ruby/sapphire gems."""
    p.lathe([(0.98, 0.0), (0.86, 0.22), (0.58, 0.52), (0.26, 0.74)], 9, 'accent',
            cap_start=True, tip_end=V(0, 0.84, 0), ao=0.12)
    for cx, cz, rx, h in ((-0.46, 0.28, 0.44, 0.42), (0.48, 0.22, 0.42, 0.38), (0.08, -0.44, 0.48, 0.46)):
        p.lathe([(rx, 0.0), (rx * 0.72, h * 0.55), (rx * 0.30, h)], 7, 'accent',
                center=(cx, 0, cz), cap_start=True, tip_end=V(cx, h + 0.06, cz), ao=0.10)
    # Sparkling gems & golden chalices emerging from the hoard
    for gx, gy, gz, reg in ((-0.26, 0.50, 0.24, 'primary'), (0.30, 0.44, 0.18, 'eye'), (0.04, 0.68, -0.10, 'primary')):
        p.loft([pk.ring(V(gx, gy, gz), X, Z, 0.075, 0.075, 5)], reg,
               tip_start=V(gx, gy - 0.07, gz), tip_end=V(gx, gy + 0.11, gz), ao=0.20)
    p.lathe([(0.07, 0.38), (0.03, 0.48), (0.09, 0.60)], 6, 'metal', center=(-0.44, 0, 0.32), cap_end=True, ao=0.14)


def prop_treasure_pedestal_crown(p):
    """Marble museum pedestal topped with velvet cushion and a gleaming jeweled royal crown."""
    _block(p, 0.0, 0.0, 0.0, 0.18, 0.72, 0.72, 'skin', bevel=0.02, ao=-0.06)
    _block(p, 0.0, 0.0, 0.18, 0.96, 0.48, 0.48, 'skin', bevel=0.018, ao=0.02)
    _block(p, 0.0, 0.0, 0.96, 1.10, 0.68, 0.68, 'metal', bevel=0.02, ao=0.08)
    _block(p, 0.0, 0.0, 1.10, 1.22, 0.46, 0.46, 'accent', bevel=0.03, taper=0.88, ao=0.06)
    # Display crown on cushion
    p.lathe([(0.16, 1.22), (0.18, 1.32), (0.15, 1.38)], 8, 'metal', cap_start=True, cap_end=True, ao=0.14)
    for k in range(6):
        ang = k * math.tau / 6
        px, pz = math.cos(ang) * 0.16, math.sin(ang) * 0.16
        spike(p, V(px, 1.36, pz), V(px * 1.08, 1.48, pz * 1.08), 0.034, 'metal', n=4, up=Z, ao=0.16)
    p.lathe([(0.11, 1.32), (0.09, 1.42)], 8, 'accent', cap_end=True, ao=0.10)


def prop_treasure_chest_royal(part):
    """Ornate gilded royal coffer overflowing with gold ingots & jewels (`Closed`, `Opening`, `Open`)."""
    contract = make_contract(
        ['base', 'lid'],
        {'base': None, 'lid': 'base'},
        {'base': [0, 0, 0], 'lid': [0, 0.44, -0.28]},
    )
    with part.skinned(pk.rigid(base=1.0)):
        _block(part, 0.0, 0.0, 0.0, 0.44, 0.98, 0.56, 'primary', bevel=0.02, ao=-0.02)
        for sx in (-0.42, 0.0, 0.42):
            _block(part, sx, 0.0, 0.0, 0.45, 0.08, 0.59, 'metal', ao=0.10)
        _block(part, 0.0, 0.29, 0.28, 0.44, 0.16, 0.05, 'metal', ao=0.12)
        # Overflowing gold bars & glowing sapphire/ruby cluster inside
        _block(part, 0.0, 0.0, 0.36, 0.44, 0.80, 0.42, 'accent', ao=0.12)
        for gx, gz in ((-0.22, 0.04), (0.0, -0.02), (0.22, 0.06)):
            part.box(V(gx, 0.47, gz), (0.16, 0.08, 0.10), 'accent', bevel=0.01, taper=0.84, ao=0.18)
        part.loft([pk.ring(V(0.0, 0.51, 0.08), X, Z, 0.06, 0.06, 5)], 'eye',
                  tip_start=V(0, 0.45, 0.08), tip_end=V(0, 0.60, 0.08), ao=0.22)
    with part.skinned(pk.rigid(lid=1.0)):
        profile = [
            V(-0.50, 0.44, -0.28),
            V(-0.50, 0.62, -0.20),
            V(-0.50, 0.72, 0.0),
            V(-0.50, 0.62, 0.20),
            V(-0.50, 0.44, 0.28),
        ]
        part.loft([profile, [V(0.50, q.y, q.z) for q in profile]], 'primary', cap_start=True, cap_end=True, ao=0.04)
        for sx in (-0.42, 0.0, 0.42):
            s_ring = [V(sx - 0.04, q.y + 0.015, q.z * 1.05) for q in profile]
            e_ring = [V(sx + 0.04, q.y + 0.015, q.z * 1.05) for q in profile]
            part.loft([s_ring, e_ring], 'metal', cap_start=True, cap_end=True, ao=0.10)
    return contract


def _royal_chest_clips(contract):
    return [
        sample_prop_clip(contract, 'Closed', 0.8, 12, lambda u, _t: {'lid': {'rot': (0.0, 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Opening', 1.1, 20, lambda u, _t: {'lid': {'rot': (-1.45 * ease(u), 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Open', 1.2, 12, lambda u, _t: {'lid': {'rot': (-1.42, 0.0, 0.0)}}),
    ]


def prop_treasure_ingot_rack(p):
    """Heavy iron-and-oak treasury bullion rack stacked with rows of gleaming gold ingots."""
    for sx in (-0.72, 0.72):
        for sz in (-0.32, 0.32):
            _block(p, sx, sz, 0.0, 1.48, 0.10, 0.10, 'secondary', bevel=0.01)
    for sy in (0.14, 0.62, 1.10):
        _block(p, 0.0, 0.0, sy, sy + 0.08, 1.56, 0.74, 'primary', bevel=0.012, ao=-0.02)
        for bx in (-0.46, -0.15, 0.15, 0.46):
            for bz in (-0.16, 0.16):
                p.box(V(bx, sy + 0.15, bz), (0.22, 0.12, 0.14), 'accent', bevel=0.012, taper=0.80, ao=0.14)
    _block(p, 0.0, 0.0, 1.48, 1.56, 1.60, 0.78, 'metal', bevel=0.012, ao=0.06)


def prop_treasure_trophy_stand(p):
    """Gilded royal reliquary & ceremonial armory display stand with shield, chalice, and banner."""
    _block(p, 0.0, 0.0, 0.0, 0.22, 1.28, 0.72, 'skin', bevel=0.02, ao=-0.06)
    _block(p, 0.0, -0.12, 0.22, 1.78, 0.12, 0.12, 'metal', bevel=0.01, ao=0.08)
    _block(p, 0.0, -0.12, 1.44, 1.54, 0.96, 0.10, 'metal', bevel=0.01, ao=0.08)
    # Mounted gilded ceremonial shield on center post
    p.plate(V(0.0, 1.14, -0.04), Z, Y, 0.48, 0.60, 0.05, 'accent', shrink=0.78, ao=0.10)
    p.plate(V(0.0, 1.16, 0.01), Z, Y, 0.22, 0.28, 0.03, 'metal', shrink=0.65, ao=0.14)
    # Side ceremonial goblets on pedestals
    for sx in (-0.44, 0.44):
        _block(p, sx, 0.10, 0.22, 0.76, 0.26, 0.26, 'primary', bevel=0.015)
        p.lathe([(0.08, 0.76), (0.03, 0.90), (0.10, 1.06)], 8, 'accent', center=(sx, 0, 0.10), cap_end=True, ao=0.14)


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
