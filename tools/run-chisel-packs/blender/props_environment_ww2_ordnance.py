"""Modern-to-classic ordnance, missile evolution ladder, multi-domain launch platforms,
air-defense targets, and biome course props in glTF metres.

Every prop follows the RUN Chisel visual direction (F1-F6, S1-S6, C1-C5, P1-P6, M1-M4):
  - Crisp split-normal faceted geometry built from tapered octagonal/hexagonal prisms,
    beveled blocks, and convex swept sections (zero smooth UV spheres, zero concave caps).
  - Single material (`Poly_Atlas_Mat`) using the 7 semantic palette UV regions:
    `primary`, `secondary`, `accent`, `metal`, `eye`, `skin`, `hair`.
  - Forward axis along `+Z`, grounded cleanly at `Y = 0` and centered in `X/Z`.
  - All sub-parts overlap cleanly into their parent volume (0 mm detached gaps, zero
    coplanar same-facing overlaps, zero inverted winding, zero exposed open edges).
  - Ships (`sub_vls_deck`, `destroyer_vls`) have their keel at `Y = 0`; place at water
    height minus their documented waterline offset so the sea hides the lower hull.
"""

from math import cos, pi, radians, sin

from mathutils import Matrix
from polykit import V, X, Y, Z
from props_environment_ww2 import block, entry, section
from props_environment_ww2_armour import disc, quad, track, track_grousers, wheel
from props_environment_ww2_front import rod


# ---- Shared Helpers --------------------------------------------------------------

def _fin_pair(p, y_base, z_center, span, chord_root, chord_tip, thick, region,
              *, sweep=0.0, dihedral=0.0, ao=0.04, cant_deg=0.0, root_x=0.02):
    """Add symmetric left/right faceted tapered fins extruded outward along +/-X.
    `root_x` sets the starting X offset (default 0.02 embeds inside hull with 4 cm clearance between caps)."""
    for side in (-1, 1):
        dir_v = V(side * cos(radians(cant_deg)), sin(radians(dihedral + cant_deg)), 0.0).normalized()
        up_n = V(-side * sin(radians(dihedral + cant_deg)), cos(radians(dihedral + cant_deg)), 0.0).normalized()
        r0 = V(side * root_x, y_base, z_center)
        t0 = r0 + dir_v * (span - root_x) + V(0.0, 0.0, -sweep)
        ht = thick * 0.5
        ht_tip = thick * 0.28
        root_ring = [
            r0 + V(0, ht, chord_root * 0.5),
            r0 + V(0, ht, -chord_root * 0.5),
            r0 + V(0, -ht, -chord_root * 0.5),
            r0 + V(0, -ht, chord_root * 0.5),
        ]
        tip_ring = [
            t0 + up_n * ht_tip + V(0, 0, chord_tip * 0.5),
            t0 + up_n * ht_tip + V(0, 0, -chord_tip * 0.5),
            t0 - up_n * ht_tip + V(0, 0, -chord_tip * 0.5),
            t0 - up_n * ht_tip + V(0, 0, chord_tip * 0.5),
        ]
        p.loft([root_ring, tip_ring], region, cap_start=True, cap_end=True, ao=ao * side)


def _dorsal_fin(p, x_off, y_base, z_center, height, chord_root, chord_tip, thick, region,
                *, sweep=0.0, lean_x=0.0, ao=0.05):
    """Add a vertical or canted faceted tail/dorsal fin along +Y."""
    ht = thick * 0.5
    ht_tip = thick * 0.28
    root_ring = [
        V(x_off - ht, y_base, z_center + chord_root * 0.5),
        V(x_off + ht, y_base, z_center + chord_root * 0.5),
        V(x_off + ht, y_base, z_center - chord_root * 0.5),
        V(x_off - ht, y_base, z_center - chord_root * 0.5),
    ]
    tx = x_off + lean_x
    ty = y_base + height
    tz = z_center - sweep
    tip_ring = [
        V(tx - ht_tip, ty, tz + chord_tip * 0.5),
        V(tx + ht_tip, ty, tz + chord_tip * 0.5),
        V(tx + ht_tip, ty, tz - chord_tip * 0.5),
        V(tx - ht_tip, ty, tz - chord_tip * 0.5),
    ]
    p.loft([root_ring, tip_ring], region, cap_start=True, cap_end=True, ao=ao)


def _cruciform_fins(p, cy, z_center, r_body, span, chord_root, chord_tip, thick, region,
                    *, sweep=0.0, x_config=False, ao=0.04):
    """Add 4 cruciform (+ or X) faceted missile fins around a fuselage axis at (0, cy, z)."""
    angles = [45, 135, 225, 315] if x_config else [0, 90, 180, 270]
    ht = thick * 0.5
    ht_tip = thick * 0.26
    for deg in angles:
        a = radians(deg)
        rad = V(cos(a), sin(a), 0.0)
        tan = V(-sin(a), cos(a), 0.0)
        r0 = V(0.0, cy, z_center) + rad * (r_body * 0.72)
        t0 = V(0.0, cy, z_center - sweep) + rad * (r_body + span)
        root_ring = [
            r0 + tan * ht + Z * (chord_root * 0.5),
            r0 + tan * ht - Z * (chord_root * 0.5),
            r0 - tan * ht - Z * (chord_root * 0.5),
            r0 - tan * ht + Z * (chord_root * 0.5),
        ]
        tip_ring = [
            t0 + tan * ht_tip + Z * (chord_tip * 0.5),
            t0 + tan * ht_tip - Z * (chord_tip * 0.5),
            t0 - tan * ht_tip - Z * (chord_tip * 0.5),
            t0 - tan * ht_tip + Z * (chord_tip * 0.5),
        ]
        p.loft([root_ring, tip_ring], region, cap_start=True, cap_end=True, ao=ao)


def _missile_nozzle(p, cy, z_rear, r_mount, r_throat, r_exit, length, *, glow='accent', n=8):
    """Faceted rocket/jet bell nozzle: single watertight shell folded inward at z_exit
    so the glowing inner throat floor sits cleanly recessed (0.24 * length inside mouth)."""
    z_exit = z_rear - length
    specs = [
        (z_rear + 0.06,          r_mount),
        (z_rear - length * 0.35, r_throat),
        (z_exit,                 r_exit),
        (z_exit,                 r_exit * 0.78),
        (z_exit + length * 0.24, r_exit * 0.64),
    ]
    rings = [
        [V(r * cos(k * 2 * pi / n), cy + r * sin(k * 2 * pi / n), z) for k in range(n)]
        for z, r in specs
    ]
    p.loft(rings, 'metal',
           band_regions=['metal', 'metal', 'metal', glow],
           band_ao=[-0.04, -0.04, 0.02, 0.22],
           cap_start=True, cap_end=True)


def _recessed_rect_duct(p, cx, cy, z_closed, z_mouth, hw, hh, *,
                        outer_region='metal', inner_region='eye',
                        wall_x=0.04, wall_y=0.03, recess_depth=0.14,
                        outer_ao=-0.04, inner_ao=-0.12):
    """Watertight rectangular intake or exhaust duct folded inward at z_mouth so the
    inner floor sits recessed behind the lip with zero raised plates or open rims."""
    dz = 1.0 if z_mouth > z_closed else -1.0
    z_floor = z_mouth - dz * recess_depth
    ihw, ihh = hw - wall_x, hh - wall_y
    fhw, fhh = ihw * 0.92, ihh * 0.92

    def rect(z, rx, ry):
        return [
            V(cx - rx, cy - ry, z),
            V(cx + rx, cy - ry, z),
            V(cx + rx, cy + ry, z),
            V(cx - rx, cy + ry, z),
        ]

    rings = [
        rect(z_closed, hw, hh),
        rect(z_mouth, hw, hh),
        rect(z_mouth, ihw, ihh),
        rect(z_floor, fhw, fhh),
    ]
    p.loft(rings, outer_region,
           band_regions=[outer_region, outer_region, inner_region],
           band_ao=[outer_ao, outer_ao + 0.03, inner_ao],
           cap_start=True, cap_end=True)


def _tri_quad(p, pts, region, away, ao=0.0):
    """Emit a non-planar quad as two explicit flat-shaded triangles (zero shared-normal folds)."""
    v0, v1, v2, v3 = (p.vert(pt) for pt in pts)
    p.face([v0, v1, v2], region, away_from=away, ao=ao)
    p.face([v0, v2, v3], region, away_from=away, ao=ao)


def _tri_loft(p, rings, region, *, tip_end=None, cap_start=False, cap_end=False, ao=0.0):
    """Loft rings using explicit flat-shaded triangles so twisted/faceted panels never share
    one averaged normal across a >10 deg diagonal fold."""
    v_rings = [[p.vert(pt) for pt in ring] for ring in rings]
    centers = [sum(ring, V(0, 0, 0)) / len(ring) for ring in rings]
    n = len(rings[0])
    for r in range(len(rings) - 1):
        mid = (centers[r] + centers[r + 1]) * 0.5
        a, b = v_rings[r], v_rings[r + 1]
        for k in range(n):
            kn = (k + 1) % n
            p.face([a[k], a[kn], b[kn]], region, away_from=mid, ao=ao)
            p.face([a[k], b[kn], b[k]], region, away_from=mid, ao=ao)
    if tip_end is not None:
        tip_v = p.vert(tip_end)
        mid = (centers[-1] + tip_end) * 0.5
        last = v_rings[-1]
        for k in range(n):
            p.face([last[k], last[(k + 1) % n], tip_v], region, away_from=mid, ao=ao)
    if cap_start:
        other = centers[1] if len(centers) > 1 else (tip_end if tip_end is not None else centers[0] + Y)
        p.face(list(v_rings[0]), region, toward=(centers[0] - other), ao=ao)
    if cap_end and tip_end is None:
        other = centers[-2] if len(centers) > 1 else centers[-1] - Y
        p.face(list(v_rings[-1]), region, toward=(centers[-1] - other), ao=ao)


def _clamp_ring(p, cy, z, r, width, region='metal', n=8, ao=0.06):
    """Bolted circumferential fuselage clamp band."""
    p.prism(V(0, cy, z - width * 0.5), V(0, cy, z + width * 0.5), r, r, n, region, up=Y, ao=ao)


