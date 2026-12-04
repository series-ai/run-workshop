"""Level-building world props for run-chisel-ww2 (22 static + animated additions)."""

import math
from mathutils import Matrix

from build_props import make_contract, sample_prop_clip
from props_ww2_depot import WW2_DEPOT_STATIC
from props_environment_ww2 import ENVIRONMENT_PROPS
from props_environment_ww2_armour import ENVIRONMENT_PROPS as ARMOUR_PROPS
from props_environment_ww2_axis import ENVIRONMENT_PROPS as AXIS_PROPS
from props_environment_ww2_landmarks import ENVIRONMENT_PROPS as LANDMARK_PROPS
from props_environment_ww2_finish import ENVIRONMENT_PROPS as FINISH_PROPS
from props_environment_ww2_front import ENVIRONMENT_PROPS as FRONT_PROPS
from props_environment_ww2_homefront import ENVIRONMENT_PROPS as HOMEFRONT_PROPS
from props_environment_ww2_landscapes import ENVIRONMENT_PROPS as LANDSCAPE_PROPS
from props_environment_ww2_ruins import ENVIRONMENT_PROPS as RUINS_PROPS
from props_environment_ww2_townscape import ENVIRONMENT_PROPS as TOWNSCAPE_PROPS
from props_environment_ww2_ordnance import ENVIRONMENT_PROPS as ORDNANCE_PROPS
from props_kit_ww2 import WW2_KIT_STATIC

import polykit as pk
from polykit import X, Y, Z, V
from props_level_common import door_unit, gable_roof, hip_roof, l_corner_wall, tile_base, wheel_pair, window_pane


# ---- Modular Roads, Craters & Trench Walls ----------------------------------

def prop_dirt_road_straight(part):
    tile_base(part, 2.00, 2.00, 0.123, 'primary', ao=-0.06)
    for sx in (-0.84, 0.84):
        part.box(V(sx, 0.072, 0), (0.32, 0.144, 2.00), 'hair', ao=0.02)
    for sx in (-0.36, 0.36):
        part.box(V(sx, 0.118, 0), (0.22, 0.02, 1.96), 'secondary', ao=-0.10)


def prop_dirt_road_corner(part):
    tile_base(part, 2.00, 2.00, 0.123, 'primary', ao=-0.06)
    part.box(V(-0.84, 0.072, 0), (0.32, 0.144, 2.00), 'hair', ao=0.02)
    part.box(V(0, 0.072, -0.84), (2.00, 0.144, 0.32), 'hair', ao=0.02)
    part.box(V(0.84, 0.072, 0.84), (0.32, 0.144, 0.32), 'hair', ao=0.02)


def prop_crater_ground_tile(part):
    tile_base(part, 2.00, 2.00, 0.123, 'secondary', ao=-0.08)
    part.lathe([(0.72, 0.08), (0.78, 0.24), (0.56, 0.24), (0.42, 0.08)], 8, 'primary', cap_start=True, ao=-0.04)


def prop_trench_wall_straight(part):
    part.box(V(0, 0.50, 0), (2.00, 1.00, 0.42), 'secondary', taper=(0.98, 0.72), ao=-0.06)
    for sx in (-0.82, -0.28, 0.28, 0.82):
        part.box(V(sx, 0.56, 0.16), (0.12, 1.12, 0.10), 'primary', bevel=0.008)
    for y in (0.32, 0.74):
        part.box(V(0, y, 0.18), (1.96, 0.12, 0.06), 'primary')


def prop_trench_wall_corner(part):
    l_corner_wall(part, 1.30, 1.04, 0.44, 'secondary', cap_region='primary', ao=-0.04)


def prop_tank_trap_line(part):
    part.box(V(0, 0.09, 0), (2.00, 0.18, 0.66), 'metal', ao=-0.06)
    for sx in (-0.64, 0.0, 0.64):
        part.box(V(sx, 0.48, 0), (0.46, 0.62, 0.46), 'skin', bevel=0.02, taper=0.58, ao=0.04)


# ---- Modular Bunkers & Military Buildings -----------------------------------

def prop_bunker_corner(part):
    l_corner_wall(part, 1.36, 1.73, 0.66, 'skin', cap_region='metal', ao=-0.04)


def prop_bunker_doorway(part):
    for sx in (-0.76, 0.76):
        part.box(V(sx, 0.865, 0), (0.56, 1.73, 0.66), 'skin', bevel=0.02)
        part.box(V(sx * 0.73, 1.86, 0), (0.18, 0.34, 0.66), 'skin', bevel=0.02)
    part.box(V(0, 2.11, 0), (1.30, 0.22, 0.66), 'skin', bevel=0.02)
    door_unit(part, (0, 0, 0.24), 0.84, 2.04, 'metal', 'metal', 'accent')


