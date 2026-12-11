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


def _add_bucket_seat(part, x, y_floor, z_center, cushion_top=0.55):
    """Sculpted cyberpunk bucket seat with pedestal riser, bolsters, reclined backrest & headrest."""
    # Pedestal riser + seat base cushion aligned to UAL1 Driving_Loop seated buttocks (seat_y + 0.52m)
    c_mid = cushion_top - 0.05
    riser_h = max(0.08, (c_mid - 0.05) - y_floor)
    part.box(V(x, y_floor + riser_h * 0.5, z_center + 0.02), (0.34, riser_h, 0.36), 'metal', bevel=0.015, ao=-0.10)
    part.box(V(x, c_mid, z_center + 0.04), (0.48, 0.10, 0.50), 'secondary', bevel=0.02, ao=-0.04)
    for sx in (-1, 1):
        part.box(V(x + sx * 0.22, c_mid + 0.07, z_center + 0.02), (0.07, 0.11, 0.46), 'secondary', bevel=0.015, ao=0.02)
    # Contoured reclined backrest + accent stitch strip + headrest
    with part.placed(Matrix.Translation(V(x, cushion_top + 0.28, z_center - 0.22)) @ Matrix.Rotation(math.radians(-16.0), 4, 'X')):
        part.box(V(0, 0, 0), (0.46, 0.52, 0.10), 'secondary', bevel=0.02, ao=0.0)
        part.box(V(0, 0.02, 0.052), (0.28, 0.36, 0.02), 'accent', ao=0.04)
        for sx in (-1, 1):
            part.box(V(sx * 0.21, -0.02, 0.03), (0.07, 0.44, 0.09), 'secondary', bevel=0.015, ao=0.02)
        part.box(V(0, 0.34, 0.01), (0.24, 0.16, 0.09), 'secondary', bevel=0.02, ao=0.04)


def _add_hover_thruster_pod(part, side, z_pos):
    """Armored corner grav-thruster nacelle with glowing cyan underside emitter."""
    part.box(V(side * 0.84, 0.26, z_pos), (0.34, 0.22, 0.68), 'metal', bevel=0.035, corner=0.05, ao=-0.04)
    part.box(V(side * 0.88, 0.28, z_pos), (0.14, 0.12, 0.52), 'secondary', bevel=0.02, ao=0.02)
    part.box(V(side * 0.84, 0.14, z_pos), (0.26, 0.04, 0.54), 'eye', ao=0.28)


