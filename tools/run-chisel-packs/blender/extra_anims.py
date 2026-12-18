"""Procedural vehicle, traversal, surrender, and shopkeeper animations targeting the 53-joint UAL1 skeleton:
  - Vehicle_Enter_L              (1.4 s, stand outside open left door at +1.16 m, duck & swing into exact Driving_Loop pose)
  - Vehicle_Exit_L               (1.3 s, exit from exact Driving_Loop pose, step out & stand beside open left door)
  - Vehicle_Enter_R              (1.4 s, stand outside open right door at -1.16 m, duck & swing into exact Vehicle_Passenger_Idle_Loop pose)
  - Vehicle_Exit_R               (1.3 s, exit from exact Vehicle_Passenger_Idle_Loop pose, step out & stand beside open right door)
  - Vehicle_Passenger_Idle_Loop  (3.2 s, cyclic relaxed passenger-seat idle with hands on thighs & one held window glance)
  - Vehicle_Passenger_Brace_Loop (1.6 s, cyclic high-speed pursuit brace gripping the knee & the overhead grab handle)
  - Vehicle_Driver_Reverse_Loop  (2.0 s, cyclic reverse-driving pose: left hand on wheel top, right arm back, looking over shoulder)
  - Bike_Ride_Loop               (1.6 s, cyclic forward-leaning straddle ride aligned to bike saddle/pegs/grips)
  - Vehicle_Bike_Mount_L         (1.3 s, stand left of bike, swing right leg over saddle into exact Bike_Ride_Loop pose)
  - Vehicle_Bike_Dismount_L      (1.2 s, swing right leg back over saddle from exact Bike_Ride_Loop to standing left of bike)
  - Drive_Shoot_L                (0.9 s, seated driver torso lean + left-arm aim & recoil out open driver window)
  - Drive_Shoot_R                (0.9 s, seated passenger/driver lean + right-arm aim & recoil out open right window)
  - Vault_Low                    (1.0 s, dynamic one-hand parkour vault clearing 1.0 m barrier at raw & showcase scale)
  - Climb_Vault_High             (1.4 s, high-ledge ~2.0 m reach, pull-up, knee-hook mantle & standing recovery)
  - HandsUp_Enter                (0.75 s, smooth startled step-back raising splayed hands above shoulders)
  - HandsUp_Idle_Loop            (2.0 s, cyclic nervous surrender hold with wary left-right glances)
  - Shopkeeper_Idle_Loop         (2.8 s, cyclic counter-lean idle with palms cleanly above 0.98 m counter)
  - Shopkeeper_Beckon            (1.5 s, left hand on counter while right arm smoothly waves/beckons customer)
  - Shopkeeper_Serve             (1.4 s, clean pickup clear of torso, lift & present item forward across counter)

All clips enforce C1-smoothstep phasing, shortest-arc quaternion SLERP for hands/wrists, continuous
elbow poles, per-frame continuity verification (< 38 deg/frame), and exact alignment with UAL1 `Driving_Loop`,
`Vehicle_Passenger_Idle_Loop`, and `Bike_Ride_Loop`.
"""

from __future__ import annotations

import math
from pathlib import Path
import numpy as np
from mathutils import Quaternion, Vector

from retarget import (
    SourceRig,
    Ual1SkeletonState,
    _interp_quat,
    _interp_vec,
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
_DRIVE_PELVIS = Vector((0.003, 0.608, -0.338))
_DRIVE_FOOT_L = Vector((0.176, 0.153, 0.117))
_DRIVE_FOOT_R = Vector((-0.216, 0.153, 0.117))
_DRIVE_HAND_L = Vector((0.105, 0.930, 0.110))
_DRIVE_HAND_R = Vector((-0.115, 0.915, 0.120))
# Seated passenger hand anchors. Each hand rests on its thigh, so no hand floats when a vehicle has no armrest.
_PASS_HAND_L = Vector((0.155, 0.720, 0.015))
_PASS_HAND_R = Vector((-0.200, 0.722, -0.030))


def _hold_pulse(u: float, rise0: float, rise1: float, fall0: float, fall1: float) -> float:
    """Cyclic 0 -> 1 -> 0 pulse with eased edges and a hold. It is 0 at u = 0 and at u = 1."""
    return _smoothstep((u - rise0) / (rise1 - rise0)) * (1.0 - _smoothstep((u - fall0) / (fall1 - fall0)))


def _slerp_short(q0: Quaternion, q1: Quaternion, t: float) -> Quaternion:
    """Shortest-arc SLERP between two normalized quaternions."""
    t = max(0.0, min(1.0, float(t)))
    a = q0.normalized()
    b = q1.normalized()
    if a.dot(b) < 0.0:
        b = -b
    return a.slerp(b, t).normalized()


def _sample_driving_loop_pose(
    u1: Ual1SkeletonState,
    source_path: Path | None,
) -> tuple[dict[int, Quaternion], Vector] | None:
    """Read exact frame-0 local joint rotations and pelvis translation of UAL1 Driving_Loop."""
    if source_path is None or not Path(source_path).exists():
        return None
    src = SourceRig(Path(source_path))
    _, by_node = src.clip_samplers('Driving_Loop')
    local_rots: dict[int, Quaternion] = {}
    pelvis_local = u1.rest_local[u1.index['pelvis']][0].copy()
    for j, name in enumerate(u1.names):
        nidx = src.by_name.get(name)
        tracks = by_node.get(nidx, {}) if nidx is not None else {}
        if 'rotation' in tracks:
            local_rots[j] = _interp_quat(*tracks['rotation'], 0.0).normalized()
        else:
            local_rots[j] = u1.rest_local[j][1].copy()
        if name == 'pelvis' and 'translation' in tracks:
            pelvis_local = _interp_vec(*tracks['translation'], 0.0)
    return local_rots, pelvis_local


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
    p = (p - f * p.dot(f))
    if p.length < 1e-4:
        p = Vector((0.0, 1.0, 0.0)) if abs(f.y) < 0.8 else Vector((1.0, 0.0, 0.0))
        p = (p - f * p.dot(f))
    p.normalize()
    sign = 1.0 if side == 'l' else -1.0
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


def _verify_clip_continuity(
    u1: Ual1SkeletonState,
    name: str,
    frame_rots: list[dict[int, Quaternion]],
    frame_pelvis: list[Vector],
    max_deg_limit: float = 38.0,
) -> None:
    """Check max single-frame world rotation jump across all major joints to prevent flips."""
    check_bones = [
        'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head',
        'upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r',
        'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r',
    ]
    prev_q = None
    worst_deg = 0.0
    worst_info = ''
    for i, (rots, pel) in enumerate(zip(frame_rots, frame_pelvis)):
        _, fq = u1.fk(rots, pel)
        if prev_q is not None:
            for b in check_bones:
                j = u1.index[b]
                qa, qb = prev_q[j].normalized(), fq[j].normalized()
                dot = min(1.0, abs(qa.dot(qb)))
                deg = math.degrees(2.0 * math.acos(dot))
                if deg > worst_deg:
                    worst_deg = deg
                    worst_info = f'{b} f{i - 1}->{i}'
        prev_q = fq
    print(f'  [extra-anim-check] {name:22s}: max_step={worst_deg:5.1f} deg ({worst_info})')
    if worst_deg > max_deg_limit:
        raise ValueError(f'{name}: single-frame discontinuity {worst_deg:.1f} deg at {worst_info} exceeds {max_deg_limit} deg')


# ==========================================================================
# 1 & 2. VEHICLE ENTER/EXIT (L & R) AND PASSENGER SEAT IDLE LOOP
# ==========================================================================

def _build_vehicle_passenger_idle(
    u1: Ual1SkeletonState,
    body_mesh,
    driving_pose: tuple[dict[int, Quaternion], Vector] | None,
) -> tuple[dict, tuple[dict[int, Quaternion], Vector]]:
    """Cyclic passenger-seat idle on the seat_passenger socket: hands on thighs, breathing and one held window glance."""
    name = 'Vehicle_Passenger_Idle_Loop'
    duration = 3.2
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_open_palm_curls(u1, left_deg=26.0, right_deg=24.0)

    drive_pelvis_local = driving_pose[1] if driving_pose is not None else (q_root_inv @ _DRIVE_PELVIS)
    drive_pelvis_world = u1.rest_q[u1.index['root']] @ drive_pelvis_local

    q_pass_hl = _orient_hand_world(u1, 'l', Vector((0.06, -0.18, 0.98)), Vector((-0.24, -0.96, -0.14)))
    q_pass_hr = _orient_hand_world(u1, 'r', Vector((-0.08, -0.12, 0.98)), Vector((0.20, -0.96, -0.10)))

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u = float(t / duration)
        ph = u * math.tau
        breath = math.sin(ph)
        bob = 0.002 * breath + 0.001 * math.sin(ph * 2.0)
        sway = math.sin(ph)
        # The head turns to the window, holds, then returns. A sine here reads as a head shake.
        glance = _hold_pulse(u, 0.10, 0.34, 0.60, 0.88)

        world_q, local_rot = _init_frame(u1)
        p_world = drive_pelvis_world + Vector((0.0, bob, 0.0))

        spine_deltas = {
            'pelvis': _world_q_from_euler(-5.0, -2.0, -1.2),
            'spine_01': _world_q_from_euler(-3.0 + 0.9 * breath, -2.5, -1.6),
            'spine_02': _world_q_from_euler(-1.0 + 1.5 * breath, -3.0 + 1.8 * sway, -1.8),
            'spine_03': _world_q_from_euler(1.2 + 2.2 * breath, -3.5 + 1.6 * sway - 5.0 * glance, -1.6),
            'neck_01': _world_q_from_euler(1.5 - 0.6 * breath, -3.0 - 14.0 * glance, 0.0),
            'Head': _world_q_from_euler(1.0 - 0.5 * breath + 2.0 * glance, -3.0 - 30.0 * glance, 2.0 * glance),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        _apply_clavicles(u1, world_q, local_rot, spine_deltas['spine_03'],
                         l_euler=(0.0, 0.0, -5.5), r_euler=(0.0, 0.0, 4.5))

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        pole_l = hip_l + Vector((0.12, 0.10, 0.45))
        pole_r = hip_r + Vector((-0.12, 0.10, 0.45))
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, _DRIVE_FOOT_L, pole_l, _world_q_from_euler(0.0, 4.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, _DRIVE_FOOT_R, pole_r, _world_q_from_euler(0.0, -4.0, 0.0))

        tgt_hl = _PASS_HAND_L + Vector((0.0, 0.004 * breath, 0.003 * breath))
        tgt_hr = _PASS_HAND_R + Vector((0.0, 0.004 * breath, -0.002 * breath))
        pole_al = sh_l + Vector((0.26, -0.28, -0.20))
        pole_ar = sh_r + Vector((-0.28, -0.26, -0.20))
        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_al, q_pass_hl)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_ar, q_pass_hr)
        local_rot.update(curls)

        p_local = q_root_inv @ p_world
        if idx == steps // 4:
            _log_contact_diagnostics(name, u1, body_mesh, local_rot, p_local, ('pelvis', 'foot_l', 'foot_r'))

        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    _verify_clip_continuity(u1, name, frame_rots, frame_pelvis)
    clip = _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)
    return clip, (frame_rots[0], frame_pelvis[0])


