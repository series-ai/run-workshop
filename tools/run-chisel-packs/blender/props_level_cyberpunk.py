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
import props_environment_cyberpunk_catalog as cat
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


def _plate3(part, a, b, c, thick, role, ao=0.0):
    """A thin triangular plate. The inner face is offset by `thick` along -normal."""
    a, b, c = V(*a), V(*b), V(*c)
    n = (b - a).cross(c - a).normalized() * thick
    part.loft([[a, b, c], [a - n, b - n, c - n]], role, cap_start=True, cap_end=True, ao=ao)


def _add_repulsor_pod(part, x, z_pos, r=0.24, h=0.24, scale_z=1.0):
    """Round repulsor pod with welded glowing eye band and downward emitter disc grounded at y = 0.000."""
    part.lathe([(r * 0.80, 0.0), (r, 0.06), (r * 0.74, h)], 8, 'metal', center=(x, 0, z_pos), scale_z=scale_z,
               cap_start=False, cap_end=True, ao=-0.04)
    part.lathe([(r * 0.85, 0.06), (r * 1.012, 0.065), (r * 0.985, 0.105), (r * 0.82, 0.105)], 8, 'eye',
               center=(x, 0, z_pos), scale_z=scale_z, ao=0.26)
    cat.Face(part, (x, 0.0, z_pos), X, (0, 0, 1)).disc(0, 0, r * 0.80, 'eye', 8, lift=0, squash=scale_z)


def _car_cabin(part, w=1.60):
    """Interior fit shared by both drivable hover cars: floor pan, firewall, dash, tunnel, sills, and twin seats."""
    part.box(V(0.0, 0.055, 0.02), (1.84, 0.07, 2.06), 'secondary', ao=-0.16)
    part.box(V(0.0, 0.56, 0.86), (w, 0.48, 0.20), 'secondary', ao=-0.04)
    part.box(V(0.0, 0.82, 0.74), (w - 0.06, 0.10, 0.30), 'secondary', bevel=0.02, ao=0.02)
    part.box(V(0.0, 0.87, 0.62), (w - 0.32, 0.07, 0.04), 'eye', ao=0.26)
    part.box(V(0.0, 0.34, 0.06), (0.20, 0.38, 1.32), 'secondary', ao=-0.04)
    part.box(V(0.0, 0.54, 0.26), (0.14, 0.03, 0.32), 'eye', ao=0.24)
    _add_bucket_seat(part, 0.38, 0.09, -0.06, cushion_top=0.575)
    _add_bucket_seat(part, -0.38, 0.09, -0.06, cushion_top=0.575)
    for s in (-1, 1):
        part.box(V(s * 0.875, 0.14, 0.02), (0.14, 0.10, 1.92), 'metal', ao=-0.06)
        part.box(V(s * 0.905, 0.04, 0.02), (0.05, 0.04, 1.70), 'eye', ao=0.28)


def _car_steering(part):
    part.prism(V(0.38, 0.86, 0.64), V(0.38, 1.00, 0.39), 0.028, 0.024, 6, 'metal')
    part.box(V(0.38, 1.00, 0.38), (0.30, 0.045, 0.038), 'metal')
    for sx in (-0.14, 0.14):
        part.box(V(0.38 + sx, 1.02, 0.37), (0.04, 0.13, 0.038), 'accent', ao=0.08)


CAR_JOINTS = [
    'body', 'door_l', 'door_r', 'steering',
    'thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr',
    'seat_driver', 'seat_passenger', 'entry_l', 'entry_r',
]


def _car_contract(door, pod_x, pod_z):
    parents = {j: 'body' for j in CAR_JOINTS}
    parents['body'] = None
    return make_contract(CAR_JOINTS, parents, {
        'body': [0.0, 0.50, 0.0],
        'door_l': [door[0], door[1], door[2]], 'door_r': [-door[0], door[1], door[2]],
        'steering': [0.38, 1.01, 0.37],
        'thruster_fl': [pod_x, 0.12, pod_z], 'thruster_fr': [-pod_x, 0.12, pod_z],
        'thruster_rl': [pod_x, 0.12, -pod_z], 'thruster_rr': [-pod_x, 0.12, -pod_z],
        'seat_driver': [0.38, 0.11, 0.28], 'seat_passenger': [-0.38, 0.11, 0.28],
        'entry_l': [1.54, 0.0, 0.02], 'entry_r': [-1.54, 0.0, 0.02],
    })


def _car_pods(part, pod_x, pod_z):
    for name, s, z in (
        ('thruster_fl', 1, pod_z), ('thruster_fr', -1, pod_z),
        ('thruster_rl', 1, -pod_z), ('thruster_rr', -1, -pod_z),
    ):
        with part.skinned(pk.rigid(**{name: 1.0})):
            _add_repulsor_pod(part, s * pod_x, z, r=0.27)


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


def _wheel(part, z_pos, rad, half_w):
    _add_open_spoke_wheel(part, z_pos, rad, half_w)
    # Axle stubs that reach the fork legs and the swingarm.
    with part.placed(Matrix.Translation(V(0.0, rad, z_pos)) @ Matrix.Rotation(math.pi / 2.0, 4, 'Z')):
        part.lathe([(0.028, -(half_w + 0.085)), (0.028, half_w + 0.085)], 5, 'metal', cap_start=True, cap_end=True)


def prop_hover_car(part):
    """Drivable 2-seat Night Cab Spinner Hover Car with gull-wing doors, checker band, rear pod shell & sockets."""
    contract = _car_contract((0.54, 1.74, -0.02), 0.80, 1.46)
    with part.skinned(pk.rigid(body=1.0)):
        _car_cabin(part, w=1.56)
        cat.hull(part, [(0.86, .09, .90, .97, .93, .08), (1.10, .09, .90, .98, .93, .08), (1.14, .36, .90, .98, .93, .10),
                        (1.84, .36, .74, .94, .86, .10), (2.30, .36, .54, .80, .72, .08), (2.42, .38, .47, .66, .60, .04)],
                 'primary')
        cat.hull(part, [(-0.74, .09, 1.02, .97, .93, .08), (-1.08, .09, 1.06, .99, .94, .08),
                        (-1.12, .36, 1.08, 1.00, .94, .10), (-1.80, .36, 1.14, 1.00, .92, .12),
                        (-2.22, .44, 1.12, .92, .84, .10), (-2.30, .52, 1.06, .84, .78, .05)], 'primary')
        # Rear pod shell: a long roof and a steep hatch.
        cat.hull(part, [(-0.66, 1.30, 1.80, .70, .56, .10), (-0.86, 1.30, 1.80, .72, .56, .10),
                        (-0.90, 1.04, 1.80, .82, .56, .12), (-1.50, 1.08, 1.76, .86, .54, .12),
                        (-2.02, 1.10, 1.30, .84, .62, .10), (-2.14, 1.10, 1.16, .80, .70, .03)], 'primary')
        for s in (-1, 1):
            q = cat.armour_side(part, s, 1.06, 1.78, .84, .55, .12)
            q.poly([(-s * -0.96, -0.20), (-s * -1.46, -0.20), (-s * -1.40, 0.24), (-s * -0.96, 0.24)], 'hair', lift=0.012)
            for z in (1.46, -1.46):
                part.box(V(s * 0.95, 0.50, z), (0.14, 0.28, 0.80), 'secondary', corner=0.05, ao=-0.04)
                part.box(V(s * 0.80, 0.29, z), (0.30, 0.18, 0.30), 'secondary', corner=0.06, ao=-0.10)
            part.prism(V(s * 0.82, 0.77, 1.74), V(s * 0.52, 1.75, 0.53), 0.05, 0.04, 4, 'secondary')
            _plate3(part, (s * 0.93, 0.90, 0.88), (s * 0.90, 0.82, 1.64), (s * 0.66, 1.42, 0.96), 0.02 * s, 'hair')
            part.box(V(s * 0.80, 0.98, -2.305), (0.10, 0.34, 0.03), 'accent', ao=0.10)
        part.box(V(0.0, 1.26, 1.135), (1.64, 1.558, 0.025), 'hair', right=X, up=V(0, 0.98, -1.21), taper=(0.62, 1.0))
        part.box(V(0.0, 1.755, 0.53), (1.04, 0.07, 0.10), 'secondary')
        part.box(V(0.0, 1.775, -0.065), (0.96, 0.07, 1.09), 'primary', corner=0.08, ao=0.06)
        part.box(V(0.0, 1.827, 0.05), (0.56, 0.035, 0.16), 'eye', ao=0.20)
        hatch = cat.Face(part, (0, 1.53 + 0.02, -1.76 - 0.022), (-1, 0, 0), V(0, 0.46, 0.52).normalized())
        hatch.rect(0, 0.02, 0.92, 0.50, 'hair', lift=0.004)
        part.box(V(0.0, 0.33, 2.36), (1.50, 0.04, 0.30), 'metal', corner=0.04)
        nf = cat.front(part, 2.422)
        nf.rect(0, 0.425, 1.10, 0.05, 'eye')
        for s in (-1, 1):
            nf.rect(s * 0.40, 0.425, 0.24, 0.05, 'skin', lift=0.006)
        hood = cat.slope_face(part, 1.14, 0.90, 1.84, 0.74)
        hood.rect(0, -0.10, 1.10, 0.36, 'secondary', lift=0.004)
        bk = cat.back(part, -2.302)
        bk.rect(0, 0.80, 1.30, 0.06, 'eye')
        bk.stripes(0, 0.66, 1.30, 0.12, role='skin', dark='secondary', n=6)

    with part.skinned(pk.rigid(steering=1.0)):
        _car_steering(part)

    for name, s in (('door_l', 1), ('door_r', -1)):
        with part.skinned(pk.rigid(**{name: 1.0})):
            part.box(V(s * 0.68, 1.75, -0.02), (0.23, 0.055, 0.96), 'hair', ao=0.04)
            part.prism(V(s * 0.87, 0.84, 0.56), V(s * 0.77, 1.72, 0.44), 0.028, 0.026, 4, 'secondary')
            part.prism(V(s * 0.87, 0.84, -0.60), V(s * 0.77, 1.72, -0.48), 0.032, 0.028, 4, 'secondary')
            x0, x1 = (0.855, 0.945) if s > 0 else (-0.945, -0.855)
            cat.side_extrude(part, [(0.80, 0.24), (0.80, 0.84), (-0.62, 0.84), (-0.70, 0.60), (-0.70, 0.24)], x0, x1, 'primary')
            sd = cat.side(part, s * 0.945, s)
            sd.rect(-s * 0.05, 0.66, 1.40, 0.16, 'skin')
            for k in range(7):
                sd.rect(-s * (-0.65 + k * 0.20), 0.70 if k % 2 == 0 else 0.62, 0.20, 0.08, 'secondary', lift=0.006)
            sd.rect(-s * 0.05, 0.34, 1.40, 0.05, 'secondary')
            part.box(V(s * 0.99, 0.84, 0.48), (0.10, 0.05, 0.14), 'secondary')
    _car_pods(part, 0.80, 1.46)
    return contract


def _hover_car_clips(contract):
    open_rad = math.radians(98.0)

    def pose(l_k, r_k, lift=0.0, pitch=0.0, roll=0.0, steer=0.0, thrust=0.0):
        out = {'body': {'pos': (0.0, lift, 0.0), 'rot': (pitch, 0.0, roll)},
               'door_l': {'rot': (0.0, 0.0, open_rad * l_k)}, 'door_r': {'rot': (0.0, 0.0, -open_rad * r_k)},
               'steering': {'rot': (0.0, 0.0, steer)}}
        for t in ('thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr'):
            out[t] = {'rot': (thrust, 0.0, 0.0)}
        return out

    tau = math.tau
    return [
        sample_prop_clip(contract, 'Hover', 2.0, 16, lambda u, _t: pose(0, 0, lift=0.22 + 0.045 * math.sin(u * tau), thrust=math.radians(4.0 * math.sin(u * tau)))),
        sample_prop_clip(contract, 'Drive', 1.6, 16, lambda u, _t: pose(0, 0, lift=0.26 + 0.030 * math.sin(u * tau * 2), pitch=math.radians(3.2), roll=math.radians(2.5 * math.sin(u * tau)), steer=math.radians(16.0 * math.sin(u * tau)), thrust=math.radians(-18.0))),
        sample_prop_clip(contract, 'Boost', 1.2, 16, lambda u, _t: pose(0, 0, lift=0.28 + 0.020 * math.sin(u * tau * 3), pitch=math.radians(5.0), thrust=math.radians(-28.0))),
        sample_prop_clip(contract, 'Opening', 0.85, 16, lambda u, _t: pose(_smooth_ease(u), _smooth_ease(u))),
        sample_prop_clip(contract, 'Open', 2.0, 1, lambda u, _t: pose(1, 1)),
        sample_prop_clip(contract, 'Close', 0.80, 16, lambda u, _t: pose(1 - _smooth_ease(u), 1 - _smooth_ease(u))),
        sample_prop_clip(contract, 'Door_L_Opening', 0.80, 16, lambda u, _t: pose(_smooth_ease(u), 0)),
        sample_prop_clip(contract, 'Door_L_Open', 2.0, 1, lambda u, _t: pose(1, 0)),
        sample_prop_clip(contract, 'Door_R_Opening', 0.80, 16, lambda u, _t: pose(0, _smooth_ease(u))),
        sample_prop_clip(contract, 'Door_R_Open', 2.0, 1, lambda u, _t: pose(0, 1)),
    ]