# ---- 1. Hero Missile Evolution Ladder (T1 -> T5 + Turbo Booster) -----------------

def missile_t1_rocket(p):
    """Tier 1 Basic Field Rocket (Lv 0-9): clean white octagonal fuselage, dark seeker nose,
    bolted booster collar, twin umbilical raceways, compact stub stabilizers and flared nozzle."""
    cy = 0.24
    # Single continuous watertight body + ogive nosecone via band_regions (zero open seams!)
    p.tube([
        V(0, cy, -1.22),
        V(0, cy, -1.10),
        V(0, cy, 0.72),
        V(0, cy, 1.08),
        V(0, cy, 1.38),
        V(0, cy, 1.54),
    ], [0.165, 0.19, 0.19, 0.135, 0.062, 0.012], 8, 'primary',
           band_regions=['primary', 'primary', 'primary', 'eye', 'eye'],
           band_ao=[0.02, 0.02, 0.02, -0.04, -0.04],
           cap_start=True, cap_end=True)
    _clamp_ring(p, cy, 1.07, 0.148, 0.055, 'accent', ao=0.12)
    _clamp_ring(p, cy, 0.42, 0.205, 0.07, 'metal', ao=0.04)
    _clamp_ring(p, cy, -0.58, 0.205, 0.08, 'secondary', ao=0.02)
    _clamp_ring(p, cy, -1.12, 0.196, 0.10, 'metal', ao=-0.02)
    for sy in (-1, 1):
        p.box((0, cy + sy * 0.192, -0.18), (0.045, 0.036, 1.56), 'metal', ao=0.04)
    _cruciform_fins(p, cy, -1.04, 0.175, 0.075, 0.22, 0.12, 0.034, 'secondary', sweep=0.05, ao=0.04)
    _missile_nozzle(p, cy, -1.22, 0.155, 0.115, 0.148, 0.24)


def missile_t1_finned(p):
    """Tier 1 Evolved Finned Rocket (Lv 10-29): white aerospace body upgraded with 4 large
    swept tail stabilizer fins, reinforced aft booster skirt, forward guidance collar & nozzle."""
    cy = 0.48
    p.tube([
        V(0, cy, -1.32),
        V(0, cy, -1.12),
        V(0, cy, 0.78),
        V(0, cy, 1.18),
        V(0, cy, 1.50),
        V(0, cy, 1.68),
    ], [0.185, 0.21, 0.21, 0.148, 0.068, 0.012], 8, 'primary',
           band_regions=['primary', 'primary', 'primary', 'eye', 'eye'],
           band_ao=[0.02, 0.02, 0.02, -0.04, -0.04],
           cap_start=True, cap_end=True)
    _clamp_ring(p, cy, 1.17, 0.162, 0.065, 'accent', ao=0.14)
    _clamp_ring(p, cy, 0.74, 0.222, 0.09, 'secondary', ao=0.04)
    _clamp_ring(p, cy, -0.25, 0.222, 0.075, 'metal', ao=0.06)
    _clamp_ring(p, cy, -1.16, 0.225, 0.16, 'metal', ao=-0.02)
    for sy in (-1, 1):
        p.box((0, cy + sy * 0.214, -0.10), (0.05, 0.042, 1.72), 'metal', ao=0.05)
    _cruciform_fins(p, cy, -0.96, 0.195, 0.34, 0.56, 0.26, 0.044, 'secondary', sweep=0.22, x_config=True, ao=0.05)
    for deg in (45, 135, 225, 315):
        a = radians(deg)
        p.box((0.20 * cos(a), cy + 0.20 * sin(a), -0.98), (0.08, 0.08, 0.36), 'metal', ao=0.04)
    _missile_nozzle(p, cy, -1.32, 0.175, 0.125, 0.172, 0.28)


def missile_t2_ballistic(p):
    """Tier 2 Olive Military Ballistic Missile (Lv 30-49): heavier olive-drab warhead chassis,
    high-visibility yellow ordnance bands, forward steering canards, 4 cruciform rear fins and
    dual-stage booster collar."""
    cy = 0.56
    p.tube([
        V(0, cy, -1.62),
        V(0, cy, -1.32),
        V(0, cy, -0.42),
        V(0, cy, 0.85),
        V(0, cy, 1.38),
        V(0, cy, 1.78),
        V(0, cy, 1.98),
    ], [0.24, 0.28, 0.26, 0.26, 0.185, 0.088, 0.022], 8, 'primary', cap_start=True, cap_end=True, ao=0.03)
    p.prism(V(0, cy, 1.92), V(0, cy, 2.08), 0.044, 0.012, 6, 'metal', up=Y, ao=0.10)
    _clamp_ring(p, cy, 1.36, 0.205, 0.11, 'accent', ao=0.14)
    _clamp_ring(p, cy, -0.44, 0.285, 0.14, 'accent', ao=0.12)
    _clamp_ring(p, cy, 0.22, 0.276, 0.09, 'secondary', ao=0.02)
    _clamp_ring(p, cy, -1.36, 0.295, 0.18, 'metal', ao=-0.02)
    for sx in (-1, 1):
        p.box((sx * 0.260, cy, -0.18), (0.065, 0.075, 2.15), 'secondary', ao=0.04)
    for tz in (-0.75, 0.55):
        p.box((0, cy + 0.265, tz), (0.08, 0.085, 0.16), 'metal', ao=0.06)
    _cruciform_fins(p, cy, 0.96, 0.23, 0.21, 0.28, 0.12, 0.036, 'secondary', sweep=0.10, x_config=True, ao=0.06)
    _cruciform_fins(p, cy, -1.20, 0.25, 0.42, 0.68, 0.30, 0.054, 'secondary', sweep=0.22, x_config=True, ao=0.05)
    _missile_nozzle(p, cy, -1.62, 0.22, 0.155, 0.21, 0.32)


def missile_t3_cruise(p):
    """Tier 3 Winged Tactical Cruise Missile (Lv 50+, Arctic Submarine VLS): long white
    Tomahawk-style fuselage, glass terrain-guidance seeker nose, deployed mid-body swept wings,
    ventral turbofan air scoop, and X-tail control fins."""
    cy = 0.52
    p.tube([
        V(0, cy, -1.96),
        V(0, cy, -1.55),
        V(0, cy, 1.32),
        V(0, cy, 1.82),
        V(0, cy, 2.12),
        V(0, cy, 2.26),
    ], [0.165, 0.215, 0.215, 0.165, 0.095, 0.024], 8, 'primary',
           band_regions=['primary', 'primary', 'primary', 'secondary', 'secondary'],
           band_ao=[0.02, 0.02, 0.02, 0.04, 0.04],
           cap_start=True, cap_end=True)
    p.box((0, cy - 0.08, 2.00), (0.11, 0.08, 0.16), 'eye', ao=0.14)
    _clamp_ring(p, cy, 1.48, 0.228, 0.11, 'accent', ao=0.14)
    _clamp_ring(p, cy, -1.22, 0.228, 0.10, 'accent', ao=0.12)
    p.box((0, cy + 0.02, 0.08), (0.50, 0.24, 0.96), 'secondary', bevel=0.04, ao=0.03)
    _fin_pair(p, cy + 0.02, 0.05, span=1.42, chord_root=0.46, chord_tip=0.20,
              thick=0.055, region='primary', sweep=0.44, dihedral=-2.0, ao=0.05)
    for side in (-1, 1):
        p.box((side * 1.38, cy - 0.03, -0.39), (0.16, 0.042, 0.21), 'accent', ao=0.12)
    section(p, -0.125, 0.125, [(-1.42, cy - 0.14), (-0.78, cy - 0.14), (-0.78, cy - 0.35), (-1.28, cy - 0.33)],
            'metal', -0.04)
    _recessed_rect_duct(p, 0.0, cy - 0.255, z_closed=-0.92, z_mouth=-0.47, hw=0.14, hh=0.105,
                        outer_region='metal', inner_region='eye',
                        wall_x=0.032, wall_y=0.025, recess_depth=0.14,
                        outer_ao=-0.04, inner_ao=-0.12)
    _cruciform_fins(p, cy, -1.64, 0.175, 0.38, 0.44, 0.20, 0.038, 'secondary', sweep=0.18, x_config=True, ao=0.04)
    _missile_nozzle(p, cy, -1.96, 0.155, 0.12, 0.148, 0.26)


def missile_t4_hypersonic(p):
    """Tier 4 Delta-Wing Hypersonic Missile (Store Hero Showcase): wide swept delta-wing
    scramjet lifting body, dorsal spine ridge, chin intake splitter, twin canted stabilizers
    seated cleanly into the lifting hull, and glowing blue plasma afterburner nozzle."""
    cy = 0.56
    p.tube([
        V(0, cy, -2.18),
        V(0, cy, -1.65),
        V(0, cy, 0.40),
        V(0, cy, 1.55),
        V(0, cy, 2.28),
        V(0, cy, 2.62),
    ], [0.24, 0.30, 0.29, 0.23, 0.11, 0.02], 6, 'primary', cap_start=True, cap_end=True, ao=0.03)
    p.box((0, cy + 0.26, -0.18), (0.18, 0.14, 2.55), 'secondary', taper=(0.7, 0.85), ao=0.05)
    p.box((0, cy + 0.08, 1.88), (0.20, 0.12, 0.46), 'eye', taper=(0.5, 0.6), ao=0.12)
    _fin_pair(p, cy - 0.04, -0.42, span=1.88, chord_root=2.25, chord_tip=0.42,
              thick=0.085, region='primary', sweep=0.92, dihedral=-3.0, ao=0.05)
    for side in (-1, 1):
        p.box((side * 1.12, cy - 0.08, -1.48), (1.12, 0.065, 0.24), 'secondary', ao=-0.02)
        p.box((side * 1.84, cy - 0.13, -1.34), (0.09, 0.16, 0.50), 'metal', ao=0.06)
        # Canted twin tail fins rooted solidly INSIDE the fuselage/wing junction (y_base = cy - 0.04 -> 0 mm gap!)
        _dorsal_fin(p, side * 0.28, cy - 0.04, -1.68, height=0.78, chord_root=0.74, chord_tip=0.26,
                    thick=0.052, region='secondary', sweep=0.34, lean_x=side * 0.26, ao=0.06)
    section(p, -0.20, 0.20, [(-1.85, cy - 0.20), (0.30, cy - 0.20), (0.30, cy - 0.47), (-1.65, cy - 0.45)],
            'metal', -0.05)
    _recessed_rect_duct(p, 0.0, cy - 0.34, z_closed=0.10, z_mouth=0.76, hw=0.22, hh=0.135,
                        outer_region='metal', inner_region='eye',
                        wall_x=0.038, wall_y=0.032, recess_depth=0.18,
                        outer_ao=-0.05, inner_ao=-0.12)
    _clamp_ring(p, cy, -2.14, 0.275, 0.18, 'metal', n=8, ao=-0.02)
    _missile_nozzle(p, cy, -2.18, 0.24, 0.19, 0.23, 0.36, glow='accent', n=8)


