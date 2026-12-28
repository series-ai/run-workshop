"""Procedural tactical shooter animations targeting the exact 53-joint Quaternius UAL1 skeleton:
  - Prone_Idle_Loop   (2.0 s, cyclic face-down aiming idle with true multi-point ground contact)
  - Prone_Crawl_Fwd   (1.6 s, cyclic alternating leopard crawl with grounded forearm & knee support)
  - Downed_Idle_Loop  (2.0 s, cyclic DBNO seated/propped wounded idle with grounded pelvis & rear hand)
  - Drag_Ally_Loop    (1.4 s, cyclic back-leaning backward rescue drag with lock-stepped stance foot)
  - Bow_Draw_Hold     (1.6 s, cyclic archer full-draw hold with cheek/jaw anchor)
  - Bow_Shoot         (1.1 s, C1-continuous full-draw release, ear follow-through & smooth recovery)

All clips use analytical 2-bone IK for limbs + exact rest-space finger grip curls +
per-frame mesh floor-contact grounding verified against `body_athletic` vertices.
"""

from __future__ import annotations

import math
import numpy as np
from mathutils import Euler, Quaternion, Vector

import polykit as pk
from retarget import (
    Ual1SkeletonState,
    _pack_clip_tracks,
    _quat_from_axes,
    _rot_xyz,
    _solve_2bone_arm_ik,
    _split_forearm_twist,
)


def _world_q_from_euler(rx_deg: float, ry_deg: float, rz_deg: float) -> Quaternion:
    return Euler((math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg)), 'XYZ').to_quaternion().normalized()


def _smoothstep(x: float) -> float:
    x = max(0.0, min(1.0, x))
    return x * x * (3.0 - 2.0 * x)


def _make_grip_curls(u1: Ual1SkeletonState, left_deg: float = 34.0, right_deg: float = 38.0) -> dict[int, Quaternion]:
    """Natural curled finger pose so hands look gripping/clenched rather than flat T-pose paddles."""
    curls: dict[int, Quaternion] = {}
    for side, deg in (('l', left_deg), ('r', right_deg)):
        sign = 1.0 if side == 'l' else -1.0
        for finger in ('index', 'middle', 'ring', 'pinky'):
            for seg, mult in (('01', 0.65), ('02', 0.90), ('03', 0.70)):
                name = f'{finger}_{seg}_{side}'
                j = u1.index[name]
                dq = Quaternion((0.0, 0.0, 1.0), math.radians(-sign * deg * mult))
                curls[j] = (u1.rest_local[j][1] @ dq).normalized()
        for seg, mult in (('01', 0.30), ('02', 0.45), ('03', 0.35)):
            name = f'thumb_{seg}_{side}'
            j = u1.index[name]
            dq = Quaternion((0.0, 1.0, 0.0), math.radians(sign * deg * mult))
            curls[j] = (u1.rest_local[j][1] @ dq).normalized()
    return curls


def _set_world_chain(
    u1: Ual1SkeletonState,
    world_q: dict[int, Quaternion],
    local_rot: dict[int, Quaternion],
    deltas: dict[str, Quaternion],
) -> None:
    """Apply world-space delta rotations to named joints in parent-before-child order."""
    for jname, dw in deltas.items():
        j = u1.index[jname]
        q_w = (dw @ u1.rest_q[j]).normalized()
        world_q[j] = q_w
        p = u1.parent[j]
        local_rot[j] = (world_q[p].inverted() @ q_w).normalized()


def _limb_lengths(u1: Ual1SkeletonState, a: str, b: str, c: str):
    v1 = u1.rest_pos[u1.index[b]] - u1.rest_pos[u1.index[a]]
    v2 = u1.rest_pos[u1.index[c]] - u1.rest_pos[u1.index[b]]
    return v1.length, v2.length, v1.normalized(), v2.normalized()


