"""World props (static + animated) for `run-chisel-space`:
- Soft Space chunky toy-proportioned rockets, bubble-dome bases, little moons, ringed planets,
  rovers, satellites, and starbase modules.
- Alien UFO Saucers & Mothership with animated working tractor beams and open/close hatches.
"""

from __future__ import annotations

import math
from mathutils import Matrix

from build_props import ease, lerp, make_contract, pingpong, sample_prop_clip, spike
import polykit as pk
from polykit import V, X, Y, Z


def _block(p, x, z, y0, y1, w, d, region, **opts):
    p.box(V(x, (y0 + y1) * 0.5, z), (w, y1 - y0, d), region, **opts)


# ==========================================================================
# STATIC SOFT SPACE & STARBASE PROPS
# ==========================================================================

def prop_space_lunar_tile(p):
    """4.0m x 4.0m chunky cratered moon ground tile."""
    _block(p, 0.0, 0.0, 0.0, 0.14, 4.00, 4.00, 'primary', bevel=0.02, ao=-0.08)
    _block(p, 0.0, 0.0, 0.14, 0.18, 3.88, 3.88, 'skin', bevel=0.015, ao=0.02)
    # Three chunky raised crater rims
    for cx, cz, r in ((-1.05, -0.82, 0.56), (0.96, 0.64, 0.64), (-0.42, 1.12, 0.38)):
        p.lathe([(r * 1.12, 0.17), (r, 0.27), (r * 0.78, 0.27), (r * 0.66, 0.17)], 8, 'skin',
                center=(cx, 0, cz), band_regions=['primary', 'skin', 'secondary'], ao=0.04)


def prop_space_pad_tile(p):
    """4.0m x 4.0m starbase launchpad deck tile with hazard border and corner beacon studs."""
    _block(p, 0.0, 0.0, 0.0, 0.16, 4.00, 4.00, 'secondary', bevel=0.02, ao=-0.06)
    _block(p, 0.0, 0.0, 0.16, 0.20, 3.52, 3.52, 'primary', bevel=0.015, ao=0.02)
    p.lathe([(1.32, 0.20), (1.32, 0.225), (1.06, 0.225), (1.06, 0.20)], 8, 'accent', ao=0.10)
    for sx in (-1.68, 1.68):
        for sz in (-1.68, 1.68):
            p.box(V(sx, 0.24, sz), (0.28, 0.12, 0.28), 'metal', bevel=0.02, ao=0.08)
            p.plate(V(sx, 0.30, sz), Y, Z, 0.14, 0.14, 0.02, 'eye', ao=0.22)


def prop_space_dome_base(p):
    """Chunky rounded bubble-dome lunar habitat base with porthole windows and airlock tunnel."""
    # Heavy circular base collar
    p.lathe([(1.96, 0.0), (1.92, 0.34), (1.84, 0.44)], 10, 'primary', cap_start=True, cap_end=True,
            band_regions=['secondary', 'metal'], ao=-0.04)
    # Plump rounded faceted bubble dome
    p.lathe([(1.82, 0.44), (1.76, 1.04), (1.48, 1.64), (0.98, 2.08), (0.42, 2.28)], 10, 'skin',
            cap_end=True, band_regions=['skin', 'skin', 'skin', 'accent'], ao=0.08)
    # Top comm mast & beacon
    p.tube([V(0, 2.28, 0), V(0, 2.86, 0)], [0.055, 0.036], 6, 'metal', up=Z, cap_end=True, ao=0.08)
    p.box(V(0, 2.94, 0), (0.18, 0.18, 0.18), 'eye', bevel=0.04, ao=0.26)
    # Chunky front airlock entry vestibule with round porthole door
    _block(p, 0.0, 1.98, 0.0, 1.28, 1.24, 0.96, 'skin', bevel=0.08, ao=0.04)
    _block(p, 0.0, 2.46, 0.14, 1.12, 0.88, 0.12, 'accent', bevel=0.03, ao=0.08)
    p.plate(V(0.0, 0.72, 2.53), Z, Y, 0.48, 0.48, 0.04, 'eye', shrink=0.72, ao=0.22)
    # Round side porthole windows
    for ang_deg in (-65, 65, -135, 135):
        ang = math.radians(ang_deg)
        nx, nz = math.sin(ang), math.cos(ang)
        p.plate(V(nx * 1.78, 1.04, nz * 1.78), V(nx, 0.25, nz).normalized(), Y, 0.56, 0.56, 0.06,
                'metal', shrink=0.78, ao=0.06)
        p.plate(V(nx * 1.84, 1.06, nz * 1.84), V(nx, 0.25, nz).normalized(), Y, 0.36, 0.36, 0.04,
                'eye', shrink=0.72, ao=0.24)