def prop_command_bunker(part):
    part.box(V(0, 0.76, 0), (2.72, 1.52, 2.28), 'skin', bevel=0.04, taper=0.92, ao=-0.04)
    part.box(V(0, 1.62, 0), (2.82, 0.28, 2.38), 'skin', bevel=0.03, ao=0.04)
    part.box(V(0, 1.84, -0.22), (0.98, 0.24, 0.98), 'metal', bevel=0.02)
    part.box(V(0, 1.12, 1.06), (1.68, 0.24, 0.24), 'metal', ao=-0.12)
    # A raised concrete entry projects through the low roof.
    part.box(V(-0.73, 1.06, -0.88), (1.15, 2.12, 0.64), 'skin', bevel=0.03)
    with part.placed(Matrix.Rotation(math.pi, 4, 'Y')):
        door_unit(part, (0.73, 0, 1.20), 0.84, 2.04, 'metal', 'secondary', 'accent')


def prop_field_tent(part):
    part.box(V(0, 0.08, 0), (2.48, 0.16, 2.12), 'secondary', ao=-0.06)
    part.box(V(0, 0.72, 0), (2.36, 1.16, 2.02), 'primary', bevel=0.02)
    gable_roof(part, 0, 1.30, 0, 2.40, 2.04, 0.84, 'primary', overhang=0.08, along='z', ao=0.05)
    # Soldiers crouch under the front flap.
    part.box(V(0, 0.91, 1.105), (0.84, 1.50, 0.08), 'secondary', ao=-0.10)
    part.plate(V(0, 1.82, 1.105), Z, Y, 0.34, 0.34, 0.02, 'accent', shrink=0.92, ao=0.14)


def prop_supply_shed(part):
    pitch = math.radians(-5)
    # Follow the underside of the pitched sheet at both eaves.
    ends = [[V(x, y, z) for x, y in ((-1.17, 0), (1.17, 0),
             (1.17, 2.09 - z * math.tan(pitch)), (-1.17, 2.09 - z * math.tan(pitch)))]
            for z in (-0.94, 0.94)]
    part.loft(ends, 'primary', cap_start=True, cap_end=True)
    with part.placed(Matrix.Translation(V(0, 2.15, 0)) @ Matrix.Rotation(pitch, 4, 'X')):
        part.box(V(0, 0, 0), (2.48, 0.14, 2.08), 'metal', bevel=0.015, ao=0.06)
    door_unit(part, (-0.42, 0, 0.94), 0.84, 2.04, 'metal', 'secondary', 'accent')
    window_pane(part, V(0.58, 1.18, 0.95), Z, Y, 0.46, 0.36, 'metal', 'eye')


# ---- Military Vehicles ------------------------------------------------------

def prop_military_jeep(part):
    """A detailed 4x4 military scout jeep: 7-slot grille, brush-guarded headlamps, spoked steering wheel,
    bucket seats, pioneer tools, folded top bows, spare wheel and strapped jerrycan."""
    # Chassis frame rails, axles & bumpers.
    for x in (-0.38, 0.38):
        part.box((x, .40, 0), (.09, .12, 3.12), 'metal', ao=-.08)
    for z in (-1.04, 1.05):
        part.prism(V(-.64, .36, z), V(.64, .36, z), .045, .045, 5, 'metal', up=Y)
    part.box((0, .52, 1.64), (1.52, .11, .12), 'metal', ao=.04)
    for x in (-0.52, 0.52):
        part.box((x, .52, 1.71), (.06, .09, .08), 'metal', ao=.08)
        part.box((x, .52, -1.62), (.26, .10, .08), 'metal', ao=.02)
    # Main tub floor, side walls, tailgate & sculpted bonnet.
    part.box((0, .55, 0), (1.42, .22, 3.16), 'primary', bevel=.03)
    part.box((0, .88, .94), (1.28, .48, 1.26), 'primary', bevel=.03, taper=.94)
    part.box((0, .85, -1.54), (1.40, .47, .10), 'primary')
    # 7-slot radiator grille, recessed headlamps with guards & blackout fender lamp.
    part.box((0, .86, 1.57), (.78, .34, .06), 'primary', ao=.02)
    for k in range(7):
        gx = -0.30 + k * 0.10
        part.box((gx, .86, 1.60), (.048, .24, .025), 'eye', ao=-.08)
    for x in (-0.48, 0.48):
        part.prism(V(x, .92, 1.54), V(x, .92, 1.64), .085, .085, 8, 'accent', up=Y, cap_start=False, ao=.20)
        part.box((x, 1.01, 1.61), (.18, .02, .08), 'metal', ao=.04)
    part.prism(V(-.66, .95, 1.32), V(-.66, .95, 1.44), .05, .045, 6, 'metal', up=Y, ao=.06)
    # Framed split windscreen + wipers.
    part.box((0, 1.40, .36), (1.36, .58, .05), 'eye', up=V(0, 1, -.12), ao=.08)
    for x in (-0.67, 0.0, 0.67):
        part.box((x, 1.40, .36), (.06 if x else .035, .60, .085), 'primary', up=V(0, 1, -.12))
    for y_off, z_off in ((1.10, .40), (1.70, .32)):
        part.box((0, y_off, z_off), (1.40, .055, .085), 'primary', up=V(0, 1, -.12))
    for wx in (-0.28, 0.28):
        part.prism(V(wx, 1.62, .36), V(wx + .13, 1.34, .40), .012, .012, 3, 'metal', up=X)
    # Side walls, stepped wings, bucket seats, rear bench, steering wheel & pioneer tools.
    for side in (-1, 1):
        x = side * .67
        part.box((x, .85, -.99), (.10, .47, 1.16), 'primary')
        part.box((side * .68, .82, 1.05), (.28, .05, .94), 'secondary', ao=.04)
        part.box((side * .68, .82, -1.04), (.28, .05, .90), 'secondary', ao=.04)
        part.box((side * .35, .75, -.24), (.49, .14, .52), 'secondary', bevel=.02, ao=.04)
        part.box((side * .35, 1.02, -.48), (.49, .46, .10), 'secondary', bevel=.02, ao=.02)
        part.prism(V(side * .70, 1.10, -1.48), V(side * .70, 1.10, -.86), .018, .018, 4, 'metal', up=Y)
    part.box((0, .78, -1.18), (1.14, .12, .44), 'secondary', bevel=.02, ao=.04)
    part.box((0, 1.04, -1.40), (1.14, .42, .09), 'secondary', ao=.02)
    part.prism(V(-.35, .76, .34), V(-.35, 1.14, .06), .022, .022, 4, 'metal', up=X)
    part.prism(V(-.35, 1.13, .07), V(-.35, 1.17, .03), .17, .17, 10, 'hair', up=Y, ao=.04)
    part.prism(V(-.04, .66, .12), V(-.04, .96, .02), .015, .015, 3, 'metal', up=X)
    # Side pioneer shovel & folded hood frame + rear spare wheel & jerrycan.
    part.prism(V(-.74, .74, -.46), V(-.74, .88, .36), .022, .022, 4, 'secondary', up=Y)
    part.box((-.75, .72, -.56), (.04, .17, .22), 'metal', ao=.04)
    part.prism(V(-.70, 1.10, -1.50), V(.70, 1.10, -1.50), .02, .02, 4, 'metal', up=Y)
    part.prism(V(.30, .86, -1.59), V(.30, .86, -1.78), .33, .33, 10, 'hair', up=Y, ao=.0)
    part.prism(V(.30, .86, -1.78), V(.30, .86, -1.80), .16, .14, 6, 'primary', up=Y, cap_start=False, ao=.06)
    part.box((-.34, .84, -1.68), (.28, .42, .16), 'secondary', bevel=.02, ao=.02)
    part.box((-.34, .84, -1.68), (.30, .05, .18), 'metal', ao=.04)
    for z in (-1.04, 1.05):
        wheel_pair(part, z, .66, .36, .20, 'secondary', 'primary')