def missile_t5_stealth(p):
    """Tier 5 Stealth Cruise Missile (World 4 Night Hero): chiseled diamond-faceted
    low-observable graphite hull with broad mid-value upper flank facets for grayscale clarity,
    swept internal-bay wings, V-tail, flush dorsal intake and amber optical sensor turret."""
    cy = 0.50
    stations = [
        (-2.05, 0.16, 0.13),
        (-1.45, 0.28, 0.20),
        (0.65, 0.33, 0.23),
        (1.65, 0.23, 0.16),
        (2.34, 0.03, 0.02),
    ]
    rings = []
    for z, rx, ry in stations:
        rings.append([
            V(0, cy + ry, z),
            V(rx * 0.72, cy + ry * 0.45, z),
            V(rx, cy - ry * 0.12, z),
            V(rx * 0.62, cy - ry, z),
            V(-rx * 0.62, cy - ry, z),
            V(-rx, cy - ry * 0.12, z),
            V(-rx * 0.72, cy + ry * 0.45, z),
        ])
    p.loft(rings, 'primary', cap_start=True, cap_end=True, ao=0.05)
    # Broad lighter-value upper dorsal deck plate (improves grayscale flank separation!)
    p.box((0, cy + 0.19, 0.35), (0.36, 0.08, 1.95), 'skin', taper=(0.65, 0.75), ao=0.06)
    # Watertight recessed forward-facing dorsal intake duct with bright light-steel ('skin') outer bezel
    # framing a pitch-black ('eye') 108 x 272 x 200 mm hollow throat (embedded 18 mm into deck, inner floor +4 mm clear)
    _recessed_rect_duct(p, 0.0, cy + 0.288, z_closed=-1.04, z_mouth=-0.22, hw=0.16, hh=0.076,
                        outer_region='skin', inner_region='eye',
                        wall_x=0.024, wall_y=0.022, recess_depth=0.20,
                        outer_ao=0.06, inner_ao=-0.14)
    p.box((0, cy - 0.10, 1.72), (0.14, 0.08, 0.22), 'accent', ao=0.20)
    _fin_pair(p, cy - 0.02, -0.10, span=1.56, chord_root=0.82, chord_tip=0.24,
              thick=0.056, region='secondary', sweep=0.60, dihedral=-4.0, ao=0.05)
    for side in (-1, 1):
        _dorsal_fin(p, side * 0.16, cy + 0.02, -1.68, height=0.62, chord_root=0.60, chord_tip=0.24,
                    thick=0.044, region='secondary', sweep=0.28, lean_x=side * 0.34, ao=0.06)
        # Compact crisp amber chine & wingtip accent trims
        p.box((side * 0.30, cy - 0.01, 0.52), (0.04, 0.036, 1.10), 'accent', ao=0.14)
        p.box((side * 1.48, cy - 0.12, -0.70), (0.14, 0.036, 0.22), 'accent', ao=0.14)
    # Closed recessed rectangular stealth exhaust (mouth at z=-2.27, glowing floor recessed 90 mm to z=-2.18)
    _recessed_rect_duct(p, 0.0, cy, z_closed=-1.96, z_mouth=-2.27, hw=0.18, hh=0.095,
                        outer_region='metal', inner_region='accent',
                        wall_x=0.042, wall_y=0.028, recess_depth=0.09,
                        outer_ao=-0.04, inner_ao=0.24)


def booster_turbo(p):
    """Auxiliary Turbojet Booster Pod (LV 0/4 sidebar Gem unlock): closed faceted radial
    jet engine with seamless intake collar, compressor blades, hazard-striped cowling,
    external fuel pipes, cleanly stacked pedestal legs (zero underside overlaps) & exhaust."""
    cy = 0.50
    # Continuous watertight outer cowling folded inward into a recessed dark intake throat (z=0.56 -> 0.40)
    n_cowl = 10
    cowl_specs = [
        (-0.58, 0.30),
        (-0.40, 0.42),
        (0.36, 0.44),
        (0.56, 0.39),  # outer mouth rim
        (0.56, 0.33),  # turned-inward intake lip
        (0.40, 0.31),  # recessed dark throat floor (closed by manifold cap_end=True)
    ]
    cowl_rings = [
        [V(r * cos(k * 2 * pi / n_cowl), cy + r * sin(k * 2 * pi / n_cowl), z) for k in range(n_cowl)]
        for z, r in cowl_specs
    ]
    p.loft(cowl_rings, 'primary',
           band_regions=['primary', 'primary', 'primary', 'primary', 'eye'],
           band_ao=[0.02, 0.02, 0.02, 0.04, -0.10],
           cap_start=True, cap_end=True)
    # Spinner hub seated into z=0.40 recessed floor, cone tip cleanly visible inside mouth
    p.prism(V(0, cy, 0.38), V(0, cy, 0.59), 0.11, 0.025, 8, 'metal', up=Y, ao=0.10)
    # Six compressor fan blades recessed behind z=0.56 lip and proud in front of z=0.40 throat floor
    # (r = 0.10..0.32 seats inside r=0.11 hub & r=0.31 wall with 22 deg clearance between adjacent blades!)
    for k in range(6):
        a = k * pi / 3
        d = V(cos(a), sin(a), 0)
        t = V(-sin(a), cos(a), 0)
        p.box(V(0, cy, 0.48) + d * 0.21, (0.068, 0.22, 0.06), 'metal', up=d, right=t, ao=0.08)
    _clamp_ring(p, cy, 0.28, 0.46, 0.12, 'accent', n=10, ao=0.14)
    _clamp_ring(p, cy, -0.24, 0.45, 0.11, 'secondary', n=10, ao=0.04)
    for side in (-1, 1):
        p.prism(V(side * 0.44, cy + 0.08, -0.34), V(side * 0.44, cy + 0.08, 0.28),
                0.048, 0.048, 6, 'metal', up=Y, ao=0.06)
        # Mounting legs sit ON TOP of base skid (y = 0.06..0.34 -> overlaps cleanly, zero coplanar y=0!)
        p.box((side * 0.36, 0.20, 0.0), (0.14, 0.28, 0.58), 'metal', bevel=0.02, ao=-0.04)
    p.box((0, 0.04, 0.0), (0.88, 0.08, 0.72), 'secondary', bevel=0.015, ao=-0.06)
    _missile_nozzle(p, cy, -0.58, 0.29, 0.21, 0.27, 0.26, glow='accent', n=10)


# ---- 2. Multi-Domain Launch Platforms (Land, Sea & Air) --------------------------

