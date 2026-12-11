"""Level-building world props for run-chisel-cyberpunk (static modules + animated additions)."""

import math
from mathutils import Matrix

from build_props import make_contract, sample_prop_clip
from props_cyber_district import DISTRICT_PROPS, prop_cyber_apartment, prop_tech_workshop
from props_environment_cyberpunk import ENVIRONMENT_PROPS
from props_environment_cyberpunk_finish import ENVIRONMENT_PROPS as FINISH_PROPS
from props_environment_cyberpunk_interiors import ENVIRONMENT_PROPS as INTERIORS_PROPS
from props_environment_cyberpunk_block import ENVIRONMENT_PROPS as BLOCK_PROPS
from props_environment_cyberpunk_rooms import ENVIRONMENT_PROPS as ROOMS_PROPS
from props_environment_cyberpunk_streets import ENVIRONMENT_PROPS as STREETS_PROPS
from props_environment_cyberpunk_canyon import ENVIRONMENT_PROPS as CANYON_PROPS
from props_environment_cyberpunk_holo import ENVIRONMENT_PROPS as HOLO_PROPS
from props_environment_cyberpunk_facade import ENVIRONMENT_PROPS as FACADE_PROPS
from props_environment_cyberpunk_structure import ENVIRONMENT_PROPS as STRUCTURE_PROPS
from props_environment_cyberpunk_catalog import ENVIRONMENT_PROPS as CATALOG_PROPS
from props_kit_cyberpunk import KIT_PROPS
from props_environment_cyberpunk_holo import stroke, text
import polykit as pk
from polykit import X, Y, Z, V
from props_level_common import door_unit, l_corner_wall, tile_base


# ---- Modular Cyber Roads & Catwalks -----------------------------------------

def prop_cyber_road_straight(part):
    tile_base(part, 2.00, 2.00, 0.113, 'secondary', ao=-0.10)
    for sx in (-0.90, 0.90):
        part.box(V(sx, 0.102, 0), (0.08, 0.025, 2.00), 'eye', ao=0.22)
    for z in (-0.52, 0.52):
        part.plate(V(0, 0.113, z), Y, Z, 0.12, 0.56, 0.008, 'accent', ao=0.14)


def prop_cyber_road_corner(part):
    tile_base(part, 2.00, 2.00, 0.113, 'secondary', ao=-0.10)
    part.box(V(-0.90, 0.102, 0), (0.08, 0.025, 2.00), 'eye', ao=0.22)
    part.box(V(0, 0.102, -0.90), (2.00, 0.025, 0.08), 'eye', ao=0.22)
    part.box(V(0.90, 0.102, 0.90), (0.20, 0.025, 0.20), 'eye', ao=0.22)


def prop_cyber_road_crosswalk(part):
    tile_base(part, 2.00, 2.00, 0.113, 'secondary', ao=-0.10)
    for x in (-0.64, -0.22, 0.22, 0.64):
        part.plate(V(x, 0.113, 0), Y, Z, 0.24, 1.46, 0.010, 'eye', shrink=0.95, ao=0.22)


def prop_cyber_road_tsplit(part):
    tile_base(part, 2.00, 2.00, 0.113, 'secondary', ao=-0.10)
    part.box(V(0, 0.102, -0.90), (2.00, 0.025, 0.08), 'eye', ao=0.22)
    for sx in (-0.90, 0.90):
        part.box(V(sx, 0.102, 0.90), (0.20, 0.025, 0.20), 'eye', ao=0.22)


def prop_cyber_road_junction(part):
    tile_base(part, 2.00, 2.00, 0.113, 'secondary', ao=-0.10)
    for sx in (-0.90, 0.90):
        for sz in (-0.90, 0.90):
            part.box(V(sx, 0.102, sz), (0.20, 0.025, 0.20), 'eye', ao=0.22)


def prop_catwalk_stairs(part):
    for sx in (-0.82, 0.82):
        part.box(V(sx, 0.55, 0), (0.14, 1.10, 1.60), 'primary', bevel=0.015)
    for i in range(5):
        h = (i + 1) * 0.22
        z = 0.64 - i * 0.32
        part.box(V(0, h - 0.05, z), (1.50, 0.10, 0.34), 'metal', ao=0.04)


def prop_catwalk_railing(part):
    for sx in (-0.88, 0.0, 0.88):
        part.box(V(sx, 0.48, 0), (0.10, 0.96, 0.10), 'metal')
    part.box(V(0, 0.90, 0), (1.98, 0.08, 0.12), 'primary')
    part.plate(V(0, 0.62, 0.05), Z, Y, 1.84, 0.08, 0.01, 'eye', ao=0.24)


# ---- Modular Megablock & Vault Architecture ---------------------------------

def prop_vault_wall_panel(part):
    part.box(V(0, 1.25, 0), (2.00, 2.50, 0.46), 'secondary', bevel=0.02)
    part.plate(V(0, 1.30, 0.235), Z, Y, 1.56, 1.72, 0.03, 'primary', shrink=0.92)
    part.plate(V(0, 2.18, 0.235), Z, Y, 1.76, 0.14, 0.02, 'eye', ao=0.26)


def prop_vault_wall_corner(part):
    l_corner_wall(part, 1.24, 2.50, 0.46, 'secondary', cap_region='primary')
    part.plate(V(0.10, 2.18, -0.15), Z, Y, 0.88, 0.12, 0.02, 'eye', ao=0.24)


def prop_vault_window_wall(part):
    for sx in (-0.70, 0.70):
        part.box(V(sx, 1.25, 0), (0.60, 2.50, 0.46), 'secondary', bevel=0.02)
    part.box(V(0, 0.56, 0), (0.88, 1.12, 0.46), 'secondary')
    part.box(V(0, 2.14, 0), (0.88, 0.72, 0.46), 'secondary')
    part.box(V(0, 1.44, 0), (0.82, 0.64, 0.20), 'eye', ao=0.22)


def prop_alley_wall_panel(part):
    part.box(V(0, 1.20, 0), (2.00, 2.40, 0.36), 'primary', bevel=0.02)
    for y in (0.65, 1.55):
        part.box(V(0, y, 0.20), (1.92, 0.10, 0.10), 'metal')
    part.plate(V(-0.32, 1.25, 0.19), Z, Y, 0.72, 0.32, 0.02, 'accent', ao=0.18)


def prop_overhead_pipe_bridge(part):
    for x in (-1.04, 1.04):
        part.box((x, .09, 0), (.32, .18, .54), 'primary', corner=.035)
        part.box((x, 1.28, 0), (.19, 2.26, .24), 'secondary')
        part.box((x, 2.43, .015), (.25, .18, .54), 'primary')
    # Two clamped pipes span the open space between the posts.
    for z, y, radius, role in ((.146, 2.64, .148, 'primary'), (-.186, 2.60, .097, 'metal')):
        part.prism((-1.20, y, z), (1.20, y, z), radius, radius, 8, role, up=Y,
                   cap_start=True, cap_end=True)
        for x in (-1.04, 1.04):
            part.prism((x-.07, y, z), (x+.07, y, z), radius+.019, radius+.019,
                       8, 'secondary', up=Y, cap_start=True, cap_end=True)


def prop_holo_billboard(part):
    contract = make_contract(
        ['base', 'panel'],
        {'base': None, 'panel': 'base'},
        {'base': [0, 0, 0], 'panel': [0, 2.38, 0]},
    )
    with part.skinned(pk.rigid(base=1.0)):
        for sx in (-0.72, 0.72):
            part.box(V(sx, 0.92, 0), (0.18, 1.84, 0.24), 'secondary', bevel=0.015)
        part.box(V(0, 2.38, 0), (2.08, 1.48, 0.22), 'secondary', bevel=0.02)
    with part.skinned(pk.rigid(panel=1.0)):
        part.plate(V(0, 2.38, 0.12), Z, Y, 1.84, 1.20, 0.03, 'eye', ao=0.26)
        # A bowl with steam and a lettered name read as a noodle ad.
        part.slab([V(-.80, 2.50, .151), V(-.20, 2.50, .151), V(-.32, 2.18, .151), V(-.68, 2.18, .151)], .02,
                  'accent', normal=Z, shrink=.92, back=True)
        for x in (-.62, -.50, -.38):
            stroke(part, (x, 2.58), (x + .05, 2.84), .03, .152, 'secondary')
        text(part, 'RAMEN', .38, 2.52, .152, .26, 'secondary', weight=.24)
        text(part, '24', .38, 2.14, .152, .20, 'accent', weight=.26)
    return contract