def prop_hover_car(part):
    """Drivable 2-seat Spinner Hover Car with hinged gull-wing doors, full cabin, steering yoke & mount sockets."""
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
            'door_l': [0.54, 1.46, -0.02],
            'door_r': [-0.54, 1.46, -0.02],
            'steering': [0.38, 0.96, 0.40],
            'thruster_fl': [0.84, 0.26, 1.24],
            'thruster_fr': [-0.84, 0.26, 1.24],
            'thruster_rl': [0.84, 0.26, -1.24],
            'thruster_rr': [-0.84, 0.26, -1.24],
            # Root anchors aligned directly with UAL1 Driving_Loop (buttocks y+0.52 = 0.56m on 0.55m cushion, feet y+0.15 = 0.19m on floor pan)
            'seat_driver': [0.38, 0.04, 0.28],
            'seat_passenger': [-0.38, 0.04, 0.28],
            'entry_l': [1.38, 0.0, -0.04],
            'entry_r': [-1.38, 0.0, -0.04],
        },
    )
    with part.skinned(pk.rigid(body=1.0)):
        # Recessed armored floor pan & underbelly skid rails
        part.box(V(0.0, 0.16, 0.0), (1.76, 0.08, 3.88), 'secondary', bevel=0.03, corner=0.14, ao=-0.16)
        for side in (-1, 1):
            # Low door sills (kept low so open gull-wing doorway is unobstructed for entry)
            part.box(V(side * 0.86, 0.26, -0.02), (0.14, 0.16, 1.72), 'metal', bevel=0.02, ao=-0.06)
            # Front & rear sculpted fender arches
            part.box(V(side * 0.80, 0.54, 1.26), (0.30, 0.42, 1.06), 'primary', bevel=0.04, corner=0.08, ao=0.02)
            part.box(V(side * 0.80, 0.58, -1.28), (0.30, 0.48, 1.08), 'primary', bevel=0.04, corner=0.08, ao=0.02)
        # Beveled nose / hood with recessed light-blade headlamps & chin splitter
        part.box(V(0.0, 0.54, 1.38), (1.72, 0.36, 1.04), 'primary', bevel=0.05, corner=0.12, ao=0.04)
        part.box(V(0.0, 0.34, 1.92), (1.68, 0.10, 0.24), 'metal', bevel=0.02, ao=-0.04)
        part.box(V(0.0, 0.56, 1.90), (1.46, 0.08, 0.06), 'eye', ao=0.28)
        part.box(V(0.0, 0.72, 1.22), (1.28, 0.06, 0.72), 'secondary', bevel=0.02, ao=0.04)
        # Rear engine deck, cooling louvres, glowing tail bar & rear diffuser
        part.box(V(0.0, 0.64, -1.44), (1.74, 0.46, 0.96), 'primary', bevel=0.05, corner=0.12, ao=0.0)
        for kz in (-1.18, -1.42, -1.66):
            part.box(V(0.0, 0.88, kz), (1.16, 0.05, 0.14), 'metal', bevel=0.01, ao=-0.04)
        part.box(V(0.0, 0.64, -1.93), (1.50, 0.09, 0.06), 'accent', ao=0.24)
        part.box(V(0.0, 0.34, -1.90), (1.44, 0.14, 0.16), 'metal', bevel=0.02, ao=-0.08)

        # Openable cabin structure: front firewall, wraparound dash, center console, twin usable seats
        part.box(V(0.0, 0.64, 0.78), (1.58, 0.46, 0.22), 'secondary', bevel=0.02, ao=-0.04)
        part.box(V(0.0, 0.84, 0.66), (1.52, 0.12, 0.34), 'secondary', bevel=0.02, ao=0.02)
        part.box(V(0.0, 0.88, 0.54), (1.24, 0.08, 0.04), 'eye', ao=0.24)
        # Center console tunnel with glowing holo pad
        part.box(V(0.0, 0.44, 0.04), (0.24, 0.38, 1.38), 'secondary', bevel=0.02, ao=-0.04)
        part.box(V(0.0, 0.64, 0.24), (0.16, 0.03, 0.32), 'eye', ao=0.22)
        # Rear bulkhead behind seats
        part.box(V(0.0, 0.68, -0.84), (1.56, 0.68, 0.14), 'secondary', bevel=0.02, ao=-0.06)
        # Driver (+X left) and Passenger (-X right) usable bucket seats (cushion top 0.55m matches Driving_Loop hips)
        _add_bucket_seat(part, 0.38, 0.20, -0.10, cushion_top=0.55)
        _add_bucket_seat(part, -0.38, 0.20, -0.10, cushion_top=0.55)

        # Angled windshield + A-pillars + central gull-wing roof spine + rear C-pillars
        for side in (-1, 1):
            part.prism(V(side * 0.78, 0.86, 0.82), V(side * 0.56, 1.46, 0.46), 0.045, 0.04, 6, 'secondary')
            part.prism(V(side * 0.78, 0.88, -0.94), V(side * 0.56, 1.46, -0.58), 0.055, 0.045, 6, 'primary')
        with part.placed(Matrix.Translation(V(0.0, 1.16, 0.64)) @ Matrix.Rotation(math.radians(-36.0), 4, 'X')):
            part.box(V(0.0, 0.0, 0.0), (1.26, 0.68, 0.04), 'eye', ao=0.18)
        with part.placed(Matrix.Translation(V(0.0, 1.18, -0.76)) @ Matrix.Rotation(math.radians(34.0), 4, 'X')):
            part.box(V(0.0, 0.0, 0.0), (1.22, 0.64, 0.05), 'eye', ao=0.14)
        # Central structural roof spine (gull-wing doors hinge off its left/right edges!)
        part.box(V(0.0, 1.48, -0.06), (1.06, 0.08, 1.12), 'secondary', bevel=0.02, corner=0.08, ao=0.06)
        part.box(V(0.0, 1.53, -0.06), (0.30, 0.04, 0.92), 'accent', ao=0.16)

    # Articulated steering yoke
    with part.skinned(pk.rigid(steering=1.0)):
        part.prism(V(0.38, 0.86, 0.56), V(0.38, 0.94, 0.42), 0.03, 0.025, 6, 'metal')
        part.box(V(0.38, 0.94, 0.41), (0.30, 0.05, 0.04), 'metal', bevel=0.01)
        for sx in (-0.14, 0.14):
            part.box(V(0.38 + sx, 0.96, 0.40), (0.04, 0.14, 0.04), 'accent', bevel=0.01, ao=0.06)

    # Hinged Gull-Wing Doors (door_l at +X, door_r at -X)
    for bname, side in (('door_l', 1.0), ('door_r', -1.0)):
        with part.skinned(pk.rigid(**{bname: 1.0})):
            # Upper roof-wing panel + angled tinted side window + sculpted lower door body
            part.box(V(side * 0.66, 1.44, -0.02), (0.26, 0.06, 1.14), 'secondary', bevel=0.015, ao=0.04)
            with part.placed(Matrix.Translation(V(side * 0.80, 1.14, -0.02)) @ Matrix.Rotation(math.radians(side * 18.0), 4, 'Z')):
                part.box(V(0.0, 0.0, 0.0), (0.04, 0.56, 1.16), 'eye', ao=0.20)
            part.box(V(side * 0.88, 0.62, -0.02), (0.10, 0.52, 1.48), 'primary', bevel=0.025, corner=0.05, ao=0.02)
            part.box(V(side * 0.93, 0.62, -0.02), (0.03, 0.07, 1.32), 'accent', ao=0.14)
            # Side mirror fin & exterior door handle
            part.box(V(side * 0.97, 0.86, 0.54), (0.12, 0.06, 0.16), 'metal', bevel=0.01, ao=0.04)
            part.box(V(side * 0.94, 0.74, -0.44), (0.04, 0.04, 0.16), 'metal', ao=0.08)

    # 4 Vectored Hover Thrusters
    for bname, side, z_pos in (
        ('thruster_fl', 1.0, 1.24), ('thruster_fr', -1.0, 1.24),
        ('thruster_rl', 1.0, -1.24), ('thruster_rr', -1.0, -1.24),
    ):
        with part.skinned(pk.rigid(**{bname: 1.0})):
            _add_hover_thruster_pod(part, side, z_pos)

    return contract