def prop_space_dome_greenhouse(p):
    """Chunky bubble bio-dome with visible glowing alien flora cluster inside."""
    p.lathe([(1.54, 0.0), (1.50, 0.36), (1.42, 0.46)], 10, 'primary', cap_start=True, cap_end=True,
            band_regions=['secondary', 'metal'], ao=-0.04)
    # Bubble ribs & translucent-look cyan glass dome panels
    p.lathe([(1.40, 0.46), (1.36, 0.94), (1.12, 1.42), (0.72, 1.76), (0.28, 1.92)], 10, 'eye',
            cap_end=True, ao=0.14)
    for k in range(4):
        ang = k * math.pi / 4
        with p.placed(Matrix.Rotation(ang, 4, 'Y')):
            p.box(V(0, 1.24, 0), (2.86, 0.10, 0.10), 'skin', bevel=0.02, ao=0.06)
    p.lathe([(0.44, 1.84), (0.36, 2.02)], 8, 'accent', cap_end=True, ao=0.12)
    # Front airlock hatch
    _block(p, 0.0, 1.44, 0.0, 0.94, 0.88, 0.56, 'skin', bevel=0.06, ao=0.04)
    p.plate(V(0.0, 0.48, 1.73), Z, Y, 0.42, 0.48, 0.03, 'hair', shrink=0.76, ao=0.16)


def prop_space_airlock_corridor(p):
    """4.0m chunky rounded station connecting tunnel with ribbed collar rings."""
    # Tunnel axis along X
    with p.placed(Matrix.Translation(V(0, 1.22, 0)) @ Matrix.Rotation(math.radians(90), 4, 'Z')):
        p.lathe([(1.16, -2.0), (1.16, 2.0)], 8, 'skin', cap_start=True, cap_end=True, ao=0.04)
        for rx in (-1.75, -0.60, 0.60, 1.75):
            p.lathe([(1.24, rx - 0.12), (1.28, rx), (1.24, rx + 0.12)], 8, 'accent', ao=0.08)
    # Grounded landing support cradles
    for sx in (-1.20, 1.20):
        _block(p, sx, 0.0, 0.0, 0.42, 0.56, 2.16, 'secondary', bevel=0.03, ao=-0.06)
    for sx in (-0.95, 0.95):
        for sz in (-1.16, 1.16):
            p.plate(V(sx, 1.26, sz), Z * (1 if sz > 0 else -1), Y, 0.46, 0.36, 0.04, 'eye', shrink=0.75, ao=0.22)


def prop_space_mini_moon(p):
    """Chunky toy-like cratered moon orb hovering above a low starbase plinth."""
    p.lathe([(0.66, 0.0), (0.58, 0.16), (0.32, 0.24)], 8, 'secondary', cap_start=True, cap_end=True, ao=-0.06)
    p.lathe([(0.14, 0.22), (0.14, 0.44)], 6, 'eye', ao=0.20)
    # Chunky 10-sided sphere moon
    cy = 1.22
    profile = [(0.26, cy - 0.78), (0.64, cy - 0.52), (0.82, cy - 0.16), (0.82, cy + 0.18),
               (0.64, cy + 0.54), (0.28, cy + 0.78)]
    p.lathe(profile, 10, 'skin', cap_start=True, cap_end=True, ao=0.08)
    # Bold chunky crater rings
    for nx, ny, nz, r in ((0.45, 0.35, 0.82, 0.22), (-0.62, -0.18, 0.76, 0.18), (0.12, 0.76, -0.64, 0.20)):
        n = V(nx, ny, nz).normalized()
        p.plate(V(0, cy, 0) + n * 0.79, n, Y if abs(n.y) < 0.8 else X, r * 1.4, r * 1.4, 0.06, 'primary', shrink=0.72, ao=-0.04)


def prop_space_ringed_planet(p):
    """Chunky toy ringed planet orb with tilted multi-band Saturn rings."""
    p.lathe([(0.68, 0.0), (0.54, 0.18)], 8, 'secondary', cap_start=True, cap_end=True, ao=-0.06)
    p.lathe([(0.12, 0.18), (0.12, 0.48)], 6, 'metal', ao=0.08)
    cy = 1.38
    with p.placed(Matrix.Translation(V(0, cy, 0)) @ Matrix.Rotation(math.radians(22), 4, 'Z')):
        profile = [(0.26, -0.76), (0.62, -0.50), (0.78, -0.16), (0.78, 0.16), (0.62, 0.50), (0.26, 0.76)]
        p.lathe(profile, 10, 'primary', cap_start=True, cap_end=True,
                band_regions=['secondary', 'primary', 'skin', 'primary', 'accent'], ao=0.08)
        # Wide chunky planetary ring disc
        p.lathe([(1.06, -0.04), (1.58, -0.025), (1.58, 0.025), (1.06, 0.04)], 12, 'accent',
                band_regions=['accent', 'skin', 'accent'], ao=0.14)


def prop_space_asteroid_cluster(p):
    """Cluster of chunky faceted space rocks with glowing alien crystal spires."""
    for x, z, rx, h, yaw in ((0.0, 0.0, 0.64, 0.86, 0), (-0.62, 0.34, 0.42, 0.52, 28), (0.58, 0.26, 0.38, 0.46, -34)):
        with p.placed(Matrix.Translation(V(x, 0, z)) @ Matrix.Rotation(math.radians(yaw), 4, 'Y')):
            p.lathe([(rx * 0.80, 0.0), (rx, h * 0.42), (rx * 0.72, h * 0.84)], 7, 'primary',
                    cap_start=True, tip_end=V(0, h, 0), ao=0.02)
    spike(p, V(0.10, 0.62, 0.08), V(0.28, 1.14, 0.18), 0.11, 'eye', n=5, up=Z, ao=0.22)
    spike(p, V(-0.18, 0.56, -0.08), V(-0.34, 0.98, -0.16), 0.09, 'accent', n=5, up=Z, ao=0.18)


