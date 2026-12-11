"""Procedural vehicle, traversal, surrender, and shopkeeper animations targeting the 53-joint UAL1 skeleton:
  - Vehicle_Enter_L       (1.3 s, approach left door, pull handle, duck & swing into Driving_Loop seat pose)
  - Vehicle_Exit_L        (1.2 s, push left door open from Driving_Loop seat pose, step out & stand ready)
  - Bike_Ride_Loop        (1.6 s, cyclic forward-leaning straddle ride gripping wide handlebars)
  - Drive_Shoot_L         (0.9 s, seated driver torso lean + left-arm aim & recoil out driver window)
  - Drive_Shoot_R         (0.9 s, seated torso twist + right-arm aim & recoil out right window)
  - Vault_Low             (1.0 s, dynamic one-hand parkour vault over ~1.0 m cover/barrier with clean landing)
  - Climb_Vault_High      (1.4 s, high-ledge reach, pull-up, knee-hook mantle & standing recovery)
  - HandsUp_Enter         (0.7 s, startled step-back raising splayed hands above shoulders)
  - HandsUp_Idle_Loop     (2.0 s, cyclic nervous surrender hold with wary left-right glances)
  - Shopkeeper_Idle_Loop  (2.8 s, cyclic counter-lean idle with palms resting at ~0.98 m counter height)
  - Shopkeeper_Beckon     (1.5 s, left hand on counter while right arm waves/beckons customer over)
  - Shopkeeper_Serve      (1.4 s, reach behind counter, lift & present/slide item forward across counter)

All clips use analytical 2-bone limb IK, rest-space finger curls/open-palm poses, C1-smoothstep phasing,
and exact seated alignment with UAL1 `Driving_Loop` (pelvis y=0.608, z=-0.338; feet y=0.153, z=+0.117).
"""

from __future__ import annotations

import math
import numpy as np
from mathutils import Quaternion, Vector

from retarget import (
    Ual1SkeletonState,
    _pack_clip_tracks,
    _quat_from_axes,
)
from tactical_anims import (
    _ground_frame_to_mesh,
    _init_frame,
    _log_contact_diagnostics,
    _make_grip_curls,
    _set_world_chain,
    _smoothstep,
    _solve_and_write_arm,
    _solve_and_write_leg,
    _world_q_from_euler,
)

# Exact UAL1 Driving_Loop seated reference anchors (measured on ual1-base.glb)
_DRIVE_PELVIS = Vector((0.0, 0.608, -0.338))
_DRIVE_FOOT_L = Vector((0.176, 0.153, 0.117))
_DRIVE_FOOT_R = Vector((-0.216, 0.153, 0.117))
_DRIVE_HAND_L = Vector((0.105, 0.930, 0.110))
_DRIVE_HAND_R = Vector((-0.115, 0.915, 0.120))


def _make_open_palm_curls(u1: Ual1SkeletonState, left_deg: float = 8.0, right_deg: float = 8.0) -> dict[int, Quaternion]:
    """Relaxed open-palm finger pose (for HandsUp surrender & counter-resting shopkeeper hands)."""
    curls: dict[int, Quaternion] = {}
    for side, deg in (('l', left_deg), ('r', right_deg)):
        sign = 1.0 if side == 'l' else -1.0
        for finger in ('index', 'middle', 'ring', 'pinky'):
            for seg, mult in (('01', 0.40), ('02', 0.55), ('03', 0.45)):
                name = f'{finger}_{seg}_{side}'
                j = u1.index[name]
                dq = Quaternion((0.0, 0.0, 1.0), math.radians(-sign * deg * mult))
                curls[j] = (u1.rest_local[j][1] @ dq).normalized()
        for seg, mult in (('01', 0.25), ('02', 0.20), ('03', 0.15)):
            name = f'thumb_{seg}_{side}'
            j = u1.index[name]
            dq = Quaternion((0.0, 1.0, 0.0), math.radians(-sign * 14.0 * mult))
            curls[j] = (u1.rest_local[j][1] @ dq).normalized()
    return curls


def _orient_hand_world(
    u1: Ual1SkeletonState,
    side: str,
    fingers_dir: Vector,
    palm_normal: Vector,
) -> Quaternion:
    """Compute world quaternion for hand_l / hand_r from desired finger direction and palm normal."""
    f = fingers_dir.normalized()
    p = palm_normal.normalized()
    # Orthogonalize palm_normal against fingers_dir
    p = (p - f * p.dot(f))
    if p.length < 1e-4:
        p = Vector((0.0, 1.0, 0.0)) if abs(f.y) < 0.8 else Vector((1.0, 0.0, 0.0))
        p = (p - f * p.dot(f))
    p.normalize()
    sign = 1.0 if side == 'l' else -1.0
    # In rest pose: left fingers point +X, palm faces -Y; right fingers point -X, palm faces -Y.
    x_ax = f if sign > 0 else -f
    y_ax = -p
    z_ax = x_ax.cross(y_ax).normalized()
    y_ax = z_ax.cross(x_ax).normalized()
    return (_quat_from_axes(x_ax, y_ax, z_ax) @ u1.rest_q[u1.index[f'hand_{side}']]).normalized()