def _build_vehicle_enter_exit(
    u1: Ual1SkeletonState,
    body_mesh,
    seated_pose: tuple[dict[int, Quaternion], Vector] | None,
    *,
    exiting: bool,
    side: str = 'l',
) -> dict:
    is_left = (side == 'l')
    sign = 1.0 if is_left else -1.0
    suffix = 'L' if is_left else 'R'
    name = f'Vehicle_Exit_{suffix}' if exiting else f'Vehicle_Enter_{suffix}'
    duration = 1.3 if exiting else 1.4
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 34.0, 34.0) if is_left else _make_open_palm_curls(u1, 26.0, 24.0)
    u1_pelvis_y = u1.rest_pos[u1.index['pelvis']].y
    u1_ankle_y = u1.rest_pos[u1.index['foot_l']].y

    seat_rots = seated_pose[0] if seated_pose is not None else None
    seat_pelvis_local = seated_pose[1] if seated_pose is not None else (q_root_inv @ _DRIVE_PELVIS)
    seat_pelvis_world = u1.rest_q[u1.index['root']] @ seat_pelvis_local

    # Smooth hand anchors for standing -> cabin brace -> seated target (wheel on L, lap/armrest on R)
    if is_left:
        q_stand_hl = _orient_hand_world(u1, 'l', Vector((-0.25, -0.92, 0.28)), Vector((-0.90, 0.25, -0.35)))
        q_stand_hr = _orient_hand_world(u1, 'r', Vector((-0.35, -0.88, 0.32)), Vector((0.88, 0.30, 0.35)))
        q_seat_hl = _orient_hand_world(u1, 'l', Vector((-0.18, 0.10, 0.98)), Vector((-0.96, -0.22, -0.15)))
        q_seat_hr = _orient_hand_world(u1, 'r', Vector((0.18, 0.10, 0.98)), Vector((0.96, -0.22, -0.15)))
        seat_hand_l, seat_hand_r = _DRIVE_HAND_L, _DRIVE_HAND_R
    else:
        q_stand_hl = _orient_hand_world(u1, 'l', Vector((0.35, -0.88, 0.32)), Vector((-0.88, 0.30, 0.35)))
        q_stand_hr = _orient_hand_world(u1, 'r', Vector((0.25, -0.92, 0.28)), Vector((0.90, 0.25, -0.35)))
        q_seat_hl = _orient_hand_world(u1, 'l', Vector((0.06, -0.18, 0.98)), Vector((-0.24, -0.96, -0.14)))
        q_seat_hr = _orient_hand_world(u1, 'r', Vector((-0.08, -0.12, 0.98)), Vector((0.20, -0.96, -0.10)))
        seat_hand_l, seat_hand_r = _PASS_HAND_L, _PASS_HAND_R

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u_raw = float(t / duration)
        # s = 0: standing completely outside the open car door (+/-1.16 m outboard of seat socket)
        # s = 1: exact seated pose (Driving_Loop for L, Vehicle_Passenger_Idle_Loop for R; 0 deg / 0 mm seam)
        s = (1.0 - u_raw) if exiting else u_raw

        p_turn = _smoothstep(s / 0.24)
        p_duck = _smoothstep((s - 0.12) / 0.30) * (1.0 - _smoothstep((s - 0.58) / 0.32))
        p_slide = _smoothstep((s - 0.22) / 0.48)
        p_settle = _smoothstep((s - 0.64) / 0.36)

        world_q, local_rot = _init_frame(u1)

        # Pelvis starts cleanly OUTSIDE vehicle (X=+/-1.16 m in seat space -> X_world=+/-1.54 m)
        # A half crouch outside the door, then the pelvis lowers while it crosses the sill. The torso duck keeps
        # the head below 1.35 m before it passes the roof rail at |X| = 0.35 m.
        stand_p = Vector((sign * 1.16, u1_pelvis_y - 0.04, -0.26))
        crouch_out_p = Vector((sign * 0.95, 0.78, -0.28))
        mid_sill_p = Vector((sign * 0.46, 0.62, -0.32))

        if s < 0.24:
            p_world = stand_p.lerp(crouch_out_p, _smoothstep(s / 0.24))
        elif s < 0.54:
            p_world = crouch_out_p.lerp(mid_sill_p, _smoothstep((s - 0.24) / 0.30))
        else:
            p_world = mid_sill_p.lerp(seat_pelvis_world, _smoothstep((s - 0.54) / 0.46))

        # Face inward (-X on left side, +X on right side) toward seat while stepping in, then square forward (+Z)
        yaw_in = -sign * 66.0 * (1.0 - p_settle) * (0.45 + 0.55 * p_turn)
        pitch_duck = 42.0 * p_duck - 4.0 * p_settle
        roll_in = -sign * 8.0 * p_duck

        spine_deltas = {
            'pelvis': _world_q_from_euler(pitch_duck * 0.30, yaw_in * 0.80, roll_in * 0.30),
            'spine_01': _world_q_from_euler(pitch_duck * 0.60, yaw_in * 0.88, roll_in * 0.55),
            'spine_02': _world_q_from_euler(pitch_duck * 0.85, yaw_in * 0.94, roll_in * 0.78),
            'spine_03': _world_q_from_euler(pitch_duck, yaw_in, roll_in),
            'neck_01': _world_q_from_euler(pitch_duck * 0.45, yaw_in * 0.60, 0.0),
            'Head': _world_q_from_euler(14.0 * p_duck, yaw_in * 0.30, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        _apply_clavicles(u1, world_q, local_rot, spine_deltas['spine_03'])

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        # Feet: keep outside foot planted until pelvis clears sill, while inboard foot steps in first
        inner_step = _smoothstep((s - 0.16) / 0.44)
        outer_step = _smoothstep((s - 0.52) / 0.40)
        if is_left:
            stand_fl = Vector((1.20, u1_ankle_y, -0.18))
            stand_fr = Vector((1.02, u1_ankle_y, -0.34))
            l_step, r_step = outer_step, inner_step
        else:
            stand_fl = Vector((-1.02, u1_ankle_y, -0.34))
            stand_fr = Vector((-1.20, u1_ankle_y, -0.18))
            l_step, r_step = inner_step, outer_step

        tgt_fr = stand_fr.lerp(_DRIVE_FOOT_R, r_step) + Vector((0.0, 0.24 * math.sin(r_step * math.pi), 0.0))
        tgt_fl = stand_fl.lerp(_DRIVE_FOOT_L, l_step) + Vector((0.0, 0.26 * math.sin(l_step * math.pi), 0.0))

        # Knee poles swing smoothly from facing inward (-sign * X) toward +Z (forward)
        pole_dir = Vector((-sign * 0.38 * (1.0 - p_settle), 0.10, 0.20 + 0.30 * p_settle))
        pole_l = hip_l + pole_dir + Vector((0.12, 0.0, 0.08))
        pole_r = hip_r + pole_dir + Vector((-0.10, 0.0, 0.08))
        foot_yaw_l = yaw_in * (1.0 - l_step)
        foot_yaw_r = yaw_in * (1.0 - r_step)
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_l, _world_q_from_euler(0.0, foot_yaw_l, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_r, _world_q_from_euler(0.0, foot_yaw_r, 0.0))

        # Hands: purposeful transition from outside ready -> dash/roof frame brace -> seated target
        if is_left:
            stand_hl = Vector((1.14, 0.92, -0.04))
            mid_hl = Vector((0.50, 0.86, 0.02))
            stand_hr = Vector((0.96, 0.90, -0.40))
            mid_hr = Vector((0.22, 0.94, 0.14))
        else:
            stand_hl = Vector((-0.96, 0.90, -0.40))
            mid_hl = Vector((-0.22, 0.94, 0.14))
            stand_hr = Vector((-1.14, 0.92, -0.04))
            mid_hr = Vector((-0.50, 0.86, 0.02))

        if s < 0.46:
            k = _smoothstep(s / 0.46)
            tgt_hl = stand_hl.lerp(mid_hl, k)
            tgt_hr = stand_hr.lerp(mid_hr, k)
        else:
            k = _smoothstep((s - 0.46) / 0.54)
            tgt_hl = mid_hl.lerp(seat_hand_l, k)
            tgt_hr = mid_hr.lerp(seat_hand_r, k)

        q_hl = _slerp_short(q_stand_hl, q_seat_hl, p_slide)
        q_hr = _slerp_short(q_stand_hr, q_seat_hr, p_slide)
        pole_al = sh_l + Vector((0.24, -0.28, -0.18))
        pole_ar = sh_r + Vector((-0.24, -0.28, -0.18))
        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_al, q_hl)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_ar, q_hr)
        local_rot.update(curls)

        # Ground feet at -0.108 m (exact asphalt Y=0.002 m when mounted to seat socket at Y=+0.11 m!)
        # then blend cleanly into exact seated pelvis height over sill clearance
        p_grounded = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=-0.108)
        p_raw = q_root_inv @ p_world
        p_local = p_grounded.lerp(p_raw, _smoothstep((s - 0.24) / 0.42))

        # Final blend directly into exact seated reference pose so seam is 0.0 deg / 0.0 mm
        if seat_rots is not None and p_settle > 0.0:
            for j in range(len(u1.names)):
                local_rot[j] = _slerp_short(local_rot[j], seat_rots[j], p_settle)
            p_local = p_local.lerp(seat_pelvis_local, p_settle)

        if idx == steps // 4:
            _log_contact_diagnostics(name, u1, body_mesh, local_rot, p_local, ('pelvis', 'foot_l', 'foot_r'))

        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    _verify_clip_continuity(u1, name, frame_rots, frame_pelvis)
    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