def prop_space_beacon_lamp(p):
    """Chunky toy spaceport beacon lamppost with glowing orb top."""
    p.lathe([(0.34, 0.0), (0.30, 0.24), (0.14, 0.40), (0.10, 2.04), (0.20, 2.16)], 8, 'skin',
            cap_start=True, cap_end=True, band_regions=['secondary', 'accent', 'skin', 'metal'], ao=0.04)
    p.lathe([(0.18, 2.16), (0.28, 2.34), (0.24, 2.52), (0.10, 2.62)], 8, 'eye', cap_end=True, ao=0.26)
    p.lathe([(0.26, 2.52), (0.32, 2.58), (0.16, 2.68)], 8, 'accent', cap_end=True, ao=0.12)


def prop_space_cargo_pod(p):
    """Plump rounded space supply canister with grab bars and hazard accent stripe."""
    _block(p, 0.0, 0.0, 0.0, 0.14, 1.18, 0.86, 'secondary', bevel=0.02, ao=-0.06)
    _block(p, 0.0, 0.0, 0.14, 0.96, 1.10, 0.78, 'skin', bevel=0.08, ao=0.06)
    _block(p, 0.0, 0.0, 0.44, 0.64, 1.14, 0.82, 'accent', bevel=0.02, ao=0.10)
    for sx in (-0.42, 0.42):
        _block(p, sx, 0.0, 0.96, 1.08, 0.10, 0.54, 'metal', bevel=0.015, ao=0.08)


def prop_space_comm_tower(p):
    """Chunky bubble comm relay tower with tripod legs, glowing emitter orb & twin dishes."""
    for i in range(3):
        ang = math.radians(i * 120.0)
        p.tube([V(math.cos(ang) * 0.72, 0.0, math.sin(ang) * 0.72), V(0, 1.48, 0)],
               [0.10, 0.07], 6, 'primary', up=Y, cap_start=True, ao=-0.02)
    p.lathe([(0.44, 1.28), (0.48, 1.62), (0.34, 1.88)], 8, 'skin', cap_start=True, cap_end=True, ao=0.06)
    p.tube([V(0, 1.88, 0), V(0, 3.12, 0)], [0.09, 0.05], 6, 'metal', up=Z, ao=0.08)
    p.lathe([(0.16, 3.08), (0.28, 3.24), (0.16, 3.40)], 8, 'eye', cap_start=True, cap_end=True, ao=0.26)
    for sx in (-1, 1):
        with p.placed(Matrix.Translation(V(sx * 0.42, 2.38, 0.0)) @ Matrix.Rotation(math.radians(sx * -68), 4, 'Z')):
            p.lathe([(0.06, 0.0), (0.28, 0.08), (0.42, 0.22)], 8, 'accent', cap_start=True,
                    two_sided=True, thickness=0.02, inner_region='skin', ao=0.10)


def prop_space_station_bay(p):
    """4.0m x 3.4m modular space station armored bulkhead bay with ribbed arches & viewports."""
    _block(p, 0.0, 0.0, 0.0, 0.42, 4.00, 0.76, 'secondary', bevel=0.025, ao=-0.06)
    _block(p, 0.0, 0.0, 0.42, 2.94, 3.92, 0.56, 'skin', bevel=0.02, ao=0.04)
    for sx in (-1.68, 0.0, 1.68):
        _block(p, sx, 0.0, 0.24, 3.26, 0.46, 0.78, 'primary', bevel=0.025, ao=0.02)
    for sx in (-0.84, 0.84):
        p.plate(V(sx, 1.72, 0.30), Z, Y, 0.96, 0.72, 0.06, 'metal', shrink=0.82, ao=0.06)
        p.plate(V(sx, 1.72, 0.36), Z, Y, 0.74, 0.50, 0.03, 'eye', shrink=0.80, ao=0.22)
    _block(p, 0.0, 0.0, 2.94, 3.40, 4.04, 0.84, 'accent', bevel=0.03, ao=0.08)


def prop_space_energy_crystal(p):
    """Glowing alien plasma crystal cluster erupting from a lunar rock base."""
    p.lathe([(0.62, 0.0), (0.56, 0.20), (0.38, 0.34)], 8, 'secondary', cap_start=True, cap_end=True, ao=-0.06)
    for bx, bz, tx, ty, tz, r, reg in (
        (0.0, 0.0, 0.02, 1.38, 0.02, 0.20, 'eye'),
        (-0.24, 0.14, -0.44, 0.98, 0.24, 0.14, 'accent'),
        (0.24, -0.10, 0.46, 0.92, -0.22, 0.13, 'eye'),
        (0.06, 0.24, 0.12, 0.76, 0.44, 0.11, 'accent'),
    ):
        spike(p, V(bx, 0.20, bz), V(tx, ty, tz), r, reg, n=5, up=Z, ao=0.24)