def prop_hover_coupe(part):
    """Drivable 2-seat Ghost Interceptor wedge GT hover coupe with flying buttresses, wedge dihedral doors & sockets."""
    contract = _car_contract((0.94, 0.34, 0.90), 0.80, 1.50)
    with part.skinned(pk.rigid(body=1.0)):
        _car_cabin(part)
        # Nose wedge. The rear cap is the firewall face.
        cat.hull(part, [(0.86, .09, .90, .97, .93, .08), (1.10, .09, .89, .98, .93, .08), (1.14, .36, .89, .98, .93, .10),
                        (1.86, .36, .66, .94, .86, .10), (2.40, .34, .46, .78, .72, .06), (2.56, .35, .41, .60, .56, .03)],
                 'primary')
        # Tail body. The front cap is the rear bulkhead.
        cat.hull(part, [(-0.74, .09, 1.00, .97, .93, .08), (-1.08, .09, 1.04, .99, .94, .08),
                        (-1.12, .36, 1.05, 1.00, .94, .10), (-1.90, .36, 1.10, 1.00, .92, .12),
                        (-2.36, .46, 1.08, .92, .84, .10), (-2.46, .56, 1.02, .84, .78, .05)], 'primary')
        for s in (-1, 1):
            # Fender crowns, dark pod shrouds and pod collars.
            cx0, cx1 = (0.72, 0.98) if s > 0 else (-0.98, -0.72)
            cat.side_extrude(part, [(0.90, 0.76), (0.90, 0.93), (1.50, 0.85), (1.98, 0.63), (1.98, 0.56)], cx0, cx1, 'primary')
            for z in (1.50, -1.50):
                part.box(V(s * 0.95, 0.50, z), (0.14, 0.28, 0.80), 'secondary', corner=0.05, ao=-0.04)
                part.box(V(s * 0.80, 0.29, z), (0.30, 0.18, 0.30), 'secondary', corner=0.06, ao=-0.10)
            # A-pillars, front quarter glass, flying buttress sail and its neon spine.
            part.prism(V(s * 0.82, 0.80, 1.50), V(s * 0.58, 1.75, 0.42), 0.05, 0.04, 4, 'primary')
            _plate3(part, (s * 0.93, 0.90, 0.88), (s * 0.90, 0.86, 1.44), (s * 0.66, 1.42, 0.80), 0.02 * s, 'hair')
            _plate3(part, (s * 0.60, 1.77, -0.52), (s * 0.82, 1.09, -2.24), (s * 0.90, 1.03, -0.80), 0.06 * s, 'primary')
            part.prism(V(s * 0.63, 1.765, -0.50), V(s * 0.85, 1.12, -2.26), 0.03, 0.03, 4, 'accent')
            # Tail fins that carry the wing.
            part.box(V(s * 0.93, 1.02, -2.20), (0.05, 0.90, 0.48), 'primary', corner=0.04, taper=(1.0, 0.6), ao=0.04)
            part.box(V(s * 0.962, 1.10, -2.20), (0.012, 0.50, 0.30), 'accent', ao=0.12)
        for s in (-1, 1):
            part.box(V(s * 0.955, 0.78, -1.02), (0.10, 0.26, 0.34), 'secondary', right=X, up=V(0, 1, -0.25), ao=-0.08)
        # Windscreen, header, targa roof and rear hoop.
        part.box(V(0.0, 1.27, 0.95), (1.60, 1.417, 0.025), 'hair', right=X, up=V(0, 0.94, -1.06), taper=(0.70, 1.0))
        part.box(V(0.0, 1.755, 0.42), (1.20, 0.07, 0.10), 'primary')
        part.box(V(0.0, 1.75, -0.08), (1.20, 0.08, 0.96), 'primary', corner=0.07, ao=0.06)
        cat.top(part, 1.791).rect(0, 0.06, 0.84, 0.62, 'hair')
        cat.top(part, 1.792).rect(0, 0.46, 1.00, 0.05, 'accent')
        part.box(V(0.0, 1.74, -0.60), (1.24, 0.10, 0.12), 'secondary')
        # Louvred engine cover between the buttresses.
        part.box(V(0.0, 1.385, -1.28), (1.36, 1.38, 0.04), 'hair', right=X, up=V(0, 0.61, 1.24), taper=(0.74, 1.0))
        lv = cat.Face(part, (0, 1.385 + 0.022, -1.28 + 0.011), (-1, 0, 0), V(0, 0.61, 1.24).normalized())
        for k in range(4):
            lv.rect(0, -0.42 + k * 0.28, 1.00 - k * 0.06, 0.07, 'metal')
        # Wing, tail lamps, burners and diffuser.
        part.box(V(0.0, 1.44, -2.24), (1.88, 0.05, 0.34), 'accent', right=X, up=V(0, 1, -0.12), ao=0.10)
        bk = cat.back(part, -2.462)
        bk.rect(0, 0.90, 1.36, 0.07, 'skin')
        for s in (-1, 1):
            cat.cyl(part, (s * 0.40, 0.72, -2.30), (s * 0.40, 0.72, -2.54), 0.15, 'metal', n=8)
            cat.back(part, -2.542).disc(s * -0.40, 0.72, 0.105, 'eye', n=8, lift=0)
        for x in (-0.16, 0.0, 0.16):
            part.box(V(x, 0.50, -2.38), (0.04, 0.16, 0.26), 'metal')
        # Nose: splitter, light blades and the hood vent.
        part.box(V(0.0, 0.33, 2.50), (1.46, 0.04, 0.30), 'metal', corner=0.04)
        nf = cat.front(part, 2.562)
        for s in (-1, 1):
            nf.rect(s * 0.34, 0.38, 0.36, 0.045, 'eye')
        hood = cat.slope_face(part, 1.86, 0.66, 2.40, 0.46)
        hood.rect(0, 0.0, 0.72, 0.40, 'secondary', lift=0.004)
        for k in range(3):
            hood.rect(0, -0.12 + k * 0.12, 0.56, 0.035, 'metal', lift=0.008)
        hood.rect(0, 0.26, 1.50, 0.05, 'accent', lift=0.004)

    with part.skinned(pk.rigid(steering=1.0)):
        _car_steering(part)

    for name, s in (('door_l', 1), ('door_r', -1)):
        with part.skinned(pk.rigid(**{name: 1.0})):
            x0, x1 = (0.895, 0.985) if s > 0 else (-0.985, -0.895)
            cat.side_extrude(part, [(0.82, 0.42), (0.82, 0.86), (-0.56, 0.92), (-0.70, 0.70), (-0.70, 0.24), (0.52, 0.24)], x0, x1, 'primary')
            part.box(V(s * 0.94, 0.905, 0.13), (0.11, 0.035, 1.38), 'metal', right=X, up=V(0, 1, 0.0435))
            sd = cat.side(part, s * 0.985, s)
            sd.bar((-s * 0.70, 0.50), (-s * -0.64, 0.60), 0.10, 'accent')
            sd.bar((-s * 0.44, 0.31), (-s * -0.64, 0.38), 0.03, 'secondary')
            part.box(V(s * 1.02, 0.90, 0.52), (0.10, 0.05, 0.14), 'secondary')
    _car_pods(part, 0.80, 1.50)
    return contract


def _vehicle_clip(contract, name, duration, hz, tracks_fn):
    """Sample a vehicle clip, then drop each track that holds the rest pose. The GLB stays inside its byte tier."""
    clip = sample_prop_clip(contract, name, duration, hz, tracks_fn)
    positions, parents = contract['worldPositions'], contract['parents']
    for joint in list(clip['tracks']):
        tracks, parent = clip['tracks'][joint], parents[joint]
        rest = [a - b for a, b in zip(positions[joint], positions[parent])] if parent else positions[joint]
        if all(abs(q[0]) + abs(q[1]) + abs(q[2]) < 1e-6 for q in tracks.get('rotation', [(1, 0, 0, 0)])):
            del tracks['rotation']
        if all(max(abs(a - b) for a, b in zip(v, rest)) < 1e-6 for v in tracks.get('translation', [(1e9, 0, 0)])):
            del tracks['translation']
        if not tracks:
            del clip['tracks'][joint]
    return clip


class _Shell:
    """Cross-section of a fleet cab or body: vertical lower flank, tumblehome upper flank and chamfered eave."""

    def __init__(self, belt_w=0.99, top_w=0.86, roof_w=0.72, floor=0.22, belt=0.96, eave=1.96, roof=2.18,
                 wall=0.07, lintel=0.10):
        self.belt_w, self.top_w, self.roof_w = belt_w, top_w, roof_w
        self.floor, self.belt, self.eave, self.roof = floor, belt, eave, roof
        self.wall, self.lintel = wall, lintel
        self.lean = math.atan2(belt_w - top_w, eave - belt)

    def span(self, part, z0, z1, role, solid=False, **kw):
        """Extrude the section from z0 to z1. An open span is a hollow shell. A solid span is a closed body."""
        out = [(self.belt_w, self.floor), (self.belt_w, self.belt), (self.top_w, self.eave), (self.roof_w, self.roof)]
        pts = out + [(-x, y) for x, y in reversed(out)]
        if not solid:
            w = self.wall
            inn = [(self.belt_w - w, self.floor), (self.belt_w - w, self.belt), (self.top_w - w, self.eave - 0.04),
                   (self.roof_w - w * 0.6, self.roof - self.lintel)]
            pts += [(-x, y) for x, y in inn] + list(reversed(inn))
        cat.extrude(part, pts, (0, 0, 0), X, Y, z0, z1, role, **kw)

    def cab_roof(self, part, z_back, z_front, role):
        """Roof slab over the cab. It narrows and drops to the windscreen header."""
        def section(z, dw, dy):
            tw, rw, low = self.top_w - dw, self.roof_w - dw, self.eave - 0.06
            return [V(tw, self.eave - dy * 0.3, z), V(rw, self.roof - dy, z), V(-rw, self.roof - dy, z),
                    V(-tw, self.eave - dy * 0.3, z), V(-(tw - 0.07), low, z), V(tw - 0.07, low, z)]
        part.loft([section(z_back, 0, 0), section(z_front - 0.30, 0, 0), section(z_front, 0.06, 0.09)], role,
                  cap_end=True, ao=0.04)

    def lower(self, part, s):
        return cat.side(part, s * self.belt_w, s)

    def upper(self, part, s):
        """Decal frame on the upper flank: `a` is -s * z, `b` is the distance up the slope from the belt."""
        return cat.Face(part, (s * self.belt_w, self.belt, 0), (0, 0, -s),
                        V(-s * math.sin(self.lean), math.cos(self.lean), 0))

    def bands(self, part, z0, z1, lower=(), upper=()):
        """Livery rows (height, width, role) along both flanks, on the lower facet and on the upper facet."""
        for s in (-1, 1):
            for face, rows in ((self.lower(part, s), lower), (self.upper(part, s), upper)):
                for b, h, role in rows:
                    face.rect(-s * (z0 + z1) / 2, b, z1 - z0 - 0.04, h, role, lift=0.005)


def _fleet_front(part, sh, role, tip=2.38, armoured=False, drop=(.08, .20, .28), pinch=(.05, .11, .21)):
    """Cab-over nose hull, raked windscreen, A-pillars, quarter glass and the roof over the cab."""
    w, b = sh.belt_w, sh.belt
    cat.hull(part, [(0.86, .10, b - .02, w - .03, w - .05, .08), (1.16, .10, b - .02, w - .02, w - .05, .08),
                    (1.22, .34, b - .02, w - .02, w - .05, .10),
                    (tip - .44, .34, b - drop[0], w - pinch[0], w - pinch[0] - .05, .10),
                    (tip - .10, .36, b - drop[1], w - pinch[1], w - pinch[1] - .08, .08),
                    (tip, .38, b - drop[2], w - pinch[2], w - pinch[2] - .08, .05)], role)
    if armoured:
        part.box(V(0.0, 1.48, 1.34), (1.76, 1.12, 0.10), role, right=X, up=V(0, 0.96, -0.74), taper=(0.86, 1.0))
        for sx in (-0.40, 0.40):
            part.box(V(sx, 1.50, 1.40), (0.64, 0.42, 0.04), 'hair', right=X, up=V(0, 0.96, -0.74), ao=0.06)
    else:
        part.box(V(0.0, 1.44, 1.38), (1.70, 1.24, 0.03), 'hair', right=X, up=V(0, 0.96, -0.78), taper=(0.86, 1.0))
    for s in (-1, 1):
        part.prism(V(s * (w - 0.11), b - 0.04, 1.78), V(s * (sh.top_w - 0.08), sh.eave + 0.02, 0.92), 0.055, 0.048, 4,
                   'secondary')
        _plate3(part, (s * (w - 0.08), b - 0.03, 0.89), (s * (w - 0.11), b - 0.04, 1.74),
                (s * (sh.top_w - 0.06), sh.eave - 0.03, 0.92), 0.025 * s, 'hair')
    sh.cab_roof(part, -0.50, 0.96, role)


def _fleet_arches(part, sh, pod_x, pod_z):
    """Dark repulsor arch shrouds and pod collars at the four corners."""
    for s in (-1, 1):
        for z in (pod_z, -pod_z):
            part.box(V(s * (sh.belt_w - 0.02), 0.50, z), (0.14, 0.30, 0.86), 'secondary', corner=0.05, ao=-0.04)
            part.box(V(s * pod_x, 0.29, z), (0.30, 0.18, 0.30), 'secondary', corner=0.06, ao=-0.10)


def _fleet_door(part, s, sh, role, bands=(), z0=-0.49, z1=0.88, mirror='secondary'):
    """Hinged cab door. The lower panel is flush with the flank. The window frame follows the tumblehome."""
    w, mid, run = sh.belt_w, (z0 + z1) / 2, z1 - z0
    x0, x1 = (w - 0.10, w) if s > 0 else (-w, -(w - 0.10))
    cat.side_extrude(part, [(z1, 0.24), (z1, sh.belt), (z0, sh.belt), (z0, 0.24)], x0, x1, role)
    h = (sh.eave - sh.belt) / math.cos(sh.lean) - 0.08
    with part.placed(Matrix.Translation(V(s * (w - 0.04), sh.belt, 0)) @ Matrix.Rotation(s * sh.lean, 4, 'Z')):
        for z in (z1 - 0.03, z0 + 0.03):
            part.box(V(0, h / 2, z), (0.07, h, 0.06), 'secondary')
        part.box(V(0, h - 0.03, mid), (0.07, 0.06, run - 0.12), 'secondary')
        part.box(V(-s * 0.012, h / 2 - 0.03, mid), (0.025, h - 0.06, run - 0.12), 'hair', ao=0.04)
    face = sh.lower(part, s)
    for y, height, band in bands:
        face.rect(-s * mid, y, run - 0.04, height, band, lift=0.005)
    part.box(V(s * (w + 0.012), sh.belt - 0.12, z0 + 0.22), (0.025, 0.035, 0.14), 'metal', ao=0.10)
    part.box(V(s * (w + 0.05), sh.belt + 0.10, z1 - 0.18), (0.12, 0.10, 0.14), mirror)


def _add_siren_rotor(part, x, y, z, glow_role, phase_deg=0.0):
    """Siren beacon rotor: a glowing emitter block and a dark cross-baffle. A Y-spin flashes from the side and from above."""
    with part.placed(Matrix.Translation(V(x, y, z)) @ Matrix.Rotation(math.radians(phase_deg), 4, 'Y')):
        part.box(V(0.0, 0.0, 0.0), (0.11, 0.13, 0.20), glow_role, ao=0.28)
        part.box(V(0.0, -0.01, 0.0), (0.15, 0.10, 0.07), 'secondary', ao=-0.14)


def _add_lightbar_housing(part, y_base, z_pos, width=1.22):
    """Open rooftop lightbar bridge: base, end caps with alley strobes, centre module and a slim spine over the rotors."""
    part.box(V(0.0, y_base + 0.025, z_pos), (width, 0.05, 0.28), 'metal', corner=0.03, ao=0.02)
    for sx, role in ((1, 'accent'), (-1, 'eye')):
        part.box(V(sx * (width * 0.48), y_base + 0.105, z_pos), (0.06, 0.15, 0.26), 'secondary', corner=0.02, ao=-0.06)
        part.box(V(sx * (width * 0.512), y_base + 0.105, z_pos), (0.014, 0.075, 0.14), role, ao=0.28)
    part.box(V(0.0, y_base + 0.186, z_pos), (width * 0.96, 0.028, 0.06), 'metal', ao=0.06)
    part.box(V(0.0, y_base + 0.105, z_pos), (0.14, 0.13, 0.22), 'secondary', ao=-0.04)
    part.box(V(0.0, y_base + 0.105, z_pos + 0.115), (0.11, 0.065, 0.02), 'skin', ao=0.26)