def _posed_vertex_ys(
    u1: Ual1SkeletonState,
    body_mesh,
    local_rot: dict[int, Quaternion],
    p_local: Vector,
) -> np.ndarray:
    fk_pos, fk_q = u1.fk(local_rot, p_local)
    n_j = len(u1.names)
    rot_m = np.zeros((n_j, 3, 3), dtype=np.float64)
    pos_a = np.zeros((n_j, 3), dtype=np.float64)
    rest_a = np.array([[v.x, v.y, v.z] for v in u1.rest_pos], dtype=np.float64)
    for j in range(n_j):
        dw = (fk_q[j] @ u1.rest_q[j].inverted()).normalized()
        rot_m[j] = np.array(dw.to_matrix(), dtype=np.float64)
        pos_a[j] = [fk_pos[j].x, fk_pos[j].y, fk_pos[j].z]

    verts = body_mesh.positions
    js_all = body_mesh.joints
    ws_all = body_mesh.weights
    posed_y = np.zeros(len(verts), dtype=np.float64)
    for slot in range(4):
        js = js_all[:, slot]
        ws = ws_all[:, slot]
        rel = verts - rest_a[js]
        moved_y = np.einsum('vj,vj->v', rot_m[js, 1, :], rel) + pos_a[js, 1]
        posed_y += moved_y * ws
    return posed_y


def _ground_frame_to_mesh(
    u1: Ual1SkeletonState,
    body_mesh,
    local_rot: dict[int, Quaternion],
    p_world: Vector,
    q_root_inv: Quaternion,
    target_min_y: float = 0.002,
) -> Vector:
    """Shift pelvis world Y so the actual posed `body_athletic` vertices rest cleanly on `target_min_y`."""
    p_local = q_root_inv @ p_world
    posed_y = _posed_vertex_ys(u1, body_mesh, local_rot, p_local)
    cur_min_y = float(posed_y.min())
    p_world = p_world.copy()
    p_world.y += (target_min_y - cur_min_y)
    return q_root_inv @ p_world


def _log_contact_diagnostics(
    clip_name: str,
    u1: Ual1SkeletonState,
    body_mesh,
    local_rot: dict[int, Quaternion],
    p_local: Vector,
    bones: tuple[str, ...],
) -> None:
    posed_y = _posed_vertex_ys(u1, body_mesh, local_rot, p_local)
    primary = body_mesh.joints[:, 0]
    parts = []
    for b in bones:
        j = u1.index[b]
        mask = primary == j
        if np.any(mask):
            parts.append(f'{b}={float(posed_y[mask].min()):.3f}m')
    min_vi = int(np.argmin(posed_y))
    min_b = u1.names[int(primary[min_vi])]
    print(f'  [tactical-contact] {clip_name} @25%: ' + ', '.join(parts) + f' [lowest={min_b}:{float(posed_y[min_vi]):.3f}m]')


def _init_frame(u1: Ual1SkeletonState):
    world_q: dict[int, Quaternion] = {}
    local_rot: dict[int, Quaternion] = {}
    for j in range(len(u1.names)):
        world_q[j] = u1.rest_q[j]
        local_rot[j] = u1.rest_local[j][1]
    return world_q, local_rot


def _solve_and_write_arm(
    u1: Ual1SkeletonState,
    world_q: dict[int, Quaternion],
    local_rot: dict[int, Quaternion],
    side: str,
    shoulder_pos: Vector,
    target_hand: Vector,
    pole_pos: Vector,
    hand_rot_world: Quaternion | None = None,
):
    ua_name = f'upperarm_{side}'
    la_name = f'lowerarm_{side}'
    h_name = f'hand_{side}'
    l1, l2, d1, d2 = _limb_lengths(u1, ua_name, la_name, h_name)
    to_t = target_hand - shoulder_pos
    max_r = (l1 + l2) * 0.975
    if to_t.length > max_r:
        target_hand = shoulder_pos + to_t.normalized() * max_r

    q_u, q_l, elbow = _solve_2bone_arm_ik(
        shoulder_pos, target_hand, l1, l2, pole_pos, d1, d2,
        u1.rest_q[u1.index[ua_name]], u1.rest_q[u1.index[la_name]],
    )
    if hand_rot_world is None:
        q_h = (q_l @ u1.rest_q[u1.index[la_name]].inverted() @ u1.rest_q[u1.index[h_name]]).normalized()
    else:
        q_h = hand_rot_world.normalized()
        q_l = _split_forearm_twist(
            q_l, q_h, u1.rest_q[u1.index[la_name]], u1.rest_q[u1.index[h_name]], d2, share=0.45,
        )
    for jname, q_w in ((ua_name, q_u), (la_name, q_l), (h_name, q_h)):
        j = u1.index[jname]
        world_q[j] = q_w
        local_rot[j] = (world_q[u1.parent[j]].inverted() @ q_w).normalized()
    return elbow