def prop_supply_truck(part):
    """A detailed 6x6 canvas supply truck: slatted grille, brush-guarded headlamps, louvered bonnet,
    split windscreen with wipers, cab mirrors, fuel tank, exhaust muffler, wooden stake bed,
    5-bow rippled canvas tilt, spare wheel, dual rear wheels and stowed rear crates."""
    # Keep the chassis bottom at .42 m and the cab floor at .749 m.
    part.box((0, .5845, 0), (1.72, .329, 4.96), 'metal', ao=-.06)
    for x in (-0.48, 0.48):
        part.box((x, .50, 0), (.12, .22, 4.88), 'metal', ao=-.08)
    part.box((0, 1.00, -1.11), (1.98, .64, 2.70), 'secondary', ao=-.02)
    # Dropside wooden plank ribs & vertical stake posts along cargo bed flanks.
    for side in (-1, 1):
        for k in range(5):
            sz = -2.30 + k * 0.58
            part.box((side * 1.005, 1.04, sz), (.04, .58, .07), 'primary', ao=.04)
        for y in (0.86, 1.12):
            part.box((side * 1.00, y, -1.11), (.025, .04, 2.66), 'metal', ao=-.04)
    # Stowed munitions crates visible at the open tailboard.
    for x, z, h in ((-.46, -2.06, .48), (.36, -2.02, .54), (-.05, -1.62, .44)):
        part.box((x, 1.32 + h / 2, z), (.66, h, .58), 'primary', bevel=.02, ao=.02)

    # The canvas rests on five bows above the load bed with gentle sag between hoops.
    bow = [(-1.0, 1.31), (-1.02, 1.40), (-.94, 1.58), (-.90, 2.12),
           (-.65, 2.40), (0, 2.50), (.65, 2.40), (.90, 2.12),
           (.94, 1.58), (1.02, 1.40), (1.0, 1.31)]
    rings = [[V(x if y <= 1.40 else x * width, y - sag, z) for x, y in bow]
             for z, width, sag in [(-2.43, 1.0, 0.0), (-1.78, .96, .08), (-1.12, 1.0, .01),
                                   (-.46, .96, .08), (.19, 1.0, 0.0)]]
    part.loft(rings, 'skin', closed=False, two_sided=True, thickness=.006, ao=-.10)
    part.slab([V(x, y, .17) for x, y in bow[5:] + bow[:5]], .012, 'skin', normal=Z, shrink=1, back=True)
    # Tie-down cords along the lower canvas hem.
    for side in (-1, 1):
        for k in range(5):
            cz = -2.26 + k * 0.56
            part.prism(V(side * 1.01, 1.32, cz), V(side * 1.01, 1.02, cz + 0.06), .012, .012, 3, 'secondary', up=X)

    # Cab interior, bench seat, steering wheel, split windscreen with wipers & roof cab brow.
    part.box((0, 1.51, .29), (1.82, 1.66, .10), 'primary')
    part.box((0, .88, .66), (1.40, .40, .41), 'metal')
    part.box((0, 1.155, .70), (1.62, .17, .54), 'secondary', bevel=.02)
    part.box((0, 1.42, .40), (1.62, .48, .11), 'secondary', bevel=.02)
    part.prism(V(-.42, 1.10, 1.42), V(-.42, 1.42, 1.08), .024, .024, 4, 'metal', up=X)
    part.prism(V(-.42, 1.41, 1.09), V(-.42, 1.45, 1.05), .19, .19, 10, 'hair', up=Y)
    part.box((0, 1.09, 1.64), (1.78, .82, .08), 'primary')
    part.box((0, 1.90, 1.63), (1.78, .84, .07), 'eye', up=V(0, 1, -.10), ao=.08)
    part.box((0, 1.90, 1.64), (.06, .84, .09), 'primary', up=V(0, 1, -.10))
    for wx in (-0.42, 0.36):
        part.prism(V(wx, 2.24, 1.60), V(wx + .18, 1.88, 1.65), .014, .014, 3, 'metal', up=X)
    part.box((0, 2.37, .96), (1.94, .12, 1.52), 'primary', corner=.06, ao=.06)
    part.box((0, 2.35, 1.72), (1.84, .05, .16), 'primary', up=V(0, 1, .30).normalized(), ao=.04)
    # Contoured bonnet with side engine louvres and vertical radiator grille bars.
    hood = [pk.rect_ring(V(0, 1.13, z), X, Y, w, h)
            for z, w, h in [(1.66, .69, .31), (2.43, .63, .27),
                            (2.43, .51, .20), (2.37, .49, .18)]]
    part.loft(hood, 'primary', band_regions=['primary', 'primary', 'secondary'])
    part.face([part.vert(p) for p in hood[-1]], 'metal', toward=Z, ao=-.45)
    for k in range(7):
        gx = -0.42 + k * 0.14
        part.box((gx, 1.13, 2.41), (.032, .36, .04), 'metal', ao=.08)
    # Spare wheel behind cab, fuel tank, exhaust muffler & side cab mirrors/handles.
    part.prism(V(-.52, .64, .10), V(.18, .64, .10), .24, .24, 8, 'metal', up=Y, ao=-.04)
    part.prism(V(.58, .56, -.20), V(.58, .56, .65), .10, .10, 6, 'metal', up=Y, ao=-.06)
    part.prism(V(.58, .56, -.20), V(.58, .48, -1.55), .035, .035, 5, 'metal', up=Y)
    for side in (-1, 1):
        part.box((side * .89, .99, .96), (.10, .62, 1.34), 'primary')
        part.box((side * .96, 1.18, .64), (.04, .04, .16), 'metal', ao=.08)
        part.box((side * .91, 1.83, 1.61), (.09, .98, .10), 'primary', up=V(0, 1, -.10))
        # Side wing mirror on stalk.
        part.prism(V(side * .94, 1.86, 1.56), V(side * 1.09, 1.94, 1.56), .015, .015, 3, 'metal', up=Y)
        part.box((side * 1.10, 1.96, 1.56), (.03, .16, .11), 'metal', ao=.08)
        # Louvered hood side vents.
        for lv in range(4):
            part.box((side * .67, 1.14, 1.82 + lv * 0.14), (.03, .22, .04), 'metal', ao=-.06)
        # Swept front fenders, headlamps with brush cages, and cab step boards.
        part.box((side * .88, 1.04, 1.92), (.36, .12, .92), 'primary', ao=.04)
        part.box((side * .94, .46, .96), (.28, .08, .86), 'metal', ao=-.04)
        part.prism(V(side * .84, 1.20, 2.24), V(side * .84, 1.20, 2.40), .105, .115, 8, 'metal', up=Y)
        part.box((side * .84, 1.20, 2.41), (.15, .15, .02), 'accent', ao=.22)
        for by in (1.12, 1.28):
            part.box((side * .84, by, 2.44), (.24, .02, .04), 'metal', ao=.06)
        part.box((side * .86, .80, 2.49), (.07, .10, .10), 'metal', ao=.06)
    part.box((0, .80, 2.43), (2.02, .14, .14), 'metal', ao=.04)
    # 10-sided treaded wheels with deep dished rims, lug hubs & dual rear wheels.
    for z in (-1.84, -.77, 1.82):
        dual = z < 0
        for side in (-1, 1):
            offsets = (side * .76, side * .96) if dual else (side * .92,)
            w_half = .09 if dual else .14
            for ox in offsets:
                axle = Matrix.Translation(V(ox, .47 * math.cos(math.pi / 10), z)) @ Matrix.Rotation(math.pi / 2, 4, 'Z')
                with part.placed(axle):
                    part.lathe([(.47, -w_half), (.47, w_half)], 10, 'secondary', cap_start=True, cap_end=True)
            outer_x = side * (1.05 if dual else 1.06)
            part.prism(V(outer_x, .45, z), V(outer_x + side * .03, .45, z), .24, .20, 8, 'metal', up=Y, cap_start=False, ao=.10)
            part.prism(V(outer_x + side * .025, .45, z), V(outer_x + side * .055, .45, z), .11, .09, 6, 'metal', up=Y, cap_start=False, ao=.14)


