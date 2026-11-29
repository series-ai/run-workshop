"""Grounded late-medieval BattleBit-style shooter held weapons, gadgets,
deployable class crates, projectiles, and 2-faction combat presets.

Every held item obeys:
  - Canonical grip frame (rule M3): origin (0, 0, 0) at palm center, handle +Y, aim +Z
  - Palm-back clearance (`minX >= -0.032` for hand_r, `maxX <= 0.032` for hand_l in grip box)
  - Effective cross-pack triangle ceiling: hand_r <= 192 tris, hand_l <= 152 tris (<= 400 budget)
  - 7 semantic UV regions (Poly_Atlas_Mat, single material, FrontSide only)
"""

from __future__ import annotations

import math
from mathutils import Matrix

import polykit as pk
from polykit import V, X, Y, Z


# Proven 2H firearm / crossbow right-hand alignment clearing palm, forearm & chest (matching held_rifle).
RANGED_2H_XFORM = Matrix.Translation(V(-0.017, 0.018, 0.022)) @ Matrix.Rotation(math.radians(-13), 4, 'Y')
SIDEARM_1H_XFORM = Matrix.Translation(V(-0.018, 0.022, 0.028)) @ Matrix.Rotation(math.radians(-14), 4, 'Y')


# ==========================================================================
# HELD RANGED WEAPONS (hand_r, <= 192 tris each)
# ==========================================================================

def held_repeating_crossbow(part):
    """Late-medieval repeating crossbow (Assault Rifle / SMG role): tiller stock, top bolt magazine box & steel prod."""
    with part.placed(RANGED_2H_XFORM):
        # Grip anchored cleanly at palm (0, 0, 0)
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ Matrix.Rotation(math.radians(-14), 4, 'X')):
            part.box(V(0, 0, 0), (0.024, 0.092, 0.042), 'secondary', taper=0.90)
        # Main oak tiller rail (+Z forward) & compact rear cheek rest
        part.box(V(0, 0.042, 0.295), (0.034, 0.046, 0.490), 'primary', bevel=0.006, ao=-0.02)
        part.box(V(0, 0.038, 0.005), (0.024, 0.056, 0.105), 'secondary', ao=-0.04)
        # Top-mounted slatted wooden & brass bolt magazine hopper (signature silhouette!)
        part.box(V(0, 0.112, 0.220), (0.054, 0.096, 0.280), 'secondary', bevel=0.006, ao=0.04)
        part.box(V(0, 0.164, 0.220), (0.060, 0.016, 0.286), 'accent', ao=0.08)
        part.box(V(0, 0.072, 0.375), (0.024, 0.026, 0.080), 'metal', ao=0.10)
        # Curved forged-steel crossbow prod arms spanning +/-X at front (+Z) + taut string
        for side in (-1, 1):
            p0 = V(side * 0.020, 0.058, 0.495)
            p1 = V(side * 0.135, 0.058, 0.460)
            p2 = V(side * 0.225, 0.058, 0.375)
            part.prism(p0, p1, 0.017, 0.014, 4, 'metal', up=Y, cap_start=False, cap_end=False, ao=0.06)
            part.prism(p1, p2, 0.014, 0.009, 4, 'metal', up=Y, cap_start=False, cap_end=True, ao=0.08)
            part.prism(p2, V(0, 0.072, 0.195), 0.004, 0.004, 3, 'skin', up=Y, cap_start=False, cap_end=False)
        # Under-rail repeating cocking lever
        part.box(V(0, 0.004, 0.145), (0.022, 0.036, 0.110), 'metal', ao=-0.06)


def held_heavy_arbalest(part):
    """Heavy steel siege arbalest (Sniper / DMR role): long stock, wide steel prod, stirrup, windlass crank & peep sight."""
    with part.placed(RANGED_2H_XFORM):
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ Matrix.Rotation(math.radians(-14), 4, 'X')):
            part.box(V(0, 0, 0), (0.024, 0.094, 0.042), 'secondary', taper=0.90)
        # Long sleek dark-walnut arbalest stock (+Z to 0.78m)
        part.box(V(0, 0.044, 0.005), (0.024, 0.048, 0.105), 'secondary', ao=-0.04)
        part.box(V(0, 0.046, 0.415), (0.036, 0.048, 0.730), 'secondary', bevel=0.006, ao=-0.02)
        part.box(V(0, 0.072, 0.415), (0.020, 0.014, 0.680), 'primary', ao=0.04)
        # Raised brass peep-sight diopter & top-mounted windlass crank (cleanly above palm box y > 0.078!)
        part.box(V(0, 0.104, 0.080), (0.030, 0.046, 0.030), 'accent', ao=0.10)
        part.prism(V(-0.046, 0.098, -0.015), V(0.046, 0.098, -0.015), 0.014, 0.014, 4, 'metal', up=Y)
        part.box(V(0.046, 0.124, -0.015), (0.016, 0.052, 0.016), 'accent', ao=0.08)
        # Compact high-poundage forged-steel cranequin prod + steel front foot stirrup + string
        # Slightly shorter inward (+X) clearance in Walk_Loop while keeping wide unmistakable arbalest silhouette!
        for side in (-1, 1):
            p0 = V(side * 0.020, 0.066, 0.720)
            p1 = V(side * 0.145, 0.066, 0.675)
            p2 = V(side * 0.245, 0.066, 0.560)
            part.prism(p0, p1, 0.020, 0.016, 4, 'metal', up=Y, cap_start=False, cap_end=False, ao=0.08)
            part.prism(p1, p2, 0.016, 0.010, 4, 'metal', up=Y, cap_start=False, cap_end=True, ao=0.10)
            part.prism(p2, V(0, 0.080, 0.250), 0.004, 0.004, 3, 'skin', up=Y, cap_start=False, cap_end=False)
        # Front iron loading stirrup bar
        part.box(V(0, 0.046, 0.835), (0.095, 0.016, 0.022), 'metal', ao=0.06)
        # Loaded steel quarrel bolt protruding forward
        part.prism(V(0, 0.084, 0.260), V(0, 0.084, 0.840), 0.007, 0.006, 3, 'metal', up=Y, tip_end=V(0, 0.084, 0.900), ao=0.12)