def _apply_clavicles(
    u1: Ual1SkeletonState,
    world_q: dict[int, Quaternion],
    local_rot: dict[int, Quaternion],
    d_chest: Quaternion,
    l_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
    r_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    for cname, eul in (('clavicle_l', l_euler), ('clavicle_r', r_euler)):
        cj = u1.index[cname]
        q_cw = (_world_q_from_euler(*eul) @ d_chest @ u1.rest_q[cj]).normalized()
        world_q[cj] = q_cw
        local_rot[cj] = (world_q[u1.parent[cj]].inverted() @ q_cw).normalized()


# ==========================================================================
# 1 & 2. VEHICLE ENTER L & VEHICLE EXIT L
# ==========================================================================

def _build_vehicle_enter_exit(u1: Ual1SkeletonState, body_mesh, *, exiting: bool) -> dict:
    name = 'Vehicle_Exit_L' if exiting else 'Vehicle_Enter_L'
    duration = 1.2 if exiting else 1.3
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 36.0, 36.0)
    u1_pelvis_y = u1.rest_pos[u1.index['pelvis']].y
    u1_ankle_y = u1.rest_pos[u1.index['foot_l']].y

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u_raw = float(t / duration)
        # Parameterize s in [0..1] where 0 = standing beside open door, 1 = seated in Driving_Loop pose
        s = (1.0 - u_raw) if exiting else u_raw

        # Three clean sub-phases along s:
        # [0.00..0.28] reach/pull door handle, lean slightly inward
        # [0.28..0.72] duck head/torso, swing right leg in, drop pelvis toward seat
        # [0.72..1.00] pull left leg in, square shoulders forward, hands onto steering yoke
        p_reach = _smoothstep(s / 0.28)
        p_duck = _smoothstep((s - 0.24) / 0.46)
        p_settle = _smoothstep((s - 0.66) / 0.34)
        duck_arc = math.sin(p_duck * math.pi)

        world_q, local_rot = _init_frame(u1)

        # Pelvis transitions smoothly from standing offset to exact Driving_Loop seat point
        stand_p = Vector((0.36, u1_pelvis_y - 0.04, -0.30))
        mid_p = Vector((0.18, 0.72, -0.34))
        if s < 0.50:
            p_world = stand_p.lerp(mid_p, _smoothstep(s / 0.50))
        else:
            p_world = mid_p.lerp(_DRIVE_PELVIS, _smoothstep((s - 0.50) / 0.50))

        # Torso yaw turns inward toward cabin (-55 deg facing -X right into car) then squares to 0 deg (+Z forward)
        yaw_in = -56.0 * (1.0 - p_settle) * (0.35 + 0.65 * p_reach)
        pitch_duck = 26.0 * duck_arc + 8.0 * p_reach * (1.0 - p_settle) - 6.0 * p_settle
        roll_in = -10.0 * duck_arc

        spine_deltas = {
            'pelvis': _world_q_from_euler(pitch_duck * 0.35, yaw_in * 0.85, roll_in * 0.35),
            'spine_01': _world_q_from_euler(pitch_duck * 0.60, yaw_in * 0.90, roll_in * 0.60),
            'spine_02': _world_q_from_euler(pitch_duck * 0.85, yaw_in * 0.95, roll_in * 0.80),
            'spine_03': _world_q_from_euler(pitch_duck, yaw_in, roll_in),
            'neck_01': _world_q_from_euler(pitch_duck * 0.45, yaw_in * 0.55, 0.0),
            'Head': _world_q_from_euler(10.0 * duck_arc, yaw_in * 0.25, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        _apply_clavicles(u1, world_q, local_rot, spine_deltas['spine_03'])

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        # Feet: right leg steps into footwell first, then left leg swings in to exact Driving_Loop foot positions
        stand_fl = Vector((0.46, u1_ankle_y, -0.22))
        stand_fr = Vector((0.22, u1_ankle_y, -0.34))
        r_step = _smoothstep((s - 0.16) / 0.44)
        l_step = _smoothstep((s - 0.54) / 0.42)

        tgt_fr = stand_fr.lerp(_DRIVE_FOOT_R, r_step) + Vector((0.0, 0.24 * math.sin(r_step * math.pi), 0.0))
        tgt_fl = stand_fl.lerp(_DRIVE_FOOT_L, l_step) + Vector((0.0, 0.26 * math.sin(l_step * math.pi), 0.0))

        pole_l = hip_l + Vector((0.18 * (1.0 - p_settle) + 0.12, 0.10, 0.42))
        pole_r = hip_r + Vector((-0.14, 0.10, 0.42))
        foot_yaw_l = yaw_in * (1.0 - l_step)
        foot_yaw_r = yaw_in * (1.0 - r_step)
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_l, _world_q_from_euler(0.0, foot_yaw_l, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_r, _world_q_from_euler(0.0, foot_yaw_r, 0.0))

        # Hands: left hand pulls door frame/handle then settles onto steering wheel; right hand braces cabin then steering wheel
        stand_hl = Vector((0.52, 0.94, -0.14))
        door_hl = Vector((0.44, 1.06, 0.04))
        stand_hr = Vector((0.14, 0.94, -0.22))
        dash_hr = Vector((-0.08, 0.98, 0.08))

        if s < 0.35:
            k = _smoothstep(s / 0.35)
            tgt_hl = stand_hl.lerp(door_hl, k)
            tgt_hr = stand_hr.lerp(dash_hr, k)
        else:
            k = _smoothstep((s - 0.35) / 0.65)
            tgt_hl = door_hl.lerp(_DRIVE_HAND_L, k)
            tgt_hr = dash_hr.lerp(_DRIVE_HAND_R, k)

        pole_al = sh_l + Vector((0.30, -0.24, -0.14))
        pole_ar = sh_r + Vector((-0.30, -0.24, -0.14))
        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_al)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_ar)
        local_rot.update(curls)

        # Ground feet when standing; blend cleanly into exact seated pelvis height so seat contact never jumps
        p_grounded = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        p_raw = q_root_inv @ p_world
        p_local = p_grounded.lerp(p_raw, p_settle)
        if idx == steps // 4:
            _log_contact_diagnostics(name, u1, body_mesh, local_rot, p_local, ('pelvis', 'foot_l', 'foot_r'))

        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 3. BIKE RIDE LOOP