def prop_armored_tank(part):
    """A hero medium tank with articulated track grousers, 10 detailed dished road wheels with hubs,
    toothed drive sprockets, spoked idlers, return rollers, bow MG, glacis spare tracks, cooling grilles,
    exhaust mufflers, sculpted turret mantlet, slotted muzzle brake, vision-block cupola, AA MG and bustle stowage."""
    contract = make_contract(
        ['hull', 'turret'],
        {'hull': None, 'turret': 'hull'},
        {'hull': [0, 0, 0], 'turret': [0, 1.55, .08]},
    )
    from props_environment_ww2 import section
    with part.skinned(pk.rigid(hull=1.0)):
        track = [(-2.05, 0.0), (2.0, 0.0), (2.55, .52), (2.38, .9), (-2.42, .9), (-2.62, .5)]
        for side in (-1, 1):
            x0, x1 = sorted((side * .78, side * 1.28))
            section(part, x0, x1, track, 'hair', -.04)
            xo = side * 1.28
            # Articulated track link grouser bars across top run and front/rear slopes.
            for k in range(14):
                tz = -2.28 + k * 0.35
                part.box((side * 1.03, .915, tz), (.52, .035, .14), 'metal', ao=-.04)
            for tz, ty, ang in ((2.47, .70, .6), (2.28, .26, -.75), (-2.52, .70, -.6), (-2.33, .26, .75)):
                part.box((side * 1.03, ty, tz), (.52, .035, .16), 'metal',
                         up=V(0, math.cos(ang), math.sin(ang)), right=X, ao=-.04)
            # Five detailed dished road wheels per side: 10-sided rubber tire, steel rim & bolted hub cap + swing arm.
            for z in (-1.68, -.84, 0.0, .84, 1.68):
                part.prism(V(xo, .39, z), V(xo + side * .11, .39, z), .36, .34, 10, 'hair', up=Y, cap_start=False, ao=-.04)
                part.prism(V(xo + side * .10, .39, z), V(xo + side * .14, .39, z), .27, .24, 8, 'skin', up=Y, cap_start=False, ao=.06)
                part.prism(V(xo + side * .13, .39, z), V(xo + side * .17, .39, z), .12, .09, 6, 'metal', up=Y, cap_start=False, ao=.10)
            # Toothed front drive sprocket + spoked rear idler + 3 upper return rollers.
            part.prism(V(xo, .58, 2.30), V(xo + side * .14, .58, 2.30), .28, .24, 8, 'metal', up=Y, cap_start=False, ao=.06)
            for k in range(8):
                a = k * math.tau / 8
                part.box((xo + side * .08, .58 + .29 * math.sin(a), 2.30 + .29 * math.cos(a)),
                         (.07, .055, .055), 'metal', ao=.08)
            part.prism(V(xo, .60, -2.38), V(xo + side * .13, .60, -2.38), .30, .23, 8, 'metal', up=Y, cap_start=False, ao=.02)
            for rz in (-1.26, 0.0, 1.26):
                part.prism(V(xo, .82, rz), V(xo + side * .10, .82, rz), .095, .08, 6, 'metal', up=Y, cap_start=False, ao=-.02)
            # Full-length track fenders with front/rear mudflaps, tool lockers & pioneer shovel/tow cable.
            part.box((side * 1.14, .97, -.05), (.62, .055, 5.0), 'primary', ao=.04)
            part.box((side * 1.14, .88, 2.49), (.58, .18, .05), 'primary', up=V(0, .8, .6).normalized(), ao=.02)
            part.box((side * 1.12, 1.12, -1.2), (.42, .25, .96), 'accent', bevel=.02, ao=-.02)
            part.box((side * 1.14, 1.08, 1.05), (.36, .16, .64), 'secondary', bevel=.02, ao=.02)
            part.box((side * .56, .88, 2.58), (.10, .14, .18), 'metal', ao=.04)
            part.box((side * .56, 1.05, -2.56), (.10, .14, .18), 'metal', ao=.04)
            # Twin armored exhaust mufflers on the rear hull slope.
            part.prism(V(side * .52, 1.38, -2.42), V(side * .52, 1.38, -2.74), .11, .11, 8, 'metal', up=Y, ao=-.04)
            part.prism(V(side * .52, 1.46, -2.68), V(side * .52, 1.56, -2.84), .045, .045, 5, 'metal', up=Y, ao=.04)
        # Main sloped hull body, glacis spare tracks, bow MG ball mount, driver visor & brush-guarded headlamps.
        section(part, -.8, .8, [(-2.5, .35), (2.05, .35), (2.62, .95), (1.55, 1.5), (-2.3, 1.5), (-2.58, 1.1)],
                'primary', .0)
        # Spare track links strapped across front glacis.
        for k in range(4):
            sx = -0.54 + k * 0.36
            part.box((sx, 1.16, 2.22), (.26, .06, .34), 'metal', up=V(0, 1, .52).normalized(), ao=-.06)
        part.box((0, 1.24, 2.05), (1.28, .05, .08), 'secondary', up=V(0, 1, .52).normalized(), ao=.02)
        # Bow hull MG ball mount (right) & driver's armored periscope hood (left).
        part.prism(V(-.42, 1.36, 1.88), V(-.42, 1.36, 2.04), .13, .10, 6, 'metal', up=Y, ao=.04)
        part.prism(V(-.42, 1.36, 2.02), V(-.42, 1.36, 2.46), .028, .022, 5, 'metal', up=Y, cap_start=False)
        part.box((.38, 1.44, 1.72), (.42, .16, .24), 'secondary', ao=.04)
        part.box((.38, 1.44, 1.85), (.28, .05, .04), 'eye', ao=-.08)
        for side in (-1, 1):
            part.prism(V(side * .58, 1.18, 2.34), V(side * .58, 1.24, 2.52), .095, .085, 8, 'eye', up=Y, ao=.30)
            part.box((side * .58, 1.29, 2.44), (.22, .025, .14), 'metal', ao=.04)
            part.box((side * .50, 1.56, -2.02), (.32, .12, .56), 'metal', ao=-.04)
        # Engine deck slatted cooling radiator louvres + rear stowage rack with jerrycans.
        for lv in range(5):
            part.box((0, 1.53, -1.10 - lv * 0.19), (1.18, .05, .10), 'metal', ao=-.06)
        for jx in (-.98, -.68):
            part.box((jx, 1.66, -2.08), (.24, .34, .14), 'secondary', bevel=.02, ao=.02)
        part.box((.38, 1.555, 1.35), (.44, .10, .44), 'secondary', bevel=.02, ao=.04)
        part.prism(V(1.16, 1.06, -.45), V(1.16, 1.06, .55), .028, .028, 4, 'secondary', up=Y)
    with part.skinned(pk.rigid(turret=1.0)):
        # Sculpted faceted turret hull + rear bustle + cheek armor.
        part.box((0, 1.88, .08), (1.68, .74, 2.04), 'primary', bevel=.11, taper=(.84, .80), ao=.04)
        # Contoured heavy gun mantlet with bolt strip & coaxial MG barrel.
        part.box((0, 1.88, 1.14), (.82, .54, .34), 'secondary', bevel=.06, ao=.02)
        part.prism(V(.26, 1.90, 1.28), V(.26, 1.90, 1.56), .024, .02, 4, 'metal', up=Y, cap_start=False)
        # Stepped tapered main gun barrel, recoil jacket & slotted double-baffle muzzle brake.
        part.prism(V(0, 1.88, 1.24), V(0, 1.88, 1.92), .145, .125, 8, 'primary', up=Y, cap_start=False, ao=.05)
        part.prism(V(0, 1.88, 1.92), V(0, 1.88, 3.44), .092, .078, 8, 'metal', up=Y, cap_start=False, ao=.04)
        part.prism(V(0, 1.88, 3.40), V(0, 1.88, 3.70), .145, .145, 8, 'metal', up=Y, ao=.02)
        for sx in (-1, 1):
            part.box((sx * .14, 1.88, 3.55), (.04, .12, .16), 'eye', ao=-.12)
        # Commander's cupola with 6 vision blocks, hinged hatch lid & pintle-mounted .50 cal AA MG.
        part.prism(V(.38, 2.22, -.24), V(.38, 2.52, -.24), .29, .26, 8, 'secondary', up=X, cap_start=False, ao=.05)
        for k in range(6):
            a = k * math.tau / 6
            part.box((.38 + .27 * math.cos(a), 2.40, -.24 + .27 * math.sin(a)), (.05, .07, .09), 'eye',
                     right=V(-math.sin(a), 0, math.cos(a)), ao=-.08)
        part.box((.38, 2.54, -.24), (.38, .05, .38), 'metal', bevel=.01, ao=.08)
        part.prism(V(.12, 2.26, .04), V(.12, 2.68, .04), .026, .026, 4, 'metal', up=X)
        part.box((.12, 2.72, .14), (.12, .12, .48), 'metal', ao=.06)
        part.prism(V(.12, 2.74, .38), V(.12, 2.74, .98), .022, .018, 5, 'metal', up=Y, cap_start=False)
        part.box((-.02, 2.70, .14), (.12, .14, .22), 'primary', ao=.02)
        # Loader's hatch with handle + twin side smoke-grenade discharger clusters.
        part.box((-.40, 2.26, -.38), (.46, .07, .50), 'secondary', bevel=.015, ao=.08)
        for side in (-1, 1):
            for k in range(3):
                part.prism(V(side * .82, 1.98 + .04 * k, .45 + .14 * k),
                           V(side * .94, 2.10 + .04 * k, .55 + .14 * k), .035, .035, 5, 'metal', up=Y)
        # Rear bustle stowage rack with ammo crates, rolled bedroll & radio whip aerial.
        part.box((0, 1.98, -1.04), (1.42, .46, .38), 'accent', bevel=.03, ao=-.04)
        part.prism(V(-.62, 2.24, -1.06), V(.62, 2.24, -1.06), .11, .11, 6, 'skin', up=Y, ao=.06)
        for sx in (-.48, .48):
            part.box((sx, 2.18, -1.24), (.32, .22, .14), 'secondary', ao=.02)
        part.prism(V(-.62, 2.22, -.72), V(-.62, 3.12, -.76), .016, .010, 4, 'metal', up=X)
    return contract