def _build_vehicle_passenger_brace(
    u1: Ual1SkeletonState,
    body_mesh,
    driving_pose: tuple[dict[int, Quaternion], Vector] | None,
) -> dict:
    """High-speed pursuit passenger brace: left hand grips the left knee, right hand holds the grab handle above the door."""
    name = 'Vehicle_Passenger_Brace_Loop'
    duration = 1.6
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 46.0, 46.0)

    drive_pelvis_local = driving_pose[1] if driving_pose is not None else (q_root_inv @ _DRIVE_PELVIS)
    drive_pelvis_world = u1.rest_q[u1.index['root']] @ drive_pelvis_local

    q_dash_hl = _orient_hand_world(u1, 'l', Vector((0.04, -0.34, 0.94)), Vector((-0.16, -0.93, -0.33)))
    q_roof_hr = _orient_hand_world(u1, 'r', Vector((0.18, 0.86, 0.48)), Vector((0.92, -0.28, 0.26)))

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u = float(t / duration)
        ph = u * math.tau
        jolt = math.sin(ph * 2.0)
        sway = math.sin(ph)

        world_q, local_rot = _init_frame(u1)
        p_world = drive_pelvis_world + Vector((0.015 * sway, 0.004 * jolt, 0.01))

        spine_deltas = {
            'pelvis': _world_q_from_euler(2.0, 4.0, 2.5 * sway),
            'spine_01': _world_q_from_euler(6.0 + 1.5 * jolt, 5.0, 4.0 * sway),
            'spine_02': _world_q_from_euler(10.0 + 2.0 * jolt, 6.0, 5.5 * sway),
            'spine_03': _world_q_from_euler(13.0 + 2.5 * jolt, 6.0, 6.5 * sway),
            'neck_01': _world_q_from_euler(-3.0, 4.0 + 6.0 * sway, 0.0),
            'Head': _world_q_from_euler(-6.0 - 2.0 * jolt, 14.0 * sway, -3.0 * sway),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        _apply_clavicles(u1, world_q, local_rot, spine_deltas['spine_03'],
                         l_euler=(4.0, 4.0, 2.0), r_euler=(8.0, -6.0, -8.0))

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l, sh_r = fk_pos[u1.index['upperarm_l']], fk_pos[u1.index['upperarm_r']]
        hip_l, hip_r = fk_pos[u1.index['thigh_l']], fk_pos[u1.index['thigh_r']]

        pole_l = hip_l + Vector((0.12, 0.12, 0.45))
        pole_r = hip_r + Vector((-0.12, 0.12, 0.45))
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, _DRIVE_FOOT_L, pole_l, _world_q_from_euler(0.0, 4.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, _DRIVE_FOOT_R, pole_r, _world_q_from_euler(0.0, -4.0, 0.0))

        # The knee is always there. A dash 0.8 m from the shoulder is out of reach, and a hand at it floats.
        tgt_hl = Vector((0.175, 0.715 + 0.004 * jolt, 0.045))
        tgt_hr = Vector((-0.40 + 0.010 * sway, 1.36 + 0.008 * jolt, 0.04))
        pole_al = sh_l + Vector((0.26, -0.26, -0.18))
        pole_ar = sh_r + Vector((-0.30, -0.16, -0.14))
        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_al, q_dash_hl)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_ar, q_roof_hr)
        local_rot.update(curls)

        p_local = q_root_inv @ p_world
        if idx == steps // 4:
            _log_contact_diagnostics(name, u1, body_mesh, local_rot, p_local, ('pelvis', 'foot_l', 'foot_r'))
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    _verify_clip_continuity(u1, name, frame_rots, frame_pelvis)
    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