def humvee_launcher(p):
    """Desert Armored 4x4 Missile Rail Launcher (World 1 Hub & Launchpad): convex lower
    armored hull + convex upper cab (zero concave cap inversions), seated front bumper &
    bullbar, slatted grille, split windscreen, 4 dished treaded tires, flush tailgate spare
    wheel, twin whip antennas, turntable pedestal & seated hydraulic missile launch rail."""
    block(p, -0.94, 0.94, 0.44, 0.92, -2.18, 2.18, 'secondary', -0.05)
    # Split into TWO strictly convex sections so all end-caps have 100% outward normals!
    section(p, -1.04, 1.04, [(-2.15, 0.88), (1.06, 0.88), (1.06, 1.26), (-2.15, 1.26)], 'primary', 0.02)
    section(p, -1.03, 1.03, [(-0.92, 1.20), (1.04, 1.20), (0.88, 1.88), (-0.75, 1.88)], 'primary', 0.03)
    # Sloped armoured bonnet & louvered radiator hood (bottom at 0.85 avoids coplanar 0.88 overlap)
    section(p, -0.96, 0.96, [(1.00, 0.85), (2.22, 0.85), (2.16, 1.32), (1.00, 1.44)], 'primary', 0.04)
    p.box((0, 1.39, 1.62), (0.88, 0.08, 0.42), 'metal', up=V(0, 1, 0.10).normalized(), ao=-0.04)
    block(p, -0.68, 0.68, 0.96, 1.28, 2.16, 2.26, 'metal', -0.04)
    for k in range(5):
        kx = -0.54 + k * 0.27
        block(p, kx - 0.04, kx + 0.04, 0.98, 1.26, 2.22, 2.29, 'secondary', 0.04)
    # Seated front bumper + steel frame mounts extending solidly into hull (0 mm gap!)
    p.box((0, 0.68, 2.22), (2.06, 0.22, 0.28), 'metal', bevel=0.02, ao=-0.02)
    p.box((0, 1.24, 2.28), (1.20, 0.06, 0.08), 'metal', ao=0.04)
    for sx in (-1, 1):
        rod(p, (sx * 0.58, 0.72, 2.28), (sx * 0.58, 1.32, 2.28), 0.034, 'metal', n=5)
        rod(p, (sx * 0.58, 1.24, 2.28), (sx * 0.58, 1.24, 2.10), 0.030, 'metal', n=5)
        p.prism(V(sx * 0.80, 1.14, 2.12), V(sx * 0.80, 1.14, 2.24), 0.11, 0.11, 8, 'accent', up=Y, ao=0.16)
        p.box((sx * 0.78, 0.70, 2.34), (0.10, 0.14, 0.18), 'metal', ao=0.06)
        rod(p, (sx * 0.98, 1.56, 0.86), (sx * 1.24, 1.62, 0.86), 0.020, 'metal', n=4)
        p.box((sx * 1.22, 1.64, 0.86), (0.06, 0.22, 0.12), 'metal', ao=0.06)
        for wz in (-1.45, 1.45):
            wheel(p, sx * 0.94, 0.48, wz, 0.48, 0.34, region='eye', n=10, hub_side=sx)
            p.box((sx * 1.04, 0.94, wz), (0.28, 0.10, 1.08), 'primary', bevel=0.02, ao=0.04)
        for dz in (0.38, -0.32):
            p.box((sx * 1.03, 1.48, dz), (0.06, 0.42, 0.56), 'eye', ao=-0.06)
            p.box((sx * 1.03, 1.12, dz), (0.07, 0.06, 0.16), 'metal', ao=0.08)
        p.box((sx * 0.84, 1.06, -2.15), (0.18, 0.12, 0.10), 'accent', ao=0.12)
        rod(p, (sx * 0.92, 1.18, -2.08), (sx * 0.96, 2.52, -2.14), 0.020, 'metal', n=4)
    p.box((0, 1.62, 0.98), (1.76, 0.44, 0.08), 'eye', up=V(0, 1, -0.26).normalized(), right=X, ao=0.04)
    p.box((0, 1.62, 1.01), (0.10, 0.46, 0.09), 'primary', up=V(0, 1, -0.26).normalized(), right=X, ao=0.06)
    p.box((0, 1.90, 0.08), (1.96, 0.09, 1.56), 'primary', bevel=0.02, ao=0.05)
    p.prism(V(0, 1.92, 0.12), V(0, 2.02, 0.12), 0.42, 0.38, 8, 'secondary', up=X, ao=0.06)
    # Rear spare tire mounted flush into tailgate (z = -2.12..-2.42; hub overlaps into tire, zero coplanar caps!)
    p.prism(V(0, 0.94, -2.12), V(0, 0.94, -2.42), 0.40, 0.40, 10, 'eye', up=Y, ao=-0.04)
    p.prism(V(0, 0.94, -2.38), V(0, 0.94, -2.45), 0.24, 0.21, 8, 'secondary', up=Y, ao=0.04)
    p.prism(V(0, 0.94, -2.40), V(0, 0.94, -2.48), 0.11, 0.08, 6, 'metal', up=Y, ao=0.08)
    # Turntable pedestal + trunnion yoke + seated launch rail (0 mm gap, non-coplanar base!)
    p.prism(V(0, 1.15, -1.42), V(0, 1.72, -1.42), 0.56, 0.48, 8, 'metal', up=X, ao=0.02)
    p.box((0, 1.78, -1.40), (0.58, 0.28, 0.34), 'metal', ao=0.03)
    with p.placed(Matrix.Translation(V(0, 1.88, -1.36)) @ Matrix.Rotation(radians(-34), 4, 'X')):
        p.box((0, 0, 0.12), (0.52, 0.14, 2.48), 'metal', bevel=0.02, ao=0.04)
        for sx in (-0.24, 0.24):
            p.box((sx, 0.16, 0.12), (0.07, 0.24, 2.44), 'secondary', ao=0.05)
        for rz in (-0.75, 0.15, 0.95):
            p.box((0, 0.26, rz), (0.48, 0.07, 0.14), 'accent', ao=0.08)
        p.box((0, 0.12, -1.15), (0.56, 0.34, 0.08), 'metal', ao=-0.04)
    # Twin hydraulic elevation pistons anchored solidly into hull deck & rail beam
    for sx in (-0.22, 0.22):
        rod(p, (sx, 1.20, -1.04), (sx, 2.26, -0.78), 0.048, 'metal', n=6)


def mlrs_truck(p):
    """6x6 Heavy MLRS Rocket Truck (World 1 Hero & Enemy Target TG-73): armored forward cab,
    seated front bumper/mirrors/headlamps (0 mm gaps), vertical exhaust stack, 3 heavy wheel
    axles, hydraulic outriggers, rotating launcher turret and elevated 6-cell armored pod."""
    block(p, -0.68, 0.68, 0.58, 0.96, -3.18, 3.10, 'metal', -0.06)
    section(p, -1.18, 1.18, [(1.12, 0.92), (3.12, 0.92), (3.16, 1.68), (2.82, 2.66), (1.12, 2.66)],
            'primary', 0.03)
    p.box((0, 2.69, 1.98), (2.28, 0.10, 1.72), 'primary', bevel=0.02, ao=0.06)
    p.prism(V(0.45, 2.72, 1.95), V(0.45, 2.84, 1.95), 0.34, 0.32, 8, 'secondary', up=X, ao=0.05)
    p.prism(V(-1.12, 1.08, 1.04), V(-1.12, 2.92, 1.04), 0.085, 0.075, 6, 'metal', up=X, ao=0.04)
    p.box((0, 2.18, 2.99), (2.06, 0.56, 0.08), 'eye', up=V(0, 1, -0.28).normalized(), right=X, ao=0.04)
    p.box((0, 2.18, 3.02), (0.10, 0.58, 0.09), 'primary', up=V(0, 1, -0.28).normalized(), right=X, ao=0.06)
    block(p, -0.84, 0.84, 1.06, 1.56, 3.10, 3.20, 'metal', -0.05)
    for k in range(4):
        y = 1.12 + k * 0.12
        block(p, -0.78, 0.78, y, y + 0.045, 3.17, 3.23, 'secondary', 0.04)
    # Front bumper seated deeply into chassis & cab underside (z=3.02..3.28 -> 0 mm gap!)
    p.box((0, 0.84, 3.15), (2.38, 0.28, 0.28), 'metal', bevel=0.02, ao=-0.02)
    for sx in (-1, 1):
        # Headlamps seated into front cab fascia (z=3.10..3.20)
        p.box((sx * 1.02, 1.24, 3.15), (0.22, 0.16, 0.12), 'accent', ao=0.16)
        p.box((sx * 1.17, 2.14, 2.16), (0.06, 0.50, 0.86), 'eye', ao=-0.04)
        # Side mirrors firmly anchored inside cab flank (sx*1.10 -> sx*1.39)
        rod(p, (sx * 1.10, 2.26, 2.74), (sx * 1.40, 2.34, 2.74), 0.024, 'metal', n=4)
        p.box((sx * 1.38, 2.28, 2.74), (0.06, 0.28, 0.14), 'metal', ao=0.06)
        for wz in (2.18, -1.18, -2.42):
            # cy=0.53259 compensates 10-gon flat bottom (0.56*cos(pi/10)=0.53259) so all 6 tires share Y=0.0000 with outriggers!
            wheel(p, sx * 1.06, 0.53259, wz, 0.56, 0.40, region='eye', n=10, hub_side=sx)
            p.box((sx * 1.10, 1.20, wz), (0.46, 0.09, 1.18), 'primary', bevel=0.02, ao=0.03)
        p.prism(V(sx * 0.86, 0.84, -0.18), V(sx * 0.86, 0.84, 0.82), 0.26, 0.26, 8, 'secondary', up=Y, ao=-0.04)
        p.box((sx * 0.96, 0.50, -3.08), (0.22, 0.88, 0.22), 'metal', ao=-0.04)
        p.box((sx * 0.96, 0.04, -3.08), (0.38, 0.08, 0.38), 'secondary', ao=-0.06)
        # Rear tail lamps seated into flatbed rear fascia (z=-3.16..-3.26)
        p.box((sx * 0.92, 1.04, -3.21), (0.22, 0.12, 0.10), 'accent', ao=0.14)
    block(p, -1.18, 1.18, 0.92, 1.16, -3.22, 1.04, 'secondary', -0.02)
    block(p, -1.14, 1.14, 1.14, 2.48, 0.86, 1.02, 'metal', 0.02)
    p.prism(V(0, 1.12, -1.48), V(0, 1.76, -1.48), 0.92, 0.82, 8, 'metal', up=X, ao=0.02)
    p.box((0, 1.92, -1.44), (1.36, 0.64, 0.64), 'metal', ao=0.02)
    with p.placed(Matrix.Translation(V(0, 2.60, -1.42)) @ Matrix.Rotation(radians(-36), 4, 'X')):
        # Main pod body ends at z=1.62 so the 6 front cells are genuinely recessed 100 mm behind z=1.75!
        p.box((0, 0, 0.05), (1.92, 1.24, 3.14), 'primary', bevel=0.06, ao=0.04)
        for rz in (-1.22, -0.25, 0.72, 1.52):
            p.box((0, 0, rz), (1.98, 1.30, 0.14), 'secondary', ao=0.05)
        for sx in (-0.97, 0.97):
            p.box((sx, 0.0, 0.24), (0.06, 0.54, 1.68), 'metal', ao=-0.02)
        # Dark recessed launch-cell backplate (z=1.61..1.65 -> visible floor at z=1.65, 100 mm behind rim!)
        p.box((0, 0, 1.63), (1.80, 1.12, 0.04), 'eye', ao=-0.12)
        # Connected 3x2 recessed cell grid frame (front at z=1.75; vertical bars stepped 1 cm to avoid coplanar overlaps!)
        for fy in (-0.56, 0.0, 0.56):
            p.box((0.0, fy, 1.69), (1.86, 0.10, 0.12), 'metal', ao=0.04)
        for fx in (-0.87, -0.29, 0.29, 0.87):
            p.box((fx, 0.0, 1.67), (0.10, 1.16, 0.14), 'metal', ao=0.04)
        for cx in (-0.58, 0.0, 0.58):
            for cy_c in (-0.28, 0.28):
                p.box((cx, cy_c, -1.51), (0.38, 0.38, 0.08), 'eye', ao=-0.10)
    for sx in (-0.64, 0.64):
        rod(p, (sx, 1.12, -0.72), (sx, 2.58, -0.44), 0.070, 'metal', n=6)