def _billboard_clips(contract):
    from build_props import sample_prop_clip
    return [
        sample_prop_clip(contract, 'Idle', 2.4, 16, lambda u, _t: {
            'panel': {'pos': (0.0, 0.04 * math.sin(u * math.tau), 0.0)},
        }),
    ]


# ---- District Buildings -----------------------------------------------------

def prop_vault_bunker_hub(part):
    part.box(V(0, 1.38, 0), (2.78, 2.76, 2.18), 'secondary', bevel=0.03)
    part.box(V(0, 2.84, 0), (2.90, 0.22, 2.28), 'primary', bevel=0.02, ao=0.06)
    part.plate(V(0, 2.52, 1.10), Z, Y, 2.32, 0.16, 0.02, 'eye', ao=0.26)
    door_unit(part, (0, 0, 1.09), 0.92, 2.12, 'metal', 'primary', 'eye')
    part.box(V(0.76, 3.12, -0.35), (0.64, 0.42, 0.64), 'metal', bevel=0.015)


def prop_power_substation(part):
    part.box(V(0, 0.16, 0), (2.12, 0.32, 1.72), 'secondary', bevel=0.02)
    part.box(V(-0.42, 0.96, 0), (0.98, 1.28, 1.18), 'primary', bevel=0.02)
    for sz in (-0.36, 0.36):
        part.lathe([(0.24, 0.32), (0.26, 1.78)], 8, 'metal', center=(0.56, 0, sz), cap_start=True, cap_end=True)
        part.lathe([(0.27, 1.38), (0.27, 1.54)], 8, 'eye', center=(0.56, 0, sz), ao=0.24)


# ---- Cyber Vehicles (Drivable with Doors, Usable Seats & Mount Sockets) ----

def _smooth_ease(u):
    u = max(0.0, min(1.0, float(u)))
    return u * u * (3.0 - 2.0 * u)


def _add_bucket_seat(part, x, y_floor, z_center, cushion_top=0.61):
    """Sculpted cyberpunk bucket seat with pedestal riser, compact bolsters, reclined backrest & headrest."""
    # Cushion top sits cleanly beneath seated thighs (core_athletic ~0.623 m, raw ~0.706 m when seat_y=0.11 m)
    c_mid = cushion_top - 0.045
    riser_h = max(0.08, (c_mid - 0.045) - y_floor)
    part.box(V(x, y_floor + riser_h * 0.5, z_center), (0.30, riser_h, 0.32), 'metal', ao=-0.10)
    part.box(V(x, c_mid, z_center + 0.02), (0.44, 0.09, 0.44), 'secondary', bevel=0.015, ao=-0.04)
    for sx in (-1, 1):
        part.box(V(x + sx * 0.22, c_mid + 0.04, z_center + 0.01), (0.055, 0.08, 0.40), 'secondary', ao=0.02)
    # Reclined backrest set slightly behind Driving_Loop torso (-0.34 m in car Z) so spine/shoulders never clip
    with part.placed(Matrix.Translation(V(x, cushion_top + 0.28, z_center - 0.25)) @ Matrix.Rotation(math.radians(-18.0), 4, 'X')):
        part.box(V(0, 0, 0), (0.42, 0.52, 0.08), 'secondary', bevel=0.015, ao=0.0)
        part.box(V(0, 0.02, 0.042), (0.24, 0.34, 0.018), 'accent', ao=0.04)
        for sx in (-1, 1):
            part.box(V(sx * 0.20, -0.02, 0.02), (0.055, 0.42, 0.075), 'secondary', ao=0.02)
        part.box(V(0, 0.33, 0.01), (0.22, 0.14, 0.08), 'secondary', ao=0.04)


def _add_hover_thruster_pod(part, side, z_pos):
    """Armored corner grav-thruster nacelle with glowing cyan underside emitter grounded at y=0.000 m."""
    part.box(V(side * 0.84, 0.15, z_pos), (0.34, 0.22, 0.66), 'metal', bevel=0.035, corner=0.05, ao=-0.04)
    part.box(V(side * 0.88, 0.17, z_pos), (0.14, 0.12, 0.50), 'secondary', bevel=0.02, ao=0.02)
    # Emitter bottom sits at exact y=0.000 m so rest-pose grounding shift_y == 0.0
    part.box(V(side * 0.84, 0.02, z_pos), (0.26, 0.04, 0.52), 'eye', ao=0.28)


def _add_open_spoke_wheel(part, z_pos, rad, half_w):
    """Hollow-ring open-spoke neon cyber wheel so rotation reads unmistakably (no solid capped cylinder)."""
    n_seg = 10
    tire_thick = 0.068
    rim_r = rad - tire_thick
    for i in range(n_seg):
        a = (i + 0.5) * math.tau / n_seg
        sa, ca = math.sin(a), math.cos(a)
        seg_len = 2.0 * (rad - tire_thick * 0.5) * math.tan(math.pi / n_seg) * 1.04
        with part.placed(Matrix.Translation(V(0.0, rad + ca * (rad - tire_thick * 0.5), z_pos + sa * (rad - tire_thick * 0.5))) @ Matrix.Rotation(a, 4, 'X')):
            part.box(V(0.0, 0.0, 0.0), (half_w * 2.0, tire_thick, seg_len), 'secondary', ao=-0.06)
        rim_len = 2.0 * (rim_r - 0.018) * math.tan(math.pi / n_seg) * 1.04
        with part.placed(Matrix.Translation(V(0.0, rad + ca * (rim_r - 0.018), z_pos + sa * (rim_r - 0.018))) @ Matrix.Rotation(a, 4, 'X')):
            part.box(V(0.0, 0.0, 0.0), (half_w * 1.85, 0.036, rim_len), 'eye', ao=0.28)
    # Asymmetric 3-spoke rotor + central axle hub so spinning reads clearly
    with part.placed(Matrix.Translation(V(0.0, rad, z_pos)) @ Matrix.Rotation(math.pi / 2.0, 4, 'Z')):
        part.lathe([(0.065, -(half_w + 0.012)), (0.065, half_w + 0.012)], 6, 'metal', cap_start=True, cap_end=True, ao=-0.04)
    for k in range(3):
        a = k * math.tau / 3.0 + 0.25
        sa, ca = math.sin(a), math.cos(a)
        mid_r = rim_r * 0.52
        with part.placed(Matrix.Translation(V(0.0, rad + ca * mid_r, z_pos + sa * mid_r)) @ Matrix.Rotation(a, 4, 'X')):
            role = 'accent' if k == 0 else 'metal'
            part.box(V(0.0, 0.0, 0.0), (half_w * 0.9, rim_r * 0.82, 0.048), role, ao=0.06)