def prop_police_cruiser(part):
    """Drivable 2-seat NCPD Patrol Hover Cruiser with gull-wing doors, animated twin-rotor siren, push-bar & sockets."""
    joints = [
        'body', 'door_l', 'door_r', 'steering',
        'thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr',
        'siren_l', 'siren_r',
        'seat_driver', 'seat_passenger', 'entry_l', 'entry_r',
    ]
    parents = {j: 'body' for j in joints}
    parents['body'] = None
    pod_x, pod_z = 0.80, 1.48
    contract = make_contract(joints, parents, {
        'body': [0.0, 0.50, 0.0],
        'door_l': [0.54, 1.74, -0.02], 'door_r': [-0.54, 1.74, -0.02],
        'steering': [0.38, 1.01, 0.37],
        'thruster_fl': [pod_x, 0.12, pod_z], 'thruster_fr': [-pod_x, 0.12, pod_z],
        'thruster_rl': [pod_x, 0.12, -pod_z], 'thruster_rr': [-pod_x, 0.12, -pod_z],
        'siren_l': [0.32, 1.915, -0.06], 'siren_r': [-0.32, 1.915, -0.06],
        'seat_driver': [0.38, 0.11, 0.28], 'seat_passenger': [-0.38, 0.11, 0.28],
        'entry_l': [1.54, 0.0, 0.02], 'entry_r': [-1.54, 0.0, 0.02],
    })

    with part.skinned(pk.rigid(body=1.0)):
        _car_cabin(part, w=1.58)
        # Tactical interceptor armored nose & tail hulls
        cat.hull(part, [(0.86, .09, .92, .98, .94, .08), (1.10, .09, .92, .99, .94, .08), (1.14, .36, .91, .99, .94, .10),
                        (1.88, .36, .76, .95, .88, .10), (2.32, .36, .58, .84, .76, .08), (2.44, .38, .50, .72, .64, .04)],
                 'primary')
        cat.hull(part, [(-0.74, .09, 1.02, .98, .94, .08), (-1.08, .09, 1.06, 1.00, .95, .08),
                        (-1.12, .36, 1.08, 1.00, .95, .10), (-1.84, .36, 1.12, 1.00, .93, .12),
                        (-2.24, .44, 1.10, .92, .85, .10), (-2.34, .52, 1.04, .84, .78, .05)], 'primary')
        # Fastback rear cabin deck & armored C-pillars
        cat.hull(part, [(-0.66, 1.30, 1.78, .70, .56, .10), (-0.86, 1.30, 1.78, .72, .56, .10),
                        (-0.90, 1.04, 1.78, .82, .56, .12), (-1.52, 1.08, 1.74, .86, .54, .12),
                        (-2.04, 1.10, 1.28, .84, .62, .10), (-2.16, 1.10, 1.14, .80, .70, .03)], 'primary')
        for s in (-1, 1):
            q = cat.armour_side(part, s, 1.06, 1.76, .84, .55, .12)
            q.poly([(-s * -0.96, -0.20), (-s * -1.48, -0.20), (-s * -1.42, 0.24), (-s * -0.96, 0.24)], 'hair', lift=0.012)
            for z in (pod_z, -pod_z):
                part.box(V(s * 0.96, 0.50, z), (0.14, 0.28, 0.84), 'secondary', corner=0.05, ao=-0.04)
                part.box(V(s * 0.80, 0.29, z), (0.30, 0.18, 0.30), 'secondary', corner=0.06, ao=-0.10)
            part.prism(V(s * 0.82, 0.78, 1.74), V(s * 0.52, 1.75, 0.52), 0.05, 0.04, 4, 'secondary')
            _plate3(part, (s * 0.94, 0.91, 0.88), (s * 0.90, 0.82, 1.64), (s * 0.66, 1.42, 0.96), 0.02 * s, 'hair')
            # Pursuit stripes on the rear quarter. They continue the door stripes above the pod shroud.
            part.box(V(s * 0.965, 0.74, -1.35), (0.04, 0.06, 1.10), 'accent', ao=0.18)
            part.box(V(s * 0.965, 0.675, -1.35), (0.04, 0.05, 1.10), 'eye', ao=0.18)
            # Twin rear comms whip antennas
            part.prism(V(s * 0.44, 1.76, -0.92), V(s * 0.46, 2.18, -1.04), 0.014, 0.006, 4, 'metal', up=Z, cap_end=True)
        # Windscreen, header & high-visibility white patrol roof
        part.box(V(0.0, 1.26, 1.135), (1.64, 1.558, 0.025), 'hair', right=X, up=V(0, 0.98, -1.21), taper=(0.62, 1.0))
        part.box(V(0.0, 1.755, 0.52), (1.06, 0.07, 0.10), 'secondary')
        part.box(V(0.0, 1.775, -0.06), (0.98, 0.07, 1.10), 'skin', corner=0.08, ao=0.08)
        # Driver-side A-pillar searchlight turret
        part.box(V(0.84, 1.06, 1.18), (0.14, 0.12, 0.18), 'metal', corner=0.02, ao=0.04)
        part.box(V(0.84, 1.06, 1.28), (0.10, 0.08, 0.02), 'skin', ao=0.26)
        # Rooftop armored siren lightbar housing (frames siren_l & siren_r rotors)
        _add_lightbar_housing(part, 1.815, -0.06, width=1.18)
        # Rear louver hatch & interceptor spoiler wing
        hatch = cat.Face(part, (0, 1.53 + 0.02, -1.78 - 0.022), (-1, 0, 0), V(0, 0.46, 0.52).normalized())
        hatch.rect(0, 0.02, 0.94, 0.50, 'hair', lift=0.004)
        for k in range(3):
            hatch.rect(0, -0.14 + k * 0.15, 0.86, 0.05, 'metal', lift=0.012)
        for sx in (-0.64, 0.64):
            part.box(V(sx, 1.18, -2.14), (0.06, 0.18, 0.16), 'secondary')
        part.box(V(0.0, 1.29, -2.18), (1.66, 0.05, 0.24), 'secondary', right=X, up=V(0, 1, -0.12), ao=0.02)
        # Heavy tubular front push-bar / ram bumper with red/blue bumper strobes
        for sx in (-0.56, 0.56):
            part.box(V(sx, 0.54, 2.51), (0.09, 0.40, 0.12), 'metal', corner=0.02, ao=0.06)
        for y_bar in (0.43, 0.64):
            part.box(V(0.0, y_bar, 2.53), (1.24, 0.065, 0.08), 'metal', ao=0.08)
        part.box(V(0.28, 0.64, 2.575), (0.20, 0.05, 0.02), 'accent', ao=0.26)
        part.box(V(-0.28, 0.64, 2.575), (0.20, 0.05, 0.02), 'eye', ao=0.26)
        part.box(V(0.0, 0.33, 2.40), (1.56, 0.05, 0.30), 'metal', corner=0.04, ao=0.02)
        nf = cat.front(part, 2.442)
        nf.rect(0, 0.46, 1.20, 0.06, 'eye')
        for s in (-1, 1):
            nf.rect(s * 0.44, 0.46, 0.26, 0.06, 'skin', lift=0.006)
        hood = cat.slope_face(part, 1.14, 0.91, 1.88, 0.76)
        hood.rect(0, -0.06, 1.06, 0.36, 'secondary', lift=0.004)
        for sx in (-0.32, 0.32):
            hood.rect(sx, -0.06, 0.24, 0.20, 'metal', lift=0.010)
        hood.rect(0, 0.22, 1.18, 0.07, 'skin', lift=0.006)
        # Rear tail lightbar & twin interceptor thruster nozzles
        bk = cat.back(part, -2.342)
        bk.rect(0, 0.84, 1.38, 0.07, 'accent')
        bk.rect(0, 0.72, 0.62, 0.06, 'eye')
        for s in (-1, 1):
            cat.cyl(part, (s * 0.44, 0.64, -2.24), (s * 0.44, 0.64, -2.44), 0.13, 'metal', n=8)
            cat.back(part, -2.442).disc(s * -0.44, 0.64, 0.088, 'eye', n=8, lift=0)

    with part.skinned(pk.rigid(steering=1.0)):
        _car_steering(part)

    # Animated gull-wing patrol doors with white livery, pursuit stripes & badge emblem
    for name, s in (('door_l', 1), ('door_r', -1)):
        with part.skinned(pk.rigid(**{name: 1.0})):
            part.box(V(s * 0.68, 1.75, -0.02), (0.23, 0.055, 0.96), 'hair', ao=0.04)
            part.prism(V(s * 0.87, 0.84, 0.56), V(s * 0.77, 1.72, 0.44), 0.028, 0.026, 4, 'secondary')
            part.prism(V(s * 0.87, 0.84, -0.60), V(s * 0.77, 1.72, -0.48), 0.032, 0.028, 4, 'secondary')
            x0, x1 = (0.855, 0.945) if s > 0 else (-0.945, -0.855)
            cat.side_extrude(part, [(0.80, 0.24), (0.80, 0.84), (-0.62, 0.84), (-0.70, 0.60), (-0.70, 0.24)], x0, x1, 'skin')
            sd = cat.side(part, s * 0.945, s)
            sd.rect(-s * 0.05, 0.74, 1.40, 0.06, 'accent')
            sd.rect(-s * 0.05, 0.675, 1.40, 0.05, 'eye')
            sd.word('POLICE', -s * 0.05, 0.46, 0.17, 'primary', ao=0.0)
            part.box(V(s * 0.955, 0.60, -0.50), (0.025, 0.035, 0.14), 'metal', ao=0.10)
            part.box(V(s * 0.99, 0.84, 0.48), (0.10, 0.05, 0.14), 'secondary')

    # Animated twin counter-rotating rooftop siren beacons (red left, blue right, 90 deg phase offset)
    with part.skinned(pk.rigid(siren_l=1.0)):
        _add_siren_rotor(part, 0.32, 1.915, -0.06, 'accent', phase_deg=0.0)
    with part.skinned(pk.rigid(siren_r=1.0)):
        _add_siren_rotor(part, -0.32, 1.915, -0.06, 'eye', phase_deg=90.0)

    _car_pods(part, pod_x, pod_z)
    return contract


def _police_cruiser_clips(contract):
    open_rad = math.radians(98.0)
    tau = math.tau

    def pose(l_k, r_k, lift=0.0, pitch=0.0, roll=0.0, steer=0.0, thrust=0.0, siren_rad=0.0):
        out = {
            'body': {'pos': (0.0, lift, 0.0), 'rot': (pitch, 0.0, roll)},
            'door_l': {'rot': (0.0, 0.0, open_rad * l_k)},
            'door_r': {'rot': (0.0, 0.0, -open_rad * r_k)},
            'steering': {'rot': (0.0, 0.0, steer)},
            'siren_l': {'rot': (0.0, siren_rad, 0.0)},
            'siren_r': {'rot': (0.0, -siren_rad, 0.0)},
        }
        for t in ('thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr'):
            out[t] = {'rot': (thrust, 0.0, 0.0)}
        return out

    return [
        _vehicle_clip(contract, 'Hover', 2.0, 12, lambda u, _t: pose(0, 0, lift=0.22 + 0.045 * math.sin(u * tau), thrust=math.radians(4.0 * math.sin(u * tau)))),
        _vehicle_clip(contract, 'Siren', 1.2, 16, lambda u, _t: pose(0, 0, lift=0.22 + 0.040 * math.sin(u * tau), thrust=math.radians(4.0 * math.sin(u * tau)), siren_rad=u * tau * 2.0)),
        _vehicle_clip(contract, 'Drive', 1.6, 12, lambda u, _t: pose(0, 0, lift=0.26 + 0.030 * math.sin(u * tau * 2), pitch=math.radians(3.0), roll=math.radians(2.4 * math.sin(u * tau)), steer=math.radians(16.0 * math.sin(u * tau)), thrust=math.radians(-18.0))),
        _vehicle_clip(contract, 'Pursuit', 1.2, 16, lambda u, _t: pose(0, 0, lift=0.28 + 0.025 * math.sin(u * tau * 2), pitch=math.radians(4.2), roll=math.radians(3.0 * math.sin(u * tau)), steer=math.radians(18.0 * math.sin(u * tau)), thrust=math.radians(-24.0), siren_rad=u * tau * 2.0)),
        _vehicle_clip(contract, 'Boost', 1.2, 16, lambda u, _t: pose(0, 0, lift=0.30 + 0.020 * math.sin(u * tau * 3), pitch=math.radians(5.2), thrust=math.radians(-28.0), siren_rad=u * tau * 2.0)),
        _vehicle_clip(contract, 'Opening', 0.85, 12, lambda u, _t: pose(_smooth_ease(u), _smooth_ease(u))),
        _vehicle_clip(contract, 'Open', 2.0, 1, lambda u, _t: pose(1, 1)),
        _vehicle_clip(contract, 'Close', 0.80, 12, lambda u, _t: pose(1 - _smooth_ease(u), 1 - _smooth_ease(u))),
        _vehicle_clip(contract, 'Door_L_Opening', 0.80, 12, lambda u, _t: pose(_smooth_ease(u), 0)),
        _vehicle_clip(contract, 'Door_L_Open', 2.0, 1, lambda u, _t: pose(1, 0)),
        _vehicle_clip(contract, 'Door_R_Opening', 0.80, 12, lambda u, _t: pose(0, _smooth_ease(u))),
        _vehicle_clip(contract, 'Door_R_Open', 2.0, 1, lambda u, _t: pose(0, 1)),
    ]