def _tank_clips(contract):
    from build_props import sample_prop_clip
    return [
        sample_prop_clip(contract, 'Idle', 4.0, 16, lambda u, _t: {
            'turret': {'rot': (0.0, 0.32 * math.sin(u * math.tau), 0.0)},
        }),
    ]


# ---- Tactical Comms & Battlefield Props -------------------------------------

def prop_comms_tower(part):
    part.box(V(0, 0.14, 0), (1.28, 0.28, 1.28), 'skin', bevel=0.02)
    part.box(V(0, 1.54, 0), (0.72, 2.52, 0.72), 'metal', taper=0.35, ao=0.02)
    part.box(V(0, 2.95, 0), (0.08, 0.88, 0.08), 'accent')
    part.box(V(0, 2.55, 0), (0.92, 0.06, 0.06), 'accent', ao=0.10)


def prop_searchlight(part):
    contract = make_contract(
        ['base', 'head'],
        {'base': None, 'head': 'base'},
        {'base': [0, 0, 0], 'head': [0, 0.96, 0]},
    )
    with part.skinned(pk.rigid(base=1.0)):
        part.box(V(0, 0.26, 0), (0.86, 0.18, 0.92), 'primary', bevel=0.015)
        wheel_pair(part, 0.0, 0.50, 0.24, 0.10, 'secondary', 'metal')
        part.box(V(0, 0.62, 0), (0.18, 0.54, 0.18), 'metal')
    with part.skinned(pk.rigid(head=1.0)):
        with part.placed(Matrix.Translation(V(0, 1.08, 0)) @ Matrix.Rotation(math.radians(-28), 4, 'X')):
            part.lathe([(0.30, -0.22), (0.34, 0.24)], 8, 'metal', cap_start=True, cap_end=False)
            part.lathe([(0.30, 0.24)], 8, 'accent', cap_end=True, ao=0.26)
    return contract