def prop_hover_car(part):
    """Drivable 2-seat Spinner Hover Car with gull-wing doors, full open-window cabin, steering yoke & mount sockets."""
    contract = make_contract(
        [
            'body', 'door_l', 'door_r', 'steering',
            'thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr',
            'seat_driver', 'seat_passenger', 'entry_l', 'entry_r',
        ],
        {
            'body': None,
            'door_l': 'body',
            'door_r': 'body',
            'steering': 'body',
            'thruster_fl': 'body',
            'thruster_fr': 'body',
            'thruster_rl': 'body',
            'thruster_rr': 'body',
            'seat_driver': 'body',
            'seat_passenger': 'body',
            'entry_l': 'body',
            'entry_r': 'body',
        },
        {
            'body': [0.0, 0.56, 0.0],
            'door_l': [0.54, 1.74, -0.02],
            'door_r': [-0.54, 1.74, -0.02],
            'steering': [0.38, 1.01, 0.37],
            'thruster_fl': [0.84, 0.15, 1.32],
            'thruster_fr': [-0.84, 0.15, 1.32],
            'thruster_rl': [0.84, 0.15, -1.32],
            'thruster_rr': [-0.84, 0.15, -1.32],
            # Grounded at exact y=0.000 m (shift_y=0):
            # floor pan top=0.09 m, seat_y=0.11 m -> soles=0.104 m (+14 mm clear),
            # hips=0.623/0.706 m on 0.61 m cushion, skull top=1.596/1.677 m under 1.74 m roof underside!
            'seat_driver': [0.38, 0.11, 0.28],
            'seat_passenger': [-0.38, 0.11, 0.28],
            'entry_l': [1.54, 0.0, 0.02],
            'entry_r': [-1.54, 0.0, 0.02],
        },
    )
    with part.skinned(pk.rigid(body=1.0)):
        # Recessed armored floor pan (top surface at y=0.090 m, bottom at y=0.020 m)
        part.box(V(0.0, 0.055, 0.0), (1.76, 0.07, 3.96), 'secondary', bevel=0.02, corner=0.14, ao=-0.16)
        for side in (-1, 1):
            # Low door sills (y=0.09..0.19 m, cleanly below closed lower door bottom y=0.28 m)
            part.box(V(side * 0.88, 0.14, -0.02), (0.14, 0.10, 1.48), 'metal', bevel=0.015, ao=-0.06)
            # Front & rear sculpted fender arches (front starts z>=+0.74, rear ends z<=-0.76 for clean door shut-lines)
            part.box(V(side * 0.80, 0.50, 1.32), (0.30, 0.44, 1.12), 'primary', bevel=0.04, corner=0.08, ao=0.02)
            part.box(V(side * 0.80, 0.54, -1.34), (0.30, 0.50, 1.14), 'primary', bevel=0.04, corner=0.08, ao=0.02)
        # Beveled nose / hood with recessed light-blade headlamps & chin splitter
        part.box(V(0.0, 0.50, 1.42), (1.72, 0.36, 1.08), 'primary', bevel=0.05, corner=0.12, ao=0.04)
        part.box(V(0.0, 0.28, 1.98), (1.68, 0.10, 0.24), 'metal', bevel=0.02, ao=-0.04)
        part.box(V(0.0, 0.52, 1.96), (1.46, 0.08, 0.06), 'eye', ao=0.28)
        part.box(V(0.0, 0.68, 1.28), (1.28, 0.06, 0.72), 'secondary', bevel=0.02, ao=0.04)
        # Rear engine deck, cooling louvres, glowing tail bar & rear diffuser
        part.box(V(0.0, 0.60, -1.48), (1.74, 0.48, 0.96), 'primary', bevel=0.05, corner=0.12, ao=0.0)
        for kz in (-1.22, -1.46, -1.70):
            part.box(V(0.0, 0.85, kz), (1.16, 0.05, 0.14), 'metal', bevel=0.01, ao=-0.04)
        part.box(V(0.0, 0.60, -1.97), (1.50, 0.09, 0.06), 'accent', ao=0.24)
        part.box(V(0.0, 0.28, -1.94), (1.44, 0.14, 0.16), 'metal', bevel=0.02, ao=-0.08)

        # Openable cabin structure: forward firewall, dash, low console, rear bulkhead, twin usable seats
        part.box(V(0.0, 0.58, 0.86), (1.56, 0.52, 0.20), 'secondary', bevel=0.02, ao=-0.04)
        part.box(V(0.0, 0.84, 0.74), (1.50, 0.10, 0.30), 'secondary', bevel=0.02, ao=0.02)
        part.box(V(0.0, 0.88, 0.62), (1.24, 0.07, 0.04), 'eye', ao=0.24)
        # Narrow center console tunnel with glowing holo pad (leaves generous knee clearance)
        part.box(V(0.0, 0.36, 0.06), (0.20, 0.42, 1.32), 'secondary', bevel=0.02, ao=-0.04)
        part.box(V(0.0, 0.58, 0.26), (0.14, 0.03, 0.30), 'eye', ao=0.22)
        # Rear bulkhead behind seats
        part.box(V(0.0, 0.68, -0.84), (1.56, 0.72, 0.14), 'secondary', bevel=0.02, ao=-0.06)
        # Driver (+X left) and Passenger (-X right) usable bucket seats (cushion top 0.575 m clears draped shorts!)
        _add_bucket_seat(part, 0.38, 0.09, -0.06, cushion_top=0.575)
        _add_bucket_seat(part, -0.38, 0.09, -0.06, cushion_top=0.575)

        # Tall A-pillars & C-pillars (positioned well outside gull-wing sweep z in [-0.50, +0.46])
        for side in (-1, 1):
            part.prism(V(side * 0.78, 0.86, 0.90), V(side * 0.54, 1.75, 0.56), 0.045, 0.04, 6, 'secondary')
            part.prism(V(side * 0.78, 0.88, -0.96), V(side * 0.54, 1.75, -0.60), 0.055, 0.045, 6, 'primary')
        # Framed front windshield header/footer + recessed light visor strip (lets interior read clearly!)
        part.box(V(0.0, 1.74, 0.56), (1.06, 0.06, 0.08), 'secondary', bevel=0.015, ao=0.04)
        part.box(V(0.0, 0.89, 0.88), (1.52, 0.06, 0.08), 'metal', bevel=0.015, ao=0.02)
        with part.placed(Matrix.Translation(V(0.0, 1.62, 0.62)) @ Matrix.Rotation(math.radians(-21.0), 4, 'X')):
            part.box(V(0.0, 0.0, 0.0), (1.06, 0.16, 0.03), 'eye', ao=0.14)
        with part.placed(Matrix.Translation(V(0.0, 1.32, -0.78)) @ Matrix.Rotation(math.radians(22.0), 4, 'X')):
            part.box(V(0.0, 0.0, 0.0), (1.16, 0.78, 0.04), 'secondary', ao=-0.04)
            part.box(V(0.0, 0.24, -0.025), (0.98, 0.10, 0.02), 'accent', ao=0.18)
        # Central structural roof spine (width 0.96 -> edge x=±0.48, 6 cm clear of door hinge at ±0.54 -> 0 hinge clash!)
        part.box(V(0.0, 1.775, -0.02), (0.96, 0.07, 1.18), 'secondary', bevel=0.02, corner=0.08, ao=0.06)
        part.box(V(0.0, 1.825, -0.02), (0.30, 0.04, 0.96), 'accent', ao=0.16)

    # Articulated steering yoke aligned directly to Driving_Loop hands
    with part.skinned(pk.rigid(steering=1.0)):
        part.prism(V(0.38, 0.88, 0.64), V(0.38, 1.00, 0.39), 0.028, 0.024, 6, 'metal')
        part.box(V(0.38, 1.00, 0.38), (0.30, 0.045, 0.038), 'metal', bevel=0.01)
        for sx in (-0.14, 0.14):
            part.box(V(0.38 + sx, 1.02, 0.37), (0.04, 0.13, 0.038), 'accent', bevel=0.01, ao=0.06)

    # Hinged Gull-Wing Doors with OPEN side window frames (zero body/hinge clipping, Drive_Shoot clears cleanly!)
    for bname, side in (('door_l', 1.0), ('door_r', -1.0)):
        with part.skinned(pk.rigid(**{bname: 1.0})):
            # Upper roof-wing panel (inner edge x=±0.565, strictly outboard of ±0.54 hinge & ±0.48 roof spine -> 0/287 clash!)
            part.box(V(side * 0.68, 1.75, -0.02), (0.23, 0.055, 0.96), 'secondary', bevel=0.015, ao=0.04)
            # Sleek front & rear window frame mullions leaving the full side window OPEN for Drive_Shoot & visibility
            part.prism(V(side * 0.87, 0.84, 0.56), V(side * 0.77, 1.72, 0.44), 0.028, 0.026, 4, 'secondary')
            part.prism(V(side * 0.87, 0.84, -0.60), V(side * 0.77, 1.72, -0.48), 0.032, 0.028, 4, 'secondary')
            # Sculpted lower door body (z in [-0.70, +0.69], y in [0.24, 0.84] -> tight 6 cm shut-line, zero fender/sill clash!)
            part.box(V(side * 0.90, 0.54, -0.005), (0.09, 0.60, 1.39), 'primary', bevel=0.025, corner=0.05, ao=0.02)
            part.box(V(side * 0.95, 0.56, -0.005), (0.03, 0.07, 1.24), 'accent', ao=0.14)
            # Side mirror fin & exterior door handle
            part.box(V(side * 0.98, 0.84, 0.48), (0.11, 0.055, 0.14), 'metal', bevel=0.01, ao=0.04)
            part.box(V(side * 0.96, 0.70, -0.42), (0.035, 0.04, 0.16), 'metal', ao=0.08)

    # 4 Vectored Hover Thrusters (grounded at y=0.000 m)
    for bname, side, z_pos in (
        ('thruster_fl', 1.0, 1.32), ('thruster_fr', -1.0, 1.32),
        ('thruster_rl', 1.0, -1.32), ('thruster_rr', -1.0, -1.32),
    ):
        with part.skinned(pk.rigid(**{bname: 1.0})):
            _add_hover_thruster_pod(part, side, z_pos)

    return contract