def _solve_and_write_leg(
    u1: Ual1SkeletonState,
    world_q: dict[int, Quaternion],
    local_rot: dict[int, Quaternion],
    side: str,
    hip_pos: Vector,
    target_foot: Vector,
    pole_pos: Vector,
    foot_world_delta: Quaternion,
):
    th_name = f'thigh_{side}'
    ca_name = f'calf_{side}'
    ft_name = f'foot_{side}'
    ba_name = f'ball_{side}'
    l1, l2, d1, d2 = _limb_lengths(u1, th_name, ca_name, ft_name)
    to_t = target_foot - hip_pos
    max_r = (l1 + l2) * 0.980
    if to_t.length > max_r:
        target_foot = hip_pos + to_t.normalized() * max_r

    q_th, q_ca, knee = _solve_2bone_arm_ik(
        hip_pos, target_foot, l1, l2, pole_pos, d1, d2,
        u1.rest_q[u1.index[th_name]], u1.rest_q[u1.index[ca_name]],
    )
    q_ft = (foot_world_delta @ u1.rest_q[u1.index[ft_name]]).normalized()
    for jname, q_w in ((th_name, q_th), (ca_name, q_ca), (ft_name, q_ft)):
        j = u1.index[jname]
        world_q[j] = q_w
        local_rot[j] = (world_q[u1.parent[j]].inverted() @ q_w).normalized()
    local_rot[u1.index[ba_name]] = u1.rest_local[u1.index[ba_name]][1]
    return knee


def _prone_flat_foot_delta(side_sign: float) -> Quaternion:
    """World delta orienting a boot FLAT & splayed outward-backward along the floor in prone.

    In rest pose, the foot points along +Z with dorsal instep +Y and outer edge +/-X.
    Rotating so toe points horizontally outward-back (`side_sign * 0.72, 0.0, -0.69`)
    and instep faces slightly down-outward keeps the entire boot flat (`y` delta < 5 cm)
    so toes NEVER poke downward beneath the shins and lift the body into the air!
    """
    toe = Vector((side_sign * 0.78, 0.02, -0.62)).normalized()
    dorsal = Vector((side_sign * 0.15, -0.96, 0.24)).normalized()
    right = dorsal.cross(toe).normalized()
    dorsal = toe.cross(right).normalized()
    return _quat_from_axes(right, dorsal, toe)


# ==========================================================================
# 1 & 2. PRONE IDLE LOOP & PRONE CRAWL FWD
# ==========================================================================