def held_handgonne(part):
    """Late-medieval iron-banded handgonne / early arquebus (Battle Rifle / LMG role)."""
    with part.placed(RANGED_2H_XFORM):
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ Matrix.Rotation(math.radians(-14), 4, 'X')):
            part.box(V(0, 0, 0), (0.024, 0.094, 0.042), 'secondary', taper=0.90)
        # Heavy wooden arquebus tiller stock with beveled forend (narrow at wrist, fuller forward of palm)
        part.box(V(0, 0.036, 0.005), (0.024, 0.050, 0.100), 'secondary', ao=-0.04)
        part.box(V(0, 0.036, 0.285), (0.038, 0.048, 0.460), 'primary', bevel=0.006, ao=-0.02)
        # Thick octagonal forged-iron cannon barrel + flared muzzle crown
        part.tube(
            [V(0, 0.076, 0.045), V(0, 0.076, 0.780), V(0, 0.076, 0.855)],
            [0.025, 0.023, 0.030], 6, 'metal', up=Y, cap_start=True, cap_end=True, ao=0.06,
        )
        # Three riveted brass barrel reinforcing bands (signature medieval handgonne read!)
        for bz in (0.160, 0.380, 0.610):
            part.box(V(0, 0.068, bz), (0.056, 0.068, 0.032), 'accent', ao=0.08)
        # Side flashpan & curved iron serpentine matchlock lever
        part.box(V(-0.024, 0.076, 0.105), (0.020, 0.024, 0.050), 'accent', ao=0.06)
        part.prism(V(-0.024, 0.038, 0.075), V(-0.024, 0.098, 0.120), 0.008, 0.006, 4, 'metal', up=X)
        # Brass iron sights + under-barrel ramrod
        part.plate(V(0, 0.104, 0.820), Y, Z, 0.014, 0.026, 0.022, 'accent', shrink=0.55)
        part.prism(V(0, 0.028, 0.500), V(0, 0.028, 0.820), 0.007, 0.007, 4, 'secondary', up=Y)


def held_blunderbuss(part):
    """Short flared-bell brass blunderbuss (Shotgun role): unmistakable trumpet bell muzzle."""
    with part.placed(RANGED_2H_XFORM):
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ Matrix.Rotation(math.radians(-14), 4, 'X')):
            part.box(V(0, 0, 0), (0.024, 0.094, 0.042), 'secondary', taper=0.90)
        # Chunky carved wooden blunderbuss stock (narrow at grip, wide forend forward of palm)
        part.box(V(0, 0.036, 0.005), (0.024, 0.050, 0.100), 'secondary')
        part.box(V(0, 0.038, 0.240), (0.038, 0.050, 0.370), 'primary', bevel=0.008, ao=-0.02)
        # Forged breech tapering dramatically into an oversized 8-sided brass bell muzzle!
        part.tube(
            [V(0, 0.076, 0.045), V(0, 0.076, 0.340), V(0, 0.076, 0.500), V(0, 0.076, 0.585)],
            [0.024, 0.024, 0.042, 0.062], 8, 'accent', up=Y,
            band_regions=['metal', 'accent', 'accent'],
            cap_start=True, cap_end=True, ao=0.08,
        )
        # Dark recessed bore disc on the muzzle front
        part.plate(V(0, 0.076, 0.587), Z, Y, 0.078, 0.078, 0.004, 'eye', shrink=0.88, ao=-0.40)
        # Iron lockplate & brass reinforcing collar
        part.box(V(0, 0.070, 0.335), (0.056, 0.056, 0.032), 'metal', ao=0.06)
        part.box(V(-0.022, 0.058, 0.115), (0.016, 0.038, 0.105), 'metal', ao=0.04)
        part.box(V(0, 0.002, 0.085), (0.016, 0.028, 0.076), 'accent', ao=-0.04)