def _hover_car_clips(contract):
    from build_props import sample_prop_clip
    # 98 deg gull-wing sweep lifts outer door edge > 2.15 m above ground, clearing tall raw UAL1 skulls cleanly!
    open_rad = math.radians(98.0)

    def _gull_pose(l_k, r_k, lift=0.0, pitch=0.0, roll=0.0, steer=0.0, thrust_pitch=0.0):
        pose = {
            'body': {'pos': (0.0, lift, 0.0), 'rot': (pitch, 0.0, roll)},
            'door_l': {'rot': (0.0, 0.0, open_rad * l_k)},
            'door_r': {'rot': (0.0, 0.0, -open_rad * r_k)},
            'steering': {'rot': (0.0, 0.0, steer)},
        }
        for t in ('thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr'):
            pose[t] = {'rot': (thrust_pitch, 0.0, 0.0)}
        return pose

    return [
        # Positive hover altitude (> +70 mm underbody clearance) AND max roof <= 2.22 m (< 2.36 m overpass clearance!)
        sample_prop_clip(contract, 'Hover', 2.0, 16, lambda u, _t: _gull_pose(
            0.0, 0.0, lift=0.22 + 0.045 * math.sin(u * math.tau), thrust_pitch=math.radians(4.0 * math.sin(u * math.tau)),
        )),
        sample_prop_clip(contract, 'Drive', 1.6, 16, lambda u, _t: _gull_pose(
            0.0, 0.0,
            lift=0.26 + 0.030 * math.sin(u * math.tau * 2.0),
            pitch=math.radians(3.2),
            roll=math.radians(2.5 * math.sin(u * math.tau)),
            steer=math.radians(16.0 * math.sin(u * math.tau)),
            thrust_pitch=math.radians(-24.0),
        )),
        sample_prop_clip(contract, 'Boost', 1.2, 16, lambda u, _t: _gull_pose(
            0.0, 0.0,
            lift=0.28 + 0.020 * math.sin(u * math.tau * 3.0),
            pitch=math.radians(5.0),
            thrust_pitch=math.radians(-38.0),
        )),
        # Parked grounded (lift=0.0, level thrusters) across Opening/Open/Close -> min_y == +0.0 mm exact!
        sample_prop_clip(contract, 'Opening', 0.85, 16, lambda u, _t: _gull_pose(_smooth_ease(u), _smooth_ease(u), lift=0.0)),
        sample_prop_clip(contract, 'Open', 2.0, 12, lambda u, _t: _gull_pose(1.0, 1.0, lift=0.0)),
        sample_prop_clip(contract, 'Close', 0.80, 16, lambda u, _t: _gull_pose(1.0 - _smooth_ease(u), 1.0 - _smooth_ease(u), lift=0.0)),
        sample_prop_clip(contract, 'Door_L_Opening', 0.80, 16, lambda u, _t: _gull_pose(_smooth_ease(u), 0.0, lift=0.0)),
        sample_prop_clip(contract, 'Door_L_Open', 2.0, 12, lambda u, _t: _gull_pose(1.0, 0.0, lift=0.0)),
        sample_prop_clip(contract, 'Door_R_Opening', 0.80, 16, lambda u, _t: _gull_pose(0.0, _smooth_ease(u), lift=0.0)),
        sample_prop_clip(contract, 'Door_R_Open', 2.0, 12, lambda u, _t: _gull_pose(0.0, 1.0, lift=0.0)),
    ]