# ==========================================================================

def _build_bike_ride_loop(u1: Ual1SkeletonState, body_mesh) -> dict:
    name = 'Bike_Ride_Loop'
    duration = 1.6
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 48.0, 48.0)

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u = float(t / duration)
        ph = u * math.tau
        bob = 0.012 * math.sin(ph * 2.0)
        lean = 4.5 * math.sin(ph)
        steer = 0.025 * math.sin(ph)

        world_q, local_rot = _init_frame(u1)

        # Sportbike / hoverbike aggressive forward-tucked straddle posture
        p_world = Vector((0.0, 0.725 + bob, -0.24))
        spine_deltas = {
            'pelvis': _world_q_from_euler(18.0, 0.0, lean * 0.45),
            'spine_01': _world_q_from_euler(24.0, 0.0, lean * 0.65),
            'spine_02': _world_q_from_euler(30.0, 0.0, lean * 0.85),
            'spine_03': _world_q_from_euler(34.0, 0.0, lean),
            'neck_01': _world_q_from_euler(10.0, 0.0, lean * 0.4),
            'Head': _world_q_from_euler(-4.0, -lean * 0.5, -lean * 0.35),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        _apply_clavicles(u1, world_q, local_rot, spine_deltas['spine_03'], (4.0, 6.0, 0.0), (4.0, -6.0, 0.0))

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        # Straddled legs bent back onto footpegs (~0.30 m high, wide knee clearance around tank)
        tgt_fl = Vector((0.26, 0.28, -0.18))
        tgt_fr = Vector((-0.26, 0.28, -0.18))
        pole_l = hip_l + Vector((0.26, 0.04, 0.42))
        pole_r = hip_r + Vector((-0.26, 0.04, 0.42))
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_l, _world_q_from_euler(20.0, 8.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_r, _world_q_from_euler(20.0, -8.0, 0.0))

        # Both hands forward gripping wide cyberbike handlebars (~0.34 m half-width)
        tgt_hl = Vector((0.33, 0.99 + bob * 0.4, 0.36 + steer))
        tgt_hr = Vector((-0.33, 0.99 + bob * 0.4, 0.36 - steer))
        pole_al = sh_l + Vector((0.22, -0.26, -0.16))
        pole_ar = sh_r + Vector((-0.22, -0.26, -0.16))
        q_hl = _orient_hand_world(u1, 'l', Vector((-0.15, -0.25, 0.95)), Vector((0.0, -1.0, -0.25)))
        q_hr = _orient_hand_world(u1, 'r', Vector((0.15, -0.25, 0.95)), Vector((0.0, -1.0, -0.25)))
        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_al, q_hl)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_ar, q_hr)
        local_rot.update(curls)

        p_local = q_root_inv @ p_world
        if idx == steps // 4:
            _log_contact_diagnostics(name, u1, body_mesh, local_rot, p_local, ('pelvis', 'foot_l', 'foot_r'))
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 4 & 5. DRIVE SHOOT L & DRIVE SHOOT R
# ==========================================================================