def sub_vls_deck(p):
    """Surfaced Ballistic-Missile Submarine VLS Launch Deck (World 2 Arctic Hub & Launchpad):
    sleek ~18.5 m faceted nuclear boomer hull with hull-conformed waterline band, seated deck
    fittings, tapered sail with diving planes & periscopes, plus 4 VLS silos where tube #1 is
    a genuine recessed hollow launch tube with a seated hinged blast hatch. Waterline Y = 1.05."""
    stations = [
        (-9.2, 0.58, 1.06, 0.52),
        (-7.2, 1.48, 1.34, 0.98),
        (-3.6, 2.02, 1.50, 1.22),
        (4.2, 2.02, 1.50, 1.22),
        (7.2, 1.46, 1.38, 1.02),
        (9.2, 0.46, 1.18, 0.48),
    ]
    rings = []
    for z, rx, cy, ry in stations:
        rings.append([
            V(-rx * 0.62, cy + ry, z),
            V(rx * 0.62, cy + ry, z),
            V(rx, cy + ry * 0.25, z),
            V(rx * 0.84, cy - ry * 0.75, z),
            V(rx * 0.45, max(0.0, cy - ry), z),
            V(-rx * 0.45, max(0.0, cy - ry), z),
            V(-rx * 0.84, cy - ry * 0.75, z),
            V(-rx, cy + ry * 0.25, z),
        ])
    p.loft(rings, 'primary', cap_start=True, cap_end=True, ao=0.04)
    # Conformed waterline stripe along parallel midbody (authoring y=1.32..1.48 -> exported y=1.04..1.20, meeting 1.05m waterline!)
    for sx in (-1, 1):
        p.box((sx * 1.91, 1.40, 0.30), (0.20, 0.16, 7.60), 'accent', ao=0.02)
    # Raised flat ballistic-missile turtleback casing deck + flank vents
    block(p, -1.24, 1.24, 2.48, 2.94, -5.85, 4.95, 'secondary', 0.04)
    for sx in (-1, 1):
        for vz in (-4.8, -3.2, -1.6, 0.0, 1.6, 3.2):
            p.box((sx * 1.24, 2.74, vz), (0.06, 0.16, 0.72), 'metal', ao=-0.04)
        # Forward deck bollards deeply rooted into the curved bow hull (y = 2.05..2.74 -> 0 mm gap!)
        for bz in (5.45, 6.45):
            p.prism(V(sx * 0.64, 2.05, bz), V(sx * 0.64, 2.76, bz), 0.085, 0.085, 6, 'metal', up=X, ao=0.06)
    # Forward tapered conning tower / sail
    outline = [(-0.74, -1.45), (0.74, -1.45), (0.84, 0.40), (0.56, 1.68), (-0.56, 1.68), (-0.84, 0.40)]
    sail_rings = [
        [V(x, 2.66, z + 3.75) for x, z in outline],
        [V(x * 0.88, 5.26, z * 0.92 + 3.75) for x, z in outline],
    ]
    p.loft(sail_rings, 'primary', cap_start=True, cap_end=True, ao=0.05)
    p.box((0, 5.28, 3.85), (1.42, 0.10, 2.65), 'metal', bevel=0.02, ao=0.06)
    _fin_pair(p, 4.24, 4.05, span=2.15, chord_root=1.10, chord_tip=0.52,
              thick=0.14, region='secondary', sweep=0.24, ao=0.05)
    # Bridge window straddling sloped sail nose (z_front ≈ 5.317 at y=4.84): embedded 22 cm, proud 6 cm
    p.box((0, 4.84, 5.24), (0.86, 0.34, 0.28), 'eye', ao=0.12)
    for sx in (-1, 1):
        p.box((sx * 0.78, 4.62, 4.25), (0.08, 0.44, 1.05), 'skin', ao=0.08)
    rod(p, (-0.18, 5.24, 4.28), (-0.18, 6.95, 4.28), 0.078, 'metal', n=6)
    rod(p, (0.22, 5.24, 3.85), (0.22, 6.45, 3.85), 0.088, 'metal', n=6)
    p.box((0.22, 6.46, 3.85), (0.58, 0.16, 0.16), 'accent', ao=0.14)
    rod(p, (0.0, 5.24, 3.12), (0.0, 6.08, 3.12), 0.11, 'metal', n=6)
    # 4 Vertical Launch System (VLS) silos: tube #1 is a single continuous closed 8-sided ring loft!
    for idx, sz in enumerate((0.85, -0.85, -2.55, -4.25)):
        if idx == 0:
            # Single closed watertight octagonal ring wall (zero butt-joint overlaps, true 26 cm recess!)
            n_seg = 8
            r_in, r_out = 0.48, 0.72
            torus_rings = []
            for k in range(n_seg + 1):
                a = (k % n_seg) * 2 * pi / n_seg
                ca, sa = cos(a), sin(a)
                torus_rings.append([
                    V(r_in * ca, 2.90, sz + r_in * sa),
                    V(r_out * ca, 2.90, sz + r_out * sa),
                    V(r_out * ca, 3.24, sz + r_out * sa),
                    V(r_in * ca, 3.24, sz + r_in * sa),
                ])
            p.loft(torus_rings, 'metal', cap_start=False, cap_end=False, ao=0.06)
            # Dark recessed launch-tube interior floor seated at deck level (26 cm below rim!)
            p.prism(V(0, 2.88, sz), V(0, 2.98, sz), 0.52, 0.52, 8, 'eye', up=X, ao=-0.14)
            # Glowing perimeter launch beacons seated on coaming top (y = 3.22..3.29)
            for k in range(6):
                a = k * pi / 3
                p.box((0.60 * cos(a), 3.255, sz + 0.60 * sin(a)), (0.11, 0.08, 0.11), 'accent', ao=0.22)
            # Solid hinge knuckle connecting starboard coaming rim to open hatch lid (0 mm gap!)
            p.box((0.72, 3.14, sz), (0.18, 0.22, 0.30), 'metal', ao=0.04)
            with p.placed(Matrix.Translation(V(0.70, 3.20, sz)) @ Matrix.Rotation(radians(-74), 4, 'Z')):
                p.prism(V(-0.64, 0.0, 0.0), V(-0.64, 0.14, 0.0), 0.66, 0.64, 10, 'skin', up=X, ao=0.08)
                p.box((-0.64, 0.13, 0.0), (0.64, 0.10, 0.14), 'metal', ao=0.08)
            rod(p, (0.76, 2.88, sz), (0.84, 3.66, sz), 0.048, 'metal', n=5)
        else:
            p.prism(V(0, 2.89, sz), V(0, 3.18, sz), 0.72, 0.68, 10, 'metal', up=X, ao=0.08)
            p.prism(V(0, 3.14, sz), V(0, 3.28, sz), 0.64, 0.60, 10, 'skin', up=X, ao=0.06)
            p.box((0, 3.29, sz), (0.50, 0.06, 0.10), 'metal', ao=0.08)
    _dorsal_fin(p, 0.0, 1.72, -8.05, height=1.94, chord_root=1.75, chord_tip=0.78,
                thick=0.14, region='secondary', sweep=0.40, ao=0.05)
    _fin_pair(p, 1.24, -7.85, span=1.55, chord_root=1.05, chord_tip=0.52,
              thick=0.12, region='secondary', sweep=0.26, ao=0.04)


def jet_fighter(p):
    """Swept-Wing Modern Strike Fighter (World 4 Air-Launch & Enemy Air Target): single
    continuous watertight fuselage+radome tube (zero nose seam!), bubble canopy, LERX
    strakes, chin intake, swept wings with seated pylons & wingtip missiles, tall tail fin,
    stabilators, afterburner nozzle & seated tricycle landing gear (0 mm gaps)."""
    cy = 1.62
    # Single continuous fuselage + nose radome tube via band_regions (zero open nose seam!)
    p.tube([
        V(0, cy - 0.06, -4.85),
        V(0, cy, -3.20),
        V(0, cy + 0.04, 0.60),
        V(0, cy + 0.02, 2.75),
        V(0, cy - 0.05, 4.35),
        V(0, cy - 0.08, 5.25),
        V(0, cy - 0.10, 5.82),
    ], [0.48, 0.66, 0.70, 0.54, 0.32, 0.15, 0.02], 8, 'primary',
           band_regions=['primary', 'primary', 'primary', 'primary', 'secondary', 'secondary'],
           band_ao=[0.03, 0.03, 0.03, 0.03, 0.04, 0.04],
           cap_start=True, cap_end=True)
    rod(p, (0, cy - 0.10, 5.65), (0, cy - 0.10, 6.22), 0.020, 'metal', n=4)
    canopy_rings = [
        [V(-0.36, cy + 0.28, 1.15), V(0.36, cy + 0.28, 1.15), V(0.30, cy + 0.64, 1.55), V(-0.30, cy + 0.64, 1.55)],
        [V(-0.40, cy + 0.28, 2.35), V(0.40, cy + 0.28, 2.35), V(0.26, cy + 0.88, 2.45), V(-0.26, cy + 0.88, 2.45)],
        [V(-0.30, cy + 0.24, 3.45), V(0.30, cy + 0.24, 3.45), V(0.15, cy + 0.58, 3.35), V(-0.15, cy + 0.58, 3.35)],
    ]
    _tri_loft(p, canopy_rings, 'eye', cap_start=True, cap_end=True, ao=0.14)
    p.box((0, cy + 0.60, 2.88), (0.68, 0.10, 0.10), 'metal', ao=0.06)
    p.box((0, cy + 0.50, -1.10), (0.50, 0.40, 4.25), 'secondary', taper=(0.75, 0.85), ao=0.04)
    _fin_pair(p, cy + 0.02, 1.72, span=1.18, chord_root=2.35, chord_tip=0.45,
              thick=0.12, region='primary', sweep=0.72, dihedral=0.0, ao=0.05, root_x=0.08)
    section(p, -0.43, 0.43, [(-2.4, cy - 0.28), (1.10, cy - 0.28), (1.10, cy - 0.78), (-2.1, cy - 0.74)],
            'secondary', -0.04)
    _recessed_rect_duct(p, 0.0, cy - 0.54, z_closed=0.80, z_mouth=1.74, hw=0.46, hh=0.25,
                        outer_region='secondary', inner_region='eye',
                        wall_x=0.075, wall_y=0.06, recess_depth=0.26,
                        outer_ao=-0.04, inner_ao=-0.14)
    _fin_pair(p, cy - 0.02, -0.35, span=4.25, chord_root=3.15, chord_tip=0.92,
              thick=0.14, region='primary', sweep=1.45, dihedral=-2.0, ao=0.04, root_x=0.16)
    _fin_pair(p, cy - 0.06, -3.85, span=2.05, chord_root=1.35, chord_tip=0.45,
              thick=0.09, region='secondary', sweep=0.68, dihedral=-4.0, ao=0.04, root_x=0.10)
    for side in (-1, 1):
        # Wingtip rails & missiles seated firmly into wingtip (side*4.18 overlaps span 4.25!)
        p.box((side * 4.22, cy - 0.14, -1.78), (0.16, 0.12, 1.66), 'metal', ao=0.06)
        p.prism(V(side * 4.30, cy - 0.14, -2.42), V(side * 4.30, cy - 0.14, -0.82),
                0.065, 0.065, 6, 'skin', up=Y, ao=0.08)
        p.prism(V(side * 4.30, cy - 0.14, -0.86), V(side * 4.30, cy - 0.14, -0.58),
                0.065, 0.015, 6, 'accent', up=Y, ao=0.18)
        # Under-wing missile pylons seated UP into wing underside (y = cy-0.06 -> 0 mm gap!)
        p.box((side * 1.92, cy - 0.28, -0.68), (0.15, 0.48, 1.42), 'metal', ao=-0.04)
        p.box((side * 1.92, cy - 0.51, -0.68), (0.20, 0.10, 1.48), 'accent', ao=0.10)
        p.box((side * 0.46, cy - 0.52, 1.32), (0.06, 0.16, 0.24), 'accent', ao=0.14)
        # Main landing gear struts seated deeply into fuselage/wing root & wheel hub;
        # wheel cy=0.35391 compensates 8-gon chord vs nose wheel (r=0.28) so all 3 tires share Y=0.0000!
        rod(p, (side * 0.88, cy - 0.02, -0.65), (side * 1.04, 0.35391, -0.78), 0.068, 'metal', n=5)
        rod(p, (side * 0.48, cy - 0.12, -0.15), (side * 1.02, 0.52, -0.74), 0.048, 'metal', n=4)
        wheel(p, side * 1.06, 0.35391, -0.78, 0.36, 0.22, region='eye', n=8, hub_side=side)
    # Nose gear strut seated deeply into forward fuselage (cy - 0.20) & wheel axle
    rod(p, (0, cy - 0.20, 2.85), (0, 0.28, 3.05), 0.058, 'metal', n=5)
    wheel(p, 0.0, 0.28, 3.05, 0.28, 0.18, region='eye', n=8)
    _dorsal_fin(p, 0.0, cy + 0.32, -3.55, height=2.35, chord_root=2.15, chord_tip=0.72,
                thick=0.12, region='primary', sweep=0.92, ao=0.05)
    p.box((0, cy + 2.15, -4.18), (0.14, 0.32, 0.92), 'accent', ao=0.12)
    _missile_nozzle(p, cy - 0.06, -4.85, 0.46, 0.36, 0.42, 0.68, glow='accent', n=10)