def held_pistol_crossbow(part):
    """Compact 1H pistol crossbow (Sidearm role): pistol grip, short stock, mini steel prod & bolt."""
    with part.placed(SIDEARM_1H_XFORM):
        with part.placed(Matrix.Translation(V(0, -0.014, -0.004)) @ Matrix.Rotation(math.radians(-12), 4, 'X')):
            part.box(V(0, 0, 0), (0.022, 0.090, 0.040), 'secondary', bevel=0.006, taper=0.92)
        # Compact oak rail connecting solidly into top of pistol grip & brass nut trigger lock
        part.box(V(0, 0.044, 0.120), (0.024, 0.038, 0.290), 'primary', bevel=0.006, ao=0.02)
        part.box(V(0, 0.068, 0.060), (0.022, 0.020, 0.044), 'accent', ao=0.08)
        # Compact swept steel prod arms + taut string
        for side in (-1, 1):
            p0 = V(side * 0.014, 0.048, 0.250)
            p1 = V(side * 0.165, 0.048, 0.180)
            part.prism(p0, p1, 0.014, 0.008, 4, 'metal', up=Y, cap_start=False, cap_end=True, ao=0.08)
            part.prism(p1, V(0, 0.062, 0.060), 0.004, 0.004, 3, 'skin', up=Y, cap_start=False, cap_end=False)
        # Loaded steel mini-bolt tip
        part.prism(V(0, 0.066, 0.060), V(0, 0.066, 0.270), 0.006, 0.005, 4, 'metal', up=Y, tip_end=V(0, 0.066, 0.310), ao=0.10)


def held_siege_hand_mortar(part):
    """Chunky shoulder-fired bronze siege hand mortar (RPG / anti-vehicle breach launcher)."""
    with part.placed(RANGED_2H_XFORM):
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ Matrix.Rotation(math.radians(-14), 4, 'X')):
            part.box(V(0, 0, 0), (0.024, 0.094, 0.042), 'secondary', taper=0.90)
        # Heavy braced timber carbine chassis (narrow at wrist, wide forward of palm)
        part.box(V(0, 0.036, 0.005), (0.024, 0.052, 0.095), 'secondary', ao=-0.04)
        part.box(V(0, 0.038, 0.220), (0.044, 0.054, 0.340), 'primary', bevel=0.008, ao=-0.02)
        # Wide cast-bronze siege mortar cup barrel with stepped iron hoops!
        part.tube(
            [V(0, 0.096, 0.090), V(0, 0.096, 0.220), V(0, 0.096, 0.395), V(0, 0.096, 0.460)],
            [0.036, 0.068, 0.072, 0.082], 8, 'accent', up=Y,
            band_regions=['metal', 'accent', 'metal'],
            cap_start=True, cap_end=True, ao=0.08,
        )
        # Recessed dark mortar bore + iron trunnion strap & top leaf sight
        part.plate(V(0, 0.096, 0.463), Z, Y, 0.112, 0.112, 0.004, 'eye', shrink=0.88, ao=-0.42)
        part.box(V(0, 0.096, 0.285), (0.156, 0.036, 0.040), 'metal', ao=0.06)
        part.plate(V(0, 0.174, 0.205), Y, Z, 0.030, 0.042, 0.028, 'metal', shrink=0.65, ao=0.08)


def held_grappling_hook(part):
    """3-prong forged-iron grappling hook + coiled hemp rope (hand_r, <= 192 tris)."""
    # Grip wrap right at (0, 0, 0) along +Y
    part.tube([V(0, -0.10, 0), V(0, 0.0, 0), V(0, 0.26, 0)], [0.017, 0.019, 0.022], 5, 'secondary',
              up=Z, band_regions=['secondary', 'metal'], cap_start=True, cap_end=True, ao=0.02)
    # Forged iron crown collar at +Y
    part.lathe([(0.024, 0.23), (0.034, 0.27), (0.024, 0.30)], 5, 'metal', cap_end=True, ao=0.08)
    # Three swept barbed iron grappling flukes radiating 120 deg apart!
    for k in range(3):
        ang = k * math.tau / 3.0 + math.pi / 6.0
        ca, sa = math.cos(ang), math.sin(ang)
        p0 = V(ca * 0.020, 0.270, sa * 0.020)
        p1 = V(ca * 0.125, 0.305, sa * 0.125)
        p2 = V(ca * 0.155, 0.195, sa * 0.155)
        part.prism(p0, p1, 0.015, 0.012, 3, 'metal', up=Y, cap_start=False, cap_end=False, ao=0.08)
        part.prism(p1, p2, 0.012, 0.002, 3, 'metal', up=Y, cap_start=False, cap_end=True, ao=0.12)
    # Pommel eye-ring + chunky coiled hemp rope bundle hanging below pommel
    part.box(V(0, -0.115, 0), (0.044, 0.038, 0.024), 'accent', ao=0.08)
    part.box(V(0, -0.175, 0), (0.096, 0.086, 0.046), 'primary', bevel=0.008, ao=0.02)