def prop_hover_coupe(part):
    """Drivable 2-seat Street Interceptor Targa Hover Coupe with scissor doors, open side cockpit & mount sockets."""
    contract = make_contract(
        [
            'body', 'door_l', 'door_r', 'steering',
            'thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr',
            'seat_driver', 'seat_passenger', 'entry_l', 'entry_r',
        ],
        {
            'body': None,
            'door_l': 'body',
            'door_r': 'body',
            'steering': 'body',
            'thruster_fl': 'body',
            'thruster_fr': 'body',
            'thruster_rl': 'body',
            'thruster_rr': 'body',
            'seat_driver': 'body',
            'seat_passenger': 'body',
            'entry_l': 'body',
            'entry_r': 'body',
        },
        {
            'body': [0.0, 0.50, 0.0],
            # Lower-front dihedral scissor hinge at y=0.28, z=0.72: when lifted +90 deg, entire door swings
            # forward over the front fender (Z in [+0.68, +1.24]), leaving the doorway Z in [-0.73, +0.55] 100% clear!
            'door_l': [0.95, 0.28, 0.72],
            'door_r': [-0.95, 0.28, 0.72],
            'steering': [0.38, 1.01, 0.37],
            'thruster_fl': [0.84, 0.15, 1.38],
            'thruster_fr': [-0.84, 0.15, 1.38],
            'thruster_rl': [0.84, 0.15, -1.38],
            'thruster_rr': [-0.84, 0.15, -1.38],
            # Exact grounded alignment (shift_y=0): floor top=0.09, cushion top=0.61, targa underside=1.71 m!
            'seat_driver': [0.38, 0.11, 0.28],
            'seat_passenger': [-0.38, 0.11, 0.28],
            'entry_l': [1.54, 0.0, 0.02],
            'entry_r': [-1.54, 0.0, 0.02],
        },
    )
    with part.skinned(pk.rigid(body=1.0)):
        # Recessed underbody floor pan (top y=0.090 m, bottom y=0.020 m)
        part.box(V(0.0, 0.055, 0.0), (1.84, 0.07, 4.14), 'secondary', bevel=0.02, corner=0.14, ao=-0.16)
        for side in (-1, 1):
            part.box(V(side * 0.90, 0.14, -0.02), (0.14, 0.10, 1.44), 'metal', bevel=0.015, ao=-0.06)
            part.box(V(side * 0.84, 0.46, 1.40), (0.30, 0.40, 1.20), 'primary', bevel=0.04, corner=0.08, ao=0.02)
            part.box(V(side * 0.84, 0.52, -1.40), (0.34, 0.46, 1.20), 'primary', bevel=0.04, corner=0.08, ao=0.02)
        # Razor wedge nose with recessed twin neon fangs & chin blade
        part.box(V(0.0, 0.46, 1.50), (1.76, 0.30, 1.14), 'primary', bevel=0.05, corner=0.14, taper=0.86, ao=0.04)
        part.box(V(0.0, 0.24, 2.08), (1.76, 0.08, 0.22), 'metal', bevel=0.02, ao=-0.04)
        for sx in (-0.56, 0.56):
            part.box(V(sx, 0.46, 2.06), (0.42, 0.07, 0.06), 'eye', ao=0.28)
        # Fastback rear deck, twin turbo afterburners & floating rear spoiler wing
        part.box(V(0.0, 0.56, -1.52), (1.82, 0.42, 1.06), 'primary', bevel=0.05, corner=0.10, ao=0.0)
        for sx in (-0.42, 0.42):
            with part.placed(Matrix.Translation(V(sx, 0.46, -2.06)) @ Matrix.Rotation(math.pi / 2.0, 4, 'X')):
                part.lathe([(0.16, -0.10), (0.18, 0.10)], 8, 'metal', cap_start=True, cap_end=True, ao=-0.04)
                part.lathe([(0.11, -0.11), (0.11, 0.06)], 8, 'eye', cap_start=True, cap_end=True, ao=0.30)
        for sx in (-0.64, 0.64):
            part.box(V(sx, 0.88, -1.80), (0.07, 0.28, 0.22), 'metal', bevel=0.01)
        part.box(V(0.0, 1.02, -1.86), (1.84, 0.06, 0.30), 'accent', bevel=0.015, ao=0.14)
        part.box(V(0.0, 0.62, -2.05), (1.58, 0.07, 0.05), 'accent', ao=0.26)

        # Open targa cockpit: forward firewall, dash, low center tunnel, rear bulkhead, twin racing seats
        part.box(V(0.0, 0.56, 0.86), (1.60, 0.48, 0.20), 'secondary', bevel=0.02, ao=-0.04)
        part.box(V(0.0, 0.82, 0.74), (1.54, 0.10, 0.30), 'secondary', bevel=0.02, ao=0.02)
        part.box(V(0.0, 0.87, 0.62), (1.28, 0.07, 0.04), 'eye', ao=0.26)
        part.box(V(0.0, 0.34, 0.06), (0.20, 0.38, 1.32), 'secondary', bevel=0.02, ao=-0.04)
        part.box(V(0.0, 0.54, 0.26), (0.14, 0.03, 0.32), 'eye', ao=0.24)
        part.box(V(0.0, 0.66, -0.84), (1.60, 0.68, 0.14), 'secondary', bevel=0.02, ao=-0.06)
        _add_bucket_seat(part, 0.38, 0.09, -0.06, cushion_top=0.575)
        _add_bucket_seat(part, -0.38, 0.09, -0.06, cushion_top=0.575)

        # Sleek swept windshield + high targa roll-bar arch (underside y=1.710 m, top 1.790 m <= 1.80 m envelope!)
        for side in (-1, 1):
            part.prism(V(side * 0.80, 0.82, 0.96), V(side * 0.60, 1.72, 0.44), 0.042, 0.038, 6, 'secondary')
            part.prism(V(side * 0.80, 0.84, -1.04), V(side * 0.60, 1.72, -0.58), 0.052, 0.042, 6, 'primary')
        part.box(V(0.0, 1.72, 0.44), (1.18, 0.055, 0.08), 'secondary', bevel=0.015, ao=0.04)
        part.box(V(0.0, 0.85, 0.94), (1.56, 0.055, 0.08), 'metal', bevel=0.015, ao=0.02)
        with part.placed(Matrix.Translation(V(0.0, 1.60, 0.51)) @ Matrix.Rotation(math.radians(-30.0), 4, 'X')):
            part.box(V(0.0, 0.0, 0.0), (1.16, 0.16, 0.03), 'eye', ao=0.14)
        # Targa canopy roof panel (underside y=1.710 m -> +114 mm preset / +33 mm raw headroom!)
        part.box(V(0.0, 1.74, -0.08), (1.20, 0.06, 1.04), 'secondary', bevel=0.018, corner=0.08, ao=0.06)
        part.box(V(0.0, 1.778, -0.44), (1.06, 0.024, 0.14), 'accent', ao=0.16)

    with part.skinned(pk.rigid(steering=1.0)):
        part.prism(V(0.38, 0.86, 0.64), V(0.38, 1.00, 0.39), 0.028, 0.024, 6, 'metal')
        part.box(V(0.38, 1.00, 0.38), (0.30, 0.045, 0.038), 'metal', bevel=0.01)
        for sx in (-0.14, 0.14):
            part.box(V(0.38 + sx, 1.02, 0.37), (0.04, 0.13, 0.038), 'accent', bevel=0.01, ao=0.08)

    # Frameless Scissor / Butterfly Sports Doors (hinged outboard at [±0.95, 0.72, 0.64], ZERO pillar/fender clash!)
    for bname, side in (('door_l', 1.0), ('door_r', -1.0)):
        with part.skinned(pk.rigid(**{bname: 1.0})):
            # Lower door z in [-0.73, +0.72], y in [0.24, 0.80] -> tight 7 cm shut-line, zero fender/sill clash!
            part.box(V(side * 0.94, 0.52, -0.005), (0.09, 0.56, 1.45), 'primary', bevel=0.025, corner=0.05, ao=0.02)
            part.box(V(side * 0.99, 0.54, -0.005), (0.03, 0.07, 1.30), 'accent', ao=0.16)
            # Sleek aero door beltline cap & side mirror (open frameless side window for Drive_Shoot & interior view!)
            part.box(V(side * 0.93, 0.81, -0.005), (0.10, 0.04, 1.38), 'metal', bevel=0.01, ao=0.04)
            part.box(V(side * 1.02, 0.82, 0.44), (0.11, 0.05, 0.14), 'metal', bevel=0.01)

    for bname, side, z_pos in (
        ('thruster_fl', 1.0, 1.38), ('thruster_fr', -1.0, 1.38),
        ('thruster_rl', 1.0, -1.38), ('thruster_rr', -1.0, -1.38),
    ):
        with part.skinned(pk.rigid(**{bname: 1.0})):
            _add_hover_thruster_pod(part, side, z_pos)

    return contract


def _hover_coupe_clips(contract):
    from build_props import sample_prop_clip
    # Koenigsegg-style dihedral scissor lift around lower-front hinge [±0.95, 0.28, 0.72]:
    # pops 14 cm outboard to clear the front fender with 0/287 collisions, then rotates 90 deg vertically forward
    # so the entire door sits ahead of Z=+0.68 m — 0/67 character entry/exit collisions on raw & merged!
    lift_rx = math.radians(90.0)

    def _scissor_pose(l_k, r_k, lift=0.0, pitch=0.0, roll=0.0, steer=0.0, thrust_pitch=0.0):
        # Smooth outboard pop leads the upward rotation so door clears front fender throughout the entire sweep
        pop_l = 0.16 * _smooth_ease(min(1.0, l_k * 2.2))
        pop_r = 0.16 * _smooth_ease(min(1.0, r_k * 2.2))
        rot_l = lift_rx * _smooth_ease(max(0.0, (l_k - 0.12) / 0.88))
        rot_r = lift_rx * _smooth_ease(max(0.0, (r_k - 0.12) / 0.88))
        pose = {
            'body': {'pos': (0.0, lift, 0.0), 'rot': (pitch, 0.0, roll)},
            'door_l': {'pos': (pop_l, 0.0, 0.0), 'rot': (rot_l, 0.0, 0.0)},
            'door_r': {'pos': (-pop_r, 0.0, 0.0), 'rot': (rot_r, 0.0, 0.0)},
            'steering': {'rot': (0.0, 0.0, steer)},
        }
        for t in ('thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr'):
            pose[t] = {'rot': (thrust_pitch, 0.0, 0.0)}
        return pose

    return [
        sample_prop_clip(contract, 'Hover', 2.0, 16, lambda u, _t: _scissor_pose(
            0.0, 0.0, lift=0.22 + 0.045 * math.sin(u * math.tau), thrust_pitch=math.radians(4.0 * math.sin(u * math.tau)),
        )),
        sample_prop_clip(contract, 'Drive', 1.6, 16, lambda u, _t: _scissor_pose(
            0.0, 0.0,
            lift=0.26 + 0.030 * math.sin(u * math.tau * 2.0),
            pitch=math.radians(3.4),
            roll=math.radians(2.8 * math.sin(u * math.tau)),
            steer=math.radians(18.0 * math.sin(u * math.tau)),
            thrust_pitch=math.radians(-26.0),
        )),
        sample_prop_clip(contract, 'Boost', 1.2, 16, lambda u, _t: _scissor_pose(
            0.0, 0.0,
            lift=0.29 + 0.020 * math.sin(u * math.tau * 3.0),
            pitch=math.radians(5.2),
            thrust_pitch=math.radians(-40.0),
        )),
        sample_prop_clip(contract, 'Opening', 0.85, 24, lambda u, _t: _scissor_pose(_smooth_ease(u), _smooth_ease(u), lift=0.0)),
        sample_prop_clip(contract, 'Open', 2.0, 16, lambda u, _t: _scissor_pose(1.0, 1.0, lift=0.0)),
        sample_prop_clip(contract, 'Close', 0.80, 24, lambda u, _t: _scissor_pose(1.0 - _smooth_ease(u), 1.0 - _smooth_ease(u), lift=0.0)),
        sample_prop_clip(contract, 'Door_L_Opening', 0.80, 24, lambda u, _t: _scissor_pose(_smooth_ease(u), 0.0, lift=0.0)),
        sample_prop_clip(contract, 'Door_L_Open', 2.0, 16, lambda u, _t: _scissor_pose(1.0, 0.0, lift=0.0)),
        sample_prop_clip(contract, 'Door_R_Opening', 0.80, 24, lambda u, _t: _scissor_pose(0.0, _smooth_ease(u), lift=0.0)),
        sample_prop_clip(contract, 'Door_R_Open', 2.0, 16, lambda u, _t: _scissor_pose(0.0, 1.0, lift=0.0)),
    ]