def _build_prone_clip(u1: Ual1SkeletonState, body_mesh, *, crawl: bool) -> dict:
    name = 'Prone_Crawl_Fwd' if crawl else 'Prone_Idle_Loop'
    duration = 1.6 if crawl else 2.0
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 32.0, 32.0)

    foot_l_flat = _prone_flat_foot_delta(1.0)
    foot_r_flat = _prone_flat_foot_delta(-1.0)

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for idx, t in enumerate(times):
        u = float(t / duration)
        ph = u * math.tau
        s1 = math.sin(ph)
        c1 = math.cos(ph)

        world_q, local_rot = _init_frame(u1)

        if crawl:
            # Ground-hugging alternating leopard crawl: pelvis low & flat on floor with subtle contralateral roll
            roll = 6.5 * s1
            yaw = 5.0 * c1
            chest_pitch = 74.0 + 1.8 * math.sin(ph * 2.0)
            p_world = Vector((0.020 * s1, 0.115, -0.05))
        else:
            # Ground-hugging sniper prone idle: chest low, elbows/pelvis/thighs resting solidly on ground
            roll = 0.0
            yaw = 0.0
            chest_pitch = 68.0 + 1.4 * s1
            p_world = Vector((0.0, 0.112, -0.05))

        spine_deltas = {
            'pelvis': _world_q_from_euler(88.0, yaw, roll),
            'spine_01': _world_q_from_euler(82.0, yaw * 0.7, roll * 0.6),
            'spine_02': _world_q_from_euler(76.0, yaw * 0.4, roll * 0.3),
            'spine_03': _world_q_from_euler(chest_pitch, 0.0, 0.0),
            'neck_01': _world_q_from_euler(30.0, 4.0 * s1 if not crawl else -4.0 * s1, 0.0),
            'Head': _world_q_from_euler(6.0, 6.0 * s1 if not crawl else -5.0 * s1, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        d_chest = spine_deltas['spine_03']
        for clav_name, dyaw in (('clavicle_l', 12.0), ('clavicle_r', -12.0)):
            cj = u1.index[clav_name]
            q_cw = (_world_q_from_euler(4.0, dyaw, 0.0) @ d_chest @ u1.rest_q[cj]).normalized()
            world_q[cj] = q_cw
            local_rot[cj] = (world_q[u1.parent[cj]].inverted() @ q_cw).normalized()

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        if crawl:
            # Contralateral leopard crawl:
            # - Loaded stance forearm (`lift == 0`) planted SOLIDLY on floor (`<= 14 mm` vertex clearance!)
            # - Swinging arm reaches forward smoothly above floor (`+0.055 m`)
            reach_l = 0.13 * s1
            reach_r = -0.13 * s1
            lift_l = max(0.0, c1) * 0.055
            lift_r = max(0.0, -c1) * 0.055
            tgt_hl = Vector((0.28, 0.012 + lift_l, sh_l.z + 0.36 + reach_l))
            tgt_hr = Vector((-0.28, 0.012 + lift_r, sh_r.z + 0.36 + reach_r))
            pole_l = Vector((sh_l.x + 0.34, -0.015 + lift_l * 0.5, sh_l.z + 0.06 + reach_l * 0.5))
            pole_r = Vector((sh_r.x - 0.34, -0.015 + lift_r * 0.5, sh_r.z + 0.06 + reach_r * 0.5))

            # Opposite leg frog-drives forward along the floor (supporting knee & calf pressed right to ground!)
            leg_l_fwd = max(0.0, -s1)
            leg_r_fwd = max(0.0, s1)
            tgt_fl = Vector((0.22 + 0.14 * leg_l_fwd, 0.036, hip_l.z - 0.80 + 0.24 * leg_l_fwd))
            tgt_fr = Vector((-0.22 - 0.14 * leg_r_fwd, 0.036, hip_r.z - 0.80 + 0.24 * leg_r_fwd))
            pole_kl = Vector((hip_l.x + 0.40 + 0.24 * leg_l_fwd, 0.010, hip_l.z - 0.32 + 0.22 * leg_l_fwd))
            pole_kr = Vector((hip_r.x - 0.40 - 0.24 * leg_r_fwd, 0.010, hip_r.z - 0.32 + 0.22 * leg_r_fwd))
        else:
            # Prone aiming idle: both elbows planted directly on the ground (`<= 15 mm`),
            # hands slightly elevated cradling weapon stock forward, legs & calves flat on ground!
            tgt_hl = Vector((0.18, 0.095 + 0.005 * s1, sh_l.z + 0.42))
            tgt_hr = Vector((-0.18, 0.095 + 0.005 * s1, sh_r.z + 0.36))
            pole_l = Vector((sh_l.x + 0.30, -0.030, sh_l.z + 0.10))
            pole_r = Vector((sh_r.x - 0.30, -0.030, sh_r.z + 0.08))
            tgt_fl = Vector((0.22, 0.038, hip_l.z - 0.82))
            tgt_fr = Vector((-0.22, 0.038, hip_r.z - 0.82))
            pole_kl = Vector((hip_l.x + 0.34, 0.012, hip_l.z - 0.38))
            pole_kr = Vector((hip_r.x - 0.34, 0.012, hip_r.z - 0.38))

        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_l)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_r)
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_kl, foot_l_flat)
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_kr, foot_r_flat)

        for j, q_curl in curls.items():
            local_rot[j] = q_curl

        p_local = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        if idx in (0, steps // 4, steps // 2, (3 * steps) // 4):
            _log_contact_diagnostics(f'{name}@{int(round(u*100))}%', u1, body_mesh, local_rot, p_local,
                                     ('pelvis', 'lowerarm_l', 'lowerarm_r', 'calf_l', 'calf_r'))
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 3. DOWNED IDLE LOOP (DBNO seated-on-ground propped wounded posture)
# ==========================================================================

def _build_downed_idle_clip(u1: Ual1SkeletonState, body_mesh) -> dict:
    name = 'Downed_Idle_Loop'
    duration = 2.0
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    # Flat open supporting left hand (no curled fingertips poking down beneath palm!) + clenched right hand
    curls = _make_grip_curls(u1, -6.0, 42.0)

    # Planted left palm flat on floor (slight pronation roll lifts thumb cleanly so heel of palm bears load!)
    u1_hand_l_rest = u1.rest_q[u1.index['hand_l']]
    palm_fingers = Vector((0.62, 0.12, -0.78)).normalized()
    palm_back = Vector((-0.24, 0.96, 0.14)).normalized()
    q_hl_flat = (_quat_from_axes(palm_fingers, palm_back, palm_fingers.cross(palm_back)) @ u1_hand_l_rest).normalized()

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []
    partner_collar_l: Vector | None = None
    partner_collar_r: Vector | None = None

    for idx, t in enumerate(times):
        u = float(t / duration)
        ph = u * math.tau
        s1 = math.sin(ph)
        c1 = math.cos(ph)

        world_q, local_rot = _init_frame(u1)
        # Pelvis seated SOLIDLY on ground so lowest pelvis/buttock & planted palm sit together at <= 18 mm!
        p_world = Vector((0.0, 0.090, -0.10))

        # Seated semi-reclined back ~32 deg; keep pelvis stable & breathing small on upper chest
        spine_deltas = {
            'pelvis': _world_q_from_euler(-32.0, 0.0, 0.0),
            'spine_01': _world_q_from_euler(-28.0 + 1.0 * s1, 1.2 * c1, 0.0),
            'spine_02': _world_q_from_euler(-22.0 + 1.2 * s1, 1.6 * c1, 0.0),
            'spine_03': _world_q_from_euler(-16.0 + 1.5 * s1, 2.0 * c1, 0.0),
            'neck_01': _world_q_from_euler(6.0 + 1.2 * s1, 4.0 * s1, 0.0),
            'Head': _world_q_from_euler(14.0 + 1.6 * s1, 6.0 * s1, -2.5 * c1),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        d_chest = spine_deltas['spine_03']
        for clav_name, dyaw in (('clavicle_l', -8.0), ('clavicle_r', 8.0)):
            cj = u1.index[clav_name]
            q_cw = (_world_q_from_euler(0.0, dyaw, 0.0) @ d_chest @ u1.rest_q[cj]).normalized()
            world_q[cj] = q_cw
            local_rot[cj] = (world_q[u1.parent[cj]].inverted() @ q_cw).normalized()

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        # Supporting left arm propped back-left with flat palm PLANTED flush on floor alongside seated pelvis!
        tgt_hl = Vector((0.30, -0.022, sh_l.z - 0.10))
        pole_l = sh_l + Vector((0.32, 0.04, -0.45))
        # Right arm raised in wounded beckoning / defensive guard cleanly clear of chest & thigh_r
        tgt_hr = Vector((-0.40, 0.56 + 0.020 * s1, sh_r.z + 0.24))
        pole_r = sh_r + Vector((-0.48, -0.06, -0.04))

        # Legs bent & splayed forward: ankles at y = 0.196 so heels, pelvis AND left palm all sit at <= 15 mm!
        tgt_fl = Vector((0.26, 0.196, hip_l.z + 0.58))
        tgt_fr = Vector((-0.24, 0.196, hip_r.z + 0.68))
        pole_kl = hip_l + Vector((0.30, 0.54, 0.30))
        pole_kr = hip_r + Vector((-0.28, 0.38, 0.38))

        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_l, hand_rot_world=q_hl_flat)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_r)
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_kl, _world_q_from_euler(-4.0, 12.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_kr, _world_q_from_euler(-6.0, -10.0, 0.0))

        for j, q_curl in curls.items():
            local_rot[j] = q_curl

        p_local = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        if idx == 0:
            fk_g, _ = u1.fk(local_rot, p_local)
            partner_collar_l = fk_g[u1.index['upperarm_l']].copy()
            partner_collar_r = fk_g[u1.index['upperarm_r']].copy()
        if idx == steps // 4:
            _log_contact_diagnostics(name, u1, body_mesh, local_rot, p_local,
                                     ('pelvis', 'thigh_l', 'hand_l', 'index_01_l', 'foot_l', 'foot_r'))
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis), (partner_collar_l, partner_collar_r)