def _hover_car_clips(contract):
    from build_props import sample_prop_clip
    open_rad = math.radians(72.0)

    def _gull_pose(l_k, r_k, bob=0.0, pitch=0.0, roll=0.0, steer=0.0, thrust_pitch=0.0):
        pose = {
            'body': {'pos': (0.0, bob, 0.0), 'rot': (pitch, 0.0, roll)},
            'door_l': {'rot': (0.0, 0.0, open_rad * l_k)},
            'door_r': {'rot': (0.0, 0.0, -open_rad * r_k)},
            'steering': {'rot': (0.0, 0.0, steer)},
        }
        for t in ('thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr'):
            pose[t] = {'rot': (thrust_pitch, 0.0, 0.0)}
        return pose

    return [
        sample_prop_clip(contract, 'Hover', 2.0, 16, lambda u, _t: _gull_pose(
            0.0, 0.0, bob=0.065 * math.sin(u * math.tau), thrust_pitch=math.radians(4.0 * math.sin(u * math.tau)),
        )),
        sample_prop_clip(contract, 'Drive', 1.6, 16, lambda u, _t: _gull_pose(
            0.0, 0.0,
            bob=0.04 * math.sin(u * math.tau * 2.0),
            pitch=math.radians(3.5),
            roll=math.radians(3.0 * math.sin(u * math.tau)),
            steer=math.radians(16.0 * math.sin(u * math.tau)),
            thrust_pitch=math.radians(-24.0),
        )),
        sample_prop_clip(contract, 'Boost', 1.2, 16, lambda u, _t: _gull_pose(
            0.0, 0.0,
            bob=0.025 * math.sin(u * math.tau * 3.0),
            pitch=math.radians(6.5),
            thrust_pitch=math.radians(-42.0),
        )),
        sample_prop_clip(contract, 'Opening', 0.85, 24, lambda u, _t: _gull_pose(_smooth_ease(u), _smooth_ease(u), bob=0.02)),
        sample_prop_clip(contract, 'Open', 2.0, 16, lambda u, _t: _gull_pose(1.0, 1.0, bob=0.045 * math.sin(u * math.tau))),
        sample_prop_clip(contract, 'Close', 0.80, 24, lambda u, _t: _gull_pose(1.0 - _smooth_ease(u), 1.0 - _smooth_ease(u), bob=0.02)),
        sample_prop_clip(contract, 'Door_L_Opening', 0.80, 24, lambda u, _t: _gull_pose(_smooth_ease(u), 0.0, bob=0.02)),
        sample_prop_clip(contract, 'Door_L_Open', 2.0, 16, lambda u, _t: _gull_pose(1.0, 0.0, bob=0.045 * math.sin(u * math.tau))),
        sample_prop_clip(contract, 'Door_R_Opening', 0.80, 24, lambda u, _t: _gull_pose(0.0, _smooth_ease(u), bob=0.02)),
        sample_prop_clip(contract, 'Door_R_Open', 2.0, 16, lambda u, _t: _gull_pose(0.0, 1.0, bob=0.045 * math.sin(u * math.tau))),
    ]