def _build_vehicle_driver_reverse(
    u1: Ual1SkeletonState,
    body_mesh,
    driving_pose: tuple[dict[int, Quaternion], Vector] | None,
) -> dict:
    """Driver backing-up pose: left hand on wheel top, right arm draped toward passenger seatback, looking rearward."""
    name = 'Vehicle_Driver_Reverse_Loop'
    duration = 2.0
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 44.0, 26.0)

    drive_pelvis_local = driving_pose[1] if driving_pose is not None else (q_root_inv @ _DRIVE_PELVIS)
    drive_pelvis_world = u1.rest_q[u1.index['root']] @ drive_pelvis_local

    q_wheel_hl = _orient_hand_world(u1, 'l', Vector((-0.26, -0.08, 0.96)), Vector((-0.18, -0.98, -0.08)))
    q_seat_hr = _orient_hand_world(u1, 'r', Vector((-0.45, -0.18, -0.87)), Vector((0.15, -0.97, 0.16)))

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u = float(t / duration)
        ph = u * math.tau
        steer = math.sin(ph)
        breath = math.sin(ph)

        world_q, local_rot = _init_frame(u1)
        p_world = drive_pelvis_world + Vector((-0.02, 0.002 * breath, 0.01))

        # Twist spine & head cleanly toward -X/-Z (over right shoulder) to check behind vehicle
        spine_deltas = {
            'pelvis': _world_q_from_euler(-2.0, -8.0, 2.0),
            'spine_01': _world_q_from_euler(0.0, -18.0, 3.0),
            'spine_02': _world_q_from_euler(2.0 + 1.0 * breath, -30.0, 3.5),
            'spine_03': _world_q_from_euler(4.0 + 1.2 * breath, -42.0 - 3.0 * steer, 3.0),
            'neck_01': _world_q_from_euler(2.0, -56.0 - 4.0 * steer, 0.0),
            'Head': _world_q_from_euler(0.0, -74.0 - 6.0 * steer, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        _apply_clavicles(u1, world_q, local_rot, spine_deltas['spine_03'])

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l, sh_r = fk_pos[u1.index['upperarm_l']], fk_pos[u1.index['upperarm_r']]
        hip_l, hip_r = fk_pos[u1.index['thigh_l']], fk_pos[u1.index['thigh_r']]

        pole_l = hip_l + Vector((0.12, 0.10, 0.45))
        pole_r = hip_r + Vector((-0.12, 0.10, 0.45))
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, _DRIVE_FOOT_L, pole_l, _world_q_from_euler(0.0, 4.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, _DRIVE_FOOT_R, pole_r, _world_q_from_euler(0.0, -4.0, 0.0))

        tgt_hl = Vector((0.02 + 0.045 * steer, 0.975, 0.145))
        # Top inner corner of the passenger seatback (seat space). The arm passes above the driver seatback.
        tgt_hr = Vector((-0.52, 1.00 + 0.006 * breath, -0.57))
        pole_al = sh_l + Vector((0.26, -0.24, -0.14))
        pole_ar = sh_r + Vector((-0.24, -0.22, -0.22))
        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_al, q_wheel_hl)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_ar, q_seat_hr)
        local_rot.update(curls)

        p_local = q_root_inv @ p_world
        if idx == steps // 4:
            _log_contact_diagnostics(name, u1, body_mesh, local_rot, p_local, ('pelvis', 'foot_l', 'foot_r'))
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    _verify_clip_continuity(u1, name, frame_rots, frame_pelvis)
    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 3. BIKE RIDE LOOP + BIKE MOUNT / DISMOUNT L
# ==========================================================================

def _build_bike_ride_loop(u1: Ual1SkeletonState, body_mesh) -> dict:
    name = 'Bike_Ride_Loop'
    duration = 1.6
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 46.0, 46.0)

    q_hl = _orient_hand_world(u1, 'l', Vector((-0.14, -0.20, 0.97)), Vector((0.0, -0.98, -0.20)))
    q_hr = _orient_hand_world(u1, 'r', Vector((0.14, -0.20, 0.97)), Vector((0.0, -0.98, -0.20)))

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u = float(t / duration)
        ph = u * math.tau
        bob = 0.010 * math.sin(ph * 2.0)
        lean = 4.0 * math.sin(ph)
        steer = 0.022 * math.sin(ph)

        world_q, local_rot = _init_frame(u1)

        # Sportbike straddle seated snugly on top of y=0.655 m saddle (preset ~+10 mm, raw ~+95 mm)
        p_world = Vector((0.0, 0.790 + bob, -0.22))
        spine_deltas = {
            'pelvis': _world_q_from_euler(18.0, 0.0, lean * 0.40),
            'spine_01': _world_q_from_euler(24.0, 0.0, lean * 0.60),
            'spine_02': _world_q_from_euler(30.0, 0.0, lean * 0.80),
            'spine_03': _world_q_from_euler(34.0, 0.0, lean),
            'neck_01': _world_q_from_euler(8.0, 0.0, lean * 0.35),
            'Head': _world_q_from_euler(-6.0, -lean * 0.45, -lean * 0.30),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        _apply_clavicles(u1, world_q, local_rot, spine_deltas['spine_03'], (4.0, 6.0, 0.0), (4.0, -6.0, 0.0))

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        # Wide straddled legs with ankle at y=0.40 m so soles rest snugly ON TOP of y=0.23 m footpegs!
        tgt_fl = Vector((0.32, 0.40, -0.18))
        tgt_fr = Vector((-0.32, 0.40, -0.18))
        pole_l = hip_l + Vector((0.36, 0.08, 0.42))
        pole_r = hip_r + Vector((-0.36, 0.08, 0.42))
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_l, _world_q_from_euler(14.0, 10.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_r, _world_q_from_euler(14.0, -10.0, 0.0))

        # Wrists positioned just behind & above grips (y=1.06, z=0.29) so palms wrap grips cleanly with zero forearm clip!
        tgt_hl = Vector((0.34, 1.06 + bob * 0.4, 0.29 + steer))
        tgt_hr = Vector((-0.34, 1.06 + bob * 0.4, 0.29 - steer))
        pole_al = sh_l + Vector((0.26, -0.26, -0.18))
        pole_ar = sh_r + Vector((-0.26, -0.26, -0.18))
        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_al, q_hl)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_ar, q_hr)
        local_rot.update(curls)

        p_local = q_root_inv @ p_world
        if idx == steps // 4:
            _log_contact_diagnostics(name, u1, body_mesh, local_rot, p_local, ('pelvis', 'foot_l', 'foot_r'))
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    _verify_clip_continuity(u1, name, frame_rots, frame_pelvis)
    clip = _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)
    return clip, (frame_rots[0], frame_pelvis[0])


