"""Grounded late-medieval BattleBit-style shooter held weapons, gadgets,
deployable class crates, projectiles, and 2-faction combat presets.

Every held item obeys:
  - Canonical grip frame (rule M3): origin (0, 0, 0) at palm center, handle +Y, aim +Z
  - Palm-back clearance (`minX >= -0.032` for hand_r, `maxX <= 0.032` for hand_l in grip box)
  - Effective cross-pack triangle ceiling: hand_r <= 192 tris, hand_l <= 152 tris (<= 400 budget)
  - 7 semantic UV regions (Poly_Atlas_Mat, single material, FrontSide only)
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from mathutils import Matrix

import polykit as pk
from polykit import V, X, Y, Z


# Proven 2H firearm / crossbow right-hand alignment clearing palm, forearm & chest (matching held_rifle).
RANGED_2H_XFORM = Matrix.Translation(V(-0.017, 0.018, 0.022)) @ Matrix.Rotation(math.radians(-13), 4, 'Y')
SIDEARM_1H_XFORM = Matrix.Translation(V(-0.018, 0.022, 0.028)) @ Matrix.Rotation(math.radians(-14), 4, 'Y')

_FACTIONS_JSON = Path(__file__).resolve().parent.parent / 'contracts' / 'data' / 'faction-palettes.json'


def _load_faction_palettes() -> dict[str, dict]:
    raw = json.loads(_FACTIONS_JSON.read_text(encoding='utf-8'))
    return {f['id']: f for f in raw['factions']}


# ==========================================================================
# HELD RANGED WEAPONS (hand_r, <= 192 tris each)
# ==========================================================================

def held_repeating_crossbow(part):
    """Late-medieval Chu-ko-nu / repeating crossbow (Assault Rifle / SMG role): slim slatted hopper & lever."""
    with part.placed(RANGED_2H_XFORM):
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ Matrix.Rotation(math.radians(-14), 4, 'X')):
            part.box(V(0, 0, 0), (0.024, 0.092, 0.042), 'secondary', taper=0.90)
        # Compact oak tiller rail (+Z forward) & rear wrist bridge
        part.box(V(0, 0.042, 0.270), (0.032, 0.042, 0.450), 'primary', bevel=0.006, ao=-0.02)
        part.box(V(0, 0.038, 0.005), (0.024, 0.052, 0.100), 'secondary', ao=-0.04)
        # Slimmer dark-oak slatted bolt hopper (no garish bright lid!) + small brass front latch
        part.box(V(0, 0.100, 0.210), (0.044, 0.076, 0.230), 'secondary', bevel=0.006, ao=0.02)
        part.box(V(0, 0.142, 0.210), (0.046, 0.014, 0.210), 'primary', ao=0.04)
        part.box(V(0, 0.076, 0.345), (0.028, 0.026, 0.048), 'accent', ao=0.08)
        # Curved forged-steel crossbow prod arms + taut string
        for side in (-1, 1):
            p0 = V(side * 0.020, 0.056, 0.460)
            p1 = V(side * 0.135, 0.056, 0.425)
            p2 = V(side * 0.220, 0.056, 0.340)
            part.prism(p0, p1, 0.017, 0.014, 4, 'metal', up=Y, cap_start=False, cap_end=False, ao=0.06)
            part.prism(p1, p2, 0.014, 0.009, 4, 'metal', up=Y, cap_start=False, cap_end=True, ao=0.08)
            part.prism(p2, V(0, 0.068, 0.190), 0.004, 0.004, 3, 'metal', up=Y, cap_start=False, cap_end=False)
        # Distinct rear-linked repeating cocking lever arm under stock
        part.prism(V(0, 0.012, 0.120), V(0, 0.070, 0.085), 0.010, 0.009, 4, 'metal', up=X, ao=-0.04)
        part.box(V(0, 0.004, 0.165), (0.018, 0.026, 0.110), 'metal', ao=-0.06)


def held_heavy_arbalest(part):
    """Heavy steel siege arbalest (Sniper / DMR role): long stock, bold broad steel prod, stirrup & windlass."""
    with part.placed(RANGED_2H_XFORM):
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ Matrix.Rotation(math.radians(-14), 4, 'X')):
            part.box(V(0, 0, 0), (0.024, 0.094, 0.042), 'secondary', taper=0.90)
        # Long dark-walnut arbalest tiller (+Z to 0.78 m) with pale horn inlay bolt groove
        part.box(V(0, 0.044, 0.005), (0.024, 0.048, 0.105), 'secondary', ao=-0.04)
        part.box(V(0, 0.046, 0.420), (0.036, 0.046, 0.740), 'secondary', bevel=0.006, ao=-0.02)
        part.box(V(0, 0.072, 0.420), (0.018, 0.012, 0.690), 'primary', ao=0.04)
        # Raised peep sight & top-mounted cranequin windlass crank (cleanly above palm box y > 0.078)
        part.box(V(0, 0.104, 0.082), (0.026, 0.044, 0.026), 'accent', ao=0.10)
        part.prism(V(-0.044, 0.098, -0.014), V(0.044, 0.098, -0.014), 0.014, 0.014, 4, 'metal', up=Y)
        part.box(V(0.044, 0.124, -0.014), (0.014, 0.052, 0.014), 'accent', ao=0.08)
        # Bold, thick-limbed forged-steel siege prod (wider visual leaf-spring profile within walk bounds)
        for side in (-1, 1):
            p0 = V(side * 0.020, 0.068, 0.725)
            p1 = V(side * 0.160, 0.068, 0.680)
            p2 = V(side * 0.255, 0.068, 0.560)
            part.prism(p0, p1, 0.026, 0.021, 4, 'metal', up=Y, cap_start=False, cap_end=False, ao=0.08)
            part.prism(p1, p2, 0.021, 0.012, 4, 'metal', up=Y, cap_start=False, cap_end=True, ao=0.10)
            part.prism(p2, V(0, 0.080, 0.250), 0.004, 0.004, 3, 'metal', up=Y, cap_start=False, cap_end=False)
        # Front forged-iron foot loading stirrup
        part.box(V(0, 0.046, 0.840), (0.110, 0.018, 0.024), 'metal', ao=0.06)
        # Loaded steel quarrel bolt protruding forward
        part.prism(V(0, 0.084, 0.260), V(0, 0.084, 0.850), 0.008, 0.006, 3, 'metal', up=Y,
                   tip_end=V(0, 0.084, 0.915), ao=0.12)


def held_handgonne(part):
    """Long iron-banded late-medieval handgonne / arquebus (Battle Rifle role): muted wood + forged iron + 1 brass band."""
    with part.placed(RANGED_2H_XFORM):
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ Matrix.Rotation(math.radians(-14), 4, 'X')):
            part.box(V(0, 0, 0), (0.024, 0.094, 0.042), 'secondary', taper=0.90)
        # Long slender arquebus tiller stock
        part.box(V(0, 0.036, 0.005), (0.024, 0.048, 0.100), 'secondary', ao=-0.04)
        part.box(V(0, 0.038, 0.305), (0.034, 0.044, 0.500), 'primary', bevel=0.006, ao=-0.02)
        # Long octagonal forged-iron cannon barrel (+Z to 0.89 m — longest silhouette in firearm family!)
        part.tube(
            [V(0, 0.074, 0.045), V(0, 0.074, 0.810), V(0, 0.074, 0.885)],
            [0.024, 0.021, 0.028], 6, 'metal', up=Y, cap_start=True, cap_end=True, ao=0.06,
        )
        # Two dark forged-iron barrel bands + ONE focal brass breech collar
        part.box(V(0, 0.066, 0.165), (0.052, 0.064, 0.034), 'accent', ao=0.08)
        for bz in (0.410, 0.655):
            part.box(V(0, 0.068, bz), (0.048, 0.058, 0.026), 'metal', ao=-0.02)
        # Side flashpan & curved iron serpentine matchlock lever
        part.box(V(-0.022, 0.074, 0.105), (0.018, 0.022, 0.046), 'metal', ao=0.06)
        part.prism(V(-0.022, 0.038, 0.075), V(-0.022, 0.096, 0.120), 0.008, 0.006, 4, 'metal', up=X)
        # Front sight & under-barrel ramrod
        part.plate(V(0, 0.100, 0.850), Y, Z, 0.012, 0.024, 0.020, 'metal', shrink=0.55)
        part.prism(V(0, 0.028, 0.540), V(0, 0.028, 0.850), 0.007, 0.007, 4, 'secondary', up=Y)


def held_blunderbuss(part):
    """Mid-length flared-bell blunderbuss (Shotgun role): iron breech flaring into dramatic trumpet bell muzzle."""
    with part.placed(RANGED_2H_XFORM):
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ Matrix.Rotation(math.radians(-14), 4, 'X')):
            part.box(V(0, 0, 0), (0.024, 0.094, 0.042), 'secondary', taper=0.90)
        # Short stout carved wooden stock
        part.box(V(0, 0.036, 0.005), (0.024, 0.050, 0.100), 'secondary')
        part.box(V(0, 0.038, 0.225), (0.036, 0.048, 0.340), 'primary', bevel=0.008, ao=-0.02)
        # Muted forged-iron barrel flaring dramatically into ONE focal brass trumpet bell collar!
        part.tube(
            [V(0, 0.076, 0.045), V(0, 0.076, 0.320), V(0, 0.076, 0.460), V(0, 0.076, 0.555)],
            [0.024, 0.023, 0.040, 0.068], 8, 'metal', up=Y,
            band_regions=['metal', 'metal', 'accent'],
            cap_start=True, cap_end=True, ao=0.08,
        )
        # Deep recessed dark bore on muzzle front
        part.plate(V(0, 0.076, 0.557), Z, Y, 0.088, 0.088, 0.004, 'eye', shrink=0.88, ao=-0.42)
        # Iron barrel strap, lockplate & trigger guard
        part.box(V(0, 0.070, 0.310), (0.054, 0.054, 0.028), 'metal', ao=0.06)
        part.box(V(-0.022, 0.058, 0.115), (0.016, 0.038, 0.105), 'metal', ao=0.04)
        part.box(V(0, 0.002, 0.085), (0.016, 0.026, 0.074), 'metal', ao=-0.04)


def held_pistol_crossbow(part):
    """Compact 1H pistol crossbow (Sidearm role): noticeably short forward mass ahead of grip."""
    with part.placed(SIDEARM_1H_XFORM):
        with part.placed(Matrix.Translation(V(0, -0.014, -0.004)) @ Matrix.Rotation(math.radians(-12), 4, 'X')):
            part.box(V(0, 0, 0), (0.022, 0.090, 0.040), 'secondary', bevel=0.006, taper=0.92)
        # Short compact oak rail (z_max = 0.20 m — unmistakably shorter than 2H crossbows!)
        part.box(V(0, 0.042, 0.088), (0.022, 0.034, 0.215), 'primary', bevel=0.006, ao=0.02)
        part.box(V(0, 0.064, 0.045), (0.020, 0.018, 0.038), 'accent', ao=0.08)
        # Compact swept steel prod arms + taut string
        for side in (-1, 1):
            p0 = V(side * 0.014, 0.046, 0.185)
            p1 = V(side * 0.145, 0.046, 0.130)
            part.prism(p0, p1, 0.013, 0.007, 4, 'metal', up=Y, cap_start=False, cap_end=True, ao=0.08)
            part.prism(p1, V(0, 0.058, 0.045), 0.004, 0.004, 3, 'metal', up=Y, cap_start=False, cap_end=False)
        # Loaded steel mini-bolt tip
        part.prism(V(0, 0.062, 0.045), V(0, 0.062, 0.205), 0.006, 0.005, 4, 'metal', up=Y,
                   tip_end=V(0, 0.062, 0.240), ao=0.10)


def held_siege_hand_mortar(part):
    """Deep-bodied short iron siege hand mortar (RPG role): muted oak + forged iron cup + 1 brass band."""
    with part.placed(RANGED_2H_XFORM):
        with part.placed(Matrix.Translation(V(0, -0.016, -0.004)) @ Matrix.Rotation(math.radians(-14), 4, 'X')):
            part.box(V(0, 0, 0), (0.024, 0.094, 0.042), 'secondary', taper=0.90)
        # Deep, stubby braced timber mortar bed
        part.box(V(0, 0.036, 0.005), (0.024, 0.052, 0.095), 'secondary', ao=-0.04)
        part.box(V(0, 0.034, 0.200), (0.048, 0.062, 0.300), 'secondary', bevel=0.008, ao=-0.04)
        # Heavy wide-bore forged-iron siege mortar cup (muted iron body + ONE focal brass collar ring!)
        part.tube(
            [V(0, 0.104, 0.085), V(0, 0.104, 0.195), V(0, 0.104, 0.355), V(0, 0.104, 0.425)],
            [0.038, 0.076, 0.080, 0.088], 8, 'metal', up=Y,
            band_regions=['metal', 'metal', 'metal'],
            cap_start=True, cap_end=True, ao=0.04,
        )
        # Single focal tarnished-brass reinforcing hoop around waist of cup
        part.tube([V(0, 0.104, 0.255), V(0, 0.104, 0.295)], [0.086, 0.086], 8, 'accent', up=Y, ao=0.08)
        # Deep recessed mortar bore + forged iron trunnion lugs & leaf sight
        part.plate(V(0, 0.104, 0.428), Z, Y, 0.124, 0.124, 0.004, 'eye', shrink=0.88, ao=-0.44)
        part.box(V(0, 0.104, 0.275), (0.172, 0.032, 0.036), 'metal', ao=0.04)
        part.plate(V(0, 0.186, 0.195), Y, Z, 0.028, 0.040, 0.026, 'metal', shrink=0.65, ao=0.08)


def held_grappling_hook(part):
    """3-prong forged-iron grappling hook with wide open prong silhouette + coiled rope (hand_r, <= 192 tris)."""
    part.tube([V(0, -0.10, 0), V(0, 0.0, 0), V(0, 0.27, 0)], [0.017, 0.018, 0.020], 5, 'secondary',
              up=Z, band_regions=['secondary', 'metal'], cap_start=True, cap_end=True, ao=0.02)
    part.lathe([(0.022, 0.24), (0.032, 0.28), (0.020, 0.31)], 5, 'metal', cap_end=True, ao=0.08)
    # Three wide-arched barbed iron flukes leaving unmistakable open daylight between shaft & tips
    for k in range(3):
        ang = k * math.tau / 3.0 + math.pi / 6.0
        ca, sa = math.cos(ang), math.sin(ang)
        p0 = V(ca * 0.018, 0.285, sa * 0.018)
        p1 = V(ca * 0.145, 0.335, sa * 0.145)
        p2 = V(ca * 0.175, 0.195, sa * 0.175)
        part.prism(p0, p1, 0.014, 0.011, 3, 'metal', up=Y, cap_start=False, cap_end=False, ao=0.08)
        part.prism(p1, p2, 0.011, 0.002, 3, 'metal', up=Y, cap_start=False, cap_end=True, ao=0.12)
    # Pommel eye-ring + coiled hemp rope bundle below pommel
    part.box(V(0, -0.115, 0), (0.044, 0.036, 0.024), 'metal', ao=0.08)
    part.box(V(0, -0.178, 0), (0.092, 0.082, 0.044), 'primary', bevel=0.008, ao=0.02)


# ==========================================================================
# HELD TACTICAL GADGETS & THROWABLES (hand_l, <= 152 tris each)
# ==========================================================================

def held_powder_keg(part):
    """Broad-stave oak black-powder demolition charge + iron hoops & lit fuse (hand_l, <= 152 tris)."""
    part.tube([V(0.006, -0.050, 0), V(0.006, 0.0, 0), V(0.006, 0.050, 0)], [0.013, 0.013, 0.013], 4, 'secondary',
              up=Z, cap_start=True, cap_end=True)
    cx, cz = 0.095, 0.132
    for hy in (-0.046, 0.046):
        part.prism(V(0.006, hy, 0.0), V(0.018, hy, 0.048), 0.008, 0.008, 3, 'metal', up=X)
        part.prism(V(0.018, hy, 0.048), V(cx - 0.024, hy, cz - 0.036), 0.008, 0.008, 3, 'metal', up=X)
    with part.placed(Matrix.Translation(V(cx, 0.0, cz))):
        # Broad 6-stave faceted oak keg belly (clear wooden staves + recessed iron hoops)
        part.lathe(
            [(0.070, -0.110), (0.098, -0.050), (0.098, 0.050), (0.070, 0.110)],
            6, 'primary', cap_start=True, cap_end=True,
            band_regions=['primary', 'primary', 'primary'],
            band_ao=[-0.06, 0.04, -0.06],
        )
        for hy in (-0.062, 0.062):
            part.lathe([(0.102, hy - 0.014), (0.102, hy + 0.014)], 6, 'metal', ao=0.06)
        # Curving wax-dipped fuse cord & glowing spark tip
        part.prism(V(0, 0.108, 0), V(0.036, 0.172, 0.024), 0.009, 0.007, 3, 'secondary', up=Z, cap_end=True)
        part.box(V(0.040, 0.178, 0.028), (0.026, 0.026, 0.026), 'accent', ao=0.22)


def held_smoke_pot(part):
    """Throwable ceramic alchemist smoke pot with pronounced clay shoulder & pinched neck (hand_l)."""
    part.tube([V(0.004, -0.042, 0), V(0.004, 0.0, 0), V(0.004, 0.042, 0)], [0.012, 0.012, 0.012], 4, 'metal',
              up=Z, cap_start=True, cap_end=True)
    cx, cz = 0.062, 0.118
    part.prism(V(0.004, 0.036, 0.0), V(0.014, 0.056, 0.042), 0.007, 0.007, 4, 'metal', up=X)
    part.prism(V(0.014, 0.056, 0.042), V(cx, 0.072, cz), 0.007, 0.007, 4, 'metal', up=X)
    with part.placed(Matrix.Translation(V(cx, -0.014, cz))):
        # Pronounced ceramic belly -> stepped shoulder -> narrow pinched bottle neck -> flared lip
        part.lathe(
            [(0.040, -0.082), (0.082, -0.036), (0.086, 0.016), (0.052, 0.054),
             (0.024, 0.072), (0.026, 0.096), (0.038, 0.108)],
            7, 'primary', cap_start=True, cap_end=True,
            band_regions=['secondary', 'primary', 'primary', 'secondary', 'metal', 'eye'],
            band_ao=[-0.08, 0.04, 0.02, -0.04, 0.08, -0.14],
        )
        part.box(V(0, 0.118, 0), (0.018, 0.024, 0.018), 'eye', ao=-0.20)


def held_flash_pot(part):
    """Throwable open-framed bronze diamond sunfire flash pot (hand_l, crisp diamond cage silhouette)."""
    part.tube([V(0.004, -0.042, 0), V(0.004, 0.0, 0), V(0.004, 0.042, 0)], [0.012, 0.012, 0.012], 4, 'metal',
              up=Z, cap_start=True, cap_end=True)
    cx, cz = 0.064, 0.118
    part.prism(V(0.004, 0.036, 0.0), V(0.014, 0.056, 0.042), 0.007, 0.007, 4, 'accent', up=X)
    part.prism(V(0.014, 0.056, 0.042), V(cx, 0.084, cz), 0.007, 0.007, 4, 'accent', up=X)
    with part.placed(Matrix.Translation(V(cx, -0.012, cz))):
        # Prominent glowing 4-sided diamond crystal core (unobscured by flat crossing slabs!)
        part.lathe(
            [(0.014, -0.094), (0.080, 0.0), (0.014, 0.094)],
            4, 'accent', phase=math.pi / 4, cap_start=True, cap_end=True, ao=0.22,
        )
        # Open-frame dark-iron diamond corner ribs hugging the 4 octahedron ridges (clear open silhouette)
        for k in range(4):
            a = k * math.pi * 0.5 + math.pi / 4
            vx, vz = math.cos(a) * 0.088, math.sin(a) * 0.088
            part.prism(V(0, 0.096, 0), V(vx, 0.0, vz), 0.009, 0.009, 3, 'metal', up=Y, ao=0.06)
            part.prism(V(vx, 0.0, vz), V(0, -0.096, 0), 0.009, 0.009, 3, 'metal', up=Y, ao=0.04)
        # Top cap collar
        part.box(V(0, 0.100, 0), (0.034, 0.022, 0.034), 'metal', ao=0.10)


def held_bandage_roll(part):
    """Medic rolled linen bandage: stable pale cloth (`metal` high-key, NEVER skin/gold), wrap seam & faction tie (hand_l)."""
    # High-key `metal` (+0.26 ao) reads as crisp pale off-white linen across Azure, Crimson, and neutral palettes,
    # while `primary` gives the center apothecary wrap tie faction identity.
    part.lathe(
        [(0.014, -0.046), (0.022, -0.042), (0.022, 0.042), (0.014, 0.046)],
        5, 'metal', cap_start=True, cap_end=True, ao=0.22,
    )
    # Continuous arched linen ribbon sweeping cleanly from grip wrap onto the main bandage roll
    part.box(V(0.012, 0.0, 0.046), (0.010, 0.082, 0.066), 'metal', ao=0.24)
    with part.placed(Matrix.Translation(V(0.026, 0.0, 0.086))):
        # Main soft-creased linen spool with recessed concave inner wrap core (6-sided -> <= 152 tris total!)
        part.lathe(
            [(0.015, -0.050), (0.046, -0.058), (0.050, 0.0), (0.046, 0.058), (0.015, 0.050)],
            6, 'metal', cap_start=True, cap_end=True,
            band_regions=['secondary', 'metal', 'metal', 'secondary'],
            band_ao=[-0.18, 0.26, 0.26, -0.18],
        )
        # Raised outer linen wrap-overlap lip along the spool side showing where cloth peels off
        part.box(V(0.026, 0.0, 0.044), (0.010, 0.114, 0.016), 'metal', ao=0.14)
        # Crisp faction-colored medical center tie band (`primary`)
        part.lathe([(0.053, -0.014), (0.053, 0.014)], 6, 'primary', ao=0.06)
        # Two-segment draped/bent cloth bandage tail fluttering forward & downward (+Z, -Y)
        with part.placed(Matrix.Translation(V(0.024, -0.008, 0.058)) @ Matrix.Rotation(math.radians(22), 4, 'X')):
            part.box(V(0.0, -0.018, 0.0), (0.008, 0.072, 0.062), 'metal', ao=0.24)
        with part.placed(Matrix.Translation(V(0.020, -0.066, 0.094)) @ Matrix.Rotation(math.radians(48), 4, 'X')):
            part.box(V(0.0, -0.016, 0.0), (0.008, 0.064, 0.056), 'metal', ao=0.18)


def held_apothecary_satchel(part):
    """Medic stitched leather apothecary satchel with open handle gap & tapered leather flap (hand_l, <= 152 tris)."""
    # Arched carry grip centered cleanly in palm (maxX <= 0.032) with generous open finger daylight under handle!
    part.tube([V(0.006, -0.052, 0), V(0.006, 0.0, 0), V(0.006, 0.052, 0)], [0.012, 0.012, 0.012], 4, 'secondary',
              up=Z, cap_start=True, cap_end=True)
    cx, cz = 0.118, 0.172
    # Two thin arched leather handle straps leaving clear daylight gap between grip & satchel spine
    for hy in (-0.048, 0.048):
        part.prism(V(0.006, hy, 0.0), V(0.018, hy, 0.048), 0.008, 0.008, 3, 'secondary', up=X)
        part.prism(V(0.018, hy, 0.048), V(cx - 0.052, hy, cz - 0.055), 0.008, 0.008, 3, 'secondary', up=X)
    with part.placed(Matrix.Translation(V(cx, 0.0, cz))):
        # Soft-tapered dark saddle-leather satchel pouch (never a flat rigid red brick!)
        part.box(V(0, 0.0, 0), (0.104, 0.195, 0.230), 'secondary', bevel=0.012, taper=(0.86, 0.92), ao=-0.06)
        # Tapered overlapping upper leather flap + brass buckle strap
        part.box(V(0.012, 0.054, 0), (0.108, 0.088, 0.220), 'secondary', taper=(0.90, 0.78), ao=0.03)
        part.box(V(0.062, 0.010, 0), (0.012, 0.032, 0.028), 'metal', ao=0.10)
        # Bold raised apothecary cross badge on outer (+X) leather face
        part.box(V(0.058, -0.038, 0), (0.012, 0.088, 0.026), 'accent', ao=0.14)
        part.box(V(0.058, -0.038, 0), (0.012, 0.026, 0.088), 'accent', ao=0.14)
        # Twin corked glass herb vials strapped onto front (+Z) pocket
        for vy in (-0.032, 0.032):
            part.prism(V(0.016, vy, 0.122), V(0.016, vy, 0.158), 0.015, 0.013, 4, 'eye', up=Y,
                       cap_start=True, cap_end=True, ao=0.16)


def held_spyglass(part):
    """Recon 3-stage telescoping brass & leather spyglass with bold flared objective lens (hand_l)."""
    part.tube([V(0, -0.042, 0), V(0, 0.0, 0), V(0, 0.042, 0)], [0.016, 0.017, 0.016], 6, 'secondary',
              up=Z, cap_start=True, cap_end=True)
    with part.placed(Matrix.Translation(V(0.0, 0.028, 0.048))):
        part.tube(
            [V(0, 0, -0.090), V(0, 0, 0.040), V(0, 0, 0.046), V(0, 0, 0.175), V(0, 0, 0.182), V(0, 0, 0.305)],
            [0.017, 0.021, 0.027, 0.028, 0.040, 0.048], 7, 'accent', up=Y,
            band_regions=['accent', 'secondary', 'secondary', 'accent', 'accent'],
            cap_start=True, cap_end=True, ao=0.06,
        )
        # Larger reflective objective glass lens face at front (+Z) & eyepiece at rear (-Z)
        part.plate(V(0, 0, 0.308), Z, Y, 0.074, 0.074, 0.004, 'eye', shrink=0.88, ao=0.22)
        part.plate(V(0, 0, -0.093), -Z, Y, 0.024, 0.024, 0.004, 'eye', shrink=0.86, ao=0.14)


# ==========================================================================
# DEPLOYABLE CLASS CRATES & WORLD PROJECTILES (medieval world leaf)
# ==========================================================================

def prop_deploy_ammo_crate(part):
    """Open iron-banded oak ammo supply chest with side ammo chevrons & cohesive bolt bundle."""
    part.box(V(0, 0.21, 0), (0.86, 0.42, 0.56), 'primary', bevel=0.016, ao=-0.04)
    part.box(V(0, 0.40, 0), (0.74, 0.06, 0.44), 'secondary', ao=-0.22)
    for sx in (-0.39, 0.0, 0.39):
        part.box(V(sx, 0.21, 0), (0.055, 0.43, 0.58), 'metal', ao=0.05)
    for sy in (0.06, 0.36):
        part.box(V(0, sy, 0), (0.88, 0.045, 0.58), 'metal', ao=0.04)
    # Front brass clasp + bold side ammo bolt-chevron plaques on BOTH +/-X sides!
    part.box(V(0, 0.30, 0.295), (0.12, 0.12, 0.03), 'accent', bevel=0.008, ao=0.10)
    for side in (-1, 1):
        px = side * 0.442
        part.box(V(px, 0.21, 0.0), (0.018, 0.18, 0.22), 'secondary', ao=-0.04)
        # Stylized twin arrow/bolt bars on side plaque so crate reads as AMMO from 360 deg
        for dz in (-0.045, 0.045):
            part.box(V(px + side * 0.008, 0.20, dz), (0.014, 0.13, 0.030), 'accent', ao=0.12)
            part.box(V(px + side * 0.008, 0.265, dz), (0.016, 0.042, 0.054), 'metal', ao=0.10)
    # Propped open chest lid tilted back along -Z
    with part.placed(Matrix.Translation(V(0, 0.42, -0.27)) @ Matrix.Rotation(math.radians(-68), 4, 'X')):
        part.box(V(0, 0.03, 0.27), (0.86, 0.06, 0.56), 'primary', bevel=0.012, ao=0.04)
        for sx in (-0.39, 0.0, 0.39):
            part.box(V(sx, 0.035, 0.27), (0.055, 0.07, 0.57), 'metal', ao=0.06)
    # Cohesive strapped crossbow-bolt quiver bundle on left half (one strong readable silhouette!)
    with part.placed(Matrix.Translation(V(-0.18, 0.44, 0.0)) @ Matrix.Rotation(math.radians(16), 4, 'Z')):
        part.lathe([(0.105, -0.04), (0.115, 0.14)], 6, 'secondary', cap_start=True, cap_end=True, ao=-0.04)
        part.lathe([(0.120, 0.03), (0.120, 0.07)], 6, 'accent', ao=0.08)
        for ox, oz in ((-0.045, -0.035), (0.045, -0.035), (0.0, 0.045), (0.0, -0.010)):
            part.prism(V(ox, 0.08, oz), V(ox, 0.26, oz), 0.014, 0.012, 4, 'primary', up=Z)
            part.prism(V(ox, 0.26, oz), V(ox, 0.35, oz), 0.024, 0.003, 4, 'metal', up=Z)
    # Banded powder keg nestled on right half of supply crate
    part.lathe([(0.11, 0.41), (0.138, 0.50), (0.11, 0.59)], 7, 'secondary', center=(0.21, 0, 0.02),
               cap_start=True, cap_end=True, ao=0.02)
    part.lathe([(0.142, 0.47), (0.142, 0.53)], 7, 'accent', center=(0.21, 0, 0.02), ao=0.08)


def prop_deploy_med_crate(part):
    """Open apothecary field medical chest with front, lid, AND side medical cross emblems."""
    part.box(V(0, 0.20, 0), (0.82, 0.40, 0.52), 'skin', bevel=0.016, ao=0.02)
    part.box(V(0, 0.39, 0), (0.70, 0.05, 0.40), 'secondary', ao=-0.20)
    for sy in (0.04, 0.37):
        part.box(V(0, sy, 0), (0.84, 0.05, 0.54), 'primary', ao=-0.04)
    for sx in (-0.39, 0.39):
        for sz in (-0.24, 0.24):
            part.box(V(sx, 0.20, sz), (0.06, 0.42, 0.06), 'metal', ao=0.04)
    # Bold raised crimson medical cross on front (+Z) AND both left/right (+/-X) sides!
    part.box(V(0, 0.20, 0.268), (0.068, 0.210, 0.022), 'accent', ao=0.14)
    part.box(V(0, 0.20, 0.268), (0.210, 0.068, 0.022), 'accent', ao=0.14)
    for side in (-1, 1):
        px = side * 0.418
        part.box(V(px, 0.20, 0.0), (0.022, 0.190, 0.060), 'accent', ao=0.14)
        part.box(V(px, 0.20, 0.0), (0.022, 0.060, 0.190), 'accent', ao=0.14)
    # Propped open lid with inner cross placard
    with part.placed(Matrix.Translation(V(0, 0.40, -0.25)) @ Matrix.Rotation(math.radians(-72), 4, 'X')):
        part.box(V(0, 0.03, 0.25), (0.82, 0.06, 0.52), 'primary', bevel=0.012, ao=0.04)
        part.box(V(0, -0.004, 0.25), (0.42, 0.014, 0.34), 'skin', ao=0.08)
        part.box(V(0, -0.014, 0.25), (0.060, 0.014, 0.180), 'accent', ao=0.14)
        part.box(V(0, -0.014, 0.25), (0.180, 0.014, 0.060), 'accent', ao=0.14)
    # Rolled linen bandages + 3 glowing apothecary glass flasks inside chest
    for bx in (-0.22, -0.09):
        part.prism(V(bx, 0.45, -0.11), V(bx, 0.45, 0.11), 0.052, 0.052, 6, 'skin', up=Y,
                   cap_start=True, cap_end=True, ao=0.10)
        part.prism(V(bx, 0.45, -0.02), V(bx, 0.45, 0.02), 0.056, 0.056, 6, 'accent', up=Y)
    for fx, fz, h in ((0.10, 0.04, 0.17), (0.22, -0.04, 0.20), (0.24, 0.09, 0.15)):
        part.lathe([(0.042, 0.40), (0.048, 0.40 + h * 0.48), (0.020, 0.40 + h * 0.82), (0.024, 0.40 + h)],
                   6, 'eye', center=(fx, 0, fz), cap_start=True, cap_end=True, ao=0.18)


def prop_proj_bolt(part):
    """Short, stout steel-tipped crossbow quarrel bolt (0.44 m long — visibly shorter & broader than arrow)."""
    cy = 0.048
    part.prism(V(0, cy, -0.20), V(0, cy, 0.10), 0.015, 0.017, 5, 'primary', up=Y, cap_start=True, ao=0.02)
    part.loft(
        [pk.ring(V(0, cy, 0.09), X, Y, 0.020, 0.020, 4),
         pk.ring(V(0, cy, 0.14), X, Y, 0.032, 0.026, 4)],
        'metal', tip_end=V(0, cy, 0.24), cap_start=True, ao=0.10,
    )
    for side in (-1, 1):
        with part.placed(Matrix.Translation(V(0, cy, -0.13)) @ Matrix.Rotation(math.radians(side * 45), 4, 'Z')):
            part.box(V(0, -0.032, 0), (0.012, 0.058, 0.115), 'accent', taper=(0.8, 0.65), ao=0.06)
    part.prism(V(0, cy, -0.22), V(0, cy, -0.19), 0.018, 0.016, 5, 'accent', up=Y, cap_start=True)


def prop_proj_arrow(part):
    """Long slender medieval war arrow (0.86 m long — 2x bolt length) with barbed broadhead & 3 vanes."""
    cy = 0.048
    part.prism(V(0, cy, -0.44), V(0, cy, 0.28), 0.008, 0.009, 5, 'primary', up=Y, cap_start=True, ao=0.02)
    part.slab(
        [V(0, cy, 0.42), V(0.036, cy, 0.28), V(0.012, cy, 0.30), V(0, cy, 0.26), V(-0.012, cy, 0.30), V(-0.036, cy, 0.28)],
        0.010, 'metal', normal=Y, shrink=0.72, back=True, ao=0.10,
    )
    for k in range(3):
        ang = math.radians(90 + k * 120)
        with part.placed(Matrix.Translation(V(0, cy, -0.35)) @ Matrix.Rotation(ang, 4, 'Z')):
            part.box(V(0.028, 0, 0), (0.046, 0.008, 0.160), 'accent' if k == 0 else 'skin', taper=(0.75, 0.65), ao=0.08)


def prop_proj_mortar_shell(part):
    """Cleanly spherical cast-iron explosive siege mortar bomb with brass fuse collar & burning wick."""
    part.lathe(
        [(0.068, 0.0), (0.148, 0.048), (0.178, 0.128), (0.174, 0.210), (0.128, 0.278), (0.054, 0.314)],
        8, 'metal', cap_start=True, cap_end=True,
        band_ao=[-0.12, -0.04, 0.02, 0.06, 0.08],
    )
    # Single focal brass lifting lugs + fuse collar (cleanly spherical silhouette vs craggy boulder!)
    for side in (-1, 1):
        part.box(V(side * 0.148, 0.238, 0), (0.046, 0.044, 0.034), 'accent', bevel=0.008, ao=0.08)
    part.lathe([(0.048, 0.305), (0.042, 0.358)], 6, 'accent', cap_end=True, ao=0.08)
    part.tube([V(0, 0.352, 0), V(0.028, 0.408, 0.018), V(0.064, 0.432, 0.034)],
              [0.012, 0.010, 0.008], 4, 'primary', up=Z, cap_end=True)
    part.box(V(0.072, 0.438, 0.038), (0.036, 0.036, 0.036), 'eye', ao=0.22)


def prop_proj_catapult_boulder(part):
    """Jagged rough-hewn quarry-stone siege boulder with minimal weathered binding (distinct from round mortar shell)."""
    # Asymmetric multi-lobe rough-hewn quarry stone mass exposing lots of pale angular stone facets
    part.lathe(
        [(0.14, 0.0), (0.28, 0.08), (0.31, 0.22), (0.27, 0.38), (0.17, 0.50), (0.07, 0.55)],
        6, 'skin', scale_z=0.84, cap_start=True, cap_end=True,
        band_ao=[-0.12, -0.04, 0.02, 0.06, 0.09],
    )
    # Overlapping jagged crag rock lobes breaking any spherical symmetry!
    with part.placed(Matrix.Translation(V(0.15, 0.06, 0.08)) @ Matrix.Rotation(0.55, 4, 'Y')):
        part.lathe([(0.12, 0.0), (0.20, 0.14), (0.16, 0.30), (0.06, 0.40)],
                   5, 'skin', cap_start=True, cap_end=True, ao=0.05)
    with part.placed(Matrix.Translation(V(-0.14, 0.10, -0.09)) @ Matrix.Rotation(-0.7, 4, 'Y')):
        part.lathe([(0.11, 0.0), (0.18, 0.14), (0.14, 0.28), (0.05, 0.36)],
                   5, 'primary', cap_start=True, cap_end=True, ao=-0.02)
    # Single understated iron grappling hoop so raw quarry stone dominates silhouette
    part.lathe([(0.322, 0.24), (0.322, 0.28)], 6, 'metal', scale_z=0.88, ao=0.04)


def _faction_banner_pole_and_cloth(part, swallowtail: bool):
    """Shared grounded plinth, oak pole, finial, crossbar & waving two-sided banner cloth."""
    part.box(V(0, 0.09, 0), (0.50, 0.18, 0.50), 'skin', taper=0.74, bevel=0.03, corner=0.05, ao=-0.06)
    part.tube([V(0, 0.16, 0), V(0, 3.02, 0)], [0.032, 0.026], 6, 'primary', up=Z)
    part.lathe([(0.026, 3.02), (0.050, 3.07), (0.020, 3.14)], 6, 'metal', tip_end=V(0, 3.34, 0))
    part.box(V(0, 2.80, 0.03), (1.06, 0.048, 0.048), 'primary', bevel=0.008)
    for side in (-1, 1):
        part.prism(V(side * 0.50, 2.78, 0.03), V(side * 0.50, 2.52, 0.03), 0.024, 0.004, 4, 'metal', up=Z)
    rows = [(2.78, 0.0), (2.30, 0.014), (1.82, -0.012), (1.50, 0.008)]
    rings = [[V(-0.46, y, 0.058 + wave), V(0.0, y, 0.058 - wave * 0.5), V(0.46, y, 0.058 + wave)] for y, wave in rows]
    if swallowtail:
        # Twin-point swallowtail hem (Azure Vanguard silhouette)
        rings.append([V(-0.46, 1.10, 0.064), V(0.0, 1.42, 0.052), V(0.46, 1.10, 0.064)])
    else:
        # Single pointed heraldic shield hem (Crimson Order silhouette)
        rings.append([V(-0.46, 1.38, 0.062), V(0.0, 1.06, 0.056), V(0.46, 1.38, 0.062)])
    part.loft(rings, 'accent', closed=False, toward=Z, band_regions=['accent', 'accent', 'accent', 'metal'],
              two_sided=True, thickness=0.010, inner_ao=-0.06)


def prop_war_banner_azure(part):
    """Azure Vanguard war banner with bold double-sided Chevron + Star emblem & swallowtail hem."""
    _faction_banner_pole_and_cloth(part, swallowtail=True)
    # Sculpted double-sided bold CHEVRON + 4-POINT STAR on BOTH front (+Z) and rear (-Z) faces!
    for sz in (1.0, -1.0):
        zc = 0.058 + sz * 0.020
        # Bold wide upward chevron (V-peak at y=2.14, legs down to y=1.78, x=+/-0.32)
        for sx in (-1, 1):
            part.prism(V(0.0, 2.16, zc), V(sx * 0.34, 1.78, zc), 0.048, 0.042, 4, 'metal', up=Z, ao=0.14)
        # Crisp 4-point heraldic star above chevron at y=2.46
        part.box(V(0.0, 2.46, zc), (0.085, 0.34, 0.018), 'metal', ao=0.16)
        part.box(V(0.0, 2.46, zc), (0.34, 0.085, 0.018), 'metal', ao=0.16)
        with part.placed(Matrix.Translation(V(0.0, 2.46, zc)) @ Matrix.Rotation(math.pi / 4, 4, 'Z')):
            part.box(V(0, 0, 0), (0.16, 0.16, 0.018), 'metal', ao=0.16)


def prop_war_banner_crimson(part):
    """Crimson Order war banner with bold double-sided Diamond + Cross emblem & pointed shield hem."""
    _faction_banner_pole_and_cloth(part, swallowtail=False)
    # Sculpted double-sided bold HOLLOW DIAMOND FRAME + VERTICAL/HORIZONTAL CROSS on BOTH faces!
    for sz in (1.0, -1.0):
        zc = 0.058 + sz * 0.020
        # Large bold outer heraldic diamond (lozenge) bars (0.58 m tall x 0.56 m wide!)
        pts = [V(0.0, 2.58, zc), V(0.30, 2.18, zc), V(0.0, 1.78, zc), V(-0.30, 2.18, zc)]
        for k in range(4):
            part.prism(pts[k], pts[(k + 1) % 4], 0.036, 0.036, 4, 'metal', up=Z, ao=0.14)
        # Inner tall Maltese-style cross inside the diamond
        part.box(V(0.0, 2.18, zc), (0.095, 0.44, 0.020), 'metal', ao=0.16)
        part.box(V(0.0, 2.18, zc), (0.38, 0.095, 0.020), 'metal', ao=0.16)


# ==========================================================================
# REGISTRY EXPORTS
# ==========================================================================

MEDIEVAL_SHOOTER_HELD = [
    (held_repeating_crossbow, 'Repeating Crossbow', 'hand_r'),
    (held_heavy_arbalest, 'Heavy Siege Arbalest', 'hand_r'),
    (held_handgonne, 'Iron-Banded Handgonne', 'hand_r'),
    (held_blunderbuss, 'Brass Bell Blunderbuss', 'hand_r'),
    (held_pistol_crossbow, 'Pistol Crossbow', 'hand_r'),
    (held_siege_hand_mortar, 'Iron Siege Hand Mortar', 'hand_r'),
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
    (prop_proj_catapult_boulder, 'Quarry Siege Boulder'),
    (prop_war_banner_azure, 'Azure Vanguard War Banner'),
    (prop_war_banner_crimson, 'Crimson Order War Banner'),
]


def medieval_faction_presets(preset_fn):
    """2-Faction tactical medieval shooter presets sourced from contracts/data/faction-palettes.json."""
    factions = _load_faction_palettes()
    az = factions['azure_silver']
    cr = factions['crimson_gold']
    az_pal = {**az['defaultAvatarIdentity'], **az['avatarTeam']}
    cr_pal = {**cr['defaultAvatarIdentity'], **cr['avatarTeam']}
    return [
        preset_fn(
            'medieval', 'medieval_azure_arbalest', 'Azure Vanguard Arbalest', 'Ranged_2H_Aiming',
            az_pal,
            body='body_athletic', head='head_hero', hair='hair_short_part',
            torso='torso_medieval_ranger_jerkin', legs='legs_medieval_greaves',
            headwear='headwear_kettle_helm', back='back_medieval_quiver',
            right='held_heavy_arbalest',
            height=1.00, legRatio=0.93, headScale=1.08, shoulderWidth=1.00, torsoBulk=1.00,
            limbThickness=1.00, footScale=1.06, faceJaw=0.25, faceBrow=-0.20,
        ),
        preset_fn(
            'medieval', 'medieval_crimson_handgonner', 'Crimson Order Handgonner', 'Ranged_2H_Aiming',
            cr_pal,
            body='body_athletic', head='head_trimmed_beard', hair='hair_short_part',
            torso='torso_medieval_knight', legs='legs_medieval_greaves',
            headwear='headwear_sallet_helm', back='back_medieval_cloak',
            right='held_handgonne',
            height=1.01, legRatio=0.92, headScale=1.08, shoulderWidth=1.00, torsoBulk=1.00,
            limbThickness=1.00, footScale=1.06, faceJaw=0.35, faceBrow=-0.30,
        ),
    ]