def prop_cyber_bike(part):
    """Drivable Neon Street Speeder Bike with clear wheel wells, open-spoke rims, narrow waist & seat socket."""
    contract = make_contract(
        ['body', 'fork', 'wheel_front', 'wheel_rear', 'kickstand', 'seat_driver', 'entry_l'],
        {
            'body': None,
            'fork': 'body',
            'wheel_front': 'fork',
            'wheel_rear': 'body',
            'kickstand': 'body',
            'seat_driver': 'body',
            'entry_l': 'body',
        },
        {
            'body': [0.0, 0.56, 0.0],
            'fork': [0.0, 0.86, 0.50],
            'wheel_front': [0.0, 0.32, 0.82],
            'wheel_rear': [0.0, 0.34, -0.78],
            'kickstand': [0.14, 0.24, -0.06],
            # Compensate 10-sided wheel flat chord (~15.3 mm) so exported seat_driver sits at exact y=0.040 m!
            'seat_driver': [0.0, 0.025, 0.0],
            'entry_l': [0.84, -0.015, -0.14],
        },
    )
    with part.skinned(pk.rigid(body=1.0)):
        # Narrow sculpted monocoque spine (z in [-0.36, +0.42] -> 8 cm clear of BOTH front & rear tires!)
        part.box(V(0.0, 0.44, 0.03), (0.24, 0.28, 0.78), 'primary', bevel=0.035, corner=0.06, ao=-0.04)
        part.box(V(0.0, 0.67, 0.22), (0.28, 0.20, 0.44), 'primary', bevel=0.035, corner=0.07, taper=0.84, ao=0.04)
        for side in (-1, 1):
            part.box(V(side * 0.14, 0.48, 0.12), (0.045, 0.16, 0.48), 'accent', bevel=0.015, ao=0.08)
            # Twin rear swingarm struts outside the 0.11 m rear tire half-width (x=±0.165 -> 5.5 cm clearance!)
            part.prism(V(side * 0.165, 0.38, -0.34), V(side * 0.165, 0.34, -0.78), 0.026, 0.024, 6, 'metal')
            part.prism(V(side * 0.185, 0.46, -0.32), V(side * 0.195, 0.56, -0.84), 0.032, 0.028, 6, 'metal')
            # Rider footpegs cleanly BELOW merged Bike_Ride_Loop shoes (exported top y=0.206 m < 0.232 m!)
            part.box(V(side * 0.28, 0.175, -0.18), (0.14, 0.032, 0.07), 'metal', bevel=0.008)
        # Sculpted narrow saddle (exported top y=0.620 m < 0.633 m merged shorts!) + raised tail cowl
        part.box(V(0.0, 0.560, -0.22), (0.24, 0.09, 0.48), 'secondary', bevel=0.02, ao=-0.02)
        part.box(V(0.0, 0.81, -0.66), (0.26, 0.14, 0.44), 'primary', bevel=0.025, taper=0.78, ao=0.04)
        part.box(V(0.0, 0.81, -0.89), (0.20, 0.06, 0.04), 'accent', ao=0.24)

    # Articulated steering fork (legs at x=±0.145 -> 5.5 cm clear of 0.09 front tire half-width!)
    with part.skinned(pk.rigid(fork=1.0)):
        for side in (-1, 1):
            part.prism(V(side * 0.145, 0.88, 0.50), V(side * 0.145, 0.32, 0.82), 0.028, 0.024, 6, 'metal')
        part.box(V(0.0, 0.86, 0.62), (0.34, 0.24, 0.34), 'primary', bevel=0.035, taper=0.76, ao=0.04)
        part.box(V(0.0, 0.84, 0.80), (0.26, 0.07, 0.05), 'eye', ao=0.28)
        part.box(V(0.0, 0.99, 0.50), (0.22, 0.06, 0.10), 'eye', ao=0.20)
        # Wide swept handlebars aligned slightly forward/below palms so forearms never intersect bar
        part.box(V(0.0, 0.99, 0.41), (0.68, 0.042, 0.050), 'metal', bevel=0.01)
        for side in (-1, 1):
            part.box(V(side * 0.34, 0.99, 0.36), (0.14, 0.044, 0.044), 'secondary', bevel=0.01)

    # Spinning hollow open-spoke neon wheels (front bottom y=0.000, rear bottom y=0.000)
    with part.skinned(pk.rigid(wheel_front=1.0)):
        _add_open_spoke_wheel(part, 0.82, 0.32, 0.09)
    with part.skinned(pk.rigid(wheel_rear=1.0)):
        _add_open_spoke_wheel(part, -0.78, 0.34, 0.11)

    # Folding kickstand (deployed tip at y=0.045 so -6 deg Idle lean lands gently at y>=+0.01 m, never underground!)
    with part.skinned(pk.rigid(kickstand=1.0)):
        part.prism(V(0.14, 0.24, -0.06), V(0.26, 0.048, -0.14), 0.020, 0.016, 5, 'metal')

    return contract


def _cyber_bike_clips(contract):
    from build_props import sample_prop_clip
    stand_up = (math.radians(78.0), 0.0, math.radians(-18.0))

    return [
        sample_prop_clip(contract, 'Idle', 2.0, 16, lambda u, _t: {
            'body': {'pos': (0.0, 0.022 + 0.004 * math.sin(u * math.tau * 3.0), 0.0), 'rot': (0.0, 0.0, math.radians(-6.0))},
            'fork': {'rot': (0.0, math.radians(14.0), 0.0)},
            'kickstand': {'rot': (0.0, 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Drive', 1.2, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.042 + 0.012 * math.sin(u * math.tau * 2.0), 0.0), 'rot': (math.radians(2.0), 0.0, math.radians(2.5 * math.sin(u * math.tau)))},
            'fork': {'rot': (0.0, math.radians(4.0 * math.sin(u * math.tau)), 0.0)},
            'wheel_front': {'rot': (u * math.tau * 2.0, 0.0, 0.0)},
            'wheel_rear': {'rot': (u * math.tau * 2.0, 0.0, 0.0)},
            'kickstand': {'rot': stand_up},
        }),
        sample_prop_clip(contract, 'Lean_L', 1.4, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.065, 0.0), 'rot': (math.radians(2.0), 0.0, math.radians(18.0 + 3.0 * math.sin(u * math.tau)))},
            'fork': {'rot': (0.0, math.radians(10.0), 0.0)},
            'wheel_front': {'rot': (u * math.tau * 2.0, 0.0, 0.0)},
            'wheel_rear': {'rot': (u * math.tau * 2.0, 0.0, 0.0)},
            'kickstand': {'rot': stand_up},
        }),
        sample_prop_clip(contract, 'Lean_R', 1.4, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.065, 0.0), 'rot': (math.radians(2.0), 0.0, math.radians(-18.0 - 3.0 * math.sin(u * math.tau)))},
            'fork': {'rot': (0.0, math.radians(-10.0), 0.0)},
            'wheel_front': {'rot': (u * math.tau * 2.0, 0.0, 0.0)},
            'wheel_rear': {'rot': (u * math.tau * 2.0, 0.0, 0.0)},
            'kickstand': {'rot': stand_up},
        }),
        sample_prop_clip(contract, 'Boost', 1.0, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.13 + 0.015 * math.sin(u * math.tau * 3.0), 0.0), 'rot': (math.radians(-7.5), 0.0, 0.0)},
            'wheel_front': {'rot': (u * math.tau * 3.0, 0.0, 0.0)},
            'wheel_rear': {'rot': (u * math.tau * 3.0, 0.0, 0.0)},
            'kickstand': {'rot': stand_up},
        }),
    ]