# ---- 3. Hero Modern Naval & Air-Defense Targets ----------------------------------

def destroyer_vls(p):
    """Guided-Missile VLS Destroyer (Hero Naval Target & Sea-Launch Platform, ~18 m scaled):
    raked stealth bow hull with conformed midbody waterline stripe, deck gun, seated 16-cell
    VLS deck block, stepped bridge with AEGIS radar panels, CIWS dome, twin funnels, seated
    radar mast & bar, and aft helipad. Waterline Y = 0.95."""
    hull = [
        (-8.6, 1.55, 1.95, 0.18),
        (-4.5, 1.95, 2.02, 0.0),
        (1.5, 1.98, 2.12, 0.0),
        (5.5, 1.38, 2.38, 0.08),
        (7.8, 0.52, 2.68, 0.45),
    ]
    stations = []
    for z, half, deck, keel in hull:
        stations.append((z, [
            V(0, keel, z),
            V(half * 0.80, keel + 0.68, z),
            V(half, deck, z),
            V(-half, deck, z),
            V(-half * 0.80, keel + 0.68, z),
        ]))
    bow = V(0, 2.86, 9.15)
    roles = ['metal', 'primary', 'secondary', 'primary', 'metal']
    for (za, a), (zb, b) in zip(stations, stations[1:]):
        axis = V(0, 1.0, (za + zb) / 2)
        for k, role in enumerate(roles):
            _tri_quad(p, [a[k], a[(k + 1) % 5], b[(k + 1) % 5], b[k]], role, axis, ao=0.02 if role == 'secondary' else 0.0)
    last = stations[-1][1]
    for k, role in enumerate(roles):
        p.face([p.vert(last[k]), p.vert(last[(k + 1) % 5]), p.vert(bow)], role, away_from=V(0, 1.2, 7.2))
    p.face([p.vert(v) for v in stations[0][1]], 'primary', toward=-Z)
    # Conformed waterline stripe along parallel midbody (z = -4.5..+1.5 -> embedded 0 mm gap!)
    for sx in (-1, 1):
        p.box((sx * 1.62, 0.96, -1.50), (0.20, 0.16, 6.00), 'accent', ao=-0.02)
        p.box((sx * 0.84, 2.02, 6.68), (0.24, 0.24, 0.30), 'metal', ao=-0.06)
    p.box((0, 2.48, 6.25), (0.74, 0.62, 1.08), 'primary', bevel=0.06, ao=0.05)
    p.prism(V(0, 2.62, 6.68), V(0, 2.74, 8.18), 0.068, 0.054, 6, 'metal', up=Y, cap_start=True)
    # Raised 16-cell VLS block seated cleanly into deck & 16 hatch tiles embedded 2 cm deep (0 mm gap!)
    block(p, -0.92, 0.92, 2.12, 2.52, 3.45, 5.18, 'metal', 0.04)
    for gx in (-0.60, -0.20, 0.20, 0.60):
        for gz in (3.72, 4.12, 4.52, 4.92):
            p.box((gx, 2.53, gz), (0.30, 0.06, 0.30), 'skin', ao=0.04)
    section(p, -1.42, 1.42, [(-0.85, 2.02), (3.15, 2.02), (2.75, 4.35), (-0.85, 4.35)], 'primary', 0.04)
    section(p, -1.16, 1.16, [(-0.45, 4.30), (2.52, 4.30), (2.28, 5.38), (-0.45, 5.38)], 'primary', 0.05)
    p.box((0, 4.94, 2.38), (2.06, 0.38, 0.10), 'eye', up=V(0, 1, -0.22).normalized(), right=X, ao=0.10)
    for sx in (-1, 1):
        p.box((sx * 1.16, 4.95, 1.45), (0.08, 0.34, 1.35), 'eye', ao=0.08)
        p.box((sx * 1.38, 4.62, 1.85), (0.58, 0.28, 0.72), 'secondary', ao=0.04)
        p.box((sx * 1.42, 3.55, 1.68), (0.08, 0.64, 0.76), 'secondary', ao=0.04)
        p.box((sx * 1.45, 3.55, 1.68), (0.05, 0.50, 0.60), 'skin', ao=0.08)
        p.box((sx * 0.85, 3.65, 2.91), (0.68, 0.64, 0.10), 'secondary', ao=0.04)
        p.box((sx * 0.85, 3.65, 2.95), (0.54, 0.50, 0.06), 'skin', ao=0.08)
    p.prism(V(0, 4.28, 2.84), V(0, 4.96, 2.84), 0.24, 0.22, 8, 'skin', up=X, ao=0.10)
    p.prism(V(0, 4.92, 2.84), V(0, 5.18, 2.84), 0.22, 0.06, 8, 'skin', up=X, ao=0.12)
    # Tall raked radar mast + yardarms + seated radar bar (overlapping mast top y = 8.175!)
    p.box((0, 6.72, 0.95), (0.66, 2.90, 0.72), 'secondary', taper=(0.48, 0.48), ao=0.05)
    p.box((0, 7.15, 0.95), (2.35, 0.12, 0.14), 'metal', ao=0.08)
    p.box((0, 8.21, 0.95), (1.35, 0.18, 0.22), 'accent', ao=0.14)
    p.prism(V(0, 5.32, 1.85), V(0, 5.88, 1.85), 0.36, 0.24, 8, 'skin', up=X, ao=0.10)
    for fz, fh in ((-1.75, 4.65), (-4.15, 4.25)):
        section(p, -0.96, 0.96, [(fz - 0.85, 1.98), (fz + 0.85, 1.98), (fz + 0.52, fh), (fz - 0.58, fh)],
                'primary', 0.03)
        p.box((0, fh + 0.04, fz - 0.04), (1.42, 0.14, 0.88), 'metal', ao=-0.04)
        for sx in (-0.36, 0.36):
            p.prism(V(sx, fh + 0.08, fz - 0.04), V(sx, fh + 0.34, fz - 0.04), 0.22, 0.20, 8, 'eye', up=X, ao=-0.10)
    block(p, -1.26, 1.26, 1.96, 3.45, -5.85, -4.65, 'primary', 0.03)
    p.box((0, 2.66, -5.86), (1.48, 1.12, 0.08), 'eye', ao=-0.08)
    p.prism(V(0, 1.94, -7.25), V(0, 2.04, -7.25), 1.18, 1.18, 10, 'skin', up=X, ao=0.10)
    p.prism(V(0, 2.00, -7.25), V(0, 2.06, -7.25), 0.98, 0.98, 10, 'secondary', up=X, ao=0.02)