def prop_hover_coupe(part):
    """Drivable 2-seat Street Interceptor Hover Coupe with scissor butterfly doors, afterburners & mount sockets."""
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
            'door_l': [0.88, 0.72, 0.64],
            'door_r': [-0.88, 0.72, 0.64],
            'steering': [0.38, 0.92, 0.42],
            'thruster_fl': [0.88, 0.22, 1.34],
            'thruster_fr': [-0.88, 0.22, 1.34],
            'thruster_rl': [0.88, 0.22, -1.34],
            'thruster_rr': [-0.88, 0.22, -1.34],
            # Root anchors aligned directly with UAL1 Driving_Loop (buttocks y+0.52 = 0.52m on 0.51m cushion)
            'seat_driver': [0.38, 0.0, 0.30],
            'seat_passenger': [-0.38, 0.0, 0.30],
            'entry_l': [1.44, 0.0, -0.02],
            'entry_r': [-1.44, 0.0, -0.02],
        },
    )
    with part.skinned(pk.rigid(body=1.0)):
        # Low-slung wedge underbody & side aero skirts
        part.box(V(0.0, 0.14, 0.0), (1.84, 0.08, 4.10), 'secondary', bevel=0.03, corner=0.14, ao=-0.16)
        for side in (-1, 1):
            part.box(V(side * 0.90, 0.22, -0.02), (0.14, 0.12, 1.72), 'metal', bevel=0.015, ao=-0.06)
            part.box(V(side * 0.84, 0.48, 1.34), (0.30, 0.38, 1.12), 'primary', bevel=0.04, corner=0.08, ao=0.02)
            part.box(V(side * 0.84, 0.54, -1.34), (0.34, 0.44, 1.16), 'primary', bevel=0.04, corner=0.08, ao=0.02)
        # Razor wedge nose with recessed twin neon fangs & chin blade
        part.box(V(0.0, 0.46, 1.48), (1.76, 0.30, 1.14), 'primary', bevel=0.05, corner=0.14, taper=0.86, ao=0.04)
        part.box(V(0.0, 0.28, 2.06), (1.76, 0.08, 0.22), 'metal', bevel=0.02, ao=-0.04)
        for sx in (-0.56, 0.56):
            part.box(V(sx, 0.48, 2.04), (0.42, 0.07, 0.06), 'eye', ao=0.28)
        # Fastback rear deck, twin turbo afterburners & floating rear spoiler wing
        part.box(V(0.0, 0.58, -1.48), (1.82, 0.40, 1.06), 'primary', bevel=0.05, corner=0.10, ao=0.0)
        for sx in (-0.42, 0.42):
            with part.placed(Matrix.Translation(V(sx, 0.48, -2.02)) @ Matrix.Rotation(math.pi / 2.0, 4, 'X')):
                part.lathe([(0.16, -0.10), (0.18, 0.10)], 8, 'metal', cap_start=True, cap_end=True, ao=-0.04)
                part.lathe([(0.11, -0.11), (0.11, 0.06)], 8, 'eye', cap_start=True, cap_end=True, ao=0.30)
        for sx in (-0.64, 0.64):
            part.box(V(sx, 0.90, -1.78), (0.07, 0.28, 0.22), 'metal', bevel=0.01)
        part.box(V(0.0, 1.04, -1.84), (1.84, 0.06, 0.30), 'accent', bevel=0.015, ao=0.14)
        part.box(V(0.0, 0.64, -2.01), (1.58, 0.07, 0.05), 'accent', ao=0.26)

        # Open cockpit: wraparound dash, center console, rear bulkhead, twin racing seats
        part.box(V(0.0, 0.60, 0.80), (1.62, 0.42, 0.22), 'secondary', bevel=0.02, ao=-0.04)
        part.box(V(0.0, 0.80, 0.66), (1.56, 0.10, 0.32), 'secondary', bevel=0.02, ao=0.02)
        part.box(V(0.0, 0.85, 0.54), (1.28, 0.07, 0.04), 'eye', ao=0.26)
        part.box(V(0.0, 0.40, 0.04), (0.24, 0.34, 1.40), 'secondary', bevel=0.02, ao=-0.04)
        part.box(V(0.0, 0.58, 0.24), (0.14, 0.03, 0.34), 'eye', ao=0.24)
        part.box(V(0.0, 0.64, -0.86), (1.60, 0.62, 0.14), 'secondary', bevel=0.02, ao=-0.06)
        _add_bucket_seat(part, 0.38, 0.18, -0.08, cushion_top=0.51)
        _add_bucket_seat(part, -0.38, 0.18, -0.08, cushion_top=0.51)

        # Sleek swept windshield + targa roll-bar arch (open roof-edge sides for scissor doors!)
        for side in (-1, 1):
            part.prism(V(side * 0.82, 0.80, 0.86), V(side * 0.62, 1.34, 0.34), 0.045, 0.04, 6, 'secondary')
            part.prism(V(side * 0.82, 0.82, -1.02), V(side * 0.62, 1.34, -0.58), 0.055, 0.045, 6, 'primary')
        with part.placed(Matrix.Translation(V(0.0, 1.07, 0.60)) @ Matrix.Rotation(math.radians(-46.0), 4, 'X')):
            part.box(V(0.0, 0.0, 0.0), (1.30, 0.76, 0.04), 'eye', ao=0.18)
        part.box(V(0.0, 1.35, -0.14), (1.24, 0.07, 0.98), 'secondary', bevel=0.02, corner=0.08, ao=0.06)
        part.box(V(0.0, 1.39, -0.46), (1.10, 0.04, 0.14), 'accent', ao=0.16)

    with part.skinned(pk.rigid(steering=1.0)):
        part.prism(V(0.38, 0.82, 0.56), V(0.38, 0.90, 0.44), 0.028, 0.024, 6, 'metal')
        part.box(V(0.38, 0.90, 0.43), (0.30, 0.045, 0.04), 'metal', bevel=0.01)
        for sx in (-0.14, 0.14):
            part.box(V(0.38 + sx, 0.92, 0.42), (0.04, 0.13, 0.04), 'accent', bevel=0.01, ao=0.08)

    # Scissor / Butterfly Doors (forward-hinged at A-pillar [±0.88, 0.72, 0.64])
    for bname, side in (('door_l', 1.0), ('door_r', -1.0)):
        with part.skinned(pk.rigid(**{bname: 1.0})):
            part.box(V(side * 0.91, 0.56, -0.04), (0.10, 0.48, 1.44), 'primary', bevel=0.025, corner=0.05, ao=0.02)
            part.box(V(side * 0.96, 0.58, -0.06), (0.03, 0.07, 1.28), 'accent', ao=0.16)
            with part.placed(Matrix.Translation(V(side * 0.81, 1.04, -0.06)) @ Matrix.Rotation(math.radians(side * 22.0), 4, 'Z')):
                part.box(V(0.0, 0.0, 0.0), (0.04, 0.48, 1.06), 'eye', ao=0.20)
            part.box(V(side * 0.98, 0.80, 0.52), (0.12, 0.05, 0.14), 'metal', bevel=0.01)

    for bname, side, z_pos in (
        ('thruster_fl', 1.0, 1.34), ('thruster_fr', -1.0, 1.34),
        ('thruster_rl', 1.0, -1.34), ('thruster_rr', -1.0, -1.34),
    ):
        with part.skinned(pk.rigid(**{bname: 1.0})):
            _add_hover_thruster_pod(part, side, z_pos)

    return contract