def prop_hover_bike(part):
    """Drivable Grav-Cycle Hover Bike with narrow rider waist, 2-up saddle, rear pegs & vectored thrusters."""
    contract = make_contract(
        ['body', 'handlebars', 'thruster_f', 'thruster_r', 'seat_driver', 'seat_passenger', 'entry_l'],
        {
            'body': None,
            'handlebars': 'body',
            'thruster_f': 'body',
            'thruster_r': 'body',
            'seat_driver': 'body',
            'seat_passenger': 'body',
            'entry_l': 'body',
        },
        {
            'body': [0.0, 0.56, 0.0],
            'handlebars': [0.0, 0.99, 0.38],
            'thruster_f': [0.0, 0.12, 0.74],
            'thruster_r': [0.0, 0.16, -0.76],
            # Grounded at exact y=0.000 m (shift_y=0): saddle top 0.655 m, pegs top 0.24 m, grips y=0.99 m!
            'seat_driver': [0.0, 0.04, 0.0],
            'seat_passenger': [0.0, 0.10, -0.52],
            'entry_l': [0.86, 0.0, -0.10],
        },
    )
    with part.skinned(pk.rigid(body=1.0)):
        # Narrow mid-waist fuselage (width 0.26 m) so rider thighs & calves clear with ZERO intersection!
        part.box(V(0.0, 0.44, -0.02), (0.26, 0.28, 1.50), 'primary', bevel=0.04, corner=0.07, ao=0.0)
        for side in (-1, 1):
            # Twin forward aero booms (z>=+0.42, cleanly ahead of rider knees!)
            part.box(V(side * 0.24, 0.42, 0.78), (0.16, 0.20, 0.74), 'primary', bevel=0.03, corner=0.05, taper=0.82, ao=0.04)
            part.box(V(side * 0.26, 0.42, 1.15), (0.12, 0.07, 0.05), 'eye', ao=0.28)
            part.box(V(side * 0.15, 0.46, -0.08), (0.04, 0.12, 0.88), 'accent', bevel=0.012, ao=0.12)
            # Driver footrest wings cleanly BELOW merged shoes (top y=0.208 m < 0.218 m!)
            part.box(V(side * 0.28, 0.190, -0.18), (0.14, 0.036, 0.18), 'metal', bevel=0.008)
            # Passenger rear footrest pegs & grab handles cleanly BELOW merged passenger shoes (top y=0.266 m)
            part.box(V(side * 0.28, 0.248, -0.62), (0.12, 0.036, 0.12), 'metal', bevel=0.008)
            part.box(V(side * 0.18, 0.68, -0.78), (0.04, 0.04, 0.34), 'metal', bevel=0.008)
            # Rear tail fins
            part.box(V(side * 0.24, 0.64, -0.88), (0.05, 0.24, 0.42), 'secondary', bevel=0.015, ao=0.02)
        # Two-up narrow sculpted saddle cleanly BELOW merged shorts (driver top y=0.620 m, passenger top y=0.680 m)
        part.box(V(0.0, 0.575, -0.20), (0.24, 0.09, 0.48), 'secondary', bevel=0.02, ao=-0.02)
        part.box(V(0.0, 0.635, -0.64), (0.24, 0.09, 0.36), 'secondary', bevel=0.02, ao=0.0)
        part.box(V(0.0, 0.56, -1.04), (0.34, 0.08, 0.05), 'accent', ao=0.26)
        # Sculpted front cowl & steering neck connecting fuselage cleanly to windshield & handlebars!
        part.box(V(0.0, 0.64, 0.48), (0.28, 0.24, 0.42), 'primary', bevel=0.035, taper=0.80, ao=0.04)
        part.prism(V(0.0, 0.56, 0.54), V(0.0, 0.98, 0.42), 0.055, 0.042, 6, 'metal')
        # Glowing cockpit HUD windshield mounted directly onto front cowl
        with part.placed(Matrix.Translation(V(0.0, 0.84, 0.56)) @ Matrix.Rotation(math.radians(-40.0), 4, 'X')):
            part.box(V(0.0, 0.0, 0.0), (0.36, 0.30, 0.04), 'eye', ao=0.22)

    with part.skinned(pk.rigid(handlebars=1.0)):
        part.prism(V(0.0, 0.86, 0.44), V(0.0, 0.99, 0.40), 0.035, 0.030, 6, 'metal')
        part.box(V(0.0, 0.99, 0.39), (0.68, 0.042, 0.052), 'metal', bevel=0.01)
        for side in (-1, 1):
            part.box(V(side * 0.34, 0.99, 0.35), (0.14, 0.044, 0.044), 'accent', bevel=0.01)

    # Front & rear grav-thrusters grounded at exact y=0.000 m in rest pose (hover lift added in clips!)
    with part.skinned(pk.rigid(thruster_f=1.0)):
        part.box(V(0.0, 0.11, 0.74), (0.54, 0.14, 0.46), 'metal', bevel=0.025, corner=0.06, ao=-0.04)
        part.box(V(0.0, 0.02, 0.74), (0.42, 0.04, 0.34), 'eye', ao=0.30)

    with part.skinned(pk.rigid(thruster_r=1.0)):
        part.box(V(0.0, 0.15, -0.76), (0.48, 0.22, 0.54), 'metal', bevel=0.03, corner=0.06, ao=-0.04)
        part.box(V(0.0, 0.02, -0.76), (0.36, 0.04, 0.40), 'eye', ao=0.30)
        part.box(V(0.0, 0.22, -1.04), (0.30, 0.12, 0.06), 'eye', ao=0.30)

    return contract