def _build_drive_shoot(u1: Ual1SkeletonState, body_mesh, *, side: str) -> dict:
    """Seated drive-by shooting leaning out left (+X) or right (-X) car window while other hand holds wheel."""
    is_left = (side == 'l')
    sign = 1.0 if is_left else -1.0
    name = 'Drive_Shoot_L' if is_left else 'Drive_Shoot_R'
    duration = 0.9
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 44.0, 44.0)

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u = float(t / duration)
        # Double-tap crisp recoil profile inside cyclic 0.9 s burst
        recoil = 0.0
        for fire_u in (0.18, 0.56):
            du = u - fire_u
            if 0.0 <= du <= 0.22:
                k = du / 0.22
                recoil += math.sin(k * math.pi) * (1.0 - 0.35 * k)

        world_q, local_rot = _init_frame(u1)

        # Seated on exact Driving_Loop pelvis & footwell, leaning slightly toward open window
        p_world = _DRIVE_PELVIS + Vector((sign * 0.04, 0.0, 0.01))
        yaw = sign * 38.0
        lean = -sign * 8.0
        spine_deltas = {
            'pelvis': _world_q_from_euler(-4.0, yaw * 0.20, lean * 0.25),
            'spine_01': _world_q_from_euler(-2.0, yaw * 0.45, lean * 0.55),
            'spine_02': _world_q_from_euler(2.0, yaw * 0.72, lean * 0.80),
            'spine_03': _world_q_from_euler(4.0 - 3.0 * recoil, yaw, lean),
            'neck_01': _world_q_from_euler(2.0, yaw * 1.18, 0.0),
            'Head': _world_q_from_euler(0.0, sign * 74.0, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        _apply_clavicles(u1, world_q, local_rot, spine_deltas['spine_03'])

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        # Seated legs stay planted on car floor pan matching Driving_Loop
        pole_l = hip_l + Vector((0.12, 0.10, 0.45))
        pole_r = hip_r + Vector((-0.12, 0.10, 0.45))
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, _DRIVE_FOOT_L, pole_l, _world_q_from_euler(0.0, 4.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, _DRIVE_FOOT_R, pole_r, _world_q_from_euler(0.0, -4.0, 0.0))

        # Shooting arm extended straight out window (+X for L, -X for R) with crisp recoil kick back & muzzle rise
        aim_dir = Vector((sign * 0.96, 0.06 + 0.16 * recoil, 0.24)).normalized()
        sh_shoot = sh_l if is_left else sh_r
        tgt_shoot = sh_shoot + aim_dir * (0.56 - 0.065 * recoil) + Vector((0.0, 0.03 + 0.055 * recoil, 0.0))
        pole_shoot = sh_shoot + Vector((sign * 0.14, -0.34, -0.18))
        # Keep wrist neutral & thumb UP (+Y) so held pistol points straight & level out the window
        q_shoot = _orient_hand_world(u1, side, aim_dir, Vector((0.0, 0.0, 1.0)))

        if is_left:
            _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_shoot, pole_shoot, q_shoot)
            # Right hand stays firmly on steering wheel
            _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, _DRIVE_HAND_R, sh_r + Vector((-0.24, -0.26, -0.14)))
        else:
            _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_shoot, pole_shoot, q_shoot)
            # Left hand holds wheel / dash grip
            _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, _DRIVE_HAND_L, sh_l + Vector((0.24, -0.26, -0.14)))

        local_rot.update(curls)
        p_local = q_root_inv @ p_world
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 6. VAULT LOW (~1.0 m parkour obstacle vault)
# ==========================================================================