def _hover_coupe_clips(contract):
    from build_props import sample_prop_clip
    lift_rx = math.radians(56.0)
    splay_ry = math.radians(22.0)

    def _scissor_pose(l_k, r_k, bob=0.0, pitch=0.0, roll=0.0, steer=0.0, thrust_pitch=0.0):
        pose = {
            'body': {'pos': (0.0, bob, 0.0), 'rot': (pitch, 0.0, roll)},
            'door_l': {'rot': (lift_rx * l_k, -splay_ry * l_k, 0.0)},
            'door_r': {'rot': (lift_rx * r_k, splay_ry * r_k, 0.0)},
            'steering': {'rot': (0.0, 0.0, steer)},
        }
        for t in ('thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr'):
            pose[t] = {'rot': (thrust_pitch, 0.0, 0.0)}
        return pose

    return [
        sample_prop_clip(contract, 'Hover', 2.0, 16, lambda u, _t: _scissor_pose(
            0.0, 0.0, bob=0.06 * math.sin(u * math.tau), thrust_pitch=math.radians(4.0 * math.sin(u * math.tau)),
        )),
        sample_prop_clip(contract, 'Drive', 1.6, 16, lambda u, _t: _scissor_pose(
            0.0, 0.0,
            bob=0.035 * math.sin(u * math.tau * 2.0),
            pitch=math.radians(4.0),
            roll=math.radians(3.5 * math.sin(u * math.tau)),
            steer=math.radians(18.0 * math.sin(u * math.tau)),
            thrust_pitch=math.radians(-26.0),
        )),
        sample_prop_clip(contract, 'Boost', 1.2, 16, lambda u, _t: _scissor_pose(
            0.0, 0.0,
            bob=0.02 * math.sin(u * math.tau * 3.0),
            pitch=math.radians(7.0),
            thrust_pitch=math.radians(-45.0),
        )),
        sample_prop_clip(contract, 'Opening', 0.85, 24, lambda u, _t: _scissor_pose(_smooth_ease(u), _smooth_ease(u), bob=0.02)),
        sample_prop_clip(contract, 'Open', 2.0, 16, lambda u, _t: _scissor_pose(1.0, 1.0, bob=0.04 * math.sin(u * math.tau))),
        sample_prop_clip(contract, 'Close', 0.80, 24, lambda u, _t: _scissor_pose(1.0 - _smooth_ease(u), 1.0 - _smooth_ease(u), bob=0.02)),
        sample_prop_clip(contract, 'Door_L_Opening', 0.80, 24, lambda u, _t: _scissor_pose(_smooth_ease(u), 0.0, bob=0.02)),
        sample_prop_clip(contract, 'Door_L_Open', 2.0, 16, lambda u, _t: _scissor_pose(1.0, 0.0, bob=0.04 * math.sin(u * math.tau))),
        sample_prop_clip(contract, 'Door_R_Opening', 0.80, 24, lambda u, _t: _scissor_pose(0.0, _smooth_ease(u), bob=0.02)),
        sample_prop_clip(contract, 'Door_R_Open', 2.0, 16, lambda u, _t: _scissor_pose(0.0, 1.0, bob=0.04 * math.sin(u * math.tau))),
    ]