def _searchlight_clips(contract):
    from build_props import sample_prop_clip
    return [
        sample_prop_clip(contract, 'Sweep', 3.4, 16, lambda u, _t: {
            'head': {'rot': (0.0, 0.75 * math.sin(u * math.tau), 0.0)},
        }),
    ]


def prop_oil_drum_stack(part):
    for cx, cz in ((-0.26, 0.18), (0.26, 0.18), (0.0, -0.26)):
        part.lathe([(0.22, 0.0), (0.23, 0.64)], 8, 'primary', center=(cx, 0, cz), cap_start=True, cap_end=True, ao=0.02)
    with part.placed(Matrix.Translation(V(0, 0.86, 0)) @ Matrix.Rotation(math.pi / 2.0, 4, 'Z')):
        part.lathe([(0.22, -0.32), (0.22, 0.32)], 8, 'accent', cap_start=True, cap_end=True, ao=0.06)


def prop_crate_pallet(part):
    part.box(V(0, 0.06, 0), (1.16, 0.12, 1.02), 'secondary', ao=-0.06)
    for x, z, h in ((-0.28, -0.22, 0.42), (0.28, -0.22, 0.42), (-0.24, 0.24, 0.36), (0.26, 0.24, 0.50)):
        part.box(V(x, 0.12 + h / 2.0, z), (0.48, h, 0.44), 'primary', bevel=0.012, ao=0.04)