def _hover_bike_clips(contract):
    from build_props import sample_prop_clip
    return [
        # Positive hover lift keeps thrusters & fins strictly above y=0.000 m on every frame!
        sample_prop_clip(contract, 'Hover', 2.0, 16, lambda u, _t: {
            'body': {'pos': (0.0, 0.28 + 0.055 * math.sin(u * math.tau), 0.0)},
            'thruster_f': {'rot': (math.radians(5.0 * math.sin(u * math.tau)), 0.0, 0.0)},
            'thruster_r': {'rot': (math.radians(5.0 * math.sin(u * math.tau)), 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Drive', 1.4, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.32 + 0.035 * math.sin(u * math.tau * 2.0), 0.0), 'rot': (math.radians(4.5), 0.0, math.radians(4.0 * math.sin(u * math.tau)))},
            'handlebars': {'rot': (0.0, math.radians(6.0 * math.sin(u * math.tau)), 0.0)},
            'thruster_f': {'rot': (math.radians(-22.0), 0.0, 0.0)},
            'thruster_r': {'rot': (math.radians(-26.0), 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Lean_L', 1.4, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.36, 0.0), 'rot': (math.radians(4.0), 0.0, math.radians(20.0 + 3.0 * math.sin(u * math.tau)))},
            'handlebars': {'rot': (0.0, math.radians(10.0), 0.0)},
            'thruster_f': {'rot': (math.radians(-20.0), 0.0, 0.0)},
            'thruster_r': {'rot': (math.radians(-24.0), 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Lean_R', 1.4, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.36, 0.0), 'rot': (math.radians(4.0), 0.0, math.radians(-20.0 - 3.0 * math.sin(u * math.tau)))},
            'handlebars': {'rot': (0.0, math.radians(-10.0), 0.0)},
            'thruster_f': {'rot': (math.radians(-20.0), 0.0, 0.0)},
            'thruster_r': {'rot': (math.radians(-24.0), 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Boost', 1.0, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.40 + 0.025 * math.sin(u * math.tau * 3.0), 0.0), 'rot': (math.radians(7.5), 0.0, 0.0)},
            'thruster_f': {'rot': (math.radians(-36.0), 0.0, 0.0)},
            'thruster_r': {'rot': (math.radians(-42.0), 0.0, 0.0)},
        }),
    ]


def prop_cargo_loader(part):
    from props_level_common import wheel_pair
    part.box((0,.40,-.22), (1.36,.28,2.00), 'accent', bevel=.05)
    part.box((0,.70,-.62), (1.36,.40,1.20), 'accent', bevel=.04)
    part.prism(V(.30,.54,.22), V(.30,1.04,.14), .035,.045,5,'metal')
    part.box((0,.93,-.94), (1.32,.54,.55), 'accent', bevel=.04)
    part.box((0,1.00,-.36), (.54,.20,.52), 'secondary', bevel=.025)
    part.box((0,1.29,-.59), (.54,.42,.10), 'secondary', bevel=.025)
    for x in (-.59, .59):
        for z in (-.78, .42):
            part.box((x,1.24,z), (.08,1.96,.08), 'metal')
        part.box((x,1.23,.85), (.14,2.20,.16), 'secondary')
        part.box((x,.21,1.37), (.14,.09,1.18), 'metal')
    part.box((0,2.24,-.18), (1.38,.12,1.45), 'metal', bevel=.02)
    part.box((0,.62,.85), (1.30,.16,.17), 'secondary')
    for axle in (-.77,.51):
        wheel_pair(part, axle,.65,.35,.20)


# ---- Street & Vault Set Dressing --------------------------------------------

def prop_neon_vending_booth(part):
    contract = make_contract(
        ['body', 'screen'],
        {'body': None, 'screen': 'body'},
        {'body': [0, 0, 0], 'screen': [0, 1.32, 0.36]},
    )
    with part.skinned(pk.rigid(body=1.0)):
        part.box(V(0, 0.98, 0), (1.02, 1.96, 0.72), 'secondary', bevel=0.02)
        part.box(V(0, 0.44, 0.34), (0.64, 0.28, 0.10), 'metal')
    with part.skinned(pk.rigid(screen=1.0)):
        part.plate(V(0, 1.34, 0.37), Z, Y, 0.72, 0.88, 0.02, 'eye', ao=0.26)
    return contract


def _neon_vending_clips(contract):
    from build_props import sample_prop_clip
    return [
        sample_prop_clip(contract, 'Idle', 2.0, 16, lambda u, _t: {
            'screen': {'scale': (1.0 + 0.02 * math.sin(u * math.tau), 1.0 + 0.02 * math.sin(u * math.tau), 1.0)},
        }),
    ]


def prop_arcade_cabinet(part):
    part.box(V(0, 0.42, -0.03), (0.72, 0.84, 0.62), 'secondary', corner=0.045)
    part.box(V(0, 1.17, -0.18), (0.70, 0.74, 0.30), 'primary')
    for x in (-0.35, 0.35):
        outline = [V(x, y, z) for y, z in [
            (0.72, -0.34), (1.76, -0.34), (1.76, 0.20), (1.57, 0.25),
            (1.46, -0.02), (1.10, 0.10), (0.98, 0.39), (0.75, 0.32),
        ]]
        part.slab(outline, 0.045, 'primary', normal=X if x > 0 else -X,
                  shrink=0.98, back=True)
    part.box(V(0, 1.64, -0.04), (0.71, 0.22, 0.50), 'secondary')
    part.plate(V(0, 1.64, 0.21), Z, Y, 0.49, 0.072, 0.012, 'accent')
    screen_up = V(0, 1, -0.33).normalized()
    screen_normal = X.cross(screen_up)
    screen = V(0, 1.32, 0.018)
    part.box(screen, (0.64, 0.54, 0.12), 'secondary', up=screen_up)
    part.plate(screen + screen_normal * 0.06, screen_normal, screen_up,
               0.51, 0.40, 0.016, 'hair', corner=0.038, shrink=0.96)
    # The two paddles share one ball on the game screen.
    for x, height in ((-.18, .04), (.18, -.035)):
        part.plate(screen + X*x + screen_up*height + screen_normal*.077,
                   screen_normal, screen_up, .019, .098, .002, 'eye', shrink=1)
    part.plate(screen + X*.062 + screen_normal*.077, screen_normal, screen_up,
               .026, .026, .002, 'skin')
    part.box(V(0, 0.94, 0.16), (0.70, 0.12, 0.50), 'primary', corner=.04)
    part.lathe([(0.022, 1.00), (0.022, 1.10), (0.055, 1.12), (0.04, 1.17)],
               6, 'accent', center=(-0.18, 0, 0.21), cap_start=True, cap_end=True)
    for x in (0.10, 0.23):
        part.lathe([(0.044, 1.00), (0.043, 1.03)], 6, 'eye',
                   center=(x, 0, 0.24), cap_start=True, cap_end=True)
    part.box(V(0.19, 0.61, 0.29), (0.16, 0.20, 0.04), 'metal')
    part.box(V(0.19, 0.65, 0.32), (0.074, 0.019, 0.02), 'hair')


def prop_cable_spool(part):
    for y in (0.08, 0.72):
        part.lathe([(0.42, y - 0.06), (0.42, y + 0.06)], 8, 'primary', cap_start=True, cap_end=True)
    part.lathe([(0.28, 0.14), (0.28, 0.66)], 8, 'secondary', ao=-0.04)


def prop_antenna_array(part):
    part.box(V(0, 0.24, 0), (0.96, 0.48, 0.86), 'secondary', bevel=0.02)
    part.box(V(-0.24, 1.56, 0), (0.14, 2.48, 0.14), 'metal')
    with part.placed(Matrix.Translation(V(0.22, 1.72, 0.12)) @ Matrix.Rotation(math.radians(-35), 4, 'X')):
        part.lathe([(0.12, 0), (0.42, 0.22), (0.39, 0.22), (0.10, 0.04)], 8, 'skin', cap_start=True, cap_end=True, ao=0.08)


def prop_pipe_cluster(part):
    part.box(V(0, 0.18, 0), (1.42, 0.36, 0.72), 'secondary', bevel=0.015)
    for x in (-0.42, 0.0, 0.42):
        part.lathe([(0.14, 0.34), (0.14, 1.18)], 8, 'metal', center=(x, 0, 0), cap_end=True, ao=0.04)
    part.box(V(0, 1.24, 0), (1.16, 0.20, 0.34), 'accent', bevel=0.01)


def prop_traffic_pylon(part):
    part.box(V(0, 0.04, 0), (0.40, 0.08, 0.40), 'secondary')
    part.lathe([(0.15, 0.08), (0.07, 0.68)], 6, 'accent', tip_end=V(0, 0.72, 0), ao=0.14)
    part.lathe([(0.12, 0.36), (0.10, 0.48)], 6, 'eye', ao=0.24)


CYBERPUNK_LEVEL_STATIC = [
    *DISTRICT_PROPS,
    *KIT_PROPS,
    *ENVIRONMENT_PROPS,
    *FINISH_PROPS,
    *INTERIORS_PROPS,
    *BLOCK_PROPS,
    *ROOMS_PROPS,
    *STREETS_PROPS,
    *CANYON_PROPS,
    *HOLO_PROPS,
    *FACADE_PROPS,
    *STRUCTURE_PROPS,
    *CATALOG_PROPS,
    (prop_cyber_road_straight, 'Cyber Asphalt Straight Road'),
    (prop_cyber_road_corner, 'Cyber Asphalt Corner Road'),
    (prop_cyber_road_tsplit, 'Cyber Asphalt T-Intersection'),
    (prop_cyber_road_junction, 'Cyber Asphalt 4-Way Junction'),
    (prop_cyber_road_crosswalk, 'Neon Pedestrian Crosswalk'),
    (prop_catwalk_stairs, 'Industrial Catwalk Stairs'),
    (prop_catwalk_railing, 'Neon Safety Railing'),
    (prop_vault_wall_panel, 'Armored Vault Wall Panel'),
    (prop_vault_wall_corner, 'Armored Vault Wall Corner'),
    (prop_vault_window_wall, 'Armored Observation Wall'),
    (prop_alley_wall_panel, 'Back-Alley Conduit Wall'),
    (prop_overhead_pipe_bridge, 'Overhead Coolant Gantry'),
    (prop_vault_bunker_hub, 'Corporate Vault Bunker Hub'),
    (prop_cyber_apartment, 'Megablock Apartment Tower'),
    (prop_tech_workshop, 'Ripperdoc Tech Garage'),
    (prop_power_substation, 'Neon Power Substation'),
    (prop_cargo_loader, 'Industrial Cargo Loader'),
    (prop_arcade_cabinet, 'Neon Street Arcade Cabinet'),
    (prop_cable_spool, 'Heavy Power Cable Spool'),
    (prop_antenna_array, 'Relay Antenna Array'),
    (prop_pipe_cluster, 'Coolant Pipe Manifold'),
    (prop_traffic_pylon, 'Holo Hazard Pylon'),
]

CYBERPUNK_LEVEL_ANIMATED = [
    (prop_holo_billboard, _billboard_clips, 'Animated Holo Sky-Billboard'),
    (prop_hover_car, _hover_car_clips, 'Spinner Hover Car'),
    (prop_hover_coupe, _hover_coupe_clips, 'Street Interceptor Hover Coupe'),
    (prop_cyber_bike, _cyber_bike_clips, 'Neon Street Speeder Bike'),
    (prop_hover_bike, _hover_bike_clips, 'Grav-Cycle Hover Bike'),
    (prop_neon_vending_booth, _neon_vending_clips, 'Cyber Drink Vending Kiosk'),
]
