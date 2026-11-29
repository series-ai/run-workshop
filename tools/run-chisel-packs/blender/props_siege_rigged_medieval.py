"""5 Articulated/Rigged Medieval Siege Engines & Vehicles (`run-chisel-medieval`).

Preserves all existing static prop IDs completely untouched while exporting
clean bone-articulated variants matching existing Chisel proportions and 1.80 m
human scale:
  - prop_siege_ballista_rigged  (turret_yaw, turret_pitch, wheel_fl/fr/rl/rr, bow_arm_l/r, bolt_slide)
  - prop_siege_trebuchet_rigged (frame, throw_arm, counterweight, windlass_drum)
  - prop_siege_ram_rigged       (chassis, wheel_fl/fr/rl/rr, ram_beam)
  - prop_wagon_rigged           (chassis, wheel_fl/fr/rl/rr, tailgate)
  - prop_siege_tower_rigged     (chassis, wheel_fl/fr/rl/rr, boarding_ramp, banner_flag)
"""

from __future__ import annotations

import math
from mathutils import Matrix

from build_props import ease, make_contract, sample_prop_clip
import polykit as pk
from polykit import V, X, Y, Z


def _block(p, x, z, y0, y1, w, d, region, **opts):
    p.box(V(x, (y0 + y1) * 0.5, z), (w, y1 - y0, d), region, **opts)


def _beam(p, a, b, radius, region='secondary'):
    p.prism(a, b, radius, radius, 4, region, up=Z)