def _build_bike_mount_dismount(
    u1: Ual1SkeletonState,
    body_mesh,
    bike_pose: tuple[dict[int, Quaternion], Vector],
    *,
    dismounting: bool,
) -> dict:
    """Mount or dismount motorcycle/hover-bike from left (+X) entry_l socket into exact Bike_Ride_Loop pose."""
    name = 'Vehicle_Bike_Dismount_L' if dismounting else 'Vehicle_Bike_Mount_L'
    duration = 1.2 if dismounting else 1.3
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 44.0, 44.0)
    u1_pelvis_y = u1.rest_pos[u1.index['pelvis']].y
    u1_ankle_y = u1.rest_pos[u1.index['foot_l']].y

    bike_rots, bike_pelvis_local = bike_pose
    bike_pelvis_world = u1.rest_q[u1.index['root']] @ bike_pelvis_local

    q_stand_hl = _orient_hand_world(u1, 'l', Vector((-0.30, -0.88, 0.36)), Vector((-0.88, 0.28, -0.38)))
    q_stand_hr = _orient_hand_world(u1, 'r', Vector((-0.38, -0.84, 0.38)), Vector((0.88, 0.30, 0.36)))
    q_grip_hl = _orient_hand_world(u1, 'l', Vector((-0.14, -0.20, 0.97)), Vector((0.0, -0.98, -0.20)))
    q_grip_hr = _orient_hand_world(u1, 'r', Vector((0.14, -0.20, 0.97)), Vector((0.0, -0.98, -0.20)))

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u_raw = float(t / duration)
        s = (1.0 - u_raw) if dismounting else u_raw

        p_reach = _smoothstep(s / 0.32)
        p_swing = _smoothstep((s - 0.18) / 0.50)
        p_settle = _smoothstep((s - 0.66) / 0.34)

        world_q, local_rot = _init_frame(u1)

        # Pelvis glides from standing left of bike (+0.74 m) smoothly onto saddle (0.0, 0.790, -0.22)
        stand_p = Vector((0.74, u1_pelvis_y - 0.02, -0.20))
        mid_p = Vector((0.36, 0.92, -0.22))
        if s < 0.45:
            p_world = stand_p.lerp(mid_p, _smoothstep(s / 0.45))
        else:
            p_world = mid_p.lerp(bike_pelvis_world, _smoothstep((s - 0.45) / 0.55))

        yaw = -42.0 * (1.0 - p_settle) * (0.55 + 0.45 * p_reach)
        pitch = 16.0 * p_reach + 16.0 * p_settle
        roll = -10.0 * math.sin(p_swing * math.pi)
        spine_deltas = {
            'pelvis': _world_q_from_euler(pitch * 0.55, yaw * 0.75, roll * 0.40),
            'spine_01': _world_q_from_euler(pitch * 0.75, yaw * 0.85, roll * 0.65),
            'spine_02': _world_q_from_euler(pitch * 0.90, yaw * 0.92, roll * 0.85),
            'spine_03': _world_q_from_euler(pitch, yaw, roll),
            'neck_01': _world_q_from_euler(pitch * 0.25, yaw * 0.50, 0.0),
            'Head': _world_q_from_euler(-4.0 * p_settle, yaw * 0.20, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        _apply_clavicles(u1, world_q, local_rot, spine_deltas['spine_03'])

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l, sh_r = fk_pos[u1.index['upperarm_l']], fk_pos[u1.index['upperarm_r']]
        hip_l, hip_r = fk_pos[u1.index['thigh_l']], fk_pos[u1.index['thigh_r']]

        # Right leg swings high up & over rear saddle; left foot stays planted then lifts to left peg
        stand_fl = Vector((0.76, u1_ankle_y, -0.14))
        stand_fr = Vector((0.64, u1_ankle_y, -0.28))
        peg_fl = Vector((0.32, 0.40, -0.18))
        peg_fr = Vector((-0.32, 0.40, -0.18))
        l_lift = _smoothstep((s - 0.58) / 0.36)

        arc_r = math.sin(p_swing * math.pi)
        # The ankle peaks at 0.80 m above the seat socket, so the sole clears the pillion and the panniers.
        tgt_fr = stand_fr.lerp(peg_fr, p_swing) + Vector((0.0, 0.54 * arc_r, -0.12 * arc_r))
        tgt_fl = stand_fl.lerp(peg_fl, l_lift) + Vector((0.0, 0.14 * math.sin(l_lift * math.pi), 0.0))

        pole_l = hip_l + Vector((0.28, 0.08, 0.38))
        pole_r = hip_r + Vector((-0.34, 0.22 * arc_r + 0.12, 0.36))
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_l, _world_q_from_euler(10.0 * l_lift, yaw * (1.0 - l_lift) + 10.0 * l_lift, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_r, _world_q_from_euler(14.0 * p_swing, yaw * (1.0 - p_swing) - 10.0 * p_swing, 0.0))

        # Hands grab handlebars early for realistic support while swinging leg over
        stand_hl = Vector((0.74, 0.96, 0.04))
        stand_hr = Vector((0.58, 0.96, -0.26))
        grip_hl = Vector((0.34, 1.06, 0.29))
        grip_hr = Vector((-0.34, 1.06, 0.29))
        k_hand = _smoothstep(s / 0.42)
        tgt_hl = stand_hl.lerp(grip_hl, k_hand)
        tgt_hr = stand_hr.lerp(grip_hr, _smoothstep((s - 0.10) / 0.45))

        q_hl = _slerp_short(q_stand_hl, q_grip_hl, k_hand)
        q_hr = _slerp_short(q_stand_hr, q_grip_hr, _smoothstep((s - 0.10) / 0.45))
        pole_al = sh_l + Vector((0.26, -0.26, -0.18))
        pole_ar = sh_r + Vector((-0.26, -0.26, -0.18))
        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_al, q_hl)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_ar, q_hr)
        local_rot.update(curls)

        p_grounded = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        p_raw = q_root_inv @ p_world
        p_local = p_grounded.lerp(p_raw, _smoothstep((s - 0.32) / 0.36))

        if p_settle > 0.0:
            for j in range(len(u1.names)):
                local_rot[j] = _slerp_short(local_rot[j], bike_rots[j], p_settle)
            p_local = p_local.lerp(bike_pelvis_local, p_settle)

        if idx == steps // 4:
            _log_contact_diagnostics(name, u1, body_mesh, local_rot, p_local, ('pelvis', 'foot_l', 'foot_r'))
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    _verify_clip_continuity(u1, name, frame_rots, frame_pelvis)
    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 4 & 5. DRIVE SHOOT L & DRIVE SHOOT R
# ==========================================================================

def _build_drive_shoot(
    u1: Ual1SkeletonState,
    body_mesh,
    driving_pose: tuple[dict[int, Quaternion], Vector] | None,
    *,
    side: str,
) -> dict:
    """Seated drive-by shooting out left (+X, driver) or right (-X, passenger) open car window."""
    is_left = (side == 'l')
    sign = 1.0 if is_left else -1.0
    name = 'Drive_Shoot_L' if is_left else 'Drive_Shoot_R'
    duration = 0.9
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 44.0, 44.0)

    drive_pelvis_local = driving_pose[1] if driving_pose is not None else (q_root_inv @ _DRIVE_PELVIS)
    drive_pelvis_world = u1.rest_q[u1.index['root']] @ drive_pelvis_local

    q_wheel_r = _orient_hand_world(u1, 'r', Vector((0.18, 0.10, 0.98)), Vector((0.96, -0.22, -0.15)))
    q_wheel_l = _orient_hand_world(u1, 'l', Vector((-0.18, 0.10, 0.98)), Vector((-0.96, -0.22, -0.15)))

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u = float(t / duration)
        recoil = 0.0
        for fire_u in (0.18, 0.56):
            du = u - fire_u
            if 0.0 <= du <= 0.22:
                k = du / 0.22
                recoil += math.sin(k * math.pi) * (1.0 - 0.35 * k)

        world_q, local_rot = _init_frame(u1)

        p_world = drive_pelvis_world + Vector((sign * 0.03, 0.0, 0.01))
        yaw = sign * 36.0
        lean = -sign * 6.0
        spine_deltas = {
            'pelvis': _world_q_from_euler(-4.0, yaw * 0.18, lean * 0.22),
            'spine_01': _world_q_from_euler(-2.0, yaw * 0.42, lean * 0.50),
            'spine_02': _world_q_from_euler(2.0, yaw * 0.70, lean * 0.75),
            'spine_03': _world_q_from_euler(4.0 - 3.0 * recoil, yaw, lean),
            'neck_01': _world_q_from_euler(2.0, yaw * 1.15, 0.0),
            'Head': _world_q_from_euler(0.0, sign * 72.0, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        _apply_clavicles(u1, world_q, local_rot, spine_deltas['spine_03'])

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        pole_l = hip_l + Vector((0.12, 0.10, 0.45))
        pole_r = hip_r + Vector((-0.12, 0.10, 0.45))
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, _DRIVE_FOOT_L, pole_l, _world_q_from_euler(0.0, 4.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, _DRIVE_FOOT_R, pole_r, _world_q_from_euler(0.0, -4.0, 0.0))

        # Aim straight out open side window (+X for driver left, -X for passenger right), well above sill
        aim_dir = Vector((sign * 0.96, 0.08 + 0.14 * recoil, 0.22)).normalized()
        sh_shoot = sh_l if is_left else sh_r
        tgt_shoot = sh_shoot + aim_dir * (0.55 - 0.06 * recoil) + Vector((0.0, 0.04 + 0.05 * recoil, 0.0))
        pole_shoot = sh_shoot + Vector((sign * 0.14, -0.34, -0.18))
        q_shoot = _orient_hand_world(u1, side, aim_dir, Vector((0.0, 0.0, 1.0)))

        if is_left:
            _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_shoot, pole_shoot, q_shoot)
            _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, _DRIVE_HAND_R, sh_r + Vector((-0.24, -0.26, -0.14)), q_wheel_r)
        else:
            _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_shoot, pole_shoot, q_shoot)
            _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, _DRIVE_HAND_L, sh_l + Vector((0.24, -0.26, -0.14)), q_wheel_l)

        local_rot.update(curls)
        p_local = q_root_inv @ p_world
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    _verify_clip_continuity(u1, name, frame_rots, frame_pelvis)
    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 6. VAULT LOW (~1.0 m parkour obstacle vault, clears 1.0 m at raw & preset scale)
