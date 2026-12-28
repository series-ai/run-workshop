"""5 Articulated/Rigged Medieval Siege Engines & Vehicles (`run-chisel-medieval`).

Preserves all existing static prop IDs completely untouched while exporting
mechanically exact bone-articulated variants matching existing Chisel proportions
and 1.80 m human scale:
  - prop_siege_ballista_rigged  (turret_yaw, turret_pitch, bow_arm_l/r, bolt_slide, projectile, wheel_fl/fr/rl/rr)
  - prop_siege_trebuchet_rigged (frame, throw_arm, counterweight, sling_pouch, projectile, windlass_drum)
  - prop_siege_ram_rigged       (chassis, wheel_fl/fr/rl/rr, ram_beam, sling_front, sling_mid, sling_rear)
  - prop_wagon_rigged           (chassis, tailgate; wheels parented directly to root so hubs stay grounded)
  - prop_siege_tower_rigged     (chassis, boarding_ramp at walkable deck opening, banner_flag; wheels on root)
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
    """High-contrast iron-rimmed spoked siege wheel (open wheel center, contrasting bright oak spokes)."""
    def hoop(r, xx):
        return [V(xx, y + r * math.cos(k * math.tau / n), z + r * math.sin(k * math.tau / n)) for k in range(n)]

    r_tire = radius
    r_wood = radius * 0.91
    r_in = radius * 0.72
    rim = [
        hoop(r_in, x - width * 0.5),
        hoop(r_wood, x - width * 0.5),
        hoop(r_tire, x - width * 0.45),
        hoop(r_tire, x + width * 0.45),
        hoop(r_wood, x + width * 0.5),
        hoop(r_in, x + width * 0.5),
    ]
    p.loft(
        rim + [rim[0]], 'secondary',
        band_regions=['secondary', 'metal', 'metal', 'metal', 'secondary', 'secondary'],
        band_ao=[-0.04, 0.06, 0.08, 0.06, -0.04, -0.10],
    )
    # High-contrast warm oak spokes (`primary`) clearly readable against dark inner felloe at mobile scale
    pairs = max(2, spokes // 2)
    spoke_r = max(0.026, radius * 0.075)
    for k in range(pairs):
        a = k * math.pi / pairs + math.pi / spokes
        d = V(0, math.cos(a), math.sin(a)) * (r_in + 0.014)
        p.prism(V(x, y, z) - d, V(x, y, z) + d, spoke_r, spoke_r, 4, 'primary', up=X,
                cap_start=False, cap_end=False, ao=0.08)
    p.prism((x - width * 0.60, y, z), (x + width * 0.60, y, z), radius * 0.24, radius * 0.24, 6, 'metal', up=Y, ao=0.06)


# ==========================================================================
# 1. ARTICULATED WHEELED BALLISTA (`prop_siege_ballista_rigged`)
# ==========================================================================

def prop_siege_ballista_rigged(part):
    """Articulated wheeled torsion ballista with separated bow arms, sliding claw & launching projectile bone."""
    contract = make_contract(
        [
            'root', 'chassis',
            'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr',
            'turret_yaw', 'turret_pitch',
            'bow_arm_l', 'bow_arm_r', 'bolt_slide', 'projectile',
        ],
        {
            'root': None,
            'chassis': 'root',
            'wheel_fl': 'root',
            'wheel_fr': 'root',
            'wheel_rl': 'root',
            'wheel_rr': 'root',
            'turret_yaw': 'chassis',
            'turret_pitch': 'turret_yaw',
            'bow_arm_l': 'turret_pitch',
            'bow_arm_r': 'turret_pitch',
            'bolt_slide': 'turret_pitch',
            'projectile': 'turret_pitch',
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
            'bow_arm_l': [0.34, 1.16, 0.92],
            'bow_arm_r': [-0.34, 1.16, 0.92],
            'bolt_slide': [0.0, 1.24, -0.42],
            'projectile': [0.0, 1.27, 0.25],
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
        # Wider front torsion box frame cleanly separating the torsion arms from the stock in front view
        _block(part, 0.0, 0.92, 0.92, 1.02, 0.96, 0.28, 'secondary')
        _block(part, 0.0, 0.92, 1.32, 1.40, 0.96, 0.28, 'secondary')
        for sx in (-0.44, -0.20, 0.20, 0.44):
            _block(part, sx, 0.92, 0.94, 1.38, 0.055, 0.26, 'secondary')
        for side in (-1, 1):
            part.lathe([(0.072, 1.02), (0.078, 1.17), (0.072, 1.32)], 6, 'skin', center=(side * 0.32, 0, 0.92))
            part.lathe([(0.084, 1.38), (0.084, 1.44)], 6, 'metal', center=(side * 0.32, 0, 0.92), cap_end=True)
        # Rear winch ratchet drum & cranks at z = -0.82
        part.prism((-0.30, 1.12, -0.82), (0.30, 1.12, -0.82), 0.065, 0.065, 6, 'metal', up=Y)
        for side in (-1, 1):
            _beam(part, (side * 0.31, 1.12, -0.82), (side * 0.31, 1.34, -0.94), 0.020, 'accent')

    # Wide-swept articulated torsion bow arms clearly distinct from stock in front view
    for bone, side in (('bow_arm_l', 1), ('bow_arm_r', -1)):
        with part.skinned(pk.rigid(**{bone: 1.0})):
            p0 = V(side * 0.34, 1.16, 0.92)
            p1 = V(side * 0.78, 1.20, 0.78)
            p2 = V(side * 1.14, 1.24, 0.46)
            part.prism(p0, p1, 0.054, 0.044, 5, 'primary', up=Y, ao=0.04)
            part.prism(p1, p2, 0.044, 0.032, 5, 'primary', up=Y, ao=0.06)
            part.prism(p2 - (p2 - p1).normalized() * 0.08, p2, 0.040, 0.036, 5, 'metal', up=Y, ao=0.08)

    # Sliding trigger claw + bowstring block (separate from projectile!)
    with part.skinned(pk.rigid(bolt_slide=1.0)):
        _block(part, 0.0, -0.42, 1.18, 1.28, 0.16, 0.16, 'metal', ao=0.06)
        _block(part, 0.0, -0.34, 1.22, 1.26, 0.34, 0.03, 'skin', ao=0.04)

    # Dedicated launchable heavy iron-headed ballista bolt bone (releases cleanly at muzzle!)
    with part.skinned(pk.rigid(projectile=1.0)):
        part.prism((0.0, 1.27, -0.40), (0.0, 1.27, 1.12), 0.026, 0.024, 5, 'primary', up=Y, cap_start=True)
        part.prism((0.0, 1.27, 1.12), (0.0, 1.27, 1.38), 0.058, 0.005, 4, 'metal', up=Y, ao=0.10)
        for side in (-1, 1):
            part.box(V(side * 0.052, 1.28, -0.24), (0.072, 0.012, 0.16), 'accent', ao=0.08)

    return contract


def _ballista_rigged_clips(contract):
    def fire_pose(u, _t):
        if u < 0.28:
            # Anticipation: winch draws claw & bolt back together, flexing torsion arms
            pull = ease(u / 0.28)
            flex = 0.24 * pull
            slide_z = -0.34 * pull
            proj_z = -0.34 * pull
            proj_scale = 1.0
        elif u < 0.44:
            # Release: bow arms snap forward, claw stops at front, bolt launches cleanly out of muzzle!
            snap = ease((u - 0.28) / 0.16)
            flex = 0.24 * (1.0 - snap) - 0.06 * math.sin(snap * math.pi)
            slide_z = -0.34 + 0.56 * snap
            if snap < 0.72:
                proj_z = -0.34 + 2.15 * (snap / 0.72)
                proj_scale = 1.0
            else:
                proj_z = 1.81
                proj_scale = 0.001
        elif u < 0.86:
            # Recovery: claw returns empty while launched projectile stays hidden (handed off to world!)
            rec = ease((u - 0.44) / 0.42)
            flex = 0.0
            slide_z = 0.22 * (1.0 - rec)
            proj_z = 0.0
            proj_scale = 0.001
        else:
            # Reload: fresh bolt snaps onto rest track
            rel = ease((u - 0.86) / 0.14)
            flex = 0.0
            slide_z = 0.0
            proj_z = 0.0
            proj_scale = 0.001 + 0.999 * rel
        return {
            'turret_pitch': {'rot': (-0.06 * math.sin(u * math.pi), 0.0, 0.0)},
            'bow_arm_l': {'rot': (0.0, flex, 0.0)},
            'bow_arm_r': {'rot': (0.0, -flex, 0.0)},
            'bolt_slide': {'pos': (0.0, 0.0, slide_z)},
            'projectile': {'pos': (0.0, 0.0, proj_z), 'scale': (proj_scale, proj_scale, proj_scale)},
        }

    return [
        sample_prop_clip(contract, 'Idle', 2.4, 16, lambda u, _t: {
            'turret_yaw': {'rot': (0.0, 0.14 * math.sin(u * math.tau), 0.0)},
            'turret_pitch': {'rot': (-0.04 + 0.03 * math.sin(u * math.tau), 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Fire', 1.5, 28, fire_pose),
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
    """Articulated counterweight trebuchet with independent whipping sling_pouch & releasing projectile."""
    pivot_y = 3.56
    arm_tip = [0.0, 0.72, -3.28]
    pouch_center = [0.0, 0.56, -3.96]
    contract = make_contract(
        ['root', 'frame', 'throw_arm', 'counterweight', 'sling_pouch', 'projectile', 'windlass_drum'],
        {
            'root': None,
            'frame': 'root',
            'throw_arm': 'frame',
            'counterweight': 'throw_arm',
            'sling_pouch': 'throw_arm',
            'projectile': 'sling_pouch',
            'windlass_drum': 'frame',
        },
        {
            'root': [0.0, 0.0, 0.0],
            'frame': [0.0, 0.0, 0.0],
            'throw_arm': [0.0, pivot_y, 0.0],
            'counterweight': [0.0, 4.46, 1.08],
            'sling_pouch': arm_tip,
            'projectile': pouch_center,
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

    # Throwing beam pivoted at [0, 3.56, 0]
    with part.skinned(pk.rigid(throw_arm=1.0)):
        short = V(0.0, 4.46, 1.08)
        long_end = V(*arm_tip)
        part.prism(short, long_end, 0.135, 0.064, 5, 'primary', up=Y)
        for f in (0.14, 0.32, 0.52, 0.72):
            q = short.lerp(long_end, f)
            part.prism(q, q + (long_end - short).normalized() * 0.12,
                       0.155 - 0.045 * f, 0.155 - 0.045 * f, 5, 'metal', up=Y)
        # Release iron finger pin at arm tip
        part.prism(long_end, long_end + V(0.0, 0.06, -0.14), 0.022, 0.012, 4, 'metal', up=Y)

    # Independent whipping twin-cord leather sling pouch (articulated silhouette!)
    with part.skinned(pk.rigid(sling_pouch=1.0)):
        for side in (-1, 1):
            part.prism(V(0.0, 0.72, -3.28), V(side * 0.20, 0.48, -3.96), 0.018, 0.016, 4, 'skin', up=Y)
        # Cupped dark leather sling cradle clearly readable in silhouette
        _block(part, 0.0, -3.96, 0.36, 0.46, 0.42, 0.36, 'secondary', bevel=0.015, ao=-0.04)
        for side in (-1, 1):
            _block(part, side * 0.20, -3.96, 0.44, 0.58, 0.06, 0.32, 'secondary', ao=0.02)

    # Independent releasable quarry boulder projectile (scales to 0 at release apex!)
    with part.skinned(pk.rigid(projectile=1.0)):
        part.lathe(
            [(0.14, 0.44), (0.21, 0.56), (0.18, 0.68), (0.09, 0.76)],
            6, 'skin', center=(0.0, 0.0, -3.96), cap_start=True, cap_end=True, ao=0.08,
        )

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

    with part.skinned(pk.rigid(windlass_drum=1.0)):
        part.prism((-0.90, 0.64, -2.55), (0.90, 0.64, -2.55), 0.095, 0.095, 6, 'primary', up=Y)
        for x in (-0.84, 0.84):
            _spoked_wheel(part, x, 0.64, -2.55, 0.36, 0.08, spokes=6, n=8)

    return contract


def _trebuchet_rigged_clips(contract):
    def fire_pose(u, _t):
        if u < 0.14:
            # Cocked anticipation pull down before trigger pin release
            p = ease(u / 0.14)
            ang = -0.08 * p
            sling_ang = -0.25 * p
            proj_scale = 1.0
        elif u < 0.44:
            # Explosive counterweight drop + radial sling whip through apex release!
            k = ease((u - 0.14) / 0.30)
            ang = -0.08 + 2.18 * k
            sling_ang = -0.25 + 1.55 * k
            proj_scale = 1.0 if u < 0.41 else 0.001
        elif u < 0.60:
            # Overshoot follow-through with empty whipping sling pouch
            k = (u - 0.44) / 0.16
            ang = 2.10 + 0.12 * math.sin(k * math.pi)
            sling_ang = 1.30 - 0.85 * ease(k)
            proj_scale = 0.001
        else:
            # Windlass recovery lowering arm back to cocked rest + reload at end
            k = ease((u - 0.60) / 0.40)
            ang = 2.10 * (1.0 - k)
            sling_ang = 0.45 * (1.0 - k)
            proj_scale = 0.001 if u < 0.90 else (0.001 + 0.999 * ease((u - 0.90) / 0.10))
        return {
            'throw_arm': {'rot': (ang, 0.0, 0.0)},
            'counterweight': {'rot': (-ang, 0.0, 0.0)},
            'sling_pouch': {'rot': (sling_ang, 0.0, 0.0)},
            'projectile': {'scale': (proj_scale, proj_scale, proj_scale)},
            'windlass_drum': {'rot': (-u * math.tau * 2.0, 0.0, 0.0)},
        }

    return [
        sample_prop_clip(contract, 'Idle', 2.4, 16, lambda u, _t: {
            'throw_arm': {'rot': (0.03 * math.sin(u * math.tau), 0.0, 0.0)},
            'counterweight': {'rot': (-0.05 * math.sin(u * math.tau), 0.0, 0.0)},
            'sling_pouch': {'rot': (0.06 * math.sin(u * math.tau), 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Fire', 2.2, 28, fire_pose),
    ]


# ==========================================================================
# 3. ARTICULATED COVERED BATTERING RAM (`prop_siege_ram_rigged`)
# ==========================================================================

def prop_siege_ram_rigged(part):
    """Articulated covered battering ram with true parallelogram roof-anchored sling suspension & proud horned head."""
    anchor_y = 2.58
    beam_y = 1.12
    contract = make_contract(
        [
            'root', 'chassis',
            'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr',
            'ram_beam', 'sling_front', 'sling_mid', 'sling_rear',
        ],
        {
            'root': None,
            'chassis': 'root',
            'wheel_fl': 'root',
            'wheel_fr': 'root',
            'wheel_rl': 'root',
            'wheel_rr': 'root',
            'ram_beam': 'chassis',
            'sling_front': 'chassis',
            'sling_mid': 'chassis',
            'sling_rear': 'chassis',
        },
        {
            'root': [0.0, 0.0, 0.0],
            'chassis': [0.0, 0.42, 0.0],
            'wheel_fl': [1.06, 0.36, 1.18],
            'wheel_fr': [-1.06, 0.36, 1.18],
            'wheel_rl': [1.06, 0.36, -1.18],
            'wheel_rr': [-1.06, 0.36, -1.18],
            'ram_beam': [0.0, beam_y, 0.0],
            'sling_front': [0.0, anchor_y, 1.12],
            'sling_mid': [0.0, anchor_y, 0.0],
            'sling_rear': [0.0, anchor_y, -1.12],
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
        # Heavy ridge pole + iron anchor shackles at z = -1.12, 0.0, +1.12
        part.prism((0.0, 2.64, -1.72), (0.0, 2.64, 1.72), 0.082, 0.082, 5, 'secondary', up=Y)
        for z in (-1.12, 0.0, 1.12):
            _block(part, 0.0, z, 2.50, 2.68, 0.40, 0.14, 'metal', ao=0.08)
        # Pitched planked timber shield roof
        slope_ang = math.atan2(0.88, 1.20)
        slope_len = math.hypot(1.20, 0.88)
        for side in (-1, 1):
            with part.placed(Matrix.Translation(V(side * 0.62, 2.28, 0.0)) @ Matrix.Rotation(-side * slope_ang, 4, 'Z')):
                part.box(V(0, 0, 0), (slope_len + 0.12, 0.09, 3.66), 'primary', bevel=0.015, ao=0.02)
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

    # Suspended horned iron-clad battering ram log — proud ram head projecting boldly past front eaves!
    with part.skinned(pk.rigid(ram_beam=1.0)):
        part.prism((0.0, beam_y, -1.68), (0.0, beam_y, 2.15), 0.17, 0.16, 7, 'primary', up=Y)
        part.prism((0.0, beam_y, 2.02), (0.0, beam_y, 2.42), 0.22, 0.24, 7, 'metal', up=Y)
        part.prism((0.0, beam_y, 2.42), (0.0, beam_y, 2.82), 0.22, 0.11, 7, 'metal', up=Y, cap_start=False, ao=0.08)
        for side in (-1, 1):
            part.prism(V(side * 0.16, beam_y + 0.12, 2.38), V(side * 0.34, beam_y + 0.24, 2.20),
                       0.044, 0.032, 5, 'metal', up=Y, ao=0.08)
            part.prism(V(side * 0.34, beam_y + 0.24, 2.20), V(side * 0.28, beam_y + 0.02, 2.08),
                       0.032, 0.018, 5, 'metal', up=Y, ao=0.06)
        for z in (-1.12, 0.0, 1.12, 1.68):
            part.prism((0.0, beam_y, z - 0.06), (0.0, beam_y, z + 0.06), 0.195, 0.195, 7, 'metal', up=Y)

    # Three roof-anchored suspension sling pairs (upper ends bolted at anchor_y=2.58, lower ends track ram_beam!)
    for bone, z in (('sling_front', 1.12), ('sling_mid', 0.0), ('sling_rear', -1.12)):
        with part.skinned(pk.rigid(**{bone: 1.0})):
            for side in (-1, 1):
                part.prism((side * 0.16, anchor_y, z), (side * 0.11, beam_y + 0.14, z),
                           0.022, 0.022, 4, 'skin', up=X, ao=0.04)

    return contract


def _ram_rigged_clips(contract):
    # Exact four-bar parallelogram pendulum length from roof anchor (2.58) to strap lower collar (beam_y + 0.14 = 1.26)
    L = 2.58 - 1.26

    def swing_pose(theta):
        dy = L * (1.0 - math.cos(theta))
        dz = L * math.sin(theta)
        return {
            'ram_beam': {'pos': (0.0, dy, dz)},
            'sling_front': {'rot': (-theta, 0.0, 0.0)},
            'sling_mid': {'rot': (-theta, 0.0, 0.0)},
            'sling_rear': {'rot': (-theta, 0.0, 0.0)},
        }

    def strike_pose(u, _t):
        if u < 0.42:
            theta = -0.34 * ease(u / 0.42)
        elif u < 0.62:
            theta = -0.34 + 0.66 * ease((u - 0.42) / 0.20)
        else:
            theta = 0.32 * (1.0 - ease((u - 0.62) / 0.38))
        return swing_pose(theta)

    return [
        sample_prop_clip(contract, 'Idle', 2.2, 16, lambda u, _t: swing_pose(0.04 * math.sin(u * math.tau))),
        sample_prop_clip(contract, 'Fire', 1.6, 28, strike_pose),
        sample_prop_clip(contract, 'Drive', 1.4, 20, lambda u, _t: {
            **swing_pose(0.06 * math.sin(u * math.tau)),
            'wheel_fl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_fr': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rr': {'rot': (u * math.tau, 0.0, 0.0)},
        }),
    ]


# ==========================================================================
# 4. ARTICULATED TRANSPORT WAGON (`prop_wagon_rigged`)
# ==========================================================================

def prop_wagon_rigged(part):
    """Articulated covered wagon: wheels parented directly to root (stay glued to y=0), chassis & ribbed canopy bounce."""
    contract = make_contract(
        ['root', 'chassis', 'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr', 'tailgate'],
        {
            'root': None,
            'chassis': 'root',
            'wheel_fl': 'root',
            'wheel_fr': 'root',
            'wheel_rl': 'root',
            'wheel_rr': 'root',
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

    # Axles stay fixed to root alongside wheel hubs so wheels never lift off y=0 during chassis spring bounce!
    with part.skinned(pk.rigid(root=1.0)):
        for z in (-0.78, 0.78):
            part.prism((-0.82, 0.42, z), (0.82, 0.42, z), 0.052, 0.052, 6, 'metal', up=Y)

    with part.skinned(pk.rigid(chassis=1.0)):
        _block(part, 0.0, 0.0, 0.50, 0.64, 1.36, 2.32, 'secondary', bevel=0.014)
        for side in (-1, 1):
            _block(part, side * 0.65, 0.0, 0.64, 1.06, 0.08, 2.32, 'primary', bevel=0.01, ao=0.02)
            part.prism((side * 0.46, 0.56, 1.08), (side * 0.42, 0.84, 2.26), 0.048, 0.036, 4, 'primary')
        _block(part, 0.0, 1.12, 0.64, 1.14, 1.34, 0.08, 'primary', bevel=0.01)
        _block(part, 0.0, 0.88, 1.06, 1.14, 1.40, 0.38, 'primary', bevel=0.01, ao=0.04)
        # Arched ribbed canvas canopy tilt
        arch = [(-0.70, 1.06), (-0.66, 1.78), (-0.42, 2.12), (0.0, 2.24), (0.42, 2.12), (0.66, 1.78), (0.70, 1.06)]
        bows = [(-1.12, 0.96), (-0.42, 1.00), (0.28, 0.96), (0.76, 0.98)]
        cloth = [
            [V(x * full, 1.06 + (y - 1.06) * full, z) for x, y in arch]
            for z, full in bows
        ]
        part.loft(cloth, 'skin', closed=False, two_sided=True, thickness=0.008, inner_ao=-0.20, band_ao=[-0.06, 0.02, -0.06])
        # Two bold external curved timber/leather canopy hoop ribs over the tilt (clearly readable silhouette!)
        for row in (1, 2):
            z_rib, full = bows[row]
            rib_pts = [V(x * full * 1.03, 1.06 + (y - 1.06) * full * 1.03, z_rib) for x, y in arch]
            for k in range(len(rib_pts) - 1):
                part.prism(rib_pts[k], rib_pts[k + 1], 0.032, 0.032, 4, 'secondary', up=Z, ao=0.04)

    for bone, wx, wz in (
        ('wheel_fl', 0.76, 0.78),
        ('wheel_fr', -0.76, 0.78),
        ('wheel_rl', 0.76, -0.78),
        ('wheel_rr', -0.76, -0.78),
    ):
        with part.skinned(pk.rigid(**{bone: 1.0})):
            _spoked_wheel(part, wx, 0.42, wz, 0.42, 0.11, spokes=6, n=8)

    with part.skinned(pk.rigid(tailgate=1.0)):
        _block(part, 0.0, -1.16, 0.62, 1.06, 1.32, 0.08, 'primary', bevel=0.01, ao=0.02)
        for sx in (-0.46, 0.46):
            _block(part, sx, -1.18, 0.60, 1.04, 0.08, 0.05, 'metal', ao=0.06)

    return contract


def _wagon_rigged_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 2.0, 12, lambda u, _t: {
            'chassis': {'pos': (0.0, 0.010 * math.sin(u * math.tau), 0.0)},
        }),
        sample_prop_clip(contract, 'Drive', 1.2, 24, lambda u, _t: {
            'chassis': {'pos': (0.0, 0.020 * abs(math.sin(u * math.tau * 2.0)), 0.0)},
            'wheel_fl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_fr': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rr': {'rot': (u * math.tau, 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Open', 1.1, 20, lambda u, _t: {
            'tailgate': {'rot': (-1.52 * ease(u), 0.0, 0.0)},
        }),
    ]


# ==========================================================================
# 5. ARTICULATED ROLLING SIEGE TOWER (`prop_siege_tower_rigged`)
# ==========================================================================

def prop_siege_tower_rigged(part):
    """Articulated rolling assault siege tower (hero ~7.8 m) with walkable deck doorway, ramp at deck_y & ladder."""
    deck_y = 5.40
    ramp_y = deck_y + 0.04
    low, high = 1.24, 1.02
    contract = make_contract(
        ['root', 'chassis', 'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr', 'boarding_ramp', 'banner_flag'],
        {
            'root': None,
            'chassis': 'root',
            'wheel_fl': 'root',
            'wheel_fr': 'root',
            'wheel_rl': 'root',
            'wheel_rr': 'root',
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
            'boarding_ramp': [0.0, ramp_y, high + 0.08],
            'banner_flag': [0.92, deck_y + 2.30, -0.92],
        },
    )

    with part.skinned(pk.rigid(root=1.0)):
        for side in (-1, 1):
            part.prism((-1.54, 0.46, side * 1.02), (1.54, 0.46, side * 1.02), 0.07, 0.07, 6, 'metal', up=Y)

    with part.skinned(pk.rigid(chassis=1.0)):
        # Heavy wheeled assault chassis
        for side in (-1, 1):
            _block(part, 0.0, side * 1.02, 0.34, 0.58, 2.92, 0.28, 'secondary', cap_start=False)
            _block(part, side * 1.06, 0.0, 0.30, 0.56, 0.26, 2.66, 'secondary', cap_start=False)
        # Tapered lower armored belfry hull up to walkable fighting deck (`y = 0.56..5.40`)
        tiers = (
            (0.56, 2.18, low, low - 0.07, 'primary'),
            (2.18, 3.80, low - 0.07, low - 0.14, 'skin'),
            (3.80, deck_y, low - 0.14, high, 'primary'),
        )
        for y0, y1, r0, r1, reg in tiers:
            ring_a = [V(sx * r0, y0, sz * r0) for sx, sz in ((1, -1), (1, 1), (-1, 1), (-1, -1))]
            ring_b = [V(sx * r1, y1, sz * r1) for sx, sz in ((1, -1), (1, 1), (-1, 1), (-1, -1))]
            part.loft([ring_a, ring_b], reg, ao=0.0)
        # Storey ledgers & iron corner straps
        for y, r in ((2.18, low - 0.07), (3.80, low - 0.14), (deck_y - 0.04, high + 0.04)):
            _block(part, 0.0, 0.0, y - 0.14, y + 0.04, 2 * r + 0.18, 2 * r + 0.18, 'secondary', ao=0.02)
            for sx in (-1, 1):
                for sz in (-1, 1):
                    _block(part, sx * (r + 0.06), sz * (r + 0.06), y - 0.16, y + 0.06, 0.22, 0.22, 'metal')
        # Four heavy corner posts rising past fighting deck to top hoarding (`deck_y + 2.08 = 7.48`)
        for sx in (-1, 1):
            for sz in (-1, 1):
                _beam(part, (sx * (low + 0.05), 0.34, sz * (low + 0.05)),
                      (sx * (high + 0.06), deck_y + 2.08, sz * (high + 0.06)), 0.09, 'secondary')
        # Arrow-slit embrasures on flanks (x = +/-r)
        for face in (1, 3):
            with part.placed(Matrix.Rotation(face * math.pi * 0.5, 4, 'Y')):
                for y, r in ((2.75, low - 0.11), (4.45, low - 0.18)):
                    _block(part, 0.0, r + 0.03, y, y + 0.62, 0.24, 0.06, 'secondary')
                    _block(part, 0.0, r + 0.06, y + 0.04, y + 0.58, 0.10, 0.03, 'eye', ao=0.14)
        # Visible rear external assault ladder climbing from ground entry (first rung at 0.386 m)
        # at uniform 0.386 m rung pitch straight up to deck level (`y = 5.40`), with handrails to `y = 6.26`!
        lad_y0, lad_y1 = 0.06, deck_y + 0.86
        lad_z_deck = -(high + 0.06)
        lad_z_base = -(low + 0.08)
        lad_slope = (lad_z_deck - lad_z_base) / (deck_y - 0.54)
        lad_z = lambda y_val: lad_z_base + (y_val - 0.54) * lad_slope
        for lx in (-0.36, 0.36):
            _beam(part, (lx, lad_y0, lad_z(lad_y0)), (lx, lad_y1, lad_z(lad_y1)), 0.042, 'secondary')
        num_rungs = 14
        for step_i in range(num_rungs):
            ry = (step_i + 1) * (deck_y / num_rungs)
            rz = lad_z(ry)
            _block(part, 0.0, rz - 0.02, ry - 0.03, ry + 0.03, 0.72, 0.055, 'primary', ao=0.06)

        # Walkable fighting deck (`y = 5.40`) — OPEN front assault doorway AND OPEN rear ladder exit!
        _block(part, 0.0, 0.0, deck_y - 0.08, deck_y + 0.04, 2 * high + 0.30, 2 * high + 0.30, 'primary', ao=0.02)
        # Side flanking armored deck parapets (faces 1 & 3 = +X and -X)
        for face in (1, 3):
            with part.placed(Matrix.Rotation(face * math.pi * 0.5, 4, 'Y')):
                _block(part, 0.0, high + 0.08, deck_y + 0.04, deck_y + 1.25, 2 * high + 0.16, 0.12, 'primary', ao=0.03)
                for x in (-0.64, 0.64):
                    _block(part, x, high + 0.08, deck_y + 1.25, deck_y + 1.98, 0.52, 0.12, 'primary', ao=0.05)
        # Rear (-Z) parapet SPLIT cleanly around a full-height `0.94 m`-wide ladder exit opening (`x in [-0.47, +0.47]` open!)
        for sx in (-1, 1):
            _block(part, sx * 0.80, -(high + 0.08), deck_y + 0.04, deck_y + 1.25, 0.66, 0.12, 'primary', ao=0.03)
            _block(part, sx * 0.80, -(high + 0.08), deck_y + 1.25, deck_y + 1.98, 0.54, 0.12, 'primary', ao=0.05)
        # Front (+Z) doorway jamb shield piers flanking the 1.44 m clear assault doorway + lintel header above 2.05 m!
        for sx in (-1, 1):
            _block(part, sx * 0.90, high + 0.08, deck_y + 0.04, deck_y + 2.08, 0.36, 0.14, 'primary', ao=0.04)
            # Ramp hoist pulley sheaves & hinge brackets at deck_y
            _block(part, sx * 0.68, high + 0.12, deck_y - 0.06, deck_y + 0.14, 0.14, 0.18, 'metal', ao=0.08)
            _block(part, sx * 0.78, high + 0.16, deck_y + 1.88, deck_y + 2.08, 0.16, 0.22, 'metal', ao=0.08)
        # Overhead front lintel beam (`y = 7.45..7.66`, clearing 2.05 m headroom for 1.80 m avatars!)
        _block(part, 0.0, high + 0.08, deck_y + 2.04, deck_y + 2.24, 2 * high + 0.26, 0.18, 'secondary', ao=0.06)
        part.prism((-0.78, deck_y + 1.98, high + 0.18), (0.78, deck_y + 1.98, high + 0.18), 0.065, 0.065, 6, 'metal', up=Y)
        # Summit flagpole
        part.prism((0.92, deck_y + 1.85, -0.92), (0.92, deck_y + 2.70, -0.92), 0.032, 0.026, 4, 'secondary', up=Z)

    for bone, wx, wz in (
        ('wheel_fl', 1.48, 1.02),
        ('wheel_fr', -1.48, 1.02),
        ('wheel_rl', 1.48, -1.02),
        ('wheel_rr', -1.48, -1.02),
    ):
        with part.skinned(pk.rigid(**{bone: 1.0})):
            _spoked_wheel(part, wx, 0.46, wz, 0.46, 0.16, spokes=6, n=8)

    # Hinged assault boarding ramp hinged FLUSH at fighting deck (`y = 5.44`, `z = 1.10`) covering the open doorway!
    with part.skinned(pk.rigid(boarding_ramp=1.0)):
        _block(part, 0.0, high + 0.14, ramp_y, ramp_y + 2.08, 1.38, 0.10, 'primary', bevel=0.012, ao=0.02)
        for cy in (ramp_y + 0.34, ramp_y + 0.92, ramp_y + 1.50, ramp_y + 1.94):
            _block(part, 0.0, high + 0.20, cy, cy + 0.09, 1.40, 0.045, 'secondary', ao=0.04)
        for sx in (-0.54, 0.54):
            _block(part, sx, high + 0.14, ramp_y - 0.02, ramp_y + 0.28, 0.12, 0.18, 'metal', ao=0.08)
            _block(part, sx, high + 0.14, ramp_y + 1.86, ramp_y + 2.08, 0.12, 0.16, 'metal', ao=0.08)

    with part.skinned(pk.rigid(banner_flag=1.0)):
        _block(part, 1.26, -0.92, deck_y + 2.15, deck_y + 2.60, 0.68, 0.03, 'accent', ao=0.10)

    return contract


def _siege_tower_rigged_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 2.0, 16, lambda u, _t: {
            'banner_flag': {'rot': (0.0, 0.22 * math.sin(u * math.tau), 0.0)},
        }),
        # Open drops ramp a full 90 deg (pi/2 = 1.5708 rad) flush horizontal with the fighting deck!
        sample_prop_clip(contract, 'Open', 1.5, 24, lambda u, _t: {
            'boarding_ramp': {'rot': (1.5708 * ease(u), 0.0, 0.0)},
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