# ==========================================================================
# HELD TACTICAL GADGETS & THROWABLES (hand_l, <= 152 tris each)
# ==========================================================================

def held_powder_keg(part):
    """Compact iron-hooped black-powder demolition charge + lit fuse (C4 role, hand_l outward carry)."""
    # Rope bail handle at palm x=+0.006 (maxX <= 0.032 inside grip box -> zero palm penetration!)
    part.tube([V(0.006, -0.050, 0), V(0.006, 0.0, 0), V(0.006, 0.050, 0)], [0.013, 0.013, 0.013], 4, 'skin', up=Z,
              cap_start=True, cap_end=True)
    # Offset keg body outward (+X) and cleanly forward (+Z > 0.032) past palm box!
    cx, cz = 0.095, 0.132
    for hy in (-0.046, 0.046):
        part.prism(V(0.006, hy, 0.0), V(0.018, hy, 0.048), 0.008, 0.008, 3, 'metal', up=X)
        part.prism(V(0.018, hy, 0.048), V(cx - 0.024, hy, cz - 0.036), 0.008, 0.008, 3, 'metal', up=X)
    with part.placed(Matrix.Translation(V(cx, 0.0, cz))):
        part.lathe(
            [(0.072, -0.105), (0.092, -0.048), (0.092, 0.048), (0.072, 0.105)],
            6, 'primary', cap_start=True, cap_end=True,
            band_regions=['secondary', 'accent', 'secondary'],
            band_ao=[-0.06, 0.04, -0.04],
        )
        for hy in (-0.060, 0.060):
            part.lathe([(0.094, hy - 0.014), (0.094, hy + 0.014)], 6, 'metal', ao=0.06)
        # Curving wax-dipped fuse & glowing spark tip
        part.prism(V(0, 0.102, 0), V(0.036, 0.166, 0.024), 0.010, 0.007, 4, 'skin', up=Z, cap_end=True)
        part.box(V(0.040, 0.172, 0.028), (0.026, 0.026, 0.026), 'accent', ao=0.22)


def held_smoke_pot(part):
    """Throwable ribbed ceramic alchemist smoke pot with iron wire sling (hand_l, distinct round flask)."""
    # Compact iron sling grip at (0, 0, 0)
    part.tube([V(0.004, -0.042, 0), V(0.004, 0.0, 0), V(0.004, 0.042, 0)], [0.012, 0.012, 0.012], 4, 'metal', up=Z,
              cap_start=True, cap_end=True)
    cx, cz = 0.062, 0.118
    part.prism(V(0.004, 0.036, 0.0), V(0.014, 0.056, 0.042), 0.007, 0.007, 4, 'metal', up=X)
    part.prism(V(0.014, 0.056, 0.042), V(cx, 0.070, cz), 0.007, 0.007, 4, 'metal', up=X)
    with part.placed(Matrix.Translation(V(cx, -0.015, cz))):
        part.lathe(
            [(0.042, -0.078), (0.076, -0.036), (0.080, 0.018), (0.046, 0.062), (0.028, 0.088), (0.034, 0.104)],
            7, 'skin', cap_start=True, cap_end=True,
            band_regions=['secondary', 'skin', 'secondary', 'metal', 'eye'],
            band_ao=[-0.08, 0.02, -0.04, 0.06, -0.14],
        )
        # Pitch-sealed smoke vent rim & wick stub
        part.box(V(0, 0.114, 0), (0.020, 0.024, 0.020), 'eye', ao=-0.20)


def held_flash_pot(part):
    """Throwable angular brass-caged sunfire flash pot (hand_l, sharp faceted diamond/octahedron vs round smoke pot)."""
    part.tube([V(0.004, -0.042, 0), V(0.004, 0.0, 0), V(0.004, 0.042, 0)], [0.012, 0.012, 0.012], 4, 'metal', up=Z,
              cap_start=True, cap_end=True)
    cx, cz = 0.064, 0.118
    part.prism(V(0.004, 0.036, 0.0), V(0.014, 0.056, 0.042), 0.007, 0.007, 4, 'accent', up=X)
    part.prism(V(0.014, 0.056, 0.042), V(cx, 0.072, cz), 0.007, 0.007, 4, 'accent', up=X)
    with part.placed(Matrix.Translation(V(cx, -0.012, cz))):
        # Sharp 4-sided bipyramid sunfire crystal core
        part.lathe(
            [(0.018, -0.082), (0.078, 0.0), (0.018, 0.082)],
            4, 'eye', phase=math.pi / 4, cap_start=True, cap_end=True, ao=0.22,
        )
        # Chunky brass/iron equatorial & meridian cage straps
        part.box(V(0, 0.0, 0), (0.146, 0.026, 0.146), 'accent', ao=0.10)
        part.box(V(0, 0.0, 0), (0.024, 0.172, 0.142), 'metal', ao=0.06)
        part.box(V(0, 0.095, 0), (0.038, 0.028, 0.038), 'accent', ao=0.14)