# ==========================================================================

def _build_vault_low(u1: Ual1SkeletonState, body_mesh) -> dict:
    name = 'Vault_Low'
    duration = 1.0
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 18.0, 32.0)
    u1_pelvis_y = u1.rest_pos[u1.index['pelvis']].y
    u1_ankle_y = u1.rest_pos[u1.index['foot_l']].y

    # Continuous hand orientations (SLERPed smoothly — zero threshold flips!)
    q_rest_l = _orient_hand_world(u1, 'l', Vector((0.10, -0.94, 0.32)), Vector((-0.94, 0.05, 0.32)))
    q_plant_l = _orient_hand_world(u1, 'l', Vector((0.0, -0.08, 0.99)), Vector((0.0, -0.99, -0.08)))
    q_rest_r = _orient_hand_world(u1, 'r', Vector((-0.10, -0.94, 0.32)), Vector((0.94, 0.05, 0.32)))
    q_bal_r = _orient_hand_world(u1, 'r', Vector((-0.72, 0.62, 0.30)), Vector((0.35, -0.25, 0.90)))

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u = float(t / duration)
        # Wide C1 curves so knees & elbows move smoothly across the full 1.0 s clip
        p_takeoff = math.sin(_smoothstep(u / 0.24) * math.pi) if u <= 0.24 else 0.0
        p_air = math.sin(_smoothstep((u - 0.12) / 0.74) * math.pi) if 0.12 <= u <= 0.86 else 0.0
        p_land = math.sin(_smoothstep((u - 0.76) / 0.24) * math.pi) if u >= 0.76 else 0.0
        # Plant curve stays solidly at 1.0 during middle contact phase [0.24..0.58] so palm locks on barrier!
        if u < 0.24:
            plant_k = _smoothstep((u - 0.04) / 0.20)
        elif u <= 0.58:
            plant_k = 1.0
        else:
            plant_k = 1.0 - _smoothstep((u - 0.58) / 0.26)

        world_q, local_rot = _init_frame(u1)

        # High clearance arc so EVEN showcase core_athletic (0.92 legRatio) clears >= 1.02 m barrier
        # while keeping left shoulder within arm reach of the y=1.08 m barrier plant point!
        p_y = u1_pelvis_y - 0.10 * p_takeoff + 0.52 * p_air - 0.12 * p_land
        p_x = -0.18 * p_air
        p_z = 0.08 * p_air
        p_world = Vector((p_x, p_y, p_z))

        pitch = 20.0 * p_takeoff + 44.0 * p_air + 16.0 * p_land
        roll = -52.0 * p_air
        yaw = 20.0 * p_air
        spine_deltas = {
            'pelvis': _world_q_from_euler(pitch * 0.70, yaw, roll),
            'spine_01': _world_q_from_euler(pitch * 0.78, yaw * 0.7, roll * 0.80),
            'spine_02': _world_q_from_euler(pitch * 0.88, yaw * 0.4, roll * 0.60),
            'spine_03': _world_q_from_euler(pitch, yaw * 0.15, roll * 0.40),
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

        # Tucked sideways legs clearing > 1.0 m at both raw (1.38 m) and core_athletic (>=1.02 m) scales
        fl_ground = Vector((0.12, u1_ankle_y, 0.06 - 0.14 * p_takeoff))
        fr_ground = Vector((-0.12, u1_ankle_y, -0.06 + 0.12 * p_land))
        fl_tuck = Vector((-0.50, 1.46, -0.14))
        fr_tuck = Vector((-0.68, 1.54, 0.04))

        tgt_fl = fl_ground.lerp(fl_tuck, p_air)
        tgt_fr = fr_ground.lerp(fr_tuck, p_air)
        pole_l = hip_l + Vector((-0.24 * p_air + 0.08, 0.26 * p_air, 0.42))
        pole_r = hip_r + Vector((-0.36 * p_air - 0.08, 0.30 * p_air, 0.42))
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_l, _world_q_from_euler(20.0 * p_air, 0.0, -40.0 * p_air))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_r, _world_q_from_euler(24.0 * p_air, 0.0, -46.0 * p_air))

        # Left hand plants solidly at barrier top (~1.16 m raw -> >=1.02 m showcase) with ZERO drift during support
        hl_rest = Vector((0.24, 0.94, 0.06))
        hl_plant = Vector((0.30, 1.16, 0.18))
        tgt_hl = hl_rest.lerp(hl_plant, plant_k)
        q_hl = _slerp_short(q_rest_l, q_plant_l, plant_k)

        # Right counterbalance arm sweeps smoothly outward-and-up with pole strictly behind-down (zero branch flip!)
        hr_rest = Vector((-0.24, 0.94, 0.06))
        hr_balance = sh_r + Vector((-0.38, 0.26, 0.18))
        tgt_hr = hr_rest.lerp(hr_balance, p_air)
        q_hr = _slerp_short(q_rest_r, q_bal_r, p_air)

        pole_al = sh_l + Vector((0.26, 0.04, -0.28))
        pole_ar = sh_r + Vector((-0.14, -0.34, -0.36))
        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_al, q_hl)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_ar, q_hr)
        local_rot.update(curls)

        p_grounded = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        p_raw = q_root_inv @ p_world
        air_blend = _smoothstep(p_air / 0.22) if p_air > 0.0 else 0.0
        p_local = p_grounded.lerp(p_raw, air_blend)
        if idx == steps // 2:
            _log_contact_diagnostics(name, u1, body_mesh, local_rot, p_local, ('pelvis', 'hand_l', 'foot_l', 'foot_r'))

        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    _verify_clip_continuity(u1, name, frame_rots, frame_pelvis)
    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 7. CLIMB VAULT HIGH (~2.0 m ledge grab, pull-up & mantle)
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

    q_rest_l = _orient_hand_world(u1, 'l', Vector((0.08, -0.94, 0.32)), Vector((-0.94, 0.05, 0.32)))
    q_rest_r = _orient_hand_world(u1, 'r', Vector((-0.08, -0.94, 0.32)), Vector((0.94, 0.05, 0.32)))
    q_grab_l = _orient_hand_world(u1, 'l', Vector((0.0, 0.55, 0.83)), Vector((0.0, -0.83, 0.55)))
    q_grab_r = _orient_hand_world(u1, 'r', Vector((0.0, 0.55, 0.83)), Vector((0.0, -0.83, 0.55)))
    q_press_l = _orient_hand_world(u1, 'l', Vector((0.0, -0.15, 0.98)), Vector((0.0, -0.98, -0.15)))
    q_press_r = _orient_hand_world(u1, 'r', Vector((0.0, -0.15, 0.98)), Vector((0.0, -0.98, -0.15)))

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u = float(t / duration)
        p_reach = _smoothstep(u / 0.28)
        p_pull = _smoothstep((u - 0.26) / 0.34)
        p_mantle = _smoothstep((u - 0.56) / 0.26)
        p_stand = _smoothstep((u - 0.80) / 0.20)

        world_q, local_rot = _init_frame(u1)

        # Jump-reach elevates pelvis +0.28 m at peak grab so BOTH raw and showcase (>=2.01 m) reach a 2.0 m ledge!
        jump_lift = math.sin(_smoothstep((u - 0.06) / 0.44) * math.pi) if 0.06 <= u <= 0.50 else 0.0
        p_y = (
            u1_pelvis_y
            + 0.28 * jump_lift
            + 0.16 * math.sin(p_pull * math.pi)
            - 0.14 * math.sin(p_mantle * math.pi)
        )
        p_z = -0.08 * p_reach * (1.0 - p_mantle) + 0.06 * p_mantle * (1.0 - p_stand)
        p_world = Vector((0.0, p_y, p_z))

        pitch = -8.0 * p_reach * (1.0 - p_pull) + 32.0 * math.sin(p_mantle * math.pi) + 12.0 * p_pull * (1.0 - p_stand)
        spine_deltas = {
            'pelvis': _world_q_from_euler(pitch * 0.5, 0.0, 0.0),
            'spine_01': _world_q_from_euler(pitch * 0.7, 0.0, 0.0),
            'spine_02': _world_q_from_euler(pitch * 0.9, 0.0, 0.0),
            'spine_03': _world_q_from_euler(pitch, 0.0, 0.0),
            'neck_01': _world_q_from_euler(-12.0 * p_reach * (1.0 - p_mantle), 0.0, 0.0),
            'Head': _world_q_from_euler(-14.0 * p_reach * (1.0 - p_mantle), 0.0, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        _apply_clavicles(
            u1, world_q, local_rot, spine_deltas['spine_03'],
            (-14.0 * p_reach * (1.0 - p_mantle), 0.0, 0.0),
            (-14.0 * p_reach * (1.0 - p_mantle), 0.0, 0.0),
        )

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        knee_hook = math.sin(_smoothstep((u - 0.28) / 0.50) * math.pi) if 0.28 <= u <= 0.78 else 0.0
        wall_push = math.sin(_smoothstep((u - 0.14) / 0.46) * math.pi) if 0.14 <= u <= 0.60 else 0.0
        tgt_fr = Vector((-0.14, u1_ankle_y + 0.52 * knee_hook, 0.04 + 0.28 * knee_hook))
        tgt_fl = Vector((0.14, u1_ankle_y + 0.26 * wall_push, -0.04 - 0.16 * wall_push))
        pole_l = hip_l + Vector((0.10, 0.10, 0.44))
        pole_r = hip_r + Vector((-0.14, 0.16, 0.44))
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_l, _world_q_from_euler(18.0 * wall_push, 0.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_r, _world_q_from_euler(12.0 * knee_hook, 0.0, 0.0))

        # Smooth forward arc up to 2.38 m ledge (preset wrist >= 2.00 m!) with strictly outboard-down-back elbow poles
        if u < 0.32:
            k = _smoothstep(u / 0.32)
            hy = 0.94 + 1.44 * k
            hz_v = 0.08 + 0.24 * math.sin(k * math.pi * 0.5) + 0.12 * math.sin(k * math.pi)
            q_hl = _slerp_short(q_rest_l, q_grab_l, k)
            q_hr = _slerp_short(q_rest_r, q_grab_r, k)
        elif u < 0.60:
            k = _smoothstep((u - 0.32) / 0.28)
            hy = 2.38 - 1.04 * k
            hz_v = 0.32 - 0.04 * k
            q_hl = _slerp_short(q_grab_l, q_press_l, k)
            q_hr = _slerp_short(q_grab_r, q_press_r, k)
        elif u < 0.80:
            k = _smoothstep((u - 0.60) / 0.20)
            hy = 1.34 - 0.44 * k
            hz_v = 0.28 - 0.08 * k
            q_hl = q_press_l
            q_hr = q_press_r
        else:
            k = _smoothstep((u - 0.80) / 0.20)
            hy = 0.90 + 0.04 * k
            hz_v = 0.20 - 0.12 * k
            q_hl = _slerp_short(q_press_l, q_rest_l, k)
            q_hr = _slerp_short(q_press_r, q_rest_r, k)

        tgt_hl = Vector((0.25, hy, hz_v))
        tgt_hr = Vector((-0.25, hy, hz_v))
        # Elbows stay strictly outboard & behind (-Z) while hands stay forward (+Z), lifting during mantle press
        mantle_elb_y = -0.18 + 0.34 * _smoothstep((u - 0.42) / 0.28) * (1.0 - _smoothstep((u - 0.78) / 0.22))
        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, sh_l + Vector((0.36, mantle_elb_y, -0.32)), q_hl)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, sh_r + Vector((-0.36, mantle_elb_y, -0.32)), q_hr)
        local_rot.update(curls)

        p_grounded = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        p_raw = q_root_inv @ p_world
        air_k = math.sin(_smoothstep((u - 0.08) / 0.68) * math.pi) if 0.08 <= u <= 0.76 else 0.0
        p_local = p_grounded.lerp(p_raw, air_k)
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    _verify_clip_continuity(u1, name, frame_rots, frame_pelvis)
    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 8 & 9. HANDSUP ENTER & HANDSUP IDLE LOOP (Surrender)