def prop_cyber_bike(part):
    """Drivable Neon Street Speeder Bike with steering fork, spinning hubless wheels, kickstand & seat socket."""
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
            'fork': [0.0, 0.84, 0.52],
            'wheel_front': [0.0, 0.32, 0.78],
            'wheel_rear': [0.0, 0.34, -0.74],
            'kickstand': [0.18, 0.24, -0.06],
            # Aligned with UAL1 Bike_Ride_Loop (pelvis y=0.725, z=-0.24; hands y=0.99, z=+0.36; feet y=0.28)
            'seat_driver': [0.0, 0.02, 0.0],
            'entry_l': [0.84, 0.0, -0.14],
        },
    )
    with part.skinned(pk.rigid(body=1.0)):
        # Sculpted monocoque spine, fuel cell fairing & glowing power core
        part.box(V(0.0, 0.48, -0.06), (0.34, 0.32, 1.18), 'primary', bevel=0.04, corner=0.06, ao=-0.04)
        part.box(V(0.0, 0.72, 0.22), (0.40, 0.24, 0.56), 'primary', bevel=0.04, corner=0.08, taper=0.84, ao=0.04)
        for side in (-1, 1):
            part.box(V(side * 0.20, 0.54, 0.14), (0.08, 0.22, 0.62), 'accent', bevel=0.02, ao=0.08)
            # Twin rear swingarm struts + twin exhaust cannons
            part.prism(V(side * 0.15, 0.40, -0.34), V(side * 0.16, 0.34, -0.74), 0.035, 0.03, 6, 'metal')
            part.prism(V(side * 0.18, 0.42, -0.32), V(side * 0.20, 0.52, -0.84), 0.045, 0.04, 6, 'metal')
            # Rider footpegs aligned to Bike_Ride_Loop (x=±0.26, y=0.28, z=-0.18)
            part.box(V(side * 0.24, 0.28, -0.18), (0.14, 0.04, 0.08), 'metal', bevel=0.01)
        # Sculpted saddle seat + tail cowl + neon tail bar
        part.box(V(0.0, 0.68, -0.28), (0.30, 0.12, 0.54), 'secondary', bevel=0.025, ao=-0.02)
        part.box(V(0.0, 0.78, -0.68), (0.32, 0.16, 0.42), 'primary', bevel=0.03, taper=0.78, ao=0.04)
        part.box(V(0.0, 0.78, -0.90), (0.24, 0.06, 0.04), 'accent', ao=0.24)

    # Articulated steering fork, handlebars & aero nose cowl
    with part.skinned(pk.rigid(fork=1.0)):
        for side in (-1, 1):
            part.prism(V(side * 0.14, 0.86, 0.50), V(side * 0.14, 0.32, 0.78), 0.035, 0.028, 6, 'metal')
        part.box(V(0.0, 0.82, 0.62), (0.38, 0.30, 0.36), 'primary', bevel=0.04, taper=0.76, ao=0.04)
        part.box(V(0.0, 0.80, 0.80), (0.28, 0.08, 0.05), 'eye', ao=0.28)
        part.box(V(0.0, 0.96, 0.50), (0.24, 0.08, 0.12), 'eye', ao=0.20)
        # Wide swept handlebars aligned to Bike_Ride_Loop hands (x=±0.33, y=0.99, z=0.36)
        part.box(V(0.0, 0.98, 0.42), (0.70, 0.05, 0.06), 'metal', bevel=0.01)
        for side in (-1, 1):
            part.box(V(side * 0.34, 0.98, 0.37), (0.14, 0.055, 0.055), 'secondary', bevel=0.01)

    # Spinning hubless neon wheels (front + rear)
    for bname, z_pos, rad, half_w in (('wheel_front', 0.78, 0.32, 0.10), ('wheel_rear', -0.74, 0.34, 0.13)):
        with part.skinned(pk.rigid(**{bname: 1.0})):
            with part.placed(Matrix.Translation(V(0.0, rad, z_pos)) @ Matrix.Rotation(math.pi / 2.0, 4, 'Z')):
                part.lathe([(rad, -half_w), (rad, half_w)], 12, 'secondary', cap_start=True, cap_end=True, ao=-0.06)
                part.lathe([(rad * 0.68, -(half_w + 0.01)), (rad * 0.68, half_w + 0.01)], 10, 'eye', cap_start=True, cap_end=True, ao=0.26)
                part.lathe([(rad * 0.42, -(half_w + 0.015)), (rad * 0.42, half_w + 0.015)], 8, 'metal', cap_start=True, cap_end=True, ao=-0.04)

    # Folding kickstand
    with part.skinned(pk.rigid(kickstand=1.0)):
        part.prism(V(0.18, 0.24, -0.06), V(0.32, 0.02, -0.14), 0.022, 0.018, 5, 'metal')

    return contract