def sam_battery(p):
    """Mobile Tracked SAM Air-Defense Battery (Worlds 2-4 Enemy Air-Defense Target):
    armored tracked hull with 6 dished road wheels per side, recessed hull-flank stowage
    panniers & tread-break skirt cutout, rear engine grilles, tow shackles, rotating turret
    with closed FrontSide-safe parabolic radar dish, optical pod & quad SAM launcher rack."""
    profile = [(-2.75, 0.44), (-2.38, 0.0), (2.38, 0.0), (2.78, 0.48), (2.52, 0.90), (-2.55, 0.90)]
    for side in (-1, 1):
        x0, x1 = sorted((side * 0.96, side * 1.54))
        track(p, x0, x1, profile)
        track_grousers(p, side * 1.25, 0.58, -2.35, 2.35, 0.892, count=14)
        for i in range(6):
            disc(p, side * 1.54, 0.38, -2.02 + i * 0.80, 0.34, side, 'primary', n=8, depth=0.07)
        block(p, *sorted((side * 0.92, side * 1.62)), 0.92, 1.02, -2.72, 2.72, 'primary', 0.04)
        # Segmented side skirts with intentional central inspection gap + flanking armor stowage bins
        for sk in (-1.92, -0.62, 1.72):
            p.box((side * 1.635, 0.80, sk), (0.06, 0.28, 1.18), 'secondary', ao=0.02 * side)
        p.box((side * 1.52, 1.32, -0.95), (0.14, 0.38, 1.65), 'secondary', bevel=0.02, ao=-0.03)
        p.box((side * 0.82, 1.04, 2.68), (0.12, 0.16, 0.24), 'metal', ao=0.04)
        p.box((side * 0.82, 1.12, -2.70), (0.12, 0.16, 0.24), 'metal', ao=0.04)
    section(p, -1.48, 1.48, [(-2.68, 0.95), (2.68, 0.95), (2.15, 1.72), (-2.68, 1.72)], 'primary', 0.03)
    p.box((0, 1.42, 2.40), (0.86, 0.24, 0.26), 'secondary', up=V(0, 1, 0.62).normalized(), ao=0.04)
    p.box((0, 1.45, 2.53), (0.64, 0.09, 0.06), 'eye', up=V(0, 1, 0.62).normalized(), ao=-0.06)
    for lv in range(4):
        block(p, -1.16, 1.16, 1.70, 1.78, -2.42 + lv * 0.24, -2.30 + lv * 0.24, 'metal', -0.05)
    for sx in (-1.12, 1.12):
        p.prism(V(sx, 1.18, 2.46), V(sx, 1.18, 2.66), 0.11, 0.11, 8, 'accent', up=Y, ao=0.16)
        p.box((sx * 1.12, 1.54, -2.66), (0.36, 0.28, 0.20), 'secondary', ao=-0.04)
    p.prism(V(0, 1.70, -0.25), V(0, 2.34, -0.25), 1.18, 1.04, 8, 'secondary', up=X, ao=0.04)
    p.box((0, 2.08, -1.28), (1.38, 0.56, 0.66), 'primary', bevel=0.04, ao=0.02)
    p.box((0, 2.36, 0.42), (0.38, 0.32, 0.38), 'metal', bevel=0.02, ao=0.06)
    p.box((0, 2.40, 0.60), (0.24, 0.16, 0.06), 'eye', ao=0.14)
    # Forward-facing closed concave parabolic tracking radar dish (+Z facing, center 140 mm behind rim!)
    p.box((0, 2.58, -0.78), (0.58, 0.54, 0.52), 'metal', bevel=0.03, ao=0.05)
    with p.placed(Matrix.Translation(V(0, 3.22, -0.68)) @ Matrix.Rotation(radians(-22), 4, 'X')):
        n_dish = 10
        dish_specs = [
            (-0.22, 0.36),  # rear mounting hub
            (-0.10, 0.68),  # curved dish backing
            (0.08,  0.88),  # outer metal rim front edge (z = +0.08 m)
            (0.08,  0.82),  # turned-inward outer lip
            (0.01,  0.52),  # concave parabolic reflector mid-ring (70 mm behind rim)
            (-0.06, 0.16),  # concave parabolic reflector center cap (140 mm behind rim!)
        ]
        dish_rings = [
            [V(r * cos(k * 2 * pi / n_dish), r * sin(k * 2 * pi / n_dish), z) for k in range(n_dish)]
            for z, r in dish_specs
        ]
        p.loft(dish_rings, 'metal',
               band_regions=['metal', 'metal', 'metal', 'skin', 'skin'],
               band_ao=[-0.02, -0.01, 0.04, 0.12, 0.04],
               cap_start=True, cap_end=True)
        for k in range(3):
            a = k * 2 * pi / 3 + pi / 6
            # Strut roots seated cleanly into the concave dish surface at r=0.68 (z_surf≈+0.047)
            rod(p, (0.68 * cos(a), 0.68 * sin(a), 0.01), (0.0, 0.0, 0.48), 0.026, 'metal', n=4)
        p.prism(V(0, 0, 0.44), V(0, 0, 0.55), 0.085, 0.055, 6, 'accent', up=Y, ao=0.16)
    with p.placed(Matrix.Translation(V(0, 2.46, 0.12)) @ Matrix.Rotation(radians(-34), 4, 'X')):
        p.box((0, 0, -0.15), (2.48, 0.28, 0.52), 'metal', ao=0.04)
        for sx in (-1.14, -0.74, 0.74, 1.14):
            p.prism(V(sx, 0.18, -1.65), V(sx, 0.18, 1.58), 0.18, 0.18, 8, 'primary', up=Y, ao=0.05)
            p.prism(V(sx, 0.18, 1.56), V(sx, 0.18, 1.80), 0.17, 0.045, 8, 'accent', up=Y, ao=0.14)
            p.prism(V(sx, 0.18, -1.72), V(sx, 0.18, -1.62), 0.19, 0.19, 8, 'metal', up=Y, ao=-0.04)


# ---- 4. Biome & Course Props (Desert Palm, Arctic Conifer, Iceberg, Record Flag) --

def palm_desert(p):
    """Desert / Tropical Coastal Palm (~5.9 m tall): curved 8-segment tapered bark trunk,
    solid faceted crown heart, 3 coconuts, and 10 two-tier V-folded arched palm fronds with
    staggered radial roots (zero duplicate triangles, zero crown overlap!)."""
    segs = [
        (0.00, 0.00, 0.00, 0.32),
        (0.06, 0.72, 0.04, 0.26),
        (0.16, 1.48, 0.08, 0.23),
        (0.28, 2.26, 0.10, 0.20),
        (0.36, 3.04, 0.08, 0.18),
        (0.38, 3.82, 0.04, 0.16),
        (0.34, 4.56, 0.00, 0.14),
        (0.26, 5.18, -0.02, 0.13),
    ]
    for i in range(len(segs) - 1):
        x0, y0, z0, r0 = segs[i]
        x1, y1, z1, r1 = segs[i + 1]
        p.prism(V(x0, y0, z0), V(x1, y1, z1), r0, r1 * 1.14, 7, 'secondary', up=X, ao=-0.03 + 0.015 * i)
    crown = V(0.26, 5.20, -0.02)
    # Solid faceted palm heart capping the trunk top & seating all 10 frond roots cleanly
    p.prism(crown - V(0, 0.12, 0), crown + V(0, 0.22, 0), 0.22, 0.15, 8, 'secondary', up=X, ao=0.04)
    for k in range(3):
        a = k * 2 * pi / 3 + 0.3
        cpos = crown + V(0.19 * cos(a), -0.15, 0.19 * sin(a))
        p.prism(cpos - V(0, 0.12, 0), cpos + V(0, 0.12, 0), 0.11, 0.095, 6, 'hair', up=X, ao=-0.04)
    # Staggered radial root offsets + distinct heights (zero duplicate/coplanar root faces!)
    fronds = [(k * 60 + 8, 2.38, 0.34, -0.82, -0.04) for k in range(6)] + \
             [(k * 90 + 38, 1.84, 0.64, -0.22, 0.10) for k in range(4)]
    for idx, (deg, length, rise, drop, y_off) in enumerate(fronds):
        a = radians(deg)
        rad = V(cos(a), 0.0, sin(a))
        tan = V(-sin(a), 0.0, cos(a))
        root_origin = crown + rad * 0.10 + V(0.0, y_off, 0.0)
        pts = [
            (0.00, 0.00, 0.075, 0.03),
            (0.34, rise, 0.44, 0.13),
            (0.70, rise * 0.45 + drop * 0.35, 0.36, 0.10),
            (1.00, drop, 0.03, 0.01),
        ]
        rings = []
        for t, dy, hw, ridge in pts:
            c = root_origin + rad * (t * length) + V(0.0, dy, 0.0)
            rings.append([
                c - tan * hw - V(0, ridge, 0),
                c + V(0, ridge * 0.85, 0),
                c + tan * hw - V(0, ridge, 0),
                c - V(0, ridge * 0.45, 0),
            ])
        reg = 'primary' if idx % 2 == 0 else 'skin'
        p.loft(rings, reg, cap_start=True, cap_end=True, ao=0.03 if idx < 6 else 0.08)


def pine_snow(p):
    """Arctic Snow-Capped Conifer (~5.6 m tall): tapered timber trunk plus 4 planar-capped
    strictly-convex heptagonal evergreen bough skirts topped with crisp faceted snow mantles
    and beveled snow-drip ridge wedges (0 inverted normals, 0 open edges!)."""
    p.tube([
        V(0, 0.0, 0),
        V(0, 0.45, 0),
        V(0, 1.85, 0),
        V(0, 3.60, 0),
    ], [0.36, 0.24, 0.18, 0.10], 7, 'secondary', up=X, cap_start=True, cap_end=True, ao=-0.04)
    tiers = [
        (0.95, 2.38, 1.66, 0.36, 0.0),
        (1.98, 3.42, 1.34, 0.26, 0.45),
        (2.98, 4.46, 1.00, 0.18, 0.90),
        (3.96, 5.62, 0.66, 0.00, 1.35),
    ]
    n = 7
    for ti, (y0, y1, r_bot, r_top, phase) in enumerate(tiers):
        bot_ring = []
        top_ring = []
        for k in range(n):
            a = phase + k * 2 * pi / n
            r_mod = 1.04 if (k % 2 == 0) else 0.97
            bot_ring.append(V(r_bot * r_mod * cos(a), y0, r_bot * r_mod * sin(a)))
            if r_top > 0.01:
                top_ring.append(V(r_top * cos(a), y1, r_top * sin(a)))
        if r_top > 0.01:
            p.loft([bot_ring, top_ring], 'primary', cap_start=True, cap_end=True, ao=-0.05)
        else:
            p.loft([bot_ring], 'primary', tip_end=V(0, y1, 0), cap_start=True, ao=-0.05)
        # Planar-capped convex snow mantle (0 non-planar cap inversions!) + scalloped snow lappet wedges
        t_snow = 0.34
        y_snow = y0 + (y1 - y0) * t_snow
        r_snow = r_bot * (1.0 - t_snow) + r_top * t_snow + 0.05
        snow_bot = []
        snow_top = []
        for k in range(n):
            a = phase + k * 2 * pi / n
            r_mod = 1.04 if (k % 2 == 0) else 0.97
            snow_bot.append(V(r_snow * r_mod * cos(a), y_snow, r_snow * r_mod * sin(a)))
            if r_top > 0.01:
                snow_top.append(V((r_top + 0.03) * cos(a), y1 + 0.05, (r_top + 0.03) * sin(a)))
        if r_top > 0.01:
            p.loft([snow_bot, snow_top], 'skin', cap_start=True, cap_end=True, ao=0.10)
        else:
            p.loft([snow_bot], 'skin', tip_end=V(0, y1 + 0.06, 0), cap_start=True, ao=0.10)
        # Hanging snow-drift tongues along alternating bough ridges break up horizontal striping cleanly
        for k in range(0, n, 2):
            a = phase + k * 2 * pi / n
            dir_r = V(cos(a), 0, sin(a))
            tan_r = V(-sin(a), 0, cos(a))
            r_mid = r_bot * 0.78 + r_top * 0.22
            c_pos = dir_r * r_mid + V(0, y0 + (y1 - y0) * 0.24, 0)
            p.box(c_pos, (0.34 * (1.0 - 0.14 * ti), 0.36, 0.22), 'skin',
                  right=tan_r, up=V(-dir_r.x * 0.55, 0.84, -dir_r.z * 0.55).normalized(),
                  taper=(0.55, 0.65), ao=0.12)