# ==========================================================================

def _build_handsup_clip(u1: Ual1SkeletonState, body_mesh, *, enter: bool) -> dict:
    name = 'HandsUp_Enter' if enter else 'HandsUp_Idle_Loop'
    duration = 0.75 if enter else 2.0
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    palms = _make_open_palm_curls(u1, 6.0, 6.0)
    u1_pelvis_y = u1.rest_pos[u1.index['pelvis']].y
    u1_ankle_y = u1.rest_pos[u1.index['foot_l']].y

    # Continuous hand SLERP from relaxed side-forward pose to raised palms-forward surrender (ZERO flip!)
    q_rest_hl = _orient_hand_world(u1, 'l', Vector((0.12, -0.92, 0.36)), Vector((-0.20, 0.34, 0.92)))
    q_rest_hr = _orient_hand_world(u1, 'r', Vector((-0.12, -0.92, 0.36)), Vector((0.20, 0.34, 0.92)))
    q_up_hl = _orient_hand_world(u1, 'l', Vector((0.08, 0.98, 0.14)), Vector((0.0, -0.14, 0.98)))
    q_up_hr = _orient_hand_world(u1, 'r', Vector((-0.08, 0.98, 0.14)), Vector((0.0, -0.14, 0.98)))

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u = float(t / duration)
        ph = u * math.tau
        k = _smoothstep(u) if enter else 1.0
        breathe = 0.0 if enter else math.sin(ph)
        glance = 0.0 if enter else 12.0 * math.sin(ph)

        world_q, local_rot = _init_frame(u1)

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

        tgt_fl = Vector((0.15, u1_ankle_y, 0.05))
        tgt_fr = Vector((-0.16, u1_ankle_y, -0.07 * k))
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, hip_l + Vector((0.10, 0.0, 0.42)), _world_q_from_euler(0.0, 8.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, hip_r + Vector((-0.10, 0.0, 0.42)), _world_q_from_euler(0.0, -10.0, 0.0))

        # Arc hands forward & outward as they rise so elbow pole NEVER crosses shoulder-wrist line!
        arc_fwd = 0.14 * math.sin(k * math.pi)
        arc_out = 0.06 * math.sin(k * math.pi)
        rest_hl = Vector((0.26, 0.94, 0.06))
        rest_hr = Vector((-0.26, 0.94, 0.06))
        up_hl = Vector((0.36, 1.72 + 0.018 * breathe, 0.14))
        up_hr = Vector((-0.36, 1.72 + 0.018 * breathe, 0.14))

        tgt_hl = rest_hl.lerp(up_hl, k) + Vector((arc_out, 0.0, arc_fwd))
        tgt_hr = rest_hr.lerp(up_hr, k) + Vector((-arc_out, 0.0, arc_fwd))

        # Continuous elbow pole: always strictly outboard and DOWN-BACK relative to shoulder->hand vector!
        pole_al = sh_l + Vector((0.34, -0.34, -0.24 * (1.0 - k) - 0.06 * k))
        pole_ar = sh_r + Vector((-0.34, -0.34, -0.24 * (1.0 - k) - 0.06 * k))

        q_hl = _slerp_short(q_rest_hl, q_up_hl, k)
        q_hr = _slerp_short(q_rest_hr, q_up_hr, k)
        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_al, q_hl)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_ar, q_hr)
        local_rot.update(palms)

        p_local = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        if idx == steps // 4:
            _log_contact_diagnostics(name, u1, body_mesh, local_rot, p_local, ('pelvis', 'foot_l', 'foot_r'))
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    _verify_clip_continuity(u1, name, frame_rots, frame_pelvis)
    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 10, 11 & 12. SHOPKEEPER IDLE LOOP, BECKON & SERVE