def _build_vault_low(u1: Ual1SkeletonState, body_mesh) -> dict:
    name = 'Vault_Low'
    duration = 1.0
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 20.0, 34.0)
    u1_pelvis_y = u1.rest_pos[u1.index['pelvis']].y
    u1_ankle_y = u1.rest_pos[u1.index['foot_l']].y

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u = float(t / duration)
        # 0.00..0.22: takeoff crouch & plant left hand on 1.0 m barrier
        # 0.22..0.72: airborne hurdle — hips rise to 1.32 m, legs swing tucked to the right (-X) over barrier
        # 0.72..1.00: grounded athletic landing & stand recovery
        p_air = math.sin(_smoothstep((u - 0.16) / 0.62) * math.pi) if 0.16 <= u <= 0.78 else 0.0
        p_land = math.sin(_smoothstep((u - 0.74) / 0.26) * math.pi) if u >= 0.74 else 0.0
        p_takeoff = math.sin(_smoothstep(u / 0.22) * math.pi) if u <= 0.22 else 0.0

        world_q, local_rot = _init_frame(u1)

        # Pelvis arcs high & sideways during dramatic one-hand speed-vault, then absorbs landing crouch
        p_y = u1_pelvis_y - 0.12 * p_takeoff + 0.44 * p_air - 0.14 * p_land
        p_x = -0.26 * p_air
        p_z = 0.10 * p_air
        p_world = Vector((p_x, p_y, p_z))

        pitch = 24.0 * p_takeoff + 42.0 * p_air + 18.0 * p_land
        roll = -54.0 * p_air
        yaw = 22.0 * p_air
        spine_deltas = {
            'pelvis': _world_q_from_euler(pitch * 0.75, yaw, roll),
            'spine_01': _world_q_from_euler(pitch * 0.80, yaw * 0.7, roll * 0.82),
            'spine_02': _world_q_from_euler(pitch * 0.90, yaw * 0.4, roll * 0.62),
            'spine_03': _world_q_from_euler(pitch, yaw * 0.15, roll * 0.42),
            'neck_01': _world_q_from_euler(pitch * 0.25, 0.0, 0.0),
            'Head': _world_q_from_euler(-10.0 * p_air, 0.0, -roll * 0.35),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        _apply_clavicles(u1, world_q, local_rot, spine_deltas['spine_03'])

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        # Legs: grounded stride at start/end, kicked horizontally sideways & tucked high over ~1.0 m barrier mid-vault
        fl_ground = Vector((0.12, u1_ankle_y, 0.08 - 0.18 * p_takeoff))
        fr_ground = Vector((-0.12, u1_ankle_y, -0.06 + 0.14 * p_land))
        fl_tuck = Vector((-0.58, 1.18, -0.18))
        fr_tuck = Vector((-0.78, 1.28, 0.04))

        tgt_fl = fl_ground.lerp(fl_tuck, p_air)
        tgt_fr = fr_ground.lerp(fr_tuck, p_air)
        pole_l = hip_l + Vector((-0.26 * p_air + 0.08, 0.26 * p_air, 0.40))
        pole_r = hip_r + Vector((-0.40 * p_air - 0.08, 0.30 * p_air, 0.40))
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_l, _world_q_from_euler(22.0 * p_air, 0.0, -45.0 * p_air))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_r, _world_q_from_euler(26.0 * p_air, 0.0, -52.0 * p_air))

        # Left hand plants firmly DOWN on the ~0.95 m barrier top supporting weight; right arm whips UP & OUT for balance
        plant_k = math.sin(_smoothstep((u - 0.06) / 0.68) * math.pi) if 0.06 <= u <= 0.74 else 0.0
        hl_rest = Vector((0.24, 0.94, 0.04))
        hl_plant = Vector((0.36, 0.96, 0.28 - 0.24 * _smoothstep((u - 0.18) / 0.52)))
        tgt_hl = hl_rest.lerp(hl_plant, plant_k)
        q_hl = _orient_hand_world(u1, 'l', Vector((0.0, -0.1, 1.0)), Vector((0.0, -1.0, 0.0)))

        hr_rest = Vector((-0.24, 0.94, 0.04))
        hr_balance = sh_r + Vector((-0.40, 0.44, 0.12))
        tgt_hr = hr_rest.lerp(hr_balance, p_air)

        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, sh_l + Vector((0.26, 0.06, -0.24)), q_hl if plant_k > 0.2 else None)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, sh_r + Vector((-0.34, 0.10, -0.18)))
        local_rot.update(curls)

        # Ground strictly on takeoff and landing, preserve airborne elevation mid-vault!
        p_grounded = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        p_raw = q_root_inv @ p_world
        air_blend = _smoothstep(p_air / 0.18) if p_air > 0.0 else 0.0
        p_local = p_grounded.lerp(p_raw, air_blend)
        if idx == steps // 2:
            _log_contact_diagnostics(name, u1, body_mesh, local_rot, p_local, ('pelvis', 'hand_l', 'foot_l', 'foot_r'))

        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 7. CLIMB VAULT HIGH (high ledge grab, pull-up & mantle)
# ==========================================================================