def held_bandage_roll(part):
    """Medic rolled linen bandage with unfurling cloth tail & crimson apothecary tie (hand_l)."""
    # Core cylinder sits cleanly inside left palm (r=0.024 <= 0.032!), joined by unfurling cloth band to main roll
    part.lathe(
        [(0.016, -0.048), (0.024, -0.044), (0.024, 0.044), (0.016, 0.048)],
        7, 'skin', cap_start=True, cap_end=True, ao=0.08,
    )
    # Continuous linen strip connecting palm grip wrap smoothly into the main rolled spool
    part.box(V(0.014, 0.0, 0.044), (0.012, 0.084, 0.068), 'skin', ao=0.09)
    # Offset main outer linen spool cleanly forward (+Z > 0.032)
    with part.placed(Matrix.Translation(V(0.028, 0.0, 0.084))):
        part.lathe(
            [(0.046, -0.058), (0.048, 0.0), (0.046, 0.058)],
            7, 'skin', cap_start=True, cap_end=True, ao=0.10,
        )
        # Crimson apothecary seal band around center of roll
        part.lathe([(0.052, -0.016), (0.052, 0.016)], 7, 'accent', ao=0.06)
        # Unfurling cloth bandage tail draping forward (+Z)
        part.box(V(0.010, -0.032, 0.068), (0.010, 0.092, 0.072), 'skin', ao=0.06)


def held_apothecary_satchel(part):
    """Medic leather apothecary field satchel (revive tool, hand_l outward carry clearing palm & thigh_l)."""
    # Handle centered in palm (maxX <= 0.032), satchel body cleanly forward of palm box (z_min > 0.032)!
    part.tube([V(0.006, -0.054, 0), V(0.006, 0.0, 0), V(0.006, 0.054, 0)], [0.013, 0.013, 0.013], 4, 'secondary', up=Z,
              cap_start=True, cap_end=True)
    cx, cz = 0.118, 0.165
    for hy in (-0.050, 0.050):
        part.prism(V(0.006, hy, 0.0), V(0.016, hy, 0.045), 0.009, 0.009, 3, 'secondary', up=X)
        part.prism(V(0.016, hy, 0.045), V(cx - 0.040, hy, cz - 0.075), 0.009, 0.009, 3, 'secondary', up=X)
    with part.placed(Matrix.Translation(V(cx, 0.0, cz))):
        # Stitched leather field satchel body + rounded flap lid
        part.box(V(0, 0.0, 0), (0.112, 0.205, 0.240), 'secondary', bevel=0.010, ao=-0.04)
        part.box(V(0.008, 0.062, 0), (0.118, 0.088, 0.248), 'primary', ao=0.04)
        # Bold raised apothecary cross emblem on outer (+X) face
        part.box(V(0.064, -0.022, 0), (0.014, 0.098, 0.030), 'accent', ao=0.14)
        part.box(V(0.064, -0.022, 0), (0.014, 0.030, 0.098), 'accent', ao=0.14)
        # Twin corked glass herb vials tucked onto front (+Z) pocket
        for vy in (-0.034, 0.034):
            part.prism(V(0.020, vy, 0.132), V(0.020, vy, 0.166), 0.016, 0.014, 4, 'eye', up=Y, cap_start=True, cap_end=True, ao=0.16)


def held_spyglass(part):
    """Recon 3-stage telescoping brass & leather spyglass (hand_l, aimed along +Z)."""
    # Leather-wrapped grip barrel centered cleanly at palm (0, 0, 0)
    part.tube([V(0, -0.042, 0), V(0, 0.0, 0), V(0, 0.042, 0)], [0.016, 0.017, 0.016], 6, 'secondary', up=Z,
              cap_start=True, cap_end=True)
    # 3-stage telescoping brass spyglass extending along +Z (centered on X=0 so maxX <= 0.032!)
    with part.placed(Matrix.Translation(V(0.0, 0.028, 0.048))):
        part.tube(
            [V(0, 0, -0.090), V(0, 0, 0.040), V(0, 0, 0.045), V(0, 0, 0.175), V(0, 0, 0.180), V(0, 0, 0.300)],
            [0.017, 0.021, 0.026, 0.026, 0.034, 0.038], 7, 'accent', up=Y,
            band_regions=['accent', 'secondary', 'secondary', 'accent', 'accent'],
            cap_start=True, cap_end=True, ao=0.06,
        )
        # Blue-tinted objective glass lens at front (+Z) & eyepiece at rear (-Z)
        part.plate(V(0, 0, 0.303), Z, Y, 0.056, 0.056, 0.004, 'eye', shrink=0.86, ao=0.20)
        part.plate(V(0, 0, -0.093), -Z, Y, 0.024, 0.024, 0.004, 'eye', shrink=0.86, ao=0.14)


# ==========================================================================
# DEPLOYABLE CLASS CRATES & WORLD PROJECTILES (medieval world leaf)
# ==========================================================================