# ==========================================================================
# ANIMATED PROPS: UFOs WITH TRACTOR BEAM & HATCH + SOFT SPACE VEHICLES
# ==========================================================================

def prop_space_ufo_saucer(part):
    """Alien UFO Saucer with animated open/close underside hatch and working descending tractor beam!"""
    contract = make_contract(
        ['root', 'hull', 'rim_lights', 'hatch_l', 'hatch_r', 'beam_outer', 'beam_inner'],
        {
            'root': None,
            'hull': 'root',
            'rim_lights': 'hull',
            'hatch_l': 'hull',
            'hatch_r': 'hull',
            'beam_outer': 'hull',
            'beam_inner': 'hull',
        },
        {
            'root': [0.0, 0.0, 0.0],
            'hull': [0.0, 2.35, 0.0],
            'rim_lights': [0.0, 2.35, 0.0],
            'hatch_l': [0.58, 1.98, 0.0],
            'hatch_r': [-0.58, 1.98, 0.0],
            'beam_outer': [0.0, 1.96, 0.0],
            'beam_inner': [0.0, 1.96, 0.0],
        },
    )

    # Low grounded shadow/landing beacon ring so GLB rests cleanly at y = 0.0
    with part.skinned(pk.rigid(root=1.0)):
        part.lathe([(0.72, 0.0), (0.76, 0.04), (0.64, 0.06)], 10, 'secondary', cap_start=True, cap_end=True, ao=-0.06)

    with part.skinned(pk.rigid(hull=1.0)):
        # Iconic chunky flying saucer hull disc + translucent-look top alien bubble canopy
        part.lathe([
            (0.68, 1.98),
            (1.62, 2.18),
            (1.94, 2.36),
            (1.60, 2.58),
            (0.92, 2.74),
        ], 12, 'primary', cap_start=True, cap_end=True,
            band_regions=['secondary', 'metal', 'metal', 'skin'], ao=0.06)
        part.lathe([
            (0.88, 2.72),
            (0.84, 3.04),
            (0.62, 3.30),
            (0.24, 3.44),
        ], 10, 'eye', cap_end=True, ao=0.22)
        # Underside glowing emitter bay collar
        part.lathe([(0.66, 1.94), (0.72, 2.02), (0.56, 2.02)], 10, 'accent', cap_start=True, ao=0.14)

    # Rotating perimeter rim beacon pods
    with part.skinned(pk.rigid(rim_lights=1.0)):
        for k in range(8):
            ang = k * math.tau / 8
            rx, rz = math.cos(ang) * 1.88, math.sin(ang) * 1.88
            part.box(V(rx, 2.36, rz), (0.20, 0.14, 0.20), 'accent', bevel=0.03, ao=0.22)

    # Articulated twin underside hatch doors (hinged at x = +/- 0.58)
    with part.skinned(pk.rigid(hatch_l=1.0)):
        _block(part, 0.28, 0.0, 1.90, 1.98, 0.56, 0.92, 'metal', bevel=0.015, ao=0.04)
    with part.skinned(pk.rigid(hatch_r=1.0)):
        _block(part, -0.28, 0.0, 1.90, 1.98, 0.56, 0.92, 'metal', bevel=0.015, ao=0.04)

    # Working tractor beam cones & pulsing energy rings (pivot at emitter y = 1.96)
    with part.skinned(pk.rigid(beam_outer=1.0)):
        part.lathe([(0.46, 1.96), (0.86, 0.98), (1.18, 0.08)], 10, 'eye',
                   two_sided=True, thickness=0.018, inner_region='eye', ao=0.26)
    with part.skinned(pk.rigid(beam_inner=1.0)):
        for ry, rr in ((1.52, 0.52), (1.02, 0.68), (0.52, 0.84)):
            part.lathe([(rr, ry - 0.04), (rr + 0.06, ry), (rr, ry + 0.04)], 10, 'accent', ao=0.26)
    return contract