def _build_climb_vault_high(u1: Ual1SkeletonState, body_mesh) -> dict:
    name = 'Climb_Vault_High'
    duration = 1.4
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 46.0, 46.0)
    u1_pelvis_y = u1.rest_pos[u1.index['pelvis']].y
    u1_ankle_y = u1.rest_pos[u1.index['foot_l']].y

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u = float(t / duration)
        # 0.00..0.22: jump & reach high ledge (hands up at ~2.05 m)
        # 0.22..0.55: pull-up (chest rises past ledge, right knee drives up onto ledge)
        # 0.55..0.82: press through both palms onto ledge (mantle push)
        # 0.82..1.00: stand tall cleanly on top of ledge (in-place climb cycle ending grounded at start height for non-RM)
        p_reach = _smoothstep(u / 0.22)
        p_pull = _smoothstep((u - 0.20) / 0.36)
        p_mantle = _smoothstep((u - 0.54) / 0.28)
        p_stand = _smoothstep((u - 0.78) / 0.22)

        world_q, local_rot = _init_frame(u1)

        # In-place non-root-motion vertical climb arc: crouch -> hang-reach -> pull-up crest -> crouch-on-ledge -> stand
        p_y = (
            u1_pelvis_y
            - 0.10 * math.sin(p_reach * math.pi)
            + 0.24 * math.sin(p_pull * math.pi)
            - 0.18 * math.sin(p_mantle * math.pi)
        )
        p_z = -0.10 * p_reach * (1.0 - p_mantle) + 0.06 * p_mantle * (1.0 - p_stand)
        p_world = Vector((0.0, p_y, p_z))

        pitch = -8.0 * p_reach * (1.0 - p_pull) + 34.0 * math.sin(p_mantle * math.pi) + 14.0 * p_pull * (1.0 - p_stand)
        spine_deltas = {
            'pelvis': _world_q_from_euler(pitch * 0.5, 0.0, 0.0),
            'spine_01': _world_q_from_euler(pitch * 0.7, 0.0, 0.0),
            'spine_02': _world_q_from_euler(pitch * 0.9, 0.0, 0.0),
            'spine_03': _world_q_from_euler(pitch, 0.0, 0.0),
            'neck_01': _world_q_from_euler(-12.0 * p_reach * (1.0 - p_mantle), 0.0, 0.0),
            'Head': _world_q_from_euler(-16.0 * p_reach * (1.0 - p_mantle), 0.0, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        _apply_clavicles(u1, world_q, local_rot, spine_deltas['spine_03'], (-14.0 * p_reach * (1.0 - p_mantle), 0.0, 0.0), (-14.0 * p_reach * (1.0 - p_mantle), 0.0, 0.0))

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        # Right knee hooks high during pull/mantle while left leg drives off wall
        knee_hook = math.sin(_smoothstep((u - 0.26) / 0.52) * math.pi) if 0.26 <= u <= 0.78 else 0.0
        wall_push = math.sin(_smoothstep((u - 0.16) / 0.44) * math.pi) if 0.16 <= u <= 0.60 else 0.0
        tgt_fr = Vector((-0.14, u1_ankle_y + 0.52 * knee_hook, 0.04 + 0.30 * knee_hook))
        tgt_fl = Vector((0.14, u1_ankle_y + 0.24 * wall_push, -0.04 - 0.18 * wall_push))
        pole_l = hip_l + Vector((0.10, 0.10, 0.44))
        pole_r = hip_r + Vector((-0.14, 0.16, 0.44))
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_l, _world_q_from_euler(18.0 * wall_push, 0.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_r, _world_q_from_euler(12.0 * knee_hook, 0.0, 0.0))

        # Hands: reach high (2.02 m) -> pull down to chest (1.35 m) -> press down to waist (0.86 m) -> ready
        if u < 0.22:
            k = _smoothstep(u / 0.22)
            hy, hz_v = 0.94 + 1.06 * k, 0.06 + 0.26 * k
        elif u < 0.56:
            k = _smoothstep((u - 0.22) / 0.34)
            hy, hz_v = 2.00 - 0.72 * k, 0.32 - 0.04 * k
        elif u < 0.80:
            k = _smoothstep((u - 0.56) / 0.24)
            hy, hz_v = 1.28 - 0.44 * k, 0.28 - 0.06 * k
        else:
            k = _smoothstep((u - 0.80) / 0.20)
            hy, hz_v = 0.84 + 0.10 * k, 0.22 - 0.16 * k

        tgt_hl = Vector((0.23, hy, hz_v))
        tgt_hr = Vector((-0.23, hy, hz_v))
        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, sh_l + Vector((0.28, -0.20, -0.18)))
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, sh_r + Vector((-0.28, -0.20, -0.18)))
        local_rot.update(curls)

        p_grounded = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        p_raw = q_root_inv @ p_world
        air_k = math.sin(_smoothstep((u - 0.12) / 0.66) * math.pi) if 0.12 <= u <= 0.78 else 0.0
        p_local = p_grounded.lerp(p_raw, air_k)
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 8 & 9. HANDSUP ENTER & HANDSUP IDLE LOOP (Surrender)
# ==========================================================================