def prop_deploy_ammo_crate(part):
    """Open iron-banded oak ammo supply chest overflowing with crossbow bolts, arrows & powder keg."""
    # Main stout iron-bound oak crate body (0.86 x 0.44 x 0.56 m)
    part.box(V(0, 0.21, 0), (0.86, 0.42, 0.56), 'primary', bevel=0.016, ao=-0.04)
    # Dark interior recess well
    part.box(V(0, 0.40, 0), (0.74, 0.06, 0.44), 'secondary', ao=-0.22)
    # Corner iron reinforcing straps & front brass clasp
    for sx in (-0.39, 0.0, 0.39):
        part.box(V(sx, 0.21, 0), (0.055, 0.43, 0.58), 'metal', ao=0.05)
    for sy in (0.06, 0.36):
        part.box(V(0, sy, 0), (0.88, 0.045, 0.58), 'metal', ao=0.04)
    part.box(V(0, 0.32, 0.295), (0.12, 0.12, 0.03), 'accent', bevel=0.008, ao=0.10)
    # Propped open chest lid tilted back along -Z
    with part.placed(Matrix.Translation(V(0, 0.42, -0.27)) @ Matrix.Rotation(math.radians(-68), 4, 'X')):
        part.box(V(0, 0.03, 0.27), (0.86, 0.06, 0.56), 'primary', bevel=0.012, ao=0.04)
        for sx in (-0.39, 0.0, 0.39):
            part.box(V(sx, 0.035, 0.27), (0.055, 0.07, 0.57), 'metal', ao=0.06)
    # Overflowing bolt bundles & black-powder mini-keg inside the chest
    for bx, bz, tilt in ((-0.20, 0.04, 14), (-0.12, -0.06, 22), (-0.26, -0.04, 8), (0.02, 0.06, -12)):
        with part.placed(Matrix.Translation(V(bx, 0.44, bz)) @ Matrix.Rotation(math.radians(tilt), 4, 'Z')):
            part.prism(V(0, -0.06, 0), V(0, 0.28, 0), 0.012, 0.010, 4, 'primary', up=Z)
            part.prism(V(0, 0.28, 0), V(0, 0.36, 0), 0.022, 0.003, 4, 'metal', up=Z)
            part.box(V(0, 0.02, 0), (0.052, 0.065, 0.012), 'accent', ao=0.08)
    # Banded powder keg nestled on right half of supply crate
    part.lathe([(0.11, 0.41), (0.135, 0.50), (0.11, 0.59)], 7, 'secondary', center=(0.21, 0, 0.02),
               cap_start=True, cap_end=True, ao=0.02)
    part.lathe([(0.138, 0.47), (0.138, 0.53)], 7, 'accent', center=(0.21, 0, 0.02), ao=0.08)


def prop_deploy_med_crate(part):
    """Open apothecary field medical chest with clear crimson/white cross emblem, bandages & herb vials."""
    # Cream-plastered & oak-framed apothecary field chest (0.82 x 0.42 x 0.52 m)
    part.box(V(0, 0.20, 0), (0.82, 0.40, 0.52), 'skin', bevel=0.016, ao=0.02)
    part.box(V(0, 0.39, 0), (0.70, 0.05, 0.40), 'secondary', ao=-0.20)
    # Oak framing rails & iron corners
    for sy in (0.04, 0.37):
        part.box(V(0, sy, 0), (0.84, 0.05, 0.54), 'primary', ao=-0.04)
    for sx in (-0.39, 0.39):
        for sz in (-0.24, 0.24):
            part.box(V(sx, 0.20, sz), (0.06, 0.42, 0.06), 'metal', ao=0.04)
    # Bold raised crimson medical cross emblem on front (+Z) & sides
    part.box(V(0, 0.20, 0.268), (0.068, 0.210, 0.022), 'accent', ao=0.14)
    part.box(V(0, 0.20, 0.268), (0.210, 0.068, 0.022), 'accent', ao=0.14)
    # Propped open lid with inner cross placard
    with part.placed(Matrix.Translation(V(0, 0.40, -0.25)) @ Matrix.Rotation(math.radians(-72), 4, 'X')):
        part.box(V(0, 0.03, 0.25), (0.82, 0.06, 0.52), 'primary', bevel=0.012, ao=0.04)
        part.box(V(0, -0.004, 0.25), (0.42, 0.014, 0.34), 'skin', ao=0.08)
        part.box(V(0, -0.014, 0.25), (0.060, 0.014, 0.180), 'accent', ao=0.14)
        part.box(V(0, -0.014, 0.25), (0.180, 0.014, 0.060), 'accent', ao=0.14)
    # Rolled linen bandages + 3 glowing apothecary glass flasks inside chest
    for bx in (-0.22, -0.09):
        part.prism(V(bx, 0.45, -0.11), V(bx, 0.45, 0.11), 0.052, 0.052, 6, 'skin', up=Y, cap_start=True, cap_end=True, ao=0.10)
        part.prism(V(bx, 0.45, -0.02), V(bx, 0.45, 0.02), 0.056, 0.056, 6, 'accent', up=Y)
    for fx, fz, h in ((0.10, 0.04, 0.17), (0.22, -0.04, 0.20), (0.24, 0.09, 0.15)):
        part.lathe([(0.042, 0.40), (0.048, 0.40 + h * 0.48), (0.020, 0.40 + h * 0.82), (0.024, 0.40 + h)],
                   6, 'eye', center=(fx, 0, fz), cap_start=True, cap_end=True, ao=0.18)