def _ufo_saucer_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 2.0, 20, lambda u, _t: {
            'hull': {'pos': (0.0, 0.14 * math.sin(u * math.tau), 0.0),
                     'rot': (0.03 * math.sin(u * math.tau), 0.0, 0.03 * math.cos(u * math.tau))},
            'rim_lights': {'rot': (0.0, u * math.tau, 0.0)},
            'hatch_l': {'rot': (0.0, 0.0, 0.0)},
            'hatch_r': {'rot': (0.0, 0.0, 0.0)},
            'beam_outer': {'scale': (0.02, 0.02, 0.02)},
            'beam_inner': {'scale': (0.02, 0.02, 0.02)},
        }),
        sample_prop_clip(contract, 'Opening', 1.2, 20, lambda u, _t: {
            'hull': {'pos': (0.0, 0.08 * math.sin(u * math.tau), 0.0)},
            'rim_lights': {'rot': (0.0, u * math.tau, 0.0)},
            'hatch_l': {'rot': (0.0, 0.0, -1.35 * ease(u))},
            'hatch_r': {'rot': (0.0, 0.0, 1.35 * ease(u))},
            'beam_outer': {'scale': (0.02, 0.02, 0.02)},
            'beam_inner': {'scale': (0.02, 0.02, 0.02)},
        }),
        sample_prop_clip(contract, 'Open', 1.6, 16, lambda u, _t: {
            'hull': {'pos': (0.0, 0.10 * math.sin(u * math.tau), 0.0)},
            'rim_lights': {'rot': (0.0, u * math.tau, 0.0)},
            'hatch_l': {'rot': (0.0, 0.0, -1.35)},
            'hatch_r': {'rot': (0.0, 0.0, 1.35)},
            'beam_outer': {'scale': (0.02, 0.02, 0.02)},
            'beam_inner': {'scale': (0.02, 0.02, 0.02)},
        }),
        sample_prop_clip(contract, 'Close', 1.2, 20, lambda u, _t: {
            'rim_lights': {'rot': (0.0, u * math.tau, 0.0)},
            'hatch_l': {'rot': (0.0, 0.0, -1.35 * (1.0 - ease(u)))},
            'hatch_r': {'rot': (0.0, 0.0, 1.35 * (1.0 - ease(u)))},
            'beam_outer': {'scale': (0.02, 0.02, 0.02)},
            'beam_inner': {'scale': (0.02, 0.02, 0.02)},
        }),
        sample_prop_clip(contract, 'Beam', 2.0, 24, lambda u, _t: {
            'hull': {'pos': (0.0, 0.10 * math.sin(u * math.tau), 0.0)},
            'rim_lights': {'rot': (0.0, u * math.tau * 2.0, 0.0)},
            'hatch_l': {'rot': (0.0, 0.0, -1.38)},
            'hatch_r': {'rot': (0.0, 0.0, 1.38)},
            'beam_outer': {'rot': (0.0, u * math.tau, 0.0),
                           'scale': (0.94 + 0.08 * math.sin(u * math.tau * 2.0), 1.0, 0.94 + 0.08 * math.sin(u * math.tau * 2.0))},
            'beam_inner': {'rot': (0.0, -u * math.tau * 2.0, 0.0),
                           'pos': (0.0, 0.16 * math.sin(u * math.tau * 2.0), 0.0),
                           'scale': (1.0, 1.0, 1.0)},
        }),
    ]


def prop_space_mothership_ufo(part):
    """Hero Alien Mothership Saucer with counter-rotating ring, opening bay hatch & giant tractor beam."""
    contract = make_contract(
        ['root', 'hull', 'outer_ring', 'hatch', 'beam'],
        {'root': None, 'hull': 'root', 'outer_ring': 'hull', 'hatch': 'hull', 'beam': 'hull'},
        {
            'root': [0.0, 0.0, 0.0],
            'hull': [0.0, 2.80, 0.0],
            'outer_ring': [0.0, 2.80, 0.0],
            'hatch': [0.0, 2.34, -0.78],
            'beam': [0.0, 2.32, 0.0],
        },
    )
    with part.skinned(pk.rigid(root=1.0)):
        part.lathe([(0.92, 0.0), (0.96, 0.05), (0.80, 0.07)], 10, 'secondary', cap_start=True, cap_end=True, ao=-0.06)
    with part.skinned(pk.rigid(hull=1.0)):
        part.lathe([(0.95, 2.34), (2.20, 2.58), (2.68, 2.82), (2.24, 3.10), (1.36, 3.36)], 12, 'primary',
                   cap_start=True, cap_end=True, band_regions=['secondary', 'primary', 'metal', 'primary'], ao=0.06)
        part.lathe([(1.28, 3.34), (1.20, 3.74), (0.84, 4.08), (0.30, 4.24)], 10, 'eye', cap_end=True, ao=0.22)
        part.lathe([(0.22, 4.22), (0.14, 4.56)], 6, 'accent', tip_end=V(0, 4.78, 0), ao=0.20)
    with part.skinned(pk.rigid(outer_ring=1.0)):
        for k in range(6):
            ang = k * math.tau / 6
            rx, rz = math.cos(ang) * 2.82, math.sin(ang) * 2.82
            with part.placed(Matrix.Translation(V(rx, 2.82, rz)) @ Matrix.Rotation(-ang, 4, 'Y')):
                part.box(V(0, 0, 0), (0.48, 0.28, 0.56), 'metal', bevel=0.04, ao=0.08)
                part.box(V(0.24, 0, 0), (0.12, 0.14, 0.34), 'accent', ao=0.22)
    with part.skinned(pk.rigid(hatch=1.0)):
        _block(part, 0.0, 0.0, 2.26, 2.36, 1.56, 1.56, 'metal', bevel=0.02, ao=0.06)
    with part.skinned(pk.rigid(beam=1.0)):
        part.lathe([(0.68, 2.32), (1.24, 1.18), (1.68, 0.08)], 12, 'eye',
                   two_sided=True, thickness=0.022, inner_region='accent', ao=0.26)
    return contract