def _build_hover_van_base(part, *, variant: str):
    """Shared drivable 2-seat hover van: lofted cab, hollow tumblehome cargo shell, hinged cab and rear doors."""
    is_medic = (variant == 'medic')
    pod_x, pod_z = 0.80, 1.56
    extra_joints = ['siren_l', 'siren_r'] if is_medic else ['beacon']
    joints = [
        'body', 'door_l', 'door_r', 'rear_door_l', 'rear_door_r', 'steering',
        'thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr',
        *extra_joints,
        'seat_driver', 'seat_passenger', 'entry_l', 'entry_r',
    ]
    parents = {j: 'body' for j in joints}
    parents['body'] = None
    pivots = {
        'body': [0.0, 0.56, 0.0],
        'door_l': [0.92, 0.86, 0.90], 'door_r': [-0.92, 0.86, 0.90],
        'rear_door_l': [0.88, 1.12, -2.30], 'rear_door_r': [-0.88, 1.12, -2.30],
        'steering': [0.38, 1.01, 0.37],
        'thruster_fl': [pod_x, 0.12, pod_z], 'thruster_fr': [-pod_x, 0.12, pod_z],
        'thruster_rl': [pod_x, 0.12, -pod_z], 'thruster_rr': [-pod_x, 0.12, -pod_z],
        'seat_driver': [0.38, 0.11, 0.28], 'seat_passenger': [-0.38, 0.11, 0.28],
        'entry_l': [1.54, 0.0, 0.02], 'entry_r': [-1.54, 0.0, 0.02],
    }
    if is_medic:
        pivots['siren_l'] = [0.34, 2.275, 0.42]
        pivots['siren_r'] = [-0.34, 2.275, 0.42]
    else:
        pivots['beacon'] = [0.0, 2.275, 0.50]
    contract = make_contract(joints, parents, pivots)
    sh, frame = _Shell(), _Shell(wall=0.15, lintel=0.20)
    stripes = ((0.74, 0.08, 'accent'), (0.65, 0.05, 'eye'), (0.42, 0.28, 'secondary'))

    with part.skinned(pk.rigid(body=1.0)):
        _car_cabin(part, w=1.60)
        part.box(V(0.0, 0.12, -1.44), (1.84, 0.14, 1.72), 'secondary', ao=-0.12)
        _fleet_front(part, sh, 'primary')
        _fleet_arches(part, sh, pod_x, pod_z)
        # Front bumper, grille slats and the headlight strip.
        part.box(V(0.0, 0.34, 2.40), (1.76, 0.14, 0.16), 'secondary', corner=0.04, ao=-0.06)
        nf = cat.front(part, 2.382)
        nf.rect(0, 0.56, 1.30, 0.07, 'eye')
        for s in (-1, 1):
            nf.rect(s * 0.48, 0.56, 0.28, 0.07, 'skin', lift=0.006)
        nf.stripes(0, 0.44, 1.12, 0.10, role='metal', dark='secondary', n=5)
        # Hollow cargo shell, dark rear portal frame with tail lamps, bumper and the half-height cab bulkhead.
        sh.span(part, -2.22, -0.50, 'primary', ao=0.02)
        frame.span(part, -2.36, -2.22, 'secondary', ao=-0.04)
        bk = cat.back(part, -2.36)
        for s in (-1, 1):
            bk.rect(s * 0.915, 0.80, 0.09, 0.46, 'accent', lift=0.004)
            bk.rect(s * 0.86, 1.36, 0.07, 0.16, 'eye', lift=0.004)
        part.box(V(0.0, 0.26, -2.37), (1.90, 0.16, 0.14), 'metal', corner=0.03, ao=-0.04)
        part.box(V(0.0, 0.62, -0.54), (1.68, 0.84, 0.08), 'secondary', ao=-0.08)

        if is_medic:
            # Trauma bay: diagnostic wall, cryo stretcher and ceiling lamp.
            part.box(V(0.68, 1.06, -1.42), (0.28, 0.86, 1.40), 'metal', ao=-0.04)
            part.box(V(0.53, 1.24, -1.42), (0.02, 0.36, 0.82), 'eye', ao=0.24)
            part.box(V(-0.34, 0.56, -1.42), (0.64, 0.12, 1.50), 'metal', ao=0.04)
            part.box(V(-0.34, 0.66, -1.42), (0.58, 0.10, 1.44), 'accent', ao=0.08)
            part.box(V(0.0, 2.06, -1.42), (0.48, 0.04, 1.10), 'eye', ao=0.26)
            # Trauma livery: red cross on the upper flank, heartbeat stripes, eave stripe, scene lamps, hood band.
            sh.bands(part, -2.22, -0.50, lower=stripes, upper=((0.84, 0.06, 'accent'),))
            for s in (-1, 1):
                up = sh.upper(part, s)
                up.rect(s * 1.36, 0.40, 0.54, 0.16, 'accent', lift=0.008)
                up.rect(s * 1.36, 0.40, 0.16, 0.54, 'accent', lift=0.008)
                up.rect(s * 1.36, 0.95, 0.40, 0.06, 'skin', lift=0.008)
            cat.slope_face(part, 1.94, 0.88, 2.28, 0.76).rect(0, 0, 1.30, 0.10, 'accent', lift=0.004)
            # Roof equipment pod and the lightbar housing that frames siren_l and siren_r.
            part.box(V(0.0, 2.23, -1.16), (1.18, 0.14, 1.48), 'secondary', corner=0.05, ao=-0.02)
            part.box(V(0.0, 2.31, -1.16), (0.86, 0.04, 1.16), 'metal', ao=0.06)
            _add_lightbar_housing(part, 2.18, 0.42, width=1.24)
        else:
            # Service bay: tool shelves, cargo crates and work lamp.
            part.box(V(0.66, 1.04, -1.42), (0.34, 1.18, 1.42), 'metal', ao=-0.04)
            part.box(V(-0.46, 0.48, -1.36), (0.56, 0.54, 0.64), 'primary', ao=0.02)
            part.box(V(-0.46, 0.44, -1.96), (0.52, 0.46, 0.48), 'secondary', ao=-0.04)
            part.box(V(0.0, 2.06, -1.42), (0.42, 0.04, 1.00), 'eye', ao=0.24)
            # Utility livery: service stripes and a dark logo panel with a white bar on the upper flank.
            sh.bands(part, -2.22, -0.50, lower=stripes)
            for s in (-1, 1):
                up = sh.upper(part, s)
                up.rect(s * 1.36, 0.38, 1.48, 0.56, 'secondary', lift=0.006)
                up.rect(s * 1.36, 0.38, 1.28, 0.14, 'skin', lift=0.012)
            # Brush guard with twin amber work lamps.
            for sx in (-0.58, 0.58):
                part.box(V(sx, 0.52, 2.48), (0.07, 0.34, 0.09), 'metal', ao=0.06)
                part.box(V(sx * 0.62, 0.68, 2.50), (0.14, 0.08, 0.06), 'accent', ao=0.26)
            part.box(V(0.0, 0.60, 2.50), (1.26, 0.06, 0.07), 'metal', ao=0.08)
            # Roof rack, strapped conduit, equipment case and the beacon cage.
            for sx in (-0.62, 0.62):
                part.box(V(sx, 2.26, -0.96), (0.06, 0.08, 2.24), 'metal', ao=0.06)
            for rz in (-2.00, -1.24, -0.48, 0.10):
                part.box(V(0.0, 2.25, rz), (1.28, 0.05, 0.06), 'metal', ao=0.06)
            part.box(V(-0.34, 2.33, -0.98), (0.14, 0.12, 2.04), 'secondary', corner=0.02)
            part.box(V(0.28, 2.32, -1.16), (0.44, 0.14, 1.28), 'secondary', corner=0.02)
            part.box(V(0.0, 2.20, 0.50), (0.36, 0.05, 0.28), 'metal', corner=0.03)
            part.box(V(0.0, 2.375, 0.50), (0.30, 0.025, 0.22), 'metal', corner=0.02)

    with part.skinned(pk.rigid(steering=1.0)):
        _car_steering(part)

    # Cab doors hinge at the A-pillar (±0.92, 0.86, +0.90).
    for name, s in (('door_l', 1), ('door_r', -1)):
        with part.skinned(pk.rigid(**{name: 1.0})):
            _fleet_door(part, s, sh, 'primary', bands=stripes)

    # Twin rear cargo doors hinge at the portal frame (±0.88, 1.12, -2.30) and swing out 112 deg.
    for name, s in (('rear_door_l', 1), ('rear_door_r', -1)):
        with part.skinned(pk.rigid(**{name: 1.0})):
            outline = [(0.02, 0.28), (0.82, 0.28), (0.82, 0.96), (0.69, 1.92), (0.61, 1.96), (0.02, 1.96)]
            cat.extrude(part, [(s * x, y) for x, y in outline], (0, 0, 0), X, Y, -2.33, -2.25, 'primary', ao=0.02)
            leaf = cat.back(part, -2.33)
            leaf.rect(-s * 0.36, 1.50, 0.52, 0.52, 'hair', lift=0.006)
            leaf.rect(-s * 0.42, 0.44, 0.76, 0.26, 'secondary', lift=0.006)
            leaf.rect(-s * 0.42, 0.74, 0.76, 0.07, 'accent', lift=0.006)
            part.box(V(s * 0.10, 0.96, -2.345), (0.05, 0.16, 0.03), 'metal', ao=0.08)

    if is_medic:
        with part.skinned(pk.rigid(siren_l=1.0)):
            _add_siren_rotor(part, 0.34, 2.275, 0.42, 'accent', phase_deg=0.0)
        with part.skinned(pk.rigid(siren_r=1.0)):
            _add_siren_rotor(part, -0.34, 2.275, 0.42, 'eye', phase_deg=90.0)
    else:
        with part.skinned(pk.rigid(beacon=1.0)):
            _add_siren_rotor(part, 0.0, 2.275, 0.50, 'accent', phase_deg=0.0)

    _car_pods(part, pod_x, pod_z)
    return contract


def prop_medic_van(part):
    """Drivable 2-seat Trauma Response Hover Van with cab doors, rear ambulance bay doors, siren lightbar & sockets."""
    return _build_hover_van_base(part, variant='medic')


def prop_service_van(part):
    """Drivable 2-seat Utility Service Hover Van with cab doors, rear cargo doors, roof rack, amber beacon & sockets."""
    return _build_hover_van_base(part, variant='service')


def _hover_van_clips(contract, *, has_siren: bool):
    cab_open = math.radians(76.0)
    rear_open = math.radians(112.0)
    tau = math.tau

    def pose(l_k, r_k, cargo_k=0.0, lift=0.0, pitch=0.0, roll=0.0, steer=0.0, thrust=0.0, spin_rad=0.0):
        out = {
            'body': {'pos': (0.0, lift, 0.0), 'rot': (pitch, 0.0, roll)},
            # Front cab doors hinge at A-pillar (z=+0.90): -Y swings left door outward (+X), +Y swings right door outward (-X)
            'door_l': {'rot': (0.0, -cab_open * l_k, 0.0)},
            'door_r': {'rot': (0.0, cab_open * r_k, 0.0)},
            # Rear cargo doors hinge at rear edges (z=-2.30): -Y swings left rear door backward/out, +Y swings right backward/out
            'rear_door_l': {'rot': (0.0, -rear_open * cargo_k, 0.0)},
            'rear_door_r': {'rot': (0.0, rear_open * cargo_k, 0.0)},
            'steering': {'rot': (0.0, 0.0, steer)},
        }
        if has_siren:
            out['siren_l'] = {'rot': (0.0, spin_rad, 0.0)}
            out['siren_r'] = {'rot': (0.0, -spin_rad, 0.0)}
        else:
            out['beacon'] = {'rot': (0.0, spin_rad, 0.0)}
        for t in ('thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr'):
            out[t] = {'rot': (thrust, 0.0, 0.0)}
        return out

    clips = [
        _vehicle_clip(contract, 'Hover', 2.0, 6, lambda u, _t: pose(0, 0, lift=0.22 + 0.040 * math.sin(u * tau), thrust=math.radians(3.5 * math.sin(u * tau)))),
        _vehicle_clip(contract, 'Siren' if has_siren else 'Beacon', 1.2, 12, lambda u, _t: pose(0, 0, lift=0.22 + 0.036 * math.sin(u * tau), thrust=math.radians(3.5 * math.sin(u * tau)), spin_rad=u * tau * 2.0)),
        _vehicle_clip(contract, 'Drive', 1.6, 6, lambda u, _t: pose(0, 0, lift=0.26 + 0.025 * math.sin(u * tau * 2), pitch=math.radians(2.6), roll=math.radians(2.0 * math.sin(u * tau)), steer=math.radians(15.0 * math.sin(u * tau)), thrust=math.radians(-16.0))),
    ]
    if has_siren:
        clips.append(_vehicle_clip(contract, 'Pursuit', 1.2, 12, lambda u, _t: pose(0, 0, lift=0.28 + 0.022 * math.sin(u * tau * 2), pitch=math.radians(3.6), roll=math.radians(2.6 * math.sin(u * tau)), steer=math.radians(16.0 * math.sin(u * tau)), thrust=math.radians(-22.0), spin_rad=u * tau * 2.0)))
    clips.extend([
        _vehicle_clip(contract, 'Boost', 1.2, 12, lambda u, _t: pose(0, 0, lift=0.28 + 0.020 * math.sin(u * tau * 3), pitch=math.radians(4.4), thrust=math.radians(-24.0), spin_rad=u * tau * 2.0)),
        _vehicle_clip(contract, 'Opening', 0.85, 6, lambda u, _t: pose(_smooth_ease(u), _smooth_ease(u))),
        _vehicle_clip(contract, 'Open', 2.0, 1, lambda u, _t: pose(1, 1)),
        _vehicle_clip(contract, 'Close', 0.80, 6, lambda u, _t: pose(1 - _smooth_ease(u), 1 - _smooth_ease(u))),
        _vehicle_clip(contract, 'Door_L_Opening', 0.80, 6, lambda u, _t: pose(_smooth_ease(u), 0)),
        _vehicle_clip(contract, 'Door_L_Open', 2.0, 1, lambda u, _t: pose(1, 0)),
        _vehicle_clip(contract, 'Door_R_Opening', 0.80, 6, lambda u, _t: pose(0, _smooth_ease(u))),
        _vehicle_clip(contract, 'Door_R_Open', 2.0, 1, lambda u, _t: pose(0, 1)),
        _vehicle_clip(contract, 'Cargo_Opening', 0.90, 6, lambda u, _t: pose(0, 0, cargo_k=_smooth_ease(u))),
        _vehicle_clip(contract, 'Cargo_Open', 2.0, 1, lambda u, _t: pose(0, 0, cargo_k=1)),
        _vehicle_clip(contract, 'Cargo_Close', 0.85, 6, lambda u, _t: pose(0, 0, cargo_k=1 - _smooth_ease(u))),
    ])
    return clips


def _medic_van_clips(contract):
    return _hover_van_clips(contract, has_siren=True)


def _service_van_clips(contract):
    return _hover_van_clips(contract, has_siren=False)


# ---- 4 Additional Drivable Police & Service Vehicles ------------------------