def _cyber_bike_clips(contract):
    from build_props import sample_prop_clip
    # Positive +X swings the rearward-angled kickstand BACKWARD and UPWARD (y_tip ~0.27m); -Z tucks it inward
    stand_up = (math.radians(78.0), 0.0, math.radians(-18.0))

    return [
        sample_prop_clip(contract, 'Idle', 2.0, 16, lambda u, _t: {
            'body': {'pos': (0.0, 0.006 * math.sin(u * math.tau * 3.0), 0.0), 'rot': (0.0, 0.0, math.radians(-6.0))},
            'fork': {'rot': (0.0, math.radians(14.0), 0.0)},
            'kickstand': {'rot': (0.0, 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Drive', 1.2, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.014 * math.sin(u * math.tau * 2.0), 0.0), 'rot': (math.radians(2.0), 0.0, math.radians(2.5 * math.sin(u * math.tau)))},
            'fork': {'rot': (0.0, math.radians(4.0 * math.sin(u * math.tau)), 0.0)},
            'wheel_front': {'rot': (u * math.tau * 2.0, 0.0, 0.0)},
            'wheel_rear': {'rot': (u * math.tau * 2.0, 0.0, 0.0)},
            'kickstand': {'rot': stand_up},
        }),
        sample_prop_clip(contract, 'Lean_L', 1.4, 24, lambda u, _t: {
            'body': {'rot': (math.radians(2.0), 0.0, math.radians(18.0 + 3.0 * math.sin(u * math.tau)))},
            'fork': {'rot': (0.0, math.radians(10.0), 0.0)},
            'wheel_front': {'rot': (u * math.tau * 2.0, 0.0, 0.0)},
            'wheel_rear': {'rot': (u * math.tau * 2.0, 0.0, 0.0)},
            'kickstand': {'rot': stand_up},
        }),
        sample_prop_clip(contract, 'Lean_R', 1.4, 24, lambda u, _t: {
            'body': {'rot': (math.radians(2.0), 0.0, math.radians(-18.0 - 3.0 * math.sin(u * math.tau)))},
            'fork': {'rot': (0.0, math.radians(-10.0), 0.0)},
            'wheel_front': {'rot': (u * math.tau * 2.0, 0.0, 0.0)},
            'wheel_rear': {'rot': (u * math.tau * 2.0, 0.0, 0.0)},
            'kickstand': {'rot': stand_up},
        }),
        sample_prop_clip(contract, 'Boost', 1.0, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.04 + 0.02 * math.sin(u * math.tau * 3.0), 0.0), 'rot': (math.radians(-8.5), 0.0, 0.0)},
            'wheel_front': {'rot': (u * math.tau * 3.0, 0.0, 0.0)},
            'wheel_rear': {'rot': (u * math.tau * 3.0, 0.0, 0.0)},
            'kickstand': {'rot': stand_up},
        }),
    ]