# ==========================================================================

def _build_shopkeeper_clip(u1: Ual1SkeletonState, body_mesh, *, mode: str) -> dict:
    """Counter-based vendor/shopkeeper animations (palms cleanly above 0.98 m counter at raw & preset scale)."""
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

    # y=1.15 m raw -> >=1.00 m on showcase core_athletic (cleanly ABOVE 0.98 m counter surface!)
    counter_hl = Vector((0.26, 1.15, 0.33))
    counter_hr = Vector((-0.26, 1.15, 0.33))
    q_counter_l = _orient_hand_world(u1, 'l', Vector((-0.14, -0.04, 0.99)), Vector((0.0, -0.99, -0.04)))
    q_counter_r = _orient_hand_world(u1, 'r', Vector((0.14, -0.04, 0.99)), Vector((0.0, -0.99, -0.04)))

    # Smooth cradle/present orientations: palms angled inward & slightly upward (continuous 75 deg turn from counter, NOT 180!)
    q_pick_l = _orient_hand_world(u1, 'l', Vector((-0.24, -0.10, 0.96)), Vector((-0.86, -0.46, -0.22)))
    q_pick_r = _orient_hand_world(u1, 'r', Vector((0.24, -0.10, 0.96)), Vector((0.86, -0.46, -0.22)))
    q_pres_l = _orient_hand_world(u1, 'l', Vector((-0.12, 0.14, 0.98)), Vector((-0.84, 0.52, -0.14)))
    q_pres_r = _orient_hand_world(u1, 'r', Vector((0.12, 0.14, 0.98)), Vector((0.84, 0.52, -0.14)))

    for idx, t in enumerate(times):
        u = float(t / duration)
        ph = u * math.tau
        s1 = math.sin(ph)

        world_q, local_rot = _init_frame(u1)

        if mode == 'idle':
            sway_x = 0.030 * s1
            lean_pitch = 9.0 + 1.8 * math.sin(ph * 2.0)
            head_yaw = 14.0 * math.sin(ph - 0.4)
            head_pitch = 3.0 * math.sin(ph * 2.0)
            p_world = Vector((sway_x, u1_pelvis_y - 0.020, -0.02))
            torso_yaw = 4.0 * s1
        elif mode == 'beckon':
            raise_k = math.sin(_smoothstep(u) * math.pi)
            sway_x = 0.025 * raise_k
            lean_pitch = 9.0 - 4.0 * raise_k
            head_yaw = -6.0 * raise_k
            head_pitch = 6.0 * math.sin(u * math.tau * 2.0) * raise_k
            p_world = Vector((sway_x, u1_pelvis_y - 0.018, -0.02))
            torso_yaw = -8.0 * raise_k
        else:
            reach_back = math.sin(_smoothstep(u / 0.40) * math.pi) if u <= 0.40 else 0.0
            present = math.sin(_smoothstep((u - 0.36) / 0.56) * math.pi) if 0.36 <= u <= 0.92 else 0.0
            sway_x = -0.03 * reach_back
            lean_pitch = 9.0 + 5.0 * reach_back + 10.0 * present
            head_yaw = -14.0 * reach_back
            head_pitch = 7.0 * present
            p_world = Vector((sway_x, u1_pelvis_y - 0.022 - 0.02 * reach_back, -0.02 + 0.05 * present))
            torso_yaw = -14.0 * reach_back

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

        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, Vector((0.15, u1_ankle_y, 0.03)), hip_l + Vector((0.08, 0.0, 0.42)), _world_q_from_euler(0.0, 10.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, Vector((-0.15, u1_ankle_y, -0.03)), hip_r + Vector((-0.08, 0.0, 0.42)), _world_q_from_euler(0.0, -10.0, 0.0))

        pole_al = sh_l + Vector((0.30, -0.22, -0.20))
        pole_ar = sh_r + Vector((-0.30, -0.22, -0.20))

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
            q_r = _slerp_short(q_counter_r, q_wave, _smoothstep(wave_env))
            pole_wave = sh_r + Vector((-0.32, -0.26, -0.18 * (1.0 - wave_env) + 0.02 * wave_env))
            _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_wave, q_r)
        else:
            reach_back = math.sin(_smoothstep(u / 0.40) * math.pi) if u <= 0.40 else 0.0
            present = math.sin(_smoothstep((u - 0.36) / 0.56) * math.pi) if 0.36 <= u <= 0.92 else 0.0
            # Keep pickup well forward & outboard of hips/thighs AND strictly >= 0.99 m on preset!
            hl_pick = Vector((0.28, 1.16, 0.18))
            hr_pick = Vector((-0.36, 1.16, 0.16))
            hl_pres = Vector((0.18, 1.20, 0.46))
            hr_pres = Vector((-0.18, 1.20, 0.46))
            tgt_hl = counter_hl.lerp(hl_pick, reach_back).lerp(hl_pres, present)
            tgt_hr = counter_hr.lerp(hr_pick, reach_back).lerp(hr_pres, present)
            q_l = _slerp_short(_slerp_short(q_counter_l, q_pick_l, reach_back), q_pres_l, present)
            q_r = _slerp_short(_slerp_short(q_counter_r, q_pick_r, reach_back), q_pres_r, present)
            _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_al, q_l)
            _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_ar, q_r)

        local_rot.update(palms)
        p_local = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        if idx == steps // 4:
            _log_contact_diagnostics(name, u1, body_mesh, local_rot, p_local, ('pelvis', 'foot_l', 'foot_r'))
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    _verify_clip_continuity(u1, name, frame_rots, frame_pelvis)
    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


def build_extra_action_clips(
    u1: Ual1SkeletonState,
    body_mesh,
    source_path: Path | None = None,
) -> list[dict]:
    """Build all 19 vehicle, traversal, surrender, and shopkeeper UAL1 clips."""
    driving_pose = _sample_driving_loop_pose(u1, source_path)
    passenger_clip, passenger_pose = _build_vehicle_passenger_idle(u1, body_mesh, driving_pose)
    bike_clip, bike_pose = _build_bike_ride_loop(u1, body_mesh)
    return [
        _build_vehicle_enter_exit(u1, body_mesh, driving_pose, exiting=False, side='l'),
        _build_vehicle_enter_exit(u1, body_mesh, driving_pose, exiting=True, side='l'),
        _build_vehicle_enter_exit(u1, body_mesh, passenger_pose, exiting=False, side='r'),
        _build_vehicle_enter_exit(u1, body_mesh, passenger_pose, exiting=True, side='r'),
        passenger_clip,
        _build_vehicle_passenger_brace(u1, body_mesh, driving_pose),
        _build_vehicle_driver_reverse(u1, body_mesh, driving_pose),
        bike_clip,
        _build_bike_mount_dismount(u1, body_mesh, bike_pose, dismounting=False),
        _build_bike_mount_dismount(u1, body_mesh, bike_pose, dismounting=True),
        _build_drive_shoot(u1, body_mesh, driving_pose, side='l'),
        _build_drive_shoot(u1, body_mesh, driving_pose, side='r'),
        _build_vault_low(u1, body_mesh),
        _build_climb_vault_high(u1, body_mesh),
        _build_handsup_clip(u1, body_mesh, enter=True),
        _build_handsup_clip(u1, body_mesh, enter=False),
        _build_shopkeeper_clip(u1, body_mesh, mode='idle'),
        _build_shopkeeper_clip(u1, body_mesh, mode='beckon'),
        _build_shopkeeper_clip(u1, body_mesh, mode='serve'),
    ]