def prop_proj_bolt(part):
    """Heavy steel-tipped crossbow quarrel bolt (grounded cleanly at y = 0, aiming +Z)."""
    cy = 0.048
    # Tapered ash shaft
    part.prism(V(0, cy, -0.26), V(0, cy, 0.16), 0.012, 0.014, 5, 'primary', up=Y, cap_start=True, ao=0.02)
    # Faceted armor-piercing forged-steel bodkin head
    part.loft(
        [pk.ring(V(0, cy, 0.15), X, Y, 0.017, 0.017, 4),
         pk.ring(V(0, cy, 0.20), X, Y, 0.026, 0.022, 4)],
        'metal', tip_end=V(0, cy, 0.30), cap_start=True, ao=0.10,
    )
    # Twin sturdy leather/wood stabilizer vanes resting at y = 0
    for side in (-1, 1):
        with part.placed(Matrix.Translation(V(0, cy, -0.18)) @ Matrix.Rotation(math.radians(side * 45), 4, 'Z')):
            part.box(V(0, -0.030, 0), (0.010, 0.056, 0.135), 'accent', taper=(0.8, 0.65), ao=0.06)
    # Rear brass nock collar
    part.prism(V(0, cy, -0.28), V(0, cy, -0.25), 0.015, 0.014, 5, 'accent', up=Y, cap_start=True)


def prop_proj_arrow(part):
    """Long medieval war arrow with steel broadhead & 3-vane fletching (grounded at y = 0, aiming +Z)."""
    cy = 0.048
    part.prism(V(0, cy, -0.42), V(0, cy, 0.28), 0.009, 0.010, 5, 'primary', up=Y, cap_start=True, ao=0.02)
    # Barbed medieval broadhead blade
    part.slab(
        [V(0, cy, 0.42), V(0.036, cy, 0.28), V(0.012, cy, 0.30), V(0, cy, 0.26), V(-0.012, cy, 0.30), V(-0.036, cy, 0.28)],
        0.010, 'metal', normal=Y, shrink=0.72, back=True, ao=0.10,
    )
    # 3-vane feathered fletching (bottom two vanes sit cleanly at y = 0)
    for k in range(3):
        ang = math.radians(90 + k * 120)
        with part.placed(Matrix.Translation(V(0, cy, -0.33)) @ Matrix.Rotation(ang, 4, 'Z')):
            part.box(V(0.028, 0, 0), (0.046, 0.008, 0.155), 'accent' if k == 0 else 'skin', taper=(0.75, 0.65), ao=0.08)


def prop_proj_mortar_shell(part):
    """Cast-iron explosive siege mortar bomb with brass lifting lugs & burning fuse (grounded at y = 0)."""
    # Faceted cast-iron sphere
    part.lathe(
        [(0.065, 0.0), (0.145, 0.045), (0.175, 0.125), (0.170, 0.205), (0.125, 0.275), (0.052, 0.310)],
        8, 'metal', cap_start=True, cap_end=True,
        band_ao=[-0.12, -0.04, 0.02, 0.06, 0.08],
    )
    # Riveted equatorial brass band & twin lifting lugs
    part.lathe([(0.182, 0.145), (0.182, 0.185)], 8, 'accent', ao=0.08)
    for side in (-1, 1):
        part.box(V(side * 0.150, 0.235, 0), (0.050, 0.048, 0.036), 'accent', bevel=0.008, ao=0.08)
    # Wooden fuse plug + sizzling fuse cord & glowing ember spark
    part.lathe([(0.042, 0.305), (0.036, 0.355)], 6, 'primary', cap_end=True, ao=0.04)
    part.tube([V(0, 0.350, 0), V(0.028, 0.405, 0.018), V(0.064, 0.430, 0.034)],
              [0.012, 0.010, 0.008], 4, 'skin', up=Z, cap_end=True)
    part.box(V(0.072, 0.435, 0.038), (0.036, 0.036, 0.036), 'eye', ao=0.22)