def prop_swat_apc(part):
    """Drivable Tactical SWAT Hover APC with sloped armor, cab doors, hydraulic rear boarding ramp, turret & siren."""
    pod_x, pod_z = 0.84, 1.56
    joints = [
        'body', 'door_l', 'door_r', 'rear_ramp', 'turret', 'steering',
        'thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr',
        'siren_l', 'siren_r',
        'seat_driver', 'seat_passenger', 'entry_l', 'entry_r',
    ]
    parents = {j: 'body' for j in joints}
    parents['body'] = None
    contract = make_contract(joints, parents, {
        'body': [0.0, 0.56, 0.0],
        'door_l': [0.96, 0.86, 0.86], 'door_r': [-0.96, 0.86, 0.86],
        'rear_ramp': [0.0, 0.24, -2.32],
        'turret': [0.0, 2.20, -1.06],
        'steering': [0.38, 1.01, 0.37],
        'thruster_fl': [pod_x, 0.12, pod_z], 'thruster_fr': [-pod_x, 0.12, pod_z],
        'thruster_rl': [pod_x, 0.12, -pod_z], 'thruster_rr': [-pod_x, 0.12, -pod_z],
        'siren_l': [0.34, 2.24, 0.36], 'siren_r': [-0.34, 2.24, 0.36],
        'seat_driver': [0.38, 0.11, 0.28], 'seat_passenger': [-0.38, 0.11, 0.28],
        'entry_l': [1.54, 0.0, 0.02], 'entry_r': [-1.54, 0.0, 0.02],
    })
    armour = dict(belt_w=1.04, top_w=0.84, roof_w=0.70, belt=1.00, eave=1.94, roof=2.15)
    sh, frame = _Shell(wall=0.08, **armour), _Shell(wall=0.16, lintel=0.22, **armour)
    stripes = ((0.92, 0.08, 'skin'), (0.83, 0.05, 'eye'))

    with part.skinned(pk.rigid(body=1.0)):
        _car_cabin(part, w=1.60)
        part.box(V(0.0, 0.14, -1.44), (1.92, 0.16, 1.78), 'secondary', ao=-0.12)
        _fleet_front(part, sh, 'primary', tip=2.44, armoured=True)
        _fleet_arches(part, sh, pod_x, pod_z)
        # Battering ram bumper with red and blue strobes, and the nose light strip.
        part.box(V(0.0, 0.42, 2.50), (1.84, 0.24, 0.18), 'metal', corner=0.04, ao=0.04)
        for sx in (-0.64, 0.64):
            part.box(V(sx, 0.56, 2.56), (0.14, 0.38, 0.14), 'metal', ao=0.06)
        ram = cat.front(part, 2.59)
        ram.rect(0.32, 0.44, 0.24, 0.08, 'accent', lift=0.004)
        ram.rect(-0.32, 0.44, 0.24, 0.08, 'eye', lift=0.004)
        nf = cat.front(part, 2.442)
        nf.rect(0, 0.62, 1.24, 0.08, 'eye')
        for s in (-1, 1):
            nf.rect(s * 0.48, 0.62, 0.24, 0.08, 'skin', lift=0.006)
        # Sloped armour shell around the troop bay, dark ramp portal, livery stripes.
        sh.span(part, -2.22, -0.50, 'primary', ao=0.02)
        frame.span(part, -2.40, -2.22, 'secondary', ao=-0.06)
        sh.bands(part, -2.22, -0.50, lower=stripes)
        bk = cat.back(part, -2.40)
        for s in (-1, 1):
            # Applique skirt, firing ports with steel lips, unit marking, troop bench and tail lamp.
            part.box(V(s * 1.05, 0.48, -1.36), (0.08, 0.42, 1.74), 'secondary', ao=-0.08)
            up = sh.upper(part, s)
            for pz in (0.92, 1.80):
                up.rect(s * pz, 0.36, 0.34, 0.22, 'hair', lift=0.006)
                up.rect(s * pz, 0.20, 0.16, 0.07, 'metal', lift=0.006)
            up.word('SWAT', s * 1.36, 0.72, 0.20, 'skin')
            part.box(V(s * 0.68, 0.54, -1.42), (0.34, 0.12, 1.48), 'secondary', ao=-0.06)
            bk.rect(s * 0.96, 0.92, 0.10, 0.44, 'accent', lift=0.004)
        # Bay strip lamp, turret ring and the lightbar housing.
        part.box(V(0.0, 2.03, -1.42), (0.50, 0.04, 1.12), 'eye', ao=0.26)
        part.box(V(0.0, 2.18, -1.06), (0.74, 0.08, 0.74), 'metal', corner=0.06, ao=0.06)
        _add_lightbar_housing(part, 2.14, 0.36, width=1.22)

    with part.skinned(pk.rigid(steering=1.0)):
        _car_steering(part)

    # Armoured cab blast doors hinge at the A-pillar (±0.96, 0.86, +0.86).
    for name, s in (('door_l', 1), ('door_r', -1)):
        with part.skinned(pk.rigid(**{name: 1.0})):
            _fleet_door(part, s, sh, 'primary', bands=stripes, z1=0.84)

    # Hydraulic rear boarding ramp hinges at the floor edge (0, 0.24, -2.32). At -96 deg about X its lip is on the road.
    with part.skinned(pk.rigid(rear_ramp=1.0)):
        leaf = [(0.86, 0.24), (0.86, 1.00), (0.66, 1.90), (-0.66, 1.90), (-0.86, 1.00), (-0.86, 0.24)]
        cat.extrude(part, leaf, (0, 0, 0), X, Y, -2.37, -2.27, 'primary', ao=0.02)
        for ry, width in ((0.48, 1.46), (0.88, 1.46), (1.28, 1.32), (1.64, 1.16)):
            part.box(V(0.0, ry, -2.265), (width, 0.06, 0.03), 'metal', ao=0.06)
        part.box(V(0.0, 1.44, -2.375), (0.76, 0.34, 0.03), 'hair', ao=0.04)
        part.box(V(0.0, 0.92, -2.375), (1.48, 0.08, 0.025), 'skin', ao=0.14)
        part.box(V(0.0, 0.83, -2.375), (1.48, 0.05, 0.025), 'eye', ao=0.22)

    # Rooftop 360-deg spotlight and sensor turret.
    with part.skinned(pk.rigid(turret=1.0)):
        part.box(V(0.0, 2.34, -1.06), (0.56, 0.24, 0.62), 'secondary', corner=0.05, ao=-0.02)
        part.box(V(0.0, 2.38, -0.68), (0.28, 0.16, 0.26), 'metal', ao=0.08)
        part.box(V(0.0, 2.38, -0.54), (0.22, 0.11, 0.03), 'skin', ao=0.28)
        part.box(V(0.24, 2.38, -0.82), (0.12, 0.12, 0.32), 'metal', ao=0.10)
        part.box(V(-0.24, 2.40, -0.88), (0.10, 0.10, 0.22), 'eye', ao=0.26)

    with part.skinned(pk.rigid(siren_l=1.0)):
        _add_siren_rotor(part, 0.34, 2.24, 0.36, 'accent', phase_deg=0.0)
    with part.skinned(pk.rigid(siren_r=1.0)):
        _add_siren_rotor(part, -0.34, 2.24, 0.36, 'eye', phase_deg=90.0)

    _car_pods(part, pod_x, pod_z)
    return contract


def _swat_apc_clips(contract):
    cab_open = math.radians(74.0)
    ramp_open = math.radians(-96.0)
    tau = math.tau

    def pose(l_k, r_k, ramp_k=0.0, lift=0.0, pitch=0.0, roll=0.0, steer=0.0, thrust=0.0, siren_rad=0.0, turret_rad=0.0):
        out = {
            'body': {'pos': (0.0, lift, 0.0), 'rot': (pitch, 0.0, roll)},
            'door_l': {'rot': (0.0, -cab_open * l_k, 0.0)},
            'door_r': {'rot': (0.0, cab_open * r_k, 0.0)},
            'rear_ramp': {'rot': (ramp_open * ramp_k, 0.0, 0.0)},
            'turret': {'rot': (0.0, turret_rad, 0.0)},
            'steering': {'rot': (0.0, 0.0, steer)},
            'siren_l': {'rot': (0.0, siren_rad, 0.0)},
            'siren_r': {'rot': (0.0, -siren_rad, 0.0)},
        }
        for t in ('thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr'):
            out[t] = {'rot': (thrust, 0.0, 0.0)}
        return out

    return [
        _vehicle_clip(contract, 'Hover', 2.0, 6, lambda u, _t: pose(0, 0, lift=0.20 + 0.035 * math.sin(u * tau), thrust=math.radians(3.0 * math.sin(u * tau)))),
        _vehicle_clip(contract, 'Siren', 1.2, 10, lambda u, _t: pose(0, 0, lift=0.20 + 0.032 * math.sin(u * tau), siren_rad=u * tau * 2.0, turret_rad=math.radians(38.0 * math.sin(u * tau)))),
        _vehicle_clip(contract, 'Drive', 1.6, 6, lambda u, _t: pose(0, 0, lift=0.24 + 0.024 * math.sin(u * tau * 2), pitch=math.radians(2.2), roll=math.radians(1.8 * math.sin(u * tau)), steer=math.radians(14.0 * math.sin(u * tau)), thrust=math.radians(-15.0))),
        _vehicle_clip(contract, 'Pursuit', 1.2, 10, lambda u, _t: pose(0, 0, lift=0.26 + 0.020 * math.sin(u * tau * 2), pitch=math.radians(3.2), roll=math.radians(2.2 * math.sin(u * tau)), steer=math.radians(16.0 * math.sin(u * tau)), thrust=math.radians(-20.0), siren_rad=u * tau * 2.0, turret_rad=math.radians(28.0 * math.sin(u * tau)))),
        _vehicle_clip(contract, 'Boost', 1.2, 10, lambda u, _t: pose(0, 0, lift=0.27 + 0.018 * math.sin(u * tau * 3), pitch=math.radians(4.0), thrust=math.radians(-24.0), siren_rad=u * tau * 2.0)),
        _vehicle_clip(contract, 'Opening', 0.85, 6, lambda u, _t: pose(_smooth_ease(u), _smooth_ease(u))),
        _vehicle_clip(contract, 'Open', 2.0, 1, lambda u, _t: pose(1, 1)),
        _vehicle_clip(contract, 'Close', 0.80, 6, lambda u, _t: pose(1 - _smooth_ease(u), 1 - _smooth_ease(u))),
        _vehicle_clip(contract, 'Door_L_Opening', 0.80, 6, lambda u, _t: pose(_smooth_ease(u), 0)),
        _vehicle_clip(contract, 'Door_L_Open', 2.0, 1, lambda u, _t: pose(1, 0)),
        _vehicle_clip(contract, 'Door_R_Opening', 0.80, 6, lambda u, _t: pose(0, _smooth_ease(u))),
        _vehicle_clip(contract, 'Door_R_Open', 2.0, 1, lambda u, _t: pose(0, 1)),
        _vehicle_clip(contract, 'Ramp_Opening', 0.95, 6, lambda u, _t: pose(0, 0, ramp_k=_smooth_ease(u))),
        _vehicle_clip(contract, 'Ramp_Open', 2.0, 1, lambda u, _t: pose(0, 0, ramp_k=1)),
        _vehicle_clip(contract, 'Ramp_Close', 0.90, 6, lambda u, _t: pose(0, 0, ramp_k=1 - _smooth_ease(u))),
    ]


def prop_fire_rescue(part):
    """Drivable Cyber Fire Rescue Hover Engine with cab doors, chrome bays, sweeping water-cannon turret & siren."""
    pod_x, pod_z = 0.82, 1.56
    joints = [
        'body', 'door_l', 'door_r', 'turret', 'steering',
        'thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr',
        'siren_l', 'siren_r',
        'seat_driver', 'seat_passenger', 'entry_l', 'entry_r',
    ]
    parents = {j: 'body' for j in joints}
    parents['body'] = None
    contract = make_contract(joints, parents, {
        'body': [0.0, 0.56, 0.0],
        'door_l': [0.92, 0.86, 0.90], 'door_r': [-0.92, 0.86, 0.90],
        'turret': [0.0, 2.22, -1.26],
        'steering': [0.38, 1.01, 0.37],
        'thruster_fl': [pod_x, 0.12, pod_z], 'thruster_fr': [-pod_x, 0.12, pod_z],
        'thruster_rl': [pod_x, 0.12, -pod_z], 'thruster_rr': [-pod_x, 0.12, -pod_z],
        'siren_l': [0.34, 2.275, 0.44], 'siren_r': [-0.34, 2.275, 0.44],
        'seat_driver': [0.38, 0.11, 0.28], 'seat_passenger': [-0.38, 0.11, 0.28],
        'entry_l': [1.54, 0.0, 0.02], 'entry_r': [-1.54, 0.0, 0.02],
    })
    sh = _Shell()
    stripes = ((0.62, 0.12, 'skin'), (0.40, 0.24, 'secondary'))

    with part.skinned(pk.rigid(body=1.0)):
        _car_cabin(part, w=1.60)
        part.box(V(0.0, 0.14, -1.44), (1.88, 0.16, 1.76), 'secondary', ao=-0.12)
        # Blunt cab-over nose, chrome bumper, slatted grille, headlamps and amber markers.
        _fleet_front(part, sh, 'primary', tip=2.44, drop=(.04, .10, .16), pinch=(.03, .07, .13))
        _fleet_arches(part, sh, pod_x, pod_z)
        part.box(V(0.0, 0.36, 2.50), (1.88, 0.20, 0.18), 'metal', corner=0.04, ao=0.08)
        nf = cat.front(part, 2.442)
        nf.stripes(0, 0.54, 1.24, 0.22, role='metal', dark='secondary', n=6)
        for s in (-1, 1):
            nf.rect(s * 0.70, 0.54, 0.20, 0.12, 'skin', lift=0.008)
            nf.rect(s * 0.70, 0.69, 0.18, 0.06, 'accent', lift=0.008)
        # Solid rescue body: reflective stripes and chrome roll-up lockers on the tumblehome flanks.
        sh.span(part, -2.36, -0.50, 'primary', solid=True, ao=0.02)
        sh.bands(part, -2.36, -0.50, lower=stripes, upper=((0.88, 0.07, 'skin'),))
        for s in (-1, 1):
            up = sh.upper(part, s)
            for bz in (0.98, 1.88):
                up.rect(s * bz, 0.42, 0.74, 0.62, 'metal', lift=0.008)
                for k in (-1, 0, 1):
                    up.rect(s * bz, 0.42 + k * 0.16, 0.66, 0.02, 'secondary', lift=0.012)
        # Roof: white cab panel, ladder with rungs, foam tube, turret pedestal and the lightbar housing.
        cat.top(part, 2.18).rect(0, -0.10, 1.36, 1.00, 'skin', lift=0.004)
        for x in (0.40, 0.64):
            part.box(V(x, 2.215, -1.36), (0.04, 0.07, 1.90), 'metal', ao=0.10)
        rungs = cat.top(part, 2.235)
        for k in range(6):
            rungs.rect(0.52, 0.56 + k * 0.32, 0.20, 0.04, 'metal', lift=0)
        cat.cyl(part, (-0.52, 2.25, -2.24), (-0.52, 2.25, -0.56), 0.07, 'metal', n=6)
        part.box(V(0.0, 2.21, -1.26), (0.58, 0.08, 0.58), 'metal', corner=0.06, ao=0.06)
        _add_lightbar_housing(part, 2.18, 0.44, width=1.26)
        # Rear: chrome step deck, pump panel with screen, hose bay and tail lamps.
        part.box(V(0.0, 0.28, -2.44), (1.88, 0.14, 0.26), 'metal', corner=0.03, ao=0.06)
        bk = cat.back(part, -2.36)
        bk.rect(0, 1.14, 1.28, 1.10, 'metal', lift=0.004)
        bk.rect(0, 1.36, 0.64, 0.36, 'eye', lift=0.008)
        bk.rect(0, 0.80, 0.94, 0.22, 'secondary', lift=0.008)
        for s in (-1, 1):
            bk.rect(s * 0.90, 0.80, 0.10, 0.50, 'accent', lift=0.004)

    with part.skinned(pk.rigid(steering=1.0)):
        _car_steering(part)

    # Cab doors hinge at the A-pillar (±0.92, 0.86, +0.90).
    for name, s in (('door_l', 1), ('door_r', -1)):
        with part.skinned(pk.rigid(**{name: 1.0})):
            _fleet_door(part, s, sh, 'primary', bands=stripes, mirror='metal')

    # Rooftop sweeping cryo and water cannon monitor turret.
    with part.skinned(pk.rigid(turret=1.0)):
        part.box(V(0.0, 2.38, -1.26), (0.44, 0.26, 0.48), 'metal', corner=0.04, ao=0.06)
        part.box(V(0.0, 2.48, -1.04), (0.24, 0.20, 0.34), 'primary', ao=0.06)
        with part.placed(Matrix.Translation(V(0.0, 2.58, -0.62)) @ Matrix.Rotation(math.radians(-14.0), 4, 'X')):
            part.tube([V(0.0, 0.0, -0.32), V(0.0, 0.0, 0.42)], [0.095, 0.068], 6, 'metal', up=Y, cap_end=True, ao=0.12)
            part.tube([V(0.0, 0.0, 0.34), V(0.0, 0.0, 0.48)], [0.082, 0.088], 6, 'eye', up=Y, cap_end=True, ao=0.28)

    with part.skinned(pk.rigid(siren_l=1.0)):
        _add_siren_rotor(part, 0.34, 2.275, 0.44, 'accent', phase_deg=0.0)
    with part.skinned(pk.rigid(siren_r=1.0)):
        _add_siren_rotor(part, -0.34, 2.275, 0.44, 'skin', phase_deg=90.0)

    _car_pods(part, pod_x, pod_z)
    return contract