def _spoked_wheel(p, x, y, z, radius, width, spokes=6, n=8):
    """Compact iron-rimmed spoked siege wheel (axle along X) designed to spin cleanly on its bone pivot."""
    def hoop(r, xx):
        return [V(xx, y + r * math.cos(k * math.tau / n), z + r * math.sin(k * math.tau / n)) for k in range(n)]

    r_tire = radius
    r_wood = radius * 0.92
    r_in = radius * 0.72
    rim = [
        hoop(r_in, x - width * 0.5),
        hoop(r_wood, x - width * 0.5),
        hoop(r_tire, x - width * 0.46),
        hoop(r_tire, x + width * 0.46),
        hoop(r_wood, x + width * 0.5),
        hoop(r_in, x + width * 0.5),
    ]
    p.loft(
        rim + [rim[0]], 'primary',
        band_regions=['primary', 'metal', 'metal', 'metal', 'primary', 'secondary'],
        band_ao=[0.0, 0.04, 0.06, 0.04, 0.0, -0.06],
    )
    pairs = max(2, spokes // 2)
    for k in range(pairs):
        a = k * math.pi / pairs + math.pi / spokes
        d = V(0, math.cos(a), math.sin(a)) * (r_in + 0.012)
        p.prism(V(x, y, z) - d, V(x, y, z) + d, 0.024, 0.024, 4, 'secondary', up=X, cap_start=False, cap_end=False)
    p.prism((x - width * 0.58, y, z), (x + width * 0.58, y, z), radius * 0.25, radius * 0.25, 6, 'metal', up=Y)


# ==========================================================================
# 1. ARTICULATED WHEELED BALLISTA (`prop_siege_ballista_rigged`)
# ==========================================================================

def prop_siege_ballista_rigged(part):
    """Articulated wheeled torsion ballista with yaw/pitch turret, flexing bow arms, bolt slide & 4 rolling wheels."""
    contract = make_contract(
        [
            'root', 'chassis',
            'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr',
            'turret_yaw', 'turret_pitch',
            'bow_arm_l', 'bow_arm_r', 'bolt_slide',
        ],
        {
            'root': None,
            'chassis': 'root',
            'wheel_fl': 'chassis',
            'wheel_fr': 'chassis',
            'wheel_rl': 'chassis',
            'wheel_rr': 'chassis',
            'turret_yaw': 'chassis',
            'turret_pitch': 'turret_yaw',
            'bow_arm_l': 'turret_pitch',
            'bow_arm_r': 'turret_pitch',
            'bolt_slide': 'turret_pitch',
        },
        {
            'root': [0.0, 0.0, 0.0],
            'chassis': [0.0, 0.42, 0.0],
            'wheel_fl': [0.56, 0.30, 0.62],
            'wheel_fr': [-0.56, 0.30, 0.62],
            'wheel_rl': [0.56, 0.30, -0.62],
            'wheel_rr': [-0.56, 0.30, -0.62],
            'turret_yaw': [0.0, 0.62, 0.0],
            'turret_pitch': [0.0, 1.06, 0.0],
            'bow_arm_l': [0.28, 1.15, 0.92],
            'bow_arm_r': [-0.28, 1.15, 0.92],
            'bolt_slide': [0.0, 1.24, -0.42],
        },
    )

    with part.skinned(pk.rigid(chassis=1.0)):
        for x in (-0.38, 0.38):
            _block(part, x, 0.0, 0.38, 0.54, 0.16, 1.76, 'secondary', bevel=0.012)
        for z in (-0.74, -0.18, 0.36, 0.76):
            _block(part, 0.0, z, 0.40, 0.52, 0.88, 0.14, 'primary', cap_start=False)
        _block(part, 0.0, 0.0, 0.44, 0.52, 0.62, 1.50, 'primary', ao=-0.04)
        for z in (-0.62, 0.62):
            part.prism((-0.62, 0.30, z), (0.62, 0.30, z), 0.044, 0.044, 6, 'metal', up=Y)
        # Turret ring plate
        part.lathe([(0.32, 0.52), (0.34, 0.62)], 8, 'metal', cap_end=True, ao=0.06)

    for bone, wx, wz in (
        ('wheel_fl', 0.56, 0.62),
        ('wheel_fr', -0.56, 0.62),
        ('wheel_rl', 0.56, -0.62),
        ('wheel_rr', -0.56, -0.62),
    ):
        with part.skinned(pk.rigid(**{bone: 1.0})):
            _spoked_wheel(part, wx, 0.30, wz, 0.30, 0.10, spokes=6, n=8)

    with part.skinned(pk.rigid(turret_yaw=1.0)):
        _block(part, 0.0, 0.0, 0.62, 1.02, 0.28, 0.30, 'primary', bevel=0.01)
        for side in (-1, 1):
            _beam(part, (side * 0.26, 0.62, 0.0), (side * 0.14, 1.00, 0.0), 0.032, 'secondary')
        _block(part, 0.0, 0.0, 0.96, 1.08, 0.38, 0.34, 'metal', ao=0.06)

    with part.skinned(pk.rigid(turret_pitch=1.0)):
        # Grooved aiming stock pointing +Z (forward aim)
        _block(part, 0.0, 0.12, 1.04, 1.18, 0.24, 2.08, 'primary', bevel=0.01)
        for side in (-1, 1):
            _block(part, side * 0.10, 0.12, 1.18, 1.24, 0.055, 2.02, 'secondary', ao=0.04)
        for zb in (-0.64, 0.08, 0.68):
            _block(part, 0.0, zb, 1.03, 1.21, 0.27, 0.065, 'metal')
        # Front torsion box frame with twin vertical coiled rope skeins at z = +0.92
        _block(part, 0.0, 0.92, 0.92, 1.02, 0.84, 0.28, 'secondary')
        _block(part, 0.0, 0.92, 1.30, 1.38, 0.84, 0.28, 'secondary')
        for sx in (-0.38, -0.17, 0.17, 0.38):
            _block(part, sx, 0.92, 0.94, 1.36, 0.055, 0.26, 'secondary')
        for side in (-1, 1):
            part.lathe([(0.068, 1.02), (0.074, 1.16), (0.068, 1.30)], 6, 'skin', center=(side * 0.28, 0, 0.92))
            part.lathe([(0.080, 1.36), (0.080, 1.42)], 6, 'metal', center=(side * 0.28, 0, 0.92), cap_end=True)
        # Rear winch ratchet drum & cranks at z = -0.82
        part.prism((-0.30, 1.12, -0.82), (0.30, 1.12, -0.82), 0.065, 0.065, 6, 'metal', up=Y)
        for side in (-1, 1):
            _beam(part, (side * 0.31, 1.12, -0.82), (side * 0.31, 1.34, -0.94), 0.020, 'accent')

    # Articulated flexing torsion bow arms (left +X, right -X)
    for bone, side in (('bow_arm_l', 1), ('bow_arm_r', -1)):
        with part.skinned(pk.rigid(**{bone: 1.0})):
            p0 = V(side * 0.28, 1.15, 0.92)
            p1 = V(side * 0.66, 1.15, 0.78)
            p2 = V(side * 0.98, 1.16, 0.50)
            part.prism(p0, p1, 0.052, 0.044, 5, 'primary', up=Y)
            part.prism(p1, p2, 0.044, 0.032, 5, 'primary', up=Y)
            part.prism(p2 - (p2 - p1).normalized() * 0.07, p2, 0.038, 0.034, 5, 'metal', up=Y)

    # Sliding trigger claw + heavy iron-headed ballista bolt
    with part.skinned(pk.rigid(bolt_slide=1.0)):
        _block(part, 0.0, -0.42, 1.18, 1.28, 0.14, 0.14, 'metal', ao=0.06)
        part.prism((0.0, 1.26, -0.44), (0.0, 1.26, 1.12), 0.026, 0.024, 5, 'primary', up=Y)
        part.prism((0.0, 1.26, 1.12), (0.0, 1.26, 1.36), 0.056, 0.005, 4, 'metal', up=Y, ao=0.10)
        for side in (-1, 1):
            part.box(V(side * 0.052, 1.27, -0.26), (0.070, 0.012, 0.16), 'accent', ao=0.08)

    return contract


def _ballista_rigged_clips(contract):
    def fire_pose(u, _t):
        if u < 0.25:
            pull = ease(u / 0.25)
            flex = 0.22 * pull
            slide_z = -0.32 * pull
        elif u < 0.42:
            snap = ease((u - 0.25) / 0.17)
            flex = 0.22 * (1.0 - snap) - 0.06 * math.sin(snap * math.pi)
            slide_z = -0.32 + 0.52 * snap
        else:
            rec = ease((u - 0.42) / 0.58)
            flex = 0.0
            slide_z = 0.20 * (1.0 - rec)
        return {
            'turret_pitch': {'rot': (-0.06 * math.sin(u * math.pi), 0.0, 0.0)},
            'bow_arm_l': {'rot': (0.0, flex, 0.0)},
            'bow_arm_r': {'rot': (0.0, -flex, 0.0)},
            'bolt_slide': {'pos': (0.0, 0.0, slide_z)},
        }

    return [
        sample_prop_clip(contract, 'Idle', 2.4, 16, lambda u, _t: {
            'turret_yaw': {'rot': (0.0, 0.14 * math.sin(u * math.tau), 0.0)},
            'turret_pitch': {'rot': (-0.04 + 0.03 * math.sin(u * math.tau), 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Fire', 1.4, 24, fire_pose),
        sample_prop_clip(contract, 'Drive', 1.2, 20, lambda u, _t: {
            'wheel_fl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_fr': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rr': {'rot': (u * math.tau, 0.0, 0.0)},
        }),
    ]


# ==========================================================================
# 2. ARTICULATED COUNTERWEIGHT TREBUCHET (`prop_siege_trebuchet_rigged`)
# ==========================================================================

def prop_siege_trebuchet_rigged(part):
    """Articulated counterweight trebuchet with rotating throw_arm, hinged counterweight hopper & windlass drum."""
    pivot_y = 3.56
    contract = make_contract(
        ['root', 'frame', 'throw_arm', 'counterweight', 'windlass_drum'],
        {
            'root': None,
            'frame': 'root',
            'throw_arm': 'frame',
            'counterweight': 'throw_arm',
            'windlass_drum': 'frame',
        },
        {
            'root': [0.0, 0.0, 0.0],
            'frame': [0.0, 0.0, 0.0],
            'throw_arm': [0.0, pivot_y, 0.0],
            'counterweight': [0.0, 4.46, 1.08],
            'windlass_drum': [0.0, 0.64, -2.55],
        },
    )

    with part.skinned(pk.rigid(frame=1.0)):
        for x in (-0.74, 0.74):
            _block(part, x, -0.35, 0.0, 0.24, 0.24, 5.80, 'secondary', cap_start=False)
            _block(part, x, 0.0, 0.24, 3.60, 0.20, 0.20, 'primary', cap_start=False)
            for z in (-1.50, 1.50):
                _beam(part, (x, 0.24, z), (x, 3.45, 0.0), 0.082, 'primary')
                _block(part, x, z, 0.22, 0.40, 0.28, 0.28, 'metal')
            for z in (-2.20, 2.10):
                _beam(part, (x, 0.24, z), (x, 1.65, z * 0.45), 0.056, 'secondary')
            part.prism((x, 1.45, -1.00), (x, 1.45, 1.00), 0.052, 0.052, 4, 'secondary', up=Y)
            _block(part, x, 0.0, 3.42, 3.68, 0.28, 0.40, 'metal', ao=0.06)
        for z in (-2.25, -1.00, 0.0, 1.15, 2.20):
            _block(part, 0.0, z, 0.16, 0.34, 1.70, 0.20, 'primary', cap_start=False)
        for x in (-0.28, 0.28):
            _block(part, x, -1.70, 0.24, 0.44, 0.08, 2.40, 'secondary')
        part.prism((-0.88, pivot_y, 0.0), (0.88, pivot_y, 0.0), 0.10, 0.10, 6, 'metal', up=Y)

    # Throwing beam pivoted at [0, 3.56, 0], cocked back toward -Z, counterweight at +Z
    with part.skinned(pk.rigid(throw_arm=1.0)):
        short = V(0.0, 4.46, 1.08)
        long_end = V(0.0, 0.72, -3.28)
        part.prism(short, long_end, 0.135, 0.064, 5, 'primary', up=Y)
        for f in (0.14, 0.32, 0.52, 0.72):
            q = short.lerp(long_end, f)
            part.prism(q, q + (long_end - short).normalized() * 0.12, 0.155 - 0.045 * f, 0.155 - 0.045 * f, 5, 'metal', up=Y)
        # Sling pouch + boulder cradled at long end
        part.prism(long_end, V(0.0, 0.44, -3.76), 0.018, 0.018, 4, 'skin', up=Y)
        _block(part, 0.0, -3.82, 0.36, 0.46, 0.34, 0.30, 'secondary')
        part.lathe([(0.13, 0.46), (0.17, 0.58), (0.09, 0.70)], 6, 'skin', center=(0.0, 0.0, -3.82), cap_start=True, cap_end=True, ao=0.06)

    # Hinged stone-ballasted counterweight hopper staying vertical under gravity
    with part.skinned(pk.rigid(counterweight=1.0)):
        for side in (-1, 1):
            _beam(part, (side * 0.18, 4.46, 1.08), (side * 0.40, 4.02, 1.08), 0.036, 'metal')
        _block(part, 0.0, 1.08, 3.16, 4.02, 1.06, 0.94, 'primary', bevel=0.02, ao=-0.02)
        for y in (3.28, 3.60, 3.90):
            _block(part, 0.0, 1.08, y, y + 0.055, 1.12, 0.98, 'metal', ao=0.05)
        for dx, dz, s in ((-0.22, -0.14, 0.19), (0.20, 0.12, 0.18), (0.0, -0.16, 0.16), (-0.16, 0.18, 0.16)):
            part.lathe([(s, 4.00), (s * 0.76, 4.00 + s * 0.8)], 5, 'skin', center=(dx, 0, 1.08 + dz),
                       tip_end=V(dx, 4.00 + s * 1.35, 1.08 + dz), ao=0.05)

    # Rotating twin-wheel windlass winch drum
    with part.skinned(pk.rigid(windlass_drum=1.0)):
        part.prism((-0.90, 0.64, -2.55), (0.90, 0.64, -2.55), 0.095, 0.095, 6, 'primary', up=Y)
        for x in (-0.84, 0.84):
            _spoked_wheel(part, x, 0.64, -2.55, 0.36, 0.08, spokes=6, n=8)

    return contract


def _trebuchet_rigged_clips(contract):
    def fire_pose(u, _t):
        if u < 0.38:
            ang = 2.05 * ease(u / 0.38)
        elif u < 0.56:
            # Slight overshoot follow-through at top of launch arc
            ang = 2.05 + 0.14 * math.sin(((u - 0.38) / 0.18) * math.pi)
        else:
            ang = 2.05 * (1.0 - ease((u - 0.56) / 0.44))
        return {
            'throw_arm': {'rot': (ang, 0.0, 0.0)},
            'counterweight': {'rot': (-ang, 0.0, 0.0)},
            'windlass_drum': {'rot': (-u * math.tau * 2.0, 0.0, 0.0)},
        }

    return [
        sample_prop_clip(contract, 'Idle', 2.4, 16, lambda u, _t: {
            'throw_arm': {'rot': (0.03 * math.sin(u * math.tau), 0.0, 0.0)},
            'counterweight': {'rot': (-0.05 * math.sin(u * math.tau), 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Fire', 2.2, 24, fire_pose),
    ]


# ==========================================================================
# 3. ARTICULATED COVERED BATTERING RAM (`prop_siege_ram_rigged`)
# ==========================================================================

def prop_siege_ram_rigged(part):
    """Articulated covered medieval battering ram with rolling wheels & swinging horned ram_beam."""
    contract = make_contract(
        ['root', 'chassis', 'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr', 'ram_beam'],
        {
            'root': None,
            'chassis': 'root',
            'wheel_fl': 'chassis',
            'wheel_fr': 'chassis',
            'wheel_rl': 'chassis',
            'wheel_rr': 'chassis',
            'ram_beam': 'chassis',
        },
        {
            'root': [0.0, 0.0, 0.0],
            'chassis': [0.0, 0.42, 0.0],
            'wheel_fl': [1.06, 0.36, 1.18],
            'wheel_fr': [-1.06, 0.36, 1.18],
            'wheel_rl': [1.06, 0.36, -1.18],
            'wheel_rr': [-1.06, 0.36, -1.18],
            'ram_beam': [0.0, 2.58, 0.0],
        },
    )

    with part.skinned(pk.rigid(chassis=1.0)):
        for x in (-0.94, 0.94):
            _block(part, x, 0.0, 0.38, 0.56, 0.20, 3.60, 'secondary', cap_start=False)
            for z in (-1.62, 0.0, 1.62):
                _block(part, x, z, 0.56, 1.82, 0.16, 0.16, 'primary', cap_start=False)
                _block(part, x, z, 0.54, 0.68, 0.22, 0.22, 'metal')
            for z0, z1 in ((-1.58, -0.08), (-0.08, -1.58), (1.58, 0.08), (0.08, 1.58)):
                _beam(part, (x, 0.60, z0), (x, 1.76, z1), 0.044, 'secondary')
            _block(part, x, 0.0, 0.62, 1.06, 0.22, 3.44, 'primary', ao=-0.03)
            _block(part, x, 0.0, 1.76, 1.92, 0.22, 3.64, 'primary')
        for z in (-1.62, 0.0, 1.62):
            _block(part, 0.0, z, 0.38, 0.52, 1.88, 0.16, 'secondary')
            _block(part, 0.0, z, 1.78, 1.92, 1.92, 0.16, 'secondary')
            for side in (-1, 1):
                _beam(part, (side * 0.90, 1.86, z), (0.0, 2.66, z), 0.052, 'secondary')
        for z in (-1.18, 1.18):
            part.prism((-1.14, 0.36, z), (1.14, 0.36, z), 0.052, 0.052, 6, 'metal', up=Y)
        part.prism((0.0, 2.64, -1.72), (0.0, 2.64, 1.72), 0.082, 0.082, 5, 'secondary', up=Y)
        # Pitched planked timber shield roof
        slope_ang = math.atan2(0.88, 1.20)
        slope_len = math.hypot(1.20, 0.88)
        for side in (-1, 1):
            with part.placed(Matrix.Translation(V(side * 0.62, 2.28, 0.0)) @ Matrix.Rotation(-side * slope_ang, 4, 'Z')):
                part.box(V(0, 0, 0), (slope_len + 0.12, 0.09, 3.76), 'primary', bevel=0.015, ao=0.02)
                for zs in (-1.24, 0.0, 1.24):
                    part.box(V(0, 0.055, zs), (slope_len + 0.14, 0.035, 0.10), 'metal', ao=0.06)

    for bone, wx, wz in (
        ('wheel_fl', 1.06, 1.18),
        ('wheel_fr', -1.06, 1.18),
        ('wheel_rl', 1.06, -1.18),
        ('wheel_rr', -1.06, -1.18),
    ):
        with part.skinned(pk.rigid(**{bone: 1.0})):
            _spoked_wheel(part, wx, 0.36, wz, 0.36, 0.12, spokes=6, n=8)

    # Suspended horned iron-clad battering ram log pointing +Z (forward breach!)
    with part.skinned(pk.rigid(ram_beam=1.0)):
        part.prism((0.0, 1.12, -1.75), (0.0, 1.12, 2.02), 0.17, 0.16, 7, 'primary', up=Y)
        part.prism((0.0, 1.12, 1.88), (0.0, 1.12, 2.20), 0.21, 0.22, 7, 'metal', up=Y)
        part.prism((0.0, 1.12, 2.20), (0.0, 1.12, 2.54), 0.21, 0.10, 7, 'metal', up=Y, cap_start=False, ao=0.08)
        for side in (-1, 1):
            part.prism(V(side * 0.14, 1.22, 2.18), V(side * 0.28, 1.32, 2.04), 0.040, 0.030, 5, 'metal', up=Y)
            part.prism(V(side * 0.28, 1.32, 2.04), V(side * 0.24, 1.12, 1.94), 0.030, 0.016, 5, 'metal', up=Y)
        for z in (-1.20, -0.45, 0.30, 1.05):
            part.prism((0.0, 1.12, z - 0.05), (0.0, 1.12, z + 0.05), 0.19, 0.19, 7, 'metal', up=Y)
        for z in (-1.15, 0.0, 1.15):
            for side in (-1, 1):
                part.prism((side * 0.16, 2.58, z), (side * 0.08, 1.28, z), 0.020, 0.020, 4, 'skin', up=X)

    return contract


def _ram_rigged_clips(contract):
    def strike_pose(u, _t):
        if u < 0.42:
            swing = -0.34 * ease(u / 0.42)
        elif u < 0.62:
            swing = -0.34 + 0.64 * ease((u - 0.42) / 0.20)
        else:
            swing = 0.30 * (1.0 - ease((u - 0.62) / 0.38))
        return {
            'ram_beam': {'rot': (-swing, 0.0, 0.0)},
        }

    return [
        sample_prop_clip(contract, 'Idle', 2.2, 16, lambda u, _t: {
            'ram_beam': {'rot': (0.04 * math.sin(u * math.tau), 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Fire', 1.6, 24, strike_pose),
        sample_prop_clip(contract, 'Drive', 1.4, 20, lambda u, _t: {
            'wheel_fl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_fr': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rr': {'rot': (u * math.tau, 0.0, 0.0)},
            'ram_beam': {'rot': (0.06 * math.sin(u * math.tau), 0.0, 0.0)},
        }),
    ]


# ==========================================================================
# 4. ARTICULATED TRANSPORT WAGON (`prop_wagon_rigged`)
# ==========================================================================

def prop_wagon_rigged(part):
    """Articulated medieval covered supply/troop wagon with 4 rolling spoked wheels & hinged tailgate."""
    contract = make_contract(
        ['root', 'chassis', 'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr', 'tailgate'],
        {
            'root': None,
            'chassis': 'root',
            'wheel_fl': 'chassis',
            'wheel_fr': 'chassis',
            'wheel_rl': 'chassis',
            'wheel_rr': 'chassis',
            'tailgate': 'chassis',
        },
        {
            'root': [0.0, 0.0, 0.0],
            'chassis': [0.0, 0.56, 0.0],
            'wheel_fl': [0.76, 0.42, 0.78],
            'wheel_fr': [-0.76, 0.42, 0.78],
            'wheel_rl': [0.76, 0.42, -0.78],
            'wheel_rr': [-0.76, 0.42, -0.78],
            'tailgate': [0.0, 0.62, -1.16],
        },
    )

    with part.skinned(pk.rigid(chassis=1.0)):
        # Heavy planked wagon bed (1.36 m wide x 2.32 m long, room for seated troops/crates)
        _block(part, 0.0, 0.0, 0.50, 0.64, 1.36, 2.32, 'secondary', bevel=0.014)
        for side in (-1, 1):
            _block(part, side * 0.65, 0.0, 0.64, 1.06, 0.08, 2.32, 'primary', bevel=0.01, ao=0.02)
            # Front pull shafts pointing +Z
            part.prism((side * 0.46, 0.56, 1.08), (side * 0.42, 0.84, 2.26), 0.048, 0.036, 4, 'primary')
        # Front headboard & driver bench
        _block(part, 0.0, 1.12, 0.64, 1.14, 1.34, 0.08, 'primary', bevel=0.01)
        _block(part, 0.0, 0.88, 1.06, 1.14, 1.40, 0.38, 'primary', bevel=0.01, ao=0.04)
        for z in (-0.78, 0.78):
            part.prism((-0.82, 0.42, z), (0.82, 0.42, z), 0.052, 0.052, 6, 'metal', up=Y)
        # Arched ribbed canvas canopy tilt (two_sided=True so interior stays solid!)
        arch = [(-0.70, 1.06), (-0.66, 1.78), (-0.42, 2.12), (0.0, 2.24), (0.42, 2.12), (0.66, 1.78), (0.70, 1.06)]
        bows = [(-1.12, 0.96), (-0.42, 1.00), (0.28, 0.94), (0.76, 0.98)]
        cloth = [
            [V(x * full, 1.06 + (y - 1.06) * full, z) for x, y in arch]
            for z, full in bows
        ]
        part.loft(cloth, 'skin', closed=False, two_sided=True, thickness=0.008, inner_ao=-0.20, band_ao=[-0.06, 0.02, -0.06])
        # External leather hoop straps over canopy ribs
        for row in (1, 2):
            for side in (-1, 1):
                z = bows[row][0]
                part.box(V(side * 0.70, 1.06, z), (0.04, 0.24, 0.06), 'secondary')

    for bone, wx, wz in (
        ('wheel_fl', 0.76, 0.78),
        ('wheel_fr', -0.76, 0.78),
        ('wheel_rl', 0.76, -0.78),
        ('wheel_rr', -0.76, -0.78),
    ):
        with part.skinned(pk.rigid(**{bone: 1.0})):
            _spoked_wheel(part, wx, 0.42, wz, 0.42, 0.11, spokes=6, n=8)

    # Hinged iron-strapped rear tailgate at z = -1.16
    with part.skinned(pk.rigid(tailgate=1.0)):
        _block(part, 0.0, -1.16, 0.62, 1.06, 1.32, 0.08, 'primary', bevel=0.01, ao=0.02)
        for sx in (-0.46, 0.46):
            _block(part, sx, -1.18, 0.60, 1.04, 0.08, 0.05, 'metal', ao=0.06)

    return contract


def _wagon_rigged_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 2.0, 12, lambda u, _t: {
            'chassis': {'pos': (0.0, 0.012 * math.sin(u * math.tau), 0.0)},
        }),
        sample_prop_clip(contract, 'Drive', 1.2, 20, lambda u, _t: {
            'chassis': {'pos': (0.0, 0.022 * abs(math.sin(u * math.tau * 2.0)), 0.0)},
            'wheel_fl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_fr': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rr': {'rot': (u * math.tau, 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Open', 1.1, 20, lambda u, _t: {
            'tailgate': {'rot': (-1.45 * ease(u), 0.0, 0.0)},
        }),
    ]


# ==========================================================================
# 5. ARTICULATED ROLLING SIEGE TOWER (`prop_siege_tower_rigged`)
# ==========================================================================

def prop_siege_tower_rigged(part):
    """Articulated rolling assault siege tower (hero ~7.6 m) with 4 rolling wheels, hinged boarding_ramp & banner_flag."""
    deck_y = 6.00
    ramp_y = 4.55
    low, high = 1.24, 0.98
    contract = make_contract(
        ['root', 'chassis', 'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr', 'boarding_ramp', 'banner_flag'],
        {
            'root': None,
            'chassis': 'root',
            'wheel_fl': 'chassis',
            'wheel_fr': 'chassis',
            'wheel_rl': 'chassis',
            'wheel_rr': 'chassis',
            'boarding_ramp': 'chassis',
            'banner_flag': 'chassis',
        },
        {
            'root': [0.0, 0.0, 0.0],
            'chassis': [0.0, 0.50, 0.0],
            'wheel_fl': [1.48, 0.46, 1.02],
            'wheel_fr': [-1.48, 0.46, 1.02],
            'wheel_rl': [1.48, 0.46, -1.02],
            'wheel_rr': [-1.48, 0.46, -1.02],
            'boarding_ramp': [0.0, ramp_y, 1.12],
            'banner_flag': [0.92, deck_y + 1.80, -0.92],
        },
    )

    with part.skinned(pk.rigid(chassis=1.0)):
        # Heavy wheeled assault chassis
        for side in (-1, 1):
            _block(part, 0.0, side * 1.02, 0.34, 0.58, 2.92, 0.28, 'secondary', cap_start=False)
            _block(part, side * 1.06, 0.0, 0.30, 0.56, 0.26, 2.66, 'secondary', cap_start=False)
            part.prism((-1.54, 0.46, side * 1.02), (1.54, 0.46, side * 1.02), 0.07, 0.07, 6, 'metal', up=Y)
        # Tapered multi-tier timber belfry tower hull
        tiers = (
            (0.56, 2.38, low, low - 0.08, 'primary'),
            (2.38, 4.20, low - 0.08, low - 0.16, 'skin'),
            (4.20, deck_y, low - 0.16, high, 'primary'),
        )
        for y0, y1, r0, r1, reg in tiers:
            ring_a = [V(sx * r0, y0, sz * r0) for sx, sz in ((1, -1), (1, 1), (-1, 1), (-1, -1))]
            ring_b = [V(sx * r1, y1, sz * r1) for sx, sz in ((1, -1), (1, 1), (-1, 1), (-1, -1))]
            part.loft([ring_a, ring_b], reg, ao=0.0)
        # Storey ledgers & iron corner straps
        for y, r in ((2.38, low - 0.08), (4.20, low - 0.16), (deck_y - 0.06, high + 0.04)):
            _block(part, 0.0, 0.0, y - 0.14, y + 0.04, 2 * r + 0.18, 2 * r + 0.18, 'secondary', ao=0.02)
            for sx in (-1, 1):
                for sz in (-1, 1):
                    _block(part, sx * (r + 0.06), sz * (r + 0.06), y - 0.16, y + 0.06, 0.22, 0.22, 'metal')
        # Four heavy corner posts running up to fighting deck parapet
        for sx in (-1, 1):
            for sz in (-1, 1):
                _beam(part, (sx * (low + 0.05), 0.34, sz * (low + 0.05)),
                      (sx * (high + 0.06), deck_y + 0.88, sz * (high + 0.06)), 0.09, 'secondary')
        # Arrow-slit embrasures on flanks & rear
        for face in (1, 2, 3):
            with part.placed(Matrix.Rotation(face * math.pi * 0.5, 4, 'Y')):
                for y, r in ((3.10, low - 0.12), (4.95, low - 0.20)):
                    _block(part, 0.0, r + 0.03, y, y + 0.60, 0.22, 0.06, 'secondary')
                    _block(part, 0.0, r + 0.06, y + 0.04, y + 0.56, 0.10, 0.03, 'eye', ao=0.14)
        # Top fighting deck & crenellated timber hoarding
        _block(part, 0.0, 0.0, deck_y - 0.06, deck_y + 0.08, 2 * high + 0.34, 2 * high + 0.34, 'primary')
        for face in range(4):
            with part.placed(Matrix.Rotation(face * math.pi * 0.5, 4, 'Y')):
                for x in (-0.62, 0.62):
                    _block(part, x, high + 0.10, deck_y + 0.08, deck_y + 0.90, 0.48, 0.12, 'primary', ao=0.04)
                _block(part, 0.0, high + 0.10, deck_y + 0.08, deck_y + 0.42, 0.76, 0.12, 'secondary')
        # Upper boarding-ramp winch drum & flagpole
        part.prism((-0.68, deck_y + 0.68, high + 0.08), (0.68, deck_y + 0.68, high + 0.08), 0.065, 0.065, 6, 'metal', up=Y)
        part.prism((0.92, deck_y + 0.82, -0.92), (0.92, deck_y + 2.08, -0.92), 0.032, 0.026, 4, 'secondary', up=Z)

    for bone, wx, wz in (
        ('wheel_fl', 1.48, 1.02),
        ('wheel_fr', -1.48, 1.02),
        ('wheel_rl', 1.48, -1.02),
        ('wheel_rr', -1.48, -1.02),
    ):
        with part.skinned(pk.rigid(**{bone: 1.0})):
            _spoked_wheel(part, wx, 0.46, wz, 0.46, 0.16, spokes=6, n=8)

    # Hinged assault boarding ramp on +Z face (pivots down from upright to horizontal bridge!)
    with part.skinned(pk.rigid(boarding_ramp=1.0)):
        _block(part, 0.0, 1.18, ramp_y, ramp_y + 2.18, 1.24, 0.10, 'primary', bevel=0.012, ao=0.02)
        for cy in (ramp_y + 0.34, ramp_y + 0.96, ramp_y + 1.58):
            _block(part, 0.0, 1.24, cy, cy + 0.09, 1.26, 0.045, 'secondary', ao=0.04)
        for sx in (-0.48, 0.48):
            _block(part, sx, 1.18, ramp_y - 0.02, ramp_y + 0.28, 0.12, 0.16, 'metal', ao=0.06)
            _block(part, sx, 1.18, ramp_y + 1.96, ramp_y + 2.16, 0.12, 0.14, 'metal', ao=0.06)

    # Fluttering war banner flag at tower summit
    with part.skinned(pk.rigid(banner_flag=1.0)):
        _block(part, 1.26, -0.92, deck_y + 1.58, deck_y + 2.02, 0.68, 0.03, 'accent', ao=0.10)

    return contract


def _siege_tower_rigged_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 2.0, 16, lambda u, _t: {
            'banner_flag': {'rot': (0.0, 0.22 * math.sin(u * math.tau), 0.0)},
        }),
        sample_prop_clip(contract, 'Open', 1.5, 24, lambda u, _t: {
            'boarding_ramp': {'rot': (1.52 * ease(u), 0.0, 0.0)},
            'banner_flag': {'rot': (0.0, 0.20 * math.sin(u * math.tau), 0.0)},
        }),
        sample_prop_clip(contract, 'Drive', 1.6, 20, lambda u, _t: {
            'wheel_fl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_fr': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rr': {'rot': (u * math.tau, 0.0, 0.0)},
            'banner_flag': {'rot': (0.0, 0.28 * math.sin(u * math.tau * 2.0), 0.0)},
        }),
    ]


MEDIEVAL_SIEGE_RIGGED = [
    (prop_siege_ballista_rigged, _ballista_rigged_clips, 'Articulated Wheeled Ballista'),
    (prop_siege_trebuchet_rigged, _trebuchet_rigged_clips, 'Articulated Counterweight Trebuchet'),
    (prop_siege_ram_rigged, _ram_rigged_clips, 'Articulated Covered Battering Ram'),
    (prop_wagon_rigged, _wagon_rigged_clips, 'Articulated Supply Wagon'),
    (prop_siege_tower_rigged, _siege_tower_rigged_clips, 'Articulated Rolling Siege Tower'),
]