def _build_handsup_clip(u1: Ual1SkeletonState, body_mesh, *, enter: bool) -> dict:
    name = 'HandsUp_Enter' if enter else 'HandsUp_Idle_Loop'
    duration = 0.7 if enter else 2.0
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    palms = _make_open_palm_curls(u1, 6.0, 6.0)
    u1_pelvis_y = u1.rest_pos[u1.index['pelvis']].y
    u1_ankle_y = u1.rest_pos[u1.index['foot_l']].y

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u = float(t / duration)
        ph = u * math.tau
        k = _smoothstep(u) if enter else 1.0
        breathe = 0.0 if enter else math.sin(ph)
        glance = 0.0 if enter else 12.0 * math.sin(ph)

        world_q, local_rot = _init_frame(u1)

        # Slight defensive knee bend & startled weight shift back
        p_world = Vector((0.0, u1_pelvis_y - 0.045 * k + 0.008 * breathe, -0.05 * k))
        pitch = -4.0 * k + 1.5 * breathe
        spine_deltas = {
            'pelvis': _world_q_from_euler(pitch * 0.4, 0.0, 0.0),
            'spine_01': _world_q_from_euler(pitch * 0.6, 0.0, 0.0),
            'spine_02': _world_q_from_euler(pitch * 0.8, 0.0, 0.0),
            'spine_03': _world_q_from_euler(pitch, 0.0, 0.0),
            'neck_01': _world_q_from_euler(2.0 * k, glance * 0.4, 0.0),
            'Head': _world_q_from_euler(3.0 * k, glance, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        _apply_clavicles(u1, world_q, local_rot, spine_deltas['spine_03'], (0.0, 0.0, 10.0 * k), (0.0, 0.0, -10.0 * k))

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        # Staggered defensive stance
        tgt_fl = Vector((0.15, u1_ankle_y, 0.05))
        tgt_fr = Vector((-0.16, u1_ankle_y, -0.07 * k))
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, hip_l + Vector((0.10, 0.0, 0.42)), _world_q_from_euler(0.0, 8.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, hip_r + Vector((-0.10, 0.0, 0.42)), _world_q_from_euler(0.0, -10.0, 0.0))

        # Both open hands raised cleanly beside/above head with palms facing forward (+Z)
        rest_hl = Vector((0.25, 0.94, 0.04))
        rest_hr = Vector((-0.25, 0.94, 0.04))
        up_hl = Vector((0.36, 1.72 + 0.018 * breathe, 0.14))
        up_hr = Vector((-0.36, 1.72 + 0.018 * breathe, 0.14))

        tgt_hl = rest_hl.lerp(up_hl, k)
        tgt_hr = rest_hr.lerp(up_hr, k)
        pole_al = sh_l + Vector((0.28, -0.26, 0.06))
        pole_ar = sh_r + Vector((-0.28, -0.26, 0.06))

        q_hl = _orient_hand_world(u1, 'l', Vector((0.08, 0.98, 0.14)), Vector((0.0, -0.14, 0.98)))
        q_hr = _orient_hand_world(u1, 'r', Vector((-0.08, 0.98, 0.14)), Vector((0.0, -0.14, 0.98)))
        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_al, q_hl if k > 0.35 else None)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_ar, q_hr if k > 0.35 else None)
        local_rot.update(palms)

        p_local = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        if idx == steps // 4:
            _log_contact_diagnostics(name, u1, body_mesh, local_rot, p_local, ('pelvis', 'foot_l', 'foot_r'))
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 10, 11 & 12. SHOPKEEPER IDLE LOOP, BECKON & SERVE
# ==========================================================================