def _fire_rescue_clips(contract):
    cab_open = math.radians(76.0)
    tau = math.tau

    def pose(l_k, r_k, lift=0.0, pitch=0.0, roll=0.0, steer=0.0, thrust=0.0, siren_rad=0.0, turret_rad=0.0):
        out = {
            'body': {'pos': (0.0, lift, 0.0), 'rot': (pitch, 0.0, roll)},
            'door_l': {'rot': (0.0, -cab_open * l_k, 0.0)},
            'door_r': {'rot': (0.0, cab_open * r_k, 0.0)},
            'turret': {'rot': (0.0, turret_rad, 0.0)},
            'steering': {'rot': (0.0, 0.0, steer)},
            'siren_l': {'rot': (0.0, siren_rad, 0.0)},
            'siren_r': {'rot': (0.0, -siren_rad, 0.0)},
        }
        for t in ('thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr'):
            out[t] = {'rot': (thrust, 0.0, 0.0)}
        return out

    return [
        _vehicle_clip(contract, 'Hover', 2.0, 8, lambda u, _t: pose(0, 0, lift=0.20 + 0.036 * math.sin(u * tau), thrust=math.radians(3.0 * math.sin(u * tau)))),
        _vehicle_clip(contract, 'Siren', 1.2, 14, lambda u, _t: pose(0, 0, lift=0.20 + 0.032 * math.sin(u * tau), siren_rad=u * tau * 2.0)),
        _vehicle_clip(contract, 'Rescue', 2.0, 14, lambda u, _t: pose(0, 0, lift=0.20 + 0.025 * math.sin(u * tau * 2), siren_rad=u * tau * 3.0, turret_rad=math.radians(52.0 * math.sin(u * tau)))),
        _vehicle_clip(contract, 'Drive', 1.6, 8, lambda u, _t: pose(0, 0, lift=0.24 + 0.024 * math.sin(u * tau * 2), pitch=math.radians(2.4), roll=math.radians(1.8 * math.sin(u * tau)), steer=math.radians(15.0 * math.sin(u * tau)), thrust=math.radians(-16.0))),
        _vehicle_clip(contract, 'Pursuit', 1.2, 14, lambda u, _t: pose(0, 0, lift=0.26 + 0.020 * math.sin(u * tau * 2), pitch=math.radians(3.4), roll=math.radians(2.4 * math.sin(u * tau)), steer=math.radians(16.0 * math.sin(u * tau)), thrust=math.radians(-22.0), siren_rad=u * tau * 2.0)),
        _vehicle_clip(contract, 'Boost', 1.2, 14, lambda u, _t: pose(0, 0, lift=0.27 + 0.018 * math.sin(u * tau * 3), pitch=math.radians(4.2), thrust=math.radians(-24.0), siren_rad=u * tau * 2.0)),
        _vehicle_clip(contract, 'Opening', 0.85, 8, lambda u, _t: pose(_smooth_ease(u), _smooth_ease(u))),
        _vehicle_clip(contract, 'Open', 2.0, 1, lambda u, _t: pose(1, 1)),
        _vehicle_clip(contract, 'Close', 0.80, 8, lambda u, _t: pose(1 - _smooth_ease(u), 1 - _smooth_ease(u))),
        _vehicle_clip(contract, 'Door_L_Opening', 0.80, 8, lambda u, _t: pose(_smooth_ease(u), 0)),
        _vehicle_clip(contract, 'Door_L_Open', 2.0, 1, lambda u, _t: pose(1, 0)),
        _vehicle_clip(contract, 'Door_R_Opening', 0.80, 8, lambda u, _t: pose(0, _smooth_ease(u))),
        _vehicle_clip(contract, 'Door_R_Open', 2.0, 1, lambda u, _t: pose(0, 1)),
    ]


def prop_tow_truck(part):
    """Drivable Cyber Recovery Tow Hover Truck with forward cab doors, flatbed deck, hydraulic tow boom & amber beacons."""
    pod_x, pod_z = 0.80, 1.56
    joints = [
        'body', 'door_l', 'door_r', 'tow_boom', 'tow_hook', 'steering',
        'thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr',
        'beacon_l', 'beacon_r',
        'seat_driver', 'seat_passenger', 'entry_l', 'entry_r',
    ]
    parents = {j: 'body' for j in joints}
    parents['body'] = None
    parents['tow_hook'] = 'tow_boom'
    contract = make_contract(joints, parents, {
        'body': [0.0, 0.54, 0.0],
        'door_l': [0.92, 0.86, 0.90], 'door_r': [-0.92, 0.86, 0.90],
        'tow_boom': [0.0, 0.86, -0.78], 'tow_hook': [0.0, 1.48, -2.34],
        'steering': [0.38, 1.01, 0.37],
        'thruster_fl': [pod_x, 0.12, pod_z], 'thruster_fr': [-pod_x, 0.12, pod_z],
        'thruster_rl': [pod_x, 0.12, -pod_z], 'thruster_rr': [-pod_x, 0.12, -pod_z],
        'beacon_l': [0.34, 2.275, 0.24], 'beacon_r': [-0.34, 2.275, 0.24],
        'seat_driver': [0.38, 0.11, 0.28], 'seat_passenger': [-0.38, 0.11, 0.28],
        'entry_l': [1.54, 0.0, 0.02], 'entry_r': [-1.54, 0.0, 0.02],
    })
    sh = _Shell()
    stripes = ((0.74, 0.08, 'accent'), (0.42, 0.28, 'secondary'))

    with part.skinned(pk.rigid(body=1.0)):
        _car_cabin(part, w=1.60)
        _fleet_front(part, sh, 'primary')
        _fleet_arches(part, sh, pod_x, pod_z)
        # Recovery bull-bar, bumper and the headlight strip.
        part.box(V(0.0, 0.36, 2.44), (1.80, 0.18, 0.18), 'secondary', corner=0.04, ao=-0.06)
        part.box(V(0.0, 0.56, 2.50), (1.28, 0.08, 0.08), 'metal', ao=0.08)
        for sx in (-0.58, 0.58):
            part.box(V(sx, 0.48, 2.48), (0.08, 0.28, 0.10), 'metal', ao=0.06)
        nf = cat.front(part, 2.382)
        nf.rect(0, 0.56, 1.30, 0.07, 'eye')
        for s in (-1, 1):
            nf.rect(s * 0.48, 0.56, 0.28, 0.07, 'skin', lift=0.006)
        # Closed cab back wall with a rear window.
        sh.span(part, -0.62, -0.50, 'primary', solid=True, ao=-0.02)
        cat.back(part, -0.62).rect(0, 1.50, 1.30, 0.58, 'hair', lift=0.004)
        # Low flatbed recovery deck, side rails, guide strips, headache gantry, toolbox and hazard tail board.
        part.box(V(0.0, 0.36, -1.52), (1.92, 0.22, 1.84), 'metal', corner=0.03, ao=-0.04)
        part.box(V(0.0, 0.48, -1.52), (1.68, 0.04, 1.72), 'secondary', ao=-0.10)
        for s in (-1, 1):
            part.box(V(s * 0.92, 0.62, -1.52), (0.12, 0.32, 1.82), 'primary', corner=0.03, ao=0.04)
            part.box(V(s * 0.985, 0.62, -1.52), (0.03, 0.08, 1.66), 'accent', ao=0.22)
            part.box(V(s * 0.72, 0.51, -1.52), (0.06, 0.03, 1.64), 'eye', ao=0.24)
            part.box(V(s * 0.76, 1.24, -0.68), (0.12, 1.54, 0.12), 'metal', ao=0.06)
            part.box(V(s * 0.82, 0.52, -2.445), (0.24, 0.14, 0.04), 'accent', ao=0.26)
        part.box(V(0.0, 1.98, -0.68), (1.64, 0.12, 0.12), 'metal', ao=0.08)
        part.box(V(0.0, 0.63, -0.86), (0.64, 0.30, 0.44), 'secondary', corner=0.04, ao=-0.04)
        cat.back(part, -2.442).stripes(0, 0.34, 1.34, 0.16, role='accent', dark='secondary', n=7)
        _add_lightbar_housing(part, 2.18, 0.24, width=1.22)

    with part.skinned(pk.rigid(steering=1.0)):
        _car_steering(part)

    # Cab doors hinge at the A-pillar (±0.92, 0.86, +0.90).
    for name, s in (('door_l', 1), ('door_r', -1)):
        with part.skinned(pk.rigid(**{name: 1.0})):
            _fleet_door(part, s, sh, 'primary', bands=stripes)

    # Hydraulic recovery boom hinges at (0, 0.86, -0.78). A +X rotation raises the head.
    with part.skinned(pk.rigid(tow_boom=1.0)):
        cat.cyl(part, (-0.26, 0.86, -0.78), (0.26, 0.86, -0.78), 0.10, 'metal', n=6)
        for sx in (-0.20, 0.20):
            part.prism(V(sx, 0.86, -0.78), V(sx * 0.65, 1.54, -2.32), 0.085, 0.068, 4, 'primary', ao=0.06)
            part.prism(V(sx * 0.8, 0.74, -1.04), V(sx * 0.7, 1.18, -1.78), 0.042, 0.038, 4, 'metal', ao=0.10)
        part.box(V(0.0, 1.54, -2.32), (0.64, 0.16, 0.24), 'metal', corner=0.03, ao=0.08)
        part.box(V(0.0, 1.62, -2.32), (0.44, 0.06, 0.08), 'accent', ao=0.26)
    # Hanging recovery cable and the tow grapple bar. The hook joint turns against the boom, so the cable stays plumb.
    with part.skinned(pk.rigid(tow_hook=1.0)):
        part.prism(V(0.0, 1.48, -2.34), V(0.0, 0.96, -2.34), 0.022, 0.022, 4, 'secondary', up=Z)
        part.box(V(0.0, 0.92, -2.34), (0.58, 0.10, 0.12), 'metal', ao=0.08)
        for sx in (-0.24, 0.24):
            part.box(V(sx, 0.82, -2.34), (0.07, 0.14, 0.10), 'accent', ao=0.14)

    with part.skinned(pk.rigid(beacon_l=1.0)):
        _add_siren_rotor(part, 0.34, 2.275, 0.24, 'accent', phase_deg=0.0)
    with part.skinned(pk.rigid(beacon_r=1.0)):
        _add_siren_rotor(part, -0.34, 2.275, 0.24, 'accent', phase_deg=90.0)

    _car_pods(part, pod_x, pod_z)
    return contract


def _tow_truck_clips(contract):
    cab_open = math.radians(76.0)
    boom_up = math.radians(32.0)
    tau = math.tau

    def pose(l_k, r_k, boom_k=0.0, lift=0.0, pitch=0.0, roll=0.0, steer=0.0, thrust=0.0, spin_rad=0.0):
        out = {
            'body': {'pos': (0.0, lift, 0.0), 'rot': (pitch, 0.0, roll)},
            'door_l': {'rot': (0.0, -cab_open * l_k, 0.0)},
            'door_r': {'rot': (0.0, cab_open * r_k, 0.0)},
            'tow_boom': {'rot': (boom_up * boom_k, 0.0, 0.0)},
            'tow_hook': {'rot': (-boom_up * boom_k, 0.0, 0.0)},
            'steering': {'rot': (0.0, 0.0, steer)},
            'beacon_l': {'rot': (0.0, spin_rad, 0.0)},
            'beacon_r': {'rot': (0.0, -spin_rad, 0.0)},
        }
        for t in ('thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr'):
            out[t] = {'rot': (thrust, 0.0, 0.0)}
        return out

    return [
        _vehicle_clip(contract, 'Hover', 2.0, 8, lambda u, _t: pose(0, 0, lift=0.20 + 0.036 * math.sin(u * tau), thrust=math.radians(3.0 * math.sin(u * tau)))),
        _vehicle_clip(contract, 'Beacon', 1.2, 14, lambda u, _t: pose(0, 0, lift=0.20 + 0.032 * math.sin(u * tau), spin_rad=u * tau * 2.0)),
        _vehicle_clip(contract, 'Drive', 1.6, 8, lambda u, _t: pose(0, 0, lift=0.24 + 0.024 * math.sin(u * tau * 2), pitch=math.radians(2.4), roll=math.radians(1.8 * math.sin(u * tau)), steer=math.radians(15.0 * math.sin(u * tau)), thrust=math.radians(-16.0))),
        _vehicle_clip(contract, 'Boost', 1.2, 14, lambda u, _t: pose(0, 0, lift=0.27 + 0.018 * math.sin(u * tau * 3), pitch=math.radians(4.2), thrust=math.radians(-24.0), spin_rad=u * tau * 2.0)),
        _vehicle_clip(contract, 'Opening', 0.85, 8, lambda u, _t: pose(_smooth_ease(u), _smooth_ease(u))),
        _vehicle_clip(contract, 'Open', 2.0, 1, lambda u, _t: pose(1, 1)),
        _vehicle_clip(contract, 'Close', 0.80, 8, lambda u, _t: pose(1 - _smooth_ease(u), 1 - _smooth_ease(u))),
        _vehicle_clip(contract, 'Door_L_Opening', 0.80, 8, lambda u, _t: pose(_smooth_ease(u), 0)),
        _vehicle_clip(contract, 'Door_L_Open', 2.0, 1, lambda u, _t: pose(1, 0)),
        _vehicle_clip(contract, 'Door_R_Opening', 0.80, 8, lambda u, _t: pose(0, _smooth_ease(u))),
        _vehicle_clip(contract, 'Door_R_Open', 2.0, 1, lambda u, _t: pose(0, 1)),
        _vehicle_clip(contract, 'Boom_Raising', 0.95, 8, lambda u, _t: pose(0, 0, boom_k=_smooth_ease(u), spin_rad=u * tau)),
        _vehicle_clip(contract, 'Boom_Up', 2.0, 1, lambda u, _t: pose(0, 0, boom_k=1)),
        _vehicle_clip(contract, 'Boom_Lowering', 0.90, 8, lambda u, _t: pose(0, 0, boom_k=1 - _smooth_ease(u), spin_rad=u * tau)),
    ]