def prop_artillery_shell_rack(part):
    part.box(V(0, 0.08, 0), (0.94, 0.16, 0.52), 'secondary', bevel=0.01)
    part.box(V(0, 0.36, 0), (0.88, 0.42, 0.42), 'primary', bevel=0.01)
    for x in (-0.30, -0.10, 0.10, 0.30):
        part.lathe([(0.065, 0.42), (0.065, 0.72)], 6, 'accent', center=(x, 0, 0), tip_end=V(x, 0.88, 0), ao=0.12)


def prop_bunker_lantern_post(part):
    part.box(V(0, 1.02, 0), (0.10, 2.04, 0.10), 'metal', bevel=0.01)
    part.box(V(0, 1.98, 0.16), (0.10, 0.08, 0.36), 'metal')
    part.box(V(0, 1.84, 0.28), (0.22, 0.20, 0.22), 'accent', ao=0.22)


def prop_mortar_pit(part):
    part.lathe([(0.56, 0.0), (0.58, 0.26), (0.44, 0.26), (0.40, 0.06)], 8, 'skin', cap_start=True, ao=-0.04)
    with part.placed(Matrix.Translation(V(0, 0.42, 0.06)) @ Matrix.Rotation(math.radians(-34), 4, 'X')):
        part.lathe([(0.09, -0.26), (0.08, 0.48)], 6, 'metal', cap_start=True, cap_end=True, ao=0.08)