def _mothership_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 2.4, 20, lambda u, _t: {
            'hull': {'pos': (0.0, 0.16 * math.sin(u * math.tau), 0.0)},
            'outer_ring': {'rot': (0.0, u * math.tau, 0.0)},
            'hatch': {'rot': (0.0, 0.0, 0.0)},
            'beam': {'scale': (0.02, 0.02, 0.02)},
        }),
        sample_prop_clip(contract, 'Opening', 1.4, 20, lambda u, _t: {
            'outer_ring': {'rot': (0.0, u * math.tau, 0.0)},
            'hatch': {'rot': (-1.45 * ease(u), 0.0, 0.0)},
            'beam': {'scale': (0.02, 0.02, 0.02)},
        }),
        sample_prop_clip(contract, 'Open', 2.0, 16, lambda u, _t: {
            'hull': {'pos': (0.0, 0.12 * math.sin(u * math.tau), 0.0)},
            'outer_ring': {'rot': (0.0, u * math.tau, 0.0)},
            'hatch': {'rot': (-1.45, 0.0, 0.0)},
            'beam': {'scale': (0.02, 0.02, 0.02)},
        }),
        sample_prop_clip(contract, 'Beam', 2.2, 24, lambda u, _t: {
            'hull': {'pos': (0.0, 0.12 * math.sin(u * math.tau), 0.0)},
            'outer_ring': {'rot': (0.0, u * math.tau * 2.0, 0.0)},
            'hatch': {'rot': (-1.45, 0.0, 0.0)},
            'beam': {'rot': (0.0, -u * math.tau, 0.0),
                     'scale': (0.94 + 0.08 * math.sin(u * math.tau * 2.0), 1.0, 0.94 + 0.08 * math.sin(u * math.tau * 2.0))},
        }),
    ]


def prop_space_soft_rocket(part):
    """Chunky retro toy rocket with plump fuselage, 3 fins, round porthole, and animated thruster flame."""
    contract = make_contract(
        ['root', 'rocket', 'flame'],
        {'root': None, 'rocket': 'root', 'flame': 'rocket'},
        {'root': [0.0, 0.0, 0.0], 'rocket': [0.0, 0.0, 0.0], 'flame': [0.0, 0.52, 0.0]},
    )
    with part.skinned(pk.rigid(root=1.0)):
        part.lathe([(1.12, 0.0), (1.06, 0.12)], 10, 'secondary', cap_start=True, cap_end=True, ao=-0.06)
    with part.skinned(pk.rigid(rocket=1.0)):
        # Plump rounded retro rocket fuselage
        part.lathe([
            (0.42, 0.52),
            (0.74, 0.88),
            (0.92, 1.56),
            (0.88, 2.34),
            (0.66, 2.96),
            (0.34, 3.44),
        ], 10, 'skin', cap_start=True, tip_end=V(0, 3.74, 0),
            band_regions=['metal', 'skin', 'skin', 'skin', 'accent', 'accent'], ao=0.08)
        # Round porthole window on +Z side
        part.plate(V(0, 2.08, 0.91), Z, Y, 0.54, 0.54, 0.08, 'metal', shrink=0.76, ao=0.08)
        part.plate(V(0, 2.08, 0.97), Z, Y, 0.36, 0.36, 0.04, 'eye', shrink=0.74, ao=0.24)
        # Three chunky retro tail fins reaching down to launchpad y = 0.08
        for k in range(3):
            ang = math.radians(k * 120.0 + 30.0)
            with part.placed(Matrix.Rotation(ang, 4, 'Y')):
                part.slab([
                    V(0.54, 1.54, 0.0),
                    V(1.18, 0.72, 0.0),
                    V(1.12, 0.08, 0.0),
                    V(0.76, 0.08, 0.0),
                    V(0.56, 0.68, 0.0),
                ], 0.14, 'accent', normal=Z, back=True, ao=0.08)
        # Thruster nozzle bell
        part.lathe([(0.38, 0.44), (0.30, 0.58)], 8, 'metal', cap_start=True, ao=0.04)
    with part.skinned(pk.rigid(flame=1.0)):
        part.lathe([(0.24, 0.48), (0.34, 0.28), (0.18, 0.08)], 8, 'eye',
                   cap_end=True, tip_start=V(0, 0.02, 0), ao=0.28)
    return contract


def _soft_rocket_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 1.6, 16, lambda u, _t: {
            'flame': {'scale': (0.72, 0.45 + 0.14 * math.sin(u * math.tau * 2.0), 0.72)},
        }),
        sample_prop_clip(contract, 'Launch', 2.0, 24, lambda u, _t: {
            'rocket': {'pos': (0.0, 1.65 * ease(u), 0.0),
                       'rot': (0.02 * math.sin(u * math.tau * 6.0), 0.0, 0.02 * math.cos(u * math.tau * 6.0))},
            'flame': {'scale': (1.15 + 0.20 * math.sin(u * math.tau * 6.0), 1.35 + 0.35 * pingpong(u), 1.15)},
        }),
    ]