# ==========================================================================
# 4. DRAG ALLY LOOP (back-leaning backward rescue pull with lock-stepped stance foot)
# ==========================================================================

def _backpedal_foot_phase(phase_01: float, stride_half: float, lift_h: float):
    """Return `(z_offset, y_lift, pitch_deg)` for a backpedaling foot moving backward (-Z in world).

    During stance (`phase in [0, 0.55)`): sole stays planted FLAT on the floor (`y_lift = 0`)
    and moves LINEARLY in `+Z` relative to the pelvis (`-stride_half -> +stride_half`) so
    when the root translates backward along `-Z`, the planted sole stays 100% LOCKED to the ground!
    During swing (`phase in [0.55, 1.0)`): foot lifts cleanly and reaches back (`+stride_half -> -stride_half`).
    """
    p = phase_01 % 1.0
    stance_frac = 0.55
    if p < stance_frac:
        s = p / stance_frac
        z = -stride_half + 2.0 * stride_half * s
        return z, 0.0, 0.0
    sw = (p - stance_frac) / (1.0 - stance_frac)
    z = stride_half - 2.0 * stride_half * _smoothstep(sw)
    lift = lift_h * math.sin(sw * math.pi)
    pitch = -8.0 * math.sin(sw * math.pi)
    return z, lift, pitch