def prop_hover_bike(part):
    """Drivable Grav-Cycle Hover Bike with twin vectored grav-thrusters, swept yoke, 2 seats & mount sockets."""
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
            'handlebars': [0.0, 0.96, 0.40],
            'thruster_f': [0.0, 0.24, 0.72],
            'thruster_r': [0.0, 0.28, -0.74],
            'seat_driver': [0.0, 0.04, 0.0],
            'seat_passenger': [0.0, 0.12, -0.48],
            'entry_l': [0.86, 0.0, -0.10],
        },
    )
    with part.skinned(pk.rigid(body=1.0)):
        # Sleek twin-boom forward nose + sculpted grav fuselage
        part.box(V(0.0, 0.54, 0.02), (0.44, 0.34, 1.56), 'primary', bevel=0.05, corner=0.08, ao=0.0)
        for side in (-1, 1):
            part.box(V(side * 0.28, 0.50, 0.78), (0.18, 0.22, 0.74), 'primary', bevel=0.03, corner=0.05, taper=0.82, ao=0.04)
            part.box(V(side * 0.30, 0.50, 1.15), (0.12, 0.08, 0.05), 'eye', ao=0.28)
            part.box(V(side * 0.24, 0.56, -0.10), (0.06, 0.14, 0.96), 'accent', bevel=0.015, ao=0.12)
            # Footrest wings aligned to Bike_Ride_Loop
            part.box(V(side * 0.28, 0.30, -0.16), (0.16, 0.05, 0.24), 'metal', bevel=0.01)
            # Rear tail fins
            part.box(V(side * 0.26, 0.74, -0.84), (0.06, 0.26, 0.44), 'secondary', bevel=0.015, ao=0.02)
        # Two-up sculpted saddle (driver + passenger) + rear grab bar + tail lamp
        part.box(V(0.0, 0.74, -0.16), (0.34, 0.12, 0.52), 'secondary', bevel=0.025, ao=-0.02)
        part.box(V(0.0, 0.82, -0.62), (0.30, 0.10, 0.36), 'secondary', bevel=0.02, ao=0.0)
        part.box(V(0.0, 0.66, -1.04), (0.36, 0.08, 0.05), 'accent', ao=0.26)
        # Glowing cockpit HUD windshield
        with part.placed(Matrix.Translation(V(0.0, 0.90, 0.58)) @ Matrix.Rotation(math.radians(-42.0), 4, 'X')):
            part.box(V(0.0, 0.0, 0.0), (0.40, 0.34, 0.04), 'eye', ao=0.22)

    with part.skinned(pk.rigid(handlebars=1.0)):
        part.box(V(0.0, 0.98, 0.40), (0.72, 0.05, 0.07), 'metal', bevel=0.01)
        for side in (-1, 1):
            part.box(V(side * 0.34, 0.98, 0.36), (0.14, 0.055, 0.055), 'accent', bevel=0.01)

    with part.skinned(pk.rigid(thruster_f=1.0)):
        part.box(V(0.0, 0.26, 0.72), (0.58, 0.14, 0.48), 'metal', bevel=0.025, corner=0.06, ao=-0.04)
        part.box(V(0.0, 0.18, 0.72), (0.46, 0.04, 0.36), 'eye', ao=0.30)

    with part.skinned(pk.rigid(thruster_r=1.0)):
        part.box(V(0.0, 0.30, -0.74), (0.52, 0.22, 0.56), 'metal', bevel=0.03, corner=0.06, ao=-0.04)
        part.box(V(0.0, 0.18, -0.74), (0.40, 0.04, 0.42), 'eye', ao=0.30)
        part.box(V(0.0, 0.36, -1.04), (0.32, 0.12, 0.06), 'eye', ao=0.30)

    return contract


def _hover_bike_clips(contract):
    from build_props import sample_prop_clip
    return [
        sample_prop_clip(contract, 'Hover', 2.0, 16, lambda u, _t: {
            'body': {'pos': (0.0, 0.07 * math.sin(u * math.tau), 0.0)},
            'thruster_f': {'rot': (math.radians(5.0 * math.sin(u * math.tau)), 0.0, 0.0)},
            'thruster_r': {'rot': (math.radians(5.0 * math.sin(u * math.tau)), 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Drive', 1.4, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.04 * math.sin(u * math.tau * 2.0), 0.0), 'rot': (math.radians(4.5), 0.0, math.radians(4.0 * math.sin(u * math.tau)))},
            'handlebars': {'rot': (0.0, math.radians(6.0 * math.sin(u * math.tau)), 0.0)},
            'thruster_f': {'rot': (math.radians(-22.0), 0.0, 0.0)},
            'thruster_r': {'rot': (math.radians(-26.0), 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Lean_L', 1.4, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.04, 0.0), 'rot': (math.radians(4.0), 0.0, math.radians(22.0 + 3.0 * math.sin(u * math.tau)))},
            'handlebars': {'rot': (0.0, math.radians(10.0), 0.0)},
            'thruster_f': {'rot': (math.radians(-20.0), 0.0, 0.0)},
            'thruster_r': {'rot': (math.radians(-24.0), 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Lean_R', 1.4, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.04, 0.0), 'rot': (math.radians(4.0), 0.0, math.radians(-22.0 - 3.0 * math.sin(u * math.tau)))},
            'handlebars': {'rot': (0.0, math.radians(-10.0), 0.0)},
            'thruster_f': {'rot': (math.radians(-20.0), 0.0, 0.0)},
            'thruster_r': {'rot': (math.radians(-24.0), 0.0, 0.0)},
        }),
        sample_prop_clip(contract, 'Boost', 1.0, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.03 * math.sin(u * math.tau * 3.0), 0.0), 'rot': (math.radians(8.5), 0.0, 0.0)},
            'thruster_f': {'rot': (math.radians(-38.0), 0.0, 0.0)},
            'thruster_r': {'rot': (math.radians(-46.0), 0.0, 0.0)},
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