def prop_police_bike(part):
    """Drivable Patrol Interceptor Hover Bike with lofted white fairing, panniers, radio box & twin-rotor siren mast."""
    contract = make_contract(
        ['body', 'handlebars', 'thruster_f', 'thruster_r', 'siren_l', 'siren_r', 'seat_driver', 'seat_passenger', 'entry_l'],
        {'body': None, 'handlebars': 'body', 'thruster_f': 'body', 'thruster_r': 'body',
         'siren_l': 'body', 'siren_r': 'body', 'seat_driver': 'body', 'seat_passenger': 'body', 'entry_l': 'body'},
        {'body': [0.0, 0.56, 0.0], 'handlebars': [0.0, 0.99, 0.38], 'thruster_f': [0.0, 0.085, 0.74],
         'thruster_r': [0.0, 0.10, -0.76], 'siren_l': [0.14, 1.18, -0.92], 'siren_r': [-0.14, 1.18, -0.92],
         'seat_driver': [0.0, 0.04, 0.0], 'seat_passenger': [0.0, 0.10, -0.52], 'entry_l': [0.86, 0.0, -0.10]})

    with part.skinned(pk.rigid(body=1.0)):
        # Patrol fuselage. It is 0.26 m wide where the legs of Bike_Ride_Loop pass.
        cat.hull(part, [
            (-1.12, .40, .54, .11, .10, .03), (-0.86, .32, .60, .14, .12, .04), (-0.30, .30, .58, .13, .12, .04),
            (0.36, .30, .58, .13, .12, .04), (0.62, .28, .72, .24, .18, .05), (0.98, .32, .62, .20, .14, .05),
            (1.22, .38, .50, .09, .07, .02),
        ], 'primary')
        # White patrol fairing: one lofted cowl that wraps the nose. Headlight, pursuit strobes and tail lamp.
        cat.hull(part, [(0.40, .50, .68, .15, .12, .03), (0.66, .48, .78, .25, .17, .05), (0.98, .44, .68, .21, .14, .04),
                        (1.20, .42, .55, .11, .07, .02)], 'skin')
        part.box(V(0.0, 0.485, 1.21), (0.14, 0.06, 0.03), 'eye', ao=0.28)
        part.box(V(0.19, 0.55, 1.00), (0.10, 0.06, 0.05), 'accent', ao=0.28)
        part.box(V(-0.19, 0.55, 1.00), (0.10, 0.06, 0.05), 'eye', ao=0.28)
        part.box(V(0.0, 0.48, -1.125), (0.18, 0.07, 0.03), 'accent', ao=0.26)
        # Pod yokes and struts.
        for z, top in ((0.74, 0.31), (-0.76, 0.33)):
            part.box(V(0.0, (0.13 + top) / 2, z), (0.12, top - 0.13, 0.14), 'secondary', ao=-0.10)
            for s in (-1, 1):
                part.prism(V(s * 0.12, 0.34, z - 0.16), V(s * 0.05, 0.19, z), 0.024, 0.022, 4, 'metal')
                part.prism(V(s * 0.12, 0.34, z + 0.16), V(s * 0.05, 0.19, z), 0.024, 0.022, 4, 'metal')
        for s in (-1, 1):
            # Leg-shield canards, white panniers with red and blue stripes, footboards and hangers.
            _plate3(part, (s * 0.22, 0.54, 0.46), (s * 0.20, 0.46, 0.98), (s * 0.37, 0.27, 0.64), 0.03 * s, 'skin')
            part.box(V(s * 0.26, 0.50, -0.70), (0.18, 0.28, 0.56), 'skin', corner=0.04, ao=0.06)
            part.box(V(s * 0.355, 0.53, -0.70), (0.02, 0.05, 0.48), 'accent', ao=0.24)
            part.box(V(s * 0.355, 0.47, -0.70), (0.02, 0.04, 0.48), 'eye', ao=0.24)
            part.box(V(s * 0.26, 0.190, -0.18), (0.18, 0.036, 0.18), 'metal')
            part.box(V(s * 0.155, 0.26, -0.18), (0.07, 0.16, 0.08), 'metal')
            # A-frame siren mast legs.
            part.prism(V(s * 0.11, 0.78, -1.00), V(s * 0.05, 1.11, -0.93), 0.026, 0.020, 4, 'metal')
        # Saddles, steering neck and the pursuit windscreen.
        part.box(V(0.0, 0.575, -0.20), (0.24, 0.09, 0.48), 'secondary', bevel=0.02, ao=-0.02)
        part.box(V(0.0, 0.635, -0.64), (0.24, 0.09, 0.36), 'secondary', bevel=0.02)
        part.prism(V(0.0, 0.56, 0.54), V(0.0, 0.98, 0.42), 0.055, 0.042, 6, 'metal')
        with part.placed(Matrix.Translation(V(0.0, 0.94, 0.60)) @ Matrix.Rotation(math.radians(-30.0), 4, 'X')):
            part.box(V(0.0, 0.0, 0.0), (0.44, 0.44, 0.03), 'hair')
            part.box(V(0.0, -0.15, 0.018), (0.36, 0.04, 0.012), 'eye', ao=0.24)
        # Radio box behind the pillion. It carries the mast and the twin lightbar bridge.
        part.box(V(0.0, 0.68, -1.00), (0.30, 0.22, 0.20), 'skin', corner=0.04, ao=0.06)
        part.box(V(0.0, 0.70, -1.105), (0.20, 0.05, 0.012), 'accent', ao=0.26)
        part.box(V(0.0, 1.11, -0.92), (0.44, 0.04, 0.16), 'metal', corner=0.02)
        part.box(V(0.0, 1.25, -0.92), (0.42, 0.025, 0.14), 'metal', corner=0.02)

    with part.skinned(pk.rigid(handlebars=1.0)):
        part.prism(V(0.0, 0.86, 0.44), V(0.0, 0.99, 0.40), 0.035, 0.030, 6, 'metal')
        part.box(V(0.0, 0.99, 0.39), (0.68, 0.042, 0.052), 'metal')
        for s in (-1, 1):
            part.box(V(s * 0.34, 0.99, 0.35), (0.14, 0.044, 0.044), 'secondary')

    with part.skinned(pk.rigid(thruster_f=1.0)):
        _add_repulsor_pod(part, 0.0, 0.74, r=0.27, h=0.17, scale_z=0.80)
    with part.skinned(pk.rigid(thruster_r=1.0)):
        _add_repulsor_pod(part, 0.0, -0.76, r=0.25, h=0.20, scale_z=0.88)

    with part.skinned(pk.rigid(siren_l=1.0)):
        with part.placed(Matrix.Translation(V(0.14, 1.18, -0.92))):
            part.box(V(0.0, 0.0, 0.0), (0.07, 0.095, 0.12), 'accent', ao=0.28)
            part.box(V(0.0, 0.0, 0.0), (0.09, 0.088, 0.045), 'secondary', ao=-0.12)
    with part.skinned(pk.rigid(siren_r=1.0)):
        with part.placed(Matrix.Translation(V(-0.14, 1.18, -0.92)) @ Matrix.Rotation(math.radians(90.0), 4, 'Y')):
            part.box(V(0.0, 0.0, 0.0), (0.07, 0.095, 0.12), 'eye', ao=0.28)
            part.box(V(0.0, 0.0, 0.0), (0.09, 0.088, 0.045), 'secondary', ao=-0.12)
    return contract


def _police_bike_clips(contract):
    tau, rad = math.tau, math.radians

    def pose(lift=0.28, pitch=0.0, roll=0.0, steer=0.0, tf=0.0, tr=0.0, siren_rad=0.0):
        return {
            'body': {'pos': (0.0, lift, 0.0), 'rot': (pitch, 0.0, roll)},
            'handlebars': {'rot': (0.0, steer, 0.0)},
            'thruster_f': {'rot': (tf, 0.0, 0.0)},
            'thruster_r': {'rot': (tr, 0.0, 0.0)},
            'siren_l': {'rot': (0.0, siren_rad, 0.0)},
            'siren_r': {'rot': (0.0, -siren_rad, 0.0)},
        }

    return [
        _vehicle_clip(contract, 'Hover', 2.0, 12, lambda u, _t: pose(lift=0.28 + 0.05 * math.sin(u * tau), tf=rad(5.0 * math.sin(u * tau)), tr=rad(5.0 * math.sin(u * tau)))),
        _vehicle_clip(contract, 'Siren', 1.2, 16, lambda u, _t: pose(lift=0.28 + 0.045 * math.sin(u * tau), tf=rad(5.0 * math.sin(u * tau)), tr=rad(5.0 * math.sin(u * tau)), siren_rad=u * tau * 2.0)),
        _vehicle_clip(contract, 'Drive', 1.4, 14, lambda u, _t: pose(lift=0.32 + 0.032 * math.sin(u * tau * 2), pitch=rad(4.5), roll=rad(4.0 * math.sin(u * tau)), steer=rad(6.0 * math.sin(u * tau)), tf=rad(-20.0), tr=rad(-22.0))),
        _vehicle_clip(contract, 'Pursuit', 1.2, 16, lambda u, _t: pose(lift=0.34 + 0.028 * math.sin(u * tau * 2), pitch=rad(5.5), roll=rad(5.0 * math.sin(u * tau)), steer=rad(7.0 * math.sin(u * tau)), tf=rad(-24.0), tr=rad(-26.0), siren_rad=u * tau * 2.0)),
        _vehicle_clip(contract, 'Lean_L', 1.4, 14, lambda u, _t: pose(lift=0.36, pitch=rad(4.0), roll=rad(20.0 + 3.0 * math.sin(u * tau)), steer=rad(10.0), tf=rad(-18.0), tr=rad(-20.0), siren_rad=u * tau * 2.0)),
        _vehicle_clip(contract, 'Lean_R', 1.4, 14, lambda u, _t: pose(lift=0.36, pitch=rad(4.0), roll=rad(-20.0 - 3.0 * math.sin(u * tau)), steer=rad(-10.0), tf=rad(-18.0), tr=rad(-20.0), siren_rad=u * tau * 2.0)),
        _vehicle_clip(contract, 'Boost', 1.0, 16, lambda u, _t: pose(lift=0.40 + 0.025 * math.sin(u * tau * 3), pitch=rad(7.5), tf=rad(-30.0), tr=rad(-34.0), siren_rad=u * tau * 2.0)),
    ]


def _hover_coupe_clips(contract):
    lift_rx, cant = math.radians(80.0), math.radians(10.0)

    def pose(l_k, r_k, lift=0.0, pitch=0.0, roll=0.0, steer=0.0, thrust=0.0):
        out = {'body': {'pos': (0.0, lift, 0.0), 'rot': (pitch, 0.0, roll)}, 'steering': {'rot': (0.0, 0.0, steer)}}
        for name, k, s in (('door_l', l_k, 1), ('door_r', r_k, -1)):
            v = _smooth_ease(max(0.0, (k - 0.18) / 0.82))
            out[name] = {'pos': (s * 0.14 * _smooth_ease(min(1.0, k * 2.2)), 0.0, 0.0), 'rot': (lift_rx * v, 0.0, -s * cant * v)}
        for t in ('thruster_fl', 'thruster_fr', 'thruster_rl', 'thruster_rr'):
            out[t] = {'rot': (thrust, 0.0, 0.0)}
        return out

    tau = math.tau
    return [
        sample_prop_clip(contract, 'Hover', 2.0, 16, lambda u, _t: pose(0, 0, lift=0.22 + 0.045 * math.sin(u * tau), thrust=math.radians(4.0 * math.sin(u * tau)))),
        sample_prop_clip(contract, 'Drive', 1.6, 16, lambda u, _t: pose(0, 0, lift=0.27 + 0.030 * math.sin(u * tau * 2), pitch=math.radians(3.4), roll=math.radians(2.8 * math.sin(u * tau)), steer=math.radians(18.0 * math.sin(u * tau)), thrust=math.radians(-18.0))),
        sample_prop_clip(contract, 'Boost', 1.2, 16, lambda u, _t: pose(0, 0, lift=0.30 + 0.020 * math.sin(u * tau * 3), pitch=math.radians(5.2), thrust=math.radians(-28.0))),
        sample_prop_clip(contract, 'Opening', 0.85, 24, lambda u, _t: pose(_smooth_ease(u), _smooth_ease(u))),
        sample_prop_clip(contract, 'Open', 2.0, 1, lambda u, _t: pose(1, 1)),
        sample_prop_clip(contract, 'Close', 0.80, 24, lambda u, _t: pose(1 - _smooth_ease(u), 1 - _smooth_ease(u))),
        sample_prop_clip(contract, 'Door_L_Opening', 0.80, 24, lambda u, _t: pose(_smooth_ease(u), 0)),
        sample_prop_clip(contract, 'Door_L_Open', 2.0, 1, lambda u, _t: pose(1, 0)),
        sample_prop_clip(contract, 'Door_R_Opening', 0.80, 24, lambda u, _t: pose(0, _smooth_ease(u))),
        sample_prop_clip(contract, 'Door_R_Open', 2.0, 1, lambda u, _t: pose(0, 1)),
    ]