def iceberg_floe(p):
    """Arctic Sea-Ice Floe & Sculpted Multi-Peak Faceted Iceberg (~7.7 m wide): multi-step
    beveled sea-ice shelf, 4 closed watertight chiseled glacial spires seated cleanly inside
    the shelf at staggered base heights (cap_start=True, zero overlaps, zero open edges!),
    plus 2 calved ice blocks."""
    floe_pts = [
        (-3.65, -0.88), (-2.20, -3.18), (1.88, -3.32),
        (3.70, -0.68), (2.80, 2.60), (-0.88, 3.42), (-3.36, 1.98),
    ]
    base_rings = [
        [V(x * 1.05, 0.0, z * 1.05) for x, z in floe_pts],
        [V(x, 0.54, z) for x, z in floe_pts],
        [V(x * 0.91, 0.72, z * 0.91) for x, z in floe_pts],
    ]
    p.loft(base_rings, 'secondary', cap_start=True, cap_end=True,
           band_regions=['metal', 'skin'], band_ao=[-0.06, 0.08])
    shelf_pts = [
        (-2.55, -0.45), (-1.45, -2.15), (1.35, -2.05),
        (2.45, 0.15), (1.45, 2.05), (-1.65, 2.15),
    ]
    shelf_rings = [
        [V(x, 0.64, z) for x, z in shelf_pts],
        [V(x * 0.88, 1.12, z * 0.88) for x, z in shelf_pts],
    ]
    p.loft(shelf_rings, 'primary', cap_start=True, cap_end=True, ao=0.05)
    # 4 closed watertight peaks rooted at staggered depths inside sea-ice floe (zero coplanar overlaps!)
    peaks = [
        ((-0.38, 0.40, -0.25), (-0.08, 4.32, -0.58), 1.82, 1.46, 7, 'primary', 0.08),
        ((1.22, 0.44, 0.62), (1.62, 2.95, 0.90), 1.28, 1.10, 6, 'skin', 0.05),
        ((-1.42, 0.48, 0.96), (-1.74, 2.38, 1.18), 1.14, 1.00, 6, 'secondary', 0.02),
        ((0.40, 0.52, -1.48), (0.62, 1.98, -1.82), 0.96, 0.86, 5, 'secondary', -0.02),
    ]
    for base_c, tip_c, rx, rz, n, reg, ao in peaks:
        bx, by, bz = base_c
        tx, ty, tz = tip_c
        low_ring, mid_ring, hi_ring = [], [], []
        for k in range(n):
            a = k * 2 * pi / n + 0.22
            j = 1.04 if (k % 2 == 0) else 0.96
            low_ring.append(V(bx + rx * j * cos(a), by, bz + rz * j * sin(a)))
            mid_ring.append(V(bx * 0.62 + tx * 0.38 + rx * 0.66 * j * cos(a + 0.14),
                              by * 0.56 + ty * 0.44,
                              bz * 0.62 + tz * 0.38 + rz * 0.66 * j * sin(a + 0.14)))
            hi_ring.append(V(bx * 0.26 + tx * 0.74 + rx * 0.32 * j * cos(a + 0.28),
                             by * 0.24 + ty * 0.76,
                             bz * 0.26 + tz * 0.74 + rz * 0.32 * j * sin(a + 0.28)))
        _tri_loft(p, [low_ring, mid_ring, hi_ring], reg, tip_end=V(tx, ty, tz), cap_start=True, ao=ao)
    for bx, bz, sx, sy, sz in ((-2.52, -1.45, 0.92, 0.65, 0.80), (2.32, -1.36, 0.84, 0.55, 0.74)):
        p.box((bx, 0.68 + sy * 0.35, bz), (sx, sy, sz), 'secondary', taper=(0.75, 0.68), bevel=0.06, ao=0.04)


def record_flag(p):
    """Tactical Distance Record Flag (~2.46 m tall): bolted octagonal ground anchor plate,
    tapered steel flagpole with finial cap, and ONE continuous 3-band rippled pennant mesh
    (red / white / red — zero overlapping coplanar faces or free-edge speckling!)."""
    p.prism(V(0, 0.0, 0), V(0, 0.08, 0), 0.28, 0.24, 8, 'metal', up=X, ao=-0.04)
    p.prism(V(0, 0.06, 0), V(0, 0.24, 0), 0.11, 0.085, 8, 'secondary', up=X, ao=0.02)
    p.prism(V(0, 0.20, 0), V(0, 2.36, 0), 0.046, 0.032, 6, 'metal', up=X, ao=0.06)
    p.prism(V(0, 2.34, 0), V(0, 2.46, 0), 0.055, 0.028, 6, 'accent', up=X, ao=0.14)
    for gy in (1.58, 2.24):
        p.prism(V(0, gy - 0.025, 0), V(0, gy + 0.025, 0), 0.058, 0.058, 6, 'metal', up=X, ao=0.08)
    # Single closed manifold rippled pennant shell (0.044 m thick, stripe joins at 0.36 & 0.64,
    # ZERO internal stripe walls -> strictly 2 faces per welded edge everywhere!)
    wave = [
        (0.00, 0.00, 1.56, 2.26),
        (0.42, 0.06, 1.58, 2.24),
        (0.84, -0.05, 1.62, 2.20),
        (1.24, 0.04, 1.70, 2.12),
    ]
    v_rings = []
    for z, dx, y0, y1 in wave:
        ys = [y0, y0 + (y1 - y0) * 0.36, y0 + (y1 - y0) * 0.64, y1]
        pts = [
            V(dx - 0.022, ys[0], z),  # 0: L0
            V(dx + 0.022, ys[0], z),  # 1: R0
            V(dx + 0.022, ys[1], z),  # 2: R1
            V(dx + 0.022, ys[2], z),  # 3: R2
            V(dx + 0.022, ys[3], z),  # 4: R3
            V(dx - 0.022, ys[3], z),  # 5: L3
            V(dx - 0.022, ys[2], z),  # 6: L2
            V(dx - 0.022, ys[1], z),  # 7: L1
        ]
        v_rings.append([p.vert(pt) for pt in pts])
    seg_meta = [
        (0, 1, 'accent', 0.02),  # bottom thickness edge (L0 -> R0)
        (1, 2, 'accent', 0.04),  # +X lower red stripe
        (2, 3, 'skin',   0.12),  # +X middle white stripe
        (3, 4, 'accent', 0.08),  # +X upper red stripe
        (4, 5, 'accent', 0.10),  # top thickness edge (R3 -> L3)
        (5, 6, 'accent', 0.08),  # -X upper red stripe
        (6, 7, 'skin',   0.12),  # -X middle white stripe
        (7, 0, 'accent', 0.04),  # -X lower red stripe
    ]
    for s in range(len(wave) - 1):
        a, b = v_rings[s], v_rings[s + 1]
        for i0, i1, reg, ao in seg_meta:
            p.face([a[i0], a[i1], b[i1], b[i0]], reg, ao=ao)
    cap_bands = [
        ((0, 1, 2, 7), 'accent', 0.04),
        ((7, 2, 3, 6), 'skin',   0.12),
        ((6, 3, 4, 5), 'accent', 0.08),
    ]
    for r_ids, normal_dir in ((v_rings[0], -Z), (v_rings[-1], Z)):
        for (c0, c1, c2, c3), reg, ao in cap_bands:
            p.face([r_ids[c0], r_ids[c1], r_ids[c2], r_ids[c3]], reg, toward=normal_dir, ao=ao)


# ---- Catalogue -------------------------------------------------------------------

ENVIRONMENT_PROPS = [
    entry('missile_t1_rocket', 'T1 Basic Field Rocket', missile_t1_rocket),
    entry('missile_t1_finned', 'T1 Finned Tactical Rocket', missile_t1_finned),
    entry('missile_t2_ballistic', 'T2 Olive Ballistic Missile', missile_t2_ballistic),
    entry('missile_t3_cruise', 'T3 Winged Cruise Missile', missile_t3_cruise),
    entry('missile_t4_hypersonic', 'T4 Delta Hypersonic Missile', missile_t4_hypersonic),
    entry('missile_t5_stealth', 'T5 Stealth Cruise Missile', missile_t5_stealth),
    entry('booster_turbo', 'Auxiliary Turbojet Booster', booster_turbo),
    entry('humvee_launcher', 'Desert Humvee Missile Launcher', humvee_launcher),
    entry('mlrs_truck', '6x6 Heavy MLRS Rocket Truck', mlrs_truck),
    entry('sub_vls_deck', 'Submarine VLS Launch Deck', sub_vls_deck),
    entry('jet_fighter', 'Swept-Wing Strike Fighter', jet_fighter),
    entry('destroyer_vls', 'Guided-Missile VLS Destroyer', destroyer_vls),
    entry('sam_battery', 'Mobile Tracked SAM Battery', sam_battery),
    entry('palm_desert', 'Desert Coastal Palm', palm_desert),
    entry('pine_snow', 'Arctic Snow Conifer', pine_snow),
    entry('iceberg_floe', 'Arctic Iceberg & Sea Floe', iceberg_floe),
    entry('record_flag', 'Tactical Distance Record Flag', record_flag),
]