def prop_camo_barricade(part):
    part.box(V(0, 0.56, 0), (1.92, 1.12, 0.48), 'secondary', bevel=0.03, taper=0.86, ao=-0.04)
    part.box(V(0, 1.08, 0.06), (1.76, 0.24, 0.54), 'hair', bevel=0.02, ao=0.06)


def prop_sandbag_corner(part):
    l_corner_wall(part, 1.32, 0.60, 0.40, 'skin', cap_region='skin', ao=0.02)


def prop_guardhouse_booth(part):
    part.box((0,.54,0),(1.16,1.08,1.16),'primary',corner=.035)
    part.box((0,1.57,-.53),(1.16,1.02,.10),'primary')
    for side in (-1,1):
        part.box((side*.52,1.58,.52),(.12,1.04,.12),'skin')
    part.box((0,1.08,.05),(1.24,.10,1.20),'secondary')
    part.box((0,1.08,.69),(.96,.09,.16),'secondary')
    part.box((0,2.13,.04),(1.34,.18,1.34),'primary')
    gable_roof(part,0,2.22,.04,1.24,1.24,.38,'metal',along='z',overhang=.07)
    part.plate(V(0,.70,.58),Z,Y,.39,.28,.025,'accent')


def prop_dirt_road_crossroad(part):
    tile_base(part, 2.00, 2.00, 0.123, 'primary', ao=-0.06)
    for sx in (-0.84, 0.84):
        for sz in (-0.84, 0.84):
            part.box(V(sx, 0.072, sz), (0.32, 0.144, 0.32), 'hair', ao=0.02)


WW2_LEVEL_STATIC = [
    *WW2_DEPOT_STATIC,
    *WW2_KIT_STATIC,
    *ENVIRONMENT_PROPS,
    *FINISH_PROPS,
    *LANDSCAPE_PROPS,
    *FRONT_PROPS,
    *ARMOUR_PROPS,
    *LANDMARK_PROPS,
    *RUINS_PROPS,
    *HOMEFRONT_PROPS,
    *AXIS_PROPS,
    *TOWNSCAPE_PROPS,
    *ORDNANCE_PROPS,
    (prop_dirt_road_straight, 'Dirt Convoy Road'),
    (prop_dirt_road_corner, 'Dirt Road Corner'),
    (prop_dirt_road_crossroad, 'Dirt Road 4-Way Crossroad'),
    (prop_crater_ground_tile, 'Shell Crater Ground Tile'),
    (prop_trench_wall_straight, 'Revetted Trench Wall'),
    (prop_trench_wall_corner, 'Revetted Trench Corner'),
    (prop_sandbag_corner, 'Sandbag Emplacement Corner'),
    (prop_tank_trap_line, "Dragon's Teeth Tank Barrier"),
    (prop_bunker_corner, 'Concrete Bunker Corner'),
    (prop_bunker_doorway, 'Concrete Bunker Blast Door'),
    (prop_command_bunker, 'Fortified Command Pillbox'),
    (prop_guardhouse_booth, 'Checkpoint Guard Booth'),
    (prop_field_tent, 'Olive HQ Field Tent'),
    (prop_supply_shed, 'Corrugated Supply Shed'),
    (prop_military_jeep, 'Military Scout 4x4 Jeep'),
    (prop_supply_truck, '6x6 Canvas Supply Truck'),
    (prop_comms_tower, 'Steel Comms Antenna Mast'),
    (prop_oil_drum_stack, 'Fuel Oil Drum Stack'),
    (prop_crate_pallet, 'Munitions Crate Pallet'),
    (prop_artillery_shell_rack, 'Artillery Shell Rack'),
    (prop_bunker_lantern_post, 'Field Outpost Lamp Post'),
    (prop_mortar_pit, 'Sandbagged Mortar Pit'),
    (prop_camo_barricade, 'Camo Timber Barricade'),
]

# Slate and tile roofs use the matte hair region, not the glossy metal region. Their palettes give hair the slate colour.
MATTE_ROOFS = {
    'prop_village_slate_roof', 'prop_ww2_env_roof_slate', 'prop_ww2_env_roof_gambrel', 'prop_ww2_env_roof_steep',
    'prop_ww2_env_roof_broken', 'prop_ww2_env_church_roof', 'prop_ww2_env_school_roof', 'prop_ww2_env_townhouse_roof',
    'prop_ww2_env_roof_collapsed', 'prop_ww2_env_tile_roof', 'prop_ww2_env_tile_roof_broken',
}


def _matte(builder):
    def wrapped(part):
        result = builder(part)
        part.faces[:] = [(ids, 'hair' if region == 'metal' else region, *rest) for ids, region, *rest in part.faces]
        return result

    wrapped.__name__ = builder.__name__
    return wrapped


WW2_LEVEL_STATIC = [(_matte(item[0]), *item[1:]) if item[0].__name__ in MATTE_ROOFS else item for item in WW2_LEVEL_STATIC]

WW2_LEVEL_ANIMATED = [
    (prop_armored_tank, _tank_clips, 'Armored Medium Tank'),
    (prop_searchlight, _searchlight_clips, 'AA Searchlight Trailer'),
]