def prop_space_rover(part):
    """Chunky 6-wheel toy lunar rover with bubble cab, spinning radar dish & rolling wheels."""
    contract = make_contract(
        ['root', 'chassis', 'dish', 'wheel_fl', 'wheel_fr', 'wheel_ml', 'wheel_mr', 'wheel_rl', 'wheel_rr'],
        {
            'root': None, 'chassis': 'root', 'dish': 'chassis',
            'wheel_fl': 'root', 'wheel_fr': 'root',
            'wheel_ml': 'root', 'wheel_mr': 'root',
            'wheel_rl': 'root', 'wheel_rr': 'root',
        },
        {
            'root': [0.0, 0.0, 0.0],
            'chassis': [0.0, 0.56, 0.0],
            'dish': [0.0, 1.38, -0.44],
            'wheel_fl': [0.76, 0.28, 0.78],
            'wheel_fr': [-0.76, 0.28, 0.78],
            'wheel_ml': [0.76, 0.28, 0.0],
            'wheel_mr': [-0.76, 0.28, 0.0],
            'wheel_rl': [0.76, 0.28, -0.78],
            'wheel_rr': [-0.76, 0.28, -0.78],
        },
    )
    with part.skinned(pk.rigid(chassis=1.0)):
        _block(part, 0.0, 0.0, 0.38, 0.78, 1.24, 1.98, 'skin', bevel=0.07, ao=0.06)
        _block(part, 0.0, 0.0, 0.54, 0.68, 1.28, 2.02, 'accent', bevel=0.02, ao=0.10)
        # Bubble cockpit canopy in front
        part.box(V(0.0, 1.06, 0.34), (1.06, 0.62, 1.04), 'eye', bevel=0.12, ao=0.20)
        # Rear sample storage rack & twin headlights
        _block(part, 0.0, -0.58, 0.78, 1.24, 0.96, 0.68, 'primary', bevel=0.04, ao=0.04)
        for sx in (-0.40, 0.40):
            part.box(V(sx, 0.64, 1.02), (0.18, 0.16, 0.08), 'eye', bevel=0.02, ao=0.24)
    with part.skinned(pk.rigid(dish=1.0)):
        part.tube([V(0, 1.24, -0.44), V(0, 1.48, -0.44)], [0.05, 0.04], 6, 'metal', up=Z)
        with part.placed(Matrix.Translation(V(0, 1.54, -0.40)) @ Matrix.Rotation(math.radians(-62), 4, 'X')):
            part.lathe([(0.06, 0.0), (0.26, 0.07), (0.38, 0.18)], 8, 'accent', cap_start=True,
                       two_sided=True, thickness=0.018, inner_region='skin', ao=0.10)
    for bone, wx, wz in (
        ('wheel_fl', 0.76, 0.78), ('wheel_fr', -0.76, 0.78),
        ('wheel_ml', 0.76, 0.0), ('wheel_mr', -0.76, 0.0),
        ('wheel_rl', 0.76, -0.78), ('wheel_rr', -0.76, -0.78),
    ):
        with part.skinned(pk.rigid(**{bone: 1.0})):
            with part.placed(Matrix.Translation(V(wx, 0.28, wz)) @ Matrix.Rotation(math.radians(90), 4, 'Z')):
                part.lathe([(0.28, -0.14), (0.28, 0.14)], 8, 'secondary', cap_start=True, cap_end=True, ao=-0.04)
                part.lathe([(0.14, -0.16), (0.14, 0.16)], 6, 'accent', cap_start=True, cap_end=True, ao=0.12)
    return contract


def _rover_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 2.0, 16, lambda u, _t: {
            'dish': {'rot': (0.0, u * math.tau, 0.0)},
        }),
        sample_prop_clip(contract, 'Drive', 1.4, 20, lambda u, _t: {
            'chassis': {'pos': (0.0, 0.025 * math.sin(u * math.tau * 2.0), 0.0)},
            'dish': {'rot': (0.0, u * math.tau, 0.0)},
            'wheel_fl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_fr': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_ml': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_mr': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rl': {'rot': (u * math.tau, 0.0, 0.0)},
            'wheel_rr': {'rot': (u * math.tau, 0.0, 0.0)},
        }),
    ]


def prop_space_satellite(part):
    """Chunky toy orbit satellite on display pylon with folding solar wings & rotating dish."""
    contract = make_contract(
        ['root', 'body', 'wing_l', 'wing_r', 'dish'],
        {'root': None, 'body': 'root', 'wing_l': 'body', 'wing_r': 'body', 'dish': 'body'},
        {
            'root': [0.0, 0.0, 0.0],
            'body': [0.0, 1.56, 0.0],
            'wing_l': [0.42, 1.56, 0.0],
            'wing_r': [-0.42, 1.56, 0.0],
            'dish': [0.0, 1.98, 0.0],
        },
    )
    with part.skinned(pk.rigid(root=1.0)):
        part.lathe([(0.44, 0.0), (0.36, 0.14), (0.09, 0.24), (0.07, 1.24)], 8, 'secondary',
                   cap_start=True, cap_end=True, ao=-0.04)
    with part.skinned(pk.rigid(body=1.0)):
        part.lathe([(0.34, 1.22), (0.42, 1.34), (0.42, 1.78), (0.34, 1.90)], 8, 'skin',
                   cap_start=True, cap_end=True, band_regions=['metal', 'skin', 'accent'], ao=0.08)
        part.plate(V(0.0, 1.56, 0.43), Z, Y, 0.28, 0.24, 0.03, 'eye', shrink=0.78, ao=0.22)
    with part.skinned(pk.rigid(wing_l=1.0)):
        _block(part, 1.02, 0.0, 1.32, 1.80, 1.16, 0.06, 'primary', bevel=0.015, ao=0.06)
        _block(part, 1.02, 0.0, 1.38, 1.74, 1.04, 0.08, 'eye', ao=0.14)
    with part.skinned(pk.rigid(wing_r=1.0)):
        _block(part, -1.02, 0.0, 1.32, 1.80, 1.16, 0.06, 'primary', bevel=0.015, ao=0.06)
        _block(part, -1.02, 0.0, 1.38, 1.74, 1.04, 0.08, 'eye', ao=0.14)
    with part.skinned(pk.rigid(dish=1.0)):
        part.lathe([(0.06, 1.90), (0.28, 2.02), (0.40, 2.16)], 8, 'accent', cap_start=True,
                   two_sided=True, thickness=0.018, inner_region='metal', ao=0.12)
        part.tube([V(0, 1.94, 0), V(0, 2.34, 0)], [0.025, 0.015], 4, 'metal', up=Z, cap_end=True)
    return contract