def _build_shopkeeper_clip(u1: Ual1SkeletonState, body_mesh, *, mode: str) -> dict:
    """Counter-based vendor/shopkeeper animations (counter height ~0.98 m, z ~+0.34 m)."""
    if mode == 'idle':
        name, duration = 'Shopkeeper_Idle_Loop', 2.8
    elif mode == 'beckon':
        name, duration = 'Shopkeeper_Beckon', 1.5
    else:
        name, duration = 'Shopkeeper_Serve', 1.4

    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    palms = _make_open_palm_curls(u1, 14.0, 14.0)
    u1_pelvis_y = u1.rest_pos[u1.index['pelvis']].y
    u1_ankle_y = u1.rest_pos[u1.index['foot_l']].y

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    counter_hl = Vector((0.25, 0.99, 0.33))
    counter_hr = Vector((-0.25, 0.99, 0.33))
    q_counter_l = _orient_hand_world(u1, 'l', Vector((-0.15, -0.05, 0.98)), Vector((0.0, -1.0, 0.0)))
    q_counter_r = _orient_hand_world(u1, 'r', Vector((0.15, -0.05, 0.98)), Vector((0.0, -1.0, 0.0)))

    for idx, t in enumerate(times):
        u = float(t / duration)
        ph = u * math.tau
        s1 = math.sin(ph)

        world_q, local_rot = _init_frame(u1)

        if mode == 'idle':
            sway_x = 0.032 * s1
            lean_pitch = 10.0 + 1.8 * math.sin(ph * 2.0)
            head_yaw = 14.0 * math.sin(ph - 0.4)
            head_pitch = 3.0 * math.sin(ph * 2.0)
            p_world = Vector((sway_x, u1_pelvis_y - 0.025, -0.02))
            torso_yaw = 4.0 * s1
        elif mode == 'beckon':
            raise_k = math.sin(_smoothstep(u) * math.pi)
            sway_x = 0.025 * raise_k
            lean_pitch = 10.0 - 4.0 * raise_k
            head_yaw = -6.0 * raise_k
            head_pitch = 6.0 * math.sin(u * math.tau * 2.0) * raise_k
            p_world = Vector((sway_x, u1_pelvis_y - 0.020, -0.02))
            torso_yaw = -8.0 * raise_k
        else:
            # Serve: reach back/down (u in 0..0.38), lift & present forward over counter (0.38..0.72), return (0.72..1.0)
            reach_back = math.sin(_smoothstep(u / 0.38) * math.pi) if u <= 0.38 else 0.0
            present = math.sin(_smoothstep((u - 0.34) / 0.56) * math.pi) if 0.34 <= u <= 0.90 else 0.0
            sway_x = -0.04 * reach_back
            lean_pitch = 10.0 + 6.0 * reach_back + 11.0 * present
            head_yaw = -16.0 * reach_back
            head_pitch = 8.0 * present
            p_world = Vector((sway_x, u1_pelvis_y - 0.030 - 0.03 * reach_back, -0.02 + 0.06 * present))
            torso_yaw = -18.0 * reach_back

        spine_deltas = {
            'pelvis': _world_q_from_euler(lean_pitch * 0.35, torso_yaw * 0.4, 0.0),
            'spine_01': _world_q_from_euler(lean_pitch * 0.60, torso_yaw * 0.65, 0.0),
            'spine_02': _world_q_from_euler(lean_pitch * 0.85, torso_yaw * 0.85, 0.0),
            'spine_03': _world_q_from_euler(lean_pitch, torso_yaw, 0.0),
            'neck_01': _world_q_from_euler(head_pitch * 0.4, head_yaw * 0.45, 0.0),
            'Head': _world_q_from_euler(head_pitch, head_yaw, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        _apply_clavicles(u1, world_q, local_rot, spine_deltas['spine_03'])

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        # Grounded relaxed vendor stance behind counter
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, Vector((0.15, u1_ankle_y, 0.03)), hip_l + Vector((0.08, 0.0, 0.42)), _world_q_from_euler(0.0, 10.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, Vector((-0.15, u1_ankle_y, -0.03)), hip_r + Vector((-0.08, 0.0, 0.42)), _world_q_from_euler(0.0, -10.0, 0.0))

        pole_al = sh_l + Vector((0.28, -0.20, -0.18))
        pole_ar = sh_r + Vector((-0.28, -0.20, -0.18))

        if mode == 'idle':
            _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, counter_hl, pole_al, q_counter_l)
            _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, counter_hr, pole_ar, q_counter_r)
        elif mode == 'beckon':
            _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, counter_hl, pole_al, q_counter_l)
            wave_env = math.sin(_smoothstep(u) * math.pi)
            wave_osc = math.sin(u * math.tau * 2.5) * wave_env
            wave_hr = Vector((-0.34 + 0.07 * wave_osc, 1.56 + 0.04 * abs(wave_osc), 0.24 + 0.06 * wave_osc))
            tgt_hr = counter_hr.lerp(wave_hr, wave_env)
            q_wave = _orient_hand_world(u1, 'r', Vector((0.15 * wave_osc, 0.96, 0.22)), Vector((0.0, -0.22, 0.96)))
            _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, sh_r + Vector((-0.28, -0.24, 0.04)), q_wave if wave_env > 0.35 else q_counter_r)
        else:
            # Serve: pick up with both hands and present forward across counter
            reach_back = math.sin(_smoothstep(u / 0.38) * math.pi) if u <= 0.38 else 0.0
            present = math.sin(_smoothstep((u - 0.34) / 0.56) * math.pi) if 0.34 <= u <= 0.90 else 0.0
            hl_pick = Vector((0.10, 0.88, -0.02))
            hr_pick = Vector((-0.36, 0.84, -0.10))
            hl_pres = Vector((0.16, 1.04, 0.46))
            hr_pres = Vector((-0.16, 1.04, 0.46))
            tgt_hl = counter_hl.lerp(hl_pick, reach_back).lerp(hl_pres, present)
            tgt_hr = counter_hr.lerp(hr_pick, reach_back).lerp(hr_pres, present)
            q_pres_l = _orient_hand_world(u1, 'l', Vector((0.0, 0.15, 0.98)), Vector((0.0, 1.0, -0.15)))
            q_pres_r = _orient_hand_world(u1, 'r', Vector((0.0, 0.15, 0.98)), Vector((0.0, 1.0, -0.15)))
            _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_al, q_pres_l if present > 0.3 else q_counter_l)
            _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_ar, q_pres_r if present > 0.3 else q_counter_r)

        local_rot.update(palms)
        p_local = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        if idx == steps // 4:
            _log_contact_diagnostics(name, u1, body_mesh, local_rot, p_local, ('pelvis', 'foot_l', 'foot_r'))
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


def build_extra_action_clips(u1: Ual1SkeletonState, body_mesh) -> list[dict]:
    """Build all 12 vehicle, traversal, surrender, and shopkeeper UAL1 clips."""
    return [
        _build_vehicle_enter_exit(u1, body_mesh, exiting=False),
        _build_vehicle_enter_exit(u1, body_mesh, exiting=True),
        _build_bike_ride_loop(u1, body_mesh),
        _build_drive_shoot(u1, body_mesh, side='l'),
        _build_drive_shoot(u1, body_mesh, side='r'),
        _build_vault_low(u1, body_mesh),
        _build_climb_vault_high(u1, body_mesh),
        _build_handsup_clip(u1, body_mesh, enter=True),
        _build_handsup_clip(u1, body_mesh, enter=False),
        _build_shopkeeper_clip(u1, body_mesh, mode='idle'),
        _build_shopkeeper_clip(u1, body_mesh, mode='beckon'),
        _build_shopkeeper_clip(u1, body_mesh, mode='serve'),
    ]