def _build_drag_ally_clip(u1: Ual1SkeletonState, body_mesh, partner_collars: tuple[Vector, Vector]) -> dict:
    name = 'Drag_Ally_Loop'
    duration = 1.4
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 48.0, 48.0)

    # Partner placed at world z = +0.62 m in front of rescuer (same +Z facing -> rescuer grips partner's outer shoulders/underarms!)
    partner_offset = Vector((0.0, 0.0, 0.62))
    # Target the partner's outer upper shoulder/collar surface directly with palm/fingers (within natural arm reach!)
    grip_l_base = partner_collars[0] + partner_offset + Vector((0.055, 0.050, -0.052))
    grip_r_base = partner_collars[1] + partner_offset + Vector((-0.055, 0.050, -0.052))
    print(f'  [tactical-drag] partner_offset={tuple(round(c,3) for c in partner_offset)}, '
          f'grip_l={tuple(round(c,3) for c in grip_l_base)}, grip_r={tuple(round(c,3) for c in grip_r_base)}')

    u1_ankle_y = u1.rest_pos[u1.index['foot_l']].y
    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []

    for t in times:
        u = float(t / duration)
        ph = u * math.tau
        s1 = math.sin(ph)

        world_q, local_rot = _init_frame(u1)

        # Low athletic rescue drag: stands cleanly behind the downed ally's head, leaning forward to grip both shoulders!
        bob = 0.010 * abs(math.sin(ph))
        p_world = Vector((0.014 * s1, u1.rest_pos[u1.index['pelvis']].y - 0.28 + bob, -0.02))
        spine_deltas = {
            'pelvis': _world_q_from_euler(12.0, -3.0 * s1, 1.5 * s1),
            'spine_01': _world_q_from_euler(18.0, -2.0 * s1, 1.0 * s1),
            'spine_02': _world_q_from_euler(18.0, 0.0, 0.0),
            'spine_03': _world_q_from_euler(16.0, 2.0 * s1, 0.0),
            'neck_01': _world_q_from_euler(-12.0, 0.0, 0.0),
            'Head': _world_q_from_euler(-16.0, 0.0, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        d_chest = spine_deltas['spine_03']
        for clav_name, dyaw in (('clavicle_l', 18.0), ('clavicle_r', -18.0)):
            cj = u1.index[clav_name]
            q_cw = (_world_q_from_euler(14.0, dyaw, 0.0) @ d_chest @ u1.rest_q[cj]).normalized()
            world_q[cj] = q_cw
            local_rot[cj] = (world_q[u1.parent[cj]].inverted() @ q_cw).normalized()

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        # Both hands locked onto the actual posed Downed_Idle_Loop partner's shoulder/collar grab points!
        pull_z = 0.006 * math.sin(ph * 2.0)
        tgt_hl = grip_l_base + Vector((0.0, bob * 0.20, pull_z))
        tgt_hr = grip_r_base + Vector((0.0, bob * 0.20, pull_z))
        pole_l = sh_l + Vector((0.28, -0.26, 0.02))
        pole_r = sh_r + Vector((-0.28, -0.26, 0.02))

        # True lock-stepped backpedal gait: wide braced stance stepping cleanly behind hips & ally!
        zl, lift_l, pitch_l = _backpedal_foot_phase(u, 0.16, 0.045)
        zr, lift_r, pitch_r = _backpedal_foot_phase(u + 0.5, 0.16, 0.045)
        tgt_fl = Vector((0.22, u1_ankle_y + lift_l, zl - 0.22))
        tgt_fr = Vector((-0.22, u1_ankle_y + lift_r, zr - 0.22))
        pole_kl = hip_l + Vector((0.26, -0.24, 0.36))
        pole_kr = hip_r + Vector((-0.26, -0.24, 0.36))

        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_l)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_r)
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_kl, _world_q_from_euler(pitch_l, 8.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_kr, _world_q_from_euler(pitch_r, -8.0, 0.0))

        for j, q_curl in curls.items():
            local_rot[j] = q_curl

        p_local = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