def _satellite_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 2.4, 20, lambda u, _t: {
            'body': {'pos': (0.0, 0.08 * math.sin(u * math.tau), 0.0), 'rot': (0.0, 0.14 * math.sin(u * math.tau), 0.0)},
            'dish': {'rot': (0.18 * math.sin(u * math.tau), u * math.tau, 0.0)},
        }),
        sample_prop_clip(contract, 'Deploy', 1.4, 20, lambda u, _t: {
            'wing_l': {'rot': (0.0, 1.35 * (1.0 - ease(u)), 0.0)},
            'wing_r': {'rot': (0.0, -1.35 * (1.0 - ease(u)), 0.0)},
        }),
    ]


def prop_space_planet_orrery(part):
    """Animated spinning ringed planet & orbiting chunky mini moon on starbase stand."""
    contract = make_contract(
        ['root', 'planet', 'moon_arm'],
        {'root': None, 'planet': 'root', 'moon_arm': 'root'},
        {'root': [0.0, 0.0, 0.0], 'planet': [0.0, 1.42, 0.0], 'moon_arm': [0.0, 1.42, 0.0]},
    )
    with part.skinned(pk.rigid(root=1.0)):
        part.lathe([(0.54, 0.0), (0.44, 0.22), (0.12, 0.34), (0.10, 0.88)], 8, 'secondary',
                   cap_start=True, cap_end=True, ao=-0.04)
    with part.skinned(pk.rigid(planet=1.0)):
        with part.placed(Matrix.Translation(V(0, 1.42, 0)) @ Matrix.Rotation(math.radians(18), 4, 'Z')):
            part.lathe([(0.20, -0.54), (0.48, -0.34), (0.56, 0.0), (0.48, 0.34), (0.20, 0.54)], 10, 'primary',
                       cap_start=True, cap_end=True, band_regions=['secondary', 'primary', 'skin', 'accent'], ao=0.08)
            part.lathe([(0.72, -0.03), (1.08, -0.02), (1.08, 0.02), (0.72, 0.03)], 12, 'accent', ao=0.14)
    with part.skinned(pk.rigid(moon_arm=1.0)):
        part.lathe([(0.12, 1.34), (0.26, 1.50), (0.26, 1.66), (0.12, 1.80)], 8, 'skin',
                   center=(1.28, 0.0, 0.0), cap_start=True, cap_end=True, ao=0.10)
    return contract


def _orrery_clips(contract):
    return [
        sample_prop_clip(contract, 'Idle', 3.0, 20, lambda u, _t: {
            'planet': {'rot': (0.0, u * math.tau, 0.0)},
            'moon_arm': {'rot': (0.0, -u * math.tau, 0.0)},
        }),
    ]


SPACE_STATIC_PROPS = [
    (prop_space_lunar_tile, 'Cratered Moon Ground Tile'),
    (prop_space_pad_tile, 'Starbase Launchpad Tile'),
    (prop_space_dome_base, 'Bubble-Dome Habitat Base'),
    (prop_space_dome_greenhouse, 'Bubble Bio-Dome'),
    (prop_space_airlock_corridor, 'Station Airlock Corridor'),
    (prop_space_mini_moon, 'Chunky Cratered Moon'),
    (prop_space_ringed_planet, 'Ringed Toy Planet'),
    (prop_space_asteroid_cluster, 'Floating Asteroid Cluster'),
    (prop_space_beacon_lamp, 'Starbase Beacon Lamp'),
    (prop_space_cargo_pod, 'Rounded Space Cargo Pod'),
    (prop_space_comm_tower, 'Bubble Comm Relay Tower'),
    (prop_space_station_bay, 'Space Station Module Bay'),
    (prop_space_energy_crystal, 'Alien Plasma Crystal Cluster'),
]

SPACE_ANIMATED_PROPS = [
    (prop_space_ufo_saucer, _ufo_saucer_clips, 'Alien UFO Saucer'),
    (prop_space_mothership_ufo, _mothership_clips, 'Alien Mothership Saucer'),
    (prop_space_soft_rocket, _soft_rocket_clips, 'Chunky Toy Rocket'),
    (prop_space_rover, _rover_clips, 'Chunky Lunar Rover'),
    (prop_space_satellite, _satellite_clips, 'Toy Orbit Satellite'),
    (prop_space_planet_orrery, _orrery_clips, 'Spinning Planet Orrery'),
]