def prop_cyber_bike(part):
    """Drivable Viper Street Speeder Bike with continuous chassis, peg bar, axle hubs, open-spoke rims & sockets."""
    contract = make_contract(
        ['body', 'fork', 'wheel_front', 'wheel_rear', 'kickstand', 'seat_driver', 'entry_l'],
        {'body': None, 'fork': 'body', 'wheel_front': 'fork', 'wheel_rear': 'body', 'kickstand': 'body',
         'seat_driver': 'body', 'entry_l': 'body'},
        {'body': [0.0, 0.56, 0.0], 'fork': [0.0, 0.86, 0.50], 'wheel_front': [0.0, 0.32, 0.82],
         'wheel_rear': [0.0, 0.34, -0.78], 'kickstand': [0.14, 0.24, -0.06], 'seat_driver': [0.0, 0.025, 0.0],
         'entry_l': [0.84, -0.015, -0.14]})
    with part.skinned(pk.rigid(body=1.0)):
        # Power block, belly pan and the one-piece peg bar that passes through the pan.
        part.box(V(0.0, 0.40, 0.03), (0.24, 0.30, 0.74), 'secondary', bevel=0.03, ao=-0.06)
        part.box(V(0.0, 0.21, -0.10), (0.26, 0.12, 0.42), 'metal', ao=-0.10)
        part.box(V(0.0, 0.175, -0.18), (0.70, 0.032, 0.07), 'metal')
        for s in (-1, 1):
            for k in range(3):
                part.box(V(s * 0.125, 0.40, -0.16 + k * 0.17), (0.02, 0.16, 0.10), 'eye', ao=0.20)
            # Swingarm struts and the pivot plate that joins them to the frame.
            part.prism(V(s * 0.165, 0.38, -0.34), V(s * 0.165, 0.34, -0.78), 0.026, 0.024, 4, 'metal')
            part.prism(V(s * 0.185, 0.46, -0.32), V(s * 0.195, 0.70, -0.80), 0.030, 0.026, 4, 'metal')
        part.box(V(0.0, 0.41, -0.33), (0.46, 0.16, 0.10), 'metal')
        # Tank, steering head, saddle and the tail that climbs from the saddle.
        cat.hull(part, [(0.00, .52, .70, .125, .115, .03), (0.24, .50, .77, .135, .12, .04), (0.46, .54, .82, .13, .10, .04)], 'primary')
        part.box(V(0.0, 0.80, 0.48), (0.10, 0.22, 0.10), 'metal')
        part.box(V(0.0, 0.560, -0.22), (0.24, 0.09, 0.48), 'secondary', bevel=0.02, ao=-0.02)
        cat.hull(part, [(-0.40, .50, .60, .12, .11, .03), (-0.62, .68, .80, .14, .12, .04), (-0.94, .72, .84, .12, .09, .03)], 'primary')
        part.box(V(0.0, 0.79, -0.955), (0.18, 0.05, 0.03), 'eye', ao=0.24)
        cat.top(part, 0.801).rect(0, 0.70, 0.12, 0.20, 'accent')
        # Side exhaust on the right.
        part.prism(V(-0.15, 0.30, -0.10), V(-0.20, 0.52, -0.66), 0.035, 0.045, 6, 'metal')
        cat.back(part, -0.662).disc(0.20, 0.52, 0.03, 'eye', n=6, lift=0)

    with part.skinned(pk.rigid(fork=1.0)):
        for s in (-1, 1):
            part.prism(V(s * 0.145, 0.88, 0.50), V(s * 0.145, 0.32, 0.82), 0.028, 0.024, 4, 'metal')
        part.box(V(0.0, 0.86, 0.62), (0.34, 0.24, 0.34), 'primary', bevel=0.035, taper=0.76, ao=0.04)
        part.box(V(0.0, 0.84, 0.80), (0.26, 0.07, 0.05), 'eye', ao=0.28)
        part.box(V(0.0, 0.672, 0.70), (0.33, 0.03, 0.22), 'primary')
        part.box(V(0.0, 0.640, 0.895), (0.20, 0.03, 0.20), 'primary', right=X, up=V(0, 1, 0.42))
        with part.placed(Matrix.Translation(V(0.0, 1.04, 0.60)) @ Matrix.Rotation(math.radians(-35.0), 4, 'X')):
            part.box(V(0, 0, 0), (0.26, 0.16, 0.02), 'hair')
        part.box(V(0.0, 0.985, 0.47), (0.08, 0.06, 0.16), 'metal')
        part.box(V(0.0, 0.99, 0.395), (0.68, 0.042, 0.060), 'metal')
        for s in (-1, 1):
            part.box(V(s * 0.34, 0.99, 0.36), (0.14, 0.044, 0.044), 'secondary')

    with part.skinned(pk.rigid(wheel_front=1.0)):
        _wheel(part, 0.82, 0.32, 0.09)
    with part.skinned(pk.rigid(wheel_rear=1.0)):
        _wheel(part, -0.78, 0.34, 0.11)
    with part.skinned(pk.rigid(kickstand=1.0)):
        part.prism(V(0.13, 0.25, -0.06), V(0.26, 0.048, -0.14), 0.020, 0.016, 5, 'metal')
    return contract


def _cyber_bike_clips(contract):
    stand_up = (math.radians(78.0), 0.0, math.radians(-18.0))
    tau, h, hw = math.tau, 0.56, 0.095

    def lean(phi):
        """Body offset that keeps the low tyre corner on the road while the bike rolls by `phi`."""
        return (-h * math.sin(phi), max(0.0, hw * abs(math.sin(phi)) - h * (1 - math.cos(phi))) + 0.004, 0.0)

    def ride(u, phi, steer, spin=2.0):
        return {'body': {'pos': lean(phi), 'rot': (0.0, 0.0, phi)}, 'fork': {'rot': (0.0, steer, 0.0)},
                'wheel_front': {'rot': (u * tau * spin, 0.0, 0.0)}, 'wheel_rear': {'rot': (u * tau * spin, 0.0, 0.0)},
                'kickstand': {'rot': stand_up}}

    return [
        sample_prop_clip(contract, 'Idle', 2.0, 16, lambda u, _t: {
            'body': {'pos': (0.0, 0.022 + 0.004 * math.sin(u * tau * 3.0), 0.0), 'rot': (0.0, 0.0, math.radians(-6.0))},
            'fork': {'rot': (0.0, math.radians(14.0), 0.0)}, 'kickstand': {'rot': (0.0, 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Drive', 1.2, 24, lambda u, _t: ride(u, math.radians(2.5 * math.sin(u * tau)), math.radians(4.0 * math.sin(u * tau)))),
        sample_prop_clip(contract, 'Lean_L', 1.4, 24, lambda u, _t: ride(u, math.radians(18.0 + 3.0 * math.sin(u * tau)), math.radians(10.0))),
        sample_prop_clip(contract, 'Lean_R', 1.4, 24, lambda u, _t: ride(u, math.radians(-18.0 - 3.0 * math.sin(u * tau)), math.radians(-10.0))),
        sample_prop_clip(contract, 'Boost', 1.0, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.102 + 0.004 * math.sin(u * tau * 3.0), 0.0), 'rot': (math.radians(-7.5), 0.0, 0.0)},
            'wheel_front': {'rot': (u * tau * 3.0, 0.0, 0.0)}, 'wheel_rear': {'rot': (u * tau * 3.0, 0.0, 0.0)},
            'kickstand': {'rot': stand_up}}),
    ]


def prop_hover_bike(part):
    """Drivable Wraith Grav-Cycle Hover Bike with 7-station wedge hull, pod struts, 2-up saddle & sockets."""
    contract = make_contract(
        ['body', 'handlebars', 'thruster_f', 'thruster_r', 'seat_driver', 'seat_passenger', 'entry_l'],
        {'body': None, 'handlebars': 'body', 'thruster_f': 'body', 'thruster_r': 'body', 'seat_driver': 'body',
         'seat_passenger': 'body', 'entry_l': 'body'},
        {'body': [0.0, 0.56, 0.0], 'handlebars': [0.0, 0.99, 0.38], 'thruster_f': [0.0, 0.085, 0.74],
         'thruster_r': [0.0, 0.10, -0.76], 'seat_driver': [0.0, 0.04, 0.0], 'seat_passenger': [0.0, 0.10, -0.52],
         'entry_l': [0.86, 0.0, -0.10]})
    with part.skinned(pk.rigid(body=1.0)):
        # One fuselage from the nose point to the tail. It is 0.26 m wide where legs pass.
        cat.hull(part, [(-1.10, .40, .52, .10, .09, .03), (-0.86, .32, .58, .13, .12, .04), (-0.30, .30, .58, .13, .12, .04),
                        (0.36, .30, .58, .13, .12, .04), (0.60, .28, .66, .20, .16, .05), (0.95, .30, .56, .17, .12, .05),
                        (1.22, .36, .46, .07, .05, .02)], 'primary')
        part.box(V(0.0, 0.41, 1.225), (0.10, 0.05, 0.03), 'eye', ao=0.28)
        part.box(V(0.0, 0.46, -1.105), (0.16, 0.07, 0.03), 'eye', ao=0.26)
        # Pod yokes and angled struts. They are fixed; the pods turn on them.
        for z, top in ((0.74, 0.31), (-0.76, 0.33)):
            part.box(V(0.0, (0.13 + top) / 2, z), (0.12, top - 0.13, 0.14), 'secondary', ao=-0.10)
            for s in (-1, 1):
                part.prism(V(s * 0.12, 0.34, z - 0.16), V(s * 0.05, 0.19, z), 0.024, 0.022, 4, 'metal')
                part.prism(V(s * 0.12, 0.34, z + 0.16), V(s * 0.05, 0.19, z), 0.024, 0.022, 4, 'metal')
        for s in (-1, 1):
            # Canard fairings on the shoulders, intake strips, boards, pegs and their hangers.
            _plate3(part, (s * 0.18, 0.50, 0.44), (s * 0.18, 0.44, 0.96), (s * 0.34, 0.26, 0.60), 0.03 * s, 'primary')
            part.box(V(s * 0.135, 0.46, -0.20), (0.02, 0.10, 1.04), 'accent', ao=0.12)
            part.box(V(s * 0.26, 0.190, -0.18), (0.18, 0.036, 0.18), 'metal')
            part.box(V(s * 0.155, 0.26, -0.18), (0.07, 0.16, 0.08), 'metal')
            part.box(V(s * 0.255, 0.248, -0.62), (0.17, 0.036, 0.12), 'metal')
            part.box(V(s * 0.155, 0.30, -0.62), (0.07, 0.14, 0.06), 'metal')
            # Grab rail sides and tailplanes.
            part.box(V(s * 0.18, 0.68, -0.78), (0.04, 0.04, 0.34), 'metal')
            part.box(V(s * 0.20, 0.46, -0.98), (0.22, 0.03, 0.26), 'primary', taper=(1.0, 0.6))
        part.box(V(0.0, 0.68, -0.94), (0.40, 0.04, 0.04), 'metal')
        part.box(V(0.0, 0.61, -0.94), (0.06, 0.14, 0.06), 'metal')
        # Saddles (with solid pedestal under passenger cushion), steering neck and glass screen with HUD line.
        part.box(V(0.0, 0.575, -0.20), (0.24, 0.09, 0.48), 'secondary', bevel=0.02, ao=-0.02)
        part.box(V(0.0, 0.565, -0.64), (0.20, 0.08, 0.30), 'secondary', ao=-0.06)
        part.box(V(0.0, 0.635, -0.64), (0.24, 0.09, 0.36), 'secondary', bevel=0.02)
        part.box(V(0.0, 0.680, -0.64), (0.10, 0.006, 0.30), 'skin')
        part.prism(V(0.0, 0.56, 0.54), V(0.0, 0.98, 0.42), 0.055, 0.042, 6, 'metal')
        with part.placed(Matrix.Translation(V(0.0, 0.84, 0.56)) @ Matrix.Rotation(math.radians(-40.0), 4, 'X')):
            part.box(V(0.0, 0.0, 0.0), (0.36, 0.30, 0.03), 'hair')
            part.box(V(0.0, -0.10, 0.018), (0.30, 0.03, 0.01), 'eye', ao=0.22)

    with part.skinned(pk.rigid(handlebars=1.0)):
        part.prism(V(0.0, 0.86, 0.44), V(0.0, 0.99, 0.40), 0.035, 0.030, 6, 'metal')
        part.box(V(0.0, 0.99, 0.39), (0.68, 0.042, 0.052), 'metal')
        for s in (-1, 1):
            part.box(V(s * 0.34, 0.99, 0.35), (0.14, 0.044, 0.044), 'accent')

    with part.skinned(pk.rigid(thruster_f=1.0)):
        _add_repulsor_pod(part, 0.0, 0.74, r=0.27, h=0.17, scale_z=0.80)
    with part.skinned(pk.rigid(thruster_r=1.0)):
        _add_repulsor_pod(part, 0.0, -0.76, r=0.25, h=0.20, scale_z=0.88)
    return contract


def _hover_bike_clips(contract):
    tau = math.tau
    rad = math.radians
    return [
        sample_prop_clip(contract, 'Hover', 2.0, 16, lambda u, _t: {
            'body': {'pos': (0.0, 0.28 + 0.055 * math.sin(u * tau), 0.0)},
            'thruster_f': {'rot': (rad(5.0 * math.sin(u * tau)), 0.0, 0.0)}, 'thruster_r': {'rot': (rad(5.0 * math.sin(u * tau)), 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Drive', 1.4, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.32 + 0.035 * math.sin(u * tau * 2.0), 0.0), 'rot': (rad(4.5), 0.0, rad(4.0 * math.sin(u * tau)))},
            'handlebars': {'rot': (0.0, rad(6.0 * math.sin(u * tau)), 0.0)},
            'thruster_f': {'rot': (rad(-20.0), 0.0, 0.0)}, 'thruster_r': {'rot': (rad(-22.0), 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Lean_L', 1.4, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.36, 0.0), 'rot': (rad(4.0), 0.0, rad(20.0 + 3.0 * math.sin(u * tau)))},
            'handlebars': {'rot': (0.0, rad(10.0), 0.0)},
            'thruster_f': {'rot': (rad(-18.0), 0.0, 0.0)}, 'thruster_r': {'rot': (rad(-20.0), 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Lean_R', 1.4, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.36, 0.0), 'rot': (rad(4.0), 0.0, rad(-20.0 - 3.0 * math.sin(u * tau)))},
            'handlebars': {'rot': (0.0, rad(-10.0), 0.0)},
            'thruster_f': {'rot': (rad(-18.0), 0.0, 0.0)}, 'thruster_r': {'rot': (rad(-20.0), 0.0, 0.0)}}),
        sample_prop_clip(contract, 'Boost', 1.0, 24, lambda u, _t: {
            'body': {'pos': (0.0, 0.40 + 0.025 * math.sin(u * tau * 3.0), 0.0), 'rot': (rad(7.5), 0.0, 0.0)},
            'thruster_f': {'rot': (rad(-30.0), 0.0, 0.0)}, 'thruster_r': {'rot': (rad(-34.0), 0.0, 0.0)}}),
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
    (prop_police_cruiser, _police_cruiser_clips, 'Patrol Hover Cruiser (Drivable)'),
    (prop_medic_van, _medic_van_clips, 'Trauma Hover Van (Drivable)'),
    (prop_service_van, _service_van_clips, 'Utility Service Hover Van (Drivable)'),
    (prop_swat_apc, _swat_apc_clips, 'Tactical SWAT Hover APC (Drivable)'),
    (prop_fire_rescue, _fire_rescue_clips, 'Cyber Fire Rescue Hover Engine (Drivable)'),
    (prop_tow_truck, _tow_truck_clips, 'Recovery Tow Hover Truck (Drivable)'),
    (prop_police_bike, _police_bike_clips, 'Patrol Interceptor Hover Bike (Drivable)'),
    (prop_cyber_bike, _cyber_bike_clips, 'Neon Street Speeder Bike'),
    (prop_hover_bike, _hover_bike_clips, 'Grav-Cycle Hover Bike'),
    (prop_neon_vending_booth, _neon_vending_clips, 'Cyber Drink Vending Kiosk'),
]