# ==========================================================================
# 5 & 6. BOW DRAW HOLD & BOW SHOOT (cheek anchor + C1 continuous release)
# ==========================================================================

def _build_bow_clip(u1: Ual1SkeletonState, body_mesh, *, shoot: bool) -> dict:
    name = 'Bow_Shoot' if shoot else 'Bow_Draw_Hold'
    duration = 1.1 if shoot else 1.6
    hz = 24
    steps = int(round(duration * hz))
    times = np.linspace(0.0, duration, steps + 1, dtype=np.float32)
    q_root_inv = u1.rest_q[u1.index['root']].inverted()
    curls = _make_grip_curls(u1, 42.0, 38.0)

    u1_ankle_y = u1.rest_pos[u1.index['foot_l']].y
    u1_hand_l_rest = u1.rest_q[u1.index['hand_l']]

    frame_rots: list[dict[int, Quaternion]] = []
    frame_pelvis: list[Vector] = []
    prev_hr: Vector | None = None
    max_hr_step = 0.0
    anchor_head_dist = 0.0

    for idx, t in enumerate(times):
        u = float(t / duration)
        ph = u * math.tau
        s1 = math.sin(ph)

        # Single C1-continuous release factor `rel in [0, 1]` (0 = cheek anchor, 1 = ear follow-through)
        # ZERO branch jumps — starts and ends smoothly at cheek anchor (`rel = 0`) matching Bow_Draw_Hold!
        if shoot:
            if u < 0.18:
                rel = 0.0
                recoil_kick = 0.0
            elif u < 0.34:
                k = _smoothstep((u - 0.18) / 0.16)
                rel = k
                recoil_kick = math.sin(k * math.pi)
            elif u < 0.56:
                rel = 1.0
                recoil_kick = 0.0
            else:
                k = _smoothstep((u - 0.56) / 0.44)
                rel = 1.0 - k
                recoil_kick = 0.0
        else:
            rel = 0.0
            recoil_kick = 0.0

        world_q, local_rot = _init_frame(u1)

        # Side-on archer stance: torso turned ~56 deg so left shoulder aims cleanly toward +Z target
        p_world = Vector((0.0, u1.rest_pos[u1.index['pelvis']].y - 0.055, -0.02))
        spine_deltas = {
            'pelvis': _world_q_from_euler(4.0, -46.0, 0.0),
            'spine_01': _world_q_from_euler(5.0, -50.0, 0.0),
            'spine_02': _world_q_from_euler(6.0, -54.0, 0.0),
            'spine_03': _world_q_from_euler(6.0 - 2.5 * recoil_kick, -58.0, 0.0),
            'neck_01': _world_q_from_euler(2.0, -24.0, 0.0),
            'Head': _world_q_from_euler(0.0, -2.0, 0.0),
        }
        _set_world_chain(u1, world_q, local_rot, spine_deltas)
        d_chest = spine_deltas['spine_03']
        for clav_name, dyaw in (('clavicle_l', 6.0), ('clavicle_r', -10.0)):
            cj = u1.index[clav_name]
            q_cw = (_world_q_from_euler(0.0, dyaw, 0.0) @ d_chest @ u1.rest_q[cj]).normalized()
            world_q[cj] = q_cw
            local_rot[cj] = (world_q[u1.parent[cj]].inverted() @ q_cw).normalized()

        fk_pos, _ = u1.fk(local_rot, q_root_inv @ p_world)
        head_pos = fk_pos[u1.index['Head']]
        sh_l = fk_pos[u1.index['upperarm_l']]
        sh_r = fk_pos[u1.index['upperarm_r']]
        hip_l = fk_pos[u1.index['thigh_l']]
        hip_r = fk_pos[u1.index['thigh_r']]

        # Left bow arm extended straight toward +Z target aligned with right aiming eye & draw hand
        bow_y = sh_l.y + 0.025 - 0.028 * recoil_kick + (0.006 * s1 if not shoot else 0.0)
        tgt_hl = Vector((-0.09, bow_y, sh_l.z + 0.54))
        pole_l = sh_l + Vector((0.36, -0.16, 0.14))

        # Orient hand_l upright so held_recurve_bow stands vertical facing +Z
        bow_fingers = Vector((0.0, 0.0, 1.0))
        bow_back = Vector((1.0, 0.0, 0.0))
        q_hl = (_quat_from_axes(bow_fingers, bow_back, bow_fingers.cross(bow_back)) @ u1_hand_l_rest).normalized()

        # Right drawing hand anchored TIGHTLY beside right cheek/jaw (~16 cm from Head center, zero Head/chest collision!)
        tremor = (0.006 * s1) if not shoot else 0.0
        anchor_world = head_pos + Vector((-0.145, -0.045 + tremor, 0.055))
        release_world = head_pos + Vector((-0.165, -0.035, -0.115))
        # Subtle outward clearance arc during recovery (u in [0.56..1.0]) so hand stays strictly clear of spine_03!
        arc_out = -0.055 * math.sin(rel * math.pi) if (shoot and u >= 0.56) else 0.0
        tgt_hr = anchor_world.lerp(release_world, rel) + Vector((arc_out, 0.015 * math.sin(rel * math.pi), 0.0))
        pole_r = sh_r + (d_chest @ Vector((-0.44, 0.14, -0.18)))

        if prev_hr is not None:
            max_hr_step = max(max_hr_step, (tgt_hr - prev_hr).length)
        prev_hr = tgt_hr.copy()
        if idx == 0:
            anchor_head_dist = (tgt_hr - head_pos).length

        # Planted athletic side-stance feet
        tgt_fl = Vector((0.12, u1_ankle_y, 0.24))
        tgt_fr = Vector((-0.18, u1_ankle_y, -0.24))
        pole_kl = hip_l + Vector((0.28, -0.28, 0.45))
        pole_kr = hip_r + Vector((-0.10, -0.28, 0.45))

        _solve_and_write_arm(u1, world_q, local_rot, 'l', sh_l, tgt_hl, pole_l, hand_rot_world=q_hl)
        _solve_and_write_arm(u1, world_q, local_rot, 'r', sh_r, tgt_hr, pole_r)
        _solve_and_write_leg(u1, world_q, local_rot, 'l', hip_l, tgt_fl, pole_kl, _world_q_from_euler(0.0, -28.0, 0.0))
        _solve_and_write_leg(u1, world_q, local_rot, 'r', hip_r, tgt_fr, pole_kr, _world_q_from_euler(0.0, -68.0, 0.0))

        for j, q_curl in curls.items():
            local_rot[j] = q_curl

        p_local = _ground_frame_to_mesh(u1, body_mesh, local_rot, p_world, q_root_inv, target_min_y=0.002)
        frame_rots.append(local_rot)
        frame_pelvis.append(p_local)

    print(f'  [tactical-bow] {name}: anchor_head_dist={anchor_head_dist:.3f}m, max_hr_step={max_hr_step:.4f}m')
    return _pack_clip_tracks(u1, name, times, frame_rots, frame_pelvis)


def build_tactical_shooter_clips(u1: Ual1SkeletonState, body_mesh) -> list[dict]:
    """Build all 6 tactical shooter clips targeting the 53-joint UAL1 skeleton."""
    downed_clip, partner_collars = _build_downed_idle_clip(u1, body_mesh)
    return [
        _build_prone_clip(u1, body_mesh, crawl=False),
        _build_prone_clip(u1, body_mesh, crawl=True),
        downed_clip,
        _build_drag_ally_clip(u1, body_mesh, partner_collars),
        _build_bow_clip(u1, body_mesh, shoot=False),
        _build_bow_clip(u1, body_mesh, shoot=True),
    ]