def prop_proj_catapult_boulder(part):
    """Angular chiseled siege boulder bound in snug iron incendiary-cage straps (grounded at y = 0)."""
    # Chunky 7-sided faceted stone boulder with natural uneven stone facets
    part.lathe(
        [(0.12, 0.0), (0.24, 0.07), (0.29, 0.20), (0.28, 0.34), (0.20, 0.46), (0.09, 0.52)],
        7, 'skin', scale_z=0.92, cap_start=True, cap_end=True,
        band_ao=[-0.12, -0.04, 0.02, 0.06, 0.08],
    )
    # Secondary crag rock shoulder fused into boulder for unmistakable rough-hewn rock silhouette
    with part.placed(Matrix.Translation(V(0.10, 0.04, 0.06)) @ Matrix.Rotation(0.45, 4, 'Y')):
        part.lathe(
            [(0.11, 0.0), (0.19, 0.14), (0.16, 0.28), (0.08, 0.36)],
            5, 'skin', cap_start=True, cap_end=True, ao=0.04,
        )
    # Snug forged-iron equatorial band & meridian straps hugging the boulder
    part.lathe([(0.305, 0.23), (0.305, 0.29)], 7, 'metal', scale_z=0.94, ao=0.08)
    for ang in (0.0, math.pi / 2.0):
        with part.placed(Matrix.Translation(V(0.0, 0.26, 0.0)) @ Matrix.Rotation(ang, 4, 'Y')):
            # Four-segment iron strap hugging top/sides of boulder
            part.box(V(0.0, 0.255, 0.0), (0.28, 0.036, 0.055), 'metal', ao=0.08)
            for sx in (-1, 1):
                part.prism(V(sx * 0.14, 0.255, 0.0), V(sx * 0.28, 0.0, 0.0), 0.026, 0.026, 4, 'metal', up=Z, ao=0.06)
    # Charred pitch-soaked incendiary knot tucked at crown
    part.lathe([(0.07, 0.50), (0.09, 0.56), (0.03, 0.62)], 5, 'secondary', cap_end=True, ao=-0.06)


# ==========================================================================
# REGISTRY EXPORTS
# ==========================================================================

MEDIEVAL_SHOOTER_HELD = [
    (held_repeating_crossbow, 'Repeating Crossbow', 'hand_r'),
    (held_heavy_arbalest, 'Heavy Siege Arbalest', 'hand_r'),
    (held_handgonne, 'Iron-Banded Handgonne', 'hand_r'),
    (held_blunderbuss, 'Brass Bell Blunderbuss', 'hand_r'),
    (held_pistol_crossbow, 'Pistol Crossbow', 'hand_r'),
    (held_siege_hand_mortar, 'Bronze Siege Hand Mortar', 'hand_r'),
    (held_powder_keg, 'Black-Powder Keg Charge', 'hand_l'),
    (held_smoke_pot, 'Alchemist Smoke Pot', 'hand_l'),
    (held_flash_pot, 'Alchemist Sunfire Flash Pot', 'hand_l'),
    (held_bandage_roll, 'Linen Bandage Roll', 'hand_l'),
    (held_apothecary_satchel, 'Apothecary Revive Satchel', 'hand_l'),
    (held_spyglass, 'Brass Recon Spyglass', 'hand_l'),
    (held_grappling_hook, 'Iron Grappling Hook', 'hand_r'),
]

MEDIEVAL_SHOOTER_PROPS = [
    (prop_deploy_ammo_crate, 'Deployable Ammo Supply Chest'),
    (prop_deploy_med_crate, 'Deployable Apothecary Med Chest'),
    (prop_proj_bolt, 'Heavy Crossbow Quarrel Bolt'),
    (prop_proj_arrow, 'Medieval War Arrow'),
    (prop_proj_mortar_shell, 'Explosive Iron Mortar Shell'),
    (prop_proj_catapult_boulder, 'Iron-Bound Siege Boulder'),
]


def medieval_faction_presets(preset_fn):
    """2-Faction tactical medieval shooter presets (Azure/Silver vs Crimson/Gold)."""
    return [
        preset_fn(
            'medieval', 'medieval_azure_arbalest', 'Azure Vanguard Arbalest', 'Ranged_2H_Aiming',
            {'skin': '#d8a67e', 'hair': '#3e2d24', 'primary': '#265394', 'secondary': '#3c4554',
             'accent': '#d4dde8', 'metal': '#a8b4c2', 'eye': '#2e5d8c'},
            body='body_athletic', head='head_hero', hair='hair_short_part',
            torso='torso_medieval_ranger_jerkin', legs='legs_medieval_greaves',
            headwear='headwear_kettle_helm', back='back_medieval_quiver',
            right='held_heavy_arbalest',
            height=1.00, legRatio=0.93, headScale=1.08, shoulderWidth=1.00, torsoBulk=1.00,
            limbThickness=1.00, footScale=1.06, faceJaw=0.25, faceBrow=-0.20,
        ),
        preset_fn(
            'medieval', 'medieval_crimson_handgonner', 'Crimson Order Handgonner', 'Ranged_2H_Aiming',
            {'skin': '#bc8358', 'hair': '#2b2422', 'primary': '#9e262b', 'secondary': '#4e3422',
             'accent': '#e0ad38', 'metal': '#949ca6', 'eye': '#63462c'},
            body='body_athletic', head='head_trimmed_beard', hair='hair_short_part',
            torso='torso_medieval_knight', legs='legs_medieval_greaves',
            headwear='headwear_sallet_helm', back='back_medieval_cloak',
            right='held_handgonne',
            height=1.01, legRatio=0.92, headScale=1.08, shoulderWidth=1.00, torsoBulk=1.00,
            limbThickness=1.00, footScale=1.06, faceJaw=0.35, faceBrow=-0.30,
        ),
    ]
